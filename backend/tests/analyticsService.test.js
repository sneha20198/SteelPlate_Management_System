// Run from backend/: node --test tests/analyticsService.test.js
// Database calls are mocked, so no real data is read or changed.
import { test, mock, afterEach } from "node:test";
import assert from "node:assert/strict";

const { Order, SystemSettings, User } = await import("../src/models/index.js");
const { getEmployeeSummary, getHrSummary } = await import("../src/services/analyticsService.js");

afterEach(() => mock.restoreAll());

function mockSettings() {
  mock.method(SystemSettings, "findOne", async () => ({
    mealConfig: {},
    rolePricing: { visitor: { subsidy: 1 } }
  }));
  mock.method(Order, "update", async () => [0]);
}

const employeeOrder = {
  requesterId: "E1", userRole: "employee", date: "2027-01-04", mealType: "lunch", quantity: 2,
  status: "confirmed", source: "self", originalPrice: 200, totalAmount: 200,
  companyContribution: 90, payableAmount: 110, paidAmount: 0, pendingAmount: 110
};

const visitorOrder = {
  requesterId: "VIS-1", userRole: "visitor", date: "2027-01-05", mealType: "lunch", quantity: 1,
  status: "served", source: "self", originalPrice: 100, totalAmount: 100,
  companyContribution: 0, payableAmount: 100, paidAmount: 50, pendingAmount: 50
};

// payableAmount is null, so the total amount is used instead
const fallbackOrder = {
  requesterId: "E1", userRole: "employee", date: "2027-01-06", mealType: "snacks", quantity: 1,
  status: "confirmed", source: "self", originalPrice: null, totalAmount: "50",
  companyContribution: null, payableAmount: null, paidAmount: "5", pendingAmount: "45"
};

const cancelledOrder = { ...employeeOrder, status: "cancelled", date: "2027-01-07" };
const bulkOrder = { ...employeeOrder, source: "bulk", date: "2027-01-08" };

function mockEmployee(orders, user = { name: "Asha", employeeId: "E1", designation: "Eng", department: "IT" }) {
  mockSettings();
  mock.method(User, "findOne", async () => user);
  mock.method(Order, "findAll", async () => orders);
}

test("employee summary totals exclude cancelled orders and bulk orders", async () => {
  mockEmployee([employeeOrder, visitorOrder, fallbackOrder, cancelledOrder, bulkOrder]);
  const summary = await getEmployeeSummary("E1");

  assert.deepEqual(summary.user, { name: "Asha", employeeId: "E1", designation: "Eng", department: "IT" });
  assert.equal(summary.history.length, 4); // bulk removed, cancelled kept for the list
  assert.equal(summary.totalExpense, 200 + 100 + 50);
  // visitor orders are fully company-borne
  assert.equal(summary.totalCompanyContribution, 90 + 100 + 0);
  assert.equal(summary.totalPayable, 110 + 0 + 50);
  assert.equal(summary.pendingExpense, 110 + 0 + 45);
  assert.equal(summary.paidExpense, 0 + 0 + 5);
});

test("visitor rows are shown as paid by the company subsidy", async () => {
  mockEmployee([visitorOrder]);
  const { history } = await getEmployeeSummary("VIS-1");
  assert.equal(history[0].companyContribution, 100);
  assert.equal(history[0].payableAmount, 0);
  assert.equal(history[0].pendingAmount, 0);
  assert.equal(history[0].paidAmount, 0); // served visitor orders show no cash received
  assert.equal(history[0].paymentStatus, "paid");
  assert.equal(history[0].paymentMethod, "company_subsidy");
});

test("an unserved visitor order keeps its paid amount", async () => {
  mockEmployee([{ ...visitorOrder, status: "confirmed" }]);
  const { history } = await getEmployeeSummary("VIS-1");
  assert.equal(history[0].paidAmount, 50);
});

test("employee summary groups by month and by day", async () => {
  mockEmployee([employeeOrder, { ...fallbackOrder, billingMonth: "2027-02" }]);
  const summary = await getEmployeeSummary("E1");

  assert.deepEqual(summary.byMonth.map((m) => m.month), ["2027-02", "2027-01"]); // newest first
  const january = summary.byMonth.find((m) => m.month === "2027-01");
  assert.equal(january.orders, 2);
  assert.deepEqual(january.days["2027-01-04"], { originalCost: 200, companyContribution: 90, payableAmount: 110 });

  assert.deepEqual(summary.byDay["2027-01-04"], { originalCost: 200, companyContribution: 90, payableAmount: 110 });
  // falls back to totalAmount when payableAmount is missing
  assert.equal(summary.byDay["2027-01-06"].payableAmount, 50);
  assert.equal(summary.byDay["2027-01-06"].originalCost, 50);
});

test("an unknown employee returns user null and zero totals", async () => {
  mockEmployee([], null);
  const summary = await getEmployeeSummary("NOPE");
  assert.equal(summary.user, null);
  assert.equal(summary.totalExpense, 0);
  assert.deepEqual(summary.byMonth, []);
});

const hrOrders = [
  { requesterId: "E1", requesterName: "Asha", requesterCategory: "Officer", department: "IT", userRole: "employee",
    source: "self", status: "confirmed", date: "2027-01-04", billingMonth: "2027-01", mealType: "lunch", quantity: 2,
    originalPrice: 180, companyContribution: 81, payableAmount: 99, paidAmount: 0, pendingAmount: 99 },
  { requesterId: "E1", requesterName: "Asha", requesterCategory: "Officer", department: "IT", userRole: "employee",
    source: "self", status: "served", date: "2027-01-05", billingMonth: "2027-01", mealType: "snacks", quantity: 1,
    originalPrice: 30, companyContribution: 13.5, payableAmount: 16.5, paidAmount: 16.5, pendingAmount: 0 },
  { requesterId: "HR-1", requesterName: "Hira", requesterCategory: "Officer", userRole: "hr",
    source: "bulk", status: "confirmed", date: "2027-02-01", billingMonth: "2027-02", mealType: "breakfast", quantity: 5,
    originalPrice: 200, companyContribution: 200, payableAmount: 0, paidAmount: 0, pendingAmount: 0 },
  { requesterId: "VIS-1", requesterName: "Guest", requesterCategory: "visitor", userRole: "visitor",
    source: "self", status: "confirmed", date: "2027-01-06", billingMonth: null, mealType: "lunch", quantity: 1,
    originalPrice: 100, companyContribution: 100, payableAmount: 0, paidAmount: 0, pendingAmount: 0 },
  { requesterId: "E2", requesterName: "Guest of E2", requesterCategory: "visitor", userRole: "visitor",
    source: "self", status: "confirmed", date: "2027-01-07", billingMonth: "2027-01", mealType: "snacks", quantity: 1,
    originalPrice: 30, companyContribution: 10, payableAmount: 20, paidAmount: 0, pendingAmount: 20 },
  { requesterId: "E3", requesterCategory: "Officer", userRole: "employee", source: "self", status: "cancelled",
    date: "2027-01-08", mealType: "lunch", quantity: 9, originalPrice: 900, payableAmount: 900 }
];

test("HR summary: cancelled orders are excluded and special orders are grouped", async () => {
  mock.method(Order, "findAll", async () => hrOrders);
  const summary = await getHrSummary();

  assert.equal(summary.orderVolume, 5);
  const byCategory = Object.fromEntries(summary.costsByCategory.map((c) => [c.category, c]));
  assert.deepEqual(byCategory.Officer, {
    category: "Officer", actualCost: 210, companyContribution: 94.5, employeePayable: 115.5,
    orders: 3, bf: 0, ln: 2, sn: 1
  });
  assert.equal(byCategory["Special Guest (Offline)"].actualCost, 200);
  assert.equal(byCategory["Special Guest (Offline)"].bf, 5);
  assert.equal(byCategory.visitor.employeePayable, 20);
  assert.equal(byCategory.visitor.ln, 1);
});

test("HR summary: payables per employee and per visitor", async () => {
  mock.method(Order, "findAll", async () => hrOrders);
  const summary = await getHrSummary();

  const employees = Object.fromEntries(summary.payablesByEmployee.map((e) => [e.requesterId, e]));
  assert.deepEqual(Object.keys(employees).sort(), ["E1", "E2", "HR-1"]); // VIS- guests are skipped
  assert.equal(employees.E1.amount, 115.5);
  assert.equal(employees.E1.paidAmount, 16.5);
  assert.equal(employees.E1.pendingAmount, 99);
  assert.equal(employees.E1.orders, 3);
  assert.deepEqual(employees.E1.byMonth["2027-01"], {
    month: "2027-01", amount: 115.5, paidAmount: 16.5, pendingAmount: 99, orders: 3
  });

  assert.deepEqual(summary.payablesByVisitor.map((v) => v.requesterId).sort(), ["E2", "VIS-1"]);
  assert.ok(summary.payablesByVisitor.every((v) => v.requesterCategory === "Visitor" && v.department === "Guest"));
  assert.equal(summary.visitorOrders.length, 2);
  const guestOfE2 = summary.payablesByVisitor.find((v) => v.requesterId === "E2");
  assert.equal(guestOfE2.amount, 20);
  assert.equal(guestOfE2.pendingAmount, 20);
  assert.equal(guestOfE2.byMonth["2027-01"].pendingAmount, 20);
});

test("HR summary: charts", async () => {
  mock.method(Order, "findAll", async () => hrOrders);
  const { chartData, orderAnalytics } = await getHrSummary();

  const meals = Object.fromEntries(chartData.mealTypeStats.map((m) => [m.name, m.value]));
  assert.deepEqual(meals, { lunch: 3, snacks: 2, breakfast: 5 });

  const week = Object.fromEntries(chartData.dayOfWeekStats.map((d) => [d.name, d.value]));
  assert.deepEqual(week, {
    Monday: 7, Tuesday: 1, Wednesday: 1, Thursday: 1, Friday: 0, Saturday: 0, Sunday: 0
  });
  assert.equal(chartData.dayOfWeekStats.length, 7);

  const roles = Object.fromEntries(chartData.roleStats.map((r) => [r.name, r.value]));
  assert.deepEqual(roles, { Officer: 3, "Special Guest (Offline)": 5, visitor: 2 });
  assert.deepEqual(chartData.dayMealBreakdown.Monday, { breakfast: 5, lunch: 2, snacks: 0 });
  assert.deepEqual(chartData.trendData.map((t) => t.name),
    ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-02-01"]);

  assert.deepEqual(orderAnalytics.map((m) => m.month), ["2027-02", "2027-01"]);
  const january = orderAnalytics[1];
  assert.deepEqual(january.meals.lunch, { qty: 3, people: 2 });
  assert.deepEqual(january.meals.snacks, { qty: 2, people: 2 });
  assert.deepEqual(january.roles.Officer, { qty: 3, people: 1 });
});

test("HR summary: month filter keeps only that billing month", async () => {
  mock.method(Order, "findAll", async () => hrOrders);
  const summary = await getHrSummary("2027-02");
  assert.equal(summary.orderVolume, 1);
  assert.deepEqual(summary.costsByCategory.map((c) => c.category), ["Special Guest (Offline)"]);
});

test("HR summary: unknown category and unknown meal type do not crash", async () => {
  mock.method(Order, "findAll", async () => [
    { requesterId: "X", userRole: "employee", source: "self", status: "confirmed", date: "2027-01-04",
      mealType: "dinner", quantity: 1, totalAmount: 10 }
  ]);
  const summary = await getHrSummary();
  assert.equal(summary.costsByCategory[0].category, "Unknown");
  assert.equal(summary.costsByCategory[0].employeePayable, 10); // totalAmount fallback
  assert.deepEqual(summary.orderAnalytics[0].meals.lunch, { qty: 0, people: 0 });
});
