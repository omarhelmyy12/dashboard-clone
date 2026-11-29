// R-30 / UID 1450 — PHASE 1b, MUTATION PROOF: the blind regions are real, not a transcription artifact.
//
// r30-vocabulary-partition.mjs computes which regions the three shipped directional loops do not
// cover. It computes that from a TRANSCRIPTION of those loops, and a transcription is a second model
// of the thing it describes — the exact defect class this project keeps closing. So each blind region
// is planted into the REAL SOURCES here and the REAL shipped suite is run against it.
//
// R-34 UPDATE — THE COUNT MOVED, AND THIS HEADER USED TO STATE IT. It read "five of the sixteen
// regions". R-34 added `planned` as a fifth axis; the space is 32 regions, 23 reachable, and the
// loops are blind to NINE of them. The five planted below are the P=0 slice of that nine and every
// one of them still reproduces — but the sentence naming a count had already gone stale, which is the
// same failure that put a wrong rule on :21 of the partition and cost a whole round. So the count now
// lives where it is computed, and this header states only what this file actually plants:
//
//   the five blind regions REACHABLE WITHOUT `planned` — the four remaining blind regions all carry
//   planned=true, and planting one would mean editing CAPABILITY_OPTIONS to invent a planned
//   capability, which is a different mutation than the four primitives below perform.
//
// BLINDNESS IS DEFINED ON THE OUTPUT, NOT THE EXIT CODE: a suite is blind to a planted capability when
// its output never NAMES it. An exit code can move for an unrelated reason, and a suite that fails for
// the wrong reason would otherwise read as having caught something.
//
// EVERY MUTATION IS RESTORED FROM A BYTE COPY TAKEN BEFORE IT, AND THE RESTORE IS HASH-VERIFIED.
// Not `git checkout -- <path>`: that writes the file AND stages the index, so a later commit silently
// reverts whatever else was staged. The copies are taken in-process and compared by sha256 after.
//
// The phantom name is DIGIT-FREE on purpose, and that is itself one of the findings below: the shipped
// suite extracts guard names with /(?:accountCan|hasCapability)\([^,]+,\s*"([a-zA-Z]+)"/ , which cannot
// match a capability containing a digit or an underscore. A digit in the probe name would have made
// every row here "blind" for a reason that had nothing to do with the region under test.
//
// Run: node docs/r30-blind-region-mutation.mjs
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SERVER = path.join(APP, "server", "index.js");
const CONSTANTS = path.join(APP, "src", "lib", "constants.js");
const STORE = path.join(APP, "server", "data", "roles.json");
const SHIPPED = path.join(APP, "docs", "r22-capability-vocabulary-matrix.mjs");
const PARTITION = path.join(APP, "docs", "r30-vocabulary-partition.mjs");

const PHANTOM = "rThirtyPhantomCapability";       // digit-free: see the header
const DIGIT_PHANTOM = "phantomWithDigit9";        // for the extractor-width row

let pass = 0, fail = 0;
function check(label, want, got) {
  const ok = JSON.stringify(want) === JSON.stringify(got);
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) console.log(`      want ${JSON.stringify(want)}\n      got  ${JSON.stringify(got)}`);
}
const sha = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");

// ── byte copies, taken before anything is touched ────────────────────────────────────────────────
const targets = [SERVER, CONSTANTS, STORE];
const original = new Map(targets.map((p) => [p, fs.readFileSync(p)]));
const originalSha = new Map(targets.map((p) => [p, sha(p)]));
const restoreAll = () => { for (const p of targets) fs.writeFileSync(p, original.get(p)); };
// A mutation harness that ABORTS mid-mutation leaves the mutated source on disk, where the next thing
// to read it is a commit. Refusing is not the safe direction when something downstream persists the
// state you refused to clean up, so the restore is bound to process exit as well as to the happy path.
process.on("exit", restoreAll);
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { restoreAll(); process.exit(130); });

// ── the three mutation primitives ────────────────────────────────────────────────────────────────
function declare(name) {                            // D — into the server's declared vocabulary
  const src = fs.readFileSync(SERVER, "utf8");
  // ALL_ACTIONS is now DERIVED (CAPABILITY_KEYS.filter(...)) rather than a literal, so a name cannot be
  // spliced into it. The only declared source in server/index.js that is still a literal — and the only
  // one that adds "declared but not seeded to admin/ceo" — is GRANTABLE_CAPABILITIES. A name declared this
  // way is grantable-and-unoffered when offer() is not also called, which the partition refuses by name.
  const anchor = `const GRANTABLE_CAPABILITIES = ["resetPassword"];`;
  if (!src.includes(anchor)) throw new Error("GRANTABLE_CAPABILITIES anchor not found — the mutation would be a no-op");
  fs.writeFileSync(SERVER, src.replace(anchor, `const GRANTABLE_CAPABILITIES = ["resetPassword", "${name}"];`));
}
function read(name) {                               // R — a literal guard call naming it
  const src = fs.readFileSync(SERVER, "utf8");
  // Appended as its own function so the injection cannot alter any route's behaviour. Both instruments
  // define "read" as "a literal check call names it", so this is equally visible to both — which is
  // the only property this file needs from it.
  fs.writeFileSync(SERVER, `${src}\nfunction __r30MutationProbe(req) { return accountCan(req.account, "${name}"); }\n`);
}
function offer(name) {                              // O — into CAPABILITY_OPTIONS
  const src = fs.readFileSync(CONSTANTS, "utf8");
  // CAPABILITY_OPTIONS is now DERIVED (SHARED_CAPABILITIES.map(...)) rather than a literal, so there is no
  // opening bracket to splice into. It is a plain (unfrozen) array, so append the probe with a push()
  // statement placed right after its declaration — before CAPABILITY_PAGE, which is derived FROM it, so the
  // probe is offered without also being declared (it never enters the shared CAPABILITIES / CAPABILITY_KEYS).
  const anchor = `export const CAPABILITY_PAGE =`;
  if (!src.includes(anchor)) throw new Error("CAPABILITY_OPTIONS anchor not found — the mutation would be a no-op");
  fs.writeFileSync(CONSTANTS, src.replace(anchor, `CAPABILITY_OPTIONS.push({ action: "${name}", label: "R30 mutation probe" });\n${anchor}`));
}
function hold(name) {                               // H — into the role store
  const roles = JSON.parse(fs.readFileSync(STORE, "utf8"));
  const target = roles.find((r) => r.key === "manager") || roles[0];
  target.actions = [...(target.actions || []), name];
  fs.writeFileSync(STORE, `${JSON.stringify(roles, null, 2)}\n`);
}

const run = (script) => {
  const r = spawnSync(process.execPath, [script], { cwd: APP, encoding: "utf8", env: { ...process.env, R30_ROLE_STORE: STORE } });
  return { code: r.status, out: `${r.stdout || ""}${r.stderr || ""}` };
};

// ── the regions the partition reports as uncovered, each planted for real ─────────────────────────
const CASES = [
  { key: "---H", name: "held only — a name in the live store that no code knows about (the UID 1528 shape)", apply: (n) => { hold(n); } },
  { key: "-OR-", name: "offered + read, NOT declared — a switch whose saves sanitizeRolePayload silently drops", apply: (n) => { offer(n); read(n); } },
  { key: "-ORH", name: "offered + read + held, NOT declared — the same, already granted to a position", apply: (n) => { offer(n); read(n); hold(n); } },
  { key: "D-R-", name: "declared + read, NOT offered — a live capability with no control to grant it", apply: (n) => { declare(n); read(n); } },
  { key: "D-RH", name: "declared + read + held, NOT offered — the same, and unrevokable through Settings", apply: (n) => { declare(n); read(n); hold(n); } },
];

console.log("── PLANTING EACH BLIND REGION IN THE REAL SOURCES ────────────────────────────────────\n");
const results = [];
for (const c of CASES) {
  restoreAll();
  c.apply(PHANTOM);
  const shipped = run(SHIPPED);
  const mine = run(PARTITION);
  const shippedNames = shipped.out.includes(PHANTOM);
  const mineNames = mine.out.includes(PHANTOM);
  results.push({ ...c, shippedNames, mineNames, shippedCode: shipped.code, mineCode: mine.code });
  console.log(`  ${c.key}  shipped suite: ${shippedNames ? "NAMES it" : "blind"} (exit ${shipped.code})   partition: ${mineNames ? "NAMES it" : "BLIND"} (exit ${mine.code})`);
  console.log(`        ${c.name}`);
}
restoreAll();

check(`the shipped suite is blind to a capability planted in each of these regions — ${CASES.length} regions`,
  { planted: CASES.length, blind: CASES.length },
  { planted: CASES.length, blind: results.filter((r) => !r.shippedNames).length });
check(`the partition NAMES the planted capability in every one of the same regions`,
  { planted: CASES.length, named: CASES.length },
  { planted: CASES.length, named: results.filter((r) => r.mineNames).length });
check(`...and fails rather than merely mentioning it (exit non-zero in every case)`,
  { nonZero: CASES.length }, { nonZero: results.filter((r) => r.mineCode !== 0).length });

// ── the SIXTH blind spot: the extractor cannot see a name containing a digit ──────────────────────
// This is orthogonal to the regions. A guard naming an UNDECLARED capability is exactly what shipped
// direction 2 exists to catch — and it catches it only when the name is [a-zA-Z]+. The probe below is
// in region --R- , which the shipped suite DOES cover when the name is letters-only, so the two runs
// differ in nothing but the digit.
console.log("\n── THE EXTRACTOR'S OWN WIDTH: the same region, two names ──────────────────────────────\n");
restoreAll(); read("phantomLettersOnly");
const lettersRun = run(SHIPPED);
restoreAll(); read(DIGIT_PHANTOM);
const digitRun = run(SHIPPED);
restoreAll();
console.log(`  --R-  guard names "phantomLettersOnly" -> shipped suite ${lettersRun.out.includes("phantomLettersOnly") ? "NAMES it" : "blind"} (exit ${lettersRun.code})`);
console.log(`  --R-  guard names "${DIGIT_PHANTOM}"   -> shipped suite ${digitRun.out.includes(DIGIT_PHANTOM) ? "NAMES it" : "blind"} (exit ${digitRun.code})`);
check("the shipped suite catches an undeclared guard name when it is letters-only (its covered case)",
  true, lettersRun.out.includes("phantomLettersOnly"));
check("...and is BLIND to the identical defect when the name contains a digit — /\"([a-zA-Z]+)\"/",
  false, digitRun.out.includes(DIGIT_PHANTOM));
const partitionDigit = (() => { restoreAll(); read(DIGIT_PHANTOM); const r = run(PARTITION); restoreAll(); return r; })();
check("the partition sees it, because it asks the parser for the argument instead of matching the text",
  true, partitionDigit.out.includes(DIGIT_PHANTOM));

// ── the tree is exactly as it was ─────────────────────────────────────────────────────────────────
restoreAll();
const drift = targets.filter((p) => sha(p) !== originalSha.get(p));
check("every mutated file is restored BYTE-IDENTICAL (sha256), so nothing here can leak into a commit",
  { files: targets.length, drifted: 0 }, { files: targets.length, drifted: drift.length });
if (drift.length) console.log(`      DRIFTED: ${drift.join(", ")}`);

console.log(`\n${pass} passed, ${fail} failed  (${pass + fail} assertions)`);
process.exit(fail ? 1 : 0);
