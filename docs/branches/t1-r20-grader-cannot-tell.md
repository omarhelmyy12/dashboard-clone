# R-20 — the grader cannot tell a refusal from a failure to run

**Branch:** `t1/r20-grader-cannot-tell` off `main` @ `3b679f3` (the deployed tip). Docs only — no
`server/`, no `dist/`, no `package.json`.

---

## The finding, in one line

`gateVerdictOn` returned `"refused"` for **any** thrown error, so a gate that could not RUN was
indistinguishable from a gate that REFUSED — and that ambiguity resolved into **REDUNDANT**, "another
check catches this". An instrument that never ran produced a reassuring verdict.

`runHarness`, twelve lines above it, had the same defect with a **worse** payload: `catch { return
"RED" }` reads as "a harness caught the mutation", and `caught` short-circuits the row to
**PROTECTED** — the strongest claim in the vocabulary — from a harness that ran zero assertions.

---

## R-1 — the fix

The gate exits **1** for a refusal and prints a `FAIL` line naming what refused. So:

| gate result | verdict |
|---|---|
| exit 1 **and** a `FAIL` line | `refused` — the only shape a real refusal has |
| any other non-zero | `cannot-run` |
| exit 1 with **no** `FAIL` line | `cannot-run` — a refusal that cannot say what refused is not one |

`cannot-run` reaches the table as **UNMEASURED**, which already fails the run (exit 3), and the reason
travels into the tally so no UNMEASURED row is silent about why.

**The sibling, beyond the brief as written.** `runHarness` got the same treatment, and the fix could not
use the exit code: both harnesses exit 1 for a genuine failure, **and node exits 1 for an uncaught
throw**. So it asks the harness what it did rather than inferring it — both print `N/M passed` as their
last line and only after every case has run. No summary line, no verdict. This exceeds R-1's letter; it
is one function, marked in the source, and revertible on its own. It was included because R-3 exists to
establish which PROTECTED verdicts were real, and certifying that column while knowing it could be
manufactured would have been a quiet narrowing of the round.

---

## R-2 — the self-test, in-tree and run before anything else

Runs first (a broken grader costs seconds, not forty minutes), uses **the same functions the matrix
uses** — a second copy of the rule would be a second model of it — and exits 4 on any mismatch.

| case | grader says | |
|---|---|---|
| a gate that does not exist | `cannot-run: exit 127, not 1` | ok |
| a directory where the gate should be | `cannot-run: exit 126, not 1` | ok |
| a non-script file | `cannot-run: exit 2, not 1` | ok |
| exits non-zero, prints nothing | `cannot-run: exit 7, not 1` | ok |
| exits 1 with no FAIL line | `cannot-run: exit 1, no FAIL line` | ok |
| a syntax error | `cannot-run: exit 2, not 1` | ok |
| **an empty file (RUNS, does nothing)** | `passed` | ok |

| harness-runner case | says | |
|---|---|---|
| a harness file that does not exist | `cannot-run: exit 1, no summary line` | ok |
| a harness with a syntax error | `cannot-run: exit 1, no summary line` | ok |
| a harness that crashes on line 1 | `cannot-run: exit 1, no summary line` | ok |
| **CONTROL — the real harness on the real gate** | `green` | ok |

**The empty file is the honest case.** It RUNS, exits 0, and reads as `passed` → UNTESTED. The fix covers
failures to *run*, not a gate that runs and does nothing. That is the loud direction, so it is a limit
rather than a hole — and the self-test states it instead of implying coverage the fix does not have.

**The control is the case a self-test made only of negatives would miss.** A discriminator that never
matched would turn every row UNMEASURED: loud, but just as wrong, and a table of negatives would call
that a pass.

---

## R-3 — the re-run, and what the anomaly actually cost

Fixed matrix, run to completion:

```
[detect]  PROTECTED 8  REDUNDANT 3  UNTESTED 0  UNMEASURED 1
[matter]  PROTECTED 6  REDUNDANT 4  UNTESTED 1  UNMEASURED 1
          UNTESTED: credential in artifact
FAIL(1) — exit 1
```

| compared against | verdicts changed, of 24 |
|---|---|
| the verdicts **recorded** in `docs/branches/t1-r19-mutation-test.md` | **0** |
| the pre-fix idle run | **0** |
| the busy run that diverged | **4** |

**All eight idle refusals are unchanged** — the no-cost claim, verified rather than asserted. **No row
became UNMEASURED** that was not already.

### The brief's premise, corrected by measurement

R-20 §0 says every PROTECTED verdict from R-15 to R-19 is in doubt. **It is not.** What R-19 *recorded*
was already the idle result — the busy run happened afterwards, during the R-19 deploy, and was
mistaken for the finding by the session that produced it. The cost of the anomaly, in verdicts that were
ever written down, is **zero**. The cost in the moment was real but transient: four verdicts wrong,
including `credential in artifact` reading REDUNDANT instead of UNTESTED, which flipped the exit from 1
to 3 and buried the round's actual finding for the length of one report.

---

## The machine-condition line — asked for, built, and then removed

R-3 asks for the machine's condition in the output so a reader can tell whether a run is comparable, and
calls it cheap. It is cheap. **It does not work, and the number is recorded without a verdict.**

Three measurements, each killing the previous design:

1. One 500ms sample, threshold 15% → called an **idle** machine BUSY.
2. Median of five, threshold 25%, calibrated from "at rest: min 2, median 8, max 22" over one 7.5-second
   window. Minutes later, at rest with nothing running, the same measure read **21–23%**. The window was
   never a property of the machine.
3. Decisive: under a concurrent `npm run build` + `tar` — the shape of load running during the divergent
   matrix — it read **8%, 12%, 13%**. **Lower than several at-rest samples.**

On 16 cores an aggregate percentage does not separate "building and deploying" from "quiet". A label
derived from it would be a verdict with nothing behind it, which is worse than no label. The figure is
still printed, captioned **DATA, NOT A VERDICT**, with both measured ranges beside it.

**What establishes comparability is running the matrix twice and diffing the rows.** That is what found
the divergence, and no cheap proxy replaced it.

---

## Limits, stated

- **`value scan ran at all` remains UNMEASURED in both families.** Its scenario is `() => null`: exercising
  it needs a mutation of the node block composed with the arm mutation — a third family, not built here.
- **PROTECTED is still relative to the families that ran.** Two exist; nothing enumerates the set.
- **UID 1498 is unfixed** — `matter · credential in artifact` is UNTESTED, and that is why the run exits 1.
  R-20 makes the instrument trustworthy; it does not close the hole the instrument found.
- **The self-test is a list**, and a list is a model of how an instrument can fail. It covers seven gate
  shapes and four harness shapes measured to behave as described. It does not enumerate the ways a
  program can fail to run.
- The condition line measures CPU. Even with a working threshold it could never show that nothing else
  touched the repo.

---

## Rules of engagement, observed

- **Instrument exit codes, never wrappers'.** Every result in this document was read from the
  instrument's own output; `HARNESS_EXIT` is recorded beside it and never substituted for it.
- Every patch asserted it applied before its effect was believed — one anchor spanned a line break and
  failed to match on a CRLF file, the assert fired, and nothing was written.
- `node --check` gated on its exit status, not followed by an unconditional `echo`.
- Runs taken with nothing else touching the repo; when a run was contaminated it was discarded, not
  interpreted.
