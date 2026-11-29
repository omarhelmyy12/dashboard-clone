// THE SWITCH-OVER REHEARSAL: docs/switch-over-runbook.md's host trial (B4), boot A (W6-W8), the test data (T1-T5),
// the two settings restarts (S1, S2), the after-checks (X1-X5) and the three rollbacks (R-S2, R-S1, R-A), run end to
// end on a COPY of the live stores, with this tree's build (and, for R-A, the live build 2a72930), against a loopback
// Odoo mock.
//
// Why it exists: the runbook's host trial (B4, B5) starts the build but sends no HTTP request, so the mark, the Reports
// route, the retire, the Odoo sign-in after S1 and the rollbacks would first be tried in the window itself. Here each
// one is driven over HTTP through the real server/index.js, and every tool step runs tools/live/crm-switch-check.mjs
// with the arguments the runbook gives it, W6's journal comparison against the B4 trial's lines included.
//
// NOTHING LIVE, AND NO PRODUCTION DATA ON THE NETWORK, held by code:
//   - the live-store copy is only read: it is hashed before and after (the run fails if one byte changed) and copied
//     to a fresh temp folder; every server and every tool run is pointed at the temp copy, which is deleted at the
//     end, and on SIGINT, SIGTERM or SIGHUP too (the servers and tool runs are stopped first);
//   - every server binds 127.0.0.1 only. server/index.js listens with a port only, which binds every interface; the
//     committed preload tools/live/preload-loopback.mjs (the same file the runbook's host trial loads, B4 and B5),
//     loaded with node --import, rebinds every TCP listen to 127.0.0.1 and prints what server.address() reports. A
//     report of any other address stops that server at once, and each boot grades the report before any request;
//   - before any server starts, the temp copy's accounts.json keeps no credential of a person: every password hash
//     but the two trial accounts' is replaced with the hash of a random secret that is thrown away, and every
//     invitation and reset token is nulled. The two trial accounts, the Administrator (#1) and one crmHandover holder
//     from the approved table, get this run's random passwords. No other store edit is made by this file;
//   - no real .env is read: a boot's DOTENV_CONFIG_PATH names either a path that does not exist (the B4 trial) or a
//     one-line file this run writes in its temp folder (the monthly setting, which the host reads from its .env);
//     every other variable is passed explicitly, and the run refuses to start if either app tree holds a .env;
//   - Odoo is a mock on 127.0.0.1 owned by this file (ODOO_URL passes docs/lib/odoo-loopback.mjs). It answers the
//     reads the app makes, REFUSES every other method with an error, and counts each one as a write (the run requires
//     none). It accepts only this run's random API key, so a sign-in that works proves which credential was used. The
//     B4 trial's dead Odoo is a path of the same mock that answers nothing but errors, so a call to it is counted too;
//   - it prints ids, counts, keys and times. Account names and emails, and local paths, are redacted from every line
//     it prints, the server journal and the tool output included.
// Ports: 6103 (mock), 6104 (boot A), 6105 (S1), 6106 (S2), 6107 (R-S2), 6108 (R-S1), 6109 (the B4 trial, then R-A),
// and no other. Each server proves it is this run's: its port was free on 127.0.0.1 and on every interface before it
// started, it printed the listen line itself, and it signs the Administrator in with this run's random trial
// password, which no other server's accounts file holds.
//
// Not a test, and no sweep runs it (it is not under docs/). Run it before the window, and again on the frozen commit
// (runbook F2a), on a fresh copy of the stores:
//   node tools/rehearse-switch-over.mjs --live-copy <folder holding the live stores>
//     --approved-table <approved-table-19da721c.json> --rollback-app <a clean tree at 2a72930, with node_modules>
// Optional: --app <tree> (default: the tree holding this file).
// Exit: 0 every graded row passed; 1 a row failed; 2 could not run (setup, a port, a boot, a refusal, an interrupt).
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loopbackOdooUrl } from "../docs/lib/odoo-loopback.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
// The B4 trial runs first and alone, so R-A, which runs last, reuses its port.
const PORTS = Object.freeze({ MOCK: 6103, A: 6104, S1: 6105, S2: 6106, RS2: 6107, RS1: 6108, RA: 6109, TRIAL: 6109 });
const PORT_LIST = Object.freeze([...new Set(Object.values(PORTS))].sort((x, y) => x - y));
// The live build, and the rollback target (runbook "Names and values": PREV_FULL).
const PREV_FULL = "2a72930ac7ee5959f3355b463711b727c80b1345";
// Written down, as tools/live/crm-switch-check.mjs writes them: the six CRM keys, and the fields that let a link
// set a password (the server stores only the tokens' hashes, and nulls them itself when a token is used).
const CRM_KEYS = Object.freeze(["crmPipeline", "crmFull", "crmStartWork", "crmSign", "crmHandover", "crmAssignPm"]);
const TOKEN_FIELDS = Object.freeze(["inviteToken", "inviteTokenHash", "passwordResetTokenHash"]);
// The approved table's pinned hash (docs/switch-over-runbook.md, "Names and values").
const APPROVED_TABLE_SHA256 = "2b9a0c5d6c0316656f1ab1f0c8e9cf0394c2febc82f8cd28fa0983bcd46d4a88";
// The window's records (runbook "Names and values"): engagement 3 is the real queued handover; client 4, opportunity 5,
// engagement 6 and delivery row 11 are the supervised session's test records; rows 4-10 are the seven VAT clients.
const ENG3 = 3; const CLIENT4 = 4; const ENG6 = 6; const ROW11 = 11; const PROJECT88 = 88;
const VAT_ROWS = Object.freeze([4, 5, 6, 7, 8, 9, 10]);
const VAT_PROJECTS = Object.freeze([73, 74, 75, 76, 77, 78, 79]);
const RETIRE_REASON = "Test delivery row from the supervised handover; its project was removed.";
// The Odoo side of the mock: the integration user and the two Project Managers' Odoo users (account -> uid), as
// recorded at the supervised session (company 1's pool: #3 uid 46, #4 uid 41; the integration user sees companies 1
// and 2).
const INTEGRATION_UID = 59;
const PM_ODOO_UIDS = Object.freeze({ 3: 46, 4: 41 });
const RETIRED_CAPABILITIES = Object.freeze(["viewCrm", "viewActivity", "viewLostClients", "addLead",
  "assignProjectManager", "assignClientHandler", "startAssignedProject"]);
// The one allowlisted database and the company-pair variables, spelled in pieces so no firm name is a word here.
const ALLOWLISTED_DB = ["koz", "man", "db"].join("");
const PAIR_ENV = Object.fromEntries([[["KOZ", "MAN"], "1"], [["BENC", "HMARK"], "2"]].map(([parts, id]) => [`UID1723_${parts.join("")}_COMPANY_ID`, id]));
const LISTEN_MARK = "API running on http";
const TRIGGER_RE = /^\[monthly-engagements\] startup trigger skipped: AUTO_MONTHLY_ENGAGEMENTS_DISABLED — /;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = (v) => JSON.stringify(v === undefined ? null : v);
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const canon = (v) => (Array.isArray(v) ? `[${v.map(canon).join(",")}]` : v && typeof v === "object"
  ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(",")}}` : JSON.stringify(v ?? null));
const secs = (ms) => (ms === null || ms === undefined || !Number.isFinite(ms) ? "-" : `${(ms / 1000).toFixed(2)} s`);
const triggerAfter = (h) => (h.triggerMs === null || h.listenMs === null ? "none within 15 s" : `+${secs(h.triggerMs - h.listenMs)}`);
class CouldNotRun extends Error {}

// ── arguments ─────────────────────────────────────────────────────────────────────────────────────────
function parseArgs(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i += 1) {
    const k = argv[i];
    if (!["--live-copy", "--approved-table", "--app", "--rollback-app"].includes(k)) throw new CouldNotRun(`unknown argument ${JSON.stringify(k)}`);
    if (i + 1 >= argv.length) throw new CouldNotRun(`${k} needs a value`);
    a[k] = argv[++i];
  }
  for (const k of ["--live-copy", "--approved-table", "--rollback-app"]) if (!a[k]) throw new CouldNotRun(`${k} is required`);
  return a;
}
// A tree's commit, by git (read-only): { head, dirty }, or null when git cannot say. dirty counts untracked files too
// (named explicitly, so a status.showUntrackedFiles=no setting cannot hide them): an untracked file in the R-A tree
// is code 2a72930 does not have (a server/ module, say), and "a clean tree at 2a72930" must exclude it.
function gitState(tree) {
  const git = (args) => execFileSync("git", ["-C", tree, ...args], { encoding: "utf8", timeout: 20000, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }).trim();
  try { return { head: git(["rev-parse", "HEAD"]), dirty: git(["status", "--porcelain", "--untracked-files=all"]).length > 0 }; } catch { return null; }
}

// ── output: every printed line is redacted ─────────────────────────────────────────────────────────────
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
let REDACTIONS = [];
function addRedaction(value, label) {
  const v = String(value ?? "").trim();
  if (v.length >= 3) REDACTIONS.push([v, label]);
  REDACTIONS.sort((x, y) => y[0].length - x[0].length);
}
function redact(text) {
  let t = String(text);
  for (const [v, label] of REDACTIONS) t = t.replace(new RegExp(escapeRe(v), "gi"), label);
  t = t.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "<email>");
  t = t.replace(/[A-Za-z]:(?:\\\\|\\|\/)+Users(?:\\\\|\\|\/)+[^\\/\s"'`,;)]+/gi, "<home>");
  t = t.replace(/\/home\/[^/\s"'`,;)]+/g, "<home>");
  return t;
}
const out = (s = "") => console.log(redact(s));
const counts = { PASS: 0, FAIL: 0 };
const failed = [];
function grade(ok, label, detail) {
  counts[ok ? "PASS" : "FAIL"] += 1;
  if (!ok) failed.push(label);
  out(`${ok ? "PASS" : "FAIL"}  ${label}${detail !== undefined && detail !== "" ? `: ${detail}` : ""}`);
  return ok;
}
const info = (label, detail) => out(`INFO  ${label}${detail !== undefined && detail !== "" ? `: ${detail}` : ""}`);
const section = (title) => { out(""); out(`== ${title}`); };
const SUMMARY = [];
const note = (line) => SUMMARY.push(line);

// ── files ─────────────────────────────────────────────────────────────────────────────────────────────
function walk(dir, base = dir) {
  const outList = [];
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) outList.push(...walk(p, base));
    else if (d.isFile()) outList.push(path.relative(base, p).split(path.sep).join("/"));
  }
  return outList.sort();
}
const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
function hashTree(dir) {
  const m = new Map();
  for (const rel of walk(dir)) m.set(rel, sha256(fs.readFileSync(path.join(dir, ...rel.split("/")))));
  return m;
}
const sameHashes = (a, b) => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return undefined; } };
const listIn = (dir, name) => { const v = readJson(path.join(dir, name)); return Array.isArray(v) ? v : []; };
const rowById = (rows, id) => rows.find((r) => r && Number(r.id) === id) || null;
const recOf = (records, kind, id) => records.find((r) => r && r.kind === kind && r.id === id) || null;

// The app's password scheme (server/index.js hashPassword: scrypt, a 16-byte hex salt, "salt:hash"), as the matrices
// write it. The sign-in (server/index.js verifyPassword) is what proves it: a wrong scheme cannot sign in.
function scryptHash(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  return `${salt}:${crypto.scryptSync(String(password), salt, 64).toString("hex")}`;
}
// The temp copy keeps no credential of a person. Every password hash but the trial accounts' becomes the hash of a
// random secret nobody keeps (unusable, and still in the app's own form, so no boot check meets a malformed record);
// an account with no password keeps none. Every invitation and reset token is nulled. The trial accounts get this
// run's passwords. Only those fields change (proved below), and the file is written as the app writes it.
function scrubAccounts(dataDir, trial /* Map: account id -> this run's password */) {
  const file = path.join(dataDir, "accounts.json");
  const text = fs.readFileSync(file, "utf8");
  const before = JSON.parse(text);
  if (!Array.isArray(before)) throw new CouldNotRun("accounts.json is not a list");
  for (const id of trial.keys()) {
    const acc = before.find((a) => a && Number(a.id) === id);
    if (!acc) throw new CouldNotRun(`accounts.json holds no account #${id}`);
    if (acc.status !== "active") throw new CouldNotRun(`account #${id} is not active`);
    if (typeof acc.passwordHash !== "string" || !acc.passwordHash) throw new CouldNotRun(`account #${id} has no password to replace`);
  }
  let unusable = 0; let tokens = 0;
  const after = before.map((a) => {
    if (!a || typeof a !== "object") return a;
    const b = { ...a };
    if (trial.has(Number(a.id))) b.passwordHash = scryptHash(trial.get(Number(a.id)));
    else if (typeof a.passwordHash === "string" && a.passwordHash) { b.passwordHash = scryptHash(crypto.randomBytes(32).toString("hex")); unusable += 1; }
    for (const k of TOKEN_FIELDS) if (k in b && b[k] !== null) { b[k] = null; tokens += 1; }
    return b;
  });
  const mask = (list) => list.map((a) => (a && typeof a === "object"
    ? { ...a, passwordHash: null, ...Object.fromEntries(TOKEN_FIELDS.filter((k) => k in a).map((k) => [k, null])) } : a));
  if (after.length !== before.length || canon(mask(after)) !== canon(mask(before))) throw new CouldNotRun("the scrub would change more than the password and token fields");
  const nl = text.endsWith("\n") ? "\n" : "";
  fs.writeFileSync(file, JSON.stringify(after, null, 2) + nl);
  return { accounts: before.length, trial: trial.size, unusable, tokens, sameLayout: JSON.stringify(before, null, 2) + nl === text };
}

// ── the loopback Odoo mock ────────────────────────────────────────────────────────────────────────────
const READ_METHODS = new Set(["read", "search_read", "search", "search_count", "fields_get", "name_get", "name_search",
  "read_group", "check_access_rights", "context_get"]);
const MOCK_BASE = "/rehearsal";
const DEAD_BASE = "/dead";                 // the B4 trial's dead Odoo: every request to it is an error, and counted
const mock = { phase: "setup", calls: [], pmByPattern: new Map() };
let API_KEY = ""; let ODOO_USER = "";
const idsOf = (args) => (Array.isArray(args?.[0]) ? args[0] : [args?.[0]]).map(Number).filter(Number.isSafeInteger);
function pick(row, fields) {
  if (!Array.isArray(fields) || !fields.length) return { ...row };
  return Object.fromEntries([["id", row.id], ...fields.filter((f) => f !== "id").map((f) => [f, f in row ? row[f] : false])]);
}
const COMPANIES = [{ id: 1, name: "Company one", partner_id: [9001, "Company one"] }, { id: 2, name: "Company two", partner_id: [9002, "Company two"] }];
function mockRead(model, method, args, kwargs) {
  const fields = kwargs?.fields ?? (method === "read" ? args?.[1] : undefined);
  if (method === "fields_get" || method === "context_get") return {};
  if (method === "search_count") return 0;
  if (method === "check_access_rights") return true;
  if (model === "res.users") {
    const pmByUid = new Map([...mock.pmByPattern.values()].map((p) => [p.uid, p]));
    const userRow = (id) => (id === INTEGRATION_UID ? { id, login: "integration", company_ids: [1, 2], share: false }
      : pmByUid.has(id) ? { id, login: pmByUid.get(id).email, company_ids: [1], share: false } : null);
    if (method === "read") return idsOf(args).map(userRow).filter(Boolean).map((r) => pick(r, fields));
    if (method === "search_read") {
      const login = (Array.isArray(args?.[0]) ? args[0] : []).find((c) => Array.isArray(c) && c[0] === "login");
      const pm = login && login[1] === "=ilike" ? mock.pmByPattern.get(String(login[2])) : null;
      return pm ? [pick(userRow(pm.uid), fields)] : [];
    }
    return [];
  }
  if (model === "res.company") {
    if (method === "read") return COMPANIES.filter((c) => idsOf(args).includes(c.id)).map((c) => pick(c, fields));
    if (method === "search_read") return COMPANIES.map((c) => pick(c, fields));
    return [];
  }
  if (model === "project.project" && method === "read") {
    // Project 88 no longer exists (missing); the seven VAT projects are present and active.
    return idsOf(args).filter((id) => VAT_PROJECTS.includes(id)).map((id) => pick({ id, active: true, name: `Project ${id}`, company_id: [1, "Company one"] }, fields));
  }
  if (model === "res.partner" && method === "read") {
    return idsOf(args).map((id) => pick({ id, name: `Partner ${id}`, is_company: true, company_id: [1, "Company one"], active: true }, fields));
  }
  return [];
}
const rpcError = (message) => ({ error: { code: 200, message: "Odoo Server Error", data: { name: "rehearsal.mock", message } } });
const mockServer = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => { raw += d; });
  req.on("end", () => {
    const entry = { n: mock.calls.length + 1, phase: mock.phase, path: String(req.url || ""), service: null, method: null,
      model: null, call: null, args: null, kwargs: null, write: false, unexpected: false, keyOk: null };
    let payload; let id = 1;
    try {
      const body = JSON.parse(raw || "{}"); id = body.id ?? 1;
      const p = body.params || {};
      if (entry.path === `${MOCK_BASE}/web/session/authenticate`) {
        entry.service = "web"; entry.method = "session.authenticate";
        entry.keyOk = p.password === API_KEY && p.db === ALLOWLISTED_DB && p.login === ODOO_USER;
        payload = entry.keyOk ? { result: { uid: INTEGRATION_UID, username: ODOO_USER } } : rpcError("Access Denied");
      } else if (entry.path === `${MOCK_BASE}/jsonrpc`) {
        entry.service = p.service ?? null; entry.method = p.method ?? null;
        if (p.service === "common" && p.method === "version") {
          payload = { result: { server_version: "19.0", server_version_info: [19, 0, 0, "final", 0, ""], protocol_version: 1 } };
        } else if (p.service === "common" && (p.method === "authenticate" || p.method === "login")) {
          const [db, login, secret] = Array.isArray(p.args) ? p.args : [];
          entry.keyOk = secret === API_KEY && db === ALLOWLISTED_DB && login === ODOO_USER;
          payload = { result: entry.keyOk ? INTEGRATION_UID : false };
        } else if (p.service === "object" && p.method === "execute_kw") {
          const [db, uid, secret, model, method, args = [], kwargs = {}] = Array.isArray(p.args) ? p.args : [];
          Object.assign(entry, { model: model ?? null, call: method ?? null, args: clone(args), kwargs: clone(kwargs),
            keyOk: secret === API_KEY && db === ALLOWLISTED_DB && Number(uid) === INTEGRATION_UID });
          if (!READ_METHODS.has(method)) { entry.write = true; payload = rpcError(`rehearsal mock: ${model}.${method} refused (the mock answers reads only)`); }
          else if (!entry.keyOk) payload = rpcError("Access Denied");
          else payload = { result: mockRead(model, method, args, kwargs) };
        } else {
          entry.unexpected = true; entry.write = p.service === "object";
          payload = rpcError("rehearsal mock: unexpected call");
        }
      } else { entry.unexpected = true; payload = rpcError("rehearsal mock: unexpected path"); }
    } catch { entry.unexpected = true; payload = rpcError("rehearsal mock: unparsed request"); }
    mock.calls.push(entry);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id, ...payload }));
  });
});
const callWord = (c) => (c.model ? `${c.model}.${c.call}` : `${c.service ?? "?"}.${c.method ?? "?"}`) + (c.unexpected ? " (unexpected)" : "");
const callsIn = (phase) => mock.calls.filter((c) => c.phase === phase);
const tally = (calls) => {
  const m = new Map();
  for (const c of calls) m.set(callWord(c), (m.get(callWord(c)) || 0) + 1);
  return [...m].map(([k, n]) => `${k} x${n}`).join(", ") || "none";
};
const writesOf = (calls) => calls.filter((c) => c.write || c.unexpected);
const authCalls = (calls) => calls.filter((c) => c.keyOk !== null);
const projectReadWord = (c) => `${c.model}.${c.call} ${J(c.args)} fields=${J(c.kwargs?.fields ?? null)} active_test=${J(c.kwargs?.context?.active_test ?? null)}`;

// ── HTTP (the production cookie is secure: every request says it came through the TLS proxy, as nginx does) ──
function httpReq(port, method, url, { cookie, body, timeoutMs = 30000 } = {}) {
  return new Promise((resolve) => {
    const headers = { "X-Forwarded-Proto": "https" };
    if (cookie) headers.Cookie = cookie;
    let text;
    if (body !== undefined) { text = JSON.stringify(body); headers["Content-Type"] = "application/json"; headers["Content-Length"] = Buffer.byteLength(text); }
    const req = http.request({ host: "127.0.0.1", port, method, path: url, headers, agent: false }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        const t = Buffer.concat(chunks).toString("utf8");
        let json = null; try { json = JSON.parse(t); } catch { json = null; }
        resolve({ status: res.statusCode, headers: res.headers, text: t, json });
      });
      res.on("error", (e) => resolve({ status: 0, headers: {}, text: String(e?.message || e), json: null }));
    });
    req.on("error", (e) => resolve({ status: 0, headers: {}, text: String(e?.message || e), json: null }));
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`timeout ${method} ${url}`)));
    if (text !== undefined) req.write(text);
    req.end();
  });
}
// A port is free only if nothing holds it on the address the servers bind (127.0.0.1) nor on every interface (IPv4
// or IPv6): a server another lane started with a port only would hold the wildcard, and on some systems it would
// still answer on 127.0.0.1. An address family this machine lacks is skipped, not counted as taken.
const tryBind = (port, host) => new Promise((resolve) => {
  const s = net.createServer();
  s.once("error", (e) => resolve(["EADDRINUSE", "EACCES"].includes(e?.code) ? "taken" : "n/a"));
  s.listen({ port, host }, () => s.close(() => resolve("free")));
});
async function portFree(port) {
  for (const host of ["127.0.0.1", "0.0.0.0", "::"]) if ((await tryBind(port, host)) === "taken") return false;
  return true;
}

// ── the server ────────────────────────────────────────────────────────────────────────────────────────
let APP = ""; let RB_APP = ""; let SCRATCH = ""; let DATA = ""; let DATA0 = ""; let DATA_T = ""; let SNAP = ""; let LIVE = "";
let SESSIONS = ""; let SESSIONS_T = ""; let SESSION_SECRET = ""; let PRELOAD = ""; let MONTHLY_DOTENV = ""; let CARRY = [];
const servers = [];
const children = [];                       // every process this run starts: the servers and the tool runs
const alive = (p) => Boolean(p) && p.exitCode === null && p.signalCode === null;
let interrupted = null;                    // the signal that stopped the run, if one did
// Loaded into every server with node --import: tools/live/preload-loopback.mjs in the switch build's tree (--app), the
// committed file the runbook's host trial loads too (B4, B5), not a copy of its text. server/index.js (both builds)
// listens with a port only, which binds every interface; the preload rebinds each TCP listen to 127.0.0.1 and prints
// what server.address() reports. boot() stops a server whose report names any other address the moment the line
// arrives, and grades the report before it sends the server any request.
const BOUND_RE = /^\[loopback\] listen bound to (\S+):(\d+) \(asked: (.+)\)$/;
function baseEnv() {
  const e = {};
  for (const k of ["PATH", "SystemRoot", "windir", "PATHEXT", "ComSpec"]) if (process.env[k] !== undefined) e[k] = process.env[k];
  const tmp = path.join(SCRATCH, "tmp"); const home = path.join(SCRATCH, "home");
  return { ...e, TEMP: tmp, TMP: tmp, TMPDIR: tmp, HOME: home, USERPROFILE: home };
}
// The host boots' settings (runbook "The .env files of the window"): env.deploy (stage A: boot A, R-S1, R-A), env.settings
// (S1, R-S2), env.all (S2). The monthly line is read from a dotenv file, as the service reads it from .env, so these
// boots print source=environment-file. like the host's; it holds that one line and nothing else.
function serverEnv(port, stage) {
  const env = { ...baseEnv(),
    NODE_ENV: "production", TZ: "Etc/UTC",
    DOTENV_CONFIG_PATH: MONTHLY_DOTENV,
    DATA_DIR: DATA, SESSION_DIR: SESSIONS, PORT: String(port), API_PORT: String(port),
    ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${PORTS.MOCK}${MOCK_BASE}`), ODOO_DB: ALLOWLISTED_DB,
    ODOO_USERNAME: ODOO_USER, ODOO_API_KEY: API_KEY, SESSION_SECRET,
    AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
    AZURE_CLIENT_SECRET: "trial", AZURE_REDIRECT_URI: `http://127.0.0.1:${port}/auth/callback`, APP_BASE_URL: `http://127.0.0.1:${port}`,
    ADMIN_EMAIL: "", ADMIN_PASSWORD: "", ...PAIR_ENV };
  if (stage === "A") env.ODOO_PASSWORD = "";          // env.deploy: the line is there, with an empty value
  if (stage === "S1" || stage === "S2") env.CRM_HANDOVER_ODOO_WRITES = "on";   // env.settings: no ODOO_PASSWORD at all
  if (stage === "S2") env.CRM_ROLLOUT = "all";          // env.all
  return env;
}
// The B4 trial's settings, as the runbook's trial() passes them: no .env, the monthly value false in the environment,
// a dead Odoo with stand-in credentials, its own data copy and sessions, and the CARRY names (runbook vars.sh) copied
// from the host settings (here: boot A's), so the lines those names change read as on the host.
function trialEnv(port, hostEnv) {
  const env = { ...baseEnv(),
    NODE_ENV: "production", TZ: "Etc/UTC",
    DOTENV_CONFIG_PATH: path.join(SCRATCH, "no-such-dotenv", ".env"),
    DATA_DIR: DATA_T, SESSION_DIR: SESSIONS_T, PORT: String(port), API_PORT: String(port),
    ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${PORTS.MOCK}${DEAD_BASE}`), ODOO_USERNAME: "trial", ODOO_API_KEY: "trial",
    SESSION_SECRET: crypto.randomBytes(24).toString("hex"),
    AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
    AZURE_CLIENT_SECRET: "trial", AZURE_REDIRECT_URI: `http://127.0.0.1:${port}/auth/callback`, APP_BASE_URL: `http://127.0.0.1:${port}`,
    ADMIN_EMAIL: "", ADMIN_PASSWORD: "", AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false", ODOO_PASSWORD: "" };
  for (const k of CARRY) if (k in hostEnv) env[k] = hostEnv[k];
  return env;
}
function accountEmail(id) {
  const a = listIn(DATA, "accounts.json").find((x) => x && Number(x.id) === id);
  return a ? String(a.email || "") : "";
}
async function signIn(port, accountId, password) {
  const r = await httpReq(port, "POST", "/integrations/odoo/signin", { body: { email: accountEmail(accountId), password } });
  const c = [].concat(r.headers?.["set-cookie"] || [])[0] || "";
  return r.status === 200 && c ? c.split(";")[0] : null;
}
async function whoIs(port, cookie) {
  const r = await httpReq(port, "GET", "/integrations/odoo/me", { cookie });
  return r.status === 200 ? Number(r.json?.account?.id) : `status ${r.status}`;
}
async function boot(label, port, stage, adminPassword, { app = APP, env: envGiven = null } = {}) {
  if (interrupted) throw new CouldNotRun(`${label}: interrupted (${interrupted})`);
  if (!(await portFree(port))) throw new CouldNotRun(`${label}: port ${port} is taken by another process (on 127.0.0.1 or on every interface); this tool uses ${PORT_LIST.join(", ")} only`);
  // Again, right before the spawn: a signal that arrived while portFree() awaited has already run the clean-up's kill
  // loop, so a server spawned now would outlive it.
  if (interrupted) throw new CouldNotRun(`${label}: interrupted (${interrupted})`);
  const env = envGiven || serverEnv(port, stage);
  const t0 = performance.now();
  const proc = spawn(process.execPath, ["--import", pathToFileURL(PRELOAD).href, "server/index.js"], { cwd: app, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  children.push(proc);
  const h = { label, port, stage, env, proc, lines: [], binds: [], badBind: false, buf: { out: "", err: "" }, exited: false, code: null, t0, wallStart: Date.now(), listenMs: null, triggerMs: null };
  servers.push(h);
  const feed = (stream) => (d) => {
    h.buf[stream] += d;
    let i;
    while ((i = h.buf[stream].indexOf("\n")) >= 0) {
      const text = h.buf[stream].slice(0, i).replace(/\r$/, "");
      h.buf[stream] = h.buf[stream].slice(i + 1);
      const ms = performance.now() - t0;
      h.lines.push({ ms, stream, text });
      // The preload's bind report, the moment it arrives: any address but 127.0.0.1 stops the server at once.
      const b = BOUND_RE.exec(text);
      if (b) {
        h.binds.push({ address: b[1], port: Number(b[2]), asked: b[3] });
        if (b[1] !== "127.0.0.1") { h.badBind = true; try { proc.kill(); } catch { /* gone */ } }
      }
      if (h.listenMs === null && text.includes(LISTEN_MARK)) h.listenMs = ms;
      if (h.triggerMs === null && TRIGGER_RE.test(text)) h.triggerMs = ms;
    }
  };
  proc.stdout.setEncoding("utf8"); proc.stderr.setEncoding("utf8");
  proc.stdout.on("data", feed("out")); proc.stderr.on("data", feed("err"));
  proc.on("exit", (code) => { h.exited = true; h.code = code; });
  for (let t = 0; t < 60000 && h.listenMs === null && !h.exited && !h.badBind; t += 50) await sleep(50);
  const tail = () => h.lines.slice(-20).map((l) => `    ${l.text.slice(0, 200)}`).join("\n");
  // Graded before any request. The preload prints its report at 'listening', before the app's own listen line (the
  // same stream, in order), so every bind of this boot is in by the time the listen line is. B4's rule: exactly one
  // listen, on 127.0.0.1 and this port.
  const bindWord = h.binds.map((b) => `${b.address}:${b.port} (asked: ${b.asked})`).join("; ") || "NO BIND REPORT: the preload did not run";
  const bindOk = !h.badBind && h.binds.length === 1 && h.binds[0].address === "127.0.0.1" && h.binds[0].port === port;
  grade(bindOk, `${label}: exactly one listen, bound to 127.0.0.1:${port} (server.address(), printed by tools/live/preload-loopback.mjs), graded before any request`, bindWord);
  if (h.badBind) throw new CouldNotRun(`${label}: the server reported a listen beyond 127.0.0.1 (${bindWord}); it was stopped the moment the line arrived`);
  if (h.listenMs === null) throw new CouldNotRun(`${label}: no listen line within 60 s${h.exited ? ` (exit ${h.code})` : ""}\n${tail()}`);
  if (!bindOk) { try { proc.kill(); } catch { /* gone */ } throw new CouldNotRun(`${label}: the bind report is not exactly one listen on 127.0.0.1:${port} (${bindWord}); stopped at once`); }
  if (h.exited || h.lines.some((l) => /EADDRINUSE/.test(l.text))) throw new CouldNotRun(`${label}: the server exited or its port was taken\n${tail()}`);
  // The proof that the server answering is this run's: no session is 401, and this run's trial password signs in.
  const anon = await httpReq(port, "GET", "/integrations/odoo/me");
  const cookie = await signIn(port, 1, adminPassword);
  const id = cookie ? await whoIs(port, cookie) : null;
  if (anon.status !== 401 || id !== 1) throw new CouldNotRun(`${label}: the server on :${port} does not hold this run's copy (anonymous ${anon.status}; the Administrator's sign-in ${cookie ? `gave account ${id}` : "failed"})\n${tail()}`);
  h.adminCookie = cookie;
  // The startup-trigger line comes 5 s after the listen line (runbook trig): wait up to 15 s for it.
  for (let t = 0; t < 15000 && h.triggerMs === null; t += 100) await sleep(100);
  return h;
}
// Which build a server runs, from its own [route-authority] line, against the figures the runbook itself states (X2:
// "reads N declared and M capability routes (2a72930 read N' and M')"), read at setup (FIG). A server of the wrong
// build fails this row whatever else it prints.
let FIG = null;
function readRunbookRouteFigures() {
  const m = runbookLines().map((l) => /reads (\d+) declared and (\d+) capability routes \(2a72930 read (\d+) and (\d+)\)/.exec(l)).find(Boolean);
  if (!m) throw new CouldNotRun("docs/switch-over-runbook.md's X2 states no route figures in the form this tool reads (reads N declared and M capability routes (2a72930 read N and M))");
  return { switch: { declared: Number(m[1]), capability: Number(m[2]) }, prev: { declared: Number(m[3]), capability: Number(m[4]) } };
}
function routeFigures(h) {
  const ls = matching(h, /^\[route-authority\] mode=/);
  const m = ls.length === 1 ? /— (\d+) mutating route\(s\) on the router; declared (\d+) \(([^)]*)\)/.exec(ls[0]) : null;
  const cap = m ? /\bcapability=(\d+)\b/.exec(m[3]) : null;
  return { lines: ls.length, mutating: m ? Number(m[1]) : null, declared: m ? Number(m[2]) : null, capability: cap ? Number(cap[1]) : null };
}
async function gradeBuild(h, which) {
  const want = FIG[which]; const other = FIG[which === "switch" ? "prev" : "switch"];
  const got = routeFigures(h);
  const me = await whoIs(h.port, h.adminCookie);
  const buildWord = which === "switch" ? "the switch build" : "the live build 2a72930";
  grade(got.lines === 1 && got.declared === want.declared && got.capability === want.capability && me === 1,
    `${h.label} runs ${buildWord}: its [route-authority] line reads the runbook's figures for it (${want.declared} declared, capability=${want.capability}; the other build reads ${other.declared} and ${other.capability}), and the Administrator's session answers as #1 on :${h.port} now`,
    `${got.lines} line(s); ${got.mutating} mutating, declared ${got.declared}, capability=${got.capability}; /me gives ${me}; pid ${h.proc.pid}`);
}
async function stop(h) {
  if (!h || h.exited) return 0;
  const t = performance.now();
  h.proc.kill();
  for (let i = 0; i < 200 && !h.exited; i += 1) await sleep(25);
  if (!h.exited) throw new CouldNotRun(`${h.label}: the server did not exit`);
  return performance.now() - t;
}
const texts = (h) => h.lines.map((l) => l.text);
const matching = (h, re) => texts(h).filter((t) => re.test(t));
const one = (h, re) => matching(h, re).length;
// The runbook's errs() (B1's vars.sh): error-like lines, less its named exclusions. The two grep patterns are READ
// from the runbook, not copied here, so a change to the runbook's errs() is graded as the runbook writes it. bash
// double quotes keep a backslash before [ and ], and grep -E and JavaScript both read \[ as a literal [; the only
// bash double-quote escapes (\\ \$ \" \`) are undone first.
let ERRS = null;
const runbookLines = () => fs.readFileSync(path.join(APP, "docs", "switch-over-runbook.md"), "utf8").split(/\r?\n/);
// vars.sh's SEL, the grep W6 and B4 select their journal lines with (bash single quotes: the text is literal), and
// CARRY, the names B4's trial copies from the host .env. Both are READ from the runbook, as errs() is.
let SEL = null;
function readRunbookSel() {
  const m = runbookLines().map((l) => /^SEL='([^']+)'$/.exec(l)).find(Boolean);
  if (!m) throw new CouldNotRun("docs/switch-over-runbook.md's vars.sh defines no SEL='...' line");
  return new RegExp(m[1]);
}
function readRunbookCarry() {
  const m = runbookLines().map((l) => /^CARRY="([A-Z0-9_ ]+)"$/.exec(l)).find(Boolean);
  if (!m) throw new CouldNotRun("docs/switch-over-runbook.md's vars.sh defines no CARRY=\"...\" line");
  return m[1].split(/\s+/).filter(Boolean);
}
function readRunbookErrs() {
  const line = runbookLines().find((l) => /^errs\(\) \{ /.test(l));
  if (!line) throw new CouldNotRun("docs/switch-over-runbook.md defines no errs() line");
  const m = /\| grep -iE "((?:[^"\\]|\\.)*)" \| grep -viE "((?:[^"\\]|\\.)*)"; \}$/.exec(line);
  if (!m) throw new CouldNotRun("the runbook's errs() is not in the form this tool reads (grep -iE \"...\" | grep -viE \"...\"; })");
  const unquote = (s) => s.replace(/\\([\\$"`])/g, "$1");
  return { inRe: new RegExp(unquote(m[1]), "i"), outRe: new RegExp(unquote(m[2]), "i") };
}
const errLines = (h) => texts(h).filter((t) => ERRS.inRe.test(t) && !ERRS.outRe.test(t));
const prefixes = (list) => {
  const m = new Map();
  for (const t of list) { const p = /^(\[[A-Za-z0-9 _-]+\])/.exec(t)?.[1] || "(no prefix)"; m.set(p, (m.get(p) || 0) + 1); }
  return [...m].map(([p, n]) => `${n} ${p}`).join(", ") || "none";
};
// The Handover tab's row action (src/components/views/CrmHandover.jsx rowAction), written down, not imported:
// retry for a failed or interrupted attempt while writes are on; start for a queued or refused row with a saved choice
// (or one waiting for the switch); else assign. The page's writes-off banner and the waiting tag show only while
// odooWrites is not "on".
function rowAction(h, odooWrites) {
  if (!h) return null;
  if (["failed", "interrupted"].includes(h.state)) return odooWrites === "on" ? "retry" : null;
  if (!["queued", "refused"].includes(h.state)) return null;
  return h.waitingForSwitch || Number(h.projectManagerAccountId) > 0 ? "start" : "assign";
}
// The runbook's mstate (vars.sh): sed -n 's/^\[monthly-engagements\] configuration: [A-Z_]*; state=\([a-z]*\);.*/\1/p'
const mstate = (h) => texts(h).map((t) => /^\[monthly-engagements\] configuration: [A-Z_]*; state=([a-z]*);.*/.exec(t)?.[1]).filter(Boolean).join(",");
function printJournal(h, re, width = 240) {
  for (const t of texts(h).filter((x) => re.test(x))) out(`    | ${t.slice(0, width)}`);
}

// ── the check tool (tools/live/crm-switch-check.mjs), run as the runbook runs it ─────────────────────────
function runCheck(args, extraEnv = {}) {
  if (interrupted) return Promise.reject(new CouldNotRun(`interrupted (${interrupted})`));
  return new Promise((resolve) => {
    const tool = path.join(APP, "tools", "live", "crm-switch-check.mjs");
    const t = performance.now();
    const p = spawn(process.execPath, [tool, ...args], { cwd: APP, env: { ...baseEnv(), ...extraEnv }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    children.push(p);
    let text = "";
    p.stdout.on("data", (d) => { text += d; }); p.stderr.on("data", (d) => { text += d; });
    const timer = setTimeout(() => p.kill(), 120000);
    p.on("close", (code) => {
      clearTimeout(timer);
      const lines = text.split(/\r?\n/).filter((l) => l.length);
      const m = lines.map((l) => /^RESULT: (\S+): (\d+) PASS, (\d+) FAIL$/.exec(l)).find(Boolean);
      resolve({ code, lines, pass: m ? Number(m[2]) : null, fail: m ? Number(m[3]) : null, ms: performance.now() - t });
    });
  });
}
const toolLine = (r, re) => r.lines.find((l) => re.test(l)) || null;
// show: "all" prints every line; "fail" hides the PASS and INFO rows; "info" hides the PASS rows only.
async function checkStep(step, args, { extraEnv = {}, show = "all", want = null, wantWhy = "the rehearsal record" } = {}) {
  const r = await runCheck(args, extraEnv);
  out(`  $ chk ${args.map((x) => (/[\s]/.test(x) ? JSON.stringify(x) : x)).join(" ")}`);
  const hidden = show === "info" ? /^PASS\s/ : /^(PASS|INFO)\s/;
  for (const l of r.lines) if (show === "all" || !hidden.test(l)) out(`    ${l}`);
  const result = r.lines.find((l) => l.startsWith("RESULT:")) || `(no RESULT line; exit ${r.code})`;
  const okResult = r.code === 0 && r.fail === 0 && (want === null || r.pass === want);
  grade(okResult, `${step}: chk ${args[0]} gives 0 FAIL${want !== null ? ` and ${want} PASS (${wantWhy})` : ""}`, `${result} (exit ${r.code}, ${secs(r.ms)})`);
  note(`${step} chk ${args[0]}: ${result}`);
  return r;
}

// ── Reports, as the route answers it and as the screen shows it ──────────────────────────────────────────
const toBig = (v) => (/^-?\d+$/.test(String(v ?? "")) ? BigInt(String(v)) : null);
function figures(rp, keys) {
  const mix = rp?.revenueMix || {};
  let count = 0; let total = 0n; let known = true;
  const parts = [];
  for (const k of keys) {
    const f = mix[k];
    if (!f) { known = false; parts.push(`${k} absent`); continue; }
    count += Number(f.count) || 0;
    const t = toBig(f.totals?.total);
    if (t === null) known = false; else total += t;
    parts.push(`${k} ${f.count}/${f.totals?.total ?? `${f.totals?.egp} EGP + ${f.totals?.aed} AED`}`);
  }
  const stages = Array.isArray(rp?.funnel?.stages) ? rp.funnel.stages.map((s) => ({ key: s.key, reached: s.reached, bp: s.conversionBp ?? null })) : [];
  // The screen's percentages (src/components/views/CrmReports.jsx), written down again here, as the check tool does.
  const pct = stages.slice(1).map((s) => `${s.key} ${typeof s.bp === "number" ? `${(s.bp / 100).toFixed(0)}%` : "-"}`);
  const values = keys.map((k) => { const t = mix[k]?.totals; if (!t) return null; if (t.total !== null && t.total !== undefined) return Number(t.total); return Number(t.aed) ? null : Number(t.egp) || 0; });
  const sum = values.every((v) => v !== null) ? values.reduce((a, v) => a + v, 0) : 0;
  const shares = keys.map((k, i) => `${k} ${sum > 0 ? `${Math.round((values[i] * 100) / sum)}%` : "-"}`);
  return { count, total: known ? total : null, parts, unattributed: mix.unattributed ?? null, cohort: rp?.funnel?.cohort ?? null, stages, pct, shares, mix };
}
const figWord = (f) => `${f.count} deal(s), ${f.total ?? "(no rate)"} LE; ${f.parts.join("; ")}; unattributed ${f.unattributed}; funnel cohort ${f.cohort}: ${f.stages.map((s) => `${s.key} ${s.reached}`).join(", ")}`;
function toolMix(r, side) {
  const l = toolLine(r, new RegExp(`revenue mix with client #${CLIENT4} ${side === "counted" ? "counted" : "left out"}.*?: (\\d+) deal\\(s\\), (-?\\d+|\\(no rate\\)) LE total`));
  const m = l && new RegExp(`: (\\d+) deal\\(s\\), (-?\\d+|\\(no rate\\)) LE total`).exec(l);
  return m ? { count: Number(m[1]), total: /^-?\d+$/.test(m[2]) ? BigInt(m[2]) : null } : null;
}
function toolFunnel(r) {
  const l = toolLine(r, /funnel: every stage changes by the same amount: /);
  const cohortLine = toolLine(r, /funnel: the change in the cohort: /);
  const c = cohortLine && /: (\d+) -> (\d+)/.exec(cohortLine);
  const stages = l ? l.slice(l.indexOf("amount: ") + 8).split(", ").map((x) => { const m = /^(\S+) (\d+)->(\S+)$/.exec(x); return m ? { key: m[1], a: Number(m[2]), b: Number(m[3]) } : null; }).filter(Boolean) : [];
  return { cohortA: c ? Number(c[1]) : null, cohortB: c ? Number(c[2]) : null, stages };
}
function toolArrows(r, re) {
  const l = toolLine(r, re);
  if (!l) return null;
  return l.slice(l.indexOf("): ") + 3).split(", ").map((x) => { const m = /^(\S+) (\S+)->(\S+)$/.exec(x); return m ? { key: m[1], a: m[2], b: m[3] } : null; }).filter(Boolean);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  APP = path.resolve(args["--app"] || path.join(HERE, ".."));
  RB_APP = path.resolve(args["--rollback-app"]);
  LIVE = path.resolve(args["--live-copy"]);
  const TABLE = path.resolve(args["--approved-table"]);
  addRedaction(LIVE, "<live-copy>"); addRedaction(LIVE.split(path.sep).join("/"), "<live-copy>");
  addRedaction(TABLE, "<table>"); addRedaction(TABLE.split(path.sep).join("/"), "<table>");
  try { addRedaction(os.userInfo().username, "<user>"); } catch { /* no user name */ }
  addRedaction(os.homedir(), "<home>");

  section("setup (nothing live)");
  for (const [flag, tree] of [["--app", APP], ["--rollback-app", RB_APP]]) {
    if (!fs.existsSync(path.join(tree, "server", "index.js"))) throw new CouldNotRun(`${flag} is not an app tree (server/index.js is missing)`);
    if (fs.existsSync(path.join(tree, ".env"))) throw new CouldNotRun(`${flag}'s root holds a .env; its server would load it. Move it, then run again.`);
    if (!fs.existsSync(path.join(tree, "node_modules"))) throw new CouldNotRun(`${flag} has no node_modules (run npm ci there first)`);
  }
  const appGit = gitState(APP); const rbGit = gitState(RB_APP);
  info("the switch build (--app)", appGit ? `${appGit.head.slice(0, 12)}${appGit.dirty ? " plus uncommitted or untracked files" : ", clean (no untracked file either)"}` : "not a git tree");
  if (!rbGit || rbGit.head !== PREV_FULL || rbGit.dirty) throw new CouldNotRun(`--rollback-app must be a clean tree at the live build ${PREV_FULL.slice(0, 8)} (R-A starts it), with no change and no untracked file: ${rbGit ? `${rbGit.head.slice(0, 12)}${rbGit.dirty ? ", with changes or untracked files (git status --porcelain --untracked-files=all)" : ""}` : "git cannot read it"}`);
  info("the live build (--rollback-app, for R-A)", `${rbGit.head.slice(0, 12)}, clean (git status --porcelain --untracked-files=all is empty)`);
  note(`switch build ${appGit ? `${appGit.head.slice(0, 12)}${appGit.dirty ? " + uncommitted" : ""}` : "(no git)"}; R-A build ${rbGit.head.slice(0, 12)}`);
  ERRS = readRunbookErrs();
  info("errs() read from docs/switch-over-runbook.md", `in /${ERRS.inRe.source}/i; out /${ERRS.outRe.source}/i`);
  SEL = readRunbookSel(); CARRY = readRunbookCarry();
  info("vars.sh SEL and CARRY read from docs/switch-over-runbook.md", `SEL /${SEL.source}/; CARRY ${CARRY.join(" ")}`);
  FIG = readRunbookRouteFigures();
  info("X2's route figures read from docs/switch-over-runbook.md", `the switch build ${FIG.switch.declared} declared, capability=${FIG.switch.capability}; 2a72930 ${FIG.prev.declared} and ${FIG.prev.capability}`);
  // The loopback preload every server loads: the committed file in the switch build's tree, as the host trial loads it.
  PRELOAD = path.join(APP, "tools", "live", "preload-loopback.mjs");
  if (!fs.existsSync(PRELOAD)) throw new CouldNotRun("--app holds no tools/live/preload-loopback.mjs: no server may start without it (every server must bind 127.0.0.1 only)");
  info("the loopback preload (node --import)", `tools/live/preload-loopback.mjs in --app, sha256 ${sha256(fs.readFileSync(PRELOAD)).slice(0, 16)}…`);
  if (!fs.existsSync(path.join(LIVE, "accounts.json"))) throw new CouldNotRun("--live-copy holds no accounts.json");
  const now = new Date();
  const minuteOfDay = now.getUTCHours() * 60 + now.getUTCMinutes();
  // The servers run on UTC (TZ=Etc/UTC, as the host) and arm the 09:00 scan at every boot: stay clear of it (runbook).
  if (minuteOfDay >= 8 * 60 + 30 && minuteOfDay < 9 * 60 + 30) throw new CouldNotRun("it is between 08:30 and 09:30 UTC: the servers' 09:00 scan could fire during the run. Run it later.");
  const tableHash = sha256(fs.readFileSync(TABLE));
  if (tableHash !== APPROVED_TABLE_SHA256) throw new CouldNotRun(`the approved table's sha256 is ${tableHash.slice(0, 12)}…, not the pinned ${APPROVED_TABLE_SHA256.slice(0, 12)}…`);
  for (const port of PORT_LIST) if (!(await portFree(port))) throw new CouldNotRun(`port ${port} is taken by another process (on 127.0.0.1 or on every interface)`);
  const liveBefore = hashTree(LIVE);
  info("live-store copy", `${liveBefore.size} file(s) hashed before the run (read only from here on)`);
  info("node", `${process.version} (the host runs v20.20.2)`);
  info("started", `${now.toISOString()} UTC`);
  note(`started ${now.toISOString()}; node ${process.version}; live copy ${liveBefore.size} files`);

  SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), "rehearse-switch-"));
  for (const s of [SCRATCH, fs.realpathSync.native(SCRATCH)]) {
    addRedaction(s, "<tmp>"); addRedaction(s.split(path.sep).join("/"), "<tmp>"); addRedaction(s.split(path.sep).join("\\\\"), "<tmp>");
  }
  for (const d of ["tmp", "home", "sessions", "trial-sessions", "dotenv"]) fs.mkdirSync(path.join(SCRATCH, d), { recursive: true });
  DATA = path.join(SCRATCH, "data"); DATA0 = path.join(SCRATCH, "data0"); DATA_T = path.join(SCRATCH, "trial-data"); SNAP = path.join(SCRATCH, "snapshot-w1");
  SESSIONS = path.join(SCRATCH, "sessions"); SESSIONS_T = path.join(SCRATCH, "trial-sessions");
  MONTHLY_DOTENV = path.join(SCRATCH, "dotenv", ".env"); fs.writeFileSync(MONTHLY_DOTENV, "AUTO_MONTHLY_ENGAGEMENTS_ENABLED=false\n");
  fs.cpSync(LIVE, DATA, { recursive: true });
  grade(sameHashes(hashTree(DATA), liveBefore), "the temp DATA_DIR is a byte copy of the live-store copy", `${walk(DATA).length} file(s)`);
  // Every account's name and email is redacted, except a one-word name the app itself prints (a role word such as the
  // Administrator's), which is not a person's name and would otherwise garble the journal's own text.
  const serverText = fs.readFileSync(path.join(APP, "server", "index.js"), "utf8");
  for (const a of listIn(DATA, "accounts.json")) {
    if (!a) continue;
    const name = String(a.name ?? "").trim();
    if (!(name && !/\s/.test(name) && serverText.includes(name))) addRedaction(name, `<name #${a.id}>`);
    addRedaction(a.email, `<email #${a.id}>`);
  }

  // 1 · the temp copy keeps no person's credential; the two trial accounts get this run's random passwords.
  // One crmHandover holder other than the Administrator is the second trial account (X4, R-S2).
  const table = JSON.parse(fs.readFileSync(TABLE, "utf8"));
  const handoverHolder = (table.rows || []).filter((r) => Array.isArray(r?.crmAfter) && r.crmAfter.includes("crmHandover") && Number(r.id) !== 1 && r.statusAfter === "active")
    .map((r) => Number(r.id)).sort((x, y) => x - y)[0];
  if (!handoverHolder) throw new CouldNotRun("the approved table names no active crmHandover holder besides #1");
  const ADMIN_PW = `Rehearse-${crypto.randomBytes(12).toString("hex")}!`;
  const HOLDER_PW = `Rehearse-${crypto.randomBytes(12).toString("hex")}!`;
  API_KEY = `rehearsal-api-key-${crypto.randomBytes(12).toString("hex")}`;
  ODOO_USER = "rehearsal-integration";
  SESSION_SECRET = crypto.randomBytes(24).toString("hex");
  addRedaction(ADMIN_PW, "<pw>"); addRedaction(HOLDER_PW, "<pw>"); addRedaction(API_KEY, "<api-key>"); addRedaction(SESSION_SECRET, "<secret>");
  const scrub = scrubAccounts(DATA, new Map([[1, ADMIN_PW], [handoverHolder, HOLDER_PW]]));
  const changedAfterScrub = [...hashTree(DATA)].filter(([k, v]) => liveBefore.get(k) !== v).map(([k]) => k);
  grade(canon(changedAfterScrub) === canon(["accounts.json"]), "the scrub changed accounts.json only, and in it only password hashes and invitation/reset tokens",
    `${changedAfterScrub.join(", ")}; ${scrub.accounts} account(s): ${scrub.trial} trial password(s) (#1, #${handoverHolder}), ${scrub.unusable} hash(es) made unusable, ${scrub.tokens} token(s) nulled; layout ${scrub.sameLayout ? "as the app writes it" : "re-serialised"}`);
  const liveAcc = listIn(LIVE, "accounts.json"); const tempAcc = listIn(DATA, "accounts.json");
  const liveHashes = liveAcc.filter((a) => a && typeof a.passwordHash === "string" && a.passwordHash);
  const kept = liveHashes.filter((a) => tempAcc.some((b) => b && b.passwordHash === a.passwordHash));
  grade(liveHashes.length > 0 && kept.length === 0, "no password hash of the live copy is left in the temp copy", `${liveHashes.length} in the live copy; ${kept.length} left`);
  const liveTokens = liveAcc.reduce((n, a) => n + TOKEN_FIELDS.filter((k) => a && a[k] !== null && a[k] !== undefined).length, 0);
  const tempTokens = tempAcc.reduce((n, a) => n + TOKEN_FIELDS.filter((k) => a && a[k] !== null && a[k] !== undefined).length, 0);
  grade(tempTokens === 0, "no invitation or reset token is left in the temp copy", `${liveTokens} in the live copy; ${tempTokens} left`);
  info("the trial accounts (their passwords are this run's, random)", `#1 and #${handoverHolder} (a crmHandover holder in the approved table)`);

  // 2 · the mock.
  const core = await import(pathToFileURL(path.join(APP, "server", "crm-core.mjs")).href);
  const vocab = await import(pathToFileURL(path.join(APP, "shared", "crm-vocabulary.mjs")).href);
  const MIX_KEYS = (vocab.CRM_REVENUE_SOURCES || []).map((s) => s.key);
  for (const [accountId, uid] of Object.entries(PM_ODOO_UIDS)) {
    const email = accountEmail(Number(accountId)).trim().toLowerCase();
    if (email) mock.pmByPattern.set(core.crmLoginPattern(email), { accountId: Number(accountId), uid, email });
  }
  await new Promise((resolve, reject) => { mockServer.once("error", reject); mockServer.listen(PORTS.MOCK, "127.0.0.1", resolve); });
  info("Odoo mock", `:${PORTS.MOCK}; integration uid ${INTEGRATION_UID} (companies 1, 2); Project Managers ${Object.entries(PM_ODOO_UIDS).map(([a, u]) => `#${a} -> uid ${u}`).join(", ")}; project ${PROJECT88} missing; projects ${VAT_PROJECTS[0]}-${VAT_PROJECTS[VAT_PROJECTS.length - 1]} present; every non-read refused and counted`);

  const MODEL = path.join(APP, "shared", "company-role-model.mjs");
  const liveRows = listIn(LIVE, "engagements.json");

  // ══ 3 · the host trial (B4), then boot A ═════════════════════════════════════════════════════════
  section("B4 trial boot: the trial's settings (monthly false in the environment, a dead Odoo, the CARRY names), on its own copy");
  fs.cpSync(DATA, DATA_T, { recursive: true });
  const hostEnvA = serverEnv(PORTS.A, "A");
  const envT = trialEnv(PORTS.TRIAL, hostEnvA);
  info("B4 trial: the CARRY names copied from the host settings (boot A's)", CARRY.filter((k) => k in hostEnvA).join(", ") || "none");
  mock.phase = "B4 trial";
  const TR = await boot("B4 trial", PORTS.TRIAL, "trial", ADMIN_PW, { env: envT });
  const TRIAL_LINES = path.join(SCRATCH, "trial-boot.lines");
  const trialLines = texts(TR).filter((t) => SEL.test(t));
  fs.writeFileSync(TRIAL_LINES, trialLines.map((l) => `${l}\n`).join(""));
  info("B4 trial: grep -E \"$SEL\" boot-1.log > trial-boot.lines", `${trialLines.length} line(s); startup trigger ${triggerAfter(TR)}`);
  // Runbook B4: exactly one [loopback] line, for the trial's port, and SEL never selects it (W6 is unaffected).
  const loopTR = matching(TR, /^\[loopback\] /);
  grade(loopTR.length === 1 && loopTR[0].startsWith(`[loopback] listen bound to 127.0.0.1:${PORTS.TRIAL} `) && !SEL.test(loopTR[0]) && !trialLines.some((t) => t.startsWith("[loopback]")),
    "B4 trial: grep '^\\[loopback\\] ' gives exactly one line, 127.0.0.1 on the trial's port, and W6's grep (SEL) does not select it",
    `${loopTR.length} line(s): ${loopTR.join(" | ")}; selected by SEL: ${loopTR.filter((t) => SEL.test(t)).length}`);
  grade(TR.triggerMs !== null && one(TR, /^\[monthly-engagements\] configuration: AUTO_MONTHLY_ENGAGEMENTS_DISABLED; state=disabled; source=process-environment\.$/) === 1,
    "B4 trial: the monthly line reads state=disabled; source=process-environment. (the setting is in its environment), and the startup-trigger line came",
    matching(TR, /^\[monthly-engagements\] configuration:/).join(" | "));
  const jsErrT = texts(TR).filter((t) => /TypeError|SyntaxError|ReferenceError|Cannot find|unhandled/i.test(t));
  grade(jsErrT.length === 0, "B4 trial: grep -ciE \"TypeError|SyntaxError|ReferenceError|Cannot find|unhandled\" gives 0", String(jsErrT.length));
  const stopTR = await stop(TR);
  grade(callsIn("B4 trial").length === 0, "B4 trial: no Odoo call while it booted (its Odoo is dead; a call to it would be counted)", tally(callsIn("B4 trial")));
  note(`B4 trial: ${trialLines.length} selected line(s); listen ${secs(TR.listenMs)}; stopped in ${secs(stopTR)}`);

  section("B6/T1 before boot: chk pre on the temp copy");
  await checkStep("pre (before boot A)", ["pre", "--data-dir", DATA, "--tree", APP, "--engagement", String(ENG3), "--client", String(CLIENT4), "--row", String(ROW11), "--test-service", "ZZQXJKW"], { want: 10 });

  section("the rehearsal's R-A snapshot, and W4's copy ($RB/data)");
  // The runbook's W1 takes no data snapshot: R-A restores W4's $RB/data (taken after the stop). The rehearsal restores
  // its own snapshot, taken here, before boot A, and proves it byte-equal to its W4 copy (nothing writes the temp copy
  // between the two), so its restore is the runbook's restore of $RB/data.
  fs.cpSync(DATA, SNAP, { recursive: true });
  const snapHashes = hashTree(SNAP);
  grade(sameHashes(snapHashes, hashTree(DATA)), "the rehearsal's R-A snapshot is a byte copy of the temp DATA_DIR before boot A", `${snapHashes.size} file(s)`);
  // W4: the backups record, just before the copy (W7 reads it).
  const backupsAtW4 = fs.existsSync(path.join(DATA, "backups"));
  info("W4: test -d \"$DATA/backups\"", backupsAtW4 ? "backups: present" : "backups: absent");
  fs.cpSync(DATA, DATA0, { recursive: true });
  grade(sameHashes(hashTree(DATA0), snapHashes), "W4: the rollback copy ($RB/data) equals the rehearsal's R-A snapshot (so R-A restores what the runbook's R-A restores)", `${walk(DATA0).length} file(s)`);

  section("W6 boot A: CRM_ROLLOUT unset, writes unset, ODOO_PASSWORD empty, monthly false (read from a dotenv file)");
  mock.phase = "boot A";
  const A = await boot("boot A", PORTS.A, "A", ADMIN_PW);
  await gradeBuild(A, "switch");
  info("boot A: time to the listen line", `${secs(A.listenMs)} from spawn`);
  grade(A.triggerMs !== null, "boot A: the startup-trigger line came (trig)", A.triggerMs !== null ? `${triggerAfter(A)} after the listen line` : "NO STARTUP-TRIGGER LINE WITHIN 15 s");
  note(`boot A: listen ${secs(A.listenMs)} after spawn; startup trigger ${triggerAfter(A)}`);
  out("  the journal (W6's grep, cut to 240):");
  printJournal(A, SEL);
  const BOOTA_LINES = path.join(SCRATCH, "bootA.lines");
  fs.writeFileSync(BOOTA_LINES, texts(A).filter((t) => SEL.test(t)).map((l) => `${l}\n`).join(""));

  section("W6 the journal against the trial's lines (chk journal, as W6 runs it)");
  grade(one(A, /^\[monthly-engagements\] configuration: AUTO_MONTHLY_ENGAGEMENTS_DISABLED; state=disabled; source=environment-file\.$/) === 1,
    "boot A: the monthly line reads source=environment-file., as the host's (so the known difference is exercised)", matching(A, /^\[monthly-engagements\] configuration:/).join(" | "));
  await checkStep("W6", ["journal", "--expected", TRIAL_LINES, "--actual", BOOTA_LINES, "--expected-data-dir", DATA_T, "--actual-data-dir", DATA], { show: "info", want: trialLines.length, wantWhy: "one per line of the trial" });

  section("W6 controls: chk journal on boot A's lines changed by hand (none may pass)");
  // Each control writes a changed copy of boot A's selected lines and runs W6's command on it. They prove the
  // comparison can fail where it matters: the normaliser must not swallow a count, the known difference must not
  // swallow the monthly state, the source check must refuse the vacuous and reversed inputs, and an empty side must
  // not pass. The trial's lines are never changed.
  const bootALines = fs.readFileSync(BOOTA_LINES, "utf8").split("\n").filter((l) => l.length);
  const nTrial = trialLines.length;
  const control = async (name, lines, { expected = TRIAL_LINES } = {}) => {
    const file = path.join(SCRATCH, `control-${name}.lines`);
    fs.writeFileSync(file, lines.map((l) => `${l}\n`).join(""));
    const r = await runCheck(["journal", "--expected", expected, "--actual", file, "--expected-data-dir", DATA_T, "--actual-data-dir", DATA]);
    const missing = r.lines.filter((l) => /^FAIL\s+trial line \d+ is in the journal/.test(l)).length;
    const unexpected = r.lines.filter((l) => /^FAIL\s+UNEXPECTED /.test(l)).length;
    const refused = r.lines.find((l) => l.startsWith("REFUSED:")) || null;
    const result = r.lines.find((l) => l.startsWith("RESULT:")) || null;
    return { ...r, missing, unexpected, refused, result, word: `${result || refused || "(no RESULT line)"} (exit ${r.code}); ${missing} trial line(s) missing, ${unexpected} UNEXPECTED` };
  };
  // 1 · One count changed: the service-templates line with one template more (as if P1 entered one after B4).
  const tIdx = bootALines.findIndex((l) => /^\[crm\] service templates: \d+ with ids/.test(l));
  const countChanged = bootALines.map((l, i) => (i === tIdx ? l.replace(/: (\d+) with ids/, (_, k) => `: ${Number(k) + 1} with ids`) : l));
  const ctl1 = await control("count", countChanged);
  grade(tIdx >= 0 && ctl1.code === 1 && ctl1.missing === 1 && ctl1.unexpected === 1 && ctl1.fail === 2 && ctl1.pass === nTrial - 1,
    "control, one count changed (the [crm] service templates line, +1): exactly 1 trial line missing and 1 UNEXPECTED, exit 1", ctl1.word);
  // 2 · The monthly state changed, the source still the file: the known difference allows the source only.
  const mIdx = bootALines.findIndex((l) => /^\[monthly-engagements\] configuration: /.test(l));
  const stateEnabled = bootALines.map((l, i) => (i === mIdx ? "[monthly-engagements] configuration: AUTO_MONTHLY_ENGAGEMENTS_ENABLED; state=enabled; source=environment-file." : l));
  const ctl2 = await control("state", stateEnabled);
  grade(mIdx >= 0 && ctl2.code === 1 && ctl2.missing === 1 && ctl2.unexpected === 1 && ctl2.pass === nTrial - 1,
    "control, boot A's monthly line enabled (still read from .env): the known difference does not swallow the state; 1 missing and 1 UNEXPECTED, exit 1", ctl2.word);
  // 3 · The known difference reversed: boot A's monthly line in the trial's form (source=process-environment.).
  const sourceReversed = bootALines.map((l, i) => (i === mIdx ? l.replace(/source=environment-file\.$/, "source=process-environment.") : l));
  const ctl3 = await control("reversed", sourceReversed);
  grade(mIdx >= 0 && ctl3.code === 2 && Boolean(ctl3.refused) && /--actual/.test(ctl3.refused) && ctl3.result === null,
    "control, the known difference reversed (boot A's monthly line in the trial's form): not accepted; refused before any row (exit 2), naming --actual", ctl3.word);
  // 4 · Boot A's lines on both sides: the vacuous comparison the source check exists for.
  const ctl4 = await control("self", bootALines, { expected: BOOTA_LINES });
  grade(ctl4.code === 2 && Boolean(ctl4.refused) && /--expected/.test(ctl4.refused) && ctl4.result === null,
    "control, boot A's lines as both --expected and --actual: refused (exit 2), naming --expected (it would otherwise pass every row)", ctl4.word);
  // 5 · An empty --actual: every trial line missing, exit 1 (a boot that printed none of the lines is boot A's failure).
  const ctl5 = await control("empty-actual", []);
  grade(ctl5.code === 1 && ctl5.missing === nTrial && ctl5.unexpected === 0 && ctl5.pass === 0,
    "control, an empty --actual: every trial line FAILs, 0 PASS, exit 1", ctl5.word);
  // 6 · An empty --expected: refused (a comparison against nothing would pass whatever the journal says).
  const EMPTY = path.join(SCRATCH, "control-empty-expected.lines");
  fs.writeFileSync(EMPTY, "");
  const ctl6 = await control("empty-expected-actual", bootALines, { expected: EMPTY });
  grade(ctl6.code === 2 && Boolean(ctl6.refused) && ctl6.result === null, "control, an empty --expected: refused, exit 2", ctl6.word);
  note(`W6 controls: count ${ctl1.word}; state ${ctl2.word}; reversed ${ctl3.word}; self ${ctl4.word}; empty --actual ${ctl5.word}; empty --expected ${ctl6.word}`);

  section("B4 list, line by line (boot A)");
  const mig1 = one(A, /^\[migration\] 2026-09-drop-old-crm-page-keys: backup\(s\) written -> /);
  const mig1b = matching(A, /^\[migration\] drop-old-crm-page-keys: removed the crm, activity and lost page keys from (\d+) position\(s\)/);
  grade(mig1 === 1 && mig1b.length === 1 && /from 21 position\(s\)/.test(mig1b[0]), "[migration] 2026-09-drop-old-crm-page-keys: backup line, then removed from 21 position(s)",
    `backup lines ${mig1}; ${mig1b.map((l) => (/from (\d+) position/.exec(l) || [])[1]).join(",") || "no removed line"} position(s)`);
  const mig2 = one(A, /^\[migration\] 2026-09-drop-retired-capability-names: backup\(s\) written -> /);
  const mig2b = matching(A, /^\[migration\] drop-retired-capability-names: examined (\d+) account\(s\) — no stored capability name outside the vocabulary; nothing to strip$/);
  const dropped = one(A, /^\[migration\]\s+account #\d+: dropped \[/);
  grade(mig2 === 1 && mig2b.length === 1 && /examined 24 account/.test(mig2b[0]) && dropped === 0,
    "[migration] 2026-09-drop-retired-capability-names: backup line, then examined 24 account(s), nothing to strip; no account #id: dropped line",
    `backup lines ${mig2}; examined ${mig2b.map((l) => (/examined (\d+)/.exec(l) || [])[1]).join(",") || "(no line)"}; dropped lines ${dropped}`);
  const i1528 = texts(A).findIndex((t) => /^\[roles\] UID 1528: dropped \d+ unknown name\(s\)/.test(t));
  const before1528 = i1528 >= 0 ? texts(A).slice(0, i1528) : texts(A);
  const drift1537 = before1528.map((t) => /^\[roles\] UID 1537: (\S+) drifts from ALL_ACTIONS — missing \[(.*?)\], extra \[(.*?)\]$/.exec(t)).filter(Boolean);
  const seven = [...RETIRED_CAPABILITIES].sort().join(",");
  const driftKeys = drift1537.map((m) => m[1]);
  grade(drift1537.length === 4 && drift1537.every((m) => m[2] === "" && m[3].split(", ").sort().join(",") === seven)
    && driftKeys.includes("admin") && driftKeys.includes("ceo") && driftKeys.filter((k) => /managing_partner$/.test(k)).length === 2,
    "4 lines [roles] UID 1537: <key> drifts from ALL_ACTIONS — missing [], extra [the seven retired names] (admin, ceo, the two Managing Partner rows), before the repair",
    `${drift1537.length} line(s): ${driftKeys.join(", ")}`);
  const beforeLines = before1528.filter((t) => /^\[roles\] UID 1528: \S+ before = \[/.test(t));
  const dropLines = before1528.map((t) => /^\[roles\] UID 1528: (\S+) dropping (\d+) unknown name\(s\) = \[(.*)\]$/.exec(t)).filter(Boolean);
  const dropSum = dropLines.reduce((n, m) => n + Number(m[2]), 0);
  const dropNames = new Set(dropLines.flatMap((m) => m[3].split(", ").filter(Boolean)));
  const firstPair = before1528.findIndex((t) => /^\[roles\] UID 1528: \S+ before = \[/.test(t));
  const lastDrift = before1528.map((t, i) => (/^\[roles\] UID 1537: \S+ drifts from/.test(t) ? i : -1)).filter((i) => i >= 0).pop();
  grade(beforeLines.length === 19 && dropLines.length === 19 && dropSum === 74 && (lastDrift === undefined || firstPair > lastDrift),
    "19 pairs [roles] UID 1528: <key> before / dropping N unknown name(s), N adding up to 74, after the four drift lines",
    `${beforeLines.length} before, ${dropLines.length} dropping, N sum ${dropSum}; names dropped ${[...dropNames].sort().join(", ")}`);
  info("the names UID 1528 drops are exactly the seven retired names", [...dropNames].sort().join(",") === seven ? "yes" : `no: ${[...dropNames].filter((n) => !RETIRED_CAPABILITIES.includes(n)).join(", ")}`);
  grade(one(A, /^\[roles\] UID 1528: dropped 74 unknown name\(s\) across 19 role\(s\); re-checked after write — 0 remain\. A second boot is a no-op\.$/) === 1
    && one(A, /^\[roles\] UID 1528: backup /) === 1, "[roles] UID 1528: dropped 74 unknown name(s) across 19 role(s) ... A second boot is a no-op., with its backup line");
  grade(one(A, /^\[roles\] UID 1537: repaired 4 full-access role\(s\) to equal full access \(35 name\(s\)\);.* 0 integrity finding\(s\)\.$/) === 1,
    "[roles] UID 1537: repaired 4 full-access role(s) to equal full access (35 name(s)); ... 0 integrity finding(s).");
  const driftA = matching(A, /^\[roles\] DRIFT: roles\.json diverges from DEFAULT_ROLES \((\d+)\)/);
  info("[roles] DRIFT lines (B1 records the running 2a72930's count; B4 expects the same)", `${driftA.length}${driftA.length ? `; N ${driftA.map((l) => (/\((\d+)\)/.exec(l) || [])[1]).join(",")}` : ""}`);
  note(`boot A: [roles] DRIFT lines ${driftA.length}${driftA.length ? ` (N ${driftA.map((l) => (/\((\d+)\)/.exec(l) || [])[1]).join(",")})` : ""}`);
  const ROLE_SPLIT_LINE = "[role-split] applied: 20 position row(s); 22 account(s) on their own position row; 0 naming a row that does not exist.";
  grade(one(A, /^\[role-split\] /) === 1 && texts(A).includes(ROLE_SPLIT_LINE), `boot A: ${ROLE_SPLIT_LINE}`, matching(A, /^\[role-split\] /).join(" | ").slice(0, 200));
  grade(one(A, /^\[crm\] rollout=admin — the CRM is visible to the Administrator only\.$/) === 1 && one(A, /^\[crm\] rollout=/) === 1, "boot A: [crm] rollout=admin, once");
  grade(texts(A).filter((t) => t === "[crm] store=ready records=6 highWater=6").length === 1, "boot A: [crm] store=ready records=6 highWater=6", matching(A, /^\[crm\] store=/).join(" | "));
  grade(texts(A).filter((t) => t === "[crm] handover Odoo writes=off (CRM_HANDOVER_ODOO_WRITES is not exactly \"on\")").length === 1 && one(A, /^\[crm\] handover Odoo writes=/) === 1, "boot A: [crm] handover Odoo writes=off (...), once");
  const renewal = matching(A, /^\[crm\] renewal-settings=/);
  grade(renewal.length === 1 && /^\[crm\] renewal-settings=ready /.test(renewal[0]), "boot A: [crm] renewal-settings=ready ... (defaults or stored vN, as P2)", renewal.join(" | "));
  // The three lines the first runs found outside the B4 list (runbook B4 now names them), graded against the copy.
  const templatesInCopy = listIn(LIVE, "service-templates.json").length;
  const templLine = `[crm] service templates: ${templatesInCopy} with ids, 0 assigned now`;
  grade(one(A, /^\[crm\] service templates: /) === 1 && texts(A).includes(templLine), `boot A: ${templLine} (the copy's service-templates.json holds ${templatesInCopy})`, matching(A, /^\[crm\] service templates: /).join(" | "));
  const rateInCopy = readJson(path.join(LIVE, "crm-settings.json"))?.exchangeRate?.rate ?? "none";
  const settingsLine = `[crm] settings=ready rate=${rateInCopy}`;
  grade(one(A, /^\[crm\] settings=/) === 1 && texts(A).includes(settingsLine), `boot A: ${settingsLine} (the copy's crm-settings.json rate)`, matching(A, /^\[crm\] settings=/).join(" | "));
  const policy = matching(A, /^\[default-deny\] writes: /);
  grade(policy.length === 1 && /one of 85 declared route\(s\), or it is refused \(SCOPE_FORBIDDEN_WRITE\)\. HEAD gets the GET's read check\.$/.test(policy[0]),
    "boot A: one [default-deny] writes: ... one of 85 declared route(s), or it is refused (SCOPE_FORBIDDEN_WRITE). HEAD gets the GET's read check.", `${policy.length} line(s)`);
  const ra = matching(A, /^\[route-authority\] /);
  // The figures are X2's, read from the runbook at setup (FIG), not written again here.
  const raOk = (l) => new RegExp(`— ${FIG.switch.declared} mutating route\\(s\\) on the router; declared ${FIG.switch.declared} \\(.*\\bcapability=${FIG.switch.capability}\\b.*\\); undeclared 0; stale 0;`).test(l || "");
  grade(ra.length === 1 && raOk(ra[0]), `boot A: [route-authority] ${FIG.switch.declared} mutating route(s); declared ${FIG.switch.declared} (capability=${FIG.switch.capability}); undeclared 0; stale 0`, (ra[0] || "(no line)").slice(0, 200));
  grade(one(A, /^\[default-deny\] boot: 0 write registration\(s\)/) === 1, "boot A: [default-deny] boot: 0 write registration(s) ...");
  grade(one(A, /^\[monthly-engagements\] configuration: AUTO_MONTHLY_ENGAGEMENTS_DISABLED; state=disabled; /) === 1, "boot A: [monthly-engagements] configuration: AUTO_MONTHLY_ENGAGEMENTS_DISABLED; state=disabled", matching(A, /^\[monthly-engagements\] configuration:/).join(" | "));
  const gateLine = (h) => matching(h, /^\[odoo-write-gate\] /);
  grade(gateLine(A).length === 1 && new RegExp(`^\\[odoo-write-gate\\] database=${ALLOWLISTED_DB}; .*verdict=PERMITTED`).test(gateLine(A)[0]), "boot A: one [odoo-write-gate] line, PERMITTED for the allowlisted database", gateLine(A).join(" | ").slice(0, 200));
  const sched = matching(A, /^\[scheduler\] Daily overdue scan scheduled for /);
  grade(sched.length === 1, "boot A: [scheduler] Daily overdue scan scheduled for ... (record the time)", sched.join(" | "));
  note(`boot A: ${sched[0] || "(no scheduler line)"}`);
  grade(one(A, TRIGGER_RE) === 1, "boot A: [monthly-engagements] startup trigger skipped: AUTO_MONTHLY_ENGAGEMENTS_DISABLED — ..., about 5 s after listen", triggerAfter(A));
  const badA = texts(A).filter((t) => /ABORTED|store write FAILED|\[account-sequence\] MISSING|unavailable/.test(t));
  grade(badA.length === 0, "boot A: no ABORTED, store write FAILED, [account-sequence] MISSING or unavailable line", prefixes(badA));
  const jsErrA = texts(A).filter((t) => /TypeError|SyntaxError|ReferenceError|Cannot find|unhandled/i.test(t));
  grade(jsErrA.length === 0, "boot A: grep -ciE \"TypeError|SyntaxError|ReferenceError|Cannot find|unhandled\" gives 0", String(jsErrA.length));
  grade(mstate(A) === "disabled", "boot A: the runbook's mstate reads disabled", mstate(A) || "(nothing)");
  // The runbook's B4 list names every line W6's grep (vars.sh SEL) selects. W6 itself compares the journal with the
  // trial's own lines (chk journal, above).
  const B4_LIST = [
    /^\[migration\] 2026-09-drop-old-crm-page-keys: backup\(s\) written -> /,
    /^\[migration\] drop-old-crm-page-keys: removed the crm, activity and lost page keys from \d+ position\(s\)/,
    /^\[migration\] 2026-09-drop-retired-capability-names: backup\(s\) written -> /,
    /^\[migration\] drop-retired-capability-names: examined \d+ account\(s\) — /,
    /^\[migration\]\s+account #\d+: dropped \[/,
    /^\[roles\] UID 1537: \S+ drifts from ALL_ACTIONS — /,
    /^\[roles\] UID 1528: \S+ before = \[/,
    /^\[roles\] UID 1528: \S+ dropping \d+ unknown name\(s\) = \[/,
    /^\[roles\] UID 1528: dropped \d+ unknown name\(s\) across /,
    /^\[roles\] UID 1528: backup /,
    /^\[roles\] UID 1537: repaired /,
    /^\[roles\] DRIFT: roles\.json diverges from DEFAULT_ROLES /,
    /^\[role-split\] applied: /,
    /^\[crm\] rollout=admin — /,
    /^\[crm\] store=ready /,
    /^\[crm\] handover Odoo writes=off /,
    /^\[crm\] service templates: \d+ with ids, 0 assigned now$/,
    /^\[crm\] settings=ready rate=/,
    /^\[crm\] renewal-settings=ready /,
    /^\[default-deny\] writes: every request under the guarded prefixes /,
    /^\[route-authority\] .* mutating route\(s\) on the router; declared /,
    /^\[default-deny\] boot: /,
    /^\[monthly-engagements\] configuration: /,
    /^\[odoo-write-gate\] .*verdict=PERMITTED/,
    /^\[scheduler\] Daily overdue scan scheduled for /,
    TRIGGER_RE,
  ];
  const unlisted = texts(A).filter((t) => SEL.test(t) && !B4_LIST.some((re) => re.test(t)));
  grade(unlisted.length === 0, "RUNBOOK B4: the list names every line W6's grep selects (none outside it)",
    unlisted.length ? `${unlisted.length} line(s) outside the list: ${unlisted.map((t) => t.slice(0, 100)).join(" | ")}` : "none outside it");
  info("boot A: Odoo calls during the boot", tally(callsIn("boot A")));

  section("W7/W8 the stores after boot A");
  const newEntries = fs.readdirSync(DATA).filter((f) => !fs.existsSync(path.join(DATA0, f)));
  // Runbook W7: none if W4 recorded "backups: present", exactly "new store: backups" if it recorded "absent".
  grade(canon(newEntries) === canon(backupsAtW4 ? [] : ["backups"]),
    `W7: the new-store loop prints ${backupsAtW4 ? "nothing (W4: backups present)" : "only \"new store: backups\" (W4: backups absent)"}`,
    `${newEntries.join(", ") || "none"}`);
  note(`W7 new DATA_DIR entries after boot A: ${newEntries.join(", ") || "none"}`);
  await checkStep("W8", ["after-a", "--data-dir", DATA, "--backup-dir", DATA0, "--model", MODEL, "--row", String(ROW11), "--row-state", "unchanged", "--expect-changed-records", "none"]);
  await checkStep("W8", ["positions", "--data-dir", DATA, "--model", MODEL, "--rollout", "admin", "--expect-crm-users", "1", "--expect-handover-users", "1"], { show: "fail", want: 49 });

  // ══ 4 · test data, as the Administrator ═══════════════════════════════════════════════════════════
  section("T1 engagement 3's client is not #4");
  const recs0 = listIn(DATA, "crm-records.json");
  const e3 = recOf(recs0, "engagement", ENG3);
  grade(Boolean(e3) && e3.clientId !== CLIENT4, `T1: engagement #${ENG3}'s clientId is not ${CLIENT4} (the store)`, e3 ? `client #${e3.clientId}` : "no engagement 3");
  await checkStep("T1", ["eng3", "--data-dir", DATA, "--tree", APP, "--engagement", String(ENG3), "--not-client", String(CLIENT4)], { want: 16 });
  await checkStep("T1", ["pre", "--data-dir", DATA, "--tree", APP, "--engagement", String(ENG3), "--client", String(CLIENT4), "--row", String(ROW11), "--test-service", "ZZQXJKW"], { show: "fail" });

  section("T2 Reports for company 1, before the mark");
  const auditOf = (prefix) => listIn(DATA, "audit-log.json").filter((x) => x && String(x.message).startsWith(prefix));
  const aud = (prefix) => { const e = auditOf(prefix).sort((x, y) => String(x.ts).localeCompare(String(y.ts))).pop(); return e ? `${e.ts} ${J(e.facts)}` : "none"; };
  fs.copyFileSync(path.join(DATA, "crm-records.json"), path.join(SCRATCH, "crm-records.pre-mark.json"));
  info("T2: aud \"updated CRM client #4\" before the mark", aud(`updated CRM client #${CLIENT4}`));
  mock.phase = "T2";
  const r2 = await httpReq(PORTS.A, "GET", "/integrations/crm/reports?companyId=1", { cookie: A.adminCookie });
  const f2 = figures(r2.json, MIX_KEYS);
  grade(r2.status === 200, "T2: GET /integrations/crm/reports?companyId=1 (the Administrator) answers 200", `${r2.status}; ${figWord(f2)}`);
  info("T2: the screen's percentages (funnel)", f2.pct.join(", "));
  info("T2: the screen's percentages (revenue-mix shares)", f2.shares.join(", "));
  note(`T2 HTTP: ${figWord(f2)}; funnel % ${f2.pct.join(", ")}; shares ${f2.shares.join(", ")}`);
  const t2 = await checkStep("T2", ["reports", "--data-dir", DATA, "--tree", APP, "--company", "1", "--client", String(CLIENT4), "--engagement", String(ENG3), "--marked", "no", "--expect-deals", "-1", "--expect-le", "-55000", "--expect-funnel", "-1"], { want: 17 });
  const catLine = toolLine(t2, new RegExp(`engagement #${ENG3} counts in the revenue mix the same way`));
  const cat3 = catLine ? (/: (\S+) -> (\S+)$/.exec(catLine) || [])[1] : null;
  grade(Boolean(cat3) && Number(f2.mix?.[cat3]?.count) >= 1, `T2: engagement #${ENG3}'s deal is counted (its category, from the tool, has a deal on the route's answer)`, `${cat3 ?? "(no category)"} ${f2.mix?.[cat3]?.count ?? "-"}/${f2.mix?.[cat3]?.totals?.total ?? "-"}`);
  const tc = toolMix(t2, "counted"); const tf = toolFunnel(t2);
  grade(tc !== null && tc.count === f2.count && tc.total === f2.total && tf.cohortA === f2.cohort
    && tf.stages.length === f2.stages.length && tf.stages.every((s, i) => s.key === f2.stages[i].key && s.a === f2.stages[i].reached),
    "T2: the route's figures equal the tool's \"counted\" side (deals, LE, cohort, every stage)",
    `route ${f2.count}/${f2.total} cohort ${f2.cohort}; tool ${tc ? `${tc.count}/${tc.total}` : "(no line)"} cohort ${tf.cohortA}`);
  const tp = toolArrows(t2, /funnel percentages as Reports shows them/); const ts = toolArrows(t2, /revenue-mix shares as Reports shows them/);
  grade(tp !== null && canon(tp.map((x) => `${x.key} ${x.a}`)) === canon(f2.pct) && ts !== null && canon(ts.map((x) => `${x.key} ${x.a}`)) === canon(f2.shares),
    "T2: the screen's percentages from the route equal the tool's counted-side percentage lines", `tool funnel ${tp ? tp.map((x) => `${x.key} ${x.a}`).join(", ") : "-"}; shares ${ts ? ts.map((x) => `${x.key} ${x.a}`).join(", ") : "-"}`);

  section("T3 mark client #4 (PATCH, the body the Clients tab sends)");
  const c4 = recOf(listIn(DATA, "crm-records.json"), "client", CLIENT4);
  const auditCount3 = auditOf(`updated CRM client #${CLIENT4}`).length;
  const t3At = new Date().toISOString();
  mock.phase = "T3";
  const r3 = await httpReq(PORTS.A, "PATCH", `/integrations/crm/clients/${CLIENT4}`, { cookie: A.adminCookie, body: { version: c4?.version, excludeFromFigures: true } });
  const c4After = recOf(listIn(DATA, "crm-records.json"), "client", CLIENT4);
  grade(r3.status === 200 && r3.json?.client?.excludeFromFigures === true && c4After?.excludeFromFigures === true && c4After?.version === (c4?.version ?? NaN) + 1,
    `T3: PATCH /integrations/crm/clients/${CLIENT4} {version:${c4?.version}, excludeFromFigures:true} -> 200; the answer and the store are marked; version +1`,
    `${r3.status} ${r3.json?.code ?? ""} answer=${J(r3.json?.client?.excludeFromFigures)} store=${J(c4After?.excludeFromFigures)} version ${c4?.version}->${c4After?.version}`);
  let e3a = null;
  for (let i = 0; i < 20 && !e3a; i += 1) {
    const list = auditOf(`updated CRM client #${CLIENT4}`);
    if (list.length > auditCount3) e3a = list.sort((x, y) => String(x.ts).localeCompare(String(y.ts))).pop();
    else await sleep(100);
  }
  const wantFacts = { recordId: CLIENT4, companyId: 1, changed: ["excludeFromFigures"], excludeFromFigures: true };
  grade(Boolean(e3a) && canon(e3a.facts) === canon(wantFacts) && String(e3a.ts) >= t3At && e3a.actorAccountId === 1 && e3a.category === "crm",
    "T3: aud \"updated CRM client #4\" prints a time after the press, with the facts {\"recordId\":4,\"companyId\":1,\"changed\":[\"excludeFromFigures\"],\"excludeFromFigures\":true}, by #1",
    e3a ? `${e3a.ts} ${J(e3a.facts)} by #${e3a.actorAccountId} (${e3a.category}); new entries ${auditOf(`updated CRM client #${CLIENT4}`).length - auditCount3}` : "none");
  note(`T3: ${r3.status}; audit ${e3a ? `${e3a.ts} ${J(e3a.facts)}` : "none"}`);

  section("T4 Reports again");
  mock.phase = "T4";
  const r4 = await httpReq(PORTS.A, "GET", "/integrations/crm/reports?companyId=1", { cookie: A.adminCookie });
  const f4 = figures(r4.json, MIX_KEYS);
  info("T4: the route", `${r4.status}; ${figWord(f4)}`);
  info("T4: the screen's percentages (funnel)", f4.pct.join(", "));
  info("T4: the screen's percentages (revenue-mix shares)", f4.shares.join(", "));
  note(`T4 HTTP: ${figWord(f4)}; funnel % ${f4.pct.join(", ")}; shares ${f4.shares.join(", ")}`);
  const dDeals = f4.count - f2.count;
  const dLe = f4.total !== null && f2.total !== null ? f4.total - f2.total : null;
  grade(r4.status === 200 && dDeals === -1 && dLe === -55000n, "T4: the revenue mix loses EXACTLY 1 deal and 55,000 LE", `deals ${dDeals}; LE ${dLe}`);
  const dStages = f2.stages.map((s, i) => (f4.stages[i]?.reached ?? NaN) - s.reached);
  grade(f4.cohort - f2.cohort === -1 && f2.stages.length === f4.stages.length && dStages.every((d) => d === -1),
    "T4: the funnel cohort and every stage lose EXACTLY 1", `cohort ${f2.cohort}->${f4.cohort}; ${f2.stages.map((s, i) => `${s.key} ${s.reached}->${f4.stages[i]?.reached}`).join(", ")}`);
  grade(Boolean(cat3) && canon(f4.mix?.[cat3]) === canon(f2.mix?.[cat3]) && Number(f4.mix?.[cat3]?.count) >= 1,
    `T4: engagement #${ENG3} is still counted (its category ${cat3 ?? "-"} is unchanged by the mark)`, `${cat3 ?? "-"} ${f2.mix?.[cat3]?.count}/${f2.mix?.[cat3]?.totals?.total} -> ${f4.mix?.[cat3]?.count}/${f4.mix?.[cat3]?.totals?.total}`);
  const t4 = await checkStep("T4", ["reports", "--data-dir", DATA, "--tree", APP, "--company", "1", "--client", String(CLIENT4), "--engagement", String(ENG3), "--marked", "yes", "--expect-deals", "-1", "--expect-le", "-55000", "--expect-funnel", "-1", "--before-records", path.join(SCRATCH, "crm-records.pre-mark.json")], { want: 21 });
  const tl = toolMix(t4, "left"); const tc4 = toolMix(t4, "counted"); const tf4 = toolFunnel(t4);
  grade(tl !== null && tl.count === f4.count && tl.total === f4.total && tf4.cohortB === f4.cohort && tf4.stages.every((s, i) => s.b === f4.stages[i]?.reached),
    "T4: the route's figures equal the tool's \"left out\" side (deals, LE, cohort, every stage)", `route ${f4.count}/${f4.total} cohort ${f4.cohort}; tool ${tl ? `${tl.count}/${tl.total}` : "(no line)"} cohort ${tf4.cohortB}`);
  grade(tc4 !== null && tc4.count === f2.count && tc4.total === f2.total, "T4: the tool's \"counted\" side (the store, unmarked in memory) equals the route's T2 answer", `tool ${tc4 ? `${tc4.count}/${tc4.total}` : "-"}; T2 route ${f2.count}/${f2.total}`);
  const tp4 = toolArrows(t4, /funnel percentages as Reports shows them/); const ts4 = toolArrows(t4, /revenue-mix shares as Reports shows them/);
  grade(tp4 !== null && canon(tp4.map((x) => `${x.key} ${x.b}`)) === canon(f4.pct) && ts4 !== null && canon(ts4.map((x) => `${x.key} ${x.b}`)) === canon(f4.shares),
    "T4: the screen's percentages from the route equal the tool's left-out-side percentage lines", `tool funnel ${tp4 ? tp4.map((x) => `${x.key} ${x.b}`).join(", ") : "-"}; shares ${ts4 ? ts4.map((x) => `${x.key} ${x.b}`).join(", ") : "-"}`);
  info("T2-T4 Odoo calls", `T2 ${tally(callsIn("T2"))}; T3 ${tally(callsIn("T3"))}; T4 ${tally(callsIn("T4"))}`);

  section("T5 retire delivery row 11 (the round-8 route; writes still off)");
  await checkStep("T5 first", ["after-a", "--data-dir", DATA, "--backup-dir", DATA0, "--model", MODEL, "--row", String(ROW11), "--row-state", "unchanged", "--expect-changed-records", `client:${CLIENT4}`], { show: "fail" });
  const auditCount5 = auditOf(`retired CRM delivery row #${ROW11}`).length;
  const t5At = new Date().toISOString();
  mock.phase = "T5";
  const r5 = await httpReq(PORTS.A, "POST", `/integrations/crm/delivery-rows/${ROW11}/retire`, { cookie: A.adminCookie, body: { reason: RETIRE_REASON } });
  const want5 = { ok: true, row: { id: ROW11, status: "completed", retired: true, projectId: PROJECT88 }, deliveryCheckRecorded: true };
  grade(r5.status === 200 && canon(r5.json) === canon(want5), `T5: POST /integrations/crm/delivery-rows/${ROW11}/retire -> 200 ${J(want5)}`, `${r5.status} ${r5.text.slice(0, 200)}`);
  note(`T5: ${r5.status} ${r5.text.slice(0, 160)}`);
  const c5 = callsIn("T5");
  const reads5 = c5.filter((c) => c.model === "project.project" && c.call === "read").map(projectReadWord);
  grade(canon(reads5) === canon([`project.project.read ${J([[PROJECT88]])} fields=${J(["id", "active"])} active_test=false`]) && writesOf(c5).length === 0,
    "T5: its Odoo calls: exactly one read of project 88 (fields id, active; active_test off), and no write", `${tally(c5)}; writes ${writesOf(c5).length}`);
  const rows5 = listIn(DATA, "engagements.json");
  const row11 = rowById(rows5, ROW11); const row11Was = rowById(liveRows, ROW11);
  const st = row11?.retired;
  const { status: _s1, retired: _r1, ...rest11 } = row11 || {};
  const { status: _s0, ...rest11Was } = row11Was || {};
  grade(row11?.status === "completed" && st && st.byAccountId === 1 && st.statusBefore === "active" && st.projectId === PROJECT88 && st.projectState === "missing"
    && st.reason === RETIRE_REASON && typeof st.at === "string" && String(st.at) >= t5At && canon(rest11) === canon(rest11Was),
    `T5: row ${ROW11} is completed with a retired stamp (by #1, statusBefore active, project ${PROJECT88} missing), every other key as in the copy`,
    row11 ? `status ${row11.status}; retired ${st ? `by #${st.byAccountId}, was ${st.statusBefore}, project ${st.projectId} ${st.projectState}` : "none"}; other keys ${canon(rest11) === canon(rest11Was) ? "unchanged" : "CHANGED"}` : "no row 11");
  const vatSame = VAT_ROWS.filter((id) => J(rowById(rows5, id)) === J(rowById(liveRows, id)));
  grade(vatSame.length === VAT_ROWS.length && rows5.length === liveRows.length, "T5: rows 4-10 are byte-identical (as JSON) to the copy; no row added or removed",
    `${vatSame.length} of ${VAT_ROWS.length} identical; ${rows5.length} row(s) now, ${liveRows.length} in the copy`);
  let e5a = null;
  for (let i = 0; i < 20 && !e5a; i += 1) {
    const list = auditOf(`retired CRM delivery row #${ROW11}`);
    if (list.length > auditCount5) e5a = list.sort((x, y) => String(x.ts).localeCompare(String(y.ts))).pop();
    else await sleep(100);
  }
  grade(Boolean(e5a) && e5a.facts?.projectState === "missing" && String(e5a.ts) >= t5At, `T5: aud "retired CRM delivery row #${ROW11}": a time after the call; projectState missing`,
    e5a ? `${e5a.ts} ${J(e5a.facts)}` : "none");
  grade(one(A, /could not record it/) === 0, "T5: J | grep -c 'could not record it' gives 0", String(one(A, /could not record it/)));
  await checkStep("T5", ["after-a", "--data-dir", DATA, "--backup-dir", DATA0, "--model", MODEL, "--row", String(ROW11), "--row-state", "retired", "--expect-changed-records", `client:${CLIENT4},engagement:${ENG6}`], { show: "fail" });
  const authA = authCalls(mock.calls.filter((c) => ["boot A", "T2", "T3", "T4", "T5"].includes(c.phase)));
  grade(authA.length > 0 && authA.every((c) => c.keyOk === true), "boot A (ODOO_PASSWORD empty): every Odoo authentication and call used ODOO_API_KEY (the mock accepts nothing else)",
    `${authA.length} authenticated call(s), ${authA.filter((c) => c.keyOk).length} with the API key`);
  grade(writesOf(mock.calls).length === 0, "boot A and T1-T5: 0 Odoo write calls reached the mock", tally(writesOf(mock.calls)));

  // ══ 5 · S1 ══════════════════════════════════════════════════════════════════════════════════════
  section("S1 restart: no ODOO_PASSWORD at all, CRM_HANDOVER_ODOO_WRITES=on");
  mock.phase = "S1";
  const stopA = await stop(A);
  const B1 = await boot("S1", PORTS.S1, "S1", ADMIN_PW);
  const envS1 = B1.env;
  grade(!("ODOO_PASSWORD" in envS1) && envS1.CRM_HANDOVER_ODOO_WRITES === "on" && !("CRM_ROLLOUT" in envS1), "S1: the environment has no ODOO_PASSWORD key, writes on, no CRM_ROLLOUT (env.settings)");
  await gradeBuild(B1, "switch");
  info("S1: restart time", `stop ${secs(stopA)} + start to listen ${secs(B1.listenMs)} = ${secs(stopA + B1.listenMs)}`);
  note(`S1 restart: stop ${secs(stopA)} + listen ${secs(B1.listenMs)} = ${secs(stopA + B1.listenMs)}; startup trigger ${triggerAfter(B1)}`);
  out("  the journal (S1's prefixes, cut to 240):");
  printJournal(B1, /^\[(crm|roles|migration|role-split|monthly-engagements|odoo-write-gate|scheduler)\]/);
  grade(texts(B1).filter((t) => t === "[crm] handover Odoo writes=on").length === 1 && one(B1, /^\[crm\] handover Odoo writes=/) === 1 && one(B1, /is not exactly "on"/) === 0,
    "S1: exactly one [crm] handover Odoo writes=on, and no is not exactly \"on\" warning");
  grade(one(B1, /^\[crm\] rollout=admin — /) === 1 && one(B1, /^\[crm\] store=ready records=6 highWater=6$/) === 1, "S1: [crm] rollout=admin and [crm] store=ready records=6 highWater=6", matching(B1, /^\[crm\] (rollout|store)=/).join(" | "));
  grade(texts(B1).includes(ROLE_SPLIT_LINE), "S1: the same [role-split] applied: ... line");
  // The control for W6's comparison: a journal that is not boot A's must fail it.
  const S1_LINES = path.join(SCRATCH, "s1.lines");
  fs.writeFileSync(S1_LINES, texts(B1).filter((t) => SEL.test(t)).map((l) => `${l}\n`).join(""));
  const neg = await runCheck(["journal", "--expected", TRIAL_LINES, "--actual", S1_LINES, "--expected-data-dir", DATA_T, "--actual-data-dir", DATA]);
  grade(neg.code === 1 && neg.fail > 0 && neg.lines.some((l) => /^FAIL\s+UNEXPECTED /.test(l)),
    "the control: chk journal with S1's lines in place of boot A's FAILs (missing trial lines and UNEXPECTED ones), exit 1",
    `${neg.lines.find((l) => l.startsWith("RESULT:")) || "(no RESULT line)"} (exit ${neg.code}); ${neg.lines.filter((l) => /^FAIL\s+UNEXPECTED /.test(l)).length} UNEXPECTED`);
  grade(one(B1, /^\[roles\] UID 1528: examined 33 role\(s\) against 38 assignable name\(s\) — 0 unknown\. Already normalised\.$/) === 1
    && one(B1, /^\[roles\] UID 1537: admin\/ceo actions equal full access \(35 name\(s\)\) — 0 full-access drift; store integrity re-read from disk — 0 finding\(s\)\.$/) === 1,
    "S1: [roles] UID 1528: examined 33 role(s) against 38 assignable name(s) — 0 unknown. Already normalised., and the UID 1537 line", matching(B1, /^\[roles\] UID 15(28|37)/).join(" | ").slice(0, 240));
  grade(one(B1, /^\[migration\]/) === 0, "S1: no [migration] line", `${one(B1, /^\[migration\]/)} line(s); backup(s) written ${one(B1, /^\[migration\] .*backup\(s\) written/)}`);
  grade(one(B1, /^\[monthly-engagements\] configuration: AUTO_MONTHLY_ENGAGEMENTS_DISABLED; state=disabled; /) === 1 && B1.triggerMs !== null && mstate(B1) === "disabled",
    "S1: state=disabled (the runbook's mstate reads disabled), and trig finds the startup-trigger line", `mstate ${mstate(B1) || "(nothing)"}; trigger ${triggerAfter(B1)}`);
  grade(gateLine(B1).length === 1 && /verdict=PERMITTED/.test(gateLine(B1)[0]) && gateLine(B1)[0].includes(`database=${ALLOWLISTED_DB};`), "S1: the write gate PERMITTED for the allowlisted database, once");
  const oldSession = await whoIs(PORTS.S1, A.adminCookie);
  grade(oldSession === 1, "S1: boot A's session still signs the Administrator in (sessions are file-backed and survive restarts, W9)", `account ${oldSession}`);
  const wl1 = await httpReq(PORTS.S1, "GET", "/integrations/crm/workload?companyId=1", { cookie: B1.adminCookie });
  const pool1 = Array.isArray(wl1.json?.people) ? wl1.json.people : [];
  const poolWord = (pool) => pool.map((p) => `#${p.accountId} ${p.link}${p.link === "linked" ? ` inCompany=${p.odooUserInCompany}` : ""}`).join(", ");
  grade(wl1.status === 200 && wl1.json?.odoo?.available === true && wl1.json?.odoo?.code === null
    && canon(pool1.map((p) => p.accountId).sort()) === canon([3, 4]) && pool1.every((p) => p.link === "linked" && p.odooUserInCompany === true),
    "S1: Odoo sign-in works: Workload (company 1) answers with Odoo available, no company note, and #3 and #4 linked in company 1",
    `${wl1.status}; odoo ${J(wl1.json?.odoo)}; pool ${poolWord(pool1)}`);
  const authS1 = authCalls(callsIn("S1"));
  const authS1Calls = callsIn("S1").filter((c) => c.method === "authenticate" || c.method === "session.authenticate");
  grade(authS1Calls.length >= 1 && authS1.every((c) => c.keyOk === true), "S1: the app authenticated against the mock with ODOO_API_KEY (the key is the only credential the mock accepts), and every call carried it",
    `${authS1Calls.length} authenticate call(s); ${authS1.filter((c) => c.keyOk).length} of ${authS1.length} authenticated call(s) with the key`);
  const q1 = await httpReq(PORTS.S1, "GET", "/integrations/crm/handovers?companyId=1", { cookie: B1.adminCookie });
  const q1e3 = (q1.json?.clients || []).flatMap((c) => c.engagements || []).find((e) => e.id === ENG3);
  const q1Action = rowAction(q1e3?.handover, q1.json?.odooWrites);
  grade(q1.status === 200 && q1.json?.odooWrites === "on" && q1e3?.handover?.state === "queued" && q1Action === "start",
    "S1: the Handover tab's data: odooWrites on (no writes-off banner, no waiting tag); engagement 3 queued, and its row offers Start (not pressed)",
    `${q1.status} odooWrites=${q1.json?.odooWrites}; eng3 ${q1e3 ? `${q1e3.handover?.state}, waitingForSwitch=${q1e3.handover?.waitingForSwitch}, PM #${q1e3.handover?.projectManagerAccountId}; row action ${q1Action}` : "not listed"}`);
  info("S1: Odoo calls", tally(callsIn("S1")));

  // ══ 6 · S2 ══════════════════════════════════════════════════════════════════════════════════════
  section("S2 restart: plus CRM_ROLLOUT=all");
  mock.phase = "S2";
  const stopS1 = await stop(B1);
  const B2 = await boot("S2", PORTS.S2, "S2", ADMIN_PW);
  await gradeBuild(B2, "switch");
  info("S2: restart time", `stop ${secs(stopS1)} + start to listen ${secs(B2.listenMs)} = ${secs(stopS1 + B2.listenMs)}`);
  note(`S2 restart: stop ${secs(stopS1)} + listen ${secs(B2.listenMs)} = ${secs(stopS1 + B2.listenMs)}; startup trigger ${triggerAfter(B2)}`);
  out("  the journal ([crm], [roles], [migration], [monthly-engagements], [odoo-write-gate], [route-authority]; cut to 240):");
  printJournal(B2, /^\[(crm|roles|migration|role-split|monthly-engagements|odoo-write-gate|scheduler|route-authority)\]/);
  grade(texts(B2).filter((t) => t === "[crm] rollout=all — the CRM is visible to every account holding a CRM capability.").length === 1 && one(B2, /^\[crm\] rollout=/) === 1
    && one(B2, /^\[crm\] CRM_ROLLOUT .* is not exactly "all"/) === 0, "S2: exactly one [crm] rollout=all — the CRM is visible to every account holding a CRM capability., and no is not exactly \"all\" line");
  grade(texts(B2).filter((t) => t === "[crm] handover Odoo writes=on").length === 1 && one(B2, /^\[crm\] store=ready /) === 1
    && one(B2, /^\[monthly-engagements\] configuration: AUTO_MONTHLY_ENGAGEMENTS_DISABLED; state=disabled; /) === 1 && B2.triggerMs !== null && mstate(B2) === "disabled",
    "S2: writes=on once, store=ready, state=disabled (mstate), and the startup-trigger line", `mstate ${mstate(B2) || "(nothing)"}; trigger ${triggerAfter(B2)}`);
  grade(gateLine(B2).length === 1 && /verdict=PERMITTED/.test(gateLine(B2)[0]), "S2: the write gate PERMITTED, once");
  grade(one(B2, /^\[migration\]/) === 0 && texts(B2).includes(ROLE_SPLIT_LINE), "S2: no [migration] line; the same [role-split] applied line");

  section("X1 each CRM position resolves to the approved CRM access");
  await checkStep("X1", ["positions", "--data-dir", DATA, "--model", MODEL, "--approved-table", TABLE, "--expect-crm-users", "1,15,17,18", "--expect-handover-users", "1,15,17"], { want: 58 });

  section("X2 the old CRM screen is gone");
  const ra2 = matching(B2, /^\[route-authority\] /);
  grade(ra2.length === 1 && raOk(ra2[0]), `X2: J | grep '^[route-authority]' reads ${FIG.switch.declared} declared and ${FIG.switch.capability} capability routes (2a72930 read ${FIG.prev.declared} and ${FIG.prev.capability})`, (ra2[0] || "(no line)").slice(0, 200));
  note(`X2 ${(ra2[0] || "(no route-authority line)").slice(0, 170)}`);
  const probes = ["/integrations/odoo/crm/lost-reasons", "/integrations/odoo/crm/1/activities", "/integrations/crm/reports?companyId=1"];
  const got = [];
  for (const p of probes) got.push(`${(await httpReq(PORTS.S2, "GET", p, { cookie: B2.adminCookie })).status} ${p}`);
  grade(canon(got.map((g) => g.split(" ")[0])) === canon(["404", "404", "200"]), "X2: the Administrator's GETs answer 404, 404, 200", got.join("; "));
  const anonOld = await httpReq(PORTS.S2, "GET", probes[0]);
  info("X2: the same old path without a session (proves nothing, as the runbook says)", String(anonOld.status));
  const scr = await runCheck(["screen", "--tree", APP]);
  out(`  $ chk screen --tree <app>`);
  for (const l of scr.lines) out(`    ${l}`);
  const serverRows = [/^(PASS|FAIL)\s+server\/index\.js registers no /, /^(PASS|FAIL)\s+no server file names \/integrations\/odoo\/crm/, /^(PASS|FAIL)\s+no server file names \/integrations\/odoo\/activities/, /^(PASS|FAIL)\s+ALL_PAGES holds no crm, activity or lost page/];
  const serverHits = serverRows.map((re) => scr.lines.find((l) => re.test(l)) || null);
  grade(serverHits.every((l) => l && l.startsWith("PASS")), "X2: chk screen's server rows pass: no old CRM route registered, no server file names an old path, ALL_PAGES has no crm/activity/lost",
    serverHits.map((l) => (l ? l.split(":")[0].replace(/\s+/g, " ") : "(missing row)")).join(" | ").slice(0, 240));
  const allPages = /const ALL_PAGES = \[([^\]]*)\]/.exec(fs.readFileSync(path.join(APP, "server", "index.js"), "utf8"));
  info("X2: ALL_PAGES", allPages ? allPages[1].replace(/"/g, "") : "(not found)");
  info("X2: chk screen's bundle rows", `${scr.lines.filter((l) => /bundle/.test(l) && /^FAIL/.test(l)).length} FAIL here, expected: this tree has no dist/ (B3 builds it on the host), so they are not graded by this rehearsal`);

  section("X3 the seven VAT rows, and nothing started");
  await checkStep("X3", ["after-a", "--data-dir", DATA, "--backup-dir", DATA0, "--model", MODEL, "--row", String(ROW11), "--row-state", "retired"], { show: "fail" });
  const rowsX = listIn(DATA, "engagements.json");
  const vatX = VAT_ROWS.filter((id) => J(rowById(rowsX, id)) === J(rowById(liveRows, id)));
  grade(vatX.length === VAT_ROWS.length, "X3: rows 4-10 byte-identical (as JSON) to the copy (monthly off, no stamps)", `${vatX.length} of ${VAT_ROWS.length}`);
  const monthly = [A, B1, B2].flatMap((h) => matching(h, /^\[monthly-engagements\]/)).filter((t) => !/state=disabled|startup trigger skipped: AUTO_MONTHLY_ENGAGEMENTS_DISABLED/.test(t));
  grade(monthly.length === 0, "X3: the only [monthly-engagements] lines since boot A are the disabled configuration and its skipped startup trigger", String(monthly.length));
  const started = listIn(DATA, "audit-log.json").filter((x) => x && Date.parse(x.ts) >= A.wallStart && /^started the handover/.test(String(x.message))).length;
  grade(started === 0, "X3: no \"started the handover\" audit entry since boot A", String(started));

  section("X4 engagement 3 can be started (checked, never started)");
  await checkStep("X4", ["eng3", "--data-dir", DATA, "--tree", APP, "--engagement", String(ENG3), "--not-client", String(CLIENT4)], { want: 16 });
  mock.phase = "X4 eng3-odoo";
  await checkStep("X4 (against the mock)", ["eng3-odoo", "--expect-db", ALLOWLISTED_DB, "--data-dir", DATA, "--tree", APP, "--engagement", String(ENG3)],
    { extraEnv: { ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${PORTS.MOCK}${MOCK_BASE}`), ODOO_DB: ALLOWLISTED_DB, ODOO_USERNAME: ODOO_USER, ODOO_API_KEY: API_KEY } });
  info("X4: eng3-odoo's Odoo calls", tally(callsIn("X4 eng3-odoo")));
  mock.phase = "S2";
  grade(texts(B2).filter((t) => t === "[crm] handover Odoo writes=on").length === 1 && one(B2, /verdict=PERMITTED/) === 1, "X4: J | grep -cx '[crm] handover Odoo writes=on' and grep -c 'verdict=PERMITTED' give 1 and 1");
  const holderCookie = await signIn(PORTS.S2, handoverHolder, HOLDER_PW);
  grade(Boolean(holderCookie) && (await whoIs(PORTS.S2, holderCookie)) === handoverHolder, `X4: #${handoverHolder} (a crmHandover holder) signs in with its trial password`);
  const qx = await httpReq(PORTS.S2, "GET", "/integrations/crm/handovers?companyId=1", { cookie: holderCookie });
  const qxClient = (qx.json?.clients || []).find((c) => (c.engagements || []).some((e) => e.id === ENG3));
  const qxE3 = qxClient ? qxClient.engagements.find((e) => e.id === ENG3) : null;
  grade(qx.status === 200 && qxE3?.handover?.state === "queued" && Number(qxE3?.handover?.projectManagerAccountId) === 4 && qxE3?.handover?.attempts === 0
    && qx.json?.odooWrites === "on" && qx.json?.mayAssign === true,
    `X4: the handover queue as #${handoverHolder}: engagement 3 queued with Project Manager #4, 0 attempts; odooWrites on; mayAssign true`,
    `${qx.status}; ${qxE3 ? `client #${qxClient.clientId}; state ${qxE3.handover?.state}; PM #${qxE3.handover?.projectManagerAccountId}; attempts ${qxE3.handover?.attempts}` : "engagement 3 not listed"}; odooWrites=${qx.json?.odooWrites}; mayAssign=${qx.json?.mayAssign}`);
  const wlx = await httpReq(PORTS.S2, "GET", "/integrations/crm/workload?companyId=1", { cookie: holderCookie });
  const poolx = Array.isArray(wlx.json?.people) ? wlx.json.people : [];
  const pm4 = poolx.find((p) => p.accountId === 4);
  const pmAccount = listIn(DATA, "accounts.json").find((x) => x && Number(x.id) === 4);
  grade(wlx.status === 200 && pm4?.link === "linked" && pm4?.odooUserInCompany === true && core.crmPmEligible(pmAccount, 1) === true,
    `X4: engagement 3's Project Manager #4 is eligible: in #${handoverHolder}'s Workload pool (the pool is the eligible set), linked to one Odoo user in company 1`,
    `${wlx.status}; pool ${poolWord(poolx)}`);
  note(`X4 queue as #${handoverHolder}: ${qx.status}, eng3 ${qxE3 ? `queued PM #${qxE3.handover?.projectManagerAccountId}` : "not listed"}; pool ${poolWord(poolx)}`);
  // The holder's CRM keys as the server resolves them now (R-S2 compares against these).
  const crmKeysOf = (me) => (Array.isArray(me?.json?.account?.resolvedCapabilities) ? me.json.account.resolvedCapabilities : []).filter((k) => CRM_KEYS.includes(k)).sort();
  const holderCrmS2 = crmKeysOf(await httpReq(PORTS.S2, "GET", "/integrations/odoo/me", { cookie: holderCookie }));
  info(`X4: #${handoverHolder}'s CRM keys at S2 (resolvedCapabilities)`, holderCrmS2.join(", ") || "none");

  section("X5 no errors");
  for (const h of [A, B1, B2]) {
    const e = errLines(h);
    grade(e.length === 0, `RUNBOOK W9/X5: errs | wc -l (errs as vars.sh defines it) gives 0 for ${h.label}`,
      e.length ? `${e.length}: ${prefixes(e)}; ${e.map((t) => t.slice(0, 110)).join(" | ")}` : "0");
  }
  const writesToX5 = writesOf(mock.calls);
  grade(writesToX5.length === 0, "boot A to X5: 0 Odoo write calls (and 0 unexpected calls) reached the mock", `${mock.calls.length} call(s) so far; writes ${writesToX5.length}${writesToX5.length ? `: ${tally(writesToX5)}` : ""}`);

  // ══ 7 · the rollbacks, in the runbook's order: R-S2, then R-S1, then R-A ═══════════════════════════════
  const stateOk = (h) => one(h, /^\[monthly-engagements\] configuration: AUTO_MONTHLY_ENGAGEMENTS_DISABLED; state=disabled; /) === 1 && h.triggerMs !== null && mstate(h) === "disabled";
  const ROLLOUT_ADMIN = "[crm] rollout=admin — the CRM is visible to the Administrator only.";
  const WRITES_OFF = "[crm] handover Odoo writes=off (CRM_HANDOVER_ODOO_WRITES is not exactly \"on\")";
  const exactOnce = (h, line, re) => texts(h).filter((t) => t === line).length === 1 && one(h, re) === 1;

  section("R-S2 rollback: env.settings back (CRM_ROLLOUT removed), one restart");
  mock.phase = "R-S2";
  const stopB2 = await stop(B2);
  const RS2 = await boot("R-S2", PORTS.RS2, "S1", ADMIN_PW);
  grade(!("CRM_ROLLOUT" in RS2.env) && RS2.env.CRM_HANDOVER_ODOO_WRITES === "on" && !("ODOO_PASSWORD" in RS2.env), "R-S2: the settings are env.settings again: no CRM_ROLLOUT, writes on, no ODOO_PASSWORD");
  info("R-S2: restart time", `stop ${secs(stopB2)} + start to listen ${secs(RS2.listenMs)} = ${secs(stopB2 + RS2.listenMs)}`);
  note(`R-S2 restart: stop ${secs(stopB2)} + listen ${secs(RS2.listenMs)}; startup trigger ${triggerAfter(RS2)}`);
  printJournal(RS2, /^\[(crm|migration|role-split|monthly-engagements|odoo-write-gate)\]/);
  grade(exactOnce(RS2, ROLLOUT_ADMIN, /^\[crm\] rollout=/), "R-S2: the journal reads [crm] rollout=admin — ..., once, and no rollout=all", matching(RS2, /^\[crm\] rollout=/).join(" | "));
  grade(exactOnce(RS2, "[crm] handover Odoo writes=on", /^\[crm\] handover Odoo writes=/), "R-S2: writes=on, once (R-S2 leaves the writes as S1 set them)");
  grade(stateOk(RS2), "R-S2: state=disabled (mstate), and trig finds the startup-trigger line", `mstate ${mstate(RS2) || "(nothing)"}; trigger ${triggerAfter(RS2)}`);
  grade(gateLine(RS2).length === 1 && /verdict=PERMITTED/.test(gateLine(RS2)[0]) && one(RS2, /^\[migration\]/) === 0 && texts(RS2).includes(ROLE_SPLIT_LINE),
    "R-S2: the write gate PERMITTED once; no [migration] line; the same [role-split] applied line");
  const holderCookieRS2 = await signIn(PORTS.RS2, handoverHolder, HOLDER_PW);
  const meRS2 = await httpReq(PORTS.RS2, "GET", "/integrations/odoo/me", { cookie: holderCookieRS2 });
  const holderCrmRS2 = crmKeysOf(meRS2);
  grade(holderCrmS2.includes("crmHandover") && meRS2.status === 200 && holderCrmRS2.length === 0,
    `R-S2: #${handoverHolder} holds no CRM key any more (resolvedCapabilities; at S2: ${holderCrmS2.join(", ") || "none"})`, `${meRS2.status}; now ${holderCrmRS2.join(", ") || "none"}`);
  const qRS2 = await httpReq(PORTS.RS2, "GET", "/integrations/crm/handovers?companyId=1", { cookie: holderCookieRS2 });
  grade(qRS2.status === 403 && qRS2.json?.code === "CRM_NOT_RELEASED", `R-S2: #${handoverHolder}'s CRM request is refused, 403 CRM_NOT_RELEASED (200 at X4)`, `${qRS2.status} ${qRS2.json?.code ?? ""}`);
  const adminCrmRS2 = crmKeysOf(await httpReq(PORTS.RS2, "GET", "/integrations/odoo/me", { cookie: RS2.adminCookie }));
  grade(adminCrmRS2.length === CRM_KEYS.length, "R-S2: the Administrator (#1) keeps all six CRM keys", adminCrmRS2.join(", ") || "none");
  await checkStep("R-S2", ["positions", "--data-dir", DATA, "--model", MODEL, "--rollout", "admin", "--expect-crm-users", "1", "--expect-handover-users", "1"], { show: "fail", want: 49 });

  section("R-S1 rollback: env.deploy back (writes off, the empty ODOO_PASSWORD line back), one restart");
  mock.phase = "R-S1";
  const stopRS2 = await stop(RS2);
  const RS1 = await boot("R-S1", PORTS.RS1, "A", ADMIN_PW);
  grade(RS1.env.ODOO_PASSWORD === "" && !("CRM_HANDOVER_ODOO_WRITES" in RS1.env) && !("CRM_ROLLOUT" in RS1.env), "R-S1: the settings are env.deploy again: ODOO_PASSWORD empty, no writes line, no CRM_ROLLOUT");
  info("R-S1: restart time", `stop ${secs(stopRS2)} + start to listen ${secs(RS1.listenMs)} = ${secs(stopRS2 + RS1.listenMs)}`);
  note(`R-S1 restart: stop ${secs(stopRS2)} + listen ${secs(RS1.listenMs)}; startup trigger ${triggerAfter(RS1)}`);
  printJournal(RS1, /^\[(crm|migration|role-split|monthly-engagements|odoo-write-gate)\]/);
  grade(exactOnce(RS1, WRITES_OFF, /^\[crm\] handover Odoo writes=/), "R-S1: exactly one [crm] handover Odoo writes=off (...), and no writes=on", matching(RS1, /^\[crm\] handover Odoo writes=/).join(" | "));
  grade(exactOnce(RS1, ROLLOUT_ADMIN, /^\[crm\] rollout=/), "R-S1: [crm] rollout=admin, once");
  grade(stateOk(RS1), "R-S1: state=disabled (mstate), and trig finds the startup-trigger line", `mstate ${mstate(RS1) || "(nothing)"}; trigger ${triggerAfter(RS1)}`);
  grade(gateLine(RS1).length === 1 && /verdict=PERMITTED/.test(gateLine(RS1)[0]) && one(RS1, /^\[migration\]/) === 0 && texts(RS1).includes(ROLE_SPLIT_LINE),
    "R-S1: the write gate PERMITTED once; no [migration] line; the same [role-split] applied line");
  const qRS1 = await httpReq(PORTS.RS1, "GET", "/integrations/crm/handovers?companyId=1", { cookie: RS1.adminCookie });
  const qRS1e3 = (qRS1.json?.clients || []).flatMap((c) => c.engagements || []).find((e) => e.id === ENG3);
  grade(qRS1.status === 200 && qRS1.json?.odooWrites === "off" && qRS1e3?.handover?.state === "queued" && qRS1e3?.handover?.attempts === 0,
    "R-S1: the Handover tab's data reads odooWrites off (the writes-off banner is back); engagement 3 still queued, 0 attempts",
    `${qRS1.status} odooWrites=${qRS1.json?.odooWrites}; eng3 ${qRS1e3 ? `${qRS1e3.handover?.state}, ${qRS1e3.handover?.attempts} attempt(s)` : "not listed"}`);

  section("R-A rollback: stop, restore the snapshot equal to W4's $RB/data, start the live build 2a72930 on the pre-window settings");
  mock.phase = "R-A";
  const nowHashes = hashTree(DATA);
  const discard = [...new Set([...nowHashes.keys(), ...snapHashes.keys()])].filter((k) => nowHashes.get(k) !== snapHashes.get(k)).sort();
  info("R-A step 1: the stores the restore discards (they differ from the snapshot)", discard.join(", ") || "none");
  note(`R-A discards: ${discard.join(", ") || "none"}`);
  const stopRS1 = await stop(RS1);
  // Step 4: the data folder is moved aside, and the snapshot copied in, with no server running.
  const DATA_ASIDE = path.join(SCRATCH, "data.rolled-back");
  for (let i = 0; ; i += 1) {
    try { fs.renameSync(DATA, DATA_ASIDE); break; } catch (e) { if (i >= 40) throw new CouldNotRun(`R-A: the data folder could not be moved aside (${e.code || e.message})`); await sleep(250); }
  }
  fs.cpSync(SNAP, DATA, { recursive: true });
  grade(sameHashes(hashTree(DATA), snapHashes) && sameHashes(hashTree(DATA), hashTree(DATA0)), "R-A step 4: DATA_DIR is the snapshot again, byte for byte, and so equals W4's $RB/data", `${snapHashes.size} of ${snapHashes.size} file(s); stopped R-S1 in ${secs(stopRS1)}`);
  const RA = await boot("R-A (2a72930)", PORTS.RA, "A", ADMIN_PW, { app: RB_APP });
  await gradeBuild(RA, "prev");
  note(`R-A boot (2a72930): listen ${secs(RA.listenMs)} after spawn; startup trigger ${triggerAfter(RA)}; ${(matching(RA, /^\[route-authority\] /)[0] || "(no route-authority line)").slice(0, 120)}`);
  printJournal(RA, /^\[(crm|migration|role-split|monthly-engagements|odoo-write-gate|route-authority)\]/);
  grade(exactOnce(RA, ROLLOUT_ADMIN, /^\[crm\] rollout=/), "R-A: [crm] rollout=admin — ..., once (as live printed at Go 1)");
  grade(exactOnce(RA, WRITES_OFF, /^\[crm\] handover Odoo writes=/), "R-A: [crm] handover Odoo writes=off (...), once (as at Go 1)");
  grade(exactOnce(RA, ROLE_SPLIT_LINE, /^\[role-split\] /), `R-A: ${ROLE_SPLIT_LINE} (as at Go 1)`, matching(RA, /^\[role-split\] /).join(" | ").slice(0, 200));
  grade(exactOnce(RA, "[crm] store=ready records=6 highWater=6", /^\[crm\] store=/), "R-A: [crm] store=ready records=6 highWater=6 (as at Go 1)", matching(RA, /^\[crm\] store=/).join(" | "));
  grade(stateOk(RA) && gateLine(RA).length === 1 && /verdict=PERMITTED/.test(gateLine(RA)[0]) && one(RA, /^\[migration\]/) === 0,
    "R-A step 7: state=disabled (mstate) with the startup-trigger line, the write gate PERMITTED once, no [migration] line", `mstate ${mstate(RA) || "(nothing)"}; trigger ${triggerAfter(RA)}`);
  const eRA = errLines(RA);
  grade(eRA.length === 0, "R-A: errs | wc -l gives 0 for 2a72930's boot (R-A step 9 reads W9's errs again)", eRA.length ? `${eRA.length}: ${prefixes(eRA)}` : "0");
  const afterRA = hashTree(DATA);
  const changedRA = [...new Set([...afterRA.keys(), ...snapHashes.keys()])].filter((k) => afterRA.get(k) !== snapHashes.get(k)).sort();
  grade(changedRA.length === 0, "R-A: the stores equal the snapshot after 2a72930's boot and sign-in (it rewrote none)", changedRA.join(", ") || `${afterRA.size} file(s) equal`);
  info("R-A: Odoo calls", tally(callsIn("R-A")));

  // ══ 8 · stop, delete, prove ═════════════════════════════════════════════════════════════════════
  section("stop and clean up");
  const stopRA = await stop(RA);
  info("R-A stopped", secs(stopRA));
  const allWrites = writesOf(mock.calls);
  grade(allWrites.length === 0, "the whole run, the B4 trial and the rollbacks included: 0 Odoo write calls (and 0 unexpected calls) reached the mock", `${mock.calls.length} call(s) in all; writes ${allWrites.length}${allWrites.length ? `: ${tally(allWrites)}` : ""}`);
  note(`mock: ${mock.calls.length} calls; writes ${allWrites.length}; by phase: ${[...new Set(mock.calls.map((c) => c.phase))].map((p) => `${p} [${tally(callsIn(p))}]`).join("; ")}`);
  await new Promise((resolve) => mockServer.close(() => resolve()));
  for (const port of PORT_LIST) grade(await portFree(port), `port ${port} is free again (on 127.0.0.1 and on every interface)`);
  const liveAfter = hashTree(LIVE);
  grade(sameHashes(liveBefore, liveAfter), "the live-store copy is byte-identical to before the run", `${liveAfter.size} file(s)`);
}

// ── the clean-up: one function, run once, whichever way the run ends (its end, an error, or a signal) ────────
// It stops every process this run started (the servers and the tool runs; a process started while it runs is
// stopped too), waits for them to exit (a running server holds files open on Windows), closes the mock and
// deletes the temp folder, which holds the scrubbed copy of the stores.
let cleanupPromise = null;
function cleanup() {
  if (cleanupPromise) return cleanupPromise;
  cleanupPromise = (async () => {
    const killed = new Set();
    for (let i = 0; i < 200 && children.some(alive); i += 1) {
      for (const p of children) if (alive(p) && !killed.has(p)) { killed.add(p); try { p.kill(); } catch { /* gone */ } }
      await sleep(50);
    }
    try { mockServer.close(); } catch { /* closed */ }
    await sleep(300);
    let removed = true;
    if (SCRATCH) {
      try { fs.rmSync(SCRATCH, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); } catch { /* checked below */ }
      removed = !fs.existsSync(SCRATCH);
    }
    return { removed, stopped: !children.some(alive) };
  })();
  return cleanupPromise;
}
let reported = false;
function report(r, why) {
  if (reported) return;
  reported = true;
  out("");
  out("== SUMMARY");
  for (const s of SUMMARY) out(`  ${s}`);
  out(`  temp folder deleted: ${SCRATCH ? (r.removed ? "yes" : "NO") : "(none made)"}; servers and tool runs stopped: ${r.stopped ? "yes" : "NO"}`);
  if (failed.length) { out("  FAILED rows:"); for (const f of failed) out(`    - ${f}`); }
  out(`REHEARSAL: ${counts.PASS} PASS, ${counts.FAIL} FAIL${why ? ` (${why})` : ""}`);
}
// SIGINT (Ctrl+C), SIGTERM and SIGHUP (the terminal closed) run the same clean-up, then exit 2. A second signal
// exits at once. The exit hook is the last backstop: it stops any process still running, synchronously.
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  try {
    process.on(sig, () => {
      if (interrupted) { process.exit(2); return; }
      interrupted = sig;
      out("");
      out(`INTERRUPTED (${sig}): stopping every server and tool run, then deleting the temp folder`);
      cleanup().then((r) => { report(r, `stopped early: ${sig}`); process.exit(2); }, () => process.exit(2));
    });
  } catch { /* a signal this platform cannot watch */ }
}
process.on("exit", () => {
  for (const p of children) if (alive(p)) { try { p.kill(); } catch { /* gone */ } }
  if (SCRATCH && fs.existsSync(SCRATCH)) { try { fs.rmSync(SCRATCH, { recursive: true, force: true }); } catch { /* reported above */ } }
});

let exitCode = 0;
try {
  await main();
  exitCode = counts.FAIL ? 1 : 0;
} catch (e) {
  if (!interrupted) out(`${e instanceof CouldNotRun ? "COULD NOT RUN" : "REHEARSAL ERROR"}: ${e instanceof CouldNotRun ? e.message : e?.stack || e}`);
  exitCode = 2;
} finally {
  if (!interrupted) {
    const r = await cleanup();
    if (SCRATCH && (!r.removed || !r.stopped) && exitCode === 0) exitCode = 1;
    report(r, exitCode === 2 ? "stopped early: could not run" : "");
    process.exitCode = exitCode;
    setTimeout(() => process.exit(exitCode), 3000).unref();
  }
}
