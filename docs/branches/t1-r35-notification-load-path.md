# T1 R-35 — three fixes in the notification load path

Branch `t1/r35-notification-load-path`. Own worktree (`D:/r35`), own lane.

---

## Two premise corrections, measured before anything was built

**1. R-32 is not on `main`.** The brief bases the round on `main @ afc3b4d`. That commit contains none of
the notification persistence code:

| symbol | on `main @ afc3b4d` | on `t1/r32-persist-notifications @ bbdc40a` |
|---|---|---|
| `NOTIFICATIONS_PATH` | 0 | 9 |
| `loadNotifications` | 0 | 3 |
| `saveNotifications` | 0 | 5 |
| `retainNotifications` | 0 | 3 |

Items 1 and 2 have **no subject** on that base. `git merge-base --is-ancestor bbdc40a main` says no. So this
lane is `main` **plus a merge of `t1/r32-persist-notifications`**, and the three fixes sit on top of it.
Nothing was merged to `main`.

> **The merge order is the operator's call, and it is a real one.** R-32 has never been audited — I built
> it — and R-35 now depends on it. If R-32 is merged, R-35 follows; if R-32 is revised first, these three
> fixes move with it.

**2. The deploy runbook is not in this repository.** It is the operator's document, numbered §1–§10, known
here only through the corrections table in `t1-staff-onboarding-and-display.md` (§7.3, §8, §7.5, §10). A
search of the tree and of every brief uploaded this session found no copy. So item 3 ships as **the thing
the runbook calls** rather than as an edit to a file this lane cannot read — see §3 below for the exact
one-line change at each of its two loops. Nothing was applied to the runbook.

---

## 1 — the load path truncated by file position, before the age rule

**Reproduced first.** 250 aged entries first and 10 fresh last, booted against a real server:

| file order | tray after boot |
|---|---|
| 250 aged, then 10 fresh | **`[]` — zero survivors** |
| 10 fresh, then 250 aged | `[1..10]` — all ten |

Identical records, different arrangement, different tray. The count cap ran against `clean`'s file order,
kept the first 200 — every one of them aged — and retention then dropped all 200. **The ten newest were
lost by position, not by age.**

**The framing that makes it obvious, and it is the brief's:** this loader normalises *every field of every
entry* precisely because the file may be corrupt — message, id, `createdAt`, `audience`, `read` — and then
trusted the **order** of that same file without asserting it. A load path cannot be of two minds about the
same input.

### The decision, and the reason, in the code

**AGE FIRST, THEN COUNT.** The age rule says what is still worth showing; the count cap is a resource bound
on the tray. Applying the resource bound first lets it discard records the age rule would have kept, and —
the part that matters — makes the survivors depend on where a record sat in the file, which is not a
property of the record. Age first makes the surviving set a function of the records alone: everything
inside the window, then the newest MAX of those.

**The truncation stays.** `splice(i, 0, ...clean)` passes one argument per entry and a large enough array
exceeds the engine's argument limit and throws, at boot, inside the function whose whole job is to survive
a bad file. The fix makes the cut fall on the right end; it does not remove the cut. One line:

```js
clean.sort((x, y) => Date.parse(y.createdAt) - Date.parse(x.createdAt));
```

### The exact malformed-timestamp reproduction

The regression fixture now seeds **250 records with unparseable timestamps**, followed by **60 genuine
records with valid recent timestamps**. It reads the rewritten store from disk and asserts by stable ids
that all 60 genuine records survive. It also asserts that every surviving id is genuine, so malformed
records cannot become newest and displace a valid record. The loader repairs an unparseable timestamp to
the epoch; it never repairs one to `now`.

---

## 2 — a long outage discarded the whole tray with no backup

**Reproduced first.** Sixty well-formed, parseable entries, all older than the 90-day window. After one
boot: tray empty, `notifications.json` rewritten to `[]`, `DATA_DIR/backups/` **empty**.

The malformed branch already takes a copy, and says why: refusing without one is fail-open, because the
next write overwrites the original. That branch covers the failure that **announces itself**. This is the
path that looks like ordinary operation — the file parsed, every entry was well-formed, and a restart after
a gap longer than the retention window removed all of them. Both end with an empty tray; only one was
recoverable, and it was the one somebody would have investigated anyway.

Fixed through `backupStoreFile` — the same boundary the malformed branch uses, which **verifies the copy's
size against the source** rather than trusting `copyFileSync`. A copy taken any other way would be a second
backup path wearing this one's name.

**The condition is `removed every record`, not `removed any`,** and that line is enforced from both sides:

| row | asserts |
|---|---|
| `a total valid-record wipe backs up before deletion, and the backup reads back all 60 genuine ids` | the copy exists **and parses back to all 60 original ids** — verified by reading it, not by a zero exit |
| `a load that prunes SOME records but not all takes NO copy` | the other side, so "copy when emptied" and "copy on every boot that prunes anything" are not both green |

---

## 3 — the deploy's read-back verification covered two files by name

`cp -a` copies the whole `DATA_DIR`, so every store is in the rollback target — including ones added after
the runbook was written. The verification named `accounts.json` and `roles.json`. **Measured on a
representative store set: 5 present, 2 named, 3 never checked — and `notifications.json`, this round's own
subject, is one of the three.**

**The hand-maintained list is the defect, so the change removes the list rather than extending it.** The
cross-platform implementation is `docs/deploy-store-readback.mjs`, exercised by
`docs/r35-readback-matrix.mjs` (17 rows):

```
node docs/deploy-store-readback.mjs compare "$DATA_DIR" "$ROLLBACK/data"   # §7.3, straight after cp -a
node docs/deploy-store-readback.mjs verify  "$DATA_DIR"                    # §8, after the swap
```

- **Iterates every `*.json` in `DATA_DIR`**, at depth 1 so `backups/` is not walked — a stale copy failing
  would report a defect in something nothing reads. Asserted by a row.
- **Parses with the runtime that will read these files in anger.** `test -s` accepts a truncated store;
  "exists and is non-empty" is not "reads back".
- **Nothing found is not success.** An empty glob, a missing directory, an unreadable one — **exit 3**,
  never 0. Two rows hold that line.
- `compare` is byte-for-byte, so a truncated copy is caught *before* the thing it is a rollback for changes.

> The `$ROLLBACK` / `$DATA_DIR` names above are the shape, not a quotation — the runbook's own variable
> names were never read. **Produce the change, do not apply it**: the two lines are for the operator to
> place, and the §-anchors are stated by description rather than by line.

---

## A row I got wrong, and what it cost

The first version of the cap guard asserted that 260 fresh records leave 200 in the tray, and read the tray
over HTTP. It got **50**, and I read that as a second server defect for as long as it took to open the
route: it answers `visible.slice(0, 50)`. **The row was wrong, not the code** — a store-level claim measured
on a rendered surface that carries its own bound. Corrected to read the store, and the route's bound now
has **its own row and its own mutant** rather than being left as the thing that catches the next reader.

---

## The standing rule: every bound has a row, and the row has a mutant

| bound stated | row that fails when it is violated | mutant that kills it |
|---|---|---|
| the surviving set does not depend on file order | `R-35/1 — 260 records…` and `…does not depend on the order of the file` | `no-sort-on-load` |
| the cap keeps the **newest**, not just *some* 200 | `R-35/1 — 260 records…` (it names which ten ids) | `sort-ascending` |
| the cap still bounds the spread | `R-35/1b GUARD` | `unbounded-spread` |
| the route answers at most 50 | `R-35/1b — the ROUTE answers at most 50…` | `route-slice` |
| a malformed timestamp repairs to the oldest value and is pruned | `R-35/1c`, `R-35/1d` | `repaired-stamp-newest`, `repaired-stamp-in-window-but-old` |
| 250 malformed rows cannot displace 60 valid recent rows | `R-35/1e` — stable ids, genuine rows first | `repaired-stamp-newest` |
| emptying a populated tray leaves one copy containing all 60 source ids | `R-35/2 — …all 60 genuine ids…` | `no-wipe-backup` |
| a partial prune takes **no** copy | `R-35/2 — …prunes SOME records but not all…` | `backup-always` |
| a **failed** copy stops the write, so the warning has a window | `R-35/2b` (three rows) | `wipe-write-despite-failed-copy` |
| the failure reason reaching the operator is the parser's | `R-35/3 — …the parser's own message…` | *(readback matrix is ungraded — gap 2)* |
| every store in `DATA_DIR` is read back | eight `R-35/3` rows | *(no mutation harness — gap 2)* |
| nothing found is not success | `verify — …exits 3 (could not look), NEVER 0` | *(as above)* |
| the refuted sentence is absent from source comments | phrase-sweep bound row | probe **K6** |
| the sweep's scope has not silently shrunk | `SCOPE — every named member…` | probes **K7**, **K8** |
| the grading baseline is the code, not a leftover mutation | the grader's startup guard (exit 3) | proven by replanting the residue |

**`sort-ascending` earned its place.** Under an ascending sort *both* file orders keep the oldest 200, so
both trays come back empty and the row asserting the two are **identical** passes — two empty trays agree.
Only the row that names *which ten ids* survive can see it. That is why the first row names the ids instead
of comparing the two runs to each other.

## The multiline search, run before committing — and it mattered again

The sentence that asserted this round's class was:

> *"…the surplus is dropped here instead of after. **Newest-first is the / store's own ordering**, established
> by pushNotification's unshift."*

**It wraps across two comment lines.** A line-based grep for it returns **0**. A multiline search returns
**2**, at `server/index.js:7219–7220`. The same shape as R-34h, one round later, in a different file.

And `docs/r34h-phrase-sweep.mjs` **would not have found it**, because its scope was `docs/` and this
sentence lives in `server/`. Two changes, both graded:

1. **The scope is named, not globbed.** `walkDir(docs)` said "whatever happens to be in that directory",
   which is a convenience rather than a claim. `SCOPE` is now a list, `server/index.js` is on it, and a row
   asserts every member was read and contributed comments — probes K7 and K8 turn it red when a member
   leaves, on a clean tree as well as a planted one.
2. **The R-35 phrases are pinned** alongside the R-34 ones. Probe K6 puts the deleted sentence back,
   wrapped, and the sweep names it at `server/index.js:7242–7243` while a line-based grep still finds 0.

Sweep on the finished tree: **71 files, 9120 comments, 0 offenders.**

## What an adversarial pass found after every row was green

The round reached 78/78 and 21/21 PROTECTED, and then a read-only adversarial pass over the finished lane
found two things. **Both were measured before being acted on**, and the first is a data-losing defect this
round introduced.

### 1 — a failed copy warned, and then wrote anyway, in the same tick

Item 2's whole purpose is that the tray is recoverable. The code took the copy, and if the copy **failed**
it printed

> `*** BACKUP FAILED (…) — the original is about to be lost. Copy it aside now. ***`

and then fell straight through to `saveNotifications()`. **The advice named a window of zero length.**
Worse, the branch can only fire when every record was removed, so `pruned` is non-zero by construction:
there is no state in which the warning prints and the write does not follow it.

Reproduced with `DATA_DIR/backups` occupied by a regular file — twelve well-formed records, `onDisk: 0`
afterwards, the file not byte-identical. **A full disk is the same shape and likelier:** `copyFileSync`
needs the records' worth of blocks and fails, while `writeFileSync` opens with `'w'`, truncating the
original first and then writing two bytes.

**The malformed branch never had this shape** — it `return`s, so nothing writes until the next push, which
is what makes its identical sentence actionable. And `runStoreMigrationOnce`, *thirteen lines below the
code I wrote*, already states the rule: if a required copy fails, nothing runs. I wrote a new consumer of
`backupStoreFile` without following the pattern its neighbours already had.

Fixed: a failed copy sets `wipeCopyFailed` and the write is skipped. The message now says what is true of
this boot — the file is **left intact**, and the **next notification** is what will overwrite it. Three
rows (`R-35/2b`), including a control that the copy really did fail, and the mutant
`wipe-write-despite-failed-copy` which restores the old fall-through.

### 2 — a label stronger than its comparison

`R-35/1c` read *“repaired, KEPT, **and sorts newest**”*. Its fixture is four records: three are pruned by
age and one survives, so `got.ids` is a **one-element array that satisfies every possible ordering**. The
last third of the label was compared against nothing — and `server/index.js` cited that row as the
assertion for *a malformed timestamp must never be the route by which a record is lost*.

The mutant that owned it, `repaired-stamp-oldest`, repairs to 1970 and reddens the row **through
retention, not through sort position**. Any repair value inside the 90-day window would have kept every
row green while breaking the stated property.

Fixed in three places, because weakening the label alone would have left the property unenforced:

- **`R-35/1c` retitled** to what it actually compares — the repair lands inside the retention window.
- **`R-35/1d` added**, where sort position is observable: 201 records, all fresh, so retention drops
  nothing and only the cap can remove one. It asserts the count, the entry that must survive, and the
  entry that must go, in one comparison.
- **`repaired-stamp-in-window-but-old`**, repairing to 89 days: retention spares it, it sorts last, and
  the cap discards exactly it. Graded on the sort limb rather than on retention.
- The sentence in `server/index.js` now cites **both** rows and says which one sees which half.

### 3 — two smaller ones, found by running the thing

**The deploy script reported `<anonymous_script>:1` as the reason a store failed** — node's stack
preamble, not the parser's message. That is what a deploy operator would read at 2am. The probe now
catches and prints the message itself, and the shared `/tmp/.readback.err` is gone with it: one path for
every store and every concurrent run, where a stale line would be reported against a later store.

**And the row I wrote for it pinned V8's exact wording.** It asserted `Unexpected end of JSON input`,
which is what a *different* truncation produces — this fixture yields `Unterminated string in JSON at
position 26`. A row that pins the engine's phrasing tests the engine and breaks on its next release. It
now asserts the property the script is responsible for: the reason names JSON, sits on the FAIL line for
the right store, and is not a stack artefact — and it prints the reason so a reader can see what an
operator would.

### 4 — I contaminated my own grading run, and the harness now refuses to let that happen quietly

I started the mutation grader and edited `server/index.js` while it ran, then killed it. That harness
snapshots the file at startup and restores the snapshot after every mutant — and its `finally` never
executed, so it left `NOTIFICATION_MAX_AGE_DAYS = 100000` in the tree. That is the `no-age-cap` mutant's
value.

**I checked after the kill and reported the tree intact.** I grepped for `/* mutant: */` markers and found
none. That check was blind to exactly this mutant: most of them leave a marker comment, and the ones that
change a bare VALUE leave nothing behind. **I verified restoration by looking for a marker rather than by
comparing against a known-good copy.**

The next grading run snapshotted the mutated file as its baseline and graded 23 mutants against a tree
with retention effectively disabled. It reported 21/23, and both anomalies were artefacts of the
contamination rather than findings:

| verdict | what it actually was |
|---|---|
| `no-age-cap` **UNMEASURED** | its own mutation site was already mutated, so the substitution matched nothing |
| `wipe-write-despite-failed-copy` **WRONG-ROW** | with retention off, the R-35/2b fixture's aged entries are never pruned, the wipe branch never fires, and the row **passed because the state it asserts against never arose** |

And the run closed with its own line — *“`server/index.js` restored byte-identical and verified after every
mutant”* — which was true, and true of the wrong baseline.

**Fixed structurally.** The harness now checks its baseline against **the mutants' own replacement text**
before grading anything — no second list to maintain — and exits **3 (could not look)**, naming the
mutant, rather than grading. Proven both ways: with the residue replanted it exits 3 and names
`no-age-cap`; with the tree clean it grades normally.

It also left `server/.r32-base-index.js` behind, because the sweep it registers on exit does not run when
the process is killed. Removed; it is gitignored, which is why `git status` did not show it.

> **One observation I cannot explain.** In the combined command where I first tested the guard, the
> harness printed a full table with all 23 mutants UNMEASURED (“site occurs 0 times”) and exit 1, instead
> of the guard's exit 3. Re-run step by step with the same residue planted, it exits 3 and names the
> mutant; with the residue removed it grades normally. I have not reproduced that intermediate state and
> I am not asserting a cause for it.

### 5 — the mutation isolation repair

The current harness aborts with exit 3 if the source worktree is dirty. It creates one disposable Git
worktree per run, mutates only that copy, and runs the matrix there. Each mutant is restored in a
`finally`; process-exit cleanup removes only the explicit temporary worktree and parent path. The source
`server/index.js` is compared byte-for-byte after grading and is never the mutation target.

The malformed-timestamp mutant changes the epoch repair back to `new Date().toISOString()`; the exact
250/60 regression goes red. The backup mutant disables the populated-store backup; the 60-id backup row
goes red.

**Defect found and fixed in this repair:** I initially linked the disposable worktree's `node_modules`
to the source dependency directory. On Windows, removing that worktree removed the junction target's
contents too. The tracked source files stayed clean, but the dependency tree did not. The harness now
runs `npm ci --ignore-scripts` inside the disposable worktree and never links or deletes a shared path.

## What is open, named as gaps rather than bounded

1. **`notifications.length === pushedEarly` is untested against `=== 0`.** The two differ only when
   something pushed a notification *before* the load ran, and **no push site is reachable without Odoo** —
   the R-32 harness measured that and says so. A mutant changing it could not be killed, so it is not
   claimed as tested and no mutant pretends otherwise.
2. **`deploy-store-readback.mjs` has a matrix but no mutation harness.** Its sixteen rows are not graded;
   "these rows test something" is not established for them the way it is for the load-path rows.
3. **The backup line is `removed every record`.** A load that removes 249 of 250 still takes no copy.
   Both sides are enforced by rows, but nothing here bounds how much a single boot may prune — it is a
   line, not a limit on loss.
4. **Item 3's change is produced, not applied,** and the runbook's own text was never read. The §-anchors
   and variable names above are stated by description.
5. **This round did not audit R-32.** It merged it to have a subject and fixed three things in it.
6. **The adversarial pass verified 8 of its 21 raw findings; 13 were never verified.** They are not
   dismissed — they were not looked at. Its own report names the four lenses and what each dropped.
8. **The scratch residue-checker I used during the round parses 21 of the 23 `to:` literals by regex.**
   The guard now shipped in the harness reads `MUTANTS` directly and is complete; the scratch one was a
   stopgap and is not part of the round.
7. **Skipping the write on a failed copy buys an interval, not safety.** The next `pushNotification`
   still calls `saveNotifications` and still overwrites. That is the same residual the malformed branch
   has always carried, and it is stated in both places rather than implied.

## Results

`docs/r32-notification-persistence-matrix.mjs` **87/87** (was 59/59) · `docs/r32-persistence-mutation.mjs`
**23/23 PROTECTED** (was 15/15) · `docs/r35-readback-matrix.mjs` **17/17** · `docs/r34h-phrase-sweep.mjs`
**5/5, 0 offenders**. The R-34 lineage still holds on this tree — `r30-vocabulary-partition` **40/40**,
`r34-partition-mutation` **39/39 killed, 1 control, 0 unaccounted**, `r34-vacuous-row-sweep` **9/9**,
`r30-blind-region-mutation` **7/7**. `src/` **byte-identical to `main`**. `server/index.js` is the only
non-doc file changed: **+79 −6**, and every line of it is inside `loadNotifications`.

Three harnesses are red on this tree and were **red at base identically**, so none is this round's:
`gates-neutralisation-matrix` (51/53), `identity-leak-check` and its self-test — the latter two are R-24's
open lane. `live-readcheck` and `odoo-ilike-cert` exit 2 (could not look; they need a reachable Odoo).

**And one that was neither.** `deploy-gate-mutation` appeared in a first sweep as exit 124 — that was my own
600-second timeout, not a verdict. Run to completion it takes **~34 minutes** and exits **3**, which in this
project means *could not find out, which is not a pass*: it reports `2 UNMEASURED across families`. Run at
base and at tip, it is **identical** — `[detect] PROTECTED 8 / REDUNDANT 3 / UNTESTED 0 / UNMEASURED 1` and
`[matter] 7 / 4 / 0 / 1` on both. The two runs took **2044s and 2389s**, and that difference is what says
they were two runs rather than one result read twice.

I built this. I cannot audit it.
