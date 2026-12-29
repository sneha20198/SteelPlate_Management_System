// Regression tests. Run from backend/: node --test tests/regression.test.js
// Database calls are mocked, so no real data is read or changed.
process.env.TZ = "Asia/Kolkata";

import { test, mock, afterEach } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { Op } from "sequelize";

const { Order, User } = await import("../src/models/index.js");
const { env } = await import("../src/config/env.js");
const dates = await import("../src/utils/dateUtils.js");
const booking = await import("../src/services/bookingService.js");
const payments = await import("../src/services/paymentService.js");
const { requireAuth } = await import("../src/middleware/authMiddleware.js");
const { getUsers } = await import("../src/controllers/hrController.js");
const { default: bookingRoutes } = await import("../src/routes/bookingRoutes.js");

afterEach(() => mock.restoreAll());

// Runs the validation step of POST /orders and returns its error, if any.
function validateOrder(quantity, role = "employee") {
  const layer = bookingRoutes.stack.find((l) => l.route?.path === "/orders" && l.route.methods.post);
  const checks = layer.route.stack.slice(1, -1).map((s) => s.handle);
  const req = { body: { date: "2027-01-04", mealType: "lunch", quantity }, user: { role } };
  let error;
  for (const check of checks) {
    if (!error) check(req, {}, (e) => { error = e; });
  }
  return error;
}

test("BUG-04: self orders are limited to 10 (visitors 5)", () => {
  assert.ok(validateOrder(500, "visitor"));
  assert.ok(validateOrder(6, "visitor"));
  assert.ok(validateOrder(11));
  assert.equal(validateOrder(5, "visitor"), undefined);
  assert.equal(validateOrder(10), undefined);
});

test("BUG-05: Monday to Friday stays Monday to Friday in IST", () => {
  const range = dates.rangeOfWorkingDates(dates.parseDate("2027-01-04"), dates.parseDate("2027-01-08"));
  assert.deepEqual(range, ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08"]);
});

test("BUG-06: editing quantity updates the employee's pending amount", async () => {
  const order = {
    userRole: "employee", paymentStatus: "pending", date: "2099-01-05",
    price: 100, originalPrice: 100, companyContribution: 50, payableAmount: 50, pendingAmount: 50,
    save: async () => {}, get() { return this; }
  };
  mock.method(Order, "findByPk", async () => order);
  await booking.updateOrderQuantity({ orderId: 1, quantity: 3 });
  assert.equal(order.pendingAmount, 150);
});

test("BUG-08: quantity must be a whole number", () => {
  for (const bad of ["abc", 1.5, 0, -1]) assert.ok(validateOrder(bad), `accepted ${bad}`);
});

test("BUG-09: cancelled orders are not billed", async () => {
  const find = mock.method(Order, "findAll", async () => []);
  await payments.getPendingEmployeePayments("TSC1001");
  await assert.rejects(payments.settleEmployeePayments({ requesterId: "TSC1001", months: ["2027-01"] }));
  for (const call of find.mock.calls) {
    assert.equal(call.arguments[0].where.status?.[Op.ne], "cancelled");
  }
});

test("BUG-10: the current user has no passwordHash", async () => {
  mock.method(User, "findByPk", async () => ({ id: 1, role: "staff", passwordHash: "secret" }));
  const token = jwt.sign({ sub: "1" }, env.jwtSecret);
  const req = { headers: { authorization: `Bearer ${token}` } };
  await requireAuth(req, {}, () => {});
  assert.equal(req.user.passwordHash, undefined);
});

test("BUG-10: the HR user list excludes passwordHash", async () => {
  const find = mock.method(User, "findAll", async () => []);
  await getUsers({}, { json: () => {} });
  assert.deepEqual(find.mock.calls[0].arguments[0].attributes, { exclude: ["passwordHash"] });
});

test("BUG-15: a wrong password shows an error instead of reloading", async () => {
  globalThis.window = { location: { href: "/staff" } };
  globalThis.localStorage = { removeItem: () => {} };
  mock.method(globalThis, "fetch", async () => new Response(
    JSON.stringify({ message: "Invalid staff or HR credentials." }), { status: 401 }
  ));
  const { api } = await import("../../frontend/src/config/api.js");
  await assert.rejects(api.loginStaff({ username: "a", password: "b" }), /Invalid staff/);
  assert.equal(window.location.href, "/staff");
});
