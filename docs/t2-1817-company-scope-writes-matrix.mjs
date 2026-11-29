// 1817 — A WRITE CHECKS COMPANY SCOPE BEFORE IT ACTS, AT THE THREE SHORT-CIRCUIT SITES. callerMayEditTask and
// callerMayEditEngagement answered a firm-wide account "yes" on their first line, and rejectUnlessMayEditMilestone
// did so after the project check had said no, so a firm-wide account of one company could change the other
// company's task, milestone or engagement that its own read refuses. The pass is now company-scoped
// (server/index.js firmWidePassesCompanyScope): the write is refused exactly where the read is.
//
// ISOLATED HARNESS: a loopback Odoo mock with two companies (1 = FirmOne, standing for the first firm; 2 = FirmTwo, the second), the real server on free
// ports, a temp data folder, made-up accounts. The mock records every write, so a refusal is also "zero mutations".
//
// Rows: TASK (PATCH /tasks/:id), MILESTONE (POST /milestones/:id/close), ENGAGEMENT (DELETE and PUT
// /engagements/:id), each for a FirmTwo firm-wide account on FirmOne records (refused, with the read refused too),
// the FirmOne firm-wide account and the FirmOne project owner on FirmOne records (unchanged), the reverse direction,
// the Administrator carrying a company (unchanged: both companies), and a firm-wide account with no company
// (unchanged: nothing to scope by).
//
// Run: node docs/t2-1817-company-scope-writes-matrix.mjs            (T2CS_APP=<tree> grades another tree)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(process.env.T2CS_APP || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const PW = "Harness-Scope-2026!";
const results = [];
const check = (n, want, got, note = "") => results.push({ n, want: JSON.stringify(want), got: JSON.stringify(got), ok: JSON.stringify(want) === JSON.stringify(got), note });

// ── Odoo fixture: two companies, one project, task and milestone each, and a task with no project ──────────────
const C1 = 1, C2 = 2;
const K = [C1, "FirmOne Test Co"], B = [C2, "FirmTwo Test Co"];
const users = [
  { id: 101, name: "FirmOne Owner", login: "owner@t2cs.example.test", active: true, company_id: K, company_ids: [C1] },
  { id: 202, name: "FirmTwo Owner", login: "bowner@t2cs.example.test", active: true, company_id: B, company_ids: [C2] },
];
const MODELS = {
  "res.company": [{ id: C1, name: K[1], partner_id: [C1, K[1]] }, { id: C2, name: B[1], partner_id: [C2, B[1]] }],
  "res.partner": [{ id: 11, name: "FirmOne Test Client", is_company: true, company_id: K }, { id: 22, name: "FirmTwo Test Client", is_company: true, company_id: B }],
  "res.users": users,
  "project.project": [
    { id: 1001, name: "FIRMONE TEST PROJECT", active: true, company_id: K, partner_id: [11, "FirmOne Test Client"], user_id: [101, "FirmOne Owner"] },
    { id: 2002, name: "FIRMTWO TEST PROJECT", active: true, company_id: B, partner_id: [22, "FirmTwo Test Client"], user_id: [202, "FirmTwo Owner"] },
  ],
  "project.task": [
    { id: 5001, name: "firmone task", active: true, project_id: [1001, "FIRMONE TEST PROJECT"], company_id: K, stage_id: [1, "New"], user_ids: [], date_deadline: false, priority: "0", state: "01_in_progress" },
    { id: 6002, name: "firmtwo task", active: true, project_id: [2002, "FIRMTWO TEST PROJECT"], company_id: B, stage_id: [1, "New"], user_ids: [], date_deadline: false, priority: "0", state: "01_in_progress" },
    { id: 7003, name: "task with no project", active: true, project_id: false, company_id: K, stage_id: false, user_ids: [], date_deadline: false, priority: "0", state: "01_in_progress" },
  ],
  "project.milestone": [
    { id: 9001, name: "FirmOne closing", project_id: [1001, "FIRMONE TEST PROJECT"], is_reached: false, reached_date: false },
    { id: 9002, name: "FirmTwo closing", project_id: [2002, "FIRMTWO TEST PROJECT"], is_reached: false, reached_date: false },
  ],
};
const mutations = []; const mockErrors = [];
const applyDomain = (rows, domain) => (!Array.isArray(domain) ? rows : rows.filter((r) => domain.every((cl) => {
  if (!Array.isArray(cl) || cl.length !== 3) return true;
  const [f, op, v] = cl; let actual = r[f]; if (Array.isArray(actual)) actual = actual[0];
  if (op === "=") return String(actual) === String(v);
  if (op === "!=") return String(actual) !== String(v);
  if (op === "in") return (Array.isArray(r[f]) && f.endsWith("_ids") ? r[f] : [actual]).some((x) => (v || []).map(String).includes(String(x)));
  if (op === "not in") return !(v || []).map(String).includes(String(actual));
  if (op === "=ilike" || op === "ilike") return String(actual ?? "").toLowerCase() === String(v).split("\\").join("").toLowerCase();
  throw new Error(`mock: unimplemented operator ${JSON.stringify(op)} on ${f}`);
})));
const pick = (rows, fields) => (!fields || !fields.length ? rows : rows.map((r) => { const o = { id: r.id }; for (const f of fields) if (f in r) o[f] = r[f]; return o; }));
const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    let out = null;
    try {
      const { params } = JSON.parse(body || "{}");
      if (params?.service === "common") out = 2;
      else if (params?.service === "object") {
        const [, , , model, method, args = [], kwargs = {}] = params.args;
        const all = MODELS[model] || [];
        if (method === "search_read") out = pick(applyDomain(all, args[0]), args[1] || kwargs.fields);
        else if (method === "read") out = pick(all.filter((r) => (args[0] || []).map(Number).includes(Number(r.id))), kwargs.fields || args[1]);
        else if (method === "search") out = applyDomain(all, args[0]).map((r) => r.id);
        else if (method === "search_count") out = applyDomain(all, args[0]).length;
        else if (method === "fields_get") { out = {}; for (const row of all) for (const k of Object.keys(row)) out[k] = { type: Array.isArray(row[k]) ? "many2one" : "char", string: k }; }
        else if (["write", "unlink", "create", "message_post"].includes(method)) { mutations.push({ model, method, ids: args[0] }); out = method === "create" ? 990000 + mutations.length : true; }
        else out = [];
      } else out = true;
    } catch (e) {
      mockErrors.push(String(e?.message || e));
      res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { message: String(e?.message || e) } })); return;
    }
    res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: out }));
  });
});
const listen = (srv) => new Promise((resolve, reject) => { srv.once("error", reject); srv.listen(0, "127.0.0.1", () => resolve(srv.address().port)); });
const MOCK_PORT = await listen(mock);
const probe = http.createServer(); const API_PORT = await listen(probe); await new Promise((r) => probe.close(r));
const BASE = `http://127.0.0.1:${API_PORT}`;

// ── accounts and engagements ───────────────────────────────────────────────────────────────────────────────────
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "t2cs-"));
const DATA_DIR = path.join(ROOT, "data"), SESSION_DIR = path.join(ROOT, "sessions");
for (const d of [DATA_DIR, SESSION_DIR]) fs.mkdirSync(d, { recursive: true });
const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const mk = (id, name, email, roleKey, roleTemplateKey, companyId) => ({ id, name, email, role: name, roleKey, roleTemplateKey, allowedPages: null, clientId: null,
  companyId, status: "active", createdAt: new Date().toISOString(), invitedBy: "t2cs", passwordHash: hash(PW) });
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([
  mk(1, "Harness Administrator", "admin@t2cs.example.test", "admin", "administrator", C1), // carries a company: must still reach both
  mk(2, "FirmOne Lead", "klead@t2cs.example.test", "ceo", "company_ceo", C1),
  mk(3, "FirmTwo Lead", "blead@t2cs.example.test", "ceo", "company_ceo", C2),
  mk(4, "Unscoped Lead", "ulead@t2cs.example.test", "ceo", "company_ceo", null),
  mk(5, "FirmOne Owner", "owner@t2cs.example.test", "manager", "staff_oversight", C1),
], null, 1));
const eng = (id, clientName, clientId, projectId) => ({ id, leadId: null, clientName, clientId, service: "VAT Return", managerId: null, companyId: null, type: "retainer",
  cadence: "monthly", termStart: null, durationMonths: 12, durationConfirmed: false, ongoing: false, closingOffsetDays: 7, projectId, generatedPeriods: [],
  status: "paused", createdAt: new Date().toISOString(), lastRun: null });
fs.writeFileSync(path.join(DATA_DIR, "engagements.json"), JSON.stringify([eng(1, "FirmOne Test Client", 11, 1001), eng(2, "FirmTwo Test Client", 22, 2002), eng(3, "FirmTwo Test Client", 22, 2002)], null, 1));

const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), PORT: String(API_PORT), NODE_ENV: "development",
  DOTENV_CONFIG_PATH: path.join(ROOT, "absent.env"), ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}`), ODOO_DB: "kozmandb",
  ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock", ADMIN_EMAIL: "", ADMIN_PASSWORD: "", AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false",
  SESSION_SECRET: "t2cs-harness-not-a-real-secret-000000",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "common", AZURE_CLIENT_SECRET: "t2cs-synthetic", AZURE_REDIRECT_URI: `${BASE}/auth/callback` };
for (const k of Object.keys(env)) if (/^SMTP_/.test(k)) delete env[k];
const srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
let logs = ""; srv.stdout.on("data", (d) => (logs += d)); srv.stderr.on("data", (d) => (logs += d));
const stop = async () => { try { srv.kill(); } catch {} await new Promise((r) => mock.close(r)); fs.rmSync(ROOT, { recursive: true, force: true }); };
let up = false;
for (let i = 0; i < 120 && !up; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); up = r.status === 401 || r.ok; } catch {} if (!up) await new Promise((r) => setTimeout(r, 250)); }
if (!up) { console.error("COULD NOT LOOK: the server did not boot\n" + logs.split("\n").slice(-20).join("\n")); await stop(); process.exit(2); }

const signIn = async (email) => {
  const r = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: PW }) });
  const cookie = (r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get("set-cookie")]).filter(Boolean).map((c) => String(c).split(";")[0]).join("; ");
  if (r.status !== 200 || !cookie) throw new Error(`sign-in for ${email} returned ${r.status}`);
  return cookie;
};
const call = async (cookie, method, p, body) => {
  const r = await fetch(`${BASE}${p}`, { method, headers: { "Content-Type": "application/json", Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = {}; try { j = await r.json(); } catch {} return { status: r.status, json: j };
};
const writesTo = (model, id) => mutations.filter((m) => m.model === model && (m.ids || []).map(Number).includes(id)).length;
const rowIds = () => JSON.parse(fs.readFileSync(path.join(DATA_DIR, "engagements.json"), "utf8")).map((e) => e.id);

try {
  const S = { admin: await signIn("admin@t2cs.example.test"), klead: await signIn("klead@t2cs.example.test"), blead: await signIn("blead@t2cs.example.test"),
    ulead: await signIn("ulead@t2cs.example.test"), owner: await signIn("owner@t2cs.example.test") };
  const patch = (who, id) => call(S[who], "PATCH", `/integrations/odoo/tasks/${id}`, { deadline: "2026-12-31" });
  const read = async (who, id) => (await call(S[who], "GET", `/integrations/odoo/tasks/${id}/evidence`)).status;

  // ── TASK ─────────────────────────────────────────────────────────────────────────────────────────────────────
  let before = writesTo("project.task", 5001);
  const t1 = await patch("blead", 5001);
  check("TASK a FirmTwo account patching a FirmOne task gets 403", 403, t1.status, String(t1.json.error || ""));
  check("TASK   ...exactly as its read of that task is refused", 403, await read("blead", 5001));
  check("TASK   ...and Odoo received no write", before, writesTo("project.task", 5001));
  before = writesTo("project.task", 5001);
  const t2 = await patch("klead", 5001);
  check("TASK same company: the FirmOne firm-wide account patches its task (unchanged)", [200, before + 1], [t2.status, writesTo("project.task", 5001)], String(t2.json.error || ""));
  const t3 = await patch("owner", 5001);
  check("TASK same company: the FirmOne project owner patches its task (unchanged)", 200, t3.status, String(t3.json.error || ""));
  const t4 = await patch("klead", 6002);
  check("TASK the reverse: a FirmOne account patching a FirmTwo task gets 403, as its read", [403, 403], [t4.status, await read("klead", 6002)]);
  const t5 = await patch("admin", 6002);
  check("TASK the Administrator (carrying company 1) patches a FirmTwo task (unchanged)", 200, t5.status, String(t5.json.error || ""));
  const t6 = await patch("ulead", 6002);
  check("TASK a firm-wide account with no company is not company-scoped (unchanged)", 200, t6.status, String(t6.json.error || ""));
  const t7 = await patch("klead", 7003);
  check("TASK a task with no project is refused to a company-scoped firm-wide account, as its read", [403, 403], [t7.status, await read("klead", 7003)]);

  // ── MILESTONE ────────────────────────────────────────────────────────────────────────────────────────────────
  before = writesTo("project.milestone", 9001);
  const m1 = await call(S.blead, "POST", "/integrations/odoo/milestones/9001/close", {});
  check("MILESTONE a FirmTwo account closing a FirmOne milestone gets 403, no write", [403, before], [m1.status, writesTo("project.milestone", 9001)], String(m1.json.error || ""));
  const m2 = await call(S.klead, "POST", "/integrations/odoo/milestones/9001/close", {});
  check("MILESTONE same company: the FirmOne firm-wide account closes its milestone (unchanged)", 200, m2.status, String(m2.json.error || ""));
  const m3 = await call(S.admin, "POST", "/integrations/odoo/milestones/9002/close", {});
  check("MILESTONE the Administrator closes a FirmTwo milestone (unchanged)", 200, m3.status, String(m3.json.error || ""));

  // ── ENGAGEMENT ───────────────────────────────────────────────────────────────────────────────────────────────
  const e5 = await call(S.blead, "PUT", "/integrations/odoo/engagements/1", { durationConfirmed: false });
  check("ENGAGEMENT a FirmTwo account's PUT on a FirmOne engagement stays the visibility 404 (unchanged)", 404, e5.status);
  // The same-company edit runs FIRST, so on a tree that still has the defect the delete below cannot turn it into a 404.
  const e2 = await call(S.klead, "PUT", "/integrations/odoo/engagements/1", { durationConfirmed: true });
  check("ENGAGEMENT same company: the FirmOne firm-wide account edits its engagement (unchanged)", 200, e2.status, String(e2.json.error || ""));
  const e1 = await call(S.blead, "DELETE", "/integrations/odoo/engagements/1");
  check("ENGAGEMENT a FirmTwo account deleting a FirmOne engagement gets 403, and the row stays", [403, true], [e1.status, rowIds().includes(1)], String(e1.json.error || ""));
  const e3 = await call(S.klead, "DELETE", "/integrations/odoo/engagements/2");
  check("ENGAGEMENT the reverse: a FirmOne account deleting a FirmTwo engagement gets 403, row stays", [403, true], [e3.status, rowIds().includes(2)], String(e3.json.error || ""));
  const e4 = await call(S.admin, "DELETE", "/integrations/odoo/engagements/3");
  check("ENGAGEMENT the Administrator deletes a FirmTwo engagement (unchanged)", [200, false], [e4.status, rowIds().includes(3)], String(e4.json.error || ""));

  check("MOCK every Odoo call was understood (a mock gap would fake a refusal)", [], mockErrors);
} catch (e) {
  console.error(`COULD NOT LOOK: ${e.message}`); await stop(); process.exit(2);
}
await stop();
let pass = 0;
for (const r of results) { if (r.ok) pass += 1; console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.n}: want=${r.want} got=${r.got}${r.note && !r.ok ? `  (${r.note})` : ""}`); }
console.log(`\nt2 1817 company-scoped writes: ${pass}/${results.length} passed  (APP=${APP})`);
process.exit(pass === results.length ? 0 : 1);
