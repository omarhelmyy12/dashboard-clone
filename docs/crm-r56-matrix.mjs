// NEW CRM, ROUNDS 5 AND 6 — the main-path matrix (fast track: the main path of each new feature, nothing more).
//
// Renewals (review, propose, renew as a new chained term, lapse), the renewal settings in their own file, Today,
// Reports and the Dubai section of Reports, driven through the real server/index.js of the tree under test against
// a scratch DATA_DIR. Rounds 5 and 6 are local state only, so the loopback Odoo mock owned by this file is STRICT:
// it answers every JSON-RPC request with an empty result and LOGS each one, and rows 2-14 must send it none at all.
// No .env is read (dotenv points at a path that does not exist), the company-pair variable names are built from
// parts, every person, client and service is synthetic, and every email is @crm-r56.example.test. Labels are named
// only as L.<key>.
//
// Rows (boot 1 with CRM_ROLLOUT=all and no renewal settings file; boots 2 and 3 on the same DATA_DIR):
//   1   the boot lines: the store, the settings line unchanged, the renewal settings at their defaults
//   2   G9 (read): the Administrator gets the defaults; a scoped CRM executive is refused by the staff read scope
//   3   route 18 (PUT): the Administrator saves; the file on disk, one audit entry with no recordId, crm-settings.json
//       untouched; a CRM executive gets the Settings refusal
//   4   Sign with no noticeDays stores the default notice from the renewal settings
//   5   G4: a due term's renewal keys (stage, suggestion, floor, next term, notice opens, days to end); the summary;
//       no legacy delivery row, no other company
//   6   route 14 (review): below the floor a note is required; saved with the floor in force; the refusals
//   7   route 15 (propose), twice; route 16 before any proposal is refused
//   8   route 16 (renew): the next term is a new record chained to the old one, in one write
//   9   route 16 and (9b) route 17 while the stored handover is in progress: refused, nothing changed
//   10  route 17 (lapse): the refusals; an overdue term and, early, a watching term lapse; the client churns
//   11  Start work on a Won deal for the renewed client and service: refused, the next term overlaps
//   12  G5 Today (as the executive): the four figures and the five digest counts
//   13  the rate (route 10): Today and Reports convert AED and name the rate; crm-settings.json stays loadable
//   14  G6 Reports (as the executive): lost and lapsed apart; the mix; the funnel; renewals; services; Dubai
//   15  no Odoo call of any kind in rows 2-14 (the plan's 3-14 plus G9's reads); engagements.json byte-identical
//   16  boot 2: the store and the renewal settings load again; the chain is served
//   17  the rollback rule: (a) this tree's loader accepts the store; (b) the base tree's loader and settings check
//       accept the files (CRM_BASE_APP; SKIP when it is unset, not counted); (c) the four closed lists are unchanged
//   18  boot 3 with a malformed renewal settings file: backed up, unavailable, the PUT refused, the CRM stays on
//   19  pure (the shipped functions, imported, at the fixed day 2026-09-24); since round 8, crmFiguresInput feeding
//       crmReport (a client marked "leave out of figures" leaves the revenue mix and the funnel with its deal)
//   20  text: the round's server modules name no Odoo helper or admin predicate; index.js keeps its 14 admin checks
//
// Run:  node docs/crm-r56-matrix.mjs
// Env:  CRM_APP (app under test; default the repo holding this file); CRM_BASE_APP (a worktree of the base the
//       round rolls back to, a23a03c, for row 17b)
// Exit: 0 every counted row passes · 1 a counted row fails · 2 could not look (setup, a boot, or the fixture
//       sign-in failed). A SKIP is printed and not counted.
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(process.env.CRM_APP || path.join(HERE, ".."));
const BASE_APP = process.env.CRM_BASE_APP ? path.resolve(process.env.CRM_BASE_APP) : null;
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), "crm-r56-"));
const DATA_DIR = path.join(SCRATCH, "data"); const SESSION_DIR = path.join(SCRATCH, "sessions");
// A per-run password: a server this run did not spawn holds no account with it (the identity check in boot()).
const PW = `CrmR56-${crypto.randomBytes(9).toString("hex")}!`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((resolve, reject) => { const s = net.createServer(); s.once("error", reject); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const J = (v) => JSON.stringify(v === undefined ? null : v);
class CouldNotLook extends Error {}

const rows = [];
function check(name, want, got) {
  const w = J(want); const g = J(got); const ok = w === g;
  rows.push(ok); console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  want=${w} got=${g}`}`);
}
// A row that cannot run in this environment: printed, never counted, never changes the exit code.
function skip(name, why) { console.log(`  SKIP  ${name} (${why})`); }

// ── dates: "today" in the CRM's time zone (Q34), from the clock, never from an answer ──────────────────
const NOW = Date.now();
const DAY = 86_400_000;
const iso = (daysAgo) => new Date(NOW - daysAgo * DAY).toISOString();
const TODAY = (() => {
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(new Date(NOW)).map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}`;
  } catch { return new Date(NOW).toISOString().slice(0, 10); }
})();
const shiftDay = (day, days) => new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const ymAdd = (ym, n) => { const [y, m] = String(ym).split("-").map(Number); const d = new Date(Date.UTC(y, (m - 1) + n, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };
const monthEnd = (ym) => shiftDay(`${ymAdd(ym, 1)}-01`, -1);
const termEndOf = (term) => monthEnd(ymAdd(term.start, term.months - 1));
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
// M: the harness's Cairo month. Every margin below is at least one month, so each flag holds on any day of M.
const M = TODAY.slice(0, 7);
const TERM = {
  DUE: { start: ymAdd(M, -10), months: 12 },      // ends at the end of M+1: 29-62 days left, inside a 90-day notice
  OVERDUE: { start: ymAdd(M, -13), months: 12 },  // ended at the end of M-2
  NOW: { start: M, months: 12 },                  // 11 months or more left: watching
  NEAR: { start: ymAdd(M, -8), months: 12 },      // ends at the end of M+3: 89-122 days left (due at 125, not at 60)
  PRIOR: { start: ymAdd(M, -12), months: 12 },    // ended at the end of M-1 (renewed in time)
  OLD: { start: ymAdd(M, -14), months: 12 },      // ended at the end of M-3 (lapsed after it ended)
};

// ── fixture people (emails <key>@crm-r56.example.test) ─────────────────────────────────────────────────
const PEOPLE = [
  { key: "admin", id: 1, name: "Harness Administrator", roleKey: "admin", position: "Administrator" },
  { key: "coo", id: 3, name: "Harness Head of Partnerships", roleKey: "coo", roleTemplateKey: "partnerships_operations", companyId: 1, position: "Head of Partnerships & Operations" },
  // Scoped staff: crm_executive holds full CRM and no firmWideAccess.
  { key: "se", id: 4, name: "Harness Senior Executive", roleKey: "operations", roleTemplateKey: "crm_executive", companyId: 1, position: "Sr. Executive - Strategic Partnerships & Executive Office" },
  { key: "pipe", id: 11, name: "Harness Pipeline Only", roleKey: "operations", roleTemplateKey: "crm_executive", companyId: 1, position: "Sr. Executive - Strategic Partnerships & Executive Office", deny: ["crmFull"] },
  { key: "boe2", id: 14, name: "Harness Business Ops Two", roleKey: "operations", roleTemplateKey: "business_operations", companyId: 2, position: "Business Operations Executive" },
];
const BY = Object.fromEntries(PEOPLE.map((p) => [p.key, p]));
const email = (p) => `${p.key}@crm-r56.example.test`;

// ── the store seed ─────────────────────────────────────────────────────────────────────────────────────
const T = { VAT: `tpl_${"5a".repeat(16)}`, BOOK: `tpl_${"6b".repeat(16)}`, PAY: `tpl_${"7c".repeat(16)}`, SETUP: `tpl_${"8d".repeat(16)}` };
const tpl = (id, name, family, suggestedType) => ({ id, name, builtin: false, archived: false, crm: { family, suggestedType },
  stages: { "Harness Stage": [{ name: "Harness task", requires: "message" }] } });
const TEMPLATES = [tpl(T.VAT, "Harness VAT Filing", "tax", "recurring"), tpl(T.BOOK, "Harness Bookkeeping Service", "bookkeeping", "recurring"),
  tpl(T.PAY, "Harness Payroll Run", "payroll", "recurring"), tpl(T.SETUP, "Harness Company Setup", "corporate", "one_time")];
// Clients 1-15 are company 1 (10-13 tagged Dubai); 16 and 17 are company 2 decoys (17 tagged Dubai).
const C = { ALDER: 1, BIRCH: 2, CEDAR: 3, DELTA: 4, ELM: 5, FIR: 6, GORSE: 7, HEMLOCK: 8, IRONWOOD: 9,
  JUNIPER: 10, KESTREL: 11, LARCH: 12, MANGROVE: 13, NUTMEG: 14, OAKMOSS: 15, PECAN: 16, QUINCE: 17 };
const CLIENTS = [
  [C.ALDER, 1, "Harness Alder Client", false], [C.BIRCH, 1, "Harness Birch Client", false], [C.CEDAR, 1, "Harness Cedar Client", false],
  [C.DELTA, 1, "Harness Delta Client", false], [C.ELM, 1, "Harness Elm Client", false], [C.FIR, 1, "Harness Fir Client", false],
  [C.GORSE, 1, "Harness Gorse Client", false], [C.HEMLOCK, 1, "Harness Hemlock Client", false], [C.IRONWOOD, 1, "Harness Ironwood Client", false],
  [C.JUNIPER, 1, "Harness Juniper Client", true], [C.KESTREL, 1, "Harness Kestrel Client", true], [C.LARCH, 1, "Harness Larch Client", true],
  [C.MANGROVE, 1, "Harness Mangrove Client", true], [C.NUTMEG, 1, "Harness Nutmeg Client", false], [C.OAKMOSS, 1, "Harness Oakmoss Client", false],
  [C.PECAN, 2, "Harness Pecan Client", false], [C.QUINCE, 2, "Harness Quince Client", true],
];
// Engagements (E) and opportunities (O) share the one id space with the clients.
const E = { DUE: 21, OVERDUE: 22, WATCH: 23, NEAR_DUE: 24, NEAR_WATCH: 25, LAPSED: 26, RENEWED: 27, NEXT: 28, BUSY: 29,
  UNSIGNED: 30, DONE: 31, D_AED: 34, D_EGP: 35, D_FORMER: 39, OTHER_CO: 40 };
const O = { STALLED: 32, LOST: 33, D_PROSPECT: 36, SIGN: 37, OVERLAP: 38 };
const SEED_HIGH = 40;
const REC_SALE = (amount, currency = "EGP") => ({ type: "recurring", basis: "per_month", amount, currency });
const ONE_SALE = (amount, currency = "EGP") => ({ type: "one_time", basis: "total", amount, currency });
const LEGACY_NAME = "Harness Legacy Retainer Client";

// ── the loopback Odoo mock (ephemeral port): STRICT, every request logged ─────────────────────────────
// Rounds 5 and 6 make no Odoo call, so nothing here needs a table: every call is answered empty and logged, and a
// row grades the log over its window.
const mock = { rpc: 0, calls: [] };
const mockServer = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => (raw += d));
  req.on("end", () => {
    mock.rpc += 1;
    const entry = { rpc: mock.rpc, path: String(req.url || ""), service: null, method: null, model: null, call: null };
    let payload = { result: true }; let id = 1;
    try {
      const body = JSON.parse(raw || "{}"); id = body.id ?? 1;
      const params = body.params || {};
      entry.service = params.service ?? null; entry.method = params.method ?? null;
      if (params.service === "common") payload = { result: params.method === "version" ? { server_version: "17.0" } : 2 };
      else if (params.service === "object" && params.method === "execute_kw") {
        const [, , , model, method] = params.args || [];
        entry.model = model ?? null; entry.call = method ?? null;
        payload = { result: method === "fields_get" ? {} : method === "search_count" ? 0 : method === "create" ? 8801 + mock.rpc
          : ["write", "unlink", "message_post"].includes(method) ? true : [] };
      }
    } catch { entry.unparsed = true; }
    mock.calls.push(entry);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id, ...payload }));
  });
});
const callsAfter = (rpc) => mock.calls.filter((x) => x.rpc > rpc);
const callWord = (x) => (x.model ? `${x.model}.${x.call}` : `${x.service ?? "?"}.${x.method ?? "?"}${x.path ? ` ${x.path}` : ""}`);

// ── the server ─────────────────────────────────────────────────────────────────────────────────────
// The company-pair variables, spelled in pieces so that neither firm name is a word in this file (leak rule).
const PAIR_ENV = Object.fromEntries([[["KOZ", "MAN"], "1"], [["BENC", "HMARK"], "2"]].map(([parts, id]) => [`UID1723_${parts.join("")}_COMPANY_ID`, id]));
let MOCK_PORT = 0;
let server = null;   // { proc, port, label, logs, exited, code }
let cookies = new Map();
function serverEnv(port) {
  const baseEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(https?|all|no)_proxy$/i.test(k) && k !== "PORT"
    && !/^(CRM_|ODOO_|AZURE_|UID1723_|ADMIN_|AUTO_MONTHLY_)/.test(k)));
  return { ...baseEnv,
    DOTENV_CONFIG_PATH: path.join(SCRATCH, "no-such-dotenv", ".env"), DATA_DIR, SESSION_DIR, API_PORT: String(port),
    NODE_ENV: "development", TMPDIR: SCRATCH, TMP: SCRATCH, TEMP: SCRATCH, NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost",
    ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/crm-r56`), ODOO_DB: "none", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
    ...PAIR_ENV, CRM_ROLLOUT: "all", AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
    APP_BASE_URL: "https://crm-r56.example.test", AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111",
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
async function boot(label) {
  const port = await freePort();
  const proc = spawn(process.execPath, ["server/index.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: serverEnv(port) });
  const h = { proc, port, label, logs: "", exited: false, code: null };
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
  if (/EADDRINUSE/.test(h.logs)) throw new CouldNotLook(`boot ${label}: port ${port} was taken; the server answering is not this run's\n${tail()}`);
  if (!(await cookieFor("admin"))) throw new CouldNotLook(`boot ${label}: the server on :${port} does not hold this run's fixture (the Administrator could not sign in)\n${tail()}`);
  // Every account signs in now, so no sign-in falls inside a graded window.
  for (const p of PEOPLE) if (!(await cookieFor(p.key))) throw new CouldNotLook(`boot ${label}: the fixture account ${p.key} could not sign in\n${tail()}`);
  console.log(`  boot ${label}: :${port} answers with this run's fixture (pid ${proc.pid})`);
}
async function stop() {
  const h = server; server = null;
  if (!h || h.exited) return;
  h.proc.kill();
  for (let i = 0; i < 80 && !h.exited; i += 1) await sleep(125);
  if (!h.exited) throw new CouldNotLook(`the server from boot ${h.label} did not exit`);
}
async function logLine(marker, ms = 3000) {
  const find = () => (server?.logs || "").split(/\r?\n/).find((l) => l.includes(marker));
  for (let t = 0; t < ms && !find(); t += 100) await sleep(100);
  const l = find();
  return l ? l.slice(l.indexOf(marker)).trim() : `(no ${marker} line)`;
}

// ── the stores on disk ─────────────────────────────────────────────────────────────────────────────
const REC = path.join(DATA_DIR, "crm-records.json"); const SEQ = path.join(DATA_DIR, "crm-sequence.json");
const AUDIT = path.join(DATA_DIR, "audit-log.json"); const DELIVERY_FILE = path.join(DATA_DIR, "engagements.json");
const CRM_SETTINGS = path.join(DATA_DIR, "crm-settings.json"); const RENEWAL_SETTINGS = path.join(DATA_DIR, "crm-renewal-settings.json");
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return undefined; } };
const readText = (p) => { try { return fs.readFileSync(p, "utf8"); } catch { return null; } };
const listOf = (p) => { const v = readJson(p); return Array.isArray(v) ? v : []; };
const records = () => listOf(REC);
const recById = (id) => records().find((r) => r && r.id === id) || null;
const seqHigh = () => { const v = readJson(SEQ); return v && Number.isSafeInteger(v.highWater) ? v.highWater : "absent"; };
const crmAudit = () => listOf(AUDIT).filter((e) => e?.category === "crm");
const crmAuditFor = (id) => crmAudit().filter((e) => Number(e?.facts?.recordId) === id).length;
const versionOf = (id) => recById(id)?.version ?? null;   // an INPUT (the version to send), read from disk
const sameText = (before, after) => (before === after ? (before === null ? "unchanged (absent)" : "unchanged") : "changed");
async function eventually(read, ok, ms = 2000) {
  let v = read();
  for (let t = 0; t < ms && !ok(v); t += 100) { await sleep(100); v = read(); }
  return v;
}
function filesUnder(dir) {
  const out = [];
  const walk = (d) => { let list = []; try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of list) { const full = path.join(d, e.name); if (e.isDirectory()) walk(full); else out.push(full); } };
  walk(dir);
  return out;
}

// ── routes and small readers ───────────────────────────────────────────────────────────────────────
const OPPS = "/integrations/crm/opportunities"; const CLIENTS_URL = "/integrations/crm/clients"; const ENGS = "/integrations/crm/engagements";
const RS = "/integrations/crm/renewal-settings"; const TODAY_URL = "/integrations/crm/today"; const REPORTS = "/integrations/crm/reports";
const RATE = "/integrations/crm/exchange-rate";
const opp = (id, tail = "") => `${OPPS}/${id}${tail}`;
const eng = (id, tail = "") => `${ENGS}/${id}${tail}`;
const vals = (v) => (v ? `${v.feeFloorPercent}/${v.suggestedUpliftPercent}/${v.defaultNoticeDays}` : "absent");
const cur = (t) => (t ? `egp=${J(t.egp)} aed=${J(t.aed)}` : "no totals");
const conv = (t) => (t ? `converted=${J(t.converted)} total=${J(t.total)} rate=${J(t.rate)} asOf=${J(t.asOf)}` : "no totals");
const fig = (x) => (x ? `${x.count} ${cur(x.totals)}` : "absent");
const figTotal = (x) => (x ? `${x.count}/${J(x.totals?.total ?? null)}` : "absent");
async function clientStatuses() {
  const r = await call("se", "GET", CLIENTS_URL);
  return r.status === 200 ? new Map((r.json?.clients || []).map((c) => [c.id, c.status])) : `GET clients ${r.status}`;
}
const statusOf = (map, id) => (typeof map === "string" ? map : map.get(id) ?? "not listed");
const importFrom = (root, rel) => import(pathToFileURL(path.join(root, ...rel.split("/"))).href);
const safe = (fn) => { try { return fn(); } catch (e) { return `threw ${String(e?.message || e).slice(0, 80)}`; } };
const byKey = (list, key = "reasonKey") => (Array.isArray(list) ? [...list].sort((a, b) => String(a?.[key]).localeCompare(String(b?.[key])))
  .map((x) => `${x?.[key]}:${x?.count}`).join(",") : "not a list");

let exitCode = 0;
try {
  if (!fs.existsSync(path.join(APP, "server", "index.js"))) throw new CouldNotLook(`no server/index.js under CRM_APP=${APP}`);
  // SAFETY: the server calls dotenv. A .env in the app root could carry a real Odoo host and credentials.
  if (fs.existsSync(path.join(APP, ".env"))) throw new CouldNotLook(`a .env file exists in the app root (${APP}); the server would load it. Move it, then run again.`);
  const core = await importFrom(APP, "server/crm-core.mjs");
  const VOCAB = await importFrom(APP, "shared/crm-vocabulary.mjs");
  const nameKey = typeof core.normalizeClientName === "function" ? core.normalizeClientName : null;
  if (!nameKey) throw new CouldNotLook("server/crm-core.mjs does not export normalizeClientName (the client fixture needs its key)");

  // ── the fixture, written before the first boot ──
  const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
  fs.mkdirSync(DATA_DIR, { recursive: true }); fs.mkdirSync(SESSION_DIR, { recursive: true });
  fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify(PEOPLE.map((p) => ({
    id: p.id, name: p.name, email: email(p), role: p.position, position: p.position, roleKey: p.roleKey,
    ...(p.roleTemplateKey ? { roleTemplateKey: p.roleTemplateKey } : {}), ...(p.companyId ? { companyId: p.companyId } : {}),
    allowedPages: null, clientId: null, capabilities: [], capabilityOverrides: { allow: [], deny: p.deny ? [...p.deny] : [] },
    status: "active", passwordHash: hash(PW), createdAt: iso(60), invitedBy: "crm-r56 harness" })), null, 1));
  const rolesFixture = path.join(APP, "docs", "fixtures", "settings-admin-only-live-roles-2026-09-19.json");
  if (!fs.existsSync(rolesFixture)) throw new CouldNotLook("the live roles fixture (settings-admin-only-live-roles-2026-09-19.json) is missing");
  fs.copyFileSync(rolesFixture, path.join(DATA_DIR, "roles.json"));
  fs.writeFileSync(path.join(DATA_DIR, "account-sequence.json"), JSON.stringify({ highWater: Math.max(...PEOPLE.map((p) => p.id)) }));
  fs.writeFileSync(path.join(DATA_DIR, "service-templates.json"), JSON.stringify(TEMPLATES, null, 1));

  const client = ([id, companyId, name, dubai]) => ({ kind: "client", id, companyId, name, nameKey: nameKey(name), dubai,
    clientHandlerAccountId: companyId === 1 ? BY.coo.id : BY.boe2.id, odooPartnerId: null, archived: false, version: 1,
    createdAt: iso(420), createdByAccountId: 1, updatedAt: iso(420), updatedByAccountId: 1 });
  // An engagement as the store holds it: signed long ago (outside the reports window) unless a row says otherwise,
  // no opportunity, no handover (so it stays out of the handover queue).
  const engagement = (id, clientId, templateId, sale, term, extra = {}) => {
    const signedAt = extra.signedAt === undefined ? iso(400) : extra.signedAt;
    const stamp = signedAt ?? extra.workStartedAt ?? iso(400);
    const actor = (extra.companyId ?? 1) === 1 ? BY.se.id : BY.boe2.id;
    return { kind: "engagement", id, companyId: 1, clientId, opportunityId: null, templateId, sale, term, state: "active",
      workStartedAt: null, workStartedByAccountId: null, signedAt, signedByAccountId: signedAt ? actor : null, depositReceived: null,
      noticeDays: sale.type === "recurring" ? 60 : null, completedAt: null, completedByAccountId: null, cancelled: null, followUp: null,
      handover: null, version: 1, createdAt: stamp, createdByAccountId: actor, updatedAt: stamp, updatedByAccountId: actor, ...extra };
  };
  const hist = (event, stage, daysAgo, extra = {}) => ({ event, stage, at: iso(daysAgo), byAccountId: BY.se.id, ...extra });
  const opportunity = (id, clientId, templateId, sale, stage, history, extra = {}) => ({ kind: "opportunity", id, companyId: 1, clientId, templateId,
    batchId: id, source: "referral", sale, stage, term: null, lost: null, existingAtCreation: false, history,
    version: history.length, createdAt: history[0].at, createdByAccountId: BY.se.id, updatedAt: history[history.length - 1].at, updatedByAccountId: BY.se.id, ...extra });
  const review = (proposedAmount, daysAgo, byAccountId) => ({ proposedAmount, note: null, floorPercent: 12, belowFloor: false, at: iso(daysAgo), byAccountId });
  const SEED = [
    ...CLIENTS.map(client),
    engagement(E.DUE, C.ALDER, T.VAT, REC_SALE(1000), TERM.DUE, { noticeDays: 90 }),
    engagement(E.OVERDUE, C.BIRCH, T.VAT, REC_SALE(2000), TERM.OVERDUE),
    engagement(E.WATCH, C.CEDAR, T.VAT, REC_SALE(1200), TERM.NOW),
    // The pair that differs only by its notice (and its service): due at 125 days, watching at 60.
    engagement(E.NEAR_DUE, C.DELTA, T.BOOK, REC_SALE(800), TERM.NEAR, { noticeDays: 125 }),
    engagement(E.NEAR_WATCH, C.DELTA, T.PAY, REC_SALE(800), TERM.NEAR, { noticeDays: 60 }),
    // A term lapsed by round 5, in round 5's shape.
    engagement(E.LAPSED, C.ELM, T.VAT, REC_SALE(1500), TERM.OLD, { state: "lapsed",
      lapse: { reasonKey: "fee", note: null, at: iso(20), byAccountId: BY.se.id }, version: 2, updatedAt: iso(20) }),
    // A renewed term and its next term: opportunityId null, chained by previousTermId.
    engagement(E.RENEWED, C.FIR, T.VAT, REC_SALE(1000), TERM.PRIOR, { state: "renewed", version: 4, updatedAt: iso(40),
      renewal: { review: review(1100, 50, BY.se.id), proposedAt: iso(45), proposedByAccountId: BY.se.id,
        renewedAt: iso(40), renewedByAccountId: BY.se.id, nextTermId: E.NEXT } }),
    engagement(E.NEXT, C.FIR, T.VAT, REC_SALE(1100), TERM.NOW, { previousTermId: E.RENEWED, signedAt: iso(40), renewal: null, lapse: null }),
    // A due term whose stored handover is in progress, with its review and proposal already stored.
    engagement(E.BUSY, C.OAKMOSS, T.VAT, REC_SALE(1000), TERM.DUE, { noticeDays: 90, version: 3, updatedAt: iso(2),
      handover: { state: "in_progress", queuedAt: iso(300), queuedByAccountId: BY.se.id, queuedBy: "sign", attempts: [] },
      renewal: { review: review(1150, 3, BY.admin.id), proposedAt: iso(2), proposedByAccountId: BY.admin.id,
        renewedAt: null, renewedByAccountId: null, nextTermId: null } }),
    // Unsigned work (a one-off), and a one-off finished three days ago with no follow-up.
    engagement(E.UNSIGNED, C.DELTA, T.SETUP, ONE_SALE(20000), { end: shiftDay(TODAY, 60) }, { state: "provisional", signedAt: null,
      workStartedAt: iso(5), workStartedByAccountId: BY.se.id }),
    engagement(E.DONE, C.GORSE, T.SETUP, ONE_SALE(10000), { end: shiftDay(TODAY, -10) }, { state: "completed", signedAt: iso(50),
      workStartedAt: iso(60), workStartedByAccountId: BY.se.id, completedAt: iso(3), completedByAccountId: BY.se.id, version: 2, updatedAt: iso(3) }),
    // A stalled open deal (20 days in Assessment) and a lost one (AED, so Reports has an AED figure to convert).
    opportunity(O.STALLED, C.HEMLOCK, T.BOOK, REC_SALE(500), "assessment", [hist("created", "new", 25), hist("moved", "assessment", 20)]),
    opportunity(O.LOST, C.IRONWOOD, T.BOOK, REC_SALE(3000, "AED"), "proposition",
      [hist("created", "new", 30), hist("moved", "proposition", 20), hist("lost", "proposition", 10, { reasonKey: "price", note: null })],
      { lost: { reasonKey: "price", note: null, at: iso(10), byAccountId: BY.se.id } }),
    // Dubai: an AED retainer and an LE-billed retainer (both current), a prospect with an AED deal, and a client
    // whose only engagement is a one-off completed more than a year ago (former; crmClientStatus says "project").
    engagement(E.D_AED, C.JUNIPER, T.PAY, REC_SALE(5000, "AED"), TERM.NOW, { signedAt: iso(15) }),
    engagement(E.D_EGP, C.KESTREL, T.BOOK, REC_SALE(2000), TERM.NOW, { signedAt: iso(15) }),
    opportunity(O.D_PROSPECT, C.LARCH, T.SETUP, ONE_SALE(20000, "AED"), "proposition", [hist("created", "new", 12), hist("moved", "proposition", 5)]),
    // A Won recurring deal with no engagement: signed in row 4 with no noticeDays.
    opportunity(O.SIGN, C.NUTMEG, T.VAT, REC_SALE(900), "won", [hist("created", "new", 20), hist("moved", "won", 5)], { term: { ...TERM.NOW } }),
    // A Won recurring deal for the due term's client and service: open, not stalled, in the funnel cohort.
    opportunity(O.OVERLAP, C.ALDER, T.VAT, REC_SALE(1000), "won", [hist("created", "new", 30), hist("moved", "won", 3)],
      { term: { start: ymAdd(M, 2), months: 12 }, existingAtCreation: true }),
    engagement(E.D_FORMER, C.MANGROVE, T.SETUP, ONE_SALE(8000), { end: shiftDay(TODAY, -400) }, { state: "completed", signedAt: iso(420),
      workStartedAt: iso(430), workStartedByAccountId: BY.se.id, completedAt: iso(400), completedByAccountId: BY.se.id, version: 3, updatedAt: iso(399),
      followUp: { kind: "dismissed", note: "Harness note: no further work.", at: iso(399), byAccountId: BY.se.id } }),
    // Company 2: a due term (a decoy for every company-1 count).
    engagement(E.OTHER_CO, C.PECAN, T.VAT, REC_SALE(1000), TERM.DUE, { companyId: 2, noticeDays: 90 }),
  ];
  fs.writeFileSync(REC, JSON.stringify(SEED, null, 1));
  fs.writeFileSync(SEQ, JSON.stringify({ highWater: SEED_HIGH }));
  // engagements.json: one legacy VAT retainer row (no origin), which no round-5/6 read may list (Q7).
  fs.writeFileSync(DELIVERY_FILE, JSON.stringify([{ id: 60, leadId: null, clientName: LEGACY_NAME, clientId: 7019, service: "Harness VAT Filing",
    managerId: 31, companyId: 1, type: "recurring", cadence: "monthly", termStart: ymAdd(M, -11), durationMonths: 12, durationConfirmed: true,
    ongoing: false, closingOffsetDays: 7, projectId: 9960, generatedPeriods: [], status: "active", createdAt: iso(330), lastRun: null }], null, 2));
  fs.writeFileSync(path.join(DATA_DIR, "engagement-project-recovery.json"), JSON.stringify([]));
  fs.writeFileSync(path.join(DATA_DIR, "engagement-project-recovery-state.json"), JSON.stringify({ version: 1, initialized: true }));
  // No crm-settings.json and no crm-renewal-settings.json at boot.

  await new Promise((resolve, reject) => { mockServer.once("error", reject); mockServer.listen(0, "127.0.0.1", resolve); });
  MOCK_PORT = mockServer.address().port;

  // ══ boot 1 ════════════════════════════════════════════════════════════════════════════════════
  console.log("== boot 1 (CRM_ROLLOUT=all, no renewal settings file)");
  await boot("1");

  console.log("== 1 the boot lines");
  check("1 the seeded store loads", `[crm] store=ready records=${SEED.length} highWater=${SEED_HIGH}`, await logLine("[crm] store="));
  check("1 the settings line is unchanged (no rate)", "[crm] settings=ready rate=none", await logLine("[crm] settings="));
  check("1 the renewal settings line: the defaults", "[crm] renewal-settings=ready floor=12 uplift=15 notice=60 (defaults)", await logLine("[crm] renewal-settings="));

  // Rows 2-14 (the plan's 3-14, with the G9 reads before them) are one window over the mock's log and over
  // engagements.json (row 15).
  const odoo0 = mock.rpc; const deliveryText0 = readText(DELIVERY_FILE);

  console.log("== 2-3 the renewal settings (G9, route 18)");
  const g2 = await call("admin", "GET", RS);
  check("2 G9 (admin): 200, available, not stored, version 0, the defaults 12/15/60",
    "200 available=true stored=false version=0 values=12/15/60",
    `${g2.status} available=${g2.json?.available} stored=${g2.json?.stored} version=${g2.json?.version} values=${vals(g2.json?.values)}`);
  const g2b = await call("se", "GET", RS);
  check("2 G9 (se, scoped staff): 403 SCOPE_FORBIDDEN from the staff read scope (G9 has no allowlist line)", "403 SCOPE_FORBIDDEN", ans(g2b));

  const rate3 = readText(CRM_SETTINGS); const audit3 = crmAudit().length;
  const p3 = await call("admin", "PUT", RS, { version: 0, feeFloorPercent: 10, suggestedUpliftPercent: 15, defaultNoticeDays: 90 });
  check("3 PUT (admin) {version 0, 10, 15, 90}: 200, stored, version 1, the new values",
    "200 stored=true version=1 values=10/15/90", `${p3.status} stored=${p3.json?.stored} version=${p3.json?.version} values=${vals(p3.json?.values)}`);
  const file3 = readJson(RENEWAL_SETTINGS);
  check("3 ...crm-renewal-settings.json is on disk with version 1, the values and the actor",
    "version=1 values=10/15/90 by=1", file3 ? `version=${file3.version} values=${vals(file3)} by=${file3.updatedByAccountId}` : "absent");
  const new3 = await eventually(() => crmAudit().slice(audit3), (v) => v.length >= 1);
  check("3 ...one crm audit entry, and it carries no recordId (the sequence's ledger floor never counts it)", "entries=1 recordId=absent",
    `entries=${new3.length} recordId=${new3.length ? (new3[0]?.facts && Object.prototype.hasOwnProperty.call(new3[0].facts, "recordId") ? J(new3[0].facts.recordId) : "absent") : "-"}`);
  check("3 ...crm-settings.json is byte-identical across the PUT (still absent)", "unchanged (absent)", sameText(rate3, readText(CRM_SETTINGS)));
  const renewal3 = readText(RENEWAL_SETTINGS);
  const p3b = await call("se", "PUT", RS, { version: 1, feeFloorPercent: 11, suggestedUpliftPercent: 15, defaultNoticeDays: 90 });
  check("3 PUT (se, holds crmFull): the Settings 403 with no code; nothing written; crm-settings.json still untouched",
    `403 - ${J("Only the Administrator can use Settings.")} file=unchanged crm-settings=unchanged (absent)`,
    `${ans(p3b)} ${J(p3b.json?.error ?? null)} file=${sameText(renewal3, readText(RENEWAL_SETTINGS))} crm-settings=${sameText(rate3, readText(CRM_SETTINGS))}`);

  console.log("== 4 the notice default at Sign");
  const seq4 = seqHigh();
  const s4 = await call("se", "POST", opp(O.SIGN, "/sign"), { version: versionOf(O.SIGN) });
  const E_SIGNED = Number.isSafeInteger(s4.json?.engagement?.id) ? s4.json.engagement.id : null;
  const d4 = E_SIGNED ? recById(E_SIGNED) : null;
  check("4 Sign O37 (se) with no noticeDays: 201, a new active engagement, the notice is the setting's 90",
    `201 id=${Number(seq4) + 1} active noticeDays=90`, `${s4.status} id=${E_SIGNED} ${d4?.state} noticeDays=${d4?.noticeDays}`);

  console.log("== 5 G4, the renewal keys");
  const g5 = await call("se", "GET", ENGS);
  const list5 = Array.isArray(g5.json?.engagements) ? g5.json.engagements : [];
  const e21 = list5.find((e) => e.id === E.DUE) || null;
  const next21 = { start: ymAdd(TERM.DUE.start, 12), months: 12 };
  const wantNextTerm = { start: next21.start, months: 12, termStart: `${next21.start}-01`, termEnd: termEndOf(next21) };
  const nt = e21?.renewal?.nextTerm;
  check("5 G4 (se): 200; E21 is due: stage, the suggested fee (1000 +15%), the floor (10), the uplift (15)",
    "200 stage=due suggested=1150 floor=10 uplift=15", `${g5.status} stage=${e21?.renewal?.stage} suggested=${e21?.renewal?.suggestedAmount} floor=${e21?.renewal?.floorPercent} uplift=${e21?.renewal?.upliftPercent}`);
  check("5 ...its next term, computed by the server: the month after the last, the same length, with its dates", wantNextTerm,
    nt && typeof nt === "object" ? { start: nt.start, months: nt.months, termStart: nt.termStart, termEnd: nt.termEnd } : nt ?? null);
  check("5 ...notice opens at the term end minus its 90 days; days to end; not watching; no previous term; fee history is the one term",
    `noticeOpens=${shiftDay(termEndOf(TERM.DUE), -90)} daysToEnd=${daysBetween(TODAY, termEndOf(TERM.DUE))} watching=false previousTermId=null history=21:1000`,
    `noticeOpens=${e21?.noticeOpens} daysToEnd=${e21?.daysToEnd} watching=${e21?.watching} previousTermId=${J(e21?.previousTermId ?? null)} history=${(e21?.feeHistory || []).map((h) => `${h.termId}:${h.amount}`).join(",")}`);
  const s5 = g5.json?.renewalSummary;
  check("5 ...renewalSummary: overdue 1, notice window 3 (E21, E24 at 125 days, E29), watching 6 (E25 at 60 days among them)",
    "overdue=1 egp=24000 aed=0 | noticeWindow=3 egp=33600 aed=0 | watching=6 egp=72000 aed=60000",
    s5 ? `overdue=${fig(s5.overdue)} | noticeWindow=${fig(s5.noticeWindow)} | watching=${fig(s5.watching)}` : "no renewalSummary");
  check("5 ...only company 1's CRM engagements: not the legacy delivery row's client, not company 2",
    `ids=${[E.DUE, E.OVERDUE, E.WATCH, E.NEAR_DUE, E.NEAR_WATCH, E.LAPSED, E.RENEWED, E.NEXT, E.BUSY, E.UNSIGNED, E.DONE, E.D_AED, E.D_EGP, E.D_FORMER, Number(seq4) + 1].sort((a, b) => a - b).join(",")} legacy=false`,
    `ids=${list5.map((e) => e.id).sort((a, b) => a - b).join(",")} legacy=${list5.some((e) => e.clientName === LEGACY_NAME)}`);

  console.log("== 6 route 14, review");
  const v21 = versionOf(E.DUE);
  const r6a = await call("se", "POST", eng(E.DUE, "/renewal/review"), { version: v21, proposedAmount: 1050 });
  check("6 review E21 below the floor (1050 < 1000 +10%) with no note: 400 NOTE_REQUIRED", "400 NOTE_REQUIRED", ans(r6a));
  const r6b = await call("pipe", "POST", eng(E.DUE, "/renewal/review"), { version: v21, proposedAmount: 1200 });
  check("6 review by an account without full CRM (pipe): the wrapper's 403 with no code; nothing written", `403 - version=${v21}`, `${ans(r6b)} version=${versionOf(E.DUE)}`);
  const r6c = await call("boe2", "POST", eng(E.DUE, "/renewal/review"), { version: v21, proposedAmount: 1200 });
  check("6 review by the other company (boe2): 404 NOT_FOUND", "404 NOT_FOUND", ans(r6c));
  const NOTE6 = "Harness note: a smaller rise was agreed.";
  const r6d = await call("se", "POST", eng(E.DUE, "/renewal/review"), { version: v21, proposedAmount: 1050, note: NOTE6 });
  const rv6 = recById(E.DUE)?.renewal?.review;
  check("6 review E21 below the floor with a note: 200, the answer says reviewed", "200 reviewed", `${r6d.status} ${r6d.json?.engagement?.renewal?.stage}`);
  check("6 ...stored with the floor in force (10) and the below-floor flag, by the executive",
    `proposedAmount=1050 belowFloor=true floorPercent=10 note=${J(NOTE6)} by=4`,
    rv6 ? `proposedAmount=${rv6.proposedAmount} belowFloor=${rv6.belowFloor} floorPercent=${rv6.floorPercent} note=${J(rv6.note)} by=${rv6.byAccountId}` : "no review stored");
  const r6e = await call("se", "POST", eng(E.DUE, "/renewal/review"), { version: v21, proposedAmount: 1200 });
  check("6 review with the version read before the save: 409 VERSION_CONFLICT", "409 VERSION_CONFLICT", ans(r6e));

  console.log("== 7 route 15, propose");
  const p7a = await call("se", "POST", eng(E.DUE, "/renewal/propose"), { version: versionOf(E.DUE) });
  const pr7 = recById(E.DUE)?.renewal;
  check("7 propose E21: 200, proposed, recorded with its time and the executive",
    "200 proposed proposedAt=set by=4", `${p7a.status} ${p7a.json?.engagement?.renewal?.stage} proposedAt=${typeof pr7?.proposedAt === "string" && pr7.proposedAt ? "set" : J(pr7?.proposedAt)} by=${pr7?.proposedByAccountId}`);
  const p7b = await call("se", "POST", eng(E.DUE, "/renewal/propose"), { version: versionOf(E.DUE) });
  check("7 propose again: 200 already", "200 already=true", `${p7b.status} already=${p7b.json?.already}`);
  const r7 = await call("se", "POST", eng(E.WATCH, "/renewal/renew"), { version: versionOf(E.WATCH) });
  check("7 renew E23 before any review or proposal: 409 PROPOSAL_REQUIRED", "409 PROPOSAL_REQUIRED", ans(r7));

  console.log("== 8 route 16, renew");
  const seq8 = seqHigh(); const count8 = records().length; const v8 = versionOf(E.DUE);
  const r8 = await call("se", "POST", eng(E.DUE, "/renewal/renew"), { version: v8 });
  const E_NEXT21 = Number.isSafeInteger(r8.json?.engagement?.id) ? r8.json.engagement.id : null;
  check("8 renew E21: 201; the answer carries the next term and the renewed old term",
    `201 next=${Number(seq8) + 1} previous=21 renewed`, `${r8.status} next=${E_NEXT21} previous=${r8.json?.previous?.id} ${r8.json?.previous?.state}`);
  const n8 = E_NEXT21 ? recById(E_NEXT21) : null;
  check("8 ...the next term on disk: a new record chained to E21, the proposed fee, the next months, no opportunity, the notice copied, no handover (E21 had none)",
    J({ kind: "engagement", companyId: 1, clientId: C.ALDER, templateId: T.VAT, opportunityId: null, previousTermId: E.DUE,
      sale: { type: "recurring", basis: "per_month", amount: 1050, currency: "EGP" }, term: next21, state: "active", noticeDays: 90, handover: null, signedByAccountId: 4 }),
    n8 ? J({ kind: n8.kind, companyId: n8.companyId, clientId: n8.clientId, templateId: n8.templateId, opportunityId: n8.opportunityId, previousTermId: n8.previousTermId,
      sale: n8.sale && { type: n8.sale.type, basis: n8.sale.basis, amount: n8.sale.amount, currency: n8.sale.currency },
      term: n8.term && { start: n8.term.start, months: n8.term.months }, state: n8.state, noticeDays: n8.noticeDays, handover: n8.handover ?? null, signedByAccountId: n8.signedByAccountId }) : "not on disk");
  const o8 = recById(E.DUE);
  check("8 ...E21 on disk: renewed in the same write, with renewedAt, the actor and nextTermId; version +1",
    `renewed renewedAt=set by=4 nextTermId=${E_NEXT21} version=${v8 + 1}`,
    `${o8?.state} renewedAt=${typeof o8?.renewal?.renewedAt === "string" && o8.renewal.renewedAt ? "set" : J(o8?.renewal?.renewedAt)} by=${o8?.renewal?.renewedByAccountId} nextTermId=${o8?.renewal?.nextTermId} version=${o8?.version}`);
  check("8 ...records +1 exactly, the sequence +1, one crm audit entry naming the new id",
    `records=${count8 + 1} seq=${Number(seq8) + 1} audit=1`, `records=${records().length} seq=${seqHigh()} audit=${E_NEXT21 ? crmAuditFor(E_NEXT21) : "-"}`);
  const r8b = await call("se", "POST", eng(E.DUE, "/renewal/renew"), { version: versionOf(E.DUE) });
  check("8 renew E21 again: 409 ENGAGEMENT_STATE, nothing added", `409 ENGAGEMENT_STATE records=${count8 + 1}`, `${ans(r8b)} records=${records().length}`);

  console.log("== 9 a handover in progress");
  const busy9 = J(recById(E.BUSY));
  const r9 = await call("se", "POST", eng(E.BUSY, "/renewal/renew"), { version: versionOf(E.BUSY) });
  check("9 renew E29 (reviewed and proposed; its stored handover is in progress): 409 HANDOVER_IN_PROGRESS", "409 HANDOVER_IN_PROGRESS", ans(r9));
  const l9 = await call("se", "POST", eng(E.BUSY, "/lapse"), { version: versionOf(E.BUSY), reasonKey: "fee" });
  check("9b lapse E29 with a valid body: 409 HANDOVER_IN_PROGRESS; E29 unchanged on disk", "409 HANDOVER_IN_PROGRESS unchanged",
    `${ans(l9)} ${J(recById(E.BUSY)) === busy9 ? "unchanged" : "changed"}`);

  console.log("== 10 route 17, lapse");
  const l10a = await call("se", "POST", eng(E.OVERDUE, "/lapse"), { version: versionOf(E.OVERDUE) });
  check("10 lapse E22 with no reason: 400 REASON_INVALID", "400 REASON_INVALID", ans(l10a));
  const l10b = await call("se", "POST", eng(E.OVERDUE, "/lapse"), { version: versionOf(E.OVERDUE), reasonKey: "other" });
  check("10 lapse E22 for Other with no note: 400 NOTE_REQUIRED", "400 NOTE_REQUIRED", ans(l10b));
  const l10c = await call("se", "POST", eng(E.OVERDUE, "/lapse"), { version: versionOf(E.OVERDUE), reasonKey: "not_needed" });
  const d10 = recById(E.OVERDUE);
  check("10 lapse the overdue E22 (not_needed): 200 lapsed; the lapse stored with its reason and the executive",
    "200 lapsed reasonKey=not_needed note=null at=set by=4",
    `${l10c.status} ${d10?.state} reasonKey=${d10?.lapse?.reasonKey} note=${J(d10?.lapse?.note ?? null)} at=${typeof d10?.lapse?.at === "string" && d10.lapse.at ? "set" : J(d10?.lapse?.at)} by=${d10?.lapse?.byAccountId}`);
  check("10 ...client Birch, with nothing else live, is churned", "churned", statusOf(await clientStatuses(), C.BIRCH));
  const l10d = await call("se", "POST", eng(E.WATCH, "/lapse"), { version: versionOf(E.WATCH), reasonKey: "in_house" });
  check("10 early lapse: E23, watching (11 months left), lapses (in_house): 200 lapsed", "200 lapsed lapsed",
    `${l10d.status} ${l10d.json?.engagement?.state} ${recById(E.WATCH)?.state}`);

  console.log("== 11 the next term overlaps");
  const count11 = records().length; const o11 = versionOf(O.OVERLAP);
  const w11 = await call("se", "POST", opp(O.OVERLAP, "/start-work"), { version: o11 });
  check("11 Start work on O38 (Won, E21's client and service): 409 ENGAGEMENT_OVERLAP naming the next term; nothing written",
    `409 ENGAGEMENT_OVERLAP engagementId=${E_NEXT21} records=${count11} version=${o11}`,
    `${ans(w11)} engagementId=${w11.json?.engagementId} records=${records().length} version=${versionOf(O.OVERLAP)}`);

  console.log("== 12 G5 Today");
  const t12 = await call("se", "GET", TODAY_URL);
  const st12 = t12.json?.stats || {};
  check("12 G5 (se): 200 (not SCOPE_FORBIDDEN), company 1, today is the harness's Cairo date",
    `200 - companyId=1 today=${TODAY}`, `${ans(t12)} companyId=${t12.json?.companyId} today=${t12.json?.today}`);
  check("12 ...the four figures: recurring under contract (active recurring), unsigned exposure, up for renewal (due or overdue), open pipeline (O38 included)",
    "recurring=8 egp=91800 aed=60000 | unsigned=1 egp=20000 aed=0 | upForRenewal=2 egp=21600 aed=0 | openPipeline=3 egp=18000 aed=20000",
    `recurring=${fig(st12.recurringUnderContract)} | unsigned=${fig(st12.unsignedExposure)} | upForRenewal=${fig(st12.upForRenewal)} | openPipeline=${fig(st12.openPipeline)}`);
  check("12 ...with no rate the totals are not converted", "converted=null total=null rate=null asOf=null", conv(st12.recurringUnderContract?.totals));
  check("12 ...the five digest counts and the tab each opens (current state; O38 is not stalled)",
    "overdue:0:renewals notice_window:2:renewals unsigned:1:engagements stalled:1:pipeline follow_up_due:1:engagements",
    (Array.isArray(t12.json?.digest) ? t12.json.digest : []).map((d) => `${d?.key}:${d?.count}:${d?.tab}`).join(" "));

  console.log("== 13 the rate");
  const g13 = await call("admin", "GET", RATE);
  const p13 = await call("admin", "PUT", RATE, { version: g13.json?.version ?? 0, rate: "13.45", asOf: TODAY });
  check("13 the Administrator sets the rate (13.45, today): 200", `200 13.45 ${TODAY}`, `${p13.status} ${p13.json?.exchangeRate?.rate} ${p13.json?.exchangeRate?.asOf}`);
  const v13 = readJson(CRM_SETTINGS);
  check("13 ...this tree's unchanged validateCrmSettings accepts the rewritten crm-settings.json", "ok",
    v13 === undefined ? "absent or not JSON" : safe(() => (core.validateCrmSettings(v13)?.ok === true ? "ok" : `refused (${core.validateCrmSettings(v13)?.reason})`)));
  const t13 = await call("se", "GET", TODAY_URL);
  check("13 ...G5 converts AED at the rate and names it: recurring under contract, open pipeline",
    `converted=807000 total=898800 rate="13.45" asOf=${J(TODAY)} | converted=269000 total=287000 rate="13.45" asOf=${J(TODAY)}`,
    `${conv(t13.json?.stats?.recurringUnderContract?.totals)} | ${conv(t13.json?.stats?.openPipeline?.totals)}`);

  console.log("== 14 G6 Reports");
  const g14 = await call("se", "GET", REPORTS);
  const rp = g14.json || {};
  check("14 G6 (se): 200 (not SCOPE_FORBIDDEN), company 1, the rolling window of 365 Cairo days, the rate, the floor in force",
    `200 - companyId=1 today=${TODAY} window=${shiftDay(TODAY, -364)}..${TODAY} rate=13.45 floor=10`,
    `${ans(g14)} companyId=${rp.companyId} today=${rp.today} window=${rp.window?.from}..${rp.window?.to} rate=${rp.exchangeRate?.rate} floor=${rp.floorPercent}`);
  const lostKeys = VOCAB.CRM_LOST_REASONS.map((x) => x.key);
  const lapseKeys = (VOCAB.CRM_LAPSE_REASONS || []).map((x) => x.key);
  check("14 lost: O33 only (lost 10 days ago, AED, converted), every lost reason listed",
    `count=1 aed=36000 converted=484200 total=484200 byReason=${[...lostKeys].sort().map((k) => `${k}:${k === "price" ? 1 : 0}`).join(",")}`,
    `count=${rp.lost?.count} aed=${J(rp.lost?.totals?.aed)} converted=${J(rp.lost?.totals?.converted)} total=${J(rp.lost?.totals?.total)} byReason=${byKey(rp.lost?.byReason)}`);
  const lapsedWant = { fee: 1, in_house: 1, not_needed: 1 };
  check("14 lapsed: E26 (seeded) and the two new lapses, every lapse reason listed",
    `count=3 egp=56400 byReason=${[...lapseKeys].sort().map((k) => `${k}:${lapsedWant[k] ?? 0}`).join(",")}`,
    `count=${rp.lapsed?.count} egp=${J(rp.lapsed?.totals?.egp)} byReason=${byKey(rp.lapsed?.byReason)}`);
  const lostLapseKeys = Object.keys(rp).filter((k) => /lost|lapse/i.test(k)).sort();
  const crossed = [...Object.keys(rp.lost || {}).filter((k) => /lapse/i.test(k)), ...Object.keys(rp.lapsed || {}).filter((k) => /lost/i.test(k))];
  check("14 ...lost and lapsed are separate: two keys, and neither holds the other (no combined figure)",
    "keys=lapsed,lost crossed=none", `keys=${lostLapseKeys.join(",")} crossed=${crossed.length ? crossed.join(",") : "none"}`);
  const mix = rp.revenueMix || {};
  const mixWord = (k) => (mix[k] ? `${mix[k].count}/${J(mix[k].totals?.total ?? null)}` : "absent");
  check("14 revenue mix (signed in the window): the two renewal terms, O37's new client, and three unattributed seeds",
    "renewal=2/25800 new_client=1/10800 expansion=0/0 reactivation=0/0 unattributed=3",
    `renewal=${mixWord("renewal")} new_client=${mixWord("new_client")} expansion=${mixWord("expansion")} reactivation=${mixWord("reactivation")} unattributed=${J(mix.unattributed)}`);
  check("14 funnel (created in the window, reached): five opportunities, O38 reaching Won, O37 signed",
    "cohort=5 new:5:null assessment:5:10000 proposition:4:8000 won:2:5000 signed:1:5000",
    `cohort=${rp.funnel?.cohort} ${(Array.isArray(rp.funnel?.stages) ? rp.funnel.stages : []).map((s) => `${s?.key}:${s?.reached}:${J(s?.conversionBp ?? null)}`).join(" ")}`);
  const rn = rp.renewals || {};
  check("14 renewals: two pairs (+10% and +5%: 750 bp), below the floor by E21's stored flag, the rate by value, decided late, overdue now",
    "pairs=2 averageUpliftBp=750 belowFloor=1 renewed=2/24000 lapsed=3/56400 rateBp=2985 decidedLate=2 overdueNow=0",
    `pairs=${rn.upliftPairs} averageUpliftBp=${J(rn.averageUpliftBp)} belowFloor=${rn.belowFloor} renewed=${figTotal(rn.renewed)} lapsed=${figTotal(rn.lapsed)} rateBp=${J(rn.rateBp)} decidedLate=${rn.decidedLate} overdueNow=${rn.overdueNow}`);
  const sp = rp.servicesPerClient || {};
  check("14 services per client (running engagements of non-archived clients): seven clients, one with three",
    "clients=7 one=6 two=0 three=1 fourPlus=0 averageX100=129",
    `clients=${sp.clients} one=${sp.one} two=${sp.two} three=${sp.three} fourPlus=${sp.fourPlus} averageX100=${J(sp.averageX100)}`);
  const dubai = rp.dubai || {};
  const dClients = Array.isArray(dubai.clients) ? dubai.clients : [];
  check("14 Dubai: company 1's Dubai clients only, each in its group (the one-off completed long ago is former; its status is project)",
    `${C.JUNIPER}:current ${C.KESTREL}:current ${C.LARCH}:prospective ${C.MANGROVE}:former/project | current=2 prospective=1 former=1`,
    `${[...dClients].sort((a, b) => a.id - b.id).map((c) => `${c.id}:${c.group}${c.group === "former" ? `/${c.status}` : ""}`).join(" ")} | current=${dubai.counts?.current} prospective=${dubai.counts?.prospective} former=${dubai.counts?.former}`);
  const ds = dubai.stats || {};
  check("14 ...its statistics keep AED and LE apart and never convert: recurring 60,000 AED beside 24,000 LE, pipeline 20,000 AED, signed in the window 2",
    "recurring=2 egp=24000 aed=60000 converted=null rate=null | openPipeline=1 egp=0 aed=20000 | unsigned=0 | upForRenewal=0 | signedInWindow=2",
    `recurring=${fig(ds.recurringUnderContract)} converted=${J(ds.recurringUnderContract?.totals?.converted ?? null)} rate=${J(ds.recurringUnderContract?.totals?.rate ?? null)} | openPipeline=${fig(ds.openPipeline)} | unsigned=${ds.unsignedExposure?.count} | upForRenewal=${ds.upForRenewal?.count} | signedInWindow=${ds.signedInWindow?.count}`);

  console.log("== 15 local state only");
  const calls15 = callsAfter(odoo0);
  check("15 no Odoo call of any kind reached the mock during rows 2-14", "none", calls15.length ? [...new Set(calls15.map(callWord))].join(", ") : "none");
  check("15 engagements.json (the legacy retainer row) is byte-identical across rows 2-14", "unchanged", sameText(deliveryText0, readText(DELIVERY_FILE)));

  // ══ boot 2: the same DATA_DIR ═════════════════════════════════════════════════════════════════
  console.log("== 16 boot 2 (same DATA_DIR)");
  await stop();
  const onDisk16 = records(); const high16 = seqHigh();
  await boot("2");
  check("16 the store holding the renewed chain and the lapses loads: store=ready with the records and highWater on disk",
    `[crm] store=ready records=${onDisk16.length} highWater=${high16}`, await logLine("[crm] store="));
  check("16 ...the rate reloads, and the renewal settings are the stored v1",
    "[crm] settings=ready rate=13.45 | [crm] renewal-settings=ready floor=10 uplift=15 notice=90 (stored v1)",
    `${await logLine("[crm] settings=")} | ${await logLine("[crm] renewal-settings=")}`);
  const g16 = await call("se", "GET", ENGS);
  const list16 = Array.isArray(g16.json?.engagements) ? g16.json.engagements : [];
  const n16 = list16.find((e) => e.id === E_NEXT21) || null; const o16 = list16.find((e) => e.id === E.DUE) || null;
  check("16 ...the chain is served again: the next term names E21 and its fee history walks back to it; E21 is renewed",
    `200 previousTermId=21 history=21:1000,${E_NEXT21}:1050 | renewed stage=renewed nextTermId=${E_NEXT21}`,
    `${g16.status} previousTermId=${n16?.previousTermId} history=${(n16?.feeHistory || []).map((h) => `${h.termId}:${h.amount}`).join(",")} | ${o16?.state} stage=${o16?.renewal?.stage} nextTermId=${o16?.renewal?.nextTermId}`);
  await stop();

  // ══ 17: the rollback rule ══════════════════════════════════════════════════════════════════════
  console.log("== 17 the rollback rule");
  const store17 = readJson(REC); const high17 = seqHigh(); const rate17 = readJson(CRM_SETTINGS);
  const verdict = (validate, ...args) => (typeof validate !== "function" ? "not exported"
    : safe(() => { const r = validate(...args); return r?.ok === true ? "ok" : r?.ok === false ? `refused (${r.reason})` : `answer ${J(r).slice(0, 60)}`; }));
  check("17a this tree's validateCrmRecords accepts the store the suite wrote", "ok", verdict(core.validateCrmRecords, store17, Number.isSafeInteger(high17) ? high17 : null));
  if (!BASE_APP) skip("17b the base tree's validateCrmRecords and validateCrmSettings accept the store and crm-settings.json", "CRM_BASE_APP is unset");
  else {
    let base = null;
    try { base = await importFrom(BASE_APP, "server/crm-core.mjs"); } catch (e) { base = null; console.log(`  (the base tree's server/crm-core.mjs could not be imported: ${String(e?.message || e).slice(0, 120)})`); }
    check(`17b the base tree (${BASE_APP}) accepts both files: validateCrmRecords on the store, validateCrmSettings on crm-settings.json`,
      "records=ok settings=ok",
      base ? `records=${verdict(base.validateCrmRecords, store17, Number.isSafeInteger(high17) ? high17 : null)} settings=${verdict(base.validateCrmSettings, rate17)}` : "base not importable");
  }
  const keysOfList = (name) => (Array.isArray(VOCAB[name]) ? VOCAB[name].map((x) => x.key) : `no ${name}`);
  check("17c the four closed lists are unchanged: engagement states, handover states, bases, currencies",
    { states: ["provisional", "active", "completed", "cancelled", "lapsed", "renewed"],
      handover: ["queued", "in_progress", "refused", "failed", "interrupted", "created", "already_existed"],
      bases: ["per_year", "per_month", "per_quarter", "total"], currencies: ["EGP", "AED"] },
    { states: keysOfList("CRM_ENGAGEMENT_STATE_LABELS"), handover: keysOfList("CRM_HANDOVER_STATE_LABELS"),
      bases: keysOfList("CRM_BASES"), currencies: keysOfList("CRM_CURRENCIES") });

  // ══ boot 3: a malformed renewal settings file ═════════════════════════════════════════════════
  console.log("== 18 boot 3 (a malformed crm-renewal-settings.json)");
  fs.writeFileSync(RENEWAL_SETTINGS, "{\"version\": 2, \"feeFloorPercent\": ");
  const bad18 = readText(RENEWAL_SETTINGS); const rate18 = readText(CRM_SETTINGS);
  const backups0 = new Set(filesUnder(DATA_DIR));
  await boot("3");
  const line18 = await logLine("[crm] renewal-settings=");
  check("18 the boot line says unavailable, and the store still loads",
    "renewal-settings=unavailable store=ready", `renewal-settings=${line18.startsWith("[crm] renewal-settings=unavailable (") ? "unavailable" : line18} store=${(await logLine("[crm] store=")).startsWith("[crm] store=ready") ? "ready" : "not ready"}`);
  const copies18 = filesUnder(DATA_DIR).filter((f) => !backups0.has(f) && path.basename(f).startsWith("crm-renewal-settings.pre-malformed."));
  check("18 ...a backup of the malformed file exists, holding its bytes", "backups=1 same=true",
    `backups=${copies18.length} same=${copies18.length ? readText(copies18[0]) === bad18 : "-"}`);
  const g18 = await call("admin", "GET", RS);
  check("18 G9 (admin): 200, available:false, the defaults in force", "200 available=false values=12/15/60",
    `${g18.status} available=${g18.json?.available} values=${vals(g18.json?.values)}`);
  const p18 = await call("admin", "PUT", RS, { version: 2, feeFloorPercent: 10, suggestedUpliftPercent: 15, defaultNoticeDays: 90 });
  check("18 PUT (admin): 503 RENEWAL_SETTINGS_UNAVAILABLE; the file is never written; crm-settings.json byte-identical across it",
    "503 RENEWAL_SETTINGS_UNAVAILABLE file=unchanged crm-settings=unchanged",
    `${ans(p18)} file=${sameText(bad18, readText(RENEWAL_SETTINGS))} crm-settings=${sameText(rate18, readText(CRM_SETTINGS))}`);
  const g18b = await call("se", "GET", ENGS);
  check("18 G4 (se) answers 200: the CRM stays on", "200 listed", `${g18b.status} ${(g18b.json?.engagements || []).some((e) => e.id === E_NEXT21) ? "listed" : "not listed"}`);
  await stop();

  // ══ 19: pure rows, the shipped functions imported, at a fixed day ═════════════════════════════
  console.log("== 19 pure");
  const DAY19 = "2026-09-24";
  const suggest = typeof core.suggestRenewalFee === "function" ? core.suggestRenewalFee : null;
  check("19 suggestRenewalFee: +uplift, rounded up to 1 below 1,000, to 50 from 1,000, to 500 from 10,000",
    [115, 1150, 10500, 2000], suggest ? [safe(() => suggest(100, 15)), safe(() => suggest(1000, 15)), safe(() => suggest(9000, 15)), safe(() => suggest(2000, 0))] : "suggestRenewalFee not exported");
  const below = typeof core.renewalBelowFloor === "function" ? core.renewalBelowFloor : null;
  check("19 renewalBelowFloor at its edge (1000 at a 10% floor): 1100 is not below, 1099 is",
    [false, true], below ? [safe(() => below(1100, 1000, 10)), safe(() => below(1099, 1000, 10))] : "renewalBelowFloor not exported");
  const nextStart = typeof core.crmNextTermStart === "function" ? core.crmNextTermStart : null;
  const at2100 = nextStart ? safe(() => nextStart({ start: "2100-06", months: 12 })) : null;
  check("19 crmNextTermStart: across a year end; a whole year on; at 2100 the next term is not a valid term",
    ["2027-01", "2027-11", "invalid"], nextStart ? [safe(() => nextStart({ start: "2026-06", months: 7 })), safe(() => nextStart({ start: "2026-11", months: 12 })),
      at2100 === null || !core.validateTerm("recurring", { start: at2100, months: 12 }).ok ? "invalid" : at2100] : "crmNextTermStart not exported");
  const ended = { kind: "engagement", sale: REC_SALE(1000), term: { start: "2025-08", months: 12 }, noticeDays: 60 };   // ended 2026-07-31
  const flags = (state) => safe(() => { const d = core.engagementDerived({ ...ended, state }, DAY19); return `overdue=${d.overdue} due=${d.renewalDue}`; });
  check("19 engagementDerived: a renewed or lapsed term is neither due nor overdue (the same term active is overdue)",
    ["overdue=false due=false", "overdue=false due=false", "overdue=true due=false"], [flags("renewed"), flags("lapsed"), flags("active")]);
  // crmReport and the Dubai grouping (server/crm-reports.mjs, imported here, not before, so a tree without it fails
  // these rows only).
  let reports = null;
  try { reports = await importFrom(APP, "server/crm-reports.mjs"); } catch (e) { console.log(`  (server/crm-reports.mjs could not be imported: ${String(e?.message || e).slice(0, 120)})`); }
  const pureClient = (id, dubai) => ({ kind: "client", id, companyId: 1, name: `Harness Pure ${id}`, nameKey: `harness pure ${id}`, dubai, clientHandlerAccountId: 3,
    odooPartnerId: null, archived: false, version: 1, createdAt: "2024-01-01T00:00:00.000Z", createdByAccountId: 1, updatedAt: "2024-01-01T00:00:00.000Z", updatedByAccountId: 1 });
  const pureEng = (id, clientId, signedAt, extra = {}) => ({ kind: "engagement", id, companyId: 1, clientId, opportunityId: null, templateId: T.SETUP,
    sale: ONE_SALE(1000), term: { end: "2026-12-31" }, state: "active", workStartedAt: null, workStartedByAccountId: null, signedAt, signedByAccountId: 4,
    depositReceived: null, noticeDays: null, completedAt: null, completedByAccountId: null, cancelled: null, followUp: null, handover: null,
    version: 1, createdAt: signedAt, createdByAccountId: 4, updatedAt: signedAt, updatedByAccountId: 4, ...extra });
  // Window at DAY19: 2025-09-25 .. 2026-09-24. Signed at noon UTC, so the Cairo date is the same day.
  const PURE = [pureClient(1, false), pureClient(2, false), pureClient(3, false), pureClient(4, true),
    pureEng(11, 1, "2025-09-25T12:00:00.000Z"), pureEng(12, 2, "2025-09-24T12:00:00.000Z"), pureEng(13, 3, "2026-09-24T12:00:00.000Z"),
    pureEng(14, 4, "2024-03-10T12:00:00.000Z", { state: "completed", term: { end: "2024-06-30" }, completedAt: "2024-07-01T12:00:00.000Z", completedByAccountId: 4 })];
  const report19 = reports && typeof reports.crmReport === "function"
    ? safe(() => reports.crmReport(PURE, { companyId: 1, today: DAY19, nowMs: Date.parse(`${DAY19}T12:00:00Z`), exchangeRate: null, floorPercent: 12 }))
    : "crmReport not exported";
  check("19 crmReport at both window edges: signed on the first day (2025-09-25) and on today count; the day before does not",
    "window=2025-09-25..2026-09-24 unattributed=2",
    report19 && typeof report19 === "object" ? `window=${report19.window?.from}..${report19.window?.to} unattributed=${J(report19.revenueMix?.unattributed)}` : report19);
  const dubai19 = report19 && typeof report19 === "object" ? (report19.dubai?.clients || []).find((c) => c.id === 4) : null;
  check("19 the Dubai grouping: a client whose only engagement is a one-off completed long ago is former (its status says project)",
    "former project", dubai19 ? `${dubai19.group} ${dubai19.status}` : typeof report19 === "string" ? report19 : "client 4 not listed");
  // Round 8: crmFiguresInput is crmReport's first step. Two new clients, each won from a deal created in the window
  // and signed in it (new_client); client 6 is marked "leave out of figures". Marked, client 6 leaves the input with
  // its deal and engagement, and so the revenue mix and the funnel; the same records unmarked count both.
  const pureOpp = (id, clientId) => ({ kind: "opportunity", id, companyId: 1, clientId, templateId: T.SETUP, batchId: id, source: "referral",
    sale: ONE_SALE(1000), stage: "won", term: null, lost: null, existingAtCreation: false,
    history: [{ event: "created", stage: "new", at: "2026-06-01T12:00:00.000Z", byAccountId: 4 }, { event: "moved", stage: "won", at: "2026-06-10T12:00:00.000Z", byAccountId: 4 }],
    version: 2, createdAt: "2026-06-01T12:00:00.000Z", createdByAccountId: 4, updatedAt: "2026-06-10T12:00:00.000Z", updatedByAccountId: 4 });
  const FIG19 = [pureClient(5, false), { ...pureClient(6, false), excludeFromFigures: true }, pureOpp(21, 5), pureOpp(22, 6),
    pureEng(31, 5, "2026-06-15T12:00:00.000Z", { opportunityId: 21 }), pureEng(32, 6, "2026-06-15T12:00:00.000Z", { opportunityId: 22, sale: ONE_SALE(4000) })];
  const unmarked19 = FIG19.map((r) => (r.kind === "client" && r.id === 6 ? { ...r, excludeFromFigures: false } : r));
  const figures19 = (recs) => {
    if (!reports || typeof reports.crmReport !== "function") return "crmReport not exported";
    const r = safe(() => reports.crmReport(recs, { companyId: 1, today: DAY19, nowMs: Date.parse(`${DAY19}T12:00:00Z`), exchangeRate: null, floorPercent: 12 }));
    if (!r || typeof r !== "object") return String(r);
    const reached = (key) => (Array.isArray(r.funnel?.stages) ? r.funnel.stages : []).find((s) => s?.key === key)?.reached;
    return `newClient=${r.revenueMix?.new_client?.count}/${J(r.revenueMix?.new_client?.totals?.egp ?? null)} cohort=${r.funnel?.cohort} won=${reached("won")} signed=${reached("signed")}`;
  };
  const input19 = reports && typeof reports.crmFiguresInput === "function"
    ? safe(() => reports.crmFiguresInput(FIG19).map((r) => r.id).join(",")) : "crmFiguresInput not exported";
  check("19 crmFiguresInput feeding crmReport: marked, client 6 leaves with its deal and engagement (the input, the revenue mix, the funnel); unmarked, both count",
    "input=5,21,31 | marked newClient=1/1000 cohort=1 won=1 signed=1 | unmarked newClient=2/5000 cohort=2 won=2 signed=2",
    `input=${input19} | marked ${figures19(FIG19)} | unmarked ${figures19(unmarked19)}`);

  // ══ 20: text rows ══════════════════════════════════════════════════════════════════════════════
  console.log("== 20 text");
  const FORBIDDEN = ["executeOdoo", "searchReadOdoo", "callOdoo", "getOdooUid", "odooUserLinkForAccount", "odooUserIdForAccount",
    "odooUidByAccountKey", "isExactAdministrator", "settingsAdministratorOnly"];
  const INDEX_IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["'`]\.\/index\.js["'`]/;
  const textOf = (rel) => { const file = path.join(APP, ...rel.split("/")); return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null; };
  for (const rel of ["server/crm-engagements.mjs", "server/crm-reports.mjs"]) {
    const text = textOf(rel);
    const found = text === null ? ["the module is absent"] : [...FORBIDDEN.filter((w) => text.includes(w)), ...(INDEX_IMPORT.test(text) ? ["an import of ./index.js"] : [])];
    check(`20 ${rel} names none of the Odoo helpers or admin predicates and does not import ./index.js`, "none", found.length ? found.join(", ") : "none");
  }
  const reportsText = textOf("server/crm-reports.mjs");
  const specifiers = reportsText === null ? null
    : [...reportsText.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["'`]([^"'`]+)["'`]/g)].map((m) => m[1]);
  const IO = /^(?:node:)?(?:fs|fs\/promises|path|http|https|http2|net|tls|dgram|dns|dns\/promises|child_process|worker_threads|undici)$/;
  check("20 server/crm-reports.mjs imports no fs, path or network module", "none",
    specifiers === null ? "the module is absent" : (specifiers.filter((s) => IO.test(s)).join(", ") || "none"));
  const indexText = textOf("server/index.js") || "";
  // 17 since the role split (rebased onto 330b850): + DELETE of a disabled account, POST /accounts/:id/status and the
  // closing-notice audience, the three Administrator boundaries docs/uid1739-company-scope-matrix.mjs names.
  // 19 since t2/b2-company-scope: + the company-scoped firm-wide write pass (1817, firmWidePassesCompanyScope) and
  // member administration by company (1841, memberOutsideCompany), both named in docs/uid1739-company-scope-matrix.mjs.
  check("20 server/index.js holds exactly 19 occurrences of isExactAdministrator( (comments included)", 19, indexText.split("isExactAdministrator(").length - 1);

  const failed = rows.filter((ok) => !ok).length;
  console.log(`APP=${APP}  mock=:${MOCK_PORT}${BASE_APP ? `  base=${BASE_APP}` : ""}`);
  console.log(`crm-r56: ${rows.length - failed}/${rows.length} passed`);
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
