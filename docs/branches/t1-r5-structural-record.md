# t1/r5-structural-record — Builder report

**Base:** `t1/r4-delta-remediation` (`16d3782`, frozen as the audit record) · **Verdict on the base:**
**BLOCK** on five findings · **This branch:** the five blockers (`c3c3a12`) **and the fail-open**
(`d3e483d`), fixed structurally.

Audit: `docs/branches/t1-r4-delta-audit.md` on `t1/r4-delta-audit` (`c4c1cdb`).

---

## 1. The one thing worth reading

The five findings are **one defect wearing five faces**, and the audit named it precisely: the permanent
record is guarded by **hand-maintained enumerations**.

- I enumerated *verbs* (`message_post`) and called it the class. The class is the **field**.
- The audit-log containment filter enumerated *fields* (`message`, `actor`). I then added a third.
- The obligation to record a destruction was attached to a *route*. Six other routes destroyed the same
  thing silently.
- The credential guard enumerated one *representation* of the secret. The program re-encodes it.

Every one of those is the same shape: a list a human maintains, next to a thing that grows. This pass
moves each guard onto the thing it is actually about, so growth is covered by default rather than by
somebody remembering.

**This is the second time I shipped a "the class is closed" comment over an open class.** The first was
R-3b; the second was `postKwargs`. That is the reason the fix here is structural rather than another
member added to another list.

---

## 2. The five, and what each became

| finding | what it actually was | the structural change |
|---|---|---|
| **B-1** | I put the chatter neutraliser in `postKwargs()` and wrote *"a route CANNOT be written that forgets"*. Two already had: `PATCH`/`DELETE /activities/:msgId` write a permanent chatter body via `mail.message.write`. | The guard moved into `executeOdoo()` and keys on the **field**. **Qualified on `t1/r6-record-roundtrip` (AUD-R5-B-1):** it tested the literal key `"body"` and nothing else, so `crm.lead.description` — written verbatim from a request body — never reached it. A guard keyed on one field name is an enumeration of length one. It is now a per-model field map, which is still an enumeration: a new *field* must be added to it. "A new route inherits it" is true; "a new field" is not. |
| **B-2** | My escaping **corrupted the clients' own words**. `R&D` shown as `R&amp;D` in their own portal, permanently; `&amp;` double-escaped in a *single* pass; `🧑‍💻` split into `🧑 💻` because ZWJ is `\p{Cf}`. | Escaping happens at **rendering**. The neutraliser is defined by what it **permits**: reordering controls and control characters denied; ZWJ, ZWNJ, `&`, `<`, `>` are content. Both sinks are **idempotent**. |
| **B-3** | The containment filter read two fields by name; my `facts` field was a third, carrying a client-supplied string past it. | The filter serialises the **whole entry**. A field added later is covered by default. Key names are scanned too, which can only over-withhold — the safe direction. |
| **B-4** | Seven call sites cleared a `taskApprovals` row; **one** recorded what it destroyed. And the `facts` field I added to defeat truncation was **rendered by nothing**. | All seven go through `clearTaskApproval()`, which returns the structured facts — the obligation attaches to the **destruction**, not the route. Three completion paths that wrote nothing now write an entry. `submittedBy` is bounded at ingress and placed **after** the attested facts. The facts are now **rendered**, with the self-declared submitter marked. |
| **B-5** | Three "layers" were one defect: substring filters over a value the program re-encodes. `JSON.stringify` turns `Koz"man` into `Koz\"man`, which does not contain `Koz"man`, so all three missed together. | Network-derived text is **allowlisted** to a printable subset before display, so no output filter has to be complete. The redactor additionally covers JSON, URI and base64 forms. |

**On B-2, what I got wrong is worth stating plainly.** The premise — *Odoo renders HTML and is a consumer
we do not control* — was correct. The conclusion was not: **this application is also a consumer**, and it
does not decode. "A consumer we do not control" is a reason to encode *for that consumer at its own
boundary*; it is never a licence to corrupt the consumers we do control.

**One thing I did not verify and am not claiming.** Removing the escape leaves markup in the body Odoo
stores, on the expectation that Odoo sanitises its own `mail.message.body` on render. That is **not
verified** — no live host is contacted by this codebase's tests. It is logged as an operator check, not
asserted as fact. What *is* verified is that no surface this application renders is affected.

---

## 3. Proof

`docs/t1-r1-attachment-delete-matrix.mjs`, **78 → 91** assertions, on recorded mutations and the on-disk
ledger.

| run | result |
|---|---|
| this branch | **91/91** |
| parent `16d3782` | **84/91** — 5 failures are the text corruption, 2 are the second door |

Preconditions **pass at the parent**, including *"it went through the SECOND door, not postKwargs"* — so
the probe exercised the bypass rather than passing on a 404.

Unit-level, on the corruption cases the audit measured:

```
"R&D costs, VAT < 5%"          -> unchanged   idempotent
"Client wrote &amp; literally" -> unchanged   idempotent   (no double-escape)
"🧑‍💻 team"                     -> unchanged   idempotent   (ZWJ preserved)
"bidi<U+202E>reversed"         -> "bidireversed"           (reordering control removed)
```

Credential, across character sets, on the echo path — parent vs this branch:

```
PLAINKEY123456      parent: redacted     tip: redacted
Koz"man2026xyz      parent: PRINTED      tip: redacted
Kozman\2026winter   parent: PRINTED      tip: redacted
p@ss:w/rd+2026=     parent: redacted     tip: redacted
```

**Three assertions were rewritten because they asserted the defect** — they required chatter bodies to
carry no angle brackets, i.e. they encoded the escaping that corrupts client text. Their replacements
assert what survives (no reordering controls, no control characters) *plus* what was missing: a client's
ampersands and angle brackets come back verbatim. **One of my own new assertions was wrong the other
way** — I copied the ledger's single-line rule onto the chatter sink, where newlines are deliberately
preserved. Corrected to drive NUL and NEL while requiring the newline to survive.

Regression: t1-audit-remediation 130/130 · t1-portal-read-enforcement 132/132 · t1-portal-write 27/27 ·
t1-phase-model 17/17 · t1-portal-categories 17/17 · t1-portal-phase-read 16/16 · t1-portal-scope 18/18 ·
t1-provisioning 26/26 · p4-grid 15/15 · task-status 14/14 · t1-normalizer-partnerid 11/11 ·
t1-portal-requirement-filter 11/11 · t1-migration-gate 8/8. Four suites **SKIP** (fixtures absent,
AUD-R1-F-12) and are not counted as evidence. Build clean.

---

## 4. What is NOT done

- **This branch has not been audited.** Five BLOCKs were fixed by the hand that wrote the code they
  blocked. That is the third round of exactly that situation, and it needs a delta audit before merge.
- **Eleven follow-ups from the r4 audit remain open** — **F-1**, **F-3**, **F-9**, **F-10**, **F-11**,
  and **F-12** (the merge index still names the BLOCKed `5ee1665` as the mergeable tip) among them.
  **F-8 is now CLOSED** (`d3e483d`) — see §5.
- **AUD-R4-F-4 / F-5**, both named in the probe header rather than fixed: the credential still leaves the
  process on the wire to whatever `ODOO_URL` names, including via a server-controlled redirect or
  `http_proxy`; and `server/index.js` carries the same credential in the same axios body with **no**
  last-resort handler at all. F-5 is the larger of the two — it is the actual server, not a diagnostic.
- **R-2 / `AUD-T1-09`** still not started; gates go-live, not the merge.
- **The Odoo-sanitisation assumption** in B-2 above, which an operator must confirm.
- `main` is untouched at `5dc0815`. Nothing from this workstream is merged.


---

## 5. F-8, the fail-open (`d3e483d`)

Rated a follow-up by the audit. Taken in this branch anyway, because it is a fail-open on the exact
route R-1 blocked the merge to protect, and because it is the **same invariant broken a third time**: a
comparison is not a gate unless the failure of its inputs lands on the deny side.

`String(task?.state ?? "")` collapses three distinct failures into `""` — the row absent, the `state`
field absent, and `state: false` — and `""` is not in a deny list. All three **archived the document and
returned 200**. Only a *thrown* read denied, and the comment above the catch asserted the property
generally. One of four modes worked; the comment claimed four.

Inverted to the audit's invariant: the deny set is the **complement of an allow-list** of states
positively established as open. Everything else denies by construction.

**The risk in doing this was a lockout**, which is the direction this codebase fails in — so the
allow-list is not merely the one state the code happened to mention. All four live members of Odoo's
`project.task.state` selection are allowed, plus the `0N_` convention, so a state Odoo adds later cannot
silently become a refusal.

**Why it survived two audits:** the harness could only produce the failure mode that already denied. It
now drives all four independently, scoped to reads asking for `state` so the injection cannot trip an
earlier gate and mask the one under test.

| run | result |
|---|---|
| this branch | **108/108** |
| parent `16d3782` | **92/108** |

At the parent, all three modes return 200 **and `archiveWrites() === 1`** — the document really was
archived, which is the recorded effect rather than the status code. The four over-refusal controls pass
at **both** commits.
