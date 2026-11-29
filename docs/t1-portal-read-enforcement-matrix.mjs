// T1.6-a — the portal CATEGORY grant is ENFORCED on every client-reachable read.
//
// THE HEADLINE ASSERTION IS THE ORDERING, not the trimming. A category is permission to see LESS of your
// own data — never permission to see more. So the tenant filter must run FIRST and the category trim must
// only ever REMOVE from what it produced. Trim-then-scope would let a `progress` grant pull in every other
// client's timeline, and no per-client assertion would catch it. Every category case below is therefore
// run against TWO tenants at once, and each is asserted to see only its own rows regardless of grant.
//
// The second property is the null-vs-empty cliff carried forward from T1.5:
//   null / absent => not set => BOTH sections.   [] => granted nothing => NOTHING.
// A `|| ["collection","progress"]` anywhere on the read path would silently restore a revoked grant.
//
// The third is the pair of holes the audit flagged: GET /tasks/:id/evidence and
// GET /attachments/:id/download are BOTH client-allowed and were BOTH gated on ownership alone, so a
// collection-only contact could read the chatter of, and download the firm's drafts from, INTERNAL tasks
// inside their own client's projects. Both funnel through callerMayAccessTask, so both are tested here.
//
// ISOLATED: mock Odoo on loopback, real server on an isolated port/DATA_DIR/SESSION_DIR. Never contacts
// 144.21.58.183. Non-vacuity on the parent: no `portal` block at all, [] grants receive the FULL payload,
// and the internal-task evidence/download reads return 200.
//   Run: node docs/t1-portal-read-enforcement-matrix.mjs
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = process.env.T1_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DATA_DIR = path.join(os.tmpdir(), "kozman-readenf-data");
const SESSION_DIR = path.join(os.tmpdir(), "kozman-readenf-sessions");
const MOCK_PORT = 5151, API_PORT = 5150, PW = "TestPass123!";
const BASE = `http://127.0.0.1:${API_PORT}`;

// TWO tenants. Every category case is checked against both, so a trim that widens is visible.
const ACME = 501, BETA = 502;
const P_ACME = 9001, P_BETA = 9002;
// Per-project stage ids — same names, different ids per project, exactly as real Odoo behaves.
const A_COLLECT = 661, A_PREP = 662, A_ADHOC = 665;
const B_COLLECT = 671, B_PREP = 672;

const partners = [
  { id: ACME, name: "Acme Audit Co", is_company: true, parent_id: false, commercial_partner_id: [ACME, "Acme Audit Co"] },
  { id: BETA, name: "Beta Trading Co", is_company: true, parent_id: false, commercial_partner_id: [BETA, "Beta Trading Co"] },
];
const projects = [
  // description / user_id / task_count are the FIELDS the audit proved were leaking to a []-granted
  // client. task_count is the sharp one: it comes straight off Odoo and counts the withheld tasks too.
  { id: P_ACME, name: "Acme — VAT Return", partner_id: [ACME, "Acme Audit Co"], user_id: [10, "Sara Staffer"], task_count: 4, active: true, company_id: false, allow_milestones: true,
    description: "Internal note: client is 2 months behind on fees." },
  { id: P_BETA, name: "Beta — VAT Return", partner_id: [BETA, "Beta Trading Co"], user_id: [10, "Staffer"], task_count: 3, active: true, company_id: false, allow_milestones: true },
];
const T = (id, proj, name, stageId, stageName, state = "01_in_progress") => ({
  id, name, project_id: [proj, proj === P_ACME ? "Acme — VAT Return" : "Beta — VAT Return"], partner_id: false,
  user_ids: [10], stage_id: [stageId, stageName], state, date_deadline: "2026-07-31",
});
const tasks = [
  T(801, P_ACME, "📎 Collect Sales e-invoices", A_COLLECT, "Data & Documents Collection"),
  T(802, P_ACME, "💬📎 Bank statement or a note", A_COLLECT, "Data & Documents Collection"),
  // The firm's own work — carrying the internals a client must never receive on a task row.
  { ...T(805, P_ACME, "📎 Prepare VAT Return", A_PREP, "VAT Preparation"),
    description: "INTERNAL: partner sign-off needed, client is behind on fees.", allocated_hours: 12.5 },
  T(809, P_ACME, "📎 Ad-hoc extra request", A_ADHOC, "Ad-hoc Review"),          // NO template declares it
  T(901, P_BETA, "📎 Collect Beta invoices", B_COLLECT, "Data & Documents Collection"),
  T(905, P_BETA, "📎 Prepare Beta VAT", B_PREP, "VAT Preparation"),
  // CROSS-WIRED: the task's own partner_id disagrees with its project's owner. Live data has
  // project.task.partner_id = false everywhere, but it is settable, and the two gates used to disagree
  // about which field decides ownership. Both directions are seeded so neither can pass by accident.
  { ...T(850, P_ACME, "📎 Acme project, tagged BETA", A_COLLECT, "Data & Documents Collection"), partner_id: [BETA, "Beta Trading Co"] },
  { ...T(950, P_BETA, "📎 Beta project, tagged ACME", B_COLLECT, "Data & Documents Collection"), partner_id: [ACME, "Acme Audit Co"] },
  // UID 1253 fixture task — Acme collection task carrying the 31-message thread seeded below.
  T(860, P_ACME, "📎 Collect bank statements", A_COLLECT, "Data & Documents Collection"),
];
const milestones = [
  // task_ids enumerates BOTH a collection task and an internal one, so a progress-only client receiving
  // it verbatim would learn the id and the count of work they were not sent.
  { id: 401, name: "2026-06 closing", project_id: [P_ACME, "Acme — VAT Return"], deadline: "2026-06-30", is_reached: true, reached_date: "2026-06-28", task_ids: [801, 805], sequence: 1 },
  { id: 402, name: "2026-07 closing", project_id: [P_BETA, "Beta — VAT Return"], deadline: "2026-07-31", is_reached: false, reached_date: false, task_ids: [], sequence: 1 },
];
// Lead chatter. The KZACT marker is what makes an entry a structured "activity"; v=shared is what makes
// it client-visible. Raw un-marked chatter is neither. All three are seeded so the server-side filter has
// something real to remove — without them the assertion would pass vacuously.
const leadMessages = [
  { id: 5001, res_id: 6001, model: "crm.lead", author_id: [10, "Sara Staffer"], date: "2026-07-01 10:00:00", message_type: "comment", attachment_ids: [],
    body: "[[KZACT|t=note|v=shared|f=|e=0|d=0]] Your VAT return has been filed." },
  { id: 5002, res_id: 6001, model: "crm.lead", author_id: [10, "Sara Staffer"], date: "2026-07-02 10:00:00", message_type: "comment", attachment_ids: [8801],
    body: "[[KZACT|t=note|v=internal|f=|e=0|d=0]] INTERNAL: client disputes our fee, partner to call before we release anything." },
  { id: 5003, res_id: 6001, model: "crm.lead", author_id: [10, "Sara Staffer"], date: "2026-07-03 10:00:00", message_type: "comment", attachment_ids: [],
    body: "Raw chatter with no marker - never client-visible." },
];
// Task chatter. mt_comment (id 2) is the client conversation; mt_note (id 1) is where staff write
// candidly BECAUSE it is private; a tracking notification narrates internal field changes. All three are
// seeded so the allowlist has something real to remove.
const MT_COMMENT = 2, MT_NOTE = 1;
const taskMessages = [
  { id: 5101, res_id: 801, model: "project.task", author_id: [10, "Sara Staffer"], date: "2026-07-01 10:00:00",
    message_type: "comment", subtype_id: [MT_COMMENT, "Discussions"], attachment_ids: [],
    body: "Could you send the Q2 sales invoices please?" },
  { id: 5102, res_id: 801, model: "project.task", author_id: [10, "Sara Staffer"], date: "2026-07-02 10:00:00",
    message_type: "comment", subtype_id: [MT_NOTE, "Note"], attachment_ids: [],
    body: "INTERNAL NOTE: client disputes the fee, do not release the return." },
  { id: 5103, res_id: 801, model: "project.task", author_id: [1, "OdooBot"], date: "2026-07-03 10:00:00",
    message_type: "notification", subtype_id: false, attachment_ids: [],
    body: "Stage: Data & Documents Collection -> VAT Preparation" },
  // UID 1253 fixture: on task 860, ONE public comment (oldest) buried under 30 NEWER internal notes. If
  // the limit is spent before the public/internal filter, the newest-30 are all notes -> the comment is
  // filtered away -> the client sees an EMPTY thread. With the predicate in the domain, the comment
  // survives. Dates run 07-01 (comment) .. 07-31 (newest note), so the comment is last by date desc.
  { id: 5200, res_id: 860, model: "project.task", author_id: [30, "Acme Client"], date: "2026-07-01 09:00:00",
    message_type: "comment", subtype_id: [MT_COMMENT, "Discussions"], attachment_ids: [], body: "The client's own message — must not be buried." },
  ...Array.from({ length: 30 }, (_, i) => ({
    id: 5201 + i, res_id: 860, model: "project.task", author_id: [10, "Sara Staffer"],
    date: `2026-07-${String(i + 2).padStart(2, "0")} 09:00:00`,
    message_type: "comment", subtype_id: [MT_NOTE, "Note"], attachment_ids: [], body: `internal note ${i + 1}`,
  })),
];
// The mock can be told to fail xmlid resolution, to prove the FAIL-CLOSED path is real and not asserted
// by code-read. It must be exercised BEFORE any successful resolution, because success is cached.
let breakSubtypeRef = false;
let mailDomains = []; // every mail.message search_read domain — proves the UID 1253 predicate moved into the query
const leads = [
  { id: 6001, name: "Acme Audit Co", partner_id: [ACME, "Acme Audit Co"], stage_id: [1, "New"], user_id: [10, "Staffer"] },
  { id: 6002, name: "Beta Trading Co", partner_id: [BETA, "Beta Trading Co"], stage_id: [1, "New"], user_id: [10, "Staffer"] },
];
// Attachments: one on a COLLECTION task, one on an INTERNAL task, one on the other tenant's task.
const ATT_COLL = 7001, ATT_INT = 7002, ATT_BETA = 7003, ATT_CROSS = 7004;
const attachments = [
  { id: ATT_COLL, name: "invoice.pdf", mimetype: "application/pdf", res_model: "project.task", res_id: 801, datas: Buffer.from("collection-bytes").toString("base64") },
  { id: ATT_INT, name: "firm-draft.xlsx", mimetype: "application/vnd.ms-excel", res_model: "project.task", res_id: 805, datas: Buffer.from("internal-bytes").toString("base64") },
  { id: ATT_BETA, name: "beta.pdf", mimetype: "application/pdf", res_model: "project.task", res_id: 901, datas: Buffer.from("beta-bytes").toString("base64") },
  // On the cross-wired task in BETA's project that carries ACME's partner_id.
  { id: ATT_CROSS, name: "cross.pdf", mimetype: "application/pdf", res_model: "project.task", res_id: 950, datas: Buffer.from("cross-bytes").toString("base64") },
];

// project.task.type is read FIRM-WIDE by fetchOdooTaskStages (every project's stages, no domain), which
// is why it must be seeded here: with an empty table the "withheld from clients" assertion would pass
// vacuously on both commits and prove nothing.
const taskStageRows = [
  { id: A_COLLECT, name: "Data & Documents Collection", sequence: 1 },
  { id: A_PREP, name: "VAT Preparation", sequence: 2 },
  { id: A_ADHOC, name: "Ad-hoc Review", sequence: 3 },
  { id: B_COLLECT, name: "Data & Documents Collection", sequence: 1 },
  { id: B_PREP, name: "VAT Preparation", sequence: 2 },
  { id: 999, name: "Partner Sign-off (another client's workflow)", sequence: 9 },
];
const MODELS = {
  "res.partner": () => partners, "project.project": () => projects, "project.task": () => tasks,
  "project.milestone": () => milestones, "crm.lead": () => leads, "ir.attachment": () => attachments,
  "project.task.type": () => taskStageRows, "account.move": () => [], "res.users": () => [], "res.company": () => [],
  "crm.stage": () => [], "crm.tag": () => [], "mail.message": () => [...leadMessages, ...taskMessages], "mail.activity": () => [],
  "hr.department": () => [], "hr.employee": () => [],
};
const FIELDS = {
  "res.partner": ["id", "name", "is_company", "parent_id", "commercial_partner_id", "company_id", "email", "phone", "company_type", "customer_rank", "supplier_rank"],
  "project.project": ["id", "name", "date_start", "date", "task_count", "partner_id", "user_id", "description", "color", "active", "allow_milestones", "company_id", "stage_id"],
  "project.task": ["id", "name", "stage_id", "state", "project_id", "partner_id", "user_ids", "date_deadline", "priority", "description", "parent_id", "child_ids", "tag_ids", "recurring_task", "recurrence_id", "date_last_stage_update", "create_date", "allocated_hours", "color", "milestone_id", "company_id"],
  "project.milestone": ["id", "name", "project_id", "deadline", "is_reached", "reached_date", "task_ids", "sequence"],
  "crm.lead": ["id", "name", "partner_id", "stage_id", "user_id"],
  "project.task.type": ["id", "name", "sequence"],
  "mail.message": ["id", "author_id", "date", "body", "message_type", "subtype_id", "attachment_ids", "res_id", "model"],
  "ir.attachment": ["id", "name", "mimetype", "res_model", "res_id", "datas"],
};
const fieldsGet = (m) => Object.fromEntries((FIELDS[m] || ["id"]).map((f) => [f, { type: "char", string: f }]));
const matchOne = (rec, [field, op, want]) => {
  const v = rec[field]; const scalar = Array.isArray(v) ? v[0] : v;
  if (op === "=" || op === "==") return String(scalar) === String(want);
  if (op === "!=") return String(scalar) !== String(want);
  if (op === "in") { const w = (Array.isArray(want) ? want : [want]).map(String); return Array.isArray(v) ? v.map(String).some((x) => w.includes(x)) : w.includes(String(scalar)); }
  return true;
};
const applyDomain = (rows, d) => (!Array.isArray(d) || !d.length ? rows : rows.filter((r) => d.every((c) => (Array.isArray(c) ? matchOne(r, c) : true))));
const pick = (rows, fields) => rows.map((r) => { const o = { id: r.id }; for (const f of fields || []) if (f !== "id") o[f] = r[f] ?? false; return o; });
const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    let out = null;
    try {
      const { params } = JSON.parse(body || "{}");
      if (params?.service === "common") out = 2;
      else if (params?.service === "object" && params.method === "execute_kw") {
        const [, , , model, method, args = [], kwargs = {}] = params.args; // method is index 4
        const all = (MODELS[model] || (() => []))();
        // Record EVERY mail.message search_read domain so a test can prove the public/internal predicate
        // was pushed into the QUERY (UID 1253) rather than applied after the limit. All of them, not just
        // the last: R-2 added a deliberately UNFILTERED messages query (withheldAttachmentIdsForTask must
        // see every message to identify which are internal), so "the last domain" would measure that one
        // and report a false negative.
        if (model === "mail.message" && method === "search_read") mailDomains.push(args[0] || []);
        if (method === "fields_get") out = fieldsGet(model);
        else if (method === "search_read") {
          // Honour Odoo's `order` and `limit` so the limit-before-filter bug is observable: sort, THEN cap.
          let rows = applyDomain(all, args[0]);
          const order = String(kwargs.order || "");
          if (/\bdate\b/.test(order)) { const dir = /desc/i.test(order) ? -1 : 1; rows = [...rows].sort((a, b) => (String(a.date) < String(b.date) ? -1 : String(a.date) > String(b.date) ? 1 : 0) * dir); }
          if (Number.isFinite(Number(kwargs.limit))) rows = rows.slice(0, Number(kwargs.limit));
          out = pick(rows, args[1] || kwargs.fields);
        }
        else if (method === "read") out = pick(all.filter((r) => (args[0] || []).map(Number).includes(Number(r.id))), kwargs.fields || args[1]);
        else if (method === "search") out = applyDomain(all, args[0]).map((r) => r.id);
        else if (method === "search_count") out = applyDomain(all, args[0]).length;
        else if (method === "check_object_reference") out = breakSubtypeRef ? false : ["mail.message.subtype", args[1] === "mt_comment" ? MT_COMMENT : MT_NOTE];
        else if (method === "create") out = 9500;
        else out = [];
      } else out = true;
    } catch { out = true; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: out }));
  });
});
mock.on("clientError", (e, s) => { try { s.destroy(); } catch {} });
await new Promise((r) => mock.listen(MOCK_PORT, "127.0.0.1", r));
const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/144.21.58.183`);
{ const u = new URL(ODOO_URL); if (u.hostname !== "127.0.0.1") { console.error("ABORT: not loopback"); process.exit(1); }
  console.log(`[safety] Odoo target host = ${u.hostname}:${u.port} (loopback mock). Live host never contacted.`); }

const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
const acct = (id, email, roleKey, clientId, portalCategories) => ({
  id, name: email, email, role: roleKey, roleKey, allowedPages: null, clientId, portalCategories,
  status: "active", inviteToken: null, passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "re",
});
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([
  acct(1, "kozman@faroukkozman.net", "admin", null, null),
  acct(2, "both@acme.test", "client", ACME, null),                 // not set => DEFAULT => both
  acct(3, "coll@acme.test", "client", ACME, ["collection"]),
  acct(4, "prog@acme.test", "client", ACME, ["progress"]),
  acct(5, "none@acme.test", "client", ACME, []),                   // granted NOTHING
  acct(6, "both@beta.test", "client", BETA, null),                 // the other tenant, fully granted
  acct(7, "staff@kozman.test", "employee", null, null),
  // Audit issue 2 — MALFORMED grants. No API path can store these (both writers sanitize), which is
  // precisely why a value that IS one means something already went wrong: guessing "they probably meant
  // everything" hands over the whole portal. Each must DENY, not default.
  acct(8, "gstr@acme.test", "client", ACME, "collection"),            // a string
  acct(9, "gnum@acme.test", "client", ACME, 7),                       // a number
  acct(10, "gobj@acme.test", "client", ACME, { collection: true }),   // an object
  acct(11, "gnest@acme.test", "client", ACME, [["collection"]]),      // array of NON-strings
  acct(12, "gdirty@acme.test", "client", ACME, ["collection", 5, "collection"]),  // dedupe, non-strings
  // RE-AUDIT issue 1: a PADDED key. The first audit fix routed the read path through the write-path
  // sanitizer, whose .trim() repaired this UPWARD — it granted nothing before and the whole progress
  // section after. It must deny.
  acct(14, "gpad@acme.test", "client", ACME, [" progress "]),
], null, 1));
// A LEGACY row: the key is absent entirely, which must still mean "not set" => the default. Written by
// deleting the property rather than setting undefined, so it is genuinely absent in the JSON.
{
  const p = path.join(DATA_DIR, "accounts.json");
  const rows = JSON.parse(fs.readFileSync(p, "utf8"));
  const legacy = { ...rows[1], id: 13, email: "legacy@acme.test", name: "legacy@acme.test" };
  delete legacy.portalCategories;
  rows.push(legacy);
  fs.writeFileSync(p, JSON.stringify(rows, null, 1));
}
fs.writeFileSync(path.join(DATA_DIR, "role-migrations.json"), JSON.stringify([]));
// A real ACTIVE engagement for ACME, plus one for BETA so the tenant scoping of /engagements stays
// exercised. Without these the endpoint returns [] and every field-level assertion on an engagement row
// would pass VACUOUSLY — the same trap that hid the taskStages check.
fs.writeFileSync(path.join(DATA_DIR, "engagements.json"), JSON.stringify([
  { id: 1, leadId: 6001, clientName: "Acme Audit Co", clientId: ACME, service: "VAT Return", managerId: 10,
    companyId: null, type: "retainer", cadence: "monthly", termStart: "2026-01", durationMonths: 12,
    durationConfirmed: true, closingOffsetDays: 7, projectId: P_ACME, generatedPeriods: ["2026-01", "2026-02"],
    status: "active", createdAt: "2026-01-01T00:00:00.000Z", lastRun: "2026-07-01T00:00:00.000Z" },
  { id: 2, leadId: 6002, clientName: "Beta Trading Co", clientId: BETA, service: "VAT Return", managerId: 10,
    companyId: null, type: "retainer", cadence: "monthly", termStart: "2026-01", durationMonths: 12,
    durationConfirmed: true, closingOffsetDays: 7, projectId: P_BETA, generatedPeriods: [],
    status: "active", createdAt: "2026-01-01T00:00:00.000Z", lastRun: null },
], null, 2));
// Templates WITHOUT phases — the T1.4b migration declares them on boot, as on a live install. "Ad-hoc
// Review" is deliberately absent so it stays UNRESOLVED and must fail closed.
fs.writeFileSync(path.join(DATA_DIR, "service-templates.json"), JSON.stringify([
  { name: "VAT Return", builtin: true, archived: false, stages: {
    "Data & Documents Collection": [{ name: "Collect Sales e-invoices", requires: "document" }],
    "VAT Preparation": [{ name: "Prepare VAT Return", requires: "document" }] } },
], null, 2));

const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
  ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "mock", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "harness-dummy-secret", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` };
const srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
let boot = ""; srv.stdout.on("data", (d) => (boot += d)); srv.stderr.on("data", (d) => (boot += d));
const up = async () => { for (let i = 0; i < 80; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); if (r.status === 401 || r.ok) return true; } catch {} await new Promise((r) => setTimeout(r, 250)); } return false; };
const jars = {};
async function as(email, method, url, body) {
  if (!jars[email]) { const r = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: PW }) }); jars[email] = (r.headers.get("set-cookie") || "").split(";")[0]; }
  const r = await fetch(`${BASE}${url}`, { method, headers: { "Content-Type": "application/json", Cookie: jars[email] }, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = {}; try { j = await r.json(); } catch {}
  return { status: r.status, json: j };
}
const results = [];
const check = (name, want, got) => results.push({ name, want: String(want), got: String(got), ok: String(want) === String(got) });
const ids = (rows) => (rows || []).map((r) => Number(r.id)).sort((a, b) => a - b).join(",");

if (!(await up())) { console.error("SERVER DID NOT BOOT:\n" + boot.split("\n").slice(-25).join("\n")); process.exit(2); }
const data = async (email) => (await as(email, "GET", "/integrations/odoo/data")).json;

// ── 0. T1.6-a5 FAIL-CLOSED — must run BEFORE any other client evidence call ──────────────────────────
// A successful mail.mt_comment resolution is cached for an hour, so this only proves anything as the
// FIRST client read of a task thread. With the subtype unresolvable the server cannot tell a private
// note from a conversation, so it withholds the whole thread rather than guessing — the same rule the
// phase model applies to a stage it cannot resolve. (An earlier placement of this check silently passed
// against a warm cache and measured the filter, not the fallback.)
{
  breakSubtypeRef = true;
  const r = await as("coll@acme.test", "GET", "/integrations/odoo/tasks/801/evidence");
  check("evidence: UNRESOLVABLE subtype => thread withheld, not guessed", 0, (r.json.messages || []).length);
  check("  ...and the route still answers (availability, not a 500)", 200, r.status);
  breakSubtypeRef = false;
  // ...and the very next call, with resolution working, returns the conversation — so the empty result
  // above was the fallback firing, not the fixture being empty.
  const ok = await as("coll@acme.test", "GET", "/integrations/odoo/tasks/801/evidence");
  check("  ...and it recovers once the subtype resolves", 1, (ok.json.messages || []).length);
}

// ── 1. THE ORDERING PROPERTY: no grant, on either side, ever crosses the tenant line ─────────────────
{
  const acme = await data("both@acme.test");
  const beta = await data("both@beta.test");
  // Fully-granted clients still see ONLY their own rows. If the trim ran before the tenant filter these
  // would be equal (both would carry all six tasks) and BOTH lines below would fail.
  check("fully-granted ACME sees only ACME tasks", "801,802,805,809,850,860", ids(acme.tasks));
  check("fully-granted BETA sees only BETA tasks", "901,905,950", ids(beta.tasks));
  check("ACME projects are ACME's only", String(P_ACME), ids(acme.projects));
  check("BETA projects are BETA's only", String(P_BETA), ids(beta.projects));
  check("ACME milestones are ACME's only", "401", ids(acme.milestones));
  check("BETA milestones are BETA's only", "402", ids(beta.milestones));
  // A grant is not a key to another tenant's row even when that row is in the granted category.
  const collAcme = await data("coll@acme.test");
  check("collection grant does NOT reach BETA's collection task", false, ids(collAcme.tasks).split(",").includes("901"));
}

// ── 2. THE NULL-VS-EMPTY CLIFF, on the READ path ─────────────────────────────────────────────────────
{
  const notSet = await data("both@acme.test");
  check("categories NOT SET => both sections", "collection,progress", (notSet.portal?.categories || []).join(","));
  check("  => collection AND internal tasks present", "801,802,805,809,850,860", ids(notSet.tasks));
  check("  => milestones present", "401", ids(notSet.milestones));

  const nothing = await data("none@acme.test");
  check("categories [] => granted nothing", "", (nothing.portal?.categories || []).join(","));
  check("  => NO tasks at all", "", ids(nothing.tasks));
  check("  => NO milestones", "", ids(nothing.milestones));
  // AUDIT FIX (issue 1). The first cut kept the project rows here on the argument that a project carries
  // no progress of its own. It also carries the internal description, the assigned staffer, and a
  // taskCount that counts the very tasks just withheld. With NEITHER category granted the browser renders
  // no card at all, so these rows have no consumer and are pure disclosure.
  check("  => projects withheld ENTIRELY (nothing consumes them)", "", ids(nothing.projects));
}

// ── 2b. AUDIT FIX 1: the project row a GRANTED client receives is an ALLOWLIST ────────────────────────
{
  const coll = await data("coll@acme.test");
  const row = (coll.projects || []).find((p) => Number(p.id) === P_ACME) || {};
  // Still usable: the documents card groups by project and derives the service from the name.
  check("collection-only still receives the project (grouping)", String(P_ACME), ids(coll.projects));
  check("  ...with its name", "Acme — VAT Return", row.name);
  // The five fields the audit caught. Asserted individually so a partial regression names itself.
  check("  ...WITHOUT the internal description", "undefined", typeof row.description);
  check("  ...WITHOUT taskCount (a withheld-work oracle)", "undefined", typeof row.taskCount);
  check("  ...WITHOUT the assigned staffer's name", "undefined", typeof row.user);
  check("  ...WITHOUT the staffer's Odoo user id", "undefined", typeof row.userId);
  check("  ...WITHOUT managerId", "undefined", typeof row.managerId);
  // The allowlist itself: an exact field set, so a field added to normalizeOdooProject later FAILS here
  // rather than silently reaching a client.
  // `stage` was dropped from the allowlist: fetchOdooProjects never requests stage_id, so the field could
  // only ever be "" — an entry that implies a guarantee it does not make.
  check("  ...exact allowlisted field set",
    "active,allowMilestones,color,dateEnd,dateStart,id,name,partner,partnerId",
    Object.keys(row).sort().join(","));
  // A fully-granted client is trimmed identically — the allowlist is not conditional on the grant.
  const both = await data("both@acme.test");
  const brow = (both.projects || []).find((p) => Number(p.id) === P_ACME) || {};
  check("fully-granted client is trimmed the SAME way", "undefined", typeof brow.description);
  check("  ...and still cannot derive the task volume", "undefined", typeof brow.taskCount);
  // Staff must NOT be trimmed — the allowlist is client-only.
  const admin = await data("kozman@faroukkozman.net");
  const arow = (admin.projects || []).find((p) => Number(p.id) === P_ACME) || {};
  check("staff project rows keep the description", "Internal note: client is 2 months behind on fees.", arow.description);
  check("staff project rows keep taskCount", 4, arow.taskCount);
}

// ── 2b-ii. RE-AUDIT ISSUE 2: the allowlist is a CLASS, not just projects ─────────────────────────────
// The client branch of /data returns FOUR populated arrays. The first fix trimmed one of them. These
// assertions cover the other three, and pin each exact field set so a field added to any normalizer
// later fails HERE rather than reaching a client.
{
  const both = await data("both@acme.test");
  const prog = await data("prog@acme.test");
  const internal = (both.tasks || []).find((t) => Number(t.id) === 805) || {};
  const collect = (both.tasks || []).find((t) => Number(t.id) === 801) || {};

  // TASKS — the firm's internals on the row itself.
  check("task row: no internal free-text description", "undefined", typeof internal.description);
  check("task row: no allocatedHours (booked time is commercial)", "undefined", typeof internal.allocatedHours);
  check("task row: no assignees (which staff are on it)", "undefined", typeof internal.assignees);
  check("task row: same trim on a COLLECTION task", "undefined", typeof collect.description);
  // partner/partnerId would name a DIFFERENT company on the cross-wired row — the residue of the very
  // disagreement T1.6-a2 removed from the gate.
  const crossRow = (both.tasks || []).find((t) => Number(t.id) === 850) || {};
  check("task row: no partner name (would name a FOREIGN company)", "undefined", typeof crossRow.partner);
  check("task row: no partnerId", "undefined", typeof crossRow.partnerId);
  check("task row: exact allowlisted field set",
    "awaitingConfirmation,deadline,done,id,milestone,milestoneId,name,phase,project,projectId,stage,stageId,state",
    Object.keys(collect).sort().join(","));
  // ...and it still carries everything the browser needs, so the trim is not over-tight.
  check("task row: keeps the fields the portal renders", "801|📎 Collect Sales e-invoices|collection|false",
    [collect.id, collect.name, collect.phase, collect.done].join("|"));

  // MILESTONES — taskIds re-opened the withheld-work oracle the project allowlist closed.
  const ms = (prog.milestones || []).find((m) => Number(m.id) === 401) || {};
  check("milestone row: no taskIds (enumerates withheld task ids)", "undefined", typeof ms.taskIds);
  check("milestone row: exact allowlisted field set",
    "deadline,id,isReached,name,projectId,reachedDate,sequence",
    Object.keys(ms).sort().join(","));
  check("milestone row: keeps what closingMatrix reads", "2026-06-30|true", [ms.deadline, ms.isReached].join("|"));

  // TASK STAGES — the fourth array, and the only one never tenant-scoped: read firm-wide, so every
  // client received the firm's whole workflow vocabulary. Nothing client-side consumes it.
  check("taskStages withheld from clients entirely", 0, (both.taskStages || []).length);
  check("  ...and staff DO receive them (so the check is load-bearing)", 6, ((await data("kozman@faroukkozman.net")).taskStages || []).length);
  check("  ...and the timeline still works (stages come off the task rows)", true,
    (both.tasks || []).every((t) => typeof t.stage === "string"));

  // Staff are untrimmed on ALL of it — the allowlist is client-only.
  const admin = await data("kozman@faroukkozman.net");
  const aInternal = (admin.tasks || []).find((t) => Number(t.id) === 805) || {};
  check("staff task rows keep the internal description", "INTERNAL: partner sign-off needed, client is behind on fees.", aInternal.description);
  check("staff task rows keep allocatedHours", 12.5, aInternal.allocatedHours);
  const aMs = (admin.milestones || []).find((m) => Number(m.id) === 401) || {};
  check("staff milestone rows keep taskIds", "801,805", (aMs.taskIds || []).join(","));
}

// ── 2c. AUDIT FIX 2: a MALFORMED grant denies, it does not default ────────────────────────────────────
{
  for (const [label, email] of [["a STRING", "gstr@acme.test"], ["a NUMBER", "gnum@acme.test"], ["an OBJECT", "gobj@acme.test"]]) {
    const d = await data(email);
    check(`malformed grant (${label}) => NO sections granted`, "", (d.portal?.categories || []).join(","));
    check(`  (${label}) => no tasks`, "", ids(d.tasks));
    check(`  (${label}) => no milestones`, "", ids(d.milestones));
    check(`  (${label}) => no projects`, "", ids(d.projects));
    check(`  (${label}) => evidence on own collection task DENIED`, 403, (await as(email, "GET", "/integrations/odoo/tasks/801/evidence")).status);
  }
  // An ARRAY of non-strings is a valid shape holding no valid keys — already fail-closed before the fix.
  const nest = await data("gnest@acme.test");
  check("array of NON-strings => granted nothing", "", (nest.portal?.categories || []).join(","));
  // De-duplication happens on read (it can only ever collapse repeats, never widen).
  const dirty = await data("gdirty@acme.test");
  check("stored grant is de-duplicated on read", "collection", (dirty.portal?.categories || []).join(","));

  // RE-AUDIT ISSUE 1 — the read path must NOT repair a value in the GRANTING direction. Routing it
  // through the write sanitizer added .trim(), turning a stored [" progress "] from "grants nothing" into
  // the whole progress section. Normalisation belongs on the writer; the reader denies.
  const pad = await data("gpad@acme.test");
  check("PADDED key is not repaired into a grant", "", (pad.portal?.categories || []).join(","));
  check("  => no milestones", "", ids(pad.milestones));
  check("  => no tasks", "", ids(pad.tasks));
  check("  => progress-gated engagements stay WITHHELD", "client-category-withheld",
    (await as("gpad@acme.test", "GET", "/integrations/odoo/engagements")).json.scoped);
  // Round 7 (Q8): the progress-gated activity-feed row went with GET /integrations/odoo/crm/:id/activities.
  // A LEGACY row with the key absent must still mean "not set" => the default. This is the direction the
  // fix must NOT have broken: denying here would lock out every pre-T1.5 client account.
  const legacy = await data("legacy@acme.test");
  check("LEGACY row (key absent) still defaults to both", "collection,progress", (legacy.portal?.categories || []).join(","));
  check("  => and still receives the full portal", "801,802,805,809,850,860", ids(legacy.tasks));
  check("  => and can still read its own evidence", 200, (await as("legacy@acme.test", "GET", "/integrations/odoo/tasks/801/evidence")).status);
}

// ── 3. PER-CATEGORY TRIM ─────────────────────────────────────────────────────────────────────────────
{
  const coll = await data("coll@acme.test");
  check("collection-only: collection tasks kept", true, ids(coll.tasks).includes("801"));
  check("collection-only: INTERNAL task withheld", false, ids(coll.tasks).split(",").includes("805"));
  check("collection-only: milestones withheld", "", ids(coll.milestones));
  // An UNRESOLVED stage is stamped "internal" (fail closed), so it is withheld from a collection grant.
  check("collection-only: UNRESOLVED stage withheld (fail closed)", false, ids(coll.tasks).split(",").includes("809"));
  check("collection-only: unclassified is REPORTED, not swallowed", 1, coll.portal?.unclassified);

  const prog = await data("prog@acme.test");
  check("progress-only: milestones kept", "401", ids(prog.milestones));
  check("progress-only: COLLECTION tasks withheld", false, ids(prog.tasks).split(",").includes("801"));
  check("progress-only: internal task kept", true, ids(prog.tasks).split(",").includes("805"));
}

// ── 4. THE EVIDENCE / DOWNLOAD HOLE — both gated by callerMayAccessTask, one fix, two routes ─────────
{
  const ev = (email, id) => as(email, "GET", `/integrations/odoo/tasks/${id}/evidence`);
  const dl = (email, id) => as(email, "GET", `/integrations/odoo/attachments/${id}/download`);

  check("evidence: collection task + collection grant => allowed", 200, (await ev("coll@acme.test", 801)).status);
  // T1.6-a5 — the OTHER chatter route. fetchOdooMessages fetched subtype_id and discarded it, so every
  // internal log note on the task went to the client alongside the conversation.
  {
    const msgs = (await ev("coll@acme.test", 801)).json.messages || [];
    check("evidence: client gets ONLY the public comment", "5101", msgs.map((m) => m.id).join(","));
    check("  ...the INTERNAL note body never reaches the client", false, JSON.stringify(msgs).includes("do not release"));
    check("  ...nor Odoo's internal stage-change tracking", false, JSON.stringify(msgs).includes("VAT Preparation"));
    // Both directions: the client's own conversation must still arrive, or this is a lockout, not a fix.
    check("  ...and the conversation itself is intact", "Could you send the Q2 sales invoices please?", msgs[0]?.body);
    const staff = (await as("kozman@faroukkozman.net", "GET", "/integrations/odoo/tasks/801/evidence")).json.messages || [];
    check("evidence: STAFF still receive all three entries", "5101,5102,5103", staff.map((m) => m.id).sort().join(","));
    check("  ...including the internal note", true, JSON.stringify(staff).includes("do not release"));
    // UID 1253 — the public/internal predicate is in the QUERY, so it is proven two ways.
    // (b) behaviour: task 860 has ONE public comment buried under 30 NEWER internal notes. Limit-then-
    //     filter would return the comment among "" (all 30 newest are notes); filter-in-query surfaces it.
    mailDomains = [];
    const buried = (await ev("coll@acme.test", 860)).json.messages || [];
    check("evidence: the client's own comment is NOT buried under 30 newer notes", 1, buried.length);
    check("  ...and it is exactly their message", "The client's own message — must not be buried.", buried[0]?.body);
    // (a) mechanism: the domain of THAT client query (captured just now) carries the subtype filter, so
    //     `limit` applies to the filtered set. Checked after the client call so it isn't a staff domain.
    check("evidence: subtype predicate is IN the Odoo domain (not post-filtered)", true,
      mailDomains.some((d) => JSON.stringify(d).includes("subtype_id") && JSON.stringify(d).includes("message_type")));
  }
  check("evidence: INTERNAL task + collection grant => DENIED", 403, (await ev("coll@acme.test", 805)).status);
  check("evidence: collection task + progress-only grant => DENIED", 403, (await ev("prog@acme.test", 801)).status);
  check("evidence: [] grant => DENIED even on own collection task", 403, (await ev("none@acme.test", 801)).status);
  check("evidence: other tenant's task => DENIED (unchanged)", 403, (await ev("coll@acme.test", 901)).status);

  check("download: attachment on collection task + grant => allowed", 200, (await dl("coll@acme.test", ATT_COLL)).status);
  check("download: attachment on INTERNAL task => DENIED", 403, (await dl("coll@acme.test", ATT_INT)).status);
  check("download: progress-only grant => DENIED", 403, (await dl("prog@acme.test", ATT_COLL)).status);
  check("download: other tenant's attachment => DENIED (unchanged)", 403, (await dl("coll@acme.test", ATT_BETA)).status);

  // CROSS-WIRED tasks: ownership follows the PROJECT, never the task's own partner_id. Both directions,
  // because a gate that only denies is as broken as one that only allows.
  // 950 sits in BETA's project but is TAGGED with Acme's partner. Acme must not reach it — and notably it
  // never appears in Acme's /data either, so the old behaviour let evidence reach a task outside the
  // caller's own payload.
  check("cross-wired: task in OTHER tenant's project, tagged as mine => DENIED", 403, (await ev("coll@acme.test", 950)).status);
  check("cross-wired: its attachment => DENIED", 403, (await dl("coll@acme.test", ATT_CROSS)).status);
  check("  ...and it is absent from my /data too (the two gates agree)", false, ids((await data("coll@acme.test")).tasks).split(",").includes("950"));
  // 850 sits in ACME's project but is tagged with BETA's partner. The OWNER must still reach it (a
  // foreign tag must not lock the real owner out) and the tagged tenant must not.
  check("cross-wired: task in MY project, tagged as another tenant => still MINE", 200, (await ev("coll@acme.test", 850)).status);
  check("  ...and the tagged-but-unrelated tenant is DENIED", 403, (await ev("both@beta.test", 850)).status);
  check("  ...and BETA still reaches its own 950", 200, (await ev("both@beta.test", 950)).status);
}

// ── 5. /engagements and the CRM activity feed ride with `progress` ───────────────────────────────────
{
  const eng = (e) => as(e, "GET", "/integrations/odoo/engagements");
  const withheld = await eng("coll@acme.test");
  check("engagements: no progress grant => empty, same shape", 200, withheld.status);
  check("  => zero rows", 0, (withheld.json.engagements || []).length);
  // A distinct marker, so the browser can tell "not granted" from "none yet" — the whole point of T1.6.
  check("  => scoped says WITHHELD, not 'client'", "client-category-withheld", withheld.json.scoped);
  const allowed = await eng("prog@acme.test");
  check("engagements: WITH progress grant => normal client scope", "client", allowed.json.scoped);

  // T1.6-a6 — the SIXTH class member. publicEngagement spreads the whole stored record, so the client
  // received the firm's internals on the engagement it is allowed to see.
  const row = (allowed.json.engagements || [])[0] || {};
  check("engagement row: no managerId (which staffer owns it)", "undefined", typeof row.managerId);
  check("engagement row: no leadId (internal CRM id)", "undefined", typeof row.leadId);
  check("engagement row: no generatedPeriods (scheduler bookkeeping)", "undefined", typeof row.generatedPeriods);
  check("engagement row: no lastRun", "undefined", typeof row.lastRun);
  check("engagement row: no closingOffsetDays (internal SLA)", "undefined", typeof row.closingOffsetDays);
  check("engagement row: exact allowlisted field set",
    "clientName,companyId,id,periods,projectId,service,status,termEnd,type",
    Object.keys(row).sort().join(","));
  // Both directions: the closings card still has everything it renders.
  check("engagement row: keeps what the closings card reads", "Acme Audit Co|VAT Return|retainer|active",
    [row.clientName, row.service, row.type, row.status].join("|"));
  check("  ...and its periods", true, Array.isArray(row.periods) && row.periods.length > 0);

  // The CRM activity-feed rows (GET /integrations/odoo/crm/:id/activities: progress gate, tenant gate, shared-only
  // filter, staff thread) are deleted in round 7 (Q8): the route and the portal feed are retired (Q3).
}

// ── 6. STAFF ARE UNTOUCHED — categories are a client-only concept ────────────────────────────────────
{
  // A firm-wide caller: sees every tenant, and no category ever narrows that. This is the direction the
  // trim must NOT run in — categories are a client-only concept, and a staff payload has no `portal` grant.
  const admin = await data("kozman@faroukkozman.net");
  check("firm-wide staff sees BOTH tenants' tasks", "801,802,805,809,850,860,901,905,950", ids(admin.tasks));
  check("firm-wide staff sees BOTH tenants' milestones", "401,402", ids(admin.milestones));
  check("firm-wide staff evidence on an INTERNAL task still allowed", 200, (await as("kozman@faroukkozman.net", "GET", "/integrations/odoo/tasks/805/evidence")).status);
  check("firm-wide staff download of the firm's own draft still allowed", 200, (await as("kozman@faroukkozman.net", "GET", `/integrations/odoo/attachments/${ATT_INT}/download`)).status);
  // A scoped employee is governed by Stage-1 project visibility, NOT by categories. Asserted as-is so the
  // parent-flip run shows these three values identical on both commits — i.e. T1.6-a did not touch staff.
  const staff = await data("staff@kozman.test");
  check("scoped employee still uses Stage-1 visibility", "staff-visibility", staff.scoped);
  check("scoped employee: no assignments => no tasks (pre-existing)", "", ids(staff.tasks));
  check("scoped employee: evidence denied by Stage 1, not categories", 403, (await as("staff@kozman.test", "GET", "/integrations/odoo/tasks/805/evidence")).status);
}

const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.name, 56)} want=${pad(r.want, 20)} got=${r.got}`); }
console.log(`\n${pass}/${results.length} passed  (APP=${APP})`);
srv.kill(); mock.close();
process.exit(pass === results.length ? 0 : 1);
