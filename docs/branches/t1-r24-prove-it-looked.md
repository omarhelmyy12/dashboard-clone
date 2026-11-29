# R-24 — the checker cannot prove it looked

**Branch:** `t1/r24-prove-it-looked` off `main` @ `fe6f284`.
**Closes:** UID 1553 · 1554 · 1555. **Makes UID 1381 buildable properly.**
Touches `docs/identity-leak-check.mjs`, a new matrix, and `.gitignore`. **No `server/index.js`, no role
store, no drift repair** — R-25 owns those.

---

## The round in one line

R-21 proved the detector can still **see**. R-23 widened **what it looks at**. Nothing proved it was
still **looking** — and a checker that opens nothing and finds nothing prints the same thing as a clean
tree.

---

## The strongest lesson is a false green in this round's own harness

The mutation that was supposed to make the reader skip a file **hit the wrong loop**, and one of the two
mutations that did so **passed anyway, for the wrong reason**.

`identity-leak-check.mjs` has **two** `for (const f of SCOPE)` loops — the dirty-state control and the
working-tree sweep. `String.replace` with a non-global regex takes the first. So:

- the *skip one file* mutation weakened the **control** loop → the run exited 1, and the row failed
  loudly. Fine: a loud failure gets investigated.
- the *read zero files* mutation blanked the **control** loop → every channel found nothing → the
  per-channel control aborted with **exit 2**. The row asserted exit 2. **It passed.** It was testing the
  control-failed path while claiming to test the coverage assertion.

`body !== SRC` proves *something* changed; it cannot prove the **intended** thing changed. Both fixes:

```js
const mutant = (transform, expect) => { …
  if (expect && !body.includes(expect)) throw new Error("mutation applied but not at the intended site"); }
```

and the callers now assert the **abort reason** in the output, not the exit code alone:

```js
check("…it is the COVERAGE abort, not the control abort", true,
  /ABORT \(exit 2\): read \d+ of \d+/.test(r.out) && !/CONTROL FAILED/.test(r.out));
```

**Two paths sharing an exit code are one event to anyone reading a status.** That is the same defect the
round is fixing, occurring inside the instrument built to prove the fix.

---

## R-1 — an unexpandable scope entry fails the run (UID 1553)

`expandSpec` ended both branches with `catch { return [] }`. A typo, a moved directory or a permission
failure produced no files, no message and no failure — and a scope resolving to nothing finds nothing,
so the run printed `RESULT: 0` and exited **0**.

**Measured, both sides, by renaming the real directory:**

| | `docs/fixtures/` renamed away |
|---|---|
| base `fe6f284` | **exit 0** — silently clean |
| this branch | **exit 2** — `scope entry \`docs/fixtures/\` could not be expanded: no such directory` |

**Exit 2 is scope integrity, kept apart from exit 1 (identities found).** "I could not look" and "I
looked and found something" need different responses; one non-zero code makes them the same event.

### The sibling the brief did not name

The working-tree sweep printed `SKIP (absent)` and carried on. A moved **file** vanished exactly as
silently as a moved directory, one stage later. Explicit entries are now validated during expansion, and
a file that disappears between expansion and read aborts rather than being skipped.

### The exception, stated rather than discovered

**A glob matching nothing is not an error.** `docs/.r21-*.tmp.mjs` is scratch that is normally absent, so
zero matches is its healthy state — but its **directory** must exist. An entry naming a *place* is
checked; an entry naming a *pattern* is not required to hit. There is a test for this so the distinction
cannot be quietly lost.

### Other `catch`es in the file, checked as the rules require

Four remain, all in the derivation, all `catch { continue }` over `git show <old-rev>:<file>` — a file
that postdates the reference revision is *expected* to fail there. They are not the same class, and they
sit behind R-21's per-channel control: if the derivation came back empty, every channel would report
zero against the dirty state and the run would abort before reaching the working tree.

---

## R-2 — recurse (UID 1554)

The sweep was one level deep and said nothing about it. A fixture in `docs/fixtures/sub/` was invisible
in exactly the way this file exists to prevent.

**Recursing was chosen over documenting a depth limit**, because a documented limit is still a hole
someone has to remember — and "state the depth" is how "fixtures are covered" came to sit above a scope
containing none. Proven: a file placed in `docs/fixtures/sub/` appears in the read list and the resolved
count grows by exactly one.

---

## R-3 — assert the coverage (UID 1555)

The run now ends with a coverage section: how many files the scope resolved to, how many were actually
opened, and **the list of every one**. The count catches ZERO; the list catches WRONG.

**The floor is derived, not hardcoded** — it is `SCOPE.length`, the number the scope itself resolved to,
asserted in the same expression as the zero check so neither can pass on an empty set. A hardcoded floor
would be a list, and this file has been wrong about lists twice already.

```
=== 4. COVERAGE ===
  scope resolved to : 9 file(s) from 8 spec entr(ies)
  files actually read: 9
      read …  (one line per file)
  COVERAGE OK — every one of the 9 scoped file(s) was opened and swept.
```

---

## Proof

| | at `fe6f284` | on this branch, rebased onto `efbd221` |
|---|---|---|
| `r24-scope-integrity-matrix.mjs` | **6/25** | **28/28** |
| `identity-leak-check.mjs` on the real tree | exit 1 (dirty by design) | **exit 0** — R-26/R-27 cleaned the fixtures |
| `identity-leak-check.selftest.mjs` | 20/21 | **21/21** |

Base runs stash **only** the checker, keeping the matrix, so the same instrument runs both sides.

**The red-by-design row is load-bearing again.** The branch doc for R-23 claimed that making it green
would require putting the fixtures out of scope. That claim was false at the time — renaming the
directory made the whole run green. It is now true: a rename fails the run.

### The rebase inverted two of this matrix's own assertions

R-24 was built while the tree was **dirty by design** and UID 1381 was open, so two rows asserted the
checker exits **1**. R-26 and R-27 then cleaned the fixtures, and those rows went red **on a tree that
had improved**.

They were asserting the *tree's* state, not this matrix's subject. Rewritten to assert what the matrix
is actually about — **the checker LOOKED**: exit 0 or 1, and specifically **not 2**. The leak count
belongs to the checker's own self-test, and the must-pass control is now "a clean tree with a correct
scope still passes its own self-test", which is stronger and does not decay when the tree changes again.

**Third time on this project that an expectation inverted under a later round.** The general form: a
control that encodes the current state of the thing under test will go red when that thing gets better.

### What this round does NOT close — UID 1578, recorded as its successor

A scope entry that resolves to **zero files is still not an error.** `git mv docs/fixtures/* docs/testdata/`
leaves the directory present but empty, so `walkDir` returns `[]`, the entry expands to nothing, and the
run reports `COVERAGE OK` and exits 0 — with the moved files still in the repository, byte-identical.

Narrower than it sounds: a fresh clone cannot reach it, because git does not track empty directories and
prunes them. It is reachable in **the operator's local working tree**, which is exactly where a
pre-commit gate would consult it. Not fixed here; recorded so the next round has it.

**The must-pass control is first in the matrix**, not last: the unmutated checker on the real tree must
still exit 1 with full coverage, or every negative result below it is meaningless.

---

## Limits, stated

- **`walkDir` follows whatever `readdirSync` returns**, including symlinked directories. A symlink loop
  inside a scoped directory would recurse until the stack gives out. No such symlink exists under
  `docs/fixtures/` today; nothing prevents one.
- **Coverage asserts files OPENED, not bytes read or content understood.** A file read and swept with a
  broken pattern still counts as covered — that is R-21's per-channel control's job, not this one's.
- **Exit 2 now has two producers** — the per-channel control and the coverage assertion. They print
  different aborts, and the matrix asserts *which*, but a caller reading only the code cannot tell them
  apart. Documented rather than fixed: they are both "could not look", and splitting them further would
  trade one indistinguishability for a numbering scheme nobody remembers.
- **No completeness claim.** This says the scope resolves, the sweep recurses, and every resolved file
  was opened. It does not say the scope is the *right* scope.
