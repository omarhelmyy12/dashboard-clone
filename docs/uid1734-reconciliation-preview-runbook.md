# UID 1734 in-memory reconciliation preview

**Hold (operator, 2026-09-26).** While the three held Benchmark accounts are held, no roster update runs,
for any reason. The seven held accounts are created only by the invite apply. Before any future roster
update, remove the three from the workbook, or tell the operator first. (The three and the reasons:
`docs/uid1723-account-reconciliation-runbook.md`, "Hold".) This client cannot apply: its preview token
never leaves the process, and an apply needs its own preview through the UID 1723 route, which the hold
forbids.

Use this one-shot client only after an independent auditor has approved its exact commit. It performs
normal Dashboard sign-in, verifies the live session is an active Administrator, reads the workbook on
the operator's computer, and sends one preview request directly to the fixed production HTTPS origin.
It has no apply mode, invitation route, origin override, credential-file support, or browser-cookie
import path.

Run it from an interactive terminal on the trusted operator computer:

```text
node docs/uid1734-reconciliation-preview-client.mjs --workbook="C:\approved\Dashboard User Accounts.xlsx"
```

The email is entered interactively and the password is not echoed. Do not place either credential in
arguments or environment variables. Redirected input is refused. The session cookie, workbook buffer,
and single-use preview token remain process-local; the workbook buffer is overwritten and sensitive
references are cleared before exit. JavaScript cannot promise physical zeroization of immutable strings,
so the process exits immediately and must run only on a trusted computer. The client never writes a
runtime file and refuses redirects, non-HTTPS production origins, apply responses, missing zero-write
evidence, and incomplete operator-review fields.

The displayed JSON is deliberately sanitized and grouped by company. It includes matched accounts, proposed updates,
legacy company migrations, proposed creations, skipped rows, conflicts/validation failures, company, person, position
and proposed role template. A legacy migration preserves the stable account ID and credential, receives the reviewed
company and canonical role authority, and receives no new-account invitation. Any conflict is a hard stop. The output
excludes email addresses, credentials, cookies, workbook bytes, source/plan hashes,
preview tokens, invitation/reset links and URLs. A successful report must end with `businessWrites: 0`,
`odooCalls: 0`, `applyCalled: false`, `invitationsSent: 0` and `stoppedBeforeApply: true`.

Preview creates only the existing server-side short-lived hashed preview ledger required by UID 1723;
it does not write accounts, roles, audit entries, session authority, invitations, or Odoo records. Stop
after reviewing the output. Applying reconciliation remains a distinct, separately approved operation
and is intentionally impossible through this client.
