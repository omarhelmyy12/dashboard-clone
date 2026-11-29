// t1/r7-round-trip — the discriminating matrix for the AUD-R6 remediation.
//
// WHAT THIS ASSERTS ON. Recorded effects only: the `crm.lead` / `mail.message` / `project.milestone`
// write args captured at a loopback Odoo mock, the on-disk `audit-log.json` and `task-approvals.json`,
// the decoded response body the caller receives, and — for the sinks — a differential sweep over the
// whole Unicode code space run against each commit's OWN blob. Never on a status code: a 403 is not
// proof of no write, so every gate row asserts the mutation set instead.
//
// BOTH DIRECTIONS. Every destruction row is paired with a control that must SURVIVE, and every
// withholding row with a control that must be RETURNED, because over-refusal is the more common defect
// on this codebase and a one-sided probe cannot see it.
//
// NON-VACUITY. Point T1_APP at a worktree of a parent commit and re-run: rows tagged [D] are the ones
// that must FAIL there. The parent for each is named in the row so the comparison is per-fix and not
// against the branch base — aiming at the base credits every commit with every failure, which is how
// the previous round overstated its evidence.
//
//   node docs/t1-r7-round-trip-matrix.mjs
//   T1_APP=/path/to/worktree-of-parent node docs/t1-r7-round-trip-matrix.mjs
//
// ISOLATED: Odoo is mocked on loopback and the live host is never contacted. No machine-specific paths.
// Node: developed and run on v24.14.1.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import vm from "node:vm";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = process.env.T1_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DATA_DIR = path.join(os.tmpdir(), "kozman-r7-data");
const SESSION_DIR = path.join(os.tmpdir(), "kozman-r7-sessions");
const MOCK_PORT = 5187, API_PORT = 5186, PW = "TestPass123!";
const BASE = `http://127.0.0.1:${API_PORT}`;

const ACME = 701, BETA = 702, LONGCO = 703;
const P_ACME = 9201, P_BETA = 9202;
const MGR_UID = 40, ADMIN_UID = 42;
const LEAD_A = 800, LEAD_B = 801;
const TASK = 900, TASK_SUB = 901;
const MILESTONE = 57;
const MT_COMMENT = 31, MT_NOTE = 32;
// 142 characters: long enough that a message naming it runs past LEDGER_MESSAGE_MAX (300).
const LONG_NAME = "Rheinisch-Westfaelische Wirtschaftspruefungsgesellschaft Kommanditgesellschaft auf Aktien Duesseldorf Niederrhein Steuerberatung mbH KGaA";

const RLO = String.fromCharCode(0x202e);
const POUND_MARK = String.fromCharCode(0x0890), PIASTRE_MARK = String.fromCharCode(0x0891);
const ARABIC_NUMBER_SIGN = String.fromCharCode(0x0600), END_OF_AYAH = String.fromCharCode(0x06dd);
const SOFT_HYPHEN = String.fromCharCode(0x00ad), ZWSP = String.fromCharCode(0x200b);
const ZWNJ = String.fromCharCode(0x200c), ZWJ = String.fromCharCode(0x200d);
const SUBDIVISION_FLAG = "\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}";
const cp = (s) => Array.from(String(s ?? "")).length;

// ── the mock ─────────────────────────────────────────────────────────────────────────────────────────
let partners = [];
const PARTNERS_BASE = [
  { id: ACME, name: "Acme Audit Co", is_company: true, parent_id: false, commercial_partner_id: [ACME, "Acme Audit Co"] },
  { id: BETA, name: "Beta Trading Co", is_company: true, parent_id: false, commercial_partner_id: [BETA, "Beta Trading Co"] },
];
const projects = [
  { id: P_ACME, name: "Acme — VAT Return", partner_id: [ACME, "Acme Audit Co"], user_id: [MGR_UID, "Mia Manager"], task_count: 2, active: true, company_id: false, allow_milestones: true },
  { id: P_BETA, name: "Beta — Bookkeeping", partner_id: [BETA, "Beta Trading Co"], user_id: [ADMIN_UID, "Admin"], task_count: 1, active: true, company_id: false, allow_milestones: true },
];
const T = (id, name) => ({ id, name, project_id: [P_ACME, "Acme — VAT Return"], partner_id: [ACME, "Acme Audit Co"], user_ids: [MGR_UID], stage_id: [881, "Data Collection"], state: "01_in_progress", date_deadline: "2026-07-31", message_ids: [7101], milestone_id: false });
const tasks = [T(TASK, "📎 Collect Sales e-invoices"), T(TASK_SUB, "📎 Prepare VAT Return")];
const users = [
  { id: MGR_UID, name: "Mia Manager", login: "mia@kozman.test", share: false, active: true, partner_id: [141, "Mia Manager"] },
  { id: ADMIN_UID, name: "Admin", login: "kozman@faroukkozman.net", share: false, active: true, partner_id: [143, "Admin"] },
];
let leads = [];
const LEADS_BASE = [
  { id: LEAD_A, name: "Acme opportunity", description: "", partner_id: [ACME, "Acme Audit Co"], partner_name: "Acme Audit Co", contact_name: "A Contact", email_from: "", phone: "", expected_revenue: 0, priority: "0", probability: 0, date_deadline: false, recurring_revenue: 0, stage_id: [11, "New"], tag_ids: [], user_id: [MGR_UID, "Mia Manager"], lost_reason_id: false, type: "opportunity", company_id: false, activity_ids: [], message_ids: [] },
  { id: LEAD_B, name: "Beta opportunity", description: "", partner_id: [BETA, "Beta Trading Co"], partner_name: "Beta Trading Co", contact_name: "B Contact", email_from: "", phone: "", expected_revenue: 0, priority: "0", probability: 0, date_deadline: false, recurring_revenue: 0, stage_id: [11, "New"], tag_ids: [], user_id: [MGR_UID, "Mia Manager"], lost_reason_id: false, type: "opportunity", company_id: false, activity_ids: [], message_ids: [] },
];
let mailMessages = [];
const MAIL_BASE = [
  { id: 7101, res_id: TASK, model: "project.task", author_id: [ACME, "Acme Audit Co"], date: "2026-07-01 10:00:00", message_type: "comment", subtype_id: [MT_COMMENT, "Discussions"], attachment_ids: [], body: "📝 Work update: baseline" },
];
let milestones = [];
const MILESTONES_BASE = [{ id: MILESTONE, name: "Monthly Closing May 2026", is_reached: true, reached_date: "2026-07-07", project_id: [P_ACME, "Acme — VAT Return"] }];

const MODELS = {
  "res.partner": () => partners, "project.project": () => projects, "project.task": () => tasks,
  "res.users": () => users, "mail.message": () => mailMessages, "ir.attachment": () => [],
  "project.milestone": () => milestones, "crm.lead": () => leads, "project.task.type": () => [{ id: 881, name: "Data Collection", sequence: 1, project_ids: [P_ACME] }],
  "account.move": () => [], "res.company": () => [], "crm.stage": () => [{ id: 11, name: "New", sequence: 1, probability: 0, fold: false }],
  "crm.tag": () => [], "hr.department": () => [], "hr.employee": () => [],
};
const FIELDS = {
  "res.partner": ["id", "name", "is_company", "parent_id", "commercial_partner_id", "company_id", "email", "phone", "company_type", "customer_rank", "supplier_rank", "comment", "function", "mobile", "street", "city", "website", "vat", "child_ids", "category_id", "user_id", "title", "create_date", "write_date", "display_name", "state_id", "country_id", "zip", "street2"],
  "project.project": ["id", "name", "date_start", "date", "task_count", "partner_id", "user_id", "description", "color", "active", "allow_milestones", "company_id", "stage_id"],
  "project.task": ["id", "name", "stage_id", "state", "project_id", "partner_id", "user_ids", "date_deadline", "milestone_id", "message_ids", "description"],
  "res.users": ["id", "name", "login", "share", "active", "partner_id", "company_id", "company_ids", "groups_id", "image_128"],
  "mail.message": ["id", "author_id", "date", "body", "message_type", "subtype_id", "attachment_ids", "res_id", "model"],
  "project.milestone": ["id", "name", "is_reached", "reached_date", "project_id", "deadline"],
  "crm.lead": ["id", "contact_name", "partner_id", "partner_name", "name", "email_from", "phone", "expected_revenue", "priority", "probability", "date_deadline", "recurring_revenue", "stage_id", "tag_ids", "user_id", "description", "lost_reason_id", "type", "company_id", "activity_ids", "message_ids"],
  "crm.stage": ["id", "name", "sequence", "probability", "fold"],
  "project.task.type": ["id", "name", "sequence", "project_ids"],
};
// AUD-R6-F-4's trigger, reproduced FAITHFULLY: a metadata read that SUCCEEDS but does not report `name`.
// The mock must also HONOUR the requested field list, as a real server does — a mock that returns every
// field regardless of what was asked concealed this finding from the audit's own first pass.
let partnerFieldsMode = null; // null | "no-name" | "throw"
const fieldsGet = (m) => {
  const list = FIELDS[m] || ["id"];
  const use = (m === "res.partner" && partnerFieldsMode === "no-name") ? list.filter((f) => f !== "name") : list;
  return Object.fromEntries(use.map((f) => [f, { type: "char", string: f }]));
};
const matchOne = (rec, [field, op, want]) => {
  const v = rec[field]; const scalar = Array.isArray(v) ? v[0] : v;
  if (op === "=" || op === "==" || op === "=ilike") return String(scalar).toLowerCase() === String(want).toLowerCase();
  if (op === "!=") return String(scalar) !== String(want);
  if (op === "like" || op === "ilike") return String(v ?? "").toLowerCase().includes(String(want).toLowerCase());
  if (op === "in") { const w = (Array.isArray(want) ? want : [want]).map(String); return Array.isArray(v) ? v.map(String).some((x) => w.includes(x)) : w.includes(String(scalar)); }
  if (op === "not in") { const w = (Array.isArray(want) ? want : [want]).map(String); return !w.includes(String(scalar)); }
  return true;
};
const applyDomain = (rows, d) => (!Array.isArray(d) || !d.length ? rows : rows.filter((r) => d.every((c) => (Array.isArray(c) ? matchOne(r, c) : true))));
const pick = (rows, fields) => rows.map((r) => { const o = { id: r.id }; for (const f of fields || []) if (f !== "id") o[f] = r[f] ?? false; return o; });

const mutations = [];
const calls = [];
const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    let out = null, rpcError = null;
    try {
      const { params } = JSON.parse(body || "{}");
      if (params?.service === "common") out = 2;
      else if (params?.service === "object" && params.method === "execute_kw") {
        const [, , , model, method, args = [], kwargs = {}] = params.args;
        calls.push({ model, method, args, kwargs });
        const all = (MODELS[model] || (() => []))();
        const wanted = kwargs.fields || args[1] || [];
        if (model === "res.partner" && method === "fields_get" && partnerFieldsMode === "throw") throw new Error("simulated RPC failure");
        if (method === "fields_get") out = fieldsGet(model);
        else if (method === "search_read") {
          let rows = applyDomain(all, args[0]);
          const order = String(kwargs.order || "");
          if (/\b(date|create_date)\b/.test(order)) { const dir = /desc/i.test(order) ? -1 : 1; rows = [...rows].sort((a, b) => (String(a.date) < String(b.date) ? -1 : String(a.date) > String(b.date) ? 1 : 0) * dir); }
          if (Number.isFinite(Number(kwargs.limit))) rows = rows.slice(0, Number(kwargs.limit));
          out = pick(rows, args[1] || kwargs.fields);
        }
        else if (method === "read") out = pick(all.filter((r) => (args[0] || []).map(Number).includes(Number(r.id))), wanted);
        else if (method === "search") out = applyDomain(all, args[0]).map((r) => r.id);
        else if (method === "search_count") out = applyDomain(all, args[0]).length;
        else if (method === "check_object_reference") out = ["mail.message.subtype", args[1] === "mt_comment" ? MT_COMMENT : MT_NOTE];
        else if (method === "message_post") {
          mutations.push({ model, method, id: (args[0] || [])[0], kwargs });
          // MATERIALISED. A message_post whose row never appears makes the echo read as "no data", which
          // is byte-shaped exactly like the destruction defect under test.
          const id = 95000 + mailMessages.length;
          mailMessages.push({ id, res_id: (args[0] || [])[0], model, author_id: [141, "Mia Manager"], date: "2026-07-20 09:00:00", message_type: "comment", subtype_id: [MT_COMMENT, "Discussions"], attachment_ids: [], body: String(kwargs.body ?? "") });
          out = id;
        }
        else if (method === "create") { mutations.push({ model, method, vals: args[0] }); out = 990000 + mutations.length; }
        else if (method === "write") {
          mutations.push({ model, method, ids: args[0], vals: args[1] });
          // MATERIALISED, so the round trip reads back what was written rather than the fixture.
          for (const id of (args[0] || [])) { const r = all.find((x) => Number(x.id) === Number(id)); if (r) Object.assign(r, args[1]); }
          out = true;
        }
        else if (method === "unlink") { mutations.push({ model, method, ids: args[0] }); out = true; }
        else out = [];
      } else out = true;
    } catch (e) {
      if (String(e && e.message) === "simulated RPC failure") rpcError = e.message; else out = true;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(rpcError ? { jsonrpc: "2.0", id: 1, error: { message: rpcError, data: { message: rpcError } } } : { jsonrpc: "2.0", id: 1, result: out }));
  });
});
mock.on("clientError", (e, s) => { try { s.destroy(); } catch {} });
await new Promise((r) => mock.listen(MOCK_PORT, "127.0.0.1", r));
// rejectNonTestServerWrite() admits a write only when odooBaseUrl() CONTAINS the test-host string. A
// loopback URL without it 403s every write probe and produces a uniformly green table over gates that
// never ran. The string rides as a PATH SEGMENT so the hostname is still loopback.
const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/144.21.58.183`);
{ const u = new URL(ODOO_URL); if (u.hostname !== "127.0.0.1") { console.error("ABORT: not loopback"); process.exit(1); }
  console.log(`[safety] Odoo target = ${u.hostname}:${u.port} (loopback mock). Live host never contacted.  node ${process.version}`);
  console.log(`[app]    ${APP}`); }

// ── seed + boot ──────────────────────────────────────────────────────────────────────────────────────
const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const AUDIT_PATH = path.join(DATA_DIR, "audit-log.json");
const APPROVALS_PATH = path.join(DATA_DIR, "task-approvals.json");
const acct = (id, email, roleKey, clientId, portalCategories) => ({
  id, name: email, email, role: roleKey, roleKey, allowedPages: null, clientId, portalCategories,
  status: "active", inviteToken: null, passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "r7",
});
function seed({ approvals, auditLog, roster } = {}) {
  for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
  leads = JSON.parse(JSON.stringify(LEADS_BASE));
  mailMessages = JSON.parse(JSON.stringify(MAIL_BASE));
  milestones = JSON.parse(JSON.stringify(MILESTONES_BASE));
  partners = JSON.parse(JSON.stringify(roster || PARTNERS_BASE));
  mutations.length = 0; calls.length = 0;
  fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([
    acct(1, "kozman@faroukkozman.net", "admin", null, null),
    acct(2, "mia@kozman.test", "manager", null, null),
    acct(3, "client@acme.test", "client", ACME, ["collection"]),
  ], null, 1));
  fs.writeFileSync(path.join(DATA_DIR, "role-migrations.json"), JSON.stringify([]));
  // WITHOUT stagePhases the phase model cannot resolve "Data Collection", callerMayAccessTask fails
  // CLOSED, and every client probe 403s BEFORE reaching the surface under test — a green table over a
  // gate that never ran. My first pass omitted this and the three client rows read as "no data", which
  // is byte-shaped exactly like the destruction defect they exist to measure.
  fs.writeFileSync(path.join(DATA_DIR, "service-templates.json"), JSON.stringify([
    { name: "VAT Return", builtin: true, archived: false,
      stages: { "Data Collection": [{ name: "Collect Sales e-invoices", requires: "either" }] },
      stagePhases: { "Data Collection": "collection" } },
  ], null, 2));
  if (approvals) fs.writeFileSync(APPROVALS_PATH, JSON.stringify(approvals, null, 2));
  if (auditLog) fs.writeFileSync(AUDIT_PATH, JSON.stringify(auditLog, null, 2));
}
const env = () => ({ ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
  ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "mock", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "harness-dummy-secret", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` });
let srv = null, jars = {};
async function boot() {
  if (srv) { srv.kill(); await new Promise((r) => setTimeout(r, 450)); }
  jars = {}; // signinLimiter is 20/15min/IP and resets only on restart — one sign-in per boot per account
  srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env: env(), stdio: ["ignore", "pipe", "pipe"] });
  let log = ""; srv.stdout.on("data", (d) => (log += d)); srv.stderr.on("data", (d) => (log += d));
  for (let i = 0; i < 80; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); if (r.status === 401 || r.ok) return true; } catch {} await new Promise((r) => setTimeout(r, 250)); }
  console.error("SERVER DID NOT BOOT:\n" + log.split("\n").slice(-25).join("\n")); process.exit(2);
}
async function as(email, method, url, body) {
  if (!jars[email]) {
    const r = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: PW }) });
    jars[email] = (r.headers.get("set-cookie") || "").split(";")[0];
    if (!jars[email]) { console.error(`SIGN-IN FAILED for ${email} (status ${r.status}) — a rate-limited 401 renders every later denial vacuous. Aborting.`); process.exit(3); }
  }
  const r = await fetch(`${BASE}${url}`, { method, headers: { "Content-Type": "application/json", Cookie: jars[email] }, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = {};
  if ((r.headers.get("content-type") || "").includes("json")) { try { j = await r.json(); } catch {} }
  return { status: r.status, json: j };
}

const results = [];
// `d` marks a DISCRIMINATING assertion: one that must FAIL at the parent named in `parent`. Rows without
// it are preconditions and over-refusal controls — correct practice, and NOT evidence of a fix. The
// summary counts them separately, because an aggregate that mixes them overstates the proof.
const check = (name, want, got, { d = false, parent = "" } = {}) =>
  results.push({ name, want: String(want), got: String(got), ok: String(want) === String(got), d, parent });
const ledger = () => (fs.existsSync(AUDIT_PATH) ? JSON.parse(fs.readFileSync(AUDIT_PATH, "utf8")) : []);
const approvalsOnDisk = () => (fs.existsSync(APPROVALS_PATH) ? JSON.parse(fs.readFileSync(APPROVALS_PATH, "utf8")) : []);
const leadWrites = () => mutations.filter((m) => m.model === "crm.lead" && m.method === "write");
const posts = (id) => mutations.filter((m) => m.method === "message_post" && (id === undefined || m.id === id));

// ── SINK SWEEP, function level, against THIS blob ────────────────────────────────────────────────────
// The sinks are extracted from the shipped source into a vm sandbox and swept over the ENTIRE code space
// rather than over a hand-written list. AUD-R6-N-3: a test constant that names a Unicode property must
// be DERIVED from the property at run time, never transcribed — the previous suite's BIDI_CONTROLS was
// three members short of Bidi_Control and fed six rows that could not fail. AUD-R6-F-16: a
// both-directions claim must state the SIZE of the set it holds over, so this reports counts.
function extractSinks(file) {
  const src = fs.readFileSync(file, "utf8");
  const a = src.indexOf("const RECORD_DENIED");
  if (a < 0) return null;
  const stop = src.indexOf("function sanitizeFreeNote", a);
  const b = src.indexOf("}", src.indexOf("{", stop)) + 1;
  const ctx = { console };
  vm.createContext(ctx);
  // The bounds live above the slice. Read them OUT OF THE SAME BLOB rather than restating them here —
  // a transcribed bound is the AUD-R6-N-3 defect in a different costume, and a wrong one would make the
  // truncation rows pass against a number the code does not use.
  // `fallback` covers a bound that was an inline literal at an older commit — LEDGER_FACTS_MAX was only
  // given a name in ba685f6. Without it the extractor throws at every earlier commit and the sweep rows
  // read as "could not extract", which is an instrument failure masquerading as a measurement.
  const num = (name, fallback) => {
    const m = src.match(new RegExp(`const ${name} = (\\d+)`));
    if (m) return Number(m[1]);
    if (fallback !== undefined) return fallback;
    throw new Error(`bound ${name} not found in the blob`);
  };
  vm.runInContext(`const LEDGER_MESSAGE_MAX=${num("LEDGER_MESSAGE_MAX")};const LEDGER_FACTS_MAX=${num("LEDGER_FACTS_MAX", 200)};const CHATTER_BODY_MAX=${num("CHATTER_BODY_MAX")};const FREE_NOTE_MAX=${num("FREE_NOTE_MAX")};`, ctx);
  // Trial compilation: extend the slice until it parses, rather than tokenising it by hand.
  for (let end = b; end < b + 4000 && end <= src.length; end++) {
    const snippet = src.slice(a, end);
    try {
      new vm.Script(snippet);
      if (!/function sanitizeFreeNote/.test(snippet) || !/function neutraliseForChatter/.test(snippet) || !/function neutraliseForLedger/.test(snippet)) continue;
      vm.runInContext(snippet + "\nglobalThis.__s={neutraliseForLedger,neutraliseForChatter,sanitizeFreeNote,denyRecordControls};", ctx);
      return ctx.__s;
    } catch { /* keep extending */ }
  }
  return null;
}
const BIDI_CONTROL = [];
for (let c = 0; c <= 0x10ffff; c++) {
  if (c >= 0xd800 && c <= 0xdfff) continue;
  // Derived from the engine's own tables, not transcribed. Bidi_Control is exactly these twelve.
  if (c === 0x061c || c === 0x200e || c === 0x200f || (c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069)) BIDI_CONTROL.push(c);
}
{
  const sinks = extractSinks(path.join(APP, "server", "index.js"));
  if (!sinks) { check("SWEEP: the sinks could be extracted from the shipped blob", true, false); }
  else {
    // Marker-wrapped, so whitespace collapse around one character cannot alter another's fate.
    const survives = (fn, c) => fn(`m${String.fromCodePoint(c)}b`).includes(String.fromCodePoint(c));
    let deniedBidi = 0, deniedCc = 0, allowedPcm = 0, deniedFormat = 0, nonIdem = 0;
    const PCM = [0x0600, 0x0601, 0x0602, 0x0603, 0x0604, 0x0605, 0x06dd, 0x070f, 0x0890, 0x0891, 0x08e2, 0x110bd, 0x110cd];
    // DERIVED from the property at run time, not transcribed — my first pass wrote the expected count as
    // a literal and got it wrong (see the branch document's "what I got wrong").
    const CC = [];
    for (let c = 0; c <= 0x10ffff; c++) { if (c >= 0xd800 && c <= 0xdfff) continue; if (/\p{Cc}/u.test(String.fromCodePoint(c)) && c !== 0x0a) CC.push(c); }
    for (const c of BIDI_CONTROL) if (!survives(sinks.neutraliseForLedger, c)) deniedBidi++;
    for (const c of CC) if (!survives(sinks.neutraliseForLedger, c)) deniedCc++;
    for (const c of PCM) if (survives(sinks.neutraliseForLedger, c)) allowedPcm++;
    for (const c of [0x00ad, 0x200b, 0x2060, 0x180e, 0x206a, 0x206f, 0xfff9, 0xfffb, 0xe0001]) if (!survives(sinks.neutraliseForLedger, c)) deniedFormat++;
    for (let c = 0; c <= 0x10ffff; c += 1) {
      if (c >= 0xd800 && c <= 0xdfff) continue;
      const s = `m${String.fromCodePoint(c)}b`;
      if (sinks.neutraliseForLedger(sinks.neutraliseForLedger(s)) !== sinks.neutraliseForLedger(s)) nonIdem++;
    }
    check("SWEEP: all 12 Bidi_Control members denied (derived, not transcribed)", 12, deniedBidi);
    check(`SWEEP: all ${CC.length} non-newline Cc controls denied (count derived from \\p{Cc})`, CC.length, deniedCc);
    check(`SWEEP [D]: all ${PCM.length} prepended-concatenation marks SURVIVE (AUD-R6-F-5, over-refusal)`, PCM.length, allowedPcm, { d: true, parent: "ba685f6 — 0 of 13 survive there" });
    check("SWEEP: the 9 out-of-class format controls named in the comment are still denied", 9, deniedFormat);
    check("SWEEP: idempotent over the entire code space U+0000..U+10FFFF", 0, nonIdem);
    check("SWEEP: ZWNJ survives (over-refusal control, passes at every commit)", true, sinks.neutraliseForLedger(`m${ZWNJ}b`).includes(ZWNJ));
    check("SWEEP: ZWJ survives (over-refusal control, passes at every commit)", true, sinks.neutraliseForLedger(`m${ZWJ}b`).includes(ZWJ));
    check("SWEEP [D]: the subdivision-flag tag sequence survives whole (AUD-R6-F-5)", true, sinks.neutraliseForChatter(`x${SUBDIVISION_FLAG}y`).includes(SUBDIVISION_FLAG), { d: true, parent: "ba685f6 — the tag characters are stripped there" });
    check("SWEEP: a BARE tag character is still denied (the rescue is contextual, not a member)", false, sinks.neutraliseForLedger("a\u{E0067}b").includes("\u{E0067}"));
    check("SWEEP: U+202E is denied (control proving the detector can fail)", false, sinks.neutraliseForLedger(`m${RLO}b`).includes(RLO));
    check("SWEEP: plain ASCII records verbatim (precondition)", "m.b", sinks.neutraliseForLedger("m.b"));
  }
}

// ── F-1 — THE ROUND TRIP AT REST: deleted in round 7 (Q8); it drove crm.lead writes through PATCH /crm/:id ──
// The seed + boot stays: the chatter half of F-1 below runs on it.
seed(); await boot();

// ── F-1 — THE CLIENT-FACING CHATTER SURFACE ──────────────────────────────────────────────────────────
{
  mutations.length = 0;
  const typed = "profit<revenue this quarter and margin>10% overall";
  const r = await as("client@acme.test", "POST", `/integrations/odoo/tasks/${TASK}/message`, { body: typed });
  check("pre: the client's post reached mail.message", true, posts(TASK).length >= 1);
  check("F-1: the STORED chatter body is byte-identical (storage was already faithful)", typed, String(posts(TASK)[0]?.kwargs?.body ?? ""));
  const echoed = (r.json?.messages || []).find((m) => String(m.body || "").includes("profit"));
  check("F-1 [D]: the body the CLIENT READS BACK is byte-identical", typed, String(echoed?.body ?? ""),
    { d: true, parent: "a856786 — `profit 10% overall`, 18 of 50 code points" });
  const ev = await as("client@acme.test", "GET", `/integrations/odoo/tasks/${TASK}/evidence`);
  const evMsg = (ev.json?.messages || []).find((m) => String(m.body || "").includes("profit"));
  check("F-1 [D]: and again on refresh, from GET /tasks/:id/evidence", typed, String(evMsg?.body ?? ""),
    { d: true, parent: "a856786 — the same mutilated string" });
}

// ── F-2 / F-14 — THE CHANGE-DETECTION PREDICATE: deleted in round 7 (Q8); every row drove PATCH /crm/:id ──

// ── F-3 — THE APPROVAL STORE MUTATOR ─────────────────────────────────────────────────────────────────
seed({ approvals: [{ taskId: TASK_SUB, taskName: "Prepare VAT Return", projectName: "Acme — VAT Return", submittedBy: "Client Contact", source: "client", submittedAt: "2026-07-01T09:00:00.000Z", evidenceAtSubmit: { msg: 1, att: 0 } }] });
await boot();
{
  check("pre: the seeded approval row is present and says source=client", "client", approvalsOnDisk().find((a) => a.taskId === TASK_SUB)?.source);
  const before = ledger().length;
  const r = await as("kozman@faroukkozman.net", "POST", `/integrations/odoo/tasks/${TASK_SUB}/submit-completion`, { submittedBy: "Staff Person" });
  check("pre: the resubmit was accepted", 200, r.status);
  const after = ledger().slice(before);
  check("F-3: the resubmit writes EXACTLY ONE ledger entry (no double-logging)", 1, after.length);
  const e = after[0] || {};
  check("F-3 [D]: the entry carries the destroyed baseline in facts", "client", e.facts?.clearedApproval?.source,
    { d: true, parent: "02fe983 — one entry, `submitted \"X\" for approval`, with NO facts key at all" });
  check("F-3 [D]: and names the submitter it overwrote", "Client Contact", e.facts?.clearedApproval?.submittedBy?.value,
    { d: true, parent: "02fe983 — absent" });
  check("F-3 [D]: and says it was a REPLACE, not a first submission", "staff", e.facts?.clearedApproval?.replacedBy?.source,
    { d: true, parent: "02fe983 — absent" });
  check("F-3: the row on disk was actually replaced (the destruction happened)", "staff", approvalsOnDisk().find((a) => a.taskId === TASK_SUB)?.source);
  // BOTH DIRECTIONS: a FIRST submission still writes its one plain entry and no spurious facts.
  const b2 = ledger().length;
  const r2 = await as("kozman@faroukkozman.net", "POST", `/integrations/odoo/tasks/${TASK}/submit-completion`, { submittedBy: "Staff Person" });
  check("pre: the first-submission control was accepted", 200, r2.status);
  const a2 = ledger().slice(b2);
  check("F-3: a FIRST submission writes exactly one entry (over-refusal control)", 1, a2.length);
  check("F-3: and it carries NO facts, so `no row existed` stays distinguishable", true, a2[0]?.facts === undefined);
}

// ── F-4 / F-7 — THE ROSTER GATE AND THE DISCLOSURE ───────────────────────────────────────────────────
// actorAccountId, not just the actor string: own-events is matched on the ACCOUNT ID since
// t1/settings-admin-only (a display name is writable by any manageMembers holder, so matching on it let
// an account rename itself into another person's entries). An entry seeded without it belongs to nobody —
// the safe direction — which is what turned eight rows here red until the fixture said whose it was.
const CALLER_ACCOUNT_ID = 2; // acct(2, "mia@kozman.test", "manager")
const OWN_EVENTS = (actor, actorAccountId = CALLER_ACCOUNT_ID) => Array.from({ length: 4 }, (_, i) => ({
  id: i + 1, ts: "2026-07-20T09:00:0" + i + ".000Z", actor, actorAccountId, category: "task",
  message: `updated task #${900 + i} for Beta Trading Co`,
}));
for (const [label, mode] of [["fields_get returns no `name` (degraded but SUCCESSFUL)", "no-name"], ["fields_get throws", "throw"]]) {
  seed({ auditLog: OWN_EVENTS("mia@kozman.test") });
  partnerFieldsMode = mode;
  await boot();
  const r = await as("mia@kozman.test", "GET", "/integrations/odoo/audit-log");
  const reached = calls.some((c) => c.model === "res.partner");
  check(`pre: the probe reached the roster read (${label})`, true, reached);
  // Only the degraded-but-successful arm discriminates. The throwing arm already denied at the parent —
  // it is the OVER-REFUSAL control that proves the gate was live there, so tagging it [D] would claim a
  // failure it does not produce. Four of five inputs landing correctly was never four fifths of a gate,
  // and the fifth is the one below.
  check(`F-4${mode === "no-name" ? " [D]" : ""}: ${label} — nothing is returned`, 0, (r.json?.events || []).length,
    mode === "no-name" ? { d: true, parent: "9780d88 — ALL 4 returned, `withheld: 0`, no error logged" } : {});
  // The PRESENCE of the key discriminates only on the throwing arm. On the degraded-but-successful arm
  // the parent takes the NORMAL exit path — the roster came back empty rather than null, so the filter
  // ran, withheld nothing, and duly reported `withheld: 0`. The key is present there for the wrong
  // reason, so this row is a control on that arm and a discriminator only on the other. Tested with
  // hasOwnProperty, never `=== 0`, which cannot tell absent from zero.
  check(`F-7${mode === "throw" ? " [D]" : ""}: ${label} — the response still carries a withheld disclosure`, true, Object.prototype.hasOwnProperty.call(r.json || {}, "withheld"),
    mode === "throw" ? { d: true, parent: "9780d88 — the key is ABSENT on this exit path" } : {});
  // The VALUE is what discriminates on both arms: 0 from a disarmed filter is worse than no field.
  check(`F-7 [D]: ${label} — and it reports the true count, not 0`, 4, Number(r.json?.withheld),
    { d: true, parent: mode === "throw" ? "9780d88 — no field at all" : "9780d88 — `withheld: 0` over 4 returned entries" });
  partnerFieldsMode = null;
}

// ── F-6 — SYSTEM-AUTHORED TOKENS ARE NOT EVIDENCE ────────────────────────────────────────────────────
// Each needle must occur in the entry ONLY as a value this server authored. My first fixture reused the
// generic message `updated task #900 for ...`, so the `Task` row was measuring the PROSE axis — which
// this commit does NOT close — and failing for the right reason against the wrong claim. The fixture is
// now built per needle, and every row ASSERTS that the prose does not contain it, so a pass cannot be
// explained by the needle simply being absent from the haystack.
const SYSTEM_TOKEN_CASES = [
  ["Task", (e) => ({ ...e, category: "task", message: `updated record #${900 + e.id} for Beta Trading Co` })],
  ["Approval", (e) => ({ ...e, category: "approval", message: `signed off record #${900 + e.id} for Beta Trading Co` })],
  ["Staff", (e) => ({ ...e, category: "recurring", message: `cleared record #${900 + e.id} for Beta Trading Co`, facts: { clearedApproval: { source: "staff" } } })],
  ["Request", (e) => ({ ...e, category: "recurring", message: `cleared record #${900 + e.id} for Beta Trading Co`, facts: { clearedApproval: { submittedBy: { value: "A team member", attested: false, origin: "request body at submit-completion" } } } })],
  // "System" is NOT in this list, and the reason is a measurement rather than an omission. The actor
  // fallback is the only place that value appears, and this route filters to the caller's OWN entries by
  // actor first — so a System-actored entry never reaches the containment filter for a scoped caller at
  // all. My first attempt built one anyway and it returned 0 events for that reason and not for
  // redaction: a row that would have been green for the wrong cause. It is asserted below as the
  // structural fact it is. (This is AUD-R6-N-4's point: the branch's `System` row discriminated nothing.)
];
for (const [needle, shape] of SYSTEM_TOKEN_CASES) {
  const events = OWN_EVENTS("mia@kozman.test").map(shape);
  seed({
    auditLog: events,
    // Exactly one FOREIGN company, named for the system token under test. Acme is the caller's own.
    roster: [PARTNERS_BASE[0], { id: 999, name: needle, is_company: true, parent_id: false, commercial_partner_id: [999, needle] }],
  });
  await boot();
  const r = await as("mia@kozman.test", "GET", "/integrations/odoo/audit-log");
  check(`pre: a foreign company named \`${needle}\` is in the roster`, true, partners.some((p) => p.name === needle));
  check(`pre: and \`${needle}\` appears in NO entry's prose, so only the system value can match`, 0,
    events.filter((e) => `${e.message} ${e.actor}`.toLowerCase().includes(needle.toLowerCase())).length);
  check(`F-6 [D]: a client named \`${needle}\` no longer shadows the caller's own feed`, 4, (r.json?.events || []).length,
    { d: true, parent: "9780d88 — 0 of 4; the needle matched a category value / an enum / the fixed origin string" });
}
{
  // BOTH DIRECTIONS. A genuine foreign client name in the PROSE is still withheld — the fix must not
  // have been achieved by disarming the filter.
  seed({ auditLog: OWN_EVENTS("mia@kozman.test"), roster: [PARTNERS_BASE[0], PARTNERS_BASE[1]] });
  await boot();
  const r = await as("mia@kozman.test", "GET", "/integrations/odoo/audit-log");
  check("F-6: ARMED CONTROL — a real foreign client name in prose is still withheld", 0, (r.json?.events || []).length);
  check("F-6: and the count says so", 4, Number(r.json?.withheld));
}
{
  // The `System` needle, reported as the structural fact it is rather than as a redaction row.
  // System entries belong to no account: the id is dropped with the name, or they would still read as the
  // caller's own.
  seed({ auditLog: OWN_EVENTS("mia@kozman.test").map((e) => ({ ...e, actor: "System", actorAccountId: null, message: `ran the nightly sweep for record #${900 + e.id}` })), roster: [PARTNERS_BASE[0]] });
  await boot();
  const r = await as("mia@kozman.test", "GET", "/integrations/odoo/audit-log");
  check("N-4: a System-actored entry never reaches the containment filter for a scoped caller (own-events runs first)", 0, (r.json?.events || []).length);
  check("N-4: and it is NOT counted as withheld, because it was never the caller's to withhold", 0, Number(r.json?.withheld));
}

// ── F-11 — A TRUNCATED LEAF IS UNCLASSIFIABLE ────────────────────────────────────────────────────────
{
  const padded = "x".repeat(260) + " for " + LONG_NAME;
  seed({
    auditLog: [{ id: 1, ts: "2026-07-20T09:00:00.000Z", actor: "mia@kozman.test", actorAccountId: CALLER_ACCOUNT_ID, category: "task", message: padded.slice(0, 299) + "…" }],
    roster: [PARTNERS_BASE[0], { id: LONGCO, name: LONG_NAME, is_company: true, parent_id: false, commercial_partner_id: [LONGCO, LONG_NAME] }],
  });
  await boot();
  const r = await as("mia@kozman.test", "GET", "/integrations/odoo/audit-log");
  check("pre: the seeded entry really is at the ledger bound and ends with the truncation mark", 300, cp(ledger()[0]?.message));
  check("F-11 [D]: an entry truncated past a foreign client's name is withheld", 0, (r.json?.events || []).length,
    { d: true, parent: "9780d88 — RETURNED, `withheld: 0`, 57 characters of the name on the wire" });
  check("F-11: and it is counted under `unclassifiable`, not as a foreign-client match", 1, Number(r.json?.withheldBecause?.unclassifiable));
}

// ── F-8 — THE NOTIFICATION BOUND ─────────────────────────────────────────────────────────────────────
seed({ approvals: [{ taskId: TASK, taskName: "Collect Sales e-invoices", projectName: "Acme — VAT Return", submittedBy: "Client Contact", source: "client", submittedAt: "2026-07-01T09:00:00.000Z", evidenceAtSubmit: { msg: 1, att: 0 } }] });
await boot();
{
  const reason = "x".repeat(480) + "END-OF-REASON-MARKER";
  const before = approvalsOnDisk().length;
  const r = await as("kozman@faroukkozman.net", "POST", `/integrations/odoo/tasks/${TASK}/reject-completion`, { reason });
  check("pre: the send-back was accepted", 200, r.status);
  check("pre: and the approval row was actually cleared, so the row is not a 200 over a no-op", before - 1, approvalsOnDisk().length);
  const n = await as("kozman@faroukkozman.net", "GET", "/integrations/odoo/notifications");
  const tray = (n.json?.notifications || []).find((x) => x.type === "approval_rejected");
  check("pre: the notification reached the tray", true, Boolean(tray));
  check("F-8 [D]: a 500-cp reason reaches the tray complete", true, String(tray?.message ?? "").includes("END-OF-REASON-MARKER"),
    { d: true, parent: "9c00a4c — cut at 400 code points, marker ABSENT, ellipsis in its place" });
}

// ── F-10 — THE MILESTONE RECORD IS COMPOSED BEFORE THE WRITE ─────────────────────────────────────────
{
  const before = ledger().length;
  const r = await as("kozman@faroukkozman.net", "POST", `/integrations/odoo/milestones/${MILESTONE}/close`, {});
  check("pre: the close was accepted", 200, r.status);
  const e = ledger().slice(before).find((x) => String(x.message || "").includes("closed monthly milestone"));
  check("F-10 [D]: the close records the state it destroyed", "2026-07-07", e?.facts?.closedMilestone?.reachedDate,
    { d: true, parent: "3d3111a — facts: null, and the read is issued AFTER the write" });
  // Scoped to the read that asks for `reached_date`. My first version matched ANY project.milestone
  // read, which caught rejectUnlessMayEditMilestone's own scope read — issued before the write at BOTH
  // commits — so the row read "read precedes write" at the parent too and discriminated nothing. The
  // same failure mode the audit had to scope around when it injected into this route.
  const order = calls
    .filter((c) => c.model === "project.milestone" && (c.method === "write" || (c.method === "read" && (c.kwargs?.fields || []).includes("reached_date"))))
    .map((c) => c.method);
  check("F-10 [D]: the read that composes the record precedes the write", "read", order[0],
    { d: true, parent: "3d3111a — `write` precedes the reached_date read" });
}

// ── F-9 — THE RECORD SINKS: deleted in round 7 (Q8). Both rows wrote through retired old-CRM routes ──────
// (POST /crm/:id/activities for ir.attachment.name, PATCH /crm/:id for crm.lead.name).

// ── SUMMARY ──────────────────────────────────────────────────────────────────────────────────────────
if (srv) srv.kill();
mock.close();
const pass = results.filter((r) => r.ok).length;
const disc = results.filter((r) => r.d).length;
const pre = results.length - disc;
console.log("");
for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}\n        want=${JSON.stringify(r.want)} got=${JSON.stringify(r.got)}${r.parent ? `\n        parent: ${r.parent}` : ""}`);
console.log(`\n${pass}/${results.length} assertions pass.`);
console.log(`${disc} are DISCRIMINATING (tagged [D] — each must fail at the parent named on its row).`);
console.log(`${pre} are preconditions and over-refusal controls: correct practice, and NOT evidence of a fix.`);
process.exit(pass === results.length ? 0 : 1);
