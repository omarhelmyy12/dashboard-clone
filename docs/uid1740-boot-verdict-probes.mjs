// UID 1740 — grade docs/uid1740-write-gate-boot-verdict.mjs by restoring each regression it exists to catch.
//
// Each probe applies one or more edits and declares the EXACT set of rows that must go red. A probe passes
// only if that set, and nothing else, reddens: a missing red is a blind row, an extra red is a cascade that
// proves nothing about attribution.
//
// Disciplines this file enforces on itself:
//   1. BASE FIRST. It refuses to run (exit 3) if `git status --porcelain` reports ANYTHING in the worktree —
//      a modified tracked file anywhere (this grader included, and every server module, not only the three
//      it mutates) or an untracked, non-ignored file (e.g. a stray module dropped into server/). Ignored
//      files are not checked; the one ignored input that could matter, a .env, is not read by the harness's
//      boot (DOTENV_CONFIG_PATH points at a file that does not exist). It also refuses unless the unmutated
//      matrix is green. A killed earlier run can leave a value-only mutant in the tree, and the next run
//      would adopt it as its baseline and still report "restored".
//        An earlier version checked only its three subject files while its report implied the whole tree;
//      the independent audit graded stray edits to the grader itself, another server module and an
//      untracked server file at 11/11. The guard now covers what the claim says.
//   2. THE EDIT IS CONFIRMED LIVE BEFORE ANY RESULT IS READ. Every anchor is a single line, so CRLF and LF
//      cannot defeat it, and must occur EXACTLY ONCE in the text it is applied to (an ambiguous anchor is
//      VOID, never applied). After writing, each file is re-read and every patched region PRINTED. An
//      absent edit is VOID, never a pass.
//   3. A matrix exit other than 1 is a crash, a could-not-look, or a false green — not a graded failure.
//
// Setup: `npm ci`, never `npm install` — install re-sorts one key in package-lock.json, the worktree goes
// dirty, and this grader (by design, rule 1) refuses to run.
//
// Run: node docs/uid1740-boot-verdict-probes.mjs
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MATRIX = path.join(APP, "docs", "uid1740-write-gate-boot-verdict.mjs");
const FILES = {
  index: path.join(APP, "server", "index.js"),
  shared: path.join(APP, "server", "scheduled-odoo-target.mjs"),
  matrix: MATRIX,
};
const REL = Object.fromEntries(Object.entries(FILES).map(([k, f]) => [k, path.relative(APP, f).split(path.sep).join("/")]));

// ── BASE FIRST: the WHOLE worktree, not just the subjects ─────────────────────────────────────────
const status = spawnSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: APP, encoding: "utf8" });
const dirtyEntries = (status.stdout || "").split(/\r?\n/).filter(Boolean);
if (status.status !== 0 || dirtyEntries.length) {
  console.log(`REFUSING (exit 3): the worktree is not clean — ${status.status !== 0 ? "(git status failed)" : dirtyEntries.join(" · ")}`);
  if (dirtyEntries.length && dirtyEntries.every((e) => /package-lock\.json$/.test(e))) {
    console.log("  Only package-lock.json differs: that is what `npm install` does (it re-sorts a key). Restore it and set up with `npm ci`.");
  } else {
    console.log("A previous run may have been killed mid-probe, or something was edited. Commit or restore, then re-run.");
  }
  process.exit(3);
}
const ORIGINAL = Object.fromEntries(Object.entries(FILES).map(([k, f]) => [k, fs.readFileSync(f, "utf8")]));
const restoreAll = () => { for (const [k, f] of Object.entries(FILES)) fs.writeFileSync(f, ORIGINAL[k]); };
process.on("exit", restoreAll);
process.on("SIGINT", () => { restoreAll(); process.exit(130); });

const runMatrix = () => spawnSync(process.execPath, [MATRIX], { encoding: "utf8", cwd: APP, timeout: 300000 });
const base = runMatrix();
if (base.status !== 0) {
  console.log(`REFUSING (exit 3): the UNMUTATED matrix is not green (exit ${base.status}). Grading needs a green base.`);
  console.log((base.stdout || "") + (base.stderr || ""));
  process.exit(3);
}
const eol = (t) => (t.includes("\r\n") ? "CRLF" : "LF");
console.log(`  base: worktree clean, matrix green · line endings ${Object.keys(FILES).map((k) => `${k}=${eol(ORIGINAL[k])}`).join(" ")}`);

const ROW = {
  DERIVATION: /DERIVATION — gatedOdooDatabase/,
  BUILDER: /BUILDER — every decision branch/,
  CTRL_UNSET: /BUILDER CONTROL — with ODOO_DB unset/,
  CTRL_DIFFER: /BUILDER CONTROL — the permitted and refused lines differ/,
  BOOT_OK: /BOOT — with ODOO_DB=kozmandb/,
  BOOT_UNSET: /BOOT — with ODOO_DB UNSET/,
  GATE_OK: /GATE — booted with ODOO_DB=kozmandb/,
  GATE_UNSET: /GATE — booted with ODOO_DB UNSET/,
  SRC_CONTROL: /SOURCE CONTROL — the walker/,
  SRC_ENVREAD: /SOURCE — process\.env\.ODOO_DB is read by member access/,
  SRC_INPUTSDB: /SOURCE — scheduledOdooTargetInputs\(\) returns/,
  SRC_SHARED: /SOURCE — the boot line and the scheduled gate each CALL/,
  SRC_ACCESSOR: /SOURCE — no gate-path function body calls odooDatabase\(\) by NAME/,
};

// Anchors reused by several probes.
const BOOT_CALL = "  console.log(scheduledOdooTargetVerdictLine(scheduledOdooTargetInputs()).line);";
const GATE_CALL = "  const decision = scheduledOdooTargetDecision(scheduledOdooTargetInputs());";
const GATE_FN = "function scheduledJobTarget(jobName) {";
const INPUTS_RETURN = "  return { configured: hasOdooConfig(), baseUrl: odooBaseUrl(), database: gatedOdooDatabase() };";
const KILL_SWITCH_DECISION = { file: "shared", find: "    allowed: true,", to: "    allowed: !arguments[0]?.killSwitch,   /* MUTANT: kill switch */", expect: "/* MUTANT: kill switch */" };
const KILL_SWITCH_INPUT = { file: "index", find: INPUTS_RETURN,
  to: "  return { configured: hasOdooConfig(), baseUrl: odooBaseUrl(), database: gatedOdooDatabase(), killSwitch: true };   /* MUTANT: kill switch on */",
  expect: "killSwitch: true };   /* MUTANT: kill switch on */" };

const PROBES = [
  // ── the 1740 regressions (cumulative: never removed, sets re-declared as rows are added) ──────────
  { id: "P1a-the-exact-mutation", what: "the boot line derives its own database through odooDatabase(), as ac0b74d's shape would with the fallback",
    edits: [{ file: "index", find: BOOT_CALL, to: "  const database = odooDatabase();   /* MUTANT */ console.log(scheduledOdooTargetVerdictLine({ configured: hasOdooConfig(), baseUrl: odooBaseUrl(), database }).line);", expect: "const database = odooDatabase();   /* MUTANT */" }],
    red: ["BOOT_UNSET", "GATE_UNSET", "SRC_SHARED", "SRC_ACCESSOR"] },
  { id: "P1b-fallback-override-only", what: "the boot line keeps the shared inputs but overrides database with the fallback",
    edits: [{ file: "index", find: BOOT_CALL, to: "  console.log(scheduledOdooTargetVerdictLine({ ...scheduledOdooTargetInputs(), database: odooDatabase() }).line);   /* MUTANT */", expect: "database: odooDatabase() }).line);   /* MUTANT */" }],
    red: ["BOOT_UNSET", "GATE_UNSET", "SRC_ACCESSOR"] },
  { id: "P2-third-copy-returns", what: "the write rejector gets its own copy of the derivation back (identical text; behaviour unchanged — only STRUCTURE rows can see it)",
    edits: [{ file: "index", find: "  const database = gatedOdooDatabase();   // UID 1740: the one derivation every write gate shares", to: "  const database = String(process.env.ODOO_DB || \"\").trim();   /* MUTANT */", expect: "const database = String(process.env.ODOO_DB || \"\").trim();   /* MUTANT */" }],
    red: ["SRC_ENVREAD", "SRC_SHARED"] },
  { id: "P3-shared-derivation-grows-fallback", what: "the one derivation falls back to kozmandb — line and gate both permit with the database unset",
    edits: [{ file: "shared", find: "  return String(env.ODOO_DB || \"\").trim();", to: "  return String(env.ODOO_DB || \"kozmandb\").trim();   /* MUTANT */", expect: "|| \"kozmandb\").trim();   /* MUTANT */" }],
    red: ["DERIVATION", "CTRL_UNSET", "CTRL_DIFFER", "BOOT_UNSET", "GATE_UNSET"] },
  { id: "P4-gate-and-line-drift-apart", what: "the scheduled GATE derives its own inputs through the fallback while the line stays correct",
    edits: [{ file: "index", find: GATE_CALL, to: "  const decision = scheduledOdooTargetDecision({ configured: hasOdooConfig(), baseUrl: odooBaseUrl(), database: odooDatabase() });   /* MUTANT */", expect: "database: odooDatabase() });   /* MUTANT */" }],
    red: ["GATE_UNSET", "SRC_SHARED", "SRC_ACCESSOR"] },
  { id: "P5-inputs-feed-the-fallback", what: "the shared inputs function hands the gate AND the line the fallback — they agree, and are both wrong",
    edits: [{ file: "index", find: INPUTS_RETURN, to: "  return { configured: hasOdooConfig(), baseUrl: odooBaseUrl(), database: odooDatabase() };   /* MUTANT */", expect: "database: odooDatabase() };   /* MUTANT */" }],
    red: ["BOOT_UNSET", "GATE_UNSET", "SRC_INPUTSDB", "SRC_ACCESSOR"] },
  { id: "P6-builder-always-permitted", what: "the shipped builder prints PERMITTED whatever the decision",
    edits: [{ file: "shared", find: '    + `verdict=${decision.allowed ? "PERMITTED" : "REFUSED"}${detail}; `', to: '    + `verdict=PERMITTED${detail}; `   /* MUTANT */', expect: "verdict=PERMITTED${detail}; `   /* MUTANT */" }],
    red: ["BUILDER", "CTRL_UNSET", "BOOT_UNSET", "GATE_UNSET"] },
  { id: "P9-silent-boot", what: "THE ORIGINAL SHAPE: the verdict line is never called at boot",
    edits: [{ file: "index", find: "  logScheduledOdooTargetVerdict();   // unconditional: prints on permit AND on refusal", to: "  /* MUTANT: silent boot */", expect: "/* MUTANT: silent boot */" }],
    red: ["BOOT_OK", "BOOT_UNSET", "GATE_OK", "GATE_UNSET"] },
  { id: "P10-refusal-only-logging", what: "the line prints only when the gate REFUSES — a permit is never stated, so the deploy check has nothing to read",
    edits: [{ file: "index", find: BOOT_CALL, to: "  const v = scheduledOdooTargetVerdictLine(scheduledOdooTargetInputs()); if (!v.decision.allowed) console.log(v.line);   /* MUTANT: refusal-only */", expect: "if (!v.decision.allowed) console.log(v.line);   /* MUTANT: refusal-only */" }],
    red: ["BOOT_OK", "GATE_OK"] },
  { id: "P7-walker-blind-to-calls", what: "the source walker stops recording calls — the name-only accessor row then passes VACUOUSLY; the control catches it",
    edits: [{ file: "matrix", find: '      if ((n.type === "CallExpression" || n.type === "OptionalCallExpression") && n.callee?.type === "Identifier") names.add(n.callee.name);', to: "      if (false) names.add(n.callee.name);   /* MUTANT: blind walker */", expect: "if (false) names.add(n.callee.name);   /* MUTANT: blind walker */" }],
    red: ["SRC_CONTROL", "SRC_SHARED"] },
  { id: "P8-walker-blind-to-env-reads", what: "the source walker stops recording process.env.ODOO_DB reads",
    edits: [{ file: "matrix", find: "      envReads.push(owner);", to: "      /* MUTANT: blind */ void owner;", expect: "/* MUTANT: blind */ void owner;" }],
    red: ["SRC_CONTROL", "SRC_ENVREAD"] },

  // ── 1740b: DEMONSTRATION 1 — a fourth gate input ───────────────────────────────────────────────────
  { id: "P11-kill-switch", what: "a fourth input (a kill switch) added through the shared inputs: with every input passed through, the LINE now says REFUSED",
    edits: [KILL_SWITCH_DECISION, KILL_SWITCH_INPUT],
    red: ["BOOT_OK", "GATE_OK"],
    note: "The brief's proof item: after the pass-through fix, the kill switch turns a LINE row (BOOT_OK) red." },
  { id: "P11-pre-fix-shape", what: "the audit's exact demonstration: kill switch on, and the builder re-listing three fields as 91547d8 did",
    edits: [KILL_SWITCH_DECISION, KILL_SWITCH_INPUT,
      { file: "shared", find: "  const decision = scheduledOdooTargetDecision({ ...inputs, database: db });", to: "  const decision = scheduledOdooTargetDecision({ configured: inputs.configured, baseUrl: inputs.baseUrl, database: db });   /* MUTANT: re-listed */", expect: "/* MUTANT: re-listed */" }],
    red: ["GATE_OK"],
    note: "The line prints PERMITTED while the gate makes zero calls. Every LINE row stays green — only the GATE row sees it." },

  // ── 1740b: DEMONSTRATION 2 — gate-side drifts that walk past every source row ─────────────────────
  { id: "P12-helper", what: "the gate reads the fallback through a new helper",
    edits: [{ file: "index", find: GATE_FN, to: "function gateDatabase() { return odooDatabase(); }   /* MUTANT: helper */ function scheduledJobTarget(jobName) {", expect: "/* MUTANT: helper */" },
      { file: "index", find: GATE_CALL, to: "  const decision = scheduledOdooTargetDecision({ ...scheduledOdooTargetInputs(), database: gateDatabase() });", expect: "database: gateDatabase() });" }],
    red: ["GATE_UNSET"] },
  { id: "P13-inline-fallback", what: "an inline fallback beside the shared derivation, in the gate",
    edits: [{ file: "index", find: GATE_CALL, to: "  const decision = scheduledOdooTargetDecision({ ...scheduledOdooTargetInputs(), database: gatedOdooDatabase() || \"kozmandb\" });   /* MUTANT: inline fallback */", expect: "/* MUTANT: inline fallback */" }],
    red: ["GATE_UNSET"] },
  { id: "P14-alias", what: "the gate calls the accessor through an alias",
    edits: [{ file: "index", find: GATE_FN, to: "const resolveGateDb = odooDatabase;   /* MUTANT: alias */ function scheduledJobTarget(jobName) {", expect: "/* MUTANT: alias */" },
      { file: "index", find: GATE_CALL, to: "  const decision = scheduledOdooTargetDecision({ ...scheduledOdooTargetInputs(), database: resolveGateDb() });", expect: "database: resolveGateDb() });" }],
    red: ["GATE_UNSET"] },
  { id: "P15-destructured-read", what: "the gate destructures ODOO_DB from process.env and falls back inline",
    edits: [{ file: "index", find: GATE_CALL, to: "  const { ODOO_DB } = process.env; const decision = scheduledOdooTargetDecision({ ...scheduledOdooTargetInputs(), database: ODOO_DB || \"kozmandb\" });   /* MUTANT: destructured */", expect: "/* MUTANT: destructured */" }],
    red: ["GATE_UNSET"] },
];

let notGraded = 0;
const observedRed = new Set();   // from GRADED probes only — a declared set is a claim, not an observation
for (const p of PROBES) {
  console.log(`\n=== ${p.id}  [${[...new Set(p.edits.map((e) => REL[e.file]))].join(", ")}]`);
  console.log(`    ${p.what}`);
  if (p.note) console.log(`    note: ${p.note}`);

  // Apply every edit to an in-memory copy first; an anchor must occur exactly once in the text it meets.
  const working = { ...ORIGINAL };
  let voidReason = null;
  for (const e of p.edits) {
    const n = working[e.file].split(e.find).length - 1;
    if (n !== 1) { voidReason = `anchor occurs ${n} times in ${REL[e.file]} (must be exactly 1)`; break; }
    working[e.file] = working[e.file].replace(e.find, () => e.to);
  }
  if (voidReason) { console.log(`  VOID — ${voidReason}. The probe never applied. NOT a pass.`); notGraded += 1; continue; }
  for (const k of new Set(p.edits.map((e) => e.file))) fs.writeFileSync(FILES[k], working[k]);

  // ── CONFIRM EVERY EDIT IS LIVE, AND SHOW IT, BEFORE READING ANY RESULT ────────────────────────
  let allLive = true;
  console.log("  patched regions, read back from disk:");
  for (const e of p.edits) {
    const after = fs.readFileSync(FILES[e.file], "utf8");
    const idx = after.indexOf(e.expect);
    if (idx < 0) { allLive = false; console.log(`    | (${REL[e.file]}: edit NOT FOUND)`); continue; }
    const from = after.lastIndexOf("\n", idx) + 1;
    const to = after.indexOf("\n", idx);
    console.log(`    | ${REL[e.file]}: ${after.slice(from, to < 0 ? undefined : to).trim().slice(0, 170)}`);
  }
  console.log(`  every edit live on disk: ${allLive}`);
  if (!allLive) { restoreAll(); console.log("  VOID — an edit is not present after writing. Result NOT read."); notGraded += 1; continue; }

  const r = runMatrix();
  restoreAll();
  const restored = Object.entries(FILES).every(([k, f]) => fs.readFileSync(f, "utf8") === ORIGINAL[k]);

  const out = `${r.stdout || ""}${r.stderr || ""}`;
  const redLines = out.split("\n").filter((l) => /^\s*FAIL\s/.test(l));
  const redKeys = Object.entries(ROW).filter(([, re]) => redLines.some((l) => re.test(l))).map(([k]) => k);
  const unattributed = redLines.filter((l) => !Object.values(ROW).some((re) => re.test(l)));
  const missing = p.red.filter((k) => !redKeys.includes(k));
  const extra = redKeys.filter((k) => !p.red.includes(k));
  const crashed = r.status !== 1;
  const ok = !crashed && !missing.length && !extra.length && !unattributed.length && restored;

  const reach = (/gated scan reached Odoo\s+→ (.*)$/m.exec(out) || [])[1];
  if (reach) console.log(`  observed: ${reach.replace(/\s*\[[^\]]*\]/g, "").trim()}`);
  console.log(`  matrix exit=${r.status}  red=[${redKeys.join(", ")}]  expected=[${p.red.join(", ")}]  restored=${restored}`);
  if (crashed) console.log(`  !! matrix exit ${r.status} — a crash, a could-not-look, or a false green; not a graded failure`);
  if (missing.length) console.log(`  !! expected red but GREEN (a blind row): ${missing.join(", ")}`);
  if (extra.length) console.log(`  !! red but NOT expected (a cascade, not attribution): ${extra.join(", ")}`);
  if (unattributed.length) console.log(`  !! red line matching no known row:\n${unattributed.map((l) => `       ${l.trim().slice(0, 110)}`).join("\n")}`);
  if (!restored) console.log("  !! SUBJECT NOT RESTORED");
  console.log(`  ${ok ? "GRADED" : "NOT GRADED"}`);
  if (!ok) notGraded += 1;
  else redKeys.forEach((k) => observedRed.add(k));
}

// Every row must be OBSERVED red under at least one graded probe, or it has never been shown able to fail.
const neverGraded = Object.keys(ROW).filter((k) => !observedRed.has(k));
const clean = Object.entries(FILES).every(([k, f]) => fs.readFileSync(f, "utf8") === ORIGINAL[k]);
console.log(`\n${PROBES.length - notGraded}/${PROBES.length} probes graded`);
console.log(`rows never reddened by any probe: ${neverGraded.length ? neverGraded.join(", ") : "none"}`);
console.log(`all subjects restored byte-identical: ${clean}`);
process.exit(notGraded || neverGraded.length || !clean ? 1 : 0);
