// 9.3 — the two refusals on DELETE /attachments/:id, with REAL non-privileged sessions.
//
// The archive-not-destroy behaviour and the completed-task refusal were verified against the live demo
// server. This harness covers the one case that needs a session the operator does not hold: an
// UNPRIVILEGED ASSIGNEE. `rejectUnlessMayDeleteEvidence` gates on `assignEmployees`, so an employee is
// refused even on a task assigned to them — "Being assigned the work is not enough."
//
// Loopback mock + the real server. Never contacts 144.21.58.183 — the host string sits in ODOO_URL's
// PATH so writes are permitted, and the parsed hostname is asserted loopback.
//
// Run: node docs/evidence-delete-matrix.mjs
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = process.env.E9_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DATA_DIR = path.join(os.tmpdir(), "kozman-e93-data");
const SESSION_DIR = path.join(os.tmpdir(), "kozman-e93-sessions");
const MOCK_PORT = Number(process.env.E9_MOCK_PORT || 5151);
const API_PORT = Number(process.env.E9_API_PORT || 5150);
const PW = "TestPass123!";
const BASE = `http://127.0.0.1:${API_PORT}`;
const TASK_OPEN = 8001, ATT = 900, EMP_UID = 10;

const tasks = [{ id: TASK_OPEN, name: "Open task", project_id: [9001, "Acme — VAT"], user_ids: [EMP_UID],
  stage_id: [1, "Data Collection"], state: "01_in_progress", partner_id: false, date_deadline: false,
  priority: "0", description: "", parent_id: false, child_ids: [], tag_ids: [], recurring_task: false,
  recurrence_id: false, date_last_stage_update: false, create_date: "2026-07-01 00:00:00",
  allocated_hours: 0, color: 0, milestone_id: false, company_id: false }];
const projects = [{ id: 9001, name: "Acme — VAT", partner_id: false, user_id: [99, "Owner"], task_count: 1,
  active: true, company_id: false, date_start: false, date: false, description: "", color: 0,
  allow_milestones: false, stage_id: false }];
const attachments = [{ id: ATT, name: "evidence.txt", res_model: "project.task", res_id: TASK_OPEN,
  description: "", create_uid: [2, "api"], create_date: "2026-07-29 00:00:00", file_size: 12,
  mimetype: "text/plain", datas: "ZXZpZGVuY2U=" }];
const users = [{ id: EMP_UID, name: "Emp", login: "emp@example.test", partner_id: [EMP_UID, "Emp"] }];

const MODELS = { "project.task": () => tasks, "project.project": () => projects,
  "ir.attachment": () => attachments, "res.users": () => users, "mail.message": () => [],
  "crm.lead": () => [], "res.partner": () => [], "res.company": () => [], "project.milestone": () => [],
  "crm.stage": () => [], "crm.tag": () => [], "hr.department": () => [], "hr.employee": () => [],
  "project.task.type": () => [], "account.move": () => [], "ir.model.data": () => [] };
const norm = (v) => (Array.isArray(v) ? v[0] : v);
const matchOne = (r, [f, op, want]) => {
  const v = r[f], s = norm(v);
  if (op === "=" || op === "==") return String(s) === String(want);
  if (op === "!=") return String(s) !== String(want);
  if (op === "in") { const w = (Array.isArray(want) ? want : [want]).map(String);
    return Array.isArray(v) && !["stage_id", "project_id", "partner_id"].includes(f) ? v.map(String).some((x) => w.includes(x)) : w.includes(String(s)); }
  if (/like/i.test(op)) return String(v ?? "").toLowerCase().includes(String(want).replace(/%/g, "").toLowerCase());
  return true;
};
const applyDomain = (rows, d) => (!Array.isArray(d) || !d.length ? rows : rows.filter((r) => d.every((c) => (Array.isArray(c) ? matchOne(r, c) : true))));
const pick = (rows, f) => rows.map((r) => { const o = { id: r.id }; for (const x of f || []) if (x !== "id") o[x] = r[x] ?? false; return o; });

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
        if (method === "fields_get") { const k = {}; for (const r of all) Object.keys(r).forEach((x) => (k[x] = { type: "char", string: x })); out = k; }
        else if (method === "check_object_reference") out = ["mail.message.subtype", 11];
        else if (method === "search_read") out = pick(applyDomain(all, args[0]), kwargs.fields || args[1]);
        else if (method === "read") out = pick(all.filter((r) => (args[0] || []).map(Number).includes(Number(r.id))), kwargs.fields || args[1]);
        else if (method === "search") out = applyDomain(all, args[0]).map((r) => r.id);
        else if (method === "search_count") out = applyDomain(all, args[0]).length;
        else if (method === "write") { const ids = (args[0] || []).map(Number);
          for (const r of all) if (ids.includes(Number(r.id))) Object.assign(r, args[1] || {}); out = true; }
        else if (method === "message_post") out = [1];
        else out = [];
      } else out = true;
    } catch { out = true; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: out }));
  });
});
mock.on("error", (e) => { console.error("MOCK LISTEN FAILED:", e.code || e.message, MOCK_PORT); process.exit(1); });
await new Promise((r, j) => { mock.once("error", j); mock.listen(MOCK_PORT, "127.0.0.1", r); });

const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const mk = (id, name, email, roleKey, role) => ({ id, name, email, role, roleKey, allowedPages: null, clientId: null,
  status: "active", inviteToken: null, inviteIssuedAt: null, passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "e93" });
// "Emp" matches res.users id 10 by NAME, so odooUserIdForAccount resolves them to the task's assignee.
const accounts = [mk(1, "Admin", "admin@example.test", "admin", "Administrator"), mk(2, "Emp", "emp@example.test", "employee", "Employee")];
for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify(accounts, null, 1));

const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/144.21.58.183`);
{ const u = new URL(ODOO_URL); if (u.hostname !== "127.0.0.1") { console.error("ABORT: not loopback:", u.hostname); process.exit(1); }
  console.log(`[safety] Odoo target host = ${u.hostname}:${u.port} (loopback mock). Live host never contacted.`); }
const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
  ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "mock", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
  ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "harness-dummy", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` };

const srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
let logs = ""; srv.stdout.on("data", (d) => (logs += d)); srv.stderr.on("data", (d) => (logs += d));
const up = async () => { for (let i = 0; i < 80; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); if (r.status === 401 || r.ok) return true; } catch {} await new Promise((r) => setTimeout(r, 250)); } return false; };
const signIn = async (email) => { const r = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: PW }) });
  const c = (r.headers.get("set-cookie") || "").split(";")[0]; if (!c) throw new Error("no cookie " + email); return c; };
const del = async (id, cookie) => { const r = await fetch(`${BASE}/integrations/odoo/attachments/${id}`, { method: "DELETE", headers: { Cookie: cookie } });
  let j = {}; try { j = await r.json(); } catch {} return { status: r.status, json: j }; };

const results = [];
const check = (n, want, got, note = "") => results.push({ n, want: String(want), got: String(got), ok: String(want) === String(got), note });
if (!(await up())) { console.error("SERVER DID NOT BOOT:\n" + logs.split("\n").slice(-25).join("\n")); process.exit(2); }
const EMP = await signIn("emp@example.test");

// PRECONDITION: the employee really IS an assignee — otherwise the refusal proves nothing.
check("PRECONDITION employee is the assignee", true, tasks[0].user_ids.includes(EMP_UID), `task user_ids=${JSON.stringify(tasks[0].user_ids)}`);

const refused = await del(ATT, EMP);
check("assignee WITHOUT assignEmployees refused", 403, refused.status, refused.json.error || "");
check("refusal names the reason", true, /Being assigned the work is not enough/i.test(refused.json.error || ""), (refused.json.error || "").slice(0, 60));
// and nothing was mutated — the attachment is still attached
check("attachment NOT detached by the refusal", TASK_OPEN, attachments[0].res_id, "res_id unchanged => no mutation");
check("no archive marker written", false, /KZARCH/.test(String(attachments[0].description || "")), "");

const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.n, 44)} want=${pad(r.want, 8)} got=${pad(r.got, 8)} ${r.note}`); }
console.log(`\n${pass}/${results.length} passed  (APP=${APP}, node ${process.version})`);
srv.kill(); mock.close();
process.exit(pass === results.length ? 0 : 1);
