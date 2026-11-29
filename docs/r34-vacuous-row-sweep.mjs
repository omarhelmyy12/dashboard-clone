// R-34b — THE SELF-SWEEP: which `check()` rows cannot fail, and which rows nothing grades.
//
// An audit of R-34 found two rows that were true for every possible input. Both had been reviewed by
// eye more than once. Eyes are not the instrument for this, so here is one.
//
// IT ASKS THE PARSER, NOT A REGEX. A regex over `check(...)` re-implements JavaScript's argument
// grammar and drifts from it — always permissively, because the cases it fails to parse are the ones
// it silently skips. @babel/parser is already a dependency of the harness this sweeps, and it is the
// same parser Node uses.
//
// TWO INDEPENDENT QUESTIONS, and the second is the one that actually found the defects:
//
//   1. VACUITY — is a row's `want` the same expression as its `got`? Then the comparator stringifies
//      two identical values and the row is unconditionally true.
//
//   2. GRADED — does any mutant in r34-partition-mutation.mjs name this row? R-34's grader contained
//      zero occurrences of `perPosition`, `storeRoles`, or either flagged row, and THE TWO UNGRADED
//      SECTIONS ARE EXACTLY WHERE THE TWO VACUOUS ROWS WERE. A row nothing mutates is a row nobody
//      has seen fail, which is the condition under which vacuity survives review.
//
// ── WHAT THIS SWEEP STRUCTURALLY CANNOT FIND ─────────────────────────────────────────────────────
//
// Question 1 detects SYNTACTIC identity. It cannot detect a SEMANTIC tautology written as two
// different expressions — and one of the two audited rows was exactly that shape:
//
//     defectRegions.filter((r) => !r.partitionCaught)     // where defectRegions is already !healthy
//                                                        // and partitionCaught IS !healthy
//
// Those operands are textually different, so this sweep reports that row as clean. It was not. Proving
// that class requires evaluating the predicates, not comparing their source. The honest reading of a
// green run here is therefore: "no row compares a literally identical pair of expressions", which is
// narrower than "no row is vacuous". A green sweep is not a completeness claim and must never be cited
// as one. Question 2 is the partial backstop — the semantic tautology WAS in the ungraded set.
//
// Run: node docs/r34-vacuous-row-sweep.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(APP, "package.json"));
const parser = require("@babel/parser");
const t = require("@babel/types");
const generate = require("@babel/generator").default;

const SUBJECT = path.join(APP, "docs", "r30-vocabulary-partition.mjs");
const GRADER = path.join(APP, "docs", "r34-partition-mutation.mjs");
const CONTROL = path.join(APP, "docs", "fixtures", "r34-sweep-control.mjs");
const BRANCH_DOC = path.join(APP, "docs", "branches", "t1-r34-vocabulary-partition.md");

let pass = 0, fail = 0;
function check(label, want, got) {
  const ok = JSON.stringify(want) === JSON.stringify(got);
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) console.log(`      want ${JSON.stringify(want)}\n      got  ${JSON.stringify(got)}`);
}

function walk(node, cb) {
  if (!node || typeof node.type !== "string") return;
  if (cb(node) === false) return;
  for (const k of t.VISITOR_KEYS[node.type] || []) {
    const v = node[k];
    if (Array.isArray(v)) { for (const c of v) walk(c, cb); } else walk(v, cb);
  }
}

// A label may be a string or a template literal; the static quasis are what a mutant can match on, so
// the runtime-interpolated parts are replaced by a marker rather than guessed at.
function labelText(node) {
  if (node?.type === "StringLiteral") return node.value;
  if (node?.type === "TemplateLiteral") return node.quasis.map((q) => q.value.cooked).join("${}");
  return null;
}
const norm = (node) => generate(node, { comments: false, compact: true }).code;

// Returns one entry per `check(label, want, got)` call site.
function rowsOf(file) {
  const ast = parser.parse(fs.readFileSync(file, "utf8"), { sourceType: "module" });
  const rows = [];
  walk(ast, (n) => {
    if (n.type === "CallExpression" && n.callee?.type === "Identifier" && n.callee.name === "check" && n.arguments.length >= 3) {
      const [label, want, got] = n.arguments;
      rows.push({ line: n.loc.start.line, label: labelText(label), want: norm(want), got: norm(got) });
    }
    return true;
  });
  return rows;
}

// ── QUESTION 1: VACUITY ──────────────────────────────────────────────────────────────────────────
console.log("── QUESTION 1: does any row compare an expression against itself? ───────────────────\n");

// THE CONTROL RUNS FIRST, AND IT IS NOT TOLD THE ANSWER. It carries one planted row and one sound one,
// written in the same style; the sweep must return exactly the planted one. A sweep that finds nothing
// would otherwise report every file as clean and read as reassuring.
const controlRows = rowsOf(CONTROL);
const controlFlagged = controlRows.filter((r) => r.want === r.got);
console.log(`  control fixture: ${controlRows.length} rows parsed, ${controlFlagged.length} flagged`);
for (const r of controlFlagged) console.log(`      :${r.line}  ${r.label}`);
check("POSITIVE CONTROL — the sweep finds the planted vacuous row in the control fixture, unaided",
  { rows: 2, flagged: 1 }, { rows: controlRows.length, flagged: controlFlagged.length });
check("...and does NOT flag the sound row beside it (a sweep that flags everything buries real findings)",
  { flaggedLabelContains: "the count asserted with the predicate" },
  { flaggedLabelContains: controlFlagged[0]?.label?.includes("the count asserted with the predicate")
      ? "the count asserted with the predicate" : `UNEXPECTED: ${controlFlagged[0]?.label ?? "none"}` });

const subjectRows = rowsOf(SUBJECT);
const subjectFlagged = subjectRows.filter((r) => r.want === r.got);
console.log(`\n  ${path.basename(SUBJECT)}: ${subjectRows.length} rows parsed, ${subjectFlagged.length} flagged`);
for (const r of subjectFlagged) console.log(`      :${r.line}  ${r.label}`);
check(`no row in ${path.basename(SUBJECT)} compares an identical pair of expressions — ${subjectRows.length} rows read from the parser`,
  { rows: subjectRows.length, sameExpressionBothSides: [] },
  { rows: subjectRows.length, sameExpressionBothSides: subjectFlagged.map((r) => `:${r.line}`) });

// ── QUESTION 2: IS EVERY ROW GRADED? ─────────────────────────────────────────────────────────────
console.log("\n── QUESTION 2: which rows does no mutant name? ──────────────────────────────────────\n");

// The mutants' targets are read from the grader's own source, so this cannot drift from what the
// grader actually runs.
const graderSrc = fs.readFileSync(GRADER, "utf8");
const graderAst = parser.parse(graderSrc, { sourceType: "module" });
// R-34g — A MUTANT IS READ AS A WHOLE, AND ONLY IF IT TARGETS THIS SUBJECT.
//
// This walk used to collect every `expect` string anywhere in the grader, flat, with no notion of
// which mutant it belonged to or which file that mutant edits. R-34g added four mutants that grade
// docs/r34f-emission-sweep.mjs instead of this subject, and one of them — `expect: "PRECONDITION"` —
// matched SEVEN preconditions in the partition file by substring, crediting all seven as graded. The
// coverage figure moved 23 ungraded → 16 on the strength of a mutant that never touches this file.
// That is the reassuring direction, which is the direction that survives review.
//
// The grader already declares its target: a mutant carrying `sweep:` edits the sweep. So ASK it,
// rather than matching labels and hoping. Mutants are collected as objects, and one that targets
// another file contributes nothing here.
// WHICH MUTANT KEY EDITS WHICH FILE, and DENY BY DEFAULT. `keys.includes("sweep")` would work today
// and fail silently the next time a target is added — in the over-crediting direction, which is the
// one that survives review. An unclassified key is an ERROR here, so the round that adds a `vacuous:`
// target cannot ship until it says where that key points.
const KEY_TARGET = {
  id: "meta", note: "meta", expect: "meta", only: "meta", mustSurvive: "meta", expectStop: "meta",
  pairedDelta: "meta", store: "meta",
  subject: "local", subject2: "local", constants: "local", serverAppend: "local",
  sweep: "foreign",
};
const targets = [];
const unclassified = new Set();
let mutantsSeen = 0, foreignSkipped = 0;
walk(graderAst, (n) => {
  if (n.type !== "ObjectExpression") return true;
  const props = n.properties.filter((p) => p.type === "ObjectProperty");
  const keys = props.map((p) => p.key?.name);
  if (!keys.includes("id")) return true;                       // not a mutant literal
  mutantsSeen += 1;
  for (const k of keys) if (!(k in KEY_TARGET)) unclassified.add(k);
  if (keys.some((k) => KEY_TARGET[k] === "foreign")) { foreignSkipped += 1; return true; }
  for (const p of props) {
    if (["expect", "pairedDelta"].includes(p.key?.name) && p.value?.type === "StringLiteral") targets.push(p.value.value);
  }
  return true;
});
check("PRECONDITION — the grader's mutant targets were parsed (an empty list would report every row as ungraded)",
  true, targets.length >= 5);
// A mutant that grades another file must not be counted as coverage of this one. Asserted as a pair so
// a walk that stops recognising mutants altogether cannot report a clean separation.
// Deny by default, stated as a row rather than as a comment.
check("every mutant key is CLASSIFIED — an unknown key must not be silently read as grading this subject",
  { unclassified: [] }, { unclassified: [...unclassified].sort() });
check("PRECONDITION — mutants that grade a DIFFERENT subject were recognised and excluded",
  { mutantsFound: true, foreignExcluded: true },
  { mutantsFound: mutantsSeen > targets.length, foreignExcluded: foreignSkipped > 0 });
console.log(`  ${mutantsSeen} mutant(s) in the grader; ${foreignSkipped} grade another file and are excluded here`);

// A row counts as graded when some mutant names it. Rows that fail only as collateral are NOT counted:
// collateral is what made the store-walk row look covered for as long as it did.
const ungraded = subjectRows.filter((r) => !targets.some((tgt) => r.label && r.label.includes(tgt)));
console.log(`  ${targets.length} mutant target(s); ${subjectRows.length - ungraded.length} of ${subjectRows.length} rows named by one\n`);
console.log("  rows no mutant names (reported, not failed — not every row needs its own mutant):");
for (const r of ungraded) console.log(`      :${String(r.line).padStart(3)}  ${(r.label || "").slice(0, 92)}`);

// The two rows the audit found are the load-bearing ones, so they are asserted BY NAME. A count would
// let a future edit drop one mutant and add another somewhere harmless without anything going red.
const MUST_BE_GRADED = ["every position examined exactly once", "reports a defect in every region the RULE calls one"];
check("the two rows the audit found vacuous are each named by a mutant, by name rather than by count",
  { graded: MUST_BE_GRADED },
  { graded: MUST_BE_GRADED.filter((needle) => targets.some((tgt) => needle.includes(tgt) || tgt.includes(needle))) });

// ── R-34c: THE DOC'S STATED FIGURE, CHECKED AGAINST THE INSTRUMENT THAT PRODUCES IT ─────────────
//
// The branch document said "25 of 34 rows named by no mutant" while this sweep printed 24. The figure
// had been TRANSCRIBED, and adding one mutant moved the instrument's answer without moving the prose.
// That is the line-21 defect class exactly: a stated number drifting from the code it describes, in a
// document the next round reads as a premise.
//
// A markdown file cannot read itself, so the check runs in the other direction: the instrument parses
// the document's claim and asserts it against its own count. The doc can still be edited freely; it
// just cannot disagree with this run and stay green.
const docText = fs.readFileSync(BRANCH_DOC, "utf8");
const claim = /\*\*(\d+) of (\d+) rows named by no mutant\*\*/.exec(docText);
check("PRECONDITION — the branch doc's ungraded-rows claim was found (a missing claim must not pass as agreement)",
  true, Boolean(claim));
check("the branch document's stated ungraded-row figure matches THIS run — a transcribed number cannot drift again",
  { ungraded: ungraded.length, ofRows: subjectRows.length },
  { ungraded: claim ? Number(claim[1]) : null, ofRows: claim ? Number(claim[2]) : null });

console.log(`\n${pass} passed, ${fail} failed  (${pass + fail} assertions)`);
console.log(`  SCOPE: syntactic identity only. A semantic tautology written as two different`);
console.log(`  expressions is NOT detected here — see the header. This is not a completeness claim.`);
process.exit(fail ? 1 : 0);
