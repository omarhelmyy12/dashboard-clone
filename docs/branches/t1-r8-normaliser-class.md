# R-8 / R-1 — the normaliser class

**Branch:** `t1/r8-normaliser-class` · **Base:** `3228e76` (frozen tip of `t1/r7-round-trip`)
**Harness:** `docs/normaliser-matrix.mjs` · **Node:** v24.11.1 · **Result: base 14/21 → branch 21/21**

---

## The invariant

> The lookup key and the stored value must be produced by the same function.

Five sites searched on a **raw** value while the write path stored a **normalised** one, so a value that
*would* normalise onto an existing row failed to match it and the create branch ran.

## What the fix actually is: LOOKUP-ONLY

Worth stating plainly, because it changes what had to be proven.

Every `executeOdoo` write already runs `neutraliseRecordFields` (`server/index.js:1924`), and
`res.partner.name` / `crm.tag.name` / `project.task.type.name` / `res.users.login` are neither prose
(`RECORD_PROSE_FIELDS`) nor opaque (`OPAQUE_RECORD_FIELDS`). So **the store already held
`denyRecordControls(value)` before this branch.** The defect was never in what was written — it was that
the lookups searched something else.

Consequences:

- The fix moves each **lookup** onto `denyRecordControls`. No write path changed.
- `norm()` was **not** patched to duplicate `denyRecordControls`'s character set — there is no second
  list to keep in sync. The lookup calls the write path's own function.
- **Acceptance #6 ("nothing stored changed") holds by construction**, not by care — and is *measured*
  below rather than asserted.
- The controls fall out of the invariant instead of being special-cased: tab → 1 row (Cc is stripped on
  both sides), NBSP → 2 rows (Zs is stripped on neither), case → per-site (below).

## The seven sites

| Site | Line | Op | Symptom before |
|---|---|---|---|
| `ensureClientPartner` | 2179 | `=ilike` | duplicate `res.partner` → **tenant fragmentation** (the blocker) |
| `resolveTagIds` | 1055 | `=` | duplicate `crm.tag` |
| `findOrCreateTaskStage` | 2436 | `=` | duplicate `project.task.type` **per period** |
| `ensureCrmTag` | 5267 | `=` | duplicate `crm.tag` |
| `PATCH /tasks/:id` | 6751 | `=` | **over-refuses** — 404 on a stage visibly on the board |
| `/portal/prepare` | 7299 | `=` | **over-refuses** — duplicate-login rejection swallowed into `create_failed` |
| `engagement.clientName` | 3269 / 3324 / 7906 / 7910 | — | two normalisers: C-1 client can't see own engagement, C-2 visible-but-not-editable |

`/portal/prepare` additionally no longer returns **200 with credentials for a login that does not
exist**. A genuine create/lookup failure now surfaces as 502. That route already had one silent failure
mode (a returned password that is never applied, still open) and it is the path that runs when the first
real client is onboarded.

`callerAuthorityScope` (`:3269`) built its haystack with the partial normaliser while
`callerMaySeeEngagement` used `containmentKey`; both sides now use `containmentKey`. The
`GET /engagements` comment at `:7925` claiming *"one normaliser on both sides"* is now true of the whole
handler — `:7910`, fifteen lines above, used to do the opposite.

## Per-site case behaviour (a correction to the acceptance criteria)

The criterion "case-only control still yields one row" holds **only for `=ilike`**, i.e. only
`ensureClientPartner`. The five `=` sites are **case-sensitive**: `"casetag"` and `"CaseTag"`
legitimately produce two rows, **before and after** the fix. `denyRecordControls` does not fold case,
and nothing in this branch changes that. The harness asserts each site's own expected behaviour; a site
whose case behaviour *changed* between base and branch would be a finding. None did.

## Proof

`docs/normaliser-matrix.mjs` — loopback mock + the **real** `server/index.js`, following
`docs/t1-normalizer-partnerid-matrix.mjs`. Never contacts `144.21.58.183`.

**Not a transcription.** The fix turns on whether `=ilike` matches *across* a character the write path
strips; a transcription of the server's own logic would only restate the assumption. The mock implements
Odoo's matching semantics (`=` case-sensitive exact; `=ilike` case-insensitive with `%`/`_` wildcards and
every other character literal) and the real server drives it over HTTP. Assertions read **recorded
`execute_kw` args and mutations**, not status codes.

| Assertion | base | branch |
|---|---|---|
| PRECONDITION writes reach Odoo | PASS | PASS |
| R1a TAB name → ONE `res.partner` | **FAIL (2)** | PASS (1) |
| R1a no duplicate partner minted | **FAIL (1)** | PASS (0) |
| R1a lookup pattern carries NO tab | **FAIL** (`"Nexora\tHoldings"`) | PASS (`"Nexora Holdings"`) |
| R1b `Data Collection` → ONE stage row | PASS | PASS |
| R1b `Internal Review` → ONE stage row | PASS | PASS |
| R1b **TAB stage → ONE row across 3 periods** | **FAIL (3)** | PASS (1) |
| R1b stage lookup carries NO tab | **FAIL** (`"Field\tWork"`) | PASS (`"Field Work"`) |
| R1b TAB tag → ONE `crm.tag` row | **FAIL (2)** | PASS (1) |
| R1b PATCH stage-move by own name | PASS | PASS |
| R1b task actually moved (recorded write) | PASS | PASS |
| R1b portal/prepare legit → 2xx | PASS | PASS |
| R1b portal/prepare legit → user exists | PASS | PASS |
| R1b portal/prepare dupe not swallowed | PASS | PASS |
| R1c client sees own engagement | **FAIL (0)** | PASS (1) |
| CONTROL NBSP stays TWO | PASS | PASS |
| CONTROL case on `=` site stays TWO | PASS | PASS |
| CONTROL `=ilike` lookup recorded | PASS | PASS |
| CONTROL partner count unchanged | PASS | PASS |
| STORED create vals unchanged | PASS | PASS |
| **total** | **14/21** | **21/21** |

### The per-period stage defect reproduces as a real ROW COUNT

An earlier revision of this harness could only evidence the stage site through the recorded lookup
value, because its fixture stage names (`Data Collection`, `Internal Review`) contain **no stripped
character** — `denyRecordControls(name) === name`, so the base lookup matched fine and the rows passed
at base. That is a property of the fixture, not a limit of the defect.

The fixture now declares a stage named **`"Field\tWork"`**. The store holds `"Field Work"` (Cc → space);
the base `=` lookup carries the tab, misses its own row on every period, and mints another:

```
base    project.task.type rows named "Field Work" = 3   (one engagement, three due months)
branch  project.task.type rows named "Field Work" = 1
```

That is the operator-visible symptom — a Kanban board with three identical columns — as a **count**, not
an inference. The two clean-named stages are retained as **no-regression** rows (they pass at base too,
and the fix must not split them); they are deliberately not evidence of the defect.

### `/portal/prepare` — which path is covered, and which is NOT

**Covered:** the legitimate path (a new email provisions a portal login, 2xx, `res.users` row created),
and the duplicate-email path, which on branch resolves through **`existing_user`** — the fixed lookup
finds the login it previously missed, so no create is attempted at all. That is the intended behaviour
and is what the fix does.

**NOT covered:** the **create-rejection** route. Odoo's unique-login constraint firing on a `create`,
whose rejection was swallowed into `create_failed` at `:7305`, is not exercised by this harness — the
mock accepts every create, and with the lookup fixed the server no longer reaches that branch on a
duplicate. So the new 502 surfacing is asserted by **contract** ("never 200-with-credentials for a
login that does not exist") rather than by driving a real constraint violation.

Closing that gap needs a mock that enforces the unique-login constraint and a way to reach the create
branch with the fixed lookup in place. Flagged rather than left implicit, because `/portal/prepare` is
the route that runs when the first real client is onboarded and it already carries one other silent
failure (a returned password that is never applied — pre-existing, untouched here).

### Acceptance #6, measured

Create vals captured per model, base vs branch:

```
res.partner        base ["Nexora Holdings"]  branch []
crm.tag            base ["Priority Client","Nbsp Tag","Nbsp Tag","casetag","CaseTag"]
                   branch ["Nbsp Tag","Nbsp Tag","casetag","CaseTag"]
project.task.type  base ["Data Collection","Internal Review"]  branch (identical)
res.users          base ["Nexora Holdings"]  branch (identical)
```

**No novel stored form on the branch.** The branch simply stops *emitting* the duplicate creates: the
lookups now find the existing rows. Values are byte-identical in form; only the redundant creates
disappear.

### Method — three harness corrections, recorded because each produced a false reading

The harness had to be corrected three times before its base run was valid evidence. Recorded in full
because two of the three produced *passing* rows, which is the failure mode this bar exists to prevent.

1. **Three assertions passed against an endpoint that does not exist.** The first draft posted to
   `POST /integrations/odoo/crm/tags`. There is no such route — the tag sites are driven by
   `POST /integrations/odoo/crm` (`resolveTagIds`, field `tagNames`) and `POST /services`
   (`ensureCrmTag`). Every tag row returned 400 and *passed*, because the seeded row was already
   present and the assertion only counted rows. **Caught by checking the route existed, not by reading
   the result** — the result looked fine. The lesson generalises: a green row proves nothing until the
   code path is proven to have run, which is why the harness now opens with a PRECONDITION row that
   asserts a create actually landed.
2. **The fixture never exercised the blocker.** The engagement's `clientName` was seeded as the already
   stored form, so `ensureClientPartner` had nothing to normalise and `R1a` **passed at base** — the
   exact false-negative that would have shipped an unproven fix. `res.partner` create vals were `[]`,
   which is what exposed it. Fixed by seeding the TAB form.
3. **The mock returned many2one fields in the wrong shape.** Odoo returns `[id, display_name]`; a
   `create` sends a bare id. The mock stored the scalar verbatim, so `Array.isArray(task.project_id)`
   was false and `PATCH /tasks/:id` answered **409 "that task has no project"** — the stage-move
   assertion was untestable and read as a product failure. The mock now resolves many2one on the way
   out.

A fourth, smaller one: the stage rows initially passed at base because the fixture's stage names
contained no stripped character (see above). Corrected by declaring `"Field\tWork"`.

### Reproducing

```
node docs/normaliser-matrix.mjs                                  # branch: 19/19
git checkout 3228e76 -- server/index.js && node docs/normaliser-matrix.mjs   # base: 14/19
git checkout HEAD -- server/index.js
```

---

## Findings logged (not fixed here)

### F-1 — `rejectNonTestServerWrite` matches a representation, not the value (LOW)

`rejectNonTestServerWrite` does `.includes("144.21.58.183")` on the whole URL **string**. That is why
`http://127.0.0.1:PORT/144.21.58.183` satisfies it — the test-host string sits in the *path*. Same class
as the rest of this workstream: **a guard over a representation rather than the thing itself.** A
hostname like `144.21.58.183.example.com` would also pass. No attack path (the value is env-controlled),
hence low severity.

**Invariant:** parse the URL and compare `new URL(x).hostname`, don't substring the whole string.

> ⚠️ **COUPLING — read before fixing.** *Every* harness in `docs/*.mjs` depends on this behaviour to
> point the real server at a loopback mock while writes stay enabled. Fixing the guard properly
> **breaks the entire test suite silently** — the harnesses would 403 on every write and report a green
> table over gates that never executed. Whoever fixes it must update the harnesses in the same change
> (e.g. an explicit `ODOO_ALLOW_WRITES_HOST` for loopback, asserted to be loopback).

### F-2 — worktree `node_modules` are hardlinked to the shared npm cache (INFO)

Deleting an entire build worktree freed **~0 GB**. Pruning scratch to reclaim disk does not work here and
will waste an afternoon. All Claude session scratch totalled 40 MB; the space was elsewhere.

### F-3 — Git-Bash `df` disagrees with Windows on free space (INFO)

`df -h /c` reported **1.5 GB** free while `Get-CimInstance Win32_LogicalDisk` reported **14.6 GB** on the
same volume. WMI is authoritative. A `df` reading alone should not be used to declare a disk emergency.

**Resolution for this branch:** the build was relocated to `D:` (415 GB free) rather than fighting `C:`.
`C:` remains genuinely tight (~14 GB of 449 GB, mostly OneDrive + Windows) — worth attention, unrelated
to this work.

---

## Not in scope

- **UID 1319** — merging the duplicate rows this defect already created. This fix stops new splits; it
  deliberately repairs nothing. Repair must decide which id survives and re-point every scoped record.
- **R-2** (discarded-flag pattern) — starts after R-1 is pushed.
- `/portal/prepare`'s returned-password-never-applied defect — pre-existing, separate.
