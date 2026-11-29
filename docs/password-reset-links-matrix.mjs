// Password reset links — isolated regression matrix.
// Runs only against a disposable DATA_DIR and never sends mail or calls Odoo.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "password-reset-links-"));
const DATA_DIR = path.join(root, "data");
const SESSION_DIR = path.join(root, "sessions");
const PORT = 5884;
const BASE = `http://127.0.0.1:${PORT}`;
const OLD = "Old-password-only-1!";
const hash = (password) => { const salt = crypto.randomBytes(16).toString("hex"); return `${salt}:${crypto.scryptSync(password, salt, 64).toString("hex")}`; };
const account = (id, name, email, roleKey, password) => ({ id, name, email, role: roleKey, roleKey, allowedPages: null, clientId: null, status: "active", passwordHash: hash(password), createdAt: new Date().toISOString(), invitedBy: "password-reset-matrix" });
fs.mkdirSync(DATA_DIR, { recursive: true }); fs.mkdirSync(SESSION_DIR, { recursive: true });
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([account(1, "Matrix Administrator", "admin@reset.test", "admin", OLD), account(2, "Matrix Manager", "manager@reset.test", "manager", OLD)], null, 2));
fs.writeFileSync(path.join(DATA_DIR, "audit-log.json"), "[]");

let child; let passed = 0;
const check = (condition, message) => { assert.equal(condition, true, message); passed += 1; console.log(`PASS ${message}`); };
const json = async (r) => r.json().catch(() => ({}));
const login = async (email, password) => { const r = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) }); return { r, body: await json(r), cookie: (r.headers.get("set-cookie") || "").split(";")[0] }; };
const call = async (cookie, method, url, body) => { const r = await fetch(`${BASE}${url}`, { method, headers: { Cookie: cookie, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, body: await json(r) }; };
const diskAccounts = () => JSON.parse(fs.readFileSync(path.join(DATA_DIR, "accounts.json"), "utf8"));
const diskAudit = () => JSON.parse(fs.readFileSync(path.join(DATA_DIR, "audit-log.json"), "utf8"));
try {
  child = spawn(process.execPath, ["server/index.js"], { cwd: APP, env: { DOTENV_CONFIG_PATH: path.join(root, "no-production-env-file"), DATA_DIR, SESSION_DIR, API_PORT: String(PORT), PORT: String(PORT), NODE_ENV: "development", PASSWORD_RESET_TTL_MS: "2000", ODOO_URL: loopbackOdooUrl("http://127.0.0.1:1"), ODOO_DB: "none", ODOO_USERNAME: "none", ODOO_PASSWORD: "none", SESSION_SECRET: "password-reset-matrix-secret", AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222", AZURE_CLIENT_SECRET: "password-reset-matrix-azure-secret", AZURE_REDIRECT_URI: `http://127.0.0.1:${PORT}/auth/callback` }, stdio: ["ignore", "pipe", "pipe"] });
  let logs = ""; child.stdout.on("data", (x) => { logs += x; }); child.stderr.on("data", (x) => { logs += x; });
  let up = false; for (let i = 0; i < 240; i += 1) { try { if ((await fetch(`${BASE}/health`)).status === 200) { up = true; break; } } catch {} await new Promise((r) => setTimeout(r, 50)); }
  if (!up) throw new Error(`server did not boot\n${logs}`);
  const admin = await login("admin@reset.test", OLD); check(admin.r.status === 200 && Boolean(admin.cookie), "existing sign-in behavior remains intact");
  const me = await call(admin.cookie, "GET", "/integrations/odoo/me"); check(me.status === 200 && me.body.account.roleKey === "admin", "Administrator session is established");

  const first = await call(admin.cookie, "POST", "/integrations/odoo/accounts/2/reset-password-link", {});
  check(first.status === 200 && first.body.resetLink && !("password" in first.body), "Administrator reset-link generation returns no password");
  const firstToken = new URL(first.body.resetLink).searchParams.get("reset");
  check(new URL(first.body.resetLink).pathname === "/" && !new URL(first.body.resetLink).searchParams.has("next"), "reset links use only the approved application path");
  const compatibility = await call(admin.cookie, "POST", "/integrations/odoo/accounts/2/reset-password", {});
  check(compatibility.status === 200 && compatibility.body.resetLink && !("password" in compatibility.body), "legacy admin reset action is link-only");
  const stored = diskAccounts().find((a) => a.id === 2);
  const storedToken = new URL(compatibility.body.resetLink).searchParams.get("reset");
  const storedHash = crypto.createHash("sha256").update(storedToken, "utf8").digest("hex");
  check(storedToken && stored.passwordResetTokenHash === storedHash && stored.passwordResetTokenHash !== storedToken, "reset token is hashed at rest");
  check(stored.passwordResetAction === "dashboard-password-reset" && Date.parse(stored.passwordResetExpiresAt) > Date.now(), "token is action-bound and expiring");
  check(!JSON.stringify(diskAudit()).includes(firstToken) && !JSON.stringify(diskAudit()).includes(first.body.resetLink), "audit does not contain token or reset URL");

  const second = await call(admin.cookie, "POST", "/integrations/odoo/accounts/2/reset-password-link", {});
  const secondToken = new URL(second.body.resetLink).searchParams.get("reset");
  check(firstToken !== secondToken, "reset tokens are independently random");
  check((await fetch(`${BASE}/integrations/odoo/password-reset/${encodeURIComponent(firstToken)}`)).status === 400, "previous unused token is revoked");
  check((await fetch(`${BASE}/integrations/odoo/password-reset/${encodeURIComponent(secondToken)}`)).status === 200, "current token validates");
  check((await fetch(`${BASE}/integrations/odoo/password-reset/not-the-token`)).status === 400, "invalid token is rejected");

  const weak = await fetch(`${BASE}/integrations/odoo/password-reset/complete`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: secondToken, password: "weak", confirmation: "weak" }) });
  check(weak.status === 400, "weak password is rejected without consuming the token");
  const newPassword = "New-strong-password-42!";
  const oldManagerSession = await login("manager@reset.test", OLD);
  const done = await fetch(`${BASE}/integrations/odoo/password-reset/complete`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: secondToken, password: newPassword, confirmation: newPassword }) });
  const doneBody = await json(done);
  check(done.status === 200 && doneBody.ok === true, "valid token changes the password");
  check(Number(doneBody.endedSessions) >= 1 && (await call(oldManagerSession.cookie, "GET", "/integrations/odoo/me")).status === 401, "password reset invalidates active sessions");
  check((await login("manager@reset.test", OLD)).r.status === 401, "old password stops working");
  check((await login("manager@reset.test", newPassword)).r.status === 200, "new password signs in");
  const replay = await fetch(`${BASE}/integrations/odoo/password-reset/complete`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: secondToken, password: newPassword, confirmation: newPassword }) });
  check(replay.status === 400, "used token cannot be replayed");

  const existingForgot = await fetch(`${BASE}/integrations/odoo/password-reset/request`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "manager@reset.test" }) });
  const missingForgot = await fetch(`${BASE}/integrations/odoo/password-reset/request`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "missing@reset.test" }) });
  const existingBody = await json(existingForgot); const missingBody = await json(missingForgot);
  check(existingForgot.status === 200 && missingForgot.status === 200 && JSON.stringify(existingBody) === JSON.stringify(missingBody), "existing and nonexistent emails receive indistinguishable responses");
  const limitResults = []; for (let i = 0; i < 5; i += 1) { const r = await fetch(`${BASE}/integrations/odoo/password-reset/request`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: `limit-${i}@reset.test` }) }); limitResults.push(r.status); await r.arrayBuffer(); }
  check(limitResults.includes(429), "forgot-password requests are rate limited");

  const expired = await call(admin.cookie, "POST", "/integrations/odoo/accounts/2/reset-password-link", {}); const expiredToken = new URL(expired.body.resetLink).searchParams.get("reset");
  // Expiry is its own final case. The normal valid-reset flow above has completed before this token
  // is issued, so this wait never surrounds scrypt or session work and has a 200 ms safety margin.
  await new Promise((r) => setTimeout(r, 2200));
  check((await fetch(`${BASE}/integrations/odoo/password-reset/${encodeURIComponent(expiredToken)}`)).status === 400, "expired token is rejected");
  const audits = diskAudit(); check(audits.some((a) => /generated a password reset link/.test(a.message || "")) && audits.some((a) => /completed a password reset/.test(a.message || "")), "audit records reset actions without credential material");
  check(!audits.some((a) => /reset=|passwordResetToken|previewToken/.test(JSON.stringify(a))), "audit records contain neither reset tokens nor reset URLs");
  console.log(`Password reset links matrix: ${passed}/23 checks pass`);
} finally { if (child && !child.killed) child.kill("SIGTERM"); fs.rmSync(root, { recursive: true, force: true }); }
