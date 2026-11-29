# Evidence — dead-state cleanup (Phase 3, deletion-only)

## 0. Identity

- **Branch / worktree:** `refactor/split-app-jsx` in `.claude/worktrees/refactor-rebase`
- **Commit:** `301c852` ("Remove 8 dead useState atoms (grep-proven zero live refs)")
- **Kind:** **pure deletion** — 1 file changed, **8 deletions, 0 insertions**, all in `src/App.jsx`.
  No view extracted, nothing refactored, no "while I'm here" edits (Rule 6). `git show --stat 301c852`
  confirms.

The 8 atoms removed (all App-level `useState` declarations):
`crmNewLeadStageId`, `contactFilter`, `selectedContactId`, `progressSearch`, `expandedProjects`,
`isEditingKpis`, `recurInterval`, `recurUnit`. (`recurInterval`/`recurUnit` are the two the
Auditor's §4 re-review reclassified live→dead.)

---

## 1. Dead-proof — each atom, two independent methods

**Method A — deterministic anchor grep** (reproducible; run at the pre-deletion tip `a21cfb8`).
For each atom, its getter `\bATOM\b` and setter `\bsetATOM\b` were counted across `src/`, and the
quoted-string form `"ATOM"`/`'ATOM'` was searched; `server/`, root configs, and `src/components/`
were also swept.

```
for a in crmNewLeadStageId contactFilter selectedContactId progressSearch \
         expandedProjects isEditingKpis recurInterval recurUnit; do
  S="set$(echo ${a:0:1} | tr a-z A-Z)${a:1}"
  echo "$a: getter=$(grep -rcE "\b${a}\b" src/ | paste -sd+ | bc) setter=$(grep -rcE "\b${S}\b" src/ | paste -sd+ | bc)"
done
```

Result — **every atom: getter = 1 occurrence, setter = 1 occurrence, both the same declaration
line; 0 string/dynamic access; 0 in `server/`, configs, or `src/components/`.**

| Atom | decl line | getter occ | setter occ | string/dynamic | server/ | verdict |
|---|---|---|---|---|---|---|
| `crmNewLeadStageId` | App.jsx:235 | 1 (decl) | 1 (decl) | 0 | 0 | dead |
| `contactFilter` | App.jsx:263 | 1 | 1 | 0 | 0 | dead |
| `selectedContactId` | App.jsx:264 | 1 | 1 | 0 | 0 | dead |
| `progressSearch` | App.jsx:693 | 1 | 1 | 0 | 0 | dead |
| `expandedProjects` | App.jsx:700 | 1 | 1 | 0 | 0 | dead |
| `isEditingKpis` | App.jsx:790 | 1 | 1 | 0 | 0 | dead |
| `recurInterval` | App.jsx:713 | 1 | 1 | 0 | 0 | dead |
| `recurUnit` | App.jsx:714 | 1 | 1 | 0 | 0 | dead |

**Method B — 8 independent adversarial skeptics.** A workflow ran one agent per atom, each
prompted to **refute** deadness: search `src/` + `server/` for every reference form (getter,
setter, quoted-string, bracket/template/dynamic access, destructuring/aliasing, JSX, `useEffect`
dependency arrays, event handlers, and **cross-cutting global handlers** — explicitly guarding
against the `activityModal`-in-the-global-Escape-handler miss). **All 8 returned `isDead: true`
with `liveReferences: []`.** Notable adversarial findings (each *excluded* as non-references):
- `crmNewLeadStageId` — the new-lead modal's stage is actually held by a **different** atom,
  `crmNewLeadForm.stageId`; this one was superseded and orphaned. The global keydown handler lists
  `crmNewLeadOpen`, not `crmNewLeadStageId`.
- `selectedContactId` — the hits `selected.contacts` at App.jsx:4169/4183/4185 are a `.contacts`
  property on a different `selected` object, incidental substring only.
- The only non-code mention of any atom is `docs/phase3-architecture.md`'s own "Dead state" table
  (documentation; some of its cited line numbers are now stale — no runtime effect).

Both methods agree: **8/8 dead, 0 live references.**

---

## 2. Deletion-only + behavior-unchanged

- **Diff:** `git show 301c852 -- src/App.jsx` — 8 removed `const [x, setX] = useState(...)` lines,
  each shown in unchanged surrounding context. Zero insertions, zero other edits.
- **Build:** `vite build` clean.
- **Render check (build ≠ app):** on the worktree-served tree (`:5175`), the app boots and every
  domain the removed atoms touched renders with a **clean console** (0 errors): **Dashboard**
  (`isEditingKpis`), **CRM Pipeline** (`crmNewLeadStageId`), **Client Contacts** (`contactFilter`,
  `selectedContactId`), **Project Management** (`expandedProjects`, `recurInterval`, `recurUnit`),
  **Kozman Insights** (`progressSearch`). Nothing that renders changed — expected, since the atoms
  were unread.

---

## For the Auditor
Short audit: re-grep each of the 8 (Method A is one loop; Method B's per-atom greps are in each
skeptic's `formsChecked`), and confirm `git show --stat 301c852` is deletion-only (8 del, 0 ins,
App.jsx only). Deleting state that turns out live is a real regression — hence the independent
re-grep, same rationale as the extraction audits.
