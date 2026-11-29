# UID 1709 September 2026 backfill

This operator tool is fixed to period `2026-09` and engagement IDs `4` through `10`. It uses the normal authenticated application endpoint; it neither reads production JSON files directly nor calls Odoo itself. Dry-run is the default.

Before any apply, deploy an independently approved commit, capture the deployed SHA, create and verify the normal application/data/Odoo rollback backup, and inject `BACKFILL_APP_URL`, `BACKFILL_ADMIN_EMAIL`, and `BACKFILL_ADMIN_PASSWORD` through the secure environment channel. Never place credentials on the command line or in a report.

Automatic monthly processing is opt-in and accepts only exact lowercase `true` or `false`. An `.env`
source must use exactly `AUTO_MONTHLY_ENGAGEMENTS_ENABLED=true` or
`AUTO_MONTHLY_ENGAGEMENTS_ENABLED=false`, with no padding, quoting, `export`, duplicate, or whitespace
around the key, equals sign, or value. A process-environment-only source may use the same exact values.
If both sources provide the setting, there is deliberately no precedence: processing remains disabled as
ambiguous. Missing, empty, malformed, case-variant, or ambiguous values also remain disabled. The
controlled deployment sequence is:

1. Set exactly one `AUTO_MONTHLY_ENGAGEMENTS_ENABLED=false` declaration in the service's deployment
   environment file and run `node docs/deploy-auto-monthly-preflight.mjs /exact/path/to/deployment.env`.
2. Create the normal pre-swap deployment rollback backup, deploy, and restart. Verify the service is
   healthy and the boot log records the safe startup-trigger skip. Verify zero monthly Odoo writes and
   unchanged engagement/recovery stores.
3. Create and verify a fresh backfill baseline backup, then run the dry-run below. Review its complete project,
   milestone, task, reconciliation, and metadata ledger. Stop for explicit operator approval.
4. Run the confirmed apply only after approval. Verify exact task counts, recovery state, store readback,
   and the rollback/invocation ledger before changing automatic processing.
5. Turn automatic processing on with the verified step in `docs/deploy-runbook.md`, *Restore automatic monthly
   processing* (as if `AUTO_MONTHLY_BEFORE` were `true`): the single declaration becomes
   `AUTO_MONTHLY_ENGAGEMENTS_ENABLED=true`, the preflight with `--expect=true` passes, the service restarts, and the
   journal shows `state=enabled` with no startup-trigger skip. Then verify the already complete batches produce no
   additional project, milestone, or task records. From then on `true` is the steady state: every later
   deployment records it in `env.before`, verifies its new build write-disabled, and restores it as its last step.

Disabling automatic processing affects the startup, daily scheduler, and lazy dashboard triggers only.
Administrator manual dry-run and explicitly confirmed apply remain available and retain all target,
database, authorization, recovery, and rollback checks.

Run the preview:

```text
node docs/uid1709-september-backfill.mjs
```

This is the complete argument grammar. Dry-run accepts no arguments. Apply accepts each of the two
arguments below exactly once (in either order) and accepts nothing else. Positional arguments, duplicate
flags, `--all`, any `--period`, any engagement-ID option, confirmation without apply, and malformed or
missing confirmation all exit non-zero before authentication or any network request.

Review every JSON line. It records engagement ID; project ID and created/reused/planned disposition;
milestone ID/name and disposition; every task ID/name and created/reused disposition; expected, missing,
duplicate, and unexpected tasks; final reconciliation state; and the before/after generatedPeriods and
lastRun values. No apply is requested in this mode.

After independent approval of that exact preview, apply with the explicit fixed confirmation:

```text
node docs/uid1709-september-backfill.mjs --apply --confirm=UID1709-SEPTEMBER-2026-ENGAGEMENTS-4-10
```

The tool then reads every batch back and requires all seven to be complete with zero further planned changes. A second application request must create no tasks because the server reconciles the exact template task multiset. Duplicate milestones or template tasks are reported and are not deleted automatically.

## Record-level rollback and interrupted-run recovery

Before apply, stop and create the normal verified byte-for-byte backup of `engagements.json` and all
application stores. Record the pre-existing project, milestone, and task IDs from every dry-run ledger.
Store the apply output as the invocation ledger: it distinguishes every reused ID from every ID created
by that invocation. Never infer ownership from a name.

If apply is interrupted or partly fails, do not delete anything immediately. Restart the healthy service
and run the argument-free dry-run. A project recovery checkpoint written before child creation restores a
new project ID after a process interruption; milestone lookup then reuses the exact project-scoped
milestone, and task reconciliation plans only the missing template multiset. If this readback is healthy,
the approved response is to repeat the exact apply command; it is idempotent and must report no duplicate
project or milestone.

If record-level rollback is explicitly approved instead, process the failed invocation ledger in reverse:

1. Delete only task IDs whose disposition is `created` by this invocation; never delete `reused` tasks or
   unexpected production tasks.
2. Delete the milestone only if its disposition is `created` and no pre-existing/reused task depends on it.
3. Delete the project only if its disposition is `created`, all of its child IDs were created by this same
   invocation, and the project is otherwise empty. Never delete a reused project.
4. Restore `engagements.json` from the verified backup only when the external records have been returned to
   that backup's exact ID state. If a created project is retained for recovery, retain its projectId checkpoint
   instead of restoring metadata that would orphan it.
5. Restart the service, verify health/no restart loop, run the deployment store readback against the backup,
   and verify each engagement's project, milestone, task multiset, generatedPeriods, and lastRun against both
   the pre-apply and invocation ledgers.

If any ID cannot be proven created by this invocation, stop and preserve it. Never use broad searches,
name-based deletion, direct JSON edits, or a production Odoo deletion outside this exact audited ledger.

## Recovery-ledger integrity failure

The service distinguishes a genuinely new installation from damaged recovery evidence with the paired
`engagement-project-recovery-state.json` and `engagement-project-recovery.json` files. Only an installation
where both files have never existed may initialize a validated empty ledger. Once the state marker exists,
a missing, unreadable, truncated, malformed, or schema-invalid ledger is an integrity failure. Monthly
generation, direct materialization, scheduler reconciliation, and backfill apply then fail closed before
any Odoo create call. Do not delete the state marker or create an empty replacement ledger to bypass this
condition.

If the service reports an `ENGAGEMENT_RECOVERY_*` reason:

1. Stop materialization, the scheduler, and backfill apply. Preserve the existing external project and do
   not alter `generatedPeriods` or `lastRun`.
2. Stop the service and take byte-for-byte copies of `engagements.json`, both recovery files (including a
   directory or damaged bytes at either path), the deployment metadata, and the relevant application logs.
3. Restore the state marker and recovery ledger together from the same verified rollback backup. The state
   marker must be exactly an initialized version-1 record. The ledger must be a JSON array with unique
   positive engagement IDs, positive project IDs, action `reuse-created-project`, and valid `createdAt`
   timestamps.
4. Correlate each restored checkpoint with the engagement store and read-only Odoo project IDs. Never remove
   or recreate an external project merely because the local engagement row lacks `projectId`.
5. If no matching verified backup exists, leave the evidence untouched and escalate for independently
   audited record-level reconstruction from retained logs and read-only Odoo IDs. Do not synthesize an empty
   ledger or discard an uncertain checkpoint.
6. Restart the service, verify health and data-store readback, then run only the dry-run backfill. Confirm
   that the ledger is accepted, the recorded project is reused, no duplicate project or milestone is planned,
   and local metadata remains unchanged until a separately approved apply.

An interruption after the state marker is created but before its empty ledger is durably initialized is
also treated as an integrity failure. This is deliberate: an operator must establish whether an external
record was created before restoring the paired files and resuming generation.
