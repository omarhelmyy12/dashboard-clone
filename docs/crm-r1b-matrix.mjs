// NEW CRM, ROUND 1b — the contract matrix, written against the CONTRACT (docs/branches/t1-new-crm-r1b.md §1,
// 1.1-1.11; round 1a's §1 still holds underneath) BLIND to the implementation, and run on the base (a6f494d:
// round 1a's code plus the 1b contract, no 1b code) first.
//
// ISOLATED HARNESS. An in-process loopback Odoo mock on an EPHEMERAL port, a loopback proxy trap (so an
// axios call to any non-loopback host is recorded and refused instead of leaving the machine), and the real
// server/index.js of the tree under test, booted many times against disposable DATA_DIRs. Before any server
// starts the harness asserts that the app root holds NO `.env` file (the server calls dotenv), and dotenv is
// pointed at a path that does not exist. The child's environment is built from scratch: every variable is
// passed explicitly; nothing ODOO_*/CRM_* is inherited. Every person and client name is synthetic.
//
// EVERY `want` IS WRITTEN DOWN HERE, from the contract. None is read off the response it grades. Where a want
// names an id, the id comes from an EARLIER, different source: the store file on disk after a boot (template
// ids), or the 201 answer that made the record (opportunity ids), never from the answer being graded.
//
// EVERY REFUSAL ROW ALSO GRADES ITS EFFECT. `store=same` means crm-records.json, crm-sequence.json,
// crm-settings.json and service-templates.json are byte-identical AND keep their mtimes, the ledger holds the
// same number of entries (all categories) and of `crm`/`service` entries, DATA_DIR/backups holds the same
// number of files, and no CRM notification was added. The caller is signed in BEFORE the first snapshot, so a
// sign-in can never be counted as the refusal's write. Status, code and effect are one row: a refusal
// that wrote something fails, and so does a write that answered with the refusal's code. `error` is graded
// too: every coded answer on a new route must carry error === CRM_ERRORS[code] (run-wide row, LABELS), and
// the ordered refusal tables grade it per row where the contract gives the text.
//
// CLARIFIED 22 Sep (coordinator, together with the code, not before it; BUILDER EDIT: this note first read "before any
// 1b code depends on it", which the round record retracts): §1.6 step 3 is NOT search_count. Every CRM call to
// Odoo goes through one wrapper that allows only search_read and read, so step 3 is
//   project.project search_read  domain [["partner_id","child_of",<odooPartnerId>],["active","in",[true,false]]]
//   kwargs { fields: ["id"], limit: 1 }
// and "existing" means it returns at least one row. The EXISTING rows grade that exact method, domain and kwargs,
// and a run-wide ODOO row grades that a create never sends any Odoo method but search_read or read.
// CLARIFIED 22 Sep (from the design): a one-time sale's ONLY basis is `total`; per_year, per_month and per_quarter
// are all recurring-only.
//
// NULL IS NOT ABSENT. A field the contract requires to be null is read with own(obj, key), which answers
// "<absent>" only when the key is missing; `x?.k ?? …` would print a correct null as missing.
//
// WINDOWS. Two failure injections rely on Windows file semantics, measured on this machine before use:
// a read-only file (fs.chmodSync 0o444 sets the read-only attribute) makes both writeFileSync and an atomic
// rename-over fail with EPERM (F1, and the SAVE_FAILED row); and a FILE named `backups` makes mkdirSync of that
// directory fail with EEXIST (F2). On a POSIX host run as root, the read-only trick would not bite.
//
// CHECK ORDER. §1.8's tables are check-ordered. ORDER rows trip TWO checks at once and want the earlier one.
//
// THREE-VALUED. Rows compare the exact "<status> <code>" pair. A 5xx never equals a 4xx want; a 404 from an
// absent route ("404 -") never equals "404 NOT_FOUND".
//
// BASE-FIRST. On the base every new route is absent: an Administrator's request answers Express's 404 with no
// code, a scoped staff GET answers 403 SCOPE_FORBIDDEN, and the shared pure modules lack the new exports. So
// rows fail and setup still succeeds (round 1a's client routes exist on the base and are used to make the
// fixture clients): exit 1, never 2. A row that depends on a record a NEW route should have created sends a
// named placeholder (e.g. "<OBOOK>") and fails; it never aborts the run. A missing export or module is a
// FAILED row ("not exported"), never a crash.
//
// PHASES (each a separate boot; the server is stopped before the next starts):
//   M     pure modules: vocabulary, money, validators, decisions, template-id helpers, Q87 roster rows.
//   T1    main DATA_DIR, CRM_ROLLOUT unset: template ids assigned at first boot; Settings routes; route 11;
//         route 10 (the rate); the Administrator's company rules; the rollout gate; fixture clients.
//   T2    same DATA_DIR, CRM_ROLLOUT=all: second boot writes nothing; gate/switch; create; existing client;
//         race; save failure; PATCH/stage/lost/reopen; reads; company; audit; notifications; TEMPLATE_IN_USE.
//   F1    a read-only service-templates.json: the checked write FAILS, the ids are rolled back.
//   F1b   the same DATA_DIR made writable again: the ids are assigned (the observation can change).
//   F2    DATA_DIR/backups is a FILE: the backup FAILS, the ids are rolled back; a later Settings save
//         writes no id.
//   DUP   two templates share one well-formed id: neither is offered.
//   MALID a template with a malformed id (reading recorded in the row).
//   SEED  a crm-records.json fixture with old timestamps: daysInStage, stalled, the reopen clock, a missing
//         template (display state), sorting and includeLost.
//   MAL-* three malformed opportunity stores: the CRM switches off; DELETE of a template answers 503.
//   SM-*  two malformed crm-settings.json files: the rate is unavailable, the CRM stays on.
//   NOPAIR the SEED DATA_DIR booted without the company pair: company routes 503, firm-wide routes answer.
//   HANDLER the stored Client Handler re-checked at notification time (moved, inactive, no CRM key, a portal account).
//   DUP2/DUP3 duplicated ids together with a missing one, and two duplicated ids: one boot line each.
//   SEQ-*  which `crm` ledger entries count as evidence of records (only those naming facts.recordId).
//   ROTPL  a Settings save onto a read-only template file (the failure path of the atomic-write rule).
//
// PROXY TRAP. Every server gets HTTP(S)_PROXY pointing at a loopback trap and NODE_USE_ENV_PROXY=1, so both
// axios and Node's fetch (which ignores HTTP_PROXY without that flag) are routed there. A positive control
// spawns node with the server's exact environment and shows the trap receives a fetch and an axios request.
//
// Run:   node docs/crm-r1b-matrix.mjs
//        CRM_APP=<an app root> node docs/crm-r1b-matrix.mjs       (the same file grades the base and the fix)
// Env:   CRM_APP (default: the repo root holding this file), CRM_TMP (scratch parent, default os.tmpdir()),
//        CRM_OUT (write the rows as JSON), CRM_KEEP=1 (keep the scratch directory and print its path).
// Exit:  0 every row passes · 1 some row fails · 2 could not look (setup, boot, identity or safety failure).
import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(process.env.CRM_APP || path.join(HERE, ".."));
const KEEP = process.env.CRM_KEEP === "1";

// ── could-not-look plumbing ──────────────────────────────────────────────────────────────────────
let SCRATCH = null;
let server = null;     // { proc, logs, label, exited, exitCode, port }
let mockServer = null;
let trapServer = null;
let exiting = false;
function finish(code) {
  if (exiting) return; exiting = true;
  try { if (server && !server.exited) server.proc.kill(); } catch {}
  try { mockServer?.close(); } catch {}
  try { trapServer?.close(); } catch {}
  if (SCRATCH) {
    // Read-only files left by a phase would stop the clean-up: make them writable first.
    try { for (const f of readOnlyMade) { try { fs.chmodSync(f, 0o644); } catch {} } } catch {}
    if (KEEP) console.log(`scratch kept: ${SCRATCH}`);
    else { try { fs.rmSync(SCRATCH, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {} }
  }
  process.exit(code);
}
function couldNotLook(msg, extra = "") {
  console.error(`COULD NOT LOOK: ${msg}`);
  if (extra) console.error(extra);
  finish(2);
}
process.on("uncaughtException", (e) => couldNotLook(String(e?.stack || e)));
process.on("unhandledRejection", (e) => couldNotLook(String(e?.stack || e)));
const readOnlyMade = new Set();

if (!fs.existsSync(path.join(APP, "server", "index.js"))) couldNotLook(`no server/index.js under CRM_APP=${APP}`);
// SAFETY: the server calls dotenv. A `.env` in the app root could carry real Odoo credentials and a real host.
if (fs.existsSync(path.join(APP, ".env"))) couldNotLook(`a .env file exists in the app root (${path.join(APP, ".env")}). STOPPING: the server would load it. Remove or move it, then run again.`);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer();
  probe.once("error", reject);
  probe.listen(0, "127.0.0.1", () => { const port = probe.address().port; probe.close(() => resolve(port)); });
});
const portFree = (port) => new Promise((resolve) => {
  const s = net.createServer(); s.once("error", () => resolve(false)); s.listen(port, "127.0.0.1", () => s.close(() => resolve(true)));
});

// ── the loopback Odoo mock (ephemeral port) ──────────────────────────────────────────────────────
// res.partner, res.company and project.project answer from a synthetic fixture and HONOUR the domain (Polish
// notation, implicit AND). `child_of` walks the partner parent chain, so a project on a CHILD contact of the
// linked company is counted, as Odoo counts it; `=` would not see it. An operator or dotted field the mock
// does not know matches NOTHING and is logged: a mock whose unknown branch returns true would pass every
// filter it was never taught.
const COMPANY_NAME = { 1: "Harness Kozman Firm", 2: "Harness Benchmark Firm" };
const m2o = (id) => [id, COMPANY_NAME[id]];
const PARTNERS = [
  { id: 7011, name: "Harness Engagement Holdings", is_company: true, active: true, company_id: m2o(1) },   // a delivery engagement row names it (step 2)
  { id: 7012, name: "Harness Project Works", is_company: true, active: true, company_id: m2o(1) },         // two projects in Odoo (step 3)
  { id: 7013, name: "Harness Projectless Trading", is_company: true, active: true, company_id: m2o(1) },   // no project at all
  { id: 7015, name: "Harness Archived Project Co", is_company: true, active: true, company_id: m2o(1) },   // one ARCHIVED project only
  { id: 7016, name: "Harness Parent Contact", is_company: false, active: true, company_id: m2o(1), parent_id: [7017, "Harness Parent Group"] },
  { id: 7017, name: "Harness Parent Group", is_company: true, active: true, company_id: m2o(1) },          // its only project is on child 7016
  { id: 7019, name: "Harness Race Partner", is_company: true, active: true, company_id: m2o(1) },          // no project; the race rows delay its count
  { id: 7020, name: "Harness Downtime Partner", is_company: true, active: true, company_id: m2o(1) },      // the Odoo-down row
  { id: 7021, name: "Harness Orion Partner", is_company: true, active: true, company_id: m2o(2) },
  { id: 9001, name: COMPANY_NAME[1], is_company: true, active: true, company_id: m2o(1) },
  { id: 9002, name: COMPANY_NAME[2], is_company: true, active: true, company_id: m2o(2) },
].map((p) => ({ display_name: p.name, type: "contact", parent_id: false, email: false, phone: false, customer_rank: 1,
  supplier_rank: 0, company_type: p.is_company ? "company" : "person", ...p }));
const COMPANIES = [
  { id: 1, name: COMPANY_NAME[1], partner_id: [9001, COMPANY_NAME[1]], parent_id: false, sequence: 1, active: true },
  { id: 2, name: COMPANY_NAME[2], partner_id: [9002, COMPANY_NAME[2]], parent_id: false, sequence: 2, active: true },
];
const PROJECTS = [
  { id: 5001, name: "Harness Project Works — Audit", partner_id: [7012, "Harness Project Works"], active: true, company_id: m2o(1) },
  { id: 5002, name: "Harness Project Works — Tax", partner_id: [7012, "Harness Project Works"], active: true, company_id: m2o(1) },
  { id: 5003, name: "Harness Archived Project Co — Old", partner_id: [7015, "Harness Archived Project Co"], active: false, company_id: m2o(1) },
  { id: 5004, name: "Harness Parent Contact — Payroll", partner_id: [7016, "Harness Parent Contact"], active: true, company_id: m2o(1) },
];
const MOCK_FIELDS = {
  "res.partner": { id: "integer", name: "char", display_name: "char", is_company: "boolean", active: "boolean",
    company_id: "many2one", parent_id: "many2one", type: "selection", email: "char", phone: "char",
    customer_rank: "integer", supplier_rank: "integer", company_type: "selection" },
  "res.company": { id: "integer", name: "char", partner_id: "many2one", parent_id: "many2one", sequence: "integer", active: "boolean" },
  "project.project": { id: "integer", name: "char", partner_id: "many2one", active: "boolean", company_id: "many2one" },
};
const mock = { partnerDown: false, projectDown: false, projectDelayMs: 0, calls: [], seq: 0, unknown: [], writes: [], inflight: [], maxInflight: 0 };
const callsSince = (mark) => mock.calls.filter((x) => x.seq > mark);
const UNKNOWN = Symbol("unknown");
function leafValue(rec, field) {
  if (typeof field !== "string" || field.includes(".")) return UNKNOWN;
  const v = rec[field];
  if (v === undefined) return false;
  return Array.isArray(v) ? v[0] : v;
}
function leafText(rec, field) { const v = rec[field]; return Array.isArray(v) ? String(v[1] ?? "") : (v === false || v == null ? "" : String(v)); }
const likeRe = (pattern, flags, anchored) => {
  const src = String(pattern).split("").map((ch) => ch === "%" ? ".*" : ch === "_" ? "." : ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("");
  return new RegExp(anchored ? `^${src}$` : src, flags);
};
const eq = (a, b) => (b === false ? (a === false || a == null) : (a === b || (typeof b === "number" && Number(a) === b)));
function partnerChain(id) {
  const out = []; let cur = Number(id); let guard = 0;
  while (Number.isFinite(cur) && cur > 0 && guard++ < 20) {
    out.push(cur);
    const p = PARTNERS.find((x) => x.id === cur);
    cur = p && Array.isArray(p.parent_id) ? Number(p.parent_id[0]) : NaN;
  }
  return out;
}
function evalLeaf(rec, leaf) {
  if (!Array.isArray(leaf) || leaf.length !== 3) { mock.unknown.push(`leaf ${JSON.stringify(leaf)}`); return false; }
  const [field, op, value] = leaf;
  if ((field === 1 || field === 0) && op === "=") return field === value;
  const v = leafValue(rec, field);
  if (v === UNKNOWN) { mock.unknown.push(`field ${field}`); return false; }
  switch (op) {
    case "=": return eq(v, value);
    case "!=": return !eq(v, value);
    case "in": return Array.isArray(value) && value.some((x) => eq(v, x));
    case "not in": return Array.isArray(value) && !value.some((x) => eq(v, x));
    case "child_of": { const chain = partnerChain(v); return (Array.isArray(value) ? value : [value]).some((x) => chain.includes(Number(x))); }
    case "ilike": return likeRe(value, "i", false).test(leafText(rec, field));
    case "not ilike": return !likeRe(value, "i", false).test(leafText(rec, field));
    case "=ilike": return likeRe(value, "i", true).test(leafText(rec, field));
    case "like": return likeRe(value, "", false).test(leafText(rec, field));
    case "=like": return likeRe(value, "", true).test(leafText(rec, field));
    case ">": return Number(v) > Number(value);
    case ">=": return Number(v) >= Number(value);
    case "<": return Number(v) < Number(value);
    case "<=": return Number(v) <= Number(value);
    default: mock.unknown.push(`operator ${JSON.stringify(op)}`); return false;
  }
}
function evalDomain(rec, domain) {
  const terms = Array.isArray(domain) ? domain : [];
  let i = 0;
  const parse = () => {
    const t = terms[i++];
    if (t === "&") { const a = parse(); const b = parse(); return a && b; }
    if (t === "|") { const a = parse(); const b = parse(); return a || b; }
    if (t === "!") return !parse();
    return evalLeaf(rec, t);
  };
  let ok = true;
  while (i < terms.length) { const r = parse(); ok = ok && r; }
  return ok;
}
function project(rec, fields) {
  if (!Array.isArray(fields) || !fields.length) return { ...rec };
  const out = { id: rec.id };
  for (const f of fields) out[f] = f in rec ? rec[f] : false;
  return out;
}
function mockExecute(model, method, args, kwargs) {
  const rows = model === "res.partner" ? PARTNERS : model === "res.company" ? COMPANIES : model === "project.project" ? PROJECTS : null;
  if (method === "fields_get") {
    const f = MOCK_FIELDS[model];
    return f ? Object.fromEntries(Object.entries(f).map(([k, type]) => [k, { string: k, type }])) : {};
  }
  if (["create", "write", "unlink"].includes(method)) {
    mock.writes.push({ model, method });
    return method === "create" ? 8801 + mock.writes.length : true;
  }
  if (!rows) {
    if (method === "search_count") return 0;
    if (method === "message_post") return true;
    return [];
  }
  const domain = Array.isArray(args?.[0]) && (args[0].length === 0 || Array.isArray(args[0][0]) || typeof args[0][0] === "string")
    ? args[0] : (kwargs?.domain || []);
  const matching = () => {
    const mentionsActive = JSON.stringify(domain).includes('"active"');
    const activeTest = kwargs?.context?.active_test !== false && !mentionsActive;
    return rows.filter((r) => (!activeTest || r.active !== false) && evalDomain(r, domain));
  };
  const page = (list) => {
    const offset = Number(kwargs?.offset) || 0;
    const limit = Number(kwargs?.limit) || 0;
    return limit ? list.slice(offset, offset + limit) : list.slice(offset);
  };
  if (method === "search_read") return page(matching()).map((r) => project(r, kwargs?.fields));
  if (method === "search") return page(matching()).map((r) => r.id);
  if (method === "search_count") return matching().length;
  if (method === "read" || method === "name_get") {
    const ids = (Array.isArray(args?.[0]) ? args[0] : [args?.[0]]).map(Number);
    const found = rows.filter((r) => ids.includes(r.id));
    if (method === "name_get") return found.map((r) => [r.id, r.name]);
    const fields = kwargs?.fields || (Array.isArray(args?.[1]) ? args[1] : null);
    return found.map((r) => project(r, fields));
  }
  return [];
}
mockServer = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => (raw += d));
  req.on("end", async () => {
    let payload = null; let id = 1;
    try {
      const { params, id: rid } = JSON.parse(raw || "{}"); id = rid ?? 1;
      if (params?.service === "common") payload = { result: params.method === "version" ? { server_version: "17.0" } : 2 };
      else if (params?.service === "object" && params.method === "execute_kw") {
        const [, , , model, method, args = [], kwargs = {}] = params.args || [];
        const entry = { seq: ++mock.seq, model, method, args, kwargs, at: Date.now() };
        mock.calls.push(entry);
        if (mock.calls.length > 5000) mock.calls.splice(0, 2500);
        if ((model === "res.partner" && mock.partnerDown) || (model === "project.project" && mock.projectDown)) {
          entry.down = true;
          payload = { error: { code: 200, message: "Odoo Server Error", data: { name: "harness.mock", message: `Harness mock: ${model} is unreachable.` } } };
        } else {
          if (model === "project.project" && mock.projectDelayMs > 0) {
            entry.delayed = true; mock.inflight.push(entry); mock.maxInflight = Math.max(mock.maxInflight, mock.inflight.length);
            await sleep(mock.projectDelayMs);
            mock.inflight = mock.inflight.filter((x) => x !== entry);
          }
          payload = { result: mockExecute(model, method, args, kwargs) };
        }
      } else payload = { result: true };
    } catch { payload = { result: true }; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id, ...payload }));
  });
});
await new Promise((resolve) => { mockServer.once("error", (e) => couldNotLook(`mock listen failed (${e.code || e.message})`)); mockServer.listen(0, "127.0.0.1", resolve); });
const MOCK_PORT = mockServer.address().port;
const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/crm-r1b`);
if (new URL(ODOO_URL).hostname !== "127.0.0.1") couldNotLook("the Odoo target is not loopback");

// ── the proxy trap: any axios request to a non-loopback host lands here, is recorded, and is refused ──
const trapped = [];
trapServer = http.createServer((req, res) => { trapped.push(`${req.method} ${req.url}`); res.writeHead(502); res.end("harness proxy trap: no external host"); });
trapServer.on("connect", (req, socket) => { trapped.push(`CONNECT ${req.url}`); try { socket.end("HTTP/1.1 502 Bad Gateway\r\n\r\n"); } catch {} });
await new Promise((resolve) => { trapServer.once("error", (e) => couldNotLook(`proxy trap listen failed (${e.code || e.message})`)); trapServer.listen(0, "127.0.0.1", resolve); });
const TRAP_URL = `http://127.0.0.1:${trapServer.address().port}`;

// ── fixtures ─────────────────────────────────────────────────────────────────────────────────────
SCRATCH = fs.mkdtempSync(path.join(process.env.CRM_TMP || os.tmpdir(), "kozman-crm-r1b-"));
const ROLES_FIXTURE = [path.join(HERE, "fixtures", "settings-admin-only-live-roles-2026-09-19.json"),
  path.join(APP, "docs", "fixtures", "settings-admin-only-live-roles-2026-09-19.json")].find((p) => fs.existsSync(p));
if (!ROLES_FIXTURE) couldNotLook("the live roles fixture (settings-admin-only-live-roles-2026-09-19.json) is missing");
// A per-run password: a foreign server holds no account with it, so a sign-in can only succeed against a
// server this run spawned (identity check in boot()).
const PW = `CrmR1b-${crypto.randomBytes(9).toString("hex")}!`;
const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
const PEOPLE = [
  { key: "admin", id: 1, name: "Harness Administrator", roleKey: "admin", position: "Administrator" },
  { key: "ceo", id: 2, name: "Harness Managing Partner", roleKey: "ceo", roleTemplateKey: "company_ceo", companyId: 1, position: "Managing Partner" },
  { key: "coo", id: 3, name: "Harness Head of Partnerships", roleKey: "coo", roleTemplateKey: "partnerships_operations", companyId: 1, position: "Head of Partnerships & Operations" },
  { key: "se", id: 4, name: "Harness Senior Executive", roleKey: "operations", roleTemplateKey: "crm_executive", companyId: 1, position: "Sr. Executive - Strategic Partnerships & Executive Office" },
  { key: "bpe2", id: 5, name: "Harness Brand Executive", roleKey: "operations", roleTemplateKey: "brand_partnerships", companyId: 2, position: "Brand & Partnerships Executive" },
  { key: "boe1", id: 6, name: "Harness Business Ops One", roleKey: "operations", roleTemplateKey: "business_operations", companyId: 1, position: "Business Operations Executive" },
  { key: "om", id: 7, name: "Harness Operations Manager", roleKey: "operations", roleTemplateKey: "operations_manager", companyId: 1, position: "Operations Manager - Audit & Tax" },
  { key: "tm", id: 8, name: "Harness Tax Manager", roleKey: "manager", roleTemplateKey: "staff_oversight", companyId: 1, position: "Tax Manager" },
  { key: "ta", id: 9, name: "Harness Tax Associate", roleKey: "employee", roleTemplateKey: "staff_basic", companyId: 1, position: "Tax Associate" },
  { key: "hrh", id: 10, name: "Harness Legacy Head", roleKey: "hr_head", position: "Head of HR" },
  { key: "pipe", id: 11, name: "Harness Pipeline Only", roleKey: "operations", roleTemplateKey: "crm_executive", companyId: 1, position: "Sr. Executive - Strategic Partnerships & Executive Office", deny: ["crmFull"] },
  { key: "full", id: 12, name: "Harness Full Only", roleKey: "operations", roleTemplateKey: "crm_executive", companyId: 1, position: "Sr. Executive - Strategic Partnerships & Executive Office", deny: ["crmPipeline"] },
  { key: "invited", id: 13, name: "Harness Invited Executive", roleKey: "operations", roleTemplateKey: "crm_executive", companyId: 1, position: "Sr. Executive - Strategic Partnerships & Executive Office", status: "invited" },
  { key: "boe2", id: 14, name: "Harness Business Ops Two", roleKey: "operations", roleTemplateKey: "business_operations", companyId: 2, position: "Business Operations Executive" },
  // No display name: a write must refuse SESSION_ACTOR_REQUIRED rather than take the actor from the body.
  { key: "nameless", id: 15, name: "", roleKey: "operations", roleTemplateKey: "crm_executive", companyId: 2, position: "Sr. Executive - Strategic Partnerships & Executive Office" },
  { key: "client", id: 16, name: "Harness Client Portal", roleKey: "client", roleTemplateKey: "client", companyId: 1, clientId: 7013, position: "Client" },
  // An exact Administrator (roleKey admin) WITHOUT a name: the only caller that passes the Settings rule of
  // routes 10 and 11 and still lacks a session name.
  { key: "anonadmin", id: 17, name: "", roleKey: "admin", position: "Administrator" },
];
const BY = Object.fromEntries(PEOPLE.map((p) => [p.key, p]));
const email = (p) => `${p.key}@fixture.test`;
const created0 = new Date().toISOString();
function accountsFixture() {
  return PEOPLE.map((p) => ({
    id: p.id, name: p.name, email: email(p), role: p.position, position: p.position, roleKey: p.roleKey,
    ...(p.roleTemplateKey ? { roleTemplateKey: p.roleTemplateKey } : {}),
    ...(p.companyId ? { companyId: p.companyId } : {}),
    allowedPages: null, clientId: p.clientId ?? null, capabilities: [],
    capabilityOverrides: { allow: [], deny: p.deny ? [...p.deny] : [] },
    status: p.status || "active", passwordHash: hash(PW), createdAt: created0, invitedBy: "crm-r1b harness",
  }));
}
// Templates. Every stage name carries the same phase in every template, so no phase gate is tripped.
const dT = (name) => ({ name, requires: "document" });
const mT = (name) => ({ name, requires: "message" });
const eT = (name) => ({ name, requires: "either" });
const stagesFor = () => ({ "Data Collection": [dT("Collect the documents"), mT("Confirm the figures")], Filing: [eT("File the return")] });
const phasesFor = () => ({ "data collection": "collection", filing: "internal" });
const tplFixture = (name, extra = {}) => ({ name, stages: stagesFor(), stagePhases: phasesFor(), builtin: false, archived: false, ...extra });
const PRESET_ID = "tpl_0123456789abcdef0123456789abcdef";
const TEMPLATE_ID_RE = /^tpl_[0-9a-f]{32}$/;
const N = { TAX: "Harness VAT Filing", BOOK: "Harness Monthly Books", PAY: "Harness Payroll Run", SETUP: "Harness Company Setup",
  ADVICE: "Harness Misc Advisory", NOCRM: "Harness Uncategorised", ARCH: "Harness Statutory Audit", PRESET: "Harness Preset Id",
  DEL: "Harness Deletable", REN: "Harness Renameable", TYPEONLY: "Harness Type Only" };
// 11 templates; one carries a preset id, so the first boot assigns 10.
const MAIN_TEMPLATES = [
  tplFixture(N.TAX, { recurring: true }),
  tplFixture(N.BOOK, { recurring: true }),
  tplFixture(N.PAY, { recurring: true }),
  tplFixture(N.SETUP),
  tplFixture(N.ADVICE),
  tplFixture(N.NOCRM, { recurring: true }),
  tplFixture(N.ARCH, { archived: true }),
  tplFixture(N.PRESET, { id: PRESET_ID }),
  tplFixture(N.DEL),
  tplFixture(N.REN),
  tplFixture(N.TYPEONLY),   // route 11 gives it a suggestedType and NO family: never ready
];
function makeDataDir(tag, { templates, records, sequence, settings, engagements } = {}) {
  const root = path.join(SCRATCH, tag);
  const DATA_DIR = path.join(root, "data"); const SESSION_DIR = path.join(root, "sessions");
  fs.mkdirSync(DATA_DIR, { recursive: true }); fs.mkdirSync(SESSION_DIR, { recursive: true });
  const accounts = accountsFixture();
  fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify(accounts, null, 1));
  fs.copyFileSync(ROLES_FIXTURE, path.join(DATA_DIR, "roles.json"));
  fs.writeFileSync(path.join(DATA_DIR, "account-sequence.json"), JSON.stringify({ highWater: Math.max(...accounts.map((a) => a.id)) }, null, 1));
  // A NON-crm ledger entry: counts below read only `crm` and `service` entries.
  fs.writeFileSync(path.join(DATA_DIR, "audit-log.json"), JSON.stringify([{ id: 1, ts: created0, actor: "Seeded Actor", actorAccountId: null,
    category: "system", message: "seeded decoy entry", facts: { recordId: 500 } }], null, 1));
  const d = { tag, root, DATA_DIR, SESSION_DIR,
    REC: path.join(DATA_DIR, "crm-records.json"), SEQ: path.join(DATA_DIR, "crm-sequence.json"),
    SET: path.join(DATA_DIR, "crm-settings.json"), TPL: path.join(DATA_DIR, "service-templates.json"),
    AUDIT: path.join(DATA_DIR, "audit-log.json"), NOTIFS: path.join(DATA_DIR, "notifications.json"),
    BACKUPS: path.join(DATA_DIR, "backups"), ENG: path.join(DATA_DIR, "engagements.json") };
  if (templates !== undefined) fs.writeFileSync(d.TPL, JSON.stringify(templates, null, 2));
  if (records !== undefined) fs.writeFileSync(d.REC, typeof records === "string" ? records : JSON.stringify(records, null, 2));
  if (sequence !== undefined) fs.writeFileSync(d.SEQ, JSON.stringify(sequence));
  if (settings !== undefined) fs.writeFileSync(d.SET, typeof settings === "string" ? settings : JSON.stringify(settings, null, 2));
  if (engagements !== undefined) fs.writeFileSync(d.ENG, JSON.stringify(engagements, null, 2));
  return d;
}
let DD = null;   // the DATA_DIR of the current phase

// ── rows ─────────────────────────────────────────────────────────────────────────────────────────
const rows = [];
let PHASE = "-";
const flat = (s) => String(s).replace(/\r?\n/g, "\\n").replace(/\t/g, "\\t");
const cap = (s, n = 320) => { const t = flat(s); return t.length > n ? `${t.slice(0, n)}…` : t; };
function check(cls, name, want, got, note = "") {
  rows.push({ cls, name: `${PHASE}: ${name}`, want: String(want), got: String(got), ok: String(want) === String(got), note: String(note || "") });
}
// A row that names more than one acceptable answer, because the contract admits more than one reading. The
// readings are printed in the want, and the report lists the row as ambiguous-tolerant.
function checkAny(cls, name, wants, got, note = "") {
  const ok = wants.map(String).includes(String(got));
  rows.push({ cls, name: `${PHASE}: ${name}`, want: wants.map(String).join("  OR  "), got: String(got), ok, note: String(note || ""), anyOf: true });
}
const T = (id, tag) => (id ?? `<${tag}>`);
const enc = (v) => encodeURIComponent(String(v));
const J = (v) => JSON.stringify(v === undefined ? null : v);
const sortedKeys = (o) => (o && typeof o === "object" && !Array.isArray(o) ? Object.keys(o).sort().join(",") : `not an object (${J(o)?.slice(0, 40)})`);
const isoWord = (s) => (typeof s === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(s) && Number.isFinite(Date.parse(s)) ? "iso" : J(s));
const deepEq = (a, b) => J(canon(a)) === J(canon(b));
function canon(v) {
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])]));
  return v;
}
// A key's value when the key is PRESENT (null included), else `absent`. `x?.k ?? "<absent>"` would print a correct
// null as missing, and no implementation could pass the row (folded in from the builder's copy, 22 Sep).
const own = (obj, key, absent = "<absent>") => (obj && typeof obj === "object" && Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : absent);
const JO = (obj, key, absent) => J(own(obj, key, absent));
// A template minus its id, with crm dropped when it is exactly { family: null, suggestedType: null } ("absent = both null").
const stripIdCrm = (t) => { const c = without(t, ["id"]); if (c && c.crm && typeof c.crm === "object" && own(c.crm, "family") === null && own(c.crm, "suggestedType") === null) delete c.crm; return c; };
const without = (o, keys) => { if (!o || typeof o !== "object") return o; const c = { ...o }; for (const k of keys) delete c[k]; return c; };

// ── HTTP (no keep-alive: a pooled socket to a server killed between phases must never be reused) ──
const crmCalls = [];
const REQUEST_TIMEOUT_MS = 30000;
class RequestTimeout extends Error {}
function httpReq(port, method, url, headers, bodyText, timeoutMs = REQUEST_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path: url, headers, agent: false }, (res) => {
      const chunks = []; res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString("utf8") }));
      res.on("error", reject);
    });
    req.on("error", reject);
    req.setTimeout(timeoutMs, () => req.destroy(new RequestTimeout(`timeout ${method} ${url}`)));
    if (bodyText !== undefined) req.write(bodyText);
    req.end();
  });
}
// A request that finds the server DEAD or never answered is a VERDICT (status 0 / "timeout"), not
// could-not-look; a connection failure while our server is alive is environmental and is rethrown.
const serverDeaths = [];
const hangs = [];
async function reach(method, url, headers, text) {
  const h = server;
  if (h?.hung) return { status: 0, headers: {}, text: "server hung earlier in this phase" };
  if (!h || h.exited) return { status: 0, headers: {}, text: `server not running (exited ${h?.exitCode ?? "-"})` };
  try { return await httpReq(h.port, method, url, headers, text); }
  catch (e) {
    if (e instanceof RequestTimeout) { h.hung = true; hangs.push(`${PHASE}: ${method} ${url}`); return { status: "timeout", headers: {}, text: e.message }; }
    for (let i = 0; i < 20 && !h.exited; i++) await sleep(100);
    if (h.exited) {
      if (!h.deathNoted) { h.deathNoted = true; serverDeaths.push(`${PHASE}: exited ${h.exitCode} after ${method} ${url}`); }
      return { status: 0, headers: {}, text: `server exited (${h.exitCode})` };
    }
    throw e;
  }
}
let cookies = {};
const signinFailures = [];
async function signIn(key) {
  const text = JSON.stringify({ email: email(BY[key]), password: PW });
  const r = await reach("POST", "/integrations/odoo/signin", { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text) }, text);
  const setCookie = [].concat(r.headers?.["set-cookie"] || [])[0] || "";
  return { status: r.status, cookie: setCookie.split(";")[0] };
}
async function cookieFor(key) {
  if (key in cookies) return cookies[key];
  const s = await signIn(key);
  if (s.status !== 200 || !s.cookie) { cookies[key] = null; signinFailures.push(`${PHASE}:${key}:${s.status}`); return null; }
  cookies[key] = s.cookie;
  return s.cookie;
}
async function callRaw(who, method, url, body, extraHeaders = {}) {
  const headers = { ...extraHeaders };
  let out;
  const cookie = who ? await cookieFor(who) : null;
  if (who && !cookie) out = { status: 0, json: null, text: `sign-in failed for ${who}` };
  else {
    if (cookie) headers.Cookie = cookie;
    let text;
    if (body !== undefined) { text = JSON.stringify(body); headers["Content-Type"] = "application/json"; headers["Content-Length"] = Buffer.byteLength(text); }
    const r = await reach(method, url, headers, text);
    let json = null; try { json = JSON.parse(r.text); } catch { json = null; }
    out = { status: r.status, json, text: r.text };
  }
  crmCalls.push({ phase: PHASE, who, method, url, status: out.status, json: out.json });
  return out;
}
// Every route-5 request's window on the mock's call sequence, so the run can say what a create sent to Odoo.
const createWindows = [];
async function callTracked(who, method, url, body, extraHeaders) {
  const from = mock.seq;
  const r = await callRaw(who, method, url, body, extraHeaders);
  if (method === "POST" && url.split("?")[0] === "/integrations/crm/opportunities") createWindows.push({ from, to: mock.seq, phase: PHASE, status: r.status });
  return r;
}
const ans = (r) => `${r.status} ${r.json?.code ?? "-"}`;
const why = (r) => cap(r.json?.error ?? (r.text || "").replace(/\s+/g, " ").slice(0, 70), 90);
const q = (params) => { const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])).toString(); return s ? `?${s}` : ""; };
const CLIENTS = "/integrations/crm/clients";
const OPPS = "/integrations/crm/opportunities";
const SERVICES = "/integrations/crm/services";
const LOOKUP = "/integrations/crm/clients/lookup";
const RATE = "/integrations/crm/exchange-rate";
const SETTINGS_SERVICES = "/integrations/odoo/services";
const opp = (id, tail = "") => `${OPPS}/${enc(id)}${tail}`;
const NEW_ROUTE_RE = /^\/integrations\/crm\/(?:opportunities|services|clients\/lookup|exchange-rate)(?:[/?]|$)/;

const call = (...a) => callTracked(...a);
// ── the store, read from the current DATA_DIR ────────────────────────────────────────────────────
const readBytes = (p) => { try { return fs.readFileSync(p); } catch { return null; } };
const sha = (b) => (b ? crypto.createHash("sha256").update(b).digest("hex").slice(0, 16) : "absent");
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return undefined; } };
const records = () => { const v = readJson(DD.REC); return Array.isArray(v) ? v : []; };
const recById = (id) => records().find((r) => r && r.id === id) || null;
const templatesOnDisk = () => { const v = readJson(DD.TPL); return Array.isArray(v) ? v : []; };
const tplIdOf = (name) => { const t = templatesOnDisk().find((x) => x?.name === name); return t && typeof t.id === "string" ? t.id : null; };
const auditEntries = () => { const v = readJson(DD.AUDIT); return Array.isArray(v) ? v : []; };
const notifications = () => { const v = readJson(DD.NOTIFS); return Array.isArray(v) ? v : []; };
const crmNotifs = () => notifications().filter((n) => String(n?.type || "").startsWith("crm_") || String(n?.dedupeKey || "").startsWith("crm:"));
const seqHigh = () => { const v = readJson(DD.SEQ); return v && Number.isInteger(v.highWater) ? v.highWater : (fs.existsSync(DD.SEQ) ? "unreadable" : "absent"); };
const ledgerCount = () => auditEntries().filter((e) => e?.category === "crm" || e?.category === "service").length;
// "Nothing is written": the four stores' bytes AND mtimes, the crm+service ledger entries AND the whole ledger's
// length, the number of files in DATA_DIR/backups, and the CRM notifications.
const mtime = (p) => { try { return String(fs.statSync(p).mtimeMs); } catch { return "absent"; } };
// The file's id (NTFS file index, reported as ino). Measured on this host: an in-place rewrite KEEPS it, a write to a
// temp file renamed over the target CHANGES it. So "the write was atomic" is observable on every successful write.
const fileId = (p) => { try { return String(fs.statSync(p, { bigint: true }).ino); } catch { return "absent"; } };
const atomicWord = (before, after) => (after === "absent" ? "absent" : before === "absent" ? "created" : before !== after ? "replaced (new file id)" : "rewritten in place (same file id)");
const backupCount = () => { try { return fs.statSync(DD.BACKUPS).isDirectory() ? fs.readdirSync(DD.BACKUPS).length : "not-a-dir"; } catch { return 0; } };
const fp = () => ({ rec: sha(readBytes(DD.REC)), seq: sha(readBytes(DD.SEQ)), set: sha(readBytes(DD.SET)), tpl: sha(readBytes(DD.TPL)),
  mt: [DD.REC, DD.SEQ, DD.SET, DD.TPL].map(mtime).join("|"), audit: ledgerCount(), auditAll: auditEntries().length, backups: backupCount(), notif: crmNotifs().length });
const fpWord = (a, b) => {
  const d = [];
  for (const [k, label] of [["rec", "records"], ["seq", "sequence"], ["set", "settings"], ["tpl", "templates"], ["mt", "mtime"], ["audit", "audit"],
    ["auditAll", "ledger"], ["backups", "backups"], ["notif", "notifications"]]) if (a[k] !== b[k]) d.push(label);
  return d.length ? `store=changed(${d.join("+")})` : "store=same";
};
const SETTLE_MS = 400;
async function eventually(read, ok, ms = 2000) {
  let v = read();
  for (let t = 0; t < ms && !ok(v); t += 100) { await sleep(100); v = read(); }
  return v;
}
const settle = () => sleep(SETTLE_MS);
// A refusal: the exact status and code, the vocabulary's error where asked, and nothing written.
let CRM_ERRORS = null;
async function refuse(cls, name, who, method, url, body, want, opts = {}) {
  if (who) await cookieFor(who);   // sign in first: the snapshot below must bracket the refused request alone
  const before = fp();
  const r = await call(who, method, url, body, opts.headers);
  if (opts.settle) await settle();
  const after = fp();
  const extra = opts.extra ? ` ${opts.extra(r)}` : "";
  check(cls, name, `${want}${opts.wantExtra ? ` ${opts.wantExtra}` : ""} store=same`, `${opts.statusOnly ? r.status : ans(r)}${extra} ${fpWord(before, after)}`, opts.note ?? why(r));
  return r;
}
// The Settings rule's refusal (routes 10 and 11): 403, NO code, this exact error.
const SETTINGS_REFUSAL = "Only the Administrator can use Settings.";
const settingsWord = (r) => (r.json && typeof r.json === "object" && !("code" in r.json) && r.json.error === SETTINGS_REFUSAL ? "settings-refusal" : `body=${cap(J(r.json), 70)}`);
// The shared ROUTE_AUTHORITY wrapper's refusal: 403, NO code, error === CRM_ERRORS.CAPABILITY_DISABLED (1a §1.9).
const wrapperWord = (r) => (!CRM_ERRORS ? "CRM_ERRORS absent" : r.json && typeof r.json === "object" && !("code" in r.json) && r.json.error === CRM_ERRORS.CAPABILITY_DISABLED ? "wrapper-refusal" : `body=${cap(J(r.json), 70)}`);
const errWord = (r) => (!CRM_ERRORS ? "CRM_ERRORS absent" : typeof r.json?.code === "string" && r.json.error === CRM_ERRORS[r.json.code] ? "error=vocab" : `error=${cap(J(r.json?.error ?? null), 60)}`);

// ── server lifecycle ─────────────────────────────────────────────────────────────────────────────
function childEnv(port, extra) {
  // BUILT FROM SCRATCH. Only what Windows/Node need to start a process is copied; everything the app reads is
  // named here, so no ODOO_*, CRM_*, proxy or credential variable of this shell can reach the server.
  const env = {};
  for (const k of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "windir", "WINDIR", "ComSpec", "COMSPEC", "PATHEXT", "SystemDrive",
    "SYSTEMDRIVE", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "OS", "HOME"]) {
    if (process.env[k] !== undefined) env[k] = process.env[k];
  }
  const tmp = path.join(SCRATCH, "tmp"); fs.mkdirSync(tmp, { recursive: true });
  Object.assign(env, {
    NODE_ENV: "development", DATA_DIR: DD.DATA_DIR, SESSION_DIR: DD.SESSION_DIR, API_PORT: String(port),
    DOTENV_CONFIG_PATH: path.join(SCRATCH, "no-such-dotenv", ".env"),
    ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "kozmandb", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
    SESSION_SECRET: `crm-r1b-${crypto.randomBytes(8).toString("hex")}`, ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
    APP_BASE_URL: "https://crm-r1b.fixture.test",
    AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
    AZURE_CLIENT_SECRET: "harness-dummy", AZURE_REDIRECT_URI: `http://127.0.0.1:${port}/auth/callback`,
    AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false",
    UID1723_KOZMAN_COMPANY_ID: "1", UID1723_BENCHMARK_COMPANY_ID: "2",
    HTTP_PROXY: TRAP_URL, HTTPS_PROXY: TRAP_URL, http_proxy: TRAP_URL, https_proxy: TRAP_URL,
    NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost", NODE_USE_ENV_PROXY: "1",   // fetch honours the proxy only with this flag
    TMP: tmp, TEMP: tmp, TMPDIR: tmp,
  });
  for (const [k, v] of Object.entries(extra)) { if (v === undefined) delete env[k]; else env[k] = v; }
  if (new URL(env.ODOO_URL).hostname !== "127.0.0.1") couldNotLook("ODOO_URL is not loopback");
  if (fs.existsSync(path.join(APP, ".env"))) couldNotLook("a .env file appeared in the app root; stopping before boot");
  return env;
}
async function boot(label, extra = {}, { mayCrash = false } = {}) {
  if (server) await stop();
  const port = await freePort();
  if (!(await portFree(port))) couldNotLook(`port ${port} is in use before boot ${label}`);
  const proc = spawn(process.execPath, ["server/index.js"], { cwd: APP, env: childEnv(port, extra), stdio: ["ignore", "pipe", "pipe"] });
  const h = { proc, logs: "", label, phase: PHASE, port, exited: false, exitCode: null, hung: false, deathNoted: false };
  proc.stdout.on("data", (d) => (h.logs += d)); proc.stderr.on("data", (d) => (h.logs += d));
  proc.on("exit", (code) => { h.exited = true; h.exitCode = code; });
  server = h; cookies = {};
  let upNow = false;
  const deadline = Date.now() + 60000;
  while (!upNow && Date.now() < deadline) {
    if (h.exited) break;
    try { const r = await httpReq(port, "GET", "/integrations/odoo/me", {}, undefined, 2000); if (r.status === 401 || r.status === 200) upNow = true; } catch {}
    if (!upNow) await sleep(250);
  }
  const tail = () => h.logs.split(/\r?\n/).slice(-25).join("\n");
  if (!upNow) {
    if (h.exited && mayCrash) { server = null; return { crashed: true, logs: h.logs, exitCode: h.exitCode }; }
    couldNotLook(`boot ${label}: the server did not come up${h.exited ? ` (exit ${h.exitCode})` : ""}`, tail());
  }
  if (/EADDRINUSE/.test(h.logs) || h.exited) couldNotLook(`boot ${label}: port ${port} — the server answering is not the one this run spawned.`, tail());
  const s = await signIn("admin");
  if (s.status !== 200 || !s.cookie) couldNotLook(`boot ${label}: the server on :${port} does not hold this run's fixture (sign-in ${s.status}).`, tail());
  cookies.admin = s.cookie;
  console.log(`  IDENTITY  boot ${label}: :${port} answers with this run's fixture (pid ${proc.pid}, DATA_DIR ${DD.tag})`);
  return h;
}
async function stop() {
  const h = server; server = null;
  if (!h) return;
  if (h.exited) {
    if (!h.deathNoted) { h.deathNoted = true; serverDeaths.push(`${h.phase} (boot ${h.label}): exited ${h.exitCode} before the phase ended`); }
    return;
  }
  h.proc.kill();
  for (let i = 0; i < 80 && !h.exited; i++) await sleep(125);
  if (!h.exited) couldNotLook(`the server from boot ${h.label} did not exit`);
}
async function waitLog(h, re, ms = 1500) {
  for (let t = 0; t < ms; t += 100) { if (re.test(h?.logs || "")) return; await sleep(100); }
}
const logLines = (h, marker) => (h?.logs || "").split(/\r?\n/).filter((x) => x.includes(marker)).map((l) => l.slice(l.indexOf(marker)).trim());
const logLine = (h, marker) => logLines(h, marker)[0] ?? `(no ${marker} line)`;
const TPL_LINE = "[crm] service templates:";
// CLARIFIED (§1.2): "When some ids are missing and others are duplicated, there is still exactly one line. It is the
// assignment line (the first or second form), with `; duplicate id(s) <id> on <m> templates, … — those templates are not
// offered to the CRM` appended, naming every duplicated id. With no id missing, the line is the first form with the
// duplicate note appended." The normaliser keeps k and the duplicate note (its items SORTED: their order is not
// stated) and hides <n>, whose reading (with ids before/after, all or unique) the other boot-line rows cover.
const DUP_NOTE_RE = /; duplicate id\(s\) (.+) — those templates are not offered to the CRM$/;
function tplLineWord(line) {
  let rest = String(line); let dup = "";
  const m = rest.match(DUP_NOTE_RE);
  if (m) { dup = `; duplicate id(s) ${m[1].split(",").map((x) => x.trim()).sort().join(", ")} — those templates are not offered to the CRM`; rest = rest.slice(0, m.index); }
  const a = rest.match(/^\[crm\] service templates: (\d+) with ids, (\d+) assigned now$/);
  return a ? `${TPL_LINE} <n> with ids, ${a[2]} assigned now${dup}` : String(line);
}
const SETTINGS_LINE = "[crm] settings=";
const STORE_LINE = "[crm] store=";
function censusRows(h) {
  const l = logLine(h, "[route-authority] mode=");
  const n = (re) => { const m = l.match(re); return m ? m[1] : "?"; };
  // 85 since rounds 2-3: + start-work, sign and the three engagement writes. 86 since round 4b: + the handover.
  // 91 since rounds 5-6: + the four renewal writes and PUT /integrations/crm/renewal-settings.
  // 92 since the role split (rebased onto 330b850): + POST /integrations/odoo/accounts/:id/status.
  // 84 with round 7 rebased onto it: - the old CRM screen's eight writes. 85 since round 8: + the delivery-row retire.
  check("CENSUS", "boot census declares the seven new write routes (73 at round 1a + 7, + 5 in rounds 2-3, + 1 in round 4b, + 5 in rounds 5-6, + the role split's status route, - 8 in round 7, + 1 in round 8)", "declared 85", `declared ${n(/\bdeclared (\d+)/)}`);
  check("CENSUS", "boot census is clean", "undeclared 0; stale 0; duplicates 0; class disagreements 0; measurement=ready",
    `undeclared ${n(/undeclared (\d+)/)}; stale ${n(/stale (\d+)/)}; duplicates ${n(/duplicates (\d+)/)}; class disagreements ${n(/class disagreements (\d+)/)}; measurement=${n(/measurement=(\w+)/)}`,
    "base-pass: the census is clean at round 1a; it must stay clean with seven more routes");
}
const backupsMatching = (re) => (fs.existsSync(DD.BACKUPS) && fs.statSync(DD.BACKUPS).isDirectory() ? fs.readdirSync(DD.BACKUPS) : []).filter((f) => re.test(f));
const TPL_BACKUP_RE = /^service-templates\.pre-template-ids\..+\.json$/;
const REC_BACKUP_RE = /^crm-records\.pre-malformed\..+\.json$/;
const SET_BACKUP_RE = /^crm-settings\.pre-malformed\..+\.json$/;

// ── modules the contract names (§1.11), imported from the tree under test ─────────────────────────
async function importFrom(rel) {
  const file = path.join(APP, ...rel.split("/"));
  if (!fs.existsSync(file)) return { mod: null, err: "module absent" };
  try { return { mod: await import(pathToFileURL(file).href), err: "" }; }
  catch (e) { return { mod: null, err: `import failed: ${cap(e?.message || e, 120)}` }; }
}
const fnOf = (m, name) => (typeof m.mod?.[name] === "function" ? m.mod[name] : null);
const safe = (fn) => { try { return fn(); } catch (e) { return `threw ${cap(e?.message || e, 60)}`; } };
const missing = (m, name) => (m.err || `${name} not exported`);
// A decision function answers { ok: true, value } or { ok: false, code } (§1.11).
const decisionWord = (r) => (r && typeof r === "object" && r.ok === true ? "ok" : r && typeof r === "object" && r.ok === false ? `refused ${r.code ?? "-"}` : `not a decision (${cap(J(r), 50)})`);

try { // everything below: a throw is could-not-look (exit 2), never a FAIL
PHASE = "M";
const core = await importFrom("server/crm-core.mjs");
const vocab = await importFrom("shared/crm-vocabulary.mjs");
const money = await importFrom("shared/crm-money.mjs");
const roster = await importFrom("server/company-account-reconciliation.mjs");
CRM_ERRORS = vocab.mod?.CRM_ERRORS && typeof vocab.mod.CRM_ERRORS === "object" ? vocab.mod.CRM_ERRORS : null;
const ISO0 = "2026-09-01T09:00:00.000Z";

// ── VOCAB — §1.1, every list: exact keys, exact labels, order; §1.11: "an ordered frozen array of {key,label}" ──
// READING: the parentheticals in §1.1 ("(recurring only)", "(one-time only)", "(a note is required)") are
// notes on the key, not part of the label; "EGP shown as LE" makes "LE" the label.
const LISTS = {
  CRM_STAGES: [["new", "New"], ["assessment", "Assessment"], ["proposition", "Proposition"], ["won", "Won"]],
  CRM_FAMILIES: [["tax", "Tax"], ["bookkeeping", "Bookkeeping"], ["payroll", "Payroll"], ["audit", "Audit"], ["corporate", "Corporate"], ["other", "Other"]],
  CRM_SALE_TYPES: [["recurring", "Recurring"], ["one_time", "One-time"]],
  CRM_BASES: [["per_year", "Per year"], ["per_month", "Per month"], ["per_quarter", "Per quarter"], ["total", "Total"]],
  CRM_SOURCES: [["referral", "Referral"], ["existing_client", "Existing client"], ["inbound", "Inbound"], ["outbound", "Outbound"]],
  CRM_LOST_REASONS: [["price", "Price"], ["went_elsewhere", "Went elsewhere"], ["not_needed", "No longer needed"], ["went_quiet", "Went quiet"], ["other", "Other"]],
  CRM_CURRENCIES: [["EGP", "LE"], ["AED", "AED"]],
};
for (const [name, want] of Object.entries(LISTS)) {
  const v = vocab.mod?.[name];
  const absent = vocab.err || `${name} not exported`;
  check("VOCAB", `${name}: keys and labels, in order`, J(want), Array.isArray(v) ? J(v.map((x) => [x?.key, x?.label])) : absent);
  check("VOCAB", `${name}: the array is frozen`, "frozen", Array.isArray(v) ? (Object.isFrozen(v) ? "frozen" : "not frozen") : absent);
  check("VOCAB", `${name}: every item is exactly { key, label }`, "all", Array.isArray(v) ? (v.every((x) => sortedKeys(x) === "key,label") ? "all" : `not all (${v.map(sortedKeys).join(" | ")})`) : absent);
}
// Every code the contract names for round 1b. The ones round 1a already had are not listed.
const NEW_CODES = ["TEMPLATE_IN_USE", "SETTINGS_UNAVAILABLE", "CLIENT_INVALID", "CLIENT_ARCHIVED", "SERVICES_INVALID", "SERVICE_UNKNOWN",
  "SERVICE_NOT_READY", "SERVICE_DUPLICATED", "SALE_INVALID", "AMOUNT_INVALID", "OPEN_OPPORTUNITY_EXISTS", "OPPORTUNITY_LOST",
  "TERM_NOT_EDITABLE", "TERM_INVALID", "STAGE_INVALID", "STAGE_UNCHANGED", "STAGE_LOCKED", "REASON_INVALID", "NOTE_REQUIRED",
  "NOTE_INVALID", "OPPORTUNITY_NOT_LOST", "RATE_INVALID", "DATE_INVALID"];
{
  const miss = CRM_ERRORS ? NEW_CODES.filter((c) => typeof CRM_ERRORS[c] !== "string" || !CRM_ERRORS[c].trim()) : null;
  check("VOCAB", "CRM_ERRORS has a message for every new round-1b code", "missing none", miss ? (miss.length ? `missing ${miss.join(",")}` : "missing none") : (vocab.err || "CRM_ERRORS absent"));
  check("VOCAB", "CRM_ERRORS.TEMPLATE_IN_USE is the contract's text (§1.2)", J("This service is used by CRM opportunities. Archive it instead."), J(CRM_ERRORS?.TEMPLATE_IN_USE ?? null));
  const nf = typeof vocab.mod?.CRM_NOTIFICATIONS?.newOpportunities === "function" ? vocab.mod.CRM_NOTIFICATIONS.newOpportunities : null;
  // READING (ambiguous): "<n> service(s)" is read as "1 service" / "2 services"; the literal "service(s)" is
  // also accepted, the same way the audit message writes opportunit(y|ies).
  checkAny("VOCAB", "CRM_NOTIFICATIONS.newOpportunities(name, 1)", ["New opportunity for Fixture Client Nine: 1 service.", "New opportunity for Fixture Client Nine: 1 service(s)."],
    nf ? safe(() => nf("Fixture Client Nine", 1)) : (vocab.err || "not exported"));
  checkAny("VOCAB", "CRM_NOTIFICATIONS.newOpportunities(name, 3)", ["New opportunity for Fixture Client Nine: 3 services.", "New opportunity for Fixture Client Nine: 3 service(s)."],
    nf ? safe(() => nf("Fixture Client Nine", 3)) : (vocab.err || "not exported"));
  const tabs = Array.isArray(vocab.mod?.CRM_TABS) ? vocab.mod.CRM_TABS : null;
  // All six flags: the Pipeline tab becomes available (§1.10) and the Clients tab stays; the other four arrive later.
  // Rounds 2-3: Engagements becomes available, and Handover and Workload are added (both available).
  // Rounds 5-6: Today, Renewals and Reports become available, so every tab is.
  check("VOCAB", "CRM_TABS: every tab is available (Today, Renewals and Reports since rounds 5-6)", "today=true pipeline=true renewals=true engagements=true clients=true reports=true handover=true workload=true",
    tabs ? ["today", "pipeline", "renewals", "engagements", "clients", "reports", "handover", "workload"].map((k) => `${k}=${JO(tabs.find((t) => t?.key === k), "available")}`).join(" ") : (vocab.err || "CRM_TABS absent"));
}

// ── MONEY — §1.4/§1.5, shared/crm-money.mjs ──────────────────────────────────────────────────────
{
  const av = fnOf(money, "annualValue");
  const pt = fnOf(money, "pipelineTotals");
  const cv = fnOf(money, "convertAedToEgp");
  const sale = (type, basis, amount, currency = "EGP") => ({ type, basis, amount, currency });
  for (const [s, want, note] of [
    [sale("recurring", "per_month", 1000), 12000], [sale("recurring", "per_quarter", 2500), 10000], [sale("recurring", "per_year", 7), 7],
    [sale("one_time", "total", 50000, "AED"), 50000], [sale("recurring", "per_month", 10000000000), 120000000000, "the largest amount: a safe integer"],
  ]) check("MONEY", `annualValue(${J(s)})`, String(want), av ? safe(() => String(av(s))) : missing(money, "annualValue"), note);
  // convertAedToEgp(aed, scaled) = round-half-up(aed × scaled / 10,000), in integers.
  for (const [aed, scaled, want, note] of [
    [1200, 134500, "16140"], [1, 5000, "1", "0.5 rounds UP"], [1, 4999, "0"], [3, 5000, "2", "1.5 rounds up"], [0, 134500, "0"],
    [5000, 1, "1", "0.5 rounds up"], [4999, 1, "0"], [1, 1, "0"],
    [119999987186, 99999999, "1199999859860001", "BigInt: a float computation answers 1199999859860002 here"],
    [120000000000, 99999999, "1199999988000000", "the largest single amount at the largest rate"],
  ]) check("MONEY", `convertAedToEgp(${aed}, ${scaled})`, want, cv ? safe(() => String(cv(aed, scaled))) : missing(money, "convertAedToEgp"), note || "");
  check("MONEY", "convertAedToEgp returns a number (an EGP integer the routes can serialise)", "number",
    cv ? safe(() => typeof cv(1200, 134500)) : missing(money, "convertAedToEgp"));
  // pipelineTotals(opportunities, exchangeRate). READING: each opportunity is passed as a route returns it
  // ({ type, basis, amount, currency, annualValue, ... }) AND with the stored `sale` object, so either
  // reading of the input works; the rate is passed as route 4's exchangeRate object.
  const o = (type, basis, amount, currency, extra = {}) => {
    const mult = basis === "per_month" ? 12 : basis === "per_quarter" ? 4 : 1;
    return { type, basis, amount, currency, annualValue: amount * mult, sale: { type, basis, amount, currency }, lost: null, stage: "new", ...extra };
  };
  const RATE_1345 = { rate: "13.45", scaled: 134500, asOf: "2026-09-01", updatedAt: ISO0 };
  const RATE_HALF = { rate: "0.5", scaled: 5000, asOf: "2026-09-02", updatedAt: ISO0 };
  const RATE_MAX = { rate: "9999.9999", scaled: 99999999, asOf: "2026-09-03", updatedAt: ISO0 };
  const TOT = (egp, aed, converted, total, rate, asOf) => J({ egp, aed, converted, total, rate, asOf });
  const got = (list, rate) => (pt ? safe(() => { const r = pt(list, rate); return J({ egp: r?.egp, aed: r?.aed, converted: r?.converted, total: r?.total, rate: r?.rate, asOf: r?.asOf }); }) : missing(money, "pipelineTotals"));
  check("MONEY", "pipelineTotals: EGP only, no rate", TOT(1000, 0, null, null, null, null), got([o("recurring", "per_year", 1000, "EGP")], null),
    "§1.5: without a rate, converted/total/rate/asOf are null");
  check("MONEY", "pipelineTotals: EGP + AED with a rate (13.45)", TOT(1000, 1200, 16140, 17140, "13.45", "2026-09-01"),
    got([o("recurring", "per_year", 1000, "EGP"), o("recurring", "per_month", 100, "AED")], RATE_1345));
  check("MONEY", "pipelineTotals: EGP + AED without a rate: AED separate, no total", TOT(1000, 1200, null, null, null, null),
    got([o("recurring", "per_year", 1000, "EGP"), o("recurring", "per_month", 100, "AED")], null));
  check("MONEY", "pipelineTotals: the AED SUM is converted once (two × 0.5 → 1, not 1 + 1)", TOT(0, 2, 1, 1, "0.5", "2026-09-02"),
    got([o("recurring", "per_year", 1, "AED"), o("one_time", "total", 1, "AED")], RATE_HALF));
  check("MONEY", "pipelineTotals: large AED at the largest rate, BigInt half-up", TOT(0, 119999987186, 1199999859860001, 1199999859860001, "9999.9999", "2026-09-03"),
    got([o("recurring", "per_month", 9999998932, "AED"), o("recurring", "per_year", 2, "AED")], RATE_MAX));
  check("MONEY", "pipelineTotals: nothing given, with a rate", TOT(0, 0, 0, 0, "13.45", "2026-09-01"), got([], RATE_1345));
  check("MONEY", "pipelineTotals: large EGP sums stay exact", TOT(240000000000, 0, null, null, null, null),
    got([o("recurring", "per_month", 10000000000, "EGP"), o("recurring", "per_month", 10000000000, "EGP")], null));
  // CLARIFIED (§1.5): "Every figure is computed in BigInt, and a figure above Number.MAX_SAFE_INTEGER is returned as
  // its exact decimal string, never as a rounded Number." J() prints a string with quotes, so the TYPE is graded too.
  check("MONEY", "pipelineTotals: past MAX_SAFE_INTEGER, converted and total are EXACT decimal strings (9 × AED 10,000,000,000/month + AED 5,006/year at 9999.9999)",
    TOT(0, 1080000005006, "10799999942059999", "10799999942059999", "9999.9999", "2026-09-03"),
    got([...Array.from({ length: 9 }, () => o("recurring", "per_month", 10000000000, "AED")), o("recurring", "per_year", 5006, "AED")], RATE_MAX),
    "the half-up result by BigInt (remainder 4994 rounds down); 10799999942059999 is not a double");
  check("MONEY", "pipelineTotals: a small case still returns Numbers", "number number number number",
    pt ? safe(() => { const r = pt([o("recurring", "per_year", 1000, "EGP"), o("recurring", "per_month", 100, "AED")], RATE_1345); return [r?.egp, r?.aed, r?.converted, r?.total].map((x) => typeof x).join(" "); }) : missing(money, "pipelineTotals"));
  {
    // 75,060 × EGP 120,000,000,000 + EGP 1 = 9,007,200,000,000,001: odd and above 2^53, so no double holds it.
    const many = Array.from({ length: 75060 }, () => o("recurring", "per_month", 10000000000, "EGP"));
    many.push(o("recurring", "per_year", 1, "EGP"));
    check("MONEY", "pipelineTotals: an EGP-only sum past 2^53 is exact, as a string (75,060 × 120,000,000,000 + 1)", TOT("9007200000000001", 0, null, null, null, null), got(many, null),
      "a double sum gives 9007200000000000");
  }
  check("MONEY", "pipelineTotals: the answer carries exactly egp, aed, converted, total, rate, asOf", "aed,asOf,converted,egp,rate,total",
    pt ? safe(() => sortedKeys(pt([o("recurring", "per_year", 1, "EGP")], RATE_1345))) : missing(money, "pipelineTotals"));
  check("MONEY", "pipelineTotals sums every opportunity it is GIVEN (a lost one included: filtering is the caller's)", TOT(3, 0, null, null, null, null),
    got([o("recurring", "per_year", 1, "EGP"), o("recurring", "per_year", 2, "EGP", { lost: { reasonKey: "price", note: null, at: ISO0, byAccountId: 4 } })], null),
    "READING of 'sums the annual values of the given opportunities'");
}

// ── STORE (pure) — §1.3 validateCrmRecords, opportunity shapes ───────────────────────────────────
const nk = fnOf(core, "normalizeClientName") || ((s) => String(s).toLowerCase());
const clientRec = (id, companyId, name, extra = {}) => ({ kind: "client", id, companyId, name, nameKey: nk(name), dubai: false, clientHandlerAccountId: 3,
  odooPartnerId: null, archived: false, version: 1, createdAt: ISO0, createdByAccountId: 1, updatedAt: ISO0, updatedByAccountId: 1, ...extra });
const H = (event, stage, at = ISO0, extra = {}) => ({ event, stage, at, byAccountId: 4, ...extra });
const oppRec = (id, extra = {}) => ({ kind: "opportunity", id, companyId: 1, clientId: 1, templateId: PRESET_ID, batchId: id, source: "referral",
  sale: { type: "recurring", basis: "per_month", amount: 1000, currency: "EGP" }, stage: "new", term: null, lost: null, existingAtCreation: false,
  history: [H("created", "new")], version: 1, createdAt: ISO0, createdByAccountId: 4, updatedAt: ISO0, updatedByAccountId: 4, ...extra });
{
  const v = fnOf(core, "validateCrmRecords");
  const base2 = [clientRec(1, 1, "Fixture Store Client One"), clientRec(2, 2, "Fixture Store Client Two")];
  const LOST_PRICE = { reasonKey: "price", note: null, at: ISO0, byAccountId: 4 };
  const won = (type, term, extra = {}) => ({ stage: "won", term, history: [H("created", "new"), H("moved", "won")], sale: { type, basis: type === "one_time" ? "total" : "per_month", amount: 1000, currency: "EGP" }, ...extra });
  const astral512 = "\u{1D538}".repeat(512); const astral513 = `${astral512}\u{1D538}`;
  const CASES = [
    ["a client and a plain opportunity", [...base2, oppRec(3)], true, "control"],
    ["an opportunity in company 2 for the company-2 client", [...base2, oppRec(3, { companyId: 2, clientId: 2 })], true, "control: same company"],
    ["clientId names a client of ANOTHER company", [...base2, oppRec(3, { clientId: 2 })], false],
    ["clientId names no record", [...base2, oppRec(3, { clientId: 99 })], false],
    ["clientId names an OPPORTUNITY, not a client", [...base2, oppRec(3), oppRec(4, { clientId: 3 })], false],
    ["clientId as a string", [...base2, oppRec(3, { clientId: "1" })], false],
    ["a term at stage new", [...base2, oppRec(3, { term: { start: "2026-10", months: 12 } })], false],
    ["stage won with term null", [...base2, oppRec(3, won("recurring", null))], false],
    ["won, recurring, with a one-time term", [...base2, oppRec(3, won("recurring", { end: "2026-12-31" }))], false],
    ["won, recurring, { start, months }", [...base2, oppRec(3, won("recurring", { start: "2026-10", months: 12 }))], true, "control"],
    ["won, one-time, { end }", [...base2, oppRec(3, won("one_time", { end: "2026-12-31" }))], true, "control"],
    ["won, recurring, months 121", [...base2, oppRec(3, won("recurring", { start: "2026-10", months: 121 }))], false],
    ["won, recurring, start 2026-13", [...base2, oppRec(3, won("recurring", { start: "2026-13", months: 12 }))], false],
    ["lost with reason other and note null", [...base2, oppRec(3, { lost: { ...LOST_PRICE, reasonKey: "other" }, history: [H("created", "new"), H("lost", "new", ISO0, { reasonKey: "other", note: null })] })], false],
    ["lost with reason other and a note", [...base2, oppRec(3, { lost: { ...LOST_PRICE, reasonKey: "other", note: "Chose another firm." }, history: [H("created", "new"), H("lost", "new", ISO0, { reasonKey: "other", note: "Chose another firm." })] })], true, "control"],
    ["lost with reason price and note null", [...base2, oppRec(3, { lost: LOST_PRICE, history: [H("created", "new"), H("lost", "new", ISO0, { reasonKey: "price", note: null })] })], true, "control"],
    ["lost note of 513 code points", [...base2, oppRec(3, { lost: { ...LOST_PRICE, note: astral513 }, history: [H("created", "new"), H("lost", "new", ISO0, { reasonKey: "price", note: astral513 })] })], false],
    ["lost note of 512 code points", [...base2, oppRec(3, { lost: { ...LOST_PRICE, note: astral512 }, history: [H("created", "new"), H("lost", "new", ISO0, { reasonKey: "price", note: astral512 })] })], true, "control"],
    ["lost note on two lines", [...base2, oppRec(3, { lost: { ...LOST_PRICE, note: "a\nb" }, history: [H("created", "new"), H("lost", "new", ISO0, { reasonKey: "price", note: "a\nb" })] })], false],
    ["a lost history entry without reasonKey", [...base2, oppRec(3, { lost: LOST_PRICE, history: [H("created", "new"), H("lost", "new", ISO0, { note: null })] })], false],
    ["templateId not well-formed", [...base2, oppRec(3, { templateId: "tpl_XYZ" })], false],
    ["templateId well-formed, template absent (a display state, not malformed)", [...base2, oppRec(3, { templateId: `tpl_${"ab".repeat(16)}` })], true, "control"],
    ["amount 0", [...base2, oppRec(3, { sale: { type: "recurring", basis: "per_month", amount: 0, currency: "EGP" } })], false],
    ["amount 10,000,000,001", [...base2, oppRec(3, { sale: { type: "recurring", basis: "per_month", amount: 10000000001, currency: "EGP" } })], false],
    ["amount 1.5", [...base2, oppRec(3, { sale: { type: "recurring", basis: "per_month", amount: 1.5, currency: "EGP" } })], false],
    ["amount 10,000,000,000", [...base2, oppRec(3, { sale: { type: "recurring", basis: "per_month", amount: 10000000000, currency: "EGP" } })], true, "control"],
    ["currency USD", [...base2, oppRec(3, { sale: { type: "recurring", basis: "per_month", amount: 1000, currency: "USD" } })], false],
    ["recurring with basis total", [...base2, oppRec(3, { sale: { type: "recurring", basis: "total", amount: 1000, currency: "EGP" } })], false],
    ["one-time with basis per_quarter", [...base2, oppRec(3, { sale: { type: "one_time", basis: "per_quarter", amount: 1000, currency: "EGP" } })], false],
    ["one-time with basis per_month (CLARIFIED 22 Sep: total only)", [...base2, oppRec(3, { sale: { type: "one_time", basis: "per_month", amount: 1000, currency: "EGP" } })], false],
    ["source not a key", [...base2, oppRec(3, { source: "friend" })], false],
    ["stage not a key", [...base2, oppRec(3, { stage: "signed" })], false],
    ["history empty", [...base2, oppRec(3, { history: [] })], false],
    ["history's first entry is not created", [...base2, oppRec(3, { history: [H("moved", "new")] })], false],
    ["a history event outside created/moved/lost/reopened", [...base2, oppRec(3, { history: [H("created", "new"), H("archived", "new")] })], false],
    ["existingAtCreation not a boolean", [...base2, oppRec(3, { existingAtCreation: "yes" })], false],
    ["batchId 0", [...base2, oppRec(3, { batchId: 0 })], false],
    ["an opportunity id equal to a client id", [...base2, oppRec(1)], false],
    ["an engagement record without the engagement shape (an opportunity relabelled)", [...base2, { ...oppRec(3), kind: "engagement" }], false],
  ];
  for (const [what, value, want, note] of CASES) {
    check("STORE", `validateCrmRecords: ${what}`, want ? "ok" : "refused", v ? safe(() => { const r = v(value); return r?.ok === true ? "ok" : r?.ok === false ? "refused" : `answer ${cap(J(r), 40)}`; }) : missing(core, "validateCrmRecords"),
      note || (want ? "" : "base-pass: round 1a's validator refuses EVERY opportunity (unknown kind); the 'ok' controls in this class fail at base, and each refused case differs from a control by one defect"));
  }
}

// ── NOTE / TERM / SALE / STAGE / RATE / SETTINGS / DAYS / TEMPLATE-ID (pure) — §1.7, §1.8, §1.11 ──
{
  const vn = fnOf(core, "validateNote");
  const A512 = "\u{1D538}".repeat(512);
  for (const [raw, want, label] of [
    ["Client asked for a lower fee.", "ok", "a plain note"], [`  ${A512}  `, "ok", "512 code points inside spaces (the bound is after trimming)"],
    [`${A512}\u{1D538}`, "refused NOTE_INVALID", "513 code points: refused, never truncated"], ["line one\nline two", "refused NOTE_INVALID", "two lines"],
    ["tab\there", "refused NOTE_INVALID", "a control character"], ["a\u2028b", "refused NOTE_INVALID", "a line separator"],
    ["a\u2029b", "refused NOTE_INVALID", "a paragraph separator"], ["zero\u200Bwidth", "refused NOTE_INVALID", "a format character (U+200B)"],
    [42, "refused NOTE_INVALID", "not a string"],
  ]) check("NOTE", `validateNote: ${label}`, want, vn ? safe(() => decisionWord(vn(raw))) : missing(core, "validateNote"));
  // Blank: refused; the code (NOTE_REQUIRED vs NOTE_INVALID) depends on the route, so only refusal is graded.
  for (const [raw, label] of [["", "empty"], ["    ", "blank"], [undefined, "absent"]]) {
    check("NOTE", `validateNote: ${label} is refused`, "refused", vn ? safe(() => (vn(raw)?.ok === false ? "refused" : decisionWord(vn(raw)))) : missing(core, "validateNote"));
  }
  const vt = fnOf(core, "validateTerm");
  for (const [type, term, want, label] of [
    ["recurring", { start: "2026-07", months: 12 }, "ok", "recurring, a month and 12 months"],
    ["recurring", { start: "2000-01", months: 1 }, "ok", "the earliest month, 1 month"], ["recurring", { start: "2100-12", months: 120 }, "ok", "the latest month, 120 months"],
    ["recurring", { start: "2026-07", months: 0 }, "refused TERM_INVALID", "months 0"], ["recurring", { start: "2026-07", months: 121 }, "refused TERM_INVALID", "months 121"],
    ["recurring", { start: "2026-07", months: 1.5 }, "refused TERM_INVALID", "months 1.5"], ["recurring", { start: "2026-07", months: "12" }, "refused TERM_INVALID", "months as a string"],
    ["recurring", { start: "2026-13", months: 12 }, "refused TERM_INVALID", "month 13"], ["recurring", { start: "2026-00", months: 12 }, "refused TERM_INVALID", "month 00"],
    ["recurring", { start: "1999-12", months: 12 }, "refused TERM_INVALID", "year 1999"], ["recurring", { start: "2101-01", months: 12 }, "refused TERM_INVALID", "year 2101"],
    ["recurring", { start: "2026-7", months: 12 }, "refused TERM_INVALID", "a one-digit month"], ["recurring", { end: "2026-12-31" }, "refused TERM_INVALID", "a one-time term on a recurring sale"],
    ["recurring", { start: "2026-07", months: 12, end: "2027-06-30" }, "refused TERM_INVALID", "an extra key"], ["recurring", null, "refused TERM_INVALID", "null"],
    ["one_time", { end: "2026-12-31" }, "ok", "one-time, a real date"], ["one_time", { end: "2028-02-29" }, "ok", "29 Feb of a leap year"],
    ["one_time", { end: "2000-01-01" }, "ok", "the earliest date"], ["one_time", { end: "2100-12-31" }, "ok", "the latest date"],
    ["one_time", { end: "2026-02-29" }, "refused TERM_INVALID", "29 Feb of a common year"], ["one_time", { end: "2026-04-31" }, "refused TERM_INVALID", "31 April"],
    ["one_time", { end: "1999-12-31" }, "refused TERM_INVALID", "1999"], ["one_time", { end: "2101-01-01" }, "refused TERM_INVALID", "2101"],
    ["one_time", { start: "2026-07", months: 12 }, "refused TERM_INVALID", "a recurring term on a one-time sale"],
    ["one_time", { end: "2026-12-31", note: "x" }, "refused TERM_INVALID", "an extra key"], ["one_time", { end: "2026-12-31T00:00:00Z" }, "refused TERM_INVALID", "a timestamp, not a date"],
  ]) check("TERM", `validateTerm(${type}): ${label}`, want, vt ? safe(() => decisionWord(vt(type, term))) : missing(core, "validateTerm"));
  const vs = fnOf(core, "validateSale");
  for (const [s, want, label, note] of [
    [{ type: "recurring", basis: "per_month", amount: 1000, currency: "EGP" }, "ok", "recurring per_month"],
    [{ type: "recurring", basis: "per_quarter", amount: 10000000000, currency: "AED" }, "ok", "recurring per_quarter, the largest amount"],
    [{ type: "one_time", basis: "total", amount: 1, currency: "EGP" }, "ok", "one-time total, amount 1"],
    [{ type: "one_time", basis: "per_year", amount: 100, currency: "EGP" }, "refused SALE_INVALID", "one-time per_year", "CLARIFIED 22 Sep: a one-time sale's only basis is total"],
    [{ type: "one_time", basis: "per_month", amount: 100, currency: "EGP" }, "refused SALE_INVALID", "one-time per_month", "CLARIFIED 22 Sep: a one-time sale's only basis is total"],
    [{ type: "recurring", basis: "total", amount: 1000, currency: "EGP" }, "refused SALE_INVALID", "recurring total"],
    [{ type: "one_time", basis: "per_quarter", amount: 1000, currency: "EGP" }, "refused SALE_INVALID", "one-time per_quarter"],
    [{ type: "monthly", basis: "per_month", amount: 1000, currency: "EGP" }, "refused SALE_INVALID", "type not a key"],
    [{ type: "recurring", basis: "weekly", amount: 1000, currency: "EGP" }, "refused SALE_INVALID", "basis not a key"],
    [{ type: "recurring", basis: "per_month", amount: 0, currency: "EGP" }, "refused AMOUNT_INVALID", "amount 0"],
    [{ type: "recurring", basis: "per_month", amount: 10000000001, currency: "EGP" }, "refused AMOUNT_INVALID", "amount 10,000,000,001"],
    [{ type: "recurring", basis: "per_month", amount: 1.5, currency: "EGP" }, "refused AMOUNT_INVALID", "amount 1.5"],
    [{ type: "recurring", basis: "per_month", amount: "1000", currency: "EGP" }, "refused AMOUNT_INVALID", "amount as a string"],
    [{ type: "recurring", basis: "per_month", amount: 1000, currency: "USD" }, "refused SALE_INVALID", "currency USD"],
    [{ type: "recurring", basis: "per_month", amount: 1000, currency: "LE" }, "refused SALE_INVALID", "the currency LABEL, not the key"],
    [{ type: "monthly", basis: "per_month", amount: 0, currency: "EGP" }, "refused SALE_INVALID", "ORDER: type before amount"],
    [{ type: "recurring", basis: "per_month", amount: 0, currency: "USD" }, "refused AMOUNT_INVALID", "ORDER: amount before currency"],
  ]) check("SALE", `validateSale: ${label}`, want, vs ? safe(() => decisionWord(vs(s))) : missing(core, "validateSale"), note || "");
  const dm = fnOf(core, "decideStageMove");
  const LOST = { reasonKey: "price", note: null, at: ISO0, byAccountId: 4 };
  const TERM_R = { start: "2026-10", months: 12 };
  for (const [a, want, label] of [
    [{ stage: "new", lost: null, to: "assessment", type: "recurring" }, "ok", "new → assessment"],
    [{ stage: "proposition", lost: null, to: "new", type: "recurring" }, "ok", "proposition → new (backwards, Q19)"],
    [{ stage: "assessment", lost: null, to: "won", type: "recurring", term: TERM_R }, "ok", "assessment → won with a recurring term"],
    [{ stage: "new", lost: null, to: "won", type: "one_time", term: { end: "2026-12-31" } }, "ok", "new → won with a one-time term"],
    [{ stage: "new", lost: LOST, to: "assessment", type: "recurring" }, "refused OPPORTUNITY_LOST", "a lost opportunity"],
    [{ stage: "new", lost: null, to: "signed", type: "recurring" }, "refused STAGE_INVALID", "to 'signed' (round 2)"],
    [{ stage: "new", lost: null, to: "Won", type: "recurring" }, "refused STAGE_INVALID", "to the LABEL 'Won'"],
    [{ stage: "new", lost: null, to: "new", type: "recurring" }, "refused STAGE_UNCHANGED", "to the current stage"],
    [{ stage: "won", lost: null, to: "proposition", type: "recurring" }, "refused STAGE_LOCKED", "from won"],
    [{ stage: "new", lost: null, to: "won", type: "recurring" }, "refused TERM_INVALID", "to won without a term"],
    [{ stage: "new", lost: null, to: "won", type: "recurring", term: { end: "2026-12-31" } }, "refused TERM_INVALID", "to won with the other type's term"],
    [{ stage: "new", lost: null, to: "assessment", type: "recurring", term: TERM_R }, "refused FIELD_INVALID", "a term on a move that is not to won"],
    [{ stage: "new", lost: LOST, to: "signed", type: "recurring" }, "refused OPPORTUNITY_LOST", "ORDER: lost before STAGE_INVALID"],
    [{ stage: "won", lost: null, to: "won", type: "recurring", term: TERM_R }, "refused STAGE_UNCHANGED", "ORDER: unchanged before locked"],
    [{ stage: "won", lost: null, to: "new", type: "recurring", term: TERM_R }, "refused STAGE_LOCKED", "ORDER: locked before FIELD_INVALID"],
  ]) check("STAGE", `decideStageMove: ${label}`, want, dm ? safe(() => decisionWord(dm(a))) : missing(core, "decideStageMove"));
  // parseExchangeRate: READING — the value's shape is not named; `scaled` is read from value.scaled, or the
  // value itself when it is a number.
  const pr = fnOf(core, "parseExchangeRate");
  const rateWord = (r) => (r?.ok === true ? `ok scaled=${typeof r.value === "number" ? r.value : r.value?.scaled}` : decisionWord(r));
  for (const [raw, want] of [
    ["13.45", "ok scaled=134500"], ["1", "ok scaled=10000"], ["0.0001", "ok scaled=1"], ["9999.9999", "ok scaled=99999999"], ["36.7", "ok scaled=367000"],
    [13.45, "ok scaled=134500"], [1.1, "ok scaled=11000"],
    ["0", "refused RATE_INVALID"], ["0.0000", "refused RATE_INVALID"], [0, "refused RATE_INVALID"], ["10000", "refused RATE_INVALID"],
    ["1.23456", "refused RATE_INVALID"], ["-1", "refused RATE_INVALID"], ["1e2", "refused RATE_INVALID"], ["", "refused RATE_INVALID"],
    ["13.", "refused RATE_INVALID"], [".5", "refused RATE_INVALID"], ["abc", "refused RATE_INVALID"], [true, "refused RATE_INVALID"], [10000, "refused RATE_INVALID"],
  ]) check("RATE", `parseExchangeRate(${J(raw)})`, want, pr ? safe(() => rateWord(pr(raw))) : missing(core, "parseExchangeRate"));
  const vcs = fnOf(core, "validateCrmSettings");
  const GOOD_RATE = { rate: "13.45", scaled: 134500, asOf: "2026-09-01", updatedAt: ISO0, updatedByAccountId: 1 };
  for (const [value, want, label] of [
    [{ version: 0, exchangeRate: null }, "ok", "the absent-file value"], [{ version: 4, exchangeRate: GOOD_RATE }, "ok", "a stored rate"],
    [{ version: 4, exchangeRate: { ...GOOD_RATE, scaled: 134000 } }, "refused", "rate and scaled disagree"],
    [{ version: 4, exchangeRate: { ...GOOD_RATE, rate: "0", scaled: 0 } }, "refused", "rate zero"],
    [{ version: -1, exchangeRate: null }, "refused", "version -1"], [{ version: 1.5, exchangeRate: null }, "refused", "version 1.5"],
    [[], "refused", "an array"], [{ version: 1, exchangeRate: { ...GOOD_RATE, asOf: "2026-02-30" } }, "refused", "asOf not a real date"],
    [{ version: 1, exchangeRate: { ...GOOD_RATE, updatedByAccountId: 0 } }, "refused", "updatedByAccountId 0"],
    [{ version: 1, exchangeRate: { ...GOOD_RATE, rate: 13.45 } }, "refused", "rate stored as a number, not a decimal string"],
  ]) check("SETTINGS-STORE", `validateCrmSettings: ${label}`, want, vcs ? safe(() => { const r = vcs(value); return r?.ok === true ? "ok" : r?.ok === false ? "refused" : `answer ${cap(J(r), 40)}`; }) : missing(core, "validateCrmSettings"));
  const dis = fnOf(core, "daysInStage");
  const T0 = Date.UTC(2026, 8, 1, 12, 0, 0); const DAY = 86400000; const HOUR = 3600000;
  const at = (ms) => new Date(ms).toISOString();
  const hc = [H("created", "new", at(T0))];
  const hm = [...hc, H("moved", "assessment", at(T0 + 10 * DAY))];
  const hl = [...hm, H("lost", "assessment", at(T0 + 15 * DAY), { reasonKey: "price", note: null })];
  const hr = [...hl, H("reopened", "assessment", at(T0 + 18 * DAY), { note: "Back." })];
  for (const [hist, now, want, label] of [
    [hc, T0 + 20 * DAY + 5 * HOUR, "20", "since created"], [hm, T0 + 20 * DAY + 5 * HOUR, "10", "since the last move"],
    [hl, T0 + 20 * DAY + 5 * HOUR, "10", "a lost event does NOT restart the clock"], [hr, T0 + 20 * DAY + 5 * HOUR, "2", "a reopen restarts it"],
    [hc, T0 + 14 * DAY + 23 * HOUR + 59 * 60000, "14", "whole days, floor"], [hc, T0, "0", "the same instant"], [hc, T0 + 15 * DAY, "15", "exactly 15 days"],
  ]) check("DAYS", `daysInStage: ${label}`, want, dis ? safe(() => String(dis(hist, now))) : missing(core, "daysInStage"));
  const iti = fnOf(core, "isTemplateId");
  for (const [v, want] of [[PRESET_ID, true], [`tpl_${"A".repeat(32)}`, false], [`tpl_${"a".repeat(31)}`, false], [`tpl_${"a".repeat(33)}`, false],
    [`TPL_${"a".repeat(32)}`, false], [`tpl_${"g".repeat(32)}`, false], [`tpl-${"a".repeat(32)}`, false], [null, false], [42, false]]) {
    check("TEMPLATE-ID", `isTemplateId(${J(v)})`, String(want), iti ? safe(() => String(iti(v))) : missing(core, "isTemplateId"));
  }
  const nti = fnOf(core, "newTemplateId");
  check("TEMPLATE-ID", "newTemplateId: 200 calls give 200 distinct 'tpl_' + 32 lowercase hex ids", "200 well-formed, 200 distinct",
    nti ? safe(() => { const l = Array.from({ length: 200 }, () => nti()); return `${l.filter((x) => TEMPLATE_ID_RE.test(String(x))).length} well-formed, ${new Set(l).size} distinct`; }) : missing(core, "newTemplateId"));
  // templateIdProblems(list): its answer's SHAPE is not named. READING: "no problem" is an empty answer (an
  // empty array, an object of empty lists, null or false) and a problem is a non-empty one.
  const tip = fnOf(core, "templateIdProblems");
  const emptyish = (x) => x == null || x === false || x === 0 || (Array.isArray(x) && x.length === 0) || (typeof x === "object" && !Array.isArray(x) && Object.values(x).every(emptyish));
  const tl = (id, name) => ({ name, stages: stagesFor(), ...(id === undefined ? {} : { id }) });
  for (const [list, want, label] of [
    [[tl(PRESET_ID, "A"), tl(`tpl_${"b".repeat(32)}`, "B")], "none", "two unique well-formed ids"],
    [[tl(PRESET_ID, "A"), tl(PRESET_ID, "B")], "some", "a duplicated id"],
    [[tl(PRESET_ID, "A"), tl(undefined, "B")], "some", "a template without an id"],
    [[tl(PRESET_ID, "A"), tl("tpl_XYZ", "B")], "some", "a malformed id"],
  ]) check("TEMPLATE-ID", `templateIdProblems: ${label}`, want, tip ? safe(() => (emptyish(tip(list)) ? "none" : "some")) : missing(core, "templateIdProblems"));
}

// ── Q87 — desiredRosterAccounts maps the SHORT title, both dash forms, both companies (§0 Q87, §1.12) ──
// CONTROLS: this behaviour already exists at round 1a (company-account-reconciliation.mjs rewrites the short
// title to the long one before the lookup), so these rows are EXPECTED to pass on the base. They pin it.
{
  const dra = fnOf(roster, "desiredRosterAccounts");
  const HDR = ["#", "Name", "Email", "Position", "Status", "Department"];
  const sheets = [{ name: "Head Office", rows: [
    ["Kozman User Accounts"], HDR,
    ["1", "Fixture Exec One", "exec1@fixture.test", "Sr. Executive - Strategic Partnerships", "Active", "Partnerships"],
    ["2", "Fixture Exec Two", "exec2@fixture.test", "Sr. Executive – Strategic Partnerships", "Active", "Partnerships"],
    ["3", "Fixture Exec Five", "exec5@fixture.test", "Sr. Executive - Strategic Partnerships & Executive Office", "Active", "Partnerships"],
    ["4", "Fixture Associate One", "assoc1@fixture.test", "Tax Associate", "Active", "Tax"],
    ["Benchmark User Accounts"], HDR,
    ["1", "Fixture Exec Three", "exec3@fixture.test", "Sr. Executive - Strategic Partnerships", "Active", "Partnerships"],
    ["2", "Fixture Exec Four", "exec4@fixture.test", "Sr. Executive – Strategic Partnerships", "Active", "Partnerships"],
    ["3", "Fixture Accountant One", "acct1@fixture.test", "Accountant", "Active", "Accounting"],
  ] }];
  const out = dra ? safe(() => dra(sheets, { kozman: 1, benchmark: 2 })) : null;
  const row = (em) => (out && typeof out === "object" ? (out.desired || []).find((x) => x.email === em) : null);
  const word = (em) => (!dra ? missing(roster, "desiredRosterAccounts") : typeof out === "string" ? out : row(em) ? `company=${row(em).companyId} template=${row(em).roleTemplateKey}` : "not desired");
  for (const [em, company, how] of [["exec1@fixture.test", 1, "Kozman, hyphen"], ["exec2@fixture.test", 1, "Kozman, en dash U+2013"],
    ["exec3@fixture.test", 2, "Benchmark, hyphen"], ["exec4@fixture.test", 2, "Benchmark, en dash U+2013"]]) {
    check("Q87", `short title "Sr. Executive - Strategic Partnerships" (${how}) → crm_executive`, `company=${company} template=crm_executive`, word(em),
      "base-pass: already true at round 1a (company-account-reconciliation.mjs:144 rewrites the short title; BUILDER EDIT: the line was cited as 143); a control pinning it");
  }
  check("Q87", "control: the long title (Kozman) → crm_executive", "company=1 template=crm_executive", word("exec5@fixture.test"), "base-pass: control");
  check("Q87", "control: a non-CRM title is not crm_executive (Kozman Tax Associate)", "company=1 template=staff_basic", word("assoc1@fixture.test"), "base-pass: control, shows the function can answer something else");
  check("Q87", "control: a non-CRM title is not crm_executive (Benchmark Accountant)", "company=2 template=staff_basic", word("acct1@fixture.test"), "base-pass: control");
}

// ── CENSUS (text) — every new write declared in docs/uid1620-expected-route-policy.mjs (§1.8) ─────────
{
  const f = path.join(APP, "docs", "uid1620-expected-route-policy.mjs");
  const text = fs.existsSync(f) ? fs.readFileSync(f, "utf8") : "";
  // The parameter name is not graded (":id" / ":templateId" are the contract's; any name is accepted).
  const declares = (method, pathRe, capKey) => new RegExp(`capability\\(\\s*"${method} ${pathRe}"\\s*,\\s*(?:"${capKey}"|\\[\\s*"${capKey}"\\s*\\])\\s*\\)`).test(text);
  for (const [method, p, re, capKey] of [
    ["POST", "/integrations/crm/opportunities", "\\/integrations\\/crm\\/opportunities", "crmPipeline"],
    ["PATCH", "/integrations/crm/opportunities/:id", "\\/integrations\\/crm\\/opportunities\\/:[A-Za-z]+", "crmPipeline"],
    ["POST", "/integrations/crm/opportunities/:id/stage", "\\/integrations\\/crm\\/opportunities\\/:[A-Za-z]+\\/stage", "crmPipeline"],
    ["POST", "/integrations/crm/opportunities/:id/lost", "\\/integrations\\/crm\\/opportunities\\/:[A-Za-z]+\\/lost", "crmPipeline"],
    ["POST", "/integrations/crm/opportunities/:id/reopen", "\\/integrations\\/crm\\/opportunities\\/:[A-Za-z]+\\/reopen", "crmPipeline"],
    ["PUT", "/integrations/crm/exchange-rate", "\\/integrations\\/crm\\/exchange-rate", "crmFull"],
    ["PATCH", "/integrations/crm/services/:templateId", "\\/integrations\\/crm\\/services\\/:[A-Za-z]+", "crmFull"],
  ]) check("CENSUS", `expected-route-policy declares ${method} ${p} → ${capKey}`, "declared", text ? (declares(method, re, capKey) ? "declared" : "absent") : "file absent");
  check("CENSUS", "expected-route-policy declares no DELETE under /integrations/crm (Q37: archived, never deleted)", "none",
    /"DELETE \/integrations\/crm\//.test(text) ? "declared" : "none", "base-pass: true at round 1a; guards against a delete route arriving with 1b");
}

// ══ PHASE T1 — main DATA_DIR, CRM_ROLLOUT unset (the Administrator only) ═════════════════════════════
PHASE = "T1";
// Delivery engagement rows (§1.6 step 2: a row whose clientId equals the client's odooPartnerId, ANY status).
//   #1 names partner 7011 under a clientName that is NOT the CRM client's name, and is "completed": only a match
//      on the partner id, whatever the status, makes that client existing.
//   #2 has clientId null: an implementation that compares null with an unlinked client's null partner would make
//      every unlinked client existing.
//   #3 carries an UNLINKED CRM client's exact name ("Fixture Client Alderwood") under another partner id: a match
//      by name would make that client existing.
const ENG_BASE = { leadId: null, service: N.TAX, managerId: null, companyId: 1, type: "retainer", cadence: "monthly", termStart: "2025-01",
  durationMonths: 12, durationConfirmed: true, ongoing: false, closingOffsetDays: 7, generatedPeriods: [], createdAt: ISO0, lastRun: null };
const ENG_ROWS = [
  { id: 1, ...ENG_BASE, clientName: "Fixture Delivery Name Seven Zero One One", clientId: 7011, projectId: 5099, status: "completed" },
  { id: 2, ...ENG_BASE, clientName: "Fixture Unlinked Delivery", clientId: null, projectId: null, termStart: null, status: "pending" },
  { id: 3, ...ENG_BASE, clientName: "Fixture Client Alderwood", clientId: 7999, projectId: 5098, status: "paused" },
];
const MAIN = makeDataDir("main", { templates: MAIN_TEMPLATES, engagements: ENG_ROWS });
DD = MAIN;
// ── the proxy trap's POSITIVE control: node, with the server's exact environment, fetching and axios-getting a
// reserved never-resolving host. Both must land in the trap (so the run-wide "nothing left loopback" row can fail).
const TRAP_PROBE_HOST = "crm-r1b-trap-probe.invalid";
{
  PHASE = "T1";
  const before = trapped.length;
  const script = `const a = await fetch("http://${TRAP_PROBE_HOST}/fetch").then((r) => "fetch " + r.status, (e) => "fetch " + (e.cause?.code || e.message));
let b = "axios not loaded"; try { const axios = (await import("axios")).default; b = await axios.get("http://${TRAP_PROBE_HOST}/axios").then((r) => "axios " + r.status, (e) => "axios " + (e.response?.status || e.code)); } catch (e) { b = "axios import failed"; }
console.log(a + " | " + b);`;
  const out = await new Promise((resolve) => {
    const p = spawn(process.execPath, ["--input-type=module", "-e", script], { cwd: APP, env: childEnv(0, {}), stdio: ["ignore", "pipe", "pipe"] });
    let o = ""; p.stdout.on("data", (d) => (o += d)); p.stderr.on("data", (d) => (o += d));
    const t = setTimeout(() => { try { p.kill(); } catch {} }, 20000);
    p.on("exit", () => { clearTimeout(t); resolve(o.trim()); });
  });
  const seen = trapped.slice(before).filter((x) => x.includes(TRAP_PROBE_HOST));
  check("ODOO", "positive control: with the server's environment, BOTH fetch and axios to a non-loopback host reach the proxy trap", "fetch=trapped axios=trapped",
    `fetch=${seen.some((x) => x.startsWith("CONNECT") || x.includes("/fetch")) ? "trapped" : "missed"} axios=${seen.some((x) => x.includes("/axios")) ? "trapped" : "missed"}`,
    `base-pass: a property of the harness environment, not of the app (child said: ${out}); without it the run-wide trap row could not fail`);
}
const tplFileIdBeforeT1 = fileId(DD.TPL);
let h = await boot("T1");
await waitLog(h, /\[crm\] store=/); await waitLog(h, /\[route-authority\] mode=/); await waitLog(h, /\[crm\] service templates:/); await waitLog(h, /\[crm\] settings=/);
check("BOOT", "rollout line (unset means admin)", "[crm] rollout=admin — the CRM is visible to the Administrator only.", logLine(h, "[crm] rollout="), "base-pass: round 1a's line, a control");
check("BOOT", "store line on the first boot", "[crm] store=ready records=0 highWater=0", logLine(h, STORE_LINE), "base-pass: round 1a's line, a control");
censusRows(h);
// §1.2 — template ids at the first boot.
check("TEMPLATE-ID", "the boot prints exactly one '[crm] service templates:' line", "1", String(logLines(h, TPL_LINE).length));
checkAny("TEMPLATE-ID", "boot line: every template has an id now, ten assigned (one was preset)",
  [`${TPL_LINE} 11 with ids, 10 assigned now`, `${TPL_LINE} 1 with ids, 10 assigned now`], logLine(h, TPL_LINE),
  "AMBIGUOUS: <n> read as templates with ids after the boot (11) or before it (1)");
{
  const b = backupsMatching(TPL_BACKUP_RE);
  const bk = b.length === 1 ? readJson(path.join(DD.BACKUPS, b[0])) : undefined;
  check("TEMPLATE-ID", "one backup with reason template-ids, holding the templates as they were before the ids", "1 same-content",
    `${b.length} ${b.length === 1 ? (deepEq(bk, MAIN_TEMPLATES) ? "same-content" : "differs") : "-"}`, b.join(" "));
  const after = templatesOnDisk();
  const ids = after.map((t) => t?.id);
  check("TEMPLATE-ID", "on disk: every template has a well-formed id", "11 of 11", `${ids.filter((x) => TEMPLATE_ID_RE.test(String(x))).length} of ${after.length}`);
  check("TEMPLATE-ID", "on disk: the ids are unique", "11 distinct", `${new Set(ids.filter(Boolean)).size} distinct`);
  check("TEMPLATE-ID", "on disk: the preset id is kept, never reissued", PRESET_ID, String(after.find((t) => t?.name === N.PRESET)?.id),
    "base-pass: the base writes nothing, so the preset survives; the '11 of 11' and backup rows fail at base");
  check("TEMPLATE-ID", "on disk: nothing else changed (each template equals its fixture minus id), array order kept", "same",
    after.length === MAIN_TEMPLATES.length && after.every((t, i) => deepEq(stripIdCrm(t), stripIdCrm(MAIN_TEMPLATES[i]))) ? "same" : `changed (${after.map((t) => t?.name).join("|")})`,
    "base-pass: the base writes nothing; the '11 of 11' row fails there. A crm of exactly { null, null } counts as absent (§1.2 'absent = both null')");
}
check("SETTINGS-STORE", "boot line with no crm-settings.json", "[crm] settings=ready rate=none", logLine(h, SETTINGS_LINE));
check("TEMPLATE-ID", "the boot's writes of service-templates.json are atomic (the file ends with a new file id)", "replaced (new file id)", atomicWord(tplFileIdBeforeT1, fileId(DD.TPL)), "CLARIFIED (§1.2): every write of service-templates.json is atomic, incl. the existing Settings saves; measured here: temp+rename gives a new file id, an in-place rewrite keeps it");
const ID = Object.fromEntries(Object.entries(N).map(([k, name]) => [k, tplIdOf(name)]));
const tid = (k) => T(ID[k], `id${k}`);
const allIdsInOrder = () => MAIN_TEMPLATES.map((t) => T(tplIdOf(t.name), `id:${t.name}`)).join(",");
{ // Route 2 before any CRM field is set.
  const s0 = await call("admin", "GET", SERVICES);
  const items = Array.isArray(s0.json?.services) ? s0.json.services : null;
  const noList = `status ${s0.status}`;
  check("SERVICES", "GET services answers 200 { services }", "200 services", `${s0.status} ${sortedKeys(s0.json)}`);
  check("SERVICES", "lists every template with a well-formed unique id, archived included, in the array's order", MAIN_TEMPLATES.map((t) => t.name).join(" | "),
    items ? items.map((x) => x?.name).join(" | ") : noList);
  check("SERVICES", "each item's id is the id on disk", allIdsInOrder(), items ? items.map((x) => x?.id).join(",") : noList);
  check("SERVICES", "the archived template is listed and flagged", "F,F,F,F,F,F,T,F,F,F,F", items ? items.map((x) => (x?.archived === true ? "T" : x?.archived === false ? "F" : "?")).join(",") : noList);
  check("SERVICES", "no template is ready before its CRM fields are set; family and suggestedType null", "ready=0 nullFields=11",
    items ? `ready=${items.filter((x) => x?.ready !== false).length} nullFields=${items.filter((x) => x?.family === null && x?.suggestedType === null).length}` : noList);
  check("SERVICES", "item shape (route 2)", "archived,family,id,name,ready,suggestedType", items?.[0] ? sortedKeys(items[0]) : noList);
  const ss = await call("admin", "GET", SETTINGS_SERVICES);
  const sl = Array.isArray(ss.json?.services) ? ss.json.services : [];
  check("TEMPLATE-ID", "serviceSummary (GET /integrations/odoo/services) gains id", allIdsInOrder(), sl.map((x) => x?.id ?? "-").join(","));
  // READING: an absent crm may be summarised as null or as { family: null, suggestedType: null }.
  check("TEMPLATE-ID", "serviceSummary gains crm (both fields null when absent)", "crm on 11, all null",
    `crm on ${sl.filter((x) => x && "crm" in x).length}, ${sl.every((x) => x?.crm === null || (own(x?.crm, "family") === null && own(x?.crm, "suggestedType") === null)) ? "all null" : `not null (${cap(J(sl.map((x) => x?.crm)), 80)})`}`);
}
// ── TEMPLATE-CRM — route 11, the Administrator ──
const R11 = (id) => `${SERVICES}/${enc(id)}`;
{
  const UNKNOWN_TPL = `tpl_${"f".repeat(32)}`;
  for (const [label, url, body, want] of [
    ["an unknown well-formed id", R11(UNKNOWN_TPL), { family: "tax" }, "404 NOT_FOUND"],
    ["a malformed id", R11("not-a-template-id"), { family: "tax" }, "404 NOT_FOUND"],
    ["the template's NAME is not its id", R11(N.TAX), { family: "tax" }, "404 NOT_FOUND"],
    ["neither field present", R11(tid("TAX")), {}, "400 NO_CHANGES"],
    ["only an unrelated field present", R11(tid("TAX")), { name: "Harness Hijack" }, "400 NO_CHANGES"],
    ["family not a key ('marketing')", R11(tid("TAX")), { family: "marketing" }, "400 FIELD_INVALID"],
    ["family the LABEL 'Tax'", R11(tid("TAX")), { family: "Tax" }, "400 FIELD_INVALID"],
    ["family a number", R11(tid("TAX")), { family: 3 }, "400 FIELD_INVALID"],
    ["suggestedType 'monthly'", R11(tid("TAX")), { suggestedType: "monthly" }, "400 FIELD_INVALID"],
    ["suggestedType a basis ('per_month')", R11(tid("TAX")), { suggestedType: "per_month" }, "400 FIELD_INVALID"],
    ["a valid family with an invalid suggestedType: nothing is half-applied", R11(tid("TAX")), { family: "tax", suggestedType: "Recurring" }, "400 FIELD_INVALID"],
  ]) await refuse("TEMPLATE-CRM", `route 11: ${label}`, "admin", "PATCH", url, body, want, { extra: errWord, wantExtra: "error=vocab" });
  await refuse("ORDER", "route 11: NOT_FOUND before NO_CHANGES (unknown id, empty body)", "admin", "PATCH", R11(UNKNOWN_TPL), {}, "404 NOT_FOUND");
  await refuse("ORDER", "route 11: NOT_FOUND before FIELD_INVALID (unknown id, bad family)", "admin", "PATCH", R11(UNKNOWN_TPL), { family: "marketing" }, "404 NOT_FOUND");
  await refuse("AUDIT", "route 11: an Administrator without a name cannot write", "anonadmin", "PATCH", R11(tid("TAX")), { family: "tax", suggestedType: "recurring" }, "403 SESSION_ACTOR_REQUIRED");
  await refuse("ORDER", "route 11: FIELD_INVALID before SESSION_ACTOR_REQUIRED", "anonadmin", "PATCH", R11(tid("TAX")), { family: "marketing" }, "400 FIELD_INVALID");
}
async function setCrm(key, body, want, label) {
  const name = N[key];
  const before = templatesOnDisk();
  const svcBefore = auditEntries().filter((x) => x?.category === "service").length;
  const idBefore = fileId(DD.TPL);
  const r = await call("admin", "PATCH", R11(tid(key)), body);
  if (!setCrm.atomicDone) { setCrm.atomicDone = true; check("TEMPLATE-CRM", `route 11 ${label}: service-templates.json is written atomically (§1.8 route 11)`, "200 replaced (new file id)", `${r.status} ${atomicWord(idBefore, fileId(DD.TPL))}`, "CLARIFIED (§1.2): every write of service-templates.json is atomic, incl. the existing Settings saves; measured here: temp+rename gives a new file id, an in-place rewrite keeps it"); }
  const after = templatesOnDisk();
  const i = before.findIndex((t) => t?.name === name);
  const svc = r.json?.service;
  check("TEMPLATE-CRM", `route 11 ${label}: 200 { service } (route 2's item)`,
    `200 archived,family,id,name,ready,suggestedType id=${tid(key)} family=${want.family} suggestedType=${want.suggestedType} ready=${want.ready}`,
    `${r.status} ${sortedKeys(svc)} id=${svc?.id} family=${svc?.family} suggestedType=${svc?.suggestedType} ready=${svc?.ready}`, why(r));
  const c = after[i]?.crm;
  check("TEMPLATE-CRM", `route 11 ${label}: on disk only this template's crm changed; array order kept`,
    `crm=${J({ family: want.family, suggestedType: want.suggestedType })} rest=same others=same order=same`,
    `crm=${c && typeof c === "object" ? J({ family: own(c, "family"), suggestedType: own(c, "suggestedType") }) : J(c === undefined ? "<absent>" : c)} rest=${i >= 0 && deepEq(without(before[i], ["crm"]), without(after[i], ["crm"])) ? "same" : "changed"} others=${before.every((t, j) => j === i || deepEq(t, after[j])) ? "same" : "changed"} order=${before.map((t) => t?.name).join("|") === after.map((t) => t?.name).join("|") ? "same" : "changed"}`);
  const svcAfter = await eventually(() => auditEntries().filter((x) => x?.category === "service").length, (n) => n > svcBefore, 1000);
  check("AUDIT", `route 11 ${label}: exactly one 'service' audit entry for the write`, "+1", `+${svcAfter - svcBefore}`);
  return r;
}
{
  const auditBefore = auditEntries().length;
  await setCrm("TAX", { family: "tax", suggestedType: "recurring" }, { family: "tax", suggestedType: "recurring", ready: true }, "TAX {tax, recurring}");
  const es = auditEntries().slice(auditBefore).filter((x) => x?.category === "service");
  const e = es.length === 1 ? es[0] : null;
  check("TEMPLATE-CRM", "route 11: exactly one audit entry, category service, the contract's message and facts", `1 | service | set CRM fields on service template ${tid("TAX")} | family,suggestedType,templateId = tax,recurring,${tid("TAX")} | actor=${BY.admin.name}`,
    `${es.length} | ${e ? `${e.category} | ${e.message} | ${sortedKeys(e.facts)} = ${[e.facts?.family, e.facts?.suggestedType, e.facts?.templateId].join(",")} | actor=${e.actor}` : "-"}`);
  await setCrm("BOOK", { family: "bookkeeping", suggestedType: "recurring" }, { family: "bookkeeping", suggestedType: "recurring", ready: true }, "BOOK");
  // PAY carries recurring:true and is given suggestedType one_time: the two are independent (§1.2).
  await setCrm("PAY", { family: "payroll", suggestedType: "one_time" }, { family: "payroll", suggestedType: "one_time", ready: true }, "PAY (recurring:true, suggested one_time)");
  await setCrm("SETUP", { family: "corporate", suggestedType: "one_time" }, { family: "corporate", suggestedType: "one_time", ready: true }, "SETUP");
  await setCrm("ADVICE", { family: "other" }, { family: "other", suggestedType: null, ready: false }, "ADVICE family only (partial)");
  await setCrm("ADVICE", { suggestedType: "recurring" }, { family: "other", suggestedType: "recurring", ready: true }, "ADVICE suggestedType only (family kept)");
  await setCrm("ADVICE", { suggestedType: null }, { family: "other", suggestedType: null, ready: false }, "ADVICE suggestedType null (cleared)");
  await setCrm("ARCH", { family: "audit", suggestedType: "recurring" }, { family: "audit", suggestedType: "recurring", ready: false }, "ARCH (archived: never ready)");
  await setCrm("PRESET", { family: "tax", suggestedType: "one_time" }, { family: "tax", suggestedType: "one_time", ready: true }, "PRESET");
  await setCrm("REN", { family: "other", suggestedType: "recurring" }, { family: "other", suggestedType: "recurring", ready: true }, "REN");
  await setCrm("DEL", { family: "corporate", suggestedType: "one_time" }, { family: "corporate", suggestedType: "one_time", ready: true }, "DEL");
  // A suggestedType with NO family is never ready: "ready" needs BOTH fields (§1.2).
  await setCrm("TYPEONLY", { suggestedType: "recurring" }, { family: null, suggestedType: "recurring", ready: false }, "TYPEONLY suggestedType alone, no family (not ready)");
  // "Success sets ONLY crm": unrelated body fields are ignored, whatever they name.
  await setCrm("TAX", { family: "tax", suggestedType: "recurring", name: "Harness Hijack", stages: {}, archived: true, id: `tpl_${"c".repeat(32)}`, recurring: false },
    { family: "tax", suggestedType: "recurring", ready: true }, "TAX again with name/stages/archived/id/recurring in the body");
  const s1 = await call("admin", "GET", SERVICES);
  const items = Array.isArray(s1.json?.services) ? s1.json.services : null;
  check("SERVICES", "ready = well-formed unique id, not archived, family AND suggestedType (§1.2)", "TAX=T BOOK=T PAY=T SETUP=T ADVICE=F NOCRM=F ARCH=F PRESET=T DEL=T REN=T TYPEONLY=F",
    items ? Object.keys(N).map((k) => `${k}=${(items.find((x) => x?.name === N[k])?.ready) === true ? "T" : (items.find((x) => x?.name === N[k])?.ready) === false ? "F" : "?"}`).join(" ") : `status ${s1.status}`);
  check("SERVICES", "family and suggestedType per template; the template's `recurring` flag is NOT the suggested type (NOCRM: recurring:true → null)",
    "TAX=tax/recurring BOOK=bookkeeping/recurring PAY=payroll/one_time SETUP=corporate/one_time ADVICE=other/null NOCRM=null/null ARCH=audit/recurring PRESET=tax/one_time DEL=corporate/one_time REN=other/recurring TYPEONLY=null/recurring",
    items ? Object.keys(N).map((k) => { const x = items.find((y) => y?.name === N[k]); return `${k}=${x?.family}/${x?.suggestedType}`; }).join(" ") : `status ${s1.status}`);
  const ss = await call("admin", "GET", SETTINGS_SERVICES);
  const tax = (Array.isArray(ss.json?.services) ? ss.json.services : []).find((x) => x?.name === N.TAX);
  check("TEMPLATE-ID", "serviceSummary's crm carries the values route 11 set", J({ family: "tax", suggestedType: "recurring" }),
    tax?.crm && typeof tax.crm === "object" ? J({ family: own(tax.crm, "family"), suggestedType: own(tax.crm, "suggestedType") }) : JO(tax, "crm"));
}
// ── The Settings template routes: ids are given, kept, never taken from the body ──
{
  const FRESH = "Harness Fresh Service"; const FRESH2 = "Harness Fresh Renamed";
  const idrp = fileId(DD.TPL);
  const rp = await call("admin", "POST", SETTINGS_SERVICES, { name: FRESH, stages: stagesFor(), stagePhases: phasesFor(), id: `tpl_${"d".repeat(32)}` });
  check("TEMPLATE-ID", "Settings POST (a new template): service-templates.json is written atomically", "200 replaced (new file id)", `${rp.status} ${atomicWord(idrp, fileId(DD.TPL))}`, "CLARIFIED (§1.2): every write of service-templates.json is atomic, incl. the existing Settings saves; measured here: temp+rename gives a new file id, an in-place rewrite keeps it");
  const disk = templatesOnDisk().find((t) => t?.name === FRESH);
  const FRESH_ID = TEMPLATE_ID_RE.test(String(disk?.id)) ? disk.id : null;
  check("TEMPLATE-ID", "Settings POST gives the new template a fresh id (well-formed, unique, not the body's, answer = disk)", "200 well-formed unique not-body answer=disk",
    `${rp.status} ${FRESH_ID ? "well-formed" : `id=${J(disk?.id ?? null)}`} ${templatesOnDisk().filter((t) => t?.id && t.id === disk?.id).length === 1 ? "unique" : "not-unique"} ${disk?.id !== `tpl_${"d".repeat(32)}` ? "not-body" : "body-id"} ${rp.json?.service?.id !== undefined && rp.json?.service?.id === disk?.id ? "answer=disk" : `answer=${J(rp.json?.service?.id ?? null)}`}`, why(rp));
  const idru = fileId(DD.TPL);
  const ru = await call("admin", "PUT", `${SETTINGS_SERVICES}/${enc(FRESH)}`, { name: FRESH2, stages: stagesFor(), stagePhases: phasesFor(), id: `tpl_${"e".repeat(32)}` });
  check("TEMPLATE-ID", "Settings PUT (a rename): service-templates.json is written atomically", "200 replaced (new file id)", `${ru.status} ${atomicWord(idru, fileId(DD.TPL))}`, "CLARIFIED (§1.2): every write of service-templates.json is atomic, incl. the existing Settings saves; measured here: temp+rename gives a new file id, an in-place rewrite keeps it");
  const ren = templatesOnDisk().find((t) => t?.name === FRESH2);
  check("TEMPLATE-ID", "Settings PUT (a rename) keeps the id; the body's id is ignored", `200 disk=${T(FRESH_ID, "freshId")} answer=${T(FRESH_ID, "freshId")}`,
    `${ru.status} disk=${ren?.id ?? "-"} answer=${ru.json?.service?.id ?? "-"}`, why(ru));
  const idra = fileId(DD.TPL);
  const ra = await call("admin", "PATCH", `${SETTINGS_SERVICES}/${enc(FRESH2)}/archive`, { archived: true });
  check("TEMPLATE-ID", "Settings PATCH archive: service-templates.json is written atomically", "200 replaced (new file id)", `${ra.status} ${atomicWord(idra, fileId(DD.TPL))}`, "CLARIFIED (§1.2): every write of service-templates.json is atomic, incl. the existing Settings saves; measured here: temp+rename gives a new file id, an in-place rewrite keeps it");
  check("TEMPLATE-ID", "Settings PATCH archive keeps the id", `200 archived=true id=${T(FRESH_ID, "freshId")}`,
    `${ra.status} archived=${templatesOnDisk().find((t) => t?.name === FRESH2)?.archived} id=${templatesOnDisk().find((t) => t?.name === FRESH2)?.id ?? "-"}`, why(ra));
  const rb = await call("admin", "PATCH", `${SETTINGS_SERVICES}/${enc(FRESH2)}/archive`, { archived: false });
  check("TEMPLATE-ID", "Settings PATCH restore keeps the id", `200 archived=false id=${T(FRESH_ID, "freshId")}`,
    `${rb.status} archived=${templatesOnDisk().find((t) => t?.name === FRESH2)?.archived} id=${templatesOnDisk().find((t) => t?.name === FRESH2)?.id ?? "-"}`, why(rb));
  const idrd = fileId(DD.TPL);
  const rd = await call("admin", "DELETE", `${SETTINGS_SERVICES}/${enc(FRESH2)}`);
  check("TEMPLATE-ID", "Settings DELETE: service-templates.json is written atomically", "200 replaced (new file id)", `${rd.status} ${atomicWord(idrd, fileId(DD.TPL))}`, "CLARIFIED (§1.2): every write of service-templates.json is atomic, incl. the existing Settings saves; measured here: temp+rename gives a new file id, an in-place rewrite keeps it");
  check("TEMPLATE-ID", "Settings DELETE of an UNREFERENCED template still deletes it", "200 gone", `${rd.status} ${templatesOnDisk().some((t) => t?.name === FRESH2) ? "present" : "gone"}`,
    "base-pass: 'nothing else in these routes changes'; the counterpart of the TEMPLATE_IN_USE rows in T2");
  const dup = await call("admin", "POST", SETTINGS_SERVICES, { name: N.TAX, stages: stagesFor() });
  check("TEMPLATE-ID", "control: POST of an existing name is still refused 409", "409", String(dup.status), "base-pass: unchanged Settings behaviour");
  const s2 = await call("admin", "GET", SERVICES);
  check("SERVICES", "the deleted template is no longer offered", "absent", Array.isArray(s2.json?.services) ? (s2.json.services.some((x) => x?.name === FRESH2 || x?.id === FRESH_ID) ? "present" : "absent") : `status ${s2.status}`);
}
// ── GATE — rollout admin: every new route refuses a non-admin CRM holder first ──
const TODAY = new Date().toISOString().slice(0, 10);
const utcDay = (n) => new Date(Date.parse(`${TODAY}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const routeList = (oppId, tplId) => [
  ["route 1 GET opportunities", "GET", OPPS, undefined],
  ["route 2 GET services", "GET", SERVICES, undefined],
  ["route 3 GET lookup", "GET", `${LOOKUP}${q({ q: "Fixture" })}`, undefined],
  ["route 4 GET exchange-rate", "GET", RATE, undefined],
  ["route 5 POST opportunities", "POST", OPPS, { clientId: 1, source: "referral", services: [{ templateId: tplId, type: "recurring", basis: "per_month", amount: 1000 }] }],
  ["route 6 PATCH opportunity", "PATCH", opp(oppId), { version: 1, amount: 5 }],
  ["route 7 POST stage", "POST", opp(oppId, "/stage"), { version: 1, to: "assessment" }],
  ["route 8 POST lost", "POST", opp(oppId, "/lost"), { version: 1, reasonKey: "price" }],
  ["route 9 POST reopen", "POST", opp(oppId, "/reopen"), { version: 1, note: "Harness reopen probe." }],
  ["route 10 PUT exchange-rate", "PUT", RATE, { version: 0, rate: "13.45", asOf: TODAY }],
  ["route 11 PATCH services/:templateId", "PATCH", R11(tplId), { family: "tax" }],
];
const gateBaseNote = (method) => (method === "GET" ? "" : "base-pass: round 1a's gate answers for EVERY /integrations/crm path, existing or not, so this refusal precedes the route; the rows that need the route to answer fail at base");
for (const [label, method, url, body] of routeList(1, tid("TAX"))) await refuse("GATE", `rollout admin: se (a CRM holder) ${label}`, "se", method, url, body, "403 CRM_NOT_RELEASED", { note: gateBaseNote(method) });
await refuse("GATE", "not signed in: route 1 answers 401 (existing layer)", null, "GET", OPPS, undefined, "401", { statusOnly: true, note: "base-pass: the existing sign-in layer, a control" });
await refuse("GATE", "not signed in: route 5 answers 401 (existing layer)", null, "POST", OPPS, { clientId: 1 }, "401", { statusOnly: true, note: "base-pass: control" });
await refuse("GATE", "client portal account: route 1 403 CLIENT_FORBIDDEN (existing client deny)", "client", "GET", OPPS, undefined, "403 CLIENT_FORBIDDEN", { note: "base-pass: the existing client deny answers before any CRM code" });
await refuse("GATE", "client portal account: route 10 403 CLIENT_FORBIDDEN", "client", "PUT", RATE, { version: 0, rate: "1", asOf: TODAY }, "403 CLIENT_FORBIDDEN", { note: "base-pass: control" });
// ── COMPANY — the Administrator must name a company on the company routes; firm-wide routes ignore it ──
{
  const S5 = (extra) => ({ clientId: 1, source: "referral", services: [{ templateId: tid("TAX"), type: "recurring", basis: "per_month", amount: 1000 }], ...extra });
  for (const [label, method, url, body, want] of [
    ["route 1 without companyId", "GET", OPPS, undefined, "400 COMPANY_REQUIRED"],
    ["route 1 companyId=3 (not in the pair)", "GET", `${OPPS}${q({ companyId: 3 })}`, undefined, "400 COMPANY_UNKNOWN"],
    ["route 3 without companyId", "GET", `${LOOKUP}${q({ q: "Fixture" })}`, undefined, "400 COMPANY_REQUIRED"],
    ["route 3 companyId=3", "GET", `${LOOKUP}${q({ q: "Fixture", companyId: 3 })}`, undefined, "400 COMPANY_UNKNOWN"],
    ["route 5 without companyId", "POST", OPPS, S5({}), "400 COMPANY_REQUIRED"],
    ["route 5 companyId=3", "POST", OPPS, S5({ companyId: 3 }), "400 COMPANY_UNKNOWN"],
    ["route 2 without companyId is firm-wide", "GET", SERVICES, undefined, "200 -"],
    ["route 2 companyId=3 is ignored", "GET", `${SERVICES}${q({ companyId: 3 })}`, undefined, "200 -"],
    ["route 4 without companyId is firm-wide", "GET", RATE, undefined, "200 -"],
    ["route 4 companyId=3 is ignored", "GET", `${RATE}${q({ companyId: 3 })}`, undefined, "200 -"],
  ]) await refuse("COMPANY", `admin ${label}`, "admin", method, url, body, want);
}
// ── fixture clients, through round 1a's route (it exists on the base) ──
const C = {};
const L = [];
{
  let made = 0; let asked = 0;
  const mk = async (companyId, name, handler, extra = {}) => {
    asked++;
    const r = await call("admin", "POST", CLIENTS, { companyId, name, clientHandlerAccountId: handler, confirmNear: true, ...extra });
    if (r.status === 201 && Number.isSafeInteger(r.json?.client?.id)) { made++; return r.json.client.id; }
    console.log(`  setup: client ${J(name)} not created: ${ans(r)} ${why(r)}`);
    return null;
  };
  C.A = await mk(1, "Fixture Client Alderwood", 3);
  C.B = await mk(1, "Fixture Client Birchmont", 4, { dubai: true });
  C.ARCH = await mk(1, "Fixture Client Cedarvale", 3);
  C.ENG = await mk(1, "Harness Engagement Holdings", 3, { odooPartnerId: 7011 });
  C.PROJ = await mk(1, "Harness Project Works", 3, { odooPartnerId: 7012 });
  C.NONE = await mk(1, "Harness Projectless Trading", 3, { odooPartnerId: 7013 });
  C.ARCHPROJ = await mk(1, "Harness Archived Project Co", 3, { odooPartnerId: 7015 });
  C.PARENT = await mk(1, "Harness Parent Group", 3, { odooPartnerId: 7017 });
  C.RACE = await mk(1, "Harness Race Partner", 3, { odooPartnerId: 7019 });
  C.DOWN = await mk(1, "Harness Downtime Partner", 3, { odooPartnerId: 7020 });
  C.C2 = await mk(2, "Fixture Client Dunmore", 5);
  C.C2N = await mk(2, "Fixture Client Eastbrook", 5);
  // Made 22 → 1, so the store order (id order) is the REVERSE of name order: a lookup that does not sort by name,
  // or that caps at 20 before sorting, fails the route-3 row.
  for (let i = 22; i >= 1; i--) L[i] = await mk(1, `Fixture Lookup Entry ${String(i).padStart(2, "0")}`, 3);
  C.L99 = await mk(1, "Fixture Lookup Entry 99", 3);
  C.L50 = await mk(2, "Fixture Lookup Entry 50", 5);
  C.QUILLON = await mk(1, "Fixture Quillon Ltd", 3);
  C.ROWAN = await mk(1, "Fixture Rowan & Sons", 3);
  for (const key of ["ARCH", "L99"]) {
    if (C[key]) { const r = await call("admin", "PATCH", `${CLIENTS}/${C[key]}`, { version: 1, archived: true }); if (r.status !== 200) console.log(`  setup: archive ${key}: ${ans(r)}`); else made++; }
    asked++;
  }
  check("SETUP", "every fixture client was made (and two archived) through round 1a's routes", `${asked} of ${asked}`, `${made} of ${asked}`,
    "base-pass: round 1a's client routes exist on the base; the setup is shared by both trees");
}
let RATE_V = null;   // the version T1 leaves crm-settings.json at (7 when every write succeeds)
// ── RATE — route 10, every row, and clearing (the Administrator; §1.3 settings, §1.8 route 10) ──
{
  const g0 = await call("admin", "GET", RATE);
  check("RATE", "route 4 with no settings file: available, version 0, no rate", "200 available,exchangeRate,version available=true version=0 exchangeRate=null",
    `${g0.status} ${sortedKeys(g0.json)} available=${g0.json?.available} version=${g0.json?.version} exchangeRate=${JO(g0.json, "exchangeRate")}`);
  const cur = (r) => `currentVersion=${r.json?.currentVersion}`;
  const OK = { rate: "13.45", asOf: TODAY };
  for (const [label, body, want, o] of [
    ["version missing", { ...OK }, "400 VERSION_REQUIRED"], ["version '0' (a string)", { version: "0", ...OK }, "400 VERSION_REQUIRED"],
    ["version 1.5", { version: 1.5, ...OK }, "400 VERSION_REQUIRED"],
    ["version 3 (stored 0)", { version: 3, ...OK }, "409 VERSION_CONFLICT currentVersion=0", { extra: cur }],
    ...[["'0'", "0"], ["'0.0000'", "0.0000"], ["0", 0], ["'10000' (5 integer digits)", "10000"], ["'1.23456' (5 decimals)", "1.23456"], ["'-1'", "-1"],
      ["'1e2'", "1e2"], ["''", ""], ["'13.'", "13."], ["'.5'", ".5"], ["'abc'", "abc"], ["true", true], ["{}", {}], ["10000 (a number)", 10000]]
      .map(([l, rate]) => [`rate ${l}`, { version: 0, rate, asOf: TODAY }, "400 RATE_INVALID"]),
    ["rate absent (READING: absent is not null, so it is not a clear)", { version: 0, asOf: TODAY }, "400 RATE_INVALID"],
    ...[["absent", undefined], ["'2026-02-30'", "2026-02-30"], ["'1999-12-31' (before 2000)", "1999-12-31"], ["the day after tomorrow (UTC)", utcDay(2)],
      ["'2026-9-1'", "2026-9-1"], ["a timestamp", `${TODAY}T00:00:00Z`], ["a number", 20260901]]
      .map(([l, asOf]) => [`asOf ${l}`, { version: 0, rate: "13.45", ...(asOf === undefined ? {} : { asOf }) }, "400 DATE_INVALID"]),
  ]) await refuse("RATE", `route 10: ${label}`, "admin", "PUT", RATE, body, want, { ...(o || {}), ...(o?.extra ? {} : { extra: errWord, wantExtra: "error=vocab" }) });
  await refuse("ORDER", "route 10: VERSION_REQUIRED before RATE_INVALID", "admin", "PUT", RATE, { rate: "abc", asOf: TODAY }, "400 VERSION_REQUIRED");
  await refuse("ORDER", "route 10: VERSION_CONFLICT before RATE_INVALID", "admin", "PUT", RATE, { version: 3, rate: "abc", asOf: TODAY }, "409 VERSION_CONFLICT");
  await refuse("ORDER", "route 10: RATE_INVALID before DATE_INVALID", "admin", "PUT", RATE, { version: 0, rate: "abc", asOf: "bad" }, "400 RATE_INVALID");
  await refuse("AUDIT", "route 10: an Administrator without a name cannot write", "anonadmin", "PUT", RATE, { version: 0, rate: "13.45", asOf: TODAY }, "403 SESSION_ACTOR_REQUIRED");
  await refuse("ORDER", "route 10: DATE_INVALID before SESSION_ACTOR_REQUIRED", "anonadmin", "PUT", RATE, { version: 0, rate: "13.45", asOf: "bad" }, "400 DATE_INVALID");
  let v = 0;
  async function putRate(body, wantRate, wantScaled, wantAsOf, label, message) {
    const auditBefore = auditEntries().length;
    const setIdBefore = fileId(DD.SET);
    const r = await call("admin", "PUT", RATE, { version: v, ...body });
    if (setIdBefore !== "absent" && !putRate.atomicDone) { putRate.atomicDone = true; check("RATE", `route 10 ${label}: crm-settings.json is written atomically (§1.8 route 10 "atomic")`, "200 replaced (new file id)", `${r.status} ${atomicWord(setIdBefore, fileId(DD.SET))}`, "measured here: temp+rename gives a new file id"); }
    const ex = own(r.json, "exchangeRate");
    const wantEx = wantRate === null ? "null" : `rate=${wantRate} scaled=${wantScaled} asOf=${wantAsOf} updatedAt=iso keys=asOf,rate,scaled,updatedAt`;
    const gotEx = ex === null ? "null" : ex && typeof ex === "object" ? `rate=${ex.rate} scaled=${ex.scaled} asOf=${ex.asOf} updatedAt=${isoWord(ex.updatedAt)} keys=${sortedKeys(ex)}` : J(ex);   // "<absent>" when the key is missing
    check("RATE", `route 10 ${label}: 200 with route 4's body`, `200 available=true version=${v + 1} ${wantEx}`, `${r.status} available=${r.json?.available} version=${r.json?.version} ${gotEx}`, why(r));
    const f = readJson(DD.SET);
    const fx = own(f, "exchangeRate");
    check("RATE", `route 10 ${label}: crm-settings.json`, `version=${v + 1} ${wantRate === null ? "exchangeRate=null" : `rate=${wantRate} scaled=${wantScaled} asOf=${wantAsOf} updatedAt=iso updatedByAccountId=1`}`,
      f === undefined ? "absent or unreadable" : `version=${f.version} ${fx === null ? "exchangeRate=null" : `rate=${fx?.rate} scaled=${fx?.scaled} asOf=${fx?.asOf} updatedAt=${isoWord(fx?.updatedAt)} updatedByAccountId=${fx?.updatedByAccountId}`}`);
    const e = auditEntries().slice(auditBefore).filter((x) => x?.category === "crm");
    check("RATE", `route 10 ${label}: one crm audit entry, message and facts { rate, asOf }`, `1 ${message} rate=${wantRate}${wantRate === null ? "" : ` asOf=${wantAsOf}`} actor=${BY.admin.name}`,
      `${e.length} ${e[0]?.message} rate=${own(e[0]?.facts, "rate")}${wantRate === null ? "" : ` asOf=${own(e[0]?.facts, "asOf")}`} actor=${e[0]?.actor}`, wantRate === null ? "a clear's asOf fact is not graded (the contract does not say what it holds)" : "");
    if (r.status === 200) v += 1;
    return r;
  }
  const r1 = await putRate({ rate: "13.45", asOf: utcDay(-1) }, "13.45", 134500, utcDay(-1), "sets 13.45", "set the AED to EGP rate");
  const g1 = await call("admin", "GET", RATE);
  check("RATE", "route 4 answers what route 10 answered", r1.status === 200 ? J(canon(r1.json)) : "<route 10 answer>", J(canon(g1.json)));
  await putRate({ rate: 36.7, asOf: TODAY }, "36.7", 367000, TODAY, "a number rate is stored as its decimal string", "set the AED to EGP rate");
  await refuse("RATE", "route 10: the old version after a write", "admin", "PUT", RATE, { version: 0, rate: "13.45", asOf: TODAY }, "409 VERSION_CONFLICT currentVersion=2", { extra: cur });
  await putRate({ rate: null }, null, null, null, "clears the rate", "cleared the AED to EGP rate");
  await putRate({ rate: null, asOf: "not-a-date" }, null, null, null, "a clear ignores asOf (READING: asOf is checked only when a rate is set)", "cleared the AED to EGP rate");
  await putRate({ rate: "9999.9999", asOf: utcDay(1) }, "9999.9999", 99999999, utcDay(1), "the largest rate, dated tomorrow (UTC date + 1 is allowed)", "set the AED to EGP rate");
  await putRate({ rate: "0.0001", asOf: "2000-01-01" }, "0.0001", 1, "2000-01-01", "the smallest rate, the earliest date", "set the AED to EGP rate");
  await putRate({ rate: "13.45", asOf: TODAY, companyId: 2 }, "13.45", 134500, TODAY, "with a companyId in the body (firm-wide: ignored)", "set the AED to EGP rate");
  // RACE on route 10: two identical writes on one version. Exactly one lands; the final state is the same either way.
  const pair = await Promise.all([call("admin", "PUT", RATE, { version: v, rate: "13.45", asOf: TODAY }), call("admin", "PUT", RATE, { version: v, rate: "13.45", asOf: TODAY })]);
  const won = pair.filter((r) => r.status === 200).length;
  check("RACE", "route 10: two PUTs on one version — one 200, one 409 VERSION_CONFLICT; the file one version on", `200 -,409 VERSION_CONFLICT version=${v + 1}`,
    `${pair.map(ans).sort().join(",")} version=${readJson(DD.SET)?.version}`);
  if (won >= 1) v += 1;
  RATE_V = v;
}
// ── The Administrator's creates while rollout is admin ──
let OADM = null; let O2A = null;
{
  const nBefore = crmNotifs().length;
  const hw = seqHigh();
  const r = await call("admin", "POST", OPPS, { companyId: 1, clientId: T(C.A, "C.A"), source: "referral", services: [{ templateId: tid("PRESET"), type: "one_time", basis: "total", amount: 5000 }] });
  OADM = r.status === 201 ? r.json?.opportunities?.[0]?.id ?? null : null;
  check("CREATE", "the Administrator creates in company 1 while rollout is admin", `201 1 opportunity companyId=1 id=${Number.isInteger(hw) ? hw + 1 : "<h+1>"}`,
    `${r.status} ${Array.isArray(r.json?.opportunities) ? r.json.opportunities.length : "?"} opportunity companyId=${r.json?.opportunities?.[0]?.companyId} id=${OADM}`, why(r));
  await refuse("COMPANY", "admin companyId=1 naming a company-2 client: CLIENT_INVALID", "admin", "POST", OPPS,
    { companyId: 1, clientId: T(C.C2, "C.C2"), source: "referral", services: [{ templateId: tid("BOOK"), type: "recurring", basis: "per_month", amount: 100 }] }, "400 CLIENT_INVALID");
  const r2 = await call("admin", "POST", OPPS, { companyId: 2, clientId: T(C.C2, "C.C2"), source: "inbound", services: [{ templateId: tid("BOOK"), type: "recurring", basis: "per_month", amount: 100 }] });
  O2A = r2.status === 201 ? r2.json?.opportunities?.[0]?.id ?? null : null;
  check("COMPANY", "admin companyId=2 creates for a company-2 client: the opportunity takes the client's company", "201 companyId=2",
    `${r2.status} companyId=${r2.json?.opportunities?.[0]?.companyId}`, why(r2));
  await settle();
  check("NOTIFY", "rollout admin: the Administrator's creates notify nobody (handlers 3 and 5 are not the caller)", "201,201 +0 rows",
    `${r.status},${r2.status} +${crmNotifs().length - nBefore} rows`);
}
const T1_NOTIFS = crmNotifs().length;
await stop();

// ══ PHASE T2 — the same DATA_DIR, CRM_ROLLOUT=all ═════════════════════════════════════════════════
PHASE = "T2";
const tplBeforeT2 = readBytes(DD.TPL);
const tplBackupsBeforeT2 = backupsMatching(TPL_BACKUP_RE).length;
h = await boot("T2", { CRM_ROLLOUT: "all" });
await waitLog(h, /\[crm\] store=/); await waitLog(h, /\[crm\] service templates:/); await waitLog(h, /\[crm\] settings=/);
check("BOOT", "rollout line", "[crm] rollout=all — the CRM is visible to every account holding a CRM capability.", logLine(h, "[crm] rollout="), "base-pass: round 1a's line, a control");
check("TEMPLATE-ID", "second boot: exactly one line, every template already has an id, none assigned", `1 | ${TPL_LINE} 11 with ids, 0 assigned now`,
  `${logLines(h, TPL_LINE).length} | ${logLine(h, TPL_LINE)}`);
check("TEMPLATE-ID", "second boot writes nothing: service-templates.json byte-identical, no new template-ids backup", "same +0",
  `${sha(readBytes(DD.TPL)) === sha(tplBeforeT2) ? "same" : "rewritten"} +${backupsMatching(TPL_BACKUP_RE).length - tplBackupsBeforeT2}`,
  "base-pass: no boot writes this file at base either; T1's backup and ids rows show the first boot DOES write it on the fix, so this row can fail");
check("SETTINGS-STORE", "boot line with a valid settings file", "[crm] settings=ready rate=13.45", logLine(h, SETTINGS_LINE));
{
  const g = await call("admin", "GET", RATE);
  check("SETTINGS-STORE", "the rate survives a restart (route 4 after T1's last write)", `200 available=true version=${RATE_V ? RATE_V : "<T1 version>"} rate=13.45 scaled=134500 asOf=${TODAY}`,
    `${g.status} available=${g.json?.available} version=${g.json?.version} rate=${g.json?.exchangeRate?.rate} scaled=${g.json?.exchangeRate?.scaled} asOf=${g.json?.exchangeRate?.asOf}`);
}
// ── GATE / SWITCH (rollout all) ──
for (const [label, method, url, body] of routeList(T(OADM, "OADM"), tid("TAX"))) {
  await refuse("GATE", `om (holds no CRM key) ${label}: the gate, coded`, "om", method, url, body, "403 CAPABILITY_DISABLED", { note: gateBaseNote(method) });
}
{ // pipeline-only (deny crmFull): routes 1-9 answer, 10 and 11 are refused by the declared crmFull wrapper.
  const rl = routeList(T(OADM, "OADM"), tid("TAX"));
  for (const i of [0, 1, 2, 3]) await refuse("SWITCH", `pipeline-only ${rl[i][0]} is answered`, "pipe", rl[i][1], rl[i][2], rl[i][3], "200 -");
  for (const i of [9, 10]) await refuse("SWITCH", `pipeline-only ${rl[i][0]}: the declared crmFull wrapper (403, no code)`, "pipe", rl[i][1], rl[i][2], rl[i][3], "403 -",
    { wantExtra: "wrapper-refusal", extra: wrapperWord });
  // full-only (deny crmPipeline): routes 1-4 are refused in the handler (coded), 5-9 by the declared wrapper,
  // and 10-11 pass the wrapper and meet the Settings rule.
  for (const i of [0, 1, 2, 3]) await refuse("SWITCH", `full-only ${rl[i][0]}: crmPipeline checked in the handler`, "full", rl[i][1], rl[i][2], rl[i][3], "403 CAPABILITY_DISABLED");
  for (const i of [4, 5, 6, 7, 8]) await refuse("SWITCH", `full-only ${rl[i][0]}: the declared crmPipeline wrapper (403, no code)`, "full", rl[i][1], rl[i][2], rl[i][3], "403 -",
    { wantExtra: "wrapper-refusal", extra: wrapperWord });
  for (const i of [9, 10]) await refuse("SWITCH", `full-only ${rl[i][0]}: past the wrapper, the Settings rule`, "full", rl[i][1], rl[i][2], rl[i][3], "403 -",
    { wantExtra: "settings-refusal", extra: settingsWord });
  for (const who of ["ceo", "se"]) for (const i of [9, 10]) {
    await refuse("GATE", `${who} (holds crmFull, not the exact Administrator) ${rl[i][0]}: the Settings refusal`, who, rl[i][1], rl[i][2], rl[i][3], "403 -",
      { wantExtra: "settings-refusal", extra: settingsWord });
  }
  // CENSUS: a scoped staff account (crm_executive) REACHES routes 1-4 through STAFF_READ_ALLOWED.
  for (const i of [0, 1, 2, 3]) await refuse("CENSUS", `STAFF_READ_ALLOWED: se (scoped staff) ${rl[i][0]} is not SCOPE_FORBIDDEN`, "se", rl[i][1], rl[i][2], rl[i][3], "200 -");
}
// ── fixtures for T2 ──
{
  const r = await call("admin", "POST", CLIENTS, { companyId: 2, name: "Harness Orion Partner", clientHandlerAccountId: 5, odooPartnerId: 7021, confirmNear: true });
  C.C2P = r.status === 201 ? r.json.client.id : null;
  check("SETUP", "a company-2 client linked to an Odoo partner (round 1a route)", "201", String(r.status), "base-pass: round 1a's route");
}
const svc = (k, type, basis, amount, currency) => ({ templateId: tid(k), type, basis, amount, ...(currency === undefined ? {} : { currency }) });
const TAXm = () => svc("TAX", "recurring", "per_month", 1000);
const cbody = (clientId, services, extra = {}) => ({ clientId, source: "referral", services, ...extra });
const CA = T(C.A, "C.A");
async function create(who, body, headers) {
  const st = { hw: seqHigh(), ledger: ledgerCount(), notif: crmNotifs().length, mark: mock.seq, recs: records().length };
  const r = await call(who, "POST", OPPS, body, headers);
  const list = r.status === 201 && Array.isArray(r.json?.opportunities) ? r.json.opportunities : null;
  return { r, list, ids: list ? list.map((o) => o?.id) : [], ...st };
}
const idxWord = (r) => `index=${r.json?.index}`;
const openWord = (r) => `index=${r.json?.index} opportunityId=${r.json?.opportunityId}`;
// ── CREATE — route 5, every refusal row, in the table's order (se, company 1) ──
{
  const UNK = `tpl_${"9".repeat(32)}`;
  const bad = (over) => ({ ...TAXm(), ...over });
  for (const [label, body, want, extra] of [
    ["clientId of a company-2 client", cbody(T(C.C2, "C.C2"), [TAXm()]), "400 CLIENT_INVALID"],
    ["clientId 999999", cbody(999999, [TAXm()]), "400 CLIENT_INVALID"],
    ["clientId as a string (READING: an id is a positive safe integer, as in round 1a)", cbody(String(CA), [TAXm()]), "400 CLIENT_INVALID"],
    ["clientId missing", { source: "referral", services: [TAXm()] }, "400 CLIENT_INVALID"],
    ["clientId of an OPPORTUNITY", cbody(T(OADM, "OADM"), [TAXm()]), "400 CLIENT_INVALID"],
    ["an archived client", cbody(T(C.ARCH, "C.ARCH"), [TAXm()]), "400 CLIENT_ARCHIVED"],
    ["source not a key", cbody(CA, [TAXm()], { source: "friend" }), "400 FIELD_INVALID"],
    ["source the LABEL 'Referral'", cbody(CA, [TAXm()], { source: "Referral" }), "400 FIELD_INVALID"],
    ["source missing", { clientId: CA, services: [TAXm()] }, "400 FIELD_INVALID"],
    ["services missing", { clientId: CA, source: "referral" }, "400 SERVICES_INVALID"],
    ["services an object", cbody(CA, TAXm()), "400 SERVICES_INVALID"],
    ["services empty", cbody(CA, []), "400 SERVICES_INVALID"],
    ["21 services", cbody(CA, Array.from({ length: 21 }, () => TAXm())), "400 SERVICES_INVALID"],
    ["20 services pass the count (item 0's unknown template answers)", cbody(CA, [bad({ templateId: UNK }), ...Array.from({ length: 19 }, () => TAXm())]), "400 SERVICE_UNKNOWN index=0", idxWord],
    ["templateId missing", cbody(CA, [{ type: "recurring", basis: "per_month", amount: 1000 }]), "400 SERVICE_UNKNOWN index=0", idxWord],
    ["templateId the template's NAME", cbody(CA, [bad({ templateId: N.TAX })]), "400 SERVICE_UNKNOWN index=0", idxWord],
    ["templateId well-formed, no such template", cbody(CA, [bad({ templateId: UNK })]), "400 SERVICE_UNKNOWN index=0", idxWord],
    ["templateId upper-cased", cbody(CA, [bad({ templateId: String(tid("TAX")).toUpperCase() })]), "400 SERVICE_UNKNOWN index=0", idxWord],
    ["the SECOND item unknown: the answer names index 1", cbody(CA, [TAXm(), bad({ templateId: UNK })]), "400 SERVICE_UNKNOWN index=1", idxWord],
    ["a template without suggestedType", cbody(CA, [bad({ templateId: tid("ADVICE") })]), "400 SERVICE_NOT_READY index=0", idxWord],
    ["a template without CRM fields (recurring:true is not a suggested type)", cbody(CA, [bad({ templateId: tid("NOCRM") })]), "400 SERVICE_NOT_READY index=0", idxWord],
    ["a template with a suggestedType and NO family", cbody(CA, [bad({ templateId: tid("TYPEONLY") })]), "400 SERVICE_NOT_READY index=0", idxWord],
    ["an archived template with both CRM fields", cbody(CA, [bad({ templateId: tid("ARCH") })]), "400 SERVICE_NOT_READY index=0", idxWord],
    ["the same template twice", cbody(CA, [TAXm(), TAXm()]), "400 SERVICE_DUPLICATED index=1", idxWord],
    ["type not a key", cbody(CA, [bad({ type: "monthly" })]), "400 SALE_INVALID index=0", idxWord],
    ["type the LABEL 'Recurring'", cbody(CA, [bad({ type: "Recurring" })]), "400 SALE_INVALID index=0", idxWord],
    ["recurring with basis total", cbody(CA, [bad({ basis: "total" })]), "400 SALE_INVALID index=0", idxWord],
    ["one_time with basis per_quarter", cbody(CA, [bad({ type: "one_time", basis: "per_quarter" })]), "400 SALE_INVALID index=0", idxWord],
    ["basis missing", cbody(CA, [{ templateId: tid("TAX"), type: "recurring", amount: 1000 }]), "400 SALE_INVALID index=0", idxWord],
    ...[["0", 0], ["-1", -1], ["1.5", 1.5], ["'1000' (a string)", "1000"], ["10,000,000,001", 10000000001], ["2^53", 2 ** 53]]
      .map(([l, amount]) => [`amount ${l}`, cbody(CA, [bad({ amount })]), "400 AMOUNT_INVALID index=0", idxWord]),
    ["amount missing", cbody(CA, [{ templateId: tid("TAX"), type: "recurring", basis: "per_month" }]), "400 AMOUNT_INVALID index=0", idxWord],
    ...[["USD", "USD"], ["'aed' (lower case)", "aed"], ["the LABEL 'LE'", "LE"]]
      .map(([l, currency]) => [`currency ${l}`, cbody(CA, [bad({ currency })]), "400 SALE_INVALID index=0", idxWord]),
    ["an OPEN opportunity exists for this client and template", cbody(CA, [svc("PRESET", "one_time", "total", 10)]), `409 OPEN_OPPORTUNITY_EXISTS index=0 opportunityId=${T(OADM, "OADM")}`, openWord],
    ["the open one is item 1", cbody(CA, [svc("BOOK", "recurring", "per_month", 10), svc("PRESET", "one_time", "total", 10)]), `409 OPEN_OPPORTUNITY_EXISTS index=1 opportunityId=${T(OADM, "OADM")}`, openWord],
  ]) await refuse("CREATE", `route 5: ${label}`, "se", "POST", OPPS, body, want, extra ? { extra } : {});
  for (const [label, body, want, extra, who = "se"] of [
    ["COMPANY_MISMATCH before CLIENT_INVALID", cbody(999999, [TAXm()], { companyId: 2 }), "403 COMPANY_MISMATCH"],
    ["CLIENT_INVALID before FIELD_INVALID", cbody(999999, [TAXm()], { source: "friend" }), "400 CLIENT_INVALID"],
    ["CLIENT_ARCHIVED before FIELD_INVALID", cbody(T(C.ARCH, "C.ARCH"), [TAXm()], { source: "friend" }), "400 CLIENT_ARCHIVED"],
    ["FIELD_INVALID before SERVICES_INVALID", cbody(CA, [], { source: "friend" }), "400 FIELD_INVALID"],
    ["SERVICES_INVALID before any item check (21 unknown items)", cbody(CA, Array.from({ length: 21 }, () => bad({ templateId: UNK }))), "400 SERVICES_INVALID"],
    ["SERVICE_UNKNOWN before SALE_INVALID (one item)", cbody(CA, [bad({ templateId: UNK, type: "monthly" })]), "400 SERVICE_UNKNOWN index=0", idxWord],
    ["SERVICE_NOT_READY before SALE_INVALID", cbody(CA, [bad({ templateId: tid("ADVICE"), type: "monthly" })]), "400 SERVICE_NOT_READY index=0", idxWord],
    ["SERVICE_DUPLICATED before SALE_INVALID", cbody(CA, [TAXm(), bad({ type: "monthly" })]), "400 SERVICE_DUPLICATED index=1", idxWord],
    ["SALE_INVALID before AMOUNT_INVALID", cbody(CA, [bad({ type: "monthly", amount: 0 })]), "400 SALE_INVALID index=0", idxWord],
    ["AMOUNT_INVALID before the currency check", cbody(CA, [bad({ amount: 0, currency: "USD" })]), "400 AMOUNT_INVALID index=0", idxWord],
    ["the currency check before OPEN_OPPORTUNITY_EXISTS", cbody(CA, [svc("PRESET", "one_time", "total", 10, "USD")]), "400 SALE_INVALID index=0", idxWord],
    ["items are checked one after another: item 0's AMOUNT_INVALID before item 1's SERVICE_UNKNOWN (READING: 'for each item, in order')",
      cbody(CA, [bad({ amount: 0 }), bad({ templateId: UNK })]), "400 AMOUNT_INVALID index=0", idxWord],
    ["a body error before SESSION_ACTOR_REQUIRED (nameless, bad source)", cbody(T(C.C2N, "C.C2N"), [svc("BOOK", "recurring", "per_month", 10)], { source: "friend" }), "400 FIELD_INVALID", null, "nameless"],
  ]) await refuse("ORDER", `route 5: ${label}`, who, "POST", OPPS, body, want, extra ? { extra } : {});
  await refuse("AUDIT", "route 5: a session account without a name cannot write (no body fallback)", "nameless", "POST", OPPS,
    cbody(T(C.C2N, "C.C2N"), [svc("BOOK", "recurring", "per_month", 10)], { actorName: "Harness Impostor" }), "403 SESSION_ACTOR_REQUIRED");
}
// ── CREATE — success: one lead, three services (se; the client's handler is coo, not the caller) ──
const O = {};
{
  const c = await create("se", cbody(CA, [svc("BOOK", "recurring", "per_month", 1000), svc("TAX", "recurring", "per_quarter", 2500, "EGP"), svc("SETUP", "one_time", "total", 50000, "AED")]));
  [O.BOOK, O.TAX, O.SETUP] = c.list ? c.ids : [null, null, null];
  const hw = Number.isInteger(c.hw) ? c.hw : null;
  O.BATCH = hw === null ? null : hw + 1;
  const want3 = hw === null ? "<h+1>,<h+2>,<h+3>" : `${hw + 1},${hw + 2},${hw + 3}`;
  check("CREATE", "201 { opportunities }: three, in request order (BOOK, TAX, SETUP)", `201 opportunities 3 ${[tid("BOOK"), tid("TAX"), tid("SETUP")].join(",")}`,
    `${c.r.status} ${sortedKeys(c.r.json)} ${c.list ? c.list.length : "?"} ${c.list ? c.list.map((o) => o?.templateId).join(",") : "-"}`, why(c.r));
  check("CREATE", "the three ids are the next three from the sequence", want3, c.list ? [...c.ids].sort((a, b) => a - b).join(",") : "-");
  check("CREATE", "they share batchId = the first new id, and the computed stage", `batchId=${hw === null ? "<h+1>" : hw + 1} x3 stage=new x3`,
    c.list ? `batchId=${[...new Set(c.list.map((o) => o?.batchId))].join("/")} x${c.list.filter((o) => o?.batchId === c.list[0]?.batchId).length} stage=${[...new Set(c.list.map((o) => o?.stage))].join("/")} x${c.list.filter((o) => o?.stage === "new").length}` : "-");
  // Rounds 2-3 add engagement (null, or the opportunity's engagement: id, state, version, dates, signed).
  // 28 Sep adds clientArchived (the client is archived; the list shows such a deal only with includeArchived=1).
  const OPP_KEYS = ["id", "companyId", "clientId", "clientName", "clientDubai", "clientArchived", "templateId", "serviceName", "family", "serviceArchived", "serviceMissing", "source",
    "type", "basis", "amount", "currency", "annualValue", "stage", "term", "lost", "existingAtCreation", "daysInStage", "stalled", "batchId", "history", "version",
    "createdAt", "updatedAt", "engagement"].sort().join(",");
  globalThis.__OPP_KEYS = OPP_KEYS;
  check("SHAPE", "every created opportunity carries exactly the projection's keys (§1.8)", "all", c.list ? (c.list.every((o) => sortedKeys(o) === OPP_KEYS) ? "all" : `not all: ${sortedKeys(c.list[0])}`) : "-");
  check("SHAPE", "projection values of the first (BOOK)",
    `companyId=1 clientId=${CA} clientName=Fixture Client Alderwood clientDubai=false serviceName=${N.BOOK} family=bookkeeping serviceArchived=false serviceMissing=false source=referral type=recurring basis=per_month amount=1000 currency=EGP annualValue=12000 term=null lost=null existingAtCreation=false daysInStage=0 stalled=false version=1 createdAt=iso updatedAt=iso`,
    c.list ? (() => { const o = c.list[0]; return `companyId=${o.companyId} clientId=${o.clientId} clientName=${o.clientName} clientDubai=${o.clientDubai} serviceName=${o.serviceName} family=${o.family} serviceArchived=${o.serviceArchived} serviceMissing=${o.serviceMissing} source=${o.source} type=${o.type} basis=${o.basis} amount=${o.amount} currency=${o.currency} annualValue=${o.annualValue} term=${J(o.term)} lost=${J(o.lost)} existingAtCreation=${o.existingAtCreation} daysInStage=${o.daysInStage} stalled=${o.stalled} version=${o.version} createdAt=${isoWord(o.createdAt)} updatedAt=${isoWord(o.updatedAt)}`; })() : "-");
  check("MONEY", "each opportunity's currency (omitted → EGP for a non-Dubai client) and annualValue", "EGP/12000 EGP/10000 AED/50000",
    c.list ? c.list.map((o) => `${o?.currency}/${o?.annualValue}`).join(" ") : "-");
  check("SHAPE", "history is [{ event: created, stage, at, byAccountId }] and no label is returned", `created,new,iso,4 keys=at,byAccountId,event,stage labels=none`,
    c.list ? `${c.list[0]?.history?.map((e) => [e?.event, e?.stage, isoWord(e?.at), e?.byAccountId].join(",")).join("|")} keys=${sortedKeys(c.list[0]?.history?.[0])} labels=${/"[A-Za-z]*[Ll]abel"\s*:/.test(J(c.r.json)) ? "present" : "none"}` : "-");
  const d = c.list ? recById(c.ids[0]) : null;
  const REC_KEYS = ["kind", "id", "companyId", "clientId", "templateId", "batchId", "source", "sale", "stage", "term", "lost", "existingAtCreation", "history", "version",
    "createdAt", "createdByAccountId", "updatedAt", "updatedByAccountId"].sort().join(",");
  check("STORE", "the stored record carries exactly the store's keys (§1.3)", REC_KEYS, d ? sortedKeys(d) : (c.list ? "not on disk" : "-"));
  check("STORE", "the stored record's values", `kind=opportunity companyId=1 sale=${J(canon({ type: "recurring", basis: "per_month", amount: 1000, currency: "EGP" }))} stage=new term=null lost=null version=1 createdBy=4 updatedBy=4`,
    d ? `kind=${d.kind} companyId=${d.companyId} sale=${J(canon(d.sale))} stage=${d.stage} term=${J(d.term)} lost=${J(d.lost)} version=${d.version} createdBy=${d.createdByAccountId} updatedBy=${d.updatedByAccountId}` : "-");
  check("CREATE", "the sequence mark is raised by exactly 3", hw === null ? "<h+3>" : String(hw + 3), String(seqHigh()));
  const e = auditEntries().filter((x) => x?.category === "crm").slice(-1)[0];
  check("AUDIT", "ONE crm audit entry for the whole lead", "+1", `+${ledgerCount() - c.ledger}`);
  check("AUDIT", "its message and facts", `created 3 CRM opportunities for client #${CA} | batchId,clientId,companyId,recordId,recordIds,stage,templateIds | recordId=${hw === null ? "<h+3>" : hw + 3} recordIds=${want3} batchId=${hw === null ? "<h+1>" : hw + 1} companyId=1 clientId=${CA} stage=new templateIds=${[tid("BOOK"), tid("SETUP"), tid("TAX")].sort().join(",")} actor=${BY.se.name}`,
    c.list && e ? `${e.message} | ${sortedKeys(e.facts)} | recordId=${e.facts?.recordId} recordIds=${[].concat(e.facts?.recordIds ?? []).sort((a, b) => a - b).join(",")} batchId=${e.facts?.batchId} companyId=${e.facts?.companyId} clientId=${e.facts?.clientId} stage=${e.facts?.stage} templateIds=${[].concat(e.facts?.templateIds ?? []).sort().join(",")} actor=${e.actor}` : "-",
    "recordIds and templateIds compared as sets (their order is not stated)");
  const n = c.list ? await eventually(() => crmNotifs().slice(0, crmNotifs().length - c.notif), (l) => l.length > 0) : [];
  const fresh = crmNotifs().filter((x) => String(x?.dedupeKey || "").startsWith(`crm:batch:${hw === null ? "x" : hw + 1}:`));
  checkAny("NOTIFY", "one notification for the lead, to the client's handler (coo), by account id",
    [`1 type=crm_opportunity target=3 key=crm:batch:${hw === null ? "<h+1>" : hw + 1}:handler:3 message=New opportunity for Fixture Client Alderwood: 3 services.`,
      `1 type=crm_opportunity target=3 key=crm:batch:${hw === null ? "<h+1>" : hw + 1}:handler:3 message=New opportunity for Fixture Client Alderwood: 3 service(s).`],
    c.list ? `${fresh.length} type=${fresh[0]?.type} target=${fresh[0]?.targetAccountId} key=${fresh[0]?.dedupeKey} message=${fresh[0]?.message}` : "-", `${n.length} new crm rows seen`);
  const nf = typeof vocab.mod?.CRM_NOTIFICATIONS?.newOpportunities === "function" ? vocab.mod.CRM_NOTIFICATIONS.newOpportunities : null;
  check("NOTIFY", "the message is the vocabulary's CRM_NOTIFICATIONS.newOpportunities(client, 3)", nf ? safe(() => nf("Fixture Client Alderwood", 3)) : "not exported", fresh[0]?.message ?? "no row");
  check("NOTIFY", "once per lead: three services, one row", `+1`, c.list ? `+${crmNotifs().length - c.notif}` : "-");
  check("EXISTING", "an unlinked client makes no Odoo project call (step 3 needs a linked partner)", "201 0 project.project calls",
    `${c.r.status} ${callsSince(c.mark).filter((x) => x.model === "project.project").length} project.project calls`);
  check("EXISTING", "step 2 matches the PARTNER ID only: a delivery row carrying this unlinked client's exact name (#3), and one with clientId null (#2), leave it new",
    "201 new,new,new existingAtCreation=false,false,false", `${c.r.status} ${c.list ? c.list.map((o) => o?.stage).join(",") : "-"} existingAtCreation=${c.list ? c.list.map((o) => o?.existingAtCreation).join(",") : "-"}`);
}
{ // Dubai default (Q88), a body `stage` ignored, the session actor, no self-notification.
  const c = await create("se", cbody(T(C.B, "C.B"), [svc("TAX", "recurring", "per_month", 300), svc("BOOK", "recurring", "per_month", 400, "EGP")], { source: "inbound", stage: "won", actorName: "Harness Impostor" }),
    { "x-actor-name": "Harness Impostor" });
  [O.B1, O.B2] = c.list ? c.ids : [null, null];
  check("CREATE", "a Dubai client: currency omitted → AED; an explicit EGP is kept (Q88)", "201 AED EGP", `${c.r.status} ${c.list ? c.list.map((o) => o?.currency).join(" ") : "-"}`, why(c.r));
  check("CREATE", "a `stage` in the body is ignored: the server computes it (§1.6)", "new,new existingAtCreation=false,false", c.list ? `${c.list.map((o) => o?.stage).join(",")} existingAtCreation=${c.list.map((o) => o?.existingAtCreation).join(",")}` : "-");
  check("CREATE", "clientDubai is read from the client", "true,true", c.list ? c.list.map((o) => o?.clientDubai).join(",") : "-");
  const e = auditEntries().filter((x) => x?.category === "crm").slice(-1)[0];
  check("AUDIT", "the actor is the session, not the body's actorName or x-actor-name", `actor=${BY.se.name} actorAccountId=4 impostor-entries=0`,
    c.list ? `actor=${e?.actor} actorAccountId=${e?.actorAccountId} impostor-entries=${auditEntries().filter((x) => String(x?.actor).includes("Impostor")).length}` : "-");
  await settle();
  check("NOTIFY", "no notification when the client's handler is the caller", "201 +0", `${c.r.status} +${crmNotifs().length - c.notif}`);
}
{ // amount bounds, accepted (on spare clients)
  const a = await create("se", cbody(T(L[1], "L1"), [svc("TAX", "recurring", "per_month", 1)]));
  check("CREATE", "amount 1 is accepted", "201 amount=1 annualValue=12", `${a.r.status} amount=${a.list?.[0]?.amount} annualValue=${a.list?.[0]?.annualValue}`, why(a.r));
  const b = await create("se", cbody(T(L[2], "L2"), [svc("TAX", "recurring", "per_month", 10000000000, "AED")]));
  check("CREATE", "amount 10,000,000,000 is accepted; its annual value is exact", "201 amount=10000000000 annualValue=120000000000", `${b.r.status} amount=${b.list?.[0]?.amount} annualValue=${b.list?.[0]?.annualValue}`, why(b.r));
  O.L2 = b.ids[0] ?? null;
  const p = await create("pipe", cbody(T(L[5], "L5"), [svc("TAX", "recurring", "per_year", 900)]));
  O.PIPE = p.ids[0] ?? null;
  check("SWITCH", "pipeline-only: route 5 create", "201", String(p.r.status), why(p.r));
  const pp = await call("pipe", "PATCH", opp(T(O.PIPE, "O.PIPE")), { version: 1, amount: 950 });
  check("SWITCH", "pipeline-only: route 6 PATCH", "200 version=2", `${pp.status} version=${pp.json?.opportunity?.version}`, why(pp));
  const ps = await call("pipe", "POST", opp(T(O.PIPE, "O.PIPE"), "/stage"), { version: 2, to: "assessment" });
  check("SWITCH", "pipeline-only: route 7 stage", "200 version=3 stage=assessment", `${ps.status} version=${ps.json?.opportunity?.version} stage=${ps.json?.opportunity?.stage}`, why(ps));
  const pl = await call("pipe", "POST", opp(T(O.PIPE, "O.PIPE"), "/lost"), { version: 3, reasonKey: "price" });
  check("SWITCH", "pipeline-only: route 8 lost", "200 version=4 reason=price", `${pl.status} version=${pl.json?.opportunity?.version} reason=${pl.json?.opportunity?.lost?.reasonKey}`, why(pl));
  const pr = await call("pipe", "POST", opp(T(O.PIPE, "O.PIPE"), "/reopen"), { version: 4, note: "Back on the table." });
  check("SWITCH", "pipeline-only: route 9 reopen", "200 version=5 lost=null", `${pr.status} version=${pr.json?.opportunity?.version} lost=${JO(pr.json?.opportunity, "lost")}`, why(pr));
}
// ── EXISTING — §1.6: the server computes the starting stage ──
{
  const ex = async (label, key, want) => {
    const c = await create("se", cbody(T(C[key], `C.${key}`), [TAXm()]));
    const pc = callsSince(c.mark).filter((x) => x.model === "project.project");
    check("EXISTING", label, want, `${c.r.status} stage=${c.list?.[0]?.stage} existingAtCreation=${c.list?.[0]?.existingAtCreation}`, why(c.r));
    return { c, pc };
  };
  const domainOf = (x) => J(Array.isArray(x.args?.[0]) ? x.args[0] : x.kwargs?.domain);
  const eng = await ex("step 2: a delivery engagement row (any status: this one is completed) names the linked partner → assessment", "ENG", "201 stage=assessment existingAtCreation=true");
  check("EXISTING", "  ...step 3 does not run when step 2 settles it (no project.project call)", "201 0 project.project calls", `${eng.c.r.status} ${eng.pc.length} project.project calls`);
  const prj = await ex("step 3: Odoo reports projects for the linked partner → assessment", "PROJ", "201 stage=assessment existingAtCreation=true");
  check("EXISTING", "  ...the read is ONE project.project search_read, exact domain and kwargs { fields: ['id'], limit: 1 } (clarified 22 Sep)",
    `1 search_read ${J([["partner_id", "child_of", 7012], ["active", "in", [true, false]]])} ${J({ fields: ["id"], limit: 1 })}`,
    `${prj.pc.length} ${prj.pc.map((x) => `${x.method} ${domainOf(x)} ${J(canon(x.kwargs ?? null))}`).join(" ; ") || "-"}`);
  const none = await ex("step 3: a linked partner with no project → new", "NONE", "201 stage=new existingAtCreation=false");
  check("EXISTING", "  ...step 3 did run for it (one project.project search_read, answered with no row)", "201 1", `${none.c.r.status} ${none.pc.filter((x) => x.method === "search_read").length}`);
  await ex("step 3 counts an ARCHIVED project (active in [true,false])", "ARCHPROJ", "201 stage=assessment existingAtCreation=true");
  await ex("step 3 is child_of: a project on a CHILD contact of the linked partner counts", "PARENT", "201 stage=assessment existingAtCreation=true");
  const d = eng.c.ids[0] ? recById(eng.c.ids[0]) : null;
  check("EXISTING", "existingAtCreation and the stage are stored on the record", "true assessment", d ? `${d.existingAtCreation} ${d.stage}` : "-");
  O.ENG = eng.c.ids[0] ?? null; O.PROJ = prj.c.ids[0] ?? null; O.NONE1 = none.c.ids[0] ?? null;
  const pay = await create("se", cbody(CA, [svc("PAY", "recurring", "per_month", 700)]));
  O.PAY = pay.ids[0] ?? null;
  check("EXISTING", "a client with OPEN opportunities (and no Odoo link) is still new (READING: only §1.6's three rules make a client existing)", "201 stage=new existingAtCreation=false",
    `${pay.r.status} stage=${pay.list?.[0]?.stage} existingAtCreation=${pay.list?.[0]?.existingAtCreation}`, why(pay.r));
  mock.projectDown = true;
  await refuse("EXISTING", "step 3 cannot be read (Odoo errors): 503 ODOO_UNAVAILABLE, nothing written", "se", "POST", OPPS, cbody(T(C.DOWN, "C.DOWN"), [TAXm()]), "503 ODOO_UNAVAILABLE");
  await refuse("ORDER", "route 5: OPEN_OPPORTUNITY_EXISTS before ODOO_UNAVAILABLE (Odoo down, the pair already open)", "se", "POST", OPPS, cbody(T(C.PROJ, "C.PROJ"), [TAXm()]),
    `409 OPEN_OPPORTUNITY_EXISTS index=0 opportunityId=${T(O.PROJ, "O.PROJ")}`, { extra: openWord });
  await refuse("ORDER", "route 5: ODOO_UNAVAILABLE before SESSION_ACTOR_REQUIRED (nameless, a linked company-2 client, Odoo down)", "nameless", "POST", OPPS,
    cbody(T(C.C2P, "C.C2P"), [svc("BOOK", "recurring", "per_month", 10)]), "503 ODOO_UNAVAILABLE");
  mock.projectDown = false;
  const l = await call("se", "POST", opp(T(O.NONE1, "O.NONE1"), "/lost"), { version: 1, reasonKey: "not_needed" });
  const again = await create("se", cbody(T(C.NONE, "C.NONE"), [TAXm()]));
  O.NONE2 = again.ids[0] ?? null;
  check("EXISTING", "a client with only a LOST opportunity is new; the lost one does not block a new one for the same template", "lost=200 201 stage=new existingAtCreation=false",
    `lost=${l.status} ${again.r.status} stage=${again.list?.[0]?.stage} existingAtCreation=${again.list?.[0]?.existingAtCreation}`, why(again.r));
}
// ── RACE — the synchronous re-check after the create's last await (§1.8 route 5; 1a §1.5) ──
{
  mock.projectDelayMs = 1500;
  const waitInflight = async () => { for (let i = 0; i < 60 && mock.inflight.length === 0; i++) await sleep(50); return mock.inflight.length > 0 ? "awaiting-odoo" : "not-awaiting"; };
  const CR = T(C.RACE, "C.RACE");
  const hw = seqHigh(); const led = ledgerCount();
  mock.maxInflight = 0;
  const [x, y] = await Promise.all([create("se", cbody(CR, [TAXm()])), create("se", cbody(CR, [TAXm()]))]);
  check("RACE", "  the two creates were in the Odoo await at the same time (the mock held both project reads at once)", "overlapped (2 in flight)",
    mock.maxInflight >= 2 ? `overlapped (${mock.maxInflight} in flight)` : `not overlapped (max ${mock.maxInflight} in flight)`);
  const win = x.r.status === 201 ? x : y.r.status === 201 ? y : null;
  const lose = win === x ? y : x;
  check("RACE", "two creates for one client and template race across the Odoo await: one 201, one 409", "201 -,409 OPEN_OPPORTUNITY_EXISTS", [ans(x.r), ans(y.r)].sort().join(","));
  check("RACE", "  ...the refusal names the winner", `index=0 opportunityId=${T(win?.ids?.[0], "winner")}`, openWord(lose.r));
  check("RACE", "  ...one record for the pair, one audit entry, the mark +1", "records=1 audit=+1 mark=+1",
    `records=${records().filter((r) => r?.kind === "opportunity" && r.clientId === C.RACE && r.templateId === ID.TAX).length} audit=+${ledgerCount() - led} mark=+${Number.isInteger(hw) && Number.isInteger(seqHigh()) ? seqHigh() - hw : "?"}`);
  O.RACE = win?.ids?.[0] ?? null;
  // The client archived while the create awaits Odoo.
  const pa = create("se", cbody(CR, [svc("BOOK", "recurring", "per_month", 100)]));
  const s1 = await waitInflight();
  const arch = await call("se", "PATCH", `${CLIENTS}/${CR}`, { version: recById(C.RACE)?.version ?? 1, archived: true });
  const ra = await pa;
  check("RACE", "the client is archived while the create awaits Odoo: the re-check refuses CLIENT_ARCHIVED, no record", "awaiting-odoo archive=200 400 CLIENT_ARCHIVED no-record",
    `${s1} archive=${arch.status} ${ans(ra.r)} ${records().some((r) => r?.kind === "opportunity" && r.clientId === C.RACE && r.templateId === ID.BOOK) ? "record" : "no-record"}`, why(ra.r));
  const un = await call("se", "PATCH", `${CLIENTS}/${CR}`, { version: recById(C.RACE)?.version ?? 1, archived: false });
  if (un.status !== 200) console.log(`  setup: un-archive C.RACE: ${ans(un)}`);
  // The template archived (Settings) while the create awaits Odoo.
  const pt = create("se", cbody(CR, [svc("PAY", "recurring", "per_month", 100)]));
  const s2 = await waitInflight();
  const ta = await call("admin", "PATCH", `${SETTINGS_SERVICES}/${enc(N.PAY)}/archive`, { archived: true });
  const rt = await pt;
  check("RACE", "the template is archived while the create awaits Odoo: the re-check refuses SERVICE_NOT_READY, no record", "awaiting-odoo archive=200 400 SERVICE_NOT_READY index=0 no-record",
    `${s2} archive=${ta.status} ${ans(rt.r)} ${idxWord(rt.r)} ${records().some((r) => r?.kind === "opportunity" && r.clientId === C.RACE && r.templateId === ID.PAY) ? "record" : "no-record"}`, why(rt.r));
  const tu = await call("admin", "PATCH", `${SETTINGS_SERVICES}/${enc(N.PAY)}/archive`, { archived: false });
  if (tu.status !== 200) console.log(`  setup: restore ${N.PAY}: ${ans(tu)}`);
  // Two concurrent creates of different pairs: both succeed, with distinct ids, and the mark moves by 2.
  const hw2 = seqHigh();
  const [u, w] = await Promise.all([create("se", cbody(CR, [svc("BOOK", "recurring", "per_month", 100)])), create("se", cbody(CR, [svc("PAY", "recurring", "per_month", 100)]))]);
  check("RACE", "two concurrent creates of different templates: both 201, distinct ids, the mark +2", "201,201 distinct mark=+2",
    `${u.r.status},${w.r.status} ${u.ids[0] && w.ids[0] && u.ids[0] !== w.ids[0] ? "distinct" : `ids=${u.ids[0]}/${w.ids[0]}`} mark=+${Number.isInteger(hw2) && Number.isInteger(seqHigh()) ? seqHigh() - hw2 : "?"}`);
  mock.projectDelayMs = 0;
}
// ── SAVE_FAILED — N ids cannot be allocated: the sequence file refuses the write (read-only) ──
{
  const L3 = T(L[3], "L3");
  const bodyN = cbody(L3, [TAXm(), svc("BOOK", "recurring", "per_month", 5)]);
  let ro = false;
  try { if (fs.existsSync(DD.SEQ)) { fs.chmodSync(DD.SEQ, 0o444); readOnlyMade.add(DD.SEQ); ro = true; } } catch {}
  await refuse("CREATE", "N ids cannot be allocated (crm-sequence.json read-only): 500 SAVE_FAILED, nothing written", "se", "POST", OPPS, bodyN, "500 SAVE_FAILED",
    { note: ro ? "" : "setup: the sequence file could not be made read-only" });
  try { fs.chmodSync(DD.SEQ, 0o644); readOnlyMade.delete(DD.SEQ); } catch {}
  const hw = seqHigh();
  const ok = await create("se", bodyN);
  check("CREATE", "  ...writable again, the same create takes the next ids: the failure consumed none", `201 ${Number.isInteger(hw) ? `${hw + 1},${hw + 2}` : "<h+1>,<h+2>"}`,
    `${ok.r.status} ${[...ok.ids].sort((a, b) => a - b).join(",")}`, why(ok.r));
}
// ── NOTIFY — a notification that cannot be saved never undoes the write ──
{
  const saved = readBytes(DD.NOTIFS);
  try { fs.rmSync(DD.NOTIFS, { force: true }); fs.mkdirSync(DD.NOTIFS); } catch {}
  const f = await create("se", cbody(T(L[4], "L4"), [TAXm()]));
  try { fs.rmSync(DD.NOTIFS, { recursive: true, force: true }); if (saved) fs.writeFileSync(DD.NOTIFS, saved); } catch {}
  const fid = f.ids[0];
  check("NOTIFY", "the tray cannot be written (a directory stands in its place): the create still lands", "201 on-disk audited",
    `${f.r.status} ${fid && recById(fid) ? "on-disk" : "not-on-disk"} ${fid && auditEntries().some((x) => x?.category === "crm" && [].concat(x?.facts?.recordIds ?? [x?.facts?.recordId]).includes(fid)) ? "audited" : "not-audited"}`, why(f.r));
}
// ══ The id routes (6-9) ══════════════════════════════════════════════════════════════════════════
const OB = T(O.BOOK, "O.BOOK");
const cur = (r) => `currentVersion=${r.json?.currentVersion}`;
const lastAudit = () => auditEntries().filter((x) => x?.category === "crm").slice(-1)[0];
async function write(cls, label, who, method, url, body, wantVersion, extraCheck) {
  const led = ledgerCount();
  const r = await call(who, method, url, body);
  const o = r.json?.opportunity;
  check(cls, `${label}: 200 { opportunity }, version ${wantVersion}`, `200 opportunity version=${wantVersion} keys=projection`,
    `${r.status} ${sortedKeys(r.json)} version=${o?.version} keys=${o && sortedKeys(o) === globalThis.__OPP_KEYS ? "projection" : o ? "other" : "-"}`, why(r));
  const e = lastAudit();
  check(cls, `${label}: one crm audit entry by the session account`, `+1 actor=${BY[who].name} actorAccountId=${BY[who].id}`, `+${ledgerCount() - led} actor=${e?.actor} actorAccountId=${e?.actorAccountId}`);
  if (extraCheck) extraCheck(r, o, e);
  return r;
}
// ── the checks every id route begins with (§1.8, "in this order") ──
{
  for (const [route, method, tail, body] of [["6 PATCH", "PATCH", "", { amount: 5 }], ["7 stage", "POST", "/stage", { to: "assessment" }],
    ["8 lost", "POST", "/lost", { reasonKey: "price" }], ["9 reopen", "POST", "/reopen", { note: "Harness reopen probe." }]]) {
    await refuse("COMPANY", `route ${route}: se naming companyId=2 in the QUERY`, "se", method, `${opp(OB, tail)}${q({ companyId: 2 })}`, { version: 1, ...body }, "403 COMPANY_MISMATCH");
    await refuse("COMPANY", `route ${route}: se naming companyId=2 in the BODY`, "se", method, opp(OB, tail), { version: 1, companyId: 2, ...body }, "403 COMPANY_MISMATCH");
    await refuse("COMPANY", `route ${route}: an account with no company`, "hrh", method, opp(OB, tail), { version: 1, ...body }, "403 NO_COMPANY");
    const other = await refuse("COMPANY", `route ${route}: se addressing a company-2 opportunity → 404`, "se", method, opp(T(O2A, "O2A"), tail), { version: 1, ...body }, "404 NOT_FOUND");
    const miss = await refuse("IDROUTE", `route ${route}: a missing id (999999)`, "se", method, opp(999999, tail), { version: 1, ...body }, "404 NOT_FOUND");
    check("COMPANY", `route ${route}: the other company's id and a missing id answer identically (404 NOT_FOUND, same body)`, "identical 404 NOT_FOUND", `${J(other.json) === J(miss.json) && other.status === miss.status ? "identical" : "differ"} ${ans(other)}`);
    for (const bad of ["abc", "0", "-1", "1.5"]) await refuse("IDROUTE", `route ${route}: id ${J(bad)} is not a positive integer`, "se", method, opp(bad, tail), { version: 1, ...body }, "404 NOT_FOUND");
    await refuse("IDROUTE", `route ${route}: the id of a CLIENT record is not an opportunity`, "se", method, opp(CA, tail), { version: 1, ...body }, "404 NOT_FOUND");
    await refuse("IDROUTE", `route ${route}: version missing`, "se", method, opp(OB, tail), { ...body }, "400 VERSION_REQUIRED");
    await refuse("IDROUTE", `route ${route}: version '1' (a string)`, "se", method, opp(OB, tail), { version: "1", ...body }, "400 VERSION_REQUIRED");
    await refuse("IDROUTE", `route ${route}: version 9 (stored 1)`, "se", method, opp(OB, tail), { version: 9, ...body }, "409 VERSION_CONFLICT currentVersion=1", { extra: cur });
    await refuse("ORDER", `route ${route}: COMPANY_MISMATCH before NOT_FOUND (a company-2 id, companyId=2)`, "se", method, opp(T(O2A, "O2A"), tail), { version: 1, companyId: 2, ...body }, "403 COMPANY_MISMATCH");
    await refuse("ORDER", `route ${route}: NOT_FOUND before VERSION_REQUIRED`, "se", method, opp(999999, tail), { ...body }, "404 NOT_FOUND");
  }
  await refuse("ORDER", "route 6: VERSION_CONFLICT before FIELD_NOT_EDITABLE", "se", "PATCH", opp(OB), { version: 9, clientId: 1, amount: 5 }, "409 VERSION_CONFLICT");
  await refuse("ORDER", "route 7: VERSION_CONFLICT before STAGE_INVALID", "se", "POST", opp(OB, "/stage"), { version: 9, to: "bogus" }, "409 VERSION_CONFLICT");
  await refuse("ORDER", "route 8: VERSION_CONFLICT before REASON_INVALID", "se", "POST", opp(OB, "/lost"), { version: 9, reasonKey: "bogus" }, "409 VERSION_CONFLICT");
  await refuse("ORDER", "route 9: VERSION_CONFLICT before OPPORTUNITY_NOT_LOST", "se", "POST", opp(OB, "/reopen"), { version: 9, note: "x" }, "409 VERSION_CONFLICT");
}
// ── PATCH — route 6 (O.BOOK: recurring per_month 1000 EGP, source referral, stage new, version 1) ──
{
  for (const [f, v] of [["clientId", T(C.B, "C.B")], ["templateId", tid("TAX")], ["stage", "won"], ["lost", null], ["history", []], ["companyId", 1], ["batchId", 5], ["existingAtCreation", true]]) {
    await refuse("PATCH", `route 6: ${f} is not editable (with an editable field present)`, "se", "PATCH", opp(OB), { version: 1, amount: 1100, [f]: v }, "400 FIELD_NOT_EDITABLE");
  }
  for (const [label, body, want] of [
    ["no editable field", { version: 1 }, "400 NO_CHANGES"], ["only an unknown field", { version: 1, colour: "red" }, "400 NO_CHANGES"],
    ["basis total on a recurring sale", { version: 1, basis: "total" }, "400 SALE_INVALID"], ["type not a key", { version: 1, type: "monthly" }, "400 SALE_INVALID"],
    ["type one_time with basis per_quarter", { version: 1, type: "one_time", basis: "per_quarter" }, "400 SALE_INVALID"],
    ["type one_time ALONE on a per_month sale (CLARIFIED 22 Sep: a one-time sale's only basis is total)", { version: 1, type: "one_time" }, "400 SALE_INVALID"],
    ["amount 0", { version: 1, amount: 0 }, "400 AMOUNT_INVALID"], ["amount 10,000,000,001", { version: 1, amount: 10000000001 }, "400 AMOUNT_INVALID"],
    ["amount '5'", { version: 1, amount: "5" }, "400 AMOUNT_INVALID"], ["amount 1.5", { version: 1, amount: 1.5 }, "400 AMOUNT_INVALID"],
    ["currency USD", { version: 1, currency: "USD" }, "400 SALE_INVALID"], ["currency 'aed'", { version: 1, currency: "aed" }, "400 SALE_INVALID"],
    ["source not a key", { version: 1, source: "friend" }, "400 FIELD_INVALID"],
    ["a term while the stage is not won", { version: 1, term: { start: "2026-10", months: 12 } }, "400 TERM_NOT_EDITABLE"],
  ]) await refuse("PATCH", `route 6: ${label}`, "se", "PATCH", opp(OB), body, want, { extra: errWord, wantExtra: "error=vocab" });
  for (const [label, body, want] of [
    ["FIELD_NOT_EDITABLE before NO_CHANGES (a non-editable field alone)", { version: 1, stage: "won" }, "400 FIELD_NOT_EDITABLE"],
    ["FIELD_NOT_EDITABLE before AMOUNT_INVALID", { version: 1, clientId: 1, amount: 0 }, "400 FIELD_NOT_EDITABLE"],
    ["type/basis before AMOUNT_INVALID", { version: 1, basis: "total", amount: 0 }, "400 SALE_INVALID"],
    ["AMOUNT_INVALID before the currency check", { version: 1, amount: 0, currency: "USD" }, "400 AMOUNT_INVALID"],
    ["the currency check before FIELD_INVALID (source)", { version: 1, currency: "USD", source: "friend" }, "400 SALE_INVALID"],
    ["FIELD_INVALID (source) before TERM_NOT_EDITABLE", { version: 1, source: "friend", term: { start: "2026-10", months: 12 } }, "400 FIELD_INVALID"],
  ]) await refuse("ORDER", `route 6: ${label}`, "se", "PATCH", opp(OB), body, want);
  await refuse("PATCH", "route 6: type one_time ALONE on a recurring per_quarter sale: the resulting pair is invalid", "se", "PATCH", opp(T(O.TAX, "O.TAX")), { version: 1, type: "one_time" }, "400 SALE_INVALID",
    { extra: errWord, wantExtra: "error=vocab" });
  await refuse("AUDIT", "route 6: a session account without a name cannot write", "nameless", "PATCH", opp(T(O2A, "O2A")), { version: 1, amount: 5 }, "403 SESSION_ACTOR_REQUIRED");
  await refuse("ORDER", "route 6: AMOUNT_INVALID before SESSION_ACTOR_REQUIRED", "nameless", "PATCH", opp(T(O2A, "O2A")), { version: 1, amount: 0 }, "400 AMOUNT_INVALID");
  const changedOf = (e) => [].concat(e?.facts?.changed ?? ["<none>"]).sort().join(",") || "[]";
  await write("PATCH", "route 6 amount 1000 → 1200", "se", "PATCH", opp(OB), { version: 1, amount: 1200 }, 2, (r, o, e) => {
    check("PATCH", "  ...answer: amount and annualValue follow", "amount=1200 annualValue=14400", `amount=${o?.amount} annualValue=${o?.annualValue}`);
    const d = recById(O.BOOK);
    check("PATCH", "  ...stored: sale.amount, version, updatedBy from the session, updatedAt", "amount=1200 version=2 updatedBy=4 updatedAt=iso",
      `amount=${d?.sale?.amount} version=${d?.version} updatedBy=${d?.updatedByAccountId} updatedAt=${isoWord(d?.updatedAt)}`);
    check("PATCH", "  ...audit message and facts { recordId, companyId, changed }", `updated CRM opportunity #${OB} | changed,companyId,recordId | recordId=${OB} companyId=1 changed=amount`,
      `${e?.message} | ${sortedKeys(e?.facts)} | recordId=${e?.facts?.recordId} companyId=${e?.facts?.companyId} changed=${changedOf(e)}`);
  });
  await write("PATCH", "route 6 the same amount again (changes nothing, still writes and counts)", "se", "PATCH", opp(OB), { version: 2, amount: 1200 }, 3, (r, o, e) => {
    check("PATCH", "  ...`changed` is empty", "changed=[]", `changed=${[].concat(e?.facts?.changed ?? ["<absent>"]).length === 0 ? "[]" : J(e?.facts?.changed ?? null)}`);
  });
  await write("PATCH", "route 6 currency EGP → AED (changeable later, Q88)", "se", "PATCH", opp(OB), { version: 3, currency: "AED" }, 4, (r, o, e) => {
    check("PATCH", "  ...currency AED, changed=currency", "AED changed=currency", `${o?.currency} changed=${changedOf(e)}`);
  });
  await write("PATCH", "route 6 source, and basis per_year with the same type", "se", "PATCH", opp(OB), { version: 4, source: "outbound", type: "recurring", basis: "per_year" }, 5, (r, o, e) => {
    check("PATCH", "  ...changed lists only the fields whose values differ", "basis,source", changedOf(e));
    check("PATCH", "  ...annualValue follows the basis", "1200", String(o?.annualValue));
  });
  await refuse("PATCH", "route 6: the version before the last write", "se", "PATCH", opp(OB), { version: 4, amount: 1 }, "409 VERSION_CONFLICT currentVersion=5", { extra: cur });
}
// ── STAGE — route 7 (O.BOOK now recurring per_year 1200 AED, stage new, version 5) ──
{
  const TERM = { start: "2026-10", months: 12 };
  for (const [label, body, want] of [
    ["to 'signed' (round 2)", { version: 5, to: "signed" }, "400 STAGE_INVALID"], ["to the LABEL 'Won'", { version: 5, to: "Won" }, "400 STAGE_INVALID"],
    ["to 'lost' (its own route)", { version: 5, to: "lost" }, "400 STAGE_INVALID"], ["to missing", { version: 5 }, "400 STAGE_INVALID"],
    ["to the current stage", { version: 5, to: "new" }, "400 STAGE_UNCHANGED"],
    ["to won without a term", { version: 5, to: "won" }, "400 TERM_INVALID"],
    ["to won with a one-time term on a recurring sale", { version: 5, to: "won", term: { end: "2026-12-31" } }, "400 TERM_INVALID"],
    ...[["months 0", { start: "2026-10", months: 0 }], ["months 121", { start: "2026-10", months: 121 }], ["months 1.5", { start: "2026-10", months: 1.5 }],
      ["months '12'", { start: "2026-10", months: "12" }], ["start 2026-13", { start: "2026-13", months: 12 }], ["start 1999-12", { start: "1999-12", months: 12 }],
      ["start 2101-01", { start: "2101-01", months: 12 }], ["start 2026-7", { start: "2026-7", months: 12 }], ["an extra key", { start: "2026-10", months: 12, note: "x" }]]
      .map(([l, term]) => [`to won, term ${l}`, { version: 5, to: "won", term }, "400 TERM_INVALID"]),
    ["a term on a move that is not to won", { version: 5, to: "assessment", term: TERM }, "400 FIELD_INVALID"],
  ]) await refuse("STAGE", `route 7: ${label}`, "se", "POST", opp(OB, "/stage"), body, want, { extra: errWord, wantExtra: "error=vocab" });
  await refuse("ORDER", "route 7: STAGE_INVALID before FIELD_INVALID", "se", "POST", opp(OB, "/stage"), { version: 5, to: "bogus", term: TERM }, "400 STAGE_INVALID");
  await refuse("ORDER", "route 7: STAGE_UNCHANGED before FIELD_INVALID", "se", "POST", opp(OB, "/stage"), { version: 5, to: "new", term: TERM }, "400 STAGE_UNCHANGED");
  await refuse("AUDIT", "route 7: a session account without a name cannot write", "nameless", "POST", opp(T(O2A, "O2A"), "/stage"), { version: 1, to: "assessment" }, "403 SESSION_ACTOR_REQUIRED");
  await refuse("ORDER", "route 7: STAGE_INVALID before SESSION_ACTOR_REQUIRED", "nameless", "POST", opp(T(O2A, "O2A"), "/stage"), { version: 1, to: "bogus" }, "400 STAGE_INVALID");
  const moved = (to, wantHistoryLen) => (r, o, e) => {
    const last = o?.history?.[o.history.length - 1];
    check("STAGE", `  ...stage ${to}, history +1 { event: moved, stage: ${to}, at, byAccountId }, audit message`,
      `stage=${to} history=${wantHistoryLen} last=moved,${to},iso,4 keys=at,byAccountId,event,stage | moved CRM opportunity #${OB} to ${to} recordId=${OB} companyId=1`,
      `stage=${o?.stage} history=${o?.history?.length} last=${[last?.event, last?.stage, isoWord(last?.at), last?.byAccountId].join(",")} keys=${sortedKeys(last)} | ${e?.message} recordId=${e?.facts?.recordId} companyId=${e?.facts?.companyId}`);
  };
  await write("STAGE", "route 7 new → proposition", "se", "POST", opp(OB, "/stage"), { version: 5, to: "proposition" }, 6, moved("proposition", 2));
  await write("STAGE", "route 7 proposition → assessment (backwards, Q19)", "se", "POST", opp(OB, "/stage"), { version: 6, to: "assessment" }, 7, moved("assessment", 3));
  await write("STAGE", "route 7 assessment → new (backwards to the start)", "se", "POST", opp(OB, "/stage"), { version: 7, to: "new" }, 8, moved("new", 4));
  await write("STAGE", "route 7 new → won with the widest recurring term (2000-01, 120 months)", "se", "POST", opp(OB, "/stage"), { version: 8, to: "won", term: { start: "2000-01", months: 120 } }, 9, (r, o, e) => {
    moved("won", 5)(r, o, e);
    check("TERM", "  ...the term is set at won, and stored", `${J({ months: 120, start: "2000-01" })} stored=${J({ months: 120, start: "2000-01" })}`, `${J(canon(o?.term ?? null))} stored=${J(canon(recById(O.BOOK)?.term ?? null))}`);
  });
  for (const [label, body, want] of [
    ["at won: to new (nothing moves back from Won)", { version: 9, to: "new" }, "409 STAGE_LOCKED"],
    ["at won: to won", { version: 9, to: "won", term: { start: "2026-10", months: 12 } }, "400 STAGE_UNCHANGED"],
    ["at won: to proposition with a term (STAGE_LOCKED before FIELD_INVALID)", { version: 9, to: "proposition", term: TERM }, "409 STAGE_LOCKED"],
    ["at won: to 'bogus' (STAGE_INVALID first)", { version: 9, to: "bogus" }, "400 STAGE_INVALID"],
    ["at won: to won with NO term (STAGE_UNCHANGED before TERM_INVALID)", { version: 9, to: "won" }, "400 STAGE_UNCHANGED"],
  ]) await refuse(label.includes("before") || label.includes("first") ? "ORDER" : "STAGE", `route 7 ${label}`, "se", "POST", opp(OB, "/stage"), body, want);
  // PATCH at won: the term is editable, and a type change needs a matching term in the same request.
  await write("TERM", "route 6 at won: a new term of the same type", "se", "PATCH", opp(OB), { version: 9, term: { start: "2026-11", months: 6 } }, 10, (r, o) => {
    check("TERM", "  ...the new term", J({ months: 6, start: "2026-11" }), J(canon(o?.term ?? null)));
  });
  for (const [label, body] of [["a type change without a new term", { version: 10, type: "one_time", basis: "total" }],
    ["a one-time term while the type stays recurring", { version: 10, term: { end: "2027-03-31" } }],
    ["a malformed recurring term", { version: 10, term: { start: "2026-13", months: 6 } }]]) {
    await refuse("TERM", `route 6 at won: ${label}`, "se", "PATCH", opp(OB), body, "400 TERM_INVALID");
  }
  await write("TERM", "route 6 at won: type → one_time with basis total and a one-time term, in one request", "se", "PATCH", opp(OB), { version: 10, type: "one_time", basis: "total", term: { end: "2100-12-31" } }, 11, (r, o) => {
    check("TERM", "  ...type, basis and term changed together", `one_time total ${J({ end: "2100-12-31" })}`, `${o?.type} ${o?.basis} ${J(o?.term ?? null)}`);
  });
  // One-time terms through route 7 (O.SETUP: one_time total 50000 AED, version 1).
  const OS = T(O.SETUP, "O.SETUP");
  for (const [label, term] of [["a recurring term", { start: "2026-10", months: 12 }], ["29 Feb 2026 (not a leap year)", { end: "2026-02-29" }], ["31 April", { end: "2026-04-31" }],
    ["1999-12-31", { end: "1999-12-31" }], ["2101-01-01", { end: "2101-01-01" }], ["an extra key", { end: "2026-12-31", start: "2026-10" }]]) {
    await refuse("TERM", `route 7 one-time to won: ${label}`, "se", "POST", opp(OS, "/stage"), { version: 1, to: "won", term }, "400 TERM_INVALID");
  }
  await write("TERM", "route 7 one-time to won on 29 Feb 2028 (a leap year)", "se", "POST", opp(OS, "/stage"), { version: 1, to: "won", term: { end: "2028-02-29" } }, 2, (r, o) => {
    check("TERM", "  ...the one-time term", J({ end: "2028-02-29" }), J(o?.term ?? null));
  });
}
// ── LOST — route 8 ──
{
  const OT = T(O.TAX, "O.TAX");
  const A512 = "\u{1D538}".repeat(512);
  for (const [label, body, want] of [
    ["reasonKey not a key", { version: 1, reasonKey: "bogus" }, "400 REASON_INVALID"], ["reasonKey missing", { version: 1 }, "400 REASON_INVALID"],
    ["reasonKey the LABEL 'Price'", { version: 1, reasonKey: "Price" }, "400 REASON_INVALID"],
    ["other without a note", { version: 1, reasonKey: "other" }, "400 NOTE_REQUIRED"], ["other with a blank note", { version: 1, reasonKey: "other", note: "   " }, "400 NOTE_REQUIRED"],
    ["other with an empty note", { version: 1, reasonKey: "other", note: "" }, "400 NOTE_REQUIRED"],
    ["a note on two lines (refused, never truncated)", { version: 1, reasonKey: "price", note: "line one\nline two" }, "400 NOTE_INVALID"],
    ["a note of 513 code points (refused, never truncated)", { version: 1, reasonKey: "price", note: `${A512}\u{1D538}` }, "400 NOTE_INVALID"],
    ["a note with a line separator", { version: 1, reasonKey: "price", note: "a\u2028b" }, "400 NOTE_INVALID"],
    ["a note with a format character", { version: 1, reasonKey: "price", note: "zero\u200Bwidth" }, "400 NOTE_INVALID"],
    ["a note that is a number", { version: 1, reasonKey: "price", note: 42 }, "400 NOTE_INVALID"],
    ["other with a two-line note", { version: 1, reasonKey: "other", note: "x\ny" }, "400 NOTE_INVALID"],
  ]) await refuse("LOST", `route 8: ${label}`, "se", "POST", opp(OT, "/lost"), body, want, { extra: errWord, wantExtra: "error=vocab" });
  await refuse("ORDER", "route 8: REASON_INVALID before NOTE_REQUIRED", "se", "POST", opp(OT, "/lost"), { version: 1, reasonKey: "bogus", note: "   " }, "400 REASON_INVALID");
  await refuse("ORDER", "route 8: REASON_INVALID before NOTE_INVALID", "se", "POST", opp(OT, "/lost"), { version: 1, reasonKey: "bogus", note: "a\nb" }, "400 REASON_INVALID");
  await refuse("AUDIT", "route 8: a session account without a name cannot write", "nameless", "POST", opp(T(O2A, "O2A"), "/lost"), { version: 1, reasonKey: "price" }, "403 SESSION_ACTOR_REQUIRED");
  await refuse("ORDER", "route 8: NOTE_INVALID before SESSION_ACTOR_REQUIRED", "nameless", "POST", opp(T(O2A, "O2A"), "/lost"), { version: 1, reasonKey: "price", note: "a\nb" }, "400 NOTE_INVALID");
  await write("LOST", "route 8 other, with a note", "se", "POST", opp(OT, "/lost"), { version: 1, reasonKey: "other", note: "Chose a larger firm." }, 2, (r, o, e) => {
    const last = o?.history?.[o.history.length - 1];
    check("LOST", "  ...lost = { reasonKey, note, at, byAccountId }; the stage is kept", "lost=other|Chose a larger firm.|iso|4 keys=at,byAccountId,note,reasonKey stage=new",
      `lost=${[o?.lost?.reasonKey, o?.lost?.note, isoWord(o?.lost?.at), o?.lost?.byAccountId].join("|")} keys=${sortedKeys(o?.lost)} stage=${o?.stage}`);
    check("LOST", "  ...history +1 { event: lost, stage, at, byAccountId, reasonKey, note }", "lost,new,iso,4,other,Chose a larger firm. keys=at,byAccountId,event,note,reasonKey,stage",
      `${[last?.event, last?.stage, isoWord(last?.at), last?.byAccountId, last?.reasonKey, last?.note].join(",")} keys=${sortedKeys(last)}`);
    check("LOST", "  ...audit message and facts", `marked CRM opportunity #${OT} lost recordId=${OT} companyId=1 reasonKey=other`,
      `${e?.message} recordId=${e?.facts?.recordId} companyId=${e?.facts?.companyId} reasonKey=${e?.facts?.reasonKey}`, "facts graded by inclusion: 'facts including recordId and companyId'");
  });
  for (const [label, method, tail, body, want] of [
    ["route 8 on a lost opportunity", "POST", "/lost", { version: 2, reasonKey: "price" }, "409 OPPORTUNITY_LOST"],
    ["route 6 on a lost opportunity", "PATCH", "", { version: 2, amount: 5 }, "409 OPPORTUNITY_LOST"],
    ["route 7 on a lost opportunity", "POST", "/stage", { version: 2, to: "won", term: { start: "2026-10", months: 12 } }, "409 OPPORTUNITY_LOST"],
  ]) await refuse("LOST", label, "se", method, opp(OT, tail), body, want);
  await refuse("ORDER", "route 6: OPPORTUNITY_LOST before FIELD_NOT_EDITABLE", "se", "PATCH", opp(OT), { version: 2, clientId: 1 }, "409 OPPORTUNITY_LOST");
  await refuse("ORDER", "route 7: OPPORTUNITY_LOST before STAGE_INVALID", "se", "POST", opp(OT, "/stage"), { version: 2, to: "bogus" }, "409 OPPORTUNITY_LOST");
  await refuse("ORDER", "route 8: VERSION_CONFLICT before OPPORTUNITY_LOST", "se", "POST", opp(OT, "/lost"), { version: 9, reasonKey: "price" }, "409 VERSION_CONFLICT currentVersion=2", { extra: cur });
  await refuse("ORDER", "route 8: OPPORTUNITY_LOST before REASON_INVALID (lost, and a bad reason)", "se", "POST", opp(OT, "/lost"), { version: 2, reasonKey: "bogus" }, "409 OPPORTUNITY_LOST");
  await refuse("ORDER", "route 6: VERSION_CONFLICT before OPPORTUNITY_LOST (the id-route prelude runs first)", "se", "PATCH", opp(OT), { version: 9, amount: 5 }, "409 VERSION_CONFLICT currentVersion=2", { extra: cur });
  await refuse("ORDER", "route 7: VERSION_CONFLICT before OPPORTUNITY_LOST (the id-route prelude runs first)", "se", "POST", opp(OT, "/stage"), { version: 9, to: "won", term: { start: "2026-10", months: 12 } }, "409 VERSION_CONFLICT currentVersion=2", { extra: cur });
  // Lost from won is allowed; the stage and the term are kept.
  await write("LOST", "route 8 from won (price, no note)", "se", "POST", opp(OB, "/lost"), { version: 11, reasonKey: "price" }, 12, (r, o) => {
    check("LOST", "  ...note null, stage won kept, term kept", `note=null stage=won term=${J({ end: "2100-12-31" })}`, `note=${JO(o?.lost, "note")} stage=${o?.stage} term=${J(o?.term ?? null)}`);
  });
  // A 512-code-point note is accepted (the bound is inclusive); a spare opportunity (C.A + DEL).
  const olr = await create("se", cbody(CA, [svc("DEL", "one_time", "total", 100)]));
  O.LR = olr.ids[0] ?? null;
  const lr = await call("se", "POST", opp(T(O.LR, "O.LR"), "/lost"), { version: 1, reasonKey: "went_quiet", note: `  ${A512}  ` });
  check("LOST", "route 8: a 512-code-point note (inside spaces) is accepted, whole", "200 went_quiet 512", `${lr.status} ${lr.json?.opportunity?.lost?.reasonKey} ${[...String(lr.json?.opportunity?.lost?.note ?? "")].filter((c) => c !== " ").length}`, why(lr));
}
// ── REOPEN — route 9 ──
{
  const OT = T(O.TAX, "O.TAX");
  await refuse("REOPEN", "route 9: an opportunity that is not lost", "se", "POST", opp(T(O.SETUP, "O.SETUP"), "/reopen"), { version: 2, note: "Harness probe." }, "409 OPPORTUNITY_NOT_LOST");
  await refuse("ORDER", "route 9: OPPORTUNITY_NOT_LOST before NOTE_REQUIRED", "se", "POST", opp(T(O.SETUP, "O.SETUP"), "/reopen"), { version: 2 }, "409 OPPORTUNITY_NOT_LOST");
  for (const [label, body, want] of [
    ["note missing", { version: 2 }, "400 NOTE_REQUIRED"], ["note blank", { version: 2, note: "   " }, "400 NOTE_REQUIRED"],
    ["note on two lines", { version: 2, note: "a\nb" }, "400 NOTE_INVALID"], ["note of 513 code points", { version: 2, note: "\u{1D538}".repeat(513) }, "400 NOTE_INVALID"],
  ]) await refuse("REOPEN", `route 9: ${label}`, "se", "POST", opp(OT, "/reopen"), body, want, { extra: errWord, wantExtra: "error=vocab" });
  const t2 = await create("se", cbody(CA, [TAXm()]));
  O.TAX2 = t2.ids[0] ?? null;
  check("CREATE", "a LOST opportunity does not block a new one for the same client and template", "201 new", `${t2.r.status} ${t2.list?.[0]?.stage}`, why(t2.r));
  await refuse("REOPEN", "route 9: another OPEN opportunity exists for the same client and template", "se", "POST", opp(OT, "/reopen"), { version: 2, note: "Back on." },
    `409 OPEN_OPPORTUNITY_EXISTS opportunityId=${T(O.TAX2, "O.TAX2")}`, { extra: (r) => `opportunityId=${r.json?.opportunityId}` });
  const l2 = await call("se", "POST", opp(T(O.TAX2, "O.TAX2"), "/lost"), { version: 1, reasonKey: "not_needed" });
  if (l2.status !== 200) console.log(`  setup: lost O.TAX2: ${ans(l2)}`);
  await write("REOPEN", "route 9 with a note", "se", "POST", opp(OT, "/reopen"), { version: 2, note: "The client asked again." }, 3, (r, o, e) => {
    const last = o?.history?.[o.history.length - 1];
    check("REOPEN", "  ...lost cleared, stage kept, history +1 { event: reopened, stage, at, byAccountId, note }", "lost=null stage=new last=reopened,new,iso,4,The client asked again. keys=at,byAccountId,event,note,stage",
      `lost=${JO(o, "lost")} stage=${o?.stage} last=${[last?.event, last?.stage, isoWord(last?.at), last?.byAccountId, last?.note].join(",")} keys=${sortedKeys(last)}`);
    check("REOPEN", "  ...audit message", `reopened CRM opportunity #${OT}`, String(e?.message));
    check("REOPEN", "  ...the stall clock restarts: daysInStage 0, not stalled", "0 false", `${o?.daysInStage} ${o?.stalled}`);
  });
  await write("REOPEN", "route 9 from won keeps the stage and the term", "se", "POST", opp(OB, "/reopen"), { version: 12, note: "The client came back." }, 13, (r, o) => {
    check("REOPEN", "  ...stage won, term kept, lost null", `won ${J({ end: "2100-12-31" })} null`, `${o?.stage} ${J(o?.term ?? null)} ${JO(o, "lost")}`);
  });
  // The client archived: a lost opportunity of C.B, with another open one for the same template.
  const OB2 = T(O.B2, "O.B2");
  const lb = await call("se", "POST", opp(OB2, "/lost"), { version: 1, reasonKey: "went_elsewhere" });
  const b3 = await create("se", cbody(T(C.B, "C.B"), [svc("BOOK", "recurring", "per_month", 450)]));
  O.B3 = b3.ids[0] ?? null;
  const archB = await call("se", "PATCH", `${CLIENTS}/${T(C.B, "C.B")}`, { version: recById(C.B)?.version ?? 1, archived: true });
  if (lb.status !== 200 || archB.status !== 200) console.log(`  setup: O.B2 lost ${lb.status}, C.B archived ${archB.status}`);
  await refuse("REOPEN", "route 9: the client is archived", "se", "POST", opp(OB2, "/reopen"), { version: 2, note: "Harness probe." }, "400 CLIENT_ARCHIVED");
  await refuse("ORDER", "route 9: NOTE_REQUIRED before CLIENT_ARCHIVED", "se", "POST", opp(OB2, "/reopen"), { version: 2 }, "400 NOTE_REQUIRED");
  await refuse("ORDER", "route 9: NOTE_INVALID before CLIENT_ARCHIVED (a two-line note, the client archived)", "se", "POST", opp(OB2, "/reopen"), { version: 2, note: "line one\nline two" }, "400 NOTE_INVALID");
  await refuse("ORDER", "route 9: CLIENT_ARCHIVED before OPEN_OPPORTUNITY_EXISTS (both hold)", "se", "POST", opp(OB2, "/reopen"), { version: 2, note: "Harness probe." }, "400 CLIENT_ARCHIVED",
    { note: `open for the pair: ${T(O.B3, "O.B3")}` });
  const unB = await call("se", "PATCH", `${CLIENTS}/${T(C.B, "C.B")}`, { version: recById(C.B)?.version ?? 1, archived: false });
  if (unB.status !== 200) console.log(`  setup: C.B un-archived ${unB.status}`);
  await refuse("REOPEN", "route 9: unarchived, the other open opportunity now answers", "se", "POST", opp(OB2, "/reopen"), { version: 2, note: "Harness probe." },
    `409 OPEN_OPPORTUNITY_EXISTS opportunityId=${T(O.B3, "O.B3")}`, { extra: (r) => `opportunityId=${r.json?.opportunityId}` });
}
// ── nameless / the Administrator on the company-2 opportunity O2A ──
{
  const a = await call("admin", "PATCH", opp(T(O2A, "O2A")), { version: 1, amount: 777 });
  check("COMPANY", "the Administrator may address an opportunity of any company, without naming it", "200 amount=777 companyId=2", `${a.status} amount=${a.json?.opportunity?.amount} companyId=${a.json?.opportunity?.companyId}`, why(a));
  const lost = await call("bpe2", "POST", opp(T(O2A, "O2A"), "/lost"), { version: 2, reasonKey: "price" });
  check("LOST", "a company-2 account marks its company's opportunity lost", "200 version=3", `${lost.status} version=${lost.json?.opportunity?.version}`, why(lost));
  await refuse("AUDIT", "route 9: a session account without a name cannot write", "nameless", "POST", opp(T(O2A, "O2A"), "/reopen"), { version: 3, note: "Harness probe." }, "403 SESSION_ACTOR_REQUIRED");
  await refuse("ORDER", "route 9: NOTE_REQUIRED before SESSION_ACTOR_REQUIRED", "nameless", "POST", opp(T(O2A, "O2A"), "/reopen"), { version: 3 }, "400 NOTE_REQUIRED");
}
// ── AUDIT on an id route: the session wins over x-actor-name and a body field ──
{
  const r = await call("se", "PATCH", opp(T(O.PAY, "O.PAY")), { version: 1, amount: 701, actorName: "Harness Impostor" }, { "x-actor-name": "Harness Impostor" });
  const e = lastAudit();
  check("AUDIT", "route 6 sent with x-actor-name and a body actorName: the entry names the session account", `200 actor=${BY.se.name} actorAccountId=4 impostor-entries=0`,
    `${r.status} actor=${e?.actor} actorAccountId=${e?.actorAccountId} impostor-entries=${auditEntries().filter((x) => String(x?.actor).includes("Impostor")).length}`, why(r));
}
// ── RACE on the id routes: one version, two writers, each a real change: exactly one lands ──
{
  const OP = T(O.PAY, "O.PAY");
  const p = await Promise.all([call("se", "PATCH", opp(OP), { version: 2, amount: 702 }), call("se", "PATCH", opp(OP), { version: 2, amount: 703 })]);
  check("RACE", "route 6: two PATCHes on one version — one 200, one 409 VERSION_CONFLICT; stored version 3", "200 -,409 VERSION_CONFLICT stored=3",
    `${p.map(ans).sort().join(",")} stored=${recById(O.PAY)?.version}`);
  const st = await Promise.all([call("se", "POST", opp(OP, "/stage"), { version: 3, to: "assessment" }), call("se", "POST", opp(OP, "/stage"), { version: 3, to: "proposition" })]);
  check("RACE", "route 7: two moves on one version — one 200, one 409 VERSION_CONFLICT; stored version 4, one moved entry", "200 -,409 VERSION_CONFLICT stored=4 moved=1",
    `${st.map(ans).sort().join(",")} stored=${recById(O.PAY)?.version} moved=${(recById(O.PAY)?.history || []).filter((x) => x?.event === "moved").length}`);
}
// ── TEMPLATE-ID in use: DELETE refused, rename and archive followed by id (§1.2) ──
{
  const ren = await create("se", cbody(CA, [svc("REN", "recurring", "per_month", 10)]));
  O.REN = ren.ids[0] ?? null;
  const TIU = "This service is used by CRM opportunities. Archive it instead.";
  const tiu = (r) => `error=${r.json?.error === TIU ? "contract-text" : cap(J(r.json?.error ?? null), 50)}`;
  await refuse("TEMPLATE-ID", "Settings DELETE of a template an OPEN opportunity references: 409 TEMPLATE_IN_USE, kept", "admin", "DELETE", `${SETTINGS_SERVICES}/${enc(N.BOOK)}`, undefined,
    "409 TEMPLATE_IN_USE", { extra: tiu, wantExtra: "error=contract-text" });
  await refuse("TEMPLATE-ID", "Settings DELETE of a template only a LOST opportunity references: 409 TEMPLATE_IN_USE ('any CRM opportunity')", "admin", "DELETE", `${SETTINGS_SERVICES}/${enc(N.DEL)}`, undefined,
    "409 TEMPLATE_IN_USE", { extra: tiu, wantExtra: "error=contract-text" });
  const nocrm = await call("admin", "DELETE", `${SETTINGS_SERVICES}/${enc(N.NOCRM)}`);
  check("TEMPLATE-ID", "control: with dozens of opportunities in the store, a template NONE references still deletes (200, gone)", "200 gone opportunities=>=20",
    `${nocrm.status} ${templatesOnDisk().some((t) => t?.name === N.NOCRM) ? "present" : "gone"} opportunities=${records().filter((r) => r?.kind === "opportunity").length >= 20 ? ">=20" : records().filter((r) => r?.kind === "opportunity").length}`, why(nocrm));
  const RENAMED = "Harness Renamed Service";
  const pr = await call("admin", "PUT", `${SETTINGS_SERVICES}/${enc(N.REN)}`, { name: RENAMED, stages: stagesFor(), stagePhases: phasesFor() });
  const g = await call("se", "GET", OPPS);
  const o = (Array.isArray(g.json?.opportunities) ? g.json.opportunities : []).find((x) => x?.id === O.REN);
  check("READ", "after a Settings rename, the opportunity shows the template's CURRENT name, found by id", `200 200 templateId=${tid("REN")} serviceName=${RENAMED} family=other serviceMissing=false`,
    `${pr.status} ${g.status} templateId=${o?.templateId} serviceName=${o?.serviceName} family=${o?.family} serviceMissing=${o?.serviceMissing}`);
  const s = await call("se", "GET", SERVICES);
  const it = (Array.isArray(s.json?.services) ? s.json.services : []).find((x) => x?.id === ID.REN);
  check("SERVICES", "route 2 after the rename: the same id, the new name", `id=${tid("REN")} name=${RENAMED}`, `id=${it?.id} name=${it?.name}`);
  const ar = await call("admin", "PATCH", `${SETTINGS_SERVICES}/${enc(RENAMED)}/archive`, { archived: true });
  const g2 = await call("se", "GET", OPPS);
  const o2 = (Array.isArray(g2.json?.opportunities) ? g2.json.opportunities : []).find((x) => x?.id === O.REN);
  check("READ", "an archived template: its opportunity is still listed, flagged serviceArchived", `200 listed serviceArchived=true serviceName=${RENAMED}`,
    `${ar.status} ${o2 ? "listed" : "absent"} serviceArchived=${o2?.serviceArchived} serviceName=${o2?.serviceName}`);
  const s2 = await call("se", "GET", SERVICES);
  const it2 = (Array.isArray(s2.json?.services) ? s2.json.services : []).find((x) => x?.id === ID.REN);
  check("SERVICES", "route 2: an archived template stays listed, flagged, not ready", "archived=true ready=false", `archived=${it2?.archived} ready=${it2?.ready}`);
  await refuse("CREATE", "route 5 with the archived template: SERVICE_NOT_READY", "se", "POST", OPPS, cbody(T(C.NONE, "C.NONE"), [svc("REN", "recurring", "per_month", 10)]), "400 SERVICE_NOT_READY index=0", { extra: idxWord });
  const back = await call("admin", "PATCH", `${SETTINGS_SERVICES}/${enc(RENAMED)}/archive`, { archived: false });
  if (back.status !== 200) console.log(`  setup: restore ${RENAMED}: ${ans(back)}`);
}
// ── Q88: changing a client's Dubai tag later changes no existing opportunity's currency ──
{
  const p = await call("se", "PATCH", `${CLIENTS}/${T(C.ENG, "C.ENG")}`, { version: recById(C.ENG)?.version ?? 1, dubai: true });
  const g = await call("se", "GET", OPPS);
  const o = (Array.isArray(g.json?.opportunities) ? g.json.opportunities : []).find((x) => x?.id === O.ENG);
  check("MONEY", "the client's Dubai tag set later: the opportunity's currency stays EGP; clientDubai reads the client", "200 currency=EGP clientDubai=true",
    `${p.status} currency=${o?.currency} clientDubai=${o?.clientDubai}`);
}
// ── READ — route 1 ──
{
  const b2 = await create("bpe2", cbody(T(C.C2, "C.C2"), [svc("TAX", "recurring", "per_month", 90)]));
  O.C2T = b2.ids[0] ?? null;
  const g = await call("se", "GET", OPPS);
  const list = Array.isArray(g.json?.opportunities) ? g.json.opportunities : null;
  const ids = list ? list.map((o) => o?.id) : [];
  const r4 = await call("se", "GET", RATE);
  check("READ", "route 1: 200 { companyId, opportunities, exchangeRate }", "200 companyId,exchangeRate,opportunities companyId=1", `${g.status} ${sortedKeys(g.json)} companyId=${g.json?.companyId}`);
  check("READ", "route 1: sorted by id", "ascending", list ? (ids.every((x, i) => i === 0 || ids[i - 1] < x) ? (ids.length >= 10 ? "ascending" : `only ${ids.length}`) : "unsorted") : `status ${g.status}`,
    "here the store order IS id order, so this row alone cannot catch a missing sort; the SEED rows (records written out of id order) can");
  check("READ", "route 1: only company 1's opportunities", "foreign=0 has-company1-set", list ? `foreign=${list.filter((o) => o?.companyId !== 1).length} ${[O.BOOK, O.SETUP, O.ENG, O.PROJ, O.RACE].every((x) => x && ids.includes(x)) ? "has-company1-set" : "missing some"}` : `status ${g.status}`);
  const LOSTSET = [O.NONE1, O.TAX2, O.LR, O.B2];
  check("READ", "route 1: lost opportunities are left out without includeLost", "none listed", list ? (LOSTSET.every((x) => x) ? (LOSTSET.some((x) => ids.includes(x)) ? "some listed" : "none listed") : "setup: lost set not made") : `status ${g.status}`);
  check("SHAPE", "route 1: every item has exactly the projection's keys, and no label anywhere", "all labels=none",
    list ? `${list.length && list.every((o) => sortedKeys(o) === globalThis.__OPP_KEYS) ? "all" : "not all"} labels=${/"[A-Za-z]*[Ll]abel"\s*:/.test(J(g.json)) ? "present" : "none"}` : `status ${g.status}`);
  // READING (ambiguous): "exchangeRate as in route 4" — route 4's exchangeRate value, or route 4's whole body.
  checkAny("READ", "route 1: exchangeRate as in route 4", [JO(r4.json, "exchangeRate", "<route 4 exchangeRate>"), J(r4.json ?? "<route 4 body>")], JO(g.json, "exchangeRate"),
    "AMBIGUOUS: accepted as route 4's exchangeRate value or route 4's whole body");
  const gl = await call("se", "GET", `${OPPS}${q({ includeLost: 1 })}`);
  const ll = Array.isArray(gl.json?.opportunities) ? gl.json.opportunities : [];
  check("READ", "route 1 includeLost=1: the lost ones are listed, each with its reason", "listed reasons=not_needed,not_needed,went_quiet,went_elsewhere",
    LOSTSET.every((x) => x) ? `${LOSTSET.every((x) => ll.some((o) => o?.id === x)) ? "listed" : "missing"} reasons=${LOSTSET.map((x) => ll.find((o) => o?.id === x)?.lost?.reasonKey).join(",")}` : `status ${gl.status}`);
  const gt = await call("se", "GET", `${OPPS}${q({ includeLost: "true" })}`);
  const lt = Array.isArray(gt.json?.opportunities) ? gt.json.opportunities.map((o) => o?.id) : null;
  check("READ", "route 1 includeLost=true is not includeLost=1: lost left out (READING, as 1a's includeArchived=1)", "200 none listed",
    lt ? `${gt.status} ${LOSTSET.every((x) => x) ? (LOSTSET.some((x) => lt.includes(x)) ? "some listed" : "none listed") : "setup"}` : `status ${gt.status}`);
  const ob = list?.find((o) => o?.id === O.BOOK);
  check("READ", "O.BOOK as route 1 returns it after its whole life",
    `type=one_time basis=total amount=1200 currency=AED annualValue=1200 stage=won term=${J({ end: "2100-12-31" })} lost=null source=outbound version=13 family=bookkeeping serviceName=${N.BOOK} batchId=${T(O.BATCH, "B1 batch")} daysInStage=0 stalled=false`,
    ob ? `type=${ob.type} basis=${ob.basis} amount=${ob.amount} currency=${ob.currency} annualValue=${ob.annualValue} stage=${ob.stage} term=${JO(ob, "term")} lost=${JO(ob, "lost")} source=${ob.source} version=${ob.version} family=${ob.family} serviceName=${ob.serviceName} batchId=${ob.batchId} daysInStage=${ob.daysInStage} stalled=${ob.stalled}` : "not listed");
  check("READ", "O.BOOK's history, in order", "created:new moved:proposition moved:assessment moved:new moved:won lost:won reopened:won",
    ob ? (ob.history || []).map((e) => `${e?.event}:${e?.stage}`).join(" ") : "not listed");
  const g2 = await call("bpe2", "GET", OPPS);
  const l2 = Array.isArray(g2.json?.opportunities) ? g2.json.opportunities : null;
  check("READ", "a company-2 account reads company 2 only (its lost O2A left out)", `200 companyId=2 ids=${T(O.C2T, "O.C2T")}`,
    l2 ? `${g2.status} companyId=${g2.json?.companyId} ids=${l2.map((o) => o?.id).join(",")}` : `status ${g2.status}`);
  const ga = await call("admin", "GET", `${OPPS}${q({ companyId: 2, includeLost: 1 })}`);
  check("READ", "the Administrator reads company 2 by naming it", `200 companyId=2 ids=${[O2A, O.C2T].map((x, i) => T(x, i ? "O.C2T" : "O2A")).join(",")}`,
    `${ga.status} companyId=${ga.json?.companyId} ids=${(Array.isArray(ga.json?.opportunities) ? ga.json.opportunities : []).map((o) => o?.id).join(",")}`);
}
// ── READ — route 3, the client lookup ──
{
  for (const [label, qs, want] of [["q of 1 code point", { q: "a" }, "400 QUERY_INVALID"], ["q missing", {}, "400 QUERY_INVALID"],
    ["q of 161 code points", { q: "F".repeat(161) }, "400 QUERY_INVALID"], ["q of 1 astral code point (2 UTF-16 units)", { q: "\u{1D538}" }, "400 QUERY_INVALID"],
    ["q '  ab  ' (2 code points after trimming)", { q: "  ab  " }, "200 -"]]) {
    await refuse("READ", `route 3: ${label}`, "se", "GET", `${LOOKUP}${q(qs)}`, undefined, want);
  }
  const names = (r) => (Array.isArray(r.json?.clients) ? r.json.clients.map((c) => c?.name).join(" | ") : `status ${r.status}`);
  const a = await call("se", "GET", `${LOOKUP}${q({ q: "Lookup Entry" })}`);
  // The 22 were made 22 → 1: store order is the reverse of name order, so an unsorted or capped-before-sorting answer fails.
  check("READ", "route 3: 22 company-1 matches → the first 20 BY NAME (made in reverse); the archived one and company 2's are left out",
    Array.from({ length: 20 }, (_, i) => `Fixture Lookup Entry ${String(i + 1).padStart(2, "0")}`).join(" | "), names(a));
  check("SHAPE", "route 3: { companyId, clients: [ { id, name, dubai } ] }", "clients,companyId companyId=1 item=dubai,id,name", `${sortedKeys(a.json)} companyId=${a.json?.companyId} item=${sortedKeys(a.json?.clients?.[0])}`);
  const b = await call("se", "GET", `${LOOKUP}${q({ q: "birchmont" })}`);
  check("READ", "route 3: a Dubai client carries dubai: true", `id=${T(C.B, "C.B")} name=Fixture Client Birchmont dubai=true`,
    `id=${b.json?.clients?.[0]?.id} name=${b.json?.clients?.[0]?.name} dubai=${b.json?.clients?.[0]?.dubai}`);
  const ltd = await call("se", "GET", `${LOOKUP}${q({ q: "Ltd" })}`);
  check("READ", "route 3: the NAME contains q case-insensitively ('Ltd': not in the key, which drops the suffix)", "Fixture Quillon Ltd", names(ltd));
  const rw = await call("se", "GET", `${LOOKUP}${q({ q: "rowan and sons" })}`);
  check("READ", "route 3: the nameKey contains normalizeClientName(q) ('rowan and sons' is not in the name '… Rowan & Sons')", "Fixture Rowan & Sons", names(rw));
  const pn = await call("se", "GET", `${LOOKUP}${q({ q: "Rowan-And-Sons" })}`);
  check("READ", "route 3: q is normalised before the key test (case, punctuation)", "Fixture Rowan & Sons", names(pn));
  const ar = await call("se", "GET", `${LOOKUP}${q({ q: "Cedarvale" })}`);
  check("READ", "route 3: an archived client is not offered", "200 ", `${ar.status} ${Array.isArray(ar.json?.clients) ? ar.json.clients.map((c) => c?.name).join(" | ") : "?"}`,
    "the Birchmont and Lookup rows show the same route DOES return clients");
  const e50 = await call("se", "GET", `${LOOKUP}${q({ q: "Entry 50" })}`);
  check("COMPANY", "route 3: another company's client is not offered", "200 ", `${e50.status} ${Array.isArray(e50.json?.clients) ? e50.json.clients.map((c) => c?.name).join(" | ") : "?"}`);
  const adm = await call("admin", "GET", `${LOOKUP}${q({ q: "Entry 50", companyId: 2 })}`);
  check("COMPANY", "route 3: the Administrator names company 2 and finds its client", "200 companyId=2 Fixture Lookup Entry 50", `${adm.status} companyId=${adm.json?.companyId} ${names(adm)}`);
}
// ── COMPANY — routes 1-5 and 10-11 against a company-1 account naming company 2 ──
{
  const S = cbody(CA, [svc("SETUP", "one_time", "total", 10)]);
  for (const [label, who, method, url, body, want, o] of [
    ["route 1 query companyId=2", "se", "GET", `${OPPS}${q({ companyId: 2 })}`, undefined, "403 COMPANY_MISMATCH"],
    ["route 1 its own companyId=1", "se", "GET", `${OPPS}${q({ companyId: 1 })}`, undefined, "200 -"],
    ["route 2 query companyId=2 (firm-wide: ignored)", "se", "GET", `${SERVICES}${q({ companyId: 2 })}`, undefined, "200 -"],
    ["route 3 query companyId=2", "se", "GET", `${LOOKUP}${q({ q: "Fixture", companyId: 2 })}`, undefined, "403 COMPANY_MISMATCH"],
    ["route 4 query companyId=2 (firm-wide: ignored)", "se", "GET", `${RATE}${q({ companyId: 2 })}`, undefined, "200 -"],
    ["route 5 body companyId=2", "se", "POST", OPPS, { ...S, companyId: 2 }, "403 COMPANY_MISMATCH"],
    ["route 5 query companyId=2", "se", "POST", `${OPPS}${q({ companyId: 2 })}`, S, "403 COMPANY_MISMATCH"],
    ["route 1 an account with no company", "hrh", "GET", OPPS, undefined, "403 NO_COMPANY"],
    ["route 3 an account with no company", "hrh", "GET", `${LOOKUP}${q({ q: "Fixture" })}`, undefined, "403 NO_COMPANY"],
    ["route 5 an account with no company", "hrh", "POST", OPPS, S, "403 NO_COMPANY"],
    ["route 10 body companyId=2: Administrator-only, so the Settings refusal", "se", "PUT", RATE, { version: 7, rate: "1", asOf: TODAY, companyId: 2 }, "403 -", { wantExtra: "settings-refusal", extra: settingsWord }],
    ["route 11 body companyId=2: the Settings refusal", "se", "PATCH", R11(tid("TAX")), { family: "tax", companyId: 2 }, "403 -", { wantExtra: "settings-refusal", extra: settingsWord }],
  ]) await refuse("COMPANY", `se ${label}`.replace(/^se (route \d+ an account)/, "$1"), who, method, url, body, want, o || {});
  const a11 = await call("admin", "PATCH", R11(tid("PRESET")), { family: "tax", suggestedType: "one_time", companyId: 2 });
  check("COMPANY", "route 11: the Administrator with a companyId in the body (firm-wide: ignored)", "200", String(a11.status), why(a11));
}
await stop();

// ══ PHASE F1 — the checked write FAILS (service-templates.json read-only): the ids are rolled back ══════
const NOT_ASSIGNED_RE = /^\[crm\] service templates: ids NOT assigned \((.+)\) — (\d+) template\(s\) are not offered to the CRM$/;
const notAssignedWord = (line) => { const m = String(line).match(NOT_ASSIGNED_RE); return m ? `${TPL_LINE} ids NOT assigned (<reason>) — ${m[2]} template(s) are not offered to the CRM` : String(line); };
// A fourth template carries a PRESET valid id and both CRM fields: a rollback must remove only the ids it just
// assigned, so route 2 must still offer exactly this one (an implementation that "drops every id" fails).
const PRESET_F = `tpl_${"f1f2".repeat(8)}`;
const F_TEMPLATES = (p) => [tplFixture(`Harness ${p} Alpha`, { crm: { family: "tax", suggestedType: "recurring" } }), tplFixture(`Harness ${p} Beta`),
  tplFixture(`Harness ${p} Gamma`, { archived: true }), tplFixture(`Harness ${p} Preset`, { id: PRESET_F, crm: { family: "tax", suggestedType: "recurring" } })];
const offeredWord = (r) => (Array.isArray(r.json?.services) ? `${r.status} offered=${r.json.services.map((x) => `${x?.id}${x?.ready === true ? "(ready)" : ""}`).join(",") || "none"}` : `status ${r.status}`);
const summaryIds = (r) => (Array.isArray(r.json?.services) ? `${r.json.services.length} templates, ids: ${r.json.services.map((x) => own(x, "id")).filter((x) => x !== "<absent>" && x !== null).join(",") || "none"}` : `status ${r.status}`);
PHASE = "F1";
{
  DD = makeDataDir("f1", { templates: F_TEMPLATES("F1") });
  const bytes = readBytes(DD.TPL);
  let ro = false;
  try { fs.chmodSync(DD.TPL, 0o444); readOnlyMade.add(DD.TPL); ro = true; } catch {}
  h = await boot("F1");
  await waitLog(h, /\[crm\] service templates:/);
  check("TEMPLATE-ID", "the write fails: exactly one line, naming the reason and the three id-less templates not offered", `1 | ${TPL_LINE} ids NOT assigned (<reason>) — 3 template(s) are not offered to the CRM`,
    `${logLines(h, TPL_LINE).length} | ${notAssignedWord(logLine(h, TPL_LINE))}`, ro ? "" : "setup: the file could not be made read-only");
  check("TEMPLATE-ID", "the backup was taken before the write (READING: backup, then the checked write)", "1", String(backupsMatching(TPL_BACKUP_RE).length));
  check("TEMPLATE-ID", "service-templates.json is unchanged on disk", "identical", sha(readBytes(DD.TPL)) === sha(bytes) ? "identical" : "rewritten",
    "base-pass: nothing writes this file at base; F1b shows the same file DOES gain ids once writable");
  const s = await call("admin", "GET", SERVICES);
  check("TEMPLATE-ID", "rolled back: route 2 offers exactly the template whose id was already on disk (ready), none of the three", `200 offered=${PRESET_F}(ready)`, offeredWord(s));
  const ss = await call("admin", "GET", SETTINGS_SERVICES);
  check("TEMPLATE-ID", "nothing is handed out that is not on disk: serviceSummary carries only the preset id", `4 templates, ids: ${PRESET_F}`, summaryIds(ss));
  // (No route-11 row here: the template file is read-only, so a route-11 write cannot succeed in F1. The pair of
  // route-11 rows — an unknown id 404, the preset id 200 — is in F2, where the file is writable.)
  await stop();
  try { fs.chmodSync(DD.TPL, 0o644); readOnlyMade.delete(DD.TPL); } catch {}
  PHASE = "F1b";
  h = await boot("F1b");
  await waitLog(h, /\[crm\] service templates:/);
  checkAny("TEMPLATE-ID", "writable again: the three ids are assigned now", [`${TPL_LINE} 4 with ids, 3 assigned now`, `${TPL_LINE} 1 with ids, 3 assigned now`], logLine(h, TPL_LINE), "AMBIGUOUS: <n> read either way");
  const s2 = await call("admin", "GET", SERVICES);
  const l2 = Array.isArray(s2.json?.services) ? s2.json.services : [];
  check("TEMPLATE-ID", "  ...and route 2 now offers all four (the archived one flagged, the preset id kept)", "200 4 ids-well-formed archived=F,F,T,F preset=kept",
    `${s2.status} ${l2.length} ${l2.length && l2.every((x) => TEMPLATE_ID_RE.test(String(x?.id))) ? "ids-well-formed" : "ids-?"} archived=${l2.map((x) => (x?.archived ? "T" : "F")).join(",")} preset=${l2[3]?.id === PRESET_F ? "kept" : "lost"}`);
  const onDisk = templatesOnDisk();
  check("TEMPLATE-ID", "  ...and they are on disk, matching route 2", "4 same", `${onDisk.filter((t) => TEMPLATE_ID_RE.test(String(t?.id))).length} ${J(onDisk.map((t) => t?.id)) === J(l2.map((x) => x?.id)) ? "same" : "differ"}`);
  await stop();
}
// ══ PHASE F2 — the BACKUP fails (DATA_DIR/backups is a file): the ids are rolled back ══════════════
PHASE = "F2";
{
  DD = makeDataDir("f2", { templates: F_TEMPLATES("F2") });
  fs.writeFileSync(DD.BACKUPS, "harness: a file stands where the backups directory would be");
  const bytes = readBytes(DD.TPL);
  h = await boot("F2");
  await waitLog(h, /\[crm\] service templates:/);
  check("TEMPLATE-ID", "the backup fails: exactly one 'ids NOT assigned' line (three id-less templates)", `1 | ${TPL_LINE} ids NOT assigned (<reason>) — 3 template(s) are not offered to the CRM`,
    `${logLines(h, TPL_LINE).length} | ${notAssignedWord(logLine(h, TPL_LINE))}`);
  check("TEMPLATE-ID", "service-templates.json is unchanged (no write after a failed backup)", "identical", sha(readBytes(DD.TPL)) === sha(bytes) ? "identical" : "rewritten",
    "base-pass: nothing writes this file at base; T1 shows the fix writes it when the backup succeeds");
  const s = await call("admin", "GET", SERVICES);
  check("TEMPLATE-ID", "rolled back: route 2 offers exactly the preset template", `200 offered=${PRESET_F}(ready)`, offeredWord(s));
  await refuse("TEMPLATE-ID", "route 11 on an id no template has: 404", "admin", "PATCH", R11(PRESET_ID), { family: "tax" }, "404 NOT_FOUND");
  const r11 = await call("admin", "PATCH", R11(PRESET_F), { family: "payroll" });
  check("TEMPLATE-ID", "route 11 on the preset id (still offered after the rollback): 200", `200 id=${PRESET_F} family=payroll`, `${r11.status} id=${r11.json?.service?.id} family=${r11.json?.service?.family}`, why(r11));
  // The decisive observation: a later Settings save writes the WHOLE in-memory array. Had the rolled-back ids
  // stayed in memory, they would land on disk now; the preset id must stay.
  const p = await call("admin", "PUT", `${SETTINGS_SERVICES}/${enc("Harness F2 Beta")}`, { name: "Harness F2 Beta", stages: stagesFor(), stagePhases: phasesFor() });
  const after = templatesOnDisk();
  check("TEMPLATE-ID", "a later Settings save writes no rolled-back id: only the preset carries one on disk", `200 ids=${PRESET_F}`,
    `${p.status} ids=${after.filter((t) => t && "id" in t).map((t) => t.id).join(",") || "none"}`,
    "base-pass: the base keeps the preset id as plain data and never adds one; the route-2 rows show the fix's view of the same store");
  const s2 = await call("admin", "GET", SERVICES);
  check("TEMPLATE-ID", "  ...and route 2 still offers exactly the preset", `200 offered=${PRESET_F}(ready)`, offeredWord(s2));
  await stop();
}
// ══ PHASE DUP — two templates share a well-formed id: neither is offered ════════════════════════════
PHASE = "DUP";
{
  const DUP_ID = `tpl_${"1234abcd".repeat(4)}`; const U3 = `tpl_${"a1".repeat(16)}`; const U4 = `tpl_${"b2".repeat(16)}`;
  DD = makeDataDir("dup", { templates: [
    tplFixture("Harness Dup One", { id: DUP_ID, crm: { family: "tax", suggestedType: "recurring" } }),
    tplFixture("Harness Dup Two", { id: DUP_ID, crm: { family: "tax", suggestedType: "recurring" } }),
    tplFixture("Harness Unique Three", { id: U3, crm: { family: "bookkeeping", suggestedType: "recurring" } }),
    tplFixture("Harness Unique Four", { id: U4 }),
  ] });
  const bytes = readBytes(DD.TPL);
  h = await boot("DUP");
  await waitLog(h, /\[crm\] service templates:/);
  check("TEMPLATE-ID", "boot: exactly one line, the first form with the duplicate note appended (CLARIFIED: no id missing)",
    `1 | ${TPL_LINE} <n> with ids, 0 assigned now; duplicate id(s) ${DUP_ID} on 2 templates — those templates are not offered to the CRM`,
    `${logLines(h, TPL_LINE).length} | ${tplLineWord(logLine(h, TPL_LINE))}`, `raw: ${logLine(h, TPL_LINE)}`);
  check("TEMPLATE-ID", "every id is well-formed, so nothing is written and nothing backed up", "identical 0", `${sha(readBytes(DD.TPL)) === sha(bytes) ? "identical" : "rewritten"} ${backupsMatching(TPL_BACKUP_RE).length}`,
    "base-pass: nothing writes at base; T1 shows the file is written when an id is missing");
  const s = await call("admin", "GET", SERVICES);
  check("TEMPLATE-ID", "route 2 offers only the two unique ids (a duplicate id is not offered)", `200 ${U3},${U4}`, `${s.status} ${(Array.isArray(s.json?.services) ? s.json.services : []).map((x) => x?.id).join(",")}`);
  await refuse("TEMPLATE-ID", "route 11 on the duplicated id: 404 NOT_FOUND", "admin", "PATCH", R11(DUP_ID), { family: "tax" }, "404 NOT_FOUND");
  const cl = await call("admin", "POST", CLIENTS, { companyId: 1, name: "Fixture Client Foxglove", clientHandlerAccountId: 3, confirmNear: true });
  const cid = cl.status === 201 ? cl.json.client.id : null;
  await refuse("TEMPLATE-ID", "route 5 with the duplicated id: SERVICE_UNKNOWN", "admin", "POST", OPPS,
    { companyId: 1, clientId: T(cid, "client"), source: "referral", services: [{ templateId: DUP_ID, type: "recurring", basis: "per_month", amount: 10 }] }, "400 SERVICE_UNKNOWN index=0", { extra: idxWord });
  const ok = await call("admin", "POST", OPPS, { companyId: 1, clientId: T(cid, "client"), source: "referral", services: [{ templateId: U3, type: "recurring", basis: "per_month", amount: 10 }] });
  check("TEMPLATE-ID", "control: route 5 with the unique ready template in the same store: 201", "201", String(ok.status), why(ok));
  await stop();
}
// ══ PHASE MALID — a malformed id (the contract does not say whether it is replaced) ═════════════════
PHASE = "MALID";
{
  DD = makeDataDir("malid", { templates: [tplFixture("Harness Malid One", { id: "tpl_NOT-HEX" }), tplFixture("Harness Malid Two"), tplFixture("Harness Malid Three", { id: PRESET_ID })] });
  h = await boot("MALID");
  await waitLog(h, /\[crm\] service templates:/);
  check("TEMPLATE-ID", "a malformed id present: the boot still prints exactly one line", "1", String(logLines(h, TPL_LINE).length));
  const s = await call("admin", "GET", SERVICES);
  const items = Array.isArray(s.json?.services) ? s.json.services : null;
  check("TEMPLATE-ID", "route 2 never offers a malformed id; the id-less template got one; the preset is kept", "200 malformed-offered=0 two=well-formed preset=kept",
    items ? `${s.status} malformed-offered=${items.filter((x) => !TEMPLATE_ID_RE.test(String(x?.id))).length} two=${TEMPLATE_ID_RE.test(String(items.find((x) => x?.name === "Harness Malid Two")?.id)) ? "well-formed" : "no-id"} preset=${items.find((x) => x?.name === "Harness Malid Three")?.id === PRESET_ID ? "kept" : "lost"}` : `status ${s.status}`);
  const one = templatesOnDisk().find((t) => t?.name === "Harness Malid One");
  const offered = (items || []).find((x) => x?.name === "Harness Malid One");
  checkAny("TEMPLATE-ID", "the malformed id is either replaced by a fresh one (and offered) or kept on disk and not offered",
    ["replaced-and-offered", "kept-and-not-offered"],
    !items ? `route 2 did not answer (status ${s.status})` : TEMPLATE_ID_RE.test(String(one?.id)) && offered?.id === one.id ? "replaced-and-offered" : one?.id === "tpl_NOT-HEX" && !offered ? "kept-and-not-offered" : `other (disk=${J(one?.id ?? null)} offered=${J(offered?.id ?? null)})`,
    "AMBIGUOUS: §1.2 says templates that LACK an id get one; a malformed id is neither well-formed nor absent");
  await stop();
}

// ══ PHASE SEED — a records fixture with old timestamps: daysInStage, stalled, the reopen clock ══════
PHASE = "SEED";
const NOW = Date.now(); const DAY = 86400000; const HOUR = 3600000;
const ago = (d, hrs = 0) => new Date(NOW - d * DAY - hrs * HOUR).toISOString();
const SID = { TAX: `tpl_${"5e".repeat(15)}01`, BOOK: `tpl_${"5e".repeat(15)}02`, PAY: `tpl_${"5e".repeat(15)}03`, SETUP: `tpl_${"5e".repeat(15)}04`,
  ADV: `tpl_${"5e".repeat(15)}05`, SPARE: `tpl_${"5e".repeat(15)}06` };
const MISSING_TPL = `tpl_${"ab".repeat(16)}`;
const SEED_TEMPLATES = [
  tplFixture("Harness Seed Tax", { id: SID.TAX, crm: { family: "tax", suggestedType: "recurring" } }),
  tplFixture("Harness Seed Books", { id: SID.BOOK, crm: { family: "bookkeeping", suggestedType: "recurring" } }),
  tplFixture("Harness Seed Payroll", { id: SID.PAY, crm: { family: "payroll", suggestedType: "recurring" } }),
  tplFixture("Harness Seed Setup", { id: SID.SETUP, crm: { family: "corporate", suggestedType: "one_time" } }),
  tplFixture("Harness Seed Advisory", { id: SID.ADV, crm: { family: "other", suggestedType: "recurring" } }),
  tplFixture("Harness Seed Spare", { id: SID.SPARE, crm: { family: "audit", suggestedType: "one_time" } }),
];
const sOpp = (id, clientId, companyId, templateId, sale, stage, history, extra = {}) => ({ kind: "opportunity", id, companyId, clientId, templateId, batchId: id, source: "referral",
  sale, stage, term: null, lost: null, existingAtCreation: false, history, version: history.length, createdAt: history[0].at, createdByAccountId: 4,
  updatedAt: history[history.length - 1].at, updatedByAccountId: 4, ...extra });
const sSale = (type, basis, amount, currency) => ({ type, basis, amount, currency });
// Written OUT of id order (and clients interleaved), so a route-1 answer in store order is visibly unsorted.
const SEED_RECORDS_BY_ID = [
  clientRec(1, 1, "Fixture Seed Client One"),
  clientRec(2, 2, "Fixture Seed Client Two", { dubai: true, clientHandlerAccountId: 5 }),
  sOpp(11, 1, 1, SID.TAX, sSale("recurring", "per_month", 1000, "EGP"), "assessment", [H("created", "assessment", ago(20, 3))], { existingAtCreation: true }),
  sOpp(12, 1, 1, SID.BOOK, sSale("recurring", "per_year", 24000, "AED"), "new", [H("created", "new", ago(14, 20))]),
  sOpp(13, 1, 1, SID.SETUP, sSale("one_time", "total", 5000, "EGP"), "proposition", [H("created", "new", ago(40)), H("moved", "proposition", ago(15, 2))]),
  sOpp(14, 1, 1, SID.PAY, sSale("recurring", "per_quarter", 3000, "EGP"), "new", [H("created", "new", ago(30, 1)), H("lost", "new", ago(20), { reasonKey: "price", note: null })],
    { lost: { reasonKey: "price", note: null, at: ago(20), byAccountId: 4 } }),
  sOpp(15, 1, 1, SID.ADV, sSale("recurring", "per_month", 500, "AED"), "new",
    [H("created", "new", ago(30)), H("lost", "new", ago(25), { reasonKey: "price", note: null }), H("reopened", "new", ago(3, 1), { note: "Back." })]),
  sOpp(16, 1, 1, MISSING_TPL, sSale("one_time", "total", 700, "EGP"), "new", [H("created", "new", ago(16, 1))]),
  sOpp(17, 2, 2, SID.TAX, sSale("recurring", "per_month", 2000, "EGP"), "won", [H("created", "new", ago(50)), H("moved", "won", ago(16, 1))],
    { term: { start: "2026-01", months: 12 } }),
];
const SEED_ORDER = [16, 2, 12, 15, 1, 13, 11, 17, 14];
const SEED_RECORDS = SEED_ORDER.map((id) => SEED_RECORDS_BY_ID.find((r) => r.id === id));
{
  DD = makeDataDir("seed", { templates: SEED_TEMPLATES, records: SEED_RECORDS, sequence: { highWater: 20 } });
  h = await boot("SEED");
  await waitLog(h, /\[crm\] store=/);
  check("STORE", "a valid store with opportunities (one naming a template that no longer exists) loads", "[crm] store=ready records=9 highWater=20", logLine(h, STORE_LINE),
    "the control for the MAL-* rows: at base this store is malformed (unknown kind), so it fails there");
  const g = await call("admin", "GET", `${OPPS}${q({ companyId: 1 })}`);
  const list = Array.isArray(g.json?.opportunities) ? g.json.opportunities : null;
  check("READ", "route 1 (seeded): sorted by id although the file holds 16,12,15,13,11,…; the lost one (14) left out", "200 11,12,13,15,16", list ? `${g.status} ${list.map((o) => o?.id).join(",")}` : `status ${g.status}`);
  const gl = await call("admin", "GET", `${OPPS}${q({ companyId: 1, includeLost: 1 })}`);
  const all = Array.isArray(gl.json?.opportunities) ? gl.json.opportunities : [];
  check("READ", "route 1 includeLost=1 (seeded): all six, sorted by id (the file is not)", "11,12,13,14,15,16", all.map((o) => o?.id).join(","));
  const ds = (id) => { const o = all.find((x) => x?.id === id); return o ? `${id}:${o.daysInStage}/${o.stalled}` : `${id}:absent`; };
  check("READ", "daysInStage (floor, since the last created/moved/reopened) and stalled (> 14 and not lost)", "11:20/true 12:14/false 13:15/true 14:30/false 15:3/false 16:16/true",
    [11, 12, 13, 14, 15, 16].map(ds).join(" "), "14 was lost 20 days ago: the lost event does not restart the clock, and a lost one is never stalled; 15 was reopened 3 days ago");
  const m = all.find((x) => x?.id === 16);
  check("READ", "a template that no longer exists: serviceMissing true, serviceName and family null", "serviceMissing=true serviceName=null family=null templateId kept",
    m ? `serviceMissing=${m.serviceMissing} serviceName=${JO(m, "serviceName")} family=${JO(m, "family")} templateId ${m.templateId === MISSING_TPL ? "kept" : "changed"}` : "absent");
  const e = all.find((x) => x?.id === 11);
  check("READ", "a seeded opportunity's projection", "serviceName=Harness Seed Tax family=tax serviceMissing=false serviceArchived=false clientName=Fixture Seed Client One clientDubai=false existingAtCreation=true annualValue=12000 currency=EGP",
    e ? `serviceName=${e.serviceName} family=${e.family} serviceMissing=${e.serviceMissing} serviceArchived=${e.serviceArchived} clientName=${e.clientName} clientDubai=${e.clientDubai} existingAtCreation=${e.existingAtCreation} annualValue=${e.annualValue} currency=${e.currency}` : "absent");
  const g2 = await call("admin", "GET", `${OPPS}${q({ companyId: 2 })}`);
  const c2 = (Array.isArray(g2.json?.opportunities) ? g2.json.opportunities : []).find((x) => x?.id === 17);
  check("READ", "company 2 (seeded): at won for 16 days, stalled (stalled is not limited to open stages before won)", `17 16/true won ${J({ months: 12, start: "2026-01" })} clientDubai=true`,
    c2 ? `17 ${c2.daysInStage}/${c2.stalled} ${c2.stage} ${J(canon(c2.term))} clientDubai=${c2.clientDubai}` : "absent");
  const lo = await call("admin", "POST", opp(11, "/lost"), { version: 1, reasonKey: "went_quiet" });
  check("LOST", "marking 11 lost does not restart its clock; a lost one is not stalled", "200 daysInStage=20 stalled=false",
    `${lo.status} daysInStage=${lo.json?.opportunity?.daysInStage} stalled=${lo.json?.opportunity?.stalled}`, why(lo));
  const ro = await call("admin", "POST", opp(14, "/reopen"), { version: 2, note: "Back again." });
  check("REOPEN", "reopening 14 (lost for 20 days, created 30 days ago) restarts the stall clock", "200 daysInStage=0 stalled=false lost=null stage=new version=3",
    `${ro.status} daysInStage=${ro.json?.opportunity?.daysInStage} stalled=${ro.json?.opportunity?.stalled} lost=${JO(ro.json?.opportunity, "lost")} stage=${ro.json?.opportunity?.stage} version=${ro.json?.opportunity?.version}`, why(ro));
  await stop();
}
const SEED_GOOD = readBytes(DD.REC);
const SEED_DIR = DD;
// ══ PHASE MAL-* — malformed opportunity stores: the CRM switches off (Q35), the file is never written ══
{
  const base = JSON.parse(SEED_GOOD ? SEED_GOOD.toString("utf8") : "[]");
  const edit = (id, fn) => base.map((r) => (r?.id === id ? fn(JSON.parse(JSON.stringify(r))) : r));
  const VARIANTS = [
    ["cross-company", "an opportunity whose clientId names a client of another company", edit(12, (r) => ({ ...r, clientId: 2 }))],
    ["term-at-new", "a term on an opportunity at stage new", edit(12, (r) => ({ ...r, stage: "new", term: { start: "2026-10", months: 12 } }))],
    ["other-no-note", "lost with reason other and no note", edit(13, (r) => ({ ...r, lost: { reasonKey: "other", note: null, at: ago(1), byAccountId: 4 },
      history: [...r.history, H("lost", r.stage, ago(1), { reasonKey: "other", note: null })] }))],
  ];
  const BASE_NOTE = "base-pass: the base cannot read ANY opportunity record (unknown kind), so every opportunity store is malformed there; the SEED 'store=ready' row is the control that fails at base";
  for (const [tag, what, value] of VARIANTS) {
    PHASE = `MAL-${tag}`;
    DD = SEED_DIR;
    const bytes = Buffer.from(JSON.stringify(value, null, 2), "utf8");
    fs.writeFileSync(DD.REC, bytes);
    const aside = path.join(SCRATCH, "rec-backups-seen"); fs.mkdirSync(aside, { recursive: true });
    for (const f of backupsMatching(REC_BACKUP_RE)) fs.renameSync(path.join(DD.BACKUPS, f), path.join(aside, `${Date.now()}-${f}`));
    h = await boot(`MAL ${tag}`, {}, { mayCrash: true });
    if (h?.crashed) { check("MALFORMED", `${what}: the server keeps running`, "running", `exited ${h.exitCode}`); continue; }
    await waitLog(h, /\[crm\] store=/);
    const code = (() => { const m = logLine(h, STORE_LINE).match(/^\[crm\] store=unavailable \(([A-Z_]+):/); return m ? `unavailable ${m[1]}` : logLine(h, STORE_LINE); })();
    check("MALFORMED", `${what}: boot line`, "unavailable CRM_STORE_UNAVAILABLE", code, BASE_NOTE);
    await refuse("MALFORMED", `${what}: route 1 answers 503`, "admin", "GET", `${OPPS}${q({ companyId: 1 })}`, undefined, "503 CRM_STORE_UNAVAILABLE", { note: BASE_NOTE });
    await refuse("MALFORMED", `${what}: route 5 answers 503`, "admin", "POST", OPPS, { companyId: 1, clientId: 1, source: "referral", services: [{ templateId: SID.SPARE, type: "one_time", basis: "total", amount: 5 }] },
      "503 CRM_STORE_UNAVAILABLE", { note: BASE_NOTE });
    if (tag === "cross-company") {
      await refuse("TEMPLATE-ID", "Settings DELETE while the CRM store is unavailable: 503 CRM_STORE_UNAVAILABLE, the template kept", "admin", "DELETE", `${SETTINGS_SERVICES}/${enc("Harness Seed Spare")}`, undefined,
        "503 CRM_STORE_UNAVAILABLE", { extra: () => (templatesOnDisk().some((t) => t?.name === "Harness Seed Spare") ? "kept" : "deleted"), wantExtra: "kept" });
    }
    const fresh = backupsMatching(REC_BACKUP_RE);
    check("MALFORMED", `${what}: one backup, byte-identical`, "1 identical", `${fresh.length} ${fresh.length === 1 ? (Buffer.compare(readBytes(path.join(DD.BACKUPS, fresh[0])) || Buffer.alloc(0), bytes) === 0 ? "identical" : "differs") : "-"}`, BASE_NOTE);
    check("MALFORMED", `${what}: crm-records.json is never written`, "identical", Buffer.compare(readBytes(DD.REC) || Buffer.alloc(0), bytes) === 0 ? "identical" : "rewritten", BASE_NOTE);
    const me = await call("admin", "GET", "/integrations/odoo/me");
    check("MALFORMED", `${what}: the rest of the dashboard answers (/me)`, "200", String(me.status), "base-pass: control");
    await stop();
  }
  DD = SEED_DIR;
  if (SEED_GOOD) fs.writeFileSync(DD.REC, SEED_GOOD);
}
// ══ PHASE SM-* — a malformed crm-settings.json: the rate is unavailable, the CRM stays on ═══════════
{
  const SVARIANTS = [
    ["unparseable", Buffer.from("{ harness: not json", "utf8"), {}],
    ["rate-scaled-disagree", Buffer.from(JSON.stringify({ version: 3, exchangeRate: { rate: "13.45", scaled: 134000, asOf: "2026-09-01", updatedAt: ISO0, updatedByAccountId: 1 } }, null, 2), "utf8"), { CRM_ROLLOUT: "all" }],
  ];
  for (const [tag, bytes, env] of SVARIANTS) {
    PHASE = `SM-${tag}`;
    DD = SEED_DIR;
    fs.writeFileSync(DD.SET, bytes);
    const aside = path.join(SCRATCH, "set-backups-seen"); fs.mkdirSync(aside, { recursive: true });
    for (const f of backupsMatching(SET_BACKUP_RE)) fs.renameSync(path.join(DD.BACKUPS, f), path.join(aside, `${Date.now()}-${f}`));
    h = await boot(`SM ${tag}`, env, { mayCrash: true });
    if (h?.crashed) { check("SETTINGS-STORE", `${tag}: the server keeps running`, "running", `exited ${h.exitCode}`); continue; }
    await waitLog(h, /\[crm\] settings=/); await waitLog(h, /\[crm\] store=/);
    check("SETTINGS-STORE", `${tag}: boot line`, "[crm] settings=unavailable (<reason>)", logLine(h, SETTINGS_LINE).replace(/^\[crm\] settings=unavailable \(.+\)$/, "[crm] settings=unavailable (<reason>)"));
    check("SETTINGS-STORE", `${tag}: the CRM itself stays on`, "[crm] store=ready records=9 highWater=20", logLine(h, STORE_LINE));
    const fresh = backupsMatching(SET_BACKUP_RE);
    check("SETTINGS-STORE", `${tag}: backed up (reason malformed), byte-identical`, "1 identical",
      `${fresh.length} ${fresh.length === 1 ? (Buffer.compare(readBytes(path.join(DD.BACKUPS, fresh[0])) || Buffer.alloc(0), bytes) === 0 ? "identical" : "differs") : "-"}`);
    const g = await call("admin", "GET", RATE);
    check("SETTINGS-STORE", `${tag}: route 4 reads unavailable, never a number`, "200 available=false exchangeRate=null", `${g.status} available=${g.json?.available} exchangeRate=${JO(g.json, "exchangeRate")}`);
    await refuse("SETTINGS-STORE", `${tag}: route 10 answers 503 SETTINGS_UNAVAILABLE, the file untouched`, "admin", "PUT", RATE, { version: 3, rate: "13.45", asOf: TODAY }, "503 SETTINGS_UNAVAILABLE",
      { extra: errWord, wantExtra: "error=vocab" });
    await refuse("ORDER", `${tag}: route 10 SETTINGS_UNAVAILABLE before VERSION_REQUIRED`, "admin", "PUT", RATE, { rate: "13.45", asOf: TODAY }, "503 SETTINGS_UNAVAILABLE");
    await refuse("ORDER", `${tag}: route 10 SETTINGS_UNAVAILABLE before RATE_INVALID`, "admin", "PUT", RATE, { version: 3, rate: "abc", asOf: TODAY }, "503 SETTINGS_UNAVAILABLE");
    if (env.CRM_ROLLOUT === "all") {
      await refuse("ORDER", `${tag}: route 10 the Settings refusal before SETTINGS_UNAVAILABLE (the Managing Partner)`, "ceo", "PUT", RATE, { version: 3, rate: "13.45", asOf: TODAY }, "403 -",
        { wantExtra: "settings-refusal", extra: settingsWord });
      await refuse("ORDER", `${tag}: route 10 the declared crmFull wrapper before SETTINGS_UNAVAILABLE (pipeline-only)`, "pipe", "PUT", RATE, { version: 3, rate: "13.45", asOf: TODAY }, "403 -",
        { wantExtra: "wrapper-refusal", extra: wrapperWord });
    }
    const o = await call("admin", "GET", `${OPPS}${q({ companyId: 1 })}`);
    const ex = own(o.json, "exchangeRate");
    checkAny("SETTINGS-STORE", `${tag}: route 1 still answers, with no rate`, ["200 exchangeRate=null", "200 exchangeRate=route-4-body(available=false, exchangeRate=null)"],
      `${o.status} exchangeRate=${ex === null ? "null" : ex && typeof ex === "object" && ex.available === false && ex.exchangeRate === null ? "route-4-body(available=false, exchangeRate=null)" : J(ex)}`,
      "AMBIGUOUS: 'exchangeRate as in route 4' read as route 4's exchangeRate value or its whole body");
    const w = await call("admin", "PATCH", opp(12), { version: recById(12)?.version ?? 1, amount: 24001 + (tag === "unparseable" ? 0 : 1) });
    check("SETTINGS-STORE", `${tag}: a CRM write still works, and the settings file is still not written`, "200 identical",
      `${w.status} ${Buffer.compare(readBytes(DD.SET) || Buffer.alloc(0), bytes) === 0 ? "identical" : "rewritten"}`, why(w));
    await stop();
  }
}
// ══ PHASE NOPAIR — the company pair unset: the Administrator's company routes 503, firm-wide routes answer ══
// (1a §1.4: "The pair itself is not configured: 503 COMPANY_PAIR_UNCONFIGURED"; §1.9: routes 2 and 4 are firm-wide.)
PHASE = "NOPAIR";
{
  DD = SEED_DIR;
  try { fs.rmSync(DD.SET, { force: true }); } catch {}   // the SM phases left a malformed settings file; this phase is about the pair
  h = await boot("NOPAIR", { CRM_ROLLOUT: "all", UID1723_KOZMAN_COMPANY_ID: undefined, UID1723_BENCHMARK_COMPANY_ID: undefined }, { mayCrash: true });
  if (h?.crashed) check("COMPANY", "no company pair: the server keeps running", "running", `exited ${h.exitCode}`);
  else {
    for (const [label, method, url, body, want] of [
      ["route 1 (companyId=1)", "GET", `${OPPS}${q({ companyId: 1 })}`, undefined, "503 COMPANY_PAIR_UNCONFIGURED"],
      ["route 3 (companyId=1)", "GET", `${LOOKUP}${q({ q: "Fixture", companyId: 1 })}`, undefined, "503 COMPANY_PAIR_UNCONFIGURED"],
      ["route 5 (companyId=1)", "POST", OPPS, { companyId: 1, clientId: 1, source: "referral", services: [{ templateId: SID.SPARE, type: "one_time", basis: "total", amount: 5 }] }, "503 COMPANY_PAIR_UNCONFIGURED"],
      ["route 2, firm-wide, still answers", "GET", SERVICES, undefined, "200 -"],
      ["route 4, firm-wide, still answers", "GET", RATE, undefined, "200 -"],
    ]) await refuse("COMPANY", `no company pair: admin ${label}`, "admin", method, url, body, want);
    // A non-admin's company comes from the account, so the missing pair does not stop it (1a §1.4 puts the pair
    // under the Administrator's rule only).
    const se = await call("se", "GET", OPPS);
    check("COMPANY", "no company pair: a company-1 account still reads its company (the pair governs the Administrator's choice only)", "200 companyId=1",
      `${se.status} companyId=${se.json?.companyId}`, why(se));
    await stop();
  }
}

// ══ PHASE HANDLER — the notification re-checks the STORED handler (CLARIFIED §1.8 route 5) ═════════════
// "The stored handler is re-checked when the notification is sent, with the rule that chose them: active, not a client
// account, in the client's company, and holding a CRM capability. If they no longer qualify … the lead is still
// created and nobody is notified."
PHASE = "HANDLER";
{
  const HT = `tpl_${"4a".repeat(16)}`;
  DD = makeDataDir("handler", {
    templates: [tplFixture("Harness Handler Service", { id: HT, crm: { family: "tax", suggestedType: "recurring" } })],
    // Written as data (the create route would refuse them): a client whose handler is an INVITED account (not active)
    // and one whose handler is a CLIENT PORTAL account.
    records: [clientRec(1, 1, "Fixture Handler Invited", { clientHandlerAccountId: 13 }), clientRec(2, 1, "Fixture Handler Portal", { clientHandlerAccountId: 16 })],
    sequence: { highWater: 2 },
  });
  h = await boot("HANDLER", { CRM_ROLLOUT: "all" });
  // Three clients made through round 1a's route with ELIGIBLE handlers; then two of those handlers stop qualifying.
  const mkc = async (name, handler) => { const r = await call("admin", "POST", CLIENTS, { companyId: 1, name, clientHandlerAccountId: handler, confirmNear: true }); return r.status === 201 ? r.json.client.id : null; };
  const cMoved = await mkc("Fixture Handler Moved", 6);
  const cCapless = await mkc("Fixture Handler Capless", 12);
  const cOk = await mkc("Fixture Handler Eligible", 3);
  const move = await call("admin", "PUT", "/integrations/odoo/accounts/6", { companyId: 2 });
  const caps = await call("admin", "PUT", "/integrations/odoo/accounts/12", { capabilityOverrides: { allow: [], deny: ["crmPipeline", "crmFull"] } });
  check("SETUP", "handler fixture: three clients saved with eligible handlers; then handler 6 is moved to company 2 and handler 12 loses both CRM capabilities",
    "3 clients move=200 caps=200", `${[cMoved, cCapless, cOk].filter(Boolean).length} clients move=${move.status} caps=${caps.status}`, "base-pass: round 1a's client route and the existing account route");
  const oppNotes = (target) => notifications().filter((n) => n?.type === "crm_opportunity" || String(n?.dedupeKey || "").startsWith("crm:batch:"))
    .filter((n) => Number(n?.targetAccountId) === target || String(n?.dedupeKey || "").endsWith(`:handler:${target}`));
  const lead = (clientId, tag) => create("se", { clientId: T(clientId, tag), source: "referral", services: [{ templateId: HT, type: "recurring", basis: "per_month", amount: 100 }] });
  for (const [clientId, tag, handler, reason, pre] of [
    [cMoved, "cMoved", 6, "moved to the other company after the client was saved", `move=${move.status}`],
    [1, "c1", 13, "an invited account: not active", ""],
    [cCapless, "cCapless", 12, "lost every CRM capability after the client was saved", `caps=${caps.status}`],
    [2, "c2", 16, "a client portal account", ""],
  ]) {
    const before = crmNotifs().length;
    const c = await lead(clientId, tag);
    await settle();
    check("NOTIFY", `route 5, the stored handler no longer qualifies (${reason}): the lead is created, nobody is notified`,
      `${pre ? `${pre.replace(/=\d+$/, "=200")} ` : ""}201 on-disk to-${handler}=0 +0 crm rows`,
      `${pre ? `${pre} ` : ""}${c.r.status} ${c.ids[0] && recById(c.ids[0]) ? "on-disk" : "not-on-disk"} to-${handler}=${oppNotes(handler).length} +${crmNotifs().length - before} crm rows`, why(c.r));
  }
  const ok = await lead(cOk, "cOk");
  const got = await eventually(() => oppNotes(3), (l) => l.length > 0);
  check("NOTIFY", "route 5 control: an eligible stored handler IS notified (so the rows above can see a notification)", `201 1 row key=crm:batch:${T(ok.ids[0], "batch")}:handler:3`,
    `${ok.r.status} ${got.length} row key=${got[0]?.dedupeKey}`, why(ok.r));
  await stop();
}
// ══ PHASES DUP2, DUP3 — duplicates together with the assignment line (CLARIFIED §1.2) ════════════════
PHASE = "DUP2";
{
  const X = `tpl_${"2b".repeat(16)}`;
  const crm = { family: "tax", suggestedType: "recurring" };
  DD = makeDataDir("dup2", { templates: [tplFixture("Harness Dup2 A", { id: X, crm }), tplFixture("Harness Dup2 B", { id: X, crm }), tplFixture("Harness Dup2 C", { crm: { family: "payroll", suggestedType: "recurring" } })] });
  h = await boot("DUP2");
  await waitLog(h, /\[crm\] service templates:/);
  check("TEMPLATE-ID", "A and B share an id AND C has none: exactly one line — the assignment line, 1 assigned now, the duplicated id named",
    `1 | ${TPL_LINE} <n> with ids, 1 assigned now; duplicate id(s) ${X} on 2 templates — those templates are not offered to the CRM`,
    `${logLines(h, TPL_LINE).length} | ${tplLineWord(logLine(h, TPL_LINE))}`, `raw: ${logLine(h, TPL_LINE)}`);
  const after = templatesOnDisk();
  const cId = after.find((t) => t?.name === "Harness Dup2 C")?.id;
  check("TEMPLATE-ID", "  ...on disk: C has a fresh well-formed id; A and B keep the shared id; a template-ids backup exists",
    `C=new-well-formed A=${X} B=${X} backups=1`,
    `C=${TEMPLATE_ID_RE.test(String(cId)) && cId !== X ? "new-well-formed" : J(cId ?? null)} A=${after.find((t) => t?.name === "Harness Dup2 A")?.id} B=${after.find((t) => t?.name === "Harness Dup2 B")?.id} backups=${backupsMatching(TPL_BACKUP_RE).length}`);
  const s = await call("admin", "GET", SERVICES);
  check("TEMPLATE-ID", "  ...route 2 offers only C: the duplicated pair is not offered", `200 offered=${T(cId && cId !== X ? cId : null, "C's new id")}(ready)`, offeredWord(s));
  await stop();
}
PHASE = "DUP3";
{
  const X = `tpl_${"3c".repeat(16)}`; const Y = `tpl_${"3d".repeat(16)}`;
  DD = makeDataDir("dup3", { templates: [tplFixture("Harness Dup3 A", { id: X }), tplFixture("Harness Dup3 B", { id: X }), tplFixture("Harness Dup3 C", { id: Y }), tplFixture("Harness Dup3 D", { id: Y })] });
  const bytes = readBytes(DD.TPL);
  h = await boot("DUP3");
  await waitLog(h, /\[crm\] service templates:/);
  check("TEMPLATE-ID", "two different ids duplicated, nothing missing: exactly one line, the first form naming BOTH duplicated ids",
    `1 | ${TPL_LINE} <n> with ids, 0 assigned now; duplicate id(s) ${[`${X} on 2 templates`, `${Y} on 2 templates`].sort().join(", ")} — those templates are not offered to the CRM`,
    `${logLines(h, TPL_LINE).length} | ${tplLineWord(logLine(h, TPL_LINE))}`, `raw: ${logLine(h, TPL_LINE)}`);
  const s = await call("admin", "GET", SERVICES);
  check("TEMPLATE-ID", "  ...nothing is written, and route 2 offers none of the four", "identical 200 offered=none",
    `${sha(readBytes(DD.TPL)) === sha(bytes) ? "identical" : "rewritten"} ${offeredWord(s)}`);
  await stop();
}
// ══ PHASES SEQ-* — which ledger entries count as evidence of records (CLARIFIED, round 1a's sequence rule) ══
// "only a `crm` entry that names a record id (facts.recordId) counts" as evidence that records existed.
PHASE = "SEQ-ledger";
{
  DD = makeDataDir("seq-ledger", {});
  const ledger = readJson(DD.AUDIT) || [];
  ledger.push({ id: 2, ts: ISO0, actor: BY.admin.name, actorAccountId: 1, category: "crm", message: "set the AED to EGP rate", facts: { rate: "13.45", asOf: "2026-09-01" } });
  fs.writeFileSync(DD.AUDIT, JSON.stringify(ledger, null, 1));
  h = await boot("SEQ-ledger", {}, { mayCrash: true });
  if (h?.crashed) check("SEQUENCE", "a crm entry without recordId: the server keeps running", "running", `exited ${h.exitCode}`);
  else {
    await waitLog(h, /\[crm\] store=/);
    check("SEQUENCE", "a crm ledger entry WITHOUT facts.recordId (a rate write) and no record, no sequence file: initialised to 0",
      "[crm] store=ready records=0 highWater=0 file=0", `${logLine(h, STORE_LINE)} file=${seqHigh()}`,
      "CLARIFIED: only a crm entry naming a record id counts; round 1a counted ANY crm entry, so this fails at base");
    await stop();
  }
}
PHASE = "SEQ-rate";
{
  DD = makeDataDir("seq-rate", {});
  h = await boot("SEQ-rate");
  const r = await call("admin", "PUT", RATE, { version: 0, rate: "13.45", asOf: TODAY });
  const crmE = auditEntries().filter((e) => e?.category === "crm");
  const pre = `rate=${r.status} crm-entries=${crmE.length} with-recordId=${crmE.filter((e) => e?.facts && typeof e.facts === "object" && "recordId" in e.facts).length} records=${records().length}`;
  await stop();
  try { fs.rmSync(DD.SEQ, { force: true }); } catch {}
  h = await boot("SEQ-rate reboot", {}, { mayCrash: true });
  if (h?.crashed) check("SEQUENCE", "after a rate write: the server keeps running", "running", `exited ${h.exitCode}`);
  else {
    await waitLog(h, /\[crm\] store=/);
    check("SEQUENCE", "the rate set (route 10) and no client or opportunity ever made; crm-sequence.json deleted; reboot: store=ready, initialised to 0",
      "rate=200 crm-entries=1 with-recordId=0 records=0 | [crm] store=ready records=0 highWater=0 file=0", `${pre} | ${logLine(h, STORE_LINE)} file=${seqHigh()}`);
    await stop();
  }
}
PHASE = "SEQ-client";
{
  DD = makeDataDir("seq-client", {});
  h = await boot("SEQ-client");
  const c = await call("admin", "POST", CLIENTS, { companyId: 1, name: "Fixture Sequence Client", clientHandlerAccountId: 3, confirmNear: true });
  const withId = auditEntries().filter((e) => e?.category === "crm" && Number.isSafeInteger(e?.facts?.recordId)).length;
  await stop();
  // The record removed by hand as well, so the ledger's recordId is the ONLY evidence left (the rule under test).
  fs.writeFileSync(DD.REC, "[]");
  try { fs.rmSync(DD.SEQ, { force: true }); } catch {}
  h = await boot("SEQ-client reboot", {}, { mayCrash: true });
  if (h?.crashed) check("SEQUENCE", "control: the server keeps running", "running", `exited ${h.exitCode}`);
  else {
    await waitLog(h, /\[crm\] store=/);
    const code = (() => { const m = logLine(h, STORE_LINE).match(/^\[crm\] store=unavailable \(([A-Z_]+):/); return m ? `unavailable ${m[1]}` : logLine(h, STORE_LINE); })();
    check("SEQUENCE", "control: a real client's crm entry (facts.recordId) IS evidence — records emptied, sequence deleted: CRM_SEQUENCE_UNAVAILABLE",
      "201 with-recordId=1 | unavailable CRM_SEQUENCE_UNAVAILABLE", `${c.status} with-recordId=${withId} | ${code}`,
      "base-pass: round 1a's rule for an entry WITH a recordId; it shows the two rows above do not pass by switching the check off");
    await stop();
  }
}
// ══ PHASE ROTPL — a Settings save onto a read-only service-templates.json (CLARIFIED §1.2) ═════════════
// "every write of service-templates.json is atomic, and saveServiceTemplates returns the real outcome. That includes the
// existing Settings saves." The SUCCESS path is graded in T1 (a new file id after every write). This is the failure path.
PHASE = "ROTPL";
{
  DD = makeDataDir("rotpl", { templates: [tplFixture("Harness Readonly One", { id: `tpl_${"7c".repeat(16)}` })] });
  h = await boot("ROTPL");
  const bytes = readBytes(DD.TPL);
  let ro = false;
  try { fs.chmodSync(DD.TPL, 0o444); readOnlyMade.add(DD.TPL); ro = true; } catch {}
  const stages2 = { ...stagesFor(), Filing: [eT("File the return"), mT("Tell the client it is filed")] };
  const p = await call("admin", "PUT", `${SETTINGS_SERVICES}/${enc("Harness Readonly One")}`, { name: "Harness Readonly One", stages: stages2, stagePhases: phasesFor() });
  const now = readBytes(DD.TPL);
  const parses = (() => { try { JSON.parse(String(now)); return true; } catch { return false; } })();
  const word = !now ? "file gone" : !parses ? "PARTIAL (unparseable)" : Buffer.compare(now, bytes) === 0 ? "byte-identical" : "rewritten whole";
  const nonSuccess = p.status < 200 || p.status >= 300;
  check("TEMPLATE-ID", "a Settings PUT onto a read-only service-templates.json: a non-2xx answer or the file byte-identical, and never a partial file",
    "no partial write", (nonSuccess || word === "byte-identical") && parses && now ? "no partial write" : `${p.status} ${word}`,
    `${ro ? "" : "setup: the file could not be made read-only; "}answered ${p.status}; the file is ${word}. base-pass: NOT DISCRIMINATING on this host — Windows refuses to open a read-only file for writing, so even a direct, non-atomic write cannot truncate it; the T1 file-id rows are the observable test of atomicity`);
  try { fs.chmodSync(DD.TPL, 0o644); readOnlyMade.delete(DD.TPL); } catch {}
  await stop();
}

// ══ run-wide rows ════════════════════════════════════════════════════════════════════════════════
PHASE = "RUN";
{ // LABELS: every coded answer on a NEW route has error === CRM_ERRORS[code]; and no new-route error lacks a code
  // except the two code-less refusals the contract names (the shared wrapper, the Settings rule).
  const onNew = crmCalls.filter((c) => NEW_ROUTE_RE.test(c.url) && Number(c.status) >= 400);
  const exempt = (c) => c.status === 401 || c.json?.code === "CLIENT_FORBIDDEN"
    || (c.status === 403 && c.json && typeof c.json === "object" && !("code" in c.json) && (c.json.error === SETTINGS_REFUSAL || (CRM_ERRORS && c.json.error === CRM_ERRORS.CAPABILITY_DISABLED)));
  const graded = onNew.filter((c) => !exempt(c));
  const uncoded = graded.filter((c) => typeof c.json?.code !== "string" || typeof c.json?.error !== "string");
  const coded = graded.filter((c) => typeof c.json?.code === "string" && c.json.code !== "CRM_STORE_UNAVAILABLE");
  const bad = CRM_ERRORS ? coded.filter((c) => c.json.error !== CRM_ERRORS[c.json.code]) : coded;
  const MIN = 150;
  check("LABELS", "every error answer on a new route carries { code, error } (bar the two code-less refusals the contract names)", `missing=0 of>=${MIN}`,
    `missing=${uncoded.length} of${graded.length >= MIN ? `>=${MIN}` : `=${graded.length}`}`, uncoded.slice(0, 3).map((c) => `${c.phase} ${c.method} ${c.url} ${c.status}`).join("; "));
  check("LABELS", "every coded answer on a new route has error === CRM_ERRORS[code]", `mismatches=0 graded>=${MIN}`,
    `mismatches=${bad.length} graded${coded.length >= MIN ? `>=${MIN}` : `=${coded.length}`}${CRM_ERRORS ? "" : " (CRM_ERRORS absent)"}`, bad.slice(0, 3).map((c) => `${c.json.code}: ${cap(c.json.error, 50)}`).join("; "));
  const limited = crmCalls.filter((c) => c.status === 429);
  check("LABELS", "no request in the run was rate-limited (429)", "0", String(limited.length), limited.length ? limited.slice(0, 3).map((c) => `${c.phase} ${c.method} ${c.url}`).join("; ") : "base-pass: control");
}
{ // ODOO: the new CRM writes nothing to Odoo (step 3 is read-only). Round 7 removed the Settings routes' crm.tag
  // write (ensureCrmTag, Q6), so the run makes no Odoo write at all. The saves that used to reach it are counted
  // in the same row, and the control below shows the mock does record a write.
  const byModel = {}; for (const w of mock.writes) byModel[w.model] = (byModel[w.model] || 0) + 1;
  const saves = crmCalls.filter((c) => (c.method === "POST" || c.method === "PUT") && c.url.split("?")[0].startsWith(SETTINGS_SERVICES) && c.status >= 200 && c.status < 300).length;
  check("ODOO", "no Odoo write at all, after the Settings template saves that used to write crm.tag (the CRM's step 3 is read-only)", "no writes at all; settings saves>=2",
    `${Object.keys(byModel).length === 0 ? "no writes at all" : J(byModel)}; settings saves${saves >= 2 ? ">=2" : `=${saves}`}`,
    "round 7: an absence row, so it is paired with the write control below");
  { // Control: one create posted straight to the mock (no server involved) must be recorded as a write.
    const before = mock.writes.length;
    const body = JSON.stringify({ jsonrpc: "2.0", method: "call", id: 1, params: { service: "object", method: "execute_kw",
      args: ["kozmandb", 2, "harness", "res.partner", "create", [{ name: "Harness Write Control" }], {}] } });
    const status = await new Promise((resolve) => {
      const r = http.request({ host: "127.0.0.1", port: MOCK_PORT, method: "POST", path: "/crm-r1b/jsonrpc", agent: false,
        headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) } }, (res) => { res.resume(); res.on("end", () => resolve(res.statusCode)); });
      r.on("error", (e) => resolve(`error ${e.code || e.message}`)); r.end(body);
    });
    const added = mock.writes.slice(before).map((w) => `${w.model}.${w.method}`);
    check("ODOO", "control: one create posted straight to the mock is recorded as a write", "200 +1 res.partner.create",
      `${status} +${added.length} ${added.join(",") || "none"}`, "round 7: shows the absence row above can fail");
  }
  { // CLARIFIED 22 Sep: the create reads Odoo only through search_read/read. Windows can overlap (the race rows run
    // two creates at once); nothing else calls Odoo inside them (the automatic jobs are off).
    const inCreate = mock.calls.filter((x) => createWindows.some((w) => x.seq > w.from && x.seq <= w.to));
    const methods = [...new Set(inCreate.map((x) => `${x.model}.${x.method}`))].sort();
    const others = methods.filter((m) => !/\.(search_read|read)$/.test(m));
    check("ODOO", "route 5 never sends any Odoo method but search_read or read (every call inside every create, from the mock's log)", "only search_read/read, >=5 calls",
      `${others.length ? `also ${others.join(",")}` : "only search_read/read"}, ${inCreate.length >= 5 ? ">=5" : `${inCreate.length}`} calls`, methods.join(" ") || "no call inside any create");
  }
  check("ODOO", "the mock met no domain it could not evaluate", "none", mock.unknown.length ? cap([...new Set(mock.unknown)].join("; "), 160) : "none", "base-pass: control; an unknown operator matches nothing");
  const leaks = trapped.filter((x) => !x.includes(TRAP_PROBE_HOST));
  check("ODOO", "no server request left loopback through the proxy trap (§1.5: a live rate is never fetched; fetch and axios both routed)", "none",
    leaks.length ? cap(leaks.join("; "), 200) : "none",
    "base-pass: an absence row; the T1 positive control shows the trap DOES receive fetch and axios requests from this environment");
}
{
  check("BOOT", "every fixture sign-in succeeded", "none failed", signinFailures.length ? signinFailures.join(" ") : "none failed", "base-pass: control");
  check("BOOT", "no server process exited on its own during a phase", "none", serverDeaths.length ? cap(serverDeaths.join("; "), 200) : "none", "base-pass: control");
  check("BOOT", `no request went unanswered for ${REQUEST_TIMEOUT_MS / 1000}s`, "none", hangs.length ? cap(hangs.join("; "), 200) : "none", "base-pass: control");
}

// ── report ───────────────────────────────────────────────────────────────────────────────────────
let pass = 0;
for (const r of rows) {
  if (r.ok) pass++;
  console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${r.cls}  ${cap(r.name, 150)}  want=${cap(r.want)} got=${cap(r.got)}${r.note ? `  # ${cap(r.note, 200)}` : ""}`);
}
const byClass = {};
for (const r of rows) { byClass[r.cls] = byClass[r.cls] || [0, 0]; byClass[r.cls][1]++; if (r.ok) byClass[r.cls][0]++; }
console.log(`\nROWS ${rows.length} PASS ${pass} FAIL ${rows.length - pass}`);
console.log(`CLASSES ${Object.entries(byClass).map(([k, [a, b]]) => `${k} ${a}/${b}`).join("  ")}`);
console.log(`AMBIGUITY-TOLERANT ROWS (more than one reading accepted): ${rows.filter((r) => r.anyOf).length}`);
console.log(`APP=${APP}  node ${process.version}  mock=:${MOCK_PORT}`);
if (process.env.CRM_OUT) fs.writeFileSync(process.env.CRM_OUT, JSON.stringify(rows, null, 1));
await stop();
finish(pass === rows.length ? 0 : 1);
} catch (e) { couldNotLook(String(e?.stack || e)); }
