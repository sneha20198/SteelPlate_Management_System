// Validates an LCOV report: every SF path must exist (relative to repo root)
// and every DA/BRDA line must be within the file's real line count.
// Usage: node scripts/validate-lcov.mjs <report> [sourceDir ...]
import fs from "node:fs";
import path from "node:path";
const [report, ...dirs] = process.argv.slice(2);
if (!report) { console.error("Usage: node scripts/validate-lcov.mjs <report> [sourceDir ...]"); process.exit(1); }
let cur = null, lineCount = 0, errors = 0, files = 0, found = 0, hit = 0;
const covered = new Set();
for (const l of fs.readFileSync(report, "utf8").split("\n")) {
  if (l.startsWith("SF:")) {
    cur = l.slice(3); files++; covered.add(path.normalize(cur));
    if (!fs.existsSync(cur)) { console.log(`MISSING ${cur}`); errors++; cur = null; }
    else lineCount = fs.readFileSync(cur, "utf8").split("\n").length;
  } else if (cur && (l.startsWith("DA:") || l.startsWith("BRDA:"))) {
    const n = Number(l.split(":")[1].split(",")[0]);
    if (n < 1 || n > lineCount) { console.log(`LINE OUT OF RANGE ${cur}:${n} (file has ${lineCount})`); errors++; }
    if (l.startsWith("DA:")) { found++; if (Number(l.split(",")[1]) > 0) hit++; }
  }
}
console.log(`${report}: ${files} files, ${errors} errors, line coverage ${found ? ((hit / found) * 100).toFixed(1) : 0}%`);
for (const d of dirs) {
  const walk = (p) => fs.readdirSync(p, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(p, e.name)) : [path.join(p, e.name)]);
  const miss = walk(d).filter((f) => /\.(js|jsx)$/.test(f) && !covered.has(path.normalize(f)));
  console.log(`Not in report (${d}): ${miss.length}`); miss.forEach((f) => console.log("  " + f));
}
process.exit(errors ? 1 : 0);
