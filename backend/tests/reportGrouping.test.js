// Run from backend/: node --test tests/reportGrouping.test.js
// Database calls are mocked, so no real data is read or changed.
import { test, mock, afterEach } from "node:test";
import assert from "node:assert/strict";

const { Order, SystemSettings } = await import("../src/models/index.js");
const { generateReport } = await import("../src/services/reportService.js");

afterEach(() => mock.restoreAll());

const order = (fields) => ({
  status: "served", userRole: "employee", source: "self", quantity: 1,
  mealType: "lunch", mealLabel: "Lunch", requesterName: "Name",
  price: 95, originalPrice: 95, companyContribution: 45, payableAmount: 50,
  ...fields
});

async function groupsFor(orders) {
  mock.method(SystemSettings, "findOne", async () => ({ mealConfig: {}, rolePricing: { visitor: { subsidy: 1 } } }));
  mock.method(Order, "update", async () => [0]);
  mock.method(Order, "findAll", async () => orders);
  const report = await generateReport({ fromDate: "2026-12-01", toDate: "2026-12-31" });
  return report.data.find((cat) => cat.categoryKey === "Employee Orders").employees;
}

const summary = (groups) => groups.map((g) => [g.id, g.totalOrders]).sort();

test("orders with the same requester ID are grouped", async () => {
  const groups = await groupsFor([
    order({ id: 1, requesterId: "TSC1001", quantity: 2 }),
    order({ id: 2, requesterId: "TSC1001" })
  ]);
  assert.deepEqual(summary(groups), [["TSC1001", 3]]);
});

test("orders without a requester ID stay separate, labelled by order ID", async () => {
  const groups = await groupsFor([order({ id: 7, requesterId: "" }), order({ id: 8, requesterId: null })]);
  assert.deepEqual(summary(groups), [["GUEST-7", 1], ["GUEST-8", 1]]);
});

test("rows with neither ID stay separate and the result is repeatable", async () => {
  const orders = [order({ requesterId: "" }), order({ requesterId: "" })];
  const first = summary(await groupsFor(orders));
  mock.restoreAll();
  assert.deepEqual(first, [["GUEST-ROW-0", 1], ["GUEST-ROW-1", 1]]);
  assert.deepEqual(summary(await groupsFor(orders)), first);
});

test("a missing name is shown as Unknown", async () => {
  const groups = await groupsFor([order({ id: 1, requesterId: "", requesterName: "" })]);
  assert.equal(groups[0].name, "Unknown");
});

test("a repeated record stays in one group", async () => {
  const record = order({ id: 7, requesterId: "" });
  assert.deepEqual(summary(await groupsFor([record, record])), [["GUEST-7", 2]]);
});

test("a real requester ID never merges with a fallback label", async () => {
  const groups = await groupsFor([
    order({ id: 1, requesterId: "GUEST-7" }),
    order({ id: 7, requesterId: "" })
  ]);
  assert.equal(groups.length, 2);
});
