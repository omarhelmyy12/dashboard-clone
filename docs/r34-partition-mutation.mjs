// R-34 — THE GRADER FOR r30-vocabulary-partition.mjs's OWN ROWS.
//
// The partition harness went 34/34 green the first time it ran with `planned` as an axis, and a suite
// that has never been seen to fail is not evidence. Each mutant below breaks ONE thing a row claims to
// assert; a row that stays green under its own mutant is not testing anything. The mutated copy is
// written into docs/ so its `path.resolve(dirname, "..")` still lands on the app root.
//
// It reads the child's REAL exit code and the FAIL lines it printed — not "did the output change" —
// and every mutant names the row it expects to break, by substring.
//
// M11 IS A CONTROL THAT MUST SURVIVE. A grader that kills everything handed to it has graded nothing;
// it may just be reporting that the harness falls over for unrelated reasons.
//
// Run: node docs/r34-partition-mutation.mjs
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SUBJECT = path.join(APP, "docs", "r30-vocabulary-partition.mjs");
const MUTANT = path.join(APP, "docs", "r30-mutant.mjs");
const CONSTANTS = path.join(APP, "src", "lib", "constants.js");
// Defaults to the BOOTED fixture, not server/data/roles.json — see the R-34 branch document. The
// committed store is pre-normaliser (admin holds 9 of 12) and describes a state no running system has.
const STORE = process.env.R30_ROLE_STORE || path.join(APP, "docs", "fixtures", "r34-booted-roles.json");
const SERVER = path.join(APP, "server", "index.js");
const ORIGINAL = fs.readFileSync(SUBJECT, "utf8");
const ORIGINAL_CONSTANTS = fs.readFileSync(CONSTANTS, "utf8");
const ORIGINAL_SERVER = fs.readFileSync(SERVER, "utf8");
// R-34g: the sweep is graded too. It resolves its own subject from `dirname/..`, so a mutated copy
// beside it still sweeps the REAL partition file — the same trick MUTANT already uses.
const SWEEP = path.join(APP, "docs", "r34f-emission-sweep.mjs");
const SWEEP_MUTANT = path.join(APP, "docs", "r34f-mutant.mjs");
const ORIGINAL_SWEEP = fs.readFileSync(SWEEP, "utf8");
// Bound to exit as well as to the happy path: a grader that dies mid-mutation leaves production
// sources edited on disk, where the next thing to read them is a commit.
process.on("exit", () => {
  fs.writeFileSync(CONSTANTS, ORIGINAL_CONSTANTS);
  fs.writeFileSync(SERVER, ORIGINAL_SERVER);
  fs.rmSync(MUTANT, { force: true });
  fs.rmSync(SWEEP_MUTANT, { force: true });
});

// STREAMS KEPT APART, AND THAT IS THE WHOLE POINT OF THIS FUNCTION. The first version of this grader
// merged them and then asked "does the output contain the NOT OFFERED reason?" — which matched the
// STOP message's own explanation of why that reason would be wrong, and reported a correct subject as
// a defect. Verdicts are console.log and the stop is console.error, so the streams already carry the
// distinction; the grader reads it structurally instead of pattern-matching prose.
// R-34e: a mutant may override the STORE. Some properties have no reachable input on any shipped
// store — `malformed` is one — so the mutation is to the INPUT rather than to the subject.
function run(file, storeOverride) {
  const r = spawnSync(process.execPath, [file], {
    encoding: "utf8", env: { ...process.env, R30_ROLE_STORE: storeOverride || STORE },
  });
  return { code: r.status ?? -1, stdout: r.stdout || "", stderr: r.stderr || "", out: `${r.stdout || ""}${r.stderr || ""}` };
}

// subject edits: [find, replace]; constants edits likewise. `expect` is a substring of the FAIL line.
const MUTANTS = [
  { id: "M1 revert-the-plannedSet-mutation",
    note: "the exact bug R-34 fixes: plant() stops planting into plannedSet, as the shipped loop did",
    subject: ["planned: new Set([...sets.planned, ...(b.P ? [PHANTOM] : [])]),", "planned: sets.planned,"],
    expect: "the stated rule IS the implemented rule" },

  { id: "M2 restore-line-21s-stale-rule",
    note: "SPEC becomes the sentence line 21 used to carry; if SPEC is not really compared to health(), this passes",
    subject: ["const SPEC = (r) => Boolean(r.D && r.O && (r.R || r.P));",
              "const SPEC = (r) => Boolean(r.D && (r.O || true) && (r.R || r.P));"],
    expect: "the stated rule IS the implemented rule" },

  { id: "M3 health-ignores-planned",
    note: "health() drops the P arm — the split collapses and the graded rows must notice",
    subject: ["if (!r.R && !r.P) reasons.push(\"NOT READ", "if (!r.R) reasons.push(\"NOT READ"],
    expect: "the stated rule IS the implemented rule" },

  { id: "M4 drop-planned-from-customizeKpis",
    note: "the live split's own data: customizeKpis stops declaring itself planned",
    constants: ["{ action: \"customizeKpis\", label: \"Customize dashboard KPIs\", planned:",
                "{ action: \"customizeKpis\", label: \"Customize dashboard KPIs\", notPlanned:"],
    expect: "TWO verdicts" },

  { id: "M5 remove-the-grantable-stop",
    note: "health() goes back to printing NOT OFFERED for a grantable name",
    subject: ["if (sets.grantable.has(n)) throw new GrantableNotOffered(n);", ""],
    expect: "DECISION 2 —" },

  { id: "M6 make-grantable-not-offered-REAL",
    // CAPABILITY_OPTIONS is now DERIVED from the shared CAPABILITIES (SHARED_CAPABILITIES.map), not a
    // literal in constants.js, so renaming a `{ action: "resetPassword" }` line no longer removes it from
    // the OFFERED set (that line only feeds the planned-flag lookup). Filter resetPassword out of the
    // derivation instead: it stays in GRANTABLE_CAPABILITIES (server) and read, so grantable-and-unoffered
    // is real and the stop must fire.
    note: "end-to-end: resetPassword leaves CAPABILITY_OPTIONS, so the stop must fire on real data",
    constants: ["export const CAPABILITY_OPTIONS = SHARED_CAPABILITIES.map(",
                "export const CAPABILITY_OPTIONS = SHARED_CAPABILITIES.filter((cap) => cap.key !== \"resetPassword\").map("],
    expectStop: true },

  { id: "M7 break-the-planned-subset-invariant",
    note: "plannedSet acquires a name that is not offered — reachability is proved from this invariant",
    subject: ["const plannedSet = new Set(CAPABILITY_OPTIONS.filter((c) => c.planned).map((c) => c.action));",
              "const plannedSet = new Set([...CAPABILITY_OPTIONS.filter((c) => c.planned).map((c) => c.action), \"notOfferedAnywhere\"]);"],
    expect: "`planned-implies-offered` holds on the REAL sets" },

  { id: "M8 empty-the-plannedSet",
    note: "the non-vacuity guard: an empty plannedSet would prove the 8 planned regions unreachable for the WRONG reason",
    subject: ["const plannedSet = new Set(CAPABILITY_OPTIONS.filter((c) => c.planned).map((c) => c.action));",
              "const plannedSet = new Set();"],
    expect: "plannedSet is non-empty" },

  { id: "M9 stop-grading-the-planned-regions",
    note: "the loop shrinks back to 16 rows — R-34's headline row must refuse a 16-region run",
    subject: ["for (let m = 0; m < 32; m += 1) {", "for (let m = 0; m < 16; m += 1) {"],
    expect: "reachability, computed from the invariants" },

  { id: "M10 mis-state-one-unreachable-mechanism",
    note: "the overlap row: if `----P` were blocked by only one invariant the count would still be 9",
    subject: ["holds: (s, n) => s.declared.has(n) || s.offered.has(n) || s.read.has(n) || s.held.has(n),",
              "holds: (s, n) => s.declared.has(n) || s.offered.has(n) || s.read.has(n) || s.held.has(n) || s.planned.has(n),"],
    expect: "the 2 all-absent regions are refused" },

  // ── R-34b: THE TWO SECTIONS THIS GRADER NEVER TOUCHED ──────────────────────────────────────────
  //
  // The first version of this file contained zero occurrences of `perPosition`, `storeRoles`, or
  // either of the two rows below — and those two rows are exactly the ones an audit found vacuous.
  // That is not a coincidence to note in passing: THE UNGRADED SECTIONS ARE WHERE THE VACUOUS ROWS
  // WERE. A row nothing mutates is a row nobody has seen fail.
  //
  // M12 is the isolating case. It drops 11 of 13 positions while KEEPING the known occupant, so the
  // offenders row still passes and the store-walk row must fail ALONE — asserted with `only`, because
  // "something went red" is what made the old row look covered in the first place.
  { id: "M12 truncate-the-store-walk-keeping-the-known-defect",
    note: "slice(0,2) dropped 11 positions with the pre-fix suite still 34/34 green",
    subject: ["const perPosition = storeRoles.map((r) => {", "const perPosition = storeRoles.slice(0, 2).map((r) => {"],
    expect: "every position examined exactly once",
    only: true },

  { id: "M13 walk-zero-positions",
    note: "the label's own promise: a zero-length walk cannot pass",
    subject: ["const perPosition = storeRoles.map((r) => {", "const perPosition = storeRoles.slice(0, 0).map((r) => {"],
    expect: "every position examined exactly once" },

  // M14 is the mutant that used to pass the miss-list row while its count slid 17 -> 0 in silence.
  // The oracle row catches this too; the point is that the row which exists to say "the partition
  // misses nothing" must catch it as well, or it is decoration on top of the oracle.
  { id: "M14 predicate-that-catches-nothing",
    note: "health() always healthy with no reasons — the old miss-list row stayed green through this",
    subject: ["  return { region: r, key: regionKey(r), healthy: reasons.length === 0, reasons, live: r.H };",
              "  return { region: r, key: regionKey(r), healthy: true, reasons: [], live: r.H };"],
    expect: "reports a defect in every region the RULE calls one" },

  // M15 — THE EXPIRY PROOF, and the reason M12/M13 alone are not enough. The old row's apparent
  // coverage came entirely from the offenders row, which fires only because a position holds
  // `completeOwnTask`. So it would have expired the day that defect was fixed. This mutant simulates
  // the fix (a literal guard call names the capability, so R becomes true and it is healthy) and runs
  // the walk truncated AND untruncated, requiring the two failure sets to differ by exactly this row.
  // Before the fix they were byte-identical.
  { id: "M15 truncation-still-detected-once-completeOwnTask-is-FIXED",
    note: "the pre-fix row's coverage was borrowed from an unrelated row and expired with the defect",
    serverAppend: `\nfunction __r34bProbe(req) { return accountCan(req.account, "completeOwnTask"); }\n`,
    subject: ["const perPosition = storeRoles.map((r) => {", "const perPosition = storeRoles.slice(0, 0).map((r) => {"],
    pairedDelta: "every position examined exactly once" },

  // M16 — the THIRD vacuous row, which the audit did not name but its reasoning found. `missed` was
  // compared against a recomputation of its own defining filter. Inverting that filter changes which
  // regions are listed as blind, and the fixed row must notice on its own.
  { id: "M16 invert-the-blind-region-filter",
    note: "the pre-fix row compared `missed.length` against the same filter that defines `missed`",
    subject: ["const missed = defectRegions.filter((r) => !r.legacyCaught);",
              "const missed = defectRegions.filter((r) => r.legacyCaught);"],
    expect: "the blind regions are enumerated BY KEY",
    only: true },

  // ── R-34c / F0b: ONE MUTANT PER HALF OF THE FIX ────────────────────────────────────────────────
  //
  // The row compares a key -> names map. Either half of that can be dropped silently, so each half is
  // graded by a walk defect that ONLY it can see:
  //
  //   M17 permutes the walk's NAMES across positions — the key set is untouched, so a comparison that
  //       checked keys alone would pass. This is the auditor's finding, stated directly as a mutant:
  //       give each position the next one's actions. Before R-34c it left the suite at 34/34 while the
  //       table moved completeOwnTask off ceo and onto client.
  //
  //   M18 renames one position in the walk — every name list is untouched, so a comparison that
  //       checked contents without binding them to keys would pass.
  //
  // Both carry `only`, for the same reason M12 does: "something went red" is what made the dead row
  // look alive in the first place.
  { id: "M17 walk-permutes-names-across-positions",
    note: "the permutation the audit used — key set and global name total are both invariant under it",
    subject: ["const perPosition = storeRoles.map((r) => {", "const perPosition = storeRoles.map((r, __i) => {"],
    subject2: ["  const names = Array.isArray(r.actions) ? r.actions : [];",
               "  const names = Array.isArray(storeRoles[(__i + 1) % storeRoles.length].actions) ? storeRoles[(__i + 1) % storeRoles.length].actions : [];"],
    expect: "every position examined exactly once",
    only: true },

  { id: "M18 walk-renames-one-position",
    note: "the key half: contents unchanged, one position mis-labelled",
    subject: ["  return { key: r.key, count: names.length, names, bad,",
              "  return { key: r.key === storeRoles[0].key ? \"__renamed\" : r.key, count: names.length, names, bad,"],
    expect: "every position examined exactly once",
    only: true },

  // ── R-34d: ONE MUTANT PER PROPERTY THE COMPARISON CARRIES ──────────────────────────────────────
  //
  // R-34c compared a key -> names MAP. Three detections were missing from it, two of them present at
  // the parent commit and lost — which is why every one of these stays in the battery permanently.
  // A regression battery is cumulative: G1b had been covered by an earlier shape and was dropped by a
  // later one, and that is precisely how it went unnoticed.
  //
  //   M19 count   — the map compared names only, so count was compared to nothing.
  //   M20 duplicates — Object.fromEntries collapsed a repeated key; pairs survive.
  //   M21-M23 independence — `names` IS `r.actions` (measured: 12 of 12 positions), so an in-place
  //           edit moved BOTH sides together. The expected side is now a RE-READ of the store file,
  //           independent in data rather than only in syntax.
  //
  // The names property is graded by M17/M18 above.
  { id: "M19 count-zeroed-for-every-position",
    note: "printed 0 name(s) twelve times at 34/34; the parent caught this and R-34c lost it",
    subject: ["  return { key: r.key, count: names.length, names, bad, malformed,",
              "  return { key: r.key, count: 0, names, bad, malformed,"],
    expect: "every position examined exactly once",
    only: true },

  { id: "M20 walk-visits-one-position-twice",
    note: "13 printed rows for 12 positions at 34/34; a map collapses the duplicate key, a pair list does not",
    subject: ["const perPosition = storeRoles.map((r) => {", "const perPosition = [...storeRoles, storeRoles[0]].map((r) => {"],
    expect: "every position examined exactly once",
    only: true },

  { id: "M21 in-place-pop-on-the-walks-names",
    note: "G2: same array object, so a shared-reference expectation moves with the mutation and stays silent",
    subject: ["const observedTable = perPosition.map((p) => p.line).join(\"\\n\");", "perPosition[0].names.pop();\nconst observedTable = perPosition.map((p) => p.line).join(\"\\n\");"],
    expect: "every position examined exactly once",
    only: true },

  { id: "M22 in-place-push-of-a-DECLARED-capability",
    note: "G2: a healthy name added in place changes no verdict anywhere, so only this row can see it",
    subject: ["const observedTable = perPosition.map((p) => p.line).join(\"\\n\");", "perPosition[0].names.push(\"manageRoles\");\nconst observedTable = perPosition.map((p) => p.line).join(\"\\n\");"],
    expect: "every position examined exactly once",
    only: true },

  { id: "M23 in-place-push-of-an-UNDECLARED-name",
    note: "G2: was caught only by an unrelated row before — borrowed coverage; this row must catch it itself",
    subject: ["const observedTable = perPosition.map((p) => p.line).join(\"\\n\");", "perPosition[0].names.push(\"zzzUndeclaredProbe\");\nconst observedTable = perPosition.map((p) => p.line).join(\"\\n\");"],
    expect: "every position examined exactly once",
    only: true },

  // ── R-34e: the two properties that were compared but never graded ──────────────────────
  //
  // `bad` is the field whose job is to ACCUSE A NAMED POSITION, and nothing proved its comparison was
  // load-bearing. Emptying it on the OBSERVED side only isolates the pairs row: the offenders row reads
  // perPosition directly and is untouched, so this fires alone and grades the comparison itself.
  { id: "M24 bad-emptied-on-the-observed-side",
    note: "the newly gained detection: if `bad` were not really compared, a false accusation would pass",
    subject: ["  count: p.count, names: p.names.slice().sort(), bad: p.bad.slice().sort(), malformed: p.malformed, line: p.line,",
              "  count: p.count, names: p.names.slice().sort(), bad: [], malformed: p.malformed, line: p.line,"],
    expect: "every position examined exactly once",
    only: true },

  // `malformed` is compared and discriminating, and NO SHIPPED STORE CAN EXERCISE IT — a property with
  // no reachable input is a claim nothing tests. Rather than delete a guard for a failure that has
  // actually occurred (a non-array `actions` read as empty and granted nothing, silently), the input is
  // made reachable: a committed fixture with one null `actions`. The mutation is to the STORE, not the
  // subject, and the unmutated subject must go red on it.
  { id: "M25 malformed-store-fixture (input mutation, subject untouched)",
    note: "docs/fixtures/r34-malformed-roles.json — auditor.actions = null",
    store: "docs/fixtures/r34-malformed-roles.json",
    expect: "MALFORMED actions field",
    only: true },
  // ── R-34f: ONE MUTANT PER MODEL-RENDERING SITE THE SWEEP FOUND ────────────────────────
  //
  // R-34e fixed one of nine and graded one of nine. A site fixed without a mutant is a site nobody has
  // tested. S1/S2/S3 below are the auditor's three, restated against the fixed code; the rest cover the
  // remaining sites docs/r34f-emission-sweep.mjs enumerates.
  { id: "M26 S1 verdict tag inverted (the LIVE-verdict site)",
    note: "at the parent this cleared completeOwnTask and accused a healthy capability, at 34/34 exit 0",
    // R-34g re-pointed: the helper refactor moved padEnd out to this call site, which turned this
    // mutant into a SKIP. A mutant that no longer applies is a DETECTION LOST, not a pass.
    subject: ["const verdictTable = verdicts.map((v) => layVerdict(v.healthy ? \"ok    \" : (v.live ? \"DEFECT\" : \"defect\"), v.key, String(v.name).padEnd(24),",
              "const verdictTable = verdicts.map((v) => layVerdict(v.healthy ? (v.live ? \"DEFECT\" : \"defect\") : \"ok    \", v.key, String(v.name).padEnd(24),"],
    expect: "the per-name verdict table an operator reads",
    only: true },
  { id: "M27 S1b verdict tag taken from the NEXT verdict (the pairing shape)",
    note: "the exact probe the auditor demonstrated: the tag comes from the NEXT verdict while key and name stay put",
    subject: ["const verdictTable = verdicts.map((v) => layVerdict(v.healthy ? \"ok    \" : (v.live ? \"DEFECT\" : \"defect\"), v.key, String(v.name).padEnd(24),",
              "const verdictTable = verdicts.map((v, __i, __a) => layVerdict(__a[(__i + 1) % __a.length].healthy ? \"ok    \" : (__a[(__i + 1) % __a.length].live ? \"DEFECT\" : \"defect\"), v.key, String(v.name).padEnd(24),"],
    expect: "the per-name verdict table an operator reads",
    only: true },
  { id: "M28 verdict DETAIL held-by-nobody inverted",
    note: "the second emission of the verdict block, which R-34e left untouched",
    subject: ["layDetail(v.name, v.key, v.live ? \"HELD BY A POSITION\" : \"held by nobody\", v.reasons.join(",
              "layDetail(v.name, v.key, v.live ? \"held by nobody\" : \"HELD BY A POSITION\", v.reasons.join("],
    expect: "the per-name verdict table an operator reads",
    only: true },
  { id: "M29 S2 legacy-loops column forced to caught",
    note: "every MISSED reads caught while the summary still reports nine blind regions",
    subject: ["      !r.healthy ? (r.legacyCaught ? \"caught      \" : \"MISSED      \") : \"n/a         \",",
              "      !r.healthy ? \"caught      \" : \"n/a         \","],
    expect: "the 32-region table an operator reads",
    only: true },
  { id: "M30 region verdict column inverted",
    note: "the reachable half of the region table, the other emission in that block",
    subject: ["  : layReach(r.key, r.healthy ? \"permitted\" : (r.live ? \"DEFECT   \" : \"defect   \")",
              "  : layReach(r.key, r.healthy ? (r.live ? \"DEFECT   \" : \"defect   \") : \"permitted\""],
    expect: "the 32-region table an operator reads",
    only: true },
  { id: "M31 invariant list attributed to the wrong invariant",
    note: "covers both emissions of the invariant block, which layInv now produces as one value",
    // Count AND keys, so the mutant is still "attributed to the wrong invariant" rather than the
    // weaker "count disagrees with its own list" that inverting one side alone would produce.
    subject: ["    unreachable.filter((r) => r.blockedBy.includes(inv.id)).map((r) => r.key).join(\" \"), inv.why)",
              "    unreachable.filter((r) => !r.blockedBy.includes(inv.id)).map((r) => r.key).join(\" \"), inv.why)"],
    subject2: ["  layInv(inv.id, unreachable.filter((r) => r.blockedBy.includes(inv.id)).length,",
               "  layInv(inv.id, unreachable.filter((r) => !r.blockedBy.includes(inv.id)).length,"],
    expect: "the unreachable-by-invariant list",
    only: true },
  { id: "M32 S3 held-by-nobody inverted in the blind-region list",
    note: "the auditor's third probe, restated against the fixed code",
    subject: ["const missedTable = missed.map((r) => layMissed(r.key, r.live ? \"(a position holds it)\" : \"(held by nobody)\", r.reasons.map(",
              "const missedTable = missed.map((r) => layMissed(r.key, r.live ? \"(held by nobody)\" : \"(a position holds it)\", r.reasons.map("],
    expect: "the blind-region list an operator reads",
    only: true },
  { id: "M33 occupancy verdict inverted",
    note: "the ninth site; an empty region reading permitted and a defect region reading permitted look alike",
    subject: ["const occupancyTable = reachableRegions.map((r) => layOcc(r.key, r.healthy ? \"permitted\" : \"defect   \", (buckets.get(r.key) || []).length ?",
              "const occupancyTable = reachableRegions.map((r) => layOcc(r.key, r.healthy ? \"defect   \" : \"permitted\", (buckets.get(r.key) || []).length ?"],
    expect: "the occupancy table an operator reads",
    only: true },
  // ── R-34g: THE TWO BOUNDS THAT WERE PROSE ───────────────────────────────────
  //
  // M34-M36 grade the layout-helper row. R-34f wrote that a defect in a shared layout helper could
  // only misalign a column. M34 is that sentence being false. The sentence itself is NOT reproduced
  // here: R-34h deleted every copy of it from source comments, because a refuted bound left in the
  // tree as a quotation is still a sentence a later reader finds and believes.
  { id: "M34 layVerdict drops the tag parameter (one token)",
    note: "at the parent this printed the ok tag against completeOwnTask NOT READ BY ANY LITERAL SERVER-SIDE CHECK, at 39/39 exit 0",
    subject: ["const layVerdict = (tag, key, name, note) => `  ${tag} ${key}",
              "const layVerdict = (tag, key, name, note) => `  ok     ${key}"],
    expect: "layout helpers interpolate BARE PARAMETERS ONLY",
    only: true },
  { id: "M35 layInv off-by-one on the region count",
    note: "at the parent this printed 9 region(s) above eight keys, likewise green",
    subject: ["${count} region(s)", "${count + 1} region(s)"],
    expect: "layout helpers interpolate BARE PARAMETERS ONLY",
    only: true },
  { id: "M36 layOcc regains the conditional that was moved out",
    note: "the branch R-34g pushed to the call sites; a helper that decides anything can decide it wrongly for both sides at once",
    subject: ["const layOcc = (key, verdict, occupants) => `   ${key}  ${verdict}  ${occupants}`;",
              "const layOcc = (key, verdict, occupants) => `   ${key}  ${verdict}  ${occupants ? occupants : \"(empty)\"}`;"],
    expect: "layout helpers interpolate BARE PARAMETERS ONLY",
    only: true },

  // M37-M40 grade the sweep's positive control. R-34f wrote the classification TWICE — once over the
  // subject, once over the control — so the control guarded a COPY. Breaking the subject's copy alone
  // reported MODEL-RENDERING: 0 from a classifier that could no longer classify, at 4/4 exit 0. There is
  // now one classify() called over both ASTs, and these four mutants are what says so.
  { id: "M37 the single classifier never returns a model-rendering verdict",
    note: "the exact edit that left R-34f's control green while the sweep reported a clean zero",
    sweep: ["      modelRendering: bindings.length > 0 && derives,", "      modelRendering: false,"],
    expect: "POSITIVE CONTROL" },
  { id: "M38 the derivation test never fires",
    note: "the other half of the rule: in-an-iteration is kept, derived-from-its-binding is disabled",
    sweep: ["    for (const a of n.arguments) walk(a, (x) => { if (t.isIdentifier(x) && bindings.includes(x.name)) derives = true; });",
            "    for (const a of n.arguments) walk(a, (x) => { if (false && t.isIdentifier(x) && bindings.includes(x.name)) derives = true; });"],
    expect: "POSITIVE CONTROL" },
  { id: "M39 no emission is collected at all",
    note: "a walk that finds nothing must not read as a file with nothing to find — the precondition row owns this",
    sweep: ["    out.push({", "    if (false) out.push({"],
    expect: "PRECONDITION" },
  { id: "M40 the classifier flags EVERY emission",
    note: "the opposite failure: a sweep that flags everything buries the finding it exists to surface",
    sweep: ["      modelRendering: bindings.length > 0 && derives,", "      modelRendering: true,"],
    expect: "no emission renders a model inside an iteration" },
  // THE CONTROL. A grader that kills every mutant it is handed has graded nothing — it may simply be
  // reporting that the suite is brittle, or that the harness fails for an unrelated reason. This
  // mutant is semantically inert (a renamed local), so it MUST survive. If it dies, every KILLED
  // verdict above is suspect and the run fails.
  { id: "M11 CONTROL no-op rename (must SURVIVE)",
    note: "an inert edit — killing this would mean the suite fails for reasons unrelated to the mutation",
    subject: ["const splitCells = [...new Set(", "const splitCellsRenamed = [...new Set("],
    subject2: ["{ cells: [\"DO-H\"] }, { cells: splitCells });", "{ cells: [\"DO-H\"] }, { cells: splitCellsRenamed });"],
    mustSurvive: true },
];

// BASE FIRST — a mutant that "fails" on a suite that was already failing grades nothing.
const base = run(SUBJECT);
const basePassed = /(\d+) passed, (\d+) failed/.exec(base.out);
console.log(`BASE  exit=${base.code}  ${basePassed ? basePassed[0] : "NO SUMMARY LINE"}`);
if (base.code !== 0) { console.error("base is not green — grading aborted"); process.exit(1); }

// R-34h — BASE FIRST FOR THE SECOND SUBJECT TOO. The rule above has always covered the partition file.
// R-34g added a SECOND graded subject — the emission sweep, M37-M40 — and did not extend the guard to
// it. MEASURED: with a model-rendering emission planted in the partition file the sweep is red at base,
// and M40, whose expected row is the one already failing, still reported KILLED. A mutant graded
// against an already-failing suite grades nothing, and it fails in the flattering direction.
//
// Not an abort: the partition mutants are still gradeable, so the sweep mutants are reported
// UNMEASURED and counted as unaccounted, which makes the run exit 1 rather than quietly credit them.
const sweepBase = MUTANTS.some((m) => m.sweep) ? run(SWEEP) : null;
const sweepBaseGreen = sweepBase === null || sweepBase.code === 0;
if (sweepBase) {
  const sp = /(\d+) passed, (\d+) failed/.exec(sweepBase.out);
  console.log(`BASE  exit=${sweepBase.code}  ${sp ? sp[0] : "NO SUMMARY LINE"}  (docs/r34f-emission-sweep.mjs)`);
}

let killed = 0, survived = 0;
for (const m of MUTANTS) {
  let subjectSrc = ORIGINAL;
  if (m.subject) {
    if (!subjectSrc.includes(m.subject[0])) { console.log(`SKIP  ${m.id} — anchor not found, mutant never applied`); survived++; continue; }
    subjectSrc = subjectSrc.replace(m.subject[0], m.subject[1]);
  }
  if (m.subject2) {
    if (!subjectSrc.includes(m.subject2[0])) { console.log(`SKIP  ${m.id} — second anchor not found`); survived++; continue; }
    subjectSrc = subjectSrc.replace(m.subject2[0], m.subject2[1]);
  }
  if (m.constants) {
    if (!ORIGINAL_CONSTANTS.includes(m.constants[0])) { console.log(`SKIP  ${m.id} — constants anchor not found`); survived++; continue; }
    fs.writeFileSync(CONSTANTS, ORIGINAL_CONSTANTS.replace(m.constants[0], m.constants[1]));
  }
  if (m.serverAppend) fs.writeFileSync(SERVER, ORIGINAL_SERVER + m.serverAppend);
  // A mutant may target the SWEEP rather than the partition. This is how "breaking the one
  // classifier turns the positive control red" becomes a measurement instead of a sentence.
  let target = MUTANT;
  if (m.sweep) {
    if (!sweepBaseGreen) { console.log(`UNMEASURED  ${m.id} — the sweep is RED at base; nothing can be graded against it`); survived++; continue; }
    if (!ORIGINAL_SWEEP.includes(m.sweep[0])) { console.log(`SKIP  ${m.id} — sweep anchor not found, mutant never applied`); survived++; continue; }
    fs.writeFileSync(SWEEP_MUTANT, ORIGINAL_SWEEP.replace(m.sweep[0], m.sweep[1]));
    target = SWEEP_MUTANT;
  } else {
    fs.writeFileSync(MUTANT, subjectSrc);
  }

  const r = run(target, m.store);
  // The PAIRED baseline: same server mutation, subject UNtouched. Run before restoring so the two
  // differ in nothing but the subject edit under test.
  let paired = null;
  if (m.pairedDelta) {
    fs.writeFileSync(MUTANT, ORIGINAL);
    paired = run(MUTANT, m.store);
  }
  fs.writeFileSync(CONSTANTS, ORIGINAL_CONSTANTS);
  fs.writeFileSync(SERVER, ORIGINAL_SERVER);
  fs.rmSync(MUTANT, { force: true });
  fs.rmSync(SWEEP_MUTANT, { force: true });

  const failLines = r.out.split("\n").filter((l) => l.startsWith("FAIL"));
  const stopped = r.out.includes("STOP — a grantable capability is not offered");
  let ok, why;
  if (m.mustSurvive) {
    // Inverted expectation: green is the pass. Stated as its own branch so a control can never be
    // recorded as a kill by the same code path that grades real mutants.
    ok = r.code === 0 && failLines.length === 0;
    why = `exit=${r.code}, ${failLines.length} FAIL line(s) — control expected to stay green`;
  } else if (m.expectStop) {
    // The wrong reason counts only if it was EMITTED AS A VERDICT — i.e. on stdout, where the name
    // table and the reason list are printed. The stop's own explanation quotes the reason on stderr.
    const wrongReason = r.stdout.includes("NOT OFFERED");
    // ...and no capability may have been given a verdict at all before the stop landed.
    const verdictRows = r.stdout.split("\n").filter((l) => /^ {2}(ok |DEFECT|defect)/.test(l)).length;
    ok = stopped && r.code !== 0 && !wrongReason && verdictRows === 0;
    why = `stopped=${stopped} exit=${r.code} wrongReasonOnStdout=${wrongReason} verdictRowsBeforeStop=${verdictRows}`;
  } else if (m.pairedDelta) {
    // Graded on the DIFFERENCE between two runs that share the same neutralised tree. "The suite went
    // red" proves nothing here — the neutralised tree is red either way, by design. What has to be
    // true is that truncating the walk adds exactly this row to the failure set.
    const baseFails = new Set((paired.out.split("\n").filter((l) => l.startsWith("FAIL"))).map((l) => l.slice(6, 80)));
    const mutFails = (failLines).map((l) => l.slice(6, 80));
    const added = mutFails.filter((l) => !baseFails.has(l));
    ok = added.length === 1 && added[0].includes(m.pairedDelta);
    why = `neutralised-tree delta = ${added.length} row(s)${added.length ? `: "${added[0].slice(0, 52)}…"` : " — failure sets BYTE-IDENTICAL, the row has no coverage"}`;
  } else {
    const hit = failLines.some((l) => l.includes(m.expect));
    // `only` demands the expected row fail BY ITSELF. Without it, a row can look covered because some
    // unrelated row happens to fire on the same mutation — which is precisely how the store-walk row
    // read as covered for as long as it did.
    const alone = !m.only || failLines.length === 1;
    ok = hit && alone && r.code !== 0;
    why = hit && alone ? `exit=${r.code}, ${failLines.length} FAIL line(s)${m.only ? " (fired alone, as required)" : ""}`
      : `exit=${r.code}; ${hit ? `row fired but NOT alone (${failLines.length} FAILs)` : "expected row did NOT fail"}. FAILs: ${failLines.length ? failLines.map((l) => l.slice(6, 60)).join(" | ") : "none"}`;
  }
  ok ? killed++ : survived++;
  const verdict = m.mustSurvive ? (ok ? "CONTROL✓" : "CONTROL✗") : (ok ? "KILLED  " : "SURVIVED");
  console.log(`${verdict}  ${m.id}  — ${why}`);
  if (!ok) console.log(`          note: ${m.note}`);
}

// Restoration is verified, not assumed: a grader that leaves the tree mutated poisons every later run.
const restored = fs.readFileSync(CONSTANTS, "utf8") === ORIGINAL_CONSTANTS
  && fs.readFileSync(SERVER, "utf8") === ORIGINAL_SERVER && !fs.existsSync(MUTANT)
  && fs.readFileSync(SWEEP, "utf8") === ORIGINAL_SWEEP && !fs.existsSync(SWEEP_MUTANT);
const real = MUTANTS.filter((m) => !m.mustSurvive).length, controls = MUTANTS.length - real;
console.log(`\n${killed - controls} of ${real} real mutants killed; ${controls} control(s) held; ${survived} unaccounted`);
console.log(`tree restored: ${restored ? "yes" : "NO — INSPECT constants.js"}`);
process.exit(survived === 0 && restored ? 0 : 1);
