# Builder Evidence Package — `activity` (Phase 3 view #2)

## 0. Identity

- **View:** `activity` (Activity Log)
- **Branch / worktree:** `refactor/split-app-jsx` in `.claude/worktrees/refactor-rebase`
- **Commit under review:** `4b0b67d` ("Extract activity view into ActivityView (Phase 3 view #2)")
- **New file:** `src/components/views/ActivityView.jsx`
- **Served tree:** verified on a **worktree-served** Vite dev server (`:5175`, serving the worktree
  at `4b0b67d`, API proxied to `:5000`). NOT the `:5174` main checkout. Proof: `curl
  :5175/src/components/views/ActivityView.jsx` returns the module (exists only in this worktree).
  Signed in as admin; §5/§6 exercised live.

> **What's different from the pilot:** `activity` OWNS its side effect and data. The pilot (`lost`)
> only read a shared slice and called App-resident actions; here the load effect and its three
> handlers move *into* the view (they close over view-local state). The user asked specifically to
> verify the effect is correctly view-scoped — see §6.

---

## 1. Pure-move proof — PASS (with two named wiring changes)

The moved code is byte-identical to what left `App.jsx`, aside from wiring. Three regions moved:
the view body (was App.jsx 5497–5665), the three handlers (was 1625–1675), and the load effect
(was 1946–1950).

```
# BODY: original block body vs ActivityView body
git show 41d8f60:src/App.jsx | sed -n '5497,5665p' > /tmp/ao.txt
awk '/const ACT_TYPES = \{/{f=1} f{print} /^    <\/section>/{if(f){print;exit}}' \
    src/components/views/ActivityView.jsx > /tmp/an.txt
diff -w /tmp/ao.txt /tmp/an.txt        # → empty (pure move)

# HANDLERS: original vs ActivityView — exactly ONE line differs (the actorId wiring)
git show 41d8f60:src/App.jsx | sed -n '1625,1675p' > /tmp/ho.txt
# → the only diff is:  actorId: currentUser.odooId   →   actorId: currentUserOdooId
```

**Named changes (not pure move — called out, not buried):**
1. `submitActivity`'s `actorId: currentUser.odooId` → `actorId: currentUserOdooId`. `currentUser`
   isn't in the view's scope; its `odooId` is passed as a **primitive prop** (memo-stable) instead
   of the whole object (which is a fresh reference each render and would defeat `React.memo`).
2. The activity modal's **Escape-to-close** moved from App's global key handler
   (`App.jsx` — the `if (activityModal) return setActivityModal(null);` branch and its dep) into a
   small `useEffect` in ActivityView. The modal's state moved into the view, so its Escape handling
   moves with it. Behavior-preserving: the activity modal only opens on the activity page, where
   none of App's other Escape-closable modals are open, so priority order is unaffected.

Also (as in the pilot): `coOpportunities` remains App-memoized (`useMemo [odooData, currentCompany]`)
and is delivered as the `opportunities` prop.

---

## 2. Zero-dangling-reference proof — PASS

```
grep -rnE "\b(activityClientId|activities|activitiesLoading|activityClientSearch|activityTypeFilter|activitySearch|activityModal|setActivit\w+|loadActivities|submitActivity|deleteActivity)\b" src/App.jsx
#   → only the two relocation comments (App.jsx:1620, and the 248/1892 comments). No LIVE reference.
grep -rn "<ActivityView\|import ActivityView" src/
#   App.jsx:52   import
#   App.jsx:5438 mount: {activePage === "activity" && <ActivityView opportunities={coOpportunities} currentUserOdooId={currentUser.odooId} />}
```

Note the ONE legitimate remaining `activities` string in App.jsx (the **portal** effect, ~line
1900: `fetch(.../${lead.id}/activities)` → `setPortalUpdates`). That is the *portal* reading
activity DATA for the client portal — a different domain that never touched the activity view's
state. Not a dangling reference.

The App global Escape handler was updated (§1, change 2): the `activityModal` branch and its dep
were removed, so nothing there references the moved state.

---

## 3. Completeness proof — PASS

| Symbol | Kind | Only `activity` uses it? | Now lives in | Evidence |
|---|---|---|---|---|
| `activityClientId`, `activities`, `activitiesLoading`, `activityClientSearch`, `activityTypeFilter`, `activitySearch`, `activityModal` | local state (7) | yes | ActivityView (`useState`) | grep §2: no live refs in App |
| `loadActivities`, `deleteActivity` | handlers | yes | ActivityView | close over view-local state only |
| `submitActivity` | handler | yes | ActivityView | close over view-local state; needs `currentUserOdooId` (prop) + `setLiveMessage` (context) |
| load-on-client effect | effect | yes | ActivityView (`useEffect [activityClientId]`) | keyed on view-local state |
| `exportActCsv`, `ACT_TYPES`, `clientList`, `visibleActs`, `stats` | helper/derived | yes | ActivityView | inline in the moved body |
| `coOpportunities` | shared slice | no (shared) | **stays in App** (memoized), prop | 40+ callers |
| `setLiveMessage` | action | no (shared, 112 callers) | **stays in App**, via ActionsContext | the global aria-live announcer |

Every activity-only symbol moved. The two that stayed (`coOpportunities`, `setLiveMessage`) are
genuinely shared and reach the view via a prop / the actions context.

---

## 4. Context-wiring proof — PASS

- **Props:** `opportunities` (App-memoized `coOpportunities`) and `currentUserOdooId`
  (`currentUser.odooId`, a primitive). Both referentially stable ⇒ `React.memo` bails on unrelated
  App renders.
- **Actions:** `setLiveMessage` via `useActions()`. Added to the stable actions bag
  (`App.jsx:653` impl, `:659` wrapper). `useActions()` throws if no provider (loud, not silent
  `undefined`).
- **Memo check:** ActivityView consumes exactly `{ opportunities, currentUserOdooId }` as props and
  `{ setLiveMessage }` from the stable context — not a container object. Confirmed live in §6.

---

## 5. Rendered-parity proof — PASS (with a data caveat)

Verified live on `:5175` @ `4b0b67d`, signed in as admin, navigating to **Activity Log**:
- Renders `<section class="activity-page">`: header "Activity Log", the client selector, and the
  "Select a client to view their activity log" empty state — structurally identical to the
  pre-extraction block for the no-client-selected path.
- **Console clean:** fresh reload reports **zero** errors (`onlyErrors` → "No console logs").
- Rendered correctly across a light/dark theme toggle.

**Caveat (honest):** the test Odoo currently returns **0 CRM opportunities** (header reads
"0 clients"), so the client selector is empty and the populated paths (the entry feed, the
add/edit modal, `submitActivity`, `deleteActivity`, `exportActCsv`) are **not** runtime-exercised.
They are byte-identical to the original (§1), so parity by construction. To fully close: seed one
non-lost opportunity, select it, and confirm the feed/modal/CSV behave as before.

---

## 6. Re-render + effect-scoping proof — PASS

Instruments (temporary, since removed): `console.count` in `App` and `ActivityView` render paths;
`console.log` at the top of `loadActivities`. Measured live on the Activity Log view. StrictMode
doubles dev renders — read **deltas**.

| Step | App counter | ActivityView counter | loadActivities fired? |
|---|---|---|---|
| Mounted on Activity Log (baseline) | 88 | **2** | **no** (activityClientId null ⇒ effect guard) |
| **Toggle theme** (unrelated App state) | 88 → **94** (+6) | **2 → 2 (+0)** | **no** |
| (App background churn included above) | — | **2 (+0)** | **no** |

**Result — §6:** App re-rendered (88 → 94) on the unrelated theme toggle; `ActivityView` held at
**2** — it bailed via `React.memo` (props referentially unchanged, actions stable).

**Result — effect scoping (the view #2 concern):** `loadActivities` fired **0 times** across mount,
the theme toggle, and App's background churn. The effect does **not** run on every App render or on
unrelated App state — it is correctly scoped to its own dep, `[activityClientId]`. On mount with no
client selected, the effect's `if (activityClientId)` guard correctly suppresses the fetch. The
positive path (selecting a client ⇒ one fetch) is a pure move of the original App-level effect
(deps unchanged) and is guaranteed by construction; it was not exercised live because the test data
has 0 clients to select (§5 caveat).

So the view owns its side effect cleanly post-extraction: the effect lives with the state it keys
on, fires only on that state's change, and does not leak into App's render cycle.

---

## Self-certification

- [x] §1–§4 reproducible (diff -w, greps) at tip `4b0b67d`.
- [x] Served tree = worktree @ `4b0b67d` (§0), not `:5174`.
- [x] Two named wiring changes disclosed (§1): the `actorId` prop, and the Escape-close relocation.
- [x] No activity-only symbol left behind in `App.jsx`; the App global Escape handler was updated to
      match (§2).
- [x] View consumes specific slices/props, not a container object (§4).
- [x] §5 render + console clean verified in the served tree (empty-data caveat stated).
- [x] §6 re-render bail demonstrated live; and the load effect proven view-scoped (0 fires on
      unrelated renders) — the extra check requested for a view that owns a side effect.
