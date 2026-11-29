// T1.4b-1 — the portal PHASE model, INERT. Proves the declaration lands where it must and survives an
// ordinary service edit. Nothing consumes the phase yet, so no portal behaviour may change.
//
// The two properties that matter, and why:
//  A. The declaration must be MERGED INTO THE PERSISTED data/service-templates.json. loadServiceTemplates
//     returns the persisted file WHOLE, so editing BUILTIN_TEMPLATES is a no-op on any install that has
//     booted once. This harness therefore seeds a service-templates.json that ALREADY EXISTS and has no
//     phases — the exact production shape. A fresh-DATA_DIR test would pass while production did nothing.
//  B. PUT /services replaces `stages` wholesale, so an ordinary edit must NOT erase the declaration.
//
// ISOLATED: mock Odoo on loopback, real server on an isolated port/DATA_DIR/SESSION_DIR. Never contacts
// 144.21.58.183 (the string sits in ODOO_URL's PATH; the hostname is asserted loopback).
// Non-vacuity: on the parent the persisted file has NO stagePhases after boot, so A fails there.
//   Run: node docs/t1-phase-model-matrix.mjs
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = process.env.T1_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DATA_DIR = path.join(os.tmpdir(), "kozman-phase-data");
const SESSION_DIR = path.join(os.tmpdir(), "kozman-phase-sessions");
const MOCK_PORT = 5121, API_PORT = 5120, PW = "TestPass123!";
const BASE = `http://127.0.0.1:${API_PORT}`;
const TPL_PATH = path.join(DATA_DIR, "service-templates.json");

// Minimal mock: the service endpoints call ensureCrmTag, which needs Odoo to answer.
const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    let out = [];
    try {
      const { params } = JSON.parse(body || "{}");
      if (params?.service === "common") out = 2;
      else if (params?.method === "execute_kw") {
        // execute_kw args are [db, uid, pwd, model, method, args, kwargs] — the METHOD is index 4.
        // Reading index 5 (which is `args`) left every branch below dead and answered [] to everything.
        const m = params.args[4];
        out = m === "fields_get" ? { id: { type: "integer" }, name: { type: "char" } } : m === "create" ? 9001 : [];
      } else out = true;
    } catch {}
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: out }));
  });
});
mock.on("clientError", (e, s) => { try { s.destroy(); } catch {} });
await new Promise((r) => mock.listen(MOCK_PORT, "127.0.0.1", r));
const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/144.21.58.183`);
{ const u = new URL(ODOO_URL); if (u.hostname !== "127.0.0.1") { console.error("ABORT: not loopback"); process.exit(1); }
  console.log(`[safety] Odoo target host = ${u.hostname}:${u.port} (loopback mock). Live host never contacted.`); }

// ── seed an install that has ALREADY BOOTED: a persisted templates file with NO phases ───────────────
const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([
  { id: 1, name: "Admin", email: "kozman@faroukkozman.net", role: "admin", roleKey: "admin", allowedPages: null, clientId: null, status: "active", inviteToken: null, passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "phase" },
], null, 1));
fs.writeFileSync(path.join(DATA_DIR, "role-migrations.json"), JSON.stringify([]));
const SEED_TEMPLATES = [
  { name: "VAT Return", builtin: true, archived: false, stages: {
    "Data & Documents Collection": ["📎 Collect Sales e-invoices"], "VAT Preparation": ["📎 Prepare VAT Return"], "Review Stage": ["💬 Review VAT Return"] } },
  { name: "Payroll", builtin: false, archived: false, stages: {
    "Data Collection": ["📎 Collect payroll data"], "Processing": ["📎 Run payroll"] } },
];
fs.writeFileSync(TPL_PATH, JSON.stringify(SEED_TEMPLATES, null, 2));

const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
  ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "mock", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "harness-dummy-secret", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` };
const srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
let boot = ""; srv.stdout.on("data", (d) => (boot += d)); srv.stderr.on("data", (d) => (boot += d));
const up = async () => { for (let i = 0; i < 80; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); if (r.status === 401 || r.ok) return true; } catch {} await new Promise((r) => setTimeout(r, 250)); } return false; };
let cookie = null;
async function as(method, url, body) {
  if (!cookie) { const r = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "kozman@faroukkozman.net", password: PW }) }); cookie = (r.headers.get("set-cookie") || "").split(";")[0]; }
  const r = await fetch(`${BASE}${url}`, { method, headers: { "Content-Type": "application/json", Cookie: cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = {}; try { j = await r.json(); } catch {}
  return { status: r.status, json: j };
}
const persisted = () => JSON.parse(fs.readFileSync(TPL_PATH, "utf8"));
const tpl = (name) => persisted().find((t) => t.name === name) || {};

const results = [];
const check = (name, want, got) => results.push({ name, want: String(want), got: String(got), ok: String(want) === String(got) });

if (!(await up())) { console.error("SERVER DID NOT BOOT:\n" + boot.split("\n").slice(-25).join("\n")); process.exit(2); }
await new Promise((r) => setTimeout(r, 300)); // let the startup migration's write settle

// ── A. the declaration reached the PERSISTED file (the trap) ─────────────────────────────────────────
{
  const vat = tpl("VAT Return"), pay = tpl("Payroll");
  check("A: VAT phases written to the persisted file", true, !!vat.stagePhases);      // parent: undefined
  check("A: Payroll phases written to the persisted file", true, !!pay.stagePhases);  // parent: undefined
  check("A: migration recorded", true, JSON.parse(fs.readFileSync(path.join(DATA_DIR, "role-migrations.json"), "utf8")).includes("2026-07-declare-stage-phases"));
  // B. the seed reproduces TODAY's classification exactly (/data.*collection/i on the stage name)
  check("B: 'Data & Documents Collection' => collection", "collection", (vat.stagePhases || {})["Data & Documents Collection"]);
  check("B: 'VAT Preparation' => internal", "internal", (vat.stagePhases || {})["VAT Preparation"]);
  check("B: 'Review Stage' => internal", "internal", (vat.stagePhases || {})["Review Stage"]);
  check("B: 'Data Collection' (other template) => collection", "collection", (pay.stagePhases || {})["Data Collection"]);
  check("B: 'Processing' => internal", "internal", (pay.stagePhases || {})["Processing"]);
}

// ── C. an ordinary service edit must NOT erase the declaration (PUT replaces `stages` wholesale) ──────
{
  const edit = await as("PUT", "/integrations/odoo/services/VAT%20Return", {
    name: "VAT Return", stages: { "Data & Documents Collection": [{ name: "Collect Sales e-invoices", requires: "document" }], "VAT Preparation": [{ name: "Prepare VAT Return", requires: "document" }], "Review Stage": [{ name: "Review VAT Return", requires: "message" }] },
  });
  // Load-bearing FIRST: if the edit is rejected, every "survives" check below would pass VACUOUSLY
  // (nothing was edited, so of course nothing was erased). This assertion is what makes them real.
  check("C: edit accepted", 200, edit.status);
  const vat = tpl("VAT Return");
  check("C: phases SURVIVE an ordinary edit", "collection", (vat.stagePhases || {})["Data & Documents Collection"]); // parent: undefined
  check("C: internal phases survive too", "internal", (vat.stagePhases || {})["VAT Preparation"]);
}

// ── D. a removed stage must not leave a stale phase behind ───────────────────────────────────────────
{
  const edit = await as("PUT", "/integrations/odoo/services/VAT%20Return", {
    name: "VAT Return", stages: { "Data & Documents Collection": [{ name: "Collect Sales e-invoices", requires: "document" }], "VAT Preparation": [{ name: "Prepare VAT Return", requires: "document" }] },
  });
  check("D: edit dropping a stage accepted", 200, edit.status);
  const vat = tpl("VAT Return");
  check("D: removed stage's phase pruned", "undefined", String((vat.stagePhases || {})["Review Stage"]));
  check("D: surviving stage keeps its phase", "collection", (vat.stagePhases || {})["Data & Documents Collection"]);
}

// ── E. INERT: an operator-supplied declaration is honoured and never overwritten by the migration ─────
{
  const edit = await as("PUT", "/integrations/odoo/services/Payroll", {
    name: "Payroll", stages: { "Data Collection": [{ name: "Collect payroll data", requires: "document" }], "Processing": [{ name: "Run payroll", requires: "document" }] },
    stagePhases: { "Data Collection": "internal", "Processing": "collection" }, // deliberately inverted
  });
  check("E: supplied declaration accepted", 200, edit.status);
  const pay = tpl("Payroll");
  check("E: operator's inverted phase wins", "internal", (pay.stagePhases || {})["Data Collection"]);
  check("E: operator's second phase wins", "collection", (pay.stagePhases || {})["Processing"]);
}

const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.name, 50)} want=${pad(r.want, 12)} got=${r.got}`); }
console.log(`\n${pass}/${results.length} passed  (APP=${APP})`);
srv.kill(); mock.close();
process.exit(pass === results.length ? 0 : 1);
