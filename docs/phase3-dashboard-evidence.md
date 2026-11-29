# Phase 3 — view #13 `dashboard` (home): evidence package — the LAST view

The biggest block (~800 lines) and the last. `DashboardView` owns **no state**. App.jsx **6908 → 3501**
(−3407 across the whole refactor). Unblocked by the `visibleApps` memoization (`53729fe`) + the
five-memo prerequisite.

## §0. The gate ran first — boundary verified (lesson #3)

`node tools/block-deps.mjs dashboard` → **block `src/App.jsx:3190-3989` (800 lines), 71 free
identifiers** from the AST, before a line was written. The **boundary was the survey's known hazard**:
the shell directly below the block (the ProjectsView mount, `engSetupModal`, `engDelete`, the whole
TaskPanel) must not be swallowed. Confirmed at the source: the fragment closes `</> )}` at 3989-3990
and the ProjectsView mount is a separate expression below it — **not swallowed**.

The understand phase ran as a 4-agent parallel analysis. **Cross-checking the agents against the
parser caught a hallucination:** one agent listed `dashboardUsers` as a dependency ("used at 4751") —
but 4751 is inside the already-extracted `insights`, and `dashboardUsers` is **not** in the parser's
71. It is not passed. The gate is the authority, not the agent.

## §1. Classification (71) + the preparation

| bucket | n | resolution |
|---|---|---|
| imports | 20 | 15 lucide + `catByIndex` (palette) + `PAGE_META`/`appPageKeys` (constants) + `restrictedButtonProps` (permissions) + `PanelMove` (component) |
| memoized → props | 11 | the five + `coOpportunities`/`projectsWithTasks`/`editedOdooTasks`/`scopedOdooTasks`/`displayedEmailItems`/`visibleApps` — all `useMemo`, stable |
| App state → props | 13 | `dashCards`/`dashDrill`/`dashEdit`/`dashPanels`/`dashPicker`/`emailItems`/`odooCrmBusy`/`odooCrmForm`/`odooCrmMessage`/`odooData`/`odooLoading`/`quickTaskForm`/`selectedProjectId` |
| setters → props | 9 | all `useState` setters (stable) |
| capability flag → prop | 1 | `canCustomizeKpis` |
| derived boolean → prop | 1 | `isEmployeeDashboard` |
| module predicates → props | 2 | `isWonStage`/`isClosedStage` (module-level in App.jsx, stable refs) |
| handlers/helpers → ActionsContext | 11 | 4 already bagged + **7 added** (below) |
| `currentUser` → primitives | 1→2 | `.name`→`currentUserName`, `.roleKey`→`roleKey` |
| moved in | 2 | `activeProject`, `odooAvatarSrc` |

**The `visibleApps` prerequisite (`53729fe`, its own commit).** The survey found `visibleApps` is the
**one** un-memoized derived value the block consumes (every other derived prop is `useMemo`/`useState`).
It is shared with the chrome, so it stays App-side and had to be memoized before dashboard consumed it
as a prop — else memo theatre for the biggest view. Its subtle `roleList` dep (the `ROLE_REGISTRY`
proxy) is why it got its own audited commit. See `docs/phase3-visibleapps-memo-evidence.md`.

**Seven handlers added to the actions bag, split by declaration kind (the TDZ rule).** `function`
declarations hoist → **bag#1**: `addQuickTask`, `updateOdooCrmField`, `submitOdooCrmOpportunity`.
`const` arrows declared below bag#1 do not hoist → **bag#2** (the second refresh): `openApp`,
`persistDashCards`, `moveDashPanel`, `resetDashCards`. All seven declared above bag#2, so bag#2 is
TDZ-safe for the arrows.

**Moved in** (both dashboard-only, refCount 0 outside the block): `activeProject` (selects from the
memoized `projectsWithTasks` by `selectedProjectId`) and `odooAvatarSrc` (a pure base64→data-URI helper).

## §2. The COPY-NEVER-RETYPE trap — the sharpest in the refactor, and it's the scaffolding cost

`coContacts` and `coInvoices` are company-scoped memoized slices
(`currentCompany ? odooData[k].filter(inCompany) : odooData[k]`). Their **only** out-of-block
references are inside `roleKpiMap` — the chain-dead QuickBooks scaffolding that was deliberately
retained. So a refCount-by-*live*-usage pass sees them as dashboard-only and would inline them from raw
`odooData.contacts` / `odooData.invoices`, **silently dropping the `inCompany` company filter** — a
cross-company data leak invisible to Rule 8, the build, byte-count, and §6.

This is the scaffolding cost from the Rule 5 evidence **materializing as a live trap.** It is avoided
**by construction**: `coContacts`/`coInvoices` (and every other company-scoped slice) are passed as the
memoized props and **never re-derived**. The verbatim byte-diff (§4) proves nothing in the block was
inlined or altered.

## §3. §4 — the view owns nothing (verified live)

- **Zero view-local `useState`.** Every atom is App `useState` above the block.
- **`dashDrill` and `dashPicker`** — the two overlays that render in-block — are both in App's global
  Escape chain. Their state **and** Escape branches stay App-owned; the overlay markup moves only as a
  prop-driven render. Verified live (§5): each opens and closes via **App's** Escape. `dashEdit` stays
  App-owned (a revisit would otherwise reset edit mode — lifetime-locality).
- **`odooCrmBusy`** — the one MUST_SURVIVE busy-flag: it gates the POST/PATCH in
  `submitOdooCrmOpportunity`; a remount re-enabling the Save button would double-submit a CRM
  opportunity. Passed as value+setter, preserved verbatim. (`odooLoading` gates only a read refresh —
  not MUST_SURVIVE. `addQuickTask` is a local-only mutation with no busy flag.)

## §4. The extraction is VERBATIM (proven) + prop parity

Reconstructing the expected body from **HEAD** (boundaries found by content — the bag edits shifted the
line numbers) with only the two `currentUser` renames, then byte-diffing against `DashboardView.jsx`:

```
VERBATIM ✓ — DashboardView (move-ins + fragment) byte-identical to HEAD, only currentUser renamed
```

Prop parity: **39 passed === 39 destructured**, zero mismatch.

## §5. §5 (live) — NON-VACUOUS, on real data

Persona **admin**, company **KOZMAN & CO**. **Zero console errors** throughout. root children = 1
(navigating to /dashboard — the import was remembered this time; the insights lesson applied).

| element | result |
|---|---|
| app launcher (`visibleApps`) | **4** launch cards (CRM · Clients · Workspace · Administration) |
| KPI + panels | **72** elements; **10** `.hl-kpi.drillable` |
| **`dashDrill`** | click "6 Projects" KPI → drill opens with **real data** ("Active projects · 6 / hani — VAT Return / 19 tasks / …") → **Escape closes it** (App's chain) |
| **`dashEdit` + `dashPicker`** | "✎ Edit Dashboard" → "Add card" → picker opens → **Escape closes it** (App's chain) |
| **`openApp`** | launcher "Kozman Insights" link → navigates to Insights |

## §6. Rule 7 — revisit, with the unmount ASSERTED

```
enter edit mode (dashEdit = true) -> 11 dashboard elements present
navigate to Projects -> dashboard elements = 0   ← genuine unmount (not vacuous)
return to dashboard -> edit mode still active     ← dashEdit (App-owned) survived
```

## §7. §6 — memo bail, NON-VACUOUS

| step | DashboardView Δ | meaning |
|---|---|---|
| **positive control** — open a KPI drill (dashDrill) | **+2** | detector demonstrably moves |
| theme toggle — **dark↔light, asserted** | **0** | `React.memo` bails on unrelated App state |

**Thirty-nine props, zero re-renders.** Every prop is a primitive, a stable `useState` value/setter, a
memoized slice, or a stable module predicate — including `visibleApps`, now that it is memoized.

## §8. Build, structure — the refactor is complete

`npx vite build` ✓. Rule 8 gate green across **all twelve** view files.

```
ActivityView 1  AiView 0  ClosingsView 0  ContactsView 0  CrmView 0  DashboardView 0
InsightsView 0  LostView 0  OrgView 0  PortalView 1  ProjectsView 0  SettingsView 0
App.jsx: 3501 lines (baseline 6908, −3407)
```

Every extractable view is now its own `React.memo` component. Only two view-local atoms remain in the
whole refactor (ActivityView `activityClientSearch` setter-dead; PortalView `portalUpdates`
force-cleared at baseline), both justified.

## §9. Next

**Consolidate `refactor/split-app-jsx` → main.** No views remain.
