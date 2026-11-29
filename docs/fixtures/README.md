# Regression-suite fixtures (R-10)

These two files make the four cited regression suites runnable from a clean clone:

- `docs/rbac-stage1-matrix.mjs`
- `docs/rbac-stage2-matrix.mjs`
- `docs/crm-hotfix-matrix.mjs`
- `docs/project-managerid-matrix.mjs`

Each suite spins up a loopback mock Odoo seeded from `odoo-fixture.json`, spawns the real
`server/index.js` against it on an isolated port/`DATA_DIR`/`SESSION_DIR`, and seeds its account roster
from `prod-accounts.json`. Every assertion is made over HTTP against the server (and, for writes, against
a recorded mutation ledger), never against rendered UI.

## Why these are synthetic (the R-1a question)

The suites originally read `odoo-fixture.json` and `prod-accounts.json` from a hard-coded scratch
directory on the author's machine. **Neither file was ever committed to any ref** (verified against the
full history), and both had been hand-passed outside the repo. By the time R-10 ran they no longer
existed on disk, so their contents were never opened.

The shape and character were established from how the four suites *consume* them:

- `odoo-fixture.json` → `{ users: [res.users…], projects: [project.project…], tasks: [project.task…] }`.
- `prod-accounts.json` → a JSON array of `{ name, email, roleKey }`, mapped into the account roster.
  The suites resolve each account to an Odoo user by `login =ilike email`, so every roster `email` here
  must match a `users[].login` in `odoo-fixture.json` exactly, **and must match the logins the four
  harness sources sign in with** — that three-way pairing is the contract, and it is what any
  replacement has to preserve (see R-26 below). The file is *named* `prod-accounts.json`,
  `server/data/*.json` is gitignored precisely to keep account records out of history, and the operator
  hand-passed the original — i.e. **it held real production data**, which is why it was never committed.

Per the R-10 brief, committing a file named `prod-accounts.json` that holds live records is the wrong
fix. So both fixtures here are a **synthetic replacement of the same shape**: invented projects and
tasks; invented staff identities since **R-26 (UID 1381)**; and invented partner labels — five of which
were invented from the start, and two of which only became so in **R-27**.

R-10's claim that the partners and client names were "invented" was **not true of all of them**. Two of
the seven were real client names, carried over like the staff identities were.

Until R-26 the staff identities were the one real thing left in these files. They had been carried over
on the reasoning that they were "no PII beyond what the repo already contains" — which kept six real
people and one firm-named admin address in a tracked file. They are now synthetic, on the reserved
domain `example.test`, and `docs/identity-leak-check.mjs` reports **0 hits on every channel** here.

**The identities were never confined to this directory.** The four harness sources hard-code the same
logins to sign in with, and `rbac-stage1-matrix.mjs` additionally keys expectations on display *names*,
so the roster, the Odoo fixture and those four files are one contract. R-26 changed all seven together;
changing the fixtures alone breaks sign-in with a 401.

**R-27 did the same for the client names, and they were not confined here either.** Which companies an
audit firm acts for is confidential in a way a staff address is not. Of the seven partner labels, the
operator confirmed **two real** (ids 104, 106) and **five invented** (105, 107–110). The two real ones
are now `Ov Bantry` and `ZYRO` — and, exactly as with the staff identities, most of their footprint was
outside this directory: 12 of 104's 17 occurrences and 5 of 106's 10 were in `rbac-stage2-matrix.mjs`.
The five invented labels were deliberately left untouched. **The substitution is exact-case**, and the
reason is recorded at the top of `docs/rbac-stage2-matrix.mjs` — do not relax it.

**What a green checker does and does not mean.** `identity-leak-check.mjs` is **email-derived**: it never
saw any client label, real or invented, and its verdict was unchanged by R-27. A green run says the
email-derived staff identities are absent from the files in its `SCOPE`. It says **nothing** about client
names — those rest on the operator's confirmation, not on a measurement. And the repository is not clean:
the staff identities remain in past commits (rewriting is unavailable — it would move the SHAs the audit
reports cite) and in other tracked files outside `SCOPE`. See `docs/branches/t1-r26-clean-fixtures.md`
and `docs/branches/t1-r27-clean-client-names.md` for the measured residue.

## Shape the suites require (why the values are what they are)

The suites hard-code specific ids, so the synthetic values are not free — they reproduce the structure
the assertions expect:

| entity | value | why |
|---|---|---|
| admin | `orgadmin@example.test`, roleKey `admin` | firm-wide exemption (`FIRM_WIDE_ROLE_KEYS`) → sees all 7 projects |
| managers | Robin (uid 41), Nima (uid 36), Sasha (uid 46) | managers scope to **owned** projects; own 2 / 2 / 3 = 7 |
| senior | Jules (uid 48) | scopes to owned ∪ assigned; owns 0, assigned 1 task → sees 1 |
| employees | Tavi (uid 45), Marlow (uid 50) | assigned 1 task each → see 1 project each |
| projects | 77, 76 (Robin); 79, 78 (Nima); 75, 74, 73 (Sasha) | fixed ids the suites pin as constants |
| partners | Ov Bantry (104), Anchor (105), ZYRO (106), + 4 more | 7 distinct clients → admin sees 14 contacts (7 companies + 7 people) |

The account→uid resolution, the manager-vs-owned scoping, and the built-in role capabilities
(`DEFAULT_ROLES` in `server/index.js`) are what the counts below fall out of. No `roles.json` is written
by the suites, so the built-in defaults are the contract.

## Running

From a clean clone, with dependencies installed by **`npm ci`** (not `npm install`: install re-sorts one key
in `package-lock.json`, which leaves the worktree dirty, and the graders that require a clean worktree —
`docs/uid1740-boot-verdict-probes.mjs`, `docs/deploy-boot-guard-write-gate.probes.mjs` — then refuse with
exit 3) and **no environment set**:

```bash
node docs/rbac-stage1-matrix.mjs
node docs/rbac-stage2-matrix.mjs
node docs/crm-hotfix-matrix.mjs
node docs/project-managerid-matrix.mjs
```

`CRM_FIXTURES` still overrides the fixture directory; `RBAC_APP` / `CRM_APP` / `PM_APP` still override
the app checkout under test (e.g. to run a suite against a parent worktree).

Loopback only — the live Odoo host (`144.21.58.183`) is never contacted; each suite aborts if it appears
in the environment. Run one suite per server boot (sign-in limiting is 20 per 15 min per IP).

## Reproduced counts (Node v24.11.1)

| suite | result |
|---|---|
| rbac-stage1 | 110/110 |
| rbac-stage2 | 78/78 |
| crm-hotfix | 132/132 |
| project-managerid | 26/26 |

Six branch documents cited `rbac-stage1 118/118`. With the committed synthetic roster it is **110**:
stage-1's group A makes two assertions per roster account, and this roster is the 7 identities the suites
reference rather than the original ~11-account production roster (11 − 7 = 4 accounts × 2 = the
8-assertion gap). The security properties asserted are identical; only the tally scales with roster size.
`rbac-stage2`, `crm-hotfix`, and `project-managerid` reproduce their cited counts exactly.

## `roster-reader-openpyxl.xlsx` (roster-reader round, 2026-09-19)

A **synthetic** roster (three people, one vacancy, `@uid-reader.test` addresses — no real names) written
by **openpyxl 3.1.5**. It is kept as a binary on purpose: openpyxl writes the workbook's sheet
relationships as ABSOLUTE part names (`Target="/xl/worksheets/sheet1.xml"`), and the roster reader at
`d61aac2` resolved those to a part that does not exist and read **every sheet as empty — zero people, no
error**. The same thing happened to the operator's real sheet when it was re-saved through openpyxl during
round 1a. This file is the committed reproduction (`P1`/`R1` in `docs/roster-reader-empty-read-matrix.mjs`);
do not regenerate it with a different writer, or it stops reproducing the defect.
