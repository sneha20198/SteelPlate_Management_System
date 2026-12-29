// Run from frontend/: node --test tests/staffPortalPolling.test.js
// Reads the source file only. Rendering the page needs a DOM, which this project does not have.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const source = fs.readFileSync(new URL("../src/pages/StaffPortal.jsx", import.meta.url), "utf8");

test("the token desk polls by calling refresh on a timer", () => {
  // setInterval(void refresh, ...) passes undefined, so the timer would never run
  assert.doesNotMatch(source, /setInterval\(\s*void\b/);
  assert.match(source, /setInterval\(\(\) => \{ void refresh\(\); \}, 5000\)/);
});

test("the polling timer is cleared when the page closes", () => {
  assert.match(source, /return \(\) => clearInterval\(interval\)/);
});

test("every timer callback is a function, never a void expression", () => {
  for (const match of source.matchAll(/set(?:Interval|Timeout)\(([^,]+),/g)) {
    assert.doesNotMatch(match[1], /^\s*void\b/, `bad timer callback: ${match[1]}`);
  }
});
