# Phase 3 — Two-Context Architecture (design decision, no extraction yet)

> **Status:** design only. No view has been extracted; no component code written. This document
> is the architecture contract that the Phase 3 view extractions (~13 views out of `src/App.jsx`)
> must satisfy. It goes to the Auditor as a **design review before the pilot view** — the
> Auditor's PASS on this document certifies the two-context architecture; only then does the
> first view move.
>
> **Branch / worktree:** `refactor/split-app-jsx` in `.claude/worktrees/refactor-rebase`.
> **Baseline commit analyzed:** `73df15d` (`git rev-parse --short HEAD`), working tree clean.

---

## 0. What we are refactoring, measured

`src/App.jsx` is one 6,908-line component. Everything below is reproducible from commit `73df15d`.

| Metric | Value | Reproduce |
|---|---|---|
| Lines in `App.jsx` | 6,908 | `wc -l src/App.jsx` |
| `useState` atoms | **158** | Appendix A script |
| `useMemo` | **3** | `grep -c useMemo src/App.jsx` → lines 797, 1270, 1294 |
| `useCallback` | **0** | `grep -c useCallback src/App.jsx` |
| `useEffect` | 24 | `grep -c 'useEffect(' src/App.jsx` |
| Top-level view blocks | **13** | `grep -nE 'activePage === "' src/App.jsx` |
| Views mounted simultaneously | **1** | every view is `{activePage === "x" && (…)}` — mutually exclusive |

The 13 views and their block ranges (start line → line before the next block; `org` ends at the
component's `</main>` on 6901):

| View | Start | End |
|---|---|---|
| dashboard | 2912 | 3714 |
| projects | 3715 | 4193 |
| contacts | 4194 | 4314 |
| portal | 4315 | 4487 |
| closings | 4488 | 4606 |
| email | 4607 | 4756 |
| crm | 4757 | 5470 |
| **lost (pilot)** | **5471** | **5563** |
| activity | 5565 | 5737 |
| insights | 5738 | 6328 |
| ai | 6329 | 6386 |
| settings | 6387 | 6708 |
| org | 6709 | 6901 |

Three structural facts drive the entire design:

1. **Nothing is memoized today.** Zero `useCallback`, three `useMemo`. Every handler and every
   derived value is a fresh reference on every render.
2. **Only one view is mounted at a time.** So the re-render concern is: (a) view-local churn
   inflating `App`, and (b) the *active* view re-rendering on shared changes it does not consume.
3. **`App` never unmounts; every view does.** Same fact as (2), read for **lifetime** instead of
   performance — and this is the one the first cut of this document missed. Because views are
   mutually exclusive, navigating away **destroys** the outgoing view and everything it owns, while
   state in App's body survives for the whole session. **Moving a `useState` into a view therefore
   changes its lifetime, not merely its location.** This is what makes §4's classification a
   correctness question rather than a tidiness question — see the ⚠️ correction in §4.

> The original document derived only (2)'s *performance* consequence from mutual exclusivity and
> never its *lifetime* consequence. That omission is the direct cause of the 11 regressions in
> §4 — the fact was on the page from day one; only half of it was used.

**Pilot view = `lost`** — the smallest self-contained view, and the one the evidence template
names in its own examples (`renderLostView`, `<LostView`).

---

## 1. Architectural rules (the Auditor checks every extraction against these)

These are invariants, not suggestions. A violation of any one is a BLOCK.

1. **Two contexts, split by mutability.** `ActionsContext` (behavior) and `StateContext` (shared
   state) are separate providers. Actions and state never share a context object.
2. **`ActionsContext` is referentially stable for the life of `App`.** Its value object identity
   never changes across renders. Consumers of actions therefore never re-render because of
   actions. (Proof: §2.)
3. **Views consume selected, memoized *slices* — never the container object.** A view that is
   handed the whole `StateContext` value (or any object rebuilt each render) defeats
   `React.memo`: a new reference every render means the memo never bails — memo theatre. Every
   extracted view receives exactly the specific slices it needs, each referentially stable.
   *This is the single rule most likely to be violated silently; it is the Auditor's first check
   on any view.*
4. **View-local state moves into the view — where "view-local" means usage-local AND lifetime-local.**
   An atom may become `useState` inside a view only if **both** hold: (a) only that view reads/writes
   it, **and** (b) destroying it on unmount and re-initializing it on the next visit is unobservable
   or is already today's behaviour. **An atom that must survive navigation stays App-owned and is
   passed as a value + setter prop, regardless of who reads it.** When unsure, keep it in `App`: a
   needless prop is free, a wrong move is a user-visible regression. See the ⚠️ correction in §4 for
   the criteria, the fallback hazard, and why this costs no re-render.
   > **This rule previously read:** ~~"State used by exactly one view's domain becomes `useState`
   > inside that view. It must not remain in `App`."~~ That wording did not merely permit the
   > usage-vs-lifetime error — it **mandated** it, and made the Auditor enforce it. It is the direct
   > cause of the 11 regressions catalogued in §4. Corrected 2026-07-16.
   >
   > **Corollary (handlers).** A handler that closes over an App-owned atom **stays App-side** and is
   > reached via `ActionsContext` — it is re-created every render, so as a raw prop it would defeat
   > rule 3's memo. Likewise, if a modal's state stays App-owned, its branch of App's global Escape
   > chain **stays in App**, preserving that chain's "first match wins, and only it closes" semantics.
   > A view-level `document` keydown listener fires *ahead* of App's `window` listener and lets the
   > event keep bubbling, so one Escape closes two overlays (measured; `ActivityView` has this bug).
5. **Shared derived values are memoized at the `App` boundary.** Any derived slice passed to a
   memoized view (e.g. `coOpportunities`) is wrapped in `useMemo` with correct deps, so its
   reference is stable when its inputs are unchanged. An un-memoized `.filter()`/`.map()` passed
   as a prop breaks rule 3.
6. **Behavior-preserving moves only.** No logic edited, renamed, or "cleaned up" inside an
   extraction commit. Dead-code cleanup (see §4) is a separate commit.
7. **Parity is proven by measuring a revisit, not by construction.** Every extraction must
   demonstrate, **in the browser on the worktree-served tree**, that the view behaves identically
   after a **navigate-away-and-back** — not merely on first render. Parity-by-construction covers
   *data* parity, not *UX* parity, and no static check (pure-move diff, dangling-ref grep, build,
   render, §6) detects a lifetime change: all of them passed on all 11 regressions. Where a baseline
   comparison is needed, measure **A/B on the same tree and port** (`git stash -u` → serve the parent
   commit → run the identical script → `git stash pop`); do not reason about what the baseline "must"
   do. Assert the target page actually mounted before trusting any reading — the sidebar renders only
   the active app group, so a nav click for another group silently does nothing and a naive probe
   will "pass" without ever navigating.
   > Added after `contacts` was BLOCKed for a measured caching regression that every static check had
   > passed, and after the same class was found in `lost`/`activity`/`ai`/`contacts`. Views 1–3 were
   > audited before this rule existed — **they passed an incomplete bar**, which is why they are being
   > re-verified rather than trusted.
   >
   > **Count with exact selectors; a substring selector does not count what you think.** The `closings`
   > package claimed *"36 stage groups"*: `[class*="stage"]` matches six different classes per group
   > (`acc-stage`, `-head`, `-name`, `-count`, `-bar`, `-fill`), so it counted 6 groups × 6
   > sub-elements — a **6× inflation**. The true figure is 6. Same shape as every other failure here:
   > **a number that cannot mean what it says is not evidence.** Use the exact container selector
   > (`.acc-stage`, `.portal-step`, `.cmx-task-row`) — or state what you actually counted. Assert the
   > element you name is the entity you are counting, exactly as you assert the page really mounted.
8. **Map a block's dependencies by ENUMERATING ITS FREE IDENTIFIERS — never by grepping a suspect
   list.** Before extracting, list every identifier the block references and confirm each resolves to
   a **prop, an action, an import, or a local**. Anything left is a `ReferenceError` waiting for the
   right render. Run it **before the browser**, on every view:
   ```
   node tools/free-identifiers.mjs [ViewName]     # exit 0 = clean · exit 1 = unresolved
   ```
   > **Why this is a rule and not a tip.** `closings` shipped a blank-screen
   > `ReferenceError: formatDate is not defined` because its dependencies were mapped with a grep for
   > a hardcoded suspect list (`closingMatrix|closingDrill|engagements|…`). `formatDate` was not on the
   > list, so the scan reported "clean". **A suspect list encodes what you already believe; an
   > enumeration encodes what the code does.** The subsequent free-identifier scan found **four**
   > missing, not one: `formatDate`, `editedOdooTasks`, `todayStr`, `renderStageGroups`.
   >
   > **Empty-data rendering does not substitute for this check.** All four identifiers lived in the
   > drill-panel path, which only renders when a drill is open on a company that *has* engagements.
   > `vite build` passed, a fresh load rendered, and the view even **mounted cleanly on a company with
   > no data** — because the crashing path never rendered. A green "it loads" on empty data proves
   > nothing, **for exactly the reason parity-by-construction proves nothing: a check that cannot fail
   > is not evidence.** (Note the symmetry with §4's empty-UI trap — there the empty UI hid *data*;
   > here it hid a *crash*. Same error, opposite direction.)
   >
   > **Use the AST `scope.globals` enumeration — it is EXACT, and exact is already free.** Three
   > earlier versions show why nothing weaker will do:
   > - **v1 — regex, CALL position only.** Caught `formatDate()`/`renderStageGroups()` but reported
   >   **"ok"** with `editedOdooTasks`/`todayStr` missing — value refs, and just as fatal. **Half a
   >   check is false confidence**, worse than no check.
   > - **v2 — regex, every identifier.** 21–74 false positives per view (JSX tag names, attribute
   >   names, regex-literal alternates). Noise that trains you to ignore the tool.
   > - **v3 — hand-walked AST.** 0 false positives and it caught all four — but its binding set was
   >   **flat**: it asked *"does this name exist anywhere in the file?"*, so a name used **outside its
   >   block scope** would pass. Approximate leaves gaps that exact does not.
   >
   > **v4 is the standard: `@babel/traverse`'s `programScope.globals` IS the exact set of identifiers
   > referenced but never bound** — not an approximation of the answer, the answer. Babel already
   > excludes property accesses (`a.b`, `a?.b`), object keys, and JSX attribute/element names, which is
   > precisely what the regex versions choked on. `@babel/parser` + `@babel/traverse` are **existing
   > deps** (the vite react plugin), so this costs ~20 lines and a few hundred ms. Result: **0 false
   > positives across all 7 views**, and it reproduces the real bug exactly:
   > ```
   > !! ClosingsView   4 UNRESOLVED:
   >      editedOdooTasks
   >      formatDate          <- called: certain ReferenceError
   >      renderStageGroups   <- called: certain ReferenceError
   >      todayStr
   > ```
   > **Keep that regression test.** A checker that has never been shown to fail on a known-bad input
   > is itself unverified — which is the whole thesis of this document.
   >
   > #### 7.1 A blank page has two causes that look identical. Tell them apart FIRST.
   >
   > **`node tools/diagnose-blank.mjs <the-browser's-location.origin>/` — run it before forming any
   > theory.** Exit 0 = your code · 2 = server down · 3 = bad shell · 4 = split stack / indeterminate.
   > All branches are tested against real states.
   >
   > **Always pass the URL; the no-arg mode is not usable in this project.** The dev server runs with
   > `--host 0.0.0.0` (it binds one stack), so while it is up the two loopback stacks *always* differ —
   > and a guessed address on a split stack is correctly INDETERMINATE. No-arg will therefore always
   > return exit 4 here. That is the tool refusing to guess, not a fault.
   >
   > **Pass the URL the browser is actually on** (read `location.origin` off the page). v1 hardcoded
   > `localhost` and the Auditor caught it: on Windows `localhost` resolves **`::1` first**
   > (measured), and **vite's bind stack is not stable across runs** — both of these were observed in
   > a single session:
   >
   > ```
   > TCP [::1]:5175       LISTENING 23684    <- IPv6-only
   > TCP 127.0.0.1:5175   LISTENING 17328    <- IPv4-only
   > ```
   >
   > with the browser able to reach `127.0.0.1:5175` but **not** `[::1]:5175`. A tool that probes one
   > stack while the browser uses the other reports *"healthy — go debug your code"* while the browser
   > cannot reach the server at all: **the inverted misdiagnosis**, the most expensive kind. The tool
   > was itself committing the error it exists to prevent — asserting on a different endpoint than the
   > one that matters. It now probes both stacks and reports a split.
   >
   > Note the calibration: a split is only a **verdict** when the browser's address is the dead one.
   > Vite here binds one stack by default, so alarming on every split would fire on every run — and a
   > tool that always alarms is ignored, which recreates the ambiguity. Split-as-cause is loud;
   > split-while-your-address-works is a footnote.
   >
   > | | dev server down | render crash (e.g. Rules of Hooks) | HMR-corrupted tab |
   > |---|---|---|---|
   > | what it is | **infrastructure — not a code bug** | **a real bug** | **stale tab — not a code bug** |
   > | `shellLoaded` (`#root` exists) | **false** | **true** | **true** |
   > | `document.title` | **`""`** (tab label falls back to the URL) | `"Kozman Dashboard"` | `"Kozman Dashboard"` |
   > | `#root.children.length` | `null` | **`0`** | **`0`** |
   > | page background | nothing | **liquid-glass still paints** (it is CSS on `<body>` = shell) | paints |
   > | survives a **fresh tab**? | still blank | **still blank** | **renders fine** |
   > | fix | restart the server | debug; **a restart will not help** | reload into a fresh tab |
   >
   > **The 3rd column is a trap: an HMR-corrupted tab is fingerprint-IDENTICAL to a render crash.**
   > After a run of edits, a hot-swapped tab can end up blank while the code is perfectly fine. So the
   > render-crash fingerprint means *"try a fresh tab, then debug"* — **not** *"start debugging"*.
   > Conversely, do not let it excuse a real bug: if a **fresh tab** is still blank, it is your code.
   > (Both happened during `closings`: a stale tab blanked on HMR *and* a genuine
   > `ReferenceError: formatDate is not defined` blanked a fresh one. Only the fresh-tab retry
   > separates them.)
   >
   > Both fingerprints above are **measured**, not inferred. The stakes run in both directions: treat
   > a dead server as a bug and you hunt a phantom; treat a bug as a dead server and you restart, see
   > it "work", and **ship the bug**. `32aabe5` was the real one — the liquid-glass background with no
   > nav is the render-crash signature, and it is distinguishable at a glance once you know to look.
   >
   > **⚠️ A dead server is invisible until you reload.** Measured: with the server stopped, an
   > already-open tab keeps rendering from memory and looks perfectly healthy. It only goes blank on
   > the next reload — which is precisely how it masquerades as *"my last edit broke the app"*.
   >
   > **On the cause of the deaths: unconfirmed.** The `:5175` server died three times this session,
   > each time shortly after `npx vite build` ran against the tree it was serving. That hypothesis was
   > **tested and DISPROVEN** — under controlled repro (server up → build → check listener, with and
   > without an intervening HMR edit) the server **survived, same PID, twice**. Do not "fix" this by
   > building in a temp dir: that would be a fix for a cause nobody has reproduced, which is the same
   > error §4 is about. Until it reproduces, the diagnosis above is the mitigation — it makes the
   > ambiguity harmless regardless of the cause.

### 1.1 State-delivery mechanism (decided)

**Memoized props + `React.memo`.** Vanilla React 19, no new dependency. The mechanism:

- The **shared chrome** (sidebar `App.jsx:2498–2556`, topbar `2558–2650`, notification bell,
  company switcher, and the shared `TaskPanel` overlay) consumes `StateContext` directly — it
  *should* re-render when those change; it is the shell.
- The **13 view components do not subscribe to `StateContext` directly.** Each is wrapped in
  `React.memo` and receives its shared slices as **memoized props** selected by `App`. Actions
  come from the stable `ActionsContext`. View-local state lives inside the view.

Rejected alternatives (revisit only if a *measured* re-render problem proves props+memo
insufficient):

- **`use-context-selector`** — adds a dependency speculatively and rewrites every consumer.
- **N domain contexts** — premature slicing before a single view is extracted.

### 1.2 Provider composition

```jsx
<ActionsContext.Provider value={actions}>        {/* stable identity — never invalidates */}
  <StateContext.Provider value={sharedState}>    {/* changes on shared-state updates */}
    <Sidebar/> <Topbar/>                          {/* chrome: consume StateContext directly */}
    {activePage === "lost" && (
      <LostView opportunities={coOpportunities} /> {/* coOpportunities = useMemo(...) */}
    )}
    <TaskPanel/>                                   {/* shared overlay, consumes StateContext */}
  </StateContext.Provider>
</ActionsContext.Provider>
```

`ActionsContext` is outermost because it never invalidates. Views call `useActions()` at any
depth for behavior, and read shared state through props so the memo boundary holds.

---

## 2. Actions-stability proof

**Claim:** the `ActionsContext` value is one object whose identity is constant for the life of
`App`, so no consumer re-renders because of it — even though the handlers close over
ever-changing state.

**Why naive approaches fail, grounded in the real code.** `reopenLostLead` (`App.jsx:1681–1696`)
closes over `odooData` (`odooData.crmStages.find(...)`) and calls `setLiveMessage`,
`loadOdooData`.

- `useCallback(reopenLostLead, [odooData])` → identity changes every time `odooData` reloads →
  the actions object changes → every actions consumer re-renders. Correct, but not stable.
- `value={{ reopenLostLead, … }}` inline → a new object every render → every consumer
  re-renders. The default failure.

**Mechanism — the latest-ref pattern:**

```js
// 1. A ref refreshed every render, always holding the LATEST closures (fresh state).
const impl = useRef(null);
impl.current = { reopenLostLead, crmTagFor, setActivePage, setCurrentCompany, /* …all… */ };

// 2. Stable façade built ONCE — identity frozen for the component's life.
const actions = useMemo(() => {
  const call = (name) => (...args) => impl.current[name](...args);
  return {
    reopenLostLead: call("reopenLostLead"),
    crmTagFor:      call("crmTagFor"),
    setActivePage:  call("setActivePage"),
    // …one stable wrapper per action…
  };
}, []); // ← empty deps: created once, never recreated
```

- `useMemo(…, [])` ⇒ `actions` is the same object every render ⇒ `Object.is(prev, next) === true`
  forever ⇒ `ActionsContext` consumers never invalidate.
- Each wrapper dispatches through `impl.current`, refreshed *this* render ⇒ the call runs the
  latest closure with fresh state ⇒ behavior preserved.
- Raw `useState` setters are already stable by React's guarantee; wrapping them through the ref
  is redundant but uniform and equally stable. (`useReducer`'s `dispatch` is also stable, but
  converting 158 `setState`s to a reducer is a rewrite, not a move — out of scope.)

**Reproduction (evidence to hand the Auditor):**

1. Identity probe in `App`:
   ```js
   const prev = useRef(actions);
   console.log("actions stable:", Object.is(prev.current, actions)); prev.current = actions;
   ```
   Trigger 10 arbitrary state changes → logs `true` every time after mount.
2. Consumer probe: a `React.memo` component that calls `useActions()` and
   `console.count("ActionsProbe")` in render. Fire the 60s tick, toggle the bell, type in a
   search box → prints **once** (mount), never again.

---

## 3. Re-render model

### Before (today)
`1 setState anywhere → App() re-runs → active view subtree + entire chrome re-render.` Continuous
churn sources that re-render the mounted view for no reason it cares about:

- 60s sync tick → `setRelativeSyncMinutes` (`App.jsx:1096–1101`)
- 60s notifications poll → `setNotifications` / `setNotifUnread` (`App.jsx:1911`)
- every search keystroke, every modal open/close, every company toggle.

### After

| What changes | What re-renders | Why |
|---|---|---|
| **View-local state** (`lostSearch` inside `LostView`) | that one view only | state lives in the child; `App` never sees it |
| **An action is invoked** (`reopenLostLead`) | nothing extra | `ActionsContext` identity is constant (§2) |
| **Shared slice a view consumes** (`odooData` reload → `coOpportunities` changes) | `App` chrome + active view | the view's memoized prop genuinely changed → correct |
| **Shared state a view does NOT consume** (60s tick, `notifOpen`) | `App` chrome only; **active view bails** | props referentially unchanged + actions stable → `React.memo` bails |

Row 4 is the §6 certifying property.

### Pilot certification (`lost`)

Pilot consumption, verified by reading `App.jsx:5471–5563`:

- **Local** (moves into `LostView` as `useState`): `lostSearch`.
- **Shared prop** (memoized in `App`): `coOpportunities` — becomes
  `useMemo(() => currentCompany ? odooData.opportunities.filter(inCompany) : odooData.opportunities, [odooData, currentCompany])`.
- **Actions** (`ActionsContext`): `reopenLostLead`, `crmTagFor`.
- **Moves with the view** (local helpers/derivations): `exportLostCsv`, `fmtLE`, and all inline
  derivations (`allLostLeads`, `lostLeads`, `totalRevenue`, `thisMonth`, `avg`, `byReason`,
  `reasonRows`).

**§6 proof procedure:**

1. Instrument `LostView`'s render path: `console.count("LostView render")` (or the React DevTools
   Profiler).
2. Navigate to Lost; note the baseline count.
3. Trigger an **unrelated** shared change that today re-renders everything: let the 60-second
   sync tick fire (or toggle the notification bell).
4. **Expected:** `LostView`'s count does **not** increment — chrome re-renders, Lost bails via
   `React.memo` (`coOpportunities` memoized + `actions` stable ⇒ props unchanged).
5. Positive control: type in Lost's own search → count increments by its own render only, and a
   probe in `App`'s body stays flat (proving the state left `App`).

> **StrictMode caveat — must be in the evidence.** `src/main.jsx` wraps the app in
> `<React.StrictMode>`, which **double-invokes render in dev**. A `console.count` instrument ticks
> in pairs. Read the evidence as **deltas** (did it increment on the unrelated change?), not
> absolute numbers — or use the Profiler, which labels *why* a component rendered. Not accounting
> for this produces a false signal, exactly what the charter warns against.

If step 4 cannot be shown on the pilot, the architecture is not certified and no further views
are extracted.

---

## 4. Full state classification

> **Revised after the extraction audit (2026-07-16).** The first cut of this section gave three
> different figures for "view-local" (99 from the raw script, 92 in the summary, 90 in the
> per-owner list) and mis-filed two atoms; `recurInterval`/`recurUnit` were also filed as live
> TaskPanel state when they are dead. All three defects are corrected below and Appendix A is
> replaced with a **self-checking two-pass script** whose output the numbers here are copied from
> verbatim. Running it asserts `total == 158` and `per-owner-sum == view-local`.

All 158 `useState` atoms, bucketed by owner. The classification is produced by the Appendix A
script in two passes: a **mechanical pass** (bucket each atom's getter/setter references into the
13 view line-ranges vs. the shared "shell") and a **curated pass** that reassigns the semantically
shared atoms (chrome, App-owned data, the TaskPanel overlay, auth, cross-view modals) via explicit
named sets *inside the script*. Dead atoms (zero references outside their declaration) are detected
first and take precedence over every set. "Run Appendix A" reproduces the final buckets exactly —
no manual correction step.

> ### ⚠️ CORRECTED — the original interpretation rule below was WRONG and shipped 11 regressions
>
> This section previously read:
>
> > ~~**Interpretation rule:** an atom appearing in exactly one view block is **view-local** even when
> > it also has "shell" hits — those hits are the view's *own* handlers/modals, which migrate with it.~~
>
> That rule answers **who reads an atom**. It is **irrelevant to what moving the atom changes.**
> `App` **never unmounts**; every view is rendered as `{activePage === "x" && …}` and therefore
> **does**. Moving a `useState` out of App's body and into a view changes the atom's **lifetime**: it
> is destroyed on every navigation and re-initialized on return. Who reads it has no bearing on
> whether it must survive that.
>
> **USAGE LOCALITY IS NOT LIFETIME LOCALITY.**
>
> Cost of the error: **11 confirmed regressions across all four already-extracted, Auditor-PASSed
> views** (`lost`, `activity`, `ai`, `contacts`). Worst: `messages` — "view-local" by the old rule —
> destroyed the entire AI chat thread on every navigation (measured 3 → 1, unrecoverable; fixed in
> `fa7b7ad`). Every static check passed on all 11. Only a **revisit measurement** catches this class.
> The trap is visible in the code's own comment at `App.jsx:676` — *"was App-level but used only by
> the lost view"*: both halves true, the inference to localize wrong.
>
> #### The corrected rule (binding)
>
> An atom is **view-local** — and may be moved into the view — only if **BOTH** hold:
>
> 1. **Usage-local** — only that view reads/writes it (the old rule, still necessary), **AND**
> 2. **Lifetime-local** — destroying it on unmount and re-initializing it on the next visit is
>    **unobservable**, or is **already** today's behaviour.
>
> **Any atom that must survive navigation is App-owned and passed as a value + setter prop,
> regardless of who reads it.**
>
> Lifetime-local is satisfied when the atom is: already reset on navigation by an `[activePage]`-keyed
> effect; transient and always cleared in a `finally` (a busy flag, `false` at rest either way);
> invisibly recomputed by a mount effect (**a re-fetch that shows a loading or empty flash does NOT
> count** — that is exactly what BLOCKed `contacts`); genuinely unreachable in a persisting state
> (verify the overlay's z-index **and** its outside-click handler — do not assume); or dead.
>
> **Asymmetry — when unsure, choose App-owned.** A wrong "must survive" costs one harmless prop. A
> wrong "safe to move" ships a user-visible regression.
>
> **Busy-flag rule (structural, no case-by-case judgement).** **Every busy/pending flag that gates a
> POST/PATCH/DELETE is MUST_SURVIVE**, regardless of being `false` at rest. The `finally` clears the
> *unmounted* instance's state; the remount re-initializes to `false` and **re-enables the button
> mid-flight** → a second, non-idempotent write. `crmNewLeadBusy` → **duplicate lead POSTed to Odoo**;
> `svcBusy` → **duplicate service template + CRM tag**; `crmEditBusy` → second PATCH or a false
> "Failed to delete" on a delete that succeeded. This is a **data-corruption** class, not a lost-UI
> class. Adopted as a *rule* rather than a judgement because the audit judged four identical flags
> two different ways (`odooCrmBusy`/`emailBusy` survived on "false at rest"; `svcBusy`/`crmEditBusy`
> fell on "look at what the request does") — an inconsistency that is the seed of the next systematic
> error. The rule costs two extra props and removes the risk.
>
> #### How criterion (2) is actually decided — the method, and its limits
>
> **This is the part to be suspicious of.** The original §4 was wrong *while being mechanically
> reproducible*: a script measured reference counts exactly, and reference counts were **the wrong
> quantity**. Reproducibility was never the problem — **validity** was. A reproducible-but-invalid
> method is *worse* than explicit judgement, because it launders judgement as fact. So the fix is not
> "make lifetime as scriptable as usage". It is:
>
> - **Appendix A decides only what it can validly decide** — usage (criterion 1) and the dead classes.
>   It is now forbidden from emitting a "view-local" verdict at all; usage-local atoms come out as
>   `LIFETIME_UNDECIDED`.
> - **Criterion (2) is settled by an explicit decision procedure that defaults to the safe answer**,
>   and every verdict it produces is **falsifiable by measurement**.
>
> **The procedure.** Note the baseline is trivial: *every* atom in App's body survives navigation
> today, because App never unmounts. So (2) is never "does it survive?" — it is **"would a user
> notice it not surviving?"** Apply in order:
>
> | # | check | mechanical? | verdict |
> |---|---|---|---|
> | 1 | reset on navigation today by an `[activePage]`-keyed effect? | **yes** — grep those effects, then the atom's setter | SAFE_TO_MOVE |
> | 2 | never observed (write-only / dead-both-ways / setter-dead)? | **yes** — Appendix A, getter & setter counted separately | not a move at all → cleanup/product call |
> | 3 | busy flag gating a POST/PATCH/DELETE? | **yes** — does the handler mutate? | MUST_SURVIVE (rule above) |
> | 4 | ~~unreachable while navigating (overlay covers the nav)~~ | — | **VOID — never applies.** No focus trap / `inert` / `aria-modal` exists anywhere; nav items are real `<button>`s preceding every modal in DOM order, so Tab→Enter navigates with any modal open. The overlay blocks the **mouse only**. |
> | 5 | a mount effect recomputes it invisibly? | **partly** — a re-FETCH showing a loading/empty flash is **observable** → MUST_SURVIVE (this is what BLOCKed `contacts`) | judgement, flagged |
> | 6 | otherwise | — | **MUST_SURVIVE (default)** |
>
> Voiding (4) and making (3) structural removes the two categories that produced 11 of the audit's 15
> errors. What remains is checks 1–3 (mechanical), check 5 (a small, explicitly-flagged judgement),
> and a **safe default**.
>
> **Falsifiability is the real guarantee.** Any verdict here can be settled empirically, and this is
> what the Auditor should lean on rather than trusting the table: give the atom a non-default value,
> navigate away, come back, observe. That is exactly how `org` and `ai` were settled (`ai`: thread
> 3 → 1 before, 3 → 3 after). **A MUST_SURVIVE verdict is a falsifiable prediction, not an opinion.**
> Where a verdict and a measurement disagree, **the measurement wins** — that is Rule 7.
>
> **Honest statement of what the per-atom table is.** `docs/phase3-lifetime-reclassification.md` was
> produced by agents reading the code and applying the procedure above, with every `SAFE_TO_MOVE`
> claim attacked by an independent refuter (15 fell). It is **not** mechanically reproducible; it is
> **auditable** — each verdict cites `file:line`, and each is falsifiable by the measurement above.
> Its limits are listed in that document's "Explicitly unresolved" section rather than smoothed over.
> Treat it as **a well-evidenced argument, not an oracle** — which is precisely how the original
> script should have been treated.
>
> **Watch for the fallback hazard.** A reset that falls through a `|| list[0]`-style default is *worse*
> than an empty state: it silently shows the **wrong record**. (`contacts`/`selectedCompanyKey`
> silently jumps to the alphabetically-first company.)
>
> #### Why this is free
>
> `useState` setters are **referentially stable**, so value+setter props do not defeat `React.memo`.
> Measured: `OrgView` takes **16** such props and still re-rendered **0** times on an unrelated App
> render (theme toggle: App +4, OrgView 0); same for `AiView` after `fa7b7ad`. A handler that closes
> over an App-owned atom stays App-side and is reached through the stable **ActionsContext** (it is
> re-created every render; as a raw prop it *would* defeat memo). If a modal's state stays App-owned,
> its Escape branch stays in App's priority chain — which also preserves the chain's "first match
> wins, and **only** it closes" semantics (a view-level `document` listener fires ahead of App's
> `window` listener and closes two overlays on one keypress — measured; `ActivityView` has this bug).
>
> #### Status of the counts below — RE-CLASSIFIED: 7 of 72 survive
>
> The buckets in this section were produced by the **old, wrong** rule, so **"View-local: 92" is not
> trustworthy** — it is an upper bound on what may move, not the answer. Appendix A remains valid for
> what it measures — *usage*, criterion (1) — and **cannot** decide criterion (2): lifetime is a
> runtime property a static reference-count script has no access to. Criterion (2) is settled per atom
> by the checks above and, where observable, by **measuring a revisit against the pristine baseline**.
>
> The 8 un-extracted views' share of that bucket (**72 atoms**) has now been re-classified against the
> corrected definition, with every `SAFE_TO_MOVE` claim put through an adversarial refuter (15 were
> refuted). **Full per-atom table + evidence: `docs/phase3-lifetime-reclassification.md`.**
>
> | | count |
> |---|---|
> | re-classified | **72** |
> | genuinely `SAFE_TO_MOVE` | **7** (9.7%) |
> | `MUST_SURVIVE` → App-owned value+setter prop | **62** (86%) |
> | `DEAD` → cleanup commit | **3** |
>
> Only **four** move unassisted (`selectedProjectId`, `dashPanels`, `teamAssignments`,
> `portalUpdates`); `emailBusy`/`odooCrmBusy` cannot travel without their App-body handlers.
> **The remaining extractions are overwhelmingly props-passing exercises, not state moves.**
>
> **Three systematic errors** account for 11 of the 15 refutations — record them, they generalize:
>
> 1. **The "overlay blocks navigation" exception is pointer-only and never held.** The overlay covers
>    the nav for the *mouse*, but there is **no focus trap / `inert` / `aria-modal` anywhere**, and
>    sidebar nav items are real `<button>`s preceding every modal in DOM order. Tab → Enter navigates
>    with any modal open. **No modal in this app is "unreachable while navigating."** Any verdict
>    resting on that premise is void — including the earlier clearing of `contacts`/`addContact`, so
>    **the 11 shipped regressions are a floor, not a total.**
> 2. **A busy flag is a double-submit guard, not a label — and moving it corrupts data.** The `finally`
>    clears the *unmounted* instance; the remount re-inits to `false` and re-enables the button
>    mid-flight. `crmNewLeadBusy` → **duplicate lead POSTed to Odoo**; `svcBusy` → **duplicate service
>    template + CRM tag**. This is a more severe class than lost UI state. **Standing rule: every busy
>    flag gating a POST/PATCH/DELETE is MUST_SURVIVE**, regardless of "false at rest".
> 3. **Criterion (1) was violated too, not just (2).** App's global Escape chain (`:726-747`) is
>    **shell** code with no `activePage` guard that reads *and writes* `crmNewLeadOpen`, `crmEditLead`,
>    `crmDeleteLead`, `crmLostModal`, `dashPicker`, `dashDrill`, `roleModal`, `tplModal`,
>    `insightsEmpOpen`. The old rule's escape hatch ("view-local even when it also has shell hits")
>    dismissed precisely these. Some moves would not even **compile** — App cannot call a setter for a
>    `useState` declared inside a view (`svcBusy`, whose writer `saveService` is App-body).
>
> Also corrected there: the **projects block range** is `3677-4011` (the old start→next-start−1 rule
> swallowed the shell modals at `4013-4050`, misfiling `engDelete`, whose dialog serves crm/closings);
> **`notifPrefs` belongs to CHROME**, not settings; and the email view's reply/reminder modals plus
> `showPreviousEmailThread` are **shell chrome**, not EmailView's.
>
> **Appendix A also has a counting bug:** a case-sensitive grep for `selectedCrmOpportunity` does not
> match `setSelectedCrmOpportunity`, so the script scored it `extRefs=1` and filed it **live**. Count
> getter and setter references **separately**. This is why `301c852` found 8 dead atoms and not 13 —
> `lastUpdated` and `notifUnread` are provably write-only, and `activityClientSearch` is setter-dead.
> (`lastUpdated`/`notifUnread` have live writers on real data and may be an **unfinished feature** —
> confirm intent before deleting.)

### Summary

| Bucket | Count | Destination |
|---|---|---|
| ~~View-local~~ **Usage-local only — UNVERIFIED, see the correction above** | **92** | ⚠️ **NOT** "move into the owning view". This bucket was computed by *usage* alone. Each atom needs criterion (2) **lifetime**-local before it may move; the ones that must survive navigation stay App-owned as value+setter props. |
| Global chrome / session | 16 | `StateContext` (consumed by chrome) |
| Global data (App-owned) | 14 | `StateContext`; delivered to views as memoized props |
| Shared overlay — `TaskPanel` | **13** | its own extracted component + shared state |
| Auth flow | 11 | `AuthScreen` / invite-modal concern |
| Shared multi-view / overlay modal | **4** | `StateContext` + memoized props |
| **Dead state** | **8** | ⚠️ separate cleanup commit — never fold into an extraction |
| **Total** | **158** | 92 + 16 + 14 + 13 + 11 + 4 + 8 = **158** ✓ |

### View-local, by owner (92 — sums exactly to the bucket)
crm 16 · dashboard 15 · settings 13 · email 11 · activity 7 · projects 7 · contacts 6 · insights 6
· org 4 · ai 3 · portal 2 · closings 1 · lost 1.

`16+15+13+11+7+7+6+6+4+3+2+1+1 = 92`. (The prior cut printed `email 9`, which summed to 90; the
Appendix A script now asserts this sum equals the view-local count, so the two can't drift again.)

*(dashboard/email counts include modal-overlay atoms whose JSX sits in the shell region —
`odooCrmEditingId`, `quickProjectForm`, `customKpis` → dashboard; `replyEmail`, `replyDraft`,
`reminderDateTime`, `liveEmails`, `showPreviousEmailThread` → email — reassigned to their domain
view by the `VIEW_ADJACENT` map in Appendix A.)*

### Global chrome / session (16)
`currentUserId`, `devRoleOverride`, `loading`, `lastUpdated`, `activePage`, `appMenuOpen`,
`liveMessage`, `relativeSyncMinutes`, `systemsRetrying`, `outlookStatus`, `odooStatus`, `theme`,
`notifications`, `notifUnread`, `notifOpen`, `currentCompany`.

### Global data, App-owned (14)
`data`, `emailMode`, `customServices`, `accounts`, `roleList`, `auditEvents`, `pendingApprovals`,
`automations`, `automationBusy`, `engagements`, `odooData`, `odooLoading`, `odooError`,
`odooWarnings`.

### Shared overlay — TaskPanel (13)
`selectedTask` (set from 6+ sites across dashboard/projects/closings/insights/email,
`App.jsx:3200–6184`), `taskEvidence`, `liveTaskEvidence`, `taskEvidenceLoading`,
`taskMessageDraft`, `taskUpdateDraft`, `taskTab`, `taskExpanded`, `taskActionBusy`, `bulkSel`,
`bulkBusy`, `mention`, `taskEdits`.
→ **Extract as its own `TaskPanel` component**, not part of any single view. This is the strongest
candidate for its own domain context later (rule 1.1) since it is shared across 4 views.
`recurInterval`/`recurUnit` were previously listed here — they are **dead** (see below) and must
**not** be carried into the TaskPanel extraction (that would be a Rule 6 violation: dead code
riding in a move).

### Shared multi-view / overlay modal (4)
`engSetupModal` (projects/closings/crm), `selectedClientName` (projects/insights), `selectedEmail`
(dashboard/email), `inviteModal` (invite-client modal opened from multiple views, rendered as a
shell overlay). *(This atom was unaccounted in the first cut — its omission is why the earlier
buckets summed to 157, not 158.)*

### Auth flow (11)
`authView`, `inviteToken`, `inviteData`, `authPw`, `authPw2`, `authBusy`, `authError`,
`signinEmail`, `signinPw`, `signinError`, `signinUser`.

### ⚠️ Dead state (8) — finding
Each appears **only on its declaration line** (getter refs = 1, setter refs = 1; verified by
direct `grep` — e.g. `grep -cnE '\brecurInterval\b' src/App.jsx` → 1):

| Atom | Decl line |
|---|---|
| `crmNewLeadStageId` | 234 |
| `contactFilter` | 268 |
| `selectedContactId` | 269 |
| `progressSearch` | 677 |
| `expandedProjects` | 684 |
| `recurInterval` | 697 |
| `recurUnit` | 698 |
| `isEditingKpis` | 787 |

`recurInterval`/`recurUnit` (the "task-panel native recurrence draft") read as TaskPanel state
from their comment, but nothing consumes them — so they are dead, not TaskPanel. Dropping any of
these is a logic change, so per rule 6 they must **not** ride along in an extraction commit — flag
for one standalone dead-state cleanup commit. The pilot `lost` is unaffected.

### Derived layers (not `useState`, but load-bearing)
Two computed layers are recomputed inline each render and must be memoized in `App` and delivered
as props (rules 3 & 5):

- `coOpportunities` (`App.jsx:643`) — `odooData.opportunities.filter(inCompany)`, a new array each
  render. The pilot's shared slice.
- ~12 capability flags (`canManageContacts`, `canApproveTask`, `canAssignEmployees`, …) at
  `App.jsx:850–911`, derived from `currentUser` + the permission registry.

---

## Appendix A — ⚠️ SUPERSEDED (counting bug + invalid scope). See Appendix A′ below.

> **This script had a counting bug and, worse, answered a question it had no right to answer.**
>
> **The counting bug.** It did:
> ```js
> const hits = new Set([...occ(getter), ...occ(setter)]); hits.delete(declLine);
> d.extRefs = hits.size;                       // <-- union of getter AND setter refs
> ```
> Unioning getter and setter references conflates **"someone writes it"** with **"someone reads
> it"**. A write-only atom (setter called, getter never read) scores `extRefs > 0` and is filed
> **live**. `selectedCrmOpportunity` (setter at `:3586`, getter never read) scored `extRefs = 1`
> exactly this way. The union is also structurally blind to **setter-dead** atoms (read but never
> written → frozen at their initial value forever), which is how `activityClientSearch` shipped
> inside `ActivityView`. **Re-run with getter and setter counted separately, the same baseline
> `73df15d` yields 13 never-observed/frozen atoms, not 8.**
>
> **The invalid scope — the more important defect.** The script emitted a **"view-local"** verdict.
> It cannot: it measures *usage*, and "view-local" is a claim about *lifetime*, a runtime property no
> static reference count can observe. It was believed **because** it was mechanical and
> self-asserting. That is the root of all 11 shipped regressions. Appendix A′ is forbidden from
> emitting that verdict.

## Appendix A′ — corrected classification (usage + dead classes ONLY)

Run `node appendixA.mjs [gitRev]` from the worktree root (default: working tree). Fixes:

1. **Getter and setter references counted separately** → exposes `WRITE_ONLY` (written, never read)
   and `SETTER_DEAD` (read, never written), neither of which the union could see.
2. **Emits no lifetime verdict.** Usage-local atoms come out as `LIFETIME_UNDECIDED` for §4's
   decision procedure. The script asserts this by construction.
3. **View ranges derived from the file**, not hardcoded — so they track the tree instead of going
   stale (the ranges printed in §0 are `73df15d`'s and no longer match the file).
   > **Attribution correction (Auditor, §4 re-review).** An earlier draft of this list credited FIX #3
   > with catching `engDelete`. **It does not.** The end of each range is still computed as
   > *next start − 1*, so shell markup sitting between two blocks is still attributed to the preceding
   > view, and the script **still reports `engDelete [projects]`**. What actually catches it is
   > **FIX #4**: `deleteEngagement` (App body, `:533-542`) writes the atom, so it surfaces as
   > `shellRefs=5` → *not usage-local*. Credit the mechanism that does the work — a future reader must
   > not rely on derived ranges to catch a misfiling.
   >
   > **And note what neither fix catches:** an atom whose references sit **entirely inside a wrong
   > range with no shell refs** would be misfiled silently by both. Range attribution is a hint, not a
   > guarantee; only reading the block settles it. (`engDelete` was caught by a human read first — the
   > script's shell-ref flag corroborated it.)
4. **Shell *writers* break usage-locality too**, not just shell readers — the old rule's escape hatch
   ("view-local even when it also has shell hits") dismissed precisely App's global Escape chain,
   which reads *and writes* nine atoms. This is the check that carries FIX #3's claimed weight:
   `engDelete` (`shellRefs=5`) and `closingDrill` (`shellRefs=1 @ :538`) both surface through it.

### Re-run output — baseline `73df15d` (the same tree the original was run against)

```
useState atoms: 158
view blocks derived from file: 13

=== DEAD CLASSES — getter/setter counted SEPARATELY (the fix) ===
DEAD_BOTH_WAYS: 8
   crmNewLeadStageId, contactFilter, selectedContactId, progressSearch,
   expandedProjects, recurInterval, recurUnit, isEditingKpis
WRITE_ONLY: 3
   lastUpdated            L204   getterRefs=0 setterRefs=2
   notifUnread            L274   getterRefs=0 setterRefs=2
   selectedCrmOpportunity L663   getterRefs=0 setterRefs=1
SETTER_DEAD: 2
   activityClientSearch   L248   getterRefs=1 setterRefs=0
   teamAssignments        L671   getterRefs=1 setterRefs=0

OLD (union) method would report DEAD: 8
CORRECTED method reports never-observed/frozen: 13

=== USAGE — criterion (1) ONLY. Does NOT and CANNOT decide lifetime. ===
LIVE atoms: 145
  usage-local (1 view, 0 shell refs) : 23   -> LIFETIME_UNDECIDED
  1 view BUT shell refs              : 73   -> NOT usage-local by itself (the old escape hatch)
  multi-view                         : 13
  shell-only                         : 36
```

**What this shows.** The old "**view-local: 92**" was **23** atoms that are unambiguously usage-local
plus ~69 drawn from the **73** that are single-view *but shell-referenced* — i.e. the bucket was built
almost entirely out of the escape hatch. And usage was only ever criterion (1): of the 72 atoms in the
un-extracted views, **7 survive** the full definition (`docs/phase3-lifetime-reclassification.md`).

**One honest limit of the "73".** A shell reference is not automatically disqualifying: sometimes the
shell hit is the view's *own* handler that migrates with it (`chatInput`'s hits at `:1306/:1318` were
`sendChatMessage`, which did move). Sometimes it is genuine shell that never migrates (App's Escape
chain at `:726-747`, which serves every view). **The script cannot tell these apart** — so it prints
the offending shell line numbers and defers. Do not read "73" as "73 errors"; read it as *73 atoms
whose shell hits must each be judged*. (And note `chatInput` proves the deeper point: its handler
migrated, criterion (1) was arguably satisfiable — and it was **still** a regression, because
criterion (2) failed.)

### The script

Shipped as **`tools/appendixA.mjs`** (runnable, not just a listing — the original lived only in
this document, so nobody re-ran it):

```js
// Appendix A (CORRECTED) — Phase 3 state classification.
//
// FIX #1 — the counting bug. The original did:
//     const hits = new Set([...occ(getter), ...occ(setter)]); hits.delete(declLine);
//     d.extRefs = hits.size;
// It UNIONS getter and setter references into one "extRefs" number, conflating "someone writes
// it" with "someone reads it". A write-only atom (setter called, getter never read) therefore
// scores extRefs > 0 and is filed LIVE. That is exactly how selectedCrmOpportunity (setter at
// :3586, getter never read) scored extRefs=1 and was declared live, and why the 301c852 cleanup
// found 8 dead atoms instead of 13. Getter and setter refs are now counted SEPARATELY, which also
// exposes a class the union structurally CANNOT see: SETTER-DEAD atoms (getter read, setter never
// called -> frozen at its initial value forever, e.g. activityClientSearch).
//
// FIX #2 — scope. This script decides USAGE only (criterion 1). It MUST NEVER print "view-local".
// Lifetime (criterion 2) is a RUNTIME property; a static reference count cannot observe it.
// Everything usage-local is emitted as LIFETIME_UNDECIDED for §4's decision procedure to settle.
// Letting a script label atoms "view-local" is the original sin: it measured usage, was believed
// because it was mechanical, and shipped 11 regressions.
//
// FIX #3 — derived ranges. The original hardcoded view starts and used "start -> next start - 1",
// which swallows shell markup sitting between blocks (that is how engDelete, a shell overlay, was
// misfiled into projects). Ranges are derived from the file.
//
// FIX #4 — shell WRITERS break usage-locality too, not just shell readers. The old rule's escape
// hatch ("view-local even when it also has shell hits") dismissed precisely the App-body Escape
// chain, which reads AND writes nine of these atoms.
//
// Usage:  node appendixA-corrected.mjs [gitRev]     (default: working tree)
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";

const REV = process.argv[2] || null;
const src = REV
  ? execSync(`git show ${REV}:src/App.jsx`, { maxBuffer: 64 * 1024 * 1024 }).toString("utf8")
  : readFileSync("src/App.jsx", "utf8");
const lines = src.split(/\r?\n/);

const starts = [];
lines.forEach((ln, i) => {
  const m = ln.match(/activePage === "(\w+)"\s*&&/);
  if (m && /^\s*\{/.test(ln)) starts.push([m[1], i + 1]);
});
const mainEnd = lines.findIndex((l) => /^\s*<\/main>/.test(l));
const END = mainEnd > 0 ? mainEnd + 1 : lines.length;
const views = starts.map(([n, s], i) => ({ n, s, e: i + 1 < starts.length ? starts[i + 1][1] - 1 : END }));
const viewOf = (L) => views.find((v) => L >= v.s && L <= v.e)?.n ?? null;

const decls = [];
lines.forEach((ln, i) => {
  const m = ln.match(/const \[\s*(\w+)\s*(?:,\s*(\w+))?\s*\]\s*=\s*useState/);
  if (m) decls.push({ g: m[1], s: m[2] || null, line: i + 1 });
});

const W = "[A-Za-z0-9_$]";
const occ = (name) => {
  if (!name) return [];
  const re = new RegExp("(?<!" + W + ")" + name + "(?!" + W + ")");
  const h = [];
  lines.forEach((ln, i) => { if (re.test(ln)) h.push(i + 1); });
  return h;
};

for (const d of decls) {
  const gLines = occ(d.g).filter((L) => L !== d.line);
  const sLines = occ(d.s).filter((L) => L !== d.line);
  d.getterRefs = gLines.length;
  d.setterRefs = sLines.length;

  if (d.getterRefs === 0 && d.setterRefs === 0) d.klass = "DEAD_BOTH_WAYS";
  else if (d.getterRefs === 0) d.klass = "WRITE_ONLY";
  else if (d.setterRefs === 0) d.klass = "SETTER_DEAD";
  else d.klass = "LIVE";

  const all = [...new Set([...gLines, ...sLines])];
  d.views = [...new Set(all.map(viewOf).filter(Boolean))];
  const shell = all.filter((L) => viewOf(L) === null);
  d.shellRefs = shell.length;
  d.shellLines = shell.slice(0, 8);
}

const by = (k) => decls.filter((d) => d.klass === k);
const live = by("LIVE");
const usageLocal = live.filter((d) => d.views.length === 1 && d.shellRefs === 0);
const singleViewPlusShell = live.filter((d) => d.views.length === 1 && d.shellRefs > 0);
const multiView = live.filter((d) => d.views.length > 1);
const shellOnly = live.filter((d) => d.views.length === 0);

console.log(`REV: ${REV || "(working tree)"}`);
console.log(`useState atoms: ${decls.length}`);
console.log(`view blocks derived from file: ${views.length}`);
console.log("");
console.log("=== DEAD CLASSES — getter/setter counted SEPARATELY (the fix) ===");
for (const k of ["DEAD_BOTH_WAYS", "WRITE_ONLY", "SETTER_DEAD"]) {
  const g = by(k);
  console.log(`${k}: ${g.length}`);
  for (const d of g) console.log(`   ${d.g.padEnd(26)} L${String(d.line).padEnd(5)} getterRefs=${d.getterRefs} setterRefs=${d.setterRefs}`);
}
const oldWouldSee = decls.filter((d) => {
  const u = new Set([...occ(d.g), ...occ(d.s)]); u.delete(d.line); return u.size === 0;
});
console.log("");
console.log(`OLD (union) method would report DEAD: ${oldWouldSee.length}  -> ${oldWouldSee.map(d=>d.g).join(", ")}`);
console.log(`CORRECTED method reports never-observed/frozen: ${by("DEAD_BOTH_WAYS").length + by("WRITE_ONLY").length + by("SETTER_DEAD").length}`);
console.log("");
console.log("=== USAGE — criterion (1) ONLY. This script does NOT and CANNOT decide lifetime. ===");
console.log(`LIVE atoms: ${live.length}`);
console.log(`  usage-local (1 view, 0 shell refs) : ${usageLocal.length}  -> LIFETIME_UNDECIDED (see §4 procedure)`);
console.log(`  1 view BUT shell refs              : ${singleViewPlusShell.length}  -> NOT usage-local (old rule's escape hatch called these view-local)`);
console.log(`  multi-view                         : ${multiView.length}`);
console.log(`  shell-only                         : ${shellOnly.length}`);
console.log("");
console.log("--- single-view-but-shell-referenced: NOT movable (old rule got these wrong) ---");
for (const d of singleViewPlusShell) console.log(`   ${d.g.padEnd(24)} [${d.views[0]}] shellRefs=${d.shellRefs} @ ${d.shellLines.join(",")}`);
console.log("");
console.log(`ASSERT bucket sum == total: ${usageLocal.length + singleViewPlusShell.length + multiView.length + shellOnly.length + decls.filter(d=>d.klass!=="LIVE").length === decls.length ? "OK" : "FAIL"}`);
console.log(`ASSERT script emits no "view-local" verdict: OK (by construction)`);
```


Expected output (bucket counts and the assertion are exact; `by owner` keys print in Node
insertion order, i.e. by first declaration line, not by count):

```
PASS 1 naive view-local: 99
LOCAL 92
CHROME 16
DATA 14
TASKPANEL 13
AUTH 11
SHARED 4
DEAD 8
UNPLACED 0
by owner: { ai:3, dashboard:15, email:11, crm:16, activity:7, portal:2, contacts:6,
            projects:7, settings:13, org:4, closings:1, insights:6, lost:1 }
ASSERT total==158 && owner-sum==LOCAL && UNPLACED==0 : true
```

(Sorted by count for reading: crm 16 · dashboard 15 · settings 13 · email 11 · activity 7 ·
projects 7 · contacts 6 · insights 6 · org 4 · ai 3 · portal 2 · closings 1 · lost 1 = 92.)

**Reconciliation — why naive 99 ≠ final 92.** Pass 1 finds 99 atoms living in exactly one view
block. Curation moves **15 out** of view-local (they occupy one view block but are semantically
shared): `systemsRetrying, emailMode, outlookStatus, notifications, customServices, auditEvents,
pendingApprovals, automations, automationBusy, odooError, taskTab, taskExpanded, taskActionBusy,
bulkSel, bulkBusy`; and brings **8 in** (shell-rendered modals owned by one view):
`replyEmail, replyDraft, reminderDateTime, odooCrmEditingId, quickProjectForm, liveEmails,
showPreviousEmailThread, customKpis`. `99 − 15 + 8 = 92`. The two atoms the Auditor flagged —
`notifications` (the bell → CHROME) and `taskActionBusy` (→ TASKPANEL) — are in the "15 out" list,
so Pass 2 files them correctly.

---

## Appendix B — pilot extraction contract (`lost`)

When the pilot is greenlit, the extraction must match this exactly (behavior-preserving):

- New file `src/components/views/LostView.jsx`, wrapped in `React.memo`.
- Props: `opportunities` (the memoized `coOpportunities`). Nothing else shared is read.
- Local state inside `LostView`: `lostSearch` (`useState("")`).
- Actions via `useActions()`: `reopenLostLead`, `crmTagFor`.
- Move with the view: `exportLostCsv`, `fmtLE`, and the inline derivations listed in §3.
- `App` mounts it as `{activePage === "lost" && <LostView opportunities={coOpportunities} />}`.
- Certify with the §3 §6 procedure (unrelated 60s tick ⇒ no `LostView` re-render), accounting for
  the StrictMode double-render.
