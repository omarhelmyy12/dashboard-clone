# First CRM handover: supervised session runbook (revision 3)

**Status.** This is a plan. Nothing in it runs until the operator approves this runbook and gives each go. There are two go points.
- **Go 1: the read-only check.** It writes no Odoo business record and no store in `DATA_DIR`. It does make three incidental writes:
  - the tool copies on the host (T2);
  - the Administrator's session file when they sign in (server/index.js:2582-2610);
  - Odoo may record a login when the tools authenticate. That is Odoo behaviour, and it cannot be verified from the repo.
- **Go 2: the session.** It writes to production Odoo (`kozmandb`) and to the dashboard's stores, only through the app and the two tools. It ends with Odoo writes switched off again, unless the operator says to keep them on.

**When.** On the deployed role-split build 2a72930, with the split applied, before round 7 deploys and before `CRM_ROLLOUT=all`. While `CRM_ROLLOUT` is unset:
- the CRM admits only the exact Administrator (server/index.js:68, :13702-13704, :13731-13733);
- every CRM notification is suppressed: Client Handler (:13711-13712), new opportunity (:14038-14039), handover queued (server/crm-engagements.mjs:105-106) and the Project Manager's notice (server/crm-handover-run.mjs:394-401).

**Stop and re-plan** if round 7 or `CRM_ROLLOUT=all` is live, or the role split is not applied, when Go 2 is given.

**The role split changes nothing the session uses.** Its apply only adds each account's `positionKey` and disables the dormant, company-less legacy account (server/role-split.mjs:209-221), and it checks that every account resolves exactly the capabilities it had before (:225-236). The Project Manager pool is still an explicit `staff_oversight` template, which the apply does not touch (server/crm-core.mjs:1150-1156).

**This copy.** Committed in round 7 (R7-U9) from the approved revision 2. It differs only where the built tools differ: the Tools section states their output and exit codes, L2 names the cleanup's exit 4, and L3 passes the cleanup plan to `after-removal` and spells out the `stores` command.

**Revision 3** (round 7 rebased onto the role split, 24 Sep): re-checked against 2a72930, where the session now runs. Changed: When, R1 (the deployed build), R2 and S4 (the split's journal line), R3 (account 16 after the split), where the tools come from, the rollback note, and every `server/index.js` and `src/App.jsx` line reference (each re-read at 2a72930). The steps are unchanged.

**Who.**
- The operator runs the host commands, or the builder does on the operator's go.
- The Administrator account does every step in the app.
- The Project Manager is a PM-pool account in company Kozman (Tax Supervisor or Tax Manager), recorded by account id only.
- An Odoo administrator is needed only for the Odoo backups and the L2 fallback.
- Every time is UTC (`date -u`). Never trust the machine's local clock label.

**Never:**
- edit a `DATA_DIR` store while the server runs;
- restore the session's `DATA_DIR` copy after S3 (see Rollback);
- delete anything in Odoo by name. Delete only by the ids this session recorded;
- delete the test contact Q. On every path it is archived, never deleted;
- press Start handover or Retry on any row but the test row while writes are on;
- delete anything in Odoo without a confirmed Odoo backup (OB1 and OB2).

## Names (unique, clearly test)

| What | Name |
|---|---|
| Test token (client, stage, tasks) | `ZZTESTCRM01` |
| Service template | `ZZQXJKW` |
| Its one stage | `ZZTESTCRM01 Stage` |
| Its two tasks | `ZZTESTCRM01 task one`, `ZZTESTCRM01 task two` (Requires: Message) |
| CRM client, and the Odoo contact the handover creates | `ZZTESTCRM01 Test Client DO NOT USE` |
| Odoo project the handover creates | `ZZTESTCRM01 Test Client DO NOT USE — ZZQXJKW` (format: server/index.js:12664-12665) |
| `crm.tag` the template save creates on 2a72930 (every build before round 7) | `ZZQXJKW` (server/index.js:7640). It is removed at B3a. |

**Why these choices:**
- **An opaque template name.** Until round 7 deploys, the old CRM matches a lead's tag to a template by exact name, or by containment in either direction, across every template, archived ones included (server/index.js:2415-2421). Archiving only sets a flag (:7744), and a linked template cannot be deleted (:7759-7761).
  - A Won move records a pending engagement with a numeric `leadId` (:2465-2505). Onboarded or One Time then creates the project (:2507-2521, :2545-2549). A typed tag name creates a `crm.tag` (:2423-2436).
  - "zzqxjkw" contains no plausible tag. R5 confirms that no existing tag is contained in it.
  - The project stays clearly named through the client name.
- **One-time.** The monthly job skips one-time rows (server/index.js:12859), and a one-time row gets no milestones (:12495-12496). Mark complete closes it (server/crm-core.mjs:829-842).
- **Sign, not Start work.** Mark complete needs an active engagement.
- **The client token.** The partner scan searches by the key's longest token (server/crm-core.mjs:141-145), which here is `ZZTESTCRM01`. More than 50 matches would stop the attempt (server/crm-handover-run.mjs:168-169).
- **No stage phases.** A unique stage name with no phase leaves the seven VAT clients' portal visibility unchanged (server/index.js:1654-1673).
- **The template is appended.** VAT Return stays first (server/index.js:2409-2413, :7638).

## Tools

The tools come from a pushed commit of round 7's branch (`t1/new-crm-r7-on-2a72930`): round 7 merges only after the split is deployed and applied, so the session may come first. T2 pins that commit. Their spec is in `handoverTools`. They must have passed `docs/crm-handover-tools-matrix.mjs` against a loopback mock in round 7's sweep at that commit.
- `crm-handover-check.mjs` is read-only.
- `crm-handover-cleanup.mjs` is a dry run unless it is given its plan-bound token.
- Output: the check prints one `PASS`, `FAIL` or `INFO` line per row (the `stores` mode one `STORE <key>: <value>` line per fact) and a closing `RESULT` line; the cleanup prints its candidates, the numbered plan, what it leaves and why, what it only reports, and `TOKEN KZCRM-REMOVE-<12 hex>`.
- Exit codes: 0 ok; 1 a `FAIL` row (check) or a failed apply step (cleanup); 2 refused before any change; 3 the credential guard fired; 4 a contact left for the operator (cleanup).
- Both are proved by `docs/crm-handover-tools-matrix.mjs` against a loopback mock; see `tools/live/README.md` for the run rules.

**T1.** On the host, `node --version` must be 20.6 or later. **Stop** otherwise. Never `source` the `.env`.

**T2.** Copy both files to `TOOLS=/home/ubuntu/kozman-tools/<short-sha>`. Their `sha256sum` must equal the repo's at that sha.

**T3. How the tools read Odoo settings.** They use the app's settings rules:
- URL: `ODOO_URL`, else the app's fallback (server/index.js:3309-3314).
- Secret: `ODOO_PASSWORD` or `ODOO_API_KEY` (:3317-3319).
- `ODOO_DB` is required and must equal `--expect-db`.

They print the effective host and db, and which setting names were present; never a value, a person's name or an email.

## Go 1: the read-only check

**R1. Tree.**
- `cat /home/ubuntu/kozman-dashboard/DEPLOYED_SHA` must name 2a72930 (the role split). **Stop** if it names a round-7 build.
- `ssh <host> 'bash -s -- <short-sha>' < docs/deploy-boot-guard.sh` must print `BOOT GUARD: PASS`.
- **Stop** otherwise.

**R2. Configuration, names only.**
- `systemctl show kozman-dashboard -p WorkingDirectory -p EnvironmentFiles -p ExecStart`.
- `systemctl show kozman-dashboard -p Environment --value | tr ' ' '\n' | grep -c .` gives 0: the unit sets no
  variable (a count, never a name or value). The earlier form without `--value` printed the first variable's name as
  `Environment` (docs/switch-over-runbook.md, revision 4).
- Record `ENV_FILE` (DOTENV_CONFIG_PATH, else `<WorkingDirectory>/.env`: server/index.js:54) and `DATA_DIR`.
- The unit sets no `CRM_*`, no `ODOO_*` and no `DOTENV_CONFIG_PATH`.
- `grep -c '^CRM_' "$ENV_FILE"` gives 0.
- Record the automatic monthly setting as `AUTO_MONTHLY_BEFORE` (`true` or `false`), exactly as docs/deploy-runbook.md
  "Record the setting before you change anything" says. The session never changes it: every restart below keeps it
  (`--expect=<AUTO_MONTHLY_BEFORE>`). Anything but one exact `true` or `false` line: **stop** and ask.
- `grep -oE '^(ODOO_URL|ODOO_DB|ODOO_USERNAME|ODOO_PASSWORD|ODOO_API_KEY)=' "$ENV_FILE" | cut -d= -f1` records which names are present. `ODOO_DB` and `ODOO_USERNAME` must be present, and one of the two secrets.
- The journal since `ActiveEnterTimestamp` shows:
  - `[crm] rollout=admin ...`
  - `[crm] store=ready ...`
  - `[crm] handover Odoo writes=off (CRM_HANDOVER_ODOO_WRITES is not exactly "on")`
  - `[monthly-engagements] configuration: ...; state=disabled` when `AUTO_MONTHLY_BEFORE` is `false`, `state=enabled`
    when it is `true`
  - the `[odoo-write-gate] database=kozmandb ... PERMITTED` line
  - the `[scheduler] Daily overdue scan scheduled for <ISO>` line (server/index.js:11798); record that time;
  - no store-unavailable line;
  - `[role-split] applied: <n> position row(s); ...`, and no `[role-split] NOT APPLIED`, `REFUSED` or `FAILED` line. Record the count of accounts naming a row that does not exist.
- **Stop** on a unit-level `CRM_*` or `ODOO_*` value, on a missing Odoo setting name, on an unavailable store, or if the split is not applied.

**R3. Stores, read-only, with no credentials:**
`node $TOOLS/crm-handover-check.mjs stores --data-dir "$DATA_DIR" --model /home/ubuntu/kozman-dashboard/shared/company-role-model.mjs --dormant-id 16 --test-token ZZTESTCRM01 --test-service ZZQXJKW`

Expect:
- Rows 4-10 have `leadId: null`, status active and no `origin`.
- No row has a numeric `leadId`, no row has `origin: crm`, and no row names `ZZQXJKW`.
- The recovery ledger is `[]`.
- `service-templates.json` has VAT Return at index 0, and no name containing either token.
- Any unfinished handover is listed. **Never touch those rows.**
- The enabled automation rule ids are listed.

Record, for round 7's preconditions (the `STORE` keys in brackets):
- the `crm-workflows.json` facts (`crmWorkflows...`);
- the roles rows naming retired keys (`roles.listingRetiredPages`, `roles.listingRetiredActions`);
- the account ids naming a retired capability (`accounts.namingRetiredCapability`);
- the account ids that resolve `viewCrm`, `viewActivity` or `viewLostClients` but neither `crmPipeline` nor `crmHandover` (`accounts.oldCrmWithoutNewKeys`);
- account 16's status, roleKey and company (`account.16`). Since the split's apply it should read `status=disabled` (Q46).

**Stop** if the seven are not as described.

**R4. In the app, as the Administrator:** CRM, company Kozman, then Workload.
- The pool must not be empty, and there must be no note that the integration user cannot see the company (Q83 for Kozman).
- Choose a Project Manager shown linked and in the company, and record the account id.
- **Stop** if nobody qualifies.

**R5. Odoo, read-only:**
`node --env-file="$ENV_FILE" $TOOLS/crm-handover-check.mjs before --expect-db kozmandb --company kozman --data-dir "$DATA_DIR" --pm-account <id> --test-token ZZTESTCRM01 --template-name ZZQXJKW --client-name "ZZTESTCRM01 Test Client DO NOT USE" --stage-name "ZZTESTCRM01 Stage"`

It reports:
- the Odoo version and the integration uid;
- the effective host and db, which must match the R2 gate line;
- whether the integration user's `company_ids` hold the host's Kozman and Benchmark company ids (Benchmark is for information);
- a `fields_get` comparison for the models the handover writes against the mock's types (docs/crm-r4-matrix.mjs:231-242);
- the `[[KZCRM|` counts in `res.partner.comment` and `project.project.description`, archived included. Expect 0 and 0;
- whether the test names are free;
- every `crm.tag` whose lower-case name is contained in `zzqxjkw` or contains it. Expect none;
- the PM's Odoo user, by login `=ilike` the account's email, which is never printed. Expect exactly one active, non-share user with Kozman;
- for each stage of the seven VAT projects, how many projects it is linked to;
- the `crm.lead` and `crm.tag` counts (Q2).

**Stop** if:
- authentication fails;
- a marker exists;
- a name is taken;
- any tag collides by containment;
- the PM's user is not exactly one;
- the integration user lacks Kozman;
- a field the handover writes is missing.

**R6.** Report R1-R5 to the operator, with ids and counts only.
- Q83 is answered by the read.
- Whether markers survive, whether `like` finds them, and whether a create that sets the company is accepted are answered by C1 (docs/branches/t1-new-crm-r4.md:45-49).
- **Wait for Go 2.**

## Go 2: the session

### Before (writes still off)

**B1. Plan the window.**
- Pick a quiet window of about two hours, with two restarts of a few seconds each. It must end before the daily scan time recorded in R2: the scan pushes digests, and any enabled automation would count the two test tasks (server/index.js:11788-11800, :11890-11925).
- Tell the chosen PM (by position) that they will briefly own a test project.
- Tell the old-CRM users not to pick the service `ZZQXJKW` or the tag of the same name. Between B3 and H3 the old service picker lists it (src/components/views/CrmView.jsx:61).
- Make sure nobody else uses the Administrator account.

**B2. Backups.**
- `RB=/home/ubuntu/kozman-rollback/$(date -u +%Y%m%dT%H%MZ)-crm-handover-test`
- `mkdir -p "$RB"; cp -a "$DATA_DIR" "$RB/data"`
- `node /home/ubuntu/kozman-dashboard/docs/deploy-store-readback.mjs compare "$DATA_DIR" "$RB/data"` must report every store identical.
- `cp -p "$ENV_FILE" "$RB/env.before"; chmod 600 "$RB/env.before"`
- **OB1.** The operator takes or confirms a backup of the Odoo database `kozmandb` (the Odoo database manager, or `pg_dump` on the Odoo host), and records its UTC time. The repo has no procedure for this (docs/deploy-runbook.md covers only stores, :36, :72).
- `T0=$(date -u +%FT%TZ)`
- **Stop** if any backup, OB1 included, cannot be confirmed.

**B3. Create the template.** Settings, then Services & checklists: create `ZZQXJKW` with its one stage and two tasks.
- The audit entry must read `created service "ZZQXJKW" with 1 stage(s)`, with no client-visibility tail (server/index.js:7644-7646).
- The save also creates one production `crm.tag` (:7640). The app never shows its id (:7647).
- **Stop** on any error.

**B3a. Remove that tag now.**
1. `node --env-file="$ENV_FILE" $TOOLS/crm-handover-check.mjs tag --expect-db kozmandb --template-name ZZQXJKW --since "$T0"` must show exactly one tag, created by the integration user since T0 and used by no lead. Record its id as TAG.
2. Run the dry run `node --env-file="$ENV_FILE" $TOOLS/crm-handover-cleanup.mjs --tag-only --expect-db kozmandb --data-dir "$DATA_DIR" --template-name ZZQXJKW --since "$T0" --plan-out "$RB/tag-plan.json"`. The plan must be exactly `crm.tag.unlink([TAG])`.
3. Run the same command with `--apply --confirm <token>`.
4. Run the `tag` check again. It must find none.

If the integration user may not unlink tags, an Odoo administrator deletes TAG by id after reading its name.

**B4. Offer the template.** Settings, then CRM: set family Other and suggested type One-time, then Save. The row must show Offered (server/index.js:14368-14388, :13923-13943).

**B5. Create the client.** CRM (Kozman), then Clients, then New client with the test name.
- The Client Handler can be any account offered; record the id. Nobody is notified (:13711-13712).
- Do not link an Odoo contact.
- **Stop** on NEAR_MATCH or ODOO_CLIENT_EXISTS.

**B6. Create the deal.** Pipeline, then New lead.
- Enter the test client and `ZZQXJKW`, one-time, 1 LE, any source.
- Move it to Won with end date = today (UTC) + 14 days, then Sign.
- Record the ids of C, O and E.

**B7. Assign the Project Manager.** Handover tab, the test row, then Assign Project Manager.
- Choose the R4 person, then Create in Odoo, then Save.
- Expect "Saved. Start the handover once Odoo writes are on." No Odoo call is made (server/crm-handover.mjs:260-269).
- **Stop** on TEMPLATE_MISSING, TERM_INVALID or PM_NOT_ELIGIBLE, fix the cause, and repeat.

### Switch Odoo writes on

**S1.** No row may be In progress.
- `tail -c1 "$ENV_FILE" | od -c` must end in `\n`.
- `printf 'CRM_HANDOVER_ODOO_WRITES=on\n' >> "$ENV_FILE"`
- Then check:
  - `grep -c '^CRM_HANDOVER_ODOO_WRITES' "$ENV_FILE"` gives 1;
  - `grep -cx 'CRM_HANDOVER_ODOO_WRITES=on' "$ENV_FILE"` gives 1;
  - `diff "$RB/env.before" "$ENV_FILE"` shows that one line only.
- The value must be exact (server/index.js:75-78).

**S2.** Run `node /home/ubuntu/kozman-dashboard/docs/deploy-auto-monthly-preflight.mjs "$ENV_FILE" --expect=<AUTO_MONTHLY_BEFORE>`
(a restart that does not change the tree keeps the recorded monthly state). It must print `AUTO MONTHLY PREFLIGHT: PASS`. **Stop** otherwise, and restore with `cp "$RB/env.before" "$ENV_FILE"`.

**S3.** `sudo systemctl restart kozman-dashboard`.

**S4.** The journal must show:
- exactly one `[crm] handover Odoo writes=on`;
- no `is not exactly "on"` warning;
- `[crm] rollout=admin ...` and `[crm] store=ready ...`;
- `[role-split] applied: ...`;
- the monthly job in its recorded state (`state=disabled` or `state=enabled`, as `AUTO_MONTHLY_BEFORE`).

Then the boot guard must PASS (docs/deploy-boot-guard.sh:99-116).
- **Stop** if writes still read off: restore `env.before`, restart, and find the cause.
- **Stop** if the guard fails: restore `env.before` and restart. If it still fails, roll back per docs/deploy-runbook.md.

**S5.** The Handover tab no longer shows the writes-off banner, and the test row offers Start handover.

### The handover

**H1.** Press Start handover on the test row and confirm. Expect "Handover started..." (202: server/crm-handover.mjs:271-293).

**H2.** Watch `sudo journalctl -u kozman-dashboard -f | grep '\[crm\]'`.
- **Success.** The row reads "Project created in Odoo with 2 tasks." Record P, Q and D.
- **Refused before any write:** ODOO_COMPANY_NOT_VISIBLE, PM_NOT_LINKED, PM_WRONG_COMPANY, PARTNER_EXISTS, PARTNER_NEAR_MATCH, EXISTING_PROJECT, WRITE_GATE, RECOVERY_UNAVAILABLE or TEMPLATE_* (server/crm-handover-run.mjs:111-185). Nothing is in Odoo. Go to O1, then L1, then report.
- **Failed after a write.** Record the ids first.
  - For ODOO_UNAVAILABLE, TASKS_INCOMPLETE, STAGE_UNAVAILABLE or ODOO_WRITE_FAILED: only on the operator's word, retry, up to three attempts in all. A retry adopts by marker and never duplicates. Stop when the row reads created or already_existed, then continue at H3.
  - After three attempts, or for PROJECT_MISMATCH, PROJECT_OTHER_PM, *_MARKER_AMBIGUOUS, PARTNER_ARCHIVED, PARTNER_MISMATCH, PARTNER_ALREADY_LINKED or DELIVERY_ID_TAKEN: no retry. E stays failed. Go to O1, C1 `--partial`, OB2, L2, L3, then L1. Record E's id as a known leftover.
- **The scope gate blocked a write.** A `[crm] refused an Odoo <model>.<method> handover call` line (server/crm-core.mjs:1376-1423) means this. Treat it as not retry-safe (above).
- **Still In progress after 10 minutes.** O1's restart is how the attempt is stopped. The row then shows interrupted (server/crm-core.mjs:1234-1241). Continue with C1 `--partial`, OB2, L2 `--interrupted`, L3 and L1. E stays active and is listed, because completion refuses a stored in-progress handover (server/crm-core.mjs:839).

**H3.** Once the row reads created (or already_existed), archive the template in Settings, then Services & checklists (PATCH .../services/:name/archive, server/index.js:7720-7747). Never archive it before the handover has delivered: before a delivery row exists, an archived template refuses the handover (server/crm-handover.mjs:296-300).

### Check what it created (read-only)

**If `AUTO_MONTHLY_BEFORE` is `true`:** the monthly job's start-up run (5 s after S3 and after O2) may stamp `lastRun`
and `generatedPeriods` on rows 4-10. C1's "rows 4-10 canonical-equal" row then differs by those two keys only;
compare the rest by hand, and read the journal's `[monthly-engagements]` lines for what the run did. Any other
difference stops the session as before.

**C1.** Run:
`node --env-file="$ENV_FILE" $TOOLS/crm-handover-check.mjs after --expect-db kozmandb --data-dir "$DATA_DIR" --backup-dir "$RB/data" --engagement E --test-token ZZTESTCRM01 --template-name ZZQXJKW --since "$T0"`

On a failure path, add `--partial`: it lists what exists by recorded id and by marker, and checks identity only.

| Check | Expected |
|---|---|
| Engagement E | active, one-time; handover `created`; `odooProjectId` P, `odooPartnerId` Q, `deliveryEngagementId` D; intent null; tasks created = expected = 2; `skippedAssignees` []; notified `suppressed` |
| Client C | `odooPartnerId` Q |
| Delivery row D | `origin` crm; `crmEngagementId` E; `clientId` Q; `companyId` Kozman; `managerId` = the PM's uid; `projectManagerAccountId` = the PM's account; `one_time`; `active`; `projectId` P; `projectMarker` `[[KZCRM|eng:E|delivery:D]]`; `startDate` and `endDate` as agreed; no `leadId` key (server/crm-core.mjs:1331-1345) |
| Rows 4-10 | canonical-equal to `$RB/data/engagements.json` |
| Stores | `engagement-sequence.json` highWater D; recovery ledger `[]`; no stage-phase pin for P. Files changed since B2 are only `crm-records.json`, `crm-sequence.json`, `engagements.json`, `engagement-sequence.json`, `service-templates.json` and `audit-log.json`; any other is listed. |
| Audit | the `crm` entries for C, O, E and D, and the two service entries |
| Project P | the name in the table; Kozman; `partner_id` Q; `user_id` the PM's uid; `date_start` and `date` = D's dates; active; `allow_milestones` false; the stored description (printed) holds the marker |
| Marker searches | project `description like` the marker returns exactly [P]; contact `comment like [[KZCRM|client:C]]` returns exactly [Q] |
| Contact Q | a company; Kozman; `customer_rank` 1; active |
| Tasks of P | 2; names hold the token; no assignee; deadlines inside the term |
| Stages of P | exactly 1, with `project_ids` [P], created by the integration user |
| Milestones of P | 0 |
| Records Odoo made by itself | `mail.message`, `mail.followers`, `mail.activity`, `mail.alias` and `ir.attachment` whose `res_model`/`res_id` point at P, its tasks or Q, plus any `account.analytic.account` linked from P, listed by model and id. A model the integration user cannot read is printed "unreadable". |
| Global | 1 contact and 1 project carry `[[KZCRM|`; everything the integration user created since T0, listed by model; the tag check finds no `ZZQXJKW` tag |
| Workload | the PM owns one more project (read in the app; the tool prints a reminder) |

**C2. Decision.**
- **All PASS:** the marker survives, `like` finds it, and a create that sets the company is accepted on this Odoo.
- **A marker missing, a search not returning exactly one, or a wrong company:** keep writes off before any real handover. This is a feature-breaking bug to fix. Cleanup still works by recorded id (L2).
- **Anything unexpected created:** investigate before L2.

### Switch Odoo writes off again (the default)

**O1.** With no row In progress, except in the H2 ten-minute case, where this step is how the attempt is stopped:
- `cp "$RB/env.before" "$ENV_FILE"`. Plain `cp`, so the live `.env` keeps its owner and mode.
- `cmp "$RB/env.before" "$ENV_FILE"` must report the files identical.
- `grep -c CRM_HANDOVER_ODOO_WRITES "$ENV_FILE"` must give 0.

**O2.** Run the preflight with `--expect=<AUTO_MONTHLY_BEFORE>` (PASS), then restart. Then check:
- the journal shows exactly one `[crm] handover Odoo writes=off (...)`;
- the boot guard PASSES;
- the Handover tab shows the writes-off banner.

**The session is not finished until O2 passes.** If the operator says to keep writes on, skip O1 and O2 and record it. From then on every Start handover or Retry writes to production, and /materialize works on CRM rows (server/index.js:13154-13164).

### Remove the test records

**L1. The CRM side, in the app** (writes may be off):
- **Success, or refused before any write:**
  - Engagements, then Mark complete (server/crm-core.mjs:829-842), then No follow-up with the note "Supervised handover test" (:850-861).
  - If only an unsigned opportunity exists, mark it Lost instead (server/index.js:14262-14294).
- **Failed with a delivery row, or interrupted:** Mark complete is refused (server/crm-core.mjs:839-840), so E stays. Record its id.
- **On every path:** archive the client in Clients (server/index.js:13859-13917), and archive the template if H3 did not (:7720-7747). A linked template cannot be deleted (:7749-7773).

**L2. Odoo cleanup, dry run first.**
- **OB2.** The operator takes or confirms a `kozmandb` backup made after H2, and records its UTC time. **Stop** if none can be confirmed.
- Run the dry run: `node --env-file="$ENV_FILE" $TOOLS/crm-handover-cleanup.mjs --expect-db kozmandb --data-dir "$DATA_DIR" --engagement E --test-token ZZTESTCRM01 --template-name ZZQXJKW --since "$T0" [--interrupted] --plan-out "$RB/cleanup-plan.json"`

**The dry run** writes nothing. It plans from:
- the recorded ids: the handover's `odooPartnerId`, `odooProjectId` and `deliveryEngagementId`; row D's `projectId`; client C's `odooPartnerId`;
- the markers, archived included.

Every record must pass an identity check: the token in its name, created by the integration user since T0, company Kozman.

It refuses (exit 2) if:
- a record fails that check;
- P holds any task or milestone outside the filter.

It prints:
- the task ids;
- the milestone ids (expect none);
- the stages linked only to P;
- P;
- Q, to archive;
- the tag, if any is left.

It also prints what it leaves and why (a shared stage, a partner referenced elsewhere, an analytic account), then a token.

**Check and apply.**
- The operator checks the plan against C1.
- If Q is left because something else references it (the dry run lists it under what it leaves, and exits 4), **stop and report**; do not finish without the operator's decision.
- Apply with the same command plus `--apply --confirm <token>`. The tool re-reads everything and refuses if the plan changed. Then, re-reading before each call and reading back after, it:
  1. unlinks the tasks;
  2. unlinks the milestones;
  3. unlinks the stages;
  4. unlinks P;
  5. sets Q `active=false`;
  6. unlinks the tag.
- On a failure it stops, prints what is done and what remains, and exits 1. Re-run the dry run and apply its new token.

**Fallback,** if the integration user may not unlink: an Odoo administrator works through `cleanup-plan.json` by id, re-reading each record's name and marker first. The order is tasks, then stage, then P. Q is **archived, never deleted**. Then the tag.

**Why the contact is archived:** a later marker search, or any retry, then stops at PARTNER_ARCHIVED before any write (server/crm-handover-run.mjs:128, :147-148, :162-163; server/crm-core.mjs:1312).

Analytic accounts and the other Odoo-made records are reported only; the operator decides in Odoo.

**L3. Verify the removal.** Run:
- `node --env-file="$ENV_FILE" $TOOLS/crm-handover-check.mjs after-removal --expect-db kozmandb --data-dir "$DATA_DIR" --engagement E --test-token ZZTESTCRM01 --template-name ZZQXJKW --plan "$RB/cleanup-plan.json"` (the plan the apply used: it names the planned task, stage and tag ids)
- the `tag` check
- `node $TOOLS/crm-handover-check.mjs stores --data-dir "$DATA_DIR" --model /home/ubuntu/kozman-dashboard/shared/company-role-model.mjs --dormant-id 16 --test-token ZZTESTCRM01 --test-service ZZQXJKW`

Expect:
- P, its tasks, its stage and the tag return nothing, archived included;
- Q is archived;
- the Odoo-made records point at no deleted id;
- the active `[[KZCRM|` counts are 0;
- the Workload count is back;
- no `engagements.json` row names `ZZQXJKW` apart from D;
- no `crm.tag` named or contained in `zzqxjkw` exists.

Active Clients returns within about 5 minutes, once the Odoo cache expires.

**L4. What stays, deliberately** (Q37: archive, never hard-delete):
- **In the CRM:**
  - the Won opportunity;
  - E: completed, or, on the failed or interrupted path, active and listed;
  - the archived client and template;
  - the audit entries.
- **Delivery row D:** one-time and `active`, its project deleted. It is inert:
  - the monthly job skips it (server/index.js:12859);
  - /materialize refuses CRM rows while writes are off (:13159-13161);
  - Closings hides one-time rows (src/App.jsx:2708);
  - no route deletes it (:13124, :10848-10851).
- **In Odoo:** the archived contact Q.
- **Residual risk, until round 7 deploys:** the archived template stays matchable by the old CRM's containment rule. A tag named `ZZQXJKW` typed on a real lead would reach it. The round-7 pre-deploy read repeats the tag check and the stores check.

### Rollback, by stage

| Stopped at | State | Do |
|---|---|---|
| Go 1 | nothing in Odoo or `DATA_DIR` | nothing |
| B3-B7 | CRM test records; the tag unless B3a ran | B3a if not done; L1 (complete E, or Lost an unsigned deal); archive the client and template |
| S1-S4 | `.env` changed | O1-O2, then the B3-B7 row |
| H, refused before any write | as after B7 | O1-O2, then the B3-B7 row |
| H, failed, retry-safe | some of Q, D, P and tasks | Retry up to three attempts in all on the operator's word. If created, continue normally; otherwise the next row. |
| H, failed (not retry-safe), scope-gate refusal, or interrupted | some of Q, D, P and tasks | O1-O2; C1 `--partial`; OB2; L2 (`--interrupted` if needed); L3; archive the client and template; E listed |
| C, a FAIL | test records exist | O1-O2, OB2, L1-L3, then report. No real handover. |
| L2, partial | some records left | re-run the dry run and apply the new token, or the Odoo administrator by id (Q archived) |
| L2 deleted more than planned | a record outside the plan is gone | stop; compare with `cleanup-plan.json`; restore the named records from OB2 under the operator's direction |

**Restoring `DATA_DIR`:**
- **Before S3:** only with the service stopped, then remove the tag by id if B3a has not run.
- **After S3:** never. Restored sequences would reissue client id C, and its marker would then match the archived Q (PARTNER_ARCHIVED, not retry-safe) for a future real client.
- **If a disaster makes it unavoidable:** with the service stopped, raise `crm-sequence.json` and `engagement-sequence.json` above the session's ids before starting.

Once writes have been on, never roll the app back below a round-4 build (docs/branches/t1-new-crm-r4.md:92-93). 2a72930 qualifies (it carries rounds 1a-6).

### Session record (ids, counts and UTC times only)

- T0, the OB1 and OB2 times, and the R2 scheduler time.
- The ids: PM account, handler account, C, O, E, D, P, Q, and TAG with its removal time.
- The R5, C1 and L3 outputs.
- Each retry, with its code.
- The boot times of the switch-on and the switch-off.
- Every stop, with its reason.
- Whether writes were left on.
- Whether E ended completed, failed or interrupted.
- The residual template risk.

Put all of it in the round record.
