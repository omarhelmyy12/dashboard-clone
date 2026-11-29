// R-19 / UID 1485 — would the harnesses NOTICE if a gate check stopped working?
//
// Four rounds hardened `deploy-bundle-gate.sh`. Nothing had ever tested the tests. This neuters each
// check in turn — makes it unconditionally pass — and asks two questions, not one.
//
// ── THREE OUTCOMES, NOT TWO ─────────────────────────────────────────────────────────────────────
// "Did a harness go red" conflates two facts, and the difference decides whether anything needs fixing:
//
//   PROTECTED    a harness goes red when the check is neutered. Tested.
//   REDUNDANT    no harness notices, but the GATE STILL REFUSES the scenario the check exists for,
//                because another check catches it. Defence in depth, not a hole.
//   UNTESTED     no harness notices AND the gate now passes the scenario. A real hole.
//
// Measured first, not assumed: with the .env-read check neutered a missing .env is still refused, by
// "the R<n>_ check ran at all". Reporting that as unprotected would send the next round to write a test
// for a scenario already refused. The genuine number is the UNTESTED column.
//
// ── HOW THE NEUTERING WORKS, AND WHAT IT MUST NOT DO ────────────────────────────────────────────
// Each mutation rewrites the gate into a scratch copy under docs/ (so GATE_DIR/REPO_ROOT still resolve)
// and points the harnesses at it via T1_GATE. The SHIPPED script gets no switch of any kind — a run-time
// mutation flag inside the gate is exactly what became UID 1449.
//
// EVERY MUTATION ASSERTS IT APPLIED before its result is believed. A patch that silently did not apply
// produces a green run that means nothing, which has happened twice on this project — and did here: the
// anomaly-policy anchor spanned two lines and this said so rather than printing a false green.
//
// ── R-19b / UID 1493 — "PROTECTED" IS RELATIVE TO A MUTATION FAMILY ────────────────────────────
//
// MUTATIONS is itself a model — a model of HOW A CHECK CAN BREAK — and the R-19 audit measured the
// consequence rather than predicting it: the same check, the same harnesses and the same commit produce
// TWO VERDICTS depending on which family is applied.
//
//   detect  the check stops DETECTING — its condition is neutered, so it never fires
//   matter  the check still fires and still PRINTS, but stops MATTERING — its FAIL never reaches the
//           exit status. This is UID 1476 as a mutation: a row saying FAIL above `BUNDLE GATE: PASS`.
//
// Only the first changes the output the message-asserting rows look at, which is why the R-18 sweep and
// R-19 disagreed. Their anchor DID apply; their mutation was weaker.
//
// THE LIMIT IS THE FINDING, and it is stated rather than closed: nothing can enumerate how a human will
// break a check, so there is NO AUTHORITY TO ASK for the set of families. Two are implemented. A third
// exists that neither end has named, and adding one more would not change that sentence — so PROTECTED
// is reported as protected-under-family, never as a bare word.
//
// ── R-19b / UID 1492 — UNMEASURED FAILS THE RUN ────────────────────────────────────────────────
// This harness exited 0 while carrying UNMEASURED rows: the tool built to find "could not check,
// reported clean" was doing it. UNMEASURED and UNTESTED now both fail, with DIFFERENT exit codes,
// because an operator needs to know which — one means nothing protects this, the other means we could
// not find out.
//
// Run: node docs/deploy-gate-mutation.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const APP = process.env.T1_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const GATE = path.join(APP, "docs", "deploy-bundle-gate.sh");
const MUTANT = path.join(APP, "docs", ".gate-mutant.sh");

// ── R-23b — CLEANUP THAT SURVIVES A KILLED RUN ─────────────────────────────────────────────────
//
// Every scratch file this harness writes was removed on the NORMAL path only. A run stopped partway —
// Ctrl-C, a `timeout`, an early process.exit from a failing self-test — left `.gate-mutant.sh` and any
// `.gate-selftest-*` / `.harness-selftest-*` behind, in whichever working tree the run happened in. One
// escaped into another session's checkout and sat there for a day looking like scratch nobody owned.
//
// A matrix run takes ~35 minutes, so being interrupted is the normal case, not the exceptional one.
// This sweeps by PATTERN rather than by a list of names the code remembers creating, because the run
// that needs sweeping is exactly the run that did not finish creating them.
//
// SIGNAL HANDLERS DO NOT WORK HERE, AND THAT WAS MEASURED RATHER THAN ASSUMED. The first version of
// this registered SIGINT/SIGTERM/SIGHUP handlers. They never fired: this harness sits inside
// SYNCHRONOUS execFileSync calls for essentially its whole run, and a node signal handler is an
// event-loop callback, so it cannot run until the blocking call returns — which for a killed run is
// never. Tested by killing a run mid-matrix: `.gate-mutant.sh` survived. Shipping that would have been
// a cleanup mechanism whose comment claimed something its behaviour did not do.
//
// SO THE SWEEP RUNS AT STARTUP. It cannot be defeated by any death mode, including SIGKILL, because it
// does not depend on the dying process doing anything. The cost is that scratch lingers between an
// interrupted run and the next one — which is why the same patterns are ALSO gitignored, so a leftover
// is never offered for staging in the meantime.
//
// It sweeps by PATTERN, not by a list of names the code remembers creating: the run that needs
// sweeping is precisely the run that did not finish creating them.
//
// NOT SAFE FOR TWO CONCURRENT RUNS IN ONE TREE — a second run would delete the first's mutant. That
// was already true before this (both would write `.gate-mutant.sh`), and running two matrices in one
// working tree is not a thing this project does.
const sweepScratch = () => {
  try {
    const dir = path.join(APP, "docs");
    for (const f of fs.readdirSync(dir)) {
      if (/^\.(gate-mutant|gate-selftest-|gate-digit-probe|harness-selftest-)/.test(f)) {
        try { fs.rmSync(path.join(dir, f), { force: true }); } catch { /* best effort */ }
      }
    }
  } catch { /* best effort */ }
};
sweepScratch();               // leftovers from any previous run, however it died
process.on("exit", sweepScratch); // and the graceful paths, including the self-test's early exit(4)
const SRC = fs.readFileSync(GATE, "utf8");
const SECRET = "Sent1nel-Mutation-Value-2026-abcdef";

// A minimal well-formed tree, then per-scenario damage.
function makeTree(mut = () => {}) {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), "r19-"));
  fs.mkdirSync(path.join(t, "dist", "assets"), { recursive: true });
  fs.mkdirSync(path.join(t, "server"), { recursive: true });
  fs.writeFileSync(path.join(t, "package.json"), '{"name":"x","dependencies":{"express":"1"}}');
  fs.writeFileSync(path.join(t, "server", "index.js"), "console.log('x');\n");
  fs.writeFileSync(path.join(t, "dist", "assets", "index-a.js"), "// clean bundle\n");
  fs.writeFileSync(path.join(t, ".env"), `NODE_ENV=production\nODOO_API_KEY=${SECRET}\n`);
  mut(t);
  return t;
}
const W = (t, rel, body) => fs.writeFileSync(path.join(t, rel), body);

// [label, why, mutate(src), scenario -> tree | null, opts?]
// `scenario` builds a tree this check exists to REFUSE. null = not constructible here, and said so.
// opts.preload: the gate runs with NODE_OPTIONS=--require <tree>/preload.cjs, so the scenario can reach the scan
// through the environment the gate's node block inherits (no second mutation of the gate is needed).
const MUTATIONS = [
  ["express control", "proves the scan reached the tree at all",
    (s) => s.replace('CTRL=$(grep -r -F -o -- "express" $SCOPE 2>/dev/null | wc -l)', "CTRL=1"),
    // No `express` anywhere: the control must refuse, because every zero below would be vacuous.
    () => makeTree((t) => W(t, "package.json", '{"name":"x","dependencies":{"koa":"1"}}'))],

  ["anomaly policy", "refuses on any line outside the node block's grammar (UID 1477)",
    (s) => s.replace('grep -qvE "^(KEY|FILES|PROBE|ERR)\\|"; then', 'grep -qvE "^"; then'),
    () => makeTree((t) => { W(t, "preload.cjs", 'process.stderr.write("PRELOAD NOISE\\n");\n'); }), { preload: true }],

  ["dotenv resolvable", "refuses when dotenv cannot be found",
    (s) => s.replace('  ERR\\|no-dotenv\\|*) bad "dotenv is resolvable for the value scan"',
                     '  ERR\\|no-dotenv\\|*) ok "dotenv is resolvable for the value scan"'),
    // R-19b: this WAS marked unmeasurable. It is not. Put the gate copy somewhere whose tree and
    // repo-root both lack node_modules, and dotenv genuinely cannot be resolved — measured, not assumed.
    () => makeTree(), { isolateGate: true }],

  [".env NOT FOUND", "a missing .env refuses and names the file",
    (s) => s.replace('  ERR\\|read\\|ENOENT*) bad "the .env could be read" "NOT FOUND: $ENVF" ;;',
                     '  ERR\\|read\\|ENOENT*) ok "the .env could be read" "NOT FOUND: $ENVF" ;;'),
    () => makeTree((t) => fs.rmSync(path.join(t, ".env")))],

  [".env UNREADABLE", "an unreadable .env refuses, distinguishably",
    (s) => s.replace('  ERR\\|read\\|*)       bad "the .env could be read" "UNREADABLE:',
                     '  ERR\\|read\\|*)       ok "the .env could be read" "UNREADABLE:'),
    () => makeTree((t) => { fs.rmSync(path.join(t, ".env")); fs.mkdirSync(path.join(t, ".env")); })],

  ["credential in artifact", "THE point of the gate — a loaded value found in the tree",
    (s) => s.replace('              elif [ "${enc:-0}" = "0" ]; then', "              elif true; then")
             .replace('                bad "$name" "$hits OCCURRENCE(S) of the loaded value',
                      '                ok "$name" "$hits OCCURRENCE(S) of the loaded value'),
    () => makeTree((t) => W(t, "dist/assets/index-a.js", `var k=${JSON.stringify(SECRET)};\n`))],

  ["value scan ran at all", "catch-all when VAL_OUT is nothing recognised",
    (s) => s.replace('  *) bad "the value scan ran at all"', '  *) ok "the value scan ran at all"'),
    // Measured now, not left UNMEASURED (operator, 25 Sep 2026). The catch-all fires when the scan's output is
    // none of KEY / ERR|no-dotenv / ERR|read — the plainest case being NO output at all. A preload that exits
    // before the node block runs produces exactly that: the scan never ran, VAL_OUT is empty (so the anomaly
    // check, which skips an empty result, stays silent), and only this catch-all and the R<n>_ check's
    // "never evaluated" branch can refuse. Earlier this row said a composed mutation of the node block was needed;
    // the environment reaches the same state without touching the gate, as the anomaly-policy row already does.
    // Measured before this row existed (forced scan output on scratch copies): with the catch-all neutered the
    // gate still refuses through "the R<n>_ check ran at all", so the expected verdict is REDUNDANT.
    () => makeTree((t) => { W(t, "preload.cjs", "process.exit(0);\n"); }), { preload: true }],

  ["env key NAMES in dist/", "the cheap second check",
    (s) => s.replace('    [ "$n" -eq 0 ] && ok "$p (in dist/)" "0" || bad "$p (in dist/)" "$n occurrence(s)"',
                     '    ok "$p (in dist/)" "0"'),
    () => makeTree((t) => W(t, "dist/assets/index-a.js", "var name='ODOO_API_KEY';\n"))],

  ["dist/ exists", "a bundle gate with no bundle has checked nothing",
    // R-19: this anchor broke when the SAME ROUND changed the gate's message for UID 1486. The harness
    // reported "mutation did not apply" rather than a green row — which is the guard working, and is a
    // concrete instance of the R-3 limit: the anchor table is a second model of the gate, and editing the
    // gate silently invalidates it. Nothing but the applied-assertion stands between that and a false
    // PROTECTED.
    (s) => s.replace('  bad "a dist/ with files exists to check"', '  ok "a dist/ with files exists to check"'),
    () => makeTree((t) => fs.rmSync(path.join(t, "dist"), { recursive: true }))],

  ["development artifacts", "jsxDEV / dev-role-override / DEV_ROLE_OPTIONS must not ship",
    (s) => s.replace('  [ "$n" -eq 0 ] && ok "$p" "0" || bad "$p" "$n occurrence(s) — this is a development build"',
                     '  ok "$p" "0"'),
    () => makeTree((t) => W(t, "dist/assets/index-a.js", "jsxDEV(1);\n"))],

  ["R<n>_ watched vars", "no probe/disable switch in what dotenv loads",
    (s) => s.replace('    bad "no R<n>_ vars in what dotenv LOADS"', '    ok "no R<n>_ vars in what dotenv LOADS"'),
    () => makeTree((t) => W(t, ".env", `NODE_ENV=production\nODOO_API_KEY=${SECRET}\nR14_DISABLE=gate\n`))],

  ["probe routes absent from dist/", "the leak-probe routes must not be in the client bundle",
    (s) => s.replace('|| bad "probe routes absent from dist/" "$PROBE_DIST"',
                     '|| ok "probe routes absent from dist/" "$PROBE_DIST"'),
    () => makeTree((t) => W(t, "dist/assets/index-a.js", "fetch('/health/__r12_write');\n"))],
];

// The "matter" family: the check still fires and still prints, but its FAIL never reaches the exit
// status. Implemented by injecting a no-flag twin of bad() and pointing THIS check's bad call at it, so
// the mutation is local to one check exactly as the detect family is.
const BADNF = ['badnf() { printf "  FAIL  %-40s %s', 'n" "$1" "${2:-}"; }'].join("\\") + "\n";
const matterMutate = (anchor) => (src) => {
  const i = src.indexOf(anchor);
  if (i === -1) return src;
  const withTwin = src.replace('skip() { printf', `${BADNF}skip() { printf`);
  const j = withTwin.indexOf(anchor);
  return withTwin.slice(0, j) + withTwin.slice(j).replace(/bad "/, 'badnf "');
};
// One anchor per check for the matter family — the same lines the detect family targets.
const MATTER_ANCHORS = {
  "express control": 'bad "control string is found"',
  "anomaly policy": 'bad "the value scan produced only expected output"',
  "dotenv resolvable": 'bad "dotenv is resolvable for the value scan"',
  ".env NOT FOUND": 'bad "the .env could be read" "NOT FOUND',
  ".env UNREADABLE": 'bad "the .env could be read" "UNREADABLE',
  "credential in artifact": 'bad "$name" "$hits OCCURRENCE(S) of the loaded value',
  "value scan ran at all": 'bad "the value scan ran at all"',
  "env key NAMES in dist/": 'bad "$p (in dist/)"',
  "dist/ exists": 'bad "a dist/ with files exists to check"',
  "development artifacts": 'bad "$p" "$n occurrence(s) — this is a development build"',
  "R<n>_ watched vars": 'bad "no R<n>_ vars in what dotenv LOADS"',
  "probe routes absent from dist/": 'bad "probe routes absent from dist/"',
};

// ── R-20 — THE SAME DEFECT, ON THE SIBLING TWELVE LINES DOWN ───────────────────────────────────
//
// R-20's brief names gateVerdictOn. This function had the identical blind spot and a WORSE payload:
// `catch { return "RED" }` means any failure reads as "a harness caught the mutation", and `caught`
// short-circuits the verdict to PROTECTED — the strongest claim in the vocabulary — from a harness
// that ran zero assertions. Measured: a missing harness file, a syntax error, and a crash on line 1
// all returned RED. (Lived through: a SyntaxError ran for 35 minutes last session and its exit 1 was
// indistinguishable from the matrix result it was supposed to produce.)
//
// The status alone cannot separate them: both harnesses exit 1 for a genuine failure AND node exits 1
// for an uncaught throw. So this asks the harness what it did rather than inferring it from a code —
// both print "N/M passed" as their last line, and only after running every case. No summary line, no
// verdict.
//   summary line + exit 0 -> green      summary line + exit 1 -> RED
//   no summary line, any status         -> cannot-run. Not a verdict.
// ── R-23 / UID 1516 — A THIRD STATE: THE CHILD NEVER FINISHES ──────────────────────────────────
//
// R-20 taught this grader to tell a refusal from a failure to run. It still could not see a child that
// simply does not return: execFileSync without `timeout` waits forever, so the whole matrix stops with
// no row, no verdict and no error. Measured: 12 seconds and still nothing. And silence from a run that
// legitimately takes 35 minutes is indistinguishable from slowness, so nobody investigates.
// Reachable, not hypothetical: the value scan's walk() follows symlinks (R-17), so a symlink loop in a
// dist/ tree reaches it.
//
// THE NUMBERS ARE MEASURED, NOT PICKED. On this machine: deploy-gate-values.mjs 43s,
// deploy-gate-shapes.mjs 61s, a single gate run 1.6s. The timeouts sit far above normal variance and
// far below the length of the matrix, so a hang surfaces as a verdict in minutes rather than never.
// A timeout expiry is UNMEASURED WITH A NAMED REASON — never RED, never green, never silence.
const HARNESS_TIMEOUT_MS = 300_000; // ~5x the slowest observed harness (61s)
const GATE_TIMEOUT_MS = 60_000;     // ~38x an observed gate run (1.6s)
const PARSE_TIMEOUT_MS = 10_000;    // bash -n is a parse; it should never approach this
// execFileSync reports an expiry as killed/ETIMEDOUT with a null status, which the spawn branch below
// would otherwise report as "spawn ETIMEDOUT" — true but misleading, since nothing failed to spawn.
const timedOut = (e) => Boolean(e && (e.killed || e.code === "ETIMEDOUT"));

const runHarness = (file, gatePath, timeoutMs = HARNESS_TIMEOUT_MS) => {
  let out = "", status = 0, spawnErr = null, expired = false;
  try {
    out = execFileSync(process.execPath, [path.join(APP, "docs", file)],
      { encoding: "utf8", env: { ...process.env, T1_GATE: gatePath }, stdio: ["ignore", "pipe", "pipe"],
        timeout: timeoutMs, killSignal: "SIGKILL" });
  } catch (e) {
    out = `${e.stdout || ""}${e.stderr || ""}`;
    if (timedOut(e)) expired = true;
    else if (e.status === undefined || e.status === null) spawnErr = e.code || "no status";
    else status = e.status;
  }
  if (expired) return { verdict: "cannot-run", why: `${file} did not finish within ${timeoutMs}ms` };
  if (spawnErr) return { verdict: "cannot-run", why: `${file} spawn ${spawnErr}` };
  if (!/^\d+\/\d+ passed/m.test(out)) {
    return { verdict: "cannot-run", why: `${file} exit ${status}, no summary line — it did not finish` };
  }
  if (status === 0) return { verdict: "green" };
  if (status === 1) return { verdict: "RED" };
  return { verdict: "cannot-run", why: `${file} exit ${status} despite a summary line` };
};
// ── R-20 — A REFUSAL AND A FAILURE TO RUN ARE NOT THE SAME ANSWER ───────────────────────────────
//
// This returned "refused" for ANY throw. So a gate that could not RUN was indistinguishable from a
// gate that REFUSED, and the ambiguity resolved into REDUNDANT — "another check catches this" — the
// most reassuring verdict in the vocabulary. Measured: a non-existent path, a directory and a
// non-script all graded REDUNDANT. That is UID 1466's shape (a script that did not exist "refusing
// correctly") one layer out, in the thing that grades the gate rather than in the gate.
//
// The gate exits 1 for a refusal and prints a FAIL line naming what refused. So:
//   exit 1 AND a FAIL line   -> refused. The only shape a real refusal has.
//   any other non-zero       -> cannot-run. Not a verdict.
//   exit 1 with no FAIL line -> cannot-run. A refusal that cannot say what refused is not one.
// cannot-run reaches the verdict table as UNMEASURED, which already fails the run.
//
// NOT CLAIMED: that this covers every way a gate can be wrong. A gate that RUNS and does nothing
// (an empty file) exits 0 and reads as "passed" -> UNTESTED. That is the loud direction, so it is a
// limit rather than a hole, and the self-test below states it rather than leaving it to be found.
const gateVerdictOn = (gatePath, tree, extraEnv = {}, timeoutMs = GATE_TIMEOUT_MS) => {
  let out = "", status = 0, spawnErr = null, expired = false;
  try {
    execFileSync("bash", [gatePath, tree, path.join(tree, ".env")],
      { encoding: "utf8", env: { ...process.env, ...extraEnv }, stdio: ["ignore", "pipe", "pipe"],
        timeout: timeoutMs, killSignal: "SIGKILL" });
    return { verdict: "passed" };
  } catch (e) {
    out = `${e.stdout || ""}${e.stderr || ""}`;
    if (timedOut(e)) expired = true;
    else if (e.status === undefined || e.status === null) spawnErr = e.code || "no status";
    else status = e.status;
  }
  // R-23 / UID 1516 — before every other branch: a gate that never returned has not refused anything,
  // and its partial output must not be read as if it had.
  if (expired) return { verdict: "cannot-run", why: `gate did not finish within ${timeoutMs}ms` };
  if (spawnErr) return { verdict: "cannot-run", why: `spawn ${spawnErr}` };
  if (status !== 1) return { verdict: "cannot-run", why: `exit ${status}, not 1` };
  if (!/^\s*FAIL\s/m.test(out)) return { verdict: "cannot-run", why: "exit 1, no FAIL line" };
  return { verdict: "refused" };
};
const gateSaysOf = (gv) => (gv.verdict === "cannot-run" ? `cannot-run: ${gv.why}` : gv.verdict);
// A generated mutant that does not PARSE can exercise no check — its red is bash choking, not a
// harness catching a neutered check. So bash -n every mutant before believing any verdict from it.
// (Both families emitted an unparseable mutant until the twin's trailing "\" was removed — the twin
// line-continued into }skip() and the whole file failed with "unexpected end of file".)
// R-23: the brief said "both" execFileSync calls. There are THREE — this one too. A `bash -n` parse is
// not a plausible hang, but an unbounded wait costs nothing to bound and the undercount is the point:
// the ones nobody lists are the ones that keep the property from holding.
const parses = (gatePath) => {
  try {
    execFileSync("bash", ["-n", gatePath],
      { stdio: ["ignore", "pipe", "pipe"], timeout: PARSE_TIMEOUT_MS, killSignal: "SIGKILL" });
    return true;
  } catch { return false; }
};
// The INTENDED edit, asserted specifically. `mutated !== SRC` only proves *something* changed: the
// matter family injects a twin AND swaps one bad->badnf, so a no-op swap still changes the file via
// the twin and slips through as if applied. For matter, require the swap itself — the bad "<anchor>"
// site must be GONE. (The swap silently no-opped because its regex carried a stray U+0008.)
const notApplied = (fam, m, mutated) => {
  if (mutated === SRC) return "mutation did not apply";
  if (fam === "matter") {
    const anchor = MATTER_ANCHORS[m[0]];
    if (anchor && mutated.includes(anchor)) return "neuter swap did not apply";
  }
  return null;
};

// ── R-19c — THE "matter" COLUMN IS NOW REAL; RECORDING WHAT MADE IT NOT ───────────────────────────
//
// Its first run reported 12/12 PROTECTED — every check, uniformly. The instinct that this was wrong (a
// family in which nothing can fail is indistinguishable from one that tests nothing) was right; the
// attributed cause was not. It was NOT the harnesses reacting to the injected function. Three defects,
// each measured on the bytes rather than the rendering:
//
//   1. the swap regex carried a stray U+0008 backspace — /<BS>bad "/, not /bad "/ — so the bad->badnf
//      neuter silently no-opped on EVERY matter row. The twin still injected, so the file changed and
//      the old `mutated !== SRC` guard believed it: each row ran the INERT CONTROL, labelled neutered.
//   2. BADNF ended in a trailing "\" that line-continued into }skip(), so the mutant did not PARSE
//      ("unexpected end of file"). The earlier "the mutant IS well-formed and passes a clean tree,
//      verified directly" was false — bash -n refutes it. The uniform RED was bash choking on a syntax
//      error, not a check being protected.
//   3. the matter fallback read `|| " "` but was `|| "<NUL>"` — the same rendering-lie class as (1);
//      dead code today, now a visible sentinel.
//
// Fixed: both invisible chars removed (asserted on bytes), the trailing "\" dropped, the guard now
// asserts the SWAP ITSELF (the bad "<anchor>" site must be GONE, not merely "something changed"), and
// every mutant is bash -n'd before any verdict is read from it. The column below is trustworthy.
//
// One consequence for the handover's "what has been ruled out": the inert control that refuted both
// hypotheses cannot have carried this BADNF — rebuilt from the committed BADNF it does not parse. That
// section rests on a different twin and should be reopened.
const FAMILIES = [
  ["detect", "the check stops firing at all", (m) => m[2]],
  ["matter", "the check still prints FAIL but it never reaches the exit status", (m) => matterMutate(MATTER_ANCHORS[m[0]] || "NO_MATTER_ANCHOR")],
];

console.log(`gate: ${GATE}`);
console.log(`checks: ${MUTATIONS.length}   families: ${FAMILIES.length}
`);

// ── R-20 — THE MACHINE'S CONDITION, RECORDED IN THE OUTPUT ─────────────────────────────────────
// Two runs of this file on the same commit disagreed on 14 of 24 rows; the one that disagreed was
// taken while the machine was running a build and a deploy. Nothing in the output said so, and a
// reader six months out could not have told the runs apart. This does not fix that — it makes it
// visible. It measures CPU, NOT exclusive access to the repo, so it can say "busy" with confidence
// and "idle" only as an absence of evidence.
const sleepSync = (ms) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };
const cpuTotals = () => os.cpus().reduce((a, c) => {
  for (const k of Object.keys(c.times)) a[k] = (a[k] || 0) + c.times[k];
  return a;
}, {});
const sample = (ms = 300) => {
  const a = cpuTotals(); sleepSync(ms); const b = cpuTotals();
  let total = 0, idle = 0;
  for (const k of Object.keys(b)) { const d = b[k] - (a[k] || 0); total += d; if (k === "idle") idle = d; }
  return total > 0 ? Math.round((100 * (total - idle)) / total) : -1;
};
// NO IDLE/BUSY VERDICT, BECAUSE THE MEASUREMENT DOES NOT SUPPORT ONE.
//
// Two thresholds were tried and both were wrong, each caught by measuring rather than by reasoning:
//   1. one 500ms sample, threshold 15% -> called an idle machine BUSY.
//   2. median of five, threshold 25%, calibrated from "at rest: min 2, median 8, max 22" over a
//      single 7.5s window -> that window was not a property of the machine. Minutes later, at rest
//      with nothing running, the same measure read 21-23%.
// Then the decisive one: under a concurrent `npm run build` + `tar` — the shape of load that was in
// fact running during the divergent matrix — it read 8%, 12%, 13%. LOWER than several at-rest
// samples. On 16 cores an aggregate percentage does not separate "building and deploying" from
// "quiet", so any label derived from it is a verdict with nothing behind it, which is worse than no
// label at all.
//
// The number is still printed: it costs nothing and a future reader may correlate it with something.
// It is DATA, NOT A VERDICT, and the caption says so rather than leaving the reader to assume.
// THE CHECK THAT TWO RUNS ARE COMPARABLE IS RUNNING THEM BOTH AND DIFFING THE ROWS — which is what
// found the divergence in the first place, and no cheap proxy replaced it.
const busyMedian = () => {
  const s = Array.from({ length: 5 }, () => sample()).sort((x, y) => x - y);
  return s[2];
};
const conditionLine = (when) => `  machine ${when}: ${os.cpus().length} cpus, `
  + `${busyMedian()}% busy (median of 5x300ms) — DATA, NOT A VERDICT`;
console.log(conditionLine("at start"));
console.log("  (measured here: 2-23% at rest, and 8-13% under a concurrent build+tar. This figure does");
console.log("   NOT establish the machine was quiet — diff two runs to establish that.)");
console.log();

// ── R-20 / R-2 — THE GRADER PROVES ITSELF BEFORE IT GRADES ANYTHING ────────────────────────────
// Every case here graded REDUNDANT before the fix — "another check catches this" — from a gate that
// never ran. This runs FIRST so a broken grader costs seconds, not the whole matrix, and it uses the
// SAME gateVerdictOn the matrix uses. A separate copy of the rule would be a second model of it.
let selftestN = 0;
const scratchGate = (body) => {
  const p = path.join(APP, "docs", `.gate-selftest-${selftestN++}.sh`);
  fs.writeFileSync(p, body);
  return p;
};
const SELFTEST = [
  ["a gate that does not exist", () => path.join(APP, "docs", "no-such-gate-r20.sh"), "cannot-run"],
  ["a directory where the gate should be", () => path.join(APP, "docs"), "cannot-run"],
  ["a non-script file", () => path.join(APP, "package.json"), "cannot-run"],
  ["exits non-zero, prints nothing", () => scratchGate("exit 7\n"), "cannot-run"],
  ["exits 1 with no FAIL line", () => scratchGate('echo "something broke" >&2\nexit 1\n'), "cannot-run"],
  ["a syntax error", () => scratchGate("if [ 1 -eq 1 ]; then\n"), "cannot-run"],
  // Stated, not hidden: an empty gate RUNS and exits 0, so it reads as "passed" -> UNTESTED. That is
  // the loud direction. The fix is about failures to run, and this is the edge of what it covers.
  ["an empty file (RUNS, does nothing)", () => scratchGate(""), "passed"],
  // R-23 / UID 1516 — the third state. At base this row does not fail: it HANGS, taking the whole
  // self-test with it, which is precisely the symptom. The 4th field is a short per-case timeout and
  // the 5th requires the reason to NAME the expiry — "cannot-run" alone would also be satisfied by a
  // gate that failed to spawn, and those need different responses.
  ["a gate that sleeps past its timeout", () => scratchGate("sleep 30\n"), "cannot-run", 2000, /did not finish within/],
];
console.log("── grader self-test — what does the grader say about a gate that cannot run? ──");
console.log("  " + "case".padEnd(38) + "gate-on-scenario".padEnd(48) + "expected".padEnd(12) + "result");
console.log("  " + "-".repeat(112));
{
  const t = makeTree();
  let bad = 0;
  for (const [name, mk, expected, tmo, whyRe] of SELFTEST) {
    const gv = gateVerdictOn(mk(), t, {}, tmo ?? GATE_TIMEOUT_MS);
    const got = gv.verdict;
    // The reason is asserted where one is specified: a verdict that is right for the wrong reason is
    // how "could not check" became "clean" in the first place.
    const ok = got === expected && (!whyRe || whyRe.test(gv.why || ""));
    if (!ok) bad++;
    console.log("  " + name.padEnd(38) + gateSaysOf(gv).padEnd(48) + expected.padEnd(12) + (ok ? "ok" : "MISMATCH"));
  }
  fs.rmSync(t, { recursive: true, force: true });
  for (let i = 0; i < selftestN; i++) fs.rmSync(path.join(APP, "docs", `.gate-selftest-${i}.sh`), { force: true });
  if (bad) {
    console.log(`\n  FAIL(4): ${bad} self-test case(s) mismatched — the grader is not trustworthy, so the`);
    console.log("           matrix below would not be either. Not running it.");
    process.exit(4);
  }
  console.log("  all cases as expected — a gate that cannot run is now UNMEASURED, not REDUNDANT\n");
}

// The same self-test for runHarness, whose failure payload is PROTECTED rather than REDUNDANT.
// The LAST case is the one that matters most: the real harness against the real gate must still come
// back green. Without it, a discriminator that never matches would turn every row UNMEASURED — loud,
// but just as wrong, and a self-test made only of negatives would call that a pass.
{
  const scratchHarness = (body) => {
    const name = `.harness-selftest-${selftestN++}.mjs`;
    fs.writeFileSync(path.join(APP, "docs", name), body);
    return name;
  };
  const CASES = [
    ["a harness file that does not exist", "no-such-harness-r20.mjs", "cannot-run"],
    ["a harness with a syntax error", scratchHarness("const x = ;\n"), "cannot-run"],
    ["a harness that crashes on line 1", scratchHarness('throw new Error("unrelated crash");\n'), "cannot-run"],
    // A BLOCKING sleep, not an unsettled promise. `await new Promise(() => {})` does NOT hang: node
    // detects the unsettled top-level await and exits 13 immediately, so the first version of this row
    // tested nothing and came back "cannot-run: exit 13, no summary line" — the right verdict for the
    // wrong reason. The regex on the reason is the only thing that caught it.
    ["a harness that never returns",
      scratchHarness("Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30000);\n"),
      "cannot-run", 2000, /did not finish within/],
    ["CONTROL the real harness on the real gate", "deploy-gate-values.mjs", "green"],
  ];
  console.log("── grader self-test — and the harness runner, whose failure reads PROTECTED ──");
  console.log("  " + "case".padEnd(44) + "harness".padEnd(40) + "expected".padEnd(12) + "result");
  console.log("  " + "-".repeat(106));
  let bad = 0;
  for (const [name, file, expected, tmo, whyRe] of CASES) {
    const hv = runHarness(file, GATE, tmo ?? HARNESS_TIMEOUT_MS);
    const ok = hv.verdict === expected && (!whyRe || whyRe.test(hv.why || ""));
    if (!ok) bad++;
    const shown = hv.verdict === "cannot-run" ? `cannot-run: ${hv.why.replace(/^\S+ /, "")}` : hv.verdict;
    console.log("  " + name.padEnd(44) + shown.slice(0, 39).padEnd(40) + expected.padEnd(12) + (ok ? "ok" : "MISMATCH"));
  }
  for (let i = 0; i < selftestN; i++) {
    fs.rmSync(path.join(APP, "docs", `.harness-selftest-${i}.mjs`), { force: true });
  }
  if (bad) {
    console.log(`\n  FAIL(4): ${bad} harness-runner case(s) mismatched. Not running the matrix.`);
    process.exit(4);
  }
  console.log("  all cases as expected — a harness that never ran is now UNMEASURED, not PROTECTED\n");
}

const byFamily = {};
for (const [fam, famWhy, pick] of FAMILIES) {
  console.log(`── family "${fam}" — ${famWhy}`);
  // Composed from the same widths as the rows below, not typed out beside them: a header that
  // re-states the row format is a second copy of it, and the copy is the one that drifts.
  console.log("  " + "check".padEnd(34) + "applied".padEnd(9) + "harness".padEnd(9)
    + "gate-on-scenario".padEnd(34) + "verdict");
  console.log("  " + "-".repeat(94));
  const tally = { PROTECTED: [], REDUNDANT: [], UNTESTED: [], UNMEASURED: [] };
  for (const m of MUTATIONS) {
    const [label, , , scenario, opts] = m;
    const mutated = pick(m)(SRC);
    const why = notApplied(fam, m, mutated);
    if (why) {
      tally.UNMEASURED.push(`${label} (${why})`);
      console.log(`  ${label.padEnd(34)}${"NO".padEnd(9)}${"-".padEnd(9)}${"-".padEnd(34)}UNMEASURED`);
      continue;
    }
    fs.writeFileSync(MUTANT, mutated);
    if (!parses(MUTANT)) {
      tally.UNMEASURED.push(`${label} (mutant does not parse)`);
      console.log(`  ${label.padEnd(34)}${"yes".padEnd(9)}${"noparse".padEnd(9)}${"-".padEnd(34)}UNMEASURED`);
      continue;
    }
    const hv = runHarness("deploy-gate-values.mjs", MUTANT);
    const hs = runHarness("deploy-gate-shapes.mjs", MUTANT);
    const caught = hv.verdict === "RED" || hs.verdict === "RED";
    // A RED from either is a genuine catch and settles the row. Only when NEITHER caught it does a
    // harness that could not run matter — then the row is unknown, not clean.
    const harnessBroke = caught ? null : [hv, hs].find((h) => h.verdict === "cannot-run");

    let gateSays = "n/a";
    const tree = scenario();
    if (tree) {
      // isolateGate: put the gate where neither its tree nor its repo-root carries node_modules, which
      // is the only way dotenv genuinely fails to resolve.
      let gp = MUTANT;
      if (opts && opts.isolateGate) {
        const iso = fs.mkdtempSync(path.join(os.tmpdir(), "r19b-iso-"));
        fs.mkdirSync(path.join(iso, "docs"));
        gp = path.join(iso, "docs", "gate.sh");
        fs.writeFileSync(gp, mutated);
      }
      const extra = opts && opts.preload ? { NODE_OPTIONS: `--require ${path.join(tree, "preload.cjs")}` } : {};
      gateSays = gateSaysOf(gateVerdictOn(gp, tree, extra));
      fs.rmSync(tree, { recursive: true, force: true });
    }

    const verdict = caught ? "PROTECTED"
      : harnessBroke ? "UNMEASURED"
      : gateSays === "refused" ? "REDUNDANT"
      : gateSays === "passed" ? "UNTESTED" : "UNMEASURED";
    // The reason travels with the row. An UNMEASURED that does not say why is the same defect this
    // round exists to remove, one report further out.
    const reason = harnessBroke ? harnessBroke.why : gateSays !== "n/a" ? gateSays : null;
    tally[verdict].push(verdict === "UNMEASURED" && reason ? `${label} (${reason})` : label);
    const harnessCol = caught ? "RED" : harnessBroke ? "no-run" : "green";
    console.log(`  ${label.padEnd(34)}${"yes".padEnd(9)}${harnessCol.padEnd(9)}${gateSays.padEnd(34)}${verdict}`);
  }
  byFamily[fam] = tally;
  console.log();
}
fs.rmSync(MUTANT, { force: true });

for (const [fam] of FAMILIES) {
  const t = byFamily[fam];
  console.log(`  [${fam}]  PROTECTED ${t.PROTECTED.length}  REDUNDANT ${t.REDUNDANT.length}  UNTESTED ${t.UNTESTED.length}  UNMEASURED ${t.UNMEASURED.length}`);
  if (t.UNTESTED.length) console.log(`           UNTESTED:   ${t.UNTESTED.join(", ")}`);
  if (t.UNMEASURED.length) console.log(`           UNMEASURED: ${t.UNMEASURED.join(", ")}`);
}

// ── THE EXIT CONDITION, WRITTEN AGAINST ITS OWN PREDICTION ──────────────────────────────────────
// The R-19 audit predicted the next model would be whatever asserts "UNTESTED must stay 0", and that it
// would check the COUNT and not the FAMILIES. So this does not check a count: it iterates the families
// that ran, requires each to be fully classified, and names the family in the failure. A family added
// to FAMILIES is covered without touching this code.
//
// THE PREDICTION IS NOT DEFEATED, AND SAYING SO IS THE POINT. This is narrower than reality in the
// familiar direction: it is exhaustive over the families THIS FILE DEFINES, and nothing enumerates the
// families that exist. There is no authority to ask — no oracle can produce "every way a human might
// break a check" — so the clause the rule reserves for that case fires here, and the limit is the
// finding rather than a gap to be closed by adding a third family.
let untested = 0; let unmeasured = 0;
for (const [fam] of FAMILIES) {
  untested += byFamily[fam].UNTESTED.length;
  unmeasured += byFamily[fam].UNMEASURED.length;
}
console.log();
// At the end as well as the start: a run that began quiet and was crowded halfway through would look
// identical to a clean one if only the opening line were recorded.
console.log(conditionLine("at end  "));
console.log();
console.log("  PROTECTED is relative to the family applied. Two families ran; the set of families is not");
console.log("  enumerable and is not claimed to be complete.");
if (untested) {
  console.log(`\n  FAIL(1): ${untested} UNTESTED across families — nothing protects those checks.`);
  process.exit(1);
}
if (unmeasured) {
  console.log(`\n  FAIL(3): ${unmeasured} UNMEASURED across families — could not find out, which is not`);
  console.log("           a pass. Exit 3, distinct from 1, because the two need different responses.");
  process.exit(3);
}
console.log("\n  OK: every check classified in every family that ran.");
