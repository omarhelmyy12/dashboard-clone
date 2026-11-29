# Phase 3 — view #12 `email` (Email Center): evidence package — the reconciliation

The view the plan listed as one of the 13 (`docs/phase3-architecture.md:38`, original block 4607-4756)
but that was **skipped between cycles** — caught by the Auditor's dashboard audit (12 view files, a gap
at #12, no `EmailView`). Confirmed an **oversight, not a documented exclusion**: the design docs
explicitly contemplate "EmailView" and classify its atoms vs shell chrome
(`phase3-architecture.md:569`, `phase3-lifetime-reclassification.md:263`); no defer/exclude decision is
recorded anywhere. So it goes through the same loop. `EmailView` owns **no state**. App.jsx now **3344
lines**; **13 of 13 views extracted.**

## §0. The gate ran first

`node tools/block-deps.mjs email` → **block `src/App.jsx:3340-3486` (147 lines), 23 free identifiers**.
The smallest real extraction — a props-passing exercise, as the design docs predicted.

## §1. Classification (23)

| bucket | n | resolution |
|---|---|---|
| imports | 4 | `CheckCircle2`/`Mail` (lucide), `restrictedButtonProps` (permissions), `cleanEmailBody` (lib/email) |
| memoized → prop | 1 | `displayedEmailItems` (the memoized slice, shared with the dashboard) |
| App state → props | 7 | `emailDrafts`/`emailFilter`/`emailMode`/`emailReminders`/`liveEmailError`/`liveEmailLoading`/`outlookStatus` |
| capability → prop | 1 | `canUseEmailActions` |
| setters → props | 4 | `setEmailFilter`/`setEmailMode`/`setReminderEmail`/`setSelectedEmail` |
| handlers → ActionsContext | 3 | `openReplyModal`/`createTicketFromEmail`/`markEmailHandled` (added to bag#1) |
| moved in | 3 | `emailFilters`, `formatUpdatedAt`, `formatDateTime` |

**Reads NO `currentUser`** — so no primitive renames; the section body is byte-identical to source.

## §2. §4 — the view owns nothing (verified live)

- **Zero view-local `useState`** (confirmed: 0 `useState` in-block).
- **Reply / reminder / preview modals are shell chrome** — rendered in App at `3019-3137`, *outside*
  the block. They stay App-owned; the view only fires their controls (`setSelectedEmail`,
  `setReminderEmail`, and the `openReplyModal` action). Verified at the source: only `selectedEmail` is
  in App's Escape chain (`:938`); `replyEmail` closes via its × (unchanged App behavior — its Escape
  non-closure is pre-existing, not a regression). The `emailMode` loader stays in App (`liveEmails`
  feeds the dashboard).
- **No busy-flags in the block** — the email write-guards live in the App-side handlers.

## §3. Move-ins + the three added actions

**Moved in** (all email-only, refCount 0 outside the block, pure/const): `emailFilters` (the filter-tab
list) + `formatUpdatedAt` / `formatDateTime` (pure date formatters, read only their arg).

**Three handlers added to bag#1** — all `function` DECLARATIONS, so they hoist and bag#1 is TDZ-safe.
They stay App-side because they close over App email state, and `openReplyModal`/`createTicketFromEmail`
are ALSO fired from the shell's email-preview modal (`3169`/`3172`), not only the view.

## §4. VERBATIM + prop parity

```
VERBATIM ✓ — email <section> byte-identical to HEAD; move-ins content-identical (indent only)
```

The `<section>` return body is byte-for-byte HEAD's (no renames); the move-ins differ only by the
2-space indent picked up moving from module/App scope into the component. Prop parity: **13 === 13**.

## §5. §5 (live) — NON-VACUOUS, on real data

Persona **admin**, company **KOZMAN & CO**. **Zero console errors.** root children = 1 on /email (the
insights import lesson applied).

| element | result |
|---|---|
| email rows (`displayedEmailItems`) | **8** |
| filter tabs (moved-in `emailFilters`) | All · Missing Documents · Contracts · Follow-ups · Meetings |
| **`emailFilter`** | click "Contracts" → **4 → 1** rows (filter applies) |
| **`openReplyModal`** action | "Generate AI Reply" → shell reply modal opens with a draft ("AI REPLY DRAFT / Orion Foods Group / Bank confirmations…") |
| **`setSelectedEmail`** | click an email → preview opens ("DEMO EMAIL…") → **Escape (App's chain) closes it** |
| mode toggle (`emailMode`) | "Demo Mode" present |

## §6. Rule 7 — revisit, with the unmount ASSERTED

```
set filter = Contracts -> 27 email-* elements present
navigate to Executive -> email-* elements = 0   ← genuine unmount (not vacuous)
return to Email Center -> filter still = Contracts   ← emailFilter (App-owned) survived
```

## §7. §6 — memo bail, NON-VACUOUS

| step | EmailView Δ | meaning |
|---|---|---|
| **positive control** — change filter (emailFilter) | **+2** | detector demonstrably moves |
| theme toggle — **dark↔light, asserted** | **0** | `React.memo` bails on unrelated App state |

Thirteen props, zero re-renders — every prop a primitive, a stable `useState` value/setter, a
capability boolean, or the memoized `displayedEmailItems`.

## §8. Build, structure — the refactor is now genuinely complete

`npx vite build` ✓. Rule 8 gate green across **all thirteen** view files.

```
ActivityView 1  AiView 0  ClosingsView 0  ContactsView 0  CrmView 0  DashboardView 0  EmailView 0
InsightsView 0  LostView 0  OrgView 0  PortalView 1  ProjectsView 0  SettingsView 0
App.jsx: 3344 lines (baseline 6908, −3564)
```

**All 13 canonical views are now their own `React.memo` component.** Only two view-local atoms remain
(ActivityView `activityClientSearch` setter-dead; PortalView `portalUpdates` force-cleared at
baseline), both justified.

## §9. Next

On the Auditor's PASS, **consolidate `refactor/split-app-jsx` → main** — now with all 13 views, not 12.
