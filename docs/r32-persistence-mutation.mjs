// R-32 / UID 1616 — grades the persistence matrix by breaking the fix, one limb at a time.
//
// WHY MUTATION RATHER THAN A BASE RUN: at d0a6854 the persistence code does not exist, so the branch rows
// cannot be run there at all — "it fails at base" would be a statement about a missing file, not about the
// rows. Mutation asks the sharper question: if THIS limb were wrong, would the matrix notice? A row no
// mutant can turn red is a row that is not testing anything.
//
// Each mutant must (a) actually apply — the substitution is asserted at the site, because a `replace` that
// silently matched nothing grades as PROTECTED and means the opposite; (b) drive the matrix to exit 1; and
// (c) turn the SPECIFIC rows red that the limb is supposed to own. A mutant that reddens the matrix for
// some other reason is WRONG-ROW, not PROTECTED — that grade caught a mutant here whose throw landed
// inside the very try block it was meant to defeat.
//
// Run: node docs/r32-persistence-mutation.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const APP = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const TARGET = path.join(APP, "server", "index.js");
const MATRIX = path.join(APP, "docs", "r32-notification-persistence-matrix.mjs");
const dirty = execFileSync("git", ["status", "--porcelain=v1"], { cwd: APP, encoding: "utf8" });
if (dirty) {
  console.error("*** REFUSING TO RUN: the source worktree is dirty. Start from a clean checkout. ***");
  process.exit(3);
}
// Never mutate the source checkout. The only tracked file edited below belongs to this disposable
// worktree, which is removed by the synchronous exit cleanup even when a child run fails.
const MUTANT_PARENT = fs.mkdtempSync(path.join(os.tmpdir(), "r35-persistence-mutants-"));
const MUTANT_APP = path.join(MUTANT_PARENT, "tree");
const MUTANT_TARGET = path.join(MUTANT_APP, "server", "index.js");
const MUTANT_MATRIX = path.join(MUTANT_APP, "docs", "r32-notification-persistence-matrix.mjs");
const SOURCE_ORIGINAL = fs.readFileSync(TARGET, "utf8");
let mutantWorktreeAdded = false;
try {
  execFileSync("git", ["worktree", "add", "--detach", MUTANT_APP, "HEAD"], { cwd: APP, stdio: "ignore" });
  mutantWorktreeAdded = true;
  if (process.platform === "win32") {
    execFileSync(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", "npm ci --ignore-scripts"], { cwd: MUTANT_APP, stdio: "ignore", timeout: 300_000 });
  } else {
    execFileSync("npm", ["ci", "--ignore-scripts"], { cwd: MUTANT_APP, stdio: "ignore", timeout: 300_000 });
  }
} catch (err) {
  throw new Error(`could not create disposable mutation worktree: ${err.message}`);
}
const cleanup = () => {
  if (mutantWorktreeAdded) {
    try { execFileSync("git", ["worktree", "remove", "--force", MUTANT_APP], { cwd: APP, stdio: "ignore" }); } catch {}
  }
  try { fs.rmSync(MUTANT_PARENT, { recursive: true, force: true }); } catch {}
};
process.on("exit", cleanup);
const ORIGINAL = fs.readFileSync(MUTANT_TARGET, "utf8");

const MUTANTS = [
  {
    id: "no-load",
    what: "the boot never reads the file",
    find: "\nloadNotifications();\n", to: "\n/* mutant: no-load */\n",
    owns: [/SURVIVES THE RESTART/, /READ STATE SURVIVES/, /the tray on disk is LOADED at boot/],
  },
  {
    id: "no-save-on-read",
    what: "marking read does not persist",
    // Re-pointed for 1888: the route now checks the save's result (it answers 500 SAVE_FAILED when the save fails).
    find: "  if (marked && !saveNotifications()) {", to: "  if (marked && !true /* mutant: no-save-on-read */) {",
    owns: [/READ STATE SURVIVES/],
  },
  {
    id: "no-save-on-push",
    what: "pushing does not persist",
    find: "  saveNotifications();     // R-32/1616: on mutation, not on a timer.", to: "  /* mutant: no-save-on-push */",
    owns: [/STATIC — pushNotification calls the one save/],
  },
  {
    id: "no-age-cap",
    what: "retention drops the age rule and keeps only the count cap",
    find: "const NOTIFICATION_MAX_AGE_DAYS = 90;", to: "const NOTIFICATION_MAX_AGE_DAYS = 100000;",
    owns: [/RETENTION \(age 90d\)/, /RETENTION — the prune is reported/],
  },
  {
    id: "no-count-cap",
    what: "retention drops the count rule",
    find: "const NOTIFICATION_MAX_ENTRIES = 200;", to: "const NOTIFICATION_MAX_ENTRIES = 100000;",
    owns: [/RETENTION \(count 200\)/],
  },
  {
    id: "drop-unparseable-date",
    what: "an entry whose timestamp will not parse is discarded instead of repaired",
    // Replaces an earlier mutant that inverted a `Number.isFinite` guard inside retention. That one graded
    // UNTESTED, and the cause was NOT a gap in the matrix: the guard was UNREACHABLE, because the loader's
    // normaliser repairs createdAt before retention ever runs. The guard has since been removed from the
    // server, and this mutant is re-pointed at the limb that genuinely owns the observable property.
    find: '    if (typeof e.createdAt !== "string" || !Number.isFinite(Date.parse(e.createdAt))) fixes.push("createdAt");',
    to: '    if (typeof e.createdAt !== "string" || !Number.isFinite(Date.parse(e.createdAt))) { dropped.push(`#${i}`); continue; }',
    owns: [/BAD ROWS — the counts are reported/, /RETENTION — the prune is reported/],
  },
  {
    id: "no-seq-resume",
    what: "the id sequence restarts at 1 and collides with persisted ids",
    find: "  notificationSeq = maxId + 1;", to: "  notificationSeq = 1; /* mutant: no-seq-resume */",
    owns: [/the id sequence resumes ABOVE the highest on disk/],
  },
  {
    id: "no-malformed-backup",
    what: "a malformed file is refused WITHOUT taking a copy first — the fail-open direction",
    find: '    const b = backupStoreFile(NOTIFICATIONS_PATH, "malformed-1616");',
    to: '    const b = { ok: true, path: null, reason: "" }; /* mutant: no-malformed-backup */',
    owns: [/MALFORMED \(badjson\) — backed up/, /MALFORMED \(badtype\) — backed up/],
  },
  {
    id: "malformed-throws",
    what: "a malformed file is thrown through to module scope instead of handled",
    // Deliberately placed OUTSIDE loadNotifications' own try. The first version of this mutant threw from
    // INSIDE it, was caught by the very handler under test, and only changed the refusal text — it graded
    // WRONG-ROW, which is precisely the signal that a mutant is not doing what its label claims.
    find: "  if (refusal) {\n    const b = backupStoreFile",
    to: "  if (refusal) throw new Error('mutant: malformed-throws');\n  if (refusal) {\n    const b = backupStoreFile",
    // ONLY the badjson control, and that is a property of the matrix rather than a gap in it: a
    // could-not-look HALTS the run, so the badtype block never executes and its control row is never
    // recorded. Naming both graded WRONG-ROW — correctly. The mutant kills the first control it reaches.
    owns: [/control \(MALFORMED badjson/],
  },
  {
    id: "bad-read-defaults-true",
    what: "a malformed `read` field resolves to READ — the permissive direction, so an entry is never shown",
    find: "      read: e.read === true                           // anything non-boolean reads as UNREAD, never as read",
    to: "      read: e.read !== false /* mutant: bad-read-defaults-true */",
    owns: [/BAD ROWS — a non-boolean `read` resolves to UNREAD/],
  },
  {
    id: "drop-repaired-rows",
    what: "a row with any malformed field is discarded rather than repaired",
    find: "    if (fixes.length) repaired.push(`#${i}:${fixes.join(\"+\")}`);",
    to: "    if (fixes.length) { repaired.push(`#${i}`); continue; } /* mutant: drop-repaired-rows */",
    owns: [/BAD ROWS — the two usable recent rows survive/],
  },
  {
    id: "unbounded-spread",
    what: "the load spreads the whole file into splice, so a large file throws at boot",
    find: "  if (clean.length > NOTIFICATION_MAX_ENTRIES) {\n    overCap = clean.length - NOTIFICATION_MAX_ENTRIES;\n    clean.length = NOTIFICATION_MAX_ENTRIES;\n  }",
    to: "  /* mutant: unbounded-spread */",
    owns: [/control \(oversized file/],
  },
  {
    id: "no-dupe-id-fix",
    what: "a duplicate id on disk is left alone, so one mark-read marks two entries",
    find: "    if (e.id && !usedIds.has(e.id)) { usedIds.add(e.id); continue; }",
    to: "    if (e.id) { usedIds.add(e.id); continue; } /* mutant: no-dupe-id-fix */",
    owns: [/DUPLICATE IDS — marking id 7 read marks exactly ONE/],
  },
  {
    id: "no-neutralise-on-load",
    what: "a message read from disk skips the character class and bound every pushed one gets",
    find: "    const message = neutraliseForLedger(e.message, NOTIFICATION_MESSAGE_MAX);",
    to: "    const message = e.message; /* mutant: no-neutralise-on-load */",
    owns: [/LOADED MESSAGE — neutralised on the way in/],
  },
  {
    id: "second-write-path",
    what: "a second writer bypasses the store boundary",
    find: "function saveNotifications() {\n  return writeStoreFile(NOTIFICATIONS_PATH, notifications);",
    to: "function saveNotifications() {\n  fs.writeFileSync(NOTIFICATIONS_PATH, JSON.stringify(notifications));\n  return writeStoreFile(NOTIFICATIONS_PATH, notifications);",
    owns: [/STATIC — no direct fs write to the notification path bypasses the boundary/],
  },
  // ── R-35 ────────────────────────────────────────────────────────────────────────────────
  {
    id: "no-sort-on-load",
    what: "the count cap runs against FILE POSITION again — the R-35/1 defect, restored",
    find: "  clean.sort((x, y) => Date.parse(y.createdAt) - Date.parse(x.createdAt));",
    to: "  /* mutant: no-sort-on-load */",
    owns: [/R-35\/1 — 260 records/, /the surviving set does not depend on the order of the file/],
  },
  {
    // WHY THIS ONE EXISTS SEPARATELY. Under an ascending sort BOTH file orders keep the 200 OLDEST, so
    // both trays come back empty and the row asserting the two are IDENTICAL passes — two empty trays
    // agree. Only the row that names WHICH ten ids survive can see it. That is the whole reason the
    // first R-35/1 row names the ids instead of comparing the two runs to each other.
    id: "sort-ascending",
    what: "the sort runs oldest-first, so the cap keeps the oldest 200 instead of the newest",
    find: "  clean.sort((x, y) => Date.parse(y.createdAt) - Date.parse(x.createdAt));",
    to: "  clean.sort((x, y) => Date.parse(x.createdAt) - Date.parse(y.createdAt)); /* mutant: sort-ascending */",
    owns: [/R-35\/1 — 260 records/],
  },
  {
    id: "no-wipe-backup",
    what: "a load that removes every record takes no copy — the R-35/2 defect, restored",
    find: "  if (parsed.length > 0 && notifications.length === pushedEarly) {",
    to: "  if (false) { /* mutant: no-wipe-backup */",
    owns: [/a total valid-record wipe backs up before deletion/, /the operator is told where the copy went/],
  },
  {
    // The other direction. Without the negative row, "copy when the tray is emptied" and "copy on every
    // boot that prunes anything" both pass, and they are different behaviours.
    id: "backup-always",
    what: "a copy is taken on every boot that reads a non-empty file, not only when the tray is emptied",
    find: "  if (parsed.length > 0 && notifications.length === pushedEarly) {",
    to: "  if (parsed.length > 0) { /* mutant: backup-always */",
    owns: [/prunes SOME records but not all takes NO copy/],
  },
  {
    id: "repaired-stamp-oldest",
    what: "an unparseable createdAt is repaired to the newest possible value, so malformed rows displace genuine rows",
    find: "      createdAt: typeof e.createdAt === \"string\" && Number.isFinite(Date.parse(e.createdAt)) ? e.createdAt : new Date(0).toISOString(),",
    to: "      createdAt: typeof e.createdAt === \"string\" && Number.isFinite(Date.parse(e.createdAt)) ? e.createdAt : new Date().toISOString(), /* mutant: repaired-stamp-newest */",
    owns: [/R-35\/1e — 250 malformed timestamps/ , /R-35\/1d — 201 records/],
  },
  {
    // This keeps malformed rows inside the retention window. The exact 250/60 fixture then proves they
    // occupy cap positions and displace genuine rows, so the regression catches the permissive repair.
    id: "repaired-stamp-in-window-but-old",
    what: "an unparseable createdAt is repaired to an IN-WINDOW past instant, so retention spares it and only the cap can see that it now sorts last",
    find: "      createdAt: typeof e.createdAt === \"string\" && Number.isFinite(Date.parse(e.createdAt)) ? e.createdAt : new Date(0).toISOString(),",
    to: "      createdAt: typeof e.createdAt === \"string\" && Number.isFinite(Date.parse(e.createdAt)) ? e.createdAt : new Date(Date.now() - 89 * 86400000).toISOString(), /* mutant: repaired-stamp-in-window-but-old */",
    owns: [/R-35\/1e — 250 malformed timestamps/],
  },
  {
    // The defect this round INTRODUCED, caught by an adversarial pass over the round itself: a failed
    // copy warned and then wrote anyway, in the same tick.
    id: "wipe-write-despite-failed-copy",
    what: "a failed copy no longer stops the write — the tray is overwritten while the log tells the operator to save it",
    find: "  if (!wipeCopyFailed && (dropped.length || repaired.length || pruned || reassigned)) saveNotifications();",
    to: "  if (dropped.length || repaired.length || pruned || reassigned) saveNotifications(); /* mutant: wipe-write-despite-failed-copy */",
    owns: [/R-35\/2b — when the copy FAILS the file is left INTACT/],
  },
  {
    // Not a limb of the fix — it grades the row that NAMES the route's own bound. That row exists
    // because the bound caught me: a store-level claim measured on the rendered surface read 50 where
    // the store held 200, and I took it for a server defect until I opened the route.
    id: "route-slice",
    what: "the tray route stops bounding its response at 50",
    // Re-pointed for 1888: the route now projects each row for the caller (per-person read, readBy withheld).
    find: "notifications: visible.slice(0, 50).map(forCaller),",
    to: "notifications: visible.slice(0, 500).map(forCaller), /* mutant: route-slice */",
    owns: [/the ROUTE answers at most 50/],
  },
];

const rows = [];
let restoreFailed = null;

// The target is CRLF. A find string written with a bare LF matches zero times, which the site assertion
// below honestly reports as UNMEASURED — but the mutant still has to RUN, so both sides are normalised to
// the file's own line ending first. Two mutants graded UNMEASURED for exactly this on the first pass.
const EOL = ORIGINAL.includes("\r\n") ? "\r\n" : "\n";

// A KILLED RUN LEAVES THE TREE MUTATED, AND THE NEXT RUN SNAPSHOTS THAT AS ITS BASELINE.
//
// MEASURED, on this round. A run interrupted mid-mutant left `NOTIFICATION_MAX_AGE_DAYS = 100000`
// behind, because the `finally` that restores never executed. The next run read the mutated file as
// ORIGINAL, graded 23 mutants against a tree with retention effectively disabled, and closed with its
// own line — `server/index.js restored byte-identical and verified after every mutant` — which was true,
// and true of the wrong baseline. Two verdicts came out wrong in opposite directions: one mutant could
// not apply at all, and one row PASSED because the state it asserts against never arose.
//
// CHECKING BY EYE DOES NOT WORK HERE. Most mutants leave a `/* mutant: */` marker and a grep finds them;
// the ones that change a bare VALUE leave nothing behind, and that is exactly the one that survived a
// marker-grep after the kill.
//
// So the baseline is checked before anything is graded, against the mutants' OWN replacement text — no
// second list to maintain and nothing to keep in step. Exit 3: could not look, never conflated with a
// clean 0.
const preExisting = MUTANTS.filter((m) => ORIGINAL.includes(m.to.replace(/\r?\n/g, EOL)));
if (preExisting.length) {
  console.error(`\n*** THE TREE IS ALREADY MUTATED — ${preExisting.map((m) => m.id).join(", ")} ***`);
  console.error("    A previous run was interrupted before its restore, so this baseline is not the code.");
  console.error("    Grading against it would measure the wrong tree. Restore server/index.js and re-run.");
  process.exit(3);
}

for (const m of MUTANTS) {
  const find = m.find.replace(/\r?\n/g, EOL);
  const to = m.to.replace(/\r?\n/g, EOL);
  const occurrences = ORIGINAL.split(find).length - 1;
  // SITE ASSERTION. A find string that matches zero times mutates nothing and the matrix stays green —
  // which would grade as PROTECTED and mean exactly the opposite. Matching MORE than once is just as bad:
  // the mutant would then be a different edit than the one described.
  if (occurrences !== 1) {
    rows.push({ id: m.id, grade: "UNMEASURED", detail: `the mutation site occurs ${occurrences} times, expected exactly 1` });
    continue;
  }
  let out = "", code = null;
  try {
    fs.writeFileSync(MUTANT_TARGET, ORIGINAL.replace(find, to));
    const r = spawnSync(process.execPath, [MUTANT_MATRIX], { cwd: MUTANT_APP, encoding: "utf8", timeout: 900_000, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, PATH: `${path.dirname(process.execPath)};${process.env.PATH || ""}` } });
    out = `${r.stdout || ""}${r.stderr || ""}`;
    code = r.status;                                    // the instrument's own exit code, not a wrapper's
  } finally {
    fs.writeFileSync(MUTANT_TARGET, ORIGINAL);
    if (fs.readFileSync(MUTANT_TARGET, "utf8") !== ORIGINAL) restoreFailed = m.id;
    const mutantDirty = execFileSync("git", ["status", "--porcelain=v1"], { cwd: MUTANT_APP, encoding: "utf8" });
    if (mutantDirty.replace(/^\?\? node_modules\/?\s*$/m, "").trim()) restoreFailed = `${m.id} (disposable worktree dirty)`;
  }

  // Do not require FAIL to be column-zero after the child crosses a Windows process boundary; the matrix
  // owns the row label, and a wrapper may prefix the line without changing which assertion went red.
  const failing = out.split(/\r?\n/).filter((l) => /\bFAIL\b/.test(l));
  const missed = m.owns.filter((re) => !failing.some((l) => re.test(l)));
  const grade =
    code === 0 ? "UNTESTED"                             // the matrix did not notice at all
    : code !== 1 ? "UNMEASURED"                         // crashed / could-not-look — says nothing either way
    : missed.length ? "WRONG-ROW"                       // red, but not the rows this limb owns
    : "PROTECTED";
  rows.push({
    id: m.id, grade,
    detail: grade === "PROTECTED" ? `${failing.length} row(s) red, including all ${m.owns.length} it owns`
      : grade === "UNTESTED" ? "the matrix stayed GREEN — nothing tests this limb"
      : grade === "WRONG-ROW" ? `red, but ${missed.length} owned row(s) stayed green: ${missed.map(String).join(", ")}; observed: ${failing.slice(0, 3).join(" | ") || out.slice(0, 240).replace(/\s+/g, " ")}`
      : `matrix exit ${code}; observed ${failing.length} FAIL row(s): ${failing.slice(0, 3).join(" | ") || out.slice(0, 240).replace(/\s+/g, " ")}`,
  });
}

console.log("\nR-32 / UID 1616 — mutation grading of the persistence matrix\n");
for (const r of rows) {
  const m = MUTANTS.find((x) => x.id === r.id);
  console.log(`  ${r.grade.padEnd(10)} ${r.id.padEnd(24)} ${m ? m.what : ""}`);
  if (r.grade !== "PROTECTED") console.log(`             ${r.detail}`);
}
const protectedCount = rows.filter((r) => r.grade === "PROTECTED").length;
console.log(`\n  ${protectedCount}/${rows.length} passed (PROTECTED)\n`);
if (restoreFailed) {
  console.log(`  *** disposable mutation worktree was not restored after mutant ${restoreFailed}. ***`);
  process.exit(2);
}
if (fs.readFileSync(TARGET, "utf8") !== SOURCE_ORIGINAL) {
  console.log("  *** source server/index.js changed unexpectedly. ***");
  process.exit(2);
}
console.log("  disposable worktree restored byte-identical after every mutant; source worktree was never mutated.");
process.exit(protectedCount === rows.length ? 0 : 1);
