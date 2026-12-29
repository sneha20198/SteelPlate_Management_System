// Run from backend/: node --test tests/offlineUploadDate.test.js
// Database calls are mocked, so no real data is read or changed.
import { test, mock, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import XLSX from "xlsx";

const { Order, SystemSettings, User } = await import("../src/models/index.js");
const { sequelize } = await import("../src/config/database.js");
const { uploadOfflineOrders } = await import("../src/controllers/hrController.js");

afterEach(() => mock.restoreAll());

// Uploads a one-row temporary workbook and returns the results and created orders
async function upload(dateCell) {
  mock.method(sequelize, "transaction", async () => ({ commit: async () => {}, rollback: async () => {} }));
  mock.method(User, "findOne", async () => ({ id: 2, role: "employee", name: "Test" }));
  mock.method(Order, "findOne", async () => null);
  mock.method(SystemSettings, "findOne", async () => ({ rolePricing: { visitor: { subsidy: 1 } } }));
  const create = mock.method(Order, "create", async () => ({}));

  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "offline-date-"));
  const file = path.join(folder, "orders.xlsx");
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.json_to_sheet([{ OrderID: "T1", Date: dateCell, EmployeeID: "TSC1001", Lunch: 1 }]);
  XLSX.utils.book_append_sheet(book, sheet, "Offline Orders");
  fs.writeFileSync(file, XLSX.write(book, { type: "buffer", bookType: "xlsx" }));

  let body;
  const res = { status() { return this; }, json(data) { body = data; } };
  await uploadOfflineOrders({ file: { path: file } }, res);
  fs.rmdirSync(folder); // the controller has already removed the workbook

  return { results: body.results, orders: create.mock.calls.map((call) => call.arguments[0]) };
}

for (const [label, cell] of [
  ["a date string", "2026-12-01"],
  ["a slash date string", "2026/12/01"],
  ["an Excel date cell", new Date(2026, 11, 1, 12)]
]) {
  test(`offline upload accepts ${label}`, async () => {
    const { results, orders } = await upload(cell);
    assert.deepEqual(results.errors, []);
    assert.equal(orders.length, 1);
    assert.equal(orders[0].date, "2026-12-01");
  });
}

for (const [label, cell, message] of [
  ["an invalid string", "not-a-date", "Invalid date format 'not-a-date'"],
  ["a boolean", true, "Invalid date format 'true'"],
  ["an empty date", "", "Missing required fields (OrderID, Date, or EmployeeID)"]
]) {
  test(`offline upload rejects ${label}`, async () => {
    const { results, orders } = await upload(cell);
    assert.deepEqual(results.errors, [`Row 2: ${message}`]);
    assert.equal(orders.length, 0);
  });
}
