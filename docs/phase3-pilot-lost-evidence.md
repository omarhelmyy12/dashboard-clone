# Builder Evidence Package — `lost` (Phase 3 pilot)

## 0. Identity

- **View:** `lost`
- **Branch / worktree:** `refactor/split-app-jsx` in `.claude/worktrees/refactor-rebase`
- **Commits under review:** `32aabe5` ("Extract lost view into LostView (Phase 3 pilot)") +
  `395c397` ("Fix Rules-of-Hooks crash in the lost pilot wiring"). **Verify at branch tip
  `395c397`** — `32aabe5` alone renders a blank screen after auth (see §7). Fixed forward, not
  amended.
- **New files:** `src/components/views/LostView.jsx`, `src/context/ActionsContext.js`
- **Served tree:** verified on a **worktree-served** Vite dev server (`:5175`, serving
  `.claude/worktrees/refactor-rebase` at `395c397`, API proxied to `:5000`). NOT the `:5174`
  top-level checkout (`chore/dead-code-cleanup`) — that would be the wrong tree. Proof the served
  frontend is the worktree: `curl :5175/src/components/views/LostView.jsx` returns the module (it
  exists only in this worktree). Signed in as the admin account; §5/§6 exercised live.

---

## 1. Pure-move proof — PASS

**Claim:** the logic now in `LostView.jsx` is byte-identical to the block removed from `App.jsx`
aside from wiring (component signature, `React.memo`, the `opportunities` prop aliased to
`coOpportunities`, `lostSearch` local state, `reopenLostLead`/`crmTagFor` via `useActions`, the
`Search`/`useActions` imports).

Reproduce:
```
git show 73df15d:src/App.jsx | sed -n '5472,5561p' > /tmp/orig.txt
awk '/const allLostLeads = coOpportunities/{f=1} f{print} /^    <\/section>/{if(f)exit}' \
    src/components/views/LostView.jsx > /tmp/new.txt
diff -w /tmp/orig.txt /tmp/new.txt        # → EMPTY (both 90 lines)
```
Result: **empty diff.** The only differences are indentation (the block de-nested from a 10-space
IIFE to a component body) — no token of logic changed. The one added non-body line inside the
component is the wiring alias `const coOpportunities = opportunities;`, named here explicitly.

Named non-move change (justified, required by the architecture, NOT in the diff above):
`App.jsx:647` `coOpportunities` is now wrapped in `useMemo(..., [odooData, currentCompany])`. This
is Rule 5 (a memoized slice must be referentially stable or `React.memo` can't bail). The wrapped
expression is byte-identical to the original one-liner; only the `useMemo(() => …, deps)` envelope
was added.

---

## 2. Zero-dangling-reference proof — PASS

```
grep -rn "lostSearch\|setLostSearch" src/
#   src/App.jsx:700  → comment only ("moved into LostView")
#   src/components/views/LostView.jsx: 17, 21, 55  → the real refs, now local to the view
grep -rn "renderLostView\|lostViewState" src/      # → 0 (legacy names never existed / not introduced)
grep -rn "<LostView\|import LostView" src/
#   src/App.jsx:51   import
#   src/App.jsx:5494 mount: {activePage === "lost" && <LostView opportunities={coOpportunities} />}
grep -rn "reopenLostLead" src/
#   App.jsx:1703 def (stays — closes over odooData/loadOdooData/setLiveMessage)
#   App.jsx:658, 662 exposed on the actions bag
#   LostView.jsx:16, 85 consumed via useActions()  → reachable, not orphaned
```
Nothing points at the old location; the one App-level `lostSearch` occurrence is an explanatory
comment, not a live reference.

---

## 3. Completeness proof — PASS

| Symbol | Kind | Only `lost` uses it? | Now lives in | Evidence |
|---|---|---|---|---|
| `lostSearch` | local state | yes | LostView (`useState`) | grep §2: refs only in LostView |
| `exportLostCsv` | helper | yes | LostView | defined inside the moved body |
| `fmtLE` | helper | yes | LostView | local to the moved body (other `fmtLE`s are separate scopes) |
| `allLostLeads`,`lostLeads`,`totalRevenue`,`thisMonth`,`avg`,`byReason`,`reasonRows` | derived | yes | LostView | inline in the moved body |
| `reopenLostLead` | action | yes (caller) | **stays in App**, via ActionsContext | closes over App state (`odooData`, `loadOdooData`, `setLiveMessage`) — can't move; exposed as an action |
| `crmTagFor` | lookup | **no (shared)** | **stays in App**, via ActionsContext | also called by the crm view — `grep -rn crmTagFor src/` → App.jsx:4838,4848,4955,5153 |
| `coOpportunities` | derived slice | no (shared) | **stays in App** (memoized), passed as prop | 40+ callers across dashboard/crm/activity/insights |

No helper or state used *only* by `lost` was left behind in `App.jsx`. The three that stayed are
genuinely App-coupled or shared, and reach the view through the two contexts / a prop.

---

## 4. Context-wiring proof — PASS

- **State consumed:** `opportunities` (the memoized `coOpportunities` slice) — delivered as a
  **prop**, not via context. Plus the view's own local `lostSearch`.
- **Actions consumed:** `reopenLostLead`, `crmTagFor` — from `useActions()`.
- **Each resolves (no silent `undefined`):**
  - `useActions()` **throws** if no `ActionsContext.Provider` is above it (see `ActionsContext.js`),
    so a wiring miss is a loud error, not a tolerated `undefined`. The provider wraps the whole
    tree (`App.jsx:2419` open, `:6836` close).
  - The actions bag literally contains both keys (`App.jsx:658/662/663`), each a stable wrapper
    over the live closure.
  - `opportunities` is always an array (`coOpportunities` is `odooData.opportunities` filtered;
    `odooData` initialises to arrays), so `.filter` never hits `undefined`.
- **Memo check (critical):** `LostView` consumes exactly `{ opportunities }` as a prop and
  `{ reopenLostLead, crmTagFor }` from the stable actions context — **not** a whole state-context
  object. So `React.memo(LostView)` can bail: unrelated App renders don't change these references.

---

## 5. Rendered-parity proof — PASS (with a data caveat)

Verified live on `:5175` (worktree @ `395c397`), signed in as admin, navigating CRM → **Lost
Clients**:
- Renders the full view: eyebrow "CRM", "Lost Clients" heading, "0 lost · LE 0 revenue lost", the
  four stat tiles (Total Lost / Revenue Lost / This Month / Avg Deal, all showing 0 / LE 0), the
  search box, **Export CSV** (correctly disabled at 0 results), and the "No lost clients. 🎉" empty
  state — structurally identical to the pre-extraction block.
- **Search interaction works:** typed "acme" → the controlled input (now `LostView`'s local
  `lostSearch`) updated and the filter re-ran. Screenshot captured.
- **Console clean:** a fresh tab on `395c397` reports **zero** errors (`onlyErrors` → "No console
  logs"). The theme toggle to light mode rendered `LostView` correctly in light theme.

**Caveat (honest):** the test Odoo currently has **0 lost leads**, so only the empty-data path is
exercised. The populated path (the lost table rows, per-row **Reopen**, the loss-reason bars) is
**not** runtime-verified — but it is byte-identical to the original (§1 `diff -w` empty), so it is
parity by construction. To fully close it, seed one `lost`-stage opportunity and confirm the table
+ Reopen + reason bars render and behave as before.

---

## 6. Re-render proof (pilot — the whole point) — PASS

**Claim:** changing App state that `LostView` does not consume does NOT re-render `LostView`.

Instruments (temporary, since removed — re-add to reproduce): `console.count("§6 App render")` at
the top of `App`, `console.count("§6 LostView render")` at the top of `LostView`. Measured live on
`:5175` @ `395c397`, on the Lost view. Counts are `console.count` totals; StrictMode double-invokes
render in dev, so each logical render advances a counter by 2 — read **deltas**.

| Step | App counter | LostView counter | Reading |
|---|---|---|---|
| Mounted on Lost (baseline) | 88 | **2** | LostView rendered once (×2 StrictMode) |
| **Toggle theme** (unrelated App state) | 88 → **94** (+6) | **2 → 2 (+0)** | App re-rendered; **LostView bailed** |
| Background 60s-timer churn, no interaction | 94 → **102+** | **2 (+0)** | LostView ignores all App churn |
| **Type "acme" in Lost's search** (its own state) | (background only) | **2 → 4 (+2)** | LostView re-renders on its own state |

**Result:** across App going from ~60 to 102+ renders (mount cascade + theme toggle + background
timer churn), `LostView` rendered **exactly once** (its mount) and advanced **only** when its own
`lostSearch` changed. `React.memo` bails because `opportunities` (App-memoized, deps
`[odooData, currentCompany]`) and `actions` (stable, `useMemo []`) are referentially unchanged on
every unrelated App render. This is the two-context architecture certified on a live view.

Note: App re-renders continuously from pre-existing 60s timers (sync clock, notifications poll) —
which is exactly the churn the refactor exists to contain. `LostView`, extracted, is now immune to
it. (The `App`-doesn't-re-render-on-Lost-typing half of the control is obscured by that background
churn, so it is not asserted here; the `LostView` signal is clean and decisive.)

---

## 7. Runtime defect found in verification, and fixed (`395c397`)

The first pilot commit `32aabe5` **rendered a blank screen after sign-in** (liquid-glass background,
no nav/content). Root cause, from the browser console: `React has detected a change in the order of
Hooks called by App` — the `ActionsContext` actions bag (`useRef` + `useMemo`) had been placed
**below** App's `if (loading) return <boot/>` early return. While `loading` was true the boot screen
returned before those hooks ran; once `loading` flipped to false, App called two extra hooks →
hook-count mismatch → React unmounted the tree.

- **Why the build missed it:** `vite build` compiles; Rules of Hooks is enforced at *render*. This
  is precisely the "green build ≠ working app" failure mode — and precisely why the pilot's runtime
  verification is mandatory, not optional.
- **Fix (`395c397`, fix-forward, not an amend):** hoist the actions bag above the `if (loading)`
  return (beside the `coOpportunities` memo). `reopenLostLead`/`crmTagFor` are hoisted function
  declarations, so referencing them earlier is safe. `git diff 32aabe5 395c397 -- src/App.jsx` is a
  pure relocation (15 ins / 14 del).
- **Post-fix:** app renders after auth, console clean (§5), re-render proof holds (§6).

This is the pilot doing its job: it shook out a wiring bug in the two-context scaffold before any of
the other 12 views were built on it. The bug was in App-level wiring, not in `LostView` or the
extraction itself.

---

## Self-certification

- [x] §1–§4 filled with reproducible evidence (commands + outputs above), independently re-runnable.
- [x] Every grep/command pasted was actually run; outputs are real.
- [x] Served tree confirmed to be the worktree @ `395c397` (§0), not the `:5174` main checkout.
- [x] Nothing changed beyond wiring (§1); the one non-move change (coOpportunities `useMemo`) is
      named and justified. The §7 fix is a pure relocation.
- [x] No `lost`-only symbol left behind in `App.jsx` (§3).
- [x] The view consumes specific slices, not a container object (§4).
- [x] §5 rendered parity verified in the served tree (empty-data path; populated path is parity by
      construction — caveat stated, not hidden).
- [x] §6 re-render proof demonstrated live on the mounted view (render-count deltas).
- [x] A runtime defect was found in verification and fixed forward; disclosed in §7, not buried.
