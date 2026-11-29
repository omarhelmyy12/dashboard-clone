// R-34f — EVERY EMISSION SITE IN THE PARTITION FILE, AND WHICH OF THEM RENDER A MODEL.
//
// WHY THIS EXISTS. R-34e closed the seam between the check and the screen at ONE site — the
// per-position table — and then shipped a paragraph naming the single residual it had thought of. It had
// not swept for the pattern. A parser sweep finds the same shape at several more sites, and one of them
// (the per-name verdict tag) inverts a LIVE verdict: it can clear `completeOwnTask` and accuse a healthy
// capability instead, at 34/34 exit 0.
//
// That is this project's oldest failure, one level up: R-34 itself opened with an input count taken from
// a stale comment, and the comment survived four rounds as a premise. A bound stated before the
// measurement is how it happens. So the bound is now COMPUTED, here, and the sentence in the subject is
// written from this output rather than ahead of it.
//
// THE PATTERN, STATED STRUCTURALLY so it is a property rather than a list someone remembered:
//
//   an emission is MODEL-RENDERING iff it is lexically inside an iteration AND the text it emits is
//   derived from that iteration's own binding.
//
// Such a site computes what the operator reads per iteration, downstream of every comparison. An
// emission of a value that was computed once and compared — the shape R-34e moved the table to — is not
// model-rendering, because the emitted value is the checked value.
//
// Run: node docs/r34f-emission-sweep.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SUBJECT = path.join(APP, "docs", "r30-vocabulary-partition.mjs");
const require = createRequire(path.join(APP, "package.json"));
const parser = require("@babel/parser");
const t = require("@babel/types");

let pass = 0, fail = 0;
function check(label, want, got) {
  const ok = JSON.stringify(want) === JSON.stringify(got);
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) console.log(`      want ${JSON.stringify(want)}\n      got  ${JSON.stringify(got)}`);
}

const SRC = fs.readFileSync(SUBJECT, "utf8");
const ast = parser.parse(SRC, { sourceType: "module" });

// Walk carrying the ancestor stack, so "inside which iteration" is answered structurally.
function walk(node, cb, stack = []) {
  if (!node || typeof node.type !== "string") return;
  cb(node, stack);
  const next = stack.concat(node);
  for (const k of t.VISITOR_KEYS[node.type] || []) {
    const v = node[k];
    if (Array.isArray(v)) { for (const c of v) walk(c, cb, next); } else walk(v, cb, next);
  }
}

const ITER_METHODS = new Set(["map", "forEach", "flatMap", "filter", "reduce", "some", "every"]);

// The binding names an iteration introduces: `for (const p of xs)` -> p ; xs.map((p, i) => …) -> p, i
function iterationBindings(node, stack) {
  const names = [];
  if (t.isForOfStatement(node) || t.isForInStatement(node)) {
    walk(node.left, (n) => { if (t.isIdentifier(n)) names.push(n.name); });
  } else if (t.isForStatement(node) && node.init) {
    walk(node.init, (n) => { if (t.isIdentifier(n)) names.push(n.name); });
  } else if (t.isArrowFunctionExpression(node) || t.isFunctionExpression(node)) {
    const parent = stack[stack.length - 1];
    if (t.isCallExpression(parent) && t.isMemberExpression(parent.callee)
        && t.isIdentifier(parent.callee.property) && ITER_METHODS.has(parent.callee.property.name)
        && parent.arguments[0] === node) {
      for (const p of node.params) walk(p, (n) => { if (t.isIdentifier(n)) names.push(n.name); });
    }
  }
  return names;
}

// ── R-34g: ONE CLASSIFIER, CALLED TWICE ──────────────────────────────────────────
//
// R-34f wrote this classification TWICE — once over the subject, once over the control — so the control
// guarded a copy of the thing under test. Breaking only the subject's copy left the control green and
// reported MODEL-RENDERING: 0 from a classifier that could no longer classify: 4 passed, exit 0.
// Breaking only the control's copy fired the control while the bound row still passed. The comment
// below says this control exists because 'zero is what a broken classifier also reports'; with two
// copies it did not prevent that. One function now serves both, so there is no copy to break singly.
function classify(tree, text) {
  const out = [];
  walk(tree, (n, stack) => {
    if (!t.isCallExpression(n)) return;
    const c = n.callee;
    if (!t.isMemberExpression(c) || !t.isIdentifier(c.object, { name: "console" })) return;
    const method = t.isIdentifier(c.property) ? c.property.name : "?";
    // every iteration binding in scope at this emission
    const bindings = [];
    for (let i = 0; i < stack.length; i += 1) bindings.push(...iterationBindings(stack[i], stack.slice(0, i)));
    // does the emitted text reference one of them?
    let derives = false;
    for (const a of n.arguments) walk(a, (x) => { if (t.isIdentifier(x) && bindings.includes(x.name)) derives = true; });
    out.push({
      line: n.loc.start.line, method,
      inIteration: bindings.length > 0,
      bindings: [...new Set(bindings)],
      modelRendering: bindings.length > 0 && derives,
      src: text.split("\n")[n.loc.start.line - 1].trim().slice(0, 96),
    });
  });
  return out.sort((a, b) => a.line - b.line);
}
const sites = classify(ast, SRC);
const inIter = sites.filter((s) => s.inIteration);
const rendering = sites.filter((s) => s.modelRendering);

console.log(`\n── EMISSION SITES IN ${path.basename(SUBJECT)} ──────────────────────────────────────────`);
console.log(`  total emissions            : ${sites.length}`);
console.log(`  inside an iteration        : ${inIter.length}`);
console.log(`  MODEL-RENDERING            : ${rendering.length}   (in an iteration AND derived from its binding)`);
console.log("\n── THE MODEL-RENDERING SITES ────────────────────────────────────────────────────────");
for (const s of rendering) console.log(`  :${String(s.line).padStart(4)}  [${s.bindings.join(",")}]  ${s.src}`);

// NON-VACUITY. A sweep that parsed nothing would report zero rendering sites and read as a clean bill.
check("PRECONDITION — emissions were found at all (a failed parse must not read as 'no sites')",
  true, sites.length >= 20);

// POSITIVE CONTROL, because the goal state is ZERO and zero is what a broken classifier also reports.
// The first version asserted `inIter.length > 0` — the tree's CURRENT state, not this file's property —
// so it went red the moment the subject was cleaned, which is the wrong direction for a check to move.
// Instead the classifier is run against a synthetic source carrying one emission of each kind, and must
// separate them. A sweep that flags nothing is then distinguishable from a file that contains nothing.
// R-34h — THE CONTROL MUST EXERCISE EVERY BRANCH OF THE CLASSIFIER, NOT ONE OF THEM.
//
// R-34g collapsed two classifier copies into one and wrote, just below, that breaking the single walk
// turns this control red. MEASURED FALSE. The control planted its flagged emission inside a `for...of`
// and nothing else, so the ITER_METHODS branch of iterationBindings was never consulted while
// classifying it. Deleting `map` from ITER_METHODS blinds the classifier to every `.map` callback —
// which is how every table in the subject is built — and with a real model-rendering emission planted
// in a `.map` callback the file still reported MODEL-RENDERING: 0, both control rows GREEN, exit 0.
// A control over one branch is not a control over the function.
//
// The control source is GENERATED from ITER_METHODS: one flagged emission per method, both loop forms,
// and one emission of a compared value that must NOT be flagged. The expected counts below are PINNED
// LITERALS and are deliberately NOT derived from ITER_METHODS — a control generated from the same set
// it validates would shrink together with it and stay green, which is the R-34g defect one level down.
const CONTROL_ITER_LINES = [...ITER_METHODS].map((m) =>
  "rows." + m + "((q) => { console.log(`  ${q.key} " + m + " rendered`); return true; });");
const CONTROL_SRC = [
  "const rows = [{ key: 1, line: \"a\" }];",
  "for (const p of rows) { console.log(`  ${p.key} for-of rendered`); }",
  "for (let i = 0; i < rows.length; i += 1) { console.log(`  ${i} for rendered`); }",
  ...CONTROL_ITER_LINES,
  "const table = rows.map((p) => p.line).join(\"x\");",
  "console.log(table);",                                                   // emission of a compared value: must NOT be
].join("\n");
const cAst = parser.parse(CONTROL_SRC, { sourceType: "module" });
// THE SAME FUNCTION the subject went through. Breaking it turns this control red, which is the whole
// point of having one — and is graded by a mutant rather than asserted here.
const cSites = classify(cAst, CONTROL_SRC);
const cFlagged = cSites.filter((s) => s.modelRendering).map((s) => s.line);
const cUnflagged = cSites.filter((s) => !s.modelRendering).map((s) => s.line);

// The vocabulary is PINNED. Adding or removing an iteration method must be stated here, deliberately —
// which is what stops the control and the thing it controls from moving together.
check("the classifier's iteration vocabulary is the pinned one — a method added or removed must be stated",
  { methods: ["every", "filter", "flatMap", "forEach", "map", "reduce", "some"] },
  { methods: [...ITER_METHODS].sort() });

// Lines 2 and 3 are the two loop forms; 4-10 are one emission per iteration method; 12 is the emission
// of a compared value. POSITIONS are pinned, not just counts, so a control that flags the wrong site
// cannot pass on arithmetic.
check("POSITIVE CONTROL — the classifier flags a model-rendering emission in EVERY iteration form it claims to handle",
  { flagged: [2, 3, 4, 5, 6, 7, 8, 9, 10] }, { flagged: cFlagged });
check("...and does NOT flag the emission of a compared value beside it (a sweep that flags everything buries findings)",
  { unflagged: [12] }, { unflagged: cUnflagged });

// THE BOUND. Asserted as a NUMBER so a new model-rendering emission added later fails this file rather
// than being noticed by whoever happens to read the output.
// R-34h — PINNED, not read from the environment. This was `Number(process.env.R34F_EXPECT ?? 0)`, and
// the grader spawns its children with `{ ...process.env }`: with a real model-rendering emission
// present, `R34F_EXPECT=1` made this file exit 0 — measured. A bound the environment can move is not a
// bound, and the fix is to delete the knob rather than to check it.
const EXPECTED_RENDERING = 0;
check(`no emission renders a model inside an iteration — every operator-visible line is emitted from a value that was compared`,
  { modelRendering: EXPECTED_RENDERING }, { modelRendering: rendering.length });

console.log(`\n${pass} passed, ${fail} failed  (${pass + fail} assertions)`);
process.exit(fail ? 1 : 0);
