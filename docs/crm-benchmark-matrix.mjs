// NEW CRM — the first handover in COMPANY 2 (the second firm), end to end against a simulated Odoo.
//
// Every company check in the handover reads the engagement's stored companyId, and the one suite that runs a handover
// end to end (crm-r4) does it in company 1 only. This file runs one through the real server/index.js of the tree under
// test in company 2, the way the switch-over will: CRM_ROLLOUT=all, CRM_HANDOVER_ODOO_WRITES=on, the role split applied
// (built by the SHIPPED planner, server/role-split.mjs, from a pre-split fixture), and the client, the deal, Start work,
// Sign, the Project Manager choice and the start all made by company-2 accounts. The Project Manager is a company-2
// "Sr. Accountant - Team Leader" (template staff_oversight); the assigning account is company 2's Business Operations
// Executive (crmHandover, crmAssignPm). Company 1 carries a queued handover, a delivered one with its delivery row and
// project, a legacy row, and an Odoo contact with the company-2 client's exact name; none of it may change.
//
// Odoo is a loopback mock owned by this file (the crm-r4 mock: stateful tables for res.users, res.company,
// res.partner, project.project, project.milestone, project.task, project.task.type and crm.tag; a create adds a row, a
// domain is honoured; every execute_kw call and every write is logged; a model, field, operator or x2many command it
// does not know matches nothing and is logged). No .env is read (dotenv points at a path that does not exist);
// ODOO_URL passes through loopbackOdooUrl; ODOO_DB is the one allowlisted database, spelled in pieces, so the
// environment write gate PERMITS writes and every "no write" row measures the CRM's own stops; the company-pair
// variable names and both firm names are spelled in pieces (leak rule); every person, client and service is
// synthetic, and every email is @crm-bm.example.test.
// Ports: 6107 (the mock) and 6108 (the one boot); crm-r8 uses 6100-6102. A taken port stops the run before anything
// starts; the server is proved to be this run's by a per-run password every fixture account signs in with.
// Odoo uids: the fixture's PM candidates are 931, 941, 942 and 943, values with no meaning on the live Odoo.
//
// Rows:
//   P1  the role model (shared/company-role-model.mjs): the company-2 titles map to their positions and templates
//   P2  the split fixture: the shipped planner refuses only for the missing dormant account and the missing roster
//       sheet; no fixture account gains or loses a capability; each company-2 account lands on its own position row
//   P3  resolveCapabilities (shipped) on the split stores: the two company-2 assigning positions hold the six CRM keys;
//       the Team Leader, the Sr. Accountant and company 1's Tax Manager hold none
//   P4  crmPmEligible (shipped): the Team Leader in company 2 yes; in company 1, invited, or titled Team Leader with a
//       staff_senior template, no; company 1's Tax Manager and company 2's Sr. Accountant, no
//   P5  crmOdooScopeDecision (shipped) on a company-2 scope: the right project create allowed; a company-1 project or
//       contact, and a task in a company-1 project, refused
//   Boot A (CRM_ROLLOUT=all, CRM_HANDOVER_ODOO_WRITES=on, AUTO_MONTHLY_ENGAGEMENTS_ENABLED=false):
//   1   the boot lines: rollout=all, writes=on, the split applied with 0 dangling, the write gate PERMITTED
//   2   the sale in company 2, through the API: the Client Handler list; the Administrator (no company) is no Client
//       Handler; the client (the company-1 contact of the same name does not block it); the deal; Won; Start work; Sign
//   3   the queue and Workload for company 2's Business Operations Executive: the company-2 engagement only; the pool is
//       the two Team Leaders; company 1's engagement is 404 to it
//   4   refusals, each with zero Odoo writes, no delivery row and the client still unlinked:
//       4a company 1's Tax Manager as PM -> PM_NOT_ELIGIBLE (route 13, zero Odoo calls, the version bumped once)
//       4b company 2's Sr. Accountant (staff_senior) as PM -> PM_NOT_ELIGIBLE (route 13, zero Odoo calls, the version
//          bumped once: the refusal on disk is this call's, not 4a's)
//       4c the integration user without company 2 -> ODOO_COMPANY_NOT_VISIBLE
//       4d a company-2 Team Leader whose Odoo user lacks company 2 -> PM_WRONG_COMPANY
//   5   the handover: created; the contact and the project in company 2; the project's user_id the PM's uid; the tasks;
//       the delivery row with companyId 2 and its marker; every write inside the scope; the PM notified by account id
//   6   company 1 untouched: its CRM records, its delivery rows (none changed or added), every Odoo record that existed
//       before the run, and no Odoo record added in company 1. Separate rows grade company 2's additions, so a FAIL
//       in a company-1 row always means company 1 changed.
//   7   the mock met no unknown model, field, operator or command
//
// Run:  node docs/<this file>        Env: CRM_APP (app under test; default the repo holding this file)
// Exit: 0 every row passes · 1 a row fails · 2 could not look (setup, a port, the boot, or the fixture sign-in failed).
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(process.env.CRM_APP || path.join(HERE, ".."));
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), "crm-bm-"));
const DATA_DIR = path.join(SCRATCH, "data"); const SESSION_DIR = path.join(SCRATCH, "sessions");
// A per-run password: a server this run did not spawn holds no account with it (the identity check in boot()).
const PW = `CrmBm-${crypto.randomBytes(9).toString("hex")}!`;
const PORTS = Object.freeze({ MOCK: 6107, A: 6108 });
// The two firms' keys, spelled in pieces (leak rule).
const FIRM_ONE = ["koz", "man"].join(""); const FIRM_TWO = ["benc", "hmark"].join("");
const CO = Object.freeze({ ONE: 1, TWO: 2 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = (v) => JSON.stringify(v === undefined ? null : v);
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
// Keys sorted at every depth, so a comparison never depends on the order a writer chose.
const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === "object"
  ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
class CouldNotLook extends Error {}

const rows = [];
function check(name, want, got) {
  const w = J(want); const g = J(got); const ok = w === g;
  rows.push(ok); console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  want=${w} got=${g}`}`);
}

// ── dates ──────────────────────────────────────────────────────────────────────────────────────────
const NOW = Date.now();
const DAY = 86_400_000;
const iso = (daysAgo) => new Date(NOW - daysAgo * DAY).toISOString();
const cairoDate = (ms) => {
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}`;
  } catch { return new Date(ms).toISOString().slice(0, 10); }
};
const TODAY = cairoDate(NOW);
const shiftDay = (day, days) => new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const ONE_END = shiftDay(TODAY, 30);   // the end agreed at Won

// ── fixture people (emails <key>@crm-bm.example.test: no _ % or backslash, so an =ilike needs no escape) ──
const TITLE = Object.freeze({ HOP: "Head of Partnerships & Operations", BOE: "Business Operations Executive", TL: "Sr. Accountant - Team Leader",
  SR: "Sr. Accountant", TM: "Tax Manager" });
const PEOPLE = [
  { key: "admin", id: 1, name: "Harness Administrator", roleKey: "admin", roleTemplateKey: "administrator", position: "Administrator", companyId: null },
  // Company 1: the Client Handler of its seeded clients, and a Project Manager of its own company.
  { key: "kzhop", id: 3, name: "Harness Partnerships Lead One", roleKey: "coo", roleTemplateKey: "partnerships_operations", companyId: CO.ONE, position: TITLE.HOP },
  { key: "kztm", id: 8, name: "Harness Tax Manager", roleKey: "manager", roleTemplateKey: "staff_oversight", companyId: CO.ONE, position: TITLE.TM },
  // Company 2: the two assigning positions, two Team Leaders (the PM pool) and a Sr. Accountant (not in the pool).
  { key: "bmhop", id: 20, name: "Harness Partnerships Lead Two", roleKey: "coo", roleTemplateKey: "partnerships_operations", companyId: CO.TWO, position: TITLE.HOP },
  { key: "bmboe", id: 21, name: "Harness Business Ops Two", roleKey: "operations", roleTemplateKey: "business_operations", companyId: CO.TWO, position: TITLE.BOE },
  { key: "bmtl", id: 22, name: "Harness Team Leader", roleKey: "manager", roleTemplateKey: "staff_oversight", companyId: CO.TWO, position: TITLE.TL },
  { key: "bmtlx", id: 23, name: "Harness Team Leader Abroad", roleKey: "manager", roleTemplateKey: "staff_oversight", companyId: CO.TWO, position: TITLE.TL },
  { key: "bmsr", id: 24, name: "Harness Senior Accountant", roleKey: "senior", roleTemplateKey: "staff_senior", companyId: CO.TWO, position: TITLE.SR },
];
const BY = Object.fromEntries(PEOPLE.map((p) => [p.key, p]));
const email = (p) => `${p.key}@crm-bm.example.test`;
// The Odoo users (uid) of the PM candidates: login = the account's email. The Team Leader's (941) is in company 2; the
// Team Leader Abroad's (942) in company 1 only; company 1's Tax Manager's (931) sees both companies, so its refusal can
// come only from its account's company. The 9xx values have no meaning on the live Odoo.
const UID = Object.freeze({ INTEGRATION: 2, KZTM: 931, BMTL: 941, BMTLX: 942, BMSR: 943 });

// ── the one service, firm-wide ──────────────────────────────────────────────────────────────────────
const T = { ONE: `tpl_${"b7".repeat(16)}` };
const msg = (name) => ({ name, requires: "message" });
const TEMPLATES = [{ id: T.ONE, name: "Harness Ledger Setup", builtin: false, archived: false, crm: { family: "corporate", suggestedType: "one_time" },
  stages: { "Harness Intake": [msg("Collect the ledgers"), msg("Check the opening balances")], "Harness Close": [msg("Post the adjustments")] } }];
const tplById = (id) => TEMPLATES.find((t) => t.id === id);
const taskCount = (id) => Object.values(tplById(id).stages).reduce((n, list) => n + list.length, 0);
const BADGE = String.fromCodePoint(0x1F4AC);   // the server's badge for a "message" task (server/index.js REQUIREMENT_BADGE)
const taskNames = (id) => Object.values(tplById(id).stages).flat().map((t) => `${BADGE} ${t.name}`);

// ── company 1's CRM store: a queued handover (never to be touched) and a delivered one ──────────────────
const KC = { QUEUED: 1, DONE: 2 };
const KE = { QUEUED: 3, DONE: 4 };
const SEED_HIGH = 4;
const P = { FIRM1: 7001, FIRM2: 7002, KQ: 7101, KSAME: 7102, KD: 7103, KLEG: 7104 };
const ROW = { DONE: 50, LEGACY: 60 };
const PROJECT = { DONE: 9950, LEGACY: 9960 };
const BM_CLIENT = "Harness Zephyrine Holdings";   // company 2's client; company 1 has an Odoo contact of this exact name (P.KSAME)
const KZ_CLIENTS = [[KC.QUEUED, "Harness Kestrelmoor Advisory", P.KQ], [KC.DONE, "Harness Meridian Optics", P.KD]];
const WORK_STARTED = iso(10); const SIGNED = iso(5);
const queuedHandover = () => ({ state: "queued", queuedAt: WORK_STARTED, queuedByAccountId: BY.kzhop.id, queuedBy: "start_work" });
const kzEngagement = (id, clientId, extra = {}) => ({ kind: "engagement", id, companyId: CO.ONE, clientId, opportunityId: null, templateId: T.ONE,
  sale: { type: "one_time", basis: "total", amount: 20000, currency: "EGP" }, term: { end: shiftDay(TODAY, 60) }, state: "active",
  workStartedAt: WORK_STARTED, workStartedByAccountId: BY.kzhop.id, signedAt: SIGNED, signedByAccountId: BY.kzhop.id,
  depositReceived: null, noticeDays: null, completedAt: null, completedByAccountId: null, cancelled: null, followUp: null,
  handover: queuedHandover(), version: 1, createdAt: WORK_STARTED, createdByAccountId: BY.kzhop.id, updatedAt: SIGNED, updatedByAccountId: BY.kzhop.id, ...extra });
const DONE_MARKER = `[[KZCRM|eng:${KE.DONE}|delivery:${ROW.DONE}]]`;
const KZ_ENGAGEMENTS = [
  kzEngagement(KE.QUEUED, KC.QUEUED),
  kzEngagement(KE.DONE, KC.DONE, { handover: { ...queuedHandover(), state: "created", projectManagerAccountId: BY.kztm.id, assignedByAccountId: BY.kzhop.id,
    assignedAt: iso(3), partnerChoice: { stored: true }, odooPartnerId: P.KD, deliveryEngagementId: ROW.DONE, odooProjectId: PROJECT.DONE,
    intent: null, attempts: [], outcome: null } }),
];
const DELIVERY = [
  { id: ROW.LEGACY, leadId: null, clientName: "Harness Lakeshore Dental", clientId: P.KLEG, service: tplById(T.ONE).name, managerId: UID.KZTM, companyId: CO.ONE,
    type: "one_time", cadence: "monthly", termStart: null, durationMonths: null, durationConfirmed: true, ongoing: false, closingOffsetDays: 7,
    projectId: PROJECT.LEGACY, generatedPeriods: [], status: "active", createdAt: iso(30), lastRun: null },
  { id: ROW.DONE, origin: "crm", crmEngagementId: KE.DONE, clientName: KZ_CLIENTS[1][1], clientId: P.KD, service: tplById(T.ONE).name, templateId: T.ONE,
    managerId: UID.KZTM, projectManagerAccountId: BY.kztm.id, companyId: CO.ONE, type: "one_time", cadence: "monthly", termStart: null, durationMonths: null,
    durationConfirmed: true, closingOffsetDays: 7, projectId: PROJECT.DONE, generatedPeriods: [], status: "active", createdAt: iso(3), lastRun: null,
    projectMarker: DONE_MARKER, startDate: cairoDate(Date.parse(WORK_STARTED)), endDate: shiftDay(TODAY, 60) },
];

// ── the stateful loopback Odoo mock (the crm-r4 mock) ────────────────────────────────────────────────
const CO_NAME = { 1: "Harness Company One", 2: "Harness Company Two" };
const m2o = (id, name) => [id, name];
const m2oId = (v) => (Array.isArray(v) ? Number(v[0]) : typeof v === "number" ? v : null);
const MOCK_FIELDS = {
  "res.users": { name: "char", login: "char", active: "boolean", share: "boolean", company_id: "many2one", company_ids: "many2many" },
  "res.company": { name: "char", partner_id: "many2one" },
  "res.partner": { name: "char", active: "boolean", is_company: "boolean", company_id: "many2one", comment: "html", customer_rank: "integer", parent_id: "many2one" },
  "project.project": { name: "char", active: "boolean", partner_id: "many2one", user_id: "many2one", company_id: "many2one", date_start: "date", date: "date",
    allow_milestones: "boolean", description: "html" },
  "project.milestone": { name: "char", project_id: "many2one", deadline: "date", sequence: "integer", is_reached: "boolean" },
  "project.task": { name: "char", active: "boolean", project_id: "many2one", stage_id: "many2one", milestone_id: "many2one", user_ids: "many2many",
    date_deadline: "date", allocated_hours: "float", priority: "selection", description: "html", company_id: "many2one", state: "selection" },
  "project.task.type": { name: "char", active: "boolean", sequence: "integer", project_ids: "many2many" },
  "crm.tag": { name: "char" },
};
const RELATION = { company_id: "res.company", partner_id: "res.partner", user_id: "res.users", project_id: "project.project",
  stage_id: "project.task.type", milestone_id: "project.milestone", parent_id: "res.partner" };
const X2MANY = new Set(["company_ids", "user_ids", "project_ids"]);
const partnerRow = (id, name, companyId, extra = {}) => ({ id, name, active: true, is_company: true, company_id: companyId ? m2o(companyId, CO_NAME[companyId]) : false,
  comment: false, customer_rank: 1, parent_id: false, ...extra });
function seedTables() {
  const users = [
    { id: UID.INTEGRATION, name: "Harness Integration User", login: "integration@crm-bm.example.test", company_ids: [1, 2] },   // the uid `authenticate` answers
    { id: UID.KZTM, name: BY.kztm.name, login: email(BY.kztm), company_ids: [1, 2] },
    { id: UID.BMTL, name: BY.bmtl.name, login: email(BY.bmtl), company_ids: [2] },
    { id: UID.BMTLX, name: BY.bmtlx.name, login: email(BY.bmtlx), company_ids: [1] },   // an Odoo user without company 2
    { id: UID.BMSR, name: BY.bmsr.name, login: email(BY.bmsr), company_ids: [2] },
  ].map((u) => ({ active: true, share: false, company_id: m2o(u.company_ids[0], CO_NAME[u.company_ids[0]]), ...u }));
  const partners = [
    partnerRow(P.FIRM1, CO_NAME[1], null), partnerRow(P.FIRM2, CO_NAME[2], null),
    ...KZ_CLIENTS.map(([, name, pid]) => partnerRow(pid, name, 1)),
    partnerRow(P.KSAME, BM_CLIENT, 1),   // a company-1 contact with the company-2 client's exact name
    partnerRow(P.KLEG, "Harness Lakeshore Dental", 1),
  ];
  const projects = [
    { id: PROJECT.DONE, name: `${KZ_CLIENTS[1][1]} — ${tplById(T.ONE).name}`, active: true, partner_id: m2o(P.KD, KZ_CLIENTS[1][1]),
      user_id: m2o(UID.KZTM, BY.kztm.name), company_id: m2o(1, CO_NAME[1]), date_start: false, date: false, allow_milestones: false, description: DONE_MARKER },
    { id: PROJECT.LEGACY, name: `Harness Lakeshore Dental — ${tplById(T.ONE).name}`, active: true, partner_id: m2o(P.KLEG, "Harness Lakeshore Dental"),
      user_id: m2o(UID.KZTM, BY.kztm.name), company_id: m2o(1, CO_NAME[1]), date_start: false, date: false, allow_milestones: false, description: false },
  ];
  const tasks = [{ id: 8801, name: "Harness company-one task", active: true, project_id: m2o(PROJECT.DONE, "p"), stage_id: false, milestone_id: false, user_ids: [],
    date_deadline: false, allocated_hours: 0, priority: "0", description: false, company_id: m2o(1, CO_NAME[1]), state: "01_in_progress" }];
  return { "res.users": users, "res.company": [1, 2].map((id) => ({ id, name: CO_NAME[id], partner_id: m2o(id === 1 ? P.FIRM1 : P.FIRM2, CO_NAME[id]) })),
    "res.partner": partners, "project.project": projects, "project.milestone": [], "project.task": tasks, "project.task.type": [], "crm.tag": [] };
}
// `inflight`: requests received and not yet answered (counted in the request handler), so quiet() never reads a
// silence while an answer is still being written.
const mock = { tables: seedTables(), nextId: 60001, rpc: 0, seq: 0, wseq: 0, calls: [], writes: [], unknown: [], inflight: 0 };
const SEEDED = clone(mock.tables);   // every record that existed before the run (row 6)
let callSeq = 0;
const unknown = (what) => mock.unknown.push({ seq: callSeq, what });
const fieldType = (model, field) => MOCK_FIELDS[model]?.[field] ?? null;
const knownField = (model, field) => field === "id" || field === "display_name" || Boolean(fieldType(model, field));
const nameOf = (model, id) => { const row = (mock.tables[model] || []).find((r) => r.id === Number(id)); return row ? String(row.name ?? `#${id}`) : `#${id}`; };
function applyX2m(current, value) {
  let ids = Array.isArray(current) ? [...current] : [];
  if (!Array.isArray(value)) { unknown(`x2many value ${J(value)}`); return ids; }
  if (value.every((x) => typeof x === "number")) return value.map(Number);
  for (const cmd of value) {
    const [op, a, b] = Array.isArray(cmd) ? cmd : [];
    if (op === 6) ids = Array.isArray(b) ? b.map(Number) : [];
    else if (op === 4) { if (!ids.includes(Number(a))) ids.push(Number(a)); }
    else if (op === 3) ids = ids.filter((x) => x !== Number(a));
    else if (op === 5) ids = [];
    else unknown(`x2many command ${J(cmd)}`);
  }
  return ids;
}
function storeValues(model, row, values) {
  if (!values || typeof values !== "object" || Array.isArray(values)) { unknown(`${model} values ${J(values)}`); return; }
  for (const [field, value] of Object.entries(values)) {
    const type = fieldType(model, field);
    if (!type) { unknown(`${model}.${field} written`); row[field] = value; continue; }
    if (type === "many2one") {
      const id = Array.isArray(value) ? Number(value[0]) : value === false || value === null ? null : Number(value);
      row[field] = id ? m2o(id, nameOf(RELATION[field], id)) : false;
    } else if (type === "many2many") row[field] = applyX2m(row[field], value);
    else row[field] = value;
  }
}
function createRow(model, values) {
  const id = mock.nextId++;
  const row = { id };
  if (fieldType(model, "active")) row.active = true;
  if (model === "project.task") Object.assign(row, { state: "01_in_progress", user_ids: [], milestone_id: false, stage_id: false });
  if (model === "project.task.type") row.project_ids = [];
  storeValues(model, row, values);
  // Odoo gives a task its project's company.
  if (model === "project.task" && !row.company_id) {
    const project = mock.tables["project.project"].find((p) => p.id === m2oId(row.project_id));
    row.company_id = project ? project.company_id : false;
  }
  mock.tables[model].push(row);
  return id;
}
const leafValue = (rec, field) => { const v = rec[field]; if (v === undefined) return false; return Array.isArray(v) ? v[0] : v; };
const leafText = (rec, field) => { const v = rec[field]; return Array.isArray(v) ? String(v[1] ?? "") : (v === false || v == null ? "" : String(v)); };
const likeRe = (pattern, flags, anchored) => {
  const src = String(pattern).split("").map((ch) => ch === "%" ? ".*" : ch === "_" ? "." : ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("");
  return new RegExp(anchored ? `^${src}$` : src, flags);
};
const order = (a, b) => (typeof a === "number" && typeof b === "number" ? a - b : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
const eq = (a, b) => (b === false ? (a === false || a == null) : (a === b || (typeof b === "number" && Number(a) === b)));
function evalLeaf(model, rec, leaf) {
  if (!Array.isArray(leaf) || leaf.length !== 3) { unknown(`leaf ${J(leaf)}`); return false; }
  const [field, op, value] = leaf;
  if ((field === 1 || field === 0) && op === "=") return field === value;
  if (typeof field !== "string" || field.includes(".") || !knownField(model, field)) { unknown(`field ${model}.${J(field)} in a domain`); return false; }
  if (X2MANY.has(field)) {
    const list = Array.isArray(rec[field]) ? rec[field].map(Number) : [];
    switch (op) {
      case "in": return Array.isArray(value) && value.some((x) => list.includes(Number(x)));
      case "not in": return Array.isArray(value) && !value.some((x) => list.includes(Number(x)));
      case "=": return value === false ? list.length === 0 : list.includes(Number(value));
      case "!=": return value === false ? list.length > 0 : !list.includes(Number(value));
      default: unknown(`operator ${J(op)} on ${model}.${field}`); return false;
    }
  }
  const v = field === "display_name" ? rec.name : leafValue(rec, field);
  switch (op) {
    case "=": return eq(v, value);
    case "!=": return !eq(v, value);
    case "in": return Array.isArray(value) && value.some((x) => eq(v, x));
    case "not in": return Array.isArray(value) && !value.some((x) => eq(v, x));
    case "ilike": return likeRe(value, "i", false).test(leafText(rec, field));
    case "=ilike": return likeRe(value, "i", true).test(leafText(rec, field));
    case "like": return likeRe(value, "", false).test(leafText(rec, field));
    case "=like": return likeRe(value, "", true).test(leafText(rec, field));
    case ">": return order(v, value) > 0;
    case ">=": return order(v, value) >= 0;
    case "<": return order(v, value) < 0;
    case "<=": return order(v, value) <= 0;
    case "child_of": {
      const ids = (Array.isArray(value) ? value : [value]).map(Number);
      if (ids.includes(Number(v))) return true;
      const partner = mock.tables["res.partner"].find((p) => p.id === Number(v));
      return Boolean(partner && ids.includes(m2oId(partner.parent_id)));
    }
    default: unknown(`operator ${J(op)} on ${model}.${field}`); return false;
  }
}
function evalDomain(model, rec, domain) {
  const terms = Array.isArray(domain) ? domain : [];
  let i = 0;
  const parse = () => {
    const t = terms[i++];
    if (t === "&") { const a = parse(); const b = parse(); return a && b; }
    if (t === "|") { const a = parse(); const b = parse(); return a || b; }
    if (t === "!") return !parse();
    return evalLeaf(model, rec, t);
  };
  let ok = true;
  while (i < terms.length) { const r = parse(); ok = ok && r; }
  return ok;
}
function projectRow(model, rec, fields) {
  if (!Array.isArray(fields) || !fields.length) return clone(rec);
  const out = { id: rec.id };
  for (const f of fields) {
    if (!knownField(model, f)) unknown(`${model}.${f} read`);
    out[f] = f === "display_name" ? (rec.name ?? false) : f in rec ? clone(rec[f]) : (X2MANY.has(f) ? [] : false);
  }
  return out;
}
const domainOfArgs = (args, kwargs) => (Array.isArray(args?.[0]) && (args[0].length === 0 || Array.isArray(args[0][0]) || typeof args[0][0] === "string")
  ? args[0] : (kwargs?.domain || []));
function mockExecute(model, method, args, kwargs) {
  if (method === "fields_get") {
    const f = MOCK_FIELDS[model];
    if (!f) { unknown(`fields_get on ${model}`); return {}; }
    return Object.fromEntries([["id", "integer"], ...Object.entries(f)].map(([k, type]) => [k, { string: k, type }]));
  }
  const table = mock.tables[model];
  if (!table) { unknown(`model ${model} (${method})`); return method === "search_count" ? 0 : method === "create" ? false : []; }
  if (method === "create") {
    const list = Array.isArray(args?.[0]) ? args[0] : [args?.[0]];
    const ids = list.map((values) => createRow(model, values));
    return Array.isArray(args?.[0]) ? ids : ids[0];
  }
  if (method === "write") {
    const ids = (Array.isArray(args?.[0]) ? args[0] : [args?.[0]]).map(Number);
    for (const row of table.filter((r) => ids.includes(r.id))) storeValues(model, row, args?.[1]);
    return true;
  }
  if (method === "unlink") {
    const ids = (Array.isArray(args?.[0]) ? args[0] : [args?.[0]]).map(Number);
    mock.tables[model] = table.filter((r) => !ids.includes(r.id));
    return true;
  }
  if (["search_read", "search", "search_count"].includes(method)) {
    const domain = domainOfArgs(args, kwargs);
    const activeTest = kwargs?.context?.active_test !== false && !J(domain).includes('"active"');
    let list = table.filter((r) => (!activeTest || r.active !== false) && evalDomain(model, r, domain));
    list = [...list].sort((a, b) => (/\bid desc\b/i.test(String(kwargs?.order || "")) ? b.id - a.id : a.id - b.id));
    if (method === "search_count") return list.length;
    const offset = Number(kwargs?.offset) || 0; const limit = Number(kwargs?.limit) || 0;
    const page = limit ? list.slice(offset, offset + limit) : list.slice(offset);
    if (method === "search") return page.map((r) => r.id);
    const fields = kwargs?.fields || (Array.isArray(args?.[1]) ? args[1] : null);
    return page.map((r) => projectRow(model, r, fields));
  }
  if (method === "read" || method === "name_get") {
    const ids = (Array.isArray(args?.[0]) ? args[0] : [args?.[0]]).map(Number);
    const found = table.filter((r) => ids.includes(r.id));
    if (method === "name_get") return found.map((r) => [r.id, r.name]);
    const fields = kwargs?.fields || (Array.isArray(args?.[1]) ? args[1] : null);
    return found.map((r) => projectRow(model, r, fields));
  }
  unknown(`method ${model}.${method}`);
  return method === "search_count" ? 0 : [];
}
const rpcError = (message) => ({ error: { code: 200, message: "Odoo Server Error", data: { name: "harness.mock", message } } });
const WRITE_METHODS = new Set(["create", "write", "unlink"]);
const mockServer = http.createServer((req, res) => {
  mock.inflight += 1;
  let counted = true;
  const answered = () => { if (counted) { counted = false; mock.inflight -= 1; } };
  res.on("finish", answered); res.on("close", answered);
  let raw = "";
  req.on("data", (d) => (raw += d));
  req.on("end", () => {
    mock.rpc += 1;
    let payload = null; let id = 1;
    try {
      const body = JSON.parse(raw || "{}"); id = body.id ?? 1;
      const params = body.params || {};
      if (String(req.url || "").includes("/web/session/authenticate")) payload = { result: { uid: UID.INTEGRATION, username: "mock" } };
      else if (params.service === "common") payload = { result: params.method === "version" ? { server_version: "17.0" } : UID.INTEGRATION };
      else if (params.service === "object" && params.method === "execute_kw") {
        const [, , , model, method, args = [], kwargs = {}] = params.args || [];
        const entry = { seq: ++mock.seq, model, method, args: clone(args), kwargs: clone(kwargs), resultCount: null };
        mock.calls.push(entry);
        callSeq = entry.seq;
        const result = mockExecute(model, method, args, kwargs);
        entry.resultCount = Array.isArray(result) ? result.length : null;
        if (WRITE_METHODS.has(method)) mock.writes.push({ wseq: ++mock.wseq, seq: entry.seq, model, method, args: clone(args), result: clone(result) });
        payload = { result };
      } else payload = { result: true };
    } catch (e) { payload = rpcError(`Harness mock error: ${String(e?.message || e)}`); }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id, ...payload }));
  });
});
const snap = () => ({ seq: mock.seq, wseq: mock.wseq, rpc: mock.rpc });
const callsFrom = (m) => mock.calls.filter((c) => c.seq > m.seq);
const writesFrom = (m) => mock.writes.filter((w) => w.wseq > m.wseq);
const createsOf = (list, model) => list.filter((w) => w.model === model && w.method === "create");
const valuesOf = (w) => { const a = w?.args?.[0]; return (Array.isArray(a) ? a[0] : a) || {}; };
const leafOf = (call, field, op) => domainOfArgs(call.args, call.kwargs).find((l) => Array.isArray(l) && l[0] === field && l[1] === op) || null;
const tasksIn = (projectId) => mock.tables["project.task"].filter((t) => m2oId(t.project_id) === Number(projectId));
const writeWord = (list) => (list.length ? list.map((w) => `${w.model}.${w.method}`).join(",") : 0);
async function quiet(ms = 300, max = 15000) {
  let last = mock.rpc; let still = 0;
  for (let t = 0; t < max && (still < ms || mock.inflight > 0); t += 50) {
    await sleep(50);
    if (mock.rpc === last) still += 50; else { last = mock.rpc; still = 0; }
  }
}

// ── the server ─────────────────────────────────────────────────────────────────────────────────────
const PAIR_ENV = Object.fromEntries([[["KOZ", "MAN"], "1"], [["BENC", "HMARK"], "2"]].map(([parts, id]) => [`UID1723_${parts.join("")}_COMPANY_ID`, id]));
const ALLOWLISTED_DB = ["koz", "man", "db"].join("");
let server = null;   // { proc, port, label, logs, exited, code }
let cookies = new Map();
function serverEnv(port) {
  const baseEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(https?|all|no)_proxy$/i.test(k) && k !== "PORT"
    && !/^(CRM_|ODOO_|AZURE_|UID1723_|ADMIN_|AUTO_MONTHLY_|ROLE_SPLIT_)/.test(k)));
  return { ...baseEnv,
    DOTENV_CONFIG_PATH: path.join(SCRATCH, "no-such-dotenv", ".env"), DATA_DIR, SESSION_DIR, API_PORT: String(port),
    NODE_ENV: "development", TMPDIR: SCRATCH, TMP: SCRATCH, TEMP: SCRATCH, NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost",
    ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${PORTS.MOCK}/crm-bm`), ODOO_DB: ALLOWLISTED_DB, ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
    ...PAIR_ENV, CRM_ROLLOUT: "all", CRM_HANDOVER_ODOO_WRITES: "on", AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
    APP_BASE_URL: "https://crm-bm.example.test", AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111",
    AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222", AZURE_CLIENT_SECRET: "harness-dummy", AZURE_REDIRECT_URI: `http://127.0.0.1:${port}/auth/callback` };
}
// No keep-alive: a pooled socket to a stopped server must never be reused.
function httpReq(port, method, url, headers = {}, bodyText, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path: url, headers, agent: false }, (res) => {
      const chunks = []; res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString("utf8") }));
      res.on("error", reject);
    });
    req.on("error", reject);
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`timeout ${method} ${url}`)));
    if (bodyText !== undefined) req.write(bodyText);
    req.end();
  });
}
// Every port this file uses is fixed, so a taken one is found before anything starts.
const portFree = (port) => new Promise((resolve) => {
  const s = net.createServer(); s.once("error", () => resolve(false)); s.listen(port, "127.0.0.1", () => s.close(() => resolve(true)));
});
async function signIn(key) {
  const text = JSON.stringify({ email: email(BY[key]), password: PW });
  try {
    const r = await httpReq(server.port, "POST", "/integrations/odoo/signin", { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(text) }, text);
    const setCookie = [].concat(r.headers?.["set-cookie"] || [])[0] || "";
    return r.status === 200 && setCookie ? setCookie.split(";")[0] : null;
  } catch { return null; }
}
async function cookieFor(key) {
  if (!cookies.has(key)) cookies.set(key, await signIn(key));
  return cookies.get(key);
}
// A request that fails (the server died, a timeout) is a verdict (status 0), never a crash.
async function call(who, method, url, body) {
  const cookie = await cookieFor(who);
  if (!cookie) return { status: 0, code: null, json: null, text: `sign-in failed for ${who}` };
  const headers = { Cookie: cookie }; let text;
  if (body !== undefined) { text = JSON.stringify(body); headers["Content-Type"] = "application/json"; headers["Content-Length"] = Buffer.byteLength(text); }
  try {
    const r = await httpReq(server.port, method, url, headers, text);
    let json = null; try { json = JSON.parse(r.text); } catch {}
    return { status: r.status, code: json && typeof json.code === "string" ? json.code : null, json, text: r.text };
  } catch (e) { return { status: 0, code: null, json: null, text: String(e?.message || e) }; }
}
const ans = (r) => `${r.status} ${r.code ?? "-"}`;
async function logLine(marker, ms = 3000) {
  const find = () => (server?.logs || "").split(/\r?\n/).find((l) => l.includes(marker));
  for (let t = 0; t < ms && !find(); t += 100) await sleep(100);
  const l = find();
  return l ? l.slice(l.indexOf(marker)).trim() : `(no ${marker} line)`;
}
async function boot(label, port) {
  if (!(await portFree(port))) throw new CouldNotLook(`boot ${label}: port ${port} is taken by another process; this file uses ${Object.values(PORTS).join(", ")} only. Free it, then run again.`);
  const proc = spawn(process.execPath, ["server/index.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: serverEnv(port) });
  const h = { proc, port, label, logs: "", exited: false, code: null };
  proc.stdout.on("data", (d) => (h.logs += d)); proc.stderr.on("data", (d) => (h.logs += d));
  proc.on("exit", (code) => { h.exited = true; h.code = code; });
  server = h; cookies = new Map();
  let up = false;
  for (let i = 0; i < 240 && !up && !h.exited; i += 1) {
    try { const r = await httpReq(port, "GET", "/integrations/odoo/me", {}, undefined, 2000); up = r.status === 401 || r.status === 200; } catch {}
    if (!up) await sleep(250);
  }
  const tail = () => h.logs.split(/\r?\n/).slice(-25).join("\n");
  if (!up) throw new CouldNotLook(`boot ${label}: the server did not come up${h.exited ? ` (exit ${h.code})` : ""}\n${tail()}`);
  if (h.exited || /EADDRINUSE/.test(h.logs)) throw new CouldNotLook(`boot ${label}: port ${port} was taken; the server answering is not this run's\n${tail()}`);
  // The identity check: only a server started on THIS run's accounts file holds an account with this run's password.
  if (!(await cookieFor("admin"))) throw new CouldNotLook(`boot ${label}: the server on :${port} does not hold this run's fixture (the Administrator could not sign in)\n${tail()}`);
  for (const p of PEOPLE) if (!(await cookieFor(p.key))) throw new CouldNotLook(`boot ${label}: the fixture account ${p.key} could not sign in\n${tail()}`);
  const store = await logLine("[crm] store=");
  if (!store.startsWith("[crm] store=ready")) throw new CouldNotLook(`boot ${label}: the CRM store did not load (${store})\n${tail()}`);
  console.log(`  boot ${label}: :${port} answers with this run's fixture (pid ${proc.pid}); ${store}`);
}
async function stop() {
  const h = server; server = null;
  if (!h || h.exited) return;
  h.proc.kill();
  for (let i = 0; i < 80 && !h.exited; i += 1) await sleep(125);
  if (!h.exited) throw new CouldNotLook(`the server from boot ${h.label} did not exit`);
}

// ── the stores on disk ─────────────────────────────────────────────────────────────────────────────
const REC = path.join(DATA_DIR, "crm-records.json"); const NOTIFS = path.join(DATA_DIR, "notifications.json");
const DELIVERY_FILE = path.join(DATA_DIR, "engagements.json");
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return undefined; } };
const readText = (p) => { try { return fs.readFileSync(p, "utf8"); } catch { return null; } };
const listOf = (p) => { const v = readJson(p); return Array.isArray(v) ? v : []; };
const records = () => listOf(REC);
const recById = (id) => records().find((r) => r && r.id === id) || null;
const versionOf = (id) => recById(id)?.version ?? null;   // an INPUT (the version to send), read from disk
const deliveryRows = () => listOf(DELIVERY_FILE);
const rowsFor = (engagementId) => deliveryRows().filter((r) => r && r.origin === "crm" && Number(r.crmEngagementId) === engagementId);
const pmNotes = () => listOf(NOTIFS).filter((n) => n?.type === "crm_project_manager");
async function eventually(read, ok, ms = 2000) {
  let v = read();
  for (let t = 0; t < ms && !ok(v); t += 100) { await sleep(100); v = read(); }
  return v;
}

// ── the handover: route 13, the background attempt, the queue ─────────────────────────────────────
const CRM = "/integrations/crm";
const HANDOVERS = `${CRM}/handovers`;
const handoverUrl = (id) => `${HANDOVERS}/${id}`;
const opp = (id, tail = "") => `${CRM}/opportunities/${id}${tail}`;
// The dialog's body: the version read from disk, company 2, the Project Manager, create the contact in Odoo.
const handover = (who, id, pm, extra = {}) => call(who, "POST", handoverUrl(id), { version: versionOf(id), companyId: CO.TWO,
  projectManagerAccountId: pm, partner: { create: true }, ...extra });
const TERMINAL = ["created", "already_existed", "failed", "refused"];
const DONE = ["created", "already_existed"];
const attemptClosed = (h) => { const list = Array.isArray(h?.attempts) ? h.attempts : []; const a = list[list.length - 1]; return !a || a.endedAt != null || a.result != null; };
async function settle(id, ms = 60000) {
  let h = await eventually(() => recById(id)?.handover ?? null, (v) => Boolean(v) && TERMINAL.includes(v.state) && attemptClosed(v), ms);
  if (h && DONE.includes(h.state)) h = await eventually(() => recById(id)?.handover ?? null, (v) => v?.outcome?.notified != null, 5000);
  await quiet();
  return recById(id)?.handover ?? null;
}
const afterPost = async (r, id) => (r.status === 202 ? settle(id) : recById(id)?.handover ?? null);
const queueRowOf = (r, id) => { for (const c of r.json?.clients || []) for (const e of c.engagements || []) if (e?.id === id) return e; return null; };
const queueIds = (r) => (r.json?.clients || []).flatMap((c) => (c.engagements || []).map((e) => e?.id)).sort((a, b) => a - b);
const doneHas = (r, id) => (r.json?.done || []).some((d) => d?.id === id);
const partnerMarker = (clientId) => `[[KZCRM|client:${clientId}]]`;
const projectMarker = (engagementId, deliveryId) => `[[KZCRM|eng:${engagementId}|delivery:${deliveryId}]]`;
const importFrom = (rel) => import(pathToFileURL(path.join(APP, ...rel.split("/"))).href);
const safe = (fn) => { try { return fn(); } catch (e) { return `threw ${String(e?.message || e).slice(0, 80)}`; } };

let exitCode = 0;
try {
  if (!fs.existsSync(path.join(APP, "server", "index.js"))) throw new CouldNotLook(`no server/index.js under CRM_APP=${APP}`);
  // SAFETY: the server calls dotenv. A .env in the app root could carry a real Odoo host and credentials.
  if (fs.existsSync(path.join(APP, ".env"))) throw new CouldNotLook(`a .env file exists in the app root (${APP}); the server would load it. Move it, then run again.`);
  const core = await importFrom("server/crm-core.mjs");
  const model = await importFrom("shared/company-role-model.mjs");
  const split = await importFrom("server/role-split.mjs");
  const nameKey = typeof core.normalizeClientName === "function" ? core.normalizeClientName : null;
  if (!nameKey) throw new CouldNotLook("server/crm-core.mjs does not export normalizeClientName (the client fixture needs its key)");
  for (const [mod, name] of [[model, "positionForTitle"], [model, "resolveCapabilities"], [split, "planRoleSplit"], [split, "applyRoleSplitInMemory"],
    [core, "crmPmEligible"], [core, "crmOdooScopeDecision"]]) {
    if (typeof mod[name] !== "function") throw new CouldNotLook(`the tree under test does not export ${name}`);
  }

  // ══ the fixture: the pre-split stores, then the role split by the SHIPPED planner ════════════════════
  const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
  const accounts = PEOPLE.map((p) => ({ id: p.id, name: p.name, email: email(p), role: p.position, position: p.position, roleKey: p.roleKey,
    roleTemplateKey: p.roleTemplateKey, ...(p.companyId ? { companyId: p.companyId } : {}), capabilityOverrides: { allow: [], deny: [] }, rosterListed: false,
    allowedPages: null, clientId: null, capabilities: [], status: "active", passwordHash: hash(PW), createdAt: iso(60), invitedBy: "crm-bm harness" }));
  const rolesFixture = path.join(APP, "docs", "fixtures", "settings-admin-only-live-roles-2026-09-19.json");
  if (!fs.existsSync(rolesFixture)) throw new CouldNotLook("the live roles fixture (settings-admin-only-live-roles-2026-09-19.json) is missing");
  const roles = JSON.parse(fs.readFileSync(rolesFixture, "utf8"));
  const plan = split.planRoleSplit({ accounts, roles, companyIds: { [FIRM_ONE]: CO.ONE, [FIRM_TWO]: CO.TWO }, appliedMigrations: [], roster: null });
  split.applyRoleSplitInMemory(plan, { accounts, roles });
  const acct = (key) => accounts.find((a) => a.id === BY[key].id);

  console.log("== P pure (the shipped functions, imported)");
  const posOf = (title) => safe(() => { const p = model.positionForTitle(FIRM_TWO, title); return p ? `${p.key.replace(FIRM_TWO, "two")}/${p.templateKey}` : "none"; });
  check("P1 the company-2 titles map to their positions: Team Leader staff_oversight; the two assigning positions; Sr. Accountant staff_senior",
    ["two.sr_accountant_team_leader/staff_oversight", "two.head_of_partnerships_and_operations/partnerships_operations",
      "two.business_operations_executive/business_operations", "two.sr_accountant/staff_senior"],
    [posOf(TITLE.TL), posOf(TITLE.HOP), posOf(TITLE.BOE), posOf(TITLE.SR)]);
  const unexpected = (plan.refusals || []).filter((r) => !/dormant account to disable\) does not exist|no roster sheet was given/.test(r));
  const changed = (plan.people || []).filter((p) => p.gained.length || p.lost.length).map((p) => p.id);
  check("P2 the split fixture (planRoleSplit): refused only for the missing dormant account and roster sheet; no account gains or loses a capability; no disable",
    "unexpected=0 changed=[] disable=null", `unexpected=${unexpected.length ? J(unexpected) : 0} changed=${J(changed)} disable=${J(plan.disable)}`);
  check("P2 ...every fixture account but the Administrator is on its own position row, and 20 position rows were added",
    { positioned: PEOPLE.filter((p) => p.key !== "admin").map((p) => model.positionForTitle(p.companyId === CO.ONE ? FIRM_ONE : FIRM_TWO, p.position)?.key ?? null), rows: 20 },
    { positioned: PEOPLE.filter((p) => p.key !== "admin").map((p) => acct(p.key)?.positionKey ?? null), rows: roles.filter((r) => r?.positionOf).length });
  const CRM_KEYS = ["crmPipeline", "crmFull", "crmStartWork", "crmSign", "crmHandover", "crmAssignPm"];
  const crmKeysOf = (key) => safe(() => CRM_KEYS.filter((k) => model.resolveCapabilities(acct(key), roles).includes(k)));
  check("P3 resolveCapabilities on the split stores: company 2's Head of Partnerships and Business Operations Executive hold the six CRM keys; the Team Leader, the Sr. Accountant and company 1's Tax Manager hold none",
    [CRM_KEYS, CRM_KEYS, [], [], []], [crmKeysOf("bmhop"), crmKeysOf("bmboe"), crmKeysOf("bmtl"), crmKeysOf("bmsr"), crmKeysOf("kztm")]);
  const elig = (account, companyId) => safe(() => core.crmPmEligible(account, companyId));
  check("P4 crmPmEligible: the Team Leader in company 2 yes; in company 1 no; invited no; titled Team Leader with a staff_senior template no; company 1's Tax Manager for company 2 no; company 2's Sr. Accountant no",
    [true, false, false, false, false, false],
    [elig(acct("bmtl"), CO.TWO), elig(acct("bmtl"), CO.ONE), elig({ ...acct("bmtl"), status: "invited" }, CO.TWO),
      elig({ ...acct("bmtl"), roleTemplateKey: "staff_senior" }, CO.TWO), elig(acct("kztm"), CO.TWO), elig(acct("bmsr"), CO.TWO)]);
  const PM2 = "[[KZCRM|client:9]]"; const PJ2 = "[[KZCRM|eng:21|delivery:61]]";
  const scope2 = () => ({ companyId: CO.TWO, partnerId: 7201, pmUid: UID.BMTL, partnerMarker: PM2, projectMarker: PJ2, allowPartnerCreate: true,
    allowProjectCreate: true, deliveryEngagementId: 61, projectId: null, createdProjectIds: [], created: { partner: 0, project: 0 } });
  const projectVals = (extra = {}) => ({ name: "Harness Pure Project", partner_id: 7201, user_id: UID.BMTL, date_start: false, date: false,
    allow_milestones: false, company_id: CO.TWO, description: PJ2, ...extra });
  const partnerVals = (extra = {}) => ({ name: "Harness Pure Client", is_company: true, customer_rank: 1, company_id: CO.TWO, comment: PM2, ...extra });
  const dword = (d) => (d?.ok === true ? "ok" : d?.ok === false ? `refused ${d.code}` : `answer ${J(d).slice(0, 60)}`);
  const decide = (m, method, args, scope = scope2()) => safe(() => dword(core.crmOdooScopeDecision(scope, { model: m, method, args, switchOn: true })));
  check("P5 crmOdooScopeDecision on a company-2 scope: the right project and contact creates allowed; a company-1 project, a company-1 contact and a task in a company-1 project refused",
    ["ok", "ok", "refused PROJECT_VALUES", "refused PARTNER_VALUES", "refused WRONG_PROJECT"],
    [decide("project.project", "create", [projectVals()]), decide("res.partner", "create", [partnerVals()]),
      decide("project.project", "create", [projectVals({ company_id: CO.ONE })]), decide("res.partner", "create", [partnerVals({ company_id: CO.ONE })]),
      decide("project.task", "create", [{ name: "Harness task", project_id: PROJECT.DONE }], { ...scope2(), projectId: 60099 })]);

  // The stores, written before the boot: the split applied (its ledger entry), company 1's CRM and delivery records.
  fs.mkdirSync(DATA_DIR, { recursive: true }); fs.mkdirSync(SESSION_DIR, { recursive: true });
  fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify(accounts, null, 1));
  fs.writeFileSync(path.join(DATA_DIR, "roles.json"), JSON.stringify(roles, null, 1));
  fs.writeFileSync(path.join(DATA_DIR, "role-migrations.json"), JSON.stringify([split.ROLE_SPLIT_MIGRATION_ID]));
  fs.writeFileSync(path.join(DATA_DIR, "account-sequence.json"), JSON.stringify({ highWater: Math.max(...PEOPLE.map((p) => p.id)) }));
  fs.writeFileSync(path.join(DATA_DIR, "service-templates.json"), JSON.stringify(TEMPLATES, null, 1));
  const clientRecord = ([id, name, partnerId]) => ({ kind: "client", id, companyId: CO.ONE, name, nameKey: nameKey(name), dubai: false,
    clientHandlerAccountId: BY.kzhop.id, odooPartnerId: partnerId, archived: false, version: 1, createdAt: iso(40), createdByAccountId: 1, updatedAt: iso(40), updatedByAccountId: 1 });
  const KZ_RECORDS = [...KZ_CLIENTS.map(clientRecord), ...KZ_ENGAGEMENTS];
  fs.writeFileSync(REC, JSON.stringify(KZ_RECORDS, null, 1));
  fs.writeFileSync(path.join(DATA_DIR, "crm-sequence.json"), JSON.stringify({ highWater: SEED_HIGH }));
  fs.writeFileSync(DELIVERY_FILE, JSON.stringify(DELIVERY, null, 2));
  fs.writeFileSync(path.join(DATA_DIR, "engagement-project-recovery.json"), JSON.stringify([]));
  fs.writeFileSync(path.join(DATA_DIR, "engagement-project-recovery-state.json"), JSON.stringify({ version: 1, initialized: true }));
  const clientRec = (id) => records().find((r) => r?.kind === "client" && r.id === id) || null;

  if (!(await portFree(PORTS.MOCK))) throw new CouldNotLook(`port ${PORTS.MOCK} (the mock) is taken by another process. Free it, then run again.`);
  await new Promise((resolve, reject) => { mockServer.once("error", reject); mockServer.listen(PORTS.MOCK, "127.0.0.1", resolve); });

  // ══ boot A ══════════════════════════════════════════════════════════════════════════════════════
  console.log("== boot A (CRM_ROLLOUT=all, CRM_HANDOVER_ODOO_WRITES=on)");
  await boot("A", PORTS.A);
  console.log("== 1 the boot lines");
  const gateLines = server.logs.split(/\r?\n/).filter((l) => l.includes("[odoo-write-gate]"));
  const splitLine = await logLine("[role-split]");
  check("1 rollout=all; handover Odoo writes=on; the split applied with 0 accounts naming a missing row; the environment write gate PERMITS writes",
    ["[crm] rollout=all", "[crm] handover Odoo writes=on", "applied dangling=0", "PERMITTED"],
    [(await logLine("[crm] rollout=")).match(/^\[crm\] rollout=\w+/)?.[0] ?? "(no rollout line)", await logLine("[crm] handover Odoo writes="),
      `${/\[role-split\] applied:/.test(splitLine) ? "applied" : splitLine} dangling=${(/; (\d+) naming a row that does not exist/.exec(splitLine) || [])[1] ?? "?"}`,
      /verdict=PERMITTED/.test(gateLines[0] || "") ? "PERMITTED" : "not permitted"]);

  console.log("== 2 the sale in company 2, through the API");
  const h2 = await call("bmhop", "GET", `${CRM}/client-handlers?companyId=${CO.TWO}`);
  check("2 the Client Handler list for company 2: its two CRM positions only (no Team Leader, no Sr. Accountant, no company-1 account, not the Administrator)",
    `200 ${J([BY.bmhop.id, BY.bmboe.id])}`, `${h2.status} ${J((h2.json?.handlers || []).map((x) => x.id).sort((a, b) => a - b))}`);
  const m2a = snap();
  const adminClient = await call("admin", "POST", `${CRM}/clients`, { companyId: CO.TWO, name: BM_CLIENT, clientHandlerAccountId: BY.admin.id });
  check("2 the Administrator (no company) named as company 2's Client Handler: 400 HANDLER_INVALID, zero Odoo calls, no record",
    "400 HANDLER_INVALID calls=0 records=4", `${ans(adminClient)} calls=${mock.rpc - m2a.rpc} records=${records().length}`);
  const m2b = snap();
  const c2 = await call("bmhop", "POST", `${CRM}/clients`, { companyId: CO.TWO, name: BM_CLIENT, clientHandlerAccountId: BY.bmhop.id });
  const C = Number.isSafeInteger(c2.json?.client?.id) ? c2.json.client.id : null;
  const scan2 = callsFrom(m2b).find((c) => c.model === "res.partner" && c.method === "search_read" && leafOf(c, "name", "ilike"));
  check("2 company 2's Head of Partnerships creates the client: 201 in company 2, unlinked; its Odoo search asked company 2 only, so company 1's contact of the same name did not block it; no Odoo write",
    `201 company=2 odooPartnerId=null search=${J(["company_id", "=", 2])} writes=0`,
    `${c2.status} company=${c2.json?.client?.companyId} odooPartnerId=${J(c2.json?.client?.odooPartnerId)} search=${J(scan2 ? leafOf(scan2, "company_id", "=") : "none")} writes=${writesFrom(m2b).length}`);
  if (!C) throw new CouldNotLook(`the company-2 client was not created (${ans(c2)}); nothing below can run`);
  const o2 = await call("bmhop", "POST", `${CRM}/opportunities`, { companyId: CO.TWO, clientId: C, source: "referral",
    services: [{ templateId: T.ONE, type: "one_time", basis: "total", amount: 20000, currency: "EGP" }] });
  const O = Number.isSafeInteger(o2.json?.opportunities?.[0]?.id) ? o2.json.opportunities[0].id : null;
  const won = O ? await call("bmhop", "POST", opp(O, "/stage"), { version: versionOf(O), companyId: CO.TWO, to: "won", term: { end: ONE_END } }) : { status: "-" };
  const sw = O ? await call("bmhop", "POST", opp(O, "/start-work"), { version: versionOf(O), companyId: CO.TWO }) : { status: "-" };
  const E = Number.isSafeInteger(sw.json?.engagement?.id) ? sw.json.engagement.id : null;
  const sg = O && E ? await call("bmhop", "POST", opp(O, "/sign"), { version: versionOf(O), companyId: CO.TWO, engagementVersion: versionOf(E) }) : { status: "-" };
  const e2 = E ? recById(E) : null;
  check("2 the deal: created 201; Won 200; Start work 201; Sign 200; the engagement is active, one-time, in company 2, for the client, its handover queued",
    `201 200 201 200 active one_time company=2 client=${C} handover=queued`,
    `${o2.status} ${won.status} ${sw.status} ${sg.status} ${e2?.state} ${e2?.sale?.type} company=${e2?.companyId} client=${e2?.clientId} handover=${e2?.handover?.state}`);
  if (!E || e2?.state !== "active") throw new CouldNotLook(`the company-2 engagement is not signed (${ans(sg)}); nothing below can run`);

  console.log("== 3 the queue and Workload (company 2's Business Operations Executive)");
  const q3 = await call("bmboe", "GET", `${HANDOVERS}?companyId=${CO.TWO}`);
  check("3 the queue for company 2: odooWrites on, mayAssign, and only the company-2 engagement (company 1's queued one is not listed)",
    `200 companyId=2 odooWrites=on mayAssign=true waiting=${J([E])}`, `${q3.status} companyId=${q3.json?.companyId} odooWrites=${q3.json?.odooWrites} mayAssign=${q3.json?.mayAssign} waiting=${J(queueIds(q3))}`);
  const w3 = await call("bmboe", "GET", `${CRM}/workload?companyId=${CO.TWO}`);
  const people3 = (w3.json?.people || []).map((p) => `${p.accountId}:${p.link}/${p.odooUserInCompany}`).sort();
  check("3 Workload for company 2: the pool is the two Team Leaders (not the Sr. Accountant, not company 1's Tax Manager); one linked in company 2, one linked outside it; Odoo available",
    `200 poolEmpty=false odoo=true people=${J([`${BY.bmtl.id}:linked/true`, `${BY.bmtlx.id}:linked/false`])}`,
    `${w3.status} poolEmpty=${w3.json?.poolEmpty} odoo=${w3.json?.odoo?.available} people=${J(people3)}`);
  const m3 = snap();
  const v3 = versionOf(KE.QUEUED);
  const kz3 = await call("bmboe", "POST", handoverUrl(KE.QUEUED), { version: v3, companyId: CO.TWO, projectManagerAccountId: BY.bmtl.id, partner: { create: true } });
  const kzq3 = await call("bmboe", "GET", `${HANDOVERS}?companyId=${CO.ONE}`);
  check("3 company 1 from company 2's seat: route 13 on company 1's queued engagement 404 NOT_FOUND; its queue 403 COMPANY_MISMATCH; zero Odoo calls; the engagement unchanged",
    `404 NOT_FOUND 403 COMPANY_MISMATCH calls=0 version=${v3} queued`, `${ans(kz3)} ${ans(kzq3)} calls=${mock.rpc - m3.rpc} version=${versionOf(KE.QUEUED)} ${recById(KE.QUEUED)?.handover?.state}`);

  console.log("== 4 refusals before any write");
  const engText4 = readText(DELIVERY_FILE);
  const REF = [
    { label: "4a company 1's Tax Manager as the PM (its Odoo user even sees company 2)", pm: BY.kztm.id, code: "PM_NOT_ELIGIBLE", answer: "200 refused", zeroCalls: true },
    { label: "4b company 2's Sr. Accountant (template staff_senior) as the PM", pm: BY.bmsr.id, code: "PM_NOT_ELIGIBLE", answer: "200 refused", zeroCalls: true },
    { label: "4c the integration user without company 2", pm: BY.bmtl.id, code: "ODOO_COMPANY_NOT_VISIBLE", answer: "202 started",
      before: () => { mock.tables["res.users"].find((u) => u.id === UID.INTEGRATION).company_ids = [1]; },
      after: () => { mock.tables["res.users"].find((u) => u.id === UID.INTEGRATION).company_ids = [1, 2]; } },
    { label: "4d a company-2 Team Leader whose Odoo user lacks company 2", pm: BY.bmtlx.id, code: "PM_WRONG_COMPANY", answer: "202 started" },
  ];
  for (const c of REF) {
    const m = snap();
    // A route-13 refusal is committed with one version bump. 4a and 4b refuse with the same code, so the bump ties
    // the refusal on disk to THIS row's call, not to the previous row's.
    const v0 = versionOf(E);
    let r; let h;
    try { c.before?.(); r = await handover("bmboe", E, c.pm); h = await afterPost(r, E); } finally { c.after?.(); }
    const calls = mock.rpc - m.rpc;
    const bump = Number.isSafeInteger(v0) && Number.isSafeInteger(versionOf(E)) ? versionOf(E) - v0 : "?";
    check(`${c.label}: recorded refused with its code; zero Odoo writes${c.zeroCalls ? " (zero Odoo calls; the engagement's version bumped once, by this call)" : ""}; no delivery row; the client unlinked`,
      `${c.answer} refused ${c.code} writes=0${c.zeroCalls ? " calls=0 bump=1" : ""} rows=0 odooPartnerId=null`,
      `${r.status} ${r.json?.result ?? r.code ?? "-"} ${h?.state} ${h?.outcome?.code} writes=${writeWord(writesFrom(m))}${c.zeroCalls ? ` calls=${calls} bump=${bump}` : ""} rows=${rowsFor(E).length} odooPartnerId=${J(clientRec(C)?.odooPartnerId)}`);
  }
  check("4 ...after the four refusals: engagements.json byte-identical; no Odoo write at all so far", "unchanged writes=0",
    `${readText(DELIVERY_FILE) === engText4 ? "unchanged" : "changed"} writes=${writeWord(mock.writes)}`);

  console.log("== 5 the handover (company 2's Business Operations Executive, the Team Leader as PM)");
  const m5 = snap();
  const t5 = await handover("bmboe", E, BY.bmtl.id);
  const h5 = await afterPost(t5, E);
  const w5 = writesFrom(m5); const c5 = callsFrom(m5);
  check("5 route 13: 202 started, and the attempt ends created", "202 started created",
    `${t5.status} ${t5.json?.result} ${h5?.state}${h5?.outcome?.code ? ` (${h5.outcome.code})` : ""}`);
  const pMarker = partnerMarker(C);
  const partnerCreates = createsOf(w5, "res.partner");
  const firstPartnerCreate = partnerCreates[0]?.seq ?? Infinity;
  const markerSearch = c5.find((c) => c.model === "res.partner" && c.method === "search_read" && c.seq < firstPartnerCreate && leafOf(c, "comment", "like")?.[2] === pMarker);
  check("5 ...before the contact create, the marker search_read in company 2 answered 0 rows",
    `company=${J(["company_id", "=", 2])} rows=0`, markerSearch ? `company=${J(leafOf(markerSearch, "company_id", "="))} rows=${markerSearch.resultCount}` : "no marker search before the create");
  const pv = partnerCreates.length === 1 ? valuesOf(partnerCreates[0]) : {};
  const Q = partnerCreates.length === 1 ? Number(partnerCreates[0].result) : null;
  check("5 ...exactly one contact create: a company, company_id 2, the client's marker; the client is linked to it (not to company 1's contact of the same name)",
    `1 is_company=true company_id=2 comment=${pMarker} odooPartnerId=${Q}`,
    `${partnerCreates.length} is_company=${pv.is_company} company_id=${pv.company_id} comment=${pv.comment} odooPartnerId=${clientRec(C)?.odooPartnerId}`);
  const row5 = rowsFor(E)[0] || null;
  const jMarker = row5 ? projectMarker(E, row5.id) : "(no delivery row)";
  const projectCreates = createsOf(w5, "project.project");
  const prv = projectCreates.length === 1 ? valuesOf(projectCreates[0]) : {};
  const Pid = projectCreates.length === 1 ? Number(projectCreates[0].result) : null;
  const startDate = cairoDate(Date.parse(recById(E)?.workStartedAt));
  check(`5 ...exactly one project create: company_id 2, the new contact, user_id the Team Leader's Odoo uid (${UID.BMTL}), from the Cairo date work started to the agreed end, the marker in its description`,
    `1 company_id=2 partner_id=${Q} user_id=${UID.BMTL} date_start=${startDate} date=${ONE_END} marker=yes`,
    `${projectCreates.length} company_id=${prv.company_id} partner_id=${prv.partner_id} user_id=${prv.user_id} date_start=${prv.date_start} date=${prv.date} marker=${typeof prv.description === "string" && prv.description.includes(jMarker) ? "yes" : "no"}`);
  const tasks5 = Pid ? tasksIn(Pid) : [];
  const outside5 = tasks5.filter((t) => !(typeof t.date_deadline === "string" && t.date_deadline >= startDate && t.date_deadline <= ONE_END));
  check("5 ...the template's tasks, by name, in company 2, every deadline within [start, end]",
    `tasks=${J(taskNames(T.ONE).sort())} companies=[2] outside=0`,
    `tasks=${J(tasks5.map((t) => t.name).sort())} companies=${J([...new Set(tasks5.map((t) => m2oId(t.company_id)))])} outside=${outside5.length}`);
  check(`5 ...one delivery row: origin crm, companyId 2, the new contact, managerId ${UID.BMTL}, the PM's account, one_time, active, the project, the marker`,
    `rows=1 origin=crm companyId=2 clientId=${Q} managerId=${UID.BMTL} pmAccount=${BY.bmtl.id} one_time active projectId=${Pid} marker=${jMarker}`,
    `rows=${rowsFor(E).length} origin=${row5?.origin} companyId=${row5?.companyId} clientId=${row5?.clientId} managerId=${row5?.managerId} pmAccount=${row5?.projectManagerAccountId} ${row5?.type} ${row5?.status} projectId=${row5?.projectId} marker=${row5?.projectMarker}`);
  check("5 ...the handover records the delivery row, the project and the contact; tasks created = expected",
    `delivery=${row5?.id} project=${Pid} contact=${Q} tasks=${taskCount(T.ONE)}/${taskCount(T.ONE)}`,
    `delivery=${h5?.deliveryEngagementId} project=${h5?.odooProjectId} contact=${h5?.odooPartnerId} tasks=${h5?.outcome?.tasks?.created}/${h5?.outcome?.tasks?.expected}`);
  // Every write of the attempt, against the scope it must stay inside.
  const inScope = (w) => {
    const v = valuesOf(w);
    if (w.method !== "create") return false;
    switch (w.model) {
      case "res.partner": return Number(v.company_id) === CO.TWO && v.is_company === true && v.comment === pMarker;
      case "project.project": return Number(v.company_id) === CO.TWO && Number(v.partner_id) === Q && Number(v.user_id) === UID.BMTL && String(v.description).includes(jMarker);
      case "project.task.type": return J(v.project_ids) === J([[4, Pid]]);
      case "project.task": case "project.milestone": return Number(v.project_id) === Pid;
      default: return false;
    }
  };
  const byKind = (list) => Object.entries(list.reduce((acc, w) => ({ ...acc, [`${w.model}.${w.method}`]: (acc[`${w.model}.${w.method}`] || 0) + 1 }), {}))
    .map(([k, n]) => `${k}=${n}`).sort().join(" ");
  const stages5 = mock.tables["project.task.type"].filter((s) => (s.project_ids || []).includes(Pid)).length;
  check("5 ...every Odoo write of the attempt is inside the scope (the contact in company 2; the project with company 2, the contact, the PM; stages, tasks and milestones only in that project); the gate refused nothing",
    `outside=none creates: project.project.create=1 project.task.create=${taskCount(T.ONE)} project.task.type.create=${stages5} res.partner.create=1 gateRefusals=0`,
    `outside=${w5.filter((w) => !inScope(w)).map((w) => `${w.model}.${w.method}`).join(",") || "none"} creates: ${byKind(w5)} gateRefusals=${(server.logs.match(/\[crm\] refused an Odoo/g) || []).length}`);
  const notes5 = pmNotes().filter((n) => String(n.dedupeKey || "").startsWith(`crm:engagement:${E}:`));
  check("5 ...the Project Manager is notified once, by account id (the CRM is released to everyone); the outcome says sent",
    `1 target=${BY.bmtl.id} notified=sent`, `${notes5.length} target=${notes5.map((n) => n.targetAccountId).join(",")} notified=${h5?.outcome?.notified}`);
  const q5 = await call("bmboe", "GET", `${HANDOVERS}?companyId=${CO.TWO}`);
  const w5b = await call("bmboe", "GET", `${CRM}/workload?companyId=${CO.TWO}`);
  const tl5 = (w5b.json?.people || []).find((p) => p.accountId === BY.bmtl.id) || null;
  check("5 ...the queue: the engagement is done, no longer waiting; Workload: the Team Leader owns one project in company 2",
    "done=yes waiting=no ownedProjects=1", `done=${doneHas(q5, E) ? "yes" : "no"} waiting=${queueRowOf(q5, E) ? "yes" : "no"} ownedProjects=${tl5?.ownedProjects}`);

  console.log("== 6 company 1 untouched");
  const kzNow = records().filter((r) => r?.companyId === CO.ONE);
  check("6 company 1's CRM records (its clients, its queued handover with no attempt, its delivered one) canonical-equal to the seed",
    J(canon(KZ_RECORDS)), J(canon(kzNow)));
  // Company 1 only: equality with the seed also rules out a row added in company 1.
  const kzRows = deliveryRows().filter((r) => Number(r?.companyId) === CO.ONE);
  check("6 ...company 1's delivery rows canonical-equal to the seed (none changed, none added in company 1)", J(canon(DELIVERY)), J(canon(kzRows)));
  const changedSeed = Object.entries(SEEDED).flatMap(([m, list]) => list.filter((r) => J(canon((mock.tables[m] || []).find((x) => x.id === r.id) ?? null)) !== J(canon(r))).map((r) => `${m}#${r.id}`));
  const added = Object.entries(mock.tables).flatMap(([m, list]) => list.filter((r) => !SEEDED[m].some((s) => s.id === r.id)).map((r) => ({ m, r })));
  // An added record's company: its own company_id, or, for a stage or a milestone (no company field), the companies
  // of the projects it is linked to.
  const projectCompanyOf = (pid) => m2oId(mock.tables["project.project"].find((p) => p.id === Number(pid))?.company_id ?? null);
  const companiesOf = ({ m, r }) => (m === "project.task.type" ? (Array.isArray(r.project_ids) ? r.project_ids : []).map(projectCompanyOf)
    : m === "project.milestone" ? [projectCompanyOf(m2oId(r.project_id))] : [m2oId(r.company_id)]);
  const addedInOne = added.filter((x) => companiesOf(x).includes(CO.ONE)).map(({ m, r }) => `${m}#${r.id}`);
  check("6 ...every Odoo record that existed before the run is unchanged (company 1's contacts, projects and task, the users; the integration user restored after 4c), and the run added no Odoo record in company 1 (by its company, or by a link to a company-1 project)",
    "changed=none addedInCompany1=none", `changed=${changedSeed.join(",") || "none"} addedInCompany1=${addedInOne.join(",") || "none"}`);
  // Company 2's side, graded apart from company 1's.
  check("6 ...the run added exactly one delivery row, company 2's", `new=${J([CO.TWO])}`,
    `new=${J(deliveryRows().filter((r) => ![ROW.DONE, ROW.LEGACY].includes(Number(r?.id))).map((r) => r?.companyId ?? null))}`);
  const addedWord = added.map(({ m, r }) => (m === "project.task.type" ? `${m}:${J(r.project_ids)}` : `${m}:${m2oId(r.company_id)}`));
  const stageCount = Object.keys(tplById(T.ONE).stages).length;
  check("6 ...the run's Odoo additions are company 2's contact, project and tasks, and stages linked to that project alone",
    `added=${J(["project.project:2", `project.task.type:${J([Pid])}`, "project.task:2", "res.partner:2"])} counts=1/1/${taskCount(T.ONE)}/${stageCount}`,
    `added=${J([...new Set(addedWord)].sort())} counts=${["res.partner", "project.project", "project.task", "project.task.type"].map((m) => added.filter((x) => x.m === m).length).join("/")}`);
  check("6 ...the run's only Odoo writes were the handover's (none before it, none after it)", `${w5.length}`, `${mock.writes.length}`);

  console.log("== 7 the mock");
  check("7 the mock met no unknown model, field, operator or x2many command in the whole run", "none",
    mock.unknown.length ? [...new Set(mock.unknown.map((u) => u.what))].join("; ") : "none");
  await stop();

  const failed = rows.filter((ok) => !ok).length;
  console.log(`APP=${APP}  mock=:${PORTS.MOCK}  boot=:${PORTS.A}  run date ${TODAY}`);
  console.log(`crm-bm: ${rows.length - failed}/${rows.length} passed`);
  exitCode = failed ? 1 : 0;
} catch (e) {
  console.error(`${e instanceof CouldNotLook ? "COULD NOT LOOK" : "HARNESS ERROR"}: ${e?.stack && !(e instanceof CouldNotLook) ? e.stack : e?.message || e}`);
  exitCode = 2;
} finally {
  try { if (server && !server.exited) server.proc.kill(); } catch {}
  try { mockServer.close(); } catch {}
  await sleep(300);
  try { fs.rmSync(SCRATCH, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {}
  process.exit(exitCode);
}
