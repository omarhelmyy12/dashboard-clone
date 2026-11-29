// NEW CRM, ROUNDS 2 AND 3 — the main-path matrix (fast track: the main path of each new feature, nothing more).
//
// Engagements (Start work, Sign, edit, complete, follow-up), the handover queue and Workload, driven through the
// real server/index.js of the tree under test against a scratch DATA_DIR. Odoo is a loopback mock owned by this
// file and STRICT, in the crm-r1b-matrix way: res.users, project.task and project.project answer from a synthetic
// fixture and honour the domain (Polish notation, implicit AND); a dotted field or an operator it does not know
// matches nothing and is logged; a many2many field (user_ids, company_ids) is matched by MEMBERSHIP, so a task
// whose second assignee is the person is found. Every execute_kw call is logged with a sequence number, so the
// Odoo calls of one request can be graded. No .env is read (dotenv points at a path that does not exist), the
// company-pair variable names are built from parts, and every person, client and service name is synthetic.
//
// Rows (boot 1 with CRM_ROLLOUT=all, then boot 2 on the same DATA_DIR):
//   1   the seeded store loads
//   2   Start work (W1): 201, provisional, handover queued; its audit entry; the sequence; the answer's
//       opportunity.engagement; the handover notification reaches the Business Operations Executive
//   3   Start work again: 200 already, nothing added
//   4   refused: an account without full CRM (the handler's check); an account denied crmStartWork (the wrapper)
//   5   the pipeline card carries its engagement; the client's status is "unsigned"
//   6   the handover queue: company scope; the Managing Partner is withheld; a handover-only account opens the page
//   7   Sign (W2) after an edit (W3): the stale engagement version is refused; signed through the Won card's own
//       dialog body (the shipped signDialogFor/cardSignBody), the deposit the edit recorded is kept; a signed deal
//       leaves the board; signing a deal with no engagement, from its card, creates an active one
//   8   Lost: refused once signed; on started work it needs full CRM, and it cancels the engagement
//   9   Complete (W4) takes a one-off out of the queue; follow-up (W5) creates an opportunity, once
//   10  client status: a client with only a cancelled engagement, and one with none, are prospects
//   11  existing client, step 1: a cancelled engagement does not count, a completed one does
//   12  Workload: the Project Manager pool, linking by login = email only, the counts, reads only
//   13  Workload with Odoo down: unknown (null), never zero
//   14  no Odoo write in the whole boot
//   15  boot 2: the store holding engagements loads and is served again
//   16  pure (the shipped functions, imported): the loader, the capabilities, the page rule
//   17  text: the two new server modules reach Odoo only through their context and hold no admin predicate
//
// Run:  node docs/crm-r23-matrix.mjs        Env: CRM_APP (app under test; default the repo holding this file)
// Exit: 0 every row passes · 1 a row fails · 2 could not look (setup, a boot, or the fixture sign-in failed).
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(process.env.CRM_APP || path.join(HERE, ".."));
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), "crm-r23-"));
const DATA_DIR = path.join(SCRATCH, "data"); const SESSION_DIR = path.join(SCRATCH, "sessions");
// A per-run password: a server this run did not spawn holds no account with it (the identity check in boot()).
const PW = `CrmR23-${crypto.randomBytes(9).toString("hex")}!`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((resolve, reject) => { const s = net.createServer(); s.once("error", reject); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const J = (v) => JSON.stringify(v === undefined ? null : v);
class CouldNotLook extends Error {}

const rows = [];
function check(name, want, got) {
  const w = J(want); const g = J(got); const ok = w === g;
  rows.push(ok); console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  want=${w} got=${g}`}`);
}

// ── dates: "today" in the CRM's time zone (the plan's Q34 default), from the clock, never from an answer ──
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
const THIS_MONTH = TODAY.slice(0, 7);

// ── fixture people (emails <key>@crm-r23.example.test: no _ % or backslash, so an =ilike needs no escape) ──
const PEOPLE = [
  { key: "admin", id: 1, name: "Harness Administrator", roleKey: "admin", position: "Administrator" },
  { key: "ceo", id: 2, name: "Harness Managing Partner", roleKey: "ceo", roleTemplateKey: "company_ceo", companyId: 1, position: "Managing Partner" },
  { key: "coo", id: 3, name: "Harness Head of Partnerships", roleKey: "coo", roleTemplateKey: "partnerships_operations", companyId: 1, position: "Head of Partnerships & Operations" },
  { key: "se", id: 4, name: "Harness Senior Executive", roleKey: "operations", roleTemplateKey: "crm_executive", companyId: 1, position: "Sr. Executive - Strategic Partnerships & Executive Office" },
  { key: "boe1", id: 6, name: "Harness Business Ops One", roleKey: "operations", roleTemplateKey: "business_operations", companyId: 1, position: "Business Operations Executive" },
  { key: "om", id: 7, name: "Harness Operations Manager", roleKey: "operations", roleTemplateKey: "operations_manager", companyId: 1, position: "Operations Manager - Audit & Tax" },
  { key: "tm", id: 8, name: "Harness Tax Manager", roleKey: "manager", roleTemplateKey: "staff_oversight", companyId: 1, position: "Tax Manager" },
  { key: "ts", id: 9, name: "Harness Tax Supervisor", roleKey: "manager", roleTemplateKey: "staff_oversight", companyId: 1, position: "Tax Supervisor" },
  { key: "pipe", id: 11, name: "Harness Pipeline Only", roleKey: "operations", roleTemplateKey: "crm_executive", companyId: 1, position: "Sr. Executive - Strategic Partnerships & Executive Office", deny: ["crmFull"] },
  { key: "nostart", id: 12, name: "Harness No Start Work", roleKey: "operations", roleTemplateKey: "crm_executive", companyId: 1, position: "Sr. Executive - Strategic Partnerships & Executive Office", deny: ["crmStartWork"] },
  { key: "boe2", id: 14, name: "Harness Business Ops Two", roleKey: "operations", roleTemplateKey: "business_operations", companyId: 2, position: "Business Operations Executive" },
  // Handover only: every other CRM key denied, so the page opens through crmHandover alone (finding 7).
  { key: "hoonly", id: 15, name: "Harness Handover Only", roleKey: "operations", roleTemplateKey: "business_operations", companyId: 1, position: "Business Operations Executive",
    deny: ["crmPipeline", "crmFull", "crmStartWork", "crmSign"] },
  { key: "satl", id: 18, name: "Harness Team Leader", roleKey: "manager", roleTemplateKey: "staff_oversight", companyId: 2, position: "Sr. Accountant - Team Leader" },
];
const BY = Object.fromEntries(PEOPLE.map((p) => [p.key, p]));
const email = (p) => `${p.key}@crm-r23.example.test`;

// ── the store seed: three ready templates, company-1 clients A-D and company-2 client E, three Won deals ──
const T = { REC: `tpl_${"d1".repeat(16)}`, ONE_A: `tpl_${"e2".repeat(16)}`, ONE_B: `tpl_${"f3".repeat(16)}` };
const tpl = (id, name, family, suggestedType) => ({ id, name, builtin: false, archived: false, crm: { family, suggestedType },
  stages: { "Harness Stage": [{ name: "Harness task", requires: "message" }] } });
const TEMPLATES = [tpl(T.REC, "Harness VAT Filing", "tax", "recurring"), tpl(T.ONE_A, "Harness Company Setup", "corporate", "one_time"),
  tpl(T.ONE_B, "Harness Audit Review", "audit", "one_time")];
const ID = { A: 1, B: 2, C: 3, D: 4, E: 5, O1: 6, O2: 7, O3: 8 };
const SEED_HIGH = 8;
const REC_SALE = (amount) => ({ type: "recurring", basis: "per_month", amount, currency: "EGP" });
const ONE_SALE = (amount) => ({ type: "one_time", basis: "total", amount, currency: "EGP" });

// ── the loopback Odoo mock (ephemeral port) ────────────────────────────────────────────────────────
const CO = { 1: "Harness Company One", 2: "Harness Company Two" };
const m2o = (id, name) => [id, name];
const USERS = [
  { id: 2, name: "Harness Integration User", login: "integration@crm-r23.example.test", company_ids: [1, 2] },   // the uid `authenticate` answers
  { id: 31, name: "Harness Tax Manager", login: "tm@crm-r23.example.test", company_ids: [1] },                   // login = the account's email
  // The Tax Supervisor's NAME matches this user, but its login is not the account's email: email only, never a name.
  { id: 32, name: "Harness Tax Supervisor", login: "supervisor@elsewhere.example.test", company_ids: [1] },
  { id: 33, name: "Harness Colleague", login: "colleague@crm-r23.example.test", company_ids: [1] },
].map((u) => ({ active: true, share: false, company_id: m2o(u.company_ids[0], CO[u.company_ids[0]]), ...u }));
const OVERDUE_DAY = shiftDay(TODAY, -10); const LATER_DAY = shiftDay(TODAY, 60);
const task = (id, extra) => ({ id, name: `Harness task ${id}`, active: true, project_id: m2o(5101, "Harness Project One"), company_id: m2o(1, CO[1]),
  state: "01_in_progress", stage_id: m2o(11, "In Progress"), date_deadline: false, ...extra });
const TASKS = [
  task(6101, { user_ids: [31], date_deadline: OVERDUE_DAY }),                                 // open, overdue
  task(6102, { user_ids: [33, 31], date_deadline: LATER_DAY }),                               // open: the Tax Manager is the SECOND assignee
  task(6103, { user_ids: [31], date_deadline: TODAY }),                                       // open, due by month end
  task(6104, { user_ids: [31], state: "1_done", date_deadline: TODAY }),                      // closed by its state
  task(6105, { user_ids: [31], stage_id: m2o(12, "Done"), date_deadline: TODAY }),            // closed by its stage name
  task(6106, { user_ids: [31], project_id: m2o(5201, "Harness Project Abroad"), company_id: m2o(2, CO[2]), date_deadline: TODAY }),   // the other company
  task(6107, { user_ids: [31], project_id: false, date_deadline: TODAY }),                    // no project
  task(6108, { user_ids: [32], date_deadline: OVERDUE_DAY }),                                 // the name-alike user's: nobody's here
];
const PROJECTS = [
  { id: 5101, name: "Harness Project One", user_id: m2o(31, "Harness Tax Manager"), company_id: m2o(1, CO[1]), active: true },
  { id: 5102, name: "Harness Project Two", user_id: m2o(31, "Harness Tax Manager"), company_id: m2o(1, CO[1]), active: true },
  { id: 5103, name: "Harness Project Three", user_id: m2o(33, "Harness Colleague"), company_id: m2o(1, CO[1]), active: true },
  { id: 5201, name: "Harness Project Abroad", user_id: m2o(31, "Harness Tax Manager"), company_id: m2o(2, CO[2]), active: true },
];
const TABLES = { "res.users": USERS, "project.task": TASKS, "project.project": PROJECTS };
const MOCK_FIELDS = {
  "res.users": { id: "integer", name: "char", login: "char", active: "boolean", share: "boolean", company_id: "many2one", company_ids: "many2many" },
  "project.task": { id: "integer", name: "char", active: "boolean", user_ids: "many2many", project_id: "many2one", company_id: "many2one",
    state: "selection", stage_id: "many2one", date_deadline: "date" },
  "project.project": { id: "integer", name: "char", user_id: "many2one", company_id: "many2one", active: "boolean" },
};
const X2MANY = new Set(["user_ids", "company_ids"]);
const mock = { usersDown: false, calls: [], seq: 0, unknown: [], writes: [] };
let callSeq = 0;   // the call being answered, so an unknown domain is logged against its request window
const UNKNOWN = Symbol("unknown");
function leafValue(rec, field) {
  if (typeof field !== "string" || field.includes(".")) return UNKNOWN;
  const v = rec[field];
  if (v === undefined) return false;
  return Array.isArray(v) ? v[0] : v;
}
function leafText(rec, field) { const v = rec[field]; return Array.isArray(v) ? String(v[1] ?? "") : (v === false || v == null ? "" : String(v)); }
const likeRe = (pattern, flags, anchored) => {
  const src = String(pattern).split("").map((ch) => ch === "%" ? ".*" : ch === "_" ? "." : ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("");
  return new RegExp(anchored ? `^${src}$` : src, flags);
};
// Numbers compare as numbers; anything else (a date string) as text, so "2026-09-13" < "2026-09-23".
const order = (a, b) => (typeof a === "number" && typeof b === "number" ? a - b : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
const eq = (a, b) => (b === false ? (a === false || a == null) : (a === b || (typeof b === "number" && Number(a) === b)));
function evalLeaf(rec, leaf) {
  if (!Array.isArray(leaf) || leaf.length !== 3) { mock.unknown.push({ seq: callSeq, what: `leaf ${J(leaf)}` }); return false; }
  const [field, op, value] = leaf;
  if ((field === 1 || field === 0) && op === "=") return field === value;
  if (X2MANY.has(field)) {
    // A many2many field matches by MEMBERSHIP (Odoo's reading), never by its first entry.
    const list = Array.isArray(rec[field]) ? rec[field].map(Number) : [];
    switch (op) {
      case "in": return Array.isArray(value) && value.some((x) => list.includes(Number(x)));
      case "not in": return Array.isArray(value) && !value.some((x) => list.includes(Number(x)));
      case "=": return value === false ? list.length === 0 : list.includes(Number(value));
      case "!=": return value === false ? list.length > 0 : !list.includes(Number(value));
      default: mock.unknown.push({ seq: callSeq, what: `operator ${J(op)} on ${field}` }); return false;
    }
  }
  const v = leafValue(rec, field);
  if (v === UNKNOWN) { mock.unknown.push({ seq: callSeq, what: `field ${field}` }); return false; }
  switch (op) {
    case "=": return eq(v, value);
    case "!=": return !eq(v, value);
    case "in": return Array.isArray(value) && value.some((x) => eq(v, x));
    case "not in": return Array.isArray(value) && !value.some((x) => eq(v, x));
    case "ilike": return likeRe(value, "i", false).test(leafText(rec, field));
    case "=ilike": return likeRe(value, "i", true).test(leafText(rec, field));
    case "like": return likeRe(value, "", false).test(leafText(rec, field));
    case "=like": return likeRe(value, "", true).test(leafText(rec, field));
    case ">": return order(v, value) > 0;
    case ">=": return order(v, value) >= 0;
    case "<": return order(v, value) < 0;
    case "<=": return order(v, value) <= 0;
    default: mock.unknown.push({ seq: callSeq, what: `operator ${J(op)}` }); return false;
  }
}
function evalDomain(rec, domain) {
  const terms = Array.isArray(domain) ? domain : [];
  let i = 0;
  const parse = () => {
    const t = terms[i++];
    if (t === "&") { const a = parse(); const b = parse(); return a && b; }
    if (t === "|") { const a = parse(); const b = parse(); return a || b; }
    if (t === "!") return !parse();
    return evalLeaf(rec, t);
  };
  let ok = true;
  while (i < terms.length) { const r = parse(); ok = ok && r; }
  return ok;
}
function project(rec, fields) {
  if (!Array.isArray(fields) || !fields.length) return { ...rec };
  const out = { id: rec.id };
  for (const f of fields) out[f] = f in rec ? rec[f] : false;
  return out;
}
function mockExecute(model, method, args, kwargs) {
  const table = TABLES[model] || null;
  if (method === "fields_get") {
    const f = MOCK_FIELDS[model];
    return f ? Object.fromEntries(Object.entries(f).map(([k, type]) => [k, { string: k, type }])) : {};
  }
  if (["create", "write", "unlink"].includes(method)) {
    mock.writes.push({ model, method });
    return method === "create" ? 8801 + mock.writes.length : true;
  }
  if (!table) {
    if (method === "search_count") return 0;
    if (method === "message_post") return true;
    return [];
  }
  const domain = Array.isArray(args?.[0]) && (args[0].length === 0 || Array.isArray(args[0][0]) || typeof args[0][0] === "string")
    ? args[0] : (kwargs?.domain || []);
  const matching = () => {
    const mentionsActive = J(domain).includes('"active"');
    const activeTest = kwargs?.context?.active_test !== false && !mentionsActive;
    return table.filter((r) => (!activeTest || r.active !== false) && evalDomain(r, domain));
  };
  const page = (list) => {
    const offset = Number(kwargs?.offset) || 0;
    const limit = Number(kwargs?.limit) || 0;
    return limit ? list.slice(offset, offset + limit) : list.slice(offset);
  };
  if (method === "search_read") return page(matching()).map((r) => project(r, kwargs?.fields));
  if (method === "search") return page(matching()).map((r) => r.id);
  if (method === "search_count") return matching().length;
  if (method === "read" || method === "name_get") {
    const ids = (Array.isArray(args?.[0]) ? args[0] : [args?.[0]]).map(Number);
    const found = table.filter((r) => ids.includes(r.id));
    if (method === "name_get") return found.map((r) => [r.id, r.name]);
    const fields = kwargs?.fields || (Array.isArray(args?.[1]) ? args[1] : null);
    return found.map((r) => project(r, fields));
  }
  return [];
}
const mockServer = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => (raw += d));
  req.on("end", () => {
    let payload = null; let id = 1;
    try {
      const { params, id: rid } = JSON.parse(raw || "{}"); id = rid ?? 1;
      if (params?.service === "common") payload = { result: params.method === "version" ? { server_version: "17.0" } : 2 };
      else if (params?.service === "object" && params.method === "execute_kw") {
        const [, , , model, method, args = [], kwargs = {}] = params.args || [];
        const entry = { seq: ++mock.seq, model, method, at: Date.now() };
        mock.calls.push(entry);
        if (model === "res.users" && mock.usersDown) {
          entry.down = true;
          payload = { error: { code: 200, message: "Odoo Server Error", data: { name: "harness.mock", message: "Harness mock: res.users is unreachable." } } };
        } else { callSeq = entry.seq; payload = { result: mockExecute(model, method, args, kwargs) }; }
      } else payload = { result: true };
    } catch { payload = { result: true }; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id, ...payload }));
  });
});
const callsIn = (from, to) => mock.calls.filter((x) => x.seq > from && x.seq <= to);

// ── the server ─────────────────────────────────────────────────────────────────────────────────────
// The company-pair variables, spelled in pieces so that neither firm name is a word in this file (leak rule).
const PAIR_ENV = Object.fromEntries([[["KOZ", "MAN"], "1"], [["BENC", "HMARK"], "2"]].map(([parts, id]) => [`UID1723_${parts.join("")}_COMPANY_ID`, id]));
let MOCK_PORT = 0;
let server = null;   // { proc, port, label, logs, exited, code }
let cookies = new Map();
function serverEnv(port) {
  const baseEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(https?|all|no)_proxy$/i.test(k) && k !== "PORT"
    && !/^(CRM_|ODOO_|AZURE_|UID1723_|ADMIN_)/.test(k)));
  return { ...baseEnv,
    DOTENV_CONFIG_PATH: path.join(SCRATCH, "no-such-dotenv", ".env"), DATA_DIR, SESSION_DIR, API_PORT: String(port),
    NODE_ENV: "development", TMPDIR: SCRATCH, TMP: SCRATCH, TEMP: SCRATCH, NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost",
    ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/crm-r23`), ODOO_DB: "none", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
    ...PAIR_ENV, CRM_ROLLOUT: "all", AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
    APP_BASE_URL: "https://crm-r23.example.test", AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111",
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

// ── the store on disk ──────────────────────────────────────────────────────────────────────────────
const REC = path.join(DATA_DIR, "crm-records.json"); const SEQ = path.join(DATA_DIR, "crm-sequence.json");
const AUDIT = path.join(DATA_DIR, "audit-log.json"); const NOTIFS = path.join(DATA_DIR, "notifications.json");
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return undefined; } };
const listOf = (p) => { const v = readJson(p); return Array.isArray(v) ? v : []; };
const records = () => listOf(REC);
const recById = (id) => records().find((r) => r && r.id === id) || null;
const seqHigh = () => { const v = readJson(SEQ); return v && Number.isSafeInteger(v.highWater) ? v.highWater : "absent"; };
const crmAuditFor = (id) => listOf(AUDIT).filter((e) => e?.category === "crm" && Number(e?.facts?.recordId) === id).length;
// The tray is filtered by targetAccountId (notificationAddressedTo), so a row addressed to an account is in its tray.
const handoverNotesTo = (accountId) => listOf(NOTIFS).filter((n) => n?.type === "crm_handover" && Number(n?.targetAccountId) === accountId).length;
async function eventually(read, ok, ms = 2000) {
  let v = read();
  for (let t = 0; t < ms && !ok(v); t += 100) { await sleep(100); v = read(); }
  return v;
}

// ── routes ─────────────────────────────────────────────────────────────────────────────────────────
const OPPS = "/integrations/crm/opportunities"; const CLIENTS = "/integrations/crm/clients"; const ENGS = "/integrations/crm/engagements";
const HANDOVERS = "/integrations/crm/handovers"; const WORKLOAD = "/integrations/crm/workload"; const ME = "/integrations/odoo/me";
const opp = (id, tail = "") => `${OPPS}/${id}${tail}`;
const eng = (id, tail = "") => `${ENGS}/${id}${tail}`;
const oppVersion = (id) => recById(id)?.version ?? null;   // an INPUT (the version to send), read from disk
const engVersion = (id) => recById(id)?.version ?? null;
async function clientStatuses() {
  const r = await call("se", "GET", CLIENTS);
  return r.status === 200 ? new Map((r.json?.clients || []).map((c) => [c.id, c.status])) : `GET clients ${r.status}`;
}
const statusOf = (map, id) => (typeof map === "string" ? map : map.get(id) ?? "not listed");
const queueWord = (r, engagementId) => (r.status !== 200 ? `status ${r.status}`
  : (r.json?.clients || []).some((c) => (c.engagements || []).some((e) => e.id === engagementId)) ? "listed" : "absent");
const capWord = (me, key) => (me.status === 200 && Array.isArray(me.json?.account?.resolvedCapabilities) ? String(me.json.account.resolvedCapabilities.includes(key)) : `/me ${me.status}`);
const importFrom = (rel) => import(pathToFileURL(path.join(APP, ...rel.split("/"))).href);
// A .jsx module node cannot load: compiled by the app's own esbuild (the one vite uses) into the scratch dir with
// its imports inlined (react and lucide-react too, so nothing is resolved from the scratch dir), then imported.
async function importJsx(rel) {
  const esbuild = createRequire(path.join(APP, "package.json"))("esbuild");
  const out = path.join(SCRATCH, `${path.basename(rel)}.bundled.mjs`);
  await esbuild.build({ entryPoints: [path.join(APP, ...rel.split("/"))], outfile: out, bundle: true, format: "esm", platform: "node",
    jsx: "automatic", logLevel: "silent" });
  return import(pathToFileURL(out).href);
}
const safe =(fn) => { try { return fn(); } catch (e) { return `threw ${String(e?.message || e).slice(0, 80)}`; } };

let exitCode = 0;
try {
  if (!fs.existsSync(path.join(APP, "server", "index.js"))) throw new CouldNotLook(`no server/index.js under CRM_APP=${APP}`);
  // SAFETY: the server calls dotenv. A .env in the app root could carry a real Odoo host and credentials.
  if (fs.existsSync(path.join(APP, ".env"))) throw new CouldNotLook(`a .env file exists in the app root (${APP}); the server would load it. Move it, then run again.`);
  const core = await importFrom("server/crm-core.mjs");
  const roleModel = await importFrom("shared/company-role-model.mjs");
  const perms = await importFrom("src/lib/permissions.js");
  let pipeUi;
  try { pipeUi = await importJsx("src/components/views/CrmPipeline.jsx"); }
  catch (e) { throw new CouldNotLook(`src/components/views/CrmPipeline.jsx could not be compiled and imported: ${String(e?.message || e).slice(0, 300)}`); }
  const nameKey = typeof core.normalizeClientName === "function" ? core.normalizeClientName : (s) => String(s).toLowerCase();

  // The fixture, written before the first boot.
  const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
  fs.mkdirSync(DATA_DIR, { recursive: true }); fs.mkdirSync(SESSION_DIR, { recursive: true });
  fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify(PEOPLE.map((p) => ({
    id: p.id, name: p.name, email: email(p), role: p.position, position: p.position, roleKey: p.roleKey,
    ...(p.roleTemplateKey ? { roleTemplateKey: p.roleTemplateKey } : {}), ...(p.companyId ? { companyId: p.companyId } : {}),
    allowedPages: null, clientId: null, capabilities: [], capabilityOverrides: { allow: [], deny: p.deny ? [...p.deny] : [] },
    status: "active", passwordHash: hash(PW), createdAt: iso(60), invitedBy: "crm-r23 harness" })), null, 1));
  const rolesFixture = path.join(APP, "docs", "fixtures", "settings-admin-only-live-roles-2026-09-19.json");
  if (!fs.existsSync(rolesFixture)) throw new CouldNotLook("the live roles fixture (settings-admin-only-live-roles-2026-09-19.json) is missing");
  fs.copyFileSync(rolesFixture, path.join(DATA_DIR, "roles.json"));
  fs.writeFileSync(path.join(DATA_DIR, "account-sequence.json"), JSON.stringify({ highWater: Math.max(...PEOPLE.map((p) => p.id)) }));
  fs.writeFileSync(path.join(DATA_DIR, "service-templates.json"), JSON.stringify(TEMPLATES, null, 1));
  const client = (id, companyId, name, handler) => ({ kind: "client", id, companyId, name, nameKey: nameKey(name), dubai: false,
    clientHandlerAccountId: handler, odooPartnerId: null, archived: false, version: 1, createdAt: iso(40), createdByAccountId: 1, updatedAt: iso(40), updatedByAccountId: 1 });
  const wonOpp = (id, clientId, templateId, sale, term) => ({ kind: "opportunity", id, companyId: 1, clientId, templateId, batchId: id, source: "referral",
    sale, stage: "won", term, lost: null, existingAtCreation: false,
    history: [{ event: "created", stage: "new", at: iso(20), byAccountId: 4 }, { event: "moved", stage: "won", at: iso(5), byAccountId: 4 }],
    version: 2, createdAt: iso(20), createdByAccountId: 4, updatedAt: iso(5), updatedByAccountId: 4 });
  const TERM_12 = { start: THIS_MONTH, months: 12 };   // this month on: never overdue or due for renewal during the run
  fs.writeFileSync(REC, JSON.stringify([
    client(ID.A, 1, "Harness Client A", 3), client(ID.B, 1, "Harness Client B", 3), client(ID.C, 1, "Harness Client C", 3),
    client(ID.D, 1, "Harness Client D", 3), client(ID.E, 2, "Harness Client E", 14),
    wonOpp(ID.O1, ID.A, T.REC, REC_SALE(1000), TERM_12),
    wonOpp(ID.O2, ID.B, T.ONE_A, ONE_SALE(20000), { end: shiftDay(TODAY, 120) }),
    wonOpp(ID.O3, ID.C, T.REC, REC_SALE(2000), TERM_12),
  ], null, 1));
  fs.writeFileSync(SEQ, JSON.stringify({ highWater: SEED_HIGH }));

  await new Promise((resolve, reject) => { mockServer.once("error", reject); mockServer.listen(0, "127.0.0.1", resolve); });
  MOCK_PORT = mockServer.address().port;

  // ══ boot 1 ════════════════════════════════════════════════════════════════════════════════════
  console.log("== boot 1 (CRM_ROLLOUT=all)");
  await boot("1");
  const writes0 = mock.writes.length;
  check("1 the seeded store loads", `[crm] store=ready records=8 highWater=${SEED_HIGH}`, await logLine("[crm] store="));

  console.log("== 2-4 Start work");
  await cookieFor("se");
  const seq0 = seqHigh();
  const w1 = await call("se", "POST", opp(ID.O1, "/start-work"), { version: oppVersion(ID.O1) });
  const E1 = Number.isSafeInteger(w1.json?.engagement?.id) ? w1.json.engagement.id : null;
  check("2 Start work (se, O1): 201, a provisional engagement whose handover is queued by Start work",
    "201 provisional queued start_work", `${w1.status} ${w1.json?.engagement?.state} ${w1.json?.engagement?.handover?.state} ${w1.json?.engagement?.handover?.queuedBy}`);
  check("2 ...on disk: the engagement takes the next id and the sequence rose by exactly 1",
    `id=${Number(seq0) + 1} kind=engagement seq=${Number(seq0) + 1}`, `id=${E1} kind=${E1 ? recById(E1)?.kind : "-"} seq=${seqHigh()}`);
  check("2 ...one crm audit entry names the engagement (facts.recordId)", 1, E1 ? crmAuditFor(E1) : "no engagement");
  const oe = w1.json?.opportunity?.engagement;
  check("2 ...the answer's opportunity carries the engagement: provisional, not signed (finding 3)",
    `id=${E1} provisional signed=false`, `id=${oe?.id} ${oe?.state} signed=${oe?.signed}`);
  const notes = await eventually(() => [handoverNotesTo(BY.boe1.id), handoverNotesTo(BY.se.id), handoverNotesTo(BY.ceo.id)], (v) => v[0] > 0);
  check("2 ...the handover notification: one in the Business Operations Executive's tray (boe1), none for the actor (se) or the Managing Partner (ceo)",
    "boe1=1 se=0 ceo=0", `boe1=${notes[0]} se=${notes[1]} ceo=${notes[2]}`);

  const count1 = records().length;
  const w1b = await call("se", "POST", opp(ID.O1, "/start-work"), { version: oppVersion(ID.O1) });
  check("3 Start work again: 200 already, the same engagement, nothing added",
    `200 already=true id=${E1} records=${count1}`, `${w1b.status} already=${w1b.json?.already} id=${w1b.json?.engagement?.id} records=${records().length}`);

  const p4 = await call("pipe", "POST", opp(ID.O1, "/start-work"), { version: oppVersion(ID.O1) });
  check("4 an account without full CRM (pipe, crmFull denied): 403 CAPABILITY_DISABLED from the handler, nothing written",
    `403 CAPABILITY_DISABLED records=${count1}`, `${ans(p4)} records=${records().length}`);
  const n4 = await call("nostart", "POST", opp(ID.O1, "/start-work"), { version: oppVersion(ID.O1) });
  check("4 an account denied crmStartWork (nostart): the shared wrapper's 403 with no code, nothing written",
    `403 - records=${count1}`, `${ans(n4)} records=${records().length}`);

  console.log("== 5 the card and the client");
  const g5 = await call("se", "GET", OPPS);
  const card5 = (g5.json?.opportunities || []).find((o) => o.id === ID.O1);
  check("5 GET opportunities (se): the O1 card carries its engagement, provisional",
    "200 provisional", `${g5.status} ${card5 ? card5.engagement?.state ?? "no engagement" : "O1 not listed"}`);
  check("5 GET clients: client A is unsigned", "unsigned", statusOf(await clientStatuses(), ID.A));

  console.log("== 6 the handover queue");
  const q6a = await call("boe1", "GET", HANDOVERS);
  const qA = (q6a.json?.clients || []).find((c) => c.clientId === ID.A);
  check("6 boe1 reads the queue: 200, client A listed with the O1 engagement",
    "200 A/O1 listed", `${q6a.status} ${qA && (qA.engagements || []).some((e) => e.id === E1 && e.opportunityId === ID.O1) ? "A/O1 listed" : "A/O1 absent"}`);
  const q6b = await call("boe2", "GET", HANDOVERS);
  check("6 boe2 (company 2) reads the queue: 200, its own company, without A/O1",
    "200 companyId=2 absent", `${q6b.status} companyId=${q6b.json?.companyId} ${queueWord(q6b, E1)}`);
  const w6 = await call("boe2", "POST", opp(ID.O1, "/start-work"), { version: oppVersion(ID.O1) });
  check("6 boe2 Start work on company 1's O1: 404 NOT_FOUND", "404 NOT_FOUND", ans(w6));
  const q6c = await call("ceo", "GET", HANDOVERS);
  const meCeo = await call("ceo", "GET", ME);
  check("6 the Managing Partner (ceo): the queue answers 403 CAPABILITY_DISABLED; /me lacks crmHandover and holds crmSign",
    "403 CAPABILITY_DISABLED crmHandover=false crmSign=true", `${ans(q6c)} crmHandover=${capWord(meCeo, "crmHandover")} crmSign=${capWord(meCeo, "crmSign")}`);
  const q6d = await call("hoonly", "GET", HANDOVERS);
  const meHo = await call("hoonly", "GET", ME);
  const pageHo = meHo.status === 200 && meHo.json?.account ? String(safe(() => perms.canAccessPage(meHo.json.account, "crm2"))) : `/me ${meHo.status}`;
  check("6 a handover-only account (hoonly): the queue 200 with A/O1; canAccessPage(its /me account, crm2) is true without crmPipeline (finding 7)",
    "200 listed page=true crmPipeline=false", `${q6d.status} ${queueWord(q6d, E1)} page=${pageHo} crmPipeline=${capWord(meHo, "crmPipeline")}`);

  console.log("== 7 Sign");
  const e1v = engVersion(E1);
  const w3 = await call("se", "PATCH", eng(E1), { version: e1v, noticeDays: 90, depositReceived: true });
  check("7 edit (W3) the O1 engagement: notice 90 days, deposit received; 200, engagement version 2",
    "200 version=2 noticeDays=90 depositReceived=true", `${w3.status} version=${w3.json?.engagement?.version} noticeDays=${recById(E1)?.noticeDays} depositReceived=${J(recById(E1)?.depositReceived)}`);
  const s7a = await call("se", "POST", opp(ID.O1, "/sign"), { version: oppVersion(ID.O1), engagementVersion: e1v });
  check("7 Sign (W2) with the engagement version read before the edit: 409 VERSION_CONFLICT, still provisional (finding 22)",
    "409 VERSION_CONFLICT provisional", `${ans(s7a)} ${recById(E1)?.state}`);
  // The Won card's sign button, as the page sends it: the shipped signDialogFor (the dialog as it opens, the box
  // untouched) and cardSignBody, applied to the card as GET opportunities serves it.
  const cardOf = async (id) => ((await call("se", "GET", OPPS)).json?.opportunities || []).find((o) => o.id === id) || null;
  const cardBody = (card) => (!card ? "card not listed"
    : typeof pipeUi.signDialogFor !== "function" || typeof pipeUi.cardSignBody !== "function" ? "signDialogFor/cardSignBody not exported"
      : safe(() => pipeUi.cardSignBody(card, pipeUi.signDialogFor(card))));
  const postCard = (id, body) => (body && typeof body === "object" ? call("se", "POST", opp(id, "/sign"), body) : { status: `no card body (${body})`, json: {} });
  const s7b = await postCard(ID.O1, cardBody(await cardOf(ID.O1)));
  const d7 = recById(E1);
  check("7 Sign from the Won card with the current engagement version: 200, active, the handover left as Start work queued it",
    "200 active queued start_work", `${s7b.status} ${d7?.state} ${d7?.handover?.state} ${d7?.handover?.queuedBy}`);
  check("7 ...the card's box, untouched, did not overwrite the engagement: the deposit the edit recorded is kept, so are the notice days",
    "depositReceived=true noticeDays=90", `depositReceived=${J(d7?.depositReceived)} noticeDays=${d7?.noticeDays}`);
  const listed = async (qs) => { const r = await call("se", "GET", `${OPPS}${qs}`); return r.status !== 200 ? `status ${r.status}` : (r.json?.opportunities || []).some((o) => o.id === ID.O1) ? "listed" : "absent"; };
  check("7 a signed O1 leaves GET opportunities; includeSigned=1 lists it", "default=absent includeSigned=listed",
    `default=${await listed("")} includeSigned=${await listed("?includeSigned=1")}`);
  check("7 client A is retained", "retained", statusOf(await clientStatuses(), ID.A));
  const seqB = seqHigh();
  const s7c = await postCard(ID.O2, cardBody(await cardOf(ID.O2)));
  const E2 = Number.isSafeInteger(s7c.json?.engagement?.id) ? s7c.json.engagement.id : null;
  const d7c = E2 ? recById(E2) : null;
  check("7 Sign O2, which has no engagement, from its card (the box starts unticked): 201, created active with no deposit, its handover queued by the signing",
    `201 id=${Number(seqB) + 1} active depositReceived=false queued sign`,
    `${s7c.status} id=${E2} ${d7c?.state} depositReceived=${J(d7c?.depositReceived)} ${d7c?.handover?.state} ${d7c?.handover?.queuedBy}`);
  const count7 = records().length;
  const s7d = await call("se", "POST", opp(ID.O2, "/sign"), { version: oppVersion(ID.O2) });
  check("7 Sign O2 again: 200 already, nothing added", `200 already=true records=${count7}`, `${s7d.status} already=${s7d.json?.already} records=${records().length}`);

  console.log("== 8 Lost");
  const l8a = await call("se", "POST", opp(ID.O1, "/lost"), { version: oppVersion(ID.O1), reasonKey: "price" });
  check("8 Lost on the signed O1: 409 OPPORTUNITY_SIGNED, O1 not lost", "409 OPPORTUNITY_SIGNED lost=null", `${ans(l8a)} lost=${J(recById(ID.O1)?.lost)}`);
  const w8 = await call("se", "POST", opp(ID.O3, "/start-work"), { version: oppVersion(ID.O3) });
  const E3 = Number.isSafeInteger(w8.json?.engagement?.id) ? w8.json.engagement.id : null;
  check("8 Start work on O3 (se): 201 provisional, in the queue", "201 provisional queue=listed",
    `${w8.status} ${w8.json?.engagement?.state} queue=${queueWord(await call("boe1", "GET", HANDOVERS), E3)}`);
  const l8b = await call("pipe", "POST", opp(ID.O3, "/lost"), { version: oppVersion(ID.O3), reasonKey: "price" });
  check("8 Lost on O3 by an account without full CRM (pipe): 403 CAPABILITY_DISABLED; the work stays started (finding 8)",
    "403 CAPABILITY_DISABLED provisional lost=null", `${ans(l8b)} ${recById(E3)?.state} lost=${J(recById(ID.O3)?.lost)}`);
  const l8c = await call("se", "POST", opp(ID.O3, "/lost"), { version: oppVersion(ID.O3), reasonKey: "price" });
  const d8 = E3 ? recById(E3) : null;
  check("8 Lost on O3 by se: 200; the engagement is cancelled (opportunity_lost) and leaves the queue",
    "200 cancelled opportunity_lost queue=absent", `${l8c.status} ${d8?.state} ${d8?.cancelled?.reasonKey} queue=${queueWord(await call("boe1", "GET", HANDOVERS), E3)}`);

  console.log("== 9 Complete and follow-up");
  const before9 = queueWord(await call("boe1", "GET", HANDOVERS), E2);
  const c9 = await call("se", "POST", eng(E2, "/complete"), { version: engVersion(E2) });
  check("9 Complete (W4) the O2 engagement: 200 completed, and it leaves the queue (finding 9)",
    "200 completed queue before=listed after=absent", `${c9.status} ${recById(E2)?.state} queue before=${before9} after=${queueWord(await call("boe1", "GET", HANDOVERS), E2)}`);
  check("9 client B is a project client", "project", statusOf(await clientStatuses(), ID.B));
  const f9a = await call("se", "POST", eng(E2, "/follow-up"), { version: engVersion(E2), action: "create", templateId: T.REC,
    type: "recurring", basis: "per_month", amount: 1500, source: "existing_client" });
  const FO = Number.isSafeInteger(f9a.json?.opportunity?.id) ? f9a.json.opportunity.id : null;
  const d9 = E2 ? recById(E2) : null;
  check("9 follow-up (W5) create: 201; the new opportunity is at Assessment, and the engagement records it",
    "201 stage=assessment followUp=opportunity linked=true", `${f9a.status} stage=${FO ? recById(FO)?.stage : "-"} followUp=${d9?.followUp?.kind} linked=${FO !== null && d9?.followUp?.opportunityId === FO}`);
  const f9b = await call("se", "POST", eng(E2, "/follow-up"), { version: engVersion(E2), action: "dismiss", note: "Harness note: no further work." });
  check("9 follow-up again: 409 FOLLOW_UP_DONE", "409 FOLLOW_UP_DONE", ans(f9b));

  console.log("== 10-11 client status and the existing-client rule");
  const st10 = await clientStatuses();
  check("10 client C (only a cancelled engagement) and client D (nothing) are prospects", "C=prospect D=prospect", `C=${statusOf(st10, ID.C)} D=${statusOf(st10, ID.D)}`);
  const lead = (clientId, templateId) => call("se", "POST", OPPS, { clientId, source: "referral", services: [{ templateId, type: "one_time", basis: "total", amount: 3000 }] });
  const r11a = await lead(ID.C, T.ONE_A);
  check("11 a lead for C, whose only engagement is cancelled, with another service: 201 at New (finding 2)", "201 new", `${r11a.status} ${r11a.json?.opportunities?.[0]?.stage}`);
  const r11b = await lead(ID.B, T.ONE_B);
  check("11 a lead for B, whose engagement is completed, with a service it has not used: 201 at Assessment", "201 assessment", `${r11b.status} ${r11b.json?.opportunities?.[0]?.stage}`);

  console.log("== 12-13 Workload");
  await cookieFor("boe1");
  const from12 = mock.seq;
  const wl = await call("boe1", "GET", WORKLOAD);
  const to12 = mock.seq;
  const people = Array.isArray(wl.json?.people) ? wl.json.people : [];
  const who = (id) => people.find((p) => p.accountId === id) || null;
  check("12 Workload (boe1): 200, Odoo available, not truncated, the pool not empty",
    "200 available=true truncated=false poolEmpty=false", `${wl.status} available=${wl.json?.odoo?.available} truncated=${wl.json?.odoo?.truncated} poolEmpty=${wl.json?.poolEmpty}`);
  check("12 ...the people are the company's Project Manager positions only (tm 8, ts 9); not om, ceo, admin or satl",
    "8,9", people.map((p) => p.accountId).sort((a, b) => a - b).join(","));
  const tm = who(BY.tm.id);
  // Open: not 1_done, not on a "Done" stage, with a project, in company 1 — the task where the Tax Manager is the
  // SECOND assignee included. Overdue: before today. Due by month end: today to the month's last day (the
  // shipped rule keeps the two apart, so the overdue task is not counted again). Projects: owned in company 1.
  check("12 ...the Tax Manager, linked by login = email: 3 open, 1 overdue, 1 due by month end, 2 projects, in the company",
    "linked open=3 overdue=1 dueByMonthEnd=1 projects=2 inCompany=true",
    `${tm?.link} open=${tm?.openTasks} overdue=${tm?.overdue} dueByMonthEnd=${tm?.dueByMonthEnd} projects=${tm?.ownedProjects} inCompany=${tm?.odooUserInCompany}`);
  const ts = who(BY.ts.id);
  check("12 ...the Tax Supervisor, whose NAME matches an Odoo user with another login, is not linked: every count null",
    "not_linked open=null overdue=null dueByMonthEnd=null projects=null",
    `${ts?.link} open=${J(ts?.openTasks)} overdue=${J(ts?.overdue)} dueByMonthEnd=${J(ts?.dueByMonthEnd)} projects=${J(ts?.ownedProjects)}`);
  const methods12 = [...new Set(callsIn(from12, to12).map((x) => `${x.model}.${x.method}`))].sort();
  const others12 = methods12.filter((m) => !/\.(search_read|read)$/.test(m));
  check("12 ...the request sent Odoo only search_read and read, including a project.task search_read",
    "only search_read/read, project.task.search_read=yes",
    `${others12.length ? `also ${others12.join(",")}` : "only search_read/read"}, project.task.search_read=${methods12.includes("project.task.search_read") ? "yes" : "no"}`);
  const unknown12 = mock.unknown.filter((u) => u.seq > from12 && u.seq <= to12).map((u) => u.what);
  check("12 ...the mock evaluated every domain the request sent (an unknown field or operator matches nothing)", "none", unknown12.length ? [...new Set(unknown12)].join("; ") : "none");

  mock.usersDown = true;
  const wd = await call("boe1", "GET", WORKLOAD);
  mock.usersDown = false;
  const counts13 = (Array.isArray(wd.json?.people) ? wd.json.people : []).flatMap((p) => [p.openTasks, p.dueByMonthEnd, p.overdue, p.ownedProjects]);
  check("13 Workload with Odoo's res.users unreachable: 200, unavailable (ODOO_UNAVAILABLE), both people listed, every count null (never 0)",
    "200 available=false code=ODOO_UNAVAILABLE people=2 counts=all null",
    `${wd.status} available=${wd.json?.odoo?.available} code=${wd.json?.odoo?.code} people=${(wd.json?.people || []).length} counts=${counts13.length && counts13.every((v) => v === null) ? "all null" : J(counts13)}`);

  check("14 no Odoo write (create, write or unlink) reached the mock during boot 1", writes0, mock.writes.length);

  // ══ boot 2: the same DATA_DIR ═════════════════════════════════════════════════════════════════
  console.log("== 15 boot 2 (same DATA_DIR)");
  await stop();
  const onDisk = records(); const highOnDisk = seqHigh();
  const engIds = onDisk.filter((r) => r?.kind === "engagement" && r.companyId === 1).map((r) => r.id).sort((a, b) => a - b);
  await boot("2");
  check("15 the store holding engagements loads: store=ready with the records and sequence on disk",
    `[crm] store=ready records=${onDisk.length} highWater=${highOnDisk}`, await logLine("[crm] store="));
  const g15 = await call("se", "GET", `${ENGS}?includeCancelled=1`);
  check("15 ...and the engagements are served again (three: active, completed, cancelled)",
    `200 n=3 ids=${engIds.join(",")}`, `${g15.status} n=${(g15.json?.engagements || []).length} ids=${(g15.json?.engagements || []).map((e) => e.id).sort((a, b) => a - b).join(",")}`);
  await stop();

  // ══ pure rows: the shipped functions, imported ══════════════════════════════════════════════════
  console.log("== 16 pure");
  const validate = typeof core.validateCrmRecords === "function" ? core.validateCrmRecords : null;
  const pureEng = (extra = {}) => ({ kind: "engagement", id: 3, companyId: 1, clientId: 1, opportunityId: 2, templateId: T.REC,
    sale: REC_SALE(1000), term: TERM_12, state: "provisional", workStartedAt: iso(1), workStartedByAccountId: 4, signedAt: null, signedByAccountId: null,
    depositReceived: null, noticeDays: 60, completedAt: null, completedByAccountId: null, cancelled: null, followUp: null,
    handover: { state: "queued", queuedAt: iso(1), queuedByAccountId: 4, queuedBy: "start_work" },
    version: 1, createdAt: iso(1), createdByAccountId: 4, updatedAt: iso(1), updatedByAccountId: 4, ...extra });
  const pureStore = (engagement) => [client(1, 1, "Harness Pure Client", 3), client(5, 2, "Harness Pure Abroad", 14),
    wonOpp(2, 1, T.REC, REC_SALE(1000), TERM_12), engagement, { kind: "future", id: 4 }];
  const verdict = (value) => (validate ? safe(() => { const r = validate(value); return r?.ok === true ? "ok" : r?.ok === false ? "refused" : `answer ${J(r).slice(0, 40)}`; }) : "validateCrmRecords not exported");
  check("16 validateCrmRecords: an engagement and an unknown kind (\"future\") are accepted; the same engagement in the other company is refused",
    "ok refused", `${verdict(pureStore(pureEng()))} ${verdict(pureStore(pureEng({ companyId: 2 })))}`);
  const has = (list, key) => (Array.isArray(list) ? String(list.includes(key)) : `not a list (${J(list).slice(0, 30)})`);
  const boCaps = safe(() => roleModel.resolveCapabilities({ id: 6, roleKey: "operations", roleTemplateKey: "business_operations", companyId: 1,
    capabilities: [], capabilityOverrides: { allow: [], deny: [] } }, [{ key: "operations", label: "Operations", actions: ["viewDashboard"], capabilitySchemaVersion: 1 }]));
  check("16 resolveCapabilities: business_operations on a v1-stamped operations row keeps crmHandover, crmStartWork and crmSign (the row's own omissions still apply)",
    "crmHandover=true crmSign=true crmStartWork=true viewInsights=false",
    `crmHandover=${has(boCaps, "crmHandover")} crmSign=${has(boCaps, "crmSign")} crmStartWork=${has(boCaps, "crmStartWork")} viewInsights=${has(boCaps, "viewInsights")}`);
  const ceoCaps = roleModel.ROLE_TEMPLATE_BY_KEY?.company_ceo?.capabilities;
  check("16 the company_ceo template lacks crmHandover and holds crmStartWork and crmSign (Q45)",
    "crmHandover=false crmSign=true crmStartWork=true", `crmHandover=${has(ceoCaps, "crmHandover")} crmSign=${has(ceoCaps, "crmSign")} crmStartWork=${has(ceoCaps, "crmStartWork")}`);
  const page = (caps) => (typeof perms.canAccessPage === "function" ? safe(() => perms.canAccessPage({ resolvedCapabilities: caps }, "crm2")) : "canAccessPage not exported");
  check("16 canAccessPage(crm2): true with crmHandover alone, false with crmFull alone", [true, false], [page(["crmHandover"]), page(["crmFull"])]);

  // ══ text row: the new modules reach Odoo only through ctx.odoo / ctx.odooUid (round 4b: and ctx.odooWrite), and hold no admin predicate ══
  console.log("== 17 text");
  const FORBIDDEN = ["executeOdoo", "searchReadOdoo", "callOdoo", "getOdooUid", "odooUserLinkForAccount", "odooUserIdForAccount",
    "odooUidByAccountKey", "isExactAdministrator", "settingsAdministratorOnly"];
  const INDEX_IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["'`]\.\/index\.js["'`]/;
  // Round 4b adds the handover runner, which imports only core and the vocabulary.
  for (const rel of ["server/crm-engagements.mjs", "server/crm-handover.mjs", "server/crm-handover-run.mjs"]) {
    const file = path.join(APP, ...rel.split("/"));
    const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
    const found = text === null ? ["the module is absent"] : [...FORBIDDEN.filter((w) => text.includes(w)), ...(INDEX_IMPORT.test(text) ? ["an import of ./index.js"] : [])];
    check(`17 ${rel} names none of the Odoo helpers or admin predicates and does not import ./index.js`, "none", found.length ? found.join(", ") : "none");
  }

  const failed = rows.filter((ok) => !ok).length;
  console.log(`APP=${APP}  mock=:${MOCK_PORT}`);
  console.log(`crm-r23: ${rows.length - failed}/${rows.length} passed`);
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
