// Run from backend/: node --test tests/bookingService.test.js
// Database calls and the clock are mocked, so no real data is read or changed.
import { test, mock, afterEach } from "node:test";
import assert from "node:assert/strict";

const { Order, Review, SystemSettings } = await import("../src/models/index.js");
const { MEAL_CONFIG } = await import("../src/config/constants.js");
const service = await import("../src/services/bookingService.js");

const PRICING = {
  Officer: { breakfast: 40, lunch: 90, snacks: 30, subsidy: 0.45 },
  "Vendor Employee": { breakfast: 65, lunch: 114, snacks: 53, subsidy: 0.1 },
  visitor: { breakfast: 0, lunch: 0, snacks: 0, subsidy: 1 }
};

// Freeze "now" to a local date and time (month is zero-based)
function at(...parts) {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: new Date(...parts) });
}

function settings() {
  mock.method(SystemSettings, "findOne", async () => ({
    mealConfig: MEAL_CONFIG,
    rolePricing: PRICING,
    weeklyMenu: { Monday: { lunch: ["Rice", "Dal"] } }
  }));
}

afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
});

const officer = { role: "employee", employeeId: "E1", employeeCategory: "Officer", name: "Asha", department: "IT", id: 7 };

function mockCreate() {
  return mock.method(Order, "create", async (data) => ({ get: () => data }));
}

// ---------------------------------------------------------------- placing orders

test("an officer's order is priced with the role subsidy and left pending", async () => {
  at(2027, 0, 4, 8);
  settings();
  const create = mockCreate();

  const order = await service.placeOrder({ date: "2027-01-04", mealType: "lunch", quantity: 2, user: officer });

  assert.equal(order.originalPrice, 180);
  assert.equal(order.companyContribution, 81);
  assert.equal(order.payableAmount, 99);
  assert.equal(order.paymentStatus, "pending");
  assert.equal(order.pendingAmount, 99);
  assert.equal(order.paidAmount, 0);
  assert.equal(order.billingMonth, "2027-01");
  assert.equal(order.status, "confirmed");
  assert.equal(order.requesterId, "E1");
  assert.equal(order.dayName, "Monday");
  assert.deepEqual(order.menuItems, ["Rice", "Dal"]);
  assert.match(order.tokenNumber, /^TOK-\d{9}$/);
  assert.equal(order.verificationQrText, `canteen://serve?token=${order.tokenNumber}`);
  assert.equal(create.mock.callCount(), 1);
});

test("an unknown employee category falls back to the Vendor Employee prices", async () => {
  at(2027, 0, 4, 8);
  settings();
  mockCreate();
  const order = await service.placeOrder({
    date: "2027-01-04", mealType: "lunch", quantity: 1,
    user: { role: "employee", employeeId: "E2", employeeCategory: "Intern", name: "Ravi" }
  });
  assert.equal(order.originalPrice, 114);
  assert.equal(order.companyContribution, 11.4);
  assert.equal(order.payableAmount, 102.6);
});

test("an order with nothing payable is marked paid by the company subsidy", async () => {
  at(2027, 0, 4, 8);
  settings();
  mockCreate();
  const order = await service.placeOrder({
    date: "2027-01-04", mealType: "lunch", quantity: 1,
    user: { role: "visitor", visitorId: "VIS-1", name: "Guest" }
  });
  assert.equal(order.payableAmount, 0);
  assert.equal(order.paymentStatus, "paid");
  assert.equal(order.paymentMethod, "company_subsidy");
  assert.equal(order.requesterId, "VIS-1");
});

test("a special order skips the deadline rules and is fully company-borne", async () => {
  at(2027, 0, 4, 20); // long after the lunch window
  settings();
  mockCreate();
  const order = await service.placeOrder({
    date: "2027-01-04", mealType: "lunch", quantity: 1, isSpecial: true, source: "HR_SPECIAL",
    user: officer, reason: "VIP"
  });
  assert.equal(order.companyContribution, 90);
  assert.equal(order.payableAmount, 0);
  assert.equal(order.dayName, "Special Override");
  assert.equal(order.mealLabel, "Lunch");
  assert.equal(order.reason, "VIP");
});

test("orders after the cutoff are rejected", async () => {
  at(2027, 0, 4, 12, 45); // lunch closes at 12:30
  settings();
  const create = mockCreate();
  await assert.rejects(
    service.placeOrder({ date: "2027-01-04", mealType: "lunch", quantity: 1, user: officer }),
    (error) => error.statusCode === 400 && /Orders close 30 minutes before lunch/.test(error.message)
  );
  assert.equal(create.mock.callCount(), 0);
});

test("orders on weekends are rejected", async () => {
  at(2027, 0, 1, 8);
  settings();
  await assert.rejects(
    service.placeOrder({ date: "2027-01-02", mealType: "lunch", quantity: 1, user: officer }),
    /Monday to Friday/
  );
});

test("an invalid meal type is rejected", async () => {
  at(2027, 0, 4, 8);
  settings();
  await assert.rejects(
    service.placeOrder({ date: "2027-01-04", mealType: "dinner", quantity: 1, user: officer }),
    /Invalid meal type/
  );
});

test("a bulk order is fully company-borne and records the approver", async () => {
  at(2027, 0, 4, 8);
  settings();
  mockCreate();
  const order = await service.placeBulkOrder({
    user: { ...officer, role: "hr", name: "Hira" }, date: "2027-01-04", mealType: "lunch", quantity: 20, note: "Audit"
  });
  assert.equal(order.source, "bulk");
  assert.equal(order.payableAmount, 0);
  assert.equal(order.companyContribution, 1800);
  assert.equal(order.requesterName, "Hira");
  assert.equal(order.reason, "Audit | Approved by: Hira");
  assert.deepEqual(order.guestDetails, { note: "Audit", isGuestHospitality: true });
});

test("a bulk order needs four hours notice", async () => {
  at(2027, 0, 4, 10); // lunch is at 13:00, so the cutoff was 09:00
  settings();
  await assert.rejects(
    service.placeBulkOrder({ user: officer, date: "2027-01-04", mealType: "lunch", quantity: 20, note: "x" }),
    /at least 4 hours/
  );
});

test("a token collision is retried and other errors are not", async () => {
  at(2027, 0, 4, 8);
  settings();
  const collision = Object.assign(new Error("duplicate"), { name: "SequelizeUniqueConstraintError" });
  let calls = 0;
  mock.method(Order, "create", async (data) => {
    calls += 1;
    if (calls === 1) throw collision;
    return { get: () => data };
  });
  const order = await service.placeOrder({ date: "2027-01-04", mealType: "lunch", quantity: 1, user: officer });
  assert.equal(calls, 2);
  assert.ok(order.tokenNumber);

  mock.method(Order, "create", async () => { throw new Error("db down"); });
  await assert.rejects(
    service.placeOrder({ date: "2027-01-04", mealType: "lunch", quantity: 1, user: officer }),
    /db down/
  );
});

// ---------------------------------------------------------------- monthly orders

test("monthly orders are created for each working day still open", async () => {
  at(2027, 0, 4, 8);
  settings();
  const create = mockCreate();
  const orders = await service.placeMonthlyOrders({
    user: officer, mealType: "lunch", startDate: "2027-01-04", endDate: "2027-01-10"
  });
  assert.deepEqual(orders.map((o) => o.date), ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08"]);
  assert.ok(orders.every((o) => o.source === "monthly" && o.quantity === 1));
  assert.equal(create.mock.callCount(), 5);
});

test("monthly orders skip days whose deadline has passed", async () => {
  at(2027, 0, 5, 8); // the 4th is over, so only the 5th onward is open
  settings();
  mockCreate();
  const orders = await service.placeMonthlyOrders({
    user: officer, mealType: "lunch", startDate: "2027-01-04", endDate: "2027-01-06"
  });
  assert.deepEqual(orders.map((o) => o.date), ["2027-01-05", "2027-01-06"]);
});

test("monthly orders reject bad date ranges", async () => {
  at(2027, 0, 4, 8);
  settings();
  const args = { user: officer, mealType: "lunch" };
  await assert.rejects(service.placeMonthlyOrders({ ...args, startDate: "2027-01-08", endDate: "2027-01-04" }),
    (error) => error.statusCode === 422 && /earlier than start/.test(error.message));
  await assert.rejects(service.placeMonthlyOrders({ ...args, startDate: "2027-01-09", endDate: "2027-01-10" }),
    /No working days/);
  at(2027, 1, 1, 8);
  await assert.rejects(service.placeMonthlyOrders({ ...args, startDate: "2027-01-04", endDate: "2027-01-08" }),
    /past the ordering deadline/);
});

// ---------------------------------------------------------------- status sync

test("order statuses: only past orders are expired in the morning", async () => {
  at(2027, 0, 4, 8);
  settings();
  const update = mock.method(Order, "update", async () => [0]);
  await service.syncOrderStatuses();
  assert.equal(update.mock.callCount(), 1);
  assert.deepEqual(update.mock.calls[0].arguments[0], { status: "not_taken" });
  assert.equal(update.mock.calls[0].arguments[1].where.status, "confirmed");
});

test("order statuses: meals whose window has closed today are expired", async () => {
  settings();
  const update = mock.method(Order, "update", async () => [0]);

  at(2027, 0, 4, 14, 0); // lunch ends at 14:00 exactly, so it is still open
  await service.syncOrderStatuses();
  assert.deepEqual(update.mock.calls.slice(1).map((c) => c.arguments[1].where.mealType), ["breakfast"]);

  update.mock.resetCalls();
  at(2027, 0, 4, 14, 1);
  await service.syncOrderStatuses();
  assert.deepEqual(update.mock.calls.slice(1).map((c) => c.arguments[1].where.mealType), ["breakfast", "lunch"]);
  assert.ok(update.mock.calls.slice(1).every((c) => c.arguments[1].where.date === "2027-01-04"));
});

// ---------------------------------------------------------------- reads

test("the dashboard returns the user's own orders, reviews and timings", async () => {
  at(2027, 0, 4, 8);
  settings();
  mock.method(Order, "update", async () => [0]);
  const orders = mock.method(Order, "findAll", async () => [{ id: 1 }]);
  const reviews = mock.method(Review, "findAll", async () => [{ id: 2 }]);

  const data = await service.getDashboardData(officer);

  assert.equal(data.today, "2027-01-04");
  assert.deepEqual(data.orders, [{ id: 1 }]);
  assert.deepEqual(data.reviews, [{ id: 2 }]);
  assert.deepEqual(data.timings.lunch, { start: "13:00", end: "14:00" });
  assert.equal(data.workingDates[0], "2027-01-04");
  assert.equal(data.rolePricing.Officer.subsidy, 0.45);
  assert.equal(orders.mock.calls[0].arguments[0].where.requesterId, "E1");
  assert.equal(reviews.mock.calls[0].arguments[0].where.createdBy, "E1");
});

test("staff and users without an id see no personal records", async () => {
  at(2027, 0, 4, 8);
  settings();
  mock.method(Order, "update", async () => [0]);
  const orders = mock.method(Order, "findAll", async () => [{ id: 1 }]);
  const reviews = mock.method(Review, "findAll", async () => [{ id: 2 }]);

  for (const user of [{ role: "staff", username: "kitchen" }, { role: "employee" }]) {
    const data = await service.getDashboardData(user);
    assert.deepEqual(data.orders, []);
    assert.deepEqual(data.reviews, []);
  }
  assert.equal(orders.mock.callCount(), 0);
  assert.equal(reviews.mock.callCount(), 0);
});

test("orders by requester are synced first and sorted newest first", async () => {
  at(2027, 0, 4, 8);
  settings();
  const update = mock.method(Order, "update", async () => [0]);
  const find = mock.method(Order, "findAll", async () => [{ id: 3 }]);
  assert.deepEqual(await service.getOrdersByRequester("E1"), [{ id: 3 }]);
  assert.ok(update.mock.callCount() >= 1);
  assert.equal(find.mock.calls[0].arguments[0].where.requesterId, "E1");
  assert.equal(find.mock.calls[0].arguments[0].raw, true);
});

test("the staff view counts today's meals by type, status and category", async () => {
  at(2027, 0, 4, 8);
  settings();
  mock.method(Order, "update", async () => [0]);
  const row = (o) => ({ date: "2027-01-04", quantity: 1, status: "confirmed", source: "self", userRole: "employee", ...o });
  mock.method(Order, "findAll", async () => [
    row({ mealType: "breakfast", requesterCategory: "Officer", quantity: 2 }),
    row({ mealType: "lunch", requesterCategory: "Non-Officer", status: "served" }),
    row({ mealType: "lunch", requesterCategory: "Vendor Employee", status: "not_taken" }),
    row({ mealType: "snacks", requesterCategory: "visitor", userRole: "visitor" }),
    row({ mealType: "lunch", requesterCategory: "Officer", source: "HR_SPECIAL", quantity: 3 }),
    row({ date: "2027-01-05", mealType: "lunch", requesterCategory: "Officer" })
  ]);

  const view = await service.getStaffView();
  const { summary } = view;

  assert.equal(view.todayOrders.length, 5);
  assert.equal(view.futureOrders.length, 1);
  assert.equal(summary.todayMealCount, 8);
  assert.equal(summary.breakfastCount, 2);
  assert.equal(summary.lunchCount, 5);
  assert.equal(summary.snacksCount, 1);
  assert.equal(summary.confirmedCount, 3);
  assert.equal(summary.servedCount, 1);
  assert.equal(summary.pendingVerification, 6);
  assert.equal(summary.notTakenCount, 1);
  assert.deepEqual(summary.officer, { total: 5, bf: 2, ln: 3, sn: 0 });
  assert.deepEqual(summary.nonOfficer, { total: 1, bf: 0, ln: 1, sn: 0 });
  assert.deepEqual(summary.vendor, { total: 1, bf: 0, ln: 1, sn: 0 });
  assert.deepEqual(summary.visitor, { total: 1, bf: 0, ln: 0, sn: 1 });
  assert.deepEqual(summary.special, { total: 3, bf: 0, ln: 3, sn: 0 });
  assert.equal(summary.futureOrderCount, 1);
});

// ---------------------------------------------------------------- serving tokens

function tokenOrder(overrides = {}) {
  return {
    tokenNumber: "TOK-1", date: new Date().toISOString().split("T")[0], mealType: "lunch", mealLabel: "Lunch",
    status: "confirmed", save: mock.fn(async () => {}),
    get() { return { tokenNumber: this.tokenNumber, status: this.status, servedAt: this.servedAt }; },
    ...overrides
  };
}

test("a valid token is marked served", async () => {
  at(2027, 0, 4, 13, 30);
  settings();
  const order = tokenOrder();
  mock.method(Order, "findOne", async () => order);
  const result = await service.verifyToken("TOK-1");
  assert.equal(result.status, "served");
  assert.ok(result.servedAt);
  assert.equal(order.save.mock.callCount(), 1);
});

test("tokens are rejected when they cannot be served", async () => {
  at(2027, 0, 4, 13, 30);
  settings();
  const cases = [
    [null, 404, /Token not found/],
    [tokenOrder({ date: "2000-01-01" }), 400, /scheduled date/],
    [tokenOrder({ status: "served", servedAt: "2027-01-04T08:00:00.000Z" }), 409, /already been served/],
    [tokenOrder({ status: "served" }), 409, /previously/],
    [tokenOrder({ status: "cancelled" }), 400, /cancelled/],
    [tokenOrder({ status: "not_taken" }), 400, /expired/],
    [tokenOrder({ status: "pending" }), 400, /Invalid order status/]
  ];
  for (const [order, statusCode, message] of cases) {
    mock.method(Order, "findOne", async () => order);
    await assert.rejects(service.verifyToken("TOK-1"), (error) => error.statusCode === statusCode && message.test(error.message));
    mock.restoreAll();
    settings();
  }

  at(2027, 0, 4, 8); // before the lunch window
  const early = tokenOrder();
  mock.method(Order, "findOne", async () => early);
  await assert.rejects(service.verifyToken("TOK-1"), /Service window closed/);
  assert.equal(early.save.mock.callCount(), 0);
});

// ---------------------------------------------------------------- reviews

const reviewer = { id: 9, employeeId: "E1" };

test("a served order from today can be reviewed", async () => {
  at(2027, 0, 4, 15);
  const create = mock.method(Review, "create", async (data) => ({ get: () => data }));
  const find = mock.method(Order, "findOne", async () => ({ id: 5, date: "2027-01-04", status: "served" }));

  const review = await service.addReview({ tokenNumber: "TOK-1", rating: 5, comment: "Good", user: reviewer });

  assert.deepEqual(find.mock.calls[0].arguments[0].where, { tokenNumber: "TOK-1", requesterId: "E1" });
  assert.equal(create.mock.calls[0].arguments[0].LinkedOrderId, 5);
  assert.equal(review.createdBy, "E1");
  assert.equal(review.rating, 5);
});

test("reviews are rejected for unknown, old or unserved orders", async () => {
  at(2027, 0, 4, 15);
  for (const [order, statusCode] of [
    [null, 404],
    [{ id: 5, date: "2027-01-03", status: "served" }, 400],
    [{ id: 5, date: "2027-01-04", status: "confirmed" }, 400]
  ]) {
    mock.method(Order, "findOne", async () => order);
    await assert.rejects(
      service.addReview({ tokenNumber: "TOK-1", rating: 5, comment: "", user: reviewer }),
      (error) => error.statusCode === statusCode
    );
    mock.restoreAll();
  }
});

test("HR sees every review while others see only their own", async () => {
  const find = mock.method(Review, "findAll", async () => []);
  await service.getReviews({ role: "hr", employeeId: "H1" });
  assert.equal("where" in find.mock.calls[0].arguments[0], false);

  await service.getReviews({ role: "employee", employeeId: "E1" });
  assert.deepEqual(find.mock.calls[1].arguments[0].where, { createdBy: "E1" });

  assert.deepEqual(await service.getReviews({ role: "employee" }), []);
  assert.equal(find.mock.callCount(), 2);
});

test("HR can respond to a review", async () => {
  at(2027, 0, 4, 15);
  const review = { save: mock.fn(async () => {}), get() { return { hrResponse: this.hrResponse }; } };
  mock.method(Review, "findByPk", async () => review);
  const result = await service.respondToReview({ reviewId: 1, response: "Thanks" });
  assert.equal(result.hrResponse, "Thanks");
  assert.ok(review.hrRespondedAt);
  assert.equal(review.save.mock.callCount(), 1);

  mock.method(Review, "findByPk", async () => null);
  await assert.rejects(service.respondToReview({ reviewId: 2, response: "x" }), (error) => error.statusCode === 404);
});

test("special orders are listed newest first", async () => {
  const find = mock.method(Order, "findAll", async () => [{ id: 1 }]);
  assert.deepEqual(await service.getSpecialOrders(), [{ id: 1 }]);
  assert.deepEqual(find.mock.calls[0].arguments[0].where, { source: "HR_SPECIAL" });
});

// ---------------------------------------------------------------- changing orders

function editableOrder(overrides = {}) {
  return {
    date: "2027-01-04", price: 90, quantity: 1, originalPrice: 90, companyContribution: 40.5, payableAmount: 49.5,
    paymentStatus: "pending", pendingAmount: 49.5, save: mock.fn(async () => {}),
    get() { return { quantity: this.quantity, originalPrice: this.originalPrice, companyContribution: this.companyContribution, payableAmount: this.payableAmount, pendingAmount: this.pendingAmount }; },
    ...overrides
  };
}

test("changing the quantity reprices the order at the same subsidy", async () => {
  at(2027, 0, 4, 8);
  const order = editableOrder();
  mock.method(Order, "findByPk", async () => order);
  const result = await service.updateOrderQuantity({ orderId: 1, quantity: "3" });
  assert.deepEqual(result, {
    quantity: 3, originalPrice: 270, companyContribution: 121.5, payableAmount: 148.5, pendingAmount: 148.5
  });
  assert.equal(order.save.mock.callCount(), 1);
});

test("changing the quantity of a paid order keeps the pending amount at zero", async () => {
  at(2027, 0, 4, 8);
  const order = editableOrder({ paymentStatus: "paid", pendingAmount: 0 });
  mock.method(Order, "findByPk", async () => order);
  const result = await service.updateOrderQuantity({ orderId: 1, quantity: 2 });
  assert.equal(result.payableAmount, 99);
  assert.equal(result.pendingAmount, 0);
});

test("quantity changes are rejected for bad input, missing or locked orders", async () => {
  at(2027, 0, 4, 8);
  mock.method(Order, "findByPk", async () => null);
  await assert.rejects(service.updateOrderQuantity({ orderId: 1, quantity: 2 }), (error) => error.statusCode === 404);

  mock.method(Order, "findByPk", async () => editableOrder());
  for (const quantity of ["abc", 0, -1]) {
    await assert.rejects(service.updateOrderQuantity({ orderId: 1, quantity }), (error) => error.statusCode === 400);
  }

  mock.method(Order, "findByPk", async () => editableOrder({ date: "2026-12-01" }));
  await assert.rejects(service.updateOrderQuantity({ orderId: 1, quantity: 2 }), (error) => error.statusCode === 403);
});

// ---------------------------------------------------------------- cancelling

function cancellable(overrides = {}) {
  return {
    requesterId: "E1", status: "confirmed", source: "self", date: "2027-01-05", mealType: "lunch", mealLabel: "Lunch",
    save: mock.fn(async () => {}),
    get() { return { status: this.status }; },
    ...overrides
  };
}

test("an owner can cancel an order before the deadline", async () => {
  at(2027, 0, 4, 8);
  settings();
  const order = cancellable();
  mock.method(Order, "findOne", async () => order);
  assert.deepEqual(await service.cancelOrder({ tokenNumber: "TOK-1", user: officer }), { status: "cancelled" });
  assert.equal(order.save.mock.callCount(), 1);
});

test("HR can cancel anyone's recent order, and special orders skip the deadline", async () => {
  at(2027, 0, 5, 12, 30); // after the cancellation deadline for lunch on the 5th
  settings();
  const hr = { role: "hr", employeeId: "H1" };
  mock.method(Order, "findOne", async () => cancellable());
  assert.deepEqual(await service.cancelOrder({ tokenNumber: "TOK-1", user: hr }), { status: "cancelled" });

  mock.method(Order, "findOne", async () => cancellable({ source: "HR_SPECIAL" }));
  assert.deepEqual(await service.cancelOrder({ tokenNumber: "TOK-2", user: officer }), { status: "cancelled" });
});

test("cancellation is refused when it is not allowed", async () => {
  at(2027, 0, 5, 12); // lunch starts 13:00, so the deadline was 11:30
  settings();
  const hr = { role: "hr", employeeId: "H1" };
  const cases = [
    [null, officer, 404, /not found/],
    [cancellable({ requesterId: "E2" }), officer, 403, /not authorized/],
    [cancellable({ status: "cancelled" }), officer, 400, /already cancelled/],
    [cancellable({ status: "served" }), officer, 400, /already been served/],
    [cancellable({ date: "2026-12-01" }), hr, 403, /Audit Lock/],
    [cancellable({ date: "2027-01-04" }), officer, 400, /Cancellation period has ended/],
    [cancellable(), officer, 400, /deadline passed/]
  ];
  for (const [order, user, statusCode, message] of cases) {
    mock.method(Order, "findOne", async () => order);
    await assert.rejects(
      service.cancelOrder({ tokenNumber: "TOK-1", user }),
      (error) => error.statusCode === statusCode && message.test(error.message)
    );
    mock.restoreAll();
    settings();
  }
});

// ---------------------------------------------------------------- bulk settlement

test("pending dues are grouped per employee, largest first", async () => {
  mock.method(Order, "findAll", async () => [
    { requesterId: "E1", requesterName: "Asha", requesterCategory: "Officer", requesterDesignation: "Eng", department: "IT", payableAmount: "10.5" },
    { requesterId: "E2", requesterName: "Ravi", requesterCategory: "Vendor Employee", department: "Ops", payableAmount: 80 },
    { requesterId: "E1", requesterName: "Asha", requesterCategory: "Officer", payableAmount: 20 },
    { requesterId: "E3", requesterName: "Zed", payableAmount: null }
  ]);
  const count = mock.method(Order, "count", async () => 4);

  const result = await service.getPendingPaymentsSummary("2027-01");

  assert.deepEqual(result.pending.map((p) => [p.requesterId, p.totalPending, p.orderCount]), [
    ["E2", 80, 1], ["E1", 30.5, 2], ["E3", 0, 1]
  ]);
  assert.equal(result.pending[1].designation, "Eng");
  assert.equal(result.hasSettled, true);
  assert.equal(result.settledCount, 4);
  assert.equal(count.mock.calls[0].arguments[0].where.billingMonth, "2027-01");
});

test("a month with nothing settled reports hasSettled false", async () => {
  mock.method(Order, "findAll", async () => []);
  mock.method(Order, "count", async () => 0);
  assert.deepEqual(await service.getPendingPaymentsSummary("2027-01"), { pending: [], hasSettled: false, settledCount: 0 });
});

test("bulk settlement only touches the selected employees' pending orders", async () => {
  const update = mock.method(Order, "update", async () => [3]);
  const result = await service.bulkSettlePayments({ month: "2027-01", requesterIds: ["E1", "E2"] });

  const [values, options] = update.mock.calls[0].arguments;
  assert.equal(values.paymentStatus, "paid");
  assert.equal(values.pendingAmount, 0);
  assert.equal(values.paymentMethod, "salary_deduction_bulk");
  assert.ok(values.paidAt);
  assert.equal(options.where.billingMonth, "2027-01");
  assert.equal(Object.getOwnPropertySymbols(options.where.requesterId).length, 1);
  assert.match(result.message, /3 orders across 2 employees/);
});

test("bulk settlement needs at least one employee", async () => {
  const update = mock.method(Order, "update", async () => [0]);
  for (const requesterIds of [undefined, []]) {
    await assert.rejects(
      service.bulkSettlePayments({ month: "2027-01", requesterIds }),
      (error) => error.statusCode === 400
    );
  }
  assert.equal(update.mock.callCount(), 0);
});
