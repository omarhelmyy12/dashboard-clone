# t1/r7-round-trip — Builder report

**Base:** `t1/r6-record-roundtrip` (`247778b`, frozen as the audit record) · **Verdict on the base:**
**BLOCK** on three findings (`AUD-R6-F-1`, `F-2`, `F-3`), with charter §9 items 5 and 6 failing outright.

Audit: `docs/branches/t1-r6-audit.md` on `t1/r6-audit`.

Commits (this is `base..tip`, all of them, including the report commit itself — `AUD-R6-N-11`):

| commit | claims |
|---|---|
| `a856786` | `AUD-R6-F-2`, `F-14` |
| `02fe983` | `AUD-R6-F-1`, `F-13`, `N-2` |
| `9780d88` | `AUD-R6-F-3`, `F-15` |
| `ba685f6` | `AUD-R6-F-4`, `F-6`, `F-7`, `F-11`, `F-12`, `N-6` |
| `9c00a4c` | `AUD-R6-F-5` |
| `da869fe` | `AUD-R6-F-8`, `N-8` |
| `3d3111a` | `AUD-R6-F-9` |
| `68bdc45` | `AUD-R6-F-10`, `N-7` |
| `556d371` | the harness, and the `AUD-R6-N-3` instrument repair |
| `39f25ac` | a correction to one of my own `[D]` tags |
| *this commit* | the branch document only |

---

## 1. The one thing that is different this round

The audit's own summary of the habit was: *"this codebase closes a class by narrowing the expression
that defines it rather than by removing the transform."* Six of its findings were named as faces of that
one habit. So the test applied to every fix here was not "does the finding's payload survive" but **"is
the transform gone, or is the boundary just somewhere else"**:

- `F-1` — the stripper is **deleted**, not narrowed a third time. What replaces it is a rule about
  producers, not a better pattern.
- `F-2` — the lossy normaliser is **removed from the comparison**, not applied more symmetrically.
- `F-9` — the allowlist's **default is inverted**, not lengthened. A list of length 3 was the same defect
  as a list of length 1.
- `F-8` — the bound is **derived** from the ingress it must exceed, not raised to a larger literal.
- `F-5` — the rescue is sized to the **repertoire**, and every member it still removes that is not in the
  denial's stated class is enumerated and accepted by name.
- `F-11`, `N-6` — a record the filter cannot **read** is one it **withholds**, rather than one it
  measures with a cleverer predicate.

The second habit the audit named — *"routing is not recording, and enumerating is not defaulting"* — is
`F-3`, `F-10` and `N-7`: the obligation moved from a helper onto the **write of the store**, and two
routes that composed a record after their own write now read first.

---

## 2. Per finding: what the defect actually was, and the invariant now in force

### `AUD-R6-F-1` — BLOCK — the round trip *(commit `02fe983`)*

**What it actually was.** Not "the regex is too broad". The defect is that a read-time transform existed
**at all** over a field this application stores as plain text. Narrowing `<`+anything to `<`+ASCII-letter
moved the boundary and left the shape: an author who types `net <gross, and tax >VAT` still lost 17 of 85
code points on an ordinary Save, and the record read back as a complete, shorter sentence.

**Invariant now in force.** *A field's encoding is a fact about its producer, not about its shape.* There
is one declaration of which fields this application writes — `RECORD_PROSE_FIELDS`, which the write path
already kept — and a read of a field in it applies **no** markup transform, because the write adds no
markup and there is nothing to invert. A read of a value some other producer writes as HTML, **and only
where that producer says so** (Graph's `body.contentType`, `res.partner.comment` which no route here
writes), goes through `htmlToPlainText`. There is no third case and no shape test left in the file.

### `AUD-R6-F-2` — BLOCK — the change-detection predicate *(commit `a856786`)*

**What it actually was.** "One normaliser on both sides" was the stated invariant and it is the wrong
one. The requirement is **injectivity over the values being compared**. A lossy normaliser on both
operands turned a real edit into a silent no-op: the record was rewritten and no journal entry was
written at all.

**Invariant now in force.** The predicate that decides whether a mutation is **recorded** is evaluated on
the values actually written to and read from the store. `storedNext` is composed the way `executeOdoo`
composes it and compared against the raw prior `description` — final stored bytes against current stored
bytes, which answers exactly one question and cannot erase anything from it.

### `AUD-R6-F-3` — BLOCK — the approval store *(commit `9780d88`)*

**What it actually was.** Not a missing call. The obligation to record was attached to a **helper**, and
one mutator did not go through it — `recordTaskApproval`'s replace-on-resubmit, with a bare `filter`, in
the same file as a comment asserting that clearing without a ledger entry had become inexpressible.

**Invariant now in force.** Every mutation of the approval store — create, **replace** and clear alike —
passes through `mutateTaskApprovals()`, which reads the prior row, composes the record from it, makes the
record **durable**, and only then writes. A replace states the baseline it overwrote in the same
operation that overwrites it, and carries `facts.clearedApproval.replacedBy` so an overwrite is
distinguishable from an ending. Stated as something a reader can check —
`grep -nE '^\s*(let )?taskApprovals = '` returns three lines, of which one is request-reachable — rather
than as an impossibility, because an impossibility sentence over this exact helper is what the last round
shipped and the audit falsified.

### `AUD-R6-F-4` — the roster gate *(commit `ba685f6`)* — charter §9 item 5

**What it actually was.** Not a missing null check. `searchReadOdoo` intersects the requested fields
against `fields_get` and **silently drops** what is missing, so a `res.partner` metadata read that
*succeeds* without a `name` key narrowed the query to `["id"]`, every roster row came back nameless, and
the empty Set disarmed the filter with no error logged anywhere.

**Invariant now in force.** "Empty" is a failure value. Three failures are separated from the one benign
case and each is **raised**: metadata that cannot carry a name (asserted before the query, not filtered
after it), a row that came back without one (named-row count against row count), and a roster longer than
its bound (queried at `limit + 1`, because a limit that can cut the needle set silently is the same defect
with a later trigger). Only "the firm genuinely has no client companies" reaches the caller as an empty
set, where withholding nothing is correct.

### `AUD-R6-F-5` — the Unicode rescue *(commit `9c00a4c`)*

**What it actually was.** The inversion was right. The **permitted** list was sized to the emoji and the
Persian word in front of its author, so 155 code points that were not in the denial's stated class were
destroyed at rest — including the Egyptian pound and piastre marks, on the records of an Egyptian firm.

**Invariant now in force.** The rescue is derived from the repertoire the application's own jurisdiction
requires, and a member is absent only when its absence has been shown not to destroy content. Thirteen
prepended-concatenation marks are rescued as a **class**. The subdivision-flag sequence is rescued **by
context**, because its members cannot be rescued as members without opening a hidden-text channel. Every
remaining denial outside the stated class is enumerated in the comment and accepted on its own terms.

### `AUD-R6-F-6`, `F-7`, `F-11`, `F-12`, `N-6` — the audit-log filter *(commit `ba685f6`)*

- **F-6** — no redaction decision may be influenced by a token the record's author did not author. The
  four system-authored values the audit measured are dropped from the haystack by **identity**, so
  `Task Force Ltd` still matches a message naming it while a client called `Task` no longer matches every
  approval entry.
- **F-11 / N-6** — a leaf the ledger truncated holds only a prefix of a long name, and a subtree past the
  walk's depth bound was never a leaf. Both resolved to **return**; both now resolve to **withhold**,
  counted under their own reason. Prefix matching was rejected deliberately: it has to pick a length, and
  a wrong one either leaks or locks out.
- **F-12** — the difference is now taken on **ids**, not on a many2one display name against
  `res.partner.name`. The three surviving name comparisons pass both sides through `containmentKey`.
- **F-7** — the disclosure is emitted on **every** exit path including the total one, and it is
  **rendered**: `src/App.jsx` reads it and `SettingsView` states the count and the reason. A count no
  consumer renders satisfies the letter of a disclosure requirement and none of its purpose.

### `AUD-R6-F-8`, `N-8` — bounds *(commit `da869fe`)*

`NOTIFICATION_MESSAGE_MAX` is now `NOTIFICATION_FIXED_MAX + 2 * NOTIFICATION_NAME_MAX + FREE_NOTE_MAX`,
and the relation is made **true** rather than asserted: every Odoo-resolved name composed into a
notification passes through `notifName()`. `N-8`'s caller-side `slice(0, 90)` is now `boundCodePoints`,
because neutralising at a sink does not make the sink safe if its callers pre-truncate.

### `AUD-R6-F-9` — the record sinks *(commit `3d3111a`)*

**Invariant now in force.** Every **string** in the vals of a create or a write is text on its way into a
permanent record and is neutralised; the prose fields additionally get the chatter shaping. The default
for an unlisted model or field is **neutralise**. `OPAQUE_RECORD_FIELDS` exempts base64 payloads and
credentials from the *length* bound only — an exemption from a safe default, which fails as a loud
truncation rather than as a silent gap. `accounts.json` and the invite email are added as sinks;
`sendInviteEmail` escapes at **that** boundary, which is not a return of the storage escape `AUD-R4-B-2`
removed. The four-item list is replaced by the **definition** that produces it, followed by the six that
satisfy it today and the four that do not, by name.

### `AUD-R6-F-10`, `N-7`, `F-15` — records composed before the write

`POST /milestones/:id/close` reads first and records `{wasReached, reachedDate}` or
`priorStateUnknown: true`. `PUT /accounts/:id` emits one `security` entry naming each authority field
that changed **with both its prior and its new value**. `clearTaskApproval`'s record is made durable
before the destruction is, and if the ledger write fails the store is left untouched and the caller is
told — `saveAuditLog` now reports its outcome instead of swallowing it.

### `AUD-R6-F-13`, `N-2`, `N-3`

`htmlToPlainText` removes what an HTML parser treats as markup — doctypes, PIs, CDATA, conditional
comments, and the content of `<script>`/`<style>` — on the paths whose producer declares HTML. It is one
function with the replacement policy as a **parameter**; `stripMarkup`, the helper with zero callers, is
deleted. `N-3` is repaired in both halves — see §4.

---

## 3. Proof

`docs/t1-r7-round-trip-matrix.mjs` — **95 assertions**, on recorded `crm.lead` / `mail.message` /
`project.milestone` / `ir.attachment` write args captured at a loopback mock, the on-disk
`audit-log.json` and `task-approvals.json`, the decoded response body, and a differential sweep over
U+0000–U+10FFFF run against **each commit's own blob**. Never on a status code.

**Per-item non-vacuity, against each fix's own immediate parent in a worktree** — not against the branch
base, which is the substitution that overstated the previous round:

| commit | claims | result | failing | of which tagged `[D]` | preconditions failing |
|---|---|---|---|---|---|
| `247778b` | base | 60/95 | 35 | 29 | **0** |
| `a856786` | F-2, F-14 | 65/95 | 30 | 25 | 0 |
| `02fe983` | F-1, F-13, N-2 | 75/95 | 20 | 19 | 0 |
| `9780d88` | F-3, F-15 | 78/95 | 17 | 16 | 0 |
| `ba685f6` | F-4, F-6, F-7, F-11, F-12, N-6 | 88/95 | 7 | 7 | 0 |
| `9c00a4c` | F-5 | 90/95 | 5 | 5 | 0 |
| `da869fe` | F-8, N-8 | 91/95 | 4 | 4 | 0 |
| `3d3111a` | F-9 | 93/95 | 2 | 2 | 0 |
| `68bdc45` | F-10, N-7 | **95/95** | 0 | 0 | 0 |

**Every one of the eight implementation commits changes the failure set.** The audit's most useful number
last round was that two of five carried zero discrimination; that is not true of any commit here.

**The discriminating count, stated separately because an aggregate overstates it.** 29 of the 95 are
tagged `[D]` and each is annotated with the parent it must fail at; all 29 do. **66 are preconditions and
over-refusal controls** — correct practice, and not evidence of a fix. Six further rows also fail at the
base without being counted among the 29, because they are corollaries of a tagged row (write #1 against
write #2, the refusal naming its own limit, the withholding reason) rather than independent evidence.

**All 31 precondition rows pass at every commit in the stack**, so no probe passed on a 404, a
nonexistent id, or a rate-limited 401.

**Both directions.** Every destruction row is paired with a control that must survive and every
withholding row with one that must be returned: `margin < 5% only` and the r5 payload round-trip
unchanged; ZWNJ and ZWJ survive; a real foreign client name in prose is still withheld (the armed
control, so the F-6 fix cannot be explained by a disarmed filter); a first submission still writes one
plain entry with no facts; the piastre mark survives the filename neutraliser that removes the U+202E
beside it.

**Sweep sizes, because a both-directions claim states the size of the set it holds over (`AUD-R6-F-16`).**
All 12 `Bidi_Control` members denied; all 64 non-newline `Cc` code points denied; all 13
prepended-concatenation marks survive; the 9 named out-of-class format controls still denied; **0**
non-idempotent inputs over the entire code space.

**Regression, all at the tip, all exit 0:** t1-audit-remediation 130/130 · t1-portal-read-enforcement
132/132 · t1-portal-write 27/27 · t1-provisioning 26/26 · task-status 14/14 · t1-portal-scope 18/18 ·
p4-grid-access 15/15 · t1-migration-gate 8/8 · t1-normalizer-partnerid 11/11 · t1-phase-model 17/17 ·
t1-portal-categories 17/17 · t1-portal-phase-read 16/16 · t1-portal-requirement-filter 11/11 ·
**t1-r1-attachment-delete 126/126** (the previous round's own matrix, with the repaired constant).
Four suites SKIP with exit 64 — fixtures absent, `AUD-R1-F-12`, unmeasured for a seventh round — and **no
count of theirs is cited anywhere in this document**. `npm run build` clean, vite 6.4.2.

---

## 4. What I got wrong along the way

Worth more than the fix list, and every one of these produced a **reassuring** result first.

1. **Three client rows measured nothing.** The seed omitted `stagePhases`, so the phase model could not
   resolve "Data Collection", `callerMayAccessTask` failed closed, and every client probe 403'd **before**
   reaching the surface under test. The three F-1 chatter rows read as "no data" — which is byte-shaped
   exactly like the destruction defect they exist to measure. Caught only because the precondition row
   asserted the post had reached `mail.message`.
2. **A probe that asserted the defect.** The F-6 `Task` fixture reused a message containing the word
   "task", so the row was measuring the **prose** axis, which this branch does not close. It failed for
   the right reason against the wrong claim. Rewritten **stricter**: each needle now occurs only as a
   value this server authored, and every row asserts that the prose does not contain it.
3. **A row that could not discriminate.** The F-10 wire-order assertion matched any `project.milestone`
   read, catching `rejectUnlessMayEditMilestone`'s own scope read, which precedes the write at both
   commits. It read "read precedes write" at the parent too. Now scoped to the read that asks for
   `reached_date`.
4. **A `[D]` tag claiming a failure the row does not produce.** The F-7 disclosure-presence row was tagged
   discriminating on both arms; on the degraded arm the parent emits the key anyway, from the disarmed
   filter reporting 0. Untagged on that arm and relabelled — corrected in its own commit (`39f25ac`)
   rather than quietly.
5. **A transcribed count of my own.** The Cc sweep expected "95 non-newline C0+C1 controls". The correct
   figure is 64. It is now derived from `\p{Cc}` at run time — the same discipline `AUD-R6-N-3` demands of
   the code under test, which I had failed to apply to my own instrument in the same file where I was
   fixing it.
6. **Repairing `BIDI_CONTROLS` did not arm the rows.** The constant was wrong, and fixing it changed
   nothing, because all three injection payloads drove **one** member. An assertion "none of set S
   appears" ranges over S only if the input carried S. Both halves are now fixed, and the proof it
   discriminates is measured: at `c597163` the suite goes 115/126 → **109/126** with five of the six bidi
   rows failing — rows that previously could not fail at all.
7. **Two tooling traps, both named in the charter, both hit anyway.** A Python heredoc aborted mid-run on
   a stdout encoding error; it had not reached its write, and the file was verified unchanged before
   continuing. And I wrote raw bidi characters into a scratch regex literal, which made git report the
   file as binary — rewritten with code-point predicates.

---

## 5. What is NOT closed

Derived from the complement of what the assertions cover, not composed from recollection.

**Named class members left open.**

- **`AUD-R6-F-6`, the PROSE axis.** Closed: the four system-authored **values**, measured. **Open:** the
  fixed prose of the 33 `appendAudit` message templates, and substring matching with no minimum needle
  length. The predicate over `entry.message` is byte-identical to the parent's, so the audit's `Reopen`,
  `Recurrence`, `Ta` and `e` results still hold by construction — but **I did not re-measure those four
  needles**, and I am not citing a number for them. The structured fix — a client field on the entry,
  matched by identity — remains the end state and is **not** done. What is new is that the loss is now
  counted, reasoned and **rendered**.
- **`AUD-R6-F-9`, four sinks named and left.** `named-templates.json`, `service-templates.json` and
  `project-managers.json` persist operator-editable text unneutralised, and the `emailDraft` composed for
  the Outlook path is transmitted text this application assembles. Named in the sink block in-tree.
- **`AUD-R6-N-7`, the rest of the "18".** Closed: `PUT /accounts/:id` and the milestone close. **Open and
  untested:** service-template phase declarations, engagement `managerId`, task assignee sets, project
  owner, partner archive. I neither confirm nor refute the count 18.
- **`AUD-R6-F-15`, the other 32 `appendAudit` call sites.** The record-before-destruction ordering is
  fixed **only** inside the approval mutator. Every other `appendAudit` caller still persists its effect
  first and swallows the ledger's failure. `saveAuditLog` now reports, so the mechanism exists; 32 callers
  do not use it.
- **`AUD-R6-F-5`, 142 of the 155.** Rescued: 13 by member plus the flag sequence by context. The other
  142 remain denied. Each is enumerated and accepted in the comment, but "accepted by me" is not "accepted
  by the operator" — if Egyptian hieroglyph, musical or shorthand text is ever a record here, that line is
  the one to revisit.
- **`AUD-R6-F-12`'s trigger is still inferred, not observed.** The Odoo `display_name` behaviour is
  modelled in the mock. The id-based difference makes the trigger irrelevant to the audit-log path, but
  the three name comparisons that remain are still name comparisons.

**Not covered by an automated assertion, and I will not let the pass count imply otherwise.**

- **The invite email.** `sendInviteEmail` escaping is **not** driven — the matrix starts no SMTP capture.
  Verified by inspection of the composed template only. This gates provisioning and it is the weakest
  evidence on the branch.
- **`PUT /accounts/:id`'s new ledger entry** has no assertion. The route is not driven by this matrix.
- **`Content-Disposition`** is verified by a probe that extracts the function from the blob and is proven
  able to fail, but the header is **not** driven through the download route, so I have not shown what
  Node's `setHeader` does with it end to end.
- **The `withheld` rendering** is verified by reading the JSX, not by rendering it. `npm run build` is
  clean; nothing executed the component.
- **`F-13`** is verified as a pure transform, not through the Graph route, which cannot be driven without
  a tenant.
- **25 of the 26 `pushNotification` call sites** against the derived bound. Driven: one — the send-back
  path, which is the one the finding measured. The other 25 rest on `notifName()` being applied at every
  variable interpolation, which I checked by inspection at all 13 sites that have one. That is
  inspection, not measurement.
- **The four fixture-less suites** SKIP at every commit. Unmeasured at both ends, for a seventh round.
- **`docs/live-readcheck.mjs` was not executed**, and no live or demo host was contacted at any point.
  The credential half of `AUD-R5-B-6` and `AUD-R4-F-4`/`F-5` are untouched and unverified by me.
- **The Odoo-sanitisation assumption** at the top of the sink block still stands unverified and is now
  more load-bearing, not less: `F-1` removed the read-time stripper, so markup Odoo stores is markup this
  application renders literally. It remains an operator check.

**A product consequence, stated rather than smuggled.** `crm.lead.description` and `mail.message.body` are
html fields in Odoo. A record authored in **Odoo's own UI** now displays with its tags intact instead of
with the text between them deleted. Odoo exposes no per-record encoding flag, so there is no producer
signal to key on, and the choice is between rendering someone else's tags literally and deleting our own
authors' sentences. React renders these into text nodes — no `dangerouslySetInnerHTML` or `v-html`
anywhere in `src/`, and the server emits no `text/html` response — so this is a display artefact and never
execution. **If the operator wants Odoo-authored HTML rendered as text, the fix is a producer flag at the
boundary that knows, not a stripper at the reader.** I did not make that call; I closed the finding and
logged the question.

**This branch has not been audited.** It was written by the same hand that wrote the code the prior audit
blocked, for the fifth consecutive round. `main` is untouched.
