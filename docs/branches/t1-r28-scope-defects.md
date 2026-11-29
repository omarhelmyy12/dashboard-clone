# R-28 — the two scope defects (1578, 1580)

**Branch:** `t1/r28-scope-defects` off `main` @ `c7698da`. **Lane A** — `server/index.js` and the role
store untouched. **Closes 1578; advances 1580 to a handover.**

---

## 1578 — an entry that expands to nothing

R-24 fixed *cannot expand*. This is *expands to nothing*, and it defeated the checker completely.

**Both states measured at `c7698da` before anything was changed:**

| state | at `c7698da` | on this branch |
|---|---|---|
| `docs/fixtures/` **moved** (directory gone) | **exit 2** — already caught by R-24 | exit 2 |
| `docs/fixtures/` **emptied** (files one directory over, directory present) | **exit 0, `COVERAGE OK`, `RESULT: 0`** | **exit 2, named** |

**Only the emptied case was open.** The brief listed both as failing; the moved case already failed,
because a missing directory is what R-24 taught it to catch. The distinction matters, because the fix
had to target the state where `walkDir` *succeeds* and returns `[]`.

**Why coverage could not catch it, which is the part worth keeping:** the assertion compares resolved
against read, and both consistently exclude the moved files — 8 and 8. **A conservation check between
two numbers derived from the same wrong set agrees with itself.** Coverage answers "did I read what I
resolved"; it cannot answer "did I resolve the right thing".

**A glob may still match nothing.** The distinction is by ENTRY KIND, not convenience: an entry naming a
PLACE asserts files live there; an entry naming a PATTERN does not. The scratch glob's healthy state is
zero matches.

---

## 1580 — the twelve, and what they actually contain

**Reported, not cleaned.** The scope now covers them; the cleaning pass is separate and needs the
identity set confirmed first.

### The brief's twelve is exactly right — once segment-only matches are excluded

A first sweep found **92** files outside scope with hits. Two causes, both measured:

- **`applyGeneric` strips generic LOCALS and SEGMENTS but not whole ADDRESSES.** Five addresses with
  generic local-parts survive, so every UI placeholder counts as an address hit.
- **The firm's own name survives as a segment**, so every file mentioning the company matches.

Excluding those, and requiring an **address or a whole local-part** rather than a bare ≥4-char fragment,
gives **exactly the twelve harnesses** the brief names. Segment-only matches are fragments, not evidence
of a person, and they are what inflated 12 to 37.

### The classification the brief asked for, and it is not what was expected

**Staff address or the role account's? All twelve are the ROLE ACCOUNT'S.**

Every `addr=1` hit in those harnesses is the firm's own admin address. **Zero files in scope carry a real
person's full address.** What remains, after the firm token is set aside:

| | files |
|---|---|
| a person's **local-part** (no domain) | 2 — `account-odoo-link-matrix.mjs` (2), `odoo-ilike-cert.mjs` (1) |
| a person's **segment** only (a fragment) | 6 |
| a person's full **address** | **0** |

*(My own first classification called these twelve "1 STAFF address" each. That was wrong: the role-account
pattern I matched against did not include the firm's own account name. Corrected here.)*

**This changes what the cleaning pass is.** It is not twelve files leaking staff addresses; it is twelve
files carrying the firm's admin address, plus two carrying a bare local-part. The operator's identity-set
decision should say whether the firm's own admin account is an identity at all.

### A trap checked and cleared

Excluding the firm token looks dangerous, because **Dalia, Dina and Hani Kozman are real people on the
roster**. Measured: their local-parts are distinct strings from the bare firm token, so the firm token
can be classified separately **without** blinding the checker to three staff. Verified rather than
assumed, because the opposite would have been a silent hole.

### Scope extended as a property, not a list of twelve

```js
"docs/*.mjs",   // executable instrument code; .md is a record
```

Listing the twelve would be a list, and this file has been wrong about lists three times. `.mjs` under
`docs/` **is** the property. A harness added next week is covered.

**`.md` records stay out, deliberately.** `docs/live-data-changes.md` is the live-data change record —
the one file whose purpose is to hold real addresses — and three branch docs describe onboarding events
by name. Sweeping records would demand cleaning the file that exists to hold them.

**Shipped source stays out**, and the context was read rather than assumed: a `fromEmail` default
(`server/index.js`), a contact line in outbound invitation copy, and an `e.g.` example in Settings help
text. Configuration and published contact points, not private identities. *(Three occurrences across two
files, not two.)*

**The checker is red as a result: 62 files scoped, 89 hits across 31 files.** Intended.

---

## Three consequences of widening the scope, all found by running it

**The glob swept the matrix's own scratch.** `docs/*.mjs` matched `docs/.r24-mutant-N.mjs`, so the
resolved count moved with however many mutants existed at that instant — caught when a count assertion
wanted 63 and got 68. Fixed with shell semantics: **a leading `*` does not match a dotfile**, while
`docs/.r21-*.tmp.mjs` still works because its pattern begins with a dot. A scope that includes the
instrument's own scratch is a scope that changes while it is being measured.

**SCOPE is deduped.** The explicit entries for the checker and its self-test are also matched by the new
glob. Without dedupe, coverage would count and read the same file twice — and the two numbers would
still agree, which is precisely the UID 1578 failure shape.

**The self-test's red row named a stale reason.** It said `UID 1381: real, in docs/fixtures/` — but
R-26/R-27 cleaned exactly that, and the hits are now the newly-scoped harnesses. It names **UID 1580**
now. A stale reason is worse than none: it sends the reader to a directory that is clean.

---

## The expectation inverted a third time, and the control was rewritten again

The matrix's must-pass control asserted the self-test exits 0. R-28 widens scope into dirty harnesses on
purpose, so the self-test is red again for a declared reason, and that control failed on a tree doing
exactly what the brief asked.

Encoding the environment's cleanliness would have been the **third** time. The property that survives:
**the self-test runs to completion, its only failing row is the declared one, and that row names the
CURRENT reason.** That last clause is new, and it exists because a stale reason passed a green check
while pointing at the wrong directory.

---

## Proof

| | at `c7698da` | on this branch |
|---|---|---|
| `r24-scope-integrity-matrix.mjs` | 34 rows, emptied-dir row absent | **35/35** |
| emptied `docs/fixtures/` | **exit 0**, `COVERAGE OK`, `RESULT: 0` | **exit 2**, named |
| moved `docs/fixtures/` | exit 2 | exit 2 |
| clean tree, correct scope | passes | **passes** |
| `identity-leak-check` | exit 0 | **exit 1 — 89 hits, by design** |
| `identity-leak-check.selftest` | 21/21 | **20/21 — the declared row, naming UID 1580** |

Every rename and move restores in a `finally`, and **the restoration is asserted**, not assumed.

---

## Limits, stated

- **Segment-only matches are noise-prone** and were excluded from the twelve on that basis. A person
  whose identity appears in the tree *only* as a ≥4-char fragment would not be in that list. The checker
  still flags them; they are simply not counted as the cleaning target.
- **`applyGeneric` does not filter the ADDRESS channel**, so a generic local-part on a real domain
  survives as an address. Not changed here — changing the filter is a different round with its own
  controls — but it is why a naive count reads 92.
- **The firm token is not classified** by the checker. It is treated as an identity, which is why 23 of
  the 31 flagged files are flagged for mentioning the company.
- No completeness claim: this says the scope resolves, expands to something, and covers every `.mjs`
  under `docs/`. It does not say the scope is now the right scope.
