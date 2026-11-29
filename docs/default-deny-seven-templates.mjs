// DEFAULT-DENY — EVERY DECLARED WRITE, AS EVERY SCOPED TEMPLATE. One run = one template on one tree.
// Driven by docs/default-deny-seven-templates-run.mjs (7 templates x base + fix, then compared).
// Changes: tree is an argument; roles.json = the LIVE snapshot docs/fixtures/settings-admin-only-live-roles-2026-09-19.json
// (NOT DEFAULT_ROLES); account-sequence.json seeded; companies 1 (Kozman) / 2 (Benchmark); per-request effect
// capture (DATA_DIR file hashes + mock Odoo write calls); each probe tagged with the declared key it targets.
// Boots the real server (D:/r45-dd/server/index.js) against a stateful loopback Odoo. No production host.
// Odoo mock + spawn recipe adapted from docs/uid1724-1728-server-matrix.mjs (same shape, my own fixture).
// Usage: node docs/default-deny-seven-templates.mjs <roleTemplateKey> <API_PORT> <ODOO_PORT> <tree> <label> <outDir>
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(process.argv[5] || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const TREE_LABEL = process.argv[6] || path.basename(APP);
const OUT_DIR = process.argv[7] || os.tmpdir();
const SUBJECT = process.argv[2] || "staff_basic";
const API_PORT = Number(process.argv[3] || 5520);
const ODOO_PORT = Number(process.argv[4] || 5521);
const BASE = `http://127.0.0.1:${API_PORT}`;
const PASSWORD = "R45ProbeSynthetic123!";
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), `r46-${TREE_LABEL}-${SUBJECT}-data-`));
const SESSION_DIR = fs.mkdtempSync(path.join(os.tmpdir(), `r46-${TREE_LABEL}-${SUBJECT}-session-`));
const hash = (pw) => { const salt = crypto.randomBytes(16).toString("hex"); return `${salt}:${crypto.scryptSync(pw, salt, 64).toString("hex")}`; };
const ROLE_KEY = { administrator: "admin", staff_oversight: "manager", operations_manager: "operations", staff_senior: "senior",
  staff_basic: "employee", crm_executive: "operations", brand_partnerships: "operations", business_operations: "operations", client: "client" };
const account = (id, name, companyId, tpl, odooId, extra = {}) => ({
  id, name, email: `r45-${id}@example.test`, role: tpl, position: tpl, roleKey: ROLE_KEY[tpl],
  roleTemplateKey: tpl, companyId, capabilityOverrides: { allow: [], deny: [] }, rosterListed: true,
  allowedPages: null, clientId: null, status: "active", passwordHash: hash(PASSWORD),
  createdAt: new Date().toISOString(), invitedBy: "r45-probe", odooId, ...extra,
});
const accounts = [
  account(1, "Probe Administrator", 1, "administrator", 1),
  account(2, "Probe Basic", 1, "staff_basic", 102),
  account(3, "Probe Senior", 1, "staff_senior", 103),
  account(4, "Probe Oversight", 1, "staff_oversight", 104),
  account(5, "Probe Client", 1, "client", 105, { clientId: 501, portalCategories: null }),
  // The brief named staff_basic and staff_senior. These four templates ALSO lack firmWideAccess, so
  // staffScopeDeny applies to them identically — an allowlist derived from two of seven scoped
  // templates inherits nothing and breaks the other five.
  account(6, "Probe CRM Executive", 1, "crm_executive", 106),
  account(7, "Probe Operations Manager", 1, "operations_manager", 107),
  account(8, "Probe Brand Partnerships", 1, "brand_partnerships", 108),
  account(9, "Probe Business Operations", 1, "business_operations", 109),
];
const SUBJECT_ID = { staff_basic: 2, staff_senior: 3, staff_oversight: 4, client: 5, crm_executive: 6,
  operations_manager: 7, brand_partnerships: 8, business_operations: 9 }[SUBJECT];
if (!SUBJECT_ID) throw new Error(`unknown subject ${SUBJECT}`);
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify(accounts, null, 2));
// LIVE role snapshot, copied byte-for-byte from the tree under test.
fs.copyFileSync(path.join(APP, "docs/fixtures/settings-admin-only-live-roles-2026-09-19.json"), path.join(DATA_DIR, "roles.json"));
fs.writeFileSync(path.join(DATA_DIR, "account-sequence.json"), JSON.stringify({ highWater: 9 }) + String.fromCharCode(10));
fs.writeFileSync(path.join(DATA_DIR, "engagements.json"), JSON.stringify([
  { id: 1, leadId: 500, clientName: "Probe Client Co", clientId: 501, service: "VAT Return", managerId: 103, companyId: 1,
    type: "retainer", cadence: "monthly", termStart: "2026-09", durationMonths: 12, durationConfirmed: true,
    closingOffsetDays: 7, projectId: 900, generatedPeriods: [], status: "active", createdAt: "2026-09-01T00:00:00.000Z", lastRun: null },
], null, 2));
fs.writeFileSync(path.join(DATA_DIR, "crm-workflows.json"), JSON.stringify([
  { leadId: 500, companyId: 1, projectManagerAccountId: 4, clientHandlerAccountId: 4, projectManagerAssignmentVersion: 1, clientHandlerAssignmentVersion: 1 },
], null, 2));
// Personal task + support ticket owned by BOTH candidate subjects, so an ownership route is exercised
// against a row the subject owns (not one it merely cannot see).
fs.writeFileSync(path.join(DATA_DIR, "personal-tasks.json"), JSON.stringify([
  { id: 1, ownerAccountId: 2, title: "Basic seeded todo", status: "open", priority: "medium", dueDate: "2026-12-01", description: "", createdAt: "2026-09-01T00:00:00.000Z" },
  { id: 2, ownerAccountId: 3, title: "Senior seeded todo", status: "open", priority: "medium", dueDate: "2026-12-01", description: "", createdAt: "2026-09-01T00:00:00.000Z" },
  ...[4, 5, 6, 7, 8, 9].map((owner) => ({ id: owner, ownerAccountId: owner, title: `Seeded todo ${owner}`, status: "open",
    priority: "medium", dueDate: "2026-12-01", description: "", createdAt: "2026-09-01T00:00:00.000Z" })),
], null, 2));
fs.writeFileSync(path.join(DATA_DIR, "support-tickets.json"), JSON.stringify([
  { ticketId: "SUP-000001", idempotencyKey: "seed-1", requestFingerprint: "seed", requesterAccountId: 2, recipientAccountId: 3,
    subject: "Seeded from basic", message: "seed", priority: "medium", dueDate: "2026-12-01", status: "open",
    createdAt: "2026-09-01T00:00:00.000Z", updatedAt: "2026-09-01T00:00:00.000Z" },
  { ticketId: "SUP-000002", idempotencyKey: "seed-2", requestFingerprint: "seed", requesterAccountId: 3, recipientAccountId: 2,
    subject: "Seeded from senior", message: "seed", priority: "medium", dueDate: "2026-12-01", status: "open",
    createdAt: "2026-09-01T00:00:00.000Z", updatedAt: "2026-09-01T00:00:00.000Z" },
  ...[4, 6, 7, 8, 9].flatMap((a) => ([
    { ticketId: `SUP-00001${a}`, idempotencyKey: `seed-req-${a}`, requestFingerprint: "seed", requesterAccountId: a, recipientAccountId: 1,
      subject: `Requested by ${a}`, message: "seed", priority: "medium", dueDate: "2026-12-01", status: "open",
      createdAt: "2026-09-01T00:00:00.000Z", updatedAt: "2026-09-01T00:00:00.000Z" },
    { ticketId: `SUP-00002${a}`, idempotencyKey: `seed-rcp-${a}`, requestFingerprint: "seed", requesterAccountId: 1, recipientAccountId: a,
      subject: `Received by ${a}`, message: "seed", priority: "medium", dueDate: "2026-12-01", status: "open",
      createdAt: "2026-09-01T00:00:00.000Z", updatedAt: "2026-09-01T00:00:00.000Z" },
  ])),
], null, 2));
fs.writeFileSync(path.join(DATA_DIR, "notifications.json"), JSON.stringify([
  { id: "n-basic", accountId: 2, kind: "task", title: "For basic", body: "x", read: false, createdAt: "2026-09-01T00:00:00.000Z" },
  { id: "n-senior", accountId: 3, kind: "task", title: "For senior", body: "x", read: false, createdAt: "2026-09-01T00:00:00.000Z" },
  ...[4, 5, 6, 7, 8, 9].map((a) => ({ id: `n-${a}`, accountId: a, kind: "task", title: `For ${a}`, body: "x", read: false, createdAt: "2026-09-01T00:00:00.000Z" })),
], null, 2));
// A service template that maps task 1000's stage to the COLLECTION phase. Without it a client's task writes
// (message, attachment, submit-completion) are refused by their own handler on BOTH trees — the stage phase
// cannot be resolved — and "the client lost nothing" would be true of routes the client never reached.
fs.writeFileSync(path.join(DATA_DIR, "service-templates.json"), JSON.stringify([
  { name: "VAT Return", stages: [{ name: "Data Collection" }], stagePhases: { "Data Collection": "collection" }, builtin: false, archived: false },
], null, 2));

let nextId = 10000;
const state = {
  "res.company": [{ id: 1, name: "Probe Kozman" }, { id: 2, name: "Probe Benchmark" }],
  "res.users": accounts.map((r) => ({ id: r.odooId, name: r.name, login: r.email, active: true, share: false,
    company_id: [r.companyId, "Probe Kozman"], company_ids: [r.companyId], partner_id: [r.odooId + 1000, r.name] })),
  "res.partner": [
    { id: 501, name: "Probe Client Co", display_name: "Probe Client Co", is_company: true, company_id: [1, "Probe Kozman"], customer_rank: 1, active: true },
    { id: 601, name: "Probe Contact", display_name: "Probe Contact", is_company: false, parent_id: [501, "Probe Client Co"], company_id: [1, "Probe Kozman"], email: "c@example.test", active: true },
  ],
  "project.project": [
    { id: 900, name: "Probe Project", partner_id: [501, "Probe Client Co"], user_id: [103, "Probe Senior"], company_id: [1, "Probe Kozman"], active: true },
  ],
  "project.task": [
    { id: 1000, name: "Assigned to basic", project_id: [900, "Probe Project"], user_ids: [102, 103], state: "01_in_progress",
      date_deadline: "2026-10-20", priority: "0", stage_id: [2000, "Data Collection"], company_id: [1, "Probe Kozman"], active: true },
    { id: 1001, name: "Second task", project_id: [900, "Probe Project"], user_ids: [102, 103], state: "01_in_progress",
      date_deadline: "2026-10-21", priority: "0", stage_id: [2000, "Data Collection"], company_id: [1, "Probe Kozman"], active: true },
    { id: 1002, name: "Basic-only task", project_id: [900, "Probe Project"], user_ids: [102], state: "01_in_progress",
      date_deadline: "2026-10-22", priority: "0", stage_id: [2000, "Data Collection"], company_id: [1, "Probe Kozman"], active: true },
  ],
  "project.milestone": [{ id: 1900, name: "Sep 2026 — Monthly Closing", project_id: [900, "Probe Project"], deadline: "2026-09-30", is_reached: false }],
  "crm.lead": [{ id: 500, name: "Probe lead", contact_name: "", partner_id: [501, "Probe Client Co"], partner_name: "Probe Client Co",
    email_from: "", phone: "", expected_revenue: 0, priority: "0", probability: 10, date_deadline: false, recurring_revenue: 0,
    stage_id: [10, "New"], tag_ids: [300], user_id: [104, "Probe Oversight"], description: "", lost_reason_id: false,
    type: "opportunity", company_id: [1, "Probe Kozman"], active: true }],
  "crm.stage": [{ id: 10, name: "New", is_won: false, sequence: 1 }, { id: 11, name: "Won", is_won: true, sequence: 20 }, { id: 12, name: "Lost", is_won: false, sequence: 30 }],
  "crm.tag": [{ id: 300, name: "VAT Return" }],
  "crm.lost.reason": [{ id: 1, name: "Too expensive", active: true }],
  "project.task.type": [{ id: 2000, name: "Data Collection", project_ids: [900] }],
  "mail.message": [{ id: 7000, model: "crm.lead", res_id: 500, body: "<p>probe activity</p>", author_id: [1104, "Probe Oversight"], date: "2026-09-01 00:00:00", message_type: "comment" }],
  "ir.attachment": [{ id: 8000, name: "probe.txt", res_model: "project.task", res_id: 1000, mimetype: "text/plain", datas: Buffer.from("probe").toString("base64"), create_uid: [102, "Probe Basic"] }],
  "account.move": [], "hr.department": [], "hr.employee": [],
};
const calls = [];
let callMark = 0;
const scalar = (v) => Array.isArray(v) ? v[0] : v;
function condition(row, [field, operator, wanted]) {
  const value = row[field]; const one = scalar(value);
  if (operator === "=" || operator === "==") return String(one) === String(wanted);
  if (operator === "!=") return String(one) !== String(wanted);
  if (operator === "in") { const wants = (Array.isArray(wanted) ? wanted : [wanted]).map(String);
    return Array.isArray(value) ? value.some((i) => wants.includes(String(scalar(i)))) : wants.includes(String(one)); }
  if (operator === "not in") { const wants = (Array.isArray(wanted) ? wanted : [wanted]).map(String);
    return Array.isArray(value) ? !value.some((i) => wants.includes(String(scalar(i)))) : !wants.includes(String(one)); }
  if (String(operator).includes("like")) {
    const pattern = String(wanted).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*");
    return new RegExp(`^${pattern}$`, String(operator).includes("i") ? "i" : "").test(String(Array.isArray(value) ? value[1] ?? value[0] : value ?? ""));
  }
  return true;
}
const filtered = (rows, domain) => !Array.isArray(domain) || !domain.length ? rows : rows.filter((row) => domain.every((p) => !Array.isArray(p) || condition(row, p)));
const picked = (rows, fields) => rows.map((row) => {
  if (!Array.isArray(fields) || !fields.length) return { ...row };
  const v = { id: row.id }; for (const f of fields) if (f !== "id") v[f] = row[f] ?? false; return v;
});
const writeMethods = new Set(["create", "write", "unlink", "message_post"]);
// fields_get answers for EVERY field the fixture carries plus the ones the server probes for — a mock
// that cannot answer sends a route down a fail-closed path and the 403 stops meaning what it says.
const FIELDS = ["id", "name", "company_id", "user_id", "user_ids", "project_id", "partner_id", "stage_id",
  "milestone_id", "date_deadline", "priority", "state", "active", "description", "res_model", "res_id",
  "datas", "mimetype", "body", "author_id", "date", "message_type", "parent_id", "email", "phone",
  "recurring_revenue", "expected_revenue", "probability", "tag_ids", "lost_reason_id", "type", "is_reached",
  "display_name", "customer_rank", "is_company", "share", "login", "company_ids", "create_uid", "sequence", "is_won"];
function execute(model, method, args, kwargs) {
  const rows = state[model] || (state[model] = []);
  calls.push({ model, method, write: writeMethods.has(method) });
  if (method === "fields_get") return Object.fromEntries(FIELDS.map((k) => [k, { type: "char", string: k }]));
  if (method === "search_read") return picked(filtered(rows, args?.[0]), kwargs?.fields || args?.[1]);
  if (method === "search") return filtered(rows, args?.[0]).map((r) => r.id);
  if (method === "search_count") return filtered(rows, args?.[0]).length;
  if (method === "read") return picked(rows.filter((r) => (args?.[0] || []).map(Number).includes(Number(r.id))), kwargs?.fields || args?.[1]);
  if (method === "create") {
    const values = { ...(args?.[0] || {}) }; const id = ++nextId;
    const many = (f, src) => { if (values[f] && !Array.isArray(values[f])) values[f] = [Number(values[f]), String(src || values[f])]; };
    many("company_id", state["res.company"].find((r) => Number(r.id) === Number(values.company_id))?.name);
    many("partner_id", state["res.partner"].find((r) => Number(r.id) === Number(values.partner_id))?.name);
    many("user_id", state["res.users"].find((r) => Number(r.id) === Number(values.user_id))?.name);
    many("project_id", state["project.project"].find((r) => Number(r.id) === Number(values.project_id))?.name);
    many("milestone_id", state["project.milestone"].find((r) => Number(r.id) === Number(values.milestone_id))?.name);
    for (const f of ["tag_ids", "user_ids", "project_ids"]) {
      if (!Array.isArray(values[f])) continue;
      values[f] = values[f].flatMap((c) => {
        if (!Array.isArray(c)) return [Number(c)];
        if (c[0] === 6 && Array.isArray(c[2])) return c[2].map(Number);
        if (c[0] === 4) return [Number(c[1])];
        return [];
      }).filter(Number.isFinite);
    }
    rows.push({ id, ...values, active: values.active ?? true }); return id;
  }
  if (method === "write") { const ids = (args?.[0] || []).map(Number); const values = args?.[1] || {};
    for (const row of rows.filter((i) => ids.includes(Number(i.id)))) Object.assign(row, values); return true; }
  if (method === "unlink") { const ids = new Set((args?.[0] || []).map(Number)); state[model] = rows.filter((r) => !ids.has(Number(r.id))); return true; }
  if (method === "message_post") return ++nextId;
  return [];
}
const mock = http.createServer((req, res) => {
  let raw = ""; req.on("data", (c) => { raw += c; }); req.on("end", () => {
    try {
      const payload = JSON.parse(raw || "{}"); const params = payload.params || {}; let result = true;
      if (params.service === "common") result = 1;
      else if (params.service === "object" && params.method === "execute_kw") {
        const [, , , model, method, args = [], kwargs = {}] = params.args || [];
        result = execute(model, method, args, kwargs);
      }
      res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ jsonrpc: "2.0", id: payload.id, result }));
    } catch (e) { res.writeHead(500, { "content-type": "application/json" }); res.end(JSON.stringify({ error: e.message })); }
  });
});

let serverProcess = null; let logs = "";
const cookies = new Map();
async function signin(accountId) {
  const row = accounts.find((a) => a.id === accountId);
  const login = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: row.email, password: PASSWORD }) });
  if (!login.ok) throw new Error(`login ${accountId} failed ${login.status} ${await login.text()}`);
  cookies.set(accountId, (login.headers.get("set-cookie") || "").split(";")[0]);
  // PROVE THE SERVER IS MINE: /me must echo back my own fixture identity, not another lane's.
  const me = await fetch(`${BASE}/integrations/odoo/me`, { headers: { Cookie: cookies.get(accountId) } }).then((r) => r.json());
  const mine = me?.account?.email === row.email;
  if (!mine) throw new Error(`server is not mine: /me returned ${JSON.stringify(me?.account?.email)} for ${row.email}`);
  return me;
}
async function req(accountId, method, route, body) {
  const r = await fetch(`${BASE}${route}`, { method, headers: { "content-type": "application/json", Cookie: cookies.get(accountId) || "" },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text(); let parsed = {}; try { parsed = JSON.parse(text); } catch { parsed = { raw: text.slice(0, 120) }; }
  return { status: r.status, code: parsed.code || null, error: parsed.error || null, body: parsed };
}

const B64TXT = Buffer.from("probe evidence").toString("base64");
// Every non-GET route the router serves, in the order the census printed them.
const PROBES = (ctx) => ([
  ["POST", "/integrations/odoo/client-contacts", { clientId: 501, name: "New Contact", email: "n@example.test" }],
  ["PUT", "/integrations/odoo/client-contacts/601", { name: "Renamed", email: "c@example.test" }],
  ["DELETE", "/integrations/odoo/client-contacts/601", undefined],
  ["PUT", `/integrations/odoo/users/103/companies`, { companyIds: [1] }],
  // Round 7 retired the old CRM screen: its eight probes are deleted; the run driver lists those keys as RETIRED.
  ["POST", "/integrations/odoo/tasks/1000/message", { body: "probe chatter message" }],
  ["POST", "/integrations/odoo/tasks/1000/attachment", { fileName: "evidence.txt", data: B64TXT }],
  ["POST", "/integrations/odoo/named-templates", { name: "Probe template", stages: [{ name: "S1" }] }],
  ["PUT", "/integrations/odoo/named-templates/1", { defaultForManagerId: null }],
  ["DELETE", "/integrations/odoo/named-templates/1", undefined],
  ["POST", "/integrations/odoo/services", { name: "Probe Service", stages: [] }],
  ["PUT", "/integrations/odoo/services/Probe%20Service", { stages: [] }],
  ["PATCH", "/integrations/odoo/services/Probe%20Service/archive", { archived: true }],
  ["DELETE", "/integrations/odoo/services/Probe%20Service", undefined],
  ["PUT", "/integrations/odoo/email-config", { provider: "smtp" }],
  ["POST", "/integrations/odoo/invites", { name: "Invitee", email: "invitee@example.test", role: "Tax Associate", roleTemplateKey: "staff_basic", companyId: 1 }],
  ["POST", "/integrations/odoo/invites/probe-token/complete", { password: "Another123!x" }],
  ["PUT", `/integrations/odoo/accounts/${ctx.otherAccount}`, { name: "Probe Oversight Renamed" }],
  ["POST", `/integrations/odoo/accounts/${ctx.otherAccount}/reset-password-link`, {}],
  ["POST", `/integrations/odoo/accounts/${ctx.otherAccount}/reset-password`, { password: "Another123!x" }],
  ["POST", "/integrations/odoo/password-reset/request", { email: `r45-${ctx.otherAccount}@example.test` }],
  ["POST", "/integrations/odoo/password-reset/complete", { token: "probe", password: "Another123!x", confirmation: "Another123!x" }],
  // Role split: disable/enable (Administrator only). "active" so that, if a subject ever reached the handler, the
  // account is left as it was for the probes after it.
  ["POST", `/integrations/odoo/accounts/${ctx.otherAccount}/status`, { status: "active" }, { ifDeclared: true }],
  ["DELETE", `/integrations/odoo/accounts/${ctx.otherAccount}`, undefined],
  ["POST", "/integrations/odoo/personal-tasks", { title: "Probe personal task" }],
  ["PATCH", `/integrations/odoo/personal-tasks/${ctx.ownPersonalTaskId}`, { status: "completed" }],
  ["DELETE", `/integrations/odoo/personal-tasks/${ctx.ownPersonalTaskId}`, undefined],
  ["POST", "/integrations/odoo/support/tickets", { idempotencyKey: `probe-${SUBJECT}`, recipientAccountId: SUBJECT_ID === 4 ? 3 : 4, subject: "Probe ticket", message: "body", priority: "medium", dueDate: "2026-12-01" }],
  ["PATCH", `/integrations/odoo/support/tickets/${ctx.recipientTicket}`, { dueDate: "2026-12-15" }],
  ["PATCH", `/integrations/odoo/support/tickets/${ctx.recipientTicket}/status`, { status: "in_progress" }],
  ["POST", `/integrations/odoo/support/tickets/${ctx.requesterTicket}/messages`, { body: "probe reply" }],
  ["POST", `/integrations/odoo/support/tickets/${ctx.requesterTicket}/attachments`, { attachment: { fileName: "e.txt", mimeType: "text/plain", data: B64TXT } }],
  ["DELETE", `/integrations/odoo/support/tickets/${ctx.requesterTicket}`, undefined],
  ["POST", `/integrations/odoo/accounts/${ctx.otherAccount}/invite-link`, {}],
  ["POST", "/integrations/odoo/closing-signoffs", { engagementId: 1, period: "2026-09", decision: "signed_off" }],
  ["POST", "/integrations/odoo/roles", { label: "Probe Role", actions: [], allowedPages: [] }],
  ["PUT", "/integrations/odoo/roles/employee", { label: "Employee", actions: [], allowedPages: [] }],
  ["DELETE", "/integrations/odoo/roles/probe-role", undefined],
  ["POST", "/integrations/odoo/admin/account-reconciliation", { mode: "preview" }],
  ["POST", "/integrations/odoo/tasks/1002/complete", { actorId: ctx.odooId }],
  ["POST", "/integrations/odoo/tasks/1000/submit-completion", { actorId: ctx.odooId, submittedBy: "probe" }],
  ["POST", "/integrations/odoo/tasks/1000/approve-completion", { actorId: ctx.odooId, approverName: "probe" }],
  ["POST", "/integrations/odoo/tasks/1000/reject-completion", { actorId: ctx.odooId, approverName: "probe", reason: "probe" }],
  ["PATCH", "/integrations/odoo/tasks/1000", { deadline: "2026-11-01" }],
  ["POST", "/integrations/odoo/tasks/1000/reopen", { actorId: ctx.odooId }],
  ["PATCH", "/integrations/odoo/tasks/1000/recurrence", { cadence: "monthly" }],
  ["POST", "/integrations/odoo/notifications/read", { ids: [ctx.ownNotification] }],
  ["DELETE", "/integrations/odoo/admin/test-artifacts", { engagementId: 1, notificationIds: [ctx.ownNotification] }],
  ["POST", "/integrations/odoo/attachments/8000/share", { emails: ["x@example.test"] }],
  ["DELETE", "/integrations/odoo/attachments/8000", undefined],
  ["POST", "/integrations/odoo/portal/prepare", { clientId: 501 }],
  ["POST", "/nexora-ai/chat", { messages: [{ role: "user", content: "hi" }] }],
  ["POST", "/integrations/odoo/notifications/scan-overdue", {}],
  ["PUT", "/integrations/odoo/automations/1", { enabled: true }],
  ["POST", "/integrations/odoo/automations/run", {}],
  ["PUT", "/integrations/odoo/engagements/1", { type: "retainer", cadence: "monthly", ongoing: false, durationMonths: 12, durationConfirmed: true }],
  ["POST", "/integrations/odoo/engagements/1/materialize", { period: "2026-09" }],
  ["POST", "/integrations/odoo/milestones/1900/close", {}],
  ["POST", "/integrations/odoo/milestones/1900/reopen", {}],
  ["POST", "/integrations/odoo/closings/scan", {}],
  ["DELETE", "/integrations/odoo/engagements/1", undefined],
  // The new CRM's writes (round 1a). Fired only on a tree that declares them: the base this suite compares
  // against predates the CRM, and the run driver pairs rows by declared key.
  ["POST", "/integrations/crm/clients", { name: "Probe Client Holdings", companyId: 1, clientHandlerAccountId: SUBJECT_ID }, { ifDeclared: true }],
  ["PATCH", "/integrations/crm/clients/1", { name: "Probe Client Renamed" }, { ifDeclared: true }],
  // Round 1b's seven: the opportunity writes, the exchange rate and a template's CRM fields.
  ["POST", "/integrations/crm/opportunities", { companyId: 1, clientId: 1, services: [] }, { ifDeclared: true }],
  ["PATCH", "/integrations/crm/opportunities/1", { expectedVersion: 1 }, { ifDeclared: true }],
  ["POST", "/integrations/crm/opportunities/1/stage", { stage: "proposal", expectedVersion: 1 }, { ifDeclared: true }],
  ["POST", "/integrations/crm/opportunities/1/lost", { reason: "price", expectedVersion: 1 }, { ifDeclared: true }],
  ["POST", "/integrations/crm/opportunities/1/reopen", { note: "probe", expectedVersion: 1 }, { ifDeclared: true }],
  ["PUT", "/integrations/crm/exchange-rate", { rate: null }, { ifDeclared: true }],
  ["PATCH", "/integrations/crm/services/probe-template", { family: null }, { ifDeclared: true }],
  // Rounds 2 and 3's five: Start work, Sign and the three engagement writes.
  ["POST", "/integrations/crm/opportunities/1/start-work", { version: 1 }, { ifDeclared: true }],
  ["POST", "/integrations/crm/opportunities/1/sign", { version: 1 }, { ifDeclared: true }],
  ["PATCH", "/integrations/crm/engagements/1", { version: 1, noticeDays: 60 }, { ifDeclared: true }],
  ["POST", "/integrations/crm/engagements/1/complete", { version: 1 }, { ifDeclared: true }],
  ["POST", "/integrations/crm/engagements/1/follow-up", { version: 1, action: "dismiss", note: "probe" }, { ifDeclared: true }],
  // Round 4b's handover. The env below sets CRM_HANDOVER_ODOO_WRITES off, so it never reaches an Odoo write.
  ["POST", "/integrations/crm/handovers/1", { version: 1, projectManagerAccountId: 1, partner: { create: true } }, { ifDeclared: true }],
  // Rounds 5 and 6's five: the four renewal writes and the renewal settings. The renewal-settings PUT is
  // Administrator-only (the Settings rule), and no subject here is the Administrator.
  ["POST", "/integrations/crm/engagements/1/renewal/review", { version: 1, proposedAmount: 1000 }, { ifDeclared: true }],
  ["POST", "/integrations/crm/engagements/1/renewal/propose", { version: 1 }, { ifDeclared: true }],
  ["POST", "/integrations/crm/engagements/1/renewal/renew", { version: 1 }, { ifDeclared: true }],
  ["POST", "/integrations/crm/engagements/1/lapse", { version: 1, reasonKey: "other", note: "probe" }, { ifDeclared: true }],
  ["PUT", "/integrations/crm/renewal-settings", { version: 0 }, { ifDeclared: true }],
  // Round 8's delivery-row retire: Administrator-only in the handler (no subject here is), and refused before its
  // Odoo read.
  ["POST", "/integrations/crm/delivery-rows/1/retire", { reason: "probe" }, { ifDeclared: true }],
  // LATE ON PURPOSE: both of these rewrite task/project ownership, so anything measured after them is
  // measured against a tree they changed. In my first senior run they sat first and invalidated six rows.
  ["PATCH", "/integrations/odoo/tasks/1001/assign", { userIds: [102] }],
  ["PATCH", "/integrations/odoo/projects/900/owner", { userId: 103 }],
  ["POST", "/integrations/odoo/signin", { email: `r45-${SUBJECT_ID}@example.test`, password: PASSWORD }],
  ["POST", "/integrations/odoo/signout", {}],   // LAST: it ends the probe session
]);

try {
  await new Promise((resolve, reject) => { mock.once("error", reject); mock.listen(ODOO_PORT, "127.0.0.1", resolve); });
  const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
    DOTENV_CONFIG_PATH: path.join(DATA_DIR, "no-dotenv"), ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${ODOO_PORT}`), ODOO_DB: "kozmandb",
    ODOO_USERNAME: "r45-loopback", ODOO_PASSWORD: "synthetic-secret", AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false",
    // Round 4b's handover switch, set off explicitly: this env inherits process.env, and ODOO_DB above is allowlisted.
    CRM_HANDOVER_ODOO_WRITES: "",
    ROUTE_AUTHORITY_MODE: "report", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
    AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
    AZURE_CLIENT_SECRET: "r45-synthetic", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` };
  serverProcess = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
  serverProcess.stdout.on("data", (c) => { logs += c; }); serverProcess.stderr.on("data", (c) => { logs += c; });
  let up = false;
  for (let i = 0; i < 150; i += 1) {
    try { const r = await fetch(`${BASE}/integrations/odoo/me`); if ([200, 401].includes(r.status)) { up = true; break; } } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  if (!up) throw new Error(`server did not start\n${logs.slice(-3000)}`);
  console.log(`# CENSUS: ${(logs.match(/\[route-authority\].*$/m) || ["(none)"])[0]}`);

  const me = await signin(SUBJECT_ID);
  console.log(`# SUBJECT ${SUBJECT} id=${SUBJECT_ID} caps=${JSON.stringify(me.account?.capabilities || me.capabilities || null)}`);
  console.log(`# firmWide=${JSON.stringify((me.account?.capabilities || []).includes("firmWideAccess"))} roleKey=${me.account?.roleKey}`);

  const ctx = {
    odooId: accounts.find((a) => a.id === SUBJECT_ID).odooId,
    ownPersonalTaskId: SUBJECT_ID === 2 ? 1 : SUBJECT_ID,
    // a ticket where the subject is RECIPIENT (status change is recipient-only) and one where requester
    recipientTicket: SUBJECT_ID === 2 ? "SUP-000002" : SUBJECT_ID === 3 ? "SUP-000001" : `SUP-00002${SUBJECT_ID}`,
    requesterTicket: SUBJECT_ID === 2 ? "SUP-000001" : SUBJECT_ID === 3 ? "SUP-000002" : `SUP-00001${SUBJECT_ID}`,
    otherAccount: SUBJECT_ID === 4 ? 8 : 4,
    ownNotification: SUBJECT_ID === 2 ? "n-basic" : SUBJECT_ID === 3 ? "n-senior" : `n-${SUBJECT_ID}`,
  };
  // Declared keys, read from THIS tree's ROUTE_AUTHORITY block — used only to prove every declared route
  // was fired exactly once (coverage accounting), never to decide an outcome.
  const src = fs.readFileSync(path.join(APP, "server/index.js"), "utf8");
  const di = src.indexOf("const ROUTE_AUTHORITY = routeAuthorityRegistry.define([");
  const declared = [...src.slice(di, src.indexOf("]);", di)).matchAll(/^\s*\["((?:POST|PUT|PATCH|DELETE) [^"]+)"/gm)].map((m) => m[1]);
  const keyFor = (method, route) => declared.filter((k) => {
    const [m, pat] = k.split(" ");
    if (m !== method) return false;
    return new RegExp("^" + pat.replace(/:[A-Za-z]+/g, "[^/]+") + "$").test(route);
  });
  const snapshotStore = () => Object.fromEntries(fs.readdirSync(DATA_DIR).filter((f) => fs.statSync(path.join(DATA_DIR, f)).isFile())
    .map((f) => [f, crypto.createHash("sha1").update(fs.readFileSync(path.join(DATA_DIR, f))).digest("hex")]));
  const classify = (o) => {
    if (o.status >= 200 && o.status < 300) return "COMPLETE";
    if (o.status === 403 && o.code === "SCOPE_FORBIDDEN_WRITE") return "REFUSED-BY-BACKSTOP";
    if (o.status === 401 || o.status === 403) return "REFUSED-BY-GATE";
    if ([400, 404, 409, 422].includes(o.status)) return "REACHED";
    return `OTHER-${o.status}`;
  };
  const rows = [];
  const skipped = [];
  for (const [method, route, body, opts] of PROBES(ctx)) {
    const keys = keyFor(method, route);
    if (opts?.ifDeclared && !keys.length) { skipped.push(`${method} ${route}`); continue; }
    const before = snapshotStore(); const callStart = calls.length;
    const out = await req(SUBJECT_ID, method, route, body);
    await new Promise((r) => setTimeout(r, 60)); // let a fire-and-forget store write land
    const after = snapshotStore();
    const filesChanged = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((f) => before[f] !== after[f]).sort();
    const odooWrites = calls.slice(callStart).filter((c) => c.write).map((c) => `${c.model}.${c.method}`);
    const outcome = classify(out);
    rows.push({ key: keys.length === 1 ? keys[0] : `AMBIGUOUS(${keys.join("|")})`, method, route, status: out.status, code: out.code,
      error: out.error, outcome, filesChanged, odooWrites });
    console.log(`${String(out.status).padEnd(4)} ${outcome.padEnd(20)} ${method.padEnd(6)} ${route}`
      + (out.code ? ` [${out.code}]` : "") + (out.error ? `  :: ${String(out.error).slice(0, 80)}` : "")
      + (filesChanged.length ? `  files=${filesChanged.join(",")}` : "") + (odooWrites.length ? `  odoo=${odooWrites.join(",")}` : ""));
  }
  // CONTROLS (not counted among the 71). Re-sign-in first: the last probe signed the session out.
  // C1 is the positive control: an UNDECLARED write must be refused by the backstop on dd and not on base,
  // or "zero regressions" could mean the backstop never ran. C2-C7 are request-shape variants of routes
  // every template completes — Express routes them (or not) by its own rules; the backstop must agree.
  await signin(SUBJECT_ID);
  const CONTROLS = [
    ["C1-undeclared", "POST", "/integrations/odoo/r46-undeclared-control", { x: 1 }],
    ["C2-trailing-slash", "POST", "/integrations/odoo/personal-tasks/", { title: "Ctl slash" }],
    ["C3-uppercase", "POST", "/integrations/odoo/PERSONAL-TASKS", { title: "Ctl upper" }],
    ["C4-query", "POST", "/integrations/odoo/personal-tasks?x=1", { title: "Ctl query" }],
    ["C5-double-slash", "POST", "/integrations/odoo//personal-tasks", { title: "Ctl dbl" }],
    ["C6-encoded-dash", "POST", "/integrations/odoo/personal%2Dtasks", { title: "Ctl enc" }],
    ["C7-nexora-slash", "POST", "/nexora-ai/chat/", { messages: [{ role: "user", content: "hi" }] }],
    ["C8-undeclared-nexora", "POST", "/nexora-ai/r46-undeclared", {}],
  ];
  const controls = [];
  for (const [id, method, route, body] of CONTROLS) {
    const before = snapshotStore();
    const out = await req(SUBJECT_ID, method, route, body);
    await new Promise((r) => setTimeout(r, 60));
    const after = snapshotStore();
    const filesChanged = Object.keys({ ...before, ...after }).filter((f) => before[f] !== after[f]).sort();
    controls.push({ id, method, route, status: out.status, code: out.code, error: out.error, outcome: classify(out), filesChanged });
    console.log(`CTL ${id.padEnd(22)} ${out.status} ${classify(out)} ${out.code || ""} ${filesChanged.join(",")}`);
  }
  const hit = rows.map((r) => r.key);
  const missing = declared.filter((k) => !hit.includes(k));
  const dup = hit.filter((k, i) => hit.indexOf(k) !== i);
  const counts = rows.reduce((m, r) => { m[r.outcome] = (m[r.outcome] || 0) + 1; return m; }, {});
  console.log(`# COVERAGE declared=${declared.length} fired=${rows.length} missing=${JSON.stringify(missing)} duplicate=${JSON.stringify(dup)} skipped(not declared here)=${JSON.stringify(skipped)}`);
  console.log(`# OUTCOMES ${JSON.stringify(counts)}`);
  const outFile = path.join(OUT_DIR, `${TREE_LABEL}__${SUBJECT}.json`);
  fs.writeFileSync(outFile, JSON.stringify({ tree: APP, subject: SUBJECT, subjectId: SUBJECT_ID,
    roleKey: me.account?.roleKey, meAccount: me.account,
    census: (logs.match(/\[route-authority\].*$/m) || [null])[0], defaultDeny: (logs.match(/\[default-deny\].*$/m) || [null])[0],
    envRefusal: /environment/i.test(logs) ? logs.split(/\r?\n/).filter((l) => /environment|ODOO_DB/i.test(l)).slice(0, 5) : [],
    declared: declared.length, missing, dup, rows, controls, skipped }, null, 2));
  console.log(`# raw: ${outFile}`);
} catch (e) {
  console.error("HARNESS ERROR:", e.message);
  console.error(logs.slice(-2000));
  process.exitCode = 1;
} finally {
  if (serverProcess) serverProcess.kill();
  mock.close();
  setTimeout(() => process.exit(process.exitCode || 0), 400);
}
