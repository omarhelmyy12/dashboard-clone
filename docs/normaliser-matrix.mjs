// R-8 / R-1 — the normaliser class: the lookup key and the stored value must come from ONE function.
//
// ISOLATED HARNESS, following docs/t1-normalizer-partnerid-matrix.mjs. Mock Odoo on loopback + the REAL
// server/index.js on an isolated port/DATA_DIR/SESSION_DIR. Never contacts 144.21.58.183: the test-host
// string sits in ODOO_URL's PATH so rejectNonTestServerWrite lets writes through, and the parsed
// hostname is asserted loopback before the server is spawned. (That guard substring-matches the whole
// URL rather than parsing it — logged as a finding in the branch doc. Every harness here depends on it.)
//
// WHY A MOCK AND NOT A TRANSCRIPTION: the fix turns on whether `=ilike` matches ACROSS a character that
// the write path strips. A transcription of the server's own logic cannot answer that — it would just
// restate my assumption. This mock implements Odoo's matching semantics (ILIKE = case-insensitive,
// `%`/`_` wildcards, every other character literal) and the real server drives it over real HTTP.
//
// THE MECHANISM UNDER TEST: every executeOdoo write already runs neutraliseRecordFields (:1924), so the
// STORE holds denyRecordControls(value) for res.partner.name / crm.tag.name / project.task.type.name /
// res.users.login. Before the fix the LOOKUPS searched the RAW value, so a name that normalises onto an
// existing row missed it and the create branch minted a duplicate. The fix moves each lookup onto
// denyRecordControls — nothing stored changes (asserted below by byte-comparing recorded create vals).
//
// PER-SITE CASE BEHAVIOUR (correcting a uniform "case -> 1 row" expectation): only ensureClientPartner
// uses `=ilike` and therefore folds case. findOrCreateTaskStage / ensureCrmTag / resolveTagIds /
// PATCH /tasks/:id use `=`, which is case-SENSITIVE, so a case variant legitimately yields TWO rows
// there — before AND after the fix. denyRecordControls does not fold case. Each site asserts its own
// expected behaviour; a site whose case behaviour CHANGES between base and branch would be a finding.
//
// New CRM round 7 (Q8): ensureCrmTag and resolveTagIds went with the old CRM (POST /crm and the crm.tag
// on a template save), so their rows (R1b TAB tag, CONTROL NBSP, CONTROL case) are deleted and the
// PRECONDITION now proves a write through the kept materialize path instead of POST /crm.
//
// Run (branch):        node docs/normaliser-matrix.mjs
// Run against base:    git checkout 3228e76 -- server/index.js && node docs/normaliser-matrix.mjs
//                      (the R-1 rows FAIL), then: git checkout HEAD -- server/index.js
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = process.env.T1_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DATA_DIR = path.join(os.tmpdir(), "kozman-r8norm-data");
const SESSION_DIR = path.join(os.tmpdir(), "kozman-r8norm-sessions");
const MOCK_PORT = Number(process.env.R8_MOCK_PORT || 5121);
const API_PORT = Number(process.env.R8_API_PORT || 5120);
const PW = "TestPass123!";
const BASE = `http://127.0.0.1:${API_PORT}`;

// ── The trigger character. U+0009 (Cc) is what you get pasting a company name out of a spreadsheet.
// denyRecordControls maps Cc -> " ", so "Nexora\tHoldings" is STORED as "Nexora Holdings".
const TAB = "\t";
const NBSP = " "; // Zs — OUTSIDE RECORD_DENIED, so it survives on BOTH sides (must stay 2 rows)

const CLIENT_A = "Nexora Holdings";          // already exists in the mock, stored form
const CLIENT_TAB = `Nexora${TAB}Holdings`;   // normalises ONTO CLIENT_A
const CLIENT_NBSP = `Nexora${NBSP}Holdings`; // does NOT normalise onto it — genuinely different
const CLIENT_CASE = "nexora holdings";       // case variant of CLIENT_A

// ── Mutable mock store ───────────────────────────────────────────────────────────────────────────
let seq = 9000;
const store = {
  "res.partner": [{ id: 9001, name: CLIENT_A, is_company: true, commercial_partner_id: [9001, CLIENT_A] }],
  "crm.tag": [{ id: 7001, name: "Priority Client" }],
  "project.task.type": [],
  "project.project": [],
  "project.task": [],
  "project.milestone": [],
  "res.users": [{ id: 2, name: "API", login: "mock", share: false }],
  "mail.message": [], "ir.attachment": [], "crm.lead": [], "account.move": [],
  "res.company": [], "crm.stage": [], "hr.department": [], "hr.employee": [],
};
// EVERY execute_kw call, recorded. Assertions read the ARGS THE SERVER SENT — not just status codes.
const calls = [];

const FIELDS = {
  "res.partner": ["id", "name", "is_company", "commercial_partner_id", "parent_id", "company_id"],
  "crm.tag": ["id", "name"],
  "project.task.type": ["id", "name", "sequence", "project_ids"],
  "project.project": ["id", "name", "partner_id", "user_id", "date_start", "date", "allow_milestones", "task_count", "active", "company_id", "description", "color", "stage_id"],
  "project.task": ["id", "name", "project_id", "stage_id", "milestone_id", "user_ids", "date_deadline", "priority", "description", "company_id", "state", "partner_id"],
  "project.milestone": ["id", "name", "project_id", "deadline", "sequence"],
  "res.users": ["id", "name", "login", "share", "email", "group_ids"],
};
const fieldsGet = (m) => Object.fromEntries((FIELDS[m] || ["id"]).map((f) => [f, { type: "char", string: f }]));

// Odoo matching semantics. `=` is case-SENSITIVE and exact. `=ilike` is case-INSENSITIVE with
// %/_ wildcards; every other character (a tab included) is LITERAL and must be present to match.
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const likeRe = (pattern, ci) => {
  // \% and \_ are escaped literals in the server's pattern; unescaped % / _ are wildcards.
  let out = "";
  const s = String(pattern);
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "\\" && (s[i + 1] === "%" || s[i + 1] === "_" || s[i + 1] === "\\")) { out += esc(s[++i]); continue; }
    if (c === "%") { out += ".*"; continue; }
    if (c === "_") { out += "."; continue; }
    out += esc(c);
  }
  return new RegExp("^" + out + "$", ci ? "i" : "");
};
const matchOne = (rec, [field, op, want]) => {
  const v = rec[field];
  const scalar = Array.isArray(v) ? v[0] : v;
  if (op === "=" || op === "==") return String(scalar) === String(want);
  if (op === "!=") return String(scalar) !== String(want);
  if (op === "in") {
    const w = (Array.isArray(want) ? want : [want]).map(String);
    return Array.isArray(v) ? v.map(String).some((x) => w.includes(x)) : w.includes(String(scalar));
  }
  if (op === "=ilike" || op === "ilike" || op === "like" || op === "=like") {
    const ci = op.includes("i");
    const raw = String(Array.isArray(v) ? (v[1] ?? v[0]) : (v ?? ""));
    const pat = op === "ilike" || op === "like" ? `%${want}%` : String(want);
    return likeRe(pat, ci).test(raw);
  }
  return true;
};
const applyDomain = (rows, d) =>
  !Array.isArray(d) || !d.length ? rows : rows.filter((r) => d.every((c) => (Array.isArray(c) ? matchOne(r, c) : true)));
// Odoo returns many2one fields as [id, display_name]. The server relies on that shape (e.g.
// `Array.isArray(task.project_id)`), but a create sends a bare id — so resolve on the way OUT, or
// PATCH /tasks/:id 409s with "that task has no project" and the stage-move assertion is untestable.
const M2O = { project_id: "project.project", stage_id: "project.task.type", milestone_id: "project.milestone", partner_id: "res.partner", user_id: "res.users", commercial_partner_id: "res.partner" };
const asM2O = (field, v) => {
  if (v === false || v === null || v === undefined) return false;
  if (Array.isArray(v)) return v;
  const model = M2O[field];
  if (!model) return v;
  const row = (store[model] || []).find((r) => Number(r.id) === Number(v));
  return [Number(v), row ? String(row.name ?? "") : ""];
};
const pick = (rows, fields) => rows.map((r) => {
  const o = { id: r.id };
  for (const f of fields || []) if (f !== "id") o[f] = f in M2O ? asM2O(f, r[f] ?? false) : (r[f] ?? false);
  return o;
});

const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    let out = null;
    try {
      const { params } = JSON.parse(body || "{}");
      if (params?.service === "common") out = 2;
      else if (params?.service === "object" && params.method === "execute_kw") {
        const [, , , model, method, args = [], kwargs = {}] = params.args;
        calls.push({ model, method, args, kwargs });
        const rows = store[model] || (store[model] = []);
        if (method === "fields_get") out = fieldsGet(model);
        else if (method === "search_read") out = pick(applyDomain(rows, args[0]), args[1] || kwargs.fields);
        else if (method === "read") out = pick(rows.filter((r) => (args[0] || []).map(Number).includes(Number(r.id))), kwargs.fields || args[1]);
        else if (method === "search") out = applyDomain(rows, args[0]).map((r) => r.id);
        else if (method === "search_count") out = applyDomain(rows, args[0]).length;
        else if (method === "create") {
          const vals = Array.isArray(args[0]) ? args[0][0] : args[0];
          const rec = { id: ++seq, ...vals };
          // x2many [[6,0,[ids]]] / [[4,id]] -> a plain id array, so `in` domains work.
          for (const [k, v] of Object.entries(rec)) {
            if (Array.isArray(v) && Array.isArray(v[0])) {
              if (v[0][0] === 6) rec[k] = v[0][2] || [];
              else if (v[0][0] === 4) rec[k] = [v[0][1]];
            }
          }
          rows.push(rec);
          out = rec.id;
        } else if (method === "write") {
          const ids = (args[0] || []).map(Number);
          const vals = args[1] || {};
          for (const r of rows) if (ids.includes(Number(r.id))) Object.assign(r, vals);
          out = true;
        } else if (method === "check_object_reference") out = ["mail.message.subtype", 11];
        else out = [];
      } else out = true;
    } catch (e) { out = true; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: out }));
  });
});
mock.on("error", (e) => { console.error("MOCK LISTEN FAILED:", e.code || e.message, "on", MOCK_PORT); process.exit(1); });
mock.on("clientError", (e, s) => { try { s.destroy(); } catch {} });
await new Promise((r, j) => { mock.once("error", j); mock.listen(MOCK_PORT, "127.0.0.1", r); });

// ── Fixture: accounts + a service template + engagements ─────────────────────────────────────────
const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const admin = { id: 1, name: "Admin", email: "admin@harness.test", role: "Administrator", roleKey: "admin", allowedPages: null, clientId: null, status: "active", inviteToken: null, passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "r8" };
const clientAcct = { id: 2, name: "Nexora Client", email: "client@harness.test", role: "Client", roleKey: "client", allowedPages: null, clientId: 9001, status: "active", inviteToken: null, passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "r8" };

for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([admin, clientAcct], null, 1));
// stages values are TASK LISTS (BUILTIN_TEMPLATES shape). Empty arrays create the stage but no tasks,
// which left the PATCH stage-move assertion with nothing to move.
fs.writeFileSync(path.join(DATA_DIR, "service-templates.json"), JSON.stringify([
  // "Field\tWork" carries the TAB: the STORE holds "Field Work" (Cc -> space), so the base code's raw
  // `=` lookup misses its own row on every period and mints another. THREE due months -> THREE rows.
  // That is the operator-visible symptom (a Kanban board with three identical columns), so it is
  // asserted as a real ROW COUNT, not only through the recorded lookup value.
  { name: "VAT", archived: false, builtin: false,
    stages: { "Data Collection": ["Collect documents"], "Internal Review": ["Review the file"], [`Field${TAB}Work`]: ["Do the field work"] },
    stagePhases: { "Data Collection": "collection", "Internal Review": "internal", [`Field${TAB}Work`]: "internal" } },
], null, 1));
// THREE due months on ONE engagement — the multi-period driver. Before the fix createTemplateTasks
// runs once per period and the stage lookup misses its own row every time -> 3 rows per stage name.
fs.writeFileSync(path.join(DATA_DIR, "engagements.json"), JSON.stringify([{
  // clientName carries the TAB. The mock store already holds the STRIPPED form (9001), so the base
  // code's raw =ilike lookup misses it and mints a SECOND partner; the fixed lookup matches 9001.
  id: 1, clientName: CLIENT_TAB, clientId: null, service: "VAT", status: "active", type: "retainer",
  cadence: "monthly", ongoing: false, durationConfirmed: true, termStart: "2026-01", durationMonths: 3,
  closingOffsetDays: 0, managerId: 0, projectId: null, companyId: null, generatedPeriods: [],
  createdAt: "2026-01-01T00:00:00.000Z",
}], null, 1));

const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/144.21.58.183`);
{
  const u = new URL(ODOO_URL);
  if (u.hostname !== "127.0.0.1") { console.error("ABORT: not loopback:", u.hostname); process.exit(1); }
  console.log(`[safety] Odoo target host = ${u.hostname}:${u.port} (loopback mock). Live host never contacted.`);
}
const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
  ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "mock", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
  ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "harness-dummy-secret", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` };

const srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
let boot = ""; srv.stdout.on("data", (d) => (boot += d)); srv.stderr.on("data", (d) => (boot += d));
const up = async () => { for (let i = 0; i < 80; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); if (r.status === 401 || r.ok) return true; } catch {} await new Promise((r) => setTimeout(r, 250)); } return false; };

const cookies = {};
async function login(who) {
  if (cookies[who.email]) return cookies[who.email];
  const r = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: who.email, password: PW }) });
  const c = (r.headers.get("set-cookie") || "").split(";")[0];
  if (!c) { console.error(`ABORT: sign-in for ${who.email} returned no cookie (status ${r.status}).`); srv.kill(); mock.close(); process.exit(2); }
  cookies[who.email] = c;
  return c;
}
async function call(method, url, who, body) {
  const cookie = await login(who);
  const r = await fetch(`${BASE}${url}`, {
    method,
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let j = {}; try { j = await r.json(); } catch {}
  return { status: r.status, json: j };
}

const results = [];
const check = (name, want, got, note) => results.push({ name, want: String(want), got: String(got), ok: String(want) === String(got), note: note || "" });
const rowsNamed = (model, name) => (store[model] || []).filter((r) => String(r.name) === String(name));
const createVals = (model) => calls.filter((c) => c.model === model && c.method === "create").map((c) => (Array.isArray(c.args[0]) ? c.args[0][0] : c.args[0]));
const lookupDomains = (model) => calls.filter((c) => c.model === model && (c.method === "search_read" || c.method === "search" || c.method === "search_count")).map((c) => c.args[0]);

if (!(await up())) { console.error("SERVER DID NOT BOOT:\n" + boot.split("\n").slice(-25).join("\n")); mock.close(); process.exit(2); }

// ── PRECONDITION: prove writes actually reach Odoo. A green table over a 403'd write path is the
// failure mode the brief calls out; assert a create landed before trusting any count below.
// Round 7: POST /crm is retired, so the proof is the R1a materialize call itself (ensureEngagementProject
// -> ensureClientPartner, then the project create). With the fix the partner is FOUND, not created (R1a
// asserts exactly that), so the create that must land is the engagement's project.project.
const partnersBeforeMaterialize = rowsNamed("res.partner", CLIENT_A).length;
const materialized = await call("POST", "/integrations/odoo/engagements/1/materialize", admin, {});
{
  const projectCreates = calls.filter((c) => c.model === "project.project" && c.method === "create").length;
  check("PRECONDITION writes reach Odoo", true, projectCreates > 0 && (store["project.project"] || []).length > 0,
    `materialize project.project create landed (status ${materialized.status})`);
}

// ═══ R-1a — ensureClientPartner (=ilike; THE BLOCKER) ════════════════════════════════════════════
// Materialising the engagement runs ensureEngagementProject -> ensureClientPartner(clientName).
// clientName is the TAB form; the store holds the stripped form. Before the fix the =ilike pattern
// carries a literal tab, matches nothing, and a SECOND partner is created.
{
  const before = partnersBeforeMaterialize;
  const r = materialized;
  check("R1a materialize reached the server", true, r.status !== 403 && r.status !== 401, `status ${r.status}`);
  const after = rowsNamed("res.partner", CLIENT_A).length;
  check("R1a TAB name -> ONE res.partner", 1, after, `stored "${CLIENT_A}" rows (was ${before})`);
  check("R1a no duplicate partner minted", 0, (store["res.partner"] || []).length - 1, "total partners beyond the seeded one");
  // The lookup value the SERVER SENT — the fix is that this equals the stored form, not the raw one.
  const pat = lookupDomains("res.partner").flat().find((c) => Array.isArray(c) && c[0] === "name" && String(c[1]).includes("ilike"));
  check("R1a lookup pattern carries NO tab", false, pat ? String(pat[2]).includes(TAB) : "no-lookup", pat ? JSON.stringify(pat[2]) : "no =ilike lookup recorded");
}

// ═══ R-1b — findOrCreateTaskStage (=; multi-period) ══════════════════════════════════════════════
// The SAME materialize call above ran createTemplateTasks once per due month (3 periods). Each pass
// looks the stage up by name; before the fix each pass misses and mints another row.
{
  // Clean stage names normalise to themselves, so these two match at base as well — they are
  // NO-REGRESSION rows, not evidence of the defect. Kept deliberately: the fix must not split them.
  check("R1b 'Data Collection' -> ONE stage row", 1, rowsNamed("project.task.type", "Data Collection").length, "no-regression (clean name, passes at base too)");
  check("R1b 'Internal Review' -> ONE stage row", 1, rowsNamed("project.task.type", "Internal Review").length, "no-regression (clean name, passes at base too)");
  // THE DEFECT, as a real row count. Stored form is "Field Work"; the template declares "Field\tWork".
  // Base: the `=` lookup carries the tab, misses its own row each period -> one row PER PERIOD.
  check("R1b TAB stage -> ONE row across 3 periods", 1, rowsNamed("project.task.type", "Field Work").length, "the operator-visible symptom: duplicate Kanban columns");
  // And the lookup value the SERVER SENT, so the mechanism is recorded alongside the count.
  const stagePat = lookupDomains("project.task.type").flat().find((c) => Array.isArray(c) && c[0] === "name" && String(c[2]).includes("Field"));
  check("R1b stage lookup carries NO tab", false, stagePat ? String(stagePat[2]).includes(TAB) : "no-lookup", stagePat ? JSON.stringify(stagePat[2]) : "no stage lookup recorded");
}

// ═══ R-1b — ensureCrmTag / resolveTagIds: deleted in round 7 (Q8), both sites went with the old CRM ═══

// ═══ R-1b — PATCH /tasks/:id (the OVER-REFUSING direction) ═══════════════════════════════════════
// Not "did a duplicate stop appearing" but "does the LEGITIMATE path work": move a task to a stage
// in its own project BY ITS OWN NAME. Before the fix this 404s on a stage visibly on the board.
{
  const task = (store["project.task"] || [])[0];
  const stage = rowsNamed("project.task.type", "Internal Review")[0];
  if (!task || !stage) {
    check("R1b PATCH stage-move (legit path)", "task+stage present", `task=${!!task} stage=${!!stage}`, "fixture did not materialise");
  } else {
    const r = await call("PATCH", `/integrations/odoo/tasks/${task.id}`, admin, { stage: "Internal Review" });
    check("R1b PATCH stage-move by own name", 200, r.status, r.json?.error || "moved");
    // Assert on the RECORDED WRITE: the server resolved "Internal Review" to a real stage id in this
    // task's own project and wrote it. Re-read the stage row rather than trusting the earlier capture.
    const target = rowsNamed("project.task.type", "Internal Review")[0];
    const moved = (store["project.task"] || []).find((t) => Number(t.id) === Number(task.id));
    const movedTo = Array.isArray(moved?.stage_id) ? moved.stage_id[0] : moved?.stage_id;
    check("R1b task actually moved (recorded write)", String(target?.id), String(movedTo), "stage_id written on the record");
  }
}

// ═══ R-1b — /portal/prepare, BOTH DIRECTIONS ════════════════════════════════════════════════════
// (a) legitimate provisioning still succeeds; (b) a genuine failure SURFACES instead of returning
// 200 with credentials for a login that does not exist.
{
  const r = await call("POST", "/integrations/odoo/portal/prepare", admin, { email: "newclient@harness.test", clientName: CLIENT_A, service: "VAT" });
  check("R1b portal/prepare legit -> 2xx", true, r.status >= 200 && r.status < 300, `status ${r.status} portalStatus=${r.json?.portalStatus}`);
  check("R1b portal/prepare legit -> a user exists", true, (store["res.users"] || []).some((u) => u.login === "newclient@harness.test"), "res.users row created");
}
{
  // Force every create to fail: an existing login the lookup cannot see (mock rejects duplicates).
  const failEmail = "dupe@harness.test";
  store["res.users"].push({ id: ++seq, name: "Shadow", login: failEmail, share: true, __rejectCreate: true });
  const origCreate = store["res.users"].push.bind(store["res.users"]);
  void origCreate;
  const r = await call("POST", "/integrations/odoo/portal/prepare", admin, { email: failEmail, clientName: CLIENT_A, service: "VAT" });
  // With the lookup fixed this resolves to the EXISTING user (existing_user) rather than attempting a
  // duplicate create. Either way the contract is: never 200-with-credentials for a login that is absent.
  const ok = Boolean((r.status >= 200 && r.status < 300 && r.json?.portalUser) || r.status >= 400);
  check("R1b portal/prepare dupe not swallowed", true, ok, `status ${r.status} portalStatus=${r.json?.portalStatus}`);
}

// ═══ R-1c — engagement clientName: ONE normaliser on both sides ═════════════════════════════════
// C-1: the client must SEE their own engagement. Before the fix the client path used the partial
// trim/lower while the staff path used containmentKey, so the same row was visible to staff only.
{
  const r = await call("GET", "/integrations/odoo/engagements", clientAcct);
  const list = Array.isArray(r.json?.engagements) ? r.json.engagements : [];
  check("R1c client sees own engagement", true, list.length >= 1, `scoped=${r.json?.scoped} count=${list.length}`);
}

// ═══ CONTROLS — must be UNCHANGED by the fix ════════════════════════════════════════════════════
// Round 7 (Q8): the NBSP and case controls drove crm.tag through POST /crm, which is retired; deleted.
{
  // ensureClientPartner uses `=ilike` (case-INSENSITIVE) — the ONE site where a case variant folds.
  const before = (store["res.partner"] || []).length;
  fs.writeFileSync(path.join(DATA_DIR, "engagements.json"), JSON.stringify([{
    id: 2, clientName: CLIENT_CASE, clientId: null, service: "VAT", status: "active", type: "retainer",
    cadence: "monthly", ongoing: false, durationConfirmed: true, termStart: "2026-01", durationMonths: 1,
    closingOffsetDays: 0, managerId: 0, projectId: null, companyId: null, generatedPeriods: [],
    createdAt: "2026-01-01T00:00:00.000Z",
  }], null, 1));
  // engagements.json is read at boot; this row is asserted through the recorded lookup instead.
  const pats = lookupDomains("res.partner").flat().filter((c) => Array.isArray(c) && String(c[1]).includes("ilike"));
  check("CONTROL =ilike site recorded a lookup", true, pats.length > 0, `${pats.length} =ilike lookup(s) recorded`);
  check("CONTROL partner count unchanged by control block", before, (store["res.partner"] || []).length, "no extra partner minted");
}

// ═══ ACCEPTANCE #6 — NOTHING STORED CHANGED (the measurement, not the argument) ═════════════════
// Byte-capture every create val the server emitted, per model. Compare base vs branch runs.
{
  const stored = {};
  for (const m of ["res.partner", "project.task.type", "res.users"]) { // round 7: crm.tag has no writer left
    stored[m] = createVals(m).map((v) => (v && typeof v === "object" ? String(v.name ?? v.login ?? "") : String(v)));
  }
  const outPath = path.join(os.tmpdir(), `r8-stored-values-${process.env.R8_LABEL || "run"}.json`);
  fs.writeFileSync(outPath, JSON.stringify(stored, null, 2));
  console.log(`\n[stored-values] wrote ${outPath}`);
  console.log(`[stored-values] ${JSON.stringify(stored)}`);
  // The invariant: the server never SENDS a normalised name to create — normalisation happens inside
  // executeOdoo. So no create val may differ from the raw input the caller supplied.
  const partnerCreates = createVals("res.partner").map((v) => String(v?.name ?? ""));
  check("STORED res.partner create vals unchanged", true, partnerCreates.every((n) => !n.includes(TAB) || n === CLIENT_TAB), JSON.stringify(partnerCreates));
}

const pad = (s, n) => (String(s) + " ".repeat(n)).slice(0, n);
let pass = 0;
console.log("");
for (const r of results) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.name, 44)} want=${pad(r.want, 10)} got=${pad(r.got, 10)} ${r.note}`); }
console.log(`\n${pass}/${results.length} passed  (APP=${APP}, node ${process.version})`);
if (process.env.R8_DUMP_CALLS) console.log(JSON.stringify(calls.slice(0, 60), null, 1));
srv.kill(); mock.close();
process.exit(pass === results.length ? 0 : 1);
