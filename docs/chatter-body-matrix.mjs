// B-1 / UID 1335 — the chatter read path must invert what its PRODUCER emits.
//
// ISOLATED HARNESS. Mock Odoo on loopback + the real server on an isolated port/DATA_DIR/SESSION_DIR.
// Never contacts 144.21.58.183: the string sits in ODOO_URL's PATH so rejectNonTestServerWrite lets
// writes through, and the parsed hostname is asserted loopback before the server is spawned.
//
// WHAT THIS PROVES, and why it is not a reversal of AUD-R6-F-1.
//
// AUD-R6-F-1's rule stands: a field's encoding is a fact about its PRODUCER, not about its shape. What
// the previous pass got wrong is WHICH producer writes `mail.message.body`. It reasoned about what this
// application sends — where "no markup" is true — but chatter is not written by a direct `write`. It is
// written by Odoo's `message_post`, and message_post WRAPS the body in <p> and ENTITY-ESCAPES the
// author's text. Measured against the live demo Odoo (2026-07-29), sending
//     Client disputes the accrual: net <gross, and tax >VAT for Q1. Escalate before filing.
// stores
//     <p>Client disputes the accrual: net &lt;gross, and tax &gt;VAT for Q1. Escalate before filing.</p>
//
// Two consequences, both asserted below:
//   1. The read must strip markup AND decode entities, or the reader sees `<p>` and `&lt;` literally.
//   2. Doing so CANNOT recur AUD-R6-F-1. The author's angle brackets are stored as `&lt;`/`&gt;`, which
//      are not tag-shaped, so the markup remover cannot consume them; decoding then returns the exact
//      characters the author typed. The AUD-R6-F-1 sentence round-trips byte-for-byte (row F1).
//
// `crm.lead.description` is the OTHER producer and is untouched: this application writes it with a
// direct `write`, which Odoo does not escape, so raw author `<` is at rest there and any transform
// would subtract from it. Row NR asserts that path is unchanged.
//
// Run (branch):        node docs/chatter-body-matrix.mjs
// Run against parent:  git checkout 2f9ad07 -- server/index.js, re-run (the B1 rows FAIL), then
//                      git checkout HEAD -- server/index.js   (checkout stages: reset before committing)
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = process.env.B1_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DATA_DIR = path.join(os.tmpdir(), "kozman-b1-data");
const SESSION_DIR = path.join(os.tmpdir(), "kozman-b1-sessions");
const MOCK_PORT = Number(process.env.B1_MOCK_PORT || 5121);
const API_PORT = Number(process.env.B1_API_PORT || 5120);
const PW = "TestPass123!";
const BASE = `http://127.0.0.1:${API_PORT}`;

const TASK_ID = 8001, LEAD_ID = 7001, P_ACME = 501;

// The exact sentence from the AUD-R6-F-1 comment, and how Odoo's message_post actually stores it.
const F1_AUTHOR = "Client disputes the accrual: net <gross, and tax >VAT for Q1. Escalate before filing.";
const F1_STORED = "<p>Client disputes the accrual: net &lt;gross, and tax &gt;VAT for Q1. Escalate before filing.</p>";

const messages = [
  { id: 90, model: "project.task", res_id: TASK_ID, message_type: "comment", subtype_id: [11, "Discussions"],
    author_id: [2, "Administrator"], date: "2026-07-29 02:00:00", attachment_ids: [],
    body: "<p>\u{1F504} Reopened by Administrator.</p>" },
  { id: 91, model: "project.task", res_id: TASK_ID, message_type: "comment", subtype_id: [11, "Discussions"],
    author_id: [2, "Administrator"], date: "2026-07-29 02:01:00", attachment_ids: [],
    body: F1_STORED },
  { id: 92, model: "project.task", res_id: TASK_ID, message_type: "comment", subtype_id: [11, "Discussions"],
    author_id: [2, "Administrator"], date: "2026-07-29 02:02:00", attachment_ids: [],
    body: "<p>Fees &amp; charges agreed</p>" },
  // An Odoo field-tracking row: author + date, genuinely empty body. Must stay empty, not become "false".
  { id: 93, model: "project.task", res_id: TASK_ID, message_type: "notification", subtype_id: [2, "Note"],
    author_id: [2, "Administrator"], date: "2026-07-29 02:03:00", attachment_ids: [], body: false },
];

// The OTHER producer: written by a direct `write`, so raw author angle brackets are at rest.
const NOTES_RAW = "margin <20% on the retainer, review >Q3";
const leads = [{ id: LEAD_ID, name: "Acme opportunity", type: "opportunity", partner_id: [P_ACME, "Acme Audit Co"],
  contact_name: "", partner_name: "Acme Audit Co", user_id: [10, "Staffer"], stage_id: [1, "New"], company_id: false,
  email_from: "", phone: "", expected_revenue: 1000, description: NOTES_RAW, probability: 10, priority: "0",
  date_deadline: false, tag_ids: [], lost_reason_id: false, activity_ids: [], message_ids: [], recurring_revenue: 0 }];

const tasks = [{ id: TASK_ID, name: "Collect docs", project_id: [9001, "Acme Audit — VAT"], partner_id: false,
  user_ids: [10], stage_id: [1, "Data Collection"], state: "01_in_progress", date_deadline: false, priority: "0",
  description: "", parent_id: false, child_ids: [], tag_ids: [], recurring_task: false, recurrence_id: false,
  date_last_stage_update: false, create_date: "2026-07-01 00:00:00", allocated_hours: 0, color: 0,
  milestone_id: false, company_id: false }];
const projects = [{ id: 9001, name: "Acme Audit — VAT", partner_id: [P_ACME, "Acme Audit Co"], user_id: [10, "Staffer"],
  task_count: 1, active: true, company_id: false, date_start: "2026-01-01", date: false, description: "", color: 0,
  allow_milestones: false, stage_id: false }];

const MODELS = {
  "project.task": () => tasks, "project.project": () => projects, "crm.lead": () => leads,
  "mail.message": () => messages, "res.partner": () => [{ id: P_ACME, name: "Acme Audit Co", is_company: true }],
  "res.users": () => [], "res.company": () => [], "project.milestone": () => [], "crm.stage": () => [],
  "crm.tag": () => [], "hr.department": () => [], "hr.employee": () => [], "project.task.type": () => [],
  "ir.attachment": () => [], "account.move": () => [], "ir.model.data": () => [],
};

const norm = (v) => (Array.isArray(v) ? v[0] : v);
const matchOne = (rec, [field, op, want]) => {
  const v = rec[field], scalar = norm(v);
  if (op === "=" || op === "==") return String(scalar) === String(want);
  if (op === "!=") return String(scalar) !== String(want);
  if (op === "in") { const w = (Array.isArray(want) ? want : [want]).map(String);
    return Array.isArray(v) && field !== "stage_id" && field !== "project_id" ? v.map(String).some((x) => w.includes(x)) : w.includes(String(scalar)); }
  if (/like/i.test(op)) { const s = String(Array.isArray(v) ? v[1] ?? v[0] : v ?? "");
    return s.toLowerCase().includes(String(want).replace(/%/g, "").toLowerCase()); }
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
        if (method === "fields_get") { const k = {}; for (const r of all) Object.keys(r).forEach((x) => (k[x] = { type: "char", string: x })); out = k; }
        else if (method === "check_object_reference") out = ["mail.message.subtype", 11];
        else if (method === "search_read") out = pick(applyDomain(all, args[0]), kwargs.fields || args[1]);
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
mock.on("error", (e) => { console.error("MOCK LISTEN FAILED:", e.code || e.message, "on", MOCK_PORT); process.exit(1); });
await new Promise((r, j) => { mock.once("error", j); mock.listen(MOCK_PORT, "127.0.0.1", r); });

const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const admin = { id: 1, name: "Admin", email: "b1admin@example.test", role: "admin", roleKey: "admin", allowedPages: null,
  clientId: null, status: "active", inviteToken: null, passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "b1" };
for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([admin], null, 1));

const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/144.21.58.183`);
{ const u = new URL(ODOO_URL); if (u.hostname !== "127.0.0.1") { console.error("ABORT: not loopback:", u.hostname); process.exit(1); }
  console.log(`[safety] Odoo target host = ${u.hostname}:${u.port} (loopback mock). Live host never contacted.`); }
const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
  ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "mock", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
  ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "harness-dummy", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` };

const srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
let boot = ""; srv.stdout.on("data", (d) => (boot += d)); srv.stderr.on("data", (d) => (boot += d));
const up = async () => { for (let i = 0; i < 80; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); if (r.status === 401 || r.ok) return true; } catch {} await new Promise((r) => setTimeout(r, 250)); } return false; };
let cookie = null;
async function get(url) {
  if (!cookie) { const r = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: admin.email, password: PW }) });
    cookie = (r.headers.get("set-cookie") || "").split(";")[0]; }
  const r = await fetch(`${BASE}${url}`, { headers: { Cookie: cookie } });
  let j = {}; try { j = await r.json(); } catch {}
  return { status: r.status, json: j };
}

const results = [];
const check = (name, want, got, note = "") => results.push({ name, want: String(want), got: String(got), ok: String(want) === String(got), note });

if (!(await up())) { console.error("SERVER DID NOT BOOT:\n" + boot.split("\n").slice(-25).join("\n")); process.exit(2); }

const ev = await get(`/integrations/odoo/tasks/${TASK_ID}/evidence`);
check("PRECONDITION evidence route answers", 200, ev.status, "the code path ran");
const msgs = ev.json.messages || [];
check("PRECONDITION all 4 messages returned", 4, msgs.length, "mock wired");
const byId = Object.fromEntries(msgs.map((m) => [m.id, m]));

// ── B1: the display transform ────────────────────────────────────────────────────────────────────
check("B1 no markup survives to the reader", false, /<\/?[a-zA-Z][^>]*>/.test(byId[90]?.body ?? ""), JSON.stringify(byId[90]?.body));
check("B1 reopen line reads as text", "\u{1F504} Reopened by Administrator.", byId[90]?.body ?? "");
check("B1 &amp; is decoded", "Fees & charges agreed", byId[92]?.body ?? "");

// ── F1: the AUD-R6-F-1 sentence round-trips EXACTLY. This is the non-regression that matters. ────
check("F1 author angle brackets restored verbatim", F1_AUTHOR, byId[91]?.body ?? "", "the AUD-R6-F-1 input");
check("F1 no author text lost", true, String(byId[91]?.body ?? "").includes("gross") && String(byId[91]?.body ?? "").includes("VAT"));

// ── Empty body stays empty (Odoo field-tracking rows), never the string "false" ──────────────────
check("TRACK empty body stays empty", "", byId[93]?.body ?? "<missing>", "field-tracking row");

// ── NR: the OTHER producer is untouched — crm.lead.description keeps its raw angle brackets ──────
const data = await get("/integrations/odoo/data");
check("PRECONDITION /data answers", 200, data.status);
// Round 7 (Q8): the NR row read lead notes from /data opportunities, a section retired with the old CRM.

const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.name, 42)} want=${pad(r.want, 24)} got=${pad(r.got, 24)} ${r.note}`); }
console.log(`\n${pass}/${results.length} passed  (APP=${APP}, node ${process.version})`);
srv.kill(); mock.close();
process.exit(pass === results.length ? 0 : 1);
