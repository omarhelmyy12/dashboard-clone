# R-27 — the client names (UID 1381, continued)

**Branch:** `t1/r27-clean-client-names`, stacked on `t1/r26-clean-fixtures` @ `5f129d7`.
**Base of the stack:** `main` @ `fe6f284`.

**What this round claims, and nothing more:** two confirmed-real client names are removed from the
working tree; five labels confirmed invented are left exactly as they were; the email-derived staff
identities were already cleared by R-26 and are untouched here.

**What it does not claim:** that the fixtures are clean of client data. See §5.

---

## 1. Why this is a separate round

R-26 cleaned the email-derived staff identities. The client labels are a different class and the
checker cannot see them: `identity-leak-check.mjs` derives its vocabulary from addresses in history, so
a client name that never appeared as an email is outside every channel. **It read exit 0 with all seven
real-or-invented labels sitting in the tree, before and after this change.** The verdict is not evidence
about client names in either direction.

The operator ruled client organisations in scope on the grounds that *which companies an audit firm acts
for* is confidential in a way a staff address is not.

---

## 2. Which labels were real — and the method correction that mattered

Seven partner labels exist (`partner_id` 104–110). Reality was established by evidence, then confirmed
by the operator, who alone can settle it:

| partner_id | evidence: exact-case lines in **client context** | | verdict |
|---|---|---|---|
| | current tree | pre-cleanup `8bd2a3f`/`^` | |
| **104** | **7** | **14** | **confirmed REAL** |
| **106** | **1** | **2** | **confirmed REAL** |
| 105 | 0 | 0 | confirmed invented |
| 107–110 | 0 | 0 | confirmed invented — present only in `odoo-fixture.json` |

**A correction worth recording as method, because it changed the answer.** An earlier pass reported
*three* candidates. That pass matched case-insensitively. Re-running the same question under the
exact-case rule this round was going to apply anyway dropped 105 to zero: its entire "some evidence" was
the ordinary English word, not the label.

> **A candidate that survives only under a looser rule than the one you will apply is not a candidate.**

Had 105 been replaced on the strength of the looser pass, the round would have carried an unnecessary
edit and a branch doc claiming more than was warranted.

---

## 3. Scope — every file, not the fixtures

The same premise correction as R-26's staff identities, one section down. The client labels were **not**
confined to `docs/fixtures/`:

| partner_id | total exact-case occurrences | in `docs/fixtures/` | in `docs/rbac-stage2-matrix.mjs` |
|---|---|---|---|
| 104 | 17 | 5 | **12** |
| 106 | 10 | 5 | **5** |

For the label with the strongest evidence, **over two-thirds of its footprint was outside the fixtures.**
A fixtures-only replacement would have left the majority in place — and would have reported success.

---

## 4. Exact-case, and why that is load-bearing

The substitution is exact-case. The reason is recorded at the top of `docs/rbac-stage2-matrix.mjs` so
that the next reader does not "fix" it:

| partner_id | any-case | exact-case | unrelated occurrences a case-insensitive sweep would rewrite |
|---|---|---|---|
| 105 (`Anchor`) | 55 | 2 | **53** |
| 104 | 12 | 10 | 2 |
| 106 | 5 | 4 | 1 |

`Anchor` is an ordinary English word in this repository — "anchor not found", "the anchor line" — across
14 files including the harnesses and audit documents. **Case is the only thing separating the label from
the word**, so case is not a stylistic choice here.

---

## 5. What changed, and what was measured afterwards

Three files. `104 -> Ov Bantry`, `106 -> ZYRO`. **27 replacements.**

Replacements were generated, not supplied, and each was validated before use: shape-matched (word count,
per-word length, capitalisation); reusing no token of any real value in the tree; colliding with nothing
in the checker's derived vocabulary; and occurring nowhere in the tree already, in any case. The check
rejected candidates — one because the word already appeared in the tree three times, three on shape —
which is the check working rather than rubber-stamping.

| measurement | result |
|---|---|
| `104` in the working tree | 17 occurrences → **0**, exact-case **and** any-case |
| `106` in the working tree | 10 occurrences → **0**, exact-case **and** any-case |
| the five invented labels | **unchanged** |
| `identity-leak-check.mjs` | exit **0**, 0 hits — unchanged, as expected |
| `identity-leak-check.selftest.mjs` | **21/21**, exit 0 |
| `rbac-stage1` / `stage2` / `crm-hotfix` / `project-managerid` | **110 / 78 / 132 / 26** — all at baseline |

The only occurrences of `Anchor` that moved are **prose I wrote**: the rationale comment naming it as the
ordinary-word case. The label itself is byte-for-byte as it was.

---

## 6. The limits — what this does NOT establish

**The fixtures are not certified clean of client data.** Three separate reasons, all worth stating:

1. **The checker never saw any of this.** It is email-derived; no client label, real or invented, is in
   its vocabulary. Its green is evidence about staff addresses only. **There is no instrument in this
   repository that can detect a client name**, and this round did not build one.
2. **Reality rests on operator confirmation, not on measurement.** Evidence narrowed seven labels to two
   candidates; only the operator could say which are real. A client name that appears nowhere outside
   `odoo-fixture.json` and nowhere in history is indistinguishable from an invented one by any method
   available here — which is exactly the position all five "invented" labels are in. If any of them is
   in fact real, nothing here would have found it.
3. **This cleans the working tree, not the history.** Both client names remain in past commits. Rewriting
   is unavailable: it would move the SHAs the audit reports cite. A new reader of current files will not
   find them; someone reading old commits still will.

**Non-email PII generally remains out of reach.** Phone numbers, handles, employee ids and free-text
names are outside every channel of the only detector this repository has.

---

## 7. Files

| file | change |
|---|---|
| `docs/fixtures/odoo-fixture.json` | `partner_id` labels 104 and 106, and the project/task names carrying them |
| `docs/rbac-stage2-matrix.mjs` | 17 occurrences, plus the exact-case rationale comment |
| `docs/fixtures/README.md` | the partners row; R-10's "invented partners and client names" claim corrected — it was not true of two of them; an R-27 paragraph, and the green-checker caveat rewritten to say what it actually certifies |

Built by the lineage that audited R-21 and R-23 and built R-26. **It cannot audit R-26 or R-27.**

---

## Appendix — two standing principles this round produced

**1. A candidate that survives only under a looser rule than the one you will apply is not a candidate.**

Reality was first assessed case-insensitively and returned three candidates. The round was always going
to substitute exact-case. Re-asking the same question under the rule that would actually be applied
returned two: the third label's entire evidence was the ordinary English word, not the label. Assess
candidates under the rule you will enforce, not a looser one, or the assessment manufactures work — and
in this case would have put an unnecessary edit into the round and a broader claim into this document.

**2. A round that writes about the values it replaces will perturb its own residue count. The check has
to separate data from documentation, or it reports a false positive every time.**

The post-change residue check flagged one must-be-untouched label as `CHANGED` (7 → 8) and both
replacements as more frequent than the number replaced (19 vs 17, 12 vs 10). All three were this
document and the rationale comment naming the values — prose, not data. The finding was benign; the
check reporting it was not wrong to. But any cleanup round that documents what it did will trip its own
residue check, so the check must scope itself to the data files, or attribute each delta before a human
is asked to read `CHANGED` and decide it does not matter. A `CHANGED` on a must-be-untouched assertion
is never something to wave through, which means it must not be routine.
