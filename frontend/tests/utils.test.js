// Run from frontend/: node --test tests/utils.test.js
// localStorage is replaced with an in-memory fake.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key)
};

const { extractTokenFromQr } = await import("../src/utils/qr.js");
const { saveSession, loadSession, clearSession } = await import("../src/utils/storage.js");

beforeEach(() => store.clear());

test("an empty QR value gives no token", () => {
  for (const value of [undefined, null, ""]) {
    assert.deepEqual(extractTokenFromQr(value), { token: "", mode: "" });
  }
});

test("a plain token is used as it is, ignoring surrounding spaces", () => {
  assert.deepEqual(extractTokenFromQr("  TOK-123456789 "), { token: "TOK-123456789", mode: "serve" });
  assert.deepEqual(extractTokenFromQr("tok-1"), { token: "tok-1", mode: "serve" });
});

test("a canteen link gives the token and the action", () => {
  assert.deepEqual(extractTokenFromQr("canteen://serve?token=TOK-5"), { token: "TOK-5", mode: "serve" });
  assert.deepEqual(extractTokenFromQr("https://example.com/pay?token=TOK-9"), { token: "TOK-9", mode: "example.com" });
});

test("a link without a token gives an empty token", () => {
  assert.deepEqual(extractTokenFromQr("canteen://serve"), { token: "", mode: "serve" });
});

test("text that is not a link but contains a token still works", () => {
  assert.deepEqual(extractTokenFromQr("Order TOK-42 today"), { token: "TOK-42", mode: "serve" });
  assert.deepEqual(extractTokenFromQr("random text"), { token: "", mode: "serve" });
});

test("a session can be saved, loaded and cleared", () => {
  assert.equal(loadSession(), null);
  const session = { token: "abc", user: { name: "Asha", role: "employee" } };
  saveSession(session);
  assert.deepEqual(loadSession(), session);
  clearSession();
  assert.equal(loadSession(), null);
});

test("saving a new session replaces the old one", () => {
  saveSession({ token: "one" });
  saveSession({ token: "two" });
  assert.equal(loadSession().token, "two");
});
