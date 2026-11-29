# R-23 — four small P2 fixes, one round

**Branch:** `t1/r23-four-p2` off `main` @ `72ea8f6`.
**Closes:** UID 1516 · 1520 · 1498 · 1527.
**R-22's branch (`a5e33a4`) was not touched** — it is unmerged and under audit.

---

## Measuring the premise before acting on it is now a standing step

**Three briefs in a row have restated a measured finding with the condition it was measured under
dropped**, and measuring first is what caught all three:

| brief said | what was measured |
|---|---|
| the NODE_ENV stack-trace disclosure is live | true in **development**, false in deployed production |
| `scan-overdue` is open to any staff account | it required **`createEngagement`** |
| the gate passes a plaintext secret with exit 0 | true **only with `:200`'s FAIL neutered**; the shipped gate exits 1 |

Each is the same shape: a conditional finding restated unconditionally. UID 1498's ticket said
*"untested, not broken"*; by the time it reached a brief, "untested" had become "broken". **The
qualifier is the finding.** Verifying it costs minutes and has changed the work in all three rounds.

---

## R-1 — a hanging child produced no verdict (UID 1516)

`execFileSync` without `timeout` waits forever, so a gate or harness that never returns stopped the
whole matrix with no row, no verdict and no error. Silence from a run that legitimately takes 35 minutes
is indistinguishable from slowness, so nobody investigates. Reachable rather than hypothetical: the
value scan's `walk()` follows symlinks (R-17), so a symlink loop in `dist/` reaches it.

**The brief said "both" calls. There are three** — `parses()` had no timeout either. The undercount is
the point: the ones nobody lists are the ones that keep a property from holding.

**The numbers are measured, not picked.** On this machine `deploy-gate-values.mjs` 43 s,
`deploy-gate-shapes.mjs` 61 s, one gate run 1.6 s → harness 300 s, gate 60 s, parse 10 s. Far above
normal variance, far below the length of a matrix run.

An expiry is `cannot-run` with a named reason, checked **before every other branch**: a gate that never
returned has not refused anything, and its partial output must not be read as though it had.

### The fixture that did not hang, and the assertion that caught it

The first "a harness that never returns" row used `await new Promise(() => {})`. That does not hang —
node detects the unsettled top-level await and **exits 13 immediately**. The row came back
`cannot-run: exit 13, no summary line`: the right verdict for entirely the wrong reason. Only the regex
on the *reason* caught it. It is now a blocking `Atomics.wait`.

---

## R-2 — the leak self-test wrote a real surname (UID 1520)

Three things were wrong and each needed its own fix:

- `docs/.r21-<tag>.tmp.mjs` was **neither gitignored nor in `SCOPE`**. Both were needed: gitignoring
  alone leaves the file invisible to the very checker whose job is to find it.
- **`docs/fixtures/` was outside `SCOPE` while the comment two lines above claimed fixtures were
  covered** — and it is the highest-scoring directory in a tree-wide sweep.
- The header claimed *"no token is written anywhere."* False. The blinding transform is token-free — it
  inserts two `.clear()` calls — but **the file it writes is a verbatim copy of the source**, tokens and
  all. The claim described the transform and was read as describing the code. Now corrected to say what
  the code does.

### SCOPE expands rather than enumerates — the same move as R-22's `planned` field

```js
const SCOPE_SPEC = [ …files…, "docs/fixtures/", "docs/.r21-*.tmp.mjs" ];
export const SCOPE = SCOPE_SPEC.flatMap(expandSpec);   // "/" sweeps a dir, "*" globs
```

A fixture added next week is covered without anyone remembering. **This and R-22's `planned` field are
one pattern**: when a brief asks for coverage or a generalisation, encode the *property* rather than
the instances. A list nobody updates is exactly how "fixtures are covered" came to be written above a
scope containing none.

### What the widened scope surfaced — reported, not cleaned

| file | addr | local | seg | total |
|---|---|---|---|---|
| `docs/fixtures/README.md` | 1 | 6 | 10 | 17 |
| `docs/fixtures/odoo-fixture.json` | 6 | 6 | 10 | 22 |
| `docs/fixtures/prod-accounts.json` | 6 | 6 | 10 | 22 |
| | | | | **61** |

**The number the decision turns on: SIX PEOPLE.**

- distinct addresses matched anywhere: **6**
- distinct local-parts matched anywhere: **6**
- union — the working answer for "how many people": **6**
- distinct segments: 10 — these are *fragments* of those six local-parts, not additional people

61 hits is 6 people counted across 3 files and 3 channels, not 61 problems.

**Derivability:** every one of the 61 is derivable from `8bd2a3f` **by construction** — the instrument
can only match a token it derived from that revision (21 addresses, 16 locals, 20 segments). So the
derivable count is not the interesting number. **The blind spot is: a person absent from `8bd2a3f` is
invisible to this instrument, and no number here bounds how many that is.** That is the open half of
UID 1381, and it is why the earlier note recorded three real addresses that are not derivable.

### What UID 1381's round will do, and the bound on what it can promise

**Decided by the operator, recorded here, NOT built this round** — it needs a merged tree, and the
fixture files it would clean are the ones the red-by-design row below is currently holding open.

- **An operator-supplied identity list, treated as an INPUT rather than derived.** The six names live in
  a file on the operator's side.
- **The derivation stays, as a second source.** A name the derivation finds that the list omits is a
  finding **about the list** — not a reason to trust the derivation over it.
- **Why a human-maintained list is acceptable here specifically**, when this project distrusts them
  everywhere else: R-21's per-channel control means a list too narrow to match anything **fails loudly
  rather than reporting clean**. The failure direction is the one this project requires, and that is the
  whole reason the usual objection does not apply.

**THE BOUND, and it belongs in writing before anyone promises more: the sweep cleans the WORKING TREE,
NOT THE HISTORY.** Those six addresses remain in past commits. Rewriting is not available — it would
change the SHAs of the six frozen audit tips that every audit report references. So the honest claim is
that the sweep **stops a new reader finding them in current files; it does not remove them from the
repository.** That is the same trade already accepted for the thirty-five commit-message occurrences,
made explicit here so the next round does not restate it as removal.

### Red by design, and it must stay that way

The checker now exits 1 and the self-test is 20/21. **Both are the round working, not breaking.** The
failing row prints `<-- UID 1381: real, in docs/fixtures/, reported not cleaned` so nobody reads it as a
regression. **Making it green would mean putting the fixtures back out of scope.** Do not soften it
while 1381 is undecided — an open decision held in the codebase is one nobody has to remember.

---

## R-3 — the raw arm (UID 1498)

**Measured at the base tip, run from inside `docs/` so `REPO_ROOT` resolves:**

```
PLAINTEXT in a comment (raw arm, :200)      exit=1  verdict=FAIL  arm=:200 RAW
PLAINTEXT as a bare string (raw arm, :200)  exit=1  verdict=FAIL  arm=:200 RAW
```

`bad()` sets `FAIL=1`; the script ends `exit $FAIL`. **The arm already reaches the exit status. Nothing
in the gate was changed, because nothing in the gate is broken.**

*(My first attempt wrote the base blob to `/tmp`, where dotenv cannot resolve, and all three cases
refused for the wrong reason — the same trap as R-20, caught by the arm column reading `(neither)`.)*

### The deliverable is the missing test, and why the second row is the one that matters

| | real gate | `:200`'s FAIL neutered |
|---|---|---|
| RAWARM prints FAIL | PASS | PASS |
| **RAWARM took the RAW arm, not `:202`** | PASS | PASS |
| RAWARM gate result is non-zero | PASS | **FAIL** |
| RAWARM does not say PASS | PASS | **FAIL** |

**Every pre-existing leak row feeds the bundler-EMITTED form, which takes the sibling arm at `:202`.
That is precisely why not one of them moves when `:200` breaks** — and it is why the second row exists
rather than being a detail of how the test works. Without it, this new block could pass through `:202`
and leave `:200` untested: the original defect reproduced one level up, inside the fix for it.

The scenario writes the sentinel **verbatim** rather than through the bundler; that is what makes
`enc=0` and selects `:200`.

### The mutation matrix after the fix — and why it still fails, for a different reason

`credential in artifact` under `matter`: **UNTESTED → PROTECTED**. **`UNTESTED 0` in both families.**
UID 1498 is closed: the RAWARM rows are what notices.

```
[detect]  PROTECTED 8  REDUNDANT 3  UNTESTED 0  UNMEASURED 1
[matter]  PROTECTED 7  REDUNDANT 4  UNTESTED 0  UNMEASURED 1
FAIL(3): 2 UNMEASURED across families
```

**The exit moved from 1 to 3, and the difference is the point.** Exit 1 means *nothing protects these
checks* — that is gone. Exit 3 means *could not find out*, and it is a **different row for a different
reason**: `value scan ran at all` in both families, whose scenario is `() => null` because exercising it
needs a mutation of the node block composed with the arm mutation — a third family that has never been
built. That row was UNMEASURED before this round and is unchanged by it. Nothing regressed; the louder
of the two failures was removed and the quieter one remains, correctly reported as its own exit code.

---

## R-4 — the Complete button (UID 1527)

The brief warned that a one-line change mirroring only the third limb would produce a new
disagreement. **The trap turned out to be somewhere else: the client already had a three-limb mirror.**

`canActOnSelectedTask` was already admin/ceo ∨ `assignEmployees` ∨ assignee-membership. The Complete
button read `canCompleteTasks && canActOnSelectedTask` — and **the extra conjunct was the entire
disagreement.** Removing a conjunct can only widen what the button offers, so **nobody who could
complete a task before loses it.**

### The siblings — two more copies, keyed on the capability

`ProjectsView` gated the bulk-complete bar and the per-row selection checkbox on `canCompleteTasks`
too. Fixing only the task panel would have left the identical defect twice over, which is this
project's most repeated shape. So the rule now lives in **one** place:

```js
export function mayActOnTask(user, task, flags = {})   // src/lib/permissions.js
```

One definition, three call sites. A rule with three copies is three rules that will drift.

### The three limbs, and the one deliberately not mirrored

| limb | mirrored? |
|---|---|
| 1 — client tenancy | **No, deliberately.** A `client` reaches tasks only through the portal, which never renders these controls. |
| 2 — `assignEmployees` **and** `callerMayEditTask` | **First half only.** The second resolves the task's project against `callerAuthorityScope`, a server-side set the browser is never sent. |
| 3 — membership of the task's `user_ids` | **Yes, exactly.** |
| plus admin/ceo | Yes — `accountCan` short-circuits true server-side. |

**Limb 2's remaining difference is pre-existing and stated, not introduced.** An `assignEmployees`
holder sees the control on a task whose project lies outside their authority, and the server refuses
with `AUTHORITY_ERROR`. The same expression already governed the post-update and upload controls.
Closing it needs the authority scope on the client — a **data** change, not a predicate change, and its
own round.

### The four combinations

| assigned | holds capability | client shows | server accepts | agree |
|---|---|---|---|---|
| yes | yes | true | true | yes |
| yes | no | true | true | yes |
| no | yes | false | false | yes |
| no | no | false | false | yes |

Both directions of UID 1527 are closed: assigned-without-capability no longer hides a button the server
would honour, and capability-without-assignment no longer shows one it refuses.

### Could `completeOwnTask` go now? — asked, answered, not acted on

**Yes, as far as the client is concerned.** After this round nothing gates behaviour on it: the three
former readers are converted and the server never consulted it. It remains in the vocabulary because
the brief said it stays, and removing it is a vocabulary decision rather than a behavioural one. The
one caveat worth carrying: `SELF_SCOPED_ACTIONS` still names it as a carve-out from
`capabilitySubsetError`, and the role-capability-edit path still requires holding it to grant it — so
its removal is not a pure deletion even now.

**Operator decision: leave it, and remove it with the UID 1450 work**, where the role-edit path is being
reasoned about anyway. Taking it out now would be a third partial change to the same area.

---

## Proof

| harness | at `72ea8f6` | on this branch |
|---|---|---|
| `deploy-gate-values.mjs` | 96/96 (no RAWARM rows) | **100/100** |
| `deploy-gate-values.mjs` vs a `:200`-neutered gate | n/a | **98/100, exit 1** — the rows fire |
| `deploy-gate-shapes.mjs` | 68/68 | **68/68** |
| `r23-task-write-agreement-matrix.mjs` | **10/18** | **18/18** |
| `deploy-gate-mutation.mjs` self-tests | 11 cases | **13 cases**, both timeout rows added |
| `deploy-gate-mutation.mjs` matrix | exit 1, `credential in artifact` UNTESTED | **exit 3**, that row **PROTECTED**, `UNTESTED 0` |
| `identity-leak-check.mjs` | exit 0, fixtures invisible | **exit 1 — 61 hits, by design** |
| `identity-leak-check.selftest.mjs` | 21/21 | **20/21 — by design, names UID 1381** |

Base runs stash **only the source files**, keeping the harness, so the same instrument runs both sides.

---

## Limits, stated

- The agreement matrix measures the **client** (the real `mayActOnTask` is imported and evaluated) and
  **reads** the server (`actorTaskWriteDenial` cannot be imported and its limbs make live Odoo calls).
  The server's source *shape* is asserted — three limbs, exactly one capability, no `completeOwnTask` —
  so a fourth limb or a new capability check turns the table red rather than letting it quietly
  describe a server that has moved.
- Limb 2's editability half is not mirrored, and that difference is real and remains.
- The timeout values are measured on **this machine**. A much slower machine could expire a legitimate
  run — which would report UNMEASURED, the loud direction, not a false verdict.
- No claim is made that three timeouts are all the unbounded waits in the tree; three is what this file
  had.
