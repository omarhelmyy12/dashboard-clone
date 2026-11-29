# t1/r1-attachment-delete — Builder report

**Tip:** `b3e41ff` · **Base:** `4455928` (tip of `t1/portal-usability`) · **Pushed:** yes, from creation
**Scope:** R-1 (`AUD-T1-10`, the merge blocker) + R-3a–R-3d · **R-2 and R-3e deliberately not done**
**Node:** v24.14.1 · **Report date:** 28 July 2026

Answers the remediation brief `t1-builder-remediation-2.md` and its addendum, under
`t1-device-working-rules.md` Lane B.

---

## 1. Freeze

Verified before the first command and after the last. All six unmoved:

```
5dc0815  main
b1ac8d6  t1/client-access-batch1
a20935b  t1/phase-model
cf4d54e  t1/portal-writes
dc5b764  t1/audit-remediation
4455928  t1/portal-usability
```

Work landed on a **new branch off `4455928`**, pushed empty the minute it was created and again after
every session — the rule that exists because the previous remediation sat on one machine and blocked the
audit for several rounds. No rebase, no squash, no amend. Nothing was committed to a frozen branch.

`git status` was checked before every commit. `server/data/backups/` is already covered by `.gitignore`
(lines 19–22, with a comment naming the credential-bearing risk); no data file was ever staged.

---

## 2. R-1 — `AUD-T1-10`, the merge blocker

### What the audit measured

A zero-capability `employee`, merely made an **assignee**, permanently unlinked two documents from task
`#1001` — one of them **after the task was completed** — and the on-disk ledger recorded the actor as
`"System"`.

### The defect, in one line

`actorTaskWriteDenial` admits a caller by **either** `assignEmployees` + project authority **or** bare
assignment. That second route is right for *doing the work* and wrong for *destroying the evidence of
it* — and deletion inherited it.

### The four invariants, as built

| # | Invariant | How |
|---|---|---|
| 1 | **Capability, not assignment** | A dedicated `rejectUnlessMayDeleteEvidence` requires `assignEmployees` **and** `callerMayEditTask`. Deliberately **not** by narrowing `actorTaskWriteDenial` — that helper's contract is "may this person do the work", and every other task-write route would have changed with it. |
| 2 | **State check** | The completed/approved and pending-approval rules were **moved out of the client branch and shared**, so both arms enforce both. Ported, not reinvented — the two cannot drift. A failed state read denies. |
| 3 | **Session-derived actor** | Fixed in `appendAudit` itself, so **every** audited route gains it: the session account now wins over `actorName`, `approverName`, `submittedBy`, `invitedBy` and `x-actor-name`. Those survive only for the genuinely unauthenticated paths (invite acceptance), and `"System"` now means exactly that. |
| 4 | **Archive, not `unlink`** | Odoo's `ir.attachment` has **no `active` field**, so the codebase's `{active:false}` pattern could not be copied literally. The archive is a **detach**: the row, its bytes and its name survive; only `res_id` is cleared — which is exactly what every listing and the download gate key on, so it stops being served everywhere at once. A `[[KZARCH|task:N|by:…|at:…]]` marker records where it came from, so restoring is a single write of the old `res_id`. The client's own upload marker is preserved alongside it. |

### Proof

`docs/t1-r1-attachment-delete-matrix.mjs` — **55/55**. Every assertion is on a **recorded effect** (an
Odoo mutation or the on-disk ledger row), never a status code.

Against **`4455928`: 26/55**. The finding reproduces exactly — the zero-capability assignee deletes with
the unlink recorded, the completed task is unprotected, the ledger says `"System"`, a body `actorName`
overrides it, and two G-2 inputs fail **open**.

- **G-1 (both directions):** every refusal is paired with a positive control proving the authorised
  principal still succeeds, so an over-tight gate fails this suite too. A capability holder with project
  authority deletes; the same holder **without** project authority is refused.
- **G-2 (input failure):** the capability/project read, the task-state read and the attachment read are
  each driven to error independently. All three land on deny, with **zero** mutations behind them.
- **Client arm regression:** its cases were re-run unchanged and still pass — it was already correct.

---

## 3. R-3 — the smaller items

| Item | What was wrong | What was done |
|---|---|---|
| **R-3a** | `evidenceGateError()` was replaced by one hardcoded string, so every approver was told to add a work update — wrong advice on a document-only task, and it leaves them stuck | The requirement-specific clause is restored **alongside** the newer wording. They say different things: the new one explains *why* nothing counts, the old one says *what* will fix it |
| **R-3b** | `reason` was interpolated unbounded and unescaped into a **permanent** chatter note | `sanitizeFreeNote`: capped at 500, control characters and newlines flattened, angle brackets escaped. Applied to **reject-completion as well as reopen** — same field, same risk, and fixing one of two identical sites is how this workstream has repeatedly created its next finding |
| **R-3c** | Reopen clears the approval row, which carries `source` and `evidenceAtSubmit` — both authority inputs, both unreconstructable once gone | The reopen audit line now names the submitter, the source and the baseline it destroyed |
| **R-3d** (UID 1274) | The stage picker offered a union of names across every project; the server resolves within the task's own project and 404s otherwise | `fetchOdooTaskStages` returns `project_ids`; the picker filters on it. A row **without** that field is not assumed to belong to the project. No client-visible change — `taskStages` is withheld from client payloads entirely |

**R-3e (UID 1273) deliberately not done.** The brief said confirm first because it *loosens* a gate. The
operator's decision was to skip it and track it. Logged.

---

## 4. What I got wrong along the way

Recorded because it is the transferable part.

**Three defects in my own probes**, each caught by running against the parent *before* trusting a result:

1. The R-1 **G-1 positive** ran after a delete that *succeeds* on the parent, so it hit a 404 — it would
   have passed or failed for a reason unrelated to its claim. It now re-seeds and asserts the file is
   present before asserting the outcome.
2. The **"capability without project authority"** probe put both projects under the same client — and
   `callerMayEditProject` grants authority over any project belonging to a client you manage. The refusal
   it expected was never going to happen; **the code was right and my fixture was wrong.** The second
   project now has its own client.
3. The **R-3a** probe used a task on a project the manager has no authority over, so it was refused at the
   authority gate and never reached the evidence branch it was written to test. It now asserts that
   precondition (409, not 403) before asserting the message.

**Two defects in the work itself:**

4. The R-3d probe **threw** on the parent instead of failing — a crash gives no verdict at all. Made
   defensive so the non-vacuity run is readable.
5. `sanitizeFreeNote`'s character class landed as **literal control bytes** in the source rather than
   escape sequences (`git` began reporting `server/index.js` as a binary file). Byte-scanned and corrected.

**One in a neighbouring harness:** `t1-audit-remediation-matrix.mjs` recorded `ir.attachment` writes
without applying them, so once deletion became an archive, every *"the document is gone"* assertion was
measuring nothing. Now materialised.

---

## 5. Consequences worth flagging to the auditor

**R-1 closed a route the previous remediation depended on for a test.** Staff can no longer delete
evidence while an approval is pending, which means the withdrawal scenario can no longer happen mid-flight
from **either** arm. That makes the approve-side decrease check **belt-and-braces rather than the only
guard** — still correct, still worth having, but no longer reachable the way its original test reached it.
Three assertions in `t1-audit-remediation-matrix.mjs` encoded the old behaviour and were updated: deletion
archives rather than unlinks, and staff are refused on a confirmed task and while an approval is pending.
The decrease rule is now exercised directly, by a baseline claiming more evidence than the task holds.

**`appendAudit` changed for every caller, not just this route.** Preferring the session actor is a strict
improvement, but it is a wider blast radius than R-1 strictly required, and the delta audit should treat
it as such.

**The archive is a detach, not an Odoo "archive".** `ir.attachment` has no `active` field. Recovery is a
single write of the original `res_id`, which the marker records — but there is **no in-product restore
action**, so recovery today is a data-level operation.

---

## 6. Correction to a prior branch document

`docs/branches/t1-portal-usability.md` described commit `51956b6` as text-only, with *"the sole non-comment
change"* being a reformatted `if`. **The response body changed too** — `evidenceGateError(requires)` was
replaced by a hardcoded string, plus one `console.warn`. Condition, status and control flow were indeed
identical, and neither string is client-reachable, so there is no disclosure consequence; but the claim as
written was wrong, and the operator was offered "merge either commit as you prefer" on the strength of it.
Corrected in that document, and the behavioural loss it caused is what R-3a restores.

---

## 7. Acceptance checklist

| Requirement | Status |
|---|---|
| All four invariants hold, each proven with a recorded effect | ✅ |
| Both directions proven (G-1) | ✅ unprivileged refused, authorised succeeds |
| Every predicate input forced to failure lands on deny (G-2) | ✅ three inputs, zero mutations behind each |
| Every assertion fails on `4455928` | ✅ 26/55 there, 55/55 here |
| Client arm regression green | ✅ unchanged and passing |
| Branch suites green | ✅ t1-audit-remediation 130/130 · t1-portal-read-enforcement 132/132 · t1-portal-write 27/27 · rbac-stage1 118/118 · rbac-stage2 78/78 · crm-hotfix 132/132 · project-managerid 26/26 · plus the rest |
| Build clean | ✅ |
| Harness and branch doc in-tree | ✅ `docs/t1-r1-attachment-delete-matrix.mjs`, this file |
| Branch pushed, frozen tips untouched | ✅ |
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

**Not merged.** Per the brief, this goes back to the auditor for a delta audit — the full read-enforcement
and write matrices re-run, not only the new assertions.

---

## 7b. §7 of the audit — the three items that were mine to close (`93899e5`)

Docs and one harness comment. No server code.

| item | what it was | what I did |
|---|---|---|
| **AUD-T1-07a** (instrument) | `docs/live-readcheck.mjs` produced the workstream's headline number and **had never been committed to any ref** — `git log --all -- docs/live-readcheck.mjs` returned nothing. Nothing could be inspected to establish what it targeted. | Committed as written. Verified first that it carries no hardcoded credential — every one comes from `process.env`, and its `rpc()` throws on any method outside a read-only allowlist. Added a provenance header stating what it was actually run against and what it returned. |
| **AUD-T1-07a** (claim) | The measurement was taken against `testodoo.kozman.co`, a **demo** server. Five doc lines called it live or production. | All five corrected: `README.md` headline + the "arm the live leak" line, `t1-phase-model.md` header + the `c340d34` section heading and body, `t1-portal-writes.md` starting condition. The wording is the auditor's own: the leak and the fix are real, the word "production" was not. |
| **AUD-T1-11** | `docs/p4-grid-access-matrix.mjs:6-7` still documented *checkout the parent → re-run → restore* with **no verification of the restore** — the exact procedure that produced `5eec261`, a commit containing only a harness over an unchanged tree. | The comment now spells out `git hash-object` on both sides of the restore, and says plainly why it is not optional and what happened without it. |

**The part of AUD-T1-11 I did not close, and said so instead.** `t1-phase-model.md` claimed the permanent
fix for that incident was "a commit-first, compare-second verification order with an explicit post-restore
blob check". No hook, no CI step, no tooling implements it. Building one is a real piece of work and not
this branch's; what a doc must not do in the meantime is describe a control that does not exist. The claim
now reads as what is true — a convention followed by hand — and points at UID 1277.

Also fixed while in the file: the README pinned the tip of this branch at two **different** SHAs in two
places (`f96ebe7` in the diagram, `b3e41ff` in the table) and both were already stale. An open branch is
now named, not pinned. UIDs 1277 / 1278 / 1280 added to the follow-up table.

**AUD-T1-12** (three of four `finalizeTaskComplete` callers write no ledger entry) is logged, not fixed
here. Part (b) of it — the ledger recording `actor:"System"` for a document removal — **is** closed, by
R-1's change to `appendAudit`, which fixed it for every audited route at once. The missing entries at
`:4257`, `:4322` and `:5586` are follow-up work; the auditor's recommendation to close them together with
UID 1257 as one records-integrity piece is recorded as UID 1278.

**Verification.** `p4-grid-access-matrix` 15/15 (the file I edited), both edited `.mjs` files pass
`node --check`. Nothing under `server/` changed, so the branch suites are untouched by this commit.

---

## 8. Still outstanding

- **R-2 / `AUD-T1-09`** — authorised in the addendum and sequenced *after* R-1: the client attachment
  listing becomes an allowlist, plus an explicit "share with client" action. Legacy pre-marker uploads are
  to be hidden; no production deployment exists, so nothing is lost. **Not started.**
- **UID 1273** (R-3e) — skipped by decision; tracked in the sheet.
- The inherited authorisation debt (six ungated routes) and `POST /portal/prepare`'s unset password remain
  out of scope here and tracked separately.
