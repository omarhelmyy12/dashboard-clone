# R-22 — the capability vocabulary revision

**Branch:** `t1/r22-capability-vocabulary` off `main` @ `72ea8f6` (the deployed tip).
**Closes:** UID 1460 · 1461 · 1462. **Unblocks** UID 1450 (deny-by-default at the router).
**Raises:** UID 1527 · 1528 · 1531.

---

## The pattern worth copying: a harness that tests the fix is STRUCTURAL

R-3 asked for the two placeholders to be marked inert "by a mechanism that generalises — a one-off label
for two entries is a list; a flag on the capability record is a property."

A harness can check that the two entries are marked. That tests the fix. It cannot tell a property from
a list, because a list produces exactly the same two marks. So the harness asserts the *shape* instead:

```js
check("SettingsView does not name the placeholders individually",
  false, /customizeKpis|useEmailActions/.test(SETTINGS));
check("SettingsView reads the planned property", true, /\.planned/.test(SETTINGS));
```

**A list wearing a flag's clothes fails.** If someone marks the next placeholder by adding a name to the
renderer instead of a field to the record, the first assertion goes red — even though the screen would
look correct and the two original entries would still be marked.

This is the first harness on this project that tests whether a fix is structural rather than testing the
fix itself, and it is the copyable part of this round. **The general form: when a brief asks for a
generalisation, find the thing that is true of a property and false of a list, and assert that.**

---

## When several components write one store, assert the property you own

The migration harness first asserted an exact array on a role's `actions` after boot:

```js
check("live capabilities were NOT dropped", ["assignEmployees", "addLead"], mgr);   // WRONG
```

It failed — the seeded `manager` came back holding `approveTaskCompletion`, patched in from
`DEFAULT_ROLES` by a **different one-shot migration entirely**. The assertion had quietly made this a
test of every migration ever written against this store: it would go red whenever any of them changed,
for reasons with nothing to do with R-22.

Two fixes, and the general form is worth stating:

- the *property* assertion became a **subset** — the live names survive, no dead name survives;
- the *evidence* assertions became **label-scoped** — `backups.filter(f => f.includes("uid1528-unknown-actions"))`
  rather than counting the backup directory, which had been measuring how many migrations ran.

**When several components write one store, assert the property you own and scope your evidence to your
own footprint.** Anything wider is a test of other people's work that will fail without telling you why.

---

## R-1 — `completeOwnTask`: measured, reported, and NOT acted on (UID 1527)

The brief's hypothesis was right: the behaviour is **ownership-based**. Both completion routes are
guarded by `rejectUnlessActorMayWriteTask` → `actorTaskWriteDenial`, which decides on client tenancy,
`assignEmployees` + editability, or membership of the task's `user_ids`. That function contains **zero**
occurrences of `completeOwnTask`.

Measured rather than read: `accountCan` is called **48×** server-side. 43 pass a single-line literal
covering exactly six names; the other five are one definition, two comments, and **two dynamic calls
that iterate a role's action list** — which is the only way `completeOwnTask` reaches a check at all.

**The mapping missed three sites, and none is a route guard** — which is the class, not the incident:

| site | what it does |
|---|---|
| `SELF_SCOPED_ACTIONS` (`server/index.js`) | a carve-OUT exempting it from `capabilitySubsetError` |
| the role-capability-edit path | `added.filter(a => !accountCan(actor, a))` — you must hold it to grant it |
| `src/App.jsx` | gates the Complete button |

**A capability can be load-bearing without being a route guard.** The mapping enumerated route guards,
which is why `completeOwnTask` read as decorative when it is not.

### UID 1527 — the client gates on a capability, the server gates on ownership

They disagree **in both directions**:

- **assigned without `completeOwnTask`** → no button, and a server that would accept the write;
- **holding `completeOwnTask` without assignment** → a visible button the server refuses.

Held this round by operator decision. Removing the capability would take the Complete button from
`manager`, `senior`, `employee` and `odoo_user` while the server still accepted their writes — the
seventh instance on this project of a gate closing a legitimate path, arriving through a *removal*. The
one-line fix is to gate the button on assignment, mirroring `actorTaskWriteDenial`, and it belongs where
it can be tested against both directions rather than folded into a removal round.

*Checked and NOT a finding:* `permissions.js` omits `senior` from its `completeOwnTask` fallback, but
those fallbacks run only when the live registry lacks the role, and `senior` is in it.

---

## R-2 — the removal targets were not where the brief said (UID 1528)

The brief named three locations. **Only one holds them.**

| location | what is actually there |
|---|---|
| `DEFAULT_ROLES` | 9 actions. None of the seven. |
| the Settings UI (`CAPABILITY_OPTIONS`) | 10 entries. None of the seven. |
| `roles.json` — **the live store** | **17 distinct names; all seven present** |

All seven are held by real roles — `uploadDocument` by seven of them including `client`. They are also
**already unwritable**: `sanitizeRolePayload` filters incoming actions to `ASSIGNABLE_ACTIONS`, so any
role save drops them. They persist only because they predate that whitelist and nobody has re-saved
those roles. Inert, unwritable, and the harm is a Settings screen offering switches that do nothing.

### The `[roles] DRIFT` line, finally explained

`roles.json diverges from DEFAULT_ROLES (9): admin.actions, ceo.actions, …` has appeared in **every boot
log for the length of this project** and nobody had established why. It is exactly this: 17 names on
disk against 9 in code. Recorded here and in `docs/deploy-boot-guard.sh`, which is what the next person
reads a boot log with. **There is no in-repo runbook file** — the runbook lives in the operator's
briefs, so this needs pasting there too.

### The migration, by operator decision a code migration rather than a live-store edit

Versioned and reviewable; runs on every deployment including any environment a client eventually gets;
and prevents recurrence, where a hand-fix leaves nothing stopping the next divergence.

- **Backs up** to `DATA_DIR/backups` via the existing `backupStoreFile`, which verifies the copy landed
  at the same byte size, and **aborts without writing** if the backup fails.
- **Logs the before state per role** as well as the dropped names — a backup is a file someone has to go
  and find; "what did this role hold before?" is asked from the log first.
- **Idempotent, asserted positively.** It re-checks the saved state in the same boot and reports
  `0 remain`, and on every later boot prints `examined N role(s) against M assignable name(s) — 0
  unknown`. Silence means it did not run; it never means "nothing to do".

**The harness proved that requirement was necessary.** On the run where the server died before reaching
the migration, the two *absence-based* assertions — "did NOT re-run the drop" and "wrote no further
backup" — both **passed**. The positive assertion was the only thing that failed.

**Exercised, not read:** `docs/r22-role-migration-matrix.mjs` boots the real server **twice** against a
seeded temp `DATA_DIR`, with `SESSION_DIR` isolated (the session store is shared and cookies ignore
ports) and `ODOO_URL` pinned unreachable (neither Odoo host is a sandbox). **15/15.**

---

## R-3 — two placeholders, marked inert by a property

`planned` is a field on the capability record carrying the sentence the screen shows. Both render sites
read `c.planned` for the class, the tooltip and a `not built yet` chip. The next placeholder is marked
by adding the field.

**Proof on rendered output, not on the JSX:** `docs/r22-planned-dom-fixture.mjs` renders the **real**
`SettingsView` through `react-dom/server` and asserts on the markup — marker present for both planned
capabilities, absent for all others, marker count equal to the planned count, and still marked when
ticked. **10/10.** *Stated limit:* server-rendered markup, not a live browser DOM; the class is
asserted, the pixels are not.

*Why not the live app:* that modal needs a signed-in admin session, and a scratch boot on this machine
shares the session store, so it can sign the operator out of the real server.

---

## R-4 — `manageIntegrations`, and a correction to the brief's premise

Admin-only **by construction**: `admin` and `ceo` take `[...ALL_ACTIONS]`, and `accountCan`
short-circuits true for both, so the capability works for them without appearing in the live store. The
harness asserts no explicitly-listed role carries it.

`PUT /email-config` moved off `manageRoles` — the route that is the brief's own example of picking the
nearest fit.

### The scan-overdue premise correction — SUPERSEDED BY R-22b, see below

**The brief said `POST /notifications/scan-overdue` was open to any staff account. It was not.**
`rejectScanTrigger` required `createEngagement`. So folding it into `manageIntegrations` **did not
close a hole — it narrowed access**, and `manager`, `coo` and `hr_head` lost a trigger they had.

**R-22b reverses that narrowing.** `manageIntegrations` now carries `PUT /email-config` alone; the three
firm-wide-job routes moved onto a capability named for what they do. The section below is the record.

---

## R-5 — two re-pointed assignments

- **`PATCH /tasks/:id`** — the `manageRoles` check guards the **stage-move branch specifically**, not the
  whole route. Now `assignEmployees`. A manager who could assign staff could not move a task between
  stages, while anyone who could edit the role registry could.
- **The four `/services` matchers** — `addLead` → `createEngagement`. Service templates control stage
  phases, the mechanism behind `AUD-R7A-06`.

### The fifth `/services` entry — a measured answer where a plausible one was available

The base run wanted 4 and got 5. The fifth is in `STAFF_READ_ALLOWED`, has no `method` and no `check:`.

It is genuinely read-only, established from `staffScopeDeny`'s **order of operations** — it returns
`next()` on any non-GET **before** it consults the table — and from what the table *can* do: it is a
deny-filter with no power to permit a write. Not a sixth route. Answered from control flow rather than
from what the entry appears to be for.

---

## UID 1531 — the Azure boot prerequisite

`msalClient` is constructed **unconditionally at module load**:

```js
const msalClient = new ConfidentialClientApplication({
  auth: { clientId: process.env.AZURE_CLIENT_ID || "", …, clientSecret: process.env.AZURE_CLIENT_SECRET || "" }
});
```

MSAL throws `invalid_client_credential` on an empty secret, so **the server cannot boot at all without
Azure config present** — and no fixture can boot it without supplying fake Azure values. Every fixture
boot in this round died there before reaching a single migration, and the failure names MSAL rather than
the missing configuration.

**Not a defect.** It fails closed, and R-13's pre-listen exit makes it loud rather than leaving a
healthy-looking process that answers nothing. But nothing anywhere says so, and every future harness
will hit it.

**Would lazy construction be cheap? Yes.** All four uses — `acquireTokenSilent`, `acquireTokenByRefreshToken`,
`getAuthCodeUrl`, `acquireTokenByCode` — are inside async request handlers. There is no module-scope use,
so a memoised getter constructed on first use would be a small, self-contained change, and it would let
the server boot without Azure config while still failing exactly as loudly on the first Azure request.

---

## Proof

| harness | at `72ea8f6` | on this branch |
|---|---|---|
| `r22-capability-vocabulary-matrix.mjs` | **7/22** (15 fail) | **22/22** |
| `r22-planned-dom-fixture.mjs` | fails its precondition | **10/10** |
| `r22-role-migration-matrix.mjs` | n/a — the migration does not exist at base | **15/15** |

Base runs were taken by stashing **only the three source files**, keeping the corrected harness. The
first attempt stashed the harness too and therefore compared nothing.

### Both directions, which is the property this round buys

- every capability offered in the UI is read by at least one server-side guard — except those marked
  `planned` (unread **by declaration**) and `completeOwnTask` (**named** in the exception, so deleting
  that line is what closes UID 1527, rather than silently excused);
- every capability a guard names exists in the vocabulary.

---

## Limits, stated

- **`server/index.js` is read as TEXT** by the vocabulary harness — it cannot be imported without
  starting a listener. That is weaker than importing, and weaker in a specific direction: a guard
  expressed in a form the anchors do not match reads as ABSENT. Every server anchor therefore asserts
  the new form present **and** the old form gone, so a silent non-match cannot pass as a success.
- **The "is it read" direction counts literal call sites only.** A capability reached solely by iterating
  whatever a role happens to store is not evidence that anything reads it — that is exactly how
  `completeOwnTask` looked live.
- **No completeness claim is made.** This says every capability *in `CAPABILITY_OPTIONS`* is read by at
  least one *literal* guard call. It does not say the vocabulary is now correct.
- **The seven-are-absent check passes at base too.** They were never in the repo. It is a regression
  guard, not evidence this round removed anything, and it is labelled as such in the harness.
- The DOM proof is server-rendered markup, not a browser DOM.

---

## Two vacuous greens, the same defect twice, in my own harnesses

`every planned capability carries a reason string` passed at base because `.every()` on an empty array is
true. Fixed by asserting the count in the same expression — and then the DOM fixture reported **"3/3
passed" at base** for the same reason: with no planned capabilities its loop emits zero assertions and
everything else passes on an empty set.

A green from an instrument with nothing to measure, occurring twice inside the instruments built to
prove a round about switches that do nothing. Both now assert the count as a precondition.

---
---

# R-22b — split `runFirmWideJobs`, fix the normaliser

**Continued on `t1/r22-capability-vocabulary` @ `a5e33a4`; fixed forward, not rebased.**
Closes **1460 · 1461 · 1462 · 1528 · 1536 · 1537**; unblocks **1450**.

**Harnesses:** `crm-hotfix-matrix` **132/132** · `r22-capability-vocabulary-matrix` **31/31** ·
`r22-role-migration-matrix` **15/15** · `r22b-drift-repair-matrix` **42/42** (new).

---

## R-1 — `runFirmWideJobs`

The trigger written into R-22 (*"if a second firm-wide-job route appears, split"*) **was already met when
it was written**: `rejectScanTrigger` was the guard for three routes, and it was three at base. The
destination was also wrong — `manageIntegrations` means *"may configure external services"* and carries
the credential-bearing `PUT /email-config`; none of the three is that.

**All three moved onto `runFirmWideJobs`:** `POST /notifications/scan-overdue`, `POST /automations/run`,
`PUT /automations/:id`. **`manageIntegrations` keeps `PUT /email-config` alone** — asserted as *exactly
one* guard, not merely as "still present".

**The count is asserted in the same expression as the predicate.** A capability move is written per-route
and applied per-helper, so the harness asserts `rejectScanTrigger` has exactly **one** `accountCan` guard
and gates exactly **3** routes. Moving the guard I happened to be looking at cannot read as complete.

### The holder set — preserved, and that took a migration as well as a default

| | holders |
|---|---|
| base (`createEngagement`) | `admin, ceo, coo, hr_head, manager` |
| R-22 (`manageIntegrations`) | `admin, ceo` — the narrowing |
| **R-22b (`runFirmWideJobs`)** | **`admin, ceo, coo, hr_head, manager`** — identical to base |

Asserted as an **equality against the base guard's holders** (`holdersOf("createEngagement")` ===
`holdersOf("runFirmWideJobs")`), not as a hand-written list that could drift from either side.

`DEFAULT_ROLES` alone would **not** have delivered this. That is the substantive finding of the round and
it has its own section below.

`2026-08-add-runfirmwidejobs-capability` fills existing stores, on the exact precedent of
`2026-07-add-managemembers-capability` (same shape, same rationale, ten lines above). **Ledgered —
deliberately unlike the R-2 repair:** this is a one-time seed of a new name onto existing positions, so an
operator who later removes it must see it stay removed.

**A narrower set is not taken.** If `runFirmWideJobs` should be admin-only, that is a separate decision;
this round restores base and says so rather than acting on it.

### Why a config route sits in a *jobs* capability (documented at the route)

`PUT /automations/:id` edits a rule; it does not run one. It is here because **the scheduler executes
whatever is enabled, so a standing rule you can enable is a job you can cause** — the two cannot be
separated by an authority boundary, only by a delay. Gating the trigger and not the rule leaves the same
firm-wide writes reachable.

**The honest limit:** that imprecision is now *deliberate and reasoned* rather than inherited. **No
numeric split trigger is attached.** A count-based trigger reads as a condition someone will check and is
in fact a decision already made — which is precisely how the last one failed.

### A fourth entry point, reported and deliberately not moved

`POST /closings/scan` reaches `scanClosings()` — the same function `runOverdueScan()` calls — and is
gated on `createEngagement` as part of the delivery-milestone family (close / reopen / closings-scan,
gated together). It is **not** moved: it belongs to both families, and pulling it out would re-open the
"gating one of N" hole at the other end.

This makes the pre-existing comment *"every entry point now demands the same capability"* **literally
false**, so it was corrected: the entry points demand the same **authority**, because the two capabilities
have the **same holder set by construction** — which the harness now asserts as an equality. If either set
is narrowed alone, that assertion fails.

---

## The code's role defaults and the live role store are DIFFERENT POPULATIONS

**This round's fix would have reversed itself on every real deployment, and nothing in the diff would
have said so.** It is the most consequential finding here, and it is the **second** round to be caught by
the same distinction — UID 1528 was the first.

`DEFAULT_ROLES` is not the role store. It is the **seed** for a store that does not exist yet:

```js
if (!Array.isArray(roles) || roles.length === 0) { roles = JSON.parse(JSON.stringify(DEFAULT_ROLES)); }
```

Every deployed environment already has a `roles.json`, so that branch has not run there in a long time
and will not run again. **A capability added to `DEFAULT_ROLES` therefore reaches no live store at all.**

### Why it would have read as working anyway

The failure is invisible in exactly the places you would look:

| where you would check | what it shows |
|---|---|
| the diff | `runFirmWideJobs` added to `coo`, `hr_head`, `manager` — looks complete |
| a fresh dev boot | correct — a fresh `DATA_DIR` seeds from `DEFAULT_ROLES` |
| `crm-hotfix-matrix` | **132/132** — it wipes its `DATA_DIR` (`:209`) and seeds fresh |
| `admin`/`ceo` on the real box | still work — `accountCan` short-circuits true for both, store or no store |
| `coo`/`hr_head`/`manager` on the real box | **403** |

So every instrument in reach agrees, and the three roles the round exists to protect are the only ones
that lose. **The narrowing this round was written to reverse would have been re-applied by the fix for
it.**

### Measured, not reasoned

Read off the harness's own `DATA_DIR` (`kozman-crm-hotfix-data/roles.json`) rather than argued from the
code: `manager` carries six actions and **not** the new name; `admin`/`ceo` carry **nine** — they never
received `manageIntegrations` either, which is the same defect one vocabulary addition earlier, sitting
on disk the whole time as the `admin.actions, ceo.actions` half of the DRIFT line.

### The general form

> **The code's role defaults and the live role store are different populations. A change to
> `DEFAULT_ROLES` describes what a NEW store would contain; it changes nothing that already exists. Any
> round that adds or moves a capability needs a migration to reach existing stores — and a harness that
> seeds a fresh store cannot detect the omission, because a fresh store is the one case where
> `DEFAULT_ROLES` is the truth.**

**Second occurrence, and the pair is the argument.** UID 1528 was the same distinction from the other
side: seven capability names that existed *only* in the live store and in no `DEFAULT_ROLES` entry, which
is why it had to become a boot migration rather than a code edit. The two rounds are the two directions
of one gap — names in the store that the code does not have, and names in the code that the store does
not have. **Neither direction is visible from the file you are editing.**

The `[roles] DRIFT` line is the standing detector for both, which is why R-2 repairs it rather than
silencing it.

**What it does not cover, stated:** the migration seeds the five holders once. It does not make
`DEFAULT_ROLES` and the live store equal in general, and no claim is made that it does — only `admin`
and `ceo` are held to an equality, by the every-boot repair in R-2.

---

## R-2 — the `admin`/`ceo` drift (UID 1537), as the class

**Home: UID 1528's normaliser**, not the `manageMembers` precedent. `runRoleMigrationOnce` fires once
ever, so copying it would repair today's names and leave the **next** vocabulary addition drifting
identically. The normaliser is an IIFE that runs every boot, so the invariant expressed there self-heals
for every future addition.

**Both traps, both handled:**

- **`ALL_ACTIONS`, not `known`.** `known` is `ASSIGNABLE_ACTIONS` = `ALL_ACTIONS + GRANTABLE_CAPABILITIES`,
  and `GRANTABLE_CAPABILITIES` is `["resetPassword"]`. The obvious one-liner repairs against `known` and
  **hands `ceo` an inherent password reset** — `hasCapability` special-cases `admin` only, so a stored
  `resetPassword` on `ceo` genuinely grants it. The repair assigns `ALL_ACTIONS`, and a **refusal guard**
  now aborts the repair outright if `ALL_ACTIONS` ever comes to contain a grantable name, so the mistake
  cannot be made silently later.
- **Equality, not superset.** The drift check compares sorted-JSON equality, so a repair that appends
  without pruning still drifts. The list is **assigned**, not merged — proven by seeding admin/ceo with
  *both* missing and extra names and asserting the extras are gone.

**One structural note.** The repair could not simply be appended inside the IIFE: an early return fires
when no unknown names are found, so anything after it is dead code on every boot but the first. Both
repairs are now computed up front and share one backup, one save, and one post-write re-check.

### What the assignment can overwrite — and a warning that was wrong in the flattering direction

The first draft of this note carried a caveat: that a per-position grant to `admin`/`ceo` would no longer
survive a restart, so operators should use the per-user grant instead. **It was wrong**, and reading the
writer settled it — `PUT /roles/:key` already refuses both outright:

```
403  "Administrator and CEO positions are locked to full access."      server/index.js:7579
```

There is **no supported way** to grant those two positions anything this assignment could take back. The
repair can only revert a **hand edit of `roles.json`** — which is precisely the divergence it exists to
close: the store had drifted from a rule the API already enforced.

Two things it does **not** touch, both verified rather than assumed: the per-**user** grant
(`account.capabilities`) is a different store; and granting is unaffected, because `roleActionGrantError`
judges by `accountCan`, which short-circuits true for `admin`/`ceo` (`:2163`) — neither loses the ability
to configure any other position.

**Kept in the record because of the direction it was wrong in.** The caveat overstated the blast radius:
it made the change sound more dangerous than it is. That is the kind of error least likely to be caught,
because nobody audits a warning — a claim that something is risky reads as conscientious and gets waved
through, while a claim that something is safe gets challenged. **An overstated warning is an unverified
claim wearing the costume of a careful one**, and it decays the same way: the next reader plans around a
constraint that was never real. Both directions need the same evidence.

### The drift line stops on the FIRST boot — and why that needed a positive control

The brief expected it to stop on a second boot. It stops on the **first**: the repair runs upstream of
`warnRoleDrift` in the same boot. That is better than asked — but it leaves **both** boots silent, and a
check that is silent because it went blind is indistinguishable from one silent because there is nothing
to report. This project has shipped that twice.

So `r22b-drift-repair-matrix.mjs` carries a **positive control**: a third store drifted in a way the
repair deliberately does not cover (`coo` missing `customizeKpis`), which must produce
`[roles] DRIFT: ... coo.actions`. The line is proven **reachable**, so admin/ceo's silence is a repair
rather than a blind spot.

*The control corrected itself once:* its first version drifted `coo.manageMembers`, and
`2026-07-add-managemembers-capability` put it back before the check ran — the harness was measuring the
migrations, not the drift check. `customizeKpis` appears in no migration.

---

## R-3 — the two changes, declared precisely

**1. The three `rejectScanTrigger` routes — NOT a narrowing.**
Final holder set **`admin, ceo, coo, hr_head, manager`**, **identical to base**, in a fresh store (via
`DEFAULT_ROLES`) *and* in an existing one (via the migration). Asserted as an equality against the base
guard's own holders.

**2. `PATCH /tasks/:id`'s stage-move sub-gate: `manageRoles` → `assignEmployees`.**
This is a **sub-gate on the stage branch only**, not the route:

| | |
|---|---|
| **`hr_head`** | **loses stage moves only** — holds `manageRoles`, not `assignEmployees` |
| **`manager`** | **comes in** — holds `assignEmployees`, never held `manageRoles` |
| **`coo`** | unaffected — holds both |
| **deadline & priority edits** | **untouched for everyone**, including `hr_head` |

Derived from `DEFAULT_ROLES`, not recalled: `manageRoles` = `admin, ceo, coo, hr_head`;
`assignEmployees` = `admin, ceo, coo, manager`.

---

## A blind spot in this round's own "both directions" — found, measured, closed

A mapping agent ran `r22-capability-vocabulary-matrix` against the tree **mid-edit**, when
`runFirmWideJobs` was in `ALL_ACTIONS` and on two roles but offered nowhere and read by nothing. It
reported **all green**.

Both directions share the gap: direction 1 iterates `offered`, so a name absent from
`CAPABILITY_OPTIONS` is never a candidate; direction 2 iterates `guardNames`, so a name in no guard is
never a candidate. `ALL_ACTIONS` entered only as a permissive membership set — never as a subject. *"0
unread, 0 undeclared"* was true and still missed a live capability granted to two positions that did
nothing — **the exact shape of the seven dead names this round is about.**

**Direction 3 added:** every **declared** name is offered or guarded. **Mutation-tested, not assumed** —
a phantom name in `ALL_ACTIONS` makes it fail by name (`["phantomCapability"]`, exit 1) where the first
two directions still pass; the source file was restored from a byte copy (not `git checkout`, which
stages the index) and re-verified clean.

**This changes what UID 1450 rests on.** Deny-by-default at the router was taken to be buildable on "the
bidirectional property". That property was **two of three directions**, and the case it missed — a name
declared in the vocabulary and granted to positions while no guard reads it — is exactly the shape a
deny-by-default router must reason about, since such a name is a capability the store can hold and no
route consults. **1450 needs all three directions**, and direction 3 is now the one that fails when a
capability exists without a consumer.

---

## Proof

| claim | evidence |
|---|---|
| `crm-hotfix-matrix` back to 132/132 | **132/132, exit 0** — incl. `manager -> scan-overdue still permitted` and `manager -> automations/run still permitted`, the rows the narrowing broke |
| three routes' holder set identical to base — **fresh** store | equality assertion vs `createEngagement` holders in `DEFAULT_ROLES`; both = `admin, ceo, coo, hr_head, manager` |
| three routes' holder set identical to base — **existing, operator-edited** store | booted against a seeded store with `operations` granted `createEngagement`, a **custom** position holding it, and `manager` with it removed: `holders(runFirmWideJobs) === holders(createEngagement)`. **Mutation-tested** — the old name-keyed migration fails these rows and prints the widening (`manager=[…, runFirmWideJobs]` with no `createEngagement`) |
| the repair is fail-**closed** | booted with `resetPassword` injected into `ALL_ACTIONS` against a not-yet-existing store: `ceo` came back with 11 names and **no** `resetPassword`, the strip announced, no false "unchanged" claim; source restored byte-identical |
| `manageIntegrations` carries exactly one route | asserted as a **count of 1**, not as presence |
| `ceo` does not hold `resetPassword` | read off the **store** after two boots, not inferred from the log; plus a refusal guard in the repair |
| the `[roles] DRIFT` line stops | gone on boot 1 **and** boot 2, with the affirmative line present, and a **positive control** proving the line is reachable |
| both vocabulary directions still hold | **31/31**, `runFirmWideJobs` in the set — now three directions |
| full regression | 50 in-tree harnesses run **sequentially** (fixed ports; a parallel run collides and the OLDER process answers). **38 PASS · 3 skipped by policy · 9 non-zero, none attributable to this round** — established by re-running each at base, not by assertion |

### The nine non-zero rows, each accounted for

**Measured against base, not assumed.** `a5e33a4` was checked out into an isolated `git worktree` (with
`node_modules` linked in, and the junction removed with `rmdir` before teardown so the real tree's
`node_modules` was never reachable through it) and each row re-run there:

| harness | branch | base `a5e33a4` | verdict |
|---|---|---|---|
| `gates-neutralisation-matrix` | 51/53, exit 1 | **51/53, exit 1** | identical — pre-existing |
| `t1-audit-remediation-matrix` | 127/130, exit 1 | **127/130, exit 1** | identical — pre-existing |
| `t1-phase-model-matrix` | 7/17, exit 1 | **7/17, exit 1** | identical — pre-existing |
| `t1-provisioning-matrix` | 24/26, exit 1 | **24/26, exit 1** | identical — pre-existing |
| `t1-r7-round-trip-matrix` | 82/85, exit 1 | **82/85, exit 1** | identical — pre-existing |
| `r22-planned-dom-fixture` | exit 1 | **exit 1** | pre-existing, and **not a test failure**: esbuild cannot resolve its own entry point because the checkout path is percent-encoded (`Karim%20Hanna`) — it never reaches `constants.js` |
| `deploy-gate-mutation` | exit 1 | **non-zero** | the frozen gate lane, and another session was running it from this tree concurrently |
| `org-ui-fixture` | timeout | — | **not a suite**: a long-running fixture server (`createServer`/`listen`, "Ctrl-C to stop"). The runner's timeout mis-classified it |
| `picker-dom-fixture` | timeout | — | same — fixture server, not a suite |

Identical tallies are the *expected* result here (the change should not touch these), not the suspicious
kind — the byte-identical-result trap is when a difference was expected and none appeared.

**Not run, and not counted as passed:** `live-readcheck`, `odoo-ilike-cert`, `rbac-fixture-dump` reach a
real Odoo host. Neither Odoo host is a sandbox, so they are reported **SKIPPED-BY-POLICY**.

**No completeness claim.** This says the three routes moved, the holder set matches base, and the two
repairs run and re-check themselves. It does not say the vocabulary is now correct.

---

## Three defects an adversarial pass found in this round's own work

All three were in code written *for* R-22b, all three were found by agents told to **refute** the round's
claims rather than confirm them, and all three are fixed with a row that fails against the defect.

### 1. The fill migration re-derived the holder set instead of asking the store

**The one that mattered.** The base guard was `accountCan(req.account, "createEngagement")`, so the
holder set was *whoever holds that capability in the store*. The migration keyed on role **NAME** — the
`DEFAULT_ROLES` answer — while the comment above it claimed it was "derived from who held
`createEngagement`". Every built-in except `admin`/`ceo` is `locked: false`, so Settings → Positions moves
that capability around freely, and the two sets then diverge **in both directions**:

| operator action | base | after the name-keyed migration |
|---|---|---|
| grant `createEngagement` to `operations` (or any custom position) | permitted | **403 — silently narrowed** |
| remove `createEngagement` from `manager` | refused | **permitted — silently WIDENED** |

The second is the serious one: **an authority an operator deliberately took away is handed back by an
upgrade**, to routes that write `project.project`, `project.milestone`, `project.task` and rewrite
`crm.lead` stages firm-wide.

This is the *re-deriving side is narrower* pattern exactly: code that answers *"what would X do?"* instead of
asking X. The predicate is now the capability, not the key — `admin`/`ceo` need no special case, since
`accountCan` short-circuits and the UID 1537 repair assigns them full access every boot.

**Neither instrument could see it, and that is the reusable part.** The vocabulary matrix computes *both
sides* of its holder equality by regexing `DEFAULT_ROLES` source lines and never opens a `roles.json`;
the drift harness seeded every non-`admin`/`ceo` role verbatim from `DEFAULT_ROLES`, so the migration was
a 0-change no-op there and the only rows it touched were the two `accountCan` short-circuits anyway.
**"Filled by the migration" was asserted in this document and never observed.** It is observed now: a
seeded operator-edited store with `operations` granted `createEngagement`, a **custom** position holding
it, and `manager` with it removed. Against the old name-keyed migration those rows fail, and the failure
prints the widening in full — `manager=[…, runFirmWideJobs]` with no `createEngagement`.

### 2. The refusal guard was fail-OPEN — the guard made the leak permanent

The repair originally **bailed out** (`return`) if `ALL_ACTIONS` ever came to contain an off-by-default
name, logging *"roles.json is unchanged"*. Both halves were wrong:

- `DEFAULT_ROLES` seeds `[...ALL_ACTIONS]` onto `ceo` **before** the repair runs;
- the `return` disabled the only code that would strip it;
- the unconditional `saveRoles()` at the end of the migration block **persisted** it;
- and the message claiming nothing changed was false.

**A guard written to stop `ceo` inheriting `resetPassword` was the thing that would have made it
permanent.** It now **strips rather than refuses**: the off-by-default name is removed from `admin`/`ceo`
regardless, loudly, and those two then report as DRIFT until `ALL_ACTIONS` is corrected — a standing
drift line is the right price for never inherently granting a password reset.

Proven by booting the real server with `resetPassword` injected into `ALL_ACTIONS` against a store that
does not yet exist (the seeded path, where the leak enters) and reading `ceo` off the **store**: 11
actions, no `resetPassword`, the strip announced, and no false "unchanged" claim.

> **General form:** a guard that *declines to act* on a dangerous state leaves that state in place. If
> something downstream persists it, refusing is not the safe direction — enforcing is. Ask what runs
> *after* the `return`.

### 3. `CAPABILITY_PAGE: "settings"` made the role editor state something false

The editor renders *"Not in effect — this position cannot open Settings"* for a capability whose page is
off. `rejectScanTrigger` is **capability-only, with no page component**, so `manager` — which holds
`runFirmWideJobs` and does not have the Settings page — would have been told the privilege was inert
while the server honours it. That is the fail-open direction of the very misrepresentation that warning
exists to prevent. The capability is now declared **unscoped** (`null`), which is what is true of it.

---

## Two sessions in one working tree — a hazard the next parallel round will hit

R-22b ran while another lane ran the gate work. **Parallel lanes were separate files; they were not
separate working trees.** Two consequences showed up in this round, both real:

**1. Another session's scratch files appear in your `git status`.** Mid-round, `git status` showed
`docs/.harness-selftest-4.mjs` and `docs/.harness-selftest-5.mjs` — untracked, not mine, produced by the
gate harnesses running in this same directory. They are dotfiles in a directory full of legitimate
`docs/*.mjs` harnesses, and `git add docs/` or `git commit -a` would have swept them into this branch.

> **Stage by explicit path, never `-a` and never a directory, and read `git status` as a list of things
> that may not all be yours.** "`git status` before every commit" is necessary and not sufficient when a
> second session can write into the same tree between the read and the commit.

**2. A concurrent run makes a harness result untrustworthy, not just slow.** The regression here runs
harnesses **sequentially on purpose** — they bind fixed ports, and a parallel run collides with
`EADDRINUSE` while the *older* process answers, which reads as a pass. That discipline only holds inside
one session: the other lane was running `deploy-gate-*` from this tree at the same time, so a *failure*
in those rows would have to be re-run in isolation before being believed. (None was needed — see the
regression table.)

**The general form:** a lane boundary drawn in *files* does not isolate *ports, scratch paths, the index,
or `DATA_DIR`*. Two sessions editing disjoint files still share every one of those. The cheap fix is a
second checkout per lane; absent that, explicit-path staging and isolation-re-runs are the mitigations,
and they need stating because the failure is silent in both directions — a stray file committed, or a red
row that was only contention.

---

## Out of scope, found while mapping — reported, not acted on

- **`SettingsView.jsx:242,324`** gates the Automations card and its "Run now" button on a **hardcoded
  role list** `["admin","ceo","coo"]`, not on the capability. After R-22b the server grants the trigger to
  `hr_head` and `manager`, so the UI hides a control they may now use — and shows it to a `coo`
  independently of the capability. The UI gate and the server gate are two sources of truth.
- **`App.jsx:600`** reportedly shows a success toast unconditionally, so a 403 on these routes can read as
  success. Not verified by me beyond the mapping read — flagged for its own round.
