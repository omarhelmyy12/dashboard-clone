# tools/live — probes that read a REAL Odoo on purpose

These scripts exist to ask a real Odoo server a question no loopback mock can answer. The first two moved here from
`docs/` on 2026-09-22 (new CRM round 1a fix round, audit F1). Everything under `docs/` must only ever talk to a
loopback mock: `docs/odoo-loopback-census.mjs` enforces that, and the sweep (`docs/run-suites.mjs`) runs
nothing when it fails. A deliberately live probe cannot pass that check, so it does not live there.

- `live-readcheck.mjs`: a read-only probe for the T1.6-a questions.
- `odoo-ilike-cert.mjs`: certifies how real Odoo evaluates `=ilike` and `=`.
- `crm-handover-check.mjs` (round 7): the read-only check for the supervised CRM handover session and for round 7's
  pre-deploy read. Modes `stores` (file reads only, no credentials), `before`, `tag`, `after` (with `--partial` on a
  failure path) and `after-removal`. It imports no file-writing API.
- `crm-handover-cleanup.mjs` (round 7): removes exactly the Odoo records one recorded test handover created, and the
  `crm.tag` a template save creates on builds before round 7 (330b850, 2a72930). It is a dry run by default; applying needs `--apply --confirm <token>`,
  where the token is the one a dry run printed for the same, unchanged plan. It only ever ARCHIVES a contact, never
  deletes one, and it writes no dashboard store (only its own `--plan-out` file, outside `DATA_DIR`).
- `crm-switch-check.mjs` (the switch-over): the read-only checks of the CRM switch-over window. Modes `pre`,
  `reports`, `after-a`, `positions`, `eng3` and `screen` read files only (the stores, and the deployed tree's pure
  modules, which it imports: a check of what the deployed code does imports the deployed code); `eng3-odoo` makes
  Odoo reads only, through `crm-handover-check.mjs`'s read gate and credential guard, which it imports, so the two
  files are copied to the host together. It imports no file-writing API, and it prints ids, keys, counts, amounts and
  service-template names, never a person's name or email (the approved table and `accounts.json` carry both: they
  are read, never printed). Exit codes as the check above: 0, 1 a `FAIL` row, 2 refused, 3 the credential guard.
  `reports` also grades the percentages the Reports screen shows: each funnel stage's conversion against its counts,
  and the revenue-mix shares, printed as the screen rounds them. Their expectations are written down in the tool, not
  imported from the tree. `after-a` grades that no delivery row was added and no handover was started since the
  rollback copy. With `--expect-changed-records none|kind:id,...` it also grades that exactly those CRM records
  differ from the copy.
  `journal` (W6) reads two files only: the lines W6's grep selects from boot A's journal, against the same grep of
  the trial boot's log (B4), line for line. Both sides are normalised the same way (times, pids, ports, the data
  folder named by `--expected-data-dir` and `--actual-data-dir`, the stamps in backup file names). The one build/host
  difference it allows is written down in the tool: the monthly line's `source=process-environment.` in the trial
  against `source=environment-file.` on the host. Every expected line missing is a `FAIL`, and so is every journal
  line left over (`UNEXPECTED`). Which file is which is checked, not assumed: it refuses (exit 2), before any row,
  unless `--expected` holds exactly one monthly configuration line with `source=process-environment.` (the trial's)
  and a non-empty `--actual` exactly one with `source=environment-file.` (the journal's). So boot A's file given as
  both sides, or the two files swapped, is refused rather than passed or graded. An empty expected file is refused
  (exit 2); an empty actual file is graded (every trial line `FAIL`s, exit 1).
  It has no loopback-mock matrix yet: before the window it is rehearsed on the host's trial copy of the live stores
  (`docs/switch-over-runbook.md`, B4), and locally, end to end, by `tools/rehearse-switch-over.mjs` (committed with
  it; the runbook's F2a runs it on the frozen commit). That rehearsal starts real servers on a temp copy of the
  stores, bound to 127.0.0.1 only, with every password hash but its two trial accounts' replaced and every
  invitation and reset token nulled. It also runs `journal` on boot A's lines changed by hand (a count, the monthly
  state, the known difference reversed, boot A's file on both sides, each side empty): none may pass.
- `preload-loopback.mjs` (the switch-over): not a probe, and it talks to no host. It is loaded before a trial boot
  of `server/index.js` with `node --import` (Node 20.6 or later), and rebinds every TCP listen to 127.0.0.1:
  `server/index.js` listens with a port only, which binds every interface, and a trial boot runs on a copy of the
  live stores (password hashes, token hashes, names, emails). For each listen it prints
  `[loopback] listen bound to <address>:<port> (asked: ...)`, which is the check: the runbook's host trial (B4, B5)
  requires exactly one such line, for `127.0.0.1:5199`, and the rehearsal loads this same file (not a copy) and
  grades one per boot before any request. It reads and writes no file. It is copied to `$TOOLS` with the two CRM
  tools (runbook B3).

How to run the two CRM handover tools, step by step, is `docs/crm-first-handover-runbook.md`; the switch-over tool,
`docs/switch-over-runbook.md`.

**None is a test, and no sweep runs them.** They are live on purpose. For all of them:
- run one only with the operator's go-ahead, recorded in the round record, against a host you are entitled to read;
- never in a sweep: `docs/run-suites.mjs` runs `docs/*.mjs` only, and nothing under `docs/` may point at a real host;
- credentials come from the environment, never typed into a file. The first two refuse to start without `ODOO_URL`,
  `ODOO_DB`, `ODOO_USERNAME` and a secret, and never read a `.env` file. The two CRM tools are run on the host with
  `node --env-file=<the service's .env>` (Node 20.6 or later; never `source` the `.env`) and mirror the app's Odoo
  settings rules: the URL is `ODOO_URL`, else the app's fallback (server/index.js `odooDefaults`); the secret is
  `ODOO_PASSWORD` or `ODOO_API_KEY`; `ODOO_DB` is required and must equal `--expect-db`, because the write gate reads
  the raw value. They print the effective host and db and which setting names were present, never a value;
- they refuse every write method in their own RPC wrapper, before the network. The one exception is the cleanup's
  six planned calls (unlink tasks, milestones, stages and the project; archive the contact with exactly
  `{active: false}`; unlink the tag), which pass only in apply mode after the token matched;
- network text is reduced to an allowlist of printable characters, behind a stdout/stderr guard that exits 3 rather
  than print either secret in any representation. The CRM tools print ids, counts, model names, the host and db and
  the test names only: never a person's name or email.

**No Odoo delete without a confirmed Odoo backup.** Before `crm-handover-cleanup.mjs --apply`, or an Odoo
administrator's deletion by id, the operator takes or confirms a backup of the database and records its UTC time
(`docs/crm-first-handover-runbook.md`, OB1 and OB2). Stop if none can be confirmed.

**Tested against a mock only.** `docs/crm-handover-tools-matrix.mjs` proves both CRM tools against a loopback mock, on
the success path and every failure path, in the merge sweep. Copy them to the host from the merged commit and check
their `sha256sum` against the repository's before use.

**Neither Odoo host is a sandbox.** Run one only with the operator's go-ahead, against a host you are entitled to
read, and say so in the round record.
