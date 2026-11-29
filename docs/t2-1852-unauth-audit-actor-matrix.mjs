// 1852 — ON THE UNAUTHENTICATED INVITE AND RESET ROUTES, A BODY FIELD CANNOT NAME THE ACTOR. appendAudit() prefers the
// session's account and, with no session, fell back to body fields (actorName, approverName, submittedBy, invitedBy)
// and an x-actor-name header. The two unauthenticated routes that write the ledger (password-reset/request and
// password-reset/complete) now pass no request, so the actor is "System". Invite completion writes no ledger entry.
//
// ISOLATED HARNESS: a loopback Odoo mock and the real server on free ports, a temp data folder, made-up accounts.
//
// Rows: the two reset routes with every forgeable field set record actor "System" and no account id; invite
// completion with the same fields leaves no forged name anywhere in the ledger; CONTROL: an authenticated route given
// the same body fields still records the signed-in account (the session wins, so the check can tell the difference).
//
// Run: node docs/t2-1852-unauth-audit-actor-matrix.mjs            (T2AA_APP=<tree> grades another tree)
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(process.env.T2AA_APP || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "t2aa-"));
const DATA_DIR = path.join(ROOT, "data"); const SESSION_DIR = path.join(ROOT, "sessions");
for (const d of [DATA_DIR, SESSION_DIR]) fs.mkdirSync(d, { recursive: true });
const PW = "Harness-Admin-2026!";
const FORGED = "Forged Body Actor"; const FORGED_HEADER = "Forged Header Actor";
const forgery = { actorName: FORGED, approverName: FORGED, submittedBy: FORGED, invitedBy: FORGED };

const results = [];
const check = (n, want, got, note = "") => results.push({ n, want: JSON.stringify(want), got: JSON.stringify(got), ok: JSON.stringify(want) === JSON.stringify(got), note });
const listen = (srv) => new Promise((resolve, reject) => { srv.once("error", reject); srv.listen(0, "127.0.0.1", () => resolve(srv.address().port)); });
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
const MOCK_PORT = await listen(mock);
const probe = http.createServer(); const API_PORT = await listen(probe); await new Promise((r) => probe.close(r));
const BASE = `http://127.0.0.1:${API_PORT}`;

const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const sha = (t) => crypto.createHash("sha256").update(String(t), "utf8").digest("hex");
const now = Date.now(); const iso = (ms) => new Date(ms).toISOString();
const RESET_TOKEN = `t2aa-reset-${crypto.randomBytes(16).toString("hex")}`;
const INVITE_TOKEN = `t2aa-invite-${crypto.randomBytes(16).toString("hex")}`;
const acct = (o) => ({ allowedPages: null, clientId: null, companyId: 1, createdAt: iso(now), invitedBy: "t2aa", ...o });
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([
  acct({ id: 1, name: "Harness Admin", email: "admin@t2aa.example.test", role: "Administrator", roleKey: "admin", roleTemplateKey: "administrator", status: "active", passwordHash: hash(PW) }),
  acct({ id: 30, name: "Reset Person", email: "reset@t2aa.example.test", role: "Employee", roleKey: "employee", status: "active", passwordHash: hash(PW),
    passwordResetTokenHash: sha(RESET_TOKEN), passwordResetAction: "dashboard-password-reset", passwordResetIssuedAt: iso(now), passwordResetExpiresAt: iso(now + 15 * 60 * 1000) }),
  acct({ id: 31, name: "Other Person", email: "other@t2aa.example.test", role: "Employee", roleKey: "employee", status: "active", passwordHash: hash(PW) }),
  acct({ id: 40, name: "Invitee Person", email: "invitee@t2aa.example.test", role: "Employee", roleKey: "employee", status: "invited", passwordHash: null,
    inviteTokenHash: sha(INVITE_TOKEN), inviteTokenAction: "dashboard-account-invitation", inviteIssuedAt: iso(now), inviteExpiresAt: iso(now + 72 * 3600 * 1000), inviteUsedAt: null }),
], null, 1));

const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), PORT: String(API_PORT), NODE_ENV: "development",
  DOTENV_CONFIG_PATH: path.join(ROOT, "absent.env"), ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}`), ODOO_DB: "t2aa_synthetic",
  ODOO_USERNAME: "synthetic", ODOO_PASSWORD: "synthetic-not-a-secret", ODOO_API_KEY: "synthetic", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
  AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "common", AZURE_CLIENT_SECRET: "t2aa-synthetic", AZURE_REDIRECT_URI: `${BASE}/auth/callback` };
const srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
let logs = ""; srv.stdout.on("data", (d) => (logs += d)); srv.stderr.on("data", (d) => (logs += d));
const stop = async () => { try { srv.kill(); } catch {} await new Promise((r) => mock.close(r)); fs.rmSync(ROOT, { recursive: true, force: true }); };
let up = false;
for (let i = 0; i < 120 && !up; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); up = r.status === 401 || r.ok; } catch {} if (!up) await new Promise((r) => setTimeout(r, 250)); }
if (!up) { console.error("COULD NOT LOOK: the server did not boot\n" + logs.split("\n").slice(-20).join("\n")); await stop(); process.exit(2); }

const post = async (p, body, cookie = "") => {
  const r = await fetch(`${BASE}${p}`, { method: "POST", headers: { "Content-Type": "application/json", "x-actor-name": FORGED_HEADER, ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) });
  let j = {}; try { j = await r.json(); } catch {} return { status: r.status, json: j, cookie: (r.headers.get("set-cookie") || "").split(";")[0] };
};
const ledger = () => { try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, "audit-log.json"), "utf8")) || []; } catch { return []; } };
const entry = (re) => ledger().filter((e) => re.test(String(e.message || ""))).pop() || null;

const req1 = await post("/integrations/odoo/password-reset/request", { email: "other@t2aa.example.test", ...forgery });
check("REQUEST answers as before", 200, req1.status);
const e1 = entry(/password reset requested/);
check("REQUEST a body actor field is ignored: actor System, no account", ["System", null], [e1?.actor ?? "<no entry>", e1?.actorAccountId ?? null]);
const req2 = await post("/integrations/odoo/password-reset/complete", { token: RESET_TOKEN, password: "Reset-New-2026!", confirmation: "Reset-New-2026!", ...forgery });
check("COMPLETE answers as before", 200, req2.status, String(req2.json.error || ""));
const e2 = entry(/completed a password reset/);
check("COMPLETE a body actor field is ignored: actor System, no account", ["System", null], [e2?.actor ?? "<no entry>", e2?.actorAccountId ?? null]);
const inv = await post(`/integrations/odoo/invites/${INVITE_TOKEN}/complete`, { password: "Invitee-Chose-12!", confirmation: "Invitee-Chose-12!", ...forgery });
check("INVITE completion answers as before", 200, inv.status, String(inv.json.error || ""));
check("NO forged name anywhere in the ledger (body or header)", [], ledger().filter((e) => [FORGED, FORGED_HEADER].includes(e.actor)).map((e) => e.message));
// CONTROL: an authenticated route with the same body fields records the signed-in account, so the rows above can fail.
const admin = await post("/integrations/odoo/signin", { email: "admin@t2aa.example.test", password: PW });
const issued = await post("/integrations/odoo/accounts/31/reset-password-link", { ...forgery }, admin.cookie);
const e3 = entry(/generated a password reset link/);
check("CONTROL a signed-in route records the session account, not the body", [200, "Harness Admin", 1], [issued.status, e3?.actor ?? "<no entry>", e3?.actorAccountId ?? null]);

await stop();
let pass = 0;
for (const r of results) { if (r.ok) pass += 1; console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.n}: want=${r.want} got=${r.got}${r.note ? `  (${r.note})` : ""}`); }
console.log(`\nt2 1852 unauthenticated audit actor: ${pass}/${results.length} passed  (APP=${APP})`);
process.exit(pass === results.length ? 0 : 1);
