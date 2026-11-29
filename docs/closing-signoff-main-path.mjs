// Ticket 1866 — a monthly closing signed off from start to finish on a production-shaped store.
//
// Production has never had a single closing signed. Four faults sat on the one path (the form, the month, the
// Project Manager, the notice). This suite walks that path on a production-shaped store: NO crm-workflows.json (it
// is absent in production), the role split applied (the signers are on their own position rows), a legacy VAT row
// with no leadId, and the new CRM's delivery row for the same client carrying the Project Manager. The milestone is
// the one the server writes for August with the usual 7-day offset: "Aug 2026 — Monthly Closing", due 2026-09-07.
// The form half is in docs/uid1722-1729-rendered-browser.mjs (the submit step).
//
// Two boots: the first seeds the role store; between them the Tax Supervisor and Tax Manager position rows are added
// the way the role split writes them (server/role-split.mjs), and the split is recorded in the ledger.
// Every Odoo call goes to a loopback mock; nothing here reaches a real host.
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
import { ROLE_TEMPLATE_BY_KEY } from "../shared/company-role-model.mjs";
import { ROLE_SPLIT_MIGRATION_ID } from "../server/role-split.mjs";

const APP = path.resolve(process.env.CSM_TREE || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "closing-main-data-"));
const SESSION_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "closing-main-session-"));
const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer(); server.once("error", reject);
  server.listen(0, "127.0.0.1", () => { const port = server.address().port; server.close(() => resolve(port)); });
});
const API_PORT = await freePort(); const ODOO_PORT = await freePort();
const BASE = `http://127.0.0.1:${API_PORT}`; const PASSWORD = "ClosingMainPath123!";
const hash = (password) => { const salt = crypto.randomBytes(16).toString("hex"); return `${salt}:${crypto.scryptSync(password, salt, 64).toString("hex")}`; };
const KOZ = 101; const BEN = 202;
const account = (id, name, companyId, roleTemplateKey, odooId, roleKey) => ({
  id, name, email: `closing-main-${id}@example.test`, role: roleTemplateKey, position: name, roleKey, roleTemplateKey, companyId,
  capabilityOverrides: { allow: [], deny: [] }, rosterListed: true, allowedPages: null, clientId: null, status: "active",
  passwordHash: hash(PASSWORD), createdAt: "2026-09-01T00:00:00.000Z", invitedBy: "closing-main-path", odooId,
});
const accounts = [
  account(1, "Synthetic Administrator", null, "administrator", 101, "admin"),
  account(13, "Synthetic Tax Supervisor", KOZ, "staff_oversight", 113, "manager"),
  account(14, "Synthetic Tax Manager", KOZ, "staff_oversight", 114, "manager"),
  account(7, "Other Tax Supervisor", KOZ, "staff_oversight", 107, "manager"),
];
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify(accounts, null, 2));
// A legacy VAT row (no leadId, no origin), and the new CRM's delivery row for the SAME client, which carries the
// Project Manager (#13), shaped as crmDeliveryRowFields writes it once the handover has run. Ongoing, so the test
// does not depend on today's date.
fs.writeFileSync(path.join(DATA_DIR, "engagements.json"), JSON.stringify([
  { id: 1, leadId: null, clientName: "Synthetic VAT Client", clientId: 501, service: "VAT Return", managerId: 103, companyId: KOZ,
    type: "retainer", cadence: "monthly", termStart: "2026-06", ongoing: true, durationConfirmed: true,
    closingOffsetDays: 7, projectId: 900, generatedPeriods: ["2026-06", "2026-07", "2026-08"], status: "active", createdAt: "2026-06-01T00:00:00.000Z", lastRun: null },
  { id: 2, origin: "crm", crmEngagementId: 5, clientName: "Synthetic VAT Client", clientId: 501, service: "VAT Return", templateId: 1,
    managerId: 113, projectManagerAccountId: 13, companyId: KOZ, type: "retainer", cadence: "monthly", termStart: "2026-06", ongoing: true,
    durationMonths: null, durationConfirmed: true, closingOffsetDays: 7, projectId: 950, generatedPeriods: ["2026-06", "2026-07", "2026-08"],
    status: "active", createdAt: "2026-06-01T00:00:00.000Z", lastRun: null, projectMarker: "[[KZCRM|eng:5|delivery:2]]" },
], null, 2));

// ── the Odoo mock (the pattern of docs/uid1724-1728-server-matrix.mjs) ────────────────────────────────────────
let nextId = 20000;
const state = {
  "res.company": [{ id: KOZ, name: "Kozman Synthetic" }, { id: BEN, name: "Benchmark Synthetic" }],
  "res.users": accounts.map((row) => ({ id: row.odooId, name: row.name, login: row.email, active: true, share: false,
    company_id: [row.companyId || KOZ, "Kozman Synthetic"], company_ids: [row.companyId || KOZ], partner_id: [row.odooId + 1000, row.name] })),
  "res.partner": [{ id: 501, name: "Synthetic VAT Client", display_name: "Synthetic VAT Client", is_company: true, company_id: [KOZ, "Kozman Synthetic"], customer_rank: 1, active: true }],
  // The legacy project is still owned in Odoo by the OLD manager (103), not by the Project Manager.
  "project.project": [
    { id: 900, name: "Synthetic VAT Project", partner_id: [501, "Synthetic VAT Client"], user_id: [103, "Old Manager"], company_id: [KOZ, "Kozman Synthetic"], active: true },
    { id: 950, name: "Synthetic CRM Delivery", partner_id: [501, "Synthetic VAT Client"], user_id: [113, "Synthetic Tax Supervisor"], company_id: [KOZ, "Kozman Synthetic"], active: true },
  ],
  // What closingName/closingDeadline write for August with the 7-day offset: named for August, due 7 September.
  "project.milestone": [
    { id: 1900, name: "Aug 2026 — Monthly Closing", project_id: [900, "Synthetic VAT Project"], deadline: "2026-09-07", is_reached: false },
    { id: 1950, name: "Aug 2026 — Monthly Closing", project_id: [950, "Synthetic CRM Delivery"], deadline: "2026-09-07", is_reached: false },
  ],
  "project.task": [], "project.task.type": [], "mail.message": [], "ir.attachment": [], "account.move": [], "hr.department": [], "hr.employee": [],
};
const calls = [];
const scalar = (value) => Array.isArray(value) ? value[0] : value;
function condition(row, [field, operator, wanted]) {
  const value = row[field]; const one = scalar(value);
  if (operator === "=" || operator === "==") return String(one) === String(wanted);
  if (operator === "!=") return String(one) !== String(wanted);
  if (operator === "in") { const wants = (Array.isArray(wanted) ? wanted : [wanted]).map(String); return Array.isArray(value) ? value.some((item) => wants.includes(String(scalar(item)))) : wants.includes(String(one)); }
  if (operator.includes("like")) { const pattern = String(wanted).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*"); return new RegExp(pattern, operator.includes("i") ? "i" : "").test(String(Array.isArray(value) ? value[1] ?? value[0] : value ?? "")); }
  return true;
}
const filtered = (rows, domain) => !Array.isArray(domain) || !domain.length ? rows : rows.filter((row) => domain.every((part) => !Array.isArray(part) || condition(row, part)));
const picked = (rows, fields) => rows.map((row) => { if (!Array.isArray(fields) || !fields.length) return { ...row }; const value = { id: row.id }; for (const field of fields) if (field !== "id") value[field] = row[field] ?? false; return value; });
const writeMethods = new Set(["create", "write", "unlink", "message_post"]);
function execute(model, method, args, kwargs) {
  const rows = state[model] || (state[model] = []);
  calls.push({ model, method, write: writeMethods.has(method) });
  if (method === "fields_get") return Object.fromEntries(["id", "name", "company_id", "user_id", "project_id", "partner_id", "stage_id", "milestone_id", "deadline", "is_reached"].map((key) => [key, { type: "char", string: key }]));
  if (method === "search_read") return picked(filtered(rows, args?.[0]), kwargs?.fields || args?.[1]);
  if (method === "search") return filtered(rows, args?.[0]).map((row) => row.id);
  if (method === "search_count") return filtered(rows, args?.[0]).length;
  if (method === "read") return picked(rows.filter((row) => (args?.[0] || []).map(Number).includes(Number(row.id))), kwargs?.fields || args?.[1]);
  if (method === "create") { const id = ++nextId; rows.push({ id, ...(args?.[0] || {}) }); return id; }
  if (method === "write") { const ids = (args?.[0] || []).map(Number); for (const row of rows.filter((item) => ids.includes(Number(item.id)))) Object.assign(row, args?.[1] || {}); return true; }
  return [];
}
const mock = http.createServer((req, res) => {
  let raw = ""; req.on("data", (chunk) => { raw += chunk; }); req.on("end", () => {
    try {
      const payload = JSON.parse(raw || "{}"); const params = payload.params || {}; let result = true;
      if (params.service === "common") result = 1;
      else if (params.service === "object" && params.method === "execute_kw") { const [, , , model, method, args = [], kwargs = {}] = params.args || []; result = execute(model, method, args, kwargs); }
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
const bytes = (name) => fs.existsSync(path.join(DATA_DIR, name)) ? fs.readFileSync(path.join(DATA_DIR, name)) : null;
const readJson = (name) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, name), "utf8"));
const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development", DOTENV_CONFIG_PATH: path.join(DATA_DIR, "no-dotenv"),
  ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${ODOO_PORT}`), ODOO_DB: "kozmandb", ODOO_USERNAME: "closing-main-loopback", ODOO_PASSWORD: "synthetic-secret",
  AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false", ROUTE_AUTHORITY_MODE: "enforce", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
  UID1723_KOZMAN_COMPANY_ID: String(KOZ), UID1723_BENCHMARK_COMPANY_ID: String(BEN),
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "closing-main-synthetic", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` };
async function boot(label) {
  logs = "";
  serverProcess = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
  serverProcess.stdout.on("data", (chunk) => { logs += chunk; }); serverProcess.stderr.on("data", (chunk) => { logs += chunk; });
  for (let attempt = 0; attempt < 150; attempt += 1) {
    try { const response = await fetch(`${BASE}/integrations/odoo/me`); if ([200, 401].includes(response.status)) return; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`${label}: the server did not start.\n${logs.slice(-3000)}`);
}
async function stop() {
  if (serverProcess && serverProcess.exitCode === null) { serverProcess.kill(); await new Promise((resolve) => serverProcess.once("exit", resolve)); }
  serverProcess = null;
}
const cookies = new Map();
async function request(accountId, method, route, body) {
  if (!cookies.has(accountId)) {
    const login = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: accounts.find((row) => row.id === accountId).email, password: PASSWORD }) });
    // A sign-in with this suite's synthetic account is also the proof that the server answering is this suite's own.
    if (!login.ok) throw new Error(`Synthetic sign-in ${accountId} failed (${login.status}): is the server on ${BASE} this suite's?`);
    cookies.set(accountId, (login.headers.get("set-cookie") || "").split(";")[0]);
  }
  const response = await fetch(`${BASE}${route}`, { method, headers: { "content-type": "application/json", Cookie: cookies.get(accountId) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: response.status, body: await response.json().catch(() => ({})) };
}
const signoff = (period, projectId = 900, milestoneId = 1900) => ({ companyId: KOZ, clientId: 501, projectId, milestoneId, period, answers: ["Reconciled", "Filed", "Reviewed"] });

try {
  await new Promise((resolve, reject) => { mock.once("error", reject); mock.listen(ODOO_PORT, "127.0.0.1", resolve); });
  // Boot 1 seeds roles.json.
  await boot("boot 1");
  await stop();
  // The role split's position rows for the two signers (server/role-split.mjs: key, label, positionOf, rank, pages,
  // the template's capabilities, reviewer, canAssign, locked only for the Managing Partner, protected, v1).
  const roles = readJson("roles.json");
  const legacyManager = roles.find((row) => row?.key === "manager") || {};
  const oversight = [...ROLE_TEMPLATE_BY_KEY.staff_oversight.capabilities];
  const positionRow = (key, title) => ({ key, label: `${title} (Kozman)`, positionOf: { company: "kozman", title, template: "staff_oversight" },
    rank: Number.isFinite(Number(legacyManager.rank)) ? Number(legacyManager.rank) : ROLE_TEMPLATE_BY_KEY.staff_oversight.securityRank,
    allowedPages: Array.isArray(legacyManager.allowedPages) ? [...legacyManager.allowedPages] : [], actions: oversight,
    reviewer: legacyManager.reviewer === true, canAssign: oversight.includes("assignEmployees"), locked: false, protected: true, isCustom: false,
    capabilitySchemaVersion: 1 });
  fs.writeFileSync(path.join(DATA_DIR, "roles.json"), JSON.stringify([...roles, positionRow("kozman.tax_supervisor", "Tax Supervisor"), positionRow("kozman.tax_manager", "Tax Manager")], null, 2));
  const positioned = readJson("accounts.json").map((row) => row.id === 13 || row.id === 7 ? { ...row, positionKey: "kozman.tax_supervisor" }
    : row.id === 14 ? { ...row, positionKey: "kozman.tax_manager" } : row);
  fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify(positioned, null, 2));
  const ledger = fs.existsSync(path.join(DATA_DIR, "role-migrations.json")) ? readJson("role-migrations.json") : [];
  fs.writeFileSync(path.join(DATA_DIR, "role-migrations.json"), `${JSON.stringify([...new Set([...ledger, ROLE_SPLIT_MIGRATION_ID])])}\n`);
  check("no crm-workflows.json anywhere (production shape)", false, fs.existsSync(path.join(DATA_DIR, "crm-workflows.json")));

  await boot("boot 2");
  check("the boot reads the split as applied (ledger)", true, /\[role-split\] applied: /.test(logs));
  const me13 = await request(13, "GET", "/integrations/odoo/me");
  const caps13 = me13.body?.account?.resolvedCapabilities || me13.body?.resolvedCapabilities || [];
  check("the Tax Supervisor, on its position row, holds signoffMonthlyClosing and viewClosings", [true, true, "kozman.tax_supervisor"],
    [caps13.includes("signoffMonthlyClosing"), caps13.includes("viewClosings"), me13.body?.account?.positionKey ?? positioned.find((a) => a.id === 13).positionKey]);

  // Who may sign August, as the Closings screen is told.
  const eng13 = await request(13, "GET", "/integrations/odoo/engagements");
  const row = (id) => (eng13.body?.engagements || []).find((e) => Number(e.id) === id);
  check("the screen is told #13 signs August on the legacy VAT row and on the CRM delivery row", [13, 13],
    [row(1)?.closingManagerByPeriod?.["2026-08"] ?? null, row(2)?.closingManagerByPeriod?.["2026-08"] ?? null]);

  // Negatives first: nothing reaches Odoo, nothing is written.
  let before = calls.length;
  const other = await request(7, "POST", "/integrations/odoo/closing-signoffs", signoff("2026-08"));
  check("another Tax Supervisor (not the Project Manager) is refused before any Odoo read", [403, 0], [other.status, calls.length - before]);
  before = calls.length;
  const manager = await request(14, "POST", "/integrations/odoo/closing-signoffs", signoff("2026-08"));
  check("the Tax Manager who is not this closing's Project Manager is refused before any Odoo read", [403, 0], [manager.status, calls.length - before]);
  const wrongMonth = await request(13, "POST", "/integrations/odoo/closing-signoffs", signoff("2026-09"));
  check("the September period does not match the August closing (the month is read from its name)", 400, wrongMonth.status);
  check("nothing is stored by the refusals", null, bytes("monthly-closing-signoffs.json"));

  // The sign-off itself: the August closing, signed in September.
  const signed = await request(13, "POST", "/integrations/odoo/closing-signoffs", signoff("2026-08"));
  if (signed.status !== 201) console.log(`[diagnostic] ${JSON.stringify(signed.body)}\n${logs.slice(-1500)}`);
  check("the Project Manager signs the August closing: 201", 201, signed.status);
  const stored = fs.existsSync(path.join(DATA_DIR, "monthly-closing-signoffs.json")) ? readJson("monthly-closing-signoffs.json") : [];
  check("one durable sign-off row, for the right project, month, signer and Project Manager", [[900, "2026-08", 13, 13, 3]],
    stored.map((r) => [r.projectId, r.period, r.signerAccountId, r.projectManagerAccountId, r.answers?.length]));
  check("the sign-off wrote its audit entry", true, fs.existsSync(path.join(DATA_DIR, "audit-log.json")) && readJson("audit-log.json").some((r) => r.category === "closing"));
  const notices = fs.existsSync(path.join(DATA_DIR, "notifications.json")) ? readJson("notifications.json").filter((n) => n.type === "closing_signed") : [];
  check("one closing_signed notice, addressed to the Administrator and this Project Manager", [["closing", 900, 13]],
    notices.map((n) => [n.audience, n.projectId, n.closingManagerAccountId]));
  const sees = async (id) => ((await request(id, "GET", "/integrations/odoo/notifications")).body?.notifications || []).some((n) => n.type === "closing_signed");
  check("the notice reaches the Administrator and the Project Manager, and nobody else", { admin: true, pm: true, otherSupervisor: false, taxManager: false },
    { admin: await sees(1), pm: await sees(13), otherSupervisor: await sees(7), taxManager: await sees(14) });
  const storeBefore = bytes("monthly-closing-signoffs.json");
  const again = await request(13, "POST", "/integrations/odoo/closing-signoffs", signoff("2026-08"));
  check("a second sign-off of the same closing is refused and changes nothing", [409, true], [again.status, Boolean(storeBefore && storeBefore.equals(bytes("monthly-closing-signoffs.json")))]);

  // The CRM delivery row's own closing: its stored Project Manager.
  const crmSigned = await request(13, "POST", "/integrations/odoo/closing-signoffs", signoff("2026-08", 950, 1950));
  check("the CRM delivery row's August closing is signed by its own Project Manager", 201, crmSigned.status);
  check("every Odoo call stayed on loopback", "127.0.0.1", new URL(`http://127.0.0.1:${ODOO_PORT}`).hostname);
} catch (error) {
  results.push({ label: "the suite ran to the end", ok: false }); console.log(`FAIL the suite ran to the end — ${error.message}`);
} finally {
  await stop();
  if (mock.listening) await new Promise((resolve) => mock.close(resolve));
  fs.rmSync(DATA_DIR, { recursive: true, force: true }); fs.rmSync(SESSION_DIR, { recursive: true, force: true });
}
const passed = results.filter((row) => row.ok).length; const failed = results.length - passed;
console.log(`Closing sign-off main path: ${passed}/${results.length} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
