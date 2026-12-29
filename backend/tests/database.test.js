// Run from backend/: node --test tests/database.test.js
// The Sequelize connection is mocked, so no real database is contacted.
import { test, mock, afterEach } from "node:test";
import assert from "node:assert/strict";

const { sequelize, connectDatabase } = await import("../src/config/database.js");

afterEach(() => mock.restoreAll());

function mockConnection(onQuery = async () => {}) {
  mock.method(console, "log", () => {});
  mock.method(console, "error", () => {});
  const authenticate = mock.method(sequelize, "authenticate", async () => {});
  const sync = mock.method(sequelize, "sync", async () => {});
  const query = mock.method(sequelize, "query", async (sql) => onQuery(sql));
  return { authenticate, sync, query };
}

test("connecting authenticates, creates tables and ensures every column", async () => {
  const { authenticate, sync, query } = mockConnection();
  await connectDatabase();

  assert.equal(authenticate.mock.callCount(), 1);
  assert.equal(sync.mock.callCount(), 1);
  const statements = query.mock.calls.map((call) => call.arguments[0]);
  assert.equal(statements.length, 13);
  assert.ok(statements.includes("ALTER TABLE Reviews ADD hrResponse TEXT;"));
  assert.ok(statements.includes("ALTER TABLE Users ADD deletedAt DATETIME;"));
  assert.ok(statements.includes("ALTER TABLE Orders ADD billingMonth VARCHAR(7);"));
});

test("columns that already exist do not stop the start-up", async () => {
  const { query } = mockConnection(async () => {
    throw Object.assign(new Error("Duplicate column name"), { parent: { errno: 1060 } });
  });
  await connectDatabase();
  assert.equal(query.mock.callCount(), 13); // every migration was still attempted
});

test("an unexpected migration error is logged but does not stop the start-up", async () => {
  mockConnection(async (sql) => {
    if (sql.includes("hrRespondedAt")) throw new Error("permission denied");
  });
  await connectDatabase();
  const logged = console.error.mock.calls.map((call) => call.arguments.join(" "));
  assert.ok(logged.some((line) => /permission denied/.test(line)));
});

test("a failed connection is reported to the caller", async () => {
  mockConnection();
  mock.method(sequelize, "authenticate", async () => { throw new Error("connection refused"); });
  await assert.rejects(connectDatabase(), /connection refused/);
  assert.equal(sequelize.sync.mock.callCount(), 0);
});
