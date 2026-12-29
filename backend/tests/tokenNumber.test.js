// Run from backend/: node --test tests/tokenNumber.test.js
// Database calls are mocked, so no real data is read or changed.
import { test, mock, afterEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

const { Order, SystemSettings } = await import("../src/models/index.js");
const { generateTokenNumber } = await import("../src/utils/tokenNumber.js");
const { placeOrder } = await import("../src/services/bookingService.js");

afterEach(() => mock.restoreAll());

const collision = () => Object.assign(new Error("duplicate"), { name: "SequelizeUniqueConstraintError" });

function book() {
  mock.method(SystemSettings, "findOne", async () => ({
    mealConfig: { lunch: { label: "Lunch", price: 95 } },
    rolePricing: { visitor: { subsidy: 1 } },
    weeklyMenu: {}
  }));
  return placeOrder({
    date: "2027-01-04", mealType: "lunch", quantity: 1, isSpecial: true,
    user: { role: "visitor", name: "Guest" }
  });
}

test("format is TOK- followed by 9 digits", () => {
  for (let i = 0; i < 500; i++) assert.match(generateTokenNumber(), /^TOK-\d{9}$/);
});

test("tokens in a sample are unique", () => {
  const tokens = new Set(Array.from({ length: 500 }, generateTokenNumber));
  assert.equal(tokens.size, 500);
});

test("lowest and highest values keep the format", () => {
  const random = mock.method(crypto, "randomInt", () => 0);
  assert.equal(generateTokenNumber(), "TOK-000000000");
  random.mock.mockImplementation((_min, max) => max - 1);
  assert.equal(generateTokenNumber(), "TOK-999999999");
});

test("booking retries after a collision and the QR text matches", async () => {
  let calls = 0;
  mock.method(Order, "create", async (data) => {
    if (++calls === 1) throw collision();
    return { get: () => data };
  });
  const order = await book();
  assert.equal(calls, 2);
  assert.equal(order.verificationQrText, `canteen://serve?token=${order.tokenNumber}`);
});

test("booking stops after 3 collisions", async () => {
  const create = mock.method(Order, "create", async () => { throw collision(); });
  await assert.rejects(book(), /duplicate/);
  assert.equal(create.mock.callCount(), 3);
});

test("other database errors are not retried", async () => {
  const create = mock.method(Order, "create", async () => { throw new Error("db down"); });
  await assert.rejects(book(), /db down/);
  assert.equal(create.mock.callCount(), 1);
});
