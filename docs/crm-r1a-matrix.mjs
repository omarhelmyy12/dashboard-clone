// NEW CRM, ROUND 1a — the test matrix, written against the CONTRACT (docs/branches/t1-new-crm-r1a.md §1,
// 1.1-1.9) before the implementation exists, and run on the base (88ae936, no CRM code) first.
//
// ISOLATED HARNESS. A loopback Odoo mock plus the real server/index.js of the tree under test, booted
// several times against one scratch DATA_DIR. The Odoo URL's hostname is asserted to be 127.0.0.1 before
// any server starts; no other host is ever contacted. Every person and client name is synthetic.
//
// EVERY `want` IS WRITTEN DOWN HERE, from the contract. None is read off the response it grades: a row
// whose want and got come from the same source cannot fail. Where a want names an id, the id comes from an
// EARLIER, different response (the create that made the record), never from the one being graded.
//
// EVERY REFUSAL ROW ALSO GRADES ITS EFFECT. `store=same` means crm-records.json and crm-sequence.json are
// byte-identical and the ledger holds the same number of `crm` entries after the request as before it.
// The status and the effect are one row, so a refusal that wrote something fails, and so does a write
// that answered with the refusal's code.
//
// THREE-VALUED. Rows compare the exact "<status> <code>" pair; a 5xx never equals a 4xx want and a 4xx
// never equals a 2xx want, so a server error cannot read as an answer in either direction.
//
// PHASES (each a separate boot; the server is stopped before the next starts):
//   A0 a MALFORMED crm-sequence.json, no records, no `crm` ledger entry: initialised to highWater 0.
//   A  CRM_ROLLOUT unset (admin-only), company pair configured, empty CRM store, no sequence file.
//   B  CRM_ROLLOUT=all, same DATA_DIR.
//   C  restart after the highest record was removed by hand from crm-records.json.
//   D  malformed crm-records.json: unparseable / not an array / duplicate id / a record failing the shape.
//   E  the sequence file: absent, then malformed, while records exist; absent with the records file
//      REPLACED by [] (the ledger still names ids); repaired with CRM_SEQUENCE_INIT=1; then behind the
//      records (without, then with CRM_SEQUENCE_INIT=1).
//   F  boot without the company pair, CRM_ROLLOUT=everyone ("anything else means admin"); then (round 7) a boot
//      with the pair and CRM_ROLLOUT=all: every CRM position's CRM app opens exactly the new CRM (the switch).
//   G  a pair that is not {1,2} (1 and 3): company ids are read from the pair, not hard-coded.
//   A boot that exits on a deliberately altered store (A0/C/D/E/F) is recorded as FAILED rows, not as
//   could-not-look: the contract says the rest of the dashboard keeps running, so a crash is a verdict.
//   Likewise a server that DIES on a request (its process exits) or never answers one is a verdict: the
//   rows it touched fail with status 0 / "timeout" and the run-wide BOOT rows name it. Only a connection
//   failure to a server that is still alive is could-not-look.
//
// ROW CLASSES: BOOT ROLLOUT PAGE CAPS COMPANY DUP NEAR ODOO HANDLER SWITCH VERSION VALID ORDER AUDIT
//   NOTIFY ARCHIVE SHAPE RACE SEQUENCE MALFORMED NAMEKEY POSITION CENSUS LABELS.
//   ORDER grades the contract's check ORDER (§1.5 create and PATCH tables): each row trips two checks at
//   once and wants the earlier one's answer.
//
// REVIEW (second pass, against the contract as clarified before code): notification dedupeKey carries
// `:v<version>`; the ROUTE_AUTHORITY wrapper's refusal is 403 {error} with NO code and error ===
// CRM_ERRORS.CAPABILITY_DISABLED; PATCH checks run in the stated order; "an id above highWater" is the
// BEHIND row, not a backup.
//
// BASE-FIRST. On the base every CRM route is absent (404, or 403 SCOPE_FORBIDDEN for a scoped GET), so the
// rows fail and setup still succeeds: exit 1, never 2. A row that depends on a record a CRM route should
// have created fails with "setup: no client created" instead of aborting the run.
//
// Run:   node docs/crm-r1a-matrix.mjs
//        CRM_APP=<a checkout of the base commit> node docs/crm-r1a-matrix.mjs     (base-first)
// Env:   CRM_APP (default: the repo root holding this file), CRM_API_PORT (5271), CRM_MOCK_PORT (5272),
//        CRM_TMP (scratch parent, default os.tmpdir()), CRM_OUT (write the rows as JSON), CRM_KEEP=1 (keep
//        the scratch directory and print its path).
// Exit:  0 every row passes · 1 some row fails · 2 could not look (setup, boot or identity failure).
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
const API_PORT = Number(process.env.CRM_API_PORT || 5271);
const MOCK_PORT = Number(process.env.CRM_MOCK_PORT || 5272);
const BASE_URL = `http://127.0.0.1:${API_PORT}`;
const ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/crm-r1a`);
const KEEP = process.env.CRM_KEEP === "1";

// ── could-not-look plumbing ──────────────────────────────────────────────────────────────────────
let SCRATCH = null;
let server = null;     // { proc, logs, label, exited, exitCode }
let mockServer = null;
let exiting = false;
function finish(code) {
  if (exiting) return; exiting = true;
  try { if (server && !server.exited) server.proc.kill(); } catch {}
  try { mockServer?.close(); } catch {}
  if (SCRATCH) {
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

for (const [label, port] of [["CRM_API_PORT", API_PORT], ["CRM_MOCK_PORT", MOCK_PORT]]) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) couldNotLook(`${label} is not a port: ${port}`);
}
if (API_PORT === MOCK_PORT) couldNotLook("CRM_API_PORT and CRM_MOCK_PORT must differ");
if (new URL(ODOO_URL).hostname !== "127.0.0.1") couldNotLook("the Odoo target is not loopback");
if (!fs.existsSync(path.join(APP, "server", "index.js"))) couldNotLook(`no server/index.js under CRM_APP=${APP}`);

// ── the loopback Odoo mock ───────────────────────────────────────────────────────────────────────
// res.partner and res.company answer from a synthetic fixture and HONOUR the domain (Polish notation,
// implicit AND, the operators below). An operator or dotted field it does not know matches NOTHING and is
// logged: a mock whose unknown branch returns true would pass every filter it was never taught.
const COMPANY_NAME = { 1: "Harness Kozman Firm", 2: "Harness Benchmark Firm", 3: "Harness Third Firm" };
const m2o = (id) => [id, COMPANY_NAME[id]];
// 55 company-1 partners that share one token, so the search's 50-row cap is observable. No other name in
// this file contains "bulkline", so no other search or create check can reach them.
const BULK = Array.from({ length: 55 }, (_, i) => ({ id: 7101 + i, name: `Bulkline Trading ${String(i + 1).padStart(2, "0")}`,
  is_company: true, active: true, company_id: m2o(1) }));
const PARTNERS = [
  { id: 7001, name: "Harness Delta Mills L.L.C.", is_company: true, active: true, company_id: m2o(1) },   // company-1 client, exact key of "Harness Delta Mills"
  { id: 7002, name: "Harness Orion Traders LLC", is_company: true, active: true, company_id: m2o(2) },    // company-2 client
  { id: 7003, name: "Harness Person Contact", is_company: false, active: true, company_id: m2o(1), parent_id: [7005, "Harness Linkable Partners"] }, // a person
  { id: 7004, name: "Harness Archived Holdings", is_company: true, active: false, company_id: m2o(1) },  // archived company
  { id: 7005, name: "Harness Linkable Partners", is_company: true, active: true, company_id: m2o(1) },
  { id: 7006, name: "Harness Nearby Logistics", is_company: true, active: true, company_id: m2o(1) },    // near "Harness Nearby Logistic"
  { id: 9001, name: COMPANY_NAME[1], is_company: true, active: true, company_id: m2o(1) },               // the firm's own res.company partner, company 1
  { id: 9002, name: COMPANY_NAME[2], is_company: true, active: true, company_id: m2o(2) },               // the firm's own res.company partner, company 2
  { id: 9003, name: COMPANY_NAME[3], is_company: true, active: true, company_id: m2o(3) },               // company 3 exists only for phase G
  ...BULK,
].map((p) => ({ display_name: p.name, type: "contact", parent_id: false, email: false, phone: false, customer_rank: 1,
  supplier_rank: 0, company_type: p.is_company ? "company" : "person", ...p }));
const COMPANIES = [
  { id: 1, name: COMPANY_NAME[1], partner_id: [9001, COMPANY_NAME[1]], parent_id: false, sequence: 1, active: true },
  { id: 2, name: COMPANY_NAME[2], partner_id: [9002, COMPANY_NAME[2]], parent_id: false, sequence: 2, active: true },
  { id: 3, name: COMPANY_NAME[3], partner_id: [9003, COMPANY_NAME[3]], parent_id: false, sequence: 3, active: true },
];
const MOCK_FIELDS = {
  "res.partner": { id: "integer", name: "char", display_name: "char", is_company: "boolean", active: "boolean",
    company_id: "many2one", parent_id: "many2one", type: "selection", email: "char", phone: "char",
    customer_rank: "integer", supplier_rank: "integer", company_type: "selection" },
  "res.company": { id: "integer", name: "char", partner_id: "many2one", parent_id: "many2one", sequence: "integer", active: "boolean" },
};
// `seq` numbers every res.partner/res.company call. Rows mark it before a request and read the calls after
// the mark: an array index would move when the log is trimmed, and "the last call" can be a background job.
const mock = { partnerDown: false, calls: [], seq: 0, unknown: [], partnerWrites: [] };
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
function evalLeaf(rec, leaf) {
  if (!Array.isArray(leaf) || leaf.length !== 3) { mock.unknown.push(`leaf ${JSON.stringify(leaf)}`); return false; }
  const [field, op, value] = leaf;
  if ((field === 1 || field === 0) && op === "=") return field === value;   // TRUE_LEAF / FALSE_LEAF
  const v = leafValue(rec, field);
  if (v === UNKNOWN) { mock.unknown.push(`field ${field}`); return false; }
  switch (op) {
    case "=": return eq(v, value);
    case "!=": return !eq(v, value);
    case "in": return Array.isArray(value) && value.some((x) => eq(v, x));
    case "not in": return Array.isArray(value) && !value.some((x) => eq(v, x));
    case "child_of": case "parent_of": return (Array.isArray(value) ? value : [value]).some((x) => eq(v, x));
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
  const rows = model === "res.partner" ? PARTNERS : model === "res.company" ? COMPANIES : null;
  if (method === "fields_get") {
    const f = MOCK_FIELDS[model];
    return f ? Object.fromEntries(Object.entries(f).map(([k, type]) => [k, { string: k, type }])) : {};
  }
  if (!rows) {
    if (method === "search_count") return 0;
    if (method === "create") return 7;
    if (["write", "unlink", "message_post"].includes(method)) return true;
    return [];
  }
  if (["create", "write", "unlink"].includes(method)) {
    if (model === "res.partner") mock.partnerWrites.push({ method, args });
    return method === "create" ? 8801 : true;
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
  if (method === "name_search") {
    const q = String(args?.[0] ?? kwargs?.name ?? "").toLowerCase();
    return rows.filter((r) => r.active !== false && r.name.toLowerCase().includes(q)).map((r) => [r.id, r.name]);
  }
  return [];
}
mockServer = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => (raw += d));
  req.on("end", () => {
    if (req.url.startsWith("/__mock/partner-down")) {
      mock.partnerDown = /true/.test(raw);
      res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify({ partnerDown: mock.partnerDown })); return;
    }
    let payload = null; let id = 1;
    try {
      const { params, id: rid } = JSON.parse(raw || "{}"); id = rid ?? 1;
      if (params?.service === "common") payload = { result: params.method === "version" ? { server_version: "17.0" } : 2 };
      else if (params?.service === "object" && params.method === "execute_kw") {
        const [, , , model, method, args = [], kwargs = {}] = params.args || [];
        if (model === "res.partner" && mock.partnerDown) {
          mock.calls.push({ seq: ++mock.seq, model, method, down: true });
          payload = { error: { code: 200, message: "Odoo Server Error", data: { name: "harness.mock", message: "Harness mock: res.partner is unreachable." } } };
        } else {
          const result = mockExecute(model, method, args, kwargs);
          if (model === "res.partner" || model === "res.company") {
            const domain = method === "search_read" || method === "search" || method === "search_count" ? (Array.isArray(args[0]) ? args[0] : kwargs.domain) : undefined;
            mock.calls.push({ seq: ++mock.seq, model, method, domain, ids: method === "read" ? args[0] : undefined,
              returned: Array.isArray(result) ? result.map((r) => (typeof r === "object" && r ? r.id : r)) : result });
            if (mock.calls.length > 2000) mock.calls.splice(0, 1000);
          }
          payload = { result };
        }
      } else payload = { result: true };
    } catch { payload = { result: true }; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id, ...payload }));
  });
});
await new Promise((resolve) => { mockServer.once("error", (e) => couldNotLook(`mock listen on :${MOCK_PORT} failed (${e.code || e.message})`)); mockServer.listen(MOCK_PORT, "127.0.0.1", resolve); });
async function setPartnerDown(v) {
  await new Promise((resolve, reject) => {
    const r = http.request({ host: "127.0.0.1", port: MOCK_PORT, method: "POST", path: "/__mock/partner-down", agent: false }, (res) => { res.resume(); res.on("end", resolve); });
    r.on("error", reject); r.end(v ? "true" : "false");
  });
}

// ── fixtures ─────────────────────────────────────────────────────────────────────────────────────
SCRATCH = fs.mkdtempSync(path.join(process.env.CRM_TMP || os.tmpdir(), "kozman-crm-r1a-"));
const DATA_DIR = path.join(SCRATCH, "data");
const SESSION_DIR = path.join(SCRATCH, "sessions");
fs.mkdirSync(DATA_DIR, { recursive: true }); fs.mkdirSync(SESSION_DIR, { recursive: true });
const REC = path.join(DATA_DIR, "crm-records.json");
const SEQ = path.join(DATA_DIR, "crm-sequence.json");
const AUDIT = path.join(DATA_DIR, "audit-log.json");
const NOTIFS = path.join(DATA_DIR, "notifications.json");
const BACKUPS = path.join(DATA_DIR, "backups");
const ROLES_FIXTURE = [path.join(HERE, "fixtures", "settings-admin-only-live-roles-2026-09-19.json"),
  path.join(APP, "docs", "fixtures", "settings-admin-only-live-roles-2026-09-19.json")].find((p) => fs.existsSync(p));
if (!ROLES_FIXTURE) couldNotLook("the live roles fixture (settings-admin-only-live-roles-2026-09-19.json) is missing");

// A per-run password: a foreign server — including another run of this same file — holds no account with
// it, so the identity sign-in below can only succeed against the server this run spawned.
const PW = `CrmR1a-${crypto.randomBytes(9).toString("hex")}!`;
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
  // No display name: the create must refuse SESSION_ACTOR_REQUIRED rather than take the actor from the body.
  { key: "nameless", id: 15, name: "", roleKey: "operations", roleTemplateKey: "crm_executive", companyId: 2, position: "Sr. Executive - Strategic Partnerships & Executive Office" },
  { key: "client", id: 16, name: "Harness Client Portal", roleKey: "client", roleTemplateKey: "client", companyId: 1, clientId: 7005, position: "Client" },
];
const BY = Object.fromEntries(PEOPLE.map((p) => [p.key, p]));
const email = (p) => `${p.key}@crm-r1a.example.test`;
const created0 = new Date().toISOString();
const accounts = PEOPLE.map((p) => ({
  id: p.id, name: p.name, email: email(p), role: p.position, position: p.position, roleKey: p.roleKey,
  ...(p.roleTemplateKey ? { roleTemplateKey: p.roleTemplateKey } : {}),
  ...(p.companyId ? { companyId: p.companyId } : {}),
  allowedPages: null, clientId: p.clientId ?? null, capabilities: [],
  capabilityOverrides: { allow: [], deny: p.deny ? [...p.deny] : [] },
  status: p.status || "active", passwordHash: hash(PW), createdAt: created0, invitedBy: "crm-r1a harness",
}));
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify(accounts, null, 1));
fs.copyFileSync(ROLES_FIXTURE, path.join(DATA_DIR, "roles.json"));
const ROLES_FIXTURE_ROWS = JSON.parse(fs.readFileSync(ROLES_FIXTURE, "utf8"));
fs.writeFileSync(path.join(DATA_DIR, "account-sequence.json"), JSON.stringify({ highWater: Math.max(...accounts.map((a) => a.id)) }, null, 1));
// A NON-crm ledger entry carrying facts.recordId 500: CRM_SEQUENCE_INIT reads `crm` entries only, so the
// repaired highWater must never be 500. (It also keeps the first boot's "no crm audit entry" true.)
fs.writeFileSync(AUDIT, JSON.stringify([{ id: 1, ts: created0, actor: "Seeded Actor", actorAccountId: null,
  category: "system", message: "seeded decoy entry", facts: { recordId: 500 } }], null, 1));

// ── the contract, written down ───────────────────────────────────────────────────────────────────
const ROLLOUT_ADMIN_LINE = "[crm] rollout=admin — the CRM is visible to the Administrator only.";
const ROLLOUT_ALL_LINE = "[crm] rollout=all — the CRM is visible to every account holding a CRM capability.";
const MALFORMED_MESSAGE = (file) => `The CRM is switched off: its data file could not be read. A copy was kept in backups/${file}. The rest of the dashboard is not affected.`;
// 73 in round 1a (71 + POST and PATCH /integrations/crm/clients). 80 since round 1b, which declares seven
// more: the five opportunity writes, PUT exchange-rate and PATCH services/:templateId. 85 since rounds 2-3 (start-work, sign, three engagement writes).
// 86 since round 4b (POST /integrations/crm/handovers/:id). 91 since rounds 5-6 (the four renewal writes and
// PUT /integrations/crm/renewal-settings). 92 since the role split, rebased onto 330b850
// (POST /integrations/odoo/accounts/:id/status).
// 84 with round 7 rebased onto the split, which retires the old CRM screen's eight writes. 85 since round 8
// (POST /integrations/crm/delivery-rows/:id/retire).
const DECLARED_ROUTES = 85;
// Round 7: the seven capabilities retired with the old CRM screen, written down (not read from the model).
// The boot's UID 1528 repair drops them from every stored role row.
const RETIRED_CAPABILITIES = ["viewCrm", "viewActivity", "viewLostClients", "addLead", "assignProjectManager", "assignClientHandler", "startAssignedProject"];
// What the UID 1537 repair adds to the stored admin and ceo rows: the four CRM keys in ALL_ACTIONS.
const FULL_ACCESS_CRM_GAIN = ["crmFull", "crmPipeline", "crmSign", "crmStartWork"];
const PAIR = { UID1723_KOZMAN_COMPANY_ID: "1", UID1723_BENCHMARK_COMPANY_ID: "2" };
// Rounds 2-3 add engagementSummary (running services, their count and the recurring value). Round 8 adds
// excludeFromFigures (always a boolean; false for a client stored without it).
const CLIENT_KEYS = ["id", "companyId", "name", "dubai", "clientHandlerAccountId", "clientHandlerName", "odooPartnerId",
  "archived", "excludeFromFigures", "status", "statusLabel", "engagementSummary", "version", "createdAt", "updatedAt"].sort().join(",");
const RECORD_KEYS = ["kind", "id", "companyId", "name", "nameKey", "dubai", "clientHandlerAccountId", "odooPartnerId",
  "archived", "version", "createdAt", "createdByAccountId", "updatedAt", "updatedByAccountId"].sort().join(",");
// Every code the contract names for a CRM answer, except the malformed-store one (its message names a file).
const CONTRACT_CODES = ["CRM_NOT_RELEASED", "CAPABILITY_DISABLED", "NO_COMPANY", "COMPANY_MISMATCH", "COMPANY_REQUIRED",
  "COMPANY_UNKNOWN", "COMPANY_PAIR_UNCONFIGURED", "NOT_FOUND", "QUERY_INVALID", "NAME_INVALID", "FIELD_INVALID",
  "HANDLER_INVALID", "DUPLICATE_CLIENT", "PARTNER_INVALID", "PARTNER_ALREADY_LINKED", "ODOO_CLIENT_EXISTS", "NEAR_MATCH",
  "ODOO_UNAVAILABLE", "SESSION_ACTOR_REQUIRED", "VERSION_REQUIRED", "VERSION_CONFLICT", "NO_CHANGES", "FIELD_NOT_EDITABLE",
  "CRM_SEQUENCE_UNAVAILABLE", "CRM_SEQUENCE_BEHIND"];
// §1.6 + decision 9, per account, in phase B (rollout all). [crmPipeline, crmFull].
//   administrator / company_ceo: every key by construction. crm_executive, partnerships_operations,
//   brand_partnerships, business_operations: both. operations_manager, staff_oversight, staff_basic: neither.
//   The legacy hr_head resolves partnerships_operations (LEGACY_ROLE_TEMPLATE), so it holds both — and is
//   refused NO_COMPANY by the routes. The two overrides remove exactly the key they deny.
const CAPS_B = {
  admin: [true, true], ceo: [true, true], coo: [true, true], se: [true, true], bpe2: [true, true], boe1: [true, true],
  om: [false, false], tm: [false, false], ta: [false, false], hrh: [true, true], pipe: [true, false], full: [false, true],
  invited: [true, true], boe2: [true, true], nameless: [true, true], client: [false, false],
};
const capsWord = ([p, f]) => (p && f ? "crmPipeline+crmFull" : p ? "crmPipeline" : f ? "crmFull" : "none");
// PAGE_CAPABILITY.crm2 = "crmPipeline": the page follows the pipeline key, so the full-only override has no page.
const PAGE_B = Object.fromEntries(Object.entries(CAPS_B).map(([k, [p]]) => [k, k === "client" ? false : p]));
// GET client-handlers for company 1: active company-1 accounts holding crmPipeline or crmFull, resolved
// WITHOUT the rollout switch, sorted by name. Not: admin and hr_head (no company), om/tm/ta (no CRM key),
// invited (not active), client (no CRM key). The pipeline-only account IS eligible (Q10).
const HANDLERS_C1 = [6, 12, 3, 2, 11, 4];      // Business Ops One, Full Only, Head of Partnerships, Managing Partner, Pipeline Only, Senior Executive
const HANDLERS_C2 = [15, 5, 14];               // "" (nameless), Brand Executive, Business Ops Two
const handlerList = (ids) => ids.map((id) => `${id}:${PEOPLE.find((p) => p.id === id).name}`).join(" | ");

// §1.7 — normalizeClientName: fixed inputs and the key the seven steps produce.
const NAME_KEYS = [
  ["Nile Trading Co.", "nile trading"],
  ["nile  trading, LLC", "nile trading"],
  ["Harness Delta Mills L.L.C.", "harness delta mills"],
  ["Smith & Sons", "smith and sons"],
  ["O’Brien Holdings", "obrien holdings"],
  ["Harness Gulf FZ LLC", "harness gulf"],                  // the pair `fz llc`, not `llc` then a stranded `fz`
  ["ACME Co Company", "acme"],                              // dropped repeatedly
  ["Harness Omega Inc. Ltd", "harness omega"],
  ["Ltd.", "ltd"],                                          // step 7: nothing remains, so the step-5 key
  ["  Harness   Beta  ", "harness beta"],
  ["Ｈａｒｎｅｓｓ Ａｌｐｈａ", "harness alpha"],   // fullwidth → NFKC
  ["Harness-Kappa/Works", "harness kappa works"],
  ["Harness 2024 Co", "harness 2024"],
  ["النيل للتجارة", "النيل للتجاره"], // Arabic letters are letters; BUILDER EDIT, second fix round (§12.1.2): teh marbuta now folds to heh
  // Step 3's other two characters, and every step-6 suffix not reached above.
  ["Harness D'Arcy`s Works", "harness darcys works"],
  ["Harness Nile SAE", "harness nile"],
  ["Harness Tech FZCO", "harness tech"],
  ["Harness Media FZE", "harness media"],
  ["Harness Soft FZLLC", "harness soft"],
  ["Harness Gulf FZ-LLC", "harness gulf"],                  // step 4 turns the hyphen into a space, then the pair
  ["Harness Gulf FZ", "harness gulf fz"],                   // `fz` alone is not a suffix
  ["Harness Energy PLC", "harness energy"],
  ["Harness Bank JSC", "harness bank"],
  ["Harness Law LLP", "harness law"],
  ["Harness Trade Limited", "harness trade"],
  ["Harness Motors Corp.", "harness motors"],
  ["Harness Group Corporation", "harness group"],
  ["Harness Holdings, Inc.", "harness holdings"],
  ["Harness Co Works", "harness co works"],                 // a suffix token that is not trailing stays
  ["Co Ltd", "co ltd"],                                     // step 7 after two drops
];
// §1.7 — classifyClientMatch(normalizeClientName(a), normalizeClientName(b)).
const AR_NILE = "النيل للتجارة";
const AR_DELTA = "الدلتا للصناعة";
const MATCHES = [
  ["Nile Trading Co.", "nile  trading, LLC", "exact"],
  ["Harness Delta Mills L.L.C.", "Harness Delta Mills", "exact"],
  ["Smith & Sons", "Smith and Sons", "exact"],
  ["Harness Gulf FZ LLC", "Harness Gulf", "exact"],
  ["Nile Trading", "NileTrading", "near"],                        // equal once spaces are removed
  ["Nile Trading", "Nile Tradng", "near"],                        // distance 1, longer key 12
  ["Kilo Mart", "Kilo Mary", "near"],                             // distance 1, short key
  ["Harness Kilo", "Harness Kixx", null],                         // distance 2 at 12 characters: not near
  ["Harness Kilos", "Harness Kilxx", "near"],                     // distance 2 at 13 characters: near
  ["Harness Consolidated", "Harness Consolidatde", "near"],       // distance 2, long key
  ["Harness Consolidated", "Harness Consoldtd", null],            // distance 3
  ["Kilo Mart", "Kilo Marxx", null],                              // distance 2, short key
  ["Alpha Beta Gamma", "Alpha Beta", "near"],                     // 2-token subset
  ["Alpha", "Alpha Beta", null],                                  // a 1-token subset is not enough
  ["Alpha", "Beta", null],
  [AR_NILE, "Al Nil Lil Tijara", null],                           // Arabic vs its Latin transliteration
  [AR_NILE, AR_DELTA, null],                                      // two different Arabic names
  // The script rule's only reach on single-script keys: without it these are distance 1 at length 1, which
  // the edit-distance rule calls near. The transliteration pair above cannot fail under any of the rules.
  ["ن", "n", null],
  // ADDED IN THE FIX ROUND (audit F2; operator, 22 Sep: "treat any two names in different scripts, digits
  // included, as not similar"). Builder-written rows. The first guard fired only for pure Arabic against pure
  // Latin, so each pair below except the two controls was "near" at the audited commit.
  ["ن", "1", null],                                               // Arabic against ASCII digits
  ["م", "2", null],
  ["٥", "5", null],                                               // Arabic-Indic digit (Script=Arabic) against ASCII
  ["д", "d", null],                                               // Cyrillic against Latin: a third script
  ["Harness Alpha", "Harness Alpha ن", null],                     // Latin against Latin-plus-Arabic
  ["Harness Delta Mills", "Harness Delta Mills 2", "near"],       // control: an ASCII digit beside letters is neutral
  ["123", "124", "near"],                                         // control: two digit-only keys share a script
];
// §1.6 Q51 — position titles with the dash family resolve like the ASCII hyphen.
const POSITIONS = [
  ["kozman", "Sr. Executive – Strategic Partnerships & Executive Office", "crm_executive", "en dash"],
  ["benchmark", "Sr. Executive – Strategic Partnerships & Executive Office", "crm_executive", "en dash"],
  ["benchmark", "Sr. Accountant – Team Leader", "staff_oversight", "en dash"],
  ["benchmark", "Sr. Accountant − Team Leader", "staff_oversight", "U+2212 minus"],
  ["kozman", "Operations Manager — Audit & Tax", "operations_manager", "em dash"],
  ["kozman", "Operations Manager ‐ Audit & Tax", "operations_manager", "U+2010 hyphen"],
  ["kozman", "Sr. Executive - Strategic Partnerships & Executive Office", "crm_executive", "ASCII hyphen (control)"],
];
const POSITION_FINDINGS = [
  ["kozman", "Sr. Executive - Strategic Partnerships"],
  ["benchmark", "Sr. Executive - Strategic Partnerships"],
  ["kozman", "Sr. Executive – Strategic Partnerships"],
];

// ── rows ─────────────────────────────────────────────────────────────────────────────────────────
const rows = [];
let PHASE = "-";
const flat = (s) => String(s).replace(/\r?\n/g, "\\n").replace(/\t/g, "\\t");
const cap = (s, n = 320) => { const t = flat(s); return t.length > n ? `${t.slice(0, n)}…` : t; };
function check(cls, name, want, got, note = "") {
  rows.push({ cls, name: `${PHASE}: ${name}`, want: String(want), got: String(got), ok: String(want) === String(got), note: String(note || "") });
}
const noClient = "setup: no client created";
// An id taken from an EARLIER create's answer, or a named placeholder when that create failed (base run),
// so a dependent row still prints what it expects.
const T = (id, tag) => (id ?? `<${tag}>`);

// ── HTTP (no keep-alive: a pooled socket to a server killed between phases must never be reused) ──
const crmCalls = [];
const REQUEST_TIMEOUT_MS = 30000;
class RequestTimeout extends Error {}
function httpReq(method, url, headers, bodyText, timeoutMs = REQUEST_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port: API_PORT, method, path: url, headers, agent: false }, (res) => {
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
// A request that finds the server DEAD (its process exited) or never answered is a VERDICT about the app,
// not could-not-look: the answer is a synthetic status 0 / "timeout", so every row it feeds fails, and the
// run-wide BOOT rows name the phase. A connection failure while our server is still alive is environmental
// and stays could-not-look (the error is rethrown).
const serverDeaths = [];   // "<phase>: exited <code> after <method url>"
const hangs = [];          // "<phase>: <method url>"
async function reach(method, url, headers, text) {
  const h = server;
  if (h?.hung) return { status: 0, headers: {}, text: "server hung earlier in this phase" };
  if (!h || h.exited) return { status: 0, headers: {}, text: `server not running (exited ${h?.exitCode ?? "-"})` };
  try { return await httpReq(method, url, headers, text); }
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
// A fixture account that cannot sign in is a FAIL (every row it feeds answers status 0, and the run-wide
// row names it), not could-not-look: the identity check in boot() has already proved the server is ours.
async function cookieFor(key) {
  if (key in cookies) return cookies[key];
  const s = await signIn(key);
  if (s.status !== 200 || !s.cookie) { cookies[key] = null; signinFailures.push(`${PHASE}:${key}:${s.status}`); return null; }
  cookies[key] = s.cookie;
  return s.cookie;
}
async function call(who, method, url, body, extraHeaders = {}) {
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
  if (url.startsWith("/integrations/crm")) crmCalls.push({ phase: PHASE, who, method, url, status: out.status, json: out.json });
  return out;
}
const ans = (r) => `${r.status} ${r.json?.code ?? "-"}`;
const why = (r) => cap(r.json?.error ?? (r.text || "").replace(/\s+/g, " ").slice(0, 70), 90);
const q = (params) => { const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])).toString(); return s ? `?${s}` : ""; };
const CLIENTS = "/integrations/crm/clients";
const SEARCH = "/integrations/crm/clients/search";
const HANDLERS = "/integrations/crm/client-handlers";

// ── the store, read from the scratch DATA_DIR ────────────────────────────────────────────────────
const readBytes = (p) => { try { return fs.readFileSync(p); } catch { return null; } };
const sha = (b) => (b ? crypto.createHash("sha256").update(b).digest("hex").slice(0, 16) : "absent");
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return undefined; } };
const records = () => { const v = readJson(REC); return Array.isArray(v) ? v : []; };
const recordById = (id) => records().find((r) => r && r.id === id) || null;
const auditEntries = () => { const v = readJson(AUDIT); return Array.isArray(v) ? v : []; };
const notifications = () => { const v = readJson(NOTIFS); return Array.isArray(v) ? v : []; };
const crmNotifs = () => notifications().filter((n) => n?.type === "crm_client_handler" || String(n?.dedupeKey || "").startsWith("crm:"));
const isoWord = (s) => (typeof s === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(s) && Number.isFinite(Date.parse(s)) ? "iso" : JSON.stringify(s ?? null));
const seqHigh = () => { const v = readJson(SEQ); return v && Number.isInteger(v.highWater) ? v.highWater : (fs.existsSync(SEQ) ? "unreadable" : "absent"); };
// "Nothing is written": the records, the sequence, the `crm` ledger entries AND the CRM notifications.
const fp = () => ({ rec: sha(readBytes(REC)), seq: sha(readBytes(SEQ)), audit: auditEntries().filter((e) => e?.category === "crm").length,
  notif: crmNotifs().length });
const fpWord = (a, b) => {
  const d = [];
  if (a.rec !== b.rec) d.push("records"); if (a.seq !== b.seq) d.push("sequence"); if (a.audit !== b.audit) d.push("audit");
  if (a.notif !== b.notif) d.push("notifications");
  return d.length ? `store=changed(${d.join("+")})` : "store=same";
};
// A side effect written just after the response (a notification pushed fire-and-forget) must not read as
// absent: a POSITIVE row polls until its predicate holds or the budget runs out; a NEGATIVE row ("nobody
// was notified") waits the same settle time first, so a late write is seen and fails it.
const SETTLE_MS = 400;
async function eventually(read, ok, ms = 2000) {
  let v = read();
  for (let t = 0; t < ms && !ok(v); t += 100) { await sleep(100); v = read(); }
  return v;
}
const settle = () => sleep(SETTLE_MS);
// A refusal: the exact status and code, and nothing written.
async function refuse(cls, name, who, method, url, body, want, opts = {}) {
  const before = fp();
  const r = await call(who, method, url, body, opts.headers);
  const after = fp();
  const extra = opts.extra ? ` ${opts.extra(r)}` : "";
  check(cls, name, `${want}${opts.wantExtra ? ` ${opts.wantExtra}` : ""} store=same`, `${opts.statusOnly ? r.status : ans(r)}${extra} ${fpWord(before, after)}`, why(r));
  return r;
}

// ── the ledger of what this run created (from the 201 answers) ───────────────────────────────────
const created = [];   // { id, name, companyId, phase, seqBefore }
const cid = (r) => (r.status === 201 && Number.isSafeInteger(r.json?.client?.id) ? r.json.client.id : null);
async function create(who, body, headers) {
  const seqBefore = seqHigh();
  const r = await call(who, "POST", CLIENTS, body, headers);
  const id = cid(r);
  if (id) created.push({ id, name: body?.name, companyId: r.json.client.companyId, phase: PHASE, seqBefore });
  // A create whose handler is not the caller may notify: let a late write land before the next row's
  // "nothing was written" snapshot, so it is attributed to this create and not to the next refusal.
  if (id && Number(r.json.client.clientHandlerAccountId) !== BY[who]?.id) await settle();
  return r;
}
const maxCreated = () => created.reduce((m, c) => Math.max(m, c.id), 0);

// ── server lifecycle ─────────────────────────────────────────────────────────────────────────────
const portFree = (port) => new Promise((resolve) => {
  const s = net.createServer(); s.once("error", () => resolve(false)); s.listen(port, "127.0.0.1", () => s.close(() => resolve(true)));
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function childEnv(extra) {
  const env = { ...process.env };
  for (const k of ["CRM_ROLLOUT", "CRM_SEQUENCE_INIT", "UID1723_KOZMAN_COMPANY_ID", "UID1723_BENCHMARK_COMPANY_ID",
    "ROUTE_AUTHORITY_MODE", "ACCOUNT_SEQUENCE_INIT", "WORKSPACE_FAIL_AUDIT", "R12_LEAK_PROBE", "LEAK_DISABLED", "PORT",
    "SESSION_SECRET", "ADMIN_NAME", "ADMIN_PASSWORD_RESET", "LEGACY_DATA_DIR", "INTERNAL_EMAIL_DOMAINS",
    "SEED_DATA_DIR", "WORKSPACE_TEST_MODE", "WORKSPACE_FAIL_POINT", "R12_DISABLE", "R14_DISABLE", "R14_ALLOW_DISABLE",
    "FRONTEND_URL", "COOKIE_SECURE", "PASSWORD_RESET_TTL_MS", "TEST_CLEANUP_PREVIEW_TTL_MS"]) delete env[k];
  // NO OTHER HOST. axios (the server's Odoo client) honours HTTP(S)_PROXY, so an inherited proxy would carry
  // the loopback Odoo traffic to a non-loopback host; and a `.env` in the app directory would be loaded by
  // dotenv. Both are cut here: proxies deleted and bypassed for loopback, dotenv pointed at a file that does
  // not exist in this run's scratch directory.
  for (const k of Object.keys(env)) if (/^(https?|all|no)_proxy$/i.test(k)) delete env[k];
  Object.assign(env, {
    NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost",
    DOTENV_CONFIG_PATH: path.join(SCRATCH, "no-such-dotenv", ".env"),
    DATA_DIR, SESSION_DIR, API_PORT: String(API_PORT), NODE_ENV: "development",
    TMPDIR: SCRATCH, TMP: SCRATCH, TEMP: SCRATCH,
    ODOO_URL: loopbackOdooUrl(ODOO_URL), ODOO_DB: "kozmandb", ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
    ADMIN_EMAIL: "", ADMIN_PASSWORD: "", APP_BASE_URL: "https://crm-r1a.example.test",
    AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
    AZURE_CLIENT_SECRET: "harness-dummy", AZURE_REDIRECT_URI: `${BASE_URL}/auth/callback`,
  });
  for (const [k, v] of Object.entries(extra)) { if (v === undefined) delete env[k]; else env[k] = v; }
  if (new URL(env.ODOO_URL).hostname !== "127.0.0.1") couldNotLook("ODOO_URL is not loopback");
  return env;
}
// Returns the handle, or null when the process EXITED during boot and `mayCrash` is set (a verdict for
// the deliberately malformed phases). Everything else that stops a look is exit 2.
async function boot(label, extra, { mayCrash = false } = {}) {
  if (server) await stop();
  if (!(await portFree(API_PORT))) couldNotLook(`port ${API_PORT} is already in use before boot ${label} — the server answering it would not be ours.`);
  const proc = spawn(process.execPath, ["server/index.js"], { cwd: APP, env: childEnv(extra), stdio: ["ignore", "pipe", "pipe"] });
  const h = { proc, logs: "", label, phase: PHASE, exited: false, exitCode: null, killedByUs: false, hung: false, deathNoted: false };
  proc.stdout.on("data", (d) => (h.logs += d)); proc.stderr.on("data", (d) => (h.logs += d));
  proc.on("exit", (code) => { h.exited = true; h.exitCode = code; });
  server = h; cookies = {};
  let upNow = false;
  // A wall-clock bound (60 s), each probe capped at 2 s: a server that accepts connections and never
  // answers must not stretch one boot to 240 × the request timeout.
  const deadline = Date.now() + 60000;
  while (!upNow && Date.now() < deadline) {
    if (h.exited) break;
    try { const r = await httpReq("GET", "/integrations/odoo/me", {}, undefined, 2000); if (r.status === 401 || r.status === 200) upNow = true; } catch {}
    if (!upNow) await sleep(250);
  }
  const tail = () => h.logs.split(/\r?\n/).slice(-20).join("\n");
  if (!upNow) {
    if (h.exited && mayCrash) { server = null; return { crashed: true, logs: h.logs, exitCode: h.exitCode }; }
    couldNotLook(`boot ${label}: the server did not come up${h.exited ? ` (exit ${h.exitCode})` : ""}`, tail());
  }
  // IS THIS OUR SERVER? (1) our process did not lose the bind; (2) the answering server holds this run's
  // per-run credential. Either failing is could-not-look, never a verdict.
  if (/EADDRINUSE/.test(h.logs) || h.exited) couldNotLook(`boot ${label}: port ${API_PORT} — the server answering is not the one this run spawned.`, tail());
  const s = await signIn("admin");
  if (s.status !== 200 || !s.cookie) couldNotLook(`boot ${label}: the server on :${API_PORT} does not hold this run's fixture (sign-in ${s.status}).`, tail());
  cookies.admin = s.cookie;
  console.log(`  IDENTITY  boot ${label}: :${API_PORT} answers with this run's fixture (pid ${proc.pid})`);
  return h;
}
async function stop() {
  const h = server; server = null;
  if (!h) return;
  if (h.exited) {   // it died on its own during the phase: a verdict, named once
    if (!h.deathNoted) { h.deathNoted = true; serverDeaths.push(`${h.phase} (boot ${h.label}): exited ${h.exitCode} before the phase ended`); }
    return;
  }
  h.killedByUs = true;
  h.proc.kill();
  for (let i = 0; i < 80 && !h.exited; i++) await sleep(125);
  if (!h.exited) couldNotLook(`the server from boot ${h.label} did not exit`);
  for (let i = 0; i < 40 && !(await portFree(API_PORT)); i++) await sleep(125);
}
async function waitLog(h, re, ms = 1000) {
  for (let t = 0; t < ms; t += 100) { if (re.test(h.logs)) return; await sleep(100); }
}
const logLine = (h, marker) => {
  const l = (h?.logs || "").split(/\r?\n/).find((x) => x.includes(marker));
  return l ? l.slice(l.indexOf(marker)).trim() : `(no ${marker} line)`;
};
const storeLine = (h) => logLine(h, "[crm] store=");
const storeCode = (h) => { const m = storeLine(h).match(/^\[crm\] store=unavailable \(([A-Z_]+):/); return m ? `unavailable ${m[1]}` : storeLine(h); };
function censusRows(h) {
  const l = logLine(h, "[route-authority] mode=");
  const n = (re) => { const m = l.match(re); return m ? m[1] : "?"; };
  check("BOOT", "route-authority census declares the two new write routes", `declared ${DECLARED_ROUTES}`, `declared ${n(/\bdeclared (\d+)/)}`);
  check("BOOT", "route-authority census is clean", "undeclared 0; stale 0; duplicates 0; class disagreements 0; measurement=ready",
    `undeclared ${n(/undeclared (\d+)/)}; stale ${n(/stale (\d+)/)}; duplicates ${n(/duplicates (\d+)/)}; class disagreements ${n(/class disagreements (\d+)/)}; measurement=${n(/measurement=(\w+)/)}`,
    "control: clean at base; must stay clean with the two new routes");
}

// ── modules the contract names (§1.9), imported from the tree under test ─────────────────────────
async function importFrom(rel) {
  const file = path.join(APP, ...rel.split("/"));
  if (!fs.existsSync(file)) return { mod: null, err: "module absent" };
  try { return { mod: await import(pathToFileURL(file).href), err: "" }; }
  catch (e) { return { mod: null, err: `import failed: ${cap(e?.message || e, 120)}` }; }
}

try { // everything below: a throw is could-not-look (exit 2), never a FAIL
PHASE = "M";
const core = await importFrom("server/crm-core.mjs");
const vocab = await importFrom("shared/crm-vocabulary.mjs");
const model = await importFrom("shared/company-role-model.mjs");
const perms = await importFrom("src/lib/permissions.js");
const canAccessPage = typeof perms.mod?.canAccessPage === "function" ? perms.mod.canAccessPage : null;
const CRM_ERRORS = vocab.mod?.CRM_ERRORS && typeof vocab.mod.CRM_ERRORS === "object" ? vocab.mod.CRM_ERRORS : null;
const CRM_LABELS = vocab.mod?.CRM_LABELS && typeof vocab.mod.CRM_LABELS === "object" ? vocab.mod.CRM_LABELS : null;
const labelValues = (() => { const out = []; const walk = (v) => { if (typeof v === "string") out.push(v); else if (v && typeof v === "object") Object.values(v).forEach(walk); }; walk(CRM_LABELS); return out; })();

// NAMEKEY — a FIXED table; if the module is absent every row FAILS ("module absent"), it is not could-not-look.
{
  const norm = typeof core.mod?.normalizeClientName === "function" ? core.mod.normalizeClientName : null;
  const cls = typeof core.mod?.classifyClientMatch === "function" ? core.mod.classifyClientMatch : null;
  const safe = (fn) => { try { return fn(); } catch (e) { return `threw ${cap(e?.message || e, 60)}`; } };
  for (const [input, key] of NAME_KEYS) {
    check("NAMEKEY", `normalizeClientName(${JSON.stringify(input)})`, JSON.stringify(key),
      norm ? safe(() => JSON.stringify(norm(input))) : (core.err || "normalizeClientName not exported"));
  }
  for (const [a, b, want] of MATCHES) {
    check("NAMEKEY", `classify(${JSON.stringify(a)}, ${JSON.stringify(b)})`, String(want),
      norm && cls ? safe(() => String(cls(norm(a), norm(b)))) : (core.err || "normalizeClientName/classifyClientMatch not exported"));
  }
}
// POSITION — roleTemplateForPosition from the shared model.
{
  const rtp = typeof model.mod?.roleTemplateForPosition === "function" ? model.mod.roleTemplateForPosition : null;
  for (const [company, title, want, how] of POSITIONS) {
    check("POSITION", `${company} "${title}" (${how})`, want, rtp ? String(rtp(company, title)) : (model.err || "not exported"));
  }
  // Was a FINDING (null: the short title matched no position). The operator's Q87 decision (21 Sep) made it the same
  // position as the long title, and since the role split normalizePosition maps it there, so the lookup itself
  // now agrees with the roster path (see this lane's report, the Q87 erratum).
  for (const [company, title] of POSITION_FINDINGS) {
    check("POSITION", `Q87 ${company} "${title}" is the Sr. Executive position (crm_executive)`, "crm_executive", rtp ? String(rtp(company, title)) : (model.err || "not exported"),
      "the operator's Q87 decision; before the role split this lookup returned null and was recorded as a finding");
  }
  const np = typeof model.mod?.normalizePosition === "function" ? model.mod.normalizePosition : null;
  check("POSITION", "normalizePosition folds U+2010-U+2015 and U+2212 to '-'", "a - b|a - b|a - b|a - b|a - b|a - b|a - b",
    np ? ["‐", "‑", "‒", "–", "—", "―", "−"].map((d) => np(`a ${d} b`)).join("|") : (model.err || "not exported"));
}
// CAPS (module) — the templates themselves (§1.6).
{
  const T = model.mod?.ROLE_TEMPLATE_BY_KEY || {};
  const holds = (k) => { const c = T[k]?.capabilities; return Array.isArray(c) ? capsWord([c.includes("crmPipeline"), c.includes("crmFull")]) : "no template"; };
  for (const k of ["administrator", "company_ceo", "crm_executive", "partnerships_operations", "brand_partnerships", "business_operations"]) {
    check("CAPS", `template ${k} holds both CRM keys`, "crmPipeline+crmFull", holds(k));
  }
  for (const k of ["operations_manager", "staff_oversight", "staff_senior", "staff_basic", "client"]) {
    check("CAPS", `template ${k} holds no CRM key`, "none", holds(k), "control: absence is already true at base; guards against over-granting");
  }
  const capRow = (key) => { const c = (model.mod?.CAPABILITIES || []).find((x) => x.key === key); return c ? `${c.description} | page ${c.page}` : "absent"; };
  check("CAPS", "CAPABILITIES has crmPipeline", "Use the CRM pipeline and client search | page crm2", capRow("crmPipeline"));
  check("CAPS", "CAPABILITIES has crmFull", "Use the full CRM | page crm2", capRow("crmFull"));
  check("PAGE", "PAGE_CAPABILITY.crm2", "crmPipeline", String(model.mod?.PAGE_CAPABILITY?.crm2));
}
// CENSUS — the external oracle names both new write routes with crmPipeline, read as TEXT.
{
  const f = path.join(APP, "docs", "uid1620-expected-route-policy.mjs");
  const text = fs.existsSync(f) ? fs.readFileSync(f, "utf8") : "";
  const declares = (key) => new RegExp(`capability\\(\\s*"${key.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}"\\s*,\\s*(?:"crmPipeline"|\\[\\s*"crmPipeline"\\s*\\])\\s*\\)`).test(text);
  check("CENSUS", "expected-route-policy declares POST /integrations/crm/clients → crmPipeline", "declared", text ? (declares("POST /integrations/crm/clients") ? "declared" : "absent") : "file absent");
  check("CENSUS", "expected-route-policy declares PATCH /integrations/crm/clients/:id → crmPipeline", "declared", text ? (declares("PATCH /integrations/crm/clients/:id") ? "declared" : "absent") : "file absent");
  check("CENSUS", "expected-route-policy declares no DELETE under /integrations/crm (records are never deleted)", "none",
    /"DELETE \/integrations\/crm\//.test(text) ? "declared" : "none", "control: true at base");
}
// LABELS (module) — §1.8/§1.9.
{
  check("LABELS", "crm-vocabulary.mjs CRM_PAGE_KEY", JSON.stringify("crm2"), vocab.mod ? JSON.stringify(vocab.mod.CRM_PAGE_KEY) : vocab.err);
  check("LABELS", "crm-vocabulary.mjs CRM_LABELS is an object of display strings", "yes",
    vocab.mod ? (CRM_LABELS && labelValues.length > 0 && labelValues.every((s) => s.trim().length > 0) ? "yes" : `no (${labelValues.length} strings)`) : vocab.err);
  const missing = CRM_ERRORS ? CONTRACT_CODES.filter((c) => typeof CRM_ERRORS[c] !== "string" || !CRM_ERRORS[c].trim()) : null;
  check("LABELS", "CRM_ERRORS has a message for every code the contract names", "missing none",
    vocab.mod ? (missing ? (missing.length ? `missing ${missing.join(",")}` : "missing none") : "CRM_ERRORS absent") : vocab.err);
  const view = path.join(APP, "src", "components", "views", "CrmHubView.jsx");
  const src = fs.existsSync(view) ? fs.readFileSync(view, "utf8") : null;
  check("LABELS", "CrmHubView.jsx imports shared/crm-vocabulary", "imports",
    src === null ? "file absent" : (/from\s+["'][^"']*crm-vocabulary(?:\.mjs)?["']/.test(src) ? "imports" : "no import"));
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const literal = src === null || !labelValues.length ? null : [...new Set(labelValues)].filter((v) => v.length >= 2 && (
    src.includes(`"${v}"`) || src.includes(`'${v}'`) || src.includes(`\`${v}\``) || new RegExp(`>\\s*${esc(v)}\\s*<`).test(src)));
  check("LABELS", "CrmHubView.jsx holds none of the CRM_LABELS values as a literal", "none",
    src === null ? "file absent" : !labelValues.length ? (vocab.err || "no labels to compare") : literal.length ? `literal: ${literal.slice(0, 6).map((v) => JSON.stringify(v)).join(", ")}` : "none");
  // §1.8: "which both the server AND the client import". The server side, read as text over server/.
  const serverDir = path.join(APP, "server");
  const serverFiles = fs.readdirSync(serverDir).filter((f) => /\.(m?js)$/.test(f));
  const importers = serverFiles.filter((f) => /(?:from\s+|import\s*\(\s*)["'][^"']*shared\/crm-vocabulary(?:\.mjs)?["']/.test(fs.readFileSync(path.join(serverDir, f), "utf8")));
  check("LABELS", "the server imports shared/crm-vocabulary.mjs", "imported", importers.length ? "imported" : "no server file imports it", importers.join(" "));
}
// §1.9: server/crm-core.mjs is "pure functions, no Express and no file access" — its imports, read as text.
{
  const f = path.join(APP, "server", "crm-core.mjs");
  const src = fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null;
  const specs = src === null ? [] : [...src.matchAll(/(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["']([^"']+)["']/g)].map((m) => m[1]);
  const impure = specs.filter((s) => /^(?:node:)?(?:fs|fs\/promises|path|child_process|http|https|net)$|^express$/.test(s));
  check("NAMEKEY", "crm-core.mjs imports no Express and no file or network module", "none",
    src === null ? "module absent" : impure.length ? impure.join(",") : "none", specs.length ? `imports: ${specs.join(", ")}` : "no imports");
}

// ══ PHASE A0 — a malformed sequence file, no records, no `crm` ledger entry: initialised to 0 ══════
// (§1.2 sequence table, row 1, "absent OR MALFORMED"). The ledger holds only the seeded `system` decoy,
// so an implementation that counts every ledger entry — not just `crm` ones — is refused here.
PHASE = "A0";
fs.writeFileSync(SEQ, "{ harness: not json");
let h = await boot("A0", { ...PAIR }, { mayCrash: true });
if (h?.crashed) check("SEQUENCE", "malformed sequence, empty store: the server keeps running", "running", `exited ${h.exitCode}`);
else {
  await waitLog(h, /\[crm\] store=/);
  check("SEQUENCE", "malformed sequence with no records and no crm ledger entry: initialised to 0", "[crm] store=ready records=0 highWater=0", storeLine(h));
  await stop();
}
try { fs.rmSync(SEQ); } catch {}

// ══ PHASE A — CRM_ROLLOUT unset: the Administrator only ══════════════════════════════════════════
PHASE = "A";
h = await boot("A", { ...PAIR });
await waitLog(h, /\[crm\] store=/); await waitLog(h, /\[route-authority\] mode=/);
check("BOOT", "rollout line (unset means admin)", ROLLOUT_ADMIN_LINE, logLine(h, "[crm] rollout="));
check("BOOT", "store line on the first boot (no records, no sequence file, no crm audit entry)", "[crm] store=ready records=0 highWater=0", storeLine(h));
censusRows(h);
// Stored role rows (§1.6, CORRECTED after the first run against the implementation). The contract first said
// "no stored role row is edited"; that was wrong. The existing boot repair (UID 1537) assigns the full
// capability list to the stored `admin` and `ceo` rows on every boot, so those two rows gain EXACTLY
// crmPipeline and crmFull and lose nothing, and no other row changes or holds a CRM key. This check is TIGHTER
// than the first draft: it names the only rows that may change and the only keys they may gain. Checked after
// the first boot AND again at the end of phase B, after every CRM write the run makes. (Edited by the builder,
// with this note, to follow the contract correction; the want is written down, not read from the store.)
function rolesUnedited(when) {
  const onDisk = readJson(path.join(DATA_DIR, "roles.json")) || [];
  const diffs = ROLES_FIXTURE_ROWS.map((f) => {
    const d = onDisk.find((r) => r?.key === f.key);
    if (!d) return `${f.key}:missing`;
    const before = new Set(f.actions || []); const after = new Set(d.actions || []);
    const added = [...after].filter((a) => !before.has(a)).sort().map((a) => `+${a}`);
    const removed = [...before].filter((a) => !after.has(a)).sort().map((a) => `-${a}`);
    return added.length || removed.length ? `${f.key}:${[...added, ...removed].join(",")}` : null;
  }).filter(Boolean);
  const crmOnRow = onDisk.filter((r) => (r?.actions || []).some((a) => a === "crmPipeline" || a === "crmFull")).map((r) => r.key).sort();
  // Rounds 2-3: + crmSign and crmStartWork; crmHandover is withheld from both rows (CEO_WITHHELD_KEYS in ALL_ACTIONS).
  // Round 7: every row also loses exactly the retired names it held (UID 1528). The want is built from the
  // fixture (the input) and the two written-down lists above, never from the store it grades.
  // Role split (rebased onto 330b850): the new capability receiveApprovalNotices joins full access (admin, ceo) and
  // reaches coo through the split's ledgered migration 2026-09-receive-approval-notices (operator, 22 Sep).
  const GAIN = { admin: [...FULL_ACCESS_CRM_GAIN, "receiveApprovalNotices"], ceo: [...FULL_ACCESS_CRM_GAIN, "receiveApprovalNotices"], coo: ["receiveApprovalNotices"] };
  const wantDiffs = ROLES_FIXTURE_ROWS.map((f) => {
    const held = new Set(f.actions || []);
    const added = (GAIN[f.key] || []).filter((a) => !held.has(a)).sort().map((a) => `+${a}`);
    const removed = [...held].filter((a) => RETIRED_CAPABILITIES.includes(a)).sort().map((a) => `-${a}`);
    return added.length || removed.length ? `${f.key}:${[...added, ...removed].join(",")}` : null;
  }).filter(Boolean);
  check("CAPS", `stored role rows: admin and ceo gain exactly the four CRM keys and receiveApprovalNotices, coo only receiveApprovalNotices, and every row loses exactly the retired names it held (${when})`,
    `changed ${wantDiffs.length ? wantDiffs.join(" | ") : "none"}; rows with a CRM key admin,ceo`,
    `changed ${diffs.length ? diffs.join(" | ") : "none"}; rows with a CRM key ${crmOnRow.length ? crmOnRow.join(",") : "none"}`,
    "UID 1537 and UID 1528 boot repairs; contract 1.6 as corrected; round 7 retired seven names");
}
rolesUnedited("after the first boot");
const ACTIVE = PEOPLE.filter((p) => p.key !== "invited");
const crmCaps = (acct) => (Array.isArray(acct?.resolvedCapabilities) ? capsWord([acct.resolvedCapabilities.includes("crmPipeline"), acct.resolvedCapabilities.includes("crmFull")]) : "no resolvedCapabilities");
// canAccessPage(null, …) is false, so a failed /me would PASS every "false" row: the page is graded only
// on an account the server actually returned.
const pageOf = (me, account) => (!canAccessPage ? perms.err : me.status !== 200 || !account ? `/me status ${me.status}` : String(canAccessPage(account, "crm2")));
const meA = {};
for (const p of ACTIVE) {
  const me = await call(p.key, "GET", "/integrations/odoo/me");
  meA[p.key] = me.json?.account || null;
  check("PAGE", `/me ${p.key} CRM keys while rollout is admin`, p.key === "admin" ? "crmPipeline+crmFull" : "none", me.status === 200 ? crmCaps(meA[p.key]) : `status ${me.status}`,
    p.key === "admin" ? "" : "control at base: nobody holds a CRM key there");
  check("PAGE", `canAccessPage(${p.key}, "crm2") while rollout is admin`, p.key === "admin", pageOf(me, meA[p.key]),
    p.key === "admin" ? "" : "control at base");
}
{ // the account list carries the same rule (one function)
  const list = await call("admin", "GET", "/integrations/odoo/accounts");
  const accts = Array.isArray(list.json?.accounts) ? list.json.accounts : [];
  const adminRow = accts.find((a) => a.id === 1);
  const leaking = accts.filter((a) => a.id !== 1 && crmCaps(a) !== "none").map((a) => a.id);
  check("PAGE", "account list: the Administrator's row carries both CRM keys (rollout admin)", "crmPipeline+crmFull", list.status === 200 ? crmCaps(adminRow) : `status ${list.status}`);
  check("PAGE", "account list: no other row carries a CRM key (rollout admin)", "none of 15", list.status === 200 ? (accts.length === 16 ? `${leaking.length ? leaking.join(",") : "none"} of 15` : `${accts.length} rows`) : `status ${list.status}`,
    "control at base");
}
{ // ALL_PAGES has crm2: a role save naming it is not refused as an unknown page. The least invasive route:
  // POST a new custom position (no account holds it), then DELETE it — no stored row is touched.
  const probe = { label: "Harness crm2 probe", rank: 9, allowedPages: ["dashboard", "crm2"], actions: [], reviewer: false, canAssign: false };
  const r = await call("admin", "POST", "/integrations/odoo/roles", probe);
  check("PAGE", "POST roles with allowedPages [dashboard, crm2] is accepted", "200", String(r.status), why(r));
  const key = r.status === 200 ? r.json?.role?.key : null;
  if (key) {
    const d = await call("admin", "DELETE", `/integrations/odoo/roles/${encodeURIComponent(key)}`);
    const gone = !(readJson(path.join(DATA_DIR, "roles.json")) || []).some((x) => x?.key === key);
    check("PAGE", "  ...and the probe position is removed again (restore)", "200 gone", `${d.status} ${gone ? "gone" : "still stored"}`);
  } else check("PAGE", "  ...and the probe position is removed again (restore)", "200 gone", "setup: probe position not created");
  const ctl = await call("admin", "POST", "/integrations/odoo/roles", { ...probe, label: "Harness bogus page probe", allowedPages: ["dashboard", "harness_not_a_page"] });
  check("PAGE", "control: an unknown page is still refused", "400", String(ctl.status), "control: true at base");
  if (ctl.status === 200 && ctl.json?.role?.key) await call("admin", "DELETE", `/integrations/odoo/roles/${encodeURIComponent(ctl.json.role.key)}`);
}
// ROLLOUT — every non-admin, CRM holder or not, is refused before anything else.
const homeHandler = (p) => (p.companyId === 2 ? 5 : 3);
for (const k of ["ceo", "coo", "se", "bpe2", "boe1", "pipe", "full", "boe2", "hrh", "om"]) {
  await refuse("ROLLOUT", `GET clients :: ${k} (rollout admin)`, k, "GET", CLIENTS, undefined, "403 CRM_NOT_RELEASED");
  await refuse("ROLLOUT", `POST clients :: ${k} (rollout admin)`, k, "POST", CLIENTS, { name: `Harness Rollout Probe ${k}`, clientHandlerAccountId: homeHandler(BY[k]) }, "403 CRM_NOT_RELEASED");
}
await refuse("ROLLOUT", "GET search :: se (rollout admin)", "se", "GET", `${SEARCH}${q({ q: "Harness Rollout" })}`, undefined, "403 CRM_NOT_RELEASED");
await refuse("ROLLOUT", "GET client-handlers :: se (rollout admin)", "se", "GET", HANDLERS, undefined, "403 CRM_NOT_RELEASED");
// Gate checks 1 and 2 are the existing layers; they answer before the rollout check, and write nothing.
await refuse("ROLLOUT", "not signed in: GET 401 (existing layer)", null, "GET", CLIENTS, undefined, "401", { statusOnly: true });
await refuse("ROLLOUT", "not signed in: POST 401 (existing layer)", null, "POST", CLIENTS, { companyId: 1, name: "Harness Anonymous Probe", clientHandlerAccountId: 3 }, "401", { statusOnly: true });
await refuse("ROLLOUT", "client portal account: GET 403 CLIENT_FORBIDDEN (existing client deny, before the rollout check)", "client", "GET", CLIENTS, undefined, "403 CLIENT_FORBIDDEN");
await refuse("ROLLOUT", "client portal account: POST 403 CLIENT_FORBIDDEN", "client", "POST", CLIENTS, { name: "Harness Portal Probe", clientHandlerAccountId: 3 }, "403 CLIENT_FORBIDDEN");
// COMPANY — the Administrator must name a configured company.
await refuse("COMPANY", "admin GET clients without companyId", "admin", "GET", CLIENTS, undefined, "400 COMPANY_REQUIRED");
await refuse("COMPANY", "admin GET clients companyId=3 (not in the pair)", "admin", "GET", `${CLIENTS}${q({ companyId: 3 })}`, undefined, "400 COMPANY_UNKNOWN");
await refuse("COMPANY", "admin GET search without companyId", "admin", "GET", `${SEARCH}${q({ q: "Harness Alpha" })}`, undefined, "400 COMPANY_REQUIRED");
await refuse("COMPANY", "admin GET client-handlers without companyId", "admin", "GET", HANDLERS, undefined, "400 COMPANY_REQUIRED");
await refuse("COMPANY", "admin POST without companyId", "admin", "POST", CLIENTS, { name: "Harness Company Probe", clientHandlerAccountId: 3 }, "400 COMPANY_REQUIRED");
await refuse("COMPANY", "admin POST companyId=3 (not in the pair)", "admin", "POST", CLIENTS, { name: "Harness Company Probe", clientHandlerAccountId: 3, companyId: 3 }, "400 COMPANY_UNKNOWN");
await refuse("COMPANY", "admin GET search companyId=3 (not in the pair)", "admin", "GET", `${SEARCH}${q({ q: "Harness Alpha", companyId: 3 })}`, undefined, "400 COMPANY_UNKNOWN");
await refuse("COMPANY", "admin GET client-handlers companyId=3 (not in the pair)", "admin", "GET", `${HANDLERS}${q({ companyId: 3 })}`, undefined, "400 COMPANY_UNKNOWN");
// The admin's creates. A1 is the base record most later rows address.
const rA1 = await create("admin", { companyId: 1, name: "Harness Alpha Foundry", dubai: false, clientHandlerAccountId: 3 });
const A1 = cid(rA1);
check("SEQUENCE", "admin create in company 1: 201, version 1, the first id is 1", "201 version=1 id=1", `${rA1.status} version=${rA1.json?.client?.version} id=${rA1.json?.client?.id}`, why(rA1));
check("SEQUENCE", "  ...and crm-sequence.json now reads highWater 1", "1", A1 ? String(seqHigh()) : noClient);
{
  const c = A1 ? rA1.json.client : null;
  const d = A1 ? recordById(A1) : null;
  check("SHAPE", "created client carries exactly the contract's keys", CLIENT_KEYS, c ? Object.keys(c).sort().join(",") : noClient);
  check("SHAPE", "created client values", `companyId=1 dubai=false archived=false odooPartnerId=null status=prospect handler=3 handlerName=${BY.coo.name}`,
    c ? `companyId=${c.companyId} dubai=${c.dubai} archived=${c.archived} odooPartnerId=${c.odooPartnerId} status=${c.status} handler=${c.clientHandlerAccountId} handlerName=${c.clientHandlerName}` : noClient);
  check("LABELS", "statusLabel is a CRM_LABELS value", "yes", c ? (labelValues.includes(c.statusLabel) ? "yes" : `no (${JSON.stringify(c.statusLabel)})`) : noClient);
  check("SHAPE", "stored record carries exactly the store's keys", RECORD_KEYS, c ? (d ? Object.keys(d).sort().join(",") : "not on disk") : noClient);
  check("SHAPE", "stored record values", "kind=client id=1 companyId=1 handler=3 nameKey=harness alpha foundry version=1 createdBy=1 updatedBy=1 archived=false dubai=false odooPartnerId=null createdAt=iso updatedAt=iso",
    c ? (d ? `kind=${d.kind} id=${d.id} companyId=${d.companyId} handler=${d.clientHandlerAccountId} nameKey=${d.nameKey} version=${d.version} createdBy=${d.createdByAccountId} updatedBy=${d.updatedByAccountId} archived=${d.archived} dubai=${d.dubai} odooPartnerId=${d.odooPartnerId} createdAt=${isoWord(d.createdAt)} updatedAt=${isoWord(d.updatedAt)}` : "not on disk") : noClient);
}
// AUDIT — the actor is the session, whatever the body or x-actor-name says.
const rA2 = await create("admin", { companyId: 1, name: "Harness Beacon Works", clientHandlerAccountId: 4, actorName: "Harness Impostor" }, { "x-actor-name": "Harness Impostor" });
const A2 = cid(rA2);
check("AUDIT", "create sent with body actorName and x-actor-name 'Harness Impostor' succeeds", "201", String(rA2.status), why(rA2));
{
  const e = A2 ? await eventually(() => auditEntries().filter((x) => x?.category === "crm" && x?.facts?.recordId === A2), (l) => l.length > 0) : [];
  check("AUDIT", "  ...its crm entry: session actor, id, message, recordId", `1 entry actor=${BY.admin.name} actorAccountId=1 message=created CRM client #${T(A2, "A2")} recordId=${T(A2, "A2")}`,
    A2 ? `${e.length} entry actor=${e[0]?.actor} actorAccountId=${e[0]?.actorAccountId} message=${e[0]?.message} recordId=${e[0]?.facts?.recordId}` : noClient);
  check("AUDIT", "  ...its facts", `clientHandlerAccountId,companyId,dubai,odooPartnerId,recordId = 4,1,false,null,${T(A2, "A2")}`,
    A2 && e[0] ? `${Object.keys(e[0].facts || {}).sort().join(",")} = ${["clientHandlerAccountId", "companyId", "dubai", "odooPartnerId", "recordId"].map((k) => String(e[0].facts?.[k])).join(",")}` : (A2 ? "no entry" : noClient));
  check("AUDIT", "  ...and no ledger entry anywhere names the impostor", "0", A2 ? String(auditEntries().filter((x) => String(x?.actor).includes("Impostor")).length) : noClient);
}
const rA3 = await create("admin", { companyId: 2, name: "Harness Cobalt Supplies", clientHandlerAccountId: 5 });
const A3 = cid(rA3);
check("COMPANY", "admin creates in company 2", "201 companyId=2", `${rA3.status} companyId=${rA3.json?.client?.companyId}`, why(rA3));
{
  const r2 = await call("admin", "GET", `${CLIENTS}${q({ companyId: 2 })}`);
  const l2 = Array.isArray(r2.json?.clients) ? r2.json.clients : [];
  check("COMPANY", "  ...and reads it back with companyId=2 (only company-2 records)", `200 companyId=2 has=${T(A3, "A3")} foreign=0`,
    A3 ? `${r2.status} companyId=${r2.json?.companyId} has=${l2.some((c) => c.id === A3) ? A3 : "no"} foreign=${l2.filter((c) => c.companyId !== 2).length}` : noClient);
  const r1 = await call("admin", "GET", `${CLIENTS}${q({ companyId: 1 })}`);
  const l1 = Array.isArray(r1.json?.clients) ? r1.json.clients : [];
  check("COMPANY", "admin reads company 1: its records and none of company 2's", `200 companyId=1 has=${T(A1, "A1")},${T(A2, "A2")} foreign=0`,
    A1 && A2 && A3 ? `${r1.status} companyId=${r1.json?.companyId} has=${[A1, A2].filter((id) => l1.some((c) => c.id === id)).join(",")} foreign=${l1.filter((c) => c.companyId !== 1).length}` : noClient);
  const hl = await call("admin", "GET", `${HANDLERS}${q({ companyId: 1 })}`);
  const got = Array.isArray(hl.json?.handlers) ? hl.json.handlers.map((x) => `${x.id}:${x.name}`).join(" | ") : `status ${hl.status}`;
  check("HANDLER", "company-1 handler list while rollout is admin (resolved without the switch)", handlerList(HANDLERS_C1), got);
  const s = await call("admin", "GET", `${SEARCH}${q({ q: "Harness Alpha Foundry", companyId: 1 })}`);
  const hit = (s.json?.crm || []).find((x) => x?.id === A1);
  check("COMPANY", "admin search in company 1 finds its record, exact", `200 companyId=1 crm#${T(A1, "A1")}=exact`,
    A1 ? `${s.status} companyId=${s.json?.companyId} crm#${A1}=${hit?.match}` : noClient, why(s));
}
// Gate check 3 on the remaining verb: a non-admin PATCH while rollout is admin, on a record that exists.
await refuse("ROLLOUT", "PATCH clients/:id :: se (rollout admin)", "se", "PATCH", `${CLIENTS}/${A1 || 1}`, { version: 1, dubai: true }, "403 CRM_NOT_RELEASED");
// A handler change while rollout is admin notifies nobody either (§1.5: "the same rule as create").
if (A1) {
  const r = await call("admin", "PATCH", `${CLIENTS}/${A1}`, { version: 1, clientHandlerAccountId: 4 });
  check("VERSION", "admin PATCH (rollout admin) changes the handler: 200, version 2, stored", "200 version=2 stored-handler=4",
    `${r.status} version=${r.json?.client?.version} stored-handler=${recordById(A1)?.clientHandlerAccountId}`, why(r));
} else check("VERSION", "admin PATCH (rollout admin) changes the handler: 200, version 2, stored", "200 version=2 stored-handler=4", noClient);
await settle();
check("NOTIFY", "rollout admin: the three creates and the handler change notified nobody", "0 crm rows", A1 && A2 && A3 ? `${crmNotifs().length} crm rows` : noClient);
// Written down, not read back: phase A makes exactly three records, ids 1-3.
const createdInA = 3; const highInA = 3;

// ══ PHASE B — CRM_ROLLOUT=all ════════════════════════════════════════════════════════════════════
PHASE = "B";
h = await boot("B", { ...PAIR, CRM_ROLLOUT: "all" });
await waitLog(h, /\[crm\] store=/); await waitLog(h, /\[route-authority\] mode=/);
check("BOOT", "rollout line", ROLLOUT_ALL_LINE, logLine(h, "[crm] rollout="));
check("BOOT", "store line after phase A's creates", `[crm] store=ready records=${createdInA} highWater=${highInA}`, storeLine(h));
censusRows(h);
const meB = {};
for (const p of ACTIVE) {
  const me = await call(p.key, "GET", "/integrations/odoo/me");
  meB[p.key] = me.json?.account || null;
  const want = capsWord(CAPS_B[p.key]);
  check("CAPS", `/me ${p.key} (${p.roleTemplateKey || `legacy ${p.roleKey}`}) CRM keys, rollout all`, want, me.status === 200 ? crmCaps(meB[p.key]) : `status ${me.status}`,
    want === "none" ? "control at base" : "");
  check("PAGE", `canAccessPage(${p.key}, "crm2"), rollout all`, PAGE_B[p.key], pageOf(me, meB[p.key]),
    PAGE_B[p.key] ? "" : "control at base");
}
{ // The account list carries the same keys as /me (§1.6 "on /me and the account lists"): every row, fixed.
  const list = await call("admin", "GET", "/integrations/odoo/accounts");
  const accts = Array.isArray(list.json?.accounts) ? list.json.accounts : [];
  const inv = accts.find((a) => a.id === 13);
  check("CAPS", "account list: the invited crm_executive's CRM keys (template, status aside)", capsWord(CAPS_B.invited), list.status === 200 ? crmCaps(inv) : `status ${list.status}`);
  const wantAll = PEOPLE.map((p) => `${p.id}:${capsWord(CAPS_B[p.key])}`).join(" ");
  check("CAPS", "account list: every row's CRM keys, rollout all", wantAll,
    list.status === 200 ? PEOPLE.map((p) => `${p.id}:${crmCaps(accts.find((a) => a.id === p.id))}`).join(" ") : `status ${list.status}`);
}
// ROLLOUT (B): released to CRM holders; the gate's capability check answers for the rest.
for (const k of ["ceo", "coo", "se", "bpe2", "boe1", "boe2"]) {
  await refuse("ROLLOUT", `GET clients :: ${k} (rollout all) is answered`, k, "GET", CLIENTS, undefined, "200 -");
}
for (const k of ["om", "tm", "ta"]) {
  await refuse("ROLLOUT", `GET clients :: ${k} holds no CRM key`, k, "GET", CLIENTS, undefined, "403 CAPABILITY_DISABLED");
  await refuse("ROLLOUT", `POST clients :: ${k} holds no CRM key (refused by the gate: coded; the route wrapper would answer code-less)`, k, "POST", CLIENTS, { name: `Harness Nokey Probe ${k}`, clientHandlerAccountId: 3 }, "403 CAPABILITY_DISABLED");
}
await refuse("ROLLOUT", "GET search :: ta holds no CRM key", "ta", "GET", `${SEARCH}${q({ q: "Harness Alpha" })}`, undefined, "403 CAPABILITY_DISABLED");
await refuse("ROLLOUT", "GET client-handlers :: tm holds no CRM key", "tm", "GET", HANDLERS, undefined, "403 CAPABILITY_DISABLED");
// PATCH is a declared crmPipeline write, but gate check 4 runs first: holding NEITHER key is the gate's
// coded answer, not the route wrapper's code-less one.
await refuse("ROLLOUT", "PATCH clients/:id :: om holds no CRM key (the gate, coded)", "om", "PATCH", `${CLIENTS}/${A1 || 1}`, { version: 2, dubai: true }, "403 CAPABILITY_DISABLED");
// COMPANY (B)
{
  const r = await call("se", "GET", CLIENTS);
  const l = Array.isArray(r.json?.clients) ? r.json.clients : [];
  check("COMPANY", "se reads its own company only", `200 companyId=1 has=${T(A1, "A1")},${T(A2, "A2")} foreign=0`,
    A1 && A2 && A3 ? `${r.status} companyId=${r.json?.companyId} has=${[A1, A2].filter((id) => l.some((c) => c.id === id)).join(",")} foreign=${l.filter((c) => c.companyId !== 1).length}` : noClient);
  const r2 = await call("bpe2", "GET", CLIENTS);
  const l2 = Array.isArray(r2.json?.clients) ? r2.json.clients : [];
  check("COMPANY", "bpe2 (company 2) reads company 2 only", `200 companyId=2 has=${T(A3, "A3")} foreign=0`,
    A3 ? `${r2.status} companyId=${r2.json?.companyId} has=${l2.some((c) => c.id === A3) ? A3 : "no"} foreign=${l2.filter((c) => c.companyId !== 2).length}` : noClient);
  const own = await call("se", "GET", `${CLIENTS}${q({ companyId: 1 })}`);
  check("COMPANY", "se naming its own companyId is answered", "200", String(own.status), why(own));
}
await refuse("COMPANY", "se GET clients companyId=2", "se", "GET", `${CLIENTS}${q({ companyId: 2 })}`, undefined, "403 COMPANY_MISMATCH");
await refuse("COMPANY", "se GET search companyId=2", "se", "GET", `${SEARCH}${q({ q: "Harness Cobalt", companyId: 2 })}`, undefined, "403 COMPANY_MISMATCH");
await refuse("COMPANY", "se GET client-handlers companyId=2", "se", "GET", `${HANDLERS}${q({ companyId: 2 })}`, undefined, "403 COMPANY_MISMATCH");
await refuse("COMPANY", "se POST body companyId=2", "se", "POST", CLIENTS, { name: "Harness Mismatch Probe", clientHandlerAccountId: 4, companyId: 2 }, "403 COMPANY_MISMATCH");
const verOf = (id) => { const r = id ? recordById(id) : null; return Number.isInteger(r?.version) ? r.version : 1; };
if (A1) {
  await refuse("COMPANY", "se PATCH its own record naming companyId=2 in the body", "se", "PATCH", `${CLIENTS}/${A1}`, { version: verOf(A1), dubai: true, companyId: 2 }, "403 COMPANY_MISMATCH");
  await refuse("COMPANY", "se PATCH its own record naming companyId=2 in the query", "se", "PATCH", `${CLIENTS}/${A1}${q({ companyId: 2 })}`, { version: verOf(A1), dubai: true }, "403 COMPANY_MISMATCH");
} else for (const w of ["body", "query"]) check("COMPANY", `se PATCH its own record naming companyId=2 in the ${w}`, "403 COMPANY_MISMATCH store=same", noClient);
{
  const other = A3 ? await refuse("COMPANY", "se PATCH a company-2 record: NOT_FOUND, record unchanged", "se", "PATCH", `${CLIENTS}/${A3}`, { version: verOf(A3), name: "Harness Cobalt Hijack" }, "404 NOT_FOUND") : null;
  if (!A3) check("COMPANY", "se PATCH a company-2 record: NOT_FOUND, record unchanged", "404 NOT_FOUND store=same", noClient);
  // PATCH order row 1 before row 2: naming the other company answers COMPANY_MISMATCH even on its record.
  if (A3) await refuse("ORDER", "PATCH: COMPANY_MISMATCH comes before NOT_FOUND (se, a company-2 record, companyId=2)", "se", "PATCH", `${CLIENTS}/${A3}`, { version: verOf(A3), dubai: true, companyId: 2 }, "403 COMPANY_MISMATCH");
  else check("ORDER", "PATCH: COMPANY_MISMATCH comes before NOT_FOUND (se, a company-2 record, companyId=2)", "403 COMPANY_MISMATCH store=same", noClient);
  // Row 2 before row 3: a missing id with no version is NOT_FOUND, not VERSION_REQUIRED.
  await refuse("ORDER", "PATCH: NOT_FOUND comes before VERSION_REQUIRED (id 999999, no version)", "se", "PATCH", `${CLIENTS}/999999`, { name: "Harness Missing Probe" }, "404 NOT_FOUND");
  const missing = await refuse("COMPANY", "se PATCH id 999999 (missing)", "se", "PATCH", `${CLIENTS}/999999`, { version: 1, name: "Harness Missing Probe" }, "404 NOT_FOUND");
  check("COMPANY", "  ...the other company's id and a missing id answer identically", "404 NOT_FOUND | 404 NOT_FOUND | bodies identical",
    other ? `${ans(other)} | ${ans(missing)} | bodies ${JSON.stringify(other.json) === JSON.stringify(missing.json) ? "identical" : "differ"}` : noClient);
  for (const bad of ["abc", "0", "-1", "1.5"]) {
    await refuse("COMPANY", `se PATCH id "${bad}" (not a positive integer)`, "se", "PATCH", `${CLIENTS}/${bad}`, { version: 1, name: "Harness Badid Probe" }, "404 NOT_FOUND");
  }
}
for (const [label, method, url, body] of [
  ["GET clients", "GET", CLIENTS], ["GET search", "GET", `${SEARCH}${q({ q: "Harness Alpha" })}`], ["GET client-handlers", "GET", HANDLERS],
  ["POST clients", "POST", CLIENTS, { name: "Harness Nocompany Probe", clientHandlerAccountId: 3 }],
  ["PATCH clients/:id", "PATCH", `${CLIENTS}/${A1 || 1}`, { version: verOf(A1), dubai: true }],
]) await refuse("COMPANY", `hr_head (no company) ${label}`, "hrh", method, url, body, "403 NO_COMPANY");
if (A3) {
  // A3 was created at version 1 and nothing has edited it: the want is written down, not read off the store.
  const r = await call("admin", "PATCH", `${CLIENTS}/${A3}`, { version: 1, dubai: true });
  check("COMPANY", "admin may address a company-2 record by id", "200 version=2 dubai=true", `${r.status} version=${recordById(A3)?.version} dubai=${recordById(A3)?.dubai}`, why(r));
} else check("COMPANY", "admin may address a company-2 record by id", "200 version=2 dubai=true", noClient);
// DUP / NEAR
if (A1) {
  await refuse("DUP", "exact normalised duplicate ('harness alpha foundry, LLC')", "se", "POST", CLIENTS, { name: "harness alpha foundry, LLC", clientHandlerAccountId: 4 },
    `409 DUPLICATE_CLIENT existingClientId=${A1}`, { extra: (r) => `existingClientId=${r.json?.existingClientId}` });
  await refuse("NEAR", "near name ('Harness Alpha Foundri') without confirmNear", "se", "POST", CLIENTS, { name: "Harness Alpha Foundri", clientHandlerAccountId: 4 },
    `409 NEAR_MATCH crm#${A1}`, { extra: (r) => (Array.isArray(r.json?.candidates) && r.json.candidates.some((c) => c?.source === "crm" && c?.id === A1) ? `crm#${A1}` : `candidates=${cap(JSON.stringify(r.json?.candidates ?? null), 80)}`) });
  await refuse("NEAR", "confirmNear 'true' (a string) is not a confirmation", "se", "POST", CLIENTS, { name: "Harness Alpha Foundri", clientHandlerAccountId: 4, confirmNear: "true" }, "409 NEAR_MATCH");
} else for (const [c, n, w] of [["DUP", "exact normalised duplicate ('harness alpha foundry, LLC')", "409 DUPLICATE_CLIENT existingClientId=<A1> store=same"],
  ["NEAR", "near name ('Harness Alpha Foundri') without confirmNear", "409 NEAR_MATCH crm#<A1> store=same"],
  ["NEAR", "confirmNear 'true' (a string) is not a confirmation", "409 NEAR_MATCH store=same"]]) check(c, n, w, noClient);
const rNF = await create("se", { name: "Harness Alpha Foundri", clientHandlerAccountId: 4, confirmNear: true });
const NF = cid(rNF);
check("NEAR", "near name with confirmNear true is created", "201", String(rNF.status), why(rNF));
const rX2 = await create("bpe2", { name: "Harness Alpha Foundry", clientHandlerAccountId: 5 });
const X2 = cid(rX2);
check("DUP", "the same name in the other company is allowed", "201 companyId=2", `${rX2.status} companyId=${rX2.json?.client?.companyId}`, why(rX2));
{ // §1.5 CRM search results: the caller's company only, exact AND near, by key. A1 is exact; NF is near;
  // X2 has A1's very name but lives in company 2, so it must not appear; A3 is company 2 as well.
  const s = await call("se", "GET", `${SEARCH}${q({ q: "Harness Alpha Foundry" })}`);
  const crm = Array.isArray(s.json?.crm) ? s.json.crm : [];
  const m = (id) => crm.find((x) => x?.id === id)?.match ?? "absent";
  check("COMPANY", "se search: own company's exact and near matches, no other company's record", `200 companyId=1 A1=exact NF=near X2=absent A3=absent`,
    A1 && NF && X2 && A3 ? `${s.status} companyId=${s.json?.companyId} A1=${m(A1)} NF=${m(NF)} X2=${m(X2)} A3=${m(A3)}` : noClient, why(s));
  const b = await call("bpe2", "GET", `${SEARCH}${q({ q: "Harness Alpha Foundry" })}`);
  const bc = Array.isArray(b.json?.crm) ? b.json.crm : [];
  const bm = (id) => bc.find((x) => x?.id === id)?.match ?? "absent";
  check("COMPANY", "bpe2 search: company 2's twin only", `200 companyId=2 X2=exact A1=absent NF=absent`,
    A1 && NF && X2 ? `${b.status} companyId=${b.json?.companyId} X2=${bm(X2)} A1=${bm(A1)} NF=${bm(NF)}` : noClient, why(b));
}
const rD1 = await create("se", { name: "Harness Dune Archive", clientHandlerAccountId: 4 });
const D1 = cid(rD1);
if (D1) {
  const a = await call("se", "PATCH", `${CLIENTS}/${D1}`, { version: 1, archived: true });
  const d = recordById(D1);
  check("ARCHIVE", "PATCH archived true keeps the record, archived", "200 on-disk archived=true version=2", `${a.status} on-disk archived=${d?.archived} version=${d?.version}`, why(a));
  await refuse("DUP", "a duplicate of an ARCHIVED client is refused too", "se", "POST", CLIENTS, { name: "Harness Dune Archive Ltd", clientHandlerAccountId: 4 },
    `409 DUPLICATE_CLIENT existingClientId=${D1}`, { extra: (r) => `existingClientId=${r.json?.existingClientId}` });
  const g = await call("se", "GET", CLIENTS);
  const gi = await call("se", "GET", `${CLIENTS}${q({ includeArchived: 1 })}`);
  const li = Array.isArray(gi.json?.clients) ? gi.json.clients : [];
  check("ARCHIVE", "GET clients leaves the archived client out", "200 absent", `${g.status} ${(g.json?.clients || []).some((c) => c.id === D1) ? "present" : "absent"}`);
  check("ARCHIVE", "GET clients?includeArchived=1 includes it, flagged", "200 present archived=true", `${gi.status} ${li.some((c) => c.id === D1) ? "present" : "absent"} archived=${li.find((c) => c.id === D1)?.archived}`);
  const s = await call("se", "GET", `${SEARCH}${q({ q: "Harness Dune Archive" })}`);
  const hit = (s.json?.crm || []).find((c) => c.id === D1);
  check("ARCHIVE", "search includes the archived client, flagged", "200 exact archived=true", `${s.status} ${hit?.match} archived=${hit?.archived}`);
  // No DELETE route (§1.2): any 4xx is "no such route"; a 2xx or a 5xx is not. Nothing may be written.
  const before = fp();
  const del = await call("se", "DELETE", `${CLIENTS}/${D1}`);
  const after = fp();
  const still = recordById(D1);
  check("ARCHIVE", "DELETE on the client path is refused and removes nothing", "refused present archived=true store=same",
    `${Number(del.status) >= 400 && Number(del.status) < 500 ? "refused" : `answered ${del.status}`} ${still ? "present" : "removed"} archived=${still?.archived} ${fpWord(before, after)}`, why(del));
} else {
  for (const [n, w] of [["PATCH archived true keeps the record, archived", "200 on-disk archived=true version=2"], ["GET clients leaves the archived client out", "200 absent"],
    ["GET clients?includeArchived=1 includes it, flagged", "200 present archived=true"], ["search includes the archived client, flagged", "200 exact archived=true"],
    ["DELETE on the client path is refused and removes nothing", "refused present archived=true store=same"]]) check("ARCHIVE", n, w, noClient);
  check("DUP", "a duplicate of an ARCHIVED client is refused too", "409 DUPLICATE_CLIENT existingClientId=<D1> store=same", noClient);
}
// ODOO
await refuse("ODOO", "unlinked create colliding with an exact Odoo partner", "se", "POST", CLIENTS, { name: "Harness Delta Mills", clientHandlerAccountId: 4 },
  "409 ODOO_CLIENT_EXISTS partners=7001:Harness Delta Mills L.L.C.", { extra: (r) => `partners=${(Array.isArray(r.json?.partners) ? r.json.partners : []).map((p) => `${p?.id}:${p?.name}`).join(",")}` });
const rDM = await create("se", { name: "Harness Delta Mills", clientHandlerAccountId: 4, odooPartnerId: 7001 });
const DM = cid(rDM);
check("ODOO", "link a valid partner: 201 with odooPartnerId", "201 odooPartnerId=7001 stored=7001", `${rDM.status} odooPartnerId=${rDM.json?.client?.odooPartnerId} stored=${DM ? recordById(DM)?.odooPartnerId : "-"}`, why(rDM));
for (const [pid, what, nm] of [[7003, "a person (is_company false)", "Harness Probe Person"], [7004, "an archived company", "Harness Probe Archived"],
  [7002, "another company's partner", "Harness Probe Foreign"], [9001, "the firm's own res.company partner", "Harness Probe Firm"], [7999, "a partner that does not exist", "Harness Probe Missing"]]) {
  await refuse("ODOO", `link ${what} (#${pid})`, "se", "POST", CLIENTS, { name: nm, clientHandlerAccountId: 4, odooPartnerId: pid }, "400 PARTNER_INVALID");
}
if (DM) await refuse("ODOO", "a second link of the same partner", "se", "POST", CLIENTS, { name: "Harness Echo Ventures", clientHandlerAccountId: 4, odooPartnerId: 7001 },
  `409 PARTNER_ALREADY_LINKED existingClientId=${DM}`, { extra: (r) => `existingClientId=${r.json?.existingClientId}` });
else check("ODOO", "a second link of the same partner", "409 PARTNER_ALREADY_LINKED existingClientId=<DM> store=same", noClient);
await refuse("NEAR", "near an Odoo partner ('Harness Nearby Logistic') without confirmNear", "se", "POST", CLIENTS, { name: "Harness Nearby Logistic", clientHandlerAccountId: 4 },
  "409 NEAR_MATCH odoo#7006", { extra: (r) => (Array.isArray(r.json?.candidates) && r.json.candidates.some((c) => c?.source === "odoo" && c?.id === 7006) ? "odoo#7006" : `candidates=${cap(JSON.stringify(r.json?.candidates ?? null), 80)}`) });
{
  const r = await create("se", { name: "Harness Nearby Logistic", clientHandlerAccountId: 4, confirmNear: true });
  check("NEAR", "  ...and with confirmNear true it is created", "201", String(r.status), why(r));
}
{
  // The CRM search's own res.partner search_read: the one issued DURING this request (by sequence mark,
  // never "the last call", which a background job can be) whose domain carries a name ilike.
  const ilikeRe = /\["(?:name|display_name)","(?:=?ilike)","([^"]*)"\]/;
  const searchCall = (mark) => callsSince(mark).find((x) => x.model === "res.partner" && x.method === "search_read" && ilikeRe.test(JSON.stringify(x.domain ?? null)));
  const ilikeValue = (c) => { const m = JSON.stringify(c?.domain ?? null).match(ilikeRe); return m ? m[1].replace(/^%+|%+$/g, "") : null; };
  let mark = mock.seq;
  const s = await call("se", "GET", `${SEARCH}${q({ q: "Harness Delta Mills" })}`);
  const p = (s.json?.odoo?.partners || []).find((x) => x?.id === 7001);
  const c = (s.json?.crm || []).find((x) => x?.id === DM);
  check("ODOO", "search: the linked partner is exact and names its CRM client", `200 available=true p7001=exact/${T(DM, "DM")} crm=exact`,
    DM ? `${s.status} available=${s.json?.odoo?.available} p7001=${p?.match}/${p?.linkedClientId} crm=${c?.match}` : noClient);
  const seen = searchCall(mark);
  const dom = JSON.stringify(seen?.domain ?? null);
  const has = (re) => (re.test(dom) ? "yes" : "no");
  check("ODOO", "search: the res.partner domain filters is_company, company 1 and name", "is_company=yes company=1 name-ilike=harness",
    seen ? `is_company=${has(/\["is_company","=",true\]/)} company=${/\["company_id","(?:=",1|in",\[1\])\]/.test(dom) ? "1" : "no"} name-ilike=${ilikeValue(seen)}` : "no res.partner search_read with a name ilike seen", cap(dom, 140));
  // "name ilike the LONGEST token of the key": the first and the longest token differ here.
  mark = mock.seq;
  const lt = await call("se", "GET", `${SEARCH}${q({ q: "Harness Millstones Delta" })}`);
  const ltCall = searchCall(mark);
  check("ODOO", "search: the name filter is the key's longest token ('millstones', not 'harness')", "200 millstones",
    `${lt.status} ${ltCall ? ilikeValue(ltCall) : "no res.partner search_read with a name ilike seen"}`, cap(JSON.stringify(ltCall?.domain ?? null), 140));
  const z = await call("se", "GET", `${SEARCH}${q({ q: "Harness Zeta" })}`);
  const zp = Array.isArray(z.json?.odoo?.partners) ? z.json.odoo.partners : [];
  const ids = zp.map((x) => x?.id);
  check("ODOO", "search: company-1 client partners in, person/other-company/firm partners out", "200 in=7001,7005,7006 out=none",
    `${z.status} in=${[7001, 7005, 7006].filter((i) => ids.includes(i)).join(",") || "none"} out=${[7002, 7003, 9001, 9002, 9003].filter((i) => ids.includes(i)).join(",") || "none"}`, `returned ${ids.join(",")}`);
  const p7005 = zp.find((x) => x?.id === 7005);
  check("ODOO", "search: an unrelated, unlinked partner is listed with match null and linkedClientId null", "7005 match=null linked=null",
    p7005 ? `7005 match=${p7005.match} linked=${p7005.linkedClientId}` : `7005 absent (status ${z.status})`);
  const nl = await call("se", "GET", `${SEARCH}${q({ q: "Harness Nearby Logistic" })}`);
  const p7006 = (nl.json?.odoo?.partners || []).find((x) => x?.id === 7006);
  check("ODOO", "search: a near partner is classified near", "200 7006=near", `${nl.status} 7006=${p7006?.match ?? "absent"}`);
  // Capped at 50: the mock holds 55 company-1 companies named "Bulkline Trading NN".
  const bl = await call("se", "GET", `${SEARCH}${q({ q: "Bulkline Trading" })}`);
  check("ODOO", "search: Odoo results are capped at 50 (55 match)", "200 partners=50",
    `${bl.status} partners=${Array.isArray(bl.json?.odoo?.partners) ? bl.json.odoo.partners.length : "?"}`);
  // Company 2's search runs against company 2 in Odoo.
  mark = mock.seq;
  const o2 = await call("bpe2", "GET", `${SEARCH}${q({ q: "Harness Orion Traders" })}`);
  const o2Call = searchCall(mark);
  const o2dom = JSON.stringify(o2Call?.domain ?? null);
  check("ODOO", "search by a company-2 account: Odoo filtered to company 2, its partner exact", "200 company=2 7002=exact 7001=absent",
    `${o2.status} company=${/\["company_id","(?:=",2|in",\[2\])\]/.test(o2dom) ? "2" : "no"} 7002=${(o2.json?.odoo?.partners || []).find((x) => x?.id === 7002)?.match ?? "absent"} 7001=${(o2.json?.odoo?.partners || []).some((x) => x?.id === 7001) ? "present" : "absent"}`, cap(o2dom, 140));
  mark = mock.seq;
  const k = await call("se", "GET", `${SEARCH}${q({ q: "Harness Kozman Firm" })}`);
  const mockGave9001 = callsSince(mark).some((x) => x.model === "res.partner" && x.method === "search_read" && Array.isArray(x.returned) && x.returned.includes(9001));
  const kids = (k.json?.odoo?.partners || []).map((x) => x?.id);
  check("ODOO", "search: the firm's own res.company partner is excluded when Odoo returns it", "200 available=true excluded",
    `${k.status} available=${k.json?.odoo?.available} ${!mockGave9001 ? "mock never returned 9001" : kids.includes(9001) ? "included" : "excluded"}`);
  const sh = await call("se", "GET", `${SEARCH}${q({ q: "  Harness Alpha Foundry  " })}`);
  const crm0 = (sh.json?.crm || [])[0];
  const p0 = (sh.json?.odoo?.partners || [])[0];
  check("SHAPE", "search answer shape", "companyId,crm,odoo,query | available,partners | crm:archived,id,match,name",
    `${Object.keys(sh.json || {}).sort().join(",")} | ${Object.keys(sh.json?.odoo || {}).sort().join(",")} | crm:${crm0 ? Object.keys(crm0).sort().join(",") : "none"}`);
  check("SHAPE", "search partner shape", "id,linkedClientId,match,name", p0 ? Object.keys(p0).sort().join(",") : (z.json?.odoo?.partners?.[0] ? Object.keys(z.json.odoo.partners[0]).sort().join(",") : "no partner rows"));
}
await refuse("VALID", "search q of 1 code point", "se", "GET", `${SEARCH}${q({ q: "a" })}`, undefined, "400 QUERY_INVALID");
await refuse("VALID", "search q of 161 code points", "se", "GET", `${SEARCH}${q({ q: "H".repeat(161) })}`, undefined, "400 QUERY_INVALID");
await refuse("VALID", "search without q", "se", "GET", SEARCH, undefined, "400 QUERY_INVALID");
await refuse("VALID", "search q '  ab  ' is trimmed to 2 and answered", "se", "GET", `${SEARCH}${q({ q: "  ab  " })}`, undefined, "200 -");
// CODE POINTS, not UTF-16 units: one astral character is 2 units and 1 code point (refused); 81 of them are
// 162 units and 81 code points (answered). A .length check gets both wrong.
await refuse("VALID", "search q of 1 astral code point (2 UTF-16 units) is refused", "se", "GET", `${SEARCH}${q({ q: "\u{1D538}" })}`, undefined, "400 QUERY_INVALID");
await refuse("VALID", "search q of 81 astral code points (162 UTF-16 units) is answered", "se", "GET", `${SEARCH}${q({ q: "\u{1D538}".repeat(81) })}`, undefined, "200 -");
{ // Odoo down: create refuses with nothing written; search still answers from the CRM.
  await setPartnerDown(true);
  await refuse("ODOO", "create while res.partner errors", "se", "POST", CLIENTS, { name: "Harness Foxtrot Rigging", clientHandlerAccountId: 4 }, "503 ODOO_UNAVAILABLE");
  const s = await call("se", "GET", `${SEARCH}${q({ q: "Harness Alpha Foundry" })}`);
  // (The first pass wanted A2's id here while reading A1's: the row could not pass on a correct server.)
  check("ODOO", "search while res.partner errors: odoo unavailable, CRM results still there", `200 available=false partners=0 crm-has=${T(A1, "A1")}`,
    A1 ? `${s.status} available=${s.json?.odoo?.available} partners=${Array.isArray(s.json?.odoo?.partners) ? s.json.odoo.partners.length : "?"} crm-has=${(s.json?.crm || []).some((c) => c.id === A1) ? A1 : "no"}` : noClient);
  await setPartnerDown(false);
}
// HANDLER
for (const [hid, what] of [[5, "another company's CRM holder"], [7, "a company account with no CRM key"], [8, "the Tax Manager"], [13, "an invited (inactive) CRM holder"],
  ["abc", "a non-integer"], [4.5, "a fraction"], [1, "the Administrator (no company)"], [10, "the company-less legacy hr_head"], [999, "no such account"], [16, "a client portal account"], [undefined, "missing"]]) {
  await refuse("HANDLER", `handler ${what} (${JSON.stringify(hid)})`, "se", "POST", CLIENTS, { name: "Harness Handler Probe", clientHandlerAccountId: hid }, "400 HANDLER_INVALID");
}
{
  const r = await create("se", { name: "Harness Gamma Pipeline", clientHandlerAccountId: 11 });
  check("HANDLER", "the pipeline-only account IS an eligible handler", "201 handler=11", `${r.status} handler=${r.json?.client?.clientHandlerAccountId}`, why(r));
  const l1 = await call("se", "GET", HANDLERS);
  check("HANDLER", "company-1 handler list (fixed)", handlerList(HANDLERS_C1), Array.isArray(l1.json?.handlers) ? l1.json.handlers.map((x) => `${x.id}:${x.name}`).join(" | ") : `status ${l1.status}`);
  check("SHAPE", "client-handlers answer shape", "companyId=1 keys=companyId,handlers item=id,name", `companyId=${l1.json?.companyId} keys=${Object.keys(l1.json || {}).sort().join(",")} item=${l1.json?.handlers?.[0] ? Object.keys(l1.json.handlers[0]).sort().join(",") : "none"}`);
  const l2 = await call("bpe2", "GET", HANDLERS);
  check("HANDLER", "company-2 handler list (fixed)", handlerList(HANDLERS_C2), Array.isArray(l2.json?.handlers) ? l2.json.handlers.map((x) => `${x.id}:${x.name}`).join(" | ") : `status ${l2.status}`);
  if (A1) await refuse("HANDLER", "PATCH to another company's handler", "se", "PATCH", `${CLIENTS}/${A1}`, { version: verOf(A1), clientHandlerAccountId: 5 }, "400 HANDLER_INVALID");
  else check("HANDLER", "PATCH to another company's handler", "400 HANDLER_INVALID store=same", noClient);
}
// ORDER — §1.5 create: "The checks run in this order; the first failure answers". Each body trips two
// adjacent checks and wants the earlier one. (A1 = "Harness Alpha Foundry", DM links partner 7001.)
{
  const ORDER_ROWS = [
    ["name before dubai", { name: "", dubai: "yes", clientHandlerAccountId: 4 }, "400 NAME_INVALID"],
    ["dubai before handler", { name: "Harness Order Probe", dubai: "yes", clientHandlerAccountId: 5 }, "400 FIELD_INVALID"],
    ["handler before the CRM duplicate", { name: "Harness Alpha Foundry", clientHandlerAccountId: 5 }, "400 HANDLER_INVALID"],
    ["CRM duplicate before the partner check", { name: "Harness Alpha Foundry", clientHandlerAccountId: 4, odooPartnerId: 7003 }, `409 DUPLICATE_CLIENT`, A1],
    ["partner check before the near check", { name: "Harness Alpha Foundr", clientHandlerAccountId: 4, odooPartnerId: 7003 }, "400 PARTNER_INVALID", A1],
    ["already-linked before the near check", { name: "Harness Alpha Foundr", clientHandlerAccountId: 4, odooPartnerId: 7001 }, "409 PARTNER_ALREADY_LINKED", A1 && DM],
  ];
  for (const [n, b, w, dep = true] of ORDER_ROWS) {
    if (dep) await refuse("ORDER", `create: ${n}`, "se", "POST", CLIENTS, b, w);
    else check("ORDER", `create: ${n}`, `${w} store=same`, noClient);
  }
  // The session-name check is LAST: a nameless account with an invalid name is refused for the name.
  await refuse("ORDER", "create: the name check before the session-actor check (nameless account, empty name)", "nameless", "POST", CLIENTS,
    { name: "", clientHandlerAccountId: 5 }, "400 NAME_INVALID");
}
// SWITCH — the two keys are separately switchable.
await refuse("SWITCH", "pipeline-only: GET clients (the Clients tab needs crmFull)", "pipe", "GET", CLIENTS, undefined, "403 CAPABILITY_DISABLED");
await refuse("SWITCH", "pipeline-only: GET search", "pipe", "GET", `${SEARCH}${q({ q: "Harness Beacon" })}`, undefined, "200 -");
await refuse("SWITCH", "pipeline-only: GET client-handlers", "pipe", "GET", HANDLERS, undefined, "200 -");
const rPM = await create("pipe", { name: "Harness Pipeline Made", clientHandlerAccountId: 11 });
const PM = cid(rPM);
check("SWITCH", "pipeline-only: create", "201", String(rPM.status), why(rPM));
if (PM) { const r = await call("pipe", "PATCH", `${CLIENTS}/${PM}`, { version: 1, dubai: true }); check("SWITCH", "pipeline-only: PATCH", "200 version=2", `${r.status} version=${recordById(PM)?.version}`, why(r)); }
else check("SWITCH", "pipeline-only: PATCH", "200", noClient);
await refuse("SWITCH", "full-only (deny crmPipeline): GET clients", "full", "GET", CLIENTS, undefined, "200 -");
// §1.9, clarified before code: the shared ROUTE_AUTHORITY wrapper answers 403 { error } with NO code, and its
// error is CRM_ERRORS.CAPABILITY_DISABLED. The first pass graded the status alone.
const wrapperWord = (r) => (!CRM_ERRORS ? "CRM_ERRORS absent" : r.json?.error === CRM_ERRORS.CAPABILITY_DISABLED ? "CRM_ERRORS.CAPABILITY_DISABLED" : cap(JSON.stringify(r.json?.error ?? null), 60));
await refuse("SWITCH", "full-only: create refused by the declared crmPipeline wrapper (403, no code)", "full", "POST", CLIENTS, { name: "Harness Full Attempt", clientHandlerAccountId: 12 },
  "403 -", { wantExtra: "error=CRM_ERRORS.CAPABILITY_DISABLED", extra: (r) => `error=${wrapperWord(r)}` });
await refuse("SWITCH", "full-only: PATCH refused by the declared crmPipeline wrapper (403, no code)", "full", "PATCH", `${CLIENTS}/${A1 || 1}`, { version: verOf(A1), dubai: true },
  "403 -", { wantExtra: "error=CRM_ERRORS.CAPABILITY_DISABLED", extra: (r) => `error=${wrapperWord(r)}` });
// The search and handler routes are crmPipeline routes. The contract names one capability refusal code for a
// CRM route (CAPABILITY_DISABLED), and every CRM error answer carries a code from CRM_ERRORS, so a crmFull-only
// caller is graded on that code — the bare status would pass on the base's staff-scope 403 (SCOPE_FORBIDDEN).
await refuse("SWITCH", "full-only: GET search (crmPipeline)", "full", "GET", `${SEARCH}${q({ q: "Harness Beacon" })}`, undefined, "403 CAPABILITY_DISABLED");
await refuse("SWITCH", "full-only: GET client-handlers (crmPipeline)", "full", "GET", HANDLERS, undefined, "403 CAPABILITY_DISABLED");
// VERSION — on a client made for it. The refusals first (each must leave the record as it was), then the edits.
const rV = await create("se", { name: "Harness Vector Station", clientHandlerAccountId: 4 });
const V = cid(rV);
{
  const P = `${CLIENTS}/${T(V, "V")}`;
  const cur = (r) => `currentVersion=${r.json?.currentVersion}`;
  const exist = (r) => `existingClientId=${r.json?.existingClientId}`;
  const REFUSALS = [
    ["stale version", { version: 5, name: "Harness Vector Station Two" }, "409 VERSION_CONFLICT currentVersion=1", { extra: cur }],
    ["missing version", { name: "Harness Vector Station Two" }, "400 VERSION_REQUIRED"],
    ["version as a string", { version: "1", name: "Harness Vector Station Two" }, "400 VERSION_REQUIRED"],
    ["no editable field", { version: 1 }, "400 NO_CHANGES"],
    ["odooPartnerId is not editable (with an editable field present)", { version: 1, dubai: true, odooPartnerId: 7005 }, "400 FIELD_NOT_EDITABLE"],
    ["archived must be a boolean (code not named by the contract)", { version: 1, archived: "yes" }, "400", { statusOnly: true }],
    ["a new name gets the name validation", { version: 1, name: "" }, "400 NAME_INVALID"],
    ["a new name gets the duplicate check", { version: 1, name: "Harness Alpha Foundry" }, `409 DUPLICATE_CLIENT existingClientId=${T(A1, "A1")}`, { extra: exist }],
    // "the same CRM duplicate AND NEAR checks": 'harness alpha foundrie' is near A1 (and NF).
    ["a new name gets the near check", { version: 1, name: "Harness Alpha Foundrie" }, `409 NEAR_MATCH crm#${T(A1, "A1")}`,
      { extra: (r) => (Array.isArray(r.json?.candidates) && r.json.candidates.some((c) => c?.source === "crm" && c?.id === A1) ? `crm#${A1}` : `candidates=${cap(JSON.stringify(r.json?.candidates ?? null), 80)}`) }],
  ];
  for (const [n, b, w, o] of REFUSALS) {
    if (V) await refuse("VERSION", n, "se", "PATCH", P, b, w, o || {});
    else check("VERSION", n, `${w} store=same`, noClient);
  }
  // PATCH order (§1.5, clarified before code): VERSION_REQUIRED < VERSION_CONFLICT < FIELD_NOT_EDITABLE < NO_CHANGES.
  const PATCH_ORDER = [
    ["PATCH: VERSION_CONFLICT comes before FIELD_NOT_EDITABLE", { version: 5, dubai: true, odooPartnerId: 7005 }, "409 VERSION_CONFLICT currentVersion=1", { extra: cur }],
    ["PATCH: VERSION_CONFLICT comes before NO_CHANGES", { version: 5 }, "409 VERSION_CONFLICT currentVersion=1", { extra: cur }],
    ["PATCH: FIELD_NOT_EDITABLE comes before NO_CHANGES (odooPartnerId alone)", { version: 1, odooPartnerId: 7005 }, "400 FIELD_NOT_EDITABLE"],
    ["PATCH: VERSION_REQUIRED comes before NO_CHANGES (an empty body)", {}, "400 VERSION_REQUIRED"],
  ];
  for (const [n, b, w, o] of PATCH_ORDER) {
    if (V) await refuse("ORDER", n, "se", "PATCH", P, b, w, o || {});
    else check("ORDER", n, `${w} store=same`, noClient);
  }
  const self = V ? await call("se", "PATCH", P, { version: 1, name: "Harness Vector Station, LLC" }) : null;
  check("VERSION", "a new name with the SAME key is not a duplicate of itself", "200 version=2", self ? `${self.status} version=${self.json?.client?.version}` : noClient, self ? why(self) : "");
  const ok = V ? await call("se", "PATCH", P, { version: 2, name: "Harness Vector Station Two" }) : null;
  const d = V ? recordById(V) : null;
  check("VERSION", "correct version: 200, version+1, stored", "200 version=3 stored=3 name=Harness Vector Station Two nameKey=harness vector station two updatedBy=4 updatedAt=iso",
    ok ? `${ok.status} version=${ok.json?.client?.version} stored=${d?.version} name=${d?.name} nameKey=${d?.nameKey} updatedBy=${d?.updatedByAccountId} updatedAt=${isoWord(d?.updatedAt)}` : noClient, ok ? why(ok) : "");
  check("SHAPE", "PATCH answers the contract's client shape", CLIENT_KEYS, ok?.json?.client ? Object.keys(ok.json.client).sort().join(",") : (ok ? `status ${ok.status}` : noClient));
  const e = V ? (await eventually(() => auditEntries().filter((x) => x?.category === "crm" && x?.message === `updated CRM client #${V}`), (l) => l.length >= 2)).slice(-1)[0] : null;
  check("AUDIT", "PATCH writes 'updated CRM client #<id>' with changed:[name]", `actor=${BY.se.name} actorAccountId=4 recordId=${T(V, "V")} companyId=1 changed=name`,
    V ? (e ? `actor=${e.actor} actorAccountId=${e.actorAccountId} recordId=${e.facts?.recordId} companyId=${e.facts?.companyId} changed=${[].concat(e.facts?.changed ?? []).join(",")}` : "no entry") : noClient);
  if (V) await refuse("VERSION", "stale after a successful edit", "se", "PATCH", P, { version: 2, dubai: true }, "409 VERSION_CONFLICT currentVersion=3", { extra: cur });
  else check("VERSION", "stale after a successful edit", "409 VERSION_CONFLICT currentVersion=3 store=same", noClient);
  // RACE — one version, two writers, each a real change: exactly one wins. (The first pass had the second
  // writer set dubai to the value it already held, which a presence-vs-change reading could turn into
  // NO_CHANGES and read as a race defect.)
  const pair = V ? await Promise.all([call("se", "PATCH", P, { version: 3, dubai: true }), call("se", "PATCH", P, { version: 3, name: "Harness Vector Station Three" })]) : null;
  check("RACE", "two PATCHes on one version: one 200, one VERSION_CONFLICT, stored version 4", "200 -,409 VERSION_CONFLICT stored=4",
    pair ? `${pair.map(ans).sort().join(",")} stored=${recordById(V)?.version}` : noClient);
}
{ // A PATCH to a near name is allowed with confirmNear === true, on a client made for it.
  const rP = await create("se", { name: "Harness Papa Rename", clientHandlerAccountId: 4 });
  const PR = cid(rP);
  const r = PR ? await call("se", "PATCH", `${CLIENTS}/${PR}`, { version: 1, name: "Harness Alpha Foundrie", confirmNear: true }) : null;
  check("NEAR", "PATCH to a near name with confirmNear true: 200, renamed", "200 version=2 name=Harness Alpha Foundrie",
    r ? `${r.status} version=${recordById(PR)?.version} name=${recordById(PR)?.name}` : noClient, r ? why(r) : "");
}
{
  const [x, y] = await Promise.all([create("se", { name: "Harness Juliet Race", clientHandlerAccountId: 4 }), create("se", { name: "Harness Juliet Race", clientHandlerAccountId: 4 })]);
  check("RACE", "two creates of one new name: one 201, one DUPLICATE_CLIENT, one record", "201 -,409 DUPLICATE_CLIENT records=1",
    `${[ans(x), ans(y)].sort().join(",")} records=${records().filter((r) => r?.name === "Harness Juliet Race").length}`);
  // Id allocation in the same synchronous section: two concurrent creates of unrelated names get two
  // different ids, and the mark moves by exactly two.
  const hw0 = seqHigh();
  const [u, v] = await Promise.all([create("se", { name: "Harness Quebec Mills", clientHandlerAccountId: 4 }), create("se", { name: "Harness Romeo Yards", clientHandlerAccountId: 4 })]);
  const ids = [cid(u), cid(v)];
  check("RACE", "two concurrent creates of different names: two 201s, two ids, highWater +2", "201,201 distinct highWater+2",
    `${u.status},${v.status} ${ids[0] && ids[1] && ids[0] !== ids[1] ? "distinct" : `ids=${ids.join("/")}`} ${Number.isInteger(hw0) && seqHigh() === hw0 + 2 ? "highWater+2" : `highWater ${hw0}->${seqHigh()}`}`);
}
// VALID
const L160 = `Harness Longform ${"\u{1D538}".repeat(143)}`;   // 160 code points, 303 UTF-16 units
const L161 = `${L160}\u{1D538}`;
for (const [what, b, want] of [
  ["empty name", { name: "" }, "400 NAME_INVALID"], ["blank name", { name: "   " }, "400 NAME_INVALID"], ["161-code-point name", { name: L161 }, "400 NAME_INVALID"],
  ["name with a newline", { name: "Harness Line\nBreak" }, "400 NAME_INVALID"], ["name with a tab", { name: "Harness Tab\tStop" }, "400 NAME_INVALID"],
  ["name not a string", { name: 12345 }, "400 NAME_INVALID"], ["name missing", {}, "400 NAME_INVALID"],
  ["dubai 'yes'", { name: "Harness Dubai Probe", dubai: "yes" }, "400 FIELD_INVALID"], ["dubai 1", { name: "Harness Dubai Probe", dubai: 1 }, "400 FIELD_INVALID"],
]) await refuse("VALID", what, "se", "POST", CLIENTS, { clientHandlerAccountId: 4, ...b }, want);
{
  const r = await create("se", { name: L160, clientHandlerAccountId: 4 });
  const id = cid(r);
  check("VALID", "a 160-code-point name is accepted and stored whole", "201 stored=160", `${r.status} stored=${id ? [...String(recordById(id)?.name ?? "")].length : "-"}`, why(r));
  const t = await create("se", { name: "Harness Dubai Real", clientHandlerAccountId: 4, dubai: true });
  check("VALID", "dubai true is accepted", "201 dubai=true", `${t.status} dubai=${t.json?.client?.dubai}`, why(t));
  // "1-160 code points AFTER TRIMMING": 160 code points inside two spaces (162 raw) is accepted.
  const W160 = `Harness Wideform ${"\u{1D538}".repeat(143)}`;
  const w = await create("se", { name: ` ${W160} `, clientHandlerAccountId: 4 });
  check("VALID", "160 code points plus surrounding spaces is accepted (the bound is after trimming)", "201", String(w.status), why(w));
}
await refuse("AUDIT", "a session account without a name cannot write (no body fallback)", "nameless", "POST", CLIENTS,
  { name: "Harness Nameless Attempt", clientHandlerAccountId: 5, actorName: "Harness Impostor" }, "403 SESSION_ACTOR_REQUIRED");
// NOTIFY (rollout all). dedupeKey is crm:client:<id>:handler:<handlerId>:v<version> (§1.5, clarified before
// code; the first pass looked for the key WITHOUT the version and so could not pass on a correct server).
// Rows for one client are found by the key's client prefix, so a wrong suffix still shows up as a row.
{
  const forClient = (id) => crmNotifs().filter((x) => String(x.dedupeKey || "").startsWith(`crm:client:${id}:`));
  const msg = (name) => `You are the Client Handler for ${name}.`;
  const r = await create("se", { name: "Harness Hotel Partners", clientHandlerAccountId: 3 });
  const id = cid(r);
  const n = id ? await eventually(() => forClient(id), (l) => l.length > 0) : [];
  check("NOTIFY", "create with another handler notifies that handler", `1 row type=crm_client_handler target=3 message=${msg("Harness Hotel Partners")} key=crm:client:${T(id, "id")}:handler:3:v1`,
    id ? `${n.length} row type=${n[0]?.type} target=${n[0]?.targetAccountId} message=${n[0]?.message} key=${n[0]?.dedupeKey}` : noClient);
  const before = crmNotifs().length;
  const s = await create("se", { name: "Harness India Self", clientHandlerAccountId: 4 });
  const sid = cid(s);
  await settle();
  check("NOTIFY", "no row when the handler is the caller (create)", "201 +0 rows", sid ? `${s.status} +${crmNotifs().length - before} rows` : noClient);
  if (id) {
    const p = await call("se", "PATCH", `${CLIENTS}/${id}`, { version: 1, clientHandlerAccountId: 6 });
    const m = await eventually(() => forClient(id).filter((x) => Number(x.targetAccountId) === 6), (l) => l.length > 0);
    check("NOTIFY", "PATCH to a new handler notifies the new handler", `200 1 row type=crm_client_handler target=6 message=${msg("Harness Hotel Partners")}`,
      `${p.status} ${m.length} row type=${m[0]?.type} target=${m[0]?.targetAccountId} message=${m[0]?.message}`, why(p));
    // <version> read as the client's version after the write, as on create (version 1 there).
    check("NOTIFY", "  ...its dedupeKey carries the handler and the new version", `crm:client:${id}:handler:6:v2`, m[0]?.dedupeKey ?? "no row");
    // "handing a client back to an earlier handler notifies them again" — the reason the version is in the key.
    const back = await call("se", "PATCH", `${CLIENTS}/${id}`, { version: 2, clientHandlerAccountId: 3 });
    const again = await eventually(() => forClient(id).filter((x) => Number(x.targetAccountId) === 3), (l) => l.length >= 2);
    check("NOTIFY", "handing the client back to the earlier handler notifies them again", "200 2 rows for handler 3", `${back.status} ${again.length} rows for handler 3`, why(back));
    const b2 = crmNotifs().length;
    const self = await call("se", "PATCH", `${CLIENTS}/${id}`, { version: 3, clientHandlerAccountId: 4 });
    await settle();
    check("NOTIFY", "no row when the new handler is the caller (PATCH)", "200 +0 rows", `${self.status} +${crmNotifs().length - b2} rows`, why(self));
  } else for (const [n2, w] of [["PATCH to a new handler notifies the new handler", `200 1 row type=crm_client_handler target=6 message=${msg("Harness Hotel Partners")}`],
    ["  ...its dedupeKey carries the handler and the new version", "crm:client:<id>:handler:6:v2"], ["handing the client back to the earlier handler notifies them again", "200 2 rows for handler 3"],
    ["no row when the new handler is the caller (PATCH)", "200 +0 rows"]]) check("NOTIFY", n2, w, noClient);
  check("NOTIFY", "the rollout-admin creates are still unnotified", "0",
    A1 && A2 && A3 ? String(crmNotifs().filter((x) => [A1, A2, A3].some((i) => String(x.dedupeKey || "").startsWith(`crm:client:${i}:`))).length) : noClient);
  // "A failure to notify never undoes the create": the tray file is made unwritable (a directory stands in
  // its place), a create that would notify is sent, and the record must be written anyway. Restored after.
  const saved = readBytes(NOTIFS);
  try { fs.rmSync(NOTIFS, { force: true }); fs.mkdirSync(NOTIFS); } catch {}
  const f = await create("se", { name: "Harness Kilo Unnotified", clientHandlerAccountId: 3 });
  const fid = cid(f);
  try { fs.rmSync(NOTIFS, { recursive: true, force: true }); if (saved) fs.writeFileSync(NOTIFS, saved); } catch {}
  check("NOTIFY", "a notification that cannot be saved does not undo the create", "201 on-disk audited",
    `${f.status} ${fid && recordById(fid) ? "on-disk" : "not-on-disk"} ${fid && auditEntries().some((x) => x?.category === "crm" && x?.facts?.recordId === fid) ? "audited" : "not-audited"}`, why(f));
}
// SHAPE of the list: sorted by name, every entry the contract's client shape
{
  const r = await call("se", "GET", `${CLIENTS}${q({ includeArchived: 1 })}`);
  const l = Array.isArray(r.json?.clients) ? r.json.clients : null;
  const names = (l || []).map((c) => String(c.name));
  const sortedLocale = [...names].sort((a, b) => a.localeCompare(b)); const sortedCode = [...names].sort();
  check("SHAPE", "GET clients answers { companyId, clients }", "clients,companyId companyId=1", r.json && typeof r.json === "object" ? `${Object.keys(r.json).sort().join(",")} companyId=${r.json.companyId}` : `status ${r.status}`);
  check("SHAPE", "GET clients is sorted by name", "200 sorted n>=10", l ? `${r.status} ${JSON.stringify(names) === JSON.stringify(sortedLocale) || JSON.stringify(names) === JSON.stringify(sortedCode) ? "sorted" : "unsorted"} n>=10`.replace("n>=10", names.length >= 10 ? "n>=10" : `n=${names.length}`) : `status ${r.status}`);
  check("SHAPE", "every listed client has exactly the contract's keys", "all", l ? (l.every((c) => Object.keys(c).sort().join(",") === CLIENT_KEYS) ? (l.length ? "all" : "empty") : "not all") : `status ${r.status}`);
  check("SHAPE", "every listed client is a prospect in round 1a", "all", l ? (l.length && l.every((c) => c.status === "prospect") ? "all" : l.length ? "not all" : "empty") : `status ${r.status}`);
}
rolesUnedited("after every CRM write of phase B");
// SEQUENCE (A+B): the ids issued are exactly 1..N; the mark equals the highest id. Compared as a SORTED set:
// concurrent creates answer in either order, and "in the order the answers arrived" would be flaky.
{
  const ids = created.map((c) => c.id).sort((a, b) => a - b);
  const want = ids.map((_, i) => i + 1).join(",");
  check("SEQUENCE", "ids issued so far are exactly 1..N (refusals consume none)", created.length ? want : "1..N", created.length ? ids.join(",") : noClient);
  const off = created.filter((c) => c.seqBefore !== "absent" && c.seqBefore !== c.id - 1 && c.phase !== "B-race");
  check("SEQUENCE", "crm-sequence.json highWater equals the highest issued id", created.length ? String(maxCreated()) : "<highest issued id>", created.length ? String(seqHigh()) : noClient,
    off.length ? `ids not one past the mark they found: ${off.map((c) => `${c.id}<-${c.seqBefore}`).join(" ")}` : "");
}
// From the 201 answers, not from the store the boot line reports on.
const TOTAL_B = created.length; const HIGH_B = maxCreated();

// ══ PHASE C — the highest record removed by hand; its id is never reissued ════════════════════════
PHASE = "C";
await stop();
let removedId = null;
{
  const list = records();
  if (list.length) {
    removedId = list.reduce((m, r) => Math.max(m, Number(r?.id) || 0), 0);
    fs.writeFileSync(REC, JSON.stringify(list.filter((r) => r?.id !== removedId), null, 2));
  }
}
h = await boot("C", { ...PAIR, CRM_ROLLOUT: "all" }, { mayCrash: true });
if (h?.crashed) {
  check("BOOT", "a hand-removed record: the server keeps running", "running", `exited ${h.exitCode}`);
  check("SEQUENCE", "the next id is highWater+1, not max(surviving)+1", "201 id=<h+1> (removed <h> not reissued)", `server exited ${h.exitCode} at boot`);
} else {
  await waitLog(h, /\[crm\] store=/);
  check("BOOT", "store line after a hand removal: fewer records, same highWater", removedId ? `[crm] store=ready records=${TOTAL_B - 1} highWater=${HIGH_B}` : "[crm] store=ready records=<n-1> highWater=<h>",
    removedId ? storeLine(h) : "setup: no records to remove");
  const r = await create("admin", { companyId: 1, name: "Harness Kilo Restart", clientHandlerAccountId: 3 });
  check("SEQUENCE", "the next id is highWater+1, not max(surviving)+1", removedId ? `201 id=${HIGH_B + 1} (removed ${removedId} not reissued)` : "201 id=<h+1> (removed <h> not reissued)",
    removedId ? `${r.status} id=${r.json?.client?.id} (removed ${removedId} ${recordById(removedId) ? "present" : "not reissued"})` : "setup: no records to remove", why(r));
}

// ══ PHASE D — a malformed records file: every CRM route 503, the file never written ═══════════════
PHASE = "D";
await stop();
const GOOD = readBytes(REC);
const synth = (id, name, extra = {}) => ({ kind: "client", id, companyId: 1, name, nameKey: name.toLowerCase(), dubai: false, clientHandlerAccountId: 3,
  odooPartnerId: null, archived: false, version: 1, createdAt: created0, createdByAccountId: 1, updatedAt: created0, updatedByAccountId: 1, ...extra });
const VARIANTS = [
  ["unparseable", Buffer.from('[{"kind":"client","id":1, "name": "Harness Broken', "utf8")],
  ["not an array", Buffer.from(JSON.stringify({ kind: "client", id: 1, name: "Harness Object Store" }), "utf8")],
  ["a duplicate id", Buffer.from(JSON.stringify([synth(1, "Harness Dup One"), synth(1, "Harness Dup Two")], null, 2), "utf8")],
  ["a record failing the shape (dubai 'yes')", Buffer.from(JSON.stringify([synth(1, "Harness Shape One"), synth(2, "Harness Shape Two", { dubai: "yes" })], null, 2), "utf8")],
];
let omRowDone = false;
// Earlier CRM backups are moved aside before each boot, so "the one new backup" cannot be confused with a
// previous variant's file of the same second-resolution name.
const CRM_BACKUP_RE = /^crm-records\.pre-malformed\..+\.json$/;
const crmBackups = () => (fs.existsSync(BACKUPS) ? fs.readdirSync(BACKUPS) : []).filter((f) => CRM_BACKUP_RE.test(f));
function setCrmBackupsAside() {
  const aside = path.join(SCRATCH, "crm-backups-seen");
  fs.mkdirSync(aside, { recursive: true });
  for (const f of crmBackups()) fs.renameSync(path.join(BACKUPS, f), path.join(aside, `${Date.now()}-${f}`));
}
for (const [what, bytes] of VARIANTS) {
  fs.writeFileSync(REC, bytes);
  setCrmBackupsAside();
  const backupsBefore = new Set(fs.existsSync(BACKUPS) ? fs.readdirSync(BACKUPS) : []);
  const hb = await boot(`D ${what}`, { ...PAIR, CRM_ROLLOUT: "all" }, { mayCrash: true });
  if (hb?.crashed) {
    check("MALFORMED", `${what}: the server keeps running`, "running", `exited ${hb.exitCode}: ${cap(hb.logs.split(/\r?\n/).filter(Boolean).slice(-1)[0] || "", 120)}`);
    continue;
  }
  await waitLog(hb, /\[crm\] store=/);
  check("MALFORMED", `${what}: boot line`, "unavailable CRM_STORE_UNAVAILABLE", storeCode(hb));
  let any503 = false; let message = null;
  for (const [label, who, method, url, body] of [
    ["admin GET clients", "admin", "GET", `${CLIENTS}${q({ companyId: 1 })}`], ["admin GET search", "admin", "GET", `${SEARCH}${q({ q: "Harness Alpha", companyId: 1 })}`],
    ["admin GET client-handlers", "admin", "GET", `${HANDLERS}${q({ companyId: 1 })}`],
    ["admin POST clients", "admin", "POST", CLIENTS, { companyId: 1, name: "Harness Malformed Probe", clientHandlerAccountId: 3 }],
    ["admin PATCH clients/1", "admin", "PATCH", `${CLIENTS}/1`, { version: 1, dubai: true }], ["se GET clients", "se", "GET", CLIENTS],
  ]) {
    const r = await refuse("MALFORMED", `${what}: ${label}`, who, method, url, body, "503 CRM_STORE_UNAVAILABLE");
    if (r.status === 503 && r.json?.code === "CRM_STORE_UNAVAILABLE") { any503 = true; message = message ?? r.json.error; }
  }
  if (!omRowDone) { omRowDone = true; await refuse("MALFORMED", `${what}: a non-CRM account is refused by capability before the store`, "om", "GET", CLIENTS, undefined, "403 CAPABILITY_DISABLED"); }
  const fresh = (fs.existsSync(BACKUPS) ? fs.readdirSync(BACKUPS) : []).filter((f) => !backupsBefore.has(f) && /^crm-records\.pre-malformed\..+\.json$/.test(f));
  const same = fresh.length === 1 && Buffer.compare(readBytes(path.join(BACKUPS, fresh[0])) || Buffer.alloc(0), bytes) === 0;
  check("MALFORMED", `${what}: one backup, byte-identical, in backups/`, "1 identical", `${fresh.length} ${fresh.length === 1 ? (same ? "identical" : "differs") : "-"}`, fresh.join(" "));
  check("MALFORMED", `${what}: the 503 message names the backup`, fresh.length === 1 ? MALFORMED_MESSAGE(fresh[0]) : "a message naming the one backup",
    message === null ? "no CRM_STORE_UNAVAILABLE answer" : message);
  const untouched = Buffer.compare(readBytes(REC) || Buffer.alloc(0), bytes) === 0;
  check("MALFORMED", `${what}: crm-records.json byte-identical after the requests`, "identical",
    any503 ? (untouched ? "identical" : "rewritten") : `not exercised: no route reported CRM_STORE_UNAVAILABLE (file ${untouched ? "identical" : "rewritten"})`);
  const me = await call("admin", "GET", "/integrations/odoo/me");
  const sv = await call("admin", "GET", "/integrations/odoo/services");
  check("MALFORMED", `${what}: the rest of the dashboard answers (/me, /services)`, "200 200", `${me.status} ${sv.status}`, "control: true at base");
  await stop();
}
if (GOOD) fs.writeFileSync(REC, GOOD); else { try { fs.rmSync(REC); } catch {} }

// ══ PHASE E — the sequence file: absent, malformed, records replaced; repaired; behind ═══════════
PHASE = "E";
setCrmBackupsAside();   // phase E's own backups, if any, are the only ones counted below
// The highest record is removed by hand AGAIN, so the highest issued id lives in the `crm` ledger only:
// CRM_SEQUENCE_INIT=1 can reach it through facts.recordId and through nothing else.
{
  const list = records();
  if (list.length) { const top = list.reduce((m, r) => Math.max(m, Number(r?.id) || 0), 0); fs.writeFileSync(REC, JSON.stringify(list.filter((r) => r?.id !== top), null, 2)); }
}
const haveRecords = records().length > 0;
const pre = haveRecords ? "" : "setup: no records on disk — ";
// §1.2 row 2: "absent or malformed, OTHERWISE" (records exist, or a `crm` ledger entry does) → unavailable,
// and the sequence file is not touched without CRM_SEQUENCE_INIT=1.
async function seqUnavailableStep(tag, desc, prefix) {
  const seqBefore = readBytes(SEQ);
  const he = await boot(`E ${tag}`, { ...PAIR, CRM_ROLLOUT: "all" }, { mayCrash: true });
  if (he?.crashed) { check("SEQUENCE", `${desc}: the server keeps running`, "running", `exited ${he.exitCode}`); return; }
  await waitLog(he, /\[crm\] store=/);
  check("SEQUENCE", `${desc}: boot line`, "unavailable CRM_SEQUENCE_UNAVAILABLE", prefix + storeCode(he));
  const g = await refuse("SEQUENCE", `${desc}: admin GET clients`, "admin", "GET", `${CLIENTS}${q({ companyId: 1 })}`, undefined, "503 CRM_SEQUENCE_UNAVAILABLE");
  await refuse("SEQUENCE", `${desc}: admin POST clients`, "admin", "POST", CLIENTS, { companyId: 1, name: "Harness Seqless Probe", clientHandlerAccountId: 3 }, "503 CRM_SEQUENCE_UNAVAILABLE");
  const now = readBytes(SEQ);
  check("SEQUENCE", `${desc}: the sequence file is left as it was without CRM_SEQUENCE_INIT`, seqBefore ? "identical" : "absent",
    g.status !== 503 ? `not exercised (GET answered ${g.status})` : seqBefore ? (now && Buffer.compare(now, seqBefore) === 0 ? "identical" : "rewritten") : (now ? "recreated" : "absent"));
  await stop();
}
try { fs.rmSync(SEQ); } catch {}
await seqUnavailableStep("missing", "missing sequence with records", pre);
fs.writeFileSync(SEQ, JSON.stringify({ highWater: "twelve" }));
await seqUnavailableStep("malformed", "malformed sequence ({highWater:\"twelve\"}) with records", pre);
{ // The records file REPLACED by []: no records, but the `crm` ledger still names every issued id, so
  // initialising to 0 would reissue them all ("even after ... the records file is replaced", §1.2).
  const kept = readBytes(REC);
  const ledgerPre = auditEntries().some((e) => e?.category === "crm") ? "" : "setup: no crm ledger entry — ";
  fs.writeFileSync(REC, "[]");
  try { fs.rmSync(SEQ); } catch {}
  await seqUnavailableStep("replaced", "records file replaced by [] (ledger names ids), no sequence", ledgerPre);
  if (kept) fs.writeFileSync(REC, kept); else { try { fs.rmSync(REC); } catch {} }
}
let HIGH = maxCreated();
fs.writeFileSync(SEQ, JSON.stringify({ highWater: "twelve" }));   // INIT repairs "absent OR malformed"
{
  const recN = records().length;
  const he = await boot("E init", { ...PAIR, CRM_ROLLOUT: "all", CRM_SEQUENCE_INIT: "1" }, { mayCrash: true });
  if (he?.crashed) check("SEQUENCE", "CRM_SEQUENCE_INIT=1: the server keeps running", "running", `exited ${he.exitCode}`);
  else {
    await waitLog(he, /\[crm\] store=/);
    // max of every record id AND every facts.recordId in `crm` ledger entries: the hand-removed id is in the
    // ledger only, and the decoy `system` entry's recordId 500 must not count.
    check("SEQUENCE", "CRM_SEQUENCE_INIT=1 initialises a malformed mark from records AND the crm ledger", `[crm] store=ready records=${recN} highWater=${HIGH}`, pre + storeLine(he));
    check("SEQUENCE", "  ...and writes crm-sequence.json", String(HIGH), created.length ? String(seqHigh()) : noClient);
    const r = await create("admin", { companyId: 1, name: "Harness Lima Sequence", clientHandlerAccountId: 3 });
    check("SEQUENCE", "  ...and the next id is one past it", `201 id=${created.length ? HIGH + 1 : "<h+1>"}`, created.length ? `${r.status} id=${r.json?.client?.id}` : noClient, why(r));
    HIGH = maxCreated();
    await stop();
  }
}
fs.writeFileSync(SEQ, JSON.stringify({ highWater: 1 }));
const BEHIND = readBytes(SEQ);
{
  const he = await boot("E behind", { ...PAIR, CRM_ROLLOUT: "all" }, { mayCrash: true });
  if (he?.crashed) check("SEQUENCE", "behind sequence: the server keeps running", "running", `exited ${he.exitCode}`);
  else {
    await waitLog(he, /\[crm\] store=/);
    check("SEQUENCE", "sequence behind the records: boot line", "unavailable CRM_SEQUENCE_BEHIND", pre + storeCode(he));
    const g = await refuse("SEQUENCE", "behind sequence: admin GET clients", "admin", "GET", `${CLIENTS}${q({ companyId: 1 })}`, undefined, "503 CRM_SEQUENCE_BEHIND");
    await refuse("SEQUENCE", "behind sequence: admin POST clients", "admin", "POST", CLIENTS, { companyId: 1, name: "Harness Behind Probe", clientHandlerAccountId: 3 }, "503 CRM_SEQUENCE_BEHIND");
    check("SEQUENCE", "behind sequence: the file is left as it was", "identical", g.status === 503 ? (Buffer.compare(readBytes(SEQ) || Buffer.alloc(0), BEHIND) === 0 ? "identical" : "rewritten") : `not exercised (GET answered ${g.status})`);
    await stop();
  }
}
{
  const recN = records().length;
  const he = await boot("E behind init", { ...PAIR, CRM_ROLLOUT: "all", CRM_SEQUENCE_INIT: "1" }, { mayCrash: true });
  if (he?.crashed) check("SEQUENCE", "behind + CRM_SEQUENCE_INIT=1: the server keeps running", "running", `exited ${he.exitCode}`);
  else {
    await waitLog(he, /\[crm\] store=/);
    check("SEQUENCE", "behind + CRM_SEQUENCE_INIT=1 repairs the mark", `[crm] store=ready records=${recN} highWater=${HIGH}`, pre + storeLine(he));
    check("SEQUENCE", "  ...and writes it", String(HIGH), created.length ? String(seqHigh()) : noClient);
    await stop();
  }
}
// "The records file is not the stale one here, so it is not backed up" (§1.2, behind) — and no sequence
// state is a records problem at all: phase E makes no crm-records backup.
check("SEQUENCE", "phase E made no crm-records backup (the records file was never the malformed one)", "0", String(crmBackups().length),
  "control: true at base, where nothing is backed up");

// ══ PHASE F — no company pair; CRM_ROLLOUT=everyone means admin ══════════════════════════════════
PHASE = "F";
{
  const hf = await boot("F", { CRM_ROLLOUT: "everyone", UID1723_KOZMAN_COMPANY_ID: undefined, UID1723_BENCHMARK_COMPANY_ID: undefined }, { mayCrash: true });
  if (hf?.crashed) check("COMPANY", "no company pair: the server keeps running", "running", `exited ${hf.exitCode}`);
  else {
    await waitLog(hf, /\[crm\] rollout=/);
    check("BOOT", "CRM_ROLLOUT=everyone (anything else) means admin", ROLLOUT_ADMIN_LINE, logLine(hf, "[crm] rollout="));
    await refuse("COMPANY", "no pair: admin GET clients companyId=1", "admin", "GET", `${CLIENTS}${q({ companyId: 1 })}`, undefined, "503 COMPANY_PAIR_UNCONFIGURED");
    await refuse("COMPANY", "no pair: admin GET search companyId=1", "admin", "GET", `${SEARCH}${q({ q: "Harness Alpha", companyId: 1 })}`, undefined, "503 COMPANY_PAIR_UNCONFIGURED");
    await refuse("COMPANY", "no pair: admin GET client-handlers companyId=1", "admin", "GET", `${HANDLERS}${q({ companyId: 1 })}`, undefined, "503 COMPANY_PAIR_UNCONFIGURED");
    await refuse("COMPANY", "no pair: admin POST companyId=1", "admin", "POST", CLIENTS, { companyId: 1, name: "Harness Pairless Probe", clientHandlerAccountId: 3 }, "503 COMPANY_PAIR_UNCONFIGURED");
    await refuse("ROLLOUT", "rollout 'everyone': a CRM holder is still refused", "se", "GET", CLIENTS, undefined, "403 CRM_NOT_RELEASED");
    await stop();
  }
}
// Round 7, the switch's main path: with exactly CRM_ROLLOUT=all, every CRM position's CRM app opens the new CRM
// (crm2) and only it; the retired pages crm, activity and lost open for nobody. The app's pages are filtered the
// way App.jsx builds visibleApps (canAccessPage over { roleKey, allowedPages, resolvedCapabilities } from /me).
{
  const consts = await importFrom("src/lib/constants.js");
  const crmApp = Array.isArray(consts.mod?.APPS) ? consts.mod.APPS.find((a) => a?.id === "crm") : null;
  const hs = await boot("F all", { ...PAIR, CRM_ROLLOUT: "all" }, { mayCrash: true });
  if (hs?.crashed) check("ROLLOUT", "rollout all: the server keeps running", "running", `exited ${hs.exitCode}`);
  else {
    await waitLog(hs, /\[crm\] rollout=/);
    const HOLDERS = ["ceo", "coo", "se", "bpe2", "boe1", "boe2"];
    const want = HOLDERS.map((k) => `${k}:crm2=true crm=false activity=false lost=false app=["crm2"]`).join(" | ");
    const got = [];
    for (const k of HOLDERS) {
      const me = await call(k, "GET", "/integrations/odoo/me");
      const a = me.status === 200 ? me.json?.account || null : null;
      if (!a) { got.push(`${k}:/me status ${me.status}`); continue; }
      if (!canAccessPage) { got.push(`${k}:${perms.err || "canAccessPage not exported"}`); continue; }
      const u = { roleKey: a.roleKey, allowedPages: a.allowedPages, resolvedCapabilities: a.resolvedCapabilities || a.capabilities || null };
      const pages = crmApp ? (crmApp.pages || []).filter((p) => canAccessPage(u, p)) : null;
      got.push(`${k}:${["crm2", "crm", "activity", "lost"].map((p) => `${p}=${canAccessPage(a, p)}`).join(" ")} app=${pages ? JSON.stringify(pages) : (consts.err || "no CRM app in APPS")}`);
    }
    const line = logLine(hs, "[crm] rollout=");
    check("ROLLOUT", "rollout all: each CRM position's CRM app opens exactly the new CRM; crm, activity and lost open for nobody",
      `rollout=all | ${want}`, `${line === ROLLOUT_ALL_LINE ? "rollout=all" : line} | ${got.join(" | ")}`,
      "round 7: the switch's main path (src/App.jsx visibleApps and openApp; src/lib/permissions.js canAccessPage)");
    await stop();
  }
}

// ══ PHASE G — a pair that is not {1,2}: company ids come from the pair, never hard-coded (§1.1) ═══
PHASE = "G";
{
  const hg = await boot("G", { ...PAIR, UID1723_BENCHMARK_COMPANY_ID: "3" }, { mayCrash: true });
  if (hg?.crashed) check("COMPANY", "pair {1,3}: the server keeps running", "running", `exited ${hg.exitCode}`);
  else {
    await refuse("COMPANY", "pair {1,3}: admin GET clients companyId=2 is no longer one of the pair", "admin", "GET", `${CLIENTS}${q({ companyId: 2 })}`, undefined, "400 COMPANY_UNKNOWN");
    const r = await refuse("COMPANY", "pair {1,3}: admin GET clients companyId=3 is answered", "admin", "GET", `${CLIENTS}${q({ companyId: 3 })}`, undefined, "200 -");
    check("COMPANY", "  ...for company 3, which holds no record", "companyId=3 clients=0",
      r.status === 200 ? `companyId=${r.json?.companyId} clients=${Array.isArray(r.json?.clients) ? r.json.clients.length : "?"}` : `status ${r.status}`);
    await stop();
  }
}

// ══ run-wide rows ════════════════════════════════════════════════════════════════════════════════
PHASE = "RUN";
{ // ODOO: read-only against res.partner, and only when it looked at all.
  const searched = mock.calls.some((x) => x.model === "res.partner" && x.method === "search_read");
  check("ODOO", "the CRM never wrote to res.partner", "0 writes", searched ? `${mock.partnerWrites.length} writes` : "not exercised: no res.partner search_read seen");
  check("ODOO", "the mock met no domain it could not evaluate", "none", mock.unknown.length ? cap([...new Set(mock.unknown)].join("; "), 160) : "none", "control: an unknown operator matches nothing");
}
{ // LABELS: every CRM error answer is {code, error} with error === CRM_ERRORS[code]. Exempt: 401 and the
  // client deny (existing layers, not CRM answers), the malformed-store 503 (its message names the file, graded
  // in MALFORMED), the DELETE probe (there is no DELETE route) and the declared route wrapper's refusal of the
  // full-only account in phase B — the shared wrapper answers {error} alone, so only a CODE-LESS answer there is
  // exempt; a coded one is graded like any other.
  const isWrapper = (c) => c.phase === "B" && c.who === "full" && (c.method === "POST" || c.method === "PATCH") && c.status === 403 && typeof c.json?.code !== "string";
  const errs = crmCalls.filter((c) => c.status >= 400 && c.status !== 401 && c.json?.code !== "CLIENT_FORBIDDEN" && !isWrapper(c) && c.method !== "DELETE");
  const uncoded = errs.filter((c) => typeof c.json?.code !== "string" || typeof c.json?.error !== "string");
  const graded = errs.filter((c) => typeof c.json?.code === "string" && c.json.code !== "CRM_STORE_UNAVAILABLE");
  const bad = CRM_ERRORS ? graded.filter((c) => c.json.error !== CRM_ERRORS[c.json.code]) : graded;
  const MIN = 40;
  check("LABELS", "every CRM error answer carries {code, error}", `missing=0 of>=${MIN}`, `missing=${uncoded.length} of${errs.length >= MIN ? `>=${MIN}` : `=${errs.length}`}`,
    uncoded.slice(0, 3).map((c) => `${c.method} ${c.url} ${c.status}`).join("; "));
  check("LABELS", "every coded CRM error answer has error === CRM_ERRORS[code]", `mismatches=0 graded>=${MIN}`,
    `mismatches=${bad.length} graded${graded.length >= MIN ? `>=${MIN}` : `=${graded.length}`}${CRM_ERRORS ? "" : " (CRM_ERRORS absent)"}`,
    bad.slice(0, 3).map((c) => `${c.json.code}: ${cap(c.json.error, 50)}`).join("; "));
  // (The wrapper's own answers — code-less, error === CRM_ERRORS.CAPABILITY_DISABLED — are graded in full by
  // the two SWITCH rows; the first pass's "carries an error message" row here passed on any string.)
}
{ // The run itself: a fixture account that could not sign in, a server that died or hung. Each of these
  // turned rows into status-0 FAILs above; these rows say why. Controls: true at base.
  check("BOOT", "every fixture sign-in succeeded", "none failed", signinFailures.length ? signinFailures.join(" ") : "none failed", "control: true at base");
  check("BOOT", "no server process exited on its own during a phase", "none", serverDeaths.length ? cap(serverDeaths.join("; "), 200) : "none", "control: true at base");
  check("BOOT", `no request went unanswered for ${REQUEST_TIMEOUT_MS / 1000}s`, "none", hangs.length ? cap(hangs.join("; "), 200) : "none", "control: true at base");
}
{ // A rate limit is not in the contract; if one answers, every row it touched is noise, so it is named here.
  const limited = crmCalls.filter((c) => c.status === 429);
  check("LABELS", "no CRM request in the run was rate-limited (429)", "0 of>=100", `${limited.length} of${crmCalls.length >= 100 ? ">=100" : `=${crmCalls.length}`}`,
    limited.length ? limited.slice(0, 3).map((c) => `${c.phase} ${c.method} ${c.url}`).join("; ") : "control: true at base");
}

// ── report ───────────────────────────────────────────────────────────────────────────────────────
let pass = 0;
for (const r of rows) {
  if (r.ok) pass++;
  console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${r.cls}  ${cap(r.name, 140)}  want=${cap(r.want)} got=${cap(r.got)}${r.note ? `  # ${cap(r.note, 160)}` : ""}`);
}
const byClass = {};
for (const r of rows) { byClass[r.cls] = byClass[r.cls] || [0, 0]; byClass[r.cls][1]++; if (r.ok) byClass[r.cls][0]++; }
console.log(`\nROWS ${rows.length} PASS ${pass} FAIL ${rows.length - pass}`);
console.log(`CLASSES ${Object.entries(byClass).map(([k, [a, b]]) => `${k} ${a}/${b}`).join("  ")}`);
console.log(`APP=${APP}  node ${process.version}  ports api=${API_PORT} mock=${MOCK_PORT}`);
if (process.env.CRM_OUT) fs.writeFileSync(process.env.CRM_OUT, JSON.stringify(rows, null, 1));
await stop();
finish(pass === rows.length ? 0 : 1);
} catch (e) { couldNotLook(String(e?.stack || e)); }
