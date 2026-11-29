// UID 1739 — grade docs/uid1739-company-scope-matrix.mjs by restoring each defect it claims to catch.
//
// "Remove the block, confirm the test fails, restore it, confirm it passes." Every probe below is a
// defect that actually shipped or that the fix explicitly forbids. A probe that cannot be applied is
// reported UNMEASURED, never as a pass — an anchor that stopped matching is a detection lost.
//
// Run: node docs/uid1739-company-scope-probes.mjs
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const APP = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const MATRIX = path.join(APP, "docs/uid1739-company-scope-matrix.mjs");

const FILES = {
  scope: path.join(APP, "src/lib/companyScope.js"),
  shared: path.join(APP, "shared/company-role-model.mjs"),
  server: path.join(APP, "server/index.js"),
};
const ORIGINAL = Object.fromEntries(Object.entries(FILES).map(([k, f]) => [k, fs.readFileSync(f, "utf8")]));
const restoreAll = () => { for (const [k, f] of Object.entries(FILES)) fs.writeFileSync(f, ORIGINAL[k]); };
process.on("exit", restoreAll);

const PROBES = [
  {
    id: "cross-company-block-removed",
    file: "scope",
    what: "THE NEGATIVE TEST: the cross-company projection is removed entirely — every record is returned regardless of company",
    find: /const direct = \(rows\) => selected \? \(rows \|\| \[\]\)\.filter\(\(row\) => recordBelongsToCompany\(row, selected\)\) : \[\];/,
    to: "const direct = (rows) => (rows || []);",
    owns: [/null-company record is withheld from company 1/, /withheld from company 2/],
  },
  {
    id: "fail-open-b-restored",
    file: "scope",
    what: "FAIL-OPEN (b) restored: a null companyId is treated as visible in every company",
    find: /return selected !== null && positiveId\(record\?\.\[field\]\) === selected;/,
    to: "return selected === null || record?.[field] == null || positiveId(record?.[field]) === selected;",
    owns: [/null-company record is withheld from company 1/, /no companyId FIELD is withheld too/],
  },
  {
    id: "fail-open-a-restored",
    file: "scope",
    what: "FAIL-OPEN (a) restored: an empty companyIds list is read as every company",
    find: /return \[\.\.\.new Set\(\(Array\.isArray\(user\?\.companyIds\) \? user\.companyIds : \[\]\)\s*\n?\s*\.map\(positiveId\)\.filter\(\(id\) => id && available\.has\(id\)\)\)\];/,
    to: `const granted = [...new Set((Array.isArray(user?.companyIds) ? user.companyIds : []).map(positiveId).filter(Boolean))];
  return granted.length ? granted.filter((id) => available.has(id)) : [...available];`,
    owns: [/EMPTY companyIds list is scoped to NOTHING/, /NO company fields at all is scoped to nothing/],
  },
  {
    id: "admin-predicate-widened",
    file: "shared",
    what: "the Administrator predicate is widened to accept labels and case variants (the widening the brief forbids)",
    find: /export function isExactAdministrator\(account\) \{\s*\n\s*return account\?\.roleKey === "admin";\s*\n\}/,
    to: `export function isExactAdministrator(account) {
  const label = String(account?.position || account?.role || "").trim().toLowerCase();
  return String(account?.roleKey || "").trim().toLowerCase() === "admin" || label === "administrator";
}`,
    owns: [/ONLY roleKey === "admin" is the exact Administrator/],
  },
  {
    id: "data-narrowing-guard-removed",
    file: "server",
    what: "the /data Administrator exemption is removed — an admin with a companyId is narrowed again (the original defect)",
    find: /if \(!isExactAdministrator\(req\.account\) && Number\.isSafeInteger\(accountCompanyId\) && accountCompanyId > 0\) \{/,
    to: "if (Number.isSafeInteger(accountCompanyId) && accountCompanyId > 0) {",
    owns: [/guards exactly the seven server boundaries/, /each named boundary is present by its own shape/],
  },
  {
    id: "visible-projects-guard-reverted",
    file: "server",
    what: "visibleProjectIds reverts to the companyId-conditional firm-wide branch (the exact shipped defect)",
    find: /if \(isExactAdministrator\(account\)\) return "ALL";/,
    to: 'if (isFirmWideRole(account) && !Number(account?.companyId)) return "ALL";',
    owns: [/guards exactly the seven server boundaries/, /each named boundary is present by its own shape/],
  },
];

let notGraded = 0;
for (const p of PROBES) {
  const file = FILES[p.file];
  const src = ORIGINAL[p.file];
  console.log(`\n=== ${p.id}`);
  console.log(`    ${p.what}`);
  if (!p.find.test(src)) {
    console.log("  UNMEASURED — anchor did not match; the probe never applied. NOT a pass.");
    notGraded += 1; continue;
  }
  fs.writeFileSync(file, src.replace(p.find, p.to));
  const r = spawnSync(process.execPath, [MATRIX], { encoding: "utf8", cwd: APP });
  restoreAll();
  const restored = Object.entries(FILES).every(([k, f]) => fs.readFileSync(f, "utf8") === ORIGINAL[k]);

  const out = `${r.stdout || ""}${r.stderr || ""}`;
  const red = out.split("\n").filter((l) => /^\s*FAIL\s/.test(l));
  const missed = p.owns.filter((re) => !red.some((l) => re.test(l)));
  const crashed = r.status !== 1;

  const ok = !crashed && missed.length === 0 && restored;
  console.log(`  matrix exit=${r.status}  red rows=${red.length}  restored=${restored}`);
  red.slice(0, 4).forEach((l) => console.log(`    ${l.trim().slice(0, 94)}`));
  if (red.length > 4) console.log(`    …and ${red.length - 4} more`);
  if (crashed) console.log(`  !! matrix exit ${r.status} — a crash or false green, not a graded failure`);
  if (missed.length) console.log(`  !! owned row(s) stayed green: ${missed.map(String).join(", ")}`);
  if (!restored) console.log("  !! TREE NOT RESTORED");
  console.log(`  ${ok ? "GRADED" : "NOT GRADED"}`);
  if (!ok) notGraded += 1;
}

const clean = Object.entries(FILES).every(([k, f]) => fs.readFileSync(f, "utf8") === ORIGINAL[k]);
console.log(`\n${PROBES.length - notGraded}/${PROBES.length} probes graded`);
console.log(`all subjects restored byte-identical: ${clean}`);
process.exit(notGraded || !clean ? 1 : 0);
