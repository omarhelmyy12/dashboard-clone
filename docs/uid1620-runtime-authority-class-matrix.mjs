// UID 1620 — runtime enforcement of the authority CLASS declared for every mutating route.
//
// Mutants run only from private copies under os.tmpdir(). The real worktree is hashed, checked clean
// before the run, and checked again after finally cleanup. No production host or Odoo service is used.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { createRouteAuthorityRegistry } from "../server/route-authority-policy.mjs";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SERVER = path.join(APP, "server", "index.js");
const POLICY_MODULE = path.join(APP, "server", "route-authority-policy.mjs");
const REGISTRATION_MODULE = path.join(APP, "server", "route-authority-registration.mjs");
const PASSWORD = "UID-1620-disposable-password!";
const allowDirty = process.argv.includes("--allow-dirty");
const initialStatus = spawnSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: APP, encoding: "utf8" }).stdout;
if (initialStatus.trim() && !allowDirty) {
  console.error("UID 1620 matrix refuses to mutate from a dirty worktree. Commit or clean the tree first.");
  console.error(initialStatus.trim());
  process.exit(2);
}

const sourceHash = crypto.createHash("sha256").update(fs.readFileSync(SERVER)).digest("hex");
const policyHash = crypto.createHash("sha256").update(fs.readFileSync(POLICY_MODULE)).digest("hex");
const registrationHash = crypto.createHash("sha256").update(fs.readFileSync(REGISTRATION_MODULE)).digest("hex");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "uid1620-authority-class-"));
const children = new Set();
let pass = 0;
let fail = 0;
let odooCalls = 0;

function check(label, expected, actual) {
  const ok = JSON.stringify(expected) === JSON.stringify(actual);
  if (ok) pass += 1; else fail += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}`);
  if (!ok) console.log(`  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
}

const passwordHash = (password) => {
  const salt = crypto.randomBytes(16).toString("hex");
  return `${salt}:${crypto.scryptSync(password, salt, 64).toString("hex")}`;
};
const account = (id, name, email, roleKey) => ({
  id, name, email, role: roleKey === "admin" ? "Administrator" : "Employee", roleKey,
  allowedPages: null, clientId: null, status: "active", capabilities: ["viewNexoraAi"], passwordHash: passwordHash(PASSWORD),
  createdAt: "2026-09-13T00:00:00.000Z",
});

function directorySnapshot(directory) {
  const rows = [];
  const visit = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) visit(absolute);
      else rows.push([path.relative(directory, absolute).replaceAll("\\", "/"), crypto.createHash("sha256").update(fs.readFileSync(absolute)).digest("hex")]);
    }
  };
  visit(directory);
  return rows;
}

const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once("error", reject);
  server.listen(0, "127.0.0.1", () => {
    const port = server.address().port;
    server.close(() => resolve(port));
  });
});

function makeAppCopy(name, mutate) {
  const copyRoot = path.join(root, name);
  fs.mkdirSync(copyRoot, { recursive: true });
  fs.cpSync(path.join(APP, "server"), path.join(copyRoot, "server"), { recursive: true });
  fs.cpSync(path.join(APP, "shared"), path.join(copyRoot, "shared"), { recursive: true });
  fs.copyFileSync(path.join(APP, "package.json"), path.join(copyRoot, "package.json"));
  fs.symlinkSync(path.join(APP, "node_modules"), path.join(copyRoot, "node_modules"), process.platform === "win32" ? "junction" : "dir");
  const transforms = typeof mutate === "function" ? { index: mutate } : (mutate || {});
  for (const [part, relative] of Object.entries({
    index: ["server", "index.js"],
    registration: ["server", "route-authority-registration.mjs"],
    policy: ["server", "route-authority-policy.mjs"],
    capabilities: ["server", "account-capabilities.mjs"],
  })) {
    if (!transforms[part]) continue;
    const target = path.join(copyRoot, ...relative);
    const before = fs.readFileSync(target, "utf8").replace(/\r\n/g, "\n");
    const after = transforms[part](before);
    assert.notEqual(after, "", `${name}: mutation produced empty ${part} source`);
    assert.notEqual(after, before, `${name}: ${part} mutation anchor did not change source`);
    fs.writeFileSync(target, after);
  }
  // THE TREE IS COMPLETE, not "a file arrived". A copy read while it is still being written is a whole
  // run graded against something that is not the subject — an audit lane lost a three-mutant run that way,
  // and every mutant read INVISIBLE, which would have been a devastating finding and was void. The copy
  // here is synchronous, so this cannot race; it is asserted anyway, because the property the next
  // person needs is "this tree is the subject", and that is worth stating rather than inferring from the
  // absence of an error. Sizes, not hashes: the mutated files are meant to differ, and a size-and-count
  // check catches a truncated or partial copy without pretending to verify content.
  for (const dir of ["server", "shared"]) {
    const list = (root_) => {
      const out = [];
      const walkDir = (d, rel = "") => {
        for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
          const full = path.join(d, entry.name);
          if (entry.isDirectory()) walkDir(full, path.join(rel, entry.name));
          else out.push([path.join(rel, entry.name), fs.statSync(full).size]);
        }
      };
      walkDir(path.join(root_, dir));
      return out.sort((a, b) => a[0].localeCompare(b[0]));
    };
    const source = list(APP);
    const copied = list(copyRoot);
    assert.equal(copied.length, source.length, `${name}: ${dir}/ copied ${copied.length} files, source has ${source.length}`);
    const mutatedNames = new Set(Object.values({ index: "index.js", registration: "route-authority-registration.mjs", policy: "route-authority-policy.mjs", capabilities: "account-capabilities.mjs" }));
    for (let i = 0; i < source.length; i += 1) {
      assert.equal(copied[i][0], source[i][0], `${name}: ${dir}/ file list differs at ${i}`);
      if (mutatedNames.has(path.basename(source[i][0]))) continue; // these are meant to differ
      assert.equal(copied[i][1], source[i][1], `${name}: ${dir}/${source[i][0]} copied at ${copied[i][1]} bytes, source is ${source[i][1]}`);
    }
  }
  return copyRoot;
}

async function boot(name, mutate) {
  const copyRoot = makeAppCopy(name, mutate);
  const data = path.join(copyRoot, "data-fixture");
  const sessions = path.join(copyRoot, "sessions-fixture");
  fs.mkdirSync(data, { recursive: true });
  fs.mkdirSync(sessions, { recursive: true });
  fs.writeFileSync(path.join(data, "accounts.json"), `${JSON.stringify([
    account(1, "Runtime Admin", "admin@uid1620.test", "admin"),
    account(2, "Alice", "alice@uid1620.test", "employee"),
    account(3, "Bob", "bob@uid1620.test", "employee"),
    account(4, "No Capability", "nobody@uid1620.test", "auditor"),
    // Settings is Administrator-only since t1/settings-admin-only (2026-09-19): every Settings handler
    // starts with settingsAdministratorOnly. An employee driving a Settings route is now refused by THAT,
    // so a mutant that neutralises the capability layer would still be refused and the row would grade the
    // union of two gates instead of the layer it names. This actor passes the Settings gate (roleKey admin)
    // and has the three Settings capabilities denied per account, so the layer under test is the only
    // barrier left. resolveCapabilities applies deny last, for an admin too.
    { ...account(5, "Denied Administrator", "denied@uid1620.test", "admin"),
      capabilityOverrides: { allow: [], deny: ["manageIntegrations", "runFirmWideJobs", "manageRoles"] } },
  ], null, 2)}\n`);
  const port = await freePort();
  const child = spawn(process.execPath, ["server/index.js"], {
    cwd: copyRoot,
    env: {
      ...process.env,
      WORKSPACE_TEST_MODE: "1",
      ROUTE_AUTHORITY_MODE: "enforce",
      AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false",
      DATA_DIR: data,
      SESSION_DIR: sessions,
      API_PORT: String(port),
      PORT: String(port),
      NODE_ENV: "development",
      ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${odooTrap.address().port}`),
      ODOO_DB: "none",
      ODOO_USERNAME: "none",
      ODOO_PASSWORD: "none",
      SESSION_SECRET: "uid1620-fixture-session-secret-000000",
      AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111",
      AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
      AZURE_CLIENT_SECRET: "uid1620-fixture-azure-secret",
      AZURE_REDIRECT_URI: `http://127.0.0.1:${port}/auth/callback`,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.add(child);
  let output = "";
  child.stdout.on("data", (chunk) => { output += chunk; });
  child.stderr.on("data", (chunk) => { output += chunk; });
  let ready = false;
  for (let attempt = 0; attempt < 300; attempt += 1) {
    if (child.exitCode !== null) break;
    try { if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) { ready = true; break; } } catch {}
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
  assert.equal(ready, true, `${name}: server failed to boot\n${output.slice(-5000)}`);
  return { child, copyRoot, data, port, output: () => output };
}

async function stop(run) {
  const child = run?.child;
  if (!child) return;
  if (child.exitCode === null && child.signalCode === null) {
    child.kill("SIGTERM");
    await Promise.race([once(child, "exit"), new Promise((resolve) => setTimeout(resolve, 2500))]).catch(() => {});
  }
  if (child.exitCode === null && child.signalCode === null) {
    child.kill("SIGKILL");
    await Promise.race([once(child, "exit"), new Promise((resolve) => setTimeout(resolve, 2500))]).catch(() => {});
  }
  assert.equal(child.exitCode !== null || child.signalCode !== null, true, `temporary server ${child.pid} did not stop`);
  children.delete(child);
}

async function login(run, email) {
  const response = await fetch(`http://127.0.0.1:${run.port}/integrations/odoo/signin`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: PASSWORD }),
  });
  assert.equal(response.status, 200, `${email} failed to sign in`);
  return (response.headers.get("set-cookie") || "").split(";")[0];
}

async function request(run, cookie, method, requestPath, body) {
  const response = await fetch(`http://127.0.0.1:${run.port}${requestPath}`, {
    method,
    headers: { ...(cookie ? { cookie } : {}), ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json().catch(() => ({})) };
}

const replaceOnce = (source, anchor, replacement, label) => {
  assert.equal(source.split(anchor).length - 1, 1, `${label} mutation anchor must occur once`);
  return source.replace(anchor, replacement);
};
const removeClosingsCapabilityGuard = (source) => {
  const anchor = /  if \(!accountCan\(req\.account, "createEngagement"\)\) \{\r?\n    res\.status\(403\)\.json\(\{ error: "You do not have permission to run a closings scan\." \}\);\r?\n    return;\r?\n  \}\r?\n/g;
  assert.equal([...source.matchAll(anchor)].length, 1, "capability-guard mutation anchor must occur once");
  return source.replace(anchor, "");
};
const emailGuard = 'if (R14_DISABLED !== "gate" && !accountCan(req.account, "manageIntegrations")) { res.status(403).json({ error: "You do not have permission to change the firm\'s email configuration." }); return; }';
const wrongBoundPolicy = (targetKey, replacementKey, label) => ({ registration: (source) => replaceOnce(source,
  "const classByRoute = Object.create(null);",
  `routeLayers.get(${JSON.stringify(targetKey)})[0].handle = routeLayers.get(${JSON.stringify(replacementKey)})[0].handle;\n  const classByRoute = Object.create(null);`, label) });
const wrongCapabilityDeclaration = wrongBoundPolicy("PUT /integrations/odoo/email-config", "POST /integrations/odoo/roles", "manageIntegrations changed to manageRoles");
const wrongOwnershipDeclaration = wrongBoundPolicy("POST /integrations/odoo/personal-tasks", "PUT /integrations/odoo/email-config", "wrong ownership policy");
const neutralizeInlineGuard = (source) => replaceOnce(source, emailGuard,
  'if (R14_DISABLED !== "gate" && (accountCan(req.account, "manageIntegrations"), false)) { res.status(403).json({ error: "You do not have permission to change the firm\'s email configuration." }); return; }',
  "neutralized inline guard");
const neutralizeHelperGuard = (source) => replaceOnce(source,
  'if (accountCan(req.account, "runFirmWideJobs")) return false;',
  'accountCan(req.account, "runFirmWideJobs"); return false;', "neutralized helper guard");
const neutralizeOuterMatcher = (source) => replaceOnce(source,
  'capabilityMatcher("POST", /^\\/integrations\\/odoo\\/roles$/, "manageRoles", ROLE_REGISTRY_ERROR),',
  '{ method: "POST", re: /^\\/integrations\\/odoo\\/roles$/, capability: "manageRoles", check: (_account) => true, error: ROLE_REGISTRY_ERROR },',
  "neutralized outer matcher");
const deadBranchGuard = (source) => replaceOnce(source, emailGuard,
  `if (false) { ${emailGuard} }`, "dead-branch guard");
const ignoredGuardResult = (source) => replaceOnce(source, emailGuard,
  'accountCan(req.account, "manageIntegrations");', "ignored guard result");
const guardAfterWrite = (source) => replaceOnce(source, emailGuard,
  `saveEmailConfig();\n  ${emailGuard}`, "guard after write");
const forgedOrdinaryWrapper = { registration: (source) => replaceOnce(source,
  "const classByRoute = Object.create(null);",
  'routeLayers.get("PUT /integrations/odoo/email-config")[0].handle = Object.assign(async function permissiveAuthority(_req, _res, next) { next(); }, { authorityClass: "capability", capabilities: ["manageIntegrations"] });\n  const classByRoute = Object.create(null);',
  "forged ordinary wrapper") };
const unbuiltReplacement = (body) => (source) => replaceOnce(source,
  'app.post("/nexora-ai/chat", nexoraUnbuiltHandler);', body, "unbuilt route mutation");
const unbuiltQualifiedWrite = unbuiltReplacement('app.post("/nexora-ai/chat", (req, res) => { fs.writeFileSync(path.join(DATA_DIR, "uid1620-unbuilt-write.json"), "{}\\n"); nexoraUnbuiltHandler(req, res); });');
const unbuiltUnknownCall = unbuiltReplacement('app.post("/nexora-ai/chat", (req, res) => { uid1620UnknownCall(); nexoraUnbuiltHandler(req, res); });');
const unbuiltExtraHandler = unbuiltReplacement('app.post("/nexora-ai/chat", nexoraUnbuiltHandler, (_req, _res) => uid1620UnknownCall());');
const failedMeasurement = { registration: (source) => replaceOnce(source,
  "const available = Object.values(completeness).every((rows) => rows.length === 0)",
  "const available = false && Object.values(completeness).every((rows) => rows.length === 0)", "failed measurement") };
const measurementException = { registration: (source) => replaceOnce(source,
  "export function installAndMeasureRouteAuthority({ registry, routeLayers, duplicateRoutes = [] }) {",
  'export function installAndMeasureRouteAuthority({ registry, routeLayers, duplicateRoutes = [] }) {\n  throw new Error("forced measurement failure");',
  "measurement exception") };
const incompleteMeasurement = { registration: (source) => replaceOnce(source,
  "measuredKeys.add(key);",
  'if (key !== "PUT /integrations/odoo/email-config") measuredKeys.add(key);',
  "skipped email-config measurement") };
const missingMeasurement = { registration: (source) => replaceOnce(source,
  "const measuredKeys = new Set();",
  'const measuredKeys = new Set(["POST /ghost-measurement"]);',
  "measurement without route") };
const missingDeclaration = (source) => replaceOnce(source,
  '  ["PUT /integrations/odoo/email-config", capabilityAuthority("manageIntegrations")],\n', "", "missing declaration");
const staleDeclaration = (source) => replaceOnce(source,
  '  ["POST /integrations/odoo/closings/scan", capabilityAuthority("createEngagement")],',
  '  ["POST /integrations/odoo/closings/scan", capabilityAuthority("createEngagement")],\n  ["POST /integrations/odoo/stale-authority-probe", publicAuthority()],',
  "stale declaration");
const duplicateDeclaration = (source) => replaceOnce(source,
  '  ["PUT /integrations/odoo/email-config", capabilityAuthority("manageIntegrations")],\n',
  '  ["PUT /integrations/odoo/email-config", capabilityAuthority("manageIntegrations")],\n  ["PUT /integrations/odoo/email-config", capabilityAuthority("manageIntegrations")],\n',
  "duplicate declaration");
const crossRegistryPolicy = (source) => replaceOnce(source,
  '  ["PUT /integrations/odoo/email-config", capabilityAuthority("manageIntegrations")],',
  '  ["PUT /integrations/odoo/email-config", createRouteAuthorityRegistry({ rolesProvider: () => roles }).policy.capability("manageIntegrations")],',
  "cross-registry policy");
const duplicateRouteRegistration = (source) => replaceOnce(source,
  "const routeAuthorityState = auditRouteAuthority();",
  'app.put("/integrations/odoo/email-config", (_req, res) => res.json({ mustNotRun: true }));\n\nconst routeAuthorityState = auditRouteAuthority();',
  "duplicate router registration");

const odooTrap = http.createServer((req, res) => {
  odooCalls += 1;
  req.resume();
  res.writeHead(500, { "content-type": "application/json" });
  res.end('{"error":"local UID 1620 Odoo trap"}');
});

let current;
try {
  await new Promise((resolve, reject) => { odooTrap.once("error", reject); odooTrap.listen(0, "127.0.0.1", resolve); });

  let ownershipCalls = 0; let effectCalls = 0; let capabilityResolutionCalls = 0;
  const structural = createRouteAuthorityRegistry({ rolesProvider: () => {
    capabilityResolutionCalls += 1;
    return [{ key: "operator", actions: ["manageIntegrations"] }];
  } });
  const fixed = structural.fixedUnbuiltHandler("POST /fixed", { status: 501, body: { error: "Unbuilt." } });
  const structuralSpec = structural.define([
    ["PUT /cap", structural.policy.capability("manageIntegrations")],
    ["PUT /other-cap", structural.policy.capability("manageRoles")],
    ["PATCH /owned", structural.policy.ownership(async (req) => { ownershipCalls += 1; return req.account?.id === 7; })],
    ["POST /public", structural.policy.public()],
    ["POST /fixed", structural.policy.unbuilt()],
  ]);
  const effect = async (_req, _res, next) => { effectCalls += 1; next(); };
  const structuralLayers = new Map([
    ["PUT /cap", [{ handle: effect }]],
    ["PUT /other-cap", [{ handle: effect }]],
    ["PATCH /owned", [{ handle: effect }]],
    ["POST /public", [{ handle: effect }]],
    ["POST /fixed", [{ handle: fixed }]],
  ]);
  structural.install(structuralLayers);
  check("installing trusted wrappers executes no capability, ownership, or effect code",
    { capabilityResolutionCalls: 0, ownershipCalls: 0, effectCalls: 0 },
    { capabilityResolutionCalls, ownershipCalls, effectCalls });
  check("the exposed specification is immutable and carries the exact capability", { frozen: true, capability: "manageIntegrations" }, {
    frozen: Object.isFrozen(structuralSpec) && Object.isFrozen(structuralSpec["PUT /cap"]),
    capability: structuralSpec["PUT /cap"].capabilities[0],
  });
  check("an ordinary permissive function with copied-looking metadata is not authentic", false,
    structural.inspect("PUT /cap", [{ handle: Object.assign((_req, _res, next) => next(), structuralSpec["PUT /cap"]) }]).authentic);
  check("a wrapper constructed from the wrong exact capability policy disagrees", false,
    structural.inspect("PUT /cap", structuralLayers.get("PUT /other-cap")).authentic);
  check("an extra handler behind fixed unbuilt response invalidates the exception", false,
    structural.inspect("POST /fixed", [...structuralLayers.get("POST /fixed"), { handle: effect }]).authentic);
  const invoke = async (key, accountValue) => {
    let status = null; let nextCalls = 0;
    const res = { headersSent: false, status(code) { status = code; return this; }, json() { this.headersSent = true; return this; } };
    await structuralLayers.get(key)[0].handle({ account: accountValue }, res, () => { nextCalls += 1; });
    return { status, nextCalls };
  };
  check("trusted capability wrapper denies before invoking the effect", { status: 403, nextCalls: 0, effectCalls: 0 }, {
    ...(await invoke("PUT /cap", { id: 8, roleKey: "nobody" })), effectCalls,
  });
  check("trusted capability wrapper invokes the effect for the exact capability", { status: null, nextCalls: 1, effectCalls: 1 }, {
    ...(await invoke("PUT /cap", { id: 7, roleKey: "operator" })), effectCalls,
  });
  check("ownership wrapper resolves and denies before invoking the effect", { status: 403, nextCalls: 0, effectCalls: 1 }, {
    ...(await invoke("PATCH /owned", { id: 8, roleKey: "operator" })), effectCalls,
  });
  check("ownership wrapper invokes the effect only after a positive decision", { status: null, nextCalls: 1, effectCalls: 2 }, {
    ...(await invoke("PATCH /owned", { id: 7, roleKey: "operator" })), effectCalls,
  });

  const registryA = createRouteAuthorityRegistry({ rolesProvider: () => [] });
  const registryB = createRouteAuthorityRegistry({ rolesProvider: () => [] });
  const foreignSpec = registryA.define([["POST /foreign", registryB.policy.public()]]);
  const foreignLayers = new Map([["POST /foreign", [{ handle: effect }]]]);
  const foreignInstallation = registryA.install(foreignLayers);
  check("a policy minted by registry B is rejected by registry A", {
    exposed: false, invalidReason: "foreign-or-forged-policy", installed: 0,
  }, {
    exposed: Object.hasOwn(foreignSpec, "POST /foreign"),
    invalidReason: foreignInstallation.invalidDeclarations[0]?.reason,
    installed: foreignInstallation.installedKeys.length,
  });

  const duplicateRegistry = createRouteAuthorityRegistry({ rolesProvider: () => [] });
  const duplicatePolicy = duplicateRegistry.policy.public();
  duplicateRegistry.define([
    ["POST /duplicate", duplicatePolicy],
    ["POST /duplicate", duplicatePolicy],
  ]);
  const duplicateInstallation = duplicateRegistry.install(new Map([["POST /duplicate", [{ handle: effect }]]]));
  check("ordered declarations preserve duplicates and refuse partial boundary installation", {
    duplicates: 1, installed: 0,
  }, {
    duplicates: duplicateInstallation.duplicateDeclarations.length,
    installed: duplicateInstallation.installedKeys.length,
  });

  current = await boot("current", null);
  check("unmodified enforcement census is complete and class-clean", true,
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
    /85 mutating route\(s\).*declared 85 .*undeclared 0; stale 0; duplicates 0; class disagreements 0; measurement=ready/.test(current.output()));
  const admin = await login(current, "admin@uid1620.test");
  const alice = await login(current, "alice@uid1620.test");
  const bob = await login(current, "bob@uid1620.test");
  const nobody = await login(current, "nobody@uid1620.test");
  check("public classification remains bound to the real unauthenticated sign-in flow", true,
    Boolean(admin && alice && bob && nobody));

  const beforeUnbuilt = directorySnapshot(current.data);
  const unbuilt = await request(current, nobody, "POST", "/nexora-ai/chat", { message: "UID 1620 narrow unbuilt control" });
  check("explicit unbuilt route remains a fixed no-write local response", { status: 200, classCode: null, storesUnchanged: true }, {
    status: unbuilt.status,
    classCode: unbuilt.body.code || null,
    storesUnchanged: JSON.stringify(beforeUnbuilt) === JSON.stringify(directorySnapshot(current.data)),
  });

  const helperDenied = await request(current, nobody, "POST", "/integrations/odoo/notifications/scan-overdue", {});
  check("helper-based capability route reaches its real helper denial", { status: 403, classCode: null, helperError: true }, {
    status: helperDenied.status,
    classCode: helperDenied.body.code || null,
    helperError: /scheduled scans and automations/i.test(helperDenied.body.error || ""),
  });
  const zeroCapability = await request(current, nobody, "POST", "/integrations/odoo/named-templates", { name: "forbidden" });
  check("zero-capability request remains refused by route-local authority", { status: 403, classCode: null }, {
    status: zeroCapability.status, classCode: zeroCapability.body.code || null,
  });
  const variantBefore = directorySnapshot(current.data);
  const caseDenied = await request(current, nobody, "PUT", "/Integrations/ODOO/email-config", { host: "forbidden.invalid" });
  check("case variant retains capability enforcement", { status: 403, storesUnchanged: true }, {
    status: caseDenied.status,
    storesUnchanged: JSON.stringify(variantBefore) === JSON.stringify(directorySnapshot(current.data)),
  });
  const trailingBefore = directorySnapshot(current.data);
  const trailingDenied = await request(current, nobody, "PUT", "/integrations/odoo/email-config/", { host: "forbidden.invalid" });
  check("trailing-slash variant retains capability enforcement", { status: 403, storesUnchanged: true }, {
    status: trailingDenied.status,
    storesUnchanged: JSON.stringify(trailingBefore) === JSON.stringify(directorySnapshot(current.data)),
  });
  // REFUSED BEFORE ANY HANDLER, by exactly one of two layers — and no other. These two variants land on NO
  // route (a method the path does not register; a path that does not exist). They used to be graded as 404,
  // because the router was the first thing to say no. Since t1/default-deny-writes, a scoped account's write
  // that lands on no declared route is refused earlier by the staff write backstop, with 403
  // SCOPE_FORBIDDEN_WRITE. Pinning 404 graded WHICH LAYER SPOKE FIRST, not whether a handler was reached.
  //
  // Exactly two answers are accepted, because both mean "never routed to any handler": 404 from the router,
  // or 403 carrying SCOPE_FORBIDDEN_WRITE from the backstop. A 403 with any OTHER code is NOT accepted — a
  // capability or ownership refusal is issued by a route's authority boundary, which only exists once a
  // request has been ROUTED, so it would mean one of these variants reached a declared route after all.
  const refusedBeforeAnyHandler = (r) => r.status === 404 || (r.status === 403 && r.body?.code === "SCOPE_FORBIDDEN_WRITE");
  const wrongMethodBefore = directorySnapshot(current.data);
  const wrongMethod = await request(current, nobody, "DELETE", "/integrations/odoo/email-config", undefined);
  check("wrong-method variant cannot reach a mutating handler", { refusedBeforeAnyHandler: true, storesUnchanged: true }, {
    refusedBeforeAnyHandler: refusedBeforeAnyHandler(wrongMethod),
    storesUnchanged: JSON.stringify(wrongMethodBefore) === JSON.stringify(directorySnapshot(current.data)),
  });
  const alternateBefore = directorySnapshot(current.data);
  const alternate = await request(current, nobody, "PUT", "/integrations/odoo/email_config", { host: "forbidden.invalid" });
  check("alternate-path variant cannot reach a declared mutation", { refusedBeforeAnyHandler: true, storesUnchanged: true }, {
    refusedBeforeAnyHandler: refusedBeforeAnyHandler(alternate),
    storesUnchanged: JSON.stringify(alternateBefore) === JSON.stringify(directorySnapshot(current.data)),
  });

  const template = await request(current, admin, "POST", "/integrations/odoo/named-templates", { name: "UID 1620 authorized control" });
  check("authorized capability request reaches the real handler", { status: 200, classCode: null, persisted: true }, {
    status: template.status,
    classCode: template.body.code || null,
    persisted: JSON.parse(fs.readFileSync(path.join(current.data, "named-templates.json"), "utf8")).some((row) => row.name === "UID 1620 authorized control"),
  });

  const createdTask = await request(current, alice, "POST", "/integrations/odoo/personal-tasks", { title: "UID 1620 ownership control" });
  check("authorized ownership request reaches the real handler", { status: 201, classCode: null }, {
    status: createdTask.status, classCode: createdTask.body.code || null,
  });
  const taskId = createdTask.body.task.id;
  const foreign = await request(current, bob, "PATCH", `/integrations/odoo/personal-tasks/${taskId}`, { title: "forbidden" });
  check("foreign owner remains refused by the real ownership check", { status: 404, classCode: null }, {
    status: foreign.status, classCode: foreign.body.code || null,
  });
  const ownerDelete = await request(current, alice, "DELETE", `/integrations/odoo/personal-tasks/${taskId}`);
  check("owner positive control can clean up its task", 200, ownerDelete.status);
  const templateDelete = await request(current, admin, "DELETE", `/integrations/odoo/named-templates/${template.body.template.id}`);
  check("capability positive control can clean up its template", 200, templateDelete.status);
  check("unmodified controls made zero Odoo calls", 0, odooCalls);
  await stop(current);

  for (const mutant of [
    { name: "removed-capability-guard", mutate: removeClosingsCapabilityGuard, method: "POST", url: "/integrations/odoo/closings/scan", body: {}, actor: "nobody@uid1620.test" },
    { name: "neutralized-inline-guard", mutate: neutralizeInlineGuard, method: "PUT", url: "/integrations/odoo/email-config", body: { host: "must-not-write.invalid" }, actor: "denied@uid1620.test" },
    { name: "neutralized-helper-guard", mutate: neutralizeHelperGuard, method: "PUT", url: "/integrations/odoo/automations/overdue_alert", body: { enabled: true }, actor: "denied@uid1620.test" },
    { name: "neutralized-outer-matcher", mutate: neutralizeOuterMatcher, method: "POST", url: "/integrations/odoo/roles", body: { label: "Must Not Persist", actions: [], allowedPages: [] }, actor: "denied@uid1620.test" },
    { name: "dead-branch-guard", mutate: deadBranchGuard, method: "PUT", url: "/integrations/odoo/email-config", body: { host: "must-not-write.invalid" }, actor: "denied@uid1620.test" },
    { name: "ignored-guard-result", mutate: ignoredGuardResult, method: "PUT", url: "/integrations/odoo/email-config", body: { host: "must-not-write.invalid" }, actor: "denied@uid1620.test" },
    { name: "guard-after-write", mutate: guardAfterWrite, method: "PUT", url: "/integrations/odoo/email-config", body: { host: "must-not-write.invalid" }, actor: "denied@uid1620.test" },
    { name: "forged-ordinary-wrapper", mutate: forgedOrdinaryWrapper, method: "PUT", url: "/integrations/odoo/email-config", body: { host: "must-not-write.invalid" }, actor: null, expectMismatch: true },
    { name: "unbuilt-qualified-fs-write", mutate: unbuiltQualifiedWrite, method: "POST", url: "/nexora-ai/chat", body: { message: "must not execute" }, actor: null, expectMismatch: true },
    { name: "unbuilt-unknown-call", mutate: unbuiltUnknownCall, method: "POST", url: "/nexora-ai/chat", body: { message: "must not execute" }, actor: null, expectMismatch: true },
    { name: "unbuilt-extra-handler", mutate: unbuiltExtraHandler, method: "POST", url: "/nexora-ai/chat", body: { message: "must not execute" }, actor: null, expectMismatch: true },
    { name: "wrong-capability-policy", mutate: wrongCapabilityDeclaration, method: "PUT", url: "/integrations/odoo/email-config", body: { host: "must-not-write.invalid" }, actor: null, expectMismatch: true },
    { name: "wrong-ownership-policy", mutate: wrongOwnershipDeclaration, method: "POST", url: "/integrations/odoo/personal-tasks", body: { title: "must not persist" }, actor: null, expectMismatch: true },
    { name: "failed-measurement", mutate: failedMeasurement, method: "POST", url: "/integrations/odoo/signin", body: { email: "admin@uid1620.test", password: PASSWORD }, actor: null, expectMismatch: true },
    { name: "measurement-exception", mutate: measurementException, method: "POST", url: "/integrations/odoo/signin", body: { email: "admin@uid1620.test", password: PASSWORD }, actor: null, expectMismatch: true },
    { name: "incomplete-measurement", mutate: incompleteMeasurement, method: "PUT", url: "/integrations/odoo/email-config", body: { host: "must-not-write.invalid" }, actor: null, expectMismatch: true },
    { name: "missing-measurement", mutate: missingMeasurement, method: "POST", url: "/integrations/odoo/signin", body: { email: "admin@uid1620.test", password: PASSWORD }, actor: null, expectMismatch: true },
    { name: "missing-declaration", mutate: missingDeclaration, method: "PUT", url: "/integrations/odoo/email-config", body: { host: "must-not-write.invalid" }, actor: null, expectMismatch: true },
    { name: "stale-declaration", mutate: staleDeclaration, method: "POST", url: "/integrations/odoo/signin", body: { email: "admin@uid1620.test", password: PASSWORD }, actor: null, expectMismatch: true },
    { name: "duplicate-declaration", mutate: duplicateDeclaration, method: "PUT", url: "/integrations/odoo/email-config", body: { host: "must-not-write.invalid" }, actor: null, expectMismatch: true },
    { name: "cross-registry-policy", mutate: crossRegistryPolicy, method: "PUT", url: "/integrations/odoo/email-config", body: { host: "must-not-write.invalid" }, actor: null, expectMismatch: true },
    { name: "duplicate-router-registration", mutate: duplicateRouteRegistration, method: "PUT", url: "/integrations/odoo/email-config", body: { host: "must-not-write.invalid" }, actor: null, expectMismatch: true },
  ]) {
    const run = await boot(mutant.name, mutant.mutate);
    const cookie = mutant.actor ? await login(run, mutant.actor) : null;
    const before = directorySnapshot(run.data);
    const callsBefore = odooCalls;
    const result = await request(run, cookie, mutant.method, mutant.url, mutant.body);
    check(`${mutant.name}: boot classification matches the structural expectation`, mutant.expectMismatch === true,
      /measurement=failed/.test(run.output()));
    check(`${mutant.name}: the trusted wrapper refuses before effects`, { status: 403, code: mutant.expectMismatch ? "ROUTE_AUTHORITY_CLASS_MISMATCH" : null }, {
      status: result.status, code: result.body.code || null,
    });
    check(`${mutant.name}: refusal occurs before every business-store write`, before, directorySnapshot(run.data));
    check(`${mutant.name}: refusal occurs before every Odoo call`, callsBefore, odooCalls);
    await stop(run);
  }
} finally {
  if (current) await stop(current);
  for (const child of [...children]) await stop({ child });
  if (odooTrap.listening) await new Promise((resolve) => odooTrap.close(resolve));
  fs.rmSync(root, { recursive: true, force: true });
}

check("no temporary server process remains", 0, children.size);
check("temporary mutant root removed in finally", false, fs.existsSync(root));
check("real server/index.js remained byte-identical", sourceHash,
  crypto.createHash("sha256").update(fs.readFileSync(SERVER)).digest("hex"));
check("trusted policy module remained byte-identical", policyHash,
  crypto.createHash("sha256").update(fs.readFileSync(POLICY_MODULE)).digest("hex"));
check("trusted registration adapter remained byte-identical", registrationHash,
  crypto.createHash("sha256").update(fs.readFileSync(REGISTRATION_MODULE)).digest("hex"));
const finalStatus = spawnSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: APP, encoding: "utf8" }).stdout;
check("worktree status is unchanged by the mutation suite", initialStatus, finalStatus);

console.log(`UID 1620 runtime authority-class matrix: ${pass}/${pass + fail} checks pass`);
process.exit(fail ? 1 : 0);
