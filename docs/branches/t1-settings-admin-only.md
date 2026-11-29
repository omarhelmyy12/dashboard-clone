# T1 — Settings is Administrator-only (interim), plus the last-administrator guard on a template edit

Branch `t1/settings-admin-only`, cut from **`b4940e1`, the DEPLOYED commit**, not from `main` (`d61aac2`,
merged and not deployed). Own worktree, own lane.

| commit | what |
|---|---|
| `fd310c9` | Settings Administrator-only: the page gate, 12 server routes, the audit feed, the client load point |
| `5d48e7a` | L1 — a template-only account edit now runs the last-administrator guard |
| `ac09678` | `docs/settings-admin-only-matrix.mjs` + the live-roles fixture |
| `fe0e2fc` | three existing suites re-pointed at the new policy |
| `71221eb` | the three findings from this lane's own adversarial review |
| `85aaa24`, `2306fc3` | the record, and the audit handoff |
| `dc6e279`, `f7bdf2e` | the audit's fixes 1, 2 and 4, and a row from this round with the same shape |
| `beb76bc`, `07818bb` | the derived guarded set, and the record corrections the audit required |
| `1f1a0eb`, `0f07339`, `33432ad` | two suite fixtures, the numbers, and the self-audit correction |
| `8d64e3f` | the second audit: legacy entries, id reuse, the tray, and the ADMIN_EMAIL restart |
| `b77a9bb` | the route table comes from the router, with two more controls |
| `bce0610`, `(this)` | the three PASS→FAIL rows, a copy that proves it is complete, and this record |

> **AUDITED THREE TIMES, 2026-09-20. The first two were SELF-audits and say so; the third was the first
> INDEPENDENT one. Required fixes closed. Not deployed.**
> The first found the rename bypass, three rows that could not fail, and a defect in this lane's own port
> isolation (§9). The second said **do not merge**: the remedy for the first had traded one defect for two
> — a ledger whose entire history belonged to nobody, and account ids that were reissued — while leaving
> the same attack live in the subsystem the pattern was copied from (§10). **The third — the only pass by
> somebody with no provenance here — overturned what both self-audits had signed**: a write-time
> resolution that never ran, and two name-writing paths that never moved the rename clock (§12). All of
> it is closed.
> Where a self-audit CLEARS the work, that is this lane agreeing with itself, and it is not evidence —
> and the third pass is what that sentence was predicting. **The fourth is the same auditor again, by the
> operator's instruction; §11 lists what it is being handed.**

## 1 — Why

The operator, 2026-09-19: *"Close Settings to everyone except the Administrator … The reason is the editor
that strips access on save. It is still live, and telling people not to open a screen is not a control —
removing their ability to open it is. That holds until that defect is fixed, and it should be reviewed
again afterwards rather than left as a permanent shape by accident."*

An unchanged **Save** in Settings → Roles & Positions stamps `capabilitySchemaVersion: 1` on the saved row,
which stops it inheriting its template's capabilities. Measured, per row, with the shipped handler: coo −13,
hr_head −13, manager −12 each, operations −16 / −6, senior −10 each, employee −4 each.

## 2 — The position before the change (b4940e1), measured

The page gate is `viewAdministration` (`shared/company-role-model.mjs:50` → `src/lib/permissions.js:72-73`).
Only **#1 Administrator** and **#18 Hani (ceo)** hold it. **The server checked none of that**:
`viewAdministration` has zero references in `server/index.js`.

| Settings section | client gate | server gate | who the server admitted |
|---|---|---|---|
| Roles & Positions | roleKey admin/ceo | `manageRoles` | #1, #17 (coo), #18, and #16 once active |
| Activity Log | roleKey admin/ceo/coo | role-key list | full feed: #1, #17, #18 |
| Automations | roleKey admin/ceo/coo | `runFirmWideJobs` | writes: #1, #3, #4, #17, #18; rules readable by all staff |
| Services & checklists | `canAddLead` | `createEngagement` | #1, #3, #4, #17, #18 |
| Email (SMTP) | roleKey admin/ceo | `manageIntegrations` (PUT) | write: #1, #18; **read: all staff** (host, user) |
| Connected systems, User settings | none | — | anyone who can open the page |

## 3 — What changed, and what deliberately did not

- `settingsAdministratorOnly(req, res)` (`server/index.js`, above the services routes) at the **start of
  every route whose only caller is the Settings screen**: POST/PUT/DELETE `/roles`, GET/PUT `/email-config`,
  GET/PUT/POST `/automations…`, POST/PUT/PATCH/DELETE `/services…`. The audit log's firm-wide feed follows
  the card and is now the exact Administrator's.
- `canAccessPage(user, "settings")` is ANDed with `isExactAdministrator`, **added to** the capability check,
  not in place of it.
- The client loads the SMTP config, the automation rules and the audit feed **on entering Settings** instead
  of at mount for every signed-in user, and loads the first two once, so re-entering cannot overwrite an
  unsaved SMTP form.
- **No capability, role template or stored role row is touched.** `runFirmWideJobs` and `createEngagement`
  gate work far outside Settings (CRM, engagements, milestones, closings, named templates, the overdue
  scan), and one stored row serves several positions, so the change is a check at each Settings route
  rather than a change to who holds what. Reads other screens use stay open: GET `/roles` (the rank
  registry), GET `/services` (the CRM service list), `/status`.

**L1**, in the same branch because an Administrator-only gate makes it far worse: `PUT /accounts/:id` with
only `roleTemplateKey` derives and writes `roleKey` but never ran `wouldRemoveLastAdmin`. Reproduced on the
real server at base: `{roleTemplateKey:"company_ceo"}` on the only Administrator returned 200 and left
`#1` stored as `ceo`, with no way back through the API.

## 4 — Who loses what (production, from the 2026-09-19 snapshot)

Nothing is lost until this is deployed.

| who | loses |
|---|---|
| **#18 Hani (ceo)** | the whole Settings page: Roles & Positions, Activity Log, Automations, Services, SMTP, Connected Systems, and the notification-mute toggles, which live nowhere else. By API: role writes, SMTP read and write, the automation rules read (`GET /automations`), the automation writes and "Run now", the service writes, and the firm-wide audit feed |
| **#17 Dina (coo)** | by API only (she never had the page): role writes, the automation rules read, the automation writes and "Run now", the service writes, SMTP read, and the firm-wide audit feed |
| **#3 Fawzi, #4 Heba (managers)** | by API only: the automation rules read, the automation writes and "Run now", the service writes, SMTP read. They never had the firm-wide audit feed |
| **#16 Dalia (invited, hr_head)** | once her account activates, the same as #17 **except the firm-wide audit feed, which `hr_head` never held** — that feed was `admin`, `ceo`, `coo` only. An earlier draft of this table said "the same as #17" and overstated it |
| **#2, #5–#15** | by API only: the SMTP host and user read, and the automation rules read. Neither was ever visible to them in any screen |
| **#1 Administrator** | nothing |

The automation rules read (`GET /automations`) was open to every signed-in staff account and is the loss
that is easiest to miss, because no screen but Settings ever displayed it. Its scoped shape — rules with
the firm-wide counts stripped — is gone with the route's dead branch (§3).

`POST /notifications/scan-overdue` is **not** narrowed: it is the manual trigger for the daily 9 a.m. job,
no screen calls it, and it answers to `runFirmWideJobs`, a capability that covers work outside Settings.
It does run the same automation rules, and it writes no audit line — both pre-existing.

## 5 — Evidence

- **`docs/settings-admin-only-matrix.mjs`** — the real server, the 13 live role rows as a fixture, one
  synthetic account per live position shape. **Base `b4940e1`: 151/210** — 59 red: the CEO's Settings page,
  54 Settings routes, the two rename rows, and L1. That is exactly what was not already restricted.
  **Here: 210/210**, with 0 rows that passed at base failing. Against the pre-audit tip `2306fc3` the two
  rename rows are the ones that go red — the renamer reads 11 of the Administrator's entries there.
- **Mutation grading of that matrix** (at `ac09678`): the 12 route guards, the shared helper, the page gate,
  the audit feed and the L1 guard removed one at a time, **16 killed with the exact predicted failing rows**,
  the tree restored clean each time. One declared survivor: when the client loads Settings data, which a
  server matrix cannot observe.
- **24 existing suites at base and here**: identical failing rows except the four updated on purpose. Each
  updated row was run red at base.
  - `uid1739-company-scope`: `isExactAdministrator` call sites 7 → 9, both new ones **named**.
  - `crm-hotfix` S6: the manager is refused `automations/run` **by the Settings gate's message**, while
    `scan-overdue` (the same capability, outside Settings) stays permitted.
  - `rbac-stage1` D3/H: senior 403 with no automation data; ceo and coo on own-events.
  - `t1-audit-remediation`: see §6.
- `vite build` clean. The app loads in a browser with the changed modules and no console errors; **the
  authenticated render was not checked here** (this lane does not type passwords into login forms), and the
  page predicate the matrix exercises is the one App uses (`src/App.jsx:1143` takes `roleKey` from `/me`).

## 6 — What this lane's own adversarial review found, and what it fixed

Three lenses (bypass, regression, lockout), every finding sent to a skeptic. Three survived, all caused by
this branch, all now closed in `71221eb`:

1. **Re-entering Settings overwrote the SMTP form.** `emailCfg` is the form state.
2. **`t1-audit-remediation-matrix` was unreadable, and my comparison could not see it.** The suite crashes
   before its print loop, so both runs printed nothing and the base-vs-fix comparison called them identical
   — a zero-row output passing a nothing-changed check. It now prints on the way out and labels the run
   incomplete. Its `ODOO_DB` was `"mock"`, which the write allowlist refuses, so **47 rows were grading that
   refusal instead of their own subject**: with the allowed name, base goes 79/126 → **118/135**. The rest
   (17 red at base, 16 here) are pre-existing and not from this branch.
   The stage-phase authority rows are now driven by **an Administrator with `manageRoles` denied**, the one
   supported way to hold the service routes without the phase authority, so the phase gate stays the only
   barrier and its eight detections survive instead of being masked by the Settings gate.
3. **`uid1620-runtime-authority-class-matrix`: six mutants graded the union of two gates.** They neutralise
   a capability layer on a Settings route and were driven by an employee, whom the Settings gate now refuses
   first. Re-pointed at the denied-capability Administrator: 120/120 at base and here.

Refuted at the time, all pre-existing at `b4940e1` — two of them corrected by the independent audit below:
- the audit log's own-events filter matches a **display name**, and any `manageMembers` holder can rename
  itself to read another actor's entries. **This lane refuted it as pre-existing and was wrong to leave it:
  closing Settings to everyone else made it the only route around the restriction. Fixed in §9.**
- reconciliation apply can demote a **company-bound** Administrator with no last-admin guard. **The
  dismissal was wrong**: it rested on production's Administrator being companyless, but binding the
  Administrator to a company is an ordinary `PUT /accounts/:id` through the shipped API, and that is
  exactly the state in which the protected-identity check is no longer consulted. The 409 protects a
  companyless Administrator only. Still pre-existing, still its own ticket, no longer dismissed;
- an Administrator can deny itself `manageMembers` or `viewAdministration` with no self-check;
- any `manageMembers` holder can end the Administrator's sessions at will through name/position edits.

## 7 — Known limits

- **The last-administrator guard is raceable to zero administrators, at BOTH commits — under a specific
  precondition.** The guard is a check-then-act, so two concurrent demotions can each pass it and both
  write. **CORRECTED (third audit):** "raceable at every commit" overstated it. The window only opens when
  the request body carries a field whose handling does real I/O before the check — a non-null `clientId` in
  the trials that reproduced it. Without such a field the intervening `await`s resolve as microtasks, the
  check and the write are not separated, and five trials produced no race. It needs an Administrator to
  drive, it is pre-existing rather than introduced by L1, and the recovery is the same as §8 — a host
  restart with `ADMIN_EMAIL`. L1 closes the SINGLE-request hole, which is the one a person hits by
  accident; the concurrent one wants a serialised write and is its own ticket. Saying L1 "cannot lock
  everyone out" without this paragraph would be an overclaim.
- **Interim by intent.** Review when the Roles & Positions save defect is fixed. The Administrator can still
  trigger that defect: nobody should press Save on that screen until it is fixed.
- The Roles editor's page checkboxes do nothing for access (page access comes from the capability), and its
  "Not in effect" warning is wrong in the permissive direction. Untouched here.
- The client still carries its own role lists in `SettingsView.jsx` (admin/ceo, admin/ceo/coo). They are now
  unreachable rather than wrong, and were left alone.
- Not deployed. **Operator's decision, 2026-09-20:** the Settings restriction and the L1 guard ship
  **together, never apart** — the restriction alone turns a recoverable mistake into an unrecoverable one.
  Audit this branch first, then merge to `main` and deploy `main` once, which also lands the UID 1740
  write-gate boot line that has been waiting.

## 8 — L1's severity, stated correctly

Losing the last Administrator is **unrecoverable through the API** — re-promotion is Administrator-only,
so nobody can undo it from inside the app — and **recoverable by a host restart with `ADMIN_EMAIL` set**,
which re-seeds that account as an active Administrator at boot. Both halves matter: the first is why the
guard ships with the restriction, the second is why it is not a total loss of the system. An earlier
reading of this lane's — "recoverable today, because two people reach Settings" — was wrong at both
commits: the CEO could reach the Settings page, but could not restore an Administrator.

## 9 — What the first audit required, and what changed

Audited **ALLOW with required fixes** (2026-09-20) — **a self-audit, in its own words**: this lane
declined on provenance grounds, the operator overrode the decline, and the pass ran with this project's
memory rather than from the isolated clone. Read its clears as this lane agreeing with itself; read its
findings on their evidence, which is why they are all closed below. Twelve routes
guarded, the guard first in each handler, no thirteenth route found by static enumeration or by about
1,250 live requests probing casing, trailing slashes, encoded characters and method-override headers; the
Administrator lost nothing across twelve boots; the last-Administrator fix real (at base a sequential
template demotion is not refused at all). Then four required fixes, all closed here:

1. **A rename defeated the restriction.** The own-events fallback matched a writable display name.
   Now `appendAudit` records `actorAccountId` and the filter matches on it. Measured end to end in the
   matrix: at `2306fc3` the renamer reads **11** of the Administrator's entries; here **0**, while still
   reading its own. Entries written earlier, and by the unauthenticated paths, belong to nobody.
2. **Three rows could not fail**, all repaired and each proved failable by a mutant: `want` computed from
   `got` (the Org control), a 500 counted as success (`reached` is three-valued now), and any error body
   read as "correctly not firm-wide" (the audit-log shape is named now). Sweeping for the same shape found
   a **fourth — in a row written in this same round**: the rename row counted foreign entries in a list
   that is absent on an error. Also, the harness mock reported no `res.partner` name field, so the route
   could not read the client roster and withheld every entry from everyone; the own-events control was
   reading zero for that reason rather than for the filter under test.
3. **Record corrections** — §4 (the `hr_head` feed overstatement, the automation-rules loss spelled out),
   §6 (the reconciliation dismissal was wrong: binding the Administrator to a company is an ordinary API
   write, and that is precisely the state the protected-identity check does not cover), §8 (L1's severity
   in both directions), and the invite-completion audit line, which belongs to
   `docs/branches/t1-invite-password-rule.md` and had appeared in no record at all.
   **Still open from that list:** the audit reported three PASS→FAIL transitions at base whose cause was
   not the policy change. Five base failures here are not plain "reached with 200" — the CEO's page
   access, the two refused-by-the-gate message rows, and the two L1 rows — and all five are the policy.
   This lane could not identify the three from its own artefacts and is not going to guess: the next audit
   should name them, or the operator can relay them.
4. **Dead code in `GET /automations`** removed, with the telemetry decision recorded for whoever reopens
   the route.

**The weakest property, closed:** enforcement was a twelve-entry call-site list, and 67 of 119 matrix rows
survived deleting all twelve. `docs/settings-guarded-set.mjs` now DERIVES the guarded set — what the
Settings screen calls, what every other screen calls, and what the server guards — so a route added next
month fails until it is guarded. 13 Settings-owned routes, 1 shared, three controls that run every time.
Writing it found two defects in itself, both caught by its own rows.

**A downgrade this lane made, and why it stands:** the coverage-blocking finding was reproduced and then
downgraded, because a guard that is defined and never called still satisfies a regex match — the label
overstated what the check proved, while the change itself stays graded elsewhere.

**One defect of this lane's own, from the audit:** port isolation was not airtight. A refuter's base run
reached another lane's server and read its 401 as a result; a discriminating control caught it, and
without that control it would have reported a false result against correct code. The matrix now proves the
server it grades is its own — EADDRINUSE in the child's output, and a sign-in with this run's fixture
credential — and treats either failure as could-not-look. **How I will know it held:** every run prints an
`IDENTITY` line naming the port, the child's pid and its scratch directory before any row is graded.

## 10 — The second audit: the remedy traded one defect for two

**"Do not merge"**, at `33432ad`. The previous round's required fixes were confirmed closed; the
audit-filter remedy was the problem. Two of its findings were defects I introduced, one was a defect I
left standing in the subsystem I copied the pattern from, and one changed what "safe to ship" had meant.

**The shape of it, in the audit's words:** the sibling subsystem already had the right pattern —
notifications match on a target id first, with the legacy name as a fallback. The fix took the id half,
dropped the fallback, and left the spoofable original live where it came from.

1. **Legacy entries belonged to nobody.** The filter was id-only, and the entire deployed ledger predates
   the field: on first deploy every non-Administrator's history would have read empty, with
   `withheld: 0` — indistinguishable from "you have no activity", and a breach of the route's own rule
   that every withholding branch discloses. **Now:** the id decides whenever an entry carries one; a row
   without one falls back to the name, bounded by `nameChangedAt` so a caller matches only rows written
   since they took that name. A renamer's clock starts at the rename, so the history they renamed
   themselves to reach is all older, and excluded. The count is computed over the events, not over the
   post-ownership set, and discloses the caller's own unattributed rows as `withheldBecause.unattributed`.
2. **Account ids were reused.** `accountSeq` was recomputed at boot as the maximum over SURVIVING
   accounts: delete the highest-id account, restart, invite the next person, and they got the departed
   member's id — and their audit history. The old name key never had that exposure. **Now:** a persisted
   high-water mark beside the accounts, read by the reconciliation module too, which only ever rises; an
   id that cannot be recorded is refused rather than issued.
3. **The rename attack was still live in notifications.** **Now:** one predicate for both readers, the
   same `nameChangedAt` bound, and @mention rows resolve the name to an account id at write time when
   exactly one active account matches.
4. **The `ADMIN_EMAIL` restart restored the label, not the Administrator** — rank 1, 37 of 38
   capabilities, reset-password 403 — and that restart is the reason the whole restriction was judged
   safe. **Now:** it restores the role template and clears a deny override, names every field it
   restored in its log line, and states what it does not restore.

**The route set now comes from the router.** A parser is an enumeration of the registration forms its
author imagined: `POST /admin/account-reconciliation` is registered with a const path and was invisible
to it, and a Settings call made through a wrapper was invisible on the client side — the suite reported
11/11, exit 0, with a route unseen. `docs/settings-route-dump.mjs` boots the real server with Express's
route methods wrapped and records every registration with its handlers' own source; the parse is kept
only to be compared against it, and that comparison found the const-path route on its first run. Five
controls now, including one that hides a route from the parse and one that makes a Settings call through
a wrapper.

**The three PASS→FAIL transitions are resolved.** All three were green because the environment refusal
returned the status the row wanted, and repairing `ODOO_DB` took that mask away. One was live:
`/submit-completion` **is** client-reachable, by design — it is in `CLIENT_ALLOWED_ROUTES` and it is how
the portal asks for confirmation instead of closing a task. That row asserted a policy this app does not
have; it now asserts the boundary that is real. The other two were fixture-shaped: one read the seed's
capitalisation of a phase map the server folds by design, the other wanted a status the harness's mock
owns. The suite prints 135 rows and does not crash at this tip.

**Evidence:** `docs/settings-identity-and-recovery-matrix.mjs` drives all four fixes against the real
server, restarting it where recovery is the subject. **27/27 here, 12 rows red at `33432ad`.** Both
parent trees were verified by HEAD and by the code shape they should contain before anything was measured
against them — the audit found a lane handed a tree labelled `2306fc3` that was actually `33432ad`, so
the rename measurement was re-taken against a verified `2306fc3`: **11 of the Administrator's entries**,
as reported.

**What the remedy costs, stated rather than discovered later:**
- A legacy row carrying a name and no id is readable by an account with that name that has never been
  renamed. That is the audit's own accepted position — those rows are historical and nobody can add to
  them — and the bound removes the rename route to them. ~~A NEW account created with a departed person's
  exact name, never renamed, would still match their legacy rows.~~ **CLOSED in the third round:** creation
  stamps the clock, so a new account's fallback starts at its creation and reaches nothing older. The
  `CLOCK` rows drive it end to end.
- An @mention whose name matches no active account, or more than one, stays name-addressed. Resolution
  refuses to guess between two people with one name. **After the third round this is the tray's ONE
  residual:** two active accounts sharing a display name both receive a mention of it (§12).
- A client can provoke a 409 on their own task and learn that internal evidence is missing, which is the
  oracle the old (wrong) row was worried about. Bounded to their own task and to a boolean; ticketed, not
  closed here.

## 11 — Audit handoff

This lane built all of it and cannot audit it. The first two passes were **self-audits** and their
required fixes are this lane's code. **The third pass was the first independent one** — empty memory
store, fresh clone, its own probes — and it found two things two rounds of self-review had read as
working. **The operator's instruction for the fourth: the same auditor again**, because they have no
provenance here, they already hold the probes, and the probes run against either tree. What is new since
their brief is §12; the list below is what they asked for last time and still stands.

The clone at `D:/kozman-audit-settings/ERP-dashboard` (from GitHub, worktree clean, fast-forwarded to this
tip) is where that pass should run. Its project path has no memory store — the probe to prove it is to ask
the session to list its own memory directory, and the same question in this lane's session lists 121 files at the time of writing,
which is the control that the probe can fail. The operator sends the brief; this lane does not write it.
(The clone now carries an installed `node_modules` from the last pass; that is dependencies, not work.)

**What the third pass should attack first — the second round's fixes:**

- **The `nameChangedAt` bound.** It is a timestamp comparison on two subsystems. What happens when the
  stamp is absent, when clocks differ, when an entry has no `ts`, when a name is re-taken twice? Is there
  another writable field either fallback can be steered by?
- **The persisted id sequence.** What happens when the file is deleted, corrupted, or restored from an
  older backup than the accounts beside it? Does the reconciliation module's floor hold under its own
  preview/apply hash binding?
- **The `ADMIN_EMAIL` restart.** It now clears a deny override. Is that the right power for a boot path,
  and is what it does NOT restore stated correctly?
- **The route dump.** It patches Express's prototype and imports the server. Does anything register a
  route it still cannot see — a router mounted with `app.use`, for instance?
- **The old questions, again.** Entries before this change carry no `actorAccountId`; is "belongs to
  nobody, unless the name matches and predates nothing" right?
- **The derived guarded set.** It is a static analysis with two known defects already found in it. Feed it
  a Settings route it should catch and one it should not; check the three controls actually control.
- **The repaired rows.** Each was proved failable by one mutant. Is one mutant enough, and is there a
  fifth row of the same shape that nobody has looked for yet?
- **The audit-log route is now the only Settings-owned route guarded by an inline check** rather than the
  helper. Is that a real distinction or a hole?

**And what §12 added, which nobody has looked at yet:**

- **`asPositiveId` at six sites.** F1 was a default that passed its own type check. Is there a seventh
  site, a caller that legitimately passes 0, or a store whose reader now sees `null` where it used to see
  `0` and treats the two differently?
- **The sequence file's absence refuses creation.** Is refusing *creation* the right blast radius — and is
  `ACCOUNT_SEQUENCE_INIT=1` safe to leave set, or does it need to be a one-shot the deploy removes? What
  happens when the file is present but corrupt, or holds a mark BELOW the store?
- **The ledger floor.** `accountIdsFromLedger` reads `facts.accountId` only, so the authority-change event
  (which nests it under `accountAuthorityChange`) does not raise the floor. The ledger is also capped at
  2000 entries. Is "a floor, not a guarantee" good enough, and does the cap bite before the store does?
- **The rename clock at apply time.** It is stamped outside the hashed plan on purpose. Does that leave any
  path where preview and apply disagree about what changed — and does `hasOwnProperty("name")` plus a
  string compare catch a rename that only changes case or whitespace?
- **The creation stamp.** Every created account now starts its clock. Does any path still create an account
  without one (reconciliation, invite, admin seed are covered — is there a fourth)?
- **The tray's one residual**, named in §12: two active accounts sharing a display name both receive a
  mention of it. Is that the only remaining way a personal notification reaches somebody it was not
  addressed to?

**The original claims, still standing and still worth re-testing:**

1. **The guard cannot lock everyone out.** `wouldRemoveLastAdmin` now runs on the `roleTemplateKey` branch.
   Is there any other path that removes the last Administrator, or any legitimate edit it now blocks? If
   this one is wrong, the deploy is unrecoverable, which is why it ships with the restriction.
2. **Only the exact Administrator reaches Settings**, on the screen AND on all 12 routes — and by no route
   variant, sibling route or client path.
3. **Nothing outside Settings moved.** No capability, template or stored role row changed; the shared reads
   stay open; `runFirmWideJobs` and `createEngagement` keep their meaning outside Settings.
4. **The Administrator keeps everything**, including through the shipped member-management UI.
5. **The matrix can fail**: 151/210 at `b4940e1`, 210/210 here, and 16 + 5 mutants killed on exact predicted
   rows. Re-derive the predicted sets rather than trusting them.
6. **The three re-pointed suites still grade what they name.** The stage-phase rows and the six uid1620
   mutants are now driven by an Administrator with the capability denied per account. Is that actor
   reachable in production, and does each row still fail when its own gate is removed?
7. **The suite repair is honest**: `ODOO_DB` "mock" → "kozmandb" took `t1-audit-remediation` from 79/126 to
   118/135 at base. Are the remaining 17 failures really pre-existing and unrelated?

## 12 — The third audit: the first independent one, and one fix that never ran

At `de0094a`, and **independent at last** — an empty memory store, a fresh clone, and the merge-base rather
than `main` as the base, because `main` has moved past the branch point. The headline was re-derived from
the router's own table and holds: **12 Settings routes across 8 non-Administrator roles, 96 calls and 96
refusals**; at base the same sweep admits three roles, two of which read other actors' entries.

**F1 — the write-time resolution was unreachable, and two rounds read it as working.**
`targetAccountId` defaults to `null`, `Number(null)` is `0`, and `Number.isSafeInteger(0)` is `true`: the id
branch was taken on the default and the name resolver was never called. **Every @mention stored
`targetAccountId: 0`, byte-identical to base.** The ambiguity guarantee was right only by accident — 0 is
falsy, so every reader fell through to the name branch. **Now:** `asPositiveId(value)` — a positive safe
integer, or null — at every site that takes an id from a caller or a store (`resolveAccountIdByName`,
`pushNotification`, the ledger floor, `submittedByAccountId`, and the notification loader's three fields).
**Graded by reading `notifications.json` after a real write**, not by reading the code.

**The sweep for the same shape found a second live instance — two lines above the line F1 fixed.** The
notification loader tested `taskId` and `projectId` with `Number.isFinite(Number(x))`, so **every tray row
written without a task came back from a restart pointing at task 0.** Measured, not read: the two rows
started red on the tree that had already fixed F1, which is the whole point of sweeping by shape rather
than by memory. There is now **one id primitive** — `asPositiveId`, an id or null, never 0 — at all six
sites, because two spellings of "is this an id" is how the next one gets missed.

A third instance is in the CRM assignment ids (`server/index.js:6096`): `Number(body ?? prior)` tested with
`Number.isSafeInteger`, so a null on both sides reaches the test as 0. **It is bounded and left alone**,
because the value is resolved to an account immediately (`assignedAccount` finds no row with id 0 and
returns 400) rather than stored. **The class rule this lane now applies: a value that is STORED must be
validated positive; a value immediately resolved is bounded by its lookup.** The executable half is the
`STORE` class in the identity suite — after a run that invites, deletes, renames, mentions and restarts, no
persisted id field is 0, and each row prints how many ids it actually looked at so that "none" cannot mean
"no such field".

**F2 — the clock did not always move.** Two paths wrote a name without stamping `nameChangedAt`:
- **The reconciliation apply.** A reconciled rename left the stamp null, so that account read the previous
  holder's legacy rows with a withheld count of zero. **Stamped at apply, not in the plan**: the plan is
  hashed and compared between preview and apply, and a timestamp inside it would not survive its own
  comparison.
- **Creation.** An invite stored a chosen name with no stamp at all, so the stated cost bounded only the
  rename route — a new account named for somebody who already has history read it. Stamped at invite
  creation, reconciled creation and the admin seed.

Enumerated **by search**: every write of a `name` into a persisted account row, in `server/index.js` and
`server/company-account-reconciliation.mjs`. Four writing paths, four stamps, one control — a change that
is **not** a rename must leave the clock alone, or the bound quietly decays into "nothing before this
account's last edit of any kind".

**Losing the sequence file is now an error, not a fresh start.** Absence beside a populated account store
is indistinguishable from a lost file, and a reissued id now inherits the departed holder's rows *by id* —
strictly worse than before the mark existed. The server refuses to allocate, says so at boot by name, and
`ACCOUNT_SEQUENCE_INIT=1` is the one-time initialisation, which writes the floor derived from the account
store and the ledger and records it in the ledger.

> **DEPLOY STEP — the live data directory has no `account-sequence.json`.** The first boot of this branch
> will refuse account creation (invitations, and the admin seed if it has to create one) and print
> `[account-sequence] MISSING … Account creation is REFUSED until the file is restored, or
> ACCOUNT_SEQUENCE_INIT=1 is set once`. **Start the server once with `ACCOUNT_SEQUENCE_INIT=1`**, confirm
> the `initialised the account id sequence at N` line and the ledger row, then restart without it. Every
> other route works throughout. This lane's own harness fixture had to be given the file for the same
> reason — a fresh scratch store with accounts and no mark *is* the loss case.

**The mark is monotonic by construction, not by the discipline of its callers.** "Only ever rises" was a
claim about every call site, and one broke it: the invite rollback restores the in-memory counter after a
failed write, so the next allocation would have written a number BELOW the one already on disk. No live id
was ever at risk — the rolled-back id belonged to nobody — but a mark that can move backwards is one
restore away from being the reuse it exists to prevent. `persistAccountHighWater` now writes
`max(on disk, requested)`. Measured: a mark restored at 500 beside accounts numbered under 13 issues **501**,
and the file never goes back down.

**The regression surface of a fail-closed change, measured rather than asserted.** The guard refuses
account creation, so the surface is every suite that boots the server and creates an account: **38 of them**
(two are long-running browser fixtures by their own headers, not assertion harnesses, and one prints its
result only under a mode that needs 5 minutes). Each failure was re-run **at `de0094a` with that commit's
own copy of the file**, because a red suite says nothing until the parent is red too.

**Four suites regressed, all for the same reason, all restored:** `account-odoo-link-matrix` (14/18 →
18/18), `t1-portal-categories-matrix` (1/17 → 13/17), `t1-provisioning-matrix` (19/26 → 22/26) and
`tenancy-key-matrix` (25/34 → 27/34), plus the 210-row matrix itself (208/210 → 210/210). Every one seeds a populated `accounts.json` and no
`account-sequence.json`, which **is** the loss case, so the server correctly declined to create accounts in
it. Each fixture now writes the mark, with the reason beside it. **Note for the next harness: a fixture
that seeds accounts must seed the mark too, or it is asking the server to do the thing this branch
refuses.** **Every other failing suite prints an identical last line at both commits** (14 compared that way, plus
the two browser fixtures) — pre-existing, and untouched by this round.

**Rename away and back loses your own history — and the comment now says so.** The clock ends up newer
than your own pre-id rows, so they are withheld *from you*; base kept them. It is disclosed as
`withheldBecause.unattributed` rather than silently dropped, and both halves are asserted: the row is gone,
**and** the count is 1. Those two rows are green at `de0094a` as well — they pin a cost, they do not fix a
defect — and they are red at `b4940e1`, where the history is still readable.

**The route dump asks Express twice.** View 1 patches the route methods and keeps each handler's own
source; view 2 captures the app from `listen` and walks `app.router.stack`, which sees the forms view 1
cannot: chained definitions, array paths, RegExp paths and mounted sub-routers. A `traversalControl()`
registers one route in each of those forms on a synthetic app and travels with the mechanism, so a walker
that stops seeing one says so in the same run. **The SET now comes from the router; guardedness comes from
the call view**, because the route-authority registry wraps every mutating route's first layer at boot and
the router's copy of the handler is a wrapper whose source contains no guard — reading guardedness there
reported 2 of 12. A route the router has and the call view does not is **guard-unknown, and unknown counts
as unguarded**.

**The remaining limit, stated precisely:** the SET and the guard are now derived from the server. What is
still client-side is **ownership** — which of those routes the Settings screen owns is derived from the
client bundle (the `useActions()` destructuring and the Settings data effect). A Settings-owned route that
no client code calls would not be attributed to Settings by that derivation, and would be graded as
somebody else's route.

**Two corrections to the record.**
1. **"Raceable at every commit" overstates the last-Administrator race.** The window needs the request
   body to carry a field whose handling does real I/O before the check — a non-null `clientId` in the
   trials. Without such a field the intervening `await`s are microtasks and the check-then-act never
   separated: five trials, no race. The race is real; its precondition is specific, and §7 now says which.
2. **One failed sweep row was this lane's expectation, not the code.** The capability middleware refuses
   before the Settings guard is reached, which is the documented layering — the row asserted the order it
   expected rather than the order the app has.

**The weakest property — "a personal notification reaches only the person it was addressed to" — and
whether the tray should decay.**

**No: decay is not what the tray is missing, and it already has more of it than the ledger.** Retention
drops entries older than 90 days and beyond the newest 200, applied on every push and again at load — so
every name-addressed row expires, which is not true of an unattributed ledger row.

**What the tray lacks is CLOSURE.** The ledger's name-addressed population is fixed: every row written
since `actorAccountId` existed carries one, so the fallback set only shrinks. The tray keeps *minting*
name-addressed rows — every mention of a name that matches no active account, or more than one, stores
`targetAccountId: null` by design. After F1 and F2 the residual exposure is exactly one case: **two active
accounts sharing a display name both receive a mention of it.** A renamer cannot reach rows written before
they took the name (the bound), and a newly created account cannot either (the creation stamp).

**So the fix belongs at the write, not on a clock**: an unresolvable or ambiguous mention should be stored
unaddressed and reported back to the person who wrote it, rather than delivered to everyone carrying the
name. That changes mention behaviour and does not belong on a gate branch — **written up as `docs/mention-addressing-residual.md`, with the one remaining case named and how to grade it.**

**Evidence for this round.**
- `docs/settings-identity-and-recovery-matrix.mjs` — **62/62 here, 47/62 at `de0094a` (15 red) and 31/62
  at `b4940e1` (31 red)**, all three measured with the final suite. New classes: `MENTION` (what the write
  stored), `CLOCK` (a new account named for somebody with history reads none of it), `SEQUENCE` (the
  mark's absence refuses creation, `ACCOUNT_SEQUENCE_INIT=1` initialises it once, and a restored mark
  above every account still decides the next id), `STORE` (no persisted id is 0).
- **The floor is `max(account store, ledger)`, and every row could have been satisfied by the store term
  alone** — the ledger half was code nothing exercised. It is measured now: the account just created is
  removed from the store, as a restore from a backup older than the invitation would have it, the mark is
  lost again, and the floor must still clear an id **only the ledger remembers**. A mutant that drops
  `accountIdsFromLedger()` from the `Math.max` turns that row, and only that row, red.
- `docs/uid1723-account-reconciliation-matrix.mjs` — **46/46**, five new rows: every reconciled rename
  stamps the clock, the stamp is the apply's own clock, a created account starts its own, accounts the
  roster never touched are given none, and a change that is not a rename leaves the clock alone. At
  `b4940e1` it stops at the first of them with all 16 renamed accounts unstamped.
- `docs/settings-guarded-set.mjs` — **19/19**, with the set from the router, the guard from the call view,
  a guard-inspectable row and the traversal control.
- Two rows in `IDS` were repaired: with the invitation refused, `newId` is `undefined`, and
  `undefined !== 9` and `0 >= 0` are both true — **the pair passed while nothing had happened.** They name
  the id first now.

## 13 — The id-reuse gate fired, four hours after it was built

§12 added a rule to this record: **before the first invitation, search the ledger for `removed account #`;
none and proceed, any and stop.** It came out of the third audit's adversarial pass, where a skeptic
created an account against a store whose top id had been deleted and watched it inherit the departed
holder's id, **their private notification and their support ticket**, as a five-capability junior.

**The operator ran it before onboarding six people on 2026-09-20, and it returned two hits** —
`removed account #19` (10:33:03.321Z) and `removed account #20` (10:43:41.442Z), deleted on 2026-09-15.
The deployed build allocates `max(surviving) + 1` = 19, so the first two people onboarded would have been
handed those ids. Nobody was created.

**Four hours between writing the check and it stopping a live mistake.** It is the clearest argument this
workstream has produced for the discipline: the rule was not written because anyone expected a hit — it was
written because a skeptic demonstrated the mechanism on a synthetic store, and the first human use of it
found the real thing.

**Measured on a store shaped like production** (18 accounts, both real ledger entries): the deployed build
issues **id 19** to the first new person and delivers the departed holder's private row into their tray;
the branch, booting once with `ACCOUNT_SEQUENCE_INIT=1`, prints
`[account-sequence] initialised at 20 from the account store and the ledger`, issues **21**, and delivers
nothing. **The branch closes this case because the ledger remembers the two removals** — the same entries
that triggered the stop, read by the `accountIdsFromLedger` term whose removal turns exactly one row red.

**What was done instead:** the two ids were burned — see `docs/reserved-account-ids.md`. Seeding
`account-sequence.json` on production today would have done nothing (the deployed build has zero
references to it), and hand-clearing the orphaned rows would have meant editing live JSON, which is the
riskiest action that was available.
