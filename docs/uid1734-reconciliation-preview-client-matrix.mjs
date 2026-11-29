#!/usr/bin/env node
// UID 1734 — controlled loopback/canary proof for the preview-only operator client.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  PreviewClientError,
  readPrivateLine,
  runReconciliationPreview,
} from "./uid1734-reconciliation-preview-client.mjs";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "uid1734-preview-"));
const dataDir = path.join(root, "data");
const sessionDir = path.join(root, "sessions");
const workbookPath = path.join(root, "Dashboard User Accounts.xlsx");
const passwordCanary = "UID1734-PASSWORD-CANARY-9x!";
const workbookCanary = "UID1734-WORKBOOK-CANARY-NOT-RETAINED";
let app; let proxy; let odooTrap; let serverOutput = ""; let odooCalls = 0; let passed = 0;
const observed = { requests: [], applyBodies: 0, previewToken: null, sessionCookie: null };

function check(label, expected, actual) {
  assert.deepEqual(actual, expected, label); passed += 1;
  console.log(`PASS ${label}: ${JSON.stringify(actual)}`);
}
const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");
const passwordHash = (value) => {
  const salt = crypto.randomBytes(16).toString("hex");
  return `${salt}:${crypto.scryptSync(value, salt, 64).toString("hex")}`;
};
const crc32 = (buffer) => {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
};
function zip(entries) {
  const locals = []; const central = []; let offset = 0;
  for (const [name, value] of Object.entries(entries)) {
    const nameBytes = Buffer.from(name); const bytes = Buffer.from(value); const crc = crc32(bytes);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(bytes.length, 18); local.writeUInt32LE(bytes.length, 22); local.writeUInt16LE(nameBytes.length, 26);
    locals.push(Buffer.concat([local, nameBytes, bytes]));
    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50, 0); directory.writeUInt16LE(20, 4); directory.writeUInt16LE(20, 6);
    directory.writeUInt32LE(crc, 16); directory.writeUInt32LE(bytes.length, 20); directory.writeUInt32LE(bytes.length, 24);
    directory.writeUInt16LE(nameBytes.length, 28); directory.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([directory, nameBytes]));
    offset += local.length + nameBytes.length + bytes.length;
  }
  const body = Buffer.concat(locals); const directory = Buffer.concat(central); const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(body.length, 16);
  return Buffer.concat([body, directory, end]);
}
const xml = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function sheet(rows) {
  return `<worksheet><sheetData>${rows.map((row, rowIndex) => `<row r="${rowIndex + 1}">${row.map((value, columnIndex) => {
    const column = String.fromCharCode(65 + columnIndex);
    return `<c r="${column}${rowIndex + 1}" t="inlineStr"><is><t>${xml(value)}</t></is></c>`;
  }).join("")}</row>`).join("")}</sheetData></worksheet>`;
}
function workbookFixture() {
  const header = ["No.", "Name", "Email", "Position", "Status", "Department"];
  return zip({
    "xl/workbook.xml": '<workbook><sheets><sheet name="Kozman &amp; Co" r:id="rId1"/><sheet name="Benchmark Consultancy" r:id="rId2"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": sheet([header,
      ["1", "Synthetic Existing Person", "existing@uid1734.test", "Tax Manager", "Active", "Tax"],
      ["2", "Inactive Canary", `${workbookCanary}@invalid.test`, "Tax Associate", "Inactive", "Tax"]]),
    "xl/worksheets/sheet2.xml": sheet([header,
      ["1", "Synthetic Proposed Person", "new@uid1734.test", "Accountant", "Active", "Accounting"]]),
  });
}
function snapshot(directory) {
  const result = {};
  const walk = (current) => {
    if (!fs.existsSync(current)) return;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) walk(absolute);
      else result[path.relative(directory, absolute).replace(/\\/g, "/")] = sha256(fs.readFileSync(absolute));
    }
  };
  walk(directory); return result;
}
function businessSnapshot() {
  return Object.fromEntries(["accounts.json", "roles.json", "audit-log.json"].map((name) => {
    const target = path.join(dataDir, name); return [name, sha256(fs.readFileSync(target))];
  }));
}
function filesContaining(directory, canaries) {
  const hits = [];
  const walk = (current) => {
    if (!fs.existsSync(current)) return;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) walk(absolute);
      else {
        const content = fs.readFileSync(absolute);
        if (canaries.some((canary) => content.includes(Buffer.from(canary)))) hits.push(path.relative(directory, absolute));
      }
    }
  };
  walk(directory); return hits;
}
async function unusedPort() {
  const server = http.createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve)); return port;
}
async function closeServer(server) {
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
}
async function stopChild(child) {
  if (!child || child.exitCode !== null) return;
  child.kill();
  await Promise.race([new Promise((resolve) => child.once("exit", resolve)), new Promise((resolve) => setTimeout(resolve, 3000))]);
}

class FakeTty extends EventEmitter {
  constructor() { super(); this.isTTY = true; this.isRaw = false; }
  setEncoding() {}
  setRawMode(value) { this.isRaw = value; }
  resume() {}
  pause() {}
}

try {
  fs.mkdirSync(dataDir, { recursive: true }); fs.mkdirSync(sessionDir, { recursive: true });
  const accounts = [
    { id: 1, name: "Synthetic Administrator", email: "admin@uid1734.test", role: "Administrator", position: "Administrator",
      roleKey: "admin", roleTemplateKey: "administrator", companyId: 101, capabilityOverrides: { allow: [], deny: [] },
      status: "active", passwordHash: passwordHash(passwordCanary), allowedPages: null },
    { id: 2, name: "Synthetic Employee", email: "employee@uid1734.test", role: "Tax Associate", position: "Tax Associate",
      roleKey: "employee", roleTemplateKey: "staff_basic", companyId: 101, capabilityOverrides: { allow: [], deny: [] },
      status: "active", passwordHash: passwordHash(passwordCanary), allowedPages: null },
    { id: 10, name: "Old Synthetic Name", email: "existing@uid1734.test", role: "Old title", position: "Old title",
      roleKey: "employee", roleTemplateKey: "staff_basic", companyId: 0, capabilityOverrides: { allow: [], deny: [] },
      status: "active", passwordHash: passwordHash("unrelated-fixture-password"), allowedPages: null },
  ];
  fs.writeFileSync(path.join(dataDir, "accounts.json"), `${JSON.stringify(accounts, null, 2)}\n`);
  fs.writeFileSync(path.join(dataDir, "roles.json"), "[]\n");
  fs.writeFileSync(path.join(dataDir, "audit-log.json"), "[]\n");
  fs.writeFileSync(workbookPath, workbookFixture());

  const appPort = await unusedPort(); const proxyPort = await unusedPort();
  odooTrap = http.createServer((_req, res) => { odooCalls += 1; res.writeHead(500); res.end(); });
  await new Promise((resolve) => odooTrap.listen(0, "127.0.0.1", resolve));
  app = spawn(process.execPath, ["server/index.js"], {
    cwd: APP,
    env: {
      ...process.env, DATA_DIR: dataDir, SESSION_DIR: sessionDir, API_PORT: String(appPort), PORT: String(appPort),
      NODE_ENV: "development", ROUTE_AUTHORITY_MODE: "enforce", AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false",
      UID1723_KOZMAN_COMPANY_ID: "101", UID1723_BENCHMARK_COMPANY_ID: "202",
      DOTENV_CONFIG_PATH: path.join(root, "absent.env"), ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${odooTrap.address().port}`),
      ODOO_DB: "uid1734_synthetic", ODOO_WRITE_ALLOWED_DBS: "uid1734_synthetic",
      ODOO_USERNAME: "synthetic", ODOO_PASSWORD: "synthetic-not-a-secret",
      AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "common",
      AZURE_CLIENT_SECRET: "uid1734-synthetic", AZURE_REDIRECT_URI: `http://127.0.0.1:${appPort}/auth/callback`,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  app.stdout.on("data", (chunk) => { serverOutput += chunk; }); app.stderr.on("data", (chunk) => { serverOutput += chunk; });
  let ready = false;
  for (let attempt = 0; attempt < 240; attempt += 1) {
    try { if ((await fetch(`http://127.0.0.1:${appPort}/health`)).ok) { ready = true; break; } } catch {}
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(ready, true, `server failed to start\n${serverOutput.slice(-3000)}`);

  proxy = http.createServer((incoming, outgoing) => {
    observed.requests.push(`${incoming.method} ${incoming.url}`);
    const upstream = http.request({ hostname: "127.0.0.1", port: appPort, path: incoming.url, method: incoming.method, headers: incoming.headers }, (response) => {
      if (incoming.url === "/integrations/odoo/signin" && response.statusCode === 200) {
        observed.sessionCookie = (response.headers["set-cookie"] || []).map((value) => String(value).split(";", 1)[0])
          .find((value) => value.startsWith("kozman.sid=")) || observed.sessionCookie;
      }
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => {
        const raw = Buffer.concat(chunks);
        if (incoming.url === "/integrations/odoo/admin/account-reconciliation" && response.statusCode === 200) {
          try { observed.previewToken = JSON.parse(raw.toString("utf8")).previewToken || null; } catch {}
        }
        outgoing.writeHead(response.statusCode || 500, response.headers);
        outgoing.end(raw, () => raw.fill(0));
      });
    });
    incoming.on("data", (chunk) => {
      if (chunk.includes(Buffer.from('"mode":"apply"'))) observed.applyBodies += 1;
    });
    upstream.on("error", () => { if (!outgoing.headersSent) outgoing.writeHead(502); outgoing.end(); });
    incoming.pipe(upstream);
  });
  await new Promise((resolve) => proxy.listen(proxyPort, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${proxyPort}`;

  const tty = new FakeTty(); let promptOutput = "";
  const hidden = readPrivateLine("Password: ", { hidden: true, input: tty, output: { isTTY: true, write: (value) => { promptOutput += value; } } });
  tty.emit("data", `${passwordCanary}\r`); let hiddenValue = await hidden;
  check("password prompt returns the entered value to memory", true, hiddenValue === passwordCanary);
  check("password prompt does not echo the password", false, promptOutput.includes(passwordCanary));
  hiddenValue = "";

  let refusedInsecure = null;
  try { await runReconciliationPreview({ origin: "http://example.test", workbookPath, credentialsProvider: async () => ({ email: "x", password: "y" }) }); }
  catch (error) { refusedInsecure = error; }
  check("non-HTTPS non-loopback origins are refused before I/O", "ORIGIN_REFUSED", refusedInsecure?.code);
  const forbiddenModes = [
    spawnSync(process.execPath, ["docs/uid1734-reconciliation-preview-client.mjs", "--apply", `--workbook=${workbookPath}`],
      { cwd: APP, encoding: "utf8", input: "" }),
    spawnSync(process.execPath, ["docs/uid1734-reconciliation-preview-client.mjs", "--origin=http://127.0.0.1:1"],
      { cwd: APP, encoding: "utf8", input: "" }),
  ];
  check("CLI exposes neither apply mode nor an origin override", true,
    forbiddenModes.every((result) => result.status !== 0 && /ARGUMENTS_INVALID/.test(`${result.stdout}${result.stderr}`)));

  const beforeInvalid = snapshot(root); const invalidCredentials = { email: "admin@uid1734.test", password: `${passwordCanary}-wrong` };
  let invalidError = null;
  try {
    await runReconciliationPreview({ origin, workbookPath, credentialsProvider: async () => invalidCredentials,
      output: () => { throw new Error("invalid authentication must not produce a ledger"); }, allowInsecureLoopback: true });
  } catch (error) { invalidError = error; }
  check("invalid credentials are refused safely", { type: true, code: "AUTHENTICATION_REFUSED" },
    { type: invalidError instanceof PreviewClientError, code: invalidError?.code });
  check("invalid credential references are cleared", { email: "", password: "" }, invalidCredentials);
  check("invalid credentials create no files or writes", beforeInvalid, snapshot(root));
  check("invalid-credential error contains no password/workbook canary", false,
    `${invalidError?.code} ${invalidError?.message}`.includes(passwordCanary) || `${invalidError?.message}`.includes(workbookCanary));

  const businessBeforeEmployee = businessSnapshot(); const callsBeforeEmployee = odooCalls;
  const employeeCredentials = { email: "employee@uid1734.test", password: passwordCanary }; let employeeError = null;
  try {
    await runReconciliationPreview({ origin, workbookPath, credentialsProvider: async () => employeeCredentials,
      output: () => { throw new Error("employee must not produce a ledger"); }, allowInsecureLoopback: true });
  } catch (error) { employeeError = error; }
  check("non-Administrator is refused before preview", "ADMINISTRATOR_REQUIRED", employeeError?.code);
  check("employee credential references are cleared", { email: "", password: "" }, employeeCredentials);
  check("non-Administrator causes no business-store write", businessBeforeEmployee, businessSnapshot());
  check("non-Administrator causes zero Odoo calls", callsBeforeEmployee, odooCalls);
  check("non-Administrator never reaches preview", 0,
    observed.requests.filter((value) => value.endsWith(" /integrations/odoo/admin/account-reconciliation")).length);

  const beforePreview = businessSnapshot(); const callsBeforePreview = odooCalls; let output = "";
  const adminCredentials = { email: "admin@uid1734.test", password: passwordCanary };
  const ledger = await runReconciliationPreview({ origin, workbookPath, credentialsProvider: async () => adminCredentials,
    output: (value) => { output += value; }, allowInsecureLoopback: true });
  check("valid Administrator authentication reaches one preview", 1,
    observed.requests.filter((value) => value.endsWith(" /integrations/odoo/admin/account-reconciliation")).length);
  check("Administrator credential references are cleared", { email: "", password: "" }, adminCredentials);
  check("sanitized totals separate matches, migrations, updates, creations, skips and conflicts",
    { matched: 1, proposedUpdates: 1, legacyMigrations: 1, proposedCreations: 1, skipped: 1, conflicts: 0 }, ledger.totals);
  check("sanitized ledger labels the legacy-company migration", true,
    ledger.legacyMigrations.length === 1 && ledger.legacyMigrations[0].classification === "legacy-company-migration"
      && ledger.legacyMigrations[0].accountId === 10);
  check("ledger is separated by company", [{ company: "benchmark", matched: 0, updates: 0, creations: 1 },
    { company: "kozman", matched: 1, updates: 1, creations: 0 }], ledger.companies.map((company) => ({
    company: company.company, matched: company.matched.length,
    updates: company.proposedUpdates.length, creations: company.proposedCreations.length,
  })));
  check("matched ledger contains the approved review fields",
    { company: "kozman", person: "Synthetic Existing Person", position: "Tax Manager", proposedRoleTemplate: "staff_oversight" },
    Object.fromEntries(["company", "person", "position", "proposedRoleTemplate"].map((key) => [key, ledger.matched[0][key]])));
  check("creation ledger contains the proposed person without email",
    { company: "benchmark", person: "Synthetic Proposed Person", position: "Accountant", proposedRoleTemplate: "staff_basic", email: false },
    { ...Object.fromEntries(["company", "person", "position", "proposedRoleTemplate"].map((key) => [key, ledger.proposedCreations[0][key]])),
      email: "email" in ledger.proposedCreations[0] });
  check("preview confirms zero business writes, zero Odoo calls and an explicit stop",
    { businessWrites: 0, odooCalls: 0, applyCalled: false, invitationsSent: 0, stoppedBeforeApply: true },
    Object.fromEntries(["businessWrites", "odooCalls", "applyCalled", "invitationsSent", "stoppedBeforeApply"].map((key) => [key, ledger[key]])));
  check("preview leaves all business stores byte-identical", beforePreview, businessSnapshot());
  check("preview makes zero Odoo calls", callsBeforePreview, odooCalls);
  // 1772: every run that opened a session now closes it (the second and the third), so sign-out is the fourth route.
  check("client uses only sign-in, me, preview and sign-out routes, and signs out of every session it opened",
    ["POST /integrations/odoo/signin", "POST /integrations/odoo/signin", "GET /integrations/odoo/me", "POST /integrations/odoo/signout",
      "POST /integrations/odoo/signin", "GET /integrations/odoo/me", "POST /integrations/odoo/admin/account-reconciliation", "POST /integrations/odoo/signout"],
    observed.requests);
  check("apply mode and invitation endpoints are never called",
    { applyBodies: 0, invitePaths: 0 }, { applyBodies: observed.applyBodies,
      invitePaths: observed.requests.filter((value) => /invite|apply/i.test(value)).length });
  check("preview token exists at the server boundary but is absent from output", { issued: true, leaked: false },
    { issued: typeof observed.previewToken === "string" && observed.previewToken.length > 20,
      leaked: Boolean(observed.previewToken && output.includes(observed.previewToken)) });
  check("preview token and session cookie appear in no output, server log or test file", false,
    [observed.previewToken, observed.sessionCookie].filter(Boolean).some((secret) => output.includes(secret)
      || serverOutput.includes(secret) || filesContaining(root, [secret]).length > 0));
  check("sanitized output contains neither credential nor workbook canary", false,
    output.includes(passwordCanary) || output.includes(workbookCanary) || output.includes("admin@uid1734.test")
      || serverOutput.includes(passwordCanary) || serverOutput.includes(workbookCanary));
  check("process arguments contain neither credential nor workbook bytes", false,
    [...process.argv, ...app.spawnargs].some((value) => String(value).includes(passwordCanary) || String(value).includes(workbookCanary)));
  check("preview ledger stores neither credential nor workbook content", false,
    filesContaining(dataDir, [passwordCanary, workbookCanary]).length > 0);
  check("no plaintext credential JSON file is created", false,
    fs.existsSync(path.join(root, ".uid1709-backfill-credentials.json"))
      || Object.keys(snapshot(root)).some((name) => /credential.*\.json$/i.test(name)));

  fs.unlinkSync(workbookPath);
  check("after removing the controlled input, canaries are absent from the test filesystem", [],
    filesContaining(root, [passwordCanary, workbookCanary]));
} finally {
  observed.previewToken = null;
  observed.sessionCookie = null;
  await closeServer(proxy); await stopChild(app); await closeServer(odooTrap);
  fs.rmSync(root, { recursive: true, force: true });
}
check("temporary files, stores, sessions, processes and ports are cleaned in finally", false, fs.existsSync(root));
console.log(`UID 1734 in-memory reconciliation-preview client matrix: ${passed}/${passed} checks pass`);
