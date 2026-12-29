// Run from backend/: node --test tests/authFlow.test.js
// Database calls are mocked, so no real data is read or changed.
import { test, mock, afterEach } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";

const { User, Order, SystemSettings } = await import("../src/models/index.js");
const { registerEmployee, registerVisitor, loginStaff } = await import("../src/services/authService.js");
const { verifyAuthToken } = await import("../src/services/tokenService.js");
const controller = await import("../src/controllers/authController.js");
const { createApp } = await import("../src/app.js");

afterEach(() => mock.restoreAll());

const employee = { id: 7, role: "employee", employeeId: "E7", department: "IT", name: "Asha", passwordHash: "secret" };

test("registerEmployee returns a signed token and strips the password hash", async () => {
  mock.method(User, "findOne", async () => ({ ...employee }));
  const auth = await registerEmployee({ employeeId: "E7", department: "it" });
  assert.equal(auth.user.passwordHash, undefined);
  assert.equal(auth.user.name, "Asha");
  const claims = verifyAuthToken(auth.token);
  assert.equal(claims.sub, "7");
  assert.equal(claims.employeeId, "E7");
});

test("registerEmployee rejects an unknown employee with 401", async () => {
  mock.method(User, "findOne", async () => null);
  await assert.rejects(registerEmployee({ employeeId: "X", department: "IT" }), (e) => e.statusCode === 401);
});

test("registerEmployee rejects a department mismatch with 401", async () => {
  mock.method(User, "findOne", async () => ({ ...employee }));
  await assert.rejects(registerEmployee({ employeeId: "E7", department: "HR" }), (e) => e.statusCode === 401);
});

test("registerVisitor looks up by visitor ID and phone", async () => {
  const find = mock.method(User, "findOne", async () => ({ id: 9, role: "visitor", visitorId: "V9", phone: "9999999999" }));
  const auth = await registerVisitor({ visitorId: "V9", phone: "9999999999" });
  assert.deepEqual(find.mock.calls[0].arguments[0].where, { visitorId: "V9", phone: "9999999999", role: "visitor" });
  assert.equal(verifyAuthToken(auth.token).visitorId, "V9");
});

test("registerVisitor rejects unknown visitors with 401", async () => {
  mock.method(User, "findOne", async () => null);
  await assert.rejects(registerVisitor({ visitorId: "V", phone: "1" }), (e) => e.statusCode === 401);
});

test("loginStaff accepts the right password and hides the hash", async () => {
  const passwordHash = await bcrypt.hash("pw", 4);
  const row = { id: 3, role: "staff", username: "chef", passwordHash };
  mock.method(User, "findOne", async () => ({ passwordHash, get: () => row }));
  const auth = await loginStaff({ username: "chef", password: "pw" });
  assert.equal(auth.user.passwordHash, undefined);
  assert.equal(verifyAuthToken(auth.token).username, "chef");
});

test("loginStaff rejects a wrong password and a missing user", async () => {
  const passwordHash = await bcrypt.hash("pw", 4);
  mock.method(User, "findOne", async () => ({ passwordHash, get: () => ({}) }));
  await assert.rejects(loginStaff({ username: "chef", password: "bad" }), (e) => e.statusCode === 401);
  mock.restoreAll();
  mock.method(User, "findOne", async () => null);
  await assert.rejects(loginStaff({ username: "none", password: "pw" }), (e) => e.statusCode === 401);
});

function response() {
  const res = {};
  res.json = (body) => { res.body = body; return res; };
  return res;
}

test("controllers forward service errors to next()", async () => {
  mock.method(User, "findOne", async () => null);
  for (const handler of [controller.handleEmployeeRegister, controller.handleVisitorRegister, controller.handleStaffLogin]) {
    let error;
    await handler({ body: { employeeId: "x", department: "y", visitorId: "v", phone: "1", username: "u", password: "p" } }, response(), (e) => { error = e; });
    assert.equal(error.statusCode, 401);
  }
});

function mockHistoryDependencies(orders = []) {
  mock.method(SystemSettings, "findOne", async () => ({ mealConfig: {}, rolePricing: { visitor: { subsidy: 1 } } }));
  mock.method(Order, "update", async () => [0]);
  mock.method(Order, "findAll", async () => orders);
}

test("handleEmployeeRegister returns the token, user and ledger summary", async () => {
  mock.method(User, "findOne", async () => ({ ...employee }));
  mockHistoryDependencies();
  const res = response();
  await controller.handleEmployeeRegister({ body: { employeeId: "E7", department: "IT" } }, res, assert.fail);
  assert.ok(res.body.token);
  assert.equal(res.body.user.employeeId, "E7");
  assert.ok(res.body.summary);
});

test("handleVisitorRegister returns the visitor's order history", async () => {
  mock.method(User, "findOne", async () => ({ id: 9, role: "visitor", visitorId: "V9" }));
  mockHistoryDependencies([{ id: 1, requesterId: "V9" }]);
  const res = response();
  await controller.handleVisitorRegister({ body: { visitorId: "V9", phone: "9999999999" } }, res, assert.fail);
  assert.deepEqual(res.body.history, [{ id: 1, requesterId: "V9" }]);
});

test("handleStaffLogin returns no HR payload for a staff user", async () => {
  const passwordHash = await bcrypt.hash("pw", 4);
  const row = { id: 3, role: "staff", username: "chef", passwordHash };
  mock.method(User, "findOne", async () => ({ passwordHash, get: () => row }));
  const res = response();
  await controller.handleStaffLogin({ body: { username: "chef", password: "pw" } }, res, assert.fail);
  assert.equal(res.body.hrSummary, undefined);
  assert.equal(res.body.user.username, "chef");
});

test("handleCurrentUser returns the authenticated user", async () => {
  const res = response();
  await controller.handleCurrentUser({ user: { id: 1 } }, res);
  assert.deepEqual(res.body, { user: { id: 1 } });
});

test("the app serves health, rejects bad input and unknown routes, and protects /me", async () => {
  const app = createApp();
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const health = await fetch(`${base}/api/health`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { status: "ok", service: "canteen-backend" });

    const bad = await fetch(`${base}/api/auth/visitor/register`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ visitorId: "V1", phone: "12" })
    });
    assert.equal(bad.status, 422);

    const me = await fetch(`${base}/api/auth/me`);
    assert.equal(me.status, 401);

    const missing = await fetch(`${base}/api/nope-route`);
    assert.equal(missing.status, 404);
  } finally {
    server.close();
  }
});
