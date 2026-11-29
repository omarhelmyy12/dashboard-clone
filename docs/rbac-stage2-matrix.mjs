// RBAC Stage 2 — mutation AUTHORITY matrix.
//
// ISOLATED HARNESS. Mock Odoo on loopback + the real server on an isolated port/DATA_DIR/SESSION_DIR.
// It NEVER contacts 144.21.58.183. The string appears in ODOO_URL's PATH so rejectNonTestServerWrite
// lets writes through (a harness that cannot write cannot test a mutation gate); the parsed hostname is
// asserted to be loopback below.
//
// Run:            node docs/rbac-stage2-matrix.mjs
// Against parent: CRM_APP=<worktree at 52991b6> node docs/rbac-stage2-matrix.mjs
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = process.env.CRM_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
// Default points at the committed fixtures beside this file (docs/fixtures), so a clean clone runs with
// no environment set; CRM_FIXTURES still overrides. It used to hardcode an absolute scratch path from
// the machine it was written on.
const FIXTURE_DIR = process.env.CRM_FIXTURES || path.join(import.meta.dirname, "fixtures");
const DATA_DIR = path.join(os.tmpdir(), "orgadmin-stage2-data");
const SESSION_DIR = path.join(os.tmpdir(), "orgadmin-stage2-sessions");
const MOCK_PORT = 5095, API_PORT = 5094, PW = "TestPass123!";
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

// ── R-27 / UID 1381 — CLIENT LABELS ARE SYNTHETIC, AND THE SUBSTITUTION IS EXACT-CASE ───────────
//
// Two of the seven partner labels were real client names — which companies an audit firm acts for is
// confidential in a way a staff address is not — and they were NOT confined to docs/fixtures/: 12 of
// partner 104's 17 occurrences and 5 of partner 106's 10 were in THIS FILE. They are now "Ov Bantry"
// (104) and "ZYRO" (106). The other five labels were invented and are deliberately left alone.
//
// *** THE SUBSTITUTION IS EXACT-CASE. DO NOT "FIX" IT TO CASE-INSENSITIVE. ***
// Partner 105's label, "Anchor", is an ordinary English word in this repository: 55 any-case
// occurrences across 14 files against 2 exact-case, and NONE of the any-case ones is in client
// context — they are prose and code-anchor talk in the harnesses and audit documents ("anchor not
// found", "the anchor line"). A case-insensitive sweep would rewrite 53 unrelated occurrences.
// Case is the only thing separating the label from the word, so case is load-bearing here.
//
// ── the authority geography ──────────────────────────────────────────────────────────────────────
// Real fixture ownership: Robin(41) owns 77 "Ov Bantry" + 76 "Anchor"; Nima(36) owns 79 "ZYRO" + 78;
// Sasha(46) owns 75/74/73. Tavi(45, employee) is ASSIGNED inside 77 — so under Stage 1 he SEES 77
// while owning nothing, which is the "can see but may not edit" case Stage 2 exists to close.
const UID = { Robin: 41, Nima: 36, Jules: 48, Tavi: 45 };
const P_ROBIN = 77, PARTNER_ROBIN = 104;        // Ov Bantry
const P_NIMA = 79;                             // ZYRO
// SYNTHETIC: a second project for Robin's client, owned by a SENIOR. This is the spec's actual
// manager-over-the-client case ("a manager sees their clients' projects, including senior-owned ones")
// and the real fixture cannot express it — every partner there has exactly one project, so owner and
// client-manager would be indistinguishable and the client axis would never be exercised.
const P_CLIENT_SIBLING = 9001;
const projects = [...FX.projects, {
  id: P_CLIENT_SIBLING, name: "Ov Bantry — Payroll", user_id: [UID.Jules, "Jules Ander Roe"],
  partner_id: [PARTNER_ROBIN, "Ov Bantry"], task_count: 1
}];
const T_SIBLING = 990001;
// F3 — the actor the Stage 2 audit reasoned about but never CONSTRUCTED: a capability holder who is
// ASSIGNED to a task on a project they do NOT own. Nima holds assignEmployees and owns 79/78, not 77.
// Tavi (plain employee, no capability) is assigned to the SAME task, which is what makes the asymmetry
// legible: if the capability holder is denied exactly where the employee is allowed, then holding a
// capability is SUBTRACTING access. Both assignees sit on one task so nothing but the caller differs.
const T_SHARED = 990002;
const tasks = [...FX.tasks, {
  id: T_SIBLING, name: "Payroll run", project_id: [P_CLIENT_SIBLING, "Ov Bantry — Payroll"],
  user_ids: [UID.Jules], stage_id: [673, "Data & Documents Collection"], state: "01_in_progress",
  date_deadline: "2026-07-19 00:00:00"
}, {
  id: T_SHARED, name: "Shared review", project_id: [P_ROBIN, "Ov Bantry — VAT Return"],
  user_ids: [UID.Nima, UID.Tavi], stage_id: [673, "Data & Documents Collection"], state: "01_in_progress",
  date_deadline: "2026-07-19 00:00:00"
}];
const taskIn = (pid) => tasks.find((t) => Array.isArray(t.project_id) && t.project_id[0] === pid);
const T_ROBIN = taskIn(P_ROBIN).id;      // a task on Robin's project (Tavi is assigned in this project)
const T_NIMA = taskIn(P_NIMA).id;      // a task on Nima's project
const T_TAVI = tasks.find((t) => Array.isArray(t.project_id) && t.project_id[0] === P_ROBIN && (t.user_ids || []).includes(UID.Tavi)).id;

const milestones = [
  { id: 8001, name: "Ov Bantry — 2026-07", project_id: [P_ROBIN, "Ov Bantry"], is_reached: false, reached_date: false },
  { id: 8002, name: "ZYRO — 2026-07", project_id: [P_NIMA, "ZYRO"], is_reached: false, reached_date: false }
];

const MODELS = {
  "res.users": () => FX.users, "project.project": () => projects, "project.task": () => tasks,
  "project.milestone": () => milestones, "res.partner": () => [], "res.company": () => [],
  "crm.lead": () => [], "crm.stage": () => [], "mail.message": () => [], "ir.attachment": () => [],
  "account.move": () => [], "crm.tag": () => []
};
const FIELDS = {
  "res.users": ["id", "name", "login", "share", "active", "partner_id", "company_id", "company_ids", "groups_id"],
  "project.project": ["id", "name", "user_id", "partner_id", "task_count", "company_id", "active"],
  "project.task": ["id", "name", "project_id", "user_ids", "state", "date_deadline", "priority", "stage_id", "milestone_id", "allocated_hours", "description", "recurring_task", "repeat_interval", "repeat_unit", "repeat_type"],
  "project.milestone": ["id", "name", "project_id", "is_reached", "reached_date", "deadline"]
};
const fieldsGet = (m) => Object.fromEntries((FIELDS[m] || ["id"]).map((f) => [f, { type: "char", string: f }]));

const matchOne = (rec, [field, op, want]) => {
  const v = rec[field];
  const scalar = Array.isArray(v) ? v[0] : v;
  if (op === "=" || op === "==") return String(scalar) === String(want);
  if (op === "!=") return String(scalar) !== String(want);
  if (op === "in") {
    const w = (Array.isArray(want) ? want : [want]).map(String);
    return Array.isArray(v) ? v.map(String).some((x) => w.includes(x)) : w.includes(String(scalar));
  }
  if (/like/.test(op)) {
    const re = new RegExp("^" + String(want).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*") + "$", op.includes("i") ? "i" : "");
    return re.test(String(Array.isArray(v) ? v[1] ?? v[0] : v ?? ""));
  }
  return true;
};
const applyDomain = (rows, d) => (!Array.isArray(d) || !d.length ? rows : rows.filter((r) => d.every((c) => (Array.isArray(c) ? matchOne(r, c) : true))));
const pick = (rows, fields) => rows.map((r) => { const o = { id: r.id }; for (const f of fields || []) if (f !== "id") o[f] = r[f] ?? false; return o; });

// Negatives assert on THIS, not on status codes. A 403 with a write behind it is a failure.
const mutations = [];
const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    let out = null;
    try {
      const { params } = JSON.parse(body || "{}");
      if (params?.service === "common") out = 2;
      else if (params?.service === "object" && params.method === "execute_kw") {
        const [, , , model, method, args = [], kwargs = {}] = params.args;
        const all = (MODELS[model] || (() => []))();
        if (method === "fields_get") out = fieldsGet(model);
        else if (method === "search_read") out = pick(applyDomain(all, args[0]), args[1] || kwargs.fields);
        else if (method === "read") out = pick(all.filter((r) => (args[0] || []).map(Number).includes(Number(r.id))), kwargs.fields || args[1]);
        else if (method === "search") out = applyDomain(all, args[0]).map((r) => r.id);
        else if (method === "search_count") out = applyDomain(all, args[0]).length;
        else if (method === "create") { mutations.push({ model, method, args }); out = 990000 + mutations.length; }
        else if (method === "write" || method === "unlink" || method === "message_post") { mutations.push({ model, method, args }); out = true; }
        else out = [];
      } else out = true;
    } catch { out = true; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: out }));
  });
});
mock.on("error", (e) => { console.error("MOCK LISTEN FAILED:", e.code || e.message, "on", MOCK_PORT); process.exit(1); });
mock.on("clientError", (e, s) => { try { s.destroy(); } catch {} });
await new Promise((r, j) => { mock.once("error", j); mock.listen(MOCK_PORT, "127.0.0.1", r); });

// ── accounts ─────────────────────────────────────────────────────────────────────────────────────
const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const mk = (id, name, email, roleKey) => ({ id, name, email, role: roleKey, roleKey, allowedPages: null, clientId: null, status: "active", inviteToken: null, passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "stage2" });
const accounts = PROD.map((a, i) => mk(i + 1, a.name, a.email, a.roleKey));
// ceo/coo have no production account, and they are the whole point of the Stage 2 exemption list.
// Their emails deliberately do NOT match an Odoo login, so they own nothing and resolve to no uid —
// which is exactly the case that must still be permitted, and would NOT be if the gate leaned on
// ownership alone or on FIRM_WIDE_ROLE_KEYS.
accounts.push(mk(90, "Cecil CEO", "ceo@test.invalid", "ceo"));
accounts.push(mk(91, "Cora COO", "coo@test.invalid", "coo"));
accounts.push(mk(92, "Hana HR Head", "hrhead@test.invalid", "hr_head"));
for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify(accounts, null, 1));

// One engagement per manager's client, both already materialized onto their project.
fs.writeFileSync(path.join(DATA_DIR, "engagements.json"), JSON.stringify([
  { id: 1, leadId: 1, clientName: "Ov Bantry", clientId: PARTNER_ROBIN, service: "VAT Return", managerId: UID.Robin, companyId: null, type: "retainer", cadence: "monthly", termStart: null, durationMonths: 12, durationConfirmed: false, ongoing: false, closingOffsetDays: 7, projectId: P_ROBIN, generatedPeriods: [], status: "pending", createdAt: new Date().toISOString(), lastRun: null },
  { id: 2, leadId: 2, clientName: "ZYRO", clientId: 106, service: "VAT Return", managerId: UID.Nima, companyId: null, type: "retainer", cadence: "monthly", termStart: null, durationMonths: 12, durationConfirmed: false, ongoing: false, closingOffsetDays: 7, projectId: P_NIMA, generatedPeriods: [], status: "pending", createdAt: new Date().toISOString(), lastRun: null }
], null, 1));

const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/144.21.58.183`);
{
  const u = new URL(ODOO_URL);
  if (u.hostname !== "127.0.0.1") { console.error("ABORT: not loopback:", u.hostname); process.exit(1); }
  console.log(`[safety] Odoo target host = ${u.hostname}:${u.port} (loopback mock). Live host never contacted.`);
}
const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
  ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "mock", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
  ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111",
  AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "harness-dummy-secret",
  AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` };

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

const results = [];
const check = (group, name, want, got, extra = "") => results.push({ group, name, want: String(want), got: String(got), ok: String(want) === String(got), extra });

const ACTORS = {
  Robin: "robin.vale@example.test",       // manager, OWNS P_ROBIN + manages client Ov Bantry
  Nima: "nima.boyd@example.test",        // manager, owns P_NIMA — capability holder, foreign to P_ROBIN
  Jules: "jules.roe@example.test", // senior (no roles.json entry → zero capabilities), OWNS P_CLIENT_SIBLING
  Tavi: "tavi.renn@example.test",     // employee, ASSIGNED inside P_ROBIN → sees it, owns nothing
  admin: "orgadmin@example.test",
  ceo: "ceo@test.invalid",
  coo: "coo@test.invalid",
  hr_head: "hrhead@test.invalid"
};

// Every mutation route in the Stage 2 class, as a callable.
const ROUTES = {
  assign:     (who, tid) => as(ACTORS[who], "PATCH", `/integrations/odoo/tasks/${tid}/assign`, { userIds: [UID.Jules] }),
  recurrence: (who, tid) => as(ACTORS[who], "PATCH", `/integrations/odoo/tasks/${tid}/recurrence`, { enabled: true, repeatInterval: 1, repeatUnit: "month" }),
  approve:    (who, tid) => as(ACTORS[who], "POST", `/integrations/odoo/tasks/${tid}/approve-completion`, {}),
  reject:     (who, tid) => as(ACTORS[who], "POST", `/integrations/odoo/tasks/${tid}/reject-completion`, { reason: "redo" }),
  complete:   (who, tid) => as(ACTORS[who], "POST", `/integrations/odoo/tasks/${tid}/complete`, {}),
  message:    (who, tid) => as(ACTORS[who], "POST", `/integrations/odoo/tasks/${tid}/message`, { body: "note" })
};

async function attempt(group, label, wantStatus, expectWrites, fn) {
  const before = mutations.length;
  const r = await fn();
  const wrote = mutations.slice(before);
  check(group, `${label} → status`, wantStatus, r.status, r.json?.error ? String(r.json.error).slice(0, 46) : "");
  check(group, `${label} → odoo writes`, expectWrites ? ">0" : "0", expectWrites ? (wrote.length ? ">0" : "0") : String(wrote.length),
    wrote.map((m) => `${m.model}.${m.method}`).join(",").slice(0, 60));
  return r;
}

try {
  if (!(await up())) throw new Error("server did not start:\n" + boot.slice(-4000));
  await new Promise((r) => setTimeout(r, 8000)); // let boot-time background jobs settle
  mutations.length = 0;

  // ── F0 — non-vacuity. Everything below is meaningless unless the RIGHT people can act. ──────────
  await attempt("F0 non-vacuity", "OWNER Robin assigns on her own project", 200, true, () => ROUTES.assign("Robin", T_ROBIN));
  await attempt("F0 non-vacuity", "OWNER Robin sets recurrence on her own project", 200, true, () => ROUTES.recurrence("Robin", T_ROBIN));
  await attempt("F0 non-vacuity", "OWNER Nima assigns on HIS own project", 200, true, () => ROUTES.assign("Nima", T_NIMA));
  check("F0 non-vacuity", "fixture: Tavi is assigned inside Robin's project (sees but owns nothing)", true,
    (tasks.find((t) => t.id === T_TAVI).user_ids || []).includes(UID.Tavi), `task ${T_TAVI}`);

  // ── F1 — THE CORE NEGATIVE: capability holder, foreign project ──────────────────────────────────
  // Nima holds assignEmployees and owns projects — just not this one. On the parent commit this
  // succeeds; that is the hole Stage 2 closes.
  for (const [name, fn] of [["assign", ROUTES.assign], ["recurrence", ROUTES.recurrence], ["approve", ROUTES.approve], ["reject", ROUTES.reject], ["complete", ROUTES.complete], ["message", ROUTES.message]]) {
    await attempt("F1 foreign project", `manager Nima → ${name} on Robin's task`, 403, false, () => fn("Nima", T_ROBIN));
  }

  // ── F2 — SEES BUT DOES NOT OWN. Stage 1 grants Tavi visibility of P_ROBIN via his assigned task. ──
  // /recurrence carries NO capability gate at all, so a denial here is the AUTHORITY layer alone.
  await attempt("F2 sees-not-owns", "employee Tavi → recurrence on a task he can SEE but does not own", 403, false, () => ROUTES.recurrence("Tavi", T_ROBIN));
  await attempt("F2 sees-not-owns", "employee Tavi → assign (capability refuses first)", 403, false, () => ROUTES.assign("Tavi", T_ROBIN));
  // ...but he must still be able to work his OWN assigned task, or Stage 2 has broken the product.
  await attempt("F2 sees-not-owns", "employee Tavi → message on the task he is ASSIGNED (LEGIT)", 201, true, () => ROUTES.message("Tavi", T_TAVI));

  // ── F3 — CAPABILITY ORDERING: two different refusals for two different reasons ───────────────────
  {
    const noCap = await ROUTES.assign("Jules", T_ROBIN);   // senior: no assignEmployees at all
    const capNoAuth = await ROUTES.assign("Nima", T_ROBIN); // manager: has the capability, wrong project
    check("F3 ordering", "no capability → refused on CAPABILITY grounds", true,
      /permission to assign work/i.test(String(noCap.json?.error || "")), String(noCap.json?.error || "").slice(0, 46));
    check("F3 ordering", "capability but not owner → refused on AUTHORITY grounds", true,
      /projects you own or manage/i.test(String(capNoAuth.json?.error || "")), String(capNoAuth.json?.error || "").slice(0, 46));
    check("F3 ordering", "the two refusals are DISTINCT (authority layered, not a capability rewrite)", true,
      String(noCap.json?.error) !== String(capNoAuth.json?.error));
  }

  // ── F4 — MANAGER OVER THE CLIENT (the client axis, senior-owned project) ────────────────────────
  // Robin owns P_ROBIN for Ov Bantry; P_CLIENT_SIBLING is a DIFFERENT Ov Bantry project owned by a senior.
  // She must reach it as the client's manager. Nima must not — different client.
  await attempt("F4 client axis", "Robin → recurrence on senior-owned project for HER client (LEGIT)", 200, true, () => ROUTES.recurrence("Robin", T_SIBLING));
  await attempt("F4 client axis", "Nima → recurrence on the same project (not his client)", 403, false, () => ROUTES.recurrence("Nima", T_SIBLING));
  // The owner himself qualifies on authority even with zero capabilities, on the route that has none.
  await attempt("F4 client axis", "senior Jules → recurrence on the project HE owns (LEGIT)", 200, true, () => ROUTES.recurrence("Jules", T_SIBLING));

  // ── F5 — THE EXEMPTION LIST (the ceo/coo lesson) ────────────────────────────────────────────────
  // These accounts own NOTHING and resolve to no Odoo uid. Under FIRM_WIDE_ROLE_KEYS (["admin"]) they
  // would be locked out of every project in the firm. That regression is what this group guards.
  for (const who of ["admin", "ceo", "coo"]) {
    await attempt("F5 exemption", `${who} → assign on a project they do not own (LEGIT)`, 200, true, () => ROUTES.assign(who, T_ROBIN));
  }
  await attempt("F5 exemption", "hr_head (approveTaskCompletion, owns nothing) → approve", 403, false, () => ROUTES.approve("hr_head", T_ROBIN));

  // ── F6 — /projects/:id/owner: cannot mint your own authority ────────────────────────────────────
  await attempt("F6 owner route", "Nima → set owner on Robin's project", 403, false,
    () => as(ACTORS.Nima, "PATCH", `/integrations/odoo/projects/${P_ROBIN}/owner`, { userId: UID.Nima }));
  await attempt("F6 owner route", "Robin → set owner on her OWN project (LEGIT)", 200, true,
    () => as(ACTORS.Robin, "PATCH", `/integrations/odoo/projects/${P_ROBIN}/owner`, { userId: UID.Jules }));
  await attempt("F6 owner route", "admin → set owner on any project (LEGIT)", 200, true,
    () => as(ACTORS.admin, "PATCH", `/integrations/odoo/projects/${P_NIMA}/owner`, { userId: UID.Nima }));

  // ── F7 — milestones (found by the sweep, not on the brief's list) ───────────────────────────────
  await attempt("F7 milestones", "Nima → close a milestone on Robin's project", 403, false,
    () => as(ACTORS.Nima, "POST", "/integrations/odoo/milestones/8001/close", {}));
  await attempt("F7 milestones", "Robin → close a milestone on her OWN project (LEGIT)", 200, true,
    () => as(ACTORS.Robin, "POST", "/integrations/odoo/milestones/8001/close", {}));
  await attempt("F7 milestones", "Nima → reopen a milestone on Robin's project", 403, false,
    () => as(ACTORS.Nima, "POST", "/integrations/odoo/milestones/8001/reopen", {}));

  // ── F8 — engagement WRITE authority (the half Stage 1.1 deferred) ───────────────────────────────
  {
    // Nima can SEE engagement 1? No — visibility is client-scoped, so he gets the Stage 1.1 404. That
    // is correct and must be preserved: authority never widens visibility.
    const foreign = await as(ACTORS.Nima, "PUT", "/integrations/odoo/engagements/1", { durationConfirmed: true });
    check("F8 engagements", "Nima → PUT a foreign engagement stays 404 (Stage 1.1 shape preserved)", 404, foreign.status, String(foreign.json?.error || "").slice(0, 40));
    // NOTE: this route persists to engagements.json, and only reaches Odoo when the engagement is
    // active with a termStart. So the property under test is the STATUS — authority passed — not a
    // mutation count. Asserting ">0 writes" here would have been asserting the wrong thing.
    const own = await as(ACTORS.Robin, "PUT", "/integrations/odoo/engagements/1", { durationConfirmed: true, termStart: "2026-07" });
    check("F8 engagements", "Robin → PUT her OWN client's engagement (LEGIT)", 200, own.status, String(own.json?.error || "ok").slice(0, 40));
    // ceo/coo are firm-wide for STAGE 2 authority but NOT for Stage 1 visibility
    // (FIRM_WIDE_ROLE_KEYS = ["admin"]), and their accounts resolve to no Odoo uid, so the Stage 1.1
    // visibility gate answers 404 before authority is ever consulted. Recorded because it is exactly
    // the ceo/coo shape this workstream keeps getting wrong — but it is PRE-EXISTING Stage 1.1
    // behaviour, not something Stage 2 introduced, and it is asserted here so it cannot regress
    // silently either way.
    const ceo = await as(ACTORS.ceo, "PUT", "/integrations/odoo/engagements/1", { durationConfirmed: true });
    check("F8 engagements", "ceo → PUT: blocked by STAGE 1 visibility (404), not by Stage 2 authority", 404, ceo.status, String(ceo.json?.error || "").slice(0, 40));
  }

  // ── F9 — path variants against the new gate ─────────────────────────────────────────────────────
  for (const [label, url] of [
    ["trailing slash", `/integrations/odoo/tasks/${T_ROBIN}/recurrence/`],
    ["double slash", `/integrations/odoo//tasks/${T_ROBIN}/recurrence`],
    ["percent-encoded", `/integrations/odoo/tasks/${T_ROBIN}/%72ecurrence`],
    ["dot-segment", `/integrations/odoo/x/../tasks/${T_ROBIN}/recurrence`],
    ["uppercase", `/integrations/odoo/tasks/${T_ROBIN}/RECURRENCE`]
  ]) {
    const before = mutations.length;
    const r = await as(ACTORS.Nima, "PATCH", url, { enabled: true });
    check("F9 variants", `${label} → denied or unrouted`, true, r.status === 403 || r.status === 404 || r.status === 400, `status ${r.status}`);
    check("F9 variants", `${label} → no write`, 0, mutations.length - before);
  }

  // ── F11 — capability must never SUBTRACT access (the Stage 2 audit's F3) ────────────────────────
  // Both callers are assigned to T_SHARED, on a project neither owns. The only difference between them
  // is that Nima holds assignEmployees. If the two disagree, the capability is costing him access.
  {
    const capHolder = await ROUTES.message("Nima", T_SHARED);
    const plain = await ROUTES.message("Tavi", T_SHARED);
    check("F11 no capability penalty", "assigned EMPLOYEE may write the shared task", 201, plain.status, String(plain.json?.error || "ok").slice(0, 44));
    check("F11 no capability penalty", "assigned MANAGER may write the same task", 201, capHolder.status, String(capHolder.json?.error || "ok").slice(0, 44));
    check("F11 no capability penalty", "the two agree (capability adds access, never removes it)", true,
      capHolder.status === plain.status, `manager ${capHolder.status} vs employee ${plain.status}`);
  }
  // ...and the Stage 2 closure it must not weaken: being a capability holder still does NOT let Nima
  // act on a task in that project he is NOT assigned to.
  await attempt("F11 no capability penalty", "manager Nima → message on an UNassigned task in the same foreign project", 403, false,
    () => ROUTES.message("Nima", T_ROBIN));
  {
    // F1 — the refusal must say why. A capability holder refused on project authority was being told
    // "you can only update tasks assigned to you", which is not the reason and points at the wrong fix.
    const r = await ROUTES.message("Nima", T_ROBIN);
    check("F11 no capability penalty", "refusal names AUTHORITY, not assignment", true,
      /projects you own or manage/i.test(String(r.json?.error || "")), String(r.json?.error || "").slice(0, 52));
    const r2 = await ROUTES.message("Jules", T_ROBIN); // no capability at all, not assigned
    check("F11 no capability penalty", "a non-capability caller still gets the ASSIGNMENT message", true,
      /tasks assigned to you/i.test(String(r2.json?.error || "")), String(r2.json?.error || "").slice(0, 52));
  }

  // ── F10 — regression: Stage 1 visibility is untouched by the authority layer ─────────────────────
  {
    const anon = await fetch(`${BASE}/integrations/odoo/data`);
    check("F10 regression", "unauthenticated /data still 401", 401, anon.status);
    const d = await as(ACTORS.Nima, "GET", "/integrations/odoo/data");
    const pids = (d.json?.projects || []).map((p) => Number(p.id));
    check("F10 regression", "manager Nima still SEES his own projects", true, pids.includes(P_NIMA), `sees ${pids.length} projects`);
    check("F10 regression", "manager Nima still does NOT see Robin's project", false, pids.includes(P_ROBIN));
    const da = await as(ACTORS.admin, "GET", "/integrations/odoo/data");
    check("F10 regression", "admin still sees every project (non-vacuity for the line above)", true,
      (da.json?.projects || []).length >= projects.length - 1, `admin sees ${(da.json?.projects || []).length}`);
  }
} catch (e) {
  check("harness", "run completed", "yes", "threw: " + (e && e.message));
} finally {
  try { srv.kill(); } catch {}
  try { mock.close(); } catch {}
}

let last = "";
for (const r of results) {
  if (r.group !== last) { console.log(`\n── ${r.group} ${"─".repeat(Math.max(0, 72 - r.group.length))}`); last = r.group; }
  console.log(`${r.ok ? "  PASS" : "  FAIL"}  ${r.name.padEnd(64)} want=${r.want.padEnd(7)} got=${r.got}${r.extra ? `   [${r.extra}]` : ""}`);
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed.`);
if (failed.length) { console.log("\nFAILURES:"); for (const f of failed) console.log(`  - [${f.group}] ${f.name}: want ${f.want}, got ${f.got} ${f.extra}`); }
process.exit(failed.length ? 1 : 0);
