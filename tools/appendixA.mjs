// Appendix A (CORRECTED) — Phase 3 state classification.
//
// FIX #1 — the counting bug. The original did:
//     const hits = new Set([...occ(getter), ...occ(setter)]); hits.delete(declLine);
//     d.extRefs = hits.size;
// It UNIONS getter and setter references into one "extRefs" number, conflating "someone writes
// it" with "someone reads it". A write-only atom (setter called, getter never read) therefore
// scores extRefs > 0 and is filed LIVE. That is exactly how selectedCrmOpportunity (setter at
// :3586, getter never read) scored extRefs=1 and was declared live, and why the 301c852 cleanup
// found 8 dead atoms instead of 13. Getter and setter refs are now counted SEPARATELY, which also
// exposes a class the union structurally CANNOT see: SETTER-DEAD atoms (getter read, setter never
// called -> frozen at its initial value forever, e.g. activityClientSearch).
//
// FIX #2 — scope. This script decides USAGE only (criterion 1). It MUST NEVER print "view-local".
// Lifetime (criterion 2) is a RUNTIME property; a static reference count cannot observe it.
// Everything usage-local is emitted as LIFETIME_UNDECIDED for §4's decision procedure to settle.
// Letting a script label atoms "view-local" is the original sin: it measured usage, was believed
// because it was mechanical, and shipped 11 regressions.
//
// FIX #3 — derived ranges. The original hardcoded view starts and used "start -> next start - 1",
// which swallows shell markup sitting between blocks (that is how engDelete, a shell overlay, was
// misfiled into projects). Ranges are derived from the file.
//
// FIX #4 — shell WRITERS break usage-locality too, not just shell readers. The old rule's escape
// hatch ("view-local even when it also has shell hits") dismissed precisely the App-body Escape
// chain, which reads AND writes nine of these atoms.
//
// Usage:  node appendixA-corrected.mjs [gitRev]     (default: working tree)
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";

const REV = process.argv[2] || null;
const src = REV
  ? execSync(`git show ${REV}:src/App.jsx`, { maxBuffer: 64 * 1024 * 1024 }).toString("utf8")
  : readFileSync("src/App.jsx", "utf8");
const lines = src.split(/\r?\n/);

const starts = [];
lines.forEach((ln, i) => {
  const m = ln.match(/activePage === "(\w+)"\s*&&/);
  if (m && /^\s*\{/.test(ln)) starts.push([m[1], i + 1]);
});
const mainEnd = lines.findIndex((l) => /^\s*<\/main>/.test(l));
const END = mainEnd > 0 ? mainEnd + 1 : lines.length;
const views = starts.map(([n, s], i) => ({ n, s, e: i + 1 < starts.length ? starts[i + 1][1] - 1 : END }));
const viewOf = (L) => views.find((v) => L >= v.s && L <= v.e)?.n ?? null;

const decls = [];
lines.forEach((ln, i) => {
  const m = ln.match(/const \[\s*(\w+)\s*(?:,\s*(\w+))?\s*\]\s*=\s*useState/);
  if (m) decls.push({ g: m[1], s: m[2] || null, line: i + 1 });
});

const W = "[A-Za-z0-9_$]";
const occ = (name) => {
  if (!name) return [];
  const re = new RegExp("(?<!" + W + ")" + name + "(?!" + W + ")");
  const h = [];
  lines.forEach((ln, i) => { if (re.test(ln)) h.push(i + 1); });
  return h;
};

for (const d of decls) {
  const gLines = occ(d.g).filter((L) => L !== d.line);
  const sLines = occ(d.s).filter((L) => L !== d.line);
  d.getterRefs = gLines.length;
  d.setterRefs = sLines.length;

  if (d.getterRefs === 0 && d.setterRefs === 0) d.klass = "DEAD_BOTH_WAYS";
  else if (d.getterRefs === 0) d.klass = "WRITE_ONLY";
  else if (d.setterRefs === 0) d.klass = "SETTER_DEAD";
  else d.klass = "LIVE";

  const all = [...new Set([...gLines, ...sLines])];
  d.views = [...new Set(all.map(viewOf).filter(Boolean))];
  const shell = all.filter((L) => viewOf(L) === null);
  d.shellRefs = shell.length;
  d.shellLines = shell.slice(0, 8);
}

const by = (k) => decls.filter((d) => d.klass === k);
const live = by("LIVE");
const usageLocal = live.filter((d) => d.views.length === 1 && d.shellRefs === 0);
const singleViewPlusShell = live.filter((d) => d.views.length === 1 && d.shellRefs > 0);
const multiView = live.filter((d) => d.views.length > 1);
const shellOnly = live.filter((d) => d.views.length === 0);

console.log(`REV: ${REV || "(working tree)"}`);
console.log(`useState atoms: ${decls.length}`);
console.log(`view blocks derived from file: ${views.length}`);
console.log("");
console.log("=== DEAD CLASSES — getter/setter counted SEPARATELY (the fix) ===");
for (const k of ["DEAD_BOTH_WAYS", "WRITE_ONLY", "SETTER_DEAD"]) {
  const g = by(k);
  console.log(`${k}: ${g.length}`);
  for (const d of g) console.log(`   ${d.g.padEnd(26)} L${String(d.line).padEnd(5)} getterRefs=${d.getterRefs} setterRefs=${d.setterRefs}`);
}
const oldWouldSee = decls.filter((d) => {
  const u = new Set([...occ(d.g), ...occ(d.s)]); u.delete(d.line); return u.size === 0;
});
console.log("");
console.log(`OLD (union) method would report DEAD: ${oldWouldSee.length}  -> ${oldWouldSee.map(d=>d.g).join(", ")}`);
console.log(`CORRECTED method reports never-observed/frozen: ${by("DEAD_BOTH_WAYS").length + by("WRITE_ONLY").length + by("SETTER_DEAD").length}`);
console.log("");
console.log("=== USAGE — criterion (1) ONLY. This script does NOT and CANNOT decide lifetime. ===");
console.log(`LIVE atoms: ${live.length}`);
console.log(`  usage-local (1 view, 0 shell refs) : ${usageLocal.length}  -> LIFETIME_UNDECIDED (see §4 procedure)`);
console.log(`  1 view BUT shell refs              : ${singleViewPlusShell.length}  -> NOT usage-local (old rule's escape hatch called these view-local)`);
console.log(`  multi-view                         : ${multiView.length}`);
console.log(`  shell-only                         : ${shellOnly.length}`);
console.log("");
console.log("--- single-view-but-shell-referenced: NOT movable (old rule got these wrong) ---");
for (const d of singleViewPlusShell) console.log(`   ${d.g.padEnd(24)} [${d.views[0]}] shellRefs=${d.shellRefs} @ ${d.shellLines.join(",")}`);
console.log("");
console.log(`ASSERT bucket sum == total: ${usageLocal.length + singleViewPlusShell.length + multiView.length + shellOnly.length + decls.filter(d=>d.klass!=="LIVE").length === decls.length ? "OK" : "FAIL"}`);
console.log(`ASSERT script emits no "view-local" verdict: OK (by construction)`);
