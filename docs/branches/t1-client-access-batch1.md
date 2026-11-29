# t1/client-access-batch1

**Tip:** `b1ac8d6` · **Base:** `main` (`5dc0815`) · **Pushed:** yes · **Verdict:** ALLOW

The foundation batch: give a client account a real link to a client company, scope the portal's data
to that company, and fix the adjacent access bugs surfaced along the way. Everything here is
*plumbing* the later branches build on — the id-based scoping, the normalizer `partnerId`, the
provisioning UI.

Commits (oldest first): `cdd8a6a` · `757b4e9` · `65ed735` · `c1a2a8c` · `ae967fb` · `c9e50c0` ·
`05f5886` · `b1ac8d6`.

---

## T1.3 — client-company provisioning (`cdd8a6a`, audit fix `757b4e9`)

**Problem.** A client account was tied to its company by *name* (a fragile `#136` fallback that
matched on display strings), there was no UI for an operator to pick the client company, and nothing
verified that the id an operator entered actually resolved to a real company in Odoo. A typo silently
tagged an account to an arbitrary partner id.

**Fix.** A required client-company picker in OrgView (client role only, lazily loaded), a new
`GET /integrations/odoo/client-companies` endpoint gated on `manageMembers`, and a write-time
`verifyClientCompanyId` that confirms the id is a company (`is_company`) — best-effort: it rejects a
*known-bad* id when Odoo answers, and lets a provisioning through on an Odoo outage rather than
blocking the operator. The brittle `#136` name fallback was deleted: `callerClientRef` reduced to
`{ id }`, and every name-based deny-guard rewritten to key on the id.

**Audit BLOCK #1 (and its fix, `757b4e9`).** The new `/client-companies` endpoint self-gated on
`manageMembers`, but it was **not** added to `STAFF_READ_ALLOWED` — so the outer `staffScopeDeny`
allowlist 403'd every non-admin provisioner *before* the handler ran. The UI then hard-disabled the
submit button on an empty, 403'd dropdown, locking legitimate provisioners out entirely. This is the
mirror of a leak: an over-tight gate is as much a defect as an open one. Fixed by allowlisting the
route; a both-directions check (a CFO *can* provision, a plain employee cannot) was added.

**Proof.** `docs/t1-provisioning-matrix.mjs` (26/26).

---

## P2.1 — ship `partnerId` in the Odoo normalizers (`65ed735`)

**Problem.** The portal scoped by client *name*, which is fragile (a project owned by a contact of
the company, whose display name differs, was wrongly excluded). Scoping needs the client-company
*id*, but the normalizers didn't expose it.

**Fix.** `partnerId: Array.isArray(x.partner_id) ? x.partner_id[0] : null` added to
`normalizeOdooInvoice/Project/Task/CrmLead`, mirroring the existing `userId`/`companyId`, so every
downstream scoper can key on the id.

**Proof.** `docs/t1-normalizer-partnerid-matrix.mjs` (11/11).

---

## T1.2b — scope `/data` for a client by clientId (`c1a2a8c`)

**Problem.** The client `/data` branch returned a withheld-empty payload — safe, but the portal
showed nothing. Clients needed their *real* projects/tasks/closings.

**Fix.** The client branch now builds a company-scoped payload: it resolves the client's full partner
set (`commercial_partner_id = me.id`, so a project owned by a *contact* of the company still counts)
and filters projects/tasks/milestones to that set. The portal then **trusts** the server scope
instead of re-deriving it from a fragile client-side name match.

**Proof.** `docs/t1-portal-scope-matrix.mjs` (later 18/18), plus the browser side dropped its
name re-filter (`myProjects = projectsWithTasks`).

---

## P4.1 — stop the page-access grid revoking Closings (`ae967fb`)

**Problem (and a corrected premise).** The handover prescribed a fix, but plan-first found the
prescription wrong: the custom page-access grid appeared to "revoke" a role's Closings/Contacts, but
those are **deliberately role-based**, not page-toggle-based. The real bug was an ordering one: a
role-level Closings check sat *after* the `allowedPages` early-return, so it never ran.

**Fix.** Moved the Closings role-check *ahead* of the early-return (`src/lib/permissions.js`), and
dropped the inert toggles that implied a control the grid never had.

**Proof.** `docs/p4-grid-access-matrix.mjs` (15/15).

---

## T1.4 Part 1 — data-collection accepts "either" and message requirements (`c9e50c0`)

**Problem.** The portal's data-collection card matched requirements with `startsWith("📎")`, which
silently dropped `💬` (message) and `💬📎` (either) requirements — the exact "an update *or* a
document satisfies this" case the card's own copy promised.

**Fix.** `export const isRequirementTask = (name) => /^\s*[💬📎]/u.test(...)` in
`src/lib/messages.js`, matching all three badge types.

**Proof.** `docs/t1-portal-requirement-filter-matrix.mjs` (11/11).

---

## P0.1 — a "would go dark" gate on the clientName-strip migration (`05f5886`)

**Problem.** A migration strips the stored `clientName` from accounts (now that the company link is
id-based). But an account that is `client`-roled, has a `clientName`, and has **no** valid `clientId`
would be left with *nothing* — dark, unable to resolve its own company.

**Fix.** The migration computes `wouldGoDark` (client accounts with a name but no sanitizable id)
first, and **aborts the whole migration** (returns false, logs loudly) if any exist, rather than
half-applying a destructive change. Fail closed on a destructive migration.

**Proof.** `docs/t1-migration-gate-matrix.mjs` (8/8).

---

## Test-infra (`b1ac8d6`)

Synced the `rbac-stage1` F-client assertion with T1.2b's now-scoped `/data` (the old assertion
expected the withheld-empty shape). A test kept honest with the behavior it guards.

---

### Verification summary
`docs` matrices for each ticket above, plus the four regression suites green:
rbac-stage1 118/118, rbac-stage2 78/78, crm-hotfix 132/132, project-managerid 26/26.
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
