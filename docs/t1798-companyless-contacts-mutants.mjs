// Ticket 1798 — grade docs/t1798-companyless-contacts.mjs by reverting each piece of the fix.
//
// Every mutant is applied to a SCRATCH COPY (src/, shared/, the test, package.json) made inside this
// checkout, never to the tracked files, so a killed run cannot leave the tree mutated. The scratch copy
// sits inside the checkout on purpose: the test's self-bundle resolves react & co. from node_modules by
// walking up from its own location.
//
// A mutant is a verdict only when EVERY one of its edits matched its anchor exactly once and the file on
// disk then carried the replacement. Otherwise it is reported NOT A VERDICT, never "survived" or "killed".
// A run whose output has no summary line is a CRASH, not a kill.
//
// Run: node docs/t1798-companyless-contacts-mutants.mjs      (exit 0 only when every mutant is killed
//      with exactly the predicted rows red and the unmutated control is green)
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const APP = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const TEST_REL = "docs/t1798-companyless-contacts.mjs";
const SCRATCH = path.join(APP, `.t1798-mutant-scratch-${process.pid}`);

const ROWS = {
  P0: /PRECONDITION — the fixture holds company-less rows/,
  P1: /PRECONDITION — the non-admin role-key universe/,
  H0: /exports clientContactsForCompany/,
  H1: /the Administrator, company 1:/,
  H2: /the Administrator, company 2:/,
  H3: /never gets the OTHER company's owned row/,
  H4: /non-admin position and impostor \(\d+\), company 1/,
  H5: /non-admin position and impostor \(\d+\), company 2/,
  H6: /with no company selected, NOBODY/,
  W1: /App\.jsx imports clientContactsForCompany/,
  W2: /memo calls the shared helper/,
  W3: /old exact-owner inline filter is gone/,
  W4: /ContactsView is fed the memo's output/,
  S1: /uid1739 probe anchor/,
  R0: /PRECONDITION — the component renders/,
  R1: /THE TICKET/,
  R2: /no non-admin render shows/,
};

const MUTANTS = [
  {
    id: "M1", what: "drop the Administrator clause from the helper (the old behaviour for everyone)",
    edits: [{ file: "src/lib/companyScope.js", find: "|| (admin && positiveId(row?.companyOwnerId) === null));", to: "|| false);" }],
    predicted: ["H1", "H2", "R1"],
  },
  {
    id: "M2", what: "ungate the clause: every user gets company-less rows (the leak mutant)",
    edits: [{ file: "src/lib/companyScope.js", find: "(admin && positiveId(row?.companyOwnerId) === null)", to: "(true && positiveId(row?.companyOwnerId) === null)" }],
    predicted: ["H4", "H5", "R2"],
  },
  {
    id: "M3", what: "restore the old inline App.jsx memo (and its old dependency list)",
    edits: [
      { file: "src/App.jsx", find: "    () => clientContactsForCompany(clientContacts, currentCompany, { roleKey: currentUser.roleKey }),",
        to: "    () => currentCompany ? clientContacts.filter((row) => Number(row.companyOwnerId) === Number(currentCompany)) : []," },
      { file: "src/App.jsx", find: "[clientContacts, currentCompany, currentUser.roleKey]", to: "[clientContacts, currentCompany]" },
    ],
    predicted: ["W2", "W3", "R1"],
  },
  {
    id: "M4", what: "(extra) the Administrator clause loses its null check: the Administrator gets ANY company's rows",
    edits: [{ file: "src/lib/companyScope.js", find: "(admin && positiveId(row?.companyOwnerId) === null)", to: "(admin)" }],
    predicted: ["H1", "H2", "H3"],
  },
  {
    id: "M5", what: "(extra) drop the no-company-selected guard",
    edits: [{ file: "src/lib/companyScope.js", find: "  if (!selected) return [];", to: "  if (false) return [];" }],
    predicted: ["H6"],
  },
];

const count = (hay, needle) => hay.split(needle).length - 1;

function makeScratch() {
  fs.rmSync(SCRATCH, { recursive: true, force: true });
  fs.mkdirSync(path.join(SCRATCH, "docs"), { recursive: true });
  fs.cpSync(path.join(APP, "src"), path.join(SCRATCH, "src"), { recursive: true });
  fs.cpSync(path.join(APP, "shared"), path.join(SCRATCH, "shared"), { recursive: true });
  fs.copyFileSync(path.join(APP, "package.json"), path.join(SCRATCH, "package.json"));
  fs.copyFileSync(path.join(APP, TEST_REL), path.join(SCRATCH, TEST_REL));
}

function runTest() {
  const r = spawnSync(process.execPath, [path.join(SCRATCH, TEST_REL)], { cwd: SCRATCH, encoding: "utf8" });
  const out = `${r.stdout || ""}${r.stderr || ""}`;
  const summary = out.match(/(\d+) passed, (\d+) failed/);
  const red = Object.entries(ROWS)
    .filter(([, re]) => out.split("\n").some((l) => /^\s*FAIL\s/.test(l) && re.test(l)))
    .map(([id]) => id);
  const unmapped = out.split("\n").filter((l) => /^\s*FAIL\s/.test(l) && !Object.values(ROWS).some((re) => re.test(l)));
  return { status: r.status, summary: summary ? `${summary[1]} passed, ${summary[2]} failed` : null, red, unmapped, out };
}

let bad = 0;
try {
  makeScratch();
  const ORIGINAL = {};
  for (const m of MUTANTS) for (const e of m.edits) ORIGINAL[e.file] ??= fs.readFileSync(path.join(SCRATCH, e.file), "utf8");
  const restore = () => { for (const [f, src] of Object.entries(ORIGINAL)) fs.writeFileSync(path.join(SCRATCH, f), src); };

  // CONTROL: the unmutated copy must be fully green, or no mutant below can be read.
  const control = runTest();
  console.log(`\n=== CONTROL (unmutated scratch copy)\n  exit=${control.status}  ${control.summary}  red=[${control.red}]`);
  if (control.status !== 0 || !control.summary || control.red.length || control.unmapped.length) {
    console.log("  !! control is not green; no mutant can be graded.\n" + control.out);
    process.exitCode = 1;
  } else {
    for (const m of MUTANTS) {
      console.log(`\n=== ${m.id}  ${m.what}`);
      restore();
      let applied = true;
      for (const e of m.edits) {
        const p = path.join(SCRATCH, e.file);
        const src = fs.readFileSync(p, "utf8");
        const n = count(src, e.find);
        if (n !== 1) { console.log(`  anchor matched ${n} times in ${e.file}: ${JSON.stringify(e.find).slice(0, 90)}`); applied = false; break; }
        fs.writeFileSync(p, src.replace(e.find, () => e.to));
        const now = fs.readFileSync(p, "utf8");
        if (count(now, e.to) < 1 || count(now, e.find) !== 0 && !e.to.includes(e.find)) { console.log(`  edit did not land in ${e.file}`); applied = false; break; }
      }
      if (!applied) { console.log("  NOT A VERDICT (an edit did not apply)"); bad += 1; restore(); continue; }
      const r = runTest();
      restore();
      const verdict = !r.summary || (r.status !== 0 && r.status !== 1) ? "CRASH (not a kill)"
        : r.status === 0 ? "SURVIVED" : r.red.length || r.unmapped.length ? "KILLED" : "CRASH (exit 1 with no FAIL row)";
      const sameRows = JSON.stringify([...r.red].sort()) === JSON.stringify([...m.predicted].sort()) && !r.unmapped.length;
      console.log(`  exit=${r.status}  ${r.summary}`);
      console.log(`  predicted red: [${m.predicted}]   observed red: [${r.red}]${r.unmapped.length ? `  UNMAPPED: ${r.unmapped.map((l) => l.trim().slice(0, 60)).join(" | ")}` : ""}`);
      console.log(`  ${verdict}; rows ${sameRows ? "as predicted" : "DIFFER from the prediction"}`);
      if (verdict !== "KILLED" || !sameRows) bad += 1;
    }
    restore();
  }
} finally {
  fs.rmSync(SCRATCH, { recursive: true, force: true });
}
const trackedClean = spawnSync("git", ["status", "--porcelain", "--", "src", "shared", "docs"], { cwd: APP, encoding: "utf8" });
console.log(`\nscratch removed: ${!fs.existsSync(SCRATCH)}; tracked src/shared/docs changes: ${JSON.stringify((trackedClean.stdout || "").trim())}`);
console.log(`${MUTANTS.length - bad}/${MUTANTS.length} mutants killed with exactly the predicted rows`);
if (bad) process.exitCode = 1;
