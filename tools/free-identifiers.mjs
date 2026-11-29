// Rule 8 — enumerate a view's FREE IDENTIFIERS exactly, and check each resolves to a binding.
//
//   node tools/free-identifiers.mjs [ViewName ...]     default: every src/components/views/*.jsx
//   exit 0 = every identifier resolves · exit 1 = unresolved (a ReferenceError waiting to render)
//
// Run this BEFORE the browser on every extraction — a pre-extraction gate, not a post-crash autopsy.
//
// WHY IT EXISTS. `closings` was mapped by grepping a HARDCODED SUSPECT LIST
// (closingMatrix|closingDrill|engagements|…). `formatDate` was not on the list, so the scan said
// "clean" and the extraction shipped a blank screen. A suspect list encodes WHAT YOU ALREADY BELIEVE;
// this encodes WHAT THE CODE DOES. It found FOUR missing, not one: formatDate, editedOdooTasks,
// todayStr, renderStageGroups.
//
// AND WHY "IT RENDERS" IS NOT A SUBSTITUTE. All four lived in the drill-panel path, which only renders
// with real engagement data. vite build passed; a fresh load rendered; the view even MOUNTED on a
// company with no data. A check that cannot fail is not evidence — the same reason
// parity-by-construction is not evidence.
//
// WHY EXACT, AND WHY NOT REGEX. Three versions were built; the first two were worse than useless:
//   v1  regex, CALL position only -> reported "ok" while editedOdooTasks/todayStr were missing (value
//       refs, equally fatal). HALF A CHECK IS FALSE CONFIDENCE.
//   v2  regex, every identifier   -> 21-74 false positives per view (JSX tags, attribute names,
//       regex-literal alternates). Noise trains you to ignore the tool.
//   v3  hand-walked AST -> 0 false positives, caught all four. But its binding set was FLAT: it asked
//       "does this name exist anywhere in the file?", so a name used OUTSIDE its block scope would
//       pass. Approximate leaves gaps that exact does not.
// This is v4: @babel/traverse computes real lexical scopes, and `programScope.globals` IS the exact
// set of identifiers referenced but never bound. Not an approximation of the answer — the answer.
// Cost: ~20 lines and a few hundred ms, on deps the project already has.
import { readFileSync, readdirSync } from "node:fs";
import { parse } from "@babel/parser";
import _traverse from "@babel/traverse";
const traverse = _traverse.default ?? _traverse;

const DIR = "src/components/views";
const args = process.argv.slice(2);
const files = args.length ? args.map((n) => (n.endsWith(".jsx") ? n : n + ".jsx")) : readdirSync(DIR).filter((f) => f.endsWith(".jsx"));

// Resolvable at runtime with no local binding. Anything NOT here and NOT bound is a real finding.
const GLOBALS = new Set([
  "React","Number","String","Boolean","Object","Array","Math","JSON","Date","Set","Map","WeakMap","Promise","RegExp","Error",
  "window","document","localStorage","sessionStorage","fetch","console","FileReader","Blob","URL","URLSearchParams",
  "navigator","setTimeout","clearTimeout","setInterval","clearInterval","requestAnimationFrame",
  "isNaN","isFinite","parseInt","parseFloat","undefined","NaN","Infinity","globalThis","structuredClone",
  "AbortSignal","Event","KeyboardEvent","HTMLElement","Node","alert","confirm","prompt","process",
]);

let anyProblem = false;
for (const file of files) {
  const comp = file.replace(/\.jsx$/, "");
  let ast;
  try {
    ast = parse(readFileSync(`${DIR}/${file}`, "utf8"), { sourceType: "module", plugins: ["jsx"], errorRecovery: false });
  } catch (e) {
    console.log(`?? ${comp.padEnd(14)} PARSE ERROR — ${e.message}`);
    anyProblem = true; continue;
  }

  let globals = null, called = new Set();
  traverse(ast, {
    Program(path) {
      // EXACT: every identifier referenced in this module that resolves to no binding in any
      // enclosing scope. Babel already excludes property accesses (a.b, a?.b), object keys, JSX
      // attribute names and JSX element names — the very things the regex versions choked on.
      globals = Object.keys(path.scope.globals).sort();
    },
    CallExpression(path) {
      if (path.node.callee.type === "Identifier") called.add(path.node.callee.name);
    },
  });

  const missing = globals.filter((g) => !GLOBALS.has(g));
  if (!missing.length) { console.log(`ok ${comp.padEnd(14)} every identifier resolves to a binding`); continue; }
  anyProblem = true;
  console.log(`!! ${comp.padEnd(14)} ${missing.length} UNRESOLVED:`);
  for (const m of missing) console.log(`     ${m}${called.has(m) ? "   <- called: certain ReferenceError" : ""}`);
}

console.log(anyProblem
  ? "\n!! Unresolved identifiers — each is a ReferenceError on whatever render path uses it.\n   Resolve each to a prop, an action, an import, or a local. Do NOT dismiss one because\n   'the page loads': it may sit in a conditionally-rendered path (a drill, a modal) that only\n   real data reaches. That is exactly how the closings blank screen shipped."
  : "\nAll views: every identifier resolves to a prop, action, import, or local.");
process.exit(anyProblem ? 1 : 0);
