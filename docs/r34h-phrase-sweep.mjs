// R-34h — NO REFUTED BOUND SURVIVES IN A SOURCE COMMENT.
//
// WHY THIS EXISTS. R-34g proved a stated bound false and fixed every piece of code around it, and left
// the sentence itself standing in three places. It survived because it was GREP-RESISTANT: the phrase
// wrapped across two `//` lines, so a line-based search found one of its two copies and reported that
// one as the whole picture. Seven consecutive rounds of this project shipped a false or unenforced bound
// in source prose. The rule that came out of it —
//
//   after fixing a class, search the source for the sentence that asserted it, MULTILINE, before shipping
//
// — is a rule, and this project's whole history is rules decaying into stale comments. So it is a row.
//
// WHAT IT READS. Comments only, taken from Babel's parse rather than from the raw text. A mutant whose
// id names the verdict it flips is a STRING LITERAL describing what that mutant does; it asserts
// nothing about the code and must not be reported. Reading `ast.comments` excludes it structurally
// rather than by an exception list, and the negative control below is what says so.
//
// Consecutive comment lines are joined into one block before matching, which is the entire point: a
// sentence that wraps is still one sentence.
//
// SCOPE, stated as a limit and not as a guarantee: this matches a LIST of phrases from one refuted
// bound. It is not a general detector of false claims, and nothing here should be read as one. What it
// guarantees is narrow and total: these phrases do not reappear in a comment without failing this file.
//
// Run: node docs/r34h-phrase-sweep.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(APP, "package.json"));
const parser = require("@babel/parser");

// The refuted bound, and the ways someone would naturally restate it.
const PHRASES = [
  // R-34: the layout-helper bound.
  "verdict inverted", "inverted verdict",
  "column misaligned", "misaligned column",
  "padding and joining", "pad and join",
  "only cosmetic", "purely cosmetic", "merely cosmetic",
  // R-35: the load path trusted the file's ORDER while normalising every value in it. The sentence
  // that asserted it wrapped across two comment lines, so a line-based grep for it returned ZERO while
  // a multiline search returned two — the same shape as R-34h, one round later, in a different file.
  "newest-first is the store", "own ordering, established by",
];

let pass = 0, fail = 0;
function check(label, want, got) {
  const ok = JSON.stringify(want) === JSON.stringify(got);
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) console.log(`      want ${JSON.stringify(want)}\n      got  ${JSON.stringify(got)}`);
}

// Flatten runs of CONSECUTIVE comment lines into one searchable string, keeping a character -> line map
// so every hit is reported at the line where the phrase STARTS.
function commentHits(src) {
  const ast = parser.parse(src, { sourceType: "module", errorRecovery: true });
  const comments = (ast.comments || []).slice().sort((a, b) => a.loc.start.line - b.loc.start.line);
  const blocks = [];
  let cur = null;
  for (const c of comments) {
    const line = c.loc.start.line;
    if (cur && line <= cur.lastLine + 1) {
      cur.parts.push({ line, text: c.value.replace(/\s+/g, " ").trim() });
      cur.lastLine = c.loc.end.line;
    } else {
      cur = { parts: [{ line, text: c.value.replace(/\s+/g, " ").trim() }], lastLine: c.loc.end.line };
      blocks.push(cur);
    }
  }
  const hits = [];
  for (const b of blocks) {
    let flat = "";
    const owner = [];
    for (const p of b.parts) {
      const piece = (flat.length ? " " : "") + p.text;
      for (let k = 0; k < piece.length; k += 1) owner.push(p.line);
      flat += piece;
    }
    const hay = flat.toLowerCase();
    for (const ph of PHRASES) {
      let i = hay.indexOf(ph);
      while (i !== -1) {
        hits.push({ line: owner[i], phrase: ph });
        i = hay.indexOf(ph, i + ph.length);
      }
    }
  }
  return hits.sort((a, b) => a.line - b.line);
}

// ── CONTROLS ────────────────────────────────────────────────────────────────────────────────────
// The phrase splits across the comment break, so NEITHER line contains it. That is the shape a
// line-based search cannot see, and the shape that actually shipped.
const CONTROL_SRC = [
  "// a defect in one of these is cosmetic - a column misaligned - never a verdict",
  "// inverted. that is the claim, and it is false.",
  "const mutantId = \"M33 occupancy verdict inverted\";",
  "console.log(mutantId);",
].join("\n");

const controlHits = commentHits(CONTROL_SRC);
const controlLineBased = CONTROL_SRC.split("\n")
  .filter((l) => l.trim().startsWith("//") && l.toLowerCase().includes("verdict inverted")).length;

// Both halves in ONE comparison: a sweep that finds the wrapped phrase is only interesting if a
// line-based search of the same text does not.
check("POSITIVE CONTROL — a phrase wrapped across two comment lines is found here and NOT by a line-based search",
  { sweepFoundAt: 1, lineBasedHits: 0 },
  { sweepFoundAt: (controlHits.find((h) => h.phrase === "verdict inverted") || {}).line ?? null,
    lineBasedHits: controlLineBased });

// A mutant id naming what the mutant inverts is not a claim about the code. Excluded structurally, by
// reading comments rather than text — this row is what makes that a measurement.
check("NEGATIVE CONTROL — the same phrase inside a STRING LITERAL is not reported (a mutant name is not a bound)",
  { reportedFromStringLiteral: false },
  { reportedFromStringLiteral: controlHits.some((h) => h.line >= 3) });

// ── THE SWEEP ───────────────────────────────────────────────────────────────────────────────────
// R-35 — THE SCOPE IS NAMED, NOT GLOBBED.
//
// `walkDir(docs)` said “whatever happens to be in that directory”, which is a convenience rather than a
// claim: nothing failed when the subject of a round sat outside it, and R-35's subject did — the
// asserting sentence it deleted was in server/index.js, which this file never read. The scope is now a
// LIST, and the row below asserts every member of it was actually read and contributed comments, so a
// member that is renamed or emptied fails this file instead of quietly leaving the sweep.
const SCOPE = [
  { label: "docs/**/*.mjs", dir: "docs", ext: ".mjs" },
  { label: "server/index.js", file: "server/index.js" },
];
const files = [];
const perMember = [];
for (const m of SCOPE) {
  const before = files.length;
  if (m.file) {
    const p = path.join(APP, m.file);
    if (fs.existsSync(p)) files.push(p);
  } else {
    const walkDir = (d) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walkDir(p);
        else if (e.name.endsWith(m.ext)) files.push(p);
      }
    };
    walkDir(path.join(APP, m.dir));
  }
  perMember.push({ label: m.label, files: files.length - before });
}

const offenders = [];
let commentsSeen = 0;
for (const f of files) {
  const src = fs.readFileSync(f, "utf8");
  const ast = parser.parse(src, { sourceType: "module", errorRecovery: true });
  commentsSeen += (ast.comments || []).length;
  for (const h of commentHits(src)) {
    offenders.push(`${path.relative(APP, f).split(path.sep).join("/")}:${h.line} [${h.phrase}]`);
  }
}

// The file count and the comment count ride in the SAME comparison as the offender list, so a walk that
// reads nothing cannot report a clean sweep. This is the shape R-34e installed and R-34g reused.
// Every named member read, and none of them empty. The counts ride in the same comparison as the member
// list, so a scope that silently lost a member cannot report a clean sweep.
check("SCOPE — every named member of the scope was read, and none contributed nothing",
  { members: ["docs/**/*.mjs", "server/index.js"], empty: [] },
  { members: perMember.map((m) => m.label), empty: perMember.filter((m) => m.files === 0).map((m) => m.label) });
check("PRECONDITION — files were walked and their comments parsed (an empty walk must not read as clean)",
  { filesWalked: true, commentsParsed: true },
  { filesWalked: files.length > 20, commentsParsed: commentsSeen > 200 });

check(`no refuted bound survives in a source comment — ${PHRASES.length} phrase(s) across ${files.length} file(s)`,
  { offenders: [] }, { offenders: offenders.sort() });

console.log(`\n  ${files.length} file(s), ${commentsSeen} comment(s) examined`);
console.log(`\n${pass} passed, ${fail} failed  (${pass + fail} assertions)`);
process.exit(fail ? 1 : 0);
