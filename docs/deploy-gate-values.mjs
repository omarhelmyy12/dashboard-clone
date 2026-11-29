// R-17 / UID 1471 — does the bundle gate search dist/ for the value the SERVER actually loads?
//
// The gate's job here is: take each credential from .env and prove it did not reach the artifact. It had
// its own extractor for the "take each credential" half, and seven .env shapes defeated it in two grades.
// Four made the value read as empty, so the scan was skipped. Three handed it the WRONG STRING, which it
// searched for, did not find, and reported PASS — while the real secret sat in dist/ verbatim.
//
// SO EVERY DIRTY ROW BELOW PROVES THE DIRTY STATE FIRST. A refusal only means something if the secret was
// really there to find; a gate that refuses everything proves nothing. Each shape writes the TRUE value
// into dist/ and asserts it is present before asking the gate anything.
//
// NO CREDENTIAL IS PRINTED. The sentinel is invented here and shaped so its raw and shell/quote-escaped
// forms differ — the property that defeated three substring filters on the probe. The final row greps the
// gate's own recorded output for it, in every state, because that output is read, pasted and logged.
//
// Run: node docs/deploy-gate-values.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const APP = process.env.T1_APP || path.resolve(fileURLToPath(new URL("..", import.meta.url)));
// R-19: the mutation harness points these at a NEUTERED COPY of the gate. The override lives here,
// in the test, and NOT in the shipped script — a run-time switch inside the gate is what became
// UID 1449. Unset in every normal run, so the default path is what a deploy exercises.
const GATE = process.env.T1_GATE || path.join(APP, "docs", "deploy-bundle-gate.sh");
const dotenv = (await import(pathToFileURL(path.join(APP, "node_modules", "dotenv", "lib", "main.js")).href)).default;

// ── R-18 / UID 1480 — THE SENTINEL HAD TO BE ABLE TO EXHIBIT THE CLASS ──────────────────────────
//
// The previous sentinel was `Sent1nel-Cred-Value-2026-it's-here`. It contains NO character a bundler
// must escape, so `JSON.stringify(SENTINEL).slice(1,-1) === SENTINEL` — measured, identical, 34 chars
// both ways. The bundle therefore held the raw value verbatim, the premise row passed trivially, and
// **no number of added shapes could ever have surfaced the encoding class**, because the subject was
// not encodable. A harness can only find defects its fixture can exhibit.
//
// The BACKSLASH is the one that matters and the one that is measured: esbuild emits it escaped at every
// minify and charset combination, so a search for the decoded value misses it. Backtick and `${` are
// added because they are cheap and are what a template-literal emission would have to escape; they are
// not claimed as separately proven.
//
// `KOZMAN\Administr8tor` is not an exotic shape for a Windows-hosted Odoo deployment.
const SENTINEL = "Sent1nel\\Cred-`V${a}lue-2026-it's-here";
// Vite 6 transforms and minifies with esbuild, so the fixture asks esbuild directly.
const esbuild = createRequire(path.join(APP, "package.json"))("esbuild");
const TREE = fs.mkdtempSync(path.join(os.tmpdir(), "r17-gate-"));
fs.mkdirSync(path.join(TREE, "dist", "assets"), { recursive: true });
fs.mkdirSync(path.join(TREE, "server"), { recursive: true });
fs.writeFileSync(path.join(TREE, "package.json"), '{"name":"x","dependencies":{"express":"1"}}');
fs.writeFileSync(path.join(TREE, "server", "index.js"), "console.log('x');\n");

const results = [];
const check = (n, want, got, note = "") => results.push({ n, want: String(want), got: String(got), ok: String(want) === String(got), note });
const ENVP = path.join(TREE, ".env");
const BUNDLE = path.join(TREE, "dist", "assets", "index-aaa.js");

const runGate = () => {
  try { return { refused: false, out: execFileSync("bash", [GATE, TREE, ENVP], { encoding: "utf8" }) }; }
  catch (e) { return { refused: true, out: `${e.stdout || ""}${e.stderr || ""}` }; }
};
// R-18: the dirty bundle is produced BY ESBUILD, so the bytes on disk are the bytes a real build would
// write. A hand-rolled emitter produced three phantom findings for the auditor; this asks the bundler.
const bundleVia = async (minify = true, charset = "utf8") => {
  const r = await esbuild.transform(`export const k = ${JSON.stringify(SENTINEL)};\n`,
    { minify, charset, loader: "js", format: "esm" });
  return r.code;
};
const DIRTY_CODE = await bundleVia();
const setBundle = (dirty) => fs.writeFileSync(BUNDLE, dirty ? DIRTY_CODE : "// clean bundle\n");

// RECOVERABILITY, not string-presence. What makes this a leak is that the credential can be
// RECONSTRUCTED from the artifact, so the fixture proves that by evaluating the emitted literal back to
// the original value — rather than asserting that some substring appears.
// ── R-19 — EVALUATE THE MODULE, DO NOT PARSE THE LITERAL ────────────────────────────────────────
//
// This used to be `code.match(/"((?:[^"\\]|\\.)*)"/)` — a model of the bundler's QUOTING, exactly as
// `emittedForm` was of its ESCAPING, and the R-18 auditor predicted it. Measured against esbuild:
// it picks whichever quote minimises escaping, so a value containing a double quote is emitted
// SINGLE-quoted, and one containing both kinds or a newline becomes a TEMPLATE LITERAL. The regex was
// wrong for three of six shapes; evaluating is right for seven of seven.
//
// The JS engine is the authority on JS literals, so this asks X instead of modelling X — the same move
// as asking dotenv what it loaded and esbuild what it emitted.
//
// IT EXECUTES THE CODE, and that is only acceptable because of what the code is: this harness evaluates
// bytes IT GENERATED ITSELF, by handing its own sentinel to esbuild a few lines above. Pointing this at
// a real artifact would execute the artifact, which is a different and much worse function.
const recoverFrom = async (code) => {
  try {
    const mod = await import(`data:text/javascript;base64,${Buffer.from(code, "utf8").toString("base64")}`);
    return mod.k;
  } catch { return null; }
};

// The seven shapes, in the two grades the finding distinguishes. `expectValue` is what dotenv loads —
// measured per row, so a shape that stops being interesting is visible rather than silently passing.
const SHAPES = [
  // grade 2 — the extractor took a WRONG non-empty string and affirmed PASS
  ["trailing comment", `ODOO_API_KEY=${SENTINEL} # rotated 2026-01\n`, "affirmed"],
  ["quoted, inner single quote", `ODOO_API_KEY="${SENTINEL}"\n`, "affirmed"],
  ["trailing whitespace", `ODOO_API_KEY=${SENTINEL}   \n`, "affirmed"],
  // grade 1 — the extractor read empty and SKIPPED the scan
  ["export prefix", `export ODOO_API_KEY=${SENTINEL}\n`, "skipped"],
  ["leading space", ` ODOO_API_KEY=${SENTINEL}\n`, "skipped"],
  ["spaces around =", `ODOO_API_KEY = ${SENTINEL}\n`, "skipped"],
  ["UTF-8 BOM", null, "skipped"],                       // built as bytes below
  // the eighth — chosen here, named by nobody, and covered by construction if this is a fix
  ["export + trailing comment", `export ODOO_API_KEY=${SENTINEL} # rotated\n`, "eighth"],
];
const U8BOM = Buffer.from([0xef, 0xbb, 0xbf]);

for (const [label, snippet, grade] of SHAPES) {
  const bytes = snippet === null
    ? Buffer.concat([U8BOM, Buffer.from(`ODOO_API_KEY=${SENTINEL}\nNODE_ENV=production\n`, "utf8")])
    : Buffer.from(`NODE_ENV=production\n${snippet}`, "utf8");
  fs.writeFileSync(ENVP, bytes);
  setBundle(true);

  // 1. PREMISE — dotenv loads the true value. If not, this shape is not testing what it claims.
  const loaded = dotenv.parse(fs.readFileSync(ENVP)).ODOO_API_KEY;
  check(`[${grade}] ${label}: dotenv loads the true value`, true, loaded === SENTINEL,
    loaded === SENTINEL ? "" : `loaded ${JSON.stringify(String(loaded).slice(0, 24))}`);

  // 2. THE DIRTY STATE IS REAL — the secret is in dist/ before the gate is asked anything.
  // The RAW value is legitimately absent — esbuild escaped it. What must hold is that the credential is
  // RECOVERABLE, which is the dirty state this round is about and the reason a raw-only search was blind.
  const code = fs.readFileSync(BUNDLE, "utf8");
  check(`[${grade}] ${label}: credential RECOVERABLE from dist/`, SENTINEL, await recoverFrom(code),
    "reconstructed from the emitted literal, not a substring match");

  // 3. THE GATE REFUSES, and for the right reason.
  const g = runGate();
  check(`[${grade}] ${label}: gate REFUSES`, true, g.refused, g.refused ? "" : "PASSED with the secret in dist/");
  check(`[${grade}] ${label}: says the value reached the artifact`, true,
    /OCCURRENCE\(S\)(,| of the loaded value)/.test(g.out), "distinguishable from a parse or read failure");
  check(`[${grade}] ${label}: not reported as SKIPPED`, false, /SKIP\s+ODOO_API_KEY/.test(g.out),
    "the grade-1 failure was a skip reported as clean");
  check(`[${grade}] ${label}: no secret in the gate output`, false, g.out.includes(SENTINEL),
    "output is read, pasted and logged");
}

// ── THE THIRD STATE (R-3 / UID 1472): "could not check" must not read as "checked, clean" ───────
{
  fs.writeFileSync(ENVP, "NODE_ENV=production\nODOO_API_KEY=\n");
  setBundle(false);
  const g = runGate();
  check("STATE empty value is SKIPPED, not PASSED", true, /SKIP\s+ODOO_API_KEY/.test(g.out), "its own outcome marker");
  check("STATE empty value does not read as checked", false, /PASS\s+ODOO_API_KEY\s+checked/.test(g.out), "never a pass");
  check("STATE empty value says NOT CHECKED", true, /NOT CHECKED/.test(g.out), "in words, not by omission");
  // A genuinely unset optional key must not fail the deploy, or every deploy refuses.
  check("STATE an unset key does not refuse the deploy", false, g.refused, "SMTP_PASS is legitimately unset here");
}
{
  fs.writeFileSync(ENVP, "NODE_ENV=production\nODOO_API_KEY=short\n");
  setBundle(false);
  const g = runGate();
  check("STATE below-floor value is SKIPPED", true, /SKIP\s+ODOO_API_KEY/.test(g.out), "length 5 < floor 8");
  check("STATE below-floor says NOT CHECKED", true, /below the 8-char floor — NOT CHECKED/.test(g.out), "");
}

// ── R-18 / R-2 — EVERY MINIFY AND CHARSET COMBINATION, against the real bundler ─────────────────
for (const minify of [false, true]) {
  for (const charset of ["ascii", "utf8"]) {
    const code = await bundleVia(minify, charset);
    fs.writeFileSync(BUNDLE, code);
    fs.writeFileSync(ENVP, `NODE_ENV=production\nODOO_API_KEY=${SENTINEL}\n`);
    const tag = `minify=${minify} charset=${charset}`;
    check(`BUNDLER ${tag}: raw value absent`, false, code.includes(SENTINEL), "which is why a raw-only search was blind");
    check(`BUNDLER ${tag}: credential RECOVERABLE`, SENTINEL, await recoverFrom(code), "the leak is recoverability, not presence");
    const g = runGate();
    check(`BUNDLER ${tag}: gate REFUSES`, true, g.refused, g.refused ? "" : "PASSED with a recoverable credential in dist/");
    check(`BUNDLER ${tag}: no secret in output`, false, g.out.includes(SENTINEL), "");
  }
}

// ── R-18 / R-3 — THE LOST FAIL. A watched name containing a DIGIT. ──────────────────────────────
// The deleted grep modelled a key name as [A-Z_]+, so a name with a digit escaped it — and the loop's
// FAIL was lost to the pipeline subshell, so the row printed FAIL and the gate still exited 0.
// Today's seven names have no digits, which is the only reason this was unreachable; the triggering
// edit is ADDING A CREDENTIAL TO THE WATCHED LIST.
{
  const gateSrc = fs.readFileSync(GATE, "utf8");
  check("LOSTFAIL the grep re-derivation is gone", false, /grep -qE "\^KEY/.test(gateSrc), "it modelled this script's own output");
  check("LOSTFAIL the loop is not a pipeline", false, /VAL_OUT" \| while/.test(gateSrc), "cmd | while runs in a subshell");
  check("LOSTFAIL it reads from a here-string", true, /done <<< "\$VAL_OUT"/.test(gateSrc), "keeps FAIL in this shell");
  // Behavioural, not just structural: a digit-bearing watched name must FAIL *and* exit non-zero.
  // The mutated copy must live in the REPO's docs/, not the scratch tree: GATE_DIR/REPO_ROOT are derived
  // from the script's own location, so a copy elsewhere cannot resolve dotenv and refuses for that
  // reason instead — a refusal that looks right and proves nothing. Caught by the row below wanting the
  // FAIL line specifically rather than just a non-zero exit.
  const digitGate = path.join(APP, "docs", ".gate-digit-probe.sh");
  fs.writeFileSync(digitGate, gateSrc.replace('"ODOO_API_KEY", "ODOO_PASSWORD"', '"S3_SECRET", "ODOO_PASSWORD"'));
  fs.writeFileSync(ENVP, `NODE_ENV=production\nS3_SECRET=${SENTINEL}\n`);
  fs.writeFileSync(BUNDLE, DIRTY_CODE);
  let refused = false; let out = "";
  try { out = execFileSync("bash", [digitGate, TREE, ENVP], { encoding: "utf8" }); }
  catch (e) { refused = true; out = `${e.stdout || ""}${e.stderr || ""}`; }
  check("LOSTFAIL a digit-bearing name prints FAIL", true, /FAIL\s+S3_SECRET/.test(out), "the row was always printed");
  check("LOSTFAIL and the gate result is non-zero", true, refused, "this is the half that was lost");
  check("LOSTFAIL and it does not say PASS", false, /BUNDLE GATE: PASS/.test(out), "FAIL row then BUNDLE GATE: PASS was the measured defect");
  fs.rmSync(digitGate, { force: true });
}

// ── R-23 / UID 1498 — THE RAW ARM, WHICH NOTHING HAS EVER EXERCISED ─────────────────────────────
//
// PREMISE CORRECTED BY MEASUREMENT. The brief said the raw arm's FAIL never reaches the exit, and that
// the gate passes a plaintext secret with exit 0. It does not: measured at the base tip, a tree
// carrying a plaintext credential exits 1 with `BUNDLE GATE: FAIL` through :200. `bad()` sets FAIL=1
// and the script ends `exit $FAIL`. The arm is UNTESTED, not broken — which is what UID 1498 said when
// it was raised; "untested" had hardened into "broken" by the time it was briefed.
//
// So there is nothing to repair in the gate, and THIS is the deliverable: the row whose absence let the
// matter family grade `credential in artifact` UNTESTED. Neuter :200's FAIL — print without setting the
// flag — and the gate says PASS at exit 0 while printing FAIL. Measured, on a real mutant. Every
// existing leak row feeds the bundler-EMITTED form, which takes the sibling arm at :202, so not one of
// them moves when :200 breaks.
//
// The scenario writes the sentinel VERBATIM rather than through the bundler: that is what makes enc=0
// and selects :200. The second row asserts it really took the raw arm — without that, this block could
// pass through :202 and leave :200 untested, which is the original defect reproduced one level up.
{
  fs.writeFileSync(ENVP, `NODE_ENV=production\nODOO_API_KEY=${SENTINEL}\n`);
  fs.writeFileSync(BUNDLE, `// ${SENTINEL}\n`);
  let refused = false; let out = "";
  try { out = execFileSync("bash", [GATE, TREE, ENVP], { encoding: "utf8" }); }
  catch (e) { refused = true; out = `${e.stdout || ""}${e.stderr || ""}`; }
  check("RAWARM a plaintext credential prints FAIL", true, /FAIL\s+ODOO_API_KEY/.test(out), "printed either way");
  check("RAWARM and it took the RAW arm, not the escaped sibling", true,
    /OCCURRENCE\(S\) of the loaded value/.test(out) && !/as the bundler-escaped form/.test(out),
    "without this the block could pass via :202 and leave :200 untested");
  check("RAWARM and the gate result is non-zero", true, refused, "this is what nothing tested");
  check("RAWARM and it does not say PASS", false, /BUNDLE GATE: PASS/.test(out), "FAIL above BUNDLE GATE: PASS is the shape being guarded");
}

// ── R-18 / R-4 — ONE INVOCATION, ONE ANOMALY POLICY ─────────────────────────────────────────────
{
  const gateSrc = fs.readFileSync(GATE, "utf8");
  check("UNIFY exactly one node invocation", 1, (gateSrc.match(/node -e/g) || []).length, "two evaluators drift");
  fs.writeFileSync(ENVP, `NODE_ENV=production\nODOO_API_KEY=${SENTINEL}\n`);
  setBundle(false);
  const clean = runGate();
  // A NODE_OPTIONS preload emits a stderr line before anything else runs. Previously the value block
  // refused on it and the switch block tolerated it — one file, two verdicts.
  const preload = path.join(TREE, "preload.cjs");
  fs.writeFileSync(preload, 'process.stderr.write("PRELOAD NOISE\\n");\n');
  let noisyRefused = false; let noisyOut = "";
  try { noisyOut = execFileSync("bash", [GATE, TREE, ENVP], { encoding: "utf8", env: { ...process.env, NODE_OPTIONS: `--require ${preload}` } }); }
  catch (e) { noisyRefused = true; noisyOut = `${e.stdout || ""}${e.stderr || ""}`; }
  check("UNIFY a preload gives ONE verdict for the whole gate", true,
    /unrecognised line/.test(noisyOut) || noisyRefused === clean.refused,
    "one policy: unexpected output refuses, and it refuses everywhere");
  check("UNIFY the policy is stated in the refusal", true, /unrecognised line/.test(noisyOut) || !noisyRefused,
    "refusing rather than filtering, and saying so");
}

// ── R-18 / R-4 — NO dist/ MUST NOT REPORT PASS ──────────────────────────────────────────────────
{
  const noDist = fs.mkdtempSync(path.join(os.tmpdir(), "r18-nodist-"));
  fs.mkdirSync(path.join(noDist, "server"), { recursive: true });
  fs.writeFileSync(path.join(noDist, "package.json"), '{"name":"x","dependencies":{"express":"1"}}');
  fs.writeFileSync(path.join(noDist, "server", "index.js"), "console.log('x');\n");
  fs.writeFileSync(path.join(noDist, ".env"), "NODE_ENV=production\n");
  let refused = false; let out = "";
  try { out = execFileSync("bash", [GATE, noDist, path.join(noDist, ".env")], { encoding: "utf8" }); }
  catch (e) { refused = true; out = `${e.stdout || ""}${e.stderr || ""}`; }
  check("NODIST does not report PASS", false, /BUNDLE GATE: PASS/.test(out), "a bundle gate with no bundle checked nothing");
  check("NODIST refuses", true, refused, "could-not-check must not read as clean");
  check("NODIST says why", true, /no bundle under/.test(out), "named, not implied — wording follows the UID 1486 change");
  fs.rmSync(noDist, { recursive: true, force: true });
}

// ── R-19 / UID 1485 — THE FOUR GENUINELY UNTESTED CHECKS ────────────────────────────────────────
//
// Measured by docs/deploy-gate-mutation.mjs: of twelve checks, four were PROTECTED, two REDUNDANT
// (another check refuses the same scenario), two UNMEASURED, and these four UNTESTED — neutering them
// let a bad tree through and nothing noticed.
//
// The express CONTROL is the one that matters most and is the reason this ordering exists: its entire
// job is to prove the scan reached the tree, so every zero below it is vacuous if it is wrong — and it
// could not be shown to fail. A control with no control, standing in for evidence across four rounds.
//
// Each row below drives a tree the check exists to REFUSE, and asserts the gate refuses it. Each is
// demonstrated red under neutering by the mutation harness; a row added without that demonstration is
// another unprotected check wearing a test.
{
  const scenarioTree = (mut) => {
    const t = fs.mkdtempSync(path.join(os.tmpdir(), "r19-row-"));
    fs.mkdirSync(path.join(t, "dist", "assets"), { recursive: true });
    fs.mkdirSync(path.join(t, "server"), { recursive: true });
    fs.writeFileSync(path.join(t, "package.json"), '{"name":"x","dependencies":{"express":"1"}}');
    fs.writeFileSync(path.join(t, "server", "index.js"), "console.log('x');\n");
    fs.writeFileSync(path.join(t, "dist", "assets", "index-a.js"), "// clean bundle\n");
    fs.writeFileSync(path.join(t, ".env"), `NODE_ENV=production\nODOO_API_KEY=${SENTINEL}\n`);
    mut(t);
    return t;
  };
  const gateOn = (t) => {
    try { return { refused: false, out: execFileSync("bash", [GATE, t, path.join(t, ".env")], { encoding: "utf8" }) }; }
    catch (e) { return { refused: true, out: `${e.stdout || ""}${e.stderr || ""}` }; }
  };
  const rows = [
    ["express control", (t) => fs.writeFileSync(path.join(t, "package.json"), '{"name":"x","dependencies":{"koa":"1"}}'),
      /control string is found/, "every zero below it is vacuous if this is wrong"],
    ["env key NAMES in dist/", (t) => fs.writeFileSync(path.join(t, "dist", "assets", "index-a.js"), "var n='ODOO_API_KEY';\n"),
      /ODOO_API_KEY \(in dist\/\)/, "the cheap second check"],
    ["development artifacts", (t) => fs.writeFileSync(path.join(t, "dist", "assets", "index-a.js"), "jsxDEV(1);\n"),
      /jsxDEV/, "a development build must not ship"],
    ["probe routes in dist/", (t) => fs.writeFileSync(path.join(t, "dist", "assets", "index-a.js"), "fetch('/health/__r12_write');\n"),
      /probe routes absent from dist\//, "the leak probes must not reach the client"],
  ];
  for (const [label, damage, msg, why] of rows) {
    const t = scenarioTree(damage);
    const g = gateOn(t);
    check(`UNTESTED ${label}: gate REFUSES its own scenario`, true, g.refused, why);
    check(`UNTESTED ${label}: and names the check`, true, msg.test(g.out), "not just a non-zero exit");
    fs.rmSync(t, { recursive: true, force: true });
  }
}

// ── R-19 / UID 1484 — THE CHARSET THE emittedForm CLAIM IS BOUNDED TO ───────────────────────────
//
// `emittedForm` is `JSON.stringify(v).slice(1,-1)` — a model of esbuild's escaping. At
// `charset: "ascii"` esbuild also escapes non-ASCII as \uXXXX, which that model does not produce, so the
// claim is bounded to `charset: "utf8"`.
//
// THE GATE CANNOT ASK ESBUILD WHERE IT RUNS: esbuild is not a production dependency, so
// `npm ci --omit=dev` leaves it absent from the deployed tree. "Ask X" is unavailable at the point of
// use. So the bound is ASSERTED HERE INSTEAD — from the repo, where the config exists and esbuild does
// — which is the honest version of asking X when X cannot be asked.
//
// Widening emittedForm with a \uXXXX variant was rejected: that is a longer model, not fewer models.
{
  const viteCfg = ["vite.config.js", "vite.config.ts", "vite.config.mjs"]
    .map((f) => path.join(APP, f)).filter((f) => fs.existsSync(f));
  const setsCharset = viteCfg.some((f) => /charset\s*:/.test(fs.readFileSync(f, "utf8")));
  check("CHARSET the project does not override charset", false, setsCharset,
    viteCfg.length ? `checked ${viteCfg.map((f) => path.basename(f)).join(", ")}` : "no vite config found");
  // And the default it therefore inherits, read from Vite rather than assumed.
  let viteDefault = "unknown";
  try {
    const hits = fs.readdirSync(path.join(APP, "node_modules", "vite", "dist", "node", "chunks"))
      .map((f) => fs.readFileSync(path.join(APP, "node_modules", "vite", "dist", "node", "chunks", f), "utf8"))
      .join("").match(/charset:\s*"([a-z0-9]+)"/g) || [];
    if (hits.length && hits.every((h) => h.includes('"utf8"'))) viteDefault = "utf8";
    else if (hits.length) viteDefault = "mixed";
  } catch { /* vite absent */ }
  check("CHARSET Vite's own default is utf8", "utf8", viteDefault,
    "read from Vite's source; if this changes, emittedForm's bound moves with it");
  // The non-ASCII gap itself, stated by measurement rather than by comment.
  const nonAscii = "Sent1nel-Válue-→-2026-abcdef";
  const asciiCode = (await esbuild.transform(`export const k = ${JSON.stringify(nonAscii)};\n`,
    { minify: true, charset: "ascii", loader: "js", format: "esm" })).code;
  const model = JSON.stringify(nonAscii).slice(1, -1);
  check("CHARSET the ascii gap is real, and bounded", false, asciiCode.includes(model),
    "at charset:ascii esbuild escapes non-ASCII and emittedForm would miss it — which is why the bound is asserted above");
}

// ── MUST-PASS CONTROL — the row that caught the false pass on the last deploy (UID 1466) ────────
{
  fs.writeFileSync(ENVP, `NODE_ENV=production\nODOO_API_KEY=${SENTINEL}\n`);
  setBundle(false);
  const g = runGate();
  check("CONTROL clean tree + real value: PASSES", false, g.refused, g.refused ? "the gate refuses everything — nothing above means anything" : "");
  check("CONTROL it says it CHECKED", true, /PASS\s+ODOO_API_KEY\s+checked/.test(g.out), "not silence, not a skip");
  check("CONTROL no secret in a passing run's output", false, g.out.includes(SENTINEL), "every state, not just refusals");
}

const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.n, 54)} want=${pad(r.want, 6)} got=${pad(r.got, 6)} ${r.note}`); }
console.log(`\n${pass}/${results.length} passed  (gate=${GATE})`);
fs.rmSync(TREE, { recursive: true, force: true });
process.exit(pass === results.length ? 0 : 1);
