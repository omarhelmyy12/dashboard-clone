# Overnight handoff: the combined build (t2/combined)

Branch `t2/combined` is `origin/main` d5ad84f plus four batch branches merged in, in this order:

| Batch | Branch | Tickets |
|---|---|---|
| 1 | `t2/b1-passwords` | 1811 + 1829 + 1853 (one password rule), 1852 (password-reset audit rows) |
| 2 | `t2/b2-company-scope` | 1817 (company scope on task, milestone and engagement writes), 1841 (company scope on member management) |
| 3 | `t2/b3-small-security` | 1862, 1865, 1879, 1772, 1880 (and a test for 1871) |
| 4 | `t2/b4-atomic-and-deps` | 1833 (last-Administrator guard), 1721 (dependency upgrades) |

The operator approved 1817 and 1841. Batch 5 (`t2/b5-preview`, 1735) is **not** included and must not be merged.

Nothing here has been deployed. This page is for whoever deploys it and whoever answers users afterwards.

---

## (a) What users will see change

**Choosing a password now needs 12 characters.** Accepting an invitation now uses the same rule that password resets already used:

- at least 12 characters
- at least one upper-case letter, one lower-case letter, one number and one symbol
- typed twice, and both copies must match

Before this build, the invitation sign-up page accepted 6 characters. Now:

- The invitation sign-up form shows the hint "At least 12 characters, with upper- and lower-case letters, a number and a symbol". The sign-up form and the reset form both check the rule before sending, using the same definition as the server.
- A password that breaks the rule is refused with: "Password must be at least 12 characters and include upper-case, lower-case, a number, and a symbol."
- Two copies that differ are refused with: "Passwords do not match."
- **Existing passwords keep working.** The rule applies only when someone chooses a password, not when they sign in. Nobody is forced to change a password they already have.

**A browser tab opened before the deploy fails once.** If someone opened their invitation link before the deploy and submits the page afterwards, the old page does not send the second copy of the password, so the server answers: "This sign-up page is out of date. Reload the page, then choose your password again." Nothing is lost: the invitation stays valid, and reloading the page fixes it. Anyone helping users should know this message is expected on deploy day.

**Other changes users will not normally notice:**

- A comment posted on a task always carries the name of the person who is signed in. It can no longer be sent under someone else's name.
- The security log now records password-reset requests and completions as made by "System", not by a name supplied in the request.
- Links that carry a token (invitations, resets) no longer appear in full in the server's request log.
- An unexpected server error now always gets the plain error reply. About 50 routes used to sit after the error handler and were not covered by it.
- Two Administrators demoting each other at the same moment can no longer leave the firm with no Administrator.

## (b) What a Kozman leader can no longer do in Benchmark

The rule after this build is simple: **a leader can change only records in their own company that they can already see.** Reading is unchanged; only writes are affected. Before, some writes to the other company's records went through even though the same person could not open those records.

Kozman **firm-wide** accounts (leaders who see all of Kozman's work, not only their own projects) can no longer do these through the API (1817):

- edit a Benchmark task
- edit a task that belongs to no project
- delete a Benchmark engagement
- close a Benchmark milestone. The same rule is in the code; the test checks the Benchmark-to-Kozman direction.

Kozman **leaders who manage members** (the ceo, coo, cfo, hr_head and operations roles) can no longer do these (1841):

- rename or otherwise edit a Benchmark member's account
- issue an invitation link to a Benchmark member
- delete a Benchmark member's account
- issue a password-reset link to a Benchmark member (for a leader who has been given the reset permission)

The same limits apply in the other direction: Benchmark leaders cannot do any of the above to Kozman records or members.

**What does not change:**

- Everything a leader does inside their own company.
- The Administrator can still do all of this in both companies.
- Accounts that have no company set are not company-scoped. That is a separate gap, not changed here.
- No screen ever offered those Benchmark records to Kozman leaders, so nobody loses a button they could see. Only direct requests are closed.
- Benchmark members are administered by the Administrator, or later by Benchmark's own leaders once those accounts exist.

One related gap is still open and parked: the route that changes which companies an Odoo user can reach (`PUT /integrations/odoo/users/:id/companies`) is still gated only by the manage-members permission.

## (c) Documents that still say 6 characters

- **In this repository:** `docs/branches/t1-staff-onboarding-and-display.md` line 454 still says "body `{ password }`, minimum 6 characters". It is a historical branch record, so it was left as written. The current rule lives in `shared/password-rule.mjs`.
- **Outside this repository:** the held-accounts guide and `MAKING-THE-TABLE.md` still describe 6 characters and a two-step password. They were not edited, because they belong with the held-accounts tools, which are not to be changed in this run.
- **Tooling:** if the held-accounts tool `apply-one.js` completes invitations itself, it now has to send the password twice (a `confirmation` field) with a password of 12 or more characters. Otherwise the server refuses with the "out of date" message above. The invitation stays usable, so a retry after fixing the tool works.

## (d) Before deploying: prerequisites

1. **Confirm the proxy chain (1880).** Find out how many proxies sit in front of the dashboard, for example one nginx. Then set `RESET_LIMIT_TRUSTED_PROXIES` to that number, for example `RESET_LIMIT_TRUSTED_PROXIES=1`.
   - Until it is set, the default is 0, and everyone behind the proxy shares one password-reset allowance: 5 requests per 15 minutes for the whole firm. That is safe but strict.
   - Also confirm that the app's port cannot be reached without going through the proxy.
2. **Check `ADMIN_PASSWORD` against the new rule (1811).** The emergency Administrator restart (`ADMIN_PASSWORD_RESET=true`, or the first seed) now goes through the same 12-character rule. If the server's `ADMIN_PASSWORD` is weaker, it is refused and logged, not applied. Check it in an approved window, before the next time the emergency path is needed. Nobody on this run has read the server's settings file.
3. **Run `npm ci` on the host (1721).** Batch 4 changes `package-lock.json` (axios 1.20.0, nodemailer 9.1.1, and their dependencies), so the runbook's "check package-lock.json against live" step will stop, by design. Install from the new lockfile with `npm ci`, then run the lockfile check again. It should then match.

Known and accepted: two nodemailer advisories need nodemailer 10, a major upgrade. The operator decided to leave it at 9 for now.

## Test record

Full sweep, with the shipped runner and the census's two-line fix applied uncommitted (that fix is on its own branch, `t2/census-fix`). Counts are suites that exited cleanly out of suites run. About 70 suites are red on the base for environment reasons: Windows paths, no Chrome, running as root, and base checkouts expected under D:/.

| Tree | Suites passing / run |
|---|---|
| main d5ad84f (baseline) | 95 / 165 |
| t2/combined fa45bea (b1 + b2 + b3 + b4) | 105 / 176 |

- The 11 extra suites run on t2/combined are the new tests from batches 1 to 4, and all 11 pass.
- Every suite that passed on the baseline still passes, with one exception: `r32-notification-persistence-matrix`. Its "server booted" timing check fails the same way (6/7) on d5ad84f when that suite is run alone, so it is not a regression.
- `t1-r1-attachment-delete-matrix` fails on both trees. On the baseline it stops at sign-in; on t2/combined it gets further and fails at 59/119, the same result it gives on each batch branch.
