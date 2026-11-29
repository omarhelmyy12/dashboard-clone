// Rule 8, PRE-EXTRACTION GATE — derive a view block's dependency list from the AST.
//
//   node tools/block-deps.mjs <view>        e.g. node tools/block-deps.mjs projects
//
// Run this BEFORE writing the component. It prints exactly what the block needs from App, so the
// props/actions list is derived rather than guessed.
//
// WHY. `closings` was mapped by grepping a hardcoded suspect list, `formatDate` was not on it, and the
// extraction shipped a blank screen (`ReferenceError: formatDate is not defined`) that the build, a
// fresh load, and the view mounting on an empty company all failed to catch. A suspect list encodes
// what you already believe. This encodes what the code does.
//
// THE BOUNDARY IS FOUND BY THE PARSER, NOT BY HEURISTIC — and that is not fussiness:
//   * "start -> next `{activePage ===` minus 1" is WRONG. Shell markup sits BETWEEN view blocks, so it
//     silently swallows code the view does not own. It is the defect that misfiled `engDelete` into
//     projects in the old Appendix A script, and it bit again here: for `projects` it swept in 143
//     lines of SHELL (the engSetupModal modal + the whole TaskPanel aside) — which would have polluted
//     the dependency list and could have dragged the task panel into the view.
//   * Brace-matching the source is also wrong: comments, regex literals and JSX text carry unbalanced
//     braces.
// So: parse App.jsx, find the `activePage === "<view>" && X` LogicalExpression, and take X's exact
// source range. The parser already knows where the block ends; nothing else reliably does.
//
// Then classify each name against the corrected §4 before writing the component:
//   * App state that must survive navigation -> value+setter PROP (usage-local is NOT enough)
//   * a fresh object/array every render (currentUser, un-memoized derivations) -> NEVER a raw prop:
//     pass a primitive/precomputed boolean, or memoize it in App first (Rule 5) — otherwise
//     React.memo is dead weight (Rule 3). If it is view-only, move it IN (computed inside the view is
//     harmless; passed to one is memo theatre).
//   * a handler that writes App-owned state, or a pure helper -> the stable ActionsContext
//     (watch TDZ: a `const` declared below the bag needs the second actionsImpl refresh)
//   * used only by this block, and provably unobservable on a revisit -> may go view-local
import { readFileSync } from "node:fs";
import { parse } from "@babel/parser";
import _traverse from "@babel/traverse";
const traverse = _traverse.default ?? _traverse;

const view = process.argv[2];
if (!view) { console.error("usage: node tools/block-deps.mjs <view>   (e.g. projects)"); process.exit(64); }

const src = readFileSync("src/App.jsx", "utf8");
const ast = parse(src, { sourceType: "module", plugins: ["jsx"] });

// Find `activePage === "<view>" && <expr>` and keep <expr>'s exact range.
let node = null;
traverse(ast, {
  LogicalExpression(path) {
    const { left, operator, right } = path.node;
    if (operator !== "&&") return;
    if (left.type !== "BinaryExpression" || left.operator !== "===") return;
    if (left.left.type !== "Identifier" || left.left.name !== "activePage") return;
    if (left.right.type !== "StringLiteral" || left.right.value !== view) return;
    if (!node) node = right;          // the first one is the render site; the nav ternaries come later
  },
});
if (!node) { console.error(`no \`activePage === "${view}" && …\` found`); process.exit(1); }

const startLine = node.loc.start.line, endLine = node.loc.end.line;
let block = src.slice(node.start, node.end);

// If the block is an IIFE — (() => { … })() — analyse its BODY, so its own locals count as bound.
const isIife = node.type === "CallExpression" && (node.callee.type === "ArrowFunctionExpression" || node.callee.type === "FunctionExpression");
const probe = isIife
  ? `const Probe = () => ${src.slice(node.callee.start, node.callee.end)};`
  : `const Probe = () => (\n${block}\n);`;

let past;
try { past = parse(probe, { sourceType: "module", plugins: ["jsx"] }); }
catch (e) { console.error("PARSE ERROR:", e.message); process.exit(1); }

const GLOBALS = new Set([
  "React","Number","String","Boolean","Object","Array","Math","JSON","Date","Set","Map","Promise","RegExp","Error",
  "window","document","localStorage","fetch","console","FileReader","Blob","URL","navigator","setTimeout",
  "isNaN","isFinite","parseInt","parseFloat","undefined","NaN","Infinity","confirm","alert","prompt",
]);

let globals = [];
const called = new Set();
traverse(past, {
  Program(p) { globals = Object.keys(p.scope.globals).sort(); },
  CallExpression(p) { if (p.node.callee.type === "Identifier") called.add(p.node.callee.name); },
});
const deps = globals.filter((g) => !GLOBALS.has(g));

console.log(`block: src/App.jsx:${startLine}-${endLine}  (${endLine - startLine + 1} lines${isIife ? ", IIFE — its body's locals are bound" : ""})`);
console.log(`\nDEPENDENCY LIST — ${deps.length} identifiers this block needs from App:\n`);
for (const d of deps) console.log(`  ${d}${called.has(d) ? "()" : ""}`);
console.log(`\nEvery one must become a prop, an action, an import, or move in with the view.`);
console.log(`Nothing here may be dismissed because "the page renders" — an identifier used only in a`);
console.log(`conditionally-rendered path (a drill, a modal) is not exercised until that path renders.`);
