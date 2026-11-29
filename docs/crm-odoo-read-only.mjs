// "THE CRM MAKES NO WRITES TO ODOO" — graded where it is enforced (audit of new CRM round 1a, weakest property).
//
// The claim was true of the code as written and enforced by nothing. It now has one chokepoint: crmOdoo() in
// server/index.js, which refuses any method crmOdooMethodAllowed (server/crm-core.mjs) does not list, before
// the network. Since round 4b there is a second, named one: crmOdooWrite(), the handover's writes, which refuses
// unless CRM_HANDOVER_ODOO_WRITES is on and a CRM scope is open. This file grades them four ways:
//   A  the decision: reads allowed, every write-shaped method refused;
//   B  the chokepoints: inside the CRM block, the only executeOdoo( calls are the ones inside crmOdoo and
//      crmOdooWrite, and crmOdooWrite checks the switch and the scope before its call;
//   C  a PLANTED write: a scratch copy of the tree gets one extra line in the create-client route that asks
//      Odoo to create a partner the way CRM code reaches Odoo in that tree; the real server runs against a
//      counting loopback mock, and the row passes only if no write reached the mock;
//   D  the same plant with the wrapper's check removed: row C's assertion must turn RED there, or C grades
//      nothing.
// Run it against the base too (CRM_APP=<tree>): with no wrapper, C must be red.
//
// Run: node docs/crm-odoo-read-only.mjs        Env: CRM_APP (tree under test; default this repo)
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(process.env.CRM_APP || path.join(HERE, ".."));
const rows = [];
const check = (name, want, got) => { const ok = JSON.stringify(want) === JSON.stringify(got); rows.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}: want=${JSON.stringify(want)} got=${JSON.stringify(got)}`); };
const WRITES = ["create", "write", "unlink", "copy", "name_create", "message_post", "action_archive", "action_unarchive", "toggle_active"];

// ── A: the decision ──────────────────────────────────────────────────────────────────────────────────
const core = await import(pathToFileURL(path.join(APP, "server", "crm-core.mjs")).href).catch(() => ({}));
const allowed = typeof core.crmOdooMethodAllowed === "function" ? core.crmOdooMethodAllowed : null;
check("A: search_read and read are allowed", [true, true], allowed ? [allowed("search_read"), allowed("read")] : "crmOdooMethodAllowed absent");
check("A: every write-shaped method is refused", WRITES.map(() => false), allowed ? WRITES.map((m) => allowed(m)) : "crmOdooMethodAllowed absent");
check("A: a missing, empty or non-string method is refused", [false, false, false, false], allowed ? [allowed(undefined), allowed(""), allowed(null), allowed(["read"])] : "crmOdooMethodAllowed absent");

// ── B: the chokepoint ────────────────────────────────────────────────────────────────────────────────
const serverSrc = fs.readFileSync(path.join(APP, "server", "index.js"), "utf8").replace(/\r\n/g, "\n");
const blockStart = serverSrc.indexOf("// ══ NEW CRM — ROUND 1a");
const blockEnd = serverSrc.indexOf("const ROUTE_AUTHORITY = routeAuthorityRegistry.define(");
const block = blockStart >= 0 && blockEnd > blockStart ? serverSrc.slice(blockStart, blockEnd) : "";
const wrapperStart = block.indexOf("async function crmOdoo(");
const wrapperEnd = wrapperStart >= 0 ? block.indexOf("\n}\n", wrapperStart) : -1;
// Round 4b's second chokepoint, found the same way. "async function crmOdoo(" never matches it: the name differs before "(".
const writeStart = block.indexOf("async function crmOdooWrite(");
const writeEnd = writeStart >= 0 ? block.indexOf("\n}\n", writeStart) : -1;
const within = (i, start, end) => start >= 0 && i > start && i < end;
const direct = [...block.matchAll(/executeOdoo\(/g)].map((m) => m.index)
  .filter((i) => !within(i, wrapperStart, wrapperEnd) && !within(i, writeStart, writeEnd));
check("B: the CRM block was found", true, block.length > 0);
check("B: every Odoo call in the CRM block goes through crmOdoo or crmOdooWrite (direct executeOdoo calls outside them)", 0, direct.length);
check("B: crmOdoo asks crmOdooMethodAllowed before it calls executeOdoo", true,
  wrapperStart >= 0 && /if \(!crmOdooMethodAllowed\(method\)\)[\s\S]*?throw error;[\s\S]*?return executeOdoo\(/.test(block.slice(wrapperStart, wrapperEnd)));
// Everything in crmOdooWrite before its one executeOdoo( call must refuse on the switch AND on a missing scope.
const writeBody = writeStart >= 0 && writeEnd > writeStart ? block.slice(writeStart, writeEnd) : "";
const writeBeforeCall = writeBody.slice(0, Math.max(0, writeBody.indexOf("return executeOdoo(")));
check("B: crmOdooWrite checks the switch and the CRM scope before it calls executeOdoo (its only call)",
  { found: true, switchChecked: true, scopeChecked: true, executeOdooCalls: 1 },
  { found: writeBody.length > 0 && writeBody.includes("return executeOdoo("),
    switchChecked: /if \(!CRM_HANDOVER_ODOO_WRITES\)\s*\{?\s*throw\b/.test(writeBeforeCall),
    scopeChecked: /if \(!crmOdooScope\.getStore\(\)\)\s*\{?\s*throw\b/.test(writeBeforeCall),
    executeOdooCalls: [...writeBody.matchAll(/executeOdoo\(/g)].length });

// ── C and D: a planted write, through the real server ────────────────────────────────────────────────
const ANCHOR = "  crmNotifyHandler(req, record, handler);\n  res.status(201).json({ client: crmClientPublic(record) });";
const hasWrapper = serverSrc.includes("async function crmOdoo(");
const caller = hasWrapper ? "crmOdoo" : "executeOdoo";
const PLANT = `  try { await ${caller}("res.partner", "create", [{ name: "Planted CRM write" }]); console.error("[planted] the write was accepted"); }\n`
  + `  catch (error) { console.error(\`[planted] the write was refused: \${error.code || error.message}\`); }\n`;
const GUARD = "  if (!crmOdooMethodAllowed(method)) {";

const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(p, s, 64).toString("hex")}`; };
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// IS THE SERVER OURS? (round 1a §12.1.6) A password made fresh for each run (never printed) and an Administrator
// named with this run's tag: the port must be silent before our server starts, the sign-in must succeed, and /me
// must name that Administrator. An earlier version accepted any status on the port and signed in with a fixed
// password that another process, or another run of this file, could also hold.
const RUN = crypto.randomBytes(4).toString("hex");
const ADMIN_NAME = `Harness Administrator ${RUN}`;
const ADMIN_EMAIL = `admin.${RUN}@crm-odoo-ro.example.test`;
const portSilent = (port) => new Promise((resolve) => { const c = net.connect({ host: "127.0.0.1", port }); let done = false; const end = (v) => { if (!done) { done = true; c.destroy(); resolve(v); } }; c.once("connect", () => end(false)); c.once("error", () => end(true)); c.setTimeout(1000, () => end(true)); });

function copyTree(variant) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `crm-odoo-ro-${variant}-`));
  for (const part of ["server", "shared", "package.json"]) fs.cpSync(path.join(APP, part), path.join(dir, part), { recursive: true });
  fs.symlinkSync(path.join(APP, "node_modules"), path.join(dir, "node_modules"), "junction");
  const file = path.join(dir, "server", "index.js");
  const raw = fs.readFileSync(file, "utf8"); const crlf = raw.includes("\r\n");
  let text = raw.replace(/\r\n/g, "\n");
  const count = (s) => text.split(s).length - 1;
  if (count(ANCHOR) !== 1) throw new Error(`the plant's anchor is found ${count(ANCHOR)} times in ${APP}`);
  text = text.replace(ANCHOR, `${PLANT}${ANCHOR}`);
  if (variant === "no-wrapper") {
    if (count(GUARD) !== 1) throw new Error(`the wrapper's guard is found ${count(GUARD)} times`);
    text = text.replace(GUARD, "  if (false) {");
  }
  fs.writeFileSync(file, crlf ? text.replace(/\n/g, "\r\n") : text);
  // Print the patched region (standing rule: print the edit, then prove it changed something).
  const at = text.indexOf(PLANT);
  console.log(`  [${variant}] planted at server/index.js offset ${at}:\n${text.slice(at, at + PLANT.length).split("\n").map((l) => `    | ${l}`).join("\n")}`);
  return dir;
}

async function plantedRun(variant) {
  const tree = copyTree(variant);
  const data = path.join(tree, ".data"); const sessions = path.join(tree, ".sessions");
  fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(sessions, { recursive: true });
  const PW = `Crm-OdooRO-${crypto.randomBytes(9).toString("hex")}!`;   // per run, never printed
  fs.writeFileSync(path.join(data, "accounts.json"), JSON.stringify([
    { id: 1, name: ADMIN_NAME, email: ADMIN_EMAIL, role: "Administrator", roleKey: "admin", roleTemplateKey: "administrator", status: "active", passwordHash: hash(PW), allowedPages: null, clientId: null },
    { id: 2, name: "Harness Handler", email: "handler@crm-odoo-ro.example.test", role: "Sr. Executive", roleKey: "operations", roleTemplateKey: "crm_executive", companyId: 1, status: "active", passwordHash: hash(PW), allowedPages: null, clientId: null },
  ], null, 1));
  const calls = [];
  const mock = http.createServer((req, res) => { let body = ""; req.on("data", (d) => (body += d)); req.on("end", () => {
    const p = (() => { try { return JSON.parse(body).params || {}; } catch { return {}; } })();
    const a = p.args || []; const model = a[3]; const method = a[4];
    calls.push({ service: p.service, model, method });
    let result = [];
    if (p.service === "common") result = 2;
    else if (model === "res.company") result = [{ id: 1, partner_id: [900, "Harness Firm One"] }, { id: 2, partner_id: [901, "Harness Firm Two"] }];
    else if (method === "create") result = 4242;
    res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result }));
  }); });
  await new Promise((r) => mock.listen(0, "127.0.0.1", r));
  const apiPort = await freePort();
  if (!(await portSilent(apiPort))) throw new Error(`COULD NOT LOOK: port ${apiPort} answers before our server starts`);
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(https?|all|no)_proxy$/i.test(k) || /^(PORT|CRM_|UID1723_)/.test(k)) delete env[k];
  Object.assign(env, { DOTENV_CONFIG_PATH: path.join(tree, "no-such", ".env"), NO_PROXY: "127.0.0.1", DATA_DIR: data, SESSION_DIR: sessions,
    API_PORT: String(apiPort), NODE_ENV: "development", ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${mock.address().port}`),
    ODOO_DB: "kozmandb", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
    UID1723_KOZMAN_COMPANY_ID: "1", UID1723_BENCHMARK_COMPANY_ID: "2", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
    APP_BASE_URL: "https://crm-odoo-ro.example.test", AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111",
    AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222", AZURE_CLIENT_SECRET: "harness-dummy", AZURE_REDIRECT_URI: "http://127.0.0.1/auth/callback" });
  const server = spawn(process.execPath, ["server/index.js"], { cwd: tree, env, stdio: ["ignore", "pipe", "pipe"] });
  let logs = ""; server.stdout.on("data", (d) => (logs += d)); server.stderr.on("data", (d) => (logs += d));
  const base = `http://127.0.0.1:${apiPort}`;
  try {
    let up = false;
    for (let i = 0; i < 240 && !up; i++) { try { up = Boolean((await fetch(`${base}/integrations/odoo/me`)).status); } catch { await wait(250); } }
    if (!up) throw new Error(`the server did not come up:\n${logs.slice(-1500)}`);
    const signin = await fetch(`${base}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: ADMIN_EMAIL, password: PW }) });
    const cookie = (signin.headers.get("set-cookie") || "").split(";")[0];
    const me = signin.status === 200 ? await (await fetch(`${base}/integrations/odoo/me`, { headers: { Cookie: cookie } })).json().catch(() => null) : null;
    if (signin.status !== 200 || me?.account?.name !== ADMIN_NAME || server.exitCode !== null || /EADDRINUSE/.test(logs)) {
      throw new Error(`COULD NOT LOOK: the server on :${apiPort} is not this run's (sign-in ${signin.status}, /me ${me?.account?.name ?? "-"})`);
    }
    console.log(`  IDENTITY  [${variant}] :${apiPort} holds this run's fixture and names its Administrator (pid ${server.pid})`);
    const before = calls.length;
    const r = await fetch(`${base}/integrations/crm/clients`, { method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({ name: "Harness Planted Client", clientHandlerAccountId: 2, companyId: 1 }) });
    await wait(300);
    const during = calls.slice(before).filter((c) => c.service !== "common");
    return { status: r.status, writes: during.filter((c) => !["search_read", "read", "search_count", "fields_get"].includes(c.method)).map((c) => `${c.model}.${c.method}`),
      refusedLine: /\[crm\] refused an Odoo res\.partner\.create call/.test(logs), plantedOutcome: (logs.match(/\[planted\] the write was (\w+)/) || [])[1] || "not reached" };
  } finally {
    server.kill(); await Promise.race([once(server, "exit"), wait(2000)]).catch(() => {});
    mock.close();
    try { fs.rmSync(tree, { recursive: true, force: true }); } catch {}
  }
}

try {
  const withWrapper = await plantedRun("as-built");
  console.log(`  as-built: create answered ${withWrapper.status}; writes that reached the mock: ${JSON.stringify(withWrapper.writes)}; planted write ${withWrapper.plantedOutcome}`);
  check("C: a CRM write planted in the create-client route never reaches Odoo", [], withWrapper.writes);
  check("C: ...the wrapper refused it, and said so in the log", [true, "refused"], [withWrapper.refusedLine, withWrapper.plantedOutcome]);
  check("C: ...and the route itself still worked (the refusal is contained)", 201, withWrapper.status);
  if (hasWrapper) {
    const without = await plantedRun("no-wrapper");
    console.log(`  no-wrapper: writes that reached the mock: ${JSON.stringify(without.writes)}; planted write ${without.plantedOutcome}`);
    check("D: with the wrapper's check removed, the same planted write DOES reach Odoo (so row C can turn red)", ["res.partner.create"], without.writes);
  } else {
    check("D: with the wrapper's check removed, the same planted write DOES reach Odoo (so row C can turn red)", "no wrapper in this tree", "no wrapper in this tree");
  }
} catch (error) {
  console.error("COULD NOT LOOK:", error?.stack || error);
  process.exitCode = 2;
}
const failed = rows.filter((r) => !r.ok).length;
console.log(`\ncrm-odoo-read-only: ${rows.length - failed}/${rows.length} passed  (APP=${APP})`);
if (process.exitCode !== 2) process.exitCode = failed ? 1 : 0;
