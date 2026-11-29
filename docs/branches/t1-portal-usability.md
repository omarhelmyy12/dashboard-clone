# t1/portal-usability

**Tip:** `4455928` · **Base:** `t1/audit-remediation` (`dc5b764`)
**Verdict:** ALLOW from the delta audits below — then **BLOCK** from the independent audit of the tip, on
`AUD-T1-10` (the staff arm of the attachment delete route, which none of the rounds below examined).
Fixed forward on [t1/r1-attachment-delete](t1-r1-attachment-delete.md); this branch stays frozen as the
audit record.

Four requested usability changes. Three of them needed routes that **did not exist at all**, and the
fourth turned out to be writing to nowhere. Then three audit rounds, which found more in these 500 lines
than in the entire read-side workstream — because every one of these features hands somebody a new power.

Commits: `42b1035` (the four features) · `39d6f93` · `e1095f7` · `516e92a` (audit fixes) · `51956b6`
(text).

---

## The four requests, and what each actually was

### 1. "When a task is completed you cannot reopen it, even though you should be able to"

**Problem.** There was no reopen path of any kind. `reject-completion` *looks* like one, but it sends
back a task that is still **pending** approval — so it writes no state, and once a task was genuinely
`1_done`, nothing in the system could undo it. A completion made in error, or on the wrong task, was
permanent. (Logged long before as UID 1238; this closes it.)

**Fix.** `POST /tasks/:id/reopen`, carrying the same authority as approving and rejecting —
`approveTaskCompletion` plus project scope — on the reasoning that **reopening reverses a sign-off, so it
belongs to whoever could have made it**. Not client-reachable. It refuses a task that is already open
(409) rather than silently "succeeding", clears any stale approval so a phantom sign-off cannot resurface,
and writes `state` only — never the stage, because completion never moved it.

### 2. "When a document is uploaded it cannot be deleted"

**Problem.** No delete route existed. A mis-uploaded file was permanent, and on a client's collection task
it stood as evidence for a request they had not actually satisfied.

**Fix.** `DELETE /attachments/:id`, with two authorities because the two callers mean different things:
staff with write authority on the task may remove anything on it; a **client may remove only a file they
uploaded, and only while the task is still open** — after sign-off the file is what the decision rests on.

The interesting part is *"theirs"*. It cannot be inferred: every Odoo write in this app goes through one
shared API account, so `create_uid` is identical for a client's upload and the firm's, and "referenced by
no message" *also* matches a staff file attached without a note. So ownership is **recorded at upload** —
the attachment is stamped with its client-company partner id — and the delete gate reads that stamp.
Files uploaded before this shipped carry no stamp and are therefore not client-deletable: fail closed, and
the firm can still remove them.

### 3. "A manager should be able to change the deadline and priority, but not the stage"

**Problem — worse than it looked.** The "Admin edits" panel wrote to **localStorage and nothing else**.
There was no task-update route on the server at all, so every edit was a private per-browser overlay that
no colleague saw and Odoo never learned about. Granting managers access to *that* would have handed them a
private scratchpad, not an edit.

**Fix.** `PATCH /tasks/:id` writes to Odoo, with authority **per field**, because the fields are not the
same kind of thing:

- **deadline / priority** — scheduling. Anyone with write authority on the task, which is what lets a
  manager edit them, as asked.
- **stage** — *not* scheduling. A task's stage decides its **phase**, and the phase decides whether a
  client may read and write the task at all. Moving a task between stages is therefore the same class of
  act as editing the phase map, and carries the same capability. Handing it to everyone who can reschedule
  would have re-opened the escalation the previous workstream spent four audit rounds closing — one field
  over, per task instead of per template.

Edits apply optimistically and roll back if the server refuses, so the panel never shows a value that was
not saved.

### 4. "Roles and positions should be better structured, to include each privilege"

**Problem.** Two flat, unrelated grids: a list of pages, then a list of capabilities, with nothing
connecting them. That hid two things — what a position can actually *do* inside a section it has been
given, and that **a privilege is inert without its page** (granting "Add & manage CRM leads" to a position
that cannot open CRM did nothing, silently).

**Fix.** Each section now lists the privileges that act inside it, with the ones belonging to no section in
their own group. A privilege ticked under a section that is off now **says so** instead of being quietly
ignored. The saved shape (`allowedPages` + `actions`) is unchanged, so the server contract and
`sanitizeRolePayload` are untouched — this is presentation, and the audit confirmed it.

---

## What the audit found — three rounds, six findings

Every one was real. Three were mine outright; the pattern in them is the point.

### Round 1

**A fail-open in the delete gate (critical).** `taskClientPartnerId` returns `null` on any RPC error →
the marker collapses to `""` → and a firm-uploaded attachment's `description: false` **also** stringifies
to `""`. The two matched, so **a single transient timeout turned "is this yours?" into "yes"** and the
client deleted the firm's documents. Measured: 200 returned, unlink recorded, file gone. Every neighbouring
gate in that file already failed closed; mine did not. Fixed by resolving the marker first and refusing an
empty one.

**Evidence could be withdrawn mid-approval (high).** A client uploads, submits, deletes the file — and the
manager approves a task with nothing behind it. `approve-completion` never re-checked, which was dormant
only because evidence *could not vanish* before this branch. Fixed on both paths: the client's delete is
refused while an approval is pending, **and** approve-completion re-checks — because a staff member
deleting the file and then approving reaches the same place.

**The marker came from the wrong field (medium).** It derived from `task.partner_id` — the exact field the
read gate refuses to trust, because it is settable and where it disagrees with the project it hands the
task to the wrong tenant. On a cross-wired task a client's upload was stamped with **another tenant's id**.
Fixed by making `taskClientPartnerId` project-first, which also closed UID 1256.

### Round 2 — the one I most regret

**The evidence re-check refused the portal's own written-update path (high, over-tight).** The portal's
main submission route posts the client's raw text; `taskMessageCount` counts only messages carrying the 📝
work-update marker, which **only the staff panel adds**. So the approval was born with zero countable
evidence and my new check refused it **forever** — on a requirement (`REQ_EITHER`) whose own rule is that a
message alone is sufficient. Worse, the error blamed a deletion that never happened, which would have sent
an approver to reject a client who had done nothing wrong.

**The fix, and why not the obvious one.** Three options were on the table; two of them (tag client updates,
or make them countable) change what counts as evidence for `/complete` on the same tasks — a product change
riding inside a bug fix. Instead the approval now records **the evidence as it stood at submission**, and
sign-off refuses only a **decrease**. An absolute threshold *looked* equivalent and was not: "never had a
countable document" and "had one and lost it" are different facts, and only the second is a defect.

### Round 3

**A failed baseline capture silently disabled the control (high).** The capture swallowed its error and
**omitted the key**, making "capture failed" byte-identical to "recorded before this shipped" — so one
broken read turned the check off and nobody was told at either end. The absence is now three-way and
explicit: captured → compare; `null` (written *precisely so it cannot be mistaken for legacy*) → fail
closed; key absent → legacy, skip. Plus normalisation on load, the same discipline `source` already gets.

**My async change opened a race (medium).** Making `recordTaskApproval` async split its `filter` and `push`
across the await, so two concurrent submissions left two entries — and `.find()` then read the **more
permissive** baseline. That atomicity was free when the function was synchronous; an `await` removed it
without saying anything.

---

## What I got wrong, and what it looked like

Worth recording plainly, because the shape repeats:

- **The last three BLOCKs were all mine and all the same species: I added a control without checking which
  legitimate path it closed.** The read-side work found leaks; the write-side work found lockouts. A new
  gate needs *both directions* tested before it ships.
- **A comparison is not a gate unless the failure of its inputs lands on the deny side.** The fail-open
  was one `String(x || "")` away from correct, and it read as fine.
- **Five vacuity traps in my own probes**, all caught by running against the parent: a mock that *recorded*
  `unlink` without removing the row (so "the evidence was removed" was never simulated); a failure
  injection so broad it tripped the read gate, which denied first and hid the thing I was testing; a probe
  using a task where the old and new code agree; a probe targeting an attachment id that did not exist, so
  it passed on a 404 instead of the rule; and a guard that skipped the write when the last row was deleted.
- **One claim I made that was not true.** An earlier commit message said an inconsistency was "logged
  instead" — the row did not exist. It does now (UID 1270).

The auditor corrected itself twice, too: it confirmed the async race was **worse** than it had first
reported, and it **withdrew its own advice** to defer the countability item — because the change it had
asked for introduced an absolute bar, which is exactly what that inconsistency breaks.

---

## Verification

`docs/t1-audit-remediation-matrix.mjs` — **129/129**, asserting on recorded mutations and on the on-disk
approval record, never on status codes. Non-vacuity against each parent, per round: **83/99**, **103/111**,
**117/119**, **124/129** — every finding reproducing exactly, including the fail-open returning 200 with
the unlink recorded, and sign-off completing a task whose evidence had been withdrawn.

The proof that matters most is a *pair*: the written-update path returns **409 on the broken commit and
200 on the fix**, while withdrawn evidence still refuses on **both** — so the legitimate path was restored
without weakening the control.

Full suites at the tip: rbac-stage1 118/118 · rbac-stage2 78/78 · crm-hotfix 132/132 · project-managerid
26/26 · t1-portal-read-enforcement 132/132 · t1-portal-write 27/27 · t1-portal-scope 18/18 · task-status
14/14, plus every other T1/P4 matrix. Build clean.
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

---

## Open follow-ups

| UID | what | why it is not blocking |
|---|---|---|
| **1270** | a client's written update does not **count** as evidence anywhere, despite `REQ_EITHER` saying a message alone suffices | pre-existing — the approve path never used to look. **Re-scoped as more urgent**: it now has a dependent route, since the no-pending-entry branch applies an absolute bar |
| **1271** | a task completed from a written update cannot be re-signed-off after a **reopen** | not a dead end — a staff work note or a re-submission clears it, and it resolves when 1270 does. The misleading error text was fixed immediately |
| **1272** | `taskClientPartnerId` failures are **silent** on the upload and message paths (upload returns 201 with no marker; message posts with no author) | no security consequence; silent wrong-state |
| 1267 | the client attachment listing should become an allowlist | design ready, but it changes what a client **sees** — a staffer sharing a file by attaching it directly would stop reaching them. Needs a product call, and an explicit answer for pre-marker uploads, which satisfy neither limb |
| 1268 | the delete route is a 404-vs-403 existence oracle | low; answer identically for absent and forbidden |
| 1269 | a client can delete their document but not their own chatter message | product call: mirror the rule or document the asymmetry |

## A note on the tip

> **Corrected (AUD-T1-08).** The description below is wrong and is kept only so the correction is legible.
> `51956b6` was **not** text-only: the response BODY changed — `evidenceGateError(requires)`, which is
> requirement-aware, was replaced by one hardcoded string. Condition, status and control flow were indeed
> identical, and neither string is client-reachable, so there is no disclosure consequence — but there was
> a real usability one: on a document-only task an approver was told to add a work update, which will
> never satisfy the gate. The operator was offered "merge either commit as you prefer" on the strength of
> the text-only claim, and the two commits are not behaviourally identical on the wire. The
> requirement-specific clause is restored on `t1/r1-attachment-delete` (R-3a).

The ALLOW is against **`516e92a`**. `51956b6` was described as text-only — two error strings and their
comments, verified with `git diff 516e92a -- server/`; the sole non-comment change is one `if` reformatted
across lines, with the condition, status code and control flow identical. Both strings were misreporting the task's state:
one told an approver to "add a message" to a task that visibly has one, and the other named only `source`
in a warning that now also covers the evidence baseline. If you would rather merge exactly what was
audited, `516e92a` is that commit.
