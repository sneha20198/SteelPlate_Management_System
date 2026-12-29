// Run from backend/: node --test tests/paymentService.test.js
// Database calls are mocked, so no real data is read or changed.
import { test, mock, afterEach } from "node:test";
import assert from "node:assert/strict";

const { Order } = await import("../src/models/index.js");
const { getPendingEmployeePayments, settleEmployeePayments } = await import("../src/services/paymentService.js");

afterEach(() => mock.restoreAll());

test("pending payments are totalled per month, newest month first", async () => {
  const find = mock.method(Order, "findAll", async () => [
    { date: "2027-01-04", billingMonth: "2027-01", quantity: 2, payableAmount: "10.50" },
    { date: "2027-01-05", billingMonth: "2027-01", quantity: 1, payableAmount: 4.5 },
    { date: "2027-02-01", billingMonth: null, quantity: 3, payableAmount: null }
  ]);
  const result = await getPendingEmployeePayments("E1");

  assert.equal(find.mock.calls[0].arguments[0].where.requesterId, "E1");
  assert.equal(result.totalDue, 15);
  assert.deepEqual(result.months.map((m) => [m.month, m.amount, m.orders]), [
    ["2027-02", 0, 3], // falls back to the month of the date
    ["2027-01", 15, 3]
  ]);
  assert.match(result.months[1].qrText, /^upi:\/\/pay\?pa=canteen\.pay@tatasteel/);
  assert.match(result.months[1].qrText, /am=15&cu=INR/);
  assert.match(result.months[1].qrText, /Employee%20dues%20E1%202027-01/);
});

test("no pending orders gives a zero total", async () => {
  mock.method(Order, "findAll", async () => []);
  assert.deepEqual(await getPendingEmployeePayments("E1"), { totalDue: 0, months: [] });
});

test("settling with no months is rejected with 422", async () => {
  const find = mock.method(Order, "findAll", async () => []);
  for (const months of [undefined, [], [null, ""]]) {
    await assert.rejects(
      settleEmployeePayments({ requesterId: "E1", months, actorId: "A" }),
      (error) => error.statusCode === 422 && /at least one month/.test(error.message)
    );
  }
  assert.equal(find.mock.callCount(), 0);
});

test("settling when nothing is pending is rejected with 404", async () => {
  mock.method(Order, "findAll", async () => []);
  await assert.rejects(
    settleEmployeePayments({ requesterId: "E1", months: ["2027-01"], actorId: "A" }),
    (error) => error.statusCode === 404
  );
});

test("settling marks each order paid and saves it", async () => {
  const makeOrder = (amount, month) => ({ payableAmount: amount, billingMonth: month, save: mock.fn(async () => {}) });
  const orders = [makeOrder("40.00", "2027-01"), makeOrder(60, "2027-02")];
  const find = mock.method(Order, "findAll", async () => orders);

  const result = await settleEmployeePayments({
    requesterId: "E1", months: ["2027-02", "2027-01", "2027-01"], actorId: "HR-9"
  });

  assert.deepEqual(find.mock.calls[0].arguments[0].where.billingMonth.constructor, Object);
  assert.equal(result.totalPaid, 100);
  assert.deepEqual(result.months, ["2027-01", "2027-02"]); // de-duplicated and sorted
  assert.equal(result.createdBy, "HR-9");
  assert.match(result.paymentReference, /^EMP-\d{1,8}$/);

  for (const order of orders) {
    assert.equal(order.save.mock.callCount(), 1);
    assert.equal(order.paymentStatus, "paid");
    assert.equal(order.paymentMethod, "monthly_settlement");
    assert.equal(order.paymentReference, result.paymentReference);
    assert.equal(order.paidAmount, order.payableAmount);
    assert.equal(order.pendingAmount, 0);
    assert.equal(order.paidAt, result.paidAt);
  }
});

test("a failed save is reported to the caller", async () => {
  const order = { payableAmount: 10, billingMonth: "2027-01", save: async () => { throw new Error("db down"); } };
  mock.method(Order, "findAll", async () => [order]);
  await assert.rejects(
    settleEmployeePayments({ requesterId: "E1", months: ["2027-01"], actorId: "A" }),
    /db down/
  );
});
