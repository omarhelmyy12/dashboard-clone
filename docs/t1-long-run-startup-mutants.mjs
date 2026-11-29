// Grades the branch t1/long-run-startup's matrices by reverting each fix piece on a SCRATCH COPY of HEAD.
//
//   ticket 1788 (failed start)              -> docs/t1-1788-failed-start-matrix.mjs
//   ticket 1850 (overdue scan reads state)  -> docs/t1-1850-overdue-state-matrix.mjs
//
// How it works, and the disciplines it keeps:
//   1. THE SUBJECT IS HEAD, NOT THE WORKTREE. Every file tracked at HEAD is written from git's object store into
//      a fresh temp directory (node_modules is a junction to this tree's). A mutant is applied there, never in the
//      worktree, so a killed run cannot leave the checkout mutated, and a dirty worktree cannot leak into a grade.
//   2. BASE FIRST. The unmutated matrix must exit 0 on the scratch copy before any mutant is read.
//   3. AN EDIT THAT DID NOT APPLY IS NOT A VERDICT. Each anchor must occur EXACTLY ONCE in the text it meets
//      (multi-line anchors are written with \n and matched in the file's own line ending). After writing, the
//      file is re-read and each edit's marker must be present; the patched line is printed. Otherwise: VOID.
//   4. A matrix exit other than 1 under a mutant is a crash or a could-not-look, not a kill.
//   5. Each mutant DECLARES the rows it must redden. Graded = observed red set equals the declared set exactly.
//      A declared-equivalent mutant (red: []) is graded when it survives with exit 0.
// Exit: 0 every mutant graded as declared; 1 a mismatch or VOID; 3 refused (HEAD lacks a matrix, base not green).
//
// Ports: the matrices use only their own (T1788_* / T1850_* API and MOCK ports, default 6092/6093), one run at a time.
// Run: node docs/t1-long-run-startup-mutants.mjs [--only M4a,M4b]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const INDEX = "server/index.js";
const M1788 = "docs/t1-1788-failed-start-matrix.mjs";
const M1850 = "docs/t1-1850-overdue-state-matrix.mjs";
const STAGE_ONLY = "/done|closed|complete|cancel/i.test(odooName(t.stage_id))";
const onlyArg = (() => { const i = process.argv.indexOf("--only"); return i > 0 ? new Set(process.argv[i + 1].split(",")) : null; })();

const MUTANTS = [
  // ── ticket 1788 ──────────────────────────────────────────────────────────────────────────────────────────
  { id: "M4a", matrix: M1788, what: "the success path is the app.listen callback again (Express calls it on a listen error too)",
    edits: [
      { file: INDEX, find: "const apiServer = app.listen(port);", to: "const apiServer = app.listen(port, () => {   /* MUTANT M4a: success path is the listen callback again */", expect: "/* MUTANT M4a: success path" },
      { file: INDEX, find: "apiServer.once(\"listening\", () => {", to: "/* MUTANT M4a: the once('listening') line removed */", expect: "/* MUTANT M4a: the once" }],
    red: ["A1", "A2", "A3", "A4", "A5", "A6", "A7"] },
  { id: "M4b", matrix: M1788, what: "a listen error before listening logs but does not exit 1",
    edits: [{ file: INDEX, find: "sees a failed start.\");\n  process.exit(1);", to: "sees a failed start.\");\n  /* MUTANT M4b: no exit */", expect: "/* MUTANT M4b: no exit */" }],
    red: ["A2"] },
  { id: "M4c", matrix: M1788, what: "the scheduler is armed at module scope again instead of from 'listening'",
    edits: [
      { file: INDEX, find: "  startSchedulers();                 // ticket 1788: armed by a real listen only, never at module scope", to: "  /* MUTANT M4c: not armed from listening */", expect: "/* MUTANT M4c: not armed" },
      { file: INDEX, find: "function startSchedulers() {", to: "startSchedulers();   /* MUTANT M4c: armed at module scope */ function startSchedulers() {", expect: "/* MUTANT M4c: armed at module scope */" }],
    red: ["A6"] },
  // ── ticket 1850 ──────────────────────────────────────────────────────────────────────────────────────────
  { id: "M7a", matrix: M1850, what: "the overdue scan filters on the stage name only again (state still fetched)",
    edits: [{ file: INDEX, find: "    const overdue = tasks.filter((t) => !odooTaskIsDone(t));", to: `    const overdue = tasks.filter((t) => !${STAGE_ONLY});   /* MUTANT M7a */`, expect: "/* MUTANT M7a */" }],
    red: ["S1", "S2", "S4"] },
  { id: "M7b", matrix: M1850, what: "the overdue scan no longer requests `state` (helper kept)",
    edits: [{ file: INDEX, find: "[\"id\", \"name\", \"stage_id\", \"state\", \"date_deadline\", \"project_id\"], { limit: 500 }", to: "[\"id\", \"name\", \"stage_id\", \"date_deadline\", \"project_id\"], { limit: 500 } /* MUTANT M7b */", expect: "/* MUTANT M7b */" }],
    red: ["S1", "S2", "S4", "S6"] },
  { id: "M7c", matrix: M1850, what: "the automation recipes filter on the stage name only again",
    edits: [{ file: INDEX, find: "    const isActive = (t) => !odooTaskIsDone(t);", to: `    const isActive = (t) => !${STAGE_ONLY};   /* MUTANT M7c */`, expect: "/* MUTANT M7c */" }],
    red: ["S5"] },
  { id: "M7d", matrix: M1850, what: "the automation recipes no longer request `state`",
    edits: [{ file: INDEX, find: "[\"id\", \"name\", \"stage_id\", \"state\", \"date_deadline\", \"user_ids\", \"project_id\"], { limit: 1000 }", to: "[\"id\", \"name\", \"stage_id\", \"date_deadline\", \"user_ids\", \"project_id\"], { limit: 1000 } /* MUTANT M7d */", expect: "/* MUTANT M7d */" }],
    red: ["S5", "S7"] },
  { id: "M7e", matrix: M1850, what: "the shared helper is state-only (drops the stage-name half)",
    edits: [{ file: INDEX, find: "  return CLOSED_TASK_STATES.has(task?.state) || /done|closed|complete|cancel/i.test(odooName(task?.stage_id));", to: "  return CLOSED_TASK_STATES.has(task?.state);   /* MUTANT M7e: state only */", expect: "/* MUTANT M7e: state only */" }],
    red: ["S1", "S2", "S3", "S5"] },
  { id: "M7f", matrix: M1850, what: "the shared helper is stage-only (drops the state half)",
    edits: [{ file: INDEX, find: "  return CLOSED_TASK_STATES.has(task?.state) || /done|closed|complete|cancel/i.test(odooName(task?.stage_id));", to: "  return /done|closed|complete|cancel/i.test(odooName(task?.stage_id));   /* MUTANT M7f: stage only */", expect: "/* MUTANT M7f: stage only */" }],
    red: ["S1", "S2", "S3", "S5"] },
  { id: "M7g", matrix: M1850, what: "DECLARED EQUIVALENT: the dashboard keeps its own copy of the same predicate instead of the shared helper",
    edits: [{ file: INDEX, find: "  const taskIsDone = odooTaskIsDone;", to: "  const taskIsDone = (task) => [\"1_done\", \"1_canceled\"].includes(task.state) || /done|closed|complete|cancel/i.test(odooName(task.stage_id));   /* MUTANT M7g: local copy */", expect: "/* MUTANT M7g: local copy */" }],
    red: [] },
];

// ── the scratch copy of HEAD ────────────────────────────────────────────────────────────────────────────────
const git = (args, input) => spawnSync("git", args, { cwd: APP, input, maxBuffer: 512 * 1024 * 1024 });
const head = git(["rev-parse", "HEAD"]).stdout.toString().trim();
const listed = git(["ls-tree", "-r", "-z", "HEAD"]).stdout.toString().split("\0").filter(Boolean)
  .map((line) => { const [meta, file] = line.split("\t"); const [mode, type, sha] = meta.split(" "); return { mode, type, sha, file }; })
  .filter((e) => e.type === "blob" && e.mode !== "120000");
const needed = [...new Set(MUTANTS.map((m) => m.matrix))];
const missing = needed.filter((f) => !listed.some((e) => e.file === f));
if (missing.length) { console.log(`REFUSING (exit 3): HEAD ${head.slice(0, 7)} does not track ${missing.join(", ")} — commit the matrix first; this grades HEAD.`); process.exit(3); }

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "t1-long-run-startup-mutants-"));
const batch = git(["cat-file", "--batch"], listed.map((e) => e.sha).join("\n") + "\n").stdout;
let offset = 0;
for (const e of listed) {
  const nl = batch.indexOf(10, offset);
  const header = batch.subarray(offset, nl).toString().split(" ");
  const size = Number(header[2]);
  const body = batch.subarray(nl + 1, nl + 1 + size);
  offset = nl + 1 + size + 1;
  const dest = path.join(scratch, ...e.file.split("/"));
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, body);
}
fs.symlinkSync(path.join(APP, "node_modules"), path.join(scratch, "node_modules"), "junction");
const cleanup = () => { try { fs.unlinkSync(path.join(scratch, "node_modules")); } catch {} try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} };
process.on("exit", cleanup);
process.on("SIGINT", () => process.exit(130));
console.log(`  subject: HEAD ${head.slice(0, 7)} copied to ${path.basename(scratch)} (${listed.length} files)`);

const ORIGINAL = {};
const readOriginal = (rel) => (ORIGINAL[rel] ??= fs.readFileSync(path.join(scratch, rel), "utf8"));
const runMatrix = (rel) => spawnSync(process.execPath, [path.join(scratch, rel)], { cwd: scratch, encoding: "utf8", timeout: 300000 });
const rowsOf = (out) => [...out.matchAll(/^(PASS|FAIL)\s+\[(\w+)\]/gm)].map((m) => ({ ok: m[1] === "PASS", id: m[2] }));

// ── BASE FIRST ──────────────────────────────────────────────────────────────────────────────────────────────
for (const rel of needed) {
  const r = runMatrix(rel);
  const rows = rowsOf(`${r.stdout}`);
  console.log(`  base: ${rel} exit=${r.status} rows=${rows.length} red=[${rows.filter((x) => !x.ok).map((x) => x.id).join(",")}]`);
  if (r.status !== 0 || !rows.length) { console.log(`REFUSING (exit 3): the UNMUTATED ${rel} is not green on HEAD.\n${r.stdout}${r.stderr}`); process.exit(3); }
}

let bad = 0; let graded = 0;
for (const m of MUTANTS.filter((x) => !onlyArg || onlyArg.has(x.id))) {
  console.log(`\n=== ${m.id}  ${m.what}`);
  const working = {};
  let voidReason = null;
  for (const e of m.edits) {
    const text = working[e.file] ?? readOriginal(e.file);
    const eol = text.includes("\r\n") ? "\r\n" : "\n";
    const find = e.find.replace(/\n/g, eol); const to = e.to.replace(/\n/g, eol);
    const n = text.split(find).length - 1;
    if (n !== 1) { voidReason = `anchor occurs ${n} times in ${e.file} (must be exactly 1): ${JSON.stringify(e.find.slice(0, 80))}`; break; }
    working[e.file] = text.replace(find, () => to);
  }
  if (voidReason) { console.log(`  VOID — ${voidReason}. Not applied; NOT a verdict.`); bad += 1; continue; }
  for (const [rel, text] of Object.entries(working)) fs.writeFileSync(path.join(scratch, rel), text);
  let live = true;
  for (const e of m.edits) {
    const after = fs.readFileSync(path.join(scratch, e.file), "utf8");
    const idx = after.indexOf(e.expect);
    if (idx < 0) { live = false; console.log(`    | ${e.file}: edit NOT FOUND after writing`); continue; }
    const from = after.lastIndexOf("\n", idx) + 1; const to = after.indexOf("\n", idx);
    console.log(`    | ${e.file}: ${after.slice(from, to < 0 ? undefined : to).trim().slice(0, 170)}`);
  }
  let r = null;
  if (live) r = runMatrix(m.matrix);
  for (const rel of Object.keys(working)) fs.writeFileSync(path.join(scratch, rel), readOriginal(rel));
  const restored = Object.keys(working).every((rel) => fs.readFileSync(path.join(scratch, rel), "utf8") === readOriginal(rel));
  if (!live) { console.log("  VOID — an edit is not on disk after writing. Result NOT read."); bad += 1; continue; }
  const rows = rowsOf(r.stdout || "");
  const red = rows.filter((x) => !x.ok).map((x) => x.id);
  const extra = red.filter((id) => !m.red.includes(id)); const blind = m.red.filter((id) => !red.includes(id));
  const expectedExit = m.red.length ? 1 : 0;
  const ok = r.status === expectedExit && rows.length > 0 && !extra.length && !blind.length && restored;
  const verdict = m.red.length ? (r.status === 1 && red.length ? "KILLED" : "SURVIVED") : (r.status === 0 ? "SURVIVED (declared equivalent)" : "KILLED (declared equivalent!)");
  for (const line of (r.stdout || "").split("\n").filter((l) => /^FAIL\s+\[/.test(l))) console.log(`    ${line.trim().slice(0, 190)}`);
  console.log(`  matrix exit=${r.status}  red=[${red.join(",")}]  declared=[${m.red.join(",")}]  restored=${restored}  -> ${verdict}`);
  if (r.status !== 0 && r.status !== 1) console.log(`  !! exit ${r.status}: a crash or a could-not-look, not a kill\n${(r.stdout || "").split("\n").filter((l) => /COULD NOT LOOK/.test(l)).join("\n")}`);
  if (blind.length) console.log(`  !! declared red but GREEN: ${blind.join(",")}`);
  if (extra.length) console.log(`  !! red but NOT declared: ${extra.join(",")}`);
  console.log(`  ${ok ? "GRADED as declared" : "NOT as declared"}`);
  if (ok) graded += 1; else bad += 1;
}
const total = MUTANTS.filter((x) => !onlyArg || onlyArg.has(x.id)).length;
console.log(`\nt1-long-run-startup mutants: ${graded}/${total} graded as declared (HEAD ${head.slice(0, 7)})`);
process.exit(bad ? 1 : 0);
