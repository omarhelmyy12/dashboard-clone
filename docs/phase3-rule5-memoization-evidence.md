# Phase 3 — Rule 5: memoizing the `projectsWithTasks` chain

Prerequisite commit. Unblocks **portal, closings, projects, dashboard, insights** — 5 of the 6
remaining views. Its own commit per Rule 6; no view is extracted here.

> ## ✅ READY TO ROUTE — data freshness PROVEN on real data (see §5)
>
> ### ⚠️ Correction: my earlier claim that the test Odoo was empty was WRONG
> An earlier revision of this document said *"the test Odoo holds 0 projects and 0 tasks"* and made
> that the reason freshness could not be verified. **That was false.** The test Odoo holds **6
> projects, 114 tasks, 9 opportunities**. All of it is under company **KOZMAN & CO (id 1)**, and the
> session was on **Benchmark Consultancy (id 2)** — so `inCompany` (`App.jsx:674`) filtered
> **everything** out, and the UI truthfully said "No projects loaded".
>
> I read "0 projects" off the **UI** and concluded a fact about the **database**, without checking the
> company filter sitting between them. That is the same error this project has been cataloguing all
> session — asserting on a proxy instead of the thing itself (cf. the `.notif-pop` selector that
> never matched, the nav click that navigated nowhere, the `localhost` probe that hit a different
> stack than the browser). **No seeding was needed for projects or tasks; switching the company
> switcher revealed all of it.** The one thing that genuinely needed seeding was a lost lead with a
> current-month closing date — see the `lost` evidence.

## §0. Why this commit exists

`PortalView` must be `React.memo`'d and needs `projectsWithTasks` as a prop. That value sat on a
fully un-memoized chain — every link a bare `.map()`/`.filter()`, i.e. **a new array reference on
every App render**:

```
odooData ─┬─> coProjects  (:675)  ─────────────────────────┐
          └─> coTasks     (:676) ─> editedOdooTasks (:2151) ┼─> scopedOdooTasks   (:2156)
                                                            └─> scopedOdooProjects (:2157)
                                                                 └─> projectsWithTasks (:2163)
```

Passing an unstable array to a memoized view is **memo theatre** (Rule 3, the Auditor's first check):
the shallow compare never matches, so the view re-renders on every unrelated App render and any §6
measurement fails honestly.

**Why it surfaced only now:** all five shipped views take stable props — `coOpportunities` (memoized
by the pilot), `useState` values, `odooData` slices, primitives. Portal is the first view needing a
**derived cross-view** value. Tellingly, the pilot memoized `coOpportunities` at `:679` and left its
siblings `coProjects`/`coTasks` un-memoized **one line away** — it memoized exactly what it needed.
This is the "Rule 5 cascade via `editedOdooTasks`" the mid-tier map predicted for `closingMatrix`,
arriving early via portal.

**Blast radius:** `projectsWithTasks` has **~29** references across dashboard/projects/insights/
closings/email/portal; `editedOdooTasks` 12; `scopedOdooTasks` 10; `coProjects` 4; `coTasks` 2.

## §1. The change

Six `useMemo`s, in dependency order. `useMemo` count in App: **5 → 11**.

| atom | deps |
|---|---|
| `coProjects` | `[odooData, currentCompany]` |
| `coTasks` | `[odooData, currentCompany]` |
| `editedOdooTasks` | `[coTasks, taskEdits]` |
| `scopedOdooTasks` | `[editedOdooTasks, isEmployeeDashboard, currentOdooUserId]` |
| `scopedOdooProjects` | `[isEmployeeDashboard, coProjects, currentOdooUserId, scopedOdooTasks]` |
| `projectsWithTasks` | `[scopedOdooProjects, isEmployeeDashboard, scopedOdooTasks, editedOdooTasks]` |

## §2. Logic unchanged — proven mechanically, not by eye

`scratchpad/memo-puremove.mjs` extracts each `const X = …` statement from `HEAD` and from the working
tree, strips the `useMemo(() => …, [deps])` wrapper off the new one, normalizes whitespace/comments/
outer parens, and compares:

```
  coProjects           logic IDENTICAL   memo: no  -> yes
  coTasks              logic IDENTICAL   memo: no  -> yes
  coOpportunities      logic IDENTICAL   memo: yes -> yes
  editedOdooTasks      logic IDENTICAL   memo: no  -> yes
  scopedOdooTasks      logic IDENTICAL   memo: no  -> yes
  scopedOdooProjects   logic IDENTICAL   memo: no  -> yes
  projectsWithTasks    logic IDENTICAL   memo: no  -> yes

*** ALL DERIVATION LOGIC IDENTICAL — wrapper-only change ***
```

## §3. Hook legality — checked BEFORE writing the hooks

Adding a hook below a conditional return changes the hook order when the condition flips and unmounts
the tree. **That is exactly what blanked the app at `32aabe5`**, so this was verified first, not last:

```
if (loading) early return at line: 2532
ok: useMemo at 685, 689, 693, 708, 906, 1380, 1404, 2179, 2189, 2193, 2202
```

All 11 are above 2532. App's only early return is `if (loading)` (the matches at :73-178 are in other
functions, above App at :187).

## §4. Dep correctness — the part that ships stale data if wrong

There is **no eslint in this project**, so `react-hooks/exhaustive-deps` cannot check this. Wrote
`scratchpad/memo-deps-check.mjs` instead: collect every identifier in each memo body, subtract
locals/params/globals/property-accesses, and require the remainder ⊆ deps.

It flagged five memos. **Every flag resolves**, and the two that mattered are worth stating:

| flagged | verdict |
|---|---|
| `projects`, `opportunities` | **false positive** — string keys in `odooData["projects"]`, not identifiers |
| `done`, `closed`, `complete` | **false positive** — alternates inside the regex `/done\|closed\|complete/i` |
| **`inCompany`** | **real free variable.** A helper recreated each render; its behavior closes over **`currentCompany` only**, which **is** a dep → transitive closure covered. |
| **`taskAssignedToCurrentUser`** | **real free variable.** Closes over **`isEmployeeDashboard` + `currentOdooUserId`** — **both are deps** → covered. |

Omitting those two function *identities* from the deps is deliberate and load-bearing: they are new
references every render, so including them would defeat the memo entirely. What must be covered is
their **closure**, and it is. (`coOpportunities` has carried this exact shape since the pilot and was
PASSed.)

**Writers replace, never mutate** — the other way a memo goes stale:
- the sole `setTaskEdits` writer (`:1998`) builds `const next = { ...current, [taskId]: {…} }` → new ref;
- every `setOdooData` writer spreads into a new object with a new `tasks` array (`:489, :600, :1258, :1515, :1537`).

An in-place mutation would keep the same reference, the memo would not recompute, and the edit would
silently vanish. It doesn't happen here.

## §5. Data freshness — PROVEN, two-way, on real data

The bar: *a wrong dep does not cause an extra render — it silently serves stale data, which no
render-count check can see.* So the test must be able to **fail**.

**Setup.** Company **KOZMAN & CO** (where the data lives). Target **hani — VAT Return** (project 64,
19 tasks, `doneTasks: 0` → **0%**).

**The probe, and its trap.** `doneTasks` (`App.jsx:2179`) counts
`["1_done","1_canceled"].includes(task.state) || /done|closed|complete/i.test(task.stage)`. A
TaskPanel stage edit changes `task.stage`, **not** `task.state` — so the chosen stage's *name* must
match that regex or nothing moves and a good build looks broken. Of the 12 stage options, exactly
**one** qualifies: **"Done"**. (Note "Cancelled" does **not** match the regex.)

`saveTaskEdit` (`:1992`) writes `taskEdits` + localStorage **only** — no Odoo write. Confirmed after
the edit: task 1570's `stageInOdoo` was still `"Data & Documents Collection"`.

### Forward: edit → every derived value moves

Task 1570 (`📎 Collect Sales e-invoices`), stage `Data & Documents Collection` → **`Done`**:

| consumer | before | after |
|---|---|---|
| projects — service detail | **0%** | **5%** (= `round(1/19*100)`) |
| projects — All-clients card | `0/19 tasks · 0%` | **`1/19 tasks · 5%`** |

Then task 1569 (`💬 Send requirements to the client by email`, deadline 2026-07-15 — the overdue one)
→ **`Done`**, which exercises a **different** consumer (the overdue derivation via
`isActiveOdooTask`):

| consumer | before | after |
|---|---|---|
| projects — hani card overdue badge | `1 overdue` | **badge gone (0)** |
| **insights — Overdue counter** | **20** | **19** |

### Backward: revert → every value returns

Both tasks set back to `Data & Documents Collection`:

```
insights Overdue        19 -> 20      ✓ back to baseline
hani card               "1 overdue | 0/19 tasks | 0%"   ✓ back to baseline
kozman-task-edits       removed entirely — it contained ONLY my two entries,
                        so the client state is exactly as I found it
```

**Why this is sufficient — and where it stops.** `projectsWithTasks` is **one** memoized value; every
consumer reads the same array, and no consumer holds its own copy (nothing is passed to a `React.memo`
view yet — portal is not extracted). So freshness is a property of the value, not of each view:
proving it recomputed proves it for all consumers. What the walk adds is confirmation that the value
actually **reaches** the rendered output, and that is shown at **three independent derived values
across two views**, in **both directions**.

**Consumers that CANNOT be asserted on — stated rather than padded:**
- **dashboard** — the tiles *visible in this session* read `6 Projects` / `8 CRM Deals`, which count
  **projects and leads** and are invariant to a task's stage. They cannot discriminate, so citing them
  would be theatre. **Correction (post-hoc consumer audit):** this is narrower than I first wrote.
  The dashboard *does* have discriminating tiles — `Completed Tasks` (`:3120`, over
  `projectsWithTasks.flatMap(p => p.tasks)`) would move **0 → 1**, and `Active Tasks` (`:3117`, via
  `scopedOdooTasks`) **114 → 113**. They were simply not among the enabled cards in my session — the
  card set is user state in `kz-dash-cards` (`:809`). So the right statement is *"the tiles I could
  see cannot discriminate"*, not *"the dashboard cannot"*. Those two would in fact make a useful
  **diagnostic pair**: both move → chain fresh; only `Completed` moves → `scopedOdooTasks` stale; only
  `Active` moves → `projectsWithTasks` stale.
- **closings** — `0/2 months closed`, `2 engagements`: invariant to a stage flip.
- **email** — does not read this chain.
- **portal** — client-role-gated and not yet extracted; covered by portal's own §5.

> **Two probe traps found by the consumer audit, recorded because both would have produced a
> confident wrong answer:**
> 1. **The TaskPanel's own Stage readout is not evidence.** `selectedTaskDetails` (`:2393`) is
>    `{ ...selectedTask, ...(taskEdits[id] || {}) }` — it re-applies `taskEdits` directly and
>    **bypasses every memo under test**. It shows "Done" instantly even if the whole chain is stale.
>    It proves the write landed, nothing more. (This test asserted on the **progress %**, downstream
>    of the memos — which is why it holds.)
> 2. **"Cancelled" would have been a poisoned probe.** `isActiveOdooTask` (`:2217`) matches
>    `/done|closed|complete|cancel/` but `doneTasks` (`:2205`) matches only
>    `/done|closed|complete/` — no `cancel`. Picking "Cancelled" would freeze the progress tiles
>    while the overdue counter moved: a **real pre-existing regex asymmetry** that reads exactly like
>    a stale memo. "Done" is the only stage name that satisfies both. ("Closure" does not match
>    `/closed/`; "Completion" does not match `/complete/`.)

**Regression:** all eight consumer views still render — `dashboard ✓ crm ✓ lost ✓ activity ✓
contacts ✓ projects ✓ closings ✓ insights ✓`. `build ✓`. HEALTHY fingerprint
`{shellLoaded: true, title: "Kozman Dashboard", rootChildren: 1}`.

**Had a dep been wrong** — e.g. `taskEdits` omitted from `editedOdooTasks` — the progress would have
stayed `0%` and the overdue counter `20`. The test can fail. That is the whole point.
