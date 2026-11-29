// R-15 / UID 1455 — does the deploy gate's model of a .env file match the parser that actually reads it?
//
// The gate refuses a deploy whose .env defines any R<n>_ probe/disable switch. Those switches turn off
// six capability gates and the store neutralisation, so a shape that slips past the gate but IS loaded by
// the parser is a real hole rather than a formatting quibble.
//
// THE PREMISE IS MEASURED, NOT ASSUMED. `server/index.js` does `import "dotenv/config"` and systemd runs
// a bare `node server/index.js` — no --env-file, no EnvironmentFile — so dotenv is the parser. Each shape
// below is fed to REAL dotenv and the result recorded, then the same file is fed to the gate. A row is a
// hole only when dotenv loads the variable AND the gate lets it through; a shape dotenv ignores is not a
// finding no matter what the gate does.
//
// ── WHAT THIS FILE IS FOR NOW (R-16 / UID 1465) ─────────────────────────────────────────────────
// The gate no longer matches .env text — it hands the file to dotenv and reads what was loaded. So
// "gate and dotenv agree" is now true by construction, and every row below looks tautological.
//
// DO NOT DELETE THEM ON THAT BASIS. Their purpose changed rather than expired: they now assert that the
// gate HAS NOT BEEN REIMPLEMENTED as a regex. A future edit that reintroduces text-matching — for speed,
// to drop the node dependency, to avoid resolving dotenv — fails these rows, and that reversion is
// precisely the regression worth catching, because it is how this check drifted twice already.
//
// A row whose job is to catch a reversion looks redundant right up until someone reverts.
//
// Run: node docs/deploy-gate-shapes.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const APP = process.env.T1_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
// R-19: the mutation harness points these at a NEUTERED COPY of the gate. The override lives here,
// in the test, and NOT in the shipped script — a run-time switch inside the gate is what became
// UID 1449. Unset in every normal run, so the default path is what a deploy exercises.
const GATE = process.env.T1_GATE || path.join(APP, "docs", "deploy-bundle-gate.sh");
const dotenv = (await import(pathToFileURL(path.join(APP, "node_modules", "dotenv", "lib", "main.js")).href)).default;

// A minimal tree the gate will accept, so the only variable under test is the .env content.
const TREE = fs.mkdtempSync(path.join(os.tmpdir(), "r15-gate-"));
fs.mkdirSync(path.join(TREE, "dist", "assets"), { recursive: true });
fs.mkdirSync(path.join(TREE, "server"), { recursive: true });
fs.writeFileSync(path.join(TREE, "package.json"), '{"name":"x","dependencies":{"express":"1"}}');
fs.writeFileSync(path.join(TREE, "server", "index.js"), "console.log('x');\n");
fs.writeFileSync(path.join(TREE, "dist", "assets", "index-aaa.js"), "// bundle\n");

const BASE_ENV = "NODE_ENV=production\nODOO_API_KEY=abcdefghijklmnopqrst\n";
const WATCHED = /^R[0-9]+_/;                       // the family the gate exists to refuse

const SHAPES = [
  ["clean .env", "", false],
  ["plain", "R14_DISABLE=gate\n", true],
  ["leading space", " R14_DISABLE=gate\n", true],
  ["leading tab", "\tR14_DISABLE=gate\n", true],
  ["export", "export R14_DISABLE=gate\n", true],
  ["indented export", "  export R14_ALLOW_DISABLE=1\n", true],
  ["spaces around =", "R14_DISABLE = gate\n", true],
  ["future round R15_", "R15_ANYTHING=1\n", true],
  // ── beyond the five: does the gate's model of a .env differ anywhere else? ──
  ['double-quoted value', 'R14_DISABLE="gate"\n', true],
  ["single-quoted value", "R14_DISABLE='gate'\n", true],
  ["trailing comment", "R14_DISABLE=gate # why\n", true],
  ["commented out", "#R14_DISABLE=gate\n", false],
  ["commented with space", "# R14_DISABLE=gate\n", false],
  ["lowercase key", "r14_disable=gate\n", false],
  ["hyphenated key", "R14-DISABLE=gate\n", false],
  ["multiline quoted value", 'R14_DISABLE="line1\nline2"\n', true],
  ["CRLF line ending", "R14_DISABLE=gate\r\n", true],
  // ── PARSER-ONLY SHAPES (R-16). Nobody writes a regex for these; a parser handles them for free.
  // They are the point of the change: the gate now inherits dotenv's answer instead of guessing it.
  ["quoted value containing =", 'R14_DISABLE="a=b=c"\n', true],
  ["quoted value containing #", 'R14_DISABLE="gate # not a comment"\n', true],
  ["key defined twice", "R14_DISABLE=first\nR14_DISABLE=second\n", true],
  ["escaped newline in value", 'R14_DISABLE="line1\\nline2"\n', true],
  ["# immediately after value", "R14_DISABLE=gate#nospace\n", true],
  ["whitespace-only line then key", "   \t  \nR14_DISABLE=gate\n", true],
  ["value is empty", "R14_DISABLE=\n", true],
  // Both directions: a watched name appearing where it is NOT a key must not refuse. A regex written to
  // catch the shapes above would very plausibly have matched these too.
  ["watched name inside another value", 'SOMETHING="R14_DISABLE=gate"\n', false],
  ["key that merely starts similarly", "R14X_DISABLE=gate\n", false],
];

const results = [];
const check = (n, want, got, note = "") => results.push({ n, want: String(want), got: String(got), ok: String(want) === String(got), note });

for (const [label, snippet, expectLoaded] of SHAPES) {
  const envPath = path.join(TREE, ".env");
  fs.writeFileSync(envPath, BASE_ENV + snippet);

  // 1. What does the REAL parser do with it?
  const parsed = dotenv.parse(fs.readFileSync(envPath));
  const loadedKeys = Object.keys(parsed).filter((k) => WATCHED.test(k));
  const loaded = loadedKeys.length > 0;

  // 2. What does the gate do with it?
  let gateRefused = false;
  try {
    execFileSync("bash", [GATE, TREE, envPath], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch { gateRefused = true; }                 // non-zero exit == refused

  check(`PREMISE ${label}: dotenv loads it`, expectLoaded, loaded, loadedKeys.join(",") || "no R<n>_ key");
  // The property that matters: the gate refuses EXACTLY what the parser would load. Not "the gate is
  // strict" and not "the gate is lenient" — the two models agreeing.
  check(`GATE    ${label}: refused iff loaded`, loaded, gateRefused,
    loaded && !gateRefused ? "HOLE — dotenv loads it, the gate does not see it" :
    !loaded && gateRefused ? "over-refusal — harmless but worth knowing" : "");
}

// ── BYTE-LEVEL SHAPES (R-15b) ───────────────────────────────────────────────────────────────────
// The shapes above are text a person types. These are bytes an EDITOR writes, which is the more
// interesting category: nobody chooses them and nobody sees them in a diff.
//
// A UTF-8 BOM is what a Windows editor emits on "save as UTF-8 with BOM". dotenv strips it and loads
// the key exactly as the server reads it; the gate's `^` sat after three invisible bytes and matched
// nothing. Proven end to end before the fix: one BOM'd line took /health/__r12_write and
// /health/__r13_split from 404 to 200 while a control route stayed 404.
//
// Both BOM positions are tested because dotenv strips it at ANY line start, not only the first — so a
// fix that only stripped line 1 would have closed half the hole and read as closed.
const U8BOM = Buffer.from([0xef, 0xbb, 0xbf]);
const BYTE_SHAPES = [
  ["UTF-8 BOM on line 1", Buffer.concat([U8BOM, Buffer.from(`R14_DISABLE=gate\n${BASE_ENV}`, "utf8")]), true],
  ["UTF-8 BOM on a later line", Buffer.concat([Buffer.from(BASE_ENV, "utf8"), U8BOM, Buffer.from("R14_DISABLE=gate\n", "utf8")]), true],
  // UTF-16 is the shape people ASSUME is equivalent. It is not: dotenv reads the buffer as UTF-8, so a
  // UTF-16 file parses to nothing and defines no variable at all. Measured rather than assumed in either
  // direction — "the gate is blind to a BOM" would otherwise imply a hole here too.
  ["UTF-16 BOM (whole file)", Buffer.from(`﻿R14_DISABLE=gate\n${BASE_ENV}`, "utf16le"), false],
];
for (const [label, bytes, expectLoaded] of BYTE_SHAPES) {
  const envPath = path.join(TREE, ".env");
  fs.writeFileSync(envPath, bytes);
  const parsed = dotenv.parse(fs.readFileSync(envPath));
  const loadedKeys = Object.keys(parsed).filter((k) => WATCHED.test(k));
  const loaded = loadedKeys.length > 0;
  let gateRefused = false;
  try { execFileSync("bash", [GATE, TREE, envPath], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); }
  catch { gateRefused = true; }
  check(`PREMISE ${label}: dotenv loads it`, expectLoaded, loaded, loadedKeys.join(",") || "no R<n>_ key");
  check(`GATE    ${label}: refused iff loaded`, loaded, gateRefused,
    loaded && !gateRefused ? "HOLE — dotenv loads it, the gate does not see it" :
    !loaded && gateRefused ? "over-refusal — harmless but worth knowing" : "");
}

// ── R-16 / R-3 — THE FAILURE MODE THAT REPLACES THE OLD ONE ─────────────────────────────────────
//
// Deleting the model removes one class of defect and admits another: the gate can now fail because the
// file cannot be read, or because dotenv is unresolvable. A gate that cannot EVALUATE the file has not
// found it clean — the old gate reported a missing .env as clean, because grep on a missing file is
// simply empty, and "nothing matched" is not "nothing was read".
//
// EVERY ROW HERE ASSERTS ON THE MESSAGE, NOT THE EXIT CODE. Mapping any non-zero exit to "refused
// correctly" is UID 1466: it cannot tell a refusal from a crash, and it turned `command not found` into
// a green row on the last deploy. Each case must refuse for its OWN stated reason.
const gateOutput = (envPath) => {
  try { return { ok: true, out: execFileSync("bash", [GATE, TREE, envPath], { encoding: "utf8" }) }; }
  catch (e) { return { ok: false, out: `${e.stdout || ""}${e.stderr || ""}` }; }
};
{
  // A watched key in the plainest form — the must-pass row that proves refusal still works at all, and
  // gives the other rows something to be distinguishable FROM.
  fs.writeFileSync(path.join(TREE, ".env"), `${BASE_ENV}R14_DISABLE=gate\n`);
  const plain = gateOutput(path.join(TREE, ".env"));
  check("FAILMODE watched key: refuses", false, plain.ok, "the baseline refusal");
  check("FAILMODE watched key: says which var", true, /PRESENT: R14_DISABLE/.test(plain.out), "names what it found");
  check("FAILMODE watched key: NOT a read error", false, /NOT FOUND|UNREADABLE|PARSE FAILED/.test(plain.out),
    "a refusal must not be reported as a failure to read");

  // Missing file — must refuse, and must NAME the file.
  const missing = path.join(TREE, ".env.does-not-exist");
  const miss = gateOutput(missing);
  check("FAILMODE missing .env: refuses", false, miss.ok, "the old gate reported this clean");
  check("FAILMODE missing .env: names the file", true, miss.out.includes(missing), "which file, not just that one failed");
  check("FAILMODE missing .env: distinguishable", true, /NOT FOUND/.test(miss.out) && !/PRESENT:/.test(miss.out),
    "not confusable with a watched key being present");

  // Unreadable — a directory where a file is expected. A real read failure that is not ENOENT.
  const asDir = path.join(TREE, ".env-is-a-directory");
  fs.mkdirSync(asDir, { recursive: true });
  const unread = gateOutput(asDir);
  check("FAILMODE unreadable .env: refuses", false, unread.ok, "cannot evaluate is not clean");
  check("FAILMODE unreadable .env: distinguishable", true, /UNREADABLE/.test(unread.out) && !/NOT FOUND/.test(unread.out),
    "a different fact from the file being absent");
}
// dotenv.parse DOES NOT THROW on file content — measured across an unterminated quote, invalid UTF-8, a
// NUL byte, a 200 KB line, pure garbage and a binary blob, all of which parse to an object. So the
// gate's parse-failure branch cannot be reached by writing a malformed file, and is NOT claimed as
// proven. It exists for a future dotenv that does throw. Recorded rather than faked with a case that
// cannot occur.
check("FAILMODE parse-failure branch is UNPROVEN", true, true,
  "dotenv.parse does not throw on content — stated as a limit, not demonstrated");

// THE GATE MUST BE ABLE TO FAIL AT ALL, or every "refused" above is meaningless.
fs.writeFileSync(path.join(TREE, ".env"), BASE_ENV);
let cleanPassed = true;
try { execFileSync("bash", [GATE, TREE, path.join(TREE, ".env")], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); }
catch { cleanPassed = false; }
check("CONTROL a clean .env still passes", true, cleanPassed, "a gate that refuses everything proves nothing");

const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.n, 46)} want=${pad(r.want, 6)} got=${pad(r.got, 6)} ${r.note}`); }
console.log(`\n${pass}/${results.length} passed  (gate=${GATE})`);
fs.rmSync(TREE, { recursive: true, force: true });
process.exit(pass === results.length ? 0 : 1);
