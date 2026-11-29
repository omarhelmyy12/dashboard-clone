// NOTIFICATIONS — A FAILED SAVE ROLLS BACK (ticket 1878), AND READ STATE IS PER PERSON (ticket 1888).
//
// HOW IT MEASURES (effects, not status codes):
//   - boots the tree under test (NRS_TREE; default: the repository this file is in) on a fresh scratch DATA_DIR and
//     SESSION_DIR under the system temp dir, API on 127.0.0.1:6094, against a stateful loopback Odoo JSON-RPC mock on
//     127.0.0.1:6095. The mock answers only the calls it knows and records every other call as UNKNOWN; a FIXTURE row
//     fails on any unknown call. Nothing leaves 127.0.0.1; no .env is read (DOTENV_CONFIG_PATH names a missing file).
//   - the server answering is proven ours on every boot: this run's Administrator signs in and /me names it.
//   - the store is read back from disk (notifications.json), not inferred from a status code.
//
// FIXTURE: the role-split suite's 25-account synthetic roster (docs/role-split-notifications-matrix.mjs), UNSPLIT store,
// roles.json = docs/fixtures/settings-admin-only-live-roles-2026-09-19.json. Projects P1 501 (Kozman, owner #1),
// P2 502 (Kozman, owner #14). T1 7001 in P1, assigned #13, #2, #3, #14, deadline OVERDUE. One overdue "Monthly Closing"
// on each of P1 and P2. Planted tray rows N1, N2 = approval_requested on T1.
//
// SCENARIO A (1888) — one approval request, six recipients. N1 reaches exactly {1,2,13,14,17,18} (#3 sees P1 and holds
// no receiving capability: the control). Also planted: L1 approval_requested with a LEGACY read:true; L2 a mention
// addressed by id to #14 with a legacy read:true; L3 the same, unread; L4 approval_requested whose stored readBy holds
// one valid entry ("13") and two malformed ones.
//   A.L1.legacyMulti  a legacy read:true on a MULTI-recipient row reads UNREAD for all six (we cannot know who read it;
//                     the flag stays on disk, so the choice is reversible)
//   A.L2.legacyTarget a legacy read:true on a row addressed to ONE account is honoured for that account
//   A.L4.normalised   a stored readBy survives the load entry by entry: the valid entry counts, the malformed ones read unread
//   A.one             #13 marks N1 read -> read for #13 only; the other five still see it unread
//   A.one.unread      the other five's unread counts do not move; #13's drops by one
//   A.all             #2 posts {} (exactly what the client's bell sends: mark all) -> only #2's state changes
//   A.nokey           no tray row carries readBy (recipients are not told who read what)
//   A.disk            on disk: N1.readBy {2,13}, N2.readBy {2}; the legacy flags are untouched
//   A.restart         after a restart on the same store, every per-person state is the expected one
//
// SCENARIO B (1878) — the save fails. After boot, notifications.json is replaced by a DIRECTORY, so every write of the
// store fails (the loader has already read the file). Then:
//   B.scan    POST /closings/scan answers 200 (the milestone scan's own work succeeded; the notice was not saved)
//   B.tray    the Administrator's tray equals the tray at boot: no row that is on no disk is shown
//   then an automation run (overdue_alert enabled, T1 overdue) with the save still failing; the directory is removed;
//   the Administrator marks N2 read, which writes the WHOLE in-memory tray:
//   B.disk    the ids on disk equal the ids at boot: no closing or automation row was kept in memory
//   B.seq     a second scan writes its closing rows at max(boot ids)+1, +2: the id sequence was restored
//   B.auto    a second automation run writes exactly ONE automation row: the failed run did not mark T1 as seen
//   (1888, same store) B.markfail: a mark-read whose save fails answers 500 SAVE_FAILED and leaves the row unread;
//   B.disk.readBy: after the successful save, N1 is not read by #1 on disk and N2 is; B.seq.shape: a pushed row is born
//   with readBy {} and the legacy read false.
//
// Env: NRS_TREE (tree under test), NRS_EXPECT = change | c1 | base (which prediction set to mark MISS against; default
// change), NRS_OUT (rows as JSON). Exit 0 only when every row passes.
import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { rosterEnv } from "./lib/role-split-roster.mjs";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TREE = path.resolve(process.env.NRS_TREE || path.join(HERE, ".."));
const EXPECT = process.env.NRS_EXPECT || "change";
const PORT = 6094;
const MOCK_PORT = 6095;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = `${ORIGIN}/integrations/odoo`;
const RUN = crypto.randomBytes(4).toString("hex");
const PW = `Nrs-${RUN}-Pw!9`;
const FAKE = (what) => `fake-${what}-${crypto.randomBytes(9).toString("hex")}`;
const SECRETS = { user: FAKE("user"), pw: FAKE("pw"), key: FAKE("key"), azure: FAKE("azure"), session: FAKE("session") };
const ROLES_FIXTURE = path.join(HERE, "fixtures", "settings-admin-only-live-roles-2026-09-19.json");
const LEDGER = ["2026-07-add-managemembers-capability", "2026-07-add-senior-role", "2026-07-declare-stage-phases",
  "2026-07-drop-dead-page-keys", "2026-07-drop-stored-clientname", "2026-07-manager-lost", "2026-07-remove-odoo-admin-role",
  "2026-07-revalidate-stage-phase-pins", "2026-07-role-rank-hierarchy", "2026-08-add-manageclientcontacts-capability",
  "2026-08-add-runfirmwidejobs-capability", "seed-project-managers-from-engagements"];
const LF = "\n";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lines = (s) => String(s).split(/\r?\n/);

// ── time guards: the in-process daily scan fires at 09:00 LOCAL; the closing dedupe key is the UTC date ──
{
  const now = new Date();
  const localMin = now.getHours() * 60 + now.getMinutes();
  const utcMin = now.getUTCHours() * 60 + now.getUTCMinutes();
  if (localMin >= 8 * 60 + 40 && localMin <= 9 * 60 + 5) { console.error("REFUSED: within 20 minutes of the server's 09:00 local daily scan; run later"); process.exit(2); }
  if (utcMin >= 23 * 60 + 40 || utcMin <= 5) { console.error("REFUSED: too close to UTC midnight (the closing dedupe key is the UTC date); run later"); process.exit(2); }
}
const dayIso = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const OVERDUE = dayIso(-10);

// ── the synthetic roster (the role-split suite's) ───────────────────────────────────────────────────
const K = 1, B = 2;
const R = (id, name, roleKey, tpl, companyId, title, rosterListed = true) => ({ id, name, roleKey, tpl, companyId, title, rosterListed,
  email: id === 1 ? `admin-${RUN}@nrs.example.test` : `u${id}-${RUN}@nrs.example.test` });
const ROSTER = [
  R(1, "NRS Administrator", "admin", "administrator", null, "Administrator", false),
  R(2, "Emam AlWareth", "operations", "operations_manager", K, "Operations Manager - Audit & Tax"),
  R(3, "Abdel Rahman Tawfiq", "senior", "staff_senior", K, "Sr. Tax Associate"),
  R(4, "Mostafa Abdelrazek", "senior", "staff_senior", K, "Sr. Tax Associate"),
  R(5, "Ahmed Aref", "senior", "staff_senior", K, "Sr. Tax Associate"),
  R(6, "Andrew Gamal", "senior", "staff_senior", K, "Sr. Tax Associate"),
  R(7, "Hazem Ibrahim", "employee", "staff_basic", K, "Tax Associate"),
  R(8, "Mahmoud Eid", "employee", "staff_basic", K, "Tax Associate"),
  R(9, "Abdullah Aly", "employee", "staff_basic", K, "Tax Associate"),
  R(10, "Abdel Aziz Adel", "employee", "staff_basic", K, "Tax Associate"),
  R(11, "Abdallah Ashraf", "employee", "staff_basic", K, "Jr. Tax Associate"),
  R(12, "Mark Michael", "employee", "staff_basic", K, "Jr. Tax Associate"),
  R(13, "Heba Hamza", "manager", "staff_oversight", K, "Tax Supervisor"),
  R(14, "Ahmed Fawzi", "manager", "staff_oversight", K, "Tax Manager"),
  R(15, "Mona Wilson", "operations", "business_operations", K, "Business Operations Executive"),
  R(16, "Dalia Dormant", "hr_head", "partnerships_operations", null, "Head of HR", false),
  R(17, "Dina Kozman", "coo", "partnerships_operations", K, "Head of Partnerships & Operations"),
  R(18, "Hani Kozman", "ceo", "company_ceo", K, "Managing Partner"),
  R(19, "Kirollos Osama", "senior", "staff_senior", B, "Sr. Accountant"),
  R(20, "Mahmoud Elderaa", "senior", "staff_senior", B, "Sr. Accountant"),
  R(21, "Amr Ayad", "senior", "staff_senior", B, "Sr. Accountant"),
  R(22, "Mira Hany", "employee", "staff_basic", B, "Accountant"),
  R(23, "Maria Maged", "employee", "staff_basic", B, "Accountant"),
  R(24, "Nadim Ebeid", "employee", "staff_basic", B, "Junior Accountant"),
  R(25, "Rami Roaming", "manager", "staff_oversight", null, "Tax Manager", false),
];
const byId = new Map(ROSTER.map((a) => [a.id, a]));
const uidOf = (accountId) => 100 + accountId;
const COMPANY_NAME = { 1: "NRS Kozman", 2: "NRS Benchmark" };
const PASSWORD_HASH = (() => { const salt = crypto.randomBytes(16).toString("hex"); return `${salt}:${crypto.scryptSync(PW, salt, 64).toString("hex")}`; })();
const P1 = 501, P2 = 502;
const T1 = 7001;
const N1 = 1, N2 = 2, L1 = 3, L2 = 4, L3 = 5, L4 = 6;
const SIX = [1, 2, 13, 14, 17, 18];          // N1's recipients
const LOOKED = [1, 2, 3, 13, 14, 17, 18];    // + #3: sees P1, receives no approvals

// ── rows, predictions ───────────────────────────────────────────────────────────────────────────────
// base = origin/main 5cff74e; c1 = the 5a commit alone (eac2a73); change = both commits.
const A_NEW = ["A/A.L1.legacyMulti", "A/A.L4.normalised", "A/A.one", "A/A.one.unread", "A/A.all", "A/A.disk", "A/A.restart"];
const B_5B = ["B/B.markfail", "B/B.disk.readBy", "B/B.seq.shape"];
const PREDICTED_FAIL = {
  change: new Set([]),
  c1: new Set([...A_NEW, ...B_5B]),
  base: new Set(["B/B.scan", "B/B.tray", "B/B.disk", "B/B.seq", "B/B.auto", ...A_NEW, ...B_5B]),
};
const rows = [];
function check(scen, id, kind, name, want, got, note = "") {
  rows.push({ scen, id, key: `${scen}/${id}`, kind, name, want: String(want), got: String(got), ok: String(want) === String(got), note: String(note) });
}
const fmt = (ids) => [...new Set([...ids].map(Number))].sort((a, b) => a - b).join(",") || "none";

// ── the loopback Odoo JSON-RPC mock (the role-split suite's, trimmed to this fixture) ────────────────
const FIELDS = {
  "res.users": ["id", "name", "login", "active", "share", "company_id", "company_ids", "email"],
  "project.project": ["id", "name", "display_name", "company_id", "user_id", "partner_id", "active"],
  "project.task": ["id", "name", "project_id", "user_ids", "stage_id", "date_deadline", "company_id", "active"],
  "project.milestone": ["id", "name", "deadline", "project_id", "is_reached", "reached_date"],
};
const KNOWN = new Set(["res.users.fields_get", "res.users.search_read",
  "project.project.fields_get", "project.project.search_read", "project.project.read",
  "project.task.fields_get", "project.task.search_read", "project.task.read",
  "project.milestone.fields_get", "project.milestone.search_read", "project.milestone.read"]);
let odoo = null; let calls = []; let unknown = [];
function freshOdoo() {
  const PROJECT_NAMES = { [P1]: "NRS Alpha Holdings", [P2]: "NRS Beta Trading" };
  const proj = (id, cid, ownerId) => ({ id, name: PROJECT_NAMES[id], display_name: PROJECT_NAMES[id], company_id: [cid, COMPANY_NAME[cid]],
    user_id: ownerId ? [uidOf(ownerId), byId.get(ownerId).name] : false, partner_id: [9000 + id, `NRS Client ${id}`], active: true });
  const ms = (id, pid, deadline) => ({ id, name: `Monthly Closing - ${deadline.slice(0, 7)}`, deadline, project_id: [pid, PROJECT_NAMES[pid]], is_reached: false, reached_date: false });
  odoo = {
    "res.users": ROSTER.map((a) => ({ id: uidOf(a.id), name: a.name, login: a.email, email: a.email, active: true, share: false,
      company_id: [a.companyId || 1, COMPANY_NAME[a.companyId || 1]], company_ids: [a.companyId || 1] })),
    "project.project": [proj(P1, 1, 1), proj(P2, 1, 14)],
    "project.task": [{ id: T1, name: "NRS VAT return", project_id: [P1, PROJECT_NAMES[P1]], user_ids: [13, 2, 3, 14].map(uidOf),
      company_id: [1, COMPANY_NAME[1]], active: true, date_deadline: OVERDUE, stage_id: false }],
    "project.milestone": [ms(8011, P1, OVERDUE), ms(8021, P2, OVERDUE)],
  };
  calls = []; unknown = [];
}
const m2oId = (v) => (Array.isArray(v) ? v[0] : v);
function condOk(model, row, cond) {
  if (!Array.isArray(cond) || cond.length !== 3) return { known: false };
  const [field, op, want] = cond;
  if (!FIELDS[model].includes(field)) return { known: false };
  const v = row[field];
  if (op === "=") {
    if (typeof want === "boolean") return { known: true, ok: v === want };
    if (field.endsWith("_id")) return { known: true, ok: v !== false && v != null && Number(m2oId(v)) === Number(want) };
    return { known: true, ok: String(v) === String(want) };
  }
  if (op === "=ilike") {
    const raw = String(want);
    if (/(^|[^\\])[%_]/.test(raw)) return { known: false };
    const plain = raw.replace(/\\([\\%_])/g, "$1").toLowerCase();
    return { known: true, ok: String(v ?? "").toLowerCase() === plain };
  }
  if (op === "ilike") return { known: true, ok: String(v ?? "").toLowerCase().includes(String(want).replace(/%/g, "").toLowerCase()) };
  if (op === "in") {
    const w = (Array.isArray(want) ? want : [want]).map(Number);
    if (Array.isArray(v) && field.endsWith("_ids")) return { known: true, ok: v.some((x) => w.includes(Number(x))) };
    return { known: true, ok: v !== false && w.includes(Number(m2oId(v))) };
  }
  return { known: false };
}
function pick(model, row, fields) {
  const f = Array.isArray(fields) && fields.length ? fields : FIELDS[model];
  const out = { id: row.id };
  for (const k of f) if (k !== "id") out[k] = row[k] ?? false;
  return out;
}
function execute(model, method, args = [], kwargs = {}) {
  const key = `${model}.${method}`;
  calls.push({ key, args, kwargs });
  const fail = (why) => { unknown.push(`${key} ${why} ${JSON.stringify(args).slice(0, 160)}`); return []; };
  if (!KNOWN.has(key)) return fail("(not a known call)");
  const rs = odoo[model];
  if (method === "fields_get") return Object.fromEntries(FIELDS[model].map((k) => [k, { type: "char", string: k }]));
  if (method === "search_read") {
    const domain = args[0];
    if (!Array.isArray(domain)) return fail("(domain is not a list)");
    let out = [];
    for (const r of rs) {
      let all = true;
      for (const c of domain) { const res = condOk(model, r, c); if (!res.known) return fail(`(unsupported condition ${JSON.stringify(c)})`); if (!res.ok) { all = false; break; } }
      if (all) out.push(r);
    }
    if (Number.isFinite(Number(kwargs?.limit)) && Number(kwargs.limit) > 0) out = out.slice(0, Number(kwargs.limit));
    return out.map((r) => pick(model, r, kwargs?.fields));
  }
  if (method === "read") {
    const ids = (Array.isArray(args[0]) ? args[0] : [args[0]]).map(Number);
    return rs.filter((r) => ids.includes(Number(r.id))).map((r) => pick(model, r, kwargs?.fields || args[1]));
  }
  return fail("(no handler)");
}
const mock = http.createServer((req, res) => {
  let raw = ""; req.on("data", (c) => (raw += c));
  req.on("end", () => {
    let result = null, id = 1, error = null;
    try {
      const p = JSON.parse(raw || "{}"); id = p.id ?? 1; const params = p.params || {};
      if (!/\/jsonrpc$/.test(req.url)) { unknown.push(`HTTP ${req.method} ${req.url}`); error = { message: "nrs mock: unknown endpoint" }; }
      else if (params.service === "common" && params.method === "authenticate") { calls.push({ key: "common.authenticate" }); result = 2; }
      else if (params.service === "object" && params.method === "execute_kw") {
        const [db, , , model, method, args = [], kwargs = {}] = params.args || [];
        if (db !== "kozmandb") unknown.push(`execute_kw against database ${JSON.stringify(db)}`);
        result = execute(model, method, args, kwargs);
      } else { unknown.push(`jsonrpc ${params.service}.${params.method}`); error = { message: "nrs mock: unknown service call" }; }
    } catch (e) { unknown.push(`unparseable request: ${e.message}`); error = { message: "nrs mock: bad request" }; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(error ? { jsonrpc: "2.0", id, error: { code: 200, message: error.message, data: { message: error.message } } } : { jsonrpc: "2.0", id, result }));
  });
});
mock.on("clientError", (e, s) => { try { s.destroy(); } catch {} });

// ── stores, boots ───────────────────────────────────────────────────────────────────────────────────
const scratches = [];
const live = new Set();
async function portFree(port) {
  return new Promise((resolve) => { const s = net.createServer(); s.once("error", () => resolve(false)); s.listen(port, "127.0.0.1", () => s.close(() => resolve(true))); });
}
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
const hourAgo = () => new Date(Date.now() - 3600000).toISOString();
const note = (id, type, audience, extra, message) => ({ id, type, message, taskId: null, projectId: null, audience, targetUser: null,
  targetAccountId: null, dedupeKey: null, createdAt: hourAgo(), read: false, ...extra });
function seedStore(scen, planted, extraFiles = {}) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), `nrs-data-${scen}-`));
  scratches.push(scratch);
  const data = path.join(scratch, "data"), sessions = path.join(scratch, "sessions");
  fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(sessions, { recursive: true });
  const now = new Date().toISOString();
  fs.writeFileSync(path.join(data, "accounts.json"), JSON.stringify(ROSTER.map((a) => ({
    id: a.id, name: a.name, email: a.email, role: a.title, position: a.title, roleKey: a.roleKey, roleTemplateKey: a.tpl,
    companyId: a.companyId, allowedPages: null, clientId: null, capabilities: [], capabilityOverrides: { allow: [], deny: [] },
    status: "active", passwordHash: PASSWORD_HASH, createdAt: now, invitedBy: "nrs", rosterListed: a.rosterListed,
  })), null, 1));
  fs.copyFileSync(ROLES_FIXTURE, path.join(data, "roles.json"));
  fs.writeFileSync(path.join(data, "role-migrations.json"), JSON.stringify(LEDGER, null, 1));
  fs.writeFileSync(path.join(data, "account-sequence.json"), JSON.stringify({ highWater: Math.max(...ROSTER.map((a) => a.id)) }));
  fs.writeFileSync(path.join(data, "notifications.json"), JSON.stringify(planted, null, 1));
  for (const [f, v] of Object.entries(extraFiles)) fs.writeFileSync(path.join(data, f), JSON.stringify(v, null, 1));
  return { scratch, data, sessions, notes: path.join(data, "notifications.json") };
}
function serverEnv(store) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/^(ODOO|SMTP|MAIL|EMAIL|AZURE|ADMIN|SESSION|ROLE_SPLIT|UID17|AUTO_MONTHLY|DOTENV|API_PORT|PORT|DATA_DIR|NODE_ENV|APP_BASE_URL|INTERNAL_EMAIL|TMP|TEMP|TMPDIR)$/i.test(k)) continue;
    if (/^(ODOO_|SMTP_|MAIL_|AZURE_|ADMIN_|SESSION_|ROLE_SPLIT|UID17|AUTO_MONTHLY|DOTENV_|CRM_)/i.test(k)) continue;
    env[k] = v;
  }
  return { ...env, DATA_DIR: store.data, SESSION_DIR: store.sessions, API_PORT: String(PORT), NODE_ENV: "development",
    TMPDIR: store.scratch, TMP: store.scratch, TEMP: store.scratch, DOTENV_CONFIG_PATH: path.join(store.scratch, "absent.env"),
    ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/nrs`), ODOO_DB: "kozmandb", ODOO_USERNAME: SECRETS.user, ODOO_PASSWORD: SECRETS.pw, ODOO_API_KEY: SECRETS.key,
    SESSION_SECRET: SECRETS.session, APP_BASE_URL: "https://nrs.example.test", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
    AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
    AZURE_CLIENT_SECRET: SECRETS.azure, AZURE_REDIRECT_URI: `${ORIGIN}/auth/callback`,
    UID1723_KOZMAN_COMPANY_ID: "1", UID1723_BENCHMARK_COMPANY_ID: "2", ...rosterEnv(store.data), ROLE_SPLIT_APPLY: "", AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false",
    CRM_ROLLOUT: "admin" };
}
let xff = 0;
async function api(cookie, method, url, body, headers = {}) {
  const r = await fetch(`${API}${url}`, { method, headers: { "Content-Type": "application/json", Cookie: cookie || "", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body) });
  let json = null; try { json = await r.json(); } catch {}
  return { status: r.status, json, cookie: (r.headers.get("set-cookie") || "").split(";")[0] };
}
async function signIn(accountId) {
  xff += 1;
  const a = byId.get(accountId);
  const r = await api("", "POST", "/signin", { email: a.email, password: PW }, { "X-Forwarded-For": `10.${(xff >> 16) & 255}.${(xff >> 8) & 255}.${xff & 255}` });
  return { status: r.status, cookie: r.status === 200 ? r.cookie : "" };
}
async function boot(store, label) {
  for (let i = 0; i < 20 && !(await portFree(PORT)); i += 1) await sleep(250);
  if (!(await portFree(PORT))) throw new Error(`${label}: port ${PORT} is held by another process; the server answering it would not be ours`);
  const srv = spawn(process.execPath, ["server/index.js"], { cwd: TREE, env: serverEnv(store), stdio: ["ignore", "pipe", "pipe"] });
  let logs = ""; srv.stdout.on("data", (d) => (logs += d)); srv.stderr.on("data", (d) => (logs += d));
  const stop = async () => {
    live.delete(stop);
    if (srv.exitCode === null && srv.signalCode === null) {
      srv.kill();
      await new Promise((r) => { const t = setTimeout(r, 5000); srv.once("exit", () => { clearTimeout(t); r(); }); });
    }
    for (let i = 0; i < 20 && !(await portFree(PORT)); i += 1) await sleep(250);
  };
  live.add(stop);
  let up = false;
  for (let i = 0; i < 200 && srv.exitCode === null; i += 1) {
    try { const r = await fetch(`${API}/me`); if (r.status === 401 || r.ok) { up = true; break; } } catch {}
    await sleep(250);
  }
  if (!up || /EADDRINUSE/.test(logs)) { await stop(); throw new Error(`${label}: the server did not come up on :${PORT}${LF}${lines(logs).slice(-25).join(LF)}`); }
  // PROVE IT IS OURS: this run's Administrator signs in and /me names it.
  const s = await signIn(1);
  const me = s.cookie ? await api(s.cookie, "GET", "/me") : { status: s.status, json: null };
  const ours = me.status === 200 && me.json?.account?.name === "NRS Administrator" && me.json?.account?.email === byId.get(1).email;
  if (!ours) { await stop(); throw new Error(`${label}: the server on :${PORT} is not ours (sign-in ${s.status}, /me ${me.status} ${me.json?.account?.email || ""})`); }
  return { logs: () => logs, stop, adminCookie: s.cookie, ours: `ours: ${me.json.account.name} <this run>` };
}
// A tray read that is not a tray (401, error body) must never read as an empty tray.
async function tray(cookie, who) {
  const r = await api(cookie, "GET", "/notifications");
  if (r.status !== 200 || !Array.isArray(r.json?.notifications) || typeof r.json?.unread !== "number") {
    throw new Error(`GET /notifications as ${who} answered ${r.status} ${JSON.stringify(r.json).slice(0, 160)}`);
  }
  return r.json;
}
const diskIds = (store) => (readJson(store.notes) || []).map((n) => Number(n.id)).sort((a, b) => a - b);

// ── SCENARIO A (1888): one approval request, six recipients ────────────────────────────────────────
// A collection = for every looked-at account: its session cookie, the ids in its tray, each row's `read`, `unread`, and
// whether any row carried a readBy key.
async function collect(cookies = new Map()) {
  const out = new Map();
  for (const id of LOOKED) {
    if (!cookies.has(id)) {
      const s = await signIn(id);
      if (s.status !== 200) throw new Error(`sign-in as #${id} answered ${s.status}`);
      cookies.set(id, s.cookie);
    }
    const t = await tray(cookies.get(id), `#${id}`);
    out.set(id, { cookie: cookies.get(id), unread: t.unread, read: new Map(t.notifications.map((n) => [Number(n.id), n.read === true])),
      readByKeys: t.notifications.filter((n) => Object.prototype.hasOwnProperty.call(n, "readBy")).length });
  }
  return out;
}
const recipientsOf = (col, nid) => LOOKED.filter((id) => col.get(id)?.read.has(nid));
const stateOf = (col, nid, who = SIX) => who.map((id) => `${id}:${!col.get(id)?.read.has(nid) ? "absent" : col.get(id).read.get(nid) ? "read" : "unread"}`).join(" ");
// Every looked-at account's whole tray state, for a like-for-like comparison.
const acctState = (col, id) => `${id}[${[...col.get(id).read].sort((x, y) => x[0] - y[0]).map(([n, r]) => `${n}${r ? "r" : "u"}`).join(",")} u${col.get(id).unread}]`;
const snapshot = (col) => LOOKED.map((id) => acctState(col, id)).join(" ");
// The state the fix must end in: who has read what after #13 marks N1 and #2 marks all. L2 is honoured for #14 (legacy,
// single recipient); L4 keeps its one valid stored entry (#13).
const EXPECTED_READ = { [N1]: [13, 2], [N2]: [2], [L1]: [2], [L2]: [14], [L3]: [], [L4]: [13, 2] };
function expectedSnapshot(col) {
  return LOOKED.map((id) => {
    const ids = [...col.get(id).read.keys()].sort((x, y) => x - y);
    const unread = ids.filter((n) => !(EXPECTED_READ[n] || []).includes(id)).length;
    return `${id}[${ids.map((n) => `${n}${(EXPECTED_READ[n] || []).includes(id) ? "r" : "u"}`).join(",")} u${unread}]`;
  }).join(" ");
}
async function scenarioA() {
  const S = "A";
  freshOdoo();
  const store = seedStore(S, [
    note(N1, "approval_requested", "managers", { taskId: T1 }, "Approval needed: \"NRS VAT return\" submitted by Heba Hamza"),
    note(N2, "approval_requested", "managers", { taskId: T1 }, "Approval needed: \"NRS VAT return\" (second) submitted by Heba Hamza"),
    note(L1, "approval_requested", "managers", { taskId: T1, read: true }, "Approval needed (legacy, read by somebody)"),
    note(L2, "mention", "managers", { targetUser: "Ahmed Fawzi", targetAccountId: 14, read: true }, "Legacy mention for Ahmed Fawzi, read"),
    note(L3, "mention", "managers", { targetUser: "Ahmed Fawzi", targetAccountId: 14 }, "Legacy mention for Ahmed Fawzi, unread"),
    note(L4, "approval_requested", "managers", { taskId: T1, readBy: { 13: hourAgo(), abc: hourAgo(), 14: "not-a-date" } }, "Approval needed (stored readBy)"),
  ]);
  let b = await boot(store, "A");
  check(S, "F.ours", "FIXTURE", "the server answering :6094 is ours (this run's Administrator signs in; /me names it)", "ours: NRS Administrator <this run>", b.ours);
  const cookies = new Map([[1, b.adminCookie]]);
  const c0 = await collect(cookies);
  check(S, "F.recipients", "FIXTURE", "N1 reaches exactly the six approval recipients among the looked-at accounts (#3 sees P1 and is not one)",
    fmt(SIX), fmt(recipientsOf(c0, N1)));
  check(S, "A.L1.legacyMulti", "NEW", "a legacy read:true on a multi-recipient row reads UNREAD for every recipient (who read it is unknown)",
    SIX.map((id) => `${id}:unread`).join(" "), stateOf(c0, L1));
  check(S, "A.L2.legacyTarget", "NOREG", "a legacy read:true on a row addressed to one account (#14) is honoured for it; the unread twin stays unread",
    "L2 14:read | L3 14:unread", `L2 ${stateOf(c0, L2, [14])} | L3 ${stateOf(c0, L3, [14])}`);
  check(S, "A.L4.normalised", "NEW", "a stored readBy is carried entry by entry: the valid entry (#13) counts; the malformed ones (abc, #14 with a bad time) read unread",
    SIX.map((id) => `${id}:${id === 13 ? "read" : "unread"}`).join(" "), stateOf(c0, L4));

  // #13 opens N1 alone.
  const m13 = await api(cookies.get(13), "POST", "/notifications/read", { ids: [N1] });
  const c1 = await collect(cookies);
  check(S, "A.one", "NEW", "#13 marks N1 read: read for #13 ONLY; the other five still see it unread (and #13's N2 is untouched)",
    `${SIX.map((id) => `${id}:${id === 13 ? "read" : "unread"}`).join(" ")} | N2@13 unread`,
    `${stateOf(c1, N1)} | N2@13 ${c1.get(13).read.get(N2) ? "read" : "unread"}`, `POST ${m13.status} marked ${m13.json?.marked}`);
  check(S, "A.one.unread", "NEW", "unread counts: the other five do not move; #13's drops by exactly one",
    SIX.map((id) => `${id}:${id === 13 ? -1 : 0}`).join(" "), SIX.map((id) => `${id}:${c1.get(id).unread - c0.get(id).unread}`).join(" "));

  // #2 opens the bell: the client posts {} (mark everything addressed to me).
  const m2 = await api(cookies.get(2), "POST", "/notifications/read", {});
  const c2 = await collect(cookies);
  const others = SIX.filter((id) => id !== 2);
  const sameOthers = others.every((id) => acctState(c1, id) === acctState(c2, id));
  check(S, "A.all", "NEW", "#2 posts {} (the bell's own body): every row in #2's tray is read for #2; the other five keep exactly their state (N2 still unread for them)",
    `#2 u0 all-read | others unchanged | N2 ${others.map((id) => `${id}:unread`).join(" ")}`,
    `#2 u${c2.get(2).unread} ${[...c2.get(2).read.values()].every(Boolean) ? "all-read" : "some-unread"} | others ${sameOthers ? "unchanged" : "CHANGED"} | N2 ${stateOf(c2, N2, others)}`,
    `POST ${m2.status} marked ${m2.json?.marked}`);
  const keyRows = [c0, c1, c2].reduce((sum, col) => sum + LOOKED.reduce((s, id) => s + col.get(id).readByKeys, 0), 0);
  check(S, "A.nokey", "NEW", "no tray row sent to any recipient carries readBy (who read what, and when, is not disclosed)", 0, keyRows);
  const disk = readJson(store.notes) || [];
  const row = (id) => disk.find((n) => Number(n.id) === id) || {};
  check(S, "A.disk", "NEW", "on disk: N1.readBy = {2,13}, N2.readBy = {2}; the legacy flags are untouched (N1 false, L1 true)",
    "N1 2,13 | N2 2 | N1.read false | L1.read true",
    `N1 ${fmt(Object.keys(row(N1).readBy || {}))} | N2 ${fmt(Object.keys(row(N2).readBy || {}))} | N1.read ${row(N1).read} | L1.read ${row(L1).read}`);

  // Restart on the same store.
  await b.stop();
  b = await boot(store, "A restart");
  const c3 = await collect(new Map([[1, b.adminCookie]]));
  check(S, "A.restart", "NEW", "after a restart on the same store, every looked-at account's per-row read state and unread count are the expected ones",
    expectedSnapshot(c3), snapshot(c3), `before the restart: ${snapshot(c2) === snapshot(c3) ? "identical" : snapshot(c2)}`);
  await b.stop();
  const counts = {}; for (const c of calls) counts[c.key] = (counts[c.key] || 0) + 1;
  console.log(`  [${S}] Odoo calls: ${Object.entries(counts).map(([k, n]) => `${k}=${n}`).join(" ")}`);
  check(S, "F.odoo", "FIXTURE", "the mock received no call it does not know", "0 unknown", `${unknown.length} unknown`, unknown.slice(0, 3).join(" || "));
}

// ── SCENARIO B (1878): the save fails ──────────────────────────────────────────────────────────────
async function scenarioB() {
  const S = "B";
  freshOdoo();
  const store = seedStore(S, [
    note(N1, "approval_requested", "managers", { taskId: T1 }, "Approval needed: \"NRS VAT return\" submitted by Heba Hamza"),
    note(N2, "approval_requested", "managers", { taskId: T1 }, "Approval needed: \"NRS VAT return\" (second) submitted by Heba Hamza"),
  ], {
    // overdue_alert enabled with nothing seen: T1 is overdue, so every run that has not yet recorded T1 pushes one row.
    "automations.json": [{ id: "overdue_alert", type: "overdue_alert", enabled: true, config: {}, seen: [], lastRun: null, lastCount: 0 }],
  });
  const b = await boot(store, "B");
  check(S, "F.ours", "FIXTURE", "the server answering :6094 is ours (this run's Administrator signs in; /me names it)", "ours: NRS Administrator <this run>", b.ours);
  const admin = b.adminCookie;
  const T0 = (await tray(admin, "#1 at boot")).notifications.map((n) => Number(n.id)).sort((x, y) => x - y);
  const D0 = diskIds(store);
  check(S, "F.boot", "FIXTURE", "at boot the Administrator's tray and the disk both hold the two planted rows", "1,2 | 1,2", `${fmt(T0)} | ${fmt(D0)}`);

  // Make every write of the store fail. The loader has read the file already; a directory at its path refuses the write.
  fs.rmSync(store.notes, { force: true });
  fs.mkdirSync(store.notes);
  const logMark = b.logs().length;
  const scan1 = await api(admin, "POST", "/closings/scan", {});
  check(S, "F.savefail", "FIXTURE", "the scan's notification save really failed (the store boundary logged it)", true,
    /Failed to save notifications\.json/.test(b.logs().slice(logMark)), lines(b.logs().slice(logMark)).filter((l) => /notifications\.json/.test(l)).slice(0, 2).join(" || "));
  check(S, "B.scan", "NEW", "POST /closings/scan with the notification save failing answers 200 (the scan itself succeeded)", 200, scan1.status, scan1.json?.error || "");
  const auto1 = await api(admin, "POST", "/automations/run", {});
  const t1 = await tray(admin, "#1 after the failed saves");
  check(S, "B.tray", "NEW", "after a failed scan AND a failed automation run, the Administrator's tray equals the tray at boot (nothing that is on no disk is shown)",
    fmt(T0), fmt(t1.notifications.map((n) => n.id)), `automations/run ${auto1.status}`);
  // 1888: a mark-read whose save fails changes nothing and says so.
  const markFail = await api(admin, "POST", "/notifications/read", { ids: [N1] });
  const t1b = await tray(admin, "#1 after the failed mark-read");
  const n1Read = t1b.notifications.find((n) => Number(n.id) === N1)?.read;
  check(S, "B.markfail", "NEW", "a mark-read whose save fails answers 500 SAVE_FAILED, and N1 is still unread for #1",
    "500 SAVE_FAILED | N1 unread", `${markFail.status} ${markFail.json?.code || "-"} | N1 ${n1Read === true ? "read" : n1Read === false ? "unread" : "absent"}`);

  // The directory goes; one successful save writes the WHOLE in-memory tray, so the disk shows what memory holds.
  fs.rmSync(store.notes, { recursive: true, force: true });
  const mark2 = await api(admin, "POST", "/notifications/read", { ids: [N2] });
  check(S, "B.disk", "NEW", "after the directory is removed, the next successful save writes exactly the boot ids (no closing or automation row survived in memory)",
    fmt(D0), fmt(diskIds(store)), `mark N2 ${mark2.status}`);
  const disk1 = readJson(store.notes) || [];
  const rb = (id) => { const n = disk1.find((x) => Number(x.id) === id); return `readBy ${fmt(Object.keys(n?.readBy || {}))} read ${n?.read}`; };
  check(S, "B.disk.readBy", "NEW", "on disk after that save: the failed mark left N1 unread by #1 (legacy flag untouched), the successful one marked N2 for #1",
    "N1 readBy none read false | N2 readBy 1 read false", `N1 ${rb(N1)} | N2 ${rb(N2)}`);

  const scan2 = await api(admin, "POST", "/closings/scan", {});
  const disk2 = readJson(store.notes) || [];
  const closing = disk2.filter((n) => n.type === "closing_overdue" || n.type === "closing_due").map((n) => Number(n.id)).sort((x, y) => x - y);
  const top = Math.max(...D0);
  check(S, "B.seq", "NEW", "a second scan (save working) answers 200 and writes its two closing rows at max(boot ids)+1, +2 (the sequence was restored)",
    `200 ${top + 1},${top + 2}`, `${scan2.status} ${fmt(closing)}`);
  check(S, "B.seq.shape", "NEW", "each pushed closing row is born with an empty readBy map and the legacy read false",
    "{} false, {} false", disk2.filter((n) => n.type === "closing_overdue" || n.type === "closing_due").map((n) => `${JSON.stringify(n.readBy)} ${n.read}`).join(", "));
  const auto2 = await api(admin, "POST", "/automations/run", {});
  const autoRows = (readJson(store.notes) || []).filter((n) => n.type === "automation");
  check(S, "B.auto", "NEW", "a second automation run (save working) leaves exactly ONE automation row on disk (the failed run did not mark T1 seen, and kept no row)",
    1, autoRows.length, `automations/run ${auto2.status}; rows ${autoRows.map((n) => n.id).join(",")}`);
  await b.stop();
  const counts = {}; for (const c of calls) counts[c.key] = (counts[c.key] || 0) + 1;
  console.log(`  [${S}] Odoo calls: ${Object.entries(counts).map(([k, n]) => `${k}=${n}`).join(" ")}`);
  check(S, "F.odoo", "FIXTURE", "the mock received no call it does not know", "0 unknown", `${unknown.length} unknown`, unknown.slice(0, 3).join(" || "));
}

// ── main ────────────────────────────────────────────────────────────────────────────────────────────
const SCENARIOS = [["A", scenarioA], ["B", scenarioB]];
let crashed = null;
const commit = (t) => { try { return execFileSync("git", ["-C", t, "rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim(); } catch { return "(not a git tree)"; } };
const dirty = (t) => { try { return execFileSync("git", ["-C", t, "status", "--porcelain", "--", "server", "shared"], { encoding: "utf8" }).trim() || "clean"; } catch { return "?"; } };
console.log(`tree ${TREE} @ ${commit(TREE)} (server/shared ${dirty(TREE)}); expect ${EXPECT}; run ${RUN}; today(UTC) ${dayIso(0)}`);
try {
  if (!(await portFree(MOCK_PORT))) throw new Error(`port ${MOCK_PORT} (Odoo mock) is held by another process`);
  if (!(await portFree(PORT))) throw new Error(`port ${PORT} (API) is held by another process`);
  await new Promise((r, j) => { mock.once("error", j); mock.listen(MOCK_PORT, "127.0.0.1", r); });
  for (const [scen, drive] of SCENARIOS) {
    try { await drive(); }
    catch (e) { check(scen, "CRASH", "FIXTURE", "the scenario ran to the end", "ran", "crashed", e.message.split(LF)[0]); console.error(`[${scen}] ${e.stack || e}`); }
    finally { for (const stop of [...live]) await stop(); }
  }
} catch (e) { crashed = e; }
try { mock.close(); } catch {}
for (const dir of scratches) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { console.error(`cleanup ${dir}: ${e.message}`); } }

const pad = (s, n) => (String(s) + " ".repeat(n)).slice(0, n);
const predicted = PREDICTED_FAIL[EXPECT] || PREDICTED_FAIL.change;
let misses = 0;
for (const r of rows) {
  const miss = !predicted.has(r.key) !== r.ok; if (miss) misses += 1;
  console.log(`  ${r.ok ? "PASS" : "FAIL"}${miss ? " MISS" : "     "} ${pad(r.key, 22)} ${pad(r.kind, 7)} ${r.name}${LF}      want=${r.want}${LF}      got =${r.got}${r.note ? `${LF}      note: ${r.note}` : ""}`);
}
console.log(`${LF}${rows.filter((r) => r.ok).length}/${rows.length} rows passed; expected-set ${EXPECT}; prediction misses: ${misses}`);
console.log(`red: [${rows.filter((r) => !r.ok).map((r) => r.key).join(" ")}]`);
if (process.env.NRS_OUT) fs.writeFileSync(process.env.NRS_OUT, JSON.stringify({ run: RUN, tree: TREE, rows }, null, 1));
if (crashed) { console.error("COULD NOT LOOK:", crashed.stack || crashed); process.exit(2); }
process.exit(rows.length && rows.every((r) => r.ok) ? 0 : 1);
