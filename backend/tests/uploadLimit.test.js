// Run from backend/: node --test tests/uploadLimit.test.js
// Database calls are mocked, so no real data is read or changed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import jwt from "jsonwebtoken";
import XLSX from "xlsx";

const { User } = await import("../src/models/index.js");
const { sequelize } = await import("../src/config/database.js");
const { env } = await import("../src/config/env.js");
const { errorHandler } = await import("../src/middleware/errorMiddleware.js");
const { default: hrRoutes } = await import("../src/routes/hrRoutes.js");

const LIMIT = 2 * 1024 * 1024;
let server;
let url;

before(async () => {
  User.findByPk = async () => ({ id: 1, role: "hr", name: "Test HR" });
  User.findOne = async () => ({ id: 2, role: "employee" });
  sequelize.transaction = async () => ({ commit: async () => {}, rollback: async () => {} });

  const app = express();
  app.use("/api/hr", hrRoutes);
  app.use(errorHandler);
  await new Promise((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  url = `http://127.0.0.1:${server.address().port}/api/hr/upload-offline`;
});

after(() => server.close());

async function upload(form) {
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${jwt.sign({ sub: "1" }, env.jwtSecret)}` },
    body: form
  });
  return { status: response.status, body: await response.json() };
}

function formWith(...files) {
  const form = new FormData();
  files.forEach((data, i) => form.append("file", new Blob([data]), `orders${i}.xlsx`));
  return form;
}

function workbook() {
  const book = XLSX.utils.book_new();
  // No meal quantities, so the row is skipped and nothing is written
  const sheet = XLSX.utils.json_to_sheet([{ OrderID: "T1", Date: "2026-12-01", EmployeeID: "TSC1001" }]);
  XLSX.utils.book_append_sheet(book, sheet, "Offline Orders");
  return XLSX.write(book, { type: "buffer", bookType: "xlsx" });
}

test("accepts a valid Excel upload", async () => {
  const { status, body } = await upload(formWith(workbook()));
  assert.equal(status, 200);
  assert.equal(body.results.totalRows, 1);
  assert.equal(body.results.skipped, 1);
});

test("does not reject a file of exactly 2 MB for its size", async () => {
  const { status } = await upload(formWith(Buffer.alloc(LIMIT, "a")));
  assert.notEqual(status, 413);
});

test("rejects a file over 2 MB with 413", async () => {
  const { status, body } = await upload(formWith(Buffer.alloc(LIMIT + 1, "a")));
  assert.equal(status, 413);
  assert.match(body.message, /maximum size is 2 MB/);
});

test("rejects a second file", async () => {
  const { status } = await upload(formWith(workbook(), workbook()));
  assert.equal(status, 400);
});

test("rejects extra text fields", async () => {
  const form = formWith(workbook());
  form.append("note", "x".repeat(1000));
  const { status } = await upload(form);
  assert.equal(status, 400);
});
