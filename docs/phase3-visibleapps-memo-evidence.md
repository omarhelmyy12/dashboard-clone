# Phase 3 — Rule 5 prerequisite for `dashboard`: memoize `visibleApps`

Its own commit (Rule 6), audited before `dashboard` extracts — the same discipline as the five-memo
prerequisite. The dashboard survey surfaced `visibleApps` as the **one** un-memoized derived value the
dashboard block consumes; every other derived prop it takes is already `useMemo` or `useState`.

## §0. Why

`visibleApps` (`APPS.map(...).filter(Boolean)`) is a **new array every render**. It is **shared**: the
dashboard app-launcher renders it, and the chrome reads it too (`activeApp`, the app menu). Per
usage-locality it therefore stays App-side — and as a plain const passed to a `React.memo` view it
would be **memo theatre** (Rule 3/5): `DashboardView`, the biggest view, would re-render on every App
render. So it must be memoized before dashboard consumes it as a prop.

## §1. The subtle dep — a hidden `ROLE_REGISTRY` read

`visibleApps` calls `canAccessPage(currentUser, page)`. `canAccessPage` (`src/lib/permissions.js`,
lines 17-42) reads **only** `user.roleKey` and `user.allowedPages` from its argument, plus the
**module-level `ROLE_REGISTRY`** (line 28). `ROLE_REGISTRY` is not a React value — but `applyRoles`
keeps it in lockstep with the `roleList` state (`setRoleRegistry(list); setRoleList(list)` together,
`:467`), and `applyRoles` is the **only** caller of `setRoleRegistry`. So `roleList` is the correct
proxy dep for the registry.

That makes `roleList` a dep that is **not a lexical read** of the callback — exactly the class of dep a
static tool cannot infer and a wrong memo drops silently. `tools/memo-deps.mjs` reports it as
`⚠ dep not read: roleList`, which is **intentional and documented**, not a defect:

```
ok   visibleApps  (:1072)
       deps      [_uRoleKey, _uAllowedPages, roleList]
       in-deps   _uAllowedPages, _uRoleKey
       module    APPS, canAccessPage
       ⚠ dep not read: roleList        ← the ROLE_REGISTRY proxy, on purpose
```

## §2. Logic-identical — the one non-wrapper change, justified

Unlike the five (pure `const X = EXPR` → `useMemo(() => EXPR, deps)` wrappers), this one changes the
callback's `canAccessPage` argument: `canAccessPage(currentUser, p)` → `canAccessPage({ roleKey,
allowedPages }, p)` (via a local `u`). This is required to key the memo on **stable primitives** —
`currentUser` is rebuilt every render (Rule 3), so `[currentUser]` would defeat the memo. It is
**logic-identical** because `canAccessPage`'s result depends only on `user.roleKey` + `user.allowedPages`
(+ the global registry, unaffected by the argument) — verified against `permissions.js:17-42`.
`currentUser` is never null here (`baseUser` falls back to `fallbackUser`), so the field reads are safe.

## §3. Live freshness — two-way, on real render

Persona switch changes `roleKey`, which must force `visibleApps` to recompute:

| persona | app-launcher pages | groups |
|---|---|---|
| **admin** | **11** | CRM · Clients · Workspace · Administration |
| **employee** | **3** | Clients · Administration (Contacts, Projects, Org) |
| **back to admin** | **11** | restored |

`freshness_recomputedOnRoleChange: true`, `freshness_restored: true`. The memo recomputes on its
primary dep (`roleKey`) and admin's set is byte-for-byte the same 11 pages as before the change — so
the wrapper is behavior-preserving and the memo is fresh. Zero console errors.

## §4. Build, structure

`npx vite build` ✓. `useMemo` count +1. `visibleApps` is above the early return (`:2633`). The chrome
(`activeApp`, app menu) consumes the same memoized value — a mild win (it recomputed every render
before), behavior unchanged.

## §5. Next

Extract `dashboard` consuming `visibleApps` (+ the five memos + shared slices) as stable props. This
commit must PASS first.
