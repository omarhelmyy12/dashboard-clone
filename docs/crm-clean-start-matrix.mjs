// THE CRM CLEAN START: rehearsal and test suite of tools/live/crm-clean-start.mjs (docs/crm-clean-start.md), on a
// SYNTHETIC store set that covers every state the tool acts on or leaves alone.
//
// The store (built here, accepted by the tree's own validateCrmRecords, graded in row 0):
//   two companies; clients active, archived only, left out of figures only, archived + left out, Dubai;
//   opportunities new, assessment, proposition, won-unsigned, lost, signed through an active / completed / lapsed /
//   renewed engagement, one with a provisional engagement, one reopened after its engagement was cancelled, and a
//   same-client, same-service open pair (the routes never create one, the loader accepts it: it drives the undo's
//   OPEN_OPPORTUNITY_EXISTS branch);
//   engagements provisional (handover queued); active one-time queued with 0 attempts and no row (as engagement 3);
//   active one-time whose handover created a CRM row whose project the mock reports ARCHIVED (retirable); active
//   recurring whose handover created a CRM row whose project the mock reports PRESENT (the retire stops ROW_NOT_STALE);
//   active recurring with no handover (company 2); completed; lapsed; renewed and its next term; cancelled;
//   delivery rows: a retired CRM row, the two live CRM rows above, two legacy rows without origin;
//   accounts: #1 the Administrator (a random per-run password hashed by the app's own hashPassword, taken from
//   server/index.js), and four staff.
// Scenarios, each graded with PASS/FAIL rows:
//   A  plan on the synthetic copy: the exact steps per id, the counts, no stop, the not-undoable list, the deals the
//      undo will not reopen; planSha256 stable across two runs and equal to sha256(JSON.stringify({steps, stops}));
//      neither the summary nor plan.json holds a name, an email or a path; an invalid store is refused. The tool's
//      own refusals: console without, or with another, --approved-sha; an --out that exists; a plan --out inside
//      --data-dir.
//   D  STOP: a copy with a stored in_progress handover (and the two other stop rules): the plan lists the stops; the
//      console script refuses that phase and sends only GET /me; a later phase is not refused. Also (a stand-in
//      fetch, no server): another account, no session, a script whose steps or stops were edited, a deal whose
//      engagement is not the planned one, and how each stop is reported: a 200 without the expected state, a 5xx
//      and no answer are POSSIBLY APPLIED (in the undo list, "uncertain"), 500 SAVE_FAILED is not; a retire whose
//      RETIRED record was not written is a WARNING.
//   B  the live build on a temp copy (mock :6100, boot :6101), signed in as #1; the emitted console script run in a
//      vm with __crmFetch (base URL, cookie, X-Forwarded-Proto) phase by phase, in the run order; every step 2xx
//      but the planned ROW_NOT_STALE row; the check mode after each phase; no Odoo write (only the two project
//      reads of the retire); the audit entries of each step; the views after.
//   F  NOTIFICATIONS: what notifications.json gains at each step of B (type, audience, account ids); a positive
//      control (a Client Handler change) proves the diff sees a notification.
//   C  undo on B's server: clients back first, the run's lost deals reopened, the reported refusals, and the list
//      of what no route undoes, still in place.
//   E  VERSION_CONFLICT (boot :6102): a client changed through the app after the plan: the script stops at it with
//      409, nothing after it is sent, and its undo list is exactly the steps before.
//   G  ANOTHER WRITER (boot :6103): Start work on planned deal 10 after the plan (it does not raise the deal's
//      version): the deals script refuses before any write and the new provisional engagement stays provisional;
//      then, on a fresh plan, Start work on deal 30 lands mid-run: the script reads 30 again before its Lost and
//      stops there, nothing sent for it.
//   H  AN ARCHIVED CLIENT'S RECORDS (boot :6103 again, after G; operator, 28 Sep): the default engagement and deal
//      lists leave an archived client's records out; Show archived (includeArchived=1) brings them back, marked
//      clientArchived; the figures do not change; Renewals keeps every active recurring term; the pages' shipped list
//      queries; both tabs rendered (react-dom/server) with the server's own rows.
//   K  the check mode fails when it must: a pristine store, an unplanned change, a deleted record, a moved
//      sequence, an unexpected live row, a retire's CRM engagement changed beyond handover.deliveryCheck.
// Nothing here reads a real .env or contacts a real host: DOTENV_CONFIG_PATH names a path that does not exist, the
// app root must hold no .env, ODOO_URL passes loopbackOdooUrl, the mock refuses every write method, and every server
// loads tools/live/preload-loopback.mjs (bind 127.0.0.1; its [loopback] line is graded before any request). Every
// DATA_DIR is a temp folder this file deletes. Ports 6100-6103 only; each is proved free at the end.
// Run:  node docs/crm-clean-start-matrix.mjs        Env: CRM_APP (the app tree; default the repo holding this file),
//       CRM_CLEAN_START_TOOL (the tool under test; default <CRM_APP>/tools/live/crm-clean-start.mjs)
//       node docs/crm-clean-start-matrix.mjs --emit-synthetic <new dir>
//       writes the synthetic store set above (the files of the pristine copy, accounts with their password hashes of a
//       random password nobody keeps), plus an email-config.json with stand-in SMTP settings (example.test host and
//       user, a random password), to <new dir>, which must not exist, and exits: no scenario runs, no server starts.
//       It is the stand-in live copy for tools/crm-clean-start-rehearse.mjs.
// Exit: 0 every row passes (or the set was emitted); 1 a row failed; 2 could not run (setup, a port, a boot).
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(process.env.CRM_APP || path.join(HERE, ".."));
// CRM_CLEAN_START_TOOL: the tool under test (default the tree's own); a mutant copy is graded by the same rows.
const TOOL = path.resolve(process.env.CRM_CLEAN_START_TOOL || path.join(APP, "tools", "live", "crm-clean-start.mjs"));
const PRELOAD = path.join(APP, "tools", "live", "preload-loopback.mjs");
const PORTS = Object.freeze({ MOCK: 6100, B: 6101, E: 6102, G: 6103 });
// --emit-synthetic <new dir>: write the synthetic store set there and exit (nothing else runs). No other argument.
const ARGV = process.argv.slice(2);
const EMIT_DIR = ARGV.length === 2 && ARGV[0] === "--emit-synthetic" && ARGV[1] ? path.resolve(ARGV[1]) : null;
if (ARGV.length && !EMIT_DIR) { console.error("usage: node docs/crm-clean-start-matrix.mjs [--emit-synthetic <new dir>]"); process.exit(2); }
if (EMIT_DIR && fs.existsSync(EMIT_DIR)) { console.error("--emit-synthetic: that folder exists already; give a new one"); process.exit(2); }
class Emitted extends Error {}
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), "crm-clean-start-"));
const PW = `Ccs-${crypto.randomBytes(12).toString("hex")}!`;
const SESSION_SECRET = crypto.randomBytes(24).toString("hex");
const NOTE = "Trial system reset before go-live (Sep 2026)";
const RETIRE_REASON = "Trial system reset before go-live: Odoo project archived";
const UNDO_NOTE = "Undo of the trial system reset";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = (v) => JSON.stringify(v === undefined ? null : v);
const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === "object"
  ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
const sha256 = (t) => crypto.createHash("sha256").update(t, "utf8").digest("hex");
class CouldNotRun extends Error {}

// ── rows ────────────────────────────────────────────────────────────────────────────────────────────────
let passed = 0; let failed = 0;
function check(name, want, got) {
  const w = J(want); const g = J(got); const ok = w === g;
  if (ok) passed += 1; else failed += 1;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `\n        want=${w}\n        got =${g}`}`);
  return ok;
}
function grade(ok, name, detail = "") {
  if (ok) passed += 1; else failed += 1;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  [${detail}]` : ""}`);
  return ok;
}

// ── dates ───────────────────────────────────────────────────────────────────────────────────────────────
const NOW = Date.now(); const DAY = 86_400_000;
const iso = (daysAgo) => new Date(NOW - daysAgo * DAY).toISOString();
const dateIn = (days) => new Date(NOW + days * DAY).toISOString().slice(0, 10);
const ymAdd = (ym, n) => { const [y, m] = ym.split("-").map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };
const THIS_MONTH = new Date(NOW).toISOString().slice(0, 7);

// ── synthetic accounts (emails acctNN@crm-clean-start.example.test) ─────────────────────────────────────
const PEOPLE = [
  { id: 1, roleKey: "admin", position: "Administrator" },
  { id: 3, roleKey: "coo", roleTemplateKey: "partnerships_operations", companyId: 1, position: "Head of Partnerships & Operations" },
  { id: 4, roleKey: "operations", roleTemplateKey: "crm_executive", companyId: 1, position: "Sr. Executive - Strategic Partnerships & Executive Office" },
  { id: 8, roleKey: "manager", roleTemplateKey: "staff_oversight", companyId: 1, position: "Tax Manager" },
  { id: 9, roleKey: "operations", roleTemplateKey: "crm_executive", companyId: 2, position: "Sr. Executive - Strategic Partnerships & Executive Office" },
];
const emailOf = (id) => `acct${String(id).padStart(2, "0")}@crm-clean-start.example.test`;
const nameOf = (id) => (id === 1 ? "Synthetic Administrator" : `Synthetic staff ${String(id).padStart(2, "0")}`);

// ── templates, ids ──────────────────────────────────────────────────────────────────────────────────────
const T = { VAT: `tpl_${"5a".repeat(16)}`, SETUP: `tpl_${"8d".repeat(16)}`, PAY: `tpl_${"7c".repeat(16)}`, AUDIT: `tpl_${"6b".repeat(16)}` };
const tpl = (id, name, crm) => ({ id, name, builtin: false, archived: false, crm, stages: { "Synthetic stage": [{ name: "Synthetic task", requires: "message" }] } });
const TEMPLATES = [tpl(T.VAT, "Synthetic VAT filing", { family: "tax", suggestedType: "recurring" }),
  tpl(T.SETUP, "Synthetic company setup", { family: "corporate", suggestedType: "one_time" }),
  tpl(T.PAY, "Synthetic payroll", { family: "payroll", suggestedType: "recurring" }),
  tpl(T.AUDIT, "Synthetic audit", { family: "audit", suggestedType: "one_time" })];
const C = { ENG3: 1, PLAIN: 4, ARCH: 7, EXCL: 9, BOTH: 11, DUBAI: 13, OTC: 16, RECC: 19, DONE: 22, REN: 25, CANC: 29, B_A: 32, B_LAPSED: 36 };
const O = { ENG3: 2, NEW: 5, ASSESS: 6, PROP: 8, WON_UNSIGNED: 10, LOST: 12, PROV: 14, OTC: 17, RECC: 20, DONE: 23, REN: 26, REOPENED: 30, B_ASSESS: 33, B_REC: 34, B_LAPSED: 37, DUP: 39 };
const E = { ENG3: 3, PROV: 15, OTC: 18, RECC: 21, DONE: 24, REN: 27, NEXT: 28, CANC: 31, B_REC: 35, B_LAPSED: 38 };
const ROW = { LEGACY1: 60, LEGACY2: 61, ARCH: 90, PRESENT: 91, RETIRED: 92 };
const PROJ = { ARCH: 9990, PRESENT: 9991, RETIRED: 9992 };
const HIGH = 39;
const REC = (amount, currency = "EGP") => ({ type: "recurring", basis: "per_month", amount, currency });
const ONE = (amount, currency = "EGP") => ({ type: "one_time", basis: "total", amount, currency });
const ONE_TERM = { end: dateIn(45) };
const REC_TERM = { start: ymAdd(THIS_MONTH, -3), months: 12 };
const termFor = (sale) => (sale.type === "one_time" ? { ...ONE_TERM } : { ...REC_TERM });

function buildRecords(nameKey) {
  const client = (id, companyId, extra = {}) => {
    const name = `Synthetic client ${String(id).padStart(2, "0")}`;
    return { kind: "client", id, companyId, name, nameKey: nameKey(name), dubai: false, clientHandlerAccountId: companyId === 1 ? 4 : 9,
      odooPartnerId: null, archived: false, version: 1, createdAt: iso(400), createdByAccountId: 1, updatedAt: iso(400), updatedByAccountId: 1, ...extra };
  };
  const hist = (event, stage, daysAgo, extra = {}) => ({ event, stage, at: iso(daysAgo), byAccountId: 4, ...extra });
  const ORDER = ["new", "assessment", "proposition", "won"];
  const climb = (to, start = 90) => [hist("created", "new", start), ...ORDER.slice(1, ORDER.indexOf(to) + 1).map((s, i) => hist("moved", s, start - 1 - i))];
  const opp = (id, companyId, clientId, templateId, sale, stage, extra = {}) => {
    const history = extra.history || climb(stage);
    return { kind: "opportunity", id, companyId, clientId, templateId, batchId: id, source: "referral", sale, stage,
      term: stage === "won" ? termFor(sale) : null, lost: null, existingAtCreation: false, version: history.length,
      createdAt: history[0].at, createdByAccountId: 4, updatedAt: history[history.length - 1].at, updatedByAccountId: 4, ...extra, history };
  };
  const eng = (id, companyId, clientId, opportunityId, templateId, sale, state, extra = {}) => ({ kind: "engagement", id, companyId, clientId,
    opportunityId, templateId, sale, term: termFor(sale), state, workStartedAt: null, workStartedByAccountId: null,
    signedAt: state === "provisional" || state === "cancelled" ? null : iso(50), signedByAccountId: state === "provisional" || state === "cancelled" ? null : 4,
    depositReceived: null, noticeDays: sale.type === "recurring" ? 60 : null, completedAt: null, completedByAccountId: null, cancelled: null,
    followUp: null, handover: null, previousTermId: null, renewal: null, lapse: null, version: 1,
    createdAt: iso(55), createdByAccountId: 4, updatedAt: iso(50), updatedByAccountId: 4, ...extra });
  const queued = (queuedBy, daysAgo) => ({ state: "queued", queuedAt: iso(daysAgo), queuedByAccountId: 4, queuedBy, projectManagerAccountId: null,
    assignedByAccountId: null, assignedAt: null, partnerChoice: null, odooPartnerId: null, deliveryEngagementId: null, odooProjectId: null,
    intent: null, attempts: [], outcome: null });
  const created = (rowId, projectId, partnerId) => ({ state: "created", queuedAt: iso(80), queuedByAccountId: 4, queuedBy: "sign",
    projectManagerAccountId: 8, assignedByAccountId: 1, assignedAt: iso(79), partnerChoice: { stored: true }, odooPartnerId: partnerId,
    deliveryEngagementId: rowId, odooProjectId: projectId, intent: null, attempts: [], outcome: null });
  const lostOf = (reasonKey, note, daysAgo) => ({ reasonKey, note, at: iso(daysAgo), byAccountId: 4 });
  return [
    client(C.ENG3, 1),
    opp(O.ENG3, 1, C.ENG3, T.SETUP, ONE(20000), "won"),
    eng(E.ENG3, 1, C.ENG3, O.ENG3, T.SETUP, ONE(20000), "active", { signedAt: iso(3), handover: queued("sign", 3) }),
    client(C.PLAIN, 1),
    opp(O.NEW, 1, C.PLAIN, T.SETUP, ONE(15000), "new"),
    opp(O.ASSESS, 1, C.PLAIN, T.VAT, REC(3000), "assessment"),
    client(C.ARCH, 1, { archived: true, excludeFromFigures: false }),
    opp(O.PROP, 1, C.ARCH, T.PAY, REC(2500), "proposition"),
    client(C.EXCL, 1, { excludeFromFigures: true }),
    opp(O.WON_UNSIGNED, 1, C.EXCL, T.SETUP, ONE(12000), "won"),
    client(C.BOTH, 1, { archived: true, excludeFromFigures: true, clientHandlerAccountId: 3 }),
    opp(O.LOST, 1, C.BOTH, T.AUDIT, ONE(9000), "proposition", { lost: lostOf("price", null, 30),
      history: [...climb("proposition"), hist("lost", "proposition", 30, { reasonKey: "price", note: null })] }),
    client(C.DUBAI, 1, { dubai: true }),
    opp(O.PROV, 1, C.DUBAI, T.VAT, REC(1500, "AED"), "won"),
    eng(E.PROV, 1, C.DUBAI, O.PROV, T.VAT, REC(1500, "AED"), "provisional", { workStartedAt: iso(10), workStartedByAccountId: 4, handover: queued("start_work", 10) }),
    client(C.OTC, 1, { odooPartnerId: 7016 }),
    opp(O.OTC, 1, C.OTC, T.SETUP, ONE(30000), "won"),
    eng(E.OTC, 1, C.OTC, O.OTC, T.SETUP, ONE(30000), "active", { handover: created(ROW.ARCH, PROJ.ARCH, 7016) }),
    client(C.RECC, 1, { odooPartnerId: 7019 }),
    opp(O.RECC, 1, C.RECC, T.VAT, REC(4000), "won"),
    eng(E.RECC, 1, C.RECC, O.RECC, T.VAT, REC(4000), "active", { handover: created(ROW.PRESENT, PROJ.PRESENT, 7019) }),
    client(C.DONE, 1, { odooPartnerId: 7022 }),
    opp(O.DONE, 1, C.DONE, T.AUDIT, ONE(25000), "won"),
    eng(E.DONE, 1, C.DONE, O.DONE, T.AUDIT, ONE(25000), "completed", { completedAt: iso(30), completedByAccountId: 4,
      handover: { ...created(ROW.RETIRED, PROJ.RETIRED, 7022), deliveryCheck: { code: "RETIRED", projectId: PROJ.RETIRED, deliveryEngagementId: ROW.RETIRED, at: iso(20) } } }),
    client(C.REN, 1),
    opp(O.REN, 1, C.REN, T.PAY, REC(2000), "won"),
    eng(E.REN, 1, C.REN, O.REN, T.PAY, REC(2000), "renewed", { term: { start: ymAdd(THIS_MONTH, -14), months: 12 }, signedAt: iso(420),
      renewal: { review: null, proposedAt: iso(70), proposedByAccountId: 4, renewedAt: iso(60), renewedByAccountId: 4, nextTermId: E.NEXT } }),
    eng(E.NEXT, 1, C.REN, null, T.PAY, REC(2200), "active", { term: { start: ymAdd(THIS_MONTH, -2), months: 12 }, previousTermId: E.REN, signedAt: iso(60) }),
    client(C.CANC, 1),
    opp(O.REOPENED, 1, C.CANC, T.SETUP, ONE(8000), "won", { history: [hist("created", "new", 90), hist("moved", "won", 85),
      hist("lost", "won", 40, { reasonKey: "other", note: "Synthetic note" }), hist("reopened", "won", 35, { note: "Synthetic note" })] }),
    eng(E.CANC, 1, C.CANC, O.REOPENED, T.SETUP, ONE(8000), "cancelled", { workStartedAt: iso(45), workStartedByAccountId: 4,
      cancelled: { reasonKey: "opportunity_lost", at: iso(40), byAccountId: 4 }, handover: queued("start_work", 45) }),
    client(C.B_A, 2),
    opp(O.B_ASSESS, 2, C.B_A, T.VAT, REC(3500), "assessment"),
    opp(O.B_REC, 2, C.B_A, T.PAY, REC(4500), "won"),
    eng(E.B_REC, 2, C.B_A, O.B_REC, T.PAY, REC(4500), "active"),
    client(C.B_LAPSED, 2),
    opp(O.B_LAPSED, 2, C.B_LAPSED, T.VAT, REC(1800), "won"),
    eng(E.B_LAPSED, 2, C.B_LAPSED, O.B_LAPSED, T.VAT, REC(1800), "lapsed", { lapse: { reasonKey: "fee", note: null, at: iso(20), byAccountId: 9 } }),
    opp(O.DUP, 1, C.PLAIN, T.SETUP, ONE(7000), "assessment"),
  ];
}
function buildRows() {
  const legacy = (id, projectId) => ({ id, leadId: null, clientName: `Synthetic legacy client ${id}`, clientId: 7000 + id, service: "Synthetic VAT filing",
    managerId: 31, companyId: 1, type: "recurring", cadence: "monthly", termStart: ymAdd(THIS_MONTH, -6), durationMonths: 12, durationConfirmed: true,
    ongoing: false, closingOffsetDays: 7, projectId, generatedPeriods: [], status: "active", createdAt: iso(200), lastRun: null });
  const crmRow = (id, crmEngagementId, clientId, partnerId, templateId, projectId, extra = {}) => ({ id, origin: "crm", crmEngagementId,
    clientName: `Synthetic client ${String(clientId).padStart(2, "0")}`, clientId: partnerId, service: TEMPLATES.find((t) => t.id === templateId).name,
    templateId, managerId: 31, projectManagerAccountId: 8, companyId: 1, type: "one_time", cadence: "monthly", termStart: null, durationMonths: null,
    durationConfirmed: true, closingOffsetDays: 7, projectId, generatedPeriods: [], status: "active", createdAt: iso(79), lastRun: null,
    projectMarker: `[[KZCRM|eng:${crmEngagementId}|delivery:${id}]]`, startDate: iso(79).slice(0, 10), endDate: ONE_TERM.end, ...extra });
  return [legacy(ROW.LEGACY1, 9960), legacy(ROW.LEGACY2, 9961),
    crmRow(ROW.ARCH, E.OTC, C.OTC, 7016, T.SETUP, PROJ.ARCH),
    crmRow(ROW.PRESENT, E.RECC, C.RECC, 7019, T.VAT, PROJ.PRESENT, { type: "retainer", termStart: REC_TERM.start, durationMonths: 12, startDate: undefined, endDate: undefined }),
    crmRow(ROW.RETIRED, E.DONE, C.DONE, 7022, T.AUDIT, PROJ.RETIRED, { status: "completed",
      retired: { at: iso(20), byAccountId: 1, reason: "Synthetic reason", statusBefore: "active", projectId: PROJ.RETIRED, projectState: "missing" } })];
}
function writeStore(dir, records, rows, hashPassword) {
  fs.mkdirSync(dir, { recursive: true });
  const w = (name, v) => fs.writeFileSync(path.join(dir, name), JSON.stringify(v, null, 1));
  w("accounts.json", PEOPLE.map((p) => ({ id: p.id, name: nameOf(p.id), email: emailOf(p.id), role: p.position, position: p.position, roleKey: p.roleKey,
    ...(p.roleTemplateKey ? { roleTemplateKey: p.roleTemplateKey } : {}), ...(p.companyId ? { companyId: p.companyId } : {}),
    allowedPages: null, clientId: null, capabilities: [], capabilityOverrides: { allow: [], deny: [] }, status: "active",
    passwordHash: hashPassword(PW), createdAt: iso(300), invitedBy: "crm-clean-start harness" })));
  const rolesFixture = path.join(APP, "docs", "fixtures", "settings-admin-only-live-roles-2026-09-19.json");
  if (!fs.existsSync(rolesFixture)) throw new CouldNotRun("docs/fixtures/settings-admin-only-live-roles-2026-09-19.json is missing");
  fs.copyFileSync(rolesFixture, path.join(dir, "roles.json"));
  w("account-sequence.json", { highWater: 9 });
  w("service-templates.json", TEMPLATES);
  w("engagement-project-recovery.json", []);
  w("engagement-project-recovery-state.json", { version: 1, initialized: true });
  w("crm-records.json", records);
  w("crm-sequence.json", { highWater: HIGH });
  w("engagements.json", rows);
  w("engagement-sequence.json", { highWater: Math.max(...rows.map((r) => r.id)) });
  w("notifications.json", []);
  w("audit-log.json", []);
}
const STORE_FILES = ["crm-records.json", "crm-sequence.json", "engagements.json", "engagement-sequence.json"];
function copyDir(from, to) { fs.mkdirSync(to, { recursive: true }); for (const f of fs.readdirSync(from)) if (fs.statSync(path.join(from, f)).isFile()) fs.copyFileSync(path.join(from, f), path.join(to, f)); }
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return undefined; } };
const listIn = (dir, name) => { const v = readJson(path.join(dir, name)); return Array.isArray(v) ? v : []; };
const recIn = (dir, id) => listIn(dir, "crm-records.json").find((r) => r && r.id === id) || null;
const rowIn = (dir, id) => listIn(dir, "engagements.json").find((r) => r && Number(r.id) === id) || null;

// ── the loopback Odoo mock (:6100): project.project is a table; every call logged; every write REFUSED ─────
const PROJECTS = [{ id: PROJ.ARCH, active: false }, { id: PROJ.PRESENT, active: true }];
const READ_METHODS = new Set(["read", "search_read", "search", "search_count", "fields_get", "name_get", "name_search", "read_group", "check_access_rights"]);
const mock = { rpc: 0, calls: [] };
const idsOf = (args) => (Array.isArray(args?.[0]) ? args[0] : [args?.[0]]).map(Number);
const mockServer = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => (raw += d));
  req.on("end", () => {
    mock.rpc += 1;
    const entry = { rpc: mock.rpc, path: String(req.url || ""), service: null, method: null, model: null, call: null, args: null, kwargs: null, write: false };
    let payload = { result: true }; let id = 1;
    try {
      const body = JSON.parse(raw || "{}"); id = body.id ?? 1;
      const params = body.params || {};
      entry.service = params.service ?? null; entry.method = params.method ?? null;
      if (entry.path.includes("/web/session/authenticate")) payload = { result: { uid: 2, username: "mock" } };
      else if (params.service === "common") payload = { result: params.method === "version" ? { server_version: "17.0" } : 2 };
      else if (params.service === "object" && params.method === "execute_kw") {
        const [, , , model, method, args = [], kwargs = {}] = params.args || [];
        Object.assign(entry, { model: model ?? null, call: method ?? null, args: JSON.parse(JSON.stringify(args)), kwargs: JSON.parse(JSON.stringify(kwargs)), write: !READ_METHODS.has(method) });
        if (entry.write) payload = { error: { code: 200, message: "Odoo Server Error", data: { name: "harness.mock", message: "The harness mock refuses every write." } } };
        else if (method === "fields_get") payload = { result: {} };
        else if (method === "search_count") payload = { result: 0 };
        else if (model === "project.project" && method === "read") {
          const ids = idsOf(args); const fields = Array.isArray(kwargs?.fields) ? kwargs.fields : ["id", "active"];
          payload = { result: PROJECTS.filter((p) => ids.includes(p.id)).map((p) => Object.fromEntries(fields.map((f) => [f, p[f] ?? false]))) };
        } else payload = { result: [] };
      }
    } catch { entry.unparsed = true; }
    mock.calls.push(entry);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id, ...payload }));
  });
});
const callsAfter = (rpc) => mock.calls.filter((x) => x.rpc > rpc);
const writesAfter = (rpc) => callsAfter(rpc).filter((x) => x.write);
const projectReadsAfter = (rpc) => callsAfter(rpc).filter((x) => x.model === "project.project" && x.call === "read")
  .map((x) => `${J(x.args)} fields=${J(x.kwargs?.fields ?? null)} active_test=${J(x.kwargs?.context?.active_test ?? null)}`);
const tally = (calls) => { const m = new Map(); for (const c of calls) { const k = c.model ? `${c.model}.${c.call}` : `${c.service}.${c.method}`; m.set(k, (m.get(k) || 0) + 1); } return [...m].map(([k, n]) => `${k} x${n}`).join(", ") || "none"; };

// ── HTTP, ports, servers ────────────────────────────────────────────────────────────────────────────────
function httpReq(port, method, url, { cookie, body, headers: extra = {}, timeoutMs = 30000 } = {}) {
  return new Promise((resolve) => {
    const headers = { "X-Forwarded-Proto": "https", ...extra };
    if (cookie) headers.Cookie = cookie;
    let text = body;
    if (body !== undefined && typeof body !== "string") text = JSON.stringify(body);
    if (text !== undefined) { headers["Content-Type"] = headers["Content-Type"] || "application/json"; headers["Content-Length"] = Buffer.byteLength(text); }
    const req = http.request({ host: "127.0.0.1", port, method, path: url, headers, agent: false }, (res) => {
      const chunks = []; res.on("data", (c) => chunks.push(c));
      res.on("end", () => { const t = Buffer.concat(chunks).toString("utf8"); let json = null; try { json = JSON.parse(t); } catch {} resolve({ status: res.statusCode, headers: res.headers, text: t, json }); });
      res.on("error", (e) => resolve({ status: 0, headers: {}, text: String(e?.message || e), json: null }));
    });
    req.on("error", (e) => resolve({ status: 0, headers: {}, text: String(e?.message || e), json: null }));
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`timeout ${method} ${url}`)));
    if (text !== undefined) req.write(text);
    req.end();
  });
}
const tryBind = (port, host) => new Promise((resolve) => {
  const s = net.createServer();
  s.once("error", (e) => resolve(["EADDRINUSE", "EACCES"].includes(e?.code) ? "taken" : "n/a"));
  s.listen({ port, host }, () => s.close(() => resolve("free")));
});
async function portFree(port) { for (const host of ["127.0.0.1", "0.0.0.0", "::"]) if ((await tryBind(port, host)) === "taken") return false; return true; }
function baseEnv() {
  const e = {};
  for (const k of ["PATH", "SystemRoot", "windir", "PATHEXT", "ComSpec"]) if (process.env[k] !== undefined) e[k] = process.env[k];
  const tmp = path.join(SCRATCH, "tmp"); const home = path.join(SCRATCH, "home");
  fs.mkdirSync(tmp, { recursive: true }); fs.mkdirSync(home, { recursive: true });
  return { ...e, TEMP: tmp, TMP: tmp, TMPDIR: tmp, HOME: home, USERPROFILE: home };
}
// The company-pair variables and the one allowlisted database, spelled in pieces (no firm name is a word here).
const PAIR_ENV = Object.fromEntries([[["KOZ", "MAN"], "1"], [["BENC", "HMARK"], "2"]].map(([parts, id]) => [`UID1723_${parts.join("")}_COMPANY_ID`, id]));
const ALLOWLISTED_DB = ["koz", "man", "db"].join("");
function serverEnv(port, dataDir, sessionDir) {
  return { ...baseEnv(), NODE_ENV: "production", TZ: "Etc/UTC",
    DOTENV_CONFIG_PATH: path.join(SCRATCH, "no-such-dotenv", ".env"),
    DATA_DIR: dataDir, SESSION_DIR: sessionDir, PORT: String(port), API_PORT: String(port), SESSION_SECRET,
    ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${PORTS.MOCK}/crm-clean-start`), ODOO_DB: ALLOWLISTED_DB, ODOO_USERNAME: "mock", ODOO_API_KEY: "mock", ODOO_PASSWORD: "mock",
    ...PAIR_ENV, CRM_ROLLOUT: "all", CRM_HANDOVER_ODOO_WRITES: "on", AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
    NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost",
    APP_BASE_URL: `http://127.0.0.1:${port}`, AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111",
    AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222", AZURE_CLIENT_SECRET: "harness-dummy", AZURE_REDIRECT_URI: `http://127.0.0.1:${port}/auth/callback` };
}
const children = [];
const BOUND_RE = /^\[loopback\] listen bound to (\S+):(\d+) \(asked: (.+)\)$/;
async function boot(label, port, dataDir) {
  if (!(await portFree(port))) throw new CouldNotRun(`${label}: port ${port} is taken (127.0.0.1 or every interface); this file uses ${Object.values(PORTS).join(", ")} only`);
  const sessionDir = path.join(SCRATCH, `sessions-${label}`); fs.mkdirSync(sessionDir, { recursive: true });
  const proc = spawn(process.execPath, ["--import", pathToFileURL(PRELOAD).href, "server/index.js"], { cwd: APP, env: serverEnv(port, dataDir, sessionDir), stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  children.push(proc);
  const h = { label, port, proc, dataDir, lines: [], binds: [], badBind: false, buf: { out: "", err: "" }, exited: false, code: null, listening: false };
  const feed = (stream) => (d) => {
    h.buf[stream] += d; let i;
    while ((i = h.buf[stream].indexOf("\n")) >= 0) {
      const text = h.buf[stream].slice(0, i).replace(/\r$/, ""); h.buf[stream] = h.buf[stream].slice(i + 1);
      h.lines.push(text);
      const b = BOUND_RE.exec(text);
      if (b) { h.binds.push({ address: b[1], port: Number(b[2]), asked: b[3] }); if (b[1] !== "127.0.0.1") { h.badBind = true; try { proc.kill(); } catch {} } }
      if (text.includes("API running on http")) h.listening = true;
    }
  };
  proc.stdout.setEncoding("utf8"); proc.stderr.setEncoding("utf8");
  proc.stdout.on("data", feed("out")); proc.stderr.on("data", feed("err"));
  proc.on("exit", (code) => { h.exited = true; h.code = code; });
  for (let t = 0; t < 60000 && !h.listening && !h.exited && !h.badBind; t += 50) await sleep(50);
  const tail = () => h.lines.slice(-20).map((l) => `    ${l.slice(0, 200)}`).join("\n");
  const bindWord = h.binds.map((b) => `${b.address}:${b.port} (asked: ${b.asked})`).join("; ") || "no [loopback] line";
  const bindOk = !h.badBind && h.binds.length === 1 && h.binds[0].address === "127.0.0.1" && h.binds[0].port === port;
  grade(bindOk, `${label}: the server's one listen is bound to 127.0.0.1:${port} (its [loopback] line), graded before any request`, bindWord);
  if (!bindOk || !h.listening || h.exited) { try { proc.kill(); } catch {} throw new CouldNotRun(`${label}: the server did not come up bound to 127.0.0.1:${port} (${bindWord})${h.exited ? ` exit ${h.code}` : ""}\n${tail()}`); }
  const anon = await httpReq(port, "GET", "/integrations/odoo/me");
  const si = await httpReq(port, "POST", "/integrations/odoo/signin", { body: { email: emailOf(1), password: PW } });
  const cookie = ([].concat(si.headers?.["set-cookie"] || [])[0] || "").split(";")[0] || null;
  const me = cookie ? await httpReq(port, "GET", "/integrations/odoo/me", { cookie }) : null;
  const who = me?.status === 200 ? me.json?.account?.id : null;
  grade(anon.status === 401 && who === 1 && me?.json?.account?.roleKey === "admin",
    `${label}: the server is this run's (anonymous /me 401; this run's random password signs #1 in, roleKey admin; secure cookie over X-Forwarded-Proto https)`,
    `anonymous ${anon.status}; sign-in ${si.status}${cookie ? "" : " (no cookie)"}; /me ${me?.status} id ${who}`);
  if (who !== 1) { try { proc.kill(); } catch {} throw new CouldNotRun(`${label}: the Administrator could not sign in\n${tail()}`); }
  for (let t = 0; t < 3000 && !h.lines.some((l) => l.includes("[crm] store=")); t += 100) await sleep(100);
  const store = h.lines.find((l) => l.includes("[crm] store="));
  grade(Boolean(store) && store.includes("[crm] store=ready"), `${label}: the CRM store loads (${store ? store.slice(store.indexOf("[crm]")).trim() : "no [crm] store line"})`);
  h.cookie = cookie;
  return h;
}
async function stopServer(h) {
  if (!h || h.exited) return;
  h.proc.kill();
  for (let i = 0; i < 80 && !h.exited; i += 1) await sleep(125);
  if (!h.exited) throw new CouldNotRun(`the server of ${h.label} did not exit`);
}

// ── the tool, the vm, the fetch shims ───────────────────────────────────────────────────────────────────
function tool(args) {
  const r = spawnSync(process.execPath, [TOOL, ...args], { cwd: APP, encoding: "utf8", env: baseEnv(), timeout: 120000, windowsHide: true });
  return { status: r.status, stdout: r.stdout || "", stderr: r.stderr || "" };
}
async function runScript(text, fetchImpl) {
  const logs = [];
  const say = (...a) => logs.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "));
  const ctx = vm.createContext({ __crmFetch: fetchImpl, console: { log: say, error: say, warn: say, info: say }, crypto: globalThis.crypto, TextEncoder });
  let result = null; let error = null;
  try { result = await vm.runInContext(text, ctx, { filename: "crm-clean-start-console.js" }); } catch (e) { error = String(e?.stack || e); }
  return { logs, result: result === undefined ? null : JSON.parse(JSON.stringify(result)), error };
}
const snapStores = (dir) => ({ notes: listIn(dir, "notifications.json"), audit: listIn(dir, "audit-log.json") });
// The server as a browser would see it: the base URL, the session cookie and X-Forwarded-Proto added; every request
// recorded, with, for a write, what notifications.json and audit-log.json gained while it ran.
function serverFetch(h, recorder) {
  return async (url, init = {}) => {
    const method = String(init.method || "GET").toUpperCase();
    const snap = method === "GET" ? null : snapStores(h.dataDir);
    const r = await httpReq(h.port, method, url, { cookie: h.cookie, body: init.body, headers: { ...(init.headers || {}) } });
    const entry = { method, url, body: init.body === undefined ? null : init.body, credentials: init.credentials ?? null, status: r.status, code: r.json?.code ?? null };
    if (snap) {
      const after = snapStores(h.dataDir);
      const oldNotes = new Set(snap.notes.map((n) => n?.id));
      const oldAudit = new Set(snap.audit.map((a) => a?.id));
      entry.notifications = after.notes.filter((n) => !oldNotes.has(n?.id)).map((n) => ({ type: n.type, audience: n.audience, targetAccountId: n.targetAccountId ?? null, closingManagerAccountId: n.closingManagerAccountId ?? null }));
      entry.audit = after.audit.filter((a) => !oldAudit.has(a?.id)).map((a) => a.message);
    }
    recorder.push(entry);
    return { status: r.status, ok: r.status >= 200 && r.status < 300, text: async () => r.text };
  };
}
// A stand-in fetch (no server): /me answers as given; a GET that `get` answers (non-null) gets that; every other
// request answers `answer`; an answer { throw: true } is no answer at all (the fetch rejects). Every request recorded.
function fakeFetch({ me = { status: 200, json: { source: "server", account: { id: 1, roleKey: "admin" } } }, get = () => null, answer = () => ({ status: 500, json: { code: "HARNESS_STAND_IN", error: "stand-in" } }) } = {}) {
  const requests = [];
  const f = async (url, init = {}) => {
    const method = String(init.method || "GET").toUpperCase();
    requests.push({ method, url, body: init.body ?? null });
    const a = url === "/integrations/odoo/me" ? me : (method === "GET" && get(url)) || answer(method, url, init.body);
    if (a.throw) throw new Error("stand-in: no answer");
    return { status: a.status, ok: a.status >= 200 && a.status < 300, text: async () => JSON.stringify(a.json ?? null) };
  };
  return { f, requests };
}
// The tool reads every deal: lost, signed and an archived client's (the default list leaves an archived client's out).
const OPPS_URL = (companyId) => `/integrations/crm/opportunities?companyId=${companyId}&includeLost=1&includeSigned=1&includeArchived=1`;
const logLine = (logs, prefix) => logs.find((l) => l.startsWith(prefix)) || null;
const undoListFrom = (logs) => { const i = logs.findIndex((l) => l.startsWith("UNDO LIST")); try { return i >= 0 ? JSON.parse(logs[i + 1]) : null; } catch { return null; } };

// ── the expected plan, written down (never computed by the tool's code) ─────────────────────────────────
const EXPECTED = [
  ["engagements", "complete", "engagement", E.ENG3, 1], ["engagements", "lost", "opportunity", O.PROV, 1],
  ["engagements", "complete", "engagement", E.OTC, 1], ["engagements", "lapse", "engagement", E.RECC, 1],
  ["engagements", "lapse", "engagement", E.NEXT, 1], ["engagements", "lapse", "engagement", E.B_REC, 2],
  ...[O.NEW, O.ASSESS, O.PROP, O.WON_UNSIGNED, O.REOPENED, O.B_ASSESS, O.DUP].sort((a, b) => a - b).map((id) => ["deals", "lost", "opportunity", id, id === O.B_ASSESS ? 2 : 1]),
  ["retire", "retire", "deliveryRow", ROW.ARCH, 1], ["retire", "retire", "deliveryRow", ROW.PRESENT, 1],
  ...[C.ENG3, C.PLAIN, C.ARCH, C.EXCL, C.DUBAI, C.OTC, C.RECC, C.DONE, C.REN, C.CANC, C.B_A, C.B_LAPSED].map((id) => ["clients", "archive", "client", id, id >= C.B_A ? 2 : 1]),
];
function expectedSteps(records) {
  const v = (id) => records.find((r) => r.id === id)?.version ?? null;
  return EXPECTED.map(([phase, action, kind, id, companyId], i) => {
    const s = { n: i + 1, phase, action, kind, id, companyId, expectVersion: action === "retire" ? null : v(id) };
    if (action === "complete") return { ...s, method: "POST", path: `/integrations/crm/engagements/${id}/complete`, body: { version: v(id) } };
    if (action === "lapse") return { ...s, method: "POST", path: `/integrations/crm/engagements/${id}/lapse`, body: { version: v(id), reasonKey: "other", note: NOTE } };
    if (action === "lost") return { ...s, cancelsEngagementId: phase === "engagements" ? E.PROV : null, method: "POST", path: `/integrations/crm/opportunities/${id}/lost`, body: { version: v(id), reasonKey: "other", note: NOTE } };
    if (action === "retire") return { ...s, method: "POST", path: `/integrations/crm/delivery-rows/${id}/retire`, body: { reason: RETIRE_REASON } };
    return { ...s, method: "PATCH", path: `/integrations/crm/clients/${id}`, body: { version: v(id), archived: true, excludeFromFigures: true } };
  });
}
const EXPECTED_NOT_UNDOABLE = [{ kind: "engagement", id: E.ENG3, action: "complete" }, { kind: "engagement", id: E.PROV, action: "cancel" },
  { kind: "engagement", id: E.OTC, action: "complete" }, { kind: "engagement", id: E.RECC, action: "lapse" }, { kind: "engagement", id: E.NEXT, action: "lapse" },
  { kind: "engagement", id: E.B_REC, action: "lapse" }, { kind: "deliveryRow", id: ROW.ARCH, action: "retire" }, { kind: "deliveryRow", id: ROW.PRESENT, action: "retire" }];
// The deals the route-level undo leaves lost: 8 (client 7 archived before the run) and 39 (5 is the same client and
// service, and is reopened first).
const EXPECTED_UNDO_WILL_NOT_REOPEN = [{ kind: "opportunity", id: O.PROP, code: "CLIENT_ARCHIVED", clientId: C.ARCH },
  { kind: "opportunity", id: O.DUP, code: "OPEN_OPPORTUNITY_EXISTS", openOpportunityId: O.NEW }];
// The audit messages each step writes (the code's own texts, read from server/index.js, crm-engagements.mjs, crm-handover.mjs).
function auditFor(s) {
  if (s.action === "complete") return [`completed CRM engagement #${s.id}`];
  if (s.action === "lapse") return [`recorded CRM engagement #${s.id} as lapsed`];
  if (s.action === "lost") return [s.phase === "engagements" ? `marked CRM opportunity #${s.id} lost and cancelled its unsigned engagement #${E.PROV}` : `marked CRM opportunity #${s.id} lost`];
  if (s.action === "retire") return s.id === ROW.PRESENT ? [] : [`retired CRM delivery row #${s.id} (Odoo project ${PROJ.ARCH} archived)`, `recorded the delivery check RETIRED on CRM engagement #${E.OTC} (delivery row #${s.id})`];
  return [`updated CRM client #${s.id}`];
}

// ── run ─────────────────────────────────────────────────────────────────────────────────────────────────
let exitCode = 0; let B = null; let EH = null; let GH = null; let HH = null; let mockUp = false;
const cleanup = async () => {
  for (const p of children) { try { if (p.exitCode === null && p.signalCode === null) p.kill(); } catch {} }
  try { if (mockUp) await new Promise((r) => mockServer.close(() => r())); } catch {}
  mockUp = false;
};
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, async () => { await cleanup(); try { fs.rmSync(SCRATCH, { recursive: true, force: true }); } catch {} process.exit(2); });
try {
  if (fs.existsSync(path.join(APP, ".env"))) throw new CouldNotRun(`a .env file exists in the app root (${APP}); the server would load it`);
  for (const f of [TOOL, PRELOAD, path.join(APP, "server", "index.js")]) if (!fs.existsSync(f)) throw new CouldNotRun(`missing ${path.basename(f)}`);
  console.log(`tool under test: sha256 ${sha256(fs.readFileSync(TOOL, "utf8")).slice(0, 16)}${process.env.CRM_CLEAN_START_TOOL ? " (CRM_CLEAN_START_TOOL)" : " (the tree's)"}`);
  const core = await import(pathToFileURL(path.join(APP, "server", "crm-core.mjs")).href);
  // The app's own password hashing. A tree from before 1811 holds hashPassword in server/index.js (a module that cannot
  // be imported without starting the server), taken whole; a later tree hashes only through server/account-password.mjs's
  // setAccountPassword() (the one setter, behind the password rule), imported as it ships. A wrong scheme cannot sign
  // in, which boot() grades.
  const indexText = fs.readFileSync(path.join(APP, "server", "index.js"), "utf8");
  const hpSource = /^function hashPassword\(password\) \{\r?\n[\s\S]*?\r?\n\}\r?$/m.exec(indexText)?.[0];
  const setterPath = path.join(APP, "server", "account-password.mjs");
  if (!hpSource && !fs.existsSync(setterPath)) throw new CouldNotRun("the tree holds neither hashPassword in server/index.js nor server/account-password.mjs");
  const hashPassword = hpSource ? new Function("crypto", `${hpSource}\nreturn hashPassword;`)(crypto) : await (async () => {
    const { setAccountPassword } = await import(pathToFileURL(setterPath).href);
    return (password) => {
      const holder = {};
      const refused = setAccountPassword(holder, password, password);
      if (refused) throw new CouldNotRun(`the app's password rule refused the fixture's password: ${refused}`);
      return holder.passwordHash;
    };
  })();
  const RECORDS = buildRecords(core.normalizeClientName);
  const ROWS = buildRows();
  const PRISTINE = path.join(SCRATCH, "pristine");
  writeStore(PRISTINE, RECORDS, ROWS, hashPassword);
  const validFixture = core.validateCrmRecords(RECORDS, HIGH);
  check("0 the synthetic store is accepted by the tree's validateCrmRecords (with its highWater)", { ok: true }, validFixture);
  if (EMIT_DIR) {
    if (failed) throw new CouldNotRun("the synthetic store is not accepted by the tree's validateCrmRecords; nothing emitted");
    copyDir(PRISTINE, EMIT_DIR);
    const files = fs.readdirSync(EMIT_DIR);
    const same = files.length === fs.readdirSync(PRISTINE).length
      && files.every((f) => fs.readFileSync(path.join(EMIT_DIR, f)).equals(fs.readFileSync(path.join(PRISTINE, f))));
    if (!same) throw new CouldNotRun("the emitted folder is not a byte copy of the synthetic store set");
    // Stand-in mail settings (the live stores hold real ones), so the rehearsal's SMTP scrub has something to blank:
    // an example.test host and user (never resolvable) and a random password nobody keeps. Not in the scenarios' set.
    fs.writeFileSync(path.join(EMIT_DIR, "email-config.json"), JSON.stringify({ host: "smtp.crm-clean-start.example.test", port: 587, secure: false,
      user: "mailer@crm-clean-start.example.test", pass: `stand-in-${crypto.randomBytes(12).toString("hex")}`, fromName: "Synthetic firm", fromEmail: "mailer@crm-clean-start.example.test" }, null, 2));
    console.log(`emitted the synthetic store set: ${files.length} file(s) (${files.sort().join(", ")}), plus email-config.json with stand-in SMTP settings (example.test); no scenario was run`);
    throw new Emitted();
  }
  const TREE_SHA = (() => { try { return spawnSync("git", ["-C", APP, "rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim(); } catch { return null; } })();

  // ══ A: the plan on the synthetic copy ═══════════════════════════════════════════════════════════════
  console.log("== A the plan on the synthetic copy");
  const PLAN = path.join(SCRATCH, "plan.json"); const PLAN2 = path.join(SCRATCH, "plan-2.json");
  const a1 = tool(["plan", "--data-dir", PRISTINE, "--tree", APP, "--out", PLAN]);
  const a2 = tool(["plan", "--data-dir", PRISTINE, "--tree", APP, "--out", PLAN2]);
  check("A plan exits 0, twice", [0, 0], [a1.status, a2.status]);
  const plan = readJson(PLAN) || {}; const plan2 = readJson(PLAN2) || {};
  const EXP_STEPS = expectedSteps(RECORDS);
  check("A the header: tool, format 2, tree (the repo's HEAD), dataDir (the copy's folder name only, never a path)", { tool: "crm-clean-start", format: 2, tree: TREE_SHA, dataDir: path.basename(PRISTINE) },
    { tool: plan.tool, format: plan.format, tree: plan.tree, dataDir: plan.dataDir });
  check("A the plan's top-level keys, in order", ["tool", "format", "tree", "dataDir", "computedAt", "counts", "steps", "stops", "notUndoableByRoute", "undoWillNotReopen", "planSha256"], Object.keys(plan));
  check("A the counts", {
    clients: { total: 13, toArchive: 12, alreadyDone: 1 },
    opportunities: { total: 16, toLose: 7, lostAlready: 1, signed: 7, handledByEngagementStep: 1 },
    engagements: { total: 10, toComplete: 2, toLapse: 3, toCancelViaLost: 1, alreadyEnded: 4, stop: 0 },
    crmDeliveryRows: { total: 3, retired: 1, toRetire: 2 } }, plan.counts);
  check(`A the steps, exactly (${EXP_STEPS.length}: engagements by the engagement ended, engagement 3's Complete first; deals, retire, clients by id)`, EXP_STEPS, plan.steps);
  check("A no stop", [], plan.stops);
  check("A not undoable by route: the Completes, the Lost-cancel of the provisional engagement, the Lapses, the retires", EXPECTED_NOT_UNDOABLE, plan.notUndoableByRoute);
  check("A the undo will not reopen: 8 (CLIENT_ARCHIVED, client 7 archived before the run) and 39 (OPEN_OPPORTUNITY_EXISTS, 5 reopened first)", EXPECTED_UNDO_WILL_NOT_REOPEN, plan.undoWillNotReopen);
  const EXP_SHA = sha256(JSON.stringify({ steps: EXP_STEPS, stops: [] }));
  check("A planSha256 is sha256(JSON.stringify({steps, stops})) and the same on a second run", [EXP_SHA, EXP_SHA], [plan.planSha256, plan2.planSha256]);
  const summary = a1.stdout.trim();
  const planText = fs.existsSync(PLAN) ? fs.readFileSync(PLAN, "utf8") : "";
  const home = os.homedir(); const homeBase = path.basename(home);
  const leaks = (text) => [/Synthetic|@|example\.test/i.test(text) ? "a name or email" : null, text.includes(SCRATCH) || text.includes(path.resolve(PRISTINE)) ? "the copy's path" : null,
    text.includes(home) || (homeBase.length >= 3 && text.includes(homeBase)) ? "the user folder" : null, /[A-Za-z]:\\|\/(?:home|Users|tmp)\//.test(text) ? "a path" : null].filter(Boolean);
  check("A neither the human summary nor plan.json holds a name, an email or a path (the user folder included)", { summary: [], planJson: [], planJsonRead: true },
    { summary: leaks(summary), planJson: leaks(planText), planJsonRead: planText.length > 0 });
  grade(summary.includes("the undo will not reopen (these deals stay lost after the route-level undo; backup restore only): opportunity #8 (CLIENT_ARCHIVED: client #7")
    && summary.includes("opportunity #39 (OPEN_OPPORTUNITY_EXISTS: opportunity #5,"),
    "A the summary names the deals the undo will not reopen (8, 39), so the approval covers them");
  grade(/"Finished, no follow-up yet".*: #3, #18 \(by this run's Complete\); #24 \(already\)/.test(summary),
    "A the summary says which completed one-time engagements will show \"Finished, no follow-up yet\" (3 and 18 by the run; 24 already)");
  grade(/^planSha256 [0-9a-f]{64} \(the SHA-256 of the steps and the stops\)$/m.test(summary) && summary.includes(plan.planSha256), "A the summary ends with the planSha256 and says what it covers");
  console.log("-- A: the plan's human summary --");
  console.log(summary.split("\n").map((l) => `   | ${l}`).join("\n"));
  const BAD = path.join(SCRATCH, "bad"); copyDir(PRISTINE, BAD);
  fs.writeFileSync(path.join(BAD, "crm-records.json"), JSON.stringify(RECORDS.map((r) => (r.id === O.NEW ? { ...r, stage: "nowhere" } : r))));
  const aBad = tool(["plan", "--data-dir", BAD, "--tree", APP, "--out", path.join(SCRATCH, "bad-plan.json")]);
  check("A an invalid store (opportunity 5 with an unknown stage) is refused: exit 2, no plan written, the loader's reason named",
    { status: 2, written: false, reason: true }, { status: aBad.status, written: fs.existsSync(path.join(SCRATCH, "bad-plan.json")), reason: /validateCrmRecords refuses.*opportunity 5/.test(aBad.stderr) });
  // The tool's own refusals: nothing written in each.
  const R1 = path.join(SCRATCH, "r1.js"); const r1 = tool(["console", "--plan", PLAN, "--phases", "deals", "--out", R1]);
  check("A console without --approved-sha: exit 2, nothing written", { status: 2, written: false, why: true },
    { status: r1.status, written: fs.existsSync(R1), why: r1.stderr.includes("--approved-sha is required") });
  const R2 = path.join(SCRATCH, "r2.js"); const r2 = tool(["console", "--plan", PLAN, "--approved-sha", sha256("another plan"), "--phases", "deals", "--out", R2]);
  check("A console with an --approved-sha that is not the plan's (a wrong plan file, or a replan not yet approved): exit 2, nothing written", { status: 2, written: false, why: true },
    { status: r2.status, written: fs.existsSync(R2), why: /planSha256 [0-9a-f]{64} is not the approved/.test(r2.stderr) });
  const R3 = path.join(SCRATCH, "r3-existing.js"); fs.writeFileSync(R3, "earlier file\n");
  const r3 = tool(["console", "--plan", PLAN, "--approved-sha", plan.planSha256, "--phases", "deals", "--out", R3]);
  const R3U = path.join(SCRATCH, "r3-undo.json"); fs.writeFileSync(R3U, "[]");
  const r3u = tool(["undo", "--undo", R3U, "--out", R3]);
  check("A an --out that exists is refused (console and undo): exit 2, the earlier file unchanged", { status: [2, 2], content: "earlier file\n" },
    { status: [r3.status, r3u.status], content: fs.readFileSync(R3, "utf8") });
  const R4 = path.join(PRISTINE, "plan-inside.json"); const r4 = tool(["plan", "--data-dir", PRISTINE, "--tree", APP, "--out", R4]);
  check("A plan with --out inside --data-dir: exit 2, nothing written", { status: 2, written: false, why: true },
    { status: r4.status, written: fs.existsSync(R4), why: r4.stderr.includes("lies inside --data-dir") });

  // ══ D: STOP, and the script's own refusals (a stand-in fetch; no server) ═══════════════════════════════
  console.log("== D stops and refusals");
  const DSTOP = path.join(SCRATCH, "d-stop"); copyDir(PRISTINE, DSTOP);
  const dRecords = JSON.parse(JSON.stringify(RECORDS));
  const dRec = (id) => dRecords.find((r) => r.id === id);
  dRec(E.ENG3).handover = { ...dRec(E.ENG3).handover, state: "in_progress", projectManagerAccountId: 8, assignedByAccountId: 1, assignedAt: iso(1),
    intent: { attemptId: "harness-attempt", step: "creating_project", at: iso(1) },
    attempts: [{ attemptId: "harness-attempt", bootId: "harness-old-boot", at: iso(1), byAccountId: 1, projectManagerAccountId: 8, confirmNear: false, step: "creating_project", result: null, code: null, endedAt: null }] };
  dRec(E.PROV).handover = { ...dRec(E.PROV).handover, state: "created", deliveryEngagementId: 93, odooProjectId: 9993 };
  dRec(E.RECC).handover = { ...dRec(E.RECC).handover, state: "failed" };
  fs.writeFileSync(path.join(DSTOP, "crm-records.json"), JSON.stringify(dRecords));
  check("D the stop copy is accepted by validateCrmRecords", { ok: true }, core.validateCrmRecords(dRecords, HIGH));
  const PLAN_D = path.join(SCRATCH, "plan-d.json");
  const d1 = tool(["plan", "--data-dir", DSTOP, "--tree", APP, "--out", PLAN_D]);
  const planD = readJson(PLAN_D) || {};
  check("D plan exits 0 and lists three stops: in_progress (HANDOVER_IN_PROGRESS), provisional delivered (HANDOVER_PROJECT), delivered not done (HANDOVER_UNFINISHED)",
    [0, "engagement #3 HANDOVER_IN_PROGRESS", "engagement #15 HANDOVER_PROJECT", "engagement #21 HANDOVER_UNFINISHED"],
    [d1.status, ...(planD.stops || []).map((s) => `${s.kind} #${s.id} ${(/HANDOVER_[A-Z_]+/.exec(s.reason) || ["?"])[0]}`)]);
  check("D ...the stopped engagements get no step, opportunity 14 is not marked lost anywhere, and the counts say so",
    { eng: [`complete ${E.OTC}`, `lapse ${E.NEXT}`, `lapse ${E.B_REC}`], lost14: false, stop: 3, handled: 0, toLose: 7 },
    { eng: (planD.steps || []).filter((s) => s.phase === "engagements").map((s) => `${s.action} ${s.id}`),
      lost14: (planD.steps || []).some((s) => s.kind === "opportunity" && s.id === O.PROV), stop: planD.counts?.engagements?.stop,
      handled: planD.counts?.opportunities?.handledByEngagementStep, toLose: planD.counts?.opportunities?.toLose });
  // The console mode as the operator runs it: --approved-sha is the planSha256 the operator approved (here, the plan's).
  const emit = (planFile, phases, name) => { const out = path.join(SCRATCH, name); const r = tool(["console", "--plan", planFile, "--approved-sha", String(readJson(planFile)?.planSha256), "--phases", phases, "--out", out]); return { status: r.status, text: r.status === 0 ? fs.readFileSync(out, "utf8") : "", stderr: r.stderr, stdout: r.stdout }; };
  // The app's reads, as a stand-in answers them from a plan: every deal a Lost step names, open at its planned version
  // with its planned engagement (override changes a deal); every client of the store as the Clients list shows it.
  const standInGet = (planObj, override = {}) => (url) => {
    const m = /^\/integrations\/crm\/(opportunities|clients)\?companyId=(\d+)&/.exec(url);
    if (!m) return null;
    const companyId = Number(m[2]);
    if (m[1] === "clients") return { status: 200, json: { clients: RECORDS.filter((r) => r.kind === "client" && r.companyId === companyId).map((c) => ({ id: c.id, archived: c.archived, excludeFromFigures: c.excludeFromFigures === true, version: c.version })) } };
    return { status: 200, json: { opportunities: (planObj.steps || []).filter((s) => s.action === "lost" && s.companyId === companyId)
      .map((s) => ({ id: s.id, companyId, lost: null, version: s.expectVersion, engagement: s.cancelsEngagementId ? { id: s.cancelsEngagementId, state: "provisional" } : null, ...(override[s.id] || {}) })) } };
  };
  const tamperPlanJson = (text, fn) => text.replace(/^ {2}P\.planJson = (".*");$/m, (_, lit) => `  P.planJson = ${JSON.stringify(JSON.stringify(fn(JSON.parse(JSON.parse(lit)))))};`);
  const dEng = emit(PLAN_D, "engagements", "d-engagements.js");
  const df1 = fakeFetch();
  const dr1 = await runScript(dEng.text, df1.f);
  check("D the engagements script of the stop plan REFUSES: its only request is GET /me; nothing sent; it returns an empty list",
    { refused: true, requests: ["GET /integrations/odoo/me"], result: [] },
    { refused: Boolean(logLine(dr1.logs, "REFUSED: the plan has 3 stop(s)")), requests: df1.requests.map((r) => `${r.method} ${r.url}`), result: dr1.result });
  const tamperedStops = tamperPlanJson(dEng.text, (v) => ({ ...v, stops: [] }));
  const df1b = fakeFetch();
  const dr1b = await runScript(tamperedStops, df1b.f);
  check("D the same script with its embedded stops emptied is refused before any request (planSha256 covers the stops)",
    { edited: true, refused: true, requests: 0 },
    { edited: tamperedStops !== dEng.text, refused: Boolean(logLine(dr1b.logs, "REFUSED: the embedded steps and stops are not the ones planSha256 names")), requests: df1b.requests.length });
  const dDeals = emit(PLAN_D, "deals", "d-deals.js");
  const dfirst = (planD.steps || []).find((s) => s.phase === "deals");
  const df2 = fakeFetch({ get: standInGet(planD) });
  const dr2 = await runScript(dDeals.text, df2.f);
  check("D the deals script of the same plan is NOT refused: after /me it reads both companies' deals, reads company 1's again, then sends the plan's first deal step; a 500 stops it there, POSSIBLY APPLIED",
    { refused: false, requests: ["GET /integrations/odoo/me", `GET ${OPPS_URL(1)}`, `GET ${OPPS_URL(2)}`, `GET ${OPPS_URL(1)}`, `POST ${dfirst?.path}`],
      stopped: `STOPPED at step ${dfirst?.n} (deals lost opportunity #${dfirst?.id}): HTTP 500 HARNESS_STAND_IN`, possibly: true, undo: [`lost ${dfirst?.id} uncertain`],
      result: `RESULT: stopped at step ${dfirst?.n} (HTTP 500 HARNESS_STAND_IN), POSSIBLY APPLIED` },
    { refused: dr2.logs.some((l) => l.startsWith("REFUSED")), requests: df2.requests.map((r) => `${r.method} ${r.url}`), stopped: (logLine(dr2.logs, "STOPPED") || "").split(": stand-in")[0],
      possibly: Boolean(logLine(dr2.logs, `POSSIBLY APPLIED step ${dfirst?.n} `)), undo: (dr2.result || []).map((u) => `${u.action} ${u.id}${u.uncertain ? " uncertain" : ""}`),
      result: (logLine(dr2.logs, "RESULT:") || "").split(";")[0] });
  const bEng = emit(PLAN, "engagements", "b-engagements-probe.js");
  const df3 = fakeFetch({ me: { status: 200, json: { source: "server", account: { id: 4, roleKey: "operations" } } } });
  const dr3 = await runScript(bEng.text, df3.f);
  const df4 = fakeFetch({ me: { status: 401, json: { error: "Not authenticated." } } });
  const dr4 = await runScript(bEng.text, df4.f);
  check("D another account (#4) and no session (401) are refused after /me alone",
    [true, ["GET /integrations/odoo/me"], true, ["GET /integrations/odoo/me"]],
    [Boolean(logLine(dr3.logs, "REFUSED: signed in as account #4")), df3.requests.map((r) => `${r.method} ${r.url}`),
      Boolean(logLine(dr4.logs, "REFUSED: GET /integrations/odoo/me answered 401")), df4.requests.map((r) => `${r.method} ${r.url}`)]);
  const tampered = bEng.text.replace(`engagements/${E.ENG3}/complete`, `engagements/${E.PLAIN}/complete`);
  const df5 = fakeFetch();
  const dr5 = await runScript(tampered, df5.f);
  check("D a script whose embedded steps were edited is refused before any request (SHA-256 mismatch)",
    { edited: true, refused: true, requests: 0 }, { edited: tampered !== bEng.text, refused: Boolean(logLine(dr5.logs, "REFUSED: the embedded steps and stops are not the ones planSha256 names")), requests: df5.requests.length });
  grade(bEng.text.split("\n")[0].startsWith(`// crm-clean-start console script: planSha256 ${plan.planSha256};`), "D the script's first line names its planSha256 (the operator compares it with the approved value before pasting)");
  const df6 = fakeFetch({ get: standInGet(plan), answer: () => ({ status: 200, json: { engagement: { id: E.ENG3, state: "active", version: 2 } } }) });
  const dr6 = await runScript(bEng.text, df6.f);
  check("D a 200 whose body does not show the expected state STOPS the script at that step (one write sent), POSSIBLY APPLIED: in the undo list, uncertain",
    { stopped: true, writes: 1, possibly: true, undo: [`complete ${E.ENG3} uncertain`] },
    { stopped: Boolean(logLine(dr6.logs, `STOPPED at step 1 (engagements complete engagement #${E.ENG3}): HTTP 200 - (the answer does not show the expected new state)`)),
      writes: df6.requests.filter((r) => r.method !== "GET").length, possibly: Boolean(logLine(dr6.logs, "POSSIBLY APPLIED step 1 ")),
      undo: (dr6.result || []).map((u) => `${u.action} ${u.id}${u.uncertain ? " uncertain" : ""}`) });
  const df7 = fakeFetch({ get: standInGet(plan), answer: () => ({ status: 500, json: { code: "SAVE_FAILED", error: "stand-in" } }) });
  const dr7 = await runScript(bEng.text, df7.f);
  check("D 500 SAVE_FAILED (the route restored the record) STOPS the script and is NOT possibly applied: the undo list is empty",
    { result: "RESULT: stopped at step 1 (HTTP 500 SAVE_FAILED)", possibly: false, undo: [], writes: 1 },
    { result: (logLine(dr7.logs, "RESULT:") || "").split(";")[0], possibly: dr7.logs.some((l) => l.startsWith("POSSIBLY APPLIED")), undo: dr7.result, writes: df7.requests.filter((r) => r.method !== "GET").length });
  const df10 = fakeFetch({ get: standInGet(plan, { [O.PROV]: { engagement: { id: E.PROV, state: "active" } } }) });
  const dr10 = await runScript(bEng.text, df10.f);
  const n14 = plan.steps?.find((s) => s.kind === "opportunity" && s.id === O.PROV)?.n;
  check("D the engagements script REFUSES before any write when opportunity 14's engagement is no longer the planned provisional #15 (the app shows it active)",
    { refused: true, requests: ["GET /integrations/odoo/me", `GET ${OPPS_URL(1)}`] },
    { refused: Boolean(logLine(dr10.logs, `REFUSED: 1 deal(s) are not as planned: opportunity #${O.PROV} (step ${n14}) has engagement #${E.PROV} (active); the plan's Lost cancels provisional engagement #${E.PROV}`)),
      requests: df10.requests.map((r) => `${r.method} ${r.url}`) });
  const bCli = emit(PLAN, "clients", "d-clients.js");
  const df8 = fakeFetch({ get: standInGet(plan), answer: () => ({ throw: true }) });
  const dr8 = await runScript(bCli.text, df8.f);
  const n1 = plan.steps?.find((s) => s.kind === "client" && s.id === C.ENG3)?.n;
  check("D no answer at all to a client PATCH (status 0) STOPS the script, POSSIBLY APPLIED: the undo list holds that client, uncertain, with its before-values",
    { stopped: `STOPPED at step ${n1} (clients archive client #${C.ENG3}): HTTP 0 -`, possibly: true, undo: [{ id: C.ENG3, action: "archive", uncertain: true, before: { archived: false, excludeFromFigures: false } }] },
    { stopped: logLine(dr8.logs, "STOPPED"), possibly: Boolean(logLine(dr8.logs, `POSSIBLY APPLIED step ${n1} `)),
      undo: (dr8.result || []).map((u) => ({ id: u.id, action: u.action, uncertain: u.uncertain, before: u.before })) });
  const bRet = emit(PLAN, "retire", "d-retire.js");
  const df9 = fakeFetch({ answer: (method, url) => {
    const id = Number((/^\/integrations\/crm\/delivery-rows\/(\d+)\/retire$/.exec(url) || [])[1]);
    return id ? { status: 200, json: { ok: true, row: { id, status: "completed", retired: true, projectId: null }, deliveryCheckRecorded: false } } : { status: 500, json: { code: "HARNESS_STAND_IN" } };
  } });
  const dr9 = await runScript(bRet.text, df9.f);
  check("D a retire answered 200 with deliveryCheckRecorded false: accepted, a WARNING per row, deliveryCheckRecorded false on its undo entry, the run goes on",
    { warnings: [ROW.ARCH, ROW.PRESENT].map((id) => `WARNING step ${plan.steps?.find((s) => s.kind === "deliveryRow" && s.id === id)?.n} (retire retire deliveryRow #${id}): the row is retired, but the app did not record RETIRED`),
      result: "RESULT: completed; 2 step(s) done; 0 row stop(s); 2 warning(s)", undo: [`${ROW.ARCH} false`, `${ROW.PRESENT} false`] },
    { warnings: dr9.logs.filter((l) => l.startsWith("WARNING")).map((l) => l.split(" on its CRM engagement")[0]), result: logLine(dr9.logs, "RESULT:"),
      undo: (dr9.result || []).map((u) => `${u.id} ${u.deliveryCheckRecorded}`) });
  const D8U = path.join(SCRATCH, "d8-undo.json"); fs.writeFileSync(D8U, JSON.stringify(dr8.result || []));
  const D9U = path.join(SCRATCH, "d9-undo.json"); fs.writeFileSync(D9U, JSON.stringify(dr9.result || []));
  const du = tool(["undo", "--undo", `${D8U},${D9U}`, "--out", path.join(SCRATCH, "d-undo.js")]);
  check("D the undo mode names the uncertain entry and the retires without their RETIRED record",
    { status: 0, possibly: `POSSIBLY APPLIED (the run stopped at them without knowing; check each record): archive client #${C.ENG3}`,
      noCheck: `retired without their RETIRED record on the CRM engagement: deliveryRow #${ROW.ARCH}, deliveryRow #${ROW.PRESENT}` },
    { status: du.status, possibly: (du.stdout.match(/^POSSIBLY APPLIED.*$/m) || [null])[0], noCheck: (du.stdout.match(/^retired without.*$/m) || [null])[0] });

  // ══ B: the live build, phase by phase ══════════════════════════════════════════════════════════════
  console.log("== B the live build on a temp copy, phase by phase");
  if (!(await portFree(PORTS.MOCK))) throw new CouldNotRun(`port ${PORTS.MOCK} (the mock) is taken`);
  await new Promise((resolve, reject) => { mockServer.once("error", reject); mockServer.listen(PORTS.MOCK, "127.0.0.1", resolve); });
  mockUp = true;
  const DATA_B = path.join(SCRATCH, "data-b"); copyDir(PRISTINE, DATA_B);
  const mBoot = mock.rpc;
  B = await boot("B", PORTS.B, DATA_B);
  const stepAudit = []; const stepNotes = [];   // per step of the run: { s, messages } / { s, notifications }
  const undoFiles = [];
  const AFTER_DEALS = path.join(SCRATCH, "after-deals");   // the stores after the deals phase (K10's --before-dir)
  for (const phase of ["engagements", "deals", "retire", "clients"]) {
    console.log(`-- B phase ${phase}`);
    const steps = plan.steps.filter((s) => s.phase === phase);
    const em = emit(PLAN, phase, `b-${phase}.js`);
    check(`B ${phase}: the console mode emits the script (exit 0) naming the plan's planSha256 on its first line`, [0, true],
      [em.status, em.text.split("\n")[0].includes(`planSha256 ${plan.planSha256};`)]);
    const rec = []; const m0 = mock.rpc;
    const run = await runScript(em.text, serverFetch(B, rec));
    const writes = rec.filter((r) => r.method !== "GET");
    check(`B ${phase}: the script verified the plan's planSha256, and finished ("RESULT: completed")`,
      [`planSha256 verified: ${plan.planSha256}`, true, null],
      [logLine(run.logs, "planSha256 verified"), (logLine(run.logs, "RESULT:") || "").startsWith("RESULT: completed"), run.error]);
    if (steps.some((s) => s.action === "lost")) {
      const lostCompanies = [...new Set(steps.filter((s) => s.action === "lost").map((s) => s.companyId))];
      check(`B ${phase}: before its first write it read every company's deals it marks lost; and each Lost is sent right after a read of its company's deals`,
        { first: lostCompanies.map((c) => `GET ${OPPS_URL(c)}`), eachLost: steps.filter((s) => s.action === "lost").map((s) => `GET ${OPPS_URL(s.companyId)} then POST ${s.path}`) },
        { first: rec.slice(1, 1 + lostCompanies.length).map((r) => `${r.method} ${r.url}`),
          eachLost: rec.map((r, i) => (r.method === "POST" && /\/lost$/.test(r.url) ? `${rec[i - 1]?.method} ${rec[i - 1]?.url} then POST ${r.url}` : null)).filter(Boolean) });
    }
    check(`B ${phase}: its first request is GET /me; every request credentials:"include"`, [`GET /integrations/odoo/me`, true],
      [rec[0] ? `${rec[0].method} ${rec[0].url}` : null, rec.every((r) => r.credentials === "include")]);
    check(`B ${phase}: it sent exactly the plan's ${steps.length} step(s) of the phase, in order (method, path, body)`,
      steps.map((s) => `${s.method} ${s.path} ${JSON.stringify(s.body)}`), writes.map((w) => `${w.method} ${w.url} ${w.body}`));
    const wantStatus = steps.map((s) => (s.action === "retire" && s.id === ROW.PRESENT ? "409 ROW_NOT_STALE" : "200"));
    check(`B ${phase}: every step answered 200${phase === "retire" ? `, but row ${ROW.PRESENT} (project present): 409 ROW_NOT_STALE, a row stop` : ""}`,
      wantStatus, writes.map((w) => (w.status === 200 ? "200" : `${w.status} ${w.code}`)));
    const printed = undoListFrom(run.logs);
    const doneSteps = steps.filter((s) => !(s.action === "retire" && s.id === ROW.PRESENT));
    check(`B ${phase}: the undo list (printed = returned) holds each step done, with its phase, company, action, version after and time`,
      { same: true, rows: doneSteps.map((s) => `${s.n} ${s.phase} ${s.kind} ${s.id} ${s.companyId} ${s.action} v${s.expectVersion === null ? "null" : s.expectVersion + 1}`), at: true },
      { same: J(printed) === J(run.result), rows: (printed || []).map((u) => `${u.n} ${u.phase} ${u.kind} ${u.id} ${u.companyId} ${u.action} v${u.versionAfter}`),
        at: (printed || []).every((u) => !Number.isNaN(Date.parse(u.at))) });
    if (phase === "engagements") check("B engagements: the lost step records the engagement it cancelled", [{ id: O.PROV, cancelledEngagementId: E.PROV }],
      (printed || []).filter((u) => u.action === "lost").map((u) => ({ id: u.id, cancelledEngagementId: u.cancelledEngagementId })));
    if (phase === "clients") {
      const pr = (id) => RECORDS.find((r) => r.id === id);
      check("B clients: each undo entry's before-values are the client's as the app listed them (excludeFromFigures absent = false)",
        steps.map((s) => ({ id: s.id, archived: pr(s.id).archived, excludeFromFigures: pr(s.id).excludeFromFigures === true })),
        (printed || []).map((u) => ({ id: u.id, ...u.before })));
      check("B clients: the before-values were read with one GET per company, after /me and before the first PATCH",
        ["GET /integrations/odoo/me", "GET /integrations/crm/clients?companyId=1&includeArchived=1", "GET /integrations/crm/clients?companyId=2&includeArchived=1", "PATCH"],
        rec.slice(0, 4).map((r) => (r.method === "GET" ? `${r.method} ${r.url}` : r.method)));
    }
    if (phase === "retire") {
      check(`B retire: the row stop is reported, and the run went on`, true, run.logs.some((l) => l.startsWith(`ROW STOP step ${steps.find((s) => s.id === ROW.PRESENT)?.n} (retire retire deliveryRow #${ROW.PRESENT}): HTTP 409 ROW_NOT_STALE`)));
      check(`B retire: row ${ROW.ARCH}'s retire recorded RETIRED on its CRM engagement (deliveryCheckRecorded true on its undo entry; no WARNING)`,
        { entry: [`${ROW.ARCH} true`], warnings: 0 }, { entry: (printed || []).map((u) => `${u.id} ${u.deliveryCheckRecorded}`), warnings: run.logs.filter((l) => l.startsWith("WARNING")).length });
      check("B retire: the Odoo calls are exactly one project read per row (fields id, active; active_test false), and no write",
        { reads: [`[[${PROJ.ARCH}]] fields=["id","active"] active_test=false`, `[[${PROJ.PRESENT}]] fields=["id","active"] active_test=false`], writes: 0 },
        { reads: projectReadsAfter(m0), writes: writesAfter(m0).length });
    } else {
      check(`B ${phase}: no Odoo write and no project read`, { writes: 0, projectReads: 0 }, { writes: writesAfter(m0).length, projectReads: projectReadsAfter(m0).length });
    }
    check(`B ${phase}: each step wrote exactly its audit entries (the route's own message)`, steps.map((s) => auditFor(s)), writes.map((w) => w.audit));
    steps.forEach((s, i) => { stepAudit.push({ s, messages: writes[i]?.audit ?? null }); stepNotes.push({ s, notifications: writes[i]?.notifications ?? null }); });
    const undoFile = path.join(SCRATCH, `undo-${phase}.json`); fs.writeFileSync(undoFile, JSON.stringify(printed ?? [])); undoFiles.push(undoFile);
    const ck = tool(["check", "--data-dir", DATA_B, "--tree", APP, "--before-dir", PRISTINE, "--phase-done", phase, ...(phase === "retire" || phase === "clients" ? ["--expect-unretired", String(ROW.PRESENT)] : [])]);
    const ckLine = (ck.stdout.match(/^check: .*$/m) || [""])[0];
    check(`B ${phase}: the check mode on the live temp DATA_DIR (--phase-done ${phase}, --before-dir the copy) passes`, { status: 0, fails: "0 FAIL" },
      { status: ck.status, fails: ckLine.replace(/^check: \d+ PASS, /, "") });
    if (ck.status !== 0) console.log(ck.stdout.split("\n").filter((l) => l.startsWith("FAIL")).map((l) => `        ${l}`).join("\n"));
    if (phase === "deals") { fs.mkdirSync(AFTER_DEALS); for (const f of STORE_FILES) fs.copyFileSync(path.join(DATA_B, f), path.join(AFTER_DEALS, f)); }
  }
  const ckAll = tool(["check", "--data-dir", DATA_B, "--tree", APP, "--before-dir", PRISTINE, "--phase-done", "all", "--expect-unretired", String(ROW.PRESENT)]);
  check("B after all four phases: check --phase-done all passes (every client both flags, no live engagement, no open deal, only row 91 live, Today and Reports count no deal, only planned records changed)",
    { status: 0, fails: "0 FAIL" }, { status: ckAll.status, fails: (ckAll.stdout.match(/^check: .*$/m) || [""])[0].replace(/^check: \d+ PASS, /, "") });
  if (ckAll.status !== 0) console.log(ckAll.stdout.split("\n").filter((l) => l.startsWith("FAIL")).map((l) => `        ${l}`).join("\n"));
  const AFTER_RUN = path.join(SCRATCH, "after-run"); fs.mkdirSync(AFTER_RUN);
  for (const f of STORE_FILES) fs.copyFileSync(path.join(DATA_B, f), path.join(AFTER_RUN, f));

  console.log("-- B the views after the run (GET, as #1)");
  const get = (url) => httpReq(B.port, "GET", url, { cookie: B.cookie });
  for (const companyId of [1, 2]) {
    const clientsNow = await get(`/integrations/crm/clients?companyId=${companyId}&includeArchived=1`);
    const want = RECORDS.filter((r) => r.kind === "client" && r.companyId === companyId).length;
    check(`B views company ${companyId}: Clients (includeArchived=1) lists its ${want} clients, every one archived and left out of figures`,
      { status: 200, n: want, both: want }, { status: clientsNow.status, n: clientsNow.json?.clients?.length, both: (clientsNow.json?.clients || []).filter((c) => c.archived === true && c.excludeFromFigures === true).length });
    // includeArchived=1: every client is archived now, and the default lists leave an archived client's records out.
    const opps = await get(`/integrations/crm/opportunities?companyId=${companyId}&includeArchived=1`);
    const engs = await get(`/integrations/crm/engagements?companyId=${companyId}&includeCancelled=1&includeArchived=1`);
    const queue = await get(`/integrations/crm/handovers?companyId=${companyId}&includeDone=1`);
    check(`B views company ${companyId}: no open deal (archived clients' included); no engagement provisional or active; the handover queue and its done list empty`,
      { opps: [200, 0], live: [200, 0], unsigned: 0, queue: [200, 0, 0] },
      { opps: [opps.status, opps.json?.opportunities?.length], live: [engs.status, (engs.json?.engagements || []).filter((e) => ["provisional", "active"].includes(e.state)).length],
        unsigned: engs.json?.unsignedExposure?.count, queue: [queue.status, queue.json?.clients?.length, queue.json?.done?.length] });
    const today = await get(`/integrations/crm/today?companyId=${companyId}`);
    const rp = await get(`/integrations/crm/reports?companyId=${companyId}`);
    const r = rp.json || {};
    check(`B views company ${companyId}: /today counts no deal (every stat and digest row 0); /reports counts none (mix, lost, lapsed, funnel, renewals, services, Dubai)`,
      { today: 200, stats: [0, 0, 0, 0], digest: [0, 0, 0, 0, 0], reports: 200, mix: [0, 0, 0, 0, 0], lost: 0, lapsed: 0, cohort: 0, renewed: 0, rlapsed: 0, overdue: 0, services: 0, dubai: 0 },
      { today: today.status, stats: Object.values(today.json?.stats || {}).map((v) => v?.count), digest: (today.json?.digest || []).map((d) => d.count),
        reports: rp.status, mix: ["new_client", "expansion", "reactivation", "renewal"].map((k) => r.revenueMix?.[k]?.count).concat([r.revenueMix?.unattributed]),
        lost: r.lost?.count, lapsed: r.lapsed?.count, cohort: r.funnel?.cohort, renewed: r.renewals?.renewed?.count, rlapsed: r.renewals?.lapsed?.count,
        overdue: r.renewals?.overdueNow, services: r.servicesPerClient?.clients, dubai: r.dubai?.clients?.length });
  }
  check("B the whole boot: the mock received no Odoo write", "none", writesAfter(mBoot).length ? tally(writesAfter(mBoot)) : "none");
  console.log(`   (Odoo calls during boot B's run: ${tally(callsAfter(mBoot))})`);

  // ══ F: notifications per step ══════════════════════════════════════════════════════════════════════
  console.log("== F notifications gained per step of B (notifications.json diffed around each write)");
  grade(stepNotes.length === plan.steps.length && stepNotes.every((x) => Array.isArray(x.notifications)), `F every one of the ${plan.steps.length} steps was measured`);
  const byAction = new Map();
  for (const { s, notifications } of stepNotes) {
    const key = s.action === "lost" && s.phase === "engagements" ? "lost (cancels a provisional engagement)" : s.action === "archive" ? "client PATCH {archived, excludeFromFigures}" : s.action;
    if (!byAction.has(key)) byAction.set(key, { steps: 0, gained: [] });
    const e = byAction.get(key); e.steps += 1; for (const n of notifications || []) e.gained.push(`#${s.id}: ${n.type} audience=${n.audience} target=${n.targetAccountId ?? "-"}${n.closingManagerAccountId ? ` closingManager=${n.closingManagerAccountId}` : ""}`);
  }
  console.log("   | action                                      | steps | notifications gained (type, audience, account ids)");
  for (const [k, v] of byAction) console.log(`   | ${k.padEnd(43)} | ${String(v.steps).padEnd(5)} | ${v.gained.length ? v.gained.join("; ") : "none"}`);
  check("F no step of the clean start adds a notification (as the code reads: none of the five routes calls pushNotification)",
    [], stepNotes.filter((x) => (x.notifications || []).length).map((x) => `${x.s.action} #${x.s.id}`));

  // ══ C: undo on B's server ═════════════════════════════════════════════════════════════════════════
  console.log("== C the route-level undo");
  const UNDO_JS = path.join(SCRATCH, "undo.js");
  const u = tool(["undo", "--undo", undoFiles.join(","), "--out", UNDO_JS]);
  const wantNotUndo = ["complete engagement #3", "cancel engagement #15", "complete engagement #18", "lapse engagement #21", "lapse engagement #28", "lapse engagement #35", "retire deliveryRow #90"];
  check("C the undo mode exits 0 and prints the not-undoable list: the Completes, the cancel, the Lapses, the one retire done",
    [0, `NOT UNDOABLE BY ANY ROUTE (backup restore with the service stopped only): ${wantNotUndo.join(", ")}`],
    [u.status, (u.stdout.match(/^NOT UNDOABLE.*$/m) || [""])[0]]);
  const recC = []; const mC = mock.rpc;
  const cr = await runScript(fs.readFileSync(UNDO_JS, "utf8"), serverFetch(B, recC));
  check("C the undo script finished; its own not-undoable list is the same seven", { result: true, list: wantNotUndo.map((w) => `  ${w}`) },
    { result: (logLine(cr.logs, "RESULT:") || "").startsWith("RESULT: completed"), list: cr.logs.slice(cr.logs.findIndex((l) => l.startsWith("NOT UNDOABLE")) + 1, cr.logs.findIndex((l) => l.startsWith("RESULT:"))) });
  const cw = recC.filter((r) => r.method !== "GET");
  const clientIds = EXPECTED.filter((x) => x[1] === "archive").map((x) => x[3]);
  check("C the clients were restored FIRST, one PATCH each, at the version the app gave (the run's version after)",
    clientIds.map((id) => `PATCH /integrations/crm/clients/${id} v2 200`),
    cw.slice(0, clientIds.length).map((w) => `${w.method} ${w.url} v${JSON.parse(w.body).version} ${w.status}`));
  check("C every client is back at its before-values on disk (archived; excludeFromFigures true or not); client 11 (untouched by the run) still version 1",
    RECORDS.filter((r) => r.kind === "client").map((c) => `${c.id} ${c.archived} ${c.excludeFromFigures === true}`).concat(["11 v1"]),
    RECORDS.filter((r) => r.kind === "client").map((c) => { const n = recIn(DATA_B, c.id); return `${c.id} ${n?.archived} ${n?.excludeFromFigures === true}`; }).concat([`11 v${recIn(DATA_B, C.BOTH)?.version}`]));
  const lostByRun = [O.PROV, O.NEW, O.ASSESS, O.PROP, O.WON_UNSIGNED, O.REOPENED, O.B_ASSESS, O.DUP];
  check("C the run's lost deals: reopened (lost null, the stage as before) but 8 (client archived before the run: 400 CLIENT_ARCHIVED, reported) and 39 (409 OPEN_OPPORTUNITY_EXISTS naming 5, reported)",
    lostByRun.map((id) => `${id} ${id === O.PROP || id === O.DUP ? "lost" : "open"} ${RECORDS.find((r) => r.id === id).stage}`),
    lostByRun.map((id) => { const n = recIn(DATA_B, id); return `${id} ${n?.lost === null ? "open" : "lost"} ${n?.stage}`; }));
  check("C the two refusals are reported, not stops",
    [`reported opportunity #${O.PROP}: 400 CLIENT_ARCHIVED; left lost`, `reported opportunity #${O.DUP}: 409 OPEN_OPPORTUNITY_EXISTS (opportunity #${O.NEW}); left lost`],
    cr.logs.filter((l) => l.startsWith("reported opportunity")));
  check("C what no route undoes is still in place: 3 and 18 completed, 15 cancelled, 21, 28, 35 lapsed, row 90 retired (and row 91 still live)",
    ["3 completed", "15 cancelled", "18 completed", "21 lapsed", "28 lapsed", "35 lapsed", "row 90 retired", "row 91 live"],
    [3, 15, 18, 21, 28, 35].map((id) => `${id} ${recIn(DATA_B, id)?.state}`).concat([`row 90 ${rowIn(DATA_B, ROW.ARCH)?.retired ? "retired" : "live"}`, `row 91 ${rowIn(DATA_B, ROW.PRESENT)?.retired ? "retired" : "live"}`]));
  check("C the undo sent no Odoo write", 0, writesAfter(mC).length);
  await stopServer(B); B = null;

  // ══ E: VERSION_CONFLICT ═══════════════════════════════════════════════════════════════════════════
  console.log("== E a planned record changed between the plan and the run");
  const DATA_E = path.join(SCRATCH, "data-e"); copyDir(PRISTINE, DATA_E);
  EH = await boot("E", PORTS.E, DATA_E);
  const pe = await httpReq(EH.port, "PATCH", `/integrations/crm/clients/${C.DUBAI}`, { cookie: EH.cookie, body: { version: 1, dubai: false } });
  check("E client 13 changed through the app after the plan (PATCH dubai false): 200, version 2", [200, 2], [pe.status, pe.json?.client?.version]);
  const emE = emit(PLAN, "clients", "e-clients.js");
  const recE = [];
  const er = await runScript(emE.text, serverFetch(EH, recE));
  const nOf13 = plan.steps.find((s) => s.kind === "client" && s.id === C.DUBAI)?.n;
  const before13 = plan.steps.filter((s) => s.phase === "clients" && s.n < nOf13);
  check("E the script stops at client 13's step with 409 VERSION_CONFLICT and says nothing after it was sent",
    [true, "Nothing after this step was sent.", `RESULT: stopped at step ${nOf13} (HTTP 409 VERSION_CONFLICT)`],
    [(logLine(er.logs, "STOPPED") || "").startsWith(`STOPPED at step ${nOf13} (clients archive client #${C.DUBAI}): HTTP 409 VERSION_CONFLICT`),
      logLine(er.logs, "Nothing after"), (logLine(er.logs, "RESULT:") || "").split(";")[0]]);
  check("E the writes sent: the clients before 13, then 13 (409); none after",
    before13.map((s) => `PATCH ${s.path} 200`).concat([`PATCH /integrations/crm/clients/${C.DUBAI} 409`]),
    recE.filter((r) => r.method !== "GET").map((w) => `${w.method} ${w.url} ${w.status}`));
  check("E the undo list covers exactly the steps before", before13.map((s) => s.id), (undoListFrom(er.logs) || []).map((x) => x.id));
  const untouched = plan.steps.filter((s) => s.phase === "clients" && s.n > nOf13).map((s) => s.id);
  check("E the clients after 13 are unchanged on disk (byte-equal records)", untouched.map(() => "same"),
    untouched.map((id) => (J(recIn(DATA_E, id)) === J(RECORDS.find((r) => r.id === id)) ? "same" : "changed")));
  // F's positive control: the same diff sees a notification when the app makes one.
  const recN = [];
  await serverFetch(EH, recN)(`/integrations/crm/clients/${C.BOTH}`, { method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ version: recIn(DATA_E, C.BOTH)?.version, clientHandlerAccountId: 4 }) });
  check("F positive control (boot E): a Client Handler change of client 11 (to #4) is seen by the diff: one crm_client_handler to account 4",
    { status: 200, notifications: [{ type: "crm_client_handler", audience: "all", targetAccountId: 4, closingManagerAccountId: null }] },
    { status: recN[0]?.status, notifications: recN[0]?.notifications });
  await stopServer(EH); EH = null;

  // ══ G: another writer between the plan and the run ═══════════════════════════════════════════════════
  console.log("== G a planned deal gains an engagement after the plan (Start work does not raise the deal's version)");
  const DATA_G = path.join(SCRATCH, "data-g"); copyDir(PRISTINE, DATA_G);
  GH = await boot("G", PORTS.G, DATA_G);
  const startWork = async (oppId) => {
    const v = recIn(DATA_G, oppId)?.version;
    const r = await httpReq(GH.port, "POST", `/integrations/crm/opportunities/${oppId}/start-work`, { cookie: GH.cookie, body: { version: v } });
    return { status: r.status, code: r.json?.code ?? null, engagement: r.json?.engagement ?? null, versionBefore: v, versionAfter: recIn(DATA_G, oppId)?.version };
  };
  const v10 = plan.steps?.find((s) => s.kind === "opportunity" && s.id === O.WON_UNSIGNED)?.expectVersion;
  const sw10 = await startWork(O.WON_UNSIGNED);
  const N10 = sw10.engagement?.id ?? null;
  check("G Start work on opportunity 10 (won, unsigned; planned lost with no engagement) through the app: 201, a new provisional engagement; the deal's version is NOT raised (it is still the plan's)",
    { status: 201, state: "provisional", newId: true, versions: [v10, v10] },
    { status: sw10.status, state: sw10.engagement?.state ?? null, newId: Number.isSafeInteger(N10) && N10 > HIGH, versions: [sw10.versionBefore, sw10.versionAfter] });
  const recG1 = [];
  const g1 = await runScript(emit(PLAN, "deals", "g-deals.js").text, serverFetch(GH, recG1));
  const n10 = plan.steps?.find((s) => s.kind === "opportunity" && s.id === O.WON_UNSIGNED)?.n;
  check("G the deals script of the plan made before it REFUSES before any write, naming opportunity 10 and its new provisional engagement; only reads were sent",
    { refused: true, requests: ["GET /integrations/odoo/me", `GET ${OPPS_URL(1)}`, `GET ${OPPS_URL(2)}`] },
    { refused: Boolean(logLine(g1.logs, `REFUSED: 1 deal(s) are not as planned: opportunity #${O.WON_UNSIGNED} (step ${n10}) now has engagement #${N10} (provisional); the plan saw none, and its Lost would cancel that engagement`)),
      requests: recG1.map((r) => `${r.method} ${r.url}`) });
  check("G ...on disk: engagement N still provisional; opportunity 10 still open at its version; opportunity 5 (the phase's first step) untouched",
    { n: "provisional", o10: `open v${v10}`, o5: "same" },
    { n: recIn(DATA_G, N10)?.state ?? null, o10: `${recIn(DATA_G, O.WON_UNSIGNED)?.lost === null ? "open" : "lost"} v${recIn(DATA_G, O.WON_UNSIGNED)?.version}`,
      o5: J(recIn(DATA_G, O.NEW)) === J(RECORDS.find((r) => r.id === O.NEW)) ? "same" : "changed" });
  // A fresh copy and plan (as after a stop): 10's Lost moves to the engagements phase and cancels N.
  const COPY_G = path.join(SCRATCH, "copy-g"); fs.mkdirSync(COPY_G);
  for (const f of STORE_FILES) fs.copyFileSync(path.join(DATA_G, f), path.join(COPY_G, f));
  const PLAN_G = path.join(SCRATCH, "plan-g.json");
  const pg = tool(["plan", "--data-dir", COPY_G, "--tree", APP, "--out", PLAN_G]);
  const planG = readJson(PLAN_G) || {};
  check("G a new plan from a fresh copy: opportunity 10's Lost is in the engagements phase, cancelling N; the deals are 5, 6, 8, 30, 33, 39",
    { status: 0, lost10: { phase: "engagements", cancelsEngagementId: N10 }, deals: [O.NEW, O.ASSESS, O.PROP, O.REOPENED, O.B_ASSESS, O.DUP] },
    { status: pg.status, lost10: (({ phase, cancelsEngagementId }) => ({ phase, cancelsEngagementId }))((planG.steps || []).find((s) => s.kind === "opportunity" && s.id === O.WON_UNSIGNED) || {}),
      deals: (planG.steps || []).filter((s) => s.phase === "deals").map((s) => s.id) });
  // The race: Start work on 30 lands while the deals script runs, after the answer to its Lost of 8 and before 30's.
  const recG2 = []; const innerG = serverFetch(GH, recG2); let sw30 = null;
  const racing = async (url, init = {}) => {
    const r = await innerG(url, init);
    if (!sw30 && String(init.method || "GET").toUpperCase() === "POST" && url === `/integrations/crm/opportunities/${O.PROP}/lost`) sw30 = await startWork(O.REOPENED);
    return r;
  };
  const g2 = await runScript(emit(PLAN_G, "deals", "g2-deals.js").text, racing);
  const n30 = (planG.steps || []).find((s) => s.phase === "deals" && s.id === O.REOPENED)?.n;
  const M30 = sw30?.engagement?.id ?? null;
  check("G2 mid-run, Start work on opportunity 30 (won; its old engagement cancelled) answered 201 with a provisional engagement M; 30's version not raised",
    { status: 201, state: "provisional", sameVersion: true }, { status: sw30?.status ?? null, state: sw30?.engagement?.state ?? null, sameVersion: sw30 ? sw30.versionBefore === sw30.versionAfter : null });
  check("G2 the script read 30 again before its Lost and STOPPED there: the writes are the Losts of 5, 6 and 8 (200 each), nothing for 30 or after",
    [O.NEW, O.ASSESS, O.PROP].map((id) => `POST /integrations/crm/opportunities/${id}/lost 200`), recG2.filter((r) => r.method !== "GET").map((w) => `${w.method} ${w.url} ${w.status}`));
  check("G2 the stop names 30 and M; RESULT stopped before (nothing sent for it); the undo list is 5, 6, 8, none uncertain",
    { stop: `STOPPED before step ${n30} (deals lost opportunity #${O.REOPENED}): opportunity #${O.REOPENED} now has engagement #${M30} (provisional)`,
      result: `RESULT: stopped before step ${n30} (nothing sent for it)`, undo: [`${O.NEW}`, `${O.ASSESS}`, `${O.PROP}`] },
    { stop: (logLine(g2.logs, "STOPPED") || "").split("; the plan saw none")[0], result: (logLine(g2.logs, "RESULT:") || "").split(";")[0],
      undo: (undoListFrom(g2.logs) || []).map((u) => `${u.id}${u.uncertain ? " uncertain" : ""}`) });
  const o30 = recIn(DATA_G, O.REOPENED);
  check("G2 on disk: engagement M still provisional; opportunity 30 still open", { m: "provisional", o30: "open" },
    { m: recIn(DATA_G, M30)?.state ?? null, o30: !o30 ? "missing" : o30.lost === null ? "open" : "lost" });
  await stopServer(GH); GH = null;

  // ══ H: an archived client's engagements and deals leave the default lists (operator, 28 Sep) ═══════════════
  console.log("== H an archived client's engagements and deals: out of the default lists, back with Show archived");
  const DATA_H = path.join(SCRATCH, "data-h"); copyDir(PRISTINE, DATA_H);
  HH = await boot("H", PORTS.G, DATA_H);
  const hGet = (url) => httpReq(HH.port, "GET", url, { cookie: HH.cookie });
  const idsOf = (r, key) => (r.json?.[key] || []).map((x) => x.id).sort((a, b) => a - b);
  const archivedIds = (r, key) => (r.json?.[key] || []).filter((x) => x.clientArchived === true).map((x) => x.id).sort((a, b) => a - b);
  const storeIds = (kind, pred = () => true) => listIn(DATA_H, "crm-records.json").filter((r) => r && r.kind === kind && r.companyId === 1 && pred(r))
    .map((r) => r.id).sort((a, b) => a - b);
  const archivedClient = (r) => recIn(DATA_H, r.clientId)?.archived === true;
  const minus = (a, b) => a.filter((x) => !b.includes(x));
  // Deals, on the store as built: clients 7 (archived; deal 8 open) and 11 (archived and left out; deal 12 lost).
  const oDef = await hGet("/integrations/crm/opportunities?companyId=1");
  const oArc = await hGet("/integrations/crm/opportunities?companyId=1&includeArchived=1");
  const oAll = await hGet("/integrations/crm/opportunities?companyId=1&includeLost=1&includeSigned=1");
  const oAllArc = await hGet("/integrations/crm/opportunities?companyId=1&includeLost=1&includeSigned=1&includeArchived=1");
  const archOpps = storeIds("opportunity", archivedClient);
  check("H1 deals: the default list leaves out deal 8 (client 7 is archived) and keeps every other open deal; Show archived adds it back",
    { archived: [O.PROP, O.LOST], def: minus(idsOf(oArc, "opportunities"), archOpps), arcHas8: true, statuses: [200, 200] },
    { archived: archOpps, def: idsOf(oDef, "opportunities"), arcHas8: idsOf(oArc, "opportunities").includes(O.PROP), statuses: [oDef.status, oArc.status] });
  check("H1 deals with lost and signed: without Show archived no archived client's deal (8, 12); with it every deal of the company in the store, 8 and 12 marked clientArchived",
    { all: minus(storeIds("opportunity"), archOpps), allArc: storeIds("opportunity"), marked: archOpps },
    { all: idsOf(oAll, "opportunities"), allArc: idsOf(oAllArc, "opportunities"), marked: archivedIds(oAllArc, "opportunities") });
  // Engagements: four clients archived through the app, one per engagement state (provisional 15, active recurring
  // 21, completed 24, cancelled 31); the figures are read before and after.
  const figures = (r) => J({ unsigned: r.json?.unsignedExposure, renewals: r.json?.renewalSummary });
  const eBefore = await hGet("/integrations/crm/engagements?companyId=1");
  const archiveH = [C.DUBAI, C.RECC, C.DONE, C.CANC];
  const patched = [];
  for (const id of archiveH) {
    const r = await httpReq(HH.port, "PATCH", `/integrations/crm/clients/${id}`, { cookie: HH.cookie, body: { version: recIn(DATA_H, id)?.version, archived: true } });
    patched.push(`${id} ${r.status}`);
  }
  check("H2 clients 13, 19, 22 and 29 archived through the app (PATCH, 200 each)", archiveH.map((id) => `${id} 200`), patched);
  const eDef = await hGet("/integrations/crm/engagements?companyId=1");
  const eArc = await hGet("/integrations/crm/engagements?companyId=1&includeArchived=1");
  const eCanc = await hGet("/integrations/crm/engagements?companyId=1&includeCancelled=1");
  const eBoth = await hGet("/integrations/crm/engagements?companyId=1&includeCancelled=1&includeArchived=1");
  const archEngs = storeIds("engagement", archivedClient);
  const cancelled = storeIds("engagement", (r) => r.state === "cancelled");
  check("H2 engagements: the default list leaves out 15, 21, 24 (and the cancelled 31); Show cancelled alone still leaves out all four; Show archived brings back 15, 21, 24; both boxes list every engagement of the company in the store",
    { archived: [E.PROV, E.RECC, E.DONE, E.CANC], def: minus(storeIds("engagement"), [...archEngs, ...cancelled]), canc: minus(storeIds("engagement"), archEngs),
      arc: minus(storeIds("engagement"), cancelled), both: storeIds("engagement"), statuses: [200, 200, 200, 200] },
    { archived: archEngs, def: idsOf(eDef, "engagements"), canc: idsOf(eCanc, "engagements"), arc: idsOf(eArc, "engagements"), both: idsOf(eBoth, "engagements"),
      statuses: [eDef.status, eArc.status, eCanc.status, eBoth.status] });
  check("H2 each row says whether its client is archived (clientArchived): exactly 15, 21, 24 and 31", [E.PROV, E.RECC, E.DONE, E.CANC], archivedIds(eBoth, "engagements"));
  check("H2 the figures do not change with the archive: unsigned exposure (15 still counted) and the renewal summary are the same before and after",
    figures(eBefore), figures(eDef));
  // Renewals reads the list WITH an archived client's rows: every active recurring term stays there (21 included).
  const renewText = fs.readFileSync(path.join(APP, "src", "components", "views", "CrmRenewals.jsx"), "utf8");
  const renewQuery = /const RENEW_LIST_PATH = `\$\{RENEW_PATH\}(\?[^`]*)`;/.exec(renewText)?.[1] ?? null;
  const renewUses = /useCrmSliceFresh\("renew", RENEW_LIST_PATH,/.test(renewText);
  const eRenew = renewQuery ? await hGet(`/integrations/crm/engagements${renewQuery}&companyId=1`) : null;
  check("H3 Renewals loads /integrations/crm/engagements?includeArchived=1, so the archived client's active recurring term 21 is still on it",
    { query: "?includeArchived=1", uses: true, term21: "active recurring" },
    { query: renewQuery, uses: renewUses, term21: (({ state, type } = {}) => `${state} ${type}`)((eRenew?.json?.engagements || []).find((e) => e.id === E.RECC)) });
  // The pages: the shipped address builders, and each tab rendered with the server's own rows.
  const engPage = fs.readFileSync(path.join(APP, "src", "components", "views", "CrmEngagements.jsx"), "utf8");
  const pipePage = fs.readFileSync(path.join(APP, "src", "components", "views", "CrmPipeline.jsx"), "utf8");
  const esbuild = createRequire(path.join(APP, "package.json"))("esbuild");
  const fwd = (...p) => path.join(APP, ...p).split(path.sep).join("/");
  const entry = path.join(SCRATCH, "h-pages.jsx");
  fs.writeFileSync(entry, [`import React from "react";`, `import { renderToStaticMarkup } from "react-dom/server";`,
    `import Eng, { engagementsListQuery } from ${J(fwd("src", "components", "views", "CrmEngagements.jsx"))};`,
    `import Pipe, { opportunitiesListQuery } from ${J(fwd("src", "components", "views", "CrmPipeline.jsx"))};`,
    `export { engagementsListQuery, opportunitiesListQuery };`,
    `export const renderEng = (props) => renderToStaticMarkup(React.createElement(Eng, props));`,
    `export const renderPipe = (props) => renderToStaticMarkup(React.createElement(Pipe, props));`].join("\n"));
  // CommonJS: react-dom/server requires node built-ins, which an ESM bundle cannot.
  const bundled = path.join(SCRATCH, "h-pages.bundled.cjs");
  await esbuild.build({ entryPoints: [entry], outfile: bundled, bundle: true, format: "cjs", platform: "node", jsx: "automatic",
    nodePaths: [path.join(APP, "node_modules")], logLevel: "silent" });
  const pages = createRequire(import.meta.url)(bundled);
  const vocab = await import(pathToFileURL(path.join(APP, "shared", "crm-vocabulary.mjs")).href);
  const combos = [[false, false], [true, false], [false, true], [true, true]];
  check("H4 the pages' shipped list queries: Engagements and the pipeline ask for includeArchived=1 only when Show archived is ticked",
    ["", "?includeCancelled=1", "?includeArchived=1", "?includeCancelled=1&includeArchived=1", "", "?includeLost=1", "?includeArchived=1", "?includeLost=1&includeArchived=1"],
    [...combos.map(([c, a]) => pages.engagementsListQuery({ showCancelled: c, showArchived: a })), ...combos.map(([l, a]) => pages.opportunitiesListQuery({ showLost: l, showArchived: a }))]);
  check("H4 ...and each page loads its list with that query, with no other query for the list",
    { eng: [1, 0], pipe: [1, 0] },
    { eng: [(engPage.match(/withCompany\(`\/integrations\/crm\/engagements\$\{engagementsListQuery\(\{ showCancelled, showArchived \}\)\}`\)/g) || []).length, (engPage.match(/includeCancelled=1" : ""/g) || []).length],
      pipe: [(pipePage.match(/withCompany\(`\/integrations\/crm\/opportunities\$\{opportunitiesListQuery\(\{ showLost, showArchived \}\)\}`\)/g) || []).length, (pipePage.match(/includeLost=1" : ""/g) || []).length] });
  const L = vocab.CRM_LABELS;
  const tag = `<span class="crm2-tag">${L.archived}</span>`;
  const count = (html, text) => html.split(text).length - 1;
  const box = (html, checked) => new RegExp(`<input type="checkbox"${checked ? ' checked=""' : ""}/>[^<]*(?:<!-- -->)?${L.showArchived}<`).test(html);
  const common = { update: () => {}, withCompany: (u) => u, companyKey: "k", waitingForCompany: false, call: async () => ({ status: 0, json: {} }), canFull: true, canSign: true };
  const engRows = eBoth.json?.engagements || [];
  const engOn = pages.renderEng({ ...common, hub: { eng: { loadedFor: "k", rows: engRows, showCancelled: true, showArchived: true } } });
  const engOff = pages.renderEng({ ...common, hub: { eng: { loadedFor: "k", rows: eDef.json?.engagements || [] } } });
  check("H5 the Engagements tab rendered with the server's rows: a Show archived box (ticked when on, clear when off); an Archived tag on each archived client's row, none in the default list",
    { on: { box: true, tags: 4, rows: storeIds("engagement").length }, off: { box: true, tags: 0, rows: idsOf(eDef, "engagements").length } },
    { on: { box: box(engOn, true), tags: count(engOn, tag), rows: count(engOn, 'class="lost-table-row"') },
      off: { box: box(engOff, false), tags: count(engOff, tag), rows: count(engOff, 'class="lost-table-row"') } });
  const oppRows = oAllArc.json?.opportunities || [];
  const pipeOn = pages.renderPipe({ ...common, companyParam: null, openClientDraft: () => {}, clientDraftPanel: null, canStartWork: true,
    hub: { pipe: { loadedFor: "k", opportunities: oppRows, services: [], showLost: true, showArchived: true } } });
  check("H5 the pipeline rendered with the server's rows (lost and archived shown): a ticked Show archived box; an Archived tag on the open card 8 and on the lost row 12, and nowhere else",
    { box: true, tags: 2, card8: 1, lost12: 1 },
    { box: box(pipeOn, true), tags: count(pipeOn, tag),
      card8: count(pipeOn, `data-opportunity="${O.PROP}"`), lost12: count(pipeOn, `data-opportunity="${O.LOST}"`) });
  await stopServer(HH); HH = null;

  // ══ K: the check mode fails when it must ═══════════════════════════════════════════════════════════
  console.log("== K the check mode's own controls");
  const kRun = (dir, extra) => { const r = tool(["check", "--data-dir", dir, "--tree", APP, ...extra]); return { status: r.status, out: r.stdout, fails: r.stdout.split("\n").filter((l) => l.startsWith("FAIL")) }; };
  const k0 = kRun(AFTER_RUN, ["--before-dir", PRISTINE, "--phase-done", "all", "--expect-unretired", String(ROW.PRESENT)]);
  check("K0 the run's final store, as in B: exit 0", 0, k0.status);
  const k1 = kRun(PRISTINE, ["--phase-done", "all"]);
  grade(k1.status === 1 && k1.fails.length >= 6, "K1 the pristine store with --phase-done all: exit 1, a FAIL per unmet post-condition", `exit ${k1.status}, ${k1.fails.length} FAIL`);
  const k2 = kRun(PRISTINE, ["--phase-done", "engagements"]);
  grade(k2.status === 1 && k2.fails.some((l) => l.includes("engagement #3")), "K2 the pristine store with --phase-done engagements: exit 1, naming engagement #3", `exit ${k2.status}`);
  const mutate = (name, edit) => { const d = path.join(SCRATCH, `k-${name}`); copyDir(AFTER_RUN, d); edit(d); return d; };
  const editRecords = (fn) => (d) => { const p = path.join(d, "crm-records.json"); fs.writeFileSync(p, JSON.stringify(fn(JSON.parse(fs.readFileSync(p, "utf8"))))); };
  const k3 = kRun(mutate("unplanned", editRecords((rs) => rs.map((r) => (r.id === O.LOST ? { ...r, version: r.version + 1 } : r)))), ["--before-dir", PRISTINE, "--phase-done", "all", "--expect-unretired", String(ROW.PRESENT)]);
  grade(k3.status === 1 && k3.fails.some((l) => l.includes("only planned CRM records changed") && l.includes("opportunity #12")), "K3 an unplanned change (opportunity 12, lost before the run): FAIL naming it", `exit ${k3.status}`);
  const k4 = kRun(mutate("deleted", editRecords((rs) => rs.filter((r) => r.id !== O.LOST))), ["--before-dir", PRISTINE, "--phase-done", "all", "--expect-unretired", String(ROW.PRESENT)]);
  grade(k4.status === 1 && k4.fails.some((l) => l.includes("no CRM record deleted") && l.includes("opportunity #12")), "K4 a deleted record: FAIL naming it", `exit ${k4.status}`);
  const k5 = kRun(mutate("sequence", (d) => fs.writeFileSync(path.join(d, "crm-sequence.json"), JSON.stringify({ highWater: HIGH + 1 }))), ["--before-dir", PRISTINE, "--phase-done", "all", "--expect-unretired", String(ROW.PRESENT)]);
  grade(k5.status === 1 && k5.fails.some((l) => l.includes("highWater unchanged")), "K5 a moved crm-sequence highWater: FAIL", `exit ${k5.status}`);
  const k6 = kRun(AFTER_RUN, ["--phase-done", "retire"]);
  grade(k6.status === 1 && k6.fails.some((l) => l.includes(`row #${ROW.PRESENT}`)), "K6 row 91 still live and not named in --expect-unretired: FAIL listing it", `exit ${k6.status}`);
  const k7 = kRun(mutate("figures", editRecords((rs) => rs.map((r) => (r.id === C.PLAIN ? { ...r, excludeFromFigures: false } : r)))), ["--phase-done", "all", "--expect-unretired", String(ROW.PRESENT)]);
  grade(k7.status === 1 && k7.fails.some((l) => l.includes("figures' input")) && k7.fails.some((l) => l.includes("every client archived")),
    "K7 one client counted in the figures again: the clients row and the figures-input row FAIL", `exit ${k7.status}; ${k7.fails.map((l) => l.slice(6, 60)).join(" | ")}`);

  const editRows = (fn) => (d) => { const p = path.join(d, "engagements.json"); fs.writeFileSync(p, JSON.stringify(fn(JSON.parse(fs.readFileSync(p, "utf8"))))); };
  const k8 = kRun(mutate("crm-row-gone", editRows((rs) => rs.filter((r) => r.id !== ROW.ARCH))), ["--before-dir", PRISTINE, "--phase-done", "all", "--expect-unretired", String(ROW.PRESENT)]);
  grade(k8.status === 1 && k8.fails.some((l) => l.includes("no CRM delivery row deleted") && l.includes(`row #${ROW.ARCH}`)), "K8 a CRM delivery row deleted (row 90): FAIL naming it", `exit ${k8.status}`);
  const k9 = kRun(mutate("legacy-row-gone", editRows((rs) => rs.filter((r) => r.id !== ROW.LEGACY1))), ["--before-dir", PRISTINE, "--phase-done", "all", "--expect-unretired", String(ROW.PRESENT)]);
  grade(k9.status === 0 && k9.out.includes(`gone since the copy: #${ROW.LEGACY1}`), "K9 a legacy row gone (row 60, the other lane's): not a FAIL, shown as INFO", `exit ${k9.status}`);
  // K10: from the copy after the deals phase, engagement 18 is allowed to change only through row 90's retire, so
  // only in handover.deliveryCheck.
  const k10a = kRun(AFTER_RUN, ["--before-dir", AFTER_DEALS, "--phase-done", "all", "--expect-unretired", String(ROW.PRESENT)]);
  grade(k10a.status === 0 && k10a.out.includes("PASS  before: only planned CRM records changed (13 changed;"),
    "K10a from the copy after the deals phase: engagement 18 changed by row 90's retire in handover.deliveryCheck only: PASS (12 clients + engagement 18 changed)", `exit ${k10a.status}; ${k10a.fails.join(" | ")}`);
  const k10b = kRun(mutate("retire-engagement", editRecords((rs) => rs.map((r) => (r.id === E.OTC ? { ...r, noticeDays: 30 } : r)))),
    ["--before-dir", AFTER_DEALS, "--phase-done", "all", "--expect-unretired", String(ROW.PRESENT)]);
  grade(k10b.status === 1 && k10b.fails.some((l) => l.includes("only planned CRM records changed") && l.includes(`engagement #${E.OTC}`)),
    "K10b the same, with engagement 18 also changed outside handover.deliveryCheck: FAIL naming it", `exit ${k10b.status}`);
  grade(/^INFO {2}completed one-time engagements that show "Finished, no follow-up yet".*: #3, #18, #24$/m.test(k0.out),
    "K11 the final check shows, as INFO, the completed one-time engagements with the follow-up cue (3, 18, 24): not a figure, not graded");

  // ══ the ports ══════════════════════════════════════════════════════════════════════════════════════
  await new Promise((r) => mockServer.close(() => r())); mockUp = false;
  await sleep(300);
  const free = [];
  for (const p of Object.values(PORTS)) free.push(`${p} ${(await portFree(p)) ? "free" : "TAKEN"}`);
  check("every port this file used is free again (127.0.0.1, 0.0.0.0 and ::)", Object.values(PORTS).map((p) => `${p} free`), free);
  exitCode = failed ? 1 : 0;
} catch (e) {
  if (e instanceof Emitted) exitCode = 0;
  else {
    console.error(`${e instanceof CouldNotRun ? "COULD NOT RUN" : "HARNESS ERROR"}: ${e instanceof CouldNotRun ? e.message : e?.stack || e}`);
    exitCode = 2;
  }
} finally {
  await cleanup();
  await sleep(300);
  try { fs.rmSync(SCRATCH, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {}
  if (EMIT_DIR) console.log(`crm-clean-start --emit-synthetic: ${exitCode === 0 ? "emitted" : "NOT emitted"}`);
  else console.log(`crm-clean-start: ${passed} PASS, ${failed} FAIL`);
  process.exit(exitCode || (failed ? 1 : 0));
}
