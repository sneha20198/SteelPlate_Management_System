// Run from backend/: node --test tests/hrUsers.test.js
// Database calls are mocked, so no real data is read or changed.
import { test, mock, afterEach } from "node:test";
import assert from "node:assert/strict";

const { User } = await import("../src/models/index.js");
const { getUsers, addUser, removeUser } = await import("../src/controllers/hrController.js");

afterEach(() => mock.restoreAll());

function response() {
  const res = {};
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (body) => { res.body = body; return res; };
  return res;
}

const employeeBody = { name: "Asha", role: "employee", employeeCategory: "Officer", employeeId: "E1", phone: "999", department: "IT" };

test("getUsers never returns password hashes and includes removed users", async () => {
  const find = mock.method(User, "findAll", async () => [{ id: 1 }]);
  const res = response();
  await getUsers({}, res);
  assert.deepEqual(res.body, [{ id: 1 }]);
  const options = find.mock.calls[0].arguments[0];
  assert.deepEqual(options.attributes, { exclude: ["passwordHash"] });
  assert.equal(options.paranoid, false);
});

test("getUsers reports a database failure as 500", async () => {
  mock.method(User, "findAll", async () => { throw new Error("db down"); });
  const res = response();
  await getUsers({}, res);
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, { error: "Failed to fetch users", details: "db down" });
});

test("addUser creates an employee with the employee ID and no visitor ID", async () => {
  mock.method(User, "findOne", async () => null);
  const create = mock.method(User, "create", async (data) => ({ id: 3, ...data }));
  const res = response();
  await addUser({ body: employeeBody }, res);

  assert.equal(res.statusCode, 201);
  const data = create.mock.calls[0].arguments[0];
  assert.equal(data.employeeId, "E1");
  assert.equal(data.visitorId, null);
  assert.equal(data.status, "active");
});

test("addUser creates a visitor with the visitor ID and no employee ID", async () => {
  mock.method(User, "findOne", async () => null);
  const create = mock.method(User, "create", async (data) => ({ id: 4, ...data }));
  const res = response();
  await addUser({ body: { name: "Guest", role: "visitor", visitorId: "VIS-9", phone: "888" } }, res);

  assert.equal(res.statusCode, 201);
  assert.equal(create.mock.calls[0].arguments[0].visitorId, "VIS-9");
  assert.equal(create.mock.calls[0].arguments[0].employeeId, null);
});

test("addUser rejects missing fields without touching the database", async () => {
  const find = mock.method(User, "findOne", async () => null);
  const create = mock.method(User, "create", async () => ({}));

  for (const body of [{}, { name: "A", role: "employee" }, { name: "A", phone: "1" }]) {
    const res = response();
    await addUser({ body }, res);
    assert.equal(res.statusCode, 400);
    assert.match(res.body.error, /Name, Role, and Phone are required/);
  }

  const noEmployeeId = response();
  await addUser({ body: { name: "A", role: "employee", phone: "1" } }, noEmployeeId);
  assert.equal(noEmployeeId.body.error, "Employee ID is required.");

  const noVisitorId = response();
  await addUser({ body: { name: "A", role: "visitor", phone: "1" } }, noVisitorId);
  assert.equal(noVisitorId.body.error, "Visitor ID is required.");

  assert.equal(find.mock.callCount(), 0);
  assert.equal(create.mock.callCount(), 0);
});

test("addUser refuses an ID that is already used, including by removed users", async () => {
  const create = mock.method(User, "create", async () => ({}));
  const find = mock.method(User, "findOne", async () => ({ deletedAt: null }));
  const active = response();
  await addUser({ body: employeeBody }, active);
  assert.equal(active.statusCode, 400);
  assert.equal(active.body.error, "Identity ID 'E1' already exists in the system.");
  assert.equal(find.mock.calls[0].arguments[0].paranoid, false);

  mock.restoreAll();
  mock.method(User, "findOne", async () => ({ deletedAt: new Date() }));
  const removed = response();
  await addUser({ body: employeeBody }, removed);
  assert.match(removed.body.error, /\(previously removed\)/);
  assert.equal(create.mock.callCount(), 0);
});

test("addUser reports a database failure as 500", async () => {
  mock.method(User, "findOne", async () => { throw new Error("db down"); });
  const res = response();
  await addUser({ body: employeeBody }, res);
  assert.equal(res.statusCode, 500);
  assert.equal(res.body.error, "Failed to add user");
});

test("removeUser soft-deletes an existing user", async () => {
  const destroy = mock.fn(async () => {});
  mock.method(User, "findByPk", async () => ({ destroy }));
  const res = response();
  await removeUser({ params: { id: 5 } }, res);
  assert.deepEqual(res.body, { message: "User removed successfully" });
  assert.equal(destroy.mock.callCount(), 1);
});

test("removeUser returns 404 for an unknown user and 500 on failure", async () => {
  mock.method(User, "findByPk", async () => null);
  const missing = response();
  await removeUser({ params: { id: 5 } }, missing);
  assert.equal(missing.statusCode, 404);

  mock.restoreAll();
  mock.method(User, "findByPk", async () => { throw new Error("db down"); });
  const failed = response();
  await removeUser({ params: { id: 5 } }, failed);
  assert.equal(failed.statusCode, 500);
  assert.equal(failed.body.details, "db down");
});
