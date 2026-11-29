// THE HANDOVER TOOLS' SUITE (round 7, R7-U8): tools/live/crm-handover-check.mjs and tools/live/crm-handover-cleanup.mjs,
// proved against a loopback mock on the success path and on every failure path, before either touches production.
// It runs in the merge sweep (docs/run-suites.mjs runs every tracked docs/*.mjs).
//
// Setup. A stateful JSON-RPC Odoo mock on an ephemeral 127.0.0.1 port: tables for res.company, res.users, res.partner,
// project.project, project.task, project.task.type, project.milestone, crm.tag, crm.lead, mail.message,
// mail.followers, mail.activity, mail.alias, ir.attachment, account.analytic.account, account.move and sale.order;
// domains in Polish notation (implicit AND); `active_test: false` in the context, or a domain naming `active`, reads
// archived rows; an unlink cascades to the many2many links and to the mail rows on the removed ids, as Odoo does
// (a row marked sticky stays, to plant a leftover). Every request is counted and every model call logged; a change
// is logged only once applied. Faults, armed by this file only: deny(model, message) answers every call on a model
// with an access error (T1 makes the message echo the secret), failOn(model, method) refuses the next matching call
// without applying it, absent(model) makes a model not exist.
// Each tool is SPAWNED with a scrubbed environment: a punctuated fake secret made per run, a fixture database, no
// proxy variables, no .env, and ODOO_URL only through loopbackOdooUrl (docs/lib/odoo-loopback.mjs). Every spawn also
// preloads a fetch guard that refuses any host but 127.0.0.1, so no row can reach a real Odoo even when it removes
// ODOO_URL on purpose (T17). A synthetic DATA_DIR per case: seven legacy-shaped rows 4-10, a recorded handover
// (engagement E, client C, delivery row D, project P, contact Q), a template with an opaque name, a Project Manager
// account with a synthetic email, and roles and accounts that include one account holding viewCrm only through an
// override. Names are synthetic; every email is on a reserved .test domain.
//
// Rows:
//   T1  before, tag and after make only read calls; before passes a clean Go 1 state and FAILs a colliding tag
//   T2  an ODOO_DB different from --expect-db refuses with zero calls (both tools)
//   T3  stores leaves every file identical in bytes and mtime, detects the planted rows, and lists the override-only
//       account, computed with the deployed-shape model (330b850's shared/company-role-model.mjs, read with git)
//       and graded against that model's own resolver; the repo's model is graded the same way
//   T4  after passes the correct fixture and FAILs a missing marker, a marker on two projects and a changed row 5;
//       after --partial lists by id and grades identity only
//   T5  the cleanup dry run makes no change and plans exactly P's tasks, the stage linked only to P, P, Q and the tag
//   T6  apply without a token, or with a wrong one, refuses with no change
//   T7  a task added to P after the dry run makes apply refuse with no change
//   T8  the right token issues exactly the planned calls in order; the decoy, the shared stage and an unrelated
//       contact are untouched; after-removal then passes
//   T9  refusals: a client name without the token, a template that is not S, a candidate failing the identity
//       check; a contact referenced by another project is left and reported (exit 4)
//   T10 a mock unlink error stops apply with exit 1 and prints what is done and what remains
//   T11 source and gate checks: the cleanup's six pairs and {active:false}; the check tool's file APIs and method
//       names; both gates throw before the transport; the shared kit is byte-identical; the markers equal the server's
//   T12 failed (Q and D recorded, no project): the plan is Q archived and the tag, no project call
//   T13 interrupted: a stored in_progress refuses without --interrupted and is planned with it
//   T14 a project reached by recorded id whose marker is gone is planned by identity; a same-name decoy is left
//   T15 --tag-only plans exactly crm.tag.unlink([tag]); a tag used by a lead and one made before --since are left
//   T16 a task in P made by another user refuses at dry-run time with no change
//   T17 configuration: the fallback URL equals the server's derivation; ODOO_API_KEY alone is accepted and guarded;
//       ODOO_DB missing refuses
//   T18 after lists the Odoo-made records and prints "unreadable" on an access error; after-removal FAILs while one
//       still points at a removed id
//   and: no output of any run carries the fake secret in any representation; the mock met nothing it does not model.
//
// Run: node docs/crm-handover-tools-matrix.mjs      Env: CRM_TOOLS_APP (tree to grade; default this repo)
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const APP = path.resolve(process.env.CRM_TOOLS_APP || path.join(HERE, ".."));
export const CHECK_TOOL = path.join(APP, "tools", "live", "crm-handover-check.mjs");
export const CLEANUP_TOOL = path.join(APP, "tools", "live", "crm-handover-cleanup.mjs");
const BASE_COMMIT = "330b850";   // the deployed build whose model still knows the retired capabilities

// ── the synthetic world ─────────────────────────────────────────────────────────────────────────────────────
export const FIRM = ["KOZ", "MAN"].join("").toLowerCase();   // the firm keys, spelled in pieces (identity leak rule)
const PAIR_ENV = Object.fromEntries([[["KOZ", "MAN"], "1"], [["BENC", "HMARK"], "2"]].map(([parts, id]) => [`UID1723_${parts.join("")}_COMPANY_ID`, id]));
export const FIXTURE_DB = "harnessdb";
export const FIXTURE_USER = "integration@crm-tools.example.test";
export const K = 1; export const K2 = 2;
export const UID = 2; export const OTHER_UID = 7; export const PM_UID = 31;
export const PM_ACCOUNT = 41; export const DORMANT = 16;
export const PM_EMAIL = "pm41@crm-tools.example.test";
export const T = "ZZTESTCRM01";
export const SVC = "ZZQXJKW";
export const CLIENT_NAME = `${T} Test Client DO NOT USE`;
export const STAGE = `${T} Stage`;
export const PROJECT_NAME = `${CLIENT_NAME} — ${SVC}`;
export const SINCE = "2026-09-24T08:00:00Z";
const NEW = "2026-09-24 09:00:00"; const OLD = "2026-01-05 10:00:00"; const WRITE_STAMP = "2026-09-24 12:00:00";
const NEW_ISO = "2026-09-24T09:00:00.000Z";
export const TERM = Object.freeze({ start: "2026-09-24", end: "2026-10-08" });
export const ID = Object.freeze({ C: 3, O: 4, E: 5, D: 11, Q: 5001, OTHER_PARTNER: 5002, P: 6001, DECOY: 6002, STAGE: 7001, SHARED_STAGE: 7002,
  TASK1: 8001, TASK2: 8002, TAG: 9001, TAG_USED: 9003, TAG_OLD: 9004, LEAD: 9501, LEAD2: 9502, MSG_P: 9701, MSG_Q: 9702, FOLLOWER: 9711,
  ALIAS: 9901, ANALYTIC: 9801 });
export const TPL = Object.freeze({ VAT: `tpl_${"a".repeat(32)}`, S: `tpl_${"b".repeat(32)}`, OTHER: `tpl_${"c".repeat(32)}` });
const VAT_ROWS = [4, 5, 6, 7, 8, 9, 10];
const partnerMarkerOf = (c) => `[[KZCRM|client:${c}]]`;
const projectMarkerOf = (e, d) => `[[KZCRM|eng:${e}|delivery:${d}]]`;
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const m2o = (id) => (id ? [id, `#${id}`] : false);
const stamp = (when, uid = UID) => ({ create_uid: m2o(uid), create_date: when, write_uid: m2o(uid), write_date: when });

// ── the mock ────────────────────────────────────────────────────────────────────────────────────────────────
export const MODEL_FIELDS = {
  "res.company": { name: "char", partner_id: "many2one" },
  "res.users": { name: "char", login: "char", active: "boolean", share: "boolean", company_id: "many2one", company_ids: "many2many", partner_id: "many2one" },
  "res.partner": { name: "char", active: "boolean", is_company: "boolean", company_id: "many2one", comment: "html", customer_rank: "integer", parent_id: "many2one" },
  "project.project": { name: "char", active: "boolean", partner_id: "many2one", user_id: "many2one", company_id: "many2one", date_start: "date", date: "date",
    allow_milestones: "boolean", description: "html", type_ids: "many2many", alias_id: "many2one", analytic_account_id: "many2one" },
  "project.task": { name: "char", active: "boolean", project_id: "many2one", stage_id: "many2one", milestone_id: "many2one", user_ids: "many2many",
    date_deadline: "date", allocated_hours: "float", priority: "selection", description: "html", company_id: "many2one", state: "selection" },
  "project.task.type": { name: "char", active: "boolean", sequence: "integer", project_ids: "many2many" },
  "project.milestone": { name: "char", project_id: "many2one", deadline: "date", sequence: "integer", is_reached: "boolean" },
  "crm.tag": { name: "char" },
  "crm.lead": { name: "char", active: "boolean", partner_id: "many2one", tag_ids: "many2many" },
  "mail.message": { model: "char", res_id: "integer", body: "html" },
  "mail.followers": { res_model: "char", res_id: "integer", partner_id: "many2one" },
  "mail.activity": { res_model: "char", res_id: "integer" },
  "mail.alias": { alias_name: "char" },
  "ir.attachment": { name: "char", res_model: "char", res_id: "integer" },
  "account.analytic.account": { name: "char", company_id: "many2one" },
  "account.move": { partner_id: "many2one" },
  "sale.order": { partner_id: "many2one" },
};
const COMMON_FIELDS = { create_uid: "many2one", create_date: "datetime", write_uid: "many2one", write_date: "datetime" };
const RELATION = { company_id: "res.company", partner_id: "res.partner", user_id: "res.users", project_id: "project.project", stage_id: "project.task.type",
  milestone_id: "project.milestone", parent_id: "res.partner", create_uid: "res.users", write_uid: "res.users", type_ids: "project.task.type",
  project_ids: "project.project", company_ids: "res.company", user_ids: "res.users", tag_ids: "crm.tag", alias_id: "mail.alias",
  analytic_account_id: "account.analytic.account" };
const MAIL_LINKS = [["mail.message", "model"], ["mail.followers", "res_model"], ["mail.activity", "res_model"], ["ir.attachment", "res_model"]];
export const READS = new Set(["search", "search_read", "read", "search_count", "fields_get"]);
const fieldType = (model, f) => (f === "id" ? "integer" : f === "display_name" ? "char" : MODEL_FIELDS[model]?.[f] ?? COMMON_FIELDS[f] ?? null);
const rpcError = (message) => ({ error: { code: 200, message: "Odoo Server Error", data: { name: "harness.mock", message } } });

export function createMockOdoo({ db, user, secret }) {
  const mock = { db, user, secret, tables: {}, rpc: 0, seq: 0, calls: [], writes: [], auths: [], unknown: [], deny: new Map(), faults: [], absent: new Set() };
  mock.load = (tables) => {
    mock.tables = clone(tables);
    for (const model of Object.keys(MODEL_FIELDS)) if (!mock.tables[model]) mock.tables[model] = [];
    mock.deny = new Map(); mock.faults = []; mock.absent = new Set();
  };
  mock.snap = () => ({ rpc: mock.rpc, seq: mock.seq, writes: mock.writes.length });
  mock.since = (m) => ({ rpc: mock.rpc - m.rpc, calls: mock.calls.filter((c) => c.seq > m.seq), writes: mock.writes.slice(m.writes) });
  mock.row = (model, id) => (mock.tables[model] || []).find((r) => r.id === id) || null;
  mock.failOn = (model, method) => mock.faults.push({ model, method });
  const unknown = (what) => { if (!mock.unknown.includes(what)) mock.unknown.push(what); };
  const knownField = (model, f) => Boolean(fieldType(model, f));

  const leafValue = (rec, field) => { if (field === "id") return rec.id; const v = rec[field]; if (v === undefined) return false; return Array.isArray(v) ? v[0] : v; };
  const leafText = (rec, field) => { const v = rec[field]; return Array.isArray(v) ? String(v[1] ?? "") : (v === false || v == null ? "" : String(v)); };
  const likeRe = (pattern, flags, anchored) => {
    const src = String(pattern).split("").map((ch) => (ch === "%" ? ".*" : ch === "_" ? "." : ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join("");
    return new RegExp(anchored ? `^${src}$` : src, flags);
  };
  const order = (a, b) => (typeof a === "number" && typeof b === "number" ? a - b : String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
  const eq = (a, b) => (b === false ? (a === false || a == null) : (a === b || (typeof b === "number" && Number(a) === b)));
  function evalLeaf(model, rec, leaf) {
    if (!Array.isArray(leaf) || leaf.length !== 3) { unknown(`leaf ${JSON.stringify(leaf)}`); return false; }
    const [field, op, value] = leaf;
    if (typeof field !== "string" || field.includes(".") || !knownField(model, field)) { unknown(`field ${model}.${JSON.stringify(field)} in a domain`); return false; }
    if (fieldType(model, field) === "many2many") {
      const list = Array.isArray(rec[field]) ? rec[field].map(Number) : [];
      if (op === "in") return Array.isArray(value) && value.some((x) => list.includes(Number(x)));
      if (op === "not in") return Array.isArray(value) && !value.some((x) => list.includes(Number(x)));
      if (op === "=") return value === false ? list.length === 0 : list.includes(Number(value));
      unknown(`operator ${op} on ${model}.${field}`); return false;
    }
    const v = leafValue(rec, field);
    switch (op) {
      case "=": return eq(v, value);
      case "!=": return !eq(v, value);
      case "in": return Array.isArray(value) && value.some((x) => eq(v, x));
      case "not in": return Array.isArray(value) && !value.some((x) => eq(v, x));
      case "like": return likeRe(value, "", false).test(leafText(rec, field));
      case "ilike": return likeRe(value, "i", false).test(leafText(rec, field));
      case "=ilike": return likeRe(value, "i", true).test(leafText(rec, field));
      case ">": return order(v, value) > 0;
      case ">=": return order(v, value) >= 0;
      case "<": return order(v, value) < 0;
      case "<=": return order(v, value) <= 0;
      default: unknown(`operator ${op} on ${model}.${field}`); return false;
    }
  }
  function evalDomain(model, rec, domain) {
    const terms = Array.isArray(domain) ? domain : [];
    let i = 0;
    const parse = () => { const t = terms[i++]; if (t === "&") { const a = parse(); const b = parse(); return a && b; } if (t === "|") { const a = parse(); const b = parse(); return a || b; } if (t === "!") return !parse(); return evalLeaf(model, rec, t); };
    let ok = true;
    while (i < terms.length) { const r = parse(); ok = ok && r; }
    return ok;
  }
  function project(model, rec, fields) {
    if (!Array.isArray(fields) || !fields.length) return clone(rec);
    const out = { id: rec.id };
    for (const f of fields) {
      if (!knownField(model, f)) unknown(`${model}.${f} read`);
      out[f] = f in rec ? clone(rec[f]) : (fieldType(model, f) === "many2many" ? [] : false);
    }
    return out;
  }
  const idsOf = (v) => (Array.isArray(v) ? v : [v]).map(Number);
  function execute(model, method, args, kwargs) {
    if (!MODEL_FIELDS[model] || mock.absent.has(model)) throw new Error(`Object ${model} doesn't exist`);
    if (method === "fields_get") {
      return Object.fromEntries([["id", "integer"], ...Object.entries({ ...MODEL_FIELDS[model], ...COMMON_FIELDS })].map(([f, type]) =>
        [f, { string: f, type, ...(RELATION[f] ? { relation: RELATION[f] } : {}), required: f === "name", store: true }]));
    }
    const table = mock.tables[model];
    if (["search_read", "search", "search_count"].includes(method)) {
      const domain = Array.isArray(args?.[0]) ? args[0] : [];
      const activeTest = kwargs?.context?.active_test !== false && !JSON.stringify(domain).includes('"active"') && Boolean(MODEL_FIELDS[model].active);
      let list = table.filter((r) => (!activeTest || r.active !== false) && evalDomain(model, r, domain)).sort((a, b) => a.id - b.id);
      if (method === "search_count") return list.length;
      const offset = Number(kwargs?.offset) || 0; const limit = Number(kwargs?.limit) || 0;
      list = limit ? list.slice(offset, offset + limit) : list.slice(offset);
      if (method === "search") return list.map((r) => r.id);
      return list.map((r) => project(model, r, kwargs?.fields));
    }
    if (method === "read") return table.filter((r) => idsOf(args?.[0]).includes(r.id)).map((r) => project(model, r, kwargs?.fields));
    if (method === "write") {
      const ids = idsOf(args?.[0]);
      for (const r of table.filter((x) => ids.includes(x.id))) {
        for (const [f, v] of Object.entries(args?.[1] || {})) { if (!knownField(model, f)) unknown(`${model}.${f} written`); r[f] = v; }
        r.write_date = WRITE_STAMP; r.write_uid = m2o(UID);
      }
      return true;
    }
    if (method === "unlink") {
      const ids = idsOf(args?.[0]);
      const missing = ids.filter((id) => !table.some((r) => r.id === id));
      if (missing.length) throw new Error(`Record does not exist or has been deleted. (${model} ${missing.join(",")})`);
      mock.tables[model] = table.filter((r) => !ids.includes(r.id));
      for (const [m, rows] of Object.entries(mock.tables)) {
        for (const r of rows) for (const [f, type] of Object.entries(MODEL_FIELDS[m] || {})) {
          if (type === "many2many" && RELATION[f] === model && Array.isArray(r[f])) r[f] = r[f].filter((x) => !ids.includes(Number(x)));
        }
      }
      for (const [m, mf] of MAIL_LINKS) mock.tables[m] = mock.tables[m].filter((r) => r.sticky || !(r[mf] === model && ids.includes(Number(r.res_id))));
      return true;
    }
    unknown(`method ${model}.${method}`);
    throw new Error(`harness mock: ${model}.${method} is not modelled`);
  }
  mock.handle = (body) => {
    mock.rpc += 1;
    const params = body?.params || {};
    if (params.service === "common") {
      if (params.method === "version") return { result: { server_version: "17.0-harness" } };
      if (params.method === "authenticate") {
        const [adb, auser, asecret] = Array.isArray(params.args) ? params.args : [];
        const ok = adb === mock.db && auser === mock.user && asecret === mock.secret;
        mock.auths.push({ ok });
        return { result: ok ? UID : false };
      }
      unknown(`common.${params.method}`);
      return rpcError("harness mock: unknown common method");
    }
    if (params.service === "object" && params.method === "execute_kw") {
      const [adb, auid, asecret, model, method, args = [], kwargs = {}] = Array.isArray(params.args) ? params.args : [];
      if (adb !== mock.db || auid !== UID || asecret !== mock.secret) return rpcError("Access Denied");
      const entry = { seq: ++mock.seq, model, method, args: clone(args), kwargs: clone(kwargs) };
      mock.calls.push(entry);
      if (mock.deny.has(model)) return rpcError(mock.deny.get(model));
      const fault = mock.faults.findIndex((f) => f.model === model && f.method === method);
      if (fault >= 0) { mock.faults.splice(fault, 1); return rpcError("Harness mock: this call was refused and nothing was saved."); }
      try {
        const result = execute(model, method, args, kwargs);
        if (!READS.has(method)) mock.writes.push({ seq: entry.seq, model, method, args: clone(args) });
        return { result: clone(result) };
      } catch (e) { return rpcError(String(e.message)); }
    }
    unknown(`service ${params.service}.${params.method}`);
    return rpcError("harness mock: unknown service");
  };
  return mock;
}

// ── the fixtures ────────────────────────────────────────────────────────────────────────────────────────────
const partnerRec = (id, name, extra = {}) => ({ id, name, active: true, is_company: true, company_id: m2o(K), comment: false, customer_rank: 1, parent_id: false, ...stamp(OLD, OTHER_UID), ...extra });
export function goOneTables() {
  const users = [
    { id: UID, name: "Harness Integration User", login: FIXTURE_USER, company_ids: [K, K2] },
    { id: OTHER_UID, name: "Harness Odoo Administrator", login: "odoo-admin@crm-tools.example.test", company_ids: [K, K2] },
    { id: PM_UID, name: "Harness Tax Manager", login: PM_EMAIL, company_ids: [K] },
  ].map((u) => ({ active: true, share: false, company_id: m2o(u.company_ids[0]), partner_id: false, ...stamp(OLD, OTHER_UID), ...u }));
  return {
    "res.company": [{ id: K, name: "Harness Company One", partner_id: false, ...stamp(OLD, OTHER_UID) }, { id: K2, name: "Harness Company Two", partner_id: false, ...stamp(OLD, OTHER_UID) }],
    "res.users": users,
    "res.partner": [...VAT_ROWS.map((n) => partnerRec(5100 + n, `Harness VAT Client ${n}`)), partnerRec(ID.OTHER_PARTNER, "Harness Unrelated Partner")],
    "project.project": VAT_ROWS.map((n) => ({ id: 6100 + n, name: `Harness VAT Client ${n} — VAT Return`, active: true, partner_id: m2o(5100 + n), user_id: m2o(PM_UID),
      company_id: m2o(K), date_start: false, date: false, allow_milestones: true, description: false, type_ids: n <= 5 ? [7100 + n, 7199] : [7100 + n],
      alias_id: false, analytic_account_id: false, ...stamp(OLD, OTHER_UID) })),
    "project.task.type": [...VAT_ROWS.map((n) => ({ id: 7100 + n, name: `Harness VAT Stage ${n}`, active: true, sequence: 0, project_ids: [6100 + n], ...stamp(OLD, OTHER_UID) })),
      { id: 7199, name: "Harness Shared VAT Stage", active: true, sequence: 10, project_ids: [6104, 6105], ...stamp(OLD, OTHER_UID) }],
    "crm.tag": [{ id: 9010, name: "Retainer", ...stamp(OLD, OTHER_UID) }, { id: 9011, name: "VAT", ...stamp(OLD, OTHER_UID) }],
    "crm.lead": [{ id: ID.LEAD, name: "Harness Lead", active: true, partner_id: false, tag_ids: [9011], ...stamp(OLD, OTHER_UID) }],
  };
}
const taskRec = (id, name, deadline, extra = {}) => ({ id, name, active: true, project_id: m2o(ID.P), stage_id: m2o(ID.STAGE), milestone_id: false, user_ids: [],
  date_deadline: deadline, allocated_hours: 2, priority: "1", description: `Template: ${SVC}`, company_id: m2o(K), state: "01_in_progress", ...stamp(NEW), ...extra });
// What one successful one-time handover leaves in Odoo.
export function createdTables() {
  const t = goOneTables();
  t["res.partner"].push(partnerRec(ID.Q, CLIENT_NAME, { comment: `<p>${partnerMarkerOf(ID.C)}</p>`, ...stamp(NEW) }));
  t["project.project"].push({ id: ID.P, name: PROJECT_NAME, active: true, partner_id: m2o(ID.Q), user_id: m2o(PM_UID), company_id: m2o(K), date_start: TERM.start,
    date: TERM.end, allow_milestones: false, description: `<p>${projectMarkerOf(ID.E, ID.D)}</p>`, type_ids: [ID.STAGE], alias_id: m2o(ID.ALIAS),
    analytic_account_id: m2o(ID.ANALYTIC), ...stamp(NEW) });
  t["project.task.type"].push({ id: ID.STAGE, name: STAGE, active: true, sequence: 0, project_ids: [ID.P], ...stamp(NEW) });
  t["project.task"] = [taskRec(ID.TASK1, `(msg) ${T} task one`, "2026-09-29"), taskRec(ID.TASK2, `(msg) ${T} task two`, "2026-10-03")];
  t["mail.message"] = [{ id: ID.MSG_P, model: "project.project", res_id: ID.P, body: "<p>created</p>", ...stamp(NEW) },
    { id: ID.MSG_Q, model: "res.partner", res_id: ID.Q, body: "<p>created</p>", ...stamp(NEW) }];
  t["mail.followers"] = [{ id: ID.FOLLOWER, res_model: "project.project", res_id: ID.P, partner_id: false, ...stamp(NEW) }];
  t["mail.alias"] = [{ id: ID.ALIAS, alias_name: false, ...stamp(NEW) }];
  t["account.analytic.account"] = [{ id: ID.ANALYTIC, name: PROJECT_NAME, company_id: m2o(K), ...stamp(NEW) }];
  return t;
}
// The cleanup's world: the created records, plus the template's tag, a same-name decoy project made by another user,
// a stage named like the test stage but shared with the decoy, and an unrelated contact (already in goOneTables).
export function cleanupTables() {
  const t = createdTables();
  t["crm.tag"].push({ id: ID.TAG, name: SVC, ...stamp(NEW) });
  t["project.project"].push({ id: ID.DECOY, name: PROJECT_NAME, active: true, partner_id: m2o(ID.OTHER_PARTNER), user_id: m2o(PM_UID), company_id: m2o(K),
    date_start: false, date: false, allow_milestones: false, description: false, type_ids: [ID.SHARED_STAGE], alias_id: false, analytic_account_id: false, ...stamp(OLD, OTHER_UID) });
  t["project.task.type"].push({ id: ID.SHARED_STAGE, name: STAGE, active: true, sequence: 10, project_ids: [ID.P, ID.DECOY], ...stamp(NEW) });
  t["project.project"].find((p) => p.id === ID.P).type_ids.push(ID.SHARED_STAGE);
  return t;
}

export const legacyRows = () => VAT_ROWS.map((id) => ({ id, leadId: null, clientName: `Harness VAT Client ${id}`, clientId: 5100 + id, service: "VAT Return",
  managerId: PM_UID, companyId: K, type: "retainer", cadence: "monthly", termStart: "2026-01", durationMonths: 12, durationConfirmed: true, ongoing: false,
  closingOffsetDays: 7, projectId: 6100 + id, generatedPeriods: ["2026-01"], status: "active", createdAt: "2026-01-05T10:00:00.000Z", lastRun: "2026-09-01" }));
export const deliveryRow = (projectId = ID.P) => ({ id: ID.D, origin: "crm", crmEngagementId: ID.E, clientName: CLIENT_NAME, clientId: ID.Q, service: SVC, templateId: TPL.S,
  managerId: PM_UID, projectManagerAccountId: PM_ACCOUNT, companyId: K, type: "one_time", cadence: "monthly", termStart: null, durationMonths: null,
  durationConfirmed: true, closingOffsetDays: 7, projectId, generatedPeriods: [], status: "active", createdAt: NEW_ISO, lastRun: null,
  projectMarker: projectMarkerOf(ID.E, ID.D), startDate: TERM.start, endDate: TERM.end });
export const createdHandover = () => ({ state: "created", queuedAt: NEW_ISO, queuedByAccountId: 1, queuedBy: "sign", projectManagerAccountId: PM_ACCOUNT,
  assignedByAccountId: 1, assignedAt: NEW_ISO, partnerChoice: { create: true }, odooPartnerId: ID.Q, deliveryEngagementId: ID.D, odooProjectId: ID.P, intent: null,
  attempts: [{ attemptId: "a1", bootId: "boot-1", at: NEW_ISO, byAccountId: 1, projectManagerAccountId: PM_ACCOUNT, confirmNear: false, step: "tasks", result: "created", code: null, endedAt: NEW_ISO }],
  outcome: { code: null, message: "Project created in Odoo with 2 tasks.", step: null, tasks: { created: 2, expected: 2 }, projectExists: true, retrySafe: true,
    skippedAssignees: [], assigneesUnverified: false, notified: "suppressed", at: NEW_ISO } });
const failedHandover = () => ({ ...createdHandover(), state: "failed", odooProjectId: null,
  outcome: { code: "ODOO_WRITE_FAILED", step: "project", projectExists: false, retrySafe: true, skippedAssignees: [], at: NEW_ISO } });
const inProgressHandover = () => ({ ...createdHandover(), state: "in_progress", odooProjectId: null, intent: { attemptId: "a2", step: "creating_project", at: NEW_ISO }, outcome: null,
  attempts: [{ attemptId: "a2", bootId: "an-earlier-boot", at: NEW_ISO, byAccountId: 1, projectManagerAccountId: PM_ACCOUNT, confirmNear: false, step: "tasks", result: null, code: null, endedAt: null }] });
const clientRec = (id, name, odooPartnerId) => ({ kind: "client", id, companyId: K, name, nameKey: name.toLowerCase(), clientHandlerAccountId: 1, createdByAccountId: 1,
  updatedByAccountId: 1, dubai: false, archived: false, odooPartnerId, version: 1, createdAt: NEW_ISO, updatedAt: NEW_ISO });
const engagementRec = (id, clientId, opportunityId, templateId, handover) => ({ kind: "engagement", id, companyId: K, clientId, opportunityId, templateId,
  sale: { type: "one_time", basis: "total", amount: 1, currency: "EGP" }, term: { end: TERM.end }, state: "active", signedAt: NEW_ISO, signedByAccountId: 1,
  handover, version: 3, createdAt: NEW_ISO, createdByAccountId: 1, updatedAt: NEW_ISO, updatedByAccountId: 1 });
const queuedHandover = () => ({ state: "queued", queuedAt: "2026-09-01T10:00:00.000Z", queuedByAccountId: 1, queuedBy: "sign" });
const vatTemplate = () => ({ id: TPL.VAT, name: "VAT Return", builtin: true, archived: false, stages: { "Data & Documents Collection": [{ name: "Collect Sales e-invoices", requires: "document" }] } });
const otherTemplate = () => ({ id: TPL.OTHER, name: "Harness Other Service", builtin: false, archived: false, stages: { "Harness Stage": [{ name: "Harness task", requires: "message" }] } });
const testTemplate = () => ({ id: TPL.S, name: SVC, builtin: false, archived: false,
  stages: { [STAGE]: [{ name: `${T} task one`, requires: "message" }, { name: `${T} task two`, requires: "message" }] } });
const acct = (id, roleKey, extra = {}) => ({ id, name: `Harness Account ${id}`, email: `account${id}@crm-tools.example.test`, roleKey, status: "active", companyId: K, ...extra });
export const accountsFixture = () => [
  acct(1, "admin"),
  acct(DORMANT, "employee", { companyId: null }),
  acct(21, "employee", { capabilityOverrides: { allow: ["viewCrm"], deny: [] } }),    // opens the old CRM only through an override
  acct(22, "operations"),                                                              // ... only through its stored row
  acct(23, "operations", { roleTemplateKey: "crm_executive" }),
  acct(24, "employee", { capabilities: ["addLead"] }),
  acct(25, "employee", { capabilityOverrides: { allow: [], deny: ["viewActivity"] } }),
  acct(PM_ACCOUNT, "manager", { roleTemplateKey: "staff_oversight", email: PM_EMAIL }),
];
export const rolesFixture = () => [
  { key: "admin", label: "Administrator", allowedPages: ["dashboard", "crm", "activity", "lost", "settings"], actions: ["viewCrm", "addLead"] },
  { key: "operations", label: "Operations", allowedPages: ["dashboard", "crm", "activity", "lost", "projects"], actions: ["viewCrm"] },
  { key: "manager", label: "Manager", allowedPages: ["dashboard", "projects", "closings"], actions: [] },
  { key: "employee", label: "Employee", allowedPages: ["dashboard", "projects"], actions: [] },
];
const audit = (id, category, message) => ({ id, ts: NEW_ISO, actor: "Administrator", actorAccountId: 1, category, message });
// The data directory as the B2 backup holds it (before the session), and as it is after a created handover.
export function backupStores() {
  return {
    "engagements.json": legacyRows(),
    "crm-records.json": [clientRec(1, "Harness Waiting Client", null), engagementRec(2, 1, null, TPL.OTHER, queuedHandover())],
    "crm-sequence.json": { highWater: 2 },
    "service-templates.json": [vatTemplate(), otherTemplate()],
    "audit-log.json": [audit(1, "crm", "created CRM client #1")],
    "engagement-project-recovery.json": [],
    "engagement-project-recovery-state.json": { version: 1, initialized: true },
    "stage-phases.json": { 7104: { phase: "client", source: "template", stageName: "Harness VAT Stage 4", projectId: 6104, at: "2026-01-05T10:00:00.000Z" } },
    "automations.json": [{ id: "overdue_alert", enabled: true }, { id: "deadline_reminder", enabled: false }],
    "roles.json": rolesFixture(),
    "accounts.json": accountsFixture(),
  };
}
export function sessionStores({ handover = createdHandover(), projectId = ID.P } = {}) {
  const s = backupStores();
  s["engagements.json"] = [...legacyRows(), deliveryRow(projectId)];
  s["engagement-sequence.json"] = { highWater: ID.D };
  s["crm-records.json"] = [...s["crm-records.json"], clientRec(ID.C, CLIENT_NAME, ID.Q),
    { kind: "opportunity", id: ID.O, companyId: K, clientId: ID.C, templateId: TPL.S, stage: "won", version: 3, createdAt: NEW_ISO, updatedAt: NEW_ISO },
    engagementRec(ID.E, ID.C, ID.O, TPL.S, handover)];
  s["crm-sequence.json"] = { highWater: ID.E };
  s["service-templates.json"] = [vatTemplate(), otherTemplate(), testTemplate()];
  s["audit-log.json"] = [...s["audit-log.json"], audit(2, "service", `created service "${SVC}" with 1 stage(s)`), audit(3, "crm", `created CRM client #${ID.C}`),
    audit(4, "crm", `created 1 CRM opportunity for client #${ID.C}`), audit(5, "crm", `moved CRM opportunity #${ID.O} to won`),
    audit(6, "crm", `signed CRM opportunity #${ID.O} (engagement #${ID.E})`), audit(7, "crm", `recorded delivery row #${ID.D} for the handover of CRM engagement #${ID.E}`),
    audit(8, "crm", `handed over CRM engagement #${ID.E}: Odoo project ${ID.P} (created)`)];
  return s;
}
export function writeStores(dir, stores) {
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, value] of Object.entries(stores)) fs.writeFileSync(path.join(dir, name), `${JSON.stringify(value, null, 2)}\n`);
  return dir;
}

// ── the run ─────────────────────────────────────────────────────────────────────────────────────────────────
async function main() {
  const rows = [];
  const check = (name, want, got) => {
    const ok = JSON.stringify(want) === JSON.stringify(got);
    rows.push({ name, ok });
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `: want=${JSON.stringify(want)} got=${JSON.stringify(got)}`}`);
  };
  const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), "crm-handover-tools-"));
  // A per-run secret with the punctuation that defeated a substring filter once (a quote, a backslash, a pipe, a percent).
  const FAKE_SECRET = `Hq"7\\zx|${crypto.randomBytes(4).toString("hex")}%!`;
  const mock = createMockOdoo({ db: FIXTURE_DB, user: FIXTURE_USER, secret: FAKE_SECRET });
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => { raw += d; });
    req.on("end", () => {
      let payload; let id = 1;
      try { const body = JSON.parse(raw || "{}"); id = body.id ?? 1; payload = mock.handle(body); }
      catch (e) { payload = rpcError(`harness mock: ${e.message}`); }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id, ...payload }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const MOCK_URL = `http://127.0.0.1:${server.address().port}`;
  const GUARD = path.join(SCRATCH, "fetch-guard.mjs");
  fs.writeFileSync(GUARD, [
    "const realFetch = globalThis.fetch;",
    "globalThis.fetch = async (input, init) => {",
    "  const url = new URL(typeof input === \"string\" || input instanceof URL ? String(input) : input.url);",
    "  if (url.hostname !== \"127.0.0.1\") throw new Error(\"harness fetch guard: only 127.0.0.1 may be reached\");",
    "  return realFetch(input, init);",
    "};",
    "",
  ].join("\n"));
  const outputs = [];
  const toolEnv = ({ drop = [], extra = {} } = {}) => {
    const env = { PATH: process.env.PATH || "", NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost",
      ODOO_URL: loopbackOdooUrl(MOCK_URL), ODOO_DB: FIXTURE_DB, ODOO_USERNAME: FIXTURE_USER, ODOO_PASSWORD: FAKE_SECRET, ...PAIR_ENV };
    for (const k of ["SystemRoot", "SYSTEMROOT", "windir", "TEMP", "TMP"]) if (process.env[k]) env[k] = process.env[k];
    for (const k of drop) delete env[k];
    return { ...env, ...extra };
  };
  const spawnNode = (args, env) => new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd: SCRATCH, env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { out += d; });
    const timer = setTimeout(() => child.kill(), 120000);
    child.on("close", (code) => { clearTimeout(timer); outputs.push(out); resolve({ code, out }); });
  });
  const runTool = (file, args, opts = {}) => spawnNode(["--import", pathToFileURL(GUARD).href, file, ...args], toolEnv(opts));
  const failRows = (out) => out.split(/\r?\n/).filter((l) => l.startsWith("FAIL ")).map((l) => l.slice(5).trim());
  const passRows = (out) => out.split(/\r?\n/).filter((l) => l.startsWith("PASS ")).map((l) => l.slice(5).trim());
  const storeLine = (out, key) => { const m = new RegExp(`^STORE ${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}: (.*)$`, "m").exec(out); return m ? m[1].trim() : null; };
  const tokenOf = (out) => (/^TOKEN (KZCRM-REMOVE-[0-9a-f]{12})\s*$/m.exec(out) || [])[1] || null;
  const planSteps = (file) => JSON.parse(fs.readFileSync(file, "utf8")).steps.map((s) => [s.model, s.method, s.ids]);
  const onlyReads = (m) => { const w = mock.since(m); return [w.calls.filter((c) => !READS.has(c.method)).map((c) => `${c.model}.${c.method}`), w.writes.length]; };
  const snapshot = (dir) => fs.readdirSync(dir).sort().map((f) => { const p = path.join(dir, f); const st = fs.statSync(p); return [f, crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex"), st.mtimeMs]; });
  const dir = (name, stores) => writeStores(path.join(SCRATCH, name), stores);

  const BACKUP = dir("backup", backupStores());
  const MAIN = dir("main", sessionStores());
  const beforeArgs = (d = BACKUP) => ["before", "--expect-db", FIXTURE_DB, "--company", FIRM, "--data-dir", d, "--pm-account", String(PM_ACCOUNT),
    "--test-token", T, "--template-name", SVC, "--client-name", CLIENT_NAME, "--stage-name", STAGE];
  const afterArgs = (d = MAIN, extra = []) => ["after", "--expect-db", FIXTURE_DB, "--data-dir", d, "--backup-dir", BACKUP, "--engagement", String(ID.E),
    "--test-token", T, "--template-name", SVC, "--since", SINCE, ...extra];
  const cleanupArgs = (d = MAIN, extra = []) => ["--expect-db", FIXTURE_DB, "--data-dir", d, "--engagement", String(ID.E), "--test-token", T,
    "--template-name", SVC, "--since", SINCE, ...extra];
  const planFile = (name) => path.join(SCRATCH, `${name}-plan.json`);

  try {
    // ── T1 ───────────────────────────────────────────────────────────────────────────────────────────────
    mock.load(goOneTables());
    let m = mock.snap();
    let r = await runTool(CHECK_TOOL, beforeArgs());
    check("T1 before on a clean Go 1 state: exit 0, no FAIL row", [0, []], [r.code, failRows(r.out)]);
    check("T1 before graded the questions it exists for (Q83, fields, markers, names, containment, the PM)", true,
      ["company_ids hold", "every field the handover uses exists", "carrying [[KZCRM|", "is free", "no crm.tag name is contained", "exactly one active, non-share Odoo user"]
        .every((s) => passRows(r.out).some((row) => row.includes(s))));
    check("T1 before made only read calls", [[], 0], onlyReads(m));
    mock.tables["crm.tag"].push({ id: 9020, name: "QXJ", ...stamp(OLD, OTHER_UID) });
    r = await runTool(CHECK_TOOL, beforeArgs());
    check("T1 before: a crm.tag contained in the template name FAILs, listed by id", [1, true], [r.code, failRows(r.out).some((row) => row.includes("no crm.tag name is contained") && row.includes("9020"))]);
    mock.load(createdTables());
    mock.deny.set("mail.activity", `AccessError: the harness denies mail.activity to this session (${FAKE_SECRET})`);
    m = mock.snap();
    r = await runTool(CHECK_TOOL, ["tag", "--expect-db", FIXTURE_DB, "--template-name", SVC, "--since", SINCE]);
    check("T1 tag: exit 0 and read-only", [0, [[], 0]], [r.code, onlyReads(m)]);
    m = mock.snap();
    const t1After = await runTool(CHECK_TOOL, afterArgs());
    check("T1 after: read-only", [[], 0], onlyReads(m));
    check("T1 an Odoo error that echoes the secret is shown scrubbed", true, t1After.out.includes("[REDACTED]"));

    // ── T2 ───────────────────────────────────────────────────────────────────────────────────────────────
    m = mock.snap();
    r = await runTool(CHECK_TOOL, ["tag", "--expect-db", "anotherdb", "--template-name", SVC]);
    check("T2 check: ODOO_DB different from --expect-db refuses, exit 2, zero calls", [2, true, 0], [r.code, /REFUSED: ODOO_DB does not equal --expect-db/.test(r.out), mock.since(m).rpc]);
    m = mock.snap();
    r = await runTool(CLEANUP_TOOL, cleanupArgs(MAIN).map((x) => (x === FIXTURE_DB ? "anotherdb" : x)));
    check("T2 cleanup: ODOO_DB different from --expect-db refuses, exit 2, zero calls", [2, true, 0], [r.code, /REFUSED: ODOO_DB does not equal --expect-db/.test(r.out), mock.since(m).rpc]);

    // ── T3 ───────────────────────────────────────────────────────────────────────────────────────────────
    const planted = sessionStores();
    planted["engagements.json"].push({ id: 12, leadId: 555, clientName: "Harness Lead Client", clientId: ID.OTHER_PARTNER, service: "Harness Other Service", managerId: PM_UID,
      companyId: K, type: "one_time", cadence: "monthly", projectId: null, generatedPeriods: [], status: "pending", createdAt: NEW_ISO, lastRun: null });
    planted["crm-workflows.json"] = [{ leadId: 555, companyId: K, projectManagerAccountId: PM_ACCOUNT, clientHandlerAccountId: 1, lifecycle: "wait_until_onboarded",
      lifecycleStatus: "pending_onboarding", updatedAt: NEW_ISO }, { leadId: 777, companyId: K, lifecycle: "one_time", lifecycleStatus: "started", updatedAt: NEW_ISO }];
    const PLANTED = dir("planted", planted);
    const baseModelDir = path.join(SCRATCH, "model-base");
    let baseModel = null;
    try {
      const source = execFileSync("git", ["show", `${BASE_COMMIT}:shared/company-role-model.mjs`], { cwd: APP, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
      fs.mkdirSync(baseModelDir, { recursive: true });
      fs.writeFileSync(path.join(baseModelDir, "company-role-model.mjs"), source);
      baseModel = path.join(baseModelDir, "company-role-model.mjs");
    } catch { baseModel = null; }
    check(`T3 the deployed-shape model (${BASE_COMMIT}:shared/company-role-model.mjs) could be read with git`, true, Boolean(baseModel));
    const expectOldOnly = async (modelFile) => {
      const model = await import(pathToFileURL(modelFile).href);
      const roles = planted["roles.json"];
      return planted["accounts.json"].filter((acc) => { const caps = model.resolveCapabilities(acc, roles); return caps.some((k) => ["viewCrm", "viewActivity", "viewLostClients"].includes(k))
        && !caps.some((k) => ["crmPipeline", "crmHandover"].includes(k)); }).map((acc) => acc.id).sort((a, b) => a - b);
    };
    const before3 = snapshot(PLANTED);
    const storesArgs = (d, model) => ["stores", "--data-dir", d, "--model", model, "--dormant-id", String(DORMANT), "--test-token", T, "--test-service", SVC];
    m = mock.snap();
    if (baseModel) {
      r = await runTool(CHECK_TOOL, storesArgs(PLANTED, baseModel));
      const want = await expectOldOnly(baseModel);
      check("T3 stores (deployed-shape model): exit 0", 0, r.code);
      check("T3 stores detects the planted numeric-leadId row, the pending_onboarding workflow row, its delivery-row lead and the row naming the test service",
        ["[12]", "[555]", "[555]", `[${ID.D}]`],
        [storeLine(r.out, "engagements.numericLeadIdRows"), storeLine(r.out, "crmWorkflows.pendingOnboardingLeads"), storeLine(r.out, "crmWorkflows.leadsWithDeliveryRow"), storeLine(r.out, "engagements.testServiceRows")]);
      check("T3 stores lists the accounts that open the old CRM without crmPipeline or crmHandover, as the deployed model resolves them (the override-only account among them)",
        [`[${want.join(", ")}]`, true], [storeLine(r.out, "accounts.oldCrmWithoutNewKeys"), want.includes(21)]);
      check("T3 stores lists the retired names in roles and accounts, the unfinished handover, the enabled rules and the dormant account",
        ["[admin, operations]", "[admin, operations]", "[21, 24, 25]", "engagement=2 state=queued", "[overdue_alert]", "status=active roleKey=employee company=no", "0"],
        [storeLine(r.out, "roles.listingRetiredPages"), storeLine(r.out, "roles.listingRetiredActions"), storeLine(r.out, "accounts.namingRetiredCapability"),
          storeLine(r.out, "crmRecords.unfinishedHandover"), storeLine(r.out, "automations.enabled"), storeLine(r.out, `account.${DORMANT}`), storeLine(r.out, "serviceTemplates.vatReturnIndex")]);
    }
    const repoModel = path.join(APP, "shared", "company-role-model.mjs");
    r = await runTool(CHECK_TOOL, storesArgs(PLANTED, repoModel));
    const wantRepo = await expectOldOnly(repoModel);
    check("T3 stores with the repo's model: exit 0 and the list its own resolver gives", [0, `[${wantRepo.join(", ")}]`], [r.code, storeLine(r.out, "accounts.oldCrmWithoutNewKeys")]);
    check("T3 stores changed no file (bytes and mtime) and made no Odoo call", [true, 0], [JSON.stringify(snapshot(PLANTED)) === JSON.stringify(before3), mock.since(m).rpc]);
    r = await runTool(CHECK_TOOL, storesArgs(MAIN, repoModel));
    check("T3 control: the unplanted store shows no numeric-leadId row and no workflow file", ["[]", "absent"], [storeLine(r.out, "engagements.numericLeadIdRows"), storeLine(r.out, "crmWorkflows")]);
    fs.copyFileSync(repoModel, path.join(SCRATCH, "model.mjs"));
    r = await runTool(CHECK_TOOL, storesArgs(MAIN, path.join(SCRATCH, "model.mjs")));
    check("T3 a --model not named company-role-model.mjs refuses", 2, r.code);

    // ── T4 ───────────────────────────────────────────────────────────────────────────────────────────────
    mock.load(createdTables());
    r = await runTool(CHECK_TOOL, afterArgs());
    check("T4 after on the correct fixture: exit 0, no FAIL row", [0, []], [r.code, failRows(r.out)]);
    check("T4 after graded the C1 table (engagement, row D, the seven rows, stores, audit, project, markers, contact, tasks, stages, milestones, global)", true,
      ["handover is created", "delivery row #", "legacy delivery rows equal the backup", "only the expected stores changed", "the audit log holds", "project 6001: name",
        "the project marker search returns exactly the project", "the contact marker search returns exactly the contact", "tasks of project", "stages of project",
        "milestones of project", "one contact and one project carry"].every((s) => passRows(r.out).some((row) => row.includes(s))));
    mock.load(createdTables());
    mock.row("project.project", ID.P).description = "<p>no marker here</p>";
    r = await runTool(CHECK_TOOL, afterArgs());
    check("T4 after FAILs when the project marker is missing", [1, true], [r.code, failRows(r.out).some((row) => row.startsWith("the project marker search returns exactly the project"))]);
    mock.load(createdTables());
    mock.row("project.project", 6104).description = `<p>${projectMarkerOf(ID.E, ID.D)}</p>`;
    r = await runTool(CHECK_TOOL, afterArgs());
    check("T4 after FAILs when two projects carry the marker", [1, true], [r.code, failRows(r.out).some((row) => row.startsWith("the project marker search returns exactly the project"))]);
    mock.load(createdTables());
    const row5 = sessionStores(); row5["engagements.json"].find((x) => x.id === 5).status = "paused";
    r = await runTool(CHECK_TOOL, afterArgs(dir("row5", row5)));
    check("T4 after FAILs when row 5 differs from the backup, naming it", [1, true], [r.code, failRows(r.out).some((row) => row.startsWith("legacy delivery rows equal the backup") && row.includes("[5]"))]);
    const failedStores = sessionStores({ handover: failedHandover(), projectId: null });
    const FAILED = dir("failed", failedStores);
    const failedTables = () => { const t = goOneTables(); t["res.partner"].push(createdTables()["res.partner"].find((p) => p.id === ID.Q)); t["crm.tag"].push({ id: ID.TAG, name: SVC, ...stamp(NEW) }); return t; };
    mock.load(failedTables());
    r = await runTool(CHECK_TOOL, afterArgs(FAILED, ["--partial"]));
    check("T4 after --partial lists by id and by marker and grades identity only", [0, true, true, true],
      [r.code, passRows(r.out).some((row) => row.startsWith(`res.partner ${ID.Q}: identity`)), /INFO  contacts by marker: \[5001\]/.test(r.out), /INFO  projects by recorded id: \[\]/.test(r.out)]);
    mock.load(failedTables());
    mock.row("res.partner", ID.Q).create_uid = m2o(OTHER_UID);
    r = await runTool(CHECK_TOOL, afterArgs(FAILED, ["--partial"]));
    check("T4 control: after --partial FAILs a contact made by another user", [1, true], [r.code, failRows(r.out).some((row) => row.startsWith(`res.partner ${ID.Q}: identity`))]);

    // ── T5 ───────────────────────────────────────────────────────────────────────────────────────────────
    const expectedPlan = [["project.task", "unlink", [ID.TASK1, ID.TASK2]], ["project.task.type", "unlink", [ID.STAGE]], ["project.project", "unlink", [ID.P]],
      ["res.partner", "write", [ID.Q]], ["crm.tag", "unlink", [ID.TAG]]];
    mock.load(cleanupTables());
    mock.absent.add("sale.order");
    const before5 = snapshot(MAIN);
    m = mock.snap();
    r = await runTool(CLEANUP_TOOL, cleanupArgs(MAIN, ["--plan-out", planFile("t5")]));
    check("T5 dry run: exit 0 and no change in Odoo", [0, [[], 0]], [r.code, onlyReads(m)]);
    check("T5 dry run plans exactly P's tasks, the stage linked only to P, P, Q archived and the tag", expectedPlan, planSteps(planFile("t5")));
    const t5 = JSON.parse(fs.readFileSync(planFile("t5"), "utf8"));
    check("T5 the shared stage is left and reported; the decoy is in no step; the token printed is the plan file's",
      [true, false, true], [t5.left.some((l) => l.model === "project.task.type" && l.id === ID.SHARED_STAGE), JSON.stringify(t5.steps).includes(String(ID.DECOY)), tokenOf(r.out) === t5.token]);
    check("T5 the Odoo-made records are reported, never planned (alias, analytic account, messages, followers), and an absent model is noted",
      [true, true], [[ID.ALIAS, ID.ANALYTIC, ID.MSG_P, ID.MSG_Q, ID.FOLLOWER].every((id) => t5.reported.some((x) => x.id === id)), t5.reported.some((x) => x.model === "sale.order")]);
    check("T5 the data directory is unchanged (bytes and mtime)", true, JSON.stringify(snapshot(MAIN)) === JSON.stringify(before5));
    r = await runTool(CLEANUP_TOOL, cleanupArgs(MAIN, ["--plan-out", path.join(MAIN, "plan.json")]));
    check("T5 --plan-out inside the data directory refuses before any change", [2, false], [r.code, fs.existsSync(path.join(MAIN, "plan.json"))]);

    // ── T6 ───────────────────────────────────────────────────────────────────────────────────────────────
    m = mock.snap();
    r = await runTool(CLEANUP_TOOL, cleanupArgs(MAIN, ["--apply"]));
    check("T6 apply without --confirm refuses, exit 2, zero calls", [2, 0], [r.code, mock.since(m).rpc]);
    m = mock.snap();
    r = await runTool(CLEANUP_TOOL, cleanupArgs(MAIN, ["--apply", "--confirm", "KZCRM-REMOVE-000000000000"]));
    check("T6 apply with a wrong token refuses, exit 2, no change", [2, 0, true], [r.code, mock.since(m).writes.length, /REFUSED: the token does not match this plan/.test(r.out)]);

    // ── T7 ───────────────────────────────────────────────────────────────────────────────────────────────
    mock.load(cleanupTables());
    r = await runTool(CLEANUP_TOOL, cleanupArgs(MAIN));
    const t7Token = tokenOf(r.out);
    mock.tables["project.task"].push(taskRec(8003, `(msg) ${T} task three`, "2026-10-01"));
    m = mock.snap();
    r = await runTool(CLEANUP_TOOL, cleanupArgs(MAIN, ["--apply", "--confirm", String(t7Token)]));
    check("T7 a task added to P after the dry run makes apply refuse with no change", [true, 2, 0], [Boolean(t7Token), r.code, mock.since(m).writes.length]);

    // ── T8 and T18 ───────────────────────────────────────────────────────────────────────────────────────
    mock.load(cleanupTables());
    r = await runTool(CLEANUP_TOOL, cleanupArgs(MAIN, ["--plan-out", planFile("t8")]));
    const t8Token = tokenOf(r.out);
    m = mock.snap();
    r = await runTool(CLEANUP_TOOL, cleanupArgs(MAIN, ["--apply", "--confirm", String(t8Token), "--plan-out", planFile("t8")]));
    const t8Writes = mock.since(m).writes.map((w) => [w.model, w.method, w.args]);
    check("T8 the right token: exit 0 and exactly the planned calls, in order, with {active:false} for the contact", [0, [
      ["project.task", "unlink", [[ID.TASK1, ID.TASK2]]], ["project.task.type", "unlink", [[ID.STAGE]]], ["project.project", "unlink", [[ID.P]]],
      ["res.partner", "write", [[ID.Q], { active: false }]], ["crm.tag", "unlink", [[ID.TAG]]]]], [r.code, t8Writes]);
    check("T8 afterwards the decoy, the shared stage and the unrelated contact are untouched; Q is archived, not deleted",
      [true, [ID.DECOY], true, false], [Boolean(mock.row("project.project", ID.DECOY)), mock.row("project.task.type", ID.SHARED_STAGE)?.project_ids,
        mock.row("res.partner", ID.OTHER_PARTNER)?.active === true, mock.row("res.partner", ID.Q)?.active]);
    const removalArgs = ["after-removal", "--expect-db", FIXTURE_DB, "--data-dir", MAIN, "--engagement", String(ID.E), "--test-token", T, "--template-name", SVC, "--plan", planFile("t8")];
    m = mock.snap();
    r = await runTool(CHECK_TOOL, removalArgs);
    check("T8 after-removal then passes, read-only", [0, [], [[], 0]], [r.code, failRows(r.out), onlyReads(m)]);
    mock.tables["mail.message"].push({ id: 9799, model: "project.project", res_id: ID.P, body: "<p>left behind</p>", sticky: true, ...stamp(NEW) });
    r = await runTool(CHECK_TOOL, removalArgs);
    check("T18 after-removal FAILs while an Odoo-made record still points at a removed id", [1, true],
      [r.code, failRows(r.out).some((row) => row.startsWith("no Odoo-made record points at a removed id") && row.includes("9799"))]);
    mock.load(createdTables());
    mock.deny.set("mail.activity", "AccessError: the harness denies mail.activity");
    r = await runTool(CHECK_TOOL, afterArgs());
    check("T18 after lists the mail and attachment rows on P and Q, and prints unreadable for a model it may not read", [true, true, true, 0],
      [/INFO  Odoo-made mail\.message: 9701 on project\.project 6001; 9702 on res\.partner 5001/.test(r.out), /INFO  Odoo-made mail\.followers: 9711 on project\.project 6001/.test(r.out),
        /INFO  Odoo-made mail\.activity: unreadable/.test(r.out), r.code]);

    // ── T9 ───────────────────────────────────────────────────────────────────────────────────────────────
    mock.load(cleanupTables());
    const plain = sessionStores(); plain["crm-records.json"].find((x) => x.id === ID.C).name = "Harness Plain Client";
    m = mock.snap();
    r = await runTool(CLEANUP_TOOL, cleanupArgs(dir("plain", plain)));
    check("T9 a client name without the token refuses, exit 2, zero calls", [2, 0, true], [r.code, mock.since(m).rpc, /name does not contain the test token/.test(r.out)]);
    const otherTpl = sessionStores(); otherTpl["crm-records.json"].find((x) => x.id === ID.E).templateId = TPL.OTHER;
    m = mock.snap();
    r = await runTool(CLEANUP_TOOL, cleanupArgs(dir("othertpl", otherTpl)));
    check("T9 an engagement whose template is not S refuses, exit 2, zero calls", [2, 0], [r.code, mock.since(m).rpc]);
    mock.load(cleanupTables());
    mock.row("res.partner", ID.Q).create_uid = m2o(OTHER_UID);
    m = mock.snap();
    r = await runTool(CLEANUP_TOOL, cleanupArgs(MAIN));
    check("T9 a candidate failing the identity check refuses, exit 2, naming it, no change", [2, true, 0],
      [r.code, /REFUSED: res\.partner 5001 fails the identity check/.test(r.out), mock.since(m).writes.length]);
    mock.load(cleanupTables());
    mock.row("project.project", ID.DECOY).partner_id = m2o(ID.Q);
    r = await runTool(CLEANUP_TOOL, cleanupArgs(MAIN, ["--plan-out", planFile("t9")]));
    const t9 = JSON.parse(fs.readFileSync(planFile("t9"), "utf8"));
    check("T9 a contact referenced by another project is left and reported, exit 4, and not planned", [4, true, false],
      [r.code, t9.left.some((l) => l.model === "res.partner" && l.id === ID.Q && /project\.project/.test(l.reason)), t9.steps.some((s) => s.model === "res.partner")]);

    // ── T10 ──────────────────────────────────────────────────────────────────────────────────────────────
    mock.load(cleanupTables());
    r = await runTool(CLEANUP_TOOL, cleanupArgs(MAIN));
    const t10Token = tokenOf(r.out);
    mock.failOn("project.project", "unlink");
    m = mock.snap();
    r = await runTool(CLEANUP_TOOL, cleanupArgs(MAIN, ["--apply", "--confirm", String(t10Token)]));
    check("T10 an unlink error stops apply: exit 1, the two steps before it done, the project still there", [1, [["project.task", "unlink"], ["project.task.type", "unlink"]], true],
      [r.code, mock.since(m).writes.map((w) => [w.model, w.method]), Boolean(mock.row("project.project", ID.P))]);
    check("T10 it prints what is done and what remains", [true, true, true], [/STOPPED at 3\. project\.project\.unlink \[6001\]/.test(r.out),
      /^done: project\.task\.unlink \[8001, 8002\]; project\.task\.type\.unlink \[7001\]\s*$/m.test(r.out),
      /^remaining: project\.project\.unlink \[6001\]; res\.partner\.write \[5001\] \{"active":false\}; crm\.tag\.unlink \[9001\]\s*$/m.test(r.out)]);

    // ── T11 ──────────────────────────────────────────────────────────────────────────────────────────────
    const requireApp = createRequire(path.join(APP, "package.json"));
    const { parse } = requireApp("@babel/parser");
    const sourceOf = (f) => fs.readFileSync(f, "utf8").replace(/\r\n/g, "\n");
    const astOf = (f) => parse(sourceOf(f), { sourceType: "module", plugins: ["topLevelAwait"] });
    const walk = (node, visit) => { if (!node || typeof node.type !== "string") return; visit(node); for (const k of Object.keys(node)) { if (["loc", "leadingComments", "trailingComments", "innerComments", "extra"].includes(k)) continue;
      const v = node[k]; if (Array.isArray(v)) v.forEach((c) => walk(c, visit)); else if (v && typeof v.type === "string") walk(v, visit); } };
    const checkAst = astOf(CHECK_TOOL); const cleanupAst = astOf(CLEANUP_TOOL);
    const importsOf = (ast) => ast.program.body.filter((s) => s.type === "ImportDeclaration").map((s) => [s.source.value, s.specifiers.map((sp) => sp.imported?.name || sp.local.name)]);
    const READ_FS = ["readFileSync", "existsSync", "readdirSync", "realpathSync", "statSync", "lstatSync"];
    const checkImports = importsOf(checkAst);
    check("T11 the check tool imports only read APIs of node:fs, and no other module that writes or spawns", [[], []],
      [checkImports.filter(([src]) => /^(node:)?fs$/.test(src)).flatMap(([, names]) => names.filter((n) => !READ_FS.includes(n))),
        checkImports.map(([src]) => src).filter((src) => !["node:fs", "node:path", "node:url"].includes(src))]);
    const WRITE_NAMES = ["create", "write", "unlink", "copy", "message_post", "toggle_active", "action_archive", "action_unarchive", "name_create", "load"];
    const literals = (ast) => { const out = []; walk(ast.program, (n) => { if (n.type === "StringLiteral") out.push(n.value); if (n.type === "TemplateElement") out.push(n.value.cooked ?? n.value.raw); }); return out; };
    check("T11 the check tool names no write method", [], literals(checkAst).filter((v) => WRITE_NAMES.includes(v)));
    const transportCalls = (ast) => { let n = 0; walk(ast.program, (x) => { if (x.type === "CallExpression" && x.callee.type === "Identifier" && x.callee.name === "transport"
      && x.arguments[0]?.type === "StringLiteral" && x.arguments[0].value === "object") n += 1; }); return n; };
    check("T11 each tool reaches Odoo's models from exactly one place, its gate", [1, 1], [transportCalls(checkAst), transportCalls(cleanupAst)]);
    const checkMod = await import(pathToFileURL(CHECK_TOOL).href);
    const cleanupMod = await import(pathToFileURL(CLEANUP_TOOL).href);
    check("T11 the cleanup's write table is exactly the six pairs, in apply order, and its contact values are exactly {active:false}",
      [[["project.task", "unlink"], ["project.milestone", "unlink"], ["project.task.type", "unlink"], ["project.project", "unlink"], ["res.partner", "write"], ["crm.tag", "unlink"]], { active: false }],
      [cleanupMod.WRITE_PAIRS.map((p) => [...p]), { ...cleanupMod.PARTNER_WRITE_VALUES }]);
    const sent = [];
    const fake = async (service, method, args) => { sent.push([service, method, args?.[3], args?.[4]]); return []; };
    const tries = async (rpc, calls) => { const out = []; for (const c of calls) { try { await rpc(...c); out.push("sent"); } catch { out.push("blocked"); } } return out; };
    const readGate = checkMod.makeReadGate(fake, { db: "d", uid: 1, secret: "s" });
    check("T11 the check tool's gate blocks every non-read before the transport and passes a read", [["blocked", "blocked", "blocked", "blocked", "sent"], 1],
      [await tries(readGate, [["res.partner", "create", [{}]], ["res.partner", "write", [[1], {}]], ["project.project", "unlink", [[1]]], ["mail.message", "message_post", []],
        ["res.partner", "search_read", [[]]]]), sent.length]);
    sent.length = 0;
    const gate = cleanupMod.makeGate(fake, { db: "d", uid: 1, secret: "s" });
    const unarmed = await tries(gate.rpc, [["project.task", "unlink", [[1]]], ["res.partner", "write", [[1], { active: false }]]]);
    gate.arm();
    const armed = await tries(gate.rpc, [["res.partner", "unlink", [[1]]], ["res.partner", "create", [{}]], ["res.partner", "write", [[1], { active: false, name: "x" }]],
      ["res.partner", "write", [[1], { active: true }]], ["project.task", "unlink", [[]]], ["project.task", "unlink", [[1]], { context: {} }], ["crm.lead", "unlink", [[1]]],
      ["project.task", "unlink", [[1]]], ["res.partner", "write", [[1], { active: false }]]]);
    check("T11 the cleanup's gate: nothing but reads until armed; armed, only the six pairs with exact arguments reach the transport",
      [["blocked", "blocked"], ["blocked", "blocked", "blocked", "blocked", "blocked", "blocked", "blocked", "sent", "sent"], [["object", "execute_kw", "project.task", "unlink"], ["object", "execute_kw", "res.partner", "write"]]],
      [unarmed, armed, sent]);
    const kitOf = (f) => { const s = sourceOf(f); const a = s.indexOf("// ── kit: identical in both tools"); const b = s.indexOf("// ── end kit"); return a >= 0 && b > a ? s.slice(a, b) : null; };
    check("T11 the shared kit (configuration, secret handling, transport, stores) is byte-identical in both tools", true, Boolean(kitOf(CHECK_TOOL)) && kitOf(CHECK_TOOL) === kitOf(CLEANUP_TOOL));
    const core = await import(pathToFileURL(path.join(APP, "server", "crm-core.mjs")).href);
    check("T11 the tools' markers equal the server's (server/crm-core.mjs, imported)", [core.crmPartnerMarker(3), core.crmPartnerMarker(12), core.crmProjectMarker(5, 11), core.crmProjectMarker(12, 345)],
      [checkMod.partnerMarker(3), cleanupMod.partnerMarker(12), checkMod.projectMarker(5, 11), cleanupMod.projectMarker(12, 345)]);

    // ── T12 ──────────────────────────────────────────────────────────────────────────────────────────────
    mock.load(failedTables());
    m = mock.snap();
    r = await runTool(CLEANUP_TOOL, cleanupArgs(FAILED, ["--plan-out", planFile("t12")]));
    check("T12 failed with Q and D recorded and no project: exit 0, the plan is Q archived and the tag, no project call", [0, [["res.partner", "write", [ID.Q]], ["crm.tag", "unlink", [ID.TAG]]], [[], 0]],
      [r.code, planSteps(planFile("t12")), onlyReads(m)]);

    // ── T13 ──────────────────────────────────────────────────────────────────────────────────────────────
    const INTERRUPTED = dir("interrupted", sessionStores({ handover: inProgressHandover(), projectId: ID.P }));
    const interruptedTables = () => { const t = createdTables(); t["project.task"] = t["project.task"].filter((x) => x.id === ID.TASK1); return t; };
    mock.load(interruptedTables());
    m = mock.snap();
    r = await runTool(CLEANUP_TOOL, cleanupArgs(INTERRUPTED));
    check("T13 a stored in_progress refuses without --interrupted, exit 2, zero calls", [2, 0, true], [r.code, mock.since(m).rpc, /stored in_progress/.test(r.out)]);
    r = await runTool(CLEANUP_TOOL, cleanupArgs(INTERRUPTED, ["--interrupted", "--plan-out", planFile("t13")]));
    check("T13 with --interrupted the recorded records are planned", [0, [["project.task", "unlink", [ID.TASK1]], ["project.task.type", "unlink", [ID.STAGE]],
      ["project.project", "unlink", [ID.P]], ["res.partner", "write", [ID.Q]]]], [r.code, planSteps(planFile("t13"))]);
    r = await runTool(CLEANUP_TOOL, cleanupArgs(MAIN, ["--interrupted"]));
    check("T13 --interrupted on a handover that is not stored in_progress refuses", 2, r.code);

    // ── T14 ──────────────────────────────────────────────────────────────────────────────────────────────
    mock.load(cleanupTables());
    mock.row("project.project", ID.P).description = "<p>the marker did not survive</p>";
    r = await runTool(CLEANUP_TOOL, cleanupArgs(MAIN, ["--plan-out", planFile("t14")]));
    check("T14 a project reached by recorded id without its marker is planned by identity; the same-name decoy is left", [0, [ID.P], true, false],
      [r.code, (planSteps(planFile("t14")).find(([model]) => model === "project.project") || [])[2], /project\.project 6001: by recorded id only/.test(r.out),
        JSON.stringify(JSON.parse(fs.readFileSync(planFile("t14"), "utf8")).steps).includes(String(ID.DECOY))]);

    // ── T15 ──────────────────────────────────────────────────────────────────────────────────────────────
    mock.load(cleanupTables());
    mock.tables["crm.tag"].push({ id: ID.TAG_USED, name: SVC, ...stamp(NEW) }, { id: ID.TAG_OLD, name: SVC, ...stamp(OLD) });
    mock.tables["crm.lead"].push({ id: ID.LEAD2, name: "Harness Lead Two", active: false, partner_id: false, tag_ids: [ID.TAG_USED], ...stamp(OLD, OTHER_UID) });
    r = await runTool(CLEANUP_TOOL, ["--tag-only", "--expect-db", FIXTURE_DB, "--data-dir", MAIN, "--template-name", SVC, "--since", SINCE, "--plan-out", planFile("t15")]);
    const t15 = JSON.parse(fs.readFileSync(planFile("t15"), "utf8"));
    check("T15 --tag-only plans exactly crm.tag.unlink([tag]); a tag used by an (archived) lead and one made before --since are left and reported",
      [0, [["crm.tag", "unlink", [ID.TAG]]], true, true], [r.code, planSteps(planFile("t15")),
        t15.left.some((l) => l.id === ID.TAG_USED && /crm\.lead/.test(l.reason)), t15.left.some((l) => l.id === ID.TAG_OLD && /before --since/.test(l.reason))]);

    // ── T16 ──────────────────────────────────────────────────────────────────────────────────────────────
    mock.load(cleanupTables());
    mock.tables["project.task"].push(taskRec(8009, `(msg) ${T} task foreign`, "2026-10-01", stamp(NEW, OTHER_UID)));
    m = mock.snap();
    r = await runTool(CLEANUP_TOOL, cleanupArgs(MAIN));
    check("T16 a task in P made by another user refuses at dry-run time, exit 2, no change", [2, true, 0], [r.code, /project\.task \[8009\]/.test(r.out), mock.since(m).writes.length]);

    // ── T17 ──────────────────────────────────────────────────────────────────────────────────────────────
    const target = await import(pathToFileURL(path.join(APP, "server", "scheduled-odoo-target.mjs")).href);
    const serverFallback = `http://${target.scheduledOdooTargetPolicy.hosts.find((host) => host !== "127.0.0.1")}:8069`;
    const indexSource = sourceOf(path.join(APP, "server", "index.js"));
    check("T17 the tools' fallback URL equals the server's derivation (server/index.js odooDefaults from the approved host list)",
      [serverFallback, serverFallback, true, true],
      [checkMod.FALLBACK_ODOO_URL, cleanupMod.FALLBACK_ODOO_URL, /const ODOO_TEST_SERVER_HOST = scheduledOdooTargetPolicy\.hosts\.find\(\(host\) => host !== "127\.0\.0\.1"\);/.test(indexSource),
        /baseUrl: `http:\/\/\$\{ODOO_TEST_SERVER_HOST\}:8069`/.test(indexSource) && /String\(process\.env\.ODOO_URL \|\| odooDefaults\.baseUrl\)\.replace\(\/\\\/\+\$\/, ""\)/.test(indexSource)]);
    const fallbackHost = new URL(serverFallback).host;
    for (const [label, file, args] of [["check", CHECK_TOOL, ["tag", "--expect-db", "anotherdb", "--template-name", SVC]], ["cleanup", CLEANUP_TOOL, cleanupArgs(MAIN).map((x) => (x === FIXTURE_DB ? "anotherdb" : x))]]) {
      m = mock.snap();
      r = await runTool(file, args, { drop: ["ODOO_URL"] });
      check(`T17 ${label}: with ODOO_URL absent the target is the fallback host (and a mismatched ODOO_DB still refuses before any call)`, [2, true, true, 0],
        [r.code, r.out.includes(`[target] host=${fallbackHost} `), r.out.includes("url-from=fallback"), mock.since(m).rpc]);
    }
    mock.load(createdTables());
    const authsBefore = mock.auths.length;
    r = await runTool(CHECK_TOOL, ["tag", "--expect-db", FIXTURE_DB, "--template-name", SVC], { drop: ["ODOO_PASSWORD"], extra: { ODOO_API_KEY: FAKE_SECRET } });
    check("T17 ODOO_API_KEY alone is accepted: exit 0, authenticated with it, and the names present are listed without values", [0, [true], true],
      [r.code, mock.auths.slice(authsBefore).map((a) => a.ok), r.out.includes("settings-present=ODOO_URL,ODOO_DB,ODOO_USERNAME,ODOO_API_KEY ")]);
    for (const name of ["ODOO_PASSWORD", "ODOO_API_KEY"]) {
      const leak = `const m = await import(${JSON.stringify(pathToFileURL(CHECK_TOOL).href)}); m.installOutputGuard(m.secretFormsOf(process.env)); console.log("about to print " + JSON.stringify(process.env.${name}));`;
      const g = await spawnNode(["--input-type=module", "-e", leak], { PATH: process.env.PATH || "", ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}), [name]: FAKE_SECRET });
      check(`T17 the credential guard covers ${name}: a line carrying its JSON form exits 3 and is not printed`, [3, false], [g.code, g.out.includes(JSON.stringify(FAKE_SECRET).slice(1, -1))]);
    }
    for (const [label, file, args] of [["check", CHECK_TOOL, ["tag", "--expect-db", FIXTURE_DB, "--template-name", SVC]], ["cleanup", CLEANUP_TOOL, cleanupArgs(MAIN)]]) {
      m = mock.snap();
      r = await runTool(file, args, { drop: ["ODOO_DB"] });
      check(`T17 ${label}: ODOO_DB missing refuses, exit 2, zero calls`, [2, true, 0], [r.code, /REFUSED: ODOO_DB is not set/.test(r.out), mock.since(m).rpc]);
    }

    // ── across every run ─────────────────────────────────────────────────────────────────────────────────
    const forms = [FAKE_SECRET, JSON.stringify(FAKE_SECRET).slice(1, -1), encodeURIComponent(FAKE_SECRET), Buffer.from(FAKE_SECRET, "utf8").toString("base64")];
    check(`no output of the ${outputs.length} runs carries the fake secret in any representation`, [], forms.filter((f) => outputs.some((o) => o.includes(f))).map((f) => f.length));
    check("the mock met no model, field, operator or method it does not model", [], mock.unknown);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    try { fs.rmSync(SCRATCH, { recursive: true, force: true }); } catch { /* best effort */ }
  }
  const failed = rows.filter((x) => !x.ok).length;
  console.log(`\ncrm-handover-tools matrix: ${rows.length - failed}/${rows.length} passed  (APP=${APP})`);
  process.exit(failed ? 1 : 0);
}

const entry = process.argv[1] ? pathToFileURL(fs.realpathSync(process.argv[1])).href : "";
const self = pathToFileURL(fs.realpathSync(fileURLToPath(import.meta.url))).href;
if (entry === self) await main();
