// 1841 — ADMINISTRATION AND ACCOUNT DELETION ARE SCOPED BY COMPANY AS WELL AS BY RANK. Every member-management
// check said "strictly below you" and none said "in your company", so a leadership account of one company could
// rename, re-link, reset or delete a member of the other. The scope is now the account directory's own
// (GET /accounts): an account with a company administers only accounts of that company; the exact Administrator
// every account, as before; an account with no company as before (the directory shows it every row).
//
// ISOLATED HARNESS: a loopback Odoo mock, the real server on free ports, a temp data folder, made-up accounts in two
// companies (1 = FirmOne, 2 = FirmTwo).
//
// Rows: the five leadership accounts that hold manageMembers (ceo, coo, cfo, hr_head, operations), each in company 1,
// administer a company-1 member (allowed) and are refused on a company-2 member for PUT, invite-link and DELETE (the
// row stays); a company-2 leader is refused on a company-1 member; the reset link is company-scoped; the Administrator
// carrying company 1 still administers and deletes a company-2 member; a leader with no company is unchanged.
//
// Run: node docs/t2-1841-member-company-scope-matrix.mjs            (T2MC_APP=<tree> grades another tree)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(process.env.T2MC_APP || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const PW = "Harness-Members-2026!";
const results = [];
const check = (n, want, got, note = "") => results.push({ n, want: JSON.stringify(want), got: JSON.stringify(got), ok: JSON.stringify(want) === JSON.stringify(got), note });

const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    let out = true;
    try {
      const { params } = JSON.parse(body || "{}");
      if (params?.service === "common") out = 2;
      else if (params?.service === "object") { const method = params.args?.[4]; out = method === "fields_get" ? {} : method === "search_count" ? 0 : []; }
    } catch { out = true; }
    res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: out }));
  });
});
const listen = (srv) => new Promise((resolve, reject) => { srv.once("error", reject); srv.listen(0, "127.0.0.1", () => resolve(srv.address().port)); });
const MOCK_PORT = await listen(mock);
const probe = http.createServer(); const API_PORT = await listen(probe); await new Promise((r) => probe.close(r));
const BASE = `http://127.0.0.1:${API_PORT}`;

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "t2mc-"));
const DATA_DIR = path.join(ROOT, "data"), SESSION_DIR = path.join(ROOT, "sessions");
for (const d of [DATA_DIR, SESSION_DIR]) fs.mkdirSync(d, { recursive: true });
const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const now = new Date().toISOString();
const mk = (id, name, roleKey, companyId, extra = {}) => ({ id, name, email: `${name.toLowerCase().replace(/\s+/g, ".")}@t2mc.example.test`, role: name, roleKey,
  allowedPages: null, clientId: null, companyId, status: "active", createdAt: now, invitedBy: "t2mc", passwordHash: hash(PW), ...extra });
const invited = (id, name, companyId) => mk(id, name, "employee", companyId, { status: "invited", passwordHash: null });
const LEADERS = ["ceo", "coo", "cfo", "hr_head", "operations"];
const accounts = [
  mk(1, "Harness Administrator", "admin", 1),
  ...LEADERS.map((rk, i) => mk(11 + i, `FirmOne Leader ${rk}`, rk, 1, rk === "ceo" ? { capabilityOverrides: { allow: ["resetPassword"], deny: [] } } : {})),
  mk(16, "FirmTwo Leader ceo", "ceo", 2),
  mk(41, "Unscoped Leader coo", "coo", null),
  ...LEADERS.map((_, i) => mk(21 + i, `FirmOne Member ${i + 1}`, "employee", 1)),
  ...LEADERS.map((_, i) => mk(31 + i, `FirmTwo Member ${i + 1}`, "employee", 2)),
  mk(36, "FirmTwo Member Six", "employee", 2), mk(37, "FirmTwo Member Seven", "employee", 2), mk(38, "FirmTwo Member Eight", "employee", 2),
  mk(27, "FirmOne Member Seven", "employee", 1), mk(28, "FirmOne Member Eight", "employee", 1),
  invited(29, "FirmOne Invitee", 1), invited(39, "FirmTwo Invitee", 2),
];
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify(accounts, null, 1));

const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), PORT: String(API_PORT), NODE_ENV: "development",
  DOTENV_CONFIG_PATH: path.join(ROOT, "absent.env"), ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}`), ODOO_DB: "kozmandb",
  ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock", ADMIN_EMAIL: "", ADMIN_PASSWORD: "", AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false",
  SESSION_SECRET: "t2mc-harness-not-a-real-secret-000000", APP_BASE_URL: "https://invites.t2mc.example.test",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "common", AZURE_CLIENT_SECRET: "t2mc-synthetic", AZURE_REDIRECT_URI: `${BASE}/auth/callback` };
for (const k of Object.keys(env)) if (/^SMTP_/.test(k)) delete env[k];
const srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
let logs = ""; srv.stdout.on("data", (d) => (logs += d)); srv.stderr.on("data", (d) => (logs += d));
const stop = async () => { try { srv.kill(); } catch {} await new Promise((r) => mock.close(r)); fs.rmSync(ROOT, { recursive: true, force: true }); };
let up = false;
for (let i = 0; i < 120 && !up; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); up = r.status === 401 || r.ok; } catch {} if (!up) await new Promise((r) => setTimeout(r, 250)); }
if (!up) { console.error("COULD NOT LOOK: the server did not boot\n" + logs.split("\n").slice(-20).join("\n")); await stop(); process.exit(2); }

const emailOf = (id) => accounts.find((a) => a.id === id).email;
const signIn = async (id) => {
  const r = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: emailOf(id), password: PW }) });
  const cookie = (r.headers.getSetCookie ? r.headers.getSetCookie() : [r.headers.get("set-cookie")]).filter(Boolean).map((c) => String(c).split(";")[0]).join("; ");
  if (r.status !== 200 || !cookie) throw new Error(`sign-in for account #${id} returned ${r.status}`);
  return cookie;
};
const call = async (cookie, method, p, body) => {
  const r = await fetch(`${BASE}${p}`, { method, headers: { "Content-Type": "application/json", Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = {}; try { j = await r.json(); } catch {} return { status: r.status, error: j.error || "" };
};
const exists = (id) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, "accounts.json"), "utf8")).some((a) => a.id === id);
const rename = (cookie, id, tag) => call(cookie, "PUT", `/integrations/odoo/accounts/${id}`, { name: `Renamed Member ${tag}` });

try {
  for (const [i, rk] of LEADERS.entries()) {
    const me = await signIn(11 + i);
    const own = await rename(me, 21 + i, `k${i}`);
    check(`${rk}: renames a member of its own company (unchanged)`, 200, own.status, own.error);
    const foreign = await rename(me, 31 + i, `b${i}`);
    check(`${rk}: renaming a member of the other company is refused`, 403, foreign.status, foreign.error);
    const link = await call(me, "POST", "/integrations/odoo/accounts/39/invite-link", {});
    check(`${rk}: an invite link for the other company's invitee is refused`, 403, link.status, link.error);
    const del = await call(me, "DELETE", `/integrations/odoo/accounts/${31 + i}`);
    check(`${rk}: deleting a member of the other company is refused, and the account stays`, [403, true], [del.status, exists(31 + i)], del.error);
  }
  const kceo = await signIn(11);
  const ownLink = await call(kceo, "POST", "/integrations/odoo/accounts/29/invite-link", {});
  check("ceo: an invite link for its own company's invitee (unchanged)", 200, ownLink.status, ownLink.error);
  const ownDelete = await call(kceo, "DELETE", "/integrations/odoo/accounts/27");
  check("ceo: deletes a member of its own company (the delete route still works in-company)", [200, false], [ownDelete.status, exists(27)], ownDelete.error);
  const ownReset = await call(kceo, "POST", "/integrations/odoo/accounts/28/reset-password-link", {});
  check("ceo (granted resetPassword): a reset link for its own company's member (unchanged)", 200, ownReset.status, ownReset.error);
  const foreignReset = await call(kceo, "POST", "/integrations/odoo/accounts/36/reset-password-link", {});
  check("ceo (granted resetPassword): a reset link for the other company's member is refused", 403, foreignReset.status, foreignReset.error);

  const bceo = await signIn(16);
  const b1 = await rename(bceo, 28, "from-b");
  check("the other direction: a company-2 leader renaming a company-1 member is refused", 403, b1.status, b1.error);
  const b2 = await call(bceo, "DELETE", "/integrations/odoo/accounts/28");
  check("the other direction: a company-2 leader deleting a company-1 member is refused, account stays", [403, true], [b2.status, exists(28)], b2.error);

  const admin = await signIn(1);
  const a1 = await rename(admin, 37, "by-admin");
  check("the Administrator (carrying company 1) renames a company-2 member (unchanged)", 200, a1.status, a1.error);
  const a2 = await call(admin, "DELETE", "/integrations/odoo/accounts/37");
  check("the Administrator deletes a company-2 member (unchanged)", [200, false], [a2.status, exists(37)], a2.error);
  const a3 = await call(admin, "POST", "/integrations/odoo/accounts/38/reset-password-link", {});
  check("the Administrator issues a company-2 member's reset link (unchanged)", 200, a3.status, a3.error);

  const unscoped = await signIn(41);
  const u1 = await rename(unscoped, 38, "by-unscoped");
  check("a leader with no company is not company-scoped (unchanged: the directory shows it every row)", 200, u1.status, u1.error);
} catch (e) {
  console.error(`COULD NOT LOOK: ${e.message}`); await stop(); process.exit(2);
}
await stop();
let pass = 0;
for (const r of results) { if (r.ok) pass += 1; console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.n}: want=${r.want} got=${r.got}${r.note && !r.ok ? `  (${r.note})` : ""}`); }
console.log(`\nt2 1841 member administration by company: ${pass}/${results.length} passed  (APP=${APP})`);
process.exit(pass === results.length ? 0 : 1);
