// Ticket 1788 — a server that FAILS to start (its port is taken) must not report success, must not arm the
// scheduler, must make no Odoo call, and must exit non-zero so a supervisor (systemd Restart=on-failure) sees it.
//
// THE BUG (main 5cff74e): Express 5's app.listen(port, cb) also registers cb as a one-shot 'error' listener
// (node_modules/express/lib/application.js, `server.once('error', done)`). The server's callback ignored its
// argument, so on EADDRINUSE it set serverListening = true, printed "running on http", printed the write-gate
// verdict line; the 'error' handler only logged; and the two scheduler timers were armed at module scope, so the
// failed process lived on and ran the Odoo jobs (the 5 s startup trigger first).
//
// LEG A — failed start. This process holds API_PORT with a wildcard listener (the same form app.listen(port)
// uses; measured on Windows: a second wildcard bind gets EADDRINUSE). A real server/index.js is spawned on the
// SAME port with a recording loopback Odoo mock on MOCK_PORT and a due recurring engagement, so a process that
// wrongly keeps its scheduler WILL call the mock ~5 s after boot. Rows: exits within the bound, exit code 1,
// "failed to start" logged, no success line, no verdict line, no scheduler line, zero mock calls, holder intact.
// LEG B — control. The holder is released and the same fixture is started on the now-free port: it must print
// the success line, the verdict line and the scheduler line, and call the mock (the startup trigger). That is
// what makes Leg A's zero non-vacuous. Identity: a sign-in over [::1] with a per-process nonce account proves the
// server answering is the one this run spawned (a foreign instance has no such account).
//
// Ports: ONLY T1788_API_PORT (default 6092) and T1788_MOCK_PORT (default 6093). Exit 0 all rows pass, 1 a row
// failed, 2 could not look (a port was taken, the precondition did not happen, identity failed).
// Every Odoo address here is loopback (docs/lib/odoo-loopback.mjs). No .env is read: DOTENV_CONFIG_PATH names a
// file that does not exist and inherited ODOO_/AZURE_/SMTP_/ADMIN_ values are stripped before fixtures are set.
//
// Run: node docs/t1-1788-failed-start-matrix.mjs
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const API_PORT = Number(process.env.T1788_API_PORT || 6092);
const MOCK_PORT = Number(process.env.T1788_MOCK_PORT || 6093);
const EXIT_BOUND_MS = 20000;           // module evaluation + the 5 s startup trigger fit well inside this
const NONCE = crypto.randomBytes(6).toString("hex");
const EMAIL = `admin-${NONCE}@t1788.fixture`;
const PASSWORD = `t1788-fixture-${NONCE}-not-a-credential`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

class CouldNotLook extends Error {}
const rows = [];
const check = (id, label, want, got, note = "") => {
  const ok = JSON.stringify(want) === JSON.stringify(got);
  rows.push({ id, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  [${id}] ${label}: want=${JSON.stringify(want)} got=${JSON.stringify(got)}${note ? `  (${note})` : ""}`);
};

// ── fixture: one admin (nonce email), one recurring template, one ACTIVE engagement due last month ─────────
const root = fs.mkdtempSync(path.join(os.tmpdir(), "t1788-failed-start-"));
const DATA_DIR = path.join(root, "data"); const SESSION_DIR = path.join(root, "sessions");
fs.mkdirSync(DATA_DIR, { recursive: true }); fs.mkdirSync(SESSION_DIR, { recursive: true });
const salt = crypto.randomBytes(16).toString("hex");
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([{
  id: 1, name: "T1788 Admin", email: EMAIL, role: "Administrator", roleKey: "admin", status: "active",
  passwordHash: `${salt}:${crypto.scryptSync(PASSWORD, salt, 64).toString("hex")}`, allowedPages: null, clientId: null,
}], null, 2));
fs.writeFileSync(path.join(DATA_DIR, "service-templates.json"), JSON.stringify([{
  name: "T1788 Monthly", archived: false, recurring: true,
  stages: { Collection: [{ name: "Collect", requires: "document" }] }, stagePhases: { collection: "collection" },
}], null, 2));
const lastMonth = (() => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)).toISOString().slice(0, 7); })();
fs.writeFileSync(path.join(DATA_DIR, "engagements.json"), JSON.stringify([{
  id: 4, clientName: "T1788 Client", clientId: 400, service: "T1788 Monthly", managerId: 77, type: "retainer",
  cadence: "monthly", termStart: lastMonth, durationMonths: 3, durationConfirmed: true, ongoing: false,
  closingOffsetDays: 7, projectId: 900, generatedPeriods: [], status: "active",
}], null, 2));
fs.writeFileSync(path.join(DATA_DIR, "engagement-project-recovery.json"), "[]\n");
fs.writeFileSync(path.join(DATA_DIR, "engagement-project-recovery-state.json"), JSON.stringify({ version: 1, initialized: true }, null, 2));

// ── a recording loopback Odoo: answers everything with empty, well-formed results and counts every call ────
const calls = [];
const mock = http.createServer((req, res) => {
  let raw = ""; req.on("data", (c) => { raw += c; });
  req.on("end", () => {
    let params = {}; try { params = JSON.parse(raw || "{}").params || {}; } catch {}
    const { service, method, args = [] } = params; const op = method === "execute_kw" ? args[4] : null;
    calls.push({ at: Date.now(), service, method, model: method === "execute_kw" ? args[3] : null, op });
    let result = [];
    if (service === "common" && (method === "authenticate" || method === "login")) result = 2;
    else if (service === "common" && method === "version") result = { server_version: "19.0" };
    else if (op === "fields_get") result = {};
    else if (op === "search_count") result = 0;
    else if (op === "create") result = 1000 + calls.length;
    else if (op === "write" || op === "unlink") result = true;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result }));
  });
});

let holder = null; let child = null;
const listen = (server, port, host) => new Promise((resolve, reject) => {
  server.once("error", reject); host ? server.listen(port, host, resolve) : server.listen(port, resolve);
});
const portIsFree = async (port) => { const s = net.createServer(); try { await listen(s, port); await new Promise((r) => s.close(r)); return true; } catch { return false; } };
const childEnv = () => {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/^SMTP_|^ADMIN_|^R1\d_|^AZURE_|^ODOO_|^AUTO_MONTHLY_|^CRM_|^API_PORT$|^PORT$|^DATA_DIR$|^SESSION_DIR$/.test(key)) delete env[key];
  return Object.assign(env, {
    DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "test",
    ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}`), ODOO_DB: "kozmandb", ODOO_USERNAME: "fixture", ODOO_PASSWORD: "fixture",
    AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "true",
    SESSION_SECRET: `t1788-session-${NONCE}-not-real`, DOTENV_CONFIG_PATH: path.join(root, "no-such.env"),
    AZURE_CLIENT_ID: "00000000-0000-0000-0000-000000000000", AZURE_TENANT_ID: "common",
    AZURE_CLIENT_SECRET: "t1788-fixture-client-secret-not-real", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback`,
  });
};
const spawnServer = () => {
  const p = spawn(process.execPath, [path.join(APP, "server", "index.js")], { cwd: APP, env: childEnv(), stdio: ["ignore", "pipe", "pipe"] });
  const state = { log: "", exited: false, code: undefined, signal: undefined, spawnedAt: Date.now(), exitedAt: null };
  p.stdout.on("data", (d) => { state.log += d; }); p.stderr.on("data", (d) => { state.log += d; });
  p.once("exit", (code, signal) => { state.exited = true; state.code = code; state.signal = signal; state.exitedAt = Date.now(); });
  child = p; return { p, state };
};
const stopChild = async () => {
  if (!child) return;
  const p = child; child = null;
  if (p.exitCode === null && p.signalCode === null) { p.kill(); await Promise.race([new Promise((r) => p.once("exit", r)), wait(5000)]); }
};
const cleanup = async () => {
  await stopChild();
  if (holder) await new Promise((r) => holder.close(r)).catch(() => {});
  mock.closeAllConnections?.(); await new Promise((r) => mock.close(r)).catch(() => {});
  try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
};

let exitCode = 0;
try {
  if (!isFinite(API_PORT) || !isFinite(MOCK_PORT) || API_PORT === MOCK_PORT) throw new CouldNotLook("ports must be two distinct numbers");
  if (new URL(loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}`)).hostname !== "127.0.0.1") throw new CouldNotLook("mock is not loopback");
  try { await listen(mock, MOCK_PORT, "127.0.0.1"); } catch (e) { throw new CouldNotLook(`mock port ${MOCK_PORT} is taken (${e.code}) — another lane is on it`); }

  // ══ LEG A — the port is held; the server must fail cleanly ═════════════════════════════════════════════
  holder = http.createServer((req, res) => { res.end(`holder-${NONCE}`); });
  try { await listen(holder, API_PORT); } catch (e) { holder = null; throw new CouldNotLook(`API port ${API_PORT} is already taken (${e.code}) — cannot stage the conflict with our own holder`); }
  console.log(`  holder: this run (pid ${process.pid}) holds :${API_PORT} (${JSON.stringify(holder.address())}); mock :${MOCK_PORT}; data ${path.basename(root)}`);
  const callsBeforeA = calls.length;
  const a = spawnServer();
  const deadline = a.state.spawnedAt + EXIT_BOUND_MS;
  while (!a.state.exited && Date.now() < deadline) await wait(50);
  const exitedInBound = a.state.exited;
  const aCode = a.state.exited ? a.state.code : null;
  const aPid = a.p.pid;
  await stopChild();
  const aCalls = calls.slice(callsBeforeA);
  const aLog = a.state.log;
  if (!/EADDRINUSE/.test(aLog)) {
    throw new CouldNotLook(`the spawned server never reported EADDRINUSE — the conflict this leg is about did not happen\n${aLog.slice(-1500)}`);
  }
  console.log(`  leg A: child pid ${aPid} ${exitedInBound ? `exited code ${aCode} after ${a.state.exitedAt - a.state.spawnedAt} ms` : `still alive at ${EXIT_BOUND_MS} ms (killed)`}; mock calls ${aCalls.length}`);
  check("A1", "failed start: the process exits within the bound", true, exitedInBound, `bound ${EXIT_BOUND_MS} ms`);
  check("A2", "failed start: exit code is 1 (a supervisor sees a failure)", 1, aCode);
  check("A3", "failed start: logs 'failed to start' with the EADDRINUSE reason", true, /failed to start:[^\n]*EADDRINUSE/.test(aLog));
  check("A4", "failed start: never prints the success line", false, /running on http/i.test(aLog));
  check("A5", "failed start: never prints the write-gate verdict line", false, /\[odoo-write-gate\]/.test(aLog));
  check("A6", "failed start: never arms the daily scheduler", false, /\[scheduler\] Daily overdue scan scheduled/.test(aLog));
  check("A7", "failed start: makes zero calls to Odoo", 0, aCalls.length, aCalls.length ? `ops ${[...new Set(aCalls.map((c) => c.model ? `${c.model}.${c.op}` : `${c.service}.${c.method}`))].join(", ")}` : "");
  let holderSays = "";
  try { holderSays = await (await fetch(`http://127.0.0.1:${API_PORT}/`)).text(); } catch (e) { holderSays = `unreachable ${e.message}`; }
  check("A8", "failed start: the holder still owns and answers the port", `holder-${NONCE}`, holderSays);
  if (process.env.T1788_SHOW_LOG) console.log(aLog);

  // ══ LEG B — control: the same fixture on the freed port starts, says so, and runs its scheduler ════════
  await new Promise((r) => holder.close(r)); holder = null;
  if (!(await portIsFree(API_PORT))) throw new CouldNotLook(`:${API_PORT} is not free after releasing our holder — another lane is on it`);
  const callsBeforeB = calls.length;
  const b = spawnServer();
  const bootDeadline = Date.now() + 30000;
  while (!b.state.exited && Date.now() < bootDeadline && !(/running on http/i.test(b.state.log) && /\[odoo-write-gate\][^\n]*\n/.test(b.state.log))) await wait(50);
  if (!/running on http/i.test(b.state.log)) throw new CouldNotLook(`control server did not boot\n${b.state.log.slice(-1500)}`);
  if (/EADDRINUSE/.test(b.state.log)) throw new CouldNotLook("control server lost the bind (EADDRINUSE) — the server answering is not ours");
  const signin = await fetch(`http://[::1]:${API_PORT}/integrations/odoo/signin`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) }).catch((e) => ({ status: `unreachable ${e.message}` }));
  if (signin.status !== 200) throw new CouldNotLook(`the server on [::1]:${API_PORT} does not hold this run's nonce account (sign-in ${signin.status}) — not ours`);
  console.log(`  IDENTITY  [::1]:${API_PORT} answers with this run's nonce account (child pid ${b.p.pid}, data ${path.basename(root)})`);
  const callDeadline = Date.now() + 15000;
  while (calls.length === callsBeforeB && Date.now() < callDeadline && !b.state.exited) await wait(100);
  const bCalls = calls.slice(callsBeforeB).length;
  const bAlive = !b.state.exited;
  await stopChild();
  const bLog = b.state.log;
  check("B1", "control: a real start prints the success line", true, /running on http/i.test(bLog));
  check("B2", "control: a real start prints the write-gate verdict line", true, /\[odoo-write-gate\]/.test(bLog));
  check("B3", "control: a real start arms the daily scheduler", true, /\[scheduler\] Daily overdue scan scheduled/.test(bLog));
  check("B4", "control: the startup trigger reaches Odoo (so Leg A's zero is not vacuous)", true, bCalls > 0, `${bCalls} call(s)`);
  check("B5", "control: the server was still serving when stopped", true, bAlive);
  check("B6", "control: no 'failed to start' line", false, /failed to start/.test(bLog));
  check("B7", "control: the port is released after the stop", true, await portIsFree(API_PORT));
  if (process.env.T1788_SHOW_LOG) console.log(bLog);
} catch (e) {
  if (e instanceof CouldNotLook) { console.log(`COULD NOT LOOK: ${e.message}`); exitCode = 2; }
  else { console.log(`COULD NOT LOOK (harness error): ${e?.stack || e}`); exitCode = 2; }
} finally {
  await cleanup();
}
const failed = rows.filter((r) => !r.ok).length;
if (!exitCode) exitCode = failed ? 1 : 0;
console.log(`\nt1-1788 failed-start matrix: ${rows.length - failed}/${rows.length} rows passed${exitCode === 2 ? " — COULD NOT LOOK" : ""} (APP=${APP})`);
process.exit(exitCode);
