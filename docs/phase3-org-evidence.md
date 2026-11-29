# Phase 3 — view #5 `org` (Org & Teams): evidence package

> **Auditor: `org` was built with the corrected understanding of §4, and is not blocked by the defect
> it uncovered.** Views 1–4 were audited before the revisit measurement became standard (it came out
> of the `contacts` BLOCK) — they passed an incomplete bar, and §7 shows all four carry the resulting
> regression. `org` is the first view classified by **lifetime**, not usage: the pattern was caught
> *before* extraction, the atoms never left App, and every behaviour is measured against the pristine
> baseline in §5. The §7 fixes proceed on their own commits and cycles; `org` does not wait on them.

Branch `refactor/split-app-jsx`. Baseline commit **8df0c19**. Extraction → `src/components/views/OrgView.jsx`.
App.jsx **6345 → 6169** lines (−176). Diffstat: `src/App.jsx | 20 insertions(+), 196 deletions(-)`, plus the new 232-line view.

> **Read §5 first.** The extraction I originally built passed §1–§4 and §6 and was still **wrong**.
> Four measured behaviour deltas only appeared when the view was navigated away from and back.

---

## §0. What changed, in one paragraph

The org block (App.jsx 6145–6338) became `<OrgView …/>`. **The view owns no state.** All three org UI
atoms (`orgSearch`, `orgSelectedId`, `memberModal`) **stay App-owned** and are passed as value+setter
props, because measurement showed all three survive a navigate-away-and-back today. Consequently
`submitMemberInvite` and App's global-Escape branch for `memberModal` **stay in App, untouched**.
Server data (`odooData` slices, `accounts`, `roleList`, `companyAccessBusy`) is passed as Rule-3
slices. `submitMemberInvite`/`deleteAccount`/`setUserCompanyAccess` are reached via ActionsContext.

**This deviates from the kickoff brief on two points, both driven by measurement (§5):**

| Brief said | What shipped | Why |
|---|---|---|
| move `orgSearch`/`orgSelectedId` into the view | they stay App-owned, passed as props | measured: both survive a revisit at baseline; moving them resets both |
| relocate `memberModal`'s Escape into the view (delete App.jsx:707 + dep at 724) | **not relocated** — App's branch + dep untouched | `memberModal` stays App-owned, so there is nothing to relocate; this also preserves the Escape chain's exact semantics (§5.4) |

The brief's third instruction — *keep the network handlers App-side via ActionsContext* — **shipped as
written**. An earlier draft claimed `submitMemberInvite` had to move (it closes over `memberModal`);
that "straddle" was an artefact of the wrong full-move design and evaporated once `memberModal` stayed.

---

## §1. Pure move

Mechanical proof, reproducible: `scratchpad/puremove_org.mjs` normalizes the **original** block
(`git show 8df0c19:src/App.jsx | sed -n '6145,6338p'`) by applying ONLY the declared named changes,
strips indentation + the section-tag flattening, and diffs against OrgView's body.

```
named-change hit counts (applied to the ORIGINAL):
  currentUser\.roleKey: 3
  odooData\.employees: 1
  odooData\.departments: 1
  odooData\.companies: 3
  odooData\.users: 1
normalized lines — original: 182, view: 182
=== DIFF === (empty)
*** IDENTICAL — pure move confirmed ***
```

**Named changes (the complete list):**
1. `currentUser.roleKey` → `roleKey` prop — 3 sites.
2. `odooData.employees|departments|companies|users` → the four slice props — 6 sites total.
3. The block's IIFE wrapper is flattened into the component body (structure only).

Anchor note: both files contain nested `})()}`/`});`, so the extractor anchors on the **last**
occurrence. Anchoring on the first silently truncated the comparison to 107 lines — a false pass
that looked identical. Re-verify with the last-occurrence anchors.

## §2. App.jsx delta

`git diff -U0 src/App.jsx`, excluding comment-only lines, is exactly:

- `+import OrgView from "./components/views/OrgView.jsx";`
- `+` three entries in the actions bag (`submitMemberInvite`, `deleteAccount`, `setUserCompanyAccess`)
- `−` the 194-line org block, `+` the one-line mount

No `−` lines for `memberModal` (App.jsx:362), `submitMemberInvite` (:570), `orgSearch`/`orgSelectedId`
(:676–677), the Escape branch (:724) or its dep array (:741) — all byte-identical to baseline.

## §3. No orphaned symbols / dangling refs

Repo-wide grep for every touched atom: every live reference resolves to a live declaration.
`orgSearch`/`orgSelectedId`/`memberModal`/`submitMemberInvite` are declared in App and consumed in
OrgView via props/ActionsContext. `loadAccounts` is deliberately **not** in the actions bag — no view
calls it (App's `submitMemberInvite`/`deleteAccount` call it internally), so adding it would be dead.

**Cross-cutting grep (the `activity` lesson):** `memberModal` had a reference far outside the block —
App's global Escape handler at :707 and its dep array at :724. Because the atom stays App-owned, both
sites remain correct and untouched. This is the trap the `activity` extraction hit; here it is a no-op.

## §4. Build + render

`npx vite build` ✓ (`built in 5.44s`). **Build is not the app** — verified live on the worktree-served
tree at `:5175` (NOT `:5174`, which is the main checkout on `chore/dead-code-cleanup`). Served-tree
identity asserted from inside the page before testing: `OrgView.jsx` served, App mounts `<OrgView`,
App no longer contains `className="org-page"`. Fresh tab, signed in as `admin@kozman.co` (`roleKey:
admin` → `canManageMembers` true): **zero console errors**.

Populated path — first extraction to exercise real data rather than parity-by-construction on empty
Odoo: 7 employees, 1 department ("Technical Team", Head: Peter Nazmy), company Benchmark Consultancy,
accounts section rendering, search filter narrowing 7 → 1 chips.

> Console caveat for the Auditor: a mid-session read showed stale HMR errors ("dep array changed
> size") left over from intermediate edits. `location.reload()` does **not** purge the MCP console
> buffer. Re-read in a **fresh tab** → clean. Don't trust an un-fresh console.

---

## §5. Behaviour parity — measured, incl. a revisit (the section that matters)

**Method (A/B on the same tree and port).** Measure the extracted tree; then `git stash -u` to serve
pristine `8df0c19` on the same `:5175`; measure identically; `git stash pop`. Every number below is a
live DOM reading, not an inference.

### 5.1 The regression the first design shipped (found here, fixed before commit)

`orgSearch`/`orgSelectedId` look view-local — nothing outside the org block reads them (verified by
grep). They are **not**. The view is mounted as `{activePage === "org" && …}` so it **unmounts** on
navigation; App never does.

Sequence: type `Amr` in the org search → select "Amr Ayad" → nav to Settings → nav back to Org.

| | pristine `8df0c19` (baseline) | full-move extraction (rejected) |
|---|---|---|
| search box after revisit | `"Amr"` — filter still applied (1 chip) | **`""` — empty, 7 chips, filter lost** |
| selection after revisit | "Amr Ayad", detail panel populated | **empty — "Select a person…"** |

### 5.2 `memberModal` also survives a revisit at baseline

Open "Add member" → nav to Settings (modal not rendered) → nav back to Org.

| | baseline | full-move |
|---|---|---|
| modal open after revisit | **yes** (App-owned state persists) | **no — closed, draft gone** |

Preserved deliberately. It is arguably poor UX for a modal to re-open on return, but that is current
behaviour and a refactor is not the place to change it. **Logged as a candidate bugfix commit, not
done here** (Rule 6: no scope creep inside an extraction).

### 5.3 Post-fix: parity restored (all four match baseline exactly)

| check | baseline | shipped | match |
|---|---|---|---|
| search survives revisit | `"Amr"` | `"Amr"` | ✓ |
| selection survives revisit | "Amr Ayad" | "Amr Ayad" | ✓ |
| `memberModal` survives revisit | open | open | ✓ |
| Escape closes `memberModal` | closes | closes | ✓ |

### 5.4 Escape coexistence check (z-index reasoning + empirical) — the `activityModal` pattern

The question: *can `memberModal` ever be open alongside another Escape-closable modal?*

Static analysis:
- App binds Escape on **`window`** (App.jsx:739) as a **priority chain**: the first truthy match wins
  and **only** it closes (each branch `return`s). `memberModal` sits #2, below `roleModal`.
- `roleModal` is the only modal above it, and lives in the **settings** block (App.jsx:5885). Nothing
  resets it on navigation: the only `[activePage]`-keyed effects are the progress→insights redirect
  (:754) and `loadAuditLog` (:757). The effect at :900–911 resets `selectedTask` (and :713 clears
  `taskExpanded`), so those two **are** cleared on nav — but `roleModal` is not.
- `notifOpen` is **topbar chrome** (opened at :2528), so it is live on the org page — it is *not*
  page-scoped.
- `.crm-modal-overlay` is `position: fixed; inset: 0; z-index: 500` (styles.css:4666–4671), above the
  topbar/sidebar (z-index 15–30), and its own `onClick` closes the modal. **So by mouse a coexistence
  is unreachable.** But there is **no focus trap anywhere** (no `aria-modal`, `inert`, or trap util),
  so Tab can reach the covered bell/nav → a coexistence **is** reachable by keyboard.

Empirical (baseline, `8df0c19`) — `memberModal` + `notifOpen` both open, then Escape:

```
C_bothOpen: { memberModal: true, notif: true }
C_afterEsc: { memberModal: false, notif: true }   // ONLY the modal closed
```

**Why this mattered.** The originally-planned relocation put the view's listener on `document`, which
fires **before** App's `window` listener and lets the event keep bubbling — so one Escape would have
closed **both** overlays. Reachable, and a real (if obscure) behaviour change.

**Resolution:** because `memberModal` stays App-owned, the Escape branch stays in App and the chain is
byte-identical. Re-measured on the shipped tree: `C_MATCHES_BASELINE: true` — modal closes, dropdown
stays open. **The hazard is designed out, not documented away.**

> Auditor note: `ActivityView` (shipped, PASSed at `4b0b67d`) uses the relocated-`document`-listener
> pattern and therefore **has** this double-close bug — independently confirmed by the archaeology in
> §7. Not fixed here; see §7.

## §6. Re-render model — FULL measurement (not a spot-check)

OrgView takes 16 props including three state *values*, so a real measurement is warranted.
Instrumented `window.__appRenders`/`__orgRenders`, measured, then **removed** (verified: `grep`
→ "CLEAN — no instrumentation left"; rebuilt; re-read in a fresh tab). React.StrictMode
double-invokes, so these are **deltas**.

| action | App Δ | OrgView Δ | verdict |
|---|---|---|---|
| theme toggle ×2 (unrelated App state) | **+4** | **0** | `React.memo` **bails** ✓ |
| type in org search (related) | +2 | +2 | re-renders, filter 7 → 2 chips ✓ |

Why it bails despite 16 props: every prop is a primitive (`roleKey`, `currentCompany`,
`companyAccessBusy`), a stable `useState` value/setter, or a stable slice reference
(`odooData.employees` etc. change identity only when `odooData` does). **`useState` setters are
referentially stable**, which is what makes value+setter props memo-safe — this is the mechanism that
lets §5's fix cost nothing in §6.

`submitMemberInvite` is re-created every App render, so it goes through the **stable ActionsContext
bag**, not a prop — as a raw prop its changing identity would defeat `React.memo` on every App render.

---

## §7. Finding that exceeds this view: all four shipped views carry §5.1's bug

The §5.1 mechanism is not org-specific. A git archaeology across every extraction (16 agents; each
claimed regression put through an independent adversarial refuter that defaulted to "refuted") found
**11 confirmed regressions in four Auditor-PASSed views**. Ranked:

1. **`ai` / `messages` — SEVERE, data loss.** The entire chat thread is destroyed on every navigation
   away and back, resetting to the welcome message. Not recoverable: no persistence, `AiView` has zero
   `useEffect`. Was App-owned at `c596b77:src/App.jsx:790`; removed by `bb4baef`; now `AiView.jsx:26`.
2. **`activity` / `activityClientId` + `activities`** — selected client deselected and the journal is
   **not refetched** (the loader is keyed `[activityClientId]`, which is back to `null`, so the guard
   short-circuits). User lands on the empty state. `41d8f60:src/App.jsx:247-248` → `ActivityView.jsx:18-19`.
3. **`activity` / `activityModal`** — open modal + typed draft destroyed on revisit.
4. **`contacts` / `selectedCompanyKey`** — resets to `null`, which falls through `|| gFiltered[0]`
   (`ContactsView.jsx:92`), so it **silently selects the wrong company** rather than showing an empty
   state. `9568395:src/App.jsx:262` → `ContactsView.jsx:32`. Not lifted by `0faf2ec`.
5. **Search/filter boxes emptied on revisit:** `lostSearch` (also snaps all four KPI tiles back to
   unfiltered), `contactSearch`, `activitySearch`, `activityTypeFilter`, `chatInput`.
6. `chatBusy` — narrow (a typing bubble on a mid-flight revisit).

Plus one **non-persistence** delta: `4b0b67d` moved `activityModal`'s Escape out of App's
short-circuiting chain into a `document` listener (`ActivityView.jsx:87-93`) — so with the
notification dropdown open, one Escape now closes **both**. Exactly the hazard §5.4 designed out.

Cleared as *not* regressions: `activitiesLoading` (transient),
`clientContacts`/`contactsLoading`/`contactsError` (already fixed by `0faf2ec`).

> ### ⚠️ CORRECTION — `addContact` was cleared here on a premise that is now void. It is a regression.
>
> This section originally also cleared **`addContact`** as *"unreachable — the overlay covers the nav
> and closes on click, so you can't navigate away with it open."* **That reasoning is wrong.** The
> overlay blocks the **mouse only**: there is no focus trap / `inert` / `aria-modal` anywhere in the
> app, and the sidebar nav items are real `<button>`s preceding every modal in DOM order, so Tab →
> Enter navigates with any modal open. The Auditor disproved it by measurement (nine Tab presses; the
> modal and its typed draft are destroyed on the revisit).
>
> **So the count is 12 confirmed regressions, not 11**, and `addContact` joins the `contacts` fix
> (task #23). The general form is now recorded in `docs/phase3-architecture.md` §4 as **void check #4**:
> *no modal in this app qualifies as "unreachable while navigating."*
>
> Note this cuts both ways for the reader: the same pointer-only reasoning appears in §5.4 below, where
> it was used to bound the Escape-coexistence hazard. There the conclusion survives — but only because
> §5.4 **also** measured the keyboard path, found the coexistence reachable, and designed the hazard out
> rather than relying on unreachability. Where this premise was load-bearing, it failed; where it was
> merely a bound on an already-measured result, it held. Also surfaced: **`activityClientSearch` (`ActivityView.jsx:21`) appears to be a 9th
dead atom** — zero setter call sites before or after extraction — which the dead-state cleanup
(`301c852`) missed.

**Fix shape is identical for all 11 and is the pattern proven here and by `0faf2ec`:** move the
`useState` back to App's body, pass value + setter as props. Setters are stable → memo-safe.

**Status: reported, not fixed.** These are four separate PASSed commits; fixing them inside the org
extraction would be scope creep. They need their own commits and their own Auditor cycle.

**Caveat on §7's method:** git-static + adversarial refutation, not browser-measured — except org
(measured throughout) and the severe one, which I confirmed live on the current tree at `:5175`:

```
Kozman AI: msgsAtStart: 1  (welcome)
           msgsAfterSend: 3  (welcome + question + reply)
           → nav to Email Center → back to Kozman AI →
           msgsAfterRevisit: 1        HISTORY_LOST: true
```

The thread is gone, reset to the welcome message. The mechanism is identical for the other 10.

> Measurement note for the Auditor: the sidebar shows only the **active app group**, so a naive
> `button('Kozman AI').click()` silently clicks **nothing** and the page never changes — an early
> probe of mine "passed" that way (typed into a Settings input that never unmounts, saw it survive,
> and nearly reported the view clean). Go through the app switcher (`.nav-appswitch-btn` → Workspace)
> and assert the target page actually mounted before trusting any revisit result.

---

## §8. The generalized lesson

`contacts` taught: *parity-by-construction covers data parity, not UX parity.* This view extends it:

> **Usage locality is not lifetime locality.** "Only this view reads it" does **not** imply "it may
> live in this view." Because App never unmounts and views are conditionally rendered, an atom read by
> exactly one view still **survived navigation**. Moving it changes its lifetime, and that is
> user-visible. The §4 classification's "view-local" label answers *who reads it* — a question that is
> irrelevant to the property the move changes. **Before moving any atom into a view, measure a
> revisit.** If it survives at baseline, it stays App-owned and is passed as a value+setter prop.

`App.jsx:676`'s own comment illustrates the trap: *"was App-level but used only by the lost view"* —
both halves true, the inference wrong.
