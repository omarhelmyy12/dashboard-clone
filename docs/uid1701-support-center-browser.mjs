// UID 1701 — rendered Support Center browser matrix under route-authority enforcement.
// Requires a built dist/ and local Chrome/Edge. Uses only disposable stores and a counting Odoo trap.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "uid1701-browser-"));
const data = path.join(root, "data");
const sessions = path.join(root, "sessions");
const profile = path.join(root, "chrome-profile");
const apiPort = 5000;
const appPort = 5917;
const base = `http://127.0.0.1:${appPort}`;
const pageUrl = `${base}/docs/uid1701-support-center-harness.html`;
const password = "UID-1701-Disposable-Password!";
const uniqueSubject = `UID 1701 browser ${Date.now()}`;
const hash = (value) => {
  const salt = crypto.randomBytes(16).toString("hex");
  return `${salt}:${crypto.scryptSync(value, salt, 64).toString("hex")}`;
};
const account = (id, name, email, roleKey = "employee", capabilityAllow = []) => ({
  id, name, email, role: roleKey === "admin" ? "Administrator" : "Employee", roleKey,
  companyId: 101, capabilityOverrides: { allow: capabilityAllow, deny: [] }, allowedPages: null, clientId: null, status: "active", passwordHash: hash(password),
  createdAt: new Date().toISOString(),
});
fs.mkdirSync(data, { recursive: true });
fs.mkdirSync(sessions, { recursive: true });
fs.writeFileSync(path.join(data, "accounts.json"), JSON.stringify([
  account(1, "Disposable Admin", "admin@uid1701.test", "admin"),
  account(2, "Alice", "alice@uid1701.test", "employee", ["manageMembers"]),
  account(3, "Bob", "bob@uid1701.test", "employee", ["manageMembers"]),
  account(4, "Charlie", "charlie@uid1701.test"),
], null, 2));

let serverChild;
let frontendChild;
let browserChild;
let cdp;
let pass = 0;
let serverOutput = "";
let browserOutput = "";
const odooCalls = [];
const networkRequests = new Map();
const networkResponses = [];
const networkFailures = [];
const check = (message, expected, actual) => {
  assert.deepEqual(actual, expected, message);
  pass += 1;
  console.log(`PASS ${message}: ${JSON.stringify(actual)}`);
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const freePort = async () => {
  const probe = net.createServer();
  await new Promise((resolve, reject) => { probe.once("error", reject); probe.listen(0, "127.0.0.1", resolve); });
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  return port;
};
const waitFor = async (predicate, label, timeout = 10000) => {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline) {
    try { last = await predicate(); if (last) return last; } catch (error) { last = error.message; }
    await wait(50);
  }
  throw new Error(`Timed out waiting for ${label}; last=${JSON.stringify(last)}`);
};

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.seq = 0;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(message.error.message)); else pending.resolve(message.result || {});
        return;
      }
      for (const listener of this.listeners.get(message.method) || []) listener(message.params || {});
    });
  }
  send(method, params = {}) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  on(method, listener) {
    const list = this.listeners.get(method) || [];
    list.push(listener);
    this.listeners.set(method, list);
    return () => this.listeners.set(method, (this.listeners.get(method) || []).filter((item) => item !== listener));
  }
}

const evaluate = async (expression) => {
  const result = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result?.value;
};
const navigate = async () => {
  const navigation = await cdp.send("Page.navigate", { url: pageUrl });
  if (navigation.errorText) throw new Error(`Browser navigation failed: ${navigation.errorText}`);
  await waitFor(() => evaluate(`location.href.startsWith(${JSON.stringify(pageUrl)}) && document.readyState === 'complete'`), "page load");
};
const signin = async (email) => {
  const result = await evaluate(`(async () => {
    try {
      const response = await fetch('/integrations/odoo/signin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(${JSON.stringify({ email, password })}) });
      return { status: response.status, body: await response.json(), location: location.href };
    } catch (error) {
      return { status: 0, error: String(error), location: location.href };
    }
  })()`);
  assert.equal(result.status, 200, `browser sign-in failed for ${email}: status=${result.status} location=${result.location} error=${result.error || "none"}\nfailures=${JSON.stringify(networkFailures.slice(-10))}\nserver=${serverOutput}\nbrowser=${browserOutput}`);
  await navigate();
};
const openSupport = async () => {
  await waitFor(() => evaluate("document.querySelector('.workspace-head h2')?.textContent === 'Support Center'"), "rendered Support Center");
};
const clickTab = async (label) => {
  const clicked = await evaluate(`(() => { const button = [...document.querySelectorAll('.support-tabs button')].find((item) => item.textContent.includes(${JSON.stringify(label)})); if (!button) return false; button.click(); return true; })()`);
  assert.equal(clicked, true, `${label} tab not rendered`);
  await waitFor(() => evaluate(`[...document.querySelectorAll('.support-tabs button')].some((button) => button.classList.contains('active') && button.textContent.includes(${JSON.stringify(label)}))`), `${label} active tab`);
};
const renderedTicketIds = () => evaluate("[...document.querySelectorAll('button.ticket-row strong')].map((item) => item.textContent.trim())");
const waitForList = async () => waitFor(() => evaluate("!document.querySelector('.ticket-list .empty-state')?.textContent.startsWith('Loading')"), "ticket list response");
const listResponseCount = (scope) => networkResponses.filter((row) => {
  if (row.method !== "GET") return false;
  const url = new URL(row.url);
  if (url.pathname !== "/integrations/odoo/support/tickets") return false;
  return scope === "Sent Tickets" ? url.searchParams.get("scope") === "created" : !url.search;
}).length;
const clickLoadedTab = async (label) => {
  const before = listResponseCount(label);
  await clickTab(label);
  await waitFor(() => listResponseCount(label) > before, `${label} network response`);
  await waitForList();
};
const selectTicket = async (ticketId) => {
  const clicked = await evaluate(`(() => { const button = [...document.querySelectorAll('button.ticket-row')].find((item) => item.textContent.includes(${JSON.stringify(ticketId)})); if (!button) return false; button.click(); return true; })()`);
  assert.equal(clicked, true, `ticket ${ticketId} was not rendered`);
  await waitFor(() => evaluate(`document.querySelector('.ticket-detail .eyebrow')?.textContent === ${JSON.stringify(ticketId)}`), "ticket detail");
};
const nodeLogin = async (email) => {
  const response = await fetch(`${base}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
  assert.equal(response.status, 200);
  return (response.headers.get("set-cookie") || "").split(";")[0];
};

const odooTrap = http.createServer((req, res) => {
  odooCalls.push(`${req.method} ${req.url}`);
  res.writeHead(500, { "Content-Type": "application/json" });
  res.end('{"error":"Odoo must not be called"}');
});

try {
  assert.equal(fs.existsSync(path.join(APP, "dist", "index.html")), true, "run npm.cmd run build before this browser matrix");
  await new Promise((resolve, reject) => { odooTrap.once("error", reject); odooTrap.listen(0, "127.0.0.1", resolve); });
  const odooPort = odooTrap.address().port;
  serverChild = spawn(process.execPath, ["server/index.js"], {
    cwd: APP,
    env: {
      ...process.env,
      WORKSPACE_TEST_MODE: "1",
      ROUTE_AUTHORITY_MODE: "enforce",
      DATA_DIR: data,
      SESSION_DIR: sessions,
      API_PORT: String(apiPort),
      PORT: String(apiPort),
      NODE_ENV: "development",
      ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${odooPort}`),
      ODOO_DB: "none",
      ODOO_USERNAME: "none",
      ODOO_PASSWORD: "none",
      AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111",
      AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
      AZURE_CLIENT_SECRET: "uid1701-browser",
      AZURE_REDIRECT_URI: `${base}/auth/callback`,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  serverChild.stdout.on("data", (chunk) => { serverOutput += chunk; });
  serverChild.stderr.on("data", (chunk) => { serverOutput += chunk; });
  await waitFor(async () => { try { return (await fetch(`http://127.0.0.1:${apiPort}/health`)).ok; } catch { return false; } }, "local enforce server", 15000);
  await waitFor(() => /\[route-authority\] mode=enforce/.test(serverOutput), "authority startup census");
  check("browser fixture server has the clean enforce census", true,
// 86 with the new CRM (rounds 1a to 4b, 15 CRM writes); 91 with rounds 5-6 (the four renewal writes and PUT
// /integrations/crm/renewal-settings); 92 since the role split (rebased onto 330b850): + POST
// /integrations/odoo/accounts/:id/status (disable/enable, capability class); 84 with new CRM round 7 rebased onto it
// (- the old CRM screen's eight writes); 85 with new CRM round 8 (+ POST /integrations/crm/delivery-rows/:id/retire).
    /mode=enforce — 85 mutating route\(s\).*declared 85 .*undeclared 0; stale 0/.test(serverOutput));

  frontendChild = spawn(process.execPath, [path.join(APP, "node_modules", "vite", "bin", "vite.js"), "--host", "127.0.0.1", "--port", String(appPort), "--strictPort"], {
    cwd: APP, env: { ...process.env, NODE_ENV: "development" }, stdio: ["ignore", "pipe", "pipe"],
  });
  frontendChild.stdout.on("data", (chunk) => { browserOutput += chunk; });
  frontendChild.stderr.on("data", (chunk) => { browserOutput += chunk; });
  await waitFor(async () => { try { return (await fetch(base)).ok; } catch { return false; } }, "local Vite renderer", 15000);

  const chromeCandidates = [
    process.env.CHROME_BIN,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
  ].filter(Boolean);
  const chrome = chromeCandidates.find((candidate) => fs.existsSync(candidate));
  assert.ok(chrome, "Chrome or Edge is required for the rendered browser matrix");
  const debugPort = await freePort();
  browserChild = spawn(chrome, [
    "--headless=new", "--disable-gpu", "--disable-background-networking", "--disable-sync",
    "--disable-extensions", "--no-first-run", "--no-default-browser-check", "--remote-allow-origins=*",
    `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`, "--window-size=1440,1000", pageUrl,
  ], { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
  browserChild.stderr.on("data", (chunk) => { browserOutput += chunk; });
  const targets = await waitFor(async () => {
    try {
      const response = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
      const rows = await response.json();
      return rows.find((row) => row.type === "page" && row.webSocketDebuggerUrl) ? rows : null;
    } catch { return null; }
  }, "Chrome DevTools target", 15000);
  const page = targets.find((row) => row.type === "page" && row.webSocketDebuggerUrl);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await once(ws, "open");
  cdp = new Cdp(ws);
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Network.enable");
  cdp.on("Network.requestWillBeSent", (event) => networkRequests.set(event.requestId, { method: event.request.method, url: event.request.url }));
  cdp.on("Network.responseReceived", (event) => {
    const request = networkRequests.get(event.requestId);
    if (request) networkResponses.push({ ...request, status: event.response.status });
  });
  cdp.on("Network.loadingFailed", (event) => {
    const request = networkRequests.get(event.requestId);
    networkFailures.push({ method: request?.method || null, path: request ? new URL(request.url).pathname : null, error: event.errorText, blocked: event.blockedReason || null });
  });

  await navigate();
  await signin("alice@uid1701.test");
  await openSupport();
  await waitFor(() => evaluate("[...document.querySelectorAll('.support-form select option')].some((option) => option.textContent.includes('Bob'))"), "Bob recipient option");
  const submitted = await evaluate(`(() => {
    const form = document.querySelector('form.support-form');
    const setValue = (element, value) => {
      const proto = element.tagName === 'SELECT' ? HTMLSelectElement.prototype : element.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(element, value);
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const labels = [...form.querySelectorAll('label')];
    setValue(labels.find((label) => label.textContent.startsWith('Recipient')).querySelector('select'), '3');
    setValue(labels.find((label) => label.textContent.startsWith('Subject')).querySelector('input'), ${JSON.stringify(uniqueSubject)});
    setValue(labels.find((label) => label.textContent.startsWith('Message')).querySelector('textarea'), 'Disposable rendered-browser ticket');
    form.querySelector('button.primary-action').click();
    return true;
  })()`);
  assert.equal(submitted, true);
  await waitFor(() => evaluate("document.querySelector('.support-tabs button.active')?.textContent.includes('Sent Tickets')"), "post-create Sent tab");
  const ticketId = await waitFor(() => evaluate("document.querySelector('.ticket-detail .eyebrow')?.textContent || null"), "new ticket detail");
  check("Alice creates the ticket through the rendered form and lands in Sent", true, /^SUP-\d{6}$/.test(ticketId));
  await waitFor(() => renderedTicketIds().then((ids) => ids.includes(ticketId)), "new ticket in rendered Sent list");
  check("new ticket appears in Alice Sent", [ticketId], (await renderedTicketIds()).filter((id) => id === ticketId));
  await clickLoadedTab("Received Tickets");
  check("new ticket does not appear in Alice Received", false, (await renderedTicketIds()).includes(ticketId));

  await navigate(); await openSupport(); await clickLoadedTab("Sent Tickets");
  check("reload preserves the ticket in Alice Sent", true, (await renderedTicketIds()).includes(ticketId));

  await signin("bob@uid1701.test"); await openSupport(); await clickLoadedTab("Received Tickets");
  check("Bob sees the ticket in Received", true, (await renderedTicketIds()).includes(ticketId));
  await clickLoadedTab("Sent Tickets");
  check("Bob does not see the ticket in Sent", false, (await renderedTicketIds()).includes(ticketId));

  await signin("charlie@uid1701.test"); await openSupport(); await clickLoadedTab("Received Tickets");
  const charlieReceivedBefore = (await renderedTicketIds()).includes(ticketId);
  await clickLoadedTab("Sent Tickets");
  const charlieSentBefore = (await renderedTicketIds()).includes(ticketId);
  check("unrelated Charlie sees the ticket in neither list", [false, false], [charlieReceivedBefore, charlieSentBefore]);

  await signin("bob@uid1701.test"); await openSupport(); await clickLoadedTab("Received Tickets"); await selectTicket(ticketId);
  const reassigned = await evaluate(`(() => {
    const select = document.querySelector('.ticket-controls select');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, '4');
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  assert.equal(reassigned, true);
  await waitFor(() => evaluate("document.querySelector('.ticket-meta')?.textContent.includes('Assigned to Charlie')"), "rendered reassignment result");
  await waitFor(() => renderedTicketIds().then((ids) => !ids.includes(ticketId)), "Bob Received refresh after reassignment");
  check("reassignment removes the ticket from Bob Received", false, (await renderedTicketIds()).includes(ticketId));

  await signin("charlie@uid1701.test"); await openSupport(); await clickLoadedTab("Received Tickets");
  const charlieReceivedAfter = (await renderedTicketIds()).includes(ticketId);
  await clickLoadedTab("Sent Tickets");
  check("reassignment adds the ticket to Charlie Received but not Sent", [true, false], [charlieReceivedAfter, (await renderedTicketIds()).includes(ticketId)]);

  await signin("alice@uid1701.test"); await openSupport(); await clickLoadedTab("Sent Tickets");
  check("Alice Sent history remains after reassignment", true, (await renderedTicketIds()).includes(ticketId));

  await clickTab("Open Ticket");
  const held = [];
  const removeFetchListener = cdp.on("Fetch.requestPaused", (event) => {
    const url = new URL(event.request.url);
    if (url.pathname === "/integrations/odoo/support/tickets" && !url.search) held.push(event.requestId);
    else cdp.send("Fetch.continueRequest", { requestId: event.requestId }).catch(() => {});
  });
  await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*support/tickets*", requestStage: "Request" }] });
  await clickTab("Received Tickets");
  await waitFor(() => held.length > 0, "held Received response");
  await clickTab("Sent Tickets"); await waitForList();
  check("rapid switch displays Alice Sent while the older Received request is held", true, (await renderedTicketIds()).includes(ticketId));
  for (const requestId of held.splice(0)) await cdp.send("Fetch.continueRequest", { requestId });
  await wait(300);
  await cdp.send("Fetch.disable"); removeFetchListener();
  const staleResult = await evaluate(`({ active: document.querySelector('.support-tabs button.active')?.textContent || '', ids: [...document.querySelectorAll('button.ticket-row strong')].map((item) => item.textContent.trim()) })`);
  check("late Received response cannot populate or clear the active Sent tab", { sentActive: true, ticketVisible: true },
    { sentActive: staleResult.active.includes("Sent Tickets"), ticketVisible: staleResult.ids.includes(ticketId) });

  const aliceCookie = await nodeLogin("alice@uid1701.test");
  const cleanup = await fetch(`${base}/integrations/odoo/support/tickets/${ticketId}`, { method: "DELETE", headers: { Cookie: aliceCookie } });
  check("supported requester cleanup deletes the disposable ticket", 200, cleanup.status);
  const verify = await fetch(`${base}/integrations/odoo/support/tickets/${ticketId}`, { headers: { Cookie: aliceCookie } });
  const ticketsAfter = JSON.parse(fs.readFileSync(path.join(data, "support-tickets.json"), "utf8"));
  const messagesAfter = JSON.parse(fs.readFileSync(path.join(data, "support-ticket-messages.json"), "utf8"));
  const attachmentsAfter = JSON.parse(fs.readFileSync(path.join(data, "support-ticket-attachments.json"), "utf8"));
  check("cleanup ledger verifies ticket and related records absent", { detailStatus: 404, tickets: 0, messages: 0, attachments: 0 },
    { detailStatus: verify.status, tickets: ticketsAfter.length, messages: messagesAfter.length, attachments: attachmentsAfter.length });
  check("rendered browser matrix makes zero Odoo calls", [], odooCalls);

  const workspaceResponses = networkResponses.filter((row) => /\/integrations\/odoo\/support\/tickets/.test(row.url));
  const createdResponse = workspaceResponses.find((row) => row.method === "POST" && /\/support\/tickets$/.test(row.url));
  const reassignmentResponse = workspaceResponses.find((row) => row.method === "PATCH" && new URL(row.url).pathname.endsWith(`/${ticketId}`));
  check("browser network evidence captures create and reassign response codes", { create: 201, reassign: 200 },
    { create: createdResponse?.status, reassign: reassignmentResponse?.status });
  console.log(`UID 1701 change ledger: ticket=${ticketId}; requester=2 (Alice); recipient before=3 (Bob); recipient after=4 (Charlie); final=deleted`);
  console.log(`UID 1701 browser matrix: ${pass}/17 checks pass`);
} finally {
  try { if (cdp?.ws?.readyState === WebSocket.OPEN) cdp.ws.close(); } catch {}
  for (const process of [browserChild, frontendChild, serverChild]) {
    if (process && !process.killed) {
      process.kill("SIGTERM");
      await Promise.race([once(process, "exit"), wait(2000)]).catch(() => {});
    }
  }
  if (odooTrap.listening) await new Promise((resolve) => odooTrap.close(resolve));
  fs.rmSync(root, { recursive: true, force: true });
}
