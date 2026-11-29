// T1.3 — client PROVISIONING matrix.
//
// ISOLATED HARNESS. Mock Odoo on loopback + the real server on an isolated port/DATA_DIR/SESSION_DIR.
// It NEVER contacts 144.21.58.183. The string appears in ODOO_URL's PATH so rejectNonTestServerWrite
// lets writes through (a harness that cannot write cannot test a write gate); the parsed hostname is
// asserted to be loopback below.
//
// It proves, NON-VACUOUSLY against the parent commit:
//   G1  GET /client-companies exists, is gated to manageMembers, and lists ONLY is_company partners.
//   G2  invite-create VERIFIES the clientId: a non-company / nonexistent id is rejected; a valid one is
//       stored; an Odoo OUTAGE lets a shape-valid id through (provisioning is not blocked by an outage).
//   G3  account-edit verifies the clientId the same way.
//   G4  #136: a client with a clientName but NO clientId now matches NOTHING (fail closed), where the
//       parent matched engagements by that name. A properly-provisioned client (clientId) still sees its
//       own engagement on both trees — the fix removes the fragile path without breaking the real one.
//
// Run (branch, all PASS):   node docs/t1-provisioning-matrix.mjs
// Run against parent:       stash the 3 edited files (server/index.js, src/App.jsx, OrgView.jsx) so
//                           server/index.js is the parent, then re-run. The G1/G2/G3/G4 non-vacuity
//                           checks FLIP to FAIL there — that is the point.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = process.env.T1_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DATA_DIR = path.join(os.tmpdir(), "kozman-t1prov-data");
const SESSION_DIR = path.join(os.tmpdir(), "kozman-t1prov-sessions");
const MOCK_PORT = 5097, API_PORT = 5096, PW = "TestPass123!";
const BASE = `http://127.0.0.1:${API_PORT}`;

// ── the client-company geography ───────────────────────────────────────────────────────────────────
// res.partner: two COMPANIES (is_company:true) and one CONTACT (is_company:false). The picker + the
// write-time verifier must accept the companies and reject the contact and the nonexistent id.
const P_ACME = 501, P_BOREALIS = 502, P_CONTACT = 601, P_GHOST = 99999;
const partners = [
  { id: P_ACME, name: "Acme Audit Co", is_company: true, parent_id: false, commercial_partner_id: [P_ACME, "Acme Audit Co"] },
  { id: P_BOREALIS, name: "Borealis Group", is_company: true, parent_id: false, commercial_partner_id: [P_BOREALIS, "Borealis Group"] },
  { id: P_CONTACT, name: "Jane Contact", is_company: false, parent_id: [P_ACME, "Acme Audit Co"], commercial_partner_id: [P_ACME, "Acme Audit Co"] },
];

const MODELS = {
  "res.partner": () => partners, "res.users": () => [], "project.project": () => [], "project.task": () => [],
  "crm.lead": () => [], "crm.stage": () => [], "mail.message": () => [], "ir.attachment": () => [],
  "account.move": () => [], "res.company": () => [], "project.milestone": () => [], "crm.tag": () => []
};
const FIELDS = {
  "res.partner": ["id", "name", "is_company", "parent_id", "commercial_partner_id", "email", "phone", "company_type", "customer_rank", "supplier_rank", "company_id"],
  "res.users": ["id", "name", "login", "share", "active", "partner_id", "company_id", "company_ids"],
};
const fieldsGet = (m) => Object.fromEntries((FIELDS[m] || ["id"]).map((f) => [f, { type: "char", string: f }]));

const matchOne = (rec, [field, op, want]) => {
  const v = rec[field];
  const scalar = Array.isArray(v) ? v[0] : v;
  if (op === "=" || op === "==") return String(scalar) === String(want);
  if (op === "!=") return String(scalar) !== String(want);
  if (op === "in") { const w = (Array.isArray(want) ? want : [want]).map(String); return Array.isArray(v) ? v.map(String).some((x) => w.includes(x)) : w.includes(String(scalar)); }
  if (/like/.test(op)) { const re = new RegExp("^" + String(want).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*") + "$", op.includes("i") ? "i" : ""); return re.test(String(Array.isArray(v) ? v[1] ?? v[0] : v ?? "")); }
  return true;
};
const applyDomain = (rows, d) => (!Array.isArray(d) || !d.length ? rows : rows.filter((r) => d.every((c) => (Array.isArray(c) ? matchOne(r, c) : true))));
const pick = (rows, fields) => rows.map((r) => { const o = { id: r.id }; for (const f of fields || []) if (f !== "id") o[f] = r[f] ?? false; return o; });

// odooDown toggles a simulated OUTAGE: execute_kw returns a JSON-RPC error so executeOdoo throws, which
// is exactly what verifyClientCompanyId's catch path must tolerate (allow the shape-valid id through).
let odooDown = false;
const mutations = [];
const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    let out = null, rpcError = null;
    try {
      const { params } = JSON.parse(body || "{}");
      if (odooDown) { rpcError = { code: 100, message: "Odoo unreachable (simulated outage)" }; }
      else if (params?.service === "common") out = 2;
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
    res.end(JSON.stringify(rpcError ? { jsonrpc: "2.0", id: 1, error: { code: 200, message: "Odoo Server Error", data: rpcError } } : { jsonrpc: "2.0", id: 1, result: out }));
  });
});
mock.on("error", (e) => { console.error("MOCK LISTEN FAILED:", e.code || e.message, "on", MOCK_PORT); process.exit(1); });
mock.on("clientError", (e, s) => { try { s.destroy(); } catch {} });
await new Promise((r, j) => { mock.once("error", j); mock.listen(MOCK_PORT, "127.0.0.1", r); });

// ── accounts + stores ───────────────────────────────────────────────────────────────────────────────
const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const mk = (id, name, email, roleKey, extra = {}) => ({ id, name, email, role: roleKey, roleKey, allowedPages: null, clientId: null, status: "active", inviteToken: null, passwordHash: hash(PW), createdAt: new Date().toISOString(), invitedBy: "t1prov", ...extra });
const A = {
  admin: "kozman@faroukkozman.net",
  employee: "emp@t1.test",
  cfo: "cfo@t1.test",           // NON-admin manageMembers holder — the provisioner the outer gate must not lock out
  cid: "cid@client.test",       // provisioned client (clientId = Borealis)
  cname: "cname@client.test",   // legacy-shape client: clientName, NO clientId
};
const accounts = [
  mk(1, "Admin", A.admin, "admin"),
  mk(2, "Ed Employee", A.employee, "employee"),
  mk(5, "Fiona CFO", A.cfo, "cfo"),
  mk(3, "Provisioned Client", A.cid, "client", { clientId: P_BOREALIS }),
  mk(4, "Legacy Client", A.cname, "client", { clientName: "NameMatch Co" }),
];
for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify(accounts, null, 1));
// The account-id high-water mark, as a deployment that has already issued an account carries it.
// Without it a populated store IS the loss case, and the server refuses to create accounts there —
// deliberate, and driven on purpose by the SEQUENCE class in
// docs/settings-identity-and-recovery-matrix.mjs.
fs.writeFileSync(path.join(DATA_DIR, "account-sequence.json"),
  JSON.stringify({ highWater: JSON.parse(fs.readFileSync(path.join(DATA_DIR, "accounts.json"), "utf8"))
    .reduce((m, r) => Math.max(m, Number(r.id) || 0), 0) }, null, 1));
// Two engagements: E1 keyed by clientId (Borealis), E2 keyed only by clientName ("NameMatch Co").
fs.writeFileSync(path.join(DATA_DIR, "engagements.json"), JSON.stringify([
  { id: 1, leadId: 1, clientName: "Borealis Group", clientId: P_BOREALIS, service: "VAT Return", managerId: null, companyId: null, type: "retainer", cadence: "monthly", termStart: null, durationMonths: 12, durationConfirmed: false, ongoing: false, closingOffsetDays: 7, projectId: 9001, generatedPeriods: [], status: "active", createdAt: new Date().toISOString(), lastRun: null },
  { id: 2, leadId: 2, clientName: "NameMatch Co", clientId: null, service: "Bookkeeping", managerId: null, companyId: null, type: "retainer", cadence: "monthly", termStart: null, durationMonths: 12, durationConfirmed: false, ongoing: false, closingOffsetDays: 7, projectId: 9002, generatedPeriods: [], status: "active", createdAt: new Date().toISOString(), lastRun: null },
], null, 1));
// Pre-mark the destructive clientName strip as already-run so the seeded legacy clientName SURVIVES to
// the scoping helper — otherwise G4 would be vacuous (clientName stripped on both trees ⇒ both empty).
fs.writeFileSync(path.join(DATA_DIR, "role-migrations.json"), JSON.stringify(["2026-07-drop-stored-clientname"], null, 2) + "\n");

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
const acctById = async (id) => { const r = await as(A.admin, "GET", "/integrations/odoo/accounts"); return (r.json.accounts || []).find((a) => a.id === id); };

// ── the matrix ─────────────────────────────────────────────────────────────────────────────────────
if (!(await up())) { console.error("SERVER DID NOT BOOT:\n" + boot.split("\n").slice(-25).join("\n")); process.exit(2); }

// G1 — the picker's source endpoint.
{
  const admin = await as(A.admin, "GET", "/integrations/odoo/client-companies");
  const ids = (admin.json.companies || []).map((c) => Number(c.id));
  check("G1 endpoint", "admin GET /client-companies status", 200, admin.status);
  check("G1 endpoint", "lists both companies", true, ids.includes(P_ACME) && ids.includes(P_BOREALIS));
  check("G1 endpoint", "excludes the contact (is_company-only)", false, ids.includes(P_CONTACT));
  const emp = await as(A.employee, "GET", "/integrations/odoo/client-companies");
  check("G1 endpoint", "employee (no manageMembers) is 403", 403, emp.status);
  // Both-directions: a NON-admin manageMembers holder must REACH the picker. The outer staffScopeDeny
  // gate 403s scoped roles unless the route is allowlisted; without that entry every non-admin
  // provisioner (ceo/coo/cfo/operations/hr_head) is locked out of the feature. (Audit BLOCK #1.)
  const cfo = await as(A.cfo, "GET", "/integrations/odoo/client-companies");
  check("G1 endpoint", "non-admin manageMembers holder (cfo) reaches it — no lockout", 200, cfo.status);
  check("G1 endpoint", "cfo gets the same is_company list", true, (cfo.json.companies || []).map((c) => Number(c.id)).includes(P_ACME));
}

// G2 — invite-create verifies the clientId.
{
  const ok = await as(A.admin, "POST", "/integrations/odoo/invites", { name: "New Client A", email: "newa@client.test", role: "Client", roleKey: "client", clientId: P_ACME });
  check("G2 invite", "valid company accepted", 200, ok.status);
  const created = (await as(A.admin, "GET", "/integrations/odoo/accounts")).json.accounts.find((a) => a.email === "newa@client.test");
  check("G2 invite", "created account carries the clientId", P_ACME, created?.clientId);
  check("G2 invite", "publicAccount derives the company name", "Acme Audit Co", created?.clientName);

  const bad = await as(A.admin, "POST", "/integrations/odoo/invites", { name: "Bad Client", email: "bad@client.test", role: "Client", roleKey: "client", clientId: P_CONTACT });
  check("G2 invite", "a CONTACT id is rejected (400)", 400, bad.status);       // parent: 200 (no verify) — non-vacuity anchor
  const ghost = await as(A.admin, "POST", "/integrations/odoo/invites", { name: "Ghost Client", email: "ghost@client.test", role: "Client", roleKey: "client", clientId: P_GHOST });
  check("G2 invite", "a NONEXISTENT id is rejected (400)", 400, ghost.status); // parent: 200 — non-vacuity anchor

  odooDown = true;
  const outage = await as(A.admin, "POST", "/integrations/odoo/invites", { name: "Outage Client", email: "outage@client.test", role: "Client", roleKey: "client", clientId: P_BOREALIS });
  check("G2 invite", "Odoo OUTAGE lets a shape-valid id through", 200, outage.status);
  const outAcct = (await as(A.admin, "GET", "/integrations/odoo/accounts")).json.accounts.find((a) => a.email === "outage@client.test");
  odooDown = false;
  check("G2 invite", "outage-created account still carries the id", P_BOREALIS, outAcct?.clientId);
}

// G3 — account-edit verifies the clientId (validate-before-mutate: a rejected edit changes nothing).
{
  const bad = await as(A.admin, "PUT", "/integrations/odoo/accounts/2", { clientId: P_CONTACT });
  check("G3 edit", "a CONTACT id is rejected (400)", 400, bad.status);         // parent: 200 — non-vacuity anchor
  const stillNull = await acctById(2);
  check("G3 edit", "rejected edit left the account untouched", "null", String(stillNull?.clientId));
  const ok = await as(A.admin, "PUT", "/integrations/odoo/accounts/2", { clientId: P_ACME });
  check("G3 edit", "a valid company is accepted (200)", 200, ok.status);
  check("G3 edit", "accepted edit stored the id", P_ACME, (await acctById(2))?.clientId);
}

// G4 — #136: clientId is the sole key; a clientName-only client fails closed.
{
  const provisioned = await as(A.cid, "GET", "/integrations/odoo/engagements");
  const pIds = (provisioned.json.engagements || []).map((e) => e.id);
  check("G4 #136", "provisioned client (clientId) SEES its own engagement", true, pIds.includes(1));  // both trees — real scoping intact
  check("G4 #136", "provisioned client sees ONLY its own", 1, pIds.length);

  const legacy = await as(A.cname, "GET", "/integrations/odoo/engagements");
  const lIds = (legacy.json.engagements || []).map((e) => e.id);
  check("G4 #136", "clientName-only client matches NOTHING (fail closed)", 0, lIds.length);            // parent: [2] via name — non-vacuity anchor
}

// G5 — no-regression on the two handlers this change touches (both directions).
{
  const staff = await as(A.admin, "POST", "/integrations/odoo/invites", { name: "Sam Staff", email: "staff@t1.test", role: "Employee", roleKey: "employee" });
  check("G5 no-regress", "staff invite (no clientId) still works", 200, staff.status);
  const sAcct = (await as(A.admin, "GET", "/integrations/odoo/accounts")).json.accounts.find((a) => a.email === "staff@t1.test");
  check("G5 no-regress", "staff account has null clientId", "null", String(sAcct?.clientId));

  // account 2 now carries clientId P_ACME (set in G3). A name-only edit must leave it untouched — proof
  // the `"clientId" in body` guard means an omitted field never clears an existing association.
  const rename = await as(A.admin, "PUT", "/integrations/odoo/accounts/2", { name: "Ed Renamed" });
  check("G5 no-regress", "name-only edit succeeds", 200, rename.status);
  const r2 = await acctById(2);
  check("G5 no-regress", "name-only edit changed the name", "Ed Renamed", r2?.name);
  check("G5 no-regress", "name-only edit left clientId intact", P_ACME, r2?.clientId);

  const firmWide = await as(A.admin, "GET", "/integrations/odoo/engagements");
  const fIds = (firmWide.json.engagements || []).map((e) => e.id).sort();
  check("G5 no-regress", "admin (firm-wide) still sees all engagements", "1,2", fIds.join(","));
}

// ── report ─────────────────────────────────────────────────────────────────────────────────────────
const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
let lastGroup = "";
for (const r of results) {
  if (r.group !== lastGroup) { console.log(`\n── ${r.group} ──`); lastGroup = r.group; }
  if (r.ok) pass++;
  console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.name, 52)} want=${pad(r.want, 16)} got=${r.got}${r.extra ? "  " + r.extra : ""}`);
}
console.log(`\n${pass}/${results.length} passed  (APP=${APP})`);
srv.kill(); mock.close();
process.exit(pass === results.length ? 0 : 1);
