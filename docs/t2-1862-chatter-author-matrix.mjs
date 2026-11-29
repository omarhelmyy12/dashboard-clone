// 1862 — THE STAGE-CHANGE CHATTER AUTHOR COMES FROM THE SESSION, NEVER FROM THE REQUEST BODY. Submitting a task for
// approval wrote "Submitted for approval by <body.submittedBy>" and credited the Odoo note to <body.actorId>;
// completing a task (directly, or through the message route's complete flag) credited "Task marked complete" to
// <body.actorId>. A staff caller could sign another person's name to a state change. The name and the author are
// now the signed-in account's own; the body's submittedBy / actorId / actorName are ignored.
//
// ISOLATED HARNESS: a loopback Odoo mock that records every message_post, the real server on free ports, a temp data
// folder, made-up accounts and users.
//
// Rows: SUBMIT with a forged submittedBy and actorId (text and author are the session's); COMPLETE with a forged
// actorId (author is the session's); MESSAGE with complete:true and a forged actorId (same); CONTROL: the forged
// author exists as an Odoo user with its own partner, so a body-trusting server would visibly credit it.
//
// Run: node docs/t2-1862-chatter-author-matrix.mjs            (T2CA_APP=<tree> grades another tree)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(process.env.T2CA_APP || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const PW = "Harness-Chatter-2026!";
const results = [];
const check = (n, want, got, note = "") => results.push({ n, want: JSON.stringify(want), got: JSON.stringify(got), ok: JSON.stringify(want) === JSON.stringify(got), note });

const C = [1, "Harness Firm"];
const USERS = [
  { id: 101, name: "Worker One", login: "worker@t2ca.example.test", active: true, partner_id: [501, "Worker One"], company_id: C, company_ids: [1] },
  { id: 102, name: "Owner One", login: "owner@t2ca.example.test", active: true, partner_id: [502, "Owner One"], company_id: C, company_ids: [1] },
  { id: 103, name: "Forged Target", login: "forged@t2ca.example.test", active: true, partner_id: [503, "Forged Target"], company_id: C, company_ids: [1] },
];
const MODELS = {
  "res.users": USERS,
  "res.partner": [{ id: 11, name: "Harness Client", is_company: true, company_id: C }],
  // One genuine work update (📝) on every task, so the completion evidence gate passes and the rows grade authorship.
  "mail.message": [{ id: 7001, body: "<p>📝 work update</p>", message_type: "comment" }],
  "project.project": [{ id: 1001, name: "HARNESS PROJECT", active: true, company_id: C, partner_id: [11, "Harness Client"], user_id: [102, "Owner One"] }],
  "project.task": [
    { id: 5001, name: "task to submit", active: true, project_id: [1001, "HARNESS PROJECT"], company_id: C, user_ids: [101], stage_id: [1, "New"], state: "01_in_progress", message_ids: [7001] },
    { id: 5002, name: "task to complete", active: true, project_id: [1001, "HARNESS PROJECT"], company_id: C, user_ids: [101], stage_id: [1, "New"], state: "01_in_progress", message_ids: [7001] },
    { id: 5003, name: "task to complete by message", active: true, project_id: [1001, "HARNESS PROJECT"], company_id: C, user_ids: [101], stage_id: [1, "New"], state: "01_in_progress", message_ids: [7001] },
  ],
};
const posts = []; const mockErrors = [];
const applyDomain = (rows, domain) => (!Array.isArray(domain) ? rows : rows.filter((r) => domain.every((cl) => {
  if (!Array.isArray(cl) || cl.length !== 3) return true;
  const [f, op, v] = cl; let actual = r[f]; if (Array.isArray(actual) && !f.endsWith("_ids")) actual = actual[0];
  if (op === "=") return String(actual) === String(v);
  if (op === "in") return (Array.isArray(actual) ? actual : [actual]).some((x) => (v || []).map(String).includes(String(x)));
  if (op === "=ilike" || op === "ilike") return String(actual ?? "").toLowerCase() === String(v).split("\\").join("").toLowerCase();
  if (op === "!=") return String(actual) !== String(v);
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
        if (method === "message_post") { posts.push({ model, ids: args[0], body: kwargs.body, author_id: kwargs.author_id ?? null }); out = 9000 + posts.length; }
        else if (method === "search_count") out = applyDomain(all, args[0]).length;
        else if (method === "search_read") out = pick(applyDomain(all, args[0]), args[1] || kwargs.fields);
        else if (method === "read") out = pick(all.filter((r) => (args[0] || []).map(Number).includes(Number(r.id))), kwargs.fields || args[1]);
        else if (method === "search") out = applyDomain(all, args[0]).map((r) => r.id);
        else if (method === "fields_get") { out = {}; for (const row of all) for (const k of Object.keys(row)) out[k] = { type: Array.isArray(row[k]) ? "many2one" : "char", string: k }; }
        else if (["write", "create", "unlink"].includes(method)) out = method === "create" ? 99001 : true;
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

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "t2ca-"));
const DATA_DIR = path.join(ROOT, "data"), SESSION_DIR = path.join(ROOT, "sessions");
for (const d of [DATA_DIR, SESSION_DIR]) fs.mkdirSync(d, { recursive: true });
const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const mk = (id, name, email, roleKey, roleTemplateKey) => ({ id, name, email, role: name, roleKey, roleTemplateKey, allowedPages: null, clientId: null, companyId: 1,
  status: "active", createdAt: new Date().toISOString(), invitedBy: "t2ca", passwordHash: hash(PW) });
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([
  mk(1, "Worker One", "worker@t2ca.example.test", "employee", "staff_basic"),
  mk(2, "Owner One", "owner@t2ca.example.test", "manager", "staff_oversight"),
], null, 1));
const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), PORT: String(API_PORT), NODE_ENV: "development",
  DOTENV_CONFIG_PATH: path.join(ROOT, "absent.env"), ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}`), ODOO_DB: "kozmandb",
  ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock", ADMIN_EMAIL: "", ADMIN_PASSWORD: "", AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false",
  SESSION_SECRET: "t2ca-harness-not-a-real-secret-000000",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "common", AZURE_CLIENT_SECRET: "t2ca-synthetic", AZURE_REDIRECT_URI: `${BASE}/auth/callback` };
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
const call = async (cookie, p, body) => {
  const r = await fetch(`${BASE}${p}`, { method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify(body) });
  let j = {}; try { j = await r.json(); } catch {} return { status: r.status, json: j };
};
const lastPost = (taskId, re) => posts.filter((p) => (p.ids || []).map(Number).includes(taskId) && re.test(String(p.body || ""))).pop() || null;
const forged = { submittedBy: "Forged Target", actorName: "Forged Target", approverName: "Forged Target", actorId: 103 };

try {
  const worker = await signIn("worker@t2ca.example.test");
  const owner = await signIn("owner@t2ca.example.test");
  const s = await call(worker, "/integrations/odoo/tasks/5001/submit-completion", forged);
  check("SUBMIT answers as before", 200, s.status, String(s.json.error || ""));
  const sp = lastPost(5001, /Submitted for approval/);
  check("SUBMIT the note names the signed-in account, not the body's submittedBy", "Submitted for approval by Worker One.", String(sp?.body || "").replace(/^.*?Submitted/, "Submitted"));
  check("SUBMIT the note's author is the session's partner, not the body's actorId", 501, sp?.author_id ?? null);
  check("SUBMIT the approval record carries the session's name", "Worker One", s.json.approval?.submittedBy ?? null);

  const c = await call(owner, "/integrations/odoo/tasks/5002/complete", forged);
  check("COMPLETE answers as before", 200, c.status, String(c.json.error || ""));
  check("COMPLETE the completion note's author is the session's partner, not the body's actorId", 502, lastPost(5002, /marked complete/i)?.author_id ?? null);

  const m = await call(owner, "/integrations/odoo/tasks/5003/message", { ...forged, body: "📝 closing note", complete: true });
  check("MESSAGE with complete:true answers as before", 201, m.status, String(m.json.error || ""));
  check("MESSAGE the posted note's author is the session's partner", 502, lastPost(5003, /closing note/)?.author_id ?? null);
  const done = lastPost(5003, /marked complete/i);
  check("MESSAGE the completion it triggers is credited to the session's partner too", done ? 502 : "no completion note", done ? done.author_id : "no completion note");

  check("CONTROL the forged author is a real user with its own partner (a body-trusting server would credit 503)", [103, 503], [USERS[2].id, USERS[2].partner_id[0]]);
  check("MOCK every Odoo call was understood", [], mockErrors);
} catch (e) {
  console.error(`COULD NOT LOOK: ${e.message}`); await stop(); process.exit(2);
}
await stop();
let pass = 0;
for (const r of results) { if (r.ok) pass += 1; console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.n}: want=${r.want} got=${r.got}${r.note && !r.ok ? `  (${r.note})` : ""}`); }
console.log(`\nt2 1862 chatter author from the session: ${pass}/${results.length} passed  (APP=${APP})`);
process.exit(pass === results.length ? 0 : 1);
