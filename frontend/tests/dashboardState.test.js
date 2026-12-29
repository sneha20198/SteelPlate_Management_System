// Run from frontend/: node --test tests/dashboardState.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchDashboard, viewDashboard } from "../src/utils/dashboardState.js";

const data = { orders: [{ tokenNumber: "TOK-000000001" }] };

test("logged out: the protected API is not called", async () => {
  let calls = 0;
  const result = await fetchDashboard(undefined, async () => { calls++; });
  assert.equal(calls, 0);
  assert.deepEqual(viewDashboard(undefined, result), { dashboard: null, error: "", loading: false });
});

test("after login: loading, then the data", async () => {
  assert.equal(viewDashboard("a", null).loading, true);
  const result = await fetchDashboard("a", async () => data);
  assert.deepEqual(viewDashboard("a", result), { dashboard: data, error: "", loading: false });
});

test("logout hides the data", async () => {
  const result = await fetchDashboard("a", async () => data);
  assert.equal(viewDashboard(undefined, result).dashboard, null);
});

test("another user never sees the previous user's data", async () => {
  const result = await fetchDashboard("a", async () => data);
  const view = viewDashboard("b", result);
  assert.equal(view.dashboard, null);
  assert.equal(view.loading, true);
});

test("errors are reported without data", async () => {
  const result = await fetchDashboard("a", async () => { throw new Error("offline"); });
  assert.deepEqual(viewDashboard("a", result), { dashboard: null, error: "offline", loading: false });
});
