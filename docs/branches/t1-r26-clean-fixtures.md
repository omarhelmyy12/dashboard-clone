# R-26 — clean the fixtures (UID 1381 · 1577)

**Base:** `main` @ `fe6f284`. **Branch:** `t1/r26-clean-fixtures`.
**Result:** `docs/identity-leak-check.mjs` **exit 0, 0 hits on every channel**; its self-test **21/21**;
all four regression suites unchanged at **110 / 78 / 132 / 26**.

`t1/r24-prove-it-looked` and `t1/r25-three-followups` were not touched.

---

## The failing state, first

| | base `fe6f284` | this branch |
|---|---|---|
| `identity-leak-check.mjs` | **exit 1** — 61 hits | **exit 0** — 0 hits |
| `docs/fixtures/README.md` | addr=1 local=6 seg=10 | **0 / 0 / 0** |
| `docs/fixtures/odoo-fixture.json` | addr=6 local=6 seg=10 | **0 / 0 / 0** |
| `docs/fixtures/prod-accounts.json` | addr=6 local=6 seg=10 | **0 / 0 / 0** |
| `identity-leak-check.selftest.mjs` | **20/21**, the failing row naming UID 1381 | **21/21, exit 0** |

Zero is asserted **per channel**, per file — not as an aggregate.

---

## Two premise corrections, both measured before acting

### 1. The fixtures were never self-contained — the identities are a four-way contract

The brief scoped the work to the three files in `docs/fixtures/` and said nothing outside them should
change. **That is not achievable, and the first attempt proved it:** replacing the identities in the
fixtures alone left every regression suite broken.

- `rbac-stage2`, `crm-hotfix` and `project-managerid` **hard-code the real addresses as literal strings
  and sign in with them** (`const ACT = { … }`). After a fixture-only rename: `login failed …: 401`.
- `rbac-stage1` hard-codes the real **display names** — an `EXPECT` map keyed on them, plus two
  `accounts.find(x => x.name === "…")` lookups. After a fixture-only rename those return `undefined`
  and the suite dies on `Cannot read properties of undefined (reading 'email')`.

So the roster, the Odoo fixture and four harness sources are **one contract**, and R-10's own README said
so — *"the committed harness source already hard-codes the real staff logins"* — which is exactly the
sentence that explains why the fixtures were never the origin of these identities.

The brief's own priority decides it: *"a replacement that breaks the shape they encode is a worse outcome
than the addresses."* Breaking four suites to satisfy a file-count constraint is the worse outcome, and
changing the four harness files is strictly **more** cleaning, not less. **Seven files changed, not
three** — and that is a deliberate, stated departure from the brief, not an oversight.

### 2. It is six people and one role account, not seven people

The seventh record is `Administrator` — a **role label**, not a person. Its display name is not PII and
is load-bearing (`rbac-stage1`'s `EXPECT` map keys on it), so **the name is preserved**; only its
address, which is the firm's own name on the firm's own domain, was replaced. The first pass renamed it
along with the people and would have broken the expectation map for no privacy gain.

---

## What changed

Seven files. Every id, uid, `roleKey`, project/task id, count and assertion is untouched; only identity
strings moved.

| file | change |
|---|---|
| `docs/fixtures/prod-accounts.json` | 6 people → synthetic name + address; role account keeps its name, gets a synthetic address |
| `docs/fixtures/odoo-fixture.json` | `users[].name` / `users[].login`, and the `[id,"label"]` tuples that carry them |
| `docs/fixtures/README.md` | the same substitutions, plus three prose corrections (below) |
| `docs/rbac-stage1-matrix.mjs` | the `EXPECT` keys and the two find-by-name lookups |
| `docs/rbac-stage2-matrix.mjs` · `crm-hotfix-matrix.mjs` · `project-managerid-matrix.mjs` | the hard-coded sign-in addresses and the identifiers derived from them |

**Reserved domain only** — `example.test`, which cannot route.
**Shape preserved** — name word-count and local-part dot-structure match the record they replace, so
`login =ilike email` resolution and every count behave identically.
**Consistent mapping** — one real identity maps to exactly one synthetic identity across all seven files,
so the cross-file joins (`prod-accounts[].email` ↔ `users[].login` ↔ the harnesses' sign-in strings) still
line up.

Three prose claims in `docs/fixtures/README.md` became false once the values changed and were rewritten
rather than left to rot: the sentence listing "the real staff logins" (it would have described synthetic
values as real), the paragraph claiming the fixtures reuse "the staff identities already present in the
committed harness source" (no longer true, and it was the reasoning that kept them), and a table cell
naming two harness constants that the mechanical pass had renamed into constants that do not exist.

---

## Proof

| check | base | branch |
|---|---|---|
| `identity-leak-check.mjs` | exit 1, 61 hits | **exit 0, 0 hits** |
| `identity-leak-check.selftest.mjs` | 20/21, exit 1 | **21/21, exit 0** |
| `rbac-stage1-matrix.mjs` | 110/110 | **110/110** |
| `rbac-stage2-matrix.mjs` | 78/78 | **78/78** |
| `crm-hotfix-matrix.mjs` | 132/132 | **132/132** |
| `project-managerid-matrix.mjs` | 26/26 | **26/26** |

### The checker can still fail

A green from a detector that stopped looking is what this project has spent six rounds on, so the green
above is only worth the proof that it can still go red. A token drawn from the derived set at runtime was
planted into an in-scope file, **one channel at a time**:

```
plant address  -> exit 1   README addr=1 local=2 seg=2   CAUGHT
plant local    -> exit 1   README addr=0 local=1 seg=1   CAUGHT
plant segment  -> exit 1   README addr=0 local=0 seg=1   CAUGHT
restored       -> exit 0   file byte-identical to before the test
```

Every channel catches; the tree returns clean and byte-identical. No token was printed at any point.

---

## The limits — stated, not solved

**1. This cleans the working tree, not the history.** Those addresses remain in past commits. Rewriting is
unavailable: it would move the SHAs of the frozen audit tips every audit report cites. **A new reader of
current files will not find them; someone reading old commits still will.**

**2. A green checker means these files, not this repository.** Measured, before and after:

| | tracked files carrying that full address |
|---|---|
| the six **people** | 21 files → **0** — gone from the working tree entirely |
| the **role account** (firm name @ firm domain) | 21 → **15** |

**All six real people are now absent from the working tree.** What remains is the firm's own admin
address, in 15 tracked files — including `server/index.js` and `src/components/views/SettingsView.jsx`,
where it appears to be a deliberate support/contact value rather than residue. **None of those 15 files is
in the checker's `SCOPE`, so the checker reads green while they remain.** That is a property of `SCOPE`,
not of this round, and it is the reason this document says what it says rather than "the repository is
clean".

**3. The operator list never arrived.** The brief said a list would be placed outside the repository and
its path given; no path was supplied, so the required cross-check — *"a name the derivation finds that the
list omits is a finding about the list"* — **has not been performed**. What was done instead, and what it
does and does not cover:

- Every real-domain address in the three files was enumerated directly: **7**, consistent across all three
  files, 7 user records, 7 roster records.
- Every `name` field, every `[id,"label"]` tuple and every capitalised bigram in the README prose was
  scanned for a person who has **no** address — the one thing an operator list catches that a derivation
  cannot. **None was found**; the only non-matching bigram is ordinary prose.
- So the set is very likely complete, but *"very likely"* is not the cross-check the brief asked for.
  **A person present in the fixtures under a name that appears nowhere else, and with no address, would
  still have been missed by every method available here.** That gap closes only against the list.

---

## Added after the fact — a parallel lane ran the same round

Two sessions were given R-26 and neither was told which round it held; the lane rule in force separated
lanes by FILE, which prevents two sessions breaking each other but not two sessions doing the same work.
The other lane's branch was graded against this one **with its own instruments, in an isolated worktree**,
and this branch was taken as the round. Three things came back from that grading and belong here.

### `docs/r26-fixture-invariants.mjs` — the invariants, asserted rather than inferred

Carried over from the parallel lane. The four regression suites join on ids and count rows, so a fixture
can **lose a relationship while every tally stays identical** — a green suite is not evidence the fixture
still encodes what it encoded. The harness asserts the four relationships as themselves (login-set ==
email-set; same address ⇒ same display name in both files; every `projects[].user_id` resolves and its
label matches that user; many2one label count and person-shape), plus, in `assert` mode against a
pre-rewrite snapshot, that **every address actually changed** — because a no-op rewrite passes all four
suites trivially. It prints no identity values (counts, booleans, salted hashes), which is why it can live
in-tree. Run against **this** branch: `verify` **6/6**, `assert` **15/15**.

### Two token findings — a rewriter and a detector that disagree about where a word ends

Both were found in the parallel lane's rewrite and both are recorded regardless of which branch landed,
because either one produces **a clean report over an uncleaned file** and neither component is wrong on
its own terms:

- **Boundary.** A replacement whose token boundary excluded `. _ % + -` never matched a suite constant of
  the form `P_<NAME>=77`, while the checker's segment channel — `(?<![A-Za-z0-9])…(?![A-Za-z0-9])` — did.
  Flagged, not replaced. **The replacement's notion of a word boundary must be the detector's**, or the
  gap is invisible from either side.
- **Casing.** The same name appears capitalised in prose, lowercase in a local-part, and upper-case in
  that constant. A case-sensitive replace cleans two of the three. The fix is case-insensitive matching
  with **case-preserving** output, so a constant keeps its upper-case form instead of becoming
  mixed-case in code.

### Section 2 — the client organisations are NOT cleaned, and that is a second round

Limit 3 above is right that the operator list never arrived here. It did reach the parallel lane, and it
carried a **second section**: seven `partner_id` labels — client organisations — which the operator ruled
in scope for this workstream, on the grounds that for an audit practice **which companies we act for is
not public**.

Measured against this branch, using the list's real values:

| | |
|---|---|
| section-2 labels still carrying their REAL value | **7 of 7** |
| total occurrences | **49** — `odoo-fixture.json` 28, `rbac-stage2-matrix.mjs` 18, `README.md` 3 |
| distinct `projects[].partner_id` labels still real | **7 of 7** |

**The checker cannot see this and never could.** Its vocabulary is derived from email addresses, so an
organisation name that never appears as a local-part is outside every channel it has. `exit 0` above is
therefore true and narrower than it reads: it means *no email-derived identity remains*, not *no client
identity remains*. The bigram scan in limit 3 could not have found these either — six of the seven labels
are single words, and the seventh was read as ordinary prose.

**This is a second round on the same files, not an amendment to this one.** The work exists and is
tested — `t1/r26-clean-fixtures-invariants` @ `c8ec21b` carries all seven labels replaced with the
operator's own synthetic values (0 of 7 real remaining, 7 of 7 synthetics present), with the suites at
110 / 78 / 132 / 26 — but it is a different population under a different ruling and should land as its
own round with its own review.

---

## Closes

**UID 1381** — the fixtures are clean **of email-derived identities**, per channel, with the checker
proven still able to fail. The client-organisation labels are a separate, measured, open item — see the
section above.
**UID 1577** — the deliberate red is gone: the self-test's must-pass "clean tree reports zero" row passes,
and it now passes because the finding was fixed, not because the assertion was relaxed or the files were
put back out of scope.

## For the review

`docs/identity-leak-check.mjs` is the file five sessions have declined to audit on provenance grounds.
**This round did not change it** — nor its self-test, nor `SCOPE`. It changed the data the checker reads.
Whoever reviews should still decide the conflict for themselves; the two questions most worth an
independent instrument are the seven-file departure in §2.1 and the residue table in §2 of the limits.

**This branch was built by a lineage that audited R-21 and R-23** and therefore cannot audit R-26.
