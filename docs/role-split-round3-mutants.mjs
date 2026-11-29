// ROLE SPLIT — round-3 mutants: remove each round-3 fix ALONE and show exactly its rows go red.
//
// Each mutant: a scratch copy of the change tree (server/, shared/, src/, docs/, package*.json; node_modules as a
// junction), ONE edit whose anchor must occur exactly once (line-ending agnostic), the edit confirmed present in
// the copy, then the graded suite run against the copy (RSX_TREE=<copy>) for the change tree only. Predictions
// are fixed below, before any run. A mutant is KILLED when the red rows are exactly the predicted ones. An anchor
// found other than exactly once is reported NOT APPLIED: never a verdict, and the run exits 1.
// Usage: node docs/role-split-round3-mutants.mjs   (env RSX_SRC = the change tree, default this checkout
//        (docs/lib/role-split-trees.mjs changeTree()); RSX_ONLY_MUTANTS = a comma list of labels to run just those,
//        e.g. RSX_ONLY_MUTANTS=MX1,MX2,MX3,MX4,MX5,MX6,MX7 for the CRM carry, OPEN-MX1,OPEN-VM1,OPEN-VM2,OPEN-VM3,OPEN-MV1 for
//        the CRM opened after the split. It is not RSX_ONLY: the authority suite reads
//        that name, and every suite here inherits this process's environment.)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { changeTree } from "./lib/role-split-trees.mjs";

const SRC = path.resolve(process.env.RSX_SRC || changeTree());
const LF = "\n", CRLF = "\r\n";
const AUTH = { suite: "docs/role-split-authority-matrix.mjs", env: { RSX_ONLY: "change" } };
const NOTIF = { suite: "docs/role-split-notifications-matrix.mjs", env: { RSX_VARIANTS: "UNSPLIT,SPLIT", RSX_SCENARIOS: "S2r" } };
const EDITOR = { suite: "docs/role-split-editor-matrix.mjs", env: {}, outDir: true };
const ROSTER_AUTH = { suite: "docs/role-split-authority-matrix.mjs", env: { RSX_ONLY: "change" } };
// The CRM carry (B1): in-process, no server. Its row ids carry the variant ("V1/CK3 #15"), so a prediction names
// the variant it is red in.
const CARRY = { suite: "docs/role-split-crm-carry.mjs", env: {} };
const OPEN = { suite: "docs/role-split-crm-open.mjs", env: {} };
const OPEN_ALL = ["#1", "#15", "#17", "#18", "#26", "#27", "#28", "#29", "#30", "#31", "#32"];
const both = (...rows) => ["V1", "V2"].flatMap((v) => rows.map((r) => `${v}/${r}`));
const only = (variant, ...rows) => rows.map((r) => `${variant}/${r}`);
const SXR = "sr_executive_strategic_partnerships_and_executive_office";
const CRM_HOLDERS = ["#15", "#17", "#18", "#26", "#27", "#28", "#29", "#30"];
const CRM_SIX_LITERAL = '["crmPipeline", "crmFull", "crmStartWork", "crmSign", "crmHandover", "crmAssignPm"]';
const BASE_CAPS_LINE = "  return new Set(resolveCapabilities({ ...account, capabilities: [], capabilityOverrides: { allow: [], deny: [] } }, roles));";

// PREDICTIONS (written before the first run).
const MUTANTS = [
  { label: "roleKey-accepts-positions", why: "resolveRoleKey accepts a position row's key again (the resolver's own filter stays)",
    file: "server/index.js",
    from: 'const known = roles.find((r) => r && !(r.positionOf && typeof r.positionOf === "object") && String(r.key).toLowerCase() === want);',
    to: 'const known = roles.find((r) => r && String(r.key).toLowerCase() === want);',
    run: AUTH, predict: ["A1", "A2", "A4"],
    note: "the roleKey on disk changes to the position key; the resolver still ignores position rows for a role name, so the grade is the stored roleKey, not an escalation" },
  { label: "resolver-reaches-positions", why: "the role-name lookup in resolveCapabilities may land on a position row again (resolveRoleKey's filter stays)",
    file: "shared/company-role-model.mjs",
    from: '? roleRows.find((row) => !(row?.positionOf && typeof row.positionOf === "object") && (row?.key === roleKey || row?.key === templateKey))',
    to: '? roleRows.find((row) => row?.key === roleKey || row?.key === templateKey)',
    run: AUTH, predict: [],
    note: "SECOND LOCK: no route can store a position key as a roleKey while resolveRoleKey refuses it, so nothing reaches this; predicted to survive" },
  { label: "delete-disabled-open", why: "DELETE /accounts/:id no longer refuses a disabled account to non-Administrators",
    file: "server/index.js",
    from: 'if (a.status === "disabled" && !isExactAdministrator(req.account)) {',
    to: 'if (false) {',
    run: AUTH, predict: ["B1", "B2"] },
  { label: "invite-link-wording", why: "the invite-link route no longer names a disabled account",
    file: "server/index.js",
    from: '  if (a.status === "disabled") {\n    res.status(409).json({ error: "This account is disabled. The Administrator must enable it first.", code: "ACCOUNT_DISABLED" }); return;\n  }',
    to: '',
    run: AUTH, predict: ["D1"] },
  { label: "drift-counts-positions", why: "the [roles] DRIFT check counts the position rows again",
    file: "server/index.js",
    from: '    if (r.positionOf && typeof r.positionOf === "object") continue;   // role split: position rows have no default\n',
    to: '',
    run: AUTH, predict: ["E1"] },
  { label: "dedupe-without-manager", why: "the closing notice's same-day key no longer names the recipient set",
    file: "server/index.js",
    from: 'dedupeKey: `${type}:${pid || "none"}:${today}:${managerId || "admin-only"}`,',
    to: 'dedupeKey: `${type}:${pid || "none"}:${today}`,',
    run: NOTIF, predict: ["S2r/C.rec"] },
  // The operator's condition (round 3b): saving SEVERAL capabilities at once must be tested by rows that fail when
  // it is broken. Predictions written before the first run of these two mutants.
  { label: "unchanged-by-size", why: "the unchanged-save check compares only how MANY capabilities, not which",
    file: "server/index.js",
    from: "const sameSet = (x, y) => x.length === y.length && x.every((key) => y.includes(key));",
    to: "const sameSet = (x, y) => x.length === y.length;",
    run: EDITOR, predict: ["MC2.a", "MC2.b", "MC2.c", "MC3.a", "MC3.b", "MC3.c"],
    note: "a swap (MC2) and a two-for-two change (MC3) keep the size, so they are dropped as 'unchanged'; MC1 (three removals) changes the size and lands" },
  { label: "first-removal-only", why: "a save keeps only the FIRST capability the dialog unticked; the others come back",
    file: "server/index.js",
    from: "allowedPages: s.allowedPages, actions: s.actions, capabilitySchemaVersion: 1, reviewer: s.reviewer, canAssign: s.canAssign };",
    to: "allowedPages: s.allowedPages, actions: [...s.actions, ...effectiveBefore.filter((k) => !s.actions.includes(k)).slice(1)], capabilitySchemaVersion: 1, reviewer: s.reviewer, canAssign: s.canAssign };",
    // + CR2.a and CR2.b since round 4 added CR2 to the editor suite (a MISS of the round-3 prediction, measured on the
    // rebase onto 330b850): CR2 unticks crmSign on the row MC1 edited and expects #15 at 12 (15 minus MC1's three).
    // With two of MC1's removals back, #15 starts at 14, so its figures are off: a cascade from MC1, not a new catch.
    run: EDITOR, predict: ["MC1.a", "MC1.b", "MC1.c", "MC3.a", "MC3.b", "MC3.c", "CR2.a", "CR2.b"],
    note: "MC1 unticks three and MC3 two; MC2 and every single removal (R2) untick one and still land; CR2 starts from MC1's row, so .a/.b inherit its count (.c, the stored list losing crmSign, stays green)" },
  // The operator's company check (round 3b): each property of the roster-sheet check removed ALONE. Predictions
  // written before the first run of these five. The authority suite runs its R rows on the change tree only.
  { label: "roster-optional", why: "a missing roster sheet no longer refuses the plan",
    file: "server/role-split.mjs",
    from: 'if (roster === null || roster === undefined) refusals.push("no roster sheet was given: set ROLE_SPLIT_ROSTER to the roster workbook the rehearsal used");',
    to: 'if (roster === null || roster === undefined) { /* mutant: no sheet is fine */ }',
    run: ROSTER_AUTH, predict: ["R1"] },
  { label: "roster-company-unchecked", why: "the sheet row is taken whatever its company (the company comparison is gone)",
    file: "server/role-split.mjs",
    from: "const same = listed.find((r) => Number(r.companyId) === Number(a.companyId));",
    to: "const same = listed[0];",
    run: ROSTER_AUTH, predict: ["R2", "R3"],
    note: "a swapped or wrong company is then refused only as a TITLE mismatch (or not at all), never named as a company mismatch" },
  { label: "roster-title-unchecked", why: "the sheet's title is no longer compared with the account's",
    file: "server/role-split.mjs",
    from: "if ((sheetPos?.key || null) !== (titlePos?.key || null)) {",
    to: "if (false) {",
    run: ROSTER_AUTH, predict: ["R4"] },
  { label: "roster-omission-allowed", why: "an account the plan would position may be missing from the sheet",
    file: "server/role-split.mjs",
    from: "if (x) refusals.push(`#${a.id} ${a.name}: the plan would put it on ${x.positionKey}, but the roster sheet does not list ${a.email}`);",
    to: "",
    run: ROSTER_AUTH, predict: ["R5"] },
  { label: "roster-not-in-hash", why: "the sheet is left out of the plan hash",
    file: "server/role-split.mjs",
    from: "benchmark: Number(companyIds?.benchmark) || null }, inputs, outputs }));",
    to: "benchmark: Number(companyIds?.benchmark) || null }, inputs: { ...inputs, roster: null }, outputs }));",
    run: ROSTER_AUTH, predict: ["R6"],
    note: "an apply with a different sheet from the rehearsal's then applies" },
  // The operator's requirement after the rebase onto the new CRM: the split carries the CRM keys, the six hidden
  // until CRM_ROLLOUT=all included, and a test fails when it does not. Predictions written before the first run of
  // these five (the same ones are in the header of docs/role-split-crm-carry.mjs). CK5 is red wherever an account
  // loses a key, because the planner now refuses any gain or loss and verifyRoleSplit compares with before (M1).
  { label: "MX1", why: "the planner's baseCapabilities drops the six CRM keys, so held position rows are built without them",
    file: "server/role-split.mjs",
    from: BASE_CAPS_LINE,
    to: BASE_CAPS_LINE.replace("}, roles));", `}, roles).filter((key) => !${CRM_SIX_LITERAL}.includes(key)));`),
    run: CARRY,
    predict: both("CK1 kozman.managing_partner", "CK1 kozman.head_of_partnerships_and_operations", `CK1 kozman.${SXR}`,
      "CK1 kozman.brand_and_partnerships_executive", "CK1 kozman.business_operations_executive", `CK1 benchmark.${SXR}`,
      "CK1 benchmark.head_of_partnerships_and_operations", "CK1 benchmark.business_operations_executive",
      ...CRM_HOLDERS.map((id) => `CK3 ${id}`), ...CRM_HOLDERS.map((id) => `CK4 ${id}`), "CK5") },
  { label: "MX2", why: "an unheld position row starts from its template WITHOUT the six CRM keys",
    file: "server/role-split.mjs",
    from: "      actions = inVocabularyOrder(new Set(ROLE_TEMPLATE_BY_KEY[pos.templateKey].capabilities));",
    to: `      actions = inVocabularyOrder(new Set(ROLE_TEMPLATE_BY_KEY[pos.templateKey].capabilities.filter((key) => !${CRM_SIX_LITERAL}.includes(key))));`,
    run: CARRY,
    predict: both("CK2 benchmark.managing_partner", "CK2 benchmark.brand_and_partnerships_executive"),
    note: "nobody holds those rows, so no account changes and CK3, CK4 and CK5 stay green: before==after alone cannot see it" },
  { label: "MX3", why: "the planner's baseCapabilities drops only the two keys hidden longest (crmHandover, crmAssignPm)",
    file: "server/role-split.mjs",
    from: BASE_CAPS_LINE,
    to: BASE_CAPS_LINE.replace("}, roles));", '}, roles).filter((key) => key !== "crmHandover" && key !== "crmAssignPm"));'),
    run: CARRY,
    predict: both("CK1 kozman.head_of_partnerships_and_operations", "CK1 kozman.business_operations_executive",
      "CK1 benchmark.head_of_partnerships_and_operations", "CK1 benchmark.business_operations_executive",
      "CK3 #15", "CK3 #17", "CK3 #29", "CK3 #30", "CK4 #15", "CK4 #17", "CK4 #29", "CK4 #30", "CK5"),
    note: "#26 stays green: its crmHandover is its own allow, which stays on the account" },
  { label: "MX4", why: "the CRM's survival line is deleted, so a v1 legacy row no longer keeps its template's CRM keys",
    file: "shared/company-role-model.mjs",
    from: "  if (configuredRole?.capabilitySchemaVersion === 1) for (const key of canonical) if (CRM_POSITION_KEYS.includes(key)) base.add(key);\n",
    to: "",
    run: CARRY,
    predict: [...only("V1", "CK7 survival"),
      ...only("V2", "CK0n", "CK1 kozman.head_of_partnerships_and_operations", `CK1 kozman.${SXR}`,
        "CK1 kozman.brand_and_partnerships_executive", "CK1 kozman.business_operations_executive", `CK1 benchmark.${SXR}`,
        "CK1 benchmark.head_of_partnerships_and_operations", "CK1 benchmark.business_operations_executive",
        "CK6 accounts", "CK7 survival")],
    note: "V1's rows are unstamped and union the template, so only CK7 moves; in V2 the holders hold no CRM key before the split, so CK3/CK4/CK5 stay green and only CK1, CK0n and the control see it" },
  { label: "MX5", why: "the resolver's position branch drops the six CRM keys from a position row's list",
    file: "shared/company-role-model.mjs",
    from: "    const base = new Set(row && Array.isArray(row.actions) ? row.actions.filter((key) => CAPABILITY_KEYS.includes(key)) : []);",
    to: "    const base = new Set(row && Array.isArray(row.actions) ? row.actions.filter((key) => CAPABILITY_KEYS.includes(key) && !CRM_POSITION_KEYS.includes(key)) : []);",
    run: CARRY,
    predict: both(...CRM_HOLDERS.map((id) => `CK3 ${id}`), ...CRM_HOLDERS.map((id) => `CK4 ${id}`), "CK5"),
    note: "CK1 and CK2 stay green: the stored rows are right and the resolver ignores them" },
  // Rebase onto 330b850: two mutants found by the round-4 verifiers, registered here so their results come from a
  // committed applier. Predictions written before their first run from this file.
  { label: "MX6", why: "the planner's baseCapabilities keeps each holder's own allow, so a personal key is baked into the position row",
    file: "server/role-split.mjs",
    from: BASE_CAPS_LINE,
    to: BASE_CAPS_LINE.replace("allow: [], deny: []", "allow: account.capabilityOverrides?.allow || [], deny: []"),
    run: CARRY,
    predict: both(`CK1 kozman.${SXR}`),
    note: "the verifier's MY2: it survived 122/122 while CK1 bounded only the Managing Partner row; #26's crmHandover is on the account and the row, so no set changes and only CK1's upper bound sees it" },
  { label: "MX7", why: "the planner's inVocabularyOrder drops the six CRM keys, so every row it builds and every set it compares loses them",
    file: "server/role-split.mjs",
    from: "const inVocabularyOrder = (set) => CAPABILITY_KEYS.filter((key) => set.has(key));",
    to: `const inVocabularyOrder = (set) => CAPABILITY_KEYS.filter((key) => set.has(key) && !${CRM_SIX_LITERAL}.includes(key));`,
    run: CARRY,
    predict: both("CK1 kozman.managing_partner", "CK1 kozman.head_of_partnerships_and_operations", `CK1 kozman.${SXR}`,
      "CK1 kozman.brand_and_partnerships_executive", "CK1 kozman.business_operations_executive", `CK1 benchmark.${SXR}`,
      "CK1 benchmark.head_of_partnerships_and_operations", "CK1 benchmark.business_operations_executive",
      "CK2 benchmark.managing_partner", "CK2 benchmark.brand_and_partnerships_executive",
      ...CRM_HOLDERS.map((id) => `CK3 ${id}`), ...CRM_HOLDERS.map((id) => `CK4 ${id}`)),
    note: "the editor builder's MV: the planner's own refusal and verifyRoleSplit measure through this helper, so CK5 stays green; the raw-resolver rows (CK3, CK4) are what catch it" },
  // docs/role-split-crm-open.mjs: the CRM opened to everyone after the split, each holder calling it. Predictions are
  // in that suite's header, written before its first run. Rows A0-A2 (boot A, before the split) stay green in all five.
  { label: "OPEN-MX1", why: "the planner's baseCapabilities drops the six CRM keys: the planner refuses, nothing is applied",
    file: "server/role-split.mjs",
    from: BASE_CAPS_LINE,
    to: BASE_CAPS_LINE.replace("}, roles));", `}, roles).filter((key) => !${CRM_SIX_LITERAL}.includes(key)));`),
    run: OPEN,
    predict: ["P1", "P2", "P3", "S0", "B3", "B4", ...["B3", "B4"].flatMap((b) => OPEN_ALL.flatMap((id) => [`${b} ${id} set`, `${b} ${id} calls`]))] },
  { label: "OPEN-VM1", why: "the CRM release check refuses positioned accounts even when the CRM is opened to everyone",
    file: "server/index.js",
    from: '  return CRM_ROLLOUT === "all" || isExactAdministrator(account);\n',
    to: '  return (CRM_ROLLOUT === "all" && !account?.positionKey) || isExactAdministrator(account);\n',
    run: OPEN,
    predict: ["B3", "B4"].flatMap((b) => CRM_HOLDERS.flatMap((id) => [`${b} ${id} set`, `${b} ${id} calls`])),
    note: "the accounts page filters with the same check, so the sets go red with the calls; #31 and #32 hold no CRM key" },
  { label: "OPEN-VM2", why: "the every-boot full-access repair drops the CRM keys, so the Managing Partner row loses them at the boot after the apply",
    file: "server/index.js",
    from: "const FULL_ACCESS_ACTIONS = ALL_ACTIONS.filter((a) => !GRANTABLE_CAPABILITIES.includes(a));\n",
    to: "const FULL_ACCESS_ACTIONS = ALL_ACTIONS.filter((a) => !GRANTABLE_CAPABILITIES.includes(a) && !/^crm[A-Z]/.test(a));\n",
    run: OPEN,
    predict: ["B3 #18 set", "B3 #18 calls", "B4 #18 set", "B4 #18 calls"],
    note: "before the split #18's legacy row unions its template, so boot A is unaffected" },
  { label: "OPEN-VM3", why: "accountCan refuses crmStartWork, crmSign, crmHandover and crmAssignPm to a positioned account",
    file: "server/account-capabilities.mjs",
    from: "  return accountHasCapability(account, action, roles);\n",
    to: "  return accountHasCapability(account, action, roles) && !(account?.positionKey && /^crm(StartWork|Sign|Handover|AssignPm)$/.test(String(action)));\n",
    run: OPEN,
    predict: ["B3", "B4"].flatMap((b) => CRM_HOLDERS.map((id) => `${b} ${id} calls`)),
    note: "resolvedCapabilities does not go through accountCan, so the sets stay green; every holder holds crmStartWork" },
  { label: "OPEN-MV1", why: "the unknown-action filter strips the CRM keys at every boot, so the position rows lose them after the apply",
    file: "server/index.js",
    from: "const known = new Set(ASSIGNABLE_ACTIONS);",
    to: `const known = new Set(ASSIGNABLE_ACTIONS.filter((k) => !${CRM_SIX_LITERAL}.includes(k)));`,
    run: OPEN,
    predict: ["B3", "B4"].flatMap((b) => CRM_HOLDERS.filter((id) => id !== "#18").flatMap((id) => [`${b} ${id} set`, `${b} ${id} calls`])),
    note: "UID 1537 restores the Managing Partner rows to full access, so #18 stays green" },
];

function removeCopy(dir) {
  try { execFileSync("cmd", ["/c", "rmdir", path.join(dir, "node_modules")], { stdio: "ignore" }); } catch {}
  fs.rmSync(dir, { recursive: true, force: true });
}
function mutatedCopy(m) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `rs3m-${m.label}-`));
  for (const rel of ["server", "shared", "src", "docs"]) fs.cpSync(path.join(SRC, rel), path.join(dir, rel), { recursive: true });
  for (const f of ["package.json", "package-lock.json"]) if (fs.existsSync(path.join(SRC, f))) fs.copyFileSync(path.join(SRC, f), path.join(dir, f));
  execFileSync("cmd", ["/c", "mklink", "/J", path.join(dir, "node_modules"), path.join(SRC, "node_modules")], { stdio: "ignore" });
  const file = path.join(dir, m.file);
  if (!fs.existsSync(file)) return { dir, error: `${m.file} does not exist in this tree` };
  const original = fs.readFileSync(file, "utf8");
  if (original !== fs.readFileSync(path.join(SRC, m.file), "utf8")) throw new Error("the copy is not byte-identical before mutation");
  const eol = original.includes(CRLF) ? CRLF : LF;
  const from = m.from.split(LF).join(eol);
  const hits = original.split(from).length - 1;
  if (hits !== 1) return { dir, error: `anchor found ${hits} times` };
  const mutated = original.split(from).join(m.to.split(LF).join(eol));
  fs.writeFileSync(file, mutated);
  const live = fs.readFileSync(file, "utf8");
  if (live.includes(from) || live === original) return { dir, error: "the edit is not live in the copy" };
  return { dir, error: null };
}
function redRows(m, dir) {
  const out = m.run.outDir ? fs.mkdtempSync(path.join(os.tmpdir(), `rs3m-out-${m.label}-`)) : path.join(os.tmpdir(), `rs3m-rows-${m.label}.json`);
  if (!m.run.outDir) fs.rmSync(out, { force: true });   // a file left by an earlier, killed run must not be read as this one
  try {
    execFileSync(process.execPath, [path.join(SRC, m.run.suite)], { cwd: SRC, env: { ...process.env, ...m.run.env, RSX_TREE: dir, RSX_OUT: out }, stdio: ["ignore", "pipe", "pipe"], timeout: 900000 });
  } catch { /* partial runs exit 3 by design */ }
  if (m.run.outDir) {
    const file = path.join(out, "rows.json");
    const doc = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
    fs.rmSync(out, { recursive: true, force: true });
    return doc ? (doc.change || []).filter((r) => !r.pass).map((r) => r.id) : null;
  }
  if (!fs.existsSync(out)) return null;
  const doc = JSON.parse(fs.readFileSync(out, "utf8")); fs.rmSync(out, { force: true });
  if (m.run === CARRY || m.run === OPEN) {
    // The rows count only if the suite graded THIS copy (it records the tree it imported from).
    if (path.resolve(String(doc.tree || "")) !== path.resolve(dir)) { console.log(`   the carry suite graded ${doc.tree}, not the copy ${dir}`); return null; }
    console.log(`   graded ${doc.tree}: ${doc.modules ? `model ${doc.modules.model}, role-split ${doc.modules.roleSplit}` : `${(doc.rows || []).length} rows`}`);
    return (doc.rows || []).filter((r) => !r.pass).map((r) => r.id);
  }
  if (m.run === AUTH || m.run === ROSTER_AUTH) return doc.change.filter((r) => !r.ok).map((r) => r.row);
  const rows = doc.rows || [];
  return [...new Set(rows.filter((r) => !r.ok && r.variant !== "BASE").map((r) => r.key))];
}

let killed = 0; let expectedSurvivors = 0;
const ONLY_M = (process.env.RSX_ONLY_MUTANTS || "").split(",").map((x) => x.trim()).filter(Boolean);
for (const m of MUTANTS.filter((x) => !ONLY_M.length || ONLY_M.includes(x.label))) {
  const { dir, error } = mutatedCopy(m);
  if (error) { console.log(`NOT APPLIED ${m.label}: ${error}: not a verdict`); removeCopy(dir); continue; }
  const red = redRows(m, dir);
  removeCopy(dir);
  const seen = [...new Set(red || [])].sort(); const want = [...m.predict].sort();
  const exact = red !== null && JSON.stringify(seen) === JSON.stringify(want);
  const verdict = !exact ? "MISMATCH" : want.length ? "KILLED  " : "SURVIVED (as predicted)";
  if (exact && want.length) killed += 1; if (exact && !want.length) expectedSurvivors += 1;
  console.log(`${verdict} ${m.label}: ${m.why}`);
  console.log(`   predicted red ${JSON.stringify(want)}  observed ${red === null ? "NO ROWS (the suite produced no output)" : JSON.stringify(seen)}${m.note ? `\n   note: ${m.note}` : ""}`);
}
const RAN = MUTANTS.filter((x) => !ONLY_M.length || ONLY_M.includes(x.label));
const graded = RAN.filter((m) => m.predict.length).length;
console.log(`\n${killed}/${graded} mutants killed on exactly their predicted rows; ${expectedSurvivors} predicted survivor(s) survived`);
process.exit(killed === graded && expectedSurvivors === RAN.length - graded ? 0 : 1);
