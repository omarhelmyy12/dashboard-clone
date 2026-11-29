# CRM switch-over: window runbook (revision 4)

**Status.** This is a plan. Nothing in it runs until the operator approves this runbook and gives each go. There are
two go points:
- **Go 1: the swap.** Backups, then the switch-over build goes live with the CRM still Administrator-only and Odoo
  writes off. It ends with the operator's sign-in check.
- **Go 2: the switch.** The test-data steps, the server settings (Odoo writes on), the CRM opened to everyone, the
  after-checks, and the monthly setting restored last.

Everything before Go 1 (the freeze, staging and the rehearsal on a copy of the live data) changes nothing live.

**Used on 25 Sep 2026** (Go 1 19:10Z, closed 21:02Z) at `SWITCH_SHA` 19791c22, with revision 3 (commit 802e57c;
its heading still said revision 2). The window record is `docs/branches/t1-switch-over-window.md`. Revision 4 carries
what that window taught: F2a's copy takes the hidden stores; W5 stops on a failed move; B1 and S2 count the unit's
variables instead of listing them; X3's monthly filter excludes every trigger's disabled skip; the rollbacks say what
goes stale after the monthly switch-on; Timing carries the other builder's switch-on cut-off.

**This runbook supersedes** the section "Switching everyone to the new CRM (round 7)" of `docs/deploy-runbook.md`
(its lines 196-350). That section was written for a window in which boot A applies the role split and 330b850 is the
base. Neither holds: the split is applied (2a72930a, 24 Sep), so boot A applies nothing. Do not follow that section.
This change adds five files: this runbook, `tools/live/crm-switch-check.mjs`, `tools/live/README.md`,
`tools/live/preload-loopback.mjs` (the loopback preload of the host trial and the rehearsal) and
`tools/rehearse-switch-over.mjs` (the local rehearsal tool). In a commit of its own it also edits
`docs/deploy-runbook.md`:
- that section now opens with the banner `**SUPERSEDED by docs/switch-over-runbook.md; do not follow.**` F1 checks
  that the frozen commit carries it;
- the two cross-references in that file's general section are repointed:
  - line 69, "the round-7 window's W1": the copy is this runbook's `$RB/env.before` (step W2);
  - line 133, "in the round-7 window: after W8": the store comparison is this runbook's X3 (`after-a`), run before M1.
- The same general section says (line 99) that "a restart that does not change the tree" keeps the recorded monthly
  state (`--expect=<AUTO_MONTHLY_BEFORE>`). The same file also requires the restore to be the last step of a
  deployment. S1 and S2 fall under both rules. This runbook follows the restore-last rule: from W6 until M1, every
  restart keeps the file as deployed (`false`). This reading is an operator decision (P5). Amend line 99 when the file
  is next edited, so that it names restarts inside a deployment, before its restore step.

The same file has these stale details, which this runbook does not rely on:
- `server/index.js:53` is `:59` now;
- `:68-69` is `:74-75`, and `:74-77` is `:80-83`;
- "34 names" is 35 now;
- `role-split-crm-carry-matrix.mjs` is `docs/role-split-crm-carry.mjs`;
- line 260 ("`=false` stays") contradicts its own record/restore rule;
- line 277 runs the bundle gate after the swap, but it is a pre-swap gate.

**Where things stand.**
- **Live:** 2a72930a (the role split, applied). The CRM is Administrator-only, and handover Odoo writes are off.
- **The switch-over build:** `main` after round 8 merges (round 7, round 8 and the other builder's work). It is named
  at F1.
- **Deploy rule:** `main` deploys only on the operator's word. Until the switch-over, urgent fixes are cut from
  2a72930 and deployed on their own.

**Who.**
- The operator runs the host commands, or the builder does on the operator's go.
- The Administrator account does every step in the app. Nobody else uses it during the window.
- The main builder is told of the freeze. The other builder (the monthly job) is told the window slot.
- Every time is UTC (`date -u`). Never trust a machine's local clock label.
- Records hold positions and account ids, never a person's name or email.

**Never:**
- deploy anything but the frozen `SWITCH_SHA`, or push to `main` between F2 and F3;
- edit a `DATA_DIR` store while the server runs, or restore one except with the service stopped (R-A);
- write `AUTO_MONTHLY_ENGAGEMENTS_ENABLED=true` unless `AUTO_MONTHLY_BEFORE` is `true`;
- end the window with the monthly line in any state but `AUTO_MONTHLY_BEFORE`. Every way out of the window after W2
  ends with the monthly value restored: M1, or R-A's step 8, or the W4/W5 rollbacks, which restore `env.before`
  before their start (see "Every way out ends at the recorded state");
- run a preflight without `--expect=`, or with the 2a72930 copy, which has no `--expect` (use `pf`);
- restart the service between 08:30 and 09:30 UTC;
- turn Odoo writes on before delivery row 11 is retired (T5);
- press Start handover or Retry on any row during the window, engagement 3 included;
- POST to an old CRM route (`/integrations/odoo/crm...`, `/integrations/odoo/activities...`);
- restore a `DATA_DIR` copy taken before writes were on while Odoo records from a handover exist
  (`docs/deploy-runbook.md` "Never restore...");
- roll back below a round-4 build (2a72930 qualifies);
- `source` the service's `.env`, print a value from it, or run `systemctl show -p Environment` bare.

## Names and values

| What | Value |
|---|---|
| The switch-over commit | `SWITCH_SHA=<SWITCH_SHA>`. **Fill at F1** (40 hex). `SHORT` is its first 8 characters. |
| Live build, and the rollback target | `PREV=2a72930a`; `PREV_FULL=2a72930ac7ee5959f3355b463711b727c80b1345` |
| Host, service | `ubuntu@144.21.58.183` (the operator's key); `kozman-dashboard`; host Node v20.20.2; time zone `Etc/UTC` |
| Trees | `LIVE=/home/ubuntu/kozman-dashboard`; staged `T=/home/ubuntu/kozman-deploy/$SHORT` |
| Stores | `DATA=/home/ubuntu/kozman-data` (`DATA_DIR` in the `.env`); sessions in `/home/ubuntu/kozman-sessions` (outside both) |
| `.env` | `ENV_FILE=$LIVE/.env`: the unit sets no `DOTENV_CONFIG_PATH` (B1) |
| Rollback set | `RB=/home/ubuntu/kozman-rollback/$STAMP-before-$SHORT`; parked tree `PARK=/home/ubuntu/kozman-deploy/$STAMP-pre-swap-2a72930a` |
| Tools | `TOOLS=/home/ubuntu/kozman-tools/$SHORT` |
| Window state | `OPS=/home/ubuntu/kozman-ops/switch-over` (`vars.sh`: paths, shas and helpers; no secret) |
| Odoo | database `kozmandb` in container `odoo19_db`; app container `odoo19_app` |
| Approved table | `TABLE=/home/ubuntu/kozman-ops/role-split/approved-table-19da721c.json`, sha256 `2b9a0c5d6c0316656f1ab1f0c8e9cf0394c2febc82f8cd28fa0983bcd46d4a88` |
| Real handover, queued | engagement 3: company 1 (Kozman), client 1, Project Manager #4, template Corporate Tax Return. **Never started in the window.** |
| Test records (supervised session, 24 Sep) | client 4 (archived); opportunity 5; engagement 6 (completed, 55,000 EGP); delivery row 11 (one-time, active; its Odoo project 88 was deleted) |

### The `.env` files of the window

Each file is built in `$RB` from its parent (the second column), never from the live file. Each is checked with `diff`
against its parent, then copied in with plain `cp` (which keeps the live file's owner and mode) and checked with `cmp`.
A restart's rollback copies its parent file back.

| File | Built from | The change | Live at |
|---|---|---|---|
| `env.before` | the live `ENV_FILE`, at W2 | none | the running 2a72930a (it booted on it) until W4's stop; the W4 and W5 rollbacks' start; R-A's step 8 |
| `env.deploy` | `env.before` | the monthly line set to `false` if it was `true`; otherwise identical | boot A (and the parked tree); R-S1 |
| `env.settings` | `env.deploy` | the `ODOO_PASSWORD` line removed; `CRM_HANDOVER_ODOO_WRITES=on` appended | S1; R-S2 |
| `env.all` | `env.settings` | `CRM_ROLLOUT=all` appended | S2 (boot B) |
| `env.final` | the file live at M1 (`M1_FROM`): `env.all`, or `env.settings` after R-S2, or `env.deploy` after R-S1 | the monthly line set back to `true`, only if `AUTO_MONTHLY_BEFORE` is `true` | M1 |

B5a builds every one of these files from a copy of the live file before the window, and checks them the same way.

### The monthly setting at every restart

- `AUTO_MONTHLY_BEFORE` is recorded once, at W2, from `env.before`.
- **The window never forces the setting.** From W6 until M1, every boot of the switch build runs on a file that holds
  `AUTO_MONTHLY_ENGAGEMENTS_ENABLED=false` (`env.deploy` and its children). Each of those restarts' preflight
  therefore passes `--expect=false`, the file's current state.
  - This is `docs/deploy-runbook.md`'s "A restart that does not change the tree keeps the recorded state" read as
    "the state recorded for this deployment, which is the file as deployed until the restore step". The operator
    decides this reading at P5 (see the top of this runbook).
  - With a recorded `true`, `--expect=true` would fail on these files, and must.
- **A start of the old tree that the window never replaced** (the W4 and W5 rollbacks) is a restart that does not
  change the tree, read literally. It starts on `env.before`, with `pf "$AUTO_MONTHLY_BEFORE"`, and its journal must
  show the recorded state.
- **M1 is the last step.** It restores `AUTO_MONTHLY_BEFORE` (`--expect=true`, one restart) only when that was `true`.
  When it was `false`, M1 is a journal read. M1 also closes a window stopped after W6 without R-A, including after
  R-S1 or R-S2.
- **Every boot's journal is read for the state.** `mstate` (from `vars.sh`) prints the current invocation's `state=`
  (`enabled` or `disabled`). The startup-trigger line comes 5 s after the listen line, so `trig` waits for it.
- **Which preflight.** Always the switch build's copy, kept in `$TOOLS/preflight` (it has `--expect`, from 071cba7).
  - 2a72930's own copy rejects `--expect` with exit 2 (usage).
  - The kept copy therefore also serves after a rollback to 2a72930.
  - The helper `pf false` / `pf true` (from `vars.sh`) runs it on `$ENV_FILE`.

## Tools

`tools/live/crm-switch-check.mjs` is read-only. It needs `tools/live/crm-handover-check.mjs` beside it, and it imports
the deployed tree's pure modules.
- Output: one `PASS`, `FAIL` or `INFO` line per row, and a closing `RESULT: <mode>: n PASS, m FAIL`.
- Exit codes: 0 ok; 1 a `FAIL` row; 2 refused before reading; 3 the credential guard fired (`eng3-odoo` only).
- It prints ids, keys, counts, amounts and service-template names. It never prints a person's name or email.

| Mode | Used at | What it reads |
|---|---|---|
| `pre` | B6, T1 | stores: engagement 3, client 4 and its deals, row 11, the templates, the renewal settings, the retired names still stored, the recovery store |
| `reports` | B4, T2, T4 | stores plus the deployed `server/crm-reports.mjs`: the revenue mix and funnel with client 4 counted and left out, and the difference, graded; the percentages the Reports screen shows (each funnel stage's conversion, graded against its counts; each mix share, printed as the screen rounds it) |
| `after-a` | B4, W8, T5, X3 | stores against the rollback copy: retired names and page keys gone, the ledger, boot A's backups, the VAT rows, row 11; no delivery row added and no handover started (graded); with `--expect-changed-records`, exactly the named CRM records differ |
| `positions` | B4, W8, X1 | stores plus the deployed model: every account's CRM keys against the approved table by position (written down in the tool) |
| `eng3` | B4, T1, X4 | stores plus the deployed `crm-core.mjs`: the store-side preconditions for starting engagement 3's handover |
| `eng3-odoo` | X4 | Odoo reads only, with `node --env-file`: the company is visible, the Project Manager is linked, the stored contact is usable |
| `screen` | B4, W8, X2 | files: no old CRM route or page in the deployed server, no old CRM string in the bundle, with the parked tree as the control |
| `journal` | B5 (a dry run), W6 | two files only: the lines W6's grep selects from boot A's journal, against the same grep of the trial boot's log (B4), line for line. Both sides are normalised (times, pids, ports, the two data folders, the stamps in backup file names). The one difference allowed is written down in the tool: the monthly line's `source=environment-file.` on the host against `source=process-environment.` in the trial. A trial line missing is a `FAIL`, and so is every journal line left over (`UNEXPECTED`). Which file is which is checked: it refuses (exit 2) unless `--expected` holds exactly one monthly configuration line with `source=process-environment.` and a non-empty `--actual` exactly one with `source=environment-file.`. An empty `--actual` is graded: every trial line `FAIL`s (exit 1) |

`tools/live/preload-loopback.mjs` is not a check. B4 and B5 load it into the host trial (`node --import`), and the
rehearsal into every server it starts: it rebinds the app's listen to 127.0.0.1 and prints
`[loopback] listen bound to <address>:<port> (asked: ...)`. `server/index.js` listens with a port only, which binds
every interface, and the trial runs on an unscrubbed copy of the live stores (B4 says why this matters). The
`[loopback]` prefix is not in `SEL` (B1), so W6's comparison never selects that line.

This revision's tool was rehearsed locally on the 25 Sep copy of the live stores (see the rehearsal record at the end).
It has no loopback-mock matrix. `tools/rehearse-switch-over.mjs`, committed with this runbook, runs every mode above
at its step (`journal` included, against a B4-style trial boot), against real boots of the switch build and, for R-A,
of 2a72930, on a scrubbed copy of the same stores, with a loopback Odoo mock (see "Rehearsed"). F2a runs it again on
`SWITCH_SHA`. All it cannot grade are `screen`'s bundle rows and its control tree. B4 rehearses the tool again on the
host, on the day's copy.

## Before the window (the operator)

Each item is recorded in the window record with its UTC time. B6 prints the store side of P1 and P2. Go 1 is not
given until P1-P6 are recorded.

**P1. The real service templates, and when they are entered.** The timing is the operator's decision (P5).
- The brief orders the real templates entered before the window, and the test one archived.
- On 2a72930, creating a template or renaming one also creates a production `crm.tag` with its name, when no tag of
  that name exists (`git show 2a72930:server/index.js`: `ensureCrmTag` at line 7591, called at 7640 and 7716). Other
  template edits create none. The switch build creates none: nothing under its `server/` names `crm.tag`. The
  supervised session saw this happen (`docs/crm-first-handover-runbook.md` B3).
- **If the templates are entered before the window (the brief's order):**
  - record each template created or renamed: its id and its UTC save time;
  - the operator decides whether their tags stay or go, and the decision is recorded. The new CRM reads no tag. To
    remove one, follow `docs/crm-first-handover-runbook.md` B3a for that template's name and save time: the `tag`
    check, the `crm-handover-cleanup.mjs --tag-only` dry run, the apply with the token it printed, and the `tag`
    check again. Take and record a confirmed Odoo backup first (`tools/live/README.md`, "No Odoo delete without a
    confirmed Odoo backup");
  - check (`pre`, B6): every real template reads `ready`, and `ZZQXJKW` is archived.
- **If they are entered after the window:** no tag is created. The ready check moves to after S2: run B6's `chk pre`
  line with `--tree "$LIVE"` once the templates are in. The window record states this departure from the brief.
- In both cases, engagement 3's template, Corporate Tax Return, is one active template with at least one task (B6). It
  exists already, so the timing does not affect engagement 3.
- **Stop** if engagement 3's template is archived. If the templates go in before the window, also stop if a template
  the operator expects is missing or not ready.

**P2. The renewal numbers are confirmed.**
- Check (`pre`): `renewal settings: stored vN: floor .., uplift .., notice ..`, or `absent: the defaults apply
  (floor 12, uplift 15, notice 60)`.
- The operator confirms these exact numbers in writing, or enters others in CRM, then Settings, before the window.
- Numbers entered after B4 change a line B4 saved (`renewal-settings=ready ... (defaults)` becomes `stored vN`), so
  B4 runs again after them. The same holds for P1's templates entered after B4. Doing P1 and P2 before B4 avoids the
  second run; W1 checks it either way (B4's saved store hashes).
- **Stop** until they are confirmed.

**P3. The server reboot is done**, at least an hour before the window, never during it, and never between 08:30 and
09:30 UTC.
- **In slot B, the reboot comes before the other builder's monthly turn-on**, or at a time agreed with them in
  writing. Their turn-on must stay the last production change before 1 October (Timing). A reboot after it also
  restarts 2a72930 with monthly enabled, and the startup run follows 5 s after boot.
- **Before the reboot**, record the monthly value and run the preflight for it:
  ```
  grep -cxE 'AUTO_MONTHLY_ENGAGEMENTS_ENABLED=(true|false)' /home/ubuntu/kozman-dashboard/.env    # 1
  grep -c '^AUTO_MONTHLY_ENGAGEMENTS_ENABLED' /home/ubuntu/kozman-dashboard/.env                  # 1
  grep -xE 'AUTO_MONTHLY_ENGAGEMENTS_ENABLED=(true|false)' /home/ubuntu/kozman-dashboard/.env     # the line: record P3_MONTHLY
  node "$PFDIR/docs/deploy-auto-monthly-preflight.mjs" /home/ubuntu/kozman-dashboard/.env --expect=<P3_MONTHLY>   # PASS
  ```
  - `--expect` needs a preflight that has it. `PFDIR` is `$TOOLS/preflight` once B3 has run. Before that, stage the
    same two files from 071cba7 the way B2 and B3 stage the tools: locally,
    `git -c core.autocrlf=false archive --format=tar.gz -o preflight-071cba7.tar.gz 071cba7 docs/deploy-auto-monthly-preflight.mjs server/automatic-monthly-engagements.mjs`,
    then `scp` it. On the host, extract it into `PFDIR=/home/ubuntu/kozman-tools/preflight-071cba7`. Each file's
    `sha256sum` must equal `git show 071cba7:<path> | sha256sum`, run locally.
  - The 2a72930 copy of the preflight rejects `--expect` (exit 2). Never use it.
- **After the reboot:**
  - `test ! -e /var/run/reboot-required && echo none` prints `none`, and `uptime -s` is after the reboot;
  - `docker ps --format '{{.Names}} {{.Status}}'` shows `odoo19_db` and `odoo19_app` up;
  - `timeout 120 bash /home/ubuntu/kozman-dashboard/docs/deploy-boot-guard.sh 2a72930a` prints `BOOT GUARD: PASS` on
    that boot;
  - `sudo -n journalctl -u kozman-dashboard -b --no-pager -o cat | grep '^\[monthly-engagements\] configuration:'`
    shows `state=enabled` if `P3_MONTHLY` is `true`, and `state=disabled` if it is `false`.
- Record the reboot's UTC time, and `P3_MONTHLY`. P6 sends the time to the other builder.
- **Stop** if any of these fails.

**P4. Staff are told, by position:**
- The old CRM pages (CRM Pipeline, Activity Log, Lost Clients) are gone, and the Dashboard's old CRM cards are gone
  too.
- The CRM app opens the new CRM for:
  - the Managing Partner;
  - the Head of Partnerships & Operations;
  - the Business Operations Executive;
  - any holder of the Sr. Executive or Brand & Partnerships positions.
- The Head of Partnerships & Operations and the Business Operations Executive get the handover queue. They can start
  engagement 3's handover, which writes to production Odoo. Nobody starts it until the operator says so. Nobody
  presses Start handover or Retry on any row until the operator says the window is closed.
- **There is no CRM between the swap and the open.** From the swap (Go 1) until the CRM is opened (S2, in Go 2), the
  old CRM pages are gone and the new CRM is not open to staff yet. Go 2 follows in the same slot (W10 sets the limit).
- Bells show some old notifications as unread once (ticket 1888). Nothing is lost.
- The window time. The app is down for a few minutes at the swap (Go 1: a stop, then hand-checked steps, then a
  start), and for a few seconds at each of the 2 or 3 later restarts.

**P5. Decisions recorded.**
- **The row-11 retire path.** The Handover tab never shows the Retire button for row 11: engagement 6 is completed,
  and the done list shows provisional or active engagements only (`server/crm-handover.mjs:230-231`,
  `src/components/views/CrmHandover.jsx:469-511`). The route accepts the row. So T5 calls the route from the
  Administrator's signed-in tab. The operator agrees to that path, or asks for a UI change before F1, which changes
  `SWITCH_SHA`.
- Whether and when engagement 3 is started, and by whom.
- The window slot: A or B (see Timing).
- **When the real templates are entered** (P1): before the window (the brief's order), with the decision on their
  `crm.tag`s; or after S2, as a recorded departure from the brief.
- **The monthly setting inside the window.** From W6 until M1, every restart keeps the file as deployed
  (`--expect=false`), and M1 restores `AUTO_MONTHLY_BEFORE` last. This is the reading of `docs/deploy-runbook.md`
  line 99 explained at the top of this runbook. The other reading would restore `true` at S1 and S2.
- **The longest gap between Go 1 and Go 2** (W10): 1 hour after W10's report, by default. Staff have no CRM in that
  gap (P4).

**P6. The other builder has been told** the slot, the reboot's UTC time (P3), and the monthly state inside the
window. In slot B the setting is off from boot A (W6) until M1 restores it: every boot in between logs `state=disabled`
and skips its startup run. A window that stops early still ends at the recorded state (see Rollback). The monthly
turn-on and this window never overlap.

## Freeze

**F1. Name the commit.** The operator announces the candidate. Fill `SWITCH_SHA` (all 40 hex) and `SHORT` in this
runbook's copy and in the window record. Locally, in a clean clone:
```
git fetch origin && git rev-parse origin/main                       # equals SWITCH_SHA
for c in 2a72930 6ac8b30 071cba7; do git merge-base --is-ancestor $c "$SWITCH_SHA" || echo "MISSING $c"; done
git grep -c "delivery-rows/:id/retire" "$SWITCH_SHA" -- server/index.js          # round 8: 1 or more
git grep -c -- "--expect=true" "$SWITCH_SHA" -- docs/deploy-auto-monthly-preflight.mjs   # 071cba7: 1 or more
git grep -c "2026-09-drop-old-crm-page-keys" "$SWITCH_SHA" -- server/index.js    # round 7: 1 or more
git ls-tree --name-only "$SWITCH_SHA" tools/live/crm-switch-check.mjs tools/live/crm-handover-check.mjs tools/live/preload-loopback.mjs
git diff --stat 2a72930 "$SWITCH_SHA" -- package.json package-lock.json        # empty at 74ec489
git grep -c "SUPERSEDED by docs/switch-over-runbook.md" "$SWITCH_SHA" -- docs/deploy-runbook.md   # 1: the banner
git ls-tree --name-only "$SWITCH_SHA" tools/rehearse-switch-over.mjs docs/switch-over-runbook.md   # both listed: F2a runs the first, which reads the second
git merge-base --is-ancestor 57f08c1 "$SWITCH_SHA" && echo "57f08c1: in" || echo "57f08c1: not in"   # "in": 57f08c1 is on main (Known residuals)
```
- The loop prints nothing. Each count is 1 or more, and all five files are listed: the three host tools, the
  rehearsal and this runbook.
- The merge record names this sha's sweep (no regressions) and a passing `vite build`.
- A missing banner is not a stop. Record it, and apply the rule at the top of this runbook.
- **Stop** on anything else:
  - `main` moved after the announcement: back to F1 with the new sha;
  - a dependency change: review it against the host's Node 20 before going on;
  - any of the five files not in the commit: **F2a cannot run on it**, and F2a is a stop (no Go 1). F2a rehearses
    the frozen commit itself: the rehearsal reads this runbook and runs the tools from `--app`, the clone at
    `SWITCH_SHA`, so a missing file ends it with exit 2 (`ENOENT`), and no other commit can stand in for it. Bring
    the files to `main`, then back to F1 with the new sha;
  - `57f08c1: not in`: `main` already holds it, so a sha without it is not `main`'s tip (back to F1).
- **Rollback:** none needed. Nothing has changed.

**F2. Freeze `main`.** Send the main builder:
> main is FROZEN at `<SWITCH_SHA>` for the CRM switch-over, from `<UTC>` until I send "main unfrozen". Push nothing to
> main. An urgent fix is cut from 2a72930 on its own branch and is not deployed during the window.
- Also tell the other builder the window slot, and that the switch build carries the `--expect` preflight (071cba7).
- Check: both acknowledgements are recorded with their UTC times.
- **Stop:** no Go 1 without the main builder's acknowledgement.
- **Rollback:** F3.

**F2a. Rehearse the frozen commit (local; nothing live).** The rehearsal record at the end of this runbook was made
on the `t1/switch-over` tree, not on `SWITCH_SHA`. Run it again on the frozen commit, in the clean clone of F1. It
reads this runbook and runs the tools from that clone (`--app`), so they must be in `SWITCH_SHA` (F1): if the loop
below prints `MISSING`, **stop** (no Go 1 on this sha; back to F1 once they are on `main`).
```
git checkout --detach "$SWITCH_SHA" && git rev-parse HEAD && npm ci --no-audit --no-fund       # SWITCH_SHA
for p in docs/switch-over-runbook.md tools/rehearse-switch-over.mjs tools/live/crm-switch-check.mjs tools/live/crm-handover-check.mjs tools/live/preload-loopback.mjs; do test -f "$p" || echo "MISSING $p"; done
```
The day's copy of the live stores, taken read-only from the host (as `20260925T0359Z` was: the top-level stores,
not `backups/`), into a folder only this user can read, **outside any synced folder**. The project folder is under
OneDrive, so never there, nor anywhere under the user's profile that syncs. Locally, in Git Bash:
```
C=/d/switch-copy/$(date -u +%Y%m%dT%H%MZ); mkdir -p "$C"
MSYS_NO_PATHCONV=1 icacls "$(cygpath -w "$C")" /inheritance:r /grant:r "$USERNAME:(OI)(CI)F"   # this user only
MSYS_NO_PATHCONV=1 icacls "$(cygpath -w "$C")"                                                # one entry: this user, (OI)(CI)(F)
scp -i "$KEY" -o BatchMode=yes -p 'ubuntu@144.21.58.183:/home/ubuntu/kozman-data/*.json' 'ubuntu@144.21.58.183:/home/ubuntu/kozman-data/.*.json' "$C/"   # reads only; the second pattern takes the hidden stores
ls -1A "$C" | wc -l                                                                           # the store count, hidden ones included: W4's read-back count (25 on 25 Sep)
node tools/rehearse-switch-over.mjs --live-copy "$C" --approved-table <approved-table-19da721c.json> --rollback-app <a clean 2a72930 tree, with node_modules>
rm -rf "$C"; test ! -e "$C" && echo "the day's copy is deleted"                              # always, whatever F2a gave
```
- **Why two patterns.** A `*` skips names that start with a dot. On 25 Sep the one-pattern copy held 24 files, and
  W4's read-back counted 25 stores: the 25th was the hidden `.uid1723-reconciliation-previews.json`. The count here
  must equal the read-back's store count. If the hidden pattern matches nothing, `scp` says so, and the copy is still
  every store there is.
- The copy holds what the live stores hold: password hashes, invitation and reset token hashes, names and emails.
  It exists for F2a only, on this machine, and the last line deletes it whatever the result: record `the day's copy
  is deleted` with its UTC time. Stop and delete it by hand if that line prints nothing. The rehearsal never
  changes it (it hashes it before and after), and works on its own scrubbed temp copy, which it deletes too.
- The service keeps running during the copy, and a store is not always written by rename (`server/index.js`
  `writeStoreFile`), so a store written at that moment can be copied half-written. The rehearsal then fails on it:
  delete the copy and take it again.
- Inputs besides the copy: the approved table, whose sha256 the tool checks against the pinned value; for R-A, a
  clean tree at `PREV_FULL` with its `node_modules` (the tool checks its commit, and that `git status --porcelain
  --untracked-files=all` is empty). Its servers bind 127.0.0.1 only, through the committed
  `tools/live/preload-loopback.mjs`, on ports 6103-6109, and it refuses to run between 08:30 and 09:30 UTC.
- Check: exit 0 and `REHEARSAL: n PASS, 0 FAIL`. Its last rows say the live copy is byte-identical to before and
  every port is free again, and its summary says the temp folder was deleted. Record the `REHEARSAL` line and the
  summary in the window record.
- **Stop** (no Go 1) on any `FAIL` or another exit code. A row that fails only because the day's stores differ
  from the 25 Sep copy (a count this runbook records) is reported to the operator with that explanation, and the
  runbook's figure is corrected before Go 1.
- **Rollback:** none needed. Nothing live has changed. The day's copy is deleted (above).

**F3. Unfreeze** (after Z, or after a rollback). Send "main unfrozen at `<UTC>`; live = `<short sha>` (`deployed` or
`rolled back`)". Tell the other builder which build is live. If it is 2a72930 again, the D1 preflight is not
deployed, and their monthly turn-on is again the last production change before 1 October.

## Stage and rehearse (nothing live changes)

These steps can run hours before Go 1, on the same day.

**B1. Host preconditions and window state.** On the host:
```
umask 077; OPS=/home/ubuntu/kozman-ops/switch-over; mkdir -p "$OPS"
cat > "$OPS/vars.sh" <<'EOF'
SHORT=<SHORT>; FULL=<SWITCH_SHA>
PREV=2a72930a; PREV_FULL=2a72930ac7ee5959f3355b463711b727c80b1345
LIVE=/home/ubuntu/kozman-dashboard; ENV_FILE=/home/ubuntu/kozman-dashboard/.env; DATA=/home/ubuntu/kozman-data
D=/home/ubuntu/kozman-deploy; T=/home/ubuntu/kozman-deploy/<SHORT>; TOOLS=/home/ubuntu/kozman-tools/<SHORT>
OPS=/home/ubuntu/kozman-ops/switch-over; TABLE=/home/ubuntu/kozman-ops/role-split/approved-table-19da721c.json
T2=/tmp/trial-<SHORT>
SEL='^\[(migration|roles|role-split|crm|route-authority|default-deny|monthly-engagements|odoo-write-gate|scheduler|account-sequence)\]'
LINEVARS="ROUTE_AUTHORITY_MODE ODOO_DB ODOO_URL ODOO_USERNAME ODOO_PASSWORD ODOO_API_KEY AUTO_MONTHLY_ENGAGEMENTS_ENABLED CRM_ROLLOUT CRM_HANDOVER_ODOO_WRITES CRM_SEQUENCE_INIT ACCOUNT_SEQUENCE_INIT ROLE_SPLIT_APPLY ROLE_SPLIT_ROSTER UID1723_KOZMAN_COMPANY_ID UID1723_BENCHMARK_COMPANY_ID DATA_DIR ADMIN_EMAIL ADMIN_PASSWORD ADMIN_PASSWORD_RESET ADMIN_NAME"
CARRY="ROUTE_AUTHORITY_MODE ODOO_DB ACCOUNT_SEQUENCE_INIT ROLE_SPLIT_APPLY ROLE_SPLIT_ROSTER UID1723_KOZMAN_COMPANY_ID UID1723_BENCHMARK_COMPANY_ID"
COUNTED="accounts.json roles.json role-migrations.json service-templates.json crm-settings.json crm-records.json crm-sequence.json account-sequence.json crm-renewal-settings.json"
PUB=$(grep -E '^APP_BASE_URL=' /home/ubuntu/kozman-dashboard/.env | cut -d= -f2-)
J() { sudo -n journalctl _SYSTEMD_INVOCATION_ID="$(systemctl show -p InvocationID --value kozman-dashboard)" --no-pager -o cat; }
mstate() { J | sed -n 's/^\[monthly-engagements\] configuration: [A-Z_]*; state=\([a-z]*\);.*/\1/p'; }
mwant() { if [ "$AUTO_MONTHLY_BEFORE" = true ]; then echo enabled; else echo disabled; fi; }
trig() { local i; for i in $(seq 1 15); do if J | grep -q '^\[monthly-engagements\] startup trigger skipped: '; then
    J | grep '^\[monthly-engagements\] startup trigger skipped: ' | cut -c1-120; return 0; fi; sleep 1; done
  echo "NO STARTUP-TRIGGER LINE WITHIN 15 s"; return 1; }
errs() { sudo -n journalctl -u kozman-dashboard --since "$SWAP UTC" --no-pager -o cat | grep -iE "error|exception|unhandled|fail|refus|abort|fatal" | grep -viE "UID 1528|0 finding|0 error|failed=0|startup trigger skipped: AUTO_MONTHLY_ENGAGEMENTS_DISABLED|^\[default-deny\] writes: "; }
chk() { node "$TOOLS/crm-switch-check.mjs" "$@"; }
aud() { node -e 'const a=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const e=a.filter(x=>x&&String(x.message).startsWith(process.argv[2])).sort((x,y)=>String(x.ts).localeCompare(String(y.ts))).pop();console.log(e?e.ts+" "+JSON.stringify(e.facts):"none")' "$DATA/audit-log.json" "$1"; }
envnames() { node -e 'const p=require(process.argv[1]).parse(require("fs").readFileSync(process.argv[2]));for(const k of process.argv.slice(3))console.log(k,!(k in p)?"absent":p[k]===""?"empty":"set")' "$LIVE/node_modules/dotenv" "$ENV_FILE" $LINEVARS; }
carry() { node -e 'const fs=require("fs");const p=require(process.argv[1]).parse(fs.readFileSync(process.argv[2]));const ks=process.argv.slice(4).filter(k=>k in p);fs.writeFileSync(process.argv[3],ks.map(k=>k+"="+p[k]+"\n").join(""),{mode:0o600});console.log(ks.join(" ")||"(none)")' "$LIVE/node_modules/dotenv" "$ENV_FILE" "$1" $CARRY; }
adminseed() { node -e '(()=>{const fs=require("fs");const p=require(process.argv[1]).parse(fs.readFileSync(process.argv[2]));const e=String(p.ADMIN_EMAIL||"").trim().toLowerCase();if(!e){console.log("ADMIN_EMAIL absent or empty: the seed does nothing");return}const a=JSON.parse(fs.readFileSync(process.argv[3],"utf8")).find(x=>x&&x.email===e);if(!a){console.log("ADMIN_EMAIL names no account: the seed "+(p.ADMIN_PASSWORD?"ADDS one":"adds none (no ADMIN_PASSWORD)"));return}const r=[];if(a.roleKey!=="admin")r.push("roleKey");if(a.roleTemplateKey!=="administrator")r.push("roleTemplateKey");if(a.status!=="active")r.push("status");if(a.capabilityOverrides&&Array.isArray(a.capabilityOverrides.deny)&&a.capabilityOverrides.deny.length)r.push("capabilityOverrides.deny");const w=Boolean(p.ADMIN_PASSWORD)&&String(p.ADMIN_PASSWORD_RESET).toLowerCase()==="true";console.log("ADMIN_EMAIL names account #"+a.id+": the seed restores "+(r.join(", ")||"nothing")+"; rewrites its password hash at every boot: "+(w?"YES":"no"))})()' "$LIVE/node_modules/dotenv" "$ENV_FILE" "$DATA/accounts.json"; }
counted() { local f; for f in $COUNTED; do if [ -e "$1/$f" ]; then printf '%s %s\n' "$(sha256sum < "$1/$f" | cut -d' ' -f1)" "$f"; else printf 'absent %s\n' "$f"; fi; done; }
trialstop() { local p; for p in $(grep -lsF "DATA_DIR=$T2/data" /proc/[0-9]*/environ | cut -d/ -f3); do kill "$p"; done; sleep 1; ss -ltn | grep -c ':5199 '; }
loopcheck() { grep '^\[loopback\] ' "$1"; grep -c '^\[loopback\] ' "$1"; grep -cF '[loopback] listen bound to 127.0.0.1:5199 ' "$1"; ss -ltn 'sport = :5199'; }
pf() { node "$TOOLS/preflight/docs/deploy-auto-monthly-preflight.mjs" "$ENV_FILE" --expect="$1"; }
guard() { timeout 120 bash "$LIVE/docs/deploy-boot-guard.sh" "$1"; }
restart_wait() { local pre inv i; pre=$(systemctl show -p InvocationID --value kozman-dashboard)
  sudo systemctl restart kozman-dashboard.service
  for i in $(seq 1 60); do inv=$(systemctl show -p InvocationID --value kozman-dashboard)
    if [ -n "$inv" ] && [ "$inv" != "$pre" ] && J | grep -F "running on http" > /dev/null; then date -u +%FT%TZ; return 0; fi; sleep 1; done
  echo "NO NEW BOOT WITHIN 60 s"; return 1; }
EOF
. "$OPS/vars.sh"; set -o pipefail
```
Every later shell starts with `. /home/ubuntu/kozman-ops/switch-over/vars.sh; set -o pipefail`.

The helpers:
- `mstate` prints the current invocation's monthly `state=` (`enabled` or `disabled`), and `mwant` prints the state
  that `AUTO_MONTHLY_BEFORE` stands for (set at W2);
- `trig` waits up to 15 s for the `startup trigger skipped` line, which comes 5 s after the listen line on every boot
  with monthly off. It prints the line's start and returns 1 if the line never comes;
- `errs` prints the journal's error-like lines since the swap (`$SWAP`, set at W5). It is only ever counted, or cut
  to its prefixes (W9).
  - It leaves out the `[default-deny] writes: ...` line. That line states the policy, and every boot of both builds
    prints it. It holds the word "refused", so without the exclusion each boot would add 1 to the count (1 at W9, 3 at
    X5, 4 if M1 restarts).
  - The exclusion names the line's prefix, not `SCOPE_FORBIDDEN_WRITE`. That is also the code a refused request gets
    (`server/index.js:3121`), so a later line that logs a refusal must still be counted.
- `SEL` is the one grep that selects a boot's lines: B4 saves the trial's with it, W6 boot A's, and `chk journal`
  compares the two files. `aud` prints the latest audit entry whose message starts with its argument (time and
  facts, which hold ids and keys only; T2, T3, T5).
- `envnames` prints each `LINEVARS` name with `set`, `empty` or `absent` as dotenv reads the `.env`, never a value.
  `carry FILE` writes the `CARRY` names present in the `.env`, with their values, into FILE (mode 600) for B4's
  trial, and prints the names only. Neither `CARRY` nor `LINEVARS` holds a secret's value; `carry` never takes
  `ODOO_URL`, a secret, a `CRM_*` name, an `ADMIN_*` name or the monthly line.
- `adminseed` says what the boot-time admin seed (`seedAdminAccount()`, `server/index.js:10284-10333`) would do with
  the `.env`'s `ADMIN_*` values against `$DATA/accounts.json`, by account id only: nothing, add an account, restore
  named fields of one, or rewrite its password hash at every boot (`ADMIN_PASSWORD_RESET=true`). It mirrors the
  seed's own match (the stored email equal to `ADMIN_EMAIL` trimmed and lower-cased) and never prints a value.
- `counted DIR` prints the sha256 (or `absent`) of each store a line of W6's grep counts (`COUNTED`): accounts,
  roles, the migration ledger, the service templates, the CRM settings, records and sequence, the account sequence
  and the renewal settings. It prints hashes and file names only. B4 saves it for its copy, and W1 compares the live
  stores with it.

Check each of these; each is a **stop**:
- `sudo -n true` succeeds, and `systemctl is-active kozman-dashboard` prints `active`.
- `grep -qx "short=$PREV" "$LIVE/DEPLOYED_SHA"` succeeds.
- `J | grep -F "running on http"` prints the listen line. This proves the journal of the running invocation is
  readable. `mstate` prints the running state, and `J | grep -c '^\[roles\] DRIFT'` gives the running 2a72930's count
  of the old DRIFT line (0 or 1): record both. B4 expects the same DRIFT count. When it is 1, record its N and list
  too (`J | grep '^\[roles\] DRIFT' | cut -c1-200`; they hold role keys and field names only). The switch build
  printed it once per boot on the 25 Sep copy, with N 3 (B4).
- `docker exec odoo19_db pg_dump --version` works, and `df -BG --output=avail /home` shows at least 3 GB.
- The end of a dump, so that W1's completeness check is known to fit this `pg_dump`. From pg_dump 15.14 (August
  2025) on, a plain dump ends with a `\unrestrict <key>` line after the "dump complete" comment. The dump is read into
  a pipe and not kept:
  ```
  PGU=$(docker exec odoo19_db printenv POSTGRES_USER 2>/dev/null || echo odoo)
  TAIL=$(docker exec odoo19_db pg_dump -U "$PGU" kozmandb | tail -n 12); echo "pipe=$?"          # pipe=0
  printf '%s\n' "$TAIL" | grep -c 'PostgreSQL database dump complete'                            # 1
  printf '%s\n' "$TAIL" | grep -c '^\\unrestrict '                                               # 1 or 0: record it
  unset TAIL
  ```
  Stop unless `pipe=0` and the first count is 1.
- `timedatectl show -p Timezone --value` prints `Etc/UTC`. The daily 09:00 scan uses host-local time
  (`server/index.js:10646-10656`).
- The unit, by names only:
  - `systemctl show kozman-dashboard -p Environment --value | tr ' ' '\n' | grep -c .` gives 0: the unit sets no
    variable at all (after the role split's GO 2 it sets none), so it holds no `AUTO_MONTHLY_*`, `CRM_*`, `ODOO_*`,
    `ROLE_SPLIT_*`, `ADMIN_*` or `DOTENV_CONFIG_PATH`. It prints a count, never a name or value. Anything else: stop.
    Two earlier forms were wrong: without `--value` the line reads `Environment=FIRST=value ...`, so the first
    variable's name printed as `Environment` and passed unseen (found on 25 Sep; the unit was empty); and cutting at `=`
    after splitting on spaces can print a piece of a value that holds a space.
  - `systemctl show kozman-dashboard -p WorkingDirectory` prints `WorkingDirectory=/home/ubuntu/kozman-dashboard`.
    So `ENV_FILE` is `$LIVE/.env` (`server/index.js:59`).
  - `systemctl show kozman-dashboard -p EnvironmentFiles --value` prints nothing. An `EnvironmentFile=` would give
    the monthly setting a second source (the server then decides "disabled" as ambiguous), and would hand the
    process `CRM_*` and `ODOO_*` values that dotenv never read.
- `grep -cx "DATA_DIR=$DATA" "$ENV_FILE"` gives 1, and `grep -c '^DATA_DIR' "$ENV_FILE"` gives 1: the one
  `DATA_DIR` line is exactly `$DATA`, as text. W6's comparison replaces `$DATA` in the backup lines as text
  (`--actual-data-dir "$DATA"`), so a trailing slash, quotes or a second line would leave the host's paths unmatched
  there. `envnames` only says `set`.
- `grep -c '^CRM_' "$ENV_FILE"` prints 0, and `grep -c '^ODOO_PASSWORD=' "$ENV_FILE"` prints 1. If it prints 0, the
  line is already gone: S1 then only appends the writes line, and its diff shows that one line.
- `ODOO_PASSWORD` is empty (or absent) and `ODOO_API_KEY` is non-empty, as dotenv parses the file. S1's reasoning
  holds only then: removing a non-empty password would switch the credential to the API key. No value is printed:
  ```
  node -e 'const p=require(process.argv[1]).parse(require("fs").readFileSync(process.argv[2]));for(const k of ["ODOO_PASSWORD","ODOO_API_KEY"])console.log(k,!(k in p)?"absent":p[k]===""?"empty":"non-empty")' "$LIVE/node_modules/dotenv" "$ENV_FILE"
  #   ODOO_PASSWORD empty (absent when the count above was 0) / ODOO_API_KEY non-empty
  ```
- The `.env` names that change a line W6's grep selects, or a store boot A writes, by name and state only: `envnames`
  (record its 20 lines). They were found by reading each selected line's inputs in `server/`:
  - `ROUTE_AUTHORITY_MODE`: `[route-authority] mode=` (`report` when absent);
  - `ODOO_DB`: `[odoo-write-gate] database=` and its verdict. `ODOO_URL` (its host), `ODOO_USERNAME` and the secret
    (present or not) change the verdict too;
  - `AUTO_MONTHLY_ENGAGEMENTS_ENABLED`: the monthly configuration line;
  - `CRM_ROLLOUT` and `CRM_HANDOVER_ODOO_WRITES`: `[crm] rollout=` and `writes=`. `CRM_SEQUENCE_INIT` (`[crm] store=`)
    and `ACCOUNT_SEQUENCE_INIT` (`[account-sequence]`) act only when their sequence file is missing;
  - `ROLE_SPLIT_APPLY`, `ROLE_SPLIT_ROSTER` and the two `UID1723_*_COMPANY_ID`: `[role-split]`, which reads them only
    while the split is unapplied (it is applied);
  - `DATA_DIR`: the paths in the backup lines (W6's comparison replaces both data folders);
  - `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_PASSWORD_RESET` and `ADMIN_NAME`: the admin seed, which runs at every boot
    after the store migrations and before the role split (`server/index.js:10284-10333`). It can add an account (and
    advance the account sequence), or rewrite one: its role, template, status and deny overrides, and with
    `ADMIN_PASSWORD_RESET=true` its password hash. The trial blanks `ADMIN_EMAIL` and `ADMIN_PASSWORD`, so it never
    seeds: a seed that would act on the host is a store write the trial cannot show, and W6 (or W8) would be the
    first to see it.
  Expect `CRM_ROLLOUT`, `CRM_HANDOVER_ODOO_WRITES` and `CRM_SEQUENCE_INIT` absent (the `^CRM_` count above);
  `AUTO_MONTHLY_ENGAGEMENTS_ENABLED`, `ODOO_URL`, `ODOO_USERNAME`, `ODOO_API_KEY`, `ODOO_DB` and `DATA_DIR` set;
  `ODOO_PASSWORD` empty or absent; `ADMIN_EMAIL` absent or empty, or naming the existing active Administrator. Then
  run `adminseed`: it must print `ADMIN_EMAIL absent or empty: the seed does nothing`, or `ADMIN_EMAIL names account
  #<id>: the seed restores nothing; rewrites its password hash at every boot: no` for the active Administrator.
  **Stop** on `ADDS one` or on any field it would restore. A `YES` (a password reset at every boot) is recorded and
  reported to the operator: every boot, the live one included, rewrites that account's hash, which no selected line
  counts, but the operator decides whether it stays. Record the others as they are.
  B4's trial carries the values of the `CARRY` names that are present, so the lines they change read as the host's.
  It does not carry `ODOO_URL` (the trial's Odoo stays dead, at `127.0.0.1`, an approved write-gate host), the
  secrets (stand-ins keep the configuration complete), the monthly line (the known difference), a `CRM_*` name
  (absent) or an `ADMIN_*` name (blanked: `adminseed` above shows the host's seed does nothing that matters).
- `curl -s -o /dev/null -w '%{http_code}\n' "$PUB/"` prints 200 (`PUB` is the app's public address, from `vars.sh`).
- `sha256sum "$TABLE"` gives `2b9a0c5d…4a88`.

**Rollback:** `rm -rf "$OPS"` (it holds no state yet).

**B2. The artifact (local, in the clean clone at `SWITCH_SHA`).**
```
S8=$(git rev-parse --short=8 "$SWITCH_SHA")
git -c core.autocrlf=false archive --format=tar.gz -o kozman-$S8.tar.gz "$SWITCH_SHA"
git ls-tree -r --name-only "$SWITCH_SHA" | sort > manifest-$S8.txt
sha256sum kozman-$S8.tar.gz | tee kozman-$S8.tar.gz.sha256
diff <(tar -tzf kozman-$S8.tar.gz | grep -v '/$' | sort) manifest-$S8.txt            # empty: artifact == commit
tar -xzOf kozman-$S8.tar.gz server/index.js | tr -cd '\r' | wc -c                      # 0 (no CRLF)
tar -tzf kozman-$S8.tar.gz | grep -cE '^(\.env$|node_modules/|dist/)'                  # 0
scp -i "$KEY" -o BatchMode=yes kozman-$S8.tar.gz kozman-$S8.tar.gz.sha256 manifest-$S8.txt ubuntu@144.21.58.183:/home/ubuntu/kozman-deploy/
```
- Check: the diff is empty, and both counts are 0.
- Scripts run on the host come from this LF archive, never from a Windows copy: CRLF breaks `bash`.
- The host tools (`tools/live/crm-switch-check.mjs`, `crm-handover-check.mjs`, `preload-loopback.mjs`) come from this
  archive only. There is no separate tools commit any more: a `SWITCH_SHA` without them stops at F1, since F2a cannot
  rehearse it.
- **Stop** on any difference, or any CR.
- **Rollback:** delete the three files.

**B3. Extract and build: the front end first.** On the host:
```
cd "$D" && sha256sum -c "kozman-$SHORT.tar.gz.sha256"
if [ -e "$T" ]; then echo "STOP: the staged directory $T exists"; else mkdir "$T" && tar -xzf "kozman-$SHORT.tar.gz" -C "$T" && echo extracted; fi
cd "$T" && find . -type f | sed 's|^\./||' | sort | cmp - "../manifest-$SHORT.txt"
npm ci --no-audit --no-fund && npx vite build && ls dist/assets | grep -E '^index-.*\.js$'
find . -type f -not -path './node_modules/*' -not -path './dist/*' | sed 's|^\./||' | sort | cmp - "../manifest-$SHORT.txt"
mkdir -p "$TOOLS/preflight/docs" "$TOOLS/preflight/server"
cp "$T/tools/live/crm-switch-check.mjs" "$T/tools/live/crm-handover-check.mjs" "$T/tools/live/preload-loopback.mjs" "$TOOLS/"
cp "$T/docs/deploy-auto-monthly-preflight.mjs" "$TOOLS/preflight/docs/"
cp "$T/server/automatic-monthly-engagements.mjs" "$TOOLS/preflight/server/"
sha256sum "$TOOLS"/*.mjs "$TOOLS"/preflight/*/*.mjs
```
- Check: the checksum is OK, the second line prints `extracted`, and both `cmp`s are silent (the build changed no
  source file).
- **Stop at `STOP:`** and run none of the lines after it: a staged tree from an earlier attempt is not this artifact.
  Remove it (`rm -rf "$T" "$TOOLS"`) only after recording why it was there.
- There is one `index-*.js`.
- The five sha256 values equal `git show "$SWITCH_SHA":<path> | sha256sum` for the same paths, locally.
- `rsync` is not installed on the host: use `cp`.
- **Stop** on any failure.
- **Rollback:** `rm -rf "$T" "$TOOLS"`.

**B4. Rehearse boot A on a copy of the live data (trial 1).** The trial runs the staged build on the host's Node 20,
with its own port, sessions and data copy, a dead Odoo and no `.env`, bound to 127.0.0.1 only (the loopback
preload, below). `data0` is an untouched second copy.
```
umask 077; rm -rf "$T2"; mkdir -p "$T2/app" "$T2/sessions"                       # T2=/tmp/trial-$SHORT (vars.sh)
cp -a "$DATA" "$T2/data"; cp -a "$DATA" "$T2/data0"
counted "$T2/data0" > "$OPS/counted-stores.b4"; cat "$OPS/counted-stores.b4"     # 9 lines: sha256 (or absent) and store name; W1 compares
{ envnames; adminseed; } > "$OPS/env-state.b4"; cat "$OPS/env-state.b4"           # names, states and an account id only; W1 compares
cd "$T" && for e in * .[!.]*; do case "$e" in .env|node_modules) ;; *) cp -a "$e" "$T2/app/";; esac; done
ln -s "$T/node_modules" "$T2/app/node_modules"; test ! -e "$T2/app/.env"
ss -ltn | grep -c ':5199 '                                    # 0: the port is free
test -f "$TOOLS/preload-loopback.mjs" && echo "preload: present"   # B3 copied it (its sha256 is one of B3's five)
carry "$T2/carry.env"; mapfile -t CARRY_ENV < "$T2/carry.env"  # prints the CARRY names found (no value): as B1's envnames
TRIAL_SECRET=$(openssl rand -hex 32); echo "${#TRIAL_SECRET}"  # 64: random for this shell only; never printed or written down
trial() { cd "$T2/app" && env -i PATH="$PATH" HOME=/tmp NODE_ENV=production DOTENV_CONFIG_PATH=/nonexistent/.env \
  DATA_DIR="$T2/data" SESSION_DIR="$T2/sessions" PORT=5199 API_PORT=5199 ODOO_URL=http://127.0.0.1:9/odoo \
  ODOO_USERNAME=trial ODOO_API_KEY=trial SESSION_SECRET="$TRIAL_SECRET" \
  AZURE_CLIENT_ID=11111111-1111-4111-8111-111111111111 AZURE_TENANT_ID=22222222-2222-4222-8222-222222222222 \
  AZURE_CLIENT_SECRET=trial AZURE_REDIRECT_URI=http://127.0.0.1:5199/auth/callback APP_BASE_URL=http://127.0.0.1:5199 \
  ADMIN_EMAIL= ADMIN_PASSWORD= AUTO_MONTHLY_ENGAGEMENTS_ENABLED=false "${CARRY_ENV[@]}" "$@" \
  timeout 25 node --import "$TOOLS/preload-loopback.mjs" server/index.js > "$T2/boot-$#.log" 2>&1 & }
trial ODOO_PASSWORD=; sleep 12
loopcheck "$T2/boot-1.log"      # the line "[loopback] listen bound to 127.0.0.1:5199 (asked: port only)"; 1; 1; ss: one LISTEN row, Local Address 127.0.0.1:5199
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:5199/integrations/odoo/me    # 401
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:5199/                        # 200
sleep 14; node -v                                                                      # v20.20.2
grep -E "$SEL" "$T2/boot-1.log" > "$OPS/trial-boot.lines"; wc -l < "$OPS/trial-boot.lines" | tee "$OPS/trial-boot.count"   # W6's expected lines; W1 checks the count
grep -c '^\[loopback\]' "$OPS/trial-boot.lines"; grep -c 'source=process-environment\.$' "$OPS/trial-boot.lines"   # 0 and 1
```
- **The trial is loopback-only on the host: an assumption of this revision, and why.** `server/index.js` listens
  with a port only, which binds every interface ("Rehearsed" measured it). The trial runs on an unscrubbed copy of
  the live stores: password hashes, invitation and reset token hashes, names and emails. As written before this
  revision, B4 and B5 would have served that copy on every interface of the production host, twice, for 25 s each,
  and nothing in this runbook records a firewall that would stop it. Now
  `node --import "$TOOLS/preload-loopback.mjs"` (the committed file the rehearsal also loads; `--import` needs Node
  20.6 or later, the host has v20.20.2, and on Linux an absolute path is a valid `--import` specifier) rebinds the
  listen to 127.0.0.1 and prints what the kernel bound. The check is
  `loopcheck` (in `vars.sh`), not this paragraph: its line, its two counts of 1, and `ss` showing exactly one LISTEN
  row whose Local Address is `127.0.0.1:5199`. Its Peer column reads `0.0.0.0:*`, as every listening row's does; a
  bad bind shows `*:5199`, `0.0.0.0:5199` or `[::]:5199` as the Local Address. Record the `ss` output. If the preload cannot load, node
  exits before the app runs (no listen line: stop).
- **Stop the trial, then STOP** (no Go 1) on anything else from `loopcheck`: run `trialstop`, which ends every
  process whose environment names the trial's data folder and prints the count of listeners left on 5199 (0).
  The `curl`s come after `loopcheck`, so no request reaches a trial whose bind was not checked.
- `SESSION_SECRET` is random per trial (`openssl rand -hex 32`), never a literal: a known secret would let anyone
  who can reach the port forge a session on this copy. It lives in this shell only.
- The `[loopback]` line is not selected by `SEL` (its prefix is not in the list), so `trial-boot.lines` and W6's
  comparison never hold it: the next count is 0. The monthly line is in the trial's form exactly once: `chk
  journal` refuses the file otherwise.
- The monthly value is hard-coded `false`. Never copy it from the live file, which may say `true` in slot B.
- The `CARRY` values come from the live `.env` (B1 lists which are present): `ODOO_DB`, the company pair,
  `ROUTE_AUTHORITY_MODE` if set, and the rest of `CARRY` if set. The lines they change then read as the host's. It
  used to hard-code `ODOO_DB=kozmandb`: now an `ODOO_DB` missing from the `.env` shows here, as the `REFUSED` verdict
  the host would print.
- Odoo is dead (`127.0.0.1:9`), so nothing reaches production. Boot A makes no Odoo call while it boots (measured
  against the mock, see "Rehearsed"), so the dead Odoo changes none of the lines below.
- `$OPS/trial-boot.lines` is W6's expectation: W1 copies it into `$RB`, and W6 compares the journal with it
  (`chk journal`). It holds role keys, capability names, counts and paths, no name or value.
- **Run B4 again before Go 1** (and B5 after it) if, after it, a store that a selected line counts changes (a
  service template entered or renamed (P1), the renewal settings entered (P2), the AED rate, an account added or
  invited, a role edited), or `envnames` or `adminseed` would print another state. W6 allows no "explain and go on",
  so a stale B4 means a W6 `FAIL` and R-A. It is not left to memory: B4 saves `counted` for its copy
  (`$OPS/counted-stores.b4`) and the `.env` state (`$OPS/env-state.b4`), and W1 compares the live ones with them
  before anything stops. Doing P1 and P2 before B4 avoids the second run.

Check: `loopcheck` as above (exactly one `[loopback] listen bound to 127.0.0.1:5199 ` line, and `ss` shows the port on
127.0.0.1 only; else `trialstop`, then STOP). `$T2/boot-1.log` shows the listen line, and
`grep -ciE "TypeError|SyntaxError|ReferenceError|Cannot find|unhandled"` gives 0. The two counts after the grep are 0
and 1. It must also show exactly these lines, and W6's grep selects no other. They are listed in the journal's
order, as measured on the 25 Sep copy (see "Rehearsed"). The day's copy is the authority. W6 expects the same lines
as this trial, except that the monthly line there reads `source=environment-file.`: the trial passes the setting in
the environment, and the service reads it from `.env` (`server/automatic-monthly-engagements.mjs:49-50`). That is
the one difference `chk journal` allows.
- `[monthly-engagements] configuration: AUTO_MONTHLY_ENGAGEMENTS_DISABLED; state=disabled; source=process-environment.`
  This is the first line of the grep;
- `[migration] 2026-09-drop-old-crm-page-keys: backup(s) written -> ...`, then `[migration] drop-old-crm-page-keys:
  removed the crm, activity and lost page keys from 21 position(s) [...]`;
- `[migration] 2026-09-drop-retired-capability-names: backup(s) written -> ...`, then `[migration]
  drop-retired-capability-names: examined 24 account(s) — no stored capability name outside the vocabulary; nothing
  to strip`. Any `account #<id>: dropped [...]` line is recorded (none on the 25 Sep copy);
- before the UID 1528 repair, its warnings (`server/index.js:8318-8329`), in this order:
  - 4 lines `[roles] UID 1537: <key> drifts from ALL_ACTIONS — missing [], extra [<the seven retired names>]`, one
    each for `admin`, `ceo`, `kozman.managing_partner` and `benchmark.managing_partner` (42 names each on the 25 Sep
    copy);
  - 19 pairs `[roles] UID 1528: <key> before = [...]` and `[roles] UID 1528: <key> dropping N unknown name(s) = [...]`,
    one pair per role row that lists a retired name. The N add up to 74, and the names dropped are exactly the seven
    retired names. The lists hold capability names only;
- `[roles] UID 1528: backup <DATA_DIR>/backups/roles.pre-uid1528-unknown-actions.<time>.json`, then
  `[roles] UID 1528: dropped 74 unknown name(s) across 19 role(s); re-checked after write — 0 remain. A second boot
  is a no-op.`;
- `[roles] UID 1537: repaired 4 full-access role(s) to equal full access (35 name(s)); re-read from disk after write
  — 0 drift, 0 off-by-default names, 0 integrity finding(s).`;
- `[roles] DRIFT: roles.json diverges from DEFAULT_ROLES (3): admin.allowedPages, ceo.allowedPages, coo.actions`
  (`:8413`), once on the 25 Sep copy, and as many times as B1 counted on the running 2a72930 (0 or 1). It predates
  the window (`:8171` says it has appeared on every boot so far). Record N and its list, which hold role keys and
  field names. The two builds compare against their own `DEFAULT_ROLES`, so N and the list can differ from B1's; the
  count is what B4 compares;
- `[role-split] applied: 20 position row(s); 22 account(s) on their own position row; 0 naming a row that does not
  exist.`;
- `[crm] rollout=admin — the CRM is visible to the Administrator only.`;
- `[crm] store=ready records=6 highWater=6`;
- `[crm] handover Odoo writes=off (CRM_HANDOVER_ODOO_WRITES is not exactly "on")`;
- `[crm] service templates: 4 with ids, 0 assigned now`. 4 is the number of templates in the store (3 real ones and
  `ZZQXJKW` on the 25 Sep copy): each template P1 enters before the window adds 1. `0 assigned now` does not change.
  A `duplicate id(s)` suffix or `ids NOT assigned` is a stop;
- `[crm] settings=ready rate=14`: the stored AED rate (14 as of 2026-09-24 on the 25 Sep copy; B6 prints the day's).
  `settings=unavailable` is a stop;
- `[crm] renewal-settings=ready floor=12 uplift=15 notice=60 (defaults)` (or `stored vN`, as P2);
- `[default-deny] writes: every request under the guarded prefixes whose method is not GET, HEAD or OPTIONS, from any
  caller but a firm-wide account, must reach the one registration of one of 85 declared route(s), or it is refused
  (SCOPE_FORBIDDEN_WRITE). HEAD gets the GET's read check.` This states the policy and is not an error; 2a72930
  prints it too, with its own route count. `errs` leaves it out (B1);
- `[route-authority] mode=report — 85 mutating route(s) on the router; declared 85 (capability=68 ownership=11
  public=5 unbuilt=1); undeclared 0; stale 0; duplicates 0; class disagreements 0; measurement=ready` (2a72930
  prints 92 and 75);
- `[default-deny] boot: 0 write registration(s) no non-firm-wide write can pass.`;
- `[odoo-write-gate] database=kozmandb; allowlist=[kozmandb]; verdict=PERMITTED; scheduled writes will run.`;
- `[scheduler] Daily overdue scan scheduled for <the next 09:00Z>` (`2026-09-25T09:00:00.000Z` on 25 Sep);
- then the listen line, which W6's grep does not select;
- 5 s after the listen line (5.00-5.02 s measured), `[monthly-engagements] startup trigger skipped:
  AUTO_MONTHLY_ENGAGEMENTS_DISABLED — automatic monthly engagement processing is explicitly disabled.` It is expected
  while the setting is off, and every boot before M1 prints it;
- no `ABORTED`, `store write FAILED`, `[account-sequence] MISSING` or `unavailable` line.

Then the tool on the trial's stores (the tool imports the staged tree):
```
chk after-a --data-dir "$T2/data" --backup-dir "$T2/data0" --model "$T/shared/company-role-model.mjs" --row 11 --row-state unchanged --expect-changed-records none
chk positions --data-dir "$T2/data" --model "$T/shared/company-role-model.mjs" --approved-table "$TABLE" --expect-crm-users 1,15,17,18 --expect-handover-users 1,15,17
chk reports --data-dir "$T2/data" --tree "$T" --company 1 --client 4 --engagement 3 --marked no --expect-deals -1 --expect-le -55000 --expect-funnel -1 --now <the planned T4 time, e.g. 2026-09-30T07:30:00Z>
chk eng3 --data-dir "$T2/data" --tree "$T" --engagement 3 --not-client 4
chk screen --tree "$T" --control-tree "$LIVE"
```
- Each prints `RESULT: ... 0 FAIL`. On the 25 Sep copy: `after-a` 20 PASS, `positions` 58 PASS, `reports` 17 PASS,
  `eng3` 16 PASS; `screen`'s 4 server rows pass (its bundle rows were not rehearsed: no `dist/` locally).
- `after-a`'s last `INFO` line names the stores the first boot rewrote: `role-migrations.json` and `roles.json`,
  plus `accounts.json` only if a name was stripped. The ledger goes from 15 ids to 17. No CRM record differs, no
  delivery row was added and no handover was started.
- `positions` gives 24 of 24 against the approved table. The CRM users are [1, 15, 17, 18], and the handover
  queue's users are [1, 15, 17].
- `reports` gives exactly `-1` deal and `-55000` LE in the revenue mix, `-1` in the funnel cohort and in every stage,
  and engagement 3 still in the mix (`expansion -> expansion`). Each stage's conversion is graded in both reports.
  On the 25 Sep copy the two percentage lines read: funnel `100%->100%` at every stage; shares `new_client 66%->0%`
  and `expansion 34%->100%`.
- **Stop** on any failure, or on any line that differs from the list above without an explanation.
- Nothing live has changed.

**B5. Rehearse the later boots (trial 2).** This boot runs on the same, already migrated, trial data, with the final
settings. It has no `ODOO_PASSWORD`, writes on and rollout all. Odoo is still dead. It loads the same loopback
preload (`trial()`, B4), in the same shell as B4 (it needs `trial` and `TRIAL_SECRET`; `loopcheck` and `trialstop` are in `vars.sh`):
```
trial CRM_ROLLOUT=all CRM_HANDOVER_ODOO_WRITES=on; sleep 12
loopcheck "$T2/boot-2.log"      # as at B4: the one 127.0.0.1:5199 line; 1; 1; ss: one LISTEN row, Local Address 127.0.0.1:5199 (record it)
sleep 14
```
- **Stop the trial, then STOP** on anything else from `loopcheck`, as at B4 (`trialstop`).

Check: `$T2/boot-2.log` shows (as S2's boot did on the 25 Sep copy, see "Rehearsed"):
- `[roles] UID 1528: examined 33 role(s) against 38 assignable name(s) — 0 unknown. Already normalised.` and
  `[roles] UID 1537: admin/ceo actions equal full access (35 name(s)) — 0 full-access drift; store integrity re-read
  from disk — 0 finding(s).`;
- no `[migration]` line at all;
- `[crm] rollout=all — the CRM is visible to every account holding a CRM capability.`, exactly once;
- `[crm] handover Odoo writes=on`, exactly once, and no `is not exactly` warning;
- the same `[role-split] applied: ...`, `[roles] DRIFT`, `[crm] store=`, `service templates`, `settings`,
  `renewal-settings`, `[default-deny] writes:`, `[route-authority]`, `[odoo-write-gate]` and `[scheduler]` lines as
  B4, the same monthly configuration line (`source=process-environment.`), and the startup-trigger line 5 s after
  listen;
- 0 error lines as in B4.

Then a dry run of W6's comparison on the host, with trial 2's lines standing in for boot A's. It proves, before
the window, that `$TOOLS` holds a `chk` with the journal mode, that it reads B4's saved lines and accepts them as the
trial's side, and that it grades: trial 2 is not boot A (writes on, rollout all, no migration lines), so it must
FAIL, with exit 1. The `sed` puts trial 2's monthly line in the host's form, as a journal holds it; without it, the
tool refuses the file as not a journal's (exit 2):
```
chk journal --expected "$OPS/trial-boot.lines" --actual <(grep -E "$SEL" "$T2/boot-2.log" | sed 's/; source=process-environment\.$/; source=environment-file./') --expected-data-dir "$T2/data" --actual-data-dir "$T2/data"; echo "exit=$?"   # FAIL rows, a RESULT line, exit=1
```
- Check: `exit=1`, a `RESULT: journal: n PASS, m FAIL` line with m of 1 or more, and `UNEXPECTED` rows among them.
  Record the `RESULT` line.
- **Stop** on `exit=2` (a `REFUSED:` or `COULD NOT READ:` line: a missing `$OPS/trial-boot.lines`, a typo, a
  `$TOOLS` copy without the journal mode) or `exit=0`: fix it here, where it costs nothing. At W6 the same exit 2
  would say nothing about boot A.

Then clean up, once trial 2 has ended (`timeout 25`):
```
ss -ltn | grep -c ':5199 '                                                  # 0: nothing listens on the trial's port
grep -lsF "DATA_DIR=$T2/data" /proc/[0-9]*/environ || echo none             # none: no process runs on the trial's data
rm -rf "$T2"; unset TRIAL_SECRET
```
The trial's command line is `node --import <the preload> server/index.js`: its data path lives only in its
environment (`DATA_DIR`) and its working directory, so `pgrep -f "$T2"` could never find it. The port and the
environment can (`trialstop` uses the environment too).

**Stop** on any difference. Rollback: `rm -rf "$T2"`.

**B5a. Rehearse the window's `.env` files on a copy.** This step runs every build, diff and count of W2, S1, S2 and
M1, for a recorded `false` and for a recorded `true`, on copies of the live file in `$OPS` (mode 600). It also runs
M1 from each file a rollback can leave live. It prints names, counts and the preflight's verdict, never a value:
```
R0="$OPS/env-rehearsal"; umask 077; rm -rf "$R0"
PF="$TOOLS/preflight/docs/deploy-auto-monthly-preflight.mjs"
for V in false true; do RR="$R0/$V"; mkdir -p "$RR"; echo "== recorded $V"
  sed -E "s/^AUTO_MONTHLY_ENGAGEMENTS_ENABLED=(true|false)$/AUTO_MONTHLY_ENGAGEMENTS_ENABLED=$V/" "$ENV_FILE" > "$RR/env.before"
  grep -cxE 'AUTO_MONTHLY_ENGAGEMENTS_ENABLED=(true|false)' "$RR/env.before"; grep -c '^AUTO_MONTHLY_ENGAGEMENTS_ENABLED' "$RR/env.before"   # 1 and 1
  sed 's/^AUTO_MONTHLY_ENGAGEMENTS_ENABLED=true$/AUTO_MONTHLY_ENGAGEMENTS_ENABLED=false/' "$RR/env.before" > "$RR/env.deploy"
  diff "$RR/env.before" "$RR/env.deploy" | grep -c '^[<>]'                              # false: 0; true: 2
  tail -c1 "$RR/env.deploy" | od -c | head -1                                          # ends in \n
  node -e 'const p=require(process.argv[1]).parse(require("fs").readFileSync(process.argv[2]));for(const k of ["ODOO_PASSWORD","ODOO_API_KEY"])console.log(k,!(k in p)?"absent":p[k]===""?"empty":"non-empty")' "$LIVE/node_modules/dotenv" "$RR/env.deploy"
  grep -v '^ODOO_PASSWORD=' "$RR/env.deploy" > "$RR/env.settings"; printf 'CRM_HANDOVER_ODOO_WRITES=on\n' >> "$RR/env.settings"
  diff "$RR/env.deploy" "$RR/env.settings" | grep '^[<>]' | sed -E 's/=.*/=/'           # "< ODOO_PASSWORD=" and "> CRM_HANDOVER_ODOO_WRITES="
  grep -c 'ODOO_PASSWORD' "$RR/env.settings"; grep -cx 'CRM_HANDOVER_ODOO_WRITES=on' "$RR/env.settings"   # 0 and 1
  cp "$RR/env.settings" "$RR/env.all"; printf 'CRM_ROLLOUT=all\n' >> "$RR/env.all"
  diff "$RR/env.settings" "$RR/env.all" | grep '^[<>]'                                  # "> CRM_ROLLOUT=all" only
  for f in env.deploy env.settings env.all; do echo "$f $(node "$PF" "$RR/$f" --expect=false 2>&1 | cut -c1-28)"; done   # PASS each
  if [ "$V" = true ]; then for f in env.all env.settings env.deploy; do
      sed 's/^AUTO_MONTHLY_ENGAGEMENTS_ENABLED=false$/AUTO_MONTHLY_ENGAGEMENTS_ENABLED=true/' "$RR/$f" > "$RR/final.$f"
      echo "M1 from $f: $(diff "$RR/$f" "$RR/final.$f" | grep -c '^[<>]') $(node "$PF" "$RR/final.$f" --expect=true 2>&1 | cut -c1-28)"; done   # 2 and PASS each
    cmp "$RR/final.env.deploy" "$RR/env.before" && echo "M1 after R-S1 gives env.before"; fi
done
rm -rf "$R0"
```
- Check: every count and line as commented, for both values. With `true`, M1 from each of the three files changes one
  line and passes `--expect=true`, and M1 after R-S1 gives back `env.before` exactly.
- **Stop** on anything else, or if the parse does not print `ODOO_PASSWORD empty` (or `absent`) and
  `ODOO_API_KEY non-empty`.
- **Rollback:** `rm -rf "$R0"`.

**The mark, the Reports route and the retire over HTTP: rehearsed locally, not on the host.** The host trial (B4,
B5) still sends only its two `curl`s. `tools/rehearse-switch-over.mjs` drove all three over HTTP through the switch
build's own `server/index.js`, on a copy of the 25 Sep stores (see "Rehearsed"). What it needed, as measured:
- `NODE_ENV=production`, and `X-Forwarded-Proto: https` on every request, because the production session cookie is
  `secure` (`:2459`, trust proxy `:478`). Sign-in is local (`POST /integrations/odoo/signin` checks `accounts.json`,
  `server/index.js:7387`);
- two trial accounts with passwords random per run, #1 and a handover-queue holder (#15), written into the temp copy
  while no server ran. The same step replaces every other password hash with an unusable one and nulls every
  invitation and reset token, so the copy keeps no person's credential; it changes nothing else. No account is
  seeded, so no third data copy is needed: `positions` still gave 58 PASS and 24 of 24. Every server bound
  127.0.0.1 only (`tools/live/preload-loopback.mjs`, the preload B4 and B5 load on the host, rebinds the app's
  port-only listen, and each boot grades the bound address before any request);
- the mark's exact body, the one the Clients tab sends: `{version, excludeFromFigures}`
  (`src/components/views/CrmHubView.jsx:159`). On the copy, `{version:3, excludeFromFigures:true}` answered 200.
What still stands in for a host run:
- the tool computes the mark's effect on the Reports from the deployed module, on the day's copy (B4);
- T3 and T4 check the store and the screen after the real press;
- the retire's refusals, `PROJECT_UNREADABLE` included, are rows of the round-8 matrix (`docs/crm-r8-matrix.mjs`),
  and T5 lists the stop for each. The local rehearsal ran only the accepted retire.

**B6. The pre-window read of the live stores.** It is read-only, so reading while the service runs is safe:
```
chk pre --data-dir "$DATA" --tree "$T" --engagement 3 --client 4 --row 11 --test-service ZZQXJKW
```
Expect, as on 25 Sep (`RESULT: pre: 10 PASS, 0 FAIL`):
- engagement 3: client 1 (not #4); active; handover queued with Project Manager #4 and 0 attempts. Its stored
  outcome is `ODOO_WRITES_OFF`: it waits for the switch, and once writes are on the Handover tab offers Start
  (`src/components/views/CrmHandover.jsx:102`, `:450`; S1);
- client #4: archived, with no `excludeFromFigures` key; version 3;
- opportunity 5 and engagement 6: 55,000 EGP;
- row 11: CRM row; active; project 88; not retired. Its engagement names it back, and its handover is done;
- rows 4-10: active retainers (projects 73-79);
- no handover in progress; the recovery store `{version:1, initialized:true}` with ledger `[]`;
- the template list P1 needs (on 25 Sep: 4 templates, 3 offered; `ZZQXJKW` archived), and the renewal settings P2
  needs (on 25 Sep: `absent: the defaults apply`). The AED rate (14 as of 2026-09-24) is B4's `settings=ready` figure;
- 21 role rows listing a retired page key, 19 listing 74 retired names, and 0 accounts naming one;
- `role-migrations.json`: 15 ids, no round-7 id; sequences: engagement 11, CRM 6, account 24.

**Stop** if engagement 3's client is #4, if a handover is in progress, or if row 11 is already retired or not a CRM
row.

**B7. Report to the operator.** Report B1-B6 (B5a included) with ids, counts and UTC times, and the planned slot.
**Wait for Go 1.**

## Go 1: backups and the swap

Start every shell with `. /home/ubuntu/kozman-ops/switch-over/vars.sh; set -o pipefail`.

**W1. The window's names, the Odoo dump and the current build**, while 2a72930a still serves. First, is B4 still
the day's? Each comparison prints no diff, then its `as at B4` line:
```
counted "$DATA" | diff "$OPS/counted-stores.b4" - && echo "counted stores: as at B4"
{ envnames; adminseed; } | diff "$OPS/env-state.b4" - && echo ".env state: as at B4"
```
- **On any difference, stop here** (nothing has changed yet): a store a selected line counts, or the `.env` state,
  changed after B4's copy, so W6 would compare boot A with a stale trial and fail (R-A). Run B4 and B5 again, then
  W1 from its start. The diff shows store names and hashes, or names and states, only.
- A password reset, a password change or a sign-in that updates an account rewrites `accounts.json`. That changes no
  selected line, but it stops W1 all the same: a false stop that costs one B4 and B5 run and changes nothing live.

Then:
```
STAMP=$(date -u +%Y%m%dT%H%M%SZ); RB=/home/ubuntu/kozman-rollback/$STAMP-before-$SHORT; PARK=$D/$STAMP-pre-swap-$PREV
printf 'STAMP=%s\nRB=%s\nPARK=%s\n' "$STAMP" "$RB" "$PARK" >> "$OPS/vars.sh"; umask 077; mkdir -p "$RB"
cp -p "$OPS/trial-boot.lines" "$RB/trial-boot.lines"
test "$(wc -l < "$RB/trial-boot.lines")" = "$(cat "$OPS/trial-boot.count")" && echo "trial lines: $(cat "$OPS/trial-boot.count"), B4's count"   # else stop
PGU=$(docker exec odoo19_db printenv POSTGRES_USER 2>/dev/null || echo odoo)
docker exec odoo19_db pg_dump -U "$PGU" kozmandb | gzip > "$RB/odoo-kozmandb-$STAMP.sql.gz"; echo "pipe=$?"
gzip -t "$RB/odoo-kozmandb-$STAMP.sql.gz" && zcat "$RB/odoo-kozmandb-$STAMP.sql.gz" | tail -n 12 | grep -c 'PostgreSQL database dump complete'
zcat "$RB/odoo-kozmandb-$STAMP.sql.gz" | tail -n 12 | grep -c '^\\unrestrict '                 # as B1 recorded (1 or 0)
stat -c %s "$RB/odoo-kozmandb-$STAMP.sql.gz"
tar -czf "$RB/tree-$PREV.tar.gz" --exclude=./node_modules -C "$LIVE" . && tar -tzf "$RB/tree-$PREV.tar.gz" | wc -l
```
- Check: the trial lines' count equals B4's (the line prints it; W6's `RESULT` must show that many `PASS`). `pipe=0`
  (with `pipefail`, a failed `pg_dump` fails the pipe). The first count is 1, and the second equals
  B1's. The last 12 lines are read, not 3: from pg_dump 15.14 on, a `\unrestrict <key>` line and a blank line
  follow the "dump complete" comment (B1 measured this `pg_dump`'s ending).
- The size is about 2.8 MB: 2,796,759 and 2,799,018 bytes on 24 Sep. The tarball lists the tree.
- The current build is kept three ways:
  - this tarball, which includes `dist/` and the untouched `.env`;
  - the parked tree (W5);
  - the 2a72930a artifact, if it is still in `$D`.
- Record the dump's UTC time. **This is the Odoo backup** of item 2. The repo has no restore procedure for it
  (`docs/deploy-runbook.md` "No Odoo delete ..."), so it is a last resort, applied by the operator.
- **Stop** on any failure. Nothing has stopped.
- **Rollback:** none needed. Keep the files.

**W2. Record the monthly setting** (`docs/deploy-runbook.md`, "Record the setting before you change anything"):
```
cp -p "$ENV_FILE" "$RB/env.before"; chmod 600 "$RB/env.before"
grep -cxE 'AUTO_MONTHLY_ENGAGEMENTS_ENABLED=(true|false)' "$RB/env.before"     # 1
grep -c '^AUTO_MONTHLY_ENGAGEMENTS_ENABLED' "$RB/env.before"                    # 1
grep -xE 'AUTO_MONTHLY_ENGAGEMENTS_ENABLED=(true|false)' "$RB/env.before"       # the line: record the value
printf 'AUTO_MONTHLY_BEFORE=%s\n' <true|false> >> "$OPS/vars.sh"; . "$OPS/vars.sh"
sed 's/^AUTO_MONTHLY_ENGAGEMENTS_ENABLED=true$/AUTO_MONTHLY_ENGAGEMENTS_ENABLED=false/' "$RB/env.before" > "$RB/env.deploy"
diff "$RB/env.before" "$RB/env.deploy" | grep -c '^[<>]'                         # 0 if false, 2 if true
cp "$RB/env.deploy" "$ENV_FILE"; cmp "$RB/env.deploy" "$ENV_FILE"
```
- Check: slot A expects `false`, and slot B expects `true`.
- The live file now holds `env.deploy`. The running process reads `.env` only at boot, so nothing changes for it.
  Any start of a tree from here on reads `env.deploy`, unless the file is restored first.
- The parked tree will therefore hold `false`. R-A comes back with monthly disabled until its step 8. The W4 and W5
  rollbacks restore `env.before` before their start, because the old tree never stopped being the live one.
- **Stop** and ask on anything but one exact `true` or `false` line. The running service already treats anything
  else as disabled.
- **Rollback:** `cp "$RB/env.before" "$ENV_FILE"; cmp "$RB/env.before" "$ENV_FILE"`.

**W3. Carry the `.env`, then the pre-swap gates**, on the staged tree:
```
cp -p "$ENV_FILE" "$T/.env"; chmod 600 "$T/.env"; cmp "$ENV_FILE" "$T/.env"
grep -cE '^(CRM_ROLLOUT|CRM_HANDOVER_ODOO_WRITES)=' "$T/.env"                    # 0: admin-only, writes off
bash "$T/docs/deploy-bundle-gate.sh" "$T" "$T/.env"                              # BUNDLE GATE: PASS
node "$TOOLS/preflight/docs/deploy-auto-monthly-preflight.mjs" "$T/.env" --expect=false   # AUTO MONTHLY PREFLIGHT: PASS
```
- The gate's `SKIP ODOO_PASSWORD set but empty — NOT CHECKED` row is expected (the line S1 removes). A SKIP is not a
  failure.
- **Stop** on a gate FAIL ("do not swap"), or on a preflight FAIL.
- **Rollback:** `rm -f "$T/.env"`, then W2's rollback.

**W4. Stop, then copy the stores and read them back.** The service is down from here until W6's listen line. W4, W5
and W6 are separate blocks, each checked by hand, so plan a few minutes (5 at most) of downtime:
```
sudo systemctl stop kozman-dashboard.service; date -u +%FT%TZ
test -d "$DATA/backups" && echo "backups: present" || echo "backups: absent"      # record it: W7 expects it
cp -a "$DATA" "$RB/data"
node "$T/docs/deploy-store-readback.mjs" compare "$DATA" "$RB/data"
counted "$RB/data" | diff "$OPS/counted-stores.b4" - && echo "counted stores: as at B4"   # W1's check again, on the stopped copy
```
- Check: "N of N store(s) match" (23 of 23 at GO 1, 24 Sep; 25 of 25 at Go 1, 25 Sep: F2a's count, hidden store included). The list includes `account-sequence.json`,
  `engagement-sequence.json` and `crm-sequence.json`.
- The `backups:` record is taken here, just before the copy W7 compares against (a record from B4 could be hours
  old). `backups: absent` is not a stop: boot A creates the folder, and W7 then prints `new store: backups`.
- The copy is taken after the stop, so no write can fall between the copy and the swap.
- The `counted` diff repeats W1's check on the stopped copy: a counted store written between W1 and the stop (the
  old tree still served) would make W6 compare boot A with a stale trial. On a difference, take the rollback below,
  then run B4 and B5 again before a new Go 1.
- **Stop** on any failure.
- **Rollback (the old tree never stopped being live):** the old tree starts on `env.before`, which it booted on
  before the window. W2 left `env.deploy` in the file, so restore `env.before` first:
  ```
  cp "$RB/env.before" "$ENV_FILE"; cmp "$RB/env.before" "$ENV_FILE"
  pf "$AUTO_MONTHLY_BEFORE"                                                          # PASS: the kept copy, the recorded state
  PRE=$(systemctl show -p InvocationID --value kozman-dashboard); sudo systemctl start kozman-dashboard.service
  ```
  Then run W6's wait loop, and check:
  - `test "$(mstate)" = "$(mwant)" && echo "state as recorded"` prints `state as recorded`;
  - with `AUTO_MONTHLY_BEFORE=false`, `trig` prints the skipped line. With `true`, wait 20 s: the journal then shows
    no `startup trigger skipped`, `materialize failed` or `Monthly engagements run failed` line;
  - `guard "$PREV"` passes.

  Then `rm -f "$T/.env"`, and F3. Nothing is discarded. Never between 08:30 and 09:30 UTC (Timing).

**W5. Swap and stamp:**
```
SWAPPED=no
if mv "$LIVE" "$PARK"; then
  if mv "$T" "$LIVE"; then SWAPPED=yes; echo "SWAPPED"
  else mv "$PARK" "$LIVE" && echo "STOP: the staged tree did not move; the old tree is back in place" \
    || echo "STOP: the old tree did NOT move back: it is at PARK and LIVE is missing; ask before anything else"; fi
else echo "STOP: the live tree did not move; nothing moved"; fi
[ "$SWAPPED" = yes ] && bash "$LIVE/docs/deploy-write-stamp.sh" "$SHORT" "$FULL" "kozman-$SHORT.tar.gz" "$(cut -d' ' -f1 "$D/kozman-$SHORT.tar.gz.sha256")" "$PREV_FULL" deployed
[ "$SWAPPED" = yes ] && grep -qx "short=$SHORT" "$LIVE/DEPLOYED_SHA" && sed -n 's/^sha=//p' "$PARK/DEPLOYED_SHA"    # the second prints PREV_FULL
[ "$SWAPPED" = yes ] && { printf 'SWAP="%s"\n' "$(date -u '+%F %T')" >> "$OPS/vars.sh"; . "$OPS/vars.sh"; echo "$SWAP"; }   # the swap time, UTC
```
- **Stop** on a `STOP:` line, or if the stamp does not read `$SHORT`. After a `STOP:` line nothing else in the block
  runs: no stamp is written and no `SWAP` is recorded. The lines are written for pasting into the shell, so a failed
  move ends the block by its checks, not by `exit`, which would close the session.
- A `STOP:` saying the old tree is back: check `grep -qx "short=$PREV" "$LIVE/DEPLOYED_SHA"`, then take W4's
  rollback from its `cp "$RB/env.before"` on. A `STOP:` from the first move changed nothing: the same.
- `STOP: the old tree did NOT move back`: `$LIVE` does not exist and the service is stopped. Start nothing. Move
  `$PARK` back to `$LIVE` by hand once the cause is known, then the check above, then W4's rollback.
- **Rollback (the new tree has not run; the service is still stopped from W4):** `mv "$LIVE" "$T"; mv "$PARK" "$LIVE"`,
  then `grep -qx "short=$PREV" "$LIVE/DEPLOYED_SHA"` (the parked stamp still reads 2a72930a). Then W4's rollback,
  from its `cp "$RB/env.before"` on: restore `env.before`, `pf "$AUTO_MONTHLY_BEFORE"`, start, the state check,
  `trig` or the 20 s wait, the guard with `$PREV`, `rm -f "$T/.env"` and F3. The stores are untouched.

**W6. Boot A: start the switch-over build.** `CRM_ROLLOUT` is unset and writes are off:
```
PRE=$(systemctl show -p InvocationID --value kozman-dashboard); sudo systemctl start kozman-dashboard.service
for i in $(seq 1 60); do INV=$(systemctl show -p InvocationID --value kozman-dashboard); [ -n "$INV" ] && [ "$INV" != "$PRE" ] && J | grep -F "running on http" > /dev/null && break; sleep 1; done; date -u +%FT%TZ
trig                                                                               # the startup-trigger line, 5 s after listen
J | grep -E "$SEL" > "$RB/bootA.lines"; cut -c1-240 "$RB/bootA.lines"               # W6's grep (vars.sh): saved, then shown
grep -c '^\[monthly-engagements\] configuration:' "$RB/bootA.lines"                  # 1: one configuration line
grep -cx '\[monthly-engagements\] configuration: AUTO_MONTHLY_ENGAGEMENTS_DISABLED; state=disabled; source=environment-file\.' "$RB/bootA.lines"   # 1: the one W2 wrote
chk journal --expected "$RB/trial-boot.lines" --actual "$RB/bootA.lines" --expected-data-dir "$T2/data" --actual-data-dir "$DATA"; echo "exit=$?"
J | grep -cE 'ABORTED|store write FAILED|\[account-sequence\] MISSING|unavailable'   # 0
```
- Check: a new invocation printed the listen line within 60 s, `trig` found its line, boot A printed exactly one
  monthly configuration line and it is the one W2 wrote, read from `.env` (both counts 1), and `chk journal` gives `exit=0` and
  `RESULT: journal: n PASS, 0 FAIL`, with n B4's line count (W1 printed it): every line of the trial is in the
  journal, and no journal line is left over. That is the B4 list, line for line. The tool normalises times, pids,
  ports, the two data folders (the trial's `$T2/data`, the host's `$DATA`) and the stamps in backup file names, and
  allows one difference, written down in it: the monthly line's `source=environment-file.` here against
  `source=process-environment.` in the trial (B4). Its last `INFO` line prints the scheduler time: record it. The
  last count is 0.
- `trig` runs before the read because the startup-trigger line is printed 5 s after the listen line
  (`server/index.js:10666`), and the loop stops at the listen line.
- The rehearsal measured about 1.1 s from the start to the listen line and 5.00 s more to the startup-trigger line,
  on Node 24 locally (see "Rehearsed"). The host is slower or faster; the 60 s and 15 s limits stand.
- **Stop, then R-A**, on:
  - no new invocation or listen line;
  - either monthly count not 1: boot A did not print exactly one configuration line, or did not read the setting
    from `.env` as W2 wrote it (`env.deploy`);
  - **the tool's `FAIL`**: `exit=1`, any `FAIL` row (a trial line missing) or `UNEXPECTED` row (a journal line the
    trial did not print), or a `RESULT` with 1 or more `FAIL`. An empty `$RB/bootA.lines` is graded the same way
    (every trial line `FAIL`s). This covers every line of the B4 list: a `[migration] ... ABORTED`, an
    `[account-sequence] MISSING`, a `[role-split]` other than `applied: ...`, a `[crm] store=unavailable` or
    `settings=unavailable`, or a `service templates` line with `duplicate id(s)` or `ids NOT assigned` is a line the
    trial did not print. There is no "explain and go on": a difference the day's data explains means B4 was stale
    (W1 checks it; B4 says when to run it again);
  - any exit other than 0, 1 or 2;
  - the last count above 0. It reads the whole journal, not only `SEL`'s prefixes, so such a line under any other
    prefix is caught too.
- **`exit=2` is not R-A:** the tool refused or could not read before grading anything (a `REFUSED:` or
  `COULD NOT READ:` line): a missing or mistyped file, the two files swapped, `$T2` or `$DATA` unset in this shell (a
  shell that did not source `vars.sh`), or a `$TOOLS` copy without the journal mode. It says nothing about boot A.
  Fix the invocation and run `chk journal` again; B5's dry run already proved the tool and B4's file on this host.
  The two monthly counts above already checked boot A's own side (one configuration line, the one W2 wrote), so a
  refusal that names `--actual` means the wrong file was given.
- If `trig` prints `NO STARTUP-TRIGGER LINE`, read the journal once more before deciding
  (`J | grep -c '^\[monthly-engagements\] startup trigger'`), then save the lines and run `chk journal` again.

**W7. Boot guard, read-back and the public check:**
```
guard "$SHORT"                                                                     # BOOT GUARD: PASS
node "$LIVE/docs/deploy-store-readback.mjs" deployed "$LIVE" "$DATA" "$RB/data"    # DEPLOYED READ-BACK: PASS
for f in $(ls -1A "$DATA"); do test -e "$RB/data/$f" || echo "new store: $f"; done  # none, or only "new store: backups" (W4)
for i in 1 2 3; do curl -s -o /dev/null -w '%{http_code} ' "$PUB/"; sleep 2; done; echo   # 200 200 200
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:5000/integrations/odoo/me # 401
systemctl show kozman-dashboard -p NRestarts --value                              # 0
```
The guard does not read the CRM, migration or monthly lines. W6 is their only check.

The `new store` line depends on W4's `backups:` record, taken just before the copy it compares against. With
`present`, it prints nothing. With `absent`, boot A made `$DATA/backups` for its three backups, so it prints exactly
`new store: backups`. In the rehearsal the copy held no `backups/` folder, and this is what it printed. Any other
`new store` line is a failure.

**Stop, then R-A**, on any failure.

**W8. The stores after boot A** (the tool imports the deployed tree):
```
chk after-a --data-dir "$DATA" --backup-dir "$RB/data" --model "$LIVE/shared/company-role-model.mjs" --row 11 --row-state unchanged --expect-changed-records none
chk positions --data-dir "$DATA" --model "$LIVE/shared/company-role-model.mjs" --rollout admin --expect-crm-users 1 --expect-handover-users 1
chk screen --tree "$LIVE" --control-tree "$PARK"
```
- Check: all three give `0 FAIL` (on the 25 Sep copy: `after-a` 20 PASS, `positions` 49 PASS; `screen` as at B4):
  - retired names and page keys are gone from every role row and account;
  - the ledger holds the copy's ids plus exactly the two round-7 ids;
  - boot A's three backups exist;
  - rows 4-10 and row 11 equal the copy;
  - no CRM record differs from the copy, no delivery row was added, and no handover was started;
  - with rollout admin, only #1 reaches the CRM;
  - no old route, page or bundle string is left, and the parked tree's control finds them.
- **Stop, then R-A**, on any failure.

**W9. The operator's sign-in check.** The operator signs out and back in. Sessions are file-backed and survive
restarts. Then:
```
K=$(date -u -d "$SWAP" +%Y%m%d%H%M%S)
sudo cat /var/log/nginx/access.log.1 /var/log/nginx/access.log 2>/dev/null | awk -v k="$K" '{t=substr($4,2); split(t,a,/[\/:]/);
  m=index("JanFebMarAprMayJunJulAugSepOctNovDec",a[2]); if(!m) next; key=sprintf("%04d%02d%02d%02d%02d%02d",a[3],(m+2)/3,a[1],a[4],a[5],a[6]);
  if(key>=k){sub(/\?.*/,"",$7); print $4, $6, $7, $9}}' > "$RB/nginx-since-swap.txt"
grep 'POST /integrations/odoo/signin' "$RB/nginx-since-swap.txt" | tail -3            # the sign-in: 200
awk '{print $4}' "$RB/nginx-since-swap.txt" | sort | uniq -c                          # by status; no 5xx
errs | wc -l                                                                          # 0
errs | sed -E 's/^(\[[A-Za-z0-9 _-]+\]).*/\1/; t; s/.*/(no prefix)/' | sort | uniq -c   # only if the count is not 0
```
- Check: the sign-in gives 200 and there are 0 5xx. `errs` counts 0 error lines since the swap. NRestarts is 0 (W7's
  command). The rehearsal's boots each printed one error-like line, the `[default-deny] writes:` policy line, which
  `errs` leaves out (B1); with it left out, each boot counted 0.
- Record counts only: an error line can carry a name. So `errs` is only counted, and on a count above 0 only its
  bracketed prefixes are printed. Print a whole line only when the operator asks, and redact it.
- nginx rotates at 00:00 UTC, which is why `access.log.1` is read too.
- **This completes item 3.** Previous deploys completed at 22:35:39Z, 00:02:29Z and 20:53:11Z.
- **Stop:** R-A, on the operator's word.

**W10. Report to the operator.** Report W1-W9 with times and counts. **Wait for Go 2.**
- Go 2 follows in the same slot. Staff have had no CRM since W6 (P4), and no CRM opens for them until S2.
- **The limit:** Go 2 starts within 1 hour of this report (P5 may set another limit). If it has not started by then,
  the operator decides in writing:
  - R-A: the old CRM comes back, and every store write since W4 is discarded, staff's included. That cost grows
    with every minute of the gap;
  - or a new time for Go 2 within the same slot. Staff are told.
- If the window stops here with boot A kept, it still ends at the recorded monthly state: M1 with
  `M1_FROM=env.deploy`.

## Go 2: test data, server settings, open the CRM

### Test data (after boot A; writes still off; the CRM still Administrator-only)

**T1. Engagement 3's client is not #4.**
```
chk eng3 --data-dir "$DATA" --tree "$LIVE" --engagement 3 --not-client 4
chk pre --data-dir "$DATA" --tree "$LIVE" --engagement 3 --client 4 --row 11 --test-service ZZQXJKW
```
- Check: `eng3` is all PASS (16 on the 25 Sep copy). Engagement 3's client is #1, so marking #4 cannot leave the real
  deal out of the figures. `pre` shows the same facts as B6 (10 PASS).
- **Stop** if engagement 3's client is #4, or if client #4 holds any engagement or opportunity but 5 and 6.
- **Rollback:** none (read-only).

**T2. The prediction, and a copy of the CRM store before the mark:**
```
cp -p "$DATA/crm-records.json" "$RB/crm-records.pre-mark.json"
chk reports --data-dir "$DATA" --tree "$LIVE" --company 1 --client 4 --engagement 3 --marked no --expect-deals -1 --expect-le -55000 --expect-funnel -1
```
- Check: `0 FAIL` (17 PASS), as in B4. Record its two `revenue mix` lines (25 Sep: 2 deals and 83,000 LE with #4
  counted, `new_client 1/55000` and `expansion 1/28000`; 1 deal and 28,000 LE left out) and its two percentage lines:
  - `funnel percentages as Reports shows them` (25 Sep: `100%->100%` at every stage after the first);
  - `revenue-mix shares as Reports shows them` (25 Sep: `new_client 66%->0%`, `expansion 34%->100%`, the other two
    `0%->0%`).
  Each side reads `counted -> left out`.
- The audit reader used here, at T3 and at T5 is `aud`, defined in `vars.sh` (B1), so every shell that sources it
  has it. It prints the entry's time and facts, which hold ids and keys only:
  ```
  aud "updated CRM client #4"                                                          # record the answer
  ```
  Run literally on the 25 Sep copy, it printed the supervised session's archive:
  `2026-09-24T23:49:00.147Z {"recordId":4,"companyId":1,"changed":["archived"]}`.
- The Administrator opens CRM, then Reports (company Kozman), and records what is shown:
  - the revenue mix: each category's deals, total and percentage;
  - the funnel: the cohort, each stage's count, and each stage's percentage (the first stage shows none).
  The percentages must equal the `counted` side of the tool's two percentage lines. The rehearsal read the route the
  screen reads (`GET /integrations/crm/reports?companyId=1`, 200): cohort 2 and every stage 2, and its figures and
  percentages equal the tool's `counted` side.
- **Stop** on any FAIL, or if a percentage on the screen differs from the tool's. Rollback: none.

**T3. Mark client #4 in the app**, as the Administrator: CRM (Kozman), then Clients.
- Tick **Show archived**: client #4 is archived, so it is hidden without it.
- On client #4's row, press **Leave out of figures**.
- Check:
  - the button now reads **Count in figures**;
  - no error is shown;
  - `aud "updated CRM client #4"` now prints a time after the press, with the facts
    `{"recordId":4,"companyId":1,"changed":["excludeFromFigures"],"excludeFromFigures":true}`.
- The press sends `PATCH /integrations/crm/clients/4` with `{version, excludeFromFigures}`
  (`src/components/views/CrmHubView.jsx:159`). In the rehearsal, `{version:3, excludeFromFigures:true}` answered 200,
  the version went from 3 to 4, and the audit entry had exactly those facts, by #1. The mark made no Odoo call.
- **Stop** if the button is missing (not the exact Administrator, or not a round-8 build) or on any error.
- **Rollback:** the same row's **Count in figures**. It is safe on both builds: 2a72930 ignores the key.

**T4. Read the Reports back:**
```
chk reports --data-dir "$DATA" --tree "$LIVE" --company 1 --client 4 --engagement 3 --marked yes --expect-deals -1 --expect-le -55000 --expect-funnel -1 --before-records "$RB/crm-records.pre-mark.json"
```
- Check: `0 FAIL` (21 PASS on the 25 Sep copy):
  - client #4 is marked in the store;
  - with it left out, the revenue mix loses exactly 1 deal and 55,000 LE, and the funnel cohort and every stage lose
    exactly 1;
  - lost, lapsed, renewals, services per client and the Dubai section are unchanged;
  - engagement 3 is still in the figures, in the same category;
  - in both reports, each funnel stage's conversion equals its count over the stage before, and the revenue-mix
    shares add up to 100 within the rounding;
  - only client #4 differs from the pre-mark copy, and only in `excludeFromFigures`, `version` (+1), `updatedAt` and
    `updatedByAccountId`;
  - the pre-mark copy's Reports equal the store's with the mark undone.
- In the app, Reports shows one deal and 55,000 LE fewer in the revenue mix than at T2, and a cohort one smaller.
  Record both, and the percentages shown. The mix percentages and the funnel percentages must equal the `left out`
  side of the tool's percentage lines (on the 25 Sep copy: `new_client` 0%, `expansion` 100%; each stage 100%).
- In the rehearsal the route answered 1 deal and 28,000 LE (`expansion 1/28000`), cohort 1 and every stage 1:
  exactly 1 deal, 55,000 LE and 1 per stage fewer than at T2, with engagement 3 still in `expansion`. Its figures and
  percentages equal the tool's `left out` side.
- **Stop** (T3's rollback, then report) on any FAIL, or if a figure or percentage on the screen differs from the
  tool's.

**T5. Retire delivery row 11** (the round-8 route; see P5 for why not the button).
- First, W8's `after-a` line with client 4's mark allowed still passes (20 PASS on the 25 Sep copy):
  `chk after-a --data-dir "$DATA" --backup-dir "$RB/data" --model "$LIVE/shared/company-role-model.mjs" --row 11 --row-state unchanged --expect-changed-records client:4`.
- Then, in the Administrator's signed-in browser tab on the app's own address, the developer console runs:
  ```js
  await fetch("/integrations/crm/delivery-rows/11/retire", { method: "POST", credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reason: "Supervised handover test row; its Odoo project 88 was removed on 24 Sep" }) })
    .then(async (r) => `${r.status} ${await r.text()}`)
  ```
- Expected: `200 {"ok":true,"row":{"id":11,"status":"completed","retired":true,"projectId":88},"deliveryCheckRecorded":true}`.
  The rehearsal got exactly this answer.
- The route signs in to Odoo and makes one read of project 88, so it works with writes off. Measured against the
  mock: one `authenticate` and one `project.project.read [[88]]` (fields `id` and `active`, `active_test` false), and
  no write.
- The rehearsal sent its own reason text, not this one. Both are under 200 characters. The reason is stored in the
  `retired` stamp, and nothing checks its wording.
- Check:
  ```
  chk after-a --data-dir "$DATA" --backup-dir "$RB/data" --model "$LIVE/shared/company-role-model.mjs" --row 11 --row-state retired --expect-changed-records client:4,engagement:6
  J | grep -c 'could not record it'                                                   # 0
  aud "retired CRM delivery row #11"                                                  # a time after the call; projectState missing
  ```
  - `after-a` gives 21 PASS on the 25 Sep copy. The rehearsal's `aud` printed the facts
    `{"engagementId":11,"crmEngagementId":6,"statusBefore":"active","statusAfter":"completed","projectId":88,"projectState":"missing"}`.
  - Row 11 is `completed`, with a `retired` stamp: by #1, `statusBefore` active, project 88 `missing`.
  - Every other key is as in the copy, and rows 4-10 are unchanged.
  - Engagement 6 records `handover.deliveryCheck` RETIRED for row 11.
  - The CRM records that differ from the copy are exactly client 4 and engagement 6. No delivery row was added, and
    no handover was started. The CRM is still Administrator-only here, so nothing else can have changed a record.
- **Stop** (and writes stay off) on:
  - 409 `PROJECT_UNREADABLE`: Odoo could not be read. Fix Odoo reachability and repeat;
  - 409 `ROW_NOT_STALE`: project 88 exists and is active, which contradicts the session record. Investigate;
  - 409 `HANDOVER_NOT_DONE` or `ROW_ALREADY_RETIRED`, 403 or 404: report.
- **Rollback:** there is no un-retire route, and none is needed.
  - A completed, retired row is the intended end state, and 2a72930 reads it as a completed row.
  - Only row 11 and engagement 6's `deliveryCheck` changed.
  - Restoring them means R-A's whole-store restore.

### Server settings (item 5)

**S1. Remove the empty `ODOO_PASSWORD` line and turn Odoo writes on, in one restart.**

*Why one restart:* the removal cannot change authentication, because the value is empty. The parse below is a stop
before the `cp`: it must count 2 (`ODOO_PASSWORD empty`, or `absent` when B1 found no line, and
`ODOO_API_KEY non-empty`). Removing a non-empty password would switch the credential from the password to
`ODOO_API_KEY`. B1 ran the same check on the live file.
- The server reads `ODOO_PASSWORD` in two places only:
  - the secret list (`server/index.js:110`), whose values under 8 characters are dropped;
  - `odooPassword()` (`:3174-3176`), which returns `ODOO_PASSWORD || ODOO_API_KEY || ""`.
- An empty value and an absent key both fall through to `ODOO_API_KEY`, which the service and the tools already
  authenticate with (the 24 Sep record).
- dotenv loads without override (`:69`), and the unit sets no `ODOO_*` (B1).
- A separate restart would add a restart and no information. S1's rollback restores both lines at once.

Do:
```
tail -c1 "$RB/env.deploy" | od -c | head -1                                       # ends in \n; stop otherwise
grep -c 'ODOO_PASSWORD' "$RB/env.deploy"; grep -c '^ODOO_PASSWORD=' "$RB/env.deploy"   # 1 and 1
node -e 'const p=require(process.argv[1]).parse(require("fs").readFileSync(process.argv[2]));for(const k of ["ODOO_PASSWORD","ODOO_API_KEY"])console.log(k,!(k in p)?"absent":p[k]===""?"empty":"non-empty")' "$LIVE/node_modules/dotenv" "$RB/env.deploy" | grep -cxE 'ODOO_PASSWORD (empty|absent)|ODOO_API_KEY non-empty'   # 2: stop here otherwise
grep -v '^ODOO_PASSWORD=' "$RB/env.deploy" > "$RB/env.settings"; printf 'CRM_HANDOVER_ODOO_WRITES=on\n' >> "$RB/env.settings"
diff "$RB/env.deploy" "$RB/env.settings" | grep '^[<>]' | sed -E 's/=.*/=/'       # "< ODOO_PASSWORD=" and "> CRM_HANDOVER_ODOO_WRITES="
grep -c 'ODOO_PASSWORD' "$RB/env.settings"; grep -cx 'CRM_HANDOVER_ODOO_WRITES=on' "$RB/env.settings"; grep -c '^CRM_HANDOVER_ODOO_WRITES' "$RB/env.settings"   # 0, 1, 1
cp "$RB/env.settings" "$ENV_FILE"; cmp "$RB/env.settings" "$ENV_FILE"
pf false                                                                          # AUTO MONTHLY PREFLIGHT: PASS
restart_wait                                                                      # record the time
trig; mstate                                                                      # the skipped line; disabled
J | grep -E '^\[(crm|roles|migration|role-split|monthly-engagements|odoo-write-gate|scheduler)\]' | cut -c1-240
guard "$SHORT"
```
Check:
- the journal shows exactly one `[crm] handover Odoo writes=on`, and no `is not exactly "on"` warning;
- it also shows `[crm] rollout=admin ...`, `[crm] store=ready ...`, `[role-split] applied: ...`, the UID 1528
  `Already normalised.` line, no `[migration]` line, `state=disabled`, and the write gate `PERMITTED` for `kozmandb`;
- `BOOT GUARD: PASS`;
- Odoo authentication works: in CRM, Workload (Kozman), the pool shows #3 and #4 linked, with no "cannot see the
  company" note;
- the Handover tab shows no writes-off banner, and engagement 3's row offers Start. **Do not press it.**

Rehearsed (see "Rehearsed"; the settings passed in the environment, with no `ODOO_PASSWORD` key at all, and the
monthly line read from a one-line dotenv file, as the host reads it from `.env`):
- the journal gave every line above: `[crm] handover Odoo writes=on` once with no warning; `rollout=admin`;
  `store=ready records=6 highWater=6`; the same `[role-split]` line; `[roles] UID 1528: examined 33 role(s) against
  38 assignable name(s) — 0 unknown. Already normalised.` and the UID 1537 line (B5); the same `[roles] DRIFT`, `[crm]
  service templates`, `settings` and `renewal-settings` lines as B4; no `[migration]` line; `state=disabled`
  (`source=environment-file.`, as on the host); and `PERMITTED` for `kozmandb` once;
- the restart took about 1.1 s from the stop to the listen line, and the startup-trigger line came 5.01 s after it;
- boot A's session still signed the Administrator in after the restart;
- Workload (company 1) answered with Odoo available and #3 and #4 linked in company 1. Every authenticated Odoo call
  (8 of 8) used `ODOO_API_KEY`, the only credential the mock accepted, and none wrote;
- the Handover tab's data: writes on, engagement 3 queued (waiting for the switch), row action Start. It was not
  pressed.

**Stop, then R-S1**, if writes still read off, on any Odoo authentication or availability error (journal, Workload),
or if the guard fails.

**Rollback R-S1:** `cp "$RB/env.deploy" "$ENV_FILE"; cmp`, then `pf false`, then `restart_wait` and `trig`. The
journal shows exactly one `writes=off (...)` and `state=disabled`, and the guard passes. This discards nothing. A
handover in progress would be interrupted, but none may be started in the window.
- Then either repeat S1 once the cause is fixed, or close the window: **M1 with `M1_FROM=env.deploy`**. With a
  recorded `true`, that M1 writes back exactly `env.before`.
- Rehearsed after R-S2 (see "Rehearsed"), with `env.deploy`'s settings: one restart (about 1.1 s from the stop to the
  listen line); exactly one `writes=off (...)` and no `writes=on`; `rollout=admin` once; `state=disabled` with the
  startup-trigger line; `PERMITTED` once; no `[migration]` line; the same `[role-split]` line. The Handover tab's
  data read `odooWrites` off (the banner is back), with engagement 3 still queued and 0 attempts.

### Open the CRM to everyone (item 6)

**S2. Boot B: exactly `CRM_ROLLOUT=all`, in its own restart:**
```
cp "$RB/env.settings" "$RB/env.all"; printf 'CRM_ROLLOUT=all\n' >> "$RB/env.all"
diff "$RB/env.settings" "$RB/env.all" | grep '^[<>]'                              # "> CRM_ROLLOUT=all" only
grep -c '^CRM_ROLLOUT' "$RB/env.all"; grep -cx 'CRM_ROLLOUT=all' "$RB/env.all"    # 1 and 1
cp "$RB/env.all" "$ENV_FILE"; cmp "$RB/env.all" "$ENV_FILE"
systemctl show kozman-dashboard -p Environment --value | tr ' ' '\n' | grep -c .   # 0: the unit sets no variable (a count, never a value)
pf false; restart_wait; trig; mstate                                              # the skipped line; disabled
J | grep -E '^\[crm\]' | cut -c1-200; guard "$SHORT"
```
- Check: exactly one `[crm] rollout=all — the CRM is visible to every account holding a CRM capability.`, and no
  `[crm] CRM_ROLLOUT ... is not exactly "all"` line.
- The journal also shows `writes=on` once, `store=ready`, and `state=disabled`.
- `BOOT GUARD: PASS`.
- Rehearsed: every check above but the guard held, `PERMITTED` came once, and the startup-trigger line came 5.02 s
  after the listen line. The restart took about 1.1 s from the stop to the listen line.
- **Stop, then R-S2**, on any difference.
- **Rollback R-S2:** `cp "$RB/env.settings" "$ENV_FILE"; cmp`, then `pf false`, then `restart_wait` and `trig`. The
  journal reads `rollout=admin` and `state=disabled`. It discards nothing. Non-admins lose the CRM again.
  - Then either repeat S2 once the cause is fixed, or close the window: **M1 with `M1_FROM=env.settings`**, or R-S1
    and then M1 with `M1_FROM=env.deploy`, if writes must go off too.
  - Rehearsed after X5 (see "Rehearsed"), with `env.settings`' settings: one restart (about 1.0 s from the stop to
    the listen line); `rollout=admin` once and no `rollout=all`; `writes=on` once; `state=disabled` with the
    startup-trigger line; `PERMITTED` once; no `[migration]` line. The positions went back to Administrator-only:
    #15's resolved capabilities held no CRM key (all six at S2), its `GET /integrations/crm/handovers` answered
    403 `CRM_NOT_RELEASED` (200 at X4), #1 kept all six, and `chk positions --rollout admin --expect-crm-users 1
    --expect-handover-users 1` gave 49 PASS, 0 FAIL.

### After-checks, server-side (item 7)

**X1. Each CRM position resolves to exactly the approved CRM access:**
```
chk positions --data-dir "$DATA" --model "$LIVE/shared/company-role-model.mjs" --approved-table "$TABLE" --expect-crm-users 1,15,17,18 --expect-handover-users 1,15,17
```
- Check: `0 FAIL` (58 PASS on the 25 Sep copy):
  - all 20 position rows and every account carry the CRM keys of the approved table, written down in the tool;
  - no account has CRM overrides;
  - #16 stays disabled (`INFO`);
  - 24 of 24 accounts resolve to their approved set, less the seven retired names, with their approved status. An
    invitation accepted since the approval is shown as `INFO`;
  - the CRM users are [1, 15, 17, 18], and the handover queue's users are [1, 15, 17].
- Together with S2's `rollout=all` line, that is the approved access.

**X2. The old CRM screen is gone.**
- `chk screen --tree "$LIVE" --control-tree "$PARK"` gives `0 FAIL`, as at W8.
- `J | grep '^\[route-authority\]'` reads 85 declared and 68 capability routes (2a72930 read 92 and 75).
- In the Administrator's tab, the developer console runs (GET only):
  ```js
  await Promise.all(["/integrations/odoo/crm/lost-reasons", "/integrations/odoo/crm/1/activities",
    "/integrations/crm/reports?companyId=1"].map(async (p) => `${(await fetch(p, { credentials: "include" })).status} ${p}`))
  ```
  It gives 404, 404, 200, as it did in the rehearsal. Without a session every `/integrations` path answers 401 (the
  rehearsal measured 401 on the first path), and non-admin staff get 403 on both builds, so neither proves anything.
- The rehearsal ran `screen` without the control tree: its 4 server rows passed and `ALL_PAGES` held no `crm`,
  `activity` or `lost`. Its bundle rows and the control were not rehearsed (no `dist/` locally).
- In the app: the nav has no CRM Pipeline, Activity Log or Lost Clients, and CRM opens the new CRM.

**X3. The seven VAT clients are unchanged:**
```
chk after-a --data-dir "$DATA" --backup-dir "$RB/data" --model "$LIVE/shared/company-role-model.mjs" --row 11 --row-state retired
sudo journalctl -u kozman-dashboard --since "$SWAP UTC" --no-pager -o cat | grep '^\[monthly-engagements\]' | grep -vcE 'state=disabled|skipped: AUTO_MONTHLY_ENGAGEMENTS_DISABLED'   # 0
node -e 'const a=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));const t=Date.parse(process.argv[2]);console.log(a.filter(x=>x&&Date.parse(x.ts)>=t&&/^started the handover/.test(String(x.message))).length)' "$DATA/audit-log.json" "${SWAP/ /T}Z"   # 0
```
- Check: `0 FAIL` (20 PASS on the 25 Sep copy, after the retire), and the two counts are 0. Rows 4-10 equal the
  rollback copy: monthly processing has been off since W6, so they have no stamps. Two further facts are graded: no
  delivery row was added (only a handover adds one), and no handover was started (no engagement holds a new attempt,
  project or delivery row).
- The `started the handover` count is not vacuous: on the untouched 25 Sep copy, with `SWAP` set to 24 Sep 00:00, it
  counts 1 (the supervised session's start).
- X3 does not pass `--expect-changed-records`. Since S2, staff can add and edit CRM records, which is supported use,
  so an exact list would fail on ordinary work. T5 graded the exact list (client 4 and engagement 6) while the CRM
  was still Administrator-only. Here the `INFO` line of differing records is recorded: its ids and keys only.
- The only monthly lines in the window are the disabled configuration and each trigger's skip for the same reason
  (`... skipped: AUTO_MONTHLY_ENGAGEMENTS_DISABLED`): the startup trigger at every boot; the lazy dashboard trigger on
  the first staff data load of each UTC day in each server process (one on 25 Sep, at the operator's W9 sign-in,
  which the filter before revision 4 counted); and the recurring scheduler, from the 09:00 tick or a manual overdue
  scan. The filter excludes every such skip and still counts a real run, an enabled line or any other skip reason.
  No handover was started. So nothing was written to Odoo for these clients.
- Run X3 before M1: `docs/deploy-runbook.md` line 133's comparison.

**X4. Engagement 3 can be started** (checked; not started):
```
chk eng3 --data-dir "$DATA" --tree "$LIVE" --engagement 3 --not-client 4
node --env-file="$ENV_FILE" "$TOOLS/crm-switch-check.mjs" eng3-odoo --expect-db kozmandb --data-dir "$DATA" --tree "$LIVE" --engagement 3
J | grep -cx '\[crm\] handover Odoo writes=on'; J | grep -c 'verdict=PERMITTED'      # 1 and 1
```
Check:
- `eng3` gives `0 FAIL`:
  - active, queued, nothing delivered;
  - the deployed claim decision accepts it in stored mode (contact 120);
  - Project Manager #4 is in the pool;
  - the template is active with tasks, and the one-time term is valid;
  - no `EXISTING_PROJECT`;
  - the recovery store is initialised and its ledger empty.
- `eng3-odoo` gives `0 FAIL`:
  - the integration user sees company 1;
  - #4 is one Odoo user by email login in company 1;
  - contact 120 is an active company of company 1.
- In the app, the Handover tab shows engagement 3 with Start offered and no banner. **Nobody presses it.**
- Rehearsed: `eng3` 16 PASS; `eng3-odoo` 3 PASS against the mock (Project Manager #4 uid 41; contact 120 usable;
  its calls were `version`, `authenticate`, `res.users.read`, `res.users.search_read` and `res.partner.read`); the
  two counts 1 and 1. Signed in as #15, a handover-queue holder, the queue showed engagement 3 queued with Project
  Manager #4 and 0 attempts, writes on and `mayAssign` true, and #15's Workload pool held #4, linked in company 1.

**X5. No errors:** W9's nginx and journal commands again, with `$SWAP` as the anchor. There are 0 5xx, `errs | wc -l`
gives 0, NRestarts is 0, and `guard "$SHORT"` passes. The operator signs in once more (200). Record counts only; on
a count above 0, print only the prefixes (W9). In the rehearsal, boot A, S1 and S2 each printed only the
`[default-deny] writes:` policy line that `errs` leaves out (B1), and the mock received 0 Odoo writes.

**Stop** on any X failure. Keep the CRM as it is, and report to the operator. The operator decides: keep it as it
is, R-S2, R-S1 or R-A (see Rollback). **Whatever is decided, M1 comes last**, from the file then live (`M1_FROM`).
R-A's step 8 is its own M1.

### The monthly setting, last (M1)

M1 closes every window that got past W6 without R-A: the completed one, and one stopped at W10, T, S or X. `M1_FROM`
names the file live now:
- `env.all` after S2 (the normal case);
- `env.settings` after R-S2;
- `env.deploy` after R-S1, or when the window stops before S1.

```
M1_FROM=env.all                                                                   # or env.settings, or env.deploy (above)
cmp "$RB/$M1_FROM" "$ENV_FILE"                                                    # identical: the named file is the live one
```

**If `AUTO_MONTHLY_BEFORE` is `false`:**
- `mstate` prints `disabled`, and the `cmp` above is silent.
- Nothing is restarted.

**If `AUTO_MONTHLY_BEFORE` is `true`:**
```
sed 's/^AUTO_MONTHLY_ENGAGEMENTS_ENABLED=false$/AUTO_MONTHLY_ENGAGEMENTS_ENABLED=true/' "$RB/$M1_FROM" > "$RB/env.final"
diff "$RB/$M1_FROM" "$RB/env.final" | grep -c '^[<>]'                             # 2 (that one line)
grep -c '^AUTO_MONTHLY_ENGAGEMENTS_ENABLED' "$RB/env.final"; grep -cx 'AUTO_MONTHLY_ENGAGEMENTS_ENABLED=true' "$RB/env.final"   # 1 and 1
if [ "$M1_FROM" = env.deploy ]; then cmp "$RB/env.final" "$RB/env.before" && echo "env.final is env.before"; fi
cp "$RB/env.final" "$ENV_FILE"; cmp "$RB/env.final" "$ENV_FILE"
pf true                                                                           # PASS ... state=enabled
restart_wait; sleep 20; mstate                                                    # enabled
J | grep -E '^\[(monthly-engagements|odoo-write-gate|scheduler|crm)\]' | cut -c1-200; guard "$SHORT"
```
Check:
- exactly one `[monthly-engagements] configuration: AUTO_MONTHLY_ENGAGEMENTS_ENABLED; state=enabled;
  source=environment-file.`. M1 was not rehearsed. A declaration read from `.env` prints `environment-file`
  (`server/automatic-monthly-engagements.mjs:49-50`), as W6, S1 and S2 do on the host; the rehearsal's host-like
  boots read the (false) line from a dotenv file and printed `source=environment-file.` too;
- 20 s after the listen line (the startup run starts at 5 s), none of `startup trigger skipped`,
  `[monthly-engagements] skipped:`, `materialize failed`, `unexpected tasks`, `duplicate tasks` or
  `Monthly engagements run failed`. Read the journal again two minutes later: still none;
- the write gate `PERMITTED` and the scheduler line once each, and the rollout and writes lines as the file says:
  `rollout=all` and `writes=on` from `env.all`, `rollout=admin` and `writes=on` from `env.settings`, `rollout=admin`
  and `writes=off` from `env.deploy`;
- `BOOT GUARD: PASS`.

Then `chk after-a ... --row 11 --row-state retired --monthly-before true` passes (`--row-state unchanged` if the window
stopped before T5): rows 4-10 differ only in `lastRun` and `generatedPeriods`, if the run was due. On or after 1 October, this startup run creates October's tasks
(`docs/deploy-runbook.md` "Restore automatic monthly processing"). Tell the other builder the time.

**Undo M1** (a check fails):
- `cp "$RB/$M1_FROM" "$ENV_FILE"; cmp`, then `pf false`, then `restart_wait` and `trig`.
- `mstate` prints `disabled`.
- Then stop and ask: the recorded state could not be restored. Tell the other builder at once.

### Close (Z)

- F3: unfreeze `main`, and tell the other builder.
- Keep `$RB`, `$PARK` and `$TOOLS` until the operator releases them.
- The window record holds:
  - `SWITCH_SHA`;
  - the slot and `AUTO_MONTHLY_BEFORE`;
  - the time of each step;
  - each boot's scheduler time;
  - the dump size and time;
  - every tool `RESULT` line;
  - the Reports figures and percentages at T2 and T4, from the screen and from the tool;
  - the retire answer;
  - every stop, with its reason;
  - the operator's sign-ins.

## Rollback, by stage

**Every way out ends at the recorded state.** W2 puts `env.deploy` (monthly `false`) into the live file, so every exit
after W2 ends with the monthly value restored:
- before W4, by copying `env.before` back: the running process booted on it and never read the changed file;
- at W4 and W5, by restoring `env.before` before the start of the old tree, with `pf "$AUTO_MONTHLY_BEFORE"`, and
  checking the new invocation's `state=`;
- after W6 with R-A, by R-A's step 8;
- after W6 without R-A (a stop at W10, T, S or X, or R-S1 or R-S2), by M1 from the file then live.

**After the other builder's monthly switch-on, this window's `.env` files are stale.** `env.before`, `env.deploy`,
`env.settings` and `env.all` hold `AUTO_MONTHLY_ENGAGEMENTS_ENABLED=false`, and `vars.sh` holds
`AUTO_MONTHLY_BEFORE=false` (25 Sep, slot A). R-S1, R-S2 or R-A as written would put `false` back and restart, quietly
turning the October job off. From the switch-on on:
- an `.env` rollback is rebuilt from the then-live file, changing only the CRM lines, preflighted with
  `--expect=true`, and its journal must show `state=enabled`. That includes R-S1 (a rebuilt file does not put the empty
  `ODOO_PASSWORD=` line back, which is harmless: S1) and R-A step 6: each is compared with the rebuilt file, not with
  `$RB/env.deploy`;
- leave this window's `vars.sh` as it is: setting `AUTO_MONTHLY_BEFORE=true` there would make R-A step 8 copy
  `env.before` (monthly `false`) and then fail at `pf true`;
- R-A to 2a72930 before 1 October also removes D2 (bb2d3d2, one automatic run at a time) and D3 (67f1276, leave
  months already generated alone), not only D1 (071cba7). It is the operator's call, with the other builder.

**R-A: back to 2a72930a, from any point after W6.** It needs the operator's word, and it is allowed only if no
handover has run since W4. Writes were off until S1, and nobody may start a handover in the window, so this normally
holds.
1. `node "$LIVE/docs/deploy-store-readback.mjs" compare "$DATA" "$RB/data"` lists the stores that differ: this is what
   the restore discards. Record it.
2. `sudo systemctl stop kozman-dashboard.service`
3. `mv "$LIVE" "$D/$STAMP-rolled-back-$SHORT" && mv "$PARK" "$LIVE"`
4. `mv "$DATA" "/home/ubuntu/kozman-data.rolled-back-$STAMP" && cp -a "$RB/data" "$DATA"`, then
   `node "$LIVE/docs/deploy-store-readback.mjs" compare "$DATA" "$RB/data"`: N of N match. Restore the whole copy or none of it, and only while the service is stopped.
5. `bash "$LIVE/docs/deploy-write-stamp.sh" $PREV $PREV_FULL "$(sed -n 's/^artifact=//p' "$LIVE/DEPLOYED_SHA")"
   "$(sed -n 's/^artifact_sha256=//p' "$LIVE/DEPLOYED_SHA")" $FULL rolled-back`
6. `cmp "$RB/env.deploy" "$ENV_FILE"` (the parked tree's `.env`), then `pf false`.
7. `PRE=$(systemctl show -p InvocationID --value kozman-dashboard); sudo systemctl start kozman-dashboard.service`,
   then W6's wait loop and `trig`. Check:
   - `guard "$PREV"` passes;
   - the journal shows `rollout=admin`, `writes=off`, `[role-split] applied: 20 ...; 22 ...; 0 ...`, `state=disabled`
     and `PERMITTED`.
8. If `AUTO_MONTHLY_BEFORE` is `true`: `cp "$RB/env.before" "$ENV_FILE"; cmp`, then `pf true` (the kept copy), then
   `restart_wait` and `sleep 20`. `mstate` prints `enabled`, and the journal shows no `startup trigger skipped`,
   `materialize failed` or `Monthly engagements run failed` line.
9. The operator's sign-in check (W9), then F3 with "live = 2a72930a (rolled back)".

Rehearsed after R-S1 (see "Rehearsed"), without the stamp (5), the guard or step 8: step 1 listed the stores the
restore discards (`audit-log.json`, boot A's three backups, `crm-records.json`, `engagements.json`,
`role-migrations.json` and `roles.json`); with the server stopped, the data folder was moved aside and the pre-boot-A snapshot copied in (24 of
24 files equal); then 2a72930, from a clean tree at `PREV_FULL`, booted on it with `env.deploy`'s settings. Its
journal printed what live printed at Go 1: `rollout=admin`, `writes=off (...)`, `[role-split] applied: 20 position
row(s); 22 account(s) on their own position row; 0 naming a row that does not exist.` and `store=ready records=6
highWater=6`, each once, with `state=disabled`, the startup-trigger line, `PERMITTED` once, no `[migration]` line,
and `errs` 0. #1 signed in, it made no Odoo call, and after the boot the stores still equalled the snapshot byte for
byte.

| Stopped at | State | Do | What it discards |
|---|---|---|---|
| F1-F2 | nothing live | F3 if F2 was sent | nothing |
| B1-B7 | staged tree, tools, trial copies | `trialstop` (`vars.sh`) if a trial still runs (B4, B5); `rm -rf "$T" "$TOOLS" /tmp/trial-$SHORT`; F3 | nothing |
| W1 | dump and tarball taken | keep them; F3 | nothing |
| W2-W3 | `.env` = `env.deploy`; `$T/.env`; the service still runs on what it booted with | `cp "$RB/env.before" "$ENV_FILE"; cmp`; `rm -f "$T/.env"`; F3 | nothing: the running process booted on `env.before` and never read the changed file |
| W4 | service stopped, stores copied; `.env` = `env.deploy` | W4's rollback: `env.before` back (`cp`, `cmp`), `pf "$AUTO_MONTHLY_BEFORE"`, start, the state check against `mwant`, `trig` or the 20 s wait, guard `$PREV`; `rm -f "$T/.env"`; F3 | the downtime since W4; nothing else |
| W5 | trees swapped; the new tree never ran; the service stopped | `mv "$LIVE" "$T"; mv "$PARK" "$LIVE"`, then W4's rollback | nothing: the stores are untouched, and the parked stamp reads 2a72930a |
| W6-W9 | boot A ran | R-A | boot A's migrations (roles and the ledger; the new backups stay in the moved-aside data folder); every store write since W4, users' included; the `.env` as W2 set it (step 8 restores the recorded monthly value) |
| W10 | boot A kept; no Go 2 by the limit | the operator's choice (W10): R-A, or a new Go 2 time; a window that stops here ends with M1 (`M1_FROM=env.deploy`) | with R-A, as the W6-W9 row; otherwise nothing |
| T3-T4 | client 4 marked | **Count in figures** on the same row, then `reports --marked no` passes again; a window that stops here ends with M1 (`M1_FROM=env.deploy`) | nothing |
| T5 | row 11 retired | none needed (see T5); R-A if the whole window is undone; a window that stops here without R-A ends with M1 (`M1_FROM=env.deploy`) | with R-A: the retire, together with everything else since W4 |
| S1 | writes on; `ODOO_PASSWORD` line gone | R-S1; then S1 again, or M1 with `M1_FROM=env.deploy` | nothing: the `.env` goes back to `env.deploy`, and M1 then restores the recorded monthly value (with `true`, the file becomes exactly `env.before`) |
| S2 | rollout all | R-S2 (then R-S1 if writes must go off too); then S2 again, or M1 from the file then live | nothing; non-admins lose the CRM again, and M1 restores the recorded monthly value |
| X | a check failed | report; the operator chooses to keep it, R-S2, R-S1 or R-A; then M1 from the file then live (R-A: its step 8) | as those rows |
| M1 | monthly restored | Undo M1 | nothing, but the recorded state is not restored: stop and ask |

**Hazards for any data restore:**
- **Once a handover has run with writes on** (someone pressed Start after S1), do not restore `$RB/data` as it is. The
  restored sequences would reissue CRM client and delivery ids that match the new Odoo records' markers.
- If a restore is unavoidable, then with the service stopped, raise the `highWater` in both `crm-sequence.json` and
  `engagement-sequence.json` above every id issued since W4 before starting (`docs/deploy-runbook.md`, "Never
  restore...").
- The Odoo records that handover made stay in Odoo. No rollback here removes them.
- **The Odoo dump (W1)** restores `kozmandb` as it was at W1, and discards every Odoo change since then, by every user
  and every job. It is a last resort, applied by the operator. The repo has no procedure for it.
- **The tree tarball (W1)** rebuilds 2a72930a (with `dist/` and the untouched `.env`) if `$PARK` is lost. It has no
  `node_modules`, so run `npm ci` first.
- **The floor:** never roll back below a round-4 build. 2a72930 carries rounds 1a-6.

## Timing

**How long.**
- **Staging and rehearsal (F1-B7):** about 30 minutes, earlier on the same day. Nothing live changes.
- **Go 1 (W1-W9):** about 15 minutes, most of it the sign-in check. The swap's downtime (W4 to W6's listen line) is a
  few minutes, 5 at most, because a person runs and checks each block. For comparison:
  - the 330b8502 deploy took about 4 minutes from artifact to guard, and its sign-in came 2.5 minutes later;
  - GO 1 of 2a72930a had about 1 second of downtime, but it ran as one script. This runbook's swap does not.
- **Between Go 1 and Go 2:** staff have no CRM (P4). Go 2 starts within 1 hour of W10's report (P5, W10).
- **Go 2 (T1-M1):** about 45 minutes:
  - test data, about 15 minutes;
  - S1 and S2, about 5 minutes each;
  - the after-checks, about 15 minutes;
  - M1, 5 minutes.
- **Plan a 2-hour slot** after Go 1 starts, leaving room for one rollback.

**Restarts: 3, or 4 with the monthly restore.**
1. W4 to W6: the swap (a stop and a start), a few minutes of downtime.
2. S1: the settings.
3. S2: the rollout.
4. M1: only if `AUTO_MONTHLY_BEFORE` is `true`.

Each of S1, S2 and M1 is one `systemctl restart`, and costs a few seconds of downtime, from the stop to the new listen
line (`restart_wait` prints its time). The local rehearsal measured about 1.1 s for S1 and S2 (see "Rehearsed"). The
host runs Node 20 under systemd, and `restart_wait` polls once a second, so expect a few seconds there. The two trial
boots (B4, B5) run on port 5199 and restart nothing. A rollback adds one restart per `.env` rollback, and R-A adds a
stop, a start, and one more restart when the recorded value is `true`.

**Stay clear of 09:00 UTC.**
- The host runs in UTC (B1). At 09:00 it runs the overdue scan, the automations, the monthly job and the closings
  scan (`server/index.js:10620-10662`).
- Every boot re-arms that timer. A boot in the minute after 09:00 skips that day's scan, and a stop during it cuts
  it short.
- So no restart between 08:30 and 09:30 UTC: the slot starts after 09:30, or M1 is done by 08:30.
- A rollback's restart inside that interval is the operator's call. Its cost is that day's scan: record it.

**The monthly job.** The other builder plans to switch it on on 2026-09-30, between 10:00 and 21:00 UTC. Their
switch-on step (their message of 25 Sep, 21:03Z: round 4, cut-off FC-A1) starts no later than 2026-09-30T22:00Z and
restarts only on 30 September, before 23:00Z, so it never crosses into 1 October. It replaced the earlier hard latest,
2026-10-01T09:00Z; their committed rev 1 file may still show that older figure. That change is to be the last production change before 1 October, unless the D1
preflight (071cba7) is deployed. The switch build carries it. So there are two slots:
- **Slot A (before the turn-on):**
  - Any day up to 30 September, clear of 08:30-09:30Z. On 30 September, Z (or a completed rollback) must be done
    by 08:30Z: after 09:30 there is not enough time before the turn-on window opens at 10:00.
  - `AUTO_MONTHLY_BEFORE` is expected to be `false`, so M1 is a journal read.
  - Afterwards the other builder turns the job on with the `--expect` preflight live.
  - After a rollback to 2a72930 it is not live. Their turn-on is then again the last production change before
    1 October: a new attempt either fits before it, or waits until after 1 October.
- **Slot B (after the turn-on):**
  - Only after the other builder's turn-on is done and verified, and never between their change and its check.
  - The server reboot (P3) comes before their turn-on, or at a time agreed with them.
  - `AUTO_MONTHLY_BEFORE` is expected to be `true`. Every in-window restart keeps the file at `false`
    (`--expect=false`), and M1 restores `true` with `--expect=true`.
  - If the slot is before 2026-10-01T09:00Z, M1 must be done by 08:30Z on 1 October, so the first October tick runs
    enabled.
  - Never between 08:30 and 09:30Z on 1 October.
  - An M1 on or after 1 October creates October's tasks 5 s after its boot. Tell the other builder.

## Known residuals (not changed by the window)

- **Closings and the stand-in: 57f08c1 is on `main`.** 57f08c1 (the main builder's) deletes the stand-in
  `crmPmForClosingStandIn` (`server/closings.mjs`), and closings then import round 8's `crmPmForClosing` from
  `server/crm-core.mjs`. `origin/main` already contains it (`git merge-base --is-ancestor 57f08c1 origin/main`, 25
  Sep), so `SWITCH_SHA`, which is `main`'s tip (F1), will contain it too; F1 checks it. The rehearsed tree (26ba02a,
  "Rehearsed") does not contain it: its closings still used the stand-in (`server/index.js:26`,
  `server/closings.mjs`), which already skips a row by its `retired` stamp, and row 11 is one-time, so it never
  covers a closing month. F2a re-measures the merged tree, the one that deploys.
- **After S2, #15 and #17 can start engagement 3** (they hold `crmAssignPm`). Nothing starts it by itself. Starting it
  writes to production Odoo (P4, P5).
- **Bells show old items unread once** (ticket 1888). Nothing is written.
- **The Retire button is not drawn for a completed engagement's row** (P5). T5 uses the route. The button case is a UI
  follow-up.

## Rehearsal record (25 Sep, local and read-only)

**Inputs.**
- The tool, importing the working tree of `t1/switch-over` at 74ec489 (revision 2's tool, not yet committed).
- The tool ran against the live-store copy `20260925T0359Z` (the builder's scratchpad) and against copies of it.
- The copy's sha256 values were the same before and after (24 files).
- The approved table was the local copy of `approved-table-19da721c.json`, with the same sha256 as the host's.

**Revision 2 results on the copy itself:**

| Mode | Result |
|---|---|
| `pre` | 10 PASS, 0 FAIL. The facts match B6. |
| `reports --marked no` | 17 PASS, 0 FAIL at the real clock, at 2026-09-30T08:00Z and at 2026-10-01T12:00Z. Revenue mix 2 deals / 83,000 LE, then 1 / 28,000 LE: -1 deal and -55,000 LE (EGP -55,000, AED 0). Funnel 2 to 1 at every stage. Engagement 3 stays `expansion`. The percentages: every stage's conversion 10000 bp (100%) in both reports; shares `new_client 66%->0%`, `expansion 34%->100%`, `reactivation` and `renewal` `0%->0%`. |
| `positions` (with the approved table) | 58 PASS, 0 FAIL. 24 of 24 accounts; CRM users [1, 15, 17, 18]; handover users [1, 15, 17]. With `--rollout admin --expect-crm-users 1 --expect-handover-users 1`: 49 PASS, 0 FAIL. |
| `eng3` | 16 PASS, 0 FAIL. |
| `after-a` (unmigrated copy against itself, `--expect-changed-records none`) | 9 PASS, 11 FAIL. The 11 FAILs are intended: the retired names, the page keys, the 42-name full-access rows, the ledger and the backups are all detected before boot A. The three new rows pass: no CRM record differs, no delivery row was added, no handover was started. |

**Revision 2 results on copies changed by hand.** These test the tool, not the app:

| Change | Result |
|---|---|
| Client 4 marked (`excludeFromFigures` true, version 3 to 4, a new `updatedAt`) | `reports --marked yes --before-records <the original>` gives 21 PASS, 0 FAIL, with the same two percentage lines. `after-a --expect-changed-records client:4` passes that row. `none` fails it, and so does `client:4,engagement:6`. A malformed value is refused (exit 2). |
| A stand-in tree whose `crm-reports.mjs` wraps the real one and leaves one stage's conversion stale (5000 bp) when the cohort is 1 | `reports --marked no` gives 1 FAIL (the `left out` conversion row) and 16 PASS. The percentage line shows `proposition 100%->50%`. |
| Delivery row 12 added, and engagement 3 given an `in_progress` handover with a new attempt | `after-a --expect-changed-records none` fails the three rows: row [12] added, [engagement:3] differs, handover [3] started. |

**Revision 1 results, not rerun in revision 2.** The `after-a` counts predate revision 2's two new graded rows (no
delivery row added, no handover started). Each would add 1 PASS on these copies.

| Change | Result |
|---|---|
| Client 4 marked, engagement 3 also changed | `reports --marked yes --before-records` gives 1 FAIL. With `--marked no` and a wrong LE figure, 5 FAIL. |
| A migrated copy (names stripped, rows set to 35, two ledger ids, three backups) | `after-a` gives 17 PASS. With row 11 retired and a monthly stamp on row 4: `--monthly-before true` gives 18 PASS; `false` gives 1 FAIL; `--row-state unchanged` gives 1 FAIL. |
| A CRM override on #5, a key removed from a position row, an invitation accepted | `positions` gives 4 FAIL; the accepted invitation is `INFO`. |
| Template archived, PM not in the pool, a running delivery, wrong `--not-client` | `eng3` gives 4 FAIL. |

**Other modes (revision 1):**
- **`eng3-odoo`**, in process with an injected transport (no network): 3 PASS, and 3 FAIL on the negative. A wrong
  `--expect-db` is refused with exit 2 before any call. The calls made were `version`, `authenticate`, `res.users.read`,
  `res.users.search_read` and `res.partner.read`.
- **`screen`**, against this tree with 2a72930's `server/index.js` as the control: the server rows pass, and the
  control finds 10 old routes. The bundle rows need a built `dist/`, which B3 builds on the host. With stand-in
  bundles, they pass and the control is found.

**Counted on the copy for B4's list** (a read-only script, not the tool): 4 full-access rows (`admin`, `ceo` and the
two Managing Partner position rows), each with 42 names, missing none and 7 extra; 19 role rows naming 74 names
outside the model's vocabulary.

**Not rehearsed by this record** (read-only runs of the tool):
- boot A, the mark, the Reports route, the retire over HTTP, and the S1 and S2 boots: all of them were rehearsed
  later the same day, end to end (see "Rehearsed" below);
- the `.env` files: B5a builds them on the host, from a copy of the live file (no copy of it is held here);
- `eng3-odoo` against the real Odoo: that happens at X4;
- the dump's ending: B1 measures it on the host's `pg_dump`.

## Rehearsed (25 Sep, local, end to end)

**What ran.** `tools/rehearse-switch-over.mjs`, committed with this runbook, ran the switch build (main after round
8), as it stood in the `t1/switch-over` tree (26ba02a, with this change uncommitted), and, for R-A, the live build
2a72930 from a clean tree at `PREV_FULL`. It covered B4's trial, B6's `pre`, W4's copy and `backups:` record, W6
(`chk journal` against the trial's lines, B4's list, and controls on boot A's lines changed by hand), W7's new-store
check, W8, W9's `errs`, T1-T5, S1, S2, X1-X5 (X5: `errs` and the Odoo writes) and the three rollbacks, R-S2, R-S1
and R-A, in that order. The runbook's W1 takes no data snapshot: R-A restores W4's `$RB/data`. The rehearsal
restored a snapshot of its own, taken before boot A and proven byte-equal to its W4 copy (`$RB/data`), so its R-A
restored what the runbook's R-A restores. It ran on a temp copy of the live-store copy `20260925T0359Z` (24 files),
with the approved table at its pinned sha256.

**It must be run again on `<SWITCH_SHA>` at the freeze (F2a)**, in the clean clone at that commit:
`node tools/rehearse-switch-over.mjs --live-copy <the day's copy of the stores> --approved-table <approved-table-19da721c.json> --rollback-app <a clean 2a72930 tree, with node_modules>`.
This record is of the tree above, not of the frozen commit.

- Seven real boots, each with the settings of its `.env` file:
  - the B4 trial, with the runbook's `trial()` settings: monthly `false` in its environment, no `.env`, a dead Odoo
    with stand-in credentials, a random session secret, the `CARRY` names copied from boot A's settings (`ODOO_DB`
    and the company pair), and its own data copy and sessions. Its one `[loopback]` line was graded as `loopcheck`
    reads it, and `SEL` did not select it;
  - of the switch build: boot A (`env.deploy`: `ODOO_PASSWORD` empty, writes and rollout unset), S1 (`env.settings`:
    no `ODOO_PASSWORD` key, writes on), S2 (`env.all`: plus `CRM_ROLLOUT=all`), R-S2 (`env.settings` again) and R-S1
    (`env.deploy` again);
  - R-A: 2a72930 on the restored snapshot, with `env.deploy`'s settings.
  The host-like boots read the monthly line (`false`) from a one-line dotenv file in the temp folder, as the service
  reads `.env`, and printed `source=environment-file.`; the trial printed `source=process-environment.`. All had
  `NODE_ENV=production`, `TZ=Etc/UTC`, no real `.env`, and ports 6103-6109.
- **Nothing of the copy reached the network.** `server/index.js` (both builds) listens with a port only, which binds
  every interface. The committed `tools/live/preload-loopback.mjs` (`node --import`; the same file B4 and B5 load on
  the host) rebinds every listen to 127.0.0.1, and each boot graded the address `server.address()` reported, before
  any request: exactly one listen, 127.0.0.1 on its own port, 7 boots of 7. A report of any other address would
  have stopped that server the moment the line arrived.
  Before any boot the temp copy's `accounts.json` kept no person's credential: 17 password hashes were made unusable,
  8 invitation and reset tokens nulled, and the two trial accounts (#1 and #15) given passwords random per run.
  Nothing else in the copy changed, and no password hash of the live copy was left in it.
- Odoo was a loopback mock that answered reads, refused every other method and counted it. It accepted only the run's
  API key. In all it received 23 calls, 0 writes and 0 unexpected calls. The B4 trial, boot A and 2a72930's boot
  made no Odoo call while booting.
- The app steps (the Reports reads, the mark, the retire, Workload, the Handover tab's data, X2's GETs, the rollbacks'
  checks) ran over HTTP, as the Administrator (#1) or as #15. Every tool step ran `tools/live/crm-switch-check.mjs`
  with this runbook's arguments, on the rehearsal's own paths. `screen` ran without the control tree, and `reports`
  at the real clock. The tool reads `errs()`, `SEL`, `CARRY` and X2's route figures from this runbook, not from a
  copy. Each server's build is graded from its own `[route-authority]` line against those figures: the switch
  build's boots read X2's 85 and 68, and R-A's boot 2a72930's 92 and 75.
- **W6's comparison:** the trial's 64 selected lines against boot A's gave `RESULT: journal: 64 PASS, 0 FAIL`, in the
  trial's order. The monthly line matched through the one allowed difference, and the backup lines through the
  normalisation (the two data folders, the stamps). The controls, each W6's command on a changed file, and none
  passed (the last run):
  - S1's lines in place of boot A's: 14 PASS and 53 FAIL, 3 of them `UNEXPECTED` (exit 1);
  - boot A's lines with one count changed (`[crm] service templates`, one more): 63 PASS, 2 FAIL, exactly 1 trial
    line missing and 1 `UNEXPECTED` (exit 1), so the normaliser does not swallow a count;
  - boot A's monthly line enabled, still read from `.env`: 63 PASS, 2 FAIL, 1 missing and 1 `UNEXPECTED` (exit 1), so
    the known difference allows the source only, not the state;
  - the known difference reversed (boot A's monthly line in the trial's form): refused before any row, naming
    `--actual` (exit 2). The side check stops it first, so the direction is held there;
  - boot A's lines as both files (the comparison that used to pass every row): refused, naming `--expected` (exit 2);
  - an empty `--actual`: 0 PASS, 64 FAIL, none `UNEXPECTED` (exit 1); an empty `--expected`: refused (exit 2).
- **The rollbacks:** see R-S2, R-S1 and R-A for what each printed and answered.
- The expected journal lines, counts and figures written into the steps above are the measured ones. The live copy
  was byte-identical before and after, the temp copy was deleted, and the ports were free afterwards, on 127.0.0.1
  and on every interface.
- **An interrupt cleans up.** A SIGINT (during S1) and a SIGHUP (during R-A), emitted into the tool's process by a
  test-only preload, each stopped every server and tool run, deleted the temp folder and exited 2, with no listener
  left on 6103-6109. (Windows cannot send a real SIGINT from another process; Ctrl+C in the tool's terminal does.)

**Found and fixed in this runbook (the first runs):**
- W6 and B4 said "line for line", but W6's grep also selects three lines every boot prints: `[crm] service
  templates: ...`, `[crm] settings=ready rate=...` and the `[default-deny] writes: ...` policy line. B4 now lists
  them.
- `errs` counted the policy line (it says "refused"), so W9 would have read 1 and X5 3. `errs` now leaves it out
  (B1).
- W7's "none expected" holds only if `$DATA/backups` exists. W4 records whether it does (B4 did, until the review
  below).
- The note after B5a said the HTTP steps were unrehearsed. It now says what the rehearsal needed.

**Found and fixed in this runbook (the review of revision 2):**
- W6's "line for line" had no command on the host. `SEL` in `vars.sh` is now the one grep: B4 saves the trial's
  lines, W1 copies them into `$RB`, W6 saves boot A's and runs `chk journal`, and its `FAIL` is the stop.
- The trial hard-coded `ODOO_DB` and read the company pair with `sed`. B1 now records, by name, every `.env` variable
  that changes a selected line (`envnames`), and B4 carries the values of the `CARRY` names (`carry`).
- `aud` was defined only in T2's block; it is in `vars.sh` now. B5's `pgrep -f "$T2"` could not find the trial, whose
  path is only in its environment; B5 checks the port and the processes' `DATA_DIR` instead.
- W7's `backups:` record was taken at B4, hours before the copy it compares against; W4 takes it now, just before
  the copy.
- The rehearsal bound every interface with a copy of production data, and kept its real password hashes and
  tokens; it binds 127.0.0.1 only now, scrubs the copy, and cleans up on a signal. It also rehearses the rollbacks.

**Found and fixed (the review of the rehearsed revision: ALLOW, with one major and seven minor findings):**
- *Major.* The host trial (B4, B5) ran `node server/index.js` with a port only, so it bound every interface of the
  production host, twice, for about 25 s, on an unscrubbed copy of the live stores, and the runbook printed a fixed
  `SESSION_SECRET`. The preload the rehearsal used is now a committed file, `tools/live/preload-loopback.mjs`,
  loaded by both; B4 and B5 check its one `[loopback]` line and `ss`, and stop the trial otherwise; the secret is
  random per trial. The trial is loopback-only on the host (B4 records the assumption and why).
- W6 sent every non-zero exit of `chk journal` to R-A, exit 2 (refused or could not read) included, which says
  nothing about boot A. B5 now runs the comparison once on the host (it must exit 1), W1 checks the saved line
  count, and W6 splits exit 2 (fix and run again) from exit 1 or a `FAIL` row (R-A).
- A counted store changed between B4's copy and W4 would fail W6 with no earlier warning, and P2 was missing from
  B4's re-run list. B4 saves `counted` and the `.env` state; W1 compares them before anything stops.
- `LINEVARS` left out the `ADMIN_*` names, which drive the boot-time admin seed; B1 recorded `DATA_DIR` only as
  `set`. They are in `LINEVARS` now, `adminseed` says what the seed would do, and B1 checks the `DATA_DIR` line as
  text.
- F1 said F2a's tool could come from another commit, but the rehearsal reads the runbook and tools from `--app`.
  Missing files are now a stop for F2a, and F2a says how the day's copy is taken, where it is kept (outside OneDrive,
  this user only) and when it is deleted.
- `chk journal` never checked which file was which: boot A's lines against themselves passed every row. It now
  refuses unless `--expected` holds the trial's monthly line and `--actual` the journal's. The rehearsal's only
  control was S1's lines; it now also runs `journal` on boot A's lines changed by hand (see "Rehearsed").
- The rehearsal sent its first requests before grading the bind report, could spawn a server after a signal's
  clean-up, counted four constant `PASS` rows, and ignored untracked files in the R-A tree. It grades the bind before
  any request (and stops a non-loopback bind at once), checks for a signal again right before each spawn, grades each
  server's build from its `[route-authority]` line against X2's figures (R-A: 2a72930's), and counts untracked files.
- This record said "The last:" for run 5's timings, "W1's snapshot" for a snapshot the runbook's W1 never takes, and
  that 57f08c1 still had to merge. The timings are labelled, the snapshot is described as the rehearsal's own,
  proven equal to W4's `$RB/data`, and "Known residuals" says 57f08c1 is on `main`.

**Values recorded, not errors:**
- Every boot prints `[roles] DRIFT ... (3): admin.allowedPages, ceo.allowedPages, coo.actions`. B1 compares the
  running 2a72930's count.
- The trial boots print `source=process-environment.`. The host's boots read `.env` and print
  `source=environment-file.`: the rehearsal's host-like boots measured it, with the line read from a dotenv file.
  M1's `state=enabled` line was not rehearsed.
- Engagement 3's stored outcome is `ODOO_WRITES_OFF`, so it waits for the switch, and the tab offers Start once
  writes are on (B6, S1).

**Not rehearsed** (the live host's specifics):
- nginx, and the public address (`$PUB`);
- systemd: `restart_wait`, `J`, `mstate` and `trig` on the real journal, NRestarts, and the unit's environment;
- the boot guard, `deploy-store-readback.mjs` and the `.env` file steps (W2, W3, B5a, S1-S2's `cp`, the rollbacks'
  `cp`, M1), `envnames`, `adminseed` and `carry` on the real `.env`, and `counted` on the real stores;
- the host trial's shell: `trial()` with the preload from `$TOOLS`, `loopcheck` and `ss`, `trialstop`, and B5's dry
  run of `chk journal` (the rehearsal ran the same preload and the same comparison, on Windows with Node 24);
- the real Odoo (X4's `eng3-odoo` runs against it) and the W1 dump;
- the operator's sign-in (W9, X5), and the screen itself: the rehearsal read the routes the screen reads;
- `screen`'s bundle rows and its control tree (no `dist/` locally), the retire's refusals, R-A's stamp (step 5) and
  step 8, and M1.

**Timings.** Node v24.11.1 on Windows; the host runs v20.20.2 under systemd, so treat these as rough. Run 2, with
run 1 in brackets:

| Step | Time |
|---|---|
| Boot A, start to the listen line | 1.09 s (1.46 s) |
| S1 restart, stop + start to listen | 0.04 s + 1.04 s = 1.08 s (0.03 s + 1.84 s = 1.86 s) |
| S2 restart, stop + start to listen | 0.04 s + 1.03 s = 1.07 s (0.04 s + 1.19 s = 1.23 s) |
| Startup-trigger line after the listen line | +5.00 s, +5.01 s, +5.02 s on the three boots (+5.00, +5.01, +5.01 s) |
| Each check-tool run | 0.09-0.18 s (0.13-0.29 s) |

**After the fixes above**, the tool reads `errs()` from this runbook instead of a copy, and grades the three added B4
lines and W7's new-store line. A third run, on a fresh copy of the same stores, gave `REHEARSAL: 103 PASS, 0 FAIL`
(run 1: 90 PASS, 4 FAIL, one of them the tool's own wrong expectation at S1; run 2: 95 PASS, 4 FAIL, all four in
this runbook's text). Its timings fell in the same ranges: boot A 1.14 s to listen, S1
1.05 s, S2 1.06 s, the startup-trigger line +5.00 s to +5.01 s, each check-tool run 0.10-0.17 s.

**After the review of revision 2** (the B4 trial, `chk journal`, the bind, the scrub, the three rollbacks and the
signal clean-up added), two runs on fresh copies of the same stores each gave `REHEARSAL: 145 PASS, 0 FAIL`. Run 5's
timings (the second of the two; not the last run's, which follow): the B4 trial 1.02 s to listen; boot A 1.02 s; S1
0.04 s + 0.98 s; S2 0.04 s + 1.00 s; R-S2 0.03 s + 1.02 s; R-S1 0.03 s + 1.02 s; 2a72930 (R-A) 1.06 s to listen;
the startup-trigger line +4.98 s to +5.01 s on all seven boots; each check-tool run 0.09-0.18 s.

**After the review of the rehearsed revision** (the committed loopback preload, the bind graded before any request,
the build rows, `chk journal`'s side check and its six new controls, untracked files counted in the R-A tree), a
run started 2026-09-25T09:31:11Z on a fresh copy of the same stores, from 26ba02a with this change
uncommitted, gave `REHEARSAL: 152 PASS, 0 FAIL` (exit 0), in 48 s. Its 7 more rows than 145: the trial's
`[loopback]` row and the six controls; the four constant rows became four build rows. Every boot reported exactly
one listen, on 127.0.0.1 and its own port, and the switch build's boots read 85 and 68, R-A's 92 and 75. The live
copy was byte-identical afterwards (24 files), the temp folder was deleted and 6103-6109 were free. Its timings: the B4 trial 1.11 s to listen; boot A 1.04 s; S1 0.03 s + 1.02 s; S2 0.04 s + 1.07 s; R-S2
0.03 s + 1.02 s; R-S1 0.03 s + 1.01 s; 2a72930 (R-A) 1.02 s to listen; the startup-trigger line +4.99 s to +5.01 s
on all seven boots; each check-tool run 0.08-0.20 s. The mock took 23 calls, 0 writes. A second run, started
09:34:15Z, gave the same `REHEARSAL: 152 PASS, 0 FAIL` in about 47 s. The last edits after it are text only: the
header, the `ss` wording, W6's second monthly count, W4's `counted` line, and `trialstop` and `loopcheck` moved into
`vars.sh` (the rehearsal reads `SEL`, `CARRY`, `errs` and X2's figures from this file, none of which changed). F2a
runs the rehearsal again on `SWITCH_SHA`.
