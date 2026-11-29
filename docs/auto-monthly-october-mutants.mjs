// TICKET 1800 (ITEM 6) — MUTATION GRADING of docs/auto-monthly-october-cycle.mjs and the --expect rows of
// docs/uid1717-auto-monthly-matrix.mjs.
//
// Each mutant is an exact-text break of the shipped D1/D2/D3 code (or of a guard the October rows lean on), applied
// to a SCRATCH COPY of the tree (never the tree under test), with the rows it must turn red written down HERE,
// before the run. Rules (the runner of docs/crm-r1b-mutants.mjs, with its fixes):
//   · an anchor must be found exactly `count` times (default 1), or the runner aborts before any harness is spent:
//     a mutant that did not apply is not a verdict;
//   · edits ACCUMULATE per file (a multi-edit mutant applies every edit), and the runner proves each mutated file
//     differs from the pristine copy, then restores it and proves it equal again;
//   · each harness first runs on the UNMUTATED copy: the October harness must pass every row, the uid1717 matrix
//     must exit 0. A mutated run that exits 2, crashes, or returns fewer rows than that baseline is INCONCLUSIVE,
//     never "survived";
//   · uid1717 stops at its first failing check, so only that check's label is known; the prediction is a pattern
//     for it.
//
// Run:  node docs/auto-monthly-october-mutants.mjs      (the October harness uses ports 6096/6098/6099; ~27 min: 1598 s on 25 Sep)
// Env:  OCT_MUT_APP (tree to copy; default this repo), OCT_TMP (scratch parent), OCT_MUTANTS=id,id (subset),
//       OCT_OUT_MUTANTS (write results as JSON), OCT_MUT_KEEP=1 (keep the scratch copy)
// Exit: 0 every mutant killed as predicted (or survived where survival was predicted) · 1 otherwise · 2 could not look.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(process.env.OCT_MUT_APP || path.join(HERE, ".."));
const COPY = fs.mkdtempSync(path.join(process.env.OCT_TMP || os.tmpdir(), "oct-cycle-mutants-"));
const PARTS = ["server", "shared", "src", "docs", "index.html", "package.json", "vite.config.js", "public"];
const ONLY = process.env.OCT_MUTANTS ? new Set(process.env.OCT_MUTANTS.split(",").map((s) => s.trim()).filter(Boolean)) : null;
const sha = (t) => crypto.createHash("sha256").update(t).digest("hex").slice(0, 16);
function cleanup(code) {
  if (process.env.OCT_MUT_KEEP === "1") console.log(`scratch copy kept: ${COPY}`);
  else { try { fs.rmSync(COPY, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {} }
  process.exit(code);
}
function couldNotLook(msg) { console.error(`COULD NOT LOOK: ${msg}`); cleanup(2); }

for (const part of PARTS) { const from = path.join(APP, part); if (fs.existsSync(from)) fs.cpSync(from, path.join(COPY, part), { recursive: true }); }
fs.symlinkSync(path.join(APP, "node_modules"), path.join(COPY, "node_modules"), "junction");
if (fs.existsSync(path.join(COPY, ".env"))) couldNotLook("the scratch copy holds a .env");

const pristine = new Map();
const readPristine = (rel) => { if (!pristine.has(rel)) pristine.set(rel, fs.readFileSync(path.join(COPY, rel), "utf8")); return pristine.get(rel); };
function restoreAll() {
  for (const [rel, text] of pristine) {
    fs.writeFileSync(path.join(COPY, rel), text);
    if (fs.readFileSync(path.join(COPY, rel), "utf8") !== text) couldNotLook(`restoring ${rel} did not restore it`);
  }
}
// Anchors are written with \n and matched against the file with its line endings normalised, then written back in
// the file's own style.
function applyMutant(m) {
  const working = new Map();
  for (const edit of m.edits) {
    const pristineText = readPristine(edit.file);
    const crlf = pristineText.includes("\r\n");
    const current = working.has(edit.file) ? working.get(edit.file).text : (crlf ? pristineText.replace(/\r\n/g, "\n") : pristineText);
    const found = current.split(edit.find).length - 1;
    const wanted = edit.count ?? 1;
    if (found !== wanted) couldNotLook(`mutant ${m.id}: anchor found ${found}x in ${edit.file}, expected ${wanted}: ${JSON.stringify(edit.find.slice(0, 100))}`);
    working.set(edit.file, { text: current.split(edit.find).join(edit.replace), crlf });
  }
  const changed = [];
  for (const [file, { text, crlf }] of working) {
    const out = crlf ? text.replace(/\n/g, "\r\n") : text;
    fs.writeFileSync(path.join(COPY, file), out);
    if (out === readPristine(file)) couldNotLook(`mutant ${m.id}: ${file} is unchanged after its edits`);
    changed.push(`${file} ${sha(readPristine(file))}->${sha(out)}`);
  }
  return changed;
}

function runOctober(label) {
  const out = path.join(COPY, `.october-${label}.json`);
  try { fs.rmSync(out, { force: true }); } catch {}
  const r = spawnSync(process.execPath, [path.join(COPY, "docs", "auto-monthly-october-cycle.mjs")], {
    cwd: COPY, encoding: "utf8", timeout: 1200000, maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, OCT_APP: COPY, OCT_OUT: out, OCT_ONLY: "" },
  });
  let rows = null;
  try { rows = JSON.parse(fs.readFileSync(out, "utf8")).rows; } catch {}
  return { code: r.status, rows, tail: `${r.stdout || ""}\n${r.stderr || ""}`.trim().split("\n").slice(-4).join("\n") };
}
function runUid1717() {
  const r = spawnSync(process.execPath, [path.join(COPY, "docs", "uid1717-auto-monthly-matrix.mjs")], { cwd: COPY, encoding: "utf8", timeout: 1200000, maxBuffer: 256 * 1024 * 1024, env: { ...process.env } });
  const text = `${r.stdout || ""}\n${r.stderr || ""}`;
  const label = (text.match(/AssertionError \[ERR_ASSERTION\]: (.+)/) || [])[1] || null;
  const passed = (text.match(/^PASS /gm) || []).length;
  return { code: r.status, label, passed, tail: text.trim().split("\n").slice(-3).join("\n") };
}

const IDX = "server/index.js"; const PF = "docs/deploy-auto-monthly-preflight.mjs";
const MUTANTS = [
  // ── D2: the in-flight latch ──
  { id: "d2-no-latch", october: ["D2b", "D2c"], edits: [{ file: IDX, find: "  if (automaticMonthlyRunInFlight) {\n    console.warn(`[monthly-engagements] ${trigger} skipped: AUTO_MONTHLY_RUN_IN_PROGRESS — a run is already in progress.`);\n    return { skipped: true, code: \"AUTO_MONTHLY_RUN_IN_PROGRESS\" };\n  }\n", replace: "" }] },
  { id: "d2-no-clear", october: ["M11", "M12", "K9", "L4"], edits: [{ file: IDX, find: "  } finally {\n    automaticMonthlyRunInFlight = false;\n  }\n", replace: "  } finally {\n  }\n" }] },
  { id: "d2-silent-skip", october: ["D2b"], edits: [{ file: IDX, find: "    console.warn(`[monthly-engagements] ${trigger} skipped: AUTO_MONTHLY_RUN_IN_PROGRESS — a run is already in progress.`);\n", replace: "" }] },
  // ── D3: months already generated ──
  { id: "d3-auto-no-option", october: ["D3a", "D3b"], edits: [
    { file: IDX, find: "() => materializeEngagement(eng, today, { skipGeneratedPeriods: true }))", replace: "() => materializeEngagement(eng, today))" },
    { file: IDX, find: ": await materializeEngagement(eng, today, { skipGeneratedPeriods: true });", replace: ": await materializeEngagement(eng, today);" },
  ] },
  { id: "d3-skip-not-done", october: ["M8", "M13", "C3", "D3b", "D3c"], edits: [{ file: IDX, find: "    if (alreadyGenerated.has(ym)) { done.add(ym); continue; }\n", replace: "    if (alreadyGenerated.has(ym)) { continue; }\n" }] },
  { id: "d3-default-on", october: ["D3e"], edits: [{ file: IDX, find: "async function materializeEngagement(eng, uptoYm = ymCurrent(), { skipGeneratedPeriods = false } = {}) {", replace: "async function materializeEngagement(eng, uptoYm = ymCurrent(), { skipGeneratedPeriods = true } = {}) {" }] },
  { id: "d3-skip-all-past", october: ["D3c", "K4", "L3"], edits: [{ file: IDX, find: "    if (alreadyGenerated.has(ym)) { done.add(ym); continue; }\n", replace: "    if (skipGeneratedPeriods && ym < uptoYm) { done.add(ym); continue; }\n" }] },
  // ── guards the October rows lean on ──
  { id: "flag-ignored", october: ["F1", "F2"], edits: [{ file: IDX, find: "  if (!automaticMonthlyEngagements.enabled) {\n    console.warn(`[monthly-engagements] ${trigger} skipped:", replace: "  if (false) {\n    console.warn(`[monthly-engagements] ${trigger} skipped:" }] },
  // With the switch off, the row is now read and claimed, but runInCrmOdooScope refuses to open its scope
  // (CRM_ODOO_WRITES_OFF) before any milestone or task call, so M7 (no task/milestone/stage call on 7777) cannot see
  // it: a second layer masks the first. Only the journal row does (M10, a materialize failure). Predicted M7+M10 on
  // 25 Sep and measured M10 alone; corrected here after checking by hand.
  { id: "crm-gate", october: ["M10"], edits: [{ file: IDX, find: "        if (!CRM_HANDOVER_ODOO_WRITES || eng.retired != null) continue;\n", replace: "        if (eng.retired != null) continue;\n" }] },
  // ── round 8 on the automatic job (the CRM scenario) ──
  { id: "crm-no-read", october: ["K3", "K5", "K6", "K7", "K8", "K9", "L3"], edits: [{ file: IDX, find: "        const project = await crmDeliveryProjectState({ odoo: crmOdoo, projectId });\n", replace: "        const project = { state: \"present\", projectId };\n" }] },
  { id: "crm-no-record", october: ["K6", "K7", "K8", "K9"], edits: [{ file: IDX, find: "          try { recorded = crmRecordDeliveryCheck(CRM_ROUTE_CONTEXT, null, eng, check); }\n", replace: "          try { recorded = false; }\n" }] },
  // Store down, the rows are read and fed anyway: row 3 gets its months in the down boot (L2), so none in the back one (L3).
  { id: "crm-unavailable-fed", october: ["L2", "L3"], edits: [{ file: IDX, find: "        if (crmUnavailable) {\n          console.error(`[monthly-engagements] CRM delivery row #${eng.id} skipped: the CRM store is unavailable", replace: "        if (false) {\n          console.error(`[monthly-engagements] CRM delivery row #${eng.id} skipped: the CRM store is unavailable" }] },
  { id: "crm-unreadable-fed", october: ["K5", "K8", "K9"], edits: [{ file: IDX, find: "        if (project.state !== \"present\") {\n          console.error(`[monthly-engagements] CRM delivery row", replace: "        if (false) {\n          console.error(`[monthly-engagements] CRM delivery row" }] },
  // Declared survivor: no row here retires or moves a row while its project is being read.
  { id: "crm-recheck-dropped", october: [], edits: [{ file: IDX, find: "        if (eng.retired != null || eng.status !== \"active\" || Number(eng.projectId) !== projectId) continue;\n", replace: "" }] },
  // ── D1: the preflight ──
  { id: "pf-true-accepts-disabled", uid1717: /^exact file false: preflight --expect=true exit$/, edits: [{ file: PF, find: "if (!decision.configured || decision.enabled !== expectEnabled || decision.code !== wantedCode) {", replace: "if (!decision.configured || (!expectEnabled && (decision.enabled || decision.code !== wantedCode))) {" }] },
  { id: "pf-bad-expect-exit-1", uid1717: /^preflight usage error \(upper-case value\)/, edits: [{ file: PF, find: "  console.error(USAGE);\n  process.exit(2);\n", replace: "  console.error(USAGE);\n  process.exit(1);\n" }] },
  { id: "pf-duplicate-expect", uid1717: /^preflight usage error \(duplicate\)/, edits: [{ file: PF, find: "if (!option || expect !== null) { usageError = true; break; }", replace: "if (!option) { usageError = true; break; }" }] },
  { id: "pf-default-true", uid1717: /^exact file false: preflight --expect=false prints what the default check prints$/, october: ["PF2"], edits: [{ file: PF, find: "const expectEnabled = expect === \"true\";", replace: "const expectEnabled = expect !== \"false\";" }] },
];
const selected = MUTANTS.filter((m) => !ONLY || ONLY.has(m.id));
// Every anchor is checked BEFORE any harness runs, so a stale anchor costs nothing.
for (const m of selected) { applyMutant(m); restoreAll(); }
console.log(`anchors: ${selected.length} mutant(s), every edit found exactly as declared`);

const needOctober = selected.some((m) => m.october); const needUid = selected.some((m) => m.uid1717);
let baseOct = null; let baseUid = null;
if (needOctober) {
  baseOct = runOctober("baseline");
  if (baseOct.code !== 0 || !Array.isArray(baseOct.rows) || baseOct.rows.some((r) => !r.ok)) couldNotLook(`the October harness does not pass on the unmutated copy (exit ${baseOct.code})\n${baseOct.tail}`);
  console.log(`baseline october: ${baseOct.rows.length}/${baseOct.rows.length} rows pass`);
}
if (needUid) {
  baseUid = runUid1717();
  if (baseUid.code !== 0) couldNotLook(`uid1717 does not pass on the unmutated copy (exit ${baseUid.code})\n${baseUid.tail}`);
  console.log(`baseline uid1717: exit 0, ${baseUid.passed} checks`);
}

const results = [];
for (const m of selected) {
  const changed = applyMutant(m);
  const res = { id: m.id, changed, verdicts: [] };
  if (m.october) {
    const r = runOctober(m.id);
    let verdict; let failed = [];
    if (r.code === 2 || !Array.isArray(r.rows) || r.rows.length < baseOct.rows.length || r.rows.some((x) => x.inconclusive)) verdict = "INCONCLUSIVE";
    else {
      failed = r.rows.filter((x) => !x.ok).map((x) => x.id);
      const want = [...m.october].sort().join(","); const got = [...failed].sort().join(",");
      verdict = failed.length === 0 ? (m.october.length ? "SURVIVED" : "SURVIVED as predicted") : got === want ? "KILLED as predicted" : "KILLED, rows differ from the prediction";
    }
    res.verdicts.push({ harness: "october", verdict, predicted: m.october, failed, exit: r.code, tail: verdict === "INCONCLUSIVE" ? r.tail : undefined });
  }
  if (m.uid1717) {
    const r = runUid1717();
    let verdict;
    if (r.code === 0) verdict = "SURVIVED";
    else if (!r.label) verdict = "INCONCLUSIVE";
    else verdict = m.uid1717.test(r.label) ? "KILLED as predicted" : "KILLED, by a check other than predicted";
    res.verdicts.push({ harness: "uid1717", verdict, predicted: String(m.uid1717), failed: r.label, exit: r.code, passedBefore: r.passed, tail: verdict === "INCONCLUSIVE" ? r.tail : undefined });
  }
  restoreAll();
  results.push(res);
  for (const v of res.verdicts) console.log(`${v.verdict.padEnd(40)} ${m.id.padEnd(26)} [${v.harness}] predicted ${Array.isArray(v.predicted) ? v.predicted.join(",") : v.predicted}; failed ${Array.isArray(v.failed) ? v.failed.join(",") || "none" : v.failed || "none"}${v.tail ? `\n    ${v.tail.replace(/\n/g, "\n    ")}` : ""}`);
}
const asPredicted = (v) => v.verdict === "KILLED as predicted" || v.verdict === "SURVIVED as predicted";
const all = results.flatMap((r) => r.verdicts);
console.log(`\nMUTANTS: ${all.filter(asPredicted).length}/${all.length} verdicts as predicted; killed ${all.filter((v) => v.verdict.startsWith("KILLED")).length}, survived ${all.filter((v) => v.verdict.startsWith("SURVIVED")).length}, inconclusive ${all.filter((v) => v.verdict === "INCONCLUSIVE").length}`);
if (process.env.OCT_OUT_MUTANTS) fs.writeFileSync(process.env.OCT_OUT_MUTANTS, JSON.stringify({ app: APP, baseline: { october: baseOct?.rows?.length ?? null, uid1717: baseUid?.passed ?? null }, results }, null, 1));
cleanup(all.some((v) => v.verdict === "INCONCLUSIVE") ? 2 : all.every(asPredicted) ? 0 : 1);
