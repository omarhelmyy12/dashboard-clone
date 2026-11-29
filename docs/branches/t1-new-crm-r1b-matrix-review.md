# T1 — New CRM · Round 1b: the matrix, its review and its fixes

The reports below are kept so the process claims in `t1-new-crm-r1b.md` §3.1-3.2 can be checked. They are
reproduced as the agents returned them. Local scratch paths are replaced with `<local scratch path>`; nothing
else is changed.

**Timeline** (local time, 22 Sep, from file times):
- The matrix agent wrote its files from the contract, blind to the implementation, while the build was being written.
- Its first harness files are dated 00:35, and its first report is §1 below. The build's first run against it
  was at 00:43.
- The adversarial review is §2. The agent's fixes are §3, with files dated 01:05-01:06.
- The 918-row matrix reported in the round record is the post-review one. It first ran on the base at 01:06,
  AFTER the build had already been run against the earlier draft.
- The builder's two harness edits, made after that first run, are marked `BUILDER EDIT` in the harness.
- After the build, the verification pass (round record §3.7) led to five contract clarifications. The builder
  sent them to the same matrix agent at 08:17, quoted as they stand in the contract, with the same rules (stay
  blind, loopback mock only, no `.env`). Its rows for them, and its base run, are §4 (report at 08:25).

---

## 1. The matrix writer's first report (base run of the first draft)

Both harnesses are written and have run. On the base the matrix fails most rows, as it should, and the equivalence harness passes against itself and fails against both sabotaged copies. The worktree has only the two new untracked files; I committed nothing and changed nothing else, and there is no `.env` in the app root.

## Files
- `D:/crm-r1b-base/docs/crm-r1b-matrix.mjs` (2298 lines)
- `D:/crm-r1b-base/docs/crm-r1b-live-clients.mjs` (524 lines)
- Run outputs are in `<local scratch path>` (below, `<S>` is that folder): `base-run.txt`, `base-rows.json`, `live-self.txt/.json`, `live-sabotaged.txt/.json`, `live-sabotaged2.txt/.json`, plus the helper scripts (`make-sabotaged.cjs`, `sabotage2.cjs`, `patch1-4.cjs`, `probe-ro.mjs`).

## Commands (Git Bash; cwd `D:/crm-r1b-base`)
1. `CRM_APP=D:/crm-r1b-base CRM_TMP=<S> CRM_OUT=<S>/base-rows.json node docs/crm-r1b-matrix.mjs > <S>/base-run.txt 2>&1` → exit 1
2. `CRM_BASE_APP=D:/crm-r1b-base CRM_FIX_APP=D:/crm-r1b-base CRM_TMP=<S> CRM_OUT=<S>/live-self.json node docs/crm-r1b-live-clients.mjs > <S>/live-self.txt 2>&1` → exit 0
3. Sabotaged copy:
   - `node <S>/make-sabotaged.cjs` copies the base without `node_modules` and `.git`, then makes one edit.
   - PowerShell: `New-Item -ItemType Junction -Path <S>\sabotaged-app\node_modules -Target D:\crm-r1b-base\node_modules`
   - Same run with `CRM_FIX_APP=<S>/sabotaged-app` → `live-sabotaged.txt`, exit 1.
   - `node <S>/sabotage2.cjs` swaps in a second sabotage; same run → `live-sabotaged2.txt`, exit 1.
   - I built the copy twice, so the reported results come from the final harness file.
4. Cleanup, after checking `LinkType=Junction`:
   - `[System.IO.Directory]::Delete(<junction>, $false)`. **This is not `Remove-Item`.** It is a non-recursive delete of the link. I used it because Windows PowerShell 5.1's `Remove-Item` on a junction either prompts, or with `-Recurse` can descend into the target.
   - Then I checked no links were left and ran `Remove-Item -LiteralPath <copy> -Recurse -Force`.
   - `D:\crm-r1b-base\node_modules` is still a junction afterwards.

## Matrix at base: 877 rows, 96 pass, 781 fail (exit 1)
- 13 boots. 9 rows accept more than one reading of the contract.
- Pass/total per class:

| Class | At base | Class | At base | Class | At base |
|---|---|---|---|---|---|
| VOCAB | 0/26 | MONEY | 0/28 | STORE | 29/41 |
| NOTE | 0/12 | TERM | 0/45 | SALE | 0/16 |
| STAGE | 0/46 | RATE | 0/70 | SETTINGS-STORE | 0/27 |
| DAYS | 0/7 | TEMPLATE-ID | 10/58 | TEMPLATE-CRM | 0/36 |
| SERVICES | 0/11 | CREATE | 0/54 | EXISTING | 0/13 |
| RACE | 0/6 | IDROUTE | 0/36 | PATCH | 0/37 |
| LOST | 0/26 | REOPEN | 0/17 | READ | 0/30 |
| ORDER | 0/62 | AUDIT | 0/11 | NOTIFY | 0/6 |
| SWITCH | 0/19 | GATE | 18/30 | COMPANY | 0/48 |
| SHAPE | 0/5 | CENSUS | 2/14 | MALFORMED | 18/18 |
| Q87 | 7/7 | BOOT | 6/6 | SETUP | 2/2 |
| LABELS | 1/3 | ODOO | 3/4 | | |

- **Mid-task clarification applied.** §1.6 step 3 is graded as one `project.project search_read`, with domain `[["partner_id","child_of",id],["active","in",[true,false]]]` in the args and kwargs exactly `{fields:["id"],limit:1}`. The mock answers it, following `child_of` through parent contacts and counting archived projects. A new ODOO row checks that no create sends any Odoo method except `search_read` or `read`; it needs at least 5 calls, so it fails at base.

## Rows that pass at base, with the reason (every one is annotated in the output)
- **STORE (29):** every "refused" case of `validateCrmRecords`. Round 1a's validator rejects any opportunity record because the kind is unknown. The "ok" controls fail at base, and each refused case differs from a control by one defect.
- **Q87 (7):** the behaviour already exists at round 1a (`company-account-reconciliation.mjs:143`). These are controls: 4 short-title rows (hyphen and en dash, both companies), the long title, and two non-CRM titles.
- **GATE (18):**
  - The rollout-admin refusals for routes 5-11 and the no-key refusals for routes 5-11 pass because round 1a's gate answers for every `/integrations/crm` path, existing or not. The GET-route rows fail at base with `SCOPE_FORBIDDEN`.
  - The 401 rows and the client-portal `CLIENT_FORBIDDEN` rows are existing layers.
- **MALFORMED (18):** the base treats every opportunity store as malformed. The SEED `store=ready` row is the control that fails at base.
- **TEMPLATE-ID (10):**
  - Preset id kept; nothing else changed; second boot writes nothing; F1/F2/DUP file unchanged; F1 summary has no id; F2 save writes no id. The base never writes ids. T1's "10 of 10", the backup row and F1b show the fix does, so each can fail.
  - Deleting an unreferenced template still works, and POSTing a duplicate name is still 409: unchanged Settings behaviour.
- **BOOT (6), SETUP (2):** round 1a's rollout and store lines, the run-health controls, and the fixture clients made through round 1a's route.
- **CENSUS (2):** the census is clean at round 1a, and no DELETE route exists under `/integrations/crm`.
- **LABELS (1):** no 429 anywhere.
- **ODOO (3):** only `crm.tag` writes (the Settings routes' existing behaviour, which also shows the mock records writes); no domain the mock couldn't evaluate; nothing reached the proxy trap.

## Ambiguities and how I read them
1. **Boot line:** "`<n> with ids, <k> assigned now`". n before or after assignment? Both accepted.
2. **Malformed id:** "give every template that lacks one a fresh random id". A malformed id may be replaced and offered, or kept and not offered; both accepted. Graded: a malformed id is never offered, and exactly one boot line.
3. **Labels:** the parentheticals in §1.1 ("(recurring only)", "(one-time only)", "(a note is required)") are notes, not labels. "EGP shown as LE" gives the label "LE".
4. **Bases:** only `per_quarter` is marked "recurring only" and `total` "one-time only", so per_year and per_month are valid for one-time sales (literal reading). `annualValue(one_time per_month)` is ×12. PATCH rows avoid depending on this.
5. **List order:** "(in order)" appears only on stages and families, but §1.11 says each list is "an ordered frozen array". I graded the listed order for every list; the array must be frozen and each item exactly `{key,label}`.
6. **Notification text:** "*<n> service(s).*" accepted as pluralised ("1 service" / "3 services") or literal.
7. **Route 1:** "`exchangeRate` as in route 4" accepted as route 4's `exchangeRate` value or its whole body (in two rows, one of them while the settings file is malformed).
8. **Item order:** "for each item, in order". Read item by item: item 0's AMOUNT_INVALID answers before item 1's SERVICE_UNKNOWN.
9. **Clearing the rate:** "`rate` set and `asOf` not a real … date". Clearing with a garbage `asOf` gives 200, and a clear's `asOf` audit fact is not graded. A missing `rate` gives RATE_INVALID (absent is not null).
10. **includeLost:** `includeLost=true` is not `1`, so lost opportunities are excluded (as round 1a's `includeArchived=1`).
11. **Firm-wide routes:** "Routes 2 and 4 ignore companyId". A non-admin naming company 2 gets 200. An account with no company on routes 2 and 4 is **not graded**.
12. **Refusal fields:** `{ index }` and `opportunityId` are read as top-level response fields. `clientId` given as a string gives CLIENT_INVALID.
13. **serviceSummary:** "gains id and crm". The `crm` key must be on every item; an absent crm may be summarised as null or `{null,null}`.
14. **Shapes not stated:**
    - `parseExchangeRate`'s value: `scaled` is read from `value.scaled` or the value itself.
    - `templateIdProblems`: graded only as empty vs non-empty.
    - `validateNote` on a blank note: only the refusal is graded, not the code.
    - `validateCrmRecords` and `validateCrmSettings`: `ok` only.
15. **Facts and ordering:**
    - Exact fact sets are graded for create, route 6, route 10 and route 11 (full updates only). Routes 7-9 are graded by inclusion ("facts including recordId and companyId").
    - `recordIds`, `templateIds` and `changed` are compared as sets.
    - A PATCH carrying only an unknown field gives NO_CHANGES.
16. **pipelineTotals input:** each opportunity is passed with both the route fields and the stored `sale`. It sums every opportunity it is given, lost ones included ("sums the annual values of the given opportunities").
17. **Wrapper error text:** the error text of the declared wrapper on routes 10 and 11 is not stated in §1.8. I carried over round 1a §1.9 (`error === CRM_ERRORS.CAPABILITY_DISABLED`, no code).
18. **DELETE while unavailable:** 503 is graded only for a malformed records file (CRM_STORE_UNAVAILABLE). The sequence-unavailable codes are not graded.

## Inconsistent or untestable
- **One boot line vs three kinds:** §1.2 says "exactly one line" but defines three. When one template lacks an id and another pair shares an id, it doesn't say which line prints or whether ids are still assigned. I tested each case alone.
- **Firm-wide routes during a malformed store:** round 1a's gate returns 503 for every `/integrations/crm` request while the records store is malformed. That makes the firm-wide template and rate reads unavailable too. Probably fine, but it needs a decision; not graded.
- **Not observable from outside:**
  - "the mark is raised by N in one sequence write". I graded the mark +N, a failed sequence write giving 500 SAVE_FAILED with nothing written, and the retry starting at h+1.
  - "checked atomic write". Graded only through the two failure paths: a read-only file, and a blocked backups directory.
  - "no `await`" on the id routes. The race rows cover the create only, including a client archived and a template archived while the create waits on Odoo.
- **Partly testable:** "a live rate is never fetched". The proxy trap sees axios calls only, not `fetch`.
- **Untestable:** "excluding VAT".
- **The single-template fixture cannot tell a name lookup from a fallback.** With VAT Return alone, a build that stopped looking up by name and fell back to `projectTemplates[0]` would look identical. I added two decoy-template variants, (b2) and (d2).
- **Finding from (d2), same on the base today:** with a second template ahead of VAT Return, renaming "VAT Return" makes the old delivery path fall back to that other template. Materialising row 4 then creates 9 decoy tasks in the VAT project, marks Jul-Sep "unexpected" and empties `generatedPeriods`. With VAT Return alone, the fallback lands on the renamed template and nothing visible changes (19/19 complete). The rename also creates an Odoo `crm.tag` "VAT Returns".
- **Assumption in the census row:** "declared 80" assumes exactly 7 new declared write routes (73 at round 1a).

## Equivalence harness
**Template:** built by booting the base on a DATA_DIR with no `service-templates.json` and copying the file it wrote: "VAT Return", 6 stages, 19 tasks, stagePhases for 6 stages, builtin true, no id.

**How the monthly job is triggered:** by the startup `setTimeout(runAutomaticMonthlyEngagements("startup trigger"), 5000)`. Its first Odoo call came about 6.3 s after spawn.

**Normalised:** only `engagements.json[*].lastRun` values equal to the run's UTC date (2026-09-21), replaced by `<RUN_DATE>`. Nothing reached the proxy trap.

| Control | Result | What it showed |
|---|---|---|
| Base vs itself | 6/6 pass, exit 0 | Odoo calls per scenario: (a) 169, (b) 169, (c) 25, (d) 27, (b2) 169, (d2) 48 |
| Sabotage 1: `engagementPeriods` reads `eng.durationMonth` instead of `durationMonths` | 0/6, exit 1 | Calls 169 vs 36, 25 vs 6, 27 vs 8, 48 vs 15. On every row `generatedPeriods` went from `["2026-07","2026-08","2026-09"]` to `["2026-07"]`; in (a) also status `"active"` → `"completed"` and `renewalDue: true` added |
| Sabotage 2 (extra): a Settings PUT also sets `recurring: true` | 3/6, exit 1 | (c), (d), (d2) fail on the template file alone (`recurring: base "<absent>" \| fix true`), so the template check can fail on its own |

I didn't use a `BUILTIN_TEMPLATES` task-name sabotage. When `service-templates.json` exists, the server never reads the built-ins, and that is true of the live server as well. The harness would correctly report no difference.

---

## 2. The adversarial review of that draft

I found no row whose `want` is computed from the response it grades. The two rows that grade against the implementation's own vocabulary (line 1467 and `errWord`) are paired with rows that grade the contract text.

The three most serious problems:
1. Two sort clauses cannot fail. In every fixture, store order is the same as id order and name order (defect 1).
2. The control for `TEMPLATE_IN_USE` runs when no opportunity exists at all (defect 2).
3. The equivalence harness has no floor that proves anything ran, and it does not grade the HTTP responses (defect 3).

## Coverage table

| Clause | Covering rows (line in `crm-r1b-matrix.mjs`) |
|---|---|
| §1.1 lists, labels, order, frozen | VOCAB 686-692 |
| §1.1 behaviour keys on the key, not the label | 1068, 1375, 1392, 1400, 1687, 1749 |
| §1.2 id format, `isTemplateId`, `newTemplateId`, `templateIdProblems` | 931-949 |
| §1.2 boot assignment, backup, checked write | T1 1015-1033, T2 1311-1315, F1b 2007-2012 |
| §1.2 failed write or failed backup rolls back | F1 1990-2001, F2 2023-2037 (defect 6) |
| §1.2 the three boot lines | T1/T2, F1/F2, DUP 2053 |
| §1.2 Settings POST/PUT/archive keep the id, body id ignored | 1133-1144 |
| §1.2 DELETE 409 `TEMPLATE_IN_USE` | 1854-1857 (defect 2) |
| §1.2 DELETE 503 while the store is unavailable | 2183 |
| §1.2 `serviceSummary` gains `id` and `crm` | 1052-1055, 1124 |
| §1.2 `recurring` is not the suggested type | 1103, 1119, 1388 |
| §1.2 "ready" | 1117, 1387-1389 (defect 4) |
| §1.2 current name looked up by id; missing template | 1862, 1870, SEED 2137 |
| §1.2 delivery path still finds templates by name | harness only (defect 3) |
| §1.3 opportunity shape (pure) | STORE 780-823 |
| §1.3 stored record | 1451-1453 |
| §1.3 load rule → store malformed | MAL 2167-2192 (control: SEED 2125) |
| §1.3 `crm-settings.json` | 910-918, 1034, 1316, SM 2211-2235. A wrong-shape file at boot is covered only by the pure rows. |
| §1.4 `annualValue`, Dubai default, change later, tag change later | 720-724, 1444, 1476, 1674, 1884 |
| §1.5 `pipelineTotals`, BigInt conversion | 726-763 |
| §1.5 "a live rate is never fetched" | effectively **MISSING** (defect 8) |
| §1.5 display | rendered suite, not this matrix |
| §1.6 steps 2 and 3, 503, step 3 skipped | 1469, 1506-1534 (defect 5) |
| §1.7 notes | 830-839, 1747-1758, 1795-1798 |
| §1.8 gate on every route | 1170, 1324 |
| §1.8 capability declarations, `STAFF_READ_ALLOWED` | 984-996, 1328-1343 (defect 12) |
| §1.8 projection shape | 1440, 1901, `write()` 1607 |
| §1.8 route 1 | 1895-1925, SEED 2129-2145 (defect 1) |
| §1.8 route 2 | 1042-1049, 1117-1121 |
| §1.8 route 3 | 1929-1954 (defect 1) |
| §1.8 route 4 | 1231, 1272, 1319, SM |
| §1.8 route 5 refusals, order, race, `SAVE_FAILED`, success, notification | 1367-1597 |
| §1.8 id routes: shared checks | 1616-1635 |
| §1.8 id routes: "no await, one synchronous section" | **MISSING** (defect 7) |
| §1.8 route 6 | 1639-1681, 1722-1732 (defect 9) |
| §1.8 route 7 and terms | 1686-1741 |
| §1.8 route 8 | 1747-1788 |
| §1.8 route 9 | 1793-1830 (reopen audit facts are not graded) |
| §1.8 route 10 | 1231-1280 |
| §1.8 route 11 | 1061-1126 (defect 14) |
| §1.9 company rule | 1176-1189, 1291-1296, 1618-1629, 1958-1974 |
| §1.9 503 `COMPANY_PAIR_UNCONFIGURED` on routes 1/3/5 | **MISSING** (defect 10) |
| §1.10 page | only `CRM_TABS` pipeline/clients (710). "Other tabs stay unavailable" is **MISSING** (defect 11); the rest belongs to the rendered suite. |
| §1.11 exports | all imported (M phase) |
| "one store write", "one sequence write" | **MISSING** (not observable from outside) |

## Defects

1. **Sort rows cannot fail.** These rows: route 1 sorted by id (1896), SEED sorted (2129, 2132), route 3 "first 20 by name" (1936).
   - Records are appended in id order. `SEED_RECORDS` is already in id order.
   - The lookup entries (1215) are created 01→22, so id order equals name order.
   - An unsorted route 1 passes, and so does a route 3 that sorts by id or caps before sorting.
   - Fix: create the Lookup entries in reverse order (22→1), and put `SEED_RECORDS` out of id order (for example 13, 11, 16, 12, 15, 14, 17).

2. **`TEMPLATE_IN_USE` control is vacuous.** The unreferenced DELETE control (1145) runs in T1, before the first opportunity exists (1287).
   - An implementation that refuses DELETE whenever the store holds any opportunity passes 1145 and 1854-1857.
   - Fix: in T2, after the creates, DELETE a never-referenced template (for example NOCRM) and want `200 gone`.

3. **The equivalence harness (`crm-r1b-live-clients.mjs`).**
   - **Direct answer:** a change to by-id lookup, or a fallback to `projectTemplates[0]`, is caught only by (b2) and (d2). The decoy's task keys differ, so `createTemplateTasks` makes extra `project.task.type` and `project.task` calls. Scenarios (a) and (c) have no decoy.
   - **Call comparison:** exact for `execute_kw` (model, method, args, kwargs, ordered; only object keys are sorted). Two holes:
     - line 239 drops db/uid/password, so a changed database slips through;
     - line 242 records any other service with no args.
   - **Nothing proves the scenarios ran:**
     - the verdict (497-503) ignores `responses`, so a materialize refused identically on both builds, or a route that 500s after the Odoo work, passes;
     - (a) passes if the monthly job made zero calls (368 only writes a note);
     - `mk.st.unknown` is printed, not failed.
   - **The ids are never required:** `compareTemplates` (472-491) accepts a fix file with no id at all, so the equivalence can be measured on a build whose ids never landed. It also strips `crm` wholesale, so a non-null `crm` written by the fix passes.
   - **Paths never exercised:**
     - every call passes `periodLabel`, so the `template.recurring` branch (server `createTemplateTasks`, "Recurring task") never runs;
     - `findMatchingTemplate` and `recordPendingEngagements` never run.
   - I was given no run output for this harness.
   - Fix:
     - add `responses` to `ok`;
     - require base (a) to make at least one `project.milestone` call and base (b) to answer 200 with three complete batches of 19;
     - require a well-formed `id` on every fix template;
     - allow `crm` only when absent or `{null, null}`;
     - fail on `unknown`;
     - add a decoy variant of (a).

4. **"Ready" checked on `suggestedType` alone passes.** No template ever has `suggestedType` set while `family` is null (setCrm 1105-1107; every SEED template has both).
   - Fix: run route 11 `{suggestedType: "recurring"}` on NOCRM, then want `ready=false` and a route-5 `SERVICE_NOT_READY`.

5. **Step 2 fixture (§1.6).** `ENG_ROW.clientName` (1004) equals C.ENG's name (1206), so step 2 matched by client name passes. There is also no engagement row with `clientId: null`, so a check of `e.clientId === client.odooPartnerId` that treats null as a match (every unlinked client existing) passes. Live `recordPendingEngagements` writes `clientId: null`.
   - Fix: give `ENG_ROW` a different `clientName`, and add a row `{clientId: null, clientName: "Harness Projectless Trading"}`. Rows 1512 and 1469 then bite.

6. **The rollback rows cannot tell "roll back the new ids" from "drop every id".** `F_TEMPLATES` (1981) has no preset id.
   - An implementation that hides every template on failure, pre-existing on-disk ids included, passes 1996, 2028 and 2037.
   - Fix: add a template with a preset id and both CRM fields; want route 2 to offer exactly that one.

7. **No race on the id routes or route 10.** There is no concurrent pair.
   - An implementation that awaits between the version check and the write lets two requests with the same version both succeed.
   - Fix: `Promise.all` two PATCHes with the same version (and two route-10 PUTs); want one 200 and one `409 VERSION_CONFLICT`.

8. **"A live rate is never fetched" has no positive control.** The trap (row 2274) sees axios only; Node 24's `fetch` ignores `HTTP_PROXY` unless opted in. Nothing proves the trap sees anything.
   - Fix: set `NODE_USE_ENV_PROXY=1` in `childEnv`, and add a control request that the trap must record.

9. **The resulting-pair rule of route 6 is untested for a type-only change.**
   - An implementation that validates the pair only when both `type` and `basis` are in the body passes.
   - Fix: send PATCH `{version: 1, type: "one_time"}` to O.TAX (recurring, per_quarter); want `400 SALE_INVALID`.

10. **Company pair unconfigured.** No phase boots without the pair, so 503 `COMPANY_PAIR_UNCONFIGURED` on routes 1, 3 and 5, and routes 2 and 4 still answering, are untested.
    - Fix: one short boot without the `UID1723_*` variables.

11. **Other tabs are not asserted unavailable.** The `CRM_TABS` row (710) checks only pipeline and clients, so making Today, Renewals, Engagements or Reports available passes.
    - Fix: want all six `available` flags.

12. **Pipeline-only success is tested only for routes 5 and 6 (1491-1495).**
    - Routes 7-9 declared with both `crmPipeline` and `crmFull` pass: the full-only rows are still refused.
    - Fix: add pipeline-only success rows for routes 7, 8 and 9.

13. **The F1 "route 11 on any id answers 404" row (2001) proves nothing.** `PRESET_ID` is not in F1's fixture, so any route 11 that exists passes.
    - Fix: drop the row, or pair it with defect 6's preset id.

14. **The route 11 audit row (1098) takes `[0]`, not a count.** Two `service` entries per write pass.
    - Fix: want `length === 1`.

15. **Order pairs never tripped together.** Each has a single-check row but no row that trips both:
    - route 8: lost plus a bad reason (want `OPPORTUNITY_LOST`);
    - route 7: `to: won` at won with no term (want `STAGE_UNCHANGED`);
    - route 9: a two-line note on an archived client (want `NOTE_INVALID`);
    - routes 6 and 7: a version conflict on a lost opportunity.

16. **The "nothing written" fingerprint has gaps** (`fp()` 531-532):
    - it ignores `backups/`, so repeated backups on refusal pass;
    - it counts only audit entries in the `crm` and `service` categories;
    - a rewrite with identical bytes looks unchanged.
    - Fix: add the backups count, the total audit count, and the file modification times.

17. **The first race row (1545) does not assert overlap.**
    - Fix: record that `mock.inflight` reached 2.

18. **Platform dependence (Windows only).** The read-only file tricks in F1 and `SAVE_FAILED` rely on a rename over a read-only file failing. On POSIX they turn red falsely; they never pass falsely.

---

## 3. The matrix writer's report after fixing the review

I've made every fix the reviewer and builder asked for, rerun the matrix on the base, and rerun the equivalence controls. Self vs self passes, and both sabotaged copies fail. The worktree still has only the two new untracked files; there is no `.env`, I committed nothing, and I opened nothing outside `D:/crm-r1b-base`.

## Files
- `D:/crm-r1b-base/docs/crm-r1b-matrix.mjs` (2445 lines)
- `D:/crm-r1b-base/docs/crm-r1b-live-clients.mjs` (568 lines)
- Run outputs are in `<S>` = `<local scratch path>`: `base-run.txt`, `base-rows.json`, `live-self.txt`, `live-requireids.txt`, `live-sabotaged.txt`, `live-sabotaged2.txt`, each with a `.json`.

## Commands (Git Bash, cwd `D:/crm-r1b-base`)
1. `CRM_APP=D:/crm-r1b-base CRM_TMP=<S> CRM_OUT=<S>/base-rows.json node docs/crm-r1b-matrix.mjs > <S>/base-run.txt` → exit 1
2. `CRM_BASE_APP=D:/crm-r1b-base CRM_FIX_APP=D:/crm-r1b-base CRM_TMP=<S> … node docs/crm-r1b-live-clients.mjs` → exit 0, **7/7 pass**
3. The same with `CRM_REQUIRE_IDS=1` (a new control) → exit 1, 0/7. Every scenario fails **only** on "the fix carries NO id". Calls, engagements and HTTP answers are identical.
4. Sabotaged copy:
   - `node <S>/make-sabotaged.cjs` makes the copy (`engagementPeriods` reads `eng.durationMonth`).
   - PowerShell `New-Item -ItemType Junction … -Target D:\crm-r1b-base\node_modules`.
   - `CRM_REQUIRE_IDS=0 CRM_FIX_APP=<S>/sabotaged-app …` → exit 1, 0/7. Calls 169 vs 36, `generatedPeriods` shrinks to `["2026-07"]`, and in (a)/(a2) also `status → "completed"` and `renewalDue: true`. The base premise holds in every scenario.
5. `node <S>/sabotage2.cjs` swaps in the second sabotage (a Settings save sets `recurring: true`), same run → exit 1, 4/7. (c), (d) and (d2) fail on `recurring: base "<absent>" | fix true` alone.
6. Cleanup: checked `LinkType=Junction`, then `[System.IO.Directory]::Delete(junction, $false)` (non-recursive), checked no links remained, then `Remove-Item -Recurse` on the copy. The base's own `node_modules` junction is intact.

## Matrix at base: 918 rows, 97 pass, 821 fail (exit 1)

| Class | At base | Class | At base | Class | At base |
|---|---|---|---|---|---|
| VOCAB | 0/26 | MONEY | 0/27 | STORE | 30/42 |
| NOTE | 0/12 | TERM | 0/45 | SALE | 0/17 |
| STAGE | 0/46 | RATE | 0/70 | SETTINGS-STORE | 0/27 |
| DAYS | 0/7 | TEMPLATE-ID | 9/60 | Q87 | 7/7 |
| CENSUS | 2/14 | ODOO | 4/5 | BOOT | 6/6 |
| SERVICES | 0/11 | TEMPLATE-CRM | 0/38 | ORDER | 0/67 |
| AUDIT | 0/24 | GATE | 18/30 | COMPANY | 0/54 |
| SETUP | 2/2 | RACE | 0/10 | CREATE | 0/55 |
| NOTIFY | 0/6 | SWITCH | 0/22 | SHAPE | 0/5 |
| EXISTING | 0/14 | IDROUTE | 0/36 | PATCH | 0/39 |
| LOST | 0/26 | REOPEN | 0/17 | READ | 0/30 |
| MALFORMED | 18/18 | LABELS | 1/3 | | |

## Rows that pass at base (97; each carries its reason in the output)
- **STORE (30):** every "refused" case of `validateCrmRecords`, now including one-time per_month. Round 1a's validator rejects every opportunity record (unknown kind). The "ok" controls fail at base, and each refused case differs from a control by one defect.
- **Q87 (7):** already true at round 1a; kept as controls.
- **MALFORMED (18):** the base treats any opportunity store as malformed. The SEED `store=ready` row is the control that fails at base.
- **GATE (18):**
  - Routes 5-11 refused by the rollout gate or for holding no CRM key: round 1a's gate answers every `/integrations/crm` path, whether the route exists or not.
  - The 401 and `CLIENT_FORBIDDEN` rows are existing layers.
- **TEMPLATE-ID (9):** the base never writes the template file, never gives an id, and never changes the Settings routes.
  - Preset id kept; nothing else changed; second boot writes nothing; F1, F2 and DUP files unchanged.
  - F2: after a later Settings save, only the preset id is on disk. The base keeps that id as plain data.
  - Deleting an unreferenced template still works, and POSTing a duplicate name is still 409.
- **BOOT (6), SETUP (2), CENSUS (2), LABELS (1):** round 1a controls and run health.
- **ODOO (4):**
  - The new proxy-trap positive control, which checks the harness environment, not the app.
  - Only `crm.tag` Odoo writes.
  - No domain the mock couldn't evaluate.
  - No server request left loopback.

## Where I departed from the brief
- **Requiring ids on every fix template would make self vs self fail.** The base carries no ids, so the requirement contradicts "self vs self must pass". I made it a mode:
  - `CRM_REQUIRE_IDS=1` or `0` forces it on or off.
  - The default is on when the two app roots differ, so a base-vs-fix run requires ids.
  - The sabotage controls ran with `0`, so their failure comes from the sabotage alone.
  - Control 3 above shows the requirement fails a build without ids.
- **Defect 13 moved to F2.** In F1 the template file is read-only, so a route-11 write can't succeed there. F2 now has the pair: an unknown id gives 404, and the preset id gives 200.
- **Defect 1, route 1 in T2.** That store is written in creation order, which is id order, so the T2 sort row still can't fail; its note says so. The SEED records are now written out of id order (16, 2, 12, 15, 1, 13, 11, 17, 14), and that is the discriminating row. The 22 lookup clients are made from 22 down to 1.
- **Defect 3, "three complete batches of 19".** I compute the due periods with the server's own local-month rule, so the check still holds after September.
- **Defect 8.** No server path fetches an external URL on demand. The positive control therefore spawns node with the server's exact environment: fetch shows up in the trap as CONNECT, axios as GET. The run-wide row ignores the probe host.
- **Defect 10: one row added.** A company-1 account still reads its company with no pair configured (200). My reading of round 1a §1.4 is that the pair governs only the Administrator's choice.
- **The rows removed** (by clarification B, per the brief): the one-time per_month `annualValue` row, since that input is now invalid.
- **Two things beyond the list:**
  - `own()` now also covers the other reads that hid null. These include route 10's response body, file and audit facts; route 4's first read; route 2's crm items and route 11's stored crm; the SEED missing-template fields; and the O.BOOK route-1 row. Where both sides can be absent, only `J()`'s undefined→null remains, and the exact-keys rows cover those.
  - The U+2028, U+2029 and U+200B test characters had been stored as literal invisible characters in the source. They are now `\u` escapes.

## Everything else, as asked
- **Builder's edits:** (A) `own()` on the six named rows; (B) one-time per_year and per_month now refused SALE_INVALID in SALE, STORE and a route-6 row.
- **New rows per defect:**
  - 2: deleting a never-referenced template while at least 20 opportunities exist → 200 gone.
  - 4: a suggestedType with no family is never ready, and route 5 refuses it SERVICE_NOT_READY.
  - 5: a delivery row carrying an unlinked client's exact name, and a delivery row with `clientId: null`, both leave the client new; the engagement row for 7011 carries a different name.
  - 6: a preset-id template survives both rollbacks and is the only one route 2 offers.
  - 7: races on route 6, route 7 and route 10.
  - 9: PATCH `{type:"one_time"}` alone refused, on per_quarter and on per_month.
  - 11: all six CRM_TABS flags.
  - 12: pipeline-only succeeds on routes 7, 8 and 9.
  - 14: exactly one `service` audit entry per route-11 write.
  - 15: the order pairs you listed.
  - 16: the fingerprint adds mtimes, the total ledger count and the backup count, and `refuse()` signs in before its first snapshot.
  - 17: the create race row checks that 2 requests were in flight at once.
  - 18: the Windows dependence is stated in the header.
- **Equivalence harness:** base-premise checks; HTTP answers in the verdict; an unevaluable domain fails; `db`/`uid` kept in call records; args kept for other services; `crm` only absent or `{null,null}`; new (a2) decoy variant.

---

## 4. The matrix writer's report on the five post-build clarifications (22 Sep)

I've added rows for all five clarifications. Four are testable here. The fifth, atomic template writes, can't be tested through a read-only file on Windows, but it can on the success path, so I test it there. I reran the matrix on the base: **942 rows, 100 pass, 842 fail (exit 1)**. That's 24 new rows plus one changed; of the new ones, 21 fail at base and 3 pass, each with a stated reason. Only `D:/crm-r1b-base/docs/crm-r1b-matrix.mjs` changed (2657 lines, still untracked). There's no `.env`, nothing was committed, and nothing outside `D:/crm-r1b-base` was opened.

**Command:** `CRM_APP=D:/crm-r1b-base CRM_TMP=<S> CRM_OUT=<S>/base-rows.json node docs/crm-r1b-matrix.mjs > <S>/base-run.txt` (`<S>` is the scratch `r1b-harness` folder).

## (1) The stored handler is re-checked at notification time: new phase HANDLER (rollout all, `se` creates)
Three clients are saved through round 1a's route with eligible handlers. The Administrator then moves handler 6 to company 2 (`PUT /integrations/odoo/accounts/6 {companyId:2}`) and removes both CRM capabilities from handler 12 (`capabilityOverrides.deny`). Two more clients are written as data: one whose handler is an invited (inactive) account, one whose handler is a client-portal account.

| Row | Base |
|---|---|
| SETUP: 3 clients made, move 200, capabilities removed 200 | PASS (round 1a's client route and the existing account route) |
| Handler moved to company 2 → 201, on disk, 0 notifications to 6, +0 CRM rows | FAIL (404) |
| Handler is an invited account (not active) → same | FAIL |
| Handler lost every CRM capability → same | FAIL |
| Handler is a client-portal account → same | FAIL |
| Control: eligible handler 3 **is** notified, key `crm:batch:<batch>:handler:3` | FAIL |

## (2) Duplicates share the assignment line
- **The existing DUP row changed.** It now expects the first form with the duplicate note appended: `<n> with ids, 0 assigned now; duplicate id(s) X on 2 templates — …`. Base: FAIL.
- **DUP2** (A and B share an id, C has none):
  - exactly one line, "1 assigned now", naming the duplicated id: FAIL at base
  - on disk, C has a fresh well-formed id, A and B keep theirs, and the backup exists: FAIL at base
  - route 2 offers only C: FAIL at base
- **DUP3** (two different ids duplicated, nothing missing):
  - one line naming both ids: FAIL at base
  - nothing written, and route 2 offers none of the four: FAIL at base

The duplicate items are compared as a sorted set, because their order isn't stated. `<n>` is not graded in these rows: it could count templates with ids before or after assignment, all of them or only unique ones. The other boot-line rows cover `n`.

## (3) Totals in BigInt, exact strings above MAX_SAFE_INTEGER (pure `pipelineTotals`)
All three fail at base because the module is absent:
- 9 × AED 10,000,000,000 a month plus AED 5,006 a year, at rate 9999.9999: `converted` and `total` must be the string `"10799999942059999"`. I checked this value independently with BigInt (remainder 4994 rounds down).
- A small case still returns Numbers.
- An EGP-only sum past 2^53 (75,060 × 120,000,000,000 + 1) must be `"9007200000000001"`; a plain Number sum gives …000.

## (4) Only a `crm` entry naming `facts.recordId` counts as evidence of records
- **SEQ-ledger** (my addition): a ledger entry for a rate write, which has no recordId, and no records or sequence file. Wants `store=ready … highWater=0`. **FAIL at base**, because round 1a counts any `crm` entry. So this row discriminates even at base.
- **SEQ-rate** (your row): set the rate, delete `crm-sequence.json`, reboot, expect ready at 0. The row also checks its own setup (rate 200, 1 crm entry, 0 with recordId, 0 records), so it can't pass vacuously. FAIL at base.
- **SEQ-client** (control): a real client is created, then the records file is emptied and the sequence deleted, so the ledger's recordId is the only evidence left. Expects `CRM_SEQUENCE_UNAVAILABLE`. PASS at base, which is legitimate: this part of round 1a's rule is unchanged.

## (5) Atomic writes of `service-templates.json`
- **The read-only-file row can't tell an atomic write from a direct one on this host.** Windows refuses to open a read-only file for writing, so even a direct write can't truncate it (I checked this first).
  - I added the row anyway (**ROTPL**: a non-2xx answer or the file byte-identical, never partial). It passes at base, and its note says it doesn't discriminate.
  - On base it answered **200 while writing nothing**: the success is reported, but the file never changed.
  - If you want the Settings route itself to answer non-2xx when the save fails, the contract needs to say so; I didn't grade that.
- **Atomicity is observable on successful writes.** I measured that a temp-file write renamed over the target gives the file a new id, while an in-place rewrite keeps the old one. So 7 new rows grade "replaced (new file id)" after:
  - the T1 boot's writes;
  - Settings POST, PUT (rename), PATCH archive and DELETE;
  - route 11;
  - route 10's `crm-settings.json` (contract: "atomic").

  All fail at base, which rewrites in place (for example "200 rewritten in place (same file id)"). This file-id check assumes NTFS file-id behaviour and is Windows-specific, like the read-only tricks.

**Per class at base:** VOCAB 0/26, MONEY 0/30, STORE 30/42, NOTE 0/12, TERM 0/45, SALE 0/17, STAGE 0/46, RATE 0/70, SETTINGS-STORE 0/27, DAYS 0/7, TEMPLATE-ID 10/71, Q87 7/7, CENSUS 2/14, ODOO 4/5, BOOT 6/6, SERVICES 0/11, TEMPLATE-CRM 0/39, ORDER 0/67, AUDIT 0/24, GATE 18/30, COMPANY 0/54, SETUP 3/3, RACE 0/10, CREATE 0/55, NOTIFY 0/11, SWITCH 0/22, SHAPE 0/5, EXISTING 0/14, IDROUTE 0/36, PATCH 0/39, LOST 0/26, REOPEN 0/17, READ 0/30, MALFORMED 18/18, SEQUENCE 1/3, LABELS 1/3.

The 100 base passes are the 97 from the last round, all with their stated reasons, plus the three above: HANDLER setup, the SEQ-client control and ROTPL.
