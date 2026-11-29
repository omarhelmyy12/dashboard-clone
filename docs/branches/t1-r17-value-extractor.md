# Branch — R-17: the bundle gate searched for the wrong string (UID 1471)

**Base:** `main` @ `a560248` (deployed) — fetched and confirmed.
**Branch:** `t1/r17-value-extractor`. One item, P1.

**R-16 sits unmerged at `t1/r16-delete-the-model @ 6677bc4`** and touches the same script. Both branch off
`a560248`; see *Sequencing* below.

**Harness:** `docs/deploy-gate-values.mjs` — **57/57 on branch, 36/57 at base.**

---

## What I built, and why not the comparison

The brief offered a comparison — have dotenv emit name and length, refuse when the extractor disagrees —
and noted it was a stepping stone. **I built the class-ending fix instead: the extractor is deleted.**

A comparison keeps two parsers and makes disagreement loud. Deleting one keeps a single answer and leaves
nothing to disagree about. The gate already had a canonical parser available for exactly this reason, and
R-16 established the principle one level up; applying it here and not there would have left the same
defect in the same file, in a different function.

**The value never leaves the node process.** The scan runs where the value already is, and only name,
length and hit-count come back:

```
KEY|ODOO_API_KEY|scanned|34|0
```

So no state of this gate can put a credential into output that gets read, pasted and logged — and the
shell-quoting hazard of passing a secret through `grep -F -- "$v"` is gone with it.

---

## The two grades, and why the second is worse

**Four shapes made the value read as empty**, so the scan was skipped. A hole, and one a careful reader of
the output could notice.

**Three handed the extractor the wrong string**, which it searched for, did not find, and reported as
PASS — while the real secret sat in `dist/` verbatim.

> A gate that skips leaves a gap. A gate that affirms having looked at the wrong thing manufactures
> confidence. The output did not say *"I could not check"*; it said *"I checked and it is clean."*

Measured at base: **all eight shapes PASSED with the secret present in `dist/`.** Every dirty row asserts
the secret really was there *before* asking the gate anything, because a refusal is meaningless if there
was nothing to find.

## The eighth shape

`export ODOO_API_KEY=<value> # rotated` — `export` combined with a trailing comment, named by nobody,
chosen after the fix was written. It passes on the branch and **PASSED at base with the secret in
`dist/`**, which is the test of whether this is a fix or a longer list: it is covered by construction,
because there is no second parser left to miss it.

---

## Three states, and the middle one is the point

| | |
|---|---|
| `PASS  ODOO_API_KEY  checked (length 34), 0 occurrences` | loaded, scanned, absent |
| `SKIP  ODOO_API_KEY  set but empty — NOT CHECKED` | **not a pass**, and says so in words |
| `FAIL  ODOO_API_KEY  3 OCCURRENCE(S) of the loaded value` | refused, distinguishably from a read failure |

`SKIP` is a new marker rather than a reuse of `NOTE`, because `NOTE` also carries incidental commentary
and a skipped scan sharing a marker with a remark is how "could not check" comes to read as "checked".
A genuinely unset optional key still does not refuse the deploy — `SMTP_PASS` is legitimately empty here —
but it can no longer be mistaken for a clean result.

---

## A defect this round produced while fixing that exact shape

The first version defined `skip()` further down the script and **the definition never landed**. The gate
then emitted seven `skip: command not found` lines to stderr for an unset credential and **still exited
0**.

A missing helper is indistinguishable from a passing check when only the exit code is read. That is UID
1466's shape, produced inside the change meant to close its sibling — and it was caught by the harness
rows asserting on the *message* rather than the exit status, which is the only reason it is a paragraph
here instead of a finding later. `skip()` now sits beside `ok`, `bad` and `note`, with the reason written
next to it.

---

## `.env.example` line 26 — the advice stands, and is now safe

> `# Quote any value containing '#' or dotenv treats it as a comment.`

**It was never wrong about dotenv** — an unquoted `#` does start a comment, so quoting is genuinely
required to keep one in a value. What made the file part of the defect was that following correct advice
steered operators toward the shape the gate handled worst, producing an affirmative PASS.

The gate now agrees with dotenv, so the advice no longer points anywhere dangerous. **The fix was the
gate disagreeing with the parser, not the guidance.** No change to the template.

---

## Sequencing with R-16

Both branches modify `docs/deploy-bundle-gate.sh` and both replace bash-with-its-own-`.env`-logic with a
dotenv call, in **different sections**: R-16 the `R<n>_` key check, R-17 the credential value scan. The
edits are adjacent and the intent is identical, so a textual conflict is likely and a semantic one is not.

**Recommend merging R-16 first**, because it introduces the `GATE_DIR`/`REPO_ROOT` resolution and the
dotenv-resolution pattern this round reuses; taking them the other way round means resolving the same
conflict with the newer half as the base. Either order needs both harnesses re-run **on the merged tree**
rather than inherited — `deploy-gate-shapes.mjs` and `deploy-gate-values.mjs` cover different sections of
the same script and neither alone proves the merge.

---

## Stated as limits

- **The three affirmative-PASS shapes are proven dirty-then-refused; the grade-1 four are proven the same
  way.** What is *not* proven is that no further shape exists — the claim is that the gate now uses the
  same value the server does, not that every `.env` form has been enumerated.
- The harness runs the gate **from the repo**, never the deployed tree, since `docs/` is not in the
  artifact. The last deploy spent a check proving a non-existent script "refused correctly".
