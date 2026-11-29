# Branch — R-19: mutation-test the gate (UID 1485)

**Base:** `main` @ `1d95a56` (deployed) — fetched and confirmed.
**Branch:** `t1/r19-mutation-test`. One item, and it tests the tests rather than the gate.

**Harnesses:** `deploy-gate-values.mjs` **96/96** · `deploy-gate-shapes.mjs` **68/68** ·
`deploy-gate-mutation.mjs` **UNTESTED 0**.

**Updated (R-19c, `fee2948`):** the matrix now runs two mutation families and the count above is the
`detect` family only. The `matter` family reports `credential in artifact` **UNTESTED** — a real hole at
`deploy-bundle-gate.sh:200`, exit 1. See **R-19c** at the end.

---

## R-1 — my own count: **12 checks, not nine**

Enumerated from the gate source rather than taken from the report, because a count taken from a report is
the shape this project keeps closing.

`docs/deploy-gate-mutation.mjs` neuters each in turn — makes it unconditionally pass — writes the result
to a **scratch copy** under `docs/`, and points both harnesses at it via `T1_GATE`. **The override lives
in the tests. The shipped script gets no switch** — a run-time mutation flag inside the gate is exactly
what became UID 1449.

**Every mutation asserts it applied** before its result is believed, and that mattered immediately: the
anomaly-policy anchor spanned two lines in the gate, the mutation silently did nothing, and the harness
reported `did not apply` instead of a green row. Without that assertion it would have been filed as
protected on a mutation that never happened.

---

## Three columns, not two — and this is a correction to the brief

The brief asked for *"a red row for every check"*. That conflates two facts, and the difference decides
whether anything needs writing:

| | |
|---|---|
| **PROTECTED** | a harness goes red when the check is neutered |
| **REDUNDANT** | no harness notices, but **the gate still refuses the scenario the check exists for**, because another check catches it |
| **UNTESTED** | no harness notices **and** the gate now passes the scenario — a real hole |

Measured, not reasoned: with the `.env`-read check neutered a **missing `.env` is still refused**, by
`the R<n>_ check ran at all`, because `PROBE_TOTAL` is empty. Writing a test for that would have produced
a row that passed on the day it was written and proved nothing — while the express control sat untested
next to it.

### The measurement, before this round's work

```
PROTECTED  4  anomaly policy, credential in artifact, dist/ exists, R<n>_ watched vars
REDUNDANT  2  .env NOT FOUND, .env UNREADABLE
UNTESTED   4  express control, env key NAMES in dist/, development artifacts, probe routes in dist/
UNMEASURED 2  dotenv resolvable, value scan ran at all
```

**The genuine number was 4** — not the 8 my first binary run reported, and not the 6 in the brief.

**The anomaly policy is PROTECTED — under the `detect` family.** ← **CORRECTED (R-19b, UID 1493).**

The original sentence here read *"contrary to 'untested the day it shipped'. It only looked untested while
my anchor was broken."* **That explanation was wrong, and it was wrong in my favour**, which is the part
worth noticing.

Two separate things were conflated. My *first* run did have a broken anchor, and the applied-assertion
caught it. But that is not why the **R-18 sweep** reached a different verdict. **Their anchor applied** —
their sweep carried a `cmp` guard and it did not fire. **Their mutation was weaker.**

Mine stopped the check **detecting**; theirs stopped it **mattering** — and only the first changes the
output the harness rows assert on. So both numbers were right about different questions, and I attributed
their result to an error on their side when the difference was in the mutation, not the anchor.

**The residual neither side named:** the weaker neutering is caught by nothing, at either end. That is
what R-19b's second family exists to make visible, and it is why `PROTECTED` is now reported as
protected-under-family rather than as a bare word.

**Two are UNMEASURED and marked so rather than guessed.** `dotenv resolvable` needs a gate copy outside
any tree carrying `node_modules`; `value scan ran at all` needs the node block to emit garbage, which is a
second mutation rather than a scenario. Neither is "fine" and neither is "hole".

---

## R-2 — four red rows, each demonstrated red

The express control first, because it is the one that had looked like coverage through four rounds: its
entire job is to prove the scan reached the tree, so **every zero beneath it is vacuous if it is wrong**,
and nothing could show it to fail. A control with no control.

Each row drives a tree the check exists to refuse and asserts the gate refuses it **and names the check** —
not merely a non-zero exit, which has been mistaken for a refusal twice here.

**After the rows: `UNTESTED 0`, `PROTECTED 8`.** Each of the four goes red under its own neutering and
green otherwise — demonstrated by re-running the mutation matrix, not asserted.

---

## R-3 — the automatic mode, and the limit I am stating instead

**Not achievable as written, and here is the specific reason rather than a shrug.**

Neutering a check automatically requires knowing **where that check lives** in the script — the mutation
harness holds twelve string anchors, one per check. **That table is itself the enumeration this round
exists to avoid keeping.** A check added tomorrow joins the gate without joining the anchor list, and the
matrix would report eleven-of-eleven protected while the twelfth sits untested. The list moved from the
gate to its tester; it did not go away.

**What it would take**, concretely:

1. Every check emitting a stable identifier — `ok`/`bad`/`skip` taking a check-id argument — so the gate
   *declares* its checks instead of the tester inferring them.
2. The mutation harness enumerating those ids from a dry run, not from a hardcoded list.
3. Neutering keyed to the id, which needs each check to be a **function** rather than an inline
   conditional, so it can be replaced wholesale.

That is a restructuring of the gate, not an addition to the harness, and it is the same "make the scheme
ask rather than remember" move as UID 1450 — at a scale that wants its own round.

**Until then the honest position is:** the matrix protects the twelve checks it knows about, and a
thirteenth added without an anchor is invisible to it. That limit is stated here rather than presented as
a completed acceptance criterion.

### And the limit demonstrated itself, inside this round

The UID 1486 fix below changed the gate's message from `a dist/ exists to check` to
`a dist/ with files exists to check`. **That silently invalidated the `dist/ exists` mutation anchor**,
and the next matrix run moved that check from PROTECTED to `UNMEASURED (mutation did not apply)`.

One edit to the gate, in the same round, broke its own tester — and **nothing but the applied-assertion
stood between that and a false PROTECTED.** This is not a hypothetical about a thirteenth check added
next year; it happened here, to a check that already had an anchor, because the anchor is a second model
of the gate and models drift toward whatever their author last remembered.

The anchor is realigned and the comment beside it says why. But the episode is the argument for R-3's
restructuring far better than the reasoning above it: **the anchor table is the enumeration this round
exists to avoid, and it has already gone stale once.**

---

## R-4a — UID 1486, empty `dist/`

The check tested `-d "$TREE/dist"`, so an **empty** `dist/` read as checked-and-clean: the directory
existed, the greps found nothing in it, and every row said PASS. It now tests for a **file**. R-18 closed
the missing-`dist/` case and stopped one step short — *"the folder is there"* and *"there is something to
scan"* are different facts, and only the second is evidence.

Measured: an empty `dist/` now produces `FAIL a dist/ with files exists to check` and `BUNDLE GATE: FAIL`.

## R-4b — UID 1484, bounded with the bound asserted

**The gate cannot ask esbuild where it runs**: esbuild is not a production dependency, so
`npm ci --omit=dev` leaves it absent from the deployed tree. "Ask X" is unavailable at the point of use.

So the bound is asserted **in the harness**, which runs from the repo where the config exists and esbuild
does — the honest version of asking X when X cannot be asked. Three rows: the project overrides no
charset, Vite's own default reads `utf8` from Vite's source, and the ascii gap is demonstrated real so the
bound is measured rather than assumed.

**Widening `emittedForm` with a `\uXXXX` variant was rejected: that is a longer model, not fewer models.**

---

## The R-18 prediction — confirmed, then closed

`recoverFrom()` parsed a literal out of emitted code with a regex: a model of the bundler's **quoting**,
exactly as `emittedForm` is of its **escaping**.

| value contains | esbuild emits | regex | eval |
|---|---|---|---|
| backslash only | double-quoted | OK | OK |
| a double quote | **single**-quoted | wrong | OK |
| double quote + backslash | **single**-quoted | wrong | OK |
| both quote kinds | **template literal** | wrong | OK |
| a newline | **template literal** | wrong | OK |
| non-ASCII | double-quoted | OK | OK |

**3/7 → 7/7.** Replaced by evaluating the emitted module, which asks the JS engine — the same move as
asking dotenv what it loaded and esbuild what it emitted, and it needed no machinery the harness could not
carry, so no limit was required.

**It executes the code**, and that is only acceptable because of what the code is: the harness evaluates
bytes **it generated itself** from its own sentinel. Pointing this at a real artifact would execute the
artifact, which is a different and much worse function — written into the comment beside it.

The failure direction was the safe one throughout: the regex version went **red**, not green. Fixture
fragility, not a hole — but it looked like coverage.

---

## Stated as limits

- **`UNTESTED 0` is over the twelve checks the matrix knows about.** A thirteenth added without an anchor
  is invisible to it — see R-3.
- **Two checks remain UNMEASURED**, not clean: `dotenv resolvable` and `value scan ran at all` have no
  constructible scenario in this harness.
- The charset claim is bounded to `utf8`, with the bound asserted rather than assumed.

---

## R-19c — the `matter` column was never real until `fee2948`, and why

R-19b shipped the `matter` family with its column marked untrusted: it reported **12/12 PROTECTED,
uniformly** — the shape of a family in which nothing can fail, indistinguishable from one that tests
nothing. The instinct that this was wrong was right. The attributed cause — *"the harnesses react to the
injected function"* — was not. **Three defects, each confirmed on the bytes rather than the rendering, and
a guard that believed all three.**

### 3a — Acceptance 3 is met: the finding made visible, not described

`credential in artifact` is **PROTECTED under `detect`** and **UNTESTED under `matter`.** Same check, same
harnesses, same commit — two verdicts, on the most important check in the gate.

| check | detect | matter |
|---|---|---|
| express control | PROTECTED | PROTECTED |
| anomaly policy | PROTECTED | REDUNDANT |
| dotenv resolvable | REDUNDANT | REDUNDANT |
| .env NOT FOUND | REDUNDANT | REDUNDANT |
| .env UNREADABLE | REDUNDANT | REDUNDANT |
| **credential in artifact** | **PROTECTED** | **UNTESTED** |
| value scan ran at all | UNMEASURED | UNMEASURED |
| env key NAMES in dist/ | PROTECTED | PROTECTED |
| dist/ exists | PROTECTED | PROTECTED |
| development artifacts | PROTECTED | PROTECTED |
| R\<n\>_ watched vars | PROTECTED | PROTECTED |
| probe routes absent from dist/ | PROTECTED | PROTECTED |

`detect` PROTECTED 8 · REDUNDANT 3 · UNTESTED 0 · UNMEASURED 1 — `matter` PROTECTED 6 · REDUNDANT 4 ·
**UNTESTED 1** · UNMEASURED 1 → **exit 1**, correctly.

Why they differ: `detect` neuters the credential check by making it **pass** — a harness's *refused iff
loaded* row then sees a leak go green and fires. `matter` leaves the check firing but makes its `FAIL`
never reach the exit status (the UID 1476 shape). The neuter lands on the **raw-value arm**
(`deploy-bundle-gate.sh:200`); the **bundler-escaped arm** (`:202`) still calls `bad`. The harnesses' leak
scenarios exercise the escaped arm, so they still refuse and stay green — **nothing tests that the raw
arm's `FAIL` reaches the exit.** Measured directly: the gate then passes a tree carrying a plaintext
secret (exit 0). That is the hole.

**Reached independently from two directions.** The `matter` family arrives at `:200` by mutation; a
nine-line `indexOf`/`replace` sweep arrives from the other side and generalises across all fifteen
`bad`-arms. Both land on `:200`.

### 3b — the three defects, and what each actually did

1. **U+0008** (backspace) sat inside the swap regex — `/<BS>bad "/`, not `/bad "/`. It matched nothing, so
   the `bad`→`badnf` neuter **silently no-opped on every `matter` row.** The twin still injected, so the
   file changed and the old guard believed it: each row ran the **inert control**, labelled as the
   neutered mutant.
2. **A trailing `\` on `BADNF`** (a stray empty array element made `join` append one backslash) turned the
   twin into a line continuation that swallowed the function after it — `}skip()`. **Every `matter` mutant
   was a script that does not parse** (`bash: unexpected end of file`). The R-19b claim that *"the mutant
   IS well-formed and passes a clean tree, verified directly"* was false; `bash -n` refutes it. The
   uniform RED was bash choking on a syntax error, not a check being protected.
3. **A NUL (U+0000)** at `:203` — the `matter` fallback rendered as `|| " "` but was `|| "<NUL>"`. Dead
   code today (all twelve rows have anchors), but its effect on **reading** is worse than invisible:
   `grep -n` over the file returns `Binary file … matches` and **zero lines** (verified on `acd4797`'s
   copy; `grep -a` shows the lines). Every plain `grep` over this file silently returned nothing — which
   explains rounds of missed reading better than rendering does.

> **Twelve rows reported PROTECTED on a broken script that neutered nothing.**

### 3c — why the earlier hand-rebuilt mutants came back green

They were reconstructed with a **correct** regex and `BADNF` — a different artifact than the matrix
generated. So the isolated runs measured a valid mutant while the matrix ran a broken one. **The instinct
that 12/12 was wrong was right; the attributed cause was not** — it was never the harnesses reacting to the
injected function.

### 3d — provenance, stated plainly

**R-19c was never lost.** It sat uncommitted in the working tree for the whole of the audit that could not
find it, and was reported as never written because **`git log` was checked rather than `git status`.**
`git log` answers what was *committed*; `git status` answers what *exists*. The first question was asked
and a conclusion drawn about the second. The evidence was already in hand: the commit was **52/16**, not
the one-liner its message described, and the discrepancy was not chased.

`fee2948` **is R-19c in full** — all five changes below. Its own message names only the first and states
*"checking whether an R-19c existed. It does not."* The message is corrected in a **follow-up commit, not
an amend**: the understatement stays in the record, because it is the thing that let a full round read as
missing.

1. the `BADNF` trailing-backslash fix (the only one its message names)
2. U+0008 removed from the swap regex
3. NUL removed from the `:203` fallback (now a visible sentinel)
4. `parses()` — `bash -n` on every mutant before any harness
5. `notApplied()` — the intended-edit assertion; for `matter`, the anchor must be **gone**, not merely
   *something* changed

### 3e — the instrument decision (recommendation, not this round)

All three defects came from **building shell text by concatenation**; the same class was hit four more
times in one session in Python-to-JS escaping alone. The nine-line `indexOf`/`replace` sweep reproduced
the finding *and* generalised it across all fifteen arms in one run. **Recommendation: keep mutation
testing, drop the twin-injection machinery.** That restructuring is **UID 1504 and its own round** — not
done here. **The guards stay either way, and either alone would have caught all twelve:**

- `bash -n` on every mutant **before** any harness;
- an **intended-edit** assertion, never *"something changed"*.

### Established, and not to be redone

- The hole at `:200` is real, reproduced twice by two instruments from two directions.
- Across the fifteen arms, eight are invisible to both harnesses — **but for seven a sibling still
  refuses.** `:200` is the only actual hole.
- The arm **works today.** Untested, not broken.
- Both hypotheses R-19b marked *ruled out* are reopened and **refuted**, with a twin that parses, rebuilt
  from the committed generator.
- **No fourth invisible character** — both files were swept code point by code point as stored in git.
