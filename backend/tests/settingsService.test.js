// Run from backend/: node --test tests/settingsService.test.js
// Database calls are mocked, so no real data is read or changed.
import { test, mock, afterEach } from "node:test";
import assert from "node:assert/strict";

const { SystemSettings } = await import("../src/models/index.js");
const settings = await import("../src/services/settingsService.js");

afterEach(() => mock.restoreAll());

const storedPricing = {
  Officer: { subsidy: 0.5 },
  visitor: { subsidy: 1 }
};

test("missing settings are created with the default role pricing", async () => {
  mock.method(SystemSettings, "findOne", async () => null);
  const create = mock.method(SystemSettings, "create", async (data) => ({ get: () => data }));

  const result = await settings.getSystemSettings();
  const created = create.mock.calls[0].arguments[0];

  assert.equal(created.key, "default");
  assert.deepEqual(Object.keys(created.rolePricing).sort(), ["Non-Officer", "Officer", "Vendor Employee", "visitor"]);
  assert.equal(created.rolePricing.visitor.subsidy, 1);
  assert.equal(created.rolePricing["Vendor Employee"].lunch, 114);
  assert.ok(created.mealConfig.lunch);
  assert.ok(created.weeklyMenu);
  assert.equal(result.key, "default");
});

test("valid stored settings are returned unchanged and nothing is written", async () => {
  const stored = { key: "default", rolePricing: storedPricing, mealConfig: { lunch: {} } };
  mock.method(SystemSettings, "findOne", async () => stored);
  const update = mock.method(SystemSettings, "update", async () => [1]);
  const create = mock.method(SystemSettings, "create", async () => ({}));

  assert.equal(await settings.getSystemSettings(), stored);
  assert.equal(update.mock.callCount(), 0);
  assert.equal(create.mock.callCount(), 0);
});

test("a visitor subsidy below 100% is migrated to the default pricing", async () => {
  const outdated = { key: "default", rolePricing: { visitor: { subsidy: 0.5 } } };
  const migrated = { key: "default", rolePricing: { visitor: { subsidy: 1 } } };
  const find = mock.method(SystemSettings, "findOne", async () => (find.mock.callCount() === 0 ? outdated : migrated));
  const update = mock.method(SystemSettings, "update", async () => [1]);

  const result = await settings.getSystemSettings();

  assert.equal(update.mock.callCount(), 1);
  assert.equal(update.mock.calls[0].arguments[0].rolePricing.visitor.subsidy, 1);
  assert.deepEqual(update.mock.calls[0].arguments[1], { where: { key: "default" } });
  assert.equal(result, migrated);
});

test("settings without role pricing are repaired with the defaults", async () => {
  const repaired = { key: "default", rolePricing: { visitor: { subsidy: 1 } } };
  const find = mock.method(SystemSettings, "findOne", async () => (find.mock.callCount() === 0
    ? { key: "default", rolePricing: null }
    : repaired));
  const update = mock.method(SystemSettings, "update", async () => [1]);

  assert.equal(await settings.getSystemSettings(), repaired);
  assert.equal(update.mock.callCount(), 1);
  assert.equal(update.mock.calls[0].arguments[0].rolePricing["Vendor Employee"].subsidy, 0.1);
});

test("getMealConfigFromSettings returns only the meal config", async () => {
  mock.method(SystemSettings, "findOne", async () => ({ rolePricing: storedPricing, mealConfig: { lunch: { price: 1 } } }));
  assert.deepEqual(await settings.getMealConfigFromSettings(), { lunch: { price: 1 } });
});

for (const [name, field] of [
  ["updateMealConfig", "mealConfig"],
  ["updateWeeklyMenu", "weeklyMenu"],
  ["updateRolePricing", "rolePricing"]
]) {
  test(`${name} saves ${field} and returns the fresh settings`, async () => {
    const fresh = { key: "default", rolePricing: storedPricing };
    mock.method(SystemSettings, "findOne", async () => fresh);
    const update = mock.method(SystemSettings, "update", async () => [1]);
    const value = { changed: true };

    assert.equal(await settings[name](value), fresh);
    assert.deepEqual(update.mock.calls[0].arguments, [{ [field]: value }, { where: { key: "default" } }]);
  });
}
