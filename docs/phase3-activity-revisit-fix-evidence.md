# Phase 3 — `activity` revisit fix: evidence package

Fixes four of the twelve confirmed regressions (task #23) shipped by `4b0b67d` (view #2 `activity`),
which the Auditor PASSed under the pre-correction §4. Not a new extraction — a targeted fix.

## §0. The defects

`4b0b67d` moved all 7 activity-* atoms + `loadActivities`/`submitActivity`/`deleteActivity` + the load
effect into `ActivityView`, on the old rule's grounds that only that view reads them. App never
unmounts; `ActivityView` is `{activePage === "activity" && …}` and does. Four consequences:

1. **Client deselected** — `activityClientId` reset to `null`.
2. **Journal gone and NOT re-fetched.** The loader is keyed `[activityClientId]`; on remount the dep
   was back to `null`, so `if (activityClientId)` short-circuited and the effect **never re-fired**.
   You landed on "Select a client to view their activity log" and had to re-pick.
3. **Modal draft destroyed** — the typed note, follow-up date, and the attached `File` object that
   `submitActivity` reads.
4. **Escape double-close** (not a persistence bug): the relocated Escape was a `document` listener,
   which fires **ahead of** App's `window` chain and lets the event keep bubbling — so with the
   notification dropdown open, one Escape closed **both**, where App's chain closes only the first
   match.

## §1. The fix — corrected §4 applied

Six atoms return to App's body as **value+setter props**: `activityClientId`, `activities`,
`activitiesLoading`, `activityTypeFilter`, `activitySearch`, `activityModal`. The three handlers and
the load effect return with them, because **a handler cannot own state it writes across a props
boundary** — App cannot call a setter for a `useState` declared inside the view (the `svcBusy`
lesson). `submitActivity`/`deleteActivity` are reached via the stable **ActionsContext**.
`currentUserOdooId` is no longer a prop: `submitActivity` is App-side again and reads
`currentUser.odooId` directly, exactly as before `4b0b67d`.

**`activityClientSearch` stays view-local** — the one atom that genuinely satisfies both criteria. It
is **setter-dead** (`setActivityClientSearch` has zero call sites repo-wide), so it is frozen at `""`
and resetting `""` → `""` is unobservable. Documented in place; its removal is a **separate cleanup
commit** (it would also mean deleting the always-true filter it feeds — a behaviour-adjacent edit).

**The Escape branch is back in App's chain at its exact original position** — after `inviteModal`,
before `crmLostModal` — verified byte-identical against `41d8f60`'s chain and dep array. The view
registers **no** keydown listener, so the double-close is gone *by construction*, not by documentation.

## §2. Measured — on the worktree-served `:5175` tree, signed in as admin, **populated path**

The test Odoo now returns 6 CRM clients (benchmark, CogneraxAI, hani, Kozman & Co., Nexora, Nile
trading). Selected **Nexora** → **5 journal rows**. This is a real populated path, not
parity-by-construction.

### Revisit (select client → nav to Lost Clients → back)

| | before (`ff12ec9`) | after |
|---|---|---|
| selected client | **deselected** | **Nexora** ✓ |
| journal rows | **0 — empty state** | **5 → 5** ✓ |
| "Select a client…" empty state | **shown** | not shown ✓ |
| re-fetches during revisit | n/a (never re-fired) | **0** ✓ |

```
VERDICT: { clientSurvived: true, journalSurvived: true, noEmptyState: true, noRefetchNeeded: true }
```

`refetchesDuringRevisit: 0` is the strongest form of the proof: the journal is restored **instantly
from App state, not re-fetched** — which is precisely the pre-extraction behaviour (App never
unmounted, the dep never changed, the effect never re-fired). A fix that merely re-fetched would show
a loading flash and would still be a regression (the `contacts` lesson).

### Modal draft

```
A_typed:              "draft note that must survive"
A_draftAfterRevisit:  "draft note that must survive"     draftSurvived: true
```

### Escape chain

```
B: modal open -> Escape -> closed                                   escClosed: true

C (the double-close fix), modal + notification dropdown BOTH open:
   bothOpen:       { modal: true,  notif: true  }
   after ONE Esc:  { modal: true,  notif: false }   <- only the FIRST match closed
   after 2nd Esc:  { modal: false, notif: false }
   VERDICT_onlyFirstMatchClosed: true
```

App's chain checks `notifOpen` **before** `activityModal`, so baseline closes only the dropdown and
leaves the modal — reproduced exactly. Pre-fix, the view's `document` listener would have closed both.

> **A measurement trap I hit, recorded so the Auditor doesn't repeat it.** My first run of test C
> reported `bothOpen: { modal: true, notif: false }` and a failing verdict. That was **a broken
> detector, not a finding**: the dropdown's class is `.notif-dropdown`, and my selector only looked
> for `.notif-pop`. The bell *had* opened. A test that cannot observe the state it is asserting on
> produces a verdict that means nothing — in this case it would have reported a *false failure*, but
> the same blindness elsewhere yields a **false pass**. The script above now aborts with
> `"could not create the coexistence — verdict would be meaningless"` unless it first confirms both
> overlays are genuinely open. (The `org` §5.4 measurement used a selector that already included
> `.notif-dropdown`, so that result stands.)

## §3. §6 — no re-render cost

Instrumented, measured, removed (verified clean by grep; rebuilt).

| action | App Δ | ActivityView Δ | verdict |
|---|---|---|---|
| theme toggle ×2 (unrelated App state) | **+4** | **0** | `React.memo` **bails** ✓ |

Ten props, zero re-renders: `activities` is a `useState` array (stable identity unless it changes),
the setters are referentially stable, the rest are primitives, and `opportunities` is App's memoized
`coOpportunities` slice.

## §4. Build + render

`npx vite build` ✓. Verified live — app renders, Activity Log mounts, picker lists 6 clients, journal
loads 5 rows, CSV/PDF/Add Entry render, zero console errors.

> **Infrastructure note:** mid-session the `:5175` vite server died (`[vite] server connection lost`),
> which presents as a **blank page with an empty `<body>`** — indistinguishable at a glance from the
> Rules-of-Hooks blank screen of `32aabe5`. It was not a code fault: the API on `:5000` was still up,
> and restarting vite restored the app with the session intact. Before diagnosing a blank page as a
> code bug, check that the dev server is still listening.

## §5. Remaining in task #23

- **`contacts`** — `selectedCompanyKey` (silently selects the **wrong** company via `|| gFiltered[0]`)
  and **`addContact`** (now confirmed: the "overlay covers the nav" premise that cleared it is void —
  no focus trap exists, so Tab → Enter navigates with the modal open).
- **`lost`** — `lostSearch`, which also snaps all four KPI tiles back to unfiltered.
