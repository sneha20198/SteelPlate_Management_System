// Run from frontend/: node --test tests/api.test.js
// fetch, localStorage and window are replaced with in-memory fakes, so no network request is made.
import { test, mock, afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key)
};
globalThis.window = { location: { href: "/hr" } };

const { api, setAuthToken, getAuthToken, API_BASE_URL } = await import("../src/config/api.js");

function reply(body, { status = 200, ok = status < 400, text } = {}) {
  return { ok, status, json: async () => body, text: async () => text ?? "", blob: async () => ({ size: 3 }) };
}

function mockFetch(response) {
  return mock.method(globalThis, "fetch", async () => response);
}

beforeEach(() => {
  setAuthToken("");
  store.clear();
  globalThis.window.location.href = "/hr";
});

afterEach(() => mock.restoreAll());

test("the auth token can be set, read and cleared", () => {
  assert.equal(getAuthToken(), "");
  setAuthToken("abc");
  assert.equal(getAuthToken(), "abc");
  setAuthToken(null);
  assert.equal(getAuthToken(), "");
});

test("a GET request sends the bearer token and returns the JSON body", async () => {
  setAuthToken("abc");
  const fetchMock = mockFetch(reply({ ok: true }));
  assert.deepEqual(await api.getDashboard(), { ok: true });

  const [url, options] = fetchMock.mock.calls[0].arguments;
  assert.equal(url, `${API_BASE_URL}/api/dashboard`);
  assert.equal(options.headers.Authorization, "Bearer abc");
  assert.equal(options.headers["Content-Type"], undefined);
});

test("requests made while logged out carry no Authorization header", async () => {
  const fetchMock = mockFetch(reply({}));
  await api.getSettings();
  assert.equal("Authorization" in fetchMock.mock.calls[0].arguments[1].headers, false);
});

test("a JSON POST is sent with a JSON content type", async () => {
  const fetchMock = mockFetch(reply({ id: 1 }));
  await api.placeOrder({ mealType: "lunch" });
  const [url, options] = fetchMock.mock.calls[0].arguments;
  assert.ok(url.endsWith("/api/orders"));
  assert.equal(options.method, "POST");
  assert.equal(options.headers["Content-Type"], "application/json");
  assert.equal(options.body, JSON.stringify({ mealType: "lunch" }));
});

test("a file upload is sent as form data without a JSON content type", async () => {
  const fetchMock = mockFetch(reply({ results: [] }));
  const form = new FormData();
  form.append("file", new Blob(["x"]), "orders.xlsx");
  await api.uploadOfflineOrders(form);
  const options = fetchMock.mock.calls[0].arguments[1];
  assert.equal(options.body, form);
  assert.equal("Content-Type" in options.headers, false);
});

test("an error response throws the most specific message available", async () => {
  mockFetch(reply({ details: "Detailed", error: "Generic", message: "Msg" }, { status: 400 }));
  await assert.rejects(api.getDashboard(), { message: "Detailed" });

  mockFetch(reply({ error: "Generic", message: "Msg" }, { status: 400 }));
  await assert.rejects(api.getDashboard(), { message: "Generic" });

  mockFetch(reply({ message: "Msg" }, { status: 422 }));
  await assert.rejects(api.getDashboard(), { message: "Msg" });

  mockFetch(reply({}, { status: 500 }));
  await assert.rejects(api.getDashboard(), { message: "Request failed." });
});

test("an expired session clears the stored login and returns to the start page", async () => {
  store.set("tata-canteen-session", "{}");
  mockFetch(reply({ message: "expired" }, { status: 401 }));
  assert.equal(await api.getDashboard(), undefined);
  assert.equal(store.has("tata-canteen-session"), false);
  assert.equal(globalThis.window.location.href, "/");
});

test("a failed login stays on the page and shows the server's message", async () => {
  store.set("tata-canteen-session", "{}");
  mockFetch(reply({ message: "Wrong password." }, { status: 401 }));
  await assert.rejects(api.loginStaff({ username: "x" }), { message: "Wrong password." });
  assert.equal(store.has("tata-canteen-session"), true);
  assert.equal(globalThis.window.location.href, "/hr");
});

test("a 401 on the current-user check is treated as an expired session", async () => {
  mockFetch(reply({}, { status: 401 }));
  await api.getCurrentUser();
  assert.equal(globalThis.window.location.href, "/");
});

test("endpoint helpers build the right URL, method and body", async () => {
  const fetchMock = mockFetch(reply({}));
  const calls = [
    [() => api.getHrSummary(), "/api/hr/summary", "GET"],
    [() => api.getHrSummary("2027-01"), "/api/hr/summary?month=2027-01", "GET"],
    [() => api.generateReport("2027-01-01", "2027-01-31"), "/api/hr/reports?fromDate=2027-01-01&toDate=2027-01-31", "GET"],
    [() => api.generateReport(), "/api/hr/reports?", "GET"],
    [() => api.getEmployeeSummary("E1"), "/api/employee/E1/summary", "GET"],
    [() => api.settleEmployeePayments("E1", { months: ["2027-01"] }), "/api/employee/E1/payments/settle", "POST"],
    [() => api.updateOrderQuantity(5, 3), "/api/orders/5/quantity", "PATCH"],
    [() => api.removeUser(8), "/api/hr/users/8", "DELETE"],
    [() => api.getPendingPaymentsSummary("2027-01"), "/api/hr/payments/pending?month=2027-01", "GET"],
    [() => api.bulkSettlePayments({ month: "2027-01", requesterIds: ["E1"] }), "/api/hr/payments/settle-bulk", "POST"],
    [() => api.updateRolePricing({}), "/api/staff/role-pricing", "PUT"],
    [() => api.respondToReview(2, { response: "ok" }), "/api/reviews/2/respond", "POST"]
  ];
  for (const [call, path, method] of calls) {
    await call();
    const [url, options] = fetchMock.mock.calls.at(-1).arguments;
    assert.equal(url, `${API_BASE_URL}${path}`);
    assert.equal(options.method ?? "GET", method);
  }
  assert.equal(JSON.parse(fetchMock.mock.calls[9].arguments[1].body).month, "2027-01");
  assert.equal(JSON.parse(fetchMock.mock.calls[6].arguments[1].body).quantity, 3);
});

test("exporting the HR report returns the HTML text and sends the token", async () => {
  setAuthToken("abc");
  const fetchMock = mockFetch(reply(null, { text: "<html></html>" }));
  assert.equal(await api.exportHrReport("2027-01-01", "2027-01-31"), "<html></html>");
  const [url, options] = fetchMock.mock.calls[0].arguments;
  assert.ok(url.endsWith("/api/hr/export?fromDate=2027-01-01&toDate=2027-01-31"));
  assert.equal(options.headers.Authorization, "Bearer abc");
});

test("a failed export reports the server's message or a default", async () => {
  mockFetch(reply({ message: "No data" }, { status: 404 }));
  await assert.rejects(api.exportHrReport(), { message: "No data" });
  mockFetch(reply({}, { status: 500 }));
  await assert.rejects(api.exportHrReport(), { message: "Export failed." });
});

test("downloading the Excel template returns a blob or fails clearly", async () => {
  setAuthToken("abc");
  mockFetch(reply(null));
  assert.deepEqual(await api.downloadExcelTemplate(), { size: 3 });
  mockFetch(reply(null, { status: 500 }));
  await assert.rejects(api.downloadExcelTemplate(), { message: "Template download failed." });
});
