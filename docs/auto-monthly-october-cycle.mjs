// TICKET 1800 (ITEM 6) — THE OCTOBER CYCLE of the seven VAT clients, on the automatic monthly job, with Odoo mocked.
//
// QUESTION. When AUTO_MONTHLY_ENGAGEMENTS_ENABLED=true and the host's clock passes 2026-10-01T00:00:00Z, does the
// automatic job create exactly October's 19 template tasks for each of the seven VAT rows, and nothing else? And
// do the three defects of the diagnosis stay fixed: D1 (the preflight can check a restored `true`), D2 (two
// automatic runs cannot overlap), D3 (the automatic job leaves months already generated alone)?
//
// HOW. The tree under test (OCT_APP; default: the repo holding this file) is booted as
// `node --import docs/lib/harness-clock-shift.mjs server/index.js` with TZ=UTC and HARNESS_NOW=<instant>, so the
// server's `new Date()` and `Date.now()` start at that instant (the harness derives the month from the same
// instant). The flag comes ONLY from a scratch .env holding exactly `AUTO_MONTHLY_ENGAGEMENTS_ENABLED=<v>`, reached
// through DOTENV_CONFIG_PATH; the child environment never carries the key (that would be a source conflict and the
// job would stay disabled). Odoo is a recording loopback mock; axios traffic to any other host hits a proxy trap.
//
// FIXTURE (synthetic, shaped like the live rows; no real name, email or client):
//   · rows 4-10: leadId null, positive clientId, service "VAT Return", retainer, monthly, termStart 2026-07,
//     12 months, closingOffsetDays 7, projectId 904-910, managerId 77, companyId 1, generatedPeriods Jul-Sep, active;
//   · row 3: a CRM delivery row (origin "crm"), active, project 7777, a monthly retainer with NOTHING generated, so
//     only the CRM gate (handover writes off) keeps the job off it: if that gate failed, the job would create four
//     months of tasks in project 7777;
//   · the VAT Return template in its live shape, produced by booting OCT_APP once on an empty DATA_DIR (6 stages,
//     19 tasks, asserted); manager 77's default assignment template maps the first stage to user 4242;
//   · the recovery pair as production holds it: `[]` and `{ version: 1, initialized: true }`;
//   · the mock holds each project, all 12 milestones (Jul 2026-Jun 2027) and the complete 19-task batches for Jul,
//     Aug and Sep of every VAT row.
//
// SCENARIOS and ROWS (every row PASS/FAIL; a hold released by its bound instead of an event is COULD NOT LOOK):
//   PF1-PF3  the tree's own preflight on the flag-true file: --expect=true PASSES; no option FAILS; --expect=false FAILS.
//   MAIN     clock 2026-10-01T00:00:30Z, flag true. M0 ports free and the server answering is this run's; M1 the
//            configuration line; M2 the scheduler line names 2026-10-01T09:00:00.000Z (the clock shift took); M3 the
//            write-gate verdict; M4 the startup run completed; M5 exactly 19 creates per row on its October milestone,
//            names, stages, deadlines and assignees as the template says; M6 nothing else created; M7 the CRM row's
//            project untouched; M8 generatedPeriods Jul-Oct and lastRun; M9 seven "Oct 2026 tasks are ready" notices;
//            M10 a clean journal; M11 the lazy trigger (GET /data) RUNS and creates nothing; M12 the daily-run path
//            (POST /notifications/scan-overdue) RUNS and creates nothing; M13 still seven notices; M14 the mock
//            evaluated every domain and nothing left loopback.
//   CLOCK    control, clock 2026-09-30T23:59:00Z: C1-C3, zero creates.
//   FLAG     control, flag false: F1-F2, zero creates, engagements.json byte-identical.
//   D2       the mock HOLDS task creates; when the first is held the harness calls GET /data (the lazy trigger) and
//            releases on an EVENT, never on the line D2b grades: a second create arriving while the first is held (a
//            second run creating the same tasks), or GET /data answered with no second run started. D2a-D2c.
//   D3       row 4 has one September task moved to another template stage; row 5's September is partial (10 of 19)
//            and not generated. D3a-D3d, and D3e: a manual full materialize of row 4 still reconciles September
//            (the manual route is unchanged by D3).
//   CRM      (round 8 on the automatic job) clock 2026-10-01T00:00:30Z, flag true, and CRM_HANDOVER_ODOO_WRITES=on from
//            the same scratch .env; a CRM store whose engagements name their delivery rows. Row 3's project 7777 is
//            present; row 11's 7711 no longer exists; row 12's 7712 is archived; the read of row 13's 7713 answers a
//            JSON-RPC error; row 14's 7714 no longer exists and its CRM engagement names another row. K1-K9: the one
//            read per row; row 3 materialized; rows 11-14 never fed; the check recorded for 11 and 12 only (System);
//            a second run records nothing again; the journal says why each row was skipped.
//            L1-L4: the CRM store unavailable (its file is not JSON): CRM rows 3 and 11 are skipped unread; the store
//            back on the same DATA_DIR, row 3 catches up Jul-Oct once, and a further run creates nothing.
// A job run is COMPLETE when the mock sees its last Odoo call: the search_read of row 10's "Jun 2027 — Monthly
// Closing" (the last future month of the last row). Every create of a run happens before it.
//
// SAFETY. Dev machine only. Ports: API 6096, mock 6098, proxy trap 6099 (OCT_API_PORT, OCT_ODOO_PORT,
// OCT_TRAP_PORT). Each must be free before use; the server answering must accept this run's random password. The
// harness refuses to start when something listens on 127.0.0.1:8069 (a loopback Odoo: possibly the production
// host, where 127.0.0.1 IS production Odoo), or when OCT_APP holds a .env.
//
// Run:  node docs/auto-monthly-october-cycle.mjs            (base first: OCT_APP=<base tree>)
// Env:  OCT_APP, OCT_TMP (scratch parent), OCT_OUT (write rows as JSON), OCT_KEEP=1, OCT_ONLY=main,clock,flag,d2,d3,crm
// Exit: 0 every row passes · 1 a row fails · 2 could not look.
import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(process.env.OCT_APP || path.join(HERE, ".."));
const PRELOAD = path.join(HERE, "lib", "harness-clock-shift.mjs");
const PORT = { api: Number(process.env.OCT_API_PORT || 6096), odoo: Number(process.env.OCT_ODOO_PORT || 6098), trap: Number(process.env.OCT_TRAP_PORT || 6099) };
const KEEP = process.env.OCT_KEEP === "1";
const ONLY = process.env.OCT_ONLY ? new Set(process.env.OCT_ONLY.split(",").map((s) => s.trim()).filter(Boolean)) : null;
const want = (key) => !ONLY || ONLY.has(key);

const rows = [];
const live = new Set();
let SCRATCH = null; let exiting = false;
function finish(code) {
  if (exiting) return; exiting = true;
  for (const x of live) { try { x.kill ? x.kill() : x.close(); } catch {} }
  if (process.env.OCT_OUT) { try { fs.writeFileSync(process.env.OCT_OUT, JSON.stringify({ app: APP, code, rows }, null, 1)); } catch {} }
  if (SCRATCH) {
    if (KEEP) console.log(`scratch kept: ${SCRATCH}`);
    else { try { fs.rmSync(SCRATCH, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {} }
  }
  process.exit(code);
}
function couldNotLook(msg, extra = "") { console.error(`COULD NOT LOOK: ${msg}`); if (extra) console.error(extra); finish(2); }
process.on("uncaughtException", (e) => couldNotLook(String(e?.stack || e)));
process.on("unhandledRejection", (e) => couldNotLook(String(e?.stack || e)));
const J = (v) => JSON.stringify(v === undefined ? null : v);
const cap = (s, n = 300) => { const t = String(s).replace(/\r?\n/g, "\\n"); return t.length > n ? `${t.slice(0, n)}…` : t; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function row(id, name, ok, detail = "", { inconclusive = false } = {}) {
  rows.push({ id, name, ok: Boolean(ok) && !inconclusive, inconclusive, detail });
  console.log(`${inconclusive ? "COULD NOT LOOK" : ok ? "PASS" : "FAIL"}  ${id}  ${name}${detail ? ` — ${cap(detail, 600)}` : ""}`);
}
// Polls an EVENT (a condition on recorded state) every 50 ms, bounded. The bound is a failure, never a pass.
async function waitFor(pred, boundMs) {
  const end = Date.now() + boundMs;
  while (Date.now() < end) { if (pred()) return true; await sleep(50); }
  return Boolean(pred());
}

// ── ports: free before use, and the loopback-Odoo refusal ─────────────────────────────────────────────
const accepts = (host, port) => new Promise((resolve) => {
  const s = net.connect({ host, port });
  const done = (v) => { try { s.destroy(); } catch {} resolve(v); };
  s.once("connect", () => done(true)); s.once("error", () => done(false)); s.setTimeout(1500, () => done(false));
});
const bindable = (port) => new Promise((resolve) => {
  const probe = net.createServer(); probe.once("error", () => resolve(false));
  probe.listen(port, () => probe.close(() => resolve(true)));   // no host: the dual-stack bind server/index.js makes
});
async function portFree(port) { return !(await accepts("127.0.0.1", port)) && !(await accepts("::1", port)) && (await bindable(port)); }
if (await accepts("127.0.0.1", 8069)) couldNotLook("something listens on 127.0.0.1:8069 (a loopback Odoo). This may be the production host, where 127.0.0.1 is production Odoo. Run this harness on a dev machine only.");
for (const [name, port] of Object.entries(PORT)) if (!(await portFree(port))) couldNotLook(`port ${port} (${name}) is in use. This harness uses only its own ports; stop what holds it or set OCT_${name.toUpperCase()}_PORT.`);
if (!fs.existsSync(path.join(APP, "server", "index.js"))) couldNotLook(`no server/index.js under ${APP}`);
if (fs.existsSync(path.join(APP, ".env"))) couldNotLook(`a .env file exists at ${path.join(APP, ".env")}. STOPPING: nothing here may load a real environment file.`);
if (!fs.existsSync(PRELOAD)) couldNotLook(`the clock preload is missing: ${PRELOAD}`);
SCRATCH = fs.mkdtempSync(path.join(process.env.OCT_TMP || os.tmpdir(), "kozman-oct-cycle-"));

// ── the proxy trap ──────────────────────────────────────────────────────────────────────────────────
const trapped = [];
const trap = http.createServer((req, res) => { trapped.push(`${req.method} ${req.url}`); res.writeHead(502); res.end("harness proxy trap"); });
trap.on("connect", (req, socket) => { trapped.push(`CONNECT ${req.url}`); try { socket.end("HTTP/1.1 502 Bad Gateway\r\n\r\n"); } catch {} });
await new Promise((resolve) => { trap.once("error", (e) => couldNotLook(`proxy trap on ${PORT.trap}: ${e.message}`)); trap.listen(PORT.trap, "127.0.0.1", resolve); });
live.add(trap);
const TRAP_URL = `http://127.0.0.1:${PORT.trap}`;

// ── periods: the server's own formulas (ymLabel, closingName, closingDeadline) ─────────────────────────
const ymAdd = (ym, n) => { const [y, m] = String(ym).split("-").map(Number); const d = new Date(Date.UTC(y, (m - 1) + n, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };
const ymLabel = (ym) => { const [y, m] = String(ym).split("-").map(Number); return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }); };
const closingName = (ym) => `${ymLabel(ym)} — Monthly Closing`;
const closingDeadline = (ym, off) => { const [y, m] = String(ym).split("-").map(Number); const d = new Date(Date.UTC(y, m, 0)); d.setUTCDate(d.getUTCDate() + off); return d.toISOString().slice(0, 10); };
const BADGE = { document: "📎", message: "💬", either: "💬📎" };
const OCT_NOW = "2026-10-01T00:00:30Z";
const SEP_NOW = "2026-09-30T23:59:00Z";
const monthOf = (iso) => iso.slice(0, 7);   // TZ=UTC in the child, so the host month is the UTC month of the instant
const TERM_START = "2026-07";
const PERIODS = Array.from({ length: 12 }, (_, i) => ymAdd(TERM_START, i));
const [JUL, AUG, SEP, OCT] = PERIODS;
const LAST = PERIODS[PERIODS.length - 1];
if (monthOf(OCT_NOW) !== OCT || monthOf(SEP_NOW) !== SEP) couldNotLook("the harness's own months do not line up with its instants");

// ── fixture ─────────────────────────────────────────────────────────────────────────────────────────
const PW = `OctCycle-${crypto.randomBytes(9).toString("hex")}!`;
const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const ADMIN = { id: 1, name: "Harness Administrator", email: "admin@oct-cycle.fixture.test", role: "Administrator", position: "Administrator", roleKey: "admin",
  allowedPages: null, clientId: null, capabilities: [], capabilityOverrides: { allow: [], deny: [] }, status: "active", createdAt: "2026-06-25T09:00:00.000Z", invitedBy: "october-cycle harness" };
const ROLES_FIXTURE = [path.join(HERE, "fixtures", "settings-admin-only-live-roles-2026-09-19.json"), path.join(APP, "docs", "fixtures", "settings-admin-only-live-roles-2026-09-19.json")].find((p) => fs.existsSync(p));
const ROW_IDS = [4, 5, 6, 7, 8, 9, 10];
const MANAGER = 77; const ASSIGNEE = 4242; const CRM_PROJECT = 7777;
const vatRow = (id, generated = [JUL, AUG, SEP]) => ({
  id, leadId: null, clientName: `Fixture Client ${id}`, clientId: 7300 + id, service: "VAT Return", managerId: MANAGER, companyId: 1,
  type: "retainer", cadence: "monthly", termStart: TERM_START, durationMonths: 12, durationConfirmed: true, ongoing: false,
  closingOffsetDays: 7, projectId: 900 + id, generatedPeriods: [...generated], status: "active",
  createdAt: "2026-06-25T09:00:00.000Z", lastRun: "2026-09-01",
});
const crmRow = (templateId) => ({
  id: 3, origin: "crm", crmEngagementId: 3, leadId: null, clientName: "Fixture CRM Client", clientId: 7303, service: "VAT Return", templateId,
  managerId: MANAGER, projectManagerAccountId: 1, companyId: 1, type: "retainer", cadence: "monthly", termStart: TERM_START, durationMonths: 12,
  durationConfirmed: true, ongoing: false, closingOffsetDays: 7, projectId: CRM_PROJECT, generatedPeriods: [], status: "active",
  createdAt: "2026-09-24T23:39:15.000Z", lastRun: null, projectMarker: "fixture-crm-delivery-3",
});
function makeDataDir(tag, { templates, engagements, named } = {}) {
  const root = path.join(SCRATCH, tag);
  const data = path.join(root, "data"); const sessions = path.join(root, "sessions");
  fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(sessions, { recursive: true });
  fs.writeFileSync(path.join(data, "accounts.json"), JSON.stringify([{ ...ADMIN, passwordHash: hash(PW) }], null, 1));
  if (ROLES_FIXTURE) fs.copyFileSync(ROLES_FIXTURE, path.join(data, "roles.json"));
  fs.writeFileSync(path.join(data, "account-sequence.json"), JSON.stringify({ highWater: 1 }));
  fs.writeFileSync(path.join(data, "engagement-project-recovery.json"), JSON.stringify([], null, 2));
  fs.writeFileSync(path.join(data, "engagement-project-recovery-state.json"), JSON.stringify({ version: 1, initialized: true }, null, 2));
  if (templates !== undefined) fs.writeFileSync(path.join(data, "service-templates.json"), JSON.stringify(templates, null, 2));
  if (engagements !== undefined) fs.writeFileSync(path.join(data, "engagements.json"), JSON.stringify(engagements, null, 2));
  if (named !== undefined) fs.writeFileSync(path.join(data, "named-templates.json"), JSON.stringify(named, null, 2));
  return { root, data, sessions };
}
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };

// ── the recording loopback Odoo mock: ONE server on PORT.odoo, its state swapped per scenario ───────────
const mock = { st: null, calls: [], hold: null };
function evalLeaf(st, rec, leaf) {
  if (!Array.isArray(leaf) || leaf.length !== 3) { st.unknown.push(`leaf ${J(leaf)}`); return false; }
  const [field, op, value] = leaf;
  if (typeof field !== "string" || field.includes(".")) { st.unknown.push(`field ${field}`); return false; }
  const raw = rec[field];
  const many = Array.isArray(raw) && raw.every((x) => typeof x === "number") && field.endsWith("_ids");
  const v = Array.isArray(raw) && !many ? raw[0] : raw === undefined ? false : raw;
  const same = (a, b) => a === b || (typeof b === "number" && Number(a) === b) || (b === false && (a === false || a == null));
  const cmp = (a, b) => (a === false || a == null ? null : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
  switch (op) {
    case "=": return many ? raw.includes(value) : same(v, value);
    case "!=": return !same(v, value);
    case "in": return Array.isArray(value) && (many ? raw.some((x) => value.includes(x)) : value.some((x) => same(v, x)));
    case "not in": return Array.isArray(value) && !value.some((x) => same(v, x));
    case "ilike": return String(Array.isArray(raw) ? raw[1] : raw ?? "").toLowerCase().includes(String(value).toLowerCase());
    case "<": { const c = cmp(v, value); return c !== null && c < 0; }
    case "<=": { const c = cmp(v, value); return c !== null && c <= 0; }
    case ">": { const c = cmp(v, value); return c !== null && c > 0; }
    case ">=": { const c = cmp(v, value); return c !== null && c >= 0; }
    default: st.unknown.push(`operator ${J(op)}`); return false;
  }
}
function evalDomain(st, rec, domain) {
  const terms = Array.isArray(domain) ? domain : [];
  let i = 0;
  const parse = () => { const t = terms[i++]; if (t === "&") { const a = parse(); const b = parse(); return a && b; } if (t === "|") { const a = parse(); const b = parse(); return a || b; } if (t === "!") return !parse(); return evalLeaf(st, rec, t); };
  let ok = true; while (i < terms.length) { const r = parse(); ok = ok && r; }
  return ok;
}
const MANY2ONE = { project_id: "project.project", milestone_id: "project.milestone", stage_id: "project.task.type" };
function mockExecute(st, model, method, args, kwargs) {
  const rowsOf = st.tables[model];
  // CRM scenario: one project whose read answers a JSON-RPC error (crmDeliveryProjectState's "unreadable").
  if (st.unreadableProject && model === "project.project" && method === "read"
    && (Array.isArray(args?.[0]) ? args[0] : [args?.[0]]).map(Number).includes(st.unreadableProject)) throw new Error("Harness mock: this project could not be read.");
  if (method === "fields_get") {
    const sample = rowsOf && rowsOf[0] ? rowsOf[0] : {};
    return Object.fromEntries(Object.keys(sample).map((k) => [k, { string: k, type: Array.isArray(sample[k]) ? (k.endsWith("_ids") ? "many2many" : "many2one") : typeof sample[k] === "number" ? "integer" : typeof sample[k] === "boolean" ? "boolean" : "char" }]));
  }
  if (method === "create") {
    const values = Array.isArray(args?.[0]) ? args[0][0] : args?.[0] || {};
    const id = ++st.next;
    if (rowsOf) {
      const rec = { id, ...values };
      for (const [k, refModel] of Object.entries(MANY2ONE)) {
        if (typeof rec[k] !== "number") continue;
        const ref = (st.tables[refModel] || []).find((x) => x.id === rec[k]);
        rec[k] = [rec[k], ref && typeof ref.name === "string" ? ref.name : `#${rec[k]}`];
      }
      rowsOf.push(rec);
    }
    return id;
  }
  if (["write", "unlink", "message_post"].includes(method)) return true;
  if (!rowsOf) return method === "search_count" ? 0 : [];
  const fields = Array.isArray(kwargs?.fields) ? kwargs.fields : null;
  const project = (r) => (fields ? Object.fromEntries([["id", r.id], ...fields.map((f) => [f, f in r ? r[f] : false])]) : { ...r });
  // `read` takes ids, not a domain: answered before any domain is evaluated.
  if (method === "read") { const ids = (Array.isArray(args?.[0]) ? args[0] : [args?.[0]]).map(Number); return rowsOf.filter((r) => ids.includes(r.id)).map(project); }
  const domain = Array.isArray(args?.[0]) ? args[0] : (kwargs?.domain || []);
  const matching = rowsOf.filter((r) => evalDomain(st, r, domain));
  const limit = Number(kwargs?.limit) || 0;
  const page = limit ? matching.slice(0, limit) : matching;
  if (method === "search_read") return page.map(project);
  if (method === "search") return page.map((r) => r.id);
  if (method === "search_count") return matching.length;
  st.unknown.push(`method ${model}.${method}`);
  return [];
}
const odoo = http.createServer((req, res) => {
  let raw = ""; req.on("data", (d) => (raw += d));
  req.on("end", () => {
    let id = 1;
    const reply = (payload) => { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ jsonrpc: "2.0", id, ...payload })); };
    try {
      const { params, id: rid } = JSON.parse(raw || "{}"); id = rid ?? 1;
      const st = mock.st;
      if (!st) { reply({ error: { code: 200, message: "harness mock has no state" } }); return; }
      if (params?.service === "common") {
        mock.calls.push({ at: Date.now(), service: "common", method: params.method });
        reply({ result: params.method === "version" ? { server_version: "17.0" } : 2 });
        return;
      }
      if (params?.service === "object" && params.method === "execute_kw") {
        const [db, uid, , model, method, args = [], kwargs = {}] = params.args || [];
        const call = { at: Date.now(), service: "object", db, uid, model, method, args, kwargs };
        mock.calls.push(call);
        const run = () => { try { reply({ result: mockExecute(st, model, method, args, kwargs) }); } catch (e) { reply({ error: { code: 200, message: "harness mock error", data: { message: String(e?.message || e) } } }); } };
        // D2: while a hold is armed, a project.task create is neither stored nor answered until the harness releases it.
        if (mock.hold && mock.hold.armed && model === "project.task" && method === "create") { call.held = true; mock.hold.pending.push(run); return; }
        run();
        return;
      }
      mock.calls.push({ at: Date.now(), service: params?.service, method: params?.method });
      reply({ result: true });
    } catch (e) { reply({ error: { code: 200, message: "harness mock error", data: { message: String(e?.message || e) } } }); }
  });
});
await new Promise((resolve) => { odoo.once("error", (e) => couldNotLook(`Odoo mock on ${PORT.odoo}: ${e.message}`)); odoo.listen(PORT.odoo, "127.0.0.1", resolve); });
live.add(odoo);
const ODOO_URL_VALUE = loopbackOdooUrl(`http://127.0.0.1:${PORT.odoo}`);
function releaseHold(reason) {
  const h = mock.hold; if (!h || !h.armed) return;
  h.armed = false; h.releasedBy = reason; h.releasedAt = Date.now();
  for (const run of h.pending.splice(0)) run();
}

// ── one server ──────────────────────────────────────────────────────────────────────────────────────
function childEnv(dir, envFile, now) {
  const env = {};
  for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "windir", "WINDIR", "ComSpec", "COMSPEC", "PATHEXT", "SystemDrive", "SYSTEMDRIVE",
    "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "OS", "HOME"]) {
    if (process.env[k] !== undefined) env[k] = process.env[k];
  }
  const tmp = path.join(SCRATCH, "tmp"); fs.mkdirSync(tmp, { recursive: true });
  Object.assign(env, {
    NODE_ENV: "development", TZ: "UTC", DATA_DIR: dir.data, SESSION_DIR: dir.sessions, API_PORT: String(PORT.api), DOTENV_CONFIG_PATH: envFile,
    ODOO_URL: loopbackOdooUrl(ODOO_URL_VALUE), ODOO_DB: "kozmandb", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
    SESSION_SECRET: `oct-cycle-${crypto.randomBytes(8).toString("hex")}`, ADMIN_EMAIL: "", ADMIN_PASSWORD: "", APP_BASE_URL: "https://oct-cycle.fixture.test",
    AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
    AZURE_CLIENT_SECRET: "harness-dummy", AZURE_REDIRECT_URI: `http://127.0.0.1:${PORT.api}/auth/callback`,
    UID1723_KOZMAN_COMPANY_ID: "1", UID1723_BENCHMARK_COMPANY_ID: "2",
    HTTP_PROXY: TRAP_URL, HTTPS_PROXY: TRAP_URL, http_proxy: TRAP_URL, https_proxy: TRAP_URL, NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost", NODE_USE_ENV_PROXY: "1",
    TMP: tmp, TEMP: tmp, TMPDIR: tmp,
  });
  if (now) env.HARNESS_NOW = now;
  if ("AUTO_MONTHLY_ENGAGEMENTS_ENABLED" in env || "CRM_HANDOVER_ODOO_WRITES" in env) couldNotLook("the child environment carries a flag it must not");
  if (new URL(env.ODOO_URL).hostname !== "127.0.0.1") couldNotLook("ODOO_URL is not loopback");
  return env;
}
function httpReq(method, url, headers, bodyText, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: PORT.api, method, path: url, headers, agent: false }, (res) => {
      const chunks = []; res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`timeout ${method} ${url}`)));
    if (bodyText !== undefined) req.write(bodyText);
    req.end();
  });
}
// Boots OCT_APP; returns the handle and whether the server answering is provably this run's.
// `envLines`: further lines of the scratch .env (the CRM scenario's CRM_HANDOVER_ODOO_WRITES=on), never the child env.
async function boot(dir, { flag, now, label, envLines = [] }) {
  if (!(await portFree(PORT.api))) couldNotLook(`${label}: port ${PORT.api} is not free before boot`);
  const envFile = path.join(dir.root, "runtime.env");
  if (flag === null) fs.rmSync(envFile, { force: true }); else fs.writeFileSync(envFile, [`AUTO_MONTHLY_ENGAGEMENTS_ENABLED=${flag}`, ...envLines].join("\n") + "\n");
  const proc = spawn(process.execPath, ["--import", pathToFileURL(PRELOAD).href, "server/index.js"], { cwd: APP, env: childEnv(dir, envFile, now), stdio: ["ignore", "pipe", "pipe"] });
  live.add(proc);
  const h = { proc, logs: "", exited: false, exitCode: null, bootAt: Date.now(), envFile };
  proc.stdout.on("data", (d) => (h.logs += d)); proc.stderr.on("data", (d) => (h.logs += d));
  proc.on("exit", (c) => { h.exited = true; h.exitCode = c; live.delete(proc); });
  const upBy = Date.now() + 60000; let up = false;
  while (!up && Date.now() < upBy && !h.exited) {
    if (h.logs.includes(`running on http://localhost:${PORT.api}`)) {
      try { const r = await httpReq("GET", "/integrations/odoo/me", {}, undefined, 2000); if (r.status === 401 || r.status === 200) up = true; } catch {}
    }
    if (!up) await sleep(100);
  }
  if (!up) couldNotLook(`${label}: the server did not come up${h.exited ? ` (exit ${h.exitCode})` : ""}`, h.logs.split(/\r?\n/).slice(-25).join("\n"));
  const text = JSON.stringify({ email: ADMIN.email, password: PW });
  const s = await httpReq("POST", "/integrations/odoo/signin", { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text) }, text);
  h.cookie = ([].concat(s.headers?.["set-cookie"] || [])[0] || "").split(";")[0];
  h.mine = s.status === 200 && Boolean(h.cookie) && !h.exited && !/failed to start/i.test(h.logs);
  h.mineDetail = `sign-in ${s.status} with this run's password, log names :${PORT.api}, ${h.exited ? "EXITED" : "alive"}, ${/failed to start/i.test(h.logs) ? "'failed to start' LOGGED" : "no 'failed to start'"}`;
  if (!h.mine) couldNotLook(`${label}: the server on :${PORT.api} is not provably this run's (${h.mineDetail})`, h.logs.split(/\r?\n/).slice(-25).join("\n"));
  return h;
}
async function stop(h) {
  if (!h) return;
  if (!h.exited) { h.proc.kill(); await waitFor(() => h.exited, 10000); }
  if (!h.exited) couldNotLook("a server did not exit");
  let freed = false;
  for (let i = 0; i < 100 && !freed; i++) { freed = await portFree(PORT.api); if (!freed) await sleep(100); }
  if (!freed) couldNotLook(`port ${PORT.api} stayed busy after the server exited`);
}
async function api(h, method, url, body, timeoutMs) {
  const headers = { Cookie: h.cookie }; let text;
  if (body !== undefined) { text = JSON.stringify(body); headers["Content-Type"] = "application/json"; headers["Content-Length"] = Buffer.byteLength(text); }
  const r = await httpReq(method, url, headers, text, timeoutMs);
  let json = null; try { json = JSON.parse(r.text); } catch {}
  return { status: r.status, json };
}
async function quiet(quietMs, maxMs) {
  const start = Date.now(); let n = mock.calls.length; let since = Date.now();
  while (Date.now() - start < maxMs) { await sleep(100); if (mock.calls.length !== n) { n = mock.calls.length; since = Date.now(); } if (Date.now() - since >= quietMs) return true; }
  return false;
}
const logLines = (h, re) => h.logs.split(/\r?\n/).filter((l) => re.test(l));

// ── 1. the template, in the tree's own live shape ──────────────────────────────────────────────────
let TEMPLATES;
{
  const dir = makeDataDir("template-seed", {});
  mock.st = { tables: {}, next: 40000, unknown: [] }; mock.calls = []; mock.hold = null;
  const h = await boot(dir, { flag: null, now: null, label: "template seed" });
  await sleep(500);
  await stop(h);
  const list = readJson(path.join(dir.data, "service-templates.json"));
  if (!Array.isArray(list) || list.length !== 1 || list[0]?.name !== "VAT Return") couldNotLook(`the seed boot did not write one "VAT Return" template: ${cap(J(list), 200)}`);
  const t = list[0];
  const stages = Object.keys(t.stages || {}); const tasks = Object.values(t.stages || {}).reduce((n, a) => n + (Array.isArray(a) ? a.length : 0), 0);
  console.log(`TEMPLATE  "${t.name}" from booting ${APP} on an empty DATA_DIR: ${stages.length} stages, ${tasks} tasks, id ${t.id ? J(t.id) : "absent"}`);
  if (stages.length !== 6 || tasks !== 19) couldNotLook("the seeded template is not the live shape (6 stages, 19 tasks)");
  TEMPLATES = list;
}
const TEMPLATE = TEMPLATES[0];
const STAGES = Object.keys(TEMPLATE.stages);
const FIRST_STAGE = STAGES[0];
const EXPECTED = [];   // [{ stage, name }] in template order
for (const [stage, list] of Object.entries(TEMPLATE.stages)) for (const t of list) {
  const task = typeof t === "string" ? { name: t, requires: "message" } : t;
  EXPECTED.push({ stage, name: `${BADGE[task.requires] || BADGE.message} ${task.name}` });
}
const NAMED = [{ id: 1, name: "Fixture Assignment For Manager 77", stages: { [FIRST_STAGE]: ASSIGNEE }, defaultForManagerId: MANAGER, createdAt: "2026-06-25T09:00:00.000Z" }];
const CRM_ROW = crmRow(TEMPLATE.id || null);

// Mock state for a scenario. `taskMonths(rowId)` lists the months whose batch exists; `tweak(tables)` edits it.
const PROJECT_IDS = [...ROW_IDS.map((id) => 900 + id), CRM_PROJECT];
const milestoneId = (projectId, ym) => 20000 + PROJECT_IDS.indexOf(projectId) * 100 + PERIODS.indexOf(ym);
function freshState({ taskMonths = () => [JUL, AUG, SEP], tweak = null } = {}) {
  const types = STAGES.map((name, i) => ({ id: 501 + i, name, project_ids: [...PROJECT_IDS] }));
  const pname = (pid) => (pid === CRM_PROJECT ? "Fixture CRM Client — VAT Return" : `Fixture Client ${pid - 900} — VAT Return`);
  const projects = PROJECT_IDS.map((pid) => ({ id: pid, name: pname(pid), partner_id: [pid === CRM_PROJECT ? 7303 : 7300 + (pid - 900), pname(pid)], active: true, company_id: [1, "Fixture Firm"], user_id: [MANAGER, "Fixture Manager"] }));
  const milestones = []; const tasks = []; let tid = 30000;
  for (const pid of PROJECT_IDS) {
    PERIODS.forEach((ym, k) => {
      const m = { id: milestoneId(pid, ym), name: closingName(ym), project_id: [pid, pname(pid)], deadline: closingDeadline(ym, 7), is_reached: false, sequence: k * 10 };
      milestones.push(m);
      if (pid === CRM_PROJECT || !taskMonths(pid - 900).includes(ym)) return;
      for (const e of EXPECTED) {
        const type = types.find((t) => t.name === e.stage);
        tasks.push({ id: ++tid, name: e.name, stage_id: [type.id, e.stage], milestone_id: [m.id, m.name], project_id: [pid, pname(pid)], user_ids: [], state: "01_in_progress", date_deadline: closingDeadline(ym, 0) });
      }
    });
  }
  const tables = { "project.project": projects, "project.milestone": milestones, "project.task": tasks, "project.task.type": types };
  if (tweak) tweak(tables);
  return { tables, next: 40000, unknown: [] };
}
const argsText = (c) => J([c.args, c.kwargs]);
const carries = (c, n) => new RegExp(`(?<![\\d.])${n}(?![\\d.])`).test(argsText(c));
const createsOf = (calls, model = "project.task") => calls.filter((c) => c.model === model && c.method === "create").map((c) => ({ call: c, v: (Array.isArray(c.args?.[0]) ? c.args[0][0] : c.args?.[0]) || {} }));
const isMarker = (c) => c.model === "project.milestone" && c.method === "search_read" && J(c.args?.[0]).includes(J(["project_id", "=", 910])) && J(c.args?.[0]).includes(J(["name", "=", closingName(LAST)]));
const markers = () => mock.calls.filter(isMarker).length;
const engagementsOf = (dir) => readJson(path.join(dir.data, "engagements.json")) || [];
const noticesOf = (dir, type = "engagement_period") => (readJson(path.join(dir.data, "notifications.json")) || []).filter((n) => n?.type === type);
const multiset = (list) => J([...list].sort());
function checkOctoberCreates(calls, ids = ROW_IDS) {
  const creates = createsOf(calls);
  const bad = [];
  for (const id of ids) {
    const pid = 900 + id; const mid = milestoneId(pid, OCT);
    const mine = creates.filter((x) => x.v.project_id === pid && x.v.milestone_id === mid);
    const problems = [];
    if (mine.length !== 19) problems.push(`${mine.length} creates on its Oct milestone`);
    if (multiset(mine.map((x) => x.v.name)) !== multiset(EXPECTED.map((e) => e.name))) problems.push("names differ from the template");
    for (const x of mine) {
      const e = EXPECTED.find((y) => y.name === x.v.name);
      const stageId = e ? 501 + STAGES.indexOf(e.stage) : null;
      if (x.v.stage_id !== stageId) problems.push(`"${x.v.name}" stage ${x.v.stage_id} (want ${stageId})`);
      if (!(String(x.v.date_deadline) >= `${OCT}-01` && String(x.v.date_deadline) <= closingDeadline(OCT, 0))) problems.push(`"${x.v.name}" deadline ${x.v.date_deadline}`);
      const wantUsers = J([[6, 0, e && e.stage === FIRST_STAGE ? [ASSIGNEE] : []]]);
      if (J(x.v.user_ids) !== wantUsers) problems.push(`"${x.v.name}" user_ids ${J(x.v.user_ids)} (want ${wantUsers})`);
    }
    if (problems.length) bad.push(`#${id}: ${problems.slice(0, 4).join("; ")}`);
  }
  return bad;
}
const perRowOct = (calls) => ROW_IDS.map((id) => `#${id}=${createsOf(calls).filter((x) => x.v.project_id === 900 + id && x.v.milestone_id === milestoneId(900 + id, OCT)).length}`).join(" ");
const JOB_ERRORS = /startup trigger skipped|\[monthly-engagements\] skipped:|materialize failed|has (unexpected|duplicate) tasks|Monthly engagements run failed|monthly engagements run failed/;

// ── 2. PREFLIGHT rows: the tree's own preflight on the flag-true file ────────────────────────────────
function preflight(file, extra = []) {
  const env = { ...process.env }; delete env.AUTO_MONTHLY_ENGAGEMENTS_ENABLED;
  const r = spawnSync(process.execPath, [path.join(APP, "docs", "deploy-auto-monthly-preflight.mjs"), file, ...extra], { encoding: "utf8", env, timeout: 30000 });
  return { code: r.status, out: `${r.stdout || ""}${r.stderr || ""}`.trim() };
}
{
  const file = path.join(SCRATCH, "preflight-true.env");
  fs.writeFileSync(file, "AUTO_MONTHLY_ENGAGEMENTS_ENABLED=true\n");
  const t = preflight(file, ["--expect=true"]);
  row("PF1", "preflight --expect=true PASSES on exactly AUTO_MONTHLY_ENGAGEMENTS_ENABLED=true", t.code === 0 && /^AUTO MONTHLY PREFLIGHT: PASS — AUTO_MONTHLY_ENGAGEMENTS_ENABLED; state=enabled; source=environment-file\./.test(t.out), `exit ${t.code}: ${t.out}`);
  const n = preflight(file);
  row("PF2", "preflight with no option still FAILS on true (the deployment check is unchanged)", n.code === 1 && /PREFLIGHT: FAIL — AUTO_MONTHLY_ENGAGEMENTS_ENABLED; state=enabled/.test(n.out), `exit ${n.code}: ${n.out}`);
  const f = preflight(file, ["--expect=false"]);
  row("PF3", "preflight --expect=false FAILS on true", f.code === 1 && /PREFLIGHT: FAIL — AUTO_MONTHLY_ENGAGEMENTS_ENABLED; state=enabled/.test(f.out), `exit ${f.code}: ${f.out}`);
}

// ── 3. MAIN: the October cycle ─────────────────────────────────────────────────────────────────────
if (want("main")) {
  const dir = makeDataDir("main", { templates: TEMPLATES, engagements: [CRM_ROW, ...ROW_IDS.map((id) => vatRow(id))], named: NAMED });
  mock.st = freshState(); mock.calls = []; mock.hold = null;
  const h = await boot(dir, { flag: "true", now: OCT_NOW, label: "main" });
  row("M0", `ports ${PORT.api}/${PORT.odoo}/${PORT.trap} were free and the server answering is this run's`, h.mine, h.mineDetail);
  const cfg = logLines(h, /\[monthly-engagements\] configuration:/);
  row("M1", "exactly one 'configuration: AUTO_MONTHLY_ENGAGEMENTS_ENABLED; state=enabled; source=environment-file.'",
    cfg.length === 1 && cfg[0].includes("[monthly-engagements] configuration: AUTO_MONTHLY_ENGAGEMENTS_ENABLED; state=enabled; source=environment-file."), J(cfg));
  const sched = logLines(h, /\[scheduler\] Daily overdue scan scheduled for/);
  row("M2", "the scheduler names 2026-10-01T09:00:00.000Z (the clock shift and TZ=UTC took)", sched.length === 1 && sched[0].includes("scheduled for 2026-10-01T09:00:00.000Z"), `${J(sched)}; ${J(logLines(h, /\[harness-clock\]/))}`);
  const gate = logLines(h, /\[odoo-write-gate\]/);
  row("M3", "the write-gate verdict is PERMITTED (scheduled writes will run)", gate.length === 1 && /verdict=PERMITTED; scheduled writes will run\./.test(gate[0]), J(gate));
  const ran = await waitFor(() => markers() >= 1, 120000);
  const filed = ran && (await waitFor(() => ROW_IDS.every((id) => (engagementsOf(dir).find((e) => e.id === id)?.generatedPeriods || []).includes(OCT)), 30000));
  const noticed = ran && (await waitFor(() => noticesOf(dir).length >= 7, 30000));
  row("M4", "the startup run completed (its last Odoo call seen) and persisted", ran && filed && noticed, `completion events ${markers()}, October on every row in engagements.json: ${filed}, notices ${noticesOf(dir).length}`);
  const startupCalls = mock.calls.slice();
  const badOct = checkOctoberCreates(startupCalls);
  row("M5", "each row 4-10: exactly 19 task creates on its October milestone and project, template names, stages, deadlines in October, assignees per manager 77's default", badOct.length === 0, badOct.length ? badOct.join(" | ") : perRowOct(startupCalls));
  const allCreates = startupCalls.filter((c) => c.method === "create");
  const byModel = allCreates.reduce((o, c) => ({ ...o, [c.model]: (o[c.model] || 0) + 1 }), {});
  const pastIds = new Set(ROW_IDS.flatMap((id) => [JUL, AUG, SEP].map((ym) => milestoneId(900 + id, ym))));
  const onPast = createsOf(startupCalls).filter((x) => pastIds.has(x.v.milestone_id)).length;
  row("M6", "nothing else created: 0 project, 0 milestone, 0 stage creates, 0 task creates on Jul-Sep, 133 creates in all", allCreates.length === 133 && (byModel["project.task"] || 0) === 133 && onPast === 0, `creates by model ${J(byModel)}, on Jul-Sep ${onPast}`);
  // M7 (startup part), M8 and M9 grade the STARTUP run's result, before any other trigger can change it.
  const periodsOkIn = (engs) => ROW_IDS.map((id) => engs.find((e) => e.id === id)).every((e) => e && J(e.generatedPeriods) === J([JUL, AUG, SEP, OCT]) && e.lastRun === "2026-10-01" && e.status === "active");
  const periodsWord = (engs) => ROW_IDS.map((id) => { const e = engs.find((x) => x.id === id); return `#${id} ${J(e?.generatedPeriods)} ${e?.lastRun} ${e?.status}`; }).join(" | ");
  const engsStartup = engagementsOf(dir);
  row("M8", "rows 4-10 after the startup run: generatedPeriods Jul-Oct, lastRun 2026-10-01, still active", periodsOkIn(engsStartup), periodsWord(engsStartup));
  const wantMsgs = ROW_IDS.map((id) => `${ymLabel(OCT)} tasks are ready for Fixture Client ${id} — VAT Return`);
  const msgOk = (list) => list.length === 7 && wantMsgs.every((m) => list.filter((n) => String(n.message).includes(m)).length === 1);
  const notesStartup = noticesOf(dir);
  row("M9", "exactly 7 engagement_period notices, one per client: 'Oct 2026 tasks are ready for Fixture Client N — VAT Return'", msgOk(notesStartup), notesStartup.map((n) => n.message).join(" | "));
  const crmTouchedStartup = startupCalls.filter((c) => ["project.task", "project.milestone", "project.task.type"].includes(c.model) && carries(c, CRM_PROJECT));
  const lazy = await api(h, "GET", "/integrations/odoo/data");
  const lazyRan = await waitFor(() => markers() >= 2, 120000);
  await quiet(1000, 15000);
  const afterLazy = mock.calls.filter((c) => c.method === "create").length;
  row("M11", "GET /integrations/odoo/data: the lazy trigger RAN (a 2nd completion) and created nothing", lazy.status === 200 && lazyRan && logLines(h, /lazy dashboard trigger skipped/).length === 0 && afterLazy === 133,
    `GET ${lazy.status}, completion events ${markers()}, creates ${afterLazy}, lazy skip lines ${J(logLines(h, /lazy dashboard trigger skipped/))}`);
  const scan = await api(h, "POST", "/integrations/odoo/notifications/scan-overdue", {}, 120000);
  const afterScan = mock.calls.filter((c) => c.method === "create").length;
  row("M12", "POST /notifications/scan-overdue (the daily-run path): 200, the recurring run RAN (a 3rd completion) and created nothing", scan.status === 200 && markers() >= 3 && logLines(h, /recurring scheduler skipped/).length === 0 && afterScan === 133,
    `POST ${scan.status}, completion events ${markers()}, creates ${afterScan}, recurring skip lines ${J(logLines(h, /recurring scheduler skipped/))}`);
  await quiet(1000, 15000);
  const engs = engagementsOf(dir);
  const crmNow = engs.find((e) => e.id === 3);
  const crmWrites = mock.calls.filter((c) => ["create", "write", "unlink", "message_post"].includes(c.method) && carries(c, CRM_PROJECT));
  row("M7", `the CRM row's project ${CRM_PROJECT} is untouched (handover writes off) and the CRM row is unchanged`, crmTouchedStartup.length === 0 && crmWrites.length === 0 && J(crmNow) === J(CRM_ROW),
    `task/milestone/stage calls naming it in the startup run ${crmTouchedStartup.length}, write calls naming it ${crmWrites.length}, row ${J(crmNow) === J(CRM_ROW) ? "unchanged" : `CHANGED ${cap(J(crmNow), 200)}`}`);
  row("M13", "after the lazy and daily-run paths: still the same 7 notices and rows 4-10 still Jul-Oct", msgOk(noticesOf(dir)) && periodsOkIn(engs), `notices ${noticesOf(dir).length}; ${periodsWord(engs)}`);
  const errs = logLines(h, JOB_ERRORS);
  row("M10", "the journal is clean (no startup skip, no '[monthly-engagements] skipped:', no materialize failure, no unexpected/duplicate, no run failure)", errs.length === 0, J(errs));
  row("M14", "the mock evaluated every domain and nothing tried to leave loopback", mock.st.unknown.length === 0 && trapped.length === 0, `unknown ${J([...new Set(mock.st.unknown)])}, trapped ${J(trapped)}`);
  await stop(h);
}

// ── 4. CONTROL: one minute before October ───────────────────────────────────────────────────────────
if (want("clock")) {
  const dir = makeDataDir("clock", { templates: TEMPLATES, engagements: [CRM_ROW, ...ROW_IDS.map((id) => vatRow(id))], named: NAMED });
  mock.st = freshState(); mock.calls = []; mock.hold = null;
  const h = await boot(dir, { flag: "true", now: SEP_NOW, label: "clock control" });
  const sched = logLines(h, /\[scheduler\] Daily overdue scan scheduled for/);
  row("C1", "clock 2026-09-30T23:59:00Z: enabled, and the scheduler names 2026-10-01T09:00:00.000Z", logLines(h, /configuration: AUTO_MONTHLY_ENGAGEMENTS_ENABLED; state=enabled; source=environment-file\./).length === 1 && sched.length === 1 && sched[0].includes("2026-10-01T09:00:00.000Z"), J(sched));
  const ran = await waitFor(() => markers() >= 1, 120000);
  const filed = ran && (await waitFor(() => ROW_IDS.every((id) => engagementsOf(dir).find((e) => e.id === id)?.lastRun === "2026-09-30"), 30000));
  await quiet(1000, 15000);
  const creates = mock.calls.filter((c) => c.method === "create");
  row("C2", "the startup run completed and created nothing", ran && creates.length === 0, `completion events ${markers()}, creates ${creates.length} ${J(creates.map((c) => c.model))}`);
  const engs = engagementsOf(dir);
  row("C3", "rows 4-10 still Jul-Sep, lastRun 2026-09-30; no engagement_period notice", filed && ROW_IDS.every((id) => J(engs.find((e) => e.id === id)?.generatedPeriods) === J([JUL, AUG, SEP])) && noticesOf(dir).length === 0,
    ROW_IDS.map((id) => { const e = engs.find((x) => x.id === id); return `#${id} ${J(e?.generatedPeriods)} ${e?.lastRun}`; }).join(" | ") + `; notices ${noticesOf(dir).length}`);
  await stop(h);
}

// ── 5. CONTROL: flag false ──────────────────────────────────────────────────────────────────────────
if (want("flag")) {
  const dir = makeDataDir("flag", { templates: TEMPLATES, engagements: [CRM_ROW, ...ROW_IDS.map((id) => vatRow(id))], named: NAMED });
  const before = fs.readFileSync(path.join(dir.data, "engagements.json"), "utf8");
  mock.st = freshState(); mock.calls = []; mock.hold = null;
  const h = await boot(dir, { flag: "false", now: OCT_NOW, label: "flag control" });
  const skipped = await waitFor(() => /startup trigger skipped: AUTO_MONTHLY_ENGAGEMENTS_DISABLED/.test(h.logs), 30000);
  row("F1", "flag false: state=disabled, and 'startup trigger skipped: AUTO_MONTHLY_ENGAGEMENTS_DISABLED'", skipped && logLines(h, /configuration: AUTO_MONTHLY_ENGAGEMENTS_DISABLED; state=disabled; source=environment-file\./).length === 1, J(logLines(h, /monthly-engagements/)));
  const d = await api(h, "GET", "/integrations/odoo/data");
  const lazySkipped = await waitFor(() => /lazy dashboard trigger skipped: AUTO_MONTHLY_ENGAGEMENTS_DISABLED/.test(h.logs), 30000);
  await quiet(1000, 15000);
  const creates = mock.calls.filter((c) => c.method === "create").length;
  const after = fs.readFileSync(path.join(dir.data, "engagements.json"), "utf8");
  row("F2", "GET /data: 'lazy dashboard trigger skipped: AUTO_MONTHLY_ENGAGEMENTS_DISABLED'; no create; engagements.json byte-identical", d.status === 200 && lazySkipped && creates === 0 && after === before && markers() === 0,
    `GET ${d.status}, creates ${creates}, completion events ${markers()}, engagements.json ${after === before ? "identical" : "CHANGED"}`);
  await stop(h);
}

// ── 6. D2: two runs, one batch ──────────────────────────────────────────────────────────────────────
if (want("d2")) {
  const dir = makeDataDir("d2", { templates: TEMPLATES, engagements: [CRM_ROW, ...ROW_IDS.map((id) => vatRow(id))], named: NAMED });
  mock.st = freshState(); mock.calls = []; mock.hold = { armed: true, pending: [], releasedBy: null };
  const h = await boot(dir, { flag: "true", now: OCT_NOW, label: "D2" });
  const held = await waitFor(() => mock.hold.pending.length >= 1, 120000);
  // While its first create is held the startup run makes no call at all (createTemplateTasks awaits each create), so
  // a project.milestone read of row 4's project after that point can only come from a SECOND run. The release does
  // not depend on the log line D2b grades: a second run reaches row 4's first create (a second held create), or
  // GET /data has answered (the lazy trigger decides synchronously, before the handler's own Odoo reads) with no
  // second run started.
  let lazy = null; let released = false; let dataAnswered = false;
  const heldIdx = mock.calls.findIndex((c) => c.held);
  const secondRun = () => heldIdx >= 0 && mock.calls.slice(heldIdx + 1).some((c) => c.model === "project.milestone" && c.method === "search_read" && J(c.args?.[0]).includes(J(["project_id", "=", 904])));
  if (held) {
    const heldAt = Date.now();
    const lazyP = api(h, "GET", "/integrations/odoo/data").then((r) => { dataAnswered = true; return r; }, (e) => { dataAnswered = true; return { status: `error ${e.message}` }; });
    released = await waitFor(() => mock.hold.pending.length >= 2 || (dataAnswered && !secondRun()), 30000);
    if (released) releaseHold(mock.hold.pending.length >= 2 ? "a second create while the first was held" : "GET /data answered with no second run started");
    else releaseHold("THE BOUND (30 s), not an event");
    mock.hold.heldMs = mock.hold.releasedAt - heldAt;
    lazy = await lazyP;
  } else releaseHold("never held");
  const skipLine = /lazy dashboard trigger skipped: AUTO_MONTHLY_RUN_IN_PROGRESS/.test(h.logs);
  const runs = secondRun() ? 2 : 1;
  const done = await waitFor(() => markers() >= runs, 120000);
  await quiet(1500, 20000);
  const inconclusive = !held || !released || !done;
  row("D2a", "the first task create was held, GET /data was called during the hold, and an EVENT released it", held && released && lazy?.status === 200, `released by ${mock.hold.releasedBy} after ${mock.hold.heldMs ?? "-"} ms; GET /data ${lazy?.status ?? "-"}; completion events ${markers()} of ${runs} expected`, { inconclusive });
  row("D2b", "the lazy trigger logged 'skipped: AUTO_MONTHLY_RUN_IN_PROGRESS' while the startup run was in flight", skipLine, J(logLines(h, /lazy dashboard trigger/)), { inconclusive });
  const badOct = checkOctoberCreates(mock.calls);
  const total = createsOf(mock.calls).length;
  row("D2c", "each row 4-10 still gets exactly 19 creates on its October milestone (no task created twice), 133 in all", badOct.length === 0 && total === 133, `${perRowOct(mock.calls)}; total ${total}${badOct.length ? `; ${badOct.join(" | ")}` : ""}`, { inconclusive });
  await stop(h);
}

// ── 7. D3: a moved September task, and a partial September ─────────────────────────────────────────
if (want("d3")) {
  const engagementsD3 = [CRM_ROW, ...ROW_IDS.map((id) => (id === 5 ? vatRow(id, [JUL, AUG]) : vatRow(id)))];
  const dir = makeDataDir("d3", { templates: TEMPLATES, engagements: engagementsD3, named: NAMED });
  const sep4 = milestoneId(904, SEP); const sep5 = milestoneId(905, SEP);
  let moved = null;
  mock.st = freshState({ tweak: (t) => {
    // Row 4: the first task of the first stage, moved in the dashboard to the second template stage.
    moved = t["project.task"].find((x) => x.milestone_id[0] === sep4 && x.stage_id[1] === FIRST_STAGE);
    moved.stage_id = [502, STAGES[1]];
    // Row 5: an interrupted September: only the first 10 of 19 tasks exist, and September is not generated.
    const sep5Tasks = t["project.task"].filter((x) => x.milestone_id[0] === sep5);
    for (const x of sep5Tasks.slice(10)) t["project.task"].splice(t["project.task"].indexOf(x), 1);
  } });
  mock.calls = []; mock.hold = null;
  const h = await boot(dir, { flag: "true", now: OCT_NOW, label: "D3" });
  const ran = await waitFor(() => markers() >= 1, 120000);
  const filed = ran && (await waitFor(() => ROW_IDS.every((id) => (engagementsOf(dir).find((e) => e.id === id)?.generatedPeriods || []).includes(OCT)), 30000));
  await quiet(1000, 15000);
  const autoCalls = mock.calls.slice();
  const onSep4 = createsOf(autoCalls).filter((x) => x.v.milestone_id === sep4);
  row("D3a", `row 4 (task ${moved?.id} moved to "${STAGES[1]}"): the automatic run creates nothing on its September milestone`, ran && onSep4.length === 0, `${onSep4.length} create(s) on Sep: ${J(onSep4.map((x) => [x.v.name, x.v.stage_id]))}`, { inconclusive: !ran });
  const engs = engagementsOf(dir);
  const e4 = engs.find((e) => e.id === 4); const unexpected4 = logLines(h, /engagement 4 period 2026-09 has (unexpected|duplicate) tasks/);
  row("D3b", "row 4 keeps September (Jul-Oct), and no 'has unexpected tasks' line for it", filed && J(e4?.generatedPeriods) === J([JUL, AUG, SEP, OCT]) && unexpected4.length === 0, `#4 ${J(e4?.generatedPeriods)}; ${J(unexpected4)}`);
  const onSep5 = createsOf(autoCalls).filter((x) => x.v.milestone_id === sep5);
  const e5 = engs.find((e) => e.id === 5);
  const sep5Notice = noticesOf(dir).filter((n) => String(n.message).includes(`${ymLabel(SEP)} tasks are ready for Fixture Client 5 — VAT Return`));
  const wantMissing = multiset(EXPECTED.slice(10).map((e) => e.name));
  row("D3c", "row 5 (September partial, 10 of 19, not generated) is still reconciled: 9 creates on its September milestone, September back in generatedPeriods, one Sep notice",
    onSep5.length === 9 && multiset(onSep5.map((x) => x.v.name)) === wantMissing && J(e5?.generatedPeriods) === J([JUL, AUG, SEP, OCT]) && sep5Notice.length === 1,
    `${onSep5.length} create(s) on Sep; #5 ${J(e5?.generatedPeriods)}; Sep notices ${sep5Notice.length}`);
  const badOct = checkOctoberCreates(autoCalls);
  row("D3d", "every row 4-10: 19 creates on its October milestone", badOct.length === 0, badOct.length ? badOct.join(" | ") : perRowOct(autoCalls));
  const m = await api(h, "POST", "/integrations/odoo/engagements/4/materialize", {}, 120000);
  await quiet(1000, 15000);
  const manualOnSep4 = createsOf(mock.calls.slice(autoCalls.length)).filter((x) => x.v.milestone_id === sep4).length;
  const sepTasks = mock.st.tables["project.task"].filter((x) => x.milestone_id[0] === sep4).length;
  row("D3e", "the manual route is unchanged: a full POST /engagements/4/materialize answers 200 and row 4's September then holds 20 tasks (the moved one and its re-created twin)",
    m.status === 200 && sepTasks === 20, `POST ${m.status}; the manual call created ${manualOnSep4} on Sep, the automatic run ${onSep4.length}; Sep holds ${sepTasks}`);
  await stop(h);
}

// ── 8. CRM: stale delivery rows on the automatic job (round 8), handover writes ON ──────────────────
if (want("crm")) {
  const core = await import(pathToFileURL(path.join(APP, "server", "crm-core.mjs")).href);
  if (typeof core.normalizeClientName !== "function") couldNotLook("server/crm-core.mjs does not export normalizeClientName (the CRM client fixture needs its key)");
  if (typeof TEMPLATE.id !== "string" || !TEMPLATE.id) couldNotLook("the seeded template has no id (a CRM row names its template by id)");
  const at = "2026-06-20T09:00:00.000Z";
  const K = { PRESENT: 3, MISSING: 11, ARCHIVED: 12, UNREADABLE: 13, STRAY: 14 };
  const KP = { [K.PRESENT]: CRM_PROJECT, [K.MISSING]: 7711, [K.ARCHIVED]: 7712, [K.UNREADABLE]: 7713, [K.STRAY]: 7714 };
  const KE = { [K.PRESENT]: 21, [K.MISSING]: 22, [K.ARCHIVED]: 23, [K.UNREADABLE]: 24, [K.STRAY]: 25 };
  const NOT_NAMED = 99;   // row 14's CRM engagement 25 names this row (which does not exist), not row 14
  const ROWS_K = Object.values(K); const STALE = [K.MISSING, K.ARCHIVED, K.UNREADABLE, K.STRAY];
  const partnerOf = (rowId) => 7300 + rowId;   // row 3 keeps 7303
  const clientName = (rowId) => (rowId === K.PRESENT ? "Fixture CRM Client" : `Fixture CRM Client ${rowId}`);
  const crmClient = (rowId, id) => ({ kind: "client", id, companyId: 1, name: clientName(rowId), nameKey: core.normalizeClientName(clientName(rowId)), dubai: false,
    clientHandlerAccountId: 1, odooPartnerId: partnerOf(rowId), archived: false, version: 1, createdAt: at, createdByAccountId: 1, updatedAt: at, updatedByAccountId: 1 });
  const crmEngagement = (rowId, clientId) => ({ kind: "engagement", id: KE[rowId], companyId: 1, clientId, opportunityId: null, templateId: TEMPLATE.id,
    sale: { type: "recurring", basis: "per_month", amount: 1000, currency: "EGP" }, term: { start: TERM_START, months: 12 }, state: "active",
    workStartedAt: null, workStartedByAccountId: null, signedAt: at, signedByAccountId: 1, depositReceived: null, noticeDays: 60,
    completedAt: null, completedByAccountId: null, cancelled: null, followUp: null,
    handover: { state: "created", queuedAt: at, queuedByAccountId: 1, queuedBy: "start_work", projectManagerAccountId: 1, assignedByAccountId: 1, assignedAt: at,
      partnerChoice: { stored: true }, odooPartnerId: partnerOf(rowId), deliveryEngagementId: rowId === K.STRAY ? NOT_NAMED : rowId, odooProjectId: KP[rowId],
      intent: null, attempts: [], outcome: null },
    version: 1, createdAt: at, createdByAccountId: 1, updatedAt: at, updatedByAccountId: 1 });
  const SEED = [...ROWS_K.map((r, i) => crmClient(r, i + 1)), ...ROWS_K.map((r, i) => crmEngagement(r, i + 1))];
  const crmDelivery = (rowId) => ({ ...CRM_ROW, id: rowId, crmEngagementId: KE[rowId], clientName: clientName(rowId), clientId: partnerOf(rowId),
    projectId: KP[rowId], projectMarker: `fixture-crm-delivery-${rowId}` });
  const DELIVERY = ROWS_K.map(crmDelivery);
  const dir = makeDataDir("crm", { templates: TEMPLATES, engagements: [...DELIVERY, ...ROW_IDS.map((id) => vatRow(id))], named: NAMED });
  const recFile = path.join(dir.data, "crm-records.json");
  fs.writeFileSync(recFile, JSON.stringify(SEED, null, 1));
  fs.writeFileSync(path.join(dir.data, "crm-sequence.json"), JSON.stringify({ highWater: 25 }));
  mock.st = freshState({ tweak: (t) => {
    const p = (id, active) => ({ id, name: `${clientName(id - 7700)} — VAT Return`, partner_id: [partnerOf(id - 7700), clientName(id - 7700)], active, company_id: [1, "Fixture Firm"], user_id: [MANAGER, "Fixture Manager"] });
    t["project.project"].push(p(7712, false), p(7713, true));   // 7711 and 7714 no longer exist
  } });
  mock.st.unreadableProject = 7713;
  mock.calls = []; mock.hold = null;
  const h = await boot(dir, { flag: "true", now: OCT_NOW, label: "CRM", envLines: ["CRM_HANDOVER_ODOO_WRITES=on"] });
  const bootLines = [logLines(h, /\[crm\] store=/), logLines(h, /\[crm\] handover Odoo writes=/), logLines(h, /\[odoo-write-gate\]/)];
  row("K1", "boot: the CRM store loads the seed (10 records, highWater 25), handover writes=on, the write gate PERMITS writes, the monthly job is enabled",
    bootLines[0].length === 1 && bootLines[0][0].includes("[crm] store=ready records=10 highWater=25") && bootLines[1].length === 1 && bootLines[1][0].includes("writes=on")
      && bootLines[2].length === 1 && /verdict=PERMITTED/.test(bootLines[2][0]) && logLines(h, /configuration: AUTO_MONTHLY_ENGAGEMENTS_ENABLED; state=enabled/).length === 1,
    J(bootLines.map((l) => l.map((x) => cap(x, 120)))));
  const ran = await waitFor(() => markers() >= 1, 120000);
  const filed = ran && (await waitFor(() => ROW_IDS.every((id) => (engagementsOf(dir).find((e) => e.id === id)?.generatedPeriods || []).includes(OCT)), 30000));
  await quiet(1000, 15000);
  const first = mock.calls.slice();
  const recAfterFirst = fs.readFileSync(recFile, "utf8");
  const badOct = checkOctoberCreates(first);
  row("K2", "the startup run completed past the skipped rows: rows 4-10 each get exactly 19 creates on their October milestone", ran && filed && badOct.length === 0,
    `completion events ${markers()}, filed ${filed}; ${badOct.length ? badOct.join(" | ") : perRowOct(first)}`, { inconclusive: !ran });
  const isProjectRead = (c, pid) => c.model === "project.project" && c.method === "read" && J(c.args) === J([[pid]])
    && J(c.kwargs?.fields) === J(["id", "active"]) && c.kwargs?.context?.active_test === false;
  const readsWord = (calls) => ROWS_K.map((r) => `#${r}:${calls.filter((c) => isProjectRead(c, KP[r])).length}`).join(" ");
  row("K3", "each CRM row's project is read ONCE per run (project.project read [[id]], fields [id, active], active_test off)",
    readsWord(first) === ROWS_K.map((r) => `#${r}:1`).join(" "), readsWord(first));
  const engs = engagementsOf(dir);
  const on7777 = createsOf(first).filter((x) => x.v.project_id === CRM_PROJECT);
  const perMonth = [JUL, AUG, SEP, OCT].map((ym) => on7777.filter((x) => x.v.milestone_id === milestoneId(CRM_PROJECT, ym)).length);
  const row3 = engs.find((e) => e.id === K.PRESENT);
  row("K4", `row 3 (project ${CRM_PROJECT} present) is fed as before: 19 task creates on each of its Jul-Oct milestones, generatedPeriods Jul-Oct`,
    J(perMonth) === J([19, 19, 19, 19]) && on7777.length === 76 && J(row3?.generatedPeriods) === J([JUL, AUG, SEP, OCT]),
    `creates per month ${J(perMonth)} (in all ${on7777.length}); #3 ${J(row3?.generatedPeriods)}`);
  const namingOthers = (calls, pid) => calls.filter((c) => c.service === "object" && carries(c, pid) && !isProjectRead(c, pid));
  const staleWord = (calls, list) => STALE.map((r) => { const e = list.find((x) => x.id === r); const f = DELIVERY.find((x) => x.id === r);
    return `#${r} calls=${namingOthers(calls, KP[r]).length} row=${J(e) === J(f) ? "unchanged" : "CHANGED"}`; }).join(" | ");
  const staleWant = STALE.map((r) => `#${r} calls=0 row=unchanged`).join(" | ");
  row("K5", "rows 11-14 (missing, archived, unreadable, not named) are never fed: no Odoo call names their project but that one read, and each row in engagements.json is unchanged",
    staleWord(first, engs) === staleWant, `${staleWord(first, engs)}; e.g. ${cap(J(namingOthers(first, 7711).slice(0, 2).map((c) => `${c.model}.${c.method}`)), 120)}`);
  const recs = readJson(recFile) || [];
  const recWord = (list) => ROWS_K.map((r) => {
    const e = list.find((x) => x?.id === KE[r]); const s = SEED.find((x) => x.id === KE[r]);
    const { deliveryCheck: dc, ...rest } = e?.handover || {};
    const same = J(rest) === J(s.handover) && e?.version === s.version && J({ ...e, handover: null }) === J({ ...s, handover: null });
    return `#${KE[r]} ${dc ? `${dc.code}/${dc.projectId}/${dc.deliveryEngagementId}/${String(dc.at).startsWith("2026-10-01T") ? "at" : J(dc.at)}` : "none"} ${same ? "rest-unchanged" : "rest-CHANGED"}`;
  }).join(" | ");
  row("K6", "handover.deliveryCheck recorded on CRM engagements 22 (PROJECT_MISSING 7711, row 11) and 23 (PROJECT_ARCHIVED 7712, row 12) only; every other key, the version, and engagements 21, 24, 25 unchanged",
    recWord(recs) === `#21 none rest-unchanged | #22 PROJECT_MISSING/7711/11/at rest-unchanged | #23 PROJECT_ARCHIVED/7712/12/at rest-unchanged | #24 none rest-unchanged | #25 none rest-unchanged`,
    recWord(recs));
  const auditChecks = () => (readJson(path.join(dir.data, "audit-log.json")) || []).filter((a) => /delivery check/.test(String(a?.message)));
  const auditWord = (list) => list.map((a) => `${a.actor}:${(String(a.message).match(/PROJECT_[A-Z]+/) || ["?"])[0]}:${(String(a.message).match(/engagement\W{0,2}(\d+)/) || [, "?"])[1]}`).join(" ");
  row("K7", "the audit holds exactly two delivery-check entries, both by System: PROJECT_MISSING on 22, PROJECT_ARCHIVED on 23",
    auditWord(auditChecks()) === "System:PROJECT_MISSING:22 System:PROJECT_ARCHIVED:23", auditWord(auditChecks()) || "none");
  const skipLines = () => logLines(h, /\[monthly-engagements\] CRM delivery row #\d+ skipped/);
  const wantLine = {
    [K.MISSING]: /CRM delivery row #11 skipped: its Odoo project 7711 is missing\.$/,
    [K.ARCHIVED]: /CRM delivery row #12 skipped: its Odoo project 7712 is archived\.$/,
    [K.UNREADABLE]: /CRM delivery row #13 skipped: its Odoo project 7713 could not be read \(.+\); nothing recorded\.$/,
    [K.STRAY]: /CRM delivery row #14 skipped: its Odoo project 7714 is missing; not recorded on CRM engagement #25 \(it does not name this row, or the save failed\)\.$/,
  };
  const linesWord = (n) => { const l = skipLines(); return STALE.map((r) => `#${r}:${l.filter((x) => wantLine[r].test(x.trim())).length}/${n}`).join(" ") + ` other:${l.filter((x) => !STALE.some((r) => wantLine[r].test(x.trim()))).length}`; };
  const errs = logLines(h, JOB_ERRORS);
  row("K8", "the journal says why each of rows 11-14 was skipped (one line each), nothing about row 3, and no job error",
    linesWord(1) === STALE.map((r) => `#${r}:1/1`).join(" ") + " other:0" && errs.length === 0, `${linesWord(1)}; errors ${J(errs.map((e) => cap(e, 160)))}; e.g. ${cap(skipLines()[0] || "", 200)}`);
  // A second run (the lazy trigger): every row read again; nothing recorded or audited again.
  const lazy = await api(h, "GET", "/integrations/odoo/data");
  const lazyRan = await waitFor(() => markers() >= 2, 120000);
  await quiet(1000, 15000);
  const second = mock.calls.slice(first.length);
  row("K9", "a second run (GET /data, the lazy trigger): each CRM row read once more, rows 11-14 still never fed, crm-records.json byte-identical, still two audit entries, each skip line twice",
    lazy.status === 200 && lazyRan && readsWord(second) === ROWS_K.map((r) => `#${r}:1`).join(" ") && staleWord(second, engagementsOf(dir)) === staleWant
      && fs.readFileSync(recFile, "utf8") === recAfterFirst && auditChecks().length === 2 && linesWord(2) === STALE.map((r) => `#${r}:2/2`).join(" ") + " other:0",
    `GET ${lazy.status}, ran ${lazyRan}, completion events ${markers()}; reads ${readsWord(second)}; ${staleWord(second, engagementsOf(dir))}; crm-records.json ${fs.readFileSync(recFile, "utf8") === recAfterFirst ? "identical" : "CHANGED"}; audit ${auditChecks().length}; lines ${linesWord(2)}`);
  row("K10", "the mock evaluated every domain and nothing tried to leave loopback", mock.st.unknown.length === 0 && trapped.length === 0, `unknown ${J([...new Set(mock.st.unknown)])}, trapped ${J(trapped)}`);
  await stop(h);

  // The CRM store unavailable (its file is not JSON): every CRM row is skipped unread; back on the next boot of the
  // same DATA_DIR, the months it missed are made once.
  const down = makeDataDir("crm-down", { templates: TEMPLATES, engagements: [crmDelivery(K.PRESENT), crmDelivery(K.MISSING), ...ROW_IDS.map((id) => vatRow(id))], named: NAMED });
  const downRec = path.join(down.data, "crm-records.json");
  fs.writeFileSync(downRec, "{ this is not JSON");
  fs.writeFileSync(path.join(down.data, "crm-sequence.json"), JSON.stringify({ highWater: 25 }));
  mock.st = freshState();
  mock.calls = []; mock.hold = null;
  const markersBefore = markers();
  const h1 = await boot(down, { flag: "true", now: OCT_NOW, label: "CRM store down", envLines: ["CRM_HANDOVER_ODOO_WRITES=on"] });
  const ran1 = await waitFor(() => markers() > markersBefore, 120000);
  const filed1 = ran1 && (await waitFor(() => ROW_IDS.every((id) => (engagementsOf(down).find((e) => e.id === id)?.generatedPeriods || []).includes(OCT)), 30000));
  await quiet(1000, 15000);
  const downCalls = mock.calls.slice();
  const badOct1 = checkOctoberCreates(downCalls);
  row("L1", "store down: '[crm] store=unavailable (CRM_STORE_UNAVAILABLE', and the startup run still completes: rows 4-10 get their October",
    logLines(h1, /\[crm\] store=unavailable \(CRM_STORE_UNAVAILABLE/).length === 1 && ran1 && filed1 && badOct1.length === 0,
    `${J(logLines(h1, /\[crm\] store=/))}; completion ${ran1}, filed ${filed1}; ${badOct1.length ? badOct1.join(" | ") : perRowOct(downCalls)}`, { inconclusive: !ran1 });
  const downLine = (r) => new RegExp(`CRM delivery row #${r} skipped: the CRM store is unavailable \\(CRM_STORE_UNAVAILABLE\\); nothing read or recorded\\.$`);
  const downWord = [K.PRESENT, K.MISSING].map((r) => { const e = engagementsOf(down).find((x) => x.id === r);
    return `#${r} calls=${downCalls.filter((c) => c.service === "object" && carries(c, KP[r])).length} lines=${logLines(h1, downLine(r)).length} row=${J(e) === J(crmDelivery(r)) ? "unchanged" : "CHANGED"}`; }).join(" | ");
  row("L2", "store down: rows 3 and 11 are not read, claimed or fed (no Odoo call names 7777 or 7711), one 'CRM store is unavailable' line each, both rows unchanged",
    downWord === "#3 calls=0 lines=1 row=unchanged | #11 calls=0 lines=1 row=unchanged" && fs.readFileSync(downRec, "utf8") === "{ this is not JSON", downWord);
  await stop(h1);
  fs.writeFileSync(downRec, JSON.stringify(SEED, null, 1));   // the store is back
  mock.calls = [];
  const markersMid = markers();
  const h2 = await boot(down, { flag: "true", now: OCT_NOW, label: "CRM store back", envLines: ["CRM_HANDOVER_ODOO_WRITES=on"] });
  const ran2 = await waitFor(() => markers() > markersMid, 120000);
  await quiet(1000, 15000);
  const backCalls = mock.calls.slice();
  const back7777 = createsOf(backCalls).filter((x) => x.v.project_id === CRM_PROJECT);
  const backPerMonth = [JUL, AUG, SEP, OCT].map((ym) => back7777.filter((x) => x.v.milestone_id === milestoneId(CRM_PROJECT, ym)).length);
  const row3back = engagementsOf(down).find((e) => e.id === K.PRESENT);
  row("L3", "store back (same DATA_DIR): row 3 is read once and caught up, 19 creates on each of Jul-Oct, generatedPeriods Jul-Oct; rows 4-10 get nothing again",
    logLines(h2, /\[crm\] store=ready/).length === 1 && ran2 && backCalls.filter((c) => isProjectRead(c, CRM_PROJECT)).length === 1 && J(backPerMonth) === J([19, 19, 19, 19])
      && J(row3back?.generatedPeriods) === J([JUL, AUG, SEP, OCT]) && createsOf(backCalls).length === 76,
    `store ${J(logLines(h2, /\[crm\] store=/))}; completion ${ran2}; reads of 7777 ${backCalls.filter((c) => isProjectRead(c, CRM_PROJECT)).length}; per month ${J(backPerMonth)}; #3 ${J(row3back?.generatedPeriods)}; creates in all ${createsOf(backCalls).length}`,
    { inconclusive: !ran2 });
  const lazy2 = await api(h2, "GET", "/integrations/odoo/data");
  const lazyRan2 = await waitFor(() => markers() > markersMid + 1, 120000);
  await quiet(1000, 15000);
  const againCreates = createsOf(mock.calls.slice(backCalls.length)).length;
  row("L4", "a further run (GET /data): nothing created, so each of row 3's months exists once",
    lazy2.status === 200 && lazyRan2 && againCreates === 0, `GET ${lazy2.status}, ran ${lazyRan2}, creates ${againCreates}`);
  await stop(h2);
}

console.log(`\nPROXY TRAP: ${trapped.length ? trapped.join("; ") : "nothing tried to leave loopback"}`);
const failed = rows.filter((r) => !r.ok && !r.inconclusive); const unknownRows = rows.filter((r) => r.inconclusive);
console.log(`APP=${APP}\nOCTOBER CYCLE: ${rows.length - failed.length - unknownRows.length}/${rows.length} rows pass${failed.length ? `; FAIL ${failed.map((r) => r.id).join(",")}` : ""}${unknownRows.length ? `; COULD NOT LOOK ${unknownRows.map((r) => r.id).join(",")}` : ""}`);
finish(unknownRows.length ? 2 : failed.length ? 1 : 0);
