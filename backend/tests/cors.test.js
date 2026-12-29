// Run from backend/: node --test tests/cors.test.js
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import cors from "cors";
import express from "express";

// Test the local defaults, whatever the shell has set
delete process.env.CORS_ORIGINS;
const { corsOptions, parseOrigins } = await import("../src/config/cors.js");

let server;
let url;

before(async () => {
  const app = express();
  app.use(cors(corsOptions));
  app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
  await new Promise((resolve) => { server = app.listen(0, "127.0.0.1", resolve); });
  url = `http://127.0.0.1:${server.address().port}/api/health`;
});

after(() => server.close());

const get = (origin) => fetch(url, { headers: origin ? { Origin: origin } : {} });
const preflight = (origin) => fetch(url, {
  method: "OPTIONS",
  headers: {
    Origin: origin,
    "Access-Control-Request-Method": "PATCH",
    "Access-Control-Request-Headers": "authorization,content-type"
  }
});
const allowOrigin = (response) => response.headers.get("access-control-allow-origin");

test("allows the frontend origins", async () => {
  for (const origin of ["http://localhost:5173", "http://localhost:5174", "http://localhost:4173"]) {
    assert.equal(allowOrigin(await get(origin)), origin);
    assert.equal(allowOrigin(await preflight(origin)), origin);
  }
});

test("CORS_ORIGINS replaces the local defaults", async () => {
  process.env.CORS_ORIGINS = "https://canteen.example";
  // The query string loads a fresh copy of the module
  const { corsOptions: overridden } = await import("../src/config/cors.js?override");
  delete process.env.CORS_ORIGINS;
  assert.deepEqual(overridden.origin, ["https://canteen.example"]);
});

test("server.js loads the environment before the app (and so the CORS config)", () => {
  const source = fs.readFileSync(new URL("../src/server.js", import.meta.url), "utf8");
  const database = source.indexOf('"./config/database.js"');
  assert.ok(database >= 0 && database < source.indexOf('"./app.js"'));
});

test("preflight allows the methods and headers the frontend uses", async () => {
  const response = await preflight("http://localhost:5173");
  assert.equal(response.status, 204);
  assert.equal(allowOrigin(response), "http://localhost:5173");
  assert.match(response.headers.get("access-control-allow-methods"), /PATCH/);
  assert.match(response.headers.get("access-control-allow-headers"), /Authorization/);
});

test("gives no CORS permission to other origins", async () => {
  for (const origin of ["https://evil.example", "http://localhost:3000", "http://localhost:5173.evil.example", "null"]) {
    assert.equal(allowOrigin(await get(origin)), null, origin);
    assert.equal(allowOrigin(await preflight(origin)), null, origin);
  }
});

test("still serves requests with no Origin header", async () => {
  const response = await get();
  assert.equal(response.status, 200);
  assert.equal(allowOrigin(response), null);
});

test("never enables credentials", async () => {
  for (const response of [await get("http://localhost:5173"), await preflight("http://localhost:5173")]) {
    assert.equal(response.headers.get("access-control-allow-credentials"), null);
  }
});

test("ignores wildcard and invalid configured origins", () => {
  assert.deepEqual(parseOrigins("*, null, https://*.example.com, https://a.example/path"), []);
  assert.deepEqual(parseOrigins(" https://canteen.example "), ["https://canteen.example"]);
});

test("app.js uses the restricted options", () => {
  const source = fs.readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
  assert.match(source, /app\.use\(cors\(corsOptions\)\)/);
});
