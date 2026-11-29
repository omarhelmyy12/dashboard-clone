// NEW CRM, ROUND 1b — the live-clients EQUIVALENCE harness (contract docs/branches/t1-new-crm-r1b.md §1.12 item 2, Q89).
//
// QUESTION. Round 1b gives every service template a permanent id, while the existing delivery path (the 7 live
// VAT clients) must keep finding its template BY NAME, exactly as before, until round 4a. This harness runs the
// SAME scenarios on two app roots — CRM_BASE_APP (before) and CRM_FIX_APP (after) — against the same fixture
// and the same recording Odoo mock, and compares what each build DID:
//   · the full ordered list of Odoo calls (model, method, args, kwargs; `common` calls with the password masked);
//   · the final engagements.json;
//   · the final service-templates.json.
// PASS means, per scenario, ALL of:
//   · the call lists are identical (object calls keep db and uid; only the password is masked);
//   · engagements.json is identical;
//   · each template differs only by an added `id` (and `crm`, which must be absent or { family: null,
//     suggestedType: null } since no scenario sets it); an existing id never changes; and, when ids are REQUIRED,
//     every template of the fix carries a well-formed id (CRM_REQUIRE_IDS=1/0; default: required when the two
//     app roots differ, so the self-vs-self control can pass);
//   · the two builds' HTTP answers are identical;
//   · the mock met no domain or operator it could not evaluate;
//   · the BASE behaved as the fixture says it must, so the comparison is not vacuous: (a)/(a2) made at least one
//     project.milestone call; (b)/(b2) answered 200 with every due period complete with 19 tasks, for all 7 rows;
//     (c) and (d) answered 200 and 200 with the same complete batches; (d2) answered 200 and 200; (e) answered
//     200 for all 7 rows with every due period complete, and created 19 tasks per row for EVERY due period from
//     2026-09 to the current month, with user_ids [[6,0,[4242]]] on the mapped stage and [[6,0,[]]] elsewhere;
//     (f) answered 200 to the PUT with every due period complete and 200 to the GET listing rows 4-10.
// Anything else FAILS and the diff is printed.
//
// NORMALISATION. Only genuinely time-varying values are normalised, and each one is printed when applied:
//   · engagements.json[*].lastRun, when it equals the UTC date of that build's run (the server stamps it with
//     `new Date().toISOString().slice(0, 10)`), becomes "<RUN_DATE>". Nothing else is normalised: Odoo call
//     arguments are compared raw (a task deadline is staggered from "today", and both builds run on the same
//     day; the harness warns when they did not).
//   · (f) only: the same rule on the engagements its HTTP answers carry (the PUT echo and the GET list).
//   · (d) and (d2) only, DECLARED in round 7 (not time-varying): calls on crm.tag are excluded from both call
//     lists before they are compared. Round 7 removed ensureCrmTag, which a pre-round-7 build runs on a template
//     rename. The exclusion is bounded, not blanket: the FIX must make no crm.tag call at all, and the BASE either
//     none or exactly search_read then create; anything else fails the scenario. Each side's crm.tag methods are
//     printed on a NORMALISED line. The mock gives crm.tag rows ids from their own counter, so the base's tag
//     create shifts no other created id. A pre-round-7 build run as the FIX fails (d) and (d2) here by design.
//
// FIXTURE.
//   · Seven delivery rows shaped like the live ones: ids 4-10; `leadId: null`; a positive `clientId`;
//     service "VAT Return"; termStart "2026-07"; 12 months, monthly; three generated periods (Jul-Sep 2026);
//     closingOffsetDays 7; an existing projectId; status "active"; plus the fields such rows carry
//     (clientName, managerId, companyId, type, cadence, durationConfirmed, ongoing, createdAt, lastRun).
//   · The VAT Return template in its LIVE shape: produced by booting CRM_BASE_APP once on a DATA_DIR with no
//     service-templates.json and copying the file it writes (BUILTIN_TEMPLATES seeded, then the stage-phase
//     migration): 6 stages, 19 tasks, stagePhases, NO id. The harness asserts that shape before using it.
//   · The Odoo state the live rows imply: each row's project, all 12 term milestones (Jul 2026-Jun 2027, as
//     materializeEngagement creates them up front), and the complete 19-task batch for Jul, Aug and Sep.
//   · The recovery store as production holds it, in EVERY data dir: engagement-project-recovery.json `[]` and
//     engagement-project-recovery-state.json `{ version: 1, initialized: true }` (so no boot initialises it).
//   · The mock names each many2one it stores on a create (project_id, milestone_id, stage_id) from the row it
//     references, as Odoo does. The core keys a created task by stage NAME plus task name, so a placeholder
//     name would make a freshly created batch read back as "unexpected".
//
// SCENARIOS, each in a fresh DATA_DIR per app and a fresh mock state:
//   (a) boot with AUTO_MONTHLY_ENGAGEMENTS_ENABLED=true and let the monthly job run. It is triggered by the
//       startup timer in server/index.js (setTimeout(runAutomaticMonthlyEngagements("startup trigger"), 5000)),
//       which runs runMonthlyEngagements only when the flag is exactly "true". (It is also reached by the daily
//       09:00 tick and by the first GET /integrations/odoo/data of a day; neither is used here.)
//   (b) POST /integrations/odoo/engagements/:id/materialize for each of the 7 rows, as the Administrator.
//   (c) a Settings PUT /integrations/odoo/services/VAT%20Return with the template unchanged, then materialize row 4.
//   (d) a Settings rename to "VAT Returns", then materialize row 4. What the old path does is printed.
//   (b)-(d) boot with AUTO_MONTHLY_ENGAGEMENTS_ENABLED=false so the job cannot interleave with the requests.
//   (a2), (b2) and (d2) SENSITIVITY VARIANTS, beyond the contract's fixture: the same as (a), (b) and (d) with a second,
//       synthetic template ("Fixture Decoy Service") AHEAD of VAT Return in the array. With VAT Return alone, a
//       build that stopped finding the template by name and fell back to projectTemplates[0] would still land
//       on VAT Return and look identical; with a decoy first, it lands on the decoy and the call list changes.
//       (d2) also shows what a rename does to the live rows today when the store holds more than one template.
//   (e) PRE-BACKFILL (round 4a, plan §5.1): the rows hold generatedPeriods Jul-Aug; the mock holds no task from
//       2026-09 on (the September milestone exists with no task); named-templates.json holds a template with no
//       default manager (first) and the default for manager 77 mapping the first VAT stage to user 4242. Then a
//       full POST /materialize for each of the 7 rows. Before 2026-10-01 (a)-(d) create no VAT task at all, so
//       this is the scenario that drives createTemplateTasks, the stage lookup and auto-assign on the live path.
//       Its premise is derived from CURRENT_YM (like DUE_COMPLETE), never fixed to September.
//   (f) EDIT SETUP (round 4a, plan §5.1): PUT /engagements/4 with the body the UI's Edit setup sends (App.jsx
//       saveEngSetup, from the modal ClosingsView builds from the row), then GET /integrations/odoo/engagements,
//       whose answer is compared in full (lastRun normalised).
//   (e) and (f) boot with AUTO_MONTHLY_ENGAGEMENTS_ENABLED=false.
//
// SAFETY. Every server gets ODOO_URL pointing at an in-process loopback mock on an ephemeral port; the app roots
// are checked for a `.env` before any boot (the server calls dotenv) and dotenv is pointed at a path that does
// not exist; the child environment is built from scratch; axios traffic to any other host is caught by a
// loopback proxy trap. No real name, email or client appears in the fixture.
//
// Run:   CRM_BASE_APP=<before> CRM_FIX_APP=<after> node docs/crm-r1b-live-clients.mjs
// Env:   CRM_BASE_APP, CRM_FIX_APP (default: the repo root holding this file), CRM_TMP (scratch parent),
//        CRM_OUT (write the comparison as JSON), CRM_KEEP=1 (keep the scratch directory).
// Exit:  0 every scenario equivalent · 1 a difference · 2 could not look.
import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE_APP = path.resolve(process.env.CRM_BASE_APP || path.join(HERE, ".."));
const FIX_APP = path.resolve(process.env.CRM_FIX_APP || path.join(HERE, ".."));
const KEEP = process.env.CRM_KEEP === "1";

let SCRATCH = null;
const live = new Set();   // child processes and servers to close on exit
let exiting = false;
function finish(code) {
  if (exiting) return; exiting = true;
  for (const x of live) { try { x.kill ? x.kill() : x.close(); } catch {} }
  if (SCRATCH) {
    if (KEEP) console.log(`scratch kept: ${SCRATCH}`);
    else { try { fs.rmSync(SCRATCH, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {} }
  }
  process.exit(code);
}
function couldNotLook(msg, extra = "") { console.error(`COULD NOT LOOK: ${msg}`); if (extra) console.error(extra); finish(2); }
process.on("uncaughtException", (e) => couldNotLook(String(e?.stack || e)));
process.on("unhandledRejection", (e) => couldNotLook(String(e?.stack || e)));
for (const [label, app] of [["CRM_BASE_APP", BASE_APP], ["CRM_FIX_APP", FIX_APP]]) {
  if (!fs.existsSync(path.join(app, "server", "index.js"))) couldNotLook(`${label}: no server/index.js under ${app}`);
  if (fs.existsSync(path.join(app, ".env"))) couldNotLook(`${label}: a .env file exists at ${path.join(app, ".env")}. STOPPING: the server would load it.`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer(); probe.once("error", reject);
  probe.listen(0, "127.0.0.1", () => { const port = probe.address().port; probe.close(() => resolve(port)); });
});
const J = (v) => JSON.stringify(v === undefined ? null : v);
const cap = (s, n = 400) => { const t = String(s).replace(/\r?\n/g, "\\n"); return t.length > n ? `${t.slice(0, n)}…` : t; };
function canon(v) {
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])]));
  return v;
}
const TEMPLATE_ID_RE = /^tpl_[0-9a-f]{32}$/;
const REQUIRE_IDS = process.env.CRM_REQUIRE_IDS === "1" ? true : process.env.CRM_REQUIRE_IDS === "0" ? false : BASE_APP !== FIX_APP;
SCRATCH = fs.mkdtempSync(path.join(process.env.CRM_TMP || os.tmpdir(), "kozman-crm-r1b-live-"));
const ROLES_FIXTURE = [path.join(HERE, "fixtures", "settings-admin-only-live-roles-2026-09-19.json"),
  path.join(BASE_APP, "docs", "fixtures", "settings-admin-only-live-roles-2026-09-19.json")].find((p) => fs.existsSync(p));
if (!ROLES_FIXTURE) couldNotLook("the roles fixture (settings-admin-only-live-roles-2026-09-19.json) is missing");

// ── the proxy trap ───────────────────────────────────────────────────────────────────────────────
const trapped = [];
const trap = http.createServer((req, res) => { trapped.push(`${req.method} ${req.url}`); res.writeHead(502); res.end("harness proxy trap"); });
trap.on("connect", (req, socket) => { trapped.push(`CONNECT ${req.url}`); try { socket.end("HTTP/1.1 502 Bad Gateway\r\n\r\n"); } catch {} });
await new Promise((resolve) => { trap.once("error", (e) => couldNotLook(`proxy trap: ${e.message}`)); trap.listen(0, "127.0.0.1", resolve); });
live.add(trap);
const TRAP_URL = `http://127.0.0.1:${trap.address().port}`;

// ── the period helpers, the server's own formulas (server/index.js ymLabel/closingName/closingDeadline) ──
const ymAdd = (ym, n) => { const [y, m] = String(ym).split("-").map(Number); const d = new Date(Date.UTC(y, (m - 1) + n, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };
const ymLabel = (ym) => { const [y, m] = String(ym).split("-").map(Number); return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }); };
const closingName = (ym) => `${ymLabel(ym)} — Monthly Closing`;
const closingDeadline = (ym, off) => { const [y, m] = String(ym).split("-").map(Number); const d = new Date(Date.UTC(y, m, 0)); d.setUTCDate(d.getUTCDate() + off); return d.toISOString().slice(0, 10); };
const BADGE = { document: "📎", message: "💬", either: "💬📎" };

// ── fixtures ─────────────────────────────────────────────────────────────────────────────────────
const PW = `CrmR1bLive-${crypto.randomBytes(9).toString("hex")}!`;
const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const ADMIN = { id: 1, name: "Harness Administrator", email: "admin@fixture.test", role: "Administrator", position: "Administrator", roleKey: "admin",
  allowedPages: null, clientId: null, capabilities: [], capabilityOverrides: { allow: [], deny: [] }, status: "active", createdAt: "2026-06-25T09:00:00.000Z", invitedBy: "crm-r1b live harness" };
const TERM_START = "2026-07";
const PERIODS = Array.from({ length: 12 }, (_, i) => ymAdd(TERM_START, i));
const GENERATED = PERIODS.slice(0, 3);   // Jul, Aug, Sep 2026
const CURRENT_YM = (() => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 7); })();
const DUE_COMPLETE = PERIODS.filter((p) => p <= CURRENT_YM).map((p) => `${p}:complete/19`).join(" ");
const ROW_IDS = [4, 5, 6, 7, 8, 9, 10];
const ROWS = ROW_IDS.map((id) => ({
  id, leadId: null, clientName: `Fixture Client ${id}`, clientId: 7300 + id, service: "VAT Return", managerId: 77, companyId: 1,
  type: "retainer", cadence: "monthly", termStart: TERM_START, durationMonths: 12, durationConfirmed: true, ongoing: false,
  closingOffsetDays: 7, projectId: 900 + id, generatedPeriods: [...GENERATED], status: "active",
  createdAt: "2026-06-25T09:00:00.000Z", lastRun: "2026-09-01",
}));
// (e) PRE-BACKFILL: the same rows before the September backfill; the mock holds tasks for these months only.
const PRE_BACKFILL_GENERATED = PERIODS.slice(0, 2);   // Jul, Aug 2026
const PRE_BACKFILL_ROWS = ROWS.map((r) => ({ ...r, generatedPeriods: [...PRE_BACKFILL_GENERATED] }));
// Every due period from 2026-09 through CURRENT_YM: the batches (e) must create (derived, never a fixed month).
const DUE_NEW = PERIODS.filter((p) => p >= PERIODS[PRE_BACKFILL_GENERATED.length] && p <= CURRENT_YM);
const ASSIGNEE = 4242;            // manager 77's default assignment template maps the first VAT stage to this user
const NULL_DEFAULT_ASSIGNEE = 4343;   // the template with no default manager maps it to this one (must never be used)
function makeDataDir(tag, { templates, engagements, named } = {}) {
  const root = path.join(SCRATCH, tag);
  const data = path.join(root, "data"); const sessions = path.join(root, "sessions");
  fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(sessions, { recursive: true });
  fs.writeFileSync(path.join(data, "accounts.json"), JSON.stringify([{ ...ADMIN, passwordHash: hash(PW) }], null, 1));
  fs.copyFileSync(ROLES_FIXTURE, path.join(data, "roles.json"));
  fs.writeFileSync(path.join(data, "account-sequence.json"), JSON.stringify({ highWater: 1 }));
  // The recovery store as production holds it (plan §5.1): an initialised, empty ledger. Seeded in every data
  // dir, so no boot takes the first-boot initialisation branch that production never takes.
  fs.writeFileSync(path.join(data, "engagement-project-recovery.json"), JSON.stringify([], null, 2));
  fs.writeFileSync(path.join(data, "engagement-project-recovery-state.json"), JSON.stringify({ version: 1, initialized: true }, null, 2));
  if (templates !== undefined) fs.writeFileSync(path.join(data, "service-templates.json"), JSON.stringify(templates, null, 2));
  if (engagements !== undefined) fs.writeFileSync(path.join(data, "engagements.json"), JSON.stringify(engagements, null, 2));
  if (named !== undefined) fs.writeFileSync(path.join(data, "named-templates.json"), JSON.stringify(named, null, 2));
  return { root, data, sessions };
}

// ── the recording Odoo mock (one per scenario run; the state is rebuilt from the fixture each time) ──
function mockState(template, taskMonths = GENERATED) {
  const stageNames = Object.keys(template.stages || {});
  const types = stageNames.map((name, i) => ({ id: 501 + i, name, project_ids: ROWS.map((r) => r.projectId) }));
  const projects = ROWS.map((r) => ({ id: r.projectId, name: `${r.clientName} — ${r.service}`, partner_id: [r.clientId, r.clientName], active: true, company_id: [1, "Fixture Firm"], user_id: [77, "Fixture Manager"] }));
  const milestones = []; const tasks = [];
  let mid = 20000; let tid = 30000;
  for (const r of ROWS) {
    const pname = `${r.clientName} — ${r.service}`;
    PERIODS.forEach((ym, k) => {
      const m = { id: ++mid, name: closingName(ym), project_id: [r.projectId, pname], deadline: closingDeadline(ym, r.closingOffsetDays), is_reached: false, sequence: k * 10 };
      milestones.push(m);
      if (!taskMonths.includes(ym)) return;
      for (const [stage, list] of Object.entries(template.stages)) {
        const type = types.find((t) => t.name === stage);
        for (const t of list) {
          const req = BADGE[t.requires] ? t.requires : "message";
          tasks.push({ id: ++tid, name: `${BADGE[req]} ${t.name}`, stage_id: [type.id, stage], milestone_id: [m.id, m.name], project_id: [r.projectId, pname], user_ids: [], state: "01_in_progress" });
        }
      }
    });
  }
  // Round 7: crm.tag rows draw ids from their OWN counter (tagNext). With one shared counter, a pre-round-7 base's
  // crm.tag create in (d2) shifted every later created id by one (the task types, then the stage_id each task
  // create carries), so excluding the crm.tag calls alone could not make the rest comparable.
  return { tables: { "project.project": projects, "project.milestone": milestones, "project.task": tasks, "project.task.type": types, "crm.tag": [] }, next: 40000, tagNext: 90000, unknown: [] };
}
function evalLeaf(st, rec, leaf) {
  if (!Array.isArray(leaf) || leaf.length !== 3) { st.unknown.push(`leaf ${J(leaf)}`); return false; }
  const [field, op, value] = leaf;
  if (typeof field !== "string" || field.includes(".")) { st.unknown.push(`field ${field}`); return false; }
  const raw = rec[field];
  const many = Array.isArray(raw) && raw.every((x) => typeof x === "number") && field.endsWith("_ids");
  const v = Array.isArray(raw) && !many ? raw[0] : raw === undefined ? false : raw;
  const same = (a, b) => a === b || (typeof b === "number" && Number(a) === b) || (b === false && (a === false || a == null));
  switch (op) {
    case "=": return many ? raw.includes(value) : same(v, value);
    case "!=": return !same(v, value);
    case "in": return Array.isArray(value) && (many ? raw.some((x) => value.includes(x)) : value.some((x) => same(v, x)));
    case "not in": return Array.isArray(value) && !value.some((x) => same(v, x));
    case "ilike": return String(Array.isArray(raw) ? raw[1] : raw ?? "").toLowerCase().includes(String(value).toLowerCase());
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
const MANY2ONE_MODELS = { project_id: "project.project", milestone_id: "project.milestone", stage_id: "project.task.type" };
function mockExecute(st, model, method, args, kwargs) {
  const rows = st.tables[model];
  if (method === "fields_get") {
    const sample = rows && rows[0] ? rows[0] : {};
    return Object.fromEntries(Object.keys(sample).map((k) => [k, { string: k, type: Array.isArray(sample[k]) ? (k.endsWith("_ids") ? "many2many" : "many2one") : typeof sample[k] === "number" ? "integer" : typeof sample[k] === "boolean" ? "boolean" : "char" }]));
  }
  if (method === "create") {
    const values = Array.isArray(args?.[0]) ? args[0][0] : args?.[0] || {};
    const id = model === "crm.tag" ? ++st.tagNext : ++st.next;
    if (rows) {
      const row = { id, ...values };
      // Odoo reads a many2one back as [id, display name]; the name comes from the row it references. A
      // reference to a row the mock does not hold keeps the "#id" placeholder.
      for (const [k, refModel] of Object.entries(MANY2ONE_MODELS)) {
        if (typeof row[k] !== "number") continue;
        const ref = (st.tables[refModel] || []).find((x) => x.id === row[k]);
        row[k] = [row[k], ref && typeof ref.name === "string" ? ref.name : `#${row[k]}`];
      }
      rows.push(row);
    }
    return id;
  }
  if (["write", "unlink", "message_post"].includes(method)) return true;
  if (!rows) return method === "search_count" ? 0 : [];
  const domain = Array.isArray(args?.[0]) ? args[0] : (kwargs?.domain || []);
  const matching = rows.filter((r) => evalDomain(st, r, domain));
  const limit = Number(kwargs?.limit) || 0;
  const page = limit ? matching.slice(0, limit) : matching;
  const fields = Array.isArray(kwargs?.fields) ? kwargs.fields : null;
  const project = (r) => (fields ? Object.fromEntries([["id", r.id], ...fields.map((f) => [f, f in r ? r[f] : false])]) : { ...r });
  if (method === "search_read") return page.map(project);
  if (method === "search") return page.map((r) => r.id);
  if (method === "search_count") return matching.length;
  if (method === "read") { const ids = (Array.isArray(args?.[0]) ? args[0] : [args?.[0]]).map(Number); return rows.filter((r) => ids.includes(r.id)).map(project); }
  return [];
}
async function startMock(template, taskMonths = GENERATED) {
  const st = mockState(template, taskMonths);
  const calls = [];
  const srv = http.createServer((req, res) => {
    let raw = ""; req.on("data", (d) => (raw += d));
    req.on("end", () => {
      let payload; let id = 1;
      try {
        const { params, id: rid } = JSON.parse(raw || "{}"); id = rid ?? 1;
        if (params?.service === "common") {
          const a = Array.isArray(params.args) ? params.args.map((x, i) => (i === 2 ? "<password>" : x)) : params.args;
          calls.push({ at: Date.now(), call: { service: "common", method: params.method, args: a } });
          payload = { result: params.method === "version" ? { server_version: "17.0" } : 2 };
        } else if (params?.service === "object" && params.method === "execute_kw") {
          // Recorded whole except the password: db and uid stay, so a build that switched database or user differs.
          const [db, uid, , model, method, args = [], kwargs = {}] = params.args || [];
          calls.push({ at: Date.now(), call: { service: "object", db, uid, model, method, args, kwargs } });
          payload = { result: mockExecute(st, model, method, args, kwargs) };
        } else {
          calls.push({ at: Date.now(), call: { service: params?.service, method: params?.method, args: Array.isArray(params?.args) ? params.args.map((x, i) => (i === 2 ? "<password?>" : x)) : params?.args ?? null } });
          payload = { result: true };
        }
      } catch (e) { payload = { error: { code: 200, message: "harness mock error", data: { message: String(e?.message || e) } } }; }
      res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ jsonrpc: "2.0", id, ...payload }));
    });
  });
  await new Promise((resolve, reject) => { srv.once("error", reject); srv.listen(0, "127.0.0.1", resolve); });
  live.add(srv);
  return { srv, st, calls, url: `http://127.0.0.1:${srv.address().port}/crm-r1b-live` };
}

// ── one server ───────────────────────────────────────────────────────────────────────────────────
function childEnv(dir, port, odooUrl, auto) {
  const env = {};
  for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "windir", "WINDIR", "ComSpec", "COMSPEC", "PATHEXT", "SystemDrive", "SYSTEMDRIVE",
    "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "OS", "HOME"]) {
    if (process.env[k] !== undefined) env[k] = process.env[k];
  }
  const tmp = path.join(SCRATCH, "tmp"); fs.mkdirSync(tmp, { recursive: true });
  Object.assign(env, {
    NODE_ENV: "development", DATA_DIR: dir.data, SESSION_DIR: dir.sessions, API_PORT: String(port),
    DOTENV_CONFIG_PATH: path.join(SCRATCH, "no-such-dotenv", ".env"),
    ODOO_URL: loopbackOdooUrl(odooUrl), ODOO_DB: "kozmandb", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
    SESSION_SECRET: `crm-r1b-live-${crypto.randomBytes(8).toString("hex")}`, ADMIN_EMAIL: "", ADMIN_PASSWORD: "", APP_BASE_URL: "https://crm-r1b-live.fixture.test",
    AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
    AZURE_CLIENT_SECRET: "harness-dummy", AZURE_REDIRECT_URI: `http://127.0.0.1:${port}/auth/callback`,
    AUTO_MONTHLY_ENGAGEMENTS_ENABLED: auto ? "true" : "false",
    UID1723_KOZMAN_COMPANY_ID: "1", UID1723_BENCHMARK_COMPANY_ID: "2",
    HTTP_PROXY: TRAP_URL, HTTPS_PROXY: TRAP_URL, http_proxy: TRAP_URL, https_proxy: TRAP_URL, NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost", NODE_USE_ENV_PROXY: "1",
    TMP: tmp, TEMP: tmp, TMPDIR: tmp,
  });
  if (new URL(env.ODOO_URL).hostname !== "127.0.0.1") couldNotLook("ODOO_URL is not loopback");
  return env;
}
function httpReq(port, method, url, headers, bodyText, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path: url, headers, agent: false }, (res) => {
      const chunks = []; res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`timeout ${method} ${url}`)));
    if (bodyText !== undefined) req.write(bodyText);
    req.end();
  });
}
async function bootServer(app, dir, odooUrl, auto, label) {
  if (fs.existsSync(path.join(app, ".env"))) couldNotLook(`a .env appeared in ${app}; stopping before boot`);
  const port = await freePort();
  const proc = spawn(process.execPath, ["server/index.js"], { cwd: app, env: childEnv(dir, port, odooUrl, auto), stdio: ["ignore", "pipe", "pipe"] });
  live.add(proc);
  const h = { proc, port, logs: "", exited: false, exitCode: null, bootAt: Date.now() };
  proc.stdout.on("data", (d) => (h.logs += d)); proc.stderr.on("data", (d) => (h.logs += d));
  proc.on("exit", (c) => { h.exited = true; h.exitCode = c; live.delete(proc); });
  const deadline = Date.now() + 60000; let up = false;
  while (!up && Date.now() < deadline && !h.exited) {
    try { const r = await httpReq(port, "GET", "/integrations/odoo/me", {}, undefined, 2000); if (r.status === 401 || r.status === 200) up = true; } catch {}
    if (!up) await sleep(250);
  }
  if (!up) couldNotLook(`${label}: the server did not come up${h.exited ? ` (exit ${h.exitCode})` : ""}`, h.logs.split(/\r?\n/).slice(-20).join("\n"));
  const text = JSON.stringify({ email: ADMIN.email, password: PW });
  const s = await httpReq(port, "POST", "/integrations/odoo/signin", { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text) }, text);
  const cookie = ([].concat(s.headers?.["set-cookie"] || [])[0] || "").split(";")[0];
  if (s.status !== 200 || !cookie) couldNotLook(`${label}: the server on :${port} does not hold this run's fixture (sign-in ${s.status})`);
  h.cookie = cookie;
  return h;
}
async function stopServer(h) {
  if (!h || h.exited) return;
  h.proc.kill();
  for (let i = 0; i < 80 && !h.exited; i++) await sleep(125);
  if (!h.exited) couldNotLook("a server did not exit");
}
async function api(h, method, url, body) {
  const headers = { Cookie: h.cookie };
  let text;
  if (body !== undefined) { text = JSON.stringify(body); headers["Content-Type"] = "application/json"; headers["Content-Length"] = Buffer.byteLength(text); }
  const r = await httpReq(h.port, method, url, headers, text);
  let json = null; try { json = JSON.parse(r.text); } catch {}
  return { status: r.status, json };
}
// Settled: no new Odoo call for `quietMs`, bounded by `maxMs`.
async function quiet(calls, quietMs, maxMs) {
  const start = Date.now(); let n = calls.length; let since = Date.now();
  while (Date.now() - start < maxMs) {
    await sleep(100);
    if (calls.length !== n) { n = calls.length; since = Date.now(); }
    if (Date.now() - since >= quietMs) return true;
  }
  return false;
}

// ── 1. The template, in its live shape: boot the base once with no template file ─────────────────
let TEMPLATE_FILE;
{
  const dir = makeDataDir("template-seed", {});
  const mk = await startMock({ stages: {} });
  const h = await bootServer(BASE_APP, dir, mk.url, false, "template seed (CRM_BASE_APP)");
  await sleep(500);
  await stopServer(h);
  try { mk.srv.close(); live.delete(mk.srv); } catch {}
  let list = null;
  try { list = JSON.parse(fs.readFileSync(path.join(dir.data, "service-templates.json"), "utf8")); } catch {}
  if (!Array.isArray(list) || list.length !== 1 || list[0]?.name !== "VAT Return") couldNotLook(`the seed boot did not write one "VAT Return" template: ${cap(J(list), 200)}`);
  const t = list[0];
  const stages = Object.keys(t.stages || {}); const tasks = Object.values(t.stages || {}).reduce((n, a) => n + (Array.isArray(a) ? a.length : 0), 0);
  const stripped = [];
  for (const k of ["id", "crm"]) if (k in t) { stripped.push(`${k}=${J(t[k])}`); delete t[k]; }
  console.log(`TEMPLATE  built by booting CRM_BASE_APP (${BASE_APP}) on a DATA_DIR with no service-templates.json and copying the file it wrote.`);
  console.log(`TEMPLATE  "${t.name}": ${stages.length} stages, ${tasks} tasks, stagePhases ${t.stagePhases && typeof t.stagePhases === "object" ? `declared for ${Object.keys(t.stagePhases).length} stage(s)` : "ABSENT"}, builtin=${t.builtin}, archived=${t.archived}, id ${stripped.length ? `STRIPPED (${stripped.join(" ")})` : "absent"}`);
  if (stages.length !== 6 || tasks !== 19 || !t.stagePhases || typeof t.stagePhases !== "object") couldNotLook("the seeded template is not the live shape (6 stages, 19 tasks, stagePhases)");
  TEMPLATE_FILE = list;
}
const TEMPLATE = TEMPLATE_FILE[0];
const DECOY = { name: "Fixture Decoy Service", stages: { "Decoy Intake": [{ name: "Collect the decoy papers", requires: "document" }, { name: "Confirm the decoy scope", requires: "message" }],
  "Decoy Wrap-up": [{ name: "Close the decoy file", requires: "either" }] }, stagePhases: { "decoy intake": "internal", "decoy wrap-up": "internal" }, builtin: false, archived: false };
const TEMPLATE_SETS = { vat: TEMPLATE_FILE, decoy: [DECOY, ...TEMPLATE_FILE] };
const unchangedBody = () => ({ name: "VAT Return", stages: TEMPLATE.stages, stagePhases: TEMPLATE.stagePhases });
// (e): the first VAT stage and the assignment templates (named-templates.json, the shape POST /named-templates
// stores). The template with no default manager comes FIRST, so a lookup that matched a null default would
// reach it before manager 77's.
const FIRST_STAGE = Object.keys(TEMPLATE.stages)[0];
const FIRST_STAGE_TASKS = TEMPLATE.stages[FIRST_STAGE].length;
const TEMPLATE_TASKS = Object.values(TEMPLATE.stages).reduce((n, a) => n + a.length, 0);   // 19 (asserted above)
const NAMED_TEMPLATES = [
  { id: 1, name: "Fixture Assignment Without Default", stages: { [FIRST_STAGE]: NULL_DEFAULT_ASSIGNEE }, defaultForManagerId: null, createdAt: "2026-06-25T09:00:00.000Z" },
  { id: 2, name: "Fixture Assignment For Manager 77", stages: { [FIRST_STAGE]: ASSIGNEE }, defaultForManagerId: 77, createdAt: "2026-06-25T09:00:00.000Z" },
];
// (f): the body the UI's Edit setup sends for a row. ClosingsView builds the modal from the row
// ({ type: en.type || "retainer", cadence: en.cadence || "monthly", ongoing: !!en.ongoing,
// durationMonths: en.durationMonths || 12, managerId: en.managerId || "" }) and App.jsx saveEngSetup sends
// { type, cadence, ongoing: !!ongoing, durationMonths: Number(durationMonths) || 12,
// managerId: managerId ? Number(managerId) : undefined, durationConfirmed: true } through JSON.stringify.
function editSetupBody(en) {
  const m = { type: en.type || "retainer", cadence: en.cadence || "monthly", ongoing: !!en.ongoing, durationMonths: en.durationMonths || 12, managerId: en.managerId || "" };
  return JSON.parse(JSON.stringify({ type: m.type, cadence: m.cadence, ongoing: !!m.ongoing, durationMonths: Number(m.durationMonths) || 12, managerId: m.managerId ? Number(m.managerId) : undefined, durationConfirmed: true }));
}
const batchWord = (batches) => (Array.isArray(batches) ? batches : []).map((b) => `${b.period}:${b.state}/${b.expectedCount}`).join(" ");

// ── 2. The scenarios ─────────────────────────────────────────────────────────────────────────────
const SCENARIOS = [
  { key: "a", title: "(a) boot with AUTO_MONTHLY_ENGAGEMENTS_ENABLED=true; the startup job runs", auto: true,
    async run(h, mk, notes) {
      // The startup trigger fires 5 s after module load. Wait past it, then until the job has gone quiet.
      while (Date.now() - h.bootAt < 7000) await sleep(200);
      const settled = await quiet(mk.calls, 2500, 60000);
      const first = mk.calls.find((c) => c.call.model === "project.milestone");
      notes.push(`monthly job ${first ? `made its first project.milestone call ${((first.at - h.bootAt) / 1000).toFixed(1)} s after spawn` : "made NO project.milestone call"}; ${settled ? "settled" : "did not settle within 60 s"}`);
      const skip = h.logs.split(/\r?\n/).find((l) => /monthly-engagements\].*skipped/.test(l));
      if (skip) notes.push(`log: ${cap(skip.trim(), 160)}`);
      return [];
    } },
  { key: "b", title: "(b) POST /engagements/:id/materialize for each of the 7 rows, as the Administrator", auto: false,
    async run(h, mk) { return materializeAll(h, mk); } },
  { key: "c", title: "(c) Settings PUT of the template, unchanged; then materialize row 4", auto: false,
    async run(h, mk) { return saveUnchanged(h, mk); } },
  { key: "d", title: "(d) Settings rename to \"VAT Returns\"; then materialize row 4", auto: false,
    async run(h, mk, notes) { return renameThenMaterialize(h, mk, notes); } },
  { key: "a2", title: "(a2) SENSITIVITY: as (a), with a decoy template ahead of VAT Return", auto: true, templates: "decoy",
    async run(h, mk, notes) { return SCENARIOS[0].run(h, mk, notes); } },
  { key: "b2", title: "(b2) SENSITIVITY: as (b), with a decoy template ahead of VAT Return", auto: false, templates: "decoy",
    async run(h, mk) { return materializeAll(h, mk); } },
  { key: "d2", title: "(d2) SENSITIVITY: as (d), with a decoy template ahead of VAT Return", auto: false, templates: "decoy",
    async run(h, mk, notes) { return renameThenMaterialize(h, mk, notes); } },
  { key: "e", title: `(e) PRE-BACKFILL: periods Jul-Aug generated, no task from 2026-09 on, a default assignment template for manager 77; materialize each of the 7 rows (creates ${DUE_NEW.join(", ") || "NOTHING"})`, auto: false,
    rows: PRE_BACKFILL_ROWS, taskMonths: PRE_BACKFILL_GENERATED, named: NAMED_TEMPLATES,
    async run(h, mk, notes) { return preBackfill(h, mk, notes); } },
  { key: "f", title: "(f) Edit setup: PUT /engagements/4 with the UI's body; then GET /integrations/odoo/engagements, compared in full", auto: false, normaliseResponses: true,
    async run(h, mk, notes) { return editSetup(h, mk, notes); } },
];
// What the BASE must have done for the comparison to mean anything (the fixture's own premise).
function baseSane(key, run) {
  const r = run.responses;
  const milestones = run.calls.filter((c) => c.model === "project.milestone").length;
  if (key === "a" || key === "a2") return { ok: milestones >= 1, word: `${milestones} project.milestone call(s)` };
  if (key === "b" || key === "b2") {
    const good = r.filter((x) => x.status === 200 && x.batches === DUE_COMPLETE).length;
    return { ok: good === ROW_IDS.length, word: `${good}/${ROW_IDS.length} rows answered 200 with "${DUE_COMPLETE}"` };
  }
  if (key === "c" || key === "d") return { ok: r[0]?.status === 200 && r[1]?.status === 200 && r[1]?.batches === DUE_COMPLETE, word: `PUT ${r[0]?.status}, materialize ${r[1]?.status} "${r[1]?.batches}"` };
  if (key === "d2") return { ok: r[0]?.status === 200 && r[1]?.status === 200, word: `PUT ${r[0]?.status}, materialize ${r[1]?.status}` };
  if (key === "e") {
    // 19 tasks per row for EVERY due period from 2026-09 through CURRENT_YM, every due batch complete, and the
    // manager's default template applied: user_ids [[6,0,[4242]]] on the mapped stage, [[6,0,[]]] elsewhere.
    const perRow = TEMPLATE_TASKS * DUE_NEW.length;
    const good = r.filter((x) => x.status === 200 && x.batches === DUE_COMPLETE && x.createdTasks === perRow).length;
    const creates = run.calls.filter((c) => c.model === "project.task" && c.method === "create").map((c) => (Array.isArray(c.args?.[0]) ? c.args[0][0] : c.args?.[0]) || {});
    const mapped = creates.filter((v) => run.mappedStageId != null && v.stage_id === run.mappedStageId);
    const misassigned = creates.filter((v) => J(v.user_ids) !== J([[6, 0, v.stage_id === run.mappedStageId ? [ASSIGNEE] : []]]));
    const want = ROW_IDS.length * perRow; const wantMapped = ROW_IDS.length * FIRST_STAGE_TASKS * DUE_NEW.length;
    return { ok: DUE_NEW.length > 0 && FIRST_STAGE_TASKS > 0 && good === ROW_IDS.length && creates.length === want && mapped.length === wantMapped && misassigned.length === 0,
      word: `due periods to create ${DUE_NEW.join(",") || "NONE"}; ${good}/${ROW_IDS.length} rows answered 200 with "${DUE_COMPLETE}" and ${perRow} created; project.task.create ${creates.length}/${want}; on "${FIRST_STAGE}" (stage ${run.mappedStageId}) ${mapped.length}/${wantMapped}; user_ids not as the template maps them: ${misassigned.length}` };
  }
  if (key === "f") {
    const put = r[0]; const get = r[1];
    const ids = Array.isArray(get?.body?.engagements) ? get.body.engagements.map((e) => Number(e?.id)).sort((x, y) => x - y) : null;
    return { ok: put?.status === 200 && put?.batches === DUE_COMPLETE && get?.status === 200 && J(ids) === J(ROW_IDS),
      word: `PUT ${put?.status} re-materialized "${put?.batches}", GET ${get?.status} ids ${J(ids)}` };
  }
  return { ok: false, word: `no precondition for ${key}` };
}
async function materializeAll(h, mk) {
    {
      const out = [];
      for (const id of ROW_IDS) {
        const r = await api(h, "POST", `/integrations/odoo/engagements/${id}/materialize`, {});
        out.push({ id, status: r.status, batches: (r.json?.materialized?.batches || []).map((b) => `${b.period}:${b.state}/${b.expectedCount}`).join(" "), createdTasks: r.json?.materialized?.createdTasks ?? null, error: r.json?.error ?? null });
      }
      await quiet(mk.calls, 1500, 20000);
      return out;
    }
}
async function saveUnchanged(h, mk) {
    {
      const p = await api(h, "PUT", `/integrations/odoo/services/${encodeURIComponent("VAT Return")}`, unchangedBody());
      const m = await api(h, "POST", "/integrations/odoo/engagements/4/materialize", {});
      await quiet(mk.calls, 1500, 20000);
      return [{ step: "PUT unchanged", status: p.status, error: p.json?.error ?? null },
        { step: "materialize 4", status: m.status, batches: (m.json?.materialized?.batches || []).map((b) => `${b.period}:${b.state}/${b.expectedCount}`).join(" "), createdTasks: m.json?.materialized?.createdTasks ?? null, error: m.json?.error ?? null }];
    }
}
async function renameThenMaterialize(h, mk, notes) {
    {
      const p = await api(h, "PUT", `/integrations/odoo/services/${encodeURIComponent("VAT Return")}`, { ...unchangedBody(), name: "VAT Returns" });
      const m = await api(h, "POST", "/integrations/odoo/engagements/4/materialize", {});
      await quiet(mk.calls, 1500, 20000);
      const batches = m.json?.materialized?.batches || [];
      notes.push(`rename: PUT ${p.status}${p.json?.error ? ` (${p.json.error})` : ""}; crm.tag calls: ${mk.calls.filter((c) => c.call.model === "crm.tag").map((c) => c.call.method).join(",") || "none"}`);
      notes.push(`after the rename no template is named "VAT Return" (the rows' service); materialize 4 answered ${m.status}, batches ${batches.map((b) => `${b.period}:${b.state}/${b.expectedCount}`).join(" ") || "none"}, createdTasks ${m.json?.materialized?.createdTasks ?? "-"}`);
      const first = h.templatesAtStart?.[0]?.name;
      notes.push(batches.length && batches.every((b) => b.expectedCount === 19)
        ? `the old path used the RENAMED template's 19 tasks: resolvedProjectTemplate("VAT Return") finds no such name and falls back to projectTemplates[0] ("${first}"), which here is the renamed template itself`
        : `the old path did NOT use the VAT tasks: resolvedProjectTemplate("VAT Return") finds no such name and falls back to projectTemplates[0] ("${first}"); expected counts ${batches.map((b) => b.expectedCount).join("/")}, ${m.json?.materialized?.createdTasks ?? "-"} task(s) created in the VAT project, periods now ${J(m.json?.engagement?.generatedPeriods ?? null)}`);
      return [{ step: "PUT rename", status: p.status }, { step: "materialize 4", status: m.status, batches: batches.map((b) => `${b.period}:${b.state}/${b.expectedCount}`).join(" "), createdTasks: m.json?.materialized?.createdTasks ?? null }];
    }
}
async function preBackfill(h, mk, notes) {
  const out = await materializeAll(h, mk);
  const creates = mk.calls.filter((c) => c.call.model === "project.task" && c.call.method === "create").map((c) => (Array.isArray(c.call.args?.[0]) ? c.call.args[0][0] : c.call.args?.[0]) || {});
  const byAssignees = {};
  for (const v of creates) { const k = J(v.user_ids); byAssignees[k] = (byAssignees[k] || 0) + 1; }
  const stageReads = mk.calls.filter((c) => c.call.model === "project.task.type").map((c) => c.call.method);
  notes.push(`project.task.create ${creates.length} (user_ids ${J(byAssignees)}); project.task.type calls ${J(stageReads.reduce((o, m) => ({ ...o, [m]: (o[m] || 0) + 1 }), {}))}; res.users calls ${mk.calls.filter((c) => c.call.model === "res.users").length}`);
  notes.push(`answers: ${out.map((x) => `#${x.id} ${x.status} created ${x.createdTasks ?? "-"}`).join("; ")}`);
  return out;
}
async function editSetup(h, mk, notes) {
  const row = ROWS.find((r) => r.id === 4);
  const body = editSetupBody(row);
  const p = await api(h, "PUT", "/integrations/odoo/engagements/4", body);
  await quiet(mk.calls, 1500, 20000);
  const g = await api(h, "GET", "/integrations/odoo/engagements");
  await quiet(mk.calls, 1000, 10000);
  notes.push(`PUT body ${J(body)}; PUT ${p.status}${p.json?.error ? ` (${p.json.error})` : ""}, batches ${batchWord(p.json?.materialized?.batches) || "none"}; GET ${g.status}, ${Array.isArray(g.json?.engagements) ? g.json.engagements.length : "no"} engagement(s)`);
  return [
    { step: "PUT /engagements/4 (Edit setup)", status: p.status, error: p.json?.error ?? null, batches: batchWord(p.json?.materialized?.batches),
      createdTasks: p.json?.materialized?.createdTasks ?? null, engagement: p.json?.engagement ?? null },
    { step: "GET /engagements", status: g.status, body: g.json },
  ];
}
async function runScenario(app, which, sc) {
  const templates = TEMPLATE_SETS[sc.templates || "vat"];
  const dir = makeDataDir(`${sc.key}-${which}`, { templates, engagements: sc.rows || ROWS, named: sc.named });
  const mk = await startMock(TEMPLATE, sc.taskMonths || GENERATED);
  const h = await bootServer(app, dir, mk.url, sc.auto, `${sc.key} ${which}`);
  h.templatesAtStart = templates;
  const runDate = new Date().toISOString().slice(0, 10);
  const notes = [];
  const responses = await sc.run(h, mk, notes);
  await stopServer(h);
  try { mk.srv.close(); live.delete(mk.srv); } catch {}
  const read = (f) => { try { return JSON.parse(fs.readFileSync(path.join(dir.data, f), "utf8")); } catch { return "<unreadable>"; } };
  return { app, runDate, calls: mk.calls.map((c) => c.call), unknown: [...new Set(mk.st.unknown)], engagements: read("engagements.json"), templates: read("service-templates.json"), responses, notes,
    runDateEnd: new Date().toISOString().slice(0, 10),
    mappedStageId: (mk.st.tables["project.task.type"] || []).find((t) => t.name === FIRST_STAGE)?.id ?? null };
}

// ── 3. Comparison ────────────────────────────────────────────────────────────────────────────────
const normalised = [];
function normEngagements(list, run, which, key) {
  if (!Array.isArray(list)) return list;
  const dates = new Set([run.runDate, run.runDateEnd]);
  const hit = [];
  const out = list.map((e) => {
    if (e && typeof e === "object" && typeof e.lastRun === "string" && dates.has(e.lastRun)) {
      hit.push(`#${e.id}=${e.lastRun}`);
      return { ...e, lastRun: "<RUN_DATE>" };
    }
    return e;
  });
  if (hit.length) normalised.push(`(${key}) ${which}: engagements.json lastRun → "<RUN_DATE>" on ${hit.join(" ")}`);
  return out;
}
// The same rule on the engagements an HTTP answer carries: a PUT echo's `engagement` and a GET's
// `body.engagements`. Applied only to scenarios that declare `normaliseResponses` ((f)); every other
// scenario's answers are compared exactly as before.
function normResponses(responses, run, which, key) {
  if (!Array.isArray(responses)) return responses;
  const dates = new Set([run.runDate, run.runDateEnd]);
  const hit = [];
  const one = (e, where) => {
    if (!(e && typeof e === "object" && typeof e.lastRun === "string" && dates.has(e.lastRun))) return e;
    hit.push(`${where} #${e.id}=${e.lastRun}`);
    return { ...e, lastRun: "<RUN_DATE>" };
  };
  const out = responses.map((r) => {
    if (!r || typeof r !== "object") return r;
    const c = { ...r };
    if (c.engagement && typeof c.engagement === "object") c.engagement = one(c.engagement, `${c.step} echo`);
    if (c.body && typeof c.body === "object" && Array.isArray(c.body.engagements)) c.body = { ...c.body, engagements: c.body.engagements.map((e) => one(e, c.step)) };
    return c;
  });
  if (hit.length) normalised.push(`(${key}) ${which}: http answers lastRun → "<RUN_DATE>" on ${hit.join(", ")}`);
  return out;
}
function firstDiffs(a, b, max = 6) {
  const out = [];
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n && out.length < max; i++) {
    const x = J(canon(a[i] ?? null)); const y = J(canon(b[i] ?? null));
    if (x !== y) out.push(`    #${i}\n      base: ${cap(a[i] === undefined ? "<none>" : x, 300)}\n      fix : ${cap(b[i] === undefined ? "<none>" : y, 300)}`);
  }
  return out;
}
// Row by row, field by field: which engagement, which field, base value vs fix value.
function fieldDiffs(a, b, max = 30) {
  const out = [];
  for (let i = 0; i < Math.max(a.length, b.length) && out.length < max; i++) {
    const x = a[i]; const y = b[i];
    if (!x || !y || typeof x !== "object" || typeof y !== "object") { if (J(canon(x ?? null)) !== J(canon(y ?? null))) out.push(`    #${i}: base ${cap(J(x ?? "<none>"), 200)} | fix ${cap(J(y ?? "<none>"), 200)}`); continue; }
    for (const k of [...new Set([...Object.keys(x), ...Object.keys(y)])]) {
      if (J(canon(x[k])) !== J(canon(y[k]))) out.push(`    engagement #${x.id ?? y.id}.${k}: base ${cap(J(x[k] === undefined ? "<absent>" : x[k]), 160)} | fix ${cap(J(y[k] === undefined ? "<absent>" : y[k]), 160)}`);
    }
  }
  return out;
}
function compareTemplates(base, fix) {
  if (!Array.isArray(base) || !Array.isArray(fix)) return { ok: false, lines: [`    not both arrays (base ${typeof base}, fix ${typeof fix})`] };
  const lines = []; let ok = base.length === fix.length;
  if (!ok) lines.push(`    template count differs: base ${base.length}, fix ${fix.length}`);
  for (let i = 0; i < Math.max(base.length, fix.length); i++) {
    const b = base[i]; const f = fix[i];
    if (!b || !f) { ok = false; lines.push(`    #${i}: missing on ${b ? "fix" : "base"}`); continue; }
    const strip = (t) => { const c = { ...t }; delete c.id; delete c.crm; return c; };
    if (J(canon(strip(b))) !== J(canon(strip(f)))) {
      ok = false;
      const keys = [...new Set([...Object.keys(b), ...Object.keys(f)])].filter((k) => k !== "id" && k !== "crm" && J(canon(b[k])) !== J(canon(f[k])));
      lines.push(`    #${i} "${b.name}": differs beyond id/crm in ${keys.join(", ")}`);
      for (const k of keys.slice(0, 4)) lines.push(`      ${k}: base ${cap(J(b[k] === undefined ? "<absent>" : b[k]), 160)} | fix ${cap(J(f[k] === undefined ? "<absent>" : f[k]), 160)}`);
    }
    if ("id" in f && !TEMPLATE_ID_RE.test(String(f.id))) { ok = false; lines.push(`    #${i}: the fix's id ${J(f.id)} is not well-formed`); }
    if (REQUIRE_IDS && !("id" in f)) { ok = false; lines.push(`    #${i} "${f.name}": the fix carries NO id (ids are required: CRM_REQUIRE_IDS or differing roots)`); }
    if ("crm" in f && !(f.crm && typeof f.crm === "object" && Object.keys(f.crm).sort().join(",") === "family,suggestedType" && f.crm.family === null && f.crm.suggestedType === null)) {
      ok = false; lines.push(`    #${i} "${f.name}": crm ${J(f.crm)} — no scenario sets it, so only absent or { family: null, suggestedType: null } is allowed`);
    }
    // BUILDER EDIT (22 Sep): the fixture carries no id (stripped above), so an id on either side was assigned
    // during the run, at random (contract §1.2). Two builds that both assign ids hold two different values by
    // design. They are compared by SHAPE, not value. The earlier check ("an existing id changed") failed every
    // run of a build against itself.
    if ("id" in b && !TEMPLATE_ID_RE.test(String(b.id))) { ok = false; lines.push(`    #${i}: the base's id ${J(b.id)} is not well-formed`); }
    if ("id" in b && !("id" in f)) { ok = false; lines.push(`    #${i}: the base assigned an id and the fix did not`); }
    if ("id" in b && "id" in f && b.id !== f.id) lines.push(`    #${i}: both builds assigned an id (random values differ: allowed)`);
    if ("id" in f && !("id" in b)) lines.push(`    #${i} "${b.name}": id added ${f.id}${"crm" in f ? `, crm ${J(f.crm)}` : ""} (allowed)`);
  }
  return { ok, lines };
}
const results = [];
let allOk = true;
// Round 7's one declared call normalisation (header, NORMALISATION): crm.tag, in (d) and (d2) only.
const CRM_TAG_EXCLUDED = new Set(["d", "d2"]);
const crmTagMethods = (calls) => calls.filter((c) => c.model === "crm.tag").map((c) => c.method);
console.log(`MODE  ids on the fix ${REQUIRE_IDS ? "REQUIRED" : "not required"} (${process.env.CRM_REQUIRE_IDS ? `CRM_REQUIRE_IDS=${process.env.CRM_REQUIRE_IDS}` : BASE_APP === FIX_APP ? "same root" : "roots differ"}); due periods ${DUE_COMPLETE}; (e) creates ${DUE_NEW.join(", ") || "NOTHING (its premise will fail)"}; run date ${new Date().toISOString().slice(0, 10)} UTC, month ${CURRENT_YM} local`);
for (const sc of SCENARIOS) {
  const base = await runScenario(BASE_APP, "base", sc);
  const fix = await runScenario(FIX_APP, "fix", sc);
  let baseCalls = base.calls; let fixCalls = fix.calls; let tagOk = true; let tagLine = null;
  if (CRM_TAG_EXCLUDED.has(sc.key)) {
    const bt = crmTagMethods(base.calls); const ft = crmTagMethods(fix.calls);
    tagOk = ft.length === 0 && (bt.length === 0 || J(bt) === J(["search_read", "create"]));
    baseCalls = base.calls.filter((c) => c.model !== "crm.tag"); fixCalls = fix.calls.filter((c) => c.model !== "crm.tag");
    tagLine = `crm.tag excluded from the call comparison: base ${J(bt)}, fix ${J(ft)} — ${tagOk ? "as declared" : "NOT as declared (the fix must make none; the base none or exactly search_read then create)"}`;
    normalised.push(`(${sc.key}) ${tagLine}`);
  }
  const callsSame = J(canon(baseCalls)) === J(canon(fixCalls));
  const eb = normEngagements(base.engagements, base, "base", sc.key); const ef = normEngagements(fix.engagements, fix, "fix", sc.key);
  if (base.runDate !== fix.runDate) console.log(`  WARNING: the two builds ran on different UTC dates (${base.runDate} / ${fix.runDate}); a created task's date_deadline is staggered from today`);
  const engSame = J(canon(eb)) === J(canon(ef));
  const tpl = compareTemplates(base.templates, fix.templates);
  const rb = sc.normaliseResponses ? normResponses(base.responses, base, "base", sc.key) : base.responses;
  const rf = sc.normaliseResponses ? normResponses(fix.responses, fix, "fix", sc.key) : fix.responses;
  const respSame = J(canon(rb)) === J(canon(rf));
  const noUnknown = base.unknown.length === 0 && fix.unknown.length === 0;
  const sane = baseSane(sc.key, base);
  const ok = callsSame && tagOk && engSame && tpl.ok && respSame && noUnknown && sane.ok;
  allOk = allOk && ok;
  console.log(`\n${ok ? "PASS" : "FAIL"}  ${sc.title}`);
  console.log(`  odoo calls        ${callsSame ? "IDENTICAL" : "DIFFER"}  (base ${base.calls.length}, fix ${fix.calls.length}; by model base ${J(countBy(base.calls))} fix ${J(countBy(fix.calls))})`);
  if (tagLine) console.log(`  NORMALISED        ${tagLine}`);
  if (!callsSame) console.log(firstDiffs(baseCalls, fixCalls).join("\n"));
  console.log(`  engagements.json  ${engSame ? "IDENTICAL" : "DIFFER"}`);
  if (!engSame) console.log(fieldDiffs(Array.isArray(eb) ? eb : [eb], Array.isArray(ef) ? ef : [ef]).join("\n"));
  console.log(`  service-templates ${tpl.ok ? "EQUIVALENT (differs at most by an added id/crm)" : "DIFFER"}`);
  if (tpl.lines.length) console.log(tpl.lines.join("\n"));
  console.log(`  http answers      ${respSame ? "IDENTICAL" : "DIFFER"}`);
  if (!respSame && sc.normaliseResponses) {
    // A whole answer is too long to read capped; name the engagement and the field that differs as well.
    const rl = Array.isArray(rb) ? rb : [rb]; const fl = Array.isArray(rf) ? rf : [rf];
    console.log(firstDiffs(rl, fl).join("\n"));
    const echoes = (l) => l.map((x) => x?.engagement).filter((e) => e && typeof e === "object");
    const listed = (l) => l.find((x) => Array.isArray(x?.body?.engagements))?.body.engagements || [];
    const lines = [...fieldDiffs(echoes(rl), echoes(fl)), ...fieldDiffs(listed(rl), listed(fl))];
    if (lines.length) console.log(lines.join("\n"));
  }
  console.log(`  base premise      ${sane.ok ? "HOLDS" : "BROKEN"} (${sane.word})`);
  console.log(`  mock evaluation   ${noUnknown ? "COMPLETE" : "INCOMPLETE"}`);
  console.log(`  responses         base ${cap(J(rb), 600)}`);
  console.log(`                    fix  ${cap(J(rf), 600)}`);
  for (const n of base.notes) console.log(`  note (base)       ${n}`);
  for (const n of fix.notes) console.log(`  note (fix)        ${n}`);
  if (base.unknown.length || fix.unknown.length) console.log(`  mock could not evaluate: base ${J(base.unknown)} fix ${J(fix.unknown)}`);
  results.push({ scenario: sc.key, ok, callsSame, crmTagAsDeclared: tagOk, engSame, templatesOk: tpl.ok, respSame, noUnknown, baseSane: sane, baseCalls: base.calls.length, fixCalls: fix.calls.length, templateLines: tpl.lines,
    baseResponses: rb, fixResponses: rf, baseNotes: base.notes, fixNotes: fix.notes });
}
function countBy(calls) { const o = {}; for (const c of calls) { const k = c.model ? `${c.model}.${c.method}` : `${c.service}.${c.method}`; o[k] = (o[k] || 0) + 1; } return o; }
console.log(`\nNORMALISED (time-varying values; and the declared crm.tag exclusion in (d)/(d2)): ${normalised.length ? `\n  ${normalised.join("\n  ")}` : "nothing"}`);
console.log(`PROXY TRAP (requests that tried to leave loopback): ${trapped.length ? trapped.join("; ") : "none"}`);
console.log(`BASE=${BASE_APP}\nFIX =${FIX_APP}\nVERDICT ${allOk ? "EQUIVALENT" : "DIFFERENT"} — ${results.filter((r) => r.ok).length}/${results.length} scenarios pass`);
if (process.env.CRM_OUT) fs.writeFileSync(process.env.CRM_OUT, JSON.stringify({ allOk, results, normalised, trapped }, null, 1));
finish(allOk ? 0 : 1);
