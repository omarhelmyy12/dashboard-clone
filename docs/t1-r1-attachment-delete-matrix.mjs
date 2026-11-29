// R-1 / AUD-T1-10 — the STAFF arm of DELETE /attachments/:id.
//
// The finding: a zero-capability `employee`, merely made an ASSIGNEE, permanently unlinked documents from
// a task — including after the task was completed — and the on-disk ledger recorded the actor as "System".
// The client arm of the same handler checks ownership, task state and the pending-approval store. The
// staff arm checked none of them: `actorTaskWriteDenial` admits EITHER capability+project-authority OR
// bare assignment, and deletion inherited the second path.
//
// FOUR INVARIANTS asserted here, each on a RECORDED EFFECT (an Odoo mutation or the on-disk ledger row),
// never on a status code — a 403 is not proof of no write:
//   1. capability, not assignment
//   2. refused on a completed/approved task, and while an approval is pending
//   3. the ledger names the acting account, session-derived, never body/header, never "System"
//   4. ARCHIVE, not unlink — the bytes survive and the row is recoverable
//
// G-1 (both directions): every refusal is paired with a positive control proving the authorised principal
// still succeeds, so an over-tight gate fails here too.
// G-2 (input failure): each new predicate's inputs are driven to error independently and required to land
// on deny.
//
// ISOLATED: Odoo mocked on loopback; the live host is never contacted. No machine-specific paths — the
// app root is derived from import.meta.url and CRM_FIXTURES is honoured if a caller sets it.
// Node: developed and run on v24.14.1.
//   Run: node docs/t1-r1-attachment-delete-matrix.mjs
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = process.env.T1_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DATA_DIR = path.join(os.tmpdir(), "kozman-r1-data");
const SESSION_DIR = path.join(os.tmpdir(), "kozman-r1-sessions");
const MOCK_PORT = 5181, API_PORT = 5180, PW = "TestPass123!";
const BASE = `http://127.0.0.1:${API_PORT}`;

const ACME = 701, BETA = 702;
const P_ACME = 9201, P_OTHER = 9202;
const S_COLLECT = 881, S_INTERNAL = 882;
const MT_COMMENT = 31, MT_NOTE = 32;
const MGR_UID = 40;   // owns P_ACME -> callerMayEditTask true; holds assignEmployees
const EMP_UID = 41;   // zero capabilities; ASSIGNEE of task 1001 — the finding's principal
const ADMIN_UID = 42;

const partners = [
  { id: ACME, name: "Acme Audit Co", is_company: true, parent_id: false, commercial_partner_id: [ACME, "Acme Audit Co"] },
  // A DIFFERENT client. callerMayEditProject also grants authority over any project belonging to a client
  // you manage, so P_OTHER must not share ACME or the "no project authority" probe proves nothing.
  { id: BETA, name: "Beta Trading Co", is_company: true, parent_id: false, commercial_partner_id: [BETA, "Beta Trading Co"] },
];
const projects = [
  { id: P_ACME, name: "Acme — VAT Return", partner_id: [ACME, "Acme Audit Co"], user_id: [MGR_UID, "Mia Manager"], task_count: 3, active: true, company_id: false, allow_milestones: true },
  // A project the manager does NOT own, for the project-authority direction.
  { id: P_OTHER, name: "Other — Bookkeeping", partner_id: [BETA, "Beta Trading Co"], user_id: [ADMIN_UID, "Admin"], task_count: 1, active: true, company_id: false, allow_milestones: true },
];
const T = (id, proj, name, stageId, stageName, users, state = "01_in_progress") => ({
  id, name, project_id: [proj, proj === P_ACME ? "Acme — VAT Return" : "Other — Bookkeeping"], partner_id: false,
  user_ids: users, stage_id: [stageId, stageName], state, date_deadline: "2026-07-31", message_ids: [],
});
const tasks = [
  T(1001, P_ACME, "📎 Collect Sales e-invoices", S_COLLECT, "Data Collection", [MGR_UID, EMP_UID]),
  T(1002, P_ACME, "📎 Internal Review workpapers", S_INTERNAL, "Internal Review", [MGR_UID]),
  T(1003, P_ACME, "📎 Signed engagement letter", S_COLLECT, "Data Collection", [MGR_UID, EMP_UID], "1_done"),
  T(1004, P_OTHER, "📎 Other project task", S_COLLECT, "Data Collection", [EMP_UID]),
  // No attachments, no messages, on a project the manager owns — so the R-3a probe reaches the
  // evidence branch rather than being refused earlier for want of project authority.
  T(1005, P_ACME, "📎 Nothing supplied yet", S_COLLECT, "Data Collection", [MGR_UID]),
];
const users = [
  { id: MGR_UID, name: "Mia Manager", login: "mia@kozman.test", share: false, active: true, partner_id: [141, "Mia Manager"] },
  { id: EMP_UID, name: "Emp Loyee", login: "emp@kozman.test", share: false, active: true, partner_id: [142, "Emp Loyee"] },
  { id: ADMIN_UID, name: "Admin", login: "kozman@faroukkozman.net", share: false, active: true, partner_id: [143, "Admin"] },
];
const A_OWN = 9001, A_FIRM = 9002, A_DONE = 9003, A_OTHER = 9004, A_PENDING = 9005;
const mkAtt = (id, name, resId, body, description = "") => ({
  id, name, mimetype: "application/pdf", res_model: "project.task", res_id: resId,
  file_size: body.length, create_date: "2026-07-01 09:00:00", datas: Buffer.from(body).toString("base64"), description,
});
const attachments = [
  mkAtt(A_OWN, "own-collection.pdf", 1001, "OWNBYTES", `[[KZUP|client:${ACME}]]`),
  mkAtt(A_FIRM, "DIRECT-workpaper.xlsx", 1001, "WORKPAPER"),
  mkAtt(A_DONE, "signed-letter.pdf", 1003, "SIGNED"),
  mkAtt(A_OTHER, "other.pdf", 1004, "OTHER"),
  mkAtt(A_PENDING, "pending-proof.pdf", 1002, "PENDING"),
];
// R-3d fixture: the SAME stage name exists on both projects with DIFFERENT ids, which is how Odoo really
// behaves — and a stage that exists only on the other project, which the picker must not offer.
const taskStageRows = [
  { id: S_COLLECT, name: "Data Collection", sequence: 1, project_ids: [P_ACME] },
  { id: S_INTERNAL, name: "Internal Review", sequence: 2, project_ids: [P_ACME] },
  { id: 891, name: "Data Collection", sequence: 1, project_ids: [P_OTHER] },
  { id: 892, name: "Bookkeeping Only", sequence: 2, project_ids: [P_OTHER] },
];
const mailMessages = [
  { id: 7101, res_id: 1001, model: "project.task", author_id: [ACME, "Acme Audit Co"], date: "2026-07-01 10:00:00",
    message_type: "comment", subtype_id: [MT_COMMENT, "Discussions"], attachment_ids: [], body: "📝 Work update: VAT < 5% is wrong and the total > 10k" },
  // A CRM activity entry, so the PATCH/DELETE activities routes can be driven. Those routes write a
  // permanent chatter body through `mail.message.write` WITHOUT going through postKwargs — the second
  // door that made AUD-R4-B-1 a BLOCK.
  { id: 7201, res_id: 5001, model: "crm.lead", author_id: [40, "Mia Manager"], date: "2026-07-02 10:00:00",
    message_type: "comment", subtype_id: [MT_COMMENT, "Discussions"], attachment_ids: [],
    body: "[[KZACT|t=note|v=internal|f=|e=0|d=0]] original activity text" },
];

const MODELS = {
  "res.partner": () => partners, "project.project": () => projects, "project.task": () => tasks,
  "res.users": () => users, "mail.message": () => mailMessages, "ir.attachment": () => attachments,
  "project.milestone": () => [], "crm.lead": () => [], "project.task.type": () => taskStageRows, "account.move": () => [],
  "res.company": () => [], "crm.stage": () => [], "crm.tag": () => [], "hr.department": () => [], "hr.employee": () => [],
};
const FIELDS = {
  "res.partner": ["id", "name", "is_company", "parent_id", "commercial_partner_id", "company_id", "email", "phone", "company_type", "customer_rank", "supplier_rank"],
  "project.project": ["id", "name", "date_start", "date", "task_count", "partner_id", "user_id", "description", "color", "active", "allow_milestones", "company_id", "stage_id"],
  "project.task": ["id", "name", "stage_id", "state", "project_id", "partner_id", "user_ids", "date_deadline", "milestone_id", "message_ids"],
  "res.users": ["id", "name", "login", "share", "active", "partner_id", "company_id", "company_ids", "groups_id"],
  "mail.message": ["id", "author_id", "date", "body", "message_type", "subtype_id", "attachment_ids", "res_id", "model"],
  "project.task.type": ["id", "name", "sequence", "project_ids"],
  "ir.attachment": ["id", "name", "mimetype", "res_model", "res_id", "datas", "file_size", "create_date", "description", "create_uid"],
};
const fieldsGet = (m) => Object.fromEntries((FIELDS[m] || ["id"]).map((f) => [f, { type: "char", string: f }]));
const matchOne = (rec, [field, op, want]) => {
  const v = rec[field]; const scalar = Array.isArray(v) ? v[0] : v;
  if (op === "=" || op === "==" || op === "=ilike") return String(scalar).toLowerCase() === String(want).toLowerCase();
  if (op === "!=") return String(scalar) !== String(want);
  if (op === "like" || op === "ilike") return String(v ?? "").toLowerCase().includes(String(want).toLowerCase());
  // x2many `in` is an INTERSECTION, not "is the first element" — a fixture that got this wrong once
  // reported a closed defect as open.
  if (op === "in") { const w = (Array.isArray(want) ? want : [want]).map(String); return Array.isArray(v) ? v.map(String).some((x) => w.includes(x)) : w.includes(String(scalar)); }
  if (op === "not in") { const w = (Array.isArray(want) ? want : [want]).map(String); return !w.includes(String(scalar)); }
  return true;
};
const applyDomain = (rows, d) => (!Array.isArray(d) || !d.length ? rows : rows.filter((r) => d.every((c) => (Array.isArray(c) ? matchOne(r, c) : true))));
const pick = (rows, fields) => rows.map((r) => { const o = { id: r.id }; for (const f of fields || []) if (f !== "id") o[f] = r[f] ?? false; return o; });

const mutations = [];
// G-2 switches: drive one predicate input to failure at a time.
let breakCapabilityRead = false, breakStateRead = false, breakAttachmentRead = false;
// AUD-R4-F-8. A THROWN read was the only failure mode the old switch could simulate, which is exactly
// why the other three went unnoticed for two audits: the gate denied on the one case the harness could
// produce and fell open on the three it could not. These reproduce the row being absent, the `state`
// field being absent, and `state: false` — each independently, per canonical §1.7.
let stateReadMode = null; // null | "empty" | "nofield" | "false"
const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    let out = null, rpcError = null;
    try {
      const { params } = JSON.parse(body || "{}");
      if (params?.service === "common") out = 2;
      else if (params?.service === "object" && params.method === "execute_kw") {
        const [, , , model, method, args = [], kwargs = {}] = params.args; // method is index 4
        const all = (MODELS[model] || (() => []))();
        const wanted = kwargs.fields || args[1] || [];
        if (breakStateRead && model === "project.task" && method === "read" && wanted.includes("state")) throw new Error("simulated RPC failure");
        // The three NON-throwing failure modes. Scoped to reads that ask for `state`, so the injection
        // cannot trip an earlier gate and mask the one under test (canonical §7).
        let injected = false;
        if (stateReadMode && model === "project.task" && method === "read" && wanted.includes("state")) {
          const ids = (args[0] || []).map(Number);
          const rows = all.filter((r) => ids.includes(Number(r.id)));
          if (stateReadMode === "empty") { out = []; injected = true; }
          else if (stateReadMode === "nofield") { out = rows.map((r) => ({ id: r.id })); injected = true; }
          else if (stateReadMode === "false") { out = rows.map((r) => ({ id: r.id, state: false })); injected = true; }
        }
        if (breakCapabilityRead && model === "project.project" && method === "read") throw new Error("simulated RPC failure");
        if (breakAttachmentRead && model === "ir.attachment" && method === "read") throw new Error("simulated RPC failure");
        if (injected) { /* the injected payload IS the answer — do not let the dispatch overwrite it */ }
        else if (method === "fields_get") out = fieldsGet(model);
        else if (method === "search_read") {
          let rows = applyDomain(all, args[0]);
          const order = String(kwargs.order || "");
          if (/\b(date|create_date)\b/.test(order)) { const dir = /desc/i.test(order) ? -1 : 1; const k = /create_date/.test(order) ? "create_date" : "date"; rows = [...rows].sort((a, b) => (String(a[k]) < String(b[k]) ? -1 : String(a[k]) > String(b[k]) ? 1 : 0) * dir); }
          if (Number.isFinite(Number(kwargs.limit))) rows = rows.slice(0, Number(kwargs.limit));
          out = pick(rows, args[1] || kwargs.fields);
        }
        else if (method === "read") out = pick(all.filter((r) => (args[0] || []).map(Number).includes(Number(r.id))), wanted);
        else if (method === "search") out = applyDomain(all, args[0]).map((r) => r.id);
        else if (method === "search_count") out = applyDomain(all, args[0]).length;
        else if (method === "check_object_reference") out = ["mail.message.subtype", args[1] === "mt_comment" ? MT_COMMENT : MT_NOTE];
        else if (method === "message_post") { mutations.push({ model, method, taskId: (args[0] || [])[0], kwargs }); out = 9500; }
        else if (method === "create") {
          mutations.push({ model, method, vals: args[0] });
          out = 990000 + mutations.length;
          // MATERIALISE ir.attachment creates. Previously this returned an id for a row that did not
          // exist, so anything reading the attachment back got a 404 — which reads in a results table as
          // a clean refusal and would let a delete-gate assertion "pass" without the gate ever running.
          // Exactly the failure mode the charter names: a mock that omits what the code reads.
          if (model === "ir.attachment") {
            const v = args[0] || {};
            attachments.push({
              id: out, name: String(v.name ?? ""), mimetype: v.mimetype || "application/pdf",
              res_model: v.res_model || "project.task", res_id: Number(v.res_id) || 0,
              file_size: String(v.datas || "").length, create_date: "2026-07-20 09:00:00",
              datas: v.datas || "", description: v.description ?? "",
            });
          }
        }
        else if (method === "write") {
          mutations.push({ model, method, ids: args[0], vals: args[1] });
          // MATERIALISED — a downstream read must SEE the change, or an "archived" assertion proves nothing.
          if (model === "ir.attachment") for (const id of (args[0] || [])) { const r = attachments.find((a) => Number(a.id) === Number(id)); if (r) Object.assign(r, args[1]); }
          out = true;
        }
        else if (method === "unlink") {
          mutations.push({ model, method, ids: args[0] });
          if (model === "ir.attachment") for (const id of (args[0] || [])) { const i = attachments.findIndex((a) => Number(a.id) === Number(id)); if (i >= 0) attachments.splice(i, 1); }
          out = true;
        }
        else out = [];
      } else out = true;
    } catch (e) {
      if (String(e && e.message) === "simulated RPC failure") rpcError = e.message; else out = true;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(rpcError
      ? { jsonrpc: "2.0", id: 1, error: { message: rpcError, data: { message: rpcError } } }
      : { jsonrpc: "2.0", id: 1, result: out }));
  });
});
mock.on("clientError", (e, s) => { try { s.destroy(); } catch {} });
await new Promise((r) => mock.listen(MOCK_PORT, "127.0.0.1", r));
const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/144.21.58.183`);
{ const u = new URL(ODOO_URL); if (u.hostname !== "127.0.0.1") { console.error("ABORT: not loopback"); process.exit(1); }
  console.log(`[safety] Odoo target = ${u.hostname}:${u.port} (loopback mock). Live host never contacted.  node ${process.version}`); }

const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const AUDIT_PATH = path.join(DATA_DIR, "audit-log.json");
const APPROVALS_PATH = path.join(DATA_DIR, "task-approvals.json");
const acct = (id, email, roleKey, clientId, portalCategories) => ({
  id, name: email, email, role: roleKey, roleKey, allowedPages: null, clientId, portalCategories,
  status: "active", inviteToken: null, passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "r1",
});
const PRISTINE = JSON.parse(JSON.stringify(attachments));
function seed({ approvals } = {}) {
  for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
  attachments.length = 0; for (const a of PRISTINE) attachments.push(JSON.parse(JSON.stringify(a)));
  fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([
    acct(1, "kozman@faroukkozman.net", "admin", null, null),
    acct(2, "mia@kozman.test", "manager", null, null),        // assignEmployees + owns P_ACME
    acct(3, "emp@kozman.test", "employee", null, null),       // ZERO capabilities, ASSIGNEE of 1001/1003/1004
    acct(4, "client@acme.test", "client", ACME, ["collection"]),
  ], null, 1));
  fs.writeFileSync(path.join(DATA_DIR, "role-migrations.json"), JSON.stringify([]));
  fs.writeFileSync(path.join(DATA_DIR, "service-templates.json"), JSON.stringify([
    { name: "VAT Return", builtin: true, archived: false,
      stages: { "Data Collection": [{ name: "Collect Sales e-invoices", requires: "document" }],
                "Internal Review": [{ name: "Internal Review workpapers", requires: "document" }] },
      stagePhases: { "Data Collection": "collection", "Internal Review": "internal" } },
  ], null, 2));
  if (approvals) fs.writeFileSync(APPROVALS_PATH, JSON.stringify(approvals, null, 2));
}
const env = () => ({ ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
  ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "mock", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "harness-dummy-secret", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` });
let srv = null, jars = {};
async function boot() {
  if (srv) { srv.kill(); await new Promise((r) => setTimeout(r, 400)); }
  jars = {}; // every boot resets signinLimiter, so cookies must be re-acquired
  srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env: env(), stdio: ["ignore", "pipe", "pipe"] });
  let log = ""; srv.stdout.on("data", (d) => (log += d)); srv.stderr.on("data", (d) => (log += d));
  for (let i = 0; i < 80; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); if (r.status === 401 || r.ok) return true; } catch {} await new Promise((r) => setTimeout(r, 250)); }
  console.error("SERVER DID NOT BOOT:\n" + log.split("\n").slice(-25).join("\n")); process.exit(2);
}
async function as(email, method, url, body, extraHeaders = {}) {
  if (!jars[email]) {
    const r = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: PW }) });
    jars[email] = (r.headers.get("set-cookie") || "").split(";")[0];
    if (!jars[email]) { console.error(`SIGN-IN FAILED for ${email} (status ${r.status}) — a rate-limited 401 would render every later denial vacuous. Aborting.`); process.exit(3); }
  }
  const r = await fetch(`${BASE}${url}`, { method, headers: { "Content-Type": "application/json", Cookie: jars[email], ...extraHeaders }, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = {}, text = "";
  if ((r.headers.get("content-type") || "").includes("json")) { try { j = await r.json(); } catch {} } else { try { text = await r.text(); } catch {} }
  return { status: r.status, json: j, text };
}
const results = [];
const check = (name, want, got) => results.push({ name, want: String(want), got: String(got), ok: String(want) === String(got) });
const unlinks = () => mutations.filter((m) => m.model === "ir.attachment" && m.method === "unlink").length;
const archiveWrites = () => mutations.filter((m) => m.model === "ir.attachment" && m.method === "write");
const ledger = () => (fs.existsSync(AUDIT_PATH) ? JSON.parse(fs.readFileSync(AUDIT_PATH, "utf8")) : []);
const approvalsOnDisk = () => (fs.existsSync(APPROVALS_PATH) ? JSON.parse(fs.readFileSync(APPROVALS_PATH, "utf8")) : []);
// Built from code points rather than written as regex literals ON PURPOSE: U+2028 and U+2029 are line
// terminators in JavaScript SOURCE, so putting them in a regex literal breaks the very file that tests
// for them. (Learned the hard way while writing this block.)
const LINE_BREAKS = [10, 13, 133, 8232, 8233].map((c) => String.fromCharCode(c));
// AUD-R6-N-3. This was the ELEVEN-member list [8234..8238, 8294..8299] — U+202A..U+202E and
// U+2066..U+206B — and it was wrong in both directions at once: it OMITTED exactly the three members
// that had regressed (U+061C ARABIC LETTER MARK, U+200E LRM, U+200F RLM) and INCLUDED U+206A and
// U+206B, which are not Bidi_Control at all. Six rows here call containsAny(x, BIDI_CONTROLS) and could
// not fail on the three that mattered. The previous round closed its finding by adding three literal
// rows BESIDE this constant rather than repairing it, so the next author who reused the obviously-named
// thing inherited the identical blind spot.
//
// A test constant that names a Unicode property is DERIVED FROM THE PROPERTY, never transcribed. There
// is no \p{Bidi_Control} escape in ECMAScript, so it is stated as the twelve code points UAX #9 assigns
// AND asserted to have exactly twelve members at load — a typo then fails loudly instead of quietly
// shrinking the set every assertion below ranges over.
const BIDI_CONTROLS = [0x061c, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069].map((c) => String.fromCharCode(c));
if (BIDI_CONTROLS.length !== 12) { console.error(`ABORT: Bidi_Control has 12 members; this list has ${BIDI_CONTROLS.length}`); process.exit(4); }
const RLO = String.fromCharCode(8238); // U+202E RIGHT-TO-LEFT OVERRIDE
const containsAny = (s, chars) => chars.some((c) => String(s ?? "").includes(c));
const hasLoneSurrogate = (s) => Array.from(String(s ?? "")).some((c) => { const n = c.codePointAt(0); return n >= 0xD800 && n <= 0xDFFF; });
const attExists = (id) => attachments.some((a) => Number(a.id) === Number(id));
const del = (who, id, body, hdrs) => as(who, "DELETE", `/integrations/odoo/attachments/${id}`, body, hdrs);

// ── INVARIANT 1 — CAPABILITY, NOT ASSIGNMENT ─────────────────────────────────────────────────────────
seed(); await boot();
{
  // PRECONDITION (a probe must assert its own preconditions, not only its outcome).
  check("pre: the firm's file exists and is on task 1001", true, attExists(A_FIRM));
  mutations.length = 0;
  const r = await del("emp@kozman.test", A_FIRM);
  check("INV1: zero-capability ASSIGNEE cannot delete evidence", 403, r.status);
  check("  ...and NOTHING was unlinked", 0, unlinks());
  check("  ...nor archived", 0, archiveWrites().length);
  check("  ...and the file is still there", true, attExists(A_FIRM));
  // NON-VACUITY CONTROL: the same account, on a task it is NOT assigned to, is refused for a DIFFERENT,
  // named reason — so the refusal above is the new capability gate, not the pre-existing assignee check.
  const stranger = await del("emp@kozman.test", A_PENDING); // task 1002, emp not assigned
  check("  control: the same account on an unassigned task is also refused", 403, stranger.status);
}
{
  // G-1 — the authorised principal still succeeds. RESEEDED first: on the parent the denial above does
  // not hold, so the file is already gone and this would 404 — a probe passing (or failing) for a reason
  // that has nothing to do with its claim. Assert the precondition, then the outcome.
  seed(); await boot();
  check("pre: the firm's file is present and untouched", true, attExists(A_FIRM));
  mutations.length = 0;
  const ok = await del("mia@kozman.test", A_FIRM);
  check("INV1/G-1: a capability holder with project authority CAN delete", 200, ok.status);
  check("  ...and it took effect (removed from the task's listing)", false,
    ((await as("mia@kozman.test", "GET", "/integrations/odoo/tasks/1001/evidence")).json.attachments || []).some((a) => Number(a.id) === A_FIRM));
  // ...but capability WITHOUT project authority is refused (task 1004 is on a project mia does not own).
  mutations.length = 0;
  const noAuth = await del("mia@kozman.test", A_OTHER);
  check("INV1: capability WITHOUT project authority is refused", 403, noAuth.status);
  check("  ...and nothing was written", 0, unlinks() + archiveWrites().length);
  check("  ...and that file survives", true, attExists(A_OTHER));
}

// ── INVARIANT 2 — STATE: completed/approved, and while an approval is pending ────────────────────────
{
  seed(); await boot();
  mutations.length = 0;
  const done = await del("mia@kozman.test", A_DONE); // task 1003 is state 1_done
  check("INV2: refused on a COMPLETED task, even for the authorised principal", 409, done.status);
  check("  ...and nothing was unlinked or archived", 0, unlinks() + archiveWrites().length);
  check("  ...and the file survives", true, attExists(A_DONE));
}
{
  seed({ approvals: [{ taskId: 1002, taskName: "Internal Review workpapers", projectName: "Acme — VAT Return",
    submittedBy: "someone", submittedAt: "2026-07-01T00:00:00.000Z", source: "staff", evidenceAtSubmit: { msg: 0, att: 1 } }] });
  await boot();
  mutations.length = 0;
  const pending = await del("mia@kozman.test", A_PENDING);
  check("INV2: refused while an approval is PENDING", 409, pending.status);
  check("  ...and nothing was unlinked or archived", 0, unlinks() + archiveWrites().length);
  // G-1: with no pending approval on the OTHER task, the same principal still succeeds — so the refusal
  // above is the pending-approval rule and not a blanket denial.
  const other = await del("mia@kozman.test", A_OWN);
  check("  control: the same principal succeeds where no approval is pending", 200, other.status);
}

// ── INVARIANT 3 — THE LEDGER NAMES THE ACTING ACCOUNT ────────────────────────────────────────────────
{
  seed(); await boot();
  await del("mia@kozman.test", A_FIRM);
  const row = ledger().find((e) => /removed document|archived document/i.test(String(e.message || "")));
  check("INV3: a ledger row was written", true, Boolean(row));
  check("INV3: the actor is the acting account, not \"System\"", "mia@kozman.test", row?.actor);
  // ...and the body/header cannot override it.
  await del("mia@kozman.test", A_OWN, { actorName: "Someone Else" }, { "x-actor-name": "Header Person" });
  const spoofed = ledger().filter((e) => /removed document|archived document/i.test(String(e.message || ""))).pop();
  check("INV3: a body actorName cannot override the session", "mia@kozman.test", spoofed?.actor);
  check("INV3: nor can an x-actor-name header", true, spoofed?.actor !== "Header Person");
}

// ── INVARIANT 4 — ARCHIVE, NOT UNLINK ───────────────────────────────────────────────────────────────
{
  seed(); await boot();
  mutations.length = 0;
  const r = await del("mia@kozman.test", A_FIRM);
  check("INV4: the delete succeeds", 200, r.status);
  check("INV4: NOTHING was unlinked — the record survives", 0, unlinks());
  check("  ...it was archived by a write instead", true, archiveWrites().length >= 1);
  check("  ...and the row still exists in Odoo", true, attExists(A_FIRM));
  const rec = attachments.find((a) => Number(a.id) === A_FIRM);
  check("  ...with its bytes intact (recoverable)", "WORKPAPER", Buffer.from(String(rec?.datas || ""), "base64").toString());
  check("  ...and a marker recording where it came from", true, /KZARCH/.test(String(rec?.description || "")));
  check("  ...naming the original task", true, String(rec?.description || "").includes("1001"));
  // It must stop being served.
  const listed = (await as("mia@kozman.test", "GET", "/integrations/odoo/tasks/1001/evidence")).json.attachments || [];
  check("INV4: the archived file is no longer listed on the task", false, listed.some((a) => Number(a.id) === A_FIRM));
  check("  ...while the task's other document still is", true, listed.some((a) => Number(a.id) === A_OWN));
  // ...and the client cannot reach it by bare id.
  check("INV4: a client cannot download an archived file by id", 403, (await as("client@acme.test", "GET", `/integrations/odoo/attachments/${A_FIRM}/download`)).status);
}

// ── G-2 — every predicate input forced to failure lands on DENY ──────────────────────────────────────
{
  seed(); await boot();
  for (const [label, flag] of [["project/capability read", "cap"], ["task-state read", "state"], ["attachment read", "att"]]) {
    seed(); await boot();
    mutations.length = 0;
    if (flag === "cap") breakCapabilityRead = true;
    if (flag === "state") breakStateRead = true;
    if (flag === "att") breakAttachmentRead = true;
    const r = await del("mia@kozman.test", A_FIRM);
    breakCapabilityRead = breakStateRead = breakAttachmentRead = false;
    check(`G-2: ${label} fails => DENIED`, true, r.status !== 200);
    check(`  ...and nothing was unlinked or archived (${label})`, 0, unlinks() + archiveWrites().length);
  }
}

// ── AUD-R4-F-8 — the state gate's NON-THROWING failure modes ─────────────────────────────────────────
// A thrown read was the only mode the harness could produce, so it was the only one that denied. The row
// being absent, the `state` field being absent, and `state: false` each collapsed to "" and ARCHIVED THE
// DOCUMENT with a 200 — while the comment above the gate asserted all four denied. Driven independently
// (canonical §1.7) and asserted on the recorded mutation set, because a 409 is not proof of no write.
{
  for (const [label, mode] of [["task row absent", "empty"], ["state field absent", "nofield"], ["state is false", "false"]]) {
    seed(); await boot();
    mutations.length = 0;
    stateReadMode = mode;
    const r = await del("mia@kozman.test", A_FIRM);
    stateReadMode = null;
    check(`F-8: ${label} => DENIED`, true, r.status !== 200);
    check(`  ...and NOTHING was archived or unlinked (${label})`, 0, unlinks() + archiveWrites().length);
    check(`  ...and the refusal names the real reason (${label})`, true, /couldn't confirm this task's status/i.test(String(r.json?.error || "")));
  }
  // BOTH DIRECTIONS (canonical §1.6). Inverting a gate to an allow-list is exactly how a lockout gets
  // shipped, so every open state Odoo actually uses must still permit deletion.
  for (const st of ["01_in_progress", "02_changes_requested", "03_approved", "04_waiting_normal"]) {
    seed(); await boot();
    mutations.length = 0;
    const t = tasks.find((x) => x.id === 1001);
    const prev = t.state; t.state = st;
    const r = await del("mia@kozman.test", A_FIRM);
    t.state = prev;
    check(`F-8: over-refusal — an open task in ${st} can still have evidence removed`, 200, r.status);
    check(`  ...and the archive was actually recorded (${st})`, 1, archiveWrites().length);
  }
}

// ── CLIENT ARM REGRESSION — it was already correct and must stay that way ────────────────────────────
{
  seed(); await boot();
  mutations.length = 0;
  check("CLIENT: cannot delete the firm's file", 403, (await del("client@acme.test", A_FIRM)).status);
  check("CLIENT: cannot delete a file on an INTERNAL-phase task", 403, (await del("client@acme.test", A_PENDING)).status);
  check("  ...and neither touched Odoo", 0, unlinks() + archiveWrites().length);
  check("CLIENT: CAN delete their own marked upload on an open task", 200, (await del("client@acme.test", A_OWN)).status);
  check("CLIENT: refused on a CONFIRMED task", 409, (await del("client@acme.test", A_DONE)).status);
}

// ── R-3 SMALL ITEMS ─────────────────────────────────────────────────────────────────────────────────
{
  seed(); await boot();
  // R-3a, CORRECTED after the delta audit (AUD-R1-B-1). The assertion that stood here asserted the
  // DEFECT: it required the text to read "message or upload a document". taskMessageCount() counts only
  // messages tagged 📝, which the chat box does not add — so that string sends an approver to a surface
  // that cannot succeed, and the audit measured exactly that (post a plain message → 201, re-approve →
  // identical 409). The claim it tested, "requirement-specific", was false a second way too:
  // taskRequirement() returned a constant, so all three task badges produced byte-identical errors.
  // The apparatus is gone. What is asserted now is STRICTER than what it replaces: the remedy the message
  // names must be one that actually flips the gate.
  const noEvidence = await as("mia@kozman.test", "POST", "/integrations/odoo/tasks/1005/approve-completion", {});
  check("R-3a: precondition — it reached the evidence branch, not an authority gate", 409, noEvidence.status);
  check("R-3a: approving with no evidence explains WHY", true, /no recorded work update or document/i.test(String(noEvidence.json.error || "")));
  check("R-3a: ...AND names a remedy that flips the gate (a work update)", true, /work update/i.test(String(noEvidence.json.error || "")));
  check("R-3a: ...AND warns a plain chat message is not one", true, /chat message does not count/i.test(String(noEvidence.json.error || "")));
  check("R-3a: ...and never sends the reader to the chat box", false, /add a message\b/i.test(String(noEvidence.json.error || "")));

  // R-3b — the reopen reason is capped and neutralised before it lands in a permanent chatter note.
  mutations.length = 0;
  // AUD-R6-N-3, the half that repairing the constant does not fix: an assertion "none of set S appears"
  // ranges over S only if the INPUT carried S. This drove ONE member (U+202E), so the six
  // containsAny(x, BIDI_CONTROLS) rows below could not have failed on the other eleven whatever the
  // constant said. All twelve are injected now, each between unique ASCII markers so whitespace collapse
  // around one cannot alter another's fate.
  const ALL_BIDI = BIDI_CONTROLS.map((c, i) => `b${i}${c}b${i}`).join("");
  const longReason = "<script>x</script>" + ALL_BIDI + "A".repeat(900);
  await as("mia@kozman.test", "POST", "/integrations/odoo/tasks/1003/reopen", { reason: longReason });
  const note = mutations.filter((m) => m.method === "message_post").pop();
  const body = String(note?.kwargs?.body || "");
  // CORRECTED after AUD-R4-B-2. This asserted that the chatter body carried no angle brackets — i.e. it
  // asserted the HTML-escaping that was found to CORRUPT a client's own words in their own portal
  // ("R&D" shown as "R&amp;D", "&amp;" double-escaped in one pass, ZWJ emoji split). Escaping belongs at
  // the point of rendering, in the encoding of the surface doing it; our read path strips tags and React
  // escapes on output. What the sink owes is STRUCTURE, not encoding: no character that makes a record
  // render as something other than what it says, and a bound.
  check("R-3b: the reason is not HTML-escaped at storage (it is a rendering concern)", false, /&lt;|&amp;/.test(body));
  check("R-3b: ...but reordering controls are stripped", false, containsAny(body, BIDI_CONTROLS));
  check("R-3b: ...and the reason is capped, not unbounded", true, body.length < 700);
}
{
  // R-3c — reopen destroys `source` and `evidenceAtSubmit`, both authority inputs. The audit line must
  // record what it erased, because nothing else stores them.
  seed({ approvals: [{ taskId: 1003, taskName: "Signed engagement letter", projectName: "Acme — VAT Return",
    submittedBy: "client@acme.test", submittedAt: "2026-07-01T00:00:00.000Z", source: "client",
    evidenceAtSubmit: { msg: 0, att: 1 } }] });
  await boot();
  await as("mia@kozman.test", "POST", "/integrations/odoo/tasks/1003/reopen", {});
  const row = ledger().filter((e) => /reopened/i.test(String(e.message || ""))).pop();
  check("R-3c: the reopen audit line records the cleared approval's SOURCE", true, /source client/i.test(String(row?.message || "")));
  check("R-3c: ...and its evidence baseline", true, /msg 0\/att 1/.test(String(row?.message || "")));
  check("R-3c: ...and who submitted it", true, /client@acme\.test/.test(String(row?.message || "")));
  // AUD-R1-B-3b — `submittedBy` is stored from the submitter's OWN request body. Rendered unmarked beside
  // a session-derived actor column, it let a staff account put a sentence into the permanent record, in
  // prose identical to a true one, naming a chosen colleague as the submitter.
  check("B-3b: the self-declared submitter is MARKED as self-declared", true, /self-declared/i.test(String(row?.message || "")));
  check("B-3b: ...and is carried structurally with attested:false", false, row?.facts?.clearedApproval?.submittedBy?.attested);
}
{
  // AUD-R1-B-3a — THE SUPPRESSION. A long `reason` used to evict the record of what the reopen destroyed:
  // sanitizeFreeNote allowed it 500 characters inside a message appendAudit truncates at 300, and the
  // clearedNote was concatenated LAST. The ledger line came out byte-shaped exactly like "there was no
  // approval to clear" while the approval HAD been cleared and the sign-off reversed — 200, no warning.
  seed({ approvals: [{ taskId: 1003, taskName: "Signed engagement letter", projectName: "Acme — VAT Return",
    submittedBy: "client@acme.test", submittedAt: "2026-07-01T00:00:00.000Z", source: "client",
    evidenceAtSubmit: { msg: 0, att: 1 } }] });
  await boot();
  const long = await as("mia@kozman.test", "POST", "/integrations/odoo/tasks/1003/reopen", { reason: "Z".repeat(700) });
  check("B-3a: precondition — the reopen succeeded", 200, long.status);
  check("B-3a: precondition — the approval row really WAS cleared", 0, approvalsOnDisk().filter((a) => Number(a.taskId) === 1003).length);
  const e = ledger().filter((x) => /reopened/i.test(String(x.message || ""))).pop();
  check("B-3a: a 700-char reason cannot evict the SOURCE from the record", true, /source client/i.test(String(e?.message || "")));
  check("B-3a: ...nor the evidence baseline", true, /msg 0\/att 1/.test(String(e?.message || "")));
  check("B-3a: ...and the structured facts survive independently of the message budget", "client", String(e?.facts?.clearedApproval?.source || ""));
  // Measured in CODE POINTS — the unit the bound is applied in. Slicing by UTF-16 unit is the AUD-R1-F-9
  // defect, and a task name carrying an emoji makes .length 301 for a 300-code-point string, so asserting
  // on .length would assert that defect back into the suite.
  check("B-3a: the ledger message is still bounded", true, Array.from(String(e?.message || "")).length <= 300);
  check("B-3a: ...with no unpaired surrogate (AUD-R1-F-9)", false, hasLoneSurrogate(e?.message));
  check("B-3a: ...and is a single line BY CONSTRUCTION", false, containsAny(e?.message, LINE_BREAKS));
}
{
  // AUD-R1-B-2 — THE SINK. An attachment fileName reached BOTH permanent records raw: a newline inside a
  // ledger message, and a U+202E bidi override that can make the recorded line render as something other
  // than what it says. Neutralisation now happens inside appendAudit() and postKwargs(), so no route can
  // omit it. Asserted on the recorded mutation and the on-disk ledger, never on a status code.
  seed(); await boot();
  mutations.length = 0;
  // All twelve Bidi_Control members, marker-wrapped — see the AUD-R6-N-3 note above. One member is not
  // a probe over a property.
  const nasty = "quarterly\nreport <img src=x onerror=alert(1)> " + BIDI_CONTROLS.map((c, i) => `b${i}${c}b${i}`).join("") + ".pdf" + "Z".repeat(700);
  const up = await as("client@acme.test", "POST", "/integrations/odoo/tasks/1001/attachment", { fileName: nasty, data: "eA==" });
  check("B-2: precondition — the upload was accepted", 201, up.status);
  const newId = up.json?.attachmentId;
  check("B-2: precondition — it returned an attachment id to delete", true, Number(newId) > 0);
  const upNote = String(mutations.filter((m) => m.method === "message_post").pop()?.kwargs?.body || "");
  // CORRECTED after AUD-R4-B-2: markup is deliberately NOT escaped at storage any more (see R-3b above).
  // The property the sink owes is that the record cannot be made to render as something it is not.
  check("B-2: the upload chatter note carries no reordering control", false, containsAny(upNote, BIDI_CONTROLS));
  check("B-2: ...and is not HTML-escaped at storage", false, /&lt;|&amp;/.test(upNote));
  check("B-2: ...and no bidi override", false, containsAny(upNote, BIDI_CONTROLS));
  mutations.length = 0;
  const delR = await as("client@acme.test", "DELETE", `/integrations/odoo/attachments/${newId}`);
  check("B-2: precondition — the delete was accepted, so a ledger line was written", 200, delR.status);
  const led = ledger().pop();
  check("B-2: no raw line break inside a ledger message", false, containsAny(led?.message, LINE_BREAKS));
  check("B-2: no bidi override in the permanent record of a destructive act", false, containsAny(led?.message, BIDI_CONTROLS));
  check("B-2: the ledger message is bounded at the sink", true, Array.from(String(led?.message || "")).length <= 300);
  check("B-2: the delete chatter note is structurally neutralised too", false, containsAny(String(mutations.filter((m) => m.method === "message_post").pop()?.kwargs?.body || ""), BIDI_CONTROLS));
  // AUD-R4-B-2, the OVER-REFUSAL half and the reason the escaping was removed: a client's own words must
  // come back to them intact. Asserted on the wire payload the portal renders, not on a status code.
  mutations.length = 0;
  const human = await as("client@acme.test", "POST", "/integrations/odoo/tasks/1001/message", { body: "Q1 R&D costs, VAT < 5% is wrong & the total > 10k" });
  check("B-2: precondition — the client message posted", true, human.status === 200 || human.status === 201);
  const humanBody = String(mutations.filter((m) => m.method === "message_post").pop()?.kwargs?.body || "");
  check("B-2: the client's ampersand survives verbatim", true, /R&D/.test(humanBody));
  check("B-2: ...and their angle brackets", true, /< 5%/.test(humanBody) && /> 10k/.test(humanBody));
  check("B-2: ...and nothing was entity-escaped into their words", false, /&amp;|&lt;|&gt;/.test(humanBody));
  // BOTH DIRECTIONS (canonical §1.6): neutralising must not mangle an ordinary filename.
  mutations.length = 0;
  const ok = await as("client@acme.test", "POST", "/integrations/odoo/tasks/1001/attachment", { fileName: "Q3 accounts (final) & notes.pdf", data: "eA==" });
  check("B-2: over-refusal — an ordinary filename still uploads", 201, ok.status);
  check("B-2: ...and survives legibly in the note", true, /Q3 accounts \(final\)/.test(String(mutations.filter((m) => m.method === "message_post").pop()?.kwargs?.body || "")));
}
{
  // R-3d — the server side of the picker fix: stage rows now carry the projects they belong to, so the
  // browser can scope the options instead of offering a union it will be refused on.
  seed(); await boot();
  const stages = (await as("mia@kozman.test", "GET", "/integrations/odoo/data")).json.taskStages || [];
  check("R-3d: staff stage rows carry projectIds", true, stages.length > 0 && stages.every((st) => Array.isArray(st.projectIds)));
  const acmeNames = stages.filter((st) => (st.projectIds || []).includes(P_ACME)).map((st) => st.name).sort().join(",");
  check("R-3d: the task's project has only its own stages", "Data Collection,Internal Review", acmeNames);
  check("R-3d: ...and the other project's exclusive stage is not among them", false, acmeNames.includes("Bookkeeping Only"));
  // The same NAME on both projects resolves to DIFFERENT ids — the phase model's central claim.
  const dc = stages.filter((st) => st.name === "Data Collection").map((st) => st.id).sort((a, b) => a - b);
  check("R-3d: the same stage name has a different id per project", true, dc.length === 2 && dc[0] !== dc[1]);
}

// AUD-R4-B-1 (the second door: PATCH/DELETE /integrations/odoo/activities/:msgId writing mail.message.body)
// is deleted in round 7 (Q8): those two routes were the only mail.message.write callers and are retired
// with the old CRM. The crm.lead chatter fixture (7201) above is left inert.
{
  // AUD-R5-B-5 — the destruction emits its own record. Two of the six clearing routes discarded the facts
  // the helper returned, so approve-completion and reject-completion wrote a ledger line naming neither
  // the `source` that decides the separation-of-duties relaxation nor the `evidenceAtSubmit` that decides
  // whether evidence was withdrawn. clearTaskApproval now appends the entry itself, so clearing without
  // recording is not expressible. Asserted on the ON-DISK ledger, never on a status code.
  for (const [label, route, extra] of [
    ["approve-completion", "approve-completion", {}],
    ["reject-completion", "reject-completion", { reason: "not enough detail" }],
  ]) {
    seed({ approvals: [{ taskId: 1003, taskName: "Signed engagement letter", projectName: "Acme — VAT Return",
      submittedBy: "client@acme.test", submittedAt: "2026-07-01T00:00:00.000Z", source: "client",
      evidenceAtSubmit: { msg: 0, att: 1 } }] });
    await boot();
    const r = await as("mia@kozman.test", "POST", `/integrations/odoo/tasks/1003/${route}`, extra);
    check(`B-5: precondition — ${label} succeeded`, true, r.status === 200);
    check(`B-5: precondition — the approval row really was cleared (${label})`, 0, approvalsOnDisk().filter((a) => Number(a.taskId) === 1003).length);
    const e = ledger().filter((x) => /approved completion|sent .* back/i.test(String(x.message || ""))).pop();
    check(`B-5: ${label} records the SOURCE it destroyed`, "client", String(e?.facts?.clearedApproval?.source || ""));
    check(`B-5: ...and the evidence baseline it destroyed (${label})`, 1, Number(e?.facts?.clearedApproval?.evidenceAtSubmit?.att ?? -1));
    check(`B-5: ...and marks the submitter self-declared (${label})`, false, e?.facts?.clearedApproval?.submittedBy?.attested);
  }
}

{
  // AUD-R5-B-1 — asserted on the RESPONSE THE CLIENT RECEIVES, not on the write the server issued. That
  // distinction is the finding's second invariant: the previous round verified the write and claimed the
  // render, and the render is exactly where the text was being destroyed.
  seed(); await boot();
  const ev = await as("mia@kozman.test", "GET", "/integrations/odoo/tasks/1001/evidence");
  check("B-1: precondition — the evidence route returned a thread", true, Array.isArray(ev.json?.messages) && ev.json.messages.length > 0);
  const served = String(ev.json?.messages?.[0]?.body || "");
  check("B-1: the client's '< 5%' survives to the response", true, served.includes("< 5%"));
  check("B-1: ...and the text after their '>' is not deleted", true, served.includes("> 10k"));

  // AUD-R5-B-2 — the three Bidi_Control members and the C1 control the hand-written ranges missed.
  mutations.length = 0;
  const LRM = String.fromCharCode(0x200E), ALM = String.fromCharCode(0x061C), C1 = String.fromCharCode(0x91);
  const up2 = await as("client@acme.test", "POST", "/integrations/odoo/tasks/1001/attachment",
    { fileName: "q1" + LRM + "report" + ALM + "x" + C1 + "y.pdf", data: "eA==" });
  check("B-2: precondition — the upload was accepted", 201, up2.status);
  const note2 = String(mutations.filter((m) => m.method === "message_post").pop()?.kwargs?.body || "");
  check("B-2: U+200E LEFT-TO-RIGHT MARK is denied", false, note2.includes(LRM));
  check("B-2: U+061C ARABIC LETTER MARK is denied", false, note2.includes(ALM));
  check("B-2: the C1 control U+0091 is denied", false, note2.includes(C1));
  // Both directions: the rescue must still let content through.
  const ZWJ = String.fromCharCode(0x200D);
  mutations.length = 0;
  await as("client@acme.test", "POST", "/integrations/odoo/tasks/1001/attachment",
    { fileName: "team" + ZWJ + "notes.pdf", data: "eA==" });
  check("B-2: over-refusal — ZWJ is rescued as content", true,
    String(mutations.filter((m) => m.method === "message_post").pop()?.kwargs?.body || "").includes(ZWJ));
}


const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.name, 62)} want=${pad(r.want, 18)} got=${r.got}`); }

console.log(`\n${pass}/${results.length} passed  (APP=${APP}, node ${process.version})`);
if (srv) srv.kill(); mock.close();
process.exit(pass === results.length ? 0 : 1);
