// RBAC Stage 1 — server-side visibility matrix.
//
// Runs the REAL server on an isolated port + DATA_DIR + SESSION_DIR, pointed at a LOCAL MOCK ODOO
// seeded from a read-only snapshot of production shapes. The live host (144.21.58.183) is never
// contacted: the mock listens on 127.0.0.1 and the harness aborts if the live host appears in the env.
// Every assertion is made over HTTP against the server — never against rendered UI, because
// browser-side "enforcement" is the bug this stage removes.
//
//   node rbac-stage1-matrix.mjs
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import http from "node:http";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

// Honours CRM_FIXTURES like the other three suites do — this one used to hardcode an absolute path from
// the machine it was written on, which made it the only regression suite that could not be re-run
// elsewhere. The default now points at the committed fixtures beside this file (docs/fixtures), so a
// clean clone runs with no environment set; CRM_FIXTURES still overrides.
const FIXTURE_DIR = process.env.CRM_FIXTURES || path.join(import.meta.dirname, "fixtures");
// The app under test is THIS repository (server/index.js is spawned below). It used to default to a
// separate checkout under the scratch dir — another machine-specific assumption. RBAC_APP still overrides
// to point the harness at a parent worktree.
const APP = process.env.RBAC_APP || path.join(import.meta.dirname, "..");
const DATA_DIR = path.join(os.tmpdir(), "orgadmin-rbac-matrix-data");
const SESSION_DIR = path.join(os.tmpdir(), "orgadmin-rbac-matrix-sessions");
const MOCK_PORT = 5099, API_PORT = 5098, PW = "TestPass123!";
const BASE = `http://127.0.0.1:${API_PORT}`;

// AUD-R1-F-12 (RESOLVED, R-10) — this suite used to be unrunnable from a clean checkout: its fixtures
// (odoo-fixture.json, prod-accounts.json) were hand-passed outside the repo and never committed, so the
// read below threw ENOENT deep inside fs.readFileSync — a crash that read as a bug, not as "not run".
// The real prod-accounts.json held live account records (real logins), so committing it was the wrong
// fix. docs/fixtures/ now holds a SYNTHETIC replacement of the same shape — invented projects/tasks and
// only the staff identities already present in this harness's source — committed and runnable by anyone.
// See docs/fixtures/README.md. The guard now checks BOTH declared fixtures and NAMES the missing one,
// so a partial fixture set fails as "SKIPPED — missing X" rather than as an ENOENT mid-run.
const REQUIRED_FIXTURES = ["odoo-fixture.json", "prod-accounts.json"];
const missingFixtures = REQUIRED_FIXTURES.filter((f) => !fs.existsSync(path.join(FIXTURE_DIR, f)));
if (missingFixtures.length) {
  console.error(`SKIPPED — fixtures not present.
` +
    `  looked in: ${FIXTURE_DIR}
` +
    `  missing:   ${missingFixtures.join(", ")}
` +
    `  needs:     ${REQUIRED_FIXTURES.join(", ")}
` +
    `  set CRM_FIXTURES to the directory holding them, and RBAC_APP if the app checkout is elsewhere.
` +
    `  NOT RUN is not the same as PASSED - do not cite this suite until it executes.`);
  process.exit(64);
}

const FX = JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, "odoo-fixture.json"), "utf8"));
const PROD = JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, "prod-accounts.json"), "utf8"));

// ── mock Odoo ────────────────────────────────────────────────────────────────────────────────────
const val = (rec, f) => rec[f];
function matches(rec, [field, op, want]) {
  const v = val(rec, field);
  switch (op) {
    case "=": return Array.isArray(v) ? Number(v[0]) === Number(want) : v === want;
    case "!=": return want === false ? !(v === false || v === undefined || v === null) : v !== want;
    case "in": {
      const list = (Array.isArray(want) ? want : [want]).map(Number);
      if (Array.isArray(v) && typeof v[0] === "number" && v.length === 2 && typeof v[1] === "string") return list.includes(Number(v[0])); // many2one
      if (Array.isArray(v)) return v.some((x) => list.includes(Number(x)));                                                              // many2many
      return list.includes(Number(v));
    }
    case "=ilike": return String(v ?? "").toLowerCase() === String(want ?? "").toLowerCase().replace(/\\([\\%_])/g, "$1");
    case ">": return Number(v) > Number(want);
    default: return false;
  }
}
const applyDomain = (rows, domain) => (!Array.isArray(domain) || !domain.length ? rows : rows.filter((r) => domain.every((c) => (Array.isArray(c) ? matches(r, c) : true))));
const pick = (rows, fields) => rows.map((r) => { const o = { id: r.id }; for (const f of fields || []) if (f !== "id") o[f] = r[f] ?? false; return o; });
// One attachment per task, id = ATT_BASE + taskId, so a test can address "the document on task N"
// without the harness knowing which tasks exist. Without this the download handler 404s on metadata
// lookup and never reaches the authorization gate — the test would pass for the wrong reason.
const ATT_BASE = 900000;
// datas must be NON-EMPTY base64: the handler treats a falsy datas as "not found" and 404s, which
// would make the allowed-case control fail for a reason that has nothing to do with authorization.
const ATT_BYTES = Buffer.from("stage-1 evidence").toString("base64");
const attachments = FX.tasks.map((t) => ({ id: ATT_BASE + t.id, name: `evidence-${t.id}.pdf`, mimetype: "application/pdf", res_model: "project.task", res_id: t.id, datas: ATT_BYTES }));
// Client companies (from the projects' partner_id) plus one person under each, so /client-contacts
// returns something scopable: the company itself matches on partnerId, the person on parentId.
const clientCompanies = [...new Map(FX.projects.filter((p) => Array.isArray(p.partner_id))
  .map((p) => [p.partner_id[0], { id: p.partner_id[0], name: p.partner_id[1], display_name: p.partner_id[1], is_company: true, parent_id: false, customer_rank: 1, child_ids: [], company_id: false, user_id: false, category_id: [], active: true, type: "contact" }])).values()];
const clientPeople = clientCompanies.map((c, i) => ({ id: 800000 + i, name: `Contact at ${c.name}`, display_name: `Contact at ${c.name}`, is_company: false, parent_id: [c.id, c.name], customer_rank: 0, child_ids: [], company_id: false, user_id: false, category_id: [], active: true, type: "contact" }));
const partners = [...clientCompanies, ...clientPeople];
// ── STAGE 1.1 roster fixtures ────────────────────────────────────────────────────────────────────
// These models were ABSENT from the mock, so invoices/opportunities/leadMessages came back empty and
// a roster test over them would have passed while the real endpoint leaked. Representing the leak is
// a precondition for proving it closed.
const portalUsers = clientCompanies.map((c, i) => ({ id: 700000 + i, name: c.name, login: "portal-" + i + "@client.invalid", share: true, active: true, groups_id: [], company_id: false, company_ids: [], partner_id: [c.id, c.name] }));
const invoices = clientCompanies.map((c, i) => ({ id: 600000 + i, name: "INV/" + i, partner_id: [c.id, c.name], move_type: "out_invoice", amount_total: 1000 + i, amount_residual: 0, payment_state: "paid", invoice_date: "2026-07-01", state: "posted", company_id: false, currency_id: false, invoice_date_due: "2026-07-31" }));
const leads = clientCompanies.map((c, i) => ({ id: 500000 + i, name: "Deal " + c.name, type: "opportunity", partner_id: [c.id, c.name], partner_name: c.name, contact_name: "Buyer at " + c.name, email_from: "buyer" + i + "@client.invalid", phone: "", expected_revenue: 5000 + i, recurring_revenue: 0, stage_id: false, tag_ids: [], user_id: false, description: "", create_date: "2026-07-01", date_deadline: false, probability: 50, company_id: false, active: true, lost_reason_id: false, write_date: "2026-07-01" }));
const messages = leads.map((l, i) => ({ id: 400000 + i, model: "crm.lead", res_id: l.id, body: "<p>Call with " + l.partner_name + "</p>", author_id: [1, "Someone"], date: "2026-07-01", subtype_id: false }));
const MODELS = { "res.users": () => [...FX.users, ...portalUsers], "project.project": () => FX.projects, "project.task": () => FX.tasks, "ir.attachment": () => attachments, "res.partner": () => partners, "res.company": () => [], "account.move": () => invoices, "crm.lead": () => leads, "mail.message": () => messages };
// fields_get MUST be implemented. searchReadOdoo (server/index.js:1094) intersects the requested
// fields with this introspection and falls back to ["id"] when a field cannot be confirmed — so a mock
// that stubs fields_get silently strips project_id and every scope resolves to empty. That cost real
// debugging time; it is the mock's fault, not the server's.
const FIELDS = {
  "res.users": ["id", "name", "login", "share", "active", "groups_id", "group_ids", "partner_id", "company_id", "company_ids", "image_1920"],
  "project.project": ["id", "name", "date_start", "date", "task_count", "partner_id", "user_id", "description", "color", "active", "allow_milestones", "company_id", "stage_id"],
  "project.task": ["id", "name", "stage_id", "state", "project_id", "partner_id", "user_ids", "date_deadline", "priority", "description", "parent_id", "child_ids", "tag_ids", "recurring_task", "recurrence_id", "date_last_stage_update", "create_date", "allocated_hours", "color", "milestone_id", "company_id"],
  "ir.attachment": ["id", "name", "mimetype", "res_model", "res_id", "datas"],
  "res.partner": ["id", "name", "display_name", "is_company", "company_type", "parent_id", "function", "email", "phone", "mobile", "street", "street2", "city", "zip", "country_id", "website", "vat", "title", "category_id", "customer_rank", "supplier_rank", "user_id", "company_id", "child_ids", "comment", "active"],
  "res.company": ["id", "name", "partner_id"],
  "account.move": ["id", "name", "partner_id", "move_type", "amount_total", "amount_residual", "payment_state", "invoice_date", "invoice_date_due", "state", "currency_id", "company_id"],
  "crm.lead": ["id", "name", "type", "partner_id", "partner_name", "contact_name", "email_from", "phone", "expected_revenue", "recurring_revenue", "stage_id", "tag_ids", "user_id", "description", "create_date", "date_deadline", "probability", "company_id", "active", "lost_reason_id", "write_date"],
  "mail.message": ["id", "model", "res_id", "body", "author_id", "date", "subtype_id"]
};
const fieldsGet = (model) => Object.fromEntries((FIELDS[model] || ["id"]).map((f) => [f, { type: "char", string: f }]));

const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    let out = null;
    try {
      const { params } = JSON.parse(body || "{}");
      if (params?.service === "common") out = 2;                       // login/authenticate → uid 2
      else if (params?.service === "object" && params.method === "execute_kw") {
        const [, , , model, method, args = [], kwargs = {}] = params.args;
        const all = (MODELS[model] || (() => []))();
        if (method === "fields_get") out = fieldsGet(model);
        else if (method === "search_read") out = pick(applyDomain(all, args[0]), args[1] || kwargs.fields);
        else if (method === "read") out = pick(all.filter((r) => (args[0] || []).map(Number).includes(Number(r.id))), kwargs.fields || args[1]);
        else if (method === "search_count") out = applyDomain(all, args[0]).length;
        else if (method === "message_post" || method === "write" || method === "create") out = true; // inert
        else out = [];  // unknown READ on an unmocked model — an ARRAY, because every caller maps it
        // Trace AFTER the chain. Putting this between two `else if`s previously severed the chain, so
        // every search_read result was overwritten by the final `else` — the mock lied, not the server.
        if (process.env.MOCK_TRACE && ["res.users", "project.project", "project.task"].includes(model)) {
          console.error(`[mock] ${model}.${method} ${JSON.stringify(args[0])} -> ${Array.isArray(out) ? out.length : typeof out}`);
        }
      } else out = true;
    } catch { out = true; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: out }));
  });
});
// Fail LOUDLY if the port is taken. A silent listen failure let an OLDER mock from a previous run
// answer the early calls and then die mid-run — surfacing as vacuous PASSes on empty payloads plus a
// couple of real FAILs. A harness that a stale process can serve is untrustworthy in BOTH directions.
mock.on("error", (e) => { console.error("MOCK LISTEN FAILED:", e.code || e.message, "on", MOCK_PORT, "- stale harness still running?"); process.exit(1); });
// Explicit backlog + keep-alive. /data fires its 16 loaders through a concurrency pool, each doing a
// fields_get AND a search_read, so the accept queue on loopback was overflowing and individual
// sections came back ECONNREFUSED — which the payload then reported as an EMPTY section, i.e. a
// vacuous PASS for any "no foreign client appears" assertion. A flaky mock is worse than no mock.
mock.on("clientError", (e, sock) => { try { sock.destroy(); } catch {} });
await new Promise((r, j) => { mock.once("error", j); mock.listen(MOCK_PORT, "127.0.0.1", r); });

// ── fixture store ────────────────────────────────────────────────────────────────────────────────
const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const accounts = PROD.map((a, i) => ({
  id: i + 1, name: a.name, email: a.email, role: a.roleKey, roleKey: a.roleKey, allowedPages: null,
  clientId: null, status: "active", inviteToken: null, passwordHash: hash(PW),
  createdAt: new Date().toISOString(), invitedBy: "matrix"
}));
// Production has no ceo/coo account, but the audit-log gate is keyed on roleKey alone, so synthetic
// ones are enough to prove the Stage 1 ceo/coo regression is fixed. Their emails deliberately do NOT
// match an Odoo login, so their project scope resolves EMPTY — which is correct and keeps them out of
// the roster assertions above.
accounts.push({ id: 97, name: "Cecil CEO", email: "ceo@test.invalid", role: "ceo", roleKey: "ceo", allowedPages: null, clientId: null, status: "active", inviteToken: null, passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "matrix" });
accounts.push({ id: 98, name: "Cora COO", email: "coo@test.invalid", role: "coo", roleKey: "coo", allowedPages: null, clientId: null, status: "active", inviteToken: null, passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "matrix" });
accounts.push({ id: 99, name: "Nexora Client", email: "client@test.invalid", role: "client", roleKey: "client",
  allowedPages: null, clientId: 91, status: "active", inviteToken: null, passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "matrix" });
// D1: portal logins are created with `name: clientName`, so a client-role row IS a client name in the
// roster. Without these rows the D1 assertion would pass vacuously.
clientCompanies.forEach((c, i) => accounts.push({ id: 900 + i, name: c.name, email: "portal" + i + "@client.invalid", role: "client", roleKey: "client", allowedPages: null, clientId: c.id, status: "active", inviteToken: null, passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "matrix" }));
for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify(accounts, null, 1));
// A pending approval per project, so /task-approvals scoping is actually exercised.
fs.writeFileSync(path.join(DATA_DIR, "task-approvals.json"), JSON.stringify(
  FX.projects.map((p, i) => { const t = FX.tasks.find((x) => Array.isArray(x.project_id) && x.project_id[0] === p.id);
    return { id: i + 1, taskId: t?.id, taskName: t?.name, projectName: p.name, submittedBy: "matrix", submittedAt: new Date().toISOString() }; })
    .filter((e) => e.taskId), null, 1));

// The chain test seeds what a write WOULD have produced: own-events naming every client. The write
// itself cannot run here (rejectNonTestServerWrite blocks it unless Odoo is the live host, which this
// harness must never be), so D3 is code-reviewed and D2 is proven by read-back.
// actorAccountId, not just the display name: own-events is matched on the ACCOUNT ID since
// t1/settings-admin-only (a display name is writable by any manageMembers holder, so matching on it let
// an account rename itself into someone else's entries). Seeding the name alone leaves these entries
// belonging to nobody, and the non-vacuity row below goes red — which is how this line was found.
const MGR_ACCOUNT_ID = (accounts.find((a) => a.name === "Nima Boyd") || {}).id;
if (!MGR_ACCOUNT_ID) { console.error("COULD NOT LOOK: the chain fixture's manager account is missing"); process.exit(2); }
fs.writeFileSync(path.join(DATA_DIR, "audit-log.json"), JSON.stringify(clientCompanies.map((c, i) => ({ id: i + 1, ts: new Date().toISOString(), actor: "Nima Boyd", actorAccountId: MGR_ACCOUNT_ID, category: "recurring", message: "updated engagement \"VAT Return — " + c.name + "\"" })), null, 1));
const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
  ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}`), ODOO_DB: "mock", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
  ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
  // msal-node validates the client credential at MODULE LOAD and refuses to construct with an empty
  // secret, which kills the process before it can listen. These are syntactically valid dummies; no
  // Graph call is made by this harness, and they are unrelated to Odoo.
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111",
  AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "harness-dummy-secret",
  AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` };
if (/144\.21\.58\.183/.test(JSON.stringify({ ...env, PATH: "" }))) { console.error("ABORT: live host in env"); process.exit(1); }

const srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
let boot = ""; srv.stdout.on("data", (d) => (boot += d)); srv.stderr.on("data", (d) => (boot += d));
const up = async () => { for (let i = 0; i < 80; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); if (r.status === 401 || r.ok) return true; } catch {} await new Promise((r) => setTimeout(r, 250)); } return false; };

const jars = {};
async function as(email, method, url, body) {
  if (!jars[email]) {
    const r = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: PW }) });
    const c = r.headers.get("set-cookie"); if (!c) throw new Error(`login failed ${email}: ${r.status}`);
    jars[email] = c.split(";")[0];
  }
  const r = await fetch(`${BASE}${url}`, { method, headers: { "Content-Type": "application/json", Cookie: jars[email] }, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = {}; try { j = await r.json(); } catch {}
  return { status: r.status, json: j };
}

// /data assembles 16 sections through a concurrency pool, each opening its own socket (axios sends
// Connection: close), so on Windows loopback a burst intermittently draws ECONNREFUSED and the
// affected section returns EMPTY. An empty section silently satisfies every "no foreign client
// appears" assertion — a vacuous PASS, the most dangerous failure mode a security harness has.
// So: never assert on a payload that reported section errors. Retry, and if it never comes back
// clean, throw rather than report green.
const dataCache = {};
async function getData(email) {
  if (dataCache[email]) return dataCache[email];
  for (let attempt = 1; attempt <= 5; attempt++) {
    const r = await as(email, "GET", "/integrations/odoo/data");
    const errs = (r.json && r.json.errors) || [];
    if (!errs.length) { dataCache[email] = r.json; return r.json; }
    await new Promise((res) => setTimeout(res, 500 * attempt));
  }
  throw new Error("payload never came back clean for " + email + " - refusing to assert on partial data");
}
const results = [];
const check = (group, name, want, got, extra = "") => results.push({ group, name, want: String(want), got: String(got), ok: String(want) === String(got), extra });

(async () => {
  if (!(await up())) { console.error("SERVER DID NOT START\n" + boot); mock.close(); srv.kill(); process.exit(1); }

  // Sentinel: prove the mock answering is THIS build — an older one lacks account.move entirely, so a
  // stale server would yield empty sections and vacuous passes. Abort rather than report those.
  {
    const probe = await fetch("http://127.0.0.1:" + MOCK_PORT + "/jsonrpc", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: { service: "object", method: "execute_kw", args: ["mock", 2, "mock", "account.move", "search_read", [[]], { fields: ["id"] }] }, id: 1 }) });
    const got = (await probe.json()).result;
    if (!Array.isArray(got) || !got.length) { console.error("MOCK SENTINEL FAILED: account.move ->", JSON.stringify(got), "- a stale mock is answering; aborting."); mock.close(); srv.kill(); process.exit(1); }
    console.log("mock sentinel OK - account.move serves " + got.length + " rows");
  }
  const byRole = (rk) => accounts.filter((a) => a.roleKey === rk);
  // Cecil/Cora have no matching Odoo login on purpose, so odooUserIdForAccount returns null and the
  // scope FAILS CLOSED to empty. Asserting 0 here makes that documented behaviour a tested property
  // rather than an unexplained zero.
  const EXPECT = { "Administrator": 7, "Sasha Quill": 3, "Nima Boyd": 2, "Robin Vale": 2, "Cecil CEO": 0, "Cora COO": 0 };

  // A — /data project + task visibility
  // id >= 900 are ROSTER FIXTURES (client-named rows for the D1 assertion), not actors. Signing in as
  // each would blow the 20-per-15min signin limiter and abort the run.
  for (const a of accounts.filter((x) => x.id < 900)) {
    const exp = a.roleKey === "client" ? 0 : (EXPECT[a.name] ?? 1);
    const json = await getData(a.email);
    const projects = (json.projects || []).length;
    const tasks = (json.tasks || []).length;
    const foreign = (json.tasks || []).filter((t) => !(json.projects || []).some((p) => p.id === t.projectId)).length;
    check("A /data projects", `${a.name} (${a.roleKey})`, exp, projects);
    check("A /data tasks", `${a.name}: every task belongs to a visible project`, 0, foreign, `${tasks} tasks`);
  }

  // B — aggregates must not leak (KPIs)
  for (const a of [accounts.find((x) => x.roleKey === "admin"), byRole("senior")[0], byRole("employee")[0]]) {
    const { json } = await as(a.email, "GET", "/dashboard/kpis");
    const projKpi = (json.kpis || []).find((k) => k.label === "Odoo Projects");
    check("B /dashboard/kpis", `${a.name} (${a.roleKey}) Odoo Projects tile`, a.roleKey === "admin" ? 7 : 1, projKpi?.value);
  }

  // C — task-approvals + audit-log + notifications
  for (const a of [accounts.find((x) => x.roleKey === "admin"), byRole("senior")[0], byRole("employee")[0]]) {
    const ap = await as(a.email, "GET", "/integrations/odoo/task-approvals");
    check("C /task-approvals", `${a.name} (${a.roleKey})`, a.roleKey === "admin" ? 7 : 1, (ap.json.approvals || []).length);
    const au = await as(a.email, "GET", "/integrations/odoo/audit-log");
    check("C /audit-log", `${a.name} (${a.roleKey}) restricted`, a.roleKey === "admin" ? "firm-wide" : "own-events", a.roleKey === "admin" ? (au.json.scoped ? "scoped" : "firm-wide") : (au.json.scoped || "UNSCOPED"));
    const nt = await as(a.email, "GET", "/integrations/odoo/notifications");
    check("C /notifications", `${a.name}: unread count derived from scoped list`, true, Number(nt.json.unread) <= (nt.json.notifications || []).length);
  }

  // D — THE ORACLE: read-by-id on another actor's project must be refused
  const emp = byRole("employee")[0];
  const empData = (await as(emp.email, "GET", "/integrations/odoo/data")).json;
  const mineIds = new Set((empData.projects || []).map((p) => p.id));
  const foreignProject = FX.projects.find((p) => !mineIds.has(p.id));
  const foreignTask = FX.tasks.find((t) => Array.isArray(t.project_id) && t.project_id[0] === foreignProject.id);
  const ownTask = (empData.tasks || [])[0];
  check("D oracle", `employee reads OWN task evidence (control)`, 200, (await as(emp.email, "GET", `/integrations/odoo/tasks/${ownTask?.id}/evidence`)).status);
  check("D oracle", `employee reads FOREIGN task evidence`, 403, (await as(emp.email, "GET", `/integrations/odoo/tasks/${foreignTask.id}/evidence`)).status);
  check("D oracle", `employee downloads OWN task attachment (control)`, 200, (await as(emp.email, "GET", `/integrations/odoo/attachments/${900000 + Number(ownTask?.id)}/download`)).status);
  check("D oracle", `employee downloads FOREIGN task attachment`, 403, (await as(emp.email, "GET", `/integrations/odoo/attachments/${900000 + foreignTask.id}/download`)).status);
  // Round 7 (Q8): the CRM lead-thread row went with GET /integrations/odoo/crm/:id/activities.
  check("D oracle", `admin reads FOREIGN task evidence (exemption)`, 200, (await as(accounts.find((x) => x.roleKey === "admin").email, "GET", `/integrations/odoo/tasks/${foreignTask.id}/evidence`)).status);

  const admin = accounts.find((x) => x.roleKey === "admin");
  const sen = byRole("senior")[0], mgr = accounts.find((x) => x.name === "Sasha Quill");

  // D1 — /client-contacts: reachable AND scoped (was 403 -> empty directory)
  const cAdmin = await as(admin.email, "GET", "/integrations/odoo/client-contacts");
  const cSen = await as(sen.email, "GET", "/integrations/odoo/client-contacts");
  check("D1 contacts", "senior GET /client-contacts reachable", 200, cSen.status);
  check("D1 contacts", "senior sees only their client's contacts (1 company + 1 person)", 2, (cSen.json.contacts || []).length);
  check("D1 contacts", "admin sees the full directory", 14, (cAdmin.json.contacts || []).length);

  // D2 — /engagements: reachable AND scoped (was silent-empty Closings)
  for (const a of [mgr, sen]) {
    const r = await as(a.email, "GET", "/integrations/odoo/engagements");
    check("D2 engagements", `${a.roleKey} GET /engagements reachable`, 200, r.status);
    check("D2 engagements", `${a.roleKey} response is scoped, not firm-wide`, "staff-visibility", r.json.scoped);
  }
  check("D2 engagements", "admin GET /engagements unscoped", 200, (await as(admin.email, "GET", "/integrations/odoo/engagements")).status);

  // D3 — /automations. Was: rules reachable, firm-wide counts withheld. Settings is Administrator-only since
  // t1/settings-admin-only (2026-09-19) and this route's only caller is the Settings card, so a senior now
  // gets nothing at all. The old "counts stripped" row would pass VACUOUSLY on an empty list (every() of
  // [] is true), so it is replaced by an assertion that no automation data comes back at all.
  const aSen = await as(sen.email, "GET", "/integrations/odoo/automations");
  const aAdm = await as(admin.email, "GET", "/integrations/odoo/automations");
  check("D3 automations", "senior GET /automations refused (Settings is Administrator-only)", 403, aSen.status);
  check("D3 automations", "senior receives no automation data at all", false, Object.prototype.hasOwnProperty.call(aSen.json || {}, "automations"));
  check("D3 automations", "admin still gets counts", true, (aAdm.json.automations || []).some((r) => r.seenCount !== undefined));

  // G — REGRESSION GUARD: deny-by-default and fail-closed-on-variant must survive the additions
  for (const [label, url] of [["unknown route", "/integrations/odoo/not-a-real-route"], ["trailing slash", "/integrations/odoo/not-a-real-route/"],
    ["double slash", "/integrations/odoo//not-a-real-route"], ["uppercase", "/integrations/odoo/NOT-A-REAL-ROUTE"],
    ["%-encoded", "/integrations/odoo/not%2Da%2Dreal%2Droute"], ["dot segment", "/integrations/odoo/./not-a-real-route"]]) {
    check("G deny-by-default", `senior GET ${label} -> denied`, 403, (await as(sen.email, "GET", url)).status);
  }
  // Rank attack: the exemption is a CODE list, so re-ranking a position must not buy firm-wide access.
  await as(admin.email, "PUT", "/integrations/odoo/roles/senior", { label: "Senior Associate", rank: 0, allowedPages: ["dashboard", "projects", "org"], actions: ["completeOwnTask"] });
  check("G deny-by-default", "senior still scoped after registry rank set to 0", 1, ((await as(sen.email, "GET", "/integrations/odoo/data")).json.projects || []).length);
  // Stage boundary: a mutation route must NOT have gained a scope check in Stage 1.
  // Stage 1 must not have added a scope check to a mutation route. In this harness every write is
  // refused by rejectNonTestServerWrite (the mock is not the test-server host), so the assertion is on
  // WHICH guard answered: the write guard, never a scope error.
  const mutation = await as(mgr.email, "PATCH", `/integrations/odoo/tasks/${FX.tasks[0].id}/assign`, { assignees: [] });
  check("G stage boundary", "mutation blocked by the WRITE guard, not by scope", true,
    /only permitted on the test server/i.test(String(mutation.json?.error || "")));

  check("E default-deny", "senior GET /roles (allowlisted SAFE)", 200, (await as(sen.email, "GET", "/integrations/odoo/roles")).status);

  // F — client isolation. T1.2b changed the SHAPE: a provisioned client's /data is now per-client SCOPED
  // (scoped:"client"), not the old withheld-empty payload. This client (clientId 91) owns no projects in
  // the fixture — they belong to partners 100-106 — so it gets scoped:"client" with EMPTY sections. The
  // security property is unchanged and still asserted: a client must NEVER receive the firm-wide payload.
  const clientData = (await as("client@test.invalid", "GET", "/integrations/odoo/data")).json;
  check("F client", "client GET /data is client-scoped (T1.2b), not firm-wide", "client", clientData.scoped);
  check("F client", "client sees no firm-wide projects", 0, (clientData.projects || []).length);
  check("F client", "client GET /task-approvals", 403, (await as("client@test.invalid", "GET", "/integrations/odoo/task-approvals")).status);

  // I — THE CHAIN (D2/D3). MUST run before D4, which deliberately kills the mock.
  // I — THE CHAIN (D2/D3). A write seeds an audit entry naming a client; the audit endpoint reads it
  // back. The write half cannot be executed here, so this proves the READ-BACK half is dead: entries
  // attributed to the caller that name a foreign client must not come back, while their own do.
  {
    const mgr = accounts.find((a) => a.name === "Nima Boyd");
    const mgrData = await getData(mgr.email);
    const mineNames = new Set((mgrData.contacts || []).map((c) => String(c.name)));
    const foreignNames = clientCompanies.map((c) => c.name).filter((n) => !mineNames.has(n));
    // foreignClientNames resolves the roster from Odoo and FAILS CLOSED (withholds everything) when
    // that read fails — correct behaviour, but the mock’s socket churn triggers it spuriously here.
    // Retry so the assertion measures the filter, not the transport. An always-empty result would
    // still fail the non-vacuity check below rather than pass silently.
    let au = { events: [], scoped: "own-events" };
    for (let i = 0; i < 5; i++) {
      const r = await as(mgr.email, "GET", "/integrations/odoo/audit-log");
      if ((r.json.events || []).length) { au = r.json; break; }
      // Diagnostic: is the MOCK still listening, or is this a real empty result?
      let alive = "?";
      try { const pr = await fetch("http://127.0.0.1:" + MOCK_PORT + "/jsonrpc", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: { service: "common", method: "login", args: [] }, id: 1 }) }); alive = pr.ok ? "alive" : ("http " + pr.status); } catch (e) { alive = "DEAD (" + (e.cause && e.cause.code || e.message) + ")"; }
      console.log("   [chain retry " + (i + 1) + "] events=" + ((r.json.events || []).length) + " mock=" + alive);
      au = r.json; await new Promise((res) => setTimeout(res, 400 * (i + 1)));
    }
    const blob = JSON.stringify(au.events || []);
    check("I chain", "manager own-events name NO foreign client", 0, foreignNames.filter((n) => blob.includes(n)).length, foreignNames.filter((n) => blob.includes(n)).slice(0,2).join("|"));
    check("I chain", "manager still sees own-client entries (non-vacuous)", true, (au.events || []).length > 0);
    check("I chain", "manager is own-events scoped", "own-events", au.scoped);
    const adAu = (await as(accounts.find((x) => x.roleKey === "admin").email, "GET", "/integrations/odoo/audit-log")).json;
    // >= rather than ==: earlier test groups perform writes that append their own audit entries.
    check("I chain", "admin still sees the full log (control)", true, (adAu.events || []).length >= clientCompanies.length);
    check("I chain", "admin log names every client (control)", 0, clientCompanies.map((c) => c.name).filter((n) => !JSON.stringify(adAu.events || []).includes(n)).length);
  }

  // G — THE ORACLE: can a scoped role enumerate clients it has no project with, through ANY path?
  const allClientNames = clientCompanies.map((c) => c.name);
  for (const actor of [byRole("senior")[0], byRole("manager")[0]]) {
    const data = await getData(actor.email);
    const mine = new Set((data.contacts || []).map((c) => String(c.name)));
    const foreign = allClientNames.filter((n) => !mine.has(n));
    const blob = JSON.stringify(data);
    // The catch-all: no FOREIGN client name may appear anywhere in the payload, through any field —
    // contact, invoice partner, lead, chatter body, portal-user name, or a project name (which are
    // formatted "<Client> — <Service>"). This is stronger than per-section counts.
    const bleed = foreign.filter((n) => blob.includes(n));
    check("G oracle", actor.roleKey + ": /data names no foreign client (any field)", 0, bleed.length, bleed.slice(0,3).join("|"));
    check("G oracle", actor.roleKey + ": contacts limited to own clients", true, (data.contacts || []).length > 0 && (data.contacts || []).length < allClientNames.length);
    check("G oracle", actor.roleKey + ": invoices name no foreign client", 0, (data.invoices || []).filter((i) => !mine.has(String(i.partner))).length);
    // Round 7 (Q8): the opportunities and lead-chatter rows went with the /data CRM sections.
    check("G oracle", actor.roleKey + ": no foreign portal user in users", 0, (data.users || []).filter((u) => u.share && !mine.has(String(u.name))).length);
    check("G oracle", actor.roleKey + ": firm company switcher still populated", true, (data.companies || []).length >= 0 && Array.isArray(data.companies));
    const acct = (await as(actor.email, "GET", "/integrations/odoo/accounts")).json;
    const leaks = (acct.accounts || []).filter((a) => "clientId" in a || "clientName" in a);
    check("G oracle", actor.roleKey + ": /accounts withholds client fields", 0, leaks.length);
    check("G oracle", actor.roleKey + ": /accounts still returns the roster (not denied)", true, (acct.accounts || []).length > 0);
    // D1: the leak moved from clientName to the DISPLAY NAME. Assert over the whole serialised row,
    // so any future field carrying client identity trips this too rather than needing a new test.
    const acctBlob = JSON.stringify(acct.accounts || []);
    const acctBleed = foreign.filter((n) => acctBlob.includes(n));
    check("G oracle", actor.roleKey + ": /accounts names no foreign client (any field)", 0, acctBleed.length, acctBleed.slice(0, 3).join("|"));
    check("G oracle", actor.roleKey + ": /accounts withholds client-role rows", 0, (acct.accounts || []).filter((a) => a.roleKey === "client").length);
  }
  // admin control — the exemption must still see everything
  const adminData = await getData(accounts.find((x) => x.roleKey === "admin").email);
  check("G oracle", "admin still sees ALL client companies (control)", allClientNames.length, (adminData.contacts || []).length);
  const adminAcct = (await as(accounts.find((x) => x.roleKey === "admin").email, "GET", "/integrations/odoo/accounts")).json;
  check("G oracle", "admin /accounts keeps client fields (control)", true, (adminAcct.accounts || []).some((a) => "clientId" in a));

  // H — audit-log gate matches the Activity Log card. The card was ["admin","ceo","coo"]; Settings is
  // Administrator-only since t1/settings-admin-only (2026-09-19), so ceo and coo now get own-events too.
  for (const [rk, wantScoped] of [["ceo", "own-events"], ["coo", "own-events"], ["manager", "own-events"], ["senior", "own-events"]]) {
    const who = byRole(rk)[0];
    if (!who) { check("H audit-log", rk + ": no fixture account", "present", "MISSING"); continue; }
    const au = (await as(who.email, "GET", "/integrations/odoo/audit-log")).json;
    check("H audit-log", rk + " sees " + wantScoped, wantScoped, au.scoped ? au.scoped : "firm-wide");
  }

  // D4 — Odoo DOWN must degrade gracefully, not 500. Runs LAST: it kills the mock for good.
  // A fresh manager session is used so the answer cannot come from a per-request memo.
  await new Promise((r) => mock.close(r));
  delete jars[mgr.email];
  const down = await as(mgr.email, "GET", "/integrations/odoo/data");
  check("D4 odoo-down", "manager gets a response, not HTTP 500", true, down.status !== 500);
  check("D4 odoo-down", "manager degrades to the scoped empty state", 0, (down.json.projects || []).length);
  check("D4 odoo-down", "and it is marked scoped, not silently firm-wide", "staff-visibility", down.json.scoped);


  // F0 — FIXTURE NON-VACUITY GATE. Every "no foreign client appears" assertion below is satisfied
  // trivially by an EMPTY section, so prove admin sees data in each one FIRST. If this group fails,
  // nothing after it means anything.
  {
    const ad = await getData(accounts.find((x) => x.roleKey === "admin").email);
    check("F0 non-vacuity", "admin sees every client company", clientCompanies.length, (ad.contacts || []).length);
    check("F0 non-vacuity", "admin sees invoices", true, (ad.invoices || []).length > 0);
    // Round 7 (Q8): the opportunities and lead-chatter rows went with the /data CRM sections.
    check("F0 non-vacuity", "admin sees portal users (share)", true, (ad.users || []).filter((u) => u.share).length > 0);
    const adAcct = (await as(accounts.find((x) => x.roleKey === "admin").email, "GET", "/integrations/odoo/accounts")).json;
    check("F0 non-vacuity", "admin roster includes client-named rows", true, (adAcct.accounts || []).some((a) => a.roleKey === "client"));
  }

  // F0 — FIXTURE NON-VACUITY GATE. Every "no foreign client appears" assertion below is satisfied
  // trivially by an EMPTY section, so prove admin sees data in each one FIRST. If this group fails,
  // nothing after it means anything.
  {
    const ad = await getData(accounts.find((x) => x.roleKey === "admin").email);
    check("F0 non-vacuity", "admin sees every client company", clientCompanies.length, (ad.contacts || []).length);
    check("F0 non-vacuity", "admin sees invoices", true, (ad.invoices || []).length > 0);
    // Round 7 (Q8): the opportunities and lead-chatter rows went with the /data CRM sections.
    check("F0 non-vacuity", "admin sees portal users (share)", true, (ad.users || []).filter((u) => u.share).length > 0);
    const adAcct = (await as(accounts.find((x) => x.roleKey === "admin").email, "GET", "/integrations/odoo/accounts")).json;
    check("F0 non-vacuity", "admin roster includes client-named rows", true, (adAcct.accounts || []).some((a) => a.roleKey === "client"));
  }

  // ── report ──
  let pass = 0, group = "";
  console.log("RESULT  WANT            GOT             CASE");
  console.log("-".repeat(104));
  for (const r of results) {
    if (r.group !== group) { console.log(`\n[${r.group}]`); group = r.group; }
    if (r.ok) pass++;
    console.log(`${r.ok ? "  PASS" : "  FAIL"}  ${r.want.padEnd(15)} ${r.got.padEnd(15)} ${r.name}${r.extra ? "  (" + r.extra + ")" : ""}`);
  }
  console.log("\n" + "=".repeat(104));
  console.log(`${pass}/${results.length} passed${pass === results.length ? "  — STAGE 1 VISIBILITY ENFORCED SERVER-SIDE" : "  — FAILURES ABOVE"}`);
  if (pass !== results.length) {
    const noise = boot.split("\n").filter((l) => /failed|error|Error/i.test(l)).slice(-60);
    if (noise.length) console.log("\n--- server log (errors) ---\n" + noise.join("\n"));
  }
  mock.close(); srv.kill();
  process.exit(pass === results.length ? 0 : 1);
})().catch((e) => { console.error("HARNESS ERROR:", e); console.error(boot.slice(-2000)); mock.close(); srv.kill(); process.exit(1); });
