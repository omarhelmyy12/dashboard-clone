# Phase 3 — `contacts` UI-state fix: evidence package

Fixes three of the twelve confirmed regressions (task #23) left in `ContactsView` by `a9bc7ec`. Not a
new extraction — a targeted fix. **This view has now been fixed twice for the same mistake**, which is
the most useful thing in this package.

## §0. The defects — and why one fix wasn't enough

`a9bc7ec` moved the whole contacts block in. The Auditor BLOCKed it for reloading the directory on
every revisit, and `0faf2ec` lifted the **DATA** (`clientContacts`/`contactsLoading`/`contactsError`)
back to App as props. That fix was correct — and incomplete.

`0faf2ec`'s own comment then read: *"Only the view's own UI state (search, selected company, add/edit
modal) lives here."* It treated "it's only UI state" as self-evidently safe. It isn't. The UI state is
just as user-visible on a revisit as the data was.

> **The first fix corrected the instance; it did not correct the reasoning.** The same wrong premise
> — usage locality implies lifetime locality — survived the BLOCK, sitting one level up, and shipped
> three more regressions in the very commit that fixed the first one. That is why §4 was corrected at
> the *rule* level (Rule 4) rather than atom-by-atom.

| atom | what the user saw on a revisit |
|---|---|
| `contactSearch` | the typed query emptied; the directory silently un-filtered |
| `selectedCompanyKey` **(!)** | reset to `null`, then **fell through the `\|\| gFiltered[0]` fallback** — so no empty state: it silently selected the **alphabetically-first** company and rendered its contacts as though you had picked them. **A wrong record, not a missing one.** |
| `addContact` | an open add/edit modal and everything typed into it were destroyed |

### `addContact`: cleared, then reversed — the premise was void

The `org` evidence originally cleared `addContact` as *"unreachable — the overlay covers the nav and
closes on click, so you can't navigate away with it open."* The §4 re-review **voids** that reasoning,
and the Auditor disproved it by measurement. `.modal-overlay` blocks the **mouse** only:

- **no focus trap, no `inert`, no `aria-modal` anywhere in the app** — measured below as `0`;
- the sidebar nav items are real `<button>`s **preceding** the modal in DOM order;
- so **Tab → Enter navigates with the modal wide open**.

I had used this same premise myself. It is now void check #4 in §4: **no modal in this app qualifies
as "unreachable while navigating."** Never argue unreachability from z-index again.

## §1. The fix

All three atoms return to App's body as **value+setter props**; `ContactsView` now owns **no state at
all**. `submitAddContact` returns to App with them — it closes over `addContact` **and** writes
`selectedCompanyKey` on success (to jump to the new contact's company) — and is reached via the stable
**ActionsContext**. Restored in the original declaration order (`loadClientContacts` before
`submitAddContact`, matching `9568395`).

`deleteContact` **stays in the view**: it touches no App-owned UI state (only `currentUserName`, plus
`setLiveMessage`/`loadClientContacts` via actions). The rule is "handlers follow the state they
write", not "handlers all move".

`addContact` is **not** in App's global Escape chain (verified against `9568395` — only the overlay
click and Cancel close it), so unlike `activityModal` there is no Escape branch to restore.

## §2. Measured — worktree-served `:5175`, admin, **populated path** (7 companies · 7 contacts)

### `selectedCompanyKey` — designed to catch the fallback hazard

**The test deliberately selects a NON-FIRST company.** The bug's failure mode is falling through to
`gFiltered[0]`, so selecting the first company ("benchmark", which *is* the default active row) would
make a broken build look **identical** to a fixed one. Picked **"Nile trading"**:

| | before | after |
|---|---|---|
| selection after revisit | fell through to **"benchmark"** (wrong company, silently) | **"Nile trading"** ✓ |
| directory re-fetches | — | **0** ✓ |

```
VERDICT: { selectionSurvived: true, didNotSilentlyPickFirst: true, noRefetch: true }
```

### `contactSearch`

```
before away:   search "nile", 2 rows shown
after revisit: search "nile", 2 rows shown
VERDICT: { searchSurvived: true, filterStillApplied: true }
```

### `addContact` — including a direct test of the voided premise

Rather than *cite* the reversal, the script **proves the nav is reachable with the modal open**:

```
modalOpened: true      typed: name "Karim Test Contact" (+ job-position field)
navReachableWhileModalOpen: {
  navButtonExists: true, isFocusable: true,
  focusTraps: 0,          // document.querySelectorAll('[aria-modal],[inert]').length
  focusLanded: true       // focus() ON THE NAV BUTTON succeeded WHILE the modal was open
}
-> navigate away (the keyboard user's path) -> back
modalAfterRevisit: true   draftAfterRevisit: name "Karim Test Contact" preserved
VERDICT: { modalSurvived: true, draftSurvived: true }
```

`focusLanded: true` with `focusTraps: 0` is the empirical disproof of "unreachable": focus moved to
the nav **while the modal was open**. No contact was created — the draft was never submitted.

## §3. §6 — no re-render cost

Instrumented, measured, removed (grep-verified clean; rebuilt).

| action | App Δ | ContactsView Δ | verdict |
|---|---|---|---|
| theme toggle ×2 (unrelated App state) | **+4** | **0** | `React.memo` **bails** ✓ |

Twelve props, zero re-renders.

## §4. Build, render, orphans

`npx vite build` ✓. Verified live: directory renders 7 companies / 7 contacts, search filters,
selection works, modal opens; zero console errors. Repo-wide grep: every
`contactSearch`/`selectedCompanyKey`/`addContact`/`submitAddContact` reference resolves through props
or ActionsContext — no orphans.

> **Infrastructure note (recurring).** The `:5175` vite dev server died twice mid-session, which
> presents as a **blank page with an empty `<body>` and the tab title falling back to
> "localhost:5175"** — visually identical to the Rules-of-Hooks blank screen of `32aabe5`. It is not a
> code fault: `:5000` stayed up both times and restarting vite restored the app with the session
> intact. It appears to follow running `vite build` against the same tree the dev server is watching.
> **Check `netstat` for a listener before diagnosing a blank page as a code bug.**

## §5. Task #23 status

Fixed: **`ai`** (`fa7b7ad`), **`activity`** ×4 + the Escape double-close (`438fb4c`), **`contacts`** ×3
(this commit). Remaining: **`lost`/`lostSearch`** — which also snaps all four KPI tiles back to
unfiltered.
