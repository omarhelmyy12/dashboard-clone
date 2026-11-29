# T1 — the role-row split: Phase A report and build record

Branch `t1/role-split`, worktree `D:/r48-roles`, from `main` at `9c8e896` (deployed); since rev 4 rebased onto `main` at
`330b850` (worktree `D:/r51-roles`). Brief:
`T1-builder-brief-role-split.md`. Sections 1–11 are the Phase A report, written before any code; the rev 2 and
rev 3 sections above them record the build.

**Rev 4 (2026-09-24): rebased onto `main` at `330b850` (the new CRM, rounds 1a to 6, live as `330b8502`), with the CRM's permissions carried across and tested.** **Nothing is applied.** The rehearsal waits on the two live pages, now saved from `330b8502`, and on the corrected roster workbook.

- **The rebase.** It was rebased onto `a23a03c` first. When rounds 5 and 6 merged and went live (23 Sep, 23:59:59Z), it was rebased again onto `330b850`.
  - Every conflict was a census pin, plus one list of UI actions. The merged tree has **92 write routes**: 75 capability-class and 91 wrapped. A grep found one pin that merged without a conflict (`uid1701`, now 92).
  - Rounds 5 and 6 added no capability and changed nothing in how roles resolve. On the synthetic pages the plan hash is the same as on `a23a03c`.
  - The suites now compare against the deployed `330b850`. `docs/lib/role-split-trees.mjs` refuses any other base.
- **The CRM carry (the bug you named).** The migration already copied every CRM key, including the hidden ones, because the planner reads each holder's raw set. The gap was in what the suites measured. They compared the accounts page, and that page hides the CRM keys from everyone but the Administrator until `CRM_ROLLOUT=all`. The carry is now tested three ways:
  - `docs/role-split-crm-carry.mjs` (new, in-process, 122 rows):
    - Each held CRM position row lists exactly its template's CRM keys.
    - Each unheld one lists its template's.
    - Each account has the same raw CRM keys, and the same whole set, before and after.
    - A planted strip is caught.
    - Seven mutants are killed as predicted (`MX1`-`MX7` in `docs/role-split-round3-mutants.mjs`).
  - `docs/role-split-crm-open.mjs` (new, on the server, 73 rows). It runs the split the way it will happen live:
    - The CRM is opened to everyone before the split.
    - The plan and the apply run with the CRM closed, as live runs today.
    - The CRM is then opened twice more.
    - Each time it is open, every holder signs in and calls one route per CRM key. Every answer matches the one from before the split, including the 11 calls on the two keys hidden longest (the handover queue and assigning a Project Manager).
    - On `330b850`, which has no split, 23 of the 73 rows pass.
    - Five mutants are killed: the planner dropping the keys; the CRM gate refusing positioned accounts; a later boot's repair stripping the keys (two kinds); and `accountCan` refusing four keys to positioned accounts. The other suites missed the last four.
  - The rehearsal, migration, editor, isolation and notifications suites pin `CRM_ROLLOUT=all` wherever they compare sets. The rehearsal table has CRM columns.
- **The table you approve now carries its own verdict.** A run where the third boot changes anyone, a CRM holder loses a key, or an account differs in a way you did not approve now opens with `VERDICT: FAIL: do not approve` and names the accounts. Before, it could read as clean on a failed run. It also states the third boot, and it lists the position rows nobody holds with their CRM keys.
- **Also in this rebase (from the review):**
  - a 409 `ROLE_ROW_SHARED` when a save would change a legacy row that several positions share;
  - the Roles editor's note on position rows;
  - Enable for a disabled account with no company (Org & Teams);
  - staff counts across both companies;
  - two comments corrected.
- **Runs.** The full sweep (`docs/run-suites.mjs`) ran on `fe1c76a` (the sweep's pins and one mutant prediction were then fixed in the next commit and re-run), then on the deployed `330b850`, one after the other. It covered 144 suites on the change (main's 134 plus the split's 10) and 134 on the base.
  - **90 green on both.**
  - **2 red on the change only:** `crm-r1a-matrix` (5 rows) and `crm-r56-matrix` (1 row). These are pins of facts this branch changes on purpose:
    - Q87's short title now maps to the Sr. Executive position.
    - admin, ceo and coo gain `receiveApprovalNotices`.
    - There are three more `isExactAdministrator(` sites.
    They are repinned, with the reason written next to each. Both suites are now green on the change, and red on the base on exactly the edited rows.
  - **42 red on both.** Each was re-run on both trees and compared failing line by failing line (a matching last line proves nothing). Every one fails in the same way on both trees, with these exceptions:
    - The identity-leak check counts 331 hits on the change against 204 on the base. The difference is only the role-split suites: the parked real names in seven older ones, and the company names inside the position keys.
    - `uid1739`'s probe harness names 17 boundaries on the change and 14 on the base, from each tree's own matrix. It fails on both because its owned-row pattern still reads "seven".
    - `clientid-write-sites` reports two more unverifiable computed-key writes. They are the disable/enable route's writes, over two fixed lists of status fields; neither holds `clientId`.
    - `deploy-gate-mutation` times out on both trees.
    - `r32-persistence-mutation` has the same three failing lines on both trees. Its source worktree was never mutated.
  - **The split's own suites:**
    - authority, CRM carry, CRM opened, editor, isolation, migration and notifications are green;
    - the mutant runner kills all 24 mutants as predicted. One prediction miss is recorded: a round-4 row inherits a round-3 mutant's state.
    - the rehearsal passes on synthetic pages from `330b850`, and fails as predicted under two mutants;
    - the Linux rollback: re-run on Linux at your request (Docker, Alpine, node 22, a non-root user, no network) on `3c370ff`: 7/7 as predicted.
- **The live rehearsal (24 Sep): approved.** It ran on your pages from `330b8502` (24 accounts, 13 role rows, 11 templates) and the corrected workbook (32 active people; Ohoud's Benchmark cell now ends in ".com"). **VERDICT PASS, plan `19da721c7778c49a90f983f7a6ffe6ed886b35fcf74f3cc9db597b93397e42e1`. You approved this plan on 24 Sep.**
  - 22 accounts are positioned. The Administrator and #16 stay on their rows. #16 goes from invited to disabled. 7 accounts differ from today, all as approved, and the third boot changes nobody.
  - The CRM holders (Mona, Dina, Hani) keep exactly their CRM keys, the hidden ones included.
  - Six accounts gain `receiveApprovalNotices`. Five of them already receive approval requests by role name. **Emam (#2) is a new recipient** (your 22 Sep decision). The first table did not show this: the harness's model of today's recipients wrongly counted the Operations Manager. That was fixed and the rehearsal re-run, with the same hash.
  - Independent checks (read-only) reproduced the plan hash from the pages and the workbook alone, and found every row correct.
  - What you were told before approving:
    - Approval and monthly-closing notices are re-routed when the new code is deployed, not when the split is applied.
    - The approval is tied to the live data at apply time. Any change refuses the apply safely.
    - The live accounts page keeps hiding CRM keys until the CRM is opened.
- **Known and not fixed (fast track):**
  - The Roles editor's ticks on a v1 legacy row leave out the CRM keys the resolver adds back. This is display only; access is unchanged.
  - Disabling an account does not list the CRM clients or handovers it handles. #16 handles none.
  - Two changes beyond the spec, both **kept by you (24 Sep)**:
    - The Roles editor's New CRM page box is now read-only ("opens with the pipeline or the handover queue"). You kept it on the condition that the six CRM permissions stay switchable per position. A read-only review confirmed this for the 18 unlocked position rows: an in-process check toggled each of the six on all 20 rows. The exceptions:
      - Both Managing Partner rows are locked, and reset to full access on every boot. A per-person deny is the only way to narrow a Managing Partner, and a roster reconciliation erases it.
      - A per-person allow gives back a permission removed from the row.
      - The CRM page opens only on the pipeline or the handover queue, but the server lets in a holder of any one of the six.
      A server test of the switching is to follow.
    - A legacy row's staff count now counts both companies.
  - Pre-existing on `main`: two registered CRM mutants (`handler-company` and `handler-capability`) no longer find their anchors.
  - Parked: renaming the real-looking staff names in the older suites.
- **Next.**
  - Merge into `main` ahead of round 7 (your instruction, 24 Sep).
  - Deploy and apply in one window, with your go for each step.
  - Round 7 rebases onto the merged split, and re-checks its handover runbook against the live build.

**Rev 3 (2026-09-22):** the operator answered §9; the build is in and graded; the three pre-rehearsal conditions are met (below). **Nothing is applied.** The live rehearsal waits on the two live pages and then on the operator's approval of its table.

**Status of rev 1:** items 1, 2, 4, 6, 7, 8 and 9 are complete. **Items 3 and 5 wait on the
live read** (§3): the permission system refused this session's read of the production stores for this
purpose, and the operator has been asked for the two pages the running server already serves. Every figure
below that comes from the 2026-09-19 role snapshot (`docs/fixtures/settings-admin-only-live-roles-2026-09-19.json`)
says so. **The snapshot is not the live store.**

How this was produced: five code readers in parallel (the model, positions, role-name dependencies, the
editor, the CRM branches), then a critic that re-opened about 120 of their citations and ran its own
searches for omissions. I then re-checked the decisive claims myself. Where a claim rests on a code read
rather than a run, it says so.

## Rev 2 — the operator's answers, what was built, and what to check before the rehearsal

**Answers (2026-09-22):** twenty rows, one per company and title; a separate position field, role names left
as they are; every existing account keeps exactly its access today (the extras Mona, Dina and the two
managers have through shared rows included; the operator removes them later in the fixed editor); unheld
positions start from their template alone; approvals go to holders of a new receiving capability (today's
recipients plus Emam); closing notices go to the Project Manager who signs that closing off plus the
Administrator, with a project attached, and to the Administrator only when no Project Manager can be found;
Dalia's account (#16) is disabled, not deleted, and audited; the remaining §9 questions follow the
recommendations, listed below for checking. **Nothing is applied until the operator approves the rehearsal
table.**

### Why the brief measured three Sr. Tax Associates (answer to point 9)

The brief's figures come from the 2026-09-19 review (`ROLES-SPEC-REVIEW-2026-09-19.md:41-42`), measured that
morning against the live accounts **before** round 1a was applied. At that moment Ahmed Aref was on the
`manager` row with the `staff_oversight` template (`:88` of that review: "manager / staff_oversight" →
"senior / staff_senior", "− 9" capabilities). Round 1a moved him to Sr. Tax Associate at about 12:00 UTC
the same day, which the operator had approved. So three accounts were on the `senior` row when the
measurement was taken, and four should be there today. The live read will confirm it by name.

### What was built (commits `a38de65` to `027ae59`; the checkers' fixes and your conditions are listed below)

| Piece | Where | What it does |
|---|---|---|
| Positions | `shared/company-role-model.mjs` `POSITIONS`, `positionForTitle` | 20 positions (11 Kozman, 9 Benchmark). `POSITION_TEMPLATE` is derived from them. Titles fold the dash family to a hyphen, and Ohoud's short title is Mariam's position in the model |
| Resolution | `resolveCapabilities` | An account with a `positionKey` resolves through the row with **that exact key**, which carries an explicit list; no template is unioned in. A missing row resolves to the account's overrides only (fails closed); the boot line names such accounts |
| Receiving capability | `receiveApprovalNotices` | In the oversight and operations-manager templates and the Administrator and CEO sets; the stored `coo` row gets it by a one-shot migration. It is **not** in the Head of P&O template, which the dormant account's old role name shares |
| Migration | `server/role-split.mjs`, boot step `[role-split]` | Planned on every boot from the live stores. Applied only on a boot whose `ROLE_SPLIT_APPLY` equals the plan hash, recomputed from the live data. Backups verified by sha256; apply; write; re-read from disk; roll back on any difference; ledger entry; two audit entries |
| Notifications | `notificationAddressedTo`, `scanClosings`, `closingNoticeManagerId`, milestone close | Approvals by capability. Closings: one row per project, with its project, to the Administrator plus that project's Project Manager when valid |
| Editor | `GET /roles` `effectiveActions`; `PUT /roles/:key`; `SettingsView` | Opens on the effective set; an unchanged save writes nothing; a legacy row still shared by different templates refuses a save (409); the audit entry records the effective change and the accounts affected |
| Writers | invite, account edit, roster reconciliation | Each sets the position from the account's own title in its own company, only when that row exists and matches the account's template |
| Disable / enable | `POST /accounts/:id/status`, Org & Teams "Enable" | Administrator only; audited; ends sessions; clears invite and reset links; reset links refuse a disabled account |
| Roster-sheet check | `planRoleSplit` rule 6, `ROLE_SPLIT_ROSTER` | The apply needs the roster workbook; any account whose company or title disagrees with the sheet, or that the sheet omits, stops the apply, by name |
| Rehearsal | `docs/role-split-rehearsal.mjs` | Reproduces the running server's figures, boots the change on a copy (plan → apply → steady), and writes the table; fails on any difference outside the approved set |

### The recommendations applied (operator point 8) — please check each before the rehearsal

1. **Hani's Benchmark title** "Managing Director & Tax Advisory" is the **Benchmark Managing Partner
   position** (same template and access), as the roster reader already treated it.
2. **The `admin` and `client` rows are untouched.** The Administrator, clients and the dormant account hold
   no position and resolve exactly as before.
3. **The Managing Partner position rows stay locked to full access**, exactly as the `ceo` row is today: Settings
   cannot edit them, and the every-boot full-access repair covers them too. *Changed after the checkers:* rev 2
   first said these rows would be ordinary editable lists, which would have quietly dropped today's lock.
   **Unlocking them is your call**; this round keeps today's behaviour.
4. **Templates only seed new positions.** A capability added to a template later reaches no position row
   without a migration. The CRM will need one when it is rebased (§8).
5. **Settings lists the position rows first**, grouped by company, each tagged Kozman or Benchmark and
   labelled "Title (Company)", with the remaining legacy rows after them.
6. **The client row's unchanged-Save defect is fixed in the same change**: it opens on `viewPortal`, and an
   unchanged save writes nothing.
7. **`coo` and `cfo` holders keep approval notices.** They are today's recipients by name: `cfo` through the
   oversight template, `coo` through its stored row.
8. **Only approvals and closings change routing.** Other notices addressed to "managers" by role name (task
   messages, documents, completions, engagements, digests) keep working, because role names do not change.
9. **"Month closed" counts as a closing notice**, so it gets the same two recipients.
10. **The CRM merges first; the split carries its capabilities across.** Your decision of 2026-09-22: round 1a is
    merging under the fast track, so this branch rebases onto it and brings the CRM's two capabilities onto the
    CRM position rows, **including the ones hidden until the CRM is switched on for everyone**. Without that,
    everyone loses CRM access the moment it is opened up. It is a **bug to fix, with a test, in the rebase** (§8).
    **Not built yet.**

### Consequences to approve (they appear in the rehearsal table where they touch an account)

- **The Administrator gets one closing notice per project** (per day, per kind), instead of one digest line.
  That is what attaching a project to each closing requires.
- **A second closing scan on the same day adds no duplicate row** (they carry a per-day key); before, every
  scan added a digest line.
- **An account whose template does not match its title's position is not positioned.** It stays on its current
  row with its current access, and the plan and the table name it. The same rule now holds in every writer, so
  no ordinary edit can later move it. (The checkers found that the first build positioned such an account and a
  later rename silently dropped it.)
- **Unheld Head of Partnerships & Operations positions get no approval notices by default** (the template does
  not carry the capability). Today, a Benchmark `coo` account would receive them by name. You can tick it on
  that position in Settings.
- **A closing's Project Manager is checked against the project's company as Odoo reports it**, the same fact the
  sign-off route checks. A failed Odoo read sends the notice to the Administrator only.
- **A disabled account cannot be re-invited** (409) or completed through an invite link issued before.
- **Only the Administrator can remove a disabled account.** A member manager's delete is refused (409), so the
  disable cannot be undone by deleting the account and inviting the person again.
- **A position key is never a role name.** Positions are assigned only from each account's own title and company;
  an account edit or invite that names a position key as the role is refused, even from the Administrator.
- **The route census now counts 72 write routes** (the new disable/enable route), where the deploy check
  printed 71.
- **An edit that changes someone's title to one with no position** puts them back on their legacy row. That
  is today's behaviour for any free-text title.

### What the graded suites' checkers found in my code, and how each was closed

Each suite was written by one agent and attacked by another, in two rounds; the findings below are defects in
**my implementation**, each reproduced before it was fixed, and each fix is graded by a row that is red without it.

| # | Found at | Defect | Fixed in |
|---|---|---|---|
| 1 | `a38de65` | The planner put an account on the position its title names **even when its template differed**; the other writers require them to match, so the account's next ordinary edit silently dropped its position | `8884fd2`: one rule everywhere; a mismatched account stays on its current row and is listed |
| 2 | `a38de65` | The dormant account gained `receiveApprovalNotices` through the Head of P&O template (which its old role name shares): it would have received approvals on an unsplit store, and after being re-enabled | `8884fd2`: the capability reaches the `coo` name through its stored row (one-shot migration), not the template |
| 3 | `a38de65` | A closing's Project Manager was checked against the **engagement's** stored company, which is null for a lead with no company, so a PM who can sign off was never notified | `8884fd2`: checked against the project's company as Odoo reports it, the fact the sign-off route checks |
| 4 | `a38de65` | A failed apply could leave `roles.json` split when the account restore failed first; the next boot then refused for ever | `8884fd2`: account store written atomically; each store restored on its own and **verified by hash** |
| 5 | `a38de65` | The apply reported success when its ledger entry could not be written | `8884fd2`: a failed ledger write rolls the apply back |
| 6 | `a38de65` | A member manager could switch a disabled account back on by re-inviting it, or through an invite link issued before | `8884fd2`: refused (409 / dead link) |
| 7 | `a38de65` | The Managing Partner position rows were created **unlocked**, silently dropping today's lock to full access | `8884fd2`: locked, and the every-boot full-access repair covers them |
| 8 | `8884fd2` | **A position key was accepted as a role name.** A member manager could set an account's `roleKey` to a position key (no rank, so every rank bound passed): the Managing Partner could make a full-access account, and a Benchmark position could reach a Kozman account | `e6bb8fd`: a position key is never a role name (`resolveRoleKey`), and the role-name lookup skips position rows (second lock) |
| 9 | `8884fd2` | A member manager could **delete** a disabled account and invite the person again, undoing the disable; or delete the dormant account the operator asked to keep | `e6bb8fd`: only the Administrator removes a disabled account |
| 10 | `8884fd2` | After one failed Odoo company read, the Project Manager's closing notice was swallowed for the rest of the day | `e6bb8fd`: the same-day key names the recipient set |
| 11 | `8884fd2` | Small: the `[roles] DRIFT` line grew by 20 items; the invite link called a disabled account "already active"; the rollback line printed a raw control character | `e6bb8fd` |

### Grading (the brief's list), at `027ae59`

| Brief item | Suite | Change | Base `9c8e896` |
|---|---|---|---|
| The invariant, account by account, by name | `role-split-rehearsal.mjs` (the table), `role-split-migration-matrix.mjs` G19/G20 | synthetic: 25/25 identical or approved; migration 100/100 | fails exactly the 68 predicted rows |
| The editor: an unchanged save is a no-op, the defect's measurement re-run, several capabilities in one save | `role-split-editor-matrix.mjs` | 207/207: Tax Associates 5 → 5, Sr. Tax Associates 11 → 11, clients keep `viewPortal`; MC1–MC3 exact | the 199 predicted rows fail: 5 → 1, 11 → 1, no position rows |
| Isolation, every pair that shared a row | `role-split-isolation-matrix.mjs` | 153/153 (66 pairs × grant and removal) | the 142 predicted rows fail |
| Notifications reach the same account ids (+ Emam; closings to PM + Administrator) | `role-split-notifications-matrix.mjs` | 65/65 on an unsplit store and 65/65 on a split one | the 14 predicted rows fail |
| The escalation and disable holes; the roster-sheet check | `role-split-authority-matrix.mjs` | 19/19 (with R8: your workbook, 32 people) | base: the 4 disabled-account rows + R1–R8; `8884fd2`: the 7 predicted rows + R1–R8 |
| The rollback, on Linux | `role-split-linux-rollback.mjs` (container) | 7/7 as predicted | (runs only on Linux) |
| Every row fails when its property is broken | the suites' own mutants (editor 11, isolation 7, notifications 13, migration 3 composite + the checkers' own) and `role-split-round3-mutants.mjs` | 12/12 killed on exactly their rows (5 round-3 fixes, 2 several-at-once, 5 roster); the predicted second-lock survivor survived | |
| Base first | every suite runs the base and exits 0 only when the base fails exactly the predicted rows | | |

The editor suite's round-2 checker did not run (a session limit). I re-ran the suite myself on both trees and
confirmed its round-2 predictions are byte-identical to the copy saved before its first round-2 run; its eleven
mutants are the reviser's, not re-run independently.

### The full regression run (`c2bd062` to `4076945`; the code is `027ae59`'s except one comment)

**What ran:** 100 suites that reach a file this branch changed, found by search:
- **74** that start the server;
- **26** that reach the changed `shared/` and `src/` code without starting it. My first selection took only suites
  that name the server file, so it never ran these. I found them by listing what imports each of the seven changed
  files. Two files that search found are not suites: `uid1723-account-reconciliation.mjs` is the dry-run tool
  (it needs a workbook), and `uid1620-nexora-render-probe.mjs` is a helper another suite runs.

The role-split suites themselves are graded above. Every suite that failed on the change also ran on the base.
**Red on both** means compared failing row by failing row, not by the last line.

| Outcome | Suites | What it means |
|---|---|---|
| Green on the change | 61 | |
| Red on the change, green on the base | 6, **all fixed** | Each pinned a fact this round changes on purpose. Now green on the change, and red on the base exactly on its new rows: `uid1620-exact-policy` (route list 71 → 72); `settings-admin-only` (five accounts +1, plus a row per account naming `receiveApprovalNotices`); `settings-identity-and-recovery` ("every capability" is now the tree's own list, 39); `uid1739-company-scope` (Administrator-only checks 9 → 12, the three new ones named); `r30-router-authority` (four route counts my earlier repin missed, plus a row naming the new route as wrapped); `uid1722-company-role-capability` (the short Sr. Executive title now reads `crm_executive`: your Q87 decision of 21 Sep) |
| Intermittent hang on **both** trees | 1 | `credential-backstop`: 30/30 on the change in 14 of 15 solo runs; the base hung too. A harness race (fixed ports, no wait for its server to exit), flagged as a separate task, not fixed here |
| Red on both, the same failing rows | 23 | pre-existing on `main` |
| Red on both, need arguments or credentials | 4 | `deploy-auto-monthly-preflight`, `deploy-store-readback`, `live-readcheck`, `odoo-ilike-cert`: identical output |
| Hang to their limit on both | 2 | `credential-finish`, `deploy-gate-mutation`: **unmeasured** on both |
| Red on both, differing only as explained | 2 | `clientid-write-sites`: the same failures, plus two computed-key writes it reports but does not fail. They are the status route's rollback, whose keys come from two literal lists of status and link fields (no company, client or role field). `uid1739-company-scope-probes`: the same, except the renamed row |
| **Red on both, and worse on the change** | 1 | `identity-leak-check`: **real names in my suites**, below |

**Found by the full run: my suites carry real staff names.** Six role-split suites embed the real roster (about
25 people, by first and last name), where the repo's suites use synthetic names. The leak check counts 118 new
hits: 179 on the base, 297 on the change. Most of the base's 179 are the company names. That count is only
the names the check knows from its historical email list; the fixtures carry more. **The live rehearsal table is
unaffected**: it names people from the live read and is written outside the repo. **Not yet fixed. How to handle
it before the push is your decision.** The same names are already on the remote in this report (rev 1), which
names people as you asked.

### The operator's three conditions before the live rehearsal, and how each was met (`e169d2e`, `027ae59`)

**1. The rollback, proven on Linux.** `docs/role-split-linux-rollback.mjs` ran in a Linux container: Alpine Linux,
node 22.21.0, the non-root user `node` (uid 1000), no network, and the tree copied onto the container's own
filesystem. It is not run on a Windows mount, whose permissions are not Linux's, and it refuses to run as root,
which ignores permissions. **7/7 as predicted:**

| Row | What | Result |
|---|---|---|
| C0 | control: writing a read-only file as this user | refused (`EACCES`): permissions are enforced |
| L0 | control: a normal apply | APPLIED, ledgered, 24 accounts on 20 rows |
| **L1** | **the account write fails the Linux way**: the data folder refuses new files, so the atomic write cannot create its temp file | `FAILED and ROLLED BACK (the account store could not be written): accounts.json unchanged, roles.json restored; nothing is applied.` Both stores **byte-identical** (sha256) to their pre-images; nobody positioned; ledger not recorded. With the folder writable again, the next boot plans the **same hash** and an apply works |
| L2 | the role store is read-only | `… accounts.json unchanged, roles.json unchanged` · identical · not ledgered |
| L3 | the re-read differs after **both** stores were written | `… accounts.json restored, roles.json restored` · identical, the planted value back on disk |
| L4 | the Windows row's trigger (a read-only `accounts.json`) on Linux | the apply **succeeds**: `rename` replaces a read-only file when the folder is writable. The Windows row was only ever Windows evidence; L1 is the Linux one |

Command, in the file's header: the source is mounted read-only and copied before anything runs.

**2. Saving several permissions at once.** Three editor rows on the split store, each one dialog with several
boxes changed, driven by the tree's own checkbox code as the browser does. Each is graded by the exact set every
holder gains and loses, the audit entry, and the stored row:
- **MC1**: your planned removal. Mona's three shared-row extras (`addLead`, `manageMembers`,
  `manageClientContacts`) are unticked in one save: Mona goes 9 → 6 and nobody else changes.
- **MC2**: a swap, one off and one on, so the size does not change.
- **MC3**: two ticked and two unticked on a three-holder row.

All 9 rows pass on the change and fail on the base as predicted. **Each fails when broken:**
- a save check that compares only how many capabilities turns MC2 and MC3 red;
- a save that keeps only the first capability unticked turns MC1 and MC3 red.

**3. Company mix-ups: both asked for, both done.**
- **The table** shows each account's company beside its title, beside what the roster sheet says, and beside the
  company of the position it lands on, and flags any disagreement.
- **The migration refuses unless the roster sheet agrees.** The apply boot needs `ROLE_SPLIT_ROSTER`: the workbook,
  read with the server's own roster reader and the same company-id settings. It refuses when:
  - an account's company is not the sheet's company for that person;
  - its title is not the sheet's title (compared as positions);
  - an account it would position is missing from the sheet;
  - the company-id settings are swapped: the Kozman section then maps onto the Benchmark id, and **every** account
    is refused, by name.
- **What the server reads from the sheet is part of the plan hash** (each person's email, company and title), so
  the apply must read the sheet the same way the rehearsal did. *Corrected:* rev 3 said "the same workbook". The
  file itself is not hashed. Two workbooks that read the same give the same hash. Ohoud's Benchmark row is one
  case: its email lacks ".com", and the reader already appends ".com" to `@benchmark-consultancy`
  (`server/company-account-reconciliation.mjs:143`, as on `main`). So your corrected copy and today's copy read
  identically. The recorded sha256 below is what pins the file.
- **Graded** by the authority suite's R1–R8 on the change, on `8884fd2` and on the base, and by five single-property
  mutants, each red on exactly its row. **R8 read your real workbook** through the `.xlsx` path: 32 people.
- **For the live run:** the workbook the rehearsal used is copied to the host, its sha256 is recorded, and it is named
  in `ROLE_SPLIT_ROSTER` for the apply boot, and its sha256 is checked by hand before that boot. That is a runbook
  step, not a check in the code. **Your instruction
  (2026-09-22): nothing creates or updates Ohoud's Benchmark account from the sheet until you have corrected her
  email.** So the rehearsal you approve and the apply both use your corrected workbook, not today's copy. An account on the live system that the plan would position but the sheet
  does not list stops the apply and is named. That is a decision for you, not something the migration guesses.

### Gaps still open (not claimed as covered)

- **A roster promotion of an existing account** (a new title in the workbook) is checked in-process only, not by a
  suite row.
- **The Linux proof ran on node 22** (the image available on this machine without a download). The production
  host's node version was not checked for this round.
- **Not exercised:** a closing whose milestone has no project; marking the new closing rows read; invited or
  disabled holders inside an applied plan.
- **The CRM keys across the split** (§8): the CRM merges first, so carrying its keys, the hidden ones included, is
  a required fix with a test in the rebase. Not built yet.

---

## 1 — The model today

### Where things live

| What | Where | Notes |
|---|---|---|
| Stored role rows | `roles.json` in `DATA_DIR` (`server/index.js:8423`), loaded at `:8425`, held in memory as `roles` | Seeded from `DEFAULT_ROLES` (`:8400-8422`, 13 rows) when the file is absent, empty, not an array, **or unparseable** (`:8425-8426`) |
| Row shape | `key, label, rank, allowedPages, actions, reviewer, canAssign, locked, protected, isCustom`, and `capabilitySchemaVersion` once saved through the editor | `capabilitySchemaVersion: 1` is written only by the editor's sanitiser (`:9475`, `:9606`) |
| Position templates | `ROLE_TEMPLATES` (`shared/company-role-model.mjs:64-76`): 11 templates, each a fixed capability list and a security rank | 38 capability names (`:4-44`) |
| Title → template | `POSITION_TEMPLATE` (`:94-110`), per company, read only by the roster reconciliation (`server/company-account-reconciliation.mjs:147`) | Two extra rules live in the roster reader only: Ohoud's short title (`:144`) and "Managing Director…" → CEO (`:148`) |
| Template → stored row | `TEMPLATE_LEGACY_ROLE` (`shared/…:87-92`) | Many templates onto one row (§2) |
| Per-account fields | `roleKey`, `roleTemplateKey`, `capabilities` (a legacy allow list), `capabilityOverrides.allow/deny`, `companyId`, `position` (display only) | `position` is read by no gate |

### How an account's capabilities are resolved

`resolveCapabilities(account, roleRows)` (`shared/company-role-model.mjs:148-168`), called by every server
check through `accountCan` → `accountCanFromRoles` → `accountHasCapability` (`server/index.js:2554-2556`,
`server/account-capabilities.mjs:7-19`), and served to the browser as `resolvedCapabilities`
(`server/index.js:2287`):

1. The template is the account's explicit `roleTemplateKey` if it names a template, otherwise
   `LEGACY_ROLE_TEMPLATE[roleKey]` (`:128-132`).
2. The stored row is **the first row in file order** whose key equals the account's `roleKey` or its
   template key (`:153-155`).
3. **A row without `capabilitySchemaVersion: 1` is unioned with the template** (`:162`). A v1 row counts
   only its own list (`:160-161`).
4. `account.capabilities` and `capabilityOverrides.allow` are added, and `capabilityOverrides.deny` is
   removed (`:164-166`).

**There is no Administrator/CEO short-circuit in the code.** At least ten comments still say `accountCan`
has one (for example `server/index.js:2643`, `:2762`, `:4951`, `:9098`, `:9152`, `:11392`, and
`src/lib/permissions.js:157`). Full access comes from the `administrator`
and `company_ceo` templates holding every key (the CEO template lacks only `resetPassword`). What does
short-circuit is **identity by name**: `isExactAdministrator` is `roleKey === "admin"`
(`shared/…:187-189`), and there are 23 literal `roleKey === / !== "admin"` tests in the server (§7).

### What the startup repair changes (every boot unless marked once)

| Step | Where | What it changes |
|---|---|---|
| Roles load and seed | `server/index.js:8425-8429` | Seeds `DEFAULT_ROLES` into an absent, empty or unparseable store |
| Field normaliser (UID 1550) | `:8453-8464` | Non-array `actions`/`allowedPages` become `[]`, with a backup |
| Approver fill | `:8467-8470` | Adds `approveTaskCompletion` to ceo, coo, hr_head, manager and admin when no row holds it. **Not ledgered, no log line.** |
| Ledgered one-shot migrations | `:8726-9042`, ledger `role-migrations.json` (`:8478`) | Once per store: adds the `senior` row, `manageMembers`, `manageClientContacts`, `runFirmWideJobs` (to any row holding `createEngagement`), resets ranks, removes the `odoo_admin` role. **They add by row KEY**, so re-keyed rows would be skipped, and a store copied without its ledger re-runs them all |
| Full-access repair (UID 1528/1537) | `:9117-9251` | **Assigns** the `admin` and `ceo` rows `FULL_ACCESS_ACTIONS` (`:9217`), which excludes `resetPassword` (`:9172`); drops names not in the vocabulary |
| Drift check | `:9272-9285` | Log only; the standing `[roles] DRIFT` line |
| `saveRoles()` | `:9296` | **Rewrites `roles.json` from memory on every boot, unconditionally** |
| Bootstrap admin | `:11100-11149` | When `ADMIN_EMAIL` is set: forces the matching account to `roleKey "admin"`, template `administrator`, and clears its denies |

So the rows the running server resolves against are the stored rows **after** these repairs. That is why §3
reads them from the running server rather than from the file.

---

## 2 — Every position, and the stored row it resolves to today

Measured with the shipped module (`roleTemplateForPosition` + `TEMPLATE_LEGACY_ROLE`), and with the roster
workbook through the server's own reader (`desiredRosterAccounts`: 32 people, 3 placeholder rows skipped).

| Stored row | Positions on it (K = Kozman, B = Benchmark) | Templates |
|---|---|---|
| `employee` | K Tax Associate, K Jr. Tax Associate, B Accountant, B Junior Accountant | staff_basic |
| `senior` | K Sr. Tax Associate, B Sr. Accountant | staff_senior |
| `manager` | K Tax Supervisor, K Tax Manager, B Sr. Accountant - Team Leader | staff_oversight |
| **`operations`** | K Operations Manager - Audit & Tax; K+B Sr. Executive - Strategic Partnerships & Executive Office; K+B Brand & Partnerships Executive; K+B Business Operations Executive | **four**: operations_manager, crm_executive, brand_partnerships, business_operations |
| `ceo` | K+B Managing Partner (and B "Managing Director & Tax Advisory" through the reader's fallback) | company_ceo |
| `coo` | K+B Head of Partnerships & Operations | partnerships_operations |

**Fifteen positions (20 company-and-title pairs) on six rows, confirmed.** One correction to the brief's
framing: the `operations` row carries **four** templates, not three. The Operations Manager (Emam) is on
it too.

Five seeded rows (`cfo`, `hr_head`, `odoo_user`, `auditor`, `hr`) are reachable only by a direct `roleKey`
write, never through a position. The dormant account is on `hr_head` (to be confirmed in §3).

**Title handling, measured:**
- **An en dash is not a hyphen today.** `normalizePosition` (`shared/…:112-120`) leaves U+2013 in place, so
  any title with " – " maps to nothing, and the roster tool then refuses the whole workbook. The workbook
  itself has no en or em dashes today. The CRM branch already makes the same fix (§8).
- **Ohoud's "Sr. Executive - Strategic Partnerships"** maps to nothing in the model, in both companies. Only
  the roster reader rewrites it to Mariam's title (`company-account-reconciliation.mjs:144`), and only with a
  hyphen.
- **"Head of Financial Services" maps to nothing**, as decided. It is **not in the workbook today**: the
  Benchmark hiring row has no title (department "Accounting Services", status "Not active"). When it is
  added as an active row, the roster tool will refuse the **whole** workbook with a generic "The roster
  workbook is invalid." (`server/index.js:9715-9719`) until the title is mapped.
- **No title carries over between companies** in the model (`shared/…:125`). The two rules above in the
  roster reader ignore the company.

---

## 3 — Every account's resolved capability set today — **WAITING ON THE LIVE READ**

**What is needed:** the two pages the running server serves to the Administrator. Both already strip
password and token hashes (`server/index.js:2281-2282`), and opening them changes nothing:
- `GET /integrations/odoo/accounts`: every account with the server's own `resolvedCapabilities`
  (`:7622-7642`; unscoped for the Administrator).
- `GET /integrations/odoo/roles`: the in-memory rows **after** the startup repair (`:9483-9485`).

**How it will be checked:** `scratchpad/roles/reproduce.mjs` runs the shipped resolver over the running
server's own rows and must reproduce the server's `resolvedCapabilities` for every one of the 24 accounts,
named. A planted mismatch proves the comparison can fail (smoke-tested). It refuses a scoped `/accounts`
page, so it cannot pass on a partial roster.

**What the workbook already tells us** (names and titles; capabilities come from the live read):

| Group | Accounts | Stored row (by title) |
|---|---|---|
| Kozman, 16 | Emam AlWareth (Operations Manager); Abdel Rahman Tawfiq, Mostafa Abdelrazek, Ahmed Aref, Andrew Gamal (Sr. Tax Associate); Hazem Ibrahim, Mahmoud Eid, Abdullah Aly, Abdel Aziz Adel (Tax Associate); Abdallah Ashraf, Mark Michael (Jr. Tax Associate); Heba Hamza (Tax Supervisor); Ahmed Fawzi (Tax Manager); Hani Kozman (Managing Partner); Dina Kozman (Head of P&O); Mona Wilson (Business Operations Executive) | operations; senior ×4; employee ×6; manager ×2; ceo; coo; operations |
| Benchmark, 6 | Kirollos Osama, Mahmoud Elderaa, Amr Ayad (Sr. Accountant); Mira Hany, Maria Maged (Accountant); Nadim Ebeid (Junior Accountant) | senior ×3; employee ×3 |
| Others | the Administrator (#1); the dormant, company-less account (#16) | admin; hr_head |

**Two counts to settle from the live read:** the brief's measurement names **three** Sr. Tax Associates, and
the workbook lists **four**. It names six Tax Associates, which matches four Tax Associates plus two Jr.
Tax Associates. If one Sr. Tax Associate resolves differently (an override, or a `roleKey`/template drift),
the live read will show it.

---

## 4 — The proposed model

**The goal:** one stored row per position, and every capability switchable per position, **without any
existing account changing** except by an approved decision.

**4.1 Rows.** One stored row per position, with an explicit list (`capabilitySchemaVersion: 1`), so that no
template is silently unioned in and no row is shared.
- **Per company, recommended: 20 rows (11 Kozman, 9 Benchmark), not 15.** Five titles exist in both
  companies. In three of them an existing account holds the title in one company and a held account needs it
  in the other: Managing Partner (Hani, Kozman / Sherif, Benchmark), Head of Partnerships & Operations (Dina,
  Kozman / Dina, Benchmark), and Business Operations Executive (Mona, Kozman / Nehal, Benchmark). With one
  shared row, "no change for Dina at Kozman" hands Dina's Benchmark account everything the Kozman row
  carries today. On the snapshot that includes `manageRoles`, `manageMembers` and `runFirmWideJobs`. With a
  row per company, each starts from its own decision. **If you prefer 15, §6 shows what that costs.**
- **Kept as they are:** `admin` (the Administrator) and `client` (the portal). Both keys are identity tests
  in the code (§7), and the `admin` row must not become v1: the full-access repair gives it a list without
  `resetPassword`, and a v1 row would drop the Administrator's `resetPassword` on every boot (checked with the
  shipped resolver).

**4.2 Accounts: add a `positionKey`; do not re-key `roleKey` in this round (recommended).** Each account
gets a `positionKey` naming its own row, and the resolver uses **that row, by key**, instead of "the first
row matching the role name" (which today depends on file order). `roleKey` keeps its current value.
- **Why:** about a hundred places decide on the role name (§7): identity, rank, the all-access pair, the
  last-Administrator guard, notification audiences, the full-access repair and the ledgered migrations.
  Re-keying `roleKey` would make every one of them fail silently, open or closed, in different directions.
  With a separate `positionKey`, capability resolution splits and none of those change behaviour.
- **What it costs:** two keys that can disagree, as `roleKey` and `roleTemplateKey` already can
  (`server/index.js:7909-7912`). Every writer that sets a position must set both: invite (`:7722`),
  account edit (`:7934`) and roster reconciliation (`company-account-reconciliation.mjs:193`, `:489`).
- **The alternative (re-key `roleKey`)** means fixing every §7 site first. That is a bigger round than this
  one.

**4.3 Row contents.** Each position row gets the set its **current holders resolve to today**, read from
the running server, minus any per-account overrides (those stay on the account). **A position with no
current holder gets its template's list**, so the shared-row extras stop flowing to it. That is exactly
what closes the seven held accounts (§6). If two holders of one position resolve differently today, both
are listed in §5 for a decision.

**4.4 Templates** become the starting list for a **new** position only. A v1 row stops receiving capabilities
later added to its template. Any future capability therefore needs a migration that adds it to rows, which
is what the CRM will need (§8).

**4.5 The editor** lists positions (company and title), not stored rows. It opens on the row's effective
set, and a save writes only that row. An unchanged save writes nothing. The audit entry records the effective
change, not the stored-list diff; today an access-stripping save logs `from == to` (`server/index.js:9610`).

**4.6 Notifications by capability.** Approvals, and whatever closings should reach (§7.2), route to holders
of a capability instead of role names. **Recommended: a dedicated receiving capability** (for example
`receiveApprovalNotices`), seeded to the positions whose holders receive approvals today, plus Emam's
position. That preserves today's recipients exactly and adds Emam. Routing by `approveTaskCompletion`
instead would also **add** every Sr. Tax Associate and Sr. Accountant, a change you would need to approve.

**4.7 Titles.** Treat U+2010–U+2015 and U+2212 as a hyphen in `normalizePosition`, and move Ohoud's alias into
the model so every path agrees. (The alias itself is your decision, Q87 of 21 Sep, in the new-CRM round 1a
report; this report only moves it.) The `uid1722` matrix row that asserts the short title maps to nothing
(`docs/uid1722-company-role-capability-matrix.mjs:73`) changes with it. Head of Financial Services stays
unmapped.

**4.8 The dormant account** is disabled (status only). §9 asks you to confirm it is #16 and that this
replaces the earlier "Dalia stays as she is".

---

## 5 — What changes for each account — **WAITING ON THE LIVE READ**

The table (every account, before and after, capabilities by name) is produced from the §3 read. **What is
already known to need a decision:**
- **Mona Wilson (Kozman, Business Operations Executive)** resolves today through the shared `operations`
  row. On the snapshot that adds `addLead`, `manageMembers` and `manageClientContacts` to her template's six,
  so she can invite, edit and delete accounts. "No change" keeps that on the Kozman row. **Keep, or remove?**
- **Dina Kozman (Kozman, Head of P&O)** resolves through the `coo` row. On the snapshot it adds eight to her
  template, including `manageRoles`, `manageMembers` and `runFirmWideJobs`. "No change" keeps them.
- **Heba Hamza and Ahmed Fawzi (Tax Supervisor, Tax Manager)** resolve through `manager`. On the snapshot
  it adds `addLead`, `createEngagement`, `manageClientContacts`, `runFirmWideJobs` and `useEmailActions`.
- **Emam AlWareth**: his capabilities are unchanged by the split. He **regains approval notifications**
  (decided).
- **The dormant account**: disabled (decided).

---

## 6 — The ten held accounts under the proposed model

Seven are the brief's (blocked by shared rows). Three more (Sherif Hanna, Hani and Dina at Benchmark) also
wait on round 1b.

| Held account | Position | Today (snapshot rows) | Proposed, 20 rows | If 15 rows instead |
|---|---|---|---|---|
| Mayar Ramadan (B) | Sr. Accountant - Team Leader | 20: the template's 15 plus addLead, createEngagement, manageClientContacts, **runFirmWideJobs**, useEmailActions | **15**, the staff_oversight template | same (no Kozman holder of this title) |
| Mariam Sobhy (K) | Sr. Exec - Strategic Partnerships & EO | 15: the template's 13 plus **manageMembers**, manageClientContacts | **13**, the crm_executive template | same |
| Ohoud El Sayed (K) | the same position | 15, as Mariam | **13** | same |
| Ohoud El Sayed (B) | the same position | 15 | **13** | same |
| Nehal Ibrahim (K) | Brand & Partnerships Executive | 8: the template's 5 plus addLead, **manageMembers**, manageClientContacts | **5**, the brand_partnerships template | same |
| Mona Wilson (B) | Brand & Partnerships Executive | 8 | **5** | same |
| Nehal Ibrahim (B) | Business Operations Executive | 9: the template's 6 plus addLead, **manageMembers**, manageClientContacts | **6**, the business_operations template | **Mona's Kozman set**: 9 on the snapshot, with manageMembers |
| Sherif Hanna (B) | Managing Partner | 37 | 37, the company_ceo template | Hani's Kozman set |
| Hani Kozman (B) | "Managing Director & Tax Advisory" | 37 (the reader's CEO fallback) | 37, if it is the same position as Managing Partner (§9) | Hani's Kozman set |
| Dina Kozman (B) | Head of Partnerships & Operations | 23: the template's 15 plus approveTaskCompletion, assignEmployees, customizeKpis, manageClientContacts, **manageMembers**, **manageRoles**, runFirmWideJobs, useEmailActions | **15**, the partnerships_operations template (still firm-wide, so round 1b first) | **Dina's Kozman set**: 23, with manageRoles |

The capability lists by name are in the template table (`shared/company-role-model.mjs:54-76`). The
"today" column is the snapshot and will be re-derived from the live rows.

---

## 7 — Everything that depends on a role name rather than a capability

Found by search (`roleKey ===/!==`, quoted role literals, membership tests, `audience`, `ROLE_RANK`,
`isStrictlyBelow(`, `pushNotification(`, and more) over `server/`, `src/` and `shared/`, then checked by the
critic, who added the rows marked †.

### 7.1 Authorization and identity

| What | Where | What a re-key of `roleKey` would do |
|---|---|---|
| Administrator identity `roleKey === "admin"` | `shared/…:187-189`; 23 literal tests in `server/index.js` (e.g. `:2716`, `:2728`, `:7417-7421` Settings, `:4679` firm-wide scope, `:9655` reconciliation) | Every one fails closed for the Administrator |
| Last-Administrator guard | `:2817-2819`, `:8131-8132` | Counts by name, so a re-keyed Administrator is unprotected |
| Bootstrap admin | `:11120`, `:11145` | Re-asserts `"admin"` every boot, undoing a re-key |
| Client identity `roleKey === "client"` | `clientDefaultDeny` `:2984`; the backstop `:3130-3131`; portal writes `:3178`; about 30 more | Mixed: portal writes fail closed; staff paths open to the client's capabilities |
| Rank from a name string, `ROLE_RANK` | `:2569-2578`, `:2620-2624` | An unknown key ranks 99, and **widens** the member bounds at `:2729-2730`: a `manageMembers` holder could re-position someone above them |
| All-access pair `["admin","ceo"]` | `:2671-2672`, `:2716` | Granting the Managing Partner position stops being Administrator-only |
| Invite link, re-invite, invite default † | `:8325-8330`, `:7749`, `:7714` | Same rank and all-access tests on the target's stored name |
| Stored row `rank` disagrees with `ROLE_RANK` † | `DEFAULT_ROLES` `operations` rank 1 (`:8411`) vs `ROLE_RANK` 2 (`:2572`); the UI prefers the row (`src/App.jsx:1279`) | Pre-existing; the split should not inherit it |
| Writers of the shared key | invite `:7722`, account edit `:7934`, reconciliation `company-account-reconciliation.mjs:193`, `:489` | Each writes the shared key back, undoing a split |
| Boot repairs by name | full access `:9154`, `:9216-9217`; approver fill `:8467-8470`; ledgered adds by key `:8933-9016` | Re-keyed rows are skipped; the Managing Partner row stops being forced to full access |

**With §4.2 (a separate `positionKey`), none of these change**, because `roleKey` keeps its value.

### 7.2 Notifications — who receives what today (`server/index.js:10336-10374`)

- **Stage 1, by name:** a row goes to one account if it carries `targetAccountId`. Otherwise it goes by
  `audience` against `roleKey`: `managers` (the default) means `manager`, `admin`, `ceo`, `coo` or `cfo`;
  `operations` means `operations` or those four owners; `all` means everyone.
- **Stage 2, by scope:** for everyone except the exact Administrator (`:4679`), a row must belong to a
  project the account can see, through its `projectId` or its task's project, **resolved in Odoo**.
- **So approvals** (`approval_requested`, audience `managers`, with a task: `:7052`, `:7120`, `:9976`)
  reach `manager/admin/ceo/coo/cfo` holders who can see the task's project. **Emam's `roleKey` is
  `operations` after round 1a** (the roster writer sets `TEMPLATE_LEGACY_ROLE["operations_manager"]`), so
  stage 1 drops him. To be confirmed by account in §3.
- **Monthly closings reach only the Administrator — whatever the role names.** `closing_due` and
  `closing_overdue` (`:12150-12151`) and `milestone_closed` (`:12456`) carry no task, project or account, and
  stage 2 passes such a row only for the Administrator's `"ALL"` scope (verified: `:10364-10368`,
  `scopeAllows` at `:4728`). **The brief's premise that a rename stopped Emam receiving closing
  notifications is not supported by the code**: no account but the Administrator receives them in the tray,
  under any role name. §9 asks who should.
- **The recipient proof needs Odoo.** Stage 2 reads task-to-project from Odoo, so "the same account ids
  before and after" will be proved against a counting loopback Odoo mock, never a real host.

### 7.3 UI only (browser)

The rank table (`src/lib/permissions.js:14`, with `operations: 1` against the server's 2), the admin/ceo task
controls (`permissions.js:163`, `App.jsx:1245`, `:1300`), the role dashboards keyed on
`ceo/coo/cfo/hr_head` (`App.jsx:3027-3033`, `DashboardView.jsx:229` etc.), the Email Center list
(`App.jsx:1696-1714`), Insights' `manager` tab (`InsightsView.jsx:130`, `:521-525`), and `roleFromPosition`,
which maps titles to legacy keys in the browser (`App.jsx:92-107`) and disagrees with the server on 6 of 15
titles. None of these grants authority. All of them keep working under §4.2.

---

## 8 — Overlap with the CRM branch

- **Order.** The brief recorded "split first". Your later rule (2026-09-22) is that **whichever merges second
  carries the CRM's permissions across**, because once the split lands, a capability granted only through a
  template stops reaching a held position. The CRM lane's own record has its current state and order (1a's
  fixes, its re-audit and merge, then 1b); this report does not restate it.
- **This branch merges second** (your decision, 2026-09-22). Its rebase must put `crmPipeline` and `crmFull` on
  the CRM position rows, and the rehearsal table must show them, person by person. This migration copies each held
  account's *effective* set onto its position row, and the CRM hides its keys from everyone but the Administrator
  until `CRM_ROLLOUT=all`. If the copy leaves the hidden keys out, every CRM user loses CRM access the moment it is
  opened up. **That is a bug to fix in the rebase, graded by a test** that fails when the hidden keys are not
  carried. Done in rev 4 (above): the copy already carried them, and two new suites now prove it.
- The bullets below were written for the other order (the CRM second) and no longer apply as they stand.
- **The CRM grants its two capabilities (`crmPipeline`, `crmFull`) through the templates only**, and says
  why: four positions share the `operations` row (`origin/t1/new-crm:shared/company-role-model.mjs:64-67`).
  **Under one v1 row per position, that grant becomes dead.** Every CRM position would resolve without the
  CRM keys, and it would not show until `CRM_ROLLOUT=all`, because the keys are hidden from everyone but the
  Administrator until then. Its suites would stay green, because they copy the 2026-09-19 snapshot, which
  has no v1 rows.
- **So after rebasing, the CRM needs its own logged, rehearsed `roles.json` migration** adding both keys to
  the rows for its positions. It also needs:
  - a post-split role fixture in place of the snapshot;
  - the en-dash fold removed from its diff (the split takes it, §4.7);
  - its loopback-census rule reconciled with `main`'s four `default-deny-*` suites, which set `ODOO_URL`
    without its wrapper (found by reading, not run).
- **Re-verification:** the CRM's own matrix, mutants and read-only suites; the role-model suites; the route
  census; and the default-deny suites, all through `docs/run-suites.mjs` on the rebased tree. Plus one
  invariant, account by account and by name: after the CRM, each account's set equals its post-split set
  plus exactly the two CRM keys where its position is granted them, and nothing else changes on disk.

---

## 9 — Questions

**The shape**
1. **One row per position per company (20), or per title (15)?** §4.1 and §6 show the difference: with 15,
   Dina and Nehal at Benchmark inherit their Kozman namesake's set.
2. **A separate `positionKey`, keeping `roleKey` as it is (recommended, §4.2), or re-key `roleKey`?**
3. Is Hani's Benchmark title "Managing Director & Tax Advisory" the same position as Managing Partner, or
   its own position?
4. Do the `admin` and `client` keys stay exactly as they are (recommended)? Should the Managing Partner rows
   keep the every-boot full-access repair?
5. After the split, do templates only seed new positions (recommended), or should rows keep inheriting
   capabilities added to templates later?

**The contents**
6. **Mona (Kozman, Business Operations Executive):** keep `addLead`, `manageMembers` and
   `manageClientContacts`, which she has only through the shared row, or remove them?
7. **Dina (Kozman, Head of P&O):** keep the `coo` row's extras, including `manageRoles`, `manageMembers` and
   `runFirmWideJobs`?
8. **Heba and Ahmed Fawzi:** keep the `manager` row's extras (`runFirmWideJobs`, `createEngagement`,
   `manageClientContacts`, `addLead`, `useEmailActions`)?
9. For a position with no current holder, is its template list the right starting set (§4.3)?

**Notifications**
10. **Approvals:** a dedicated receiving capability that preserves today's recipients plus Emam
    (recommended), or `approveTaskCompletion`, which also adds every Sr. Tax Associate and Sr. Accountant?
11. **Closings reach only the Administrator today.** Who should receive them: the project's Project Manager,
    holders of `signoffMonthlyClosing`, or holders of `viewClosings`? Where did Emam see closing alerts
    before?
12. `coo` and `cfo` holders receive approvals today by name. Must they keep them?
13. Project-less notices (engagements, CRM lost and stage changes, digests) reach only the Administrator,
    and not even a Managing Partner. Is that intended?

**The editor**
14. List positions per company in Settings, instead of the 13 stored rows under legacy labels?
15. The unchanged-Save defect also empties the `client` row: every client account loses `viewPortal`,
    which portal task writes require. Fix that in the same change (recommended)?

**The dormant account**
16. Is it #16 (company-less, `hr_head`)? Does disabling it replace your earlier instruction that she
    "stays as she is"?

**The CRM**
17. Confirm the split merges first, which means a second, CRM-owned `roles.json` migration with its own
    rehearsal.
18. After the split, should CRM access live only on the rows, or also stay in the templates?

**The live read**
19. The two pages in §3, or allow this session to read the stores over SSH (hashes stripped on the host)?

---

## 10 — Found in passing (pre-existing, not in this round)

1. **A failed notification save throws.** `const notifications = []` (`server/index.js:459`) is reassigned
   in both rollback paths (`:581`, `:6255`). If saving ever fails, the rollback itself throws a TypeError.
   Verified in the code; not run.
2. **An unparseable `roles.json` is replaced silently.** It is seeded from `DEFAULT_ROLES`, then
   `saveRoles()` writes it back on every boot (`:8425-8426`, `:9296`). The integrity re-read does log an error
   first (`:9110-9113`). Code read; not run.
3. **An unparseable `accounts.json` can be overwritten with one row** when `ADMIN_EMAIL` and
   `ADMIN_PASSWORD` are set: `seedAdminAccount` finds no match and saves (`:1687`, `:11104-11146`). The
   production environment file has both keys; their values were not read. The critic found this by reading
   the code; not run.
4. **A task-less notification sends task id 0 to Odoo:** `Number(null)` is 0, which passes `isFinite`
   (`:10353`). If Odoo rejects it, every task notification is withheld for that request. Not run against
   Odoo.
5. **At least ten comments describe an Administrator/CEO short-circuit that the code no longer has** (§1).

---

## 11 — What I did not do

- **Read the live stores.** Refused for this purpose; §3 says what is needed.
- **Boot a server.** Everything above is code reads plus runs of the shipped modules. The editor
  measurement extracts the editor's and the route's own code from the source and runs it, but does not
  send a real request.
- **Check the CRM loopback-census conflict by running it.** It was found by reading.
- **Write code.** This round starts with this report.
