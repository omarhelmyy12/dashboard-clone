# T1 UID 1740 — the write gate's verdict, stated at boot and enforced at deploy

Branch `t1/uid1740-write-gate-boot-verdict`, on `main @ b4940e1` (the deployed commit). Own worktree.

| commit | round | what |
|---|---|---|
| `ac0b74d` | 1740 | one unconditional boot line naming the database, the allowlist and the verdict |
| `91547d8` | 1740 | one derivation for all three write gates; the harness runs shipped code |
| `c3af3c1` | 1740 | the first grader and the first version of this document |
| `c2feda6` | 1740b | the line passes every gate input through; GATE rows watch the gate act |
| `170a30a` | 1740b | the deploy boot guard fails unless the boot says PERMITTED |
| `cee7981` `ae4cc7f` | 1740b | guard-grader corrections; a failing guard row carries its own diagnosis |
| `1ee6629` | 1740b | the second version of this document |
| `8eb7295` | **1740c** | labels and comments claim only what they check; the guard compares the whole line |
| *(this)* | **1740c** | this document |

**Audit standing.** Two independent audits by genuine strangers — empty memory store, fresh clone:

- of `c3af3c1`: **ALLOW with required fixes** — the line agreed with the gate by coincidence (1740b fixed it).
- of `1ee6629`: **merge once the claims are corrected; no runtime change needed.** The shipped code is right,
  line and gate agree on every real-server path driven, the kill switch makes them agree, and the deploy guard
  fails in all four required cases. **But the headline claim was false: the GATE rows do not catch drift as a
  class.** 1740c corrects every claim that said they did (§3, §8), in the record **and in the code comments**.

> **A behavioural row is only as broad as the paths the subject executes under test.** That is the audit's
> finding — not that the rows were badly written, but that a refusal at the first gate hides every gate
> behind it.

---

## 1 — The premise, corrected twice

The first version said the gate refused every write for a week "without saying so", and that one line would
end the silence. The second version corrected that — and overstated the correction. What the repository
actually shows:

| gate | refusal log line | history |
|---|---|---|
| `scheduledJobTarget` (scheduled jobs) | `[scheduler] <job> skipped: … (<code>).` | **arrived in the same commit as the gate** (`38adb2d`, 2026-09-12). No version of this gate has ever refused without logging. |
| `rejectNonTestServerWrite` (interactive writes) | `[env-refusal] write blocked: …` | the function dates from the **repository's first commit** (`2860155`, 2026-07-01), where it was keyed on the **URL** and logged **nothing** server-side (the caller received a 403). **R-36** (`2d5b248`, 2026-09-08) re-keyed it on the database and added the log line. The previous version of this table credited `2d5b248` with *creating* the rejector. It did not. |

**The week of refused writes is not dated anywhere in the repository.** So "every refusal was logged" is
not asserted here. It holds for every scheduled refusal, by construction. For interactive refusals it holds
only if the week fell after 2026-09-08, which the repository cannot settle.

**What does not depend on the date:** a refusal line in a log nobody reads changes nothing. **The fix is the
automated check (§5)** — the deploy fails unless the boot states, exactly once and in full, that the gate
PERMITS writes to `kozmandb`. The boot line is that check's input, not the fix. The code comments that still
framed the line itself as the fix (`server/index.js`, `server/scheduled-odoo-target.mjs`, the guard's
failure message) are corrected in `8eb7295`, because a premise corrected in the record and not in the code is
how a false framing survives its correction.

The two lines the **real server** prints (booted by the harness against a mock Odoo):

```
ODOO_DB=kozmandb → [odoo-write-gate] database=kozmandb; allowlist=[kozmandb]; verdict=PERMITTED; scheduled writes will run.
ODOO_DB unset    → [odoo-write-gate] database=(unset); allowlist=[kozmandb]; verdict=REFUSED (ODOO_DATABASE_UNAPPROVED — the configured Odoo database is not in the scheduled-job write allowlist); scheduled writes will refuse.
```

---

## 2 — It reports the raw environment value, not the resolved accessor, and why

The line reports the database **the gate evaluates**: the raw `ODOO_DB` value, trimmed
(`gatedOdooDatabase()`), and deliberately **not** `odooDatabase()`, the connection accessor, which falls back
to `odooDefaults.db`. **That fallback is `"kozmandb"`, the only database on the allowlist.** With `ODOO_DB`
unset, the gate decides **REFUSED** (`ODOO_DATABASE_UNAPPROVED`), while a line built on the accessor would
print **PERMITTED — "scheduled writes will run"**: a refusing gate with a boot line announcing the opposite.

---

## 3 — What the rows catch, and what they do not

### Caught — drift in the SHARED gate path that changes the first check's verdict

- **1740b demonstration 1, the kill switch.** A fourth input added through the shared inputs function reached
  the gate and not the line, which printed PERMITTED over 0 Odoo calls. Fixed by passing every input through
  (`{ ...inputs, database: db }`); kept as P11 (after the fix: the LINE row turns red) and P11-pre (the old
  builder: only `GATE_OK` sees it).
- **1740b demonstration 2, in `scheduledJobTarget` itself.** A helper, an inline fallback, an alias and a
  destructured read placed in the shared gate function each make the first check permit while the line says
  REFUSED. Kept as P12–P15: each reddens `GATE_UNSET` and nothing else. **The source rows do not catch any of
  them** — they match identifiers.

### NOT caught — the 1740c audit's four bypasses, all 13 rows green

| bypass | what happened under test | why no row sees it |
|---|---|---|
| a fallback that fires only **once Odoo has logged in** | database unset, line REFUSED; after one status read the scan made **37 calls, 18 of them writes** | **no boot talks to Odoo before the trigger**, so the first check still sees the unset database |
| a **job's own gate check**, keeping its skip log | logs that it skipped while making **18 writes** | in the refused boot `runOverdueScan` **returns at its first check**, so no other job consults its gate at all |
| a **misspelled field** on the closings gate | line **PERMITTED; will run**, closings **never reaches Odoo and logs nothing** — 3 calls instead of 5 | the permitted row asks for **more than zero** calls, not for each job |
| an **uppercase database** value | line REFUSED, the gate let **5 calls** through | **only two database values** are ever booted |

**The misspelled-field bypass is the incident's exact shape** — one job refusing silently under a PERMITTED
line — and it passes all 13 rows, both graders and the deploy check. It is recorded here as a gap, not
implied closed.

The refusal-stops-the-rest mechanism is now **measured, not only read**: the harness prints which jobs logged
a skip during the scan — `kozmandb: []` · `unset: [overdue scan]`. In the refused boot, exactly one gate is
consulted.

### Recommended, not built in this round — widening the GATE rows

Each item targets one of the four bypasses, per the audit. Whether it actually turns a row red is for the round that builds it to show; nothing here claims it, because none of it was built:

- read from Odoo once **before** triggering → the login-triggered fallback;
- drive **every job's** gate in the refused boot, and check each job's skip line → a job's own check;
- seed data so all four jobs reach Odoo, and require **each** of them, not "more than zero" → the misspelled field;
- boot a **third** database value, differently cased → the uppercase value;
- assert the gate's **skip line**, so a zero is attributed to a refusal rather than to an absence.

---

## 4 — The harness: 13 rows

`docs/uid1740-write-gate-boot-verdict.mjs` — exit 0 all pass · 1 a row failed · **2 could not look** · 70 the
harness child died by a signal (a crash, never a result).

| section | rows | what runs |
|---|---|---|
| derivation | `DERIVATION` | `gatedOdooDatabase()`, **imported** |
| builder | `BUILDER` + two controls | `scheduledOdooTargetVerdictLine()`, **imported** |
| boot | `BOOT_OK`, `BOOT_UNSET` — the line the real server prints | the **real `server/index.js`**, booted twice |
| gate | `GATE_OK`, `GATE_UNSET` — what the gate then does, **on the paths this trigger drives** | same boots: sign in, trigger `/notifications/scan-overdue`, count Odoo calls |
| structure | a walker control + four source rows | the **parsed shipped `server/index.js`** |

**The gate rows**, measured: `kozmandb` → 5 calls; `unset` → 0. In the **permitted** boot the scan runs the
overdue scan, automations, closings and one-time advancement; in the **refused** boot it stops at the first
check (§3). A refused sign-in or trigger is could-not-look, never a zero.

**The four source-row labels now say only what they compare** (1740c):

| row | was | now |
|---|---|---|
| `SRC_ENVREAD` | "no gate keeps its own copy of the derivation" | `process.env.ODOO_DB` is read **by member access** only inside `odooDatabase()`; a destructured read is not seen |
| `SRC_INPUTSDB` | "hands the gate `database: gatedOdooDatabase()`" | `scheduledOdooTargetInputs()` **returns** it; what a caller then does with it is not this row's subject |
| `SRC_SHARED` | "read the SAME inputs function" | each **calls** it; a call followed by an override of `database` still passes |
| `SRC_ACCESSOR` | "…the GATE rows catch those" | no gate-path body **calls `odooDatabase()` by name**; helpers, aliases, inline fallbacks and destructured reads are not seen |

**Exit abort.** On the auditor's machine the harness aborted at process exit while V8 was still recompiling
`fetch`'s WASM HTTP parser, which cost one grader run a score. The auditor verified two fixes there — a short
delay before exit, or `--no-wasm-dynamic-tiering` — and four other approaches that did not work. The harness
now re-runs itself under the flag: deterministic, where a delay is a timing bet. **Not reproduced on the
builder's machine** (0 aborts in 10 runs before the change), so **the proof that it exits cleanly belongs on
the machine where it aborted.**

---

## 5 — The deploy check: the boot must print the permitted line, whole, exactly once

`docs/deploy-boot-guard.sh` reads the journal **since this service start** and fails the deploy unless it
holds **exactly one** `[odoo-write-gate]` line and that line — journal prefix removed — **equals**:

```
[odoo-write-gate] database=kozmandb; allowlist=[kozmandb]; verdict=PERMITTED; scheduled writes will run.
```

- **Whole line, not substrings (1740c).** The 1740b check looked for `database=kozmandb;` and
  `verdict=PERMITTED;`, so `… verdict=PERMITTED; scheduled writes will refuse.` passed it. The boot and gate
  rows catch that upstream; the guard now refuses it too.
- **The literal is pinned to the shipped builder.** The test asks the script for its expected line
  (`--print-expected-write-gate-line`) and requires it to equal `scheduledOdooTargetVerdictLine()` for
  kozmandb, so a wording change fails the test at build time rather than a deploy. The literal includes the
  allowlist on purpose: widening it is a policy change and must update this line.
- **It checks for PERMITTED, not the unset marker.** A wrong Odoo host prints a *named* database with a
  different refusal (`ODOO_TARGET_UNAPPROVED`).
- **It trusts the line.** A builder that rendered a decision it did not get from the gate would pass it (G11).
  The line's truth is established upstream — within the paths the GATE rows drive (§3).

`docs/deploy-boot-guard-write-gate.test.mjs`, **17/17**, runs the **shipped script text** through `bash -s`
exactly as the runbook pipes it: the check alone, fed lines from the **shipped builder** (permitted, absent,
duplicated, unset, wrong host, wrong database, two labelled synthetic cases — PERMITTED on another database,
and PERMITTED with the wrong tail — and an empty log); and **the whole guard end to end** with `systemctl`,
`journalctl`, `sudo`, `ss` and `curl` shimmed, so the **deploy's exit code** is what is asserted.

**Which bash (1740c).** From PowerShell, Node's lookup for plain `bash` finds the WSL launcher, and the test
reports *could not look* — safe, but not a result. The test now prefers Git's `usr\bin\bash.exe` on Windows
(override: `BOOT_GUARD_BASH`). Not `bin\bash.exe`: that launcher puts Git's own `/usr/bin` ahead of the shims,
and every end-to-end row then saw the real `curl` answer `000` — measured while building this. So the test
now **refuses to score** (exit 2) unless all five shims resolve first, and that precondition was proved both
ways: forced onto the launcher it reports `/mingw64/bin/curl` and exits 2; by default, 5/5 and 17/17.

---

## 6 — Grading, on a tree set up by `npm ci`

**Setup is `npm ci`, never `npm install`.** `npm install` re-sorts one key in `package-lock.json`
(`@azure/msal-node` moves above `@babel/*` — reproduced here), the worktree goes dirty, and both graders refuse
with exit 3. The only setup instruction in the repository (`docs/fixtures/README.md`) now says `npm ci`, and
both graders say so when the lockfile is the only change. **Both graders below ran on a tree set up by
`npm ci`, which left it clean.**

### The harness: `docs/uid1740-boot-verdict-probes.mjs`

Every probe mutates **shipped** code (or, for P7–P8, the harness's own walker), prints every patched region and
confirms it live before reading a result, and must redden **exactly** its declared rows. The probes are the same
seventeen as 1740b — only the labels they match changed — and every set held.

| probe | mutation | rows red |
|---|---|---|
| P1a | the boot line derives its own database through `odooDatabase()` | `BOOT_UNSET` `GATE_UNSET` `SRC_SHARED` `SRC_ACCESSOR` |
| P1b | the line keeps the shared inputs but overrides `database` with the fallback | `BOOT_UNSET` `GATE_UNSET` `SRC_ACCESSOR` |
| P2 | the write rejector re-grows its own copy (behaviour unchanged) | `SRC_ENVREAD` `SRC_SHARED` |
| P3 | the one derivation falls back to kozmandb | `DERIVATION` `CTRL_UNSET` `CTRL_DIFFER` `BOOT_UNSET` `GATE_UNSET` |
| P4 | the gate derives its own inputs through the fallback | `GATE_UNSET` `SRC_SHARED` `SRC_ACCESSOR` |
| P5 | the shared inputs hand line and gate the fallback | `BOOT_UNSET` `GATE_UNSET` `SRC_INPUTSDB` `SRC_ACCESSOR` |
| P6 | the builder prints PERMITTED whatever the decision | `BUILDER` `CTRL_UNSET` `BOOT_UNSET` `GATE_UNSET` |
| P9 | the line is never called at boot | `BOOT_OK` `BOOT_UNSET` `GATE_OK` `GATE_UNSET` |
| P10 | the line prints only on refusal | `BOOT_OK` `GATE_OK` |
| P7 / P8 | the walker goes blind to calls / to `ODOO_DB` reads | `SRC_CONTROL` + `SRC_SHARED` / `SRC_ENVREAD` |
| P11 | kill switch, after the pass-through fix | `BOOT_OK` `GATE_OK` |
| P11-pre | kill switch + the old re-listing builder | `GATE_OK` alone |
| P12–P15 | helper · inline fallback · alias · destructured read, **in `scheduledJobTarget`** | `GATE_UNSET` alone, each |

**17/17 graded on the `npm ci` tree. All 13 rows observed red under at least one graded probe. Subjects restored
byte-identical.** P12–P15 are caught because they sit in the shared gate path the first check runs; the same
shapes placed where the rows never drive are the four uncaught bypasses in §3.

### The deploy check: `docs/deploy-boot-guard-write-gate.probes.mjs`

The whole-line comparison moved what several probes can redden, and every set was re-derived rather than
copied. **A duplicated line is now refused twice** — by the count and by the whole-line comparison — so
"one or more" alone reddens nothing, and G5 must also judge only the first line to show the count's own
protection.

| probe | the weaker check someone might write | rows red |
|---|---|---|
| G1 | **the pre-1740c shape: two substring checks** | the two wrong-tail rows |
| G2 | database checked, verdict not (the 1740b brief's warning) | wrong-host and wrong-tail rows, both levels |
| G3 | verdict checked, database not | other-database and wrong-tail rows |
| G4 | no content check at all | eight rows |
| G5 | "one or more" **and** judge only the first line | the two duplicate rows |
| G6 | the check exists but the deploy never calls it | all five end-to-end failing-case rows |
| G7 | an absent line treated as nothing to complain about | absent, empty, end-to-end absent |
| G8 | the count compared against the wrong number | the permitted row and the end-to-end control |
| G9 | **the guard's literal drifts from the builder** | the literal control, the permitted row, the end-to-end control |
| G10 | the builder's verdict *word* lies (1740b's G8) | the builder control only |
| G11 | the builder ignores the gate entirely | the builder control and the two wrong-host rows |

**11/11 graded on the `npm ci` tree. All 17 rows observed red. Restored byte-identical.** G9 is the pin working:
a wording drift fails the test, at build time, not a deploy.

**Kept in the record from 1740b:** one probe mis-declared by me (the rows were right), and one unreproduced
intermittent `GUARD_CONTROL` red, cause unestablished, on which the grader failed closed.

---

## 7 — Regression battery

| harness | `c3af3c1` | `1ee6629` | 1740c |
|---|---|---|---|
| `uid1740-write-gate-boot-verdict.mjs` | 11/11 | 13/13 | **13/13** |
| `r36-write-gate-matrix.mjs` | 8/8 | 8/8 | 8/8 |
| `r30-phase2-gate-matrix.mjs` | 37/37 | 37/37 | 37/37 |
| `uid1709-monthly-engagements-matrix.mjs` | clean | clean | clean |
| `uid1739-company-scope-matrix.mjs` | 25/25 | 25/25 | 25/25 |
| `uid1739-tamper-matrix.mjs` | 12/12 | 12/12 | 12/12 |
| `stage1-runtime-claims.mjs` | 0/1 | 0/1 | 0/1 — **pre-existing** on the deployed `b4940e1` (login 401) |

---

## 8 — Gaps, stated as gaps

**The GATE rows are only as broad as the paths the trigger drives.** In the refused boot the scan stops at
the first gate check, so the monthly job's gate — and automations', closings' and one-time advancement's —
is not consulted there. **The previous version of this section said the monthly job's gate "shares
`scheduledJobTarget`, which the four do exercise"; that is false when the gate refuses.** The four bypasses
in §3 are the concrete consequences, and the widening in §3 is the remedy, not built.

**The mock proves where the decision lets calls go, not what a real Odoo does.** It answers everything with
empty results and never steers a gate.

**The boot rows prove what the code prints for an environment, not what the deployed environment is.** That is
what the deploy check reads, from the real journal.

**`configured` still consults the fallback.** `hasOdooConfig()` checks `odooDatabase()`, so with `ODOO_DB`
unset the refusal code is `ODOO_DATABASE_UNAPPROVED` rather than `ODOO_CONFIG_INCOMPLETE`. The verdict is
right either way. Out of scope: it would alter the Odoo connection path.

**The exit-abort fix is unverified on the machine that aborted.** See §4.

**The shared derivation lives in a module named for scheduled jobs**, though it also serves the interactive
rejector. Behaviour unaffected.

---

## 9 — Found outside this round, not folded in

- **A failed listen is treated as a started server** (P1, separate lane). The verdict line prints PERMITTED
  even then; the guard's port-owner and EADDRINUSE checks catch it at deploy time, nothing on other restarts.
- **The Odoo status route reports the fallback**, so the client's write-capability flag is true while every
  write returns 403 (separate lane).
- **`stage1-runtime-claims.mjs` is red on the deployed tip** (login 401), before any UID 1740 commit.

---

## Provenance

Built by this lane throughout, sharing memory; I graded my own rows. The 1740c audit cleared the merge on the
condition that the claims be corrected, which this round does without a runtime change. The merge follows.
**The deploy is separate** and ends with the guard reading the real journal.
