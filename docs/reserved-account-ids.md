# Account ids 19 and 20 were reissued — what that means and who holds them

**This file used to describe two reserved placeholder accounts. They were never created, and the scan
below shows they were not needed.** The operator
decided on 2026-09-20 not to reserve the ids, and to onboard people into them instead. What follows is the
record of that, and of the measurement that closed it.

## The facts

The deployed build allocates a new account id as **`max(surviving id) + 1`** (`server/index.js:1654`,
`:7512`); it does not remember deleted ids. Two accounts were removed on **2026-09-15** — the ledger
carries `removed account #19` (10:33:03Z) and `removed account #20` (10:43:41Z) — leaving 18 accounts
numbered 1..18.

The Benchmark onboarding of 2026-09-20 therefore took ids **19 and 20 first**: Kirollos Osama holds #19,
and the next account created holds #20.

## Why that matters, stated once

Several stores address a person by account id and check nothing else: notifications
(`targetAccountId`), support tickets (`requesterAccountId` / `recipientAccountId`), task approvals
(`submittedByAccountId`), CRM assignments (`projectManagerAccountId` / `clientHandlerAccountId`), closing
sign-offs (`signerAccountId`) — 17 id-carrying field names across 22 stores. Demonstrated against the
deployed build on a store shaped like this one: the account that takes a departed id **receives the
departed holder's private notification in its tray**.

## It was established, and the answer is clean

**The scan ran against the live data directory on 2026-09-20 and found nothing of substance.** Seven
hits, all seven in `audit-log.json`, none anywhere else:

```text
audit-log.json  accountId=19  {"accountId":19,"companyId":1,"roleTemplateKey":"staff_basic"}
audit-log.json  accountId=19  {"accountId":19,"action":"dashboard-account-invitation",...}
audit-log.json  accountId=19  {"accountId":19,"companyId":1}
audit-log.json  accountId=20  {"accountId":20,"companyId":1,"roleTemplateKey":"staff_basic"}
audit-log.json  accountId=20  {"accountId":20,"companyId":1}
```

Those five are the life of the two 2026-09-15 accounts — created in company 1 as `staff_basic`, one
invite link issued, both removed. (The other two hits are the new #19's own creation and invite link.)

**Nothing is addressed to either id in any store that delivers content to a person**: no notification
(`targetAccountId`), no support ticket (`requesterAccountId` / `recipientAccountId`), no task approval,
no CRM assignment, no closing sign-off. Those are the fields that would have reached a new holder's
screen, and all of them are empty for 19 and 20.

**A ledger `facts.accountId` is not delivered to anybody.** The audit feed attributes an entry to a
caller by actor — by NAME on the deployed build, and by `actorAccountId` on the Settings branch, a field
the deployed build never wrote. Neither reader consults `facts.accountId`, which exists so the record can
say which account an administrative action was ABOUT. The only code that reads it is the high-water
floor, and reading it there is the point: it is how the branch derives 20 and issues 21.

**So the colleagues holding #19 and #20 inherit nothing.** This page is history, kept because the
mechanism is real and the next deletion of a top-numbered account re-arms it until the mark ships.

The scan that answered it is `scan-orphan-ids.mjs` in the project root, and it is worth re-running after
any future account deletion:

```bash
node scan-orphan-ids.mjs "$DATA_DIR" 19 20
```

It walks every `*.json` in the data directory for any key ending `accountId`, writes nothing, and takes
no lock. If it reports nothing, this page is history and the two accounts are ordinary. If it reports
rows, they belong to whoever held those ids before 2026-09-15 and are now readable by the colleagues who
hold them today.

## The permanent fix, already built

`docs/branches/t1-settings-admin-only.md` §12: a persisted high-water mark beside the accounts, read at
boot and never lowered, initialised once with `ACCOUNT_SEQUENCE_INIT=1` from the account store **and the
ledger**. Measured on a store shaped like this one, that path derives 20 from the two removal entries and
issues **21** to the next person. It closes the class; until it is deployed, every deletion of a
top-numbered account re-arms it.
