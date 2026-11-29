#!/usr/bin/env node
// Grades docs/mutation-proof.mjs's self-test by mutation. The self-test grades the proof; this grades the
// self-test. (Adapted from a sweep an adversarial round wrote against v2. That sweep found 41 behaviour-changing
// one-token mutants the v2 self-test could not see.)
//
// Every one-token or one-clause weakening inside the proof module's functions is written to a temp file and
// run, which runs the module's own self-test. A mutant the self-test still calls green is a SURVIVOR.
// Every survivor must appear in docs/mutation-proof-sweep-equivalents.json with the reason it cannot change
// behaviour. An unlisted survivor fails the sweep. A listed entry that no longer occurs is reported too, so
// the list cannot go stale in silence.
//
// Controls:
// - the unmutated copy must be green
// - a known-bad mutant (the checker returning true) must be killed
// - at least one mutant must be generated
// Nothing here writes to the repository.
//
//   node docs/mutation-proof-sweep.mjs     exit 0 every survivor listed as equivalent · 1 an unlisted survivor or a stale
//                                           equivalence entry · 2 could not look (any uncaught error included)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// Handlers first (round 4: the sweep never got the grader's round-3 fix). An uncaught error is could-not-look,
// exit 2, and the temp dir and its link are removed on every exit path.
let dir = null; let link = null;
process.on("exit", () => { if (link) { try { fs.rmdirSync(link); } catch { try { fs.unlinkSync(link); } catch { /* already gone */ } } } if (dir) fs.rmSync(dir, { recursive: true, force: true }); });
process.on("uncaughtException", (e) => { console.log(`COULD NOT LOOK: ${e && e.stack ? e.stack : e}`); process.exit(2); });
const SRC = path.join(REPO, "docs/mutation-proof.mjs");
const EQUIV = path.join(REPO, "docs/mutation-proof-sweep-equivalents.json");
let parse;
try { ({ parse } = createRequire(path.join(REPO, "package.json"))("@babel/parser")); } catch (e) { console.log(`COULD NOT LOOK: @babel/parser is not installed (${e.message}); run npm ci`); process.exit(2); }
const src = fs.readFileSync(SRC, "utf8");
const ast = parse(src, { sourceType: "module" });
const TARGETS = new Set(["applyEdit", "lineProof", "landed", "proofShowsEdit", "visible", "renderProof", "judge", "selfTestProof"]);
// Outside comments, the proof module's source must be printable ASCII (plus tab, CR, LF). Its cases hold
// invisible characters (NBSP, U+2028, BOM, zero-width, C1 controls) on purpose, and they must be written as
// escapes. Round 4 found them committed raw: a tool layer had decoded the escapes on the way in. The values were
// the same, but a reader saw nothing there, which is the very defect the render cases exist for.
{ const rawAt = []; for (let i = 0; i < src.length; i += 1) { const code = src.charCodeAt(i);
    if ((code > 0x7e || (code < 0x20 && code !== 9 && code !== 10 && code !== 13)) && !ast.comments.some((c) => i >= c.start && i < c.end)) rawAt.push(`L${src.slice(0, i).split("\n").length} U+${code.toString(16).padStart(4, "0")}`); }
  if (rawAt.length) { console.log(`COULD NOT LOOK: raw non-ASCII characters outside comments in the proof module (write them as escapes): ${rawAt.slice(0, 12).join(" ")}`); process.exit(2); } }

const isNode = (v) => v && typeof v === "object" && typeof v.type === "string";
function* walk(node, parent = null) {
  yield [node, parent];
  for (const key of Object.keys(node)) {
    if (["loc", "start", "end", "extra", "leadingComments", "trailingComments", "innerComments"].includes(key)) continue;
    const v = node[key];
    if (Array.isArray(v)) { for (const c of v) if (isNode(c)) yield* walk(c, node); } else if (isNode(v)) yield* walk(v, node);
  }
}
const ranges = [];
for (const stmt of ast.program.body) {
  const decl = stmt.type === "ExportNamedDeclaration" ? stmt.declaration : stmt;
  if (decl && decl.type === "FunctionDeclaration" && TARGETS.has(decl.id.name)) ranges.push({ name: decl.id.name, node: decl.body });
}
const missing = [...TARGETS].filter((t) => !ranges.some((r) => r.name === t));
if (missing.length) { console.log(`COULD NOT LOOK: functions not found in the proof module: ${missing.join(",")}`); process.exit(2); }

const text = (n) => src.slice(n.start, n.end);
const mutants = [];
// The key names the function, the line, the operator and the text, so an equivalence entry names ONE site, and
// goes stale (and is reported) when that line moves.
const lineOf = (offset) => src.slice(0, offset).split("\n").length;
const colOf = (offset) => offset - src.lastIndexOf("\n", offset - 1);
const add = (fn, n, rep, label) => { if (rep !== text(n)) mutants.push({ fn, start: n.start, end: n.end, rep, key: `${fn} @L${lineOf(n.start)}:${colOf(n.start)} | ${label}: ${JSON.stringify(text(n).slice(0, 90))} -> ${JSON.stringify(rep.slice(0, 90))}` }); };
const REL = ["<", "<=", ">", ">=", "===", "!=="];
const SWAP_PROPS = [["before", "after"], ["line", "length"], ["failed", "predicted"], ["kind", "detail"]];
const SWAP_IDS = [["original", "mutated"], ["a", "b"], ["endBefore", "endAfter"], ["anchor", "replacement"], ["at", "start"], ["text", "mutated"], ["table", "metaTable"]];
for (const { name, node } of ranges) {
  for (const [n, parent] of walk(node)) {
    switch (n.type) {
      case "LogicalExpression":
        add(name, n, text(n.left), "drop right operand"); add(name, n, text(n.right), "drop left operand");
        add(name, n, `${text(n.left)} ${n.operator === "||" ? "&&" : "||"} ${text(n.right)}`, "flip logical"); break;
      case "BinaryExpression":
        if (REL.includes(n.operator)) { for (const op of REL) if (op !== n.operator) add(name, n, `${text(n.left)} ${op} ${text(n.right)}`, `rel ${n.operator}->${op}`);
          add(name, n, "true", "cond->true"); add(name, n, "false", "cond->false"); }
        // Exact equality loosened the ways a truncating or trimming printer would get through (round 3: only
        // same-length or longer wrong values had ever been offered).
        if (n.operator === "===") {
          add(name, n, `String(${text(n.right)}).startsWith(${text(n.left)})`, "=== -> prefix");
          add(name, n, `String(${text(n.right)}).endsWith(${text(n.left)})`, "=== -> suffix");
          add(name, n, `String(${text(n.left)}).trimEnd() === String(${text(n.right)}).trimEnd()`, "=== -> trimEnd");
          // and the other direction (round 4): a value that EXTENDS the true one (a stale tail, an over-read line)
          add(name, n, `String(${text(n.left)}).startsWith(${text(n.right)})`, "=== -> extends");
          add(name, n, `String(${text(n.left)}).endsWith(${text(n.right)})`, "=== -> extends before");
          add(name, n, `String(${text(n.left)}).includes(${text(n.right)})`, "=== -> contains");
        }
        if (n.operator === "+" || n.operator === "-") { add(name, n, `${text(n.left)} ${n.operator === "+" ? "-" : "+"} ${text(n.right)}`, "flip arith"); add(name, n, text(n.left), "drop arith right"); }
        break;
      case "UnaryExpression": if (n.operator === "!") add(name, n, text(n.argument), "drop !"); break;
      case "NumericLiteral": add(name, n, String(n.value + 1), "num+1"); if (n.value > 0) add(name, n, String(n.value - 1), "num-1"); if (n.value !== 0) add(name, n, "0", "num->0"); break;
      case "RegExpLiteral": {   // round 4: one-token regex edits (a flag, a quantifier, a bound) went unseen
        const re = (pattern, flags) => `/${pattern}/${flags}`;
        if (!n.flags.includes("u")) add(name, n, re(n.pattern, `${n.flags}u`), "regex add u flag");
        if (n.pattern.includes("]")) add(name, n, re(n.pattern.replace("]", "]+"), n.flags), "regex class quantified +");
        if (n.pattern.includes("\\x7e")) add(name, n, re(n.pattern.replace("\\x7e", "\\x7f"), n.flags), "regex bound 7e -> 7f");
        if (n.pattern.includes("\\x20")) add(name, n, re(n.pattern.replace("\\x20", "\\x21"), n.flags), "regex bound 20 -> 21");
        if (n.pattern.includes("[^")) add(name, n, re(n.pattern.replace("[^", "["), n.flags), "regex drop negation");
        if (n.flags.includes("g")) add(name, n, re(n.pattern, n.flags.replace("g", "")), "regex drop g");
        break;
      }
      case "StringLiteral":
        if (n.value === "\n") add(name, n, '"\\r"', "lf->cr"); if (n.value === "\r") add(name, n, '"\\n"', "cr->lf");
        if (n.value === "string") add(name, n, '"object"', "typeof string->object"); if (n.value === "shipped") add(name, n, '"x"', "name shipped->x"); break;
      case "ConditionalExpression": add(name, n, text(n.consequent), "cond->consequent"); add(name, n, text(n.alternate), "cond->alternate"); break;
      case "IfStatement": add(name, n, ";", "delete if"); add(name, n.test, "false", "if-test->false"); add(name, n.test, "true", "if-test->true"); break;
      case "ReturnStatement": if (n.argument && n.argument.type === "BooleanLiteral") add(name, n.argument, String(!n.argument.value), "flip return"); break;
      case "BooleanLiteral": if (!(parent && parent.type === "ReturnStatement")) add(name, n, String(!n.value), "flip bool"); break;
      case "CallExpression":
        if (n.callee.type === "MemberExpression" && n.callee.property.name === "stringify") { add(name, n, `String(${n.arguments.map(text).join(", ")})`, "stringify->String"); add(name, n, `${text(n)}.slice(0, 170)`, "stringify cut at 170"); }
        if (n.callee.type === "Identifier" && n.callee.name === "visible") add(name, n, `${text(n)}.slice(0, 170)`, "visible cut at 170");
        if (n.callee.type === "MemberExpression" && n.callee.property.name === "replace") add(name, n, text(n.callee.object), "drop .replace");
        if (n.callee.type === "MemberExpression" && n.callee.property.name === "slice") {
          if (n.arguments.length === 2) add(name, n, `${text(n.callee.object)}.slice(${text(n.arguments[0])})`, "slice drop end");
          add(name, n, `${text(n.callee.object)}.slice(${n.arguments.map(text).join(", ")}).trim()`, "slice + trim"); }
        if (n.callee.type === "MemberExpression" && n.callee.property.name === "includes") add(name, n, "false", "includes->false");
        if (n.callee.type === "MemberExpression" && ["push", "filter", "some"].includes(n.callee.property.name)) add(name, n, "undefined", `${n.callee.property.name}->undefined`);
        break;
      case "AssignmentExpression": if (n.operator === "+=") add(name, n, `${text(n.left)} += 2`, "step 2"); break;
      case "MemberExpression": if (!n.computed) for (const [x, y] of SWAP_PROPS) { if (n.property.name === x) add(name, n.property, y, `prop ${x}->${y}`); if (n.property.name === y) add(name, n.property, x, `prop ${y}->${x}`); } break;
      case "Identifier":
        if (parent && parent.type === "MemberExpression" && parent.property === n && !parent.computed) break;
        if (parent && parent.type === "VariableDeclarator" && parent.id === n) break;
        if (parent && parent.type === "ObjectProperty" && (parent.shorthand || parent.key === n)) break;
        for (const [x, y] of SWAP_IDS) { if (n.name === x) add(name, n, y, `id ${x}->${y}`); if (n.name === y) add(name, n, x, `id ${y}->${x}`); }
        break;
      default: break;
    }
  }
}
const seen = new Set(); const unique = [];
for (const m of mutants) { const out = src.slice(0, m.start) + m.rep + src.slice(m.end); if (seen.has(out)) continue; seen.add(out); unique.push({ ...m, out }); }
if (!unique.length) { console.log("COULD NOT LOOK: no mutants generated"); process.exit(2); }

dir = fs.mkdtempSync(path.join(os.tmpdir(), "mutation-proof-sweep-"));
const runModule = (source, name, via = dir) => { const file = path.join(dir, `${name}.mjs`); fs.writeFileSync(file, source);
  const r = spawnSync(process.execPath, [path.join(via, `${name}.mjs`)], { encoding: "utf8", timeout: 8000 }); const out = `${r.stdout}${r.stderr}`;
  if (r.error && r.error.code === "ETIMEDOUT") return "timeout";
  if (/SyntaxError/.test(out)) return "syntax";
  // GREEN means what the grader acts on: the self-test's `ok`, i.e. exit 0. It does NOT mean the printout. A
  // mutant that prints BAD rows but still returns ok is accepted by the grader, so it must count as green here.
  // But a green that printed no self-test line ran nothing (round 4: through a link the CLI exited 0 silently).
  return r.status === 0 ? (/PROOF SELF-TEST:/.test(out) ? "green" : "silent") : "killed"; };
try {
  // Controls: the unmutated module is green; a checker that accepts everything is killed.
  if (runModule(src, "control-unmutated") !== "green") { console.log("COULD NOT LOOK: the unmutated proof module is not green"); process.exit(2); }
  // The same two, run through a directory link: the CLI must still run its self-test (Node resolves the entry
  // module's real path; argv[1] keeps the link).
  link = `${dir}-link`; fs.symlinkSync(dir, link, "junction");
  if (runModule(src, "control-via-link", link) !== "green") { console.log("COULD NOT LOOK: through a link, the proof module's CLI does not run its self-test"); process.exit(2); }
  // (Single-line anchors only: a Windows checkout of this file is CRLF.)
  const badAnchor = "  if (!proof) return false;";
  if (src.split(badAnchor).length !== 2) { console.log("COULD NOT LOOK: the known-bad control's anchor does not occur exactly once"); process.exit(2); }
  if (runModule(src.split(badAnchor).join("  return true;"), "control-accept-all") !== "killed") { console.log("COULD NOT LOOK: the known-bad control mutant (a checker accepting every proof) was not killed"); process.exit(2); }
  if (runModule(src.split(badAnchor).join("  return true;"), "control-accept-all-via-link", link) !== "killed") { console.log("COULD NOT LOOK: through a link, the known-bad control mutant was not killed"); process.exit(2); }
  // Second order: a mutant that keeps the self-test green on a CORRECT module may still have broken the
  // self-test's verdict path. For example, `ok` forced true only shows when there is a problem to miss. So each
  // survivor is re-run with a known fault injected. If its self-test stays green through ANY of them, it cannot
  // see that fault, and the mutant is killed. The injections change data only, never the mutated functions.
  const INJECT = [
    ["tier-1 misprediction", '"no-void-check": { impl: { ...shipped, applyEdit: editWithout("void") }, fails: ["VOID"] },', '"no-void-check": { impl: { ...shipped, applyEdit: editWithout("void") }, fails: ["TWICE"] },'],
    ["tier-2 misprediction", '"judge-no-vacuous": { judge: judgeWithout("vacuous"), fails: ["META-VACUOUS"] },', '"judge-no-vacuous": { judge: judgeWithout("vacuous"), fails: ["META-EXACT"] },'],
    ["empty control", "  shipped: { impl: shipped, fails: [] },", '  shipped: { impl: shipped, fails: [] },\n  "inj-empty": { impl: shipped, fails: [] },'],
    ["vacuous case", "export const PROOF_CASES = [", 'export const PROOF_CASES = [\n  { id: "INJ-VACUOUS", run: () => true },'],
    ["shipped predicts a failure", "  shipped: { impl: shipped, fails: [] },", '  shipped: { impl: shipped, fails: ["VOID"] },'],
    // Ten problems at once: a verdict that reads the COUNT loosely (String(n).endsWith(0)) is only wrong at n = 10, 20, ...
    ["ten problems at once", "  shipped: { impl: shipped, fails: [] },", `  shipped: { impl: shipped, fails: [] },\n${Array.from({ length: 10 }, (_, k) => `  "inj-empty-${k}": { impl: shipped, fails: [] },`).join("\n")}`],
    // A control failing MORE than predicted, and nothing else wrong: CHECK-NULL-PROOF stays predicted by
    // checker-no-null-guard, so the only problem is the over-failure. (Round 3: judge's exact rule loosened to
    // "every predicted failure happened" passed all five injections above.)
    ["over-failure", '"checker-always-true": { impl: { ...shipped, proofShowsEdit: () => true }, fails: CHECKS },', '"checker-always-true": { impl: { ...shipped, proofShowsEdit: () => true }, fails: CHECKS.filter((id) => id !== "CHECK-NULL-PROOF") },'],
  ];
  for (const [label, from] of INJECT) if (src.split(from).length !== 2) { console.log(`COULD NOT LOOK: injection anchor for "${label}" does not occur exactly once`); process.exit(2); }
  // The injections themselves must be seen refusing on the UNMUTATED module first.
  for (const [label, from, to] of INJECT) if (runModule(src.split(from).join(to), "control-inject") !== "killed") { console.log(`COULD NOT LOOK: the unmutated self-test does not refuse the injected ${label}`); process.exit(2); }
  const tally = { killed: 0, byInjection: 0, syntax: 0, timeout: 0 }; const survivors = [];
  unique.forEach((m, i) => {
    // For a mutant, exit 0 is green whether or not it printed: the grader acts on `ok`, not on the printout.
    const isGreen = (v) => v === "green" || v === "silent";
    const v = runModule(m.out, `m${String(i).padStart(4, "0")}`);
    if (!isGreen(v)) { tally[v] += 1; return; }
    const blind = INJECT.find(([, from, to]) => m.out.split(from).length === 2 && isGreen(runModule(m.out.split(from).join(to), `m${i}-inj`)));
    if (blind) tally.byInjection += 1; else survivors.push(m.key);
  });
  const listed = fs.existsSync(EQUIV) ? JSON.parse(fs.readFileSync(EQUIV, "utf8")) : [];
  // A "display text only" equivalence is a claim about WHERE the site is. Re-check it on every run: the site
  // must sit inside a `detail:` template string in the current source.
  const srcLines = src.split("\n");
  const notInDetail = listed.filter((e) => /^display text only/.test(e.reason)).filter((e) => {
    const m = e.key.match(/@L(\d+):(\d+)/); if (!m) return true; const before = (srcLines[m[1] - 1] || "").slice(0, m[2] - 1);
    return !(/detail: `/.test(before) && (before.split("`").length - 1) % 2 === 1 && /\$\{[^}]*$/.test(before)); });
  if (notInDetail.length) { console.log(`COULD NOT LOOK: ${notInDetail.length} "display text only" equivalence(s) no longer sit in a detail template:\n  ${notInDetail.map((e) => e.key).join("\n  ")}`); process.exit(2); }
  const listedKeys = new Set(listed.map((e) => e.key));
  const unlisted = survivors.filter((k) => !listedKeys.has(k));
  const stale = listed.filter((e) => !survivors.includes(e.key));
  console.log(`${unique.length} mutants over ${[...TARGETS].join(", ")}: killed ${tally.killed} by the self-test, ${tally.byInjection} by an injected fault it could not see, ${tally.timeout} by timeout; ${tally.syntax} syntax errors; survived ${survivors.length} (${survivors.length - unlisted.length} listed as equivalent)`);
  for (const k of unlisted) console.log(`  UNLISTED SURVIVOR ${k}`);
  for (const e of stale) console.log(`  STALE EQUIVALENCE (no longer survives) ${e.key}`);
  console.log(unlisted.length ? `SWEEP: ${unlisted.length} survivor(s) the self-test cannot see and nobody has shown equivalent` : `SWEEP: every surviving mutant is listed as equivalent, with its reason${stale.length ? `; ${stale.length} stale entr${stale.length === 1 ? "y" : "ies"} to remove` : ""}`);
  process.exitCode = unlisted.length || stale.length ? 1 : 0;
} finally { /* the exit handler removes the temp dir and its link on every path, process.exit included */ }
