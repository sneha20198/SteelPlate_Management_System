// Run from backend/: node --test tests/scriptPromises.test.js
// These scripts change the database, so the source is only read, never imported.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

for (const [file, name] of [["../migrateSchema.js", "migrate"], ["../scratch/cleanup_test_data.js", "cleanup"]]) {
  test(`${name} script is awaited, reports failure and closes the connection`, () => {
    const source = fs.readFileSync(new URL(file, import.meta.url), "utf8");
    assert.match(source, new RegExp(`^await ${name}\\(\\);`, "m"));
    assert.match(source, /catch \(error\) \{[^}]*process\.exitCode = 1;/);
    assert.match(source, /finally \{\s*await sequelize\.close\(\);/);
    assert.doesNotMatch(source, /process\.exit\(/);
  });
}

test("final report script is awaited and reports failure", () => {
  const source = fs.readFileSync(new URL("../scratch/final_report_test.js", import.meta.url), "utf8");
  assert.match(source, /^await test\(\);/m);
  assert.match(source, /catch \(error\) \{[^}]*process\.exitCode = 1;/);
});

test("generate report script is awaited and reports failure", () => {
  const source = fs.readFileSync(new URL("../scratch/generate_test_report.js", import.meta.url), "utf8");
  assert.match(source, /^await generate\(\);/m);
  assert.match(source, /catch \(error\) \{[^}]*process\.exitCode = 1;/);
});

test("alterTable script is awaited, reports failures and closes the connection", () => {
  const source = fs.readFileSync(new URL("../src/scripts/alterTable.js", import.meta.url), "utf8");
  assert.match(source, /^await run\(\);/m);
  assert.equal(source.match(/errno !== 1060\) process\.exitCode = 1;/g).length, 2);
  assert.match(source, /console\.log\(e\.message\);\s*process\.exitCode = 1;/);
  assert.match(source, /finally \{\s*await sequelize\.close\(\);/);
  assert.doesNotMatch(source, /process\.exit\(/);
});

test("price correction uses Number.parseFloat for stored amounts", () => {
  const source = fs.readFileSync(new URL("../src/services/priceCorrectionService.js", import.meta.url), "utf8");
  assert.equal(Number.parseFloat, parseFloat);
  assert.doesNotMatch(source, /(?<!Number\.)parseFloat\(/);
});



test("price correction script is awaited, reports failure and closes the connection", () => {
  const source = fs.readFileSync(new URL("../src/scripts/correct_excel_prices.js", import.meta.url), "utf8");
  assert.match(source, /^await run\(\);/m);
  assert.match(source, /catch \(error\) \{[^}]*process\.exitCode = 1;/);
  // The connection is closed by runCli in the service
  const service = fs.readFileSync(new URL("../src/services/priceCorrectionService.js", import.meta.url), "utf8");
  assert.match(service, /finally \{\s*if \(database\) await database\.sequelize\.close\(\);/);
});
