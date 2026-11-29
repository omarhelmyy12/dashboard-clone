// Ticket 1850 — the daily overdue scan (and the "Overdue task alert" automation on the same tick) must decide
// "done" the way the dashboard does: Odoo state 1_done / 1_canceled, OR a stage named like an ending.
//
// THE BUG (main 5cff74e): runOverdueScan and runAutomations asked Odoo for no `state` and filtered only on the
// stage NAME (/done|closed|complete|cancel/i). Every completion path in the app writes state 1_done and leaves
// the task in its stage, so a task completed through the app, past its deadline, in a stage like "Data
// Collection", was counted in the "⚠️ N tasks overdue" digest while the dashboard tile (state OR stage) did not.
//
// A real server/index.js boots against a loopback Odoo mock. The mock answers fields_get with the task fields
// (searchReadOdoo drops any field fields_get does not list, so an empty answer would make this vacuous), returns
// ONLY the fields each search_read asked for (so a fix that forgets to request `state` is caught), evaluates the
// domain terms it knows and refuses any other. Fixture, deadlines in UTC:
//   A state 1_done          stage "Data Collection"  past    <- the ticket: done by state, stage not "Done"
//   B state 1_canceled      stage "VAT Preparation"  past
//   C state 01_in_progress  stage "Done"             past    <- the reverse: open by state, stage named Done
//   D state 01_in_progress  stage "Data Collection"  past
//   E state 04_waiting_normal stage "Review"         past
//   F state 01_in_progress  stage "Data Collection"  future
// The dashboard predicate counts D and E overdue (2). Base counts A B D E (4).
// The Administrator (nonce account) triggers POST /integrations/odoo/notifications/scan-overdue with the
// overdue_alert recipe enabled, then reads GET /dashboard/kpis.
//
// Ports: ONLY T1850_API_PORT (default 6092) and T1850_MOCK_PORT (default 6093). Exit 0 all rows pass, 1 a row
// failed, 2 could not look. No .env is read (DOTENV_CONFIG_PATH names a missing file; inherited ODOO_/AZURE_/
// SMTP_/ADMIN_ values are stripped). ODOO_DB=kozmandb is the scheduled-job allowlist's only name: safe ONLY
// because ODOO_URL is loopback, asserted before the spawn.
//
// Run: node docs/t1-1850-overdue-state-matrix.mjs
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
const API_PORT = Number(process.env.T1850_API_PORT || 6092);
const MOCK_PORT = Number(process.env.T1850_MOCK_PORT || 6093);
const NONCE = crypto.randomBytes(6).toString("hex");
const EMAIL = `admin-${NONCE}@t1850.fixture`;
const PASSWORD = `t1850-fixture-${NONCE}-not-a-credential`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const utcDay = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const PAST = `${utcDay(-3)} 09:00:00`; const FUTURE = `${utcDay(3)} 09:00:00`;

class CouldNotLook extends Error {}
const rows = [];
const check = (id, label, want, got, note = "") => {
  const ok = JSON.stringify(want) === JSON.stringify(got);
  rows.push({ id, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  [${id}] ${label}: want=${JSON.stringify(want)} got=${JSON.stringify(got)}${note ? `  (${note})` : ""}`);
};

const project = [900, "T1850 Client - VAT"];
const TASKS = [
  { id: 1, name: "A done by state", state: "1_done", stage_id: [11, "Data Collection"], date_deadline: PAST, project_id: project, user_ids: [7] },
  { id: 2, name: "B cancelled by state", state: "1_canceled", stage_id: [12, "VAT Preparation"], date_deadline: PAST, project_id: project, user_ids: [7] },
  { id: 3, name: "C open, stage named Done", state: "01_in_progress", stage_id: [13, "Done"], date_deadline: PAST, project_id: project, user_ids: [7] },
  { id: 4, name: "D open", state: "01_in_progress", stage_id: [11, "Data Collection"], date_deadline: PAST, project_id: project, user_ids: [7] },
  { id: 5, name: "E waiting", state: "04_waiting_normal", stage_id: [14, "Review"], date_deadline: PAST, project_id: project, user_ids: [7] },
  { id: 6, name: "F open, future", state: "01_in_progress", stage_id: [11, "Data Collection"], date_deadline: FUTURE, project_id: project, user_ids: [7] },
];
const TASK_FIELDS = ["id", "name", "stage_id", "state", "date_deadline", "project_id", "user_ids"];

// ── fixture store ──────────────────────────────────────────────────────────────────────────────────────────
const root = fs.mkdtempSync(path.join(os.tmpdir(), "t1850-overdue-state-"));
const DATA_DIR = path.join(root, "data"); const SESSION_DIR = path.join(root, "sessions");
fs.mkdirSync(DATA_DIR, { recursive: true }); fs.mkdirSync(SESSION_DIR, { recursive: true });
const salt = crypto.randomBytes(16).toString("hex");
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([{
  id: 1, name: "T1850 Admin", email: EMAIL, role: "Administrator", roleKey: "admin", status: "active",
  passwordHash: `${salt}:${crypto.scryptSync(PASSWORD, salt, 64).toString("hex")}`, allowedPages: null, clientId: null,
}], null, 2));
fs.writeFileSync(path.join(DATA_DIR, "automations.json"), JSON.stringify([{ id: "overdue_alert", enabled: true }], null, 2));

// ── the loopback Odoo mock ─────────────────────────────────────────────────────────────────────────────────
const taskQueries = []; const unknownTerms = [];
const matches = (row, term) => {
  if (!Array.isArray(term) || term.length !== 3) { unknownTerms.push(JSON.stringify(term)); return null; }
  const [field, op, value] = term;
  if (field === "date_deadline" && op === "<") return Boolean(row.date_deadline) && String(row.date_deadline) < String(value);
  if (field === "project_id" && op === "!=" && value === false) return Boolean(row.project_id);
  if (field === "project_id" && op === "in" && Array.isArray(value)) return value.map(Number).includes(row.project_id[0]);
  if (field === "state" && op === "not in" && Array.isArray(value)) return !value.includes(row.state);
  if (field === "state" && op === "in" && Array.isArray(value)) return value.includes(row.state);
  unknownTerms.push(JSON.stringify(term)); return null;
};
const mock = http.createServer((req, res) => {
  let raw = ""; req.on("data", (c) => { raw += c; });
  req.on("end", () => {
    let params = {}; try { params = JSON.parse(raw || "{}").params || {}; } catch {}
    const { service, method, args = [] } = params; const op = method === "execute_kw" ? args[4] : null;
    const model = method === "execute_kw" ? args[3] : null; const positional = (method === "execute_kw" ? args[5] : null) || []; const kwargs = (method === "execute_kw" ? args[6] : null) || {};
    let result = []; let error = null;
    if (service === "common" && (method === "authenticate" || method === "login")) result = 2;
    else if (service === "common" && method === "version") result = { server_version: "19.0" };
    else if (op === "fields_get") result = model === "project.task" ? Object.fromEntries(TASK_FIELDS.map((f) => [f, { string: f, type: "char" }])) : {};
    else if (op === "search_count") result = 0;
    else if (model === "project.task" && op === "search_read") {
      const domain = positional[0] || []; const fields = kwargs.fields || [];
      const before = unknownTerms.length;
      let hits = TASKS.filter((row) => domain.every((term) => matches(row, term) === true));
      if (unknownTerms.length > before) error = `mock refuses unknown domain term(s): ${unknownTerms.slice(before).join(" ")}`;
      if (kwargs.limit) hits = hits.slice(0, kwargs.limit);
      result = hits.map((row) => Object.fromEntries([["id", row.id], ...fields.filter((f) => f in row).map((f) => [f, row[f]])]));
      taskQueries.push({ domain, fields, limit: kwargs.limit, ids: result.map((r) => r.id) });
    } else if (op === "create") result = 1;
    else if (op === "write" || op === "unlink") result = true;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(error ? { jsonrpc: "2.0", id: 1, error: { code: 200, message: error, data: { message: error } } } : { jsonrpc: "2.0", id: 1, result }));
  });
});

let child = null;
const listen = (server, port, host) => new Promise((resolve, reject) => {
  server.once("error", reject); host ? server.listen(port, host, resolve) : server.listen(port, resolve);
});
const portIsFree = async (port) => { const s = net.createServer(); try { await listen(s, port); await new Promise((r) => s.close(r)); return true; } catch { return false; } };
const cleanup = async () => {
  if (child && child.exitCode === null && child.signalCode === null) { const p = child; p.kill(); await Promise.race([new Promise((r) => p.once("exit", r)), wait(5000)]); }
  child = null;
  mock.closeAllConnections?.(); await new Promise((r) => mock.close(r)).catch(() => {});
  try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
};

let exitCode = 0;
try {
  const odooUrl = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}`);
  if (new URL(odooUrl).hostname !== "127.0.0.1") throw new CouldNotLook("the Odoo URL is not 127.0.0.1");
  try { await listen(mock, MOCK_PORT, "127.0.0.1"); } catch (e) { throw new CouldNotLook(`mock port ${MOCK_PORT} is taken (${e.code}) — another lane is on it`); }
  if (!(await portIsFree(API_PORT))) throw new CouldNotLook(`API port ${API_PORT} is taken — another lane is on it`);

  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/^SMTP_|^ADMIN_|^R1\d_|^AZURE_|^ODOO_|^AUTO_MONTHLY_|^CRM_|^API_PORT$|^PORT$|^DATA_DIR$|^SESSION_DIR$/.test(key)) delete env[key];
  Object.assign(env, {
    DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "test",
    ODOO_URL: loopbackOdooUrl(odooUrl), ODOO_DB: "kozmandb", ODOO_USERNAME: "fixture", ODOO_PASSWORD: "fixture",
    SESSION_SECRET: `t1850-session-${NONCE}-not-real`, DOTENV_CONFIG_PATH: path.join(root, "no-such.env"),
    AZURE_CLIENT_ID: "00000000-0000-0000-0000-000000000000", AZURE_TENANT_ID: "common",
    AZURE_CLIENT_SECRET: "t1850-fixture-client-secret-not-real", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback`,
  });
  child = spawn(process.execPath, [path.join(APP, "server", "index.js")], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
  let log = ""; child.stdout.on("data", (d) => { log += d; }); child.stderr.on("data", (d) => { log += d; });
  const bootDeadline = Date.now() + 30000;
  while (child.exitCode === null && Date.now() < bootDeadline && !(/running on http/i.test(log) && /\[odoo-write-gate\][^\n]*\n/.test(log))) await wait(50);
  if (!/running on http/i.test(log)) throw new CouldNotLook(`server did not boot\n${log.slice(-1500)}`);
  if (/EADDRINUSE/.test(log)) throw new CouldNotLook("the server lost the bind (EADDRINUSE) — the one answering is not ours");
  if (!/\[odoo-write-gate\][^\n]*PERMITTED/.test(log)) throw new CouldNotLook(`the scheduled-job gate did not permit the loopback target — the scan would read zero and prove nothing\n${log.slice(-800)}`);

  const base = `http://[::1]:${API_PORT}`;
  const signin = await fetch(`${base}/integrations/odoo/signin`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: EMAIL, password: PASSWORD }) });
  const cookie = (signin.headers.getSetCookie?.() || []).map((c) => c.split(";")[0]).join("; ");
  if (signin.status !== 200 || !cookie) throw new CouldNotLook(`the server on ${base} does not hold this run's nonce account (sign-in ${signin.status}) — not ours`);
  console.log(`  IDENTITY  ${base} answers with this run's nonce account (child pid ${child.pid}, data ${path.basename(root)})`);

  const queriesBeforeScan = taskQueries.length;
  const scan = await fetch(`${base}/integrations/odoo/notifications/scan-overdue`, { method: "POST", headers: { cookie } });
  if (scan.status !== 200) throw new CouldNotLook(`scan trigger answered ${scan.status} — a refused trigger reads like a zero`);
  const scanQueries = taskQueries.slice(queriesBeforeScan);
  const kpiRes = await fetch(`${base}/dashboard/kpis`, { headers: { cookie } });
  const kpiBody = kpiRes.status === 200 ? await kpiRes.json() : {};
  if (kpiRes.status !== 200 || kpiBody.source !== "Odoo") throw new CouldNotLook(`GET /dashboard/kpis answered ${kpiRes.status} source=${kpiBody.source} — no dashboard number to compare`);
  let stored = [];
  try { stored = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "notifications.json"), "utf8")); } catch (e) { throw new CouldNotLook(`notifications.json unreadable: ${e.message}`); }
  if (process.env.T1850_SHOW_LOG) console.log(log);

  const scanQuery = scanQueries.filter((q) => q.domain.some((t) => Array.isArray(t) && t[0] === "date_deadline"));
  const autoQuery = scanQueries.filter((q) => q.domain.length === 0);
  const scanCount = Number((/\[overdue-scan\] (\d+) overdue task/.exec(log) || [])[1] ?? NaN);
  const kpiOverdue = (kpiBody.kpis || []).find((k) => k.label === "Overdue Tasks")?.value;
  console.log(`  scan query ids=${JSON.stringify(scanQuery.map((q) => q.ids))} fields=${JSON.stringify(scanQuery.map((q) => q.fields))}; automations query fields=${JSON.stringify(autoQuery.map((q) => q.fields))}`);

  check("C1", "control: the scan's project.task query reached the mock once", 1, scanQuery.length);
  check("C2", "control: the mock saw no domain term it does not evaluate", [], unknownTerms);
  check("C3", "control: the dashboard's task query saw all six fixture rows", 6, (taskQueries.find((q) => q.domain.some((t) => Array.isArray(t) && t[0] === "project_id")) || { ids: [] }).ids.length);
  check("S1", "scan: the log counts D and E only", 2, scanCount);
  check("S2", "scan: the stored digest says 2", ["⚠️ 2 tasks overdue across active projects."], stored.filter((n) => n.type === "overdue_digest").map((n) => n.message));
  check("S3", "dashboard: the Overdue Tasks tile says 2", 2, kpiOverdue);
  check("S4", "parity: the scan's count equals the dashboard's", true, scanCount === kpiOverdue, `scan ${scanCount}, dashboard ${kpiOverdue}`);
  check("S5", "automation: the Overdue task alert fires for 2", ["🤖 Overdue task alert: 2 tasks overdue."], stored.filter((n) => n.type === "automation").map((n) => n.message));
  check("S6", "scan: its task query asks Odoo for `state`", true, scanQuery.length === 1 && scanQuery[0].fields.includes("state"));
  check("S7", "automation: its task query asks Odoo for `state`", true, autoQuery.length === 1 && autoQuery[0].fields.includes("state"));

  const p = child; child = null; p.kill(); await Promise.race([new Promise((r) => p.once("exit", r)), wait(5000)]);
  check("C4", "control: the port is released after the stop", true, await portIsFree(API_PORT));
} catch (e) {
  if (e instanceof CouldNotLook) { console.log(`COULD NOT LOOK: ${e.message}`); exitCode = 2; }
  else { console.log(`COULD NOT LOOK (harness error): ${e?.stack || e}`); exitCode = 2; }
} finally {
  await cleanup();
}
const failed = rows.filter((r) => !r.ok).length;
if (!exitCode) exitCode = failed ? 1 : 0;
console.log(`\nt1-1850 overdue-state matrix: ${rows.length - failed}/${rows.length} rows passed${exitCode === 2 ? " — COULD NOT LOOK" : ""} (APP=${APP})`);
process.exit(exitCode);
