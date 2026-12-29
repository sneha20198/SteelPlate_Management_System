// Run from backend/: node --test tests/dashboardAccess.test.js
// Database calls are mocked, so no real data is read or changed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import jwt from "jsonwebtoken";

const { Order, Review, SystemSettings, User } = await import("../src/models/index.js");
const { env } = await import("../src/config/env.js");
const { errorHandler } = await import("../src/middleware/errorMiddleware.js");
const { default: routes } = await import("../src/routes/bookingRoutes.js");

const users = {
  1: { id: 1, role: "employee", employeeId: "EMP1" },
  2: { id: 2, role: "visitor", visitorId: "VIS1" },
  3: { id: 3, role: "hr", employeeId: "HR1" },
  4: { id: 4, role: "staff", username: "staff1" }
};
const ids = ["EMP1", "VIS1", "HR1", "OTHER", "staff1"];
const matching = (rows, where) => rows.filter((row) =>
  Object.entries(where || {}).every(([key, value]) => row[key] === value));

let server;
let base;

before(async () => {
  User.findByPk = async (id) => users[id];
  SystemSettings.findOne = async () => ({
    mealConfig: { lunch: { startHour: 13, endHour: 14 } },
    rolePricing: { visitor: { subsidy: 1 } },
    weeklyMenu: {}
  });
  Order.update = async () => [0];
  Order.findAll = async (query) => matching(ids.map((requesterId) => ({ requesterId })), query.where);
  Review.findAll = async (query) => matching(ids.map((createdBy) => ({ createdBy })), query.where);

  const app = express();
  app.use("/api", routes);
  app.use(errorHandler);
  await new Promise((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  base = `http://127.0.0.1:${server.address().port}/api`;
});

after(() => server.close());

async function get(path, userId, token) {
  const bearer = token ?? (userId && jwt.sign({ sub: String(userId) }, env.jwtSecret));
  const response = await fetch(base + path, { headers: bearer ? { Authorization: `Bearer ${bearer}` } : {} });
  return { status: response.status, body: await response.json() };
}

const owners = (rows, key) => rows.map((row) => row[key]);

test("dashboard and reviews return 401 without a valid token", async () => {
  for (const path of ["/dashboard", "/reviews"]) {
    for (const token of [undefined, "not-a-token", jwt.sign({ sub: "1" }, "wrong-secret")]) {
      const { status, body } = await get(path, null, token);
      assert.equal(status, 401);
      assert.equal(body.orders, undefined);
    }
  }
});

for (const [userId, role, ownId] of [[1, "employee", "EMP1"], [2, "visitor", "VIS1"], [3, "HR", "HR1"]]) {
  test(`${role} dashboard contains only their own records`, async () => {
    const { status, body } = await get("/dashboard", userId);
    assert.equal(status, 200);
    assert.deepEqual(owners(body.orders, "requesterId"), [ownId]);
    assert.deepEqual(owners(body.reviews, "createdBy"), [ownId]);
  });
}

test("staff dashboard has settings but no orders or reviews", async () => {
  const { status, body } = await get("/dashboard", 4);
  assert.equal(status, 200);
  assert.deepEqual(body.orders, []);
  assert.deepEqual(body.reviews, []);
  assert.ok(body.mealConfig);
});

test("HR sees all reviews, others only their own", async () => {
  assert.deepEqual(owners((await get("/reviews", 3)).body, "createdBy"), ids);
  assert.deepEqual(owners((await get("/reviews", 1)).body, "createdBy"), ["EMP1"]);
  assert.deepEqual(owners((await get("/reviews", 2)).body, "createdBy"), ["VIS1"]);
  assert.deepEqual(owners((await get("/reviews", 4)).body, "createdBy"), ["staff1"]);
});
