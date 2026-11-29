// R-8b — the tenancy-key class: detect an ambiguous client company and REFUSE the bind.
//
// ISOLATED HARNESS. Mock Odoo on loopback + the real server on an isolated port/DATA_DIR/SESSION_DIR.
// Never contacts the live host (the host string sits in ODOO_URL's PATH so rejectNonTestServerWrite
// permits the write; the HOSTNAME is asserted loopback before boot).
//
// ASSERTIONS ARE ON RECORDED EFFECTS — the mutation log the mock keeps, and the values that reach
// `create`/`write` — never on status codes. A 403 proves a refusal happened; it does not prove the
// account was left unbound, and those are different claims.
//
// No real identities: every fixture name and address here is synthetic.
//
// Run: node docs/tenancy-key-matrix.mjs
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = process.env.T1_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DATA_DIR = path.join(os.tmpdir(), "kozman-r8b-data");
const SESSION_DIR = path.join(os.tmpdir(), "kozman-r8b-sessions");
const MOCK_PORT = 5121, API_PORT = 5120, PW = "TestPass123!";
const BASE = `http://127.0.0.1:${API_PORT}`;

// ── fixture partners ──────────────────────────────────────────────────────────────────────────────
// TAB is U+0009 (Cc) — inside RECORD_DENIED, so the write path stores it as a SPACE.
// NBSP is U+00A0 (Zs) — OUTSIDE RECORD_DENIED, so the write path stores it unchanged. That asymmetry
// is the whole design point of R-1c: the lookup must not fold NBSP (it is a different stored string)
// but the ambiguity gate must.
const TAB = "	", NBSP = " ";
const P_CLEAN = 601;          // unambiguous — the legitimate-bind control
const P_DUP_A = 602, P_DUP_B = 603;   // two rows, identical stored name — the measured escalation
const P_NB_A = 604, P_NB_B = 605;     // differ ONLY by NBSP — the over-detection case
const P_EXPLODE = 699;        // reading this id makes the mock fail — the fail-closed case

let seq = 700;
const partners = [
  { id: P_CLEAN, name: "Solitary Holdings", is_company: true },
  { id: P_DUP_A, name: "Orion Foods Group", is_company: true },
  { id: P_DUP_B, name: "Orion Foods Group", is_company: true },
  { id: P_NB_A, name: "Vertex Labs", is_company: true },
  { id: P_NB_B, name: `Vertex${NBSP}Labs`, is_company: true },
  { id: 610, name: "A Person", is_company: false },
];

const mutations = [];   // every create/write the server issues, with the exact vals

const leads = [];
const MODELS = { "res.partner": () => partners, "res.users": () => [], "res.company": () => [],
  "project.project": () => [], "project.task": () => [], "crm.lead": () => leads, "account.move": () => [],
  "crm.stage": () => [], "crm.tag": () => [], "mail.message": () => [], "hr.department": () => [],
  "hr.employee": () => [], "project.task.type": () => [], "ir.attachment": () => [], "project.milestone": () => [] };
const FIELDS = { "res.partner": ["id", "name", "is_company", "email", "phone", "parent_id", "function", "customer_rank"],
  "crm.lead": ["id", "contact_name", "partner_id", "partner_name", "name", "email_from", "phone", "expected_revenue",
    "priority", "probability", "date_deadline", "tag_ids", "stage_id", "type", "user_id", "company_id", "description",
    "lost_reason_id", "activity_ids", "message_ids", "recurring_revenue"] };
const fieldsGet = (m) => Object.fromEntries((FIELDS[m] || ["id"]).map((f) => [f, { type: "char", string: f }]));

const matchOne = (rec, [field, op, want]) => {
  const v = rec[field];
  const scalar = Array.isArray(v) ? v[0] : v;
  if (op === "=" || op === "==") return String(scalar) === String(want);
  if (op === "!=") return String(scalar) !== String(want);
  if (op === "in") { const w = (Array.isArray(want) ? want : [want]).map(String); return w.includes(String(scalar)); }
  if (/like/.test(op)) {
    // Odoo semantics, certified live 57/57: `%`/`_` are wildcards, `\` escapes them, everything else is
    // literal; =ilike is case-INSENSITIVE, =like is case-sensitive.
    let src = "", raw = String(want);
    for (let i = 0; i < raw.length; i++) {
      const c = raw[i];
      if (c === "\\") { const n = raw[++i]; src += (n === undefined ? "\\\\" : n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")); }
      else if (c === "%") src += ".*";
      else if (c === "_") src += ".";
      else src += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
    const re = new RegExp("^" + src + "$", op.startsWith("=i") || op === "ilike" ? "i" : "");
    return re.test(String(Array.isArray(v) ? v[1] ?? v[0] : v ?? ""));
  }
  return true;
};
const applyDomain = (rows, d) => (!Array.isArray(d) || !d.length ? rows : rows.filter((r) => d.every((c) => (Array.isArray(c) ? matchOne(r, c) : true))));
const pick = (rows, fields) => rows.map((r) => { const o = { id: r.id }; for (const f of fields || []) if (f !== "id") o[f] = r[f] ?? false; return o; });

const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    let out = null, err = null;
    try {
      const { params } = JSON.parse(body || "{}");
      if (params?.service === "common") out = 2;
      else if (params?.service === "object" && params.method === "execute_kw") {
        const [, , , model, method, args = [], kwargs = {}] = params.args;
        const all = (MODELS[model] || (() => []))();
        // FAIL-CLOSED FIXTURE: reading the sentinel id makes Odoo unable to answer. This is the
        // "check cannot run" case — a gate whose failure admits is not a gate.
        if (model === "res.partner" && method === "read" && (args[0] || []).map(Number).includes(P_EXPLODE)) {
          err = { message: "simulated Odoo failure", data: { message: "simulated Odoo failure" } };
        } else if (method === "fields_get") out = fieldsGet(model);
        else if (method === "search_read") out = pick(applyDomain(all, args[0]), args[1] || kwargs.fields);
        else if (method === "read") out = pick(all.filter((r) => (args[0] || []).map(Number).includes(Number(r.id))), kwargs.fields || args[1]);
        else if (method === "search") { const ids = applyDomain(all, args[0]).map((r) => r.id); out = kwargs.limit ? ids.slice(0, kwargs.limit) : ids; }
        else if (method === "search_count") out = applyDomain(all, args[0]).length;
        else if (method === "create") { const vals = args[0]; mutations.push({ model, method, vals }); const id = ++seq;
          if (model === "res.partner") partners.push({ id, ...vals });
          if (model === "crm.lead") leads.push({ id, partner_id: false, contact_name: "", partner_name: "", name: "", email_from: "", phone: "", stage_id: false, type: "opportunity", user_id: false, company_id: false, ...vals });
          out = id; }
        else if (method === "write") { mutations.push({ model, method, ids: args[0], vals: args[1] }); const ids = (args[0] || []).map(Number); for (const r of all) if (ids.includes(Number(r.id))) Object.assign(r, args[1]); out = true; }
        else out = [];
      } else out = true;
    } catch (e) { err = { message: String(e.message), data: { message: String(e.message) } }; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(err ? { jsonrpc: "2.0", id: 1, error: err } : { jsonrpc: "2.0", id: 1, result: out }));
  });
});
mock.on("error", (e) => { console.error("MOCK LISTEN FAILED:", e.code || e.message, MOCK_PORT); process.exit(1); });
mock.on("clientError", (e, s) => { try { s.destroy(); } catch {} });
await new Promise((r, j) => { mock.once("error", j); mock.listen(MOCK_PORT, "127.0.0.1", r); });

const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const admin = { id: 1, name: "Harness Admin", email: "admin@harness.test", role: "admin", roleKey: "admin",
  allowedPages: null, clientId: null, status: "active", inviteToken: null, passwordHash: hash(PW),
  createdAt: "2026-01-01T00:00:00.000Z", invitedBy: "r8b" };
for (const d of [DATA_DIR, SESSION_DIR]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); }
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([admin], null, 1));
// The account-id high-water mark, as a deployment that has already issued an account carries it.
// Without it this fixture is the LOSS case — a populated store beside no mark — and the server
// refuses to create accounts at all. That refusal is deliberate and is driven on purpose by the
// SEQUENCE class in docs/settings-identity-and-recovery-matrix.mjs.
fs.writeFileSync(path.join(DATA_DIR, "account-sequence.json"),
  JSON.stringify({ highWater: JSON.parse(fs.readFileSync(path.join(DATA_DIR, "accounts.json"), "utf8"))
    .reduce((m, r) => Math.max(m, Number(r.id) || 0), 0) }, null, 1));

const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/144.21.58.183`);
{ const u = new URL(ODOO_URL); if (u.hostname !== "127.0.0.1") { console.error("ABORT: not loopback:", u.hostname); process.exit(1); }
  console.log(`[safety] Odoo target host = ${u.hostname}:${u.port} (loopback mock). Live host never contacted.`); }
const env = { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
  ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "mock", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
  ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
  AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
  AZURE_CLIENT_SECRET: "harness-dummy-secret", AZURE_REDIRECT_URI: `http://127.0.0.1:${API_PORT}/auth/callback` };

const srv = spawn(process.execPath, ["server/index.js"], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
let boot = ""; srv.stdout.on("data", (d) => (boot += d)); srv.stderr.on("data", (d) => (boot += d));
const up = async () => { for (let i = 0; i < 80; i++) { try { const r = await fetch(`${BASE}/integrations/odoo/me`); if (r.status === 401 || r.ok) return true; } catch {} await new Promise((r) => setTimeout(r, 250)); } return false; };
let cookie = null;
async function as(method, url, body) {
  if (!cookie) { const r = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: admin.email, password: PW }) }); cookie = (r.headers.get("set-cookie") || "").split(";")[0]; }
  const r = await fetch(`${BASE}${url}`, { method, headers: { Cookie: cookie, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = {}; try { j = await r.json(); } catch {}
  return { status: r.status, json: j };
}
const accounts = () => JSON.parse(fs.readFileSync(path.join(DATA_DIR, "accounts.json"), "utf8"));

const results = [];
const check = (name, want, got, note = "") => results.push({ name, want: String(want), got: String(got), ok: String(want) === String(got), note });

if (!(await up())) { console.error("SERVER DID NOT BOOT:\n" + boot.split("\n").slice(-25).join("\n")); process.exit(2); }

// ══ PRECONDITION — the code path must actually run, before any result is believed ═════════════════
const pre = await as("GET", "/integrations/odoo/client-companies");
check("PRECONDITION picker reachable", 200, pre.status, "if this fails every row below is meaningless");
check("PRECONDITION fixture visible", true, (pre.json.companies || []).length >= 5, `${(pre.json.companies || []).length} companies`);

// ══ 1. THE END-TO-END ESCALATION, REFUSED ════════════════════════════════════════════════════════
// At base: the picker offers the duplicate and POST /invites writes clientId into accounts.json.
const pickerRows = pre.json.companies || [];
// EVIDENCE DUMP — the raw wire payload for the colliding rows, printed so the marking can be read
// rather than inferred from a passing assertion.
console.log("  [wire] GET /client-companies rows for the colliding pair:");
for (const r of pickerRows.filter((c) => [P_DUP_A, P_DUP_B, P_CLEAN].includes(c.id))) {
  console.log("         " + JSON.stringify(r).slice(0, 190));
}
const dupRow = pickerRows.find((c) => c.id === P_DUP_A) || {};
check("1a picker marks the duplicate unselectable", false, dupRow.selectable !== false ? true : false,
  "shown, but not bindable");
check("1b picker names the conflicting ids", true, Array.isArray(dupRow.conflictsWith) && dupRow.conflictsWith.includes(P_DUP_B),
  "operator can see WHICH rows collide");
check("1c picker does NOT omit the duplicate", true, pickerRows.some((c) => c.id === P_DUP_A) && pickerRows.some((c) => c.id === P_DUP_B),
  "silent omission is the class closed four times");
check("1d picker reason is present", true, Boolean(dupRow.conflictReason), String(dupRow.conflictReason || "").slice(0, 40));

const invDup = await as("POST", "/integrations/odoo/invites", { name: "Dup Client", email: "dup@harness.test", roleKey: "client", clientId: P_DUP_A });
check("1e invite with an ambiguous id is refused", true, invDup.status >= 400, `status ${invDup.status}`);
check("1f the error NAMES the ambiguity", true, /two|both|ambiguous|duplicate|more than one/i.test(String(invDup.json.error || "")),
  String(invDup.json.error || "").slice(0, 60));
check("1g the error names BOTH ids", true,
  String(invDup.json.error || "").includes(String(P_DUP_A)) && String(invDup.json.error || "").includes(String(P_DUP_B)));
// RECORDED EFFECT, not the status code: no account was created and nothing was bound.
check("1h RECORDED EFFECT: no account written", 1, accounts().length, "accounts.json unchanged");
check("1i RECORDED EFFECT: no clientId bound", 0, accounts().filter((a) => a.clientId === P_DUP_A).length);

// ══ 2. BOTH DIRECTIONS — a legitimate bind still works ═══════════════════════════════════════════
const invOk = await as("POST", "/integrations/odoo/invites", { name: "Good Client", email: "good@harness.test", roleKey: "client", clientId: P_CLEAN });
check("2a unambiguous company still binds", true, invOk.status < 400, `status ${invOk.status}`);
check("2b RECORDED EFFECT: clientId stored", P_CLEAN, (accounts().find((a) => a.email === "good@harness.test") || {}).clientId,
  "six gates on this project have closed a legitimate path");

// ══ 3. OVER-DETECTION — NBSP differs for the lookup, collides for the gate ════════════════════════
const invNb = await as("POST", "/integrations/odoo/invites", { name: "NB Client", email: "nb@harness.test", roleKey: "client", clientId: P_NB_A });
check("3a NBSP-only variants are AMBIGUOUS", true, invNb.status >= 400, `status ${invNb.status}`);
check("3b RECORDED EFFECT: NBSP bind not written", 0, accounts().filter((a) => a.email === "nb@harness.test").length);
const nbRow = (pre.json.companies || []).find((c) => c.id === P_NB_A) || {};
check("3c picker marks the NBSP pair too", false, nbRow.selectable !== false ? true : false);

// ══ 4. NO AUTO-PICK ANYWHERE IN THE BIND PATH ════════════════════════════════════════════════════
// Asserted on the recorded effect: after two refused binds, NEITHER colliding id was ever written.
check("4a neither duplicate id was ever bound", 0,
  accounts().filter((a) => [P_DUP_A, P_DUP_B, P_NB_A, P_NB_B].includes(a.clientId)).length,
  "no survivor was selected");
// And on the source: the bind path must contain no lowest-id/first-row selection.
const SRC = fs.readFileSync(path.join(APP, "server/index.js"), "utf8");
const gateFn = (SRC.match(/function clientCompanyAmbiguity[\s\S]{0,1600}?\n\}/) || [""])[0];
// Must FAIL at base, where the function does not exist: an absent function trivially "contains no
// reduce", which would be a green row over nothing. Require the function to be present AND clean.
check("4b gate EXISTS and picks no survivor", true,
  gateFn.length > 0 && !/reduce\(|\[0\]\.id/.test(gateFn), `${gateFn.length} chars of gate`);

// ══ 5. FAIL-CLOSED — if the check cannot run, the bind is REFUSED ═════════════════════════════════
const invBoom = await as("POST", "/integrations/odoo/invites", { name: "Boom", email: "boom@harness.test", roleKey: "client", clientId: P_EXPLODE });
check("5a unverifiable id is refused, not admitted", true, invBoom.status >= 400, `status ${invBoom.status}`);
check("5b RECORDED EFFECT: nothing written on failure", 0, accounts().filter((a) => a.email === "boom@harness.test").length,
  "a gate whose failure admits is not a gate");

// ══ 6. PRODUCERS — one row, not two ══════════════════════════════════════════════════════════════
const before = partners.filter((p) => p.is_company).length;
const TABBED = `Nimbus${TAB}Systems`;
await as("POST", "/integrations/odoo/client-contacts", { name: TABBED, isCompany: true });
const afterFirst = partners.filter((p) => p.is_company).length;
await as("POST", "/integrations/odoo/client-contacts", { name: TABBED, isCompany: true });
const afterSecond = partners.filter((p) => p.is_company).length;
check("6a isCompany create: first call adds one", before + 1, afterFirst);
check("6b isCompany REPEAT adds none (dedup present)", afterFirst, afterSecond, "the :3965 producer had no lookup at all");

// the person-with-companyName path
const TABBED2 = `Zephyr${TAB}Trading`;
await as("POST", "/integrations/odoo/client-contacts", { name: "Contact One", companyName: TABBED2 });
const afterCo1 = partners.filter((p) => p.is_company).length;
await as("POST", "/integrations/odoo/client-contacts", { name: "Contact Two", companyName: TABBED2 });
const afterCo2 = partners.filter((p) => p.is_company).length;
check("6c companyName path: repeat reuses the company", afterCo1, afterCo2, "lookup key == stored value");

// ══ 7. NOTHING STORED CHANGES — byte-compare the vals that reached create ═════════════════════════
const created = mutations.filter((m) => m.model === "res.partner" && m.method === "create");
const nimbus = created.find((m) => String(m.vals?.name || "").startsWith("Nimbus"));
check("7a stored name is the normalised form", "Nimbus Systems", nimbus?.vals?.name,
  "TAB (Cc) -> space, exactly as denyRecordControls does — unchanged by this fix");
check("7b is_company still set on the create", true, nimbus?.vals?.is_company === true);
check("7c customer_rank still set", 1, nimbus?.vals?.customer_rank);

// ══ 8. THE ≥512 CODE-POINT CASE reaches the partner lookup ════════════════════════════════════════
const LONG = "L".repeat(600);
await as("POST", "/integrations/odoo/client-contacts", { name: "Long Co Contact", companyName: LONG });
const longCreated = mutations.filter((m) => m.model === "res.partner" && m.method === "create" && String(m.vals?.name || "").startsWith("LLL"));
check("8a a >=512 company name is creatable", true, longCreated.length >= 1, `${longCreated.length} created`);
const beforeLong = partners.filter((p) => p.is_company).length;
await as("POST", "/integrations/odoo/client-contacts", { name: "Long Co Contact 2", companyName: LONG });
check("8b repeat with the SAME >=512 name reuses it", beforeLong, partners.filter((p) => p.is_company).length,
  "bounded transform: the lookup key matches the bounded stored value");

// ══ 10. R-8c — THE TWO-ROUTE DISCRIMINATION (audit finding) ══════════════════════════════════════
// The audit measured the same ambiguous id refused via /invites and ACCEPTED via POST /accounts (201),
// with clientId written to accounts.json. Asserted directly here, on disk state rather than status.
const beforeAcc = accounts().length;
const viaAccounts = await as("POST", "/integrations/odoo/accounts", { name: "Bypass", email: "bypass@harness.test", roleKey: "client", clientId: P_DUP_A });
const viaInvites = await as("POST", "/integrations/odoo/invites", { name: "Bypass2", email: "bypass2@harness.test", roleKey: "client", clientId: P_DUP_A });
console.log(`  [probe] POST /accounts -> ${viaAccounts.status} ${JSON.stringify(viaAccounts.json).slice(0, 90)}`);
console.log(`  [probe] POST /invites  -> ${viaInvites.status} ${JSON.stringify(viaInvites.json).slice(0, 90)}`);
check("10a POST /accounts does not admit the ambiguous id", true, viaAccounts.status >= 400, `status ${viaAccounts.status}`);
check("10b RECORDED EFFECT: no account written by either", beforeAcc, accounts().length, "on-disk state, not status");
check("10c neither route bound the ambiguous id", 0, accounts().filter((a) => a.clientId === P_DUP_A).length);

// ══ 9. R-4 — ensureLeadPartner: deleted in round 7 (Q8); it was reached only through POST /crm ══════

const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.name, 46)} want=${pad(r.want, 10)} got=${pad(r.got, 10)} ${r.note}`); }
console.log(`\n${pass}/${results.length} passed  (APP=${APP})`);
srv.kill(); mock.close();
process.exit(pass === results.length ? 0 : 1);
