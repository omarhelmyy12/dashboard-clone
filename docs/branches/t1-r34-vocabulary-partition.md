# T1 R-34 — the vocabulary partition, Phase 2: `planned` is an axis

Branch `t1/r34-vocabulary-partition`, base `main` @ `d0a6854`. Subject:
`docs/r30-vocabulary-partition.mjs`, predicate `health()`.

| instrument | result | what it grades |
| --- | --- | --- |
| `docs/r30-vocabulary-partition.mjs` | **34/34** (was 18/18) | the partition itself, on both stores |
| `docs/r34-partition-mutation.mjs` | **22/22 killed, 1 control held** | whether those 34 rows test anything |
| `docs/r34-vacuous-row-sweep.mjs` | **7/7** | whether any row compares an expression against itself |
| `docs/r30-blind-region-mutation.mjs` | **7/7** | unchanged; its 5 planted regions still reproduce |

> **R-34b (this commit)** — audit found two rows that could not fail. Both fixed, both now graded, and
> a **third of the same class** found by following the audit's reasoning into the ungraded set. See
> *Three rows that could not fail* below. No headline claim moved: full-output diff against `2237922`
> is **exactly three lines**, all of them the fixed rows' own labels.

---

## The finding, first

The mutation loop planted its phantom capability into **four** sets — `declared`, `offered`, `read`,
`held` — and **never into `plannedSet`**. It passed `planned: sets.planned` through unmutated, so
every one of its 16 rows was graded with `planned=false`.

`planned` is not decoration: it is the right-hand arm of the health rule's second conjunct. Making it
an axis gives a 32-region space, of which **23 are reachable** — and **8 of those 23 had never been
graded at all**, because all 8 require `planned=true`.

Among the 8 is the region where the live split actually happens:

```
DEFECT DO-H-  completeOwnTask
ok     DO-HP  customizeKpis      planned
ok     DO-HP  useEmailActions    planned
```

Three real capabilities, the same `D,O,¬R,H` coordinates, **opposite verdicts**, splitting on
`planned` alone. The `DO-HP` half was ungradeable by the shipped loop. This is
[[an-unreachable-guard-reads-as-tested]] one level up: not a branch that could not be reached, but a
whole *slice of the space* that could not be reached, in an instrument whose entire claim is that it
is exhaustive by construction.

The blind-region count moves with it: the three directional loops are blind to **9** regions, not 5.

## Why it was missed: a stated rule that drifted

Line 21 of the harness read:

> `healthy  <=>  D  and  (O or grantable)  and  (R or planned)`

The code implements `D ∧ O ∧ (R ∨ planned)`. The `grantable` arm was removed at `:139-144` — with a
good reason, recorded in the comment right there — and **line 21 was never updated**. A later round
read line 21, concluded the predicate had six inputs, and designed against a rule the code had not
implemented for some time.

Worth recording: `t1-r30-deny-by-default.md:186` stated the rule **correctly**. The prose document and
the code comment disagreed, and the code comment is the one the next reader believed. Proximity beat
correctness.

So the structural fix is not "update line 21". It is: **state the rule once, as code**, and assert the
implementation against it.

```js
const SPEC = (r) => Boolean(r.D && r.O && (r.R || r.P));
```

`SPEC` takes region bits only — no sets, no names — so it cannot re-derive itself from the expression
`health()` uses. Every reachable region asserts `health() === SPEC(bits)`. A future drift fails a row
instead of misleading a reader. (Mutant M2 restores line 21's arm into `SPEC` and the suite dies.)

## Reachability is computed, not listed

The old loop called a region occupiable with `D || O || R || H` — one expression, one mechanism. With
`P` in the space there are two, and a hand-kept list of impossible regions is the same "list of regions
someone thought of" this file exists to replace. So each mechanism is stated as an invariant, and a
region is reachable **iff** planting the phantom to its coordinates leaves every invariant intact:

| invariant | mechanism | refuses |
| --- | --- | --- |
| `planned-implies-offered` | `plannedSet` is a **filter** of the very `CAPABILITY_OPTIONS` array `offered` is a **map** of, so a planned name is an offered name by construction | 8 regions |
| `in-the-universe` | the universe is `D ∪ O ∪ R ∪ H`; a name in none of the four is never examined | 2 regions |

They overlap on exactly `----P`, so the union is **9**, not 10 — which is why those rows assert region
*keys* rather than counts. Two count-only rows would have read as consistent either way.

Both invariants are asserted to hold **on the real sets** before anything is derived from them: an
invariant that is false of the real data would declare regions unreachable that the vocabulary already
occupies. And `plannedSet` is asserted **non-empty** first — an empty one satisfies
`planned-implies-offered` vacuously and would prove the 8 planned regions unreachable *for the wrong
reason*, reproducing the exact blindness this round is fixing (mutant M8).

## The 23 reachable regions, graded

Every reachable region is mutation-tested with a capability really planted in it, and each row asserts
the **applied** result — not "the loop visited 23 regions" but "the shipped predicate returned the
stated rule's answer in all 23" ([[mutation-beats-a-base-run]]).

The 8 newly-graded regions split 4 permitted / 4 defect — asserted, so grading them is visibly not a
formality. `DO--P` and `DO-HP` are permitted; `-O--P`, `-O-HP`, `-OR-P`, `-ORHP` are defects the legacy
loops also miss.

## Decision 2: a wrong answer becomes a loud stop

`GRANTABLE_CAPABILITIES` stays a **pinned arm, not a sixth axis** — the pin is a fact about data
(`resetPassword` happens to be in `CAPABILITY_OPTIONS`), not about structure. If that ever stops being
true, `health()`'s `¬O` reason — *"no control exists to grant or revoke it"* — becomes **factually
false**: grantables are granted through the per-member control in Org & Teams.

So `health()` now **throws** on grantable-and-unoffered, and the run exits non-zero having printed no
verdict at all. Not a permissive branch — the opposite of the one removed at `:139-144`.

Checked against [[refusing-is-not-the-safe-direction]]: nothing here persists state, and the stop is
registered as a `process.on("uncaughtException")` handler **before** any measurement runs, so there is
no window where the throw escapes as a bare stack trace or where a caller reading only the exit code
could mistake it for a pass.

It is exercised, because an unexercised refusing branch is no better evidenced than an unexercised
permissive one. Mutant **M6** removes `resetPassword` from `CAPABILITY_OPTIONS` for real and confirms
the stop fires with **zero verdict rows printed first**; two positive controls confirm the stop is
conditional rather than blanket.

### The grader cried wolf once, and that is recorded on purpose

M6's first version graded the subject as **defective**. It searched the merged output for the
`NOT OFFERED` reason — and matched the STOP message's own explanation of why that reason would be
wrong. The subject was correct; the instrument was.

Fixed structurally, not by pattern-tuning: verdicts go to stdout, the stop goes to stderr, so the
grader reads the streams apart and additionally asserts **zero verdict rows** preceded the stop
([[a-check-that-cries-wolf]]).

## Which store the regions came from — decision 3

`server/data/roles.json` is **pre-normaliser**: admin holds 9 of the 12 names in `ALL_ACTIONS`, because
UID 1528 and UID 1537 only run at **boot**. It describes a state the running system never has.

R-34's regions were measured from `docs/fixtures/r34-booted-roles.json` — the same file after one boot
(13 positions, `admin == ALL_ACTIONS`). The regeneration recipe is in the harness header. Pin
`ODOO_URL` and `SESSION_DIR` when booting: neither configured Odoo host is a sandbox, and the session
store otherwise defaults to a path shared with the operator's own dev server.

**What the store choice changes:** three capabilities — `manageClientContacts`, `manageIntegrations`,
`runFirmWideJobs` — move from `DOR--` to `DORH-`. It changes **no verdict**. Stated plainly because
overstating it would be its own defect: H is the *severity* axis, so the honest claim is that the
committed store under-reports how **live** a defect is, not that it produces wrong answers.

Both stores run **34/34**.

## Scope, and what was deliberately not done

- **`grantable` stays a pinned arm** (decision 1). It is now genuinely read by `health()` — as the
  stop's condition — which resolves Phase 1's "never read at all" observation without promoting it.
- **`completeOwnTask` is still reported, not exempted.** R-34 did not touch the known-occupant row;
  that call remains the operator's.
- **No production code changed.** The diff is the harness, its grader, one fixture, and documents.
  `src/lib/constants.js` and `server/index.js` are byte-identical to base — both mutation harnesses
  restore from in-process copies and the grader verifies restoration before exiting.

---

# R-34b — three rows that could not fail

The audit named two. Both were **vacuous**: true for every possible input. The round that exists to
close "a check that cannot fail" shipped two of them, and the round's own grader named neither.

## Row 1 — the per-position store walk

It passed `{ positions: storeRoles.length, examined: perPosition.length }` as **both** `want` and
`got`. The comparator stringifies each side, so it was unconditionally true — and its label promised
the exact property it lacked: *"the count asserted with the predicate, so a zero-length walk cannot
pass."*

Reproduced against `2237922` before any fix:

```
control        13 positions walked   34 passed, 0 failed   exit 0
slice(0, 2)     2 positions walked   34 passed, 0 failed   exit 0   <- 11 dropped, silent
slice(0, 0)     0 positions walked   33 passed, 1 failed   exit 1   <- but from the OFFENDERS row
```

The only failure at zero came from a different row, and only because dropping every position also
drops the known occupant. **So the coverage was borrowed, and it expired the day `completeOwnTask` was
fixed** — proven by simulating that fix: with the defect neutralised, the truncated and untruncated
failure sets were **byte-identical**.

**Fixed** by deriving the expectation from the STORE and the observation from the WALK, so the two
sides cannot be the same expression. Keys are compared rather than counted — a walk that visits the
right *number* of positions but the wrong ones is the same defect — and the name total travels in the
same object.

## Row 2 — the headline miss list

A tautology. `defectRegions` is filtered on `!healthy`; `partitionCaught` **was** `!healthy`; so the
miss list read `¬healthy ∧ healthy` — empty for any input, with the count on both sides.

Replacing the predicate with a constant that catches nothing: the oracle row fired, **this row stayed
green**, and its count slid **17 → 0** in silence.

**Fixed** by taking the expectation from `SPEC` — which is computed from region coordinates and knows
nothing about `health()` — and the observation from what `health()` actually returned. The observable
is now the **reasons list**, not the `healthy` boolean, so a predicate that flags a region without
naming a reason fails here even where the oracle passes. Keys are compared, so a count cannot slide.

## Row 3 — found by following the audit's reasoning, not named by it

The audit's sharpest observation was structural: the grader contained zero occurrences of
`perPosition`, `storeRoles`, or either row, and **the ungraded sections were exactly where the vacuous
rows were**. Walking the rest of the ungraded set found a third:

```js
const missed = defectRegions.filter((r) => !r.legacyCaught);
check(`the blind regions are enumerated, and the count is asserted with the list`,
  { missed: missed.length,                                    listed: missed.length },
  { missed: defectRegions.filter((r) => !r.legacyCaught).length, listed: missed.length });
```

The `got` side recomputes `missed`'s own defining filter. Always equal.

**Fixed** by writing out the nine blind region keys as a literal list — the one expectation that cannot
be re-derived from the computation it checks. It fails in both directions: a change in what the legacy
loops cover breaks it, and so does a change in the region space.

## Grading

`r34-partition-mutation.mjs` grew from 10 mutants to 15. The new ones target precisely the two
previously untouched sections:

| mutant | proves |
| --- | --- |
| **M12** `slice(0, 2)`, keeping the known defect | Row 1 fires **alone** — asserted with `only`, because "something went red" is what made the old row look covered |
| **M13** `slice(0, 0)` | the label's own promise: a zero-length walk cannot pass |
| **M14** catch-nothing predicate | Row 2 fires, not just the oracle |
| **M15** truncation **with `completeOwnTask` fixed** | graded on the *delta* between two runs of the same neutralised tree — the failure sets must differ by exactly Row 1. Before the fix they were byte-identical |
| **M16** invert the blind-region filter | Row 3 fires alone |

M15 is the expiry proof and the reason M12/M13 are not sufficient on their own: a neutralised tree is
red either way, so "the suite went red" proves nothing there. Only the delta does.

The grader now also mutates `server/index.js`, so its restore is bound to `process.on("exit")` and
verified against byte copies before the run reports.

## The sweep — `docs/r34-vacuous-row-sweep.mjs`

Asks `@babel/parser` for every `check(label, want, got)` call and compares the generated source of the
two operands. A regex over `check(...)` would re-implement JavaScript's argument grammar and drift from
it permissively — the cases it fails to parse are the ones it silently skips.

**Positive control first.** `docs/fixtures/r34-sweep-control.mjs` carries one planted vacuous row and
one sound row, written in the same style, with nothing marking which is which. The sweep must return
exactly the planted one **unaided** — a sweep that finds nothing would report every file clean and read
as reassuring, and one that flags both would bury real findings.

**What it structurally cannot find, stated in the file and repeated here.** It detects *syntactic*
identity. Row 2 was a *semantic* tautology written as two textually different expressions, and the
sweep reports it clean. The honest reading of a green run is *"no row compares a literally identical
pair of expressions"* — narrower than *"no row is vacuous"*. Not a completeness claim.

Question 2 is the partial backstop, and it is the one that worked: the semantic tautology was in the
ungraded set. The sweep reports **23 of 40 rows named by no mutant** — deliberately reported rather
than failed, since not every row needs its own mutant, but that list is where I found Row 3 and it is
where the next reader should look first.

## What did not move

Full-output diff against `2237922`, same store: **three lines**, all of them the fixed rows' own
labels. Every count, region table, occupancy list, verdict and the refusal arithmetic are byte-
identical. 34/34 on both stores. `server/` and `src/` still byte-identical to base.

To re-verify the pre-fix vacuity claims: check out `2237922`, apply the M12 / M14 / M16 subject edits
by hand, and observe the suite stay green.

---

# R-34c — the per-position table could name the wrong position

R-34b was audited **ALLOW**, flat. This is the R-34c finding, and it is the only one that reaches the product: the
per-position table is what an operator would act on.

## The defect

Row 1's section exists to say **which position** carries a defect. Nothing asserted that binding.

A sorted key list and a global name total are **both invariant under permuting holdings across
positions**. Reproduced at `c1f3e91` by permuting the WALK — each position given the next one's actions,
store on disk untouched:

```
c1f3e91, walk permuted   exit 0   34 passed, 0 failed   Row 1 PASS
  table>  ceo       8 name(s)   ok
  table>  client    9 name(s)   DEFECT: completeOwnTask
```

In the real store `ceo` holds `completeOwnTask` and `client` holds nothing. The table printed a false
accusation against a named position, and every check in the file passed.

The store-side permutation the auditor used shows the same invariance from the other direction: suite
34/34 on both stores permuted, grader 15/15, sweep 5/5.

## The fix

The comparison is now **per position** on both sides — a `key -> its own sorted names` map from the
STORE against the same from the WALK.

```
now, walk permuted       exit 1   33 passed, 1 failed   Row 1 FAILS, alone
```

**This is key -> names, where the brief asked for key -> count.** Names subsume the count, at the same
cost, so the count map cannot see a swap between two positions holding the same NUMBER of different
names.

> **R-34d — the justification originally given here was false and is replaced.** It cited "three
> positions holding exactly one name each and three holding none". Both of those groups hold
> **identical sets**, so a names map is exactly as blind there as a count map; and the one-name group
> is a fact about the *booted* store that is false of the committed one, asserted without saying which
> store. Measured, the pair that actually proves it is **`cfo` / `operations`** — same count, different
> sets, in **both** stores:
>
> | store | `cfo` | `operations` |
> | --- | --- | --- |
> | booted | customizeKpis, manageClientContacts, manageMembers | addLead, manageClientContacts, manageMembers |
> | committed | customizeKpis, manageMembers | addLead, manageMembers |
>
> Swapping that pair is a real mis-binding and the row fires on it. Swapping two positions that hold
> **identical** sets is an **identity, not a mis-binding** — there is no wrong answer to detect, so it
> is recorded here as out of scope rather than as an open gap. An earlier report called it a residual
> limitation; that was wrong.

Entries are sorted by key on both sides, so the row is about content and not about the order the walk
happened to emit.

## F0b — the halves are graded separately

Either half of a `key -> names` map can be dropped silently, so each half is graded by a walk defect
that **only it** can see. Both carry `only`, for the reason M12 does.

| mutant | breaks | the half that catches it |
| --- | --- | --- |
| **M17** permute the walk's names across positions | key set and global total both unchanged | the **names** half |
| **M18** rename one position in the walk | every name list unchanged | the **key** half |

M17 is the auditor's finding stated directly as a mutant. Both fire alone.

Grader now **17/17 killed, 1 control held**.

## Two corrections from the brief

**The ungraded figure was wrong.** It had been transcribed
from an earlier run, and adding M16 moved the instrument's answer without moving the prose — the
line-21 defect class, in a document the next round reads as a premise.

> **R-34d:** the corrected figure was then transcribed a second time, in this very paragraph, and only
> the other copy was asserted. A number narrating the fix for transcription drift, itself an unchecked
> transcription. It is now stated **once**, in the machine-checked sentence above; this paragraph names
> no figure at all.

Fixed by mechanism rather than by retyping. A markdown file cannot read itself, so the check runs the
other way: **the sweep now parses this document's claim and asserts it against its own count**, and
fails if they disagree. The figure below is therefore machine-checked, not transcribed.

**The M12/M13 correction does not apply.** The brief states the doc has these swapped. Checked against
the grader at `c1f3e91`:

| | mutant | `only` |
| --- | --- | --- |
| grader `:118-122` | M12 = `slice(0, 2)` | **yes** |
| grader `:124-126` | M13 = `slice(0, 0)` | no |
| doc `:231` | M12 = `slice(0, 2)`, "asserted with `only`" | — |
| doc `:232` | M13 = `slice(0, 0)` | — |

The document matched the grader. No change made; changing it would have introduced the error the
correction was guarding against. Reported rather than silently skipped.

## Proof

- Permuted walk at `c1f3e91`: **34/34, exit 0**, table names the wrong position.
- Permuted walk now: **exit 1, Row 1 fails alone**.
- M17 and M18 each fire alone; 17/17 killed, control held.
- 34/34 on both stores. Sweep **7/7**, including the new doc-figure check.
- Full-output diff against `c1f3e91`: **one line**, this row's own label.
- `server/` and `src/` still byte-identical to base.


---

# R-34d — four detections, one comparison

F0 was closed and verified at `33fce0e`. But that commit **lost two detections its parent had**, and a
third was present at both. All three are in the same section, and one comparison closes all of them.

## What was missing

**G1 — `count` was compared to nothing.** R-34c compared a `key -> names` map, so the count the table
prints was never checked. Setting `count: 0` for every position:

```
c1f3e91 (parent)   exit 1   33 passed, 1 failed   <- caught
33fce0e            exit 0   34 passed, 0 failed   <- while printing "0 name(s)" twelve times
```

**G1b — a walk that visits a position twice was invisible.** `Object.fromEntries` collapses the
duplicate key, so 13 printed rows compared equal to 12 stored positions:

```
c1f3e91 (parent)   exit 1   33 passed, 1 failed   13 table rows   <- the sorted key list carried it
33fce0e            exit 0   34 passed, 0 failed   13 table rows
```

**G2 — the two operands were the same array object.** `names` is `r.actions`, not a copy. Measured from
inside the running program rather than inferred:

```
p.names === storeRoles[i].actions for 12 of 12 positions
```

So an in-place edit moved **both** sides together. At `33fce0e`, all silent at 34/34 exit 0: `pop`,
`push` of a declared capability, `push` of an undeclared name. The positive control settles the cause —
the identical push with the walk keeping a `.slice()` **fires the row**.

The previous comment on this row said the two sides *"cannot be the same expression"*. True of the
syntax, false of the data. `r34-vacuous-row-sweep.mjs` reported the row clean throughout, correctly
within its stated scope: it compares source text, and these operands differ in source text.

## The fix — one comparison

A **sorted array of pairs**, so a duplicated position survives instead of collapsing; carrying
`{count, names, bad, malformed}`, so every value the table prints is compared; with the expected side
built from a **re-read of the store file**, making the sides independent **in data** rather than only in
syntax.

The alias `p.names === storeRoles[i].actions` still holds — it is not load-bearing any more, because the
expectation no longer shares those objects. If the store file changes underneath a run the row fails,
which is correct: the table would be describing a store that no longer exists.

## Grading — one mutant per property, each firing alone

| mutant | property | was |
| --- | --- | --- |
| **M19** `count: 0` for every position | count | silent at 34/34; caught at the parent |
| **M17** permute names across positions | names | (from R-34c) |
| **M20** walk visits one position twice | duplicate survival | silent at 34/34; caught at the parent |
| **M21** in-place `pop` | independence | silent at 34/34 |
| **M22** in-place `push` of a declared capability | independence | silent at 34/34 |
| **M23** in-place `push` of an undeclared name | independence | caught only by an unrelated row — borrowed coverage |

Grader **22/22 killed, 1 control held**. Every one fires alone.

**These stay in the battery permanently.** G1b had been covered by an earlier shape and was dropped by a
later one — a regression battery is cumulative, and that is exactly how it went unnoticed.

## Corrections to the record

**My names-over-counts justification was false**, and the auditor was right to reject it while accepting
the change. See the corrected block above: `cfo`/`operations` is the pair that proves it. The residual I
previously flagged — swapping two positions holding identical sets — is an **identity, not a
mis-binding**, and is recorded as out of scope rather than as an open gap.

**The ungraded figure was transcribed twice and only one copy asserted.** The unchecked copy was the
sentence narrating the fix for transcription drift. The figure is now stated **once**, in the
machine-checked sentence.

**R-34b's disposition was ALLOW, flat** — *ALLOW with a required fix* was R-34's. Corrected.

## Proof

- G1, G1b and G2 each reproduced failing before the fix and passing after — three separate reproductions.
- Six probes (`count:0`, duplicate visit, `pop`, declared `push`, undeclared `push`, positive control):
  all silent at `33fce0e`, all firing alone after.
- 22/22 killed, control held. Sweep 7/7 — and it caught this round's label drift on its own.
- Full-output diff against `33fce0e`: **one line**, this row's own label.
- 34/34 on both stores. `server/` and `src/` byte-identical to base.


## Independence

I built this. I cannot audit it ([[session-boundary-is-not-independence]] — and the lineage that
authored the four-axis partition is disqualified, not merely a different session). The review needs a
session that did not build it and does not carry this round's memory.

---

# R-34e — the seam between the check and the screen

The walk was finished. The defect was one layer out: **the row compared the walk's model, and the line
an operator reads was emitted by a second loop that nothing compared.**

## Three probes, reproduced first

Each applied to the render loop at `:296-299` of `96957ad`, each **passing 34/34, exit 0, on both
stores** — the failing state proved before anything was changed:

| probe | committed store | booted store |
|---|---|---|
| render each tag from the **next** position | `ceo  9 name(s)   ok` — while ceo holds `completeOwnTask` | `ceo 12 name(s)   ok` |
| print `count + 1` | `10` where 9 | `13` where 12 |
| skip empty positions | 12 rows → **9** | 13 → **10** |

The first is a **false clearance of a named position** — the exact failure this sequence exists to
close, alive one layer down. The row was never dead: the same falsehood introduced in the *model*
fails it alone. Only the side of the render boundary differed.

## The fix is deletion

The line is now a **field of the compared row**, built once inside the `perPosition` map. The render is
a single `console.log(observedTable)` — emission, not derivation. The expected line is built
independently from the **re-read** store, by its own expression: a formatter shared by both sides would
be the R-34b defect returning, since one expression on both sides of a comparison is unconditionally
equal whatever it computes.

**One row, widened — not a second check policing the renderer.** A check per boundary is a cost paid
forever; carrying the emitted text inside the row that already compares the walk against the store pays
it once. `table` is compared in **emission order**, so a filtered or reordered table fails there too —
orderings the sorted `rows` comparison deliberately erases.

**After the fix, each probe's nearest constructible equivalent fails**, exit 1, 33/34, both stores. The
first is no longer *expressible*: the tag is welded to its own key inside one string, so rotation can
only move whole lines — `ceo` keeps its own verdict.

## What remains constructible, stated rather than implied

**Nothing checks that the process prints `observedTable` at all.** Replacing the `console.log` argument
with any other expression passes **34/34 exit 0** while showing `ceo  0 name(s)   ok` — measured, not
assumed. That is a *substitution of the emission*, not a derivation between the check and the screen.
Closing it would need the run's own stdout as a subject, which reintroduces the per-boundary cost this
round removes. The derivation could be paid once; this cannot.

## The two ungraded properties

**`bad` now has a mutant.** M24 empties it on the **observed side only**, which isolates the pairs row —
the offenders row reads `perPosition` directly and is untouched — so it fires alone and grades the
comparison rather than the walk.

**`malformed` is kept, and its input made reachable.** It is compared and discriminating, and no shipped
store exercises it. Deleting it would remove a guard for a failure that **has actually occurred** — a
non-array `actions` read as empty and granted nothing, silently (R-25). So the mutation is to the
**input**: `docs/fixtures/r34-malformed-roles.json`, one position with `actions: null`. The unmutated
subject goes red on it, one row, alone. `run()` gained a per-mutant store override to allow this.

## Consequences, and one number that moved

Deleting the render loop invalidated four grader anchors. **The grader refused to credit them** —
`SKIP ... anchor not found, mutant never applied`, 18 of 22, exit 1 — which is the applied-assertion
rule catching its own maintenance. All four re-anchored; none was quietly dropped.

The sweep's ungraded figure moves **24 → 23**, and the reason is mechanical rather than cosmetic: M25
names the MALFORMED row, which was in the ungraded list at `96957ad` and is not now. Verified by
measuring the list at both commits, not by adjusting a number until a row passed.

## Results

`r30-vocabulary-partition` **34/34 on both stores** · `r34-partition-mutation` **24/24 killed, 1 control
held, 0 unaccounted** (was 22/22) · `r34-vacuous-row-sweep` **7/7** · `r30-blind-region-mutation` **7/7**.
No production code changed.

---

# R-34f — nine sites, not one

R-34e was correct for the table it treated. **The problem was breadth.** It fixed one emission site,
then wrote a paragraph naming the single residual it had thought of — before looking for others.

## The sweep, derived first

`docs/r34f-emission-sweep.mjs` parses the file and classifies every `console` emission structurally:

> an emission is **model-rendering** iff it is lexically inside an iteration **and** the text it emits is
> derived from that iteration's own binding.

At `1334929`: **33 emissions, 9 inside iterations, 9 model-rendering** — independently reaching the
auditor's figure of nine. The nine sat in five blocks: the per-name verdict table and its detail, the
32-region table, the invariant list, the blind-region list, and the occupancy table.

## The three demonstrated survivors, reproduced first

Each `node --check` clean, each **34/34 exit 0 on both stores** at the parent:

| probe | effect |
|---|---|
| **S1** verdict tag from the next verdict | prints `ok     DO-H-  completeOwnTask  NOT READ BY ANY LITERAL SERVER-SIDE CHECK` — clearing the only known live defect **while still printing its reason** |
| **S2** legacy-loops column forced to `caught` | every `MISSED` reads `caught` while the summary still reports nine blind regions |
| **S3** held-by-nobody inverted | the blind-region list reverses which regions a position holds |

S1 is a **derivation**, not a substitution — which is precisely what the R-34e paragraph denied existed.

## The fix, at every site

The same structural move as R-34e, applied to all five blocks: the emitted text is built once into a
value, that value is compared, and the render is a bare `console.log` of it.

> **SUPERSEDED BY R-34g — read this first.** The paragraph below was true of what the helpers *did* and
> false as a bound on what they *could* do; `layVerdict` interpolated `${tag}`, the verdict itself. It is
> kept as the record of what was claimed. The helpers now interpolate bare parameters and nothing else,
> and a row enforces it — see the R-34g section.

**Layout is shared; semantics are not.** `layVerdict`, `layReach`, `layInv`, `layMissed`, `layOcc` do
padding and joining only. Every value carrying meaning is computed on each side by its own expression —
`reasons.length` against `healthy`, `bits.H` against `live`, `blockedBy.length` against `reachable` — so
a mutation to one side moves one side.

**This is the corrected form of a rule R-34e stated loosely.** R-34e said a shared formatter *would be
the R-34b defect returning*. Too strong: a shared **function** over two independently-derived sources
still diverges when one source is wrong. Only a shared **expression** is unconditionally equal. Right
call, imprecise reason — restated in the file.

After the fix the sweep reports **0 model-rendering emissions of 30**, and each of S1/S2/S3 fails.

## Grading

**A site fixed without a mutant is a site nobody has tested.** M26–M33 give one mutant per site, each
firing alone; the grader goes **24 → 32 killed, 1 control, 0 unaccounted**.

**One of them was a bad probe, and the grader said so.** M27's first form rebound the map parameter
while the body still referenced `v`: the subject threw instead of failing a row, and the grader reported
`exit=1; expected row did NOT fail` rather than crediting it. A probe that does not run must not score as
a probe that found nothing. Rewritten as a running pairing mutation, it kills.

## Two things this round changed about its own instruments

**The emission sweep's precondition was wrong in the way this project keeps rediscovering.** It asserted
`inIteration > 0` — the tree's *current* state, not the sweep's property — so it went red the moment the
subject was cleaned. Replaced with a **positive control**: the classifier is run against a synthetic
source carrying one emission of each kind and must separate them, so a clean report is distinguishable
from a broken sweep.

**The ungraded figure moves `23 of 34` → `23 of 39`.** Five rows were added and all five are named by the
new mutants, so the ungraded count is unchanged and only the total moved.

## The paragraph, rewritten from the measurement

`WHAT REMAINS CONSTRUCTIBLE` no longer states a bound ahead of a sweep. It points at the sweep, and names
two residuals that are genuinely outside a process checking itself:

1. **Substitution of an emission** — nothing verifies a `console.log` prints the value that was compared.
   Closing it needs the run's own stdout as a subject.
2. ~~**The shared layout helpers**~~ — **REFUTED BY R-34g, AND DELETED FROM SOURCE BY R-34h.** R-34f
   claimed a defect inside `lay*` could only misalign a column. A one-token edit to `layVerdict` cleared
   a live defect at 39/39 exit 0. The residual is closed, not bounded; the helpers can no longer reach a
   verdict, and `layout helpers interpolate BARE PARAMETERS ONLY` enforces it.

The second is a residual **this round introduced**, and it is named rather than left for the next audit.

## Results

`r30-vocabulary-partition` **39/39 both stores** (was 34/34) · `r34-partition-mutation` **32/32 killed, 1
control, 0 unaccounted** (was 24/24) · `r34f-emission-sweep` **4/4, 0 model-rendering of 30** ·
`r34-vacuous-row-sweep` **7/7** · `r30-blind-region-mutation` **7/7**. `server/` and `src/` byte-identical
to `main`.

---

# R-34g — the two bounds that were prose

**The rule this round installs: a round ships a failing row, or it ships nothing. No stated bounds.**

R-34f closed nine emission sites and then wrote down two limits. Both were checkable and neither was
checked. One of them was false.

## J1 — “a defect in a layout helper is cosmetic, never an inverted verdict”

False, and the counter-example is one token. `layVerdict` interpolated `${tag}` — the verdict. Replacing
that with the literal `ok    ` prints

```
  ok     DO-H-  completeOwnTask         NOT READ BY ANY LITERAL SERVER-SIDE CHECK
```

at **39/39, exit 0, on both stores**: the `ok` tag standing beside the capability's own defect reason —
the exact line this file twice names as the failure it exists to close. A **shared helper that drops a
parameter moves the expectation and the observation together**, so the comparison holds while the screen
lies. `layInv` computed `${keys.length}`; `+ 1` printed “9 region(s)” above eight keys, likewise green.

**The fix removes the capability rather than checking it.** Every `lay*` helper is now bare interpolation
of its own parameters — no conditional, no arithmetic, no method call, no dropped input. Padding,
joining, counting and branching moved out to the call sites, where each side computes its own. The
refactor is pure — **with the qualification the first version of this sentence left out.** Measured
against the parent, the full run differs by **four lines on each store**: the new row's `PASS` line, its
`layout helpers examined: 7` line, and the two assertion counts moving 39 → 40. **Excluding the new
row's own output, the run is byte-identical on both stores.** The bare “0 lines” was measured across the
helper refactor alone, before the row was added, and then shipped as though it described the round.

**The enforcement is a row, not this paragraph.** `layout helpers interpolate BARE PARAMETERS ONLY` parses
the partition file with Babel, reads every `lay*` body, and names any helper whose template holds a
non-identifier expression or whose parameters and interpolations disagree. The offender **list** is the
observation and the count of helpers examined rides in the same comparison, so a walk that finds no
helpers cannot report a clean bound. It reports `layout helpers examined: 7`.

| probe | before the row existed | with the row |
|---|---|---|
| **J1a** `layVerdict` interpolates the literal `ok    ` for `${tag}` | 39/39 **exit 0**, prints the cleared line above | **exit 1**, fires **alone**, both stores |
| **J1b** `layInv` counts `${count + 1}` | 39/39 **exit 0**, “9 region(s)” over eight keys | **exit 1**, fires **alone**, both stores |
| **J1c** `layOcc` regains the conditional that was moved out | — | **exit 1**, fires **alone**, both stores |

Carried permanently as **M34–M36**, each killed and each firing alone.

## J2 — the positive control guarded a copy

R-34f's sweep wrote the classification **twice**: once over the subject AST, once over `CONTROL_SRC`. So
the control was a second implementation standing next to the thing under test, not over it.

| probe | R-34f |
|---|---|
| break **only the subject's** copy | `MODEL-RENDERING: 0`, **4/4 exit 0**, control still green — a clean report from a classifier that could no longer classify |
| break **only the control's** copy | control red, **the bound row still passing** |

One `classify(tree, text)` now runs over both ASTs. The old control-only anchor has **0 occurrences**, and
exactly one line in the file carries the verdict — so there is no copy left to break singly.

| mutant | breaks | row that fails |
|---|---|---|
| **M37** | the single verdict, forced `false` — R-34f's silent case | `POSITIVE CONTROL` |
| **M38** | the derivation test never fires (in-an-iteration kept) | `POSITIVE CONTROL` |
| **M39** | no emission is collected at all | `PRECONDITION — emissions were found at all` |
| **M40** | the classifier flags **every** emission | `no emission renders a model inside an iteration` |

Graded through a new `sweep:` mutant key: the sweep resolves its own subject from `dirname/..`, so a
mutated copy beside it still sweeps the real partition file — the trick `MUTANT` already used.

## Three things this round found in its own instruments

**1. The refactor silently removed six detections, and the grader said so.** Re-pointing the helper call
sites invalidated the anchors of M26, M27, M28, M31, M32 and M33 — every one reported `SKIP — anchor not
found, mutant never applied`, **26 of 32, exit 1**. SKIP counts as unaccounted for exactly this reason. All
six re-pointed; all six kill again. *A regression battery is cumulative: rows are added, never dropped,
and a mutant that no longer applies is a detection lost, not a pass.*

**2. A mutant I added this round made the coverage figure overstate.** M39's `expect: "PRECONDITION"`
matched **seven** preconditions in the partition file by substring, crediting all seven as graded — while
M39 grades one row in a different file. The ungraded figure moved `23 → 16` on the strength of it. The
vacuous-row sweep collected every `expect` string in the grader **flat**, with no notion of which mutant
it belonged to or which file that mutant edits.

Fixed structurally: mutants are read as whole objects, and the grader already declares its target, so the
sweep **asks** rather than matches. A `KEY_TARGET` table classifies every mutant key as meta / local /
foreign, and an **unclassified key is an error** — the next round to add a target cannot ship until it says
where that key points. Both new rows were proven to fail first:

| probe | row that fires |
|---|---|
| the foreign-target skip removed | `mutants that grade a DIFFERENT subject were recognised and excluded` — and the figure returns to 24 of 40 |
| a mutant gains a `vacuous:` key | `every mutant key is CLASSIFIED` — reporting `{"unclassified":["vacuous"]}` by name |
| mutant literals no longer recognised | both preconditions, plus the two-vacuous-rows row |

**These two rows are probe-demonstrated, not grader-carried.** Grading them would need the grader to take
the vacuous-row sweep as a third subject, which is a larger change than this round should make. Stated as
the open item it is.

**3. I misread an exit code and said so.** A shell loop reported the vacuous sweep as `exit=0` with a row
red, and I called it a fail-open in an instrument. It was my loop: the command substitutions in the
`printf` argument list ran before `$?` was read. Re-measured with the code captured immediately, the
harness exits 1 as written. The harness was correct; the measurement was not.

## Every bound stated in this round, and the row that fails when it is violated

| bound | row | graded by |
|---|---|---|
| no `lay*` helper can express a verdict | `layout helpers interpolate BARE PARAMETERS ONLY` | M34, M35, M36 — each alone |
| no emission renders a model inside an iteration | the sweep's numeric bound row | M40 |
| the classifier can tell the two kinds of emission apart | `POSITIVE CONTROL` + its no-over-flagging partner | M37, M38 |
| a failed parse does not read as “no sites” | `PRECONDITION — emissions were found at all` | M39 |
| one walk, not two copies | all four above — breaking the single walk reddens the control, which two copies made impossible | M37–M39 |
| a mutant grading another file is not coverage of this one | `mutants that grade a DIFFERENT subject...` | probe only |
| an unclassified mutant key is not silently local | `every mutant key is CLASSIFIED` | probe only |

**One gap has no row, and is named as a gap rather than a bound:** nothing verifies that a `console.log`
prints the value that was compared — substitution of an emission. Closing it needs the run's own stdout as
a subject. No row asserts it, so nothing here should be read as bounding it.

**The ungraded figure moves `23 of 39` → `23 of 40`.** One row was added and it is named by three mutants,
so the ungraded count is unchanged and only the total moved. The figure is computed by the sweep and
compared against this document on every run — it is not transcribed by hand.

## Results

`r30-vocabulary-partition` **40/40** on the committed store and **40/40** on the booted store (was 39/39);
the malformed fixture is still red on its own row, by design · `r34-partition-mutation` **39 of 39 real
mutants killed, 1 control held, 0 unaccounted** (was 32/32) · `r34f-emission-sweep` **4/4, 0
model-rendering of 31 emissions** · `r34-vacuous-row-sweep` **9/9** (was 7/7) · `r30-blind-region-mutation`
**7/7**. `server/` and `src/` **byte-identical to `main`** — this round touches `docs/` only.

I built this. I cannot audit it.

---

# R-34h — delete the sentence

A deletion, and the command that should have made it unnecessary.

## What was still standing

R-34g proved the layout-helper bound false and fixed every piece of code around it. **The sentence
itself was left in three places** — and the round that refuted it added one of the three.

| site | what it was | why it survived |
|---|---|---|
| `r30-vocabulary-partition.mjs:438` | residual #2 under **TWO THINGS IT DOES NOT COVER**, asserting the refuted bound as a live limit | the phrase **wrapped across two comment lines** |
| `r30-vocabulary-partition.mjs:270` | “`lay*` do PADDING AND JOINING ONLY” — false since the refactor, sitting **directly above its own correction** | proximity: the reader meets the stale rule first |
| `r34-partition-mutation.mjs:327` | R-34g's own comment, **reproducing the phrase verbatim** as a quotation | not named in the brief; the multiline sweep found it |

The brief named the first. The sweep found the other two. A **line-based** search of the subject
returned **1** hit where a **multiline** search returned **2** — and across `docs/` the multiline search
returned hits in the grader that no line-based search of the subject could ever have shown.

## What replaced it

The paragraph keeps its count of two, and both entries are now gaps that are actually current:

1. **Substitution of an emission** — nothing checks that a `console.log` prints the value that was compared.
2. **Two rows demonstrated by probe, not carried by a mutant** — the two R-34g added to
   `r34-vacuous-row-sweep.mjs` were each shown to fail against a deliberate break, once, by hand.

Both are labelled **gaps, not bounds**, with the header saying so explicitly: nothing there limits how
large either could turn out to be. A note records what was deleted and why, without restating it.

## The rule, as a row

> After fixing a class, search the source for the sentence that asserted it — multiline, before shipping.

**A rule in prose is what this project has been failing at for seven rounds**, so it ships as
`docs/r34h-phrase-sweep.mjs` instead. It reads **comments only, from Babel's parse**, joins consecutive
comment lines into one block, and fails if any phrase from the refuted bound reappears. Reading
`ast.comments` is what excludes the mutant id `M33 occupancy verdict flips` — a string literal naming
what a mutant does, not a claim about the code — **structurally, rather than by an exception list**.

| row | what it fails on |
|---|---|
| `POSITIVE CONTROL` | a phrase wrapped across two comment lines is found **and** a line-based search of the same text finds 0 — both halves in one comparison |
| `NEGATIVE CONTROL` | the same phrase inside a string literal is **not** reported |
| `PRECONDITION` | files walked **and** comments parsed — an empty walk cannot report a clean sweep |
| the bound | no refuted phrase survives in any source comment |

Proven by failing first, five ways:

| probe | result |
|---|---|
| **K1** the deleted sentence returns, wrapped across two comment lines | **exit 1**, named at `:434` |
| **K2** the same sentence on one line | **exit 1**, named at `:434` |
| **K3** block-joining broken — consecutive comment lines no longer joined | **exit 1**, `POSITIVE CONTROL` red |
| **K4** the matcher returns nothing at all | **exit 1**, `POSITIVE CONTROL` red |
| **K5** the walk finds no files | **exit 1**, `PRECONDITION` red |

**It caught itself on its first run.** The header quoted the phrase it hunts, and reported
`r34h-phrase-sweep.mjs:14` as an offender. The header was rewritten — **not** the file excluded from its
own scope, which is the failure this project has already recorded once.

## The sweep was run across the whole tree before committing, and this is what it says

`67 file(s), 4698 comment(s) examined` — **0 offenders**. Three hits remain outside the row's scope and
each is deliberate:

| hit | why it stays |
|---|---|
| `r34-partition-mutation.mjs:318` | the mutant id `M33 occupancy verdict flips`; a string literal, excluded structurally, and the negative control is what proves it |
| this document, `:596` | the R-34f paragraph, kept as the record — now with its retraction **above** it, where a reader meets it first |
| this document, `:659` | the R-34g section heading naming the claim it refutes, with “False” on the next line |

**The distinction, stated once:** in shipped source a comment is read as a statement about the code, so
the refuted phrase must not appear at all. In this document the phrase may appear only where the
retraction comes **first** — the document's job is the record. Unrelated uses of “cosmetic” in four other
documents are a different sense of the word and are not in the phrase list.

## Correction carried

See the R-34g section: the purity claim was **0 differing lines**; measured, it is **4**, all of them the
new row's own output. Excluding those, byte-identical on both stores. The claim survives the
qualification and is now stated with it.

## The sweep did not stop at the sentence

Running the class sweep in earnest — rather than grepping for the one phrase the brief named — turned up
**three holes in instruments the last two rounds shipped**. Each was reported as a claim, and each was
**measured before being acted on**; all three held.

### 1. The positive control covered one branch of the classifier, not the function

R-34g collapsed two classifier copies into one and wrote beside it: *“the same function the subject went
through. Breaking it turns this control red.”* **False.** The control planted its flagged emission inside
a `for...of` and nothing else, so the `ITER_METHODS` branch of `iterationBindings` was never consulted while
classifying it.

| probe | result |
|---|---|
| model-rendering emission planted in a `.map` callback | **caught** — `MODEL-RENDERING: 1`, exit 1 |
| same plant, with `"map"` deleted from `ITER_METHODS` | **`MODEL-RENDERING: 0`, both control rows GREEN, exit 0** |

Every table in the subject is built with `.map`. One deleted string blinded the classifier to all of them
and the file reported clean. **The R-34g defect, one level down: the control moved with the thing it
controls.**

Fixed by generating the control source **from `ITER_METHODS`** — one flagged emission per method, both
loop forms, one emission of a compared value that must not be flagged — with the expectations **pinned as
literals and deliberately not derived from `ITER_METHODS`**, because a control generated from the set it
validates shrinks with it and stays green. Positions are pinned, not only counts. The vocabulary itself
is a row, so adding or removing a method must be stated. Re-probed: deleting `"map"` now turns **three**
rows red.

### 2. The bound was readable from the environment

`const EXPECTED_RENDERING = Number(process.env.R34F_EXPECT ?? 0)`, and the grader spawns its children
with `{ ...process.env }`. **Measured:** with a real model-rendering emission present, `R34F_EXPECT=1`
made the file exit 0. Fixed by **deleting the knob**, not by checking it — a bound the environment can
move is not a bound.

### 3. “Base first” was never extended to the second subject

The grader has always run the partition file unmutated before grading it: *a mutant that “fails” on a
suite that was already failing grades nothing.* R-34g added a **second** graded subject — the emission
sweep, M37–M40 — and did not extend the guard.

**Measured:** with the sweep red at base, **M40 reported KILLED** while its expected row was the one
already failing. Now the sweep gets its own base run; if it is not green, its mutants report
**UNMEASURED** and count as unaccounted. Proven: red base → `4 unaccounted`, **exit 1**; clean tree →
`39 of 39, 0 unaccounted`, exit 0. Not an abort — the partition mutants are still gradeable, so the
result is a loud stop on the part that cannot be measured rather than a refusal to measure anything.

**None of the three was in the brief.** The brief asked for a deletion and for the search to be run. The
search is what found them.

## Results

`r30-vocabulary-partition` **40/40** both stores · `r34-partition-mutation` **39 of 39 killed, 1 control,
0 unaccounted, 0 SKIPs, both base runs green** · `r34f-emission-sweep` **5/5** (was 4/4 — the pinned
vocabulary row is new) · `r34-vacuous-row-sweep` **9/9** · `r30-blind-region-mutation` **7/7** ·
`r34h-phrase-sweep` **4/4, 0 offenders across 67 files and 4698 comments**. Full-run output of the
partition harness is **byte-identical to `a53e8a8`**. `server/` and `src/` **byte-identical to `main`**,
as they have been for eight rounds.

**A claim in the first draft of this section was false and is corrected here:** it said the round *“changes
comments and documents only”*. True when written, and untrue by the time the sweep had been acted on —
three instrument files changed. Which is the same mistake, at the same size, as the one the round exists
to fix.

## What is still open, named as gaps

1. **Substitution of an emission** — nothing checks a `console.log` prints the value that was compared.
2. **Two rows in `r34-vacuous-row-sweep.mjs`** are probe-demonstrated, not grader-carried.
3. **The phrase sweep matches a list**, not a shape. A bound phrased in new words is not found by it, and
   nothing here should be read as a general detector of false claims.
4. **The class sweep dropped 61 of its raw findings before verification** and executed nothing. Its
   unverified section reports further candidates in these instruments — stale line-number pointers,
   transcribed counts, rows in ungraded sections — which I have **not** measured and which are therefore
   neither confirmed nor dismissed here.

I built this. I cannot audit it.
