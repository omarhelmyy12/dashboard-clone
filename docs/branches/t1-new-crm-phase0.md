# T1 — New CRM · Phase 0 report

**Phase 0 only. No code was written.** Branch `t1/new-crm`, cut from `origin/main` @ `72c1d5c` (the
build deployed 2026-09-20). This file is the whole deliverable. It answers the brief's six items in order,
then states what was not checked and which claims I re-read in the source myself.

> **Revision 2, 2026-09-21, after `T1-crm-addendum-project-creation.md`.** Still no code. The addendum
> confirms the investigation as the contract, replaces the brief's "just call the template feature", and
> decides three questions (Q57, Q58, Q62). What changed here:
> - **New §9** designs the CRM-shaped entry point into the live project creator. It rests on five more
>   code maps with adversarial verification, a completeness critic, and my own re-reads (§8).
> - §0.1-0.3, §1.7, §2.5, §4.1 route 13, §4.3, §5 rounds 0/3/4, §6 F and §7 are updated in place.
> - New questions Q71-Q86 are in §6 I.
>
> Four facts in this revision came from production (read-only):
> - The **7 live delivery rows carry a `leadId` key whose value is `null`**. `Number(null)` is 0, so a
>   CRM row written with `leadId: null` would share that key with all 7. CRM rows therefore **omit the
>   key**.
> - All 7 rows carry a positive `clientId`. The code comments that say it is null everywhere are stale.
> - All 7 rows have `closingOffsetDays: 7`.
> - `monthly-closing-signoffs.json` does not exist, so **no closing has ever been signed off**. Three
>   separate defects each make sign-off impossible (§9.9).

---

## How this was produced

- **Code.** Eight parallel readers covered the repo at `72c1d5c`: the existing CRM, client contacts,
  engagements and templates, roles, route authority and company scope, stores/audit/notifications,
  frontend shell and settings, and Odoo reads and workload. A verifier checked each claim, and a
  completeness critic reviewed the result. I then re-read every claim this report depends on against the
  source (list in §8). Where a reader and the code disagreed, the code wins.
- **The template contract.** `INVESTIGATION-service-template-projects.md` landed today at 16:33, after
  the brief. §1, §4 and §5 are designed around it, as the brief asks. The addendum attaches it as the
  contract (confirmed, revision 2).
- **Production, read-only**, over SSH on 2026-09-21. I read store shapes and counts, role rows (keys,
  actions and schema version only), account counts by template and company, four environment switches
  by name, and nginx `location` blocks. No names, emails or client identities were printed. **No Odoo
  host was contacted, from anywhere.** No server was booted.
- **Capability figures** in §3 come from importing the shipped `resolveCapabilities`
  (`shared/company-role-model.mjs:148`) and running it over the live role rows. The control: stamping the
  `operations` row v1 and emptying it moves a Brand & Partnerships Executive from 8 capabilities to 0.
  The figures are computed from the rows, not typed in.

---

## 0. Seven findings that change the plan

1. **The handover to Mona has no entry point.** Project creation from a template is keyed on an Odoo
   `crm.lead` and an Odoo `crm.stage` *name* (investigation, "Entry point"). Delivery rows in
   `engagements.json` are created in exactly one place, `recordPendingEngagements`
   (`server/index.js:2393`, push at `:2425`), from an Odoo lead read. A CRM that keeps its records on
   the server has neither a lead nor a stage. The handover therefore needs **one new server-side entry
   point** into the existing machinery (`ensureEngagementProject`, `:11807`). That entry point is new
   code on the only Odoo-write path, and it needs its own round and its own audit.
   *Revision 2:* the addendum confirms this and asks for exactly that entry point, reusing the creation
   core. Reuse alone cannot meet its six properties, because three of them fail **inside** the core.
   §9 designs the entry point and the small, opt-in core changes it needs.

2. **In production, 10 of the 11 catalogue services have no template.** The live
   `service-templates.json` holds **one** record: the built-in VAT Return, with 6 stages, 19 tasks and
   `stagePhases`, not archived, last written 2026-07-29. The investigation could not establish this; the
   store shows it. Today the chain silently drops a service with no template and returns 200
   (investigation D6). A handover of anything except VAT Return would create nothing. *Revision 2:* you
   decided the firm writes the templates and the CRM refuses plainly. **On this build only the exact
   Administrator can write a service template.** Mona and the managers are blocked in the handler, the
   route layer and the UI (§9.8).

3. **Nobody can take a Benchmark handover.** Project manager eligibility (Tax Supervisor, Tax Manager,
   Sr. Accountant – Team Leader) resolves to the `staff_oversight` template. Live, that template has
   **2 accounts, both company 1**. No live account holds the Sr. Accountant – Team Leader title. Benchmark
   (company 2) has 6 accounts, all accountants, and **no account that can use a CRM except the
   Administrator**. Mona's live account is a **Business Operations Executive in company 1**. Only the
   exact Administrator crosses companies, so she cannot act on a Benchmark record.

4. **Templates can tell the four CRM positions apart; role rows cannot, and one Settings save strips
   them.** Four positions share the `operations` row. A capability added to their *templates* reaches
   exactly the intended positions today, because all 13 live rows are schema-null (the union branch). An
   unchanged Save of that row in Settings stamps it v1 and removes every template-only capability from
   all four positions. The Sr. Executive drops from 15 capabilities to 3. The row today already leaks
   `addLead`, `manageMembers` and `manageClientContacts` to Brand & Partnerships and Business
   Operations. See §3.

5. **"Engagement" already exists, and it is live.** `engagements.json` holds **7 active VAT Return
   retainers** in company 1. Each has an Odoo project, client partner and manager, `termStart 2026-07`,
   12 months, and no lead attached. The word, the store, a route family, a capability
   (`createEngagement`), an env flag and five notification types all already mean *delivery row*.
   Because the brief says the CRM starts empty, **these 7 retainers will not appear in CRM Renewals**.
   Their terms end in mid-2027.

6. **The old CRM has been used in production.** The notification tray holds 6 "manager assigned", 1
   "engagement pending" and 1 "engagement activated" row, all from 2026-09-08/09. These predate the
   CRM-workflow commit `6bca7b6`. There is no `crm-workflows.json` and no `crm` audit entry. I did not
   read Odoo, so how many `crm.lead` records exist is unknown. Retirement needs your decision on those
   (Q2).

7. **Search-before-create against an empty CRM gets existing clients wrong.** The CRM starts empty, so
   the first lead for an existing firm client (one of the 7 above) finds no match. It becomes a *new*
   client at stage *New* instead of *Assessment*. At handover the name-based partner fallback then
   creates a **duplicate Odoo partner**, and it resolves across companies and to people (investigation
   D3/D4). My proposal: search the company's Odoo client partners as well as CRM clients, read-only
   (Q11).

---

## 1. Data model

### 1.1 Stores

All stores sit at the DATA_DIR root, so the deploy read-back glob covers them
(`docs/deploy-store-readback.mjs` lists top-level `*.json` only). None of them is `engagements.json`.

| Store | Holds | Why this shape |
|---|---|---|
| `crm-records.json` | one JSON array of typed records: `client`, `opportunity`, `engagement` | Several acts touch more than one record: a new lead makes a client plus N opportunities, Signed touches an opportunity and an engagement, Renewed touches two engagements. `localMutationWithAudit` (`:2608`) writes **one** store atomically plus the audit log, with rollback. One file makes each act a single atomic rename. Separate files would need a new multi-file commit. The house pattern for that, `persistCrmAssignment`, has a latent defect (§1.2). |
| `crm-sequence.json` | `{ highWater }`, shared by all three record kinds | Same pattern as `account-sequence.json` (`allocateAccountId`, `:1756`): the mark is saved before the id is issued, with the audit ledger as a floor. **Not** `max(surviving)+1`, which reissues ids after a delete or a file loss. Every other store does that today. One id space means `#123` in an audit fact or notification is unambiguous. |
| `crm-settings.json` | array of `{ companyId, feeFloorPercent, defaultNoticeDays, stallDays, suggestedUpliftPercent }` | No firm-settings store exists to extend. Whether settings are per company or firm-wide is Q38. |

**Renewals and the handover queue are not stores.** Renewal state lives on the engagement term. The
handover queue is a *view* over engagements whose handover state is `queued` or `failed` (§1.6, §1.7).
Separate stores would mean a second write per act and a second place for the truth to drift.

**Malformed file.** The brief requires "backed up, then refused". The rule I'd build: copy to
`DATA_DIR/backups` with `backupStoreFile` (`:8409`), then refuse. Whether *refuse* means the whole
dashboard refuses to boot (the `loadArrayStore` precedent, `:2584`) or only the CRM is switched off is
Q35. Nothing is ever dropped by position, and no CRM array is capped or sliced.

### 1.2 Rules every record follows

- `id`: integer from `crm-sequence.json`.
- `companyId`: required, a positive Odoo `res.company` id (live: KOZMAN & CO = **1**, Benchmark = **2**,
  read from the live store and from the host's `UID1723_*` env). For non-admins it is taken from the
  caller's account, never from the body. The Administrator (company-less) must name one explicitly
  (Q-E1). Not hard-coded.
- `createdAt/By`, `updatedAt/By`: `…By` is always a **dashboard account id from the session**
  (`req.account.id`), never a display name and never a body field.
- `version`: an integer. Every write sends the version it read and gets **409** on mismatch. This closes
  check-then-act across an `await`, the class the investigation's D1 (two projects) belongs to.
- No typed status anywhere. Everything in §1.8 is computed.
- **Free text** passes through `writeStoreFile`, which silently cuts every string to **512 code points**
  and flattens newlines (`RECORD_FIELD_MAX`, `:864`; `:879`). I'd refuse longer input at the route
  rather than let it be truncated (Q36).
- **Latent defect in the code base, not copied:** `notifications` is declared `const` (`:459`) and
  reassigned when a save fails (`:581` in `pushNotification`, `:6166` in `persistCrmAssignment`). A failed
  notification save therefore **throws** instead of returning null. The CRM must not rely on that null.
  This is flagged as a separate task and not fixed here.

### 1.3 Client

| Field | Notes |
|---|---|
| `name`, `nameKey` | `nameKey` is the normalised form used by search-before-create: NFKC, case-fold, collapse all whitespace including NBSP, strip punctuation. Duplicate check is per company. The exact rule is Q13. |
| `odooPartnerId` | null, or an Odoo `res.partner` id that is `is_company` and has the **same company**. Set when the user picks an Odoo client from search (Q11), or at handover (Q58). Required before a project can be created. This keeps the project path off the name-based `ensureClientPartner` (`:3689`). |
| `dubai` | boolean label and filter (Q16). **Not a company.** |
| `archived` | instead of delete (Q37). |

**No status field.** Status is §1.8. **No contacts field**: contacts stay in the existing Odoo feature
(§2.4, Q-B contacts).

### 1.4 Opportunity

One record per service. A lead with three services creates three opportunities in one atomic write,
sharing a `batchId`.

| Field | Notes |
|---|---|
| `clientId` | required, same company. |
| `service` | a stable catalogue **key**, not a name (catalogue location is Q39). |
| `sale.type` | `recurring` or `one_time`, **decided per sale**. The catalogue only pre-fills it. |
| `sale.basis` | key from the basis list (per year, per month, per quarter, volume tiered, total, by milestone). What volume-tiered and by-milestone hold is Q17. |
| `sale.amount` | integer, Egyptian pounds (Q15; currency Q16). Required. The design defaults a blank to 25,000; I would not. |
| `stage` | key: `new`, `assessment`, `proposition`, `won`, `signed`. The *label* for `won` is "Won" (was "Verbal agreement"). |
| `stageHistory[]` | `{stage, at, byAccountId}`, append-only. Feeds "stalled over N days" and the Reports funnel. |
| `clientHandlerAccountId` | required at creation. Must be active, in the same company, and hold CRM access (Q10). Notified by account id. |
| `term` | `{start, durationMonths}` for recurring, `{start, end}` for one-off. Captured at Won, required before Start work or Signed (Q21). Shown on the card as soon as the Won response returns, with no refetch. |
| `workStarted` | `{at, byAccountId, engagementId}` or null. |
| `lost` | `{reasonKey, note, at, byAccountId}`. Reason required. |
| `engagementId` | the engagement created at Start work or at Signed. |

**Starting stage is computed by the server:** `assessment` if the client is an existing client (the
definition is Q12), otherwise `new`. It is never taken from the request.

### 1.5 Engagement — one per service, per client, per term

| Field | Notes |
|---|---|
| `clientId`, `service`, `opportunityId` | `opportunityId` is null for a renewal term. |
| `previousTermId` | the renewal chain. Fee history is this chain, replacing the design's `hist` array. |
| `type`, `basis`, `amount` | copied from the sale at creation, then owned here. |
| `term` | `{start, end}` as calendar dates. |
| `state` | stored lifecycle: `provisional` (work started, unsigned), `active` (signed), `completed` (one-off delivered), `lapsed`, `renewed` (superseded by the next term). **`overdue` is not stored**; it is derived (§1.8). |
| `signedAt`, `workStartedAt` | Signed starts the billable term (the design's rule). |
| `noticeDays` | per engagement, defaulted from settings (Q30). |
| `volume` | `{unit, contractedPerMonth, actualPerMonth}` or null. Where the actual figure comes from is Q18. |
| `renewal` | §1.6. |
| `lapse` | `{reasonKey, note, at, byAccountId}`. Reason required. |
| `clientHandlerAccountId` | copied from the opportunity (Q9). |
| `handover` | §1.7. |

### 1.6 Renewals — state on the term, not a store

- **Due** is derived: the term is recurring and active, and today ≥ `end − noticeDays`.
- **Reviewed** is stored: `renewal.review = {proposedAmount, note, at, byAccountId}`. The server checks
  the fee floor (`(proposed/current − 1) ≥ floor`); whether it warns or blocks is Q29.
- **Proposed** is stored: `renewal.proposedAt/By`.
- **Renewed** creates the **next term record** (`previousTermId` = this one; start = this end + 1 day;
  amount = proposed) and sets this one to `renewed`, in one write. The design instead extends the term
  in place. The brief's "one record per service per client per term" rules that out (Q27). Whether the
  next term needs a new Odoo project is Q28.
- **Lapsed**: reason required, from its own list. Reported **separately** from Lost and never summed.

### 1.7 Handover queue — state on the engagement

*Revised in revision 2; the full state machine and write order are in §9.5 and §9.6.*

```
handover = {
  state,                       // queued | in_progress | refused | failed | interrupted | created | already_existed
  outcome: { code, message, step, tasks },                       // what Mona reads; message ≤ 512 characters
  projectManagerAccountId, assignedByAccountId, assignedAt,
  attempts: [ { attemptId, at, byAccountId, step, result, code?, odooProjectId? } ],
  intent: { attemptId, step } | null,                             // written BEFORE each Odoo create
  deliveryEngagementId,        // written BEFORE the delivery row exists, never only on success
  odooProjectId, odooPartnerId
}
```

- Signed sets `queued` in the same write that creates or activates the engagement. Whether Start work
  also queues is still Q56. The queue is the company's engagements whose state is not `created` or
  `already_existed`, grouped per client.
- The earlier draft recorded `deliveryEngagementId` only on success. That was wrong: a failed attempt
  that had already created the row and the project would mint a second row, and a second project, on
  retry. The id is now recorded before the row is written. Every retry finds the row by its
  `crmEngagementId` back-reference, never by the id alone, because delivery-row ids can be reissued
  (§9.4 C7).

### 1.8 Computed values — never stored

| Value | Rule (proposed; ⟂ marks an open question) |
|---|---|
| Engagement *overdue* | recurring, `state` active, `today > end`, not renewed or lapsed. |
| *In notice window* / *Watching* | as §1.6; *Watching* = recurring and active, not yet due. |
| Unsigned exposure | sum of `amount` over provisional engagements. |
| Stalled deal | days since the last `stageHistory` entry > `stallDays` (default 14, Q33). |
| Client status | precedence ⟂ Q26: Renewal overdue > Unsigned work > Renewal due > Retained (active recurring) > Project client (one-offs only) > Churned (had engagements, none active, at least one lapsed) > Prospect (opportunities only). |
| "Existing client" | ⟂ Q12. |
| Pipeline value | per month ×12, per quarter ×4, per year and total as-is. Volume tiered and by milestone ⟂ Q17. |
| Finished work, no follow-up | completed one-off with no later opportunity for that client ⟂ Q25. |
| Over contracted volume | `actualPerMonth > contractedPerMonth` ⟂ Q18. |
| "Today" | the server's date in one named time zone (Q34), not the browser's and not UTC by accident. The design hard-codes 2026-08-03. |

### 1.9 Vocabulary — every user-facing label in one place

A new `shared/crm-vocabulary.mjs`, imported by server and client the way `company-role-model.mjs` is.
It holds stage, state, basis, family, client-status and tab keys with their labels; the lost and lapse
reason lists; the Today digest wording; and the CRM routes' user-facing error strings. **Behaviour keys
on the key, never on the label.** Today, client and server code decide *won* by regex on Odoo stage
names, which means renaming a stage changes behaviour. A test can then fail if any CRM label literal
appears outside this module. No i18n or central label mechanism exists today to extend.

### 1.10 Where this model departs from the design file

| Design | Here | Why |
|---|---|---|
| "Verbal agreement" | "Won" | brief |
| `TODAY` hard-coded, `FLOOR = 12` constant | server date in a named zone; floor is a setting | brief |
| Client status typed into a list | computed | brief |
| Reports are literals | computed from records. Definitions for new / expansion / reactivation / renewals and the rates are Q-R. | brief |
| Renewal extends the term in place, with a `hist` array | new term record, chained | "one record per term" |
| `ex` (existing) flag stored on the deal | derived | "calculated, never typed" |
| Blank value → 25,000 | required | a default fee is a fabricated fee |
| "Convert to retainer" hard-codes a service and fee | the user chooses | |
| Lost reason shown only in a toast | a required reason modal | brief |
| Company switcher is a demo | the server scopes by the account. The switcher is Administrator-only and client-side. | standing rule |

---

## 2. How it sits alongside the dashboard

### 2.1 Navigation

- The client has no router. One App string, `activePage` (`src/App.jsx:218`), picks the view, and a
  page is reachable only if `PAGE_CAPABILITY` maps it to a capability the account holds
  (`src/lib/permissions.js:78-79`). Every page key in use is in that map, so `allowedPages` is never
  consulted.
- **Proposal: one new page with the six design tabs**, following the Insights tab pattern (tabs inside
  the view, active tab held by App). Working key `crm2`; the user never sees the key. A **second small
  page, `handover`**, holds Mona's queue and Workload. The design has neither, and Mona's spec row gives
  her no pipeline access (Q55).
- A new page key has to be added in all of: `navItems` and `APPS` (`src/lib/constants.js:8,26`);
  `CAPABILITIES` and `PAGE_CAPABILITY` (shared model); server `ALL_PAGES` (`server/index.js:8291`),
  without which every role save that ticks it fails with 400; the topbar eyebrow/h1 ternary chains
  (`App.jsx` ~2993-3071); `MEMBER_PAGE_TOGGLES`; `FEATURE_ROUTE_CAPABILITIES`; and a STAFF_READ_ALLOWED
  entry for each GET.

### 2.2 Route prefix, and the gates every request passes

- **Prefix `/integrations/crm/…`.** All 97 existing integration routes are under `/integrations/odoo/`.
  These records are not Odoo's. More importantly, `/integrations/odoo/crm(/…)` is already matched by
  the `viewCrm` feature gate and its `start_now` carve-out (`:3069-3087`), so living there would collide
  with the old routes during coexistence. Production nginx proxies `/` whole to :5000, and the Vite dev
  proxy forwards `/integrations`, so a new sub-prefix reaches Express in both.
- In mount order, each request passes: `routeAuthorityAudit` (`:2927`), then `requireAccount` on
  `/integrations`, then `ADMIN_INTEGRATION_MATCHERS`, then `clientDefaultDeny` (clients are refused
  because `/integrations/crm` is not on their list), then `staffScopeDeny` (GETs must be on
  `STAFF_READ_ALLOWED`, `:3006`), then `FEATURE_ROUTE_CAPABILITIES` (`:3069`, a new row per prefix), then
  the route's ROUTE_AUTHORITY wrapper, then the handler.
- **None of those layers checks company.** Firm-wide holders skip `staffScopeDeny` entirely: Head of
  P&O and the Managing Partner hold `firmWideAccess`. Every CRM handler therefore scopes by company
  itself, against the **stored** record (§4).

### 2.3 The existing CRM screen

**Nothing is removed until you say how it is retired (Q1).** Until then it keeps running untouched:
pages `crm`, `activity` and `lost`; 8 mutating routes plus 2 GETs, all on Odoo `crm.lead`; and the local
`crm-workflows.json`, which does not exist live. The new CRM never writes to `crm.lead` or to
`crm-workflows.json`.

When you give the word, retirement is one change, because a stale ROUTE_AUTHORITY declaration is a
census failure, and in `enforce` mode a census failure refuses every write, sign-in included:

- **Server:** the 8 route handlers **and** their 8 declarations (`:12506-12513`) **and** the test-side
  copy `docs/uid1620-expected-route-policy.mjs:16-23`; the `crm|activities` row of
  `FEATURE_ROUTE_CAPABILITIES` **and** its `start_now` carve-out. The Closings "start now" button uses
  `PATCH /crm/:id` and breaks unless it is re-homed. Also the `lost-reasons` entry on STAFF_READ_ALLOWED;
  the `/data` opportunities section; the daily `advanceDeliveredOneTimers` (writes `crm.lead` stage,
  `:12076`); and `ensureCrmTag` in `POST/PUT /services` (creates an Odoo `crm.tag`, `:7306`).
- **Client:** CrmView, ActivityView and LostView; the App-level CRM handlers; the `kz-crm-views` local
  storage; the notification types that navigate to `crm`; the Dashboard CRM cards and CFO/COO KPIs
  (Q4); and the **client portal's "updates from our team" feed**, which is built from CRM lead
  activities (`src/components/views/PortalView.jsx:64-67`, Q3).
- **Page keys:** removing `activity` and `lost` from `ALL_PAGES` makes a stored role row that still
  lists them fail its next save. That needs a role-row migration.
- **Tests:** about 11 docs harnesses call the routes, about 26 mock `crm.*`, and one rendered harness
  imports CrmView (Q8).
- **Capabilities:** only `viewActivity` and `viewLostClients` are used by nothing but the old CRM.
  `viewCrm`, `addLead`, `assignProjectManager`, `assignClientHandler`, `createEngagement` and
  `startAssignedProject` all have other consumers.

A third CRM surface exists: a **static prototype served by nginx on production port 9000**
(`/opt/kozman-crm/index.html`, dated 18 June). It is out of this lane (Q5).

### 2.4 Client contacts

Contacts are Odoo `res.partner` rows: children, by `parent_id`, of company partners. The new CRM does
**not** write contacts. Its clients link to their Odoo company partner through `odooPartnerId` (§1.3),
which is the key portal accounts, projects and staff visibility already use. Facts the brief should
know:

- `POST /client-contacts` creates partners **without `company_id`**. The Contacts screen keeps only rows
  whose company equals the selected one, so those contacts never render.
- `PUT` and `DELETE` check capability only: no company check, and no check that the target is a client
  (round 1b left them open).
- The screen's Edit and Delete send the string id `partner-<n>`, which the server parses as NaN and
  answers 400. This is from reading the code; it was not seen on the wire.
- In practice `manageClientContacts` reaches **9 titles** through role rows (§3.1).

Whether contacts move into the CRM client record is Q44b.

### 2.5 Existing engagements, Closings, and the project manager

- The handover writes a **delivery row** in the existing shape into `engagements.json`. The row
  **omits the `leadId` key**. *Revision 2 correction:* the earlier draft said `leadId: null`. The 7 live
  rows hold exactly `leadId: null`, and every lead-keyed filter compares with `Number()`
  (`:2403`, `:2437`, `:2476`, `:6241`), so a null would make CRM rows and the 7 live rows match each
  other. An absent key gives `NaN`, which matches nothing, and the CRM path never calls a lead-keyed
  helper.
- The row also carries a new `crmEngagementId`, `clientId` = the verified partner id, `clientName` =
  that partner's stored name, `service` = the exact template name, `managerId` = the PM's Odoo user id,
  and a new `projectManagerAccountId` = the PM's dashboard account id. It also has `companyId`, `type`,
  `cadence`, `termStart`, `durationMonths` and `durationConfirmed: true`, plus `origin: "crm"` and
  (for one-time rows) `startDate` and `endDate`.
- It then activates **that row by id** (§9.4 C1). Today activation is keyed by lead
  (`activateEngagements(leadId)`, `:2435`).
- **Closing sign-off authority, the Closings UI and part of the PM's visibility resolve the PM through
  the old CRM.** `projectManagerAccountId(projectId)` goes from engagement to
  `crmWorkflowForLead(engagement.leadId)` (`:2594`). Separately, `publicEngagement` (`:12101-12105`)
  **overwrites** any stored `projectManagerAccountId` with the workflow value, so storing the field is
  not enough on its own. Both are re-pointed in §9.4 C5.
- *Revision 2 correction:* the PM does not lose **visibility**. Visibility also comes from project
  ownership: `managerProjectIds(uid)` covers accounts holding `assignEmployees`, which the oversight
  template has, and the project's `user_id` is the PM (`:4609`). They lose **sign-off** and the
  **Closings UI**, and sign-off is broken for everyone today anyway (§9.9).
- The existing `PUT/DELETE /engagements/:id` and `/materialize` routes, declared `createEngagement` and
  reaching 6 titles live, can still edit a CRM-origin delivery row. Such edits never flow back to the
  CRM (Q63).
- The two "CHANGE HERE when the CRM data lands" comments (`:4575`, `:4900`) name the client-to-manager
  link as the future basis of manager visibility and authority. **Adopting it changes read scope across
  the whole dashboard.** I have left it out of every round below (Q70).

### 2.6 Company switcher, Insights, Dashboard

- The switcher is client-only state backed by local storage. Only the Administrator gets more than one
  company, and its list comes from Odoo through `/data`. The CRM must not trust it. The server scopes
  by `req.account.companyId`, and only the Administrator may pass a `companyId`.
- The existing **Insights → Workload** tab is not reusable. Its team comes from Odoo users filtered by
  **display-name regex**, it is empty for any role without `viewOrganization`, its capacity lives only
  in the browser, and it joins accounts to Odoo users by name. The new Workload (§4, route G8) uses
  account ids, and Odoo users linked **by email only**.

---

## 3. Capabilities, and who would receive each one today

Fifteen positions (20 company/title pairs) map to 9 templates and then to **6 stored rows**, which
confirms the brief:

| Row | Positions on it |
|---|---|
| `operations` | Operations Manager – Audit & Tax · Sr. Executive – Strategic Partnerships & Executive Office · Brand & Partnerships Executive · Business Operations Executive |
| `coo` | Head of Partnerships & Operations |
| `manager` | Tax Supervisor · Tax Manager · Sr. Accountant – Team Leader |
| `ceo` | Managing Partner |
| `senior` | Sr. Tax Associate · Sr. Accountant |
| `employee` | Tax Associate · Jr. Tax Associate · Accountant · Junior Accountant |

All 13 live rows have `capabilitySchemaVersion` null, so each position receives **its template ∪ its
row's stored actions**. The live row actions that matter: `operations` = addLead, manageMembers,
manageClientContacts. `coo` = 10 actions, including createEngagement, addLead, manageRoles,
manageMembers, manageClientContacts. `manager` = 8 actions, including addLead, createEngagement,
manageClientContacts, runFirmWideJobs.

### 3.1 Today — the CRM-relevant capabilities that already exist

Abbreviations: MP Managing Partner, HPO Head of P&O, SE Sr. Executive, BPE Brand & Partnerships, BOE
Business Operations, OM Operations Manager, TS/TM Tax Supervisor/Manager, SATL Sr. Accountant – Team
Leader, SA Sr. Accountant, STA Sr. Tax Associate. **Bold = received only through the shared row,
not the position's own template.**

| Capability | Positions receiving it today | After one unchanged Save of each row |
|---|---|---|
| viewCrm | MP, HPO, SE, BPE | MP only |
| addLead | MP, HPO, SE, **TS, TM, SATL, OM, BPE, BOE** (9) | 9 |
| assignProjectManager | MP, HPO, SE, TS, TM, SATL, OM | MP only |
| assignClientHandler | MP, HPO, SE | MP only |
| createEngagement | MP, HPO, SE, **TS, TM, SATL** | MP, HPO, TS, TM, SATL |
| startAssignedProject | MP, HPO, SE, TS, TM, SATL, OM | MP only |
| viewClientContacts | 11 titles (all but the four basic ones) | MP only |
| manageClientContacts | MP, **HPO, SE, TS, TM, SATL, OM, BPE, BOE** (9) | 9 |
| viewAllClientContacts | MP, HPO, SE, BOE | MP only |
| viewInsights | MP, HPO, OM, BOE | MP only |
| firmWideAccess | MP, HPO | MP only |
| manageMembers | MP, **HPO, SE, OM, BPE, BOE** | 6 |

**The new CRM should reuse none of these.** Reusing `addLead` would let Business Operations, the Tax
Supervisor and Tax Manager, Sr. Accountant – Team Leader and the Operations Manager create leads today.

### 3.2 Proposed capabilities (new names; each route declares exactly one)

| Capability | What it opens | Spec says it goes to |
|---|---|---|
| `crmPipeline` | the CRM page: Pipeline and client search; create clients and opportunities; move New→Won; Lost; reopen | Brand & Partnerships ("Pipeline"). Also held by every Full holder. |
| `crmFull` | the Today, Renewals, Engagements, Clients and Reports tabs and their actions | Sr. Executive; Head of P&O |
| `crmStartWork` | "Start work" on a Won opportunity (unsigned exposure) | **not stated (Q41)** |
| `crmHandover` | the handover page: queue, Workload, assign PM, create the project | Mona (Q42) |
| client contacts | the **existing** `viewClientContacts` / `viewAllClientContacts` / `manageClientContacts` | Sr. Exec, Head of P&O, Brand, Business Ops. View or edit is Q44. |
| insights | the existing Insights page (all four already have it by template) **or** a CRM Reports capability | Head of P&O, Business Ops (Q43) |

### 3.3 Who would actually receive them today

If granted by **template** (the only route that can tell the positions apart):

| Capability → templates | Positions that receive it | Live accounts that would hold it now |
|---|---|---|
| crmPipeline → crm_executive, partnerships_operations, brand_partnerships | SE, HPO, BPE (both companies) **plus MP and Administrator automatically**, because the `company_ceo` and `administrator` templates hold every capability key | HPO (co 1), MP (co 1), Administrator; SE 0, BPE 0 |
| crmFull → crm_executive, partnerships_operations | SE, HPO **+ MP + Administrator** | HPO (co 1), MP (co 1), Administrator |
| crmHandover → business_operations | **every** Business Operations Executive, both companies, **+ MP + Administrator** | Mona (co 1), MP (co 1), Administrator |
| crmStartWork | depends on Q41 | — |

Two consequences:

- **One dormant, company-less legacy account** resolves to the Head of P&O template through its
  `hr_head` roleKey (`LEGACY_ROLE_TEMPLATE.hr_head`), so it would receive `crmFull`. It has no company,
  so under the brief's rule it sees nothing (Q46).
- **Benchmark would have no CRM user except the Administrator.** No Benchmark account holds a CRM
  position.

If granted by **row** instead, the four `operations`-row positions cannot be separated. `crmFull` on
the `operations` row reaches the Operations Manager, Brand & Partnerships and Business Operations as
well as the Sr. Executive. `crmHandover` on that row reaches all four.

### 3.4 What undoes the template grant

- **An unchanged Save** of the `operations` row in Settings stamps v1. The Sr. Executive falls from 15
  capabilities to 3, Brand & Partnerships from 8 to 3, Business Operations from 9 to 3, and every CRM
  capability they held by template disappears. A Save of `coo` drops Head of P&O from 23 to 10. Ticking
  a CRM capability on the row to restore it then grants it to all four positions on the row.
- **Per-account overrides** can separate one person, but only the Administrator can set them, and the
  roster reconciliation resets them.
- The durable fix is the **role-row split, round 2a**, which is not built (Q48).
- The spec titles use an **en dash** ("Sr. Executive – …", "Sr. Accountant – Team Leader"). The code's
  position table uses ASCII hyphens, so the en-dash spellings resolve to **no template** (measured with
  `roleTemplateForPosition`, Q51).

---

## 4. Routes

Every write is a top-level `app.<verb>("/integrations/crm/…")` with a string path, registered before
`auditRouteAuthority()` runs, with **one** entry in the `ROUTE_AUTHORITY` list (`:12501`) keyed
`` `${METHOD} ${path}` `` and **one capability**. Nothing is any-of, and no `ownershipAllowed` is used.
Every capability named must already exist in `CAPABILITIES`; the wrapper has no Administrator bypass,
so an unknown name refuses everyone. Production runs `ROUTE_AUTHORITY_MODE` = **report**: it is set
neither in `.env` nor in the process environment, so the code default applies. The wrappers still
refuse by capability in report mode. Only undeclared routes are merely logged. Each round's new
declarations go into `docs/uid1620-expected-route-policy.mjs` in the same commit.

**Company check.** The wording in the tables below means:

| Term | Meaning |
|---|---|
| **create** | `companyId` := the caller's company. A non-admin sending any other `companyId` gets **403**. A company-less non-admin gets **403** (nothing in scope). The Administrator must send `companyId`, and it must be one of the known companies (Q-E1). |
| **stored** | Load the record by id. If it is missing, or `!sameCompany(caller, record.companyId) && !isExactAdministrator(caller)`, return **404**, the same answer as not found, so ids in another company cannot be probed. `sameCompany` fails closed on an empty company (`shared/company-role-model.mjs`). **Never** the body-first `req.body.companyId ?? stored ?? caller` precedence of the old `crmAssignmentPlan`, and never the fail-open inline `Number(account.companyId) && …`. |
| **refs** | Every referenced record or account (client, handler, PM, partner) must be in the **record's** company. |

**Every write also:**

- sends `version` and gets 409 on a mismatch;
- takes the actor from the session;
- goes through `localMutationWithAudit` with category `crm` and facts `{companyId, ids, from→to}`, so
  that it either happens with a durable audit entry or does not happen;
- notifies by `targetAccountId` only, after a `sameCompany` check on the target. Role-audience
  broadcasts carry no company.

### 4.1 Writes

| # | Round | Route | ROUTE_AUTHORITY | Company | Notes |
|---|---|---|---|---|---|
| 1 | 1a | `POST /integrations/crm/clients` | `capabilityAuthority("crmPipeline")` | create | Duplicate `nameKey` in the same company gives **409** with the candidates. An optional `odooPartnerId` is validated by an Odoo **read**: `is_company` and same `company_id`. |
| 2 | 1a | `PATCH /integrations/crm/clients/:id` | `"crmPipeline"` | stored | name, `dubai`, archive |
| 3 | 1b | `POST /integrations/crm/opportunities` | `"crmPipeline"` | create + refs | `services[]` becomes N records in one write. Stage is computed. Notifies the Client Handler. |
| 4 | 1b | `PATCH /integrations/crm/opportunities/:id` | `"crmPipeline"` | stored + refs | sale fields, handler, term |
| 5 | 1b | `POST /integrations/crm/opportunities/:id/stage` | `"crmPipeline"` | stored | `to ∈ new…won`; appends history |
| 6 | 1b | `POST /integrations/crm/opportunities/:id/lost` | `"crmPipeline"` | stored | reason key required |
| 7 | 1b | `POST /integrations/crm/opportunities/:id/reopen` | `"crmPipeline"` | stored | Q19 |
| 8 | 2 | `POST /integrations/crm/opportunities/:id/start-work` | `"crmStartWork"` | stored | only at `won` with a term; creates a `provisional` engagement |
| 9 | 2 | `POST /integrations/crm/opportunities/:id/sign` | `"crmPipeline"` ⟂ Q41b | stored | Creates the engagement, or activates the provisional one, and sets handover `queued`. This is also the Engagements tab's "Mark signed". Notifies `crmHandover` holders in the company. |
| 10 | 2 | `PATCH /integrations/crm/engagements/:id` | `"crmFull"` | stored | notice days, volume, term before handover |
| 11 | 2 | `POST /integrations/crm/engagements/:id/complete` | `"crmFull"` | stored | one-off delivered (Q24) |
| 12 | 2 | `POST /integrations/crm/engagements/:id/follow-up` | `"crmFull"` | stored + refs | creates a follow-up opportunity, or dismisses (Q25) |
| 13 | 4b | `POST /integrations/crm/handovers/:engagementId` (revision 2: one route does assign, create and retry) | `"crmHandover"` | stored + refs | **The only CRM route that writes to Odoo.** Body: `{projectManagerAccountId, partner: {linkId} \| {create: true}, version}`. Answers **202** with the recorded state after the claim (Q84), and the queue shows the outcome. See §9. |
| 14 | 5 | `POST /integrations/crm/engagements/:id/renewal/review` | `"crmFull"` | stored | floor check server-side (Q29) |
| 15 | 5 | `POST /integrations/crm/engagements/:id/renewal/propose` | `"crmFull"` | stored | |
| 16 | 5 | `POST /integrations/crm/engagements/:id/renewal/renew` | `"crmFull"` | stored | creates the next term (Q27/Q28) |
| 17 | 5 | `POST /integrations/crm/engagements/:id/lapse` | `"crmFull"` | stored | reason key required |
| 18 | 5 | `PUT /integrations/crm/settings/:companyId` | `capabilityAuthority("viewAdministration")` **plus** `settingsAdministratorOnly` in the handler (`:7328`) | explicit (Administrator) | integer and range validation; there is no precedent for it (Q38) |

There are no DELETE routes (Q37).

### 4.2 Reads

GETs cannot be declared. Each needs: its handler scoping rows to the caller's company **before** it is
added to `STAFF_READ_ALLOWED` (the list's own rule, `:3006`), and a `FEATURE_ROUTE_CAPABILITIES` row.
Rows are checked in order and the first match wins.

| # | Route | Feature-gate row | Returns |
|---|---|---|---|
| G1 | `GET /integrations/crm/clients` | `crmPipeline` | the company's clients with computed status |
| G2 | `GET /integrations/crm/clients/search?q=` | `crmPipeline` | CRM clients, plus the company's Odoo client partners (read-only; Q11) |
| G3 | `GET /integrations/crm/opportunities` | `crmPipeline` | |
| G4 | `GET /integrations/crm/engagements` | `crmFull` | |
| G5 | `GET /integrations/crm/today` | `crmFull` | digest computed on the server, from the server's "today" |
| G6 | `GET /integrations/crm/reports` | `crmFull` (or a reports capability, Q43) | every figure computed on the server, from one definition |
| G7 | `GET /integrations/crm/handovers` | `crmHandover` | the queue |
| G8 | `GET /integrations/crm/workload` | `crmHandover` | per eligible PM: CRM engagements and clients held as PM, plus open Odoo tasks. The tasks come from a **read-only**, targeted `project.task` read (`user_ids in [uids]`, the project's company = the caller's). Uids are resolved from **email-matched** links only; an account with no email match shows "not linked" and is never matched by display name. The definition of "open" is Q53. |
| G9 | `GET /integrations/crm/settings` | `crmPipeline` | the company's row |
| G10 | `GET /integrations/crm/handovers/:engagementId/partner-candidates?q=` (revision 2) | `crmHandover` | A **read-only**, company-scoped picker for decision 1. Candidates are `res.partner` with `is_company = true` and `company_id = C`, excluding the firm's own `res.company` partners, with `search_count` for truncation. Exact collisions are flagged with the existing `companyAmbiguityKey`, and a looser fold (punctuation, "L.L.C.") only *ranks* suggestions. A second search lists same-name partners that are archived, company-less or in the other company, labelled "exists elsewhere — not linkable". Mona always confirms by id. |

The order in `FEATURE_ROUTE_CAPABILITIES` must be `handovers|workload → crmHandover`, then
`engagements|today|reports → crmFull`, then `/integrations/crm/ → crmPipeline`.

### 4.3 Route 13 — the handover

**Superseded by §9 in revision 2.** The first draft's nine steps had three flaws the second mapping
found:
- a version check at request start does not stop two requests that both read version N;
- one single-flight on the CRM engagement does not exclude the five other paths that write the same
  delivery row;
- recording the delivery row id only on success lets a retry mint a second project.

§9.3 replaces the steps, §9.6 gives the write order, and §9.7 gives the company checks.

---

## 5. Proposed rounds

The brief's suggested order was: pipeline and clients; engagements and the handover to Mona; Workload;
renewals and Today; reports. **I agree with the first half and would change two things.**

- **Engagements and the handover are two rounds.** Engagements are pure local state. The handover is
  the only code that writes to production Odoo, and it has four prerequisites that are not code:
  templates, partner links, the Benchmark PM pool and the PM's Odoo link. It should be the smallest
  round and audited alone.
- **Workload comes *before* the handover.** Mona uses it to choose the PM. It is read-only.

| Round | Contents | Writes / reads | Depends on | The audit should prove |
|---|---|---|---|---|
| **0 — answers (no code)** | Answers to the questions marked **[R1]**. Operator content: templates for the services you expect to hand over. **On this build only the Administrator can write them (Q72).** *Revision 2:* also an Odoo read by someone allowed to make one: does the integration user have company 2 at all (Q83)? | — | — | — |
| **1a — foundation and clients** | vocabulary module; `crm-records.json` and `crm-sequence.json`; malformed-store handling; the new page with the Clients tab (prospects only at this stage); capabilities `crmPipeline` and `crmFull` in CAPABILITIES and templates; search-before-create | 2 / 2 | Q1, Q11-Q13, Q35, Q48 | company scope on every verb, incl. GETs; duplicate refusal; ids never reissued after a delete; malformed file backed up and refused; actor from the session; no label outside the module |
| **1b — pipeline** | opportunities: multi-service create, edit, stage New→Won, Lost, reopen; the board with families, search, stalled flag and value; Client Handler notified by id | 5 / 1 | 1a; Q9, Q10, Q14-Q22 | starting stage computed, not taken from the body; reason required; handler in the same company; history append-only |
| **2 — engagements (no Odoo)** | Start work (provisional), Sign (the engagement plus handover `queued`), complete, follow-up; the Engagements tab; computed client status; unsigned exposure | 5 / 1 | 1b; Q23-Q26, Q41, Q56 | one engagement per service/client/term; Sign and Start work are idempotent; the queue appears; no Odoo call is reachable |
| **3 — handover page and Workload (read-only)** | `crmHandover` capability; the handover page; queue; Workload; *revision 2:* the partner picker (G10) and an email-only Odoo-user resolver. `odooUserLinkForAccount` reports `resolved` for a name match too, and its cache hides which one matched. | 0 / 3 | 2; Q42, Q49, Q52-Q55, Q74-Q75 | no display-name matching anywhere; the Workload scope; queue and picker company-scoped |
| **4a — core changes, opt-in (revision 2)** | §9.4 C1-C9: by-id activation, strict template, one-time dates, project marker, stored PM read by sign-off and `publicEngagement`, delivery-row lock, never-reissued delivery ids, strict stages, company-checked auto-assign. **No new route, no CRM caller yet.** | 0 / 0 | 2; Q63, Q64, Q79-Q82 | **The 7 live VAT rows behave exactly as before** (regression, and a mutation per option). Each option is non-vacuous: it fails with the option removed. |
| **4b — the handover (Odoo write)** | route 13 (§9.3); partner link or create; outcomes in the queue; write order and recovery (§9.6); PM notified by id | 1 / 0 | 3, 4a; **templates exist**; Q56-Q59, Q71, Q73, Q76-Q78, Q83-Q85; **round 1b merged** (Q66) | Against a loopback mock that can commit-then-error and delay: one project under concurrency (including against PUT, materialize, DELETE and the monthly job); a retry after commit-then-error adopts rather than duplicates; each refusal happens **before** any Odoo write; wrong company refused *with effect*; no name-based partner; read-back correct; audit durable with the session actor |
| **5 — renewals, Today, settings** | review, propose, renew (next term), lapse; the Today digest; the settings store and Administrator route | 5 / 2 | 2 (not 3/4); Q27-Q34, Q38 | next term chained, old term `renewed`; the floor applied on the server; "today" in the chosen zone; lapse never summed with lost |
| **6 — reports** | every figure computed on the server | 0 / 1 | 1b (stage history) and 5 (term chain); Q-R | each figure traced to records; lost and lapsed never summed |
| **7 — retire the old screen** | everything in §2.3, in one change | − 8 routes | **your word (Q1)** and 4 | census clean; Closings "start now" re-homed; no stale declaration; the portal feed decided |

Rounds 5 and 6 depend on round 2 but not on 3 and 4. **If the handover blockers stall (templates,
Benchmark PM), renewals can go first.** Round 1a is the largest; it could be split further if its audit
surface is too wide. Each round is audited by someone other than its builder: I do not audit my own
work.

External dependencies:

- **Round 2a (role-row split)** should land before any CRM capability reaches real users, or the
  Settings trap in §3.4 applies (Q48).
- **Round 1b** must merge before round 4b (Q66).
- **default-deny-writes** does not block anything: every new route is declared, so it passes that
  backstop either way.
- *Revision 2:* three existing defects are flagged as separate tasks, not part of the CRM rounds.
  - **Closing sign-off cannot succeed** (§9.9). Until that is fixed, re-pointing sign-off to the CRM PM
    (C5) has nothing to deliver.
  - **Service-template saves report success on failure**, which matters now because the firm is about
    to write ten templates.
  - **`const notifications` throws on a failed save.**

---

## 6. Open questions

Tags mark the round each question blocks: **[R1]** round 1a/1b, **[R2]**, **[R4]** handover, **[R5]**
renewals, **[R6]** reports, **[R7]** retirement.

### A. Scope and coexistence

- **Q1 [R1]** How is the old CRM retired, and until then how do the two coexist? Options: (a) the new CRM
  ships visible to the Administrator only until you switch; (b) both are live, with the risk of double
  entry; (c) the old one is hidden when the new one ships. Nothing is removed without your word.
- **Q2 [R7]** Live Odoo `crm.lead` records, if any (count unknown; the old CRM was used 2026-09-08/09):
  leave them in Odoo untouched, or is there anything to carry over? "No import" says no; please confirm.
- **Q3 [R7]** The client portal's "updates from our team" feed reads CRM lead activities. When the old CRM
  goes: replace it, drop it, or keep reading old leads? The new design has **no notes or activity log at
  all**. Are notes on opportunities or clients in scope?
- **Q4 [R7]** The Dashboard CRM cards (deals, won revenue, stage breakdown) and the CFO/COO KPIs read Odoo
  opportunities. Should they switch to the new store, be removed, or stay?
- **Q5** Is the static CRM prototype on production port 9000 retired with the old screen? It is outside
  this lane; I flagged it and did not touch it.
- **Q6 [R7]** `advanceDeliveredOneTimers` (daily `crm.lead` stage writes) and `ensureCrmTag` (Odoo tag
  created on every service save) keep running after retirement unless they are removed. Should they be
  removed with the screen?
- **Q7 [R1]** The 7 live VAT retainers stay outside the CRM ("starts empty"), so **their renewals, due
  around mid-2027, will not appear in CRM Renewals**. Is that intended?
- **Q8 [R7]** Old-CRM harnesses: delete them, or port the ones that encode security regressions?

### B. Clients and opportunities

- **Q9 [R1]** Client Handler per opportunity (the brief says "chosen when the lead is created") or per
  client? If per opportunity, which one does the client screen show?
- **Q10 [R1]** "Anyone with CRM access" as Client Handler: does pipeline-only count? Same company only (I
  assume yes)?
- **Q11 [R1]** Search before create: CRM clients only, or also the company's Odoo client partners
  (proposed)? Picking a partner would link it and make the client "existing".
- **Q12 [R1]** "Existing client" (→ Assessment) means: any engagement in any state? An Odoo client
  partner with a project? A churned client? A client with only lost opportunities?
- **Q13 [R1]** Which names count as the same client (case, spaces, punctuation, "L.L.C.", Arabic versus
  Latin spelling)? Should a duplicate be refused, or warned and confirmed?
- **Q14 [R1]** When one lead has several services, are the opportunities independent after creation, or
  do they keep a shared handler, stage or dates?
- **Q15 [R1]** Money: whole Egyptian pounds (as in the design) or piastres? VAT-inclusive or not? Keep
  the "LE" label?
- **Q16 [R1]** **Dubai.** Which company do Dubai clients belong to? **Are any billed in another
  currency?** If yes, I stop before any Dubai record is created (brief). Is Dubai a label on the client
  or on the engagement?
- **Q17 [R1]** What do "volume tiered" and "by milestone" record (tiers? a milestone list?), and how do
  they count in pipeline value and in reports?
- **Q18 [R2]** Volume: who records the actual monthly volume, and how often? Or does it come from Odoo? Is
  the volume gauge in scope for the first engagements round?
- **Q19 [R1]** Can stages move backwards? Can Lost be reopened, and at which stage? Can Signed be undone?
- **Q20 [R2]** Signed means "letter signed, deposit in". Is a deposit a condition of signing, a recorded
  field, or neither?
- **Q21 [R1]** Term captured at Won: is the start a month (existing delivery rows use `YYYY-MM`) or a day?
  Is it the signing date or a chosen date? For one-off work, an end date or a duration?
- **Q22 [R1]** Final lost and lapse reason lists (the design shows 4 lost and 6 lapse reasons, with
  different report labels). Is "Other + note" allowed? Are the lists fixed in code or editable in
  Settings?

### C. Engagements, renewals, Today

- **Q23 [R2]** Can a recurring engagement lapse mid-term (early termination), or only at renewal? Can a
  one-off lapse, or only be cancelled?
- **Q24 [R2]** Who marks a one-off complete: a CRM user, or derived from the Odoo project?
- **Q25 [R2]** "Finished work with no follow-up": what clears it? A new opportunity, or an explicit
  dismissal?
- **Q26 [R2]** Client status precedence when several apply (proposed in §1.8). What status does a client
  with only lost opportunities get?
- **Q27 [R5]** Renewal as a **new term record** chained to the previous one (proposed), instead of the
  design's in-place extension. Is the next term the same length, starting the day after?
- **Q28 [R5]** Does renewing a recurring engagement need a **new Odoo project** (a second handover), or
  does the existing project continue? Existing project end dates are written once and never updated
  (D10).
- **Q29 [R5]** The fee floor: warn (as in the design) or block? If allowed below the floor, is a note
  required? Keep the design's suggested fee (last × 1.15, rounded to 500)?
- **Q30 [R2]** The notice window's default (the design uses 30, 60 and 90). Is it set at signing and
  editable later?
- **Q31 [R5]** When a term has ended with nothing signed ("working without a letter"), should anything
  happen automatically, or is it only flagged?
- **Q32 [R5]** "Today: what changed overnight." Current-state counts (what the design actually computes)
  or real overnight changes (which need daily snapshots)?
- **Q33 [R1]** "Stalled" threshold, 14 days in the design: fixed, or a setting?
- **Q34 [R5]** Time zone for "today", notice windows and overdue: Africa/Cairo? The production host runs
  UTC and the existing code uses UTC dates. What applies to Dubai?

### D. Stores and settings

- **Q35 [R1]** A malformed CRM store is backed up and then… does the **whole dashboard refuse to boot**
  (the existing precedent), or is only the CRM switched off?
- **Q36 [R1]** Free text is silently cut to 512 characters and flattened to one line by the store layer.
  Is it acceptable to refuse notes longer than 512 at input? Or do you need longer, multi-line notes,
  which means a deliberate exception to the store boundary?
- **Q37 [R1]** Is any CRM record ever hard-deleted, for example a mistyped lead? The proposal is no:
  archive only.
- **Q38 [R5]** Fee floor, default notice days, stall days, suggested uplift: **per company or
  firm-wide?** Edited by the Administrator only, since Settings is Administrator-only today?
- **Q39 [R1]** Where does the catalogue (the 11 services, their families and suggested type) live? (a) In
  the vocabulary module, each entry naming its template exactly (proposed), or (b) Settings → Services
  becomes the catalogue, with family and type added to the template records.
- **Q40 [R1]** Can a lead use a service outside the 11? The empty `custom-services.json` exists.
- **Q-E1 [R1]** The Administrator has no company. When the Administrator creates a CRM record, which
  company list is valid? The live `res.company` read from Odoo, the host's `UID1723_*` pair (1 and 2),
  or something else? I will not hard-code 1 and 2.

### E. People and capabilities

- **Q41 [R2]** Which positions get **"Start work from Won"**? The spec table does not say.
- **Q41b [R2]** Who may move a deal to **Signed**, which triggers the handover? Pipeline-only
  (Brand & Partnerships) too, or Full only?
- **Q42 [R3]** Mona's "assign a PM": grant it through the Business Operations Executive template (every
  holder of that position in both companies; today only her), or through a per-account override (set by
  the Administrator only, and reset by the roster reconciliation)?
- **Q43 [R6]** "Insights" in the spec (Head of P&O, Business Ops): the existing Insights page, which
  both already have, or the CRM **Reports** tab? If Reports, Business Ops needs the CRM page with
  Reports only.
- **Q44 [R1]** "Client contacts" in the spec: view, view every contact in the company, or edit?
  `manageClientContacts` already reaches 9 titles through role rows.
- **Q44b** Do contacts stay in the Odoo Contacts feature (proposed), or move into the CRM client?
- **Q45 [R1]** The Managing Partner and the Administrator receive every new capability by construction,
  including Start work and PM assignment. Is that intended?
- **Q46 [R1]** The dormant, company-less legacy account on the `hr_head` row would receive Full CRM
  through its template. It sees nothing, because it has no company. Is that acceptable, or should it be
  removed first?
- **Q47** The shared `operations` row gives Brand & Partnerships and Business Operations `addLead`,
  `manageMembers` and `manageClientContacts`, which their own templates do not grant. Should they keep
  them? This is round 2a territory; the CRM avoids those names either way.
- **Q48 [R1]** Should round 2a (role-row split) land before the CRM reaches users? Until it does, one
  unchanged Save of the `operations` row removes the CRM from four positions.
- **Q49 [R3]** PM eligibility by position = the `staff_oversight` template, which is exactly Tax
  Supervisor, Tax Manager and Sr. Accountant – Team Leader. **That excludes the Operations Manager and
  the Managing Partner**, who are eligible under the old CRM's rule (`signoffMonthlyClosing`). Is that
  right?
- **Q50 [R4]** **Benchmark has no Sr. Accountant – Team Leader and no CRM-capable account.** Who runs
  Benchmark's CRM and takes its handovers? Is Mona meant to handle Benchmark (she is in company 1, and
  only the Administrator crosses companies)?
- **Q51** Position titles: the brief uses an en dash, the code's table an ASCII hyphen. Which spelling is
  in the roster sheet?
- **Q52 [R3]** Who may see Workload? It shows colleagues' open-task counts beyond each viewer's own
  project scope.
- **Q53 [R3]** "Open task" for Workload: Odoo state only, or state or stage name? (Six definitions exist
  in the code.) All open tasks, or only those due this month, as the current Insights view counts?
- **Q54 [R3]** Workload people: only PM-eligible accounts, or everyone? Is showing "not linked" (never
  matching by name) acceptable for a PM whose Odoo login is not their email?
- **Q55 [R3]** The handover queue and Workload on their own page (proposed) or as a CRM tab? The design
  has neither.

### F. The handover and Odoo

- **Q56 [R2]** Which event queues the handover: **Signed only, or also Start work?** If work starts at
  Won, who creates the Odoo project for the unsigned work? *Revision 2:* decision 3 ("the start date is
  the day work starts") suggests work can begin before the project exists. The design handles either
  answer, because the queue is a view over engagement state.
- ~~**Q57**~~ **DECIDED (addendum):** the firm writes the templates. The CRM refuses a handover for a
  service with no template and says so plainly, naming the service. Who can write templates on this
  build is Q72.
- ~~**Q58**~~ **DECIDED (addendum):** at handover the CRM creates or links the client's Odoo contact:
  exactly one, in the client's own company, matched deliberately and never by display name. Design in
  §9.3 step 3 and §9.6. The questions it leaves are Q74 and Q75.
- **Q59 [R4]** If the PM's Odoo user is not linked by email: refuse (proposed), or create the project
  without an owner?
- **Q60 [R4]** Delivery cadence for recurring work: monthly for everything? Quarterly and yearly
  periods are handled as their first month (D11). Where does cadence come from: the template, the
  service, or the sale? The sale's billing basis is not a delivery cadence.
- **Q61 [R4]** `AUTO_MONTHLY_ENGAGEMENTS_ENABLED=false` in production. **Retainers created by a handover
  get their first period and then nothing more** until someone runs materialize. Is re-enabling the
  monthly job planned?
- ~~**Q62**~~ **DECIDED (addendum):** a one-time project's **end date is the end date agreed in the
  sale**, and its **start date is the day work starts**. Built as §9.4 C3: the dates go in the same
  create call, and rows without the fields behave as today. Which recorded date counts as "the day work
  starts" is Q71. Whether one-time tasks get deadlines is Q86.
- **Q63 [R4]** Should delivery rows created by the CRM be locked against the existing
  `PUT/DELETE /engagements` and `/materialize` routes? Today 6 titles can edit those rows, and their
  edits never reach the CRM.
- **Q64 [R4]** Re-point closing sign-off authority and PM project visibility to the CRM's PM
  (proposed)? Otherwise a CRM-assigned PM gets neither. *Revision 2:* visibility survives through
  project ownership. Sign-off and the Closings UI do not, and sign-off is broken for everyone today
  (§9.9), so re-pointing it (C5) only pays off once that separate fix lands.
- **Q65 [R4]** Replace the role-broadcast engagement notifications ("managers", no company) with
  notifications by account id for CRM-origin rows?
- **Q66 [R4]** Must round 1b merge before round 4? The new route checks company itself, but 1b is what
  stops a firm-wide account in one company editing another company's delivery rows.
- **Q67 [R4]** The Odoo write gate permits whenever the database is `kozmandb`, **which is
  production**. Do you want an extra switch, off by default, for the CRM handover?

### I. Raised by the addendum (revision 2)

- **Q71 [R4b]** "The day work starts" for a one-time project: the day someone pressed **Start work** at
  Won (if work started before signing), otherwise the **signing** day, otherwise the **handover** day?
  In which time zone (Q34)?
- **Q72 [R0]** **Who writes the templates?** On this build all four service-template routes call
  `settingsAdministratorOnly` (`:7337`, `:7365`, `:7435`, `:7463`), and the Settings page is refused to
  anyone who is not the Administrator. So "Mona or the managers" cannot. Beneath that:
  - The managers hold `createEngagement` through their live row.
  - Mona does not hold it, so the outer matcher (`:2914-2920`) refuses her too.
  - Templates are **firm-wide** (no company field), so one author's template governs both companies.
  - Every template create also writes an Odoo `crm.tag` in production.
  - Should the Administrator write the ten for now, or should service-template authoring be opened
    (to whom, and for both companies)?
- **Q73 [R4b]** **A client that already has a live pre-CRM project for the same service.** Example: one
  of the 7 VAT retainers, running 2026-07 to 2027-06. If the CRM hands over a VAT Return engagement for
  that client with an overlapping term, should it be refused and named (proposed: "already has VAT
  Return project #P from before the CRM"), linked to that project as "already existed", or given a
  second project? Today nothing compares across rows, so it would be a second project.
- **Q74 [R3]** **A client served by both firms.** Decision 1 means one partner in each company. The
  existing portal-binding gate folds names **firm-wide** and refuses a name held twice, so neither
  partner could then be bound to a portal account. Should the gate be scoped per company? Or is a
  shared partner acceptable after all?
- **Q75 [R3]** Mona chooses "create new" but an exact-name partner already exists in the same company
  (active or archived). Proposed: refuse and make her link it. The server re-checks at create time, not
  only when the picker was shown.
- **Q76 [R4b]** Crash and commit-then-error recovery needs a marker on the created records:
  - `[[KZCRM|eng:<id>|delivery:<id>]]` in `project.project.description`;
  - `[[KZCRM|client:<id>]]` in `res.partner.comment`.

  Precedent: `[[KZUP|…]]` and `[[KZACT|…]]` markers already exist. Staff can see a project's
  description. Is that acceptable? The only alternative is an Odoo-side field, which needs an Odoo
  schema change.
- **Q77 [R4b]** Recurring engagement whose start month is **in the future**: today the core creates the
  project and milestones but **no tasks**, and the monthly job that would add them is off. Proposed:
  create the first period's tasks at handover. `materializeEngagement(eng, uptoYm)` already takes the
  month, so this needs no core change.
- **Q78 [R4b]** Recurring engagement whose start month is **in the past** (handover in a later month):
  should the core create every past month's tasks, all overdue at creation (measured: 57 tasks for a
  2026-07 start), or should delivery start from the current month?
- **Q79 [R4a]** Strict template resolution (refuse rather than fall back to the first template): for
  CRM-origin rows only, or for every row? For the 7 live VAT rows it changes behaviour only if
  VAT Return is renamed or deleted. Today that silently falls back to VAT Return; strict makes it fail
  loudly.
- **Q80 [R4a]** Editing a template reaches **back into past periods**. `PUT /services` replaces the stage
  lists, and the next reconcile creates the new or renamed tasks in every earlier month, overdue. Should
  CRM-origin rows keep a **snapshot** of the template taken at handover, or should reconcile touch only
  the current and future periods?
- **Q81 [R4a]** The PM's default named template auto-assigns tasks to employees with **no company
  check**. With no manager at all it even picks an unrelated template (`Number(null)` is 0, which
  matches a `null` default). Proposed for CRM projects: auto-assign only same-company employees and name
  the skipped ones in the outcome. Or should auto-assign be off?
- **Q82 [R4a]** `closingOffsetDays` for CRM retainers: 7 as today, or 0? With 7, the sign-off
  period check fails for every closing (§9.9). With 0, the due and overdue timing of `scanClosings`
  changes. This is tied to the separate sign-off fix.
- **Q83 [R0]** Does the Odoo **integration user** have company 2 (Benchmark) in its `company_ids`?
  Every call is made as that one user with no company context. If it lacks Benchmark, no Benchmark
  partner or project can be read or created. Answering needs one Odoo read by someone allowed to make
  it.
- **Q84 [R4b]** A handover is about 30-60 sequential Odoo calls, each with a 45 s timeout. Should the
  route answer **202** after the claim and let the queue show the outcome (proposed), or answer
  synchronously? In both cases the outcome is recorded on the server and never inferred from the HTTP
  response.
- **Q85 [R4a]** Should CRM-origin delivery rows be **refused** by `PUT/DELETE /engagements`,
  `/materialize` and the admin test-artifact cleanup (proposed; this restates Q63)? Those paths run with
  no company check, and their edits never reach the CRM.
- **Q86 [R4b]** One-time tasks: today every task is created with **no deadline**. With the agreed start
  and end dates available, should tasks be staggered across that span (`createTemplateTasks` already
  supports it), all fall due on the end date, or have no deadline as today?

### G. Reports

- **Q-R1 [R6]** Definitions for "Where revenue came from": **New client**, **Expansion**,
  **Reactivation**, **Renewal**. Is "signed value, rolling 12 months" annualised or the term value? How
  are one-off totals combined with recurring?
- **Q-R2 [R6]** "Renewal rate by value", "average uplift at renewal" and "renewals that went overdue":
  exact formulas and periods?
- **Q-R3 [R6]** Funnel "Where deals die": does it count deals that ever *reached* each stage in 12
  months, or deals that *left* from each stage? Deals from before the CRM existed will be absent (no
  import).

### H. Process

- **Q68** Production runs `ROUTE_AUTHORITY_MODE=report` (the default; not set). Is a switch to `enforce`
  planned? It does not change the CRM design, but it changes the cost of a declaration mistake.
- **Q69** The unmerged branches (default-deny-writes, round 1b): what is the merge order relative to
  round 1a? New routes pass default-deny because they are declared.
- **Q70** The "CHANGE HERE when the CRM data lands" visibility model (managers see their clients'
  projects through the CRM's client-to-manager link): in scope later, or never? It changes read scope
  across the whole dashboard.

---

## 7. What I did not check

- **Odoo**, nothing at all: the `crm.lead` count; `crm.stage` rows; whether live `crm.tag` names match
  the catalogue; `res.company` currencies (the Dubai question); partner `company_id` coverage; which
  company Odoo assigns when `company_id` is omitted.
- **The running server:** nothing was booted and no harness was run. The capability table comes from
  the shipped resolver over live rows, not from sessions.
- **Browser rendering** of anything. The Contacts Edit/Delete 400 is from reading the code only.
- The design's intent where its code is ambiguous (the Today "overnight" wording, report definitions).
  I read what the code computes.
- Environment sources other than the process environment and `.env`. The code reads `process.env`
  only, and dotenv loads `.env`.
- Whether production port 9000 is reachable from outside.
- Reader claims not listed in §8. They carry their own file:line evidence in the working notes, but I
  did not re-read them myself.
- *Revision 2:*
  - The §9 design was not prototyped. The concurrency and commit-then-error behaviour it guards
    against comes from the investigation's mock measurements and from verbatim-copy probes run by the
    readers. It was not run against the server.
  - Whether a `[[KZCRM|…]]` marker survives Odoo's HTML sanitiser in `project.project.description`, and
    matches a `like` search there, is unverified. The existing `[[KZACT|…]]` precedent is on
    `mail.message`.
  - I did not check whether Odoo enforces `date ≥ date_start` on projects; the design validates it in
    the CRM instead.
  - The integration user's companies (Q83) are unknown.

## 8. Claims re-read against the source at `72c1d5c`

| Claim | Where |
|---|---|
| Delivery rows are created only by `recordPendingEngagements`, from an Odoo lead | `server/index.js:2393-2432` (single `engagements.push`, `:2425`); the engagement routes are GET/PUT/DELETE/materialize only (`:12111`, `:12150`, `:12215`, `:12250`) |
| Activation is keyed by lead | `activateEngagements(leadId)`, `:2435` |
| PM authority goes through the old CRM, by lead | `projectManagerAccountId`, `:2594-2597` |
| "CHANGE HERE when the CRM data lands" | `:4575`, `:4900` |
| The portal feed reads CRM activities | `src/components/views/PortalView.jsx:64-67` |
| Test-side copy of the CRM declarations | `docs/uid1620-expected-route-policy.mjs:16-23` |
| Current CRM declarations are any-of, including `assignEmployees` | `server/index.js:12506-12513` |
| Gates and their order | `:2927-2958`, STAFF_READ_ALLOWED `:3006`, `staffScopeDeny` `:3055`, FEATURE rows and `start_now` carve-out `:3069-3087` |
| All integration routes are under `/integrations/odoo` | 97 of 97 by grep |
| CRM events broadcast by role, with no company | `pushNotification` calls at `:2430`, `:2454`, `:6758`, `:6793`, `:12037` |
| `const notifications` reassigned | `:459`, `:581`, `:6166` |
| `localMutationWithAudit` writes one store plus audit | `:2608-2618` |
| No "Dubai" anywhere in `src`, `server` or `shared` | grep: 0 |
| 15 titles → 9 templates → 6 rows; en-dash titles resolve to null; per-capability recipients; save-trap counts | shipped resolver over live rows (scratch run, control non-vacuous) |
| Live: 1 template (VAT Return); 7 VAT retainers, `leadId` null, `termStart 2026-07`, 12 months; env: `ROUTE_AUTHORITY_MODE` unset, `AUTO_MONTHLY…=false`, `UID1723` = 1/2, host TZ UTC; 2 `staff_oversight` accounts, both company 1; Mona = `business_operations`, company 1 | read-only SSH reads, 2026-09-21 |
| *Rev. 2, live:* the 7 rows **have** a `leadId` key, value `null`; `clientId` positive on all 7; `closingOffsetDays` 7 on all 7; ids 4-10; recovery ledger `[]` with state `{version:1, initialized:true}`; `monthly-closing-signoffs.json` and `crm-workflows.json` absent; VAT Return template = 6 stages, 19 tasks, `stagePhases` for all 6, not archived; the production boot log (2026-09-20) shows a clean route-authority census, `measurement=ready` | read-only SSH reads and `journalctl`, 2026-09-21 |
| *Rev. 2:* `resolvedProjectTemplate` falls back to `projectTemplates[0]`; `findMatchingTemplate` matches by containment in both directions | `:2337-2341`, `:2343-2349` |
| *Rev. 2:* `ensureEngagementProject`: only guard `if (eng.projectId)`; partner by name when `clientId` is empty; one-time dates `false`; `company_id` only if truthy; checkpoint after create | `:11807-11851` |
| *Rev. 2:* a future period gets a milestone only, no tasks | `materializeEngagement`, `:11988-11989` |
| *Rev. 2:* ledger rows must have `projectId > 0` and `action "reuse-created-project"`, so an intent row cannot go there | `validEngagementRecoveryRows`, `:11486-11497` |
| *Rev. 2:* `publicEngagement` overwrites `projectManagerAccountId` from the lead workflow | `:12099-12106` |
| *Rev. 2:* PM visibility also comes through project ownership for `assignEmployees` holders | `:4609` |
| *Rev. 2:* sign-off: the form passes the row, not the event, to a handler that calls `e.preventDefault()`; the server compares the deadline month to the period, with a 7-day offset | `ClosingsView.jsx:61-62`, `:224`; `server/index.js:9427-9428`, `:11663-11668`, `:2418` |
| *Rev. 2:* `saveServiceTemplates` returns `true` without reading `writeStoreFile`'s result | `:1224-1231`, `:879-895` |

---

## 9. The handover entry point (revision 2)

Designed from the addendum, the investigation, five more code maps (each checked by a verifier who
tried to refute it, then reviewed by a completeness critic), and the re-reads in §8. It is a design,
not code.

### 9.1 What was decided, and what production holds

**Decisions (addendum):**
1. The CRM **creates or links** the client's Odoo contact: exactly one, in the client's own company,
   matched deliberately.
2. The **firm writes the templates**; the CRM **refuses plainly** when a service has none.
3. A one-time project **ends on the sale's agreed end date** and **starts the day work starts**.

**The six properties the entry point must not break:**
1. A missing template is refused, never substituted.
2. The outcome reaches Mona, per client.
3. Two handovers at once create one project.
4. Company is checked on every write.
5. The client is linked to exactly one contact in its own company.
6. Authorship comes from the session.

**Production:**
- One template, VAT Return: 6 stages, 19 tasks, `stagePhases` present, not archived. The other ten
  catalogue services have none.
- 7 delivery rows (VAT retainers), recovery ledger empty and available, no CRM workflow file, no
  closing ever signed off.

### 9.2 What the creation core gives, and why reusing it unchanged is not enough

**The good part.** The core never reads `leadId`: `ensureEngagementProject`, both materializers,
reconcile, the milestone and task helpers. Everything keyed on the Odoo lead sits in a thin layer —
`recordPendingEngagements`, `handleStageTransition`, `runWonLifecycle`, and **one line** of
`activateEngagements` (`:2437`). The CRM path bypasses that layer entirely.

**Why that is not enough.** Three of the six properties fail *inside* the core, so a check at the
entry point cannot fix them:

| Property | Where the core breaks it |
|---|---|
| 1 template | `resolvedProjectTemplate` falls back to `projectTemplates[0]` (`:2338`). It is called again on **every later build**: task creation `:4050`, inspection `:11698`, period tasks `:11911`. That covers roll-forward, `/materialize` and `PUT /engagements`. A check at handover protects only the first build. A template rename leaves `eng.service` stale, and nothing can rewrite it. |
| 3 one project | The only guard is `if (eng.projectId)` (`:11809`), with the Odoo create awaited before assignment (`:11830`→`:11846`). **Five other paths** reach the same row: activation, PUT `:12203`, materialize `:12309`, reconcile `:11935`, and the monthly job `:12021`. DELETE and the admin cleanup can detach the row mid-create. There is no lock anywhere in `server/`. Nothing durable is written before the create, so a create that commits in Odoo and then times out leaves no trace (D7). |
| 4 company | The core checks nothing, and sends `company_id` only when truthy (`:11829`). A failed stage lookup falls back to a **global** stage search that can return another project's or another company's stage (`:4033-4039`). The PM's default named template auto-assigns employees with no company check (`:4071-4074`). |
| 5 contact | The core uses `eng.clientId` without reading it (`:11818`). When it is empty, it finds or creates a partner by name across companies (`:11819`, D3/D4). |
| 2 outcome | Per-row errors go to the console (`:2449`). `materializeEngagement` returns normally when a period is partial or duplicate, and creates **no tasks** for a future start (`:11988-11989`). |
| 6 authorship | The core writes no chatter and no audit (D13). The entry point is therefore the only author, and that is where the session is available. |

And one-time projects get `date_start`/`date` `false`, and every task gets no deadline
(`:11825-11826`, `:11877-11881`).

### 9.3 The entry point, step by step

`handOverEngagement(req, crmEngagementId, {projectManagerAccountId, partner, version})` is called only
by route 13. **Every refusal happens before any Odoo write.** This is what stops a refused handover
leaving an orphan partner behind.

0. **Claim.** This is one synchronous section, before the first `await`.
   - The wrapper has already checked `crmHandover`.
   - Load the CRM engagement and apply the **stored** company check (the Administrator is exempt by
     identity only).
   - The engagement must be signed (Q56), and its handover state must be `queued`, `refused`, `failed`
     or `interrupted`.
   - Compare `version` **and bump it in the same section**. A version check alone lets two requests that
     both read version N through.
   - Take the in-memory single-flight keys. Production is one Node process, confirmed by
     `package.json`, a single `app.listen`, and the deploy guard's MainPID check.
     - the CRM engagement id;
     - `(company, partner-or-client, template)`, so two CRM engagements for the same client and service
       cannot race;
     - the CRM client id, when a partner will be created.
   - Refuse if the session account has no name. `appendAudit` would otherwise fall back to a
     body-supplied name.
   - Persist `in_progress` plus the attempt through `localMutationWithAudit`, so it is durable and
     audited with the session actor.
1. **Read-only refusals**, in order. Each one records `refused` with a code and a plain message.
   - **Template:** exact name, not archived, has stages. Otherwise `TEMPLATE_MISSING`: *"No template for
     «Bookkeeping». A template has to be written before this can be handed over."*
   - **Term:**
     - One-time: start ≤ end.
     - Recurring: monthly delivery only until D11 is fixed (Q60), and 1-120 months.
   - **PM:**
     - active and in the engagement's company;
     - eligible (Q49);
     - their Odoo user is linked **by email login only** (a new resolver status);
     - that Odoo user's `company_ids` includes the company. This is read at handover, because
       `PUT /users/:id/companies` can change it at any time.
   - **Partner:**
     - *Link:* read by id. The partner must exist, be active and `is_company`, have `company_id` equal to
       the engagement's company, not be one of the firm's own company partners, and not collide within
       the company.
     - *Create:* no exact-name partner may exist in the company, active or archived (Q75).
   - **Existing project** for this client, service and an overlapping term, of any origin, including the
     7 live VAT rows. Refused and named (Q73).
   - **Gates:** `rejectNonTestServerWrite`, `rejectReadOnlyOdooWrite`, and recovery integrity.
2. **Resume.** Look for a delivery row with `crmEngagementId` equal to this engagement. **Never trust a
   stored id alone:** delivery ids can be reissued (C7).
   - If the row exists and has a project: read the project back, then continue at step 6, or finish as
     `already_existed`.
   - If an earlier attempt recorded a create **intent**: search for the marker before creating anything.
3. **Partner create** (only when asked).
   - Write the intent durably on the CRM client.
   - Create the partner: `{name, is_company: true, customer_rank: 1, company_id: C, comment: "[[KZCRM|client:<id>]]"}`.
   - Store `odooPartnerId` on the CRM client durably.
   - If an earlier result is unknown, search by marker within the company, archived included:
     0 matches → create; 1 → adopt; more than 1 → `failed`, for an operator.
4. **Delivery row.**
   - Allocate the id from a never-reissued mark (C7).
   - Write `deliveryEngagementId` on the CRM handover **first**.
   - Then write the row: `pending`, `origin: "crm"`, no `leadId` key, `crmEngagementId`,
     `projectMarker`, and for one-time rows `startDate`/`endDate`.
5. **Project.**
   - Write the `creating_project` intent durably.
   - If an earlier intent exists, search by marker first: 0 → create; 1 → adopt and mark `recovered`;
     more than 1 → `failed`.
   - The core then creates, with the one-time dates (C3) and the marker (C4). Its existing checkpoint
     ledger works as today.
6. **Tasks.**
   - One-time: `materializeOneTimeEngagement`. Never `materializeEngagement` for one-time rows, which
     creates no tasks.
   - Recurring: `materializeEngagement(eng, max(this month, start month))` (Q77/Q78).
   - These run with a strict template (C2), strict stages (C8) and company-checked auto-assign (C9).
7. **Activate by id** (C1). Set `active` only after the materializer succeeds, then persist and finalise
   the checkpoint.
8. **Read back** the project by id: `company_id`, `partner_id`, `user_id` and `active`. Any mismatch
   → `failed` / `PROJECT_MISMATCH`.
9. **Outcome, then notify.**
   - Record the outcome durably, with audit.
   - Only then notify the PM by `targetAccountId`, with a `dedupeKey` that encodes the outcome.
   - Wrap the notification in try/catch, because `pushNotification` **throws** on a failed save (§1.2).
     A failed notification is noted on the record and does not change the outcome.

### 9.4 Changes to shared code (round 4a, opt-in)

Each change applies only to rows marked `origin: "crm"` or to calls that pass the new option. **The 7
live rows must behave exactly as before**; round 4a's audit proves that.

| # | Change | Where | Serves |
|---|---|---|---|
| C1 | Extract the per-row activation tail of `activateEngagements` (`:2438-2456`) into a function that takes one row and **returns an outcome**. `activateEngagements(leadId)` becomes a wrapper with unchanged behaviour. The CRM path neither sends the role-broadcast "managers" notification nor swallows errors. | `:2435-2457` | P2, P3 |
| C2 | Strict template resolution: an exact match that is not archived, or throw `TEMPLATE_MISSING`. Never `[0]`. Passed from every caller that holds the row: task creation, both inspections, period tasks. For all rows, or CRM only, is Q79. A template snapshot is Q80. | `:2337-2341`, `:4050`, `:11698`, `:11855`, `:11911` | P1 |
| C3 | One-time dates: when `eng.startDate`/`eng.endDate` are present, send them in the **same** create call. Otherwise send `false`, as today. One call means no new way to fail. | `:11825-11826` | decision 3 |
| C4 | Project marker: when `eng.projectMarker` is present, write it to `description` at create. | `:11821-11829` | P3 (D7) |
| C5 | Stored PM: `projectManagerAccountId()` and `publicEngagement` read `eng.projectManagerAccountId` for rows that have one. `publicEngagement` must stop overwriting it. | `:2594-2597`, `:12099-12106` | Closings, sign-off |
| C6 | Delivery-row lock: an in-memory set of rows in flight. `PUT`, `DELETE`, `/materialize` and the admin cleanup refuse a row that is in flight (409). The monthly job skips it. CRM-origin rows are refused by the manual routes altogether (Q85). | `:12150`, `:12215`, `:12250`, `:10406`, `:12000` | P3, P4 |
| C7 | Delivery ids never reissued: a persisted high-water mark, seeded from rows, the ledger and the CRM's references. Today `engagementSeq` is the highest surviving id (`:11481`), so after a delete and a restart a new row can inherit the deleted row's project through the ledger. | `:2406`, `:11481` | P3 |
| C8 | Strict stages: no global stage fallback for CRM rows. A failed stage lookup fails the attempt. | `:4033-4039` | P4 |
| C9 | Auto-assign only employees whose Odoo user is in the same company, and **never** with a null manager. `Number(null)` is 0, which matches an unrelated template's null default. | `:4051`, `:4071-4074` | P4 (Q81) |

### 9.5 What Mona sees

The queue groups engagements per client. Each row shows one of these states:

| State | Meaning | Detail shown |
|---|---|---|
| `queued` | Signed, waiting for a project manager | — |
| `in_progress` | An attempt is running (the route answered 202) | current step |
| `refused` | A check failed **before any Odoo write**. Nothing was created. | code and plain reason: `TEMPLATE_MISSING` (names the service), `PM_NOT_ELIGIBLE`, `PM_NOT_LINKED`, `PM_WRONG_COMPANY`, `PARTNER_WRONG_COMPANY`, `PARTNER_NOT_A_COMPANY`, `PARTNER_ARCHIVED`, `PARTNER_EXISTS`, `TERM_INVALID`, `CADENCE_UNSUPPORTED`, `EXISTING_PROJECT` (names it), `WRITE_GATE`, `RECOVERY_UNAVAILABLE` |
| `failed` | Something failed after the claim | which step, the Odoo or store error, **whether a project exists and its id**, and "retry is safe" |
| `interrupted` | The server restarted during an attempt; marked at boot | retry resumes through the markers |
| `created` | This attempt created the project | project id; tasks: complete, or *N of M* (partial), or "first period scheduled for «month»" |
| `already_existed` | The project already existed: an earlier attempt succeeded, or a marker search found the project from an interrupted attempt (`recovered`) | project id |

### 9.6 Write order, and what a restart or retry finds

The CRM record always knows at least as much as the delivery row. Every retry reconciles by
back-reference and by marker, never by counting on an HTTP response. A handover is 30-60 Odoo calls, each
with a 45 s timeout, so the browser can give up while the server finishes.

| Step | Durable before it | If the process dies or the call's result is unknown |
|---|---|---|
| Claim | `in_progress` and the attempt (CRM store + audit) | boot marks it `interrupted`; nothing in Odoo yet |
| Partner create | partner intent on the CRM client | retry searches the partner marker in the company: adopt 1, create on 0, fail on >1 |
| Delivery row | `deliveryEngagementId` on the handover | retry finds the row by `crmEngagementId`. If it is missing, it re-mints with the **recorded** id after confirming that id is unused. |
| Project create | `creating_project` intent | retry searches the project marker: adopt 1 as `recovered`, create on 0, fail on >1 |
| Tasks and milestones | the project id (existing checkpoint ledger) | retry reconciles by key, as today, under the lock |
| Outcome | — | the notification is sent only after the outcome is recorded |

The intent **cannot** go in the existing recovery ledger. Its validator rejects any row without a
`projectId`, and **one bad row disables all engagement generation** (`:11486-11497`, `:11545-11547`).
A rollback deploy would also read a new row shape as corruption. So intents live in the CRM store.

### 9.7 Company checks: the complete list for one handover

1. The caller against the CRM engagement's **stored** company (the Administrator is exempt by
   identity).
2. The PM's dashboard account company.
3. The PM's Odoo user `company_ids`, read at handover.
4. The partner's `company_id`, read by id at handover.
5. The delivery row's `companyId`, always set, so the project always gets `company_id`.
6. Auto-assigned employees' Odoo users (C9).
7. Task stages never taken from the global fallback (C8).
8. The integration user must itself have the company. This is **unknown** (Q83): one Odoo read.

### 9.8 Templates: what stands between "the firm writes them" and this build

- **Only the exact Administrator can write one**, through four layers:
  - the Settings page is refused to everyone else;
  - the outer matcher needs `createEngagement`;
  - the route wrapper needs `createEngagement` or `manageRoles`;
  - every handler calls `settingsAdministratorOnly`.

  The managers hold `createEngagement` through their live row; Mona does not (Q72).
- Templates are **firm-wide**: no company field, and one list for both firms.
- Creating a template also creates an Odoo `crm.tag` in production. A failure there is silent.
- The UI cannot set `recurring` or stage phases. The CRM takes the type from the sale anyway. The
  name-based type rule is wrong for Payroll Setup (it calls it a retainer) and Management Accounts (it
  calls it one-time).
- **Client-portal visibility of a new template's stages:** phases resolve by stage *name* across
  active templates. A new template's document-collection stage is shown to clients only if it is named
  like VAT Return's "Data & Documents Collection", or has a declared phase. Declaring one needs
  `manageRoles` and has no UI.
- **A failed template save reports success** (§9.9). A template can vanish at the next restart; with
  C2 the handover then refuses loudly.
- The 11 catalogue names have **no containment collisions** with each other. The CRM uses exact names
  regardless.

### 9.9 Existing defects found on the way (not fixed here)

- **No monthly closing can be signed off in production.** Production has never recorded one. There are
  three independent blockers:
  1. The Closings form passes the row, not the event, to a handler that calls `e.preventDefault()`
     (`ClosingsView.jsx:61-62`, `:224`). It throws before sending anything.
  2. The server compares the milestone deadline's month to the period (`:9427-9428`). With the 7-day
     offset, the deadline is always in the next month, so the check always fails.
  3. The PM resolves only through the old CRM's workflow file, which does not exist in production.

  Flagged as a separate task.
- `saveServiceTemplates` returns `true` on a failed write (`:1224-1231`), so the four template routes
  answer 200 and the one-shot stage-phase migration can record a write that never landed. Flagged as a
  separate task.
- `const notifications` throws on a failed save (§1.2). Flagged earlier.
- **Delivery-id reuse:** `DELETE /engagements` leaves the row's ledger entry in place. After a restart
  the highest id can be reissued, and the new row inherits the deleted row's project at boot. C7 fixes
  this for CRM rows only.
- If `engagements.json` fails to parse, it loads as empty and is **overwritten** at the next save, with
  ids restarting at 1.
- The admin test-artifact cleanup can detach a row whose first project create is in flight.
- `PUT /engagements` activating a one-time row produces a project with **zero tasks**, permanently.
- When enabled, the monthly job can overlap itself: it has four triggers and no guard.

### 9.10 Still unknowable without an Odoo read

- The integration user's companies (Q83).
- Which company Odoo gives a record created without `company_id`.
- Whether `check_company` rejects a project whose partner or owner is in another company.
- Whether Odoo enforces `date ≥ date_start`.
- Whether a create can commit and still return an error on this deployment.
- Whether `=ilike` goes through `unaccent`.
- How the marker behaves in an HTML `description` field.

The design assumes the worst of each and checks on the CRM side, but each belongs in round 4b's mock,
and ideally in one supervised Odoo read before 4b ships.
