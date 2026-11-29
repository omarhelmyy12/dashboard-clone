// R-22b / UID 1537 — the admin/ceo drift repair, and the trap in the obvious fix.
//
// EXERCISED, NOT READ. Boots the REAL server twice against a seeded temporary DATA_DIR and asserts on
// what it logged and what it wrote. A repair that has never run is a description of one.
//
// WHY A SECOND HARNESS RATHER THAN MORE ROWS IN r22-role-migration-matrix.mjs: that one seeds FOUR
// roles (admin, manager, auditor, employee) and no `ceo`. With a partial store the drift check can
// never reach zero — it correctly reports the nine missing DEFAULT_ROLES keys forever — so "the DRIFT
// line stops" is not provable there. This seeds a store shaped like the LIVE one: every built-in key
// present and matching DEFAULT_ROLES, with the drift confined to admin/ceo's action lists (the shape
// actually observed on disk: nine names, `manageIntegrations` absent, plus dead names).
//
// THE ASSERTION THAT MATTERS MOST is that `ceo` does not come back holding `resetPassword`. The obvious
// one-liner repairs against the normaliser's `known` set (= ASSIGNABLE_ACTIONS = ALL_ACTIONS +
// GRANTABLE_CAPABILITIES), which contains it, and would grant ceo an inherent password reset that
// server/index.js:6870 explicitly says it must never have. That failure is SILENT — the drift line
// stops either way — so it is asserted here on the STORE, not inferred from the log.
//
// SAFETY, and why each pin is here rather than left to the ambient environment:
//   DATA_DIR    a temp dir seeded with a roles.json shaped like the live one. Never the real store.
//   SESSION_DIR a temp dir. The session store is shared and cookies ignore ports, so an unpinned
//               scratch boot can sign the operator out of the real server.
//   ODOO_URL    pinned to an unreachable local port. NEITHER Odoo host is a sandbox.
//   API_PORT    a high port, distinct from every other harness. PORT is ignored on this path.
//
// Run: node docs/r22b-drift-repair-matrix.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const SERVER_SRC = fs.readFileSync(path.join(APP, "server", "index.js"), "utf8");

// The vocabulary is read from the server source rather than restated here: a hand-copied list is a
// second source of truth that drifts, and this harness exists because of drift.
const listAfter = (decl) => {
  const i = SERVER_SRC.indexOf(decl);
  if (i === -1) return null;
  return (SERVER_SRC.slice(i, SERVER_SRC.indexOf("\n", i)).match(/"[a-zA-Z]+"/g) || []).map((s) => s.slice(1, -1));
};
const ALL_ACTIONS = listAfter("const ALL_ACTIONS = [");
const GRANTABLE = listAfter("const GRANTABLE_CAPABILITIES = [");
if (!ALL_ACTIONS || !GRANTABLE) {
  console.error("ABORT: could not read ALL_ACTIONS / GRANTABLE_CAPABILITIES from server/index.js");
  process.exit(2);
}

// Every built-in key, parsed from DEFAULT_ROLES so the seed cannot fall behind the code. Each entry is
// copied verbatim EXCEPT admin/ceo's actions, which are replaced with the drifted live shape below.
const DEFAULTS = [];
{
  const start = SERVER_SRC.indexOf("const DEFAULT_ROLES = [");
  const block = SERVER_SRC.slice(start, SERVER_SRC.indexOf("\n];", start));
  for (const line of block.split("\n")) {
    if (!/^\s*\{ key: "/.test(line)) continue;
    const obj = line.trim().replace(/,\s*$/, "").replace(/\[\.\.\.ALL_PAGES\]/, "__ALL_PAGES__").replace(/\[\.\.\.ALL_ACTIONS\]/, "__ALL_ACTIONS__");
    // eslint-disable-next-line no-eval
    const r = eval(`(${obj.replace(/__ALL_PAGES__/, JSON.stringify(listAfter("const ALL_PAGES = ["))).replace(/__ALL_ACTIONS__/, JSON.stringify(ALL_ACTIONS))})`);
    DEFAULTS.push(r);
  }
}
if (DEFAULTS.length < 10) { console.error(`ABORT: parsed only ${DEFAULTS.length} DEFAULT_ROLES entries`); process.exit(2); }

// The drift actually observed on disk: admin/ceo carry a STALE subset of ALL_ACTIONS (the newest
// vocabulary names never reached an existing store) plus dead names no guard reads. Both the missing
// and the extra direction are present, because a repair that appends without pruning passes on the
// first and fails on the second.
const DEAD = ["approveHrTicket", "seeInternalNotes", "uploadDocument"];
const STALE = ALL_ACTIONS.slice(0, Math.max(1, ALL_ACTIONS.length - 2));   // the newest names absent
const SEED = DEFAULTS.map((r) => (r.key === "admin" || r.key === "ceo")
  ? { ...r, actions: [...STALE, ...DEAD] }
  : { ...r, actions: [...(r.actions || [])] });

const root = fs.mkdtempSync(path.join(os.tmpdir(), "r22b-drift-"));
const DATA_DIR = path.join(root, "data");
const SESSION_DIR = path.join(root, "sessions");
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(SESSION_DIR, { recursive: true });
const ROLES = path.join(DATA_DIR, "roles.json");
fs.writeFileSync(ROLES, `${JSON.stringify(SEED, null, 2)}\n`);
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), "[]\n");   // or the empty-DATA_DIR guard treats this as a fresh store

// The ambient environment is a fixture input whether or not anyone intends it to be: inheriting it
// wholesale boots MSAL with whatever AZURE_* happens to be exported and the process can die before the
// repair runs — which reads as "the repair is absent", true and completely misleading.
const childEnv = () => {
  const e = { ...process.env };
  for (const k of Object.keys(e)) if (/^AZURE_/.test(k) || /^SMTP_/.test(k)) delete e[k];
  return e;
};

// Parameterised on DATA_DIR/SESSION_DIR/port so the positive control at the end can boot a SEPARATE
// seeded store on its own port without disturbing the store under test.
const bootAt = (dataDir, sessDir, port) => new Promise((resolve) => {
  const child = spawn(process.execPath, [path.join(APP, "server", "index.js")], {
    cwd: APP,
    env: {
      ...childEnv(),
      DATA_DIR: dataDir, SESSION_DIR: sessDir,
      ODOO_URL: loopbackOdooUrl("http://127.0.0.1:1"),            // unreachable on purpose
      ODOO_DB: "none", ODOO_USERNAME: "none", ODOO_API_KEY: "none",
      API_PORT: port, PORT: port,
      NODE_ENV: "production",
      SESSION_SECRET: "r22b-fixture-not-a-real-secret-value-000000",
      AZURE_CLIENT_ID: "00000000-0000-0000-0000-000000000000",
      AZURE_TENANT_ID: "common",
      AZURE_CLIENT_SECRET: "r22b-fixture-value-not-a-credential",
      AZURE_REDIRECT_URI: `http://127.0.0.1:${port}/auth/callback`,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  const done = () => { try { child.kill(); } catch {} resolve(out); };
  // Wait for the drift check too: it runs AFTER the repair, and its line (or its absence) is the
  // measurement. Keying only on the repair line could sample the log before warnRoleDrift had spoken.
  child.stdout.on("data", (d) => { out += d; if (/UID 1537/.test(out) && /running on http/.test(out)) done(); });
  child.stderr.on("data", (d) => { out += d; });
  child.on("exit", () => resolve(out));
  setTimeout(done, 25000);
});
const boot = () => bootAt(DATA_DIR, SESSION_DIR, "5203");

const results = [];
const check = (name, want, got, note = "") => results.push({ name, want, got, ok: JSON.stringify(want) === JSON.stringify(got), note });
const sameSet = (a, b) => JSON.stringify([...(a || [])].sort()) === JSON.stringify([...b].sort());

// ── boot 1 ───────────────────────────────────────────────────────────────────────────────────────
const first = await boot();
const afterFirst = JSON.parse(fs.readFileSync(ROLES, "utf8"));
const roleOf = (rs, k) => rs.find((r) => r.key === k)?.actions || [];

// The control: the seed must actually have been drifted, or every assertion below is vacuous.
check("CONTROL: the seed really did drift from ALL_ACTIONS before the boot", true,
  !sameSet(roleOf(SEED, "admin"), ALL_ACTIONS) && !sameSet(roleOf(SEED, "ceo"), ALL_ACTIONS),
  `seeded admin=${roleOf(SEED, "admin").length} name(s) vs ALL_ACTIONS=${ALL_ACTIONS.length}`);
check("CONTROL: the seed drifted in BOTH directions (missing AND extra)", true,
  ALL_ACTIONS.some((a) => !roleOf(SEED, "admin").includes(a)) && roleOf(SEED, "admin").some((a) => !ALL_ACTIONS.includes(a)));
check("CONTROL: the repair announced itself on the first boot", true, /\[roles\] UID 1537/.test(first));

check("first boot NAMED the drifted roles and what was missing/extra", true,
  /UID 1537: admin drifts from ALL_ACTIONS — missing \[/.test(first) && /UID 1537: ceo drifts from ALL_ACTIONS/.test(first));

// ── the repair, asserted on the STORE ────────────────────────────────────────────────────────────
check("admin.actions EQUALS ALL_ACTIONS after the repair (equality, not superset)", true,
  sameSet(roleOf(afterFirst, "admin"), ALL_ACTIONS), `got ${roleOf(afterFirst, "admin").length} name(s)`);
check("ceo.actions EQUALS ALL_ACTIONS after the repair (equality, not superset)", true,
  sameSet(roleOf(afterFirst, "ceo"), ALL_ACTIONS), `got ${roleOf(afterFirst, "ceo").length} name(s)`);
check("the extra (dead) names were PRUNED, not merely topped up", [],
  roleOf(afterFirst, "admin").filter((a) => DEAD.includes(a)));

// THE ONE THAT MATTERS MOST — read off the store, not inferred from the log.
check("ceo does NOT hold resetPassword", false, roleOf(afterFirst, "ceo").includes("resetPassword"));
check("admin does NOT carry resetPassword in its STORED list either (it is inherent, not stored)",
  false, roleOf(afterFirst, "admin").includes("resetPassword"));
check("no off-by-default capability landed on any full-access role", [],
  [...new Set([...roleOf(afterFirst, "admin"), ...roleOf(afterFirst, "ceo")].filter((a) => GRANTABLE.includes(a)))]);
// The trap, stated as a property of the source rather than of this run: repairing against the
// normaliser's `known` set would have granted it, because `known` is ASSIGNABLE_ACTIONS.
check("GRANTABLE_CAPABILITIES is genuinely inside ASSIGNABLE_ACTIONS (so `known` really is the trap)",
  true, GRANTABLE.length > 0 && /const ASSIGNABLE_ACTIONS = \[\.\.\.ALL_ACTIONS, \.\.\.GRANTABLE_CAPABILITIES\]/.test(SERVER_SRC));
check("...and NOT inside ALL_ACTIONS (which is what the repair assigns)", [],
  ALL_ACTIONS.filter((a) => GRANTABLE.includes(a)));

// ── other roles must be untouched by a repair scoped to the full-access pair ─────────────────────
for (const k of ["coo", "hr_head", "manager", "cfo", "operations", "employee"]) {
  check(`${k}.actions unchanged by the full-access repair`, roleOf(SEED, k).sort(), roleOf(afterFirst, k).sort());
}

// ── boot 2 — the DRIFT line stops, and the affirmative line is present ───────────────────────────
const second = await boot();
check("second boot: the [roles] DRIFT line is GONE", false, /\[roles\] DRIFT/.test(second),
  (second.match(/\[roles\] DRIFT[^\n]*/) || [""])[0].slice(0, 160));
// "full access" rather than "ALL_ACTIONS": the repair assigns ALL_ACTIONS MINUS
// GRANTABLE_CAPABILITIES, so the log names what it actually enforces. The two are identical while the
// vocabulary is configured correctly; the wording is what stays true if it ever is not.
// Anchored on the STABLE part of the sentence, not its trailing punctuation. R-25 appended an
// integrity clause to this line and the old pattern went red on the full stop alone — a harness that
// fails on a comma tells you nothing about the property and trains people to edit the assertion.
check("second boot: the affirmative UID 1537 line is present (silence would not prove it ran)", true,
  /UID 1537: admin\/ceo actions equal full access \(\d+ name\(s\)\) — 0 full-access drift/.test(second));
// R-25 / UID 1549 — and that line must now be backed by a re-read of the SAVED store, not by a re-check
// of the array the repair just assigned. Without this, the sentence above can be true and vacuous.
check("second boot: the affirmative line reports an on-disk re-read", true,
  /re-read from disk/.test(second));
check("second boot: the affirmative UID 1528 line is present too", true,
  /UID 1528: examined \d+ role\(s\) against \d+ assignable name\(s\) — 0 unknown\. Already normalised\./.test(second));
check("second boot: it did NOT re-repair (idempotent)", false, /UID 1537: admin drifts from ALL_ACTIONS/.test(second));
const afterSecond = JSON.parse(fs.readFileSync(ROLES, "utf8"));
check("second boot: admin/ceo still equal ALL_ACTIONS", true,
  sameSet(roleOf(afterSecond, "admin"), ALL_ACTIONS) && sameSet(roleOf(afterSecond, "ceo"), ALL_ACTIONS));
check("second boot: ceo still does NOT hold resetPassword", false, roleOf(afterSecond, "ceo").includes("resetPassword"));

// ── the POSITIVE CONTROL for the drift line itself ───────────────────────────────────────────────
//
// MEASURED, AND IT CORRECTED THIS HARNESS. The first draft asserted "boot 1 prints DRIFT, boot 2 does
// not". Boot 1 does NOT print it: the repair is upstream of warnRoleDrift in the same boot, so the line
// stops IMMEDIATELY rather than on the next start. That is better than the round asked for — but it
// leaves both boots silent, and a check that is silent because it went blind looks identical to a check
// that is silent because there is nothing to report. (This project has shipped that twice.)
//
// So the line's absence is only evidence if the line is REACHABLE. This boots a third store drifted in
// a way the repair deliberately does NOT cover — a non-full-access role, `coo`, missing an action — and
// requires the DRIFT line to appear and to NAME it. That proves the detector is live and this harness
// can observe it, which is what makes the admin/ceo silence above a repair rather than a blind spot.
{
  const cRoot = fs.mkdtempSync(path.join(os.tmpdir(), "r22b-ctrl-"));
  const cData = path.join(cRoot, "data");
  const cSess = path.join(cRoot, "sessions");
  fs.mkdirSync(cData, { recursive: true });
  fs.mkdirSync(cSess, { recursive: true });
  // `customizeKpis`, specifically: it appears in NO migration, so nothing puts it back. The first
  // choice here was `manageMembers`, and the control failed — 2026-07-add-managemembers-capability
  // re-granted it to coo before the drift check ran, so the store was legitimately un-drifted and the
  // silence was correct. A control has to be drifted in a way nothing else repairs, or it measures the
  // migrations rather than the drift check.
  const cSeed = DEFAULTS.map((r) => r.key === "coo"
    ? { ...r, actions: (r.actions || []).filter((a) => a !== "customizeKpis") }
    : { ...r, actions: [...(r.actions || [])] });
  fs.writeFileSync(path.join(cData, "roles.json"), `${JSON.stringify(cSeed, null, 2)}\n`);
  fs.writeFileSync(path.join(cData, "accounts.json"), "[]\n");
  const ctrl = await bootAt(cData, cSess, "5204");
  check("POSITIVE CONTROL: a drift the repair does not cover IS reported", true,
    /\[roles\] DRIFT/.test(ctrl), (ctrl.match(/\[roles\] DRIFT[^\n]*/) || [""])[0].slice(0, 160));
  check("POSITIVE CONTROL: the reported drift NAMES coo.actions", true, /coo\.actions/.test(ctrl));
  check("POSITIVE CONTROL: and it does NOT name admin.actions or ceo.actions (those were repaired)",
    false, /admin\.actions|ceo\.actions/.test(ctrl));
  fs.rmSync(cRoot, { recursive: true, force: true });
}

// ── the OPERATOR-EDITED store: the migration must ask the store, not the code table ──────────────
//
// THE GAP THIS CLOSES, AND IT WAS A REAL DEFECT. The first version of
// 2026-08-add-runfirmwidejobs-capability keyed on role NAME — a hardcoded
// ["admin","ceo","coo","hr_head","manager"] — while the base guard was
// accountCan(req.account, "createEngagement"), i.e. whoever holds that capability IN THE STORE. Every
// built-in except admin/ceo is `locked: false`, so Settings → Positions can move createEngagement
// around freely, and then the two sets diverge in both directions.
//
// NEITHER INSTRUMENT COULD SEE IT. r22-capability-vocabulary-matrix computes BOTH sides of its holder
// equality by regexing DEFAULT_ROLES source lines and never opens a roles.json; the scenarios above
// seed every non-admin/ceo role verbatim from DEFAULT_ROLES, so the migration is a 0-change no-op and
// the only rows it touches are admin/ceo, which accountCan short-circuits anyway. "Filled by the
// migration" was asserted in the branch doc and never observed. This scenario observes it.
{
  const eRoot = fs.mkdtempSync(path.join(os.tmpdir(), "r22b-edited-"));
  const eData = path.join(eRoot, "data");
  const eSess = path.join(eRoot, "sessions");
  fs.mkdirSync(eData, { recursive: true });
  fs.mkdirSync(eSess, { recursive: true });
  const eRoles = path.join(eData, "roles.json");

  // A store an operator has plausibly edited, with NO runFirmWideJobs anywhere (it predates the name):
  //   operations  — GRANTED createEngagement (a non-default holder)      → must GAIN the trigger
  //   custom_lead — a minted custom position holding createEngagement    → must GAIN the trigger
  //   manager     — createEngagement REMOVED on purpose                  → must NOT gain the trigger
  const eSeed = DEFAULTS.map((r) => {
    const actions = (r.actions || []).filter((a) => a !== "runFirmWideJobs");
    if (r.key === "operations") return { ...r, actions: [...actions, "createEngagement"] };
    if (r.key === "manager") return { ...r, actions: actions.filter((a) => a !== "createEngagement") };
    return { ...r, actions };
  });
  eSeed.push({ key: "custom_lead", label: "Lead (custom)", rank: 2, allowedPages: ["dashboard", "projects"],
    actions: ["createEngagement"], reviewer: false, canAssign: false, locked: false, protected: false, isCustom: true });
  fs.writeFileSync(eRoles, `${JSON.stringify(eSeed, null, 2)}\n`);
  fs.writeFileSync(path.join(eData, "accounts.json"), "[]\n");

  // CONTROLS FIRST: the seed must really be in the state the assertions assume, or they are vacuous.
  check("CONTROL: seeded store carries NO runFirmWideJobs anywhere (it predates the name)", [],
    eSeed.filter((r) => (r.actions || []).includes("runFirmWideJobs")).map((r) => r.key));
  check("CONTROL: seeded operations/custom_lead hold createEngagement; manager does not", true,
    (eSeed.find((r) => r.key === "operations").actions.includes("createEngagement"))
    && (eSeed.find((r) => r.key === "custom_lead").actions.includes("createEngagement"))
    && !(eSeed.find((r) => r.key === "manager").actions.includes("createEngagement")));

  await bootAt(eData, eSess, "5205");
  const after = JSON.parse(fs.readFileSync(eRoles, "utf8"));
  const acts = (k) => after.find((r) => r.key === k)?.actions || [];

  // NARROWING direction — a non-default holder must not lose the trigger it had at base.
  check("edited store: `operations` HELD createEngagement, so it GAINS runFirmWideJobs", true,
    acts("operations").includes("runFirmWideJobs"), `operations=[${acts("operations").join(", ")}]`);
  check("edited store: a CUSTOM position holding createEngagement also gains it (keys can be anything)",
    true, acts("custom_lead").includes("runFirmWideJobs"));
  // WIDENING direction — the worse one: an authority deliberately removed must NOT come back.
  check("edited store: `manager` had createEngagement REMOVED, so it does NOT gain runFirmWideJobs",
    false, acts("manager").includes("runFirmWideJobs"), `manager=[${acts("manager").join(", ")}]`);
  // and the roles that legitimately kept it are still covered
  check("edited store: coo/hr_head (still holding createEngagement) gain it", true,
    acts("coo").includes("runFirmWideJobs") && acts("hr_head").includes("runFirmWideJobs"));
  check("edited store: a role with neither capability gains nothing", false,
    acts("employee").includes("runFirmWideJobs"));

  // THE PROPERTY, stated once over the whole store: holders(runFirmWideJobs) === holders(createEngagement),
  // excluding admin/ceo, which the UID 1537 repair force-assigns to ALL_ACTIONS.
  const holdersOf = (cap) => after.filter((r) => !["admin", "ceo"].includes(r.key))
    .filter((r) => (r.actions || []).includes(cap)).map((r) => r.key).sort();
  check("edited store: runFirmWideJobs holders EQUAL createEngagement holders (the base guard's set)",
    holdersOf("createEngagement"), holdersOf("runFirmWideJobs"));
  check("edited store: and that set is non-empty (non-vacuous)", true, holdersOf("createEngagement").length >= 3,
    `[${holdersOf("createEngagement").join(", ")}]`);

  fs.rmSync(eRoot, { recursive: true, force: true });
}

// ── FAIL-CLOSED under a misconfigured vocabulary ─────────────────────────────────────────────────
//
// THE DEFECT THIS ROW EXISTS FOR, WHICH THIS ROUND SHIPPED AND THEN REMOVED. The first version of the
// repair BAILED OUT (`return`) if ALL_ACTIONS ever contained an off-by-default name, logging "roles.json
// is unchanged". That was fail-OPEN and the message was false: DEFAULT_ROLES seeds `[...ALL_ACTIONS]`
// onto ceo BEFORE the repair runs, the `return` disabled the only code that would strip it, and the
// unconditional saveRoles() at the end of the migration block PERSISTED it. A guard written to stop ceo
// inheriting `resetPassword` was the thing that made it permanent.
//
// So this boots the REAL server against a source with `resetPassword` injected into ALL_ACTIONS and a
// store that does NOT exist (the seeded path, where the leak enters), then reads `ceo` off the STORE.
// The source is restored from a byte copy in a finally and the restore is asserted.
{
  const bak = path.join(os.tmpdir(), `r22b-failclosed-${process.pid}.bak`);
  const original = fs.readFileSync(path.join(APP, "server", "index.js"), "utf8");
  fs.writeFileSync(bak, original);
  const fRoot = fs.mkdtempSync(path.join(os.tmpdir(), "r22b-failclosed-"));
  const fData = path.join(fRoot, "data");
  const fSess = path.join(fRoot, "sessions");
  fs.mkdirSync(fData, { recursive: true });
  fs.mkdirSync(fSess, { recursive: true });
  fs.writeFileSync(path.join(fData, "accounts.json"), "[]\n");   // no roles.json: seeded from DEFAULT_ROLES
  let out = "";
  try {
    const mutated = original.replace(/("manageIntegrations",\s*"runFirmWideJobs")\]/, '$1, "resetPassword"]');
    check("CONTROL: the fail-closed mutation actually applied (not inert)", true, mutated !== original);
    if (mutated !== original) {
      fs.writeFileSync(path.join(APP, "server", "index.js"), mutated);
      out = await bootAt(fData, fSess, "5207");
    }
  } finally {
    fs.writeFileSync(path.join(APP, "server", "index.js"), fs.readFileSync(bak, "utf8"));
    check("CONTROL: server/index.js restored byte-identical after the mutation", true,
      fs.readFileSync(path.join(APP, "server", "index.js"), "utf8") === original);
    fs.rmSync(bak, { force: true });
  }
  const seeded = fs.existsSync(path.join(fData, "roles.json"))
    ? JSON.parse(fs.readFileSync(path.join(fData, "roles.json"), "utf8")) : [];
  const actsOf = (k) => seeded.find((r) => r.key === k)?.actions || [];
  check("misconfigured ALL_ACTIONS: ceo STILL does not hold resetPassword (fail-CLOSED)",
    false, actsOf("ceo").includes("resetPassword"), `ceo=${actsOf("ceo").length} name(s)`);
  check("misconfigured ALL_ACTIONS: admin's stored list does not carry it either",
    false, actsOf("admin").includes("resetPassword"));
  check("misconfigured ALL_ACTIONS: the strip is announced, not silent", true,
    /STRIPPING them from admin\/ceo anyway/.test(out));
  check("misconfigured ALL_ACTIONS: it does NOT claim 'roles.json is unchanged' (the false message)",
    false, /roles\.json is unchanged/.test(out));
  fs.rmSync(fRoot, { recursive: true, force: true });
}

fs.rmSync(root, { recursive: true, force: true });

let pass = 0;
for (const r of results) {
  if (r.ok) pass++;
  console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${r.name.padEnd(72)} want=${JSON.stringify(r.want)} got=${JSON.stringify(r.got)}${r.note ? "  " + r.note : ""}`);
}
console.log(`\n${pass}/${results.length} passed`);
console.log("  Booted the real server twice against a seeded temp DATA_DIR, with SESSION_DIR isolated and");
console.log("  ODOO_URL pinned unreachable. Neither Odoo host was contacted and the real store was untouched.");
process.exit(pass === results.length ? 0 : 1);
