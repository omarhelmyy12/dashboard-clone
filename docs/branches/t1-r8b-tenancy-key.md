# Branch — R-8b: close the tenancy-key class

**Base:** `main` @ `39f3192` — **fetched and confirmed**, not taken from the brief. It matched.
**Branch:** `t1/r8b-tenancy-key`, pushed the day it was created.
Request: `T1-builder-brief-R8b.md`.

Frozen tips checked before and after: `b1ac8d6` · `a20935b` · `cf4d54e` · `dc5b764` · `4455928` ·
`3228e76` — all unmoved.

**Harness:** `docs/tenancy-key-matrix.mjs` — **12/31 at base, 31/31 on branch.** Run against the base
tree via a detached worktree and `T1_APP`, not by stashing: `git stash -u` removes the untracked harness
along with the fix, so the "base run" crashes on a missing file and proves nothing.

---

## Line numbers — most of them had moved

`server/index.js` has grown; the brief said to verify at execution, and it was right.

| Cited | At `39f3192` | |
|---|---|---|
| `verifyClientCompanyId` `:921` | **921** | exact |
| `ensureLeadPartner` `:2136`/`:2147` | function at **2123** | moved |
| `POST /client-contacts` `:3886`/`:3894` | handler at **3958** | moved |
| `PUT /client-contacts/:id` `:3910` | **3993** | moved |
| `POST /invites` `:5482` | **5586** | moved |
| `/invites/:token/complete` `:5614` | **5679** | moved |
| picker `:5464` | `GET /client-companies` at **5575** | moved |

Nothing was edited by line number; every site was located by symbol first.

---

## Two corrections to §1d's list of binding sites

**`/invites/:token/complete` does not bind a company id.** It sets the password and activates the
account; `clientId` is fixed at *invite* time and completion never touches it. That is deliberate and
already documented at the invite handler: the completion route is unauthenticated, so whoever holds the
token must not be able to set their own tenancy. It is not a site where a company id becomes a tenancy
key, so there was nothing to gate there.

**`PUT /accounts/:id` is a binding site and is not in the brief's list.** It calls
`verifyClientCompanyId` and writes `clientId`. Gating the consumer covered it automatically — which is
the brief's own argument for fixing at the consumer, demonstrated on a site the brief itself missed.

So the four named sites resolve to **two real binding call sites**, both reached through one function.

---

## R-1 — the consumer gate

### Two keys, deliberately different

The design point the brief flagged as most likely to be got wrong, so it is stated in the code:

| | Question | Used for |
|---|---|---|
| `partnerNameStoredForm` | *what will this string BE once stored?* | looking a row up |
| `companyAmbiguityKey` | *do these two stored rows denote the same client?* | refusing a bind |

`partnerNameStoredForm` mirrors `neutraliseRecordValue` exactly for a non-prose, non-opaque field —
`boundCodePoints(denyRecordControls(x), 512)`. `companyAmbiguityKey` folds harder: `Cc`/`Cf` removed,
**all** whitespace classes including `Zs` collapsed, trimmed, case-folded.

**The asymmetry is the design, and the NBSP case proves it.** `Vertex Labs` and `Vertex Labs` are
genuinely different stored strings, and the lookup is right to treat them so. A human says they are one
client. So the gate collides them and the lookup does not.

Case folding is `toLowerCase().toUpperCase().toLowerCase()` — a single direction misses pairs that fold
asymmetrically. **No human-maintained list is involved**: the folds are Unicode general categories, so a
character nobody has thought of is classified by its properties rather than by whether someone remembered
to add it.

### Never auto-pick

`clientCompanyAmbiguity` returns the colliding ids and **no winner**. Which of two rows is canonical is a
merge decision with data consequences; choosing silently is `UID 1318` wearing a different face. Asserted
two ways: on the recorded effect (after three refused binds, none of the four colliding ids was ever
written to `accounts.json`) and on the source (the gate body contains no `reduce(` or `[0].id`).

The source assertion originally passed **at base**, where the function does not exist — an absent
function trivially contains no `reduce`. It now requires the function to be present *and* clean, so it
fails at base for the right reason.

### Fail-closed — a deliberate reversal

`verifyClientCompanyId` previously returned `{ ok: true, unverified: true }` when Odoo was unreachable,
with a comment stating the reason: an outage must not block member provisioning.

**That trade is right for "does this id exist" and wrong for "is this a valid tenancy key".** An outage
is exactly when uniqueness cannot be established, and admitting the bind writes a `clientId` nobody has
verified. Now it refuses.

**What that costs, stated plainly:** binding a client company is unavailable while Odoo is down.
Provisioning an account *without* a client association is unaffected — a null id returns before any Odoo
call. The reversal is recorded here because it overrides a documented decision rather than filling a gap.

The gate also refuses when the company list exceeds its scan bound. Hitting the bound is **not** "no
ambiguity found" — it means the question was not fully asked, and the two must not be reported alike.

### The picker shows the ambiguity

Both colliding rows are listed, each with `selectable: false`, `conflictsWith`, and a `conflictReason`.
Silently omitting them would leave an operator hunting for a company they can see in Odoo but not in the
dialog — the silent-omission class closed four times on this workstream. Verified **on the wire**, from
the JSON the endpoint returns, not by reading the JSX.

One fold over the list answers it for every row, so rendering N options still costs one query.

---

## R-2 / R-3 — the producers, and the bound

Both measured producers now search on the value the write path will actually store:

- **the `isCompany` branch** had *no dedup lookup at all* — it created on every call. A repeat of the
  same name minted a second tenancy candidate.
- **the `companyName` branch** searched the RAW name with `=` while the store writes
  `denyRecordControls(name)` bounded to 512, so a name carrying a tab never matched the row it had
  itself created.

`findCompanyByStoredName` uses `=ilike` — Odoo's case-insensitive **exact** match, certified against the
live server 57/57 — with `%`/`_` escaped and every returned row re-checked in JS, so nothing that merely
pattern-matches can resolve.

**It returns the lowest id on a tie, and that is not the auto-pick R-1b forbids.** This is a producer
deciding which existing row to attach a contact to, not a decision about a tenancy key. A bind through
that id still meets the gate and is still refused. Returning the lowest id makes repeats deterministic
instead of minting another duplicate every call.

**R-3** is satisfied by construction: the lookup key *is* the store's transform, bound included. There is
no ingress length cap on `name`/`companyName`, so a ≥512-code-point company name is reachable — asserted
in the harness by creating one and then repeating it.

---

## R-4 — driven, and the answer is YES

**`ensureLeadPartner`'s company-only path can mint a duplicate `is_company` partner. Measured, not read.**

Reached when a lead carries `partner_name` and **no** `contact_name`: `is_company` becomes true and the
create runs with no name search in front of it. The email search above it is keyed on **email**, so it
does not cover a lead without one.

Driven through `POST /crm` twice with the same company name: **8 → 9 → 10 companies.** Two leads, two
company partners, one client — exactly the ambiguous tenancy key the gate now refuses.

So it joins R-2 and is fixed the same way. The earlier audit that named `ensureLeadPartner` and then
**withdrew** it was correct and is not reopened: that withdrawal concerned the *lookup* path, where the
caller passes an already-normalised Odoo read-back. **A withdrawal covers the path that was driven, not
the function.**

The sibling `parent_id` lookup in the same function had the same raw-name defect and is fixed with it.

---

## Nothing stored changed

The fix moves lookups and adds a gate; it does not touch what gets written. Asserted on the exact `vals`
the mock recorded reaching `create`: the stored name is the normalised form (`Cc` → space), and
`is_company` and `customer_rank` are unchanged.

---

## Regression

| Suite | |
|---|---|
| `rbac-stage1` | 110/110 |
| `rbac-stage2` | 78/78 |
| `crm-hotfix` | 132/132 |
| `project-managerid` | 26/26 |
| `email-visibility-matrix` | 20/20 |
| `org-account-state-matrix` | 19/19 |
| `r9-small-fixes-matrix` | 20/20 |
| `identity-leak-check` | 0 hits, control passing |

Legitimate binds still work — that row is in the harness because six gates on this project have closed a
path they were meant to leave open.

---

## Not done

- `PUT /client-contacts/:id` rename — out of scope; it ships separately for its authorization defect.
  The consumer gate neutralises its tenancy reach, which is the point of gating the consumer.
- The broad 512 residual on tags, stages and users — those sites do not reach the tenancy key.
- No data merge in front of this: the live duplicate count is **zero**, so the gate ships before there is
  anything for it to refuse.

---

# R-8c — one gated write path, and a finding that did not reproduce

**Continued on this branch from `1038528`, fixed forward. No rebase.**

## The audit's R-1 finding does not reproduce. Measured four ways.

The finding: *"`POST /accounts` (`:5764`) writes `clientId` straight from the request body, with no
`verifyClientCompanyId` call"* — evidenced as the same id **refused via `/invites` (409)** and
**accepted via `POST /accounts` (201)**.

Every element is inconsistent with this tree:

| Claim | Measured |
|---|---|
| `POST /accounts` exists, returns 201 | **404 — the route does not exist.** Driven over the wire (harness row 10a), not read |
| `:5764` is an ungated `clientId` write | `:5764` is **inside `POST /invites`**, one line *after* its `verifyClientCompanyId` call at `:5762` |
| `/invites` refuses with **409** | **Nothing in that handler returns 409** — every refusal is 400 or 403. The gate returns **400** |
| Some other registration | Five `accounts` routes exist: `GET`, `PUT /:id`, `POST /:id/reset-password`, `DELETE /:id`, `POST /:id/invite-link`. No bare `/accounts`, no `express.Router`, no dynamic registration |

The only account-persisting writes are `POST /invites` and `seedAdminAccount` — and the seed sets
`roleKey: "admin"` with **no `clientId` at all**.

**R-2 does not reproduce either.** The wire payload, dumped in the harness rather than asserted:

```
{"id":601,"name":"Solitary Holdings","selectable":true}
{"id":602,"name":"Orion Foods Group","selectable":false,"conflictsWith":[603],"conflictReason":"More than one…"}
{"id":603,"name":"Orion Foods Group","selectable":false,"conflictsWith":[602],"conflictReason":"More than one…"}
```

**This is not a claim that the audit was careless.** A 409 this code cannot emit, and a 201 from a route
that does not exist, both point at something real that is not this branch — most plausibly a harness
whose mock answered a request the server never routed. That is the *fixture-default-is-fail-open* class
already in this project's register, and it is worth checking before the finding is dropped: if their
mock returns success for unrouted paths, every "route X accepts" result it has produced needs re-reading.

## Built anyway, because the reasoning outlives its evidence

**"The consumer was itself an enumerated list" is true of this branch regardless.** R-8b had **three**
`clientId` write sites, each calling `verifyClientCompanyId` on its own initiative. All three were
gated — and that is precisely the property that does not survive a fourth route, because it holds only
while whoever writes it remembers.

### `bindClientCompany` — the only function that assigns `account.clientId`

| Was | Now |
|---|---|
| `POST /invites` re-invite — `account.clientId = clientCheck.value` | `bindClientCompany(account, req.body.clientId)` |
| `POST /invites` create — `clientId: clientCheck.value` in the literal | literal carries `clientId: null`; bound after `push`, and **popped** if the bind fails |
| `PUT /accounts/:id` — `a.clientId = nextClientId` | `bindClientCompany(a, req.body.clientId)` |

The early `verifyClientCompanyId` in `POST /invites` is **kept deliberately, and is not redundant**: it
refuses before any field on `account` is mutated, so a rejected bind cannot leave a half-updated object
in the in-memory roster for a concurrent request to persist. It costs a second Odoo read. The trade is
recorded because a check-then-act race opened by a single `await` has bitten this project before.

### The mechanism that forces a future write through it

`docs/clientid-write-sites.mjs` walks **every `.js/.jsx/.mjs` file in the repo**, finds both assignment
forms, classifies them, and **exits non-zero if any server-side bind sits outside the binder**. It starts
at the field, so a route nobody has thought of is found by the same sweep as the known ones.

**The honest limit, stated rather than promised away:** JavaScript has no private fields on a plain
object, so `account.clientId = x` stays syntactically possible anywhere. **The sweep is what makes that
loud; the language does not prevent it.** Making it structurally impossible means giving accounts a class
with a private field and routing persistence through it — a refactor of every account read and write,
not a change to this function.

### The sweep found its own defect first

Its first version used `[^A-Za-z0-9_.]` before `clientId` to filter out reads like `a.clientId ?? null`.
That excluded a preceding **dot** — silently dropping every property write, *which is exactly the form a
bypass takes*. It reported 8 server rows and missed both real binds while looking thorough. Same shape as
the finding it exists to catch: a filter written to reduce noise removed the signal.

It also conflated three fields sharing the name — `AZURE_CLIENT_ID` (an OAuth id), a project's `clientId`
(a partner id on a project record), and the tenancy key. Distinguishing them is the difference between a
sweep and a grep.

**The control is live, not just present:** after the invariant went green, the bypass was *reintroduced*
— `clientId: clientCheck.value` put back into the create literal — and the sweep caught it. Then
reverted. A detector that has only ever returned zero is indistinguishable from one that cannot detect.

`clientId: null` is exempt as an initialisation to the fail-closed default: exactly the literal `null`
and nothing wider, so `clientId: someVariable` still fails.

## Re-verified, not inherited

`tenancy-key-matrix` **34/34** (31 + three rows for the two-route discrimination, asserted on on-disk
account state) · `rbac-stage1` 110/110 · `rbac-stage2` 78/78 · `crm-hotfix` 132/132 ·
`project-managerid` 26/26 · `email-visibility` 20/20 · `org-account-state` 19/19 · `r9-small-fixes` 20/20 ·
`identity-leak-check` 0 with control passing. Build clean.
