# T1: the CRM switch-over window (25 Sep 2026)

Run on the operator's word, with `docs/switch-over-runbook.md` revision 3 (commit 802e57c; its heading still said revision 2), at 19791c22. Ids, counts and UTC times only.
"Operator" marks what the operator did or saw in the app. The full log stays on the builder's machine
(`D:/switch-window/window-record.md`); the host keeps the rollback set.

**Outcome: 19791c22 is live, the CRM is open to every CRM position, handover Odoo writes are on, and the monthly setting
is off (unchanged).** No rollback. No stop, except the X3 count below, which the operator kept.

## Before the window
- The operator asked for the page to be renamed "New CRM" -> "CRM" first: merged as 19791c22 (44 suites A/B against
  742439d, no new failures; two reviews, no blocker). main was frozen at 19791c22 from 13:40Z; the other builder acknowledged.
- F1 passed (`package.json` differs from 2a72930 only by the `map` script; no dependency change). F2a on the day's copy:
  `REHEARSAL: 152 PASS, 0 FAIL`, on a 24-file copy (the `*.json` pattern skipped the hidden
  `.uid1723-reconciliation-previews.json`; see revision 4); the copy was deleted.
- P1: the operator archived Corporate Tax Return and Withholding Tax (10:17-10:18Z) and restored both (11:57Z): Corporate Tax
  Return is engagement 3's template. The remaining real templates come after the switch-over. P2: renewal settings
  stored v1, floor 12, uplift 20, notice 60, confirmed. P4: staff told (for the afternoon; telling them the evening time was left to the operator). P5: engagement 3 left alone; row 11 retired by one
  request from the Administrator's tab; slot A; monthly off.
- P3: the server was rebooted at 14:18:28Z (16 pending packages). Everything came back on 2a72930a (guard PASS, site 200,
  the refusal-report timer). The reboot dropped Oracle's `InstanceServices` firewall chain and the final `FORWARD`
  reject, which `/etc/iptables/rules.v4` had not held since 17 Aug. On the operator's word they were restored at 14:49Z
  through `/usr/local/sbin/kozman-firewall.sh` (so a reboot keeps them); the IPv4 firewall and every listening port then
  equalled the pre-reboot state (IPv6 `FORWARD` stays `DROP`, from the August `rules.v6`).
- Staging B1-B6 passed on the host (the B4 trial bound 127.0.0.1:5199 only; 64 lines; Reports -1 deal / -55,000 LE).
- Full sweep of 19791c22 (paused at 15:00Z with the laptop, finished after): 158 suites, 116 exit 0 (74ec489: 113 of 156);
  every red suite red at 74ec489 with the same summary, except the identity count 361 -> 364 (main's count since 25 Sep).

## Go 1 (19:10-19:16Z)
- W1: rollback set `/home/ubuntu/kozman-rollback/20260925T191040Z-before-19791c22`; Odoo dump 19:10:41Z, 2,798,409 bytes.
- W2: `AUTO_MONTHLY_BEFORE=false`. W3: bundle gate PASS; preflight PASS.
- W4 stop 19:11:03Z (25 of 25 stores read back); W5 swap 19:11:10Z; W6 listen 19:11:18Z: **15 s down**.
  `chk journal`: 64 PASS, 0 FAIL.
- W7 guard and read-back PASS; W8 after-a 20/0, positions 49/0 (Administrator only), screen 13/0.
- W9: the operator's sign-in 200 (19:15:07Z); 0 5xx; 0 error lines.
- An independent check of the raw W1-W8 outputs found no stop; its notes led to the first two revision-4 fixes below.

## Go 2 (19:24-21:02Z)
- T1-T2: engagement 3's client is #1. Reports before the mark: 2 deals, 83,000 LE (new client 1 / 55,000 / 66%,
  expansion 1 / 28,000 / 34%); the screen showed exactly this (operator).
- T3: client #4 marked "Leave out of figures" at 20:48:38Z by #1 (operator). T4: Reports 1 deal, 28,000 LE; funnel 1 at
  every stage, 100%; engagement 3 still counted (tool 21/0; screen, operator).
- T5: row 11 retired at 20:51:05Z (200; project 88 missing; statusBefore active); only client 4 and engagement 6 differ.
- S1 (20:52:29Z): the empty `ODOO_PASSWORD` line removed and `CRM_HANDOVER_ODOO_WRITES=on`; Workload and the
  Handover tab as expected (operator). S2 (20:55:58Z): `CRM_ROLLOUT=all`.
- X1 positions 58/0; X2 screen 13/0 and the old routes 404 (operator's console); X4 engagement 3 startable (16/0 and
  Odoo 3/0), not started; X5 0 5xx, 0 error lines, sign-in 200 at 21:01:01Z.
- X3: after-a 20/0, but the monthly-line count was 1: `[monthly-engagements] lazy dashboard trigger skipped:
  AUTO_MONTHLY_ENGAGEMENTS_DISABLED` at the W9 sign-in, a skip the filter did not name. The job never ran. Operator: keep.
- M1: a journal read (monthly off). F3 21:02Z: main unfrozen; the other builder was sent the end state.

## Kept on the host until the operator releases them
`RB` (above), `PARK=/home/ubuntu/kozman-deploy/20260925T191040Z-pre-swap-2a72930a`,
`TOOLS=/home/ubuntu/kozman-tools/19791c22`. After the other builder's monthly switch-on (30 Sep), the window's `.env`
files are stale for any rollback (runbook "Rollback, by stage").

## Runbook revision 4 (after the window)
Asked by the operator: F2a's copy takes hidden stores; W5 stops on a failed move. Also: B1 and S2 count the unit's
variables (the other builder found the old form's blind spot at 14:30Z), and so do the first-handover runbook and the
general section of deploy-runbook.md; X3's filter excludes every trigger's disabled skip (X3's own count); the
rollbacks say what goes stale after the monthly switch-on (the other builder, ~10:45Z); Timing carries their cut-off.

## Noticed, not fixed
- The Handover tab labels a queued handover "Waiting for a Project Manager" even when the Project Manager is saved, and
  keeps the writes-off message from the save until the next attempt (engagement 3, display only).
- Settings -> CRM and the open CRM app show "CRM" above "CRM" (the app and its one page share the name).
- `src/components/views/ContactsView.jsx:105` still says "add a lead in the CRM Pipeline" (the other builder's lane).
