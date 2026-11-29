# Branch — staff onboarding (A) and the two display regressions (B)

**Base:** `main` @ `2f9ad07` · **Branch:** `t1/staff-onboarding-and-display`
Requests: `T1-builder-requests-A-B.md` + `T1-builder-request-A3-addendum.md`.

---

## A-0 — `INTERNAL_EMAIL_DOMAINS`: measured, and the brief's premise was wrong

**Recorded at the operator's request.** The brief asserted:

> `INTERNAL_EMAIL_DOMAINS` is unset … staff-vs-client classification then falls back to a hardcoded
> domain list, and **an account on an unlisted domain is silently classified as a client.**

**The first clause is true. The second is not.** The operator has accepted the correction; it was asserted
from inference rather than measurement.

### What is actually true

`INTERNAL_EMAIL_DOMAINS` **is unset** on the demo server, so the fallback at `server/index.js:1994` is live:

```js
const INTERNAL_EMAIL_DOMAINS = (process.env.INTERNAL_EMAIL_DOMAINS || "kozman.co,faroukkozman.net,benchmark-consultancy.com")
  .split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
function isInternalEmail(email) {
  const d = String(email || "").split("@")[1]?.toLowerCase();
  return Boolean(d) && INTERNAL_EMAIL_DOMAINS.includes(d);
}
```

Two observations, both measured:

1. **`isInternalEmail` has exactly two call sites**, `:2101` and `:2114`. Both filter **Odoo `res.partner`
   / `crm.lead` rows out of the Client Contacts directory**. Neither participates in account creation.
2. **No path anywhere assigns `roleKey` from an email domain.** Every assignment is from a validated
   request body or the bootstrap admin: `:5507` and `:5529` (POST /invites, `resolvedRoleKey` via
   `resolveRoleKey` + `roleGrantError`), `:5636` (PUT /accounts/:id), `:7431`/`:7438` (bootstrap admin).
   A grep for `roleKey` intersected with domain/email predicates returns nothing.

**Therefore inviting a staff member on any domain cannot silently produce a `roleKey: "client"` account.**
The domain list decides *directory visibility*, not *account role*. The stated hazard does not exist.

Incidentally the classifier is soundly written — it `.split(",")` to an **array** before `.includes()`, so
this is not the substring-over-a-representation shape found elsewhere on this workstream, and it
lower-cases both sides, so a mixed-case local part such as `A.Ashraf@…` folds correctly.

### What was NOT done, and why

`INTERNAL_EMAIL_DOMAINS` was **not** set and the service was **not** restarted. Setting it to the same
three values is a functional no-op, and a restart drops every session. **Operator decision: set it
explicitly to `kozman.co,faroukkozman.net,benchmark-consultancy.com` at the next restart**, not before.
Benchmark is staff — its contacts are meant to stay out of the Client Contacts directory.

---

## A-1 — onboarding Hazem Ibrahim and Abdallah Ashraf

### Two further corrections to the brief, both measured

- **The accounts did not "exist by name without a password" in the dashboard — they did not exist at
  all.** All 11 dashboard accounts are `status: active` with a password set. The two people exist in
  **Odoo** (`res.users`, `hr.employee`), which is what "exist by name" referred to.
- **There were no pending invite tokens to retrieve.** No account carried an `inviteToken`.

### The identity problem, and the fix

The requested addresses matched no Odoo login:

| Requested | Odoo login (before) | |
|---|---|---|
| `h.ibrahim@faroukkozman.net` | `hazem.ibrahim@faroukkozman.net` | no match |
| `A.Ashraf@faroukkozman.net` | `abdullah.ashraf@faroukkozman.net` | no match |

Accounts bind to Odoo users by **login, else name** (`odooUserIdForAccount`). With no login match the
binding falls to the name — and `A.Ashraf` was ambiguous between two real people, **Abdullah Ashraf**
(uid 40) and **Abanoub Ashraf** (uid 55). A wrong bind is the identity-rebinding hazard in the register.

It also is not cosmetic: since R-4, `actorCanWriteTask` derives the actor's uid from the session and
**denies a non-assignee write when the uid does not resolve**. An unbound employee could sign in and then
fail to post a message, upload evidence, or complete a task.

**Operator ruling:** `A.Ashraf` is **Abdallah Ashraf, uid 40**; Abanoub (uid 55) is a different person and
is not involved. The operator's spelling — **Abdallah** — governs, and Odoo was corrected to match rather
than the reverse. Binding is moved onto the **login**, so name spelling stops deciding resolution and a
future Ashraf cannot reintroduce the ambiguity.

### Odoo mutations applied (rollback values recorded)

| uid | field | before | after |
|---|---|---|---|
| 39 | `login` | `hazem.ibrahim@faroukkozman.net` | `h.ibrahim@faroukkozman.net` |
| 40 | `login` | `abdullah.ashraf@faroukkozman.net` | `A.Ashraf@faroukkozman.net` |
| 40 | `name` | `Abdullah Ashraf` | `Abdallah Ashraf` (propagated to partner 42) |

Both target logins were confirmed free before writing. After the write, `["login", "=ilike", <email>]`
returns **exactly one** user for each address — the uniqueness `odooUserIdForAccount` requires.

**Consequences worth stating rather than discovering:**

- **These two now sign into Odoo itself with the new login.** The old address no longer authenticates.
- **`res.users.email` still holds the OLD addresses** (`hazem.ibrahim@`, `abdullah.ashraf@`) while `login`
  holds the new. Only the login was in scope. Odoo mail routing reads `email`, so the two diverge until
  someone decides otherwise.

### Dashboard accounts

Names exactly as the operator wrote them: **Hazem Ibrahim**, **Abdallah Ashraf**; role `employee`;
emails as above. Creation requires a `manageMembers` session — the operator signs in; the builder does not
hold or enter credentials.

**UID 1202 confirmed live:** the invite response no longer carries the token, so the UI box is empty. The
token is retrieved server-side from `DATA_DIR` and the link constructed by hand until A-2 lands.

**SMTP is unconfigured** — no persisted `email-config.json`, `emailConfig.host` empty — so
`sendInviteEmail` cannot send. Links must be handed over directly.

**Invite link host** is built from `x-forwarded-proto` + the request `Host` header (`inviteBaseUrl`).
`APP_BASE_URL` appears in `.env.example` and is **referenced nowhere in the code**. An invite generated
from one origin carries that origin; generating one from `127.0.0.1` produces a link nobody else resolves.

### Confirmed after creation (2026-07-29)

Both invited through Org & Teams by the operator's own signed-in session; the builder holds no
credentials and entered none.

- [x] **Odoo uid resolves for both — via `login`, exactly:** account 12 → uid 39, account 13 → uid 40.
      The name fallback never runs, so the Abdallah/Abdullah/Abanoub ambiguity cannot decide anything.
- [x] `roleKey: "employee"` on both; `status: "invited"`, no password set — each sets their own.
- [x] accounts with `roleKey: "client"` still **zero** (11 → 13 accounts, none of them clients).
- [x] invite links resolve from off-server over the canonical host (`HTTP 200` on both).
- [~] `actorCanWriteTask`: **resolution** confirmed, which is the half that fails silently. Neither uid
      is assigned to a task yet, so the assignee branch has nothing to evaluate; for an `employee`
      (no `assignEmployees`) the predicate is true exactly when they are an assignee.

**UID 1202 reproduced live, twice.** Both invites returned "SMTP isn't configured yet, so share this
sign-up link with them directly" with an **empty** link box and a Copy button that copies nothing. Tokens
were retrieved server-side from `DATA_DIR` and the links constructed by hand.

Incidental: the app lower-cases the email on invite (`a.ashraf@…` stored, not `A.Ashraf@…`). Harmless —
`odooUserIdForAccount` matches with `=ilike`, which is why it still binds to the Odoo login set with a
capital A.

---

## B-1 / UID 1335 — the chatter read path

**Harness:** `docs/chatter-body-matrix.mjs` · **base `2f9ad07` 6/10 → branch 10/10** · Node v24.11.1

### The brief's mechanism was wrong, and so was mine until I measured

The brief read this as a missed call site: the transform applied at two enumerated display sites, with
the chatter panel a third. It is not that. There are two transforms — `htmlToPlainText`, which removes
markup, and `storedText`, which removes nothing and only maps Odoo's `false` to `""` — and chatter used
`storedText` deliberately, under an audited rule.

### The rule is right; the producer was misidentified

AUD-R6-F-1 established: a field's encoding is a fact about its producer, not about its shape. That
survives. What the earlier pass got wrong is WHICH producer writes `mail.message.body`. It reasoned
about the value this application SENDS — where "no markup" is true — not about what Odoo STORES.
Chatter is not written by a direct write; it is written by `message_post`, which wraps and escapes.

Measured on the demo Odoo, 2026-07-29, with one throwaway task (created, posted to, read back, deleted,
0 residue):

    SENT  : Client disputes the accrual: net <gross, and tax >VAT for Q1. Escalate before filing.
    STORED: <p>Client disputes the accrual: net &lt;gross, and tax &gt;VAT for Q1. Escalate ...</p>

Applied to the actual producer, the same rule REQUIRES an HTML-grade read there. A misapplied premise
corrected, not a finding overturned.

It also cannot re-run the data loss. AUD-R6-F-1 deleted the span between an author's `<` and their next
`>`. Those brackets are at rest as `&lt;`/`&gt;` — not tag-shaped, so the markup remover cannot consume
them, and the decode returns them verbatim. Row `F1` asserts that sentence round-trips byte-for-byte.
The fix restores author fidelity rather than risking it.

Supporting measurement: of the newest 40 task messages, `withMarkup=16, plainNoTags=0, emptyBody=24` —
zero plain bodies, including ones this application wrote. Across 261 non-empty bodies, zero contain a
raw `<` that is not starting a tag, while `&amp;` appears 7 times — so the decode requirement was
established by data at rest, before any probe.

### Ninth falsified impossibility sentence

"There is no third case and no shape test anywhere, so a future author cannot reintroduce this defect by
adding a route: they would have to add a field to the write map and then deliberately strip it on read."

False. `mail.message.body` was in the write map AND arrived markup-wrapped, because the application does
not write it directly. No route had to be added and nothing had to be stripped deliberately. The comment
now describes what the code does and names its correction.

### What changed, and what deliberately did not

| Site | Producer | Change |
|---|---|---|
| `fetchOdooLeadMessages` body | `message_post` | to `chatterBodyText` |
| `fetchOdooMessages` body | `message_post` | to `chatterBodyText` |
| notes (`crm.lead.description`) | direct write, unescaped by Odoo | unchanged |
| `parseActivityMessage` text | mixed | unchanged, see below |

`chatterBodyText = decodeHtmlEntities(htmlToPlainText(storedText(v)))`. One function, so a further
chatter render site inverts the producer by calling it.

`parseActivityMessage` is excluded for a mechanical reason, not by scoping. Its `text` is what
`PATCH /activities/:msgId` writes straight back into `mail.message.body`, so a read-time transform would
be PERSISTED on the next edit-save — AUD-R5-B-1, "the read path was deleting client text, and three
paths wrote the deletion back". It is read-for-edit, not display. KNOWN REMAINING: activities created
via `message_post` still show their wrapper in the CRM Activity Log. Fixing that means separating the
display value from the edit value, a client-side change not attempted here. There is no `crm.lead` data
on the demo server today, so it is latent rather than visible.

### Client portal

Closed by the same change, structurally: `fetchOdooMessages` is the single builder for both audiences —
`:5152` passes `publicOnly: forClient` for staff and client alike, and `:5058` reuses it after a post.

### Empty-body rows, closed

Odoo field-tracking messages: `message_type: "notification"`, one `tracking_value_ids` entry, subtypes
"Task Done" / "Task In Progress" / "Note". Genuinely empty bodies; the content is in
`tracking_value_ids`, which this application does not read. Not the same defect, and 24 of 40 rather
than 3, so the UI already drops most of them. Row `TRACK` asserts an empty body stays `""` and never
becomes the string `"false"`.

---

## The rule this branch adds: read-for-display vs read-for-edit

Stated generally, because it is not a note about one function and this codebase has now been bitten by
it twice.

> **A transform is safe on a read whose value is only SHOWN.
> It is destructive on a read whose value is WRITTEN BACK, because the transform is then persisted.**

`AUD-R5-B-1` was this rule being violated: a read path deleted client text and three paths wrote the
deletion back. `UID 1335` came within one call site of repeating it — `parseActivityMessage` looks like
a display path and is not. Its value is what `GET /crm/:id/activities` returns, what the edit form binds
to, and what `PATCH /activities/:msgId` writes straight back into `mail.message.body`. Applying
`chatterBodyText` there would have stripped the markup on read and saved the stripped text on the next
edit.

So the producer question ("what wrote this field?") decides *which* transform a read needs, and the
path question ("is this value written back?") decides *whether* a read may transform at all. Both must
be answered. The rule is stated in the code beside `parseActivityMessage`, and referenced from
`chatterBodyText`, so whoever separates display from edit later reads it rather than inferring it.

### UID 1336 — CRM Activity Log shows the message_post wrapper

**Scheduled, not a surprise.** An activity created through `message_post` carries Odoo's `<p>` wrapper,
and the Activity Log renders it literally — the same symptom as UID 1335, on the one path where the
UID 1335 fix cannot be applied, for the reason above.

- **Latent today:** the demo server has **0 `crm.lead` records**, so nothing displays it yet. It becomes
  visible the day someone creates a lead.
- **The fix, named:** separate the **display** value from the **edit** value in `parseActivityMessage` —
  return both, transform only the display one, and leave what `PATCH /activities/:msgId` round-trips
  untouched. That is a client-side change as well as a server one, which is why it is its own item.
- **Do not** "fix" it by transforming `text` in place. That is the destructive case the rule describes.

### Process note — chained heredocs

One commit attempt in this branch chained two heredocs in a single shell command and aborted on a
quoting error. The part worth keeping is not the error: it is that the next step was to **check whether
the document append had already happened** before retrying, rather than assuming it had not. It had not,
so nothing was half-written. Same instinct as the staged-index near-miss on `t1/r8-normaliser-class`,
where `git checkout <ref> -- <path>` had left the index holding the base version while the tree held the
fix. Prefer one heredoc per command; verify state before retrying either way.

---

## B-2 / UID 1334 — reopen does not refresh the view

**Harness:** `docs/reopen-visibility-matrix.mjs` (second-user question) · **6/6** · Node v24.11.1

### The brief's likely cause was wrong

It proposed that "the reopen handler does not patch or invalidate the task in local state after a 200".
The handler already refetches — `await loadApprovals(); await loadOdooData();`. The refetch is not
missing. What is missing is that the refetch cannot reach what the panel renders.

### The actual mechanism

The task panel renders `selectedTaskDetails`, which is built at `App.jsx:2560` as

    selectedTask ? { ...selectedTask, ...(taskEdits[selectedTask.id] || {}) } : null

`selectedTask` is `useState` (`:929`) holding a **captured copy** of the task, not a value derived from
`odooData`. `loadOdooData()` replaces `odooData`; it does not touch that snapshot. `selectedTaskIsDone`
reads the snapshot, stays true, and the footer keeps showing "Task complete" with the Reopen button.
Pressing it again 409s ("That task is already open"), which is what makes it read as a broken button.
Clicking off the task and back re-selects from the refreshed list, which is the reported workaround.

**Why completion does not show this.** `completeSelectedTask` calls `setSelectedTask(null)` (`:2067`) and
dismisses the panel outright, so there is no stale snapshot left to render. Reopen deliberately keeps the
user on the task, so it has to patch the snapshot instead.

### The fix

Patch both the list and the snapshot with the value the route writes (`state: "01_in_progress"`), in the
optimistic-update idiom already used by completion at `:2063`, then let the refetch replace it with the
server's own record:

    setOdooData(...)        // the list
    setSelectedTask(...)    // the snapshot the panel actually renders  <- the bug
    await loadApprovals(); await loadOdooData();

**Caveat, measured.** `selectedTaskIsDone` also tests the STAGE NAME against `/done|closed|complete|
cancel/i`, and the route deliberately does not move the stage. A task sitting in a stage whose name
matches would stay visually done even after this fix. On the demo server **0 of 60** stages match, so
this is inert today; it becomes live only if someone names a stage "Done". The structural answer is the
single done-ness predicate from UID 1255, which the panel does not currently use.

### The second-user question — MEASURED, with two real sessions

`docs/reopen-visibility-matrix.mjs` signs in two distinct accounts, asserts their cookies differ, has
session A reopen, and reads session B's view before and after. The mock implements `write`, so the
reopen genuinely mutates the record B then reads.

| | measured |
|---|---|
| B sees the task done before A acts | `1_done` |
| A's reopen | 200 |
| A now sees it open | `01_in_progress` |
| **B's next read shows the reopen** | **`01_in_progress`** |
| B sees the reopen note in chatter | yes |

**So there is no server-side finding.** A reopen by one user is visible to another user's next fetch,
and the chatter note travels with it — a recorded effect, not a status code.

**What was NOT measured, stated plainly.** Whether a second user's *already-open browser* repaints was
**read from the code, not measured with two browsers.** The code fact: there is no `/data` polling. The
only intervals are a cosmetic minute counter (`:1413`) and `loadNotifications` every 60 s (`:2157`).
So B's open page shows the old state until B does something that refetches — navigates, presses Refresh
Odoo, or reloads.

That is not specific to reopen: **no** change made by one user reaches another user's open page on its
own. It is a property of the app's data model rather than a defect in this handler, so it is logged
separately rather than folded into UID 1334.

### UID 1337 — one user's changes never reach another's open page

The app fetches `/data` on load and on explicit action; nothing polls it and there is no push channel.
Two people working the same board diverge silently until one of them refetches. Logged as its own item
because the fix is a design decision — poll, push, or state that the board is refresh-on-action — not a
patch to a handler. Not attempted here.

### UID 1334 caveat — cross-referenced to UID 1255 (one fix, three consumers)

The stage-name branch of `selectedTaskIsDone` is **the third consumer of the done-ness question that
never took the UID 1255 predicate**. Registered together so the eventual fix is scoped as one change:

| Consumer | Took the UID 1255 predicate? |
|---|---|
| Client derivations (portal progress / closings) | yes — that is what UID 1255 changed |
| Staff aggregations | no |
| `selectedTaskIsDone`, the task panel (UID 1334 caveat) | no — found here |

All three answer "is this task done?" and only one of them uses the shared predicate; the other two key
on the stage NAME via `/done|closed|complete|cancel/i`. Fixing them separately is three patches for one
question. **Inert today at 0 of 60 matching stages; live the day someone names a stage "Done".**

### UID 1337 — the three options, costed, so it can be decided rather than deferred

One user's changes never reach another's open page: nothing polls `/data`, and there is no push channel.
This needs a decision, not a patch. The options, with rough cost:

| Option | What it means | Rough cost | Trade |
|---|---|---|---|
| **A. Poll `/data`** | an interval refetch, as `loadNotifications` already does at 60 s | **Smallest** — one `useEffect`, plus a guard so it does not fight the in-flight de-dupe added in the perf work | Staleness bounded by the interval. Adds steady load: `/data` is the expensive multi-section payload, so a short interval multiplies Odoo traffic per open tab. Wants a longer interval, or a cheap "changed since" probe before the full fetch |
| **B. Push (SSE or WebSocket)** | server tells open pages what changed | **Largest** — a new transport, auth on that transport, reconnect/backoff, and a decision about what a client is allowed to be told (the portal is already default-deny per record) | Near-live and cheap per update once built. The authorization surface is the real cost: every pushed event needs the same scoping the REST reads have, or it becomes a leak channel |
| **C. State that the board is refresh-on-action** | no data change; make the model visible — show last-synced time, keep Refresh Odoo prominent | **Smallest by far** — copy and an affordance | Honest and free, but two people on one board still diverge silently between refreshes. Acceptable at this team size; weakest once several people work the same tasks concurrently |

**Not attempted here.** A is the pragmatic default if a decision is wanted quickly; C is the honest
default if none is; B is right only if concurrent editing becomes normal.

---

# A-4 — The invite flow, end to end

The permanent path for getting a person into the dashboard. Written from driving it, not from reading
it; each claim says which. **Measured** means I ran it and read the result. **Read** means I read the
code and did not execute that branch.

Two people were onboarded through this flow on 2026-07-29 (Hazem Ibrahim, Abdallah Ashraf). Every step
below except live SMTP delivery has been exercised — the UI halves in the operator's own browser
session, the server halves either on the demo server or in `docs/invite-link-matrix.mjs` (21/21).

## 1. Which route mints the token, and what changed (UID 1202)

`POST /integrations/odoo/invites` — **measured**, driven twice through Org & Teams → Add member.

Requires `manageMembers`, and the position handed out must pass `roleGrantError`: all-access is
admin-only, the target must be strictly below the caller's rank, and the caller cannot hand out a
position holding capabilities they lack.

| | returns |
|---|---|
| **Before R-4** | `{ account, inviteLink, emailed, emailReason }` — the raw token, to the caller |
| **Today** | `{ account, emailed, emailReason }` — **no token** |

That removal is UID 1202's entire cause. `publicAccount` also strips `inviteToken`, so the account
object never carries it either (**read**). The client still read `d.inviteLink`, so the dialog rendered
an empty box and a Copy button that copied nothing — **measured, reproduced twice live**.

It was removed deliberately: `/invites/:token/complete` is unauthenticated, so whoever holds the token
can set that account's password. Returning it on create let the *inviter* activate the account without
ever seeing an inbox. A-2 restores operator access through one bounded, audited endpoint instead (§5).

Re-inviting an account that is still `invited` is allowed and reissues the token. Re-inviting an
**active** account is refused — the account-takeover shape R-4 closed (**measured**, R-4 harness).

## 2. Where the token lives, and whether it expires

**Read**, except the TTL behaviour, which is **measured**.

- **File:** `DATA_DIR/accounts.json` — on the demo server `/home/ubuntu/kozman-data/accounts.json`.
  Outside the checkout entirely, so the `server/data/*.json` gitignore rule does not apply to it.
- **Fields:** `inviteToken` and `inviteIssuedAt`, on the account record. No separate store.
- **Shape:** `crypto.randomBytes(24).toString("hex")` — 48 hex characters.
- **Expiry:** **72 hours** from `inviteIssuedAt` (`INVITE_TTL_MS`). A token whose `inviteIssuedAt` is
  absent — minted before that field existed — counts as **expired**, not eternal (**measured**: the
  seeded stale token is refused). Recovery is to re-invite, which reissues.
- **Single use:** completing sets `passwordHash`, flips `status` to `active`, and clears **both**
  `inviteToken` and `inviteIssuedAt` (**measured**).

## 3. The link, and where its host comes from

    <base>/?invite=<48-hex-token>

`<base>` comes from `inviteBaseUrl(req)`:

1. **`APP_BASE_URL` if set** — wired up in A-2. It was documented in `.env.example` as "Base URL used to
   build invite links" and read nowhere.
2. otherwise `x-forwarded-proto` (or `req.protocol`) plus the request **`Host` header**.

**Why this matters, and it is not theoretical:** on the fallback the link inherits whatever origin the
*inviter's browser* used. Invite from `127.0.0.1` and the recipient gets a link only that machine
resolves. Because SMTP is unavailable the link is hand-delivered, so a wrong host fails **silently** —
the operator copies a link that simply does not work for anyone else.

Both invites on 2026-07-29 were deliberately issued from `https://testodoo.kozman.co` for that reason,
and both links were **measured** to return `HTTP 200` when fetched from off-server.

**Set `APP_BASE_URL` on the demo server at the next restart** (operator decision) so this stops
depending on the inviter's entry point.

## 4. Which routes consume the token

Two public routes, neither requiring a session — the invitee is not signed in yet. Both sit in
`PUBLIC_INTEGRATION_RE`.

| | route | behaviour |
|---|---|---|
| **Validate** | `GET /integrations/odoo/invites/:token` | returns `{ name, email, role, roleKey }` so the page can greet them. **Measured** — both live links returned 200 |
| **Consume** | `POST /integrations/odoo/invites/:token/complete` | body `{ password, confirmation }`: at least 12 characters with upper-case, lower-case, a number and a symbol, both copies equal (`shared/password-rule.mjs`, live since the 2 Oct deploy ad938a32). Before that build: body `{ password }`, minimum 6 characters |

On **success** (**measured**): `passwordHash` is set from the password *the invitee chose*, `status`
becomes `active`, both token fields are cleared, and the invitee can immediately sign in with that
password — which nobody else knows.

On **expiry** and on **reuse** (**measured**): `404` with

    This invitation is invalid, expired or has already been used.

The three cases are deliberately indistinguishable in the response, so the endpoint cannot be used to
probe which addresses exist.

## 5. How an operator gets the link

**Preferred, once A-2 ships** — the dialog fetches it automatically, and the same endpoint will back the
member-row control:

    POST /integrations/odoo/accounts/:id/invite-link   ->  { inviteLink }

Bounded by `roleGrantError` (the same rule that governs inviting), invited accounts only, live tokens
only. Every issuance is recorded in the ledger naming actor and target under category `security`; the
token itself reaches no log line and no ledger entry — **measured** by grepping both.

**Server-side fallback** — what was actually used on 2026-07-29 before A-2 existed, and the recovery
path if the UI is unavailable. **Measured; these are the exact steps that worked:**

```bash
ssh -i <key> ubuntu@144.21.58.183
```

then on the server, listing every outstanding invite:

```bash
node -e "const a=require('/home/ubuntu/kozman-data/accounts.json'); for (const x of a.filter(x=>x.status==='invited')) console.log(x.id, x.email, x.inviteToken, x.inviteIssuedAt);"
```

Build `https://testodoo.kozman.co/?invite=<token>` by hand, and confirm it is live before sending:

```bash
curl -sk -o /dev/null -w "%{http_code}\n" https://testodoo.kozman.co/integrations/odoo/invites/<token>
```

Expect `200`. The token is credential-equivalent — do not paste it anywhere it will persist.

## 6. What breaks the flow, and how each failure looks

| Symptom | Cause | Fix |
|---|---|---|
| Dialog says "SMTP isn't configured yet", link box **empty**, Copy copies nothing | UID 1202 — the token is no longer in the create response and the client still read it. **Measured, twice** | A-2. Before it ships, use the §5 fallback |
| No email ever arrives | `/email-config` unpopulated — no persisted `email-config.json`, `emailConfig.host` empty, so `sendInviteEmail` cannot send. **Measured** | Configure SMTP, or hand the link over. `emailed:false` and `emailReason` are returned and shown |
| Recipient's link does not load, or works only on the inviter's machine | Host taken from the inviter's `Host` header. **Read** — and the reason both live invites were issued from the canonical origin | Set `APP_BASE_URL` |
| `404 "invalid, expired or has already been used"` | 72 h elapsed, token already consumed, or minted before `inviteIssuedAt` existed. **Measured** | Re-invite; the account is still `invited`, so re-issue is allowed |
| Invite refused with a permission error | `roleGrantError` — inviting at or above your own rank, an all-access position without being admin, or a position holding a capability you lack | Have someone with the authority invite |
| Person signs in but cannot post, upload or complete on their own tasks | Their account resolves to no Odoo user; `actorCanWriteTask` fails closed on an unresolved uid | Make `res.users.login` equal the account email — see A-1 |

## Register entry — invite-link issuance while SMTP is unavailable

**Closing condition, not a date: this closes when SMTP works and the link is delivered to the invitee.**

While SMTP is unavailable the link must reach the operator, so **an operator who can invite can also
activate what they invited** — an account can be stood up and used without the named person ever
touching it. That is an **attribution** weakness, not an escalation: issuance is bounded by
`roleGrantError`, the same rule that governs inviting, so nobody reaches above their own tier, and every
issuance is named in the ledger.

**This is also exactly why active-account links stay out of scope.** The two are the same argument. An
active account already belongs to someone who has signed in, so issuing a link for it would be taking
over a live account rather than standing up a dormant one. Active accounts change credentials only
through the reset-password path, which has its own capability, its own rank bound and its own forensics.
If SMTP later makes active-account links safe, they become safe because the link goes to the **invitee**
— not because the bound changed.

---

## Method appendix — instrument defects that produced reassuring results

The recurring failure on this project is not a wrong fix. It is a **green assertion that exercised
nothing**, or exercised the wrong thing, and so reported success. **Fourteen instances now.**

## ⬛⬛ THE AUTHOR EXEMPTION — governs #14, which governs the rest

> **Placed above #14 because it is the stronger claim.** #14 says a fix for an instrument defect is
> itself an instrument and inherits nothing. This says something harder: **the author of a rule is the
> least likely person to apply it to their own remedy** — and the exemption feels most reasonable
> precisely when you are the one who wrote the rule, because you are the person who understands why it
> exists.

**Three instances in one evening, at three different depths.** They are listed together because no one of
them is remarkable and the sequence is:

| Depth | The remedy | What it did |
|---|---|---|
| 1 | The boot guard written to fix instrument defect **#8** | Asserted on four routes that do not exist. Would have passed on a broken deploy → **#14** |
| 2 | The boot guard written to fix **#14** | Passed cleanly while its log window no longer covered boot — every absence-assertion **vacuous**, green over a log it never read |
| 3 | `deploy-write-stamp.sh`, written to *enforce* correction #10 | Verifying it against the live tree would have rewritten `DEPLOYED_SHA` on a day with no deploy — **correction #10's exact prohibition** |

Each was caught the same way: **by doing what the rule said, rather than by judging the work finished.**
Not one was caught by review, by care, or by knowing the lesson — all three authors knew the lesson
perfectly well, because all three were the same author who had just written it down.

### Why understanding the rule is what defeats it

A rule is followed mechanically by people who do not know why it exists. The author knows why, so the
author can *reason about applicability* — and reasoning about applicability is indistinguishable, from
the inside, from finding a legitimate exception:

- *"The wrong-SHA case is a formality; I can see the comparison is correct."* — it was, and the run
  surfaced a **different** defect the reasoning had no way to reach.
- *"Running the writer once against the live tree is harmless; nothing material changes."* — true on the
  content, and it would have been the prohibited act on the record.

**In both, the reasoning was sound and the conclusion was wrong**, because what the rule protects against
is not the failure you can foresee. That is the whole point of having a rule instead of a judgement. A
rule you apply only when you cannot see why it is unnecessary is not a rule; it is a judgement with
extra steps.

### The operational form

> **Apply the rule to your own remedy first, and hardest — before it has ever been trusted, and while
> you are still the person most convinced it is not needed.**

Concretely, on this project: a new guard is run against a known-bad state *before* a good one; a new
enforcer is exercised in a scratch directory *before* the live one; and "I can see this is fine" is
recorded as an unverified claim, never as a reason to skip.

### The technique that makes a rule survive its author — prediction, not prohibition

The countermeasure used in `docs/deploy-boot-guard.sh` is worth naming, because **a bare prohibition
loses to whoever has a good reason**, and the next person will have one. The shape:

1. **Concede every reason the wrong choice is attractive**, in the reader's own words, before objecting.
   The `/me` block names all four: obvious identity endpoint, a real route, what the harnesses use,
   returns a clean 401.
2. **Grant that each is true.** They were. The author reached for it for exactly those reasons.
3. **Give a checkable tell, not an instruction.** The missing `code` field distinguishes a handler's 401
   from the session gate's. The reader can *verify* the claim in one command instead of taking it on
   authority.
4. **Redirect rather than only forbid.** `/me` is correct for readiness; this guard asks about gating.
   A prohibition with nowhere to go gets worked around.

"Do not use `/me`" would be overruled by the first person with a good argument — and they would be right
on every point they had, and still wrong. **A comment that anticipates the argument beats one that
merely outranks it**, because it is the argument, not the authority, that the next person actually meets.

---

## ⬛ #14 GOVERNS THIS LIST — a fix for an instrument defect is itself an instrument

> **Placed out of sequence, deliberately.** The other thirteen are instances. This one is the rule that
> decides whether the list keeps growing, because it is the failure of a *remedy* — and every other entry
> here was followed by a remedy that nobody re-checked. It sits under **the author exemption** above,
> which is what makes this one hard to *apply* rather than merely true: knowing #14 does not help, because
> the person best placed to re-check a remedy is the one convinced it does not need re-checking.

**#14 — a boot guard asserting on a route that does not exist.** Surfaced by the `0334a2e` deploy. The
guard, itself written to fix an earlier instrument defect, asserted `GET /me` returns **401** as proof
the server was up and gating. Against the deployed tree it returned **200** — and the body was the SPA's
`index.html`.

**`/me` is not a route.** Nor are `/accounts`, `/data` or `/roles`. The real API is under
`/integrations/odoo/...`, and in production a catch-all serves `index.html` for any non-API GET. So the
guard had never tested authentication: in development an unmatched path is answered by other middleware,
in production by the SPA fallback. **Its result tracks which mode the server is in, not whether the
server is healthy.**

Worth noting what it is *not*: not a security hole. Every registered route falls inside the fallback's
`API_PREFIXES`, so the SPA shadows nothing real, and the actual endpoints all return **401** with
`{"code":"UNAUTHENTICATED"}` unauthenticated — verified during this deploy.

The generalisation, and it is uncomfortable: **this guard was written as the fix for instrument defect
#8** (a boot check that grepped for one error string while the server was dead). The replacement asserted
something real-sounding and specific, which is why it was believed — but nobody checked that `/me`
existed. **A fix for an instrument defect is itself an instrument, and inherits nothing.** The care that
goes into recognising the original failure does not transfer to the replacement.

**Read the rest of this appendix through it.** Each entry below records a defect and the fix that
answered it. #14 is what happens when that fix is trusted because of the care that went into
recognising the original problem. **The care does not transfer.** A replacement instrument starts at
zero credibility, exactly like the one it replaces — and it is *more* dangerous, because it arrives
wearing the authority of a lesson learned.

The operational form: **a new guard must be run against a known-bad state before it is trusted on a
good one.** A guard that has only ever passed is indistinguishable from a guard that cannot fail.

**The rule produced its own first catch, and that is why it is stated as a rule rather than as advice.**
The replacement guard (`docs/deploy-boot-guard.sh`) was run against a deliberately wrong SHA **because
this rule said to**, not as routine diligence — routine diligence had already declared it finished. Two
things fell out of doing it:

1. **The wrong-SHA run confirmed the guard can fail at all**, which a clean pass cannot establish.
2. **The clean pass itself was hiding a defect.** Its output read `roles.json DRIFT lines 0` while the
   boot log demonstrably contained one — `--since -5m` no longer covered a boot six minutes earlier, so
   every absence-of-error assertion was passing **vacuously, over a log it never read**. A guard written
   as the remedy for #14, green, and wrong for a third distinct reason.

So the first thing the new rule caught was the instrument written to satisfy it. That is the strongest
available evidence for #14's claim: **the remedy inherits nothing, including from the lesson that
produced it.** Fixed by anchoring the window to `ActiveEnterTimestamp` and adding a precondition that the
log is non-empty and reached the listen line — an absence-assertion over an empty log is unfalsifiable,
and unfalsifiable is the failure mode this entire appendix is about.

The same rule then caught a second thing one file over: verifying `docs/deploy-write-stamp.sh` against
the live tree would have violated correction #10 while testing correction #10's enforcer. See §7.5/§7.6
in the runbook corrections.

> ## THE TRIO — #10, #12, #13 all compared a rendering rather than the value
>
> **This is now the most frequently repeated instrument defect on this project**, and three instances in
> two days is enough to stop treating each as a one-off. The sharper generalisation, which none of the
> three shows alone:
>
> | | What was compared | What should have been | Direction |
> |---|---|---|---|
> | **#10** | the harness's own password | the invitee's password | green over nothing tested |
> | **#12** | LF vs CRLF line endings | the source text | red over nothing changed |
> | **#13** | `sha256sum`'s `*` vs two-space separator | the file bytes | red over nothing changed |
>
> In each, a value was compared **through a layer that added something of its own** — a helper's default,
> a checkout's line-ending policy, a tool's output formatting — and the comparison silently became a
> comparison of that layer. **The rendering was mistaken for the value.**
>
> What makes this class hard is that the added property is **invisible in the output**: a password is not
> printed, a line ending is not displayed, a separator byte looks like whitespace. Nothing in the result
> shows the contamination, so the result reads as clean either way.
>
> **The defence, stated positively:** compare values in a form that cannot carry the comparator's
> properties. Normalise first, then reduce to a canonical scalar — **a hash, not a diff.** A diff answers
> "do these renderings agree?"; a hash answers "are these the same value?". Only the second is the
> question being asked.
>
> **And the corollary that took three instances to see:** two of the three failed *loudly*. The instinct
> to check the instrument arrives naturally when a result is suspiciously good and not at all when a
> result is alarming — but alarm is just as cheap to manufacture, and an alarming wrong answer costs
> more, because it triggers work. #12 would have turned a docs-only fast-forward into a deploy; #13 would
> have reported a changed artifact on a release whose entire premise is that nothing changed.

> **Numbering, corrected.** Two entries were both written as `#10`: the wrong-credential assertion below,
> and the duplicated resolver in `t1-org-invite.md`. They are not the same class — the duplicated
> resolver is a **drift** defect (identity resolved in two places), filed under a heading that covers
> instrument *and* drift. The instrument sequence is the one that runs 1–14, and the duplicate is
> annotated at its source rather than renumbered, because renumbering an audit record to tidy it is the
> wrong trade. **#11** (an `active: true` fixture defect) also lives in `t1-org-invite.md`.

The ones from this branch:

**#13 — an aggregate hash that hashed the listing format, not the files.** During the `0334a2e` deploy,
the claim "this release ships no functional change" was checked by hashing the built `dist/` on both
sides. Every **per-file** hash matched. The **aggregate** did not: `31cf0473…` locally against
`3f28fef7…` on the server.

The cause: the aggregate was `find | sort | xargs sha256sum | sha256sum` — hashing `sha256sum`'s *output
lines*, which contain the filename and a separator. **Git Bash marks binary mode with `* `; GNU
coreutils writes two spaces.** Same files, same hashes, different listing text.

Taken at face value it says **the artifact changed on a release whose entire premise is that it has
not** — and the natural response is to stop the deploy and hunt a phantom. Fixed by normalising the
separator and hashing the hash column alone: `3f0201855816ce3d…` on both sides, which is the measurement
that actually certifies the artifact.

**One day after #12, in a different tool, same shape** — see the trio note above.

**#12 — a comparison that measured the file's rendering instead of its content.** The `f21c89b` merge was
docs-only *except* for `src/lib/orgAccountState.js`, which had gained the binding-rule comment. "Nothing
to deploy" rested entirely on that change being comment-only, so it was proved rather than asserted:
strip comments from both versions, diff.

**It reported all 44 lines as changed.** The output was a full-file replacement — every line removed and
re-added — and the two sides were visibly identical text. The cause: `git show` emits **LF**, the working
tree is **CRLF**. The instrument was comparing line endings, not source.

**The failure it would have produced is the reassuring kind, in the expensive direction.** Taken at face
value it says *the source changed* — which turns a docs-only fast-forward into a deploy: a swap, a
restart, a verification pass, and a coordination cost, all to ship a comment. And the conclusion would
have looked **more** rigorous, not less, because it came from having bothered to check.

Fixed by normalising `\r` before stripping comments, then hashing both sides rather than eyeballing a
diff: `6e9d9d1217c90df6` on each. **The hash is the point** — a diff that prints "these look the same to
me" is a judgement; two equal hashes are a measurement.

> **Cross-reference — #12 and #10 are the pair that shows the pattern.** In #10 the harness's own
> password stood in for the invitee's; in #12 the file's own line endings stood in for its content. Both
> are the house failure — *the instrument reported on itself rather than on the subject* — but they are
> the two cleanest cases, because in each the substituted property was **invisible in the output**. A
> password is not printed; a line ending is not rendered. The rule they earn together: **compare the
> thing you mean, in a form that cannot carry the comparator's own properties** — normalise, then hash.
> A diff compares representations; a hash compares content.
>
> Note the directions differ, and that is why the pair is worth keeping rather than either alone. #10
> would have gone **green while testing nothing**. #12 went **red over nothing**. The same root produces
> both false confidence and false alarm, so "does the result look reassuring?" is not a filter that
> catches this class. Checking the instrument is.

**#10 — an assertion that passed against the wrong credential.** The A-4 work added
`CONSUME the invitee can now sign in`, to prove the property the whole invite flow exists for: the
invitee sets a password nobody else knows, and it works. The assertion called the harness's `signIn`
helper — which **hardcodes the shared test password**. So it authenticated with the harness default and
not with the password the invitee had just chosen. Had the seeded account kept that default, the row
would have gone green while testing nothing about the flow. It failed only by accident, because the
invite set a different password. Fixed by signing in with the invitee's own password explicitly.

The generalisation: **a shared test helper is a shared assumption.** When the property under test is
"this specific value is what works", a helper that supplies its own value cannot test it — it tests the
helper.

**#9 (same branch, different shape) — three assertions passing against an endpoint that does not
exist.** The first B-1 draft posted to `POST /integrations/odoo/crm/tags`, which is not a route. Every
tag row returned 400 and *passed*, because the seeded row was already present and the assertion only
counted rows. Caught by checking the route existed, not by reading the result — the result looked fine.
That is why every harness on this branch now opens with a PRECONDITION row asserting the code path ran.

Related, from `t1/r8-normaliser-class` and the deploy work, same family:

- A fixture that never exercised the blocker, so `R1a` **passed at base** — the false negative that
  would have shipped an unproven fix.
- Stage rows that passed at base because the fixture's names contained no stripped character, making the
  defect unreachable rather than absent.
- A boot guard that reported "clean" while the server had died of a `SyntaxError`, because it grepped
  for one known error string instead of asserting the server was serving.
- An A/B run whose "after" was byte-identical to its "before", because the new process hit `EADDRINUSE`
  and the **old** one answered.

The common structure: **the instrument reported on itself rather than on the subject.** The defence used
throughout this branch is to assert a precondition that the code path ran, before trusting any result
from it — and to state, for every claim, whether it was measured or read.

---

# Deploy runbook — corrections earned by executing it

The runbook in `T1-deploy-runbook.md` has now been executed **three times** (2f9ad07 on 2026-07-22,
c766784 and d63d89c on 2026-07-29). These are the corrections the executions produced. **A runbook that improves on
its second run is the point of writing one** — the second execution was materially faster and stopped
producing two false STOPs.

## THE STANDING LESSON — a fact written in a runbook is a fact nobody has verified

> **Read this before the corrections list. The individual corrections are instances; this is the class.**

Two failures on this runbook look unrelated and are the same failure. Set side by side they generalise,
and the generalisation is worth more than either fix:

| | `APP_BASE_URL` (correction: new pre-flight) | §8's logout warning (correction #9) |
|---|---|---|
| What it was | a config key declared and read nowhere | a warning written and checked never |
| Failure direction | **would have failed silently** — invite links pointing at `localhost`, first reported by a person saying "your link doesn't work" | **cost something on every run** — three deploys took a coordination hit for a logout that could not happen |
| Why it survived | nothing read the key, so nobody kept it correct | nothing contradicted the warning, so nobody re-checked it |
| Caught by | luck, then a pre-flight added afterwards | executing the deploy and watching a session persist |

**The class: a runbook's assertions are load-bearing but untested.** They read like established fact
*because they are written down*, and being written down is the only thing that ever happened to them. A
runbook is the one document whose claims are acted on without being questioned — which is precisely why
it is where an unverified claim can sit longest.

Two things follow, and the second is the counter-intuitive one:

1. **A precaution nobody notices is the likeliest to be wrong.** Missing precautions announce themselves;
   unnecessary ones never do. The logout warning was obeyed three times and produced three uneventful
   deploys, and each uneventful deploy *reinforced* it — the precaution appeared to be working. Cost
   with no observed failure is not evidence the precaution is needed. It is the absence of evidence
   either way.

   **And the decisive detail: this precaution came from the operator, not from the runbook.** It was
   raised before each of the three deploys by the person running them — "I've given the team ten minutes'
   notice", "I'm the only one on it, so the logout is mine to absorb." That is the position **least
   likely to be audited**, for two compounding reasons. The person paying the cost was also the person
   reading the absence of failure as confirmation, so the check and the claim had the same author. And a
   caution volunteered by the operator arrives as *care*, not as an assertion — nobody treats "I'll warn
   the team first" as a testable claim, so nobody tests it. A written runbook step at least invites
   somebody to ask where it came from. **An operator's own habit invites nobody**, and it can outlive
   every document, because it is never written down anywhere it could be reviewed.

   The uncomfortable corollary: the assertions most worth auditing are the ones nobody would think to
   question, and *self-imposed caution* is the largest category of those. It reads as diligence from
   both sides.
2. **The two failure directions need the same defence but feel opposite.** One reads as dangerous and one
   as merely cautious, so the cautious one never gets audited. Both were untested claims.

**The operational form:** every assertion in a runbook should carry how it was established — measured on
a run, or assumed at writing time. Anything assumed is a claim awaiting its first test, and should be
labelled so the next executor knows they are the test rather than the beneficiary.

### DEFERRED ACTION — label the runbook's EXISTING assertions, not only new ones

> **Scheduled for: the next time `T1-deploy-runbook.md` is edited for any reason. Deliberately not done
> now** — it is a pass over the whole document, and bundling it into an unrelated change is how it gets
> half-done.

**The default is `assumed`, and that is the whole point of writing it down.** Every assertion currently
in the runbook is unlabelled, and unlabelled means **assumed until someone tests it** — including the
ones that have been executed three times without incident, because an uneventful run confirms nothing
about a precaution (see corollary 1 above).

Applying this only to *new* assertions would be the weaker half of the fix, and weaker in the direction
that matters: the untested claims most likely to be wrong are the **oldest** ones. They have had the most
runs to accumulate false confidence, and they are the ones nobody has had a reason to reread. A rule that
covers only what is written next leaves the entire existing surface exactly as it was, while making the
document *look* audited.

When it is done:

- [ ] Every assertion gets `[measured: <run/sha>]` or `[assumed]`. **No third state** — "obviously true"
      is `assumed`.
- [ ] `[assumed]` is not a defect to fix on the spot. It is an accurate label, and mislabelling it
      `measured` to make the document look finished is the failure this is guarding against.
- [ ] Include the assertions carried in the operator's head, not only those on the page — the logout
      warning was never in the runbook at all, which is precisely why it survived (see corollary 1).
- [ ] An assertion that has cost something on every run and is still `[assumed]` gets checked first.

*This was raised as a real cost before three separate deploys. The pairing is what stops the fourth.*

## New pre-flight step — config keys whose behaviour changes in this release

> **For any config key whose behaviour changes in a release, read its DEPLOYED value before the swap.**

**Implementing a previously-ignored config key makes its deployed value load-bearing.** The key was inert,
so nobody had a reason to keep it correct; the moment the release reads it, whatever is sitting there
starts deciding behaviour.

Concretely, from the c766784 deploy: A-2 made `APP_BASE_URL` authoritative for invite links. It had been
declared in `.env.example` as `http://localhost:5174` and read nowhere. The demo server happened to carry
`https://testodoo.kozman.co`, so nothing broke — **but that was luck, and it was checked after the swap
rather than before.** Had the server carried the `.env.example` default, every invite link issued after
the deploy would have pointed at `localhost`, and because links are hand-delivered while SMTP is down,
the first sign of it would have been a person saying "your link doesn't work".

Checklist form:

- [ ] List every config key this release starts reading, stops reading, or changes the meaning of.
- [ ] For each, read the value **on the server** before §7.5.
- [ ] Confirm the deployed value produces the intended behaviour, not merely that the key exists.

## The eight corrections, and that they held on the second run

| # | Step | Correction |
|---|---|---|
| 1 | §4 `.env` check | `ls -la \| grep -i "^\.env"` false-STOPs on `.env.example`, a tracked file. Use `test -f .env` |
| 2 | §5 gate 4 | `SMTP` in the credential alternation false-STOPs — it appears 4× as UI label text ("SMTP host"). Grep the credential VARIABLE NAMES only |
| 3 | §7.3 | Do **not** copy `DATA_DIR` in. It is an absolute path outside the app tree; copying it makes a stale duplicate that looks authoritative. Only `.env` is copied |
| 4 | §7.4 | `--omit=dev` is a no-op here — `devDependencies` is empty and the build toolchain sits in `dependencies` |
| 5 | §2.3 | There is no build stamp to read, so identity had to come from a content hash. **Fixed at the source:** the deploy now writes `DEPLOYED_SHA`, and §2.3 reads it |
| 6 | §8 | The migration backup lands in `DATA_DIR/backups/`, not `server/data/backups/` |
| 7 | §8 | Two migrations run that §8 does not list (`declare-stage-phases`, `revalidate-stage-phase-pins`) |
| 8 | §8 | The pre-existing roles DRIFT warning is expected and is not caused by the deploy |
| 9 | §8 | **The logout warning is false.** `SESSION_DIR` is outside the app tree, so sessions survive the swap. Never verified, carried through three deploys. See the correction in `t1-org-invite.md` |

| 10 | §7.5, §10 | **Never rewrite `DEPLOYED_SHA` without a deploy** — and **always** write it on the rollback/abort path too. Procedure + `docs/deploy-write-stamp.sh` below |
| 11 | §7.6 | The boot guard asserted on routes that do not exist. Replaced by `docs/deploy-boot-guard.sh`, which asserts on a **gated** route and requires JSON + `code:"UNAUTHENTICATED"` |

Corrections 1–8 held on the c766784 run. #9 came out of the d63d89c run, #10 and #11 out of the 0334a2e
run. §2.3 read the stamp instead of hashing, and corrections 1 and 2 meant the gate produced no false
STOP.

## Correction #10 as a rule — the stamp records what happened, not what should have

> **`DEPLOYED_SHA` may only be written by a deploy that actually swapped a tree. Never edit it to make it
> agree with `main`.**

The temptation is specific and arrives looking reasonable. After the `0334a2e` deploy, `main` moved one
docs-only commit ahead. The artifact ships `dist/ server/ package.json package-lock.json` — **`docs/` is
not in it** — so the running tree was provably unaffected, and re-stamping to `c89bb8e` would have made
the bookkeeping tidy without being, in any material sense, false.

**Do it once and the stamp stops being evidence.** Its entire value is that it is a *record of an event*.
The moment it can also be a *statement of intent*, no future reader can tell which kind they are looking
at — and §2.3, which exists so a deploy can learn what is running without hashing the tree, would be
reading a field that might have been edited by someone who thought it was obviously fine. **A record that
is sometimes an assertion is an assertion.**

The correct response to a docs-only gap is to *report it*, which costs one sentence: deployed `0334a2e`,
`main` at `c89bb8e`, delta docs-only, artifact unaffected. That sentence is true and stays true. An
edited stamp is a small lie that degrades the one instrument the next deploy depends on.

Corollary from the same reasoning: **if a deploy is aborted after the swap, the stamp must still be
written** — to whatever is actually serving, rollback target included. A stamp written only on success
records the last *good* deploy rather than the current *state*, and those differ exactly when it matters
most.

### §7.5 / §7.6 / §10 — the amended PROCEDURE, not the reasoning

**A rule that lives only in an explanation is true in the document and absent in practice.** The
corollary above is exactly the kind that gets skipped, because it applies on the path where something has
already gone wrong and nobody is in a mood for bookkeeping. So it is a command, and the checklist names
it on every path a tree can change:

```bash
ssh <server> 'bash -s -- <short> <full> <artifact> <artifact-sha256> <previous> <outcome>' < docs/deploy-write-stamp.sh
```

- [ ] **7.5c** — immediately after the swap and start, write the stamp with `outcome=deployed`.
- [ ] **7.6b** — run `docs/deploy-boot-guard.sh <short-sha>`. **If it FAILS, do not debug forward:** roll
      back, then go to §10b.
- [ ] **§10b (rollback path) — WRITE THE STAMP AGAIN**, naming the tree you rolled back *to*, with
      `outcome=rolled-back`. This is the step the whole rule exists for. Skipping it leaves the stamp
      naming the release that is definitively **not** serving.
- [ ] **§10c (abandoned mid-way)** — same command, `outcome=aborted`, naming whatever is on disk.

**The question the stamp answers is never "did the deploy work?" It is "what is on disk?"** `outcome=`
records the first; `short=` must always answer the second. They are separate fields because they are
separate facts, and conflating them is how the stamp starts lying.

The writer refuses rather than trusting its caller: it rejects an unknown `outcome`, a missing SHA, and a
tree with no serveable `server/index.js` — so it cannot stamp a directory that is not an app. Verified in
that order, refusals first.

**One thing the verification itself surfaced.** Testing the writer against the live tree would have
rewritten `DEPLOYED_SHA` with a fresh `deployed_at` on a day when no deploy happened — **correction #10's
exact prohibition, committed while testing correction #10's enforcer.** Hence the `APP_DIR` override,
which exists only so the script can be exercised in a scratch directory. The live stamp was hashed before
and after the test run and is byte-identical (`fe21f5c2360d913e`). *The rule applies to the person
implementing the rule*, which is the same lesson as #14 one layer out.

## Also worth knowing

**"Task not visible" usually means wrong company, not missing data.** The demo Odoo has two companies
(KOZMAN & CO, Benchmark Consultancy) and the UI scopes to the selected one. A task created in a project
belonging to one company is simply absent while the other is selected — no error, no empty state that
says why. This cost real time during the c766784 verification: a freshly created task was invisible until
the company switcher was moved. Check the switcher before concluding a record is missing.

**A newly created record will not appear until the page refetches.** There is no `/data` polling
(UID 1337). During the c766784 verification a task created server-side did not appear in an already-open
Projects view until the page was reloaded — **live evidence for UID 1337, which until then rested on a
code read.** If a record you just created is not showing, reload before investigating.

**Add a pre-swap Odoo row-count snapshot.** `runMonthlyEngagements()` fires ~5 s after boot and
materialises active engagements. Without a baseline taken before the swap there is no way to say what it
did. Record `project.task` and `project.project` counts in §2.

---

# A SECOND SPECIES — the observer effect

**Distinct from the fourteen, and it needs its own name.** Every instrument defect above is an instrument
that was *wrong*: it measured the wrong thing, or measured nothing, or measured its own rendering. This
one is different and worse to spot, because **the instrument was correct and still produced a wrong
number.** Nothing about the probe was mistaken. Measuring changed the subject.

## The instance — the `0334a2e` post-deploy checks created six sessions

The store held **5** sessions before the swap and **11** after. The six new ones were minted at a single
timestamp and carry **no identity**. They are the unauthenticated `curl` probes used to verify that the
API gates properly: **`express-session` mints a session on any request without a cookie, including one it
answers with 401.**

Nothing was corrupted and nothing is at risk — the six are anonymous, expire in ~8 hours, and authorise
nothing. The instance matters for its shape, not its cost.

## Why this is its own species

**"Read-only" is a claim about intent, not about effect.** Every probe was a GET, none carried
credentials, none asked the server to change anything — and the store still grew by six rows. The write
came from middleware the probe never mentioned and the author never thought about.

And the sharp part: **the session store was the subject under test.** The question was "did the 5 pre-swap
sessions survive the restart?" and the act of asking added rows to the collection being counted. A
correct instrument, pointed at the right subject, returning a wrong answer — because the pointing was
itself an intervention.

**Had the check been a count, it would have read 11 where 5 were expected**: a 120% overshoot on the exact
question the check existed to answer, looking exactly like a serious anomaly. Instrument noise presenting
as a finding.

## The defence, which is not the same defence as for the other fourteen

For the rendering defects the answer is *normalise, then hash* — make the comparison immune to the
comparator. That does nothing here; hashing a contaminated set hashes the contamination.

> **Identify the subjects. Do not count them.**

All five original session IDs were listed **before** the swap and matched **by name** afterwards, so the
six additions were visibly not the subject. This survived contamination that counting would not have.

Note what would *also* have failed: a fingerprint of the sorted ID list — the technique from the trio.
It would have gone red for the right reason and told you nothing about which rows moved. **A canonical
scalar is the right answer when the set is fixed and the rendering is suspect; it is the wrong answer
when the set itself can grow underneath you.** Aggregate before identity is safe only when nothing can
join the population mid-measurement.

**The general rule:** before measuring a population, ask whether the act of measuring can join it. If it
can, enumerate the subjects up front and track them individually — a delta is only meaningful when the
denominator cannot move.

---

# THE PAIR — the two directions a wrong result hides in

These two corollaries were found a day apart, from opposite failures, and belong together. Each covers a
direction the other leaves open:

| | **The silent direction** | **The loud direction** |
|---|---|---|
| Rule | A precaution nobody notices is the likeliest to be wrong | The instinct to check the instrument never fires on an alarming result |
| Why it survives | Missing precautions announce themselves; unnecessary ones never do | Alarm triggers *work*, not *doubt* — you go hunt the problem instead of auditing the finder |
| Evidence | §8's logout warning: obeyed three times, three uneventful deploys, each one *reinforcing* it | **Two of the three trio failures were loud**, and neither was challenged on arrival |
| Cost | Paid every run, invisibly | Paid once, expensively — a deploy that should not happen, a phantom hunted |

**Together they close the loop: neither a comforting result nor an alarming one earns trust on its
face.** The reassuring result gets audited because this project learned to distrust green. The alarming
result does not, because alarm feels like the instrument working — a guard that cries wolf is doing its
job, right up until it is the guard that is broken.

Stated once, plainly: **an unexpected result is evidence about the instrument at least as much as about
the subject, in both directions.** Check which one moved before acting on either.
