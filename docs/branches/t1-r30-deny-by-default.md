# Branch — R-30: deny-by-default at the router (UID 1450) + UID 1606

**Base:** `main` @ `c7698da` — fetched and confirmed against `origin/main`, not taken from the brief. It
matched. (The local `main` ref is stale at `5dc0815`, 140 behind; `origin/main` is the one that matched.)
**Branch:** `t1/r30-deny-by-default`, in its own `git worktree`.

Phases 1 and 1b were reported and **accepted** before anything was built; Phase 2 and UID 1606 follow
below. The measurement sections are left exactly as reported, so the numbers Phase 2 rests on can be read
in the state they were accepted in.

| harness | result | covers |
|---|---|---|
| `r30-router-authority-matrix.mjs` | **25/25** | the census, the partition, table-vs-measurement, the `unbuilt` stub test |
| `r30-vocabulary-partition.mjs` | **18/18** | the 16 regions, iterated over the live store — *R-34: now **34/34**, 32 regions* |
| `r30-blind-region-mutation.mjs` | **7/7** | the blind regions, planted in the real sources |
| `r30-contacts-dom-fixture.mjs` | **12/12** | UID 1606a on rendered output |
| `r30-phase2-gate-matrix.mjs` | **37/37** | UID 1450 report-only + enforce by mutation, UID 1606a/b on the wire |
| `r30-residue-reachability.mjs` | **20/20** | the three routes, now closed, driven |

**119 assertions.** Run sequentially — several bind fixed ports.

---

## The brief's premises, re-measured

| premise | measured | verdict |
|---|---|---|
| base `main` @ `c7698da` | `origin/main` = `c7698da` | **holds** |
| eleven live capabilities | `ALL_ACTIONS` = **11**, plus `GRANTABLE_CAPABILITIES` = 1 → **12 declared names** | holds, with the twelfth named |
| down from seventeen | not measurable here — 17 was the **deployed** store's distinct names. The committed `server/data/roles.json` holds **9** | **unverifiable in-repo** |
| six decorative names removed | the two in-repo lists disagree: `r22-capability-vocabulary-matrix` says **7**, `r22-role-migration-matrix` says **8** (`inviteClient` extra) | **neither is six** |
| two capabilities added | `manageIntegrations` (R-22) and `runFirmWideJobs` (R-22b) | holds |
| the mapping's method was a route-level grep, which false-positives | reproduced: that method reports **34 of 56** ungated | holds, and the inflation is larger than stated |
| three legitimately-public routes exist | **exactly 3**, and asked of the auth layer rather than read off a list | **holds** |
| the corrected count will be lower than eleven | **6** reach no capability; **3** of those have no authority of any kind | holds |
| four partial authorities, none of them the parser | **12** capability-bearing functions + 1 runtime matcher table + inline checks in 22 handlers | **"four" is a grouping, not a count** |

**Where "eleven" may have come from, offered as a lead and not as a finding.** The outer matcher table
`ADMIN_INTEGRATION_MATCHERS` has **exactly eleven entries, all mutating**, and covers exactly eleven
mutating routes. A plain route-level grep over the 56 gives 34, not 11 — so the standing figure already
had helper knowledge folded into it, and it is not reproducible from the method the brief describes. The
eleven-route list is not in the repo, so **no route-for-route diff against it is possible** and none is
claimed below. What is claimed is a census built from scratch.

---

## Phase 1 — the census, from the guard outward

### Method: two things are asked rather than modelled

**What routes exist — asked of the ROUTER.** `express.application.listen` is stubbed, the real
`server/index.js` is imported, and `app.router.stack` is walked. **56 mutating routes**, 83
(method, path) pairs, 27 GET.

A source scan for `app.<method>("…")` is run *as well*, and checked against the router: **0 routes the
router has that the scan misses.** Six exist in source and not in this boot's router — the env-gated
`/health/__r12_*` and `__r13_*` diagnostics — and **all six are GET**, asserted, so the mutating count is
unaffected. That the router's own list is *environment-dependent* is a fact Phase 2 has to know.

**What the outer gates do — asked of the MIDDLEWARE.** Every `app.use(...)` is captured at registration
and then *called* with a synthetic request per route. Nothing re-implements `ADMIN_INTEGRATION_MATCHERS`,
`guardPath`, `clientDefaultDeny` or `staffScopeDeny`. The layers are identified **behaviourally**, not by
name or index — both `/integrations` gates are anonymous arrows:

```
 # 8 /integrations  (anon)   AUTH-401
 # 9 /integrations  (anon)   CAPABILITY-403
 #10 /integrations  clientDefaultDeny   CLIENT-DENY-403
```

*"Exactly one outer layer is the capability matcher"* is asserted as a **count of 1**, with a negative
control (a route absent from its table must pass) and a positive one (an all-access caller must pass), so
a probe that always says "denied" or always says "open" fails.

Only control flow *inside* a handler is modelled, and it is modelled with a real parser — `@babel/parser`,
already in this tree — walked over `@babel/types`' own `VISITOR_KEYS`, so the traversal is exhaustive over
whatever the parser produced rather than over a list of node types.

### The two methods, side by side

| | ungated |
|---|---|
| route-level grep for the check (the old method) | **34 of 56** |
| guard-outward: no capability reachable **anywhere** | **9 of 56** |
| …minus routes public by design | **6** |
| …of which, **no authority of any kind** | **3** |

**25 routes move**, each named in the harness output with the reason. They divide into two classes:

- **24 reach a capability through a helper** the handler's own text does not name — `rejectCrmWrite` (8
  routes), `rejectUnlessActorMayWriteTask` (6), `rejectUnlessMayChangePhaseEffect` (4), `roleGrantError`
  (3), `rejectScanTrigger` (3), `roleActionGrantError` (2), `crmMayRunStageTransition` (2),
  `rejectUnlessMayDeleteEvidence` (1).
- **1 reaches it only through the outer matcher table** — `DELETE /integrations/odoo/roles/:key`, which
  has no capability check in its handler at all and is gated on `manageRoles` by the table. This is the
  brief's *"one route that was never ungated at all"*, and the mechanism is the table rather than a
  helper.

### The classification is a partition, not a priority list

Two independent axes, three disjoint authority values, every route in exactly one cell:

|  | capability | authority-only | none |
|---|---|---|---|
| **public** | 0 | 0 | **3** |
| **authenticated** | **47** | **3** | **3** |

The cell counts are asserted to sum to the router's own mutating count **in the same expression as the
predicate**, and a second row asserts no route carries an unrecognised value on either axis — so a value
added later cannot hide inside a total.

**"No capability" and "no authority" are different verdicts**, and collapsing them would have been false
in the alarming direction. `PATCH /tasks/:id/recurrence` is guarded by project ownership and by no
capability whatsoever; reporting it as ungated would misstate it.

Whether a helper is an authority guard is **derived, not listed**: it can refuse (401/403 anywhere in its
closure) **and** its refusal depends on who is asking (it reads the caller). The second half is
load-bearing — `rejectNonTestServerWrite` and `rejectReadOnlyOdooWrite` both answer 403 and neither looks
at the caller, so a "reaches 403" test alone promotes two environment kill-switches to guards and reports
two open routes as gated.

### The residue, all six named

| route | line | what actually guards it |
|---|---|---|
| `POST /integrations/odoo/client-contacts` | 4794 | **an inline `roleKey === "client"` deny only.** Any authenticated staff account creates `res.partner` rows |
| `DELETE /integrations/odoo/client-contacts/:id` | 4862 | **the same.** Any authenticated staff account unlinks or archives a `res.partner` |
| `PATCH /integrations/odoo/tasks/:id/recurrence` | 9328 | `rejectUnlessMayEditTask` — real project-ownership authority, **no capability**. Documented as deliberate at the route by RBAC Stage 2 |
| `POST /integrations/odoo/named-templates` | 6060 | **nothing.** Not even a client check |
| `POST /integrations/odoo/notifications/read` | 8346 | **nothing** |
| `POST /nexora-ai/chat` | 8900 | **nothing** |

**`PUT` and `DELETE /client-contacts/:id` are the same family and only one is gated.** R-14 added
`assignEmployees` to the `PUT`; the sibling `POST` and `DELETE` were left, and `staffScopeDeny` returns
`next()` on every non-GET, so no scope check reaches them either. Same shape for named-templates: `PUT`
and `DELETE /:id` are gated on `createEngagement`, `POST` is not.

### The three with no authority are proven on the wire, not read

`r30-residue-reachability.mjs` boots the real server and drives them with a real signed-in **`auditor`**
session — the only built-in staff position seeded `actions: []`, so "but it holds something" is not
available as an explanation. All three answer **200**, and the accepted write is **read back out of the
store**, because a 200 that changed nothing is a weaker claim than it looks.

The controls are the point. On the same boot, four capability-gated routes refuse the same session with
403 — two in a handler, two in the outer matcher table — and each refusal is asserted to carry an
**authority** message and specifically **not** the environment one. A uniformly permissive environment
fails the control rows; a uniformly hostile one fails the sign-in row.

`POST /notifications/read` deserves its own line: `ids` is optional, and omitting it marks **every**
notification read for everyone, since `notifications` is one firm-wide array.

### Every capability-bearing guard, and the routes reaching it

The brief asks for routes-per-guard rather than routes-named-in-a-diff. The count has to be **transitive**,
and that is not a detail:

```
actorTaskWriteDenial      called by: 0   reached by: 6
capabilitySubsetError     called by: 0   reached by: 3
```

Editing `actorTaskWriteDenial` changes six routes and **not one of them calls it** — they call
`rejectUnlessActorMayWriteTask`, which calls it. A direct-call count reports its blast radius as zero,
which is precisely the understatement that lets a shared-guard edit look like a one-route change. Both
guards whose reach exceeds their callers are named by the harness, with the count asserted alongside.

---

## Phase 1b — the vocabulary property as a partition

### The construction

A capability occupies a point in a four-dimensional boolean space:

- **D** declared — in `ALL_ACTIONS ∪ GRANTABLE_CAPABILITIES`
- **O** offered — in `CAPABILITY_OPTIONS`
- **R** read — named as a **string literal** by an `accountCan`/`hasCapability` call
- **H** held — carried by a position in the role store under test

**16 regions, every name in exactly one.** One is unoccupiable by construction (a name enters the
universe only by being in some set) and that is asserted rather than assumed.

> **SUPERSEDED BY R-34 — `docs/branches/t1-r34-vocabulary-partition.md`.** `planned` is a fifth axis,
> not a parameter: it decides the verdict, and the mutation loop never planted into it, so 8 regions
> went ungraded. The space is **32 regions, 23 reachable, 9 refused by a stated invariant**. The rule
> quoted below was already correct here — it was the code comment at `:21` of the harness that had
> drifted, and that comment is what the next round read. Left as written; this is R-30's record.

**Health is one predicate**, or the classification becomes the list it replaces:

> healthy ⟺ **D** ∧ **O** ∧ (**R** ∨ planned)

with each failing conjunct naming its own consequence: `¬D` → a position save drops it, because
`sanitizeRolePayload` filters to `ASSIGNABLE_ACTIONS`, and admin/ceo never receive it from
`[...ALL_ACTIONS]`; `¬O` → no control exists to grant or revoke it; `¬R ∧ ¬planned` → nothing consults it.

**H is deliberately not in the health rule.** Whether a position holds a capability is the operator's
decision — R-22b restored a holder set to base for exactly that reason. H is the **severity** axis: a
defect positions hold is live, the same defect held by nobody is latent.

### Five blind regions, and they are mutation-proved against the real suite

> **SUPERSEDED BY R-34:** nine, not five — the four extra all carry `planned=true` and were
> unreachable while the mutation loop left `plannedSet` alone. The five below still reproduce.

The three shipped directional loops do not cover **five** of the sixteen. Computing that from a
*transcription* of those loops would be a second model of the thing being described, so each region is
planted **in the real sources** and the **real** `r22-capability-vocabulary-matrix.mjs` is run against it.

**Blindness is defined on the OUTPUT, not the exit code** — a suite that fails for an unrelated reason
would otherwise read as having caught something.

| region | the defect | shipped suite | partition |
|---|---|---|---|
| `---H` | a name in the live store that no code knows about — the UID 1528 shape | blind, exit 0 | **names it**, exit 1 |
| `-OR-` | offered + read, **not declared** — a switch whose saves are silently dropped | blind, exit 0 | **names it**, exit 1 |
| `-ORH` | the same, already granted to a position | blind, exit 0 | **names it**, exit 1 |
| `D-R-` | declared + read, **not offered** — a live capability with no control to grant it | blind, exit 0 | **names it**, exit 1 |
| `D-RH` | the same, and unrevokable through Settings | blind, exit 0 | **names it**, exit 1 |

**The live store is never a subject in any of the three loops** — no loop iterates it. That is why `---H`
is invisible, and it is the same population distinction R-22b closed on the write side.

Every mutation is restored from a byte copy taken beforehand, **hash-verified** after, and the restore is
bound to process exit as well as the happy path — not `git checkout -- <path>`, which also stages the
index.

### A sixth blind spot, orthogonal to the regions

The shipped guard-name extractor is
`/(?:accountCan|hasCapability)\([^,]+,\s*"([a-zA-Z]+)"/`. **A capability name containing a digit or an
underscore is invisible to it.** Same region, two names, differing in nothing else:

```
--R-  guard names "phantomLettersOnly"  -> shipped suite NAMES it (exit 1)
--R-  guard names "phantomWithDigit9"   -> shipped suite blind   (exit 0)
```

The partition sees both, because it asks the parser for the call's argument instead of matching the text.
This is the *gate modelling a parser* class again, in the same permissive direction.

### One real occupant on the current tree

`completeOwnTask` sits in `DO-H`: declared, offered, held by four positions, and **read by no literal
server-side check**. That is UID 1527/1522 and it is held by operator decision, not by this harness.

The wording matters and the first draft got it wrong: something *does* consume the name — the browser
gates the Complete button on it, and the role-capability-edit path reaches it by iterating a role's stored
list. What is true is the measured statement: **no literal server-side capability check names it.**

The legacy loop excuses it with `.filter((a) => a !== "completeOwnTask")` — a name written into the
checker, which is the shape this phase replaces. The partition does not exempt it; it reports it, and the
expected **set** is asserted, so both directions fail: a new defect breaks the row, and so does fixing
this one without updating it.

---

## Raised for their own rounds

1. **`POST` and `DELETE /client-contacts` are reachable by any authenticated staff account** — proven for
   the class by code-read, and *not* exercised on the wire (see Limits). R-14 gated the `PUT` and left both
   siblings. Highest-severity item here: the `DELETE` unlinks or archives `res.partner` rows.
2. **`POST /named-templates` has no authorization at all** while `PUT`/`DELETE /:id` are gated on
   `createEngagement`. **Proven on the wire.**
3. **`POST /notifications/read` has no authorization**, and with `ids` omitted marks every notification
   read firm-wide. **Proven on the wire.**
4. **`POST /nexora-ai/chat` has no authorization.** Mutating by method, read-only in effect — it computes a
   canned answer and writes nothing. Lowest severity of the three. **Proven on the wire.**
5. **The shipped guard-name extractor cannot see a capability containing a digit or underscore.** No such
   capability exists today, so nothing is currently missed — it is a latent fail-open in an instrument.
6. **The two in-repo dead-name lists disagree** (7 vs 8, `inviteClient`) and describe one removal.
7. **`PATCH /tasks/:id`'s only capability check guards the stage-move branch, not the route** — reported by
   the harness as branch-level, consistent with R-22b's sub-gate. The route still has route-level
   ownership authority via `rejectUnlessActorMayWriteTask`.

---

## Limits, stated

- **The deployed role store was never read.** `held` is measured against the committed
  `server/data/roles.json`, which holds **9** distinct names and is **pre-normaliser** (admin ≠
  `ALL_ACTIONS`) — the harness prints which store it read and whether it has been through a boot, and
  takes `R30_ROLE_STORE` so an operator can point it at the live one. The 17-name store R-22 describes is
  not in the repo. **Every `held`-axis result here is about a store that is not the deployed one.**
- **Three of the six residue routes are not exercised on the wire.** `POST`/`DELETE /client-contacts` and
  `PATCH /tasks/:id/recurrence` write through Odoo, and `rejectNonTestServerWrite` answers 403 whenever
  `ODOO_URL` is not the test host — so against a safely-unreachable Odoo they refuse for an *environment*
  reason wearing an authority reason's status code. That limit is itself an asserted row rather than a
  sentence: the harness confirms the refusal message is the environment one. Closing it needs a local
  mock whose base URL contains the test host string; not built.
- **Nested callbacks inside a handler are counted as reachable.** That direction *over*-states gating,
  which is the dangerous direction for this census, so every route the analysis places outside the
  `capability` cell was also read by hand.
- **A capability reached only by iterating a role's stored list is not counted as read.** Three such
  dynamic call sites exist. A name reached only that way is not evidence anything reads it — which is
  exactly how `completeOwnTask` looked live.
- **`server/index.js` is parsed, not imported, for the static half.** The runtime half imports it, so the
  route list and the outer-gate behaviour come from the real module; only the intra-handler control flow is
  static.
- **No completeness claim.** This says what the router registers, which guards each mutating route
  reaches, and which regions the vocabulary property leaves uncovered. It does not say the capability
  model is now correct.

---

## Four defects in this round's own instruments

All four were found by the instruments failing, and each is fixed with the assertion that fails against
the defect.

1. **The helper capability rollup was shallow — the brief's own false-positive class, one hop deeper.**
   Rolling up only a helper's *own* body reported the four routes behind `rejectUnlessActorMayWriteTask` as
   reaching no capability; it names none itself and reaches `assignEmployees` through
   `actorTaskWriteDenial`. First run: 14 routes "ungated". After the fix: 9.
2. **A control that passed for the wrong reason.** The third wire control was `PATCH /tasks/:id/assign`,
   genuinely gated on `assignEmployees` — and it answered 403 *"Write operations are only permitted on the
   test server"*. `rejectNonTestServerWrite` fired first, so the row went green having tested nothing about
   the capability model. Controls now assert the refusal carries an authority message and not the
   environment one, and two of them refuse in the matcher table, upstream of any handler.
3. **An unexercised permissive branch, in a check built to catch unexercised permissive states.** The
   health rule carried an `¬O` exemption for `GRANTABLE_CAPABILITIES`, on the reasoning that an
   off-by-default capability is granted elsewhere. Measured: `resetPassword` **is** in
   `CAPABILITY_OPTIONS`, so the branch never fired. Removed, and the fact that made it unnecessary is
   asserted instead of assumed.
4. **The mutation restore was bound only to the happy path.** The first run aborted mid-case on a CRLF
   anchor mismatch. It happened to abort *after* a restore, so the tree was clean — by timing, not by
   design. Refusing is not the safe direction when the next thing to read the file is a commit, so the
   restore is now bound to process exit and to SIGINT/SIGTERM as well.

Two more, in the router probe rather than the analysis: route layers were counted **per handler
function**, so a route taking a middleware argument counted twice (57 mutating, not 56); and the probe's
own mount test was **case-sensitive** where Express mounts case-insensitively, which made
`/Integrations/...` read as bypassing the capability matcher in the probe's own path-variant control. Both
were the instrument modelling Express and drifting from it.

---

## Regression

Nothing under `server/` or `src/` changes on this branch, so these are expected to be identical to base
rather than improved — and the *reason* to run them is that the mutation harness edits `server/index.js`,
`src/lib/constants.js` and `server/data/roles.json` and restores them. `git status` shows all three clean
and the harness hash-verifies each restore, but a suite that boots the real server is the check that the
restore was byte-correct in practice rather than only by digest.

Run **sequentially** — they bind fixed ports.

| suite | result | documented figure |
|---|---|---|
| `r22-capability-vocabulary-matrix` | **35/35** | 31/31 at R-22b; rows added since |
| `r22b-drift-repair-matrix` | **43/43** | 42/42 at R-22b |
| `r22-role-migration-matrix` | **15/15** | 15/15 |
| `crm-hotfix-matrix` | **132/132** | 132/132 |
| `rbac-stage1-matrix` | **110/110** | 110/110 |
| `rbac-stage2-matrix` | **78/78** | 78/78 |
| `r23-task-write-agreement-matrix` | **18/18** | 18/18 |
| `r25-role-integrity-matrix` | **32/32** | 32/32 |

**No red row needed an isolation re-run.** Stated honestly: another session was working in a second
worktree of this repo during this round, and the collision failure mode for these suites is `EADDRINUSE`
where the **older** process answers — which reads as a pass. A contended green is therefore not
distinguishable from a real one. It does not matter here only because this branch changes no server code,
so there is no base-to-branch delta for contention to hide; on a branch that *did* change behaviour, these
rows would need re-running in isolation before being believed.

---
---

# PHASE 2 — the report-only gate, and UID 1606

## UID 1606b first, because it is the prerequisite

`rejectReadOnlyOdooWrite` and `rejectNonTestServerWrite` both answered a **bare 403** — the same status,
and the same body shape, as an authorization denial. A 403 that two mechanisms produce verifies neither,
and that is not a hypothetical: **this round's own wire control asserted that a capability-gated route
refuses a zero-capability caller, went green, and proved nothing**, because
`rejectNonTestServerWrite` fired first.

Both now emit a `code` through **one** helper, so the next kill-switch inherits the mark rather than
someone remembering it. The structural property that makes this checkable is Phase 1's own predicate: *a
guard that can refuse and does not read the caller is an environment guard* — an AST predicate, not a
maintained list.

**An unrecognised code downgrades to the family marker rather than being dropped.** Dropping it would
return the refusal to being indistinguishable, so refusing to act would reinstate the defect the helper
exists to remove — the R-22b lesson, applied where it recurs.

**Status stays 403, and that is a measured decision.** No client code reads `code` anywhere in `src/`, so
the field is additive and cannot change a UI path. `503` is the semantically better answer for "this
deployment cannot write" and is recorded as a follow-up rather than folded into a gating round.

The proof is the same three requests under two `ODOO_URL` values: identical method, identical path,
**403 in both** — and only the code separates them.

| | status | code |
|---|---|---|
| zero-capability caller, Odoo host check satisfied | 403 | *(none)* — authority |
| holder, Odoo host check failing | 403 | `ODOO_NOT_TEST_SERVER` — environment |

## UID 1606a — a new capability, because no existing one fits

Measured against the role list the Contacts screen has always gated Edit/Delete on
(`admin, ceo, coo, cfo, hr_head, operations, manager`):

| candidate | who it would LOSE |
|---|---|
| `assignEmployees` | cfo, hr_head, operations |
| `manageMembers` | manager |
| `addLead` | cfo |
| `createEngagement` | cfo, operations |

Every reuse closes a path the product offers. R-22 revised the vocabulary precisely so that **picking the
nearest fit is no longer necessary**, so this is a new name: **`manageClientContacts`**, seeded to exactly
those seven. `manageMembers` was also semantically wrong — it governs who is on the *firm's* team, not
the client's people.

**Declared unscoped (`CAPABILITY_PAGE: null`), and that is measured rather than assumed:** `contacts` is
not in `ALL_PAGES`, and `canAccessPage` returns `true` for it ahead of every registry check. Pinning it to
a page would make the position editor render *"Not in effect — this position cannot open contacts"* about
a page no position can be denied. Same reasoning as `runFirmWideJobs`.

### What changed, and who gains or loses

| route | before | after |
|---|---|---|
| `POST /client-contacts` | **nothing but a client exclusion** | `manageClientContacts` |
| `DELETE /client-contacts/:id` | **nothing but a client exclusion** | `manageClientContacts` |
| `PUT /client-contacts/:id` | `assignEmployees` | `manageClientContacts` — a **declared widening** |

The `PUT` move is a widening and is declared as one: `cfo`, `hr_head` and `operations` have been seeing an
Edit button that route refused ever since R-14 chose the nearest fit. The move restores the holder set the
product presents; it does not invent one. **R-14 gated the sibling `PUT` and left the `POST` and the
`DELETE`** — the most destructive member of the family was the one left open, because the remediation was
reasoned per-route rather than per-family.

**Who loses:** `senior`, `employee`, `odoo_user`, `auditor`, `hr` lose an *ungated* `POST` they could
previously call and an "Add contact" button that was never gated at all. That removal is the ticket.

### The migration keys on ROLE NAMES, and that is correct here

The inverse of R-22b's finding, so it is stated at the code rather than left looking like the same
mistake. R-22b's migration was wrong to key on names because its base authority **was** a capability an
operator can move in Settings, so the store was the only thing that knew the holder set. Here the base
authority is a **hardcoded role list in `ContactsView`**, and two of the three routes had no server check
at all. There is no capability to ask the store about; the role list *is* the base holder set.

Exercised against a **pre-1606 store**, not a fresh one — a fresh `DATA_DIR` seeds from `DEFAULT_ROLES`,
which already contains the capability, making the migration a 0-change no-op that proves nothing. That is
the population trap R-22b was caught by. Against a seeded store: the four lacking positions are granted,
`coo` (already holding it) is not duplicated, **a custom position an operator created is not granted**,
and a second boot does not re-run it.

### Both sides of the gate, so nothing is button-visible-but-403

`ContactsView`'s hardcoded role list is replaced by the capability, and the three **"Add contact" buttons
— previously ungated entirely** — are gated too. Asserted on rendered markup through `react-dom/server`
for ten positions: Add, Edit and Delete each appear **exactly** when the position holds the capability, and
the holder set equals the list the change replaced.

That row set alone cannot tell a capability check from a role list naming the same roles, so the fixture
also asserts the **structure**: the old list must be gone and the capability consulted by name. If someone
reintroduces the list, every rendered row stays green and that one goes red.

---

## UID 1450 — the report-only gate

**Keyed on `app.router.stack` and `layer.match()`** — the router's own compiled matcher. Phase 1 measured
why nothing else will do: 25 of 56 mutating routes reach their capability outside their own handler text,
11 through an outer table, one exclusively so.

**The table declares the CLASS of authority, never which capability.** Naming the capability would be a
second model of the guard — the defect class this workstream keeps closing — and it would drift
permissively the moment a guard moved. So the table says `capability` / `ownership` / `public`, the harness
**measures** the class guard-outward, and the two are asserted to agree in both directions, including that
a route with no measurable authority is **absent** from the table. That absence is the mechanism.

### Four outcomes, not two

A two-state report cannot see two distinctions that matter here:

- **capability denial vs environment kill-switch** — both are 403; UID 1606b is what makes them separable
  at all;
- **no capability vs no authority** — `PATCH /tasks/:id/recurrence` is guarded by project ownership and by
  no capability whatsoever. A naive *"no declared capability → refuse"* gate closes it, and that is
  exactly where the eighth instance of a gate closing a legitimate path would come from.

### The report, at boot

```
[route-authority] mode=report — 56 mutating route(s) on the router;
                  declared 53 (capability=49 ownership=1 public=3); undeclared 3; stale 0
[route-authority] WOULD REFUSE (undeclared): POST /integrations/odoo/named-templates
[route-authority] WOULD REFUSE (undeclared): POST /integrations/odoo/notifications/read
[route-authority] WOULD REFUSE (undeclared): POST /nexora-ai/chat
```

**The report is not clean, and enforcement therefore stays off.** Those three are findings 2–4 from
Phase 1, each needing its own decision. Undeclared routes are named individually because *"3 undeclared"*
is exactly the shape of a number people stop reading. Stale declarations are reported in the other
direction — a declaration for a route the router does not serve means the table has drifted.

### Report-only is inert, and that is asserted in both directions

| claim | evidence |
|---|---|
| report mode changes nothing | the undeclared route still answers **200** to a zero-capability account, and the write **still lands in the store** |
| the report still sees it | `WOULD REFUSE (undeclared, hit N)` for that request |
| the gate can actually refuse | under `ROUTE_AUTHORITY_MODE=enforce`: **403 `ROUTE_UNDECLARED`**, and the write does **not** land |
| enforcement is deny-by-default, not deny | a **declared** route under enforce still answers from its own guard, untouched by the gate |

One run can only ever support one of the first and third claims, which is why both modes are booted.

---

## The defect that made the live half a no-op

The first version registered the request-time audit with `app.use(...)` at the **end** of the file, after
every route. **It never ran** — middleware registered after a matching route is dead code, because the
route has already ended the response.

**The boot audit worked**, and that is what made this easy to miss: the static half reported 56/53/3
correctly while the live half observed nothing and `enforce` refused nothing. Three rows caught it —
the hit-counter row, and both enforce rows. The handler is now a hoisted function declaration registered
before the auth gates, with the table still beside the route list it describes.

---

## Regression, and one row measured at base

| suite | branch | base `c7698da` | verdict |
|---|---|---|---|
| `crm-hotfix-matrix` | **132/132** | — | green |
| `rbac-stage1-matrix` | **110/110** | — | green |
| `rbac-stage2-matrix` | **78/78** | — | green |
| `r22-capability-vocabulary-matrix` | **35/35** | — | green |
| `r22b-drift-repair-matrix` | **43/43** | — | green |
| `r22-role-migration-matrix` | **15/15** | — | green |
| `r25-role-integrity-matrix` | **32/32** | — | green |
| `r23-task-write-agreement-matrix` | **18/18** | — | green |
| `tenancy-key-matrix` | **34/34** | — | green |
| `gates-neutralisation-matrix` | 51/53, exit 1 | **51/53, exit 1, same two rows** | **pre-existing** |

`gates-neutralisation-matrix` is R-14's own harness for the six gates this round moved one of, so it was
run at base in an isolated worktree rather than assumed. Identical: the two failures are
`ENGAGEMENT the probe actually wrote the store` and `ENGAGEMENT NBSP survives in clientName` — the
`clientName` write-once rows R-15 documented, and nothing this round touches.

**Worth noting about that suite:** its `GATE PUT client-contacts/:id` row passes both before and after the
capability move, because a zero-capability employee holds neither capability. The row is insensitive to
*which* capability guards the route — so it would not have caught the move, in either direction. That is
the limit of a gate test written against one subject.

---

## Limits added by this phase

- **The three Odoo-writing routes are exercised with `ODOO_URL` pointing at `http://127.0.0.1:9/144.21.58.183`.**
  This satisfies `rejectNonTestServerWrite`'s host check while every request goes to a dead **local** port,
  which is the only way to reach the capability gate at all — the env guard runs first. Neither Odoo host
  is contacted, and that is asserted rather than promised: a holder's request returns **502**, the local
  connection being refused.
- **A holder is proven to get *past* the gate, not to succeed.** 502 shows the request reached the Odoo
  call. What Odoo would have done with it is not tested.
- **The DOM fixture is server-rendered markup, not a browser.** It proves the component emits or omits the
  controls per position; it does not prove the stylesheet paints them, and it does not exercise a click.
- **The deployed role store is still never read.** Every `held`-axis result, and the migration's real
  effect, remain measured against seeded stores.
- **`ROUTE_AUTHORITY_MODE=report` adds one middleware to every mutating request.** It resolves the route
  by walking the router's layers, which is O(routes) per request. Measured as correct, not as fast; no
  performance claim is made.

---

---
---

# R-31 — the three decided routes, and why enforcement is still OFF

The three routes the report named are decided, so **the report is now clean**:

```
[route-authority] mode=report — 56 mutating route(s) on the router;
                  declared 56 (capability=50 ownership=2 public=3 unbuilt=1); undeclared 0; stale 0
```

| route | decision | measured effect |
|---|---|---|
| `POST /named-templates` | `createEngagement` | 403 with an authority message to a zero-capability session; the refused write does **not** reach the store |
| `POST /notifications/read` | ownership-scoped | reports `{marked, withheld}` instead of a bare `ok`; the audience predicate is now **one function** shared with `GET /notifications` |
| `POST /nexora-ai/chat` | `unbuilt` — a **named exception** | held to its own justification by an assertion, see below |

## The `unbuilt` exception earns itself

The justification for leaving a route ungated until its section is built is that the route *does nothing*.
That is a measurable claim, so it is measured over the **whole transitive closure**, not the handler body:

```
POST /nexora-ai/chat    closure calls: 14   outbound: none   store-writes: none
```

Requested read, answered: the handler reaches exactly `answerNexoraQuestion`, `buildChatContext` and
`formatList`. `buildChatContext()` returns hardcoded empty arrays; the reply is one of three constant
strings. **No external service, no store write, nothing billed, no client data transmitted.** So the
exception is correct and costs nothing.

**And it cannot outlive its justification.** The day Nexora is wired to a real service, the assertion goes
red and the exception has to be re-decided rather than carried forward by inertia. That, rather than the
comment, is what makes "leave it until the section is built" safe.

## Two things the ownership ruling could not be, as stated

**`notifications` is `const notifications = []` — in-memory, never persisted.** No `NOTIFICATIONS_PATH`, no
`saveNotifications`. Two consequences:

1. **A correction to this document.** The Phase 1 finding said this route "mutates a firm-wide store". It
   mutates a firm-wide **in-memory list**, lost on restart. The hole was real — any authenticated session
   could clear every tray — but it was never a persisted write, and the earlier wording overstated it.
2. **`read` is one boolean per entry, not per account.** So a caller may now only mark entries the audience
   predicate says they can see, which closes the firm-wide hole — but marking an entry you legitimately see
   still clears it for every other recipient of that same entry. **That is not true self-scoping**, and
   making it so is a store-shape change recorded for its own round rather than half-done here.

**And a vacuous green I wrote and then removed.** The first version of that fixture seeded
`DATA_DIR/notifications.json` and asserted the entry was still unread there. The row passed while measuring
nothing but its own input file, because the server never opens it. The behavioural rows are gone; what
remains is the structural one — **one audience predicate, two call sites, asserted as counts** — plus the
limit stated as a passing assertion rather than as prose.

## A gap this round found in the Phase 1 instrument

Declaring `notifications/read` as `ownership` made the harness disagree with its own measurement, and the
cause was real: **the authority predicate modelled authorization by REFUSAL and missed authorization by
FILTERING.** A route that decides per record and simply skips the rest never answers 403, so it measured as
having no authority — which is false, and is exactly how `GET /data` withholds rows from a client.

Now derived, not listed: a scoping guard reads the caller, does **not** deny, and — the part that stops it
matching everything — **its result is tested at the call site.** `appendAudit` also reads `req.account`, and
its value is discarded, so it is not a gate.

Underneath that sat a plain bug with a **permissive** direction: `subtreeFacts` matched `MemberExpression`
but not `OptionalMemberExpression`, so every optional-chained caller read was invisible.
`notificationAddressedTo`, whose whole body is `account?.roleKey` / `account?.name`, measured as not
reading the caller at all.

**So: does the fixed instrument change the Phase 1 census you accepted?** Measured rather than argued — the
current harness run against the unmodified base tree at `c7698da`:

| | public | authenticated |
|---|---|---|
| capability | 0 | **47** |
| authority-only | 0 | **3** |
| none | **3** | **3** |

**Identical to the accepted report, residue 6.** The fix moves nothing that was already reported.

## The gate test no longer depends on a hole existing

Closing the last three routes broke six rows in the Phase 2 harness, and that exposed a flaw in them: they
drove `POST /named-templates` *because it was undeclared*. **A gate tested only by the holes it happens to
have is untested the moment it succeeds** — which is when it most needs to be trusted.

So a declaration is now **removed by mutation** and the gate measured against the route that removal
undeclares (`POST /nexora-ai/chat`, chosen because it writes nothing). Report mode names it and still
serves it; enforce mode answers 403 `ROUTE_UNDECLARED`; a declared route is untouched and still refuses
from its own guard. `server/index.js` is restored byte-identical, sha256-verified, with the restore bound to
process exit.

## Enforcement is NOT enabled, and this is why

The precondition was a comparison of the **deployed** `roles.json` against the seed. **I could not perform
it:** the deployment is a systemd unit on a remote host (`APP=/home/ubuntu/kozman-dashboard`), the local
`.env` sets no `DATA_DIR`, the default `<tmp>/kozman-data` does not exist, and every `roles.json` on this
machine is a harness fixture or the committed seed. `demo-data-backup-2026-07-08.json` is an **Odoo** export
with no `roles` key.

It is already known to disagree — `deploy-boot-guard.sh:17` records the deployed store carrying **seventeen**
distinct capability names against the seed's nine.

**That drift does not move the widening**, and the reason is structural: the migration keys on **role
names**, so the post-migration holder set is `{admin, ceo} ∪ {coo, cfo, hr_head, operations, manager}` on
any store containing those keys, whatever capabilities they currently hold. Three things stay unverified:

1. that those five role **keys** exist in the deployed store (near-certain; unverified);
2. **custom positions** — an operator-created position receives nothing and **loses the previously ungated
   "Add contact" button**. Nameable, not sizeable from here;
3. deployed `admin`/`ceo` normalisation — self-heals via the UID 1537 repair each boot.

**Separately, enforcement and that comparison guard different risks**, and it is worth being explicit rather
than treating one as cover for the other. Enforcement refuses *undeclared routes*; it is keyed on route
patterns and does not read the role store at all. With zero undeclared routes it would refuse nothing. The
role-store question is about whether **1606a** widened correctly, and that shipped already, independent of
the gate's mode.

Enforcement stays off anyway, for a reason the brief states directly: *"then enforce, after a period with
the report clean."* The report has been clean on a fixture for minutes and **has never run on the deployed
host even once**. Flipping the default would make production traffic the first traffic to meet the gate,
which is the whole thing the report-only period exists to avoid.

To satisfy the precondition, on the host:

```bash
sudo systemctl show kozman-dashboard -p Environment --value; node -e 'const r=require(process.env.DATA_DIR+"/roles.json");console.log(r.map(x=>x.key+": "+(x.actions||[]).length+" ["+(x.isCustom?"CUSTOM":"builtin")+"]").join("\n"))'
```

Then, once its own boot report reads `undeclared 0; stale 0`, enforcement is one variable:
`ROUTE_AUTHORITY_MODE=enforce`.

---

## What Phase 2 keyed on — the Phase 1 findings that became the design

The design constraint is *key on something the router can enumerate*. This phase establishes what that
means concretely:

- **`app.router.stack` is the enumerable surface**, and it is reachable in-process. It is also
  **environment-dependent** — six routes exist only behind a flag. A gate that reads it at boot sees the
  routes that boot registered, which is the right semantics but has to be stated.
- **A route's declared capability cannot be derived from its handler's text.** 25 of 56 reach their
  capability elsewhere; 11 through an outer table; 1 exclusively so. The declaration has to move *to* the
  route, which is the point of the round.
- **Three routes must stay public**, and they are identifiable by asking the auth layer rather than by
  copying a list.
- **Report-only must distinguish four outcomes, not two** — capability, authority-without-capability,
  public, nothing — or the three ownership-guarded routes read as violations and the report is noisy where
  it needs to be trusted.
- **The rollout risk is concrete, not hypothetical.** Seven prior instances on this project of a new gate
  closing a legitimate path; the two `authority-only` client-contacts routes and the ownership-guarded
  recurrence route are exactly where an eighth would come from, because a naive "no declared capability →
  refuse" gate closes all three.
