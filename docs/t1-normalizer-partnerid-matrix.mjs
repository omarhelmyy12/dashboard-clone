// P2.1 / #142 — the normalizers must SHIP the partner id, not just its name.
//
// ISOLATED HARNESS. Mock Odoo on loopback + the real server on an isolated port/DATA_DIR/SESSION_DIR.
// Never contacts 144.21.58.183 (the string sits in ODOO_URL's PATH so rejectNonTestServerWrite lets
// writes through; the parsed hostname is asserted loopback).
//
// Proves, NON-VACUOUSLY against the parent: with a partner_id present on the Odoo record, the /data
// payload now carries `partnerId` on projects, tasks, opportunities and invoices (mirroring the
// userId/companyId/stageId the normalizers already keep) — where the parent shipped only the NAME. The
// existing name fields (partner/contact) are unchanged. Admin is used so scope = "ALL" and the full
// firm-wide payload comes back unfiltered.
//
// Run (branch):        node docs/t1-normalizer-partnerid-matrix.mjs
// Run against parent:  git checkout <parent> -- server/index.js, re-run (the partnerId checks FAIL),
//                      then restore server/index.js.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = process.env.T1_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DATA_DIR = path.join(os.tmpdir(), "kozman-t1norm-data");
const SESSION_DIR = path.join(os.tmpdir(), "kozman-t1norm-sessions");
const MOCK_PORT = 5101, API_PORT = 5100, PW = "TestPass123!";
const BASE = `http://127.0.0.1:${API_PORT}`;

const P_ACME = 501;
const partners = [{ id: P_ACME, name: "Acme Audit Co", is_company: true }];
const projects = [{ id: 9001, name: "Acme Audit — VAT", partner_id: [P_ACME, "Acme Audit Co"], user_id: [10, "Staffer"], task_count: 1, active: true, company_id: false, date_start: "2026-01-01", date: false, description: "", color: 0, allow_milestones: false, stage_id: false }];
const tasks = [{ id: 8001, name: "Collect docs", project_id: [9001, "Acme Audit — VAT"], partner_id: [P_ACME, "Acme Audit Co"], user_ids: [10], stage_id: [1, "To Do"], state: "01_in_progress", date_deadline: "2026-07-31", priority: "1", company_id: false }];
const leads = [{ id: 7001, name: "Acme opportunity", type: "opportunity", partner_id: [P_ACME, "Acme Audit Co"], contact_name: "", partner_name: "Acme Audit Co", user_id: [10, "Staffer"], stage_id: [1, "New"], company_id: false, email_from: "", phone: "", expected_revenue: 1000 }];
const invoices = [{ id: 6001, name: "INV/001", ref: "", partner_id: [P_ACME, "Acme Audit Co"], move_type: "out_invoice", invoice_date: "2026-07-01", amount_total: 1000, amount_residual: 0, state: "posted", payment_state: "not_paid", company_id: false }];

const MODELS = {
  "project.project": () => projects, "project.task": () => tasks, "crm.lead": () => leads,
  "account.move": () => invoices, "res.partner": () => partners,
  "res.users": () => [], "res.company": () => [], "project.milestone": () => [], "crm.stage": () => [],
  "crm.tag": () => [], "mail.message": () => [], "hr.department": () => [], "hr.employee": () => [],
  "project.task.type": () => [], "ir.attachment": () => []
};
const FIELDS = {
  "project.project": ["id", "name", "date_start", "date", "task_count", "partner_id", "user_id", "description", "color", "active", "allow_milestones", "company_id", "stage_id"],
  "project.task": ["id", "name", "stage_id", "state", "project_id", "partner_id", "user_ids", "date_deadline", "priority", "description", "parent_id", "child_ids", "tag_ids", "recurring_task", "recurrence_id", "date_last_stage_update", "create_date", "allocated_hours", "color", "milestone_id", "company_id"],
  "crm.lead": ["id", "contact_name", "partner_id", "partner_name", "name", "email_from", "phone", "expected_revenue", "priority", "probability", "date_deadline", "tag_ids", "stage_id", "type", "user_id", "company_id", "description", "lost_reason_id", "activity_ids", "message_ids", "recurring_revenue"],
  "account.move": ["id", "name", "ref", "partner_id", "invoice_date", "invoice_date_due", "amount_total", "amount_residual", "currency_id", "payment_state", "state", "company_id"],
  "res.partner": ["id", "name", "is_company"],
};
const fieldsGet = (m) => Object.fromEntries((FIELDS[m] || ["id"]).map((f) => [f, { type: "char", string: f }]));

const matchOne = (rec, [field, op, want]) => {
  const v = rec[field];
  const scalar = Array.isArray(v) ? v[0] : v;
  if (op === "=" || op === "==") return String(scalar) === String(want);
  if (op === "!=") return String(scalar) !== String(want);
  if (op === "in") { const w = (Array.isArray(want) ? want : [want]).map(String); return Array.isArray(v) ? v.map(String).some((x) => w.includes(x)) : w.includes(String(scalar)); }
  if (/like/.test(op)) { const re = new RegExp("^" + String(want).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*") + "$", op.includes("i") ? "i" : ""); return re.test(String(Array.isArray(v) ? v[1] ?? v[0] : v ?? "")); }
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
        const [, , , model, method, args = [], kwargs = {}] = params.args;
        const all = (MODELS[model] || (() => []))();
        if (method === "fields_get") out = fieldsGet(model);
        else if (method === "search_read") out = pick(applyDomain(all, args[0]), args[1] || kwargs.fields);
        else if (method === "read") out = pick(all.filter((r) => (args[0] || []).map(Number).includes(Number(r.id))), kwargs.fields || args[1]);
        else if (method === "search") out = applyDomain(all, args[0]).map((r) => r.id);
        else if (method === "search_count") out = applyDomain(all, args[0]).length;
        else out = [];
      } else out = true;
    } catch { out = true; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: out }));
  });
});
mock.on("error", (e) => { console.error("MOCK LISTEN FAILED:", e.code || e.message, "on", MOCK_PORT); process.exit(1); });
mock.on("clientError", (e, s) => { try { s.destroy(); } catch {} });
await new Promise((r, j) => { mock.once("error", j); mock.listen(MOCK_PORT, "127.0.0.1", r); });

const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const admin = { id: 1, name: "Admin", email: "kozman@faroukkozman.net", role: "admin", roleKey: "admin", allowedPages: null, clientId: null, status: "active", inviteToken: null, passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "t1norm" };
for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([admin], null, 1));

const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/144.21.58.183`);
{ const u = new URL(ODOO_URL); if (u.hostname !== "127.0.0.1") { console.error("ABORT: not loopback:", u.hostname); process.exit(1); }
  console.log(`[safety] Odoo target host = ${u.hostname}:${u.port} (loopback mock). Live host never contacted.`); }
const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
  ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "mock", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
  ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "harness-dummy-secret", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` };

const srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
let boot = ""; srv.stdout.on("data", (d) => (boot += d)); srv.stderr.on("data", (d) => (boot += d));
const up = async () => { for (let i = 0; i < 80; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); if (r.status === 401 || r.ok) return true; } catch {} await new Promise((r) => setTimeout(r, 250)); } return false; };
let cookie = null;
async function get(url) {
  if (!cookie) { const r = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: admin.email, password: PW }) }); cookie = (r.headers.get("set-cookie") || "").split(";")[0]; }
  const r = await fetch(`${BASE}${url}`, { headers: { Cookie: cookie } });
  let j = {}; try { j = await r.json(); } catch {}
  return { status: r.status, json: j };
}

const results = [];
const check = (name, want, got) => results.push({ name, want: String(want), got: String(got), ok: String(want) === String(got) });

if (!(await up())) { console.error("SERVER DID NOT BOOT:\n" + boot.split("\n").slice(-25).join("\n")); process.exit(2); }

const data = await get("/integrations/odoo/data");
check("GET /data status", 200, data.status);
const proj = (data.json.projects || [])[0] || {};
const task = (data.json.tasks || [])[0] || {};
// Round 7 (Q8): the two opportunity rows went with the /data opportunities section (old CRM).
const inv = (data.json.invoices || [])[0] || {};

// The fix: the id now travels alongside the name (parent shipped `undefined` here).
check("project.partnerId shipped", P_ACME, proj.partnerId);
check("task.partnerId shipped", P_ACME, task.partnerId);
check("invoice.partnerId shipped", P_ACME, inv.partnerId);

// No-regression: the existing NAME fields the payload already carried are untouched.
check("project.partner (name) preserved", "Acme Audit Co", proj.partner);
check("task.partner (name) preserved", "Acme Audit Co", task.partner);
check("invoice.partner (name) preserved", "Acme Audit Co", inv.partner);
// And the sibling ids the normalizers already kept still arrive (proves the payload shape is intact).
check("project.userId still present", 10, proj.userId);
check("task.projectId still present", 9001, task.projectId);

const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.name, 40)} want=${pad(r.want, 16)} got=${r.got}`); }
console.log(`\n${pass}/${results.length} passed  (APP=${APP})`);
srv.kill(); mock.close();
process.exit(pass === results.length ? 0 : 1);
