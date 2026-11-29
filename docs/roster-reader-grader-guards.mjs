#!/usr/bin/env node
// The mutation grader's own guards, each seen refusing, and each scenario graded against a grader with that
// guard removed. (A check nobody has seen return the wrong answer is not yet a check, and that applies to this
// harness too.)
//
// Each scenario builds a throwaway git repo in the OS temp directory. It holds:
// - the real server/, shared/ and support files
// - the SHIPPED grader and proof module, byte-identical, unless the scenario says otherwise
// - a STUB matrix. Row P21 is red exactly when the `rless` mutation is present, and an optional P22 is too.
//   It follows the real matrix's contract: exit 0 all rows green, 1 some red, 2 could not look (with rows
//   missing from --json). Environment switches make it misbehave on purpose, and only while a mutation is
//   present, so the control run stays clean.
// Every scenario runs TWICE:
//   shipped   against the shipped grader. It must meet its expectation (exit code, explaining line, and no copy
//             left behind).
//   weakened  against the grader with the guard this scenario exists to see removed or loosened. It must NOT
//             meet its expectation. Otherwise the scenario cannot see its guard and proves nothing.
// A scenario whose own setup changes the grader or proof module says so in `what`. Nothing here touches this
// worktree.
//
// Not driven by any scenario: a SIGKILL or a power loss during a grade, after which the copy is left under
// node_modules/.cache. No handler runs in that case. (An earlier version of this header said the landed()
// read-back could not be staged. It can: G22 writes a lone surrogate, which the file system stores as U+FFFD.)
//
//   node docs/roster-reader-grader-guards.mjs     exit 0 every scenario as expected, both ways · 1 otherwise
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const GRADER = "docs/roster-reader-empty-read-mutants.mjs"; const PROOF = "docs/mutation-proof.mjs"; const CLIENT = "docs/uid1734-reconciliation-preview-client.mjs";
const FIXTURE = "docs/fixtures/roster-reader-openpyxl.xlsx";
const graderText = fs.readFileSync(path.join(REPO, GRADER), "utf8"); const proofText = fs.readFileSync(path.join(REPO, PROOF), "utf8");
const RLESS = "const index = reference ? columnIndex(reference) : nextColumn;";
const toCRLF = (t) => t.replace(/\r?\n/g, "\r\n");
const once = (text, from, to, label) => { const n = text.split(from).length - 1; if (n !== 1) throw new Error(`${label}: anchor occurs ${n} times: ${from.slice(0, 70)}`); return text.split(from).join(to); };
// Add a mutant to the grader's data, whichever line ending the grader text has.
const withMutant = (text, entry) => { const m = text.match(/const MUTANTS = \[\r?\n/g); if (!m || m.length !== 1) throw new Error("MUTANTS anchor");
  const eol = m[0].endsWith("\r\n") ? "\r\n" : "\n"; return text.replace(m[0], () => `${m[0]}  ${entry}${eol}`); };
// Empty the grader's MUTANTS list (data only).
const withoutMutants = (text) => { const start = text.indexOf("const MUTANTS = ["); const end = text.indexOf("\n];", start); if (start < 0 || end < 0) throw new Error("MUTANTS block");
  return `${text.slice(0, start)}const MUTANTS = [${text.slice(end)}`; };

const STUB_MATRIX = `
import fs from "node:fs"; import path from "node:path";
const arg = (f) => process.argv[process.argv.indexOf(f) + 1];
const subject = arg("--subject"); const out = arg("--json"); const env = process.env;
const present = !fs.readFileSync(path.join(subject, "server/company-account-reconciliation.mjs"), "utf8").includes(${JSON.stringify(RLESS)});
if (present && env.STUB_STRAY) fs.writeFileSync(path.join(subject, "server/stray.txt"), "left behind by a run\\n");
if (present && env.STUB_DOTFILE) fs.writeFileSync(path.join(subject, "server/.stray.json"), "{}\\n");
if (present && env.STUB_DOCS) fs.writeFileSync(path.join(subject, "docs/fixtures/stray.txt"), "left behind\\n");
if (present && env.STUB_REWRITE) { const p = path.join(subject, "package.json"); const t = fs.readFileSync(p, "utf8"); fs.writeFileSync(p, "[" + t.slice(1)); }   // same size, new bytes
if (present && env.STUB_EMPTYDIR) fs.mkdirSync(path.join(subject, "server/empty-dir-left-behind"));
if (present && env.STUB_LINK) fs.symlinkSync(env.STUB_LINK, path.join(subject, "server/link-left-behind"), "junction");
if (present && env.STUB_KILL_NM) fs.rmSync(path.resolve(subject, "../../express"), { recursive: true, force: true });   // REPO/node_modules/express
if (present && env.STUB_BADJSON) { fs.writeFileSync(out, "{ not json"); process.exit(1); }
if (present && env.STUB_HANG) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20000);   // "hangs", but ends by itself: no orphan
const rows = [{ id: "P21", kind: "DEFECT", label: "stub", ok: env.STUB_RED_CONTROL ? false : !present }];
if (env.STUB_TWO) rows.push({ id: "P22", kind: "DEFECT", label: "stub", ok: !present });
const written = present && (env.STUB_DROP_ROW || env.STUB_CNL_SHAPE) ? rows.slice(0, 1) : rows;
fs.writeFileSync(out, JSON.stringify({ results: written }));
if (present && (env.STUB_EXIT2_FULL || env.STUB_CNL_SHAPE)) process.exit(2);
process.exit(rows.every((r) => r.ok) ? 0 : 1);
`;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "roster-grader-guards-"));
let serial = 0;
function makeRepo({ grader, proof = proofText, gitInit = true, dirty = false, badUtf8 = null, noNodeModules = false, omitFixture = false }) {
  const dir = path.join(tmp, `r${serial += 1}`); fs.mkdirSync(path.join(dir, "docs/fixtures"), { recursive: true });
  for (const d of ["server", "shared"]) fs.cpSync(path.join(REPO, d), path.join(dir, d), { recursive: true });
  for (const f of ["package.json", CLIENT, "docs/uid1723-account-reconciliation.mjs", ...(omitFixture ? [] : [FIXTURE])]) fs.copyFileSync(path.join(REPO, f), path.join(dir, f));
  if (badUtf8) fs.appendFileSync(path.join(dir, CLIENT), Buffer.from(badUtf8));
  fs.writeFileSync(path.join(dir, GRADER), grader); fs.writeFileSync(path.join(dir, PROOF), proof);
  fs.writeFileSync(path.join(dir, "docs/roster-reader-empty-read-matrix.mjs"), STUB_MATRIX);
  if (!noNodeModules) fs.mkdirSync(path.join(dir, "node_modules/express"), { recursive: true });   // the grader checks only that it exists
  fs.writeFileSync(path.join(dir, ".gitignore"), "node_modules/\n");
  if (gitInit) for (const args of [["init", "-q"], ["config", "user.email", "guards@example.test"], ["config", "user.name", "guards"], ["config", "core.autocrlf", "false"], ["add", "-A"], ["commit", "-q", "-m", "stub"]]) {
    const r = spawnSync("git", args, { cwd: dir, encoding: "utf8" }); if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  }
  if (dirty) fs.appendFileSync(path.join(dir, "package.json"), "\n");
  return dir;
}
const leftovers = (dir) => { const c = path.join(dir, "node_modules/.cache"); return fs.existsSync(c) ? fs.readdirSync(c).filter((n) => n.startsWith("roster-reader-mutants-")) : []; };
function runOnce(s, grader) {
  const dir = makeRepo({ grader, proof: s.proof, gitInit: s.gitInit !== false, dirty: s.dirty, badUtf8: s.badUtf8, noNodeModules: s.noNodeModules, omitFixture: s.omitFixture });
  const env = { ...process.env, ...(s.env ? s.env(tmp) : {}) };
  const r = spawnSync(process.execPath, [path.join(dir, GRADER), ...s.args], { cwd: dir, encoding: "utf8", env, timeout: 120000 });
  const out = `${r.stdout}${r.stderr}`;
  const met = r.status === s.exit && s.expect.test(out) && !leftovers(dir).length && (!s.after || s.after(tmp));
  return { met, status: r.status, out, left: leftovers(dir) };
}

const base = (s) => (s.grader ? s.grader(graderText) : graderText);
const W = { // weakenings: each removes or loosens ONE guard. Each [anchor, replacement] must occur once in the scenario's grader.
  control: [["if (control.couldNotLook || control.red.length || control.status !== 0) {", "if (false) {"]],
  controlAlways: [["if (control.couldNotLook || control.red.length || control.status !== 0) {", "if (true) {"]],
  digest: [["if (treeDigest() !== baseline) {", "if (false) {"]],
  digestSizeOnly: [["entries.push(`${rel}\\0${sha(fs.readFileSync(full))}`);", "entries.push(`${rel}\\0${fs.statSync(full).size}`);"]],
  digestNoDirs: [["entries.push(`${rel}/`); walk(full);", "walk(full);"]],
  digestNoDotfiles: [["const walk = (dir) => { for (const name of fs.readdirSync(dir)) {", "const walk = (dir) => { for (const name of fs.readdirSync(dir).filter((n) => !n.startsWith(\".\"))) {"]],
  digestNoDocs: [["const walk = (dir) => { for (const name of fs.readdirSync(dir)) {", "const walk = (dir) => { for (const name of fs.readdirSync(dir).filter((n) => n !== \"docs\")) {"]],
  linkCheck: [["if (st.isSymbolicLink()) { console.log(`COULD NOT LOOK: a link appeared in the copy: ${rel} (never followed)`); process.exit(2); }", ""]],
  onlyUnknown: [["if (!ids.length || ids.some((id) => !id) || unknown.length) {", "if (!ids.length) {"]],
  selfTestGate: [["if (!proofTest.ok) {", "if (false) {"]],
  identity: [["if (graded.applyEdit !== applyEdit || graded.landed !== landed || graded.proofShowsEdit !== proofShowsEdit || graded.renderProof !== renderProof) {", "if (false) {"]],
  editless: [["if (editless.length) {", "if (false) {"]],
  cancelling: [["if (unchanged.length) {", "if (false) {"]],
  gitStatus: [["if (r.status !== 0 || r.error) {", "if (r.error) {"]],
  dirtyGate: [["if (dirty && !process.argv.includes(\"--allow-dirty\")) {", "if (false) {"]],
  uncommittedLabel: [["const uncommitted = dirty ?", "const uncommitted = false ?"]],
  perMutantProof: [["if (!proofShowsEdit(edit.proof, text, edit.mutated)) {", "if (false) {"]],
  survived: [[": got.length === 0 ? \"SURVIVED\"", ": got.length === 0 ? \"KILLED-EXACT\""]],
  exactVerdict: [[": JSON.stringify(got) === JSON.stringify(want) ? \"KILLED-EXACT\" : \"KILLED-DIFFERENT\";", ": got.length ? \"KILLED-EXACT\" : \"KILLED-DIFFERENT\";"]],
  staleAnchor: [["if (edit.live !== true) { console.log(`MUTANT ${mutant.id}: not applied in ${file} (${edit.reason})`); live = false; break; }", "if (edit.live !== true) continue;"]],
  utf8: [["if (!Buffer.from(text, \"utf8\").equals(bytes)) {", "if (false) {"]],
  utf8Length: [["if (!Buffer.from(text, \"utf8\").equals(bytes)) {", "if (Buffer.from(text, \"utf8\").length !== bytes.length) {"]],
  uncaught: [["process.on(\"uncaughtException\",", "void (\"uncaughtException\","]],
  cleanup: [["  if (copy) removeTree(copy);", "  void copy;"]],
  anyExact: [["exact === outcomes.length ? 0 : 1", "exact > 0 ? 0 : 1"]],
  firstCouldNotLook: [["outcomes.some((o) => o.verdict === \"COULD-NOT-LOOK\") ? 2", "outcomes[0].verdict === \"COULD-NOT-LOOK\" ? 2"]],
  runExitCode: [["if (!fs.existsSync(out) || ![0, 1].includes(r.status)) return", "if (!fs.existsSync(out)) return"]],
  runRowCount: [["if (fullRowCount !== null && results.length !== fullRowCount) return", "if (false) return"]],
  runBoth: [["if (!fs.existsSync(out) || ![0, 1].includes(r.status)) return", "if (!fs.existsSync(out)) return"], ["if (fullRowCount !== null && results.length !== fullRowCount) return", "if (false) return"]],
  nmPost: [["if (!fs.existsSync(path.join(REPO, \"node_modules\", \"express\"))) { console.log(\"COULD NOT LOOK: node_modules was damaged during grading\"); process.exit(2); }", ""]],
  nmPre: [["if (!fs.existsSync(path.join(REPO, \"node_modules\", \"express\"))) { console.log(\"COULD NOT LOOK: node_modules is not installed (run npm ci)\"); process.exit(2); }", ""]],
  noneGraded: [["if (!outcomes.length) { console.log(\"COULD NOT LOOK: no mutant was graded\"); process.exit(2); }", ""]],
  loadGuard: [["} catch (e) { console.log(`COULD NOT LOOK: the proof module failed to load:", "} catch (e) { throw e; console.log(`COULD NOT LOOK: the proof module failed to load:"]],
  landedReadBack: [["if (!landed(fs.readFileSync(p, \"utf8\"), edit.mutated)) {", "if (false) {"]],
  verdictGate: [["if (code === 0 && verdict !== 0) {", "if (false) {"]],
  matrixTimeout: [["{ encoding: \"utf8\", timeout: MATRIX_TIMEOUT_MS });", "{ encoding: \"utf8\" });"]],
  timeoutSetting: [["if (!/^[1-9]\\d{0,6}$/.test(v)) {", "if (false) {"]],
};
const BLIND = `{ id: "blind", why: "a mutation the stub cannot see", edits: [[S, "const input = reconciliationRequest(req);", "const input = reconciliationRequest(req); /* blind */"]], red: ["P21"] },`;
const INVALID_BYTE = [0x2f, 0x2f, 0x20, 0xe9, 0x0a];                // "// \xE9\n": decodes to U+FFFD, which re-encodes LONGER
const INVALID_SAME_LENGTH = [0x2f, 0x2f, 0x20, 0xf0, 0x90, 0x80, 0x0a];   // "// \xF0\x90\x80\n": one U+FFFD, re-encoded to 3 bytes, the SAME length
const SCENARIOS = [
  { id: "G1-TWIN", what: "an ordinary subset run is graded: exit 0, labelled SUBSET, killed exactly", args: ["--only", "rless"], exit: 0, expect: /SUBSET \(1 of \d+ mutants, --only\).*1\/1 killed/s, weaken: W.controlAlways },
  { id: "G1b-TWIN-CRLF", what: "the same run with the grader and the proof module in CRLF, as a Windows checkout has them", grader: toCRLF, proof: toCRLF(proofText), args: ["--only", "rless"], exit: 0, expect: /1\/1 killed/, weaken: W.controlAlways },
  { id: "G2-STRAY-FILE", what: "a run that leaves a NEW file in the copy is refused", env: () => ({ STUB_STRAY: "1" }), args: ["--only", "rless"], exit: 2, expect: /not byte-identical to its state after the control run/, weaken: W.digest },
  { id: "G2b-REWRITE", what: "a run that rewrites an existing file IN PLACE (same size, new bytes) is refused", env: () => ({ STUB_REWRITE: "1" }), args: ["--only", "rless"], exit: 2, expect: /not byte-identical/, weaken: W.digestSizeOnly },
  { id: "G2c-EMPTY-DIR", what: "a run that leaves an empty directory is refused", env: () => ({ STUB_EMPTYDIR: "1" }), args: ["--only", "rless"], exit: 2, expect: /not byte-identical/, weaken: W.digestNoDirs },
  { id: "G2d-LINK", what: "a run that leaves a link (junction) is refused, never followed: the link's target survives", env: (t) => { const target = path.join(t, "link-target"); fs.mkdirSync(target, { recursive: true }); fs.writeFileSync(path.join(target, "keep.txt"), "must survive\n"); return { STUB_LINK: target }; },
    after: (t) => fs.existsSync(path.join(t, "link-target/keep.txt")), args: ["--only", "rless"], exit: 2, expect: /a link appeared in the copy/, weaken: W.linkCheck },
  { id: "G2e-DOTFILE", what: "a run that leaves a DOTFILE (the server's own stores are dotfiles) is refused", env: () => ({ STUB_DOTFILE: "1" }), args: ["--only", "rless"], exit: 2, expect: /not byte-identical/, weaken: W.digestNoDotfiles },
  { id: "G2f-DOCS-STRAY", what: "a run that leaves a file under docs/ is refused", env: () => ({ STUB_DOCS: "1" }), args: ["--only", "rless"], exit: 2, expect: /not byte-identical/, weaken: W.digestNoDocs },
  { id: "G3-UNKNOWN-ONLY", what: "--only naming no real mutant is refused", args: ["--only", "rles"], exit: 2, expect: /--only must name mutants in MUTANTS/, weaken: W.onlyUnknown },
  { id: "G3b-PARTIAL-ONLY", what: "--only with one real and one unknown id is refused, not run on the real one", args: ["--only", "rless,rles"], exit: 2, expect: /unknown: rles/, weaken: W.onlyUnknown },
  { id: "G4-PROOF-SELFTEST", what: "a proof module whose self-test mispredicts one control stops the grade (module changed on purpose)", proof: once(proofText, 'fails: ["VOID"] },', 'fails: ["TWICE"] },', "G4"), args: ["--only", "rless"], exit: 2, expect: /liveness proof does not discriminate/, weaken: W.selfTestGate },
  { id: "G4b-PROOF-ALIAS", what: "a proof module that self-tests one checker but EXPORTS another (always true) is refused (module changed on purpose)",
    proof: `${once(proofText, "export function proofShowsEdit(", "function proofShowsEdit(", "G4b")}\nconst looseCheck = () => true;\nexport { looseCheck as proofShowsEdit };\n`, args: ["--only", "rless"], exit: 2, expect: /not the one this grader calls/, weaken: W.identity },
  { id: "G4c-PROOF-LOAD", what: "a proof module that fails to load is could-not-look, exit 2 (module changed on purpose: a syntax error)", proof: `${proofText}\nthis is not javascript (\n`, args: ["--only", "rless"], exit: 2, expect: /the proof module failed to load/, weaken: W.loadGuard },
  { id: "G5-EDITLESS", what: "a mutant with no edits is refused (grader data changed on purpose)", grader: (t) => withMutant(t, '{ id: "editless", why: "no edits", edits: [], red: ["P21"] },'), args: ["--only", "rless"], exit: 2, expect: /mutants with no edits: editless/, weaken: W.editless },
  { id: "G5b-EDITLESS-CRLF", what: "the same on a CRLF grader", grader: (t) => withMutant(toCRLF(t), '{ id: "editless", why: "no edits", edits: [], red: ["P21"] },'), args: ["--only", "rless"], exit: 2, expect: /mutants with no edits: editless/, weaken: W.editless },
  { id: "G6-CANCELLING", what: "edits that cancel out are COULD-NOT-LOOK (grader data changed on purpose)",
    grader: (t) => withMutant(t, `{ id: "cancel", why: "cancels", edits: [[M, ${JSON.stringify(RLESS)}, "const index = 0; /* cancel */"], [M, "const index = 0; /* cancel */", ${JSON.stringify(RLESS)}]], red: ["P21"] },`), args: ["--only", "cancel"], exit: 2, expect: /its edits leave server\/company-account-reconciliation\.mjs unchanged/, weaken: W.cancelling },
  { id: "G7-NOT-A-REPO", what: "a failed git command is could-not-look, not a clean tree", gitInit: false, args: ["--only", "rless"], exit: 2, expect: /COULD NOT LOOK: git status --porcelain failed/, weaken: W.gitStatus },
  { id: "G8-DIRTY", what: "a dirty tree is refused (exit 3)", dirty: true, args: ["--only", "rless"], exit: 3, expect: /REFUSED: the worktree is dirty/, weaken: W.dirtyGate },
  { id: "G8b-ALLOW-DIRTY", what: "--allow-dirty grades, and labels BOTH lines UNCOMMITTED", dirty: true, args: ["--allow-dirty", "--only", "rless"], exit: 0, expect: /^UNCOMMITTED .*grading[\s\S]*\nUNCOMMITTED .*mutation grade at/m, weaken: W.uncommittedLabel },
  { id: "G9-PROOF-PER-MUTANT", what: "a proof that is wrong only on a real file's shape is refused per mutant though the self-test passes (module changed on purpose: the line number is off by one past offset 1000, which no self-test case reaches)",
    proof: once(proofText, "let line = 1; for (let i = 0; i < at; i += 1)", "let line = at > 1000 ? 2 : 1; for (let i = 0; i < at; i += 1)", "G9"), args: ["--only", "rless"], exit: 2, expect: /its proof does not show its own edit/, weaken: W.perMutantProof },
  { id: "G10-RED-CONTROL", what: "a control that is not green stops the grade", env: () => ({ STUB_RED_CONTROL: "1" }), args: ["--only", "rless"], exit: 2, expect: /the unmutated copy is not green/, weaken: W.control },
  { id: "G11-SURVIVOR", what: "a mutant no row sees is SURVIVED, exit 1 (grader data changed on purpose)", grader: (t) => withMutant(t, BLIND), args: ["--only", "blind"], exit: 1, expect: /→ SURVIVED[\s\S]*survived 1/, weaken: W.survived },
  { id: "G12-UNDER-PREDICTED", what: "a prediction naming a row that stays green is KILLED-DIFFERENT, exit 1 (grader data changed on purpose)",
    grader: (t) => withMutant(t, `{ id: "rless2", why: "over-claims", edits: [[M, ${JSON.stringify(RLESS)}, "const index = columnIndex(reference);"]], red: ["P21", "P22"] },`), args: ["--only", "rless2"], exit: 1, expect: /KILLED-DIFFERENT.*MISSING: P22/, weaken: W.exactVerdict },
  { id: "G12b-OVER-PREDICTED", what: "a row going red that the prediction omits is KILLED-DIFFERENT, exit 1", env: () => ({ STUB_TWO: "1" }), args: ["--only", "rless"], exit: 1, expect: /KILLED-DIFFERENT.*EXTRA: P22/, weaken: W.exactVerdict },
  { id: "G13-STALE-ANCHOR", what: "a two-edit mutant whose second anchor is gone is COULD-NOT-LOOK, not graded on its first edit (grader data changed on purpose)",
    grader: (t) => withMutant(t, `{ id: "stale", why: "a refactor moved its second anchor", edits: [[M, ${JSON.stringify(RLESS)}, "const index = columnIndex(reference);"], [M, "this anchor is no longer in the file", "x"]], red: ["P21"] },`), args: ["--only", "stale"], exit: 2, expect: /not applied in .* \(anchor occurs 0 times\)/, weaken: W.staleAnchor },
  { id: "G14-INVALID-UTF8", what: "a mutant on a file with an invalid UTF-8 byte is refused (the string edit would rewrite bytes outside the proof)", badUtf8: INVALID_BYTE, args: ["--only", "client-args"], exit: 2, expect: /is not valid UTF-8/, weaken: W.utf8 },
  { id: "G14b-INVALID-UTF8-SAME-LENGTH", what: "the same with an invalid sequence that re-encodes to the SAME length (a length check cannot see it)", badUtf8: INVALID_SAME_LENGTH, args: ["--only", "client-args"], exit: 2, expect: /is not valid UTF-8/, weaken: W.utf8Length },
  { id: "G15-UNCAUGHT", what: "an uncaught error (unparseable matrix output) is could-not-look, exit 2, and the copy is still removed", env: () => ({ STUB_BADJSON: "1" }), args: ["--only", "rless"], exit: 2, expect: /COULD NOT LOOK: SyntaxError/, weaken: W.uncaught },
  { id: "G15b-COPY-FAILS", what: "an error while the copy is being filled (a support file missing) is exit 2 with no copy left behind", omitFixture: true, args: ["--only", "rless"], exit: 2, expect: /COULD NOT LOOK: Error: ENOENT/, weaken: W.uncaught },
  { id: "G16-CLEANUP", what: "an early exit (red control) still removes the copy", env: () => ({ STUB_RED_CONTROL: "1" }), args: ["--only", "rless"], exit: 2, expect: /the unmutated copy is not green/, weaken: W.cleanup },
  { id: "G17-MIXED-SURVIVOR", what: "TWO mutants, one exact and one SURVIVED: the grade is exit 1, not 'any exact'", args: ["--only", "rless,cell-regex"], exit: 1, expect: /1\/2 killed[\s\S]*survived 1/, weaken: W.anyExact },
  { id: "G18-SECOND-COULD-NOT-LOOK", what: "TWO mutants, the SECOND could not look: the grade is exit 2, whichever position it holds", badUtf8: INVALID_BYTE, args: ["--only", "rless,client-args"], exit: 2, expect: /could not look 1/, weaken: W.firstCouldNotLook },
  { id: "G19-MATRIX-EXIT-2", what: "a matrix run that exits 2 (could not look) with every row present is COULD-NOT-LOOK, not graded", env: () => ({ STUB_EXIT2_FULL: "1" }), args: ["--only", "rless"], exit: 2, expect: /→ COULD-NOT-LOOK/, weaken: W.runExitCode },
  { id: "G19b-ROW-DROPPED", what: "a matrix run that drops a row (exit 1) is COULD-NOT-LOOK, not graded on the rows it kept", env: () => ({ STUB_TWO: "1", STUB_DROP_ROW: "1" }), args: ["--only", "rless"], exit: 2, expect: /→ COULD-NOT-LOOK/, weaken: W.runRowCount },
  { id: "G19c-CNL-SHAPE", what: "the real matrix's could-not-look shape (exit 2, route rows absent) is COULD-NOT-LOOK: the false green the first grader had", env: () => ({ STUB_TWO: "1", STUB_CNL_SHAPE: "1" }), args: ["--only", "rless"], exit: 2, expect: /→ COULD-NOT-LOOK/, weaken: W.runBoth },
  { id: "G20-NODE-MODULES-DAMAGED", what: "node_modules damaged during grading is could-not-look", env: () => ({ STUB_KILL_NM: "1" }), args: ["--only", "rless"], exit: 2, expect: /node_modules was damaged during grading/, weaken: W.nmPost },
  { id: "G20b-NO-NODE-MODULES", what: "no node_modules is could-not-look before anything runs", noNodeModules: true, args: ["--only", "rless"], exit: 2, expect: /node_modules is not installed/, weaken: W.nmPre },
  { id: "G22-NOT-LANDED", what: "an edit whose bytes on disk differ from the text written is COULD-NOT-LOOK (grader data changed on purpose: the replacement holds a lone surrogate, which the file system stores as U+FFFD)",
    grader: (t) => withMutant(t, `{ id: "lone", why: "does not land", edits: [[M, ${JSON.stringify(RLESS)}, ${JSON.stringify("const index = columnIndex(reference); /* \uD83D */")}]], red: ["P21"] },`),
    args: ["--only", "lone"], exit: 2, expect: /the edit did not land/, weaken: W.landedReadBack },
  { id: "G24-PROOF-EXITS-ON-LOAD", what: "a proof module that exits 0 while loading cannot end the grade with exit 0 (module changed on purpose: its self-test runs on import)",
    proof: once(proofText, "if (isMainModule()) {", "if (true) {", "G24"), args: ["--only", "rless"], exit: 2, expect: /exited 0 before a grade was printed/, weaken: W.verdictGate },
  { id: "G25-MATRIX-HANGS", what: "a matrix run that does not finish in time is COULD-NOT-LOOK, with the reason named", env: () => ({ STUB_HANG: "1", ROSTER_GRADER_MATRIX_TIMEOUT_MS: "3000" }),
    args: ["--only", "rless"], exit: 2, expect: /did not finish within 3000 ms/, weaken: W.matrixTimeout },
  { id: "G25b-TIMEOUT-SETTING", what: "a malformed matrix-timeout setting is refused before anything runs", env: () => ({ ROSTER_GRADER_MATRIX_TIMEOUT_MS: "abc" }),
    args: ["--only", "rless"], exit: 2, expect: /must be a positive whole number of ms/, weaken: W.timeoutSetting },
  { id: "G21-NO-MUTANTS", what: "a grade of zero mutants is could-not-look, never '0/0 exit 0' (grader data changed on purpose: MUTANTS emptied)", grader: withoutMutants, args: [], exit: 2, expect: /no mutant was graded/, weaken: W.noneGraded },
];

let failures = 0;
for (const s of SCENARIOS) {
  let shippedRun; let weakRun; let error = null;
  try {
    const g = base(s);
    shippedRun = runOnce(s, g);
    weakRun = runOnce(s, s.weaken.reduce((text, [from, to]) => once(text, from, to, s.id), g));
  } catch (e) { error = e.message; }
  const ok = !error && shippedRun.met && !weakRun.met;
  if (!ok) failures += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${s.id.padEnd(30)} shipped exit ${shippedRun?.status ?? "-"} (want ${s.exit}) ${shippedRun?.met ? "met" : "NOT MET"} · weakened exit ${weakRun?.status ?? "-"} ${weakRun?.met ? "STILL MET" : "not met"}`);
  if (!ok) console.log(`     ${error || `shipped: ${shippedRun.out.trim().split("\n").slice(-3).join(" | ")}${shippedRun.left.length ? ` | copy left: ${shippedRun.left}` : ""}\n     weakened: ${weakRun.out.trim().split("\n").slice(-2).join(" | ")}`}`);
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\ngrader guards: ${SCENARIOS.length - failures}/${SCENARIOS.length} scenarios met on the shipped grader AND not met with their guard removed or loosened`);
process.exit(failures ? 1 : 0);
