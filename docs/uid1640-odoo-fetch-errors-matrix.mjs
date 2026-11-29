// UID 1640 — Odoo directory fetch failures must reach the /data errors[] payload.
//
// The server is real; only Odoo is a loopback JSON-RPC mock. The mock can fail exactly one model at
// a time, so each of companies/departments/employees is independently measured. It also returns valid
// empty arrays when no failure is selected, proving empty success is not reclassified as an error.
// Run: node docs/uid1640-odoo-fetch-errors-matrix.mjs
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "uid1640-data-"));
const SESSION_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "uid1640-sessions-"));
const MOCK_PORT = Number(process.env.UID1640_MOCK_PORT || 5171);
const API_PORT = Number(process.env.UID1640_API_PORT || 5170);
const PW = "Uid1640Pass123!";
const BASE = `http://127.0.0.1:${API_PORT}`;
let failureModel = null;
let mock;
let srv;

const hash = (password) => {
  const salt = crypto.randomBytes(16).toString("hex");
  return `${salt}:${crypto.scryptSync(password, salt, 64).toString("hex")}`;
};
const account = {
  id: 1, name: "UID 1640 Admin", email: "uid1640-admin@example.test", role: "Administrator", roleKey: "admin",
  allowedPages: null, clientId: null, inviteToken: null, status: "active", createdAt: new Date().toISOString(),
  invitedBy: "uid1640", passwordHash: hash(PW),
};
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([account], null, 2));

function jsonRpc(req, res) {
  let body = "";
  req.on("data", (chunk) => { body += chunk; });
  req.on("end", () => {
    let result = true;
    let error = null;
    try {
      const { params } = JSON.parse(body || "{}");
      if (params?.service === "common") result = 2;
      else if (params?.service === "object" && params.method === "execute_kw") {
        const [, , , model, method] = params.args || [];
        if (method === "search_read" && model === failureModel) {
          error = { data: { message: `UID 1640 simulated failure for ${model}` } };
        } else if (method === "search_read") {
          result = [];
        } else if (method === "read") {
          result = [];
        } else if (method === "search_count") {
          result = 0;
        }
      }
    } catch (e) {
      error = { data: { message: e.message } };
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(error ? { jsonrpc: "2.0", id: 1, error } : { jsonrpc: "2.0", id: 1, result }));
  });
}

function check(label, expected, actual, note = "") {
  const ok = expected === actual;
  results.push({ label, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${note ? ` — ${note}` : ""}`);
}

const results = [];
try {
  mock = http.createServer(jsonRpc);
  await new Promise((resolve, reject) => { mock.once("error", reject); mock.listen(MOCK_PORT, "127.0.0.1", resolve); });
  const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/144.21.58.183`);
  const env = {
    ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development", ODOO_URL: loopbackOdooUrl(ODOO_URL),
    ODOO_DB: "mock", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
    ADMIN_EMAIL: "", ADMIN_PASSWORD: "", AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111",
    AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222", AZURE_CLIENT_SECRET: "uid1640-harness",
    AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback`,
  };
  srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
  let logs = "";
  srv.stdout.on("data", (chunk) => { logs += chunk; });
  srv.stderr.on("data", (chunk) => { logs += chunk; });
  for (let i = 0; i < 80; i += 1) {
    try { const probe = await fetch(`${BASE}/integrations/odoo/me`); if (probe.status === 401 || probe.ok) break; }
    catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
    if (i === 79) throw new Error(`server did not boot\n${logs}`);
  }
  const login = await fetch(`${BASE}/integrations/odoo/signin`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: account.email, password: PW }),
  });
  const cookie = (login.headers.get("set-cookie") || "").split(";")[0];
  check("admin sign-in succeeds", true, login.ok, `status=${login.status}`);

  async function load() {
    const response = await fetch(`${BASE}/integrations/odoo/data`, { headers: { Cookie: cookie } });
    return { status: response.status, body: await response.json() };
  }

  failureModel = null;
  const empty = await load();
  check("control: successful empty Odoo results return 200", 200, empty.status);
  for (const section of ["companies", "departments", "employees"]) {
    check(`control: successful empty ${section} result remains an array`, true, Array.isArray(empty.body[section]));
    check(`control: successful empty ${section} result has no error`, false,
      empty.body.errors.some((entry) => entry.section === section));
  }

  for (const [model, section] of [["res.company", "companies"], ["hr.department", "departments"], ["hr.employee", "employees"]]) {
    failureModel = model;
    const failed = await load();
    const detail = failed.body.errors.find((entry) => entry.section === section);
    check(`${section} fetch failure still returns the data envelope`, 200, failed.status);
    check(`${section} fetch failure leaves the section at its safe empty value`, true, Array.isArray(failed.body[section]) && failed.body[section].length === 0);
    check(`${section} fetch failure is present in errors[]`, true, Boolean(detail));
    check(`${section} failure detail names load_failed`, "load_failed", detail?.code);
    check(`${section} failure detail explains the section could not load`, "Unable to load this section.", detail?.message);
  }
} finally {
  if (srv && !srv.killed) { srv.kill(); await new Promise((resolve) => srv.once("exit", resolve)); }
  if (mock) await new Promise((resolve) => mock.close(resolve));
  fs.rmSync(DATA_DIR, { recursive: true, force: true });
  fs.rmSync(SESSION_DIR, { recursive: true, force: true });
}

const passed = results.filter((result) => result.ok).length;
const failed = results.length - passed;
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
