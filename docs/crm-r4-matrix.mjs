// NEW CRM, ROUNDS 4a AND 4b — the main-path matrix (fast track: the main path of each new feature, nothing more).
//
// The handover (route 13, POST /integrations/crm/handovers/:id), its background attempt, the queue (G7), the partner
// picker (G10) and the opt-in changes to the shared project creator, driven through the real server/index.js of the
// tree under test against a scratch DATA_DIR. Odoo is a loopback mock owned by this file and STATEFUL: res.users,
// res.company, res.partner, project.project, project.milestone, project.task, project.task.type and crm.tag are
// tables. A create adds a row (a many2one is stored as [id, name]; the x2many commands [6,0,ids], [4,id], [3,id] and
// [5] are applied), a write changes rows, an unlink removes them; search_read, read, search and search_count honour
// the domain (Polish notation, implicit AND; like/ilike on any text field; a domain that names `active`, as
// `active in [true, false]` does, switches the archived-record filter off). fields_get answers for every model.
// Every JSON-RPC request is counted and every execute_kw call is logged with its sequence number and the number of
// rows it answered, so the Odoo calls of one request can be graded. A model, field, operator or x2many command the
// mock does not know matches nothing and is logged (row 17). Three faults, armed by the harness and by nothing else:
//   hold(model, method)            the next matching call waits, unanswered, until the HARNESS releases it (never a
//                                  timer), so a second request is sent while the first is provably inside its create;
//   commitThenError(model, method) the next matching create is APPLIED, then answered HTTP 200 with a JSON-RPC error
//                                  that is not an authentication error (the server re-sends only on those,
//                                  server/index.js executeOdoo): the record exists in Odoo, the server saw a failure;
//   failOn(model, method, n)       the n-th matching call from now is refused and NOT applied.
// No .env is read (dotenv points at a path that does not exist); ODOO_URL passes through loopbackOdooUrl; ODOO_DB is
// the one allowlisted database, spelled in pieces, so the environment write gate itself PERMITS writes and every
// "no write" row measures the CRM's own stops; the company-pair variable names are spelled in pieces; every person,
// client and service is synthetic, and every email is @crm-r4.example.test.
//
// Rows. Boot 1 (CRM_HANDOVER_ODOO_WRITES unset, CRM_ROLLOUT=all, AUTO_MONTHLY_ENGAGEMENTS_ENABLED=false):
//   1   the switch line says writes=off; exactly one [odoo-write-gate] line, and it PERMITS writes
//   2   route 13 on E_ONE (PM 8, create): 200 waiting; the choice and ODOO_WRITES_OFF recorded; zero Odoo calls;
//       engagements.json unchanged; the client still unlinked; no notification
//   3   the queue: odooWrites off, mayAssign, the waiting row and its pre-fill keys
//   4   an active CRM delivery row: /materialize 409 CRM_ODOO_WRITES_OFF, PUT 409 CRM_DELIVERY_ROW, nothing changed
//   5   no Odoo write in the whole boot
// Boot 2 (the same DATA_DIR, CRM_HANDOVER_ODOO_WRITES=on):
//   6   the switch line says writes=on; refusals before any Odoo call: the Managing Partner 403, a CRM executive
//       403, the other company's Business Operations Executive 404
//   7   the refusal table: each case recorded refused with its code, zero writes, no delivery row, in the queue;
//       and the partner picker (G10) for the near-match case
//   8   one-time, partner created: created (the marker search first, one partner, one project with its company,
//       dates and marker, the template's tasks inside the term, the delivery row, the read-back, the done list)
//   9   recurring, linked by id: created (no partner create, the start date, a milestone per term month, tasks up to
//       this month)
//   10  route 13 again on a created handover: 200 already, zero Odoo calls
//   11  a race: the second POST while the first holds project.project.create is 409 HANDOVER_IN_PROGRESS; one
//       project, one delivery row, the tasks once
//   12  two engagements of one unlinked client: 409 HANDOVER_BUSY while the first holds res.partner.create
//   13  commit-then-error on (a) the project and (b) the partner: failed, retry-safe, and the retry adopts the record
//       by its marker; one create in total; (c) the project committed under one PM, then a retry with ANOTHER PM:
//       refused before adoption (PROJECT_OTHER_PM, retry-safe, no task, the PM not locked), and a retry with the first
//       PM adopts it
//   14  an error on the 3rd task create: failed at the tasks step, the row pending, W4 refused; the retry completes
//       the batch; W4 then passes
//   15  the template by id (C2): rename it, and a /materialize dry run still expects its tasks
//   18  repeat work: complete E_ONE, follow it up with the same service, Won, Start work, hand over: created
//   16  the Project Manager is notified once per engagement, by account id; no broadcast
//   17  the mock met no unknown model, field, operator or command
// Pure (the shipped functions of server/crm-core.mjs, imported):
//   P1  switch off: every write refused, every read allowed
//   P2  the scope decision refuses a wrong company or partner, a null project marker, a second project, a foreign
//       unlink, a task for another project, a crm.lead write and a partner without its marker (beside allowed controls)
//   P3  decideHandoverClaim: the states, the body, the partner mode from the stored client, the PM lock
//   P4  the refusal state and the W3/W4 predicates
//
// Run:  node docs/crm-r4-matrix.mjs        Env: CRM_APP (app under test; default the repo holding this file)
// Exit: 0 every row passes · 1 a row fails · 2 could not look (setup, a boot, or the fixture sign-in failed).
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
const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), "crm-r4-"));
const DATA_DIR = path.join(SCRATCH, "data"); const SESSION_DIR = path.join(SCRATCH, "sessions");
// A per-run password: a server this run did not spawn holds no account with it (the identity check in boot()).
const PW = `CrmR4-${crypto.randomBytes(9).toString("hex")}!`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((resolve, reject) => { const s = net.createServer(); s.once("error", reject); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const J = (v) => JSON.stringify(v === undefined ? null : v);
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
class CouldNotLook extends Error {}

const rows = [];
function check(name, want, got) {
  const w = J(want); const g = J(got); const ok = w === g;
  rows.push(ok); console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  want=${w} got=${g}`}`);
}

// ── dates ──────────────────────────────────────────────────────────────────────────────────────────
// "Today" and a timestamp's date in the CRM's zone (Q34), from the clock; "this month" the way the delivery core
// computes it (server/index.js ymCurrent: the server's local time), since the recurring batches follow that.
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
const ymAdd = (ym, n) => { const [y, m] = String(ym).split("-").map(Number); const d = new Date(Date.UTC(y, (m - 1) + n, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };
const CURRENT_YM = (() => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 7); })();
const PREV_YM = ymAdd(CURRENT_YM, -1);
const WORK_STARTED = iso(10); const SIGNED = iso(5);
const ONE_START = cairoDate(Date.parse(WORK_STARTED));   // a one-off's project start: the Cairo date work started (Q71)
const ONE_END = shiftDay(TODAY, 60);                     // the end agreed in the sale

// ── fixture people (emails <key>@crm-r4.example.test: no _ % or backslash, so an =ilike needs no escape) ──
const PEOPLE = [
  { key: "admin", id: 1, name: "Harness Administrator", roleKey: "admin", position: "Administrator" },
  { key: "ceo", id: 2, name: "Harness Managing Partner", roleKey: "ceo", roleTemplateKey: "company_ceo", companyId: 1, position: "Managing Partner" },
  { key: "coo", id: 3, name: "Harness Head of Partnerships", roleKey: "coo", roleTemplateKey: "partnerships_operations", companyId: 1, position: "Head of Partnerships & Operations" },
  { key: "se", id: 4, name: "Harness Senior Executive", roleKey: "operations", roleTemplateKey: "crm_executive", companyId: 1, position: "Sr. Executive - Strategic Partnerships & Executive Office" },
  { key: "boe1", id: 6, name: "Harness Business Ops One", roleKey: "operations", roleTemplateKey: "business_operations", companyId: 1, position: "Business Operations Executive" },
  { key: "om", id: 7, name: "Harness Operations Manager", roleKey: "operations", roleTemplateKey: "operations_manager", companyId: 1, position: "Operations Manager - Audit & Tax" },
  { key: "tm", id: 8, name: "Harness Tax Manager", roleKey: "manager", roleTemplateKey: "staff_oversight", companyId: 1, position: "Tax Manager" },
  { key: "ts", id: 9, name: "Harness Tax Supervisor", roleKey: "manager", roleTemplateKey: "staff_oversight", companyId: 1, position: "Tax Supervisor" },
  { key: "pipe", id: 11, name: "Harness Pipeline Only", roleKey: "operations", roleTemplateKey: "crm_executive", companyId: 1, position: "Sr. Executive - Strategic Partnerships & Executive Office", deny: ["crmFull"] },
  { key: "nostart", id: 12, name: "Harness No Start Work", roleKey: "operations", roleTemplateKey: "crm_executive", companyId: 1, position: "Sr. Executive - Strategic Partnerships & Executive Office", deny: ["crmStartWork"] },
  { key: "boe2", id: 14, name: "Harness Business Ops Two", roleKey: "operations", roleTemplateKey: "business_operations", companyId: 2, position: "Business Operations Executive" },
  { key: "hoonly", id: 15, name: "Harness Handover Only", roleKey: "operations", roleTemplateKey: "business_operations", companyId: 1, position: "Business Operations Executive",
    deny: ["crmPipeline", "crmFull", "crmStartWork", "crmSign"] },
  { key: "satl", id: 18, name: "Harness Team Leader", roleKey: "manager", roleTemplateKey: "staff_oversight", companyId: 2, position: "Sr. Accountant - Team Leader" },
  // Round 4: a company-1 Project Manager whose Odoo user belongs to company 2 only (PM_WRONG_COMPANY).
  { key: "pmabroad", id: 19, name: "Harness Supervisor Abroad", roleKey: "manager", roleTemplateKey: "staff_oversight", companyId: 1, position: "Tax Supervisor" },
  // Round 4 (row 13c): a second linked company-1 Project Manager; its email is the login of Odoo user 33.
  { key: "colleague", id: 20, name: "Harness Second Supervisor", roleKey: "manager", roleTemplateKey: "staff_oversight", companyId: 1, position: "Tax Supervisor" },
];
const BY = Object.fromEntries(PEOPLE.map((p) => [p.key, p]));
const email = (p) => `${p.key}@crm-r4.example.test`;

// ── templates: a DECOY first (a name lookup that falls back lands on it), T.ONE, T.REC, and T.GONE (a clone of a
// template that does not exist) ──
const tplId = (hex2) => `tpl_${hex2.repeat(16)}`;
const T = { DECOY: tplId("a0"), ONE: tplId("b1"), REC: tplId("c2"), GONE: tplId("d3") };
const msg = (name) => ({ name, requires: "message" });
const tpl = (id, name, family, suggestedType, stages, extra = {}) => ({ id, name, builtin: false, archived: false, crm: { family, suggestedType }, stages, ...extra });
const TEMPLATES = [
  tpl(T.DECOY, "Harness Decoy Service", "tax", "one_time", { "Harness Decoy Stage": [msg("Decoy task")] }),
  tpl(T.ONE, "Harness Company Setup", "corporate", "one_time",
    { "Harness Intake": [msg("Collect the documents"), msg("Check the register")], "Harness Filing": [msg("File the forms"), msg("Confirm the filing")] }),
  tpl(T.REC, "Harness VAT Filing", "tax", "recurring",
    { "Harness Collect": [msg("Collect the invoices"), msg("Reconcile the ledger")], "Harness Submit": [msg("Submit the return")] }),
  tpl(T.GONE, "Harness Payroll Review", "audit", "one_time", { "Harness Stub Stage": [msg("Stub task")] }, { cloneOf: "Harness Absent Source" }),
];
const tplById = (id) => TEMPLATES.find((t) => t.id === id);
const taskCount = (id) => Object.values(tplById(id).stages).reduce((n, list) => n + list.length, 0);
const BADGE = String.fromCodePoint(0x1F4AC);   // the server's badge for a "message" task (server/index.js REQUIREMENT_BADGE)
const taskNames = (id) => Object.values(tplById(id).stages).flat().map((t) => `${BADGE} ${t.name}`);
const REC_RENAMED = "Harness VAT Filing Renamed";

// ── the CRM store: company-1 clients, their engagements (all live, handover queued, version 1) ──
// Every client name carries one long distinctive word, so a collision scan (an ilike on the longest token of the
// name) finds only the partners a row means it to find.
const C = { ONE: 1, REC: 2, RACE: 3, PAIR: 4, CTEA: 5, CTEB: 6, PART: 7, TG: 8, NE: 9, NL: 10, WC: 11, PWC: 12, EXACT: 13, NEAR: 14, LEG: 15, SEED: 16, CTEC: 17 };
const E = { ONE: 21, REC: 22, RACE: 23, P1: 24, P2: 25, CTEA: 26, CTEB: 27, PART: 28, TG: 29, NE: 30, NL: 31, WC: 32, PWC: 33, PEX: 34, PNM: 35, LEG: 36, SEED: 37, CTEC: 38 };
const SEED_HIGH = 38;
const P = { FIRM1: 7001, FIRM2: 7002, REC: 7011, RACE: 7012, CTEA: 7013, PART: 7014, TG: 7015, NE: 7016, NL: 7017, WC: 7018, LEG: 7019, SEED: 7020,
  ABROAD: 7021, CTEC: 7022, EXACT: 7031, NEAR: 7032 };
const ROW = { SEED: 50, LEGACY: 60 };
const PROJECT = { SEED: 9950, LEGACY: 9960 };
const CLIENTS = [
  [C.ONE, "Harness Aurelian Studio", null], [C.REC, "Harness Borealis Group", null], [C.RACE, "Harness Cascadia Works", P.RACE],
  [C.PAIR, "Harness Dunmoreville Trust", null], [C.CTEA, "Harness Evergreen Mills", P.CTEA], [C.CTEB, "Harness Fairhaven Textiles", null],
  [C.PART, "Harness Glenwood Ceramics", P.PART], [C.TG, "Harness Kestrel Advisory", P.TG], [C.NE, "Harness Larchmont Imports", P.NE],
  [C.NL, "Harness Marigold Bakery", P.NL], [C.WC, "Harness Northwind Carpentry", P.WC], [C.PWC, "Harness Oakhurst Pharmacy", null],
  [C.EXACT, "Harness Halcyonic Trading", null], [C.NEAR, "Harness Ironbridge Foods", null], [C.LEG, "Harness Lakeshore Dental", P.LEG],
  [C.SEED, "Harness Meridian Optics", P.SEED], [C.CTEC, "Harness Quillfield Bindery", P.CTEC],
];
const clientName = (id) => CLIENTS.find(([cid]) => cid === id)?.[1] ?? null;
const REC_SALE = (amount) => ({ type: "recurring", basis: "per_month", amount, currency: "EGP" });
const ONE_SALE = (amount) => ({ type: "one_time", basis: "total", amount, currency: "EGP" });
const REC_TERM = { start: PREV_YM, months: 3 };   // last month, this month, next month
const queuedHandover = () => ({ state: "queued", queuedAt: WORK_STARTED, queuedByAccountId: BY.se.id, queuedBy: "start_work" });
function engagementRecord(id, clientId, templateId, state, extra = {}) {
  const recurring = tplById(templateId).crm.suggestedType === "recurring";
  const signed = state === "active";
  return { kind: "engagement", id, companyId: 1, clientId, opportunityId: null, templateId,
    sale: recurring ? REC_SALE(1000) : ONE_SALE(20000), term: recurring ? { ...REC_TERM } : { end: ONE_END }, state,
    workStartedAt: WORK_STARTED, workStartedByAccountId: BY.se.id, signedAt: signed ? SIGNED : null, signedByAccountId: signed ? BY.se.id : null,
    depositReceived: null, noticeDays: recurring ? 60 : null, completedAt: null, completedByAccountId: null, cancelled: null, followUp: null,
    handover: queuedHandover(),
    version: 1, createdAt: WORK_STARTED, createdByAccountId: BY.se.id, updatedAt: SIGNED, updatedByAccountId: BY.se.id, ...extra };
}
const SEED_MARKER = `[[KZCRM|eng:${E.SEED}|delivery:${ROW.SEED}]]`;
const ENGAGEMENTS = [
  engagementRecord(E.ONE, C.ONE, T.ONE, "active"),          // E_ONE is also boot 1's E_MAIN: signed, one-time
  engagementRecord(E.REC, C.REC, T.REC, "provisional"),
  engagementRecord(E.RACE, C.RACE, T.ONE, "active"),
  engagementRecord(E.P1, C.PAIR, T.ONE, "active"),
  engagementRecord(E.P2, C.PAIR, T.REC, "provisional"),
  engagementRecord(E.CTEA, C.CTEA, T.ONE, "active"),
  engagementRecord(E.CTEB, C.CTEB, T.ONE, "active"),
  engagementRecord(E.PART, C.PART, T.ONE, "active"),
  engagementRecord(E.TG, C.TG, T.GONE, "active"),
  engagementRecord(E.NE, C.NE, T.ONE, "active"),
  engagementRecord(E.NL, C.NL, T.ONE, "active"),
  engagementRecord(E.WC, C.WC, T.ONE, "active"),
  engagementRecord(E.PWC, C.PWC, T.ONE, "active"),
  engagementRecord(E.PEX, C.EXACT, T.ONE, "active"),
  engagementRecord(E.PNM, C.NEAR, T.ONE, "active"),
  engagementRecord(E.LEG, C.LEG, T.ONE, "active"),
  engagementRecord(E.CTEC, C.CTEC, T.ONE, "active"),
  // A handover that already delivered: its CRM delivery row (50) is the one row 4 aims at.
  engagementRecord(E.SEED, C.SEED, T.ONE, "active", { handover: { ...queuedHandover(), state: "created", projectManagerAccountId: BY.tm.id,
    assignedByAccountId: BY.boe1.id, assignedAt: iso(3), partnerChoice: { stored: true }, odooPartnerId: P.SEED, deliveryEngagementId: ROW.SEED,
    odooProjectId: PROJECT.SEED, intent: null, attempts: [], outcome: null } }),
];
// engagements.json: one live-shaped legacy row (no origin; EXISTING_PROJECT for its partner and service) and one
// active CRM delivery row with a project.
const DELIVERY = [
  { id: ROW.LEGACY, leadId: null, clientName: clientName(C.LEG), clientId: P.LEG, service: tplById(T.ONE).name, managerId: 31, companyId: 1,
    type: "one_time", cadence: "monthly", termStart: null, durationMonths: null, durationConfirmed: true, ongoing: false, closingOffsetDays: 7,
    projectId: PROJECT.LEGACY, generatedPeriods: [], status: "active", createdAt: iso(30), lastRun: null },
  { id: ROW.SEED, origin: "crm", crmEngagementId: E.SEED, clientName: clientName(C.SEED), clientId: P.SEED, service: tplById(T.ONE).name, templateId: T.ONE,
    managerId: 31, projectManagerAccountId: BY.tm.id, companyId: 1, type: "one_time", cadence: "monthly", termStart: null, durationMonths: null,
    durationConfirmed: true, closingOffsetDays: 7, projectId: PROJECT.SEED, generatedPeriods: [], status: "active", createdAt: iso(3), lastRun: null,
    projectMarker: SEED_MARKER, startDate: ONE_START, endDate: ONE_END },
];

// ── the stateful loopback Odoo mock (ephemeral port) ────────────────────────────────────────────────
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
    { id: 2, name: "Harness Integration User", login: "integration@crm-r4.example.test", company_ids: [1, 2] },   // the uid `authenticate` answers
    { id: 31, name: "Harness Tax Manager", login: email(BY.tm), company_ids: [1] },                                  // login = the account's email
    // The Tax Supervisor's NAME matches this user, but its login is not the account's email: email only, never a name.
    { id: 32, name: "Harness Tax Supervisor", login: "supervisor@elsewhere.example.test", company_ids: [1] },
    { id: 33, name: "Harness Colleague", login: "colleague@crm-r4.example.test", company_ids: [1] },
    { id: 34, name: "Harness Supervisor Abroad", login: email(BY.pmabroad), company_ids: [2] },                       // the other company only
  ].map((u) => ({ active: true, share: false, company_id: m2o(u.company_ids[0], CO_NAME[u.company_ids[0]]), ...u }));
  const partners = [
    partnerRow(P.FIRM1, CO_NAME[1], null), partnerRow(P.FIRM2, CO_NAME[2], null),
    ...CLIENTS.filter(([, , pid]) => pid).map(([cid, name, pid]) => partnerRow(pid, name, 1)),
    partnerRow(P.REC, clientName(C.REC), 1),
    partnerRow(P.ABROAD, "Harness Oakhurst Pharmacy Abroad", 2),
    // Equal to "Harness Halcyonic Trading" once the legal suffix is folded away; archived.
    partnerRow(P.EXACT, "Harness Halcyonic Trading L.L.C.", 1, { active: false }),
    // One edit away from "Harness Ironbridge Foods".
    partnerRow(P.NEAR, "Harness Ironbridge Food", 1),
  ];
  const projects = [
    { id: PROJECT.SEED, name: `${clientName(C.SEED)} — ${tplById(T.ONE).name}`, active: true, partner_id: m2o(P.SEED, clientName(C.SEED)),
      user_id: m2o(31, "Harness Tax Manager"), company_id: m2o(1, CO_NAME[1]), date_start: ONE_START, date: ONE_END, allow_milestones: false, description: SEED_MARKER },
    { id: PROJECT.LEGACY, name: `${clientName(C.LEG)} — ${tplById(T.ONE).name}`, active: true, partner_id: m2o(P.LEG, clientName(C.LEG)),
      user_id: m2o(31, "Harness Tax Manager"), company_id: m2o(1, CO_NAME[1]), date_start: false, date: false, allow_milestones: false, description: false },
  ];
  return { "res.users": users, "res.company": [1, 2].map((id) => ({ id, name: CO_NAME[id], partner_id: m2o(id === 1 ? P.FIRM1 : P.FIRM2, CO_NAME[id]) })),
    "res.partner": partners, "project.project": projects, "project.milestone": [], "project.task": [], "project.task.type": [], "crm.tag": [] };
}
const mock = { tables: seedTables(), nextId: 60001, rpc: 0, seq: 0, wseq: 0, calls: [], writes: [], unknown: [], holds: [], faults: [], inflight: 0, maxInflight: 0 };
let callSeq = 0;   // the call being answered, so an unknown is logged against its request window
const unknown = (what) => mock.unknown.push({ seq: callSeq, what });
const fieldType = (model, field) => MOCK_FIELDS[model]?.[field] ?? null;
const knownField = (model, field) => field === "id" || field === "display_name" || Boolean(fieldType(model, field));
const nameOf = (model, id) => { const row = (mock.tables[model] || []).find((r) => r.id === Number(id)); return row ? String(row.name ?? `#${id}`) : `#${id}`; };

// x2many: a plain id list replaces; commands [6,0,ids] replace, [4,id] add, [3,id] remove, [5] clear.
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
  if (model === "project.task" && !row.company_id) {
    const project = mock.tables["project.project"].find((p) => p.id === m2oId(row.project_id));
    row.company_id = project ? project.company_id : false;
  }
  mock.tables[model].push(row);
  return id;
}
function leafValue(model, rec, field) {
  const v = rec[field];
  if (v === undefined) return false;
  return Array.isArray(v) ? v[0] : v;
}
function leafText(rec, field) { const v = rec[field]; return Array.isArray(v) ? String(v[1] ?? "") : (v === false || v == null ? "" : String(v)); }
const likeRe = (pattern, flags, anchored) => {
  const src = String(pattern).split("").map((ch) => ch === "%" ? ".*" : ch === "_" ? "." : ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("");
  return new RegExp(anchored ? `^${src}$` : src, flags);
};
// Numbers compare as numbers; anything else (a date string) as text.
const order = (a, b) => (typeof a === "number" && typeof b === "number" ? a - b : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
const eq = (a, b) => (b === false ? (a === false || a == null) : (a === b || (typeof b === "number" && Number(a) === b)));
function evalLeaf(model, rec, leaf) {
  if (!Array.isArray(leaf) || leaf.length !== 3) { unknown(`leaf ${J(leaf)}`); return false; }
  const [field, op, value] = leaf;
  if ((field === 1 || field === 0) && op === "=") return field === value;
  if (typeof field !== "string" || field.includes(".") || !knownField(model, field)) { unknown(`field ${model}.${J(field)} in a domain`); return false; }
  if (X2MANY.has(field)) {
    // A many2many field matches by MEMBERSHIP (Odoo's reading), never by its first entry.
    const list = Array.isArray(rec[field]) ? rec[field].map(Number) : [];
    switch (op) {
      case "in": return Array.isArray(value) && value.some((x) => list.includes(Number(x)));
      case "not in": return Array.isArray(value) && !value.some((x) => list.includes(Number(x)));
      case "=": return value === false ? list.length === 0 : list.includes(Number(value));
      case "!=": return value === false ? list.length > 0 : !list.includes(Number(value));
      default: unknown(`operator ${J(op)} on ${model}.${field}`); return false;
    }
  }
  const v = field === "display_name" ? rec.name : leafValue(model, rec, field);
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
    // An archived record is left out unless the domain names `active` or the context switches the test off.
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
// The faults. A hold is released by the harness only; there is no timer anywhere in it.
function hold(model, method) {
  let arrive; let release;
  const gate = { model, method, taken: false, arrived: new Promise((r) => { arrive = r; }), released: new Promise((r) => { release = r; }) };
  gate.hit = () => arrive(true);
  gate.release = () => release(true);
  // Released AND disarmed: a hold the attempt never reached must not catch a later row's call.
  gate.done = () => { gate.taken = true; release(true); };
  mock.holds.push(gate);
  return gate;
}
const releaseAllHolds = () => { for (const g of mock.holds) g.done(); };
function takeHold(model, method) {
  const gate = mock.holds.find((g) => !g.taken && g.model === model && g.method === method) || null;
  if (gate) gate.taken = true;
  return gate;
}
const commitThenError = (model, method) => mock.faults.push({ kind: "commitThenError", model, method, skip: 0, spent: false });
const failOn = (model, method, n) => mock.faults.push({ kind: "fail", model, method, skip: n - 1, spent: false });
const disarmFaults = () => { for (const f of mock.faults) f.spent = true; };
function takeFault(model, method) {
  const f = mock.faults.find((x) => !x.spent && x.model === model && x.method === method);
  if (!f) return null;
  if (f.skip > 0) { f.skip -= 1; return null; }
  f.spent = true;
  return f;
}
// HTTP 200 with a JSON-RPC error whose text is not an authentication error (server/index.js isOdooAuthError).
const rpcError = (message) => ({ error: { code: 200, message: "Odoo Server Error", data: { name: "harness.mock", message } } });
const WRITE_METHODS = new Set(["create", "write", "unlink"]);
const mockServer = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => (raw += d));
  req.on("end", async () => {
    mock.rpc += 1;
    let payload = null; let id = 1;
    try {
      const body = JSON.parse(raw || "{}"); id = body.id ?? 1;
      const params = body.params || {};
      if (String(req.url || "").includes("/web/session/authenticate")) payload = { result: { uid: 2, username: "mock" } };
      else if (params.service === "common") payload = { result: params.method === "version" ? { server_version: "17.0" } : 2 };
      else if (params.service === "object" && params.method === "execute_kw") {
        const [, , , model, method, args = [], kwargs = {}] = params.args || [];
        const entry = { seq: ++mock.seq, model, method, args: clone(args), kwargs: clone(kwargs), at: Date.now(), resultCount: null, error: null, held: false };
        mock.calls.push(entry);
        mock.inflight += 1; mock.maxInflight = Math.max(mock.maxInflight, mock.inflight);
        try {
          const gate = takeHold(model, method);
          if (gate) { entry.held = true; gate.hit(); await gate.released; }
          const fault = takeFault(model, method);
          callSeq = entry.seq;
          if (fault?.kind === "fail") {
            entry.error = "failOn";
            payload = rpcError("Harness mock: this call was refused and nothing was saved.");
          } else {
            const result = mockExecute(model, method, args, kwargs);
            entry.resultCount = Array.isArray(result) ? result.length : null;
            if (WRITE_METHODS.has(method)) mock.writes.push({ wseq: ++mock.wseq, seq: entry.seq, model, method, args: clone(args), result: clone(result) });
            if (fault?.kind === "commitThenError") {
              entry.error = "commitThenError";
              payload = rpcError("Harness mock: the record was saved, then the answer failed.");
            } else payload = { result };
          }
        } finally { mock.inflight -= 1; }
      } else payload = { result: true };
    } catch (e) { payload = rpcError(`Harness mock error: ${String(e?.message || e)}`); }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id, ...payload }));
  });
});
// Windows over the logs: a snapshot of the counters taken before a request, then what came after it.
const snap = () => ({ seq: mock.seq, wseq: mock.wseq, rpc: mock.rpc });
const callsFrom = (m) => mock.calls.filter((c) => c.seq > m.seq);
const writesFrom = (m) => mock.writes.filter((w) => w.wseq > m.wseq);
const createsOf = (list, model) => list.filter((w) => w.model === model && w.method === "create");
const valuesOf = (w) => { const a = w?.args?.[0]; return (Array.isArray(a) ? a[0] : a) || {}; };
const leafOf = (call, field, op) => domainOfArgs(call.args, call.kwargs).find((l) => Array.isArray(l) && l[0] === field && l[1] === op) || null;
const allCreates = (model, pred) => mock.writes.filter((w) => w.model === model && w.method === "create" && pred(valuesOf(w), w));
const tasksIn = (projectId) => mock.tables["project.task"].filter((t) => m2oId(t.project_id) === Number(projectId));
const milestonesIn = (projectId) => mock.tables["project.milestone"].filter((m) => m2oId(m.project_id) === Number(projectId));
async function quiet(ms = 300, max = 15000) {
  let last = mock.rpc; let still = 0;
  for (let t = 0; t < max && (still < ms || mock.inflight > 0); t += 50) {
    await sleep(50);
    if (mock.rpc === last && mock.inflight === 0) still += 50; else { last = mock.rpc; still = 0; }
  }
}

// ── the server ─────────────────────────────────────────────────────────────────────────────────────
// The company-pair variables and the one allowlisted database, spelled in pieces so that no firm name is a word in
// this file (leak rule).
const PAIR_ENV = Object.fromEntries([[["KOZ", "MAN"], "1"], [["BENC", "HMARK"], "2"]].map(([parts, id]) => [`UID1723_${parts.join("")}_COMPANY_ID`, id]));
const ALLOWLISTED_DB = ["koz", "man", "db"].join("");
let MOCK_PORT = 0;
let server = null;   // { proc, port, label, logs, exited, code }
let cookies = new Map();
function serverEnv(port, switchOn) {
  const baseEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(https?|all|no)_proxy$/i.test(k) && k !== "PORT"
    && !/^(CRM_|ODOO_|AZURE_|UID1723_|ADMIN_|AUTO_MONTHLY_)/.test(k)));
  return { ...baseEnv,
    DOTENV_CONFIG_PATH: path.join(SCRATCH, "no-such-dotenv", ".env"), DATA_DIR, SESSION_DIR, API_PORT: String(port),
    NODE_ENV: "development", TMPDIR: SCRATCH, TMP: SCRATCH, TEMP: SCRATCH, NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost",
    ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/crm-r4`), ODOO_DB: ALLOWLISTED_DB, ODOO_USERNAME: "mock", ODOO_PASSWORD: "mock", ODOO_API_KEY: "mock",
    ...PAIR_ENV, CRM_ROLLOUT: "all", AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
    ...(switchOn ? { CRM_HANDOVER_ODOO_WRITES: "on" } : {}),
    APP_BASE_URL: "https://crm-r4.example.test", AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111",
    AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222", AZURE_CLIENT_SECRET: "harness-dummy", AZURE_REDIRECT_URI: `http://127.0.0.1:${port}/auth/callback` };
}
// No keep-alive: a pooled socket to a stopped server must never be reused by the next boot.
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
async function boot(label, switchOn) {
  const port = await freePort();
  const proc = spawn(process.execPath, ["server/index.js"], { cwd: APP, stdio: ["ignore", "pipe", "pipe"], env: serverEnv(port, switchOn) });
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
  if (/EADDRINUSE/.test(h.logs)) throw new CouldNotLook(`boot ${label}: port ${port} was taken; the server answering is not this run's\n${tail()}`);
  if (!(await cookieFor("admin"))) throw new CouldNotLook(`boot ${label}: the server on :${port} does not hold this run's fixture (the Administrator could not sign in)\n${tail()}`);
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
async function logLine(marker, ms = 3000) {
  const find = () => (server?.logs || "").split(/\r?\n/).find((l) => l.includes(marker));
  for (let t = 0; t < ms && !find(); t += 100) await sleep(100);
  const l = find();
  return l ? l.slice(l.indexOf(marker)).trim() : `(no ${marker} line)`;
}

// ── the stores on disk ─────────────────────────────────────────────────────────────────────────────
const REC = path.join(DATA_DIR, "crm-records.json"); const SEQ = path.join(DATA_DIR, "crm-sequence.json");
const NOTIFS = path.join(DATA_DIR, "notifications.json"); const DELIVERY_FILE = path.join(DATA_DIR, "engagements.json");
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return undefined; } };
const readText = (p) => { try { return fs.readFileSync(p, "utf8"); } catch { return null; } };
const listOf = (p) => { const v = readJson(p); return Array.isArray(v) ? v : []; };
const records = () => listOf(REC);
const recById = (id) => records().find((r) => r && r.id === id) || null;
const engVersion = (id) => recById(id)?.version ?? null;   // an INPUT (the version to send), read from disk
const deliveryRows = () => listOf(DELIVERY_FILE);
const rowsFor = (engagementId) => deliveryRows().filter((r) => r && r.origin === "crm" && Number(r.crmEngagementId) === engagementId);
const pmNotes = () => listOf(NOTIFS).filter((n) => n?.type === "crm_project_manager");
async function eventually(read, ok, ms = 2000) {
  let v = read();
  for (let t = 0; t < ms && !ok(v); t += 100) { await sleep(100); v = read(); }
  return v;
}

// ── the handover: route 13, the background attempt, the queue ─────────────────────────────────────
const HANDOVERS = "/integrations/crm/handovers";
const OPPS = "/integrations/crm/opportunities"; const ENGS = "/integrations/crm/engagements";
const handoverUrl = (id) => `${HANDOVERS}/${id}`;
const opp = (id, tail = "") => `${OPPS}/${id}${tail}`;
const eng = (id, tail = "") => `${ENGS}/${id}${tail}`;
// The dialog's body (plan §2.12): the version read from disk, the company, the Project Manager, the partner choice.
const handover = (who, id, extra = {}) => call(who, "POST", handoverUrl(id), { version: engVersion(id), companyId: 1, projectManagerAccountId: BY.tm.id, ...extra });
const TERMINAL = ["created", "already_existed", "failed", "refused"];
const DONE = ["created", "already_existed"];
const attemptClosed = (h) => { const list = Array.isArray(h?.attempts) ? h.attempts : []; const a = list[list.length - 1]; return !a || a.endedAt != null || a.result != null; };
// Waits (observing the store, never releasing anything) until the background attempt has recorded its end, the
// notification's outcome included, and the mock has gone quiet.
async function settle(id, ms = 60000) {
  let h = await eventually(() => recById(id)?.handover ?? null, (v) => Boolean(v) && TERMINAL.includes(v.state) && attemptClosed(v), ms);
  if (h && DONE.includes(h.state)) h = await eventually(() => recById(id)?.handover ?? null, (v) => v?.outcome?.notified != null, 5000);
  await quiet();
  return recById(id)?.handover ?? null;
}
const afterPost = async (r, id) => (r.status === 202 ? settle(id) : recById(id)?.handover ?? null);
// Has the hold been reached? Observed until it is, or until the attempt ended without reaching it.
async function arrivedOr(gate, id, ms = 30000) {
  let hit = false; gate.arrived.then(() => { hit = true; });
  for (let t = 0; t < ms && !hit; t += 50) {
    const h = recById(id)?.handover;
    if (h && TERMINAL.includes(h.state) && attemptClosed(h)) break;
    await sleep(50);
  }
  return hit;
}
// The outcome's step. Only C1's steps are named by the contract (template/project/tasks/store); the runner's own
// step names are not frozen, so a step is matched by its stem ("creating_project" is the project step).
const stepWord = (h, stem) => { const s = String(h?.outcome?.step ?? ""); return s && s.includes(stem) ? stem : s || "none"; };
const queue = (qs = "") => call("boe1", "GET", `${HANDOVERS}${qs}`);
const queueRowOf = (r, id) => { for (const c of r.json?.clients || []) for (const e of c.engagements || []) if (e?.id === id) return e; return null; };
const doneHas = (r, id) => (r.json?.done || []).some((d) => d?.id === id || (Array.isArray(d?.engagements) && d.engagements.some((e) => e?.id === id)));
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
  const nameKey = typeof core.normalizeClientName === "function" ? core.normalizeClientName : null;
  if (!nameKey) throw new CouldNotLook("server/crm-core.mjs does not export normalizeClientName (the client fixture needs its key)");

  // The fixture, written before the first boot.
  const hash = (p) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(String(p), s, 64).toString("hex")}`; };
  fs.mkdirSync(DATA_DIR, { recursive: true }); fs.mkdirSync(SESSION_DIR, { recursive: true });
  fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify(PEOPLE.map((p) => ({
    id: p.id, name: p.name, email: email(p), role: p.position, position: p.position, roleKey: p.roleKey,
    ...(p.roleTemplateKey ? { roleTemplateKey: p.roleTemplateKey } : {}), ...(p.companyId ? { companyId: p.companyId } : {}),
    allowedPages: null, clientId: null, capabilities: [], capabilityOverrides: { allow: [], deny: p.deny ? [...p.deny] : [] },
    status: "active", passwordHash: hash(PW), createdAt: iso(60), invitedBy: "crm-r4 harness" })), null, 1));
  const rolesFixture = path.join(APP, "docs", "fixtures", "settings-admin-only-live-roles-2026-09-19.json");
  if (!fs.existsSync(rolesFixture)) throw new CouldNotLook("the live roles fixture (settings-admin-only-live-roles-2026-09-19.json) is missing");
  fs.copyFileSync(rolesFixture, path.join(DATA_DIR, "roles.json"));
  fs.writeFileSync(path.join(DATA_DIR, "account-sequence.json"), JSON.stringify({ highWater: Math.max(...PEOPLE.map((p) => p.id)) }));
  fs.writeFileSync(path.join(DATA_DIR, "service-templates.json"), JSON.stringify(TEMPLATES, null, 1));
  const clientRecord = ([id, name, partnerId]) => ({ kind: "client", id, companyId: 1, name, nameKey: nameKey(name), dubai: false,
    clientHandlerAccountId: BY.coo.id, odooPartnerId: partnerId, archived: false, version: 1, createdAt: iso(40), createdByAccountId: 1, updatedAt: iso(40), updatedByAccountId: 1 });
  fs.writeFileSync(REC, JSON.stringify([...CLIENTS.map(clientRecord), ...ENGAGEMENTS], null, 1));
  fs.writeFileSync(SEQ, JSON.stringify({ highWater: SEED_HIGH }));
  fs.writeFileSync(DELIVERY_FILE, JSON.stringify(DELIVERY, null, 2));
  fs.writeFileSync(path.join(DATA_DIR, "engagement-project-recovery.json"), JSON.stringify([]));
  fs.writeFileSync(path.join(DATA_DIR, "engagement-project-recovery-state.json"), JSON.stringify({ version: 1, initialized: true }));
  const clientRec = (id) => records().find((r) => r?.kind === "client" && r.id === id) || null;

  await new Promise((resolve, reject) => { mockServer.once("error", reject); mockServer.listen(0, "127.0.0.1", resolve); });
  MOCK_PORT = mockServer.address().port;

  // ══ boot 1: the switch unset ══════════════════════════════════════════════════════════════════
  console.log("== boot 1 (CRM_HANDOVER_ODOO_WRITES unset)");
  const boot1 = snap();   // before the boot: row 5 covers the whole boot, start-up included
  await boot("1", false);
  for (const key of ["boe1", "admin"]) await cookieFor(key);

  console.log("== 1 the boot lines");
  check("1 the switch line says writes=off", `[crm] handover Odoo writes=off (CRM_HANDOVER_ODOO_WRITES is not exactly "on")`, await logLine("[crm] handover Odoo writes="));
  await logLine("[odoo-write-gate]");
  const gateLines = server.logs.split(/\r?\n/).filter((l) => l.includes("[odoo-write-gate]"));
  check("1 ...exactly one [odoo-write-gate] line, and the environment gate PERMITS writes (so the stops below are the CRM's own)",
    "lines=1 PERMITTED", `lines=${gateLines.length} ${/verdict=PERMITTED/.test(gateLines[0] || "") ? "PERMITTED" : "not permitted"}`);

  console.log("== 2-3 route 13 with the switch unset, and the queue");
  const engText2 = readText(DELIVERY_FILE);
  const notes2 = pmNotes().length;
  const m2 = snap();
  const t2 = await handover("boe1", E.ONE, { partner: { create: true } });
  const calls2 = mock.rpc - m2.rpc;
  const h2 = recById(E.ONE)?.handover;
  check("2 route 13 (boe1, E_ONE, PM 8, create in Odoo): 200 waiting, the answer carries the engagement",
    `200 waiting ${E.ONE}`, `${t2.status} ${t2.json?.result} ${t2.json?.engagement?.id}`);
  check("2 ...recorded: still queued, PM 8, the partner choice, outcome ODOO_WRITES_OFF",
    `queued pm=8 choice=${J({ create: true })} outcome=ODOO_WRITES_OFF`,
    `${h2?.state} pm=${h2?.projectManagerAccountId} choice=${J(h2?.partnerChoice)} outcome=${h2?.outcome?.code}`);
  check("2 ...zero Odoo calls (not even a read); engagements.json unchanged; the client still unlinked; no delivery row; no notification",
    "calls=0 engagements.json=unchanged odooPartnerId=null rows=0 notifications=0",
    `calls=${calls2} engagements.json=${readText(DELIVERY_FILE) === engText2 ? "unchanged" : "changed"} odooPartnerId=${J(clientRec(C.ONE)?.odooPartnerId)} rows=${rowsFor(E.ONE).length} notifications=${pmNotes().length - notes2}`);
  const q3 = await queue();
  const row3 = queueRowOf(q3, E.ONE);
  check("3 the queue (boe1): odooWrites off, mayAssign, the waiting row with its pre-fill keys and version",
    `200 odooWrites=off mayAssign=true queued waitingForSwitch=true pm=8 choice=${J({ create: true })} outcome=ODOO_WRITES_OFF version=${engVersion(E.ONE)}`,
    `${q3.status} odooWrites=${q3.json?.odooWrites} mayAssign=${q3.json?.mayAssign} ${row3?.handover?.state} waitingForSwitch=${row3?.handover?.waitingForSwitch} pm=${row3?.handover?.projectManagerAccountId} choice=${J(row3?.handover?.partnerChoice)} outcome=${row3?.handover?.outcome?.code} version=${row3?.version}`);

  console.log("== 4 the active CRM delivery row");
  const engText4 = readText(DELIVERY_FILE);
  const m4 = await call("admin", "POST", `/integrations/odoo/engagements/${ROW.SEED}/materialize`, {});
  const p4 = await call("admin", "PUT", `/integrations/odoo/engagements/${ROW.SEED}`, { status: "active", durationMonths: 12, closingOffsetDays: 7 });
  check("4 an active origin:crm row with a project (the Administrator): /materialize 409 CRM_ODOO_WRITES_OFF; PUT 409 CRM_DELIVERY_ROW; engagements.json unchanged",
    "409 CRM_ODOO_WRITES_OFF 409 CRM_DELIVERY_ROW unchanged", `${ans(m4)} ${ans(p4)} ${readText(DELIVERY_FILE) === engText4 ? "unchanged" : "changed"}`);
  const writes5 = writesFrom(boot1);
  check("5 no Odoo write (create, write or unlink) reached the mock during boot 1", "none",
    writes5.length ? writes5.map((w) => `${w.model}.${w.method}`).join(",") : "none");

  // ══ boot 2: the same DATA_DIR, the switch on ══════════════════════════════════════════════════
  console.log("== boot 2 (CRM_HANDOVER_ODOO_WRITES=on, same DATA_DIR)");
  await stop();
  await boot("2", true);
  for (const key of ["boe1", "boe2", "se", "ceo", "admin"]) await cookieFor(key);

  console.log("== 6 refusals before any Odoo call");
  check("6 the switch line says writes=on", "[crm] handover Odoo writes=on", await logLine("[crm] handover Odoo writes="));
  const v6 = engVersion(E.RACE);
  const m6 = snap();
  const c6 = await handover("ceo", E.RACE);
  const s6 = await handover("se", E.RACE);
  const b6 = await call("boe2", "POST", handoverUrl(E.RACE), { version: v6, projectManagerAccountId: BY.tm.id });
  check("6 the Managing Partner 403 (crmAssignPm withheld); a CRM executive 403 (not an assigning position); company 2's Business Operations Executive on a company-1 engagement 404; zero Odoo calls; nothing recorded",
    `ceo=403 se=403 boe2=404 NOT_FOUND calls=0 version=${v6} queued`,
    `ceo=${c6.status} se=${s6.status} boe2=${ans(b6)} calls=${mock.rpc - m6.rpc} version=${engVersion(E.RACE)} ${recById(E.RACE)?.handover?.state}`);

  console.log("== 7 the refusal table");
  const T7 = [
    { label: "TEMPLATE_MISSING (T.GONE clones a template that does not exist)", id: E.TG, body: {}, code: "TEMPLATE_MISSING", answer: "200 refused" },
    { label: "PM_NOT_ELIGIBLE (the Operations Manager)", id: E.NE, body: { projectManagerAccountId: BY.om.id }, code: "PM_NOT_ELIGIBLE", answer: "200 refused" },
    { label: "EXISTING_PROJECT (a live legacy row for the same partner and service)", id: E.LEG, body: {}, code: "EXISTING_PROJECT", answer: "200 refused" },
    { label: "PM_NOT_LINKED (the Tax Supervisor: no Odoo user has the account's email as login)", id: E.NL, body: { projectManagerAccountId: BY.ts.id }, code: "PM_NOT_LINKED", answer: "202 started" },
    { label: "PM_WRONG_COMPANY (the PM's Odoo user is in company 2 only)", id: E.WC, body: { projectManagerAccountId: BY.pmabroad.id }, code: "PM_WRONG_COMPANY", answer: "202 started" },
    { label: "PARTNER_WRONG_COMPANY (a link to a company-2 partner)", id: E.PWC, body: { partner: { linkId: P.ABROAD } }, code: "PARTNER_WRONG_COMPANY", answer: "202 started" },
    { label: "PARTNER_EXISTS (an archived partner, equal once the legal suffix is folded)", id: E.PEX, body: { partner: { create: true } }, code: "PARTNER_EXISTS", answer: "202 started" },
    { label: "PARTNER_NEAR_MATCH (a partner one edit away, no confirmNear)", id: E.PNM, body: { partner: { create: true } }, code: "PARTNER_NEAR_MATCH", answer: "202 started" },
  ];
  const outcomes7 = new Map();
  for (const c of T7) {
    const m = snap();
    const r = await handover("boe1", c.id, c.body);
    const h = await afterPost(r, c.id);
    outcomes7.set(c.id, h?.outcome ?? null);
    const w = writesFrom(m);
    check(`7 ${c.label}: recorded refused with its code, zero writes, no delivery row`, `${c.answer} refused ${c.code} writes=0 rows=0`,
      `${r.status} ${r.json?.result ?? r.code ?? "-"} ${h?.state} ${h?.outcome?.code} writes=${w.length ? w.map((x) => `${x.model}.${x.method}`).join(",") : 0} rows=${rowsFor(c.id).length}`);
  }
  const q7 = await queue();
  check("7 ...every case is in the queue, refused, with its code", T7.map((c) => `${c.id}:refused/${c.code}`),
    T7.map((c) => { const row = queueRowOf(q7, c.id); return row ? `${c.id}:${row.handover?.state}/${row.handover?.outcome?.code}` : `${c.id}:absent`; }));
  const tg = outcomes7.get(E.TG);
  check("7 ...the TEMPLATE_MISSING outcome names the service; no task was created anywhere (no decoy task)",
    "names=yes tasks=0", `names=${String(tg?.message ?? "").includes(tplById(T.GONE).name) ? "yes" : `no (${tg?.message})`} tasks=${mock.tables["project.task"].length}`);
  const pnm = outcomes7.get(E.PNM);
  check("7 ...the PARTNER_NEAR_MATCH outcome lists the near partner as a candidate; the PARTNER_EXISTS outcome names the archived partner",
    `near=${P.NEAR} exists=${P.EXACT}`, `near=${(pnm?.candidates || []).some((x) => Number(x?.id) === P.NEAR) ? P.NEAR : J(pnm?.candidates)} exists=${J(outcomes7.get(E.PEX)).includes(String(P.EXACT)) ? P.EXACT : "not named"}`);
  const m7g = snap();
  const g10 = await call("boe1", "GET", `${handoverUrl(E.PNM)}/partner-candidates?companyId=1`);
  const cand = (g10.json?.partners || []).find((x) => Number(x?.id) === P.NEAR) || null;
  check("7 G10 the partner picker for E_PNM (boe1, read-only): 200 available; the one-edit partner listed, near and linkable; no write",
    "200 available=true near linkable=true writes=0", `${g10.status} available=${g10.json?.available} ${cand ? `${cand.match} linkable=${cand.linkable}` : "not listed"} writes=${writesFrom(m7g).length}`);

  console.log("== 8 main path: one-time, partner created");
  const m8 = snap();
  const t8 = await handover("boe1", E.ONE, { partner: { create: true } });
  const h8 = await afterPost(t8, E.ONE);
  const w8 = writesFrom(m8); const c8 = callsFrom(m8);
  check("8 route 13 on E_ONE with the saved choices, the switch on: 202 started, and the attempt ends created",
    "202 started created", `${t8.status} ${t8.json?.result} ${h8?.state}${h8?.outcome?.code ? ` (${h8.outcome.code})` : ""}`);
  const pm8 = partnerMarker(C.ONE);
  const partnerCreates8 = createsOf(w8, "res.partner");
  const firstPartnerCreate = partnerCreates8[0]?.seq ?? Infinity;
  const markerSearch8 = c8.find((c) => c.model === "res.partner" && c.method === "search_read" && c.seq < firstPartnerCreate && leafOf(c, "comment", "like")?.[2] === pm8);
  check("8 ...before the partner create, a marker search_read (comment like the client's marker) that answered 0 rows",
    "found rows=0", markerSearch8 ? `found rows=${markerSearch8.resultCount}` : "no marker search before the create");
  const pv8 = partnerCreates8.length === 1 ? valuesOf(partnerCreates8[0]) : {};
  check("8 ...exactly one partner create: a company, in company 1, carrying the client's marker",
    `1 is_company=true company_id=1 comment=${pm8}`, `${partnerCreates8.length} is_company=${pv8.is_company} company_id=${pv8.company_id} comment=${pv8.comment}`);
  const newPartner = partnerCreates8.length === 1 ? Number(partnerCreates8[0].result) : null;
  check("8 ...the client is linked to the new partner", `odooPartnerId=${newPartner}`, `odooPartnerId=${clientRec(C.ONE)?.odooPartnerId}`);
  const row8 = rowsFor(E.ONE)[0] || null;
  const marker8 = row8 ? projectMarker(E.ONE, row8.id) : "(no delivery row)";
  const projectCreates8 = createsOf(w8, "project.project");
  const prv8 = projectCreates8.length === 1 ? valuesOf(projectCreates8[0]) : {};
  const pid8 = projectCreates8.length === 1 ? Number(projectCreates8[0].result) : null;
  check("8 ...exactly one project create: company 1, the new partner, user 31, from the Cairo date work started to the agreed end, the marker in its description",
    `1 company_id=1 partner_id=${newPartner} user_id=31 date_start=${ONE_START} date=${ONE_END} marker=yes`,
    `${projectCreates8.length} company_id=${prv8.company_id} partner_id=${prv8.partner_id} user_id=${prv8.user_id} date_start=${prv8.date_start} date=${prv8.date} marker=${typeof prv8.description === "string" && prv8.description.includes(marker8) ? "yes" : "no"}`);
  const tasks8 = pid8 ? tasksIn(pid8) : [];
  const outside8 = tasks8.filter((t) => !(typeof t.date_deadline === "string" && t.date_deadline >= ONE_START && t.date_deadline <= ONE_END));
  check("8 ...the template's tasks, by name, every deadline within [start, end]", `tasks=${J(taskNames(T.ONE).sort())} outside=0`,
    `tasks=${J(tasks8.map((t) => t.name).sort())} outside=${outside8.length}`);
  check("8 ...one delivery row: origin crm, no leadId key, active, the project, the marker",
    `rows=1 origin=crm leadId=absent status=active projectId=${pid8} marker=${marker8}`,
    `rows=${rowsFor(E.ONE).length} origin=${row8?.origin} leadId=${row8 && Object.prototype.hasOwnProperty.call(row8, "leadId") ? "present" : "absent"} status=${row8?.status} projectId=${row8?.projectId} marker=${row8?.projectMarker}`);
  const lastTask8 = Math.max(0, ...createsOf(w8, "project.task").map((w) => w.seq));
  const readBack8 = c8.find((c) => c.model === "project.project" && c.method === "read" && c.seq > lastTask8 && J(c.args?.[0]).includes(String(pid8)));
  check("8 ...the project is read back after its tasks", "read back", readBack8 ? "read back" : "no project read after the tasks");
  check("8 ...the handover records the delivery row and the project", `delivery=${row8?.id} project=${pid8}`,
    `delivery=${h8?.deliveryEngagementId} project=${h8?.odooProjectId}`);
  const q8 = await queue();
  check("8 ...the queue: odooWrites on; E_ONE is in the done list and no longer among the waiting rows",
    "odooWrites=on done=yes waiting=no", `odooWrites=${q8.json?.odooWrites} done=${doneHas(q8, E.ONE) ? "yes" : "no"} waiting=${queueRowOf(q8, E.ONE) ? "yes" : "no"}`);

  console.log("== 9 main path: recurring, linked by id");
  const m9 = snap();
  const t9 = await handover("boe1", E.REC, { partner: { linkId: P.REC } });
  const h9 = await afterPost(t9, E.REC);
  const w9 = writesFrom(m9);
  check("9 route 13 on E_REC (recurring, provisional, link to 7011): 202 started, created",
    "202 started created", `${t9.status} ${t9.json?.result} ${h9?.state}${h9?.outcome?.code ? ` (${h9.outcome.code})` : ""}`);
  check("9 ...no partner create; the client is linked to 7011", `partnerCreates=0 odooPartnerId=${P.REC}`,
    `partnerCreates=${createsOf(w9, "res.partner").length} odooPartnerId=${clientRec(C.REC)?.odooPartnerId}`);
  const projectCreates9 = createsOf(w9, "project.project");
  const pid9 = projectCreates9.length === 1 ? Number(projectCreates9[0].result) : null;
  check("9 ...one project, starting on the first of the start month, for the linked partner",
    `1 date_start=${PREV_YM}-01 partner_id=${P.REC}`, `${projectCreates9.length} date_start=${valuesOf(projectCreates9[0]).date_start} partner_id=${valuesOf(projectCreates9[0]).partner_id}`);
  const ms9 = (pid9 ? milestonesIn(pid9) : []).sort((a, b) => String(a.deadline).localeCompare(String(b.deadline)) || a.id - b.id);
  const perMonth9 = ms9.map((m) => (pid9 ? tasksIn(pid9) : []).filter((t) => m2oId(t.milestone_id) === m.id).length);
  const n9 = taskCount(T.REC);
  check("9 ...one milestone per term month (3); tasks for every month up to this one, none for next month",
    `milestones=3 tasks=${n9},${n9},0`, `milestones=${ms9.length} tasks=${perMonth9.join(",")}`);

  console.log("== 10 again on a created handover");
  const m10 = snap();
  const t10 = await handover("boe1", E.ONE, {});
  check("10 route 13 again on E_ONE (created): 200 already, zero Odoo calls", "200 already calls=0", `${t10.status} ${t10.json?.result} calls=${mock.rpc - m10.rpc}`);

  console.log("== 11 the race");
  const g11 = hold("project.project", "create");
  const t11 = await handover("boe1", E.RACE, {});
  const arrived11 = await arrivedOr(g11, E.RACE);
  const mid11 = snap();
  const again11 = await handover("boe1", E.RACE, {});
  const calls11 = mock.rpc - mid11.rpc;
  g11.done();
  const h11 = t11.status === 202 ? await settle(E.RACE) : recById(E.RACE)?.handover;
  check("11 E_RACE: 202 started, and the attempt is held inside project.project.create", "202 started held=true", `${t11.status} ${t11.json?.result} held=${arrived11}`);
  check("11 ...a second POST with the new version while the first is inside its create: 409 HANDOVER_IN_PROGRESS, zero Odoo calls",
    "409 HANDOVER_IN_PROGRESS calls=0", `${ans(again11)} calls=${calls11}`);
  const creates11 = allCreates("project.project", (v) => Number(v.partner_id) === P.RACE);
  const pid11 = creates11.length === 1 ? Number(creates11[0].result) : null;
  check("11 ...released: created; exactly one project, one delivery row, the template's tasks once",
    `created projects=1 rows=1 tasks=${taskCount(T.ONE)} taskCreates=${taskCount(T.ONE)}`,
    `${h11?.state} projects=${creates11.length} rows=${rowsFor(E.RACE).length} tasks=${pid11 ? tasksIn(pid11).length : "-"} taskCreates=${allCreates("project.task", (v) => Number(v.project_id) === pid11).length}`);

  console.log("== 12 two engagements of one unlinked client");
  const g12 = hold("res.partner", "create");
  const t12a = await handover("boe1", E.P1, { partner: { create: true } });
  const arrived12 = await arrivedOr(g12, E.P1);
  const v12b = engVersion(E.P2);
  const m12b = snap();
  const t12b = await handover("boe1", E.P2, { partner: { create: true } });
  const calls12b = mock.rpc - m12b.rpc;
  g12.done();
  const h12 = t12a.status === 202 ? await settle(E.P1) : recById(E.P1)?.handover;
  check("12 E_P1 (create in Odoo): 202 started, and the attempt is held inside res.partner.create", "202 started held=true", `${t12a.status} ${t12a.json?.result} held=${arrived12}`);
  check("12 ...E_P2, the same unlinked client, meanwhile: 409 HANDOVER_BUSY, zero Odoo calls, its handover untouched",
    `409 HANDOVER_BUSY calls=0 queued version=${v12b}`, `${ans(t12b)} calls=${calls12b} ${recById(E.P2)?.handover?.state} version=${engVersion(E.P2)}`);
  const creates12 = allCreates("res.partner", (v) => v.comment === partnerMarker(C.PAIR));
  check("12 ...released: E_P1 created; one partner for the client, and the client is linked to it",
    `created partners=1 odooPartnerId=${creates12[0]?.result ?? "-"}`, `${h12?.state} partners=${creates12.length} odooPartnerId=${clientRec(C.PAIR)?.odooPartnerId}`);

  console.log("== 13 commit-then-error");
  commitThenError("project.project", "create");
  const t13a = await handover("boe1", E.CTEA, {});
  const h13a = await afterPost(t13a, E.CTEA);
  disarmFaults();
  const committed13a = mock.tables["project.project"].filter((p) => m2oId(p.partner_id) === P.CTEA);
  const row13a = rowsFor(E.CTEA)[0] || null;
  const q13a = await queue();
  check("13a project.project.create committed in Odoo, then answered an error: failed at the project step, retry-safe, in the queue",
    "202 failed step=project retrySafe=true queue=listed",
    `${t13a.status} ${h13a?.state} step=${stepWord(h13a, "project")} retrySafe=${h13a?.outcome?.retrySafe} queue=${queueRowOf(q13a, E.CTEA) ? "listed" : "absent"}`);
  check("13a ...the project exists in Odoo; the creating_project intent is still recorded; the delivery row has no projectId",
    "odooProjects=1 intent=creating_project row=yes projectId=none",
    `odooProjects=${committed13a.length} intent=${h13a?.intent?.step ?? "none"} row=${row13a ? "yes" : "no"} projectId=${Number(row13a?.projectId) > 0 ? row13a.projectId : "none"}`);
  const m13a = snap();
  const r13a = await handover("boe1", E.CTEA, {});
  const h13ar = await afterPost(r13a, E.CTEA);
  const search13a = callsFrom(m13a).find((c) => c.model === "project.project" && c.method === "search_read"
    && String(leafOf(c, "description", "like")?.[2] ?? "").includes(`eng:${E.CTEA}|`));
  check("13a ...the retry: 202; its marker search_read finds the committed project; adopted: already_existed",
    "202 search rows=1 already_existed", `${r13a.status} search ${search13a ? `rows=${search13a.resultCount}` : "absent"} ${h13ar?.state}`);
  const creates13a = allCreates("project.project", (v) => Number(v.partner_id) === P.CTEA);
  const row13ar = rowsFor(E.CTEA)[0] || null;
  check("13a ...one project create in total; the row's projectId is the committed id, and the row is active",
    `creates=1 projectId=${committed13a[0]?.id ?? "-"} active tasks=${taskCount(T.ONE)}`,
    `creates=${creates13a.length} projectId=${row13ar?.projectId} ${row13ar?.status} tasks=${committed13a[0] ? tasksIn(committed13a[0].id).length : "-"}`);

  commitThenError("res.partner", "create");
  const t13b = await handover("boe1", E.CTEB, { partner: { create: true } });
  const h13b = await afterPost(t13b, E.CTEB);
  disarmFaults();
  const pm13b = partnerMarker(C.CTEB);
  const committed13b = mock.tables["res.partner"].filter((p) => p.comment === pm13b);
  check("13b res.partner.create committed in Odoo, then answered an error: failed at the partner step, retry-safe; the partner exists; the client still unlinked",
    "202 failed step=partner retrySafe=true odooPartners=1 odooPartnerId=null",
    `${t13b.status} ${h13b?.state} step=${stepWord(h13b, "partner")} retrySafe=${h13b?.outcome?.retrySafe} odooPartners=${committed13b.length} odooPartnerId=${J(clientRec(C.CTEB)?.odooPartnerId)}`);
  const m13b = snap();
  const r13b = await handover("boe1", E.CTEB, { partner: { create: true } });
  const h13br = await afterPost(r13b, E.CTEB);
  const search13b = callsFrom(m13b).find((c) => c.model === "res.partner" && c.method === "search_read" && leafOf(c, "comment", "like")?.[2] === pm13b);
  check("13b ...the retry: its marker search_read finds the committed partner and adopts it; no partner create; created",
    "202 search rows=1 partnerCreates=0 created", `${r13b.status} search ${search13b ? `rows=${search13b.resultCount}` : "absent"} partnerCreates=${createsOf(writesFrom(m13b), "res.partner").length} ${h13br?.state}`);
  check("13b ...one partner create in total; the client is linked to the committed partner",
    `creates=1 odooPartnerId=${committed13b[0]?.id ?? "-"}`, `creates=${allCreates("res.partner", (v) => v.comment === pm13b).length} odooPartnerId=${clientRec(C.CTEB)?.odooPartnerId}`);

  // 13c: the project committed under one Project Manager, then a retry with ANOTHER one (allowed: no project is on
  // record). The marker search finds a project the new PM does not own; it must be refused BEFORE adoption, so no task
  // is made in it and the PM stays changeable, and a retry with the first PM then adopts it.
  commitThenError("project.project", "create");
  const t13c = await handover("boe1", E.CTEC, {});
  const h13c = await afterPost(t13c, E.CTEC);
  disarmFaults();
  const committed13c = mock.tables["project.project"].filter((p) => m2oId(p.partner_id) === P.CTEC);
  const pid13c = committed13c.length === 1 ? committed13c[0].id : null;
  const rowProject = (id) => { const r = rowsFor(id)[0]; return Number(r?.projectId) > 0 ? r.projectId : "none"; };
  check("13c project.project.create committed under the Tax Manager (Odoo user 31), then answered an error: failed at the project step, retry-safe; the project exists; the row has no projectId",
    "202 failed step=project retrySafe=true odooProjects=1 owner=31 projectId=none",
    `${t13c.status} ${h13c?.state} step=${stepWord(h13c, "project")} retrySafe=${h13c?.outcome?.retrySafe} odooProjects=${committed13c.length} owner=${m2oId(committed13c[0]?.user_id)} projectId=${rowProject(E.CTEC)}`);
  const m13c = snap();
  const r13c = await handover("boe1", E.CTEC, { projectManagerAccountId: BY.colleague.id });
  const h13cr = await afterPost(r13c, E.CTEC);
  check("13c ...the retry with ANOTHER Project Manager (Odoo user 33): refused before adoption as PROJECT_OTHER_PM, retry-safe, the message naming the first PM; no Odoo write (no task in that project); the row still has no projectId; no project on record, so the PM is not locked",
    "202 failed PROJECT_OTHER_PM retrySafe=true names=yes writes=0 tasks=0 projectId=none projectExists=false",
    `${r13c.status} ${h13cr?.state} ${h13cr?.outcome?.code} retrySafe=${h13cr?.outcome?.retrySafe} names=${String(h13cr?.outcome?.message ?? "").includes(BY.tm.name) ? "yes" : "no"} writes=${writesFrom(m13c).length} tasks=${pid13c ? tasksIn(pid13c).length : "-"} projectId=${rowProject(E.CTEC)} projectExists=${h13cr?.outcome?.projectExists}`);
  const r13c2 = await handover("boe1", E.CTEC, { projectManagerAccountId: BY.tm.id });
  const h13c2 = await afterPost(r13c2, E.CTEC);
  const row13c = rowsFor(E.CTEC)[0] || null;
  check("13c ...a retry with the first Project Manager again: 202, adopted, already_existed; one project create in total; the row active on the committed project with user 31; the template's tasks",
    `202 already_existed creates=1 projectId=${pid13c} active managerId=31 tasks=${taskCount(T.ONE)}`,
    `${r13c2.status}${r13c2.code ? ` ${r13c2.code}` : ""} ${h13c2?.state} creates=${allCreates("project.project", (v) => Number(v.partner_id) === P.CTEC).length} projectId=${rowProject(E.CTEC)} ${row13c?.status} managerId=${row13c?.managerId} tasks=${pid13c ? tasksIn(pid13c).length : "-"}`);

  console.log("== 14 an error on the third task");
  failOn("project.task", "create", 3);
  const t14 = await handover("boe1", E.PART, {});
  const h14 = await afterPost(t14, E.PART);
  disarmFaults();
  const row14 = rowsFor(E.PART)[0] || null;
  const pid14 = Number(row14?.projectId) > 0 ? Number(row14.projectId) : null;
  check("14 the 3rd project.task.create fails: failed at the tasks step; the row stays pending with its project; two tasks exist",
    "202 failed step=task status=pending project=yes tasks=2",
    `${t14.status} ${h14?.state} step=${stepWord(h14, "task")} status=${row14?.status} project=${pid14 ? "yes" : "no"} tasks=${pid14 ? tasksIn(pid14).length : "-"}`);
  const w4a = await call("se", "POST", eng(E.PART, "/complete"), { version: engVersion(E.PART), companyId: 1 });
  const q14 = await queue();
  check("14 ...W4 on it: 409 HANDOVER_UNFINISHED; still active and in the queue",
    "409 HANDOVER_UNFINISHED active queue=listed", `${ans(w4a)} ${recById(E.PART)?.state} queue=${queueRowOf(q14, E.PART) ? "listed" : "absent"}`);
  const r14 = await handover("boe1", E.PART, {});
  const h14r = await afterPost(r14, E.PART);
  const names14 = pid14 ? tasksIn(pid14).map((t) => t.name) : [];
  check("14 ...the retry: already_existed with the exact task count (each template task once); the row is active",
    `202 already_existed tasks=${J(taskNames(T.ONE).sort())} creates=${taskCount(T.ONE)} status=active`,
    `${r14.status} ${h14r?.state} tasks=${J([...names14].sort())} creates=${allCreates("project.task", (v) => Number(v.project_id) === pid14).length} status=${rowsFor(E.PART)[0]?.status}`);
  const w4b = await call("se", "POST", eng(E.PART, "/complete"), { version: engVersion(E.PART), companyId: 1 });
  check("14 ...W4 then succeeds: 200 completed", "200 completed", `${w4b.status} ${recById(E.PART)?.state}`);

  console.log("== 15 the template by id");
  const recTpl = tplById(T.REC);
  const put15 = await call("admin", "PUT", `/integrations/odoo/services/${encodeURIComponent(recTpl.name)}`, { name: REC_RENAMED, stages: recTpl.stages });
  const row15 = rowsFor(E.REC)[0] || null;
  const m15 = snap();
  const d15 = row15 ? await call("admin", "POST", `/integrations/odoo/engagements/${row15.id}/materialize`, { period: CURRENT_YM, dryRun: true })
    : { status: "no delivery row", json: null };
  const expected15 = (d15.json?.before?.expected || []).map((x) => x?.name);
  check("15 rename T.REC in Settings, then a /materialize dry run of E_REC's delivery row for this month: T.REC's tasks are expected (not the decoy's), the batch is complete, nothing written",
    `rename=200 dryRun=200 expected=${J(taskNames(T.REC))} state=complete writes=0`,
    `rename=${put15.status} dryRun=${d15.status} expected=${J(expected15)} state=${d15.json?.before?.state} writes=${writesFrom(m15).length}`);

  console.log("== 18 repeat work");
  const c18 = await call("se", "POST", eng(E.ONE, "/complete"), { version: engVersion(E.ONE), companyId: 1 });
  const f18 = await call("se", "POST", eng(E.ONE, "/follow-up"), { version: engVersion(E.ONE), companyId: 1, action: "create", templateId: T.ONE,
    type: "one_time", basis: "total", amount: 5000, source: "existing_client" });
  const FO = Number.isSafeInteger(f18.json?.opportunity?.id) ? f18.json.opportunity.id : null;
  const won18 = FO ? await call("se", "POST", opp(FO, "/stage"), { version: recById(FO)?.version, companyId: 1, to: "won", term: { end: shiftDay(TODAY, 90) } }) : { status: "no follow-up" };
  const sw18 = FO ? await call("se", "POST", opp(FO, "/start-work"), { version: recById(FO)?.version, companyId: 1 }) : { status: "no follow-up" };
  const EFU = Number.isSafeInteger(sw18.json?.engagement?.id) ? sw18.json.engagement.id : null;
  check("18 complete E_ONE (W4) 200; a follow-up for the same service (W5) 201; Won 200; Start work 201 provisional",
    "200 201 200 201 provisional", `${c18.status} ${f18.status} ${won18.status} ${sw18.status} ${sw18.json?.engagement?.state}`);
  const t18 = EFU ? await handover("boe1", EFU, {}) : { status: "no engagement", json: null };
  const h18 = EFU ? await afterPost(t18, EFU) : null;
  const row18 = EFU ? rowsFor(EFU)[0] || null : null;
  const partnerOfOne = clientRec(C.ONE)?.odooPartnerId;
  check("18 ...route 13 on the follow-up with the stored partner: created, not EXISTING_PROJECT; its own delivery row for the same partner and service",
    `202 created rows=1 clientId=${partnerOfOne} templateId=${T.ONE} project=new`,
    `${t18.status} ${h18?.state}${h18?.outcome?.code && h18.state !== "created" ? ` (${h18.outcome.code})` : ""} rows=${EFU ? rowsFor(EFU).length : "-"} clientId=${row18?.clientId} templateId=${row18?.templateId} project=${Number(row18?.projectId) > 0 && Number(row18.projectId) !== pid8 ? "new" : J(row18?.projectId)}`);

  console.log("== 16-17 notifications and the mock");
  const notes16 = pmNotes();
  const forOne = notes16.filter((n) => String(n.dedupeKey || "").startsWith(`crm:engagement:${E.ONE}:`));
  check("16 the Project Manager is notified once for E_ONE (the created handover, not again for the already of row 10), by account id",
    `1 target=${BY.tm.id} audience=all`, `${forOne.length} target=${forOne.map((n) => n.targetAccountId).join(",")} audience=${forOne.map((n) => n.audience).join(",")}`);
  const createdOrAdopted = [E.ONE, E.REC, E.RACE, E.P1, E.CTEA, E.CTEB, E.CTEC, E.PART, ...(EFU ? [EFU] : [])];
  const perEngagement = createdOrAdopted.map((id) => notes16.filter((n) => String(n.dedupeKey || "").startsWith(`crm:engagement:${id}:`)).length);
  check("16 ...every crm_project_manager notification is addressed to the PM's account (no broadcast), one per handed-over engagement",
    `all to ${BY.tm.id}; per engagement ${createdOrAdopted.map(() => 1).join(",")}`,
    `${notes16.length && notes16.every((n) => Number(n.targetAccountId) === BY.tm.id) ? `all to ${BY.tm.id}` : J(notes16.map((n) => n.targetAccountId))}; per engagement ${perEngagement.join(",")}`);
  check("17 the mock met no unknown model, field, operator or x2many command in the whole run", "none",
    mock.unknown.length ? [...new Set(mock.unknown.map((u) => u.what))].join("; ") : "none");
  await stop();

  // ══ pure rows: the shipped functions, imported ══════════════════════════════════════════════════
  console.log("== P pure");
  const need = (name) => (typeof core[name] === "function" ? core[name] : null);
  const scopeDecision = need("crmOdooScopeDecision"); const scopeRecord = need("crmOdooScopeRecord");
  const dword = (d) => (d?.ok === true ? "ok" : d?.ok === false ? `refused ${d.code}` : `answer ${J(d).slice(0, 60)}`);
  const decideOn = (scope, model, method, args, switchOn = true) => (scopeDecision
    ? safe(() => dword(scopeDecision(scope, { model, method, args, switchOn }))) : "crmOdooScopeDecision not exported");
  const verdict = (w) => (w === "ok" ? "ok" : String(w).startsWith("refused") ? "refused" : w);
  const PM = "[[KZCRM|client:9]]"; const PJ = "[[KZCRM|eng:21|delivery:61]]";
  // The runner's starting scope (plan §2.7 B), exactly as it builds it.
  const pScope = (extra = {}) => ({ companyId: 1, partnerId: 7011, pmUid: 31, partnerMarker: PM, projectMarker: PJ,
    allowPartnerCreate: false, allowProjectCreate: true, deliveryEngagementId: 61, projectId: null, ...extra });
  const projectVals = (extra = {}) => ({ name: "Harness Pure Project", partner_id: 7011, user_id: 31, date_start: false, date: false,
    allow_milestones: false, company_id: 1, description: PJ, ...extra });
  const partnerVals = (extra = {}) => ({ name: "Harness Pure Client", is_company: true, customer_rank: 1, company_id: 1, comment: PM, ...extra });
  const taskVals = (projectId) => ({ name: "Harness pure task", project_id: projectId, stage_id: 5, user_ids: [[6, 0, []]] });

  const readCalls = [["res.partner", "search_read", [[["id", "=", 1]]]], ["res.partner", "read", [[1]]], ["project.project", "search", [[]]],
    ["project.task", "search_count", [[]]], ["project.task", "fields_get", []]];
  const writeCalls = [["project.project", "create", [projectVals()]], ["res.partner", "create", [partnerVals()]], ["project.task", "create", [taskVals(555)]],
    ["project.project", "unlink", [[555]]], ["crm.lead", "write", [[5], { stage_id: 3 }]]];
  const openScope = () => pScope({ allowPartnerCreate: true });
  check("P1 switch off: search_read, read, search, search_count and fields_get allowed", readCalls.map(() => "ok"),
    readCalls.map(([m, me, a]) => decideOn(openScope(), m, me, a, false)));
  check("P1 switch off: a project, partner and task create, an unlink and a crm.lead write all refused WRITES_OFF", writeCalls.map(() => "refused WRITES_OFF"),
    writeCalls.map(([m, me, a]) => decideOn(openScope(), m, me, a, false)));

  const s = pScope();
  const okCreate = decideOn(s, "project.project", "create", [projectVals()]);
  const wrongCompany = decideOn(s, "project.project", "create", [projectVals({ company_id: 2 })]);
  const wrongPartner = decideOn(s, "project.project", "create", [projectVals({ partner_id: 7099 })]);
  const nullMarker = decideOn(pScope({ projectMarker: null }), "project.project", "create", [projectVals()]);
  // The allowed create is recorded by the SHIPPED recorder, which is what makes the next create "a second one".
  const recorded = scopeRecord ? safe(() => { scopeRecord(s, { model: "project.project", method: "create", result: 555 }); return "recorded"; }) : "crmOdooScopeRecord not exported";
  const second = decideOn(s, "project.project", "create", [projectVals()]);
  const unlinkOwn = decideOn(s, "project.project", "unlink", [[555]]);
  const unlinkOther = decideOn(s, "project.project", "unlink", [[556]]);
  const taskOwn = decideOn(s, "project.task", "create", [taskVals(555)]);
  const taskOther = decideOn(s, "project.task", "create", [taskVals(556)]);
  const leadWrite = decideOn(s, "crm.lead", "write", [[5], { stage_id: 3 }]);
  const partnerOk = decideOn(pScope({ allowPartnerCreate: true }), "res.partner", "create", [partnerVals()]);
  const { comment: _dropped, ...noComment } = partnerVals();
  const partnerNoComment = decideOn(pScope({ allowPartnerCreate: true }), "res.partner", "create", [noComment]);
  const partnerNullMarker = decideOn(pScope({ allowPartnerCreate: true, partnerMarker: null }), "res.partner", "create", [partnerVals({ comment: null })]);
  check("P2 allowed controls: the right project create, recorded, then the unlink of that project, a task in it, the right partner create",
    ["ok", "recorded", "ok", "ok", "ok"], [okCreate, recorded, unlinkOwn, taskOwn, partnerOk].map(verdict));
  const refusals = { wrongCompany, wrongPartner, nullMarker, second, unlinkOther, taskOther, leadWrite, partnerNoComment, partnerNullMarker };
  check("P2 refused: a project for another company, for another partner, with a null scope marker, a second project, an unlink of an id the scope did not create, a task for another project, a crm.lead write, a partner create without the marker, and with a null scope marker",
    Object.keys(refusals).map((k) => `${k}:refused`), Object.entries(refusals).map(([k, w]) => `${k}:${verdict(w)}`));
  console.log(`        codes: ${Object.entries(refusals).map(([k, w]) => `${k}=${String(w).replace(/^refused /, "")}`).join(" ")}`);

  const claimFn = need("decideHandoverClaim");
  const BOOT_A = "boot-harness-a"; const BOOT_B = "boot-harness-b";
  const attempt = (bootId) => ({ attemptId: "attempt-harness-1", bootId, at: iso(0), byAccountId: BY.boe1.id, projectManagerAccountId: BY.tm.id,
    confirmNear: false, step: null, result: null, code: null, endedAt: null });
  const pEng = (handoverExtra = {}, extra = {}) => ({ ...engagementRecord(3, 1, T.ONE, "active"), ...extra, handover: { ...queuedHandover(), ...handoverExtra } });
  const pClient = (odooPartnerId) => ({ kind: "client", id: 1, companyId: 1, name: "Harness Pure Client", nameKey: nameKey("Harness Pure Client"), dubai: false,
    clientHandlerAccountId: BY.coo.id, odooPartnerId, archived: false, version: 1, createdAt: iso(40), createdByAccountId: 1, updatedAt: iso(40), updatedByAccountId: 1 });
  const claimWord = (d) => (d?.ok === false ? `${d.status} ${d.code}` : d?.already === true || d?.result === "already" ? "already"
    : d?.ok === true ? `mode=${d.mode ?? d.partnerMode ?? d.partner?.mode ?? "?"}` : `answer ${J(d).slice(0, 60)}`);
  const claim = (engagement, client, partner, { pm = BY.tm.id, projectOnRecord = false } = {}) => (claimFn
    ? safe(() => claimWord(claimFn({ engagement, client, body: { version: 1, projectManagerAccountId: pm, ...(partner === undefined ? {} : { partner }) },
      bootId: BOOT_A, projectOnRecord })))
    : "decideHandoverClaim not exported");
  const unlinked = pClient(null); const linked = pClient(7011);
  check("P3 decideHandoverClaim, states: cancelled and completed engagements 409 ENGAGEMENT_STATE; a created handover is already; an attempt of THIS boot in progress 409; one of another boot (interrupted) is claimable",
    ["409 ENGAGEMENT_STATE", "409 ENGAGEMENT_STATE", "already", "409 HANDOVER_IN_PROGRESS", "mode=create"],
    [claim(pEng({}, { state: "cancelled" }), unlinked, { create: true }), claim(pEng({}, { state: "completed" }), unlinked, { create: true }),
      claim(pEng({ state: "created" }), linked, undefined),
      claim(pEng({ state: "in_progress", attempts: [attempt(BOOT_A)] }), unlinked, { create: true }),
      claim(pEng({ state: "in_progress", attempts: [attempt(BOOT_B)] }), unlinked, { create: true })]);
  check("P3 ...the body and the partner mode from the STORED client: confirmNear with a link 400; create or another link on a linked client 400 PARTNER_MISMATCH; nothing on a linked client or its own link is stored; an unlinked client needs a partner; link and create",
    ["400 FIELD_INVALID", "400 PARTNER_MISMATCH", "400 PARTNER_MISMATCH", "mode=stored", "mode=stored", "400 PARTNER_REQUIRED", "mode=link", "mode=create"],
    [claim(pEng(), unlinked, { linkId: 7011, confirmNear: true }), claim(pEng(), linked, { create: true }), claim(pEng(), linked, { linkId: 7012 }),
      claim(pEng(), linked, undefined), claim(pEng(), linked, { linkId: 7011 }), claim(pEng(), unlinked, undefined),
      claim(pEng(), unlinked, { linkId: 7011 }), claim(pEng(), unlinked, { create: true, confirmNear: true })]);
  check("P3 ...the PM lock: a different PM once a project is on record 409 PM_LOCKED; the same PM passes; before a project a different PM passes",
    ["409 PM_LOCKED", "mode=stored", "mode=stored"],
    [claim(pEng({ state: "failed", projectManagerAccountId: BY.tm.id }), linked, undefined, { pm: BY.ts.id, projectOnRecord: true }),
      claim(pEng({ state: "failed", projectManagerAccountId: BY.tm.id }), linked, undefined, { pm: BY.tm.id, projectOnRecord: true }),
      claim(pEng({ state: "failed", projectManagerAccountId: BY.tm.id }), linked, undefined, { pm: BY.ts.id, projectOnRecord: false })]);

  const refusalState = need("crmHandoverRefusalState"); const delivered = need("crmHandoverDelivered"); const termEditable = need("crmHandoverTermEditable");
  const fnOr = (fn, name, ...args) => (fn ? safe(() => fn(...args)) : `${name} not exported`);
  check("P4 crmHandoverRefusalState: refused while nothing is delivered; failed once a delivery row or a project is on record; failed for ODOO_UNAVAILABLE",
    ["refused", "failed", "failed", "failed"],
    [fnOr(refusalState, "crmHandoverRefusalState", { state: "queued" }, "PM_NOT_LINKED"),
      fnOr(refusalState, "crmHandoverRefusalState", { state: "failed", deliveryEngagementId: 61 }, "TEMPLATE_MISSING"),
      fnOr(refusalState, "crmHandoverRefusalState", { state: "refused", odooProjectId: 5 }, "PM_NOT_LINKED"),
      fnOr(refusalState, "crmHandoverRefusalState", { state: "queued" }, "ODOO_UNAVAILABLE")]);
  check("P4 crmHandoverDelivered (nothing, a delivery row, a project, no handover) and crmHandoverTermEditable (queued, refused, failed clean; failed delivered; in progress; created)",
    [false, true, true, false, true, true, true, false, false, false],
    [fnOr(delivered, "crmHandoverDelivered", { state: "queued" }), fnOr(delivered, "crmHandoverDelivered", { state: "failed", deliveryEngagementId: 61 }),
      fnOr(delivered, "crmHandoverDelivered", { state: "failed", odooProjectId: 5 }), fnOr(delivered, "crmHandoverDelivered", null),
      fnOr(termEditable, "crmHandoverTermEditable", { state: "queued" }), fnOr(termEditable, "crmHandoverTermEditable", { state: "refused" }),
      fnOr(termEditable, "crmHandoverTermEditable", { state: "failed" }), fnOr(termEditable, "crmHandoverTermEditable", { state: "failed", deliveryEngagementId: 61 }),
      fnOr(termEditable, "crmHandoverTermEditable", { state: "in_progress" }), fnOr(termEditable, "crmHandoverTermEditable", { state: "created", deliveryEngagementId: 61, odooProjectId: 5 })]);
  const decWord = (d) => (d?.ok === true ? "ok" : d?.ok === false ? `${d.status} ${d.code}` : `answer ${J(d).slice(0, 60)}`);
  const patch = (handoverExtra) => (typeof core.decideEngagementPatch === "function"
    ? safe(() => decWord(core.decideEngagementPatch(pEng(handoverExtra), { version: 1, term: { end: shiftDay(TODAY, 90) } }))) : "decideEngagementPatch not exported");
  check("P4 W3 decideEngagementPatch, a term edit: allowed on failed or refused with nothing delivered; HANDOVER_STARTED once a delivery row is on record or while in progress",
    ["ok", "ok", "409 HANDOVER_STARTED", "409 HANDOVER_STARTED"],
    [patch({ state: "failed" }), patch({ state: "refused" }), patch({ state: "failed", deliveryEngagementId: 61 }), patch({ state: "in_progress", attempts: [attempt(BOOT_A)] })]);
  const complete = (handoverExtra) => (typeof core.decideComplete === "function"
    ? safe(() => decWord(core.decideComplete(pEng(handoverExtra), { now: iso(0), actorId: BY.se.id }))) : "decideComplete not exported");
  check("P4 W4 decideComplete on an active one-off: HANDOVER_UNFINISHED when delivered but not done; HANDOVER_IN_PROGRESS; allowed when nothing was delivered, and when done",
    ["409 HANDOVER_UNFINISHED", "409 HANDOVER_IN_PROGRESS", "ok", "ok", "ok"],
    [complete({ state: "failed", deliveryEngagementId: 61 }), complete({ state: "in_progress", attempts: [attempt(BOOT_A)] }),
      complete({ state: "refused" }), complete({ state: "queued" }), complete({ state: "created", deliveryEngagementId: 61, odooProjectId: 5 })]);

  const failed = rows.filter((ok) => !ok).length;
  console.log(`APP=${APP}  mock=:${MOCK_PORT}  run date ${TODAY} (month ${CURRENT_YM})`);
  console.log(`crm-r4: ${rows.length - failed}/${rows.length} passed`);
  exitCode = failed ? 1 : 0;
} catch (e) {
  console.error(`${e instanceof CouldNotLook ? "COULD NOT LOOK" : "HARNESS ERROR"}: ${e?.stack && !(e instanceof CouldNotLook) ? e.stack : e?.message || e}`);
  exitCode = 2;
} finally {
  try { releaseAllHolds(); } catch {}
  try { if (server && !server.exited) server.proc.kill(); } catch {}
  try { mockServer.close(); } catch {}
  await sleep(300);
  try { fs.rmSync(SCRATCH, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {}
  process.exit(exitCode);
}
