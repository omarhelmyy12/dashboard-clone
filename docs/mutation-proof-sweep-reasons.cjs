// Regenerates docs/mutation-proof-sweep-equivalents.json after an edit to docs/mutation-proof.mjs moves the
// sweep's line:column keys (the sweep then fails closed: STALE entries, UNLISTED survivors).
//   1. echo "[]" > docs/mutation-proof-sweep-equivalents.json
//   2. node docs/mutation-proof-sweep.mjs > sweep.out
//   3. node docs/mutation-proof-sweep-reasons.cjs sweep.out docs/mutation-proof-sweep-equivalents.json docs/mutation-proof.mjs
//   4. node docs/mutation-proof-sweep.mjs     (must exit 0)
// A survivor with no reason below stops step 3: a new survivor needs a case that kills it, or a reason written here.

// Build docs/mutation-proof-sweep-equivalents.json from the sweep's survivor keys, with a reason PER SITE.
// Sites are matched by function, operator and code text (not line), so a reason survives edits elsewhere.
// Every key still carries its line:column. A survivor with no reason written here stops the script. A
// "display only" reason is accepted only after the site is re-checked, from the source, to sit inside a
// `detail:` template string.
const fs = require("fs");
const [sweepOut, target, moduleFile] = process.argv.slice(2);
const src = fs.readFileSync(moduleFile, "utf8").split("\n");
const keys = fs.readFileSync(sweepOut, "utf8").split(/\r?\n/).filter((l) => l.startsWith("  UNLISTED SURVIVOR ")).map((l) => l.slice("  UNLISTED SURVIVOR ".length));
const DISPLAY = "display text only: this is the problem's `detail` template string, which nothing compares. The verdict (the problem's kind, and ok) is unchanged.";
const inDetailTemplate = (key) => { const [, l, c] = key.match(/@L(\d+):(\d+)/); const t = src[l - 1]; const before = t.slice(0, c - 1);
  return /detail: `/.test(before) && (before.split("`").length - 1) % 2 === 1 && /\$\{[^}]*$/.test(before); };
const EMPTY_ANCHOR = "an empty anchor is refused by the duplicate check anyway: \"\" occurs at every position, so text.indexOf(\"\", at + 1) >= 0 for every text. (Graded by EMPTY-ANCHOR.) The clause only gives the refusal its clearer reason.";
const R = (fn, re, reason) => ({ fn, re, reason });
const REASONS = [
  R("applyEdit", /drop right operand: "typeof anchor !== \\"string\\" \|\| anchor === \\"\\""/, EMPTY_ANCHOR),
  R("applyEdit", /(rel ===-><|cond->false|=== -> prefix|=== -> suffix): "anchor === \\"\\""/, EMPTY_ANCHOR),
  R("applyEdit", /rel ===-><=: "anchor === \\"\\""/, "`anchor <= \"\"` equals `anchor === \"\"` for strings, because \"\" is the least string. (Also covered by the duplicate check.)"),
  R("applyEdit", /rel >=->>: "text.indexOf\(anchor, at \+ 1\) >= 0"/, "a second occurrence is searched from at + 1 >= 1, so indexOf returns -1 or a value >= 1. `> 0` and `>= 0` agree on both."),
  R("applyEdit", /num\+1: "0" -> "1"$/, "the `>= 0` on the second-occurrence search becomes `>= 1`. The search starts at at + 1 >= 1, so a found index is always >= 1."),
  R("lineProof", /rel <-><=: "i < at"/, "`i <= at` also inspects original[at], the anchor's first character. Anchors contain no line feed (graded by ANCHOR-LF), so it never counts a line."),
  R("lineProof", /=== -> (prefix|suffix): "original\[i\] === \\"\\\\n\\""/, "original[i] is exactly one character, and \"\\n\".startsWith(c) / .endsWith(c) is true for a one-character c only when c is \"\\n\"."),
  R("lineProof", /=== -> (extends|extends before|contains): "original\[i\] === \\"\\\\n\\""/, "original[i] is exactly one character, so c.startsWith(\"\\n\"), c.endsWith(\"\\n\") and c.includes(\"\\n\") are each true only when c is \"\\n\"."),
  R("lineProof", /id original->mutated: "original" -> "mutated"/, "the line-count loop runs over i < at, and there mutated[i] === original[i]: the text before the edit is identical."),
  R("lineProof", /drop arith right: "at - 1" -> "at"/, "lastIndexOf(\"\\n\", at) differs from lastIndexOf(\"\\n\", at - 1) only if original[at] is a line feed. It is the anchor's first character, which never is."),
  R("lineProof", /num-1: "1" -> "0"/, "`at - 0` is `at`; the same argument as the `at` mutant on this line."),
  R("lineProof", /id at->start: "at" -> "start"/, "indexOf(\"\\n\", start) and indexOf(\"\\n\", at) find the same line feed: start is the line's start, so no line feed lies in [start, at)."),
  R("lineProof", /id start->at: "start" -> "at"/, "mutated has no line feed in [start, at) (the text before the edit is unchanged, and within the line), so indexOf from `at` finds the same one."),
  R("lineProof", /rel <-><=: "endBefore < 0"/, "endBefore is indexOf(\"\\n\", at) with at >= 0. It could be 0 only if at = 0 and original[0] were a line feed, but original[at] is the anchor's first character."),
  R("lineProof", /id endBefore->endAfter: "endBefore" -> "endAfter"/, "endAfter < 0 exactly when endBefore < 0. The edited line is the last line in both texts or in neither: the replacement has no line feed, and the text after the anchor is unchanged."),
  R("lineProof", /num\+1: "0" -> "1"$/, "`endBefore < 1` differs from `< 0` only at endBefore = 0, which cannot occur (see the `<=` mutant at this site)."),
  R("lineProof", /prop length->line: "length" -> "line"/, "reached only when the edited line is the last one (no line feed after it). There, slice(start, undefined) and slice(start, text.length) both run to the end of the text."),
  R("lineProof", /id endAfter->endBefore: "endAfter" -> "endBefore"/, "endBefore < 0 exactly when endAfter < 0 (see the mirror mutant)."),
  R("proofShowsEdit", /rel <-><=: "i < a.length"/, "the lengths were already checked equal, so index a.length is undefined in both arrays and never differs."),
  R("proofShowsEdit", /rel <->!==: "i < a.length"/, "for i counting up from 0 by 1, `i !== a.length` stops exactly where `i < a.length` does."),
  R("proofShowsEdit", /id a->b: "a" -> "b"/, "b.length === a.length here: unequal lengths were refused one line above (graded by CHECK-LINE-COUNT and CHECK-LINE-COUNT-FEWER)."),
  R("proofShowsEdit", /rel !==->>: "differing.length !== 1"/, "with no differing line, i is undefined and `proof.line === i + 1` compares with NaN, so the proof is still refused (CHECK-NO-CHANGE)."),
  R("selfTestProof", /rel ===-><=: "problems.length === 0"/, "an array length is never negative, so `<= 0` is `=== 0`."),
  R("selfTestProof", /=== -> (prefix|suffix): "problems.length === 0"/, "String(0) is \"0\", and \"0\".startsWith(n) / .endsWith(n) for a number n (coerced to a string) is true only when n is 0."),
  R("selfTestProof", /=== -> trimEnd: "problems.length === 0"/, "a number's string has no trailing whitespace, so this is String(n) === \"0\", i.e. n === 0."),
  R("selfTestProof", /=== -> extends: "problems.length === 0"/, "String(n).startsWith(\"0\") is true only for n = 0: no positive integer's decimal form starts with 0. (endsWith and includes are NOT equivalent, since 10 ends with 0; the sweep's ten-problems injection kills both.)"),
  R("selfTestProof", /prop length->line: "length" -> "line"/, "the counts `cases` and `metaCases` are only printed in the summary line; no verdict reads them."),
];
const out = []; const unreasoned = [];
for (const key of keys) {
  const fn = key.split(" @L")[0];
  const hit = REASONS.find((r) => r.fn === fn && r.re.test(key));
  if (hit) { out.push({ key, reason: hit.reason }); continue; }
  if ((fn === "judge" || fn === "selfTestProof") && inDetailTemplate(key)) { out.push({ key, reason: DISPLAY }); continue; }
  unreasoned.push(key);
}
if (unreasoned.length) { console.log(`REFUSED: survivors with no reason written:\n  ${unreasoned.join("\n  ")}`); process.exit(1); }
fs.writeFileSync(target, `${JSON.stringify(out, null, 2)}\n`);
console.log(`${out.length} equivalences written (${out.filter((e) => e.reason === DISPLAY).length} display-only, each re-checked in a detail template), each with its own reason`);
