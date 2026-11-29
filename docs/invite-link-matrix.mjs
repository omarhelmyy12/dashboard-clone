// A-2 / UID 1202 — an operator with manageMembers can retrieve an INVITED account's sign-up link.
//
// ISOLATED HARNESS. Loopback mock + the real server. Never contacts 144.21.58.183 — the host string
// sits in ODOO_URL's PATH so writes are permitted, and the parsed hostname is asserted loopback.
//
// WHY A RETRIEVE ACTION AND NOT "RETURN IT ON CREATE".
// R-4 removed the token from the POST /invites response deliberately: /invites/:token/complete is
// unauthenticated by design, so whoever holds the token can set that account's password. Returning it
// on create made the INVITER able to activate the account without ever seeing an inbox. Restoring that
// exact shape would undo the fix. A single retrieve action is used instead because it is ONE issuing
// path (so one place to bound and one place to audit), it survives the dialog being closed, and it is
// what the member-row control will reuse.
//
// The residual is stated in the branch doc rather than hidden: with SMTP unavailable, an operator who
// can invite can also activate what they invited. The bounds below are what keep that from being an
// ESCALATION — the same boundary that governs inviting governs retrieving.
//
// Run: node docs/invite-link-matrix.mjs
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = process.env.A2_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DATA_DIR = path.join(os.tmpdir(), "kozman-a2-data");
const SESSION_DIR = path.join(os.tmpdir(), "kozman-a2-sessions");
const MOCK_PORT = Number(process.env.A2_MOCK_PORT || 5141);
const API_PORT = Number(process.env.A2_API_PORT || 5140);
const PW = "TestPass123!";
const BASE = `http://127.0.0.1:${API_PORT}`;
const APP_BASE_URL = "https://invites.example.test";

const TOKEN_EMP = "a2tokenemployee0000000000000000000000000000aaaa";
const TOKEN_ADM = "a2tokenadmin00000000000000000000000000000000bbbb";
const TOKEN_OLD = "a2tokenexpired0000000000000000000000000000000ccc";
const TOKEN_WRONG_ACTION = "a2tokenwrongaction00000000000000000000000000dddd";

const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    let out = null;
    try {
      const { params } = JSON.parse(body || "{}");
      if (params?.service === "common") out = 2;
      else if (params?.service === "object" && params.method === "execute_kw") {
        const [, , , , method] = params.args;
        out = method === "fields_get" ? {} : method === "search_count" ? 0 : [];
      } else out = true;
    } catch { out = true; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: out }));
  });
});
mock.on("error", (e) => { console.error("MOCK LISTEN FAILED:", e.code || e.message, MOCK_PORT); process.exit(1); });
await new Promise((r, j) => { mock.once("error", j); mock.listen(MOCK_PORT, "127.0.0.1", r); });

const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const now = new Date().toISOString();
const tokenHash = (token) => crypto.createHash("sha256").update(token).digest("hex");
const liveInviteFields = (token, issuedAt = now) => ({ inviteTokenHash: tokenHash(token),
  inviteTokenAction: "dashboard-account-invitation", inviteIssuedAt: issuedAt,
  inviteExpiresAt: new Date(Date.parse(issuedAt) + 72 * 60 * 60 * 1000).toISOString(), inviteUsedAt: null });
const acct = (o) => ({ allowedPages: null, clientId: null,
  passwordHash: null, createdAt: now, invitedBy: "a2", ...o });
const accounts = [
  acct({ id: 1, name: "Admin", email: "admin@example.test", role: "Administrator", roleKey: "admin", status: "active", passwordHash: hash(PW) }),
  acct({ id: 2, name: "Ops", email: "ops@example.test", role: "Operations", roleKey: "operations", status: "active", passwordHash: hash(PW) }),
  acct({ id: 3, name: "Emp", email: "emp@example.test", role: "Employee", roleKey: "employee", status: "active", passwordHash: hash(PW) }),
  // targets
  acct({ id: 10, name: "Invited Employee", email: "inv.emp@example.test", role: "Employee", roleKey: "employee", status: "invited", ...liveInviteFields(TOKEN_EMP) }),
  acct({ id: 11, name: "Invited Admin", email: "inv.adm@example.test", role: "Administrator", roleKey: "admin", status: "invited", ...liveInviteFields(TOKEN_ADM) }),
  acct({ id: 12, name: "Active Employee", email: "act.emp@example.test", role: "Employee", roleKey: "employee", status: "active", passwordHash: hash(PW) }),
  acct({ id: 13, name: "Stale Invite", email: "old.emp@example.test", role: "Employee", roleKey: "employee", status: "invited", ...liveInviteFields(TOKEN_OLD, "2026-01-01T00:00:00.000Z") }),
  acct({ id: 14, name: "Wrong Action", email: "wrong.action@example.test", role: "Employee", roleKey: "employee", status: "invited",
    ...liveInviteFields(TOKEN_WRONG_ACTION), inviteTokenAction: "dashboard-password-reset" }),
];
for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify(accounts, null, 1));

const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/144.21.58.183`);
{ const u = new URL(ODOO_URL); if (u.hostname !== "127.0.0.1") { console.error("ABORT: not loopback:", u.hostname); process.exit(1); }
  console.log(`[safety] Odoo target host = ${u.hostname}:${u.port} (loopback mock). Live host never contacted.`); }
const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
  ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "kozmandb", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
  ADMIN_EMAIL: "", ADMIN_PASSWORD: "", APP_BASE_URL,
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "harness-dummy", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` };

const srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
let logs = ""; srv.stdout.on("data", (d) => (logs += d)); srv.stderr.on("data", (d) => (logs += d));
const up = async () => { for (let i = 0; i < 80; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); if (r.status === 401 || r.ok) return true; } catch {} await new Promise((r) => setTimeout(r, 250)); } return false; };
async function signIn(email) {
  const r = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: PW }) });
  const c = (r.headers.get("set-cookie") || "").split(";")[0];
  if (!c) throw new Error("no cookie for " + email);
  return c;
}
const linkFor = async (id, cookie) => {
  const r = await fetch(`${BASE}/integrations/odoo/accounts/${id}/invite-link`, { method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie }, body: "{}" });
  let j = {}; try { j = await r.json(); } catch {}
  return { status: r.status, json: j };
};

const results = [];
const check = (n, want, got, note = "") => results.push({ n, want: String(want), got: String(got), ok: String(want) === String(got), note });

if (!(await up())) { console.error("SERVER DID NOT BOOT:\n" + logs.split("\n").slice(-25).join("\n")); process.exit(2); }
const ADMIN = await signIn("admin@example.test");
const OPS = await signIn("ops@example.test");
const EMP = await signIn("emp@example.test");

// ── the feature ──────────────────────────────────────────────────────────────────────────────────
const ok = await linkFor(10, ADMIN);
check("A2 admin gets the invited link", 200, ok.status, ok.json.error || "");
const issuedToken = (() => { try { return new URL(ok.json.inviteLink).searchParams.get("invite") || ""; } catch { return ""; } })();
check("A2 response returns one fresh token", true, issuedToken.length >= 32 && issuedToken !== TOKEN_EMP, "replacement token returned only here");
// the link is LIVE, not just well-formed: the public validator accepts it
const validate = await fetch(`${BASE}/integrations/odoo/invites/${issuedToken}`);
check("A2 the link actually resolves", 200, validate.status, "unauthenticated GET /invites/:token");
const validatedInvite = await validate.json();
check("A2 token resolves only its bound account", "inv.emp@example.test", validatedInvite.invite?.email, "account binding");
check("A2 replacement revokes the prior unused token", 404, (await fetch(`${BASE}/integrations/odoo/invites/${TOKEN_EMP}`)).status, "old hash no longer stored");
// APP_BASE_URL was documented in .env.example and read nowhere; it is now the host authority when set,
// so a link cannot inherit whatever origin the operator happened to invite from.
check("A2 APP_BASE_URL pins the link host", true, String(ok.json.inviteLink || "").startsWith(APP_BASE_URL), APP_BASE_URL);

// ── bounds ───────────────────────────────────────────────────────────────────────────────────────
check("A2 no manageMembers => refused", 403, (await linkFor(10, EMP)).status, "employee");
const rank = await linkFor(11, OPS);
check("A2 lower rank cannot get an ADMIN's link", 403, rank.status, "operations -> invited admin");
check("A2 ACTIVE target refused", 400, (await linkFor(12, ADMIN)).status, "scope: invited accounts only");
check("A2 expired token is refused", 404, (await fetch(`${BASE}/integrations/odoo/invites/${TOKEN_OLD}`)).status, "expired credential");
check("A2 invited account can receive a replacement after expiry", 200, (await linkFor(13, ADMIN)).status, "replacement revokes stale state");
check("A2 wrong-action token is refused", 404, (await fetch(`${BASE}/integrations/odoo/invites/${TOKEN_WRONG_ACTION}`)).status, "action binding");

// ── the token must not leak into the ledger or the logs ──────────────────────────────────────────
// Tolerant read: at base the route does not exist, so nothing is written and the file is absent.
// The rows below must then FAIL and be reported, not crash the run.
let ledger = [];
try { ledger = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "audit-log.json"), "utf8")) || []; } catch { ledger = []; }
const mine = ledger.filter((e) => /invite link/i.test(String(e.message || "")));
check("LEDGER issuance recorded", true, mine.length >= 1, `${mine.length} entry(ies)`);
check("LEDGER names the actor", "Admin", mine[0]?.actor ?? "<none>");
check("LEDGER names the target by stable ID", true, /account #10\b/i.test(String(mine[0]?.message || "")), String(mine[0]?.message || "").slice(0, 56));
check("LEDGER category is security", "security", mine[0]?.category ?? "<none>");
check("LEDGER contains NO plaintext token, hash or URL", false,
  [TOKEN_EMP, issuedToken, tokenHash(issuedToken), ok.json.inviteLink].some((secret) => JSON.stringify(ledger).includes(secret)), "grepped the whole ledger");
check("LOGS contain NO plaintext token, hash or URL", false,
  [TOKEN_EMP, issuedToken, tokenHash(issuedToken), ok.json.inviteLink].some((secret) => logs.includes(secret)), "grepped all server stdout+stderr");
const storedBeforeUse = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "accounts.json"), "utf8")).find((x) => x.id === 10);
check("STORE contains only the invitation hash at rest", true, !Object.hasOwn(storedBeforeUse, "inviteToken")
  && storedBeforeUse.inviteTokenHash === tokenHash(issuedToken) && !JSON.stringify(storedBeforeUse).includes(issuedToken), "hash/action/expiry persisted");

// ── the CONSUME half, so A-4 documents measured behaviour rather than read behaviour ─────────────
const complete = await fetch(`${BASE}/integrations/odoo/invites/${issuedToken}/complete`, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: "NewPass1234!", confirmation: "NewPass1234!" }),
});
check("CONSUME completing the invite succeeds", 200, complete.status, "unauthenticated, by design");
const after = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "accounts.json"), "utf8")).find((x) => x.id === 10);
check("CONSUME account becomes active", "active", after?.status ?? "<gone>", "recorded on disk");
check("CONSUME plaintext token remains absent", false, Object.hasOwn(after || {}, "inviteToken"), "single-use hash state");
check("CONSUME token is marked used", true, Boolean(after?.inviteUsedAt), "single-use state persisted");
// Sign in with the password THE INVITEE chose, not the harness default — the whole point of the flow
// is that nobody else knows it.
const invitedSignin = await fetch(`${BASE}/integrations/odoo/signin`, {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email: "inv.emp@example.test", password: "NewPass1234!" }),
});
check("CONSUME the invitee can now sign in", 200, invitedSignin.status, "with the password THEY set");
// reuse and post-consumption retrieval
const reuse = await fetch(`${BASE}/integrations/odoo/invites/${issuedToken}/complete`, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: "Attacker1234!", confirmation: "Attacker1234!" }),
});
check("CONSUME reuse refused", 404, reuse.status, "same token a second time");
check("CONSUME link refused once active", 400, (await linkFor(10, ADMIN)).status, "now an active account");

const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.n, 40)} want=${pad(r.want, 10)} got=${pad(r.got, 10)} ${r.note}`); }
console.log(`\n${pass}/${results.length} passed  (APP=${APP}, node ${process.version})`);
srv.kill(); mock.close();
process.exit(pass === results.length ? 0 : 1);
