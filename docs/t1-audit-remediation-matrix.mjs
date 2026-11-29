// T1 audit remediation — AUD-T1-01 .. AUD-T1-05 + R-6.
//
// Every property below is asserted on RECORDED EFFECTS — disk writes, Odoo mutations, wire payloads —
// never on a status code. A 403 is not proof of no write, so the service-template probes assert the
// on-disk template is byte-unchanged behind the refusal.
//
// The two BLOCKs:
//   AUD-T1-01  `phase` was a forgeable authorization input. A zero-capability employee could PUT a
//              service template reclassifying the firm's INTERNAL stages as client-facing, and the
//              resulting pin SURVIVED the operator correcting the template (the sharper half).
//   AUD-T1-02  anything derived from a withheld message was not withheld with it: the internal note's
//              text was hidden, but its attachment's id/name/mimetype/size/date AND BYTES were served.
//
// ISOLATED: mock Odoo on loopback, real server on an isolated port/DATA_DIR/SESSION_DIR. Never contacts
// 144.21.58.183. Non-vacuity against cf4d54e is asserted per-section in the comments.
//   Run: node docs/t1-audit-remediation-matrix.mjs
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = process.env.T1_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DATA_DIR = path.join(os.tmpdir(), "kozman-remed-data");
const SESSION_DIR = path.join(os.tmpdir(), "kozman-remed-sessions");
const MOCK_PORT = 5171, API_PORT = 5170, PW = "TestPass123!";
const BASE = `http://127.0.0.1:${API_PORT}`;

const ACME = 601, BETA = 602;
const P_ACME = 9101, P_BETA = 9102;
const S_COLLECT = 771, S_INTERNAL = 772, B_COLLECT = 781;
const MT_COMMENT = 11, MT_NOTE = 12;         // deliberately NOT 1/2 — ids are per-database
const OWNER_UID = 10, STAFF_UID = 20, ADMIN_UID = 30;

const partners = [
  { id: ACME, name: "Acme Audit Co", is_company: true, parent_id: false, commercial_partner_id: [ACME, "Acme Audit Co"] },
  { id: BETA, name: "Beta Trading Co", is_company: true, parent_id: false, commercial_partner_id: [BETA, "Beta Trading Co"] },
];
const projects = [
  { id: P_ACME, name: "Acme — VAT Return", partner_id: [ACME, "Acme Audit Co"], user_id: [OWNER_UID, "Sara Staffer"], task_count: 2, active: true, company_id: false, allow_milestones: true },
  { id: P_BETA, name: "Beta — VAT Return", partner_id: [BETA, "Beta Trading Co"], user_id: [OWNER_UID, "Sara Staffer"], task_count: 1, active: true, company_id: false, allow_milestones: true },
];
const T = (id, proj, name, stageId, stageName, users = [OWNER_UID]) => ({
  id, name, project_id: [proj, proj === P_ACME ? "Acme — VAT Return" : "Beta — VAT Return"], partner_id: false,
  user_ids: users, stage_id: [stageId, stageName], state: "01_in_progress", date_deadline: "2026-07-31",
  message_ids: [],
});
const tasks = [
  // STAFF_UID is an ASSIGNEE here on purpose: it makes the caller pass the pre-existing write gate, so
  // the /complete probe actually exercises the NEW capability+SoD checks instead of being denied earlier.
  T(1001, P_ACME, "📎 Collect Sales e-invoices", S_COLLECT, "Data Collection", [OWNER_UID, STAFF_UID, ADMIN_UID]),
  T(1002, P_ACME, "📎 Internal Review workpapers", S_INTERNAL, "Internal Review"),  // the firm's own work
  T(1901, P_BETA, "📎 Collect Beta invoices", B_COLLECT, "Data Collection"),
  // ISSUE 3 fixture — CROSS-WIRED: in ACME's project but tagged with BETA's partner. Task-first
  // resolution stamps BETA's id here (another tenant's), project-first stamps ACME's.
  { ...T(1004, P_ACME, "📎 Cross-wired collection task", S_COLLECT, "Data Collection", [OWNER_UID]), partner_id: [BETA, "Beta Trading Co"] },
  // F1 fixture — already COMPLETED, so there is something to reopen.
  { ...T(1003, P_ACME, "📎 Signed engagement letter", S_COLLECT, "Data Collection", [OWNER_UID]), state: "1_done" },
];
const users = [
  { id: OWNER_UID, name: "Sara Staffer", login: "sara@kozman.test", share: false, active: true, partner_id: [111, "Sara Staffer"] },
  { id: STAFF_UID, name: "Emp Loyee", login: "emp@kozman.test", share: false, active: true, partner_id: [222, "Emp Loyee"] },
  // The admin IS an assignee of task 1001 below, on a project owned by OWNER_UID — the exact shape
  // that dead-ended them: SoD fires, but canApproveTask offers no submit-for-approval route.
  { id: ADMIN_UID, name: "Admin", login: "kozman@faroukkozman.net", share: false, active: true, partner_id: [333, "Admin"] },
];

// ── chatter + attachments on the CLIENT'S OWN collection task 1001 ───────────────────────────────────
// one PUBLIC comment, one INTERNAL note that CARRIES A FILE (the AUD-T1-02 case).
const ATT_OWN = 8001, ATT_INTERNAL = 8002, ATT_BETA = 8003;
let msgSeq = 7000;
const mailMessages = [
  { id: ++msgSeq, res_id: 1001, model: "project.task", author_id: [ACME, "Acme Audit Co"], date: "2026-07-01 09:00:00",
    message_type: "comment", subtype_id: [MT_COMMENT, "Discussions"], attachment_ids: [], body: "Here is what you asked for." },
  { id: ++msgSeq, res_id: 1001, model: "project.task", author_id: [OWNER_UID, "Sara Staffer"], date: "2026-07-09 09:00:00",
    message_type: "comment", subtype_id: [MT_NOTE, "Note"], attachment_ids: [ATT_INTERNAL],
    body: "INTERNAL: fee memo attached, do not release to the client." },
];
const attachments = [
  // the client's own upload — linked to the task, referenced by NO message (this is how the attachment
  // route stores it), so the fix must NOT hide it.
  { id: ATT_OWN, name: "own-collection.pdf", mimetype: "application/pdf", res_model: "project.task", res_id: 1001, file_size: 10, create_date: "2026-07-01 09:00:00", datas: Buffer.from("OWNBYTES").toString("base64"), description: "[[KZUP|client:601]]" },
  // the firm's internal working paper — carried by the mt_note above.
  { id: ATT_INTERNAL, name: "INTERNAL-fee-memo.pdf", mimetype: "application/pdf", res_model: "project.task", res_id: 1001, file_size: 6, create_date: "2026-07-09 09:00:00", datas: Buffer.from("SECRET").toString("base64") },
  // F2 fixture — a STAFF file on the client's own collection task: no client-upload marker, so the client
  // must not be able to delete it even though they can see the task.
  { id: 8004, name: "firm-checklist.pdf", mimetype: "application/pdf", res_model: "project.task", res_id: 1001, file_size: 5, create_date: "2026-07-03 09:00:00", datas: Buffer.from("FIRM").toString("base64"), description: "" },
  // F2 fixture — a client-marked upload on the COMPLETED task 1003, so the "not after sign-off" rule has
  // a real subject. Without this the probe hit a non-existent id and passed on a 404 instead of the rule.
  { id: 8005, name: "signed-letter.pdf", mimetype: "application/pdf", res_model: "project.task", res_id: 1003, file_size: 7, create_date: "2026-07-04 09:00:00", datas: Buffer.from("SIGNED").toString("base64"), description: "[[KZUP|client:601]]" },
  { id: ATT_BETA, name: "beta.pdf", mimetype: "application/pdf", res_model: "project.task", res_id: 1901, file_size: 4, create_date: "2026-07-02 09:00:00", datas: Buffer.from("BETA").toString("base64") },
];

// AUD-T1-03 fixture (inert since round 7 deleted its rows): one SHARED update, then 220 NEWER internal entries. With the visibility filter
// applied after Odoo's limit:200, the newest 200 are all internal and the client's update is filtered
// away -> an EMPTY "Updates from our team" card. With the predicate in the domain, it survives.
const LEAD = 6001;
const leadMessages = [
  { id: 6500, res_id: LEAD, model: "crm.lead", author_id: [OWNER_UID, "Sara Staffer"], date: "2026-01-01 09:00:00",
    message_type: "comment", subtype_id: [MT_COMMENT, "Discussions"], attachment_ids: [],
    body: "[[KZACT|t=note|v=shared|f=|e=0|d=0]] Your VAT return has been filed." },
  ...Array.from({ length: 220 }, (_, i) => ({
    id: 6600 + i, res_id: LEAD, model: "crm.lead", author_id: [OWNER_UID, "Sara Staffer"],
    date: `2026-06-${String((i % 28) + 1).padStart(2, "0")} ${String((i % 23) + 1).padStart(2, "0")}:00:00`,
    message_type: "comment", subtype_id: [MT_NOTE, "Note"], attachment_ids: [],
    body: `[[KZACT|t=note|v=internal|f=|e=0|d=0]] internal chatter ${i}`,
  })),
];
const leads = [{ id: LEAD, name: "Acme Audit Co", partner_id: [ACME, "Acme Audit Co"], stage_id: [1, "New"], user_id: [OWNER_UID, "Sara Staffer"] }];
const MODELS = {
  "res.partner": () => partners, "project.project": () => projects, "project.task": () => tasks,
  "res.users": () => users, "mail.message": () => [...mailMessages, ...leadMessages], "ir.attachment": () => attachments,
  "project.milestone": () => [], "crm.lead": () => leads, "project.task.type": () => [], "account.move": () => [],
  "res.company": () => [], "crm.stage": () => [], "crm.tag": () => [], "hr.department": () => [], "hr.employee": () => [],
};
const FIELDS = {
  "res.partner": ["id", "name", "is_company", "parent_id", "commercial_partner_id", "company_id", "email", "phone", "company_type", "customer_rank", "supplier_rank"],
  "project.project": ["id", "name", "date_start", "date", "task_count", "partner_id", "user_id", "description", "color", "active", "allow_milestones", "company_id", "stage_id"],
  "project.task": ["id", "name", "stage_id", "state", "project_id", "partner_id", "user_ids", "date_deadline", "milestone_id", "message_ids"],
  "res.users": ["id", "name", "login", "share", "active", "partner_id", "company_id", "company_ids", "groups_id"],
  "mail.message": ["id", "author_id", "date", "body", "message_type", "subtype_id", "attachment_ids", "res_id", "model"],
  "ir.attachment": ["id", "name", "mimetype", "res_model", "res_id", "datas", "file_size", "create_date", "description", "create_uid"],
  "crm.lead": ["id", "name", "partner_id", "stage_id", "user_id"],
};
const fieldsGet = (m) => Object.fromEntries((FIELDS[m] || ["id"]).map((f) => [f, { type: "char", string: f }]));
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
// Fails ONLY the project.task read behind taskClientPartnerId, so the fail-open probe isolates that
// single transient error instead of breaking the whole request.
let breakTaskOwnerRead = false;
let breakAttCount = false; // fails ONLY ir.attachment.search_count, whose sole caller is taskAttachmentCount
const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    let out = null;
    try {
      const { params } = JSON.parse(body || "{}");
      if (params?.service === "common") out = 2;
      else if (params?.service === "object" && params.method === "execute_kw") {
        const [, , , model, method, args = [], kwargs = {}] = params.args; // method idx 4
        const all = (MODELS[model] || (() => []))();
        if (method === "fields_get") out = fieldsGet(model);
        else if (method === "search_read") {
          let rows = applyDomain(all, args[0]);
          const order = String(kwargs.order || "");
          if (/\b(date|create_date)\b/.test(order)) { const dir = /desc/i.test(order) ? -1 : 1; const k = /create_date/.test(order) ? "create_date" : "date"; rows = [...rows].sort((a, b) => (String(a[k]) < String(b[k]) ? -1 : String(a[k]) > String(b[k]) ? 1 : 0) * dir); }
          if (Number.isFinite(Number(kwargs.limit))) rows = rows.slice(0, Number(kwargs.limit));
          out = pick(rows, args[1] || kwargs.fields);
        }
        else if (method === "read") {
          const wanted = kwargs.fields || args[1] || [];
          // Simulate ONE transient failure: the ownership read. Everything else keeps working, so the
          // probe isolates the fail-open rather than breaking the whole request.
          // ONLY the ownership read behind taskClientPartnerId. callerMayAccessTask also reads project_id but
          // asks for stage_id too, and actorTaskWriteDenial asks for user_ids — excluding both keeps this
          // injection from tripping the read gate, which would deny first and hide the fail-open entirely.
          if (breakTaskOwnerRead && model === "project.task" && wanted.includes("project_id")
              && !wanted.includes("stage_id") && !wanted.includes("user_ids")) throw new Error("simulated RPC failure");
          out = pick(all.filter((r) => (args[0] || []).map(Number).includes(Number(r.id))), wanted);
        }
        else if (method === "search") out = applyDomain(all, args[0]).map((r) => r.id);
        else if (method === "search_count") { if (breakAttCount && model === "ir.attachment") throw new Error("simulated RPC failure"); out = applyDomain(all, args[0]).length; }
        else if (method === "check_object_reference") out = ["mail.message.subtype", args[1] === "mt_comment" ? MT_COMMENT : MT_NOTE];
        else if (method === "message_post") { mutations.push({ model, method, kwargs }); out = ++msgSeq; }
        else if (method === "create") { mutations.push({ model, method, vals: args[0] }); out = 990000 + mutations.length; }
        else if (method === "write") {
          mutations.push({ model, method, ids: args[0], vals: args[1] });
          // MATERIALISED for ir.attachment: R-1 replaced the destructive unlink with an ARCHIVE (a write
          // clearing res_id), so a mock that only records the write leaves the row still attached and
          // every "the document is gone" assertion silently measures nothing.
          if (model === "ir.attachment") for (const id of (args[0] || [])) { const r = attachments.find((a) => Number(a.id) === Number(id)); if (r) Object.assign(r, args[1]); }
          out = true;
        }
        else if (method === "unlink") {
          mutations.push({ model, method, ids: args[0] });
          // Materialised, not just recorded: a downstream read (the evidence count) must SEE the removal.
          if (model === "ir.attachment") for (const id of (args[0] || [])) { const i = attachments.findIndex((a) => Number(a.id) === Number(id)); if (i >= 0) attachments.splice(i, 1); }
          out = true;
        }
        else out = [];
      } else out = true;
    } catch (e) {
      if (String(e && e.message) === "simulated RPC failure") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { message: "simulated RPC failure", data: { message: "simulated RPC failure" } } }));
        return;
      }
      out = true;
    }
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
const TEMPLATES_PATH = path.join(DATA_DIR, "service-templates.json");
const PINS_PATH = path.join(DATA_DIR, "stage-phases.json");
const APPROVALS_PATH = path.join(DATA_DIR, "task-approvals.json");
const acct = (id, email, roleKey, clientId, portalCategories) => ({
  id, name: email, email, role: roleKey, roleKey, allowedPages: null, clientId, portalCategories,
  status: "active", inviteToken: null, passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "rm",
});
const PRISTINE_ATTACHMENTS = JSON.parse(JSON.stringify(attachments));
function seed({ templates, pins, approvals } = {}) {
  // Restore the Odoo-side store as well as DATA_DIR: unlink is materialised, so without this a section
  // inherits the previous one's deletions and probes fail as 404 instead of testing their own rule.
  attachments.length = 0;
  for (const a of PRISTINE_ATTACHMENTS) attachments.push(JSON.parse(JSON.stringify(a)));
  for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
  fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([
    acct(1, "kozman@faroukkozman.net", "admin", null, null),
    acct(2, "acme@client.test", "client", ACME, null),
    acct(3, "emp@kozman.test", "employee", null, null),   // ZERO capabilities — the AUD-T1-01 attacker
    acct(4, "sara@kozman.test", "manager", null, null),    // holds addLead, NOT manageRoles
    acct(5, "coll@client.test", "client", ACME, ["collection"]), // collection-only: internal work is hidden
    // Settings is Administrator-only since t1/settings-admin-only (2026-09-19), so a manager can no longer
    // reach the service routes at all, and the stage-phase authority gate behind them would never be
    // exercised by anyone. This actor is an Administrator (so the Settings gate lets it through) with
    // manageRoles DENIED per account — the one supported way to hold the service routes without the phase
    // authority — so the phase gate stays the only barrier and keeps being graded.
    { ...acct(6, "phasegate@kozman.test", "admin", null, null), capabilityOverrides: { allow: [], deny: ["manageRoles"] } },
  ], null, 1));
  fs.writeFileSync(path.join(DATA_DIR, "role-migrations.json"), JSON.stringify([]));
  fs.writeFileSync(TEMPLATES_PATH, JSON.stringify(templates ?? [
    { name: "VAT Return", builtin: true, archived: false,
      stages: { "Data Collection": [{ name: "Collect Sales e-invoices", requires: "document" }],
                "Internal Review": [{ name: "Internal Review workpapers", requires: "document" }] },
      stagePhases: { "Data Collection": "collection", "Internal Review": "internal" } },
  ], null, 2));
  if (pins) fs.writeFileSync(PINS_PATH, JSON.stringify(pins, null, 2));
  if (approvals) fs.writeFileSync(APPROVALS_PATH, JSON.stringify(approvals, null, 2));
}
const env = () => ({ ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
  // ODOO_DB must be a name the write allowlist accepts, or rejectNonTestServerWrite refuses EVERY write
  // with "Write operations are only permitted on the test server's allowlisted database" and most of this
  // file grades that refusal instead of its own subject. It was "mock", and 47 rows were failing for that
  // reason at b4940e1. The Odoo target is still the loopback mock below; this string only feeds the gate,
  // and it is the same one docs/invite-link-matrix.mjs uses.
  ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "kozmandb", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "harness-dummy-secret", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` });
let srv = null, jars = {};
async function boot() {
  if (srv) { srv.kill(); await new Promise((r) => setTimeout(r, 400)); }
  jars = {};
  srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env: env(), stdio: ["ignore", "pipe", "pipe"] });
  let boot = ""; srv.stdout.on("data", (d) => (boot += d)); srv.stderr.on("data", (d) => (boot += d));
  for (let i = 0; i < 80; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); if (r.status === 401 || r.ok) return true; } catch {} await new Promise((r) => setTimeout(r, 250)); }
  console.error("SERVER DID NOT BOOT:\n" + boot.split("\n").slice(-25).join("\n")); process.exit(2);
}
// Ticket 1257: the audit ledger's entries for one task's portal submission (category "approval").
const auditLedger = () => { try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, "audit-log.json"), "utf8")); } catch { return []; } };
const submissionEntries = (from, taskId) => auditLedger().slice(from)
  .filter((e) => e.category === "approval" && /for approval/.test(String(e.message || "")))
  .map((e) => ({ actor: e.actor, actorAccountId: e.actorAccountId, facts: Number(e.facts?.taskId ?? taskId) }));
async function as(email, method, url, body) {
  if (!jars[email]) { const r = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: PW }) }); jars[email] = (r.headers.get("set-cookie") || "").split(";")[0]; }
  const r = await fetch(`${BASE}${url}`, { method, headers: { "Content-Type": "application/json", Cookie: jars[email] }, body: body === undefined ? undefined : JSON.stringify(body) });
  const ct = r.headers.get("content-type") || "";
  let j = {}, text = "";
  if (ct.includes("json")) { try { j = await r.json(); } catch {} } else { try { text = await r.text(); } catch {} }
  return { status: r.status, json: j, text, headers: r.headers };
}
const readTemplates = () => JSON.parse(fs.readFileSync(TEMPLATES_PATH, "utf8"));
const readPins = () => (fs.existsSync(PINS_PATH) ? JSON.parse(fs.readFileSync(PINS_PATH, "utf8")) : {});
const results = [];
const check = (name, want, got) => results.push({ name, want: String(want), got: String(got), ok: String(want) === String(got) });
// A crash mid-run used to print NOTHING: the print loop is at the end of the file, so every row already
// collected was lost and the run read as "0 passed, 0 failed". A base-vs-fix comparison then called the two
// trees identical when neither had produced a single row. The rows print on the way out whatever happens,
// and an early exit says so.
let reported = false;
function report(note) {
  if (reported) return 0;
  reported = true;
  const padName = (s, n) => (s + " ".repeat(n)).slice(0, n);
  let passed = 0;
  for (const r of results) { if (r.ok) passed++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${padName(r.name, 62)} want=${padName(r.want, 16)} got=${r.got}`); }
  console.log(`\n${passed}/${results.length} passed  (APP=${APP})${note ? `  ${note}` : ""}`);
  return passed;
}
process.on("exit", () => { if (!reported) report("INCOMPLETE — the run ended before the end of the file; these are only the rows that had run"); });

const VALID_STAGES = { "Data Collection": [{ name: "Collect Sales e-invoices", requires: "document" }],
                       "Internal Review": [{ name: "Internal Review workpapers", requires: "document" }] };
const POISON = { "Data Collection": "collection", "Internal Review": "collection" }; // reclassifies internal work

// ═════ AUD-T1-01 / R-1a — the /services family is capability-gated ═════════════════════════════════
// Non-vacuity vs cf4d54e: there, the employee PUT returned 200 and the poisoned map was ON DISK.
seed(); await boot();
{
  const before = JSON.stringify(readTemplates());
  const put = await as("emp@kozman.test", "PUT", "/integrations/odoo/services/VAT%20Return", { stages: VALID_STAGES, stagePhases: POISON });
  check("zero-cap employee PUT /services => 403", 403, put.status);
  // A 403 is not proof of no write — assert the FILE.
  check("  ...and the stored template is byte-unchanged", true, JSON.stringify(readTemplates()) === before);
  check("  ...Internal Review is still 'internal' on disk", "internal", readTemplates()[0].stagePhases["Internal Review"]);

  const post = await as("emp@kozman.test", "POST", "/integrations/odoo/services", { name: "Evil Svc", stages: VALID_STAGES, stagePhases: POISON });
  check("zero-cap employee POST /services => 403 (unswept class member)", 403, post.status);
  check("  ...and no template was created", 1, readTemplates().length);

  const del = await as("emp@kozman.test", "DELETE", "/integrations/odoo/services/VAT%20Return");
  check("zero-cap employee DELETE /services => 403 (unswept class member)", 403, del.status);
  check("  ...and the named template still exists", true, readTemplates().some((t) => t.name === "VAT Return"));

  // The manager is now refused BEFORE the phase gate: the services editor lives in Settings, and Settings
  // is Administrator-only. Asserted on the MESSAGE, so this row cannot be satisfied by the phase gate.
  const mgr = await as("sara@kozman.test", "PUT", "/integrations/odoo/services/VAT%20Return", { stages: VALID_STAGES });
  check("manager is refused by the Settings gate, not the phase gate", "Only the Administrator can use Settings.", mgr.json?.error ?? `status ${mgr.status}`);
  // BOTH DIRECTIONS — an over-tight gate is a defect too. Someone who passes the Settings gate but lacks
  // manageRoles must still be able to edit a checklist.
  const editor = await as("phasegate@kozman.test", "PUT", "/integrations/odoo/services/VAT%20Return", { stages: VALID_STAGES });
  check("no-manageRoles Administrator CAN still edit a checklist", 200, editor.status);
  // ...but may NOT reclassify a stage as client-facing — that is the authorization input. The message
  // separates the phase gate from the Settings gate, so this row still grades the gate it names.
  const mgrPhase = await as("phasegate@kozman.test", "PUT", "/integrations/odoo/services/VAT%20Return", { stages: VALID_STAGES, stagePhases: POISON });
  check("no-manageRoles may NOT change the phase map", 403, mgrPhase.status);
  check("  ...refused BY the phase gate, not the Settings gate", true, mgrPhase.json?.error !== "Only the Administrator can use Settings." && String(mgrPhase.json?.error || "").length > 0);
  // BY NAME, not by position: with writes permitted this section creates templates, so "the first one"
  // stopped being VAT Return and the row read undefined. It passed before only because the environment
  // refusal kept every write from happening at all.
  // FOLDED, like the server folds: sanitizeStagePhases lower-cases every stage key by design, so a phase
  // map that has been through any legitimate write is keyed "internal review". Reading the fixture's
  // capitalisation asserted the shape of the SEED, and passed only while the environment refusal stopped
  // every write from happening. The failure value names the keys that are there, since this suite prints
  // want/got and nothing else.
  check("  ...and the phase map on disk is unchanged", "internal", (() => {
    const found = readTemplates().find((t) => t.name === "VAT Return");
    if (!found) return `<no VAT Return; on disk: ${readTemplates().map((t) => t.name).join(", ") || "nothing"}>`;
    const folded = Object.fromEntries(Object.entries(found.stagePhases || {}).map(([k, v]) => [String(k).trim().toLowerCase(), v]));
    return folded["internal review"] ?? `<no phase; keys: ${Object.keys(folded).join(", ")}>`;
  })());
  // Re-submitting the SAME map during a normal save is not a change and must not be refused.
  const same = await as("phasegate@kozman.test", "PUT", "/integrations/odoo/services/VAT%20Return", { stages: VALID_STAGES, stagePhases: { "Data Collection": "collection", "Internal Review": "internal" } });
  check("re-submitting the SAME phase map is allowed", 200, same.status);
  // And an admin can legitimately change it.
  const adm = await as("kozman@faroukkozman.net", "PUT", "/integrations/odoo/services/VAT%20Return", { stages: VALID_STAGES, stagePhases: { "Data Collection": "collection", "Internal Review": "internal" } });
  check("admin CAN write the phase map", 200, adm.status);
}

// ═════ AUD-T1-01 / R-1b — a poisoned pin does NOT survive the template correction ══════════════════
// The audit's measured sequence: poison, wipe pins, client read (pins collection), operator CORRECTS the
// template, fresh boot, client read => still 200 on the internal task. That is what must now fail.
{
  // Seed a pin that is poisoned relative to a CORRECT template — i.e. exactly the state left behind
  // after an attacker's edit was reverted. The pin claims the internal stage is collection.
  seed({ pins: { [String(S_INTERNAL)]: { phase: "collection", source: "name", stageName: "Internal Review", projectId: P_ACME, at: "2026-07-01T00:00:00.000Z" } } });
  await boot();
  const ev = await as("acme@client.test", "GET", "/integrations/odoo/tasks/1002/evidence");
  check("POISONED PIN + corrected template => evidence on the INTERNAL task DENIED", 403, ev.status);
  const d = (await as("acme@client.test", "GET", "/integrations/odoo/data")).json;
  const ids = (d.tasks || []).filter((t) => t.phase === "collection").map((t) => Number(t.id)).sort().join(",");
  // 1003 is the completed collection task added for the F1 reopen fixture; it is legitimately in the
  // collection set. What must be ABSENT is 1002 — the internal task the poisoned pin used to expose.
  check("  ...and the INTERNAL task is not in the collection set", false, ids.split(",").includes("1002"));
  check("  ...while the client's real collection work still is", "1001,1003,1004", ids);
  check("  ...the client's own collection task IS still there (not over-tight)", true, ids.includes("1001"));
  // The pin healed to the template rather than being trusted.
  check("  ...the stored pin was HEALED to the template", "internal", readPins()[String(S_INTERNAL)]?.phase);
  check("  ...and records what it was healed from (provenance)", "collection", readPins()[String(S_INTERNAL)]?.healedFrom);
  // Provenance must survive the /data read path too — it resolves the live name FIRST (precedence
  // unification), so the pin is rewritten by pinStagePhase rather than healed via stagePhaseOf.
  await as("coll@client.test", "GET", "/integrations/odoo/data");
  check("  ...and the trail SURVIVES a /data read that re-pins", "collection", readPins()[String(S_INTERNAL)]?.healedFrom);

  // A pin whose stage name NO live template declares cannot be justified => dropped, fail closed.
  seed({ pins: { "9999": { phase: "collection", source: "name", stageName: "Ghost Stage", projectId: P_ACME, at: "2026-07-01T00:00:00.000Z" } } });
  await boot();
  check("a pin for an UNDECLARED stage name is dropped by the migration", undefined, readPins()["9999"]);
}

// ═════ AUD-T1-02 / R-2 — anything derived from a withheld message is withheld with it ══════════════
// Non-vacuity vs cf4d54e: there the listing contained INTERNAL-fee-memo.pdf and the download returned
// 200 with the body "SECRET".
{
  seed(); await boot();
  const ev = await as("acme@client.test", "GET", "/integrations/odoo/tasks/1001/evidence");
  check("client evidence on their OWN collection task => 200", 200, ev.status);
  const names = (ev.json.attachments || []).map((a) => a.name).sort().join(",");
  // firm-checklist.pdf is a staff file carried by NO message, which is the stated limit of the
  // "withhold what a withheld message references" rule — it is correctly still listed. What must be
  // absent is the file the INTERNAL NOTE carried.
  check("  ...the internal note's FILE is not listed", false, names.includes("INTERNAL-fee-memo.pdf"));
  check("  ...and the staff no-message file is still listed (documented limit)", true, names.includes("firm-checklist.pdf"));
  check("  ...and its id is absent (the download route's only parameter)", false,
    JSON.stringify(ev.json.attachments || []).includes(String(ATT_INTERNAL)));
  // BOTH DIRECTIONS — the client's own upload, referenced by NO message, must survive.
  check("  ...the client's OWN upload survives (not over-tight)", true, names.includes("own-collection.pdf"));
  check("  ...and the note TEXT is still withheld (c340d34 intact)", false,
    JSON.stringify(ev.json.messages || []).includes("do not release"));

  // THE SECOND GATE: the download takes a bare id and resolves res_id itself, so it is reachable
  // WITHOUT the listing. Fixing the listing alone leaves this open.
  const dl = await as("acme@client.test", "GET", `/integrations/odoo/attachments/${ATT_INTERNAL}/download`);
  check("direct download of the internal note's file BY KNOWN ID => 403", 403, dl.status);
  check("  ...and no bytes were served", false, String(dl.text || "").includes("SECRET"));
  const own = await as("acme@client.test", "GET", `/integrations/odoo/attachments/${ATT_OWN}/download`);
  check("client CAN still download their own document", 200, own.status);
  check("  ...and gets the real bytes", true, String(own.text || "").includes("OWNBYTES"));
  // Discriminators unchanged.
  check("foreign tenant's file still 403", 403, (await as("acme@client.test", "GET", `/integrations/odoo/attachments/${ATT_BETA}/download`)).status);
  // STAFF are unaffected — the withholding is client-only.
  const adminEv = await as("kozman@faroukkozman.net", "GET", "/integrations/odoo/tasks/1001/evidence");
  check("admin still sees ALL attachments", "INTERNAL-fee-memo.pdf,firm-checklist.pdf,own-collection.pdf", (adminEv.json.attachments || []).map((a) => a.name).sort().join(","));
  check("admin can still download the internal file", 200, (await as("kozman@faroukkozman.net", "GET", `/integrations/odoo/attachments/${ATT_INTERNAL}/download`)).status);
}

// ═════ AUD-T1-01 second pass — THE FOURTH FAMILY MEMBER: PATCH /services/:name/archive ═════════════
// `archived` is an authorization input for the same reason `stagePhases` is: resolveStagePhaseByName
// SKIPS archived templates, so toggling it moves a declaration in or out of force. The re-audit found
// this route completely ungated — a zero-capability employee could UN-archive a template declaring the
// firm's internal stage "collection" and hand that work to the client.
{
  // Legacy Service is ARCHIVED and declares Internal Review as collection; the live template leaves it
  // undeclared, so the internal task is unresolved => internal => hidden. Un-archiving arms it.
  seed({ templates: [
    { name: "VAT Return", builtin: true, archived: false,
      stages: { "Data Collection": [{ name: "Collect Sales e-invoices", requires: "document" }] },
      stagePhases: { "Data Collection": "collection" } },
    { name: "Legacy Service", builtin: false, archived: true,
      stages: { "Internal Review": [{ name: "Internal Review workpapers", requires: "document" }] },
      stagePhases: { "Internal Review": "collection" } },
  ] });
  await boot();
  const before = (await as("coll@client.test", "GET", "/integrations/odoo/data")).json;
  check("BEFORE: the internal task is NOT in the client payload", false, (before.tasks || []).some((t) => Number(t.id) === 1002));
  check("BEFORE: evidence on it is refused", 403, (await as("coll@client.test", "GET", "/integrations/odoo/tasks/1002/evidence")).status);
  check("NON-VACUITY: the client DOES receive their own collection task", true, (before.tasks || []).some((t) => Number(t.id) === 1001));

  const pat = await as("emp@kozman.test", "PATCH", "/integrations/odoo/services/Legacy%20Service/archive", { archived: false });
  check("zero-cap employee PATCH .../archive => 403 (the FOURTH member)", 403, pat.status);
  check("  ...and the archived flag on disk is unchanged", true, readTemplates().find((t) => t.name === "Legacy Service").archived === true);
  const after = (await as("coll@client.test", "GET", "/integrations/odoo/data")).json;
  check("  ...so the internal task STAYS withheld", false, (after.tasks || []).some((t) => Number(t.id) === 1002));
  check("  ...and evidence on it is still refused", 403, (await as("coll@client.test", "GET", "/integrations/odoo/tasks/1002/evidence")).status);

  // The OTHER direction the re-audit found: because R-1b re-derives phases live, archiving can take a
  // client's collection portal DARK. That is a denial, but still a change to what an external party
  // sees, so it sits behind the same tier.
  const dark = await as("emp@kozman.test", "PATCH", "/integrations/odoo/services/VAT%20Return/archive", { archived: true });
  check("zero-cap employee cannot archive the LIVE template either", 403, dark.status);
  const still = (await as("coll@client.test", "GET", "/integrations/odoo/data")).json;
  check("  ...so the client's collection work does NOT go dark", true, (still.tasks || []).some((t) => Number(t.id) === 1001));

  // BOTH DIRECTIONS — someone past the Settings gate but without manageRoles may archive when it changes
  // NOTHING a client can see, but not when it does; an admin may do either. (A manager is refused earlier
  // now: Settings is Administrator-only. The row above this section keeps that separate.)
  const noop = await as("phasegate@kozman.test", "PATCH", "/integrations/odoo/services/Legacy%20Service/archive", { archived: true });
  check("no-manageRoles CAN re-apply an archive that changes nothing (no-op)", 200, noop.status);
  const mgrArms = await as("phasegate@kozman.test", "PATCH", "/integrations/odoo/services/Legacy%20Service/archive", { archived: false });
  check("no-manageRoles may NOT un-archive when it CHANGES the phase set", 403, mgrArms.status);
  check("  ...refused BY the phase gate, not the Settings gate", true, mgrArms.json?.error !== "Only the Administrator can use Settings." && String(mgrArms.json?.error || "").length > 0);
  const admArms = await as("kozman@faroukkozman.net", "PATCH", "/integrations/odoo/services/Legacy%20Service/archive", { archived: false });
  check("admin CAN (it is a disclosure decision, and they hold it)", 200, admArms.status);
}

// ═════ THE EFFECT GATE covers the WHOLE family — the two bypasses the re-audit walked through ═══════
// Fixture: TWO ACTIVE templates DISAGREE about "Internal Review" (one says internal, one says
// collection), so resolveStagePhaseByName refuses (>1 => null) => unresolved => internal => hidden.
// Removing EITHER side lets the survivor win — reachable without ever touching a phase map.
{
  const RIVAL = { name: "Rival Service", builtin: false, archived: false,
    stages: { "Internal Review": [{ name: "Internal Review workpapers", requires: "document" }] },
    stagePhases: { "Internal Review": "collection" } };
  const MAIN = { name: "VAT Return", builtin: true, archived: false,
    stages: { "Data Collection": [{ name: "Collect Sales e-invoices", requires: "document" }],
              "Internal Review": [{ name: "Internal Review workpapers", requires: "document" }] },
    stagePhases: { "Data Collection": "collection", "Internal Review": "internal" } };
  const bothActive = () => [JSON.parse(JSON.stringify(MAIN)), JSON.parse(JSON.stringify(RIVAL))];

  seed({ templates: bothActive() }); await boot();
  check("precondition: the DISPUTED stage is unresolved => task hidden", false,
    ((await as("coll@client.test", "GET", "/integrations/odoo/data")).json.tasks || []).some((t) => Number(t.id) === 1002));
  check("  ...and the client DOES get their own collection task (not an empty payload)", true,
    ((await as("coll@client.test", "GET", "/integrations/odoo/data")).json.tasks || []).some((t) => Number(t.id) === 1001));

  // BYPASS A — PUT: submit the phase map UNCHANGED but drop the stage from `stages`. The handler prunes
  // the map to surviving stages, deleting the "internal" declaration; Rival becomes the sole declarer.
  // Driven by the no-manageRoles Administrator: a manager is refused by the Settings gate first now, which
  // would satisfy this 403 without the phase gate ever running.
  const prune = await as("phasegate@kozman.test", "PUT", "/integrations/odoo/services/VAT%20Return", {
    stages: { "Data Collection": [{ name: "Collect Sales e-invoices", requires: "document" }] },
    stagePhases: { "Data Collection": "collection", "Internal Review": "internal" },
  });
  check("BYPASS A: PUT that PRUNES a declaration => 403", 403, prune.status);
  check("  ...refused BY the phase gate, not the Settings gate", true, prune.json?.error !== "Only the Administrator can use Settings." && String(prune.json?.error || "").length > 0);
  check("  ...the declaration survives on disk", "internal", readTemplates().find((t) => t.name === "VAT Return").stagePhases["Internal Review"]);
  check("  ...the internal task stays hidden", false,
    ((await as("coll@client.test", "GET", "/integrations/odoo/data")).json.tasks || []).some((t) => Number(t.id) === 1002));
  check("  ...and evidence on it is still refused", 403, (await as("coll@client.test", "GET", "/integrations/odoo/tasks/1002/evidence")).status);

  // BYPASS B — DELETE removes every declaration the template carried at once.
  seed({ templates: bothActive() }); await boot();
  const del = await as("phasegate@kozman.test", "DELETE", "/integrations/odoo/services/VAT%20Return");
  check("BYPASS B: DELETE that changes the phase set => 403", 403, del.status);
  check("  ...refused BY the phase gate, not the Settings gate", true, del.json?.error !== "Only the Administrator can use Settings." && String(del.json?.error || "").length > 0);
  check("  ...the template is still there", true, readTemplates().some((t) => t.name === "VAT Return"));
  check("  ...the internal task stays hidden", false,
    ((await as("coll@client.test", "GET", "/integrations/odoo/data")).json.tasks || []).some((t) => Number(t.id) === 1002));

  // OVER-TIGHTNESS, the other half of the finding: the gate compares CLIENT-VISIBLE effect, so archiving
  // a template whose stages are all internal (unresolved and internal are served identically) is allowed.
  seed({ templates: [ { name: "Internal Only", builtin: false, archived: false,
    stages: { "Back Office": [{ name: "Reconcile", requires: "document" }] },
    stagePhases: { "Back Office": "internal" } } ] });
  await boot();
  check("no-manageRoles CAN archive a template that changes nothing a client sees", 200,
    (await as("phasegate@kozman.test", "PATCH", "/integrations/odoo/services/Internal%20Only/archive", { archived: true })).status);
  check("  ...and it actually archived", true, readTemplates().find((t) => t.name === "Internal Only").archived === true);
}

// ═════ AUD-T1-03 / R-3 (the CRM activity feed predicate): deleted in round 7 (Q8). GET /crm/:id/activities ══
// and the portal feed are retired (Q3); the lead-chatter fixture above is left inert.

// ═════ R-6 — `source` is normalized ON LOAD, not only on write ═════════════════════════════════════
{
  // A hand-edited/legacy entry claiming source:"client" for a STAFF submission would skip the SoD block.
  seed({ approvals: [{ taskId: 1001, taskName: "x", projectName: "y", submittedBy: "z", submittedAt: "2026-07-01T00:00:00.000Z", source: "bogus" }] });
  await boot();
  const rows = (await as("kozman@faroukkozman.net", "GET", "/integrations/odoo/task-approvals")).json.approvals || [];
  check("an unrecognized stored `source` is coerced to the RESTRICTIVE value", "staff", rows.find((a) => Number(a.taskId) === 1001)?.source);
  seed({ approvals: [{ taskId: 1001, taskName: "x", projectName: "y", submittedBy: "z", submittedAt: "2026-07-01T00:00:00.000Z" }] });
  await boot();
  const rows2 = (await as("kozman@faroukkozman.net", "GET", "/integrations/odoo/task-approvals")).json.approvals || [];
  check("a LEGACY entry with no `source` is treated as staff", "staff", rows2.find((a) => Number(a.taskId) === 1001)?.source);
}

// ═════ R-5 — the count trap must stay INERT (armed-trap guard) ═════════════════════════════════════
{
  // taskMessageCount/taskAttachmentCount never read subtype_id, so an internal note can satisfy a
  // client-facing completion gate. That is harmless ONLY while these routes are unreachable by a client.
  // This asserts the precondition, so adding either to the allowlist fails HERE rather than silently
  // arming a 409/200 oracle over the firm's internal note volume.
  seed(); await boot();
  const c = await as("acme@client.test", "POST", "/integrations/odoo/tasks/1001/complete", {});
  check("client cannot reach /complete (keeps the count trap inert)", 403, c.status);
  check("  ...refused by the client route allowlist, not by work authority", "CLIENT_FORBIDDEN", c.json.code);
  // /submit-completion IS client-reachable, on purpose: it is in CLIENT_ALLOWED_ROUTES and it is how the
  // portal asks for confirmation instead of closing a task (T1.6-b). The two rows here used to assert a
  // 403 and passed only because the environment refusal returned that status for every write — the row
  // was grading the environment, not the policy, and it named a policy this app does not have.
  // What matters is the boundary that IS real: the client may ask, and the request must not become a
  // completion, and the refusal it can provoke must not disclose the firm's internal note volume.
  const s = await as("acme@client.test", "POST", "/integrations/odoo/tasks/1001/submit-completion", {});
  check("client CAN reach /submit-completion (the portal's own path)", true, s.status !== 403, `status ${s.status}`);
  check("  ...and it did not complete the task", 0,
    mutations.filter((m) => m.method === "write" && String(m.vals?.state) === "1_done").length);
  check("  ...and any refusal states no counts", false, /\b\d+\s*(message|attachment|note)/i.test(String(s.json?.error || "")),
    String(s.json?.error || "").slice(0, 60));
}

// ═════ AUD-T1-04 / R-4 — /complete carries the approval capability + SoD ═══════════════════════════
{
  // Non-vacuity vs cf4d54e: there this route had NO capability and NO SoD check, so a zero-capability
  // employee completing an assigned task returned 200 and wrote state:1_done.
  // The re-audit's issue 2: the new SoD block dead-ended an admin/ceo ASSIGNEE on a project they do not
  // own — the browser's canApproveTask returns true for admin/ceo on its first line and never offers
  // submit-for-approval, so the server's "submit it for approval instead" pointed at a button that does
  // not exist. Server and browser must agree on who may direct-complete.
  seed(); await boot();
  mutations.length = 0;
  // SEPARATION OF DUTIES HOLDS ON THE SERVER — an admin assignee on a project they do not own is still
  // refused. The first attempt at the re-audit's lockout finding exempted admin/ceo here, which removed
  // the dead end by deleting the control and broke the T1.6-b property an audit had already confirmed
  // (t1-portal-write-matrix caught it). The control stays; the BROWSER was corrected instead.
  const adminAssignee = await as("kozman@faroukkozman.net", "POST", "/integrations/odoo/tasks/1001/complete", {});
  check("SoD intact: admin ASSIGNEE on a non-owned project cannot direct-complete", 403, adminAssignee.status);
  check("  ...and nothing was finalized", 0, mutations.filter((m) => m.method === "write" && String(m.vals?.state) === "1_done").length);
  // AND THEY ARE NOT DEAD-ENDED: the route the browser now sends them to actually works for them. That
  // pair is what makes the refusal above a routing decision rather than a wall. (canApproveTask applies
  // the self-approval test ahead of its admin/ceo short-circuit, so the UI offers submit, not complete.)
  const alt = await as("kozman@faroukkozman.net", "POST", "/integrations/odoo/tasks/1001/submit-completion", { submittedBy: "Admin" });
  check("  ...but submit-for-approval DOES work for them (no dead end)", 200, alt.status);
  check("  ...and it recorded a staff-sourced approval", "staff", alt.json.approval?.source);

  mutations.length = 0;
  const emp = await as("emp@kozman.test", "POST", "/integrations/odoo/tasks/1001/complete", {});
  check("zero-cap staff cannot direct-complete a task", 403, emp.status);
  check("  ...and NO state:1_done reached Odoo", 0, mutations.filter((m) => m.method === "write" && String(m.vals?.state) === "1_done").length);
}

// ═════ F1 — REOPEN a completed task (approvers only) ═════════════════════════════════════════════════
{
  seed(); await boot();
  const unlinks = () => mutations.filter((m) => m.method === "unlink");
  const reopen = (who, id) => as(who, "POST", `/integrations/odoo/tasks/${id}/reopen`, {});
  mutations.length = 0;
  // A zero-capability employee holds no approveTaskCompletion.
  check("F1: zero-cap staff cannot reopen", 403, (await reopen("emp@kozman.test", 1003)).status);
  check("  ...and no state was written", 0, mutations.filter((m) => m.method === "write").length);
  check("F1: a CLIENT cannot reach the route at all", 403, (await reopen("coll@client.test", 1003)).status);
  check("  ...refused by the client allowlist", "CLIENT_FORBIDDEN", (await reopen("coll@client.test", 1003)).json.code);
  mutations.length = 0;
  const ok = await reopen("kozman@faroukkozman.net", 1003);
  check("F1: an approver CAN reopen a completed task", 200, ok.status);
  check("  ...and it wrote state back to in-progress", "01_in_progress",
    mutations.filter((m) => m.method === "write" && m.model === "project.task").map((m) => m.vals?.state)[0]);
  check("  ...and left the STAGE alone (completion never moved it)", true,
    mutations.filter((m) => m.method === "write").every((m) => !("stage_id" in (m.vals || {}))));
  // Reopening something already open is refused rather than silently "succeeding".
  check("F1: reopening an OPEN task => 409", 409, (await reopen("kozman@faroukkozman.net", 1001)).status);
}

// ═════ F2 — DELETE an uploaded document ══════════════════════════════════════════════════════════════
{
  seed(); await boot();
  const del = (who, id) => as(who, "DELETE", `/integrations/odoo/attachments/${id}`);
  mutations.length = 0;
  // A client may remove THEIR OWN upload (marker recorded at upload) on an open task.
  check("F2: client CAN delete their own upload", 200, (await del("coll@client.test", ATT_OWN)).status);
  // R-1 invariant 4: deletion ARCHIVES rather than unlinks — the row and its bytes survive and only the
  // task link is cleared. "It worked" is therefore a recorded WRITE, and NO unlink at all.
  check("  ...and it archived rather than destroyed the row", 1, mutations.filter((m) => m.model === "ir.attachment" && m.method === "write").length);
  check("  ...with nothing unlinked", 0, mutations.filter((m) => m.method === "unlink").length);
  // ...but NOT the firm's file on the same task — no marker, so not theirs.
  mutations.length = 0;
  check("F2: client CANNOT delete the FIRM's file on their own task", 403, (await del("coll@client.test", 8004)).status);
  check("  ...and nothing was unlinked", 0, mutations.filter((m) => m.method === "unlink").length);
  // ...nor an internal-note attachment they cannot even see.
  check("F2: client CANNOT delete an internal-note attachment", 403, (await del("coll@client.test", ATT_INTERNAL)).status);
  // ...nor another tenant's.
  check("F2: client CANNOT delete another tenant's document", 403, (await del("coll@client.test", ATT_BETA)).status);
  // STAFF with write authority may delete any attachment on the task.
  mutations.length = 0;
  check("F2: staff CAN delete the firm's file", 200, (await del("kozman@faroukkozman.net", 8004)).status);
  check("  ...and it archived (write, not unlink)", true, mutations.some((m) => m.model === "ir.attachment" && m.method === "write") && !mutations.some((m) => m.method === "unlink"));
}
// F2 — not after sign-off: the same client, the same file, on a task that is DONE.
{
  seed(); await boot();
  mutations.length = 0;
  // 8005 is the client's OWN upload (marker present) on task 1003, which is state 1_done. Everything
  // except the sign-off passes, so this isolates the state rule: 409, not 403.
  const onDone = await as("coll@client.test", "DELETE", "/integrations/odoo/attachments/8005");
  check("F2: the client's own document on a CONFIRMED task => 409, not deletable", 409, onDone.status);
  check("  ...and nothing was unlinked", 0, mutations.filter((m) => m.method === "unlink").length);
  // R-1 CHANGED THIS DELIBERATELY. The state rule used to live only in the client arm, so staff could
  // strip evidence off a signed-off task; it is now shared, and the refusal applies to both. The
  // non-vacuity control moves to an OPEN task, which still proves the 409 above is the state rule rather
  // than a broken fixture.
  check("F2: staff are ALSO refused on a confirmed task (R-1 invariant 2)", 409,
    (await as("kozman@faroukkozman.net", "DELETE", "/integrations/odoo/attachments/8005")).status);
  check("  control: staff CAN still remove a document from an OPEN task", 200,
    (await as("kozman@faroukkozman.net", "DELETE", `/integrations/odoo/attachments/${ATT_OWN}`)).status);
}

// ═════ F3 — task edits persist, with a FIELD-LEVEL gate ══════════════════════════════════════════════
{
  seed(); await boot();
  const patch = (who, id, body) => as(who, "PATCH", `/integrations/odoo/tasks/${id}`, body);
  mutations.length = 0;
  // A MANAGER may set scheduling fields — this is the whole point of the change.
  const mgr = await patch("sara@kozman.test", 1001, { deadline: "2026-09-30", priority: "1" });
  check("F3: manager CAN set deadline + priority", 200, mgr.status);
  const wrote = mutations.filter((m) => m.method === "write" && m.model === "project.task").pop();
  check("  ...and it reached Odoo (not just localStorage)", "2026-09-30", wrote?.vals?.date_deadline);
  check("  ...including priority", "1", wrote?.vals?.priority);
  // ...but NOT the stage: that decides the task's phase, hence what a client may see.
  mutations.length = 0;
  // THE OUTCOME, not the status code. This row wanted 403 and got it from the environment refusal, which
  // applied to every write; with writes permitted the request reaches the handler and answers 404,
  // because this harness's Odoo mock has no stage table to resolve "Internal Review" against. Either way
  // the property that matters is the same and is now what is asserted: the move does not happen, and the
  // request is not accepted. A status-only row here was grading the mock.
  const stage = await patch("sara@kozman.test", 1001, { stage: "Internal Review" });
  check("F3: a manager's stage move is not accepted", true, stage.status !== 200, `status ${stage.status}`);
  check("  ...and nothing was written", 0, mutations.filter((m) => m.method === "write").length);
  check("  ...least of all a stage change", 0, mutations.filter((m) => m.method === "write" && m.vals && "stage_id" in m.vals).length);
  // A client cannot reach the route at all.
  check("F3: a CLIENT cannot reach the edit route", "CLIENT_FORBIDDEN", (await patch("coll@client.test", 1001, { deadline: "2026-09-30" })).json.code);
  // Validation, both directions.
  check("F3: a malformed deadline is refused", 400, (await patch("sara@kozman.test", 1001, { deadline: "30/09/2026" })).status);
  check("F3: a bogus priority is refused", 400, (await patch("sara@kozman.test", 1001, { priority: "9" })).status);
}

// ═════ AUDIT FIXES on the four features ══════════════════════════════════════════════════════════════
{
  seed(); await boot();
  const del = (who, id) => as(who, "DELETE", `/integrations/odoo/attachments/${id}`);

  // ISSUE 1 (CRITICAL) — the delete gate FAILED OPEN when its authority input broke. taskClientPartnerId
  // returns null on any RPC error, clientUploadMarker(null) is "", and a firm attachment's
  // `description: false` also stringifies to "" — so the two matched and the client deleted the firm's
  // documents on a single transient failure.
  mutations.length = 0;
  breakTaskOwnerRead = true;
  const failOpen = await del("coll@client.test", 8004); // the FIRM's file on the client's own task
  breakTaskOwnerRead = false;
  check("ISSUE1: ownership read fails => client delete DENIED (not granted)", true, failOpen.status !== 200);
  check("  ...and NOTHING was unlinked", 0, mutations.filter((m) => m.method === "unlink").length);
  // NON-VACUITY: with the read working, the same call is still refused for the right reason (not theirs),
  // and the client's own file still deletes — so the probe is isolating the failure, not a dead route.
  check("  ...with the read working, the firm's file is still refused", 403, (await del("coll@client.test", 8004)).status);
  check("  ...and the client's OWN file still deletes", 200, (await del("coll@client.test", ATT_OWN)).status);
}
{
  // ISSUE 2 (HIGH) — a client could withdraw the document a PENDING approval rests on, and the approver
  // then signed off on nothing. Two fixes: the client's delete is refused while an approval is pending,
  // and approve-completion re-checks the evidence (which also covers a STAFF deletion).
  seed(); await boot();
  const ledgerAtt = auditLedger().length;
  await as("coll@client.test", "POST", "/integrations/odoo/tasks/1001/attachment",
    { fileName: "proof.pdf", data: Buffer.from("PROOF").toString("base64"), complete: true });
  check("1257: the client's attachment submission writes ONE audit entry, the actor from the session",
    [{ actor: "coll@client.test", actorAccountId: 5, facts: 1001 }], submissionEntries(ledgerAtt, 1001));
  const pending = ((await as("kozman@faroukkozman.net", "GET", "/integrations/odoo/task-approvals")).json.approvals || [])
    .some((a) => Number(a.taskId) === 1001);
  check("ISSUE2: the client's submission created a pending approval", true, pending);
  mutations.length = 0;
  const midFlight = await as("coll@client.test", "DELETE", `/integrations/odoo/attachments/${ATT_OWN}`);
  check("ISSUE2: client cannot delete evidence while an approval is PENDING", 409, midFlight.status);
  check("  ...and nothing was unlinked", 0, mutations.filter((m) => m.method === "unlink").length);
  // R-1 CLOSED THE OTHER ROUTE TOO: staff can no longer delete while an approval is pending either, so
  // the withdrawal can no longer happen mid-flight from any arm. That makes the approve-side decrease
  // check belt-and-braces rather than the only guard — so it is now exercised directly, by a baseline
  // that claims more evidence than the task holds, instead of by a deletion the server would refuse.
  mutations.length = 0;
  const staffMidFlight = await as("kozman@faroukkozman.net", "DELETE", `/integrations/odoo/attachments/8004`);
  check("ISSUE2: STAFF also cannot delete while an approval is pending", 409, staffMidFlight.status);
  check("  ...and nothing was unlinked or archived", 0, mutations.filter((m) => m.method === "unlink" || (m.model === "ir.attachment" && m.method === "write")).length);
}
{
  // ISSUE 3 — the marker must come from the PROJECT's partner, the same source the read gate uses, not
  // from the task's own partner_id. On a cross-wired task the old code stamped ANOTHER tenant's id.
  seed(); await boot();
  mutations.length = 0;
  const up = await as("coll@client.test", "POST", "/integrations/odoo/tasks/1004/attachment",
    { fileName: "x.pdf", data: Buffer.from("X").toString("base64") });
  check("ISSUE3: a client upload is stamped with the PROJECT's client company", 201, up.status);
  const stamped = mutations.filter((m) => m.method === "create" && m.model === "ir.attachment").pop();
  check("  ...and that is the caller's own company, not the task's partner_id", `[[KZUP|client:${ACME}]]`, stamped?.vals?.description);
}

// ═════ THE WRITTEN-UPDATE PATH must still be approvable (the shipped portal route) ═══════════════════
// The portal's portalMessage() posts the client's RAW text with complete:true. taskMessageCount only
// counts messages carrying the 📝 work-update marker, which only the STAFF panel adds — so a client
// update is born with zero counted evidence. An absolute evidence check refused it forever, on a
// requirement (REQ_EITHER) whose own rule is that a message alone is enough. The check now compares
// against the baseline captured at submission, so "never had a countable document" and "had one and lost
// it" stop looking the same.
{
  seed(); await boot();
  // Task 1002 is INTERNAL phase, so use 1001 — and first remove every document, so the ONLY thing behind
  // this submission is the written update. Without that the probe could pass on a leftover attachment.
  for (const id of [ATT_OWN, 8004, ATT_INTERNAL]) await as("kozman@faroukkozman.net", "DELETE", `/integrations/odoo/attachments/${id}`);
  check("WRITTEN-UPDATE: the task has NO documents at all", 0,
    ((await as("kozman@faroukkozman.net", "GET", "/integrations/odoo/tasks/1001/evidence")).json.attachments || []).length);
  const ledgerMsg = auditLedger().length;
  const sent = await as("coll@client.test", "POST", "/integrations/odoo/tasks/1001/message",
    { body: "I emailed the statements over.", complete: true });
  check("WRITTEN-UPDATE: the client's update is accepted", 201, sent.status);
  check("1257: the client's message submission writes ONE audit entry, the actor from the session",
    [{ actor: "coll@client.test", actorAccountId: 5, facts: 1001 }], submissionEntries(ledgerMsg, 1001));
  check("  ...and the portal is told it is awaiting confirmation", true, sent.json.awaitingConfirmation === true);
  mutations.length = 0;
  const appr = await as("kozman@faroukkozman.net", "POST", "/integrations/odoo/tasks/1001/approve-completion", {});
  check("WRITTEN-UPDATE: the approver CAN confirm it (was refused forever)", 200, appr.status);
  check("  ...and the completion actually landed", 1,
    mutations.filter((m) => m.method === "write" && String(m.vals?.state) === "1_done").length);
}
{
  // ...while the real defect still refuses: evidence that EXISTED at submission and was then removed.
  // The decrease rule, exercised directly: a baseline claiming MORE evidence than the task now holds is
  // exactly the state a withdrawal would leave behind, and it is reachable without performing a deletion
  // the server now refuses (R-1 blocks both arms while an approval is pending).
  seed({ approvals: [{ taskId: 1001, taskName: "x", projectName: "y", submittedBy: "coll@client.test",
    submittedAt: "2026-07-01T00:00:00.000Z", source: "client", evidenceAtSubmit: { msg: 0, att: 9 } }] });
  await boot();
  mutations.length = 0;
  const gone = await as("kozman@faroukkozman.net", "POST", "/integrations/odoo/tasks/1001/approve-completion", {});
  check("WITHDRAWN evidence is still refused (the defect this check exists for)", 409, gone.status);
  check("  ...and no completion was written", 0,
    mutations.filter((m) => m.method === "write" && String(m.vals?.state) === "1_done").length);
  check("  ...and the message does NOT blame a removal it cannot establish", true,
    /removed since/i.test(String(gone.json.error || "")));
}

// ═════ BASELINE ABSENCE IS THREE-WAY, and a failed capture fails CLOSED ══════════════════════════════
{
  // A capture that THREW must not look like a legacy record. Break ONLY ir.attachment.search_count —
  // taskAttachmentCount is its sole caller on this path — so the submission succeeds but its baseline
  // cannot be read.
  seed(); await boot();
  breakAttCount = true;
  const sub = await as("coll@client.test", "POST", "/integrations/odoo/tasks/1001/message",
    { body: "Sent it over.", complete: true });
  breakAttCount = false;
  check("BASELINE: the submission still succeeds when the capture fails", 201, sub.status);
  const stored = JSON.parse(fs.readFileSync(APPROVALS_PATH, "utf8")).find((a) => Number(a.taskId) === 1001);
  check("  ...and the record says UNKNOWN explicitly, not silently absent", true,
    stored && "evidenceAtSubmit" in stored && stored.evidenceAtSubmit === null);
  mutations.length = 0;
  const appr = await as("kozman@faroukkozman.net", "POST", "/integrations/odoo/tasks/1001/approve-completion", {});
  check("BASELINE: an UNKNOWN baseline FAILS CLOSED at sign-off", 409, appr.status);
  check("  ...and nothing was completed", 0,
    mutations.filter((m) => m.method === "write" && String(m.vals?.state) === "1_done").length);
}
{
  // A LEGACY record (key absent) must stay approvable — turning absence into "unknown" would make every
  // pre-existing pending approval unapprovable the moment this deploys.
  seed({ approvals: [{ taskId: 1002, taskName: "legacy", projectName: "p", submittedBy: "someone",
    submittedAt: "2026-07-01T00:00:00.000Z", source: "staff" }] });
  await boot();
  mutations.length = 0;
  check("BASELINE: a LEGACY entry (no key) is still approvable", 200,
    (await as("kozman@faroukkozman.net", "POST", "/integrations/odoo/tasks/1002/approve-completion", {})).status);
  check("  ...and it completed", 1, mutations.filter((m) => m.method === "write" && String(m.vals?.state) === "1_done").length);
}
{
  // A MALFORMED stored baseline is coerced to unknown on LOAD and therefore fails closed — the same
  // treatment `source` gets, because it is the same hand-editable store.
  seed({ approvals: [{ taskId: 1001, taskName: "bad", projectName: "p", submittedBy: "someone",
    submittedAt: "2026-07-01T00:00:00.000Z", source: "staff", evidenceAtSubmit: "nonsense" }] });
  await boot();
  mutations.length = 0;
  check("BASELINE: a MALFORMED stored baseline fails closed", 409,
    (await as("kozman@faroukkozman.net", "POST", "/integrations/odoo/tasks/1001/approve-completion", {})).status);
  check("  ...and nothing was completed", 0, mutations.filter((m) => m.method === "write" && String(m.vals?.state) === "1_done").length);
}
{
  // I.5 — approving with NO pending entry has no baseline and no submission context, so it is held to the
  // same evidence bar /complete applies instead of skipping the question.
  seed(); await boot();
  for (const id of [ATT_OWN, 8004, ATT_INTERNAL]) await as("kozman@faroukkozman.net", "DELETE", `/integrations/odoo/attachments/${id}`);
  mutations.length = 0;
  check("BASELINE: approving with NO submission and no evidence => 409", 409,
    (await as("kozman@faroukkozman.net", "POST", "/integrations/odoo/tasks/1001/approve-completion", {})).status);
  check("  ...and nothing was completed", 0, mutations.filter((m) => m.method === "write" && String(m.vals?.state) === "1_done").length);
}

const pass = report();
if (srv) srv.kill(); mock.close();
process.exit(pass === results.length ? 0 : 1);
