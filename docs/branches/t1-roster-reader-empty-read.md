# T1 — Roster reader: an empty read is an error, not a result

Branch `t1/roster-reader-empty-read`, from `main` at `d61aac2`. **Not merged. Not deployed.**
Built by the T1 builder session, which also wrote the round brief — so it cannot audit this. The audit goes
to a fresh clone at a new path with an empty memory store (operator decision 3).

| commit | what |
|---|---|
| `b3b5160` | the reproduction, committed **before** any fix (fixture + matrix, red on the unchanged reader) |
| `56b92a3` | round 2/2: an empty read is an error; per-sheet counts; optional expected count |
| `bbda330` | mutation grader honours the matrix's exit code and full row count; no links in its copy |
| `bd8eeb6` | grader: one prediction corrected (R8) |
| `90de97a` | iteration 2: every silent loss an adversarial pass reproduced (32 confirmed) |
| `9787df4` | grader: its liveness proof prints the line at the anchor, and can fail |
| `59f907d` | P32/P32t: the runbook's dry-run tool, a third consumer of the reader (test rows only) |
| `824ddad` | grader: the proof shows a window around the edit (display only) |
| `954fce5` | the branch record (first version, as pushed for the operator's review) |
| `6f28b29` | the proof itself graded (v1): a module with an independent checker and a self-test |
| `d6fe61f` | proof v2 after adversarial round 1 (9 confirmed); the grader's own guards, 9 scenarios. **Its subject line "every guard seen refusing" was false**: round 2 found guards those 9 scenarios never drove. |
| `1cc3ec6` | record, in progress |
| `205d659` | proof v3 (whole-line proof) after round 2 (9 confirmed); the mutation sweep; the self-grading harness (25) |
| `b7e900b` | sweep: a single-line control anchor, so a CRLF checkout works |
| `f183bac` | round 3 closed (10 confirmed, 8 distinct): lossless Unicode print, exact means exact, 38 guard scenarios |
| `8076417` | round 4 closed (8 confirmed): regex, over-read and link cases; exit 0 needs a grade; 42 guard scenarios; the reasons builder |
| `6b4c6c3` | the proof module's invisible test characters written as escapes (8076417 had committed 15 of them raw); the sweep refuses them raw |

## Why (P1)

Round 1a's first derived workbook, written by openpyxl, read as **zero people**. The reconciliation route
answered HTTP 200 with an empty plan. Nothing was wrong except the number, and only someone reading it would
have noticed. openpyxl writes the package's part names as absolute paths (`/xl/worksheets/sheet1.xml`). The
reader joined them onto `xl/`, found no sheets, and returned an empty result rather than refusing.

## Reproduction first

`b3b5160` adds `docs/fixtures/roster-reader-openpyxl.xlsx`. It is synthetic, written by openpyxl 3.1.5,
has absolute targets, and contains no real person. It also adds the matrix. On the unchanged reader
(`d61aac2`), today's matrix still shows the reproduction in the base's own words:

- **P1**: `people read: 0`
- **R1**: `HTTP 200; desired 0; readCounts undefined`
- **P8**: a workbook with zero people returns `{"people":0, ...,"token":false}`, with no refusal
- **P32**: the runbook's **first** command, the read-only dry-run tool `docs/uid1723-account-reconciliation.mjs`,
  prints `"desiredCount": 0` and exits **0** for an empty roster. That is the same defect, one step before any
  preview. On this branch it exits 1 with `RECONCILIATION_WORKBOOK_EMPTY`.

On the operator's real files, measured at `90de97a`. The reader is unchanged since then. This was local
only, and nothing was committed:

| file | base `d61aac2` | this branch |
|---|---|---|
| openpyxl re-save of the roster | **0 people** | 32 people, 3 skipped — field-for-field equal to the original's read |
| `Dashboard User Accounts.xlsx` (original) | 32 people | 32 people, 3 skipped — field-for-field equal to base |
| round-1a workbook (`existing 16`) | 16 people | 16 people — field-for-field equal to base; Benchmark sheet reads **0 people, 0 skipped** and is not refused (decision 1, in a real file) |
| round-1a replan against the state round 1a produced | — | matched 16, changed 0, unchanged 16, missing 0, conflicts 0 — **a true no-op** |

## Operator decisions, and where each is enforced

1. **A header-only sheet with nobody Active is legitimate and counts 0.** Enforced by P9 (reader) and R10
   (route). Real-file evidence: round-1a's Benchmark sheet.
2. **An optional expected count.** If it is supplied, preview refuses on a mismatch. If it is absent, the
   per-sheet counts still show.
   - Module: M2 (mismatch refused), M2t (match accepted), M2i (non-positive values refused), M5 and M6/M6t
     (apply must state the same number its preview checked).
   - Route: R5, R8, R12, R12b, R13.
   - Client: `--expected-people=N` (C3, C9, C9b), the operator's number compared (C8, C8b, C8t), and
     end-to-end runs (R14, R14t).
3. **The builder builds; the audit goes to a fresh clone with an empty memory store** (see *Audit handoff*).

Added by the operator: **the inverse.** A workbook where every sheet reads and the totals are right must not be
refused. There are three REJECT-ALL mutants: the reader, the preview/apply count assertion, and the client.
Each makes its guard refuse everything, with that guard's own code.

- A refusal row that only asks "was it refused?" stays **green** under them, which is the operator's point.
- Rows that expect a *different* code go red, because the blanket refusal pre-empts that code. That
  includes M2–M6 under the assertion mutant and C8/C8b under the client one.
- **Every acceptance twin downstream of the mutated guard goes red.** Those are the rows that catch the
  mutant whatever code it refuses with.

The predicted red sets list both kinds exactly, and the grade matched them.

## What changed (contract)

**Refusals, all HTTP 400 unless noted.** Each one names the sheet and the real sheet row where one exists.

| code | when |
|---|---|
| `RECONCILIATION_WORKBOOK_EMPTY` | the roster read zero people (carries `readCounts`) |
| `RECONCILIATION_WORKBOOK_UNREADABLE` | a declared part missing; duplicate package entries; a formula with no stored value or an error value in columns A–F; a string reference that does not resolve |
| `RECONCILIATION_WORKBOOK_NO_HEADER` | a sheet with no roster header (Name, Email, Title/Position, Status in B–E) |
| `RECONCILIATION_WORKBOOK_LAYOUT` | a header-like row that is not the roster header; an Active person above their section's header; a section without its own header; a label naming a company without "User Accounts"; a merge down a roster column |
| `RECONCILIATION_WORKBOOK_NO_COMPANY` | an Active person in no company section |
| `RECONCILIATION_COUNT_MISMATCH` (409) | the expected count differs from the people read |
| `RECONCILIATION_COUNTS_INCONSISTENT` (409) | `readCounts` does not add up to the people read |
| `RECONCILIATION_COUNTS_CHANGED` (409) | apply's counts differ from its preview's |
| `RECONCILIATION_EXPECTED_CHANGED` (409) | apply states a different expected count (or none) than its preview checked |

**Shapes.**

- `readCounts = { people, skipped, sheets: [{ sheet, rowsSeen, people, skipped }] }` is returned by the reader
  and by preview and apply. The preview ledger records `readCountsHash` and `expectedPeople`.
- **Skipped rows changed shape:** `{ row, reason: "inactive-or-unnamed" }` became
  `{ sheet, row, reason }`, where `row` is the real sheet row (never a list position, never null) and `reason`
  is one of `not-active`, `no-status`, `no-name`, `no-email`.
  - The one existing assertion on the old shape (`docs/uid1723-account-reconciliation-matrix.mjs`) was
    changed deliberately, with a comment.
  - No UI or runtime code reads the shape. The old reason string survives only as synthetic input in two older
    matrices, which pass their own `skipped` arrays straight to preview/apply.
- **Route:** `expectedPeople` is the one optional request field. When present it must be a positive JSON
  integer; `null`, `"16"`, `0` and `2.5` are refused. The response echoes it.
- **Client:** `--expected-people=N` must be a plain positive integer (`1e1`, `0x10`, `3.0` and `01` are
  refused by the parser).
  - The client refuses a preview that does not account for every person. Ten of that check's clauses each have
    their own row and their own mutant (C5, C7a–C7i), and a preview with no per-sheet counts at all is C4. The
    per-sheet type checks (string names, non-negative integers) are **not** graded one by one.
  - It compares the **operator's** number, not only the server's echo.
  - A server refusal is printed with its reason and per-sheet counts.
  - New codes: `PREVIEW_COUNT_MISMATCH` and `PREVIEW_REFUSED`.

## Evidence

Shipped code (`server/`, the client, the dry-run tool) is unchanged since `90de97a`. The matrix's rows are
unchanged since `59f907d` (only its header comment changed since). Everything after `59f907d` is the
instruments, described in *The proof, graded*.

- **Matrix** (`docs/roster-reader-empty-read-matrix.mjs`, 100 rows):
  - fix **100/100**
  - base `d61aac2`: **DEFECT 0/71 pass**, REGRESSION 5/5 hold
  - 7 TWIN rows fail on base, each because the feature did not exist there: P9 and R10 (no per-sheet counts),
    R6 (base refuses `expectedPeople` as an unknown field), R7 (no counts in the apply response), C6 and C8t
    (no client counts), R14t (no `--expected-people`).
- **Mutation grade** (`docs/roster-reader-empty-read-mutants.mjs`, grades a committed tree in a link-free copy
  under `node_modules/.cache`): at `6b4c6c3`, the code as handed over: **70/70 killed with exactly the predicted red set**; survived 0, differed 0, could not look 0. The proof self-test ran first and discriminated (64 cases × 41 implementations, 11 × 7). The control is the unmutated copy: 100/100, exit 0, route section included. All 71 printed proofs (whole line, before and after) passed the independent checker inside the grader, and the copy was removed afterwards. The same 70/70 was measured at `f183bac` and `8076417`.
  - The mutants include three REJECT-ALL mutants and a positive control for R11.
  - Every matrix row is predicted red by at least one mutant.
- **The proof is graded** (see *The proof, graded*).
  - `node docs/mutation-proof.mjs`: 64 cases × 41 implementations and 11 meta-cases × 7 judges, every one as
    predicted.
  - `node docs/mutation-proof-sweep.mjs`: 469 one-token mutants. 402 are killed by the self-test, 7 by an
    injected fault the self-test could not see, and 7 by timeout. The 53 survivors are all listed in
    `docs/mutation-proof-sweep-equivalents.json`, each with its own reason: 36 proven equivalent and 17
    display-only, re-checked against the source on every run. The result is identical on a CRLF copy, and
    `docs/mutation-proof-sweep-reasons.cjs` regenerates the list byte for byte.
  - All 71 real edits are live and accepted, in the CRLF worktree and in the LF committed blobs a Linux
    checkout gets.
- **The grader's own guards** (`node docs/roster-reader-grader-guards.mjs`): **42/42**. Each scenario runs
  twice in a throwaway stub repo with the shipped grader byte-identical. It meets its expectation on the
  shipped grader, and does NOT meet it with its one guard removed or loosened.
- **Every other suite that loads the changed code.** They were found by grepping for importers of the
  reconciliation module, the client and the reader functions.
  - The four the brief named, run at `9787df4`. `59f907d` changes only the matrix and grader, which none of
    them reads.
    - `uid1723-account-reconciliation-matrix` **40/40**
    - `uid1736-legacy-company-migration-matrix` **59/59**
    - `uid1723-authenticated-reconciliation-http-matrix` **134/134**
    - `uid1734-reconciliation-preview-client-matrix` **33/33**
  - The three I first missed, run at `59f907d`. Each gives the same result on base.
    - `uid1736-identity-graph-mutation` **10/10**
    - `uid1739-company-scope-matrix` **25/25**
    - `uid1739-predicate-probes` **7/7**

## The proof, graded

The operator's standing rule (2026-09-19): **the proof itself is graded.** A check nobody has seen return the
wrong answer is not yet a check. The grader's first printed proof could not fail: it printed "the first line
containing the replacement", and `includes("")` is always true. It survived a 70/70 grade with four false
proofs because its subject kept being right. Here is what grading it took.

| version | what it was | how it failed |
|---|---|---|
| printer (to `824ddad`) | the line containing the replacement, then the line at the anchor | not graded at all |
| v1 (`6f28b29`) | a module with an independent, diff-based checker; self-test 12 cases × 8 implementations | round 1 confirmed **9**. Worst: a deletion's proof was accepted when made only of unchanged bytes, and 21 of the 71 real edits are deletions |
| v2 (`d6fe61f`) | rebuilt on stated rules (render, line, placement, context) | round 2 confirmed **9**, including the same class through the slide range. A token sweep left **41** behaviour-changing mutants the self-test could not see |
| v3 (`205d659` onward) | the whole edited line, before and after, by number. The checker needs no placement logic | round 3 confirmed **10** (8 distinct): Unicode printing, prefix/truncation comparisons, render cut, the judge's over-failure direction, one-mutant-only harness, digest coverage, six guards with no scenario, early errors exiting 1. All were closed in `f183bac` |
| round 4 (`f183bac`) | a fourth look at round 3's changes, plus a completeness critic | confirmed **8**, all coverage gaps or latent paths; no wrong grade today. They were: the render regex's edges; longer read-backs; proof values running past the line; the grader's landed call site; a proof module exiting while loading (the grader then exited 0 with nothing graded); the matrix timeout; the self-test CLI through a link (exit 0, nothing run); the sweep's handlers. All were closed in `8076417`. Closing them, I committed 15 invisible test characters raw (fixed in `6b4c6c3`). **Round 4's fixes have not been re-attacked by me**: the independent audit is the fifth round. |

The lesson I took from v2: when an adversarial round finds a second batch in the same instrument, stop
patching. v2's position logic was too clever to grade. v3 made the property structural: a proof whose two
versions are equal is refused, so a proof made of unchanged bytes cannot exist.

What stands now:
- **`docs/mutation-proof.mjs`**: the edit, the proof, the checker and the lossless render.
  - Tier 1 grades every rule with a case isolating it and a control that breaks it.
  - Tier 2 grades the verdict logic with meta-cases against broken judges.
- **`docs/mutation-proof-sweep.mjs`**: grades that self-test by mutation.
  - Survivors of the plain run are re-run with seven injected faults: tier-1 and tier-2 mispredictions, an
    empty control, a vacuous case, the shipped row predicting a failure, ten problems at once, and an
    over-failure.
  - It also runs the self-test through a directory link. It refuses any raw character outside printable
    ASCII in the proof module's source, outside comments.
  - "Green" means exit 0, which is what the grader reads, not the printout.
  - Every survivor must be listed with a reason in `docs/mutation-proof-sweep-equivalents.json`.
- **`docs/roster-reader-grader-guards.mjs`**: every grader guard seen refusing, and every scenario seen failing
  once its guard is removed or loosened.
- **The grader** checks four things of its own:
  - that the object the self-test graded is the one it calls
  - that every edited file round-trips UTF-8
  - that the whole copy returns to its post-control state after each run, with links refused and never
    followed
  - that anything uncaught is exit 2, never 1, and that exit 0 is impossible before the grade line is printed
  - that a matrix run finishes in bounded time (`ROSTER_GRADER_MATRIX_TIMEOUT_MS`, validated), and a run that
    does not is could-not-look, with the reason printed

## The extent, not the entry point

**The brief described the entry point, not the extent.** It named two defects: absolute part names read as
nothing, and an empty read returned as a result. What this round actually fixed is larger, and it is worth
more than those two. A reader should not take the brief as the scope of what was wrong.

- **The finding of the round is P32.** The runbook's first command, `docs/uid1723-account-reconciliation.mjs
  --dry-run`, is what an operator runs to see what a roster will do before anything is applied. On an empty
  roster it reported the workbook as fine: `desiredCount: 0`, exit 0. A defect in a parser lives wherever that
  parser is called, and the places it is called are not the places anyone remembers. That consumer, and three
  of the seven suites that load this code, were found by **searching for importers**, not by recall.
- **The 32 findings below.** An adversarial pass confirmed them after iteration 1 was green on my own matrix
  and my own mutation grade.

## Beyond the brief: the silent-loss class (iteration 2)

Iteration 1 was green on my own matrix and my own mutation grade. An adversarial pass then confirmed
**32 defects** in it. Each is a way a real workbook could lose people, move them between companies or read
the wrong column in silence. Every one is now a named refusal or a correct read, with a row:

- **Package structure:** absolute and relative targets (P1, P1b, P1t, P4t); the workbook and shared strings
  found through their relationships, not assumed paths (P3, P4); a declared part that is missing (P3c, P4b,
  P6); duplicate entries (P28).
- **XML forms Excel and other writers emit:**
  - self-closing rows and cells (P2, P2b)
  - namespace prefixes and spaces around `=` (P29, P29b)
  - cells without `r=` (P21)
  - `_xHHHH_` escapes (P23), CDATA (P30), rich text (P5)
  - an empty shared `<v/>` (P27)
- **Values that are not what they look like:** a formula with no stored value (P20; P20t/P20c are the
  twins); an error value (P31); a merge down a roster column (P25; P25t is the twin).
- **Layout:**
  - a header whose columns are not the roster's (P17, P17b, P24)
  - every section needs its own header (P24b; P24t is the twin)
  - only a column-A label opens a section (P22, P22b)
  - a company-naming label without "User Accounts" (P26)
  - an Active person with no email is skipped as `no-email`, never persisted with an empty email (P16)
- **Counts:** they must add up (M4, M4b); apply must restate its preview's expected count (M6, R12b).
- **Client:** ten accounting clauses (C5, C7a–C7i) and no counts at all (C4); the operator's number (C8, C8b); the argument
  contract (C9, C9b).

## Known limits — recorded, not fixed

- **Hidden sheets and hidden rows are read as data.** The reader does not consult sheet state or row
  visibility.
- **A helper sheet with no roster header refuses the whole workbook as `NO_HEADER`** (e.g. a "Lists" sheet for
  drop-downs). **The operator raised this above the other residuals and ticketed it P2 (2026-09-19).** It will
  bite in ordinary use: spreadsheet tools add a lookup tab by default, and the person hitting it has no way to
  guess the extra sheet is the cause. The ticket, in the operator's words: *distinguish "cannot be read" from
  "is not a roster", and name the offending sheet either way.*
  - Today the refusal already names the sheet, in its message and its `details.sheet`.
  - It does not distinguish the two cases. A sheet that is not a roster and a roster sheet whose header row is
    missing, or carries no Name and Status cells at all, both refuse the workbook as `NO_HEADER`. A header-like
    row with the columns in the wrong places is already a separate code, `LAYOUT`.
  - Not built in this round.
- **The expected count cannot catch a count-preserving misread:** the right number of people, but the wrong
  people or companies. It checks the number, not the identities.
- **`COUNTS_INCONSISTENT` cannot fire through the route by construction**, because the route passes the
  reader's own counts. It is graded at module level only (M4, M4b).
- **Unobservable end-to-end:** `runReconciliationPreview` passing the operator's number into
  `sanitizePreviewLedger`. Against a correct server, the server has already refused the mismatch (R14), so a
  client that dropped the number looks identical. The function itself is graded directly (C8, C8b, C8t).
  There is no mutant for the wiring.
- **The parser's value pattern is masked at process level.** `runReconciliationPreview` re-checks the number,
  so `=0` and `=abc` are refused either way (C2). The pattern is the *only* guard for `1e1`, `0x10` and `3.0`,
  which `Number()` accepts. C9b grades it directly.
- **R11 asserts an absence** (zero calls reached the Odoo trap). Its positive control is the
  `odoo-trap-control` mutant: one real call from the route must be counted.
- **The dry-run tool refuses correctly but does not show per-sheet counts.** Its refusal is an uncaught
  `AccountReconciliationError`: exit 1, a stack trace, and the code and message named. It does not use the
  tool's own exit-2 convention. It never prints `readCounts`, so a partial read (one sheet reading 0) is
  visible in its output only as a lower `desiredCount`. The preview route and the client do show per-sheet
  counts. This tool was outside the brief. P32/P32t pin its refusal and its acceptance; making it print the
  counts is a small follow-up, **not built**.
- **Instrument limits:**
  - **"The copy is removed on every exit path"** covers `process.exit` and uncaught errors. A SIGKILL or a power
    loss leaves the copy under `node_modules/.cache`, where nothing reads it.
  - **The proof's line model is "\n".** A replacement containing U+2028 is accepted: it is one line by that
    model and a JS line break at runtime. Since round 3 it prints visibly: as an escape sequence, never as the raw character.
  - **Sweep equivalences are per site.** An edit elsewhere in the proof module shifts line:column keys. The
    sweep then fails closed, and the equivalences have to be re-derived. How it fails depends on where the
    reason was: the survivors come back UNLISTED, and a display-only entry is refused outright as no longer
    sitting in a detail template. `docs/mutation-proof-sweep-reasons.cjs` re-derives them. A survivor it has no
    reason for stops it.
  - **Round 4's fixes have not been attacked a fifth time by me.** Rounds 1-4 confirmed 9, 9, 10 and 8. Round 4's
    were all coverage gaps or latent paths, but the count is not falling fast. The independent audit is the
    fifth look, and the instruments are where I would look first.

## Merge notes

- **Conflict expected with the unmerged UID 1735 client rewrite.** Both lanes change
  `docs/uid1734-reconciliation-preview-client.mjs`. Whichever merges second must re-run C1–C9b, R14 and R14t
  against the merged file. The operator has noted this: merge order is their decision, and it is not a
  blocker for this branch.
- `server/index.js` changes only the reconciliation request schema, the preview/apply calls and the response
  fields.

## My errors this round

- **Iteration 1 passed my own matrix and my own mutation grade and still held 32 silent-loss defects.** The
  adversarial pass found them; my harness did not.
- **The first grader ignored the matrix's exit code.** A run whose route section never started was graded
  green. Fixed in `bbda330`: a run counts only with exit 0/1 and the full row count.
- **A directory junction in a grader copy.** `git worktree remove --force` on a scratch worktree followed a
  `node_modules` junction and emptied the real one. It was restored with `npm ci`. The grader now copies under
  `node_modules/.cache` and creates no links of any kind.
- **Wrong predictions**, each corrected by reasoning, never by copying the observed set:
  - R8 under REJECT-ALL-assert (`bd8eeb6`)
  - P24 missing from `person-row` (caught before the run)
- **Rows failing on base for the wrong reason:** M3 and R3 (harness errors) and P26 (a title mapped in only
  one company). All were rewritten so base fails on the defect itself.
- **The grader rewrite spliced the mutant list at a `];` inside a string literal.** `node --check` caught it
  before any run.
- **Seven rows had no mutant to grade them.** One of them was a missing *row*, not a missing mutant: nothing
  tested the parser pattern, the only guard for `1e1`/`0x10`/`3.0` (now C9b).
- **The grader's liveness proof could not fail.** It printed the first line containing the replacement text.
  An empty replacement matched line 1 (`#!/usr/bin/env node`), `true` matched an unrelated protocol check, and
  `includes("")` is always true. The 70/70 grade at `90de97a` was exact, but four of its printed proofs were
  false. Fixed in `9787df4`. I then read every proof of the next grade against its anchor. That turned up a
  second, smaller flaw: one edit sat past the 170-column cut-off, so its proof showed the right line but not
  the change. Fixed in `824ddad`. The recorded grade uses both fixes.
- **The graded proof was wrong twice before it was right.**
  - I found one defect in my first checker by hand: it placed a change at its rightmost possible position,
    and refused a correct proof 200 characters away in repetitive text.
  - I also caught that my first self-test graded proofs *through* the checker but never graded the checker,
    so an always-true checker passed it.
  - An adversarial pass on the committed v1 (`6f28b29`) then confirmed **9 more**. The worst: a deletion's
    proof was accepted when its window only touched the deletion point, so it could hold nothing but
    unchanged bytes, and 21 of the 71 real edits are deletions. The others:
    - markers stripped instead of checked
    - `trim()` hiding whitespace changes
    - an offset-0 printer bug that turns two plausible LF-checkout mutants into COULD-NOT-LOOK
    - `--only` with an unknown id exiting 0
    - single-token weakenings that kept the self-test green
  - v2 was rebuilt on stated rules rather than patched. **That was the wrong move.** Round 2 confirmed 9 more,
    one of them the same class, and the sweep left 41 mutants unseen. v3 simplified instead, and that is what
    converged.
  - Building v3's sweep, **I graded the self-test by its printout** (no BAD rows) while the grader reads only
    `ok`. "ok forced true" then looked killed: round 2's C5 shape, reintroduced in the tool built to close it.
  - **Several of my own predictions were wrong on the first run**, each corrected by reasoning, not by copying
    the observed set:
    - a factory default that threw
    - stale predictions after I changed a case's text
    - the historical printer passing a two-line replacement, and failing a numeric anchor my own case was
      built to catch
  - **The shell ate backslashes three times** (a memory path, a comment, a case string). Text with escapes
    now goes through the file-editing tool only.
  - Round 3 found **six more grader guards with no scenario**, one early-exit path that exited 1, and a
    harness that never graded more than one mutant at a time.
  - **My harness header claimed the landed() read-back "cannot be staged here".** Round 4 staged it with a
    lone surrogate in one line of grader data. It is now G22.
  - **Closing round 4, I committed 15 invisible characters raw into the proof module** (`8076417`). A tool
    layer decoded the `\u` escapes I typed. The values were the same and the self-test identical, but a reader
    saw nothing on those lines, which is the defect the round had just closed. Found by scanning my own record
    draft, which carried one too. Fixed in `6b4c6c3`, and the sweep now refuses raw characters.
  - **The shell ate backslashes twice more** after I had written the rule down. The fix that works is not to
    write backslashes at all (character 92, `pathToFileURL`), not to escape them more carefully.
- **Reading the grader for its guards, I found a fail-open.** A failed `git status` printed nothing, and
  nothing read as a clean tree. That is the "a 401 reads as an empty result" shape.
- **Two of my nine guard scenarios were wrong on the first run.**
  - G6: my regex expected a message the grader words differently. The grader was right.
  - G9: my "misplaced" window still contained the whole edit, so the checker was right to accept it.
  - Both were fixed in the harness, not in the thing it tests.
- **My "existing suites" list named four of the seven suites that load the changed code.** I also had not
  looked at the runbook's dry-run tool, a real consumer of the reader, until an importer grep found it. It had
  the P1 defect on base (P32).

## Audit handoff

The auditor gets a fresh clone from `origin` (not from a local repo, which carries a stale local `main`), at
a new path whose project key has **no** memory store. That is confirmed by listing
`~/.claude/projects/<key>/memory` before the brief is sent. Setup is `npm ci`. The claims to attack:

1. An empty read is always a refusal, never a result, through every consumer: the reader (P8), preview/apply
   (M1), the route (R1) and the dry-run tool (P32). Also REJECT-ALL-reader.
2. A workbook that reads correctly is never refused: every TWIN row, and the three REJECT-ALL mutants.
3. Every DEFECT row fails on `d61aac2` for the defect it names, not for a harness error.
4. Every mutant turns exactly its predicted rows red.
5. The real-file table above. That table is **local only**: the files are the operator's and are not in the
   repo.
6. The proof, its self-test and the grader's guards are graded. Each check in them has been seen returning
   the wrong answer to a broken input and the right answer to a correct one, apart from the exceptions
   listed under *Instrument limits*. The commands:
   - `node docs/mutation-proof.mjs`
   - `node docs/mutation-proof-sweep.mjs` (about 2 minutes)
   - `node docs/roster-reader-grader-guards.mjs` (about 3 minutes)
7. The 53 sweep equivalences are true. Each one names a site and a reason, and one wrong reason is a finding.
   The builder has attacked this instrument four times and fixed what each round found, so it is the part
   most likely to hold a fifth defect.

Before the brief is sent, the auditor session is asked to list its memory directory, not the index but the
directory listing. The same question in the builder's session lists 112 files, including this round's own
memory entry. That is the positive control: the probe can come back populated, so an empty answer means
something.

## Row table (generated from the matrix's own output at `59f907d`)

| row | kind | what it asserts | base `d61aac2` |
|---|---|---|---|
| P1 | DEFECT | REPRODUCTION: an openpyxl-written roster (absolute sheet paths) reads every person, not zero | **fail** |
| P1b | DEFECT | absolute sheet paths in a hand-built package read every person | **fail** |
| P1t | TWIN | relative sheet paths (the Excel shape) still read every person | pass |
| P2 | DEFECT | an empty formatted cell (<c …/>) before valued cells does not swallow the next value — the person is read | **fail** |
| P2b | DEFECT | an empty self-closing row (<row …/>) keeps later rows at their own sheet row numbers | **fail** |
| P3 | DEFECT | shared strings at a declared non-default path are read (the name is not silently blank) | **fail** |
| P3t | TWIN | shared strings at the default path are read | pass |
| P3b | DEFECT | an out-of-range shared-string reference is refused, not read as blank | **fail** |
| P3c | DEFECT | a declared shared-strings part missing from the package is refused, even when no cell uses it | **fail** |
| P4 | DEFECT | a workbook part at a non-default path, declared by the package root, is read | **fail** |
| P4t | TWIN | a package root that declares the workbook with an absolute path is read | pass |
| P4b | DEFECT | a package root declaring a workbook part that is not in the package is refused | **fail** |
| P5 | DEFECT | a name written as several formatted runs is read whole, not just its first run | **fail** |
| P6 | DEFECT | a sheet pointing to a part that is not in the package is refused, not read as empty | **fail** |
| P6t | TWIN | every sheet part present — not refused | pass |
| P7 | DEFECT | a sheet without the roster header is refused | **fail** |
| P7t | TWIN | the header variants in use are recognised (Sr./No., Title/Position) | pass |
| P8 | DEFECT | a workbook that yields zero people is refused (RECONCILIATION_WORKBOOK_EMPTY) | **fail** |
| P8t | TWIN | a workbook with one person is not refused | pass |
| P9 | TWIN | a sheet with its header and nobody Active is legitimate: counted 0, not refused (operator decision) | **fail** |
| P10 | DEFECT | one sheet unreadable while the others read fine — refused as a whole, never a partial read | **fail** |
| P11 | DEFECT | an Active person in a sheet with no company section is refused, not silently skipped | **fail** |
| P11t | TWIN | the same sheet with a company section header is read | pass |
| P12 | DEFECT | an Active person above the roster header is refused (the layout cannot be trusted) | **fail** |
| P13 | DEFECT | a skipped person carries its sheet, its real sheet row and a specific reason — never row null | **fail** |
| P13b | DEFECT | a skipped row on a sheet with gaps is reported at its sheet row (9), not its position in the list (3) | **fail** |
| P14 | TWIN | group-label rows (a label in the first column only) are layout, not skipped people | pass |
| P15 | DEFECT | per-sheet counts add up: rows seen, people and skipped per sheet, summing to the totals | **fail** |
| P16 | DEFECT | an Active, named person with no email is skipped as no-email (never persisted with an empty email) | **fail** |
| P17 | DEFECT | a header whose third column is not Email (e.g. Phone) is not the roster header — refused, a phone is never read as an email | **fail** |
| P17b | DEFECT | a header whose fourth column is not Title/Position is refused | **fail** |
| P20 | DEFECT | a formula with no stored value (openpyxl re-save) in a roster column is refused, not read as blank | **fail** |
| P20t | TWIN | a formula WITH its stored value (the Excel shape) is read | pass |
| P20c | TWIN | a formula with no stored value OUTSIDE the roster columns (H) does not refuse the file | pass |
| P21 | DEFECT | cells written without r= take the next column (ECMA-376), not column A — the person is read | **fail** |
| P22 | DEFECT | a PERSON whose notes say 'user accounts' is read as a person, not consumed as a section title | **fail** |
| P22b | DEFECT | a note mentioning the OTHER company's 'user accounts' does not move the people below to that company | **fail** |
| P23 | DEFECT | Excel's _xHHHH_ escapes are decoded: 'Active_x000D_' is Active and an email carries no _x000d_ suffix | **fail** |
| P24 | DEFECT | a second section laid out one column to the right is refused (its header does not match), not read as not-active | **fail** |
| P24b | DEFECT | a second section without its own header is refused, not read under the first section's header | **fail** |
| P24t | TWIN | two aligned sections, each with its header, are read with the right company each (the Head Office shape) | pass |
| P25 | DEFECT | a Status cell merged down several people is refused (only the first row stores the value) | **fail** |
| P25t | TWIN | a title merged ACROSS one row (A1:F1, as the operator's sheets do) is layout, not refused | pass |
| P26 | DEFECT | a label naming a company without 'User Accounts' is refused (its people would keep the previous company) | **fail** |
| P27 | DEFECT | a shared-string cell with an empty <v/> is refused, not read as string 0 | **fail** |
| P28 | DEFECT | a package with two entries of the same name is refused, never read from whichever comes last | **fail** |
| P29 | DEFECT | namespace-prefixed rows and cells (<x:row>, <x:c>) are read, not skipped | **fail** |
| P29b | DEFECT | attributes written with spaces around '=' are read (r = "B2") | **fail** |
| P30 | DEFECT | a CDATA section is read as its text, not as the literal '<![CDATA[…]]>' | **fail** |
| P31 | DEFECT | an error value (#N/A) in a roster column is refused, never read as an email | **fail** |
| P32 | DEFECT | the runbook's read-only dry-run tool refuses an empty roster (RECONCILIATION_WORKBOOK_EMPTY, non-zero exit), never prints desiredCount 0 | **fail** |
| P32t | TWIN | the dry-run tool reads a good roster and exits 0 with every person | pass |
| M1 | DEFECT | preview of zero people is refused — no token, no ledger written | **fail** |
| M1t | TWIN | preview of people is not refused — a token is issued | pass |
| M2 | DEFECT | an expected count that differs from the people read refuses the preview — no token, no ledger | **fail** |
| M2t | TWIN | INVERSE: an expected count equal to the people read is not refused | pass |
| M2i | DEFECT | an expected count that is not a positive whole number is refused | **fail** |
| M3 | DEFECT | apply refuses when its counts differ from the ones the preview recorded — nothing written | **fail** |
| M3t | TWIN | INVERSE: apply with the counts the preview recorded is applied | pass |
| M4 | DEFECT | counts that do not add up to the people read are refused | **fail** |
| M5 | DEFECT | apply with an expected count that differs from the people read is refused before any write | **fail** |
| M4b | DEFECT | per-sheet people that do not sum to the people read are refused (the total alone is right) | **fail** |
| M6 | DEFECT | apply must state the expected count the preview checked — dropping it is refused before any write | **fail** |
| M6t | TWIN | INVERSE: apply stating the same expected count as its preview is applied | pass |
| C1 | REGRESSION | client: --apply is still refused (preview-only), with or without --expected-people | pass |
| C2 | REGRESSION | client: --expected-people=0, =abc and a repeated flag are refused | pass |
| C3 | DEFECT | client: --workbook plus --expected-people=N is accepted (reaches the credential prompt, sends nothing) | **fail** |
| C4 | DEFECT | client: a preview without per-sheet counts is refused, not shown | **fail** |
| C5 | DEFECT | client: per-sheet counts that do not add up are refused | **fail** |
| C6 | TWIN | client: a preview whose counts account for every person is accepted and printed per sheet | **fail** |
| C7a | DEFECT | client: refuses a preview reading zero people | **fail** |
| C7b | DEFECT | client: refuses people that are not the people the plan covers (matched + creations) | **fail** |
| C7c | DEFECT | client: refuses a skipped total that is not the skipped rows listed | **fail** |
| C7d | DEFECT | client: refuses per-sheet skipped that do not sum to the skipped total | **fail** |
| C7e | DEFECT | client: refuses a skipped row on a sheet the counts do not list | **fail** |
| C7f | DEFECT | client: refuses a skipped row without a sheet row number | **fail** |
| C7g | DEFECT | client: refuses the same sheet listed twice | **fail** |
| C7h | DEFECT | client: refuses a sheet whose rows seen cannot hold its people and skipped | **fail** |
| C7i | DEFECT | client: refuses a server echo of expectedPeople that is not the people read | **fail** |
| C8 | DEFECT | client: compares the preview with the number the OPERATOR typed, not only the server's echo | **fail** |
| C8b | DEFECT | client: refuses a preview that does not echo the operator's number at all (the server never checked it) | **fail** |
| C8t | TWIN | client: the operator's number, echoed and equal to the people read, is accepted | **fail** |
| C9 | DEFECT | client: --expected-people=N is parsed into the number sent (the argument contract, without a terminal) | **fail** |
| C9b | DEFECT | client: the parser refuses --expected-people values Number() would take but are not plain positive integers (0, 1e1, 0x10, 3.0, 01) | **fail** |
| R1 | DEFECT | route: an openpyxl-written roster previews every person, with per-sheet counts | **fail** |
| R2 | DEFECT | route: preview of a zero-people roster is refused — named code, no token, ledger not written, counts returned | **fail** |
| R3 | DEFECT | route: apply of a zero-people roster is refused with the same named code | **fail** |
| R4 | DEFECT | route: one sheet unreadable, the other fine — refused, no token, ledger not written | **fail** |
| R5 | DEFECT | route: expectedPeople that differs is refused (409), with the per-sheet counts, no token, ledger not written | **fail** |
| R8 | REGRESSION | route: expectedPeople that is not a positive JSON integer is refused ("3", 0, -2, 2.5, null) | pass |
| R9 | REGRESSION | route: an unknown extra field is still refused (the schema stays exact apart from expectedPeople) | pass |
| R10 | TWIN | route: a legitimate header-only sheet is accepted and counted 0 | **fail** |
| R6 | TWIN | route INVERSE: every sheet reads, totals right, expectedPeople matches — preview AND apply are not refused | **fail** |
| R7 | TWIN | route INVERSE: without expectedPeople, a correct roster previews and applies with counts shown; a repeat is a true no-op | **fail** |
| R12 | DEFECT | route: apply carries the operator's expected count — a different one is refused, nothing written | **fail** |
| R12b | DEFECT | route: an apply that drops the expected count its preview checked is refused, nothing written | **fail** |
| R13 | DEFECT | route: the preview echoes the expected count it checked | **fail** |
| R14 | DEFECT | client end to end: a wrong --expected-people is refused by the server, and the refusal shows its reason and per-sheet counts | **fail** |
| R14t | TWIN | client end to end: the right --expected-people yields the ledger with the people read and the echoed count | **fail** |
| R11 | REGRESSION | route: the reader and every refusal made zero Odoo calls | pass |
