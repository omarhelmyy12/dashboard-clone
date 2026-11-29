# Phase 3 — `ai` revisit data-loss fix: evidence package

Commit **fa7b7ad** on `refactor/split-app-jsx`. Fixes a **live data-loss regression** shipped by
`bb4baef` (view #3 `ai`), which the Auditor PASSed. Not a new extraction — a targeted fix to one.

## §0. The defect

Navigating away from Kozman AI and back **destroyed the entire chat conversation**, resetting to the
welcome message. No persistence layer exists, so the thread was unrecoverable. Same mechanism also
lost a half-typed question and dropped an in-flight answer (the post-`await` `setMessages` landed on
an unmounted component).

**Cause.** `bb4baef` moved `messages`/`chatInput`/`chatBusy` + `sendChatMessage` into `AiView` on the
grounds that only that view reads them. App **never unmounts**; `AiView` is mounted as
`{activePage === "ai" && …}` and **does**. So the move changed the atoms' **lifetime**.

> **Usage locality is not lifetime locality.** "Only this view reads it" is a statement about *who
> reads* an atom. It says nothing about *how long it must live*. The §4 classification conflated the
> two. Every static check (pure-move diff, dangling-ref grep, build, render, §6) passed on `bb4baef`.
> Only a revisit measurement catches this class.

Found by a git archaeology across all extractions (workflow `wtdn4rhgh`, 16 agents, every finding put
through an adversarial refuter), prompted by catching the same error in `org` before it shipped.

## §1. The fix — the `0faf2ec`/`org` pattern

`messages`, `chatInput`, `chatBusy` return to App's body and are passed as **value + setter props**.
`sendChatMessage` closes over them, so it stays App-side and is reached through the stable
**ActionsContext** (it is re-created every render; as a raw prop its identity would defeat
`React.memo`). `AiView` now owns **no state**.

`getSuggestedPrompts` stays in the view — a pure helper of `roleKey`, no lifetime concern.

**Restored code is byte-identical to the pre-extraction original** (`c596b77`), proven structurally
rather than by line numbers:

```
$ git show c596b77:src/App.jsx | sed -n '/^  async function sendChatMessage/,/^  }$/p' > orig
$ sed -n '/^  async function sendChatMessage/,/^  }$/p' src/App.jsx > now
orig lines: 42 | now lines: 42
diff -w orig now  →  (empty)
*** sendChatMessage IDENTICAL to pre-extraction original ***
*** messages initial state IDENTICAL to pre-extraction original ***
```

**Stub untouched:** `/nexora-ai/chat` is still the server-side stub. Wiring the AI to Odoo remains a
separate backlog item and is explicitly *not* done here.

## §2. Measured — the revisit (on the worktree-served `:5175` tree, signed in as admin)

Method: mount the AI page, send a real question, navigate to Email Center, return.

| | before (`aa365ab`) | after (`fa7b7ad`) |
|---|---|---|
| messages on arrival | 1 (welcome) | 1 (welcome) |
| after sending a question | 3 | 3 |
| **after navigate away + back** | **1 — thread destroyed** | **3 — identical bubbles** |
| half-typed draft after revisit | lost | `"half-typed question"` ✓ |

```
HISTORY_SURVIVED: true    DRAFT_SURVIVED: true
threadAfterRevisit === threadAfterSend  (welcome / "What are our top audit risks?" / reply)
```

> **Measurement trap, for the Auditor to avoid.** The sidebar renders only the **active app group**,
> so `button('Kozman AI').click()` silently clicks **nothing** when Workspace isn't active — the page
> never changes. An early probe of mine "passed" exactly that way (it typed into a Settings input that
> never unmounts and saw it survive). Navigate via `.nav-appswitch-btn` → Workspace, and **assert
> `.chat-page` actually mounted** before trusting any result. The script aborts if it didn't.

## §3. §6 — the fix costs no re-render

Instrumented `window.__appRenders`/`__aiRenders`, measured, removed (verified clean by grep, rebuilt).
StrictMode double-invokes → read **deltas**.

| action | App Δ | AiView Δ | verdict |
|---|---|---|---|
| theme toggle ×2 (unrelated App state) | **+4** | **0** | `React.memo` **bails** ✓ |
| type in the composer (related) | +2 | +2 | re-renders ✓ |

`messages` is a `useState` array (stable identity unless it changes), `setChatInput` is a `useState`
setter (**referentially stable**), `chatInput`/`chatBusy`/`roleKey` are primitives. This is why
value+setter props are free — the property that makes the §4 fix universally affordable.

## §4. Build + render

`npx vite build` ✓. Verified live (build is not the app): app renders, AI page mounts, thread renders,
send works end-to-end against the stub, zero console errors on a fresh tab.

## §5. Scope

This commit fixes **`ai` only** — the severest of 11 confirmed regressions (task #23). Still unfixed,
each needing its own commit + Auditor cycle:

- `activity` — `activityClientId`+`activities` (client deselected, journal gone and **not refetched**),
  `activityModal` (draft destroyed), `activitySearch`, `activityTypeFilter`
- `contacts` — `selectedCompanyKey` (**silently selects the wrong company** via `|| gFiltered[0]`),
  `contactSearch`
- `lost` — `lostSearch` (also resets all four KPI tiles)
- `ActivityView`'s relocated Escape (`4b0b67d`): a `document` listener firing ahead of App's `window`
  chain → one Escape closes both the notification dropdown and the modal
- `activityClientSearch` — likely a **9th dead atom** the `301c852` cleanup missed → belongs in a
  dead-state cleanup commit, not a move

**Meta-fix in flight:** `docs/phase3-architecture.md` §4 defines "view-local" by *usage*. That premise
is wrong and is the root cause of all 11. It is being corrected to require **usage-local AND
lifetime-local**, with the remaining views re-classified against the corrected definition **before**
extraction — back through the Auditor as a §4 re-review.
