// R-2/R-3 UI FIXTURE — boots a loopback Odoo mock plus the real server, seeded so that every one of the
// five sidebar states is present at once. Live data does not contain all five (there is no ambiguous
// account and no employee without a linked user), so a controlled fixture is the only way to SEE them.
//
// This is a verification aid, not an assertion harness: it stays running so the UI can be driven in a
// browser. The assertions live in docs/org-account-state-matrix.mjs.
//
//   node docs/org-ui-fixture.mjs        # then: PORT=5175 npx vite   and open http://localhost:5175
//
// Sign in as fixture-admin@example.test / TestPass123!  — a synthetic credential for a mock server; no
// real account or password is involved.
//
// Never contacts 144.21.58.183: the host string sits in ODOO_URL's PATH and the parsed hostname is
// asserted loopback before the server is spawned.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DATA_DIR = path.join(os.tmpdir(), "kozman-orgui-data");
const SESSION_DIR = path.join(os.tmpdir(), "kozman-orgui-sessions");
const MOCK_PORT = 5171, API_PORT = 5000, PW = "TestPass123!";

// ── the five states, one employee each ───────────────────────────────────────────────────────────
const users = [
  { id: 101, name: "Nadia Fahmy",  login: "n.fahmy@example.test",  partner_id: [101, "Nadia Fahmy"] , active: true },   // -> NONE
  { id: 102, name: "Omar Khaled",  login: "o.khaled@example.test", partner_id: [102, "Omar Khaled"] , active: true },   // -> INVITED
  { id: 103, name: "Rana Adel",    login: "r.adel@example.test",   partner_id: [103, "Rana Adel"] , active: true },     // -> ACTIVE
  { id: 104, name: "Twin Person",  login: "twin1@example.test",    partner_id: [104, "Twin Person"] , active: true },   // -> AMBIGUOUS (pair)
  { id: 105, name: "Twin Person",  login: "twin2@example.test",    partner_id: [105, "Twin Person"] , active: true },
];
const employees = [
  { id: 1, name: "Nadia Fahmy", work_email: "nadia.fahmy@OLD.example.test", user_id: [101, "Nadia Fahmy"], department_id: [1, "Tax & Audit"], company_id: [1, "Kozman & Co"], job_title: "Tax Associate", parent_id: false , active: true },
  { id: 2, name: "Omar Khaled", work_email: "o.khaled@example.test",        user_id: [102, "Omar Khaled"], department_id: [1, "Tax & Audit"], company_id: [1, "Kozman & Co"], job_title: "Jr. Associate", parent_id: false , active: true },
  { id: 3, name: "Rana Adel",   work_email: "r.adel@example.test",          user_id: [103, "Rana Adel"],   department_id: [1, "Tax & Audit"], company_id: [1, "Kozman & Co"], job_title: "Sr. Tax Associate", parent_id: false , active: true },
  { id: 4, name: "Twin Person", work_email: "twin@example.test",            user_id: [104, "Twin Person"], department_id: [1, "Tax & Audit"], company_id: [1, "Kozman & Co"], job_title: "Tax Associate", parent_id: false , active: true },
  // no user_id at all -> the sidebar must say there is no address to invite
  { id: 5, name: "Hala Nour",   work_email: "h.nour@example.test",          user_id: false,                department_id: [1, "Tax & Audit"], company_id: [1, "Kozman & Co"], job_title: "Audit Trainee", parent_id: false , active: true },
];
const departments = [{ id: 1, name: "Tax & Audit", company_id: [1, "Kozman & Co"], parent_id: false, manager_id: false }];
const companies = [{ id: 1, name: "Kozman & Co" }];

const MODELS = { "res.users": () => users, "hr.employee": () => employees, "hr.department": () => departments,
  "res.company": () => companies, "project.task": () => [], "project.project": () => [], "mail.message": () => [],
  "crm.lead": () => [], "res.partner": () => [], "project.milestone": () => [], "crm.stage": () => [], "crm.tag": () => [],
  "project.task.type": () => [], "ir.attachment": () => [], "account.move": () => [], "ir.model.data": () => [] };

const norm = (v) => (Array.isArray(v) ? v[0] : v);
const unesc = (s) => String(s).replace(/\\([\\%_])/g, "$1");
const matchOne = (r, [f, op, want]) => {
  const v = r[f], s = norm(v);
  if (op === "=" || op === "==") return String(s) === String(want);
  if (op === "!=") return String(s) !== String(want);
  if (op === "in") { const w = (Array.isArray(want) ? want : [want]).map(String);
    return Array.isArray(v) && !["department_id", "company_id", "user_id", "partner_id"].includes(f) ? v.map(String).some((x) => w.includes(x)) : w.includes(String(s)); }
  if (/ilike/i.test(op)) return String(v ?? "").toLowerCase() === unesc(want).toLowerCase();
  if (/like/i.test(op)) return String(v ?? "").toLowerCase().includes(unesc(want).toLowerCase());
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
        else if (method === "create") { const id = Math.max(0, ...all.map((r) => r.id)) + 1; all.push({ id, ...(args[0] || {}) }); out = id; }
        else if (method === "write") { const ids = (args[0] || []).map(Number); for (const r of all) if (ids.includes(Number(r.id))) Object.assign(r, args[1] || {}); out = true; }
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
const acct = (o) => ({ allowedPages: null, clientId: null, inviteToken: null, inviteIssuedAt: null, passwordHash: null,
  createdAt: new Date().toISOString(), invitedBy: "fixture", ...o });
const accounts = [
  acct({ id: 1, name: "Fixture Admin", email: "fixture-admin@example.test", role: "Administrator", roleKey: "admin", status: "active", passwordHash: hash(PW) }),
  acct({ id: 2, name: "Omar Khaled", email: "o.khaled@example.test", role: "Employee", roleKey: "employee", status: "invited",
         inviteToken: "orguifixturetoken0000000000000000000000000000ab", inviteIssuedAt: new Date().toISOString() }),
  acct({ id: 3, name: "Rana Adel",   email: "r.adel@example.test",   role: "Employee", roleKey: "employee", status: "active", passwordHash: hash(PW) }),
  acct({ id: 4, name: "Twin Person", email: "nolink@example.test",   role: "Employee", roleKey: "employee", status: "active", passwordHash: hash(PW) }),
];
for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify(accounts, null, 1));

const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/144.21.58.183`);
{ const u = new URL(ODOO_URL); if (u.hostname !== "127.0.0.1") { console.error("ABORT: not loopback"); process.exit(1); } }
const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
  ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "mock", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
  ADMIN_EMAIL: "", ADMIN_PASSWORD: "", APP_BASE_URL: "http://localhost:5175",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "fixture", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` };

const srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "inherit", "inherit"] });
process.on("SIGINT", () => { srv.kill(); mock.close(); process.exit(0); });
console.log(`[fixture] mock :${MOCK_PORT}  api :${API_PORT}  DATA_DIR ${DATA_DIR}`);
console.log("[fixture] expected sidebar states:");
console.log("   Nadia Fahmy  -> NONE      (work_email is OLD.example.test; the LOGIN n.fahmy@ must be offered)");
console.log("   Omar Khaled  -> INVITED   (Get invite link)");
console.log("   Rana Adel    -> ACTIVE    (no control)");
console.log("   Twin Person  -> AMBIGUOUS (two Odoo users share the name; no control)");
console.log("   Hala Nour    -> NONE, but no linked user -> message instead of a control");
console.log("[fixture] sign in: fixture-admin@example.test / " + PW);
