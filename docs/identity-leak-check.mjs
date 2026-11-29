// Identity-exposure check with its own PER-CHANNEL control.
//
// WHY THIS IS NOT A GREP. Two prior sweeps returned encouraging numbers and were both wrong:
//
//   · An address-shaped regex (`\S+@\S+\.\S+`) reported ZERO on a file that still carried real
//     local-parts, because the previous pass had elided the DOMAIN and left `h.lastname` in place.
//     Eliding the domain is the observed failure mode and an address-shaped check cannot see it.
//   · A hand-written "list of people I think appear here" would have named THREE. The pre-cleanup
//     revision contains EIGHT. A guess-list reports zero, reads as complete, and is wrong by five.
//
// So this file does three things a grep does not:
//
//   1. DERIVES the identity list from git history — `8bd2a3f` and its parent, the pre-cleanup state —
//      never from recall. Whatever was there is what we search for.
//   2. Runs CONTROLS first: it asserts the extractor FINDS those identities in the dirty (historical)
//      state. A detector that has only ever returned zero is indistinguishable from one that cannot
//      find anything. The controls must pass before a zero on the clean tree means anything.
//   3. Sweeps LOCAL-PARTS and their dot-segments separately from full addresses, so a surviving
//      `h.lastname` or a bare `lastname` is caught after the domain is gone.
//
// THE CONTROL IS PER CHANNEL, NOT AN AGGREGATE.  (R-21 / UID 1391)
//   The extractor has three independent channels — full addresses, bare local-parts, dot-segments.
//   The generic-word filter (below) only ever touches locals and segments; `identities.addresses` is
//   never filtered. An earlier control summed all three and asked only "is the total > 0?". That total
//   can never fall below the unfiltered address count, so a filter widened until it swallowed EVERY
//   local-part and segment (16 -> 0, 20 -> 0) still left the address channel firing, the aggregate > 0,
//   and the control green — while the two channels that catch a domain-elided `h.lastname` had gone
//   blind. The control could not detect its own blinding. So each channel must now fire on known-dirty
//   input INDEPENDENTLY; a channel that finds nothing in the dirty state fails the run BY NAME, before
//   the working tree is ever judged. See docs/identity-leak-check.selftest.mjs.
//
// Reserved domains are ALLOWLISTED (`.test`, `.example`, `.invalid`, `example.com`) rather than real
// ones blocklisted. A blocklist is a human-maintained list of things to avoid, which is the pattern this
// project has closed repeatedly: it is silently incomplete the moment someone adds a name to it
// elsewhere. An allowlist fails closed — an unknown domain is treated as real until proven reserved.
//
// Run: node docs/identity-leak-check.mjs
// Exit 0 only if BOTH self-checks passed AND the working-tree count is zero.
// Exit 1 if the working tree carries an identity. Exit 2 if a self-check fails (positive control, any
// per-channel control, or an empty derivation) — a self-check failure means a working-tree zero would
// be meaningless, so the run stops before producing one.

import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
// stderr ignored: a `git show 8bd2a3f:<file>` for a file that postdates 8bd2a3f is EXPECTED to fail and
// is handled by the caller's try/catch — the throw still occurs, only git's noise on stderr is dropped.
const git = (cmd) => execSync(`git ${cmd}`, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["pipe", "pipe", "ignore"] });

// Files the check owns. Docs on the trunk that are deliberate records are NOT swept — the live-data
// change record is where real addresses belong. Scope is source + fixtures + each branch's own doc,
// AND this check and its self-test themselves: a leak detector whose own header carries a real name and
// is never in its own scope is the failure that seeded R-21 (the base file's example was a real surname).
// Files absent at 8bd2a3f contribute nothing to the dirty-state control; the live tree still sweeps them.
// ── R-23 / UID 1520 — THE COMMENT ABOVE SAID "fixtures" AND NO FIXTURE WAS LISTED ───────────────
//
// docs/fixtures/ sat outside scope while the comment two lines up claimed it was covered, and it is
// the highest-scoring directory in a tree-wide sweep. The self-test also writes the base source —
// tokens and all — to docs/.r21-<tag>.tmp.mjs, a path that was neither gitignored nor swept.
//
// SO THE SPEC EXPANDS RATHER THAN ENUMERATES. A trailing "/" sweeps a directory; a "*" globs. A
// fixture added next week is covered without anyone remembering to add it — which a flat list of file
// names cannot promise, and a list nobody updates is exactly how "fixtures are covered" came to be
// written above a scope containing none.
const SCOPE_SPEC = [
  "src/lib/emailVisibility.js",
  "docs/email-visibility-matrix.mjs",
  "docs/branches/t1-r9-small-fixes.md",
  "docs/branches/t1-r21-leak-per-channel.md",
  "docs/identity-leak-check.mjs",
  "docs/identity-leak-check.selftest.mjs",
  // R-24: this round's own artefacts, in scope from the moment they exist. A detector that is not in
  // its own scope is the failure that seeded R-21, and a round that adds files to the tree while
  // exempting them from the sweep repeats it one artefact at a time.
  "docs/r24-scope-integrity-matrix.mjs",
  "docs/branches/t1-r24-prove-it-looked.md",
  // ── R-28 / UID 1580 — EVERY HARNESS IN docs/, BY EXTENSION ────────────────────────────────────
  //
  // Measured: twelve harnesses outside scope carry a real staff identity, in the same shape as the four
  // R-26 cleaned. Listing those twelve would be a list, and this file has been wrong about lists three
  // times. `.mjs` under docs/ IS the property: executable instrument code, as against `.md`, which is a
  // record. A harness added next week is covered without anyone remembering.
  //
  // .md RECORDS STAY OUT, and that is not an oversight. docs/live-data-changes.md is the deliberate
  // place for real addresses — it is the live-data change record — and three branch docs describe
  // onboarding events by name. Sweeping records would demand cleaning the one file whose purpose is to
  // hold them.
  //
  // THE CHECKER IS EXPECTED TO GO RED ON THIS. That is the point: it is now seeing a set it was
  // previously excluded from. Cleaning is a separate pass and needs the identity set confirmed first.
  "docs/*.mjs",
  "docs/fixtures/",       // the DIRECTORY is what is in scope, and it is swept RECURSIVELY (UID 1554)
  "docs/.r21-*.tmp.mjs",  // the self-test's own scratch, if a crashed run ever leaves one behind
];
// ── R-24 / UID 1553 — AN ENTRY THAT CANNOT BE EXPANDED IS AN ERROR, NOT AN EMPTY RESULT ─────────
//
// Both branches used to end `catch { return [] }`. A typo, a moved directory or a permission failure
// therefore produced NO files, NO message and NO failure — and because a scope that resolves to
// nothing finds nothing, the checker printed `RESULT: 0` and exited 0. Measured: renaming
// docs/fixtures/ away made the run go green. The open decision this project holds in code was being
// held by a directory name.
//
// EXIT CODE 2 IS SCOPE INTEGRITY, kept separate from exit 1 (identities found) on purpose: "I could not
// look" and "I looked and found something" need different responses, and a single non-zero code makes
// them the same event to anyone reading a CI line.
//
// A GLOB MATCHING NOTHING IS NOT AN ERROR — docs/.r21-*.tmp.mjs is scratch that is normally absent, so
// zero matches is its healthy state. Its DIRECTORY must still exist. The distinction is deliberate: an
// entry naming a place is checked, an entry naming a pattern is not required to hit.
class ScopeError extends Error {}
const scopeFail = (entry, why) => { throw new ScopeError(`scope entry \`${entry}\` could not be expanded: ${why}`); };

// R-24 / UID 1554 — RECURSIVE. A directory entry sweeps the whole subtree, not one level. The previous
// version read one level and said nothing about it, so a fixture in docs/fixtures/sub/ was invisible in
// exactly the way this file exists to prevent. Recursing is chosen over documenting a depth limit
// because a stated limit is still a hole someone has to remember.
const walkDir = (rel, out = []) => {
  let entries;
  try { entries = fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true }); }
  catch (e) { scopeFail(rel, e.code === "ENOENT" ? "no such directory" : e.message); }
  for (const d of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (d.isDirectory()) walkDir(`${rel}${d.name}/`, out);
    else if (d.isFile()) out.push(`${rel}${d.name}`);
  }
  return out;
};

// ── R-28 / UID 1578 — AN ENTRY THAT EXPANDS TO NOTHING IS AS BLIND AS ONE THAT CANNOT EXPAND ────
//
// R-24 fixed *cannot expand*. This is *expands to nothing*, and it defeated the checker completely:
// move the CONTENTS of docs/fixtures/ one directory over and the directory is still there, so walkDir
// succeeds and returns []. Measured at c7698da — three identity-bearing files still in the repository,
// byte-identical, and the run reported `COVERAGE OK`, `RESULT: 0`, exit 0.
//
// THE COVERAGE ASSERTION CANNOT CATCH THIS, and that is the interesting part. It compares resolved
// against read, and both consistently exclude the moved files: 8 and 8. A conservation check between
// two numbers derived from the same wrong set agrees with itself.
//
// Narrower than it sounds and worse where it lands: a fresh clone cannot reach this state, because git
// does not track empty directories and prunes them, so the checker correctly aborts with "no such
// directory". The exposure is the operator's LOCAL tree — exactly where a pre-commit gate is consulted.
//
// A GLOB IS STILL ALLOWED TO MATCH NOTHING. The distinction is by ENTRY KIND, not by convenience: an
// entry naming a PLACE asserts that files live there; an entry naming a PATTERN does not. The scratch
// glob's healthy state is zero matches, and treating the two the same would either break it or reopen
// this hole.
const expandSpec = (entry) => {
  if (entry.endsWith("/")) {
    const found = walkDir(entry);
    if (!found.length) scopeFail(entry, "the directory exists but contains no files — a scope entry that expands to nothing sweeps nothing");
    return found;
  }
  if (entry.includes("*")) {
    const dir = entry.slice(0, entry.lastIndexOf("/"));
    const base = entry.slice(entry.lastIndexOf("/") + 1);
    const re = new RegExp(`^${base.replace(/[.]/g, "\\.").replace(/\*/g, ".*")}$`);
    let names;
    try { names = fs.readdirSync(path.join(ROOT, dir)); }
    catch (e) { scopeFail(entry, `its directory could not be read (${e.code === "ENOENT" ? "no such directory" : e.message})`); }
    // SHELL SEMANTICS: a leading `*` does not match a dotfile. Without this, `docs/*.mjs` swept the
    // scope-integrity matrix's OWN scratch mutants (`docs/.r24-mutant-N.mjs`), so the resolved count
    // moved with however many happened to exist at that instant — measured, when a count assertion
    // wanted 63 and got 68. A scope that includes the instrument's scratch is a scope that changes
    // while it is being measured. `docs/.r21-*.tmp.mjs` still works: its pattern starts with a dot.
    const dotOk = base.startsWith(".");
    return names.filter((f) => (dotOk || !f.startsWith(".")) && re.test(f)).map((f) => `${dir}/${f}`).sort();
  }
  // An explicit path names a specific file. If it is not there, the scope is wrong — the same failure
  // as a missing directory, and previously it slipped through to a `SKIP (absent)` line during the
  // sweep, which reads as information rather than as the checker being unable to do its job.
  if (!fs.existsSync(path.join(ROOT, entry))) scopeFail(entry, "no such file");
  return [entry];
};

export let SCOPE = [];
export let SCOPE_ERROR = null;
// DEDUPED: the explicit entries for this checker and its self-test are also matched by `docs/*.mjs`.
// Without this, coverage would count and read the same file twice and the totals would double-count —
// the numbers would still agree with each other, which is exactly the failure mode UID 1578 was.
try { SCOPE = [...new Set(SCOPE_SPEC.flatMap(expandSpec))]; }
catch (e) { if (e instanceof ScopeError) SCOPE_ERROR = e.message; else throw e; }

const RESERVED = /(^|\.)(test|example|invalid|localhost)$|(^|\.)example\.(com|org|net)$/i;
const PRE = ["8bd2a3f", "8bd2a3f^"];               // the pre-cleanup revisions the identity list derives from
export const CHANNELS = ["address", "local", "segment"];

// ── GENERIC TOKENS ARE NOT IDENTITIES ────────────────────────────────────────────────────────────
// `you@<realdomain>` is a placeholder, `admin@` is a role, `client` is a common noun. These appear as
// local-parts on real domains in the fixtures, so the derivation picks them up — but a person is what we
// are looking for, and counting role words as people makes ZERO unreachable. An unreachable target is
// worse than a loose one: it invites someone to relax the check rather than clean the file.
//
// This IS a human-maintained list, which is the pattern this project distrusts. Two things bound the
// risk, and the second is what R-21 repaired:
//   Bound 1 — the filter only ever REMOVES tokens (see applyGeneric). A name mistakenly left off it is
//             still caught; the failure direction is a loud false positive, never a silent miss.
//   Bound 2 — the controls run AFTER this filter AND assert PER CHANNEL. A list widened far enough to
//             blind the local or segment channel now drives that channel's dirty-state count to zero,
//             which fails the run by name. (An aggregate control could not do this: addresses are never
//             filtered, so the total stayed positive and the blinding passed unnoticed.)
export const GENERIC = ["you", "name", "email", "user", "admin", "info", "test", "client", "staff", "team",
                        "support", "contact", "sales", "office", "hello", "mail", "portal", "demo"];

// ── 1. DERIVE the identity list from the pre-cleanup revision (raw, before the generic filter) ─────
export function deriveIdentities() {
  const identities = { addresses: new Set(), locals: new Set(), segments: new Set() };
  for (const rev of PRE) {
    let files = [];
    try { files = git(`ls-tree -r --name-only ${rev}`).split("\n").filter((f) => /\.(mjs|js|jsx|md)$/.test(f)); }
    catch { continue; }
    for (const f of files) {
      let body = "";
      try { body = git(`show ${rev}:${f}`); } catch { continue; }
      for (const m of body.matchAll(/([A-Za-z0-9._%+-]+)@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g)) {
        const [full, local, domain] = m;
        if (RESERVED.test(domain)) continue;               // reserved => synthetic, not an identity
        identities.addresses.add(full.toLowerCase());
        identities.locals.add(local.toLowerCase());
        for (const seg of local.toLowerCase().split(/[._-]+/)) if (seg.length > 3) identities.segments.add(seg);
      }
    }
  }
  return identities;
}

// Bound 1: REMOVES generic tokens from the local and segment channels. Never adds; never touches
// addresses. Runs BEFORE the controls (Bound 2).
export function applyGeneric(identities, generic = GENERIC) {
  for (const g of generic) { identities.locals.delete(g); identities.segments.delete(g); }
  return identities;
}

// ── the sweep, applied to any body of text — the SAME function the controls and the real run use ───
export function sweep(body, identities) {
  const hits = { address: 0, local: 0, segment: 0 };
  const lower = body.toLowerCase();
  for (const a of identities.addresses) if (lower.includes(a)) hits.address++;
  // local-part WITHOUT its domain — the failure mode an address-shaped regex misses entirely
  for (const l of identities.locals) {
    const re = new RegExp(`(?<![A-Za-z0-9._%+-])${l.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9._%+-]*@[A-Za-z0-9.-]*\\.(test|example|invalid))`, "i");
    if (re.test(body)) hits.local++;
  }
  for (const s of identities.segments) {
    const re = new RegExp(`(?<![A-Za-z0-9])${s}(?![A-Za-z0-9])`, "i");
    if (re.test(body)) hits.segment++;
  }
  return hits;
}

// ── R-1: per-channel hit sums over the DIRTY historical SCOPE state ────────────────────────────────
export function dirtyChannelSums(identities) {
  const sums = { address: 0, local: 0, segment: 0 };
  const rows = [];
  for (const f of SCOPE) {
    let body = null;
    try { body = git(`show 8bd2a3f:${f}`); } catch { rows.push({ f, hits: null }); continue; }
    const h = sweep(body, identities);
    for (const ch of CHANNELS) sums[ch] += h[ch];
    rows.push({ f, hits: h });
  }
  return { sums, rows };
}

// ── R-1: a channel that found nothing in the dirty state fails, and is named ───────────────────────
export function assertPerChannel(sums) {
  const failed = CHANNELS.filter((ch) => sums[ch] === 0);
  return { ok: failed.length === 0, failed };
}

// ── R-3: positive control — a planted positive built from the derived set, run through the SAME sweep.
// Local and segment are placed with their domains ELIDED — exactly the shape an address regex misses —
// so a blinded local/segment channel shows up here as "recognised nothing". Returns per-channel hit
// counts (never the tokens themselves).
export function positiveControl(identities) {
  const pick = (set) => (set.size ? [...set][0] : null);
  const sample = { address: pick(identities.addresses), local: pick(identities.locals), segment: pick(identities.segments) };
  const absent = CHANNELS.filter((ch) => sample[ch] == null);
  if (absent.length) return { ok: false, blind: absent, hits: null };
  const planted = `positive-control-row ${sample.address}\nbare-local ${sample.local} (domain elided)\nbare-seg ${sample.segment} (domain elided)`;
  const hits = sweep(planted, identities);
  const blind = CHANNELS.filter((ch) => hits[ch] === 0);
  return { ok: blind.length === 0, blind, hits };
}

function main() {
  // ── 0. R-24 / UID 1553 — THE SCOPE MUST RESOLVE BEFORE ANYTHING ELSE IS BELIEVED ────────────────
  // First, because every number below is computed over SCOPE. A run that could not work out what it
  // was supposed to look at has nothing to report, and reporting it anyway is what made a renamed
  // directory produce a clean bill of health.
  if (SCOPE_ERROR) {
    console.log("=== 0. SCOPE ===");
    console.log(`  ABORT (exit 2): ${SCOPE_ERROR}`);
    console.log("         This is NOT a clean tree and NOT a leak. The checker could not establish what");
    console.log("         it was scoped to read, so it did not look. Fix the scope entry and re-run.");
    process.exit(2);
  }
  // ── 1. derive + filter ──────────────────────────────────────────────────────────────────────────
  console.log("=== 1. identity list DERIVED from history (not recalled) ===");
  const identities = applyGeneric(deriveIdentities());   // filter runs BEFORE the controls (Bound 2)
  console.log(`  revisions swept      : ${PRE.join(", ")}`);
  console.log(`  distinct addresses   : ${identities.addresses.size}`);
  console.log(`  distinct local-parts : ${identities.locals.size}`);
  console.log(`  distinct segments    : ${identities.segments.size}   (dot-segments >3 chars)`);
  if (identities.addresses.size === 0) {
    console.log("  ABORT (exit 2): derived nothing — the extractor cannot be trusted to find anything.");
    process.exit(2);
  }

  // ── 2a. SELF-CHECK — positive control (R-3), runs FIRST, before the working tree is touched ──────
  console.log("");
  console.log("=== 2a. POSITIVE CONTROL — does the extractor recognise a planted positive? ===");
  const pc = positiveControl(identities);
  if (pc.hits) console.log(`  planted positive  →  addr=${pc.hits.address} local=${pc.hits.local} seg=${pc.hits.segment}`);
  if (!pc.ok) {
    const why = pc.hits ? `channel(s) recognised nothing: ${pc.blind.join(", ")}`
                        : `derived set empty on channel(s): ${pc.blind.join(", ")}`;
    console.log(`  ABORT (exit 2): POSITIVE CONTROL FAILED — ${why}.`);
    console.log("         The detector does not come back dirty on known-dirty input, so a zero on the");
    console.log("         working tree would be meaningless. Fix the derivation/filter before trusting it.");
    process.exit(2);
  }
  console.log("  POSITIVE CONTROL PASSED — the planted positive comes back dirty on every channel.");

  // ── 2b. SELF-CHECK — per-channel control on the DIRTY historical state (R-1) ─────────────────────
  console.log("");
  console.log("=== 2b. CONTROL — does EACH channel fire in the DIRTY state? (per channel, not aggregate) ===");
  const { sums, rows } = dirtyChannelSums(identities);
  for (const { f, hits } of rows) {
    if (!hits) { console.log(`         ${f.padEnd(44)} absent at 8bd2a3f`); continue; }
    const t = hits.address + hits.local + hits.segment;
    console.log(`  ${t > 0 ? "FOUND " : "      "} ${f.padEnd(44)} addr=${hits.address} local=${hits.local} seg=${hits.segment}`);
  }
  console.log(`  per-channel totals   : addr=${sums.address} local=${sums.local} seg=${sums.segment}`);
  const ac = assertPerChannel(sums);
  if (!ac.ok) {
    console.log(`  ABORT (exit 2): CONTROL FAILED — channel(s) found NOTHING in the dirty state: ${ac.failed.join(", ")}.`);
    console.log("         An aggregate control (total > 0) would have passed on the strength of the other");
    console.log("         channels while these went blind. A working-tree zero for a blind channel is");
    console.log("         meaningless — the filter or the derivation has disabled it.");
    process.exit(2);
  }
  console.log("  CONTROL PASSED — every channel demonstrably fires when identities are present.");

  // ── 3. the actual check, on the working tree ─────────────────────────────────────────────────────
  console.log("");
  console.log("=== 3. WORKING TREE ===");
  let total = 0;
  // R-24 / UID 1555 — COVERAGE IS ASSERTED, NOT ASSUMED. A checker that opens nothing and finds nothing
  // produces output indistinguishable from a clean tree. The list is printed, not just the count: the
  // count catches ZERO, the list catches WRONG.
  const read = [];
  for (const f of SCOPE) {
    const p = path.join(ROOT, f);
    // Was `SKIP (absent)` and a continue — the same silence as the expansion catch, one stage later.
    // Every SCOPE entry has been proven to exist during expansion, so absence here means it went away
    // mid-run, and a checker that cannot read a file it is scoped to has not checked the tree.
    if (!fs.existsSync(p)) {
      console.log(`  ABORT (exit 2): ${f} is in scope but could not be read — it vanished after expansion.`);
      process.exit(2);
    }
    const h = sweep(fs.readFileSync(p, "utf8"), identities);
    read.push(f);
    const t = h.address + h.local + h.segment;
    total += t;
    console.log(`  ${t === 0 ? "clean " : "LEAK  "} ${f.padEnd(44)} addr=${h.address} local=${h.local} seg=${h.segment}`);
  }
  console.log("");
  console.log("=== 4. COVERAGE ===");
  console.log(`  scope resolved to : ${SCOPE.length} file(s) from ${SCOPE_SPEC.length} spec entr(ies)`);
  console.log(`  files actually read: ${read.length}`);
  for (const f of read) console.log(`      read ${f}`);
  // THE FLOOR IS DERIVED, NOT HARDCODED. It is the number of files the scope resolved to — a hardcoded
  // number is a list, and a list is the thing this file keeps being wrong about. Asserted in the same
  // expression as the zero check so neither can pass on an empty set.
  if (read.length === 0 || read.length !== SCOPE.length) {
    console.log(`  ABORT (exit 2): read ${read.length} of ${SCOPE.length} scoped file(s).`);
    console.log("         A checker that opened fewer files than it was scoped to has not checked the");
    console.log("         tree, and its zero means nothing. This is not a leak; it is a blind run.");
    process.exit(2);
  }
  console.log(`  COVERAGE OK — every one of the ${SCOPE.length} scoped file(s) was opened and swept.`);
  console.log("");
  console.log(`RESULT: ${total} identity hits in scope, under per-channel controls that passed.`);
  process.exit(total === 0 ? 0 : 1);
}

// run main() only when invoked directly (realpath-compared so a symlinked/OneDrive path still matches)
const entry = process.argv[1] ? pathToFileURL(fs.realpathSync(process.argv[1])).href : "";
const self = pathToFileURL(fs.realpathSync(fileURLToPath(import.meta.url))).href;
if (entry === self) main();
