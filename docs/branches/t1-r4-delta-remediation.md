# t1/r4-delta-remediation — Builder report

**Base:** `t1/r1-attachment-delete` (`5ee1665`, frozen as the audit record) · **Verdict on the base:**
**BLOCK** from the independent delta audit · **This branch:** the four blocking findings, plus four
follow-ups that live in the same code and would otherwise need a second pass over the same lines.

Commits: `18357c3` (B-4) · `a7bd9c8` (B-1, B-2, B-3, F-9, F-10, F-11, F-12).

The audit that produced these is `docs/branches/t1-r1-delta-audit.md`, on branch `t1/r1-delta-audit`
(`bf05a94`, committed but **unpushed** — see §5).

---

## 1. The one I most need to own

**AUD-R1-B-4 — the live probe printed the Odoo API key to stderr on any transport failure.**

I committed `docs/live-readcheck.mjs` one commit earlier, with a header asserting *"the secret is never
typed here and never printed"*, and told the operator it was verified secret-free. What I actually checked
was that it contained no **hardcoded** credential. That is a different property, and the weaker one.

`axios` attaches the serialized request body to every error it throws (`err.config.data`); the
`authenticate` call carries the credential in that body; `raw()` had no `try/catch` and is awaited at top
level, so Node's default unhandled-rejection handler dumped the whole object. A second path: Odoo echoes
the failing call back inside `error.data`, so the key came *back* from the server and printed again.

Reproduced with a sentinel key against a dead loopback port before fixing, and the header claim is
corrected **in place** rather than deleted, so the false assertion stays legible.

The lesson worth keeping: **a claim about what a program never does belongs in a guard, not a comment.**
It is now enforced three ways — `raw()` constructs its own error messages and drops the axios error, both
process handlers scrub, and a write hook on stdout/stderr aborts with exit 3 rather than emit a line
containing the credential.

---

## 2. The three code findings

| finding | what it actually was | the invariant now in force |
|---|---|---|
| **B-2** | R-3b neutralised caller text at two **routes**, then declared the class closed — in a commit message that itself named per-route application as the pattern that keeps producing the next finding. Five more members existed; the attachment `fileName` reached **both** permanent records raw, putting a newline and a U+202E bidi override inside the ledger record of a destructive act. | Every string a caller can influence is neutralised **at the sink**. ~~Exactly two functions write a permanent record — `appendAudit()` and `postKwargs()` — and both now neutralise their own input, so a route cannot be written that forgets.~~ **FALSE, corrected on `t1/r6-record-roundtrip`:** `postKwargs` was not the only door to a chatter body (`mail.message.write` bypassed it — AUD-R4-B-1), and `pushNotification()` was a fourth record writer nobody had counted (found by class sweep). The count was never checkable; the claim is withdrawn rather than restated with a bigger number. |
| **B-3** | A 700-character `reason` **evicted** the record of what a reopen destroyed: `sanitizeFreeNote` allowed 500 inside a message `appendAudit` truncates at 300, with `clearedNote` concatenated last. The line came out shaped exactly like *"there was no approval to clear"* while the approval had been cleared and the sign-off reversed. 200, no warning. | Structured audit facts never share a truncation budget with caller free text and are never positioned after it. Facts go first, in their own `facts` field with its own budget. A record whose destruction is controlled by its subject is not a record. |
| **B-1** | `taskRequirement()` discarded both arguments and returned a constant, so `requirementFromTaskName()` had zero call sites and `evidenceGateError()` one reachable arm. R-3a restored that call and called it *"requirement-aware"* in a comment, a commit message and a branch document. Worse: the restored string says *"Add a message"*, and `taskMessageCount` counts only 📝-tagged messages, which the chat box does not add. | An error naming a remedy must be derived from the predicate that will judge the retry, and performing that remedy through a surface the reader actually has must flip it. Corollary: code must not carry an apparatus that claims a distinction it cannot make. |

**Two sinks, deliberately different.** The ledger is **not** HTML-escaped — its consumer is a React text
child, and escaping at storage corrupts a legitimate note permanently and double-escapes on a second pass
(F-10) — but it **is** single-line by construction, because a record whose entries can contain the entry
separator can be forged by its own content. Chatter **is** escaped, because Odoo renders it as HTML and
that consumer is not ours, and it **keeps newlines**, because flattening a client's multi-line update
would be the over-tightening this codebase keeps producing.

**On B-1 I did not take the option that looked more thorough.** Wiring `requirementFromTaskName` back in
would make the three arms reachable and the apparatus honest — but it changes what counts as evidence on
live tasks, which is a product change, and a product change does not belong inside a fix. The apparatus is
removed instead. `REQ_DOC`/`REQ_MSG`/`REQ_EITHER` stay: they are live for template seeding, the task
badge, the estimate and PUT validation. They simply do not gate completion, and the code now says so
plainly, with a note on what to do if that should change.

---

## 3. Follow-ups closed in passing

Taken because they sit in the lines B-2 and B-3 already rewrote, and a second pass over the same code is
how the *first* of these findings was created.

- **F-9** — bounds are by **code point**. `String.slice()` cuts between the halves of a surrogate pair and
  puts a lone surrogate on the wire; an emoji in a filename was enough.
- **F-11** — the class flattened is now `\p{Cc}\p{Cf}\p{Zl}\p{Zp}`. The old `[\x00-\x1f\x7f]` was
  described in its own comment as *"control characters, including newlines"* and missed `U+0085`,
  `U+2028`, `U+2029` and **every bidi control** — the one that mattered.
- **F-10** — escaping removed from storage; see the two-sink note above.
- **F-12** — `rbac-stage1`, `rbac-stage2`, `crm-hotfix`, `project-managerid` **cannot run from a clean
  checkout**: their fixtures are absent from the repo and the default path points at a scratch directory
  on another person's machine. Pre-existing (ENOENT at `5ee1665` too). They now exit **64** with a
  `SKIPPED` banner naming what is missing, rather than an ENOENT stack trace that reads as a crash. Six
  branch documents cited their pass counts as regression evidence; each now carries a correction saying
  those runs never happened. **I did not reconstruct the fixtures** — one is named `prod-accounts.json`,
  and improvising a file with that name from any live source is exactly the wrong move.
  **RESOLVED in R-10:** rather than reconstruct the real files, R-10 committed a *synthetic* replacement
  of both fixtures under `docs/fixtures/` (invented projects/tasks; only the staff identities already
  present in the harness source) and repointed the suites' default there. All four now run from a clean
  clone with no environment set — rbac-stage1 110/110, rbac-stage2 78/78, crm-hotfix 132/132,
  project-managerid 26/26 (Node v24.11.1). The real `prod-accounts.json` held live logins and was
  deliberately **not** committed. See `docs/fixtures/README.md`.
- **Class member (e)**, flagged unassessed by the audit — `buildActivityBody` now breaks a `[[KZACT`
  marker in caller text, so an injected token cannot forge the classification `parseActMeta` reads back.
  Closed by construction rather than by assessing it.

---

## 4. Proof

`docs/t1-r1-attachment-delete-matrix.mjs`, **55 → 78** assertions, every one on a recorded mutation or the
on-disk ledger, never on a status code.

| run | result |
|---|---|
| this branch | **78/78** |
| parent `5ee1665` | **66/78** — the 12 failures are exactly the new assertions |

Every **precondition** passes at the parent — upload accepted, delete accepted, reopen succeeded, approval
row genuinely cleared — so the probes reached the code paths rather than passing on a 404.

Non-vacuity was run by pointing `T1_APP` at a worktree of the parent, **not** by checking out the parent
over the working tree. That dance is what produced `5eec261`, and `docs/p4-grid-access-matrix.mjs` now
documents the blob check that catches it.

**Two defects in my own instruments, both caught by running against the parent:**

1. The suite's mock recorded `ir.attachment` `create` and returned an id **for a row it never added**, so
   reading the attachment back 404'd. A 404 renders in a results table as a clean refusal — it would have
   let a delete-gate assertion "pass" without the gate ever executing. The mock now materialises creates.
2. My first non-vacuity run executed the parent's probe from a directory with **no `node_modules`**, so it
   died on `import axios` and reported zero leaks — passing for the wrong reason entirely. Re-run where
   axios resolves, with the precondition asserted (the probe must reach the network layer) both times.

**One assertion was rewritten rather than repaired.** `"R-3a: ...says what will satisfy it
(requirement-specific)"` asserted the **defect** — it required the text to read *"message or upload a
document"*. Its replacement is stricter than what it replaces: the remedy the message names must be one
that actually flips the gate, and it must not send the reader to the chat box.

Regression at tip: t1-audit-remediation 130/130 · t1-portal-read-enforcement 132/132 · t1-portal-write
27/27 · t1-phase-model 17/17 · t1-portal-categories 17/17 · t1-portal-phase-read 16/16 · t1-portal-scope
18/18 · t1-provisioning 26/26 · t1-migration-gate 8/8 · t1-normalizer-partnerid 11/11 ·
t1-portal-requirement-filter 11/11 · p4-grid 15/15 · task-status 14/14. Build clean. The four F-12 suites
report SKIPPED/64 and are **not** counted as evidence.

---

## 5. What is NOT done — read this before merging

- **Nothing is pushed.** Egress to `github.com` has been down since partway through the audit
  (`git ls-remote origin` times out, exit 124; I confirmed it independently of the auditor's report, and
  re-tested after committing). `t1/r4-delta-remediation` and the audit branch `t1/r1-delta-audit`
  (`bf05a94`) both exist **locally only**.
- **This branch has not been audited.** Four BLOCKs were fixed by the same hand that wrote the code they
  blocked. Under the charter that is exactly the situation a delta audit exists for. It needs one.
- **One correction to the audit itself.** `AUD-R1-B-2` attributes the ledger class-member to `5f3479b`.
  It is not: the same line exists at `4455928` reading `removed document "${meta.name}"` — only the verb
  changed. The auditor grepped the literal string `archived document`, which is the charter's own §7
  failure mode, *pattern-matching a defect's shape*. The finding stands (absent at `origin/main`, so still
  new to the stack, which its own new/pre-existing section states correctly); only the per-commit
  attribution is wrong.
- **Eleven follow-ups remain open**, including F-1 (contested), F-2, F-3, F-4 and F-5 — two of which are
  **over-refusal**, the direction this codebase fails in most often. None was touched here.
- **R-2 / `AUD-T1-09`** is still not started, still sequenced after the blockers clear, and still gates
  go-live rather than the merge.
