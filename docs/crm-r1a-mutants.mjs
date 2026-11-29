// NEW CRM, ROUND 1a — MUTATION GRADING of docs/crm-r1a-matrix.mjs, docs/crm-r1a-rendered.mjs and (the second fix
// round, §12.1) docs/crm-r1a-q97.mjs.
//
// Each mutant is one exact-text break of the shipped code. It must turn red at least one row of a
// PREDICTED class (written down here, before the run), or it survives. A mutant whose anchor text is not
// found exactly `count` times aborts the run: a mutant that silently fails to apply grades nothing (a
// refactor drops mutants silently).
//
// ISOLATION. Mutants are applied to a SCRATCH COPY of the app, never to the tree under test, so a killed run
// cannot leave the tree mutated. node_modules is a junction. The baseline (unmutated copy) must be all green
// first, or nothing below means anything.
//
// Run: node docs/crm-r1a-mutants.mjs            Env: CRM_APP (default: this repo), CRM_MUTANTS=id,id (subset),
//      CRM_ANCHORS_ONLY=1 (check that every anchor applies, then stop)
//
// TWO ANCHORS MOVED WITH THE ROLE SPLIT (2026-09-24), predictions written before their first run:
//   q97-position-grant  the survival line now reads CRM_POSITION_KEYS.includes(key) (it read NEW_CRM until rounds
//                       2-3; the old anchor was found 0 times and the mutant could not apply). Deleting it turns CAPS
//                       red in docs/crm-r1a-q97.mjs: the stamped-row cases and phase C's Sr. Executive row.
//   q97-roles-note      the Roles editor now shows one of two notes (fix M7). The mutant drops the position guard, so
//                       the legacy note shows on every row, as before the fix. It turns R7 red in
//                       docs/crm-r1a-rendered.mjs: the position-row note row.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(process.env.CRM_APP || path.join(HERE, ".."));
const BS = "\\";
const COPY = fs.mkdtempSync(path.join(process.env.CRM_TMP || os.tmpdir(), "crm-r1a-mutants-"));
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

// Line endings differ by file (CRLF in most of the repo). Anchors are written with \n and matched against
// the file with its endings normalised, then written back in the file's own style.
function applyMutant(m) {
  // Edits ACCUMULATE per file: an earlier draft re-read the pristine text for every edit, so a mutant with
  // two edits to one file applied only the second (measured: view-race-guard and dup-exact graded half a
  // mutant, and the first "survived" for that reason, not because its row was weak).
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
  const script = which === "rendered" ? "docs/crm-r1a-rendered.mjs" : which === "q97" ? "docs/crm-r1a-q97.mjs" : "docs/crm-r1a-matrix.mjs";
  const env = { ...process.env, CRM_APP: COPY, CRM_OUT: out, CRM_API_PORT: process.env.CRM_MUT_API_PORT || "5281", CRM_MOCK_PORT: process.env.CRM_MUT_MOCK_PORT || "5282" };
  const r = spawnSync(process.execPath, [path.join(COPY, script)], { cwd: COPY, env, encoding: "utf8", timeout: 900000, maxBuffer: 64 * 1024 * 1024 });
  const stdout = `${r.stdout || ""}\n${r.stderr || ""}`;
  let rows = null;
  if ((which === "matrix" || which === "q97") && fs.existsSync(out)) {
    const parsed = JSON.parse(fs.readFileSync(out, "utf8"));
    rows = (Array.isArray(parsed) ? parsed : parsed.rows || []).map((row) => ({
      cls: String(row.cls ?? row.class ?? row.klass ?? "").toUpperCase(), name: String(row.name ?? row.label ?? ""), ok: row.ok === true || row.pass === true }));
  } else {
    // The rendered harness prints PASS/FAIL lines; its row "class" is the leading Rn token.
    rows = [...stdout.matchAll(/^(PASS|FAIL) (R\d+) (.*?):/gm)].map((mm) => ({ cls: mm[2], name: mm[3], ok: mm[1] === "PASS" }));
  }
  const lines = stdout.split("\n");
  const tail = process.env.CRM_MUT_VERBOSE ? lines.filter((l) => /hop|R2|COULD|Error/.test(l)).join("\n") : lines.slice(-6).join("\n");
  return { code: r.status, rows, tail };
}

const S = (s) => s; // anchors are literal text
const IDX = "server/index.js"; const CORE = "server/crm-core.mjs"; const MODEL = "shared/company-role-model.mjs";
const VIEW = "src/components/views/CrmHubView.jsx"; const POLICY = "docs/uid1620-expected-route-policy.mjs";
const MUTANTS = [
  { id: "rollout-gate", harness: "matrix", predict: ["ROLLOUT"], edits: [{ file: IDX, find: S('  if (!crmReleasedFor(req.account)) { crmFail(res, 403, "CRM_NOT_RELEASED"); return; }\n'), replace: "" }] },
  { id: "caps-filter", harness: "matrix", predict: ["PAGE"], edits: [{ file: IDX, find: S("resolvedCapabilities: crmVisibleCapabilities(a, resolveCapabilities(a, roles)),"), replace: "resolvedCapabilities: resolveCapabilities(a, roles)," }] },
  { id: "caps-filter-ui", harness: "rendered", predict: ["R5"], edits: [{ file: IDX, find: S("resolvedCapabilities: crmVisibleCapabilities(a, resolveCapabilities(a, roles)),"), replace: "resolvedCapabilities: resolveCapabilities(a, roles)," }] },
  { id: "gate-capability", harness: "matrix", predict: ["ROLLOUT"], edits: [{ file: IDX, find: S('  if (!crmHoldsAny(req.account)) { crmFail(res, 403, "CAPABILITY_DISABLED"); return; }\n'), replace: "" }] },
  { id: "store-gate", harness: "matrix", predict: ["MALFORMED", "SEQUENCE"], edits: [{ file: IDX, find: S("  if (crmUnavailable) { res.status(503).json({ code: crmUnavailable.code, error: crmUnavailable.error }); return; }\n"), replace: "" }] },
  { id: "patch-company", harness: "matrix", predict: ["COMPANY"], edits: [{ file: IDX, find: S('if (!record || (!isAdmin && !sameCompany(req.account, record.companyId))) return crmFail(res, 404, "NOT_FOUND");'), replace: 'if (!record) return crmFail(res, 404, "NOT_FOUND");' }] },
  { id: "list-scope", harness: "matrix", predict: ["COMPANY", "DUP", "NEAR"], edits: [{ file: IDX, find: S('const crmClientsOf = (companyId) => crmRecords.filter((r) => r.kind === "client" && r.companyId === companyId);'), replace: 'const crmClientsOf = (companyId) => crmRecords.filter((r) => r.kind === "client");' }] },
  { id: "company-mismatch", harness: "matrix", predict: ["COMPANY"], edits: [{ file: CORE, find: S('  if (named !== null && named !== own) return { ok: false, status: 403, code: "COMPANY_MISMATCH" };\n'), replace: "" }] },
  { id: "no-company", harness: "matrix", predict: ["COMPANY", "CAPS"], edits: [{ file: CORE, find: S('  if (!Number.isSafeInteger(own) || own <= 0) return { ok: false, status: 403, code: "NO_COMPANY" };\n'), replace: "" }] },
  { id: "admin-pair", harness: "matrix", predict: ["COMPANY"], edits: [{ file: CORE, find: S('    if (!pair.includes(named)) return { ok: false, status: 400, code: "COMPANY_UNKNOWN" };\n'), replace: "" }] },
  { id: "dup-exact", harness: "matrix", predict: ["DUP"], edits: [
    { file: IDX, find: S('  const earlyDuplicate = crmClientMatches(companyId, key).find((m) => m.match === "exact");'), replace: "  const earlyDuplicate = null;" },
    { file: IDX, find: S('  const duplicate = matches.find((m) => m.match === "exact");\n  if (duplicate) return crmFail(res, 409, "DUPLICATE_CLIENT", { existingClientId: duplicate.id });\n  if (partnerId !== null) {'), replace: "  const duplicate = null;\n  if (partnerId !== null) {" }] },
  { id: "near-post", harness: "matrix", predict: ["NEAR", "DUP", "ODOO"], edits: [{ file: IDX, find: S('  if (near.length && b.confirmNear !== true) return crmFail(res, 409, "NEAR_MATCH", { candidates: near });\n  if (!crmSessionNamed(req)) return crmFail(res, 403, "SESSION_ACTOR_REQUIRED");\n  const id = crmAllocateId();'), replace: '  if (!crmSessionNamed(req)) return crmFail(res, 403, "SESSION_ACTOR_REQUIRED");\n  const id = crmAllocateId();' }] },
  { id: "partner-company", harness: "matrix", predict: ["ODOO"], edits: [{ file: IDX, find: S("      || !Array.isArray(partner.company_id) || Number(partner.company_id[0]) !== companyId || firm.has(b.odooPartnerId)) {"), replace: "      || firm.has(b.odooPartnerId)) {" }] },
  { id: "partner-firm", harness: "matrix", predict: ["ODOO"], edits: [{ file: IDX, find: S("      || !Array.isArray(partner.company_id) || Number(partner.company_id[0]) !== companyId || firm.has(b.odooPartnerId)) {"), replace: "      || !Array.isArray(partner.company_id) || Number(partner.company_id[0]) !== companyId) {" }] },
  { id: "partner-linked", harness: "matrix", predict: ["ODOO"], edits: [{ file: IDX, find: S('    if (linked) return crmFail(res, 409, "PARTNER_ALREADY_LINKED", { existingClientId: linked.id });\n'), replace: "" }] },
  { id: "odoo-exists", harness: "matrix", predict: ["ODOO"], edits: [{ file: IDX, find: S('    if (exact.length) return crmFail(res, 409, "ODOO_CLIENT_EXISTS", { partners: exact.map((p) => ({ id: p.id, name: p.name })) });\n'), replace: "" }] },
  { id: "odoo-down-open", harness: "matrix", predict: ["ODOO"], edits: [{ file: IDX, find: S('    if (!odoo.available) return crmFail(res, 503, "ODOO_UNAVAILABLE");\n'), replace: "" }] },
  { id: "handler-company", harness: "matrix", predict: ["HANDLER"], edits: [{ file: IDX, find: S("  if (!sameCompany(account, companyId) || !crmHoldsAny(account)) return null;"), replace: "  if (!crmHoldsAny(account)) return null;" }] },
  { id: "handler-status", harness: "matrix", predict: ["HANDLER"], edits: [{ file: IDX, find: S('  if (!account || account.status !== "active" || account.roleKey === "client") return null;'), replace: '  if (!account || account.roleKey === "client") return null;' }] },
  { id: "handler-capability", harness: "matrix", predict: ["HANDLER"], edits: [{ file: IDX, find: S("  if (!sameCompany(account, companyId) || !crmHoldsAny(account)) return null;"), replace: "  if (!sameCompany(account, companyId)) return null;" }] },
  { id: "version", harness: "matrix", predict: ["VERSION"], edits: [{ file: IDX, find: S('  if (b.version !== record.version) return crmFail(res, 409, "VERSION_CONFLICT", { currentVersion: record.version });\n'), replace: "" }] },
  { id: "sequence-max", harness: "matrix", predict: ["SEQUENCE"], edits: [{ file: IDX, find: S("  const next = crmHighWater + 1;"), replace: "  const next = crmRecords.reduce((m, r) => Math.max(m, r.id), 0) + 1;" }] },
  { id: "malformed-open", harness: "matrix", predict: ["MALFORMED"], edits: [{ file: IDX, find: S("    if (bad) {\n      // Q35:"), replace: "    if (false) {\n      // Q35:" }] },
  { id: "backup-missing", harness: "matrix", predict: ["MALFORMED"], edits: [{ file: IDX, find: S('      const backup = backupStoreFile(CRM_RECORDS_PATH, "malformed");'), replace: '      const backup = { ok: false, path: null, reason: "mutant" };' }] },
  { id: "sequence-open", harness: "matrix", predict: ["SEQUENCE"], edits: [{ file: CORE, find: S('    return { ok: false, code: "CRM_SEQUENCE_UNAVAILABLE", reason: "crm-sequence.json is missing or malformed while CRM records exist" };'), replace: "    return { ok: true, highWater: floor, write: true };" }] },
  { id: "audit-bypass", harness: "matrix", predict: ["AUDIT"], edits: [{ file: IDX, find: S('  return localMutationWithAudit(req, { storePath: CRM_RECORDS_PATH, nextValue: () => crmRecords, apply, restore,\n    category: "crm", message, facts });'), replace: "  apply(); return writeStoreFile(CRM_RECORDS_PATH, crmRecords, { atomic: true });" }] },
  // Anchored on its function since round 1b: crmNotifyNewOpportunities carries the same guard line.
  { id: "notify-suppression", harness: "matrix", predict: ["NOTIFY"], edits: [{ file: IDX, find: S('function crmNotifyHandler(req, record, handler) {\n  if (CRM_ROLLOUT !== "all") return "suppressed";\n'), replace: "function crmNotifyHandler(req, record, handler) {\n" }] },
  // Anchored on the line before it since round 1b, whose notification repeats this guard.
  { id: "notify-self", harness: "matrix", predict: ["NOTIFY"], edits: [{ file: IDX, find: S('return "suppressed";\n  if (Number(handler.id) === Number(req.account?.id)) return "self";\n'), replace: 'return "suppressed";\n' }] },
  { id: "dash-normalise", harness: "matrix", predict: ["POSITION"], edits: [{ file: MODEL, find: S(`    .replace(/[${BS}u2010-${BS}u2015${BS}u2212]/g, "-")\n`), replace: "" }] },
  { id: "declared-capability", harness: "matrix", predict: ["SWITCH"], edits: [{ file: IDX, find: S('  ["POST /integrations/crm/clients", capabilityAuthority("crmPipeline", CRM_ERRORS.CAPABILITY_DISABLED)],'), replace: '  ["POST /integrations/crm/clients", capabilityAuthority("crmFull", CRM_ERRORS.CAPABILITY_DISABLED)],' }] },
  { id: "list-capability", harness: "matrix", predict: ["SWITCH"], edits: [{ file: IDX, find: S('app.get("/integrations/crm/clients", (req, res) => {\n  if (!accountCan(req.account, "crmFull")) return crmFail(res, 403, "CAPABILITY_DISABLED");'), replace: 'app.get("/integrations/crm/clients", (req, res) => {\n  if (!accountCan(req.account, "crmPipeline")) return crmFail(res, 403, "CAPABILITY_DISABLED");' }] },
  // Anchor updated in the second fix round: validateClientName now returns the refusal's code (§12.1.1).
  { id: "name-control", harness: "matrix", predict: ["VALID"], edits: [{ file: CORE, find: S('  if (!value || codePoints(value) > CRM_NAME_MAX || CONTROL.test(value)) return { ok: false, code: "NAME_INVALID" };'), replace: '  if (!value || codePoints(value) > CRM_NAME_MAX) return { ok: false, code: "NAME_INVALID" };' }] },
  { id: "suffix-co", harness: "matrix", predict: ["NAMEKEY", "DUP"], edits: [{ file: CORE, find: S('"inc", "plc", "sae", "co", "company"'), replace: '"inc", "plc", "sae", "company"' }] },
  // Round 1b widened this allow-list entry to its new routes; the mutant removes round 1a's three from it.
  { id: "staff-read", harness: "matrix", predict: ["COMPANY", "SWITCH", "HANDLER", "ROLLOUT", "DUP", "NEAR", "ODOO"], edits: [{ file: IDX, find: S(`(?:clients|clients${BS}/search|clients${BS}/lookup|client-handlers|opportunities|services|exchange-rate)$/ },`), replace: `(?:clients${BS}/lookup|opportunities|services|exchange-rate)$/ },` }] },
  { id: "template-grant", harness: "matrix", predict: ["CAPS", "PAGE"], edits: [{ file: MODEL, find: S('  template("brand_partnerships", "Brand and partnerships executive", 4, [...CRM_READ, ...NEW_CRM]),'), replace: '  template("brand_partnerships", "Brand and partnerships executive", 4, CRM_READ),' }] },
  { id: "all-pages", harness: "matrix", predict: ["PAGE"], edits: [{ file: IDX, find: S('"org", "settings", "crm2"];'), replace: '"org", "settings"];' }] },
  { id: "policy-oracle", harness: "matrix", predict: ["CENSUS"], edits: [{ file: POLICY, find: S('  capability("POST /integrations/crm/clients", "crmPipeline"),\n'), replace: "" }] },
  { id: "cross-script", harness: "matrix", predict: ["NAMEKEY"], edits: [{ file: CORE, find: S("  if (crossScript(a, b)) return null;\n"), replace: "" }] },
  { id: "company-query-or-body", harness: "matrix", predict: ["COMPANY"], edits: [{ file: IDX, find: S("    for (const named of [req.query?.companyId, req.body?.companyId]) {"), replace: "    for (const named of []) {" }] },
  { id: "view-local-state", harness: "rendered", predict: ["R4"], edits: [{ file: VIEW, find: S("  const hub = crmHub;\n  const update = (patch) => setCrmHub((prev) =>"), replace: "  const [hub, setLocalHub] = React.useState(crmHub);\n  const update = (patch) => setLocalHub((prev) =>" }] },
  // Round 1b: the pipeline's first-load race. The hub's waitingForCompany is passed down to the pipeline, so
  // this also lets the pipeline load company-less; the pipeline's own latest-request token is removed with it.
  { id: "view-pipeline-race-guard", harness: "rendered", predict: ["R2"], timingDependent: true, edits: [
    { file: VIEW, find: S("  const waitingForCompany = isAdmin && !companyParam;"), replace: "  const waitingForCompany = false;" },
    { file: "src/components/views/CrmPipeline.jsx", find: S("    if (latest.current !== token) return;\n"), replace: "" }] },
  { id: "view-race-guard", harness: "rendered", predict: ["R2"], timingDependent: true, edits: [
    { file: VIEW, find: S("  const waitingForCompany = isAdmin && !companyParam;"), replace: "  const waitingForCompany = false;" },
    { file: VIEW, find: S("    if (latestClients.current !== token) return;\n"), replace: "" }] },
  // ── the second fix round (§12.1), graded by docs/crm-r1a-q97.mjs ──
  // §12.1.1 the key bound
  { id: "q97-key-bound", harness: "q97", predict: ["BOUND"], edits: [{ file: CORE, find: S('  if (codePoints(key) > CRM_KEY_MAX) return { ok: false, code: "NAME_KEY_TOO_LONG" };\n'), replace: "" }] },
  { id: "q97-create-code", harness: "q97", predict: ["BOUND"], edits: [{ file: IDX, find: S("  if (!name.ok) return crmFail(res, 400, name.code);\n  if (b.dubai"), replace: '  if (!name.ok) return crmFail(res, 400, "NAME_INVALID");\n  if (b.dubai' }] },
  { id: "q97-rename-code", harness: "q97", predict: ["BOUND"], edits: [{ file: IDX, find: S("    if (!name.ok) return crmFail(res, 400, name.code);\n    next.name"), replace: '    if (!name.ok) return crmFail(res, 400, "NAME_INVALID");\n    next.name' }] },
  // The writer's bound drifts below the key's and the boot check is gone: a 504-point key is stored cut.
  { id: "q97-writer-bound-drift", harness: "q97", predict: ["BOUND"], edits: [
    { file: IDX, find: S("const RECORD_FIELD_MAX = 512;\n"), replace: "const RECORD_FIELD_MAX = 400;\n" },
    { file: IDX, find: S("if (CRM_KEY_MAX !== RECORD_FIELD_MAX) {\n"), replace: "if (false) {\n" }] },
  // §12.1.2 the key's definition
  { id: "q97-empty-key", harness: "q97", predict: ["KEY"], edits: [{ file: CORE, find: S('  if (!key) return { ok: false, code: "NAME_INVALID" };\n'), replace: "" }] },
  { id: "q97-fold-alef", harness: "q97", predict: ["KEY"], edits: [{ file: CORE, find: S("  [0x0622, 0x0627], [0x0623, 0x0627], [0x0625, 0x0627], [0x0671, 0x0627], // alef: madda, hamza above/below, wasla\n"), replace: "" }] },
  { id: "q97-fold-teh-marbuta", harness: "q97", predict: ["KEY"], edits: [{ file: CORE, find: S("  [0x0629, 0x0647],                                                       // teh marbuta -> heh\n"), replace: "" }] },
  { id: "q97-fold-persian", harness: "q97", predict: ["KEY"], edits: [{ file: CORE, find: S("  [0x06A9, 0x0643], [0x06CC, 0x064A],                                     // Persian keheh -> kaf, Farsi yeh -> yeh\n"), replace: "" }] },
  { id: "q97-marks-kept", harness: "q97", predict: ["KEY"], edits: [{ file: CORE, find: S("if (!MARK.test(ch) && ch.codePointAt(0) !== TATWEEL) out += ch;"), replace: "if (ch.codePointAt(0) !== TATWEEL) out += ch;" }] },
  { id: "q97-tatweel-kept", harness: "q97", predict: ["KEY", "SEARCH"], edits: [{ file: CORE, find: S("if (!MARK.test(ch) && ch.codePointAt(0) !== TATWEEL) out += ch;"), replace: "if (!MARK.test(ch)) out += ch;" }] },
  // The Odoo search narrowed by the FOLDED key: the typed hamza spelling no longer finds the same spelling.
  { id: "q97-search-folded", harness: "q97", predict: ["SEARCH"], edits: [{ file: IDX, find: S("  const token = odooSearchToken(normalizeClientNameAsTyped(typed));"), replace: "  const token = odooSearchToken(key);" }] },
  // §12.1.4 rollout exactly "all"
  { id: "q97-rollout-trim", harness: "q97", predict: ["ROLLOUT"], edits: [{ file: IDX, find: S('const CRM_ROLLOUT = process.env.CRM_ROLLOUT === "all" ? "all" : "admin";'), replace: 'const CRM_ROLLOUT = String(process.env.CRM_ROLLOUT || "").trim() === "all" ? "all" : "admin";' }] },
  { id: "q97-rollout-warning", harness: "q97", predict: ["ROLLOUT"], edits: [{ file: IDX, find: S('  console.warn(`[crm] CRM_ROLLOUT ${JSON.stringify(process.env.CRM_ROLLOUT)} is not exactly "all": rollout=admin`);\n'), replace: "" }] },
  // §12.1.5 CRM access by position survives a role-row save
  // Anchor moved with rounds 2-3 (the survival line reads CRM_POSITION_KEYS, not NEW_CRM).
  { id: "q97-position-grant", harness: "q97", predict: ["CAPS"], edits: [{ file: MODEL, find: S("  if (configuredRole?.capabilitySchemaVersion === 1) for (const key of canonical) if (CRM_POSITION_KEYS.includes(key)) base.add(key);\n"), replace: "" }] },
  // Anchor moved with the role split (fix M7): the position guard dropped, so the legacy note shows on every row.
  { id: "q97-roles-note", harness: "rendered", predict: ["R7"], edits: [{ file: "src/components/views/SettingsView.jsx", find: S("                        {n.page === CRM_PAGE_KEY && (roleModal.positionOf\n"), replace: "                        {n.page === CRM_PAGE_KEY && (false\n" }] },
];

copyApp();
const pick = process.env.CRM_MUTANTS ? new Set(process.env.CRM_MUTANTS.split(",")) : null;
const selected = MUTANTS.filter((m) => !pick || pick.has(m.id));
// Pre-flight: every anchor must apply, before a single run is spent.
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
  // A run that crashed, could not look, or produced fewer rows than its baseline grades NOTHING: it is
  // INCONCLUSIVE, never "survived" (an earlier draft counted a crashed harness as a surviving mutant).
  const inconclusive = ![0, 1].includes(run.code) || (run.rows || []).length < baselines[m.harness].rows.length;
  const killed = !inconclusive && predictedRed.length > 0;
  results.push({ id: m.id, harness: m.harness, killed, inconclusive, predicted: m.predict, redClasses: [...new Set(red.map((r) => r.cls))], red: red.length, predictedRed: predictedRed.length, equivalentOk: Boolean(m.equivalentOk), timingDependent: Boolean(m.timingDependent), exit: run.code });
  console.log(`${inconclusive ? "INCONCL." : killed ? "KILLED  " : "SURVIVED"} ${m.id.padEnd(22)} predicted=${m.predict.join("/")} red=${red.length} classes=${[...new Set(red.map((r) => r.cls))].join(",") || "-"}${killed ? "" : `\n${run.tail}`}`);
}
fs.rmSync(COPY, { recursive: true, force: true });
const inconclusive = results.filter((r) => r.inconclusive);
const survived = results.filter((r) => !r.killed && !r.inconclusive);
const unexplained = survived.filter((r) => !r.equivalentOk);
console.log(`\nMUTANTS ${results.length} KILLED ${results.length - survived.length - inconclusive.length} SURVIVED ${survived.length} (of which declared-equivalent ${survived.length - unexplained.length}) INCONCLUSIVE ${inconclusive.length}`);
if (process.env.CRM_OUT_MUTANTS) fs.writeFileSync(process.env.CRM_OUT_MUTANTS, JSON.stringify(results, null, 1));
process.exit(inconclusive.length ? 2 : unexplained.length ? 1 : 0);
