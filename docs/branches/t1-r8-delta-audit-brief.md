# Delta-audit brief — R-8 / R-1, the normaliser class

**Branch:** `t1/r8-normaliser-class` · **Base:** `3228e76` (frozen tip of `t1/r7-round-trip`)
**Commits:** `c742e2d` (harness + doc, failing at base) → `322f58a` (the fix) → this doc
**Harness:** `docs/normaliser-matrix.mjs` · **Node:** v24.11.1 · **base 14/21 → branch 21/21**
Full detail: `docs/branches/t1-r8-normaliser-class.md`.

---

## ⚠️ READ FIRST — if the harness suddenly writes nothing, this is why

`rejectNonTestServerWrite` gates every Odoo write on
`odooBaseUrl().includes(ODOO_TEST_SERVER_HOST)` — a **substring match on the whole URL string**, not a
hostname comparison. Every harness in `docs/*.mjs`, this one included, depends on that behaviour: they
set

```
ODOO_URL = http://127.0.0.1:<mockPort>/144.21.58.183
```

so the test-host string sits in the URL **path**. The guard passes, writes stay enabled, and the parsed
hostname is asserted loopback before the server is spawned — the live host is never contacted.

**The coupling:** if anyone tightens that guard to parse the URL and compare `hostname` (which is the
correct fix — logged as F-1 below), **every harness here silently stops writing.** They will not error.
Each write returns 403, the counts come back zero, and the run reports a **green table over gates that
never executed** — precisely the failure mode F-1 itself describes. The guard fix and the harness
updates must land in the same change.

If a run in this suite reports unexpected passes with suspiciously empty stores, check
`rejectNonTestServerWrite` before believing the table.

---

## What to re-run

```
git checkout t1/r8-normaliser-class
node docs/normaliser-matrix.mjs                                            # expect 21/21
git checkout 3228e76 -- server/index.js && node docs/normaliser-matrix.mjs # expect 14/21
git checkout HEAD -- server/index.js
```

The five R-1 assertion groups must flip; every control must hold **in both runs**.

## What the evidence is

Not status codes. The harness records every `execute_kw` call and asserts on **the args the server
sent** and on **row counts in the mock store**. The mechanism is visible in one line:

| | base | branch |
|---|---|---|
| `ensureClientPartner` lookup pattern | `"Nexora\tHoldings"` | `"Nexora Holdings"` |
| `res.partner` rows named `Nexora Holdings` | 2 | 1 |
| `project.task.type` rows named `Field Work` (3 due months) | **3** | 1 |
| `crm.tag` rows named `Priority Client` | 2 | 1 |
| engagements a client sees of their own | 0 | 1 |

The store already held `denyRecordControls(value)` before this branch (every `executeOdoo` write runs
`neutraliseRecordFields` at `:1924`), so **the fix is lookup-only and nothing stored changes** —
measured by byte-comparing recorded create vals across both runs, not argued.

## Known coverage gaps — please do not spend a round rediscovering these

1. **`/portal/prepare` create-rejection is untested.** The legitimate path and the duplicate-email path
   (which resolves via `existing_user` on branch) are covered. Odoo's unique-login constraint firing on
   a `create` — the rejection swallowed into `create_failed` at `:7305` — is **not** exercised: the mock
   accepts every create, and the fixed lookup no longer reaches that branch on a duplicate. The new 502
   is asserted by contract ("never 200-with-credentials for a login that does not exist"), not by
   driving a real constraint violation.
2. **The two clean-named stage rows pass at base.** That is intentional — they are no-regression rows.
   The defect evidence is the `"Field\tWork"` row (3 → 1) plus the recorded lookup value.
3. **Case behaviour is asserted per-site, not uniformly.** Only `ensureClientPartner` uses `=ilike` and
   folds case. The five `=` sites are case-sensitive, so a case variant legitimately yields **two** rows
   there — before and after. `denyRecordControls` does not fold case. A site whose case behaviour
   *changed* between base and branch would be a finding; none did.
4. **Existing duplicate rows are not merged** (UID 1319). This stops new splits only.

## Findings logged, not fixed

- **F-1 (LOW)** — `rejectNonTestServerWrite` matches a representation, not the value. Substring over the
  whole URL, so `144.21.58.183.example.com` would also pass. No attack path (env-controlled).
  Invariant: parse the URL, compare `hostname`. **See the coupling warning at the top of this document.**
- **F-2 (INFO)** — worktree `node_modules` are hardlinked to the shared npm cache; deleting an entire
  build worktree freed ~0 GB. Pruning scratch to reclaim disk does not work here.
- **F-3 (INFO)** — Git-Bash `df -h /c` reported 1.5 GB free where Windows WMI reported 14.6 GB on the
  same volume. WMI is authoritative; do not declare a disk emergency on a `df` reading alone.

## Method note

The harness required three corrections before its base run was valid evidence — two of which produced
**passing** rows against code that never ran (most instructively: three assertions passing against an
endpoint that does not exist, caught by checking the route existed rather than by reading the result).
All four are recorded in the branch doc's method section. The harness now opens with a PRECONDITION row
asserting that a write actually landed.
