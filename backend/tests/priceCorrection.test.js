// Run from backend/: node --test tests/priceCorrection.test.js
// The database is faked, so no real data is read or changed. These tests do NOT
// prove real MySQL transaction, rollback or row-lock behaviour.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

// Safety net: no test in this file may open a network or socket connection.
// Installed before the real database modules are imported.
const connections = mock.method(net.Socket.prototype, "connect", () => {
  throw new Error("network connection blocked by test");
});

const { FINANCIAL_FIELDS, parseArgs, correctPrices, runCli, writeBeforeImage } =
  await import("../src/services/priceCorrectionService.js");

const RANGE = { from: "2026-11-01", to: "2026-11-30" };
const ARGS = ["--from=2026-11-01", "--to=2026-11-30"];
const PRICING = { "Vendor Employee": { lunch: 120, subsidy: 0.1 } };

const order = (fields = {}) => ({
  id: 1, source: "EXCEL", date: "2026-11-05", mealType: "lunch", quantity: 1,
  requesterId: "TSC1001", requesterCategory: "Vendor Employee",
  status: "confirmed", paymentStatus: "pending_excel", paymentMethod: null,
  paidAmount: "0.00", paidAt: null, paymentReference: null,
  price: "114.00", originalPrice: "114.00", companyContribution: "11.40",
  payableAmount: "102.60", totalAmount: "114.00", pendingAmount: "102.60",
  ...fields
});

// Updates are staged and only kept if the transaction callback succeeds
function fakeDatabase(orders, { settings = { rolePricing: PRICING }, failOnUpdate } = {}) {
  const db = { updates: [], committed: [], queries: [], transactions: 0 };
  let staged = [];

  db.sequelize = {
    authenticate: async () => {},
    close: mock.fn(async () => {}),
    transaction: async (work) => {
      db.transactions++;
      staged = [];
      const result = await work({ LOCK: { UPDATE: "UPDATE" } });
      db.committed.push(...staged);
      return result;
    }
  };
  db.SystemSettings = { findOne: async () => settings };
  db.Order = {
    findAll: async (query) => { db.queries.push(query); return orders; },
    update: async (values, options) => {
      db.updates.push({ values, options });
      if (db.updates.length === failOnUpdate) throw new Error("update failed");
      staged.push(options.where.id);
    }
  };
  return db;
}

const options = (extra) => ({ save: async () => "before-image.json", log: () => {}, ...extra });
const preview = (db) => correctPrices({ ...RANGE, apply: false }, db, options());
const apply = (db, extra) => correctPrices({ ...RANGE, apply: true }, db, options(extra));

for (const [name, fields] of [
  ["paid", { paymentStatus: "paid", paidAmount: "102.60" }],
  ["completed", { paymentStatus: "completed" }],
  ["due", { paymentStatus: "due" }],
  ["unknown payment status", { paymentStatus: "" }],
  ["cancelled", { status: "cancelled" }],
  ["not_taken", { status: "not_taken" }],
  ["paidAmount above zero", { paidAmount: "10.00" }],
  ["paidAt", { paidAt: "2026-11-06T00:00:00Z" }],
  ["paymentReference", { paymentReference: "EMP-1" }],
  ["paymentMethod", { paymentMethod: "monthly_settlement" }]
]) {
  test(`never updates an order with ${name}`, async () => {
    const db = fakeDatabase([order(fields)]);
    const result = await apply(db);
    assert.equal(result.skipped.length, 1);
    assert.equal(db.updates.length, 0);
  });
}

test("not_taken orders are reported for manual review", async () => {
  const result = await preview(fakeDatabase([order({ status: "not_taken" })]));
  assert.match(result.skipped[0].reason, /manual review/);
  assert.equal(result.skipped[0].currentPricingPayable, 108);
});

for (const status of ["confirmed", "served"]) {
  test(`preview lists an unpaid ${status} order and writes nothing`, async () => {
    const db = fakeDatabase([order({ status })]);
    const result = await preview(db);
    assert.equal(result.changes[0].old.payableAmount, "102.60");
    assert.equal(result.changes[0].new.payableAmount, 108);
    assert.equal(db.updates.length, 0);
    assert.equal(db.transactions, 0);
  });
}

test("preview never writes a before-image", async () => {
  const save = mock.fn();
  await correctPrices({ ...RANGE, apply: false }, fakeDatabase([order()]), options({ save }));
  assert.equal(save.mock.callCount(), 0);
});

test("apply locks rows in ID order and writes only the six approved fields", async () => {
  const db = fakeDatabase([order({ id: 2 }), order({ id: 1 })]);
  await apply(db);
  assert.equal(db.queries[0].lock, "UPDATE");
  assert.deepEqual(db.queries[0].order, [["id", "ASC"]]);
  assert.deepEqual(db.committed, [1, 2]);
  for (const update of db.updates) {
    assert.deepEqual(Object.keys(update.values).sort(), [...FINANCIAL_FIELDS].sort());
    assert.deepEqual(update.options.fields, FINANCIAL_FIELDS);
    for (const field of ["paidAmount", "paidAt", "paymentReference"]) {
      assert.equal(field in update.values, false);
      assert.equal(update.options.fields.includes(field), false);
    }
  }
});

test("the real Sequelize model sends only the six fields and updatedAt", async () => {
  const { sequelize } = await import("../src/config/database.js");
  const { Order } = await import("../src/models/Order.js");
  const send = mock.method(sequelize.getQueryInterface(), "bulkUpdate", async () => 1);
  const values = Object.fromEntries(FINANCIAL_FIELDS.map((field) => [field, 1]));
  await Order.update({ ...values, paidAmount: 9 }, { where: { id: 1 }, fields: FINANCIAL_FIELDS });
  assert.deepEqual(Object.keys(send.mock.calls[0].arguments[1]).sort(), [...FINANCIAL_FIELDS, "updatedAt"].sort());
  send.mock.restore();
});

test("a stale pendingAmount is warned about, not excluded", async () => {
  const result = await preview(fakeDatabase([order({ pendingAmount: "0.00" })]));
  assert.equal(result.changes.length, 1);
  assert.equal(result.warnings.length, 1);
});

test("bad arguments are rejected before the database is loaded", async () => {
  for (const argv of [
    [], ["--from=2026-11-01"], ["--to=2026-11-30"],
    ["--from=2026-02-30", "--to=2026-11-30"], ["--from=01-11-2026", "--to=2026-11-30"],
    ["--from=2026-12-01", "--to=2026-11-30"], [...ARGS, "--force"], [...ARGS, "--apply=false"],
    [...ARGS, "--from=2020-01-01"]
  ]) {
    const load = mock.fn();
    assert.equal(await runCli(argv, load, { logError: () => {} }), 1, argv.join(" "));
    assert.equal(load.mock.callCount(), 0);
  }
  assert.equal(parseArgs(ARGS).apply, false);
  assert.equal(parseArgs([...ARGS, "--apply"]).apply, true);
});

for (const [name, settings] of [
  ["no settings record", null],
  ["no role pricing", { rolePricing: null }],
  ["a text price", { rolePricing: { "Vendor Employee": { lunch: "120", subsidy: 0.1 } } }],
  ["no subsidy", { rolePricing: { "Vendor Employee": { lunch: 120 } } }]
]) {
  test(`aborts without writing when there is ${name}`, async () => {
    const db = fakeDatabase([order()], { settings });
    await assert.rejects(apply(db), /Nothing was changed/);
    assert.equal(db.updates.length, 0);
  });
}

for (const [name, fields, settings, reason] of [
  ["unknown meal type", { mealType: "dinner" }, undefined, /unknown meal type/],
  ["unknown category", { requesterCategory: "Contractor" }, undefined, /unknown category/],
  ["missing price", { mealType: "snacks" }, undefined, /missing price/],
  ["zero payable amount", {}, { rolePricing: { "Vendor Employee": { lunch: 0, subsidy: 0.1 } } }, /zero payable/]
]) {
  test(`skips and reports ${name}`, async () => {
    const db = fakeDatabase([order(fields)], { settings });
    const result = await apply(db);
    assert.match(result.skipped[0].reason, reason);
    assert.equal(db.updates.length, 0);
  });
}

test("unchanged pricing produces no writes and no before-image", async () => {
  const current = order({
    price: "120.00", originalPrice: "120.00", companyContribution: "12.00",
    payableAmount: "108.00", totalAmount: "120.00", pendingAmount: "108.00"
  });
  const db = fakeDatabase([current]);
  const save = mock.fn();
  const result = await apply(db, { save });
  assert.equal(result.unchanged, 1);
  assert.equal(db.updates.length, 0);
  assert.equal(save.mock.callCount(), 0);
});

test("the before-image is written after the lock and before the first update", async () => {
  const db = fakeDatabase([order()]);
  await apply(db, {
    save: async (_directory, record) => {
      assert.equal(db.queries.length, 1);
      assert.equal(db.updates.length, 0);
      assert.equal(record.orders[0].paymentStatus, "pending_excel");
      assert.ok(record.executionId && record.createdAt);
      return "file";
    }
  });
  assert.equal(db.updates.length, 1);
});

test("a before-image failure prevents every update", async () => {
  const db = fakeDatabase([order()]);
  await assert.rejects(apply(db, { save: async () => { throw new Error("disk full"); } }), /disk full/);
  assert.equal(db.updates.length, 0);
});

test("the before-image file is private, verified and never overwritten", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "before-image-"));
  const record = { executionId: "test", createdAt: "2026-12-26T00:00:00.000Z", orders: [] };
  const file = writeBeforeImage(directory, record);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), record);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.throws(() => writeBeforeImage(directory, record), /EEXIST/);
  fs.unlinkSync(file);
  fs.rmdirSync(directory);
});

test("a failed second update reaches the transaction and commits nothing", async () => {
  const db = fakeDatabase([order({ id: 1 }), order({ id: 2 }), order({ id: 3 })], { failOnUpdate: 2 });
  await assert.rejects(apply(db), /update failed/);
  assert.equal(db.updates.length, 2); // no retry and no third update
  assert.deepEqual(db.committed, []);
  assert.equal(db.transactions, 1);
});

test("exit code is 1 on failure and 0 on success, and the connection closes", async () => {
  for (const [failOnUpdate, code] of [[1, 1], [undefined, 0]]) {
    const db = fakeDatabase([order()], { failOnUpdate });
    const result = await runCli([...ARGS, "--apply"], async () => db, options({ logError: () => {} }));
    assert.equal(result, code);
    assert.equal(db.sequelize.close.mock.callCount(), 1);
  }
});

test("a wrong pendingAmount alone counts as a change", async () => {
  const db = fakeDatabase([order({
    price: "120.00", originalPrice: "120.00", companyContribution: "12.00",
    payableAmount: "108.00", totalAmount: "120.00", pendingAmount: "0.00"
  })]);
  const result = await apply(db);
  assert.equal(result.unchanged, 0);
  assert.equal(db.updates[0].values.pendingAmount, 108);
});

test("the date range is inclusive of both calendar days", async () => {
  const { Op } = await import("sequelize");
  const { Order } = await import("../src/models/Order.js");
  const db = fakeDatabase([]);
  await preview(db);
  assert.equal(Order.rawAttributes.date.type.key, "DATEONLY");
  assert.deepEqual(db.queries[0].where.date[Op.between], [RANGE.from, RANGE.to]);
});

test("the connection closes once when authentication fails", async () => {
  const db = fakeDatabase([order()]);
  db.sequelize.authenticate = async () => { throw new Error("no connection"); };
  assert.equal(await runCli(ARGS, async () => db, options({ logError: () => {} })), 1);
  assert.equal(db.sequelize.close.mock.callCount(), 1);
});

for (const [name, paidAmount] of [
  ["null", null], ["undefined", undefined], ["empty", ""], ["non-numeric", "abc"],
  ["NaN", Number.NaN], ["negative", "-1.00"]
]) {
  test(`treats a ${name} paidAmount as unsafe to update`, async () => {
    const db = fakeDatabase([order({ paidAmount })]);
    const result = await apply(db);
    assert.equal(result.skipped[0].reason, "has payment evidence");
    assert.equal(db.updates.length, 0);
  });
}

test("an empty paymentMethod is not treated as payment evidence", async () => {
  const db = fakeDatabase([order({ paymentMethod: "" })]);
  const result = await apply(db);
  assert.equal(result.skipped.length, 0);
  assert.equal(db.updates.length, 1);
});

test("no tested eligible combination writes paidAmount, paidAt or paymentReference", async () => {
  const orders = [];
  for (const status of ["confirmed", "served"]) {
    for (const paymentStatus of ["pending", "pending_excel"]) {
      for (const empty of [null, "", undefined]) {
        for (const paidAmount of ["0.00", "0", 0]) {
          orders.push(order({
            id: orders.length + 1, status, paymentStatus, paidAmount,
            paidAt: empty, paymentReference: empty, paymentMethod: empty
          }));
        }
      }
    }
  }
  const db = fakeDatabase(orders);
  await apply(db);
  assert.equal(db.updates.length, 36);
  for (const { values, options: update } of db.updates) {
    assert.deepEqual(Object.keys(values).sort(), [...FINANCIAL_FIELDS].sort());
    assert.deepEqual(update.fields, FINANCIAL_FIELDS);
  }
});

const RECORD = { executionId: "test", createdAt: "2026-12-26T00:00:00.000Z" };
const newParent = () => fs.mkdtempSync(path.join(os.tmpdir(), "recovery-dir-"));
const modeOf = (file) => fs.statSync(file).mode & 0o777;

test("a new recovery directory is created with 0700", () => {
  const parent = newParent();
  const directory = path.join(parent, "new");
  const file = writeBeforeImage(directory, RECORD);
  assert.equal(modeOf(directory), 0o700);
  assert.equal(modeOf(file), 0o600);
  fs.rmSync(parent, { recursive: true });
});

test("a secure existing directory is used and earlier files are kept", () => {
  const directory = newParent();
  const other = path.join(directory, "earlier.json");
  fs.writeFileSync(other, "keep");

  const file = writeBeforeImage(directory, RECORD);

  assert.equal(modeOf(directory), 0o700);
  assert.equal(modeOf(file), 0o600);
  assert.equal(fs.readFileSync(other, "utf8"), "keep");
  fs.rmSync(directory, { recursive: true });
});

for (const mode of [0o755, 0o750, 0o705, 0o770, 0o701]) {
  test(`an existing directory with mode ${mode.toString(8)} is rejected and left unchanged`, () => {
    const directory = newParent();
    fs.chmodSync(directory, mode);
    assert.throws(() => writeBeforeImage(directory, RECORD), /Unsafe recovery directory/);
    assert.equal(modeOf(directory), mode);
    assert.deepEqual(fs.readdirSync(directory), []);
    fs.rmSync(directory, { recursive: true });
  });
}

// The current user ID is faked, because changing a real owner needs root
test("a directory owned by another user is rejected", () => {
  const directory = newParent();
  const owner = fs.statSync(directory).uid;
  const getuid = mock.method(process, "getuid", () => owner + 1);
  assert.throws(() => writeBeforeImage(directory, RECORD), /Unsafe recovery directory/);
  getuid.mock.restore();
  assert.deepEqual(fs.readdirSync(directory), []);
  fs.rmSync(directory, { recursive: true });
});

test("a symbolic link to a directory is rejected", () => {
  const parent = newParent();
  const target = path.join(parent, "target");
  const link = path.join(parent, "link");
  fs.mkdirSync(target, { mode: 0o700 });
  fs.symlinkSync(target, link);
  assert.throws(() => writeBeforeImage(link, RECORD), /Unsafe recovery directory/);
  assert.deepEqual(fs.readdirSync(target), []);
  fs.rmSync(parent, { recursive: true });
});

test("an unsafe recovery directory prevents every update", async () => {
  const directory = newParent();
  fs.chmodSync(directory, 0o755);
  const db = fakeDatabase([order()]);
  await assert.rejects(apply(db, { directory, save: writeBeforeImage }), /Unsafe recovery directory/);
  assert.equal(db.updates.length, 0);
  fs.rmSync(directory, { recursive: true });
});

// The rollback here is simulated. It does not prove MySQL rolls back.
test("the before-image file remains after a later update fails", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "recovery-rollback-"));
  const db = fakeDatabase([order({ id: 1 }), order({ id: 2 })], { failOnUpdate: 2 });

  await assert.rejects(apply(db, { directory, save: writeBeforeImage }), /update failed/);

  const files = fs.readdirSync(directory);
  assert.equal(files.length, 1);
  const saved = JSON.parse(fs.readFileSync(path.join(directory, files[0]), "utf8"));
  assert.deepEqual(saved.orders.map((item) => item.id), [1, 2]);
  assert.equal(saved.orders[1].old.payableAmount, "102.60");
  assert.equal(saved.orders[1].new.payableAmount, 108);
  assert.deepEqual(db.committed, []);
  fs.unlinkSync(path.join(directory, files[0]));
  fs.rmdirSync(directory);
});

// Keep this test last, so it covers every test above
test("no connection was attempted, and the block applies to mysql2", async () => {
  assert.equal(connections.mock.callCount(), 0);
  const { default: mysql } = await import("mysql2");
  // Port 1 is harmless if the block ever stops working
  assert.throws(() => mysql.createConnection({ host: "127.0.0.1", port: 1 }), /blocked by test/);
  assert.equal(connections.mock.callCount(), 1);
});
