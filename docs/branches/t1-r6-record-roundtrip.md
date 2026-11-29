# t1/r6-record-roundtrip — Builder report

**Base:** `t1/r5-structural-record` (`c597163`, frozen as the audit record) · **Verdict on the base:**
**BLOCK** on six findings · **This branch:** all six, plus a record writer nobody had counted.

Audit: `docs/branches/t1-r5-audit.md` on `t1/r5-audit` (`bee89da`).

Commits: `2abb71a` (B-2) · `3da04a7` (B-1) · `3eaaeb7` (B-3/B-4) · `c66649d` (B-5) · `0c09241`
(B-6 + the fourth sink) · `43207bd` (tests).

---

## 1. What was different this round

Three consecutive rounds were BLOCKed for the same reason: a class declared closed one member short.
So before writing any code I ran **seven read-only enumerators** — one per blocker, plus one whose only
job was to find what the other six missed. They named ~120 class members with file:line at execution,
each classified COVERED / NOT-COVERED / STRUCTURALLY-ABSENT.

That is the only reason this report can distinguish what I closed from what I did not, and it found two
things the audit itself had not:

- **B-1 is destruction at rest, not display corruption.** Three read paths feed an editable field that
  is `PATCH`ed back to Odoo. Opening the Edit-Lead modal and clicking Save permanently deleted the
  `<`…`>` span from `crm.lead.description`, whether or not the user touched the field.
- **`pushNotification()` is a fourth record writer** — 25 call sites, a rendered surface, no character
  class and no bound. No finding named it; the completeness critic did.

---

## 2. The six, and the invariant each now satisfies

| # | The defect | The invariant now in force |
|---|---|---|
| **B-2** | The denied side was hand-enumerated as two ranges, missing 3 of Unicode's 12 `Bidi_Control` members and 31 C1 controls — both sinks came out **weaker than the version they replaced**. | Deny the Unicode **property**; the rescue is the hand-maintained list. `RECORD_DENIED` = `\p{Cc}\p{Cf}\p{Zl}\p{Zp}`; the rescue is two members, ZWNJ and ZWJ, each with its case stated. A character Unicode adds tomorrow is denied on the day it is added. |
| **B-1** | `/<[^>]*>/g` over text we store as **plain** deleted everything between a client's `<` and their next `>`, across newlines — then three paths wrote the deletion back. | A stored record and its rendering surface are **one round trip**. One tag-shaped stripper (`<` or `</` + an ASCII letter, or a comment). The soft delete swaps a marker **prefix** instead of rebuilding the body from a lossy copy of itself. The change-detection predicate normalises **both** sides. |
| **B-3** | The filter compared a **raw** client name against `JSON.stringify(entry)`; JSON escapes, so `Beta "Industries" Ltd` never matched its own record and leaked. | Needle and haystack from **one** encoding — `containmentKey()` on both sides. |
| **B-4** | The same serialisation put the **schema** in the haystack, so a client named `Task` or `System` matched every entry's key names and emptied a staff member's whole feed. | Scan the record's **data**, never its schema — `stringLeaves()` walks values to any depth, keys never. Withholding is now **visible**: the response carries a `withheld` count, so an empty feed is distinguishable from a redacted one. |
| **B-5** | `clearTaskApproval` **returned** the facts; two of six call sites discarded them. Returning a record moves the forgetting one line down. | The record is emitted **by** the destroying operation. `clearTaskApproval(req, taskId, category, message)` appends the entry itself — clearing without recording is no longer expressible. `message` may be a function of the facts, because the reopen line quotes what it destroyed. The sibling `POST /milestones/:id/reopen` now records the `reached_date` it removes. |
| **B-6** | Sentences asserting properties the code lacks, including one a prior finding had already falsified. | A comment may assert a structural property **only when the structure enforces it**. "Exactly two functions write a permanent record" is **deleted**, not annotated — a file carrying both a claim and its correction has been annotated. The replacement **lists** the four known sinks, says the count is not asserted complete, and names the one that is **not** covered. |

**On B-1 I did not decode entities**, deliberately. This path stores plain text, so decoding would
corrupt a literal `&amp;` an author typed. Residue: an Odoo-authored message containing an entity
displays it literally — a display artefact on content this application did not write, and not loss.

---

## 3. Proof

`docs/t1-r1-attachment-delete-matrix.mjs`, **108 → 126** assertions, on recorded mutations, the on-disk
ledger, and — for B-1 — **the response the client receives**, which is the finding's second invariant.

| run | result |
|---|---|
| this branch | **126/126** |
| parent `c597163` | **115/126** — 11 failures, every one a new assertion for a blocker |

Breakdown of the 11: B-1 (2), B-2 (3), B-5 (6). **All 15 preconditions pass at the parent**, so the
probes reached the code paths rather than passing on a 404 or a rate-limited 401.

Both directions, per canonical §1.6: ZWJ is asserted to **survive** as content, so the Unicode denial
cannot be tightened into a lockout without failing here.

Regression: t1-audit-remediation 130/130 · t1-portal-read-enforcement 132/132 · t1-portal-write 27/27 ·
t1-provisioning 26/26 · task-status 14/14 · t1-portal-scope 18/18 · and the rest. Four suites SKIP
(fixtures absent, AUD-R1-F-12). Build clean.

---

## 4. What is NOT closed — read this before merging

**Not covered by an automated assertion**, and I will not let the pass count imply otherwise:

- **B-3/B-4** were measured at **function level**, not on the wire. This harness has no fixture with a
  scoped non-firm-wide account and a foreign client roster. The measurements are real (a name with a
  quote, backslash or tab is now withheld; clients named System/Approval/Message are kept; a foreign
  name nested in `facts` is still withheld) but a function-level measurement is not a wire measurement.
- **B-6** is sentences, which have no execution.
- **`pushNotification`** neutralisation has no assertion — reaching it needs a notifications read route
  this harness does not drive.

**Named class members left open**, from the sweep, so silence is not read as coverage:

- **B-4 residue, measured and still true:** a client company named exactly `Task` still collides with an
  entry's `category` **value**. The key-name axis is closed; the controlled-vocabulary value axis is not.
  Visible via `withheld` rather than silent. The structured fix — a client field on the entry — remains
  the end state.
- **18 further destructions of authority inputs** outside B-5's boundary: role capability sets, account
  `roleKey`/`clientId`, service-template phase declarations, engagement `managerId`, task assignee sets,
  project owner, partner archive. Each needs its own decision about what its record should say.
- **30 further false or conditional sentences** from B-6's class, seven of them in commit messages on
  frozen commits which cannot be rewritten without a rebase the working rules forbid. They are
  contradicted here rather than edited.
- **`AUD-R4-F-4` / `F-5`, untouched and the larger of the two:** `server/index.js` sends the Odoo
  credential in the same axios body as the probe did, with **no** last-resort handler; `finalhandler`
  puts `err.stack` in the **response body**; 106 `console.*` sites print `error.message`, into which
  Odoo's own error text already flows. This is the real server, not a diagnostic.
- **The Odoo-sanitisation assumption** from the previous round still stands unverified, and removing the
  escape has now made it load-bearing. It is an operator check.

**This branch has not been audited.** Six blockers were fixed by the same hand that wrote the code they
blocked, for the fourth consecutive round. `main` is untouched at `5dc0815`.
