// T1.2b — client /data scoping. THE headline property is CROSS-TENANT ISOLATION: a client sees their
// own company's projects/tasks (including projects owned by a CONTACT of the company) and ZERO of any
// other client's, with financials/CRM/roster/staff withheld entirely.
//
// ISOLATED HARNESS. Mock Odoo on loopback + real server on isolated port/DATA_DIR/SESSION_DIR. Never
// contacts 144.21.58.183 (string in ODOO_URL PATH; hostname asserted loopback).
//
// Non-vacuity: on the parent a client gets the withheld-EMPTY payload, so "client A sees A's projects"
// FAILS there. Run against parent: git checkout <parent> -- server/index.js, re-run, then restore.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = process.env.T1_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DATA_DIR = path.join(os.tmpdir(), "kozman-t1portal-data");
const SESSION_DIR = path.join(os.tmpdir(), "kozman-t1portal-sessions");
const MOCK_PORT = 5103, API_PORT = 5102, PW = "TestPass123!";
const BASE = `http://127.0.0.1:${API_PORT}`;

// Two client companies. Acme (A=501) with a CONTACT (601) under it; Borealis (B=502).
const A = 501, B = 502, A_CONTACT = 601;
const partners = [
  { id: A, name: "Acme Audit Co", is_company: true, parent_id: false, commercial_partner_id: [A, "Acme Audit Co"] },
  { id: B, name: "Borealis Group", is_company: true, parent_id: false, commercial_partner_id: [B, "Borealis Group"] },
  { id: A_CONTACT, name: "Jane at Acme", is_company: false, parent_id: [A, "Acme Audit Co"], commercial_partner_id: [A, "Acme Audit Co"] },
];
// P1 owned by Acme COMPANY; P2 owned by an Acme CONTACT (must still count as Acme's); P3 owned by Borealis.
const projects = [
  { id: 9001, name: "Acme — VAT", partner_id: [A, "Acme Audit Co"], user_id: [10, "Staffer"], task_count: 1, active: true, company_id: false },
  { id: 9002, name: "Acme — Payroll", partner_id: [A_CONTACT, "Jane at Acme"], user_id: [10, "Staffer"], task_count: 1, active: true, company_id: false },
  { id: 9003, name: "Borealis — Audit", partner_id: [B, "Borealis Group"], user_id: [11, "Other"], task_count: 1, active: true, company_id: false },
];
const tasks = [
  { id: 8001, name: "Acme doc collection", project_id: [9001, "Acme — VAT"], partner_id: false, user_ids: [10], stage_id: [1, "Data & Documents Collection"], state: "01_in_progress", date_deadline: "2026-07-31" },
  { id: 8002, name: "Acme payroll task", project_id: [9002, "Acme — Payroll"], partner_id: false, user_ids: [10], stage_id: [1, "Data & Documents Collection"], state: "01_in_progress", date_deadline: "2026-07-31" },
  { id: 8003, name: "Borealis task", project_id: [9003, "Borealis — Audit"], partner_id: false, user_ids: [11], stage_id: [1, "Data & Documents Collection"], state: "01_in_progress", date_deadline: "2026-07-31" },
];
const milestones = [
  { id: 7001, name: "Acme — 2026-07", project_id: [9001, "Acme — VAT"], is_reached: false, reached_date: false },
  { id: 7003, name: "Borealis — 2026-07", project_id: [9003, "Borealis — Audit"], is_reached: false, reached_date: false },
];
const stages = [{ id: 1, name: "Data & Documents Collection", sequence: 1 }, { id: 2, name: "Prepare", sequence: 2 }];
const invoices = [{ id: 6001, name: "INV/A", partner_id: [A, "Acme Audit Co"], move_type: "out_invoice", amount_total: 100, state: "posted" }]; // must be WITHHELD from clients
const leads = [{ id: 5001, name: "Acme opp", type: "opportunity", partner_id: [A, "Acme Audit Co"], stage_id: [1, "New"] }]; // must be WITHHELD

const MODELS = {
  "res.partner": () => partners, "project.project": () => projects, "project.task": () => tasks,
  "project.milestone": () => milestones, "project.task.type": () => stages, "account.move": () => invoices,
  "crm.lead": () => leads, "res.users": () => [], "res.company": () => [], "crm.stage": () => [],
  "crm.tag": () => [], "mail.message": () => [], "hr.department": () => [], "hr.employee": () => [], "ir.attachment": () => []
};
const FIELDS = {
  "res.partner": ["id", "name", "is_company", "parent_id", "commercial_partner_id", "company_id", "customer_rank", "supplier_rank", "email", "phone", "company_type"],
  "project.project": ["id", "name", "date_start", "date", "task_count", "partner_id", "user_id", "description", "color", "active", "allow_milestones", "company_id", "stage_id"],
  "project.task": ["id", "name", "stage_id", "state", "project_id", "partner_id", "user_ids", "date_deadline", "priority", "description", "parent_id", "child_ids", "tag_ids", "recurring_task", "recurrence_id", "date_last_stage_update", "create_date", "allocated_hours", "color", "milestone_id", "company_id"],
  "project.milestone": ["id", "name", "project_id", "is_reached", "reached_date", "deadline", "task_ids", "sequence"],
  "project.task.type": ["id", "name", "sequence"],
  "account.move": ["id", "name", "ref", "partner_id", "invoice_date", "invoice_date_due", "amount_total", "amount_residual", "currency_id", "payment_state", "state", "company_id", "move_type"],
  "crm.lead": ["id", "contact_name", "partner_id", "partner_name", "name", "stage_id", "type", "user_id", "company_id"],
};
const fieldsGet = (m) => Object.fromEntries((FIELDS[m] || ["id"]).map((f) => [f, { type: "char", string: f }]));
const matchOne = (rec, [field, op, want]) => {
  const v = rec[field]; const scalar = Array.isArray(v) ? v[0] : v;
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
mock.on("error", (e) => { console.error("MOCK LISTEN FAILED:", e.code || e.message); process.exit(1); });
mock.on("clientError", (e, s) => { try { s.destroy(); } catch {} });
await new Promise((r, j) => { mock.once("error", j); mock.listen(MOCK_PORT, "127.0.0.1", r); });

const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const mk = (id, name, email, roleKey, extra = {}) => ({ id, name, email, role: roleKey, roleKey, allowedPages: null, clientId: null, status: "active", inviteToken: null, passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "t1portal", ...extra });
const EM = { admin: "kozman@faroukkozman.net", cA: "a@client.test", cB: "b@client.test", cNone: "none@client.test" };
const accounts = [
  mk(1, "Admin", EM.admin, "admin"),
  mk(2, "Client A", EM.cA, "client", { clientId: A }),
  mk(3, "Client B", EM.cB, "client", { clientId: B }),
  mk(4, "Client None", EM.cNone, "client"),
];
for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify(accounts, null, 1));

const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/144.21.58.183`);
{ const u = new URL(ODOO_URL); if (u.hostname !== "127.0.0.1") { console.error("ABORT: not loopback:", u.hostname); process.exit(1); }
  console.log(`[safety] Odoo target host = ${u.hostname}:${u.port} (loopback mock). Live host never contacted.`); }
const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
  ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "mock", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "harness-dummy-secret", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` };
const srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
let boot = ""; srv.stdout.on("data", (d) => (boot += d)); srv.stderr.on("data", (d) => (boot += d));
const up = async () => { for (let i = 0; i < 80; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); if (r.status === 401 || r.ok) return true; } catch {} await new Promise((r) => setTimeout(r, 250)); } return false; };
const jars = {};
async function data(email) {
  if (!jars[email]) { const r = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: PW }) }); jars[email] = (r.headers.get("set-cookie") || "").split(";")[0]; }
  const r = await fetch(`${BASE}/integrations/odoo/data`, { headers: { Cookie: jars[email] } });
  let j = {}; try { j = await r.json(); } catch {}
  return { status: r.status, json: j };
}
const results = [];
const check = (name, want, got) => results.push({ name, want: String(want), got: String(got), ok: String(want) === String(got) });
const ids = (arr) => (arr || []).map((x) => Number(x.id)).sort((a, b) => a - b).join(",");

if (!(await up())) { console.error("SERVER DID NOT BOOT:\n" + boot.split("\n").slice(-25).join("\n")); process.exit(2); }

// ── Client A ──
{
  const d = (await data(EM.cA)).json;
  check("A: scoped=client", "client", d.scoped);
  check("A: projects = own (company + contact-owned), NOT Borealis", "9001,9002", ids(d.projects)); // parent: "" (withheld)
  check("A: tasks = only own projects'", "8001,8002", ids(d.tasks));
  check("A: milestones = only own", "7001", ids(d.milestones));
  // CROSS-TENANT: no Borealis row anywhere.
  const leaked = [...(d.projects || []), ...(d.tasks || []), ...(d.milestones || [])].some((r) => Number(r.partnerId) === B || [9003, 8003, 7003].includes(Number(r.id)));
  check("A: ZERO Borealis rows leaked", false, leaked);
  // WITHHELD sections.
  check("A: invoices withheld", 0, (d.invoices || []).length);
  check("A: opportunities withheld", 0, (d.opportunities || []).length);
  check("A: contacts (roster) withheld", 0, (d.contacts || []).length);
  check("A: users (staff) withheld", 0, (d.users || []).length);
  // CHANGED BY T1.6-a (deliberately, not to make a test pass). This asserted taskStages was shipped "for
  // the stage labels" — but the portal never read it: PortalView orders its timeline from the task rows'
  // own `stage`, and odooData.taskStages feeds only two staff surfaces (the task panel's Admin-edits
  // stage picker at App.jsx:3173 and staff quick-task creation at App.jsx:2136), both unreachable from
  // the portal. Meanwhile fetchOdooTaskStages reads project.task.type FIRM-WIDE with no domain, so this
  // was the one array in the client payload that was never tenant-scoped — every client received the
  // firm's whole workflow vocabulary, including stage names belonging to other clients' engagements.
  // It is now withheld, and not even fetched on the client path.
  check("A: taskStages WITHHELD (firm-wide, and the portal reads stage names off the tasks)", 0, (d.taskStages || []).length);
  check("A: ...and stage labels still arrive on the task rows", true, (d.tasks || []).every((t) => typeof t.stage === "string"));
}
// ── Client B (isolation the other direction) ──
{
  const d = (await data(EM.cB)).json;
  check("B: projects = only Borealis", "9003", ids(d.projects));
  check("B: tasks = only Borealis", "8003", ids(d.tasks));
  const leakedA = [...(d.projects || []), ...(d.tasks || [])].some((r) => [9001, 9002, 8001, 8002].includes(Number(r.id)));
  check("B: ZERO Acme rows leaked", false, leakedA);
}
// ── Client with NO clientId (fail closed) ──
{
  const d = (await data(EM.cNone)).json;
  check("none: scoped=client-withheld", "client-withheld", d.scoped);
  check("none: projects empty (fail closed)", 0, (d.projects || []).length);
}
// ── Staff path unaffected (admin sees firm-wide) ──
{
  const d = (await data(EM.admin)).json;
  check("admin: sees ALL projects (staff path intact)", "9001,9002,9003", ids(d.projects));
  check("admin: sees invoices (not client-withheld)", 1, (d.invoices || []).length);
}

const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.name, 52)} want=${pad(r.want, 12)} got=${r.got}`); }
console.log(`\n${pass}/${results.length} passed  (APP=${APP})`);
srv.kill(); mock.close();
process.exit(pass === results.length ? 0 : 1);
