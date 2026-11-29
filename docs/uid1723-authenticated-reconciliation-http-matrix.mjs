// UID 1723 — real HTTP/session boundary for Administrator-only account reconciliation.
// Synthetic workbook, accounts, stores, sessions and loopback Odoo trap only.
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
const root = fs.mkdtempSync(path.join(os.tmpdir(), "uid1723-http-"));
const dataDir = path.join(root, "data");
const sessionDir = path.join(root, "sessions");
const port = 5963;
const base = `http://127.0.0.1:${port}`;
const password = "UID1723-Synthetic-Password-19!";
const route = "/integrations/odoo/admin/account-reconciliation";
let child; let trap; let serverOutput = ""; let odooCalls = 0; let passed = 0;

const check = (label, expected, actual) => {
  assert.deepEqual(actual, expected, label);
  passed += 1;
  console.log(`PASS ${label}: ${JSON.stringify(actual)}`);
};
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
  end.writeUInt16LE(Object.keys(entries).length, 10); end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(body.length, 16);
  return Buffer.concat([body, directory, end]);
}
const xml = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function sheet(rows) {
  return `<worksheet><sheetData>${rows.map((row, rowIndex) => `<row r="${rowIndex + 1}">${row.map((value, columnIndex) => {
    const column = String.fromCharCode(65 + columnIndex);
    return `<c r="${column}${rowIndex + 1}" t="inlineStr"><is><t>${xml(value)}</t></is></c>`;
  }).join("")}</row>`).join("")}</sheetData></worksheet>`;
}
function rosterWorkbook({ secondName = "Synthetic Benchmark Person", includeSkipped = true } = {}) {
  const header = ["No.", "Name", "Email", "Position", "Status", "Department"];
  const kozmanRows = [header, ["1", "Synthetic Existing Person", "existing@uid1723.test", "Tax Manager", "Active", "Tax"]];
  if (includeSkipped) kozmanRows.push(["2", "", "vacant@uid1723.test", "Tax Associate", "Inactive", "Tax"]);
  const benchmarkRows = [header, ["1", secondName, "new@uid1723.test", "Accountant", "Active", "Accounting"]];
  return zip({
    "xl/workbook.xml": '<workbook><sheets><sheet name="Kozman & Co" r:id="rId1"/><sheet name="Benchmark Consultancy" r:id="rId2"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
    "xl/worksheets/sheet1.xml": sheet(kozmanRows),
    "xl/worksheets/sheet2.xml": sheet(benchmarkRows),
  });
}

const accounts = [
  { id: 1, name: "Synthetic Administrator One", email: "admin1@uid1723.test", role: "Administrator", position: "Administrator",
    roleKey: "admin", roleTemplateKey: "administrator", companyId: 101, capabilityOverrides: { allow: [], deny: [] },
    status: "active", passwordHash: passwordHash(password), allowedPages: null },
  { id: 2, name: "Synthetic Administrator Two", email: "admin2@uid1723.test", role: "Administrator", position: "Administrator",
    roleKey: "admin", roleTemplateKey: "administrator", companyId: 101, capabilityOverrides: { allow: [], deny: [] },
    status: "active", passwordHash: passwordHash(password), allowedPages: null },
  { id: 3, name: "Synthetic Employee", email: "employee@uid1723.test", role: "Tax Associate", position: "Tax Associate",
    roleKey: "employee", roleTemplateKey: "staff_basic", companyId: 101, capabilityOverrides: { allow: [], deny: [] },
    status: "active", passwordHash: passwordHash(password), allowedPages: null },
  { id: 10, name: "Old Synthetic Name", email: "existing@uid1723.test", role: "Old title", position: "Old title",
    roleKey: "employee", roleTemplateKey: "staff_basic", companyId: 0, capabilityOverrides: { allow: [], deny: [] },
    status: "active", passwordHash: passwordHash(password), allowedPages: null },
];
fs.mkdirSync(dataDir, { recursive: true }); fs.mkdirSync(sessionDir, { recursive: true });
fs.writeFileSync(path.join(dataDir, "accounts.json"), `${JSON.stringify(accounts, null, 2)}\n`);
fs.writeFileSync(path.join(dataDir, "roles.json"), "[]\n");
fs.writeFileSync(path.join(dataDir, "audit-log.json"), "[]\n");

const workbook = rosterWorkbook();
const payload = (mode, extra = {}) => ({
  mode, workbookBase64: workbook.toString("base64"), ...extra,
});
async function jsonRequest(cookie, body, { omitBody = false } = {}) {
  const response = await fetch(`${base}${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    ...(!omitBody ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json().catch(() => ({})) };
}
async function login(email) {
  const response = await fetch(`${base}/integrations/odoo/signin`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(response.status, 200, `login failed for ${email}`);
  return (response.headers.get("set-cookie") || "").split(";")[0];
}
function fileSnapshot(directory) {
  const result = {};
  const walk = (current) => {
    if (!fs.existsSync(current)) return;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) walk(absolute);
      else result[path.relative(directory, absolute).replace(/\\/g, "/")] = sha256(fs.readFileSync(absolute));
    }
  };
  walk(directory);
  return result;
}
function sessionAuthoritySnapshot() {
  if (!fs.existsSync(sessionDir)) return {};
  return Object.fromEntries(fs.readdirSync(sessionDir).sort().map((name) => {
    const value = JSON.parse(fs.readFileSync(path.join(sessionDir, name), "utf8"));
    return [name, Number(value.accountId) || null];
  }));
}
async function refusedWithoutEffects(label, cookie, body, status, code, options = {}) {
  const storesBefore = fileSnapshot(dataDir); const sessionsBefore = sessionAuthoritySnapshot(); const callsBefore = odooCalls;
  const response = await jsonRequest(cookie, body, options);
  check(`${label} response`, { status, code }, { status: response.status, code: response.body.code || null });
  check(`${label} leaves every data/reconciliation store byte-identical`, storesBefore, fileSnapshot(dataDir));
  check(`${label} invalidates no session`, sessionsBefore, sessionAuthoritySnapshot());
  check(`${label} makes zero Odoo calls`, callsBefore, odooCalls);
  return response;
}
const accountPath = path.join(dataDir, "accounts.json");
const rolePath = path.join(dataDir, "roles.json");
const previewPath = path.join(dataDir, ".uid1723-reconciliation-previews.json");
const auditPath = path.join(dataDir, "audit-log.json");
const writeAccounts = (rows) => fs.writeFileSync(accountPath, `${JSON.stringify(rows, null, 2)}\n`);

try {
  trap = http.createServer((_req, res) => { odooCalls += 1; res.writeHead(500, { "Content-Type": "application/json" }); res.end("{}"); });
  await new Promise((resolve) => trap.listen(0, "127.0.0.1", resolve));
  const trapPort = trap.address().port;
  child = spawn(process.execPath, ["server/index.js"], {
    cwd: APP,
    env: {
      ...process.env, DATA_DIR: dataDir, SESSION_DIR: sessionDir, API_PORT: String(port), PORT: String(port),
      NODE_ENV: "development", ROUTE_AUTHORITY_MODE: "enforce", AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false",
      UID1723_KOZMAN_COMPANY_ID: "101", UID1723_BENCHMARK_COMPANY_ID: "202",
      DOTENV_CONFIG_PATH: path.join(root, "absent.env"), ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${trapPort}`),
      ODOO_DB: "uid1723_synthetic", ODOO_WRITE_ALLOWED_DBS: "uid1723_synthetic",
      ODOO_USERNAME: "synthetic", ODOO_PASSWORD: "synthetic-not-a-secret",
      AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "common",
      AZURE_CLIENT_SECRET: "uid1723-synthetic", AZURE_REDIRECT_URI: `${base}/auth/callback`,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", (chunk) => { serverOutput += chunk; });
  child.stderr.on("data", (chunk) => { serverOutput += chunk; });
  let ready = false;
  for (let attempt = 0; attempt < 240; attempt += 1) {
    try { if ((await fetch(`${base}/health`)).ok) { ready = true; break; } } catch {}
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(ready, true, `server failed to start\n${serverOutput.slice(-4000)}`);
  check("enforce-mode authority census includes the authenticated route",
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
    true, /85 mutating route\(s\).*declared 85 \(capability=68 ownership=11 public=5 unbuilt=1\).*measurement=ready/.test(serverOutput));

  const startupCalls = odooCalls;
  await refusedWithoutEffects("unauthenticated preview", null, payload("preview"), 401, "UNAUTHENTICATED");
  await refusedWithoutEffects("unauthenticated apply", null, payload("apply", { previewToken: "forged", confirmation: "UID1723-APPLY-v1" }), 401, "UNAUTHENTICATED");
  await refusedWithoutEffects("missing request body", null, null, 401, "UNAUTHENTICATED", { omitBody: true });

  const employeeCookie = await login("employee@uid1723.test");
  const adminOneCookieInitial = await login("admin1@uid1723.test");
  const adminTwoCookie = await login("admin2@uid1723.test");
  await refusedWithoutEffects("ordinary employee preview", employeeCookie, payload("preview"), 403, "ADMIN_ONLY");
  await refusedWithoutEffects("ordinary employee apply", employeeCookie,
    payload("apply", { previewToken: "forged", confirmation: "UID1723-APPLY-v1" }), 403, "ADMIN_ONLY");
  for (const [label, field, value] of [
    ["employee supplying Administrator ID", "actorId", 1],
    ["employee supplying own ID", "operatorId", 3],
    ["employee supplying forged identity", "actorId", 999999],
  ]) {
    await refusedWithoutEffects(label, employeeCookie, { ...payload("preview"), [field]: value }, 403, "ADMIN_ONLY");
  }
  await refusedWithoutEffects("Administrator request rejects supplied actor identity", adminOneCookieInitial,
    { ...payload("preview"), actorId: 1 }, 400, "RECONCILIATION_REQUEST_INVALID");
  await refusedWithoutEffects("Administrator request rejects supplied company identity", adminOneCookieInitial,
    { ...payload("preview"), company: 999 }, 400, "RECONCILIATION_REQUEST_INVALID");

  const originalAccountBytes = fs.readFileSync(accountPath);
  const originalAccounts = JSON.parse(originalAccountBytes);
  writeAccounts(originalAccounts.map((row) => row.id === 1 ? { ...row, status: "disabled" } : row));
  await refusedWithoutEffects("disabled Administrator preview", adminOneCookieInitial, payload("preview"), 401, "UNAUTHENTICATED");
  fs.writeFileSync(accountPath, originalAccountBytes);
  writeAccounts(originalAccounts.filter((row) => row.id !== 1));
  await refusedWithoutEffects("deleted Administrator preview", adminOneCookieInitial, payload("preview"), 401, "UNAUTHENTICATED");
  fs.writeFileSync(accountPath, originalAccountBytes);

  const unlistedEmail = "unlisted-collision@uid1723.test";
  const unlistedSource = originalAccounts.find((row) => row.id === 10);
  writeAccounts([...originalAccounts,
    { ...unlistedSource, id: 30, name: "Unlisted assigned identity", email: unlistedEmail, companyId: 101 },
    { ...unlistedSource, id: 31, name: "Unlisted company-less identity", email: unlistedEmail, companyId: null },
  ]);
  const unlistedConflict = await refusedWithoutEffects("unlisted persisted identity collision preview",
    adminOneCookieInitial, payload("preview"), 409, "RECONCILIATION_IDENTITY_CONFLICT");
  check("unlisted persisted collision is sanitized and produces no actionable preview state", {
    reason: true, token: false, email: false, ledger: false,
  }, {
    reason: unlistedConflict.body.conflicts?.some((item) => item.reason === "target-and-legacy-email-collision") === true,
    token: "previewToken" in unlistedConflict.body,
    email: JSON.stringify(unlistedConflict.body).includes(unlistedEmail),
    ledger: fs.existsSync(previewPath),
  });
  fs.writeFileSync(accountPath, originalAccountBytes);

  writeAccounts([...originalAccounts, { ...originalAccounts.find((row) => row.id === 10), id: 20, companyId: 101 }]);
  const targetLegacyConflict = await refusedWithoutEffects("target-company plus company-less identity preview",
    adminOneCookieInitial, payload("preview"), 409, "RECONCILIATION_IDENTITY_CONFLICT");
  check("target-company plus company-less HTTP conflict is sanitized and has no token", {
    reason: true, token: false, email: false,
  }, {
    reason: targetLegacyConflict.body.conflicts?.some((item) => item.reason === "target-and-legacy-email-collision") === true,
    token: "previewToken" in targetLegacyConflict.body,
    email: JSON.stringify(targetLegacyConflict.body).includes("@uid1723.test"),
  });
  fs.writeFileSync(accountPath, originalAccountBytes);

  writeAccounts([...originalAccounts, { ...originalAccounts.find((row) => row.id === 10),
    name: "Unlisted duplicate stable ID", email: "unlisted-duplicate@uid1723.test", companyId: 202 }]);
  const duplicateIdConflict = await refusedWithoutEffects("duplicate stable account ID preview",
    adminOneCookieInitial, payload("preview"), 409, "RECONCILIATION_IDENTITY_CONFLICT");
  check("duplicate stable-ID HTTP conflict is sanitized and has no token", {
    reason: true, ids: [10], token: false, email: false,
  }, {
    reason: duplicateIdConflict.body.conflicts?.some((item) => item.reason === "account-id-duplicate") === true,
    ids: duplicateIdConflict.body.conflicts?.find((item) => item.reason === "account-id-duplicate")?.accountIds,
    token: "previewToken" in duplicateIdConflict.body,
    email: JSON.stringify(duplicateIdConflict.body).includes("@uid1723.test"),
  });
  fs.writeFileSync(accountPath, originalAccountBytes);

  const firstPreview = await jsonRequest(adminOneCookieInitial, payload("preview"));
  check("valid Administrator preview succeeds with an explicit legacy migration", {
    status: 200, mode: "preview", businessWrites: 0, migrations: 1, missing: 1, conflicts: 0,
  }, { status: firstPreview.status, mode: firstPreview.body.mode, businessWrites: firstPreview.body.businessWrites,
    migrations: firstPreview.body.legacyMigrationCount, missing: firstPreview.body.missingCount, conflicts: firstPreview.body.conflictCount });
  check("HTTP preview classifies and reviews the legacy account without exposing its email", true,
    firstPreview.body.legacyMigrations?.length === 1
      && firstPreview.body.legacyMigrations[0].classification === "legacy-company-migration"
      && firstPreview.body.legacyMigrations[0].id === 10
      && !JSON.stringify(firstPreview.body.legacyMigrations[0]).includes("@uid1723.test"));
  check("preview exposes no caller-selected operator identity", false,
    ["actorId", "operatorId", "email", "role", "position", "securityRank"].some((key) => key in firstPreview.body));
  check("preview makes zero Odoo calls", startupCalls, odooCalls);
  const firstToken = firstPreview.body.previewToken;
  check("preview ledger stores only the token hash", { plaintext: false, hashed: true }, {
    plaintext: fs.readFileSync(previewPath, "utf8").includes(firstToken),
    hashed: fs.readFileSync(previewPath, "utf8").includes(sha256(firstToken)),
  });

  await refusedWithoutEffects("ordinary employee cannot apply an Administrator token", employeeCookie,
    payload("apply", { previewToken: firstToken, confirmation: "UID1723-APPLY-v1" }), 403, "ADMIN_ONLY");
  await refusedWithoutEffects("second Administrator cannot apply the first Administrator token", adminTwoCookie,
    payload("apply", { previewToken: firstToken, confirmation: "UID1723-APPLY-v1" }), 403, "RECONCILIATION_PREVIEW_OPERATOR_MISMATCH");
  await refusedWithoutEffects("missing preview token", adminOneCookieInitial,
    payload("apply", { previewToken: "", confirmation: "UID1723-APPLY-v1" }), 400, "RECONCILIATION_PREVIEW_REQUIRED");

  writeAccounts(originalAccounts.map((row) => row.id === 1 ? { ...row, status: "disabled" } : row));
  await refusedWithoutEffects("Administrator disabled after preview", adminOneCookieInitial,
    payload("apply", { previewToken: firstToken, confirmation: "UID1723-APPLY-v1" }), 401, "UNAUTHENTICATED");
  fs.writeFileSync(accountPath, originalAccountBytes);
  writeAccounts(originalAccounts.filter((row) => row.id !== 1));
  await refusedWithoutEffects("Administrator deleted after preview", adminOneCookieInitial,
    payload("apply", { previewToken: firstToken, confirmation: "UID1723-APPLY-v1" }), 401, "UNAUTHENTICATED");
  fs.writeFileSync(accountPath, originalAccountBytes);
  writeAccounts(originalAccounts.map((row) => row.id === 1 ? { ...row, roleKey: "employee", roleTemplateKey: "staff_basic" } : row));
  await refusedWithoutEffects("Administrator demoted after preview", adminOneCookieInitial,
    payload("apply", { previewToken: firstToken, confirmation: "UID1723-APPLY-v1" }), 403, "ADMIN_ONLY");
  fs.writeFileSync(accountPath, originalAccountBytes);
  writeAccounts(originalAccounts.map((row) => row.id === 1
    ? { ...row, capabilityOverrides: { allow: [], deny: ["manageRoles"] } } : row));
  await refusedWithoutEffects("Administrator authority removed after preview", adminOneCookieInitial,
    payload("apply", { previewToken: firstToken, confirmation: "UID1723-APPLY-v1" }), 403, "ADMIN_ONLY");
  fs.writeFileSync(accountPath, originalAccountBytes);

  const accountDriftPreview = await jsonRequest(adminOneCookieInitial, payload("preview"));
  fs.appendFileSync(accountPath, " ");
  await refusedWithoutEffects("changed account store", adminOneCookieInitial,
    payload("apply", { previewToken: accountDriftPreview.body.previewToken, confirmation: "UID1723-APPLY-v1" }),
    409, "RECONCILIATION_ACCOUNT_STATE_CHANGED");
  fs.writeFileSync(accountPath, originalAccountBytes);

  const roleDriftPreview = await jsonRequest(adminOneCookieInitial, payload("preview"));
  const roleBytes = fs.readFileSync(rolePath); fs.appendFileSync(rolePath, " ");
  await refusedWithoutEffects("changed role store", adminOneCookieInitial,
    payload("apply", { previewToken: roleDriftPreview.body.previewToken, confirmation: "UID1723-APPLY-v1" }),
    409, "RECONCILIATION_ROLE_STATE_CHANGED");
  fs.writeFileSync(rolePath, roleBytes);

  const workbookDriftPreview = await jsonRequest(adminOneCookieInitial, payload("preview"));
  const changedWorkbook = rosterWorkbook({ secondName: "Changed Synthetic Benchmark Person" });
  await refusedWithoutEffects("changed workbook, plan and roster rows", adminOneCookieInitial, {
    ...payload("apply", { previewToken: workbookDriftPreview.body.previewToken, confirmation: "UID1723-APPLY-v1" }),
    workbookBase64: changedWorkbook.toString("base64"),
  }, 409, "RECONCILIATION_SOURCE_CHANGED");

  const expiredPreview = await jsonRequest(adminOneCookieInitial, payload("preview"));
  const previewLedger = JSON.parse(fs.readFileSync(previewPath, "utf8"));
  previewLedger.at(-1).expiresAt = "2000-01-01T00:00:00.000Z";
  fs.writeFileSync(previewPath, `${JSON.stringify(previewLedger, null, 2)}\n`);
  await refusedWithoutEffects("expired preview", adminOneCookieInitial,
    payload("apply", { previewToken: expiredPreview.body.previewToken, confirmation: "UID1723-APPLY-v1" }),
    409, "RECONCILIATION_PREVIEW_EXPIRED");

  const sessionPreview = await jsonRequest(adminOneCookieInitial, payload("preview"));
  for (const name of fs.readdirSync(sessionDir)) {
    const session = JSON.parse(fs.readFileSync(path.join(sessionDir, name), "utf8"));
    if (Number(session.accountId) === 1) fs.unlinkSync(path.join(sessionDir, name));
  }
  await refusedWithoutEffects("invalidated session after preview", adminOneCookieInitial,
    payload("apply", { previewToken: sessionPreview.body.previewToken, confirmation: "UID1723-APPLY-v1" }),
    401, "UNAUTHENTICATED");
  const adminOneCookie = await login("admin1@uid1723.test");

  const applyPreview = await jsonRequest(adminOneCookie, payload("preview"));
  const beforeApplyAccounts = JSON.parse(fs.readFileSync(accountPath, "utf8"));
  const beforeApplyAudit = JSON.parse(fs.readFileSync(auditPath, "utf8"));
  const applyResponse = await jsonRequest(adminOneCookie, payload("apply", {
    previewToken: applyPreview.body.previewToken, confirmation: "UID1723-APPLY-v1",
  }));
  check("valid active Administrator apply reaches the transaction",
    { status: 200, mode: "apply", changed: [10], created: 1 },
    { status: applyResponse.status, mode: applyResponse.body.mode, changed: applyResponse.body.changedIds, created: applyResponse.body.created.length });
  const afterApplyAccounts = JSON.parse(fs.readFileSync(accountPath, "utf8"));
  const afterApplyAudit = JSON.parse(fs.readFileSync(auditPath, "utf8"));
  check("valid apply creates exactly the reviewed record and preserves all prior IDs",
    { before: beforeApplyAccounts.length, after: beforeApplyAccounts.length + 1, preserved: true },
    { before: beforeApplyAccounts.length, after: afterApplyAccounts.length,
      preserved: beforeApplyAccounts.every((before) => afterApplyAccounts.some((after) => after.id === before.id)) });
  check("HTTP apply preserves migrated credentials and creates no migration invitation", true, (() => {
    const before = beforeApplyAccounts.find((row) => row.id === 10); const after = afterApplyAccounts.find((row) => row.id === 10);
    return after.companyId === 101 && after.passwordHash === before.passwordHash
      && !Object.keys(after).some((key) => /inviteToken|resetToken/i.test(key));
  })());
  check("valid apply records one token-free authenticated audit event",
    { added: 1, actor: "1", leaksToken: false },
    { added: afterApplyAudit.length - beforeApplyAudit.length, actor: afterApplyAudit.at(-1).actor,
      leaksToken: JSON.stringify(afterApplyAudit).includes(applyPreview.body.previewToken) });
  check("valid apply creates no Odoo call", startupCalls, odooCalls);

  await refusedWithoutEffects("consumed preview replay", adminOneCookie,
    payload("apply", { previewToken: applyPreview.body.previewToken, confirmation: "UID1723-APPLY-v1" }),
    409, "RECONCILIATION_PREVIEW_INVALID");

  const noOpPreview = await jsonRequest(adminOneCookie, payload("preview"));
  const businessBeforeNoOp = {
    accounts: sha256(fs.readFileSync(accountPath)), roles: sha256(fs.readFileSync(rolePath)),
    audit: sha256(fs.readFileSync(auditPath)), sessions: sessionAuthoritySnapshot(), odooCalls,
  };
  const noOp = await jsonRequest(adminOneCookie, payload("apply", {
    previewToken: noOpPreview.body.previewToken, confirmation: "UID1723-APPLY-v1",
  }));
  check("second authenticated reconciliation is a true business no-op",
    { status: 200, changed: 0, created: 0, unchanged: 2 }, {
      status: noOp.status, changed: noOp.body.changedIds.length,
      created: noOp.body.created.length, unchanged: noOp.body.unchangedIds.length,
    });
  check("no-op leaves business, role, audit, session authority and Odoo effects unchanged",
    businessBeforeNoOp, {
      accounts: sha256(fs.readFileSync(accountPath)), roles: sha256(fs.readFileSync(rolePath)),
      audit: sha256(fs.readFileSync(auditPath)), sessions: sessionAuthoritySnapshot(), odooCalls,
    });

  const workbookPath = path.join(root, "roster.xlsx");
  fs.writeFileSync(workbookPath, workbook);
  const cliStoresBefore = fileSnapshot(dataDir);
  const readOnlyCli = await new Promise((resolve) => {
    const cli = spawn(process.execPath, ["docs/uid1723-account-reconciliation.mjs", "--dry-run",
      `--workbook=${workbookPath}`, `--data-dir=${dataDir}`,
      "--kozman-company-id=101", "--benchmark-company-id=202"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"] });
    let output = ""; cli.stdout.on("data", (chunk) => { output += chunk; }); cli.stderr.on("data", (chunk) => { output += chunk; });
    cli.on("exit", (code) => resolve({ code, output }));
  });
  const readOnlyReport = JSON.parse(readOnlyCli.output);
  check("local CLI is a successful read-only preparation tool",
    { code: 0, mode: "read-only-preparation", businessWrites: 0, previewIssued: false },
    { code: readOnlyCli.code, mode: readOnlyReport.mode, businessWrites: readOnlyReport.businessWrites, previewIssued: readOnlyReport.previewIssued });
  check("read-only CLI creates no preview ledger or business-store write", cliStoresBefore, fileSnapshot(dataDir));
  const cliResult = await new Promise((resolve) => {
    const cli = spawn(process.execPath, ["docs/uid1723-account-reconciliation.mjs", "--apply",
      `--workbook=${workbookPath}`, `--data-dir=${dataDir}`,
      "--kozman-company-id=101", "--benchmark-company-id=202", "--operator-id=1"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"] });
    let output = ""; cli.stdout.on("data", (chunk) => { output += chunk; }); cli.stderr.on("data", (chunk) => { output += chunk; });
    cli.on("exit", (code) => resolve({ code, output }));
  });
  check("legacy direct-apply/operator CLI boundary is refused", true,
    cliResult.code !== 0 && /read-only|authenticated preview\/apply/i.test(cliResult.output));
  check("server logs contain no preview token", false,
    [firstToken, applyPreview.body.previewToken, noOpPreview.body.previewToken].some((token) => serverOutput.includes(token)));
  check("all reconciliation HTTP activity makes zero Odoo calls", startupCalls, odooCalls);
} finally {
  if (child && child.exitCode === null) child.kill();
  if (trap) await new Promise((resolve) => trap.close(resolve));
  fs.rmSync(root, { recursive: true, force: true });
}
check("temporary HTTP fixture, sessions and stores are removed", false, fs.existsSync(root));
console.log(`UID 1723 authenticated reconciliation HTTP matrix: ${passed}/${passed} checks pass`);
