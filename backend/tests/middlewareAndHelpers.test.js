// Run from backend/: node --test tests/middlewareAndHelpers.test.js
// Database calls are mocked, so no real data is read or changed.
import { test, mock, afterEach } from "node:test";
import assert from "node:assert/strict";

const { User, SystemSettings } = await import("../src/models/index.js");
const { requireAuth, requireRole } = await import("../src/middleware/authMiddleware.js");
const { errorHandler, notFoundHandler } = await import("../src/middleware/errorMiddleware.js");
const { validateBody } = await import("../src/middleware/validationMiddleware.js");
const { securityHeaders, simpleRateLimit } = await import("../src/middleware/securityMiddleware.js");
const { createAuthToken, verifyAuthToken } = await import("../src/services/tokenService.js");
const { getBookingStatus, getMealConfig } = await import("../src/services/bookingRules.js");
const { MEAL_CONFIG } = await import("../src/config/constants.js");
const { AppError } = await import("../src/utils/AppError.js");

afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
});

function response() {
  const res = { headers: {} };
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (body) => { res.body = body; return res; };
  res.setHeader = (name, value) => { res.headers[name] = value; };
  return res;
}

// ------------------------------------------------------------------ tokens

test("an auth token carries the user's identity and can be verified", () => {
  const token = createAuthToken({ id: 12, role: "employee", employeeId: "E1", visitorId: null, username: "asha" });
  const payload = verifyAuthToken(token);
  assert.equal(payload.sub, "12");
  assert.equal(payload.role, "employee");
  assert.equal(payload.employeeId, "E1");
  assert.ok(payload.exp > payload.iat);
});

test("a tampered token is rejected", () => {
  const token = createAuthToken({ id: 1, role: "hr" });
  assert.throws(() => verifyAuthToken(`${token}x`), /invalid signature/);
  assert.throws(() => verifyAuthToken("not-a-token"), /jwt malformed/);
});

// ------------------------------------------------------------------ requireAuth

test("requests without a bearer token get 401", async () => {
  for (const authorization of [undefined, "", "Basic abc"]) {
    const res = response();
    let called = false;
    await requireAuth({ headers: { authorization } }, res, () => { called = true; });
    assert.equal(res.statusCode, 401);
    assert.match(res.body.message, /token is required/);
    assert.equal(called, false);
  }
});

test("a garbage token gets 401", async () => {
  const res = response();
  await requireAuth({ headers: { authorization: "Bearer nope" } }, res, () => assert.fail("must not continue"));
  assert.equal(res.statusCode, 401);
  assert.match(res.body.message, /Invalid or expired/);
});

test("a token for a deleted user gets 401", async () => {
  mock.method(User, "findByPk", async () => null);
  const token = createAuthToken({ id: 5, role: "employee" });
  const res = response();
  await requireAuth({ headers: { authorization: `Bearer ${token}` } }, res, () => assert.fail("must not continue"));
  assert.equal(res.statusCode, 401);
  assert.match(res.body.message, /no longer valid/);
});

test("a valid token attaches the user without the password hash", async () => {
  const find = mock.method(User, "findByPk", async () => ({ id: 5, role: "hr", passwordHash: "secret", name: "Hira" }));
  const token = createAuthToken({ id: 5, role: "hr" });
  const req = { headers: { authorization: `Bearer ${token}` } };
  let called = false;
  await requireAuth(req, response(), () => { called = true; });
  assert.equal(called, true);
  assert.deepEqual(req.user, { id: 5, role: "hr", name: "Hira" });
  assert.equal(find.mock.calls[0].arguments[0], "5");
});

// ------------------------------------------------------------------ requireRole

test("requireRole lets matching roles through and blocks everyone else", () => {
  const guard = requireRole("hr", "staff");
  let called = 0;
  guard({ user: { role: "staff" } }, response(), () => { called += 1; });
  assert.equal(called, 1);

  for (const req of [{ user: { role: "employee" } }, {}]) {
    const res = response();
    guard(req, res, () => assert.fail("must not continue"));
    assert.equal(res.statusCode, 403);
  }
});

// ------------------------------------------------------------------ error handlers

test("the error handler uses the error's status code and message", () => {
  const res = response();
  errorHandler(new AppError("Nope.", 409), {}, res, () => {});
  assert.equal(res.statusCode, 409);
  assert.deepEqual(res.body, { message: "Nope." });
});

test("the error handler defaults to a 500 response", () => {
  const res = response();
  errorHandler(new Error(""), {}, res, () => {});
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { message: "Internal server error." });
});

test("unknown routes get a 404", () => {
  const res = response();
  notFoundHandler({}, res);
  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.body, { message: "Route not found." });
});

// ------------------------------------------------------------------ validation

test("validateBody enforces required, pattern and minimum rules", () => {
  const check = validateBody([
    { field: "month", required: true, pattern: /^\d{4}-\d{2}$/ },
    { field: "qty", min: 1, message: "Quantity is too small." }
  ]);
  const run = (body) => { let error = null; check({ body }, null, (e) => { error = e ?? null; }); return error; };

  assert.equal(run({ month: "2027-01", qty: 2 }), null);
  assert.equal(run({ month: "2027-01" }), null); // qty is optional
  assert.equal(run({ month: "  " }).statusCode, 422);
  assert.match(run({}).message, /month is required/);
  assert.match(run({ month: "Jan" }).message, /format is invalid/);
  assert.equal(run({ month: "2027-01", qty: 0 }).message, "Quantity is too small.");
});

// ------------------------------------------------------------------ security

test("security headers are set on every response", () => {
  const res = response();
  let called = false;
  securityHeaders({}, res, () => { called = true; });
  assert.equal(called, true);
  assert.deepEqual(res.headers, {
    "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer"
  });
});

test("the rate limiter blocks a client after its limit and recovers after the window", () => {
  mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  const limit = simpleRateLimit({ windowMs: 1000, max: 2 });
  const hit = (ip) => { let error = null; limit({ ip }, null, (e) => { error = e ?? null; }); return error; };

  assert.equal(hit("1.1.1.1"), null);
  assert.equal(hit("1.1.1.1"), null);
  const blocked = hit("1.1.1.1");
  assert.equal(blocked.statusCode, 429);
  assert.equal(hit("2.2.2.2"), null); // other clients are unaffected

  mock.timers.tick(1001);
  assert.equal(hit("1.1.1.1"), null);
});

// ------------------------------------------------------------------ booking rules

function mealSettings() {
  mock.method(SystemSettings, "findOne", async () => ({ mealConfig: MEAL_CONFIG, rolePricing: { visitor: { subsidy: 1 } } }));
}

test("getMealConfig returns one meal's settings", async () => {
  mealSettings();
  assert.equal((await getMealConfig("lunch")).price, 95);
  assert.equal(await getMealConfig("dinner"), undefined);
});

test("booking is allowed before the cutoff on a working day", async () => {
  mealSettings();
  const status = await getBookingStatus({ mealType: "lunch", date: "2027-01-04", now: new Date(2027, 0, 4, 12, 30) });
  assert.deepEqual(status, { allowed: true, dayName: "Monday", mealLabel: "Lunch", price: 95 });
});

test("booking is refused after the cutoff, with a message for the order size", async () => {
  mealSettings();
  const late = new Date(2027, 0, 4, 12, 31);
  assert.match((await getBookingStatus({ mealType: "lunch", date: "2027-01-04", now: late })).reason, /Orders close 30 minutes before lunch/);
  assert.match((await getBookingStatus({ mealType: "lunch", date: "2027-01-04", now: late, isBulk: true })).reason, /4 hours/);
  assert.match((await getBookingStatus({ mealType: "lunch", date: "2027-01-04", now: late, quantity: 11 })).reason, /4 hours/);
});

test("booking is refused for weekends and unknown meals", async () => {
  mealSettings();
  const now = new Date(2027, 0, 1, 8);
  assert.match((await getBookingStatus({ mealType: "lunch", date: "2027-01-02", now })).reason, /Monday to Friday/);
  assert.match((await getBookingStatus({ mealType: "dinner", date: "2027-01-04", now })).reason, /Invalid meal type/);
});
