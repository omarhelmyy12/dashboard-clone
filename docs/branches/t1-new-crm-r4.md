# T1 — New CRM · Rounds 4a and 4b: the shared project creator and the handover

Branch `t1/new-crm-r4`, from `main` @ `7ed42ec` (rounds 1a-3 merged). Built under the operator's fast track, as one
branch and one merge (the operator allows combining rounds). **Status: built, tested and merged (§3). Not deployed; the Odoo-writes switch is off.** The plan the build followed (a read-only map of the code, then a plan checked by a critic)
is summarised below.

## 1. What was built

**4a — the shared creator, changed for CRM rows only.** One test decides everything: a delivery row with
`origin: "crm"`. The seven live VAT rows have no such key, so every change below is off for them, and they send
exactly the same Odoo calls as before (§3).
- **Two handovers at once make one project:** a claim on the delivery row, delivery ids that are never reissued
  (`engagement-sequence.json`), and a marker search in Odoo (`[[KZCRM|…]]`) before every project or client create,
  so a retry adopts what an earlier attempt created instead of making a second one.
- **No wrong template:** CRM rows look their template up by its permanent id. A missing or unresolvable template
  is refused, naming the service, before any Odoo write. The old fallback to the first template is gone for CRM rows.
- **Failures are reported:** the handover records an outcome; an incomplete task batch is a failure, not a 200;
  the project is read back before the row is activated.
- Also for CRM rows: one-time projects get dates (start = the day work started, end = the agreed end); strict task
  stages; auto-assign only within the client's company; the Project Manager stored on the row and used by Closings.

**4b — the handover.**
- `POST /integrations/crm/handovers/:id` assigns the Project Manager, links (by id), adopts (by marker) or creates the
  client's Odoo contact in the client's own company — never matched by display name — and builds the project and its
  tasks through 4a. It answers 202 and runs in the background; the Handover tab shows the outcome and polls.
- `GET /integrations/crm/handovers/:id/partner-candidates`: a read-only picker, the engagement's company only; exact
  matches block creating, near matches need a confirmation.
- A new capability, `crmAssignPm`, for the Business Operations Executive and the Head of Partnerships & Operations (and
  the Administrator); the Managing Partner does not get it. `crmHandover` stays view-only.
- **The switch.** Every Odoo write the handover makes goes through one gate, and happens only when
  `CRM_HANDOVER_ODOO_WRITES` is exactly `on`. It is **off by default**. While off, a handover saves the chosen Project
  Manager and client, answers "waiting", and makes no Odoo call at all; nothing starts by itself when the switch is
  turned on — a user presses Start handover. The boot prints `[crm] handover Odoo writes=off|on`.
- W3, W4 and Lost respect a handover in progress or already delivered.

## 2. Defaults taken, and what only the operator decides

Defaults (the operator may overturn any): unsigned (provisional) work can be handed over; the Administrator may
assign; a Project Manager with no Odoo user matching their email is refused (`PM_NOT_LINKED`); recurring handovers
get monthly delivery; the first period's tasks are created at handover, and a start month in the past creates every
month up to now; an exact-name Odoo client blocks creating one (link it instead); the Project Manager is notified by
id, but not while the CRM is Administrator-only; AUTO_MONTHLY stays off (a retainer's later months come from
Materialize, which now works for CRM rows and reports incomplete batches).

**Only the operator decides:**
1. **Turning `CRM_HANDOVER_ODOO_WRITES=on`.** The only database the write gate allows is the production one, so this
   means real client, project and task writes. First, one supervised read-only check: the integration user sees
   Benchmark (Q83); the markers survive in Odoo and a `like` search finds them; a create that sets the company is
   accepted.
2. Whether the Administrator may assign (default yes).
3. Whether unsigned work handed over gets a real project (default yes; Lost is then refused).
4. The past-start-month default above, the AUTO_MONTHLY default, and the notification default.

## 3. Tested

- **The seven VAT clients** (`docs/crm-r1b-live-clients.mjs`, now with a pre-backfill scenario and an edit-setup
  scenario): **VERDICT EQUIVALENT — 9/9** against `main` (`7ed42ec`), against the deployed build (`9c8e896`), and
  against itself as a control.
- **New suite `docs/crm-r4-matrix.mjs`: 74/74.** Boot 1 with the switch off: zero Odoo calls and writes. Boot 2 with
  it on, against a stateful loopback mock: every refusal before any write; the one-time and recurring main paths;
  the second POST answered "already"; two handovers at once make one project; a partner or project create that
  commits and then errors is adopted on retry; a failed task batch is retried to the exact count; the template by id;
  the PM notified once by id; repeat work for the same client and service.
- **Existing suites, one at a time:** rounds 1a, 1b and 2/3 (470, 943, 52), q97, the read-only check (11/11),
  template-save-failure, both rendered checks, the monthly-engagement, restart-recovery, backfill and auto-monthly
  suites, crm-hotfix, the write-gate boot verdict and boot guard, default-deny seven-templates (568 identical, 0
  regressions), settings-guarded-set, every suite that pins the route count (now 86). A production build succeeds.
  Four suites fail exactly as on `main`.
- The review found one real defect (a retry with a changed Project Manager could adopt a project owned by the old
  one); fixed, with rows 13c.
- **The full sweep** on the committed branch (`6dee16c`), alone, tree clean before and after: **133 suites, 91 exit 0;
  nothing that passed on the rounds 2/3 sweep fails** (123 of 132 shared identical). `r36-write-gate-matrix` passes
  (its one failure in the previous sweep was transient); the leak check is unchanged.

## 4. Not fixed (listed, per the fast track)

- The seven VAT rows keep the fallback to the first template after a rename (the strict lookup is for CRM rows).
- A CRM handover for a live VAT client's service is refused (`EXISTING_PROJECT`) by service name, since legacy rows
  carry no template id; after a rename of VAT Return it would no longer be refused.
- Legacy rows keep their own concurrency limits (PUT, Materialize and the monthly job can duplicate tasks).
- DELETE leaves recovery-ledger rows, and legacy delivery ids can still be reissued.
- An unreadable `engagements.json` loads as empty and is overwritten at the next save (existing).
- Once a project exists, its Project Manager is locked; if that person leaves the pool, retries refuse until restored.
- A project whose owner, company or client is changed in Odoo after a handover is refused as a mismatch on retry.
- Materialize on CRM rows has no company check beyond the legacy gates (hardening paused).
- Closing sign-off is broken for everyone (existing, Phase 0 §9.9). `const notifications` throws on a failed save.
- Workload's "CRM engagements held as PM" is not built; its "projects owned" count already includes CRM projects.
- Benchmark has no Project Manager pool yet.

## 5. Before deploying

- Rounds 1a-4 can go together. While the switch has never been on, a rollback costs nothing; once it has been on,
  roll back only to a build that includes this round.
- Read-only: the Business Operations Executive and Head of Partnerships & Operations accounts have an explicit
  `roleTemplateKey`, and the Project Manager pool accounts have `staff_oversight`.
