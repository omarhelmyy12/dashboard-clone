# T1 — New CRM · Round 8: test data out of the figures, stale delivery rows, two tickets

Branch `t1/new-crm-r8`. It was built on `main` `5cff74e` and rebased cleanly onto `18c1500` and `7e506f1`. Built
under the fast track, from the operator's long-run brief (items 1-3), plus the closings lane's read function.
**Status: merged; NOT deployed.** It deploys with the switch-over (docs/switch-over-runbook.md).

## Built

- **"Leave out of figures"** (item 1, option A):
  - An Administrator-only switch on a CRM client (Clients tab). It is saved through the client PATCH, audited
    ("updated CRM client #N", facts `excludeFromFigures`) and can be switched back. Nothing is deleted, and archive
    keeps its meaning.
  - `crmFiguresInput` is the first step of `crmReport` and `crmTodayDigest`, so every Reports panel and Today skip
    a marked client's deals. Each Reports definition says so.
  - The client PATCH's failure restore now deletes every key before reassigning the prior values.
- **Stale delivery rows** (item 2):
  - `/materialize` reads the row's Odoo project (read only, `crmDeliveryProjectState`) before any claim. A missing
    or archived project is refused (409 `DELIVERY_PROJECT_MISSING` or `_ARCHIVED`) and recorded on the CRM
    engagement as `handover.deliveryCheck`, shown in the Handover tab. An unreadable project answers
    `ODOO_UNAVAILABLE`.
  - The new Administrator step `POST /integrations/crm/delivery-rows/:id/retire` (the Handover tab's "Retire
    delivery row") retires a stale row: status `completed` plus a `retired` stamp. It only acts when the project is
    missing or archived and the engagement's handover is done and names this row. It is audited and deletes
    nothing. It is prepared for row 11 in the switch window, not applied.
- **`crmPmForClosing`** (server/crm-core.mjs), for the closings lane. It uses the app's engagementPeriods coverage
  (one-time rows never cover), and requires the row and the Project Manager's account to be in the company. It
  returns null when no row, or more than one, covers the month.
- **Ticket 1894:** the Settings → CRM services editor. A settings reload that landed after a save put the old values
  back on screen, and the next save then cleared a stored field. Loads now carry a request token, and saved rows
  are protected.
- **Ticket 1893:** the New lead form's Client hint no longer overlaps the box.
- **Handover runbook:** keeps the recorded monthly setting through a session (`--expect`, from 071cba7).

## Tested

- `docs/crm-r8-matrix.mjs` **53/53** (new; ports 6100-6102). `docs/crm-r1b-rendered.mjs` 58/58, with P21 and P22
  (ticket 1894). Both new rendered rows fail on the base: P21 loses the family, and P22 starts no newer load.
- The seven VAT clients: **VERDICT EQUIVALENT 9/9** against `5cff74e`, `18c1500` and `7e506f1`.
- Route counts: 85 declared / 68 capability (wrapped 84). Pins moved in about 15 suites, and seven-templates gains
  the new route's probe.
- **Full sweep of `74ec489`:** 156 suites, 113 exit 0; the previous full sweep had 144 and 100.
  - No suite that was green before is red now, except `r30-router-authority-matrix`. That suite fails identically
    on `main` `7e506f1` (`apiServer.once is not a function`, raised before listen: the start-up change in
    `bd6f2c3`). It was reported to the main builder.
  - No suite that was already red has more failing rows.
  - The identity leak check equals `main` (360).
  - `deploy-gate-mutation` and `uid1701-support-center-browser` turned green.

## Not checked

- Retire's defensive post-read guard and the record's link predicate have no failing row.
- The in-app button flows were checked in a browser only for 1894, 1893 and the Clients switch. The retire UI was
  only syntax-checked.
- `docs/crm-r1b-mutants.mjs` was not run: it aborts on three stale anchors (below).

## Noticed, not fixed

- The monthly job does not yet run the stale-row check. The main builder is wiring `crmDeliveryProjectState` and
  `crmRecordDeliveryCheck(CRM_ROUTE_CONTEXT, null, row, check)` into its CRM claim branch.
- The retire route answers the `/integrations/crm` gate's 503 when the CRM store is off, not a 409.
- Settings → CRM: a late answer to the rate or renewal-settings load can put back an older version, and the next save
  then gets `VERSION_CONFLICT`. Both predate this round.
- `CRM_LABELS.loadFailed` ("The clients could not be loaded.") is the fallback error for Settings → CRM and Clients
  saves.
- `docs/crm-r1b-mutants.mjs`: the anchors idroute-company and idroute-version match twice, and include-lost matches
  none.
- `docs/run-suites.mjs` accepts unknown flags (`--help` ran every suite).
