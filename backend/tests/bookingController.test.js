// Run from backend/: node --test tests/bookingController.test.js
// The services are mocked at the model level, so no real data is read or changed.
import { test, mock, afterEach } from "node:test";
import assert from "node:assert/strict";

const { Order, Review, SystemSettings } = await import("../src/models/index.js");
const { MEAL_CONFIG } = await import("../src/config/constants.js");
const controller = await import("../src/controllers/bookingController.js");

afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
});

function response() {
  const res = {};
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (body) => { res.body = body; res.done?.(); return res; };
  res.finished = new Promise((resolve) => { res.done = resolve; });
  return res;
}

// Runs a handler and resolves with { res, error }
async function run(handler, req) {
  const res = response();
  let error = null;
  const outcome = handler(req, res, (e) => { error = e; res.done(); });
  await Promise.race([outcome, res.finished]);
  await res.finished;
  return { res, error };
}

function settings(pricing = { visitor: { subsidy: 1 }, Officer: { lunch: 90, subsidy: 0.5 } }) {
  mock.method(SystemSettings, "findOne", async () => ({
    mealConfig: MEAL_CONFIG, rolePricing: pricing, weeklyMenu: {}
  }));
  mock.method(Order, "update", async () => [0]);
}

const officer = { role: "employee", employeeId: "E1", employeeCategory: "Officer", name: "Asha", id: 1 };
const hr = { role: "hr", employeeId: "H1", name: "Hira", id: 2 };

test("the dashboard handler returns the data or a 500 message", async () => {
  settings();
  mock.method(Order, "findAll", async () => []);
  mock.method(Review, "findAll", async () => []);
  const ok = await run(controller.handleDashboard, { user: officer });
  assert.equal(ok.res.body.today.length, 10);

  mock.restoreAll();
  mock.method(SystemSettings, "findOne", async () => { throw new Error("db down"); });
  const failed = await run(controller.handleDashboard, { user: officer });
  assert.equal(failed.res.statusCode, 500);
  assert.deepEqual(failed.res.body, { message: "db down" });
});

test("placing an order passes the user and body to the service", async () => {
  mock.timers.enable({ apis: ["Date"], now: new Date(2027, 0, 4, 8) });
  settings();
  const create = mock.method(Order, "create", async (data) => ({ get: () => data }));
  const { res, error } = await run(controller.handlePlaceOrder, {
    user: officer, body: { date: "2027-01-04", mealType: "lunch", quantity: 1 }
  });
  assert.equal(error, null);
  assert.equal(res.body.requesterId, "E1");
  assert.equal(create.mock.callCount(), 1);
});

test("a service error is passed to next() instead of being thrown", async () => {
  mock.timers.enable({ apis: ["Date"], now: new Date(2027, 0, 4, 8) });
  settings();
  const { res, error } = await run(controller.handlePlaceOrder, {
    user: officer, body: { date: "2027-01-02", mealType: "lunch", quantity: 1 } // a Saturday
  });
  assert.match(error.message, /Monday to Friday/);
  assert.equal(res.body, undefined);
});

test("monthly and bulk orders are forwarded", async () => {
  mock.timers.enable({ apis: ["Date"], now: new Date(2027, 0, 4, 8) });
  settings();
  mock.method(Order, "create", async (data) => ({ get: () => data }));

  const monthly = await run(controller.handleMonthlyOrder, {
    user: officer, body: { mealType: "lunch", startDate: "2027-01-04", endDate: "2027-01-05" }
  });
  assert.equal(monthly.res.body.length, 2);

  const bulk = await run(controller.handleBulkOrder, {
    user: hr, body: { date: "2027-01-04", mealType: "lunch", quantity: 20, note: "Audit" }
  });
  assert.equal(bulk.res.body.source, "bulk");

  const bad = await run(controller.handleMonthlyOrder, {
    user: officer, body: { mealType: "lunch", startDate: "2027-01-09", endDate: "2027-01-04" }
  });
  assert.equal(bad.error.statusCode, 422);
});

test("HR may read another employee's summary, employees only their own", async () => {
  mock.method(Order, "findAll", async () => []);
  settings();
  const { User } = await import("../src/models/index.js");
  const findUser = mock.method(User, "findOne", async () => ({ name: "x" }));

  await run(controller.handleEmployeeSummary, { user: hr, params: { requesterId: "E9" } });
  assert.equal(findUser.mock.calls[0].arguments[0].where.employeeId, "E9");

  await run(controller.handleEmployeeSummary, { user: officer, params: { requesterId: "E9" } });
  assert.equal(findUser.mock.calls[1].arguments[0].where.employeeId, "E1");
});

test("the HR summary handler applies the month filter and reports errors", async () => {
  const orders = [
    { requesterId: "E1", userRole: "employee", status: "confirmed", source: "self", date: "2027-01-04", billingMonth: "2027-01",
      mealType: "lunch", quantity: 1, originalPrice: 10, companyContribution: 0, payableAmount: 10, paidAmount: 0, pendingAmount: 10 }
  ];
  mock.method(Order, "findAll", async () => orders);
  const ok = await run(controller.handleHrSummary, { query: { month: "2027-02" } });
  assert.equal(ok.res.body.orderVolume, 0);

  mock.restoreAll();
  mock.method(Order, "findAll", async () => { throw new Error("db down"); });
  const failed = await run(controller.handleHrSummary, { query: {} });
  assert.match(failed.error.message, /db down/);
});

test("employee payments use the right requester and settle through the service", async () => {
  const find = mock.method(Order, "findAll", async () => []);
  const pending = await run(controller.handleEmployeePayments, { user: hr, params: { requesterId: "E9" } });
  assert.deepEqual(pending.res.body, { totalDue: 0, months: [] });
  assert.equal(find.mock.calls[0].arguments[0].where.requesterId, "E9");

  const orders = [{ payableAmount: 25, billingMonth: "2027-01", save: async () => {} }];
  mock.restoreAll();
  mock.method(Order, "findAll", async () => orders);
  const settled = await run(controller.handleSettleEmployeePayments, {
    user: officer, params: {}, body: { months: ["2027-01"] }
  });
  assert.equal(settled.res.body.totalPaid, 25);
  assert.equal(settled.res.body.createdBy, "E1");

  const none = await run(controller.handleSettleEmployeePayments, { user: officer, params: {}, body: { months: [] } });
  assert.equal(none.error.statusCode, 422);
});

test("the staff view and token verification handlers", async () => {
  settings();
  mock.method(Order, "findAll", async () => []);
  const view = await run(controller.handleStaffView, {});
  assert.equal(view.res.body.summary.todayMealCount, 0);

  mock.method(Order, "findOne", async () => null);
  const missing = await run(controller.handleVerifyToken, { body: { tokenNumber: "TOK-0" } });
  assert.equal(missing.error.statusCode, 404);
});

test("review handlers", async () => {
  mock.method(Review, "findAll", async () => [{ id: 1 }]);
  const list = await run(controller.handleReviews, { user: hr });
  assert.deepEqual(list.res.body, [{ id: 1 }]);

  mock.method(Order, "findOne", async () => null);
  const add = await run(controller.handleAddReview, { body: { tokenNumber: "T", rating: 5 }, user: officer });
  assert.equal(add.error.statusCode, 404);

  const review = { save: async () => {}, get: () => ({ hrResponse: "ok" }) };
  mock.method(Review, "findByPk", async () => review);
  const respond = await run(controller.handleRespondToReview, { params: { id: 1 }, body: { response: "ok" } });
  assert.deepEqual(respond.res.body, { hrResponse: "ok" });
});

test("settings handlers read and update the settings", async () => {
  settings();
  const read = await run(controller.handleSettings, {});
  assert.ok(read.res.body.mealConfig);

  const update = mock.method(SystemSettings, "update", async () => [1]);
  await run(controller.handleUpdateMenu, { body: { weeklyMenu: { Monday: {} } } });
  await run(controller.handleUpdateMealConfig, { body: { mealConfig: { lunch: {} } } });
  await run(controller.handleUpdateRolePricing, { body: { rolePricing: { Officer: {} } } });
  assert.deepEqual(update.mock.calls.map((c) => Object.keys(c.arguments[0])[0]), ["weeklyMenu", "mealConfig", "rolePricing"]);

  mock.method(SystemSettings, "findOne", async () => { throw new Error("db down"); });
  for (const handler of [controller.handleSettings, controller.handleUpdateMenu]) {
    assert.match((await run(handler, { body: {} })).error.message, /db down/);
  }
});

test("the report handler passes the date range through", async () => {
  settings();
  const find = mock.method(Order, "findAll", async () => []);
  const { res } = await run(controller.handleGenerateReport, { query: { fromDate: "2027-01-01", toDate: "2027-01-31" } });
  assert.ok(res.body);
  assert.ok(find.mock.callCount() >= 1);
});

test("cancelling an order reports authorisation errors", async () => {
  mock.method(Order, "findOne", async () => ({ requesterId: "E2", status: "confirmed" }));
  const { error } = await run(controller.handleCancelOrder, { body: { tokenNumber: "T" }, user: officer });
  assert.equal(error.statusCode, 403);
});

test("an HR special order for a guest is fully company-borne", async () => {
  mock.timers.enable({ apis: ["Date"], now: new Date(2027, 0, 4, 20) });
  settings();
  const create = mock.method(Order, "create", async (data) => ({ get: () => data }));

  const guest = await run(controller.handleSpecialOrder, {
    user: hr, body: { guestName: "VIP", mealType: "lunch", date: "2027-01-04", hostName: "Boss" }
  });
  assert.equal(guest.res.body.requesterCategory, "visitor");
  assert.equal(guest.res.body.payableAmount, 0);
  assert.equal(guest.res.body.department, "Guest of Boss");
  assert.equal(guest.res.body.reason, "Guest for Boss | Authorized by Hira");
  assert.equal(guest.res.body.requesterName, "VIP");

  const employee = await run(controller.handleSpecialOrder, {
    user: hr, body: { employeeId: "E5", mealType: "lunch", date: "2027-01-04", quantity: 2 }
  });
  assert.equal(employee.res.body.requesterId, "E5");
  assert.equal(employee.res.body.requesterName, "E5");
  assert.equal(employee.res.body.department, "HR Authorized");
  assert.equal(employee.res.body.reason, "Authorized by Hira | HR Special");
  assert.equal(create.mock.callCount(), 2);
});

test("special orders can be listed and edited", async () => {
  mock.method(Order, "findAll", async () => [{ id: 1 }]);
  const list = await run(controller.handleGetSpecialOrders, {});
  assert.deepEqual(list.res.body, [{ id: 1 }]);

  mock.method(Order, "findByPk", async () => null);
  const edit = await run(controller.handleUpdateOrderQuantity, { params: { id: 9 }, body: { quantity: 2 } });
  assert.equal(edit.error.statusCode, 404);
});

test("the pending payments handler needs a month", async () => {
  const missing = await run(controller.handleGetPendingPaymentsSummary, { query: {} });
  assert.match(missing.error.message, /Month is required/);

  mock.method(Order, "findAll", async () => []);
  mock.method(Order, "count", async () => 0);
  const ok = await run(controller.handleGetPendingPaymentsSummary, { query: { month: "2027-01" } });
  assert.deepEqual(ok.res.body, { pending: [], hasSettled: false, settledCount: 0 });
});

test("the bulk settlement handler returns the service message", async () => {
  mock.method(Order, "update", async () => [2]);
  const ok = await run(controller.handleBulkSettlePayments, { body: { month: "2027-01", requesterIds: ["E1"] } });
  assert.match(ok.res.body.message, /2 orders/);

  const none = await run(controller.handleBulkSettlePayments, { body: { month: "2027-01", requesterIds: [] } });
  assert.equal(none.error.statusCode, 400);
});
