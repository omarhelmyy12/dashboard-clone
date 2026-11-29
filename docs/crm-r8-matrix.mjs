// NEW CRM, ROUND 8 — the main-path matrix (fast track: the main path of each new feature, nothing more).
//
// A client left out of the figures (the Administrator's left, and Reports without it), a stale CRM delivery row (its
// Odoo project gone or archived) refused by /materialize and retired by the Administrator, the handover queue's done
// items, ticket 1894 (a service's two CRM fields saved together), and the closings lane's crmPmForClosing. Driven
// through the real server/index.js of the tree under test, each boot on its OWN scratch DATA_DIR, and through the
// shipped functions, imported (never re-implemented). Odoo is a loopback mock owned by this file: project.project is a
// table (one active project, one archived; every other id no longer exists), `read` honours the ids, every other read
// answers empty, one project id answers a JSON-RPC error (unreadable), and EVERY request is logged, so a row counts
// the Odoo calls and the write calls (any object method that is not a read) of its window. No .env is read (dotenv
// points at a path that does not exist); ODOO_URL passes through loopbackOdooUrl; ODOO_DB is the one allowlisted
// database, spelled in pieces, so the environment write gate itself PERMITS writes and every "no write" row measures
// the CRM's own stop; the company-pair variable names are spelled in pieces; every person, client and service is
// synthetic, and every email is @crm-r8.example.test.
// Ports: 6100 (the mock), 6101 (boot A), 6102 (boot B), and no other.
//
// Rows:
//   P1  crmPmForClosing: one covering retainer row -> its PM; none; two covering rows; a one-time row; before the
//       term, its last month, after it; ongoing; a retired row skipped; the row's company; an inactive or
//       other-company PM account
//   P2  crmRetireDeliveryRow: each refusal; a success keeps every other key and never changes its input
//   P3  crmFiguresInput: a marked client leaves with its opportunity and engagement; nothing marked, all kept
//   P4  crmDeliveryProjectState against the mock: present, missing, archived, unreadable; the one read it sends
//   Boot A (CRM_HANDOVER_ODOO_WRITES unset; its own DATA_DIR):
//   1   the boot lines: the store, writes=off
//   2   figures: G6 before; the Administrator's PATCH true (200, the record, one audit entry); G6 loses exactly the
//       marked client's deal (the revenue mix, count and amount, and the funnel) and keeps the other's; a
//       non-Administrator's PATCH carrying the field is 400 FIELD_NOT_EDITABLE; PATCH false restores G6
//   3   retire (writes off): a non-Administrator 403; the Administrator 200 (one Odoo read, the row completed with its
//       retired stamp, every other key and every other row unchanged, the audit entry, handover.deliveryCheck
//       RETIRED); again 409 ROW_ALREADY_RETIRED; a row whose project is present 409 ROW_NOT_STALE
//   3b  (review fix) retire refuses 409 HANDOVER_NOT_DONE, with no Odoo call and nothing written, a row whose CRM
//       engagement's handover failed, and a row whose CRM engagement's done handover names another row
//   4   the done list: each done item carries deliveryCheck and its delivery row
//   5   ticket 1894: both CRM fields of a template with none stored, PATCHed together, are both stored and read back
//   6   no Odoo write reached the mock during boot A
//   Boot B (CRM_HANDOVER_ODOO_WRITES=on; its own DATA_DIR):
//   7   the boot lines: writes=on, and the environment write gate PERMITS writes
//   8   /materialize on an active CRM row whose project is gone (and one whose project is archived): 409
//       DELIVERY_PROJECT_MISSING (ARCHIVED), zero Odoo write calls, engagements.json byte-identical,
//       handover.deliveryCheck recorded on the CRM engagement
//   8b  (review fix) the same 409 on a stale row its CRM engagement does not name (another row named; or the row of
//       another company): nothing recorded, crm-records.json byte-identical, no audit entry
//   8c  (review fix) /materialize again on row 80: the same 409; the stored check is not saved or audited again
//   Boot C (ticket 1900; boot B's stores with crm-records.json made unreadable):
//   10  the retire answers 409 CRM_STORE_UNAVAILABLE naming the cause, with no Odoo call and engagements.json
//       byte-identical; every other CRM route still answers 503 with the same code
//   9   the rollback rule: the 2a72930 validateCrmRecords (git show into a scratch folder) accepts the store with a
//       client marked, and both boots' final stores (handover.deliveryCheck added)
//
// Run:  node docs/crm-r8-matrix.mjs        Env: CRM_APP (app under test; default the repo holding this file)
// Exit: 0 every row passes · 1 a row fails · 2 could not look (setup, a port, a boot, or the fixture sign-in failed).
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(process.env.CRM_APP || path.join(HERE, ".."));
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), "crm-r8-"));
// A per-run password: a server this run did not spawn holds no account with it (the identity check in boot()).
const PW = `CrmR8-${crypto.randomBytes(9).toString("hex")}!`;
const PORTS = Object.freeze({ MOCK: 6100, A: 6101, B: 6102, C: 6103 });
const ROLLBACK_COMMIT = "2a72930";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = (v) => JSON.stringify(v === undefined ? null : v);
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
// Keys sorted at every depth, so a comparison never depends on the order a writer chose.
const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === "object"
  ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
class CouldNotLook extends Error {}

const rows = [];
function check(name, want, got) {
  const w = J(want); const g = J(got); const ok = w === g;
  rows.push(ok); console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  want=${w} got=${g}`}`);
}

// ── dates ──────────────────────────────────────────────────────────────────────────────────────────
const NOW = Date.now();
const DAY = 86_400_000;
const iso = (daysAgo) => new Date(NOW - daysAgo * DAY).toISOString();
const dateIn = (days) => new Date(NOW + days * DAY).toISOString().slice(0, 10);
const ymAdd = (ym, n) => { const [y, m] = String(ym).split("-").map(Number); const d = new Date(Date.UTC(y, (m - 1) + n, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };
const THIS_MONTH = new Date(NOW).toISOString().slice(0, 7);
const END = dateIn(90);   // a one-off's agreed end

// ── fixture people (emails <key>@crm-r8.example.test) ──────────────────────────────────────────────────
const PEOPLE = [
  { key: "admin", id: 1, name: "Harness Administrator", roleKey: "admin", position: "Administrator" },
  { key: "coo", id: 3, name: "Harness Head of Partnerships", roleKey: "coo", roleTemplateKey: "partnerships_operations", companyId: 1, position: "Head of Partnerships & Operations" },
  // Scoped staff: crm_executive holds full CRM (crmFull) and is not the Administrator.
  { key: "se", id: 4, name: "Harness Senior Executive", roleKey: "operations", roleTemplateKey: "crm_executive", companyId: 1, position: "Sr. Executive - Strategic Partnerships & Executive Office" },
  { key: "tm", id: 8, name: "Harness Tax Manager", roleKey: "manager", roleTemplateKey: "staff_oversight", companyId: 1, position: "Tax Manager" },
];
const BY = Object.fromEntries(PEOPLE.map((p) => [p.key, p]));
const email = (p) => `${p.key}@crm-r8.example.test`;

// ── templates: two the CRM offers, and T.BLANK with no CRM fields stored (ticket 1894) ──────────────────
const T = { VAT: `tpl_${"5a".repeat(16)}`, SETUP: `tpl_${"8d".repeat(16)}`, BLANK: `tpl_${"9e".repeat(16)}` };
const tpl = (id, name, crm) => ({ id, name, builtin: false, archived: false, ...(crm ? { crm } : {}),
  stages: { "Harness Stage": [{ name: "Harness task", requires: "message" }] } });
const TEMPLATES = [tpl(T.VAT, "Harness VAT Filing", { family: "tax", suggestedType: "recurring" }),
  tpl(T.SETUP, "Harness Company Setup", { family: "corporate", suggestedType: "one_time" }), tpl(T.BLANK, "Harness Payroll Review", null)];
const tplById = (id) => TEMPLATES.find((t) => t.id === id);
const REC_SALE = (amount) => ({ type: "recurring", basis: "per_month", amount, currency: "EGP" });
const ONE_SALE = (amount) => ({ type: "one_time", basis: "total", amount, currency: "EGP" });

// ── store A (boot A): two new clients won from deals in the window (figures), two delivered clients (retire) ──
const CA = { KEEP: 1, LEFT: 2, GONE: 3, PRESENT: 4, FAILED: 5, OTHER: 6 };
const OA = { KEEP: 21, LEFT: 22 };
const EA = { KEEP: 31, LEFT: 32, GONE: 33, PRESENT: 34, FAILED: 35, OTHER: 36 };
const SEED_HIGH_A = 36;
// Review fixes (row 3b): row 72's CRM engagement 35 has a handover that failed; row 73's CRM engagement 36 has a done
// handover that names another delivery row (ROW_NOT_NAMED, which does not exist).
const RA = { LEGACY: 60, GONE: 70, PRESENT: 71, FAILED: 72, OTHER: 73 };
const PA = { GONE: 9971, PRESENT: 9972, FAILED: 9973, OTHER: 9974 };  // 9972 is active; the others no longer exist in Odoo
const ROW_NOT_NAMED = 98;
// ── store B (boot B): two delivered clients whose projects are stale ──────────────────────────────────
// Review fixes (row 8b): row 82's CRM engagement 13 names another delivery row (ROW_NOT_NAMED); row 83 is of company 2
// while its CRM engagement 14, which names it, is of company 1. Neither row's project exists any more.
const CB = { MISSING: 1, ARCHIVED: 2, STRAY: 3, ABROAD: 4 };
const EB = { MISSING: 11, ARCHIVED: 12, STRAY: 13, ABROAD: 14 };
const SEED_HIGH_B = 14;
const RB = { LEGACY: 60, MISSING: 80, ARCHIVED: 81, STRAY: 82, ABROAD: 83 };
const PB = { MISSING: 9981, ARCHIVED: 9982, STRAY: 9983, ABROAD: 9984 };  // 9982 is archived; the others no longer exist
const UNREADABLE_PROJECT = 9999;                     // the mock answers a JSON-RPC error for it

// ── the loopback Odoo mock (port 6100): every request logged ─────────────────────────────────────────
const PROJECTS = [{ id: PA.PRESENT, name: "Harness Present Project", active: true }, { id: PB.ARCHIVED, name: "Harness Archived Project", active: false }];
const READ_METHODS = new Set(["read", "search_read", "search", "search_count", "fields_get", "name_get", "name_search", "read_group", "check_access_rights"]);
const mock = { rpc: 0, calls: [] };
const idsOf = (args) => (Array.isArray(args?.[0]) ? args[0] : [args?.[0]]).map(Number);
function mockExecute(model, method, args, kwargs) {
  if (method === "fields_get") return {};
  if (method === "search_count") return 0;
  if (model === "project.project" && method === "read") {
    const ids = idsOf(args);
    const fields = Array.isArray(kwargs?.fields) ? kwargs.fields : null;
    return PROJECTS.filter((p) => ids.includes(p.id))
      .map((p) => (fields ? Object.fromEntries([["id", p.id], ...fields.map((f) => [f, p[f] ?? false])]) : { ...p }));
  }
  if (READ_METHODS.has(method)) return [];
  return method === "create" ? 8801 + mock.rpc : true;
}
// HTTP 200 with a JSON-RPC error whose text is not an authentication error (the server re-sends only on those).
const rpcError = (message) => ({ error: { code: 200, message: "Odoo Server Error", data: { name: "harness.mock", message } } });
const mockServer = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => (raw += d));
  req.on("end", () => {
    mock.rpc += 1;
    const entry = { rpc: mock.rpc, path: String(req.url || ""), service: null, method: null, model: null, call: null, args: null, kwargs: null, write: false };
    let payload = { result: true }; let id = 1;
    try {
      const body = JSON.parse(raw || "{}"); id = body.id ?? 1;
      const params = body.params || {};
      entry.service = params.service ?? null; entry.method = params.method ?? null;
      if (entry.path.includes("/web/session/authenticate")) payload = { result: { uid: 2, username: "mock" } };
      else if (params.service === "common") payload = { result: params.method === "version" ? { server_version: "17.0" } : 2 };
      else if (params.service === "object" && params.method === "execute_kw") {
        const [, , , model, method, args = [], kwargs = {}] = params.args || [];
        Object.assign(entry, { model: model ?? null, call: method ?? null, args: clone(args), kwargs: clone(kwargs), write: !READ_METHODS.has(method) });
        payload = model === "project.project" && method === "read" && idsOf(args).includes(UNREADABLE_PROJECT)
          ? rpcError("Harness mock: this project could not be read.")
          : { result: mockExecute(model, method, args, kwargs) };
      }
    } catch { entry.unparsed = true; }
    mock.calls.push(entry);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id, ...payload }));
  });
});
const callsAfter = (rpc) => mock.calls.filter((x) => x.rpc > rpc);
const writesAfter = (rpc) => callsAfter(rpc).filter((x) => x.write);
const callWord = (x) => (x.model ? `${x.model}.${x.call}` : `${x.service ?? "?"}.${x.method ?? "?"}`);
// The project read crmDeliveryProjectState sends, in words: model.method, the ids, the fields, active_test.
const projectReadWord = (x) => `${x.model}.${x.call} ${J(x.args)} fields=${J(x.kwargs?.fields ?? null)} active_test=${J(x.kwargs?.context?.active_test ?? null)}`;
const projectReadsAfter = (rpc) => callsAfter(rpc).filter((x) => x.model === "project.project" && x.call === "read"
  && J(x.kwargs?.fields) === J(["id", "active"]));

// ── the server ─────────────────────────────────────────────────────────────────────────────────────
// The company-pair variables and the one allowlisted database, spelled in pieces so that no firm name is a word in
// this file (leak rule).
const PAIR_ENV = Object.fromEntries([[["KOZ", "MAN"], "1"], [["BENC", "HMARK"], "2"]].map(([parts, id]) => [`UID1723_${parts.join("")}_COMPANY_ID`, id]));
const ALLOWLISTED_DB = ["koz", "man", "db"].join("");
let server = null;   // { proc, port, label, logs, exited, code, dataDir }
let cookies = new Map();
function serverEnv(port, dataDir, sessionDir, switchOn) {
  const baseEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(https?|all|no)_proxy$/i.test(k) && k !== "PORT"
    && !/^(CRM_|ODOO_|AZURE_|UID1723_|ADMIN_|AUTO_MONTHLY_)/.test(k)));
  return { ...baseEnv,
    DOTENV_CONFIG_PATH: path.join(SCRATCH, "no-such-dotenv", ".env"), DATA_DIR: dataDir, SESSION_DIR: sessionDir, API_PORT: String(port),
    NODE_ENV: "development", TMPDIR: SCRATCH, TMP: SCRATCH, TEMP: SCRATCH, NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost",
    ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${PORTS.MOCK}/crm-r8`), ODOO_DB: ALLOWLISTED_DB, ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
    ...PAIR_ENV, CRM_ROLLOUT: "all", AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
    ...(switchOn ? { CRM_HANDOVER_ODOO_WRITES: "on" } : {}),
    APP_BASE_URL: "https://crm-r8.example.test", AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111",
    AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222", AZURE_CLIENT_SECRET: "harness-dummy", AZURE_REDIRECT_URI: `http://127.0.0.1:${port}/auth/callback` };
}
// No keep-alive: a pooled socket to a stopped server must never be reused by the next boot.
function httpReq(port, method, url, headers = {}, bodyText, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path: url, headers, agent: false }, (res) => {
      const chunks = []; res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString("utf8") }));
      res.on("error", reject);
    });
    req.on("error", reject);
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`timeout ${method} ${url}`)));
    if (bodyText !== undefined) req.write(bodyText);
    req.end();
  });
}
// Is a port free on loopback? Every port this file uses is fixed, so a taken one is found before anything starts.
const portFree = (port) => new Promise((resolve) => {
  const s = net.createServer(); s.once("error", () => resolve(false)); s.listen(port, "127.0.0.1", () => s.close(() => resolve(true)));
});
async function signIn(key) {
  const text = JSON.stringify({ email: email(BY[key]), password: PW });
  try {
    const r = await httpReq(server.port, "POST", "/integrations/odoo/signin", { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text) }, text);
    const setCookie = [].concat(r.headers?.["set-cookie"] || [])[0] || "";
    return r.status === 200 && setCookie ? setCookie.split(";")[0] : null;
  } catch { return null; }
}
async function cookieFor(key) {
  if (!cookies.has(key)) cookies.set(key, await signIn(key));
  return cookies.get(key);
}
// A request that fails (the server died, a timeout) is a verdict (status 0), never a crash.
async function call(who, method, url, body) {
  const cookie = await cookieFor(who);
  if (!cookie) return { status: 0, code: null, json: null, text: `sign-in failed for ${who}` };
  const headers = { Cookie: cookie }; let text;
  if (body !== undefined) { text = JSON.stringify(body); headers["Content-Type"] = "application/json"; headers["Content-Length"] = Buffer.byteLength(text); }
  try {
    const r = await httpReq(server.port, method, url, headers, text);
    let json = null; try { json = JSON.parse(r.text); } catch {}
    return { status: r.status, code: json && typeof json.code === "string" ? json.code : null, json, text: r.text };
  } catch (e) { return { status: 0, code: null, json: null, text: String(e?.message || e) }; }
}
const ans = (r) => `${r.status} ${r.code ?? "-"}`;
async function logLine(marker, ms = 3000) {
  const find = () => (server?.logs || "").split(/\r?\n/).find((l) => l.includes(marker));
  for (let t = 0; t < ms && !find(); t += 100) await sleep(100);
  const l = find();
  return l ? l.slice(l.indexOf(marker)).trim() : `(no ${marker} line)`;
}
async function boot(label, port, dataDir, switchOn, storeLine = "[crm] store=ready") {
  if (!(await portFree(port))) throw new CouldNotLook(`boot ${label}: port ${port} is taken by another process; this file uses ${Object.values(PORTS).join(", ")} only. Free it, then run again.`);
  const sessionDir = path.join(SCRATCH, `sessions-${label}`); fs.mkdirSync(sessionDir, { recursive: true });
  const proc = spawn(process.execPath, ["server/index.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: serverEnv(port, dataDir, sessionDir, switchOn) });
  const h = { proc, port, label, logs: "", exited: false, code: null, dataDir };
  proc.stdout.on("data", (d) => (h.logs += d)); proc.stderr.on("data", (d) => (h.logs += d));
  proc.on("exit", (code) => { h.exited = true; h.code = code; });
  server = h; cookies = new Map();
  let up = false;
  for (let i = 0; i < 240 && !up && !h.exited; i += 1) {
    try { const r = await httpReq(port, "GET", "/integrations/odoo/me", {}, undefined, 2000); up = r.status === 401 || r.status === 200; } catch {}
    if (!up) await sleep(250);
  }
  const tail = () => h.logs.split(/\r?\n/).slice(-25).join("\n");
  if (!up) throw new CouldNotLook(`boot ${label}: the server did not come up${h.exited ? ` (exit ${h.code})` : ""}\n${tail()}`);
  if (h.exited || /EADDRINUSE/.test(h.logs)) throw new CouldNotLook(`boot ${label}: port ${port} was taken; the server answering is not this run's\n${tail()}`);
  // The identity check: only a server started on THIS run's accounts file holds an account with this run's password.
  if (!(await cookieFor("admin"))) throw new CouldNotLook(`boot ${label}: the server on :${port} does not hold this run's fixture (the Administrator could not sign in)\n${tail()}`);
  for (const p of PEOPLE) if (!(await cookieFor(p.key))) throw new CouldNotLook(`boot ${label}: the fixture account ${p.key} could not sign in\n${tail()}`);
  const store = await logLine("[crm] store=");
  if (!store.startsWith(storeLine)) throw new CouldNotLook(`boot ${label}: the CRM store did not load (${store})\n${tail()}`);
  console.log(`  boot ${label}: :${port} answers with this run's fixture (pid ${proc.pid}); ${store}`);
}
async function stop() {
  const h = server; server = null;
  if (!h || h.exited) return;
  h.proc.kill();
  for (let i = 0; i < 80 && !h.exited; i += 1) await sleep(125);
  if (!h.exited) throw new CouldNotLook(`the server from boot ${h.label} did not exit`);
}

// ── the stores on disk (of the boot running) ───────────────────────────────────────────────────────────
const fileOf = (name) => path.join(server?.dataDir || SCRATCH, name);
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return undefined; } };
const readText = (p) => { try { return fs.readFileSync(p, "utf8"); } catch { return null; } };
const listOf = (p) => { const v = readJson(p); return Array.isArray(v) ? v : []; };
const records = () => listOf(fileOf("crm-records.json"));
const recById = (id) => records().find((r) => r && r.id === id) || null;
const versionOf = (id) => recById(id)?.version ?? null;   // an INPUT (the version to send), read from disk
const seqHigh = () => { const v = readJson(fileOf("crm-sequence.json")); return v && Number.isSafeInteger(v.highWater) ? v.highWater : null; };
const deliveryText = () => readText(fileOf("engagements.json"));
const deliveryRows = () => listOf(fileOf("engagements.json"));
const deliveryRow = (id) => deliveryRows().find((r) => r && Number(r.id) === id) || null;
const auditAll = () => listOf(fileOf("audit-log.json"));
const sameText = (before, after) => (before === after ? "unchanged" : "changed");
async function eventually(read, ok, ms = 2000) {
  let v = read();
  for (let t = 0; t < ms && !ok(v); t += 100) { await sleep(100); v = read(); }
  return v;
}

// ── fixture builders ───────────────────────────────────────────────────────────────────────────────────
const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
function writeCommon(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(path.join(dataDir, "accounts.json"), JSON.stringify(PEOPLE.map((p) => ({
    id: p.id, name: p.name, email: email(p), role: p.position, position: p.position, roleKey: p.roleKey,
    ...(p.roleTemplateKey ? { roleTemplateKey: p.roleTemplateKey } : {}), ...(p.companyId ? { companyId: p.companyId } : {}),
    allowedPages: null, clientId: null, capabilities: [], capabilityOverrides: { allow: [], deny: [] },
    status: "active", passwordHash: hash(PW), createdAt: iso(60), invitedBy: "crm-r8 harness" })), null, 1));
  const rolesFixture = path.join(APP, "docs", "fixtures", "settings-admin-only-live-roles-2026-09-19.json");
  if (!fs.existsSync(rolesFixture)) throw new CouldNotLook("the live roles fixture (settings-admin-only-live-roles-2026-09-19.json) is missing");
  fs.copyFileSync(rolesFixture, path.join(dataDir, "roles.json"));
  fs.writeFileSync(path.join(dataDir, "account-sequence.json"), JSON.stringify({ highWater: Math.max(...PEOPLE.map((p) => p.id)) }));
  fs.writeFileSync(path.join(dataDir, "service-templates.json"), JSON.stringify(TEMPLATES, null, 1));
  fs.writeFileSync(path.join(dataDir, "engagement-project-recovery.json"), JSON.stringify([]));
  fs.writeFileSync(path.join(dataDir, "engagement-project-recovery-state.json"), JSON.stringify({ version: 1, initialized: true }));
}
let nameKey = null;   // the shipped normalizeClientName, set once crm-core.mjs is imported
const clientRec = (id, name, odooPartnerId = null) => ({ kind: "client", id, companyId: 1, name, nameKey: nameKey(name), dubai: false,
  clientHandlerAccountId: BY.coo.id, odooPartnerId, archived: false, version: 1,
  createdAt: iso(420), createdByAccountId: 1, updatedAt: iso(420), updatedByAccountId: 1 });
// An engagement as the store holds it: signed long ago (outside the reports window) unless a row says otherwise.
const engagementRec = (id, clientId, templateId, sale, term, extra = {}) => ({ kind: "engagement", id, companyId: 1, clientId, opportunityId: null,
  templateId, sale, term, state: "active", workStartedAt: null, workStartedByAccountId: null, signedAt: iso(400), signedByAccountId: BY.se.id,
  depositReceived: null, noticeDays: sale.type === "recurring" ? 60 : null, completedAt: null, completedByAccountId: null, cancelled: null,
  followUp: null, handover: null, version: 1, createdAt: iso(400), createdByAccountId: BY.se.id, updatedAt: iso(400), updatedByAccountId: BY.se.id, ...extra });
const hist = (event, stage, daysAgo) => ({ event, stage, at: iso(daysAgo), byAccountId: BY.se.id });
// A Won one-off for a new client, created in the reports window.
const wonDeal = (id, clientId, amount) => ({ kind: "opportunity", id, companyId: 1, clientId, templateId: T.SETUP, batchId: id, source: "referral",
  sale: ONE_SALE(amount), stage: "won", term: { end: END }, lost: null, existingAtCreation: false,
  history: [hist("created", "new", 30), hist("moved", "won", 25)], version: 2,
  createdAt: iso(30), createdByAccountId: BY.se.id, updatedAt: iso(25), updatedByAccountId: BY.se.id });
// A handover that delivered: its delivery row and project are recorded (the done list shows it).
const createdHandover = (deliveryId, projectId, partnerId) => ({ state: "created", queuedAt: iso(300), queuedByAccountId: BY.se.id, queuedBy: "start_work",
  projectManagerAccountId: BY.tm.id, assignedByAccountId: BY.admin.id, assignedAt: iso(300), partnerChoice: { stored: true }, odooPartnerId: partnerId,
  deliveryEngagementId: deliveryId, odooProjectId: projectId, intent: null, attempts: [], outcome: null });
const legacyRow = () => ({ id: 60, leadId: null, clientName: "Harness Legacy Retainer Client", clientId: 7019, service: "Harness VAT Filing",
  managerId: 31, companyId: 1, type: "recurring", cadence: "monthly", termStart: ymAdd(THIS_MONTH, -11), durationMonths: 12, durationConfirmed: true,
  ongoing: false, closingOffsetDays: 7, projectId: 9960, generatedPeriods: [], status: "active", createdAt: iso(330), lastRun: null });
// An active CRM delivery row (a one-off unless `extra` says otherwise), as the handover writes it.
const crmRow = (id, crmEngagementId, clientName, partnerId, templateId, projectId, extra = {}) => ({ id, origin: "crm", crmEngagementId, clientName,
  clientId: partnerId, service: tplById(templateId).name, templateId, managerId: 31, projectManagerAccountId: BY.tm.id, companyId: 1,
  type: "one_time", cadence: "monthly", termStart: null, durationMonths: null, durationConfirmed: true, closingOffsetDays: 7, projectId,
  generatedPeriods: [], status: "active", createdAt: iso(300), lastRun: null, projectMarker: `[[KZCRM|eng:${crmEngagementId}|delivery:${id}]]`,
  startDate: iso(300).slice(0, 10), endDate: END, ...extra });

// ── Reports in words: the revenue mix (count / amount in LE) and the funnel ───────────────────────────
const MIX_KEYS = ["new_client", "expansion", "reactivation", "renewal"];
const figuresWord = (rp) => {
  if (!rp || typeof rp !== "object") return "no answer";
  const mix = rp.revenueMix || {}; const stages = Array.isArray(rp.funnel?.stages) ? rp.funnel.stages : [];
  return `mix ${MIX_KEYS.map((k) => `${k}=${mix[k] ? `${mix[k].count}/${J(mix[k].totals?.egp ?? null)}` : "absent"}`).join(" ")} unattributed=${J(mix.unattributed)}`
    + ` | funnel cohort=${rp.funnel?.cohort} ${stages.map((s) => `${s?.key}:${s?.reached}`).join(" ")}`;
};
const BOTH = "mix new_client=2/5000 expansion=0/0 reactivation=0/0 renewal=0/0 unattributed=0 | funnel cohort=2 new:2 assessment:2 proposition:2 won:2 signed:2";
const KEEP_ONLY = "mix new_client=1/1000 expansion=0/0 reactivation=0/0 renewal=0/0 unattributed=0 | funnel cohort=1 new:1 assessment:1 proposition:1 won:1 signed:1";

// ── routes ─────────────────────────────────────────────────────────────────────────────────────────
const CLIENT = (id) => `/integrations/crm/clients/${id}`;
const REPORTS = "/integrations/crm/reports";
const RETIRE = (id) => `/integrations/crm/delivery-rows/${id}/retire`;
const MATERIALIZE = (id) => `/integrations/odoo/engagements/${id}/materialize`;
const QUEUE = "/integrations/crm/handovers?companyId=1&includeDone=1";
const SERVICES = "/integrations/crm/services";
const importFrom = (root, rel) => import(pathToFileURL(path.join(root, ...rel.split("/"))).href);
const safe = (fn) => { try { return fn(); } catch (e) { return `threw ${String(e?.message || e).slice(0, 80)}`; } };
const asyncSafe = async (fn) => { try { return await fn(); } catch (e) { return `threw ${String(e?.message || e).slice(0, 80)}`; } };

// The harness's side of P4: the `odoo(model, method, args, kwargs)` crmDeliveryProjectState is given, as one JSON-RPC
// execute_kw to the mock (the transport only; the function under test is the shipped one). An RPC error throws.
async function mockReader(model, method, args = [], kwargs = {}) {
  const text = JSON.stringify({ jsonrpc: "2.0", method: "call", params: { service: "object", method: "execute_kw", args: ["harness", 2, "mock", model, method, args, kwargs] }, id: 1 });
  const r = await httpReq(PORTS.MOCK, "POST", "/crm-r8/jsonrpc", { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text) }, text);
  const body = JSON.parse(r.text);
  if (body.error) throw new Error(body.error.data?.message || body.error.message || "Odoo request failed.");
  return body.result;
}

// The rollback rule's base: a file of ROLLBACK_COMMIT and, recursively, every relative module it imports, written
// under `root` at their repository paths (git show; nothing is checked out).
function extractAt(commit, rel, root, seen = new Set()) {
  if (seen.has(rel)) return;
  seen.add(rel);
  const text = execFileSync("git", ["show", `${commit}:${rel}`], { cwd: APP, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
  const out = path.join(root, ...rel.split("/"));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, text);
  for (const m of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\.{1,2}\/[^"']+)["']/g)) {
    extractAt(commit, path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1])), root, seen);
  }
}

let exitCode = 0;
try {
  if (!fs.existsSync(path.join(APP, "server", "index.js"))) throw new CouldNotLook(`no server/index.js under CRM_APP=${APP}`);
  // SAFETY: the server calls dotenv. A .env in the app root could carry a real Odoo host and credentials.
  if (fs.existsSync(path.join(APP, ".env"))) throw new CouldNotLook(`a .env file exists in the app root (${APP}); the server would load it. Move it, then run again.`);
  const core = await importFrom(APP, "server/crm-core.mjs");
  const VOCAB = await importFrom(APP, "shared/crm-vocabulary.mjs");
  nameKey = typeof core.normalizeClientName === "function" ? core.normalizeClientName : null;
  if (!nameKey) throw new CouldNotLook("server/crm-core.mjs does not export normalizeClientName (the client fixture needs its key)");
  let reports = null;
  try { reports = await importFrom(APP, "server/crm-reports.mjs"); } catch (e) { console.log(`  (server/crm-reports.mjs could not be imported: ${String(e?.message || e).slice(0, 120)})`); }
  const fn = (mod, name) => (mod && typeof mod[name] === "function" ? mod[name] : null);

  if (!(await portFree(PORTS.MOCK))) throw new CouldNotLook(`port ${PORTS.MOCK} (the mock) is taken by another process. Free it, then run again.`);
  await new Promise((resolve, reject) => { mockServer.once("error", reject); mockServer.listen(PORTS.MOCK, "127.0.0.1", resolve); });

  // ══ P: pure rows, the shipped functions imported ═══════════════════════════════════════════════
  console.log("== P1 crmPmForClosing");
  const pmForClosing = fn(core, "crmPmForClosing");
  const PM = { id: 8, name: "Harness Tax Manager", status: "active", companyId: 1 };
  const PM2 = { id: 11, name: "Harness Tax Supervisor", status: "active", companyId: 1 };
  const PM_OFF = { id: 9, name: "Harness Disabled Manager", status: "disabled", companyId: 1 };
  const PM_ABROAD = { id: 10, name: "Harness Manager Abroad", status: "active", companyId: 2 };
  const PARTNER = 7001;
  const RETIRED_STAMP = { at: "2026-09-01T10:00:00.000Z", byAccountId: 1, reason: "Harness reason", statusBefore: "active", projectId: 9001, projectState: "missing" };
  // A retainer row of PARTNER in company 1 from 2026-01 for 12 months (its last month is 2026-12).
  const pmRow = (id, extra = {}) => ({ id, origin: "crm", crmEngagementId: 100 + id, clientId: PARTNER, companyId: 1, projectManagerAccountId: PM.id,
    type: "recurring", cadence: "monthly", termStart: "2026-01", durationMonths: 12, ongoing: false, status: "active", projectId: 9000 + id, ...extra });
  const pmFor = (deliveryRows, month = "2026-06") => (pmForClosing
    ? safe(() => pmForClosing({ deliveryRows, accounts: [PM, PM2, PM_OFF, PM_ABROAD], companyId: 1, partnerId: PARTNER, month }))
    : "crmPmForClosing not exported");
  const pmOf = (a) => ({ accountId: a.id, name: a.name });
  for (const [label, got, want] of [
    ["one covering retainer row: its Project Manager", pmFor([pmRow(1)]), pmOf(PM)],
    ["no row covers (the only row is another partner's)", pmFor([pmRow(1, { clientId: 7002 })]), null],
    ["two covering rows: null (never a guess)", pmFor([pmRow(1), pmRow(2, { projectManagerAccountId: PM2.id })]), null],
    ["a one-time row never covers", pmFor([pmRow(1, { type: "one_time" })]), null],
    ["the month before termStart", pmFor([pmRow(1)], "2025-12"), null],
    ["the last month (termStart + durationMonths - 1) covers", pmFor([pmRow(1)], "2026-12"), pmOf(PM)],
    ["the month after termStart + durationMonths - 1", pmFor([pmRow(1)], "2027-01"), null],
    ["an ongoing row covers past its months", pmFor([pmRow(1, { ongoing: true })], "2028-03"), pmOf(PM)],
    ["a retired row is skipped: beside a live row, the live row's PM", pmFor([pmRow(1, { retired: RETIRED_STAMP }), pmRow(2, { projectManagerAccountId: PM2.id })]), pmOf(PM2)],
    ["a retired row alone: null", pmFor([pmRow(1, { retired: RETIRED_STAMP })]), null],
    ["the row's companyId is another company: null", pmFor([pmRow(1, { companyId: 2 })]), null],
    ["the PM account is not active: null", pmFor([pmRow(1, { projectManagerAccountId: PM_OFF.id })]), null],
    ["the PM account is of another company: null", pmFor([pmRow(1, { projectManagerAccountId: PM_ABROAD.id })]), null],
  ]) check(`P1 crmPmForClosing (month 2026-06 unless named): ${label}`, want, got);

  console.log("== P2 crmRetireDeliveryRow");
  const retireFn = fn(core, "crmRetireDeliveryRow");
  const NOW8 = "2026-09-25T10:00:00.000Z";
  const liveRow = crmRow(RA.GONE, EA.GONE, "Harness Gone Project Client", 7103, T.SETUP, PA.GONE, { generatedPeriods: [{ period: "2026-08", taskIds: [501, 502] }] });
  const retireOf = (row, projectState) => (retireFn
    ? safe(() => retireFn({ row, projectState, byAccountId: 1, reason: "Harness reason", now: NOW8 })) : "crmRetireDeliveryRow not exported");
  const codeOf = (d) => (d && typeof d === "object" ? (d.ok === true ? "ok" : d.ok === false ? d.code : J(d)) : d);
  check("P2 the refusals: not a CRM row, already retired, project present (not stale), project unreadable; an archived project (its state alone) retires",
    ["NOT_A_CRM_ROW", "ROW_ALREADY_RETIRED", "ROW_NOT_STALE", "PROJECT_UNREADABLE", "ok"],
    [codeOf(retireOf(legacyRow(), { state: "missing", projectId: 9960 })), codeOf(retireOf({ ...liveRow, retired: RETIRED_STAMP }, { state: "missing", projectId: PA.GONE })),
      codeOf(retireOf(liveRow, { state: "present", projectId: PA.GONE })), codeOf(retireOf(liveRow, { state: "unreadable", projectId: PA.GONE, detail: "Harness detail" })),
      codeOf(retireOf(liveRow, "archived"))]);
  const liveBefore = J(liveRow);
  const done2 = retireOf(liveRow, { state: "missing", projectId: PA.GONE });
  const { status: _statusAfter, retired: stamp2, ...rest2 } = done2 && typeof done2 === "object" && done2.row ? done2.row : {};
  const { status: _statusBefore, ...rest0 } = liveRow;
  check("P2 a success (project missing): ok; status completed; the retired stamp; every other key unchanged; the input row not changed",
    { ok: true, status: "completed", retired: canon({ at: NOW8, byAccountId: 1, reason: "Harness reason", statusBefore: "active", projectId: PA.GONE, projectState: "missing" }),
      others: canon(rest0), input: "unchanged" },
    { ok: done2?.ok ?? codeOf(done2), status: done2?.row?.status ?? null, retired: canon(stamp2 ?? null), others: canon(rest2), input: J(liveRow) === liveBefore ? "unchanged" : "changed" });

  console.log("== P3 crmFiguresInput");
  const figuresInput = fn(reports, "crmFiguresInput");
  const P3 = [{ kind: "client", id: 1, companyId: 1 }, { kind: "client", id: 2, companyId: 1, excludeFromFigures: true },
    { kind: "opportunity", id: 21, companyId: 1, clientId: 1 }, { kind: "opportunity", id: 22, companyId: 1, clientId: 2 },
    { kind: "engagement", id: 31, companyId: 1, clientId: 1 }, { kind: "engagement", id: 32, companyId: 1, clientId: 2 }];
  const p3Before = J(P3);
  const out3 = figuresInput ? safe(() => figuresInput(P3)) : "crmFiguresInput not exported";
  check("P3 a marked client leaves with its opportunity and engagement; the rest are kept, the same objects; the input unchanged",
    "ids=1,21,31 same=true input=unchanged",
    Array.isArray(out3) ? `ids=${out3.map((r) => r.id).join(",")} same=${out3.every((r) => P3.includes(r))} input=${J(P3) === p3Before ? "unchanged" : "changed"}` : out3);
  const P3b = P3.map((r) => (r.id === 2 ? { ...r, excludeFromFigures: false } : r));
  const out3b = figuresInput ? safe(() => figuresInput(P3b)) : "crmFiguresInput not exported";
  check("P3 nothing marked (false on one client, no key on the other): every record kept",
    "ids=1,2,21,22,31,32", Array.isArray(out3b) ? `ids=${out3b.map((r) => r.id).join(",")}` : out3b);

  console.log("== P4 crmDeliveryProjectState against the mock");
  const stateFn = fn(core, "crmDeliveryProjectState");
  const m4 = mock.rpc;
  const states4 = [];
  for (const id of [PA.PRESENT, PA.GONE, PB.ARCHIVED, UNREADABLE_PROJECT]) {
    const s = stateFn ? await asyncSafe(() => stateFn({ odoo: mockReader, projectId: id })) : "crmDeliveryProjectState not exported";
    states4.push(s && typeof s === "object" ? `${s.projectId}:${s.state}${s.state === "unreadable" ? `(detail=${typeof s.detail === "string" && s.detail ? "set" : "none"})` : ""}` : String(s));
  }
  check("P4 present (active), missing (not returned), archived (inactive), unreadable (the read threw; a detail is given)",
    `${PA.PRESENT}:present ${PA.GONE}:missing ${PB.ARCHIVED}:archived ${UNREADABLE_PROJECT}:unreadable(detail=set)`, states4.join(" "));
  check("P4 ...each sends exactly ONE Odoo call: a read of project.project [[id]], fields [id, active], active_test off",
    [PA.PRESENT, PA.GONE, PB.ARCHIVED, UNREADABLE_PROJECT].map((id) => `project.project.read ${J([[id]])} fields=${J(["id", "active"])} active_test=false`),
    callsAfter(m4).map(projectReadWord));

  // ══ boot A: CRM_HANDOVER_ODOO_WRITES unset ═════════════════════════════════════════════════════
  const DATA_A = path.join(SCRATCH, "data-a");
  writeCommon(DATA_A);
  const SEED_A = [
    clientRec(CA.KEEP, "Harness Keep Client"), clientRec(CA.LEFT, "Harness Left Client"),
    clientRec(CA.GONE, "Harness Gone Project Client", 7103), clientRec(CA.PRESENT, "Harness Present Project Client", 7104),
    wonDeal(OA.KEEP, CA.KEEP, 1000), wonDeal(OA.LEFT, CA.LEFT, 4000),
    // The two deals' engagements, signed in the window (the revenue mix: new clients).
    engagementRec(EA.KEEP, CA.KEEP, T.SETUP, ONE_SALE(1000), { end: END }, { opportunityId: OA.KEEP, signedAt: iso(20), workStartedAt: iso(22),
      workStartedByAccountId: BY.se.id, createdAt: iso(22), updatedAt: iso(20) }),
    engagementRec(EA.LEFT, CA.LEFT, T.SETUP, ONE_SALE(4000), { end: END }, { opportunityId: OA.LEFT, signedAt: iso(20), workStartedAt: iso(22),
      workStartedByAccountId: BY.se.id, createdAt: iso(22), updatedAt: iso(20) }),
    // Two delivered one-offs (signed long ago, outside the window): rows 70 (project gone) and 71 (project present).
    engagementRec(EA.GONE, CA.GONE, T.SETUP, ONE_SALE(20000), { end: END }, { handover: createdHandover(RA.GONE, PA.GONE, 7103) }),
    engagementRec(EA.PRESENT, CA.PRESENT, T.SETUP, ONE_SALE(20000), { end: END }, { handover: createdHandover(RA.PRESENT, PA.PRESENT, 7104) }),
    // Row 3b: a failed handover that inserted row 72; a done handover that names another row, pointed at by row 73.
    clientRec(CA.FAILED, "Harness Failed Handover Client", 7105), clientRec(CA.OTHER, "Harness Other Row Client", 7106),
    engagementRec(EA.FAILED, CA.FAILED, T.SETUP, ONE_SALE(20000), { end: END }, { handover: { ...createdHandover(RA.FAILED, PA.FAILED, 7105), state: "failed" } }),
    engagementRec(EA.OTHER, CA.OTHER, T.SETUP, ONE_SALE(20000), { end: END }, { handover: createdHandover(ROW_NOT_NAMED, PA.OTHER, 7106) }),
  ];
  fs.writeFileSync(path.join(DATA_A, "crm-records.json"), JSON.stringify(SEED_A, null, 1));
  fs.writeFileSync(path.join(DATA_A, "crm-sequence.json"), JSON.stringify({ highWater: SEED_HIGH_A }));
  fs.writeFileSync(path.join(DATA_A, "engagements.json"), JSON.stringify([legacyRow(),
    crmRow(RA.GONE, EA.GONE, "Harness Gone Project Client", 7103, T.SETUP, PA.GONE),
    crmRow(RA.PRESENT, EA.PRESENT, "Harness Present Project Client", 7104, T.SETUP, PA.PRESENT),
    crmRow(RA.FAILED, EA.FAILED, "Harness Failed Handover Client", 7105, T.SETUP, PA.FAILED),
    crmRow(RA.OTHER, EA.OTHER, "Harness Other Row Client", 7106, T.SETUP, PA.OTHER)], null, 2));

  console.log("== boot A (CRM_HANDOVER_ODOO_WRITES unset, its own DATA_DIR)");
  const bootA = mock.rpc;   // before the boot: row 6 covers the whole boot, start-up included
  await boot("A", PORTS.A, DATA_A, false);

  console.log("== 1 the boot lines");
  check("1 the seeded store loads", `[crm] store=ready records=${SEED_A.length} highWater=${SEED_HIGH_A}`, await logLine("[crm] store="));
  check("1 the switch line says writes=off", `[crm] handover Odoo writes=off (CRM_HANDOVER_ODOO_WRITES is not exactly "on")`, await logLine("[crm] handover Odoo writes="));

  console.log("== 2 left out of figures");
  const g2a = await call("se", "GET", REPORTS);
  check("2 G6 (se) before: 200; the revenue mix counts both new clients' deals (1,000 + 4,000 LE); the funnel both deals", `200 ${BOTH}`, `${g2a.status} ${figuresWord(g2a.json)}`);
  const v2 = versionOf(CA.LEFT); const audit2 = auditAll().length;
  const p2 = await call("admin", "PATCH", CLIENT(CA.LEFT), { version: v2, excludeFromFigures: true });
  const d2 = recById(CA.LEFT);
  check("2 PATCH (admin) client 2 { excludeFromFigures: true }: 200; the answer and the record on disk are marked; version +1",
    `200 answer=true disk=true version=${v2 + 1}`, `${p2.status} answer=${J(p2.json?.client?.excludeFromFigures)} disk=${J(d2?.excludeFromFigures)} version=${d2?.version}`);
  const new2 = await eventually(() => auditAll().slice(audit2), (v) => v.length >= 1);
  const e2 = new2.find((e) => e?.category === "crm" && Number(e?.facts?.recordId) === CA.LEFT) || null;
  check("2 ...one audit entry, category crm, by the Administrator, naming the client, the changed field and the new value",
    `entries=1 recordId=${CA.LEFT} by=1 changed=["excludeFromFigures"] excludeFromFigures=true`,
    `entries=${new2.length} recordId=${e2?.facts?.recordId} by=${e2?.actorAccountId} changed=${J(e2?.facts?.changed)} excludeFromFigures=${J(e2?.facts?.excludeFromFigures)}`);
  // Row 9's first store: a client carrying excludeFromFigures true, as the server wrote it.
  const storeMarked = readJson(fileOf("crm-records.json")); const highMarked = seqHigh();
  const g2b = await call("se", "GET", REPORTS);
  check("2 G6 (se) after: the marked client's deal is gone from the revenue mix (count and amount) and the funnel; the other client's deal still counts",
    `200 ${KEEP_ONLY}`, `${g2b.status} ${figuresWord(g2b.json)}`);
  const v2c = versionOf(CA.KEEP); const audit2c = auditAll().length;
  const p2c = await call("se", "PATCH", CLIENT(CA.KEEP), { version: v2c, excludeFromFigures: true });
  check("2 PATCH (se, not the Administrator) carrying excludeFromFigures: 400 FIELD_NOT_EDITABLE; nothing written",
    `400 FIELD_NOT_EDITABLE version=${v2c} marked=false audit=0`,
    `${ans(p2c)} version=${versionOf(CA.KEEP)} marked=${recById(CA.KEEP)?.excludeFromFigures === true} audit=${auditAll().length - audit2c}`);
  const p2d = await call("admin", "PATCH", CLIENT(CA.LEFT), { version: versionOf(CA.LEFT), excludeFromFigures: false });
  const g2d = await call("se", "GET", REPORTS);
  check("2 PATCH (admin) { excludeFromFigures: false }: 200; G6 counts the client's deal again (the mix and the funnel as before)",
    `200 answer=false disk=false | 200 ${BOTH}`,
    `${p2d.status} answer=${J(p2d.json?.client?.excludeFromFigures)} disk=${J(recById(CA.LEFT)?.excludeFromFigures)} | ${g2d.status} ${figuresWord(g2d.json)}`);

  console.log("== 3 retire a stale delivery row (writes off)");
  const REASON = "Harness reason: the project was removed in Odoo.";
  const text3 = deliveryText(); const m3 = mock.rpc;
  const r3a = await call("se", "POST", RETIRE(RA.GONE), { reason: REASON });
  check("3 retire row 70 (se: holds crmFull, not the Administrator): 403 CAPABILITY_DISABLED; no Odoo call; engagements.json byte-identical",
    "403 CAPABILITY_DISABLED calls=0 unchanged", `${ans(r3a)} calls=${callsAfter(m3).length} ${sameText(text3, deliveryText())}`);
  const rowsBefore = deliveryRows(); const row70Before = deliveryRow(RA.GONE);
  const crm3 = recById(EA.GONE); const audit3 = auditAll().length; const m3b = mock.rpc;
  const r3b = await call("admin", "POST", RETIRE(RA.GONE), { reason: REASON });
  check("3 retire row 70 (admin; its project is gone): 200; the answer names the row completed and retired, and the check recorded",
    `200 ${J(canon({ ok: true, row: { id: RA.GONE, status: "completed", retired: true, projectId: PA.GONE }, deliveryCheckRecorded: true }))}`,
    `${r3b.status} ${J(canon(r3b.json))}`);
  check("3 ...its Odoo calls: one read of the row's project (allowed with writes off); no write",
    `reads=project.project.read ${J([[PA.GONE]])} fields=${J(["id", "active"])} active_test=false writes=0`,
    `reads=${projectReadsAfter(m3b).map(projectReadWord).join(" ; ")} writes=${writesAfter(m3b).length}`);
  const row70 = deliveryRow(RA.GONE);
  const { status: _s70, retired: stamp70, ...rest70 } = row70 || {};
  const { status: _s70b, ...rest70b } = row70Before || {};
  check("3 ...row 70 on disk: completed, with the retired stamp (the Administrator, the reason, active before, the project, missing)",
    `completed ${J(canon({ byAccountId: 1, reason: REASON, statusBefore: "active", projectId: PA.GONE, projectState: "missing" }))} at=set`,
    `${row70?.status} ${J(canon(stamp70 ? { byAccountId: stamp70.byAccountId, reason: stamp70.reason, statusBefore: stamp70.statusBefore, projectId: stamp70.projectId, projectState: stamp70.projectState } : null))} at=${typeof stamp70?.at === "string" && !Number.isNaN(Date.parse(stamp70.at)) ? "set" : J(stamp70?.at)}`);
  check("3 ...every other key of row 70 unchanged; every other row byte-identical as JSON; no row added or removed",
    `keys=unchanged others=unchanged rows=${rowsBefore.length}`,
    `keys=${J(canon(rest70)) === J(canon(rest70b)) ? "unchanged" : "changed"} others=${rowsBefore.filter((r) => Number(r?.id) !== RA.GONE)
      .every((r) => J(r) === J(deliveryRow(Number(r.id)))) ? "unchanged" : "changed"} rows=${deliveryRows().length}`);
  const RETIRE_MESSAGE = `retired CRM delivery row #${RA.GONE} (Odoo project ${PA.GONE} missing)`;
  const new3 = await eventually(() => auditAll().slice(audit3), (v) => v.some((e) => e?.message === RETIRE_MESSAGE));
  const e3 = new3.find((e) => e?.message === RETIRE_MESSAGE) || null;
  check("3 ...one audit entry for the retire, category crm, by the Administrator, with its facts",
    `count=1 crm by=1 ${J(canon({ engagementId: RA.GONE, crmEngagementId: EA.GONE, statusBefore: "active", statusAfter: "completed", projectId: PA.GONE, projectState: "missing" }))}`,
    `count=${new3.filter((e) => e?.message === RETIRE_MESSAGE).length} ${e3?.category} by=${e3?.actorAccountId} ${J(canon(e3?.facts ?? null))}`);
  const crm3After = recById(EA.GONE);
  const { deliveryCheck: check3, ...handover3 } = crm3After?.handover || {};
  check("3 ...handover.deliveryCheck RETIRED on CRM engagement 33 (the project, the row, a time); the rest of its handover and its version unchanged",
    `code=RETIRED projectId=${PA.GONE} deliveryEngagementId=${RA.GONE} at=set handover=unchanged version=${crm3?.version}`,
    `code=${check3?.code} projectId=${check3?.projectId} deliveryEngagementId=${check3?.deliveryEngagementId} at=${typeof check3?.at === "string" && !Number.isNaN(Date.parse(check3.at)) ? "set" : J(check3?.at)} handover=${J(canon(handover3)) === J(canon(crm3?.handover ?? null)) ? "unchanged" : "changed"} version=${crm3After?.version}`);
  const text3c = deliveryText(); const m3c = mock.rpc;
  const r3c = await call("admin", "POST", RETIRE(RA.GONE), { reason: REASON });
  check("3 retire row 70 again: 409 ROW_ALREADY_RETIRED; no Odoo call; engagements.json byte-identical",
    "409 ROW_ALREADY_RETIRED calls=0 unchanged", `${ans(r3c)} calls=${callsAfter(m3c).length} ${sameText(text3c, deliveryText())}`);
  const m3d = mock.rpc;
  const r3d = await call("admin", "POST", RETIRE(RA.PRESENT), { reason: REASON });
  check("3 retire row 71 (its project is present): 409 ROW_NOT_STALE after one read of project 9972; engagements.json byte-identical",
    `409 ROW_NOT_STALE reads=project.project.read ${J([[PA.PRESENT]])} fields=${J(["id", "active"])} active_test=false unchanged`,
    `${ans(r3d)} reads=${projectReadsAfter(m3d).map(projectReadWord).join(" ; ")} ${sameText(text3c, deliveryText())}`);

  console.log("== 3b retire: only the delivery row of a finished handover (review fix)");
  for (const [label, rowId] of [
    [`row ${RA.FAILED} (its CRM engagement ${EA.FAILED}'s handover failed; project gone)`, RA.FAILED],
    [`row ${RA.OTHER} (its CRM engagement ${EA.OTHER}'s done handover names row ${ROW_NOT_NAMED}; project gone)`, RA.OTHER],
  ]) {
    const text3e = deliveryText(); const crmText3e = readText(fileOf("crm-records.json")); const audit3e = auditAll().length; const m3e = mock.rpc;
    const r3e = await call("admin", "POST", RETIRE(rowId), { reason: REASON });
    check(`3b retire ${label}: 409 HANDOVER_NOT_DONE with its message; no Odoo call; engagements.json and crm-records.json byte-identical; no audit entry`,
      `409 HANDOVER_NOT_DONE text=${J(VOCAB.CRM_ERRORS?.HANDOVER_NOT_DONE ?? null)} calls=0 unchanged unchanged audit=0`,
      `${ans(r3e)} text=${J(r3e.json?.error ?? null)} calls=${callsAfter(m3e).length} ${sameText(text3e, deliveryText())} ${sameText(crmText3e, readText(fileOf("crm-records.json")))} audit=${auditAll().length - audit3e}`);
  }

  console.log("== 4 the done list");
  const q4 = await call("admin", "GET", QUEUE);
  const done4 = Array.isArray(q4.json?.done) ? q4.json.done : [];
  const item = (id) => done4.find((d) => d?.id === id) || null;
  const itemWord = (d) => (d ? `check=${d.deliveryCheck ? d.deliveryCheck.code : J(d.deliveryCheck)} row=${J(canon(d.deliveryRow ?? null))}` : "not listed");
  check("4 the queue's done items (admin, company 1, includeDone): 33 carries the RETIRED check and its retired row; 34 no check and its active row",
    `200 | 33 check=RETIRED row=${J(canon({ id: RA.GONE, status: "completed", retired: true, projectId: PA.GONE }))} | 34 check=null row=${J(canon({ id: RA.PRESENT, status: "active", retired: false, projectId: PA.PRESENT }))}`,
    `${q4.status} | 33 ${itemWord(item(EA.GONE))} | 34 ${itemWord(item(EA.PRESENT))}`);

  console.log("== 5 ticket 1894: a service's two CRM fields, saved together");
  const svc = (r) => (Array.isArray(r.json?.services) ? r.json.services.find((s) => s?.id === T.BLANK) : null);
  const fields = (s) => (s ? `${s.family}/${s.suggestedType}` : "not listed");
  const g5a = await call("admin", "GET", SERVICES);
  const p5 = await call("admin", "PATCH", `${SERVICES}/${T.BLANK}`, { family: "payroll", suggestedType: "recurring" });
  const g5b = await call("admin", "GET", SERVICES);
  const disk5 = listOf(fileOf("service-templates.json")).find((t) => t?.id === T.BLANK)?.crm;
  check("5 a template with no CRM fields stored: PATCH both (admin) 200 with both; the services list read again returns both; the file stores both",
    "before=null/null | 200 payroll/recurring | 200 payroll/recurring | disk payroll/recurring",
    `before=${fields(svc(g5a))} | ${p5.status} ${fields(p5.json?.service)} | ${g5b.status} ${fields(svc(g5b))} | disk ${disk5 ? `${disk5.family}/${disk5.suggestedType}` : "absent"}`);

  console.log("== 6 no Odoo write in boot A");
  const writes6 = writesAfter(bootA);
  check("6 no Odoo write (any object method that is not a read) reached the mock during boot A", "none", writes6.length ? writes6.map(callWord).join(",") : "none");
  const storeFinalA = readJson(fileOf("crm-records.json")); const highFinalA = seqHigh();
  await stop();

  // ══ boot B: CRM_HANDOVER_ODOO_WRITES=on ════════════════════════════════════════════════════════
  const DATA_B = path.join(SCRATCH, "data-b");
  writeCommon(DATA_B);
  const SEED_B = [
    clientRec(CB.MISSING, "Harness Missing Project Client", 7201), clientRec(CB.ARCHIVED, "Harness Archived Project Client", 7202),
    // A delivered retainer (its row 80's project no longer exists) and a delivered one-off (row 81's project is archived).
    engagementRec(EB.MISSING, CB.MISSING, T.VAT, REC_SALE(1000), { start: ymAdd(THIS_MONTH, -1), months: 12 },
      { handover: createdHandover(RB.MISSING, PB.MISSING, 7201) }),
    engagementRec(EB.ARCHIVED, CB.ARCHIVED, T.SETUP, ONE_SALE(20000), { end: END }, { handover: createdHandover(RB.ARCHIVED, PB.ARCHIVED, 7202) }),
    // Row 8b: a done handover that names another row (row 82 points at it), and one whose row 83 is of company 2.
    clientRec(CB.STRAY, "Harness Stray Row Client", 7203), clientRec(CB.ABROAD, "Harness Other Company Row Client", 7204),
    engagementRec(EB.STRAY, CB.STRAY, T.SETUP, ONE_SALE(20000), { end: END }, { handover: createdHandover(ROW_NOT_NAMED, PB.STRAY, 7203) }),
    engagementRec(EB.ABROAD, CB.ABROAD, T.SETUP, ONE_SALE(20000), { end: END }, { handover: createdHandover(RB.ABROAD, PB.ABROAD, 7204) }),
  ];
  fs.writeFileSync(path.join(DATA_B, "crm-records.json"), JSON.stringify(SEED_B, null, 1));
  fs.writeFileSync(path.join(DATA_B, "crm-sequence.json"), JSON.stringify({ highWater: SEED_HIGH_B }));
  fs.writeFileSync(path.join(DATA_B, "engagements.json"), JSON.stringify([legacyRow(),
    crmRow(RB.MISSING, EB.MISSING, "Harness Missing Project Client", 7201, T.VAT, PB.MISSING,
      { type: "recurring", termStart: ymAdd(THIS_MONTH, -1), durationMonths: 12, ongoing: false, startDate: undefined, endDate: undefined }),
    crmRow(RB.ARCHIVED, EB.ARCHIVED, "Harness Archived Project Client", 7202, T.SETUP, PB.ARCHIVED),
    crmRow(RB.STRAY, EB.STRAY, "Harness Stray Row Client", 7203, T.SETUP, PB.STRAY),
    crmRow(RB.ABROAD, EB.ABROAD, "Harness Other Company Row Client", 7204, T.SETUP, PB.ABROAD, { companyId: 2 })], null, 2));

  console.log("== boot B (CRM_HANDOVER_ODOO_WRITES=on, its own DATA_DIR)");
  await boot("B", PORTS.B, DATA_B, true);

  console.log("== 7 the boot lines");
  check("7 the seeded store loads; the switch line says writes=on",
    `[crm] store=ready records=${SEED_B.length} highWater=${SEED_HIGH_B} | [crm] handover Odoo writes=on`,
    `${await logLine("[crm] store=")} | ${await logLine("[crm] handover Odoo writes=")}`);
  await logLine("[odoo-write-gate]");
  const gateLines = server.logs.split(/\r?\n/).filter((l) => l.includes("[odoo-write-gate]"));
  check("7 ...exactly one [odoo-write-gate] line, and the environment gate PERMITS writes (so the stops below are the CRM's own)",
    "lines=1 PERMITTED", `lines=${gateLines.length} ${/verdict=PERMITTED/.test(gateLines[0] || "") ? "PERMITTED" : "not permitted"}`);

  console.log("== 8 /materialize on a stale CRM delivery row");
  for (const [label, rowId, crmId, projectId, code, checkCode] of [
    ["row 80 (active; the mock does not return its project)", RB.MISSING, EB.MISSING, PB.MISSING, "DELIVERY_PROJECT_MISSING", "PROJECT_MISSING"],
    ["row 81 (active; its project is archived)", RB.ARCHIVED, EB.ARCHIVED, PB.ARCHIVED, "DELIVERY_PROJECT_ARCHIVED", "PROJECT_ARCHIVED"],
  ]) {
    const text8 = deliveryText(); const crm8 = recById(crmId); const m8 = mock.rpc;
    const r8 = await call("admin", "POST", MATERIALIZE(rowId), {});
    check(`8 /materialize (admin) ${label}: 409 ${code}, with its message`, `409 ${code} text=${J(VOCAB.CRM_ERRORS?.[code] ?? null)}`, `${ans(r8)} text=${J(r8.json?.error ?? null)}`);
    check("8 ...the project was read (one read of it) and ZERO Odoo write calls; engagements.json byte-identical",
      `reads=project.project.read ${J([[projectId]])} fields=${J(["id", "active"])} active_test=false writes=0 unchanged`,
      `reads=${projectReadsAfter(m8).map(projectReadWord).join(" ; ")} writes=${writesAfter(m8).length}${writesAfter(m8).length ? ` (${writesAfter(m8).map(callWord).join(",")})` : ""} ${sameText(text8, deliveryText())}`);
    const after8 = await eventually(() => recById(crmId), (v) => Boolean(v?.handover?.deliveryCheck));
    const { deliveryCheck: dc8, ...handover8 } = after8?.handover || {};
    check(`8 ...handover.deliveryCheck ${checkCode} recorded on CRM engagement ${crmId} (the project, the row, a time); the rest of its handover and its version unchanged`,
      `code=${checkCode} projectId=${projectId} deliveryEngagementId=${rowId} at=set handover=unchanged version=${crm8?.version}`,
      `code=${dc8?.code} projectId=${dc8?.projectId} deliveryEngagementId=${dc8?.deliveryEngagementId} at=${typeof dc8?.at === "string" && !Number.isNaN(Date.parse(dc8.at)) ? "set" : J(dc8?.at)} handover=${J(canon(handover8)) === J(canon(crm8?.handover ?? null)) ? "unchanged" : "changed"} version=${after8?.version}`);
  }

  // 8b and 8c (review fixes): the same 409 each time; what differs is only whether the CRM store is written.
  const staleCall = async (rowId) => {
    const text = deliveryText(); const crmText = readText(fileOf("crm-records.json")); const audit = auditAll().length; const m = mock.rpc;
    const r = await call("admin", "POST", MATERIALIZE(rowId), {});
    await sleep(300);   // a write the answer did not wait for would land by now
    return `${ans(r)} reads=${projectReadsAfter(m).length} writes=${writesAfter(m).length} delivery=${sameText(text, deliveryText())}`
      + ` crm=${sameText(crmText, readText(fileOf("crm-records.json")))} audit=${auditAll().length - audit}`;
  };
  console.log("== 8b /materialize on a stale row that its CRM engagement does not name records nothing");
  for (const [label, rowId, crmId] of [
    [`row ${RB.STRAY} (its CRM engagement ${EB.STRAY}'s handover names row ${ROW_NOT_NAMED})`, RB.STRAY, EB.STRAY],
    [`row ${RB.ABROAD} (company 2; its CRM engagement ${EB.ABROAD}, which names it, is of company 1)`, RB.ABROAD, EB.ABROAD],
  ]) {
    const got = await staleCall(rowId);
    check(`8b /materialize (admin) ${label}: still 409 DELIVERY_PROJECT_MISSING after one read; no Odoo write; crm-records.json byte-identical; no audit entry; no deliveryCheck`,
      "409 DELIVERY_PROJECT_MISSING reads=1 writes=0 delivery=unchanged crm=unchanged audit=0 check=null",
      `${got} check=${J(recById(crmId)?.handover?.deliveryCheck ?? null)}`);
  }
  console.log("== 8c /materialize again on row 80: the same check is not saved or audited again");
  const dc8c = recById(EB.MISSING)?.handover?.deliveryCheck ?? null;
  check(`8c /materialize (admin) row ${RB.MISSING} a second time (its PROJECT_MISSING check is stored): the same 409 after one read; no Odoo write; crm-records.json byte-identical (the stored check and its time kept); no audit entry`,
    `409 DELIVERY_PROJECT_MISSING reads=1 writes=0 delivery=unchanged crm=unchanged audit=0 stored=${dc8c ? dc8c.code : "none"}`,
    `${await staleCall(RB.MISSING)} stored=${J(recById(EB.MISSING)?.handover?.deliveryCheck) === J(dc8c) && dc8c ? dc8c.code : "changed"}`);
  const storeFinalB = readJson(fileOf("crm-records.json")); const highFinalB = seqHigh();
  await stop();

  // ══ boot C (ticket 1900): the CRM store cannot be read ═══════════════════════════════════════════
  const DATA_C = path.join(SCRATCH, "data-c");
  fs.cpSync(DATA_B, DATA_C, { recursive: true });
  fs.writeFileSync(path.join(DATA_C, "crm-records.json"), "{ not json");
  console.log("== boot C (crm-records.json unreadable)");
  await boot("C", PORTS.C, DATA_C, true, "[crm] store=unavailable (CRM_STORE_UNAVAILABLE");
  console.log("== 10 the retire while the CRM store cannot be read (ticket 1900)");
  {
    const text10 = deliveryText(); const m10 = mock.rpc;
    const r10 = await call("admin", "POST", RETIRE(RB.MISSING), { reason: "Harness reason" });
    const other10 = await call("admin", "GET", "/integrations/crm/clients?companyId=1");
    check("10 retire (admin) with the CRM store unreadable: 409 CRM_STORE_UNAVAILABLE with its message; no Odoo call; engagements.json byte-identical; GET /clients still 503 with the same code",
      "409 CRM_STORE_UNAVAILABLE names the unreadable data file calls=0 unchanged | 503 CRM_STORE_UNAVAILABLE",
      `${ans(r10)} ${/^The CRM is switched off: its data file could not be read\./.test(String(r10.json?.error || "")) ? "names the unreadable data file" : `text=${J(r10.json?.error ?? null)}`}`
        + ` calls=${callsAfter(m10).length} ${sameText(text10, deliveryText())} | ${ans(other10)}`);
  }
  await stop();

  // ══ 9: the rollback rule ══════════════════════════════════════════════════════════════════════
  console.log(`== 9 the rollback rule (${ROLLBACK_COMMIT})`);
  const verdict = (validate, store, high) => (typeof validate !== "function" ? "not exported"
    : store === undefined ? "no store" : safe(() => { const r = validate(store, Number.isSafeInteger(high) ? high : null); return r?.ok === true ? "ok" : r?.ok === false ? `refused (${r.reason})` : `answer ${J(r).slice(0, 60)}`; }));
  let base = null; let baseWhy = null;
  try {
    const root = path.join(SCRATCH, `rollback-${ROLLBACK_COMMIT}`);
    extractAt(ROLLBACK_COMMIT, "server/crm-core.mjs", root);
    base = await importFrom(root, "server/crm-core.mjs");
  } catch (e) { baseWhy = `the ${ROLLBACK_COMMIT} crm-core.mjs could not be taken or imported: ${String(e?.message || e).split("\n")[0].slice(0, 120)}`; }
  const marked9 = Array.isArray(storeMarked) ? storeMarked.find((r) => r?.kind === "client" && r.id === CA.LEFT)?.excludeFromFigures : undefined;
  check(`9 the ${ROLLBACK_COMMIT} validateCrmRecords accepts: the store with client 2 marked (excludeFromFigures true), boot A's final store, boot B's final store (handover.deliveryCheck added)`,
    "marked=true store=ok | A=ok | B=ok",
    base ? `marked=${J(marked9)} store=${verdict(base.validateCrmRecords, storeMarked, highMarked)} | A=${verdict(base.validateCrmRecords, storeFinalA, highFinalA)} | B=${verdict(base.validateCrmRecords, storeFinalB, highFinalB)}` : baseWhy);

  const failed = rows.filter((ok) => !ok).length;
  console.log(`APP=${APP}  mock=:${PORTS.MOCK}  boots=:${PORTS.A},:${PORTS.B},:${PORTS.C}`);
  console.log(`crm-r8: ${rows.length - failed}/${rows.length} passed`);
  exitCode = failed ? 1 : 0;
} catch (e) {
  console.error(`${e instanceof CouldNotLook ? "COULD NOT LOOK" : "HARNESS ERROR"}: ${e?.stack && !(e instanceof CouldNotLook) ? e.stack : e?.message || e}`);
  exitCode = 2;
} finally {
  try { if (server && !server.exited) server.proc.kill(); } catch {}
  try { mockServer.close(); } catch {}
  await sleep(300);
  try { fs.rmSync(SCRATCH, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {}
  process.exit(exitCode);
}
