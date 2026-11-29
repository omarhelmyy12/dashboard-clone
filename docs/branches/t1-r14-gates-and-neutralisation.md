# Branch — R-14: ungated routes and the neutralisation class

**Base:** `main` @ `e713e00` — fetched and confirmed. **R-13 has NOT merged**, so this branch does not
contain it; the two are parallel and will need a merge order decision.
**Branch:** `t1/r14-gates-and-neutralisation`. Six tickets: 1279, 1329, 1305, 1303, 1307, 1312.

**Harness:** `docs/gates-neutralisation-matrix.mjs` — **28/28 on branch, 12/28 at base.**

---

## Two premises that did not hold at this tip

**`PUT /accounts/:id` is already capability-gated** (`manageMembers`), and **already writes a ledger
entry** — a before/after authority record naming exactly which of `roleKey`, `capabilities`,
`allowedPages`, `clientId`, `portalCategories` changed, with both values. UID 1305's "no `appendAudit`
call, so a privilege change leaves no ledger record" is **false here**; an earlier round closed it. What
remained was the neutralisation, and that is what this round fixed.

Everything else in R-1 reproduced: five routes carried no capability check, and `PUT /client-contacts/:id`
had only a role check, which admits every staff account including a zero-capability employee.

---

## R-1 — six gates

`PUT`/`DELETE named-templates/:id` → `createEngagement`; `PUT users/:id/companies` → `manageMembers`
(company access **is** the tenancy boundary); `PUT email-config` → `manageRoles`; `POST portal/prepare` →
`manageMembers` (it mints a real `res.users` identity); `PUT client-contacts/:id` → `assignEmployees`.

Measured: a zero-capability employee gets **403 on all seven routes tested** — but **six gates were added**, not seven (R-14b/R-4a). `PUT /accounts/:id` was already gated and no gate was replaced; the seventh row in the harness tests a route this round did not change, and where the route has a store, the store
is **byte-identical** afterwards — because a 403 that still wrote is the failure this round exists to
prevent.

The gate fires **before** the route's own 404/502 paths, which is visible in the base comparison: at base
two of these return 404 and 502 (empty store, mock Odoo) and at branch they return 403.

---

## R-2 — at the writer, structurally

The two clean stores were clean for a reason: `saveAccounts` neutralises before it serialises and
`appendAudit` neutralises as it builds. That reason is now copied to `named-templates`,
`service-templates`, `email-config`, `automations` and `accounts`.

**Not as a field list.** `neutraliseAccountText` walks `ACCOUNT_TEXT_FIELDS`, which is exactly why 1305
existed — `allowedPages` and `capabilities` are not on it. `neutraliseStoreTree` walks the whole value:
every string at every depth, in arrays and nested objects, keys as well as values. Proven by a key the
harness invented, which appears in no list anywhere in the tree.

**Minimal per string, deliberately**: deny control and format characters, bound the length. No whitespace
collapsing and no trimming — an SMTP password may legitimately contain a space, and `.replace(/\s+/g,
" ").trim()` would silently change it. **NBSP survives**, asserted, because over-normalising is the
regression the tenancy work would pay for.

### U+202E to the encoded mail output

Store-clean is upstream of encode-clean, and the finding was specifically that RLO survives MIME. Built
through nodemailer with a stream transport — fully encoded, never sent — and asserted on the bytes.

**The control is the row that matters.** The first version decoded only `?B?` encoded-words; nodemailer
Q-encodes a short display name, so the RLO was neither raw nor base64 and the check found nothing. It
reported clean **because it could not see**, and the control saying "this must detect an unneutralised
name" is what caught it. Both encoded-word forms are now decoded, and the control fires.

---

## R-3 — the rescue was the hole

Denial was structural and correct. `EMOJI_TAG_SEQUENCE` matched **any** tag characters between the flag
and the terminator, so an arbitrary payload in that wrapper was copied through untouched.

Now the shape is matched by the regex and the match is preserved only if it is one of the three sequences
`RGI_Emoji_Tag_Sequence` actually defines. A fake flag's payload is denied; `🏴󠁧󠁢󠁳󠁣󠁴󠁿` survives whole. Built from
the codes rather than pasted as literals, so the file carries no invisible characters a reviewer cannot
see and a diff cannot show honestly.

**If Unicode adds a fourth sequence this denies it until the set is updated.** That is a real limit, and
it fails toward a flag degrading to a black flag rather than toward an open channel.

The `"without opening the channel"` comment is rewritten, with the more useful shape of the lesson: **an
exception carved out of a structural control is where the control stops being structural.**

---

## R-4 — the marker

Fields are percent-escaped on the three structural characters; `parseMarkerFields` is now the single
parser, and **a duplicate key is a parse failure** returning null, which every consumer resolves to
`internal` — the deny side.

**Escaping rather than JSON, and why.** JSON is the cleaner format and was the other option. It is
rejected because every activity already in Odoo carries the delimited form, and a reader that only
understood JSON would silently reclassify all of them to the `internal` default — a parser performing a
migration of a permanent record in order to fix a forgery.

**There were two parsers.** `parseActivityMessage` inlined the same split-and-assign loop, so a fix
applied only to `parseActMeta` would have left the read path forgeable.

---

## UID 1303 — each half alone. This is the round.

Two controls demonstrated together prove the pair works, not that either does — and if a later change
silently removes one, nothing notices. `R14_DISABLE` is honoured **only outside production**, and
`docs/deploy-bundle-gate.sh` refuses a deploy whose `.env` defines it.

| Run | | |
|---|---|---|
| `R14_DISABLE=gate` | 19/27 | employee **reaches** the write (200); **neutralisation alone strips U+202E**; the write really landed (`h.test` present), so the row is not vacuous |
| `R14_DISABLE=neutralise` | 24/27 | **gate alone refuses** (403), store unchanged; and the control confirms neutralisation really was off — the admin write **did** land the RLO |

Each run's other failures are the disabled control's own rows, which is what a disable is supposed to do.

**Scoping the switch was itself a defect.** The first attempt made **all 25** `accountCan` gates in the
file disable-able — a blast radius far beyond the six this round added. Reverted and scoped to exactly
the six, verified by count: 6 disable-able, 19 untouched.

---

## Two defects found on the way

**A TDZ crash on first boot.** `RECORD_FIELD_MAX` was declared 1800 lines below the store writers, and a
writer fires during module evaluation — measured as `Cannot access 'RECORD_FIELD_MAX' before
initialization`. Moved above its first use. Same class as R-13's `serverListening` placement: a value read
by early code has to be declared early.

**The R-13 harness comment was wrong, and this round exercised it.** It claimed `COOKIE_SECURE=false`
handled the production Secure-cookie problem. It does not — `secure: isProd || …` short-circuits, and
express-session issues **no cookie at all** over plain HTTP. Measured here: sign-in returns 200 with zero
`Set-Cookie` headers and every capability row reports 401, which is not a gate result. R-13 never needed a
session, so the claim was never exercised. This harness runs in development with the reason written into
it; deployed, nginx terminates TLS so the live server is unaffected.

---

## `POST /portal/prepare` — the password is removed, not applied

`generateTempPassword()` produced a value embedded in the draft and returned to the caller, and **nothing
ever applied it** to the `res.users` record. The credential did not work.

The brief offered both repairs. **Applying it was rejected**: it would turn a route that creates an
unusable login into one that mints a **working** credential — a real expansion of what the endpoint can
do, decided as a side effect of a security round. Removing the false credential closes the defect without
enlarging the route. Provisioning is now also audited, recording the outcome, because `created_no_group`
and `create_failed` are different facts about a permanent identity.

---

## Stated as limits

- **Three marker rows are read, not measured** — they grep the source, because storing an activity needs a
  live Odoo message. Labelled as such in the output.
- **The harness runs in development**, for the reason above. The gates are `NODE_ENV`-independent code
  paths, but that is an argument; what is measured is measured in development.
- The `PUT /email-config` matcher living in a GET-only scoping list was **not** swept for other mutating
  routes hiding behind the same list. R-1 asked for that check and it is not done.
