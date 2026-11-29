// R-36 — the write environment gate is keyed on the configured database, not a URL rendering.
//
// This harness never contacts Odoo or the incident host. It points the app at a dead loopback port
// and proves the gate's decision before the connection attempt: the allowlisted test database must
// reach the dead Odoo call (502), while a non-allowlisted or missing database must be refused (403).
// The refusal must also be distinguishable and visible in the server log.
import fs from "node:fs";
import os from "node:os";
import net from "node:net";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PW = "r36-fixture-password-not-a-credential";
const ODOO_URL = loopbackOdooUrl("http://127.0.0.1:1");
const TEST_DB = "kozmandb";

let pass = 0, fail = 0;
function check(label, want, got) {
  const ok = JSON.stringify(want) === JSON.stringify(got);
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) console.log(`      want ${JSON.stringify(want)}\n      got  ${JSON.stringify(got)}`);
}
const hash = (pw) => {
  const salt = crypto.randomBytes(16).toString("hex");
  return `${salt}:${crypto.scryptSync(pw, salt, 64).toString("hex")}`;
};
const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once("error", reject);
  server.listen(0, "127.0.0.1", () => {
    const port = server.address().port;
    server.close(() => resolve(port));
  });
});

function seed() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "r36-write-gate-"));
  const DATA_DIR = path.join(root, "data");
  const SESSION_DIR = path.join(root, "sessions");
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(SESSION_DIR, { recursive: true });
  const role = {
    key: "manager", label: "Manager", rank: 2, allowedPages: ["dashboard"],
    actions: ["manageClientContacts", "runFirmWideJobs"], reviewer: true,
    canAssign: true, locked: false, protected: true, isCustom: false
  };
  fs.writeFileSync(path.join(DATA_DIR, "roles.json"), JSON.stringify([role], null, 2));
  fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([{
    id: 3601, name: "R36 manager", email: "manager@r36.fixture", role: "manager", roleKey: "manager",
    allowedPages: null, clientId: null, portalCategories: null, status: "active", inviteToken: null,
    passwordHash: hash(PW), createdAt: "2026-08-18T00:00:00.000Z", invitedBy: "r36"
  }], null, 2));
  return { root, DATA_DIR, SESSION_DIR };
}

async function boot(db) {
  const { DATA_DIR, SESSION_DIR } = seed();
  const port = await freePort();
  const env = { ...process.env, DATA_DIR, SESSION_DIR, ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: db,
    ODOO_USERNAME: "fixture", ODOO_API_KEY: "fixture", API_PORT: String(port), NODE_ENV: "test",
    SESSION_SECRET: "r36-fixture-session-secret-not-real",
    AZURE_CLIENT_ID: "00000000-0000-0000-0000-000000000000",
    AZURE_TENANT_ID: "common",
    AZURE_CLIENT_SECRET: "r36-fixture-client-secret-not-real",
    AZURE_REDIRECT_URI: `http://127.0.0.1:${port}/auth/callback` };
  for (const key of Object.keys(env)) if (/^SMTP_|^ADMIN_|^R1[234]_/.test(key)) delete env[key];
  const child = spawn(process.execPath, [path.join(APP, "server", "index.js")], {
    cwd: APP, env, stdio: ["ignore", "pipe", "pipe"]
  });
  let log = "";
  child.stdout.on("data", (d) => { log += d; });
  child.stderr.on("data", (d) => { log += d; });
  const ready = new Promise((resolve) => {
    const timeout = setTimeout(() => resolve(false), 20000);
    const tick = setInterval(() => {
      if (/running on http/i.test(log)) { clearTimeout(timeout); clearInterval(tick); resolve(true); }
    }, 50);
    child.once("exit", () => { clearTimeout(timeout); clearInterval(tick); resolve(false); });
  });
  if (!await ready) throw new Error(`server did not boot\n${log}`);
  let cookie = "";
  const call = async (method, url, body) => {
    const response = await fetch(`http://127.0.0.1:${port}${url}`, {
      method, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const set = response.headers.getSetCookie?.() || [];
    if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
    let payload = null;
    try { payload = await response.json(); } catch { /* status-only response */ }
    return { status: response.status, code: payload?.code || null };
  };
  await call("POST", "/integrations/odoo/signin", { email: "manager@r36.fixture", password: PW });
  const result = await call("POST", "/integrations/odoo/client-contacts", { name: "R36 probe" });
  child.kill();
  return { result, log };
}

const allowed = await boot(TEST_DB);
check("loopback URL with the allowlisted test database reaches Odoo instead of the environment gate", 502, allowed.result.status);
check("allowlisted write is not mislabeled as an environment refusal", null, allowed.result.code);

const wrong = await boot("production");
check("non-allowlisted database is refused before any Odoo call", 403, wrong.result.status);
check("non-allowlisted database has a distinct environment code", "ODOO_NOT_TEST_DATABASE", wrong.result.code);
check("every refused write is logged with the database reason", true, /\[env-refusal\] write blocked: database/.test(wrong.log));

const missing = await boot("");
check("missing database configuration is refused closed", 403, missing.result.status);
check("missing database configuration has the same environment code", "ODOO_NOT_TEST_DATABASE", missing.result.code);
check("missing database refusal is logged", true, /\[env-refusal\] write blocked: ODOO_DB is not configured/.test(missing.log));

console.log(`\nR-36 write-gate matrix: ${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
