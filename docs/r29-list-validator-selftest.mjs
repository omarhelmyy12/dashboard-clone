// R-29 / UID 1592 — regression for the identity-list validator.
//
// WHY THIS EXISTS. Before R-29 every check the validator ran was a PROPERTY OF THE MAPPING — no-op,
// case, containment, reserved domain, reuse, derived tokens. Not one applied the map to a file and
// looked at what was left. Measured against the retired R-26 list: repair only what those rows report,
// and the validator returns 7/7 exit 0 — and the certified list still leaves residue when applied. A
// validator that certifies a list which does not work is worse than none, because the green is what
// stops anyone re-checking.
//
// It exercises the REAL exported functions (`coverageResidue`, `scopeOutside`, `applyOne`,
// `countWholeToken`) and the REAL `sweep` from identity-leak-check, against an INVENTED vocabulary and
// invented file bodies. No real identity appears here, and none is needed: the three defects are
// SHAPES, and a shape can be reproduced with any tokens.
//
// The three defect classes, each of which shipped at least once:
//   1. FORM MISMATCH — a key holding a full address, over a file carrying the bare local-part. Every
//      property check passes: the mapping is well-formed, it simply does not match the text.
//   2. DERIVED-TOKEN REUSE — a synthetic containing another entry's real surname, re-introducing the
//      identity it just removed.
//   3. SCOPE — a real value living outside the paths the list claims to cover, invisible to a validator
//      whose file reads are confined to them.
//
// Run: node docs/r29-list-validator-selftest.mjs

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  coverageResidue, scopeOutside, applyOne, countWholeToken, parseScope, expandScope, DEFAULT_SCOPE,
} from "./r26-fixture-invariants.mjs";

const APP = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const leak = await import(pathToFileURL(path.join(APP, "docs", "identity-leak-check.mjs")).href);
const sweep = leak.sweep;

let pass = 0, fail = 0;
const check = (n, c, d = "") => { c ? pass++ : fail++; console.log(`  ${c ? "PASS" : "FAIL"}  ${n}${d ? "  — " + d : ""}`); };

// An INVENTED vocabulary, in the shape identity-leak-check derives: full addresses, bare local-parts,
// and >3-char dot-segments. Nothing here is a real person.
const ids = {
  addresses: new Set(["quilla.marchbank@fictionalfirm.example.org"]),
  locals: new Set(["quilla.marchbank"]),
  segments: new Set(["quilla", "marchbank"]),
};
// The vocabulary must be on a domain the checker treats as REAL, or the sweep's local channel skips it.
// `fictionalfirm.example.org` matches the reserved allowlist, so a distinct non-reserved one is used.
const VOCAB_ADDR = "quilla.marchbank@fictionalfirm-notreserved.org";
ids.addresses = new Set([VOCAB_ADDR]);

console.log("=== R-29 list-validator regression (invented vocabulary; no real identity) ===\n");

// ── control: the sweep must FIRE on the dirty bodies, or every row below is vacuous ──────────────
console.log("controls");
{
  const dirty = `contact ${VOCAB_ADDR} about it`;
  const h = sweep(dirty, ids);
  check("CONTROL: the real sweep fires on a dirty body (address + local + segment)",
    h.address > 0 && h.local > 0 && h.segment > 0, `addr=${h.address} local=${h.local} seg=${h.segment}`);
  const clean = sweep("contact avery.lindqvist@example.test about it", ids);
  check("CONTROL: and reports zero on a clean body",
    clean.address === 0 && clean.local === 0 && clean.segment === 0);
}

// ── defect 1 — FORM MISMATCH ─────────────────────────────────────────────────────────────────────
console.log("\ndefect 1 — full-address key over a file carrying the bare local-part");
{
  // the file names the person by LOCAL-PART only, the domain already elided — the observed failure mode
  const files = new Map([["docs/fixtures/README.md", "the reviewer is quilla.marchbank (domain elided)"]]);
  const mapFullOnly = new Map([[VOCAB_ADDR, "avery.lindqvist@example.test"]]);
  const r = coverageResidue(mapFullOnly, files, sweep, ids);
  check("COVERAGE catches it: residue remains after applying a map that matches nothing",
    r.residue > 0, `residue=${r.residue} matched=${r.matched}`);
  check("…and the map is reported as matching NOTHING, which is the defect in its purest form",
    r.matched === 0, `matched=${r.matched}`);
  // the same list, extended to the derived form, must clear it
  const mapWithForms = new Map([[VOCAB_ADDR, "avery.lindqvist@example.test"],
    ["quilla.marchbank", "avery.lindqvist"], ["quilla", "avery"], ["marchbank", "lindqvist"]]);
  const r2 = coverageResidue(mapWithForms, files, sweep, ids);
  check("…and extending the list to the derived forms clears it", r2.residue === 0 && r2.matched > 0,
    `residue=${r2.residue} matched=${r2.matched}`);
}

// ── defect 2 — DERIVED-TOKEN REUSE ───────────────────────────────────────────────────────────────
console.log("\ndefect 2 — a synthetic that re-introduces a token from the derived vocabulary");
{
  const files = new Map([["docs/fixtures/a.json", `{"login":"${VOCAB_ADDR}"}`]]);
  // the "synthetic" reuses another entry's surname — exactly R-26's method failure
  const bad = new Map([[VOCAB_ADDR, "dorrin.marchbank@example.test"]]);
  const r = coverageResidue(bad, files, sweep, ids);
  check("COVERAGE catches it too: the replacement re-introduces a derived token",
    r.residue > 0, `residue=${r.residue} matched=${r.matched}`);
  const good = new Map([[VOCAB_ADDR, "dorrin.ashgrove@example.test"]]);
  check("…and a synthetic drawn from outside the vocabulary leaves none",
    coverageResidue(good, files, sweep, ids).residue === 0);
}

// ── defect 3 — SCOPE ─────────────────────────────────────────────────────────────────────────────
console.log("\ndefect 3 — a real value living outside the declared scope");
{
  const files = new Map([
    ["docs/fixtures/a.json", `{"login":"${VOCAB_ADDR}"}`],
    ["docs/some-suite-matrix.mjs", `const ACT = "${VOCAB_ADDR}";`],   // outside docs/fixtures/
  ]);
  const map = new Map([[VOCAB_ADDR, "dorrin.ashgrove@example.test"]]);
  const inScope = new Set(["docs/fixtures/a.json"]);
  const s = scopeOutside(map, files, inScope);
  check("SCOPE catches it: an occurrence outside the declared scope is reported, and named",
    s.outsideTotal > 0 && s.outside.has("docs/some-suite-matrix.mjs"),
    `${s.outsideTotal} outside of ${s.total} total`);
  const wider = new Set([...inScope, "docs/some-suite-matrix.mjs"]);
  check("…and declaring the wider scope clears it", scopeOutside(map, files, wider).outsideTotal === 0);
}

// ── a CORRECT list passes, and applying it leaves zero residue ───────────────────────────────────
console.log("\na correct list");
{
  const files = new Map([
    ["docs/fixtures/a.json", `{"login":"${VOCAB_ADDR}","name":"Quilla Marchbank"}`],
    ["docs/fixtures/README.md", "reviewer quilla.marchbank; see Marchbank for detail"],
  ]);
  const map = new Map([
    [VOCAB_ADDR, "dorrin.ashgrove@example.test"],
    ["quilla.marchbank", "dorrin.ashgrove"],
    ["Quilla Marchbank", "Dorrin Ashgrove"],
    ["quilla", "dorrin"], ["marchbank", "ashgrove"],
  ]);
  const r = coverageResidue(map, files, sweep, ids);
  check("COVERAGE: zero residue over a non-empty set the map actually matches",
    r.scanned > 0 && r.matched > 0 && r.residue === 0, `residue=${r.residue} matched=${r.matched} scanned=${r.scanned}`);
  const s = scopeOutside(map, files, new Set(files.keys()));
  check("SCOPE: nothing outside, and the values do occur", s.total > 0 && s.outsideTotal === 0,
    `${s.outsideTotal} outside of ${s.total}`);
}

// ── vacuity controls — the rows must not pass by having nothing to do ────────────────────────────
console.log("\nvacuity controls (a green from an empty measurement is the failure mode being closed)");
{
  const empty = coverageResidue(new Map([[VOCAB_ADDR, "x@example.test"]]), new Map(), sweep, ids);
  check("an EMPTY file set yields zero residue — so the caller must gate on `scanned > 0`",
    empty.residue === 0 && empty.scanned === 0, `scanned=${empty.scanned}`);
  const noMatch = coverageResidue(new Map([["never-appears-anywhere", "x"]]),
    new Map([["docs/fixtures/a.json", "nothing relevant here"]]), sweep, ids);
  check("a map matching NOTHING yields zero residue — so the caller must gate on `matched > 0`",
    noMatch.residue === 0 && noMatch.matched === 0, `matched=${noMatch.matched}`);
  const s = scopeOutside(new Map([["absent-value", "x"]]), new Map([["docs/fixtures/a.json", "unrelated"]]), new Set());
  check("a value occurring NOWHERE yields zero outside — so the caller must gate on `total > 0`",
    s.outsideTotal === 0 && s.total === 0, `total=${s.total}`);
}

// ── boundary and casing, the two R-26 mechanical findings, as regressions ─────────────────────────
console.log("\nboundary + casing (the rewriter must match the DETECTOR, not a stricter rule)");
{
  check("a token inside an identifier (P_NAME=77) is counted — the detector's boundary, not a stricter one",
    countWholeToken("const P_MARCHBANK = 77;", "marchbank") === 1);
  check("…and is replaced, preserving UPPER case", applyOne("const P_MARCHBANK = 77;", "marchbank", "ashgrove") === "const P_ASHGROVE = 77;");
  check("capitalised prose keeps its capital", applyOne("see Marchbank today", "marchbank", "ashgrove") === "see Ashgrove today");
  check("a lowercase local-part stays lowercase", applyOne("x quilla.marchbank y", "marchbank", "ashgrove") === "x quilla.ashgrove y");
  check("a longer word merely CONTAINING the token is left alone",
    applyOne("marchbankruptcy", "marchbank", "ashgrove") === "marchbankruptcy");
}

// ── scope parsing ────────────────────────────────────────────────────────────────────────────────
console.log("\nscope declaration");
{
  check("a list with no # scope: line falls back to the documented default",
    JSON.stringify(parseScope("# nothing here\na -> b")) === JSON.stringify(DEFAULT_SCOPE));
  check("a # scope: line is honoured", JSON.stringify(parseScope("# scope: docs/fixtures/, docs/x.mjs")) === JSON.stringify(["docs/fixtures/", "docs/x.mjs"]));
  const tracked = ["docs/fixtures/a.json", "docs/fixtures/sub/b.json", "docs/x.mjs", "src/y.js"];
  check("a trailing-slash entry expands RECURSIVELY", expandScope(["docs/fixtures/"], tracked).length === 2);
  check("a glob matches basenames in place", JSON.stringify(expandScope(["docs/*.mjs"], tracked)) === JSON.stringify(["docs/x.mjs"]));
  check("an entry matching nothing contributes nothing (and is not an error here)",
    expandScope(["docs/absent/"], tracked).length === 0);
}

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail === 0 ? 0 : 1);
