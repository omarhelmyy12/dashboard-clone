# Phase 3 — `lost` revisit fix: evidence package

Fixes the last of the twelve confirmed regressions (task #23), shipped by the pilot `32aabe5`.

> **✅ UPDATE — the KPI gap is now CLOSED on real data. All four tiles discriminate. See §3.**
>
> **⚠️ Correction: my earlier claim that "the test Odoo has zero lost leads" was WRONG.** It had two
> all along (`Auditor Seed Alpha` 50k, `Auditor Seed Beta` 30k) — both under company **KOZMAN & CO
> (id 1)** while the session sat on **Benchmark Consultancy (id 2)**, so `inCompany` (`App.jsx:674`)
> filtered them out and the view truthfully showed `0 lost`. I read the **UI** and asserted a fact
> about the **database** without checking the company filter in between. Same error class as the
> `.notif-pop` selector that never matched and the `localhost` probe that hit a different stack than
> the browser: **asserting on a proxy instead of the thing itself.**

## §0. The defect — the canonical example

The pilot moved `lostSearch` into `LostView` and wrote the reasoning down in two places:

- `App.jsx`: *"lostSearch moved into LostView (Phase 3 pilot) — it was App-level but used only by the
  lost view."*
- `LostView.jsx`: *"`lostSearch` is now this view's own local state (it was App-level, used only
  here)."*

Both statements are **true**. The inference is **wrong**, and this is the example §4 cites. "Used only
here" describes **who reads** the atom; the move changed **how long it lives**. App never unmounts;
`LostView` is `{activePage === "lost" && …}` and does — so a query that survived navigation stopped
surviving it.

**It is not just a search box.** `lostSearch` feeds `lostLeads`, which feeds **all four KPI tiles**
(Total Lost / Revenue Lost / This Month / Avg Deal) *and* the loss-reasons breakdown. Losing it
silently reverted the entire page from the filtered figures to the unfiltered ones.

## §1. The fix

`lostSearch` returns to App's body as a **value+setter prop**. `LostView` now owns **no state**.
No handler moves: `reopenLostLead`/`crmTagFor` were already App-side via ActionsContext, and
`exportLostCsv` is a pure local function over derived values.

## §2. Measured — worktree-served `:5175`, admin

| | before | after |
|---|---|---|
| typed query after revisit | **emptied** | `"acme"` ✓ |

```
SEARCH_VERDICT: { searchSurvived: true }
awayUnmounted: true    (the view really did unmount — the test isn't vacuous)
```

### §6 — no re-render cost

| action | App Δ | LostView Δ | verdict |
|---|---|---|---|
| theme toggle ×2 (unrelated App state) | **+4** | **0** | `React.memo` **bails** ✓ |
| type in the search box (related) | — | **+2** | re-renders ✓ |

## §3. The KPI tiles — CLOSED. All four discriminate on real data.

On company **KOZMAN & CO**, three lost leads are visible. Filtering the search box must move the
tiles; if `lostSearch` were stale or the tiles were not derived from it, they would not.

| tile | unfiltered (3 leads) | filter `"Alpha"` | filter `"Gamma"` | discriminates |
|---|---|---|---|---|
| TOTAL LOST | **3** | 1 | 1 | ✓ |
| REVENUE LOST | **LE 100,000** | LE 50,000 | LE 20,000 | ✓ |
| **THIS MONTH** | **1** | **0** | **1** | ✓ |
| AVG DEAL | **LE 33,333** | LE 50,000 | LE 20,000 | ✓ |

**4/4.** The whole page moves with the search box, not just the table (rows 3 → 1).

### The one thing that genuinely needed seeding

`THIS MONTH` counts `String(o.closingDate).slice(0,7) === currentMonth`. The two Auditor seed leads
have an **empty closing date**, so that tile read `0` in *both* states and proved nothing — exactly as
predicted. Seeded one lead through the app's own endpoints to fix it:

```
POST /integrations/odoo/crm         -> "Freshness Seed Gamma", 20,000, closingDate 2026-07-20  (id 89)
POST /integrations/odoo/crm/:89/lost -> reason "Budget constraints"   {source: "Odoo", lost: true}
```

Created via the API the app itself uses (the server's own `rejectNonTestServerWrite` guard confirms
writes only reach the test instance), and reversible via this view's **Reopen** button. It is the only
Odoo record I added; projects/tasks/leads all existed already.

> Gotcha worth recording: after creating the lead the tiles did **not** move, because `odooData` had
> not reloaded — the record existed in Odoo but not in App state. Not a bug and not a stale memo; the
> app simply had not re-fetched. A reload picked it up. Distinguish "the data is not there" from "the
> app has not loaded it" before concluding anything.

### Revisit — the state fix, now measured on a filtered, non-trivial page

```
filter "Alpha" -> navigate away -> back:
  searchSurvived: true      tilesStillFiltered: true      zeroRefetches: true
```

The tiles come back **still filtered** (1 / LE 50,000 / 0 / LE 50,000), with **zero** re-fetches — so
the KPIs are restored from surviving App state, not re-derived from a reload. This is what the earlier
revision could only argue by construction.

## §4. Structural guarantee — task #23's real close-out

The failure mode cannot recur in any extracted view, because there is almost nothing left to reset:

```
useState( count per extracted view:
  ActivityView.jsx: 1     <- justified below
  AiView.jsx:       0
  ContactsView.jsx: 0
  LostView.jsx:     0
  OrgView.jsx:      0
```

The single remaining atom is `activityClientSearch` (`ActivityView.jsx:46`) — **setter-dead**
(`setActivityClientSearch` has zero call sites repo-wide), so it is frozen at `""` forever and
resetting `""` → `""` is provably unobservable. It is the one atom that genuinely satisfies both
criteria, documented in place; its removal is a separate cleanup commit.

> This is a stronger close-out than "we fixed twelve bugs": **an atom that lives in App cannot be
> destroyed by a view unmounting.** The bug class is closed by construction rather than by vigilance —
> which matters, because vigilance is what failed twelve times.

## §5. Task #23 — complete

| view | commit | fixed |
|---|---|---|
| `ai` | `fa7b7ad` | `messages` (chat thread destroyed), `chatInput`, `chatBusy` |
| `activity` | `438fb4c` | `activityClientId`, `activities` (+ never re-fetched), `activityModal`, `activitySearch`, `activityTypeFilter`, + the Escape double-close |
| `contacts` | `994de52` | `selectedCompanyKey` (silently wrong company), `contactSearch`, `addContact` |
| `lost` | this commit | `lostSearch` (+ its four KPI tiles, subject to §3) |
