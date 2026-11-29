# T1 client-access workstream — branch index

Six stacked branches deliver the T1 tickets (client provisioning → portal data scoping → read enforcement
→ write path), then the audit remediation, then four requested usability features, then the fix for the
one finding that blocks the merge. Each is a self-contained batch, built under a Builder/Auditor
discipline: plan → build → **independent adversarial audit** → operator merge.

Every earlier tip is **frozen** as the audit record; everything is fixed forward. **The tip of the stack
is the only mergeable commit** — and nothing merges until its delta audit clears.

```
main (5dc0815)
  └─ t1/client-access-batch1 (b1ac8d6)        ── T1.3, P2.1, T1.2b, P4.1, T1.4pt1, P0.1
       └─ t1/phase-model (a20935b)             ── T1.4b, T1.5, T1.6-a   (read enforcement)
            └─ t1/portal-writes (cf4d54e)      ── T1.6-b/c, UID 1255    (write path)
                 └─ t1/audit-remediation (dc5b764) ── AUD-T1-01..06, R-1..R-6
                      └─ t1/portal-usability (4455928) ── reopen · delete · task edits · role privileges
                           └─ t1/r1-attachment-delete (open)    ── R-1 (AUD-T1-10) + R-3a..R-3d
```

The branches are **stacked**, so a single PR from the tip merges the entire workstream. **All six are
pushed to `origin`**; `main` is untouched.

| branch | tip | detail | status |
|---|---|---|---|
| [t1/client-access-batch1](t1-client-access-batch1.md) | `b1ac8d6` | provisioning + portal scoping foundation | pushed — **do not merge alone**, see below |
| [t1/phase-model](t1-phase-model.md) | `a20935b` | phase model + category grant + **read enforcement** | pushed, superseded by the remediation |
| [t1/portal-writes](t1-portal-writes.md) | `cf4d54e` | client **write path** + honest UX + shared done-ness predicate | pushed, superseded by the remediation |
| [t1/audit-remediation](t1-audit-remediation.md) | `dc5b764` | fix-forward for every audit finding | pushed, **ALLOW** at `f40343f` |
| [t1/portal-usability](t1-portal-usability.md) | `4455928` | reopen a task · delete a document · real task edits · structured role privileges | pushed, **BLOCK** (AUD-T1-10) |
| [t1/r1-attachment-delete](t1-r1-attachment-delete.md) | **open** | R-1 (the merge blocker) + R-3a–R-3d | pushed, **awaiting delta audit** — the mergeable tip |

## Merge from `t1/r1-attachment-delete` only — and not until its delta audit clears

The earlier tips are kept **frozen** at the SHAs above as the audit record, and an independent audit of
`4455928` returned **BLOCK on `AUD-T1-10`** — the staff arm of the attachment delete route. That fix, plus
the four smaller items, is `t1/r1-attachment-delete`, which contains the whole stack. **One PR from its
tip merges the workstream — after the delta audit clears, and not before.**

`AUD-T1-09` (the client attachment allowlist, R-2) is authorised but sequenced **after** R-1. It gates
go-live rather than the merge.

**`t1/client-access-batch1` must not be merged on its own.** It is the branch that makes `/data` return
real client projects and tasks — at `main`, `/data` was `client-withheld` with zero projects, so a client
held no task ids at all. Merging it without the read enforcement that lands later in the stack would hand
out task ids with no gate in front of them: it would **arm** the internal-note leak rather than
close it.

## The one thing worth knowing

The read-enforcement branch closed a **measured** leak, not a theoretical one. A read-only probe
(`docs/live-readcheck.mjs`) confirmed **272 internal notes** were reachable by clients through the
task-evidence route before `c340d34` — on `testodoo.kozman.co`, which is a **demo** server. There is no
production deployment and no live client account, so this is a pre-go-live defect in code that will be
deployed, not an incident. The leak and the fix are both real; the word "production" was not.
`6ec9bc7` additionally closes the attachments those notes carried, which `c340d34` did not.

**Operator action, tracked separately:** confirm from the live `DATA_DIR/accounts.json` whether any
client account exists. If zero, none of these findings is currently reachable by anyone. Do not infer
this from a repo copy.

## Conventions used across all three

- **Adversarial audit before merge.** An independent Auditor re-derives every claim with its own
  fixture, proves the hole exists on the parent commit first (non-vacuity), and asserts on recorded
  effects (DB mutations, wire payloads) rather than status codes. **Six BLOCKs** were issued across the
  workstream; every one was real, and each is documented in the per-branch files — including the three
  that were caused by a fix rather than found in the original code.
- **Isolated harnesses** (`docs/*-matrix.mjs`) mock Odoo on loopback; the live host is never
  contacted by a test. Each fix is proven load-bearing by running the same harness against the parent.
- **Fail closed.** Every gate denies on an unresolved identity, a malformed grant, or an Odoo outage.
- **Allowlists over denylists** for anything a client receives, so a field added later is withheld by
  default rather than leaked.

## Superseded scratch branches

The per-ticket local branches — `t1/grid-fix`, `t1/migration-gate`, `t1/normalizer-partnerid`,
`t1/portal-doc-filter`, `t1/portal-scope`, `t1/provisioning-ui` — were the individual ticket
work-in-progress. Their commits are consolidated into `t1/client-access-batch1` and they are not
documented separately here; batch1 is the reviewable unit. `t1/complete` (origin) is an earlier
handover draft, also superseded.

## Audit findings and their remediation — read-side workstream (all fixed, **ALLOW** at `f40343f`)

| ID | finding | severity | fix |
|---|---|---|---|
| AUD-T1-01 | `phase` was a **forgeable authorization input** — a zero-capability employee could PUT a service template reclassifying internal stages as client-facing; and a pin created under a poisoned template **survived the correction** | BLOCK | R-1a two-tier gate on the `/services` family; R-1b pin becomes a cache re-validated against the template on every read, plus a re-derive migration |
| AUD-T1-02 | anything **derived from** a withheld message was not withheld with it — the internal note's text was hidden while its attachment's id/name/type/size/date and **bytes** were served | BLOCK | R-2 predicate in the Odoo domain across all three surfaces; both gates (listing *and* download-by-id) |
| AUD-T1-03 | CRM activities filtered **after** the Odoo limit → a lead with 200+ internal entries renders an empty updates card | follow-up | R-3 predicate narrows the domain |
| AUD-T1-04 | `POST /tasks/:id/complete` had no capability or SoD check (pre-existing) | follow-up | R-4 both checks added; the branch doc's claim re-scoped |
| AUD-T1-05 | the evidence gate counts withheld internal notes (latent) | note | R-5 kept inert, with a test that fails if either route is allowlisted |
| R-6 | `taskApprovals.source` was not re-normalized on load | question | **answered clean** (all three writers derive it from the session) and normalized on load anyway |
| AUD-T1-06 | the first two remediation passes gated the phase **field**, and two routes changed the effective phase set without touching it — PUT's prune and DELETE. A manager performed the full escalation *without touching a phase map* | BLOCK | one **effect** gate across all four routes, comparing the resolved phase of every stage name; provably complete, and *less* over-tight than the field check it replaced |

## Open follow-ups (logged, not blocking)

| UID | what | severity |
|---|---|---|
| 1248 | a client GET writes the stage-phase pin file | **reduced** by `6ec9bc7` — an unchanged pin is now a no-op |
| 1254 | attachment download existence oracle | **folded into AUD-T1-02 and re-rated** from oracle to disclosure; closed by R-2 |
| 1256 | `taskClientPartnerId` is task-first, not project-first (authorship drift) | **closed** — made project-first on `t1/portal-usability` |
| 1257 | client portal submissions are not written to the audit ledger | completeness |
| 1267–1272 | six items from the usability audit — see [t1/portal-usability](t1-portal-usability.md) | 1270 is the one to look at first: it now has a dependent route |
| 1273 | `PATCH {stage}` gates on the field, not the effect | over-tightness; **deliberately skipped** — it loosens a gate, and every loosened gate here has arrived with a finding attached |
| 1274 | stage picker offered cross-project stages | **closed** by R-3d |
| 1277 | AUD-T1-11 — the documented "commit-first, compare-second with a blob check" process fix was never built | **half-closed**: the harness comment that taught the unsafe procedure is fixed; no tooling enforces it, and the doc now says it is a hand-followed convention |
| 1278 | AUD-T1-12 — three of four `finalizeTaskComplete` callers write no ledger entry | part (b), the `"System"` actor, is **closed** by R-1 in `appendAudit`; the missing entries are not |
| 1280 | `testodoo.kozman.co` is a **demo** server | **closed** — every "live/production" claim in these docs corrected |
