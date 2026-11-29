// R-1 — the accounts roster carries each account's RESOLVED res.users id, and says WHY when it has none.
//
// ISOLATED HARNESS. Loopback mock + the real server. Never contacts 144.21.58.183 — the host string sits
// in ODOO_URL's PATH so writes are permitted, and the parsed hostname is asserted loopback.
//
// WHY THIS EXISTS. The Organization sidebar renders the Odoo directory; the members list renders
// dashboard accounts. Joining them needs a key. Measured on the demo data, an email join
// (account.email <-> hr.employee.work_email) matches 10 of 13 accounts, while joining through the
// account's resolved res.users id matches 12 of 13 — and the one an email join loses is Abdallah, whose
// work_email still carries the old spelling while his login is a.ashraf@. That is the A-1 drift
// reappearing, so the join must not be rebuilt client-side on email or name. The server already owns the
// resolver every task-write gate uses; this exposes its result.
//
// R-1b IS THE POINT. "Could not resolve" is not one state:
//   resolved    - a unique res.users matched
//   unmatched   - the query ran and matched nobody. A REAL state: this account's session cannot write to
//                 a task it is merely assigned to, because actorCanWriteTask fails closed on it.
//   ambiguous   - two or more matched, so binding would pick a person. Also fails closed, but for the
//                 opposite reason, and the fix is different (disambiguate, not create).
//   unavailable - Odoo could not be reached. We do not KNOW, and must not be rendered as "not linked".
// Collapsing these to null is what makes the silent-denial state invisible to the UI.
//
// Run: node docs/account-odoo-link-matrix.mjs
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = process.env.R1_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DATA_DIR = path.join(os.tmpdir(), "kozman-r1-data");
const SESSION_DIR = path.join(os.tmpdir(), "kozman-r1-sessions");
const MOCK_PORT = Number(process.env.R1_MOCK_PORT || 5161);
const API_PORT = Number(process.env.R1_API_PORT || 5160);
const PW = "TestPass123!";
const BASE = `http://127.0.0.1:${API_PORT}`;

// res.users. Note uid 40's LOGIN differs from the employee's work_email below — the Abdallah shape.
const users = [
  { id: 39, name: "Hazem Ibrahim",   login: "h.ibrahim@example.test",  partner_id: [39, "Hazem Ibrahim"] },
  { id: 40, name: "Abdallah Ashraf", login: "a.ashraf@example.test",   partner_id: [40, "Abdallah Ashraf"] },
  { id: 50, name: "Twin Person",     login: "twin1@example.test",      partner_id: [50, "Twin Person"] },
  { id: 51, name: "Twin Person",     login: "twin2@example.test",      partner_id: [51, "Twin Person"] },
];
// hr.employee. emp 26 carries the OLD address in work_email, which is exactly what an email join uses.
const employees = [
  { id: 25, name: "Hazem Ibrahim",   work_email: "h.ibrahim@example.test",        user_id: [39, "Hazem Ibrahim"],   department_id: [1, "Tax"], company_id: [1, "Co"], job_title: "Tax Associate",  parent_id: false },
  { id: 26, name: "Abdallah Ashraf", work_email: "abdullah.ashraf@example.test",  user_id: [40, "Abdallah Ashraf"], department_id: [1, "Tax"], company_id: [1, "Co"], job_title: "Jr. Associate",  parent_id: false },
  { id: 27, name: "No Account",      work_email: "no.account@example.test",       user_id: [60, "No Account"],      department_id: [1, "Tax"], company_id: [1, "Co"], job_title: "Tax Associate",  parent_id: false },
];

const MODELS = { "res.users": () => users, "hr.employee": () => employees, "hr.department": () => [{ id: 1, name: "Tax", company_id: [1, "Co"], parent_id: false, manager_id: false }],
  "res.company": () => [{ id: 1, name: "Co" }], "project.task": () => [], "project.project": () => [], "mail.message": () => [],
  "crm.lead": () => [], "res.partner": () => [], "project.milestone": () => [], "crm.stage": () => [], "crm.tag": () => [],
  "project.task.type": () => [], "ir.attachment": () => [], "account.move": () => [], "ir.model.data": () => [] };

const norm = (v) => (Array.isArray(v) ? v[0] : v);
const unescapeLike = (s) => String(s).replace(/\\([\\%_])/g, "$1");
const matchOne = (r, [f, op, want]) => {
  const v = r[f], s = norm(v);
  if (op === "=" || op === "==") return String(s) === String(want);
  if (op === "!=") return String(s) !== String(want);
  if (op === "in") { const w = (Array.isArray(want) ? want : [want]).map(String);
    return Array.isArray(v) && !["department_id", "company_id", "user_id", "partner_id"].includes(f) ? v.map(String).some((x) => w.includes(x)) : w.includes(String(s)); }
  // =ilike is case-insensitive EXACT here (no % in these queries), matching Odoo semantics
  if (/ilike/i.test(op)) return String(v ?? "").toLowerCase() === unescapeLike(want).toLowerCase();
  if (/like/i.test(op)) return String(v ?? "").toLowerCase().includes(unescapeLike(want).toLowerCase());
  return true;
};
const applyDomain = (rows, d) => (!Array.isArray(d) || !d.length ? rows : rows.filter((r) => d.every((c) => (Array.isArray(c) ? matchOne(r, c) : true))));
const pick = (rows, f) => rows.map((r) => { const o = { id: r.id }; for (const x of f || []) if (x !== "id") o[x] = r[x] ?? false; return o; });

const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    let out = null, err = null;
    try {
      const { params } = JSON.parse(body || "{}");
      if (params?.service === "common") out = 2;
      else if (params?.service === "object" && params.method === "execute_kw") {
        const [, , , model, method, args = [], kwargs = {}] = params.args;
        // "unavailable": any lookup for this address makes Odoo fail, so the server cannot know.
        if (JSON.stringify(args).includes("boom@example.test")) err = { data: { message: "simulated Odoo outage" } };
        else {
          const all = (MODELS[model] || (() => []))();
          if (method === "fields_get") { const k = {}; for (const r of all) Object.keys(r).forEach((x) => (k[x] = { type: "char", string: x })); out = k; }
          else if (method === "check_object_reference") out = ["mail.message.subtype", 11];
          else if (method === "search_read") out = pick(applyDomain(all, args[0]), kwargs.fields || args[1]);
          else if (method === "read") out = pick(all.filter((r) => (args[0] || []).map(Number).includes(Number(r.id))), kwargs.fields || args[1]);
          else if (method === "search") out = applyDomain(all, args[0]).map((r) => r.id);
          else if (method === "search_count") out = applyDomain(all, args[0]).length;
          else out = [];
        }
      } else out = true;
    } catch { out = true; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(err ? { jsonrpc: "2.0", id: 1, error: err } : { jsonrpc: "2.0", id: 1, result: out }));
  });
});
mock.on("error", (e) => { console.error("MOCK LISTEN FAILED:", e.code || e.message, MOCK_PORT); process.exit(1); });
await new Promise((r, j) => { mock.once("error", j); mock.listen(MOCK_PORT, "127.0.0.1", r); });

const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const acct = (o) => ({ allowedPages: null, clientId: null, inviteToken: null, inviteIssuedAt: null, passwordHash: hash(PW),
  status: "active", createdAt: new Date().toISOString(), invitedBy: "r1", ...o });
const accounts = [
  acct({ id: 1, name: "Admin",           email: "admin@example.test",     role: "Administrator", roleKey: "admin" }),      // no res.users -> unmatched
  acct({ id: 2, name: "Hazem Ibrahim",   email: "h.ibrahim@example.test", role: "Employee", roleKey: "employee" }),        // login match -> resolved 39
  acct({ id: 3, name: "Abdallah Ashraf", email: "a.ashraf@example.test",  role: "Employee", roleKey: "employee" }),        // login match -> resolved 40 (email join would MISS)
  acct({ id: 4, name: "Twin Person",     email: "nolg@example.test",      role: "Employee", roleKey: "employee" }),        // no login; NAME matches 2 -> ambiguous
  acct({ id: 5, name: "Boom Person",     email: "boom@example.test",      role: "Employee", roleKey: "employee" }),        // Odoo errors -> unavailable
];
for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify(accounts, null, 1));
// The account-id high-water mark, as a deployment that has already issued an account carries it.
// Without it this fixture is the LOSS case — a populated store beside no mark — and the server
// refuses to create accounts at all. That refusal is deliberate and is driven on purpose by the
// SEQUENCE class in docs/settings-identity-and-recovery-matrix.mjs.
fs.writeFileSync(path.join(DATA_DIR, "account-sequence.json"),
  JSON.stringify({ highWater: JSON.parse(fs.readFileSync(path.join(DATA_DIR, "accounts.json"), "utf8"))
    .reduce((m, r) => Math.max(m, Number(r.id) || 0), 0) }, null, 1));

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
const results = [];
const check = (n, want, got, note = "") => results.push({ n, want: String(want), got: String(got), ok: String(want) === String(got), note });

if (!(await up())) { console.error("SERVER DID NOT BOOT:\n" + logs.split("\n").slice(-25).join("\n")); process.exit(2); }
const r0 = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "admin@example.test", password: PW }) });
const cookie = (r0.headers.get("set-cookie") || "").split(";")[0];
const res = await fetch(`${BASE}/integrations/odoo/accounts`, { headers: { Cookie: cookie } });
const json = await res.json().catch(() => ({}));
const rows = json.accounts || [];
const byId = Object.fromEntries(rows.map((a) => [a.id, a]));

check("PRECONDITION roster returns all accounts", 5, rows.length, "the code path ran");

// R-1a — the field exists and is named for what it is
check("R1a every row carries odooUserId", true, rows.every((a) => "odooUserId" in a));
check("R1a every row carries odooUserLink", true, rows.every((a) => "odooUserLink" in a));

// R-1b — the four states are DISTINCT, not collapsed to null
check("R1b resolved by LOGIN carries the uid", 39, byId[2]?.odooUserId ?? "<none>", "account 2");
check("R1b resolved status", "resolved", byId[2]?.odooUserLink ?? "<none>");
check("R1b Abdallah resolves (email join would miss)", 40, byId[3]?.odooUserId ?? "<none>", "login a.ashraf@ vs work_email abdullah.ashraf@");
check("R1b unmatched is its own state", "unmatched", byId[1]?.odooUserLink ?? "<none>", "no res.users at all");
check("R1b unmatched carries no uid", true, byId[1]?.odooUserId == null);
check("R1b ambiguous is NOT unmatched", "ambiguous", byId[4]?.odooUserLink ?? "<none>", "two users named Twin Person");
check("R1b ambiguous carries no uid", true, byId[4]?.odooUserId == null, "binding would pick a person");
check("R1b unavailable is NOT unmatched", "unavailable", byId[5]?.odooUserLink ?? "<none>", "Odoo errored: we do not KNOW");

// R-1c — both orphan directions tolerated
const empUserIds = employees.map((e) => e.user_id[0]);
const accountUids = rows.map((a) => a.odooUserId).filter((x) => x != null);
check("R1c account with NO employee is fine", true, rows.some((a) => a.odooUserLink === "unmatched"), "the bootstrap-admin shape");
check("R1c employee with NO account is fine", true, empUserIds.some((u) => !accountUids.includes(u)), "uid 60 has no account");
check("R1c join matches the two it should", 2, accountUids.filter((u) => empUserIds.includes(u)).length, "uids 39 and 40");

// ── R-3 / §5: create-and-invite binds by LOGIN and resolves immediately ──────────────────────────
// The A-1 property, achieved without manual repair. The Organization surface offers the linked
// res.users LOGIN as the address, so the account the server creates resolves on its first roster read.
// Employee 27's user is uid 60, whose login is the address used here.
users.push({ id: 60, name: "No Account", login: "no.account@example.test", partner_id: [60, "No Account"] });
const created = await fetch(`${BASE}/integrations/odoo/invites`, {
  method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie },
  body: JSON.stringify({ name: "No Account", email: "no.account@example.test", role: "Employee", roleKey: "employee", companyId: 1 }),
});
const createdJson = await created.json().catch(() => ({}));
check("R3 create-and-invite succeeds", 200, created.status, createdJson.error || "");
const after = await (await fetch(`${BASE}/integrations/odoo/accounts`, { headers: { Cookie: cookie } })).json().catch(() => ({}));
const fresh = (after.accounts || []).find((a) => String(a.email).toLowerCase() === "no.account@example.test");
check("R3 the new account resolves IMMEDIATELY", "resolved", fresh?.odooUserLink ?? "<missing>", "no manual repair");
check("R3 bound to the employee's own uid", 60, fresh?.odooUserId ?? "<none>", "joins to employee 27");
check("R3 created as invited, not active", "invited", fresh?.status ?? "<none>", "they set their own password");

const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.n, 44)} want=${pad(r.want, 12)} got=${pad(r.got, 12)} ${r.note}`); }
console.log(`\n${pass}/${results.length} passed  (APP=${APP}, node ${process.version})`);
srv.kill(); mock.close();
process.exit(pass === results.length ? 0 : 1);
