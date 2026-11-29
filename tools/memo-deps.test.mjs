#!/usr/bin/env node
// memo-deps.test.mjs — the kept regression test for memo-deps.mjs.
//
// A checker is only worth its verdict if it can FAIL. This proves memo-deps both passes the real
// five (exit 0) and fails three distinct planted bugs (exit 1): a direct missing dep, a helper that
// closes over an unlisted value, and a two-hop helper chain that leaks unlisted state. If a future
// edit to memo-deps makes any planted bug pass, this test goes red.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const CHECKER = join(here, "memo-deps.mjs");
const APP = join(here, "..", "src", "App.jsx");
const TMP = join(here, "_memo-deps.test.tmp.jsx");
const src = readFileSync(APP, "utf8");

const run = (file, names) => {
  try { execFileSync("node", [CHECKER, file, ...names], { stdio: "pipe" }); return 0; }
  catch (e) { return e.status ?? 1; }
};
const withMutation = (mutate, fn) => {
  writeFileSync(TMP, mutate(src));
  try { return fn(TMP); } finally { try { unlinkSync(TMP); } catch {} }
};

const FIVE = ["clientProgressGroups", "coContacts", "coInvoices", "activeScopedTasks", "crmStageOptions"];
const cases = [
  ["the real five all pass", () => run(APP, FIVE) === 0],

  ["direct missing dep fails", () => withMutation(
    (s) => s.replace("[odooData, currentCompany]);", "[odooData]);"),   // strip currentCompany from coInvoices
    (f) => run(f, ["coInvoices"]) === 1)],

  ["helper closing over an unlisted value fails", () => withMutation(
    (s) => s.replace("const clientNameOf = (p) => {", "const clientNameOf = (p) => { void selectedCompanyKey;"),
    (f) => run(f, ["clientProgressGroups"]) === 1)],

  ["two-hop helper chain leaking unlisted state fails", () => withMutation(
    (s) => s.replace(
      "const serviceNameOf = (p) => {",
      "const leakHelper = (x) => x + selectedCompanyKey;\n  const serviceNameOf = (p) => { void leakHelper(1);"),
    (f) => run(f, ["clientProgressGroups"]) === 1)],
];

let failed = 0;
for (const [label, fn] of cases) {
  let ok = false; try { ok = fn(); } catch (e) { console.log(`  ERROR ${label}: ${e.message}`); }
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) failed++;
}
console.log(failed ? `\n${failed} test(s) failed` : "\nall memo-deps regression tests passed");
process.exit(failed ? 1 : 0);
