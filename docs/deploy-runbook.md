# Deployment verification runbook

The repository does not contain the historical numbered `T1-deploy-runbook.md`; the operator path below
is the checked-in replacement for the store-verification steps. It is deliberately Node-only, so it runs
on Windows and Linux without Bash.

## FIRST BOOT OF THIS RELEASE — account creation is refused until the sequence mark exists

**Do this before anyone tries to invite a colleague. It is not optional and it is not recoverable by
waiting.** The live `DATA_DIR` has no `account-sequence.json`; this release refuses to allocate an account
id without it, because a reissued id inherits the previous holder's rows *by id* — their notifications,
their support tickets and their audit history. Refusing is the correct behaviour. Being surprised by it on
deploy day is not.

**What the first boot prints without the variable** (every other route works normally throughout — only
account CREATION is refused, which includes invitations and the admin seed if it has to create one):

```text
[account-sequence] MISSING at <DATA_DIR>/account-sequence.json while N account(s) exist.
[account-sequence] Account ids would be reissued, and a reissued id inherits the previous holder's history.
[account-sequence] Account creation is REFUSED until the file is restored, or ACCOUNT_SEQUENCE_INIT=1 is set once (it would start at N).
```

**The one-time initialisation.** Start the service once with the variable set:

```text
ACCOUNT_SEQUENCE_INIT=1   # first boot of this release ONLY
```

**Confirm, before moving on:**

1. the boot line `[account-sequence] initialised at N from the account store and the ledger.`;
2. the matching ledger row;
3. `N` is **above 20** — accounts #19 and #20 were reissued ids (see *Reserved account ids* below), and a
   mark at or below 20 would hand those ids out again;
4. `account-sequence.json` now exists in `DATA_DIR` and is included in the store backup set.

**Then restart WITHOUT the variable.** It is a one-shot initialiser, not a setting: leaving it in the
service environment means a future boot that has lost the file would silently re-derive a floor instead of
refusing, which is the failure the mark exists to prevent.

**If the initialisation cannot be written**, the boot prints `[account-sequence] initialisation could not
be written; account creation is refused.` — that is a disk or permissions problem on `DATA_DIR`. Fix it
and repeat; do not proceed with account creation refused.

Full reasoning and the measurements behind the mark: `docs/branches/t1-settings-admin-only.md` §12.

## Verification scripts

- `docs/deploy-store-readback.mjs` reads every top-level JSON store and compares a rollback copy byte-for-byte.
- `docs/deploy-auto-monthly-preflight.mjs` requires automatic monthly engagement processing to be explicitly
  disabled in the exact deployment environment file before a restart can be approved. With `--expect=true` it is
  the check for the last step of a deployment, *Restore automatic monthly processing* below: it passes only when
  processing is explicitly enabled.
- `docs/deploy-boot-guard.sh` remains the Linux/systemd service guard.
- `docs/deploy-bundle-gate.sh` remains the pre-swap artifact gate.

**Record the setting before you change anything.** A deployment's verification boot always runs with automatic
monthly processing disabled, including when it was enabled before the deployment: the startup trigger writes to
Odoo 5 s after boot, before the new build is verified. So the value it had is recorded first, and restored as the
last, separately verified step (*Restore automatic monthly processing*, after the post-deploy verification):

- `ENV_FILE` is the exact `.env` the service reads: `DOTENV_CONFIG_PATH`, else `<WorkingDirectory>/.env`
  (server/index.js:53). Check the unit by NAMES only (`systemctl show -p Environment` prints values, so never run
  it bare): `systemctl show kozman-dashboard -p Environment --value | tr ' ' '\n' | grep -c '^"\?AUTO_MONTHLY_ENGAGEMENTS_ENABLED='`
  gives 0 (a count only; without `--value` the first variable's name printed as `Environment` and was not seen). A unit value plus the `.env` line is a source conflict and the job stays
  disabled; a unit-only value is outside this procedure: stop and ask.
- Take the copy: `mkdir -p "$ROLLBACK"; cp -p "$ENV_FILE" "$ROLLBACK/env.before"; chmod 600 "$ROLLBACK/env.before"`.
  A procedure that already takes this copy (the switch-over window's W2 in `docs/switch-over-runbook.md`, the
  handover switch's `$RB/env.before`) uses its copy; do not take a second one after the file has changed.
- Read the recorded value: `grep -cxE 'AUTO_MONTHLY_ENGAGEMENTS_ENABLED=(true|false)' "$ROLLBACK/env.before"` gives 1
  and `grep -c '^AUTO_MONTHLY_ENGAGEMENTS_ENABLED' "$ROLLBACK/env.before"` gives 1; then
  `grep -xE 'AUTO_MONTHLY_ENGAGEMENTS_ENABLED=(true|false)' "$ROLLBACK/env.before"` prints the line. Write the value
  down as `AUTO_MONTHLY_BEFORE` (`true` or `false`). Anything else (no line, two lines, a near miss) is not a
  recorded state: the running service already treats it as disabled; stop and ask before deploying.
- If `AUTO_MONTHLY_BEFORE` is `true`, set the file to `false` for the deployment, changing that one line only:
  `sed 's/^AUTO_MONTHLY_ENGAGEMENTS_ENABLED=true$/AUTO_MONTHLY_ENGAGEMENTS_ENABLED=false/' "$ROLLBACK/env.before" > "$ROLLBACK/env.deploy"; cp "$ROLLBACK/env.deploy" "$ENV_FILE"`
  (plain `cp` keeps the live file's owner and mode). `diff "$ROLLBACK/env.before" "$ENV_FILE"` shows that one line
  only. Every later step that rebuilds the file from `env.before` must start from `env.deploy` instead, or the
  preflight below fails on the restored `true` (and must: stop there).

Before the deployment restart, supply the setting through exactly one source. An environment-file source
must contain exactly one byte-form declaration `AUTO_MONTHLY_ENGAGEMENTS_ENABLED=false`, with no quoting,
padding, `export`, duplicate, or whitespace around the key, equals sign, or value. Alternatively, a
process-environment-only source may provide exact lowercase `false`. If both sources provide the setting,
the server and preflight refuse it as ambiguous. Run:

```text
node docs/deploy-auto-monthly-preflight.mjs /exact/path/to/deployment.env
```

The command must print `AUTO MONTHLY PREFLIGHT: PASS`. Missing, duplicate, padded, quoted, empty,
malformed, true, case-variant, or conflicting-source values fail non-zero. Do not restart for the deployment while this preflight fails. The
server also defaults this setting to disabled and treats every value other than exact `true` or `false`
as disabled, but that runtime fail-closed behavior does not replace the explicit deployment check.
`--expect=false` is the same check spelled out (same exit, same output). An option other than exactly
`--expect=true` or `--expect=false`, `--expect` given twice, or a second file exits 2 (usage) and decides nothing.

**A restart that does not change the tree** (a configuration switch, a restart to stop a stuck attempt) keeps the
recorded state instead of dropping it: take the copy and read `AUTO_MONTHLY_BEFORE` as above, change only the line
that restart is for, and run the preflight with `--expect=<AUTO_MONTHLY_BEFORE>` before restarting. Only a restart
onto a NEW tree requires `false`, and it is followed by the restore step.

The readback command below is the post-swap operator path. It verifies the deployed application tree, every
store in the deployed `DATA_DIR`, every store in the rollback backup, and specifically reads
`notifications.json` from both locations as an array. A local fixture is not substituted for either path.

## Post-deploy verification

Run on the host that owns the deployed tree, after the service has restarted and before declaring the
deployment complete:

```text
node /home/ubuntu/kozman-dashboard/docs/deploy-store-readback.mjs deployed \
  /home/ubuntu/kozman-dashboard \
  "$DATA_DIR" \
  "$ROLLBACK/data"
```

On Windows, use the same command with native paths, for example:

```text
node C:\apps\kozman-dashboard\docs\deploy-store-readback.mjs deployed C:\apps\kozman-dashboard C:\data\kozman C:\rollback\data
```

The command must print `DEPLOYED READ-BACK: PASS`. Any missing directory, empty store set, malformed JSON,
missing rollback store, missing `notifications.json`, or non-array notification store exits non-zero.

## Restore automatic monthly processing (the last step of every deployment)

A deployment is not finished until automatic monthly processing is back in the state recorded before it
(`AUTO_MONTHLY_BEFORE`, from `$ROLLBACK/env.before`). Do this after `DEPLOYED READ-BACK: PASS` and after every
other check that compares stores with the rollback copy (in the switch-over window, `docs/switch-over-runbook.md`:
after X3's `after-a`, whose rows 4-10 check fails once the job stamps `lastRun`; its M1 is this step). The boot
guard does not read this setting, so the journal line below is the only proof, in both directions.

**If `AUTO_MONTHLY_BEFORE` is `false`:** nothing is restored. The journal of the current boot shows
`[monthly-engagements] configuration: AUTO_MONTHLY_ENGAGEMENTS_DISABLED; state=disabled; source=environment-file.`,
and the deployment is finished.

**If `AUTO_MONTHLY_BEFORE` is `true`:**

1. Copy the file as deployed and change that one line back:
   `cp -p "$ENV_FILE" "$ROLLBACK/env.deployed"; chmod 600 "$ROLLBACK/env.deployed"`, then
   `sed 's/^AUTO_MONTHLY_ENGAGEMENTS_ENABLED=false$/AUTO_MONTHLY_ENGAGEMENTS_ENABLED=true/' "$ROLLBACK/env.deployed" > "$ROLLBACK/env.restore"; cp "$ROLLBACK/env.restore" "$ENV_FILE"`
   (plain `cp` keeps the live file's owner and mode).
2. `grep -c '^AUTO_MONTHLY_ENGAGEMENTS_ENABLED' "$ENV_FILE"` gives 1; `grep -cx 'AUTO_MONTHLY_ENGAGEMENTS_ENABLED=true' "$ENV_FILE"`
   gives 1; `diff "$ROLLBACK/env.deployed" "$ENV_FILE"` shows that one line only; `tail -c1 "$ENV_FILE" | od -c`
   ends in `\n`. The value is exact: lower case, no quotes, no spaces, no `export`.
3. `node /home/ubuntu/kozman-dashboard/docs/deploy-auto-monthly-preflight.mjs "$ENV_FILE" --expect=true` prints
   `AUTO MONTHLY PREFLIGHT: PASS — AUTO_MONTHLY_ENGAGEMENTS_ENABLED; state=enabled; source=environment-file.`
   Otherwise `cp "$ROLLBACK/env.deployed" "$ENV_FILE"` and stop: the deployment stays write-disabled.
4. `sudo systemctl restart kozman-dashboard`, and record `date -u`.
5. The journal of this boot (`sudo journalctl -u kozman-dashboard --since "$(systemctl show kozman-dashboard -p ActiveEnterTimestamp --value)"`) shows:
   - exactly one `[monthly-engagements] configuration: AUTO_MONTHLY_ENGAGEMENTS_ENABLED; state=enabled; source=environment-file.`;
   - no `startup trigger skipped`, no `[monthly-engagements] skipped:`, no `materialize failed`, no
     `has unexpected tasks` or `has duplicate tasks`, no `Monthly engagements run failed`;
   - the write-gate line `verdict=PERMITTED; scheduled writes will run.` (otherwise the job writes nothing) and the
     `[scheduler] Daily overdue scan scheduled for ...` line;
   - the boot guard PASS.
   The startup trigger runs the job 5 s after this boot. On a day when a new month is due and not yet generated,
   that run creates the month's tasks.

**Undo the restore** (a journal check above fails): `cp "$ROLLBACK/env.deployed" "$ENV_FILE"`, `cmp` reports them
identical, the preflight with no option PASSES, restart, and the journal shows `state=disabled`. Then stop and ask:
the recorded state could not be restored.

## Building the deploy package: no line-ending conversion

On Windows, Git's `core.autocrlf=true` also applies to `git archive`, so every text file in the package gets
Windows line endings. On 30 Sep 2026 this made the staging step refuse the package (`package files differ`)
before anything went live. Every deploy:

1. Build the package and its manifest with the conversion turned off:

   ```text
   git -c core.autocrlf=false archive --format=tar.gz -o kozman-<short>.tar.gz <full sha>
   git ls-tree -r --name-only <full sha> | LC_ALL=C sort > manifest-<short>.txt
   ```

2. Before uploading, check that every file in the package equals its Git blob
   (`git hash-object --no-filters <extracted file>` = `git rev-parse <full sha>:<path>`). The package's
   carriage-return count should be close to the repository's own (about 1,800 on 30 Sep), never above 100,000.
3. Before staging, check `package-lock.json` against live. On the host this must print nothing:

   ```text
   tar -xzOf kozman-<short>.tar.gz package-lock.json | cmp - /home/ubuntu/kozman-dashboard/package-lock.json
   ```

   If it differs, stop. Either the package has converted line endings, or the dependencies changed and
   `node_modules` cannot be copied from live.

## Pre-swap rollback-copy check

Immediately after creating the rollback copy and before swapping trees, run:

```text
node /home/ubuntu/kozman-dashboard/docs/deploy-store-readback.mjs compare \
  "$DATA_DIR" \
  "$ROLLBACK/data"
```

This is the byte-for-byte check that the rollback copy contains the complete deployed store set. The
post-swap `deployed` command is still required: it checks the tree that is actually serving and reads the
live and rollback notification stores back from disk.

Do not use `bash docs/deploy-store-readback.sh` as the operator path. The `.sh` file remains only as a
legacy Linux-equivalent reference; the Node command above is the authoritative cross-platform check.

## Reserved account ids — before you touch the account directory

**Accounts #19 and #20 are ORDINARY COLLEAGUES who were given reissued ids.** They exist because the deployed
build reissues `max(surviving id) + 1`, and two accounts with those ids were deleted on 2026-09-15 — a
reissued id inherits whatever is still addressed to it, including another person's notifications and
support tickets. Full reasoning, the measurement, and the condition under which they may finally be
removed: **`docs/reserved-account-ids.md`**.

They may be removed only after the `ACCOUNT_SEQUENCE_INIT=1` first boot described in
`docs/branches/t1-settings-admin-only.md` §12 has run and the mark is confirmed above 20.

## Switching everyone to the new CRM (round 7)

**SUPERSEDED by docs/switch-over-runbook.md; do not follow.** The role split is live and applied (2a72930a,
24 Sep), so this section's boot A, its 330b850 base and its hotfix rule no longer hold. Until the switch-over, urgent
fixes are cut from 2a72930.

**Not now: only on the operator's go.** Round 7 retires the old CRM screen, and the role split is merged after it
without being applied. From then on `main` deploys in exactly one way: boot A applies the split with `CRM_ROLLOUT`
unset, and boot B sets `CRM_ROLLOUT=all`. Deployed any other way, the Managing Partner, the Head of Partnerships &
Operations, the Sr. Executive and the Brand & Partnerships Executive lose the old CRM while the new one stays hidden
from them.

**Hotfix rule.** Until the switch window has run, any hotfix is cut from 330b850 and deployed on its own. `main` is
never deployed without boot A applying the split and boot B setting `CRM_ROLLOUT=all`.

**Reading a boot's lines.** Every journal check below reads the current boot only:

```text
sudo journalctl -u kozman-dashboard --since "$(systemctl show kozman-dashboard -p ActiveEnterTimestamp --value)"
```

Every time is UTC (`date -u`).

### Preconditions (all of them, before the window)

1. Round 7 is merged to `main` and pushed, and its merge gate passed (the sweep rule, the seven-client equivalence
   9/9 against a 330b850 build and tip against tip, `vite build`).
2. The role split is rebased onto round 7 and merged, **not applied**, with the same gate, and
   `docs/role-split-crm-carry-matrix.mjs` green.
3. The split is rehearsed with `docs/role-split-rehearsal.mjs`: `RS_TREE` the merged `main`, `RS_BASE_TREE` a 330b850
   build, `RS_PAGES` the Administrator's two pages saved from production, `RS_ROSTER` the operator's workbook. Its
   table shows the CRM keys unfiltered; the operator approves it person by person; its plan hash is recorded.
4. The pre-window read, read-only and without credentials:

   ```text
   node $TOOLS/crm-handover-check.mjs stores --data-dir "$DATA_DIR" \
     --model /home/ubuntu/kozman-dashboard/shared/company-role-model.mjs \
     --dormant-id 16 --test-token ZZTESTCRM01 --test-service ZZQXJKW
   ```

   (`$TOOLS` as in `docs/crm-first-handover-runbook.md` T2; `--model` is the DEPLOYED 330b850 copy.) It must show:
   - rows 4-10 with `leadId=null status=active ... origin=absent`;
   - `engagements.numericLeadIdRows: []`;
   - `engagements.testServiceRows: []`, or only the session's delivery row D if the supervised session ran;
   - `crmWorkflows: absent`, or `crmWorkflows.pendingOnboardingLeads: []` and `crmWorkflows.leadsWithDeliveryRow: []`.

   **If it does not, round 7 does not deploy** until the lead-born rows and a Closings "start now" re-home are
   decided. Show the operator `accounts.oldCrmWithoutNewKeys` (information only: nothing is granted automatically)
   and `account.16` (the dormant account the split disables).
5. The supervised handover session, if it ran, is closed (`docs/crm-first-handover-runbook.md`): the test engagement
   completed with No follow-up, or failed or interrupted with its Odoo records removed (`after-removal` passed) and
   its id listed; the test client and template archived; the `tag` check finds no `crm.tag` named `ZZQXJKW`;
   `CRM_HANDOVER_ODOO_WRITES` back off (O2 passed), or the operator's decision to keep it on recorded. The window
   plan states its value.
6. The unit carries no `CRM_ROLLOUT`, `CRM_HANDOVER_ODOO_WRITES`, `ROLE_SPLIT_*` or `DOTENV_CONFIG_PATH`. Check it by
   NAMES only; `systemctl show -p Environment` prints values, so never run it bare:

   ```text
   systemctl show kozman-dashboard -p Environment | tr ' ' '\n' | cut -d= -f1
   systemctl show kozman-dashboard -p WorkingDirectory -p EnvironmentFiles
   ```

   Record `ENV_FILE`, the exact `.env` the service reads: `DOTENV_CONFIG_PATH`, else `<WorkingDirectory>/.env`
   (server/index.js:53).
7. `AUTO_MONTHLY_ENGAGEMENTS_ENABLED=false` stays (Q61), and `docs/deploy-auto-monthly-preflight.mjs` passes on the
   exact `.env` before every restart in the window.
8. CRM position holders are told beforehand that the old pages are gone and the CRM app now opens the new CRM. The
   window is quiet and short: between boot A and boot B non-admins have no CRM at all.

### The window, in this order

**W1. Rollback copy.** `ROLLBACK=/home/ubuntu/kozman-rollback/$(date -u +%Y%m%dT%H%MZ)-crm-switch`, then
`mkdir -p "$ROLLBACK"; cp -a "$DATA_DIR" "$ROLLBACK/data"; cp -p "$ENV_FILE" "$ROLLBACK/env.before"; chmod 600 "$ROLLBACK/env.before"`.
The pre-swap `compare` above must PASS, and its output must list `engagement-sequence.json` and `crm-sequence.json`
among the stores (they exist once a CRM record or a CRM delivery row has been made).

**W1b. Rehearsal re-check.** Save the Administrator's two pages again and re-run the rehearsal on them. Its plan hash
must equal the approved one. **Stop** otherwise: nothing live has changed yet.

**W2. Preflight.** `node docs/deploy-auto-monthly-preflight.mjs "$ENV_FILE"` prints `AUTO MONTHLY PREFLIGHT: PASS`.

**W3. The tree.** Swap the tree, run `docs/deploy-bundle-gate.sh`, and write `DEPLOYED_SHA`.

**W4. Boot A: the split, with `CRM_ROLLOUT` unset.**
- `tail -c1 "$ENV_FILE" | od -c` ends in `\n`; then append `ROLE_SPLIT_APPLY=<the approved plan hash>` and
  `ROLE_SPLIT_ROSTER=<the roster workbook's path on the host>` with `printf '%s\n' ... >> "$ENV_FILE"`.
  `diff "$ROLLBACK/env.before" "$ENV_FILE"` shows those two lines only, and `grep -c '^CRM_ROLLOUT' "$ENV_FILE"` gives 0.
- Preflight PASS, then `sudo systemctl restart kozman-dashboard`.
- The boot guard must print `BOOT GUARD: PASS`.
- The journal must show:
  - `[role-split] APPLIED: plan <the approved hash>: ... disable #16 ...` and its verified backups;
  - `[crm] rollout=admin — the CRM is visible to the Administrator only.`;
  - `[crm] store=ready ...`;
  - the handover-writes line as decided (normally `[crm] handover Odoo writes=off (CRM_HANDOVER_ODOO_WRITES is not exactly "on")`);
  - the first-boot lines below, with no `ABORTED` or `FAILED` among them.
- **STOP if the journal shows `[role-split] REFUSED`, `[role-split] ABORTED`, `[role-split] FAILED` (with
  `ROLLED BACK` or `RESTORE INCOMPLETE`) or `[role-split] NOT APPLIED`.** Do not run boot B. Roll back (below): round
  7's first-boot migrations have already rewritten `roles.json`, and 330b850 needs the W1 copies.
- Until W5, non-admins have no CRM.

**W5. Boot B: exactly `CRM_ROLLOUT=all`.**
- `cp "$ROLLBACK/env.before" "$ENV_FILE"` (plain `cp` keeps the live file's owner and mode), `cmp` reports them
  identical, then `printf 'CRM_ROLLOUT=all\n' >> "$ENV_FILE"`.
- `grep -c '^ROLE_SPLIT_' "$ENV_FILE"` gives 0; `grep -c '^CRM_ROLLOUT' "$ENV_FILE"` gives 1;
  `grep -cx 'CRM_ROLLOUT=all' "$ENV_FILE"` gives 1; `diff "$ROLLBACK/env.before" "$ENV_FILE"` shows that one line only.
  The value is exact: lower case, no quotes, no spaces, no `export`, LF.
- Check the unit by names only: `systemctl show kozman-dashboard -p Environment | tr ' ' '\n' | cut -d= -f1` lists no
  `CRM_ROLLOUT` and no `ROLE_SPLIT_*`. No value is printed.
- Preflight PASS, then restart.

**W6. Boot B's lines.** The boot guard must PASS, and the journal must show:
- exactly one `[crm] rollout=all — the CRM is visible to every account holding a CRM capability.`;
- no `[crm] CRM_ROLLOUT ... is not exactly "all": rollout=admin` line (server/index.js:68-69);
- `[crm] store=ready ...`;
- the handover-writes line as decided;
- `[role-split] applied: <N> position row(s); ...` (the split, already applied, is not applied again).

**W7.** `node /home/ubuntu/kozman-dashboard/docs/deploy-store-readback.mjs deployed /home/ubuntu/kozman-dashboard "$DATA_DIR" "$ROLLBACK/data"`
prints `DEPLOYED READ-BACK: PASS`.

**W8. As the Administrator.**
- Org shows the CRM keys on each CRM position holder. With `rollout=all` nothing is filtered.
- Rows 4-10 of `engagements.json` equal the rollback copy:

  ```text
  node -e 'const fs=require("fs");const c=v=>Array.isArray(v)?"["+v.map(c)+"]":v&&typeof v==="object"?"{"+Object.keys(v).sort().map(k=>JSON.stringify(k)+":"+c(v[k]))+"}":JSON.stringify(v);const[a,b]=process.argv.slice(1).map(p=>JSON.parse(fs.readFileSync(p,"utf8")));const bad=b.filter(r=>r.origin!=="crm").filter(r=>{const x=a.find(y=>y.id===r.id);return!x||c(x)!==c(r)}).map(r=>r.id);console.log(bad.length?"DIFFER: "+bad:"legacy rows equal");process.exit(bad.length?1:0)' "$DATA_DIR/engagements.json" "$ROLLBACK/data/engagements.json"
  ```

  It must print `legacy rows equal`.

### What the window's first boots write (all logged, each with a backup)

- **UID 1528** drops the seven retired capability names (`viewCrm`, `viewActivity`, `viewLostClients`, `addLead`,
  `assignProjectManager`, `assignClientHandler`, `startAssignedProject`) from stored role rows: `[roles] UID 1528: ...
  dropping ... unknown name(s)` and its `backup` line.
- **UID 1537** sets `admin` and `ceo` to the full-access list of 34 names: `[roles] UID 1537: admin/ceo actions equal
  full access (34 name(s)) ...`.
- The two ledgered migrations: `[migration] 2026-09-drop-old-crm-page-keys: backup(s) written -> ...` (the page keys
  `crm`, `activity` and `lost` leave `roles.json`) and `2026-09-drop-retired-capability-names` over `accounts.json`
  (it may change nothing; it logs account ids and names only). A `[migration] ... ABORTED` or `... store write FAILED`
  line stops the window: roll back.
- The split's apply (boot A only) adds the position rows, sets each positioned account's `positionKey` and disables
  account #16, after verified backups of `accounts.json` and `roles.json`.
- `engagements.json` is untouched: no migration reads or writes it.

### Rollback

- **The switch alone** (boot B): `cp "$ROLLBACK/env.before" "$ENV_FILE"`, `cmp`, preflight, restart. Non-admins have
  no CRM until it returns.
- **Round 7 and the split, including a split refused at W4:** stop the service and swap to the 330b850 tree. Restore
  `roles.json` and `accounts.json` from the W1 copy, only while the service is stopped and only if nothing has written
  them since W1. Once the split has applied, restore the whole W1 `DATA_DIR` copy or none of it. Restore `.env` from
  `env.before`. Start the service; the old CRM returns.
- **The floor:** once handover Odoo writes have ever been on, never roll back below a round-4 build
  (docs/branches/t1-new-crm-r4.md:92-93). 330b850 qualifies.

## CRM handover Odoo writes: on and off

The handover's Odoo writes are off unless the `.env` holds exactly `CRM_HANDOVER_ODOO_WRITES=on` (server/index.js:74-77):
lower case, no quotes, no spaces, no `export`, LF, on its own line. It is read once per boot. Any near miss stays off
and logs `[crm] CRM_HANDOVER_ODOO_WRITES "..." is not exactly "on": handover Odoo writes=off`. The write gate
allowlists the production database, so this line is the only barrier between a Start handover or Retry and
production Odoo. Change it only with no handover In progress (the one exception: the restart that stops a stuck
attempt, `docs/crm-first-handover-runbook.md` O1).

**Before any change:** the store backup below, and `cp -p "$ENV_FILE" "$RB/env.before"; chmod 600 "$RB/env.before"`.

**Switching on.**
1. `tail -c1 "$ENV_FILE" | od -c` ends in `\n`; `printf 'CRM_HANDOVER_ODOO_WRITES=on\n' >> "$ENV_FILE"`.
2. `grep -c '^CRM_HANDOVER_ODOO_WRITES' "$ENV_FILE"` gives 1, `grep -cx 'CRM_HANDOVER_ODOO_WRITES=on' "$ENV_FILE"`
   gives 1, and `diff "$RB/env.before" "$ENV_FILE"` shows that one line only.
3. The preflight passes on the exact `.env` (`AUTO MONTHLY PREFLIGHT: PASS`); otherwise restore with
   `cp "$RB/env.before" "$ENV_FILE"` and stop.
4. `sudo systemctl restart kozman-dashboard`.
5. The journal shows exactly one `[crm] handover Odoo writes=on` and no `is not exactly "on"` warning, with
   `[crm] rollout=...` and `[crm] store=ready ...`; the boot guard PASSES; the Handover tab no longer shows the
   writes-off banner.

**Switching off (the default, and a verified step).**
1. `cp "$RB/env.before" "$ENV_FILE"`: plain `cp`, so the live `.env` keeps its owner and mode. `cmp "$RB/env.before" "$ENV_FILE"`
   reports them identical, and `grep -c CRM_HANDOVER_ODOO_WRITES "$ENV_FILE"` gives 0.
2. Preflight PASS, then restart.
3. The journal shows exactly one `[crm] handover Odoo writes=off (CRM_HANDOVER_ODOO_WRITES is not exactly "on")`; the
   boot guard PASSES; the Handover tab shows the writes-off banner again.

**The boot guard does not read the CRM lines** (docs/deploy-boot-guard.sh:99-116 checks only the
`[odoo-write-gate]` line), so a guard PASS says nothing about this switch. The journal line is the only proof, in
both directions: never skip reading it. A procedure that switches something on and off is where the switch-off gets
skipped; the session is not finished until the switch-off is verified.

**Store backups.** Every store backup and rollback copy of `DATA_DIR` includes `engagement-sequence.json` and
`crm-sequence.json` (`cp -a "$DATA_DIR"` copies them; check that the `compare` output lists both).

**Never restore a `DATA_DIR` copy taken before handover writes were on while Odoo records from a handover exist.**
Restored sequences would reissue CRM client and delivery ids, whose markers would then match those Odoo records (an
archived contact stops a later real handover at PARTNER_ARCHIVED, which is not retry-safe). If a disaster makes a
restore unavoidable: with the service stopped, raise the `highWater` in both `crm-sequence.json` and
`engagement-sequence.json` above every id issued since the copy, then start.

**No Odoo delete without an Odoo backup.** Before any deletion in Odoo (the cleanup tool's apply, or an Odoo
administrator working by id), the operator takes or confirms a backup of `kozmandb` (the Odoo database manager, or
`pg_dump` on the Odoo host) and records its UTC time. **Stop** if none can be confirmed. This repository has no
procedure for Odoo backups; the store backups above do not cover Odoo.

**Rollback floor.** Once handover writes have been on, never roll the app back below a round-4 build
(docs/branches/t1-new-crm-r4.md:92-93).
