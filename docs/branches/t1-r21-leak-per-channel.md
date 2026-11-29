# Branch — R-21: the leak detector's control cannot detect its own blinding (UID 1391)

**Base:** `main` @ `3b679f3` (deployed) — fetched and confirmed (`origin/main` = `3b679f3`).
**Branch:** `t1/r21-leak-per-channel`. One item, and it is a prerequisite for the 15-file identity
sweep (UID 1381).

**Instrument:** `docs/identity-leak-check.mjs` — clean tree **exit 0** (both self-checks passed, 0 hits),
now over a six-file scope that includes the check and its self-test themselves.
**Self-test:** `docs/identity-leak-check.selftest.mjs` — **21/21 PASS, exit 0** (measured, ~72s).
**Frozen lane untouched:** no change to `docs/deploy-gate-*` or `docs/deploy-bundle-gate.sh`.

Runs in parallel with the gate work — different files, no overlap.

---

## 0. What was wrong (measured, not argued)

The detector has three independent channels — full **addresses**, bare **local-parts**, dot-**segments** —
and a human-maintained generic-word filter (`GENERIC`, line 85) so role words like `admin`/`client`/`name`
are not counted as people. The filter deletes only from `locals` and `segments`; **`addresses` is never
filtered** (`applyGeneric`, line 112).

The old control (base `3b679f3`, line 124) asked one question: **`controlTotal === 0`?** — the sum of all
three channels over the dirty historical state. That total can never fall below the *unfiltered address
count*. So a filter widened until it swallowed **every** local-part and segment (16 → 0, 20 → 0) still left
the address channel firing, the aggregate positive, and the control green — while the two channels that
catch a domain-elided `first.last` had gone blind. **The control could not detect its own blinding.**

Reproduced here at `3b679f3` (self-test `base↔branch` section, reading the instrument's **own** exit code):

| tool | derived after blinding | control verdict | exit |
|---|---|---|---|
| **base `3b679f3`, blinded** | `local-parts: 0  segments: 0` | **CONTROL PASSED** | **0** |
| **this branch, blinded** | `local-parts: 0  segments: 0` | **self-check FAILED — local, segment** | **2** |

Same blinding, same input; the base tool believes it passed, this branch stops by name.

---

## R-1 — the control is asserted per channel

`dirtyChannelSums` (line 135) returns the address / local / segment hit **sums** over the dirty `8bd2a3f`
state, and `assertPerChannel` (line 149) fails the run if **any** channel is zero, returning the failing
channel **by name**. A channel that finds nothing in the dirty state stops the run before the working tree
is ever judged (abort at line 209, exit 2).

Proven by blinding each channel in turn (measured):

```
blinding the address channel → failed=[address]
blinding the local   channel → failed=[local]     (aggregate total=30 would still have passed)
blinding the segment channel → failed=[segment]   (aggregate total=28 would still have passed)
```

The failure is **specific** — exactly the blinded channel is named, not "something somewhere went red" —
and each row also shows the aggregate the old control watched was still positive. That gap is the whole
finding: *a control over an aggregate cannot certify its components.*

Normal run is unaffected: the dirty state fires on every channel independently — **addr=12 local=16
seg=18** — so per-channel assertion adds no false failure to a healthy tree.

---

## R-2 — the bound that has to hold

**Bound 1 (the filter only ever removes).** `applyGeneric` (line 112) deletes generic tokens from `locals`
and `segments` and touches nothing else. Measured: `locals 20→16, segments 23→20, addresses unchanged`;
never grows a channel. So a real name mistakenly left off the filter is a **loud false positive, not a
silent miss** — confirmed directly: with the filter **emptied**, the clean working tree reports **18 hits**
(exit-1 shape), because the generic tokens now match common words. The failure direction is safe.

**Bound 2 (downstream of the filter), now per channel.** The filter runs at line 172, *before* both
self-checks (positive control line 185, per-channel control line 207). A list widened far enough to blind
the local or segment channel now drives that channel's dirty-state count to zero and **fails the run by
name** — which an aggregate control structurally could not do, because addresses are never filtered and
kept the total positive. This is what R-1 buys, and it is what makes the human-maintained filter tolerable.

---

## R-3 — a positive control, using the same functions, running first

`positiveControl` (line 158) builds a planted positive **from the derived set at runtime** — one address
intact, one local-part and one segment with their **domains elided** (exactly the shape an address regex
misses) — and runs it through the **same** `sweep` the real run uses. It asserts the detector comes back
dirty on **every** channel; if a channel recognises nothing (or its derived set is empty), the run aborts
by name (line 190, exit 2) **before** the working-tree sweep. Measured on a healthy tree: planted positive
→ `addr=1 local=2 seg=2`, **POSITIVE CONTROL PASSED**.

A detector that has stopped recognising anything turns every tree clean; this row fails first when that
happens, so a clean-tree zero is never reached on a blind instrument.

---

## Bonus finding — the detector was not in its own scope (a real surname sat in its header)

Running the instrument against its **own** deliverables (using its own `sweep` with the real filtered
identity set) flagged `docs/identity-leak-check.mjs` at `local=1 seg=1`. The cause: the file's header used
a **real surname** (inherited verbatim from the base file) as its worked example of the domain-elided
failure mode. The base check never caught it because **the check was not in its own scope** — precisely the
"who watches the watcher" gap this project keeps closing.

Fixed two ways: the example is now a self-evident synthetic placeholder (`lastname`), and `SCOPE` (line 58)
was extended to include this check, its self-test, and this branch doc, so the instrument now sweeps
itself. Re-measured: all three deliverables **0/0/0**. Files that postdate `8bd2a3f` are `absent` in the
dirty-state control (they contribute nothing to it) and `clean` in the working tree.

---

## R-4 — can the detector now certify the 15-file sweep (UID 1381)?

**The 15-file sweep was NOT run this round** (per the brief — those branch documents are another lane's
live work). This is a statement of fitness, not a certification.

Known scope of UID 1381: **85 hits across 15 files, 6 distinct people.**

**Fit, but only as a necessary condition — not a sufficient one.** R-21 makes the instrument trustworthy
about *its own integrity*: it can no longer pass while blind, and it no longer carries a real name itself.
That removes the failure mode that has burned this project repeatedly. It does **not** make the detector
complete, and two structural preconditions remain before a green run on those 15 files would mean anything:

1. **SCOPE must be extended.** `SCOPE` (line 58) lists six files — source, fixtures, branch docs, and this
   check itself — **not** the fifteen. Until those paths are added, the detector does not *look* at UID 1381
   at all. (Deferred deliberately — the files are being written elsewhere.)
2. **The identities must be email-derivable.** The whole identity list is learned only from what appeared
   as a full `email@domain` in `8bd2a3f`/`8bd2a3f^`. Certification is valid **only if the 15 files'
   identities are a subset of that derived set.** I have not verified that all 6 people appear as emails in
   the pre-cleanup history — doing so requires reading the 15 files, which is deferred.

**What it would miss even with SCOPE extended — name the shapes, do not paper over them:**

- **A person never present as an email in the pre-cleanup history.** The derivation is email-keyed; a name
  that only ever appeared as bare text was never learned, so no channel can flag it. This is structural and
  is the largest gap.
- **Short distinguishing segments (≤3 chars).** `seg.length > 3` (line 103) drops 2–3-char segments;
  initials and short given names escape the segment channel. The local channel still catches a full
  local-part if one is present, but a bare short first name alone slips.
- **Non-email PII entirely.** Phone numbers, handles/usernames, employee IDs, postal addresses, and
  free-text full names that match no derived local-part or >3-char segment are outside all three channels.
- **A real local-part written immediately before a reserved domain.** The local channel's negative
  lookahead treats `name@…​.test/.example/.invalid` as synthetic and skips it — an allowlist choice that is
  a deliberate false negative.
- **A real name colliding with a `GENERIC` word.** If one of the 6 people's local-part or segment is also a
  role word, the filter removes it for that file — a miss for that identity there (low probability, named
  for honesty).

**No completeness claim is made.** With SCOPE extended, the detector certifies the *absence of
email-derivable, >3-char, non-generic* identities among the 15 files, having first proven — per run — that
each of its channels can still see. The shapes listed above are outside its reach and need a complementary
check or a human read; the detector must not be represented as catching them.

---

## Proof (measured on this branch; each fails at `3b679f3`, passes here)

`node docs/identity-leak-check.selftest.mjs` → **21 passed, 0 failed, exit 0**. Highlights:

- **Blind each channel in turn → control fails for that channel by name** — `[address]`, `[local]`,
  `[segment]`; and the aggregate the old control watched was still positive (30, 28). *Fails at `3b679f3`:*
  base has no per-channel control and its aggregate does not fail under blinding.
- **The demonstrated blinding case** — base tool blinded → `CONTROL PASSED`, **exit 0**; this branch blinded
  → self-check **FAILED** by name (local & segment), **exit 2**. The blinded tool no longer reports clean.
- **The planted dirty comment** (domains elided, local-parts left, drawn from the derived set): shipped
  `local=2 seg=4` (LEAK), a blinded sweep alone `0/0/0` (the danger), but the per-channel control catches
  the blinding before any clean verdict.
- **Bound 1 intact** — filter emptied → **18** working-tree hits (loud false positive, not a miss).
- **Positive control fires** — planted positive `addr=1 local=2 seg=2`, dirty on every channel; runs first.
- **A clean tree still passes** — 0 hits, **exit 0** (the must-pass control this project has caught two
  false passes with).

The self-test reads each instrument's **own** exit code via `spawnSync().status` — never a wrapper's.
Temporary variant files (`docs/.r21-*.tmp.mjs`) are written under `docs/`, run, and removed in a `finally`;
`git status` is clean of them.

---

## Rules of engagement — compliance

- **Line numbers verified at tip** (grepped from the working file, not recalled).
- **Failing assertion written first, proven to fail at `3b679f3`** — the `base↔branch` section runs the
  base instrument from `git show 3b679f3:…` under the same blinding and shows the defect (exit 0).
- **Instrument's own exit code read**, not a wrapper's (`spawnSync().status`; direct `$?` for the tool).
- **Intended change asserted, not merely "something changed":** RESERVED and both `sweep` regexes are
  byte-identical to base; derived counts (21/16/20) and dirty per-file counts are unchanged — the diff adds
  the per-channel and positive controls, the self-scope, and the surname scrub, and nothing else
  behavioural.
- **No completeness claim.**
- **Identity list derived from history, never recalled** — the derivation (`8bd2a3f`, `8bd2a3f^`) is
  unchanged.
- **No real identities anywhere** — the harness draws positives and the planted comment from the derived
  set at runtime and prints only channel **counts**, channel **names**, and **exit codes**; the instrument
  now sweeps itself, its self-test, and this document, all **0/0/0**. This document contains no address,
  local-part, or segment value.

## Files

| file | change |
|---|---|
| `docs/identity-leak-check.mjs` | per-channel control (`dirtyChannelSums` + `assertPerChannel`) and positive control (`positiveControl`) added; refactored to export its functions; `main()` runs the two self-checks first, then the working-tree sweep. Real surname in the header scrubbed to a synthetic placeholder; `SCOPE` extended to self-guard. Sweep/derivation/RESERVED/GENERIC logic preserved. |
| `docs/identity-leak-check.selftest.mjs` | new — 21 assertions; blinds each channel in memory via the imported functions, and contrasts base vs branch as real subprocesses reading each instrument's own exit code. |
