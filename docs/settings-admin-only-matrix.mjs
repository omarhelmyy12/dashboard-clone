// SETTINGS IS ADMINISTRATOR-ONLY (operator, 2026-09-19) — the real server, synthetic accounts, and the
// LIVE roles store as it stood on production on 2026-09-19 (docs/fixtures/settings-admin-only-live-roles-
// 2026-09-19.json, the 13 role rows, no people in it).
//
// ISOLATED HARNESS. A loopback Odoo mock plus the real server/index.js of the tree under test. The Odoo
// URL's hostname is asserted to be 127.0.0.1 before the server starts; no live host is ever contacted.
//
// One synthetic account per position shape that exists live: admin, ceo (company_ceo), coo
// (partnerships_operations), hr_head with no template (how the invited live account resolves once it
// activates), manager (staff_oversight), operations as operations_manager AND as business_operations (the
// shared row), senior, employee.
//
// ROW CLASSES, stated before the base run so they can be graded by it:
//   SETTINGS  every Settings route, for every account: only the Administrator reaches the handler. The
//             rows for accounts that already held the route's capability FAIL at base — those are exactly
//             "what was not already restricted". The rows that pass at base were already restricted.
//   PAGE      canAccessPage(settings) from the tree's own src/lib/permissions.js, fed /me.
//   SHARED    routes other screens use, gated on the same capabilities: must read the same at base and here.
//   CAPS      each account's resolved capability count: this change touches no capability, so it must match.
//             Role split (round 3) added ONE capability, receiveApprovalNotices, to the accounts that received
//             approval notices (admin, ceo, coo, manager, ops_mgr): their counts are one higher, and a second
//             row per account names that capability, so a count that is right for the wrong reason fails.
//             Since round 7 the count is computed with the tree's resolver over the fixture, and a second row per
//             account checks the drop from the 2a72930 count (the role split) is exactly the retired names that account held.
//   L1        an account edit that changes only the template must not remove the last Administrator.
//             FAILS at base (the guard was missing on that branch). Runs LAST: at base it demotes #1.
//
// Run: node docs/settings-admin-only-matrix.mjs
//      SAO_APP=<a checkout of the base commit> node docs/settings-admin-only-matrix.mjs   (base-first)
// Env: SAO_TMP (scratch parent, default os.tmpdir()), SAO_API_PORT (5160), SAO_MOCK_PORT (5161),
//      SAO_OUT (write the rows as JSON there).
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(process.env.SAO_APP || path.join(HERE, ".."));
const ROLES_FIXTURE = path.join(HERE, "fixtures", "settings-admin-only-live-roles-2026-09-19.json");
const SCRATCH = fs.mkdtempSync(path.join(process.env.SAO_TMP || os.tmpdir(), "kozman-sao-"));
const DATA_DIR = path.join(SCRATCH, "data");
const SESSION_DIR = path.join(SCRATCH, "sessions");
const API_PORT = Number(process.env.SAO_API_PORT || 5160);
const MOCK_PORT = Number(process.env.SAO_MOCK_PORT || 5161);
const BASE = `http://127.0.0.1:${API_PORT}`;
const PW = "SaoHarness-2026!";
const SETTINGS_MESSAGE = "Only the Administrator can use Settings.";

// ── Odoo mock (loopback) ─────────────────────────────────────────────────────────────────────────
const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    let out = true;
    try {
      const { params } = JSON.parse(body || "{}");
      if (params?.service === "common") out = 2;
      else if (params?.service === "object" && params.method === "execute_kw") {
        const model = params.args?.[3];
        const method = params.args?.[4];
        // res.partner must report a `name` field and return rows, or the audit route cannot read the
        // client roster and withholds EVERY entry from everyone — which made the own-events control read
        // zero for a reason that had nothing to do with the filter under test. Measured, not assumed:
        // the server logs "res.partner metadata does not report a `name` field".
        if (model === "res.partner" && method === "fields_get") out = { id: { type: "integer" }, name: { type: "char" } };
        else if (model === "res.partner" && method === "search_read") out = [{ id: 501, name: "SAO Probe Client" }];
        else out = method === "fields_get" ? {} : method === "search_count" ? 0 : method === "create" ? 7 : [];
      }
    } catch { out = true; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: out }));
  });
});
await new Promise((resolve, reject) => { mock.once("error", reject); mock.listen(MOCK_PORT, "127.0.0.1", resolve); })
  .catch((e) => { console.error("MOCK LISTEN FAILED:", e.code || e.message); process.exit(2); });

// ── fixtures ─────────────────────────────────────────────────────────────────────────────────────
const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const now = new Date().toISOString();
const PEOPLE = [
  // 40 = the 38 before, plus crmPipeline and crmFull (new CRM, round 1a). Only the Administrator's count
  // moves: while CRM_ROLLOUT is admin-only (the default here) the CRM capabilities are withheld from every
  // other account's resolvedCapabilities, so every other count below is unchanged.
  // 43 since new CRM rounds 2-3: + crmStartWork, crmSign and crmHandover (also CRM keys, so the others stay).
  // 44 since new CRM round 4b: + crmAssignPm (a CRM key, withheld from the Managing Partner, so the others stay).
  // Round 7 (rebased onto the role split): `before` is the count measured at 2a72930 (the role split, the last tree
  // with the old CRM screen). The count each CAPS row now wants is COMPUTED below with the tree's own resolver over
  // this fixture, never typed here. `approvals` is the role split's receiveApprovalNotices row.
  { key: "admin", id: 1, roleKey: "admin", role: "Administrator", before: 45, approvals: true },
  { key: "ceo", id: 2, roleKey: "ceo", roleTemplateKey: "company_ceo", role: "Managing Partner", companyId: 1, before: 38, approvals: true },
  { key: "coo", id: 3, roleKey: "coo", roleTemplateKey: "partnerships_operations", role: "Head of Partnerships & Operations", companyId: 1, before: 24, approvals: true },
  { key: "hr_head", id: 4, roleKey: "hr_head", role: "Head of HR", before: 22, approvals: false },
  { key: "manager", id: 5, roleKey: "manager", roleTemplateKey: "staff_oversight", role: "Tax Manager", companyId: 1, before: 21, approvals: true },
  { key: "ops_mgr", id: 6, roleKey: "operations", roleTemplateKey: "operations_manager", role: "Operations Manager", companyId: 1, before: 20, approvals: true },
  { key: "bus_ops", id: 7, roleKey: "operations", roleTemplateKey: "business_operations", role: "Business Operations Executive", companyId: 1, before: 9, approvals: false },
  { key: "senior", id: 8, roleKey: "senior", roleTemplateKey: "staff_senior", role: "Sr. Tax Associate", companyId: 1, before: 11, approvals: false },
  { key: "employee", id: 9, roleKey: "employee", roleTemplateKey: "staff_basic", role: "Tax Associate", companyId: 1, before: 5, approvals: false },
];
// Round 7 retired these seven names with the old CRM screen (written down, not read from the model).
const RETIRED = ["viewCrm", "viewActivity", "viewLostClients", "addLead", "assignProjectManager", "assignClientHandler", "startAssignedProject"];
// Which of them each role template granted at 330b850 (shared/company-role-model.mjs there: the administrator and
// company_ceo templates held every key; CRM held all seven; OVERSIGHT the two assignment names; CRM_READ viewCrm).
// The role split (2a72930) left these template lists as they were; only receiveApprovalNotices joined OVERSIGHT.
const RETIRED_BY_TEMPLATE_330B850 = {
  administrator: RETIRED, company_ceo: RETIRED, crm_executive: RETIRED, partnerships_operations: RETIRED,
  staff_oversight: ["assignProjectManager", "startAssignedProject"], operations_manager: ["assignProjectManager", "startAssignedProject"],
  brand_partnerships: ["viewCrm"], business_operations: [], staff_senior: [], staff_basic: [], client: [],
};
const email = (p) => `${p.key.replace("_", ".")}@sao.example.test`;
const accounts = PEOPLE.map((p) => ({
  id: p.id, name: `SAO ${p.key}`, email: email(p), role: p.role, position: p.role, roleKey: p.roleKey,
  ...(p.roleTemplateKey ? { roleTemplateKey: p.roleTemplateKey } : {}),
  ...(p.companyId ? { companyId: p.companyId } : {}),
  allowedPages: null, clientId: null, capabilities: [], capabilityOverrides: { allow: [], deny: [] },
  status: "active", passwordHash: hash(PW), createdAt: now, invitedBy: "sao",
}));
fs.mkdirSync(DATA_DIR, { recursive: true }); fs.mkdirSync(SESSION_DIR, { recursive: true });
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify(accounts, null, 1));
fs.copyFileSync(ROLES_FIXTURE, path.join(DATA_DIR, "roles.json"));
// THE ACCOUNT-ID HIGH-WATER MARK, as a deployment that has already issued an account carries it. Without
// this file a populated store IS the loss case the server now refuses to create accounts in — the two
// RENAME rows that write an audited entry went red on "The invitation could not be saved." That refusal
// is deliberate (docs/settings-identity-and-recovery-matrix.mjs SEQUENCE drives it on purpose); here it
// would only mean the fixture is not shaped like production.
fs.writeFileSync(path.join(DATA_DIR, "account-sequence.json"), JSON.stringify({ highWater: accounts.reduce((m, a2) => Math.max(m, Number(a2.id) || 0), 0) }, null, 1));
// Entries by someone who is none of the principals, so "firm-wide feed" is observable for everyone.
fs.writeFileSync(path.join(DATA_DIR, "audit-log.json"), JSON.stringify([1, 2, 3].map((i) => ({
  id: i, ts: now, actor: "Seeded Actor", category: "system", message: `seeded entry ${i}` })), null, 1));

const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/sao`);
if (new URL(ODOO_URL).hostname !== "127.0.0.1") { console.error("ABORT: Odoo target is not loopback"); process.exit(2); }
const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
  TMPDIR: SCRATCH, TMP: SCRATCH, TEMP: SCRATCH,
  ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "kozmandb", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
  ADMIN_EMAIL: "", ADMIN_PASSWORD: "", APP_BASE_URL: "https://sao.example.test",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "harness-dummy", AZURE_REDIRECT_URI: `${BASE}/auth/callback` };
const srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
let logs = ""; srv.stdout.on("data", (d) => (logs += d)); srv.stderr.on("data", (d) => (logs += d));
let exiting = false;
const finish = (code) => { if (exiting) return; exiting = true; try { srv.kill(); } catch {} try { mock.close(); } catch {}
  try { fs.rmSync(SCRATCH, { recursive: true, force: true }); } catch {} process.exit(code); };
process.on("uncaughtException", (e) => { console.error("COULD NOT LOOK:", e?.stack || e); finish(2); });

const up = async () => { for (let i = 0; i < 120; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); if (r.status === 401 || r.ok) return true; } catch {} await new Promise((r) => setTimeout(r, 250)); } return false; };
if (!(await up())) { console.error("COULD NOT LOOK: server did not boot\n" + logs.split("\n").slice(-25).join("\n")); finish(2); }

// IS THIS OUR SERVER? A port already held by another lane answers /me with the same 401 this harness
// waits for, so "it booted" is not evidence: a run of this file once graded a different lane's server and
// reported a result against code it never executed. Two checks, both cheap, both loud:
//   1. the process we spawned must not have lost the bind (EADDRINUSE goes to its stderr, which is `logs`);
//   2. the server answering must hold THIS run's fixture — a foreign instance has no account with this
//      scratch DATA_DIR's synthetic credential, so sign-in fails there and succeeds here.
// Each is could-not-look (exit 2), never a row failure: a contaminated run must not look like a verdict.
// Concurrent lanes still need disjoint SAO_API_PORT / SAO_MOCK_PORT; this is how we KNOW they were.
{
  if (/EADDRINUSE/.test(logs)) {
    console.error(`COULD NOT LOOK: port ${API_PORT} was already in use — the server answering it is not ours.`);
    console.error(logs.split("\n").filter((l) => /EADDRINUSE|listen/i.test(l)).slice(-5).join("\n"));
    finish(2);
  }
  const probe = await fetch(`${BASE}/integrations/odoo/signin`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: email(PEOPLE[0]), password: PW }),
  });
  if (probe.status !== 200) {
    console.error(`COULD NOT LOOK: the server on :${API_PORT} does not hold this run's fixture (sign-in ${probe.status}).`);
    console.error(`Its data directory is not ${DATA_DIR}. Another lane is on this port, or the boot failed.`);
    console.error(logs.split("\n").slice(-15).join("\n"));
    finish(2);
  }
  console.log(`  IDENTITY  :${API_PORT} answers with this run's own fixture (pid ${srv.pid}, data ${path.basename(SCRATCH)})`);
}

async function call(cookie, method, url, body) {
  const headers = { Cookie: cookie || "" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const r = await fetch(`${BASE}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let json = null; try { json = await r.json(); } catch { json = null; }
  return { status: r.status, json };
}
async function signIn(p) {
  const r = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email(p), password: PW }) });
  const cookie = (r.headers.get("set-cookie") || "").split(";")[0];
  if (r.status !== 200 || !cookie) throw new Error(`sign-in failed for ${p.key}: ${r.status}`);
  return cookie;
}
process.on("unhandledRejection", (e) => { console.error("COULD NOT LOOK:", e?.stack || e); finish(2); });
try { // everything after boot: any throw is could-not-look (exit 2), never a FAIL (exit 1)
const cookies = {}; for (const p of PEOPLE) cookies[p.key] = await signIn(p);
const isAdmin = (p) => p.key === "admin";

const rows = [];
const check = (cls, name, want, got, note = "") => rows.push({ cls, name, want: String(want), got: String(got), ok: String(want) === String(got), note });
// Who holds viewOrganization, per the live role fixture and the shipped resolver, derived once and
// written down here: only the Administrator and the CEO. See the PAGE control row below.
const ORG_PAGE = ["admin", "ceo"];
// THREE-VALUED, so a server error cannot read as an answer. "no" means the request was REFUSED by a
// gate; "yes" means it reached the handler (a 404 or a 400 from the handler still counts as reached);
// "5xx" is neither, and fails every row whichever way it was pointed. The two-valued version counted a
// 500 as "reached" for the Administrator's rows and as "refused" for everyone else's, so a broken route
// could have passed the whole matrix.
const outcome = (r) => (r.status >= 500 ? `5xx(${r.status})` : (r.status === 401 || r.status === 403 ? "no" : "yes"));
const REACHED = "yes";
const REFUSED = "no";

// ── CAPS + PAGE ──────────────────────────────────────────────────────────────────────────────────
const permissions = await import(pathToFileURL(path.join(APP, "src", "lib", "permissions.js")).href);
// Round 7: each account's count is computed with the tree's own resolveCapabilities over this fixture's stored
// rows and the account row, less the CRM keys the rollout withholds from everyone but the Administrator
// (CRM_ROLLOUT is unset here). The retired names each account held at 2a72930 come from its template there
// (written down above) and its stored row; the drop from `before` must be exactly those.
const model = await import(pathToFileURL(path.join(APP, "shared", "company-role-model.mjs")).href);
const FIXTURE_ROWS = JSON.parse(fs.readFileSync(ROLES_FIXTURE, "utf8"));
// The rows as the boot leaves them for the count: the role split's one-shot migration 2026-09-receive-approval-notices
// adds receiveApprovalNotices to the stored coo row (server/index.js), when the tree knows the name.
const BOOT_ROWS = FIXTURE_ROWS.map((r) => (r?.key === "coo" && Array.isArray(r.actions) && !r.actions.includes("receiveApprovalNotices")
  && model.CAPABILITY_KEYS.includes("receiveApprovalNotices") ? { ...r, actions: [...r.actions, "receiveApprovalNotices"] } : r));
const accountOf = (p) => accounts.find((a) => a.id === p.id);
const computedCaps = (p) => {
  const all = model.resolveCapabilities(accountOf(p), BOOT_ROWS);
  return p.roleKey === "admin" ? [...all] : all.filter((k) => !model.CRM_POSITION_KEYS.includes(k));
};
const heldRetired = (p) => {
  const a = accountOf(p); const tpl = model.accountRoleTemplateKey(a);
  const row = FIXTURE_ROWS.find((r) => r?.key === a.roleKey || r?.key === tpl);
  return RETIRED.filter((k) => (RETIRED_BY_TEMPLATE_330B850[tpl] || []).includes(k) || (row?.actions || []).includes(k));
};
for (const p of PEOPLE) {
  const me = await call(cookies[p.key], "GET", "/integrations/odoo/me");
  const account = me.json?.account || null;
  const got = Array.isArray(account?.resolvedCapabilities) ? account.resolvedCapabilities : null;
  check("CAPS", `${p.key} resolved capability count`, computedCaps(p).length, got ? got.length : "none",
    "round 7: computed with the shipped resolver over the fixture");
  const held = heldRetired(p);
  check("CAPS", `${p.key} round 7: the count fell from ${p.before} by exactly the retired names it held`,
    `${p.before} - ${held.length} = ${p.before - held.length}; holds no retired name`,
    `${p.before} - ${held.length} = ${got ? got.length : "none"}; ${got ? (got.some((k) => RETIRED.includes(k)) ? `holds ${got.filter((k) => RETIRED.includes(k)).join(",")}` : "holds no retired name") : "no /me"}`,
    `held at 2a72930: ${held.join(",") || "none"}`);
  check("CAPS", `${p.key} holds receiveApprovalNotices`, p.approvals, Array.isArray(account?.resolvedCapabilities) ? account.resolvedCapabilities.includes("receiveApprovalNotices") : "none");
  check("PAGE", `${p.key} can open Settings`, isAdmin(p), permissions.canAccessPage(account, "settings"));
  // The control that another capability-gated page is untouched. The expected set is WRITTEN DOWN, not
  // read off the same account object the answer comes from: it used to be
  // `want = account.resolvedCapabilities.includes("viewOrganization")`, which is the same source as `got`
  // and passed 9/9 with the Org page stripped from everyone. Derived once from the live role fixture with
  // the shipped resolver; if the rows change, this row fails and someone re-derives it deliberately.
  check("PAGE", `${p.key} Org page unchanged`, ORG_PAGE.includes(p.key), permissions.canAccessPage(account, "org"),
    "fixed expectation, not read from the response");
}

// ── setup, as the Administrator (a failure here is could-not-look, not a result) ─────────────────
const A = cookies.admin;
// The shape the Settings editor sends (App.jsx saveService): stage name -> task list.
const svcBody = (name) => ({ name, stages: { "Stage 1": [{ name: "Task 1", requires: "message" }] } });
const setupSvc = await call(A, "POST", "/integrations/odoo/services", svcBody("SAO base"));
const setupRole = await call(A, "POST", "/integrations/odoo/roles", { label: "SAO probe", rank: 9, allowedPages: ["dashboard"], actions: [], reviewer: false, canAssign: false });
const autos = await call(A, "GET", "/integrations/odoo/automations");
const rule = Array.isArray(autos.json?.automations) ? autos.json.automations[0] : null;
if (setupSvc.status !== 200 || ![200, 201].includes(setupRole.status) || !rule) {
  console.error(`COULD NOT LOOK: setup failed (service ${setupSvc.status}, role ${setupRole.status}, rule ${rule ? "ok" : "none"})`);
  finish(2);
}
const probeKey = setupRole.json?.role?.key || "sao_probe";

// ── SETTINGS: every Settings route, every account. "reached" = neither 401 nor 403. ──────────────
const SETTINGS_ROUTES = [
  ["GET email-config", () => ["GET", "/integrations/odoo/email-config"]],
  ["PUT email-config", () => ["PUT", "/integrations/odoo/email-config", { host: "smtp.sao.example.test", port: 587, secure: false, user: "probe@sao.example.test", fromName: "Kozman & Co.", fromEmail: "probe@sao.example.test" }]],
  ["GET automations", () => ["GET", "/integrations/odoo/automations"]],
  ["PUT automations/:id", () => ["PUT", `/integrations/odoo/automations/${encodeURIComponent(rule.id)}`, { enabled: rule.enabled }]],
  ["POST automations/run", () => ["POST", "/integrations/odoo/automations/run"]],
  ["POST roles", (p) => ["POST", "/integrations/odoo/roles", { label: `SAO probe by ${p.key}`, rank: 9, allowedPages: ["dashboard"], actions: [], reviewer: false, canAssign: false }]],
  ["PUT roles/:key (unchanged save)", () => ["PUT", `/integrations/odoo/roles/${probeKey}`, { label: "SAO probe", rank: 9, allowedPages: ["dashboard"], actions: [], reviewer: false, canAssign: false }]],
  ["DELETE roles/:key", (p) => ["DELETE", `/integrations/odoo/roles/sao_absent_${p.key}`]],
  ["POST services", (p) => ["POST", "/integrations/odoo/services", svcBody(`SAO svc by ${p.key}`)]],
  ["PUT services/:name", () => ["PUT", `/integrations/odoo/services/${encodeURIComponent("SAO base")}`, svcBody("SAO base")]],
  ["PATCH services/:name/archive", () => ["PATCH", `/integrations/odoo/services/${encodeURIComponent("SAO base")}/archive`, { archived: false }]],
  ["DELETE services/:name", (p) => ["DELETE", `/integrations/odoo/services/${encodeURIComponent(`SAO absent ${p.key}`)}`]],
];
for (const [label, make] of SETTINGS_ROUTES) {
  for (const p of PEOPLE) {
    const [method, url, body] = make(p);
    const r = await call(cookies[p.key], method, url, body);
    const why = `${r.status} ${String(r.json?.error || "").slice(0, 60)}`.trim();
    check("SETTINGS", `${label} :: ${p.key}`, isAdmin(p) ? REACHED : REFUSED, outcome(r), why);
  }
}
// The firm-wide audit feed. The shape is named, not inferred from a boolean: the old row computed
// "firm-wide" as `events.some(seeded)` on `r.json`, so ANY error body — a 500, a 403, a truncated
// response — produced false and read as "correctly not firm-wide" for the eight non-Administrators.
// Every status other than 200 is now its own answer and fails whichever way the row is pointed.
const auditShape = (r) => {
  if (r.status !== 200) return `status ${r.status}`;
  if (!Array.isArray(r.json?.events)) return "no events array";
  return r.json.events.some((e) => e.actor === "Seeded Actor") ? "firm-wide" : "own-events";
};
for (const p of PEOPLE) {
  const r = await call(cookies[p.key], "GET", "/integrations/odoo/audit-log?limit=300");
  check("SETTINGS", `GET audit-log feed :: ${p.key}`, isAdmin(p) ? "firm-wide" : "own-events", auditShape(r));
}
// THE RENAME. The own-events fallback used to match the caller's DISPLAY NAME against each entry's
// actor, and any manageMembers holder can write its own name with no rank check and no audit line. So an
// account renamed itself to the Administrator and read the Administrator's entries — with Settings closed
// to everyone else, the only route around the restriction. Driven end to end: the Administrator writes
// entries, the renamer takes the Administrator's name, and must still see none of them.
{
  // An audited action of its OWN first, so the control below reads "none of theirs" against something
  // rather than against an empty feed. A name-only account edit writes no ledger line (name is not an
  // authority field), which is how the first version of this control came out vacuously true.
  const ownAction = await call(cookies.ops_mgr, "POST", "/integrations/odoo/invites", {
    name: "SAO probe invitee", email: "sao.probe.invitee@sao.example.test", role: "Tax Associate",
    position: "Tax Associate", roleKey: "employee", roleTemplateKey: "staff_basic", companyId: 1,
  });
  check("RENAME", "the renamer can write an audited entry of its own", 200, ownAction.status, String(ownAction.json?.error || ""));
  const before = await call(cookies.ops_mgr, "GET", "/integrations/odoo/audit-log?limit=300");
  const adminName = "SAO admin";
  const renamed = await call(cookies.ops_mgr, "PUT", "/integrations/odoo/accounts/6", { name: adminName });
  check("RENAME", "the rename itself is permitted (so the row is not vacuous)", 200, renamed.status, String(renamed.json?.error || ""));
  const me = await call(cookies.ops_mgr, "GET", "/integrations/odoo/me");
  check("RENAME", "  ...and it took effect", adminName, me.json?.account?.name ?? "<none>");
  const after = await call(cookies.ops_mgr, "GET", "/integrations/odoo/audit-log?limit=300");
  // Status first: an absent list counts zero foreign entries and would pass on a 500 — the same shape as
  // the three rows this round repaired, in a row written in the same round. Caught by mutating the route
  // to throw, which is why that mutant is in the batch.
  const adminEntries = (after.json?.events || []).filter((e) => String(e.actor) === adminName && e.actorAccountId !== 6);
  check("RENAME", "reads NONE of the Administrator's entries", 0, after.status === 200 ? adminEntries.length : `status ${after.status}`,
    `${(before.json?.events || []).length} entries before, ${(after.json?.events || []).length} after`);
  check("RENAME", "  ...and the feed is still own-events", "own-events", auditShape(after));
  // The positive control: own entries ARE returned, so "0 of theirs" is not "0 of everything".
  const own = (after.json?.events || []).filter((e) => e.actorAccountId === 6);
  check("RENAME", "  ...while its OWN entries are returned", true, own.length > 0, `${own.length} own entries`);
}
// Who refused matters: an account that HELD the capability must now be refused by the Settings gate
// itself, with its message, not by some other layer.
{
  const r = await call(cookies.ceo, "PUT", `/integrations/odoo/roles/${probeKey}`, { label: "SAO probe", rank: 9, allowedPages: ["dashboard"], actions: [], reviewer: false, canAssign: false });
  check("SETTINGS", "ceo role save is refused BY the Settings gate", SETTINGS_MESSAGE, r.json?.error ?? `status ${r.status}`);
  const s = await call(cookies.ceo, "PUT", "/integrations/odoo/email-config", { host: "smtp.sao.example.test" });
  check("SETTINGS", "ceo SMTP write is refused BY the Settings gate", SETTINGS_MESSAGE, s.json?.error ?? `status ${s.status}`);
}

// ── SHARED: other screens use these; they must not move ─────────────────────────────────────────
const RUNS_JOBS = ["admin", "ceo", "coo", "hr_head", "manager"];     // runFirmWideJobs
const ENGAGES = ["admin", "ceo", "coo", "hr_head", "manager"];       // createEngagement
const MEMBERS = ["admin", "ceo", "coo", "hr_head", "ops_mgr", "bus_ops"]; // manageMembers
for (const p of PEOPLE) {
  // Same three-valued outcome as the Settings rows: a 5xx is not an answer.
  const reach = async (method, url, body) => { const r = await call(cookies[p.key], method, url, body); return { reached: outcome(r), status: r.status }; };
  let x = await reach("GET", "/integrations/odoo/roles");
  check("SHARED", `GET roles (rank registry) :: ${p.key}`, REACHED, x.reached, `status ${x.status}`);
  x = await reach("GET", "/integrations/odoo/services");
  check("SHARED", `GET services (CRM list) :: ${p.key}`, REACHED, x.reached, `status ${x.status}`);
  x = await reach("POST", "/integrations/odoo/notifications/scan-overdue");
  check("SHARED", `POST scan-overdue (runFirmWideJobs) :: ${p.key}`, RUNS_JOBS.includes(p.key) ? REACHED : REFUSED, x.reached, `status ${x.status}`);
  x = await reach("POST", "/integrations/odoo/named-templates", { name: `SAO named by ${p.key}`, stages: [] });
  check("SHARED", `POST named-templates (createEngagement) :: ${p.key}`, ENGAGES.includes(p.key) ? REACHED : REFUSED, x.reached, `status ${x.status}`);
  x = await reach("PUT", "/integrations/odoo/accounts/9", { name: "SAO employee" });
  check("SHARED", `PUT accounts/9 rename (manageMembers) :: ${p.key}`, MEMBERS.includes(p.key) ? REACHED : REFUSED, x.reached, `status ${x.status}`);
  x = await reach("POST", "/integrations/odoo/accounts/9/reset-password-link");
  check("SHARED", `POST reset-password-link (resetPassword) :: ${p.key}`, isAdmin(p) ? REACHED : REFUSED, x.reached, `status ${x.status}`);
}

// ── L1: the last Administrator. LAST, because at base the final request demotes #1. ──────────────
{
  const control = await call(A, "PUT", "/integrations/odoo/accounts/9", { roleTemplateKey: "staff_senior" });
  check("L1", "admin can still change ANOTHER account's template", 200, control.status, String(control.json?.error || ""));
  const byKey = await call(A, "PUT", "/integrations/odoo/accounts/1", { roleKey: "ceo" });
  check("L1", "roleKey demotion of the last admin refused (existing guard)", 400, byKey.status, String(byKey.json?.error || ""));
  const byTemplate = await call(A, "PUT", "/integrations/odoo/accounts/1", { roleTemplateKey: "company_ceo" });
  check("L1", "template demotion of the last admin refused", 400, byTemplate.status, String(byTemplate.json?.error || ""));
  const stored = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "accounts.json"), "utf8")).find((a) => a.id === 1);
  check("L1", "#1 is still roleKey admin on disk", "admin", stored?.roleKey ?? "<missing>");
}

// ── report ───────────────────────────────────────────────────────────────────────────────────────
const pad = (s, n) => (String(s) + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of rows) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.cls, 8)} ${pad(r.name, 58)} want=${pad(r.want, 6)} got=${pad(r.got, 6)} ${r.note}`); }
const byClass = {}; for (const r of rows) { byClass[r.cls] = byClass[r.cls] || [0, 0]; byClass[r.cls][1]++; if (r.ok) byClass[r.cls][0]++; }
console.log(`\n${pass}/${rows.length} passed  ${Object.entries(byClass).map(([k, [a, b]]) => `${k} ${a}/${b}`).join("  ")}  (APP=${APP}, node ${process.version})`);
if (process.env.SAO_OUT) fs.writeFileSync(process.env.SAO_OUT, JSON.stringify(rows, null, 1));
finish(pass === rows.length ? 0 : 1);
} catch (e) { console.error("COULD NOT LOOK:", e?.stack || e); finish(2); }
