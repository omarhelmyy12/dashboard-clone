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
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SERVER = path.join(APP, "server", "index.js");
const POLICY = path.join(APP, "server", "route-authority-policy.mjs");
const RENDER = path.join(APP, "docs", "uid1620-nexora-render-probe.mjs");
const allowDirty = process.argv.includes("--allow-dirty");
const initialStatus = spawnSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: APP, encoding: "utf8" }).stdout;
if (initialStatus.trim() && !allowDirty) {
  console.error("UID 1620 Nexora matrix requires a clean worktree.");
  process.exit(2);
}
const sourceHashes = new Map([SERVER, POLICY, RENDER].map((file) => [file,
  crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex")]));
const root = fs.mkdtempSync(path.join(os.tmpdir(), "uid1620-nexora-contract-"));
const children = new Set();
const password = "UID-1620-Nexora-disposable!";
let odooOrExternalCalls = 0;
let pass = 0;
let fail = 0;
let current;

function check(label, expected, actual) {
  const ok = JSON.stringify(expected) === JSON.stringify(actual);
  if (ok) pass += 1; else fail += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}`);
  if (!ok) console.log(`  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`);
}
const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once("error", reject);
  server.listen(0, "127.0.0.1", () => { const port = server.address().port; server.close(() => resolve(port)); });
});
const passwordHash = (value) => {
  const salt = crypto.randomBytes(16).toString("hex");
  return `${salt}:${crypto.scryptSync(value, salt, 64).toString("hex")}`;
};
function snapshot(directory) {
  const rows = [];
  const walk = (currentDirectory) => {
    for (const entry of fs.readdirSync(currentDirectory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const absolute = path.join(currentDirectory, entry.name);
      if (entry.isDirectory()) walk(absolute);
      else rows.push([path.relative(directory, absolute).replaceAll("\\", "/"),
        crypto.createHash("sha256").update(fs.readFileSync(absolute)).digest("hex")]);
    }
  };
  walk(directory);
  return rows;
}
function applicationSnapshot(directory) {
  const excluded = new Set(["data-fixture", "sessions-fixture", "node_modules"]);
  const rows = [];
  const walk = (currentDirectory) => {
    for (const entry of fs.readdirSync(currentDirectory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (excluded.has(entry.name)) continue;
      const absolute = path.join(currentDirectory, entry.name);
      if (entry.isDirectory()) walk(absolute);
      else if (entry.isFile()) rows.push([path.relative(directory, absolute).replaceAll("\\", "/"),
        crypto.createHash("sha256").update(fs.readFileSync(absolute)).digest("hex")]);
    }
  };
  walk(directory);
  return rows;
}
const replaceOnce = (source, anchor, replacement, label) => {
  assert.equal(source.split(anchor).length - 1, 1, `${label}: anchor count`);
  return source.replace(anchor, replacement);
};
function makeCopy(name, mutateIndex = null) {
  const copy = path.join(root, name);
  fs.mkdirSync(copy, { recursive: true });
  fs.cpSync(path.join(APP, "server"), path.join(copy, "server"), { recursive: true });
  fs.cpSync(path.join(APP, "shared"), path.join(copy, "shared"), { recursive: true });
  fs.copyFileSync(path.join(APP, "package.json"), path.join(copy, "package.json"));
  fs.symlinkSync(path.join(APP, "node_modules"), path.join(copy, "node_modules"), process.platform === "win32" ? "junction" : "dir");
  if (mutateIndex) {
    const target = path.join(copy, "server", "index.js");
    const before = fs.readFileSync(target, "utf8").replace(/\r\n/g, "\n");
    const after = mutateIndex(before);
    assert.notEqual(after, before, `${name}: mutation changed source`);
    fs.writeFileSync(target, after);
  }
  return copy;
}
async function boot(name, mutateIndex = null) {
  const copy = makeCopy(name, mutateIndex);
  const data = path.join(copy, "data-fixture");
  const sessions = path.join(copy, "sessions-fixture");
  fs.mkdirSync(data); fs.mkdirSync(sessions);
  fs.writeFileSync(path.join(data, "accounts.json"), `${JSON.stringify([{
    id: 1, name: "Nexora Fixture", email: "nexora@uid1620.test", role: "Employee", roleKey: "employee",
    status: "active", allowedPages: null, clientId: null, portalCategories: null,
    capabilities: ["viewNexoraAi"],
    passwordHash: passwordHash(password), createdAt: "2026-09-14T00:00:00.000Z",
  }], null, 2)}\n`);
  const port = await freePort();
  const child = spawn(process.execPath, ["server/index.js"], {
    cwd: copy,
    env: {
      ...process.env, WORKSPACE_TEST_MODE: "1", ROUTE_AUTHORITY_MODE: "enforce",
      AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false", DATA_DIR: data, SESSION_DIR: sessions,
      API_PORT: String(port), PORT: String(port), NODE_ENV: "development",
      ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${networkTrap.address().port}`), ODOO_DB: "none",
      ODOO_USERNAME: "none", ODOO_PASSWORD: "none", HTTP_PROXY: `http://127.0.0.1:${networkTrap.address().port}`,
      HTTPS_PROXY: `http://127.0.0.1:${networkTrap.address().port}`, NO_PROXY: "127.0.0.1,localhost",
      SESSION_SECRET: "uid1620-nexora-session-secret-000000",
      AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111",
      AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
      AZURE_CLIENT_SECRET: "uid1620-nexora-azure-secret",
      AZURE_REDIRECT_URI: `http://127.0.0.1:${port}/unused`,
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
  return { copy, data, child, port, output: () => output };
}
async function stop(run) {
  if (!run?.child) return;
  if (run.child.exitCode === null && run.child.signalCode === null) {
    run.child.kill("SIGTERM");
    await Promise.race([once(run.child, "exit"), new Promise((resolve) => setTimeout(resolve, 2500))]).catch(() => {});
  }
  if (run.child.exitCode === null && run.child.signalCode === null) run.child.kill("SIGKILL");
  children.delete(run.child);
}
async function call(run, cookie, body, sendBody = true) {
  const response = await fetch(`http://127.0.0.1:${run.port}/nexora-ai/chat`, {
    method: "POST", headers: { ...(cookie ? { cookie } : {}), ...(sendBody ? { "content-type": "application/json" } : {}) },
    body: sendBody ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json().catch(() => ({})) };
}
async function login(run) {
  const response = await fetch(`http://127.0.0.1:${run.port}/integrations/odoo/signin`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "nexora@uid1620.test", password }),
  });
  assert.equal(response.status, 200, "fixture login failed");
  return (response.headers.get("set-cookie") || "").split(";")[0];
}
function renderResponse(message) {
  const payload = Buffer.from(JSON.stringify(message)).toString("base64url");
  const result = spawnSync(process.execPath, [RENDER, payload], { cwd: APP, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
  assert.equal(result.status, 0, `AiView render failed\n${result.stdout}\n${result.stderr}`);
  return JSON.parse(result.stdout.trim().split(/\r?\n/).at(-1));
}

const networkTrap = http.createServer((req, res) => {
  odooOrExternalCalls += 1; req.resume(); res.writeHead(500); res.end();
});
try {
  await new Promise((resolve, reject) => { networkTrap.once("error", reject); networkTrap.listen(0, "127.0.0.1", resolve); });
  current = await boot("baseline");
  check("authority census remains ready with one fixed unbuilt route", true,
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
    /85 mutating route\(s\).*capability=68 ownership=11 public=5 unbuilt=1.*duplicates 0; class disagreements 0; measurement=ready/.test(current.output()));
  const cookie = await login(current);
  const baselineStores = snapshot(current.data);
  const baselineApplication = applicationSnapshot(current.copy);
  const invalid = [
    ["missing body", undefined, false], ["missing message", {}, true], ["null message", { message: null }, true],
    ["numeric message", { message: 7 }, true], ["empty message", { message: "" }, true],
    ["spaces-only message", { message: "   " }, true], ["tabs/newlines-only message", { message: "\t\n\r" }, true],
  ];
  for (const [label, body, sendBody] of invalid) {
    const before = snapshot(current.data); const callsBefore = odooOrExternalCalls;
    const result = await call(current, cookie, body, sendBody);
    check(`${label} returns the release-compatible validation response`,
      { status: 400, body: { error: "Message is required." }, stores: before, calls: callsBefore },
      { status: result.status, body: result.body, stores: snapshot(current.data), calls: odooOrExternalCalls });
  }

  const valid = [
    ["ordinary message", "hello Nexora"],
    ["surrounding whitespace", "  audit risk  "],
    ["Unicode Arabic message", "مراجعة المخاطر"],
    ["repeated request one", "repeat this"],
    ["repeated request two", "repeat this"],
  ];
  const responses = [];
  for (const [label, message] of valid) {
    const before = snapshot(current.data); const callsBefore = odooOrExternalCalls;
    const result = await call(current, cookie, { message });
    const body = result.body;
    const shape = {
      status: result.status,
      exactKeys: Object.keys(body).sort(),
      id: typeof body.id === "string" && body.id.length > 0,
      role: body.role,
      createdAt: typeof body.createdAt === "string" && Number.isFinite(Date.parse(body.createdAt)),
      intent: typeof body.intent === "string" && body.intent.length > 0,
      answer: typeof body.answer === "string" && body.answer.trim().length > 0,
      bullets: Array.isArray(body.bullets), sources: Array.isArray(body.sources),
      text: typeof body.text === "string" && body.text.trim().length > 0,
      storesUnchanged: JSON.stringify(before) === JSON.stringify(snapshot(current.data)),
      callsUnchanged: callsBefore === odooOrExternalCalls,
    };
    check(`${label} preserves every release and AiView field`, {
      status: 200, exactKeys: ["answer", "bullets", "createdAt", "id", "intent", "role", "sources", "text"],
      id: true, role: "assistant", createdAt: true, intent: true, answer: true,
      bullets: true, sources: true, text: true, storesUnchanged: true, callsUnchanged: true,
    }, shape);
    check(`${label} renders a nonblank assistant message with no React key warning`,
      { rendered: true, nonblankAssistantText: true, warnings: [] }, renderResponse(body));
    responses.push(body);
  }
  check("repeated valid requests produce React-safe distinct IDs", responses.length,
    new Set(responses.map((message) => message.id)).size);
  check("surrounding whitespace is trimmed before release-base topic matching", "audit_risks", responses[1].intent);
  check("all invalid and valid requests leave business and audit stores byte-identical", baselineStores, snapshot(current.data));
  check("all invalid and valid requests create no filesystem artifact", baselineApplication, applicationSnapshot(current.copy));
  check("baseline Nexora requests make zero Odoo or configured external-network calls", 0, odooOrExternalCalls);
  await stop(current); current = null;

  for (const mutant of [
    ["appended-handler", (source) => replaceOnce(source,
      'app.post("/nexora-ai/chat", nexoraUnbuiltHandler);',
      'app.post("/nexora-ai/chat", nexoraUnbuiltHandler, (_req, _res, next) => next());', "append")],
    ["replacement-handler", (source) => replaceOnce(source,
      'app.post("/nexora-ai/chat", nexoraUnbuiltHandler);',
      'app.post("/nexora-ai/chat", (_req, res) => res.json({ mustNotRun: true }));', "replacement")],
  ]) {
    const run = await boot(mutant[0], mutant[1]);
    const before = snapshot(run.data); const callsBefore = odooOrExternalCalls;
    const result = await call(run, "", { message: "must not execute" });
    check(`${mutant[0]} is rejected before its downstream handler and effects`, {
      status: 403, code: "ROUTE_AUTHORITY_CLASS_MISMATCH", stores: before, calls: callsBefore,
    }, { status: result.status, code: result.body.code, stores: snapshot(run.data), calls: odooOrExternalCalls });
    await stop(run);
  }
} finally {
  if (current) await stop(current);
  for (const child of [...children]) await stop({ child });
  if (networkTrap.listening) await new Promise((resolve) => networkTrap.close(resolve));
  const resolvedRoot = path.resolve(root);
  assert.equal(path.dirname(resolvedRoot), path.resolve(os.tmpdir()), "temporary Nexora root escaped OS temp");
  fs.rmSync(resolvedRoot, { recursive: true, force: true });
}

for (const [file, hash] of sourceHashes) check(`${path.relative(APP, file)} remains byte-identical`, hash,
  crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex"));
const finalStatus = spawnSync("git", ["status", "--porcelain", "--untracked-files=all"], { cwd: APP, encoding: "utf8" }).stdout;
check("worktree status is unchanged by the Nexora matrix", initialStatus, finalStatus);
check("all Nexora temporary files and processes are removed", { root: false, children: 0 }, { root: fs.existsSync(root), children: children.size });
console.log(`UID 1620 Nexora contract matrix: ${pass}/${pass + fail} checks pass`);
process.exit(fail ? 1 : 0);
