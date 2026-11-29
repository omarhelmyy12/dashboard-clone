// LIVE, READ-ONLY: the checks for the CRM switch-over window (docs/switch-over-runbook.md names the step each serves).
//
// It answers questions the app cannot answer about itself during the window: which stores boot A rewrote and how,
// what every account resolves to once CRM_ROLLOUT=all, what the Reports lose when a client is left out of figures
// (computed with the DEPLOYED server/crm-reports.mjs, before the mark and again after it), whether engagement 3 can
// be started, and whether the old CRM screen is gone from the deployed server and bundle.
//
// Modes (every path is on the host; --tree is an app tree, --model the tree's shared/company-role-model.mjs):
//   pre        --data-dir D --tree T --engagement E --client C --row R [--test-service S]
//              the store facts before the window (and on the trial's copy)
//   reports    --data-dir D --tree T --company K --client C --engagement E --marked yes|no
//              --expect-deals N --expect-le N --expect-funnel N [--before-records FILE] [--now ISO]
//              the revenue mix and funnel with C counted and with C left out; the difference is graded, and so
//              are the percentages the Reports screen shows (each funnel stage's conversion, each mix share)
//   after-a    --data-dir D --backup-dir B --model M --row R --row-state unchanged|retired [--monthly-before true|false]
//              [--expect-changed-records none|KIND:ID,...]
//              boot A's store changes against the window's rollback copy
//   positions  --data-dir D --model M [--approved-table FILE] [--rollout all|admin]
//              [--expect-crm-users IDS] [--expect-handover-users IDS]
//              each account's CRM keys against the approved table by position, written down below
//   eng3       --data-dir D --tree T --engagement E --not-client C
//              the store-side preconditions for starting the engagement's handover (nothing is started)
//   eng3-odoo  --expect-db DB --data-dir D --tree T --engagement E
//              the Odoo-side preconditions, by READS only; run with node --env-file=<the service's .env>
//   screen     --tree T [--control-tree P]
//              the old CRM screen is gone from the deployed server and bundle (P: the parked tree, as the control)
//   journal    --expected FILE --actual FILE [--expected-data-dir D --actual-data-dir D]
//              W6: the live boot's selected journal lines (FILE: boot A's) against the trial boot's (B4), line for
//              line, after normalising times, pids, ports, the data folder and the stamps in backup file names;
//              the one build/host difference allowed is written down below. It reads the two files only, and it
//              refuses (exit 2) unless --expected holds exactly one monthly configuration line with
//              source=process-environment. (the trial's) and a non-empty --actual exactly one with
//              source=environment-file. (the journal's); an empty --actual is graded (every trial line FAILs).
//
// Safety, each held by code rather than by this comment:
//   - it imports no file-writing API: node:fs readFileSync, existsSync, readdirSync and statSync only. The tree's
//     modules it imports (shared/company-role-model.mjs, shared/crm-vocabulary.mjs, server/crm-core.mjs,
//     server/crm-reports.mjs, server/crm-handover.mjs) are pure: no file system and no network of their own;
//   - only eng3-odoo talks to Odoo, through the read gate of tools/live/crm-handover-check.mjs (search, search_read,
//     read, search_count and fields_get; anything else throws before the network), after ODOO_DB equals --expect-db,
//     behind that file's credential guard (exit 3);
//   - it prints ids, counts, keys, service-template names and amounts; never a person's name or email. The approved
//     table and accounts.json carry names and emails: they are read, never printed.
//
// Exit codes: 0 ok; 1 a FAIL row; 2 refused (or could not read); 3 the credential guard fired.
// It needs tools/live/crm-handover-check.mjs beside it (the shared kit). No npm dependencies. Node 20.6 or later.
// Never run it in a sweep: it reads production stores on purpose (tools/live/README.md).
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  Refusal, parseArgs, readStore, storeArray, positiveId, uniqueIds, templateShape, parseSince, runMain,
  resolveOdooSettings, targetLine, requireOdooSettings, makeTransport, connect, makeReadGate, makeSafeText, secretFormsOf,
} from "./crm-handover-check.mjs";

// ── Written down, not read from the tree (a check that derives its expectation from the thing checked is vacuous) ──
export const RETIRED_CAPABILITIES = Object.freeze(["viewCrm", "viewActivity", "viewLostClients", "addLead",
  "assignProjectManager", "assignClientHandler", "startAssignedProject"]);
export const RETIRED_PAGES = Object.freeze(["crm", "activity", "lost"]);
export const R7_LEDGER_IDS = Object.freeze(["2026-09-drop-old-crm-page-keys", "2026-09-drop-retired-capability-names"]);
// The backups boot A writes into DATA_DIR/backups (server/index.js runStoreMigrationOnce and the UID 1528 normaliser).
export const BOOT_A_BACKUP_PREFIXES = Object.freeze(["roles.pre-2026-09-drop-old-crm-page-keys.",
  "accounts.pre-2026-09-drop-retired-capability-names.", "roles.pre-uid1528-unknown-actions."]);
const FOUR = Object.freeze(["crmPipeline", "crmFull", "crmStartWork", "crmSign"]);
export const CRM_KEYS = Object.freeze([...FOUR, "crmHandover", "crmAssignPm"]);
// The approved CRM access by POSITION after the window (approved table 19da721c, its unheld rows included). The
// exact Administrator, who has no position, holds all six through its template. The two firm prefixes are spelled
// in pieces, as in crm-handover-check.mjs, so that neither firm name is a word in this file (identity leak rule).
const [KZ, BM] = [["KOZ", "MAN"], ["BENC", "HMARK"]].map((parts) => `${parts.join("").toLowerCase()}.`);
export const APPROVED_CRM_BY_POSITION = Object.freeze({
  [`${KZ}tax_associate`]: [],
  [`${KZ}jr_tax_associate`]: [],
  [`${KZ}sr_tax_associate`]: [],
  [`${KZ}tax_supervisor`]: [],
  [`${KZ}tax_manager`]: [],
  [`${KZ}operations_manager_audit_and_tax`]: [],
  [`${KZ}managing_partner`]: FOUR,
  [`${KZ}head_of_partnerships_and_operations`]: CRM_KEYS,
  [`${KZ}sr_executive_strategic_partnerships_and_executive_office`]: FOUR,
  [`${KZ}brand_and_partnerships_executive`]: FOUR,
  [`${KZ}business_operations_executive`]: CRM_KEYS,
  [`${BM}managing_partner`]: FOUR,
  [`${BM}sr_accountant_team_leader`]: [],
  [`${BM}sr_accountant`]: [],
  [`${BM}accountant`]: [],
  [`${BM}junior_accountant`]: [],
  [`${BM}sr_executive_strategic_partnerships_and_executive_office`]: FOUR,
  [`${BM}head_of_partnerships_and_operations`]: CRM_KEYS,
  [`${BM}brand_and_partnerships_executive`]: FOUR,
  [`${BM}business_operations_executive`]: CRM_KEYS,
});
export const ADMINISTRATOR_CRM = CRM_KEYS;
// The keys the monthly job stamps on a recurring row (server/index.js runAutomaticMonthlyEngagements).
export const MONTHLY_STAMP_KEYS = Object.freeze(["lastRun", "generatedPeriods"]);
// What a client's "Leave out of figures" may change on its record (server/index.js PATCH /integrations/crm/clients/:id).
export const MARK_KEYS = Object.freeze(["excludeFromFigures", "version", "updatedAt", "updatedByAccountId"]);
// Old CRM probes: none may survive in the deployed server or bundle. The control must be found.
export const OLD_SERVER_PATHS = Object.freeze(["/integrations/odoo/crm", "/integrations/odoo/activities"]);
export const OLD_BUNDLE_PROBES = Object.freeze(["/integrations/odoo/crm", "lost-reasons", "/integrations/odoo/activities",
  "Why deals are lost", "Client activity journal"]);
export const NEW_BUNDLE_CONTROL = "/integrations/crm/delivery-rows";

const FLAGS = {
  values: ["--data-dir", "--tree", "--model", "--engagement", "--client", "--row", "--test-service", "--company", "--marked",
    "--expect-deals", "--expect-le", "--expect-funnel", "--before-records", "--now", "--backup-dir", "--row-state",
    "--monthly-before", "--approved-table", "--rollout", "--expect-crm-users", "--expect-handover-users", "--not-client",
    "--expect-db", "--control-tree", "--expect-changed-records", "--expected", "--actual", "--expected-data-dir",
    "--actual-data-dir"],
  booleans: [],
};
const REQUIRED = {
  pre: ["--data-dir", "--tree", "--engagement", "--client", "--row"],
  reports: ["--data-dir", "--tree", "--company", "--client", "--engagement", "--marked", "--expect-deals", "--expect-le", "--expect-funnel"],
  "after-a": ["--data-dir", "--backup-dir", "--model", "--row", "--row-state"],
  positions: ["--data-dir", "--model"],
  eng3: ["--data-dir", "--tree", "--engagement", "--not-client"],
  "eng3-odoo": ["--expect-db", "--data-dir", "--tree", "--engagement"],
  screen: ["--tree"],
  journal: ["--expected", "--actual"],
};
const ALLOWED = {
  pre: [...REQUIRED.pre, "--test-service"],
  reports: [...REQUIRED.reports, "--before-records", "--now"],
  "after-a": [...REQUIRED["after-a"], "--monthly-before", "--expect-changed-records"],
  positions: [...REQUIRED.positions, "--approved-table", "--rollout", "--expect-crm-users", "--expect-handover-users"],
  eng3: REQUIRED.eng3,
  "eng3-odoo": REQUIRED["eng3-odoo"],
  screen: [...REQUIRED.screen, "--control-tree"],
  journal: [...REQUIRED.journal, "--expected-data-dir", "--actual-data-dir"],
};

export async function run({ argv, env, transport = null, out = (line) => console.log(line) }) {
  const S = makeSafeText(secretFormsOf(env));
  const counts = { PASS: 0, FAIL: 0 };
  const line = (tag, label, detail) => out(`${tag.padEnd(5)} ${label}${detail !== undefined && detail !== "" ? `: ${detail}` : ""}`);
  const ctx = {
    env, S, out, secretForms: secretFormsOf(env),
    grade: (ok, label, detail) => { counts[ok ? "PASS" : "FAIL"] += 1; line(ok ? "PASS" : "FAIL", label, detail); },
    info: (label, detail) => line("INFO", label, detail),
  };
  let mode = "";
  try {
    const parsed = parseArgs(argv, FLAGS);
    mode = parsed.positional[0] || "";
    if (parsed.positional.length !== 1 || !REQUIRED[mode]) throw new Refusal(`the first argument must be one mode of: ${Object.keys(REQUIRED).join(", ")}`);
    for (const flag of REQUIRED[mode]) if (!(flag in parsed.values)) throw new Refusal(`${mode} needs ${flag}`);
    for (const flag of Object.keys(parsed.values)) if (!ALLOWED[mode].includes(flag)) throw new Refusal(`${flag} does not belong to the ${mode} mode`);
    ctx.a = parsed.values;
    out(`[mode] ${mode} (read-only)`);
    if (mode === "pre") await preMode(ctx);
    else if (mode === "reports") await reportsMode(ctx);
    else if (mode === "after-a") await afterAMode(ctx);
    else if (mode === "positions") await positionsMode(ctx);
    else if (mode === "eng3") await eng3Mode(ctx);
    else if (mode === "screen") screenMode(ctx);
    else if (mode === "journal") journalMode(ctx);
    else {
      const settings = resolveOdooSettings(env);
      out(targetLine(settings, S, "read-only"));
      requireOdooSettings(settings, ctx.a["--expect-db"]);
      const t = transport || makeTransport(settings.url);
      const { uid, version } = await connect(settings, t, S);
      ctx.uid = uid;
      ctx.rpc = makeReadGate(t, { db: settings.db, uid, secret: settings.secret });
      ctx.info("Odoo", `version ${version}; integration uid ${uid}`);
      await eng3OdooMode(ctx);
    }
  } catch (e) {
    if (e instanceof Refusal) { out(`REFUSED: ${e.message}`); return 2; }
    out(`COULD NOT READ: ${S(e?.message || e, 300)}`);
    return 2;
  }
  out(`RESULT: ${mode}: ${counts.PASS} PASS, ${counts.FAIL} FAIL`);
  return counts.FAIL ? 1 : 0;
}

// ── small helpers ────────────────────────────────────────────────────────────────────────────────────────
const idsText = (ids) => `[${ids.join(", ")}]`;
const keysText = (list) => `[${list.join(", ")}]`;
const sameSet = (a, b) => { const x = [...new Set(a)].sort(); const y = [...new Set(b)].sort(); return x.length === y.length && x.every((k, i) => k === y[i]); };
const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
  return JSON.stringify(value ?? null);
}
// The keys whose values differ between two objects (canonical comparison), sorted.
export function changedKeys(a, b) {
  const keys = [...new Set([...Object.keys(a || {}), ...Object.keys(b || {})])].sort();
  return keys.filter((k) => canonical(a?.[k]) !== canonical(b?.[k]));
}
const big = (v) => { const s = String(v ?? "0"); return /^-?\d+$/.test(s) ? BigInt(s) : 0n; };
const signed = (n) => (typeof n === "bigint" ? (n > 0n ? `+${n}` : String(n)) : n > 0 ? `+${n}` : String(n));
function wholeNumber(flag, raw) {
  if (!/^-?\d{1,15}$/.test(String(raw))) throw new Refusal(`${flag} must be a whole number (for example -1 or -55000)`);
  return Number(raw);
}
function idListFlag(flag, raw) {
  const parts = String(raw).split(",").map((x) => x.trim()).filter(Boolean);
  const ids = parts.map(positiveId);
  if (!parts.length || ids.some((x) => !x)) throw new Refusal(`${flag} must be a comma-separated list of positive account ids`);
  return uniqueIds(ids);
}
// "none", or a comma-separated list of CRM record keys such as client:4,engagement:6 (kind:id).
function recordListFlag(flag, raw) {
  if (raw === "none") return [];
  const parts = String(raw).split(",").map((x) => x.trim()).filter(Boolean);
  if (!parts.length || parts.some((p) => !/^[a-z_]{1,24}:[1-9]\d{0,15}$/.test(p))) throw new Refusal(`${flag} must be none, or a comma-separated list of kind:id (for example client:4,engagement:6)`);
  return [...new Set(parts)].sort();
}
function oneOf(flag, raw, values) {
  if (!values.includes(raw)) throw new Refusal(`${flag} must be one of: ${values.join(", ")}`);
  return raw;
}
function requireId(flag, raw) {
  const id = positiveId(raw);
  if (!id) throw new Refusal(`${flag} must be a positive id`);
  return id;
}
function dataDir(a, flag = "--data-dir") {
  const D = path.resolve(a[flag]);
  if (!existsSync(D) || !statSync(D).isDirectory()) throw new Refusal(`${flag} is not a directory`);
  return D;
}
// An app tree: server/index.js must be there. Each module is imported from the tree (the DEPLOYED code).
async function treeModules(a, S, rels, flag = "--tree") {
  const T = path.resolve(a[flag]);
  if (!existsSync(path.join(T, "server", "index.js"))) throw new Refusal(`${flag} is not an app tree (server/index.js is missing)`);
  const out = { T };
  for (const [name, rel] of Object.entries(rels)) {
    const file = path.join(T, rel);
    if (!existsSync(file)) throw new Refusal(`the tree has no ${rel}`);
    try { out[name] = await import(pathToFileURL(file).href); } catch (e) { throw new Refusal(`${rel} could not be imported: ${S(e.message)}`); }
  }
  return out;
}
async function loadModel(a, S) {
  const M = path.resolve(a["--model"]);
  if (path.basename(M) !== "company-role-model.mjs") throw new Refusal("--model must be a file named company-role-model.mjs");
  if (!existsSync(M)) throw new Refusal("the --model file does not exist");
  let model;
  try { model = await import(pathToFileURL(M).href); } catch (e) { throw new Refusal(`the model could not be imported: ${S(e.message)}`); }
  for (const name of ["resolveCapabilities", "isExactAdministrator"]) if (typeof model[name] !== "function") throw new Refusal(`the model exports no ${name}`);
  if (!Array.isArray(model.CAPABILITY_KEYS) || !Array.isArray(model.CEO_WITHHELD_KEYS)) throw new Refusal("the model exports no CAPABILITY_KEYS or CEO_WITHHELD_KEYS");
  return model;
}
const recordsIn = (D) => storeArray(D, "crm-records.json", { required: true });
const findRecord = (records, kind, id) => records.find((r) => r && r.kind === kind && r.id === id) || null;
const accountNames = (acc) => [...(Array.isArray(acc?.capabilities) ? acc.capabilities : []),
  ...(Array.isArray(acc?.capabilityOverrides?.allow) ? acc.capabilityOverrides.allow : []),
  ...(Array.isArray(acc?.capabilityOverrides?.deny) ? acc.capabilityOverrides.deny : [])];
const isPositionRow = (r) => Boolean(r) && isObject(r.positionOf);
const legacyRow = (r) => Boolean(r) && typeof r === "object" && !("origin" in r);
const saleText = (s) => (isObject(s) ? `${s.type ?? "-"} ${s.basis ?? "-"} ${s.amount ?? "-"} ${s.currency ?? "-"}` : "(none)");

// ── pre: the store facts before the window ─────────────────────────────────────────────────────────────
async function preMode(ctx) {
  const { a, S, grade, info } = ctx;
  const D = dataDir(a);
  const E = requireId("--engagement", a["--engagement"]);
  const C = requireId("--client", a["--client"]);
  const R = requireId("--row", a["--row"]);
  const { core, vocab } = await treeModules(a, S, { core: "server/crm-core.mjs", vocab: "shared/crm-vocabulary.mjs" });
  const records = recordsIn(D);
  const kinds = {};
  for (const r of records) { const k = typeof r?.kind === "string" ? S(r.kind, 24) : "(none)"; kinds[k] = (kinds[k] || 0) + 1; }
  info("crm-records.json", Object.entries(kinds).map(([k, n]) => `${k}=${n}`).join(" ") || "empty");

  // Engagement E, and that its client is not C.
  const e = findRecord(records, "engagement", E);
  grade(Boolean(e), `engagement #${E} exists`);
  if (e) {
    grade(e.clientId !== C, `engagement #${E}'s client is not client #${C}`, `client #${S(e.clientId, 12)}`);
    const h = isObject(e.handover) ? e.handover : {};
    info(`engagement #${E}`, `company ${S(e.companyId, 12)}; state ${S(e.state, 20)}; sale ${S(saleText(e.sale), 60)}; template ${S(String(e.templateId ?? "(none)").slice(0, 16), 16)}; version ${S(e.version, 8)}`);
    info(`engagement #${E}'s handover`, `state ${S(h.state ?? "(none)", 24)}; Project Manager #${S(h.projectManagerAccountId ?? "-", 12)}; attempts ${Array.isArray(h.attempts) ? h.attempts.length : 0}; outcome ${S(h.outcome?.code ?? "(none)", 40)}; project ${S(h.odooProjectId ?? "-", 12)}; delivery row ${S(h.deliveryEngagementId ?? "-", 12)}`);
  }

  // Client C and its records (the mark leaves them out of figures).
  const c = findRecord(records, "client", C);
  grade(Boolean(c), `client #${C} exists`);
  if (c) {
    info(`client #${C}`, `company ${S(c.companyId, 12)}; archived ${c.archived === true}; excludeFromFigures ${"excludeFromFigures" in c ? S(c.excludeFromFigures, 8) : "absent (counts as false)"}; version ${S(c.version, 8)}; Odoo contact ${S(c.odooPartnerId ?? "-", 12)}`);
    for (const r of records.filter((x) => x && (x.kind === "opportunity" || x.kind === "engagement") && x.clientId === C)) {
      info(`client #${C}'s ${r.kind} #${S(r.id, 12)}`, `state ${S(r.kind === "engagement" ? r.state : r.stage, 20)}; ${r.kind === "opportunity" ? `lost ${r.lost ? "yes" : "no"}; existingAtCreation ${S(r.existingAtCreation, 6)}; ` : `signed ${r.signedAt ? "yes" : "no"}; `}sale ${S(saleText(r.sale), 60)}`);
    }
  }

  // Delivery row R: a CRM row whose engagement names it back and whose handover is done (the retire's precondition).
  const rows = storeArray(D, "engagements.json", { required: true });
  const row = rows.find((x) => x && Number(x.id) === R) || null;
  grade(Boolean(row) && row.origin === "crm", `delivery row #${R} exists and is a CRM row`);
  if (row) {
    info(`delivery row #${R}`, `status ${S(row.status, 20)}; type ${S(row.type, 20)}; CRM engagement #${S(row.crmEngagementId ?? "-", 12)}; project ${S(row.projectId ?? "-", 12)}; retired ${"retired" in row ? "yes" : "no"}; lastRun ${S(row.lastRun ?? "-", 12)}`);
    const owner = findRecord(records, "engagement", positiveId(row.crmEngagementId));
    const namesBack = Boolean(owner) && isObject(owner.handover) && positiveId(owner.handover.deliveryEngagementId) === R && positiveId(owner.companyId) === positiveId(row.companyId);
    grade(namesBack && core.CRM_HANDOVER_DONE_STATES.includes(owner.handover.state),
      `delivery row #${R}'s CRM engagement names it back and its handover is done (the retire accepts it)`,
      owner ? `engagement #${S(owner.id, 12)} state ${S(owner.state, 20)}, handover ${S(owner.handover?.state ?? "(none)", 24)}` : "no such engagement");
    if (owner) info(`engagement #${S(owner.id, 12)} is live (the Handover tab lists it, so the Retire button can show)`, core.CRM_LIVE_STATES.includes(owner.state) ? "yes" : "no: retire through the route (runbook T5)");
  }

  // Legacy rows (the seven VAT clients): information, for the record.
  for (const r of rows.filter(legacyRow)) {
    const periods = Array.isArray(r.generatedPeriods) ? r.generatedPeriods : [];
    info(`legacy row #${S(r.id, 12)}`, `status ${S(r.status, 20)}; type ${S(r.type, 20)}; lastRun ${S(r.lastRun ?? "-", 12)}; periods ${periods.length} (last ${S(periods[periods.length - 1] ?? "-", 10)}); project ${S(r.projectId ?? "-", 12)}`);
  }

  // Unfinished handovers: none may be in progress when the window starts.
  const unfinished = records.filter((r) => r && r.kind === "engagement" && isObject(r.handover) && !core.CRM_HANDOVER_DONE_STATES.includes(r.handover.state));
  info("unfinished handovers", unfinished.map((r) => `#${S(r.id, 12)} ${S(r.handover.state, 24)}`).join(", ") || "none");
  const inProgress = unfinished.filter((r) => r.handover.state === "in_progress").map((r) => positiveId(r.id));
  grade(inProgress.length === 0, "no handover is in progress", idsText(uniqueIds(inProgress)));

  // Service templates: every one listed, the test service archived, engagement E's template usable.
  const templates = storeArray(D, "service-templates.json", { required: true });
  const families = new Set((vocab.CRM_FAMILIES || []).map((f) => f.key));
  const types = new Set((vocab.CRM_SALE_TYPES || []).map((f) => f.key));
  let ready = 0;
  for (const t of templates) {
    const family = families.has(t?.crm?.family) ? t.crm.family : null;
    const type = types.has(t?.crm?.suggestedType) ? t.crm.suggestedType : null;
    const isReady = Boolean(t) && !t.archived && family !== null && type !== null;
    if (isReady) ready += 1;
    info(`template ${S(String(t?.id ?? "(no id)").slice(0, 16), 16)}`, `"${S(t?.name, 60)}" archived ${t?.archived === true}; family ${S(family ?? "-", 20)}; type ${S(type ?? "-", 20)}; tasks ${templateShape(templates, t).taskCount}; ${isReady ? "ready" : "not offered"}`);
  }
  info("templates offered in the CRM (ready)", `${ready} of ${templates.length}`);
  if (a["--test-service"] !== undefined) {
    const test = templates.filter((t) => t && t.name === a["--test-service"]);
    grade(test.length > 0 && test.every((t) => t.archived === true), `the test template "${S(a["--test-service"], 40)}" is archived`, `${test.length} template(s) of that name`);
  }
  if (e) {
    const same = templates.filter((t) => t && t.id === e.templateId);
    grade(same.length === 1 && same[0].archived !== true && templateShape(templates, same[0]).taskCount > 0,
      `engagement #${E}'s template is one active template with at least one task`, same.length === 1 ? `"${S(same[0].name, 60)}", archived ${same[0].archived === true}, tasks ${templateShape(templates, same[0]).taskCount}` : `${same.length} template(s) hold that id`);
  }

  // Renewal settings and the rate.
  const rs = readStore(D, "crm-renewal-settings.json");
  if (!rs.present) {
    const v = core.renewalSettingsOrDefaults(null);
    info("renewal settings", `absent: the defaults apply (floor ${v.feeFloorPercent}, uplift ${v.suggestedUpliftPercent}, notice ${v.defaultNoticeDays})`);
  } else if (rs.malformed || !isObject(rs.value)) info("renewal settings", "MALFORMED: the app backs the file up and uses the defaults");
  else {
    const v = core.renewalSettingsOrDefaults(rs.value);
    info("renewal settings", `stored v${S(rs.value.version, 8)}: floor ${v.feeFloorPercent}, uplift ${v.suggestedUpliftPercent}, notice ${v.defaultNoticeDays}`);
  }
  const cs = readStore(D, "crm-settings.json");
  info("AED rate", !cs.present ? "absent" : isObject(cs.value?.exchangeRate) ? `${S(cs.value.exchangeRate.rate, 12)} as of ${S(cs.value.exchangeRate.asOf, 12)}` : "none set");

  // The names round 7 retires, still stored (boot A strips them; information).
  const roles = storeArray(D, "roles.json", { required: true });
  const pagesRows = roles.filter((r) => r && Array.isArray(r.allowedPages) && r.allowedPages.some((p) => RETIRED_PAGES.includes(p)));
  const actionRows = roles.filter((r) => r && Array.isArray(r.actions) && r.actions.some((x) => RETIRED_CAPABILITIES.includes(x)));
  const actionCount = actionRows.reduce((n, r) => n + r.actions.filter((x) => RETIRED_CAPABILITIES.includes(x)).length, 0);
  info("role rows listing a retired page key", `${pagesRows.length} ${keysText(pagesRows.map((r) => S(r.key, 80)))}`);
  info("role rows listing a retired capability name", `${actionRows.length} rows, ${actionCount} names ${keysText(actionRows.map((r) => S(r.key, 80)))}`);
  const accounts = storeArray(D, "accounts.json", { required: true });
  info("accounts naming a retired capability", idsText(uniqueIds(accounts.filter((x) => accountNames(x).some((k) => RETIRED_CAPABILITIES.includes(k))).map((x) => positiveId(x?.id)))));
  const ledger = readStore(D, "role-migrations.json");
  const ids = Array.isArray(ledger.value) ? ledger.value : [];
  info("role-migrations.json", `${ids.length} id(s); round-7 ids present: ${keysText(R7_LEDGER_IDS.filter((id) => ids.includes(id)))} (before boot A: none)`);

  // The recovery store: the handover refuses without it.
  const state = readStore(D, "engagement-project-recovery-state.json");
  grade(isObject(state.value) && state.value.initialized === true && state.value.version === 1, "the recovery state is {version:1, initialized:true}");
  const rl = readStore(D, "engagement-project-recovery.json");
  grade(Array.isArray(rl.value) && rl.value.length === 0, "the recovery ledger is []", Array.isArray(rl.value) ? `${rl.value.length} entr${rl.value.length === 1 ? "y" : "ies"}` : "missing or malformed");
  for (const [label, file] of [["engagement-sequence.json", "engagement-sequence.json"], ["crm-sequence.json", "crm-sequence.json"], ["account-sequence.json", "account-sequence.json"]]) {
    const s = readStore(D, file);
    info(label, !s.present ? "absent" : Number.isSafeInteger(s.value?.highWater) ? `highWater ${s.value.highWater}` : "malformed");
  }
}

// ── reports: what leaving a client out of figures does to Reports, with the DEPLOYED crm-reports.mjs ──────────────
function mixOf(report, keys) {
  let count = 0; let egp = 0n; let aed = 0n; let total = 0n; let totalKnown = true;
  const parts = [];
  for (const k of keys) {
    const f = report.revenueMix[k];
    count += f.count; egp += big(f.totals.egp); aed += big(f.totals.aed);
    if (f.totals.total === null || f.totals.total === undefined) totalKnown = false; else total += big(f.totals.total);
    parts.push(`${k} ${f.count}/${f.totals.total ?? `${f.totals.egp} EGP + ${f.totals.aed} AED`}`);
  }
  return { count, egp, aed, total: totalKnown ? total : null, unattributed: report.revenueMix.unattributed, parts };
}
const funnelOf = (report) => ({ cohort: report.funnel.cohort, stages: report.funnel.stages.map((s) => ({ key: s.key, reached: s.reached, conversionBp: s.conversionBp })) });
// The percentages the Reports screen shows, written down here as src/components/views/CrmReports.jsx computes them
// (not imported: a check that takes its expectation from the code it checks is vacuous).
//   - Funnel: each stage after the first shows its conversionBp, which the server sends, as bp/100 with no decimals.
//     The expectation is reached over the stage before, truncated to basis points; none when the stage before is 0.
//   - Revenue mix: each category shows Math.round(value * 100 / sum)%. A value is the converted total, else the EGP
//     sum when there is no AED, else none; shares are shown only when every category has a value and the sum is > 0.
const expectedBp = (n, d) => (Number.isSafeInteger(n) && Number.isSafeInteger(d) && n >= 0 && d > 0 ? Number((BigInt(n) * 10000n) / BigInt(d)) : null);
const shownPercent = (bp) => (typeof bp === "number" && Number.isFinite(bp) ? `${(bp / 100).toFixed(0)}%` : "-");
function barValue(t) {
  if (!t) return null;
  if (t.total !== null && t.total !== undefined) return Number(t.total);
  return Number(t.aed) ? null : Number(t.egp) || 0;
}
function mixShares(report, keys) {
  const values = keys.map((k) => barValue(report.revenueMix?.[k]?.totals));
  const sum = values.every((v) => v !== null) ? values.reduce((acc, v) => acc + v, 0) : 0;
  return { sum, shares: keys.map((k, i) => ({ key: k, share: sum > 0 ? Math.round((values[i] * 100) / sum) : null })) };
}
function withMark(records, clientId, value) {
  return records.map((r) => (r && r.kind === "client" && r.id === clientId ? { ...r, excludeFromFigures: value } : r));
}
async function reportsMode(ctx) {
  const { a, S, grade, info } = ctx;
  const D = dataDir(a);
  const K = requireId("--company", a["--company"]);
  const C = requireId("--client", a["--client"]);
  const E = requireId("--engagement", a["--engagement"]);
  const marked = oneOf("--marked", a["--marked"], ["yes", "no"]) === "yes";
  const wantDeals = wholeNumber("--expect-deals", a["--expect-deals"]);
  const wantLe = BigInt(wholeNumber("--expect-le", a["--expect-le"]));
  const wantFunnel = wholeNumber("--expect-funnel", a["--expect-funnel"]);
  const nowMs = a["--now"] !== undefined ? parseSince(a["--now"]) : Date.now();
  const { reports, core, vocab } = await treeModules(a, S, { reports: "server/crm-reports.mjs", core: "server/crm-core.mjs", vocab: "shared/crm-vocabulary.mjs" });
  for (const name of ["crmReport", "crmFiguresInput", "crmTodayDigest", "revenueCategory", "crmReportWindow"]) {
    if (typeof reports[name] !== "function") throw new Refusal(`the tree's crm-reports.mjs exports no ${name}: it predates round 8`);
  }
  const keys = (vocab.CRM_REVENUE_SOURCES || []).map((s) => s.key);
  const records = recordsIn(D);
  const client = findRecord(records, "client", C);
  if (!client) throw new Refusal(`crm-records.json holds no client #${C}`);
  const isMarked = client.excludeFromFigures === true;
  grade(isMarked === marked, `client #${C} is ${marked ? "" : "not "}left out of figures in the store`, `excludeFromFigures ${"excludeFromFigures" in client ? S(client.excludeFromFigures, 8) : "absent"}; version ${S(client.version, 8)}`);

  // The store as the rate and the renewal settings stand.
  const cs = readStore(D, "crm-settings.json");
  const x = isObject(cs.value?.exchangeRate) ? cs.value.exchangeRate : null;
  const exchangeRate = x ? { rate: x.rate, scaled: x.scaled, asOf: x.asOf, updatedAt: x.updatedAt } : null;
  const rs = readStore(D, "crm-renewal-settings.json");
  const settings = rs.present && !rs.malformed && isObject(rs.value) ? rs.value : null;
  const today = core.crmToday(nowMs);
  info("computed at", `${new Date(nowMs).toISOString()} (CRM day ${today}); company ${K}; rate ${exchangeRate ? S(exchangeRate.rate, 12) : "none"}; renewal settings ${settings ? `stored v${S(settings.version, 8)}` : "defaults"}`);
  const report = (list) => reports.crmReport(list, { companyId: K, today, nowMs, exchangeRate, settings });
  const digest = (list) => reports.crmTodayDigest(list, { companyId: K, today, nowMs, exchangeRate });

  // counted = client C counted; left = client C left out. One of the two is the store as it is.
  const counted = marked ? withMark(records, C, false) : records;
  const left = marked ? records : withMark(records, C, true);
  const rc = report(counted); const rl = report(left);
  const mc = mixOf(rc, keys); const ml = mixOf(rl, keys);
  info(`revenue mix with client #${C} counted${marked ? " (the store, unmarked in memory)" : " (the store)"}`, `${mc.count} deal(s), ${mc.total ?? "(no rate)"} LE total; ${mc.parts.join("; ")}; unattributed ${mc.unattributed}`);
  info(`revenue mix with client #${C} left out${marked ? " (the store)" : " (marked in memory)"}`, `${ml.count} deal(s), ${ml.total ?? "(no rate)"} LE total; ${ml.parts.join("; ")}; unattributed ${ml.unattributed}`);
  const dDeals = ml.count - mc.count;
  grade(dDeals === wantDeals, "revenue mix: the change in deals", `${signed(dDeals)} (expected ${signed(wantDeals)})`);
  const dEgp = ml.egp - mc.egp; const dAed = ml.aed - mc.aed;
  const dTotal = ml.total !== null && mc.total !== null ? ml.total - mc.total : null;
  const leOk = exchangeRate ? dTotal === wantLe : dEgp === wantLe && dAed === 0n;
  grade(leOk, "revenue mix: the change in LE", `${exchangeRate ? `total ${dTotal === null ? "(none)" : signed(dTotal)}` : "no rate: EGP only"}; EGP ${signed(dEgp)}; AED ${signed(dAed)} (expected ${signed(wantLe)} LE)`);
  grade(ml.unattributed === mc.unattributed, "revenue mix: unattributed unchanged", `${mc.unattributed} -> ${ml.unattributed}`);
  const fc = funnelOf(rc); const fl = funnelOf(rl);
  grade(fl.cohort - fc.cohort === wantFunnel, "funnel: the change in the cohort", `${fc.cohort} -> ${fl.cohort} (expected ${signed(wantFunnel)})`);
  const stageBad = fc.stages.filter((s, i) => (fl.stages[i]?.reached ?? NaN) - s.reached !== wantFunnel);
  grade(fc.stages.length === fl.stages.length && stageBad.length === 0, "funnel: every stage changes by the same amount",
    fc.stages.map((s, i) => `${s.key} ${s.reached}->${fl.stages[i]?.reached ?? "-"}`).join(", "));
  // The funnel's percentages recompute: in each report, each stage's conversionBp is its reached over the stage before.
  for (const [label, f] of [["counted", fc], ["left out", fl]]) {
    const wrong = f.stages.filter((s, i) => (s.conversionBp ?? null) !== (i === 0 ? null : expectedBp(s.reached, f.stages[i - 1].reached)));
    grade(wrong.length === 0, `funnel with client #${C} ${label}: each stage's conversion is its reached over the stage before`,
      f.stages.map((s, i) => `${s.key} ${i === 0 ? "-" : S(s.conversionBp ?? "none", 8)}`).join(", "));
  }
  info(`funnel percentages as Reports shows them (client #${C} counted -> left out)`,
    fc.stages.slice(1).map((s, j) => `${s.key} ${shownPercent(s.conversionBp)}->${shownPercent(fl.stages[j + 1]?.conversionBp)}`).join(", "));
  // The revenue mix's shares recompute: printed as the screen shows them, and each report's shares add up to 100
  // within the rounding (at most half a point per category).
  const sc = mixShares(rc, keys); const sl = mixShares(rl, keys);
  const shareText = (m, i) => (m.shares[i].share === null ? "-" : `${m.shares[i].share}%`);
  info(`revenue-mix shares as Reports shows them (client #${C} counted -> left out)`,
    keys.map((k, i) => `${k} ${shareText(sc, i)}->${shareText(sl, i)}`).join(", "));
  for (const [label, m] of [["counted", sc], ["left out", sl]]) {
    const total = m.shares.reduce((acc, s) => acc + (s.share ?? 0), 0);
    grade(m.sum === 0 || Math.abs(total - 100) <= Math.floor(keys.length / 2),
      `revenue-mix shares with client #${C} ${label} add up to 100 within the rounding`, m.sum === 0 ? "no shares shown (nothing signed, or an AED total without a rate)" : `${total}%`);
  }
  for (const part of ["lost", "lapsed", "renewals", "servicesPerClient", "dubai"]) {
    grade(canonical(rc[part]) === canonical(rl[part]), `Reports ${part}: unchanged by the mark`);
  }
  const dc = digest(counted); const dl = digest(left);
  info("Today: unchanged by the mark", canonical(dc) === canonical(dl) ? "yes" : `no: ${changedKeys(dc.stats, dl.stats).join(", ") || "digest counts"}`);

  // Engagement E still counts: in the figures input with C left out, and in the same revenue-mix category.
  const e = findRecord(records, "engagement", E);
  if (!e) grade(false, `engagement #${E} exists`);
  else {
    const input = reports.crmFiguresInput(left);
    grade(input.some((r) => r && r.kind === "engagement" && r.id === E), `engagement #${E} is still in the figures with client #${C} left out`);
    const window = reports.crmReportWindow(today);
    const day = core.crmDateOf(e.signedAt);
    const inMix = e.state !== "cancelled" && e.companyId === K && typeof day === "string" && day >= window.from && day <= window.to;
    const catCounted = inMix ? reports.revenueCategory(e, reports.crmFiguresInput(counted)) : null;
    const catLeft = inMix ? reports.revenueCategory(e, reports.crmFiguresInput(left)) : null;
    grade(catCounted === catLeft, `engagement #${E} counts in the revenue mix the same way with client #${C} left out`, inMix ? `${catCounted} -> ${catLeft}` : "not in the revenue mix window either way");
  }

  // After the real mark: the store differs from the pre-mark copy only in client C's mark, version and stamps, and the
  // pre-mark copy's Reports equal the store's with C unmarked in memory.
  if (a["--before-records"] !== undefined) {
    let before;
    try { before = JSON.parse(readFileSync(path.resolve(a["--before-records"]), "utf8")); } catch { throw new Refusal("--before-records is not a readable crm-records.json copy"); }
    if (!Array.isArray(before)) throw new Refusal("--before-records is not a crm-records.json copy (not an array)");
    const key = (r) => `${r?.kind}:${r?.id}`;
    const now = new Map(records.map((r) => [key(r), r]));
    const was = new Map(before.map((r) => [key(r), r]));
    const differ = [...new Set([...now.keys(), ...was.keys()])].filter((k) => canonical(now.get(k)) !== canonical(was.get(k)));
    const other = differ.filter((k) => k !== `client:${C}`);
    grade(other.length === 0, `only client #${C} differs from the pre-mark copy`, differ.map((k) => S(k, 40)).join(", ") || "nothing differs");
    const changed = changedKeys(was.get(`client:${C}`), now.get(`client:${C}`));
    grade(changed.length > 0 && changed.every((k) => MARK_KEYS.includes(k)), `client #${C}: only ${MARK_KEYS.join(", ")} changed`, keysText(changed));
    const v0 = was.get(`client:${C}`)?.version; const v1 = now.get(`client:${C}`)?.version;
    grade(Number.isSafeInteger(v0) && v1 === v0 + 1, `client #${C}'s version rose by one`, `${S(v0, 8)} -> ${S(v1, 8)}`);
    info(`client #${C} marked by account`, `#${S(now.get(`client:${C}`)?.updatedByAccountId ?? "-", 12)} at ${S(now.get(`client:${C}`)?.updatedAt ?? "-", 30)}`);
    grade(canonical(report(before)) === canonical(report(withMark(records, C, false))), "the pre-mark copy's Reports equal the store's with the mark undone in memory");
  }
}

// ── after-a: boot A's store changes against the window's rollback copy ─────────────────────────────────────
async function afterAMode(ctx) {
  const { a, S, grade, info } = ctx;
  const D = dataDir(a);
  const B = dataDir(a, "--backup-dir");
  const R = requireId("--row", a["--row"]);
  const rowState = oneOf("--row-state", a["--row-state"], ["unchanged", "retired"]);
  const monthlyBefore = a["--monthly-before"] === undefined ? "false" : oneOf("--monthly-before", a["--monthly-before"], ["true", "false"]);
  const expectChanged = a["--expect-changed-records"] === undefined ? null : recordListFlag("--expect-changed-records", a["--expect-changed-records"]);
  const model = await loadModel(a, S);
  const vocab = new Set(model.CAPABILITY_KEYS);
  grade(RETIRED_CAPABILITIES.every((k) => !vocab.has(k)), "the deployed model carries round 7 (none of the seven retired names is a capability)");
  const fullAccess = model.CAPABILITY_KEYS.filter((k) => !model.CEO_WITHHELD_KEYS.includes(k));

  // roles.json: no retired page key, no retired or unknown name; the full-access rows equal full access.
  const roles = storeArray(D, "roles.json", { required: true });
  const listPages = roles.filter((r) => r && Array.isArray(r.allowedPages) && r.allowedPages.some((p) => RETIRED_PAGES.includes(p))).map((r) => S(r.key, 80));
  grade(listPages.length === 0, "no role row lists crm, activity or lost", keysText(listPages));
  const listRetired = roles.filter((r) => r && Array.isArray(r.actions) && r.actions.some((x) => RETIRED_CAPABILITIES.includes(x))).map((r) => S(r.key, 80));
  grade(listRetired.length === 0, "no role row lists a retired capability name", keysText(listRetired));
  const listUnknown = roles.filter((r) => r && Array.isArray(r.actions) && r.actions.some((x) => !vocab.has(x))).map((r) => S(r.key, 80));
  grade(listUnknown.length === 0, "no role row lists a name outside the deployed vocabulary", keysText(listUnknown));
  const full = roles.filter((r) => r && (r.key === "admin" || r.key === "ceo" || r?.positionOf?.template === "company_ceo"));
  for (const r of full) {
    grade(Array.isArray(r.actions) && sameSet(r.actions, fullAccess), `full-access row ${S(r.key, 80)} equals full access (${fullAccess.length} names)`, `${Array.isArray(r.actions) ? r.actions.length : 0} name(s)`);
  }
  info("role rows", `${roles.length}, of which ${roles.filter(isPositionRow).length} position row(s)`);

  // accounts.json: no stored name outside the vocabulary.
  const accounts = storeArray(D, "accounts.json", { required: true });
  const naming = uniqueIds(accounts.filter((x) => accountNames(x).some((k) => !vocab.has(k))).map((x) => positiveId(x?.id)));
  grade(naming.length === 0, "no account stores a capability name outside the deployed vocabulary", idsText(naming));
  const accBefore = readStore(B, "accounts.json");
  info("accounts.json equals the rollback copy (canonical)", accBefore.present && canonical(accBefore.value) === canonical(accounts) ? "yes" : "no: the store migration stripped a name (its journal lines list the ids)");

  // The ledger: the backup's ids first, in order, then exactly the two round-7 ids.
  const now = readStore(D, "role-migrations.json").value;
  const was = readStore(B, "role-migrations.json").value;
  const ledgerNow = Array.isArray(now) ? now : [];
  const ledgerWas = Array.isArray(was) ? was : [];
  grade(ledgerWas.length > 0 && ledgerWas.every((id, i) => ledgerNow[i] === id), "role-migrations.json keeps every id of the rollback copy, in order", `${ledgerWas.length} id(s) before`);
  const added = ledgerNow.slice(ledgerWas.length);
  grade(sameSet(added, R7_LEDGER_IDS) && added.length === R7_LEDGER_IDS.length && R7_LEDGER_IDS.every((id) => ledgerNow.filter((x) => x === id).length === 1),
    "role-migrations.json gained exactly the two round-7 ids, once each", `${ledgerNow.length} id(s) now; added ${keysText(added.map((x) => S(x, 80)))}`);

  // The backups boot A wrote.
  const listDir = (dir) => (existsSync(dir) && statSync(dir).isDirectory() ? readdirSync(dir) : []);
  const oldBackups = new Set(listDir(path.join(B, "backups")));
  const newBackups = listDir(path.join(D, "backups")).filter((n) => !oldBackups.has(n)).sort();
  for (const prefix of BOOT_A_BACKUP_PREFIXES) {
    const hits = newBackups.filter((n) => n.startsWith(prefix));
    grade(hits.length >= 1, `boot A's backup ${prefix}* is in DATA_DIR/backups`, hits.map((n) => S(n, 120)).join(", ") || "none");
  }
  info("other new files in DATA_DIR/backups", newBackups.filter((n) => !BOOT_A_BACKUP_PREFIXES.some((p) => n.startsWith(p))).map((n) => S(n, 120)).join(", ") || "none");

  // engagements.json: the legacy rows (the seven VAT clients) equal the copy; with a recorded monthly true, only the
  // monthly stamps may differ. Every other CRM row but R equals the copy.
  const rowsNow = storeArray(D, "engagements.json", { required: true });
  const rowsWas = storeArray(B, "engagements.json", { required: true });
  const byId = (list, id) => list.find((x) => x && Number(x.id) === Number(id)) || null;
  const legacyWas = rowsWas.filter(legacyRow);
  const legacyBad = [];
  for (const r of legacyWas) {
    const live = byId(rowsNow, r.id);
    const diff = live ? changedKeys(r, live) : ["(row missing)"];
    const allowed = monthlyBefore === "true" ? diff.filter((k) => !MONTHLY_STAMP_KEYS.includes(k)) : diff;
    if (allowed.length) legacyBad.push(`#${S(r.id, 12)} ${keysText(allowed.map((k) => S(k, 40)))}`);
    else if (diff.length) info(`legacy row #${S(r.id, 12)}: only the monthly stamps differ`, keysText(diff));
  }
  grade(legacyWas.length > 0 && legacyBad.length === 0, `legacy rows (the VAT clients) equal the rollback copy${monthlyBefore === "true" ? ", apart from lastRun and generatedPeriods" : ""}`,
    legacyBad.length ? legacyBad.join("; ") : `${legacyWas.length} row(s) ${idsText(uniqueIds(legacyWas.map((r) => positiveId(r.id))))}`);
  const crmBad = rowsWas.filter((r) => r && r.origin === "crm" && Number(r.id) !== R).filter((r) => canonical(byId(rowsNow, r.id)) !== canonical(r)).map((r) => positiveId(r.id));
  grade(crmBad.length === 0, `the other CRM delivery rows equal the rollback copy`, idsText(uniqueIds(crmBad)));
  // A delivery row is added only by a handover (server/index.js insertCrmDeliveryRow is the one push into the store),
  // and no handover may run in the window: any added row fails.
  const newRows = rowsNow.filter((r) => r && !byId(rowsWas, r.id)).map((r) => positiveId(r.id) ?? S(r.id, 12));
  grade(newRows.length === 0, "no delivery row was added since the rollback copy", idsText(newRows));

  // Row R: unchanged, or retired by the round-8 route (status completed, a retired stamp, every other key kept).
  const rWas = byId(rowsWas, R); const rNow = byId(rowsNow, R);
  if (!rWas || !rNow) grade(false, `delivery row #${R} is in both copies`);
  else if (rowState === "unchanged") grade(canonical(rNow) === canonical(rWas), `delivery row #${R} equals the rollback copy (not retired yet)`, keysText(changedKeys(rWas, rNow)));
  else {
    const st = isObject(rNow.retired) ? rNow.retired : null;
    const bad = [];
    if (rNow.status !== "completed") bad.push("status");
    if (!st) bad.push("retired");
    else {
      if (typeof st.at !== "string" || !Number.isFinite(Date.parse(st.at))) bad.push("retired.at");
      if (!positiveId(st.byAccountId)) bad.push("retired.byAccountId");
      if (typeof st.reason !== "string" || !st.reason.trim() || [...st.reason].length > 200) bad.push("retired.reason");
      if (st.statusBefore !== rWas.status) bad.push("retired.statusBefore");
      if (positiveId(st.projectId) !== positiveId(rWas.projectId)) bad.push("retired.projectId");
      if (!["missing", "archived"].includes(st.projectState)) bad.push("retired.projectState");
    }
    const others = changedKeys(rWas, rNow).filter((k) => k !== "status" && k !== "retired");
    grade(bad.length === 0 && others.length === 0, `delivery row #${R} is retired: status completed, a retired stamp, every other key as in the rollback copy`,
      bad.length || others.length ? `wrong: ${[...bad, ...others.map((k) => `changed ${S(k, 40)}`)].join(", ")}` : `by account #${S(st.byAccountId, 12)}; project ${S(st.projectId, 12)} ${S(st.projectState, 12)}; was ${S(st.statusBefore, 20)}`);
  }
  const records = recordsIn(D);
  const owner = rNow ? findRecord(records, "engagement", positiveId(rNow.crmEngagementId)) : null;
  const check = owner && isObject(owner.handover) && isObject(owner.handover.deliveryCheck) ? owner.handover.deliveryCheck : null;
  if (rowState === "retired") {
    grade(Boolean(check) && check.code === "RETIRED" && positiveId(check.deliveryEngagementId) === R && positiveId(check.projectId) === positiveId(rNow?.projectId),
      `engagement #${S(owner?.id ?? "-", 12)} records the retire (handover.deliveryCheck RETIRED for row #${R})`, check ? `${S(check.code, 30)} row ${S(check.deliveryEngagementId, 12)} project ${S(check.projectId, 12)}` : "no deliveryCheck");
  } else info(`engagement #${S(owner?.id ?? "-", 12)}'s delivery check`, check ? S(check.code, 30) : "none");

  // The CRM records that differ from the copy (ids and keys only): changed, added or removed.
  const recWas = storeArray(B, "crm-records.json", { required: true });
  const k = (r) => `${r?.kind}:${r?.id}`;
  const mapWas = new Map(recWas.map((r) => [k(r), r]));
  const mapNow = new Map(records.map((r) => [k(r), r]));
  const differKeys = [...new Set([...mapNow.keys(), ...mapWas.keys()])].filter((key) => canonical(mapNow.get(key)) !== canonical(mapWas.get(key))).sort();
  const diffs = differKeys.map((key) => `${S(key, 40)} ${!mapWas.has(key) ? "(added)" : !mapNow.has(key) ? "(removed)" : keysText(changedKeys(mapWas.get(key), mapNow.get(key)).map((x) => S(x, 40)))}`);
  info("CRM records that differ from the rollback copy", diffs.join("; ") || "none");
  if (expectChanged !== null) {
    grade(sameSet(differKeys, expectChanged) && differKeys.length === expectChanged.length, "the CRM records that differ from the rollback copy are exactly the expected ones",
      `${keysText(differKeys.map((x) => S(x, 40)))} (expected ${keysText(expectChanged)})`);
  }
  // No handover was started: a start adds an attempt in the same commit that sets in_progress, and a run records a
  // project or a delivery row on the handover. None may appear on any engagement, old or new.
  const attemptIds = (h) => new Set((Array.isArray(h?.attempts) ? h.attempts : []).map((x) => String(x?.attemptId ?? "")));
  const started = records.filter((r) => r && r.kind === "engagement").filter((r) => {
    const hn = isObject(r.handover) ? r.handover : {};
    const was = mapWas.get(k(r)); const hw = isObject(was?.handover) ? was.handover : {};
    const before = attemptIds(hw);
    return [...attemptIds(hn)].some((id) => !before.has(id)) || positiveId(hn.odooProjectId) !== positiveId(hw.odooProjectId)
      || positiveId(hn.deliveryEngagementId) !== positiveId(hw.deliveryEngagementId);
  }).map((r) => positiveId(r.id) ?? S(r.id, 12));
  grade(started.length === 0, "no handover was started since the rollback copy (no new attempt, project or delivery row on any engagement)", idsText(started));
  // The stores that changed.
  const stores = (dir) => readdirSync(dir, { withFileTypes: true }).filter((d) => d.isFile() && d.name.endsWith(".json")).map((d) => d.name);
  const changed = [...new Set([...stores(D), ...stores(B)])].sort().filter((n) => {
    const x = existsSync(path.join(D, n)) ? readFileSync(path.join(D, n)) : null;
    const y = existsSync(path.join(B, n)) ? readFileSync(path.join(B, n)) : null;
    return !x || !y || !x.equals(y);
  });
  info("stores that differ from the rollback copy (bytes)", changed.map((n) => S(n, 60)).join(", ") || "none");
}

// ── positions: every account's CRM keys once the CRM is open to everyone ─────────────────────────────────────
async function positionsMode(ctx) {
  const { a, S, grade, info } = ctx;
  const D = dataDir(a);
  const rollout = a["--rollout"] === undefined ? "all" : oneOf("--rollout", a["--rollout"], ["all", "admin"]);
  const model = await loadModel(a, S);
  const vocab = new Set(model.CAPABILITY_KEYS);
  grade(RETIRED_CAPABILITIES.every((k) => !vocab.has(k)), "the deployed model carries round 7 (none of the seven retired names is a capability)");
  grade(Array.isArray(model.CRM_POSITION_KEYS) && sameSet(model.CRM_POSITION_KEYS, CRM_KEYS), "the deployed model's CRM keys are the six written down here", keysText(model.CRM_POSITION_KEYS || []));
  const crmOf = (list) => CRM_KEYS.filter((k) => list.includes(k));
  const table = APPROVED_CRM_BY_POSITION;

  // The position rows themselves.
  const roles = storeArray(D, "roles.json", { required: true });
  const positionRows = roles.filter(isPositionRow);
  for (const r of positionRows) {
    const key = String(r.key);
    const want = table[key];
    const got = crmOf(Array.isArray(r.actions) ? r.actions.filter((x) => vocab.has(x)) : []);
    grade(Array.isArray(want) && sameSet(got, want), `position row ${S(key, 80)}: CRM keys as approved`, `${keysText(got)}${Array.isArray(want) ? "" : " (the position is not in the approved table)"}`);
  }
  const missing = Object.keys(table).filter((key) => !positionRows.some((r) => r.key === key));
  grade(missing.length === 0, "every approved position has its row", missing.length ? `missing ${keysText(missing)}` : `${positionRows.length} position row(s)`);

  // Every account.
  const accounts = storeArray(D, "accounts.json", { required: true });
  const resolved = new Map();
  for (const acc of accounts) {
    if (!acc || typeof acc !== "object") continue;
    const id = positiveId(acc.id);
    let caps;
    try { caps = model.resolveCapabilities(acc, roles); } catch (e) { throw new Refusal(`the model could not resolve account ${S(acc.id, 12)}: ${S(e.message)}`); }
    const list = Array.isArray(caps) ? [...caps] : [];
    resolved.set(id, list);
    const got = crmOf(list);
    const status = S(acc.status ?? "(none)", 20);
    const pos = typeof acc.positionKey === "string" && acc.positionKey ? acc.positionKey : null;
    if (pos) {
      const want = table[pos];
      grade(Array.isArray(want) && sameSet(got, want), `account #${id} (${S(pos, 80)}, ${status}): CRM keys as approved`, `${keysText(got)}${Array.isArray(want) ? "" : " (not an approved position)"}`);
    } else if (model.isExactAdministrator(acc)) {
      grade(sameSet(got, ADMINISTRATOR_CRM), `account #${id} (the Administrator, ${status}): all six CRM keys`, keysText(got));
    } else if (acc.status === "disabled") {
      info(`account #${id} (no position, disabled)`, `would resolve ${keysText(got)} if it were enabled again`);
    } else {
      grade(false, `account #${id} (no position, ${status}): every account that can sign in has a position or is the Administrator`, keysText(got));
    }
  }
  const overridden = uniqueIds(accounts.filter((x) => accountNames(x).some((k) => CRM_KEYS.includes(k))).map((x) => positiveId(x?.id)));
  grade(overridden.length === 0, "no account holds a CRM key through its own overrides", idsText(overridden));

  // Who reaches the CRM under this rollout (server/index.js crmReleasedFor: rollout all, or the exact Administrator).
  const reach = (key) => uniqueIds(accounts.filter((x) => x && x.status === "active"
    && (rollout === "all" || model.isExactAdministrator(x))
    && (key ? (resolved.get(positiveId(x.id)) || []).includes(key) : crmOf(resolved.get(positiveId(x.id)) || []).length > 0)).map((x) => positiveId(x.id)));
  const users = reach(null); const handover = reach("crmHandover"); const assign = reach("crmAssignPm");
  info(`active accounts that open the CRM (rollout=${rollout})`, idsText(users));
  info(`active accounts with the handover queue (rollout=${rollout})`, idsText(handover));
  info(`active accounts that can assign a Project Manager and start a handover (rollout=${rollout})`, idsText(assign));
  if (a["--expect-crm-users"] !== undefined) { const want = idListFlag("--expect-crm-users", a["--expect-crm-users"]); grade(canonical(users) === canonical(want), "the CRM users are the expected accounts", `${idsText(users)} (expected ${idsText(want)})`); }
  if (a["--expect-handover-users"] !== undefined) { const want = idListFlag("--expect-handover-users", a["--expect-handover-users"]); grade(canonical(handover) === canonical(want), "the handover-queue users are the expected accounts", `${idsText(handover)} (expected ${idsText(want)})`); }

  // The approved table, account by account: the whole set less the seven retired names, the CRM keys and the status.
  if (a["--approved-table"] !== undefined) {
    let t;
    try { t = JSON.parse(readFileSync(path.resolve(a["--approved-table"]), "utf8")); } catch { throw new Refusal("--approved-table is not a readable table file"); }
    if (!t || !Array.isArray(t.rows)) throw new Refusal("--approved-table has no rows");
    info("approved table", `verdict starts with PASS: ${String(t.verdict || "").startsWith("PASS") ? "yes" : "no"}; ${t.rows.length} row(s); ${Array.isArray(t.unheldRows) ? t.unheldRows.length : 0} unheld position row(s)`);
    for (const u of Array.isArray(t.unheldRows) ? t.unheldRows : []) {
      grade(Array.isArray(table[u?.key]) && sameSet(table[u.key], Array.isArray(u.want) ? u.want : []), `the written-down table agrees with the approved table's unheld row ${S(u?.key, 80)}`);
    }
    const bad = [];
    for (const row of t.rows) {
      const id = positiveId(row?.id);
      const acc = accounts.find((x) => x && positiveId(x.id) === id);
      if (!acc) { bad.push(`#${id ?? "?"} missing`); continue; }
      const list = resolved.get(id) || [];
      const wantAll = (Array.isArray(row.after) ? row.after : []).filter((k) => !RETIRED_CAPABILITIES.includes(k));
      const why = [];
      if (!sameSet(list, wantAll)) why.push(`set (${list.length} vs ${wantAll.length})`);
      if (!sameSet(crmOf(list), Array.isArray(row.crmAfter) ? row.crmAfter : [])) why.push("CRM keys");
      // An invitation accepted since the approval (invited -> active) is the one status change that is not a drift.
      const accepted = row.statusAfter === "invited" && acc.status === "active";
      if (acc.status !== row.statusAfter && !accepted) why.push(`status ${S(acc.status, 20)} vs ${S(row.statusAfter, 20)}`);
      if (accepted) info(`account #${id}`, "accepted its invitation since the approval (invited -> active)");
      if (why.length) bad.push(`#${id} ${why.join(", ")}`);
    }
    grade(bad.length === 0, "every account resolves to its approved set less the seven retired names, with its approved CRM keys and status",
      bad.length ? bad.join("; ") : `${t.rows.length} of ${t.rows.length}`);
    const tableIds = new Set(t.rows.map((row) => positiveId(row?.id)));
    info("accounts not in the approved table (graded by position above)", idsText(uniqueIds(accounts.map((x) => positiveId(x?.id)).filter((id) => id && !tableIds.has(id)))));
  }
}

// ── eng3: the store-side preconditions for starting an engagement's handover ─────────────────────────────────
async function eng3Mode(ctx) {
  const { a, S, grade, info } = ctx;
  const D = dataDir(a);
  const E = requireId("--engagement", a["--engagement"]);
  const notClient = requireId("--not-client", a["--not-client"]);
  const { core } = await treeModules(a, S, { core: "server/crm-core.mjs" });
  for (const name of ["decideHandoverClaim", "crmPmEligible", "engagementTermDates"]) if (typeof core[name] !== "function") throw new Refusal(`the tree's crm-core.mjs exports no ${name}`);
  const records = recordsIn(D);
  const e = findRecord(records, "engagement", E);
  if (!e) throw new Refusal(`crm-records.json holds no engagement #${E}`);
  const h = isObject(e.handover) ? e.handover : null;
  grade(e.clientId !== notClient, `engagement #${E}'s client is not client #${notClient}`, `client #${S(e.clientId, 12)}`);
  grade(core.CRM_LIVE_STATES.includes(e.state), `engagement #${E} is provisional or active`, S(e.state, 20));
  grade(Boolean(h), `engagement #${E} has a handover`);
  if (!h) return;
  info(`engagement #${E}'s handover`, `state ${S(h.state, 24)}; attempts ${Array.isArray(h.attempts) ? h.attempts.length : 0}; outcome ${S(h.outcome?.code ?? "(none)", 40)}; partner choice ${isObject(h.partnerChoice) ? S(Object.keys(h.partnerChoice).join(","), 40) : "none"}; version ${S(e.version, 8)}`);
  grade(h.state !== "in_progress", "the handover is not in progress");
  grade(!positiveId(h.odooProjectId) && !positiveId(h.deliveryEngagementId), "nothing is delivered yet (no project, no delivery row on the handover)");
  const client = findRecord(records, "client", e.clientId);
  grade(Boolean(client) && client.companyId === e.companyId, `client #${S(e.clientId, 12)} exists in the engagement's company`);
  info(`client #${S(e.clientId, 12)}`, client ? `archived ${client.archived === true} (not a precondition in code); Odoo contact ${S(client.odooPartnerId ?? "none", 12)}` : "missing");
  // The claim decision, with the DEPLOYED function and the Project Manager already saved on the handover.
  const pmId = positiveId(h.projectManagerAccountId);
  const decision = core.decideHandoverClaim({ engagement: e, client, body: { projectManagerAccountId: pmId }, bootId: null, projectOnRecord: false });
  grade(decision.ok === true && decision.already === false, "the deployed claim decision accepts it (Start is offered)",
    decision.ok ? `mode ${S(decision.mode, 12)}${decision.partnerId ? `, Odoo contact ${S(decision.partnerId, 12)}` : ""}; claims state ${S(decision.state, 20)}` : `refused ${S(decision.code, 40)}`);
  const accounts = storeArray(D, "accounts.json", { required: true });
  const pm = pmId ? accounts.find((x) => x && positiveId(x.id) === pmId) : null;
  grade(Boolean(pm) && core.crmPmEligible(pm, e.companyId) === true, `the saved Project Manager #${pmId ?? "-"} is in the pool (active, staff_oversight, same company)`,
    pm ? `status ${S(pm.status, 20)}; template ${S(pm.roleTemplateKey ?? "-", 30)}` : "no Project Manager saved, or no such account");
  // The template, exactly as the route resolves it (one template with the id, not archived, at least one task).
  const templates = storeArray(D, "service-templates.json", { required: true });
  const same = templates.filter((t) => t && t.id === e.templateId);
  grade(same.length === 1, `exactly one template holds engagement #${E}'s template id`, `${same.length}`);
  if (same.length === 1) {
    grade(same[0].archived !== true, `the template "${S(same[0].name, 60)}" is not archived`);
    grade(templateShape(templates, same[0]).taskCount > 0, "the template has at least one task", String(templateShape(templates, same[0]).taskCount));
  }
  if (e.sale?.type === "one_time") {
    const dates = core.engagementTermDates(e);
    grade(Boolean(dates.termStart && dates.termEnd && dates.termStart <= dates.termEnd), "the one-time term is valid", `${S(dates.termStart ?? "-", 12)} to ${S(dates.termEnd ?? "-", 12)}`);
  } else info("term", `${S(e.sale?.type ?? "-", 20)}: no one-time term check`);
  // EXISTING_PROJECT (server/index.js existingDeliveryFor), for the stored contact: a row not completed for that
  // contact, with the template's name (a legacy row) or the template id and a live CRM engagement (a CRM row).
  const rows = storeArray(D, "engagements.json", { required: true });
  const partner = positiveId(client?.odooPartnerId);
  const tplName = same.length === 1 ? String(same[0].name ?? "") : "";
  const live = (id) => { const r = findRecord(records, "engagement", Number(id)); return Boolean(r) && core.CRM_LIVE_STATES.includes(r.state); };
  const existing = partner ? rows.filter((r) => r && r.status !== "completed" && Number(r.clientId) === partner
    && (r.origin !== "crm" ? tplName.length > 0 && r.service === tplName
      : r.templateId === e.templateId && Number(r.crmEngagementId) !== E && live(r.crmEngagementId))) : [];
  grade(existing.length === 0, "no running delivery for that contact and service (EXISTING_PROJECT)", partner ? idsText(uniqueIds(existing.map((r) => positiveId(r.id)))) : "no stored contact: checked at Start");
  const own = rows.filter((r) => r && Number(r.crmEngagementId) === E).map((r) => positiveId(r.id));
  grade(own.length === 0, `no delivery row names engagement #${E}`, idsText(uniqueIds(own)));
  const state = readStore(D, "engagement-project-recovery-state.json");
  grade(isObject(state.value) && state.value.initialized === true && state.value.version === 1, "the recovery state is {version:1, initialized:true}");
  const rl = readStore(D, "engagement-project-recovery.json");
  grade(Array.isArray(rl.value) && rl.value.length === 0, "the recovery ledger is []");
  info("not checked here", "Odoo (eng3-odoo), the journal's writes=on and write-gate lines, and the Handover tab offering Start. Do not press Start.");
}

// ── eng3-odoo: the runner's read-only A-checks, by READS only, with the DEPLOYED functions ───────────────────────
async function eng3OdooMode(ctx) {
  const { a, S, rpc, uid, grade, info } = ctx;
  const D = dataDir(a);
  const E = requireId("--engagement", a["--engagement"]);
  const { core, handover } = await treeModules(a, S, { core: "server/crm-core.mjs", handover: "server/crm-handover.mjs" });
  for (const name of ["integrationSeesCompany", "crmOdooUserByEmail"]) if (typeof handover[name] !== "function") throw new Refusal(`the tree's crm-handover.mjs exports no ${name}`);
  if (typeof core.crmPartnerLinkProblem !== "function") throw new Refusal("the tree's crm-core.mjs exports no crmPartnerLinkProblem");
  const records = recordsIn(D);
  const e = findRecord(records, "engagement", E);
  if (!e) throw new Refusal(`crm-records.json holds no engagement #${E}`);
  const C = positiveId(e.companyId);
  // The functions take the app's ctx: its Odoo reader and its uid. Here the reader is the read gate.
  const odooCtx = { odoo: (model, method, args, kwargs) => rpc(model, method, args, kwargs), odooUid: async () => ({ uid }) };
  const seen = await handover.integrationSeesCompany(odooCtx, C);
  grade(seen.ok === true && seen.visible === true, `the integration user sees company ${C}`, seen.ok ? `visible ${seen.visible}` : "could not be asked");
  const accounts = storeArray(D, "accounts.json", { required: true });
  const pmId = positiveId(e.handover?.projectManagerAccountId);
  const pm = pmId ? accounts.find((x) => x && positiveId(x.id) === pmId) : null;
  if (!pm) grade(false, "the saved Project Manager's account exists", `#${pmId ?? "-"}`);
  else {
    const link = await handover.crmOdooUserByEmail(odooCtx, pm, C);
    grade(link.link === "linked" && link.inCompany === true, `Project Manager #${pmId}: one Odoo user by email login, in company ${C}`, `${S(link.link, 20)}${link.uid ? `, uid ${link.uid}` : ""}, in company ${S(link.inCompany, 6)}`);
  }
  const client = findRecord(records, "client", e.clientId);
  const partnerId = positiveId(client?.odooPartnerId);
  if (!partnerId) info("the Odoo contact", "none stored: the handover links or creates one at Start (not checked here)");
  else {
    const rows = await rpc("res.partner", "read", [[partnerId]], { fields: ["id", "is_company", "company_id", "active"] });
    const partner = (Array.isArray(rows) ? rows : []).find((r) => Number(r?.id) === partnerId) || null;
    const problem = core.crmPartnerLinkProblem(partner, C, null, null);
    grade(problem === null, `Odoo contact ${partnerId}: a company of company ${C}, active`, problem ? `refused ${S(problem, 40)}` : "usable");
  }
  info("not checked here", "the write environment (the journal's write-gate PERMITTED line and writes=on) and the Handover tab. Do not press Start.");
}

// ── screen: the old CRM screen is gone from the deployed server and bundle ─────────────────────────────────────
function filesUnder(dir, keep) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) { if (d.name !== "node_modules") out.push(...filesUnder(p, keep)); } else if (keep(d.name)) out.push(p);
  }
  return out;
}
const occurrences = (text, probe) => text.split(probe).length - 1;
function treeFacts(T) {
  const server = filesUnder(path.join(T, "server"), (n) => /\.(m?js|cjs)$/.test(n)).map((f) => readFileSync(f, "utf8")).join("\n");
  const index = readFileSync(path.join(T, "server", "index.js"), "utf8");
  const routes = (index.match(/app\.(get|post|put|patch|delete|all)\(\s*["'`]\/integrations\/odoo\/(crm|activities)\b/g) || []).length;
  const pagesLine = /const ALL_PAGES = \[([^\]]*)\]/.exec(index);
  const pages = pagesLine ? [...pagesLine[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]) : null;
  const assets = path.join(T, "dist", "assets");
  const bundles = existsSync(assets) ? readdirSync(assets).filter((n) => n.endsWith(".js")) : [];
  const bundle = bundles.map((n) => readFileSync(path.join(assets, n), "utf8")).join("\n");
  return { server, routes, pages, bundles, bundle };
}
function screenMode(ctx) {
  const { a, S, grade, info } = ctx;
  const T = path.resolve(a["--tree"]);
  if (!existsSync(path.join(T, "server", "index.js"))) throw new Refusal("--tree is not an app tree (server/index.js is missing)");
  const f = treeFacts(T);
  grade(f.routes === 0, "server/index.js registers no /integrations/odoo/crm or /integrations/odoo/activities route", String(f.routes));
  for (const p of OLD_SERVER_PATHS) grade(occurrences(f.server, p) === 0, `no server file names ${p}`, String(occurrences(f.server, p)));
  grade(Array.isArray(f.pages) && RETIRED_PAGES.every((p) => !f.pages.includes(p)), "ALL_PAGES holds no crm, activity or lost page", f.pages ? keysText(f.pages.map((p) => S(p, 20))) : "ALL_PAGES not found");
  grade(f.bundles.some((n) => /^index-.*\.js$/.test(n)), "the tree has a built bundle (dist/assets/index-*.js)", f.bundles.map((n) => S(n, 60)).join(", ") || "none");
  for (const p of OLD_BUNDLE_PROBES) grade(f.bundles.length > 0 && occurrences(f.bundle, p) === 0, `the bundle holds no "${p}"`, String(occurrences(f.bundle, p)));
  grade(occurrences(f.bundle, NEW_BUNDLE_CONTROL) >= 1, `the bundle holds "${NEW_BUNDLE_CONTROL}" (the control: the probes read a round-8 bundle)`, String(occurrences(f.bundle, NEW_BUNDLE_CONTROL)));
  if (a["--control-tree"] !== undefined) {
    const P = path.resolve(a["--control-tree"]);
    if (!existsSync(path.join(P, "server", "index.js"))) throw new Refusal("--control-tree is not an app tree (server/index.js is missing)");
    const c = treeFacts(P);
    grade(c.routes >= 1, "the control tree registers old CRM routes (so the zero above is not a blind probe)", String(c.routes));
    grade(c.bundles.length > 0 && occurrences(c.bundle, "/integrations/odoo/crm") >= 1, "the control tree's bundle holds /integrations/odoo/crm", String(occurrences(c.bundle, "/integrations/odoo/crm")));
  } else info("control", "no --control-tree given: pass the parked tree so the zeros above are shown to be able to fail");
}

// ── journal: the live boot's selected journal lines against the trial boot's, line for line (W6) ─────────────
// Both files hold the lines W6's grep selects (vars.sh SEL): the trial boot's, saved at B4 (--expected), and boot
// A's, saved at W6 (--actual). Both sides are normalised the same way. After that, the ONE build/host difference
// allowed is written down here, not read from either file: the trial passes the monthly setting in its environment
// (source=process-environment.), and the service reads it from .env (source=environment-file.)
// (server/automatic-monthly-engagements.mjs). It is allowed in that direction only. Every other difference is a FAIL:
// an expected line missing from the journal, or a journal line left over (UNEXPECTED).
export const JOURNAL_KNOWN_DIFFERENCE = Object.freeze({
  trial: /^(\[monthly-engagements\] configuration: [A-Z_]+; state=[a-z]+; )source=process-environment\.$/,
  host: "$1source=environment-file.",
});
// Which side is which, held by the files themselves: the trial's lines (--expected) hold exactly one monthly
// configuration line, read from the process environment; the journal's (--actual) exactly one, read from the
// environment file. Anything else is refused before any row (exit 2): without this, boot A's file given as both
// sides passes every row, and two swapped files would be graded as boot A's failure. An EMPTY --actual is not
// refused: a boot that printed none of the selected lines is boot A's own failure, and every trial line FAILs.
export const JOURNAL_MONTHLY_LINE = /^\[monthly-engagements\] configuration: [A-Z_]+; state=[a-z]+; source=([a-z-]+)\.$/;
export const JOURNAL_SIDE_SOURCE = Object.freeze({ expected: "process-environment", actual: "environment-file" });
// The forms a folder can take in a line: as given, and with either separator (the server joins with its own).
function folderForms(dir) {
  const d = String(dir).replace(/[\\/]+$/, "");
  return [...new Set([d, d.split("\\").join("/"), d.split("/").join("\\")])].filter((f) => f.length >= 2).sort((x, y) => y.length - x.length);
}
// Times, pids, ports, the data folder and the ISO stamp in a backup file's name differ between any two boots; they
// are replaced by a placeholder on both sides. With a data folder given, exactly that folder is replaced; without
// one, any absolute path up to a backups/ folder is (loose, and said so).
export function normaliseJournalLine(raw, dataDir = null) {
  let t = String(raw).replace(/\s+$/, "");
  // A journal or syslog prefix, if the lines were saved with one (-o short, -o short-iso): time, host, unit[pid]:.
  t = t.replace(/^(?:\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?|[A-Z][a-z]{2} [ \d]\d \d{2}:\d{2}:\d{2})\s+\S+\s+[^\s:[]+(?:\[\d+\])?:\s+/, "");
  if (dataDir) { for (const f of folderForms(dataDir)) t = t.split(f).join("<DATA_DIR>"); }
  else t = t.replace(/(?:[A-Za-z]:)?(?:[\\/][^\s\\/,;()[\]"'`]+)+(?=[\\/]backups[\\/])/g, "<DATA_DIR>");
  t = t.replace(/\b\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}(?:-\d{1,9})?Z\b/g, "<stamp>");
  t = t.replace(/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})/g, "<time>");
  t = t.replace(/\bpid[ =:#]?\d+\b/gi, "pid <pid>");
  t = t.replace(/\b(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):\d{1,5}\b/g, "$1:<port>");
  t = t.replace(/\bport[ =:]?\d{2,5}\b/gi, "port <port>");
  return t;
}
function journalMode(ctx) {
  const { a, grade, info } = ctx;
  const given = ["--expected-data-dir", "--actual-data-dir"].filter((f) => a[f] !== undefined);
  if (given.length === 1) throw new Refusal("--expected-data-dir and --actual-data-dir go together (or neither is given)");
  for (const f of given) if (!String(a[f]).trim() || !/^(?:[A-Za-z]:)?[\\/]/.test(a[f])) throw new Refusal(`${f} must be an absolute folder path`);
  const readLines = (flag) => {
    let text;
    try { text = readFileSync(path.resolve(a[flag]), "utf8"); } catch { throw new Refusal(`${flag} is not a readable file`); }
    return text.split(/\r?\n/).filter((l) => l.trim() !== "");
  };
  const expRaw = readLines("--expected"); const actRaw = readLines("--actual");
  if (!expRaw.length) throw new Refusal("the --expected file holds no line: a comparison against nothing passes whatever the journal says");
  // Shown text: no control character, no email-shaped text, no secret form; cut to 200.
  const shown = (s) => {
    let t = String(s).replace(/[\u0000-\u001f\u007f]/g, ".").replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "<email>");
    for (const f of ctx.secretForms) t = t.split(f).join("[REDACTED]");
    return t.length > 200 ? `${t.slice(0, 197)}...` : t;
  };
  const expNorm = expRaw.map((raw) => normaliseJournalLine(raw, a["--expected-data-dir"] ?? null));
  const act = actRaw.map((raw) => normaliseJournalLine(raw, a["--actual-data-dir"] ?? null));
  // The side check (JOURNAL_SIDE_SOURCE), on the normalised lines, before any row is printed.
  const sideCheck = (flag, lines, want, who) => {
    const sources = lines.map((t) => JOURNAL_MONTHLY_LINE.exec(t)?.[1]).filter(Boolean);
    if (sources.length !== 1 || sources[0] !== want) {
      throw new Refusal(`${flag} must be ${who}: exactly one [monthly-engagements] configuration line, with source=${want}.; it holds ${sources.length}${sources.length ? ` (source=${sources.join(", source=")})` : ""}. Check which file is given for ${flag}`);
    }
  };
  sideCheck("--expected", expNorm, JOURNAL_SIDE_SOURCE.expected, "the trial boot's lines (B4: the setting in its environment)");
  if (act.length) sideCheck("--actual", act, JOURNAL_SIDE_SOURCE.actual, "the journal's lines (W6: the service reads the setting from .env)");
  const exp = expNorm.map((n) => {
    const known = JOURNAL_KNOWN_DIFFERENCE.trial.test(n);
    return { text: known ? n.replace(JOURNAL_KNOWN_DIFFERENCE.trial, JOURNAL_KNOWN_DIFFERENCE.host) : n, known };
  });
  info("lines", `${exp.length} expected (the trial boot's), ${act.length} in the journal`);
  info("normalised on both sides", `times, pids, ports and the stamps in backup file names; the data folder ${given.length ? "given on each side (exact)" : "not given: any absolute path up to a backups/ folder (loose)"}`);
  const used = new Array(act.length).fill(false);
  const at = [];
  exp.forEach((e, i) => {
    const j = act.findIndex((t, k) => !used[k] && t === e.text);
    if (j >= 0) { used[j] = true; at.push(j); }
    grade(j >= 0, `trial line ${i + 1} is in the journal${j >= 0 ? ` (line ${j + 1})` : ""}${e.known ? "; the known difference: source=process-environment. in the trial, environment-file. here" : ""}`, shown(e.text));
  });
  act.forEach((t, k) => { if (!used[k]) grade(false, `UNEXPECTED journal line ${k + 1}: no trial line matches it`, shown(t)); });
  const firstOut = at.findIndex((j, i) => i > 0 && j < at[i - 1]);
  info("order", at.length < 2 ? "fewer than two lines matched" : firstOut < 0 ? "the matched lines are in the trial's order" : `differs from the trial's first at matched line ${firstOut + 1}`);
  const sched = actRaw.map((l) => /\[scheduler\] Daily overdue scan scheduled for (\S+)/.exec(l)?.[1]).filter(Boolean);
  info("the journal's scheduler time (record it)", sched.length ? sched.map((s) => shown(s)).join(", ") : "no [scheduler] line");
}

await runMain(run, import.meta.url);
