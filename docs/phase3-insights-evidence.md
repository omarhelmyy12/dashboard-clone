# Phase 3 — view #11 `insights` (Kozman Insights): evidence package

Second of the hard three, unblocked by the Rule 5 memoization (`5567586`). `InsightsView` owns **no
state**. App.jsx **4288 lines** (from 4878 at the block; −590 for the block, −15 for the moved-out
derivation, +2 for the import and the one-line mount). 41 free identifiers, mapped by the gate first.

> **Read §5 first.** Every static gate — build, Rule 8 free-identifiers, the verbatim byte-diff, and
> prop parity — passed while the app was **still crashing on the insights route**. Only running it in
> the browser caught it. That is the whole point of the browser step, restated.

## §0. The gate ran first

`node tools/block-deps.mjs insights` → **block `src/App.jsx:4289-4878` (590 lines, IIFE), 41 free
identifiers**, from the AST before a line was written. The boundary is clean (the IIFE body's own
locals — `initials`, `PRIO`, `prioName`, `team`, `allTasks`, `exportInsights`, etc. — are bound, so
they are correctly excluded from the dependency list).

The understand phase ran as a 4-agent parallel workflow (classify / move-in / §4 / TDZ), each an
independent read-only analysis, then cross-checked against my own greps. One genuine divergence
surfaced and is resolved in §1.

## §1. Classification (all 41 + the move-in)

| bucket | n | resolution |
|---|---|---|
| imports | 15 | 10 lucide icons + `STATUS`/`catColor`/`catTintByIndex`/`statusTint` (./lib/palette) + `MANAGER_NAMES` (./lib/constants) |
| App state → props | 7 | `insightsTab`/`calOffset`/`workloadCap`/`insightsEmpOpen`/`overduePrioFilter` + `odooData`/`teamAssignments` |
| setters → props | 8 | all `useState` setters (stable refs) |
| capability flag → prop | 1 | `canAssignEmployees` (already a boolean in App) |
| memoized → props | 5 | `clientProgressGroups`, `coOpportunities`, `projectsWithTasks`, `editedOdooTasks`, `dashboardUsers` — all `useMemo`, stable refs |
| handlers/helpers → ActionsContext | 3 | `isActiveOdooTask`, `serviceNameOf`, `odooUserFor` — **already carried in the bags**; `clientNameOf` also already exposed, needed by the move-in |
| `currentUser` → primitives | 1→3 | `.roleKey`→`roleKey`, `.id`→`currentUserId`, `.odooId`→`currentUserOdooId` (§2) |

**No memo it consumes is un-memoized** — `clientProgressGroups`/`projectsWithTasks`/`coOpportunities`
(and, in this ahead-of-doc tree, `editedOdooTasks`/`dashboardUsers`) are all already `useMemo`. So —
unlike a naive read of the kickoff — **no new Rule 5 memoization was required** for insights.

### The move-in, and a resolved divergence

`overdueTasksList` (+ its private helper `daysBetween`) **move into the view**. Both are insights-only
(`refCount` outside the block = **0**), and `overdueTasksList` is a plain `.filter().map().sort()` —
a **new array every render**.

The classify agent flagged it as a `derived-prop` that "must be wrapped in `useMemo` per Rule 5." The
move-in agent (and the kickoff) said "move in." **Both correctly identify the Rule 5 hazard; they
differ on the fix.** The resolution follows the architecture's usage-locality principle: a value used
by exactly one view belongs *in that view*. Passing it as a prop would be memo theatre unless App
memoized it — which would **pin an insights-only value in App as scaffolding**, the opposite of what
the lifetime re-classification established. Computed *inside* the view it is un-memoized-harmless: it
cannot affect `InsightsView`'s own `React.memo`, which compares props, not internals. This is the
`allServiceNames` / `pendingEngagements` (crm) precedent. So: **move in, don't memoize-and-pass.**

`isEmployeeDashboard`, `scopedOdooTasks`, `todayStr` come along as new props for the move-in; the
ternary `isEmployeeDashboard ? scopedOdooTasks : editedOdooTasks` was **copied verbatim** — dropping
`isEmployeeDashboard` would silently widen the scoped list to all tasks (the crm dropped-clause class).

## §2. Named changes (complete)

| from | to | sites |
|---|---|---|
| `currentUser.roleKey` | `roleKey` | 4357, 4748 |
| `currentUser.id` | `currentUserId` | 4753 |
| `currentUser.odooId` | `currentUserOdooId` | 4754 |

`currentUser` is rebuilt every render (Rule 3) — the block reads exactly three primitive fields.

## §3. §4 — the view owns nothing (verified live)

- **Zero view-local `useState`.** The IIFE body is only `const`/`function` declarations; every insights
  atom is App `useState` above the block, passed as value+setter props.
- **`insightsEmpOpen`** — the employee slide-in overlay *renders* in this view (`ins-emp-panel`), but its
  Escape lives in App's global chain. So the **Escape stays in App and is NOT relocated**; only the
  overlay JSX + its `setInsightsEmpOpen` close move. Verified live (§7): opening then pressing Escape
  closes it via App's chain. The `activityModal` double-close trap avoided by construction.
- **No busy-flags.** The view issues no POST/PATCH/DELETE; `exportInsights` builds a client-side CSV
  `Blob` and clicks an `<a download>` — not a network write. Nothing is MUST_SURVIVE.

## §4. TDZ — nothing new

The four helpers route through `ActionsContext` and are **already carried in the bags**
(`odooUserFor` bag#1 hoisted `function`; `isActiveOdooTask`/`serviceNameOf`/`clientNameOf` bag#2, const
arrows below bag#1). The palette/constants identifiers are **direct imports**, not bag entries. Because
`overdueTasksList`/`daysBetween` move *out* of App (not into the bag), **no bag entry is added and no
TDZ reasoning changes** — the cleanest possible outcome. Early return unchanged at `:2648`; all App
hooks remain above it.

## §5. ⚠️ The bug I introduced — and why only the browser caught it

I wired `<InsightsView … />` into App and created the component, **but forgot the `import` line in
App.jsx.** The result on the insights route:

```
Uncaught ReferenceError: InsightsView is not defined
  at App (src/App.jsx:8215)          → blank screen, root children 0, title intact (RENDER CRASH)
```

What did **not** catch it:
- **`npx vite build` — passed.** An undefined component reference is a runtime `ReferenceError`, not a
  bundler error. *A green build certifies nothing about render.*
- **`tools/free-identifiers.mjs InsightsView` — passed.** It checks the component file; the missing
  import is on **App's** side.
- **The verbatim byte-diff — passed.** The moved code was perfect; the wiring was not.
- **Prop parity — passed.** The 27 props matched; the component they feed was unreachable.

Only navigating to the route in the served tree surfaced it. Fixed by adding
`import InsightsView from "./components/views/InsightsView.jsx";`. This is the `build-is-not-the-app`
lesson in its purest form: four independent green checks, one blank screen, and the browser is the
only oracle that disagreed.

## §6. The extraction is VERBATIM (proven, not asserted)

A one-time reconstruction check (scratch, reproducible) rebuilds the expected component body from
**HEAD's** App.jsx (block `4290-4877` + move-in `2344`/`2347-2358`) applying **only** the three
`currentUser` renames, and byte-diffs it against `InsightsView.jsx`:

```
VERBATIM ✓ — InsightsView body byte-identical to HEAD (move-in + block, only currentUser renamed)
```

The crm dropped-clause class is excluded by construction: a byte-diff cannot pass if any line was
silently altered. Prop parity separately proven: **27 passed === 27 destructured**, zero mismatch (a
destructured-but-unpassed prop would be silent `undefined` in a rare path).

## §7. §5 (live) — NON-VACUOUS, on real data

Persona **admin**, company **KOZMAN & CO**. **Zero console errors** across all six tabs.

| tab | selector | value |
|---|---|---|
| Overdue Tasks | `.ins-overdue-row` | **26** (1 header + 25, = the "25 Overdue" KPI) — the **moved-in `overdueTasksList`** |
| — moved-in fields | row text | `… VAT Return … 15d late … Low …` ← `serviceName` + `daysOverdue` computed in the view |
| — `overduePrioFilter` | `.ins-chip` Critical | 26 → **1** (filter applies) |
| Client Progress | `.ins-client-row.ins-trow` | **6** rows; KPIs `[6, 4%, 25, 0]` (matches baseline) |
| Employees | `.ins-emp-row` | **44** (via `odooUserFor` / `dashboardUsers`) |
| Workload | — | populated (`workloadCap`) |
| Calendar | `[class*=cal]` | **163** cells (`calOffset`) |
| Delivery | — | populated |

Employee overlay (`insightsEmpOpen`): click → `ins-emp-panel` opens → **Escape → closed** (App's chain).

## §8. Rule 7 — revisit, with the unmount ASSERTED

```
set Workload tab -> 24 ins-* elements present
navigate to Projects -> ins-* count = 0   ← the view genuinely unmounted (not vacuous)
                        (on Projects, confirmed)
return to Insights -> active tab = Workload   ← App-owned insightsTab survived the remount
```

## §9. §6 — memo bail, NON-VACUOUS

| step | InsightsView Δ | meaning |
|---|---|---|
| **positive control** — switch tab (insightsTab) | **+2** | detector demonstrably moves (StrictMode ×2) |
| theme toggle ×2 — **dark→light→dark, asserted** | **0** | `React.memo` bails on unrelated App state |

The theme change was asserted (`data-theme` flipped and restored) so the 0 is real, not a no-op.
**27 props, zero re-renders** — every prop a primitive, a stable `useState` value/setter, a memoized
slice, or a capability boolean.

## §10. Build, structure

`npx vite build` ✓. Rule 8 gate green across **all eleven** views.

```
ActivityView 1  AiView 0  ClosingsView 0  ContactsView 0  CrmView 0  InsightsView 0
LostView 0      OrgView 0  PortalView 1   ProjectsView 0  SettingsView 0
App.jsx: 4288 lines
```

Eleven views; still only two view-local atoms in the whole refactor (ActivityView `activityClientSearch`
setter-dead; PortalView `portalUpdates` force-cleared at baseline), both justified.

## §11. Next

`dashboard` (the last of the hard three; needs all five memos + the shared slices), then consolidate to
main. One view to the finish. Hold for the Auditor's PASS.
