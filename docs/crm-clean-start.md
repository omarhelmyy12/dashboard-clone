# Clean start, section 3: the CRM part

**Status.** A plan. Nothing here runs until the operator gives the go. The main builder leads the joint run; this
section is the CRM part of it. Records name positions and account ids, never a person's name or email. Every time
is UTC (`date -u`).

**Tool.** `tools/live/crm-clean-start.mjs` (modes `plan`, `console`, `undo`, `check`; plan format 2). It never sends
a request: it reads a **copy** of the stores and the deployed tree's own pure modules (`server/crm-core.mjs`,
`server/crm-reports.mjs`), and writes only its `--out` file, which must be a new file (it refuses one that exists,
and a plan `--out` inside `--data-dir`). The requests are sent by the console script it emits, pasted by the
operator into the browser console of the app, signed in as the Administrator (#1).
Tested by `docs/crm-clean-start-matrix.mjs` (scenarios A to G and K, on a synthetic store, against the live build's
code on loopback copies).

## Scope

Operator-approved:
- every CRM engagement ended, engagement 3 included;
- every open deal marked Lost;
- every CRM delivery row that is still live retired;
- every client archived and marked "Leave out of figures".

Through the Administrator's own audited routes only. Archive, never delete. No sequence reset. No Odoo write: the
retire makes one Odoo read, by the app. Every id changed goes into an undo list.

| Record, by stored state | Route (body) | Phase |
|---|---|---|
| engagement `active`, one-time | `POST /integrations/crm/engagements/:id/complete` `{version}` | engagements |
| engagement `active`, recurring (renewal terms included) | `POST .../engagements/:id/lapse` `{version, reasonKey:"other", note}` | engagements |
| engagement `provisional` | `POST /integrations/crm/opportunities/:oppId/lost` `{version (the opportunity's), reasonKey:"other", note}`; cancels the engagement in the same write | engagements |
| engagement `completed`, `lapsed`, `renewed`, `cancelled` | nothing | - |
| opportunity with `lost` null, not signed, not handled above (won-unsigned included) | `POST .../opportunities/:id/lost` `{version, reasonKey:"other", note}` | deals |
| opportunity signed (engagement active, completed, lapsed or renewed), or already lost | nothing (a signed deal cannot be lost) | - |
| `engagements.json` row with `origin:"crm"` and `retired` null | `POST /integrations/crm/delivery-rows/:rowId/retire` `{reason}` | retire |
| client not already both archived and left out of figures | `PATCH /integrations/crm/clients/:id` `{version, archived:true, excludeFromFigures:true}` | clients |

The note is `Trial system reset before go-live (Sep 2026)`. The retire reason is
`Trial system reset before go-live: Odoo project archived`.

Before any Lost is sent, the script reads the deal from the app (`GET /integrations/crm/opportunities?companyId=..
&includeLost=1&includeSigned=1`) and sends nothing unless the deal is still open, at the plan's version, and has
exactly the planned engagement: none (deals phase), or the provisional one its Lost cancels (engagements phase).

**Stops** (the plan lists them; nothing is sent for them): an engagement whose stored handover state is
`in_progress`; an active engagement with a delivery row or project recorded while its handover is neither `created`
nor `already_existed`; a provisional engagement with any delivery row or project recorded, or whose opportunity is
missing or already lost. Each is a refusal of the route itself (`HANDOVER_IN_PROGRESS`, `HANDOVER_UNFINISHED`,
`HANDOVER_PROJECT`, `OPPORTUNITY_LOST`). A stopped provisional engagement's opportunity stays open.

**Any stop halts the CRM part at the engagements phase.** The engagements script refuses to run while the plan has
a stop. The stop goes to the main builder and the operator, and the later phases (deals, retire, clients) wait for
their decision: their scripts would run (the tool does not block them; the console mode prints a warning), so do not
emit or paste them until the decision is recorded. What each stop would need:
- a stored `in_progress` handover (`HANDOVER_IN_PROGRESS` on an active engagement, `HANDOVER_PROJECT` on a
  provisional one): only Start handover or Retry moves it on, which the operator's rule forbids, and which can
  create an Odoo project while handover writes are on. Otherwise the engagement is left as it is, or its record is
  edited with the service stopped (like a restore, no audit entry). The operator decides.
- `HANDOVER_UNFINISHED` (active; a delivery row or project recorded, handover not done): only a Retry that
  finishes the handover would let Complete or Lapse through (the same rule forbids it). Otherwise as above.
- `HANDOVER_PROJECT` with a delivery row or project recorded (provisional): Lost refuses. The only route ending is
  Sign then Complete or Lapse, which works only if the handover is already `created` or `already_existed`, and Sign
  cannot be undone. Otherwise as above.
- `OPPORTUNITY_LOST` or a missing opportunity (provisional): no route cancels it. Left as it is, or a store edit.
- an active engagement whose sale type is neither one-time nor recurring: the store is not what the code writes; the
  main builder looks first.

## Order in the joint run

1. **Engagements** (this part). The phase goes by the id of the engagement each step ends, so engagement 3's
   Complete comes before every higher id. Check in the dry-run summary that step 1 is `complete engagement #3`.
2. **Deals** (this part).
3. The Odoo archive and the legacy rows 4-10 (the other lane).
4. **Retire** (this part). It needs step 3: a row retires only when its Odoo project is archived or missing.
5. **Clients** (this part). Last, because an archived client blocks Reopen (the undo) and new work.
6. Notification clearing and the checks (the main builder).

One approved plan serves all four phases: no phase changes a record another phase acts on. Plan again only after a
STOP or a REFUSED that says the store changed.

## Preconditions

- **Nobody else writes to the CRM** from the first store copy until the last check: no Start work, no Sign, no
  handover start or Retry, no stage move, Lost, Reopen or client edit, by anyone, the Administrator included outside
  these scripts. The CRM is open to all staff, with writes on, since 25 Sep, so at least tell everyone. The operator
  may also hold the CRM at Administrator-only for the window: any `CRM_ROLLOUT` other than exactly `all` lets only
  the exact Administrator into the CRM. It is read at boot, so it is a configuration change and a restart, and it is
  the operator's decision. Why it matters: Start work on a won deal adds a provisional engagement without raising
  the deal's version, and Lost cancels whatever provisional engagement the deal has at that moment, with no route to
  undo the cancel. The scripts read every deal before their first write and again before each Lost, and refuse or
  stop when one is not as planned (matrix scenario G). `REFUSED: n deal(s) are not as planned`,
  `STOPPED before step n`, or a `before: no CRM record added` FAIL in a check means this rule was broken: stop and
  tell the main builder.
- **Handover writes.** The operator's decision holds for the whole run: nobody presses Start handover or Retry, on
  any row, engagement 3 included. The live build has handover Odoo writes on; a handover started now can leave a
  stored `in_progress`, which blocks Complete, Lapse and Lost, and has no audited ending.
- **No stored `in_progress` handover.** The plan shows it under `stops`, and the console script refuses a phase with
  a stop in it.
- **Backup.** The main builder's `DATA_DIR` backup is taken, and its UTC time recorded. It is the only way back for
  Complete, Lapse, the cancel, Retire, and the deals the undo will not reopen.
- **Server access.** Copying the stores is a server connection: ask the operator first.
- **The tool on the host** from the approved commit; check its `sha256sum` against the repository's. Plans are
  format 2; a plan from an earlier version of the tool is refused.
- **Sign-in.** The Administrator (#1), in the app over https (the script needs `crypto.subtle` for its SHA-256
  check).

## The run folder

Names: `$APP` the deployed tree, `$DATA` its `DATA_DIR`, `$TOOLS` the tool's folder, `$RUN` a working folder outside
`$DATA`. Every file in `$RUN` is written once and never overwritten; `k` numbers the plans (1, then 2 after the
first replan, and so on):

| File | What |
|---|---|
| `copy-0-k/` | the stores plan `k` is made from; `copy-0-1` stays the record of the state before the run |
| `plan-k.json` | plan `k` |
| `console-P-k.js` | the console script of phase `P` from plan `k` |
| `undo-P-<UTC>.json` | one undo list per paste, under the name the script prints; an empty list is saved too |
| `copy-P-k/` | the stores after phase `P` of plan `k`, for its check |
| `undo-<UTC>.js` | the undo script, if it is ever needed |

**Moving files.** The tool runs on the host; the operator's browser is elsewhere.
- Host to browser: copy `console-P-k.js` from `$RUN` to the operator's machine the way the main builder moves the
  other clean-start files, and compare `sha256sum` on both sides. The operator also compares line 1 (below).
- Browser to host: the operator saves the undo line in a new file under the printed name, it is copied into `$RUN`,
  `sha256sum` is compared on both sides, and the value is recorded with the run's notes.

## Dry run (the plan)

```
mkdir $RUN/copy-0-1 && cp $DATA/crm-records.json $DATA/crm-sequence.json $DATA/engagements.json $DATA/engagement-sequence.json $RUN/copy-0-1/
node $TOOLS/crm-clean-start.mjs plan --data-dir $RUN/copy-0-1 --tree $APP --out $RUN/plan-1.json
```

It refuses (exit 2) a store the tree's `validateCrmRecords` refuses. It prints the counts, one line per step
(`n`, phase, action, kind and id, company, and the record's state), the stops, what to expect (each retire, and the
completed one-time engagements that will show "Finished, no follow-up yet"), what no route undoes, the deals the
undo will not reopen, and `planSha256`, the SHA-256 of the steps and the stops. The operator approves the summary and
the `planSha256` before any phase runs; the `planSha256` goes into the approval record.
`plan-k.json` holds ids, versions, routes, the note, and the copy's folder name (not its path): no name, no email.

## The run, per phase

For each phase `P` in turn (`engagements`, `deals`; then, after the other lane's step 3, `retire`; then `clients`):

1. Emit the script, naming the approved value from the approval record (not from the plan file):
   `node $TOOLS/crm-clean-start.mjs console --plan $RUN/plan-k.json --approved-sha <approved planSha256> --phases P --out $RUN/console-P-k.js`
   It refuses (exit 2, nothing written) when the plan's `planSha256` is not the approved one.
2. **Before pasting**, the operator reads line 1 of `console-P-k.js` (`// crm-clean-start console script:
   planSha256 <sha>; ...`) and checks the sha is the approved one. Then the operator opens the app, signed in as #1,
   opens the browser console, pastes the whole of `console-P-k.js`, and presses Enter. (Chrome may first ask for
   `allow pasting` to be typed in the console.)
3. What it prints, in order:
   - `planSha256 verified: <sha>`: the embedded steps and stops match the `planSha256` in the same script. This only
     catches an edit of the script; that the script is the approved plan's is step 1's `--approved-sha` and the
     line-1 comparison of step 2;
   - after `GET /integrations/odoo/me`: `signed in as the Administrator (#1); N step(s) to send`;
   - in the engagements and deals phases, before any write, one read per company of the deals it will mark lost;
   - one `ok step n (...)` per step, with the record's new version (each Lost after one more read of its deal);
   - `ROW STOP ...` for a retire refused `ROW_NOT_STALE` or `HANDOVER_NOT_DONE`;
   - `WARNING ...` for a retire that went through without its `RETIRED` record on the CRM engagement
     (`deliveryCheckRecorded` false; also on the undo entry): tell the main builder;
   - `done: ...`, `RESULT: ...`, then `UNDO LIST` with a file name `undo-P-<UTC>.json`, and the list on one line.
     Save it as a new file under that name (where the console offers `copy()`, it is also on the clipboard).
4. **The stop rule.**
   - `REFUSED: ...`: nothing was written (only reads were sent): another account, no session, a stop in the phase,
     edited steps or stops, an unreadable list, or `n deal(s) are not as planned` (someone wrote to the CRM: tell
     the main builder). Fix the cause; copy the stores and plan again if they changed.
   - `STOPPED before step n`: a deal changed after the phase started. Nothing was sent for it or after it. Then as
     for `STOPPED at`.
   - `STOPPED at step n: HTTP <status> <code>`: the first unexpected answer, including a 200 that does not show the
     expected new state. Nothing after it was sent. Save the undo list. Do not paste the script again (a second
     paste refuses or stops at its first step; save its list too, as a new file). Tell the main builder, copy the
     stores to `copy-0-(k+1)`, plan again into `plan-(k+1).json` (the new plan leaves out what is done), and get the
     new summary and `planSha256` approved.
   - `POSSIBLY APPLIED step n` (after `STOPPED at` with a 200, no answer at all (HTTP 0), or a 5xx other than
     `500 SAVE_FAILED`): the app may have written that step. It is in the undo list with `"uncertain": true` (a client
     with its before-values). In the fresh copy, look at that record (a client's `archived` and
     `excludeFromFigures`, an opportunity's `lost`, an engagement's `state`, a row's `retired`) and record whether it
     was applied, before planning again. A 4xx (such as `409 VERSION_CONFLICT`) or `500 SAVE_FAILED` wrote nothing.
   - `ROW STOP` (retire only): that row is left as it is and reported; the run goes on. A row whose project is still
     active in Odoo stays live; the main builder decides.
5. **The check after the phase.** Copy the four files again to `$RUN/copy-P-k`, then:
   `node $TOOLS/crm-clean-start.mjs check --data-dir $RUN/copy-P-k --tree $APP --before-dir $RUN/copy-0-k --phase-done P`
   `--before-dir` is always the copy the current plan was made from (`copy-0-k`, never an earlier one: an earlier
   attempt's writes are in its own undo files). From the retire phase on, add `--expect-unretired <the row stops'
   ids>`. It must end `check: n PASS, 0 FAIL` (exit 0). It grades that no step of the phases done is left, that no
   CRM record and no CRM delivery row was deleted, that no CRM record was added, that `crm-sequence.json`'s
   highWater did not move, and that only the planned records changed. Planned records are compared whole: each
   step's record and each engagement a Lost cancels may change in any field. A retire's CRM engagement that no step
   of its own allows may change in `handover.deliveryCheck` only. Rows without `origin:"crm"` (the other lane's)
   that changed or went are shown as `INFO`, not graded.

After the clients phase, run the check with `--phase-done all`: every client archived and left out of figures, no
live engagement, no open deal, only the expected rows unretired, and Today and Reports (the tree's
`crmTodayDigest` and `crmReport`) counting no deal in either company.

**The follow-up cue stays.** After the run, every completed one-time engagement with no follow-up (those Completed by
the run, and any completed before) shows "Finished, no follow-up yet" and a Follow up button on the Engagements tab.
The plan names them, and the final check lists them as `INFO`. It is not a figure (Today and Reports are clean;
"Leave out of figures" does not filter this cue). No route of the approved scope clears it: recording a follow-up is
a write outside the scope, with no undo route either. Removing the cue needs the operator's decision.

**Notifications.** The run adds none: none of the five routes adds a notification (matrix, scenario F: every step
measured, none; a Client Handler change, the positive control, shows the measure sees one). Existing CRM
notifications (`crm_handover`, `crm_opportunity`, `crm_client_handler`, `crm_project_manager`) are left as they are;
after the run some point at ended records, for example the `crm_handover` notices about queued handovers, engagement
3's among them. Clearing them is step 6's decision, the main builder's; this tool does not read `notifications.json`.

## Undo

**Route-level part.** Give the undo mode every undo file of every paste, in the order they ran:
`node $TOOLS/crm-clean-start.mjs undo --undo $RUN/undo-engagements-<UTC>.json,$RUN/undo-deals-<UTC>.json,... --out $RUN/undo-<UTC>.js`
A record in two lists keeps its first entry (the earliest before-values). It prints what no route undoes, the
entries that were POSSIBLY APPLIED, and the retires without their `RETIRED` record. The operator then pastes
`undo-<UTC>.js` the same way. It checks `/me`, then:
1. puts each client back to its before-values FIRST (a PATCH at the version the app gives now; a client already at
   its before-values is reported, not written). A client that had no `excludeFromFigures` key gets `false`, which
   reads the same;
2. reopens each deal the run marked lost, at its current version, with the note `Undo of the trial system reset`.
   Reported, not stops: `CLIENT_ARCHIVED` (its client was archived before the run, so it goes back to archived) and
   `OPEN_OPPORTUNITY_EXISTS` (a deal for the same client and service is open). The plan names these deals in advance
   under "the undo will not reopen", so the approval covers them. A reopened deal keeps its stage and term; an
   engagement its Lost cancelled stays cancelled.

**Restore from the backup only.** No route undoes Complete, Lapse, the cancel a Lost makes of a provisional
engagement, Retire, or the Lost of a deal the undo will not reopen. The only way back is the store restore from the
backup, with the service stopped (the stores are loaded at boot, and the next CRM write overwrites a file edited
while it runs). A restore also undoes every other write since the backup, the other lanes' included: the main
builder decides.

## What it never does

- The tool never sends a request, never edits a store, writes only its `--out` file, and never overwrites a file.
- The scripts send only the plan's steps of the phases named (and their reads: `/me`, the client and opportunity
  lists), never a DELETE, never a sequence change, never a handover start or retry, never an Odoo write.
- A phase with a stop in it never runs; nothing is sent after a STOP; no Lost is sent to a deal that is not as
  planned.
- Legacy rows (no `origin:"crm"`) are never touched.
- Nothing prints a name or an email.
