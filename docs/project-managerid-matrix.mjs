// Prerequisite stage — project-level managerId, persisted separately from the owner.
//
// ISOLATED HARNESS. Mock Odoo on loopback + the real server on an isolated port/DATA_DIR/SESSION_DIR.
// NEVER contacts 144.21.58.183 (the literal sits in ODOO_URL's PATH so rejectNonTestServerWrite permits
// writes; the parsed hostname is asserted loopback below).
//
// The mock is STATEFUL for project.project writes — an owner assignment has to actually land, or the
// central question ("does assigning an owner erase the manager?") cannot be asked at all.
//
// Run:            node docs/project-managerid-matrix.mjs
// Against parent: PM_APP=<worktree at 1a5cdfa> node docs/project-managerid-matrix.mjs
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = process.env.PM_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
// Default points at the committed fixtures beside this file (docs/fixtures), so a clean clone runs with
// no environment set; CRM_FIXTURES still overrides. It used to hardcode an absolute scratch path from
// the machine it was written on.
const FIXTURE_DIR = process.env.CRM_FIXTURES || path.join(import.meta.dirname, "fixtures");
const DATA_DIR = path.join(os.tmpdir(), "orgadmin-pmid-data");
const SESSION_DIR = path.join(os.tmpdir(), "orgadmin-pmid-sessions");
const MOCK_PORT = 5093, API_PORT = 5092, PW = "TestPass123!";
const BASE = `http://127.0.0.1:${API_PORT}`;
const PM_FILE = path.join(DATA_DIR, "project-managers.json");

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

const UID = { Robin: 41, Nima: 36, Jules: 48 };
const P_ROBIN = 77, P_NIMA = 79;
// Deep copy: the mock MUTATES these, and the original manager must survive in ORIGINAL_MANAGER below.
let projects = JSON.parse(JSON.stringify(FX.projects));
const ORIGINAL_MANAGER = Object.fromEntries(projects.map((p) => [p.id, Array.isArray(p.user_id) ? p.user_id[0] : null]));

const MODELS = {
  "res.users": () => FX.users, "project.project": () => projects, "project.task": () => FX.tasks,
  "project.milestone": () => [], "res.partner": () => [], "res.company": () => [], "crm.lead": () => [],
  "crm.stage": () => [], "mail.message": () => [], "ir.attachment": () => [], "account.move": () => [], "crm.tag": () => []
};
// A lead whose partner owns P_NIMA, so DELETE /crm/:id's byPartner arm actually finds a project to
// destroy. Without it the cascade deletes nothing and "entries were pruned" would pass or fail for
// reasons unrelated to the pruning code. Round 7: unread since B4 went with DELETE /crm/:id; left inert.
const CASCADE_LEAD = 1000;
MODELS["crm.lead"] = () => [{
  id: CASCADE_LEAD, name: "Cascade Test Deal", partner_id: projects.find((p) => p.id === P_NIMA)?.partner_id || false,
  partner_name: "Cascade", contact_name: "", email_from: "", phone: "", expected_revenue: 0, recurring_revenue: 0,
  stage_id: false, tag_ids: [], user_id: false, description: "", type: "opportunity", active: true,
  lost_reason_id: false, probability: 0, date_deadline: false, company_id: false, create_date: "2026-07-01", write_date: "2026-07-01"
}];
const FIELDS = {
  "res.users": ["id", "name", "login", "share", "active", "partner_id", "company_id", "company_ids", "groups_id"],
  "project.project": ["id", "name", "user_id", "partner_id", "task_count", "company_id", "active", "date_start", "date", "description", "color", "allow_milestones"],
  "project.task": ["id", "name", "project_id", "user_ids", "state", "date_deadline", "priority", "stage_id", "milestone_id", "allocated_hours", "description", "recurring_task", "recurrence_id", "date_last_stage_update", "create_date", "parent_id", "child_ids", "tag_ids", "partner_id", "color", "company_id"]
};
const fieldsGet = (m) => Object.fromEntries((FIELDS[m] || ["id"]).map((f) => [f, { type: "char", string: f }]));
const matchOne = (rec, [field, op, want]) => {
  const v = rec[field]; const scalar = Array.isArray(v) ? v[0] : v;
  if (op === "=" || op === "==") return String(scalar) === String(want);
  if (op === "!=") return String(scalar) !== String(want);
  if (op === "in") { const w = (Array.isArray(want) ? want : [want]).map(String); return Array.isArray(v) ? v.map(String).some((x) => w.includes(x)) : w.includes(String(scalar)); }
  // REQUIRED, not optional: odooUserIdForAccount resolves an account to an Odoo uid with
  // [["login", "=ilike", email]]. Without this branch every uid resolves to null, visibleProjectIds
  // fails closed to an empty set, and every caller sees zero projects — which reads as "scoping works"
  // on the negative assertions while silently gutting the positive ones.
  if (/like/.test(op)) {
    const re = new RegExp("^" + String(want).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*") + "$", op.includes("i") ? "i" : "");
    return re.test(String(Array.isArray(v) ? v[1] ?? v[0] : v ?? ""));
  }
  return true;
};
const applyDomain = (rows, d) => (!Array.isArray(d) || !d.length ? rows : rows.filter((r) => d.every((c) => (Array.isArray(c) ? matchOne(r, c) : true))));
const pick = (rows, fields) => rows.map((r) => { const o = { id: r.id }; for (const f of fields || []) if (f !== "id") o[f] = r[f] ?? false; return o; });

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
        else if (method === "write" && model === "project.project") {
          // STATEFUL. Without this the owner write is inert and "assigning an owner erases the manager"
          // could never be observed — the assertion would pass on both commits for the wrong reason.
          const ids = (args[0] || []).map(Number); const vals = args[1] || {};
          for (const p of projects) {
            if (!ids.includes(Number(p.id))) continue;
            if ("user_id" in vals) {
              const uid = Number(vals.user_id);
              p.user_id = Number.isFinite(uid) && uid ? [uid, (FX.users.find((u) => u.id === uid) || {}).name || `User ${uid}`] : false;
            }
          }
          out = true;
        } else if (method === "unlink" && model === "project.project") {
          const ids = (args[0] || []).map(Number);
          projects = projects.filter((p) => !ids.includes(Number(p.id)));
          out = true;
        } else if (method === "write" || method === "create" || method === "unlink" || method === "message_post") out = true;
        else out = [];
      } else out = true;
    } catch { out = true; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: out }));
  });
});
mock.on("error", (e) => { console.error("MOCK LISTEN FAILED:", e.code || e.message); process.exit(1); });
mock.on("clientError", (e, s) => { try { s.destroy(); } catch {} });
await new Promise((r, j) => { mock.once("error", j); mock.listen(MOCK_PORT, "127.0.0.1", r); });

// ── fixture stores ───────────────────────────────────────────────────────────────────────────────
const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const mk = (id, name, email, roleKey) => ({ id, name, email, role: roleKey, roleKey, allowedPages: null, clientId: null, status: "active", inviteToken: null, passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "pmid" });
const accounts = PROD.map((a, i) => mk(i + 1, a.name, a.email, a.roleKey));
for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify(accounts, null, 1));

// One materialised engagement per project, managerId = the project's ORIGINAL user_id. This is the
// seed the backfill must use. The expected count is 7 and the harness asserts that number explicitly —
// a backfill that seeds 3 and reports success is the failure this stage has to rule out.
const EXPECTED_SEED = projects.length;
fs.writeFileSync(path.join(DATA_DIR, "engagements.json"), JSON.stringify(projects.map((p, i) => ({
  id: i + 1, leadId: 1000 + i, clientName: Array.isArray(p.partner_id) ? p.partner_id[1] : `Client ${i}`,
  clientId: Array.isArray(p.partner_id) ? p.partner_id[0] : null, service: "VAT Return",
  managerId: ORIGINAL_MANAGER[p.id], companyId: null, type: "retainer", cadence: "monthly",
  termStart: null, durationMonths: 12, durationConfirmed: false, ongoing: false, closingOffsetDays: 7,
  projectId: p.id, generatedPeriods: [], status: "pending", createdAt: new Date().toISOString(), lastRun: null
})), null, 1));
// ...plus one engagement that never materialised (projectId null) and one with a project but no
// managerId, so the skipped/total reporting is exercised rather than asserted on a clean set.
const engs = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "engagements.json"), "utf8"));
engs.push({ id: 900, leadId: 1900, clientName: "Unmaterialised Ltd", clientId: null, service: "VAT Return", managerId: UID.Nima, companyId: null, type: "retainer", cadence: "monthly", termStart: null, durationMonths: 12, durationConfirmed: false, ongoing: false, closingOffsetDays: 7, projectId: null, generatedPeriods: [], status: "pending", createdAt: new Date().toISOString(), lastRun: null });
engs.push({ id: 901, leadId: 1901, clientName: "No Manager Ltd", clientId: null, service: "VAT Return", managerId: null, companyId: null, type: "retainer", cadence: "monthly", termStart: null, durationMonths: 12, durationConfirmed: false, ongoing: false, closingOffsetDays: 7, projectId: 999999, generatedPeriods: [], status: "pending", createdAt: new Date().toISOString(), lastRun: null });
fs.writeFileSync(path.join(DATA_DIR, "engagements.json"), JSON.stringify(engs, null, 1));

const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/144.21.58.183`);
{
  const u = new URL(ODOO_URL);
  if (u.hostname !== "127.0.0.1") { console.error("ABORT: not loopback:", u.hostname); process.exit(1); }
  console.log(`[safety] Odoo target = ${u.hostname}:${u.port} (loopback mock). Live host never contacted.`);
}
const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
  ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "kozmandb", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
  ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111",
  AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "harness-dummy-secret",
  AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` };

let srv = null, boot = "";
const up = async () => { for (let i = 0; i < 80; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); if (r.status === 401 || r.ok) return true; } catch {} await new Promise((r) => setTimeout(r, 250)); } return false; };
async function startServer() {
  boot = "";
  srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
  srv.stdout.on("data", (d) => (boot += d)); srv.stderr.on("data", (d) => (boot += d));
  if (!(await up())) throw new Error("server did not start:\n" + boot.slice(-3000));
}
async function stopServer() { try { srv.kill(); } catch {} await new Promise((r) => setTimeout(r, 700)); }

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
const check = (g, n, want, got, extra = "") => results.push({ g, n, want: String(want), got: String(got), ok: String(want) === String(got), extra });
const readPM = () => { try { return JSON.parse(fs.readFileSync(PM_FILE, "utf8")); } catch { return null; } };
const ACT = { admin: "orgadmin@example.test", Robin: "robin.vale@example.test", Nima: "nima.boyd@example.test" };
const projectRow = async (who, pid) => ((await as(ACT[who], "GET", "/integrations/odoo/data")).json?.projects || []).find((p) => Number(p.id) === pid);

const IS_PARENT = Boolean(process.env.PM_APP);

try {
  await startServer();

  // ── B0 — the backfill reported and landed ───────────────────────────────────────────────────────
  {
    const pm = readPM();
    const seededLine = (boot.match(/\[migration\] seed-project-managers: seeded \d+, skipped \d+, total [^\n]*/) || [])[0] || "";
    check("B0 backfill", "store file written", true, pm !== null, PM_FILE);
    check("B0 backfill", `seeded exactly ${EXPECTED_SEED} projects`, EXPECTED_SEED, pm ? Object.keys(pm).length : 0, seededLine.slice(0, 90));
    check("B0 backfill", "reports seeded/skipped/total", true, /seeded \d+, skipped \d+, total/.test(seededLine), seededLine ? "logged" : "NO REPORT LINE");
    check("B0 backfill", "names the skipped ids", true, /skipped -> /.test(boot), (boot.match(/skipped -> [^\n]*/) || [""])[0].slice(0, 70));
    // Correctness: seeded from eng.managerId, which for every project equals its ORIGINAL user_id.
    const wrong = pm ? Object.entries(pm).filter(([pid, mid]) => Number(mid) !== Number(ORIGINAL_MANAGER[Number(pid)])) : [];
    check("B0 backfill", "every seeded value equals eng.managerId", 0, wrong.length,
      pm ? wrong.map(([p, m]) => `${p}=${m}`).join(",") : "N/A — no store on this commit (see the failures above)");
    check("B0 backfill", "the unmaterialised engagement was NOT seeded (no projectId)", true, !pm || pm["null"] === undefined);
    check("B0 backfill", "the engagement with no managerId was skipped", true, !pm || pm["999999"] === undefined);
  }

  // ── B1 — THE POINT OF THE STAGE: assigning an owner must not erase the manager ───────────────────
  {
    const before = await projectRow("Robin", P_ROBIN);
    check("B1 owner vs manager", "before: project owner is the original manager", UID.Robin, Number(before?.userId));
    check("B1 owner vs manager", "before: managerId is exposed on the project row", UID.Robin, Number(before?.managerId),
      IS_PARENT ? "PARENT: field does not exist yet" : "");

    const r = await as(ACT.Robin, "PATCH", `/integrations/odoo/projects/${P_ROBIN}/owner`, { userId: UID.Jules });
    check("B1 owner vs manager", "owner assignment accepted", 200, r.status, String(r.json?.error || "ok").slice(0, 40));

    // Read the after-state as ADMIN, not as Robin. Handing the project to a senior removes it from her
    // OWN Stage 1 scope — managerProjectIds keys on user_id and the manager role sees owned projects
    // only — so reading it back as her would return undefined for a reason that has nothing to do with
    // this stage. Asserted immediately below rather than quietly worked around, because it is the
    // second half of the same one-column problem and it is what the authority-wiring follow-up fixes.
    const hebaAfter = await projectRow("Robin", P_ROBIN);
    check("B1 owner vs manager", "KNOWN Stage 1 gap: the manager loses SIGHT of the project she just handed over", true,
      hebaAfter === undefined, "documented at managerProjectIds; the follow-up that points scope at managerId retires it");
    const after = await projectRow("admin", P_ROBIN);
    check("B1 owner vs manager", "after: owner IS the newly assigned user", UID.Jules, Number(after?.userId));
    // The whole stage in one assertion. On the parent this FAILS — user_id moved and nothing anywhere
    // still records who the manager was.
    check("B1 owner vs manager", "after: manager UNCHANGED (was not erased by the assignment)", UID.Robin, Number(after?.managerId),
      IS_PARENT ? "PARENT: manager is gone — this is the hole" : "");
    // Both must be REAL ids, not merely unequal — `undefined !== undefined` is false but
    // `NaN !== NaN` is true, so a bare inequality passes vacuously on the parent where neither field
    // resolves. The point is that two distinct people are recorded, so require exactly that.
    check("B1 owner vs manager", "after: owner and manager are two DIFFERENT real people", true,
      Number.isFinite(Number(after?.userId)) && Number.isFinite(Number(after?.managerId)) && Number(after.userId) !== Number(after.managerId),
      `owner ${after?.userId} vs manager ${after?.managerId}`);
    const pm = readPM();
    check("B1 owner vs manager", "store untouched by the owner write", UID.Robin, pm ? Number(pm[String(P_ROBIN)]) : NaN);
  }

  // ── B2 — read-side is scoped by Stage 1, not exposed firm-wide ──────────────────────────────────
  {
    const d = await as(ACT.Nima, "GET", "/integrations/odoo/data");
    const rows = d.json?.projects || [];
    const ids = rows.map((p) => Number(p.id));
    check("B2 scoping", "scoped manager sees ONLY his own projects", true, ids.includes(P_NIMA) && !ids.includes(P_ROBIN), `sees ${ids.join(",")}`);
    check("B2 scoping", "...and therefore learns NO manager for a project he cannot see", true,
      rows.every((p) => Number(p.id) !== P_ROBIN), "Robin's project absent entirely");
    check("B2 scoping", "he does see the manager of a project he CAN see", UID.Nima, Number(rows.find((p) => Number(p.id) === P_NIMA)?.managerId),
      IS_PARENT ? "PARENT: field does not exist yet" : "");
    const da = (await as(ACT.admin, "GET", "/integrations/odoo/data")).json?.projects || [];
    check("B2 scoping", "admin sees every project (non-vacuity for the line above)", true, da.length >= projects.length, `admin sees ${da.length}`);
  }

  // ── B3 — idempotency: restart, and a manual correction must survive ─────────────────────────────
  {
    const beforeRestart = JSON.stringify(readPM());
    await stopServer(); await startServer();
    check("B3 idempotency", "re-run changes nothing", beforeRestart, JSON.stringify(readPM()));
    check("B3 idempotency", "the migration did not run a second time", false, /seed-project-managers: seeded [1-9]/.test(boot),
      (boot.match(/seed-project-managers[^\n]*/) || [""])[0].slice(0, 70));

    // Manual correction, then restart WITH THE LEDGER DELETED — the strongest form: even if the
    // one-shot marker is lost, the fill-only-if-absent rule must not overwrite a human's correction.
    const pm = readPM(); pm[String(P_NIMA)] = 999; fs.writeFileSync(PM_FILE, JSON.stringify(pm, null, 2));
    await stopServer();
    try { fs.rmSync(path.join(DATA_DIR, "role-migrations.json"), { force: true }); } catch {}
    await startServer();
    check("B3 idempotency", "a manually corrected managerId survives a re-run with NO ledger", 999, Number(readPM()?.[String(P_NIMA)]));
    check("B3 idempotency", "other entries are still intact", UID.Robin, Number(readPM()?.[String(P_ROBIN)]));
  }

  // B4 (orphans: the CRM cascade prunes entries for projects it destroys) is deleted in round 7 (Q8):
  // DELETE /integrations/odoo/crm/:id and its project cascade are retired with the old CRM.
} catch (e) {
  check("harness", "run completed", "yes", "threw: " + (e && e.message));
} finally {
  try { srv && srv.kill(); } catch {}
  try { mock.close(); } catch {}
}

let last = "";
for (const r of results) {
  if (r.g !== last) { console.log(`\n── ${r.g} ${"─".repeat(Math.max(0, 70 - r.g.length))}`); last = r.g; }
  console.log(`${r.ok ? "  PASS" : "  FAIL"}  ${r.n.padEnd(60)} want=${r.want.padEnd(7)} got=${r.got}${r.extra ? `   [${r.extra}]` : ""}`);
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed.`);
if (failed.length) { console.log("\nFAILURES:"); for (const f of failed) console.log(`  - [${f.g}] ${f.n}: want ${f.want}, got ${f.got} ${f.extra}`); }
process.exit(failed.length ? 1 : 0);
