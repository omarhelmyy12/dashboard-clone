// Independent transaction probe. Each run uses a fresh DATA_DIR and injects one failure point.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";
const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."); const password = "Workspace-Fault-Password-123!";
const hash = (v) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(v, s, 64).toString("hex")}`; };
const points = ["ticket-store", "message-store", "attachment-store", "attachment-file", "commit-ticket-store", "commit-message-store", "commit-attachment-store", "commit-attachment-file"];
const bytes = (p) => fs.existsSync(p) ? fs.readFileSync(p) : null;
let passed = 0;
for (let n = 0; n < points.length; n += 1) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "workspace-fault-")); const data = path.join(root, "data"); const sessions = path.join(root, "sessions"); const port = 5910 + n; fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(sessions, { recursive: true });
  const salt = crypto.randomBytes(16).toString("hex"); const admin = { id: 1, name: "Fault Admin", email: "fault-admin@test", role: "Administrator", roleKey: "admin", companyId: 101, status: "active", passwordHash: hash(password) }; const recipient = { id: 2, name: "Fault Recipient", email: "fault-recipient@test", role: "Employee", roleKey: "employee", companyId: 101, status: "active", passwordHash: hash(password) }; fs.writeFileSync(path.join(data, "accounts.json"), JSON.stringify([admin, recipient]));
  const stores = ["support-tickets.json", "support-ticket-messages.json", "support-ticket-attachments.json"].map((f) => path.join(data, f)); const before = stores.map(bytes); let child; let log = "";
  try {
    child = spawn(process.execPath, ["server/index.js"], { cwd: APP, env: { ...process.env, DATA_DIR: data, SESSION_DIR: sessions, API_PORT: String(port), PORT: String(port), NODE_ENV: "development", WORKSPACE_FAIL_POINT: points[n], ODOO_URL: loopbackOdooUrl("http://127.0.0.1:1"), ODOO_DB: "none", ODOO_USERNAME: "none", ODOO_PASSWORD: "none", AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222", AZURE_CLIENT_SECRET: "workspace-fault", AZURE_REDIRECT_URI: `http://127.0.0.1:${port}/auth/callback` }, stdio: ["ignore", "pipe", "pipe"] }); child.stdout.on("data", (x) => { log += x; }); child.stderr.on("data", (x) => { log += x; });
    let ready = false; for (let i = 0; i < 240; i += 1) { try { if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) { ready = true; break; } } catch {} await new Promise((r) => setTimeout(r, 25)); } assert.equal(ready, true, `server booted at ${points[n]}: ${log}`);
    const signin = await fetch(`http://127.0.0.1:${port}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: admin.email, password }) }); const cookie = (signin.headers.get("set-cookie") || "").split(";")[0];
    const response = await fetch(`http://127.0.0.1:${port}/integrations/odoo/support/tickets`, { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify({ recipientAccountId: 2, subject: "x", message: "x", priority: "low", idempotencyKey: "fault-key", attachment: { fileName: "x.pdf", mimeType: "application/pdf", data: "JVBERi0xLjQ=" } }) });
    assert.equal(response.status, 500, `${points[n]} must fail safely`);
    for (let i = 0; i < stores.length; i += 1) { assert.deepEqual(bytes(stores[i]), before[i], `${points[n]} restored ${path.basename(stores[i])}`); } assert.equal(fs.existsSync(path.join(data, "support-attachments")), false, `${points[n]} leaves no attachment directory`); passed += 1; console.log(`PASS ${points[n]} leaves no partial state or orphan file`);
  } finally { if (child && !child.killed) child.kill("SIGTERM"); fs.rmSync(root, { recursive: true, force: true }); }
}
console.log(`Personal workspace fault-injection matrix: ${passed}/${points.length} checks pass`);
