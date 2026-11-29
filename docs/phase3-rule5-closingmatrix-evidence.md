# Phase 3 — Rule 5: memoizing `closingMatrix`

The **second** Rule 5 prerequisite, and the last one blocking `portal`. Its own commit (Rule 6); no
view extracted here.

## §0. Why — the finding the mid-tier map predicted

The mid-tier map flagged this months-old standing item:

> *`closingMatrix` (un-memoized IIFE) is **cross-view** (closings + portal) → must stay App-owned +
> memoized, Rule 5 cascade via `editedOdooTasks`.*

It came due exactly when predicted. Extracting `portal` surfaced it: `PortalView` renders a **Monthly
closings** card from `closingMatrix.rows` / `.MONTHS` (`App.jsx:4482`, `:4491`), while the closings
view reads the same value at `:4527-4595`. `closingMatrix` (`:2291`) was a bare IIFE returning a
**fresh object every render**, so passing it to a `React.memo`'d `PortalView` would be memo theatre
(Rule 3) — the shallow compare could never match.

This was cheap only because the `projectsWithTasks` chain (`2952602`) landed first: `editedOdooTasks`,
its heaviest input, is already memoized.

## §1. The change

One `useMemo`. App `useMemo` count **11 → 12**.

```js
const closingMatrix = useMemo(() => { …48 lines, unchanged… },
  [odooData, editedOdooTasks, engagements, currentCompany, todayStr]);
```

Deps are the full closure of the IIFE (`odooData.milestones`, `editedOdooTasks`, `engagements`,
`currentCompany`, `todayStr`).

**The `new Date()` inside deserves a note.** The IIFE computes `nowD = new Date()` → `curYm`. A memo
keyed only on object identity would **freeze `curYm` for the whole session**, so a run spanning
midnight/month-end would show a stale "current month". `todayStr` (`:2243`) is
`new Date().toISOString().slice(0,10)` — a **string**, so it is stable by value *and* changes at the
date rollover. Including it as a dep makes the memo recompute exactly when the clock would have
changed the answer. That is why it is in the list even though the IIFE only reads it once.

## §2. Verified — same bar as the chain

- **Logic identical.** IIFE body vs memo body with the wrapper stripped, comments removed, whitespace
  normalized: `OLD len 2796 | NEW len 2796` → **LOGIC IDENTICAL**. Wrapper-only.
- **Hook legality, checked before writing the hook** (the `32aabe5` class): App's only early return is
  `if (loading)` at **:2542**; `closingMatrix` is at **:2291**, and all **12** `useMemo`s are above it.
- **Build ✓.**

## §3. Data freshness — PROVEN, two-way, with a control

`closingMatrix` reads `editedOdooTasks`, so a task edit must move it. If a dep were wrong the cells
would freeze — silently, invisible to any render-count check.

**Setup:** company **KOZMAN & CO** (where the data lives — auditing on Benchmark shows an empty UI and
proves nothing). Closings matrix rows: **Nexora** and **hani**, both VAT Return. Probe stage: **"Done"**
(the only option matching `/done|closed|complete/i`; "Cancelled" is a poisoned probe — see the
memoization evidence).

**Edit:** hani's task `💬 Send proof of submission to the client` (id 1587, milestone 198 = *Jul 2026 —
Monthly Closing*, project 64), stage `Closure` → **`Done`**.

| | before | after | reverted |
|---|---|---|---|
| **hani** Jul-2026 cell progress | **0%** | **5%** | **0%** |
| **hani** cell status class | `not_started` | **`in_progress`** | `not_started` |
| **Nexora** Jul-2026 cell *(control — untouched)* | 11% | **11%** | 11% |

**Two derived properties moved** (a computed percentage *and* a computed status), the **control row
held still** — so this is a real recompute of the memo, not a blanket re-render — and **both returned
on revert**. Had a dep been wrong, hani's cell stays `0% / not_started`. The test can fail.

**Stated rather than padded:** the four `.cmx-kpi` tiles are **invariant** to this transition — the
"In progress" tile counts `["in_progress","not_started"].includes(c.status)`, so moving a cell from
one to the other cannot change it. They are not evidence and are not cited as such.

**Cleanup:** the task was reverted to `Closure` and `kozman-task-edits` removed entirely (it held only
my entry) — client state exactly as found. `saveTaskEdit` writes state + localStorage only; **no Odoo
write**.

## §4. What this unblocks

`portal` (which needs both `projectsWithTasks` and `closingMatrix` as memo-safe props) and the
`closings` extraction itself. With `2952602` + this commit, **both cross-view derived values are now
memo-safe**, and the Rule 5 debt the mid-tier map identified is paid.
