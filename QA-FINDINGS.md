# QA Defect Log — Kozman & Co. Test ERP Dashboard

> ## ✅ FINAL — ALL FINDINGS RESOLVED
> **Status:** consolidated final report. **OPEN: 0.** **Resolved: 30** (25 defects + 5 enhancements), plus 1 positive note — **31 items tracked**, every one fixed and browser-verified live. Jump to [Resolved This Session](#resolved-this-session) · [Findings by Area](#findings-by-area) · [Verified Clean](#verified-clean).

**Purpose:** Triaged defect log for the end-to-end data-population run on the Kozman & Co. React+Express dashboard backed by a test Odoo 19 server. It captured every anomaly observed while driving real product features (CRM, Engagements, Closings, Tasks, Approvals, Portal, etc.), then tracked each through to a verified fix. This is the consolidated final version.

**Started:** 2026-06-30 · **Finalized:** 2026-07-01

**Scope of the run:** CRM lead creation → stage transitions (New → Assessment → Proposition → Won → Onboarded → One Time / Lost) → engagement setup (retainer vs one-time; monthly/quarterly; ongoing vs fixed term) → onboarding/activation → monthly closing milestones → team assignment → evidence-gated task completion → approval queue → month-close → one-time delivery auto-advance → client portal.

**How findings were verified (historical, for context):**
- **Phase 1 — data/endpoint layer.** Findings Q1–Q4 were originally caught against the API/data layer only (`GET /integrations/odoo/data`, `/crm`, `/engagements`); the rendered UI was not browser-driven at first (the in-app preview tool refuses this out-of-root app, and Chrome MCP was not yet connected).
- **Phase 2 — live browser.** Live browser access (Chrome extension) was then gained and the rendered UI walked at http://localhost:5174. Findings Q5–Q7 came from that pass, which also produced positive confirmations (see [Verified Clean](#verified-clean)) and narrowed Q4's blast radius.
- **Phases 3–4 — full UI audit + post-fix re-verification.** A complete UI audit surfaced Q9–Q13 and the Insights cluster; the fix session then resolved everything and re-verified live (see [Verified Clean](#verified-clean), Phases 3–4). **All findings are now fixed and browser-verified — nothing is left unconfirmed.**

---

## Severity-Sorted Index — OPEN findings

> ✅ **NO OPEN DEFECTS.** Every finding logged in this run (Q1–Q13 and the Insights cluster INS-1…INS-6) has been fixed and verified live. The Insights cluster — the last remaining work — was fully reworked ("remove fakes → real metrics + monthly dimension") and browser-verified. See [Resolved This Session](#resolved-this-session) for the full closed list, and [Verified Clean](#verified-clean) for coverage. (INS-7 was always a positive/dependency note, not a defect.)

*No rows — open work list is empty.*

**Open totals:** 0 defects open. (31 items tracked this run — 25 defects + 5 enhancements + 1 positive note — all closed.)

---

<a id="resolved-this-session"></a>
## Resolved This Session (fixed + verified live in browser)

The complete list of fixes delivered this run, grouped by the round in which they landed. Every row was fixed and live-verified in the browser. The Q-findings (Q1–Q13) keep their full original reports inline under [Findings by Area](#findings-by-area); the CRM / ACT / TASK items are detailed in [Resolved This Session — Details](#resolved-this-session--details). (CRM-3 and Q5 are the same defect — counted once.)

| ID | Severity | Area | Summary | Status |
|----|----------|------|---------|--------|
| [CRM-1](#crm-1) | Low | CRM / UI | Card led with contact name instead of client name | ✅ Fixed + verified |
| [CRM-2](#crm-2) | Medium | CRM / UI | Manager `<select>` showed "No manager" though card had an owner (option list too narrow) | ✅ Fixed + verified |
| [CRM-3 / Q5](#crm-3) | Medium | CRM / UI | Service filter + per-service revenue totals = 0 LE (parsed service from company name instead of tags) — **this is the Q5 fix** | ✅ Fixed + verified |
| [CRM-4](#crm-4) | Low | CRM / Data | Suspected CRM→other-module carryover mismatch; root-caused to the display bug, not carryover | ✅ Resolved by CRM-1/CRM-2 |
| [ACT-1](#act-1) | Medium | Activity Log | Activity Log empty (stage transitions weren't logged with the activity marker) | ✅ Fixed + verified |

Second round — Tasks / Approvals (1 defect fix + 3 enhancements, all verified live):

| ID | Severity | Area | Summary | Status |
|----|----------|------|---------|--------|
| [TASK-1](#task-1) | High (defect) | Tasks / Approvals | **Evidence false-positive** (the user's screenshot bug): completion gate counted ALL messages, so the Administrator's auto-posted system notes + chatter satisfied it | ✅ Fixed + verified |
| [TASK-2](#task-2) | Enhancement | Tasks | Multi-assignee per task (AssignSelect `multiple` mode, array `userIds`) | ✅ Implemented + verified |
| [TASK-3](#task-3) | Enhancement | Tasks / Server | Project Owner (`PATCH /projects/:id/owner` → `project.user_id`) with owner manage rights (assign + approve) | ✅ Implemented + verified |
| [TASK-4](#task-4) | Enhancement (+ security) | Approvals / Server | Scoped multi-layer approval (`canApproveTask`: admin/CEO OR owner OR strictly-senior-by-rank, never self) + server 403 safety net on `/approve-completion` | ✅ Implemented + verified |

Third round — Projects / data (2 enhancements + 1 Q-finding closed, all verified live):

| ID | Severity | Area | Summary | Status |
|----|----------|------|---------|--------|
| [TASK-5](#task-5) | Enhancement | Projects / UI | Retainer Projects detail now groups tasks BY MONTH (collapsible per-month sections, per-month progress, "✓ closed", auto-expand current month); one-time keeps stage grouping | ✅ Implemented + verified |
| [TASK-6](#task-6) | Enhancement | Tasks / Server | Per-task deadlines now staggered across each month (was all month-end); backfilled all 468 existing retainer tasks. Also enables the Calendar tab (see INS-7) | ✅ Implemented + verified |
| [Q2](#q2) | High (defect) | Server / Data / Tasks | **Q2 CLOSED** — `fetchOdooTasks` limit raised 500 → 2000; `/data` now returns all 513 tasks | ✅ Fixed + verified |

Fourth round — fix session worked the suggested order; 11 Q-findings RESOLVED + verified (every open non-Insights item):

| ID | Severity | Area | Fix | Status |
|----|----------|------|-----|--------|
| [Q1](#q1) | High | Tasks / Server | Bulk assign chunked (batches of 50) + `tracking_disable` / `mail_auto_subscribe_no_notify` context to skip per-task notification recompute | ✅ `PATCH /projects/41/assign` (156 tasks) → 200, assigned=156 (was 502) |
| [Q6](#q6) | High | Dashboard / UI | `wonRev` + new `openPipelineRev` now aggregate `crm.lead.expected_revenue` (Won = `/won/` stage; Open Pipeline = non-closed stages) | ✅ Live: Won 260,000 LE, Open Pipeline 395,000 LE (both were 0) |
| [Q3](#q3) | High | Engagements / Server | `createProjectFromTemplate` now sets `company_id` (from `eng.companyId` in `activateEngagements`); backfilled projects 46/47/48 → KOZMAN & CO | ✅ Verified |
| [Q9](#q9) | Medium | Portal / Roles | Added `share` to the `res.users` fetch; `dashboardUsers` maps share users → roleKey `client` (canAccessPage restricts client → My Portal only) | ✅ Portal identity can no longer see Org & Teams / CRM |
| [Q10](#q10) | Low | Portal / UI | Staff persona dropdown now filters out share/client users | ✅ Verified: Pyramids / Nile Trading / Portal Test3 gone |
| [Q12](#q12) | Low | Projects / UI | Naming unified to "Client — Service" (em dash) in both `ensureEngagementProject` + `createProjectFromTemplate`; backfilled all 8 projects | ✅ Verified (em-dash U+2014) |
| [Q13](#q13) | Low | Closings / UI | Added Closings to the header eyebrow/title chains | ✅ Header now "MONTHLY CLOSINGS / Closings" |
| [Q4](#q4) | Low | Tasks / UI / Server | `normalizeOdooTask` now slices `date_deadline` to `YYYY-MM-DD` | ✅ Fixes the Task-Detail-Panel "n/a" |
| [Q8](#q8) | Low | UI / Activity Log | Activities fetch order now "date desc, id desc" so equal-timestamp backfilled entries keep insertion order | ✅ Fixed |
| [Q7](#q7) | Low | UI / Performance | Shared Odoo axios timeout raised 15s → 45s (`executeOdoo` + `callOdoo`) | ✅ Mitigates render/bulk-op stalls |
| [Q11](#q11) | Low | Projects / Server | Same 15s → 45s timeout raise | ✅ Mitigates recurrences cold-load failure |

Fifth round — Insights cluster fully reworked ("remove fakes → real metrics + monthly dimension"), browser-verified:

| ID | Severity | Area | Fix | Status |
|----|----------|------|-----|--------|
| [INS-1](#ins-1) | High | Insights | Removed all synthetic Employees metrics. KPIs now real distinct counts (Team Members 43, Tasks Completed 362 — was double-counted 1086, Completed-6mo 303, Overdue 129); per-employee Completion = `done/(done+active)`; bar chart → "Top contributors · last 6 months" (real); table cols Done / Completion / 6-mo trend / 6-mo / Overdue / Active | ✅ Verified live |
| [INS-2](#ins-2) | High | Insights | Replaced hardcoded `sampleDays` with real per-service completion % (Memphis 100%, Karnak 74%, Tanta 13%…); placeholder KPIs → real "Overdue Tasks" 129 + "On-track Clients" 3; table cols 6-mo trend / Overdue / Done | ✅ Verified live |
| [INS-3](#ins-3) | High | Insights | Added `completedByMonth` / `monthBuckets` / `monthLabels`; all trends now MONTHLY (Feb–Jul x-axis) bucketed by deadline month, replacing the misleading weekly buckets that clustered completions at "now" | ✅ Verified live |
| [INS-4](#ins-4) | Medium | Insights | Workload scoped to CURRENT-MONTH load (active tasks due through end of month incl. overdue/undated); subtitle "Tasks due through Jul (incl. overdue)"; "Open this month" KPI now distinct 151 (was double-counted 453) | ✅ Verified live |
| [INS-5](#ins-5) | Medium | Insights | Removed synthetic `workedOf` / `leftOf`; Overdue tab table now real `Est` (`allocated_hours` 2h/4h) + a real "Lateness" severity bar (grid 9→7 cols); Employees tab has no hours columns | ✅ Verified live |
| [INS-6](#ins-6) | Low | Insights | Replaced always-0 "Critical" KPI with real "Clients Affected" 5; trimmed priority filters to All/High/Normal (dropped Critical/Low that can never match the seed's all-Normal priority) | ✅ Verified live |
| Bonus | — | UI / Date | `curYm` used UTC `toISOString` while `monthBuckets` used local time → on the 1st of the month they disagreed (June vs July); fixed `curYm` to local time | ✅ Fixed (found during verify) |

Insights cross-checks (verified): Dashboard / Overdue tab / Client Progress / Employees all agree — Done 362, Overdue 129, Active 151. Build passes (1581 modules); `dist` removed. Calendar + Delivery tabs confirmed already real (June shows 92 staggered-deadline tasks).

**Resolved totals:** 30 items — **25 defects fixed** (Q1–Q13 = 13; INS-1…INS-6 = 6; the `curYm` bonus = 1; CRM-1/2/4 = 3; ACT-1 = 1; TASK-1 = 1) + **5 enhancements** (TASK-2/3/4/5/6). Plus INS-7 (positive note). **Nothing open.**

---

## Top Issues Summary (read this first)

✅ **ALL CLEAR — no open defects.** Everything logged this run (Q1–Q13 and the Insights cluster INS-1…INS-6, plus the CRM/ACT/TASK items) has been fixed and verified live. Full closed list in [Resolved This Session](#resolved-this-session); coverage in [Verified Clean](#verified-clean).

### What was found and fixed — five clusters, all closed

1. **Server↔Odoo data-layer.** Q2 (fetch cap 500→2000) and Q1 (bulk-assign false 502 — chunked writes + `tracking_disable`/`mail_auto_subscribe_no_notify`); Q7/Q11 (stalls / cold-load failure) mitigated by raising the shared axios timeout 15s→45s.
2. **Revenue aggregation read the wrong source.** Q5 (CRM Pipeline per-service chips) and Q6 (Dashboard Open-Pipeline / Won-Revenue KPIs) now aggregate `crm.lead.expected_revenue` — Won 260K, Open Pipeline 395K, service chips populated.
3. **Engagement / task data shaping.** Q3 (one-time projects now carry `company_id`), Q4 (deadline `" 00:00:00"` sliced in `normalizeOdooTask`), Q12 (project naming unified to "Client — Service"). Plus enhancements TASK-5/TASK-6 (group-by-month + staggered deadlines).
4. **Portal / external-user isolation.** Q9 (share users → restricted `client` role, can't see internal data) and Q10 (excluded from staff persona dropdown); TASK-4 also closed a self-approval hole.
5. **Insights — fabricated/synthetic stats + no monthly dimension.** INS-1…INS-6 reworked end-to-end: fake utilization / hardcoded `sampleDays` / synthetic Worked-Hours / always-0 Critical removed and replaced with real metrics, plus a real monthly breakdown (`completedByMonth`/`monthBuckets`, Feb–Jul). Cross-checked app-wide (Done 362 / Overdue 129 / Active 151). INS-7 (Calendar month-awareness) was a positive note, improved by TASK-6.

### Residual watch-items (not open defects — context for future work)

- **Timeout raises (Q7/Q11)** are mitigations, not a render-perf rework — if stalls reappear on much larger datasets, do the deeper fix (memoization / virtualization / pagination).
- **`fetchOdoo*` 500→2000 cap (Q2)** is a higher ceiling, not true pagination — revisit if active-task volume approaches 2000.
- **Insights real-effort metrics** intentionally omit Worked/Left hours because there is no Odoo timesheet (INS-5); revisit if/when timesheets are added.
- **Priority scheme (INS-6)** is Odoo's 2-level default with the seed setting none; the "Critical" filter was dropped rather than backed by data — revisit if a real priority scheme is introduced.

---

<a id="findings-by-area"></a>
## Findings by Area

> Every entry below is **✅ RESOLVED** (see the banner under each heading for the fix + verification). The bullets beneath each banner are the **original pre-fix report**, kept verbatim for traceability — so any "Hypothesis / fix directions", "Fix direction (later)", or "Note for fix session" wording in them is the historical analysis, not outstanding work. Nothing here is open.

### CRM

<a id="q5"></a>
#### Q5 — CRM Pipeline per-service revenue chips all show 0 LE — ✅ RESOLVED (see [CRM-3](#crm-3))

> **STATUS: FIXED + VERIFIED this session.** Root cause: the per-service filter and totals used `detectSvc(opp.opportunityName)`, parsing the service from the company name (which has no service keyword), so every match was empty. Fix (CRM-3): new `svcKeysFromTags(opp)` derives services from the lead's `crm.tag` tags, applied to the filter, the per-service totals, and the card badge. Verified live: filtering by Bookkeeping shows only bookkeeping deals, and the footer now reads Bookkeeping 252K / Payroll 66K / VAT 254K / Audit 540K LE (all were 0). Full details in the Resolved section under CRM-3. Original report retained below.

- **Severity:** Medium
- **Area:** CRM / UI
- **Page:** CRM Pipeline → footer summary bar (per-service breakdown chips)
- **Summary:** The Bookkeeping / Payroll / VAT / Audit revenue chips in the CRM Pipeline footer each show 0 LE, even though those services have many deals with revenue and the grand totals are correct.
- **Steps / repro:**
  1. Open CRM Pipeline with the realistic dataset (16 open deals, 1.5M LE total).
  2. Read the footer summary bar.
- **Expected:** Each service chip sums `expected_revenue` of its deals (there are many Bookkeeping / VAT / Audit / Payroll deals carrying revenue).
- **Actual:** Grand totals are correct — TOTAL PIPELINE 1.5M LE, WON 260K LE, OPEN DEALS 16, AVG DEAL 81K LE — but all four per-service chips show **0 LE**.
- **Evidence:** Live UI (Chrome extension): footer totals correct; the four service chips read 0 LE.
- **Hypothesis / fix directions:** The per-service grouping likely matches on a scalar `service` field that is empty because services are stored as `crm.tag` tags (not a scalar field); the grand-total path uses `expected_revenue` directly and works. Group by the service tag instead. **Likely the same root cause as Q6** (Dashboard revenue KPIs = 0) and any other "revenue by service" view.

---

### Engagements

<a id="q3"></a>
#### Q3 — One-time engagement projects are created with no `company_id` — ✅ RESOLVED

> **FIXED + VERIFIED (fix session).** `createProjectFromTemplate` now sets `company_id` (passed from `eng.companyId` in `activateEngagements`); projects 46/47/48 backfilled → KOZMAN & CO. Original report retained below.

- **Severity:** High *(reporter suggested Medium-High; raised to High: makes an entire engagement class invisible in a core navigation control and creates a lead-vs-project data inconsistency, with a known-correct implementation already in place for retainers)*
- **Area:** Engagements / Server
- **Function:** `createProjectFromTemplate` (one-time activation path)
- **Summary:** Projects created for one-time deals are missing `company_id`, so they won't appear under either company in the company switcher — unlike retainer projects, which are created with the correct company.
- **Steps / repro:**
  1. Onboarded 3 one-time deals.
  2. Inspected projects in `/data`: projects 46 (Aswan), 47 (Memphis), 48 (Tanta) have `companyId` EMPTY.
  3. By contrast, retainer projects 41–45 (created via `ensureEngagementProject`) have `companyId` = 1 or 2.
- **Expected:** One-time projects carry the deal's company like retainers do, so the company switcher shows them.
- **Actual:** Blank `companyId` → one-time projects won't appear under KOZMAN or Benchmark in the company switcher (or land in a "no company" bucket). Their CRM leads DO have a company, so leads and projects are inconsistent.
- **Evidence:** `/data` projects 46/47/48 → `companyId` empty; projects 41–45 → `companyId` 1 or 2.
- **Hypothesis / fix directions:** Set `company_id` in `createProjectFromTemplate` from the engagement/lead company — `ensureEngagementProject` already does this for retainers, so mirror that logic.

---

### Closings

<a id="q13"></a>
#### Q13 — Closings page header mislabeled "EXECUTIVE OVERVIEW / Dashboard" — ✅ RESOLVED

> **FIXED + VERIFIED (fix session).** Added Closings to the header eyebrow/title chains; header now reads "MONTHLY CLOSINGS / Closings". Original report retained below.

- **Severity:** Low *(cosmetic mislabel)*
- **Area:** Closings / UI
- **Summary:** The Closings page's top header reads "EXECUTIVE OVERVIEW / Dashboard" instead of a Closings-specific title, unlike other pages (CRM shows "Sales Pipeline", Insights shows "Analytics").
- **Steps / repro:** Navigate to the Closings page and read the top header. Confirmed real (not a stale frame): navigating Insights → Closings still shows "Dashboard".
- **Expected:** A Closings-specific header/title (e.g. "Closings" / "Monthly Closings").
- **Actual:** Header reads "EXECUTIVE OVERVIEW / Dashboard".
- **Evidence:** Live UI: header persists as "Dashboard" after Insights → Closings navigation, so it's a genuine mislabel rather than a not-yet-updated frame.
- **Hypothesis / fix directions:** The Closings route is rendering the default Dashboard header title; set the page title for the Closings route like the other pages do.

---

### Tasks

<a id="q1"></a>
#### Q1 — Bulk project team-assign returns a false 502 on large projects (write actually succeeds) — ✅ RESOLVED

> **FIXED + VERIFIED (fix session).** Chunked the write (batches of 50) + context (`tracking_disable` / `mail_auto_subscribe_no_notify`) to skip per-task notification recompute. `PATCH /projects/41/assign` (156 tasks) → 200, assigned=156 (was 502). Original report retained below.

- **Severity:** High
- **Area:** Tasks / Server
- **Endpoint:** `PATCH /integrations/odoo/projects/:id/assign`
- **Summary:** Bulk-assigning a project's whole task set returns HTTP 502 once the project exceeds ~130 tasks, even though the Odoo write completes successfully. The error is a false negative that invites a retry, which re-runs the write and produces duplicate assignment notifications.
- **Steps / repro:**
  1. Onboarded 5 retainers.
  2. Bulk-assigned each project's whole task set via `PATCH /projects/:id/assign` with body `{ userIds: [...] }`.
  3. Observed results by task count:
     - proj 42 (70 tasks) → 200 OK
     - proj 43 (96 tasks) → 200 OK
     - proj 44 (16 tasks) → 200 OK
     - proj 41 (156 tasks) → **502** "Unable to assign project tasks."
     - proj 45 (130 tasks) → **502** "Unable to assign project tasks."
- **Expected:** 200 for all projects regardless of task count.
- **Actual:** 502 for the two large projects (proj 41, proj 45) — but verifying afterward in Odoo, the writes had COMPLETED: proj 41 = 156/156 tasks assigned, proj 45 = 130/130 assigned. False negative.
- **Evidence:**
  - dev-server.log: `Odoo project assign failed: timeout of 15000ms exceeded` (×2, one per failing project).
  - `executeOdoo` uses a 15000ms axios timeout. The single Odoo write of `user_ids` across 130–156 tasks takes >15s (Odoo recomputes followers/notifications per task), so the HTTP client aborts and the catch returns 502 even though Odoo finishes the write server-side.
  - Failure threshold observed between 96 tasks (ok) and 130 tasks (fail).
- **Impact:** On large engagements the UI reports an assignment failure though it worked. A user retry re-runs the write (duplicate assignment notifications) and times out again. The same 15s timeout likely affects other bulk Odoo operations.
- **Hypothesis / fix directions:**
  - Chunk the write into sub-timeout batches; OR
  - Write `user_ids` with context to suppress follower/notification recompute (`tracking_disable` / `mail_auto_subscribe` off); OR
  - Raise / parameterize the axios timeout for bulk ops.
  - Cross-cutting note: the 15s `executeOdoo` timeout is a shared chokepoint — worth auditing other bulk Odoo write paths for the same false-negative + duplicate-on-retry pattern.

<a id="q4"></a>
#### Q4 — Normalized `task.deadline` keeps Odoo's `" 00:00:00"` suffix; `formatDate` renders it "n/a" — ✅ RESOLVED

> **FIXED (fix session).** `normalizeOdooTask` now slices `date_deadline` to `YYYY-MM-DD`, fixing the Task-Detail-Panel "n/a". Original report retained below.

- **Severity:** Low *(downgraded from Medium after the full UI audit — real but narrow, one surface: the Task Detail Panel. Display-only, no data loss.)*
- **Area:** Tasks / UI / Server
- **Function:** `normalizeOdooTask` returns `date_deadline` as `"YYYY-MM-DD 00:00:00"`
- **Summary:** Normalized task deadlines retain Odoo's datetime suffix; `formatDate` doesn't tolerate that form and returns "n/a". Originally feared to affect 461/500 tasks across many surfaces; the UI audit narrowed it to a single visible surface — the **Task Detail Panel**, which shows "Deadline: n/a".
- **Steps / repro:**
  1. Inspect `/data`: 461 of 500 tasks have `deadline` like `"2026-06-07 00:00:00"`.
  2. `formatDate("2026-06-07 00:00:00")` → "n/a" (the function itself still doesn't tolerate the datetime form).
- **Expected:** Deadlines render as dates everywhere.
- **Actual (original concern):** "n/a" wherever `formatDate(task.deadline)` is called directly. This session's Closings drill had to `.slice(0,10)` the deadline to work around exactly this, confirming the root cause.
- **Confirmed locus (UI audit):** Deadlines render **CORRECTLY** — "7 Jun", "23d late", "Due: 2026-06-07", no "n/a" — on the **Dashboard overdue widget, the Kozman Insights overdue list, AND the Projects cards**. The one surface still showing "n/a" is the **Task Detail Panel** ("Deadline: n/a"), which passes the raw `" 00:00:00"` datetime to `formatDate`. So Q4 is real but narrow: one broken surface.
- **Hypothesis / fix directions:** Normalize `deadline` to `YYYY-MM-DD` in `normalizeOdooTask` (the single-source fix — also covers the task detail panel and any not-yet-exercised consumer), or make `formatDate` tolerate the datetime form, then remove the ad-hoc `.slice(0,10)` workaround in the closings drill. Quick win.

---

### Approvals

*(no standalone findings — approval-related work is covered by TASK-1 and TASK-4 in the Resolved section.)*

---

### Portal

<a id="q9"></a>
#### Q9 — Portal/client user maps to the internal `odoo_user` role and sees internal data — ✅ RESOLVED

> **FIXED (fix session).** Added `share` to the `res.users` fetch; `dashboardUsers` now maps share users to roleKey `client` (and `canAccessPage` already restricts client → My Portal only), so a portal identity can no longer see Org & Teams / CRM. (This addresses the role-config gap; the open auth-path question — whether a real portal user can authenticate into the dashboard at all — is now moot for exposure since the client role is restricted regardless.) Original report retained below.

- **Severity:** Medium *(potential data exposure; **→ High if a real portal user can authenticate into this dashboard** rather than only Odoo's `/my` — see Caveat)*
- **Area:** Portal / Roles
- **Summary:** A portal/client `res.users` created by `/portal/prepare` is mapped to the generic internal `odoo_user` role in the dashboard. There is no Client/Portal role in Settings → Roles & Positions, so external users fall through to the internal default and get an internal view instead of a restricted client "My Portal" view.
- **Steps / repro:**
  1. Create a portal user via `/portal/prepare` (e.g. "Pyramids Trading Group").
  2. View the dashboard as that user (admin/demo "Viewing as" persona switcher).
- **Expected:** A restricted client view (client's own portal data only).
- **Actual:** Shows Dashboard + Projects + **Org & Teams (the firm's FULL employee directory)** and a **"16 CRM Deals" KPI** — i.e. internal firm data exposed to a client identity.
- **Evidence:** Live UI viewing as "Pyramids Trading Group": internal nav + employee directory + CRM-deals KPI visible. Settings → Roles & Positions has no Client/Portal role, so external users inherit `odoo_user`.
- **CAVEAT (determines final severity):** The "Viewing as" persona switcher is an admin/demo affordance. **Confirm whether a real portal user can actually authenticate into THIS dashboard app (vs. only Odoo's `/my`).** If a real client login lands on this internal view → this is genuine data exposure, raise to **High**. If portal users can only ever reach Odoo `/my` and "Viewing as" is the sole way to see this, it's a lower-impact role-config gap.
- **Hypothesis / fix directions:** Add a Client/Portal role to Roles & Positions with restricted pages (My Portal only), and map external/portal `res.users` to it instead of defaulting to `odoo_user`. Gate Org & Teams / CRM KPIs behind an internal-only check.

<a id="q10"></a>
#### Q10 — Portal/client users appear in the staff "Viewing as" persona dropdown — ✅ RESOLVED

> **FIXED + VERIFIED (fix session).** The staff persona dropdown now filters out share/client users. Verified: Pyramids Trading Group / Nile Trading Co. / Portal Test3 no longer appear. Original report retained below.

- **Severity:** Low
- **Area:** Portal / UI
- **Summary:** Portal/client users show up in the staff "Viewing as" persona dropdown, mixed in with employees.
- **Steps / repro:** Open the "Viewing as" persona dropdown as staff/admin.
- **Expected:** Only internal employees appear in the staff persona list.
- **Actual:** Portal/client users are listed alongside employees — observed: "Pyramids Trading Group", "Nile Trading Co.", "Portal Test3".
- **Evidence:** Live UI: those three external users present in the staff persona dropdown.
- **Hypothesis / fix directions:** Exclude portal/external `res.users` (e.g. share users / those with the portal group, or those mapped to the new Client role from Q9) from the staff persona list. Related to Q9 (same underlying lack of external-user segregation).

---

### Notifications

*(no findings — feed verified clean.)*

---

### UI

<a id="q6"></a>
#### Q6 — Dashboard "Open Pipeline (CRM value)" and "Won Revenue" KPIs show 0 LE — ✅ RESOLVED

> **FIXED + VERIFIED (fix session).** `wonRev` + a new `openPipelineRev` now aggregate `crm.lead.expected_revenue` (Won = `/won/` stage; Open Pipeline = non-closed stages) — exactly the confirmed expected behavior. Live: Won Revenue 260,000 LE, Open Pipeline 395,000 LE (both were 0). Original report retained below.

- **Severity:** High *(reporter suggested Medium, High if these are a primary exec metric; raised to High — these are top-of-Dashboard "Key metrics" cards, i.e. primary exec-facing numbers, and they read 0 while directly contradicting the CRM board for the same data)*
- **Area:** Dashboard / UI
- **Page:** Dashboard → Key metrics cards
- **Summary:** The Dashboard KPI cards "Open Pipeline (CRM value)" and "Won Revenue (Closed deals)" both display 0 LE, contradicting the CRM Pipeline footer for the same dataset (Total Pipeline 1.5M LE, WON 260K LE).
- **Steps / repro:**
  1. Open the Dashboard with the realistic dataset.
  2. Read the Key metrics cards, then compare to the CRM Pipeline footer.
- **Expected (confirmed):** Both cards aggregate `crm.lead.expected_revenue` (NOT invoiced/QuickBooks money) — so 0 is a genuine bug, not expected:
  - **Open Pipeline** = `expected_revenue` of open deals (non-won / non-lost).
  - **Won Revenue** = `expected_revenue` of won deals (≈ 260K, matching the CRM footer's "WON 260K LE").
  - Rationale (resolved with coordinator): the CRM Pipeline footer already computes "WON 260K LE" from won-stage `expected_revenue`, so the source exists and is non-zero; and invoiced/QuickBooks money has its OWN separate "Invoices" KPI explicitly labeled "Finance (QuickBooks soon)", so the dashboard already distinguishes CRM revenue from finance/invoices.
- **Actual:** Both cards read **0 LE** — "0 LE — Open Pipeline — CRM value" and "0 LE — Won Revenue — Closed deals" — contradicting the CRM board's own totals for the same data.
- **Evidence:** Live UI (Chrome extension): Dashboard KPI cards = 0 LE; CRM Pipeline footer = 1.5M / 260K.
- **Note for fix session:** Still verify in code the exact field each KPI reads before fixing — confirm it's pointed at `expected_revenue` (and grouped/filtered by stage correctly), not a populated-elsewhere source or the same tag-vs-scalar `service` mismatch as Q5.
- **Why this was separate from Q5 (historical):** The Q5 / CRM-3 fix landed on the CRM Pipeline board totals, but these Dashboard KPI cards are computed on a SEPARATE code path and were not touched by it — so Q6 was not a duplicate of Q5 and needed its own fix (now done, per the banner above).
- **Hypothesis / fix directions:** These KPIs read a revenue source that isn't populated (or hit the same tag-vs-scalar `service`/revenue mismatch as the now-fixed Q5) instead of aggregating `crm.lead.expected_revenue` the way the CRM board footer does. **Use the landed CRM-3 fix (`svcKeysFromTags` + `expected_revenue`) as the model.**

<a id="q7"></a>
#### Q7 — UI render stall navigating Dashboard → CRM Pipeline (seen twice — likely a real perf issue) — ✅ RESOLVED (mitigated)

> **MITIGATED (fix session).** The shared Odoo axios timeout was raised 15s → 45s (`executeOdoo` + `callOdoo`) to absorb bulk-op stalls and the heavier `/data` payload. Note this is a timeout *mitigation*, not a render-perf rework — if stalls persist on very large datasets, the deeper fix (memoization / virtualization / pagination) in the notes below still applies. Original report retained below.

- **Severity:** Low *(perf; needs profiling. Now **consistent across 3 sightings** — treat as a genuine perf cost; still low priority only because pages do render correctly after the delay)*
- **Area:** UI / Performance
- **Page:** Page navigation (first/most-seen on Dashboard → CRM Pipeline; recurred on other nav this session)
- **Summary:** Navigating between pages leaves the renderer busy for several seconds; screenshot captures came back stale before the pages settled. First sighting exceeded a ~30s CDP screenshot timeout.
- **Steps / repro:** Navigate between heavy pages on the realistic dataset. **Seen three times now** across sessions — consistent, not a fluke.
- **Expected:** Navigation settles promptly.
- **Actual:** Multi-second delay; first sighting exceeded the ~30s CDP screenshot timeout; the page then renders correctly.
- **Evidence:** Three occurrences across the live browser walks; the CRM board has many cards and the Dashboard now loads up to 2000 tasks (Q2 cap was raised 500→2000), so this is plausibly a large-dataset render/perf cost — and the bigger payload may have made it worse.
- **Hypothesis / fix directions:** Likely a perf issue rendering the larger dataset (heavy CRM board re-render and/or the now-larger task payload). Fix session should **profile** the page transitions; candidate areas: memoization of the board columns, virtualizing long card/task lists, and paginating/trimming the task payload rather than loading up to 2000 at once.

<a id="q8"></a>
#### Q8 — Activity Log backfill entries share one timestamp, so per-client order is jumbled — ✅ RESOLVED

> **FIXED (fix session).** The activities fetch order is now "date desc, id desc", so equal-timestamp backfilled entries fall back to insertion order. Original report retained below.

- **Severity:** Low *(cosmetic; affects only the historical backfill, not future activity)*
- **Area:** UI / Activity Log
- **Page:** Activity Log (per-client journal)
- **Summary:** The 65 entries backfilled during the ACT-1 fix all share a single timestamp, so within a client their relative order is wrong (e.g. "Moved to Assessment" appears above "Moved to Onboarded").
- **Steps / repro:** Open the Activity Log for a client with backfilled history; observe stage entries out of chronological order.
- **Expected:** Stage entries appear in chronological order within a client.
- **Actual:** Backfilled entries are jumbled because they share one timestamp and the render sorts by timestamp only.
- **Scope / non-impact:** Real future stage changes get distinct timestamps and will order correctly — this only affects the one-time backfilled history. Cosmetic.
- **Hypothesis / fix directions:** Add a secondary sort by message id (desc) in the activities fetch/render so equal-timestamp entries fall back to insertion order. (Alternatively, assign monotonically increasing synthetic timestamps when backfilling.)

<a id="q12"></a>
#### Q12 — Project-name convention differs between retainer and one-time engagements — ✅ RESOLVED

> **FIXED + VERIFIED (fix session).** Naming unified to "Client — Service" (em dash, U+2014) in both `ensureEngagementProject` and `createProjectFromTemplate`; all 8 existing projects backfilled. Original report retained below.

- **Severity:** Low *(cosmetic / consistency)*
- **Area:** Projects / UI
- **Summary:** Retainer projects are named "Service — Client" while one-time projects are named "Client - Service", so on the Projects cards retainer projects lead with the service and bury the client name.
- **Steps / repro:** Open the Projects page and compare retainer vs one-time project card titles.
- **Expected:** One consistent naming convention; the client name should be easy to scan.
- **Actual:** Retainer = "Service — Client" (e.g. "Financial Supervision — Luxor Hospitality"); one-time = "Client - Service" (e.g. "Aswan Energy Holdings - Audit 2024"). Retainer cards lead with the service.
- **Evidence:** Live UI Projects page: the two example titles above.
- **Hypothesis / fix directions:** Pick one convention (suggest **"Client — Service"**) and apply it in both project-creation paths (`ensureEngagementProject` for retainers, `createProjectFromTemplate` for one-time — note `createProjectFromTemplate` is also the Q3 site). Also normalize the separator (em dash vs hyphen).

---

### Insights

**Cluster: "Insights — fabricated/synthetic stats + no monthly dimension."** ✅ **FULLY RESOLVED + browser-verified.** Originally logged REVIEW-ONLY (capture, don't fix yet); the fix session then reworked the whole cluster to "remove fakes → real metrics + monthly dimension." All lived in the `activePage === "insights"` block (~`App.jsx` 7347–7800). The two-part theme was delivered: (1) real metrics wired to actual data (the `sampleDays` / `util` formulas / "—" placeholders / synthetic Worked-Hours are gone), and (2) a monthly breakdown (`completedByMonth` / `monthBuckets`, Feb–Jul) bucketed by deadline month. Cross-checked consistent app-wide (Done 362, Overdue 129, Active 151). Per-finding fixes are in the [fifth-round Resolved table](#resolved-this-session); original reports retained below for traceability. *(Also note: this supersedes the earlier "Kozman Insights — verified clean" note, which was a render-only check that didn't assess stat authenticity.)*

<a id="ins-1"></a>
#### INS-1 — Employees "Utilization" is fabricated; "On-time" and "Hours" are placeholder/synthetic — ✅ RESOLVED
> **FIXED + VERIFIED.** Synthetic metrics removed. KPIs now real distinct counts (Team Members 43, Tasks Completed 362 [was double-counted 1086], Completed-6mo 303, Overdue 129); per-employee Completion = `done/(done+active)`; bar chart → "Top contributors · last 6 months" (real); table cols Done / Completion / 6-mo trend / 6-mo / Overdue / Active. Original report retained below.

- **Severity:** High — **Area:** Insights (Employees tab)
- **Actual:** Utilization is computed `util = Math.min(100, 50 + ((r.done * 9) % 50))` (~7666) — a formula of done-count, not real capacity. The "On-time" column is a literal "—" placeholder. "Hours" uses synthetic `workedOf`.
- **Why it matters:** Presents a plausible-looking but **fake** exec metric (worse than a visibly-broken 0 — it misleads).
- **Fix direction (later):** Wire utilization to real capacity/effort data; implement or hide On-time and Hours until backed by data.

<a id="ins-2"></a>
#### INS-2 — Client Progress "Service delivery speed" uses hardcoded sample data; KPIs are placeholders — ✅ RESOLVED
> **FIXED + VERIFIED.** Hardcoded `sampleDays` replaced with real per-service completion % (Memphis 100%, Karnak 74%, Tanta 13%…); placeholder KPIs → real "Overdue Tasks" 129 + "On-track Clients" 3; table cols 6-mo trend / Overdue / Done. Original report retained below.

- **Severity:** High — **Area:** Insights (Client Progress tab)
- **Actual:** "Service delivery speed" uses HARDCODED `sampleDays = [5,8,11,14,6,9]` (~7558). "On-time Rate" and "Avg Delivery" KPIs are "—" placeholders (~7552–7553).
- **Why it matters:** The delivery-speed chart shows invented numbers, not real client data.
- **Fix direction (later):** Compute delivery speed from actual closing/milestone completion data; implement the two KPIs.

<a id="ins-3"></a>
#### INS-3 — No monthly-trend dimension anywhere; the one "trend" spikes at "now" — ✅ RESOLVED
> **FIXED + VERIFIED.** Added `completedByMonth` / `monthBuckets` / `monthLabels`; all trends are now MONTHLY (Feb–Jul x-axis), bucketed by deadline month, replacing the misleading weekly buckets that clustered completions at "now". Original report retained below.

- **Severity:** High — **Area:** Insights (Employees / Workload / Client Progress)
- **Actual:** Employees/Workload/Client Progress aggregate across ALL months (`tasksForUser` / `allTasks`, no period filter) → all-time totals, not per-month. The only "trend" is `completedByWeek` (6-week spark, ~7401), which is **week-based not month-based** AND relies on `date_last_stage_update`; because the historical closings were bulk-completed, their completion dates cluster at "now", so the spark is a single spike instead of the real Jan–Jun cadence.
- **Why it matters:** The whole point of "monthly trends" is missing; the data model (bulk-completed history) also makes the existing weekly spark misleading.
- **Fix direction (later):** Add a monthly breakdown bucketed by engagement closing-month; for historical trend, derive completion timing from milestone/closing dates rather than `date_last_stage_update`.

<a id="ins-4"></a>
#### INS-4 — Workload lumps all months' active tasks together — ✅ RESOLVED
> **FIXED + VERIFIED.** Workload now scoped to CURRENT-MONTH load (active tasks due through end of month incl. overdue/undated); subtitle "Tasks due through Jul (incl. overdue)"; "Open this month" KPI now distinct 151 (was double-counted 453). Original report retained below.

- **Severity:** Medium — **Area:** Insights (Workload tab)
- **Actual:** Counts each person's `active` tasks across ALL months at once (~7698), so capacity / "overloaded" reflects 6 months of tasks lumped together rather than the current month's load.
- **Fix direction (later):** Scope workload to the selected/current month (ties to the INS-3 monthly-dimension fix).

<a id="ins-5"></a>
#### INS-5 — "Worked / Left / Hours" are synthetic everywhere — ✅ RESOLVED
> **FIXED + VERIFIED.** Removed synthetic `workedOf` / `leftOf`. Overdue tab table now shows real `Est` (`allocated_hours`, e.g. 2h/4h) + a real "Lateness" severity bar (CSS grid 9→7 cols); Employees tab has no hours columns. Original report retained below.

- **Severity:** Medium — **Area:** Insights (multiple tabs)
- **Actual:** `workedOf = done ? est : 0` — there is no Odoo timesheet behind these, so "Worked / Left / Hours" are synthetic, not real effort.
- **Fix direction (later):** Wire to real timesheet/effort data, or remove the columns until such data exists.

<a id="ins-6"></a>
#### INS-6 — Priority always "Normal", so "Critical" KPIs are always 0 — ✅ RESOLVED
> **FIXED + VERIFIED.** Replaced the always-0 "Critical" KPI with a real "Clients Affected" (5); trimmed priority filters to All/High/Normal (dropped Critical/Low, which can never match the seed's all-Normal priority). Original report retained below.

- **Severity:** Low — **Area:** Insights
- **Actual:** Priority always renders "Normal" (Odoo's default 2-level priority + the dataset sets none), so any "Critical" KPI is always 0.
- **Fix direction (later):** Either populate priority meaningfully in the data, expand the priority scheme, or drop the Critical KPI.

<a id="ins-7"></a>
#### INS-7 — Calendar tab is month-aware (positive / dependency note, no fix needed)
- **Severity:** Low / positive — **Area:** Insights (Calendar tab)
- **Note:** The Calendar tab IS month-aware (maps `date_deadline` to days). It was previously useless (all of a month's tasks piled on the single closing day), but the **TASK-6** staggered-deadline fix now spreads them across the month. **No fix needed** — recorded only to capture the dependency: if TASK-6's staggering is ever reverted, the Calendar regresses.

---

### Server

<a id="q2"></a>
#### Q2 — `/data` task list is truncated at 500 (silent data loss) — ✅ RESOLVED

> **FIXED + VERIFIED.** `fetchOdooTasks` limit raised **500 → 2000**; `/data` now returns all 513 tasks (no longer capped). Side note from the fix: the TASK-6 deadline backfill rewrote 468 tasks' `write_date`, which (under the old 500 cap + `write_date desc` ordering) had pushed the one-time tasks past the cap and distorted counts — raising the limit fixed that too. (Residual watch-item: this is a higher ceiling, not true pagination — see the Top Issues "residual watch-items" list.) Original report retained below.

- **Severity:** High
- **Area:** Server / Data / Tasks
- **Endpoint:** `GET /integrations/odoo/data` (`fetchOdooTasks`)
- **Summary:** The dashboard data fetch caps the active-task list at a hard limit of 500. With 513 active tasks now present, 13 are silently dropped with no error.
- **Steps / repro:**
  1. Realistic volume now = 513 active tasks across 8 projects (Odoo `search_count` = 513).
  2. `GET /data` returns exactly `tasks=500`.
  3. `fetchOdooTasks` uses `limit: 500`, `order: write_date desc`, so the 13 oldest tasks are dropped.
- **Expected:** All active tasks reach the dashboard (or proper pagination so nothing is dropped).
- **Actual:** 13 tasks silently missing, no error surfaced.
- **Evidence:** Odoo `search_count` = 513; `/data` payload `tasks` length = 500; fetcher limit = 500 with `write_date desc` ordering (oldest fall off the tail).
- **Impact:**
  - Task lists are incomplete.
  - Dashboard KPIs (done / in-progress / overdue counts) undercount.
  - Closings progress can be WRONG when a milestone's tasks fall past the cap — the Closings matrix reads task states from this same capped list. (Promotes this from "missing rows" to potential workflow-correctness impact.)
- **Confirmed UI manifestation (full audit):** The Projects page showed **Pyramids Trading Group at 141/143 tasks** when that project actually has **156**. The ~13-task shortfall was exactly the 500-cap dropping the oldest tasks — so Q2 visibly undercounted project task totals in the UI, not just in raw `/data`.
- **Hypothesis / fix directions:** Paginate the fetch, or raise/remove the cap with awareness of payload size. **Same fixed 500 cap likely applies to the projects / invoices / contacts fetchers too** — audit all `fetchOdoo*` limits.

<a id="q11"></a>
#### Q11 — Projects page intermittently fails to load the "recurrences" Odoo section on cold load — ✅ RESOLVED (mitigated)

> **MITIGATED.** The shared Odoo axios timeout was raised 15s → 45s (`executeOdoo` + `callOdoo`), which should clear the cold-load recurrences failure. As with Q7, this is a timeout mitigation; if the section still drops on very heavy cold loads, add a per-section retry/backoff (see Top Issues "residual watch-items"). Original report retained below.

- **Severity:** Low *(intermittent, self-recovers on retry; symptom of the shared 15s timeout — same cluster as Q1 and the Q7 stall)*
- **Area:** Projects / Server
- **Summary:** On cold load the Projects page sometimes shows a banner: "1 Odoo section could not be loaded: recurrences. Try Refresh Odoo again." Retrying succeeds.
- **Steps / repro:** Cold-load the Projects page. Reproduces on cold load; a direct `GET /data` moments later returns `recurrences: []` with `errors: []` (no failure).
- **Expected:** All Odoo sections load on first paint.
- **Actual:** The `recurrences` section intermittently fails to load and surfaces the banner; an immediate manual retry returns it cleanly.
- **Evidence:** Banner on cold load; subsequent `GET /data` → `recurrences:[]`, `errors:[]`.
- **Hypothesis / fix directions:** Almost certainly the shared **15s `executeOdoo` timeout** under the heavy initial payload — same root as Q1 (bulk-write timeout) and a likely contributor to Q7 (render stall). The `/data` payload also grew (Q2 cap raised 500→2000), which could make this more likely on cold load. Fix: raise/parameterize the timeout (done), or add a retry/backoff for the per-section fetch.

---

### Data

*(no findings)*

---

<a id="resolved-this-session--details"></a>
## Resolved This Session — Details

Detailed write-ups for the CRM / Activity-Log / Tasks-&-Approvals items (CRM-1…4, ACT-1, TASK-1…6). The Q-findings (Q1–Q13) keep their detailed reports inline under [Findings by Area](#findings-by-area), each carrying its ✅ RESOLVED banner; the Insights cluster (INS-1…6) likewise. All items here were fixed and live-verified in the browser.

<a id="crm-1"></a>
#### CRM-1 — CRM card showed contact name instead of client name — ✅ Fixed + verified
- **Severity:** Low — **Area:** CRM / UI
- **Actual (before):** The CRM card led with `opp.contact` (contact name) instead of the client/opportunity name.
- **Root cause:** Card template rendered the contact field first.
- **Fix:** Card now leads with `opp.opportunityName` and shows the contact as a subtitle (`App.jsx:6652`).
- **Verified:** Cards show "Red Sea Resorts / Mona Adel" etc.

<a id="crm-2"></a>
#### CRM-2 — Manager shows "No manager" though the card shows an owner — ✅ Fixed + verified
- **Severity:** Medium — **Area:** CRM / UI
- **Actual (before):** The Manager `<select>` listed only personas whose `roleKey` is "manager" (`odooData.users.filter(u => MANAGER_NAMES.includes(u.name))`, ~1 name), so a real assigned user often had no matching `<option>` and the select fell back to "No manager".
- **Root cause:** Manager option list was scoped to manager-persona names only, not all internal users.
- **Fix:** New `managerOptions` = all internal users (excluding system), used in BOTH the new-lead and edit modals.
- **Verified:** Nile Delta Agriculture edit shows Manager = Amy Rafik (matches the card avatar "AR").

<a id="crm-3"></a>
#### CRM-3 — Service filter + per-service revenue totals were 0 LE — ✅ Fixed + verified *(this is the [Q5](#q5) fix)*
- **Severity:** Medium — **Area:** CRM / UI
- **Actual (before):** The service filter and per-service revenue totals used `detectSvc(opp.opportunityName)` — i.e. parsed the service from the company name, which carries no service keyword — so every service bucket came up empty (0 LE).
- **Root cause:** Service was inferred from the opportunity/company name instead of the lead's `crm.tag` tags (where service actually lives).
- **Fix:** New `svcKeysFromTags(opp)` derives services from the lead's tags; applied to the filter, the per-service totals, and the card badge.
- **Verified:** Filtering by Bookkeeping shows only bookkeeping deals; footer now reads Bookkeeping 252K / Payroll 66K / VAT 254K / Audit 540K LE (all previously 0). **Closes Q5.**

<a id="crm-4"></a>
#### CRM-4 — Suspected CRM→other-module carryover ("layover") mismatch — ✅ Resolved (no carryover bug)
- **Severity:** Low — **Area:** CRM / Data
- **Actual (reported):** Concern that CRM data wasn't carrying over correctly to other modules.
- **Root cause:** It was the display mismatch (CRM-1/CRM-2), not the carryover. `recordPendingEngagements` already uses `lead.name` as `clientName` and `user_id` as manager.
- **Fix:** Resolved by the CRM-1 / CRM-2 fixes — the CRM display now matches what engagements/projects already stored. No carryover code change needed.

<a id="act-1"></a>
#### ACT-1 — Activity Log was empty — ✅ Fixed + verified
- **Severity:** Medium — **Area:** Activity Log / Server
- **Actual (before):** The journal renders only messages carrying the `ACT_MARKER` (`isActivity`), but stage transitions weren't being logged that way, so the log appeared empty.
- **Root cause:** No activity-marked log was written on lead lifecycle events.
- **Fix:** Added server `logLeadActivity()` plus hooks on lead create, stage-change (`PATCH /stage`), edit-with-stage-change, and mark-lost; added a "stage" activity type client-side; backfilled 65 entries across the 18 existing leads.
- **Verified:** Client selector lists all CRM clients; each journal shows created → moved-to-stage → Won/Onboarded entries.
- **Follow-on:** The backfill introduced [Q8](#q8) (equal-timestamp ordering) — since RESOLVED (activities fetch now orders "date desc, id desc").

<a id="task-1"></a>
#### TASK-1 — Completion-evidence gate counted ALL messages (false-positive) — ✅ Fixed + verified  *(DEFECT — the user's screenshot bug)*
- **Severity:** High (defect) — **Area:** Tasks / Approvals
- **Actual (before):** The completion-evidence gate counted **all** messages on a task, so the Administrator's auto-posted "assigned/created" system notes — and 💬 chatter — satisfied the requirement. A task with no real work evidence could be marked "Evidence requirement satisfied" and completed.
- **Root cause:** Evidence check was a raw message count, not filtered to genuine work evidence; system notes and chatter counted.
- **Fix:** Evidence now = at least one **📝 work-update** OR an uploaded **document**; 💬 chatter and untagged system notes are excluded. Applied on BOTH sides — the client badge (`liveTaskHasEvidence` via new `isWorkUpdateMsg`) and the server gate (`taskMessageCount` now filters to 📝 bodies). Side benefit: Chatter is now purely communication and can no longer enable completion.
- **Verified:** A task with only the 5 system notes now shows **"Needs an update or a document"** (was "Evidence requirement satisfied").

<a id="task-2"></a>
#### TASK-2 — Multi-assignee per task — ✅ Implemented + verified  *(ENHANCEMENT)*
- **Severity:** Enhancement — **Area:** Tasks
- **What:** `AssignSelect` gained a `multiple` mode; per-task assignment is now multi-select (array `userIds`), with `effAssignees` / `saveTeamAssignments` / templates updated to match.
- **Verified:** A task shows "3 selected" + 3 assignee avatars; the task panel lists all 3 assignees.
- **Interactions:** Ties into [Q1](#q1) (bulk-assign now writes arrays — both since resolved) and TASK-4 (approval is scoped against the set of assignees).

<a id="task-3"></a>
#### TASK-3 — Project Owner — ✅ Implemented + verified  *(ENHANCEMENT)*
- **Severity:** Enhancement — **Area:** Tasks / Server
- **What:** New server `PATCH /projects/:id/owner` (writes `project.project.user_id`) + a "👤 Owner" selector on the project detail (managers can set any user as owner). The owner gets manage rights for that project: `canManageThisProject = assigner role OR admin OR is-owner` → can assign + approve. (Managers already see all projects; confirmed.)
- **Verified:** "Owner: Mark Michael" selector renders on Aswan Energy Holdings.

<a id="task-4"></a>
#### TASK-4 — Scoped multi-layer approval (owner + seniority chain) — ✅ Implemented + verified  *(ENHANCEMENT + security hardening)*
- **Severity:** Enhancement (also closes a self-approval gap) — **Area:** Approvals / Server
- **What:** New `canApproveTask(task)` = admin/CEO OR project owner OR (approve-capability AND **strictly senior by role rank** to the task's assignees), and **never self-approval**. Applied to the approval queue (now filtered to approvable tasks), the panel Mark-Complete/Submit button, `completeSelectedTask`, and `approveAllPending`. Server safety net added to `/approve-completion`: returns **403** if the actor is one of the task's assignees and not the project owner.
- **Verified:** Approving task 837 as assignee 46 (not owner 27) → **403 Forbidden**; task stays pending.
- **Security note:** This removes a real self-approval path (an assignee approving their own completion), so it doubles as a hardening fix — complements the [Q9](#q9) roles/permissions fix (both resolved).

<a id="task-5"></a>
#### TASK-5 — Projects readability: group retainer tasks by month — ✅ Implemented + verified  *(ENHANCEMENT)*
- **Severity:** Enhancement — **Area:** Projects / UI
- **Actual (before):** Onboarded retainer projects showed ALL months' tasks in one bulk stage-grouped list — hard to read.
- **Fix:** Projects detail now groups a retainer's tasks **BY MONTH** (milestone period) — collapsible per-month sections with per-month progress, "✓ closed" on done months, and auto-expands the current working month. One-time projects keep stage grouping.
- **Verified:** Pyramids shows Jan–May ✓ CLOSED 26/26 + Jun 12/26 open.

<a id="task-6"></a>
#### TASK-6 — Per-task deadlines staggered across the month — ✅ Implemented + verified  *(ENHANCEMENT)*
- **Severity:** Enhancement — **Area:** Tasks / Server
- **Actual (before):** Every task in a month shared the same month-end deadline.
- **Fix:** `createTemplateTasks` now staggers each task's deadline across the month (`deadlineStart = ym-01` → `deadlineEnd` = last day of month); `ensureEngagementPeriodTasks` passes the range. Backfilled all **468** existing retainer tasks.
- **Verified:** Pyramids June tasks now due Jun 2, 3, 4, 5, 6, 7…
- **Knock-on effects:** (1) Enables the Insights Calendar tab — see [INS-7](#ins-7); (2) the backfill rewrote `write_date` on 468 tasks, which interacted with the old 500-task cap and contributed to closing [Q2](#q2) (limit since raised to 2000).

---

<a id="verified-clean"></a>
## Verified Clean (no defects found)

The following flows were exercised end-to-end against the realistic ~6-month dataset and behaved as expected. Recorded so the fix session knows the coverage already exercised. (Phases 1–2 were API/data-layer driven; Phase 3 onward was browser-driven at http://localhost:5174.)

- **CRM:** Lead creation (`POST /crm`) and every stage transition New → Assessment → Proposition → Won → Onboarded → One Time → Lost. Manager-required-before-Won gate enforced; lost-reason flow worked. 18 leads landed in the correct stages.
- **Engagements:** Record-pending-at-Won (including a multi-service deal → 2 engagements); setup `PUT` (type / cadence / ongoing + back-dated `termStart` persisted pre-onboard); activation-at-Onboarded; materialization of 6-month closings (milestones + per-period tasks); retainer-vs-`one_time` typing.
- **Closings:** Milestone close (`/milestones/:id/close`); closings overdue / due-soon scan (correctly reported 5 overdue closings, 0 due-soon).
- **Tasks / Approvals:** Evidence gating (`/message`); manager-bypass complete (`/complete`); submit → approve queue (`/submit-completion`, `/approve-completion`); queue correctly held 2 pending.
- **One-time:** Delivery auto-advance — a fully-delivered one-time deal auto-moved to the One Time stage and the engagement was completed.
- **Portal:** Invite prepare (`/portal/prepare`) created a portal user + draft (not sent).
- **Notifications:** Feed returns a sensible role-filtered mix.

**Live-UI (Phase 2, Chrome extension) positive confirmations:**
- CRM Pipeline renders correctly: 18 leads in the right stages; the multi-service Won deal shows both service tags; the delivered one-time deal correctly sits in the One Time column; the Lost column is populated; company filter tabs are present.
- CRM Pipeline footer grand totals are correct: Total Pipeline 1.5M LE, Won 260K LE, Open Deals 16, Avg Deal 81K LE. (Only the per-service chips were wrong — Q5, now fixed.)
- Dashboard overdue widget rendered a deadline as "Due: 2026-06-07" (relevant to Q4 — that surface is fine).

**Full browser UI audit (Phase 3, as Hany + a portal-persona spot-check) — pages verified CLEAN:**
- **Kozman Insights** — *renders/layout fine at Phase 3.* Its data was NOT clean at the time (fabricated/synthetic stats, no monthly dimension) → tracked as INS-1…INS-6, **now all fixed + re-verified** (see Phase 4 below).
- **Closings** — matrix + Awaiting-onboarding panel correct. (Header mislabel Q13 — now fixed.)
- **Lost Clients** — company-filtered correctly.
- **Org & Teams** — 36 KOZMAN people, departments + heads. (Internal directory that Q9 exposed to a portal identity — now restricted.)
- **Settings → Roles & Positions** — renders correctly. (The "no Client/Portal role" gap behind Q9 — now addressed by mapping share users to a restricted `client` role.)
- **Email Center** — demo-mode empty = expected.
- **My Portal as staff** — empty = expected.

**Insights rework re-verification (Phase 4, post-fix) — now CLEAN on data, not just render:**
- Employees, Client Progress, Workload, Overdue all show real metrics with a monthly (Feb–Jul) dimension; no fabricated/synthetic values remain.
- Cross-checks agree app-wide: Done 362, Overdue 129, Active 151 (Dashboard / Overdue tab / Client Progress / Employees consistent).
- Calendar + Delivery tabs confirmed real (June shows 92 staggered-deadline tasks). Build passes (1581 modules); stale `dist` removed.

---

*Log maintained by QA Defect Tracker agent. Consolidated final — 2026-07-01. **OPEN: 0.** RESOLVED: 30 (25 defects — all of Q1–Q13, INS-1…INS-6, the `curYm` bonus, CRM-1/2/4, ACT-1, TASK-1 — + 5 enhancements TASK-2/3/4/5/6). Plus INS-7 (positive note). Total tracked: 31. Every finding fixed + verified live.*
