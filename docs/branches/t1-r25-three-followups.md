# Branch — R-25: three R-22b follow-ups (UID 1548 · 1549 · 1550)

**Base:** `main` @ `fe6f284` (deployed) — fetched and confirmed.
**Branch:** `t1/r25-three-followups`. Three items in `server/index.js` and the role store.
**Frozen lane untouched:** no change to `docs/identity-leak-check.mjs` or its self-test (R-24's files).

**Harnesses:** `r25-role-integrity-matrix` **32/32** (new) · `r22b-drift-repair-matrix` **43/43** ·
`r22-capability-vocabulary-matrix` **35/35** · `crm-hotfix-matrix` **132/132**.
**The new harness scores 17/32 at `fe6f284`** — every fix below has a row that fails at base.

`roles.json` was backed up before any test that writes it; every boot in this round ran against an
isolated temp `DATA_DIR` with `SESSION_DIR` separated and `ODOO_URL` pinned unreachable.

---

## R-1 — a non-array `actions` crashed the boot (UID 1550)

**A regression I shipped.** Absent at `72ea8f6`, present from `a5e33a4`, deployed since.

`server/index.js:6909` already dropped corrupt *entries* (`null` / non-object). It never looked *inside*
one, so an entry whose `actions` was a string or an object reached `[...(r.actions || [])]` in the UID
1528 normaliser and threw `is not iterable` — before `listen`. R-13's pre-listen exit made it loud
(exit 1, "cannot serve") rather than silent, which is why it was not worse.

**Measured at base, not reasoned:**

| `actions` value | base `fe6f284` | this branch |
|---|---|---|
| a bare string | **CRASH, exit 1** | boots, named |
| an object | **CRASH, exit 1** | boots, named |
| `null` | boots | boots (`\|\| []` already absorbed it) |

### The choice: NORMALISE — fail-closed, loud, original preserved

Stated rather than defaulted to whichever was easier:

- **Not "refuse to boot".** One mistyped field in one position would take the whole ERP down. R-13's
  pre-listen exit is for states that cannot be served *at all* (a missing session secret); this one is
  recoverable and confined to the position carrying it.
- **`[]` is the fail-CLOSED value** for both fields — no capabilities, no pages. The blast radius is
  exactly the malformed position, in the safe direction.
- **The original is backed up first** (`:7039`, via the existing `backupStoreFile`). This is the half
  that makes normalising safe rather than merely convenient: the UID 1528 normaliser **writes**
  `roles.json` on every boot, so without the copy a typo would be replaced by an empty list and the
  intent behind it lost. *A writer and a crash-on-malformed-read in the same file is a bad pair — and
  so is a writer and a silent normaliser.*
- **Refusing to WRITE was considered and rejected**: it would also block `PUT /roles/:key`, locking the
  operator out of repairing the store through the supported path.

Implemented at `:6933`, one level below the existing entry filter, so everything downstream is covered.

### The neighbouring fields — reported either way

- **`allowedPages`** — same shape, same exposure. Did **not** crash the boot at base (nothing spreads it
  during startup), but it stayed a raw string in the store. Now guarded on the same code path.
- **`company_ids`** — **not a role field at all.** It is an Odoo `res.users` field (`:3539`, `:3567`,
  `:5189`); `roles.json` has no such key on any entry. Nothing to guard, and the brief's mention of it
  is worth correcting rather than quietly satisfying.
- One instance found was a reason to look for a second, and the second (`allowedPages`) was real.

**Honest limit:** the guard covers the two array-shaped fields on the role record. It is not a schema
validator, and no claim is made that every malformed shape anywhere in the store is now handled.

---

## R-2 — "same holder set by construction" was false at runtime (UID 1548)

The server comment at the scan-trigger routes claimed the bypass stayed closed because
`runFirmWideJobs` and `createEngagement` have "the SAME HOLDER SET by construction — admin, ceo, coo,
hr_head, manager". **That described `DEFAULT_ROLES`, which governs only a store that does not yet
exist.** Every deployed `roles.json` already exists, so the claim was about a population the running
system is not in.

**Seed-versus-store for the second round running — and this time it was the CHECK that was confused,
not the change.** The matrix computed *both sides* of its equality from `DEFAULT_ROLES` source lines.

### Proved failing first, as asked

A custom position holding `runFirmWideJobs` and **not** `createEngagement` reaches `scanClosings()`
through `runOverdueScan`, while the direct route `POST /closings/scan` refuses it. Booted twice at base:

```
after 2 boots: runFirmWideJobs w/o createEngagement: [jobs_only]
boot2 printed the CLEAN line : true      ← "0 full-access drift", over the incoherence
boot2 reported it            : false
boot2 DRIFT line             : (none)    ← warnRoleDrift skips isCustom
```

**Nothing reported it.** On this branch the same store yields the finding by name, and the clean line is
withheld.

### `warnRoleDrift` still skips custom positions — and here is what covers them instead

The brief allowed either fixing the skip or justifying it. **It is justified, and forcing custom
positions into that check would be wrong:** `warnRoleDrift` diffs each position against its
`DEFAULT_ROLES` counterpart, and a custom position has none. Comparing one to a seed it never had would
report every custom position as drift forever — noise, not signal.

What was wrong is that "exempt from the seed diff" had silently become "exempt from everything". So the
two checks now divide the space, and the division is written at both sites (`:7510`):

| check | question it answers | population |
|---|---|---|
| `warnRoleDrift` | does a **built-in** still match the code? | built-ins (custom exempt, correctly) |
| `roleStoreIntegrityFindings` (`:7320`) | is the **store self-consistent**, whoever wrote it? | **every** position, custom included |

### The assertion now reads the live store

`r22-capability-vocabulary-matrix` keeps the seed rows — a narrowing there is still a real regression —
but they are **labelled `SEED ONLY`**, and the live-store property is asserted where it can actually be
established. The tracked `server/data/roles.json` is a **pre-migration** store (it carries
`createEngagement`, and no `runFirmWideJobs`), which the matrix now asserts explicitly so nobody
mistakes the file for evidence of the equality. The equality is a property of the store **after boot**,
so it is proved by booting one: `r25-role-integrity-matrix` seeds a real pre-existing store, boots, and
asserts the holder sets match.

---

## R-3 — the leak check never ran on the path that reports success (UID 1549)

Two defects, both measured, and the second was not in the brief.

**1. It sat after the early return.** A store needing no repair took the `!affected.length &&
!drifted.length` branch, printed *"0 full-access drift"*, and returned — **before** the leak check ever
ran. The success path was exactly the path the check did not cover: eighth instance of
could-not-check-reading-as-clean on this project, inside a repair built to close a legibility defect.

**2. It read memory and called it "the saved state".** Its own comment said it *"re-reads the SAVED
state rather than trusting the assignment above"*. It did not — it filtered the in-memory `roles` array
immediately after assigning `FULL_ACCESS_ACTIONS` to the very roles it inspected. Since that set
excludes every grantable name **by construction**, the check could not fail. It was structurally
vacuous, and the comment asserted the opposite.

Both are fixed by one function that **re-reads `roles.json` from disk** (`:7312`, `:7320`) and runs on
**both** paths — the nothing-to-repair path at `:7421`, before the affirmative line, and post-write at
`:7481`.

**Could-not-check is not clean.** `roleStoreIntegrityFindings` returns `null` when the store cannot be
re-read, and the caller reports that as *"integrity NOT verified — this is not a clean result"* rather
than as zero findings. The affirmative line is **withheld** in both the finding case and the
cannot-read case.

**The strip behaviour is unchanged**, as the brief required: the `ALL_ACTIONS` trap still strips rather
than refuses. This round adds coverage, not a different policy.

### A correction to the brief, in its own favour

The brief's stated scenario — *"boot 2 prints 0 full-access drift over a store where `ceo` holds
`resetPassword`"* — **does not reproduce**, and the reason matters. Seeding `resetPassword` onto `ceo`
makes `ceo` **drifted**, so boot 1 takes the repair path and strips it; boot 2's clean line is honest.

And the neighbouring case is not a defect at all: `resetPassword` is in `GRANTABLE_CAPABILITIES`, so an
operator granting it to `manager` or to a custom position is doing something **supported**. Reporting
that would be a false alarm — and a check that cries wolf is how a real finding gets waved through. The
integrity check therefore flags an off-by-default capability **only** on `admin`/`ceo`, which hold what
they hold by rule rather than by grant. There is a must-pass row asserting the legitimate grant survives
and is *not* reported.

The real defect the brief was pointing at is real, and is R-2's: the incoherent capability pair on a
position no check covered.

---

## Proof

Each row fails at `fe6f284` and passes here. `node docs/r25-role-integrity-matrix.mjs` → **32/32**,
exit 0; **17/32 at base** (run in an isolated `git worktree` at `fe6f284`, `node_modules` linked in and
the junction removed with a link-only delete before teardown, so the real tree was never reachable
through it).

| claim | evidence |
|---|---|
| a malformed `actions` does not crash the boot | string and object both reach `listen`; **both crash at base** |
| …and is named, not thrown through | `UID 1550: N malformed array field(s)` naming `manager.actions` |
| …and fails closed | becomes an array with no remnant of the bad value (`allowedPages` shows `[lost]` — a **default restored by the `2026-07-manager-lost` migration**, not the bad value surviving) |
| …and the original is preserved | a `uid1550-malformed-array-field` backup exists before any boot-time write |
| a neighbouring array field, checked | `allowedPages` guarded; `company_ids` **is not a role field** |
| a custom position reaching `scanClosings()` without `createEngagement` is reported | named at boot 2, identified as `(custom)`; **silent at base** |
| the holder-set assertion reads the live store | booted pre-migration store: holders match after boot; seed rows relabelled `SEED ONLY` |
| boot 2 reports a finding rather than printing a clean line | clean line **withheld**; at base it printed |
| the migration still works | UID 1528 affirmative line present; DRIFT line gone; holders still `admin, ceo, coo, hr_head, manager` |
| a healthy store still passes | must-pass row: affirmative line present, 0 findings |
| a legitimate grant is not a false alarm | `manager` keeps a granted `resetPassword`, unreported |

---

## Full regression — 39 pass, 5 skipped, 9 non-zero, none from this round

Each non-zero row was **re-run at `fe6f284`** in an isolated worktree rather than assumed pre-existing:

| harness | branch | base `fe6f284` | verdict |
|---|---|---|---|
| `gates-neutralisation-matrix` | 51/53 | **51/53** | identical |
| `t1-audit-remediation-matrix` | 127/130 | **127/130** | identical |
| `t1-phase-model-matrix` | 7/17 | **7/17** | identical |
| `t1-provisioning-matrix` | 24/26 | **24/26** | identical |
| `t1-r7-round-trip-matrix` | 82/85 | **82/85** | identical |
| `r22-planned-dom-fixture` | exit 1 | **exit 1** | identical — esbuild cannot resolve its own entry point through a percent-encoded path (`Karim%20Hanna`); not a test failure |
| `identity-leak-check` | 61 hits, exit 1 | **61 hits, exit 1** | identical — see below |
| `identity-leak-check.selftest` | exit 1 | **exit 1** | identical — its must-pass "clean tree" row is false while the above is red |
| `deploy-gate-mutation` | non-zero | **non-zero** | the frozen gate lane; another session runs it from this tree |

Skipped and **not** counted as passed: `live-readcheck`, `odoo-ilike-cert`, `rbac-fixture-dump` (reach a
real Odoo host — neither Odoo host is a sandbox); `org-ui-fixture`, `picker-dom-fixture` (long-running
fixture servers, not suites).

## Reported, not acted on — the identity leak check is RED on `main`

Found by the full regression, in another lane's files. **Not touched** (the brief freezes
`docs/identity-leak-check.mjs` and its self-test), and **not caused by this round** — the files and the
fixtures are byte-identical to `fe6f284` here, and nothing this round changes is in that check's scope.

R-23 (`1a85331`, now in `main`) expanded the checker's `SCOPE_SPEC` to sweep the `docs/fixtures/`
**directory** — the right call, and it immediately found what it was pointed at:

```
LEAK  docs/fixtures/README.md            addr=1 local=6  seg=10
LEAK  docs/fixtures/odoo-fixture.json    addr=6 local=6  seg=10
LEAK  docs/fixtures/prod-accounts.json   addr=6 local=6  seg=10
RESULT: 61 identity hits in scope, under per-channel controls that passed
```

Both rows in the regression trace to this: the check exits 1, and its self-test fails on the must-pass
"a clean working tree reports zero" row, which is now false. **The instrument is working; the tree is
not clean.** This is the UID 1381 sweep — R-24's subject — so it is theirs to clear, but it is worth
stating plainly that `main` currently ships a red identity check rather than leaving it inside a
"pre-existing failures" bucket. A directory added to a scope is only a win once the directory is clean.

---

## Rules of engagement — compliance

- **Line numbers verified at tip** by grep, not recalled.
- **`roles.json` backed up** before any writing test; every boot used an isolated temp `DATA_DIR`.
- **Seed-versus-store asked before every assertion** — that is what produced the `SEED ONLY` relabelling
  and the pre-migration-store row.
- **Counts asserted in the same expression as the predicate** (e.g. the two wiring sites of
  `reportRoleStoreIntegrity` asserted as `2`).
- **No completeness claims** — the malformed-field guard covers two named fields, not every shape.
- The brief was corrected twice, in both directions, and the corrections are above rather than absorbed.

## Files

| file | change |
|---|---|
| `server/index.js` | UID 1550 malformed-array-field guard + pre-write backup; `roleStoreIntegrityFindings` / `readRoleStoreFromDisk` / `reportRoleStoreIntegrity` wired on both boot paths; the false "by construction" comment corrected; `warnRoleDrift`'s custom-position exemption justified and its coverage named |
| `docs/r25-role-integrity-matrix.mjs` | new — 32 assertions, booting the real server |
| `docs/r22-capability-vocabulary-matrix.mjs` | seed rows relabelled `SEED ONLY`; live-store and runtime-check rows added |
| `docs/r22b-drift-repair-matrix.mjs` | affirmative-line assertion anchored on the stable text; new on-disk re-read row |
