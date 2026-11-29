// UID 1740b/c — grade docs/deploy-boot-guard-write-gate.test.mjs by weakening the SHIPPED guard script (and,
// twice, the shipped builder) into the checks someone might plausibly write instead, and requiring each to
// redden EXACTLY its declared rows.
//
// Same disciplines as docs/uid1740-boot-verdict-probes.mjs: refuses (exit 3) unless the whole worktree is
// clean and the unmutated test is green; single-line anchors that must occur exactly once; every patched
// region printed and confirmed live before a result is read; exact red sets; every row must be OBSERVED
// red under some graded probe.
//
// 1740c: the guard now compares the WHOLE verdict line against a literal instead of two substrings (the
// substring form passed `verdict=PERMITTED; scheduled writes will refuse.`). That moved what some probes
// can redden, and each set below was re-derived rather than copied: a duplicated line is now refused
// TWICE — by the count and by the whole-line comparison — so "one or more" alone reddens nothing, and G2
// must also take only the first line to show the count row's own protection.
//
// Setup: `npm ci`, never `npm install` — install re-sorts one key in package-lock.json, the worktree goes
// dirty, and this grader refuses to run.
//
// Run: node docs/deploy-boot-guard-write-gate.probes.mjs
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TEST = path.join(APP, "docs", "deploy-boot-guard-write-gate.test.mjs");
const FILES = { guard: path.join(APP, "docs", "deploy-boot-guard.sh"), shared: path.join(APP, "server", "scheduled-odoo-target.mjs") };
const REL = Object.fromEntries(Object.entries(FILES).map(([k, f]) => [k, path.relative(APP, f).split(path.sep).join("/")]));

const status = spawnSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: APP, encoding: "utf8" });
const dirtyEntries = (status.stdout || "").split(/\r?\n/).filter(Boolean);
if (status.status !== 0 || dirtyEntries.length) {
  console.log(`REFUSING (exit 3): the worktree is not clean — ${status.status !== 0 ? "(git status failed)" : dirtyEntries.join(" · ")}`);
  if (dirtyEntries.length && dirtyEntries.every((e) => /package-lock\.json$/.test(e))) {
    console.log("  Only package-lock.json differs: that is what `npm install` does (it re-sorts a key). Restore it and set up with `npm ci`.");
  }
  process.exit(3);
}
const ORIGINAL = Object.fromEntries(Object.entries(FILES).map(([k, f]) => [k, fs.readFileSync(f, "utf8")]));
const restoreAll = () => { for (const [k, f] of Object.entries(FILES)) fs.writeFileSync(f, ORIGINAL[k]); };
process.on("exit", restoreAll);
process.on("SIGINT", () => { restoreAll(); process.exit(130); });

const runTest = () => spawnSync(process.execPath, [TEST], { encoding: "utf8", cwd: APP, timeout: 180000 });
const base = runTest();
if (base.status !== 0) { console.log(`REFUSING (exit 3): the unmutated test is not green (exit ${base.status}).\n${base.stdout || ""}`); process.exit(3); }
console.log("  base: worktree clean, test green");

const ROW = {
  CONTROL: /CONTROL — the shipped builder produces/,
  CONTROL_LITERAL: /CONTROL — the guard's expected line IS/,
  CHECK_PERMITTED: /CHECK — one PERMITTED line/,
  CHECK_ABSENT: /CHECK — no verdict line at all/,
  CHECK_TWICE: /CHECK — the verdict line printed TWICE/,
  CHECK_UNSET: /CHECK — ODOO_DB unset/,
  CHECK_WRONGHOST: /CHECK — WRONG HOST/,
  CHECK_WRONGDB: /CHECK — a database not on the allowlist/,
  CHECK_OTHERDB: /CHECK — SYNTHETIC — PERMITTED, but on a database other/,
  CHECK_TAIL: /CHECK — SYNTHETIC TAIL/,
  CHECK_EMPTY: /CHECK — an EMPTY log/,
  GUARD_CONTROL: /GUARD CONTROL — with one PERMITTED line/,
  GUARD_ABSENT: /GUARD — the verdict line ABSENT/,
  GUARD_DUP: /GUARD — the verdict line DUPLICATED/,
  GUARD_UNSET: /GUARD — the verdict REFUSED \(ODOO_DB unset\)/,
  GUARD_WRONGHOST: /GUARD — the verdict REFUSED on a named database/,
  GUARD_TAIL: /GUARD — PERMITTED with the wrong tail/,
};

const COUNT = '  if [ "$count" != "1" ]; then';
const COMPARE = '  if [ "$got" = "$EXPECTED_WRITE_GATE_LINE" ]; then';
const GOT = "  got=$(printf '%s\\n' \"$log\" | grep -F '[odoo-write-gate]' | sed 's/^.*\\(\\[odoo-write-gate\\]\\)/\\1/')";
const PROBES = [
  { id: "G1-substrings-again", what: "THE PRE-1740c SHAPE: two substring checks instead of the whole line — the wrong tail walks through",
    edits: [{ file: "guard", find: COMPARE, to: '  if [[ "$got" == *"database=kozmandb;"* && "$got" == *"verdict=PERMITTED;"* ]]; then   # MUTANT: substrings', expect: "# MUTANT: substrings" }],
    red: ["CHECK_TAIL", "GUARD_TAIL"] },
  { id: "G2-database-only", what: "THE 1740b BRIEF'S WARNING: the database is checked, the verdict is not — a wrong host (named kozmandb, REFUSED) walks through",
    edits: [{ file: "guard", find: COMPARE, to: '  if [[ "$got" == *"database=kozmandb;"* ]]; then   # MUTANT: database only', expect: "# MUTANT: database only" }],
    red: ["CHECK_WRONGHOST", "CHECK_TAIL", "GUARD_WRONGHOST", "GUARD_TAIL"] },
  { id: "G3-verdict-only", what: "the verdict is checked, the database is not — a PERMITTED line on another database passes",
    edits: [{ file: "guard", find: COMPARE, to: '  if [[ "$got" == *"verdict=PERMITTED;"* ]]; then   # MUTANT: verdict only', expect: "# MUTANT: verdict only" }],
    red: ["CHECK_OTHERDB", "CHECK_TAIL", "GUARD_TAIL"] },
  { id: "G4-content-unchecked", what: "no content check at all — every single line passes",
    edits: [{ file: "guard", find: COMPARE, to: "  if true; then   # MUTANT: content unchecked", expect: "# MUTANT: content unchecked" }],
    red: ["CHECK_UNSET", "CHECK_WRONGHOST", "CHECK_WRONGDB", "CHECK_OTHERDB", "CHECK_TAIL", "GUARD_UNSET", "GUARD_WRONGHOST", "GUARD_TAIL"] },
  { id: "G5-one-or-more-first-line", what: "'one or more' AND judge only the first line — a duplicated line passes (both edits needed: duplicates are refused twice)",
    edits: [{ file: "guard", find: COUNT, to: '  if [ "$count" = "0" ]; then   # MUTANT: one or more', expect: "# MUTANT: one or more" },
      { file: "guard", find: GOT, to: `${GOT} ; got=$(printf '%s\\n' "$got" | head -1)   # MUTANT: first line`, expect: "# MUTANT: first line" }],
    red: ["CHECK_TWICE", "GUARD_DUP"] },
  { id: "G6-not-called-in-the-deploy", what: "the check exists but the deploy flow never calls it — only the end-to-end rows can see this",
    edits: [{ file: "guard", find: 'write_gate_verdict_check "$LOG"', to: ": # MUTANT: not called", expect: ": # MUTANT: not called" }],
    red: ["GUARD_ABSENT", "GUARD_DUP", "GUARD_UNSET", "GUARD_WRONGHOST", "GUARD_TAIL"] },
  { id: "G7-absence-is-fine", what: "FAIL-OPEN ON AN ABSENT LINE: no verdict line is treated as nothing to complain about",
    edits: [{ file: "guard", find: COUNT, to: '  if [ "$count" = "0" ]; then ok "write gate: exactly one verdict line" "(none)"; return; fi; if [ "$count" != "1" ]; then   # MUTANT: absence passes', expect: "# MUTANT: absence passes" }],
    red: ["CHECK_ABSENT", "CHECK_EMPTY", "GUARD_ABSENT"] },
  { id: "G8-wrong-count", what: "the count compared against the wrong number — the genuine single line fails and the good deploy is refused",
    edits: [{ file: "guard", find: COUNT, to: '  if [ "$count" != "2" ]; then   # MUTANT: wrong count', expect: "# MUTANT: wrong count" }],
    red: ["CHECK_PERMITTED", "GUARD_CONTROL"],
    note: "Before 1740c this also reddened the duplicate rows; the whole-line comparison now refuses two lines on its own." },
  { id: "G9-literal-drifts", what: "the guard's expected literal drifts from the builder's wording — must fail at TEST time, not at a deploy",
    edits: [{ file: "guard", find: "EXPECTED_WRITE_GATE_LINE='[odoo-write-gate] database=kozmandb; allowlist=[kozmandb]; verdict=PERMITTED; scheduled writes will run.'",
      to: "EXPECTED_WRITE_GATE_LINE='[odoo-write-gate] database=kozmandb; allowlist=[kozmandb]; verdict=PERMITTED; scheduled writes run.'   # MUTANT: drift", expect: "# MUTANT: drift" }],
    red: ["CONTROL_LITERAL", "CHECK_PERMITTED", "GUARD_CONTROL"] },
  { id: "G10-builder-verdict-word-lies", what: "the SHIPPED builder prints the word PERMITTED whatever the decision — but a refusal still carries its (CODE — reason) detail and its 'will refuse' tail",
    edits: [{ file: "shared", find: '    + `verdict=${decision.allowed ? "PERMITTED" : "REFUSED"}${detail}; `', to: '    + `verdict=PERMITTED${detail}; `   /* MUTANT */', expect: "verdict=PERMITTED${detail}; `   /* MUTANT */" }],
    red: ["CONTROL"],
    note: "(1740b's G8.) The refused lines never equal the permitted literal, so the guard still refuses them; only the builder control sees the lie." },
  { id: "G11-builder-ignores-the-gate", what: "the builder renders a decision it did not get from the gate — PERMITTED, no detail, 'will run' — the one lie the guard cannot see",
    edits: [{ file: "shared", find: "  const decision = scheduledOdooTargetDecision({ ...inputs, database: db });", to: '  const decision = { allowed: true, code: "X", reason: "x" };   /* MUTANT: builder ignores the gate */', expect: "/* MUTANT: builder ignores the gate */" }],
    red: ["CONTROL", "CHECK_WRONGHOST", "GUARD_WRONGHOST"],
    note: "The guard trusts the line; a line that lies completely walks through it. The line's truth is established upstream by the GATE rows — within the paths they drive (see the branch record §8)." },
];

let notGraded = 0;
const observedRed = new Set();
for (const p of PROBES) {
  console.log(`\n=== ${p.id}  [${[...new Set(p.edits.map((e) => REL[e.file]))].join(", ")}]`);
  console.log(`    ${p.what}`);
  if (p.note) console.log(`    note: ${p.note}`);
  const working = { ...ORIGINAL };
  let voidReason = null;
  for (const e of p.edits) {
    const n = working[e.file].split(e.find).length - 1;
    if (n !== 1) { voidReason = `anchor occurs ${n} times in ${REL[e.file]}`; break; }
    working[e.file] = working[e.file].replace(e.find, () => e.to);
  }
  if (voidReason) { console.log(`  VOID — ${voidReason}. NOT a pass.`); notGraded += 1; continue; }
  for (const k of new Set(p.edits.map((e) => e.file))) fs.writeFileSync(FILES[k], working[k]);
  let allLive = true;
  console.log("  patched regions, read back from disk:");
  for (const e of p.edits) {
    const after = fs.readFileSync(FILES[e.file], "utf8");
    const idx = after.indexOf(e.expect);
    if (idx < 0) { allLive = false; console.log(`    | (${REL[e.file]}: edit NOT FOUND)`); continue; }
    console.log(`    | ${REL[e.file]}: ${after.slice(after.lastIndexOf("\n", idx) + 1, after.indexOf("\n", idx)).trim().slice(0, 160)}`);
  }
  if (!allLive) { restoreAll(); console.log("  VOID — an edit is not present after writing. Result NOT read."); notGraded += 1; continue; }
  const r = runTest();
  restoreAll();
  const restored = Object.entries(FILES).every(([k, f]) => fs.readFileSync(f, "utf8") === ORIGINAL[k]);
  const redLines = (r.stdout || "").split("\n").filter((l) => /^\s*FAIL\s/.test(l));
  const redKeys = Object.entries(ROW).filter(([, re]) => redLines.some((l) => re.test(l))).map(([k]) => k);
  const unattributed = redLines.filter((l) => !Object.values(ROW).some((re) => re.test(l)));
  const missing = p.red.filter((k) => !redKeys.includes(k));
  const extra = redKeys.filter((k) => !p.red.includes(k));
  const ok = r.status === 1 && !missing.length && !extra.length && !unattributed.length && restored;
  console.log(`  test exit=${r.status}  red=[${redKeys.join(", ")}]  expected=[${p.red.join(", ")}]  restored=${restored}`);
  if (r.status !== 1) console.log(`  !! test exit ${r.status} — a crash, a could-not-look, or a false green`);
  if (missing.length) console.log(`  !! expected red but GREEN: ${missing.join(", ")}`);
  if (extra.length) console.log(`  !! red but NOT expected: ${extra.join(", ")}`);
  if (unattributed.length) console.log(`  !! unattributed red:\n${unattributed.map((l) => `       ${l.trim().slice(0, 110)}`).join("\n")}`);
  // An unexpected red must carry its evidence into this report, not only its name.
  if (extra.length) {
    const lines = (r.stdout || "").split("\n");
    for (const key of extra) {
      const i = lines.findIndex((l) => /^\s*FAIL\s/.test(l) && ROW[key].test(l));
      lines.slice(i + 1, i + 5).filter((l) => /^\s{8}\S/.test(l)).forEach((l) => console.log(`     ${key}: ${l.trim().slice(0, 200)}`));
    }
  }
  console.log(`  ${ok ? "GRADED" : "NOT GRADED"}`);
  if (!ok) notGraded += 1; else redKeys.forEach((k) => observedRed.add(k));
}
const neverGraded = Object.keys(ROW).filter((k) => !observedRed.has(k));
const clean = Object.entries(FILES).every(([k, f]) => fs.readFileSync(f, "utf8") === ORIGINAL[k]);
console.log(`\n${PROBES.length - notGraded}/${PROBES.length} probes graded`);
console.log(`rows never reddened by any probe: ${neverGraded.length ? neverGraded.join(", ") : "none"}`);
console.log(`all subjects restored byte-identical: ${clean}`);
process.exit(notGraded || neverGraded.length || !clean ? 1 : 0);
