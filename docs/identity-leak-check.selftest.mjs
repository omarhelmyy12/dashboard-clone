// Self-test for docs/identity-leak-check.mjs  (R-21 / UID 1391)
//
// Proves the leak detector's control can now detect its OWN blinding. Every assertion below is a
// property the shipped tool must hold; the run exits non-zero if any fails.
//
// It imports the SAME functions the real run uses (deriveIdentities / applyGeneric / sweep /
// dirtyChannelSums / assertPerChannel / positiveControl) — not copies — and blinds channels in memory,
// then confirms the per-channel control names the blinded channel specifically. The final section runs
// the real instrument at BOTH the base commit (3b679f3) and this branch's tip as subprocesses under an
// identical, token-free "widen the filter until it swallows every token" blinding, and reads each
// instrument's OWN exit code: the base tool's control cannot tell it was blinded (exit 0, "CONTROL
// PASSED"); this branch's control stops the run by name (exit 2).
//
// NO REAL IDENTITY appears in this file or its output. Positives and the planted comment are drawn from
// the DERIVED set at runtime; only channel COUNTS, channel NAMES, and exit codes are ever printed.
//
// R-23 / UID 1520 — WHAT THE SENTENCE HERE USED TO CLAIM, AND WHY IT WAS FALSE. It read: "the
// subprocess blinding is a source transform (insert `.clear()`), so no token is written anywhere."
// The transform is token-free — it inserts two `.clear()` calls and nothing else. But the FILE IT
// WRITES is a copy of the instrument's source, and that source carries whatever tokens it carries. A
// token was therefore written to disk, at docs/.r21-<tag>.tmp.mjs, on every self-test run, by a
// harness whose header said otherwise. The claim described the transform and was read as describing
// the code.
//
// What the code actually does: the blinding transform introduces no token of its own, and the scratch
// copy it writes reproduces the source verbatim. That path is now BOTH gitignored and inside the
// checker's own SCOPE, so a scratch file left behind by a crashed run is swept like anything else
// rather than being invisible to the instrument whose whole job is to find exactly this.
//
// Derivation walks 115 files × 2 revisions (~24s), so it is done ONCE and cloned; the dirty-state bodies
// are cached too. One call to the real dirtyChannelSums() is kept, to exercise the production path.

import { execSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  ROOT, SCOPE, CHANNELS,
  deriveIdentities, applyGeneric, sweep,
  dirtyChannelSums, assertPerChannel, positiveControl,
} from "./identity-leak-check.mjs";

const git = (cmd) => execSync(`git ${cmd}`, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["pipe", "pipe", "ignore"] });
const INSTRUMENT_REL = "docs/identity-leak-check.mjs";
const BASE = "3b679f3";

let pass = 0, fail = 0;
function check(name, cond, detail = "") {
  cond ? pass++ : fail++;
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
  return !!cond;
}

// ── derive ONCE, then clone per test (Sets are mutable — blinding one must not leak to another) ─────
const RAW = deriveIdentities();
const clone = (i) => ({ addresses: new Set(i.addresses), locals: new Set(i.locals), segments: new Set(i.segments) });
const filtered = () => applyGeneric(clone(RAW));   // identities as the real run uses them
const rawDerived = () => clone(RAW);               // "empty filter" == no generic removal

// cache the dirty historical bodies once; a local per-channel sum that reuses the imported sweep()
const DIRTY = SCOPE.map((f) => { try { return { f, body: git(`show 8bd2a3f:${f}`) }; } catch { return { f, body: null }; } });
function dirtySums(ids) {
  const sums = { address: 0, local: 0, segment: 0 };
  for (const { body } of DIRTY) { if (body == null) continue; const h = sweep(body, ids); for (const c of CHANNELS) sums[c] += h[c]; }
  return sums;
}

// a token-free "widen the filter until it swallows every derived token" transform, applied to source
const blindSource = (src) =>
  src.replace(/(identities\.segments\.delete\(g\);\s*\})/, "$1\n  identities.locals.clear(); identities.segments.clear();");

const tmpFiles = [];
function writeTmp(tag, src) {
  const rel = `docs/.r21-${tag}.tmp.mjs`;
  fs.writeFileSync(path.join(ROOT, rel), src);
  tmpFiles.push(path.join(ROOT, rel));
  return rel;
}
function runInstrument(rel) {
  const r = spawnSync("node", [rel], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, out: (r.stdout || "") + (r.stderr || "") };
}
function cleanup() {
  for (const abs of tmpFiles) { try { fs.unlinkSync(abs); } catch {} }
  try {
    for (const f of fs.readdirSync(path.join(ROOT, "docs")))
      if (/^\.r21-.*\.tmp\.mjs$/.test(f)) { try { fs.unlinkSync(path.join(ROOT, "docs", f)); } catch {} }
  } catch {}
}

try {
  console.log("=== R-21 self-test: the control must detect its own blinding ===\n");

  // ── R-3: positive control comes back dirty on every channel, via the same sweep ─────────────────
  console.log("R-3  positive control (planted positive → dirty on every channel)");
  {
    const pc = positiveControl(filtered());
    check("positive control recognises a planted positive on every channel",
      pc.ok && pc.hits && CHANNELS.every((c) => pc.hits[c] > 0),
      pc.hits ? `addr=${pc.hits.address} local=${pc.hits.local} seg=${pc.hits.segment}` : "no hits");
  }

  // ── R-1: each channel fires on the real dirty historical state (via the PRODUCTION function) ────
  console.log("\nR-1  per-channel control fires on the dirty historical state (production dirtyChannelSums)");
  {
    const { sums } = dirtyChannelSums(filtered());
    check("every channel fires in the dirty state (address & local & segment all > 0)",
      assertPerChannel(sums).ok && sums.address > 0 && sums.local > 0 && sums.segment > 0,
      `addr=${sums.address} local=${sums.local} seg=${sums.segment}`);
  }

  // ── R-1: blind each channel IN TURN — the control must fail for THAT channel specifically ───────
  console.log("\nR-1  blind each channel in turn → control fails for that channel BY NAME");
  for (const ch of CHANNELS) {
    const ids = filtered();
    ({ address: () => ids.addresses, local: () => ids.locals, segment: () => ids.segments })[ch]().clear();
    const sums = dirtySums(ids);
    const r = assertPerChannel(sums);
    check(`blinding the ${ch} channel fails the control, naming exactly "${ch}"`,
      !r.ok && r.failed.length === 1 && r.failed[0] === ch, `failed=[${r.failed.join(",")}]`);
    if (ch !== "address") {
      check(`  …and an aggregate (total>0) control would still have PASSED under that blinding`,
        sums.address + sums.local + sums.segment > 0, `total=${sums.address + sums.local + sums.segment}`);
    }
  }

  // ── R-1 / R-2: the real attack — widen GENERIC until it swallows every local & segment ──────────
  console.log("\nR-1/R-2  filter widened to swallow every token → local+segment blinded, aggregate still >0");
  {
    const wide = [...RAW.locals, ...RAW.segments];             // every derived local & segment
    const ids = applyGeneric(clone(RAW), wide);
    check("widening the filter empties the local & segment channels (16→0, 20→0)",
      ids.locals.size === 0 && ids.segments.size === 0, `locals=${ids.locals.size} segments=${ids.segments.size}`);
    const sums = dirtySums(ids);
    const r = assertPerChannel(sums);
    check("per-channel control names both blinded channels: local & segment",
      !r.ok && r.failed.includes("local") && r.failed.includes("segment") && !r.failed.includes("address"),
      `failed=[${r.failed.join(",")}]`);
    check("the OLD aggregate control (total>0) would STILL have passed — the exact gap R-21 closes",
      sums.address > 0 && sums.address + sums.local + sums.segment > 0,
      `addr=${sums.address} local=${sums.local} seg=${sums.segment}`);
  }

  // ── R-2 Bound 1: the filter only ever REMOVES tokens, and never touches addresses ───────────────
  console.log("\nR-2  Bound 1 — the filter only removes tokens (a missed name is a false positive, not a miss)");
  {
    const before = rawDerived();
    const after = applyGeneric(clone(RAW));
    check("filter never grows a channel; addresses untouched; locals shrink",
      after.addresses.size === before.addresses.size &&
      after.locals.size <= before.locals.size && after.segments.size <= before.segments.size &&
      after.locals.size < before.locals.size,
      `locals ${before.locals.size}→${after.locals.size}, segments ${before.segments.size}→${after.segments.size}`);
  }

  // ── R-2 Bound 1 (loud direction): emptying the filter turns generic words into working-tree hits ─
  console.log("\nR-2  Bound 1 — emptying the filter gives a LOUD working-tree failure, never a silent miss");
  {
    const raw = rawDerived();
    let t = 0;
    for (const f of SCOPE) {
      const p = path.join(ROOT, f);
      if (!fs.existsSync(p)) continue;
      const h = sweep(fs.readFileSync(p, "utf8"), raw);
      t += h.address + h.local + h.segment;
    }
    check("empty filter → the clean tree now reports hits (exit-1 shape), a false positive not a miss",
      t > 0, `${t} working-tree hits with the filter emptied`);
  }

  // ── must-pass control: a clean tree reports zero on every channel ───────────────────────────────
  console.log("\nmust-pass  a clean working tree still reports zero on every channel");
  {
    const ids = filtered();
    let t = 0;
    for (const f of SCOPE) {
      const p = path.join(ROOT, f);
      if (!fs.existsSync(p)) continue;
      const h = sweep(fs.readFileSync(p, "utf8"), ids);
      t += h.address + h.local + h.segment;
    }
    // R-23 / UID 1520: this row goes RED on this branch, and that is the round working rather than
    // breaking. Widening SCOPE to docs/fixtures/ made findings visible that were previously outside the
    // instrument's reach. Cleaning them is UID 1381 and needs an operator decision, so the brief said
    // report and do not clean — which means this assertion must stay red and SAY WHY, rather than be
    // relaxed to keep a suite green. A green here would mean the fixtures went back out of scope.
    // R-28 / UID 1580: the reason this row is red CHANGED, and a stale reason is worse than none — it
    // sends the reader to docs/fixtures/, which R-26 and R-27 cleaned. The hits are now in the harnesses
    // that R-28 brought into scope, reported and deliberately not cleaned.
    const pending = t === 0 ? "" : "  <-- UID 1580: harnesses newly in scope, reported not cleaned (docs/fixtures/ is clean since R-26/R-27)";
    check("clean working tree total is zero", t === 0, `${t} hits${pending}`);
  }

  // ── the demonstrated case: a planted dirty comment (domains elided, local-parts left) ───────────
  console.log("\ndemo  planted dirty comment (domains elided, locals left): shipped catches it, blinded would not");
  {
    const ids = filtered();
    const locals = [...ids.locals].slice(0, 2);
    const segs = [...ids.segments].filter((s) => !locals.some((l) => l.includes(s))).slice(0, 2);
    const planted = `// TODO(${locals[0]}): ask ${locals[1]} about the ${segs[0]} / ${segs[1]} rollout`;
    const shipped = sweep(planted, ids);
    check("shipped tool flags the planted comment (local>0 AND seg>0)",
      shipped.local > 0 && shipped.segment > 0, `addr=${shipped.address} local=${shipped.local} seg=${shipped.segment}`);
    const blindIds = filtered(); blindIds.locals.clear(); blindIds.segments.clear();
    const blindHits = sweep(planted, blindIds);
    check("a blinded sweep ALONE would call the same comment clean (0/0/0) — the danger",
      blindHits.address === 0 && blindHits.local === 0 && blindHits.segment === 0,
      `addr=${blindHits.address} local=${blindHits.local} seg=${blindHits.segment}`);
    check("but the per-channel control catches the blinding before any clean verdict is reached",
      !assertPerChannel(dirtySums(blindIds)).ok);
  }

  // ── base-vs-branch, reading each instrument's OWN exit code (fails at 3b679f3, passes here) ──────
  console.log("\nbase↔branch  same blinding, real subprocess, each instrument's own exit code");
  {
    const baseSrc = git(`show ${BASE}:${INSTRUMENT_REL}`);
    const branchSrc = fs.readFileSync(path.join(ROOT, INSTRUMENT_REL), "utf8");
    const baseBlindSrc = blindSource(baseSrc);
    const branchBlindSrc = blindSource(branchSrc);
    check("blinding transform actually applied to the base source (not inert)", baseBlindSrc !== baseSrc);
    check("blinding transform actually applied to the branch source (not inert)", branchBlindSrc !== branchSrc);

    const baseBlind = runInstrument(writeTmp("base-blind", baseBlindSrc));
    const branchBlind = runInstrument(writeTmp("branch-blind", branchBlindSrc));

    // the DEFECT at 3b679f3: both derived channels emptied, yet the control says PASSED and exits 0
    check("base tool, blinded: derives 0 local-parts and 0 segments",
      /local-parts\s*:\s*0\b/.test(baseBlind.out) && /segments\s*:\s*0\b/.test(baseBlind.out));
    check("base tool, blinded: control CANNOT tell — reports CONTROL PASSED and exits 0 (the defect)",
      /CONTROL PASSED/.test(baseBlind.out) && baseBlind.status === 0, `exit=${baseBlind.status}`);

    // the FIX on this branch: the same blinding stops the run, by name, exit 2
    check("branch tool, blinded: a self-check FAILS by name (local & segment) — exit 2 (the fix)",
      branchBlind.status === 2 && /FAILED/.test(branchBlind.out) &&
      /local/.test(branchBlind.out) && /segment/.test(branchBlind.out), `exit=${branchBlind.status}`);
  }

  console.log(`\n=== ${fail === 0 ? "ALL PASS" : "FAILURES"} : ${pass} passed, ${fail} failed ===`);
} finally {
  cleanup();
}
process.exit(fail === 0 ? 0 : 1);
