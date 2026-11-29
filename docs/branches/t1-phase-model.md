# t1/phase-model

**Tip:** `a20935b` · **Base:** `t1/client-access-batch1` (`b1ac8d6`) · **Pushed:** yes ·
**Verdict:** ALLOW after **three** audit rounds (two BLOCK, then ALLOW)

The heart of the workstream: a **phase model** that says which task stages a client may see, a
per-contact **category grant**, and the **read enforcement** that makes both real on every
client-reachable endpoint. This is the branch that closed a **measured** leak — see the README: the measurement was taken
on a demo server, not a production one.

Commits (oldest first): `5eec261` · `d8d3777` · `080c17c` · `f7e7175` · `981ae0a` · `822b6f1` ·
`8d94349` · `cd53858` · `a58123e` · `70b1112` · `01e40d7` · `c340d34` · `a20935b`.

---

## T1.4b — the phase model, then reading from it (`5eec261`, `d8d3777`)

**Problem.** The portal decided which tasks were "collection" (client-facing) work via a browser-side
regex on the stage **name** (`/data.*collection/i`). That is not enforcement and it failed **open**:
"Data Collection Review" and "Data Cleanup — Collection Notes" both matched, and any client-side test
is bypassable. Stage ids are **per-project** (the same stage name has a different id in every
project), so a global stage→phase table can't be built.

**Fix.** A phase is declared on the service **template** (`collection` / `internal`) and **pinned per
Odoo stage id** the first time a task in that stage is seen (`5eec261`, deliberately inert — pins but
changes no behavior). Then `d8d3777` switches the portal to read the server-stamped phase and deletes
the stage-name regex. Unresolved stages stay `internal` (fail closed) — a stage we can't classify
never reaches a client.

**A process failure worth recording.** `5eec261` was first committed containing **no
implementation** — only the harness — because a pre-commit non-vacuity run restored `server/index.js`
from HEAD while HEAD was still the parent, reverting the work; the inert-behavior suites then passed
over an unchanged tree. The Auditor caught it (identical blob on both commits). The correction adopted was
a **commit-first, compare-second** verification order with an explicit post-restore blob check — a
**convention followed by hand, not tooling**. Nothing enforces it: no hook, no CI step. Recorded as
AUD-T1-11 / UID 1277, because a documented control that does not exist is worse than none. What was
fixed is the harness comment in `docs/p4-grid-access-matrix.mjs`, which was still teaching the
procedure without the blob check.

**Proof.** `docs/t1-phase-model-matrix.mjs` (17/17), `docs/t1-portal-phase-read-matrix.mjs` (16/16).

---

## T1.5 — the per-contact category grant (`080c17c`, audit fix `f7e7175`, `981ae0a`)

**Problem.** A client contact should see only some *sections* of their portal (`collection`,
`progress`). This ticket stores that grant and reuses one checkbox grid for it — but the null-vs-empty
cliff is load-bearing: `null` means "not set ⇒ default (both)", `[]` means "granted nothing".

**Audit BLOCK (fixed `f7e7175`).** The invite route wrote the grant guarded on
`"portalCategories" in body && role === "client"`, so **demoting** a client to staff skipped the
write and left a stale grant that a later promotion resurrected. Fixed as an **invariant**: a
non-client account clears its categories *unconditionally* on both writers (invite and PUT), which
also closed the "PUT demotes while omitting the field" case. `981ae0a` closed a fifth path —
`seedAdminAccount` moving an account out of `client` — so "a non-client never holds categories, by any
route" is literally true.

**Proof.** `docs/t1-portal-categories-matrix.mjs` (17/17), including the cliff and every demotion path.

---

## T1.6-a — enforce the category grant on every client read

The category grant was stored (T1.5) but enforced **nowhere**. `822b6f1` made it real, and then three
audit rounds hardened it. The headline property throughout: **the category trim runs strictly *after*
the tenant filter**, so a grant can only ever *remove* a client's own rows, never widen the clientId
boundary. Proven as a swept set relation over 13 grant variants across 2 tenants.

### `822b6f1` — the initial enforcement
Tasks trimmed by phase, milestones/engagements/CRM-feed gated on `progress`, and — the real find — the
**evidence and attachment-download routes were gated on ownership alone**, so a collection-only contact
could read the chatter of, and download the firm's draft workpapers from, *internal* tasks in their
own projects. Both funnel through `callerMayAccessTask`, so the gate went there: one place, and future
client-reachable task routes inherit it. Non-vacuity: 30/45 on the parent (the failures *were* the
leaks) vs 45/45 on the commit.

### `cd53858` — audit BLOCK #1, two issues
- A `[]` grant ("granted nothing") still shipped **every project row** — carrying the internal
  `description`, the assigned staffer's identity, and `taskCount` (which comes straight from Odoo and
  counts the tasks just withheld: a work-volume oracle). Fix: client project rows built from an
  **allowlist**, and no rows at all when nothing is granted.
- `portalCategoriesFor` treated any non-array as "not set" and returned the **full** grant — harmless
  before T1.6 (it decided nothing), but this commit promoted it into the authorization decision for
  five routes. Fix: only `null`/`undefined` mean "not set"; every other non-array **denies loudly**.

### `a58123e` — client task ownership by the PROJECT, not `task.partner_id`
Pre-existing, but it lived in the helper T1.6-a modified, so it was fixed here. `callerMayAccessTask`
preferred the task's own `partner_id` and fell back to the project's. Where they disagree this was
wrong **both** ways: a task in Beta's project tagged with Acme's partner was readable by Acme (a
cross-tenant leak) **and** the legitimate owner was *denied* their own task when it carried a foreign
tag (a lockout the first audit had understated). Ownership now follows the project only — which is
also the sole choice that agrees with `/data`'s own scoping.

### `70b1112` — audit BLOCK #2, "fixed the instance, missed the class"
- A fail-open **I introduced** in `cd53858`: routing the read path through the write sanitizer brought
  its `.trim()` along, so a stored `[" progress "]` went from *granting nothing* to *granting the whole
  progress section* — the exact fail-open the guard three lines above it exists to prevent. Reverted to
  strict membership on the read path; normalization stays on the writer.
- The field allowlist had been applied to one of the **four** populated arrays in the `/data` return.
  Task rows shipped internal notes and `allocatedHours` (hours booked to the client's job); milestone
  `taskIds` re-opened the withheld-work oracle on the milestone; and `taskStages` — read firm-wide with
  no tenant filter — handed every client the firm's whole workflow vocabulary. All four now go through
  one `rowPicker`; `taskStages` is withheld and not even fetched on the client path.

### `01e40d7` — internal **lead** notes reached clients
`GET /crm/:id/activities` shipped every entry and trusted a **browser-side filter**
(`PortalView.jsx:66`) to hide internal ones. A client hitting the URL with their own session got the
firm's internal commentary verbatim. Moved the filter server-side for client callers — provably not a
restriction, since it removes exactly what the browser already discarded.

> **Corrected after audit (AUD-T1-02).** The T1.6-a5 claim below — "internal task notes no longer reach
> a client" — was **overstated**. It withheld the note's *text* while still serving the **attachment the
> note carried**: its id, filename, mimetype, size, date, and (via the download route) its bytes. The
> withholding granularity was the message; the authorization granularity was the task. Closed on
> `t1/audit-remediation` (`6ec9bc7`, R-2), which withholds everything derived from a withheld message
> across all three surfaces. Read the claim below as scoped to message *bodies* only.
>
> **Also corrected (AUD-T1-01).** The T1.4b claim that the phase is "declared on the template" omitted
> that, until `6ec9bc7`, *any zero-capability staff account could rewrite that declaration* — making
> `phase` a forgeable authorization input — and that a pin created under a poisoned template survived
> the template being corrected.

### `c340d34` — internal **task** notes reached clients (the measured one)
The paired route. `GET /tasks/:id/evidence` returned Odoo `mail.mt_note` entries — the subtype whose
*entire purpose* is to be invisible to portal users. The tell was `fetchOdooMessages` fetching
`subtype_id` and discarding it. Fixed with an **allowlist** (only `mail.mt_comment` survives),
resolved by **xmlid** (`check_object_reference`) — not by name (translated) or id (per-database) —
failing closed if the subtype can't resolve. **A read-only probe (`docs/live-readcheck.mjs`) later confirmed 272 such internal notes existed on
real task chatter** — on `testodoo.kozman.co`, which is a **demo** server, so read this as a
pre-go-live defect in deployable code rather than an active incident. The route was reachable and the
notes were there: this removed a real hole, not a latent one.

### `a20935b` — the sixth and last class member
Raised as non-gating but closed anyway (the sweep had stopped one member short three rounds running).
`publicEngagement` spread the whole stored record, so a `progress`-granted client received `managerId`,
`leadId`, the scheduler's bookkeeping and an internal SLA field — twenty fields down to nine via an
allowlist.

**Proof.** `docs/t1-portal-read-enforcement-matrix.mjs` (grew to 132/132; each fix proven non-vacuous
against its parent). The Auditor's own harness reached 281 assertions and verified the freeze, the
ordering property, and fail-closed-under-outage on every gate.

---

## Test-infra (`8d94349`)
`rbac-stage1-matrix.mjs` had a hardcoded absolute fixture path from the machine it was written on — the
only regression suite that couldn't be re-run elsewhere, which is exactly the suite you most want before
a security change. Made it honor `CRM_FIXTURES` like the other three. Same default, no behavior change.
> **Superseded by R-10.** Honoring `CRM_FIXTURES` was not enough — the *default* still pointed at a
> machine-specific scratch path, and the fixtures themselves were never committed, so all four suites
> still could not run from a clean clone. R-10 repointed the default to committed synthetic fixtures
> under `docs/fixtures/` (see the AUD-R1-F-12 correction below), so the default now resolves for anyone.

---

## Process notes from this branch

- **Committed to the branch mid-audit once** (`01e40d7` landed while the Auditor was measuring
  `70b1112`), which silently invalidated the audit's first run — it executed against the wrong tree
  under the old SHA. Caught only because a SHA looked off. **Correction adopted:** branches are frozen
  during an audit, and the Auditor now verifies the freeze independently.
- **Two of my own harness assertions passed vacuously** (an empty `project.task.type` table; unseeded
  engagements) — both caught and fixed, both now paired with live presence checks.

### Regression at tip
rbac-stage1 118/118, rbac-stage2 78/78, crm-hotfix 132/132, project-managerid 26/26, t1-portal-scope
18/18, and every other T1/P4 matrix; build clean.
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
