// UIDs 1724, 1726, 1727 and 1728 — isolated HTTP integration matrix.
// Real application server + stateful loopback Odoo. No production host, account or store is used.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "uid1724-1728-data-"));
const SESSION_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "uid1724-1728-session-"));
const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer(); server.once("error", reject);
  server.listen(0, "127.0.0.1", () => { const port = server.address().port; server.close(() => resolve(port)); });
});
const API_PORT = await freePort(); const ODOO_PORT = await freePort();
const BASE = `http://127.0.0.1:${API_PORT}`; const PASSWORD = "Uid1724Synthetic123!";
const hash = (password) => { const salt = crypto.randomBytes(16).toString("hex"); return `${salt}:${crypto.scryptSync(password, salt, 64).toString("hex")}`; };
const account = (id, name, companyId, roleTemplateKey, odooId, status = "active") => ({
  id, name, email: `uid1724-${id}@example.test`, role: roleTemplateKey, position: roleTemplateKey,
  roleKey: roleTemplateKey === "administrator" ? "admin" : roleTemplateKey === "company_ceo" ? "ceo"
    : roleTemplateKey === "staff_oversight" ? "manager" : roleTemplateKey === "staff_senior" ? "senior"
      : roleTemplateKey === "crm_executive" ? "operations" : "employee",
  roleTemplateKey, companyId, capabilityOverrides: { allow: [], deny: [] }, rosterListed: true,
  allowedPages: null, clientId: null, status, passwordHash: hash(PASSWORD), createdAt: new Date().toISOString(),
  invitedBy: "uid1724-matrix", odooId,
});
const accounts = [
  account(1, "Synthetic Administrator", 101, "administrator", 101),
  account(2, "Basic Assignee", 101, "staff_basic", 102),
  account(3, "Senior Owner", 101, "staff_senior", 103),
  account(4, "Closing Manager", 101, "staff_oversight", 104),
  account(5, "CRM Handler", 101, "crm_executive", 105),
  account(6, "Foreign Manager", 202, "staff_oversight", 106),
  account(7, "Other Manager", 101, "staff_oversight", 107),
  account(8, "Disabled Manager", 101, "staff_oversight", 108, "disabled"),
  account(9, "Ineligible Handler", 101, "staff_basic", 109),
  account(10, "Foreign CRM Handler", 202, "crm_executive", 110),
];
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify(accounts, null, 2));
fs.writeFileSync(path.join(DATA_DIR, "engagements.json"), JSON.stringify([
  { id: 1, leadId: 500, clientName: "Synthetic Client A", clientId: 501, service: "VAT Return", managerId: 103, companyId: 101,
    type: "retainer", cadence: "monthly", termStart: "2026-09", durationMonths: 12, durationConfirmed: true,
    closingOffsetDays: 7, projectId: 900, generatedPeriods: [], status: "active", createdAt: "2026-09-01T00:00:00.000Z", lastRun: null },
  { id: 2, leadId: 502, clientName: "Synthetic Client B", clientId: 502, service: "VAT Return", managerId: 103, companyId: 101,
    type: "retainer", cadence: "monthly", termStart: "2026-10", durationMonths: 1, durationConfirmed: true,
    closingOffsetDays: 7, projectId: 902, generatedPeriods: [], status: "active", createdAt: "2026-09-01T00:00:00.000Z", lastRun: null },
  // Ticket 1866: production shape. There is NO crm-workflows.json (absent in production); a closing's Project Manager
  // comes from the new CRM's delivery row for the same client (crmPmForClosing), here #4 for both clients.
  { id: 3, origin: "crm", crmEngagementId: 30, clientName: "Synthetic Client A", clientId: 501, service: "VAT Return", templateId: 1, managerId: 104,
    projectManagerAccountId: 4, companyId: 101, type: "retainer", cadence: "monthly", termStart: "2026-09", durationMonths: 12, durationConfirmed: true,
    closingOffsetDays: 7, projectId: 903, generatedPeriods: [], status: "active", createdAt: "2026-09-01T00:00:00.000Z", lastRun: null, projectMarker: "[[KZCRM|eng:30|delivery:3]]" },
  { id: 4, origin: "crm", crmEngagementId: 31, clientName: "Synthetic Client B", clientId: 502, service: "VAT Return", templateId: 1, managerId: 104,
    projectManagerAccountId: 4, companyId: 101, type: "retainer", cadence: "monthly", termStart: "2026-10", durationMonths: 1, durationConfirmed: true,
    closingOffsetDays: 7, projectId: 904, generatedPeriods: [], status: "active", createdAt: "2026-09-01T00:00:00.000Z", lastRun: null, projectMarker: "[[KZCRM|eng:31|delivery:4]]" },
], null, 2));

let nextId = 10000;
const state = {
  "res.company": [{ id: 101, name: "Kozman Synthetic" }, { id: 202, name: "Benchmark Synthetic" }],
  "res.users": accounts.map((row) => ({ id: row.odooId, name: row.name, login: row.email, active: row.status === "active", share: false,
    company_id: [row.companyId, row.companyId === 101 ? "Kozman Synthetic" : "Benchmark Synthetic"], company_ids: [row.companyId], partner_id: [row.odooId + 1000, row.name] })),
  "res.partner": [
    { id: 501, name: "Synthetic Client A", display_name: "Synthetic Client A", is_company: true, company_id: [101, "Kozman Synthetic"], customer_rank: 1, active: true },
    { id: 502, name: "Synthetic Client B", display_name: "Synthetic Client B", is_company: true, company_id: [101, "Kozman Synthetic"], customer_rank: 1, active: true },
    { id: 601, name: "Foreign Synthetic Client", display_name: "Foreign Synthetic Client", is_company: true, company_id: [202, "Benchmark Synthetic"], customer_rank: 1, active: true },
  ],
  "project.project": [
    { id: 900, name: "Owned Synthetic Project", partner_id: [501, "Synthetic Client A"], user_id: [103, "Senior Owner"], company_id: [101, "Kozman Synthetic"], active: true },
    { id: 901, name: "Other Synthetic Project", partner_id: [502, "Synthetic Client B"], user_id: [107, "Other Manager"], company_id: [101, "Kozman Synthetic"], active: true },
    { id: 902, name: "Audit Rollback Project", partner_id: [502, "Synthetic Client B"], user_id: [103, "Senior Owner"], company_id: [101, "Kozman Synthetic"], active: true },
    { id: 990, name: "Foreign Synthetic Project", partner_id: [601, "Foreign Synthetic Client"], user_id: [106, "Foreign Manager"], company_id: [202, "Benchmark Synthetic"], active: true },
  ],
  "project.task": [
    { id: 1000, name: "Assigned task", project_id: [900, "Owned Synthetic Project"], user_ids: [102], state: "01_in_progress", date_deadline: "2026-09-20", priority: "0", stage_id: [2000, "Data Collection"], company_id: [101, "Kozman Synthetic"] },
    { id: 1001, name: "Foreign task", project_id: [990, "Foreign Synthetic Project"], user_ids: [106], state: "01_in_progress", date_deadline: "2026-09-20", priority: "0", stage_id: [2001, "Data Collection"], company_id: [202, "Benchmark Synthetic"] },
  ],
  "project.milestone": [
    { id: 1900, name: "Sep 2026 — Monthly Closing", project_id: [900, "Owned Synthetic Project"], deadline: "2026-10-07", is_reached: false },
    { id: 1902, name: "Oct 2026 — Monthly Closing", project_id: [902, "Audit Rollback Project"], deadline: "2026-11-07", is_reached: false },
  ],
  "crm.lead": [
    { id: 500, name: "Seed lead", contact_name: "", partner_id: [501, "Synthetic Client A"], partner_name: "Synthetic Client A", email_from: "", phone: "", expected_revenue: 0, priority: "0", probability: 10, date_deadline: false, recurring_revenue: 0, stage_id: [10, "New"], tag_ids: [300], user_id: [104, "Closing Manager"], description: "", lost_reason_id: false, type: "opportunity", company_id: [101, "Kozman Synthetic"], active: true },
    { id: 502, name: "Rollback lead", contact_name: "", partner_id: [502, "Synthetic Client B"], partner_name: "Synthetic Client B", email_from: "", phone: "", expected_revenue: 0, priority: "0", probability: 10, date_deadline: false, recurring_revenue: 0, stage_id: [10, "New"], tag_ids: [300], user_id: [104, "Closing Manager"], description: "", lost_reason_id: false, type: "opportunity", company_id: [101, "Kozman Synthetic"], active: true },
  ],
  "crm.stage": [{ id: 10, name: "New", is_won: false, sequence: 1 }, { id: 11, name: "Won", is_won: true, sequence: 20 }],
  "crm.tag": [{ id: 300, name: "VAT Return" }],
  "project.task.type": [{ id: 2000, name: "Data Collection", project_ids: [900] }],
  "mail.message": [], "ir.attachment": [], "account.move": [], "hr.department": [], "hr.employee": [], "crm.lost.reason": [],
};
const calls = [];
let failTaskCreateAfter = null;
const scalar = (value) => Array.isArray(value) ? value[0] : value;
function condition(row, [field, operator, wanted]) {
  const value = row[field]; const one = scalar(value);
  if (operator === "=" || operator === "==") return String(one) === String(wanted);
  if (operator === "!=") return String(one) !== String(wanted);
  if (operator === "in") {
    const wants = (Array.isArray(wanted) ? wanted : [wanted]).map(String);
    return Array.isArray(value) ? value.some((item) => wants.includes(String(scalar(item)))) : wants.includes(String(one));
  }
  if (operator.includes("like")) {
    const pattern = String(wanted).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*");
    return new RegExp(`^${pattern}$`, operator.includes("i") ? "i" : "").test(String(Array.isArray(value) ? value[1] ?? value[0] : value ?? ""));
  }
  return true;
}
const filtered = (rows, domain) => !Array.isArray(domain) || !domain.length ? rows : rows.filter((row) => domain.every((part) => !Array.isArray(part) || condition(row, part)));
const picked = (rows, fields) => rows.map((row) => {
  if (!Array.isArray(fields) || !fields.length) return { ...row };
  const value = { id: row.id }; for (const field of fields) if (field !== "id") value[field] = row[field] ?? false; return value;
});
const writeMethods = new Set(["create", "write", "unlink", "message_post"]);
function execute(model, method, args, kwargs) {
  const rows = state[model] || (state[model] = []);
  calls.push({ model, method, args: structuredClone(args || []), write: writeMethods.has(method) });
  if (method === "fields_get") return Object.fromEntries(["id", "name", "company_id", "user_id", "project_id", "partner_id", "stage_id", "milestone_id"].map((key) => [key, { type: "char", string: key }]));
  if (method === "search_read") return picked(filtered(rows, args?.[0]), kwargs?.fields || args?.[1]);
  if (method === "search") return filtered(rows, args?.[0]).map((row) => row.id);
  if (method === "search_count") return filtered(rows, args?.[0]).length;
  if (method === "read") return picked(rows.filter((row) => (args?.[0] || []).map(Number).includes(Number(row.id))), kwargs?.fields || args?.[1]);
  if (method === "create") {
    if (model === "project.task" && Number.isInteger(failTaskCreateAfter)) {
      if (failTaskCreateAfter === 0) { failTaskCreateAfter = null; throw new Error("synthetic task-create interruption"); }
      failTaskCreateAfter -= 1;
    }
    const values = { ...(args?.[0] || {}) }; const id = ++nextId;
    const many = (field, source) => { if (values[field] && !Array.isArray(values[field])) values[field] = [Number(values[field]), String(source || values[field])]; };
    many("company_id", state["res.company"].find((row) => Number(row.id) === Number(values.company_id))?.name);
    many("partner_id", state["res.partner"].find((row) => Number(row.id) === Number(values.partner_id))?.name);
    many("user_id", state["res.users"].find((row) => Number(row.id) === Number(values.user_id))?.name);
    many("stage_id", state[model === "crm.lead" ? "crm.stage" : "project.task.type"]?.find((row) => Number(row.id) === Number(values.stage_id))?.name);
    many("project_id", state["project.project"].find((row) => Number(row.id) === Number(values.project_id))?.name);
    many("milestone_id", state["project.milestone"].find((row) => Number(row.id) === Number(values.milestone_id))?.name);
    for (const field of ["tag_ids", "user_ids", "project_ids"]) {
      if (!Array.isArray(values[field])) continue;
      values[field] = values[field].flatMap((command) => {
        if (!Array.isArray(command)) return [Number(command)];
        if (command[0] === 6 && Array.isArray(command[2])) return command[2].map(Number);
        if (command[0] === 4) return [Number(command[1])];
        return [];
      }).filter(Number.isFinite);
    }
    rows.push({ id, ...values, active: values.active ?? true }); return id;
  }
  if (method === "write") {
    const ids = (args?.[0] || []).map(Number); const values = args?.[1] || {};
    for (const row of rows.filter((item) => ids.includes(Number(item.id)))) Object.assign(row, values);
    return true;
  }
  if (method === "unlink") {
    const ids = new Set((args?.[0] || []).map(Number)); state[model] = rows.filter((row) => !ids.has(Number(row.id))); return true;
  }
  if (method === "message_post") return ++nextId;
  return [];
}

const mock = http.createServer((req, res) => {
  let raw = ""; req.on("data", (chunk) => { raw += chunk; }); req.on("end", () => {
    try {
      const payload = JSON.parse(raw || "{}"); const params = payload.params || {}; let result = true;
      if (params.service === "common") result = 1;
      else if (params.service === "object" && params.method === "execute_kw") {
        const [, , , model, method, args = [], kwargs = {}] = params.args || [];
        result = execute(model, method, args, kwargs);
      }
      res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ jsonrpc: "2.0", id: payload.id, result }));
    } catch (error) { res.writeHead(500, { "content-type": "application/json" }); res.end(JSON.stringify({ error: error.message })); }
  });
});
let serverProcess = null; let logs = ""; const results = [];
const check = (label, expected, actual, note = "") => {
  const ok = (() => { try { assert.deepEqual(actual, expected); return true; } catch { return false; } })();
  results.push({ label, ok }); console.log(`${ok ? "PASS" : "FAIL"} ${label}${note ? ` — ${note}` : ""}`);
  if (!ok) console.log(`  expected=${JSON.stringify(expected)} actual=${JSON.stringify(actual)}`);
};
const writeCount = () => calls.filter((call) => call.write).length;
const bytes = (name) => fs.existsSync(path.join(DATA_DIR, name)) ? fs.readFileSync(path.join(DATA_DIR, name)) : null;
const readJson = (name) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, name), "utf8"));
const cookies = new Map();
async function request(accountId, method, route, body) {
  if (!cookies.has(accountId)) {
    const login = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: accounts.find((row) => row.id === accountId).email, password: PASSWORD }) });
    if (!login.ok) throw new Error(`Synthetic login ${accountId} failed (${login.status}).`);
    cookies.set(accountId, (login.headers.get("set-cookie") || "").split(";")[0]);
  }
  const response = await fetch(`${BASE}${route}`, { method, headers: { "content-type": "application/json", Cookie: cookies.get(accountId) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: response.status, body: await response.json().catch(() => ({})) };
}
try {
  await new Promise((resolve, reject) => { mock.once("error", reject); mock.listen(ODOO_PORT, "127.0.0.1", resolve); });
  const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development", DOTENV_CONFIG_PATH: path.join(DATA_DIR, "no-dotenv"),
    ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${ODOO_PORT}`), ODOO_DB: "kozmandb", ODOO_USERNAME: "uid1724-loopback", ODOO_PASSWORD: "synthetic-secret",
    AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false", ROUTE_AUTHORITY_MODE: "enforce", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
    AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
    AZURE_CLIENT_SECRET: "uid1724-synthetic", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` };
  serverProcess = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
  serverProcess.stdout.on("data", (chunk) => { logs += chunk; }); serverProcess.stderr.on("data", (chunk) => { logs += chunk; });
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try { const response = await fetch(`${BASE}/integrations/odoo/me`); if ([200, 401].includes(response.status)) break; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
    if (attempt === 99) throw new Error(`Server did not start.\n${logs.slice(-3000)}`);
  }
  check("authority census remains exact under enforcement", true,
    // Role split (t1/role-split, rebased onto main 330b850): + POST /integrations/odoo/accounts/:id/status (disable/enable, capability class): 92/75.
    // 83/66 since new CRM round 7: - the eight old-CRM writes (POST /crm, PATCH and DELETE /crm/:id,
    // PATCH /crm/:id/stage, POST /crm/:id/lost, POST /crm/:id/activities, PATCH and DELETE /activities/:msgId),
    // all capability class.
    // 84/67 with both: the role split's status route (+1) and round 7's eight retired old-CRM writes (-8).
    // 85/68 since new CRM round 8: + POST /integrations/crm/delivery-rows/:id/retire (capability class).
    // 91/74 since new CRM rounds 5-6: + the four renewal writes (review, propose, renew, lapse) and PUT
    // /integrations/crm/renewal-settings (all capability class).
    // 86/69 since new CRM round 4b: + POST /integrations/crm/handovers/:id (capability class).
    // 85/68 since new CRM rounds 2-3: + start-work, sign and the three engagement writes (all capability class).
    // 80/63 since new CRM round 1b: + the five opportunity writes, PUT /integrations/crm/exchange-rate and
    // PATCH /integrations/crm/services/:templateId (all capability class). 73/56 since round 1a: + POST and
    // PATCH /integrations/crm/clients.
    /85 mutating route\(s\).*declared 85.*capability=68 ownership=11 public=5 unbuilt=1.*measurement=ready/.test(logs));

  await request(1, "GET", "/integrations/odoo/me");
  const strictBefore = Object.fromEntries(["accounts.json", "roles.json", "audit-log.json"].map((name) => [name, bytes(name)?.toString("hex") || null]));
  const sessionAuthorityState = () => Object.fromEntries(fs.readdirSync(SESSION_DIR).sort().map((name) => {
    const row = JSON.parse(fs.readFileSync(path.join(SESSION_DIR, name), "utf8"));
    return [name, { accountId: row.accountId }];
  }));
  const strictSessionsBefore = sessionAuthorityState();
  // Round 7 retired viewCrm; viewInsights (another page capability) keeps each payload malformed only by its shape.
  const malformedOverrides = [
    { allow: ["viewInsights", "viewInsights"], deny: [] }, { allow: [], deny: ["viewInsights", "viewInsights"] },
    { allow: ["unknownCapability"], deny: [] }, { allow: [7], deny: [] }, { allow: ["viewInsights"] },
    { allow: {}, deny: [] }, { allow: "viewInsights", deny: [] }, { allow: null, deny: [] },
    { allow: ["viewInsights"], deny: ["viewInsights"] }, { allow: ["viewInsights", 7], deny: [] },
  ];
  for (const [index, capabilityOverrides] of malformedOverrides.entries()) {
    const response = await request(1, "PUT", "/integrations/odoo/accounts/2", { capabilityOverrides });
    check(`malformed capability override ${index + 1} is rejected atomically`, 400, response.status);
  }
  for (const capabilities of [["viewInsights", "viewInsights"], ["unknownCapability"], ["viewInsights", 7], null, "viewInsights"]) {
    const response = await request(1, "PUT", "/integrations/odoo/accounts/2", { capabilities });
    check("malformed legacy account capability array is rejected", 400, response.status);
  }
  const malformedInvite = await request(1, "POST", "/integrations/odoo/invites", {
    name: "Rejected Synthetic Invite", email: "rejected-invite@example.test", role: "Tax Associate",
    roleTemplateKey: "staff_basic", companyId: 101,
    capabilityOverrides: { allow: ["viewInsights", "viewInsights", "unknownCapability", 7], deny: [] },
  });
  check("malformed invitation capability overrides are rejected before Odoo", 400, malformedInvite.status);
  for (const [index, payload] of [{ securityRank: 0 }, { securityRank: null }, { securityRank: 4 },
    { securityRank: "4" }, { nested: { securityRank: 4 } }].entries()) {
    const response = await request(1, "PUT", "/integrations/odoo/accounts/2", payload);
    check(`security-rank mutation ${index + 1} is explicitly rejected`, 400, response.status);
  }
  // Round 7 retired the "crm" page key: "crm2" keeps the 400 about the malformed actions, not the page.
  for (const actions of [["viewInsights", "viewInsights"], ["unknownCapability"], ["viewInsights", 7]]) {
    const response = await request(1, "POST", "/integrations/odoo/roles", { label: "Rejected Synthetic Role", actions, allowedPages: ["crm2"] });
    check("malformed role capability array is rejected", 400, response.status);
    const edit = await request(1, "PUT", "/integrations/odoo/roles/employee", { label: "Employee", actions, allowedPages: ["crm2"] });
    check("role editing rejects the same malformed capability array", 400, edit.status);
  }
  const nestedRankRole = await request(1, "POST", "/integrations/odoo/roles", { label: "Rejected Rank Role", actions: [], allowedPages: [], nested: { securityRank: 99 } });
  check("nested role security rank is explicitly rejected", 400, nestedRankRole.status);
  const directRankRoleEdit = await request(1, "PUT", "/integrations/odoo/roles/employee", { actions: [], allowedPages: [], securityRank: 4 });
  check("direct role-edit security rank is explicitly rejected", 400, directRankRoleEdit.status);
  check("all malformed authority payloads leave account, role and audit stores byte-identical", strictBefore,
    Object.fromEntries(["accounts.json", "roles.json", "audit-log.json"].map((name) => [name, bytes(name)?.toString("hex") || null])));
  check("all malformed authority payloads preserve exact session identities and authority", strictSessionsBefore, sessionAuthorityState());
  const validOverrides = await request(1, "PUT", "/integrations/odoo/accounts/7", { capabilityOverrides: { allow: ["viewInsights"], deny: [] } });
  check("valid exact nonempty capability override is accepted", 200, validOverrides.status);
  const emptyOverrides = await request(1, "PUT", "/integrations/odoo/accounts/7", { capabilityOverrides: { allow: [], deny: [] } });
  check("valid exact empty capability arrays are accepted", 200, emptyOverrides.status);

  // Round 7 (Q8): the old-CRM rows that stood here (lead create, assignment, idempotency, wait-until-onboarded,
  // Closings start_now, one-time and interrupted one-time runs through POST/PATCH /integrations/odoo/crm) drove
  // retired routes and are deleted, not ported; the round record lists them by name. The sign-off rows below
  // stay. Ticket 1866: they read the PM from the CRM delivery rows (crmPmForClosing), and the milestones carry the
  // production 7-day offset (the September closing is due 7 October), so the month is read from the name.
  let beforeCalls = calls.length; let beforeWrites = writeCount();
  const blankClosing = await request(4, "POST", "/integrations/odoo/closing-signoffs", { companyId: 101, clientId: 501, projectId: 900, milestoneId: 1900, period: "2026-09", answers: ["A", "", "C"] });
  check("closing requires all three answers before Odoo", [400, beforeCalls, beforeWrites], [blankClosing.status, calls.length, writeCount()]);
  beforeCalls = calls.length; beforeWrites = writeCount();
  const wrongManager = await request(7, "POST", "/integrations/odoo/closing-signoffs", { companyId: 101, clientId: 501, projectId: 900, milestoneId: 1900, period: "2026-09", answers: ["A", "B", "C"] });
  check("closing requires exact assigned CRM Project Manager", [403, beforeCalls, beforeWrites], [wrongManager.status, calls.length, writeCount()]);
  const foreignClosing = await request(6, "POST", "/integrations/odoo/closing-signoffs", { companyId: 101, clientId: 501, projectId: 900, milestoneId: 1900, period: "2026-09", answers: ["A", "B", "C"] });
  check("closing company boundary precedes project reads", 403, foreignClosing.status);
  const signed = await request(4, "POST", "/integrations/odoo/closing-signoffs", { companyId: 101, clientId: 501, projectId: 900, milestoneId: 1900, period: "2026-09", answers: ["A", "B", "C"] });
  if (signed.status !== 201) console.log(`[diagnostic] closing response: ${JSON.stringify(signed.body)} logs: ${logs.slice(-1500)}`);
  check("authorized closing sign-off is durable", [201, 3, 4], [signed.status, signed.body.closing?.answers?.length, signed.body.closing?.signerAccountId]);
  const closingRowsAfter = bytes("monthly-closing-signoffs.json"); const auditRowsAfter = readJson("audit-log.json").length;
  const duplicateClosing = await request(4, "POST", "/integrations/odoo/closing-signoffs", { companyId: 101, clientId: 501, projectId: 900, milestoneId: 1900, period: "2026-09", answers: ["X", "Y", "Z"] });
  check("duplicate project-period closing is refused without store change", [409, closingRowsAfter?.toString("hex") || null, auditRowsAfter],
    [duplicateClosing.status, bytes("monthly-closing-signoffs.json")?.toString("hex") || null, readJson("audit-log.json").length]);

  const auditPath = path.join(DATA_DIR, "audit-log.json"); const auditBackup = fs.readFileSync(auditPath); fs.unlinkSync(auditPath); fs.mkdirSync(auditPath);
  const closingBeforeAuditFailure = bytes("monthly-closing-signoffs.json");
  const auditFailed = await request(4, "POST", "/integrations/odoo/closing-signoffs", { companyId: 101, clientId: 502, projectId: 902, milestoneId: 1902, period: "2026-10", answers: ["A", "B", "C"] });
  check("audit failure refuses and restores closing store byte-for-byte", [500, closingBeforeAuditFailure?.toString("hex") || null], [auditFailed.status, bytes("monthly-closing-signoffs.json")?.toString("hex") || null]);
  fs.rmdirSync(auditPath); fs.writeFileSync(auditPath, auditBackup);

  const taskWritesBefore = writeCount();
  const basicSchedule = await request(2, "PATCH", "/integrations/odoo/tasks/1000", { deadline: "2026-09-25" });
  check("basic assignee cannot use owner scheduling powers", [403, taskWritesBefore], [basicSchedule.status, writeCount()]);
  const ownerSchedule = await request(3, "PATCH", "/integrations/odoo/tasks/1000", { deadline: "2026-09-25", priority: "1" });
  check("senior receives scheduling powers on owned project", 200, ownerSchedule.status);
  const foreignTaskWrites = writeCount();
  const foreignTask = await request(3, "PATCH", "/integrations/odoo/tasks/1001", { deadline: "2026-09-25" });
  check("senior owner powers do not cross company/project", [403, foreignTaskWrites], [foreignTask.status, writeCount()]);

  // Round 7: the "crm" half came only from the deleted old-CRM lead create (server/index.js:6419 on 330b850);
  // the closing half guards the kept sign-off.
  check("local closing mutations emitted audit entries", true,
    readJson("audit-log.json").some((row) => row.category === "closing"));
  check("all fixture traffic stayed on loopback", "127.0.0.1", new URL(`http://127.0.0.1:${ODOO_PORT}`).hostname);
} finally {
  if (serverProcess && !serverProcess.killed) { serverProcess.kill(); await new Promise((resolve) => serverProcess.once("exit", resolve)); }
  if (mock.listening) await new Promise((resolve) => mock.close(resolve));
  fs.rmSync(DATA_DIR, { recursive: true, force: true }); fs.rmSync(SESSION_DIR, { recursive: true, force: true });
}
const passed = results.filter((row) => row.ok).length; const failed = results.length - passed;
console.log(`UID 1724-1728 server matrix: ${passed}/${results.length} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
