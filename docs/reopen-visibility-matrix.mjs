// B-2 / UID 1334 — does a reopen by ONE user become visible to a SECOND user?
//
// This harness exists to answer that with TWO REAL SESSIONS rather than by reading the code. Two
// distinct accounts sign in, get distinct cookies, and the second one's view is measured before and
// after the first one acts. The mock implements `write`, so the reopen genuinely mutates the record
// the second session then reads.
//
// It measures the SERVER half only, and that is the half a harness can measure. Whether an already-open
// BROWSER repaints is a client-state question — see the branch doc for what was measured there and what
// was read from the code.
//
// Never contacts 144.21.58.183: the host string sits in ODOO_URL's PATH so rejectNonTestServerWrite
// permits writes, and the parsed hostname is asserted loopback before the server is spawned.
//
// Run: node docs/reopen-visibility-matrix.mjs
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = process.env.B2_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DATA_DIR = path.join(os.tmpdir(), "kozman-b2-data");
const SESSION_DIR = path.join(os.tmpdir(), "kozman-b2-sessions");
const MOCK_PORT = Number(process.env.B2_MOCK_PORT || 5131);
const API_PORT = Number(process.env.B2_API_PORT || 5130);
const PW = "TestPass123!";
const BASE = `http://127.0.0.1:${API_PORT}`;
const TASK_ID = 8001;

const tasks = [{ id: TASK_ID, name: "Collect docs", project_id: [9001, "Acme Audit — VAT"], partner_id: false,
  user_ids: [10], stage_id: [1, "Data Collection"], state: "1_done", date_deadline: false, priority: "0",
  description: "", parent_id: false, child_ids: [], tag_ids: [], recurring_task: false, recurrence_id: false,
  date_last_stage_update: false, create_date: "2026-07-01 00:00:00", allocated_hours: 0, color: 0,
  milestone_id: false, company_id: false }];
const projects = [{ id: 9001, name: "Acme Audit — VAT", partner_id: false, user_id: [10, "Staffer"], task_count: 1,
  active: true, company_id: false, date_start: "2026-01-01", date: false, description: "", color: 0,
  allow_milestones: false, stage_id: false }];
const messages = [];
let msgSeq = 500;

const MODELS = {
  "project.task": () => tasks, "project.project": () => projects, "mail.message": () => messages,
  "res.users": () => [{ id: 2, name: "api", login: "mock", partner_id: [2, "api"] }],
  "crm.lead": () => [], "res.partner": () => [], "res.company": () => [], "project.milestone": () => [],
  "crm.stage": () => [], "crm.tag": () => [], "hr.department": () => [], "hr.employee": () => [],
  "project.task.type": () => [], "ir.attachment": () => [], "account.move": () => [], "ir.model.data": () => [],
};
const norm = (v) => (Array.isArray(v) ? v[0] : v);
const matchOne = (rec, [f, op, want]) => {
  const v = rec[f], scalar = norm(v);
  if (op === "=" || op === "==") return String(scalar) === String(want);
  if (op === "!=") return String(scalar) !== String(want);
  if (op === "in") { const w = (Array.isArray(want) ? want : [want]).map(String);
    return Array.isArray(v) && !["stage_id", "project_id", "partner_id"].includes(f) ? v.map(String).some((x) => w.includes(x)) : w.includes(String(scalar)); }
  if (/like/i.test(op)) return String(v ?? "").toLowerCase().includes(String(want).replace(/%/g, "").toLowerCase());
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
        if (method === "fields_get") { const k = {}; for (const r of all) Object.keys(r).forEach((x) => (k[x] = { type: "char", string: x })); out = k; }
        else if (method === "check_object_reference") out = ["mail.message.subtype", 11];
        else if (method === "search_read") out = pick(applyDomain(all, args[0]), kwargs.fields || args[1]);
        else if (method === "read") out = pick(all.filter((r) => (args[0] || []).map(Number).includes(Number(r.id))), kwargs.fields || args[1]);
        else if (method === "search") out = applyDomain(all, args[0]).map((r) => r.id);
        else if (method === "search_count") out = applyDomain(all, args[0]).length;
        else if (method === "write") { // THE MUTATION the second session must observe
          const ids = (args[0] || []).map(Number), vals = args[1] || {};
          for (const r of all) if (ids.includes(Number(r.id))) Object.assign(r, vals);
          out = true;
        } else if (method === "message_post") { const id = ++msgSeq;
          messages.push({ id, model, res_id: Number((args[0] || [])[0]), body: String(kwargs.body ?? ""), message_type: "comment",
            subtype_id: [11, "Discussions"], author_id: [2, "api"], date: "2026-07-29 03:00:00", attachment_ids: [] });
          out = [id];
        } else out = [];
      } else out = true;
    } catch { out = true; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: out }));
  });
});
mock.on("error", (e) => { console.error("MOCK LISTEN FAILED:", e.code || e.message, MOCK_PORT); process.exit(1); });
await new Promise((r, j) => { mock.once("error", j); mock.listen(MOCK_PORT, "127.0.0.1", r); });

const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const mk = (id, name, email) => ({ id, name, email, role: "Administrator", roleKey: "admin", allowedPages: null,
  clientId: null, status: "active", inviteToken: null, passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "b2" });
const USER_A = mk(1, "User A", "a@example.test"), USER_B = mk(2, "User B", "b@example.test");
for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([USER_A, USER_B], null, 1));

const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/144.21.58.183`);
{ const u = new URL(ODOO_URL); if (u.hostname !== "127.0.0.1") { console.error("ABORT: not loopback:", u.hostname); process.exit(1); }
  console.log(`[safety] Odoo target host = ${u.hostname}:${u.port} (loopback mock). Live host never contacted.`); }
const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
  ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "mock", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
  ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "harness-dummy", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` };

const srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
let boot = ""; srv.stdout.on("data", (d) => (boot += d)); srv.stderr.on("data", (d) => (boot += d));
const up = async () => { for (let i = 0; i < 80; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); if (r.status === 401 || r.ok) return true; } catch {} await new Promise((r) => setTimeout(r, 250)); } return false; };
async function signIn(email) {
  const r = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: PW }) });
  const c = (r.headers.get("set-cookie") || "").split(";")[0];
  if (!c) throw new Error("no cookie for " + email);
  return c;
}
const call = async (m, url, cookie, body) => {
  const r = await fetch(`${BASE}${url}`, { method: m, headers: { "Content-Type": "application/json", Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
  let j = {}; try { j = await r.json(); } catch {}
  return { status: r.status, json: j };
};
const stateSeenBy = async (cookie) => {
  const d = await call("GET", "/integrations/odoo/data", cookie);
  const t = (d.json.tasks || []).find((x) => Number(x.id) === TASK_ID);
  return t ? String(t.state) : "<task missing>";
};

const results = [];
const check = (n, want, got, note = "") => results.push({ n, want: String(want), got: String(got), ok: String(want) === String(got), note });

if (!(await up())) { console.error("SERVER DID NOT BOOT:\n" + boot.split("\n").slice(-25).join("\n")); process.exit(2); }

const A = await signIn(USER_A.email);
const B = await signIn(USER_B.email);
check("PRECONDITION two DISTINCT sessions", true, A !== B, "different cookies => genuinely two sessions");

check("PRECONDITION B sees the task done", "1_done", await stateSeenBy(B), "before A acts");
const reopen = await call("POST", `/integrations/odoo/tasks/${TASK_ID}/reopen`, A, {});
check("A's reopen succeeds", 200, reopen.status, reopen.json.error || "");
check("A now sees it open", "01_in_progress", await stateSeenBy(A), "the actor");

// THE QUESTION: with no further action by A, does B's next read show the reopen?
check("B's NEXT read shows the reopen", "01_in_progress", await stateSeenBy(B), "second session, fresh fetch");

// And the record itself carries the reopen note, so this is a real mutation and not a cached payload.
const ev = await call("GET", `/integrations/odoo/tasks/${TASK_ID}/evidence`, B);
const reopenNote = (ev.json.messages || []).some((m) => /Reopened by/i.test(String(m.body || "")));
check("B sees the reopen note in chatter", true, reopenNote, "recorded effect, not just a status code");

const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.n, 34)} want=${pad(r.want, 16)} got=${pad(r.got, 16)} ${r.note}`); }
console.log(`\n${pass}/${results.length} passed  (APP=${APP}, node ${process.version})`);
srv.kill(); mock.close();
process.exit(pass === results.length ? 0 : 1);
