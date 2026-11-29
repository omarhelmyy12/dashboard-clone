# UID 1723 authenticated account reconciliation

Account reconciliation is never a startup action and local shell access is not Administrator
authorization. The supported mutation path is:

`POST /integrations/odoo/admin/account-reconciliation`

An approved API client must first use the normal sign-in flow, retain the `kozman.sid` cookie in
memory, and verify `GET /integrations/odoo/me`. The server independently reloads the account and role
stores at preview and apply, then requires an active account whose exact role is Administrator and
whose current authority still includes `manageMembers` and `manageRoles`. Request fields such as
`actorId`, `operatorId`, email, role, position, company, or security rank are outside the schema and
cannot establish authority.

## Hold: no roster update while three Benchmark accounts are held (operator, 2026-09-26)

The operator's rule: while the three held Benchmark accounts are held, no roster update runs, for any
reason. The seven held accounts are created only by the invite apply. Before any future roster update,
remove the three from the workbook, or tell the operator first.

- The three held Benchmark accounts are the workbook's Benchmark rows for the Managing Partner, the
  Managing Director & Tax Advisory, and the Head of Partnerships & Operations. None of them has a
  Benchmark account today.
- A roster update is the apply below. It creates every Active workbook row that has no account at that
  company and email. The current workbook still lists the three, so an apply now would create them. The
  request cannot leave out single rows.
- So: send no apply, for any reason, while the hold stands. Before any future roster update, remove the
  three from the workbook, or tell the operator first.
- The seven held accounts are created only by the one-at-a-time invite apply on branch
  `t1/held-accounts-after-switch` (`ops/held-table/apply-one.js`), never by this route.
- The held-accounts table made on 26 Sep also shows that an apply now would change accounts #19-#24
  (`rosterListed`) and sign out the active ones (#19, #24). See the note at the end of this file.

Before server startup, configure the two exact positive, distinct stable IDs:
`UID1723_KOZMAN_COMPANY_ID` and `UID1723_BENCHMARK_COMPANY_ID`. The server refuses reconciliation
when either is missing or malformed. Company mapping is never selected by request data.

## Read-only local preparation

```text
node docs/uid1723-account-reconciliation.mjs --dry-run --workbook=<xlsx> --data-dir=<data> --kozman-company-id=<id> --benchmark-company-id=<id>
```

This command reads the workbook and account store and prints a redacted plan. It writes nothing,
issues no preview token, accepts no operator identity, and cannot apply a mutation.

## Authenticated preview

Send this exact JSON shape through the authenticated client:

```json
{
  "mode": "preview",
  "workbookBase64": "<exact workbook bytes encoded once as canonical base64>"
}
```

The response contains the redacted ordered plan, its hash, expiration, and one server-issued preview
token. Keep the cookie and token in client memory; never print them, place them in shell history, logs,
tickets, or the workbook. Preview writes only the short-lived token hash ledger and reports
`businessWrites: 0`.

## Authenticated apply

After an operator reviews the preview, use the same authenticated client and exact workbook/company
inputs:

```json
{
  "mode": "apply",
  "workbookBase64": "<the identical canonical base64>",
  "previewToken": "<held in client memory>",
  "confirmation": "UID1723-APPLY-v1"
}
```

Apply repeats the live Administrator check before any mutation. A deleted, disabled, demoted,
authority-revoked, or signed-out operator is refused. The token is single-use, short-lived, bound to
the authenticated Administrator ID, exact workbook bytes, account and role store bytes, skipped rows,
preserved IDs, and exact ordered operation plan. Another Administrator cannot use it.

Identity is stable company ID plus normalized email; display names are not join keys. Existing IDs and
unlisted accounts are preserved. Missing rows become invited accounts containing only a hashed,
expiring invitation token. The audit event records the authenticated stable account ID and no email,
plaintext invitation token, preview token, credential, reset URL, or invitation URL. A second approved
preview/apply is a true no-op.

## UID 1736 legacy company-less accounts

A company-less account is eligible for `legacy-company-migration` only when its `companyId` is absent,
`null`, or the number `0`; its normalized email identifies exactly one company-less account and exactly
one workbook company; no account already owns the target company/email identity; and the candidate is
not an Administrator or another explicitly protected operational identity. Names are never fallback
identifiers.

The preview reports migrations separately from ordinary exact-company matches and new-account
creations. Each migration shows the stable account ID and reviewed before/after company, canonical
name, position, role template, capability set, capability overrides, and immutable security rank.
Applying a migration preserves the existing credential and account ID, clears legacy authority grants
in favor of the reviewed role template, invalidates that account's sessions only after the durable
transaction succeeds, writes a token-free Administrator audit event, and sends no invitation.

Complete persisted-identity-graph validation happens before workbook matching and again immediately
before apply. Every persisted account is examined even when its normalized email is absent from the
workbook or the account would otherwise be unlisted. Every account must have a valid globally unique
stable ID. Multiple company-less accounts sharing an email, multiple accounts sharing a company/email
identity, one workbook email targeting multiple companies, or a protected operational match is a hard
conflict. A company-assigned account and a company-less candidate with the same normalized email are
also a conflict regardless of workbook membership or record order; an exact match must never hide the
legacy candidate. Conflict preview requests return no applicable preview token and do not create or
modify the preview ledger.
Correct the source/account state through an independently approved workflow, then obtain a fresh
preview. A same-name row with a different email remains a distinct proposed creation.

Mandatory stopping point: review the full migration, update, creation, skip, and conflict ledgers;
confirm `businessWrites: 0` and `odooCalls: 0`; then stop for explicit apply approval. Never reuse an
older preview token after any workbook, account, role, or review change.

## Backup and rollback

Before apply, stop other account/role writers and back up `accounts.json`, `roles.json`,
`audit-log.json`, the reconciliation preview ledger, and the session directory as one timestamped
unit. Record SHA-256 hashes and verify every copy byte-for-byte.

If apply fails, the transaction restores its account, role, audit, preview-ledger, and affected session
bytes; no migration, account invitation, audit event, or partial session invalidation remains. For an
operator rollback after a successful apply, stop the service, restore the complete timestamped unit,
verify every hash, restart, and verify authentication plus account/role/audit readback. Never restore
only one member of the set. After rollback, verify every migrated stable account ID, credential hash,
company assignment, role template, capability result, security rank, invitation state, audit entry,
and session inventory against the recorded baseline. Do not use a direct production-file migration
script; preview and apply remain available only through the authenticated Administrator route.

## Two rows this tool will report as `unlisted`, and must not be "cleaned up"

**Out of date (26 Sep 2026):** the held-accounts table made that day from the live pages shows #19 and
#20 matching workbook rows now, not `unlisted`. An apply would change #19-#24 (`rosterListed`) and sign
out #19 and #24. The advice below not to delete #19 and #20 still stands.

Accounts **#19** and **#20** hold ids that were previously issued to somebody else and deleted. They match no workbook row, so
the plan reports them as `unlisted` and preserves them untouched — the same treatment #1 (Administrator)
and #16 receive. That is correct. **Do not delete them to tidy the output**: see
`docs/reserved-account-ids.md` for why they hold those ids and when they may go.
