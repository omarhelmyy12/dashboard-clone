#!/usr/bin/env node
// memo-deps.mjs — prove a useMemo's dep array is COMPLETE, from the AST.
//
// Why this exists: a missing dep ships STALE DATA SILENTLY. It is invisible to §6 (render counts
// look fine — that's the point of a memo), invisible to the build, and invisible to Rule 8 (every
// identifier resolves; that gate checks RESOLUTION, not FRESHNESS). It is only visible if you
// happen to click the exact stimulus that changes the missing input. That is not a check, it is a
// coin flip. So: enumerate the callback's free identifiers exactly, and force every one into a
// bucket. Anything unclassified is a FAIL — the tool must not be able to shrug.
//
// Exit 0 = every memo's closure accounted for. Exit 1 = a dep is missing or a name is unclassified.
import { readFileSync } from "node:fs";
import { parse } from "@babel/parser";
import _traverse from "@babel/traverse";
const traverse = _traverse.default || _traverse;

const FILE = process.argv[2] || "src/App.jsx";
const src = readFileSync(FILE, "utf8");
const ast = parse(src, { sourceType: "module", plugins: ["jsx"] });

// Names that are legitimately NOT deps. Each needs a REASON, not just membership — a bare
// allow-list is how my Rule 8 v1 blessed `editedOdooTasks` and went half-blind.
const GLOBALS = new Set(["Object", "Array", "Number", "String", "Math", "JSON", "Boolean", "Date", "Set", "Map", "console", "isNaN", "parseInt", "parseFloat"]);

// Module-level bindings (imports + top-level consts/functions) — these cannot change per render,
// so a memo may read them without listing them. Program-scope bindings are exactly that set;
// component state (useState/useMemo) lives in the App FUNCTION scope, not here.
const moduleScope = new Set();
traverse(ast, {
  Program(path) {
    for (const name of Object.keys(path.scope.bindings)) moduleScope.add(name);
  },
});

const targets = process.argv.slice(3);
const results = [];

traverse(ast, {
  VariableDeclarator(path) {
    const id = path.node.id;
    const init = path.node.init;
    if (id?.type !== "Identifier") return;
    if (!init || init.type !== "CallExpression") return;
    if (init.callee?.name !== "useMemo") return;
    if (targets.length && !targets.includes(id.name)) return;

    const [cb, depsNode] = init.arguments;
    if (!cb || !depsNode) return results.push({ name: id.name, fatal: "no dep array" });
    const deps = depsNode.type === "ArrayExpression"
      ? depsNode.elements.map((e) => (e?.type === "Identifier" ? e.name : `<${e?.type}>`))
      : [`<${depsNode.type}>`];

    // Free identifiers of the callback = every referenced name whose BINDING lives outside the
    // callback but inside the component. NOT scope.globals: Babel only populates `globals` on the
    // Program scope, so asking a nested callback for it returns {} and every memo looks
    // dependency-free — a checker that always says ok. Resolve each reference to its binding scope
    // instead, and compare that scope against the callback's.
    const cbPath = path.get("init").get("arguments")[0];
    const freeSet = new Set();
    const localSet = new Set();
    cbPath.traverse({
      ReferencedIdentifier(idPath) {
        const name = idPath.node.name;
        const binding = idPath.scope.getBinding(name);
        if (!binding) { freeSet.add(name); return; }          // unbound → builtin/module
        // Bound inside the callback itself (params, local consts, loop vars) → not a dep.
        if (binding.scope === cbPath.scope || binding.scope.path.isDescendant?.(cbPath)
            || cbPath.isAncestor?.(binding.scope.path)) { localSet.add(name); return; }
        freeSet.add(name);
      },
    });
    const free = [...freeSet].filter((n) => !localSet.has(n)).sort();

    // A component-scope HELPER may be excluded from deps only if its own transitive closure is
    // already covered — i.e. it reads nothing that could change without a listed dep changing.
    // "It's a pure helper" is an ASSERTION; this computes it. If a helper secretly closes over
    // state that is not a dep, excluding it ships stale data — the exact silent failure this
    // commit exists to prevent.
    const closureOf = (name, seen = new Set()) => {
      if (seen.has(name)) return [];                      // recursion guard
      seen.add(name);
      const binding = path.scope.getBinding(name);
      if (!binding) return [];
      const bp = binding.path;
      let fnPath = null;
      if (bp.isFunctionDeclaration()) fnPath = bp;
      else if (bp.isVariableDeclarator()) {
        const init = bp.get("init");
        if (init.isArrowFunctionExpression() || init.isFunctionExpression()) fnPath = init;
      }
      if (!fnPath) return [`${name} (not a function — cannot prove stable)`];
      const inner = new Set(), innerLocal = new Set();
      fnPath.traverse({
        ReferencedIdentifier(idPath) {
          const n = idPath.node.name;
          const b = idPath.scope.getBinding(n);
          if (b && (b.scope === fnPath.scope || fnPath.isAncestor?.(b.scope.path))) { innerLocal.add(n); return; }
          inner.add(n);
        },
      });
      const problems = [];
      for (const n of inner) {
        if (innerLocal.has(n) || GLOBALS.has(n) || moduleScope.has(n) || deps.includes(n)) continue;
        const b = path.scope.getBinding(n);
        const isFn = b && (b.path.isFunctionDeclaration()
          || (b.path.isVariableDeclarator() && (b.path.get("init").isArrowFunctionExpression() || b.path.get("init").isFunctionExpression())));
        if (isFn) problems.push(...closureOf(n, seen)); // recurse ONCE — propagate a nested helper's own uncovered reads
        else problems.push(`${name} → reads component-scope '${n}' (not a dep)`);
      }
      return problems;
    };

    const buckets = { deps: [], module: [], builtin: [], pureHelper: [], UNCLASSIFIED: [] };
    for (const name of free) {
      if (deps.includes(name)) buckets.deps.push(name);
      else if (GLOBALS.has(name)) buckets.builtin.push(name);
      else if (moduleScope.has(name)) buckets.module.push(name);
      else {
        const problems = closureOf(name);
        if (problems.length) buckets.UNCLASSIFIED.push(`${name}: ${problems.join("; ")}`);
        else buckets.pureHelper.push(name);   // PROVEN: closure ⊆ deps ∪ module ∪ builtins
      }
    }
    // A dep that isn't actually read is not a correctness bug, but it IS a lie about the closure.
    const unused = deps.filter((d) => !free.includes(d) && !d.startsWith("<"));
    results.push({ name: id.name, line: path.node.loc.start.line, deps, free, buckets, unused });
  },
});

let fail = false;
for (const r of results) {
  if (r.fatal) { console.log(`FATAL ${r.name}: ${r.fatal}`); fail = true; continue; }
  const bad = r.buckets.UNCLASSIFIED;
  const status = bad.length ? "FAIL" : "ok  ";
  if (bad.length) fail = true;
  console.log(`${status} ${r.name}  (:${r.line})`);
  console.log(`       deps      [${r.deps.join(", ")}]`);
  console.log(`       free      ${r.free.length ? r.free.join(", ") : "(none)"}`);
  console.log(`       in-deps   ${r.buckets.deps.join(", ") || "-"}`);
  console.log(`       module    ${r.buckets.module.join(", ") || "-"}`);
  console.log(`       pure-fn   ${r.buckets.pureHelper.join(", ") || "-"}   (closure ⊆ deps∪module∪builtin — PROVEN)`);
  if (r.unused.length) console.log(`       ⚠ dep not read: ${r.unused.join(", ")}`);
  if (bad.length) console.log(`       ✗ UNCLASSIFIED (potential missing dep): ${bad.join(", ")}`);
}
if (!results.length) { console.log("no matching useMemo found — check the name"); process.exit(1); }
process.exit(fail ? 1 : 0);
