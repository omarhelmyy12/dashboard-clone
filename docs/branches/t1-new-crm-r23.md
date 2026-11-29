# T1 — New CRM · Rounds 2 and 3: engagements, Start work, the handover queue, Workload

Branch `t1/new-crm-r23`, from `main` @ `244edf3` (rounds 1a and 1b merged). Built under the operator's fast track
(22 Sep): features first; fix only what breaks a feature, loses data or breaks something live; main-path tests; a
short record. The plan the build followed (a read-only map of the code, then a plan checked by a critic) is the
contract below in brief. **Status: built, tested and merged (§3).**

## 1. What was built

**Round 2 — engagements (local state only; no Odoo call on any round-2 route).**
- **Start work** on a Won opportunity with a term creates a *provisional* engagement and puts the client in the
  handover queue. **Mark signed** turns it *active*, or creates an active one. Both are full-CRM only. Signed
  cannot be undone. The deposit is recorded, never required.
- A signed card leaves the pipeline. Lost after Start work cancels the unsigned engagement (full CRM only); Lost
  after Signed is refused. The opportunity cannot be edited once an engagement exists; the engagement can.
- **Engagements tab:** client, service, type, term, value (a year, for recurring), state (Unsigned · days, Active,
  Term expired, Renewal due, Completed), the unsigned exposure, and Mark signed, Mark complete (one-offs), Follow up
  (create an opportunity or dismiss with a note) and Edit.
- **Clients tab:** status is now computed (renewal overdue > unsigned > renewal due > retained > project client >
  churned > prospect), with Running now, Recurring value and Services columns. A client with an engagement is an
  existing client for new leads.

**Round 3 — the handover queue and Workload (read-only).**
- **Handover** tab: the company's live engagements waiting for a Project Manager, per client.
- **Workload** tab: for each person in the Project Manager pool (Tax Supervisor, Tax Manager, Sr. Accountant –
  Team Leader; the explicit `staff_oversight` template), open Odoo tasks, due by month end, overdue and projects
  owned. Odoo is read through the CRM's read-only wrapper (`search_read`/`read` only); a person is matched to an
  Odoo user by email login only, never by name. Unknown counts show why (not linked, no email, Odoo unreachable),
  never 0.

**Routes.** Writes (each declared once in `ROUTE_AUTHORITY`): `POST …/opportunities/:id/start-work`
(`crmStartWork`), `POST …/opportunities/:id/sign` (`crmSign`), `PATCH …/engagements/:id`,
`POST …/engagements/:id/complete`, `POST …/engagements/:id/follow-up` (`crmFull`). Reads: `GET …/engagements`
(`crmFull`), `GET …/handovers` and `GET …/workload` (`crmHandover`). Every route is company-scoped; 85 routes are
declared.

**Capabilities (separately switchable, and kept by a Roles-editor save like the other CRM keys).**
`crmStartWork` and `crmSign` go to the four CRM positions; `crmHandover` to the Business Operations Executive
and the Head of Partnerships & Operations only. The Managing Partner does not get `crmHandover`; the Administrator
holds all three. The CRM stays Administrator-only while `CRM_ROLLOUT` is not exactly `all`.

**Store.** Engagements are records in `crm-records.json`. The loader now keeps a record kind it does not know
(id checked only) instead of switching the CRM off, so a later round's rollback to this build stays safe as long
as that round adds no engagement state, handover state, basis, currency or term shape.

## 2. Defaults taken for questions still open (the operator may overturn any)

- **Q23** A recurring engagement may lapse (round 5); a one-off or an unsigned one is cancelled, never lapsed.
- **Q24** Any full-CRM user completes an *active* one-off.
- **Q25** "Finished, no follow-up" clears on a follow-up (create or dismiss with a note) or any later opportunity.
- **Q26** Status order as §1. A client whose only engagement was cancelled is a prospect, and new for leads.
- **Q30** Notice: 60 days for recurring work, set in the sign dialog, editable; none for one-offs.
- **Q34** "Today" is Cairo's date.
- **Q45** The Managing Partner holds Start work and Sign, not the handover queue.
- **Q52-Q54** Workload: `crmHandover` holders, own company, counts only; the Project Manager pool only; email
  login only; open = not done or cancelled by state or stage name, with a project in the company.
- **Q55** Handover and Workload are CRM tabs; the CRM page opens for pipeline *or* handover holders.
- **`crmHandover` in round 3 is view-only.** Who may assign a Project Manager is decided in round 4b.
- **Q74/Q75, the partner picker:** built in round 4b with the handover.
- **Overlap:** one live engagement per client and service, decided by state, not dates.

## 3. Tested

**New suite `docs/crm-r23-matrix.mjs`: 51/51** — Start work, idempotency, capability refusals, company scope, the
queue, Sign (with the engagement-version check), Lost before and after signing, complete, follow-up, client
status, existing-client, Workload (linked, not linked, Odoo down; only reads reach the mock), a restart, the
loader's pure rows, and a text row that the new modules reach Odoo only through the read-only wrapper.
**`docs/crm-r1b-rendered.mjs`: 44/44**, with P15-P17 in the browser: Start work on a Won card, the Engagements tab
with the exposure, Mark signed, and the card leaving the board.

**Existing suites, one at a time:** round 1a's matrix 470/470, round 1b's 943/943, q97 63/63, the read-only check
10/10, template-save-failure 15/15, both rendered checks, default-deny seven-templates, settings-guarded-set 19/19,
and every suite that pins the route count (now 85). A production build succeeds. Four suites fail exactly as on
`main`: clientid-write-sites, clientid-bypass-forms, p4-grid-access-matrix, identity-leak-check.

**The full sweep** on the committed branch (`bab3e37`), alone, tree clean before and after: **132 suites, 89 exit 0;
nothing that passed on round 1b's sweep fails**, except `r36-write-gate-matrix`, which failed once with
`fetch failed` one second in and then passed 8/8 in six runs alone (and 8/8 on `main`): a transient, not this
round. 121 of 131 shared suites are identical. The leak check is 204 hits, as on `main`: this round adds none.
The two mutant runners now stop on anchors this round moved (mutation testing is paused).

## 4. Not fixed (listed, per the fast track)

- On a started Won card, the sign dialog's deposit box starts unticked even when a deposit is recorded (the
  recorded value is kept unless the box is changed).
- Signing from the Engagements tab with the box unticked records "no deposit" where none was recorded.
- A pipeline-only account re-requests the Client Handler list on every tab switch.
- A Won card signed without Start work leaves Notice blank on screen (the server applies 60).
- The Follow up create dialog needs `crmPipeline` to list services; a full-CRM account with it denied sees a refusal.
- Dates on the Engagements and Handover tabs use the browser's date, not Cairo's.
- The Administrator also gets the handover notification when its company matches.
- One round 1a mutant anchor (`q97-position-grant`) no longer applies; mutation testing is paused.
- Carried from the plan: the lead route's existing-client check can miss an engagement created during its Odoo
  read; a completed one-off keeps its handover state `queued` (hidden from the queue); the pipeline keeps a
  per-mount request token; `const notifications` throws on a failed save.

## 5. Before deploying

- **First boot:** the admin and ceo role rows gain `crmStartWork` and `crmSign` (UID 1537, expected).
- **Read-only check:** every live Tax Supervisor, Tax Manager and Sr. Accountant – Team Leader account has
  `roleTemplateKey` `staff_oversight`; one without it is left out of Workload.
- **Rollback:** to a build before this one, a store holding an engagement switches the CRM off (backed up, never
  written) until roll-forward. Rounds 1a, 1b and 2/3 are best deployed together.
