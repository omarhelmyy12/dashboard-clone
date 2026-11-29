# Phase 3 — Rule 5 prerequisite: memoize the five cross-view derived values

Its own commit (Rule 6), audited **before** `insights` and `dashboard` extract — because both
consume `clientProgressGroups`, and extracting a `React.memo` view that receives a
freshly-rebuilt-every-render array as a prop is memo theatre (Rule 5). This is the portal mistake
NOT repeated: audit the shared memo first, then its consumers.

Five values memoized: `coInvoices`, `coContacts`, `crmStageOptions`, `activeScopedTasks`,
`clientProgressGroups`. `useMemo` count **12 → 17**; all five sit above the early return (**:2648**);
build green.

## §0. Wrapper-only — the change is logic-identical, proven from the diff

Every one is `const X = EXPR;` → `const X = useMemo(() => (EXPR), [deps]);` with the expression
**byte-identical**, plus a comment. `clientProgressGroups` was already an IIFE — `const X = (() =>
{…})();` → `const X = useMemo(() => {…}, [deps]);` — so even its wrapper barely changed. The full diff
(`git diff HEAD~1 -- src/App.jsx`) shows nothing touched inside any body. Bodies were **copied, never
retyped** (the `crm` `pendingEngagements` lesson: a pure move is a COPY).

## §1. The guarantee: dep arrays are COMPLETE — proven statically, across ALL inputs

The failure mode the whole commit exists to prevent: **a wrong/missing dep ships stale data
silently.** It is invisible to §6 (render counts stay correct — that is what a memo does), to the
build, and to the Rule 8 free-identifier gate (which proves names RESOLVE, not that a dep array is
FRESH). It surfaces only if you happen to exercise the exact input the dep array forgot.

So this commit is guarded by a new runnable checker — `tools/memo-deps.mjs`, shipped in its own
commit (`0dfdb46`) with a kept regression test — rather than by a one-time click. It enumerates each
`useMemo` callback's free identifiers **from the AST** (resolving each reference to its binding
scope — not `scope.globals`, which Babel populates only on the Program scope, so a nested callback
would report `{}` and every memo would look dependency-free), then forces every name into a bucket:
a listed dep, a module/import constant, a JS builtin, or a **pure helper whose own transitive
closure is itself covered**. Anything left unclassified is a FAIL.

```
ok   coInvoices  (:809)
       free      currentCompany, inCompany, odooData
       in-deps   currentCompany, odooData
       pure-fn   inCompany     (closure ⊆ deps∪module∪builtin — PROVEN)
ok   coContacts  (:811)             free: currentCompany, inCompany, odooData   → same
ok   crmStageOptions  (:2233)       free: Number, crmPipelineStages, odooData
       in-deps   odooData           module: crmPipelineStages
ok   clientProgressGroups  (:2370)
       free      clientNameOf, isActiveOdooTask, projectsWithTasks, serviceNameOf, todayStr, (builtins)
       in-deps   projectsWithTasks, todayStr
       pure-fn   clientNameOf, isActiveOdooTask, serviceNameOf   (closure PROVEN)
ok   activeScopedTasks  (:2457)     free: isActiveOdooTask, scopedOdooTasks
       in-deps   scopedOdooTasks    pure-fn: isActiveOdooTask (PROVEN)
```

The subtle one the tool got right: **`inCompany` is NOT pure** — it closes over `currentCompany`.
The tool passes it only *because `currentCompany` is a listed dep*. If someone later "simplified"
`coInvoices` to `[odooData]`, `inCompany` would silently capture a stale `currentCompany` and the
memo would go stale — and the tool fails exactly that mutation (below). That is the class of bug a
hand-review misses.

### The checker can fail — verified against three planted bugs (`tools/memo-deps.test.mjs`)

A checker is worth its verdict only if it can go red. First cut of this tool used `scope.globals` and
reported **`free: (none)` → ok for all five** — a green light that meant nothing; caught only because a
"dep not read" line fired on deps I *knew* were read. Fixed, then pinned with a kept test:

```
PASS  the real five all pass
PASS  direct missing dep fails                       (drop currentCompany from coInvoices)
PASS  helper closing over an unlisted value fails    (clientNameOf reads selectedCompanyKey)
PASS  two-hop helper chain leaking unlisted state    (serviceNameOf → leakHelper → selectedCompanyKey)
```

The depth-2 case matters: it proves the transitive closure walk actually propagates a nested helper's
uncovered reads, not just a direct one.

## §2. Empirical confirmation: live two-way freshness on `clientProgressGroups`

The static proof covers all five across every input path — strictly stronger than any single click.
This live test confirms the proof matches runtime for the highest-value memo (the insights/dashboard
blocker, and the only genuinely new construction — an IIFE→`useMemo` conversion), end to end on real
Odoo data. The bar: **edit → propagates to a consumer → revert.**

**Method — and why it actually tests the dep array.** A full page reload would remount and recompute
the memo *regardless of its deps*, so it can prove nothing. `clientProgressGroups` lives in App, which
never unmounts on navigation. So the edit is applied and then the app's **in-session `loadOdooData`**
("Refresh Odoo", no remount) fires; the memo recomputes only if `projectsWithTasks` (its dep) changed
identity. The app never auto-refetches on navigation (confirmed: the mount effect early-returns when
data is in memory), so nothing confounds the observation.

Observed through the manager-filtered consumer at `:4756`
(`clientProgressGroups.filter(g => g.projects.some(p => p.tasks.some(mine)))`), persona **Manager**,
company **KOZMAN & CO**:

| step | edit (real Odoo write) | after in-session `loadOdooData` |
|---|---|---|
| baseline | task 1569 `assignees: []` | "**No clients assigned to your team yet**" — filtered set empty |
| **forward** | assign task 1569 → `[2]` (Administrator, in `myIds`) | hani appears: "**hani · VAT Return**", "Send requirements… · Administrator", 1 task, Overdue 100% |
| **reverse** | unassign task 1569 → `[]` | back to "**No clients assigned to your team yet**" |

hani appearing/disappearing after an in-session recompute (no remount) is direct proof that
`projectsWithTasks` is genuinely in the deps — a missing dep would have returned the stale cached
array and hani would never have moved. (`assign` was the vehicle because it is the only cleanly
reversible first-class task write: completion is evidence-gated — 409 "add a message or upload a
document" — and has no reopen endpoint, so it would leave residue; there is no deadline-edit endpoint.)

**Test instance restored:** task 1569 confirmed back to `assignees: []`, `state: 01_in_progress`,
stage "Data & Documents Collection" — its exact original state. Nothing else was written.

## §3. The scaffolding cost, now visible

`coContacts` / `coInvoices` / `activeScopedTasks` are **pinned in App** — they cannot move into
`dashboard` — because `roleKpiMap` (`:2471`, the retained QuickBooks scaffolding) reads
`coInvoices.length`, `coContacts.length`, `activeScopedTasks.length` to build `employeeDisplayedKpis`.
`roleKpiMap` is App-level (it feeds a value consumed above the early return), so the three values it
touches must stay App-level too.

This is the real, previously-abstract cost of the keep-the-scaffolding decision **materializing**: the
decision was still right — deleting `roleKpiMap` now would force reconstructing the whole QuickBooks
KPI wiring when that integration lands — but the price is that three values which would otherwise have
been simple moves into `dashboard` must instead be **memoized in place**. That is exactly why this is a
*memoization* prerequisite and not part of the dashboard extraction: the scaffolding forces the
memo-rather-than-move on three of the five.

## §4. Deps rationale (per memo)

- **`coInvoices` / `coContacts` → `[odooData, currentCompany]`** — identical shape to the already-PASSed
  `coProjects`/`coTasks`/`coOpportunities`. `inCompany` closes over `currentCompany` (already a dep), so
  the closure is covered. Exercised constantly by the company switcher (KOZMAN ↔ Benchmark).
- **`crmStageOptions` → `[odooData]`** — `crmPipelineStages` is a lib constant (module scope), so
  `odooData` is the entire mutable closure.
- **`activeScopedTasks` → `[scopedOdooTasks]`** — `isActiveOdooTask` is a pure helper (proven; no state
  closure), deliberately excluded — a new identity every render, fixed behaviour, including it would
  defeat the memo. Same precedent as `inCompany`/`taskAssignedToCurrentUser`.
- **`clientProgressGroups` → `[projectsWithTasks, todayStr]`** — `clientNameOf`/`isActiveOdooTask`/
  `serviceNameOf` are pure helpers (proven), excluded. **`todayStr` IS included**: the body compares
  `t.deadline` against it, and it is a stable-by-value STRING that rolls over at the date change — so
  the memo recomputes exactly when the clock would have changed the answer. The `closingMatrix` midnight
  lesson, applied.

## §5. Build, structure

`npx vite build` ✓. `useMemo` **12 → 17**. All five assignments above the early return (`:2648`) — no
Rules-of-Hooks violation. No consumer site changed (the five are read by their existing ~25 call sites
unchanged; only the definitions gained a `useMemo` wrapper).

## §6. Next

`insights` (needs `clientProgressGroups`), then `dashboard` (needs all five), then consolidate to
main. Hold each for its PASS. This commit must PASS first.
