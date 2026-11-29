// R-24 — can the checker prove it looked? UIDs 1553 / 1554 / 1555.
//
// Runs the REAL checker as a subprocess under each failure it is supposed to catch, and reads its own
// exit code — never a wrapper's. The base blob is run the same way for the comparison, so both sides
// are the same instrument under the same conditions.
//
// EXIT CODES, and the whole point of keeping them apart:
//   0  clean
//   1  identities found            <- a leak
//   2  scope integrity failure     <- the checker could not look
// A single non-zero code would make "I found something" and "I could not look" the same event.
//
// SAFETY: the renamed-directory case renames the REAL docs/fixtures/ because that is the failure the
// brief asks to reproduce. It is restored in a finally AND the restoration is verified before the run
// reports anything. Every other case mutates a scratch COPY of the checker, never the shipped one.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const APP = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const REAL = path.join(APP, "docs", "identity-leak-check.mjs");
const SRC = fs.readFileSync(REAL, "utf8");
const FIXTURES = path.join(APP, "docs", "fixtures");
const MOVED = path.join(APP, "docs", "fixtures-r24-moved");

const results = [];
const check = (name, want, got, note = "") =>
  results.push({ name, want, got, ok: JSON.stringify(want) === JSON.stringify(got), note });

const run = (file) => {
  try {
    const out = execFileSync(process.execPath, [file], { encoding: "utf8", cwd: APP, timeout: 180000,
      stdio: ["ignore", "pipe", "pipe"] });
    return { code: 0, out };
  } catch (e) {
    if (e.killed || e.code === "ETIMEDOUT") return { code: "TIMEOUT", out: `${e.stdout || ""}${e.stderr || ""}` };
    return { code: e.status, out: `${e.stdout || ""}${e.stderr || ""}` };
  }
};
let n = 0;
// `body !== SRC` proves SOMETHING changed. It does not prove the INTENDED thing changed, and that gap
// is not theoretical here: there are TWO `for (const f of SCOPE)` loops — the dirty-state control and
// the working-tree sweep — and a non-global replace takes the first. The reader mutations below hit the
// control loop instead of the sweep. One then failed loudly (exit 1, not 2) and the other PASSED FOR
// THE WRONG REASON: blanking the control makes the run exit 2 through the control-failed path, which is
// the same code this test was asserting. So `expect` names a string the mutant must contain, and the
// callers assert the ABORT REASON in the output rather than the exit code alone.
const mutant = (transform, expect) => {
  const p = path.join(APP, "docs", `.r24-mutant-${n++}.mjs`);
  const body = transform(SRC);
  if (body === SRC) throw new Error("mutation did not apply — the anchor is stale");
  if (expect && !body.includes(expect)) throw new Error(`mutation applied but not at the intended site (expected \`${expect}\`)`);
  fs.writeFileSync(p, body);
  return p;
};
const cleanup = () => {
  for (const f of fs.readdirSync(path.join(APP, "docs"))) {
    if (/^\.r24-/.test(f)) fs.rmSync(path.join(APP, "docs", f), { force: true });
  }
  fs.rmSync(path.join(FIXTURES, "sub"), { recursive: true, force: true });
};
cleanup();

// ── the must-pass control, first: an unmutated run on the real tree ─────────────────────────────
// R-24 rebase onto efbd221: these rows used to assert exit 1, because the tree was dirty by design and
// UID 1381 was open. R-26/R-27 cleaned the fixtures and the same assertion went red on a tree that had
// IMPROVED. THE MATRIX'S SUBJECT IS SCOPE INTEGRITY, NOT WHETHER THE TREE HAPPENS TO BE CLEAN — so the
// control asserts that the checker LOOKED (0 or 1, and specifically not 2), and leaves the leak count to
// the checker's own self-test. Encoding the tree's current state into a control is what broke here, and
// it is the third time on this project that an expectation inverted under a later round.
const control = run(REAL);
check("CONTROL the real checker RAN — it looked, and did not fail on scope", true,
  control.code === 0 || control.code === 1,
  `exit ${control.code}: 0 = clean, 1 = identities found, 2 = could not look`);
check("CONTROL and specifically NOT a scope failure", false, control.code === 2);
check("CONTROL it reports coverage", true, /COVERAGE OK — every one of the \d+ scoped file\(s\)/.test(control.out));
const resolved = Number((control.out.match(/scope resolved to : (\d+) file/) || [])[1] || 0);
const readN = Number((control.out.match(/files actually read: (\d+)/) || [])[1] || 0);
check("CONTROL files read equals files resolved, and both are non-zero",
  true, resolved > 0 && readN === resolved, `resolved=${resolved} read=${readN}`);
check("CONTROL the list of files is printed, not just the count", resolved,
  (control.out.match(/^      read /gm) || []).length);
// Was: "the red-by-design row still names UID 1381". That row was red because the fixtures carried real
// identities; R-26/R-27 cleaned them, so it is green and the assertion had become a grep for a comment.
// Replaced with the control the brief actually asks for — a clean tree with a correct scope still passes
// — which is a stronger statement and does not decay when the tree changes again.
// R-28: this asserted the self-test exits 0. R-28 widened SCOPE into the harnesses on purpose, so the
// tree IN SCOPE is deliberately dirty again and the self-test is red again — for a declared reason.
// Asserting exit 0 would encode the environment's current cleanliness a THIRD time. The property that
// survives: the self-test RUNS to completion, and every failure it reports is the one declared row.
{
  const st = run(path.join(APP, "docs", "identity-leak-check.selftest.mjs"));
  check("CONTROL the self-test runs to completion (0 = clean, 1 = the declared red; 2+ = broken)", true,
    st.code === 0 || st.code === 1, `exit ${st.code}`);
  const failed = (st.out.match(/^\s+FAIL\s+(.*)$/gm) || []).map((l) => l.trim());
  check("CONTROL its ONLY failing row is the declared red-by-design one", true,
    failed.length === 0 || (failed.length === 1 && /clean working tree total is zero/.test(failed[0])),
    failed.length ? failed[0].slice(0, 80) : "no failures");
  check("CONTROL and that row names the CURRENT reason, not a stale one", true,
    st.code === 0 || /UID 1580/.test(st.out),
    "it named UID 1381 and docs/fixtures/ after R-26/R-27 had cleaned exactly that");
}

// ── UID 1553 — a renamed scope directory. THE REAL RENAME, base vs branch ───────────────────────
let baseCode = null, branchCode = null, branchOut = "";
// Materialise the checker as it stood at a given revision. Each defect is compared against the base
// THAT STILL HAD IT: 1553/1554/1555 against fe6f284, and 1578 against c7698da — which already carries
// R-24's fix and is still blind to an entry that expands to nothing. Comparing 1578 against fe6f284
// would prove only that some earlier version was worse.
const checkerAt = (rev, tag) => {
  const p = path.join(APP, "docs", `.r24-base-${tag}.mjs`);
  fs.writeFileSync(p, execFileSync("git", ["show", `${rev}:docs/identity-leak-check.mjs`], { cwd: APP, encoding: "utf8" }));
  return p;
};
const basePath = path.join(APP, "docs", ".r24-base.mjs");
try {
  fs.writeFileSync(basePath, execFileSync("git", ["show", "fe6f284:docs/identity-leak-check.mjs"], { cwd: APP, encoding: "utf8" }));
  fs.renameSync(FIXTURES, MOVED);
  const b = run(basePath); baseCode = b.code;
  const c = run(REAL); branchCode = c.code; branchOut = c.out;
} finally {
  if (fs.existsSync(MOVED)) fs.renameSync(MOVED, FIXTURES);
}
// Verified, not assumed: the rest of this run is meaningless if the tree was left damaged.
const restored = fs.existsSync(FIXTURES) && fs.readdirSync(FIXTURES).length >= 3 && !fs.existsSync(MOVED);
check("the fixtures directory was restored after the rename test", true, restored);
check("1553 AT BASE a renamed scope directory passes silently", 0, baseCode, "this is the defect");
check("1553 ON BRANCH a renamed scope directory FAILS", 2, branchCode, "exit 2 = scope integrity");
check("1553 and the failure NAMES the entry", true, /scope entry `docs\/fixtures\/` could not be expanded/.test(branchOut));
check("1553 and it says it is neither clean nor a leak", true, /NOT a clean tree and NOT a leak/.test(branchOut));

// ── UID 1553 — a typo'd entry, distinguishable from a leak ──────────────────────────────────────
{
  const m = mutant((s) => s.replace('"docs/fixtures/",', '"docs/fixturez/",'));
  const r = run(m);
  check("1553 a typo'd scope entry fails", 2, r.code);
  check("1553 the typo is named in the output", true, /docs\/fixturez\/`? could not be expanded|`docs\/fixturez\/`/.test(r.out));
  check("1553 a typo is distinguishable from a leak (no RESULT line)", false, /^RESULT: \d+ identity hits/m.test(r.out));
}
// A missing EXPLICIT file, which used to reach the sweep and print SKIP (absent)
{
  const m = mutant((s) => s.replace('"src/lib/emailVisibility.js",', '"src/lib/emailVisibilityZ.js",'));
  const r = run(m);
  check("1553 a missing explicit file fails (was: SKIP absent)", 2, r.code);
  check("1553 …and names it", true, /emailVisibilityZ\.js` could not be expanded: no such file/.test(r.out));
}
// The deliberate exception: a glob that matches nothing is healthy, not an error.
{
  const m = mutant((s) => s.replace('"docs/.r21-*.tmp.mjs",', '"docs/.r24-nothing-matches-*.mjs",'));
  const r = run(m);
  check("a glob matching nothing is NOT an error (the stated exception)", false, r.code === 2,
    `exit ${r.code}: it RAN; only exit 2 would mean the empty glob stopped it`);
  check("…and it still swept the full scope with the empty glob present", true,
    /COVERAGE OK/.test(r.out));
}

// ── R-28 / UID 1578 — a scope entry that EXPANDS TO NOTHING ─────────────────────────────────────
//
// The state R-24 could not see: the directory is still there, so walkDir succeeds and returns []. The
// coverage assertion agrees with itself (resolved 8, read 8) and the run goes green with three
// identity-bearing files sitting one directory over.
//
// NEITHER ROW KEYS ON THE TREE'S CURRENT CLEANLINESS. They assert exit 2 and the named reason — the
// scope-integrity property — which is true whether or not the moved files contain anything.
{
  const files = fs.readdirSync(FIXTURES);
  const AWAY = path.join(APP, "docs", ".r24-moved-contents");
  let emptiedCode = null, emptiedOut = "", baseEmptiedCode = null;
  const c7 = checkerAt("c7698da", "c7698da");
  fs.mkdirSync(AWAY, { recursive: true });
  try {
    for (const f of files) fs.renameSync(path.join(FIXTURES, f), path.join(AWAY, f));
    const b = run(c7); baseEmptiedCode = b.code;
    const c = run(REAL); emptiedCode = c.code; emptiedOut = c.out;
  } finally {
    for (const f of fs.readdirSync(AWAY)) fs.renameSync(path.join(AWAY, f), path.join(FIXTURES, f));
    fs.rmSync(AWAY, { recursive: true, force: true });
  }
  check("the fixtures were restored after the emptied-directory test", true,
    fs.readdirSync(FIXTURES).length === files.length && !fs.existsSync(AWAY));
  check("1578 AT BASE an EMPTIED scope directory passes silently", 0, baseEmptiedCode,
    "COVERAGE OK and RESULT: 0, with the files one directory over — this is the defect");
  check("1578 ON BRANCH an EMPTIED scope directory FAILS", 2, emptiedCode);
  check("1578 and the failure names the entry and says it expands to nothing", true,
    /`docs\/fixtures\/` could not be expanded: the directory exists but contains no files/.test(emptiedOut));
  check("1578 and it does not print a clean RESULT", false, /^RESULT: 0 identity hits/m.test(emptiedOut));
  check("1578 and it is a SCOPE abort, not a coverage one — the two numbers agreed", false,
    /read \d+ of \d+ scoped file/.test(emptiedOut),
    "coverage compared 8 against 8 and was satisfied; only the scope check sees this");
}

// ── UID 1554 — a fixture in a subdirectory is swept ─────────────────────────────────────────────
{
  fs.mkdirSync(path.join(FIXTURES, "sub"), { recursive: true });
  fs.writeFileSync(path.join(FIXTURES, "sub", "nested-fixture.json"), '{"note":"no identity here"}\n');
  const r = run(REAL);
  check("1554 a fixture in docs/fixtures/sub/ is READ", true, /read docs\/fixtures\/sub\/nested-fixture\.json/.test(r.out));
  const res2 = Number((r.out.match(/scope resolved to : (\d+) file/) || [])[1] || 0);
  check("1554 …and the resolved count grew by exactly one", resolved + 1, res2);
  fs.rmSync(path.join(FIXTURES, "sub"), { recursive: true, force: true });
}

// ── UID 1555 — mutation-test the coverage assertion ─────────────────────────────────────────────
{
  // The READER skips the last scoped file. Coverage must notice; nothing else in the run would.
  // A REGEX over the line ending, not a "\n" literal: this repo is checked out CRLF, so the first
  // version matched nothing. The mutation-did-not-apply guard is what caught it — without it the run
  // would have executed an UNMUTATED copy and reported the coverage check working.
  // Anchored on the line that FOLLOWS the sweep's loop header, which the control loop does not have.
  const m = mutant((s) => s.replace(/ {2}for \(const f of SCOPE\) \{(\r?\n) {4}const p = path\.join\(ROOT, f\);/,
    "  for (const f of SCOPE.slice(0, -1)) {$1    const p = path.join(ROOT, f);"),
    "for (const f of SCOPE.slice(0, -1)) {");
  const r = run(m);
  check("1555 MUTATION a reader that skips a file fails the run", 2, r.code);
  check("1555 …and says how many of how many", true, /read \d+ of \d+ scoped file\(s\)/.test(r.out));
  check("1555 …and calls it a blind run, not a leak", true, /it is a blind run/.test(r.out));
  check("1555 …and it is the COVERAGE abort, not the control abort", true,
    /ABORT \(exit 2\): read \d+ of \d+/.test(r.out) && !/CONTROL FAILED/.test(r.out),
    "the exit code alone cannot tell these apart");
}
{
  // Zero files read at all.
  const m = mutant((s) => s.replace(/ {2}for \(const f of SCOPE\) \{(\r?\n) {4}const p = path\.join\(ROOT, f\);/,
    "  for (const f of []) {$1    const p = path.join(ROOT, f);"),
    "for (const f of []) {");
  const r = run(m);
  check("1555 reading ZERO files fails", 2, r.code);
  check("1555 …and does not print a clean RESULT", false, /^RESULT: 0 identity hits/m.test(r.out));
  check("1555 …and it is the COVERAGE abort, not the control abort", true,
    /ABORT \(exit 2\): read 0 of \d+/.test(r.out) && !/CONTROL FAILED/.test(r.out),
    "the first version of this row passed through the control-failed path instead");
}

cleanup();
let pass = 0;
for (const r of results) {
  if (r.ok) pass++;
  console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${r.name.padEnd(64)} want=${JSON.stringify(r.want)} got=${JSON.stringify(r.got)}${r.note ? "  — " + r.note : ""}`);
}
console.log(`\n${pass}/${results.length} passed`);
console.log("  The renamed-directory case renames the real docs/fixtures/ and restores it in a finally;");
console.log("  the restoration is asserted above rather than assumed. Every other case mutates a copy.");
process.exit(pass === results.length ? 0 : 1);
