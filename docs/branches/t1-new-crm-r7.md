# T1 — New CRM · Round 7: retire the old CRM screen, and the switch-over

Built on branch `t1/new-crm-r7` from `main` @ `330b850` (rounds 1a-6, deployed), under the operator's fast track, and
rebased onto the role split (`main` @ `2a72930`) as `t1/new-crm-r7-on-2a72930` (§6).
**Status: MERGED to `main` on the operator's word (25 Sep); NOT deployed, NOT applied. The first supervised handover
ran on the live split build on 24 Sep (§7).** The
operator (24 Sep): "Get round 7 ready now, but don't apply it … Nothing changes on the live site until I say." Later
the same day: "Hold round 7's merge until the role split has been rehearsed and merged. Finish the test run, but don't
merge into main". The split was rehearsed (plan 19da721c, approved) and merged at `2a72930`, and round 7 is rebased onto
it (§6). The split has since been deployed and applied (§4). Then the operator: "Merge round 7 into main. Until the
switch-over, deploy main only on my word; urgent fixes come from 2a72930." Built from a
plan (a read-only map of the code, then a plan checked by a critic).

## 1. What was built

**The old CRM screen is retired, in one change** (Phase 0 §2.3):
- the pages `crm`, `activity` and `lost` (CrmView, ActivityView, LostView) and their nav items;
- the ten old routes on Odoo `crm.lead`, `crm.stage`, `crm.tag`, `crm.lost.reason` and `mail.message` (eight writes,
  two reads), with their route declarations, gates and read-scope entries, in the same commit (a declaration whose
  route is gone makes route-authority measurement unavailable);
- their helpers, the four old `/data` sections, and the two background Odoo writers (`advanceDeliveredOneTimers`,
  `ensureCrmTag`);
- seven capabilities (`viewCrm`, `viewActivity`, `viewLostClients`, `addLead`, `assignProjectManager`,
  `assignClientHandler`, `startAssignedProject`), with ledgered migrations that remove the retired page keys and
  capability names from `roles.json` and account overrides, each with a backup. `createEngagement` stays, listed
  under "Not tied to a section".
- The Dashboard's old CRM cards and the CFO/COO/HR-head CRM figures go with their data source; the CRM's Reports
  tab has the figures.

**The switch-over, code side:** the CRM app opens the new CRM for every CRM holder, and nothing points at the old
screen. The Settings template editor is now gated on the Administrator (the server's own rule), not on `addLead`.
**The switch itself is not code:** the `.env` line `CRM_ROLLOUT=all` and a restart, in the switch window (§4).

**Unchanged on purpose:** the seven live VAT clients' delivery (Materialize, the engagement routes, the monthly job,
milestones, closings), the read-only `crm-workflows.json` loader and its readers, Contacts' read-only merge of old
lead contacts, and the old `crm.lead` records in Odoo (Q2).

**The supervised handover session, prepared (not run):**
- `docs/crm-first-handover-runbook.md`: the runbook, with two go points (Go 1 the read-only check; Go 2 the session).
- `tools/live/crm-handover-check.mjs`: read-only; one choke point allows only `search`, `search_read`, `read`,
  `search_count` and `fields_get`.
- `tools/live/crm-handover-cleanup.mjs`: a dry run unless given `--apply --confirm <token>` from a dry run of the same
  plan (recomputed at apply); it touches only records carrying the test markers or recorded by that one handover,
  after an identity check; it archives the test contact and never deletes a contact; it writes no dashboard store.
- `docs/crm-handover-tools-matrix.mjs`: both tools against a loopback mock, success and every failure path.

## 2. Defaults (accepted)

Q1 the old screen goes entirely; the new CRM stays Administrator-only until the operator's word. Q2 old `crm.lead`
records are left in Odoo; nothing is imported. Q3 the portal's "updates from our team" feed is dropped (already empty
for every client). Q4 the Dashboard CRM cards and CRM KPIs are removed (figures in CRM → Reports). Q5 the port-9000
prototype is not touched (not in the repo). Q6 both background writers are removed. Q8 old-CRM test rows are deleted;
rows guarding behaviour that stays are kept and re-pointed. Closings "start now" is not re-homed: nothing can reach it
(it needs an old-CRM workflow row; production has none).

## 3. Tested (on `330b850`, before the rebase)

The rebased tree's results are in §6.

- **The seven VAT clients:** VERDICT EQUIVALENT 9/9 against the deployed `330b850`, and 9/9 tip against tip.
- **Every CRM suite passes:** rounds 5/6 78/78 (with the rollback rows against `330b850`), 4 74/74, 2/3 52/52,
  1a 471/471, 1b 944/944, q97 63/63, the read-only check 11/11, template-save-failure 15/15, both rendered checks
  (16/16, 52/52), and the new handover-tools suite **70/70**.
- The monthly-engagement, restart-recovery, auto-monthly, write-gate and boot-guard suites pass; default-deny
  seven-templates: 504 pairs identical, 0 regressions; settings-guarded-set 19/19; the route counts are now 83
  declared (66 capability). A production build succeeds.
- **Deleted tests (Q8), 113 entries, each exercising only the retired old CRM:** the whole `crm-hotfix-matrix`
  suite, and rows in t1-r7-round-trip (36), uid1724-1728-server (27), t1-portal-read-enforcement (11), rbac-stage1 (9),
  t1-r1-attachment-delete (7), t1-audit-remediation (4), uid1722-1729-rendered-browser (4), normaliser (3),
  project-managerid (3), tenancy-key (3), t1-normalizer-partnerid (2), chatter-body (1), and eight default-deny probes.
  Suites that already failed on `main` fail with a subset of `main`'s failing rows, the missing ones being these.
- **The full sweep:** a first attempt on `330b850` + round 7 was cut off at row 65 of 134, with no result line. Its 64
  comparable rows had no regressions against the sweep of `cc73b54` (code-identical to `330b850`). The split merged
  before it could be rerun, so the test run is finished on the rebased branch instead (§6). That is the tree that
  would merge.

## 4. The switch window (only on the operator's go)

**Merge order.** The operator (24 Sep) put the role split first. It was rehearsed and merged (`main` @ `2a72930`), and
round 7 is rebased onto it (§6). Round 7 was to merge only after the split was **deployed and applied**, as the
role-split lane asked. That is done: the lane reports `2a72930a` deployed at 2026-09-24T20:47:40Z and plan 19da721c
applied at 20:58:45Z, with the operator's sign-in after each. The operator gave the word to merge on 25 Sep. Two
reasons for that order:
- The split applies itself at boot, only if the live stores give the approved plan hash. Round 7's boot migrations run
  before that plan is computed and change those stores (the retired names and page keys).
- Any deploy of `main` would carry round 7.

Meanwhile `main` (the split) stays deployable as usual. Notes from the role-split lane for the rebase:
- the split adds `POST /integrations/odoo/accounts/:id/status`, so round 7 + the split = 84 declared / 67 capability
  routes (the split pins 92 / 75 on `330b850`);
- the split's suites hard-code the 12-id role-migrations ledger and seed position rows from holders' raw sets, and
  round 7 adds a role migration (`2026-09-drop-old-crm-page-keys`) and a store migration
  (`2026-09-drop-retired-capability-names`) and retires seven capabilities, so the rebase is more than new pins;
- on `330b850` + the split, `crm-r1a-matrix` and `crm-r56-matrix` were re-pinned on the split's side (the Q87 short
  title maps to `crm_executive`; admin/ceo/coo gain `receiveApprovalNotices`; `isExactAdministrator(` sites 14 → 17).

Once round 7 is on `main`, **`main` deploys only in the switch window**: deployed any other way, the CRM positions would
lose the old CRM while the new one stays hidden from them. So `main` deploys only on the operator's word, and until the
switch-over any urgent fix is cut from `2a72930` (the split's deployed build). The window's preconditions:
1. **The role split deployed and applied** (done, 24 Sep): its journal reads `[role-split] applied: ...`, and its person-by-person
   table was approved by the operator (Q48: the split lands before the CRM reaches users). Its position rows carry the
   CRM keys. Its apply also disables the dormant, company-less legacy account (Q46).
2. Round 7 merged after that, from the rebased branch, on its merge sweep.
3. The supervised handover session, if it ran, is closed.
4. A read-only production read on the day confirms the seven VAT rows and lists any role row (position rows included)
   or account override that still names a retired capability or page key (information only; round 7's boot strips them).
5. In the window: a rollback copy. Boot A runs round 7 with `CRM_ROLLOUT` unset: its migrations strip the retired names
   and page keys from every role row, position rows included, each with a backup. Boot B sets exactly
   `CRM_ROLLOUT=all`. Boot guard and readback after each.

Rollback: remove the line and restart (the switch alone); or stop, swap back to the split's build and restore the
window's copy. Once handover writes have been on, never go below a round-4 build.

## 5. Not fixed (listed, per the fast track)

- The nav label stays "New CRM"; the Dashboard's pipeline figures are not re-pointed at the new store.
- Old notifications stay in trays; their three old types open nothing.
- A few texts still mention the old flow (Contacts "add a lead in the CRM Pipeline", the Closings empty state);
  `docs/fixtures/README.md` still lists the deleted hotfix suite.
- Two rows now pass vacuously (t1-portal-scope-matrix 'opportunities withheld'; uid1739-tamper's leaked-lead half).
- The old screens' CSS stays (the new CRM uses parts of it); `activity-marker.js` stays, unused.
- The runbook cites `CrmView.jsx:61`, correct on `2a72930` (the split did not touch that file), where the session runs.
- After round 7, no app route can delete an Odoo project apart from the handover's own create rollback; the cleanup
  tool exists for the test session only.
- The identity leak check still fails on both trees (base 204, tip 203).

## 6. Rebase onto the role split (24 Sep)

Round 7 (`ef72e33` + the record) was rebased onto `main` @ `2a72930` (the role split, six commits on `330b850`) in a
separate worktree. The branch `t1/new-crm-r7` stays at `1aa9320` as the copy from before the rebase.

**Conflicts, 16 files, resolved keeping both changes:**
- `server/index.js`: round 7 deleted the old CRM's `assignedAccount` and `saveCrmWorkflows`, and the split's
  closing-notice lookup (`closingNoticeManagerId`) calls `assignedAccount`. `assignedAccount` is kept; nothing calls
  `saveCrmWorkflows`, so it goes.
- `shared/company-role-model.mjs`: round 7's `OVERSIGHT`, `CRM` and `CRM_READ`, with the split's
  `receiveApprovalNotices` on `OVERSIGHT`.
- `src/App.jsx`: round 7's action list and Settings props, with the split's `setAccountStatus` and `accounts={accounts}`.
- Route pins: 84 declared / 67 capability (the split's +1, round 7's -8), and 83 wrapped. That covers
  `uid1701-support-center-browser`, which had no conflict but still pinned the split's 92.
- `crm-r1a-matrix`: round 7's stored-row want, still computed from the fixture, now also expects the split's
  `receiveApprovalNotices` on admin, ceo and coo.
- `settings-admin-only-matrix`: `before` is now each account's count at `2a72930`, and the split's
  `receiveApprovalNotices` row is kept. The retired names each template granted are the same at `2a72930` as at
  `330b850` (checked).
- `settings-identity-and-recovery-matrix`: the split's count from the tree's own vocabulary, which follows round 7's
  retirements.

**Checked without running a server:**
- the split's code uses none of the seven retired capabilities, page keys or deleted helpers;
- every changed file parses (`node --check`; esbuild for the JSX);
- the split's apply only adds `positionKey` and disables the dormant account, so the PM pool (explicit
  `staff_oversight` template) and every capability the handover session uses are unchanged.

**The runbook, revision 3:** re-checked against `2a72930`, where the session will run. The split is live before it.
Changed: the build it names, the split's journal line, account 16 after the apply, where the tools come from, and every
line reference (each re-read at `2a72930`). The steps are unchanged.

**Tested on the rebased tree (24 Sep):**
- **The seven VAT clients:** VERDICT EQUIVALENT 9/9 against `2a72930`, the split build that is now live.
- **Seven suites failed only because round 7 retires seven names.** They were fixed in `911038a`:
  - `docs/lib/round7-retired.mjs` writes down round 7's retired names, page keys and ledger ids.
    `round7Retired(tree)` returns them for a round-7 tree and nothing for an earlier one, and stops on a tree that
    has only some of them gone.
  - `role-split-migration-matrix`: on a round-7 tree, sets taken from the deployed server or from the hand copies
    (full access, the templates, the shared rows) lose round 7's names, and the ledger may gain its two ids.
  - `role-split-editor-matrix`: on a round-7 tree, its multi-change saves neither tick nor untick a retired name,
    and each holder starts smaller by the retired names it held.
  - `role-split-isolation-matrix`: when the change tree has round 7, `#33`'s deny and `#34`'s allow name
    capabilities that still exist, chosen as before (the grant and removal picks).
  - `crm-r1a-q97`, `settings-admin-only-matrix`: an unchanged save keeps the seed less the names outside the
    vocabulary; the computed count includes the split's one-shot on the coo row.
  - `crm-r1b-matrix`: my conflict resolution had written a backspace for the census regex's `\b`.
  - The split suites' BASE sides are unchanged and still fail exactly their predicted rows.
- **The full sweep** (`911038a`, `docs/run-suites.mjs --timeout 1800`), against the role-split lane's own sweep of the
  split (`fe1c76a`; the lane reran its red CRM rows at `2a72930` green): 144 suites, 100 exit 0 (the split: 97).
  **Nothing that passed on the split fails.**
  - Green now: `crm-r1a-matrix` 471/471, `crm-r56-matrix` 77/77 and `role-split-round3-mutants` 24/24.
  - Every suite red on the split has no more failing rows here than there, and fewer rows where §3's Q8 deletions
    fall (for example normaliser 13 -> 11 failing, tenancy-key 7 -> 5); p4-grid passes one more. Counts only, not row
    by row.
  - The route counts are 84 declared / 67 capability. The tree was clean before and after.
  - `role-split-linux-rollback` and `role-split-rehearsal` exit 2 in any sweep (Linux only; live pages).
- **Listed, not chased:** `deploy-gate-mutation` timed out on every earlier sweep, the split's included. Here it
  finished (1652 s) with exit 3, "2 UNMEASURED across families". Round 7 changes neither it nor the deploy-gate
  scripts, and which families were unmeasured was not read. `crm-r1a-mutants` and `uid1701-support-center-browser`
  fail on every tree.

## 7. The first handover: Go 1 and the supervised session (24 Sep)

Run on the live `2a72930a` (the role split, applied), with `docs/crm-first-handover-runbook.md` revision 3 and the tools
from `main` at `6ac8b30`, copied to `/home/ubuntu/kozman-tools/6ac8b30` (sha256 equal to the repo; the round record
gives the handover-tools suite as 70/70, and the tool bytes are the same from `0f46fd3` to `6ac8b30`). Ids, counts and
UTC times only. "Operator-reported" marks what the operator saw in the app; everything else is a captured output or
the code.

**Go 1, the read-only check (22:46-22:48Z; three capture gaps re-run at 23:15Z): no stop condition.**
- T1 Node v20.20.2. R1: `DEPLOYED_SHA` 2a72930a; boot guard PASS.
- R2: the unit sets no environment (no `Environment=` or `EnvironmentFile=` line in the unit or its one drop-in). The
  `.env` has no `CRM_` line, and the monthly job is off. The journal shows:
  - rollout=admin and writes=off;
  - the write gate permitted for kozmandb;
  - the split applied (20 rows, 22 accounts, 0 dangling);
  - 0 "unavailable" in 24 lines;
  - the daily scan scheduled for 2026-09-25T09:00Z (both later restarts kept that time).
- The `.env` has an `ODOO_PASSWORD` name, but the tools list only non-empty settings and leave it out. So its value
  is empty or unparsed, and the tools authenticated with `ODOO_API_KEY`.
- R3:
  - rows 4-10 as described;
  - the recovery ledger empty; VAT Return first;
  - no service-template name contains either test token (0 of 3), and no engagement row names `ZZQXJKW`;
  - account 16 disabled.
- R3 also found **a real handover already queued: CRM engagement 3** (Kozman, Project Manager #4). Two independent
  code reads of `2a72930` agree it cannot start by itself when writes go on, and a third read that tried to break
  them found no path. Only a person can start it: Start handover on its own row, then Start in the dialog.
- R4:
  - At Go 1 it was done as a stores read, reading every field the app's pool rule reads. That gave Kozman #3 and #4.
  - Benchmark has none: 0 accounts hold its only `staff_oversight` position, Sr. Accountant - Team Leader
    (`shared/company-role-model.mjs:150`).
  - Before Go 2 the operator confirmed the same pool in Workload, with no Odoo warning (operator-reported).
  - R5 was run for both candidates, not once for a single R4 choice.
- R5 (18 PASS, 0 FAIL for each of #3 and #4): Odoo 19.0; integration uid 59, not a share user; its `company_ids` hold
  **Kozman (1) and Benchmark (2)**. The app decides visibility by exactly this test (`integrationSeesCompany`,
  `server/crm-handover.mjs:64-76`). Other R5 results:
  - every field the handover uses exists;
  - 0 markers; every test name free; no tag collides;
  - #3 is Odoo user 46 and #4 is user 41;
  - 0 `crm.lead`s (archived included) and 8 `crm.tag`s.

**The session (Go 2, 23:22-23:51Z): the test handover was created and removed.**
- **Window:** it started at 23:22Z with 9 h 38 min to the scan, and ended at 23:51Z. The operator did the app steps,
  told #3 and the old-CRM users, and kept the Administrator account to themselves (operator-reported).
- **Backups (B2):** `RB=/home/ubuntu/kozman-rollback/20260924T2323Z-crm-handover-test`; 23/23 stores identical; `.env`
  copy (mode 600). The Odoo dumps, both reported OK and gzip-tested:
  - **OB1** 23:23:27Z (2,796,759 bytes);
  - **OB2** 23:46:36Z (2,799,018 bytes). It holds project 88's marker, so it was taken after H2.
  - T0 = 23:23:42Z.
- **Before writes (B3-B7):**
  - B3: template `ZZQXJKW` (1 stage, 2 tasks, "requires message"). The audit reads `created service "ZZQXJKW" with
    1 stage(s)` at 23:25:09Z.
  - B3a: the tag its save made, **TAG 25**, was the only one: the integration user's, since T0, used by no lead. It
    was removed by id at 23:28:51Z, and the re-check found none.
  - B4: family other, one-time. It ran before B3a, and the first save left the type empty; the operator completed it.
  - Client Handler: **#15**, read from the store after L3.
  - The test records: **C 4**, **O 5** and **E 6**:
    - E 6 is one-time and ends 2026-10-09. That was the session's instruction; the runbook's UTC rule gives
      2026-10-08.
    - E 6's amount is 55,000 EGP as entered by the operator; the runbook had suggested 1 LE.
    - PM **#3**, "create in Odoo".
  - B7 saved the choice as waiting (outcome `ODOO_WRITES_OFF`, attempts []). This path makes no Odoo call
    (`server/crm-handover.mjs:260-269`). At that point engagement 3 was byte-identical to its B2 copy.
- **Writes on (S1-S4):**
  - one line was appended to a `.env` that equalled the copy;
  - preflight PASS; restart **23:37:01Z**; `writes=on` once; boot guard PASS;
  - S5: the operator went on to press Start on the test row.
- **Handover (H1-H3):** at 23:39:15Z, one attempt, created in 0.4 s:
  - **P 88, Q 121, D 11**; 2 tasks (2035, 2036) and 1 stage (720);
  - the notification suppressed;
  - H3 archived the template at 23:41:21Z;
  - Workload showed #3 at 1 project (was 0; operator-reported).
- **C1: 26 PASS, 1 FAIL.** The FAIL was `crm-settings.json` changing: the Administrator re-saved the unchanged AED
  rate at 23:30:45Z. Only its version and time moved; it was not the handover. It puts the session on the runbook's
  "C, a FAIL" rollback row. The session took that row's path (O1-O2, OB2, L1-L3), and the operator approved the
  session on 25 Sep.
- **C2's three questions, answered on production Odoo by individual C1 rows:**
  - the markers survive, and `like` finds exactly [88] and [121];
  - a create that sets the company is accepted (the project and contact are in Kozman);
  - task deadlines fall inside the term, although Odoo 19 stores them as date-times.
- **D's dates:** 2026-09-25 to 2026-10-09. The CRM's "today" is the Cairo date by design
  (`server/crm-core.mjs:453-454, :578-590`).
- **Created by the integration user since T0:**
  - partner [121], project [88], tasks [2035, 2036], stage [720];
  - no milestone and no tag;
  - 5 `mail.message`s, `mail.alias` [93], no activity, attachment or analytic account.
  - For `mail.followers` the tool's created-since query failed on a missing field and printed "unreadable". The
    records themselves (7587-7592) were read by res_model/res_id.
- **Writes off (O1-O2):** `.env` restored equal to the copy; preflight PASS; restart **23:45:20Z**; `writes=off` once
  and `on` zero times; boot guard PASS. The writes-off banner was back (operator-reported). Writes were not left on.
- **Cleanup (L1-L3):**
  - L1 at 23:48Z: E 6 completed ("Supervised handover test", no follow-up); C 4 archived.
  - L2: the dry run and the apply planned the same steps (the applied plan file is byte-identical, token
    `KZCRM-REMOVE-751427cb620a`): tasks [2035, 2036], stage [720] and project [88] unlinked; contact [121] archived.
    It listed the 12 Odoo-made records as reported only. Their fate from Odoo 19's own code was shown to the operator
    before the apply. Applied at 23:50:55Z, each step read back.
  - L3: after-removal 10 PASS, 0 FAIL; no tag; no active contact or project carries a marker (the archived contact
    121 keeps its marker, as intended).
  - Stores: row 11 is the only origin-crm row and the only one naming `ZZQXJKW`; rows 4-10 as before; the template
    archived.
  - Workload: it counts Odoo projects by owner (`crmWorkloadCounts`), and project 88 no longer exists, so #3 is back
    to 0. That is from the code; it was not viewed in the app.
  - Read-only SQL shows that messages 9571-9574, followers 7588-7592 and **mail alias 93** are gone. No message,
    follower or activity is left on project 88 or its tasks. Odoo's delete removed them with the project and tasks:
    `odoo/addons/mail/models/mail_thread.py:398` and `mail/models/mail_alias_mixin_optional.py:138` in the running
    container.
  - Contact 121 (archived) keeps message 9570 and follower 7587.
- **Retries:** none. **Stops:** the C1 FAIL above, reported, and the session approved. **E ended:** completed.
- **Engagement 3:** still queued with 0 attempts after H1, at L1 and at L3.

**What stays (L4), and the residual risks.** These stay on purpose:
- the won opportunity O 5 and the completed E 6. E 6's 55,000 EGP counts in the CRM Reports revenue mix
  (`server/crm-reports.mjs`); keeping the test deal out of Reports and the pipeline totals before the switch-over
  is a separate proposal, awaiting the operator's agreement;
- the archived client and template;
- the audit entries;
- delivery row D 11 (one-time and active; its Odoo project deleted);
- in Odoo, the archived contact 121.

The residual risks:
- **D 11 is inert only while handover writes are off.** The monthly job skips one-time rows, and Closings hides them.
  But with writes on, `/materialize` accepts an active CRM row that names a project. D 11 still names project 88.
  So it has to be settled before writes go on again, and at the switch-over.
- **The archived template.** Until round 7 deploys, the old CRM's containment rule can still match it: a tag named
  `ZZQXJKW` typed on a real lead would reach it. Round 7's pre-deploy read repeats the tag and stores checks.
