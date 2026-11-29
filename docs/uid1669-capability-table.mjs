// UID 1669 — the operator-facing position table must be the compared data.
//
// This is deliberately an external regression around the existing R-34 capability audit. It proves
// the historical separate render loop was blind to a position permutation, then proves the current
// row-owned emission fails that same class of mismatch. All mutated subjects live outside the repo.
// Run: node docs/uid1669-capability-table.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SUBJECT = path.join(APP, "docs", "r30-vocabulary-partition.mjs");
const STORE = path.join(APP, "docs", "fixtures", "r34-booted-roles.json");
const BASE = "1334929"; // R-34e parent: the separate render loop that UID 1669 closes.

const status = execFileSync("git", ["status", "--porcelain"], { cwd: APP, encoding: "utf8" });
if (status.trim()) {
  console.error("ABORT — UID 1669 harness requires a clean worktree before starting");
  console.error(status);
  process.exit(2);
}

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "uid1669-capability-table-"));
const tempSubject = path.join(tempRoot, "subject.mjs");
process.on("exit", () => { fs.rmSync(tempRoot, { recursive: true, force: true }); });
const original = fs.readFileSync(SUBJECT, "utf8");
const old = execFileSync("git", ["show", `${BASE}^:docs/r30-vocabulary-partition.mjs`], {
  cwd: APP, encoding: "utf8",
});

function runnable(source) {
  // Keep the subject's real imports and store while putting only the generated module in temp.
  return source.replace(
    /^const APP = path\.resolve\(path\.dirname\(fileURLToPath\(import\.meta\.url\)\), "\.\."\);$/m,
    `const APP = ${JSON.stringify(APP)};`,
  );
}

function run(source) {
  fs.writeFileSync(tempSubject, runnable(source));
  const result = spawnSync(process.execPath, [tempSubject], {
    cwd: APP,
    encoding: "utf8",
    env: { ...process.env, R30_ROLE_STORE: STORE },
  });
  return { code: result.status ?? -1, out: `${result.stdout || ""}${result.stderr || ""}` };
}

function table(output) {
  const start = output.indexOf("── THE LIVE STORE, ITERATED PER POSITION ─");
  const endMatch = output.slice(start).match(/(?:PASS|FAIL)  every position examined exactly once/);
  const end = endMatch ? start + endMatch.index : -1;
  if (start < 0 || end < 0) throw new Error("could not isolate the operator-facing table");
  return output.slice(start, end).split("\n").filter((line) => /^  \S/.test(line));
}

function check(label, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`);
  return ok;
}

let failed = false;

// Normal fixture: the displayed rows are present, ordered, and carry the known position-specific defect.
const normal = run(original);
const normalRows = table(normal.out);
failed ||= !check("normal fixture passes the existing capability audit", normal.code === 0);
failed ||= !check("normal operator table has one row per fixture position", normalRows.length === 13,
  `rows=${normalRows.length}`);
failed ||= !check("normal table binds completeOwnTask to ceo", normalRows.some((line) =>
  /^  ceo\s+12 name\(s\)\s+DEFECT: completeOwnTask$/.test(line)));

// Historical positive reproduction: the old separate loop can be permuted and the suite still passes.
const oldMutant = old
  .replace("for (const p of perPosition) {", "for (const [__i, p] of perPosition.entries()) {")
  .replace(
    'const tag = p.malformed ? "MALFORMED" : p.bad.length ? `DEFECT: ${p.bad.join(", ")}` : "ok";',
    'const __next = perPosition[(__i + 1) % perPosition.length];\n    const tag = __next.malformed ? "MALFORMED" : __next.bad.length ? `DEFECT: ${__next.bad.join(", ")}` : "ok";',
  );
if (oldMutant === old || !oldMutant.includes("__next.bad")) throw new Error("old-loop mutation was not applied");
const historical = run(oldMutant);
const historicalRows = table(historical.out);
const historicalWrong = historicalRows.some((line) => /^  ceo\s+12 name\(s\)\s+ok$/.test(line));
failed ||= !check("historical separate-loop permutation reproduces a wrong ceo row", historicalWrong);
failed ||= !check("historical wrong table is invisible to the old audit", historical.code === 0,
  `exit=${historical.code}`);

// Current implementation: permuting emitted rows must fail the table comparison, not merely change text.
const currentMutant = original.replace(
  'const observedTable = perPosition.map((p) => p.line).join("\\n");',
  'const observedTable = perPosition.slice().reverse().map((p) => p.line).join("\\n");',
);
if (currentMutant === original) throw new Error("current table mutation was not applied");
const corrected = run(currentMutant);
failed ||= !check("current permuted table fails the compared-data assertion",
  corrected.code === 1 && corrected.out.includes("emitted table itself compared"),
  `exit=${corrected.code}`);

try { fs.rmSync(tempRoot, { recursive: true, force: true }); } finally {
  const after = execFileSync("git", ["status", "--porcelain"], { cwd: APP, encoding: "utf8" });
  failed ||= !check("temporary mutation area removed and worktree remains clean", after.trim() === "", after.trim());
}

process.exit(failed ? 1 : 0);
