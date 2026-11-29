// 1871 — docs/rbac-fixture-dump.mjs MUST NOT RUN UNDER A SWEEP. The ticket asked for a refusal inside the script; the
// script is no longer in the tree to carry one: it was deleted in 17c4753 (new CRM round 1a, finding F1: it read a real
// .env and signed in to production Odoo) and is absent from main and from both live builds. What stands in its place is
// the sweep's own gate: docs/odoo-loopback-census.mjs fails if a file by that name exists in docs/ (tracked or not),
// and docs/run-suites.mjs runs NOTHING when the census fails. This file grades that chain. It never runs any dump
// script: the CONTROL writes a no-op stub into a temp copy and only the census reads it.
//
// Rows: ABSENT (the file is neither on disk nor tracked); CENSUS (the census row naming it passes on this tree);
// CONTROL (in a temp copy with a stub by that name, that census row fails); RUNNER (run-suites.mjs exits before any
// suite when the census fails, read from its source).
//
// Run: node docs/t2-1871-fixture-dump-refusal-matrix.mjs            (T2FD_APP=<tree> grades another tree)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const APP = path.resolve(process.env.T2FD_APP || path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
const NAME = "docs/rbac-fixture-dump.mjs";
const ROW = "the script that read a production .env is gone";
const results = [];
const check = (n, want, got, note = "") => results.push({ n, want: JSON.stringify(want), got: JSON.stringify(got), ok: JSON.stringify(want) === JSON.stringify(got), note });
const rowState = (out) => { const line = out.split("\n").find((l) => l.includes(ROW)) || ""; return /^\s*PASS/.test(line) ? "PASS" : /^\s*FAIL/.test(line) ? "FAIL" : "absent"; };
const census = (tree) => { const r = spawnSync(process.execPath, [path.join(tree, "docs", "odoo-loopback-census.mjs")], { cwd: tree, encoding: "utf8", env: { ...process.env, CENSUS_APP: tree }, timeout: 120000 }); return `${r.stdout || ""}${r.stderr || ""}`; };

const tracked = execFileSync("git", ["ls-files", "--", NAME], { cwd: APP, encoding: "utf8" }).trim();
check("ABSENT the dump script is not on disk and not tracked", [false, ""], [fs.existsSync(path.join(APP, NAME)), tracked]);
check("CENSUS the census row naming it passes on this tree", "PASS", rowState(census(APP)));

const copy = fs.mkdtempSync(path.join(os.tmpdir(), "t2fd-"));
try {
  fs.cpSync(path.join(APP, "docs"), path.join(copy, "docs"), { recursive: true, filter: (src) => !src.includes(`${path.sep}node_modules`) });
  fs.copyFileSync(path.join(APP, "package.json"), path.join(copy, "package.json")); // the census parses with @babel/parser
  fs.symlinkSync(fs.realpathSync(path.join(APP, "node_modules")), path.join(copy, "node_modules"), "dir");
  fs.writeFileSync(path.join(copy, NAME), "// t2-1871 control stub: never run, only read by the census.\nexport {};\n");
  check("CONTROL with a file by that name in docs/, the census row fails", "FAIL", rowState(census(copy)));
} finally {
  fs.rmSync(copy, { recursive: true, force: true });
}
const runner = fs.readFileSync(path.join(APP, "docs", "run-suites.mjs"), "utf8");
const gateAt = runner.search(/if \(census\.status !== 0\) \{[\s\S]{0,400}?process\.exit\(2\);/);
const firstSpawnOfSuite = runner.indexOf("for (const f of suites)");
check("RUNNER run-suites.mjs exits (2) on a failed census before its suite loop", true, gateAt >= 0 && firstSpawnOfSuite > gateAt, `gate at ${gateAt}, loop at ${firstSpawnOfSuite}`);

let pass = 0;
for (const r of results) { if (r.ok) pass += 1; console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.n}: want=${r.want} got=${r.got}${r.note && !r.ok ? `  (${r.note})` : ""}`); }
console.log(`\nt2 1871 fixture-dump refusal: ${pass}/${results.length} passed  (APP=${APP})`);
process.exit(pass === results.length ? 0 : 1);
