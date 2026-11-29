#!/usr/bin/env node
// Mutation grading for the roster-reader round. For each mutant, in a disposable COPY of the tree (never this
// worktree), the grader:
// - breaks ONE guard
// - proves the edit is live. The proof comes from docs/mutation-proof.mjs, and the proof is itself graded
//   before anything else runs.
// - runs the shipped matrix against the copy
// - restores the copy. The WHOLE copy must be byte-identical to its state after the control run, not just the
//   edited files.
// - compares the rows that went red with the red set PREDICTED for that mutant, exactly
// A mutant that turns fewer rows red than predicted is an untested guard; more than predicted is an overlapping
// or vacuous row. Both are reported. A mutant with no edits, edits that cancel out, or a proof that does not
// cover its own edit is COULD-NOT-LOOK. `--only a,b` grades named mutants: an unknown id is exit 2, and the
// result is labelled a SUBSET so it cannot be quoted as the grade.
//
// Three mutants make a guard reject EVERYTHING (the operator's inverse): the reader, the preview/apply count
// assertion and the client.
// - A refusal row that checks only THAT it refused stays green under them.
// - Every acceptance twin downstream of the guard goes red.
// - So do rows that check a refusal's specific code, which the blanket refusal pre-empts. The predicted red
//   sets list both kinds.
// One mutant is a POSITIVE CONTROL (odoo-trap-control): it proves R11's zero-calls counter can count a call at all.
//
// Refuses a dirty worktree (exit 3): a grade describes a commit. `--allow-dirty` grades the working tree anyway,
// and labels every line UNCOMMITTED so the result cannot be quoted as the commit's grade. The exit and error
// handlers are installed before anything can fail: the copy is removed on every exit path, a link inside it is
// refused and never followed, and an uncaught error (or a proof module that fails to load) is exit 2, not 1.
// Exit: 0 every mutant matched its predicted red set exactly · 1 a mutant survived or differed · 2 could not
// look · 3 refused (dirty tree)
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const onlyArg = (() => { const i = process.argv.indexOf("--only"); return i < 0 ? null : process.argv[i + 1]; })();
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
// Handlers FIRST, before anything can fail (round 3: a throw while filling the copy, or a proof module that
// failed to load, exited 1 and left the copy behind):
// - every exit path removes the copy, and a link is unlinked, never descended (a worktree removal once
//   followed a node_modules junction and emptied the real one)
// - an uncaught error is could-not-look, exit 2
let copy = null;
// Exit 0 means "every mutant matched its prediction", so it is only allowed after the grade line is printed.
// Round 4: a proof module that called process.exit(0) while loading ended the grader with exit 0 and nothing
// graded. The exit handler turns any exit 0 without a verdict into could-not-look.
let verdict = null;
const removeTree = (p) => { let st; try { st = fs.lstatSync(p); } catch { return; }
  if (st.isSymbolicLink()) { try { fs.unlinkSync(p); } catch { fs.rmdirSync(p); } return; }
  if (st.isDirectory()) { for (const e of fs.readdirSync(p)) removeTree(path.join(p, e)); fs.rmdirSync(p); return; }
  fs.unlinkSync(p); };
process.on("exit", (code) => {
  if (copy) removeTree(copy);
  if (code === 0 && verdict !== 0) { console.log("COULD NOT LOOK: the process exited 0 before a grade was printed"); process.exitCode = 2; }
});
process.on("uncaughtException", (e) => { console.log(`COULD NOT LOOK: ${e && e.stack ? e.stack : e}`); process.exit(2); });
// The edit and its proof come from one gradable module (standing rule: the proof itself is graded). It is
// loaded under a guard: a module that fails to load is could-not-look, not exit 1.
let proofModule;
try { proofModule = await import("./mutation-proof.mjs"); } catch (e) { console.log(`COULD NOT LOOK: the proof module failed to load: ${e && e.message}`); process.exit(2); }
const { applyEdit, landed, printSelfTest, proofShowsEdit, renderProof, selfTestProof } = proofModule;
// A failed git command prints nothing, and "nothing" used to read as "clean": outside a repo, or with git
// missing, the dirty-tree gate passed in silence. A failure is could-not-look.
const git = (args) => { const r = spawnSync("git", args, { cwd: REPO, encoding: "utf8" });
  if (r.status !== 0 || r.error) { console.log(`COULD NOT LOOK: git ${args.join(" ")} failed in ${REPO}: ${(r.stderr || String(r.error || "")).trim()}`); process.exit(2); }
  return r.stdout.trim(); };
const dirty = git(["status", "--porcelain"]);
if (dirty && !process.argv.includes("--allow-dirty")) { console.log(`REFUSED: the worktree is dirty — commit first:\n${dirty}`); process.exit(3); }
const head = git(["rev-parse", "--short", "HEAD"]);
const uncommitted = dirty ? `UNCOMMITTED (--allow-dirty: ${dirty.split("\n").length} paths differ from ${head}) ` : "";

const M = "server/company-account-reconciliation.mjs"; const S = "server/index.js"; const C = "docs/uid1734-reconciliation-preview-client.mjs";
const MUTANTS = [
  // ---- reader: parts, cells, text ----
  { id: "abs-target", why: "absolute part names resolved as relative", edits: [[M, 'raw.startsWith("/") ? raw.slice(1) : path.posix.join(sourceDirectory, raw)', "path.posix.join(sourceDirectory, raw)"]], red: ["P1", "P1b", "P4t", "R1"] },
  { id: "cell-regex", why: "the old cell pattern (self-closing cells swallow neighbours; no prefixes)", edits: [[M, 'for (const cell of elements(rowElement.body, "c")) {', "for (const cell of [...rowElement.body.matchAll(/<c\\b([^>]*)>([\\s\\S]*?)<\\/c>/gi)].map((m) => ({ attrs: m[1], body: m[2] }))) {"]], red: ["P2", "P29"] },
  { id: "row-regex", why: "the old row pattern (self-closing rows swallow the next row; no prefixes)", edits: [[M, 'elements(sheetXml, "row").forEach((rowElement, ordinal) => {', "[...sheetXml.matchAll(/<row\\b([^>]*)>([\\s\\S]*?)<\\/row>/gi)].map((m) => ({ attrs: m[1], body: m[2] })).forEach((rowElement, ordinal) => {"]], red: ["P2b", "P29"] },
  { id: "prefix", why: "namespace prefixes not recognised", edits: [[M, '<((?:[A-Za-z_][\\\\w.-]*:)?)${tag}', "<()${tag}"]], red: ["P29"] },
  { id: "attr-space", why: "attributes with spaces around '=' not read", edits: [[M, '${name}\\\\s*=\\\\s*', "${name}="]], red: ["P29b"] },
  { id: "rless", why: "a cell without r= collapses into column A", edits: [[M, "const index = reference ? columnIndex(reference) : nextColumn;", "const index = columnIndex(reference);"]], red: ["P21"] },
  { id: "shared-path", why: "shared strings only at the default path", edits: [[M, 'const sharedName = sharedRel ? sharedRel.part : path.posix.join(workbookDirectory, "sharedStrings.xml");', 'const sharedName = path.posix.join(workbookDirectory, "sharedStrings.xml");']], red: ["P3"] },
  { id: "declared-shared", why: "a declared shared-strings part may be missing", edits: [[M, "if (sharedRel && !entries.has(sharedName)) unreadable(", "if (false) unreadable("]], red: ["P3c"] },
  { id: "shared-range", why: "an unresolvable string reference read as blank", edits: [[M, "if (!shared || !Number.isSafeInteger(at) || at < 0 || at >= shared.length) {", "if (false) {"]], red: ["P3b", "P27"] },
  { id: "shared-empty-v", why: "an empty <v/> read as string 0", edits: [[M, "const at = /^\\s*\\d+\\s*$/.test(v) ? Number(v) : NaN;", "const at = Number(v);"]], red: ["P27"] },
  { id: "workbook-path", why: "workbook only at the default path", edits: [[M, 'const workbookName = office ? office.part : "xl/workbook.xml";', 'const workbookName = "xl/workbook.xml";']], red: ["P4"] },
  { id: "workbook-missing", why: "a declared workbook part missing from the package is read (a raw TypeError, not a named refusal)", edits: [[M, "if (!workbookName || !entries.has(workbookName)) unreadable(", "if (false) unreadable("]], red: ["P4b"] },
  { id: "rich-text", why: "only the first formatted run of a string", edits: [[M, '"t").map((t) => decodeText(t.body)).join("");', '"t").slice(0, 1).map((t) => decodeText(t.body)).join("");']], red: ["P5"] },
  { id: "xstring", why: "Excel _xHHHH_ escapes left undecoded", edits: [[M, "const decodeXString = (value) => String(value).replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)));", "const decodeXString = (value) => String(value);"]], red: ["P23"] },
  { id: "cdata", why: "CDATA read literally", edits: [[M, '.map((part) => (part.startsWith("<![CDATA[") ? part.slice(9, -3) : xmlDecode(part.replace(/<[^>]+>/g, "")))).join(""));', '.map((part) => xmlDecode(part.replace(/<[^>]+>/g, ""))).join(""));']], red: ["P30"] },
  { id: "formula", why: "a formula with no stored value read as blank", edits: [[M, 'if (readColumn && elements(cell.body, "f").length && type !== "inlineStr" && !decodeText(v).trim()) {', "if (false) {"]], red: ["P20"] },
  { id: "formula-scope", why: "value checks applied outside the roster columns too", edits: [[M, "const readColumn = index <= ROSTER_LAST_COLUMN;", "const readColumn = true;"]], red: ["P20c"] },
  { id: "error-cell", why: "an error value read as text", edits: [[M, 'if (readColumn && type === "e") unreadable(', "if (false) unreadable("]], red: ["P31"] },
  { id: "merge", why: "a merge down a roster column accepted", edits: [[M, "if (rowOf(to) > rowOf(from) && c1 <= 4 && c2 >= 1) {", "if (false) {"]], red: ["P25"] },
  { id: "zip-dup", why: "duplicate package entries: the last one wins", edits: [[M, "if (entries.has(name)) reconciliationError(", "if (false) reconciliationError("]], red: ["P28"] },
  { id: "missing-part", why: "a missing sheet part read as an empty sheet", edits: [[M, "if (!rel.part || !entries.has(rel.part)) unreadable(", "if (false) unreadable("],
    [M, 'const sheetXml = entries.get(rel.part).toString("utf8");', 'const sheetXml = entries.get(rel.part)?.toString("utf8") || "";']], red: ["P6", "R4"] },
  // ---- roster read: sections, headers, people ----
  { id: "no-header", why: "a sheet without the roster header accepted", edits: [[M, 'reconciliationError("RECONCILIATION_WORKBOOK_NO_HEADER",', 'void ("RECONCILIATION_WORKBOOK_NO_HEADER",']], red: ["P7", "P10"] },
  { id: "header-like", why: "a header row that does not match the columns accepted", edits: [[M, "if (row.some((value) => /^name$/i.test(text(value))) && row.some((value) => /^status$/i.test(text(value)))) {", "if (false) {"]], red: ["P17", "P17b", "P24"] },
  { id: "header-email", why: "the header's Email clause dropped (a Phone column read as email)", edits: [[M, "const isRosterHeader = (row) => /^name$/i.test(text(row[1])) && /^e-?mail$/i.test(text(row[2]))", "const isRosterHeader = (row) => /^name$/i.test(text(row[1]))"]], red: ["P17"] },
  { id: "header-title", why: "the header's Title clause dropped", edits: [[M, "  && /^(title|position)$/i.test(text(row[3])) && /^status$/i.test(text(row[4]));", "  && /^status$/i.test(text(row[4]));"]], red: ["P17b"] },
  { id: "person-row", why: "every non-blank row treated as a person row (labels no longer open sections)", edits: [[M, "const personRow = [rawName, rawEmail, rawPosition, rawStatus, rawDepartment].some((value) => text(value));", "const personRow = true;"]], red: ["P11t", "P14", "P24", "P24b", "P24t", "P26"] },
  { id: "section-person", why: "a person row mentioning 'user accounts' consumed as a section title", edits: [[M, "const personRow = [rawName, rawEmail, rawPosition, rawStatus, rawDepartment].some((value) => text(value));", 'const personRow = !/user accounts/i.test(row.join(" ")) && [rawName, rawEmail, rawPosition, rawStatus, rawDepartment].some((value) => text(value));']], red: ["P22", "P22b"] },
  { id: "company-label", why: "a company-naming label without 'User Accounts' ignored", edits: [[M, "if (companyKeyFromLabel(label)) {", "if (false) {"]], red: ["P26"] },
  { id: "section-header-reset", why: "a new section read under the previous section's header", edits: [[M, "sectionCompany = companyKeyFromLabel(label) || sectionCompany; headerInSection = false; return;", "sectionCompany = companyKeyFromLabel(label) || sectionCompany; return;"]], red: ["P24b"] },
  { id: "layout", why: "an Active person above their section's header accepted", edits: [[M, "if (activeWithoutHeader !== null) {", "if (false) {"]], red: ["P12", "P24b"] },
  { id: "no-company", why: "an Active person with no company section not refused", edits: [[M, 'reconciliationError("RECONCILIATION_WORKBOOK_NO_COMPANY",', 'void ("RECONCILIATION_WORKBOOK_NO_COMPANY",']], red: ["P11"] },
  { id: "no-email", why: "an Active person with no email not skipped", edits: [[M, 'if (!email) { skip("no-email"); return; }', "void 0;"]], red: ["P16"] },
  { id: "desired-rownumber", why: "skipped rows reported by list position", edits: [[M, "const rowNumber = Number(sheet.rowNumbers?.[index]) || index + 1;", "const rowNumber = index + 1;"]], red: ["P13b"] },
  { id: "parse-rownumber", why: "row numbers taken from element order, not r=", edits: [[M, "const rowNumber = Number.isSafeInteger(declaredNumber) && declaredNumber > 0 ? declaredNumber : ordinal + 1;", "const rowNumber = ordinal + 1;"]], red: ["P13b"] },
  { id: "reader-empty", why: "the reader returns zero people instead of refusing", edits: [[M, 'reconciliationError("RECONCILIATION_WORKBOOK_EMPTY", "The roster read zero people; nothing is previewed or applied.", 400, { readCounts });', "void 0;"]], red: ["P8", "P32"] },
  // ---- preview / apply count assertions ----
  { id: "assert-empty", why: "preview/apply accept zero people", edits: [[M, "if (!Array.isArray(desired) || !desired.length) {", "if (false) {"]], red: ["M1"] },
  { id: "expected-compare", why: "expectedPeople not compared", edits: [[M, "if (expectedPeople !== desired.length) {", "if (false) {"]], red: ["M2", "M5", "R5", "R12", "R14"] },
  { id: "expected-validate", why: "module accepts a non-positive expectedPeople", edits: [[M, "if (!Number.isSafeInteger(expectedPeople) || expectedPeople <= 0) {", "if (false) {"]], red: ["M2i"] },
  { id: "counts-inconsistent", why: "counts that do not add up accepted (both clauses)", edits: [[M, "if (readCounts && (readCounts.people !== desired.length", "if (false && (readCounts.people !== desired.length"]], red: ["M4", "M4b"] },
  { id: "sheet-sum", why: "per-sheet people not required to sum to the people read", edits: [[M, "|| readCounts.sheets?.reduce((n, sheet) => n + Number(sheet.people || 0), 0) !== desired.length)) {", ")) {"]], red: ["M4b"] },
  { id: "counts-changed", why: "apply ignores counts that differ from the preview's", edits: [[M, "if ((preview.readCountsHash ?? null) !== (readCounts ? digestObject(readCounts) : null)) {", "if (false) {"]], red: ["M3"] },
  { id: "expected-recorded", why: "apply may drop or change the expected count its preview checked", edits: [[M, "if ((preview.expectedPeople ?? null) !== (expectedPeople ?? null)) {", "if (false) {"]], red: ["M6", "R12b"] },
  { id: "REJECT-ALL-assert", why: "preview/apply refuse EVERY roster (the twins catch it)", edits: [[M, "if (!Array.isArray(desired) || !desired.length) {", "if (true) {"]],
    // R8 is NOT red: every R8 value, null included, is refused by the route's own validation before the count guard.
    red: ["M1t", "M2", "M2t", "M2i", "M3", "M3t", "M4", "M4b", "M5", "M6", "M6t", "R1", "R5", "R6", "R7", "R10", "R12", "R12b", "R13", "R14", "R14t"] },
  { id: "REJECT-ALL-reader", why: "the reader refuses EVERY workbook as empty (the twins catch it)", edits: [[M, "  if (!desired.length) {", "  if (true) {"]],
    red: ["P1", "P1b", "P1t", "P2", "P3", "P3t", "P4", "P4t", "P5", "P6t", "P7t", "P8t", "P9", "P11t", "P13", "P13b", "P14", "P15", "P16", "P20t", "P20c", "P21", "P22", "P22b", "P23", "P24t", "P25t", "P29", "P29b", "P30", "P32t",
      "M1t", "M2", "M2t", "M2i", "M3", "M3t", "M4", "M4b", "M5", "M6", "M6t", "R1", "R5", "R6", "R7", "R10", "R12", "R12b", "R13", "R14", "R14t"] },
  // ---- route ----
  { id: "route-expected-validate", why: "route accepts any expectedPeople value", edits: [[S, 'if (expectedStated && (typeof expectedPeople !== "number" || !Number.isSafeInteger(expectedPeople) || expectedPeople <= 0)) {', "if (false) {"]], red: ["R8"] },
  { id: "route-apply-expected", why: "the route's apply stops passing expectedPeople", edits: [[S, "  readCounts: input.readCounts, expectedPeople: input.expectedPeople,", "  readCounts: input.readCounts, expectedPeople: null,"]], red: ["R6", "R12"] },
  { id: "route-rethrow", why: "the route hides the reader's named refusals", edits: [[S, "if (error instanceof AccountReconciliationError) throw error;", "void 0;"]], red: ["R2", "R3", "R4"] },
  { id: "route-readcounts", why: "the preview/apply response omits the per-sheet counts and the echo", edits: [[S, "    readCounts, expectedPeople,", "    readCounts: null, expectedPeople: null,"]], red: ["R1", "R6", "R7", "R10", "R13", "R14t"] },
  { id: "route-echo", why: "the preview does not echo the expected count", edits: [[S, "    readCounts, expectedPeople,", "    readCounts, expectedPeople: null,"]], red: ["R13", "R14t"] },
  { id: "route-exact-schema", why: "the route accepts fields outside the request schema", edits: [[S, "|| Object.keys(body).some((key) => !required.includes(key) && !optional.includes(key))) {", ") {"]], red: ["R9"] },
  // R11 asserts an ABSENCE (zero calls reached the Odoo trap). This is its positive control: one real call
  // from the route must be counted, or R11 is a counter nobody can reach and reads 0 forever.
  { id: "odoo-trap-control", why: "POSITIVE CONTROL for R11: the route makes one Odoo call", edits: [[S, "const input = reconciliationRequest(req);", "const input = reconciliationRequest(req); await fetch(process.env.ODOO_URL).catch(() => {});"]], red: ["R11"] },
  // ---- client ----
  { id: "REJECT-ALL-client", why: "the client refuses EVERY preview (the twins catch it)", edits: [[C, "if (!accounted) fail(", "if (true) fail("]], red: ["C6", "C8", "C8b", "C8t", "R14t"] },
  { id: "client-args-extra", why: "the client accepts arguments outside its contract (e.g. --apply)", edits: [[C, "|| args.length !== workbookArgs.length + expectedArgs.length", "|| false"]], red: ["C1"] },
  { id: "client-args-repeat", why: "the client accepts --expected-people twice", edits: [[C, "|| expectedArgs.length > 1", "|| false"]], red: ["C2"] },
  { id: "client-args-value", why: "the client's parser takes any value Number() can read (1e1, 0x10, 3.0)", edits: [[C, '|| (expectedArgs.length && !/^[1-9]\\d{0,5}$/.test(expectedArgs[0].slice("--expected-people=".length)))', "|| false"]], red: ["C9b"] },
  { id: "client-args", why: "the client refuses --expected-people", edits: [[C, 'const expectedArgs = args.filter((arg) => arg.startsWith("--expected-people="));', "const expectedArgs = [];"]], red: ["C3", "C9"] },
  { id: "client-request-expected", why: "the client never sends the operator's expected count", edits: [[C, "const prefix = Buffer.from(expectedPeople === null", "const prefix = Buffer.from(true"]], red: ["R14", "R14t"] },
  { id: "client-operator-number", why: "the client trusts the server's echo instead of the operator's number", edits: [[C, "if (expectedPeople !== null && (counts.people !== expectedPeople || payload.expectedPeople !== expectedPeople)) {", "if (false) {"]], red: ["C8", "C8b"] },
  { id: "client-refusal-print", why: "a refusal is not shown with its reason and counts", edits: [[C, "output(JSON.stringify({ refused: code, reason, ...(sheets ? { peopleRead: Number(refused.readCounts.people) || 0, sheets } : {}) }, null, 2));", "void 0;"]], red: ["R14"] },
  { id: "client-counts", why: "the client shows a preview that does not account for every person", edits: [[C, 'fail("PREVIEW_LEDGER_INVALID", "The preview does not account for every person it read.");', "void 0;"]], red: ["C4", "C5", "C7a", "C7b", "C7c", "C7d", "C7e", "C7f", "C7g", "C7h", "C7i"] },
  { id: "client-c-people", why: "client clause: at least one person", edits: [[C, "&& Number.isSafeInteger(counts.people) && counts.people >= 1", "&& Number.isSafeInteger(counts.people)"]], red: ["C7a"] },
  { id: "client-c-unique", why: "client clause: sheet names unique", edits: [[C, "&& new Set(sheetNames).size === sheetNames.length", ""]], red: ["C7g"] },
  { id: "client-c-sheet-people", why: "client clause: per-sheet people sum", edits: [[C, "&& counts.sheets.reduce((n, sheet) => n + sheet.people, 0) === counts.people", ""]], red: ["C5"] },
  { id: "client-c-sheet-skipped", why: "client clause: per-sheet skipped sum", edits: [[C, "&& counts.sheets.reduce((n, sheet) => n + sheet.skipped, 0) === counts.skipped", ""]], red: ["C7d"] },
  { id: "client-c-plan", why: "client clause: people = matched + creations", edits: [[C, "&& counts.people === matched.length + proposedCreations.length", ""]], red: ["C7b"] },
  { id: "client-c-skipped-list", why: "client clause: skipped total = rows listed", edits: [[C, "&& counts.skipped === payload.skipped.length", ""]], red: ["C7c"] },
  { id: "client-c-skipped-sheet", why: "client clause: a skipped row's sheet is listed", edits: [[C, "sheetNames.includes(row?.sheet) && ", ""]], red: ["C7e"] },
  { id: "client-c-skipped-row", why: "client clause: a skipped row carries its row number", edits: [[C, "Number.isSafeInteger(row?.row) && row.row > 0", "true"]], red: ["C7f"] },
  { id: "client-c-rowsseen", why: "client clause: rows seen can hold people + skipped", edits: [[C, "&& sheet.rowsSeen >= sheet.people + sheet.skipped", ""]], red: ["C7h"] },
  { id: "client-c-echo", why: "client clause: the server's echo equals the people read", edits: [[C, "&& (payload.expectedPeople === null || payload.expectedPeople === undefined || payload.expectedPeople === counts.people)", ""]], red: ["C7i"] },
];

// --only must name real mutants. A misspelled id used to grade nothing and exit 0 ("every mutant matched"), and
// `--only --allow-dirty` took the flag as the id list.
let only = null;
if (onlyArg !== null) {
  const ids = typeof onlyArg === "string" && !onlyArg.startsWith("--") ? onlyArg.split(",") : [];
  const unknown = ids.filter((id) => !MUTANTS.some((m) => m.id === id));
  if (!ids.length || ids.some((id) => !id) || unknown.length) {
    console.log(`COULD NOT LOOK: --only must name mutants in MUTANTS; got ${JSON.stringify(onlyArg ?? null)}${unknown.length ? `, unknown: ${unknown.map((id) => id || "(empty id)").join(",")}` : ""}`); process.exit(2);
  }
  only = new Set(ids);
}
// Every mutant edits something, and the files restored after each run are every file ANY mutant edits (derived,
// not a hand-kept list that a new mutant could fall outside of).
const editless = MUTANTS.filter((m) => !Array.isArray(m.edits) || !m.edits.length).map((m) => m.id);
if (editless.length) { console.log(`COULD NOT LOOK: mutants with no edits: ${editless.join(",")}`); process.exit(2); }
const EDITED = [...new Set(MUTANTS.flatMap((m) => m.edits.map(([file]) => file)))].sort();

// ---- a disposable copy of exactly what the matrix and the server need ----
// The copy lives UNDER node_modules/.cache so Node resolves the real dependencies by walking up — no link
// of any kind. (A junction to node_modules was used first; removing a worktree that held one followed it
// and emptied the real node_modules. Nothing here may create a link a recursive delete could follow.)
const cacheRoot = path.join(REPO, "node_modules", ".cache");
if (!fs.existsSync(path.join(REPO, "node_modules", "express"))) { console.log("COULD NOT LOOK: node_modules is not installed (run npm ci)"); process.exit(2); }
fs.mkdirSync(cacheRoot, { recursive: true });
copy = fs.mkdtempSync(path.join(cacheRoot, "roster-reader-mutants-"));
for (const dir of ["server", "shared"]) fs.cpSync(path.join(REPO, dir), path.join(copy, dir), { recursive: true });
fs.mkdirSync(path.join(copy, "docs/fixtures"), { recursive: true });
for (const f of ["package.json", "docs/roster-reader-empty-read-matrix.mjs", C, "docs/uid1723-account-reconciliation.mjs", "docs/fixtures/roster-reader-openpyxl.xlsx"]) fs.copyFileSync(path.join(REPO, f), path.join(copy, f));
const pristine = new Map(EDITED.map((f) => [f, fs.readFileSync(path.join(copy, f))]));
// The whole copy, file by file. A run may write outside the edited files (the server boots from this tree), and
// restoring only the edited files would leave that behind for the next mutant. So every run must end with the
// copy byte-identical to its state after the control run, not just the edited files.
// Directories are listed too, so an empty one left behind counts. A link is refused: it is never read through.
const treeDigest = () => {
  const entries = [];
  const walk = (dir) => { for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name); const rel = path.relative(copy, full).split(path.sep).join("/"); const st = fs.lstatSync(full);
    if (st.isSymbolicLink()) { console.log(`COULD NOT LOOK: a link appeared in the copy: ${rel} (never followed)`); process.exit(2); }
    if (st.isDirectory()) { entries.push(`${rel}/`); walk(full); } else if (!/^result-.*\.json$/.test(rel)) entries.push(`${rel}\0${sha(fs.readFileSync(full))}`);
  } };
  walk(copy); return sha(entries.sort().join("\n"));
};
// A run counts only if the matrix itself says it looked at everything: exit 0 or 1 (never 2 = could not
// look) and the full row set. The first version read the results file and ignored the exit code, and
// graded a run whose route section never started as green.
let fullRowCount = null;
// The matrix gets a bounded time per run (default 240 s). ROSTER_GRADER_MATRIX_TIMEOUT_MS overrides it, and must be a
// positive whole number, so a scenario can drive a hung matrix in seconds. A run that times out is could-not-look,
// with the reason named.
const MATRIX_TIMEOUT_MS = (() => { const v = process.env.ROSTER_GRADER_MATRIX_TIMEOUT_MS; if (v === undefined) return 240000;
  if (!/^[1-9]\d{0,6}$/.test(v)) { console.log(`COULD NOT LOOK: ROSTER_GRADER_MATRIX_TIMEOUT_MS must be a positive whole number of ms, got ${JSON.stringify(v)}`); process.exit(2); }
  return Number(v); })();
const run = (label) => {
  const out = path.join(copy, `result-${label}.json`);
  const r = spawnSync(process.execPath, [path.join(copy, "docs/roster-reader-empty-read-matrix.mjs"), "--subject", copy, "--json", out], { encoding: "utf8", timeout: MATRIX_TIMEOUT_MS });
  if (r.error && r.error.code === "ETIMEDOUT") return { couldNotLook: true, status: r.status, tail: `the matrix did not finish within ${MATRIX_TIMEOUT_MS} ms` };
  const tail = `${r.stdout}${r.stderr}`.slice(-600);
  if (!fs.existsSync(out) || ![0, 1].includes(r.status)) return { couldNotLook: true, status: r.status, tail };
  const results = JSON.parse(fs.readFileSync(out, "utf8")).results; fs.rmSync(out);
  if (fullRowCount !== null && results.length !== fullRowCount) return { couldNotLook: true, status: r.status, tail: `ran ${results.length}/${fullRowCount} rows` };
  return { status: r.status, red: results.filter((x) => !x.ok).map((x) => x.id), total: results.length };
};

console.log(`${uncommitted}grading ${head} in a copy at ${copy}`);
// Before anything is graded, the proof is graded: the shipped proof passes every case and each historical or
// broken proof fails exactly its predicted cases. A proof that cannot be seen failing proves nothing.
const proofTest = selfTestProof(); printSelfTest(proofTest);
if (!proofTest.ok) { console.log("COULD NOT LOOK: the liveness proof does not discriminate as predicted"); process.exit(2); }
// The object the self-test graded must be the one this grader calls: an export aliased to something else would
// otherwise be graded in name only.
const graded = proofTest.graded;
if (graded.applyEdit !== applyEdit || graded.landed !== landed || graded.proofShowsEdit !== proofShowsEdit || graded.renderProof !== renderProof) {
  console.log("COULD NOT LOOK: the object the proof self-test graded is not the one this grader calls"); process.exit(2);
}
const control = run("control");
if (control.couldNotLook || control.red.length || control.status !== 0) { console.log(`COULD NOT LOOK: the unmutated copy is not green (${JSON.stringify(control)})`); process.exit(2); }
fullRowCount = control.total;
console.log(`CONTROL: the unmutated copy passes ${control.total}/${control.total} rows, exit 0 (route section included)`);
const baseline = treeDigest();   // the copy as the control run left it: every later run must restore to exactly this

const outcomes = [];
for (const mutant of MUTANTS.filter((m) => !only || only.has(m.id))) {
  // apply every edit; each anchor must occur exactly once (single-line anchors, CRLF-agnostic)
  let live = true;
  for (const [file, anchor, replacement] of mutant.edits) {
    const p = path.join(copy, file); const bytes = fs.readFileSync(p); const text = bytes.toString("utf8");
    // A string edit writes the whole file back through UTF-8. An invalid byte would be rewritten outside the proof.
    if (!Buffer.from(text, "utf8").equals(bytes)) { console.log(`MUTANT ${mutant.id}: ${file} is not valid UTF-8; a string edit would rewrite bytes outside the proof`); live = false; break; }
    // The edit, its proof, the read-back and the independent check all come from mutation-proof.mjs. A mutant
    // whose proof does not show its own edit is COULD-NOT-LOOK, never graded.
    const edit = applyEdit(text, anchor, replacement);
    if (edit.live !== true) { console.log(`MUTANT ${mutant.id}: not applied in ${file} (${edit.reason})`); live = false; break; }
    fs.writeFileSync(p, edit.mutated);
    if (!landed(fs.readFileSync(p, "utf8"), edit.mutated)) { console.log(`MUTANT ${mutant.id}: the edit did not land in ${file}`); live = false; break; }
    if (!proofShowsEdit(edit.proof, text, edit.mutated)) { console.log(`MUTANT ${mutant.id}: its proof does not show its own edit in ${file}`); live = false; break; }
    console.log(`MUTANT ${mutant.id} (${mutant.why})\n  ${file} ${renderProof(edit.proof)}`);
  }
  // Several edits to one file could cancel out: the file graded must differ from pristine.
  const unchanged = live ? [...new Set(mutant.edits.map(([file]) => file))].filter((file) => fs.readFileSync(path.join(copy, file)).equals(pristine.get(file))) : [];
  if (unchanged.length) { console.log(`MUTANT ${mutant.id}: its edits leave ${unchanged.join(",")} unchanged`); live = false; }
  const result = live ? run(mutant.id) : { couldNotLook: true };
  for (const [file, bytes] of pristine) fs.writeFileSync(path.join(copy, file), bytes);
  if (treeDigest() !== baseline) { console.log(`COULD NOT LOOK: after ${mutant.id} the copy is not byte-identical to its state after the control run`); process.exit(2); }
  const want = [...mutant.red].sort(); const got = result.couldNotLook ? null : [...result.red].sort();
  const verdict = !live || result.couldNotLook ? "COULD-NOT-LOOK" : got.length === 0 ? "SURVIVED"
    : JSON.stringify(got) === JSON.stringify(want) ? "KILLED-EXACT" : "KILLED-DIFFERENT";
  const extra = got ? got.filter((x) => !want.includes(x)) : []; const missing = got ? want.filter((x) => !got.includes(x)) : want;
  outcomes.push({ id: mutant.id, verdict, extra, missing });
  // A could-not-look run says why (the matrix's last line, a timeout, a missing row), so the reason is on the page.
  const why = result.couldNotLook && result.tail ? `  (${String(result.tail).trim().split("\n").pop().slice(0, 160)})` : "";
  console.log(`  → ${verdict}  red: ${got ? got.join(",") || "(none)" : "—"}${extra.length ? `  EXTRA: ${extra.join(",")}` : ""}${missing.length && got ? `  MISSING: ${missing.join(",")}` : ""}${why}`);
}
removeTree(copy);
if (!fs.existsSync(path.join(REPO, "node_modules", "express"))) { console.log("COULD NOT LOOK: node_modules was damaged during grading"); process.exit(2); }
if (!outcomes.length) { console.log("COULD NOT LOOK: no mutant was graded"); process.exit(2); }
const exact = outcomes.filter((o) => o.verdict === "KILLED-EXACT").length;
// A --only run is labelled a subset, so it cannot be quoted as the grade.
console.log(`\n${uncommitted}${only ? `SUBSET (${outcomes.length} of ${MUTANTS.length} mutants, --only) ` : ""}mutation grade at ${head}: ${exact}/${outcomes.length} killed with exactly the predicted red set`
  + `; survived ${outcomes.filter((o) => o.verdict === "SURVIVED").length}; differed ${outcomes.filter((o) => o.verdict === "KILLED-DIFFERENT").length}`
  + `; could not look ${outcomes.filter((o) => o.verdict === "COULD-NOT-LOOK").length}`);
verdict = outcomes.some((o) => o.verdict === "COULD-NOT-LOOK") ? 2 : exact === outcomes.length ? 0 : 1;
process.exit(verdict);
