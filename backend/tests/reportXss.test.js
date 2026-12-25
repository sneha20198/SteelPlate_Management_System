// Run from backend/: node --test tests/reportXss.test.js
// Database calls are mocked, so no real data is read or changed.
import { test, mock } from "node:test";
import assert from "node:assert/strict";

const { Order, SystemSettings } = await import("../src/models/index.js");
const { handleHrReportExport } = await import("../src/controllers/reportController.js");

test("BUG-14: exported report escapes user-controlled values", async () => {
  const payload = `<img src=x onerror=alert(1)>"'&`;
  const order = {
    status: "not_taken", paymentStatus: "paid", userRole: "employee", source: "self",
    quantity: 1, mealType: "lunch", mealLabel: payload, requesterId: payload,
    requesterName: payload, requesterCategory: payload,
    originalPrice: 95, payableAmount: 50, companyContribution: 45
  };
  mock.method(SystemSettings, "findOne", async () => ({ mealConfig: {}, rolePricing: { visitor: { subsidy: 1 } } }));
  mock.method(Order, "update", async () => [0]);
  mock.method(Order, "findAll", async () => [{ ...order, price: 95 }, { ...order, price: 100 }]);

  let html;
  let failure;
  await handleHrReportExport(
    { query: { fromDate: payload, toDate: payload } },
    { setHeader() {}, send(body) { html = body; } },
    (error) => { failure = error; }
  );

  assert.equal(failure, undefined);
  assert.ok(!html.includes("<img"), "raw payload found in report");
  assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;&quot;&#39;&amp;"));
  assert.ok(html.includes("Rs.&nbsp;190.00"), "currency formatting changed");
  assert.ok(html.trim().endsWith("</html>"));
});
