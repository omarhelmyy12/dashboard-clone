# t1/portal-writes

**Tip:** `cf4d54e` · **Base:** `t1/phase-model` (`a20935b`) · **Pushed:** yes ·
**Verdict:** ALLOW (T1.6-b on the first audit pass; UID 1255 audited separately, ALLOW)

The write path. Read enforcement (`t1/phase-model`) made the portal *show* the right things; this
branch makes it *do* something — a client can submit evidence — and does it without opening any of the
holes the read tickets closed. Plus one frontend cleanup that stops the client view contradicting
itself.

Commits (oldest first): `11b8b22` · `8970ba0` · `aafcbd9` · `cf4d54e`.

---

## The starting condition

The portal was **read-only as deployed** (on the demo server; there is no production deployment). `actorTaskWriteDenial` refused *every* client account
(`roleKey === "client"` → error), so `PortalView`'s only two write flows (upload a document, send an
update) both 403'd with a message that *misreported the reason* ("You can only update tasks assigned to
you"). So T1.6-b is not "stop uploads auto-closing" as the ticket originally read — it is "make client
submission work **at all**, then gate it." (Recorded as UID 1247.)

---

## T1.6-b1 — filter task chatter in the Odoo query, not after the limit (`11b8b22`, UID 1253)

**Problem.** `fetchOdooMessages` fetched the newest 30 messages and applied the public/internal
allowlist in JS *afterwards*. So a client's view was "public comments among the newest 30 overall" — a
task with 30 internal notes newer than the client's own comment rendered as an **empty thread**. Empty
and withheld look identical to the person who has to act on it: the silent-omission failure this
workstream keeps closing.

**Fix.** The public/internal predicate (`message_type = comment AND subtype_id = mt_comment`) moved
into the Odoo **domain**, so the limit applies to the newest 30 *public* comments and the client's own
conversation can't be buried by internal noise. Fail-closed path (unresolvable subtype ⇒ withhold whole
thread) unchanged. Landed **first** because the write path echoes this same thread back after a post.

**Proof.** In `docs/t1-portal-read-enforcement-matrix.mjs`, proven two ways: the recorded domain carries
the subtype predicate, and a public comment buried under 30 newer notes survives (1, where the parent
returned 0). The mock had to be taught Odoo's `order` + `limit` to make the truncation observable.

---

## T1.6-b2 — the core: client submission, gated and honest (`8970ba0`)

Four properties, each asserted **on the wire** (recorded DB mutations), not on status codes:

1. **Write gate = read gate** — *for the two client-reachable mutating routes*. **Scope qualified after
   audit (AUD-T1-04):** what was proven is `POST /tasks/:id/message` and `POST /tasks/:id/attachment`,
   the only two mutating routes in `CLIENT_ALLOWED_ROUTES`. It does **not** extend to mutating routes
   outside that allowlist — `POST /tasks/:id/complete` in particular had neither a capability nor an SoD
   check (pre-existing since `main`, not client-reachable; gated on `t1/audit-remediation` `6ec9bc7`).
   With that scope stated: a client may write a task under *exactly* the condition they may read it
   — `callerMayAccessTask` (ownership by project + collection phase + collection category). The client
   branch is a single early return, the same call the read routes use, so the two **cannot drift**.
   Internal task, foreign tenant, wrong or empty category are all refused, with zero mutations behind
   the 403.

2. **Forced authorship.** The body's `actorId` / `actorName` / `asClient` are **ignored** for a client;
   the post is attributed to the task's own client company, read from Odoo behind the ownership gate.
   This closes the impersonation vector where a client could pass a staff uid and sign a staff member's
   name. Proven: a client posting `actorId=<a staff uid>` is recorded with the *client* partner as
   `author_id`, never the staff partner that uid resolves to.

3. **No auto-close.** A client "complete" never writes `state:1_done`. It records a `source:"client"`
   approval and the task stays open ("awaiting confirmation"). Telling a client their request is done
   before the firm has looked at it was a lie the portal told; a pending request is honest. Staff keep
   the direct-complete path.

4. **The separation-of-duties interaction (the headline).** `approve-completion` blocks an assignee
   from approving a task they worked on. But the *assigned staff member* is exactly who confirms a
   client submission — and they are an assignee, so the block would **deadlock** the intended confirmer
   (the risk logged as UID 1232). Fix: the self-approval block applies to **staff-submitted**
   completions only; a `source:"client"` approval is confirmed by the assignee, because the *client* did
   the work, not the staffer. Capability and project-scope gates are unchanged; only the assignee
   self-approval test is relaxed, and only for a client submission.

**The attack that mattered most — forging the `source` tag.** `source` decides whether SoD is skipped,
so if the body could set it, a staffer could self-approve their own work. The Auditor verified every
`recordTaskApproval` call site derives `source` from `req.account.roleKey`, never the body, and that the
helper normalizes anything else to `"staff"`. The tag **cannot be forged from the body in either
direction** — proven with a client trying to tag `"staff"` and a staffer trying to tag `"client"`.

**Proof.** `docs/t1-portal-write-matrix.mjs` (the T1.6-c deliverable). Its mock **materializes creates**
(so the evidence gate sees the upload that just happened) and records every write/message_post/create
with kwargs. 25 → 27 assertions; against the parent `a20935b`, 13/25 — the 12 client-write assertions
all failing because clients are refused there.

---

## T1.6-b3 — the "awaiting confirmation" state (`aafcbd9`)

**Problem.** With auto-close gone (b2), a submitted task would fall straight back under "action needed"
and the client would re-upload, thinking the first attempt failed. And the old copy ("marked complete
on our side") was now a lie.

**Fix.** The server marks a client's task rows with `awaitingConfirmation` when a pending approval for
that task was submitted *by the client* (`source:"client"` only — a staff submission is the firm's own
bookkeeping). The portal splits the data-collection card into three states — needed / awaiting /
received — and a submitted item renders in its own read-only "Submitted — awaiting confirmation" group,
never back under "needed". Success copy changed to "sent to your Kozman team for confirmation". The
`actorId`/`asClient` body fields were dropped from the portal requests, since the server derives them.

**Proof.** In `docs/t1-portal-write-matrix.mjs`: the flag is absent before "complete", present after, on
the real `/data` payload — and load-bearing (the assertion fails against b2, which lacks the flag).

---

## UID 1255 — one done-ness predicate (`cf4d54e`)

**Problem.** Two client-visible browser derivations still decided task done-ness from the stage
**name** after T1.4b-2 moved the portal onto the server's state-derived flag, so they disagreed with
the timeline on the *same screen*: the "N% complete" on each portal project card (`PortalView.jsx:246`)
and the monthly-closing grid (`PortalView.jsx:276`). A task in a stage merely *named* like an ending,
but whose state said otherwise, read as done in the progress bar while the timeline said in-progress.

**Fix.** A single predicate, `src/lib/taskStatus.js` (`isTaskDone` / `isTaskActive`), that **prefers
the server `done` flag** when present (client rows, state-only) and falls back to the historical
state-or-stage-name test only when the flag is absent (staff rows). App's `isActiveOdooTask`, the inline
`doneTasks`, and PortalView's `taskDone` — three copies, two with subtly different regexes — collapse to
one.

**Why staff numbers (mostly) don't move — and the one that does.** A staff task row carries no `done`
flag (the server stamps it only in the client branch — **verified on the wire** by the Auditor), so it
takes the identical old branch. The Auditor did find one staff number *does* move, deliberately: the
inline `doneTasks` numerator was the only derivation using `/done|closed|complete/i` **without**
`"cancel"`, disagreeing with `isActiveOdooTask`'s `/…|cancel/i` that every other derivation on the same
screen already applied. Unifying it is a consistency correction (only ever flips active→done, only on a
data anomaly), and the commit message was tightened to say so precisely rather than claim "no staff
number moves".

**Proof.** `docs/task-status-matrix.mjs` (14/14) imports the *real* module and checks the staff fallback
against a byte-for-byte replica of the old predicate (0 mismatches over a 60-case matrix), while the
headline bug case flips from the old logic's "done" to the correct "active".

---

### Regression at tip
rbac-stage1 118/118, rbac-stage2 78/78 (the staff approval/SoD flow — the change did not disturb it),
crm-hotfix 132/132, project-managerid 26/26, t1-portal-read-enforcement 132/132, t1-portal-write 27/27,
plus every other T1/P4 matrix; build clean.
> **Corrected (AUD-R1-F-12) — RESOLVED in R-10.** These four suites — `rbac-stage1`, `rbac-stage2`,
> `crm-hotfix`, `project-managerid` — used to be unrunnable from a clean checkout: their fixtures
> (`odoo-fixture.json`, `prod-accounts.json`) were hand-passed outside the repo and the default path
> pointed at a scratch directory on the author's machine, so the counts recorded here were never
> reproduced by this workstream. R-10 committed a **synthetic** replacement of both fixtures under
> `docs/fixtures/` — the real `prod-accounts.json` held live account logins, so committing it was the
> wrong fix — and repointed the default there. All four now run from a clean clone with no environment
> set. **Reproduced (Node v24.11.1): rbac-stage1 110/110, rbac-stage2 78/78, crm-hotfix 132/132,
> project-managerid 26/26.** The last three reproduce their cited counts exactly; **rbac-stage1 is 110,
> not the 118 cited above** — group A asserts twice per roster account and the synthetic roster is the
> 7 identities the suites reference, versus the original ~11-account production roster (the 8-assertion
> gap is 4 absent accounts × 2). No behavioural difference. See `docs/fixtures/README.md`.

### What this branch closes
UID 1247 (client write lockout) and UID 1253 (limit-before-filter), both marked Done. Opened as
follow-ups: UID 1256 (`taskClientPartnerId` project-first) and UID 1257 (audit-ledger client
submissions).
