# Builder Evidence Package — `contacts` (Phase 3 view #4)

## 0. Identity

- **View:** `contacts` (Client Contacts directory)
- **Branch / worktree:** `refactor/split-app-jsx` in `.claude/worktrees/refactor-rebase`
- **Commits under review:** `a9bc7ec` (the extraction) + **`0faf2ec`** ("Fix contacts caching
  regression: lift clientContacts to App-owned prop"). **Verify at tip `0faf2ec`** — `a9bc7ec` alone
  had a caching regression the Auditor BLOCKed (§8). Fixed forward, not amended.
- **New file:** `src/components/views/ContactsView.jsx`
- **Served tree:** verified on a worktree-served Vite (`:5175`, worktree @ `0faf2ec`, API proxied to
  `:5000`), signed in as admin. NOT the `:5174` main checkout.

> **Design note (the fork — resolved).** `clientContacts` was App-session-cached via an
> `activePage`-keyed effect. v1 (`a9bc7ec`) full-moved it into the view, which reset it on unmount ⇒
> reloaded on every revisit — a measured UX regression (§8). The resolution is neither "full move"
> nor "hybrid" but the **third path**: `clientContacts` (+ `contactsLoading`/`contactsError`) is
> App-owned **DATA** delivered to the view as a **prop** (the `odooData` pattern, Rule 3), with its
> loader `loadClientContacts` and the load-effect kept in App. That keeps §3 satisfied (the view
> owns its UI state + the `submitAddContact`/`deleteContact` mutation handlers + all render logic;
> the data is a shared App slice + its loader, not orphaned symbols) **and** preserves the
> cross-navigation cache. See §8.

---

## 1. Pure-move proof — PASS (two named changes at tip `0faf2ec`)

Regions moved: the block body (orig `9568395:src/App.jsx` 4098–4216), the three handlers
(~369–413), `canManageContacts` (~870), the load effect (~1217–1221).

```
git show 9568395:src/App.jsx | sed -n '4098,4216p' > /tmp/o.txt   # body
awk '/const q = contactSearch.trim/{f=1} f{print} /^    <\/section>/{if(f)exit}' \
    src/components/views/ContactsView.jsx > /tmp/n.txt
diff -w /tmp/o.txt /tmp/n.txt      # → empty apart from IIFE-vs-component `);` wrapper (pure move)
# handlers diff -w → the ONLY code delta is deleteContact's x-actor-name line (named change #1)
```

**Named changes at the fixed tip `0faf2ec` (the only code deltas from the original view logic):**
1. `deleteContact` `x-actor-name`: `currentUser.name` → `currentUserName` prop. Same value.
2. `canManageContacts`: `currentUser.roleKey` → `roleKey` prop; moved into the view. Same role list.

The moved body + `submitAddContact`/`deleteContact` are byte-identical (diff -w) apart from #1.
`loadClientContacts` and the load-effect are **back in App byte-identical** (v1's effect
adaptation is reverted), and `clientContacts`/`contactsLoading`/`contactsError` are App state again
(delivered as props) — so v1's "load-effect guard/deps" and "caching-lifecycle" named changes **no
longer exist**. The only App-side change vs. the original is that the 3 data atoms + loader are
untouched, while the view's UI state + mutation handlers + `canManageContacts` moved out; the mount
passes the 3 data props; and `loadClientContacts` is added to the actions bag.

---

## 2. Zero-dangling-reference proof — PASS

```
grep -rnE "\b(clientContacts|contactsLoading|contactsError|contactSearch|selectedCompanyKey|addContact|setAddContact|loadClientContacts|submitAddContact|deleteContact|canManageContacts)\b" src/App.jsx
#   → only the 2 relocation comments; no live reference. Setters (setAddContact, …) fully gone.
grep -rn "<ContactsView\|import ContactsView" src/
#   App.jsx:54   import
#   App.jsx:4047 mount: {activePage === "contacts" && <ContactsView currentCompany=… roleKey=… currentUserRecordId=… currentUserName=… />}
```
Repo-wide (src/ + server/) each moved symbol is contacts-only — 0 uses by any other view or global
handler. **`addContact` is NOT in App's global Escape/keydown handler** (that handler is
byte-identical pre/post extraction and never referenced it) — so, unlike `activity`, no Escape-close
relocation was needed.

---

## 3. Completeness proof — PASS

Every contacts-only symbol moved: the 6 atoms (`clientContacts`, `contactsLoading`, `contactsError`,
`contactSearch`, `selectedCompanyKey`, `addContact`), the 3 handlers (`loadClientContacts`,
`submitAddContact`, `deleteContact`), `canManageContacts`, and the load effect. Nothing contacts-only
is left in App (that would be a §3 BLOCK — which is why the full move was chosen over the hybrid).
Shared reads that stayed in App and arrive as props/context: `currentCompany`, `currentUser.{id,
roleKey, name}`, `setLiveMessage`.

---

## 4. Context-wiring proof — PASS

- **Props (all primitives ⇒ memo-stable):** `currentCompany` (company id), `roleKey`,
  `currentUserRecordId` (`currentUser.id`), `currentUserName` (`currentUser.name`).
- **Action:** `setLiveMessage` via `useActions()` (throws if no provider).
- **Memo check:** ContactsView consumes exactly those 4 props + `setLiveMessage` — not a container
  object. Confirmed bailing live in §6.

---

## 5. Rendered-parity proof — PASS (a POPULATED path)

Verified live on `:5175` @ `a9bc7ec`, admin, on **Client Contacts** — the test Odoo returned data,
so this exercises a populated path (a first for these extractions):
- The moved **load effect fired**, `loadClientContacts` fetched, and the grouping logic rendered:
  header "Client Contacts", "0 companies · 1 contacts", the contact row, and the detail pane.
- **Search filter works:** typing " zzz" filtered the list to 0 rows and showed "No matches." —
  the `contactSearch` → `gFiltered` path runs in the extracted view.
- **Console clean** (0 errors) on a fresh reload.
- Not exercised: Add/Edit/Delete mutations (present; would hit Odoo writes). They are byte-identical
  moves (§1) so parity by construction.

---

## 6. Re-render proof — spot-check (my call, stated) — PASS

**My call:** in the full-move design `clientContacts` is *local*, so ContactsView takes **no shared
memoized slice** — only primitive props. There is no referential-churn risk, so a §6 spot-check
suffices (a full render-count table would add nothing). Measured live (`console.count`, since
removed; StrictMode-doubled):

| Action | ContactsView counter | Reading |
|---|---|---|
| Mounted + load cascade settled | **8** | mount → loading → data → done |
| **Toggle theme** (unrelated App state → `data-theme="dark"`) | **8 → 8 (+0)** | **bailed** |
| Type in contact search (its own state) | **8 → 10 (+2)** | re-renders on its own state |

---

## 7. Independent adversarial review

Beyond my own proofs, a 3-lens skeptic review (workflow, run against `9568395` vs the new tree)
independently checked the extraction:
- **pure-move lens — PASS, 0 findings.** Only the 4 disclosed deltas; derivation internals
  character-for-character identical.
- **dangling-completeness lens — PASS, 0 findings.** No live refs in App; all symbols contacts-only;
  global Escape handler byte-identical and never referenced `addContact`; mount props match exactly.
- **behavior-diff lens — PASS.** The caching lifecycle is the only runtime difference; the effect
  dep change is value-preserving (mount always runs the effect; id-dep unchanged mid-session; no
  missed/double/wrong-role load); memo boundary sound. **One nit:** the `currentUserId` prop name
  collided with App's `currentUserId` state — **fixed** pre-commit (renamed `currentUserRecordId`).

---

## 8. Caching regression found in audit, and fixed (`0faf2ec`)

**What the Auditor caught (correctly).** v1 (`a9bc7ec`) full-moved `clientContacts` into the view,
making it view-local. My §1–§6 proofs all passed and I reasoned the resulting reload was benign —
it was not. The Auditor **watched a revisit** and measured the painted frames: 37ms a *false* "No
client contacts yet", 65ms "Loading contacts from Odoo…", 815ms the data. Every return to Contacts
became an empty-flash + ~750ms reload, versus instant-from-cache before. **Lesson: parity-by-
construction covers *data* parity, not *UX* parity; a caching-lifecycle change is invisible to a
render-count check — only watching a revisit catches it.**

**The fix (`0faf2ec`) — the clean third path.** `clientContacts`/`contactsLoading`/`contactsError`
are App-owned DATA delivered as props (the `odooData` pattern); `loadClientContacts` + the
load-effect stay in App (exposed via ActionsContext for the view's mutations). §3 stays satisfied
(the view owns UI state + mutation handlers + render; the data is a shared App slice + loader), and
the cross-navigation cache is back. Also seeded `contactsLoading = true` so the first paint shows
"Loading…" not a false "No contacts" flash.

**Reproduce (a MutationObserver over `.main` during navigation, on `:5175` @ `0faf2ec`):**

| Scenario | Frame sequence (state @ ms) | vs. v1 (BLOCKed) |
|---|---|---|
| First visit | "Loading contacts from Odoo…" @45 → **DATA** @961 | v1: false "No contacts" @37 → Loading @65 → data @815 |
| **Revisit** (leave → return) | **DATA @37, instant** — `anyLoadingOrEmptyFlash: false` | v1: false "No contacts" @37 → Loading → data @815 |

The revisit now shows the data with **no empty-flash and no reload**, matching the pre-extraction
UX — the Auditor's re-audit bar. Console clean throughout.

---

## Self-certification

- [x] §1–§4 reproducible (diff -w, greps) at tip `a9bc7ec`; independently re-verified by 3 adversarial lenses.
- [x] Served tree = worktree @ `a9bc7ec`, not `:5174`.
- [x] Four named changes disclosed (§1); the design fork (full move vs hybrid) reasoned and stated.
- [x] No contacts-only symbol left in App (§3); `addContact` not in the global Escape handler (§2).
- [x] View consumes specific primitive props, not a container (§4).
- [x] §5 verified on a **populated** path (data render + search filter) with a clean console.
- [x] §6 spot-check demonstrated live; the reduced scope is stated and justified (no shared slice).
- [x] The one adversarial-review nit (prop-name collision) was fixed before commit.
