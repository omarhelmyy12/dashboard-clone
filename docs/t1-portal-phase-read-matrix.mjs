// T1.4b-2 — the portal reads the PHASE; the stage-name regex is gone.
//
// THE HEADLINE ASSERTION is not "the new thing works" but "the new thing selects EXACTLY what the old
// thing selected". The collection card's task-id set computed the OLD way (/data.*collection/i on the
// stage NAME) and the NEW way (server-stamped phase === "collection") must be IDENTICAL on a realistic
// fixture. That equality is the evidence this is a swap, not a rewrite.
//
// Also proved: `done` comes from Odoo state and NOT from the stage name (a task sitting in a stage NAMED
// like an ending is still open), pre-existing stages get pinned lazily on first client load, and a stage
// no template declares stays "internal" (fail closed).
//
// ISOLATED: mock Odoo on loopback, real server on an isolated port/DATA_DIR/SESSION_DIR. Never contacts
// 144.21.58.183. Non-vacuity: on the parent the task rows carry NO `phase` and NO `done` at all.
//   Run: node docs/t1-portal-phase-read-matrix.mjs
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = process.env.T1_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DATA_DIR = path.join(os.tmpdir(), "kozman-phaseread-data");
const SESSION_DIR = path.join(os.tmpdir(), "kozman-phaseread-sessions");
const MOCK_PORT = 5131, API_PORT = 5130, PW = "TestPass123!";
const BASE = `http://127.0.0.1:${API_PORT}`;
const ACME = 501, PROJ = 9001;

// Per-project stage ids, exactly as real Odoo behaves (same names, project-local ids).
const S_COLLECT = 661, S_PREP = 662, S_REVIEW = 663, S_CLOSURE = 664, S_ADHOC = 665;
const partners = [{ id: ACME, name: "Acme Audit Co", is_company: true, parent_id: false, commercial_partner_id: [ACME, "Acme Audit Co"] }];
const projects = [{ id: PROJ, name: "Acme — VAT Return", partner_id: [ACME, "Acme Audit Co"], user_id: [10, "Staffer"], task_count: 8, active: true, company_id: false }];
const T = (id, name, stageId, stageName, state = "01_in_progress") => ({
  id, name, project_id: [PROJ, "Acme — VAT Return"], partner_id: false, user_ids: [10],
  stage_id: [stageId, stageName], state, date_deadline: "2026-07-31",
});
const tasks = [
  // client requirements in the COLLECTION stage — all three badge types
  T(801, "📎 Collect Sales e-invoices", S_COLLECT, "Data & Documents Collection"),
  T(802, "💬 Send requirements to the client by email", S_COLLECT, "Data & Documents Collection"),
  T(803, "💬📎 Bank statement or a note", S_COLLECT, "Data & Documents Collection"),
  T(804, "Internal prep (unbadged)", S_COLLECT, "Data & Documents Collection"), // in-phase but NOT a requirement
  // the firm's own work — badged, but later phases; must never reach the client's card
  T(805, "📎 Prepare VAT Return", S_PREP, "VAT Preparation"),
  T(806, "💬 Review VAT Return", S_REVIEW, "Review Stage"),
  // a stage NAMED like an ending, still in progress — proves `done` is not decided by the name
  T(807, "📎 Save and file on shared folder", S_CLOSURE, "Closure"),
  // a genuinely finished collection requirement
  T(808, "📎 Collect contracts", S_COLLECT, "Data & Documents Collection", "1_done"),
  // a stage NO template declares — must stay internal (fail closed)
  T(809, "📎 Ad-hoc extra request", S_ADHOC, "Ad-hoc Review"),
];

const MODELS = {
  "res.partner": () => partners, "project.project": () => projects, "project.task": () => tasks,
  "project.milestone": () => [], "project.task.type": () => [], "account.move": () => [], "crm.lead": () => [],
  "res.users": () => [], "res.company": () => [], "crm.stage": () => [], "crm.tag": () => [],
  "mail.message": () => [], "hr.department": () => [], "hr.employee": () => [], "ir.attachment": () => [],
};
const FIELDS = {
  "res.partner": ["id", "name", "is_company", "parent_id", "commercial_partner_id", "company_id", "email", "phone", "company_type", "customer_rank", "supplier_rank"],
  "project.project": ["id", "name", "date_start", "date", "task_count", "partner_id", "user_id", "description", "color", "active", "allow_milestones", "company_id", "stage_id"],
  "project.task": ["id", "name", "stage_id", "state", "project_id", "partner_id", "user_ids", "date_deadline", "priority", "description", "parent_id", "child_ids", "tag_ids", "recurring_task", "recurrence_id", "date_last_stage_update", "create_date", "allocated_hours", "color", "milestone_id", "company_id"],
  "project.task.type": ["id", "name", "sequence"],
};
const fieldsGet = (m) => Object.fromEntries((FIELDS[m] || ["id"]).map((f) => [f, { type: "char", string: f }]));
const matchOne = (rec, [field, op, want]) => {
  const v = rec[field]; const scalar = Array.isArray(v) ? v[0] : v;
  if (op === "=" || op === "==") return String(scalar) === String(want);
  if (op === "!=") return String(scalar) !== String(want);
  if (op === "in") { const w = (Array.isArray(want) ? want : [want]).map(String); return Array.isArray(v) ? v.map(String).some((x) => w.includes(x)) : w.includes(String(scalar)); }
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
        // [db, uid, pwd, model, method, args, kwargs] — method is index 4.
        const [, , , model, method, args = [], kwargs = {}] = params.args;
        const all = (MODELS[model] || (() => []))();
        if (method === "fields_get") out = fieldsGet(model);
        else if (method === "search_read") out = pick(applyDomain(all, args[0]), args[1] || kwargs.fields);
        else if (method === "read") out = pick(all.filter((r) => (args[0] || []).map(Number).includes(Number(r.id))), kwargs.fields || args[1]);
        else if (method === "search") out = applyDomain(all, args[0]).map((r) => r.id);
        else if (method === "search_count") out = applyDomain(all, args[0]).length;
        else out = [];
      } else out = true;
    } catch { out = true; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: out }));
  });
});
mock.on("clientError", (e, s) => { try { s.destroy(); } catch {} });
await new Promise((r) => mock.listen(MOCK_PORT, "127.0.0.1", r));
const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/144.21.58.183`);
{ const u = new URL(ODOO_URL); if (u.hostname !== "127.0.0.1") { console.error("ABORT: not loopback"); process.exit(1); }
  console.log(`[safety] Odoo target host = ${u.hostname}:${u.port} (loopback mock). Live host never contacted.`); }

const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([
  { id: 1, name: "Admin", email: "kozman@faroukkozman.net", role: "admin", roleKey: "admin", allowedPages: null, clientId: null, status: "active", inviteToken: null, passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "pr" },
  { id: 2, name: "Acme Client", email: "acme@client.test", role: "client", roleKey: "client", allowedPages: null, clientId: ACME, status: "active", inviteToken: null, passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "pr" },
], null, 1));
fs.writeFileSync(path.join(DATA_DIR, "role-migrations.json"), JSON.stringify([]));
// A persisted templates file WITHOUT phases — the migration declares them, exactly as on a live install.
fs.writeFileSync(path.join(DATA_DIR, "service-templates.json"), JSON.stringify([
  { name: "VAT Return", builtin: true, archived: false, stages: {
    "Data & Documents Collection": [{ name: "Collect Sales e-invoices", requires: "document" }],
    "VAT Preparation": [{ name: "Prepare VAT Return", requires: "document" }],
    "Review Stage": [{ name: "Review VAT Return", requires: "message" }],
    "Closure": [{ name: "Save and file on shared folder", requires: "document" }] } },
], null, 2));

const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
  ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "mock", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "harness-dummy-secret", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` };
const srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
let boot = ""; srv.stdout.on("data", (d) => (boot += d)); srv.stderr.on("data", (d) => (boot += d));
const up = async () => { for (let i = 0; i < 80; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); if (r.status === 401 || r.ok) return true; } catch {} await new Promise((r) => setTimeout(r, 250)); } return false; };
let cookie = null;
async function clientData() {
  if (!cookie) { const r = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "acme@client.test", password: PW }) }); cookie = (r.headers.get("set-cookie") || "").split(";")[0]; }
  const r = await fetch(`${BASE}/integrations/odoo/data`, { headers: { Cookie: cookie } });
  let j = {}; try { j = await r.json(); } catch {}
  return j;
}
const results = [];
const check = (name, want, got) => results.push({ name, want: String(want), got: String(got), ok: String(want) === String(got) });
const ids = (a) => a.map((t) => Number(t.id)).sort((x, y) => x - y).join(",");
// The predicates, reproduced here so the comparison is done by THIS file, not by the code under test.
const OLD_IN_CARD = (t) => /data.*collection/i.test(String(t.stage || "")) && /^\s*[💬📎]/u.test(String(t.name || ""));
const NEW_IN_CARD = (t) => t.phase === "collection" && /^\s*[💬📎]/u.test(String(t.name || ""));

if (!(await up())) { console.error("SERVER DID NOT BOOT:\n" + boot.split("\n").slice(-25).join("\n")); process.exit(2); }
const d = await clientData();
const rows = d.tasks || [];
check("client payload is scoped", "client", d.scoped);
check("all of the client's tasks arrived", 9, rows.length);

// ── THE HEADLINE: the card's task set is IDENTICAL computed either way ───────────────────────────────
{
  const oldSet = ids(rows.filter(OLD_IN_CARD));
  const newSet = ids(rows.filter(NEW_IN_CARD));
  check("collection card: OLD regex set == NEW phase set", oldSet, newSet); // parent: NEW is "" (no phase)
  check("collection card: the set is the expected 4 requirements", "801,802,803,808", newSet);
  check("unbadged in-phase task excluded", false, newSet.split(",").includes("804"));
}

// ── phase stamping, both directions ──────────────────────────────────────────────────────────────────
{
  const byId = Object.fromEntries(rows.map((t) => [t.id, t]));
  check("collection-stage task => phase collection", "collection", byId[801]?.phase);   // parent: undefined
  check("VAT Preparation task => phase internal", "internal", byId[805]?.phase);
  check("Review Stage task => phase internal", "internal", byId[806]?.phase);
  check("UNDECLARED stage => internal (fail closed)", "internal", byId[809]?.phase);
  // done comes from state, never from the stage NAME
  check("task in a stage NAMED 'Closure', still open => not done", false, byId[807]?.done); // parent: undefined
  check("genuinely finished requirement => done", true, byId[808]?.done);
  check("in-progress requirement => not done", false, byId[801]?.done);
}

// ── the lazy pin: pre-existing stage ids are resolved once by name, then written ──────────────────────
{
  const pins = fs.existsSync(path.join(DATA_DIR, "stage-phases.json")) ? JSON.parse(fs.readFileSync(path.join(DATA_DIR, "stage-phases.json"), "utf8")) : {};
  check("collection stage pinned by name", "collection", pins[String(S_COLLECT)]?.phase); // parent: undefined
  check("pin records its source", "name", pins[String(S_COLLECT)]?.source);
  check("internal stage pinned too", "internal", pins[String(S_PREP)]?.phase);
  check("UNDECLARED stage never pinned", "undefined", String(pins[String(S_ADHOC)]?.phase));
}

const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.name, 50)} want=${pad(r.want, 15)} got=${r.got}`); }
console.log(`\n${pass}/${results.length} passed  (APP=${APP})`);
srv.kill(); mock.close();
process.exit(pass === results.length ? 0 : 1);
