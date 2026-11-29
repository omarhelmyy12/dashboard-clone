// Independent fail-closed audit matrix. Every case uses a fresh disposable DATA_DIR.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const password = "Audit-Failure-Test-Password-123!";
const hash = (value) => { const salt = crypto.randomBytes(16).toString("hex"); return `${salt}:${crypto.scryptSync(value, salt, 64).toString("hex")}`; };
const account = (id, name, email, roleKey) => ({ id, name, email, role: roleKey === "admin" ? "Administrator" : "Employee", roleKey, companyId: 101, allowedPages: null, clientId: null, status: "active", passwordHash: hash(password), createdAt: new Date().toISOString() });
const file = (name, value) => path.join(name, value);
const pdf = Buffer.from("%PDF-1.4 disposable").toString("base64");
const cases = ["personal-create", "personal-update", "personal-delete", "ticket-create", "ticket-update", "ticket-status", "ticket-message", "ticket-attachment", "ticket-delete"];
const failureMode = process.env.AUDIT_FAILURE_MODE || "unwritable";
let passed = 0;
const check = (ok, message) => { assert.equal(ok, true, message); passed += 1; console.log(`PASS ${message}`); };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
for (let index = 0; index < cases.length; index += 1) {
  const name = cases[index]; const root = fs.mkdtempSync(path.join(os.tmpdir(), `workspace-audit-${name}-`)); const data = path.join(root, "data"); const sessions = path.join(root, "sessions"); const port = 5920 + index; const base = `http://127.0.0.1:${port}`; let child; let output = "";
  try {
    fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(sessions, { recursive: true });
    fs.writeFileSync(path.join(data, "accounts.json"), JSON.stringify([account(1, "Audit Admin", "admin@audit.test", "admin"), account(2, "Audit Employee", "employee@audit.test", "employee"), account(3, "Second Employee", "second@audit.test", "employee")], null, 2));
    fs.writeFileSync(path.join(data, "personal-tasks.json"), JSON.stringify([{ id: 1, ownerAccountId: 2, title: "baseline", description: "baseline", status: "open", priority: "medium", dueDate: null, createdAt: new Date().toISOString(), completedAt: null }], null, 2));
    fs.writeFileSync(path.join(data, "support-tickets.json"), JSON.stringify([{ ticketId: "SUP-000001", idempotencyKey: "baseline", requestFingerprint: "baseline", requesterAccountId: 2, recipientAccountId: 1, subject: "baseline", message: "baseline", priority: "medium", dueDate: null, status: "open", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }], null, 2));
    fs.writeFileSync(path.join(data, "support-ticket-messages.json"), JSON.stringify([{ id: "SUP-000001-1", ticketId: "SUP-000001", authorAccountId: 2, body: "baseline", createdAt: new Date().toISOString() }], null, 2));
    fs.writeFileSync(path.join(data, "support-ticket-attachments.json"), "[]");
    if (name === "ticket-create") fs.unlinkSync(path.join(data, "support-tickets.json"));
    if (name === "ticket-create" && index === 3) fs.mkdirSync(path.join(data, "audit-log.json"));
    child = spawn(process.execPath, ["server/index.js"], { cwd: APP, env: { ...process.env, WORKSPACE_FAIL_AUDIT: index === 3 ? "" : failureMode, DATA_DIR: data, SESSION_DIR: sessions, API_PORT: String(port), PORT: String(port), NODE_ENV: "development", ODOO_URL: loopbackOdooUrl("http://127.0.0.1:1"), ODOO_DB: "none", ODOO_USERNAME: "none", ODOO_PASSWORD: "none", AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222", AZURE_CLIENT_SECRET: "audit-matrix", AZURE_REDIRECT_URI: `http://127.0.0.1:${port}/auth/callback` }, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", (chunk) => { output += chunk; }); child.stderr.on("data", (chunk) => { output += chunk; });
    let ready = false; for (let i = 0; i < 240; i += 1) { try { if ((await fetch(`${base}/health`)).ok) { ready = true; break; } } catch {} await sleep(50); } if (!ready) throw new Error(`server did not boot\n${output}`);
    const login = async (email) => { const response = await fetch(`${base}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) }); assert.equal(response.ok, true); return (response.headers.get("set-cookie") || "").split(";")[0]; };
    const call = async (cookie, method, url, body) => { const response = await fetch(`${base}${url}`, { method, headers: { Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify(body) }); return { status: response.status, body: await response.json().catch(() => ({})) }; };
    const employee = await login("employee@audit.test"); const admin = await login("admin@audit.test");
    const request = name === "personal-create" ? call(employee, "POST", "/integrations/odoo/personal-tasks", { title: "audit fail", dueDate: "2099-01-01" })
      : name === "personal-update" ? call(employee, "PATCH", "/integrations/odoo/personal-tasks/1", { title: "changed" })
      : name === "personal-delete" ? call(employee, "DELETE", "/integrations/odoo/personal-tasks/1", {})
      : name === "ticket-create" ? call(employee, "POST", "/integrations/odoo/support/tickets", { recipientAccountId: 1, subject: "audit fail", message: "audit fail", idempotencyKey: "audit-fail-create", attachment: { fileName: "fail.pdf", mimeType: "application/pdf", data: pdf } })
      : name === "ticket-update" ? call(admin, "PATCH", "/integrations/odoo/support/tickets/SUP-000001", { dueDate: "2099-01-02" })
      : name === "ticket-status" ? call(admin, "PATCH", "/integrations/odoo/support/tickets/SUP-000001/status", { status: "in_progress" })
      : name === "ticket-message" ? call(admin, "POST", "/integrations/odoo/support/tickets/SUP-000001/messages", { body: "audit fail" })
      : name === "ticket-attachment" ? call(admin, "POST", "/integrations/odoo/support/tickets/SUP-000001/attachments", { attachment: { fileName: "fail.pdf", mimeType: "application/pdf", data: pdf } })
      : call(admin, "DELETE", "/integrations/odoo/support/tickets/SUP-000001", {});
    const result = await request; check(result.status === 500, `${name} refuses when audit persistence fails`);
    for (const store of ["personal-tasks.json", "support-tickets.json", "support-ticket-messages.json", "support-ticket-attachments.json"]) { const expected = store === "personal-tasks.json" || store === "support-ticket-messages.json" ? 1 : (store === "support-tickets.json" && name !== "ticket-create" ? 1 : 0); const target = path.join(data, store); check(expected === 0 ? (!fs.existsSync(target) || JSON.parse(fs.readFileSync(target, "utf8")).length === 0) : fs.existsSync(target) && JSON.parse(fs.readFileSync(target, "utf8")).length === expected, `${name} leaves ${store} unchanged`); }
    check(!fs.existsSync(path.join(data, "support-attachments")) || fs.readdirSync(path.join(data, "support-attachments")).length === 0, `${name} leaves no orphan attachment files`);
  } finally { if (child && !child.killed) child.kill(); try { fs.rmSync(root, { recursive: true, force: true }); } catch {} }
}
console.log(`Audit failure matrix: ${passed}/${cases.length * 6} checks pass`);
