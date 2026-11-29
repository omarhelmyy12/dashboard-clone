# First Benchmark handover: supervised session runbook (revision 2)

**What this is.** The differences from `docs/crm-first-handover-runbook.md` (revision 3, with 74ec489's monthly rule), which ran the first Kozman handover on 24 Sep. Every step that is not named here runs exactly as it does there, with the names and flags below. Where the base runbook says Kozman, read Benchmark (company 2). It has the same two go points, and the base runbook's "Never" list plus the lines below. Nothing runs until the operator approves this file and gives each go.

**Revision 2** (the review of revision 1). The session now runs after the CRM switch-over, on the switch build, with row 11 retired first. Precondition 3 no longer recommends the Head of Partnerships & Operations. Also new: the tools copy and which modes read `--company`, option (b)'s failure paths, C1's expected FAILs for each build, R3's template line, and the suite's command and result.

**26 Sep 2026 (operator).** Precondition 3 no longer offers the Head of Partnerships & Operations: it is one of the three held Benchmark accounts. The Project Manager and the Client Handler are created only by the held-accounts invite apply (see "Hold and the seven" under Preconditions). An approval of revision 2 does not cover these changes.

**When.** This replaces the base runbook's "When" and its "Stop and re-plan" line.
- The session runs on the switch build: `SWITCH_SHA` in the switch-over's window record (round 7, round 8 and the other builder's work), after that window closed (its M1 and Z are done). It does not run on 2a72930, except on the fallback in precondition 5.
- In that window the Administrator retired delivery row 11 (the switch-over's T5: POST /integrations/crm/delivery-rows/11/retire, server/index.js:13366).
- The switch-over ends with `CRM_ROLLOUT=all` and handover Odoo writes on (its S1 and S2). So on this build:
  - the base runbook's stops for round 7 (its "Stop and re-plan" line and its R1) and for `CRM_ROLLOUT=all` are lifted;
  - the stop for a role split that is not applied still holds (R2);
  - writes are on for the whole session: S1-S5 and O1-O2 are not run (see "Writes stay on");
  - the CRM's notices go out by account id to company-2 accounts (see Who).
- **Stop** if round 8 is not live (R1) or row 11 is not retired (R3), unless the operator chose the fallback in precondition 5.

**Line references.** References here are to `d7f04d1`. Before Go 1:
- record the host's `DEPLOYED_SHA`;
- re-read every reference in this file and in the base runbook at that build, and revise any that moved;
- **stop** if they have not been re-read.

**The suite.** `docs/crm-benchmark-matrix.mjs` runs a company-2 handover end to end against a loopback mock, in this session's server state: `CRM_ROLLOUT=all`, writes on, the role split applied.
- The sale and the handover are made by company-2 accounts (the Head of Partnerships & Operations and the Business Operations Executive). So it proves the path those positions take (rows 2-5), and company 1 untouched (row 6).
- It does not run the Administrator's own steps in company 2. crm-r4 runs those, in company 1 only.
- Run it before Go 1, from a checkout that holds it (branch `t1/crm-benchmark`), against a copy of the switch build with `node_modules` and no `.env`:
  ```
  ODOO_URL=http://127.0.0.1:9 DOTENV_CONFIG_PATH=/nonexistent/.env CRM_APP=<that copy> node docs/crm-benchmark-matrix.mjs
  ```
- Expect `crm-bm: 36/36 passed` and exit 0. It uses loopback ports 6107 and 6108 only. A taken port stops it with exit 2, before anything starts.
- This revision of the suite passed 36/36 on this branch (`d7f04d1`). A mutant that drops the template test from `crmPmEligible` fails P4, row 3's pool and row 4b (later rows fail by knock-on), while 4a still passes.

## Preconditions (the operator, before Go 1)

Today no Benchmark account can be the Project Manager or the Client Handler. That is from the live copy 20260925T0359Z, read with ids only.

**Hold and the seven (operator, 2026-09-26).** While the three held Benchmark accounts (Managing Partner, Managing Director & Tax Advisory, Head of Partnerships & Operations) are held, no roster update runs, for any reason (`docs/uid1723-account-reconciliation-runbook.md`, "Hold"). The seven held accounts are created only by the invite apply. Before any future roster update, remove the three from the workbook, or tell the operator first. The Project Manager (precondition 1) and both Client Handler positions below (precondition 3) are among those seven. So each of these accounts is created only by the one-at-a-time invite apply on branch `t1/held-accounts-after-switch` (`ops/held-table/apply-one.js`, with its approved table), after the October after-check (the operator's rule of 25 Sep). They are not created through Org's Add member dialog, and not by a roster update. Where precondition 1 says "adds or invites", read "the invite apply creates". The 26 Sep held-accounts table shows that the roster names none of accounts 19-21 as the Team Leader, so precondition 1's "edit that account instead" does not apply.

1. **The Project Manager.** In Org, the Administrator adds or invites a company-2 account with:
   - title exactly "Sr. Accountant - Team Leader";
   - template "Oversight staff" (`staff_oversight`: shared/company-role-model.mjs:100, :147). Only the Administrator can choose a template (server/index.js:6691-6700, :6911-6914; src/components/views/OrgView.jsx:362-363).

   The person accepts the invite, so the account is active. A title alone is not enough, because the pool reads the stored template (server/crm-core.mjs:1153-1156). `positionKey` follows only when the title and the template agree (server/index.js:10350-10355). If the roster names one of accounts 19-21 as the Team Leader, edit that account instead. Only 19 is active.
2. **The PM's Odoo user.** Exactly one active, non-share Odoo user whose login is that account's email, with Benchmark in its allowed companies (server/crm-handover.mjs:50-69). Otherwise the handover stops with PM_NOT_LINKED or PM_WRONG_COMPANY (server/crm-handover-run.mjs:118-122).
3. **A Client Handler.** An active company-2 account holding `crmPipeline` or `crmFull` (server/index.js:12499-12504). The Administrator has no company, so it cannot be one: the matrix's row 2 answers HANDLER_INVALID.
   - **Recommended: a rank-4 CRM position**, the lowest rank a CRM position has (shared/company-role-model.mjs:106-107). Either:
     - the Benchmark **Brand & Partnerships Executive** (template `brand_partnerships`). It holds the four CRM keys but not `crmHandover` or `crmAssignPm`, so it is the narrower choice; or
     - the Benchmark **Business Operations Executive** (template `business_operations`). It also holds `crmHandover` and `crmAssignPm`. With rollout `all`, it gets the handover queue and can start a handover, which writes to production Odoo.
   - The title and the template must both match the position (server/index.js:10350-10355). Otherwise the account gets no `positionKey` and resolves through its legacy role row instead. The pre-split `operations` row carries `manageMembers` (the 2026-09-19 roles fixture).
   - **Before creating it**, read the live position row. This prints capability names only:
     ```
     node -e 'const [f,k]=process.argv.slice(1);const r=JSON.parse(require("fs").readFileSync(f,"utf8")).find((x)=>x&&x.key===k&&x.positionOf);console.log(r?`${k}: ${(r.actions||[]).join(" ")}`:`${k}: no position row`)' "$DATA_DIR/roles.json" benchmark.brand_and_partnerships_executive
     ```
     For the other position, use `benchmark.business_operations_executive`. Record the list. **Stop** if there is no row or it holds `firmWideAccess`. If it holds `manageMembers`, see the warning below.
   - **After the invite is accepted**, record the account's resolved capabilities in the session record. This prints ids and keys only, never a name or an email:
     ```
     node -e 'const fs=require("fs");const [m,d,id]=process.argv.slice(1);import(require("url").pathToFileURL(m).href).then((M)=>{const a=JSON.parse(fs.readFileSync(d+"/accounts.json","utf8")).find((x)=>x&&x.id===Number(id));const r=JSON.parse(fs.readFileSync(d+"/roles.json","utf8"));console.log(a?`account ${a.id}: status=${a.status} company=${a.companyId} template=${a.roleTemplateKey} positionKey=${a.positionKey??"none"} rank=${M.securityRankForAccount(a)}: ${M.resolveCapabilities(a,r).join(" ")}`:"no such account")})' /home/ubuntu/kozman-dashboard/shared/company-role-model.mjs "$DATA_DIR" <id>
     ```
     It must read `status=active`, `company=2`, the position's `positionKey`, `rank=4`, and the list recorded before (less any key the model does not know). **Stop** otherwise.
   - **Warning: every candidate may hold `manageMembers`.**
     - At the split, a held position's row took its holders' capability set. An unheld row took its template, which does not grant `manageMembers` (server/role-split.mjs:100-118).
     - On the 2026-09-19 roles fixture, one holder with its legacy role (`coo` or `operations`) gives each such row `manageMembers`. The rows are the Head of Partnerships & Operations (not a choice: see below), the Business Operations Executive, the Sr. Executive and the Brand & Partnerships Executive.
     - DELETE /integrations/odoo/accounts/:id asks for `manageMembers` and has a rank bound, but no company bound (server/index.js:7101-7121; the rank bound at :7120 compares template ranks, :2595-2605).
     - So a rank-4 holder can remove the client-portal accounts (rank 5) in either company.
     - If the row holds it, the operator accepts that (recorded), or stops.
   - **Not a choice: the Benchmark Head of Partnerships & Operations** (operator, 2026-09-26). It is one of the three held Benchmark accounts, and while the hold stands it is not created, so it cannot be the Client Handler. Choose one of the two rank-4 positions above. The reasons it is held:
     - Its template carries `firmWideAccess` (shared/company-role-model.mjs:105).
     - On this build `isStage2FirmWide` is `isExactAdministrator || accountCan(firmWideAccess)` (server/index.js:4811). `callerMayEditTask` and `callerMayEditEngagement` return true on it for any company (:4901, :4916).
     - So, until the cross-company write fix ships (`t1/round1b-cross-company-writes`, c399241, not in this tree), a company-2 account in this position can write company-1 tasks and engagements. With `manageMembers` (rank 2), it can also remove accounts of ranks 3-5 in either company.
   - This is security hardening, which is **parked** under the fast track. This runbook only records it; the one decision left to the operator here is whether to accept `manageMembers` (above). It changes nothing.
4. **Configuration, names only.** The `.env` names `UID1723_BENCHMARK_COMPANY_ID`; the Kozman session already proved the pair is configured. On the switch build, the process-wide write switch (server/index.js:80) is on and `CRM_ROLLOUT=all`, and both stay as they are.
5. **Delivery row 11** (the Kozman test row; its project 88 is deleted):
   - **The runnable choice: retired in the switch-over window** (its T5), by the Administrator, through POST /integrations/crm/delivery-rows/11/retire (server/index.js:13366).
     - /materialize refuses a retired row before any Odoo read or write (ROW_ALREADY_RETIRED, :12017), and the monthly job skips one-time rows.
     - R3 checks it, and C1 and L3 compare it with the B2 copy.
   - **Fallback, only if the operator records before Go 1 that they accept the risk.** The session then runs on 2a72930, before the switch-over.
     - There, no route can change a CRM delivery row: PUT and DELETE refuse with CRM_DELIVERY_ROW (2a72930 server/index.js:13049, :13124), and there is no retire route. Once writes are on, /materialize would feed row 11 (and, after L2, D).
     - The base runbook's When, R1, S1-S5, O1-O2 and B3a apply unchanged: rollout `admin`, writes on for the session only, every CRM notice suppressed. This file's "Writes stay on" section does not apply.
     - The Never list gains: **never materialize row 11 or D while writes are on.**
     - C1 and L3 compare row 11 with the B2 copy. The check tool cannot see a change: its legacy-rows row skips `origin: crm` rows (tools/live/crm-handover-check.mjs:692), and `engagements.json` is an expected-changed store (:300).
     - In L4, D stays a residual like row 11.
6. **Tools.**
   - **The copy.**
     - A fresh copy of `tools/live/crm-handover-check.mjs` and `tools/live/crm-handover-cleanup.mjs` from `SWITCH_SHA`, in `TOOLS=/home/ubuntu/kozman-tools/bm-<SHORT>`. `SHORT` is the first 8 hex of `SWITCH_SHA`.
     - Never use the switch-over's own `$TOOLS` folder: it is kept until the operator releases it.
     - Each file's `sha256sum` must equal `git show <SWITCH_SHA>:tools/live/<file> | sha256sum`, run locally (T2).
     - On the fallback, use the host copy `/home/ubuntu/kozman-tools/6ac8b30` that ran the Kozman session, checked the same way at 6ac8b30.
     - The tools at `d7f04d1` are byte-identical to 6ac8b30 (`git diff 6ac8b30 d7f04d1 -- tools/live` is empty). So the tool line references here hold for both, unless `SWITCH_SHA` changes the tools (re-read them).
   - **Which modes read `--company`.**
     - `crm-handover-check.mjs` accepts `--company` in every mode (FLAGS.values, :329), but only `before` reads it (:503).
     - `stores` and `tag` have no company.
     - `after` takes the company from the engagement (:636) and grades it against the configured Kozman id (:637-638).
     - `after-removal` reads by recorded and planned id, with no company check.
     - The cleanup takes no `--company` and refuses an engagement outside Kozman (tools/live/crm-handover-cleanup.mjs:425-434).
     - So on the tools as built, `after --company benchmark` runs and silently ignores the flag.
   - The operator chooses, before Go 1, one of:
     - **(a)** revise both tools so that `after` and the cleanup take `--company` and refuse an engagement whose company is not it. Then T2 is repeated at the revised tools' commit (a new commit and new `sha256sum`s, in their own `TOOLS` folder), and `docs/crm-handover-tools-matrix.mjs` must pass at that commit;
     - **(b)** run them as built, with the expected FAILs and the fallback below.
7. **Real handovers since the switch-over.** With rollout `all`, the assigning positions can start real handovers, engagement 3 among them.
   - Each one delivered adds a marked project. It also adds a marked contact when it created the contact: server/crm-handover-run.mjs:215 marks only a contact it creates.
   - The tools' marker counts are global (tools/live/crm-handover-check.mjs:535-537, :816-818, :912-914).
   - R3's `origin: crm` rows other than 11 are those handovers. Record their ids, and each one's `odooProjectId` and `odooPartnerId` from `crm-records.json`.
   - **With none:**
     - R5 reads contacts 1 and projects 0;
     - C1's :818 row reads contacts 2 and projects 1;
     - L3's active counts are 0 and 0.
   - **With some:**
     - record R5's two counts as NC and NP. NP must equal the number of those rows, and NC must be between 1 and 1 + NP. **Stop** otherwise;
     - C1's :818 row then reads NC + 1 and NP + 1;
     - L3's active counts must equal those of the recorded ids that are still active. Under (a), `after-removal`'s active-marker row (:912-914) then FAILs by exactly those.
   - B1 asks the assigning positions to start no handover during the session.

## Names (distinct from the Kozman session's)

| What | Name |
|---|---|
| Test token | `ZZTESTCRMBM01` (not a substring of `ZZTESTCRM01`, and does not contain it) |
| Service template | `ZZWQPVB` (opaque; not contained in `zzqxjkw`, and does not contain it) |
| Its one stage | `ZZTESTCRMBM01 Stage` |
| Its two tasks | `ZZTESTCRMBM01 task one`, `ZZTESTCRMBM01 task two` (Requires: Message) |
| CRM client and Odoo contact | `ZZTESTCRMBM01 Test Client DO NOT USE` |
| Odoo project | `ZZTESTCRMBM01 Test Client DO NOT USE — ZZWQPVB` |

## Who

- The Administrator does every app step, with **Benchmark** chosen in the company switcher.
- Rollout is `all` (server/index.js:12580-12582), so the CRM admits every account holding a CRM key. The test records' notices go out by account id to company-2 accounts:
  - the Client Handler, for the client (B5) and the lead (B6) (server/index.js:12589-12590, :12926-12927);
  - company 2's `crmHandover` holders, when E is created (server/crm-engagements.mjs:105-106);
  - the Project Manager, after the handover (server/crm-handover-run.mjs:394-401).

  On the fallback, all of these are suppressed, as in the base runbook.
- Project Manager: the precondition 1 account. Client Handler: the precondition 3 account. Both are recorded by id.
- An Odoo administrator does the Odoo backups. Under (b) they also do L2's fallback and L3's read-back, so B1 books them.
- The assigning positions take no step in this session. `docs/crm-benchmark-matrix.mjs` covers their path (rows 3-5).

## Writes stay on (the switch build)

- S1-S5 are not run: writes have been on since the switch-over's S1. R2 reads them. B7 is then H1 (below).
- O1-O2 are not run: writes stay on. The session is finished when L3 passes (the base runbook says "not finished until O2 passes").
- Every base step or rollback row that names O1-O2 skips it, with one exception: H2's ten-minute case. There, a restart stops the attempt:
  - `cmp "$RB/env.before" "$ENV_FILE"` reports the files identical;
  - S2's preflight with `--expect=<AUTO_MONTHLY_BEFORE>` passes;
  - `sudo systemctl restart kozman-dashboard`;
  - the journal shows `rollout=all`, exactly one `writes=on`, and the monthly state as recorded;
  - the boot guard passes.
- Switching writes off for everyone (for example after a C2 feature-breaking FAIL) is the operator's decision, not a session step.
- `DATA_DIR` is never restored from the B2 copy. Staff write the stores throughout (rollout `all`), and the switch-over runbook's hazards for any data restore apply. The copy is for comparison only.
- The base runbook's Never line on Start handover and Retry holds for the whole session, since writes are on throughout.

## Go 1

- **R1.**
  - `DEPLOYED_SHA` names `SWITCH_SHA` from the switch-over's window record, the build whose references were re-read. The boot guard passes.
  - Round 8 is live: `grep -c "delivery-rows/:id/retire" /home/ubuntu/kozman-dashboard/server/index.js` gives 1 or more.
  - This replaces the base R1's "must name 2a72930" and its "stop if it names a round-7 build": the switch build carries round 7.
  - **Stop** if `DEPLOYED_SHA` is not the switch build, or round 8 is not live. On the fallback, R1 is the base runbook's.
- **R2.** As in the base runbook, plus:
  - record `AUTO_MONTHLY_BEFORE` again, from this host at this time. Never reuse the Kozman session's or the switch-over's value;
  - `grep -oE '^UID1723_(KOZMAN|BENCHMARK)_COMPANY_ID=' "$ENV_FILE" | cut -d= -f1` prints both names.
  - On the switch build, these replace the base runbook's `CRM_*` count and its writes-off and rollout-admin lines:
    - `grep -c '^CRM_' "$ENV_FILE"` gives 2;
    - `grep -cx 'CRM_HANDOVER_ODOO_WRITES=on' "$ENV_FILE"` gives 1, and `grep -cx 'CRM_ROLLOUT=all' "$ENV_FILE"` gives 1;
    - the journal shows `[crm] rollout=all ...` and exactly one `[crm] handover Odoo writes=on`.
    - **Stop** otherwise: the switch-over did not end in its normal state.
  - The `[role-split] applied: ...` line and its stop are unchanged.
- **R3.** Run with `--test-token ZZTESTCRMBM01 --test-service ZZWQPVB`. Differences from the base runbook's expectations:
  - The `origin: crm` rows (`engagements.originCrmRows`) are row 11 (Kozman, `ZZQXJKW`) and the precondition 7 rows.
  - Row 11's `ROW` line reads `status=completed`: it was retired at T5. This mode does not print the stamp; C1's compare does. **Stop** if it reads `active`. On the fallback it must read `active`.
  - `engagements.testServiceRows` is empty.
  - The archived `ZZQXJKW` template is counted in `serviceTemplates`, but not named. These flags print `serviceTemplates.testName` only for a name that holds `ZZTESTCRMBM01` or equals `ZZWQPVB` (tools/live/crm-handover-check.mjs:452-457), and no such line is expected. To see `ZZQXJKW`, run the same command with `--test-service ZZQXJKW`. It prints one line: `serviceTemplates.testName: index=<n> archived=true containsToken=no equalsService=yes`.
  - Any unfinished handover is listed. Engagement 3 was queued on 24 Sep, and is listed unless it has started since. **Never touch it.**
- **R4.** CRM, company **Benchmark**, then Workload. The pool lists the precondition 1 account, linked and in the company, with no note that the integration user cannot see Benchmark. **Stop** if the pool is empty.
- **R5.** Run:
  `node --env-file="$ENV_FILE" $TOOLS/crm-handover-check.mjs before --expect-db kozmandb --company benchmark --data-dir "$DATA_DIR" --pm-account <id> --test-token ZZTESTCRMBM01 --template-name ZZWQPVB --client-name "ZZTESTCRMBM01 Test Client DO NOT USE" --stage-name "ZZTESTCRMBM01 Stage"`

  Expect:
  - the integration user's `company_ids` hold Benchmark (a graded row; 24 Sep recorded uid 59 with 1 and 2);
  - the PM has exactly one active, non-share user in Benchmark.
  - **The accepted FAILs:** the two marker rows (tools/live/crm-handover-check.mjs:535 contacts, :537 projects), archived included.
    - They read contacts 1 and projects 0, or NC and NP as precondition 7 says.
    - The contact count includes the Kozman session's archived contact 121, which keeps its marker by design. So the contact row always FAILs.
    - The project row FAILs only when NP is above 0.
  - **Stop** if a count is not as precondition 7 says, or on any other stop condition in the base runbook.
  - The name checks count archived records and have no company filter. So a shared (no-company) contact with the test name reads "taken", and that stops the session. Such a contact would refuse the create with PARTNER_EXISTS, and it can never be linked (server/crm-handover.mjs:98, :120; server/crm-handover-run.mjs:171).

## Go 2

- **B1.** Tell the Benchmark PM, by position. On the switch build, also tell, by position:
  - the Client Handler and company 2's `crmHandover` holders that they will receive test notices;
  - the assigning positions of both companies not to press Start handover or Retry on any row until the operator says the session is over.

  Under (b), book the Odoo administrator for L2 and L3. The old-CRM warning applies only on the fallback.
- **B3.** Create `ZZWQPVB` with the stage and tasks above.
- **B3a.** Runs only on the fallback: 2a72930's template save creates a `crm.tag`. Run it with `--template-name ZZWQPVB`. On the switch build, skip it: round 7 creates no `crm.tag`. The tag checks in R5 and L3 must still find none.
- **B5.** CRM (**Benchmark**), then Clients, then New client with the test name. The Client Handler is the precondition 3 account. On the switch build, they are notified (Who).
- **B7 (and H1).** Choose the precondition 1 Team Leader.
  - On the switch build, the dialog's button reads Start handover. Pressing it starts the handover at once: route 13 answers 202 (server/crm-handover.mjs:311-336). This is H1.
  - Before pressing it, B2 (with OB1 and T0) and B3-B6 must be done.
  - TEMPLATE_MISSING, TERM_INVALID and PM_NOT_ELIGIBLE come back as a refused row, as in the base runbook's B7: fix the cause and repeat.
- **S1-S5.** Skipped on the switch build ("Writes stay on"). On the fallback:
  - S2 and O2 run the preflight with `--expect=<AUTO_MONTHLY_BEFORE>`, the value this session's R2 recorded;
  - S4 reads `rollout=admin`.
- **H2.** Two of the base runbook's refusals, ODOO_COMPANY_NOT_VISIBLE and PM_WRONG_COMPANY, here mean that Benchmark (2) is missing from the integration user's companies or from the PM's (server/crm-handover-run.mjs:116, :122; matrix rows 4c and 4d). Nothing is in Odoo. Go to L1 (on the fallback, O1 first), fix the Odoo user's companies, and report.
- **C1.**
  - With (a): run `after --company benchmark` and the other base flags.
  - With (b): run the base command.
  - On both, compare row 11 with the B2 copy. It must print `equal to the copy`; **stop** otherwise:
    ```
    node -e 'const fs=require("fs");const [id,a,b]=process.argv.slice(1);const row=(d)=>JSON.parse(fs.readFileSync(d+"/engagements.json","utf8")).find((r)=>r&&Number(r.id)===Number(id))??null;const c=(v)=>Array.isArray(v)?v.map(c):v&&typeof v==="object"?Object.fromEntries(Object.keys(v).sort().map((k)=>[k,c(v[k])])):v;const x=row(a),y=row(b);console.log(`row ${id}: ${x===null?"absent":`status=${x.status} retired=${x.retired!=null}`}; ${JSON.stringify(c(x))===JSON.stringify(c(y))?"equal to the copy":"DIFFERS from the copy"}`)' 11 "$DATA_DIR" "$RB/data"
    ```
  - The expected FAILs, by row of tools/live/crm-handover-check.mjs:

    | Row | Switch build | Fallback |
    |---|---|---|
    | :637-638, "engagement #E is in the kozman company" | FAIL under (b): company 2, configured 1. PASS under (a). | The same. |
    | :727, "the Project Manager notification was suppressed" | FAIL: it reads `sent` (rollout `all`). | PASS. |
    | :754-756, "only the expected stores changed since the backup" | FAIL, listing only `notifications.json` (the notices) as unexpected. | PASS. |
    | :816-818, "one contact and one project carry [[KZCRM\|" | FAIL: contacts 2 (Q and 121) and projects 1, or NC + 1 and NP + 1 (precondition 7). | FAIL: contacts 2, projects 1. |
    | :698, "legacy delivery rows equal the backup" | PASS, unless the H2 ten-minute restart ran with `AUTO_MONTHLY_BEFORE` true. | May FAIL when `AUTO_MONTHLY_BEFORE` is true (the S3 and O2 restarts). |

  - A legacy-rows FAIL is accepted only under the base runbook's `AUTO_MONTHLY_BEFORE=true` rule: rows 4-10 differ by `lastRun` and `generatedPeriods` only, compared by hand. So on the fallback under (b), C1 has exactly two FAILs, or three when `AUTO_MONTHLY_BEFORE` is true and the third is that row.
  - With `--partial` (the failure paths), the created-path rows (:714-821) do not run. So under (b) the one expected FAIL is :637-638, plus the legacy-rows rule. Under (a) there is none.
  - Every other row must PASS, and every company in the C1 table must read Benchmark (2). Any other FAIL, or any other store listed at :756, puts the session on the base runbook's "C, a FAIL" row.
- **L1.** As in the base runbook, in CRM (Benchmark).
- **L2.**
  - With (a): the revised cleanup, dry run first, with the new flags.
  - With (b): the cleanup refuses a Benchmark engagement before any change, on every path, the interrupted one included (tools/live/crm-handover-cleanup.mjs:425-434). So use the base runbook's fallback, without a plan file:
    - after OB2, the Odoo administrator works by the ids C1 printed (with `--partial`, its identity lines);
    - the order is the tasks, then the milestones (expect none), then the stages linked only to P, then P. A stage linked to any other project is left, and reported;
    - **Q is archived, never deleted.**
    - Before each record, the administrator re-reads:
      - its name, which holds `ZZTESTCRMBM01`;
      - `create_uid`, which is the integration user, and `create_date`, which is at or after T0;
      - its marker (P's description, Q's comment);
      - for contacts, projects and tasks, the company, which is Benchmark (2). Stages and milestones have no company field.
- **L3.**
  - With (a): as in the base runbook, with the new flags.
  - With (b): `after-removal` needs the cleanup's plan file (tools/live/crm-handover-check.mjs:874-876). Instead, the Odoo administrator reads the same ids back by id, archived included:
    - P, its tasks, its stage and its milestones (none) return nothing;
    - Q is archived;
    - no record that C1 listed as Odoo-made points at a deleted id: each one is gone, or its `res_model`/`res_id` no longer names P, a task of P or the stage;
    - the active `[[KZCRM|` counts in `res.partner.comment` and `project.project.description` are 0 and 0, or as precondition 7 says.
  - Run the `tag` and `stores` checks as in the base runbook, and C1's row-11 compare again (`equal to the copy`).
- **L4.** What stays deliberately is the same, plus the Benchmark archived contact Q and delivery row D (one-time, active, its project deleted).
  - **On the switch build, retire D after L3**, since its project is gone. Do it the way the switch-over's T5 retired row 11:
    - in the Administrator's signed-in tab, run the same `fetch`, to `/integrations/crm/delivery-rows/<D>/retire`, with a reason such as "Supervised Benchmark handover test row; its Odoo project was removed";
    - expect `200` with `"status":"completed","retired":true` and `"deliveryCheckRecorded":true`, and an audit entry `retired CRM delivery row #<D>`;
    - the route retires only a row whose engagement's handover is done and names it (server/crm-handover.mjs:416-419, :433). So on a failed or interrupted path it answers 409 HANDOVER_NOT_DONE, and D stays active: record it. /materialize refuses such a row by its missing project; it records a delivery check on E and writes nothing to Odoo (server/index.js:12022-12031).
  - On the fallback, D becomes the same residual as row 11, and must be settled before writes go on again. The Never line holds until then.
  - The template residual exists only on the fallback (a build before round 7).

**Rollback and the session record:** as in the base runbook, with "Writes stay on" on the switch build. Also record:
- the build: `SWITCH_SHA` and `DEPLOYED_SHA`, or, on the fallback, 2a72930 with the operator's recorded acceptance of the row-11 risk;
- the precondition account ids (PM, Client Handler);
- the Client Handler's position row before creation, the account's resolved capabilities after, and the operator's decision if `manageMembers` was accepted;
- the tools choice, (a) or (b), with the tools' commit and `sha256sum`s;
- the precondition 7 ids and counts (NC, NP);
- row 11 at R3, C1 and L3 (the compare lines), and D's retire answer or the reason D stays active.
