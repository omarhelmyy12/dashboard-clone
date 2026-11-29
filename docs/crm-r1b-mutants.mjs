// NEW CRM, ROUND 1b — MUTATION GRADING of docs/crm-r1b-matrix.mjs and docs/crm-r1b-rendered.mjs.
//
// The runner is round 1a's (docs/crm-r1a-mutants.mjs), with its two fixes kept: edits ACCUMULATE per file, and a
// run that crashed or produced fewer rows than its baseline is INCONCLUSIVE, never "survived". Each mutant is one
// exact-text break of the shipped code, applied to a SCRATCH COPY (never the tree under test), with the matrix
// class(es) it must turn red written down here BEFORE the run. A mutant whose anchor is not found exactly
// `count` times aborts the run before a single harness is spent.
//
// Run: node docs/crm-r1b-mutants.mjs            Env: CRM_APP (default: this repo), CRM_MUTANTS=id,id (subset),
//      CRM_TMP (scratch parent), CRM_OUT_MUTANTS (write results as JSON)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(process.env.CRM_APP || path.join(HERE, ".."));
const COPY = fs.mkdtempSync(path.join(process.env.CRM_TMP || os.tmpdir(), "crm-r1b-mutants-"));
const PARTS = ["server", "shared", "src", "docs", "index.html", "package.json", "vite.config.js", "public"];

function copyApp() {
  for (const part of PARTS) {
    const from = path.join(APP, part);
    if (fs.existsSync(from)) fs.cpSync(from, path.join(COPY, part), { recursive: true });
  }
  fs.symlinkSync(path.join(APP, "node_modules"), path.join(COPY, "node_modules"), "junction");
}
const pristine = new Map();
function readPristine(rel) { if (!pristine.has(rel)) pristine.set(rel, fs.readFileSync(path.join(COPY, rel), "utf8")); return pristine.get(rel); }
function restoreAll() { for (const [rel, text] of pristine) fs.writeFileSync(path.join(COPY, rel), text); }

// Anchors are written with \n and matched against the file with its line endings normalised, then written back
// in the file's own style. Edits accumulate per file.
function applyMutant(m) {
  const working = new Map();
  for (const edit of m.edits) {
    const pristineText = readPristine(edit.file);
    const crlf = pristineText.includes("\r\n");
    const current = working.has(edit.file) ? working.get(edit.file).text : (crlf ? pristineText.replace(/\r\n/g, "\n") : pristineText);
    const found = current.split(edit.find).length - 1;
    const want = edit.count ?? 1;
    if (found !== want) throw new Error(`mutant ${m.id}: anchor found ${found}x in ${edit.file}, expected ${want}: ${JSON.stringify(edit.find.slice(0, 90))}`);
    working.set(edit.file, { text: current.split(edit.find).join(edit.replace), crlf });
  }
  for (const [file, { text, crlf }] of working) fs.writeFileSync(path.join(COPY, file), crlf ? text.replace(/\n/g, "\r\n") : text);
}

function runHarness(which, label) {
  const out = path.join(COPY, `.rows-${label}.json`);
  try { fs.rmSync(out, { force: true }); } catch {}
  const script = which === "rendered" ? "docs/crm-r1b-rendered.mjs" : "docs/crm-r1b-matrix.mjs";
  const env = { ...process.env, CRM_APP: COPY, CRM_OUT: out };
  const r = spawnSync(process.execPath, [path.join(COPY, script)], { cwd: COPY, env, encoding: "utf8", timeout: 1800000, maxBuffer: 256 * 1024 * 1024 });
  const stdout = `${r.stdout || ""}\n${r.stderr || ""}`;
  let rows = null;
  if (which === "matrix" && fs.existsSync(out)) {
    const parsed = JSON.parse(fs.readFileSync(out, "utf8"));
    rows = (Array.isArray(parsed) ? parsed : parsed.rows || []).map((row) => ({
      cls: String(row.cls ?? row.class ?? "").toUpperCase(), name: String(row.name ?? ""), ok: row.ok === true || row.pass === true }));
  } else if (which === "rendered") {
    // The rendered harness prints PASS/FAIL lines; its row "class" is the leading Pn token.
    rows = [...stdout.matchAll(/^(PASS|FAIL) (P\d+) (.*?):/gm)].map((mm) => ({ cls: mm[2], name: mm[3], ok: mm[1] === "PASS" }));
  }
  return { code: r.status, rows, tail: stdout.split("\n").slice(-6).join("\n") };
}

const S = (s) => s;
const IDX = "server/index.js"; const CORE = "server/crm-core.mjs"; const MONEY = "shared/crm-money.mjs";
const PIPE = "src/components/views/CrmPipeline.jsx"; const APPJSX = "src/App.jsx"; const POLICY = "docs/uid1620-expected-route-policy.mjs";
const MUTANTS = [
  // ── route 5, create ──
  { id: "create-client-company", harness: "matrix", predict: ["COMPANY", "ORDER", "CREATE"], edits: [{ file: IDX, find: S('  if (!client || client.companyId !== companyId) return { fail: ["CLIENT_INVALID"] };'), replace: '  if (!client) return { fail: ["CLIENT_INVALID"] };' }] },
  { id: "create-archived", harness: "matrix", predict: ["ORDER", "CREATE"], edits: [{ file: IDX, find: S('  if (client.archived) return { fail: ["CLIENT_ARCHIVED"] };\n'), replace: "" }] },
  { id: "create-source", harness: "matrix", predict: ["ORDER", "CREATE"], edits: [{ file: IDX, find: S('  if (!CRM_SOURCE_KEYS.has(b.source)) return { fail: ["FIELD_INVALID"] };\n'), replace: "" }] },
  { id: "create-services-max", harness: "matrix", predict: ["ORDER", "CREATE"], edits: [{ file: IDX, find: S("b.services.length < 1 || b.services.length > CRM_SERVICES_MAX)"), replace: "b.services.length < 1)" }] },
  { id: "create-not-ready", harness: "matrix", predict: ["ORDER", "CREATE", "SERVICES"], edits: [{ file: IDX, find: S('    if (!crmTemplateReady(t)) return { fail: ["SERVICE_NOT_READY", { index }] };\n'), replace: "" }] },
  { id: "create-duplicated", harness: "matrix", predict: ["ORDER", "CREATE"], edits: [{ file: IDX, find: S('    if (seen.has(t.id)) return { fail: ["SERVICE_DUPLICATED", { index }] };\n'), replace: "" }] },
  { id: "create-open-duplicate", harness: "matrix", predict: ["ORDER", "CREATE", "RACE"], edits: [{ file: IDX, find: S('    if (open) return { fail: ["OPEN_OPPORTUNITY_EXISTS", { index, opportunityId: open.id }] };\n'), replace: "" }] },
  { id: "create-no-recheck", harness: "matrix", predict: ["RACE"], edits: [{ file: IDX, find: S("  const checked = crmCheckCreate(b, companyId);"), replace: "  const checked = first;" }] },
  { id: "dubai-default", harness: "matrix", predict: ["CREATE"], edits: [{ file: IDX, find: S('(client.dubai ? "AED" : "EGP")'), replace: '"EGP"' }] },
  { id: "audit-record-id", harness: "matrix", predict: ["CREATE", "AUDIT"], edits: [{ file: IDX, find: S("    facts: { recordId: ids[ids.length - 1], recordIds: ids"), replace: "    facts: { recordId: ids[0], recordIds: ids" }] },
  // ── §1.6, the starting stage ──
  { id: "existing-delivery-row", harness: "matrix", predict: ["EXISTING"], edits: [{ file: IDX, find: S("  if (engagements.some((e) => Number(e?.clientId) === partnerId)) return { ok: true, existing: true };\n"), replace: "" }] },
  { id: "existing-odoo-project", harness: "matrix", predict: ["EXISTING"], edits: [{ file: IDX, find: S("    return { ok: true, existing: Array.isArray(rows) && rows.length > 0 };"), replace: "    return { ok: true, existing: false };" }] },
  { id: "existing-odoo-down-open", harness: "matrix", predict: ["EXISTING"], edits: [{ file: IDX, find: S('  if (!existing.ok) return crmFail(res, 503, "ODOO_UNAVAILABLE");\n'), replace: "" }] },
  // ── the id routes (6-9) ──
  { id: "idroute-company", harness: "matrix", predict: ["COMPANY", "IDROUTE"], edits: [{ file: IDX, find: S('  if (!record || (!isAdmin && !sameCompany(req.account, record.companyId))) { crmFail(res, 404, "NOT_FOUND"); return null; }'), replace: '  if (!record) { crmFail(res, 404, "NOT_FOUND"); return null; }' }] },
  { id: "idroute-version", harness: "matrix", predict: ["IDROUTE", "ORDER"], edits: [{ file: IDX, find: S('  if (b.version !== record.version) { crmFail(res, 409, "VERSION_CONFLICT", { currentVersion: record.version }); return null; }\n'), replace: "" }] },
  { id: "patch-locked", harness: "matrix", predict: ["PATCH", "ORDER"], edits: [{ file: IDX, find: S('  if (CRM_OPPORTUNITY_LOCKED_FIELDS.some((field) => crmHas(b, field))) return crmFail(res, 400, "FIELD_NOT_EDITABLE");\n'), replace: "" }] },
  { id: "patch-term-not-won", harness: "matrix", predict: ["PATCH", "TERM", "ORDER"], edits: [{ file: IDX, find: S('  if (crmHas(b, "term") && record.stage !== "won") return crmFail(res, 400, "TERM_NOT_EDITABLE");\n'), replace: "" }] },
  { id: "stage-locked", harness: "matrix", predict: ["STAGE", "ORDER"], edits: [{ file: CORE, find: S('  if (stage === "won") return { ok: false, code: "STAGE_LOCKED" };\n'), replace: "" }] },
  { id: "stage-term", harness: "matrix", predict: ["STAGE", "TERM", "ORDER"], edits: [{ file: CORE, find: S("    const checked = validateTerm(type, term);\n    if (!checked.ok) return checked;\n    return { ok: true, value: { stage: to, term: checked.value } };"), replace: "    return { ok: true, value: { stage: to, term: term ?? null } };" }] },
  { id: "term-months-cap", harness: "matrix", predict: ["TERM"], edits: [{ file: CORE, find: S("term.months >= 1 && term.months <= 120"), replace: "term.months >= 1" }] },
  { id: "lost-other-note", harness: "matrix", predict: ["LOST", "NOTE", "ORDER"], edits: [{ file: IDX, find: S('  if (b.reasonKey === "other") {\n    const checked = validateNote(b.note);\n    if (!checked.ok) return crmFail(res, 400, checked.code);\n    note = checked.value;\n  } else if'), replace: '  if (false) {\n  } else if' }] },
  { id: "note-length", harness: "matrix", predict: ["NOTE", "LOST", "REOPEN"], edits: [{ file: CORE, find: S("export const CRM_NOTE_MAX = 512;"), replace: "export const CRM_NOTE_MAX = 5120;" }] },
  { id: "reopen-duplicate", harness: "matrix", predict: ["REOPEN", "ORDER"], edits: [{ file: IDX, find: S('  if (open) return crmRefuse(res, "OPEN_OPPORTUNITY_EXISTS", { opportunityId: open.id });\n'), replace: "" }] },
  { id: "reopen-archived", harness: "matrix", predict: ["REOPEN", "ORDER"], edits: [{ file: IDX, find: S('  if (!client || client.archived) return crmFail(res, 400, "CLIENT_ARCHIVED");\n'), replace: "" }] },
  // ── the rate and the settings store ──
  { id: "rate-admin-only", harness: "matrix", predict: ["RATE", "GATE"], edits: [{ file: IDX, find: S('app.put("/integrations/crm/exchange-rate", (req, res) => {\n  if (settingsAdministratorOnly(req, res)) return;\n'), replace: 'app.put("/integrations/crm/exchange-rate", (req, res) => {\n' }] },
  { id: "rate-date", harness: "matrix", predict: ["RATE"], edits: [{ file: IDX, find: S('    if (!isCalendarDate(b.asOf) || b.asOf > latest) return crmFail(res, 400, "DATE_INVALID");\n'), replace: "" }] },
  { id: "settings-malformed-open", harness: "matrix", predict: ["SETTINGS-STORE"], edits: [{ file: IDX, find: S("  if (bad) {\n    const backup = backupStoreFile(CRM_SETTINGS_PATH, \"malformed\");"), replace: "  if (false) {\n    const backup = backupStoreFile(CRM_SETTINGS_PATH, \"malformed\");" }] },
  // ── templates ──
  { id: "template-ids-unchecked", harness: "matrix", predict: ["TEMPLATE-ID"], edits: [{ file: IDX, find: S("  if (!writeStoreFile(SERVICE_TEMPLATES_PATH, projectTemplates, { atomic: true })) {\n    for (const t of missing) delete t.id;"), replace: "  if (!writeStoreFile(SERVICE_TEMPLATES_PATH, projectTemplates, { atomic: true }) && false) {\n    for (const t of missing) delete t.id;" }] },
  { id: "template-ids-no-backup", harness: "matrix", predict: ["TEMPLATE-ID"], edits: [{ file: IDX, find: S('  const backup = backupStoreFile(SERVICE_TEMPLATES_PATH, "template-ids");'), replace: '  const backup = { ok: true, path: null, reason: "" };' }] },
  { id: "template-delete-in-use", harness: "matrix", predict: ["TEMPLATE-ID"], edits: [{ file: IDX, find: S('    if (isTemplateId(linkedId) && crmRecords.some((r) => r.kind === "opportunity" && r.templateId === linkedId)) {'), replace: "    if (false) {" }] },
  { id: "template-crm-admin-only", harness: "matrix", predict: ["TEMPLATE-CRM", "GATE"], edits: [{ file: IDX, find: S('app.patch("/integrations/crm/services/:templateId", (req, res) => {\n  if (settingsAdministratorOnly(req, res)) return;\n'), replace: 'app.patch("/integrations/crm/services/:templateId", (req, res) => {\n' }] },
  { id: "services-archived-ready", harness: "matrix", predict: ["SERVICES", "CREATE", "ORDER"], edits: [{ file: IDX, find: S("  return Boolean(t) && !t.archived && fields.family !== null && fields.suggestedType !== null;"), replace: "  return Boolean(t) && fields.family !== null && fields.suggestedType !== null;" }] },
  { id: "template-id-post", harness: "matrix", predict: ["TEMPLATE-ID"], edits: [{ file: IDX, find: S("  const svc = { id: newTemplateId(), name, stages, builtin: false, archived: false };"), replace: "  const svc = { name, stages, builtin: false, archived: false };" }] },
  // ── store shape ──
  { id: "store-cross-company", harness: "matrix", predict: ["STORE", "MALFORMED"], edits: [{ file: CORE, find: S("    if (clientCompany.get(o.clientId) !== o.companyId) return"), replace: "    if (false) return" }] },
  { id: "store-term-shape", harness: "matrix", predict: ["STORE", "MALFORMED"], edits: [{ file: CORE, find: S('  if (r.stage === "won" ? !validateTerm(r.sale.type, r.term).ok : r.term !== null) return "has a term that does not match its stage and type";\n'), replace: "" }] },
  // ── reads, notifications, declarations ──
  { id: "notify-rollout", harness: "matrix", predict: ["NOTIFY"], edits: [{ file: IDX, find: S('function crmNotifyNewOpportunities(req, client, records) {\n  if (CRM_ROLLOUT !== "all") return "suppressed";\n'), replace: "function crmNotifyNewOpportunities(req, client, records) {\n" }] },
  { id: "lookup-archived", harness: "matrix", predict: ["READ"], edits: [{ file: IDX, find: S("    .filter((r) => !r.archived && ((key && r.nameKey.includes(key)) || r.name.toLowerCase().includes(lower)))"), replace: "    .filter((r) => ((key && r.nameKey.includes(key)) || r.name.toLowerCase().includes(lower)))" }] },
  { id: "stalled-threshold", harness: "matrix", predict: ["READ", "DAYS"], edits: [{ file: IDX, find: S("stalled: !o.lost && days > CRM_STALL_DAYS,"), replace: "stalled: !o.lost && days >= CRM_STALL_DAYS - 1," }] },
  { id: "include-lost", harness: "matrix", predict: ["READ"], edits: [{ file: IDX, find: S('    .filter((r) => r.kind === "opportunity" && r.companyId === company.companyId && (includeLost || r.lost === null))'), replace: '    .filter((r) => r.kind === "opportunity" && r.companyId === company.companyId)' }] },
  { id: "declared-capability", harness: "matrix", predict: ["SWITCH", "GATE", "CENSUS"], edits: [{ file: IDX, find: S('  ["POST /integrations/crm/opportunities", capabilityAuthority("crmPipeline", CRM_ERRORS.CAPABILITY_DISABLED)],'), replace: '  ["POST /integrations/crm/opportunities", capabilityAuthority("crmFull", CRM_ERRORS.CAPABILITY_DISABLED)],' }] },
  { id: "staff-read", harness: "matrix", predict: ["READ", "SWITCH", "CENSUS", "GATE"], edits: [{ file: IDX, find: S("|client-handlers|opportunities|services|exchange-rate)$/ },"), replace: "|client-handlers)$/ }," }] },
  { id: "policy-oracle", harness: "matrix", predict: ["CENSUS"], edits: [{ file: POLICY, find: S('  capability("POST /integrations/crm/opportunities", "crmPipeline"),\n'), replace: "" }] },
  // ── money ──
  { id: "money-rounding", harness: "matrix", predict: ["MONEY"], edits: [{ file: MONEY, find: S("(a * r + 5000n) / 10000n"), replace: "(a * r) / 10000n" }] },
  { id: "money-quarter", harness: "matrix", predict: ["MONEY", "READ"], edits: [{ file: MONEY, find: S("per_quarter: 4,"), replace: "per_quarter: 3," }] },
  { id: "rate-scaled", harness: "matrix", predict: ["RATE", "MONEY", "SETTINGS-STORE"], edits: [{ file: CORE, find: S('  const scaled = whole * 10000 + Number((decimals || "").padEnd(4, "0") || 0);'), replace: '  const scaled = whole * 10000 + Number(decimals || 0);' }] },
  // ── the verification-pass fixes (22 Sep) ──
  { id: "notify-eligibility", harness: "matrix", predict: ["NOTIFY"], edits: [{ file: IDX, find: S("  const handler = crmEligibleHandler(Number(client.clientHandlerAccountId), client.companyId);\n  if (!handler) {"), replace: "  const handler = accounts.find((row) => Number(row.id) === Number(client.clientHandlerAccountId) && row.status === \"active\") || null;\n  if (!handler) {" }] },
  { id: "boot-line-duplicates", harness: "matrix", predict: ["TEMPLATE-ID"], edits: [{ file: IDX, find: S("(`[crm] service templates: ${line}${duplicates()}`);"), replace: "(`[crm] service templates: ${line}`);" }] },
  { id: "money-exact", harness: "matrix", predict: ["MONEY"], edits: [{ file: MONEY, find: S("const exact = (big) => (big <= MAX_SAFE ? Number(big) : big.toString());"), replace: "const exact = (big) => Number(big);" }] },
  { id: "sequence-evidence", harness: "matrix", predict: ["SEQUENCE"], edits: [{ file: IDX, find: S('  const crmAudit = auditLog.filter((entry) => entry?.category === "crm" && Number(entry?.facts?.recordId) > 0);'), replace: '  const crmAudit = auditLog.filter((entry) => entry?.category === "crm");' }] },
  { id: "template-save-atomic", harness: "matrix", predict: ["TEMPLATE-ID", "TEMPLATE-CRM"], edits: [{ file: IDX, find: S("  return writeStoreFile(SERVICE_TEMPLATES_PATH, data, { atomic: true });"), replace: "  return writeStoreFile(SERVICE_TEMPLATES_PATH, data);" }] },
  { id: "view-delete-refusal", harness: "rendered", predict: ["P13"], edits: [{ file: APPJSX, find: S('      if (!r.ok) { const d = await r.json().catch(() => ({})); setSvcError(d.error || "The service could not be deleted."); return; }\n'), replace: "" }] },
  { id: "view-settings-reload", harness: "rendered", predict: ["P14"], edits: [{ file: "src/components/views/CrmSettingsSection.jsx", find: S("  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [templatesKey]);"), replace: "  useEffect(() => { if (!state.loaded && !state.loading) load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);" }] },
  // ── the page ──
  { id: "view-dubai-default", harness: "rendered", predict: ["P4"], edits: [{ file: PIPE, find: S("  const defaultCurrency = (client) => (client && client.dubai ? aed : egp);"), replace: "  const defaultCurrency = () => egp;" }] },
  { id: "view-lead-local-state", harness: "rendered", predict: ["P10"], edits: [{ file: PIPE, find: S("  const pipe = hub.pipe || {};\n  const setPipe = (patch) => update((prev) =>"), replace: "  const [localPipe, setLocalPipe] = React.useState(hub.pipe || {});\n  const pipe = localPipe;\n  const setPipe = (patch) => setLocalPipe((prev) => ({ ...prev, ...(typeof patch === \"function\" ? patch(prev) : patch) }));\n  const unusedSetPipe = (patch) => update((prev) =>" }] },
  { id: "view-totals-rate-note", harness: "rendered", predict: ["P5", "P6", "P7"], edits: [{ file: PIPE, find: S("        <em className=\"crm2-money-note\">{L.totalIncludesAed(number(t.aed), t.rate, t.asOf)}</em>\n"), replace: "" }] },
];

copyApp();
const pick = process.env.CRM_MUTANTS ? new Set(process.env.CRM_MUTANTS.split(",")) : null;
const selected = MUTANTS.filter((m) => !pick || pick.has(m.id));
for (const m of selected) { applyMutant(m); restoreAll(); }
console.log(`anchors: ${selected.length}/${selected.length} mutants apply exactly as written`);
if (process.env.CRM_ANCHORS_ONLY === "1") { fs.rmSync(COPY, { recursive: true, force: true }); process.exit(0); }

const baselines = {};
for (const which of [...new Set(selected.map((m) => m.harness))]) {
  const base = runHarness(which, `baseline-${which}`);
  const red = (base.rows || []).filter((r) => !r.ok);
  console.log(`baseline ${which}: exit ${base.code}, rows ${base.rows?.length ?? "none"}, red ${red.length}`);
  if (base.code !== 0 || !base.rows?.length || red.length) { console.error(`BASELINE NOT GREEN (${which}) — nothing below would mean anything.\n${base.tail}`); process.exit(2); }
  baselines[which] = base;
}

const results = [];
for (const m of selected) {
  restoreAll(); applyMutant(m);
  const run = runHarness(m.harness, m.id);
  restoreAll();
  const red = (run.rows || []).filter((r) => !r.ok);
  const predictedRed = red.filter((r) => m.predict.includes(r.cls));
  const inconclusive = ![0, 1].includes(run.code) || (run.rows || []).length < baselines[m.harness].rows.length;
  const killed = !inconclusive && predictedRed.length > 0;
  results.push({ id: m.id, harness: m.harness, killed, inconclusive, predicted: m.predict, redClasses: [...new Set(red.map((r) => r.cls))], red: red.length, predictedRed: predictedRed.length, exit: run.code });
  console.log(`${inconclusive ? "INCONCL." : killed ? "KILLED  " : red.length ? "OUTSIDE " : "SURVIVED"} ${m.id.padEnd(26)} predicted=${m.predict.join("/")} red=${red.length} classes=${[...new Set(red.map((r) => r.cls))].join(",") || "-"}${killed ? "" : `\n${run.tail}`}`);
}
fs.rmSync(COPY, { recursive: true, force: true });
const inconclusive = results.filter((r) => r.inconclusive);
const outside = results.filter((r) => !r.killed && !r.inconclusive && r.red > 0);
const survived = results.filter((r) => !r.killed && !r.inconclusive && r.red === 0);
console.log(`\nMUTANTS ${results.length} KILLED-ON-PREDICTION ${results.filter((r) => r.killed).length} DETECTED-OUTSIDE-PREDICTION ${outside.length} SURVIVED ${survived.length} INCONCLUSIVE ${inconclusive.length}`);
if (process.env.CRM_OUT_MUTANTS) fs.writeFileSync(process.env.CRM_OUT_MUTANTS, JSON.stringify(results, null, 1));
process.exit(inconclusive.length ? 2 : survived.length || outside.length ? 1 : 0);
