# Branch — invite from Organization

**Base:** `main` @ `c766784` · **Branch:** `t1/org-invite`
Brief: `T1-org-edits-build-brief.md`, scoped from the investigation in `T1-org-edits-scoping-request.md`.

---

## Context the brief already carries, restated so this document stands alone

The **Organization** section renders the **Odoo directory** (`hr.employee` / `hr.department` /
`res.company`), not dashboard accounts. **42 active employees; 13 dashboard accounts; 30 employees have
no account.** The "Added & invited members" block below it renders `accounts` from `DATA_DIR`. Two data
sources, one file, separate renderings.

Two premises in the original request were wrong and are corrected in the brief: the sidebar is **not**
purely visual (it already has working company-access toggles), and "replace reset password with the
invite link" is impossible because reset renders only for `active` and an invite link only for
`invited` — no row can show both.

### Notes required by §8

- **The org tree spans BOTH companies.** Employees exist on `benchmark-consultancy.com` as well as
  `faroukkozman.net` (e.g. `amr.ayad@benchmark-consultancy.com`). Per the operator's ruling **Benchmark
  is staff**, so those people are legitimately invitable and their contacts are meant to stay out of the
  Client Contacts directory.
- **`INTERNAL_EMAIL_DOMAINS` is now genuinely SET** on the demo server — it went in with the `c766784`
  deploy as `kozman.co,faroukkozman.net,benchmark-consultancy.com`. It is no longer riding the hardcoded
  fallback in `server/index.js`. That changes what a future reader may assume: the value is now configuration
  rather than a code default, and editing the code default no longer changes the demo server's behaviour.

---

## §6 — role default: **Option 1, always `employee`**, and why option 2 is not coming back

**Decision (operator-confirmed): default `employee`, changeable in the dialog, `Client` absent from the
list entirely — absent, not defaulted away from.**

Recorded here because the tempting future thought is "the titles just need tidying". They do not, and
that is not the reason option 2 fails.

### Option 2 (derive the role from Odoo) fails on the department data, not the titles

> **A department mixing a trainee with a manager isn't a data problem — that's what a team is.
> Department tells you where someone works, never what they may do.**

Measured, all 11 departments:

| Department | Titles inside it |
|---|---|
| Tax & Audit / Team 1 | Jr. Associate · Tax Associate · Sr. Tax Associate · **Operations Manager - Audit & Tax** |
| Tax & Audit / Team 2 | Jr. Associate · Tax Associate · Sr. Tax Associate · **Tax Supervisor** |
| Tax & Audit / Team 3 | Tax Associate · Sr. Tax Associate · **Tax Manager** |
| Tax & Audit / Team 4 | Audit Trainee · Jr. Audit Associate · Audit Associate · **Audit Supervisor** |
| Technical Team | Accountant · Sr. Accountant · Sr. Accountant - Team Leader · **Head of Financial Services** |
| Strategic Partnerships | Business Operations Executive · Brand & Partnerships Executive · Sr. Executive ×2 · **Head of Partnerships & Operations** |
| Human Capital & Business Support | People Advisor · Business Support Sr. Executive · **Supervisor** |
| Finance | Junior Accountant · General Accountant |
| Top Management | Managing Partner · Financial Advisor |
| Brand Excellence | Head of Brand Excellence *(1 person)* |
| Administration | *(empty title)* *(1 person)* |

**9 of 11 mix tiers.** The only two that do not contain **one person each**. So no amount of tidying
makes department a proxy for authority — a team is *supposed* to contain a leader and juniors.

### The titles are also free text, which is the second reason

**28 distinct titles across 42 people**, with the inconsistencies that break any mapping:

- one role, two strings: `Sr. Executive - Strategic Partnerships` / `… & Executive Office`
- inconsistent abbreviation: `Jr. Associate`, `Jr. Audit Associate`, but `Junior Accountant`
- five variants of one ladder: `Accountant`, `General Accountant`, `Sr. Accountant`,
  `Sr. Accountant - Team Leader`, `Junior Accountant`
- one employee has **no** title

A title→role map is a hand-maintained list that goes stale on the 29th variant — the shape this project
has closed nine times, and the rules of engagement forbid.

### Why `employee` rather than "no default"

- **Least privilege.** A forgotten default that under-grants gets **reported** ("I can't see X"); one
  that over-grants does not. The failure is visible and correctable in one direction only.
- **It is the modal role**: of 13 accounts, **6 are `employee`**, 3 manager, 3 senior, 1 admin. The
  default is usually right, and safe when it is wrong.
- It matches practice — both A-1 onboardings were `employee`.

---

## R-1 — the resolved Odoo identity on the accounts roster

**Harness:** `docs/account-odoo-link-matrix.mjs` · **base `c766784` 4/14 → branch 14/14** · Node v24.11.1

The 4 that pass at base are **vacuous** — they assert `odooUserId == null`, which is trivially true when
the field does not exist. Guards, not evidence.

### Why the join is server-side

Measured on the demo data:

| Join | Accounts matched |
|---|---|
| `account.email` ↔ `hr.employee.work_email` | **10 / 13** |
| `account.email` ↔ `employee.user_id` → `res.users.login` | **12 / 13** |

The one an email join loses is **Abdallah**: `work_email` still carries `abdullah.ashraf@` while his
login is `a.ashraf@`. That is the A-1 drift reappearing in a new place, so the join is not rebuilt
client-side on email or name. The server already owns the resolver every task-write gate uses.

The 13th is the bootstrap admin `kozman@faroukkozman.net`; Odoo's Administrator employee has login
`admin`. Correctly unmatched, not a defect.

### R-1a — what the roster carries

`GET /accounts` rows now carry **`odooUserId`** (a `res.users` id — *not* an `hr.employee` id; the
directory's own rows carry `userId` for the same record, which is what makes the join exact) and
**`odooUserLink`**.

Enriched on that endpoint and **not** inside `publicAccount`, deliberately: `publicAccount` has six call
sites including `/me` and sign-in, and this costs an Odoo round-trip per account on a cache miss. Adding
it there would put an Odoo dependency on the authentication path to serve a roster the sign-in response
never renders.

### R-1b — four states, because they have four different remedies

| `odooUserLink` | Meaning | Remedy |
|---|---|---|
| `resolved` | a unique `res.users` matched | — |
| `unmatched` | queries ran, nobody matched. **`actorCanWriteTask` fails closed on this account**, so the person signs in and then cannot post, upload or complete on their own task | make `res.users.login` equal the account email |
| `ambiguous` | two or more matched, so binding would be *picking* a person | disambiguate the duplicates — do **not** create anything |
| `unavailable` | Odoo could not be reached | none; we do not KNOW, and must not render it as "not linked" |

Collapsing these to `null` is what makes the silent-denial state invisible. `unmatched` and `ambiguous`
both deny writes but have **opposite** fixes, and `unavailable` is not a fact about the account at all.

`limit: 2` is what makes ambiguity detectable — one row is a match, two means "at least two", and the
query stops rather than counting a set that would be refused anyway.

### One authority, not two

The first cut of this added `odooUserLinkForAccount` **alongside** the existing `odooUserIdForAccount`,
duplicating the resolution body — two functions resolving identity by their own rules, which is exactly
the drift this workstream keeps closing. Corrected before commit: `odooUserIdForAccount` is now a
one-line wrapper returning `.uid`. Verified by grep — **one** login-resolution query site in the file.

Caching is unchanged and still caches **only** a resolved id, so `unmatched` / `ambiguous` /
`unavailable` self-heal on the next call rather than pinning until a restart.

### R-1c — both orphan directions

Asserted in the harness: an account with no employee (the bootstrap-admin shape) and an employee with no
account (30 of 42) both behave, and the join matches exactly the two it should.

### Why this must not be collapsed to a boolean

Two reasons, stated so a future reader does not simplify it back:

> **`unmatched` and `ambiguous` deny writes identically but have opposite remedies** — one says "create
> the link", the other says "there are already too many; create nothing". A boolean cannot carry that,
> and acting on the wrong one makes the problem worse.

> **`unavailable` is not a fact about the account at all.** It is a fact about the last fetch. Rendering
> it as "not linked" asserts something that was never established.

### The `limit: 2` is load-bearing, not arbitrary

It is what makes ambiguity **detectable without counting a set that would be refused anyway**. One row
is a match; two means "at least two", which is all the caller needs in order to refuse. A reader seeing
the literal might assume it is an arbitrary cap and "tidy" it to 1 — which would silently turn every
ambiguous case into a resolved one, binding the account to whichever user Odoo returned first.

---

## R-2 — account state in the Organization sidebar

**Harness:** `docs/org-account-state-matrix.mjs` · **base 0/16 → branch 16/16** · Node v24.11.1

The derivation is a **pure function** (`src/lib/orgAccountState.js`), asserted directly rather than
through a rendered DOM. A DOM assertion here would mostly be testing React; the thing that can actually
be wrong is the join and what it is willing to claim.

### The problem the brief's four states did not anticipate

An account whose link did not resolve **has no uid**, so it cannot be found from the employee side at
all. "Account exists but uid unresolved" is therefore not directly observable by joining on the uid —
and left alone, such a person renders as **"no account"** and the operator is invited to create a second
one. So the absence of a match is not automatically "none"; the REASON the roster failed decides what
may be claimed.

| State | Meaning | Invite control |
|---|---|---|
| `active` | linked, has signed in | **none** — out of scope until SMTP |
| `invited` | linked, token outstanding | reissue the link |
| `none` | genuinely no account | create and invite |
| `ambiguous` | a same-name account matched 2+ Odoo users | **suppressed** — creating would pick a person |
| `unknown` | Odoo unreachable, roster incomplete | **suppressed** — we do not know |

Both suppressing states were required by the operator, **for different reasons**, and neither may read
as "no account, go ahead."

### Decisions inside the derivation, each asserted

- **`unknown` outranks `ambiguous`.** If the fetch was incomplete we cannot even trust the ambiguity
  list, so the weaker claim wins.
- **An ambiguous account belonging to someone else does not block this person.** Only a *same-name*
  ambiguity is a candidate, otherwise one duplicate anywhere would freeze the whole directory.
- **`unmatched` accounts are deliberately not hunted for.** Such an account's email matches no login and
  its name matches no single user — there is no key left that ties it to this employee without guessing,
  and guessing is what this branch exists to stop. It stays visible and actionable in the members list,
  which is where an account with no Odoo identity belongs.
- **An employee with no `userId` resolves to `none`** rather than throwing.

### `unknown` is styled apart

The other three states use status colours because they are verdicts about a person. `unknown` gets a
dashed, striped, italic treatment instead — it is transient and self-healing, and the correct response
is to reload rather than to act. Making it look like a verdict would invite exactly the wrong action.

---

## Method — instrument and drift defects on this branch

> **Numbering note (added 2026-07-29).** This entry and the wrong-credential assertion in
> `t1-staff-onboarding-and-display.md` were both written as `#10`. This one is a **drift** defect, not an
> instrument defect — the two classes share this heading but not a sequence. The instrument sequence is
> the one that runs 1–14. Left numbered as written rather than renumbered: the collision is a fact about
> how the record was kept, and editing it away would remove the evidence of it.

**#10 of the class, and the first caught BEFORE it existed.** Every previous instance was found after the
fact, usually by a measurement disagreeing with a claim. This one was caught in the diff.

Implementing R-1b, the first cut added `odooUserLinkForAccount` **alongside** the existing
`odooUserIdForAccount`, duplicating the resolution body — two functions resolving identity by their own
rules. In the file that defines the rule. On a branch created specifically to stop identity drifting.
Nothing about the surrounding context prevented it; the safeguard was reading the diff and noticing that
the same query now appeared twice.

Corrected before commit: `odooUserIdForAccount` became a one-line wrapper returning `.uid`, verified by
grep as **one** login-resolution query site.

The generalisation worth keeping: **proximity to the rule does not protect you from breaking it.** The
duplication was written while actively documenting why duplication is the defect being fixed.

### Why the derivation is a pure function

Two reasons, both worth keeping:

> **A DOM assertion here would mostly be testing React.** What can actually be wrong is the join and
> what it is willing to claim — and that is a function of data, not of rendering.

It also made the discriminating cases cheap. "An ambiguous account belonging to someone else does not
block this person" and "unknown outranks ambiguous" are one line each; through a rendered DOM they would
each have needed a fixture, a mount and a query.

---

## REGISTER ENTRY — an `unmatched` account is invisible from Organization

**Not a defect. An operational consequence, recorded where someone diagnosing it will look.**

An account whose `odooUserLink` is **`unmatched`** carries no `res.users` id. The Organization sidebar
joins on that id, so **the account cannot be seen from the Organization surface at all** — the person
renders as "No dashboard account". It is visible and actionable only in **Added & invited members**.

**How someone arrives here:** their Odoo login was renamed *after* their dashboard account was created,
so `res.users.login` no longer equals `account.email` — and their name does not uniquely match either.
Nothing announces this.

**The first symptom is not a missing link. It is that they cannot write to their own tasks.**
`actorCanWriteTask` derives the actor's uid from the session and fails closed when it does not resolve,
so the person signs in successfully, sees their work, and is refused when they post an update, upload a
document or complete a task.

**Remedy: make `res.users.login` equal the account email.** That is the same repair A-1 performed by
hand for Hazem and Abdallah, and the reason the Organization surface now offers the **login** rather
than `work_email` when creating an account — so a newly created account cannot start in this state.

Diagnosis, in order:
1. `GET /accounts` → find the account → read `odooUserLink`. `unmatched` confirms it.
2. If `ambiguous` instead, two Odoo users share that name — disambiguate; do **not** create anything.
3. If `unavailable`, Odoo was unreachable; re-read before concluding anything.

---

## R-3 — the invite action

**Harnesses:** `docs/account-odoo-link-matrix.mjs` **18/18** · `docs/org-account-state-matrix.mjs`
**19/19** · Node v24.11.1

### One endpoint, two call sites

Both surfaces call `POST /accounts/:id/invite-link` — the A-2 boundary, already bounded by
`roleGrantError`, invited-only, audited, token in no log and no ledger entry. The rows are different
objects (a person vs an account) so they are not unified, but **nothing about issuing a link is written
twice**: one `fetchInviteLink` in the view, one endpoint on the server.

| Surface | State | Control |
|---|---|---|
| Organization sidebar | `none` | **Create account & invite** |
| Organization sidebar | `invited` | **Get invite link** |
| Organization sidebar | `active` / `ambiguous` / `unknown` | none |
| Members list | `invited` | **Invite link** *(addition)* |
| Members list | `active` | Reset password *(unchanged)* |

### The identity offered is the LOGIN

Creating from the sidebar pre-fills the address with the linked `res.users.login`, never `work_email`.
Measured on this data they diverge — Abdallah's `work_email` still carries the old spelling — and using
`work_email` would create an account that starts life `unmatched`, i.e. the exact failure A-1 had to
repair by hand.

**Asserted end to end:** create-and-invite produces an account that is `resolved` on its first roster
read, bound to the employee's own uid, and `invited` rather than active. The A-1 property, without the
manual repair.

If the employee has no linked user at all, no address can be offered and the sidebar says so rather than
presenting a control that would fail.

### `client` is absent, not defaulted away from

Extracted to `offerableRoleOptions` so the rule is **asserted rather than read**: from the Organization
surface the option is filtered out of the list entirely, while the members list keeps it — provisioning
a client stays an explicit act on the screen where the client-company picker and its required `clientId`
live. Client accounts are 0 and stay 0.

### The link's lifetime

Held in view-local state and discarded when the dialog closes, the same §4 exception as the one-time
password handoff and for the same reason: the token is credential-equivalent, so the shortest lifetime
is the point. Re-issuing is one click and is audited each time.

### #11 — a fixture defect that presented as a broken feature

While verifying the sidebar in a browser, the Organization tree rendered **"0 people"**. That looks
exactly like the view being broken by the R-2 change, and the obvious next move is to debug the
component.

The cause was the fixture. Seeded `hr.employee` and `res.users` rows lacked `active: true`, and the
server queries both models with `[["active","=",true]]` — so the mock filtered every row out before the
view ever saw one. **The instrument was wrong, and it reported the subject as broken.**

Same family as the rest of the list, with one distinguishing feature: the previous ten produced
*false confidence* — a green result over code that never ran. This one produced *false alarm*. Both come
from the same root, an instrument whose own state was not verified before its output was believed, and
the defence is identical: check the instrument before concluding anything about the subject.

The rule it earns: **a fixture must satisfy the same filters the real data does.** A mock that omits a
field the production query filters on does not model the system — it models a system where that query
returns nothing.

---

# Reconciliation — the three address fields (2026-07-29)

Read-only survey across **42 active employees, 13 accounts, 44 `res.users`**, followed by two corrective
writes. Measured unless marked *(read)*.

## The finding that reframed it: there is no sync to build

**`account.email ≠ login` is 0 across all 13 accounts.** The dashboard is *already* authoritative — R-3
creates accounts from the login, and A-1 aligned the only two that predated that. What was stale was
`work_email`, on exactly two rows.

| Divergence | Count |
|---|---|
| `login ≠ work_email` (both present) | **2** |
| `account.email ≠ login` | **0** |
| `account.email ≠ work_email` | **2** |
| employees with no account | **30** |

Both divergent rows were created by A-1, which rewrote the login and left `work_email` alone:

| emp | login | work_email (was) | corrected to |
|---|---|---|---|
| 25 Hazem Ibrahim | `h.ibrahim@` | `hazem.ibrahim@` | `h.ibrahim@` |
| 26 Abdallah Ashraf | `a.ashraf@` | `abdullah.ashraf@` | `a.ashraf@` |

### LIVE DATA CHANGE RECORD — 2026-07-29 14:43:23 UTC

**This is the only durable record that live Odoo data changed.** No release carried it and no deploy
followed it, so nothing in the code history marks it. That is why it is written here in full rather than
left implicit in the table above.

| Model | ID | Field | Value **before** (rollback) | Value **after** | `write_date` (UTC) | `write_uid` |
|---|---|---|---|---|---|---|
| `hr.employee` | 25 (Hazem Ibrahim) | `work_email` | `hazem.ibrahim@faroukkozman.net` | `h.ibrahim@faroukkozman.net` | 2026-07-29 14:43:23 | 59 |
| `hr.employee` | 26 (Abdallah Ashraf) | `work_email` | `abdullah.ashraf@faroukkozman.net` | `a.ashraf@faroukkozman.net` | 2026-07-29 14:43:23 | 59 |

- **Server:** TEST (`144.21.58.183`). Production was not touched.
- **Scope:** two field values on two rows. Nothing else was written.
- **Guard:** the script read both rows first and **refused to write unless each current value matched
  the survey's measurement exactly.** Both matched, so both writes proceeded. Had anyone edited either
  row between the survey and the write, the script would have aborted with zero writes rather than
  overwriting a change it had not seen. *A script that can only change what it was written for.*
- **Verified after:** both rows re-read; `work_email` now equals the `res.users.login` for each. Logins
  re-read and **unchanged** (uid 39 `h.ibrahim@`, uid 40 `A.Ashraf@` — note the login's original casing
  is preserved, the match is case-insensitive).
- **Rollback:** write the "before" column back. No dependent state was derived from these values —
  `work_email` is display-only, so there is nothing else to unwind.

**Zero `res.users.login` rewrites were needed**, so the unique constraint remains untested.

### A counting discrepancy, reconciled rather than left standing

Two passes reported 2 and 1 divergences. Neither was wrong: one required **both** values present, the
other counted an **empty** `work_email` as divergent. The extra row is **emp 1 "Administrator"**, login
`admin`, `work_email` empty. The strict count is 2; the empty case is named separately rather than
folded into either number.

## DECISION — the 30 employees with no account are left alone

There is **nothing authoritative to sync from**: no `account.email` exists for them. Any rule that
invents one is guessing.

**They self-correct.** The Organization surface offers the **login** when creating an account, so each
becomes consistent at the moment they get one. No migration, no backfill, and the population shrinks as
people are onboarded.

Recorded as a decision so it is not revisited as an oversight.

## UID 1345 — a login rewrite is not display-neutral (Email Center)

> **Renumbered 2026-07-29. Filed first as UID 1338, which was already taken by the concurrency item.**
> UIDs are stable and never reused, so the collision was mine to avoid: **check the register sheet before
> assigning, rather than continuing the local sequence.** I incremented from the last UID visible in
> *this* branch's docs, which is not the same thing as the last UID *issued* — the register is shared and
> other lanes draw from it. The local view of a shared counter is not the counter. Same shape as the
> `#10` instrument-defect collision found the same day, and the same fix: read the authority, not a
> replica of it.

`App.jsx:1629` and `:2541` filter the employee Email Center by **substring**:

```js
const login = String(currentUser.login || "").toLowerCase();
return text.includes(userName) || (login && text.includes(login)) || …
```

`text` concatenates `assignedTo`, `email`, `senderEmail`, `sender`, `clientName` and the linked project.
So **shortening a login changes which mail that person sees** — `"hazem.ibrahim@…".includes("h.ibrahim@…")`
is false, and the name check cannot compensate because `userName` is `"hazem ibrahim"` (a space) while an
address carries `hazem.ibrahim` (a dot).

**This is retroactive: A-1 already changed it**, and nothing in the invite, rename or reconciliation path
would have surfaced it.

**Observable impact, measured as far as is proper:**

- **Demo mode (the default — `emailMode` initialises to `"demo"`):** the seeded emails carry only client
  addresses (`mariam@orionfoods.example`, `tarek@heliomed.example`). **No staff address appears in them**,
  so the login branch never matched for Hazem before or after. **No loss on the default path.**
- **Live mode:** requires that person to have connected Outlook themselves (`/auth/status` → `connected`).
  Whether Hazem has, and what his mailbox contains, **was not inspected — reading a colleague's mail to
  test a filter is not warranted.** He can answer it in one look: switch Email Center to Live and check
  whether mail addressed to `hazem.ibrahim@` is missing.

Both he and Abdallah are now `status: active` with passwords set, so the path is live for them — this is
latent rather than harmless.

**So: not a note, but not a confirmed live loss either.** The mechanism is real and it is retroactive;
the exposure is bounded to nothing on the default path and is unresolved on the live one. **The
unresolved state is the honest one.** It stays unresolved rather than being closed in either direction,
because closing it would have meant reading a colleague's mailbox to test a filter. That is not a gap in
the investigation — it is where the investigation correctly stopped, and the one-look resolution above
belongs to Hazem, not to whoever is auditing him.

### RESOLVED — by UID 1346, not by the investigation

**Live mode has never worked and cannot as built.** It is built around connecting *Outlook*; **the firm
uses IMAP, not Microsoft.** So the live branch has no functioning path behind it, there is no live mail
for the filter to hide, and **there is no live loss — for Hazem or anyone.**

That closes the unresolved half, and it is worth being precise about *what* closed it. Not more code
reading: the answer was not in the repository. It came from knowing which mail provider the firm
actually uses, which is domain knowledge no amount of static analysis produces. **The investigation was
right to stop where it did and right not to guess** — a guess in either direction would have been wrong
for the wrong reason, and "no loss" would have been *accidentally* correct while resting on a false
premise (that live mode works and simply had no matching mail).

**What this changes about the defect's status, and what it does not:**

- **Severity: latent.** Not "fixed", not "harmless". The substring match is still wrong. It sits behind a
  path that does not function, so nothing observable depends on it **today**.
- **It becomes live the moment IMAP lands.** UID 1346 is the thing standing between this defect and real
  users, which makes 1346's completion the trigger for 1345 — not a reason to forget it.

### ORDERING — fix the substring match NOW, before IMAP

**Decided, with the reason recorded, because the reason expires.** Fix it *while nobody depends on the
behaviour*.

The window is the point. Right now the filter has **no users, no expectations and no observable
behaviour to preserve** — so it can be changed to match on the resolved `res.users` id (as every other
consumer does) with nothing to regress and nothing to migrate. After IMAP ships, the same change becomes
a **behaviour change to a working feature**: people will have formed expectations about which mail
appears, and a filter that starts matching differently will read as mail going missing, whether or not
the new rule is better.

**A latent defect behind a broken feature is the cheapest a defect will ever be.** The instinct to
deprioritise it because "nothing depends on it" is exactly backwards — nothing depending on it is what
makes now the cheapest moment, and every moment after IMAP is more expensive than the one before.

## UID 1346 — Live mode is built for Outlook; the firm uses IMAP

**Live mode has never worked, and cannot as built.** The Email Center's live path authenticates against
Microsoft (`AZURE_CLIENT_ID` is set, `/auth/status` gates on an Outlook connection, and `@azure/msal-node`
is the dependency). The firm's mail is **IMAP**. There is no configuration that reconciles those — it is
a rebuild of the connector, not a setting.

**This explains an observation from the reconciliation rather than contradicting it.** `emailMode`
defaults to `"demo"` and the seeded data is client-only. I read that as "demo is the default path"; the
fuller truth is that **demo is the only path that has ever worked**, and the default is doing more work
than a default normally does — it is the reason nobody has reported live mail being broken.

### Scope IMAP and SMTP together — same provider, one discovery

**SMTP (deferred, blocking the invite flow) and IMAP (this) are the same integration problem seen from
two ends:** outbound and inbound against the **same mail provider**, almost certainly the **same host and
the same credentials**. Discovering one discovers the other — provider, hostname, ports, TLS mode, auth
method, and whether app-specific credentials are required.

Doing them separately means paying that discovery twice and, worse, risking two different answers to the
same question. **Scope them as one piece of work.** Concretely, that means the credential the operator
has to obtain is *one* credential, and the conversation with whoever administers the firm's mail is *one*
conversation — which is the expensive part, not the code.

This also gives SMTP a second reason to exist. Until now it was blocking one flow (emailed invites, which
is why invite links are hand-delivered). It now also gates the Email Center's only working future.

**The fix is not to widen the match.** A substring test that treats an address as a name is the defect;
matching on the resolved `res.users` id, as every other consumer now does, is the shape that does not
rot. Not attempted here.

## Consumers of each field — checked before, not after

| Field | Consumers |
|---|---|
| `res.users.login` | `odooUserIdForAccount` `:2999` · `/portal/prepare` `:7480`, `:7489` (searches **and creates** on it) · `App.jsx:1111` baseUser merge · `App.jsx:1629`, `:2541` Email Center substring |
| `hr.employee.work_email` | `fetchOdooEmployees` `:2830` → `employee.email` → **displayed only**. Nothing matches on it. |
| `res.users.email` | **`store=false`** — a related field that writes through to the **partner**. "Also syncing the email" is a partner write, not a user write. |

## Odoo-side constraints

- `res.users.login`: `readonly=false`, `required=true`, `store=true` — writable by uid 59, **measured**
  (A-1 rewrote uids 39 and 40 through this path).
- `hr.employee.work_email`: `readonly=false`, `store=true` — writable; **no unique constraint**.
- Observed side effects of a login change: **none** — `email` did not follow it, nothing cascaded.
  Whether Odoo invalidates its own sessions on a login change is *(read/untested)*.

## Who signs into Odoo directly — and when to re-measure

`res.users.login_date`, which is the instrument that answers this:

```
44 res.users | with a login_date: 2
  uid 59  kozman@faroukkozman.net   last 2026-07-29 14:35   <- the API account
  uid  2  admin                     last 2026-07-27 17:43
```

**42 of 44 have never authenticated**, including both people whose logins A-1 rewrote — which is why
that change was invisible. So a login rewrite today is a background change, not a coordinated one.

**RE-MEASURE CONDITION, recorded because the conclusion expires:** this holds *today*. Re-run the
`login_date` check before any future login rewrite, and specifically if the firm starts using Odoo
directly (accounting, timesheets, expenses). Two caveats on the instrument: `login_date` is the **last**
login, so a historic sign-in since overwritten would not show; and it says nothing about API-key clients
that never create a session.

## STANDING GAP — login-vs-`work_email` discrimination is fixture-proven, never live-proven

Not a footnote. **Whoever reads this next should know the live run never tested it.**

R-1 chose `res.users.login` over `hr.employee.work_email` as the join key, and the argument for it was
that the two can diverge. That divergence is **asserted in fixtures and was never exercised against the
demo server.**

**Why it could not be:** the discrimination only shows up on someone whose `login` and `work_email`
disagree *and* who has a dashboard account. The demo data had exactly two such people — Hazem and
Abdallah — and both were given accounts during A-1, in the same operation that created the divergence.
By the time there was a join to test, both rows were resolvable by either field. Then the reconciliation
above corrected `work_email` on both, so **there is now no live row on which the two keys give different
answers.** The evidence and the subject were consumed by the same work.

| | |
|---|---|
| Proven | `docs/org-account-state-matrix.mjs` — the join is on `userId`, and a fixture whose `work_email` differs still resolves. Pure-function assertions, no server. |
| **Not proven** | that a **live** Odoo row with divergent values resolves correctly through `fetchOdooEmployees` → `/accounts` → `orgAccountState`. |
| What would close it | the next joiner whose `work_email` is set from an HR record while their login is minted in the dashboard's short form. Check them in the Organization sidebar **before** aligning the two fields — aligning first destroys the test case, which is exactly what happened here. |

**This is a real gap, not a formality.** The fixture proves the *derivation* ignores `work_email`; it does
not prove the *pipeline* feeding that derivation carries `userId` intact from Odoo. Those are different
claims and only one of them has been run end to end.

---

## Deploy-runbook correction #9 — §8's logout warning was never checked

**§8 warns that the swap signs everyone out. It does not, and it never did.**

`SESSION_DIR` is an absolute path **outside the app directory** (`/home/ubuntu/kozman-sessions`), so
replacing the checkout does not touch it. Sessions survive.

**The correction is to how the claim is classified, not to a behaviour that changed.** Nothing about
sessions was altered by any release. The warning was written into the runbook, never verified, and
carried forward through **three deploys** — each one paying a real coordination cost ("I've given the
team ten minutes' notice", "GO — I'm the only one on it") for a logout that was not going to happen.

**Second instance of the `APP_BASE_URL` lesson, and the pair is the point.** Both were facts sitting
inert in a runbook that nobody had tested:

| | `APP_BASE_URL` | §8's logout warning |
|---|---|---|
| Failure direction | would have broken silently | cost real coordination for nothing |
| Why it survived | the key was read nowhere, so nobody kept it correct | the warning was never contradicted, so nobody re-checked it |
| Caught by | a pre-flight added **after** it nearly bit | executing the deploy and watching a session persist |

The generalisation: **a runbook's assertions are load-bearing but untested.** They read like established
fact because they are written down, and the writing-down is the only thing that ever happened to them.
An assertion that has cost something on every run without ever being verified is the likeliest to be
wrong, because nobody notices when a precaution is unnecessary — they only notice when one is missing.

**Runbook edit:** §8 should say sessions **persist** across the swap because `SESSION_DIR` is outside the
app tree, and drop the notice-the-team step. The residual risk that remains is a **client-side** one: an
open browser tab holds a stale JS bundle until it reloads, which is a different failure with a different
remedy (reload, not re-authenticate).

**Not tested, and stated as such:** whether a session survives a change to the session **format** or to
`SESSION_SECRET`. Only the checkout swap was observed.
