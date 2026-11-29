# Phase 3 — §4 lifetime re-classification of the 8 un-extracted views

Companion to `docs/phase3-architecture.md` §4 (corrected). Produced by a 31-agent audit in which
**every `SAFE_TO_MOVE` claim was put through an independent adversarial refuter** — the asymmetric
direction, since a wrong "safe" ships a regression while a wrong "must survive" costs one free prop.
**15 claims were refuted and flipped to MUST_SURVIVE.**

## Headline

| | count |
|---|---|
| atoms re-classified (the 8 un-extracted views' share of the old "view-local 92") | **72** |
| genuinely `SAFE_TO_MOVE` | **7** |
| `MUST_SURVIVE` (App-owned, value+setter prop) | **62** (86%) |
| `DEAD` (cleanup commit, never folded into a move) | **3** |

**7 of 72 survive — 9.7%.** Under the old rule all 72 were "view-local" and slated to move into their
views. And even 7 overstates it: `emailBusy`/`odooCrmBusy` cannot physically travel without their
App-body handlers, so the atoms that move **unassisted** are just four — `selectedProjectId`,
`dashPanels`, `teamAssignments`, `portalUpdates`.

**11 of the 15 refutations turned on one of two systematic errors** (below), not on atom-specific
subtleties. The old rule didn't produce a few bad calls; it produced a bad *method*.

---

## The three systematic errors

### 1. The "overlay blocks navigation" exception is **pointer-only** — it never held

`.crm-modal-overlay` (`src/styles.css`, `position:fixed; inset:0; z-index:500`) does paint over
`.sidebar` (no z-index) and `.topbar` (z-index 15), and its backdrop `onClick` closes on
`e.target === e.currentTarget`. So **mouse** navigation with a modal open is impossible — which is
where the reasoning stopped.

But repo-wide grep finds **no focus trap, no `inert`, no `aria-modal`** anywhere. Sidebar nav items
are real `<button>`s that **precede every modal in DOM order**, and modals autofocus their first
input. Tab/Shift+Tab → Enter navigates with any modal open.

> **No modal in this app qualifies as "unreachable while navigating."** Any classification resting on
> that premise is void — including, on the already-shipped side, the earlier audit's clearing of
> `contacts`/`addContact`. That atom must be re-examined; the regression count of 11 is a **floor**.

### 2. A busy flag is a **double-submit guard**, not a label — and this one corrupts data

Every `disabled={xBusy}` gates a **non-idempotent POST/PATCH/DELETE**. The `finally` clears the
setter of the *unmounted* instance; the remount re-initializes to `false` and **re-enables the button
mid-flight**. "False at rest" is irrelevant where the in-flight value gates a mutation.

This is a **more severe class than lost UI state** — it writes wrong data to Odoo:

| atom | consequence if moved |
|---|---|
| `crmNewLeadBusy` | button re-enables mid-flight → **duplicate lead POSTed to Odoo** |
| `svcBusy` | **duplicate service template + duplicate CRM tag** |
| `crmEditBusy` | second PATCH, or a false "Failed to delete" on a delete that succeeded |

### 3. Several atoms were not **usage-local** either — §4's own criterion (1) was wrong

App's global Escape chain (`src/App.jsx:726-747`) is **shell** code with no `activePage` guard: it
**reads and writes** `crmNewLeadOpen`, `crmEditLead`, `crmDeleteLead`, `crmLostModal`, `dashPicker`,
`dashDrill`, `roleModal`, `tplModal`, `insightsEmpOpen`. Likewise `submitMarkLost` (`:1620-1644`) is
App-body and writes `crmEditLead`. The old rule's escape hatch — *"view-local even when it also has
shell hits"* — dismissed exactly these as "the view's own handlers." They are not.

> So the old rule broke **both** criteria, not just lifetime. Some refutations never needed a
> lifetime argument: App cannot call a setter for a `useState` declared inside the view, so the move
> is not merely wrong, it **does not compile** (`svcBusy`, whose writer `saveService` lives in App).

---

## Per-view verdicts

`(!)` = **fallback hazard**: a reset falls through a `|| list[0]`-style default, silently selecting
the **wrong record** rather than showing an empty state.

### crm — `src/App.jsx:4599-5312` — 16 atoms, **0 move**

| atom | verdict | if wrongly moved |
|---|---|---|
| `crmFilter`, `crmSearch` | MUST_SURVIVE | board un-filters; typed query empties |
| `crmViews` | MUST_SURVIVE | localStorage round-trip diverges when `setItem` throws (swallowed catch) → saved-view chips vanish in storage-restricted browsers |
| `crmViewInput` | MUST_SURVIVE | half-typed view name lost (inline toolbar, no overlay at all) |
| `crmNewLeadOpen` | MUST_SURVIVE | **shell reads/writes it** (`:743`, dep `:747`) |
| `crmNewLeadBusy` | MUST_SURVIVE | **duplicate lead POSTed to Odoo** |
| `crmNewLeadForm` (!) | MUST_SURVIVE | draft lost; Stage select shows first stage while `stageId===""` submits undefined → **wrong stage on server** |
| `crmNewLeadError` | MUST_SURVIVE | failure message never appears |
| `crmEditLead` | MUST_SURVIVE | shell `:742`/`:747`; `submitMarkLost` writes `:1635` |
| `crmEditForm` | MUST_SURVIVE | blank form under a real lead title; save PATCHes company/email/phone/notes to `""` → **wipes contact data** |
| `crmEditBusy` | MUST_SURVIVE | second PATCH / false delete error |
| `crmEditError` | MUST_SURVIVE | validation error silently disappears |
| `crmDeleteLead` | MUST_SURVIVE | shell `:741`; stacks with `crmEditLead` → one Esc closes both |
| `crmLostModal` | MUST_SURVIVE | shell Esc `:740`; typed revenue/reason/notes lost |
| `lostReasons` | MUST_SURVIVE | re-fetch per visit; `.catch(()=>{})` leaves the dropdown **permanently empty** |
| `crmWonToast` | MUST_SURVIVE | cleared by a 6s timeout, not modal-gated → Won confirmation destroyed |

### dashboard — `src/App.jsx:2874-3676` — 16 atoms, **3 move**, 3 dead

| atom | verdict | note |
|---|---|---|
| `selectedProjectId` (!) | **SAFE_TO_MOVE** | already nulled every nav (`:954`) — **but see the binding condition below** |
| `dashPanels` | **SAFE_TO_MOVE** | initializer is the exact inverse of both setters |
| `odooCrmBusy` | **SAFE_TO_MOVE** | (see the busy-flag caveat — consider MUST_SURVIVE) |
| `dashCards` (!) | MUST_SURVIVE | the initializer's `&& s.length` gate is **not** the inverse of `persistDashCards([])`: remove all cards → returning **repopulates 10 defaults**; state and storage disagree |
| `dashPicker`, `dashDrill` | MUST_SURVIVE | shell Esc `:732-733` |
| `odooCrmForm` | MUST_SURVIVE | half-typed opportunity wiped (inline form, nav fully clickable) |
| `odooCrmEditingId` | MUST_SURVIVE | picks PATCH vs POST → splitting it from `odooCrmForm` sets a **POST-instead-of-PATCH duplicate trap** |
| `odooCrmMessage` | MUST_SURVIVE | sticky banner, no auto-clear → user believes a failed save succeeded |
| `quickTaskForm` (!) | MUST_SURVIVE | draft wiped **and** falls through to `projectsWithTasks[0]` → task filed against the **wrong project** |
| `dashEdit` | MUST_SURVIVE | edit mode drops mid-rearrange |
| `emailItems` | MUST_SURVIVE | **not usage-local** — email view + COO/HR KPIs read it |
| `customKpis`, `quickProjectForm`, `selectedCrmOpportunity` | **DEAD** | cleanup commit |

**Binding condition on `selectedProjectId`:** the `:948-959` effect also fires on
`currentUserId`/`devRoleOverride` **without navigation**, and a persona switch does not unmount the
view. Port that reset as an effect keyed `[currentUserId, devRoleOverride]` (or remount via `key`),
or a DEV persona switch leaves the previous persona's project selected and the `|| projectsWithTasks[0]`
fallback resolves it to the **wrong record**.

### settings — `src/App.jsx:5910-6231` — 13 atoms, **2 move**

Doc's stated range `6387-6708` is the stale `73df15d` baseline.

| atom | verdict | note |
|---|---|---|
| `emailNotif` | **SAFE_TO_MOVE** | write-through localStorage, 2 refs |
| `emailBusy` | **SAFE_TO_MOVE** | but its handler owns 3 MUST_SURVIVE atoms → cannot travel alone |
| `emailCfg` | MUST_SURVIVE | loaded once by a `[]` effect → **the whole SMTP card disappears** until a browser reload |
| `notifPrefs` | MUST_SURVIVE | **not usage-local — belongs in CHROME**: the topbar bell reads it via `notifPrefAllows` |
| `roleModal` | MUST_SURVIVE | shell Esc `:729` |
| `svcEditing` (!) | MUST_SURVIVE | it is the **PUT-vs-POST discriminator** → save **duplicates the service + CRM tag** |
| `svcForm`, `svcError`, `svcBusy` | MUST_SURVIVE | `saveService` is App-body and owns all three (`svcBusy`'s setter is literally unreachable from App if moved) |
| `emailPass` | MUST_SURVIVE | the server never echoes it back → save silently sends no `pass` and looks successful |
| `emailMsg` | MUST_SURVIVE | sticky failure message lost |
| `auditSearch`, `auditCat` | MUST_SURVIVE | filter empties, 300 rows return |

### email — `src/App.jsx:4449-4597` — 11 atoms, **0 move**

The most misfiled list. The reply and reminder modals are **shell chrome** (`:2713-2782`), reachable
from the shared `selectedEmail` overlay — they do not belong to EmailView at all, and neither does
`showPreviousEmailThread` (**zero refs in the block**; all refs are shell).

| atom | verdict | note |
|---|---|---|
| `emailFilter` | MUST_SURVIVE | genuinely usage-local; chip resets to "All" |
| `replyEmail`, `replyDraft` | MUST_SURVIVE | shell-rendered; hand-edited draft replaced by a regenerated one |
| `reminderEmail`, `reminderDateTime` | MUST_SURVIVE | shell form → reminder never created |
| `emailReminders`, `emailDrafts` | MUST_SURVIVE | App-body writers; `saveJsonList` has no try/catch while `loadJsonList` swallows to `[]` |
| `liveEmails` | MUST_SURVIVE | **not usage-local** — dashboard KPIs read it; loader keyed `[emailMode]` |
| `liveEmailLoading`, `liveEmailError` | MUST_SURVIVE | sole writer is an App-body effect → "Outlook session expired" banner **gone forever** |
| `showPreviousEmailThread` | MUST_SURVIVE | zero refs in the block — misfiled |

### projects — `src/App.jsx:3677-4011` — 7 atoms, **0 move**

**Correct the block range**: the doc says `3715-4193`. The old script's *start → next-start−1* rule
swallowed the shell modals at `4013-4050`, which is why `engDelete` was filed here.

| atom | verdict | note |
|---|---|---|
| `clientSearch` | MUST_SURVIVE | same shape as `orgSearch`, kept App-owned after measurement |
| `teamAssignDraft` | MUST_SURVIVE | cleared **inside the try after the awaits** — a failed save deliberately preserves it |
| `namedTemplates` | MUST_SURVIVE | fetched once at App mount; a view copy re-fetches with an empty-state flash (**the exact case that BLOCKed contacts**) → "No templates yet" looks like deletion |
| `tplModal` | MUST_SURVIVE | shell Esc `:731` |
| `projectServiceTab` | MUST_SURVIVE | land on the 1st tab, not the one you left |
| `teamAssignBusy` | MUST_SURVIVE | writer is App-body |
| `engDelete` | MUST_SURVIVE | **misclassified — zero refs in the block.** Its JSX is a shell overlay owned by `engSetupModal`, opened from **crm and closings**. Moving it → Closings/CRM users get **no confirm dialog** on "Delete engagement" |

### insights — `src/App.jsx:5317-5907` — 6 atoms, **1 moves**

| atom | verdict | note |
|---|---|---|
| `teamAssignments` (!) | **SAFE_TO_MOVE** | zero writers repo-wide; synchronous lazy re-read → the fallback cannot misfire because the value cannot change |
| `insightsTab` (!) | MUST_SURVIVE | **shell setter**: the legacy `progress`→Delivery route effect → the `/progress` deep-link lands on the **wrong tab** |
| `calOffset` | MUST_SURVIVE | calendar snaps back to the current month |
| `workloadCap` | MUST_SURVIVE | resets to 10 → people **falsely flagged over capacity** |
| `insightsEmpOpen` | MUST_SURVIVE | shell Esc `:738` |
| `overduePrioFilter` | MUST_SURVIVE | Critical filter silently widens to all priorities |

### portal — `src/App.jsx:4157-4329` — 2 atoms, **1 moves**

| atom | verdict | note |
|---|---|---|
| `portalUpdates` | **SAFE_TO_MOVE** | already forced to `[]` on every nav away by its own loader; card gated on `.length > 0`, no spinner → no new flash |
| `portalNote` | MUST_SURVIVE | inline editor, no overlay; client's typed update destroyed. Already reachable in DEV via the persona switcher |

### closings — `src/App.jsx:4330-4448` — 1 atom, **0 move**

| atom | verdict | note |
|---|---|---|
| `closingDrill` | MUST_SURVIVE | `.cmx-drill` is an **inline flow panel** — no position, no z-index, no overlay; non-null at rest after any drill-in; the nav effect omits it. (Independently confirms the standing finding.) |

---

## Newly-suspected DEAD atoms — cleanup commit only

Method: enumerated every `useState` in `src/App.jsx` + `src/components/views/*.jsx` and counted
word-boundary refs repo-wide for **each getter and each setter separately**.

**I re-verified each of these directly** (the workflow's claims, checked by hand). The verification
**refines** them into two tiers of very different strength — a distinction that matters, because a
deletion commit is only as safe as its weakest link:

**Tier 1 — directly write-only.** The getter appears *nowhere* outside its own declaration. Cheap to
re-verify, hard to get wrong:

| atom | decl | getter-only refs | setter refs | note |
|---|---|---|---|---|
| `lastUpdated` | `App.jsx:208` | **0** | 3 | writers at `:1094`, `:1367` (Odoo refresh) |
| `notifUnread` | `App.jsx:273` | **0** | 3 | writers at `:1554`, `:1565`; the badge uses `visibleNotifs.filter(n => !n.read).length` instead |
| `selectedCrmOpportunity` | `App.jsx:666` | **0** | 2 | set at `:3586`, never read — the "View" button is **already** a no-op |

**Tier 2 — chain-dead (weaker).** The getter *is* read; the claim is that its **readers are themselves
unused**. Multi-hop and therefore fragile — each hop must be re-verified before deleting:

| atom | decl | the chain | verified |
|---|---|---|---|
| `customKpis` | `App.jsx:793` | `customKpis` → `rawDisplayedKpis` `:934` → `displayedKpis` `:935` → `roleKpiMap` `:2165` → `employeeDisplayedKpis` `:2201` → **∅** | 4 hops. `employeeDisplayedKpis` has exactly **1 ref** (its own decl); `roleKpiMap` only `:2165`/`:2201`. All 4 KPI writers (`:973/:979/:994/:1003`) also have zero call sites. |
| `quickProjectForm` | `App.jsx:704` | read at `:1912-1916` inside `addQuickProject` `:1905` → **∅** | `addQuickProject` has **zero call sites** (the block's quick-add form is `onSubmit={addQuickTask}`) |

**Setter-dead — a third class the old method cannot see at all:**

| atom | decl | evidence |
|---|---|---|
| `activityClientSearch` | `ActivityView.jsx:21` | `setActivityClientSearch` has **zero call sites repo-wide** — the only setter in the codebase with none. The getter *is* read (`:106`), so a reference-count grep passes it. Permanently `""` → the picker filter is a guaranteed no-op. **Already shipped inside the extracted view.** |

> ⚠️ **Tier 2 and the Tier-1 pair look like unfinished features, not debris.** `customKpis`' chain
> terminates in `roleKpiMap`, which carries an in-code note that **CFO KPIs will be wired to
> QuickBooks** once that integration is live (`cfo: []` is deliberately empty). `lastUpdated` and
> `notifUnread` both have **live writers on real data** (the Odoo refresh; the notifications fetch).
> Deleting these removes scaffolding someone is planning to use. **Confirm intent with the product
> owner before any deletion** — this is a product call, not a cleanup call.

> **Appendix A has a counting bug.** A case-sensitive grep for `selectedCrmOpportunity` does **not**
> match `setSelectedCrmOpportunity` (capital `S`), so the script scored it `extRefs=1` and filed it
> **live**. Any dead-state pass must count getter and setter references **separately**. This is why
> the `301c852` cleanup found 8 and not 13.

`teamAssignments` (`:674`) is related but distinct: **live** (read at `:5780`) yet with no setter and
no writer of `kz-team-assignments` anywhere in `src/` or `server/`. **Do not delete it**, and do not
convert it out of `useState` inside a move commit (Rule 6).

> **`lastUpdated` and `notifUnread` need a product decision, not a cleanup.** Both are provably
> write-only today, but each has **live writers wired to real data** (the Odoo refresh; the
> notifications fetch). That reads like an **unfinished feature**, not debris. Confirm intent before
> deleting.

---

## Per-view extraction guidance

- **crm** — effectively a props-passing exercise; all 16 stay App-owned. `submitMarkLost` closes over
  `crmLostModal` **and** `crmEditLead`. `crmNewLeadOpen`/`crmEditLead`/`crmDeleteLead`/`crmLostModal`
  keep their branches in App's Esc chain **in that exact precedence order** — never register a second
  keydown listener in the view. `lostReasons` keeps its `[]`-dep loader in App.
- **dashboard** — move `dashPanels` (with its persist/move helpers), `odooCrmBusy`, and
  `selectedProjectId` (**subject to the persona-reset condition above**). `dashCards` stays with
  `persistDashCards`/`resetDashCards` (which writes both card atoms — keep them together).
- **settings** — the heaviest props load. `saveService` and `saveEmailCfg` each close over 3–4
  MUST_SURVIVE atoms → both stay App-side via ActionsContext, dragging `svcBusy`/`emailBusy` with
  them regardless of lifetime verdict. **`notifPrefs` moves to the CHROME bucket, not settings.**
  Only `emailNotif` genuinely leaves.
- **email** — the smallest real extraction. The reply/reminder modals and `showPreviousEmailThread`
  are **shell chrome and must be re-filed out of this view**. The `[emailMode]` loader stays in App
  (`liveEmails` feeds the dashboard).
- **projects** — nothing moves. Fix the block range to `3677-4011` and re-file `engDelete`.
- **insights** — `teamAssignments` moves; everything else is props.
- **portal** — the cleanest: `portalUpdates` moves with its loader (becoming a mount effect with
  `roleKey`/`opportunities` as deps-from-props). `portalNote` stays as a value+setter pair.
- **closings** — a pure JSX move with `closingDrill` as a value+setter prop. `deleteEngagement` writes
  `closingDrill` **and** owns `engDelete` → stays App-side via ActionsContext, serving
  crm/projects/closings alike.

---

## Explicitly unresolved

1. **The 92 → 72 split is inferred, not counted.** The other 20 are *assumed* to be the five
   extracted views' atoms. Re-run Appendix A against `73df15d` before quoting "20". The 9.7% figure
   is over the 72 actually examined and does not depend on this.
2. **The shipped views were not re-audited against these three systematic errors.** `crmViews`-style
   localStorage divergence, pointer-only overlay reasoning, and busy-flag-as-guard all apply
   mechanically to `lost`/`activity`/`ai`/`contacts`/`org`. `activityClientSearch` is proof the bucket
   already shipped at least one atom nobody checked. **The 11 confirmed regressions are a floor.**
3. **`odooCrmBusy` and `emailBusy` survived on a *narrower* standard than `svcBusy`/`crmEditBusy`
   fell to.** All four are `disabled=` guards on mutations; the survivors' refuters accepted "false at
   rest", the others' looked at what the guarded request does. **Recommendation: adopt one rule —
   every busy flag gating a POST/PATCH/DELETE is MUST_SURVIVE.** Costs two free props, removes the
   inconsistency, and eliminates a duplicate-write risk.
4. **`emailReminders`/`emailDrafts` lifetime not precisely resolved** — criterion (1) was decisive, so
   (2) was not needed. Residual: `saveJsonList` has no try/catch while `loadJsonList` swallows to
   `[]`, so a failed `setItem` silently diverges state from storage. Same shape as `crmViews`.
5. **`.crm-modal-overlay` line numbers drift** between `4534-4539` and `4665-4670` (different tree
   states). The declaration and values agree; re-grep before citing.
