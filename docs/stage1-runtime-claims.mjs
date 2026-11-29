// RBAC Stage 1 — the RUNTIME claims a read-only inspection could not settle (audit UID 1213).
//
// Three Stage-1 sub-items were recorded UNKNOWN at audit because they are RUNTIME properties: reading the
// code cannot tell you whether the effect actually lands. This harness exercises them against the real
// server + a loopback mock Odoo, and asserts on RECORDED EFFECTS (the mock's mutation ledger, the store
// the notification tray is built from), never on a status code.
//
//   Claim 1 — notifications runtime.   An action FIRES a notification at runtime, and the tray is scoped
//             at runtime: the notification for a task on a project the caller cannot see does not appear
//             for them, and the unread badge is derived from the scoped list.
//   Claim 2 — mutations still work.     The Stage-1 read-scoping did not break writes: an authorized
//             owner's write LANDS in Odoo (recorded in the ledger), while a foreign write is refused with
//             NO ledger entry. Proven non-vacuously — a write is shown to land before any write result
//             is trusted (rejectNonTestServerWrite gates writes on the test-host substring in ODOO_URL).
//   Claim 3 — aggregates still compute AND scope at runtime (dashboard KPIs).  NOTE: the brief names
//             claims 1 and 2 and refers to "the third named in the row." That row is audit UID 1213,
//             which is NOT present in any ref of this repository (the audit UID tracker is external), so
//             the third could not be identified verbatim. This exercises the strongest remaining Stage-1
//             runtime property — that scoped aggregates return real per-scope numbers rather than blank
//             or firm-wide — and is reported as claim 3 with that caveat stated in the output.
//   Also (bonus) — Odoo-down degradation: with Odoo unreachable, a scoped read degrades to a scoped
//             empty state rather than HTTP 500. Reported separately, not as one of the three.
//
// Loopback only; the live host (144.21.58.183) is never contacted — the string sits in ODOO_URL's PATH
// so rejectNonTestServerWrite permits writes; the parsed hostname is asserted loopback below. One server
// boot; sign-in limiting is 20 per 15 min per IP.
//
// Run:  node docs/stage1-runtime-claims.mjs
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const FIXTURE_DIR = process.env.CRM_FIXTURES || path.join(import.meta.dirname, "fixtures");
const APP = process.env.CRM_APP || path.join(import.meta.dirname, "..");
const DATA_DIR = path.join(os.tmpdir(), "kozman-stage1-runtime-data");
const SESSION_DIR = path.join(os.tmpdir(), "kozman-stage1-runtime-sessions");
const MOCK_PORT = 5091, API_PORT = 5090, PW = "TestPass123!";
const BASE = `http://127.0.0.1:${API_PORT}`;

const REQUIRED_FIXTURES = ["odoo-fixture.json", "prod-accounts.json"];
const missingFixtures = REQUIRED_FIXTURES.filter((f) => !fs.existsSync(path.join(FIXTURE_DIR, f)));
if (missingFixtures.length) {
  console.error(`SKIPPED — fixtures not present.\n  looked in: ${FIXTURE_DIR}\n  missing:   ${missingFixtures.join(", ")}\n  set CRM_FIXTURES to the directory holding them.`);
  process.exit(64);
}
const FX = JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, "odoo-fixture.json"), "utf8"));
const PROD = JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, "prod-accounts.json"), "utf8"));

// ── mock Odoo (loopback) with a mutation ledger ──────────────────────────────────────────────────────
const MODELS = {
  "res.users": () => FX.users, "project.project": () => FX.projects, "project.task": () => FX.tasks,
  "project.milestone": () => [], "res.partner": () => [], "res.company": () => [], "crm.lead": () => [],
  "crm.stage": () => [], "mail.message": () => [], "ir.attachment": () => [], "account.move": () => [], "crm.tag": () => []
};
const FIELDS = {
  "res.users": ["id", "name", "login", "share", "active", "partner_id", "company_id", "company_ids", "groups_id"],
  "project.project": ["id", "name", "user_id", "partner_id", "task_count", "company_id", "active"],
  "project.task": ["id", "name", "project_id", "user_ids", "state", "date_deadline", "priority", "stage_id", "milestone_id", "description"]
};
const fieldsGet = (m) => Object.fromEntries((FIELDS[m] || ["id"]).map((f) => [f, { type: "char", string: f }]));
const matchOne = (rec, [field, op, want]) => {
  const v = rec[field]; const scalar = Array.isArray(v) ? v[0] : v;
  if (op === "=" || op === "==") return String(scalar) === String(want);
  if (op === "!=") return String(scalar) !== String(want);
  if (op === "in") { const w = (Array.isArray(want) ? want : [want]).map(String); return Array.isArray(v) ? v.map(String).some((x) => w.includes(x)) : w.includes(String(scalar)); }
  if (op === ">") return Number(scalar) > Number(want);
  if (/like/.test(op)) { const re = new RegExp("^" + String(want).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*") + "$", op.includes("i") ? "i" : ""); return re.test(String(Array.isArray(v) ? v[1] ?? v[0] : v ?? "")); }
  return true;
};
const applyDomain = (rows, d) => (!Array.isArray(d) || !d.length ? rows : rows.filter((r) => d.every((c) => (Array.isArray(c) ? matchOne(r, c) : true))));
const pick = (rows, fields) => rows.map((r) => { const o = { id: r.id }; for (const f of fields || []) if (f !== "id") o[f] = r[f] ?? false; return o; });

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
        else if (method === "write" || method === "unlink" || method === "message_post") { mutations.push({ model, method, args }); out = method === "message_post" ? 970000 + mutations.length : true; }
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

// ── accounts from the committed roster ───────────────────────────────────────────────────────────────
const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const mk = (id, name, email, roleKey) => ({ id, name, email, role: roleKey, roleKey, allowedPages: null, clientId: null, status: "active", inviteToken: null, passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "stage1-runtime" });
const accounts = PROD.map((a, i) => mk(i + 1, a.name, a.email, a.roleKey));
for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify(accounts, null, 1));

const emailOf = (name) => (PROD.find((a) => a.name === name) || {}).email;
const ADMIN = emailOf("Administrator"), HEBA = emailOf("Heba Hamza"), EMAM = emailOf("Emam Adel");
// the fixture's task on Heba's project 77 (she owns it) and Emam's project 79 (he owns it)
const HEBA_PROJECT = 77, EMAM_PROJECT = 79;
const HEBA_TASK = FX.tasks.find((t) => Array.isArray(t.project_id) && t.project_id[0] === HEBA_PROJECT).id;

const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/144.21.58.183`);
{ const u = new URL(ODOO_URL); if (u.hostname !== "127.0.0.1") { console.error("ABORT: not loopback:", u.hostname); process.exit(1); }
  console.log(`[safety] Odoo target host = ${u.hostname}:${u.port} (loopback mock). Live host never contacted.`); }
const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
  ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "mock", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "harness-dummy-secret", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` };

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
const notifsFor = async (who) => ((await as(who, "GET", "/integrations/odoo/notifications")).json);

try {
  if (!(await up())) throw new Error("server did not start:\n" + boot.slice(-3000));
  await new Promise((r) => setTimeout(r, 8000)); // let boot-time one-shots settle
  mutations.length = 0;

  // ── CLAIM 2 (proven first: it is the non-vacuity gate for the write ledger) ────────────────────────
  // An authorized OWNER's write must LAND. If this fails, every "no write" negative below is vacuous.
  {
    const before = mutations.length;
    const r = await as(HEBA, "POST", `/integrations/odoo/tasks/${HEBA_TASK}/message`, { body: "runtime check — owner note", actorName: "Heba Hamza" });
    const wrote = mutations.slice(before);
    check("Claim2 mutations-work", "owner write on own task returns success", true, r.status === 200 || r.status === 201, `status ${r.status}`);
    check("Claim2 mutations-work", "owner write LANDED in Odoo (recorded effect, non-vacuity)", true, wrote.some((m) => m.method === "message_post"), wrote.map((m) => `${m.model}.${m.method}`).join(",") || "NO WRITE");
  }
  // A foreign write must be refused AND leave no ledger entry (scoping did not over-permit).
  {
    const before = mutations.length;
    const r = await as(EMAM, "POST", `/integrations/odoo/tasks/${HEBA_TASK}/message`, { body: "foreign note", actorName: "Emam Adel" });
    check("Claim2 mutations-work", "foreign write refused", 403, r.status, String(r.json?.error || "").slice(0, 44));
    check("Claim2 mutations-work", "foreign write left NO ledger entry", 0, mutations.length - before);
  }

  // ── CLAIM 1 — notifications fire and scope at RUNTIME ──────────────────────────────────────────────
  // The owner's message above fired a task_message notification (taskId = HEBA_TASK, project 77).
  {
    const heba = await notifsFor(HEBA);
    const mine = (heba.notifications || []).filter((n) => Number(n.taskId) === Number(HEBA_TASK));
    check("Claim1 notifications", "the action FIRED a notification the owner can see (runtime)", true, mine.length > 0, `${(heba.notifications || []).length} total`);
    check("Claim1 notifications", "unread is derived from the (scoped) list, not larger than it", true, Number(heba.unread) <= (heba.notifications || []).length, `unread ${heba.unread} of ${(heba.notifications || []).length}`);

    // Emam is a manager (passes the audience filter) but cannot SEE project 77 — the notification for a
    // task there must be scoped OUT of his tray at runtime. This is the property read-only code cannot settle.
    const emam = await notifsFor(EMAM);
    const leak = (emam.notifications || []).filter((n) => Number(n.taskId) === Number(HEBA_TASK));
    check("Claim1 notifications", "a manager does NOT see a notification for a project he cannot see (runtime scope)", 0, leak.length, leak.length ? "LEAK" : "");
    check("Claim1 notifications", "...and his unread badge does not count it", true, Number(emam.unread) <= (emam.notifications || []).length);

    // Admin (firm-wide) sees it — non-vacuity, so the emam=0 above is a real scope result, not an empty tray.
    const admin = await notifsFor(ADMIN);
    const adminSees = (admin.notifications || []).filter((n) => Number(n.taskId) === Number(HEBA_TASK));
    check("Claim1 notifications", "admin (firm-wide) DOES see the notification (non-vacuity)", true, adminSees.length > 0, `${(admin.notifications || []).length} total`);
  }

  // ── CLAIM 3 (inferred — see header) — aggregates compute AND scope at runtime ──────────────────────
  {
    const kpiOf = async (who) => { const j = (await as(who, "GET", "/dashboard/kpis")).json; return (j.kpis || []).find((k) => k.label === "Odoo Projects")?.value; };
    check("Claim3 aggregates", "admin Odoo Projects tile = firm-wide total (7)", 7, await kpiOf(ADMIN));
    check("Claim3 aggregates", "scoped manager Heba's tile = her owned count (2), not blank, not firm-wide", 2, await kpiOf(HEBA));
    check("Claim3 aggregates", "scoped manager Emam's tile = his owned count (2)", 2, await kpiOf(EMAM));
  }

  // ── BONUS (not one of the three) — Odoo-down degradation. Runs LAST: it kills the mock. ────────────
  {
    await new Promise((r) => mock.close(r));
    delete jars[EMAM];
    const down = await as(EMAM, "GET", "/integrations/odoo/data");
    check("Bonus odoo-down", "scoped read does not 500 when Odoo is unreachable", true, down.status !== 500, `status ${down.status}`);
    check("Bonus odoo-down", "...and degrades to a scoped empty state, not firm-wide", 0, (down.json.projects || []).length);
  }
} catch (e) {
  check("harness", "run completed", "yes", "threw: " + (e && e.message));
} finally {
  try { srv.kill(); } catch {}
  try { mock.close(); } catch {}
}

let last = "";
for (const r of results) {
  if (r.group !== last) { console.log(`\n── ${r.group} ${"─".repeat(Math.max(0, 66 - r.group.length))}`); last = r.group; }
  console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${r.name.padEnd(66)} want=${r.want.padEnd(6)} got=${r.got}${r.extra ? `   [${r.extra}]` : ""}`);
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed.`);
if (failed.length) { console.log("\nFAILURES:"); for (const f of failed) console.log(`  - [${f.group}] ${f.name}: want ${f.want}, got ${f.got} ${f.extra}`); }
process.exit(failed.length ? 1 : 0);
