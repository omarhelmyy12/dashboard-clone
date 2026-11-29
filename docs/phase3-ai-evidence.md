# Builder Evidence Package — `ai` (Phase 3 view #3)

## 0. Identity

- **View:** `ai` (Kozman AI chat)
- **Branch / worktree:** `refactor/split-app-jsx` in `.claude/worktrees/refactor-rebase`
- **Commit under review:** `bb4baef` ("Extract ai chat view into AiView (Phase 3 view #3)")
- **New file:** `src/components/views/AiView.jsx`
- **Served tree:** verified on a **worktree-served** Vite (`:5175`, serving the worktree at
  `bb4baef`, API proxied to `:5000`). NOT the `:5174` main checkout. Signed in as admin.

> **Classification:** a plain **leaf** — no side effect, no cross-cutting reference (contrast
> `activity`, whose modal was wired into App's global Escape handler). See §2.

---

## 1. Pure-move proof — PASS (one named wiring change; stub moved as-is)

Three regions moved: the view body (was App.jsx 6032–6086), `sendChatMessage` (was 1323–1364),
and the ai-only helper `getSuggestedPrompts` (was 85–87). The `messages` welcome-message initial
state (was 790–802) moved verbatim.

```
# BODY: original block vs AiView body
git show c596b77:src/App.jsx | sed -n '6032,6086p' > /tmp/bo.txt
awk '/<section className="chat-page">/{f=1} f{print} /^    <\/section>/{if(f)exit}' \
    src/components/views/AiView.jsx > /tmp/bn.txt
diff -w /tmp/bo.txt /tmp/bn.txt
#   → exactly TWO lines differ, both `currentUser.roleKey` → `roleKey`:
#     - getSuggestedPrompts(currentUser.roleKey)  → getSuggestedPrompts(roleKey)
#     - placeholder={currentUser.roleKey === "odoo_user" ...}  → placeholder={roleKey === ...}

# HANDLER: sendChatMessage original vs AiView → diff -w empty (byte-identical)
# HELPER : getSuggestedPrompts → byte-identical
```

**Named change (the only one):** `currentUser.roleKey` → `roleKey` (a **primitive prop**). The
whole `currentUser` object isn't needed and would be a fresh reference each render (defeating
`React.memo`); the role string is memo-stable.

**STUB MOVED AS-IS (explicit, per the kickoff):** `sendChatMessage` still `fetch`es
`POST /nexora-ai/chat` **unchanged**. That endpoint is a server-side stub (the AI isn't wired to
Odoo yet — a logged backlog item). This extraction is a pure *structural* move of a currently-inert
feature; it does **not** wire, fix, or alter the stub's behavior (that would be scope creep, a
separate task).

Also (established pattern): `setLiveMessage` reaches the handler via the stable `ActionsContext`
(already in the bag from `activity`, `App.jsx:653/659`); no actions-bag change was needed.

---

## 2. Zero-dangling-reference proof — PASS

Every moved atom was grepped **repo-wide** after removal (the `activity` lesson: the block boundary
is not the reference boundary):

```
grep -rnE "\b(chatInput|chatBusy|setChatInput|setChatBusy|setMessages|sendChatMessage|getSuggestedPrompts|suggestedPromptsByRole)\b" src/App.jsx
#   → only the 4 relocation comments (App.jsx:86, 209, 788, 1309). No LIVE reference.
grep -rn "<AiView\|import AiView" src/
#   App.jsx:53   import
#   App.jsx:5977 mount: {activePage === "ai" && <AiView roleKey={currentUser.roleKey} />}
```

- The `messages` **state** (ai chat) has no live refs in App. The remaining `messages` strings are
  `liveTaskEvidence.messages` — a **property key on a different state object** (the task panel), not
  the moved state.
- The now-unused `suggestedPromptsByRole` import was removed from App's `lib/constants` import (it
  was used only by the moved `getSuggestedPrompts`).
- **No cross-cutting references.** Unlike `activity`, none of the 3 atoms is wired into a global
  handler or effect — `ai` is a self-contained leaf.

---

## 3. Completeness proof — PASS

| Symbol | Kind | Only `ai` uses it? | Now lives in | Evidence |
|---|---|---|---|---|
| `chatInput`, `chatBusy`, `messages` | local state (3) | yes | AiView (`useState`) | grep §2: no live refs in App |
| `sendChatMessage` | handler | yes | AiView | closes over the 3 atoms; posts to the stub as-is |
| `getSuggestedPrompts` | helper | yes | AiView | called only from the ai block |
| `roleKey` (`currentUser.roleKey`) | shared | no | **stays in App**, passed as a primitive prop | used by many views |
| `setLiveMessage` | action | no (shared) | **stays in App**, via ActionsContext | 112 callers |

Every ai-only symbol moved (including the helper — leaving it in App would be incomplete). The two
that stayed are genuinely shared and arrive via a prop / the actions context.

---

## 4. Context-wiring proof — PASS

- **Prop:** `roleKey` (a string). Referentially stable ⇒ `React.memo` bails on unrelated renders.
- **Action:** `setLiveMessage` via `useActions()` (throws if no provider — loud, not silent).
- **Memo check:** AiView consumes exactly `{ roleKey }` + `{ setLiveMessage }` (context) — not a
  container object. Confirmed live in §6.

---

## 5. Rendered-parity proof — PASS

Verified live on `:5175` @ `bb4baef`, signed in as admin, navigating to **Kozman AI**:
- Renders `<section class="chat-page">`: the welcome assistant message, **3 suggested-prompt
  buttons** (so `getSuggestedPrompts(roleKey)` resolved for the admin role), and the composer input
  + send button — identical to before extraction. **The populated path renders here** (the welcome
  message is initial state), a step beyond the empty-state-only checks of `lost`/`activity`.
- **Console clean:** fresh reload reports **zero** errors.

Not exercised: actually *sending* a message (which would hit the stubbed `/nexora-ai/chat`). Per the
kickoff, the stub moves as-is and is out of scope to exercise; `sendChatMessage` is a pure move (§1)
so its behavior is unchanged.

---

## 6. Re-render proof — spot-check (my call, stated) — PASS

**My call:** `ai`'s wiring is the *established* memo pattern but simpler than `lost`/`activity` —
its only prop is a **primitive** (`roleKey`), so there is no memoized-array-slice referential-churn
risk. A §6 **spot-check** is sufficient; a full render-count table adds nothing.

Instrument (temporary, since removed): `console.count` in AiView's render path.

| Action | AiView counter | Reading |
|---|---|---|
| Mounted on Kozman AI (baseline) | **2** | rendered once (×2 StrictMode) |
| **Toggle theme** (unrelated App state; App flipped to `data-theme="dark"`) | **2 → 2 (+0)** | **bailed** |
| Type into the composer (its own `chatInput`) | **2 → 4 (+2)** | re-renders on its own state |

AiView ignored the unrelated App re-render (props/actions referentially unchanged) and re-rendered
only on its own local state. Memo boundary intact.

---

## Self-certification

- [x] §1–§4 reproducible (diff -w, greps) at tip `bb4baef`.
- [x] Served tree = worktree @ `bb4baef` (§0), not `:5174`.
- [x] One named wiring change disclosed (§1: `roleKey` prop); stub explicitly moved as-is, not fixed.
- [x] Every moved atom grepped repo-wide; no cross-cutting reference; no dead state carried (Rule 6).
- [x] Hooks are at the top of the component, above any return (no early-return trap).
- [x] §5 render + console clean verified in the served tree (populated path rendered).
- [x] §6 spot-check demonstrated live; the reduced scope (spot-check vs full table) is stated and
      justified (leaf view, primitive prop).
