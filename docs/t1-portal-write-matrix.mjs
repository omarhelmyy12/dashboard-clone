// T1.6-b — the client WRITE path. The portal was read-only in production (actorTaskWriteDenial refused
// every client); this proves it now accepts a client's submission under EXACTLY the read condition, forces
// authorship from the session, and never auto-closes.
//
// Assertions are on RECORDED MUTATIONS, not status codes: the mock logs every write / create / message_post
// with its kwargs, so "no auto-close" means "no write of state:1_done reached Odoo", not "the response said
// so", and "authorship is forced" means "the author_id Odoo received is the client's, not the body's".
//
// FOUR properties:
//   1. WRITE GATE = READ GATE — a client may write iff callerMayAccessTask is true (own project + collection
//      phase + collection category). Internal task, foreign tenant, wrong/empty category all 403.
//   2. FORCED AUTHORSHIP — a client posting with actorId=<a staff uid> is attributed to the CLIENT partner,
//      never the staff partner that uid resolves to. The impersonation vector is closed.
//   3. NO AUTO-CLOSE — a client "complete" writes NO state:1_done; it records a source:"client" approval and
//      the task stays open ("awaiting confirmation").
//   4. SoD SKIP, PRECISELY — the ASSIGNED staff member CAN confirm a client submission (the client did the
//      work), but the SAME approver on the SAME task is still blocked when the approval was staff-submitted.
//      Identical setup, only `source` differs — so the skip, and nothing broader, is what is proven.
//
// ISOLATED: mock Odoo on loopback, real server on an isolated port/DATA_DIR/SESSION_DIR. Never contacts
// 144.21.58.183. Non-vacuity on the parent a20935b: every client write is 403, so 1–3 fail (403, no mutation)
// and 4's client-confirm fails (no entry to confirm).
//   Run: node docs/t1-portal-write-matrix.mjs
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = process.env.T1_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DATA_DIR = path.join(os.tmpdir(), "kozman-write-data");
const SESSION_DIR = path.join(os.tmpdir(), "kozman-write-sessions");
const MOCK_PORT = 5161, API_PORT = 5160, PW = "TestPass123!";
const BASE = `http://127.0.0.1:${API_PORT}`;

const ACME = 501, BETA = 502;
const P_ACME = 9001, P_BETA = 9002;
const A_COLLECT = 661, A_PREP = 662, B_COLLECT = 671;
const OWNER_UID = 10;                 // owns both projects
const ADMIN_UID = 99;                 // firm-wide approver, seeded as an ASSIGNEE (non-owner) of task 801
const STAFF_PARTNER = 777;            // the partner the spoof-target staff uid resolves to
const MT_COMMENT = 2, MT_NOTE = 1;

const partners = [
  { id: ACME, name: "Acme Audit Co", is_company: true, parent_id: false, commercial_partner_id: [ACME, "Acme Audit Co"] },
  { id: BETA, name: "Beta Trading Co", is_company: true, parent_id: false, commercial_partner_id: [BETA, "Beta Trading Co"] },
];
const projects = [
  { id: P_ACME, name: "Acme — VAT Return", partner_id: [ACME, "Acme Audit Co"], user_id: [OWNER_UID, "Sara Staffer"], task_count: 3, active: true, company_id: false, allow_milestones: true },
  { id: P_BETA, name: "Beta — VAT Return", partner_id: [BETA, "Beta Trading Co"], user_id: [OWNER_UID, "Sara Staffer"], task_count: 1, active: true, company_id: false, allow_milestones: true },
];
const T = (id, proj, name, stageId, stageName, user_ids) => ({
  id, name, project_id: [proj, proj === P_ACME ? "Acme — VAT Return" : "Beta — VAT Return"], partner_id: false,
  user_ids, stage_id: [stageId, stageName], state: "01_in_progress", date_deadline: "2026-07-31",
});
const tasks = [
  // 801 — Acme COLLECTION task, the client-writable one. ADMIN_UID is an assignee but NOT the owner, so the
  // SoD self-approval block would fire on admin without the client-source skip.
  T(801, P_ACME, "📎 Collect Sales e-invoices", A_COLLECT, "Data & Documents Collection", [OWNER_UID, ADMIN_UID]),
  T(805, P_ACME, "📎 Prepare VAT Return", A_PREP, "VAT Preparation", [OWNER_UID]),          // internal → client denied
  T(901, P_BETA, "📎 Collect Beta invoices", B_COLLECT, "Data & Documents Collection", [OWNER_UID]), // foreign tenant
];
const users = [
  { id: OWNER_UID, name: "Sara Staffer", login: "sara@kozman.test", share: false, active: true, partner_id: [111, "Sara Staffer"] },
  { id: ADMIN_UID, name: "Admin", login: "kozman@faroukkozman.net", share: false, active: true, partner_id: [199, "Admin"] },
  { id: 30, name: "Mallory Staff", login: "mallory@kozman.test", share: false, active: true, partner_id: [STAFF_PARTNER, "Mallory Staff"] },
];
// One existing public comment on 801 so the evidence gate (submit-completion) is satisfied.
let mailSeq = 6000;
const mailMessages = [
  { id: ++mailSeq, res_id: 801, model: "project.task", author_id: [ACME, "Acme Audit Co"], date: "2026-07-01 10:00:00", message_type: "comment", subtype_id: [MT_COMMENT, "Discussions"], attachment_ids: [], body: "Existing client note." },
];

// MATERIALIZED creates — the mock must not swallow them, or a downstream read (the evidence gate's
// attachment count) would never see the upload that just happened. This is the "mock materializes create"
// requirement of the write proof.
const createdAttachments = [];
const MODELS = {
  "res.partner": () => partners, "project.project": () => projects, "project.task": () => tasks,
  "res.users": () => users, "mail.message": () => mailMessages, "ir.attachment": () => createdAttachments,
  "project.milestone": () => [], "crm.lead": () => [], "project.task.type": () => [], "account.move": () => [],
  "res.company": () => [], "crm.stage": () => [], "crm.tag": () => [], "hr.department": () => [], "hr.employee": () => [],
};
const FIELDS = {
  "res.partner": ["id", "name", "is_company", "parent_id", "commercial_partner_id", "company_id", "email", "phone", "company_type", "customer_rank", "supplier_rank"],
  "project.project": ["id", "name", "date_start", "date", "task_count", "partner_id", "user_id", "description", "color", "active", "allow_milestones", "company_id", "stage_id"],
  "project.task": ["id", "name", "stage_id", "state", "project_id", "partner_id", "user_ids", "date_deadline", "milestone_id"],
  "res.users": ["id", "name", "login", "share", "active", "partner_id", "company_id", "company_ids", "groups_id"],
  "mail.message": ["id", "author_id", "date", "body", "message_type", "subtype_id", "attachment_ids", "res_id", "model"],
};
const fieldsGet = (m) => Object.fromEntries((FIELDS[m] || ["id"]).map((f) => [f, { type: "char", string: f }]));
const matchOne = (rec, [field, op, want]) => {
  const v = rec[field]; const scalar = Array.isArray(v) ? v[0] : v;
  if (op === "=" || op === "==" || op === "=ilike") return String(scalar).toLowerCase() === String(want).toLowerCase();
  if (op === "!=") return String(scalar) !== String(want);
  if (op === "in") { const w = (Array.isArray(want) ? want : [want]).map(String); return Array.isArray(v) ? v.map(String).some((x) => w.includes(x)) : w.includes(String(scalar)); }
  return true;
};
const applyDomain = (rows, d) => (!Array.isArray(d) || !d.length ? rows : rows.filter((r) => d.every((c) => (Array.isArray(c) ? matchOne(r, c) : true))));
const pick = (rows, fields) => rows.map((r) => { const o = { id: r.id }; for (const f of fields || []) if (f !== "id") o[f] = r[f] ?? false; return o; });

// THE MUTATION LOG — every write / create / message_post, with kwargs, so proofs read the wire, not the JSON.
const mutations = [];
const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    let out = null;
    try {
      const { params } = JSON.parse(body || "{}");
      if (params?.service === "common") out = 2;
      else if (params?.service === "object" && params.method === "execute_kw") {
        const [, , , model, method, args = [], kwargs = {}] = params.args; // method idx 4, args idx 5, kwargs idx 6
        const all = (MODELS[model] || (() => []))();
        if (method === "fields_get") out = fieldsGet(model);
        else if (method === "search_read") out = pick(applyDomain(all, args[0]), args[1] || kwargs.fields);
        else if (method === "read") out = pick(all.filter((r) => (args[0] || []).map(Number).includes(Number(r.id))), kwargs.fields || args[1]);
        else if (method === "search") out = applyDomain(all, args[0]).map((r) => r.id);
        else if (method === "search_count") out = applyDomain(all, args[0]).length;
        else if (method === "check_object_reference") out = ["mail.message.subtype", args[1] === "mt_comment" ? MT_COMMENT : MT_NOTE];
        else if (method === "message_post") { mutations.push({ model, method, taskId: (args[0] || [])[0], kwargs }); out = ++mailSeq; }
        else if (method === "create") { mutations.push({ model, method, vals: args[0] }); const nid = 990000 + mutations.length; if (model === "ir.attachment") createdAttachments.push({ id: nid, ...(args[0] || {}) }); out = nid; }
        else if (method === "write") { mutations.push({ model, method, ids: args[0], vals: args[1] }); out = true; }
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
  status: "active", inviteToken: null, passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "wr",
});
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([
  acct(1, "kozman@faroukkozman.net", "admin", null, null),
  acct(2, "coll@acme.test", "client", ACME, ["collection"]),
  acct(3, "prog@acme.test", "client", ACME, ["progress"]),
  acct(4, "none@acme.test", "client", ACME, []),
  acct(5, "both@beta.test", "client", BETA, null),
], null, 1));
fs.writeFileSync(path.join(DATA_DIR, "role-migrations.json"), JSON.stringify([]));
fs.writeFileSync(path.join(DATA_DIR, "service-templates.json"), JSON.stringify([
  { name: "VAT Return", builtin: true, archived: false, stages: {
    "Data & Documents Collection": [{ name: "Collect Sales e-invoices", requires: "document" }],
    "VAT Preparation": [{ name: "Prepare VAT Return", requires: "document" }] } },
], null, 2));

const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
  ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "kozmandb", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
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
const finalizeWrites = () => mutations.filter((m) => m.model === "project.task" && m.method === "write" && m.vals && String(m.vals.state) === "1_done");
const lastPost = () => [...mutations].reverse().find((m) => m.method === "message_post");
const approvalsFor = async (taskId) => ((await as("kozman@faroukkozman.net", "GET", "/integrations/odoo/task-approvals")).json.approvals || []).find((a) => Number(a.taskId) === taskId);

if (!(await up())) { console.error("SERVER DID NOT BOOT:\n" + boot.split("\n").slice(-25).join("\n")); process.exit(2); }
const msg = (email, taskId, extra) => as(email, "POST", `/integrations/odoo/tasks/${taskId}/message`, { body: "Here are the documents you asked for.", ...extra });
const upload = (email, taskId, extra) => as(email, "POST", `/integrations/odoo/tasks/${taskId}/attachment`, { fileName: "invoice.pdf", data: Buffer.from("bytes").toString("base64"), ...extra });

// ── 1. WRITE GATE = READ GATE ────────────────────────────────────────────────────────────────────────
{
  check("client CAN post to their own COLLECTION task", 201, (await msg("coll@acme.test", 801)).status);
  check("client CAN upload to their own COLLECTION task", 201, (await upload("coll@acme.test", 801)).status);
  check("client DENIED on an INTERNAL task (phase)", 403, (await msg("coll@acme.test", 805)).status);
  check("client DENIED on ANOTHER tenant's task", 403, (await msg("coll@acme.test", 901)).status);
  check("progress-only client DENIED on a collection task (category)", 403, (await msg("prog@acme.test", 801)).status);
  check("[]-grant client DENIED on their own collection task", 403, (await msg("none@acme.test", 801)).status);
  // Non-vacuity anchor: nothing a denied client sent reached Odoo.
  const before = mutations.length;
  await msg("coll@acme.test", 805); await msg("coll@acme.test", 901);
  check("denied client writes reach Odoo not at all", 0, mutations.length - before);
}

// ── 2. FORCED AUTHORSHIP — body actorId is ignored ────────────────────────────────────────────────────
{
  // The client passes a STAFF uid (30 → partner 777) and a staff name. If the server honoured either, the
  // recorded author_id would be 777. It must be the CLIENT company partner (501).
  await msg("coll@acme.test", 801, { actorId: 30, actorName: "Mallory Staff", asClient: false });
  const post = lastPost();
  check("post was attributed to the CLIENT partner", ACME, post?.kwargs?.author_id);
  check("  ...NOT the staff partner the body's actorId resolves to", true, post?.kwargs?.author_id !== STAFF_PARTNER);
}

// ── 3. NO AUTO-CLOSE — client complete records an approval, writes no state ───────────────────────────
{
  // Before any "complete", the task is NOT awaiting — so the true reading below is the flag flipping, not
  // a value that was always set.
  const pre = (await as("coll@acme.test", "GET", "/integrations/odoo/data")).json.tasks || [];
  check("task is NOT awaiting before a complete is pressed", false, pre.find((t) => Number(t.id) === 801)?.awaitingConfirmation === true);
  mutations.length = 0;
  const r = await msg("coll@acme.test", 801, { complete: true, actorId: 30 });
  check("client complete => 201", 201, r.status);
  check("  ...response says awaitingConfirmation, not completed", "true|false", `${r.json.awaitingConfirmation}|${r.json.completed}`);
  check("  ...NO state:1_done reached Odoo", 0, finalizeWrites().length);
  const entry = await approvalsFor(801);
  check("  ...a pending approval was recorded", true, Boolean(entry));
  check("  ...tagged source=client", "client", entry?.source);
  check("  ...submittedBy is the SESSION name, not a body value", "coll@acme.test", entry?.submittedBy);
  // b3 — the flag the portal needs to render "awaiting confirmation" instead of nagging a re-upload.
  const mine = (await as("coll@acme.test", "GET", "/integrations/odoo/data")).json.tasks || [];
  check("  ...and /data marks that task awaitingConfirmation", true, mine.find((t) => Number(t.id) === 801)?.awaitingConfirmation === true);
  // an upload-complete behaves the same
  mutations.length = 0;
  const u = await upload("coll@acme.test", 801, { complete: true });
  check("client upload-complete => awaitingConfirmation", true, u.json.awaitingConfirmation === true);
  check("  ...and still no auto-close", 0, finalizeWrites().length);
}

// ── 4. SoD SKIP, PRECISELY — same approver, same task, only `source` differs ──────────────────────────
{
  // (a) CLIENT-submitted: the assigned admin (uid 99, an assignee, NOT the owner) CAN confirm.
  await msg("coll@acme.test", 801, { complete: true }); // ensure a fresh client-sourced entry
  mutations.length = 0;
  const approve = await as("kozman@faroukkozman.net", "POST", "/integrations/odoo/tasks/801/approve-completion", {});
  check("assigned staff CAN confirm a CLIENT submission", 200, approve.status);
  check("  ...and THAT is what finalizes the task (state:1_done now written)", 1, finalizeWrites().length);
  check("  ...and the approval is cleared", false, Boolean(await approvalsFor(801)));

  // (b) STAFF-submitted, identical approver and task: SoD still blocks the assignee.
  // Rebuild a pending entry, but staff-sourced, via the admin (a non-client → source=staff).
  await as("kozman@faroukkozman.net", "POST", "/integrations/odoo/tasks/801/submit-completion", { submittedBy: "Sara Staffer" });
  const staffEntry = await approvalsFor(801);
  check("staff submission is tagged source=staff", "staff", staffEntry?.source);
  mutations.length = 0;
  const blocked = await as("kozman@faroukkozman.net", "POST", "/integrations/odoo/tasks/801/approve-completion", {});
  check("SAME approver BLOCKED on a STAFF submission (SoD intact)", 403, blocked.status);
  check("  ...and nothing was finalized", 0, finalizeWrites().length);
}

// ── 5. explicit submit-completion uses the same client scope boundary ────────────────────────────────
{
  mutations.length = 0;
  const r = await as("coll@acme.test", "POST", "/integrations/odoo/tasks/801/submit-completion", { submittedBy: "Sara Staffer" });
  check("client CAN use explicit submit-completion on its scoped task", 200, r.status);
  check("  ...the explicit submission is session-attributed as client", "client", r.json.approval?.source);
  check("  ...the explicit submission posts exactly one Odoo message", 1, mutations.filter((m) => m.method === "message_post").length);
  check("  ...the explicit submission still does not auto-close", 0, finalizeWrites().length);

  for (const [email, taskId, label] of [
    ["coll@acme.test", 901, "foreign company"],
    ["prog@acme.test", 801, "wrong category"],
    ["none@acme.test", 801, "disabled portal category"],
  ]) {
    const before = mutations.length;
    const denied = await as(email, "POST", `/integrations/odoo/tasks/${taskId}/submit-completion`, {});
    check(`client submit-completion denied for ${label}`, 403, denied.status);
    check(`  ...${label} denial occurs before Odoo`, 0, mutations.length - before);
  }
}

const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.name, 58)} want=${pad(r.want, 16)} got=${r.got}`); }
console.log(`\n${pass}/${results.length} passed  (APP=${APP})`);
srv.kill(); mock.close();
process.exit(pass === results.length ? 0 : 1);
