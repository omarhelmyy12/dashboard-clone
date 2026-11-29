// Employee workspace regression matrix. Uses only a disposable DATA_DIR and never contacts Odoo.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "personal-workspace-"));
const data = path.join(root, "data"); const sessions = path.join(root, "sessions"); const port = 5897; const base = `http://127.0.0.1:${port}`;
const password = "Workspace-Test-Password-123!";
const hash = (value) => { const salt = crypto.randomBytes(16).toString("hex"); return `${salt}:${crypto.scryptSync(value, salt, 64).toString("hex")}`; };
const account = (id, name, email, roleKey, capabilityAllow = []) => ({ id, name, email, role: roleKey === "admin" ? "Administrator" : "Employee", roleKey, companyId: 101, capabilityOverrides: { allow: capabilityAllow, deny: [] }, allowedPages: null, clientId: null, status: "active", passwordHash: hash(password), createdAt: new Date().toISOString() });
const crc32 = (buf) => { let crc = 0xffffffff; for (const byte of buf) { crc ^= byte; for (let i = 0; i < 8; i += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); } return (crc ^ 0xffffffff) >>> 0; };
const zip = (entries) => { const locals = []; const central = []; let offset = 0; for (const [name, value] of Object.entries(entries)) { const n = Buffer.from(name); const b = Buffer.from(value); const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt32LE(crc32(b), 14); h.writeUInt32LE(b.length, 18); h.writeUInt32LE(b.length, 22); h.writeUInt16LE(n.length, 26); locals.push(Buffer.concat([h, n, b])); const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt32LE(crc32(b), 16); c.writeUInt32LE(b.length, 20); c.writeUInt32LE(b.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(offset, 42); central.push(Buffer.concat([c, n])); offset += h.length + n.length + b.length; } const body = Buffer.concat(locals); const cd = Buffer.concat(central); const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(Object.keys(entries).length, 8); e.writeUInt16LE(Object.keys(entries).length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(body.length, 16); return Buffer.concat([body, cd, e]); };
fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(sessions, { recursive: true });
fs.writeFileSync(path.join(data, "accounts.json"), JSON.stringify([account(1, "Workspace Admin", "admin@workspace.test", "admin"), account(2, "Alice Employee", "alice@workspace.test", "employee"), account(3, "Bob Employee", "bob@workspace.test", "employee", ["manageMembers"])], null, 2));
let child; let passed = 0; let output = ""; const odooCalls = [];
const odooTrap = http.createServer((req, res) => { odooCalls.push(`${req.method} ${req.url}`); res.writeHead(500, { "Content-Type": "application/json" }); res.end('{"error":"Odoo trap"}'); });
await new Promise((resolve, reject) => { odooTrap.once("error", reject); odooTrap.listen(0, "127.0.0.1", resolve); });
const odooTrapPort = odooTrap.address().port;
const check = (condition, message) => { assert.equal(condition, true, message); passed += 1; console.log(`PASS ${message}`); };
const call = async (cookie, method, url, body) => { const r = await fetch(`${base}${url}`, { method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
const login = async (email) => { const r = await fetch(`${base}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) }); if (!r.ok) throw new Error(`login failed for ${email}: ${r.status}`); return (r.headers.get("set-cookie") || "").split(";")[0]; };
try {
  child = spawn(process.execPath, ["server/index.js"], { cwd: APP, env: { ...process.env, WORKSPACE_TEST_MODE: "1", ROUTE_AUTHORITY_MODE: "enforce", DATA_DIR: data, SESSION_DIR: sessions, API_PORT: String(port), PORT: String(port), NODE_ENV: "development", ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${odooTrapPort}`), ODOO_DB: "none", ODOO_USERNAME: "none", ODOO_PASSWORD: "none", AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222", AZURE_CLIENT_SECRET: "workspace-matrix", AZURE_REDIRECT_URI: `http://127.0.0.1:${port}/auth/callback` }, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", (x) => { output += x; }); child.stderr.on("data", (x) => { output += x; });
  let ready = false; for (let i = 0; i < 240; i += 1) { try { if ((await fetch(`${base}/health`)).ok) { ready = true; break; } } catch {} await new Promise((r) => setTimeout(r, 50)); }
  if (!ready) throw new Error(`server did not boot\n${output}`);
  const alice = await login("alice@workspace.test"); const bob = await login("bob@workspace.test"); const admin = await login("admin@workspace.test");
  const task = await call(alice, "POST", "/integrations/odoo/personal-tasks", { title: "Prepare private checklist", description: "Only Alice can see this.", priority: "high", dueDate: "2099-01-02" });
  check(task.status === 201 && task.body.task.ownerAccountId === 2, "employee creates a private personal task");
  const bobTasks = await call(bob, "GET", "/integrations/odoo/personal-tasks"); check(bobTasks.status === 200 && bobTasks.body.tasks.length === 0, "another employee cannot read a personal task");
  check((await call(bob, "PATCH", `/integrations/odoo/personal-tasks/${task.body.task.id}`, { title: "intrusion" })).status === 404, "another employee cannot modify a personal task");
  check(Boolean((await call(alice, "PATCH", `/integrations/odoo/personal-tasks/${task.body.task.id}`, { status: "completed" })).body.task.completedAt), "owner can complete a task and completion date is recorded");
  check((await call(alice, "PATCH", `/integrations/odoo/personal-tasks/${task.body.task.id}`, { status: "open" })).body.task.completedAt === null, "owner can reopen a completed task");
  const disposableTask = await call(alice, "POST", "/integrations/odoo/personal-tasks", { title: "route-authority delete control" });
  check(disposableTask.status === 201 && !disposableTask.body.code, "personal-task POST reaches its real handler under authority enforcement");
  const deletedTask = await call(alice, "DELETE", `/integrations/odoo/personal-tasks/${disposableTask.body.task.id}`);
  check(deletedTask.status === 200 && deletedTask.body.ok === true && !deletedTask.body.code, "personal-task DELETE reaches its real handler under authority enforcement");
  const overdueOpen = await call(alice, "POST", "/integrations/odoo/personal-tasks", { title: "overdue open", dueDate: "2000-01-02", priority: "low" });
  const overdueProgress = await call(alice, "POST", "/integrations/odoo/personal-tasks", { title: "overdue in progress", dueDate: "2000-01-03", priority: "medium", status: "in_progress" });
  const overdueDone = await call(alice, "POST", "/integrations/odoo/personal-tasks", { title: "overdue completed", dueDate: "2000-01-04", priority: "high", status: "completed" });
  const futureDone = await call(alice, "POST", "/integrations/odoo/personal-tasks", { title: "future completed", dueDate: "2099-01-04", priority: "urgent", status: "completed" });
  const overdue = await call(alice, "GET", "/integrations/odoo/personal-tasks?dueDate=overdue");
  check(overdue.body.tasks.some((t) => t.id === overdueOpen.body.task.id) && overdue.body.tasks.some((t) => t.id === overdueProgress.body.task.id), "open and in-progress overdue tasks are returned");
  check(!overdue.body.tasks.some((t) => [overdueDone.body.task.id, futureDone.body.task.id].includes(t.id)), "completed tasks are never reported as overdue");
  check((await call(alice, "POST", "/integrations/odoo/personal-tasks", { title: "bad date", dueDate: "not-a-date" })).status === 400, "invalid task due dates are rejected");
  for (const date of ["2024-02-29", "2000-02-29", "2026-02-31", "2023-02-29", "2024-13-01", "2024-00-10", "2024-04-31", "2024-01-00"]) {
    const result = await call(alice, "POST", "/integrations/odoo/personal-tasks", { title: `date ${date}`, dueDate: date });
    check((date === "2024-02-29" || date === "2000-02-29") ? result.status === 201 : result.status === 400, `strict calendar date validation: ${date}`);
  }
  const recipient = await call(alice, "GET", "/integrations/odoo/support/recipients"); check(recipient.status === 200 && recipient.body.recipients.some((x) => x.id === 3), "authorized staff recipients are listed");
  const file = { fileName: "evidence.pdf", mimeType: "application/pdf", data: "JVBERi0xLjQ=" };
  check((await call(alice, "POST", "/integrations/odoo/support/tickets", { recipientAccountId: 3, subject: "missing key", message: "bad", priority: "low" })).status === 400, "ticket creation requires an idempotency key");
  const ticketPayload = { recipientAccountId: 3, subject: "Need review", message: "Please review this disposable request.", priority: "urgent", dueDate: "2099-01-03", attachment: file, idempotencyKey: "workspace-test-ticket-1" };
  const ticket = await call(alice, "POST", "/integrations/odoo/support/tickets", ticketPayload);
  check(ticket.status === 201 && /^SUP-\d{6}$/.test(ticket.body.ticket.ticketId), "ticket ID is generated server-side");
  check(ticket.body.ticket.requesterAccountId === 2 && ticket.body.ticket.attachments.length === 1, "requester is authenticated user and attachment is recorded");
  const ticketId = ticket.body.ticket.ticketId;
  const aliceReceived = await call(alice, "GET", "/integrations/odoo/support/tickets"); const aliceSent = await call(alice, "GET", "/integrations/odoo/support/tickets?scope=created");
  check(!aliceReceived.body.tickets.some((item) => item.ticketId === ticketId) && aliceSent.body.tickets.some((item) => item.ticketId === ticketId), "Alice sees her Bob-assigned ticket in Sent but not Received");
  const bobReceived = await call(bob, "GET", "/integrations/odoo/support/tickets"); const bobSent = await call(bob, "GET", "/integrations/odoo/support/tickets?scope=created");
  check(bobReceived.body.tickets.some((item) => item.ticketId === ticketId) && !bobSent.body.tickets.some((item) => item.ticketId === ticketId), "Bob sees Alice's ticket in Received but not Sent");
  const aliceSentReload = await call(alice, "GET", "/integrations/odoo/support/tickets?scope=created"); const bobReceivedReload = await call(bob, "GET", "/integrations/odoo/support/tickets");
  check(aliceSentReload.body.tickets.some((item) => item.ticketId === ticketId) && bobReceivedReload.body.tickets.some((item) => item.ticketId === ticketId), "reload preserves requester Sent history and assignee Received scope");
  const unrelatedReceived = await call(admin, "GET", "/integrations/odoo/support/tickets"); const unrelatedSent = await call(admin, "GET", "/integrations/odoo/support/tickets?scope=created");
  check(!unrelatedReceived.body.tickets.some((item) => item.ticketId === ticketId) && !unrelatedSent.body.tickets.some((item) => item.ticketId === ticketId), "unrelated user sees the ticket through neither list scope");
  const replay = await call(alice, "POST", "/integrations/odoo/support/tickets", ticketPayload); check(replay.status === 200 && replay.body.replay === true && replay.body.ticket.ticketId === ticketId, "repeated same-key submission returns the original result");
  check((await call(alice, "POST", "/integrations/odoo/support/tickets", { ...ticketPayload, subject: "different payload" })).status === 409, "same key with a different payload is rejected");
  const uncertainKey = "workspace-test-uncertain-1"; const uncertainPayload = { recipientAccountId: 3, subject: "uncertain retry", message: "retry safely", priority: "low", idempotencyKey: uncertainKey };
  const aborter = new AbortController(); const uncertainRequest = fetch("http://127.0.0.1:5897/integrations/odoo/support/tickets", { method: "POST", signal: aborter.signal, headers: { Cookie: alice, "Content-Type": "application/json" }, body: JSON.stringify(uncertainPayload) }); aborter.abort(); await uncertainRequest.catch(() => {});
  const uncertainRetry = await call(alice, "POST", "/integrations/odoo/support/tickets", uncertainPayload); check([200, 201].includes(uncertainRetry.status), "retry after an uncertain response succeeds idempotently");
  check((await call(bob, "GET", `/integrations/odoo/support/tickets/${ticketId}`)).status === 200, "authorized recipient can view a received ticket");
  check((await call(admin, "GET", `/integrations/odoo/support/tickets/${ticketId}`)).status === 404, "unrelated employee cannot view a ticket");
  const unrelatedMutations = await Promise.all([
    call(admin, "PATCH", `/integrations/odoo/support/tickets/${ticketId}`, { dueDate: "2099-02-01" }),
    call(admin, "DELETE", `/integrations/odoo/support/tickets/${ticketId}`),
    call(admin, "PATCH", `/integrations/odoo/support/tickets/${ticketId}/status`, { status: "in_progress" }),
    call(admin, "POST", `/integrations/odoo/support/tickets/${ticketId}/messages`, { body: "intrusion" }),
    call(admin, "POST", `/integrations/odoo/support/tickets/${ticketId}/attachments`, { attachment: file }),
  ]);
  check(unrelatedMutations.every((result) => result.status === 404 && result.body.code !== "ROUTE_UNDECLARED"), "unrelated users cannot mutate ticket capability or ownership routes");
  const requesterStatusDenial = await call(alice, "PATCH", `/integrations/odoo/support/tickets/${ticketId}/status`, { status: "resolved" });
  check(requesterStatusDenial.status === 403 && requesterStatusDenial.body.code !== "ROUTE_UNDECLARED" && /status change/i.test(requesterStatusDenial.body.error || ""), "requester reaches route-local recipient-only status denial under enforcement");
  check((await call(bob, "PATCH", `/integrations/odoo/support/tickets/${ticketId}/status`, { status: "in_progress" })).status === 200, "recipient can move a ticket to in progress");
  const requesterPatchDenial = await call(alice, "PATCH", `/integrations/odoo/support/tickets/${ticketId}`, { dueDate: "2026-02-31" });
  check(requesterPatchDenial.status === 403 && requesterPatchDenial.body.code !== "ROUTE_UNDECLARED" && /not authorized/i.test(requesterPatchDenial.body.error || ""), "unauthorized requester reaches the route-local capability denial");
  check((await call(bob, "PATCH", `/integrations/odoo/support/tickets/${ticketId}`, { recipientAccountId: 9999 })).status === 400, "invalid assignment recipient is rejected");
  check((await call(bob, "PATCH", `/integrations/odoo/support/tickets/${ticketId}`, { dueDate: "2026-02-31" })).status === 400, "invalid assignment due date is rejected");
  check((await call(bob, "PATCH", `/integrations/odoo/support/tickets/${ticketId}`, { recipientAccountId: 1, dueDate: "2028-02-29" })).status === 200, "authorized recipient capability holder can change assignment and due date");
  check((await call(alice, "POST", `/integrations/odoo/support/tickets/${ticketId}/messages`, { body: "Here is more information." })).status === 201, "requester can respond with a message");
  const addedAttachment = await call(alice, "POST", `/integrations/odoo/support/tickets/${ticketId}/attachments`, { attachment: { fileName: "route-authority.pdf", mimeType: "application/pdf", data: "JVBERi0xLjQ=" } });
  check(addedAttachment.status === 201 && addedAttachment.body.attachment?.fileName === "route-authority.pdf", "ticket attachment POST reaches its real handler under authority enforcement");
  const bad = await call(alice, "POST", "/integrations/odoo/support/tickets", { recipientAccountId: 3, subject: "bad", message: "bad", priority: "critical", idempotencyKey: "bad-file-key", attachment: { fileName: "run.exe", mimeType: "application/octet-stream", data: "AAAA" } });
  check(bad.status === 400, "invalid priority and executable attachment are rejected");
  const signatureMismatch = await call(alice, "POST", "/integrations/odoo/support/tickets", { recipientAccountId: 3, subject: "bad signature", message: "bad", priority: "low", idempotencyKey: "signature-key", attachment: { fileName: "fake.pdf", mimeType: "application/pdf", data: "AAAA" } });
  check(signatureMismatch.status === 400, "attachment signature must match its declared type");
  for (const [fileName, mimeType, data] of [
    ["fake.doc", "application/msword", Buffer.from("arbitrary").toString("base64")],
    ["fake.xls", "application/vnd.ms-excel", Buffer.from("arbitrary").toString("base64")],
    ["generic.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", zip({ "readme.txt": "not OOXML" }).toString("base64")],
    ["generic.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", zip({ "readme.txt": "not OOXML" }).toString("base64")],
    ["truncated.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", Buffer.from("PK\u0003\u0004").toString("base64")],
  ]) {
    const result = await call(alice, "POST", "/integrations/odoo/support/tickets", { recipientAccountId: 3, subject: `bad ${fileName}`, message: "bad", priority: "low", idempotencyKey: `office-${fileName}`, attachment: { fileName, mimeType, data } });
    check(result.status === 400, `unsafe Office attachment rejected: ${fileName}`);
  }
  const docx = zip({ "[Content_Types].xml": "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/></Types>", "_rels/.rels": "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/></Relationships>", "word/document.xml": "<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body/></w:document>" });
  const xlsx = zip({ "[Content_Types].xml": "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/></Types>", "_rels/.rels": "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>", "xl/workbook.xml": "<workbook xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><sheets/></workbook>" });
  for (const [fileName, mimeType, data] of [["valid.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", docx], ["valid.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", xlsx]]) {
    const result = await call(alice, "POST", "/integrations/odoo/support/tickets", { recipientAccountId: 3, subject: `valid ${fileName}`, message: "valid", priority: "low", idempotencyKey: `office-valid-${fileName}`, attachment: { fileName, mimeType, data: data.toString("base64") } });
    check(result.status === 201 && result.body.ticket.attachments.length === 1, `valid supported Office attachment accepted: ${fileName}`);
  }
  for (const [fileName, mimeType, data] of [["valid.png", "image/png", Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])], ["valid.txt", "text/plain", Buffer.from("plain text")]]) {
    const result = await call(alice, "POST", "/integrations/odoo/support/tickets", { recipientAccountId: 3, subject: `valid ${fileName}`, message: "valid", priority: "low", idempotencyKey: `safe-valid-${fileName}`, attachment: { fileName, mimeType, data: data.toString("base64") } });
    check(result.status === 201 && result.body.ticket.attachments.length === 1, `valid supported attachment accepted: ${fileName}`);
  }
  const traversal = await call(alice, "POST", "/integrations/odoo/support/tickets", { recipientAccountId: 3, subject: "bad", message: "bad", priority: "low", idempotencyKey: "traversal-key", attachment: { fileName: "../escape.pdf", mimeType: "application/pdf", data: "JVBERi0xLjQ=" } });
  check(traversal.status === 400, "path traversal filenames are rejected");
  const invalidRecipient = await call(alice, "POST", "/integrations/odoo/support/tickets", { recipientAccountId: 9999, subject: "bad", message: "bad", priority: "low", idempotencyKey: "invalid-recipient-key" });
  check(invalidRecipient.status === 400, "invalid recipient IDs are rejected");
  const attachmentPath = path.join(data, "support-attachments"); check(fs.existsSync(attachmentPath) && fs.readdirSync(attachmentPath).length === 6, "attachments are stored outside the public web root");
  const attachmentUrl = ticket.body.ticket.attachments[0].downloadUrl; check((await call(bob, "GET", attachmentUrl)).status === 404, "attachment download requires ticket authorization");
  const audit = await call(admin, "GET", "/integrations/odoo/audit-log?limit=300"); const events = audit.body.events || []; check(events.some((e) => e.category === "workspace" && /personal task/.test(e.message)), "personal task changes are audited"); check(events.some((e) => e.category === "workspace" && e.facts?.ticketId === ticketId), "ticket changes are audited with stable ticket facts");
  const receivedAfterReassignment = await call(bob, "GET", "/integrations/odoo/support/tickets"); const newRecipientAfterReassignment = await call(admin, "GET", "/integrations/odoo/support/tickets");
  check(!receivedAfterReassignment.body.tickets.some((t) => t.ticketId === ticketId) && newRecipientAfterReassignment.body.tickets.some((t) => t.ticketId === ticketId), "reassignment removes the ticket from Bob Received and adds it to the new assignee Received scope");
  check((await call(alice, "GET", "/integrations/odoo/support/tickets?scope=created")).body.tickets.some((t) => t.ticketId === ticketId), "reassignment does not remove the ticket from Alice's Sent history");
  const supportSource = fs.readFileSync(path.join(APP, "src", "components", "views", "SupportCenterView.jsx"), "utf8");
  check(["Open Ticket", "Received Tickets", "Sent Tickets"].every((label) => supportSource.includes(label)), "Support Center renders three explicit ticket tabs");
  check(supportSource.includes('?scope=created') && supportSource.includes('scope === "sent"'), "Sent Tickets requests the canonical created scope independently");
  check(supportSource.includes("received: emptyList()") && supportSource.includes("sent: emptyList()"), "Received and Sent keep separate loading empty error and result state");
  check(supportSource.includes("requestId !== listRequest.current") && supportSource.includes("activeTab.current !== scope"), "stale list responses cannot overwrite the selected ticket tab");
  const accept = /const attachmentAccept = "([^"]+)"/.exec(supportSource)?.[1]?.split(",") || [];
  check(!accept.includes(".doc") && !accept.includes(".xls") && [".docx", ".xlsx", ".pdf", ".png", ".txt"].every((extension) => accept.includes(extension)), "attachment pickers match supported formats and omit legacy DOC/XLS");
  check(!/\bDOC\b|\bXLS\b/.test(supportSource) && supportSource.includes("Supported: PDF, TXT, CSV, PNG, JPG, DOCX, and XLSX."), "visible attachment guidance omits unsupported legacy formats");
  check(supportSource.includes('chooseTab("sent"); setSelected(data.ticket)') && supportSource.includes("<strong>{ticket.ticketId}</strong>"), "new tickets open in Sent with immutable ticket IDs visible");
  check(events.some((e) => e.facts?.action === "assignment") && events.some((e) => e.facts?.action === "due-date"), "assignment and due-date changes are audited");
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
  check(/mode=enforce — 85 mutating route\(s\).*declared 85 .*undeclared 0; stale 0/.test(output), "workspace API matrix boots with a clean 85/85 authority census in enforce mode");
  check(odooCalls.length === 0, "workspace reachability and denial controls make zero Odoo calls");
  console.log(`Personal workspace matrix: ${passed}/69 checks pass`);
} finally { if (child && !child.killed) child.kill("SIGTERM"); await new Promise((resolve) => odooTrap.close(resolve)); fs.rmSync(root, { recursive: true, force: true }); }
