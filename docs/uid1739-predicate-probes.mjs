// R-37b/c — grade the rows that bound the Administrator predicate.
//
// WHAT WENT WRONG, TWICE, ONE LEVEL APART.
//
//   R-37b: the row here asserted `runtime ⊆ provisioning` by filtering a HAND-WRITTEN list of cases.
//   Widening isExactAdministrator to accept `roleKey: "auditor"` left the suite at 22/22, because no
//   hand-written case carried "auditor" — a REAL role key, one of thirteen in LEGACY_ROLE_TEMPLATE.
//   Replaced by a CARDINALITY row over a universe DERIVED from the role map.
//
//   R-37c: the derived universe unions three STATIC maps, and there is a FOURTH source that is
//   RUNTIME-MUTABLE. Settings -> Positions mints keys via `slugifyRoleKey(label)` with `isCustom: true`,
//   and `resolveRoleKey()` resolves an account's roleKey against the LIVE roles store, so a custom key
//   is real and assignable and appears in no static map. Widening to one left the suite at 23/23.
//   A fourth union term would fail identically at the fifth source, so the answer is not a wider
//   enumeration: it is asserting the predicate's SHAPE. Probe 3 below is that gap, kept executable.
//
// GRADING IS BY EXACT RED SET, WHICH SUPERSEDES "FAILS ALONE". The brief for this round asked each
// probe to redden its row alone. That is no longer achievable and should not be: the shape row is a
// SECOND, independent detector for every mutation that changes the predicate's form, so widening to
// "auditor" now correctly reddens both the cardinality row and the shape row. "Alone" existed to rule
// out a collateral cascade — an exact expected red set delivers that and more, because it fails on an
// unexpected EXTRA red as well as on a missing one. Each probe below states its full expected set.
//
// TWO DISCIPLINES THIS FILE ENFORCES ON ITSELF:
//
//   1. THE EDIT IS CONFIRMED LIVE BEFORE ANY RESULT IS READ. A void probe produces a green that reads
//      as a finding against correct work. CRLF has defeated an anchor written with a bare "\n" three
//      times on this branch. Every anchor below is either a single line (no line ending inside it) or a
//      regex using [\s\S]*?, which is line-ending agnostic by construction. After writing, the file is
//      re-read, the patched region is PRINTED, and a probe whose edit is not present is reported VOID —
//      never as a pass, and never with its matrix output believed.
//
//   2. A PROBE MAY MUTATE THE MATRIX ITSELF. The universe-collapse probe grades the control that keeps
//      the cardinality row from being vacuous, so its subject is the matrix file. It is restored and
//      the restoration verified like any other subject.
//
// Run: node docs/uid1739-predicate-probes.mjs
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const APP = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const MATRIX = path.join(APP, "docs/uid1739-company-scope-matrix.mjs");
const FILES = {
  shared: path.join(APP, "shared/company-role-model.mjs"),
  recon: path.join(APP, "server/company-account-reconciliation.mjs"),
  matrix: MATRIX,
};
const ORIGINAL = Object.fromEntries(Object.entries(FILES).map(([k, f]) => [k, fs.readFileSync(f, "utf8")]));
const restoreAll = () => { for (const [k, f] of Object.entries(FILES)) fs.writeFileSync(f, ORIGINAL[k]); };
process.on("exit", restoreAll);

const eol = (t) => (t.includes("\r\n") ? "CRLF" : "LF");
console.log(`  subject line endings: ${Object.keys(FILES).map((k) => `${k}=${eol(ORIGINAL[k])}`).join(" ")}`);

const CARDINALITY = /CARDINALITY — across the ENTIRE role map/;
const SHAPE = /^\s*FAIL\s+SHAPE — isExactAdministrator's body is a SINGLE/;
const UNIVERSE_CONTROL = /CONTROL — the derived role-key universe is populated and broad/;
const EXACTNESS = /ONLY roleKey === "admin" is the exact Administrator/;
const STRICTLY_WIDER = /provisioning is deliberately WIDER than runtime/;

const RUNTIME_ANCHOR = '  return account?.roleKey === "admin";';

const PROBES = [
  {
    id: "widen-runtime-to-auditor",
    file: "shared",
    what: "R-37b's probe: isExactAdministrator also accepts \"auditor\" — a REAL role key the old hand-written list never named",
    find: RUNTIME_ANCHOR,
    to: '  return account?.roleKey === "admin" || account?.roleKey === "auditor";',
    expect: 'account?.roleKey === "auditor"',
    expectRed: [CARDINALITY, SHAPE],
  },
  {
    id: "widen-runtime-to-unenumerated",
    file: "shared",
    what: "widen to \"odoo_user\" — a real role key appearing NOWHERE in the matrix file, so nothing enumerated it",
    find: RUNTIME_ANCHOR,
    to: '  return account?.roleKey === "admin" || account?.roleKey === "odoo_user";',
    expect: 'account?.roleKey === "odoo_user"',
    expectRed: [CARDINALITY, SHAPE],
  },
  {
    id: "widen-runtime-to-custom-roles-json-key",
    file: "shared",
    // THE R-37c GAP, KEPT EXECUTABLE. "regional_director" is what slugifyRoleKey("Regional Director")
    // produces, so this is not a hypothetical string: it is what Settings -> Positions actually mints.
    // The CARDINALITY row stays GREEN here and always will, because its universe is derived from static
    // maps and this key lives in the runtime store. Only the shape row catches it. That asymmetry is
    // the whole reason the shape row exists, so it is asserted rather than described.
    what: "widen to a RUNTIME-MINTED roles.json key (\"regional_director\") — in no static map, so the derived universe cannot see it",
    find: RUNTIME_ANCHOR,
    to: '  return account?.roleKey === "admin" || account?.roleKey === "regional_director";',
    expect: 'account?.roleKey === "regional_director"',
    expectRed: [SHAPE],
    note: "cardinality MUST stay green here — that is the gap this round closes, not a regression",
  },
  {
    id: "widen-runtime-by-membership",
    file: "shared",
    // A form nobody has tried. No second comparison and no ||, so a reviewer scanning for those sees
    // nothing; the widening lives in an array literal.
    what: "a form nobody has tried: membership over an array literal, which adds no second comparison and no ||",
    find: RUNTIME_ANCHOR,
    to: '  return ["admin", "regional_director"].includes(account?.roleKey);',
    expect: 'return ["admin", "regional_director"].includes(account?.roleKey);',
    expectRed: [SHAPE],
  },
  {
    id: "widen-runtime-by-regex",
    file: "shared",
    // A second untried form, and it widens by CASE rather than by key, so it is caught by the older
    // exactness row as well as by shape. Kept because it proves the two rows fail in different
    // directions rather than restating each other.
    what: "a second untried form: a case-insensitive regex, which widens by CASE rather than by key",
    find: RUNTIME_ANCHOR,
    to: '  return /^admin$/i.test(account?.roleKey);',
    expect: 'return /^admin$/i.test(account?.roleKey);',
    expectRed: [EXACTNESS, SHAPE],
  },
  {
    id: "narrow-provisioning-to-equality",
    file: "recon",
    // Regex spanning lines uses [\s\S]*?, which matches across CRLF and LF identically.
    what: "provisioning narrowed to plain equality — it stops being strictly wider than runtime",
    find: /export function isProtectedOperationalIdentity\(account\) \{[\s\S]*?\n\}/,
    // TRUE equality, not trimmed/lowercased equality. The first version narrowed to
    // String(roleKey).trim().toLowerCase() === "admin", which still accepts ADMIN and padded
    // ' admin ' - both of which runtime rejects - so provisioning REMAINED strictly wider and
    // the row correctly stayed green. The probe was mislabelled, not the row.
    to: 'export function isProtectedOperationalIdentity(account) {\n  return account?.roleKey === "admin";\n}',
    expect: 'return account?.roleKey === "admin";\n}',
    expectRed: [STRICTLY_WIDER],
  },
  {
    id: "collapse-the-universe",
    file: "matrix",
    // Grades the control that keeps the cardinality row from passing vacuously. A universe collapsed to
    // ["admin"] satisfies "exactly one accepted key" while quantifying over nothing.
    what: "collapse the derived role-key universe to [\"admin\"] — the cardinality row would then pass over nothing",
    find: "  const ROLE_KEY_UNIVERSE = [...new Set([",
    to: '  const ROLE_KEY_UNIVERSE = ["admin"]; const UNUSED_UNIVERSE = [...new Set([',
    expect: 'const ROLE_KEY_UNIVERSE = ["admin"];',
    expectRed: [UNIVERSE_CONTROL],
    note: "cardinality stays green by construction — which is exactly why the control must go red",
  },
];

let notGraded = 0;
for (const p of PROBES) {
  const file = FILES[p.file];
  const src = ORIGINAL[p.file];
  console.log(`\n=== ${p.id}  [${p.file}]`);
  console.log(`    ${p.what}`);
  if (p.note) console.log(`    note: ${p.note}`);

  const matched = typeof p.find === "string" ? src.includes(p.find) : p.find.test(src);
  if (!matched) {
    console.log("  VOID — anchor did not match the subject. The probe never applied; its result would be");
    console.log("         a green that means nothing. NOT a pass.");
    notGraded += 1; continue;
  }
  fs.writeFileSync(file, src.replace(p.find, p.to));

  // ── CONFIRM THE EDIT IS LIVE, AND SHOW IT, BEFORE READING ANY RESULT ──────────────────────────
  const after = fs.readFileSync(file, "utf8");
  const live = after.includes(p.expect);
  const idx = after.indexOf(p.expect);
  const region = live
    ? after.slice(Math.max(0, after.lastIndexOf("\n", Math.max(0, idx - 120)) + 1), idx + p.expect.length + 40)
    : "(not found)";
  console.log("  patched region, read back from disk:");
  region.split(/\r?\n/).forEach((l) => console.log(`    | ${l}`));
  console.log(`  edit live on disk: ${live}`);
  if (!live) {
    restoreAll();
    console.log("  VOID — the edit is not present after writing. Result NOT read.");
    notGraded += 1; continue;
  }

  const r = spawnSync(process.execPath, [MATRIX], { encoding: "utf8", cwd: APP });
  restoreAll();
  const restored = Object.entries(FILES).every(([k, f]) => fs.readFileSync(f, "utf8") === ORIGINAL[k]);

  const out = `${r.stdout || ""}${r.stderr || ""}`;
  const red = out.split("\n").filter((l) => /^\s*FAIL\s/.test(l));
  const missed = p.expectRed.filter((re) => !red.some((l) => re.test(l)));
  const unexpected = red.filter((l) => !p.expectRed.some((re) => re.test(l)));
  const crashed = r.status !== 1;

  const ok = !crashed && missed.length === 0 && unexpected.length === 0 && restored;
  console.log(`  matrix exit=${r.status}  red rows=${red.length}  expected=${p.expectRed.length}  restored=${restored}`);
  red.forEach((l) => console.log(`    ${l.trim().slice(0, 110)}`));
  if (crashed) console.log(`  !! matrix exit ${r.status} — crash or false green, not a graded failure`);
  if (missed.length) console.log(`  !! expected row stayed GREEN: ${missed.map(String).join(", ")}`);
  if (unexpected.length) console.log(`  !! UNEXPECTED red row(s) — a collateral cascade, not attribution:\n${unexpected.map((l) => `       ${l.trim().slice(0, 100)}`).join("\n")}`);
  if (!restored) console.log("  !! SUBJECT NOT RESTORED");
  console.log(`  ${ok ? "GRADED" : "NOT GRADED"}`);
  if (!ok) notGraded += 1;
}

const clean = Object.entries(FILES).every(([k, f]) => fs.readFileSync(f, "utf8") === ORIGINAL[k]);
console.log(`\n${PROBES.length - notGraded}/${PROBES.length} probes graded`);
console.log(`all subjects restored byte-identical: ${clean}`);
process.exit(notGraded || !clean ? 1 : 0);
