// Run from backend/: node --test tests/bootstrapService.test.js
// Database calls are mocked, so no real data is read or changed.
import { test, mock, afterEach } from "node:test";
import assert from "node:assert/strict";

const { Order, Review, SystemSettings, User } = await import("../src/models/index.js");
const { seedDatabaseIfEmpty, runMaintenancePatches } = await import("../src/services/bootstrapService.js");
const { seedUsers, seedOrders, seedReviews } = await import("../src/data/seedData.js");
const { employeeRegistry, visitorRegistry, staffAccounts } = await import("../src/data/masterData.js");

afterEach(() => mock.restoreAll());

function silenceConsole() {
  mock.method(console, "log", () => {});
  mock.method(console, "error", () => {});
}

test("seeding is skipped when users already exist", async () => {
  mock.method(User, "count", async () => 3);
  const create = mock.method(User, "bulkCreate", async () => []);
  await seedDatabaseIfEmpty();
  assert.equal(create.mock.callCount(), 0);
});

test("seeding an empty database creates users, settings, orders and reviews", async () => {
  silenceConsole();
  mock.method(User, "count", async () => 0);
  mock.method(User, "bulkCreate", async (rows) => rows);
  const settings = mock.method(SystemSettings, "create", async () => ({}));
  const orders = mock.method(Order, "bulkCreate", async () => []);
  const reviews = mock.method(Review, "bulkCreate", async (rows) => rows);

  await seedDatabaseIfEmpty();

  assert.equal(settings.mock.calls[0].arguments[0].key, "default");
  assert.equal(orders.mock.calls[0].arguments[0].length, seedOrders.length);
  const created = reviews.mock.calls[0].arguments[0];
  assert.equal(created.length, seedReviews.length);
  assert.ok(created.every((review) => review.createdBy === "TSC1001"));
});

test("maintenance patch zeroes the payable amount of bulk orders that still charge", async () => {
  silenceConsole();
  let saved = 0;
  const wrong = { payableAmount: "45.50", originalPrice: 100, save: async () => { saved += 1; } };
  const right = { payableAmount: "0", originalPrice: 100, save: async () => { saved += 100; } };
  mock.method(Order, "findAll", async () => [wrong, right]);

  await runMaintenancePatches();

  assert.equal(saved, 1);
  assert.equal(wrong.payableAmount, 0);
  assert.equal(wrong.companyContribution, 100);
  assert.equal(wrong.paymentStatus, "paid");
  assert.equal(wrong.paymentMethod, "company_subsidy");
  assert.equal(right.paymentStatus, undefined);
});

test("maintenance patch logs a failure instead of throwing", async () => {
  const logged = mock.method(console, "error", () => {});
  mock.method(Order, "findAll", async () => { throw new Error("db down"); });
  await runMaintenancePatches();
  assert.match(logged.mock.calls[0].arguments.join(" "), /db down/);
});

test("seed users include hashed staff credentials and unique identifiers", async () => {
  const users = await seedUsers();
  const staff = users.find((user) => user.username === "canteen.staff");
  assert.ok(staff.passwordHash.startsWith("$2"));
  const ids = users.map((user) => user.employeeId || user.visitorId || user.username);
  assert.equal(new Set(ids).size, ids.length);
});

test("master data lists are populated", () => {
  assert.ok(employeeRegistry.length > 0);
  assert.ok(visitorRegistry.length > 0);
  assert.ok(staffAccounts.length > 0);
});
