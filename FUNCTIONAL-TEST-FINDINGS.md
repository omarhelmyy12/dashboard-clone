# Functional Acceptance Test — Kozman & Co. Dashboard

**Date:** 2026-07-01
**Purpose:** Full functional acceptance test of the Kozman & Co. dashboard (React+Vite frontend + Express backend → test Odoo 19). The main agent drives EVERY feature through Chrome, simulating a firm that has operated for ~6 months (clients, full CRM → engagement → project → monthly-closing lifecycle, retainers, one-time projects, Insights, notifications, Activity Log, Org & Teams, Settings/roles, Email Center, and the client portal). This is a fresh functional run — all prior bugs in `QA-FINDINGS.md` are already fixed and are NOT being re-tested here. Findings arrive via messages and are triaged below.

---

## Coverage Checklist

| Area | Tested? | Works? | Notes |
|------|---------|--------|-------|
| Dashboard KPIs | ⬜ No | — | — |
| CRM Pipeline | 🔄 In progress | ⚠️ Partial | Board render + New Lead work; CRITICAL renderer freeze on reload (CF-1); edit-modal buttons below fold + edit didn't persist (CF-2) |
| Engagements | ⬜ No | — | — |
| Projects / Tasks | ⬜ No | — | — |
| Task completion + approval | ⬜ No | — | — |
| Monthly Closings | ⬜ No | — | — |
| Insights — all tabs (Employees, Client Progress, Workload, Overdue, Calendar, Delivery) | ⬜ No | — | — |
| Notifications | ⬜ No | — | — |
| Activity Log | ⬜ No | — | — |
| Org & Teams | ⬜ No | — | — |
| Settings / Roles | ⬜ No | — | — |
| Email Center | ⬜ No | — | — |
| Client Portal + document upload | ⬜ No | — | — |
| Company switcher | ⬜ No | — | — |

Legend: ⬜ No · 🔄 In progress · ✅ Yes

---

## Defect List (severity-sorted)

### 🔴 Critical

#### CF-1 — CRM Pipeline board freezes the renderer for >30s after any write that triggers a data reload
- **Area:** CRM Pipeline / Performance
- **Severity:** Critical (perf/usability — main thread blocked, page unusable until navigate-away)
- **Repro:** On the CRM Kanban board, create or save a lead (any write that triggers a `/data` reload). Reproduced 4+ times.
- **Actual:** After Save, the renderer freezes for >30s — CDP screenshot times out (main thread blocked); recovery requires navigating away from the board.
- **Scope:** CRM-Kanban-specific — Dashboard, Insights, and Projects do NOT freeze on reload. Likely the whole board + all cards re-render synchronously on every `/data` refresh.
- **Note:** Related in spirit to the old (resolved) Q7 render-stall, but that was mitigated only by a timeout raise, not a render-perf rework — this looks like the deeper synchronous re-render cost that Q7's notes predicted. Fix candidates: memoize board columns, virtualize card lists, avoid full-board re-render on reload.

### 🟠 High

*None yet.*

### 🟡 Medium

#### CF-2 — CRM Lead EDIT modal: Save/Cancel buttons sit below the fold; edit did not persist
- **Area:** CRM Pipeline / UI (edit-lead modal)
- **Severity:** Medium (needs confirmation — possible real responsive bug vs. automation artifact)
- **Repro:** Click a CRM card to open the edit modal (full fields: services, revenue, stage, manager, expected close, company name, email, phone, internal notes). Modal is TALLER than the browser content area (~710px observed); Save Changes / Cancel sit below the fold with no scroll to reach them.
- **Actual:** Set Stage=Won + typed company + email, clicked Save Changes via element-ref (button off-screen) → backend still shows lead as stage "New" with empty email. Edit did NOT persist.
- **Open question:** Unclear whether (a) real responsive bug (buttons unreachable on shorter windows) or (b) automation artifact (off-screen ref-click didn't register). Main agent re-testing via keyboard Enter-submit.
- **Action for tracker:** Awaiting main agent's re-test result to confirm/downgrade. If Enter-submit persists correctly, this narrows to a pure layout/scroll issue (still a real UX defect); if it still fails to persist, the edit-save path itself is broken (raise severity).

### 🟢 Low

*None yet.*

---

## Verified Working

**CRM Pipeline (batch 1):**
- Board renders correctly: Kanban stages (New/Assessment/Proposition/Won); cards show client name (bold) + contact (subtitle) + service tag + revenue + manager avatar; per-stage count + LE totals; service filter chips (All/Bookkeeping/Payroll/VAT/Audit); Saved Views; search; company tabs (All/Benchmark/KOZMAN & CO); "Viewing as" persona switcher.
- New Lead creation: created "Delta Star Logistics" (Bookkeeping, 75,000 LE) via "+ New Lead" → New column 2→3 / 105K→180K, Dashboard "CRM Deals" 18→19, persisted to backend (confirmed via `/data`).

---

*Log maintained by the QA tracker agent. Live functional run — 2026-07-01.*
