// THE SWEEP: runs the repository's docs/ suites, one at a time, and writes one TSV row per suite.
//
// Why this file exists (F1, new CRM round 1a audit): a sweep that ran "every docs/*.mjs" also ran a script that
// read a real .env and logged in to production Odoo. Its exclusion lived in prose. Here the rules are code:
//   1. docs/odoo-loopback-census.mjs runs FIRST. If any docs/ script sets ODOO_URL without the shared loopback
//      check, or names a path in a user's home folder, NOTHING runs and the sweep exits 2.
//   2. Only files git tracks are run: an untracked script dropped into docs/ is not a suite.
//   3. Every child gets a defensive environment: no proxy variables, a dotenv path that does not exist, and a
//      dead loopback ODOO_URL, so a suite that forgets to set its own can reach nothing.
//   4. The files that are not suites are excluded HERE, by name, with the reason.
//
// Run: node docs/run-suites.mjs [--out <file.tsv>] [--only a.mjs,b.mjs] [--timeout <seconds>]
//      Env: SWEEP_APP (tree to sweep; default this repo)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(process.env.SWEEP_APP || path.join(HERE, ".."));
const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const OUT = arg("--out", path.join(os.tmpdir(), `docs-sweep-${Date.now()}.tsv`));
const ONLY = arg("--only", "") ? new Set(arg("--only", "").split(",").map((s) => s.trim()).filter(Boolean)) : null;
const TIMEOUT_S = Number(arg("--timeout", "600"));
// A suite whose own runtime is known to exceed the usual --timeout gets a floor, so the sweep grades it instead of
// cutting it off. deploy-gate-mutation.mjs: measured 1652 s (24 Sep sweep), 1940 s (alone, 24 Sep), 2316 s and 2363 s
// (25 Sep, two runs side by side on a busy machine); it timed out at --timeout 1800 in every sweep before. 3600 s is
// about 1.5x the slowest run. The limit is max(--timeout, floor).
// auto-monthly-october-mutants.mjs (ticket 1800): about 12 minutes (its builder's measurement, 25 Sep); 1500 s is about 2x.
const SUITE_MIN_TIMEOUT_S = Object.freeze({ "docs/deploy-gate-mutation.mjs": 3600, "docs/auto-monthly-october-mutants.mjs": 2700 });
const timeoutFor = (f) => Math.max(TIMEOUT_S, SUITE_MIN_TIMEOUT_S[f] || 0);

export const NOT_SUITES = Object.freeze({
  "docs/run-suites.mjs": "this runner",
  "docs/odoo-loopback-census.mjs": "run first, as the gate, not as a suite",
  "docs/org-ui-fixture.mjs": "a page fixture that serves until it is killed",
  "docs/picker-dom-fixture.mjs": "a page fixture that serves until it is killed",
  "docs/uid1620-expected-route-policy.mjs": "a data module the census suites import",
  "docs/held-accounts-rehearsal.mjs": "a read-only rehearsal tool: needs --pages, --workbook and --held (the operator's files)",
});

// 1 — the gate.
const census = spawnSync(process.execPath, [path.join(APP, "docs", "odoo-loopback-census.mjs")],
  { cwd: APP, encoding: "utf8", env: { ...process.env, CENSUS_APP: APP }, timeout: 120000 });
if (census.status !== 0) {
  console.error(`${census.stdout || ""}${census.stderr || ""}`);
  console.error("SWEEP REFUSED: the loopback census failed, so no suite was run. Fix the scripts it names first.");
  process.exit(2);
}
console.log((census.stdout || "").trim().split("\n").pop());

// 2 — the list: tracked, top-level docs/*.mjs, minus what is not a suite.
const tracked = execFileSync("git", ["ls-files", "--", "docs/*.mjs"], { cwd: APP, encoding: "utf8" }).split("\n").filter(Boolean)
  .filter((f) => !f.includes("/", "docs/".length));
const suites = tracked.filter((f) => !(f in NOT_SUITES)).filter((f) => !ONLY || ONLY.has(path.basename(f)) || ONLY.has(f));
for (const [f, why] of Object.entries(NOT_SUITES)) if (tracked.includes(f)) console.log(`  not run: ${f} — ${why}`);

// 3 — a defensive environment for every child.
const childEnv = () => {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(https?|all|no)_proxy$/i.test(k)) delete env[k];
  Object.assign(env, {
    NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost",
    DOTENV_CONFIG_PATH: path.join(os.tmpdir(), "docs-sweep-no-such-dotenv", ".env"),
    ODOO_URL: loopbackOdooUrl("http://127.0.0.1:9"),
  });
  return env;
};

fs.writeFileSync(OUT, "suite\texit\tseconds\tsummary\n");
let failed = 0;
for (const f of suites) {
  const started = Date.now();
  const r = spawnSync(process.execPath, [path.join(APP, f)], { cwd: APP, encoding: "utf8", env: childEnv(), timeout: timeoutFor(f) * 1000, maxBuffer: 256 * 1024 * 1024 });
  const secs = Math.round((Date.now() - started) / 1000);
  const text = `${r.stdout || ""}\n${r.stderr || ""}`;
  const summary = (text.split("\n").filter((l) => /passed|rows|FAIL|could not look|killed|survived|refused/i.test(l)).pop() || "").replace(/\t/g, " ").slice(0, 200);
  const code = r.error && r.error.code === "ETIMEDOUT" ? "timeout" : r.status;
  if (code !== 0) failed += 1;
  fs.appendFileSync(OUT, `${f}\t${code}\t${secs}\t${summary}\n`);
  console.log(`${code === 0 ? "ok  " : "FAIL"} ${f} (${secs}s) ${code === 0 ? "" : `exit ${code}: ${summary}`}`);
}
console.log(`\nsweep: ${suites.length - failed}/${suites.length} exited 0  ->  ${OUT}`);
process.exit(failed ? 1 : 0);
