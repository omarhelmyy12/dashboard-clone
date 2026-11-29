#!/usr/bin/env node
// The mutation grader's proof that an edit is live, made gradable.
//
// Standing rule (operator, 2026-09-19): the proof itself is graded. The grader's first proof printed "the first
// line containing the replacement text". An empty replacement matched line 1 of the file, "true" matched an
// unrelated line, and `includes("")` could never fail. A 70/70 grade carried four false printed proofs. It
// survived because its subject kept being right.
//
// Version 3. Versions 1 and 2 localised the change inside a line: windows, placements, slide ranges,
// before/after context and truncation markers. Two adversarial rounds confirmed 9 defects each, and a sweep of
// v2 left 41 behaviour-changing one-token mutants that its self-test could not see. The localisation was too
// clever to grade. v3 drops it.
//
//   EDIT   An anchor is non-empty and single-line (no "\n", no "\r") and occurs exactly once, by position, so
//          overlapping occurrences count. A replacement is a single-line string, and may be empty (a deletion).
//          The edit must change the text. Edits are sliced, never String.replace, so "$" is not a pattern.
//   PROOF  A single-line edit changes exactly one line. The proof is that line, whole, before and after, with
//          its 1-based number. The printer takes it by offsets from the anchor's position.
//   CHECK  proofShowsEdit takes nothing from the anchor or the printer. It splits both texts on "\n" and
//          requires all of:
//          - the same number of lines
//          - EXACTLY one differing line
//          - the proof naming that line, with both versions exactly
//          A proof made only of unchanged bytes is impossible: its two versions would be equal.
//   RENDER The printed form escapes every code unit outside printable ASCII as \uXXXX (JSON.stringify alone
//          leaves NBSP, U+2028 and zero-width characters raw). Nothing is trimmed or cut, and JSON.parse gives
//          the line back.
//
// selfTestProof() grades it in two tiers.
// - Tier 1: every PROOF_CASE runs against every implementation. The shipped one passes all of them. Each
//   negative control breaks one thing and must fail EXACTLY its predicted cases.
// - Tier 2: the verdict logic (`judge`) is graded the same way, with META_CASES against broken judges.
// selfTestProof returns the object it graded, so the grader can check that this is the object it calls.
// docs/mutation-proof-sweep.mjs mutates this file token by token and reports every mutant the self-test
// misses.
//
//   node docs/mutation-proof.mjs     runs the self-test alone: exit 0 discriminates as predicted, 1 otherwise
import fs from "node:fs";
import { fileURLToPath } from "node:url";

// ---- the shipped edit, proof, read-back check, checker and rendering -------------------------------------
export function applyEdit(text, anchor, replacement) {
  if (typeof anchor !== "string" || anchor === "") return { live: false, reason: "empty anchor" };
  if (typeof replacement !== "string") return { live: false, reason: "no replacement" };
  if (anchor.includes("\n")) return { live: false, reason: "the anchor contains a line feed" };
  if (anchor.includes("\r")) return { live: false, reason: "the anchor contains a carriage return" };
  if (replacement.includes("\n")) return { live: false, reason: "the replacement contains a line feed" };
  if (replacement.includes("\r")) return { live: false, reason: "the replacement contains a carriage return" };
  // Exactly once BY POSITION. A split count misses overlapping occurrences ("0, 0" twice in "0, 0, 0").
  const at = text.indexOf(anchor);
  if (at < 0) return { live: false, reason: "anchor occurs 0 times" };
  if (text.indexOf(anchor, at + 1) >= 0) return { live: false, reason: "anchor occurs more than once (overlapping occurrences count)" };
  const mutated = text.slice(0, at) + replacement + text.slice(at + anchor.length);
  if (mutated === text) return { live: false, reason: "the edit changes nothing" };
  return { live: true, mutated, proof: lineProof(text, mutated, at) };
}

// The edited line, by offsets. At at = 0, lastIndexOf("\n", -1) inspects [0], which is the anchor's first
// character, never a line feed. (Looking in the MUTATED text instead is v2's offset-0 bug: a deleted first line
// leaves a line feed at [0].)
export function lineProof(original, mutated, at) {
  let line = 1; for (let i = 0; i < at; i += 1) if (original[i] === "\n") line += 1;
  const start = original.lastIndexOf("\n", at - 1) + 1;
  const endBefore = original.indexOf("\n", at); const endAfter = mutated.indexOf("\n", start);
  return { line, before: original.slice(start, endBefore < 0 ? original.length : endBefore), after: mutated.slice(start, endAfter < 0 ? mutated.length : endAfter) };
}

export function landed(onDisk, mutated) { return onDisk === mutated; }

export function proofShowsEdit(proof, original, mutated) {
  if (!proof) return false;
  const a = original.split("\n"); const b = mutated.split("\n");
  if (a.length !== b.length) return false;
  const differing = []; for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) differing.push(i);
  if (differing.length !== 1) return false;
  const i = differing[0];
  return proof.line === i + 1 && proof.before === a[i] && proof.after === b[i];
}

// JSON.stringify escapes only ASCII control characters, '"' and '\'. It prints NBSP, U+2028, zero-width and
// combining characters raw, so a live edit could print as two identical-looking lines. Every code unit
// outside printable ASCII is therefore escaped as \uXXXX. That is still lossless: JSON.parse gives the line back.
function visible(s) { return JSON.stringify(s).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`); }
export function renderProof(proof) { return `line ${proof.line}: ${visible(proof.after)}\n    was: ${visible(proof.before)}`; }

// ---- tier 1: the cases --------------------------------------------------------------------------------------
// An implementation is { applyEdit, landed, proofShowsEdit, renderProof }. A case passes only when run === true.
const LONG = `${"x".repeat(300)}OLD${"y".repeat(60)}\n`;
const RUN = `Q${"a".repeat(200)}Z`;
const MID = "const value = compute(alpha, beta);\n";
const E = "keep\nif (x && y) go();\nlast\n";            // the checker cases' real edit: line 2
const accepted = (impl, t, anchor, replacement) => { const r = impl.applyEdit(t, anchor, replacement); return r.live === true && impl.proofShowsEdit(r.proof, t, r.mutated) === true; };
const dead = (impl, t, anchor, replacement) => impl.applyEdit(t, anchor, replacement).live !== true;
// A bad proof, refused. The edit is made with the SHIPPED applyEdit; only the checker is the implementation's.
const refuses = (impl, t, anchor, replacement, bad) => { const r = applyEdit(t, anchor, replacement); return impl.proofShowsEdit(bad(r.mutated), t, r.mutated) === false; };

export const PROOF_CASES = [
  // acceptance: a legitimate edit is live and its proof accepted
  { id: "TWIN", run: (impl) => { const t = "const a = 1;\nif (x && y) go();\n"; const r = impl.applyEdit(t, "x && y", "false");
      return r.live === true && r.mutated === "const a = 1;\nif (false) go();\n" && impl.proofShowsEdit(r.proof, t, r.mutated) === true && impl.landed(r.mutated, r.mutated) === true; } },
  { id: "TWIN-CRLF", run: (impl) => accepted(impl, "const a = 1;\r\n  if (x && y) go();\r\n", "x && y", "false") },
  { id: "WHOLE-LINE-DELETE", run: (impl) => accepted(impl, "#!/usr/bin/env node\nconst ok = a\n  && b\n  && c;\n", "  && b", "") },
  { id: "MID-DELETE", run: (impl) => accepted(impl, MID, "alpha, ", "") },
  { id: "EOL-DELETE", run: (impl) => accepted(impl, "const x = a && b\n", " && b", "") },
  { id: "OFFSET-0", run: (impl) => accepted(impl, "#!/usr/bin/env node\nconst a = 1;\n", "#!/usr/bin/env node", "") },
  { id: "LAST-LINE", run: (impl) => accepted(impl, "a\nbee", "bee", "b") },
  { id: "LAST-LINE-LONGER", run: (impl) => accepted(impl, "a\nb", "b", "bee") },                      // the edited last line grows
  { id: "LEADING-BLANK-LINE", run: (impl) => accepted(impl, "\nkeep\nif (x && y) go();\n", "x && y", "false") },   // the file starts with "\n"
  { id: "TAB-BEFORE", run: (impl) => accepted(impl, "\tkeep\nif (x && y) go();\n", "x && y", "false") },          // a tab is not a line break
  { id: "ONE-CHAR-EOL", run: (impl) => accepted(impl, "ab\ncd\n", "d", "e") },                          // a one-character anchor ending its line
  { id: "WHITESPACE-ANCHOR", run: (impl) => accepted(impl, "a\n\t\tb\n", "\t\t", " ") },                // an anchor of whitespace only
  { id: "EOF-WHITESPACE", run: (impl) => accepted(impl, "a = 1;  ", "1;  ", "1;") },                    // only trailing whitespace at EOF changes
  { id: "PREPEND-EDIT", run: (impl) => accepted(impl, "x = 1;\n", "x", "yx") },                           // the edited text ends with the original
  { id: "SLIDE", run: (impl) => accepted(impl, RUN, "Qa", "Q") },
  { id: "EARLY-TRUE", run: (impl) => accepted(impl, "if (x === true) go();\nconst ok = a && b;\n", "a && b", "true") },
  { id: "LONG-LINE", run: (impl) => accepted(impl, LONG, "OLD", "NEW") },
  { id: "DOLLAR", run: (impl) => { const r = impl.applyEdit("a = f(x);\n", "f(x)", "g($&)"); return r.live === true && r.mutated === "a = g($&);\n"; } },
  // not a live edit
  { id: "VOID", run: (impl) => dead(impl, "abc\nxyz\n", "xyz", "xyz") },
  { id: "TWICE", run: (impl) => dead(impl, "a && b\na && b\n", "a && b", "true") },
  { id: "OVERLAP", run: (impl) => dead(impl, "const grid = [0, 0, 0];\n", "0, 0", "1, 1") },            // twice, overlapping
  { id: "OVERLAP-ADJACENT", run: (impl) => dead(impl, "x = aaa;\n", "aa", "b") },                       // the second occurrence starts one after the first
  { id: "ABSENT", run: (impl) => dead(impl, "abc\n", "zzz", "y") },
  { id: "EMPTY-ANCHOR", run: (impl) => dead(impl, "ab", "", "x") },             // "ab".split("") gives count 1
  { id: "NON-STRING-ANCHOR", run: (impl) => dead(impl, "ab\n", undefined, "x") && dead(impl, "5\n", 5, "x") },
  { id: "NO-REPLACEMENT", run: (impl) => dead(impl, "ab\n", "a", undefined) && dead(impl, "ab\n", "a", 5) },
  { id: "ANCHOR-LF", run: (impl) => dead(impl, "a\nb\n", "a\nb", "c") },
  { id: "ANCHOR-CR", run: (impl) => dead(impl, "a\r\nb\n", "a\r", "c") },
  { id: "REPLACEMENT-LF", run: (impl) => dead(impl, "ab\n", "b", "c\nd") },
  { id: "REPLACEMENT-CR", run: (impl) => dead(impl, "ab\n", "b", "c\r") },
  { id: "NOT-LANDED", run: (impl) => { const r = applyEdit("a\nb\n", "b", "c");
      return impl.landed("a\nb\n", r.mutated) === false && impl.landed("a\nzzz\n", r.mutated) === false
        && impl.landed("", r.mutated) === false && impl.landed(r.mutated.slice(0, -1), r.mutated) === false        // empty and truncated read-backs
        && impl.landed(`${r.mutated}stale`, r.mutated) === false && impl.landed(`\ufeff${r.mutated}`, r.mutated) === false; } },   // and LONGER ones: a stale tail, a BOM
  // the checker refuses a bad proof of a real edit
  { id: "CHECK-WRONG-NUMBER", run: (impl) => refuses(impl, E, "x && y", "false", (m) => ({ line: 3, before: "if (x && y) go();", after: "if (false) go();" })) },
  { id: "CHECK-WRONG-NUMBER-LOW", run: (impl) => refuses(impl, E, "x && y", "false", () => ({ line: 1, before: "if (x && y) go();", after: "if (false) go();" })) },
  { id: "CHECK-WRONG-NUMBER-SIMILAR", run: (impl) => {   // the edit is on line 21: lines 2 and 1 share a digit, and "21" is a string
      const t = `${Array.from({ length: 25 }, (_, k) => (k === 20 ? "if (x && y) go();" : `line ${k + 1};`)).join("\n")}\n`;
      return [2, 1, "21"].every((line) => refuses(impl, t, "x && y", "false", () => ({ line, before: "if (x && y) go();", after: "if (false) go();" }))); } },
  { id: "CHECK-UNCHANGED-LINE", run: (impl) => refuses(impl, E, "x && y", "false", () => ({ line: 1, before: "keep", after: "keep" })) },
  { id: "CHECK-WRONG-BEFORE", run: (impl) => refuses(impl, E, "x && y", "false", () => ({ line: 2, before: "if (x && z) go();", after: "if (false) go();" })) },
  { id: "CHECK-WRONG-BEFORE-LOW", run: (impl) => refuses(impl, E, "x && y", "false", () => ({ line: 2, before: "if (x && a) go();", after: "if (false) go();" })) },
  { id: "CHECK-WRONG-AFTER", run: (impl) => refuses(impl, E, "x && y", "false", () => ({ line: 2, before: "if (x && y) go();", after: "if (true) go();" })) },
  { id: "CHECK-WRONG-AFTER-LOW", run: (impl) => refuses(impl, E, "x && y", "false", () => ({ line: 2, before: "if (x && y) go();", after: "if (a) go();" })) },
  { id: "CHECK-SWAPPED", run: (impl) => refuses(impl, E, "x && y", "false", () => ({ line: 2, before: "if (false) go();", after: "if (x && y) go();" })) },
  { id: "CHECK-TRIMMED-CRLF", run: (impl) => refuses(impl, "keep\r\n  if (x && y) go();\r\n", "x && y", "false", () => ({ line: 2, before: "  if (x && y) go();\r", after: "if (false) go();" })) },
  { id: "CHECK-TRIMEND-CRLF", run: (impl) => refuses(impl, "keep\r\n  if (x && y) go();\r\n", "x && y", "false", () => ({ line: 2, before: "  if (x && y) go();\r", after: "  if (false) go();" })) },   // only the "\r" is missing
  { id: "CHECK-BEFORE-TRIMEND-CRLF", run: (impl) => refuses(impl, "keep\r\n  if (x && y) go();\r\n", "x && y", "false", () => ({ line: 2, before: "  if (x && y) go();", after: "  if (false) go();\r" })) },   // before lacks its "\r"
  // wrong values that are strict prefixes or suffixes of the true line (v1's truncation class)
  { id: "CHECK-AFTER-EMPTY", run: (impl) => refuses(impl, E, "x && y", "false", () => ({ line: 2, before: "if (x && y) go();", after: "" })) },
  { id: "CHECK-AFTER-CUT", run: (impl) => refuses(impl, E, "x && y", "false", () => ({ line: 2, before: "if (x && y) go();", after: "if (false) go()" })) },
  { id: "CHECK-AFTER-SUFFIX", run: (impl) => refuses(impl, E, "x && y", "false", () => ({ line: 2, before: "if (x && y) go();", after: "f (false) go();" })) },
  // wrong values that run PAST the true line (an over-reading printer), in both directions and both fields
  { id: "CHECK-BEFORE-OVERREAD", run: (impl) => refuses(impl, E, "x && y", "false", () => ({ line: 2, before: "if (x && y) go();\nlast", after: "if (false) go();" })) },
  { id: "CHECK-BEFORE-PREREAD", run: (impl) => refuses(impl, E, "x && y", "false", () => ({ line: 2, before: "keep\nif (x && y) go();", after: "if (false) go();" })) },
  { id: "CHECK-AFTER-OVERREAD", run: (impl) => refuses(impl, E, "x && y", "false", () => ({ line: 2, before: "if (x && y) go();", after: "if (false) go();\nlast" })) },
  { id: "CHECK-AFTER-PREREAD", run: (impl) => refuses(impl, E, "x && y", "false", () => ({ line: 2, before: "if (x && y) go();", after: "keep\nif (false) go();" })) },
  { id: "CHECK-BEFORE-EMPTY", run: (impl) => refuses(impl, E, "x && y", "false", () => ({ line: 2, before: "", after: "if (false) go();" })) },
  { id: "CHECK-BEFORE-CUT", run: (impl) => refuses(impl, E, "x && y", "false", () => ({ line: 2, before: "if (x && y) go()", after: "if (false) go();" })) },
  { id: "CHECK-CASE", run: (impl) => refuses(impl, "const readCounts = 1;\n", "readCounts", "readcounts", () => ({ line: 1, before: "const readCounts = 1;", after: "const readCounts = 1;" })) },
  { id: "CHECK-NO-CHANGE", run: (impl) => impl.proofShowsEdit({ line: 2, before: "if (x && y) go();", after: "if (x && y) go();" }, E, E) === false },
  { id: "CHECK-TWO-LINES", run: (impl) => impl.proofShowsEdit({ line: 2, before: "b", after: "B" }, "a\nb\nc\n", "a\nB\nC\n") === false },
  { id: "CHECK-LINE-COUNT", run: (impl) => impl.proofShowsEdit({ line: 2, before: "b", after: "c" }, "a\nb", "a\nc\n") === false },
  { id: "CHECK-LINE-COUNT-FEWER", run: (impl) => impl.proofShowsEdit({ line: 3, before: "", after: undefined }, "a\nb\n", "a\nb") === false },
  { id: "CHECK-NULL-PROOF", run: (impl) => refuses(impl, E, "x && y", "false", () => null) },
  // the printed form is lossless
  { id: "RENDER-LOSSLESS", run: (impl) => impl.renderProof({ line: 7, before: "  a\r", after: "\tb " }) === 'line 7: "\\tb "\n    was: "  a\\r"' },
  { id: "RENDER-UNICODE", run: (impl) => impl.renderProof({ line: 1, before: "a b", after: "a\u00a0b\u2028" }) === 'line 1: "a\\u00a0b\\u2028"\n    was: "a b"' },
  // Round 4: one-token edits to the escaping regex (a `u` flag, a `+`, a moved bound) printed a real edit as two
  // identical lines. These inputs sit on exactly those edges.
  { id: "RENDER-ASTRAL", run: (impl) => impl.renderProof({ line: 1, before: "/\u{1F4DD}/", after: "/\u{1F4AC}/" }) === 'line 1: "/\\ud83d\\udcac/"\n    was: "/\\ud83d\\udcdd/"' },   // only the low surrogate differs
  { id: "RENDER-RUN", run: (impl) => impl.renderProof({ line: 1, before: "a\u00a0\u00a0b", after: "a\u00a0\u200bb" }) === 'line 1: "a\\u00a0\\u200bb"\n    was: "a\\u00a0\\u00a0b"' },   // adjacent non-ASCII: the SECOND differs
  { id: "RENDER-BOUNDS", run: (impl) => impl.renderProof({ line: 1, before: " ~", after: " ~\u007f\u0080\u009f\u200d\ufeff\u0301" }) === 'line 1: " ~\\u007f\\u0080\\u009f\\u200d\\ufeff\\u0301"\n    was: " ~"' },
  { id: "RENDER-LONG", run: (impl) => { const b = `${"x".repeat(250)}OLD`; const a = `${"x".repeat(250)}NEW`;   // differs only past column 250: no cut
      return impl.renderProof({ line: 3, before: b, after: a }) === `line 3: "${a}"\n    was: "${b}"`; } },
];

// ---- tier 1: the implementations ------------------------------------------------------------------------------
const shipped = { applyEdit, landed, proofShowsEdit, renderProof };
const ACCEPT = ["TWIN", "TWIN-CRLF", "WHOLE-LINE-DELETE", "MID-DELETE", "EOL-DELETE", "OFFSET-0", "LAST-LINE", "LAST-LINE-LONGER", "LEADING-BLANK-LINE", "TAB-BEFORE", "ONE-CHAR-EOL", "WHITESPACE-ANCHOR", "EOF-WHITESPACE", "PREPEND-EDIT", "SLIDE", "EARLY-TRUE", "LONG-LINE", "DOLLAR"];
const CHECKS = ["CHECK-BEFORE-OVERREAD", "CHECK-BEFORE-PREREAD", "CHECK-AFTER-OVERREAD", "CHECK-AFTER-PREREAD", "CHECK-WRONG-NUMBER", "CHECK-WRONG-NUMBER-LOW", "CHECK-WRONG-NUMBER-SIMILAR", "CHECK-BEFORE-TRIMEND-CRLF", "CHECK-UNCHANGED-LINE", "CHECK-WRONG-BEFORE", "CHECK-WRONG-BEFORE-LOW", "CHECK-WRONG-AFTER", "CHECK-WRONG-AFTER-LOW", "CHECK-LINE-COUNT-FEWER", "CHECK-SWAPPED", "CHECK-TRIMMED-CRLF", "CHECK-TRIMEND-CRLF", "CHECK-AFTER-EMPTY", "CHECK-AFTER-CUT", "CHECK-AFTER-SUFFIX", "CHECK-BEFORE-EMPTY", "CHECK-BEFORE-CUT", "CHECK-CASE", "CHECK-NO-CHANGE", "CHECK-TWO-LINES", "CHECK-LINE-COUNT", "CHECK-NULL-PROOF"];
// applyEdit with ONE of its guards removed (by name), everything else shipped.
const editWithout = (skip) => (text, anchor, replacement) => {
  if (skip !== "anchor-type" && typeof anchor !== "string") return { live: false };
  if (anchor === "") return { live: false };   // (unreachable as a separate rule: an empty anchor is a duplicate everywhere)
  if (skip !== "type" && typeof replacement !== "string") return { live: false };
  if (skip !== "anchor-lf" && anchor.includes("\n")) return { live: false };
  if (skip !== "anchor-cr" && anchor.includes("\r")) return { live: false };
  if (skip !== "replacement-lf" && replacement.includes("\n")) return { live: false };
  if (skip !== "replacement-cr" && replacement.includes("\r")) return { live: false };
  const at = text.indexOf(anchor);
  if (skip === "split-count") { if (text.split(anchor).length - 1 !== 1) return { live: false }; }   // counts only non-overlapping occurrences
  else {
    if (skip !== "absent" && at < 0) return { live: false };
    if (skip !== "duplicates" && at >= 0 && text.indexOf(anchor, at + 1) >= 0) return { live: false };
  }
  const mutated = text.slice(0, at) + replacement + text.slice(at + anchor.length);
  if (skip !== "void" && mutated === text) return { live: false };
  return { live: true, mutated, proof: lineProof(text, mutated, at) };
};
// A checker rebuilt with one rule changed. `eqBefore`/`eqAfter` default to exact equality.
const exact = (x, y) => x === y;
const checkerWith = ({ nullGuard = true, lineCount = true, single = true, number = true, before = true, after = true, eq = exact, eqBefore = eq, eqAfter = eq } = {}) => (proof, original, mutated) => {
  if (nullGuard && !proof) return false;
  const a = original.split("\n"); const b = mutated.split("\n");
  if (lineCount && a.length !== b.length) return false;
  const differing = []; for (let i = 0; i < Math.min(a.length, b.length); i += 1) if (a[i] !== b[i]) differing.push(i);
  if (single ? differing.length !== 1 : !differing.length) return false;
  const i = differing[0];
  return (!number || proof.line === i + 1) && (!before || eqBefore(proof.before, a[i])) && (!after || eqAfter(proof.after, b[i]));
};
const str = (x, y) => typeof x === "string" && typeof y === "string";

export const IMPLEMENTATIONS = {
  shipped: { impl: shipped, fails: [] },
  // The first printer, in behaviour:
  // - String.replace, and only the occurrence count is checked
  // - the proof is the first line containing the replacement, cut at 170 characters
  // - landed() always true; the rendering trims and cuts
  "historical-first-printer": { impl: { ...shipped,
    applyEdit: (text, anchor, replacement) => { if (text.split(anchor).length - 1 !== 1) return { live: false };
      const mutated = text.replace(anchor, replacement); const a = text.split("\n"); const b = mutated.split("\n");
      const i = b.findIndex((ln) => ln.includes(replacement.trim().slice(0, 60)));
      return i < 0 ? { live: false } : { live: true, mutated, proof: { line: i + 1, before: (a[i] ?? "").slice(0, 170), after: b[i].slice(0, 170) } }; },
    landed: () => true, renderProof: (p) => p.after.trim().slice(0, 170) },
    fails: ["WHOLE-LINE-DELETE", "SLIDE", "LONG-LINE", "EARLY-TRUE", "DOLLAR", "VOID", "EMPTY-ANCHOR", "NON-STRING-ANCHOR", "NO-REPLACEMENT", "ANCHOR-LF", "ANCHOR-CR", "REPLACEMENT-CR", "OVERLAP", "OVERLAP-ADJACENT", "WHITESPACE-ANCHOR", "NOT-LANDED", "RENDER-LOSSLESS", "RENDER-UNICODE", "RENDER-LONG", "RENDER-ASTRAL", "RENDER-RUN", "RENDER-BOUNDS"] },
    // (OVERLAP: its split count sees "0, 0" once in "0, 0, 0". RENDER-*: it trims and cuts, unescaped.)
    // (NON-STRING-ANCHOR: "5\n".split(5) coerces 5 to "5", counts one, and it has no type check.)
    // (It passes REPLACEMENT-LF: it looks for ONE line containing the replacement, finds none for a two-line
    // replacement, and reports the edit not live.)
  // The operator's inverse, applied to the proof: every edit called dead.
  "reject-all": { impl: { ...shipped, applyEdit: () => ({ live: false }), landed: () => false }, fails: ACCEPT },
  "no-void-check": { impl: { ...shipped, applyEdit: editWithout("void") }, fails: ["VOID"] },
  "count-accepts-absent": { impl: { ...shipped, applyEdit: editWithout("absent") }, fails: ["ABSENT"] },
  "count-accepts-duplicates": { impl: { ...shipped, applyEdit: editWithout("duplicates") }, fails: ["TWICE", "OVERLAP", "OVERLAP-ADJACENT"] },
  "count-non-overlapping": { impl: { ...shipped, applyEdit: editWithout("split-count") }, fails: ["OVERLAP", "OVERLAP-ADJACENT"] },
  "no-anchor-type-check": { impl: { ...shipped, applyEdit: editWithout("anchor-type") }, fails: ["NON-STRING-ANCHOR"] },   // (undefined).includes throws: counted as a failure
  "no-replacement-type-check": { impl: { ...shipped, applyEdit: editWithout("type") }, fails: ["NO-REPLACEMENT"] },
  "no-anchor-lf-check": { impl: { ...shipped, applyEdit: editWithout("anchor-lf") }, fails: ["ANCHOR-LF"] },
  "no-anchor-cr-check": { impl: { ...shipped, applyEdit: editWithout("anchor-cr") }, fails: ["ANCHOR-CR"] },
  "no-replacement-lf-check": { impl: { ...shipped, applyEdit: editWithout("replacement-lf") }, fails: ["REPLACEMENT-LF"] },
  "no-replacement-cr-check": { impl: { ...shipped, applyEdit: editWithout("replacement-cr") }, fails: ["REPLACEMENT-CR"] },
  // v2's offset-0 bug, carried over: the edited line looked up in the MUTATED text with an unguarded lastIndexOf.
  "printer-mutated-offset0": { impl: { ...shipped, applyEdit: (t, a, r) => { const res = applyEdit(t, a, r); if (!res.live) return res;
      const at = t.indexOf(a); const s = res.mutated.lastIndexOf("\n", at - 1) + 1; const e = res.mutated.indexOf("\n", s);
      return { ...res, proof: { ...res.proof, after: res.mutated.slice(s, e < 0 ? res.mutated.length : e) } }; } },
    fails: ["OFFSET-0"] },
  "printer-trims": { impl: { ...shipped, applyEdit: (t, a, r) => { const res = applyEdit(t, a, r); return res.live ? { ...res, proof: { ...res.proof, before: res.proof.before.trim(), after: res.proof.after.trim() } } : res; } },
    fails: ["TWIN-CRLF", "WHOLE-LINE-DELETE", "WHITESPACE-ANCHOR", "EOF-WHITESPACE"] },
  "landed-always-true": { impl: { ...shipped, landed: () => true }, fails: ["NOT-LANDED"] },
  "landed-prefix": { impl: { ...shipped, landed: (onDisk, mutated) => typeof onDisk === "string" && mutated.startsWith(onDisk) }, fails: ["NOT-LANDED"] },
  "landed-extends": { impl: { ...shipped, landed: (onDisk, mutated) => typeof onDisk === "string" && onDisk.startsWith(mutated) }, fails: ["NOT-LANDED"] },
  "render-raw": { impl: { ...shipped, renderProof: (p) => `line ${p.line}: ${p.after}\n    was: ${p.before}` }, fails: ["RENDER-LOSSLESS", "RENDER-UNICODE", "RENDER-LONG", "RENDER-ASTRAL", "RENDER-RUN", "RENDER-BOUNDS"] },
  "render-json-only": { impl: { ...shipped, renderProof: (p) => `line ${p.line}: ${JSON.stringify(p.after)}\n    was: ${JSON.stringify(p.before)}` }, fails: ["RENDER-UNICODE", "RENDER-ASTRAL", "RENDER-RUN", "RENDER-BOUNDS"] },
  "render-u-flag": { impl: { ...shipped, renderProof: (p) => { const v = (s) => JSON.stringify(s).replace(/[^\x20-\x7e]/gu, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
      return `line ${p.line}: ${v(p.after)}\n    was: ${v(p.before)}`; } }, fails: ["RENDER-ASTRAL"] },
  "render-run": { impl: { ...shipped, renderProof: (p) => { const v = (s) => JSON.stringify(s).replace(/[^\x20-\x7e]+/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
      return `line ${p.line}: ${v(p.after)}\n    was: ${v(p.before)}`; } }, fails: ["RENDER-ASTRAL", "RENDER-RUN", "RENDER-BOUNDS"] },
  "render-bound-7f": { impl: { ...shipped, renderProof: (p) => { const v = (s) => JSON.stringify(s).replace(/[^\x20-\x7f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
      return `line ${p.line}: ${v(p.after)}\n    was: ${v(p.before)}`; } }, fails: ["RENDER-BOUNDS"] },
  "render-cut": { impl: { ...shipped, renderProof: (p) => `line ${p.line}: ${visible(p.after).slice(0, 170)}\n    was: ${visible(p.before).slice(0, 170)}` }, fails: ["RENDER-LONG"] },
  "checker-always-true": { impl: { ...shipped, proofShowsEdit: () => true }, fails: CHECKS },
  "checker-no-line-number": { impl: { ...shipped, proofShowsEdit: checkerWith({ number: false }) }, fails: ["CHECK-WRONG-NUMBER", "CHECK-WRONG-NUMBER-LOW", "CHECK-WRONG-NUMBER-SIMILAR"] },
  "checker-no-before": { impl: { ...shipped, proofShowsEdit: checkerWith({ before: false }) }, fails: ["CHECK-WRONG-BEFORE", "CHECK-WRONG-BEFORE-LOW", "CHECK-BEFORE-EMPTY", "CHECK-BEFORE-CUT", "CHECK-BEFORE-TRIMEND-CRLF", "CHECK-BEFORE-OVERREAD", "CHECK-BEFORE-PREREAD"] },
  "checker-no-after": { impl: { ...shipped, proofShowsEdit: checkerWith({ after: false }) },
    fails: ["CHECK-WRONG-AFTER", "CHECK-WRONG-AFTER-LOW", "CHECK-TRIMMED-CRLF", "CHECK-TRIMEND-CRLF", "CHECK-AFTER-EMPTY", "CHECK-AFTER-CUT", "CHECK-AFTER-SUFFIX", "CHECK-CASE", "CHECK-AFTER-OVERREAD", "CHECK-AFTER-PREREAD"] },
  "checker-trimmed": { impl: { ...shipped, proofShowsEdit: checkerWith({ eq: (x, y) => str(x, y) && x.trim() === y.trim() }) }, fails: ["CHECK-TRIMMED-CRLF", "CHECK-TRIMEND-CRLF", "CHECK-BEFORE-TRIMEND-CRLF"] },
  "checker-trimend": { impl: { ...shipped, proofShowsEdit: checkerWith({ eq: (x, y) => str(x, y) && x.trimEnd() === y.trimEnd() }) }, fails: ["CHECK-TRIMEND-CRLF", "CHECK-BEFORE-TRIMEND-CRLF"] },
  "checker-after-prefix": { impl: { ...shipped, proofShowsEdit: checkerWith({ eqAfter: (x, y) => str(x, y) && y.startsWith(x) }) }, fails: ["CHECK-AFTER-EMPTY", "CHECK-AFTER-CUT", "CHECK-TRIMEND-CRLF"] },
  "checker-after-suffix": { impl: { ...shipped, proofShowsEdit: checkerWith({ eqAfter: (x, y) => str(x, y) && y.endsWith(x) }) }, fails: ["CHECK-AFTER-EMPTY", "CHECK-AFTER-SUFFIX"] },
  "checker-before-superstring": { impl: { ...shipped, proofShowsEdit: checkerWith({ eqBefore: (x, y) => str(x, y) && x.startsWith(y) }) }, fails: ["CHECK-BEFORE-OVERREAD"] },
  "checker-before-contains": { impl: { ...shipped, proofShowsEdit: checkerWith({ eqBefore: (x, y) => str(x, y) && x.includes(y) }) }, fails: ["CHECK-BEFORE-OVERREAD", "CHECK-BEFORE-PREREAD"] },
  "checker-after-superstring": { impl: { ...shipped, proofShowsEdit: checkerWith({ eqAfter: (x, y) => str(x, y) && x.startsWith(y) }) }, fails: ["CHECK-AFTER-OVERREAD"] },
  "checker-after-contains": { impl: { ...shipped, proofShowsEdit: checkerWith({ eqAfter: (x, y) => str(x, y) && x.includes(y) }) }, fails: ["CHECK-AFTER-OVERREAD", "CHECK-AFTER-PREREAD"] },
  "checker-before-prefix": { impl: { ...shipped, proofShowsEdit: checkerWith({ eqBefore: (x, y) => str(x, y) && y.startsWith(x) }) }, fails: ["CHECK-BEFORE-EMPTY", "CHECK-BEFORE-CUT", "CHECK-BEFORE-TRIMEND-CRLF"] },
  "checker-case-insensitive": { impl: { ...shipped, proofShowsEdit: checkerWith({ eq: (x, y) => typeof x === "string" && typeof y === "string" && x.toLowerCase() === y.toLowerCase() }) }, fails: ["CHECK-CASE"] },
  "checker-first-diff": { impl: { ...shipped, proofShowsEdit: checkerWith({ single: false }) }, fails: ["CHECK-TWO-LINES"] },
  "checker-no-line-count": { impl: { ...shipped, proofShowsEdit: checkerWith({ lineCount: false }) }, fails: ["CHECK-LINE-COUNT"] },
  "checker-no-null-guard": { impl: { ...shipped, proofShowsEdit: checkerWith({ nullGuard: false }) }, fails: ["CHECK-NULL-PROOF"] },
};

// ---- the verdict logic, and tier 2: its own cases ---------------------------------------------------------
// judge: rows [{ name, failed, predicted }] + the case ids -> the problems, each { kind, detail }. The kinds:
//   exact    a row's failures differ from its prediction
//   shipped  the shipped row predicts a failure (it must pass every case)
//   empty    a control predicted to fail nothing
//   vacuous  a case no row is predicted to fail
// (Whether the graded object is the one the grader calls is checked BY THE GRADER, against its own imports;
// inside this module it would hold by construction. See the guards harness, G4b.)
const sameSet = (x, y) => JSON.stringify([...x].sort()) === JSON.stringify([...y].sort());
export function judge(rows, caseIds) {
  const problems = [];
  for (const r of rows) if (!sameSet(r.failed, r.predicted)) problems.push({ kind: "exact", detail: `${r.name} fails ${r.failed.join(",") || "(none)"}, predicted ${r.predicted.join(",") || "(none)"}` });
  for (const r of rows) if (r.name === "shipped" && r.predicted.length) problems.push({ kind: "shipped", detail: `the shipped implementation is predicted to fail ${r.predicted.join(",")}` });
  for (const r of rows) if (r.name !== "shipped" && !r.predicted.length) problems.push({ kind: "empty", detail: `${r.name} is a control predicted to fail nothing` });
  for (const id of caseIds) if (!rows.some((r) => r.predicted.includes(id))) problems.push({ kind: "vacuous", detail: `case ${id} is failed by no control` });
  return problems;
}
const good = [{ name: "shipped", failed: [], predicted: [] }, { name: "c1", failed: ["A"], predicted: ["A"] }];
export const META_CASES = [
  { id: "META-CLEAN", expect: [], input: [good, ["A"]] },
  { id: "META-EXACT", expect: ["exact"], input: [[...good, { name: "c2", failed: ["A"], predicted: ["B"] }], ["A", "B"]] },
  { id: "META-SHIPPED", expect: ["shipped"], input: [[{ name: "shipped", failed: ["A"], predicted: ["A"] }, good[1]], ["A"]] },
  { id: "META-EMPTY", expect: ["empty"], input: [[...good, { name: "c3", failed: [], predicted: [] }], ["A"]] },
  { id: "META-EMPTY-LATE", expect: ["empty"], input: [[...good, { name: "zz-control", failed: [], predicted: [] }], ["A"]] },   // a name after "shipped"
  { id: "META-VACUOUS", expect: ["vacuous"], input: [good, ["A", "Z"]] },
  { id: "META-LATE-NAME-CLEAN", expect: [], input: [[...good, { name: "zz-control", failed: ["A"], predicted: ["A"] }], ["A"]] },   // not "shipped"
  { id: "META-SHIPPED-UNMET", expect: ["exact", "shipped"], input: [[{ name: "shipped", failed: [], predicted: ["A"] }, good[1]], ["A"]] },
  { id: "META-EXACT-UNMET", expect: ["exact"], input: [[...good, { name: "c4", failed: [], predicted: ["A"] }], ["A"]] },   // predicted, not failed: not "empty"
  { id: "META-EXACT-OVER", expect: ["exact"], input: [[...good, { name: "c5", failed: ["A", "B"], predicted: ["A"] }], ["A"]] },   // fails MORE than predicted
  { id: "META-NAME-LOOKALIKES", expect: [], input: [[...good, ...["ship", "ped", "shipped ", "unshipped"].map((name) => ({ name, failed: ["A"], predicted: ["A"] }))], ["A"]] },   // only "shipped" is the shipped row
];
const judgeWithout = (kind) => (...args) => judge(...args).filter((p) => p.kind !== kind);
export const JUDGES = {
  shipped: { judge, fails: [] },
  "judge-no-exact": { judge: judgeWithout("exact"), fails: ["META-EXACT", "META-SHIPPED-UNMET", "META-EXACT-UNMET", "META-EXACT-OVER"] },
  "judge-no-shipped-rule": { judge: judgeWithout("shipped"), fails: ["META-SHIPPED", "META-SHIPPED-UNMET"] },
  "judge-no-empty": { judge: judgeWithout("empty"), fails: ["META-EMPTY", "META-EMPTY-LATE"] },
  "judge-no-vacuous": { judge: judgeWithout("vacuous"), fails: ["META-VACUOUS"] },
  "judge-always-ok": { judge: () => [], fails: ["META-EXACT", "META-SHIPPED", "META-SHIPPED-UNMET", "META-EMPTY", "META-EMPTY-LATE", "META-VACUOUS", "META-EXACT-UNMET", "META-EXACT-OVER"] },
  "judge-always-exact": { judge: () => [{ kind: "exact", detail: "" }], fails: ["META-CLEAN", "META-LATE-NAME-CLEAN", "META-NAME-LOOKALIKES", "META-SHIPPED", "META-SHIPPED-UNMET", "META-EMPTY", "META-EMPTY-LATE", "META-VACUOUS"] },
};

const failedCases = (cases, run) => cases.filter((c) => { try { return run(c) !== true; } catch { return true; } }).map((c) => c.id);
export function selfTestProof() {
  const table = Object.entries(IMPLEMENTATIONS).map(([name, { impl, fails }]) => ({ name, failed: failedCases(PROOF_CASES, (c) => c.run(impl)), predicted: fails }));
  const graded = IMPLEMENTATIONS.shipped.impl;   // returned so the GRADER can check it is the object it calls
  // Tier 2 first: the judge must be seen discriminating before its verdict on tier 1 is believed. (Tier 2's own
  // exactness is this one comparison. docs/mutation-proof-sweep.mjs grades it by injecting a misprediction.)
  const metaTable = Object.entries(JUDGES).map(([name, j]) => ({ name, failed: failedCases(META_CASES, (m) => sameSet(j.judge(...m.input).map((p) => p.kind), m.expect)), predicted: j.fails }));
  const metaProblems = metaTable.filter((r) => !sameSet(r.failed, r.predicted)).map((r) => ({ kind: "meta", detail: `judge ${r.name} fails ${r.failed.join(",") || "(none)"}, predicted ${r.predicted.join(",") || "(none)"}` }));
  const problems = [...metaProblems, ...judge(table, PROOF_CASES.map((c) => c.id))];
  return { ok: problems.length === 0, table, metaTable, problems, graded, cases: PROOF_CASES.length, metaCases: META_CASES.length };
}

export function printSelfTest(result, log = console.log) {
  for (const row of [...result.table, ...result.metaTable]) {
    const exact = sameSet(row.failed, row.predicted);
    log(`  ${exact ? "ok " : "BAD"} ${row.name.padEnd(26)} fails ${row.failed.length ? row.failed.join(",") : "(none)"}${exact ? "" : `  PREDICTED ${row.predicted.join(",") || "(none)"}`}`);
  }
  for (const p of result.problems) log(`  PROBLEM [${p.kind}]: ${p.detail}`);
  log(`PROOF SELF-TEST: ${result.ok ? "the proof, its checker and the verdict logic discriminate exactly as predicted" : "DOES NOT DISCRIMINATE AS PREDICTED"} (${result.cases} cases \u00d7 ${result.table.length} implementations; ${result.metaCases} meta-cases \u00d7 ${result.metaTable.length} judges)`);
}

// The self-test runs when this file is the entry point, INCLUDING when it is reached through a link. Node resolves
// the entry module's real path, but argv[1] keeps the link. Round 4: through a junction, a URL comparison failed,
// and the CLI exited 0 having run nothing.
function isMainModule() {
  if (typeof import.meta.main === "boolean") return import.meta.main;
  try { return Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
}
if (isMainModule()) {
  const result = selfTestProof(); printSelfTest(result); process.exit(result.ok ? 0 : 1);
}
