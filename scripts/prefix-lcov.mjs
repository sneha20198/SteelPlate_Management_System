// Prefixes the file paths in an LCOV report so SonarCloud can match them to
// files from the repository root. Node writes paths relative to the folder
// it ran in (for example src/app.js), but Sonar needs backend/src/app.js.
//
// Usage: node scripts/prefix-lcov.mjs <report.lcov> <prefix>
import fs from "node:fs";

const [report, prefix] = process.argv.slice(2);
if (!report || !prefix) {
  console.error("Usage: node scripts/prefix-lcov.mjs <report.lcov> <prefix>");
  process.exit(1);
}

const lines = fs.readFileSync(report, "utf8").split("\n");
const cleanPrefix = prefix.replace(/\/+$/, "");
let changed = 0;
const result = lines.map((line) => {
  if (!line.startsWith("SF:")) return line;
  const file = line.slice(3);
  if (file.startsWith(`${cleanPrefix}/`)) return line; // already prefixed, so a re-run is safe
  changed += 1;
  return `SF:${cleanPrefix}/${file}`;
});

fs.writeFileSync(report, result.join("\n"));
console.log(`${report}: prefixed ${changed} file path(s) with ${cleanPrefix}/`);
