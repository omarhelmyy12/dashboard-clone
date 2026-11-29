# Branch — R-11: the last two client blockers

**Base:** `main` @ `e1e7fc8` — fetched and confirmed. **R-8d is NOT merged**; `t1/r8d-followups` @ `0eb60a3`
sits unmerged beside it, so this branch does not contain that work.
**Branch:** `t1/r11-client-blockers`, pushed the day it was created.

Frozen tips checked before and after: `b1ac8d6` · `a20935b` · `cf4d54e` · `dc5b764` · `4455928` ·
`3228e76` — all unmoved.

**Harness:** `docs/client-blockers-matrix.mjs` — **17/39 at base, 39/39 on branch.** Base run against a
detached worktree via `T1_APP`, not a stash.

---

## Line numbers — every one had moved

| Cited | At `e1e7fc8` |
|---|---|
| `sanitizeStagePhases` `:749-757` | **880** |
| `resolveStagePhaseByName` `:764-777` | **895** |
| `withheldAttachmentIdsForTask` `:2685-2698` | **3765** |

---

## R-1 — the case-variant stage key (UID 1304)

### The fix, in three parts

**Fold the key at storage.** `sanitizeStagePhases` trimmed but did not case-fold, while the resolver
trims *and* folds — so two spellings persisted as distinct keys that normalise onto one name. It now
folds, and returns `{ ok, value, conflicts }` so a refusal is a value the caller must handle rather than
a `null` it can mistake for "no phases declared".

**A collision inside one map REFUSES, never merges.** Folding two keys that declare different phases into
one slot would let the last one win — the auto-pick failure, in a new place.

**Report what changed.** `phaseEffectDiffers` computed the exact set of names whose resolved phase
changes, used it as a boolean and discarded the detail. `phaseEffectDetail` returns it; the response
carries `phaseEffect` and the ledger line now reads
`created service "X" with 1 stage(s) — client visibility changed for 1 stage name(s): "signoff" internal→collection`.

### Why the resolver had to learn a third answer

`resolveStagePhaseByName` returned `null` for **two different situations** — nobody declared this name,
and several live templates declare it differently — and both are served as `internal`. That conflation is
what made this silent: an operator who contradicts an existing template gets the same outcome as one who
declared nothing.

`resolveStagePhaseDetail` returns `{ phase, reason, declaredBy }` with `reason ∈ resolved | unknown |
conflict`. A contradiction is refused **for everyone including a `manageRoles` holder**, because it is not
a decision anyone is authorised to make — it is an ambiguity. "Internal because nobody declared it" stays
allowed; it is an ordinary fail-closed state.

### THE DECISION ON EXISTING COLLISIONS — refuse and surface, not migrate

A template stored before the fold may carry both spellings. **A stored collision refuses the edit and
names it.** Chosen over migration because a migration has to pick, and there is no basis to prefer either
declaration — they are equally authored. Refusing costs one edit; picking wrong silently changes what
every client sees. No production deployment exists, so the refusal blocks nobody today.

### A defect in my own first implementation, found by the harness

The gate initially filtered `phaseEffectDetail` for `reason === "conflict"` — which only inspects names
whose **served** value changed. Unresolved normalises to `internal`, so introducing a contradiction on a
name that was **already internal** produced no delta to compare and the write was allowed.

Measured: a template declaring `fieldwork: collection` against an existing `fieldwork: internal` passed,
because both sides render as `internal`.

**The ambiguity is the defect, not the visible delta.** `newStagePhaseContradictions` now detects
newly-introduced contradictions directly, independent of whether anything a client sees changes.
Pre-existing contradictions are deliberately **not** attributed to the current write — otherwise the first
collision anywhere freezes every unrelated template edit, and that is how a correct gate gets removed.

---

## R-2 — the attachment allowlist (UID 1276 / AUD-T1-09)

### From denylist to allowlist

`withheldAttachmentIdsForTask` built its set from `mail.message.attachment_ids`, and **an attachment with
no parent message can never be a member of that set.** The application's own upload route deliberately
does not link its attachment to a message — there is a comment saying so, because Odoo rejects
re-linking — so every document uploaded through the ERP sat permanently outside the withheld set.

A denylist answers *"what do we know to hide"*. A client listing must answer *"what do we know is
shared"*. Those differ by exactly the class nobody enumerated.

`sharedAttachmentIdsForTask` has **three positive limbs**: the client's own upload marker, an explicit
staff share marker, and a link to a public message. Anything else is not listed.

**The empty case is explicit.** An empty allowlist pushes `["id", "in", []]` rather than skipping the
predicate. Skipping it — which is what the denylist did when its set was empty — would list everything,
and that is precisely the fail-open being removed.

**Fail-closed now degrades the right way.** If `mail.mt_comment` cannot be resolved the message limb
yields nothing and the listing narrows. Under the denylist the same failure withheld the whole thread
*including the public message's own attachment*, leaving the message-less staff upload as the only
survivor — degradation concentrated the exposure on the unprotected class.

### Both gates, independently

`callerMayDownloadAttachment` asked `!withheld.has(id)`; it now requires positive membership. Each gate
calls `sharedAttachmentIdsForTask` itself, so disabling one does not weaken the other — asserted by
downloading by known id with the listing bypassed entirely.

### The staff share action

`POST /attachments/:id/share` — task-write authority, `{ shared: false }` withdraws it. It records a
marker on the attachment rather than linking to a message, because Odoo rejects re-linking.

Two refusals worth stating: **a client cannot call it** (a client sharing with another client would be
this very leak arriving through the fix), and **a client's own upload cannot be unshared by staff** — it
is already theirs by the first limb, and stripping the marker would break the delete gate, which reads
the same stamp to decide whose file it is.

**Legacy pre-marker uploads are hidden.** They satisfy no limb. Nothing is lost: no production deployment
exists and no client has ever seen one.

---

## Proof

- **The synthetic novel provenance is withheld by default** — the row that distinguishes an allowlist
  from a longer denylist.
- **Predicate in the domain, before the limit**, asserted on the recorded domain args:
  `[["res_model","=","project.task"],["res_id","=",4001],["id","in",[8001]]]` with `limit: 100` and
  `order: create_date desc`. The mock honours **order before limit**, or the claim would be vacuous.
- **Everything derived is withheld with the file**: id, filename, size, timestamp, and ordering —
  `create_date desc` makes index 0 a recency oracle, so that is asserted separately.
- **Discriminators intact**: own 200 · foreign 403 · internal-task 403 · admin sees all.
- **Both directions on both gates**: a legitimate template edit still succeeds; a legitimate client
  download still works.
- **The CRM route is untouched** — 0 lines of `crm/…/activities` or `callerMayAccessLead` in the diff.

## Three fixture gaps caught by running it

None was a defect in the subject:

- the mock lacked `check_object_reference`, so `publicCommentSubtypeId` returned null and **limb 3 was
  dead** — the allowlist silently degraded to "own uploads only" and still looked like a pass;
- `sanitizeServiceStages` wants `[{name, requires}]`, not `["x"]`, so template creation failed with
  "Add at least one stage" and every R-1 row failed for an unrelated reason;
- attachments carried no `datas`, so the download route 404'd **after** the gate had already allowed it.

## Re-verified, not inherited

`client-blockers` 39/39 · `rbac-stage1` 110/110 · `rbac-stage2` 78/78 · `crm-hotfix` 132/132 ·
`project-managerid` 26/26 · `email-visibility` 20/20 · `org-account-state` 19/19 · `r9-small-fixes` 20/20 ·
`tenancy-key` 34/34 · `identity-leak-check` 0 with control passing. Build clean.
