// UID 1705 — authenticated reachability and route-local authorization under deny-by-default enforce mode.
// All state is disposable and the Odoo URL is a counting trap: any outbound call fails the matrix.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "uid1705-route-authority-"));
const data = path.join(root, "data");
const sessions = path.join(root, "sessions");
const port = 5907;
const base = `http://127.0.0.1:${port}`;
const password = "UID-1705-Disposable-Password!";
const hash = (value) => {
  const salt = crypto.randomBytes(16).toString("hex");
  return `${salt}:${crypto.scryptSync(value, salt, 64).toString("hex")}`;
};
const account = (id, name, email, roleKey) => ({
  id, name, email, role: roleKey === "admin" ? "Administrator" : "Employee", roleKey,
  companyId: 1,
  allowedPages: null, clientId: null, status: "active", passwordHash: hash(password),
  createdAt: new Date().toISOString(),
});

fs.mkdirSync(data, { recursive: true });
fs.mkdirSync(sessions, { recursive: true });
fs.writeFileSync(path.join(data, "accounts.json"), JSON.stringify([
  account(1, "Route Admin", "admin@uid1705.test", "admin"),
  account(2, "Alice", "alice@uid1705.test", "employee"),
  account(3, "Bob", "bob@uid1705.test", "employee"),
  account(4, "Charlie", "charlie@uid1705.test", "employee"),
], null, 2));

let child;
let pass = 0;
let output = "";
const odooCalls = [];
const odooTrap = http.createServer((req, res) => {
  odooCalls.push(`${req.method} ${req.url}`);
  res.writeHead(500, { "Content-Type": "application/json" });
  res.end('{"error":"Odoo must not be called"}');
});
const check = (message, expected, actual) => {
  assert.deepEqual(actual, expected, message);
  pass += 1;
  console.log(`PASS ${message}: ${JSON.stringify(actual)}`);
};
const request = async (cookie, method, url, body) => {
  const response = await fetch(`${base}${url}`, {
    method,
    headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json().catch(() => ({})) };
};
const login = async (email) => {
  const response = await fetch(`${base}/integrations/odoo/signin`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }),
  });
  assert.equal(response.status, 200, `login failed for ${email}`);
  return (response.headers.get("set-cookie") || "").split(";")[0];
};
const handler = (result, status) => ({ status: result.status, routeUndeclared: result.body?.code === "ROUTE_UNDECLARED" });

try {
  await new Promise((resolve, reject) => { odooTrap.once("error", reject); odooTrap.listen(0, "127.0.0.1", resolve); });
  const trapPort = odooTrap.address().port;
  child = spawn(process.execPath, ["server/index.js"], {
    cwd: APP,
    env: {
      ...process.env,
      WORKSPACE_TEST_MODE: "1",
      ROUTE_AUTHORITY_MODE: "enforce",
      DATA_DIR: data,
      SESSION_DIR: sessions,
      API_PORT: String(port),
      PORT: String(port),
      NODE_ENV: "development",
      ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${trapPort}`),
      ODOO_DB: "none",
      ODOO_USERNAME: "none",
      ODOO_PASSWORD: "none",
      AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111",
      AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
      AZURE_CLIENT_SECRET: "uid1705-matrix",
      AZURE_REDIRECT_URI: `${base}/auth/callback`,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => { output += chunk; });
  child.stderr.on("data", (chunk) => { output += chunk; });
  let ready = false;
  for (let i = 0; i < 240; i += 1) {
    try { if ((await fetch(`${base}/health`)).ok) { ready = true; break; } } catch {}
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(ready, true, `server did not boot\n${output}`);
  check("enforcement census is exactly clean", true,
    // Role split (t1/role-split, rebased onto main 330b850): + POST /integrations/odoo/accounts/:id/status (disable/enable, capability class): 92/75.
    // 83/66 since round 7: the old CRM screen's eight writes (all capability class) are retired.
    // 84/67 with both: the role split's status route (+1) and round 7's eight retired old-CRM writes (-8).
    // 85/68 since new CRM round 8: + POST /integrations/crm/delivery-rows/:id/retire (capability class).
    // 91/74 since new CRM rounds 5-6: + the four renewal writes (review, propose, renew, lapse) and PUT
    // /integrations/crm/renewal-settings (all capability class).
    // 86/69 since new CRM round 4b: + POST /integrations/crm/handovers/:id (capability class).
    // 85/68 since new CRM rounds 2-3: + start-work, sign and the three engagement writes (all capability class).
    // 80/63 since new CRM round 1b: + the five opportunity writes, PUT /integrations/crm/exchange-rate and
    // PATCH /integrations/crm/services/:templateId (all capability class). 73/56 since round 1a: + POST and
    // PATCH /integrations/crm/clients.
    /mode=enforce — 85 mutating route\(s\) on the router; declared 85 \(capability=68 ownership=11 public=5 unbuilt=1\); undeclared 0; stale 0/.test(output));

  const admin = await login("admin@uid1705.test");
  const alice = await login("alice@uid1705.test");
  const bob = await login("bob@uid1705.test");
  const charlie = await login("charlie@uid1705.test");

  const createdTask = await request(alice, "POST", "/integrations/odoo/personal-tasks", { title: "UID 1705 disposable task" });
  check("personal-task POST reaches its handler", { status: 201, routeUndeclared: false }, handler(createdTask, 201));
  const taskId = createdTask.body.task.id;
  const patchedTask = await request(alice, "PATCH", `/integrations/odoo/personal-tasks/${taskId}`, { status: "in_progress" });
  check("personal-task PATCH reaches its handler", { status: 200, routeUndeclared: false }, handler(patchedTask, 200));
  const foreignTask = await request(bob, "PATCH", `/integrations/odoo/personal-tasks/${taskId}`, { title: "forbidden" });
  check("another user is denied by task ownership after the outer gate", { status: 404, code: null, error: "Personal task not found." },
    { status: foreignTask.status, code: foreignTask.body.code || null, error: foreignTask.body.error });
  const deletedTask = await request(alice, "DELETE", `/integrations/odoo/personal-tasks/${taskId}`);
  check("personal-task DELETE reaches its handler", { status: 200, routeUndeclared: false }, handler(deletedTask, 200));

  const ticketCreated = await request(admin, "POST", "/integrations/odoo/support/tickets", {
    recipientAccountId: 3, subject: "UID 1705 route controls", message: "Disposable only", priority: "low",
    idempotencyKey: "uid1705-main-ticket",
  });
  check("support-ticket POST reaches its handler", { status: 201, routeUndeclared: false }, handler(ticketCreated, 201));
  const ticketId = ticketCreated.body.ticket.ticketId;

  const capabilityPatch = await request(admin, "PATCH", `/integrations/odoo/support/tickets/${ticketId}`, { dueDate: "2099-04-01" });
  check("capability-class ticket PATCH reaches its handler", { status: 200, routeUndeclared: false }, handler(capabilityPatch, 200));
  const requesterStatusDenied = await request(admin, "PATCH", `/integrations/odoo/support/tickets/${ticketId}/status`, { status: "in_progress" });
  check("ticket status remains recipient-owned", { status: 403, code: null },
    { status: requesterStatusDenied.status, code: requesterStatusDenied.body.code || null });
  const statusPatched = await request(bob, "PATCH", `/integrations/odoo/support/tickets/${ticketId}/status`, { status: "in_progress" });
  check("ticket status PATCH reaches its handler", { status: 200, routeUndeclared: false }, handler(statusPatched, 200));
  const messageCreated = await request(admin, "POST", `/integrations/odoo/support/tickets/${ticketId}/messages`, { body: "UID 1705 reply" });
  check("ticket message POST reaches its handler", { status: 201, routeUndeclared: false }, handler(messageCreated, 201));
  const attachmentCreated = await request(bob, "POST", `/integrations/odoo/support/tickets/${ticketId}/attachments`, {
    attachment: { fileName: "uid1705.txt", mimeType: "text/plain", data: Buffer.from("disposable attachment").toString("base64") },
  });
  check("ticket attachment POST reaches its handler", { status: 201, routeUndeclared: false }, handler(attachmentCreated, 201));

  const capabilityDenied = await request(bob, "DELETE", `/integrations/odoo/support/tickets/${ticketId}`);
  check("ticket DELETE requires requester ownership or manageMembers capability", { status: 403, code: null },
    { status: capabilityDenied.status, code: capabilityDenied.body.code || null });
  const unrelated = await Promise.all([
    request(charlie, "GET", `/integrations/odoo/support/tickets/${ticketId}`),
    request(charlie, "PATCH", `/integrations/odoo/support/tickets/${ticketId}`, { dueDate: "2099-05-01" }),
    request(charlie, "DELETE", `/integrations/odoo/support/tickets/${ticketId}`),
    request(charlie, "PATCH", `/integrations/odoo/support/tickets/${ticketId}/status`, { status: "resolved" }),
    request(charlie, "POST", `/integrations/odoo/support/tickets/${ticketId}/messages`, { body: "forbidden" }),
    request(charlie, "POST", `/integrations/odoo/support/tickets/${ticketId}/attachments`, { attachment: { fileName: "x.txt", mimeType: "text/plain", data: "eA==" } }),
  ]);
  check("unrelated users cannot access or mutate any ticket surface", [404, 404, 404, 404, 404, 404], unrelated.map((result) => result.status));

  const deleteFixture = await request(alice, "POST", "/integrations/odoo/support/tickets", {
    recipientAccountId: 1, subject: "UID 1705 capability delete", message: "Disposable only", priority: "low",
    idempotencyKey: "uid1705-delete-ticket",
  });
  const deleteFixtureId = deleteFixture.body.ticket.ticketId;
  const requesterCapabilityDenied = await request(alice, "PATCH", `/integrations/odoo/support/tickets/${deleteFixtureId}`, { dueDate: "2099-05-01" });
  check("ticket requester without manageMembers cannot use capability PATCH", { status: 403, code: null },
    { status: requesterCapabilityDenied.status, code: requesterCapabilityDenied.body.code || null });
  const capabilityDelete = await request(admin, "DELETE", `/integrations/odoo/support/tickets/${deleteFixtureId}`);
  check("capability-class ticket DELETE reaches its handler", { status: 200, routeUndeclared: false }, handler(capabilityDelete, 200));

  const cleanupMain = await request(admin, "DELETE", `/integrations/odoo/support/tickets/${ticketId}`);
  check("requester cleanup deletes the main disposable ticket", 200, cleanupMain.status);
  const persistedTasks = JSON.parse(fs.readFileSync(path.join(data, "personal-tasks.json"), "utf8"));
  const persistedTickets = JSON.parse(fs.readFileSync(path.join(data, "support-tickets.json"), "utf8"));
  const persistedMessages = JSON.parse(fs.readFileSync(path.join(data, "support-ticket-messages.json"), "utf8"));
  const persistedAttachments = JSON.parse(fs.readFileSync(path.join(data, "support-ticket-attachments.json"), "utf8"));
  const attachmentFiles = fs.existsSync(path.join(data, "support-attachments")) ? fs.readdirSync(path.join(data, "support-attachments")) : [];
  check("cleanup leaves no disposable task ticket message metadata or file", [0, 0, 0, 0, 0],
    [persistedTasks.length, persistedTickets.length, persistedMessages.length, persistedAttachments.length, attachmentFiles.length]);
  check("the complete enforcement matrix made zero Odoo calls", [], odooCalls);

  console.log(`UID 1705 route-authority matrix: ${pass}/18 checks pass`);
} finally {
  if (child && !child.killed) {
    child.kill("SIGTERM");
    await Promise.race([once(child, "exit"), new Promise((resolve) => setTimeout(resolve, 2000))]).catch(() => {});
  }
  if (odooTrap.listening) await new Promise((resolve) => odooTrap.close(resolve));
  fs.rmSync(root, { recursive: true, force: true });
}
