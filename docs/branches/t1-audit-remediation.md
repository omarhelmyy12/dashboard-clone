# t1/audit-remediation

**Tip:** `f40343f` · **Base:** `t1/portal-writes` (`cf4d54e`) · **Verdict:** **ALLOW** · **This is the
mergeable tip** — it contains the whole stack.

Fix-forward for every finding of the T1 audit. The three earlier branch tips carried BLOCK verdicts and
are kept frozen as the audit record; everything is repaired here.

Commits: `6ec9bc7` (R-1…R-6) · `e9c5128` (doc corrections) · `10172a4` (second pass) · `f40343f` (third
pass).

---

## Why this took four rounds

Three of the four audit rounds returned BLOCK, and the same mistake produced most of them: **I kept
gating the thing that was reported instead of the property that mattered.** Round 1 gated `PUT`; round 2
found `POST`/`DELETE` and the un-healing pins; round 3 found `PATCH .../archive`; round 4 found that the
gate itself was the wrong *shape* — it compared the phase **field**, and two routes changed the effective
phase set without touching that field.

The fix that finally held was structural, not another patch: gate the **effect**, not the field.

---

## AUD-T1-01 — `phase` was a forgeable authorization input (BLOCK)

T1.4b made the phase an authorization input — it decides which stages a client may read and write — but
left the file that defines it writable by any zero-capability staff account. `/services` had no entry in
`ADMIN_INTEGRATION_MATCHERS`, and `staffScopeDeny` returns early on non-GET.

**The escalation:** an `employee` with no capabilities `PUT`s a template reclassifying the firm's internal
stages as `collection`, turning internal work into client-**readable and client-writable** content for
every tenant using that template.

**The sharper half:** `taskStagePhaseFrom` re-resolved only when no pin existed, so a phase pinned while a
template was poisoned **survived the operator correcting the template**. Correct the template, restart,
client reads — still served.

### The fix, in three layers

1. **The family is gated** — POST, PUT, PATCH `/archive`, DELETE. All four, after three rounds of finding
   them one at a time. `addLead` is the family gate, chosen because `SettingsView` renders the services
   editor behind exactly that capability: gating on something the UI doesn't use would 403 a control the
   operator can still see and click.
2. **The phase authority is gated by EFFECT** (`rejectUnlessMayChangePhaseEffect`). It compares the
   *resolved* phase of every stage name mentioned by either the current or the proposed template set, and
   requires `manageRoles` when that changes. This replaced a field-level check that was walked past
   twice:
   - **PUT's prune** — submit the phase map *unchanged* while dropping a stage from `stages`; the handler
     prunes the map to surviving stages, deleting a declaration. Where two active templates disagreed
     about a name (unresolved ⇒ internal ⇒ hidden), removing one side let the survivor's `collection`
     become the sole answer. **A manager performed the full escalation without ever touching a phase map.**
   - **DELETE** — removes every declaration a template carried, at once.

   Two details make it correct: unresolved normalises to `internal` (which is how `/data` serves it), so
   it compares *client-visible effect* rather than declaration state; and the name set is the **union** of
   both sides, so a declaration that disappears is still compared. The first of those also made the gate
   **less** over-tight than the field check — the auditor found two of its own attacks correctly *allowed*.
3. **The pin is a cache, never an authority.** `stagePhaseOf` re-consults the template on every read via
   the name the pin remembers; the template wins, a disagreeing pin is healed, and an undeclared name (or
   templates that disagree) fails closed to `internal`. A boot migration re-derives every stored pin and
   drops the unjustifiable ones — *re-derive rather than trust*, because whether any live template ever
   carried a mis-declared phase is unknown.

---

## AUD-T1-02 — a withheld message's attachment was not withheld (BLOCK)

`c340d34` withheld an internal note's **text** while still serving the **file it carried**: id, filename,
mimetype, size, date, newest-first ordering (a recency oracle), and via the download route its **bytes**.
Authorization granularity was the *task*; withholding granularity is the *message*. Needed only a
legitimate client login — no insider, no escalation.

**Fixed** with the predicate in the Odoo **domain** (so `limit: 100` applies to the visible set) across
all three surfaces, and independently inside `callerMayDownloadAttachment` — the download takes a bare
attachment id and resolves `res_id` itself, so fixing the listing alone left it open.

The rule is *"withhold what a withheld message references"*, deliberately **not** *"allow only what public
messages reference"*: a client's own upload is referenced by no message at all, and an allowlist would
have hidden it. Its honest limit: a staff file attached with no message link is not seen by the rule — see
the follow-ups.

---

## The rest

| finding | fix |
|---|---|
| **AUD-T1-03** — CRM activities filtered *after* the Odoo limit, so a lead with 200+ internal entries rendered an **empty** updates card | predicate narrows the domain; the JS reduction stays and remains the authority. Proven with 220 newer internal entries burying one shared update: **0 before, 1 after** |
| **AUD-T1-04** — `POST /tasks/:id/complete` had no capability or SoD check | both added, the same pair `approve-completion` applies |
| **AUD-T1-05** — the evidence gate counts withheld internal notes (latent) | kept inert, with a test that **fails** if either route is allowlisted while the counts stay unfiltered |
| **R-6** — was `taskApprovals.source` trustworthy as stored? | **answered clean** — all three writers derive it from the session — and normalized on load anyway |

## The separation-of-duties detour, recorded because I got it wrong

The new SoD check on `/complete` dead-ended an admin/CEO **assignee** on a project they don't own: the
server refused while the browser's `canApproveTask` short-circuits admin/ceo on its first line, so the UI
offered a button the server always refuses.

**My first fix exempted admin/ceo server-side** — which removed the dead end by *deleting the control*,
and broke the self-approval property T1.6-b established and an audit had already confirmed
(`t1-portal-write-matrix` caught it: 27/27 → 25/27). Reverted.

The correct repair went the other way: the server keeps the control, the **browser** was corrected to
agree. A UI that offers an action the server refuses is a UI bug; it is not a reason to weaken the server.
All six call sites of that predicate now agree, and `canApproveTaskId` carries the pending entry's
`source` so T1.6-b's client-submitted relaxation is mirrored rather than dropped.

---

## Verification

`docs/t1-audit-remediation-matrix.mjs` — **70/70**, asserting on recorded effects: the service probes
check the on-disk template is byte-unchanged behind each 403, and the completion probes check no
`state:1_done` reached Odoo. Non-vacuity against each parent, per pass: **13/42**, **47/56**, **61/70** —
every finding reproducing exactly, including a manager PUT returning 200 with the declaration gone from
disk and the internal task exposed with evidence 200.

Full suites at the tip: rbac-stage1 118/118 · rbac-stage2 78/78 · crm-hotfix 132/132 ·
project-managerid 26/26 · t1-portal-read-enforcement 132/132 · t1-portal-write 27/27 · portal-scope 18/18
· task-status 14/14, plus every other T1/P4 matrix. Build clean.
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

**Vacuity traps caught in my own probes across the passes** (recorded because the general case is the
point): a DELETE probe that counted templates (1 either way, since an ungated POST had created a second);
a `/complete` probe using a non-assigned employee, so the pre-existing gate denied it before the new check
ran; a client with no category grant, under which an "internal" task is legitimately visible; an admin who
resolved to no Odoo uid, so a 403 came from the identity check rather than SoD; and a persist guard that
tested "are there pins now", which skipped the write when the migration dropped the *last* ghost pin.

## Follow-ups (non-gating, logged)

| UID | what |
|---|---|
| 1264 | `SettingsView` shows Archive/Delete to managers for templates they cannot act on. The 403 is **correct**; fix the UI, don't relax the gate |
| 1265 | `runBulkComplete`'s per-task predicate is safe only because its caller filters pending tasks — pin it with an explicit guard |
| 1266 | a dead branch in the PUT carry-forward, reachable only for an invalid stored map |
| — | forgery B (needs raw Odoo chatter); the `STAFF-workpaper.xlsx` limit of the withholding rule; R-6's normalisation being in-memory only |

## Still open, and it is the operator's to answer

Whether **any live client account exists**. If zero, none of these findings is reachable by anyone today.
It must be read from the live `DATA_DIR/accounts.json`, not inferred from a repo copy. Likewise, whether
any live template already carries a mis-declared phase — `docs/live-readcheck.mjs` is the instrument, and
it must run where the credentials live.
