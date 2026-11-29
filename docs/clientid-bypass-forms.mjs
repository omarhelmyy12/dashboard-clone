// COVERAGE MEASUREMENT for docs/clientid-write-sites.mjs.
//
// A detector that has only ever returned a clean answer is indistinguishable from one that cannot find
// anything. This injects each known bypass form at a REAL reachable point in server/index.js, runs the
// detector, and reports caught/missed — then restores the file.
//
// It exists because the regex version of the detector caught 2 of 6 while the invariant it enforced was
// reported as holding. The invariant was true; the enforcement was not.
//
// The last row is the audit's own false positive: `const { clientId, ...rest } = x` is a destructuring
// OMIT, not a write, and flagging it would penalise the safest way to strip the field.
//
// Run: node docs/clientid-bypass-forms.mjs      Exit 0 only if every form is caught and the omit is not.
import fs from "node:fs";
import { execSync } from "node:child_process";
const FILE = "server/index.js";
const orig = fs.readFileSync(FILE, "utf8");
const ANCHOR = "        if (!bound.ok) {";
const FORMS = [
  ["account.clientId = v",                        "account.clientId = 1;"],
  ["a.clientId = v",                              "const a = account; a.clientId = 1;"],
  ["account[\"clientId\"] = v",                   "account[\"clientId\"] = 1;"],
  ["Object.assign(account, { clientId: v })",     "Object.assign(account, { clientId: 1 });"],
  ["const k=\"clientId\"; account[k] = v",        "const k = \"clientId\"; account[k] = 1;"],
  ["Object.assign(account, JSON.parse(...))",     "Object.assign(account, JSON.parse('{\"clientId\":1}'));"],
];
const detector = process.argv[2] || "docs/clientid-write-sites.mjs";
let caught = 0;
for (const [label, code] of FORMS) {
  const i = orig.indexOf(ANCHOR);
  const injected = orig.slice(0, i) + "        " + code + "\n" + orig.slice(i);
  fs.writeFileSync(FILE, injected);
  let detected = false;
  try { execSync(`node ${detector}`, { stdio: "pipe" }); } catch { detected = true; }
  if (detected) caught++;
  console.log(`  ${detected ? "CAUGHT " : "MISSED "} ${label}`);
  fs.writeFileSync(FILE, orig);
}

// THE FALSE-POSITIVE CONTROL. A detector that flags everything catches every bypass and is useless, so
// coverage alone is not the property. `const { clientId, ...rest } = account` is a destructuring OMIT —
// a read of the source that strips the field — and it is the audit's own reported false positive,
// caused by recording an ObjectProperty without checking for an enclosing ObjectPattern.
{
  const i = orig.indexOf(ANCHOR);
  fs.writeFileSync(FILE, orig.slice(0, i) + "        const { clientId, ...rest } = account; void rest;\n" + orig.slice(i));
  let flagged = false;
  try { execSync(`node ${detector}`, { stdio: "pipe" }); } catch { flagged = true; }
  fs.writeFileSync(FILE, orig);
  console.log("");
  console.log(`  ${flagged ? "FAIL" : "PASS"}  destructuring-omit is ${flagged ? "WRONGLY flagged as a write" : "correctly not flagged"}`);
  const ok = caught === FORMS.length && !flagged;
  console.log("");
  console.log(`  ${caught}/${FORMS.length} bypass forms detected by ${detector}`);
  console.log(ok ? "COVERAGE: every known bypass form is detected, with no false positive on the omit."
                 : "COVERAGE INCOMPLETE — see above.");
  process.exit(ok ? 0 : 1);
}
console.log(`\n  ${caught}/6 forms detected by ${detector}`);
