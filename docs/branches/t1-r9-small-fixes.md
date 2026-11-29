# Branch — R-9: six small fixes

**Base:** `main` @ `eb50c3d` — **fetched and confirmed**, not taken from the brief. It matched.
**Branch:** `t1/r9-small-fixes`, pushed the day it was created.
Request: `T1-builder-brief-R9-small-fixes.md`.

Frozen tips checked before and after: `dc5b764` · `b1ac8d6` · `a20935b` · `4455928` · `cf4d54e` ·
`3228e76` — all unmoved, and all matching the values recorded on previous runs.

---

## Line numbers — half of them had moved

The brief said to verify at execution rather than authorship, and it was right to:

| Ticket | Brief | At `eb50c3d` | |
|---|---|---|---|
| R-1 | `App.jsx:1629`, `:2541` | **1632**, **2543** | moved |
| R-2 | `App.jsx:2824-2880` | button at **2869** | in range |
| R-3 | `server:2287` | 2287 | exact |
| R-4 | `server:6847` | comment at **6843** | moved |
| R-5 | `server:2977`, `:3546` | **2973**, **3542** | moved |
| R-6 | `styles.css:5215` | 5215 | exact |

Nothing was edited by line number; every site was located by symbol or by content first.

---

## R-1 — the measurement, which came back NON-ZERO

**Acceptance criterion 1, reported whatever the number: the number is 3, and all 3 are reachable.**

Across **47 distinct addresses** on the demo Odoo (`res.users.login` ∪ `hr.employee.work_email`), one
login is a substring of other people's addresses:

Shown in the fixture's synthetic scheme. The containment relation is the finding, and it survives
substitution exactly — `acme@` is a suffix of each address below, which is what made the over-match
possible. The real values are in the live-data change record on the trunk, which is where they belong.

| Login | is contained in |
|---|---|
| `acme@example.test` | `rowan.acme@example.test` |
| | `dara.acme@example.test` |
| | `hollis.acme@example.test` |

**That login belongs to a live, active `admin` dashboard account.** So `currentUser.login` takes
that value for a real signed-in person, and the over-match direction was **not** hypothetical. Per the
brief: cross-visibility existed, and it belongs in the record even though it was unreachable — unreachable
because live mail has never worked (UID 1346), **not because the rule was sound**.

The shape generalises past this dataset: any firm whose staff are `<first>.<last>@domain` and whose
admin is `<company>@domain` has this by construction, because the company name recurs in the surname of
the family that owns it. It needed no unusual data.

### The under-match number is 0, and that is only true because of an earlier write

`login ⊄ own work_email` measured **0** today. It would have measured **2** before 2026-07-29, when the
reconciliation aligned `work_email` for the two divergent rows. **Recorded so the 0 is not read as evidence
the under-match direction was hypothetical** — it was real, and it was removed by an unrelated fix three
hours earlier.

### The fix

The login is compared to the **address fields** (`email`, `senderEmail`) **by equality**. An address is
an identifier, not prose, and identifiers compare whole. Extracted to `src/lib/emailVisibility.js` as a
pure function, so both call sites share one implementation rather than two copies that can drift.

**Deliberately unchanged:** the name and project branches still use `includes` over the concatenated
text. Substring is the *intended* semantic there — an `assignedTo` of "Sam Short, Other Person" should
match either person. Narrowing those is a different question, and widening this fix to cover them would
have changed behaviour the brief did not ask about.

**Harness** `docs/email-visibility-matrix.mjs`: **0/20 at base, 20/20 on branch.** Both directions at
both sites, plus the empty-login guard (`""` is a substring of every string), mixed-case addresses
(one real login on this deployment is stored mixed-case), and two rows asserting **against App.jsx source** that no
`text.includes(login)` remains and that both filters call the shared function — an extraction that leaves
one site behind is precisely the failure that would otherwise pass.

---

## R-2 — rendered, not just asserted

`.nav-appswitch-btn svg { flex: none; }`.

An inline SVG is a flex item with the default `flex-shrink: 1`. A long app name squashes the icons:
**width** shrinks while **height** is fixed by `size`, so a lucide glyph becomes an ellipse. The emoji it
replaced was text, and text overflows instead of compressing — which is why the regression arrived with
the icon swap rather than with the layout.

**A CSS rule existing is not evidence the squash is gone**, so it was measured in a browser against the
**real stylesheet** (inlined byte-for-byte, not retyped), with the base behaviour reproduced alongside:

| | lead icon | chevron | square? |
|---|---|---|---|
| Base (`flex-shrink: 1`) | **9.88 × 16** | **8.65 × 14** | ✗ |
| Fixed (`flex: none`) | **16 × 16** | **14 × 14** | ✓ |

### Two premise corrections

- **There is no `svg{flex:none}` list to be absent from.** The stylesheet contains exactly **one** such
  rule (`.secondary-action svg`). This adds the second. The fix is the same; the description implied a
  convention that does not exist, and a reader looking for the list would not find it.
- **The three icon paths are not all bare.** `ChevronDown` carries `style={{marginLeft:"auto"}}`, which
  positions it and does nothing about shrinking. The defect stands on all three paths regardless — the
  rule is on the button, not per-icon, so a fourth path cannot miss it.

The row's own "may have been fixed incidentally" hypothesis was re-checked rather than inherited: it was
still broken at base, as the base column above shows.

---

## R-3 — the dynamic-reference check, reported rather than assumed

**Acceptance criterion 3.** `isClosedOdooTaskStage` — the definition at `:2287` was the **only occurrence
of the identifier in the entire repository**. Checked, each separately:

- static calls anywhere in `*.js`/`*.jsx`/`*.mjs`/`*.json` — none
- a **string literal** of the name, for a lookup by key — none
- `export` / `module.exports` / `globalThis` attachment — `server/index.js` has **0** of each, so nothing
  outside the module could resolve it by name even in principle
- a table or registry holding it as a value — none

Deleted.

---

## R-4 — what the handler actually does

The comment said reject-completion "reopens it". It does not. It clears the pending approval, posts a
chatter note and pushes a notification; **it writes no task state**, which is correct by design — the
task never left "in progress", so there is nothing to undo. Reopen is a separate shipped route.

The replacement describes the behaviour and names what it does *instead*, and keeps a short note that the
previous comment was wrong — a reader who remembers the old claim needs to see it retracted, not merely
absent.

---

## R-5 — the discriminator that decides which mentions to fix

`CLIENT_ALLOWED_ROUTES` named the deleted `actorCanWriteTask`, under a header promising *"every entry
names where its real check lives."* Three mentions survive in the file, and they are not the same:

| Site | Says | Verdict |
|---|---|---|
| `:1606` route list | names it as the live check | **fixed** → `rejectUnlessActorMayWriteTask` |
| `:2973` link-state comment | "actorCanWriteTask fails closed on this account" | **fixed** → `actorTaskWriteDenial` |
| `:3542` | "The old boolean helper (actorCanWriteTask) … are DELETED" | **left alone** |

> **A comment describing CURRENT BEHAVIOUR must name a live symbol. One describing HISTORY is correct to
> name the dead one.**

That is why `:3542` is right as written and the other two were not, and it is a better rule than "remove
every mention of a deleted symbol" — which would have deleted the one place that records *why* it went.

---

## R-6 — recomputed, because the ticket is that a stated figure was wrong

Trusting any number here would defeat the ticket. Every ratio below was computed from the tokens.

**The element.** `.acc-stage-count` sets `--text-dim` on `rgba(var(--neutral-rgb),.08)` over the surface.
The tint **lightens the background the token's own figures assume**, which is the whole defect.

| | worst surface | base | fixed (`--text-muted`) |
|---|---|---|---|
| Dark | `--surface-2` | **3.75:1** | **5.62:1** |
| Light | `--surface-2` | **4.06:1** | **4.53:1** |

**The base failure is worse than the brief states.** Its `4.07` / `4.48` are the `--surface` case; on
`--surface-2` it is `3.75` / `4.06`. Reported because a fix judged against the milder number could have
looked sufficient while still failing.

`--text-2` also clears AA, at 9:1+, and was rejected: it would outweigh `.acc-stage-name` beside it,
which is the more prominent label of the pair. `--text-muted` is the smallest step that clears AA
everywhere this element lands.

**The annotation.** The dark token said `~3.3:1`. Measured: **4.62:1** (`--surface-2`), **4.98:1**
(`--surface`), **5.20:1** (`--panel`), **5.51:1** (`--bg`). It **understated a passing value**, which
misleads exactly as much as overstating a failing one — it reads as a token that fails AA when it clears
AA on every surface, and the next person either avoids a usable token or "fixes" something that was never
broken. Replaced with the measured range, in the same form the light token already uses.

---

## Two defects in my own harness, fixed rather than loosened

`docs/r9-small-fixes-matrix.mjs` was wrong on its first run, in both directions:

1. **The comment assertion read the LAST line** of the block above the handler — the historical note,
   which mentions reopen by design. It failed on a *correct* comment. Now reads the block's first line,
   the one a reader actually takes away.
2. **The handler-body window ran to the next route** and swallowed the `app.patch` task-edit handler in
   between, which legitimately writes `project.task`. It reported that reject-completion writes task
   state — false, and it reads exactly like a real finding.

Both were caught by running it, and #2 is worth naming: **an over-wide window is a false positive that
looks like a defect in the subject.** A precondition row now asserts the window contains no second
handler, so the instrument fails loudly if the file is rearranged beneath it.

Also: `git add -A` swept a scratch dump (`.r1data.txt`, every `res.users` login and name) into the R-1
commit. `git status` had listed it; the rule is to **read** the output, not merely run the command. Removed
in the following commit and gitignored. Nothing secret, but raw working data is not evidence.

---

## Verification

| | Base `eb50c3d` | Branch |
|---|---|---|
| `email-visibility-matrix.mjs` | **0/20** | **20/20** |
| `r9-small-fixes-matrix.mjs` | **8/20** | **20/20** |
| `org-account-state-matrix.mjs` (regression) | — | 19/19 |
| `node --check server/index.js` | — | OK |
| `vite build` | — | clean |

The base run used a **detached worktree at `eb50c3d`** with the harnesses copied in, rather than
`git stash`: the harness files are untracked, so `stash -u` would have taken the instrument away with the
subject. The 8 rows that pass at base are precondition/invariant rows that are *supposed* to hold there —
every fix-specific row fails, and each of the six tickets has at least one failing row.
