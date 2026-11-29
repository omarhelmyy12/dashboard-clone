// ROLE-SPLIT MIGRATION MATRIX — the migration's gate, and every writer of the position.
//
// Change tree RSX_TREE (default: the checkout this file is in; round 1 was written against a38de65, round 2 against
// 8884fd2, round 4 against abe9320, the rebase onto a23a03c; round 5 is the rebase onto 330b850); base tree RSX_BASE
// (default D:/r51-base, which must be at the deployed 330b8502: docs/lib/role-split-trees.mjs stops otherwise). Every row runs on BOTH trees: the
// BASE first, then the CHANGE. One port, RSX_PORT (default 6040; lane 6040-6049). Odoo is a dead loopback port
// (http://127.0.0.1:9); no .env is read (DOTENV_CONFIG_PATH points at a file that does not exist). Every boot pins
// CRM_ROLLOUT (round 4, below); nothing is inherited from the shell. Every scratch path is deleted at the end.
//
// Row classes: NEW = must fail on base (the behaviour does not exist there). NR = no-regression, passes on both.
// CTL = a control: it certifies the fixture or the premise of another row and cannot fail by construction (or
// can fail only for a reason named in its header line); it is not evidence about the change. The grading uses
// the ROUND 2 table (PRED2); the round-1 table (PRED) is kept verbatim as history and printed beside it.
//
// Grading is on EFFECTS: store files re-read from disk, resolved sets from GET /integrations/odoo/accounts as
// the Administrator, sessions on disk, audit-log.json, and what a cookie / a sign-in / a reset link can still
// do. Status codes appear only beside an effect.
//
// Exit 0 only if every CHANGE row passes and the BASE fails exactly the rows predicted to fail on it.
// Exit 1 otherwise; exit 2 if the suite could not look (a server did not come up, or was not ours).
//
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════
// PREDICTIONS — written BEFORE the first run, from reading `git diff 9c8e896 a38de65 -- server shared src`
// and the base server. Not edited after running; a miss is recorded beside its prediction as "MISS:".
// Class: NEW = must fail on base (the behaviour does not exist there). NR = no-regression, passes on both.
//        REG = a no-regression row I predict the CHANGE BREAKS (base PASS, change FAIL) — a finding.
// Columns: predicted BASE / CHANGE.
//
// GATE (one store, six boots: no variable, no variable, wrong hash, right hash, no variable + writers, read)
//   G01 NEW  FAIL/PASS  boot 1 prints "[role-split] NOT APPLIED: plan <64 hex>" and no refusal. Base has no step.
//   G02 NEW  FAIL/PASS  its summary is "20 position row(s), 22 account(s) positioned, 2 kept on their current
//                       row, disable #16" (#1 admin and #16 company-less are the two kept).
//   G03 NR   PASS/PASS  boot 1 leaves accounts.json and role-migrations.json byte-identical to the seed. Only
//                       roles.json is rewritten by the startup repair (saveRoles() every boot; on the change tree
//                       the UID 1537 full-access repair also adds receiveApprovalNotices to the admin/ceo rows).
//   G04 NR   PASS/PASS  boot 2 (no variable) leaves all three stores byte-identical to boot 1's output: the
//                       repair is idempotent and a NOT APPLIED boot writes nothing.
//   G05 NEW  FAIL/PASS  boot 2 prints the same plan hash as boot 1 (stable plan).
//   G06 NEW  FAIL/PASS  wrong hash => "REFUSED, nothing changed" naming the wrong value and the live hash.
//   G07 NR   PASS/PASS  ...and the three stores are byte-identical, no role-split backup exists.
//   G08 NEW  FAIL/PASS  right hash => "[role-split] APPLIED:".
//   G09 NEW  FAIL/PASS  role-migrations.json records the id and keeps the 12 earlier ids.
//   G10 NEW  FAIL/PASS  exactly two backups labelled pre-<id> (accounts, roles), sha256 = the pre-images.
//   G11 NEW  FAIL/PASS  audit-log.json gains a "roles" entry (plan hash, 20 rows, 22 accounts) and a "security"
//                       entry (#16 active -> disabled).
//   G12 NEW  FAIL/PASS  #16 on disk: status disabled, statusBeforeDisable active, disabledAt set, and every
//                       invite/reset token field (seeded live) null.
//   G13c NR  PASS/PASS  CONTROL: #16's seeded reset link validates (200) at boot 1, so G13 is not vacuous.
//   G13 NEW  FAIL/PASS  after the apply the same link is refused (400): the token was really cleared.
//   G14 NEW  FAIL/PASS  accounts.json: the 22 staff carry positionKey = own title in own company; #1, #16 none.
//   G15 NEW  FAIL/PASS  roles.json: the 13 legacy rows unchanged; exactly the 20 expected keys added, each with
//                       positionOf {company,title,template} and capabilitySchemaVersion 1.
//   G16 NEW  FAIL/PASS  each HELD row's actions = the set its holders resolved to before the apply (boot 1).
//   G17 NEW  FAIL/PASS  each UNHELD row's actions = its template alone (hard-coded here, not imported).
//   G18 NR   PASS/PASS  the apply changes no one's resolved set on its own tree (boot 1 vs apply boot), all 24.
//                       (Vacuous on base, where nothing is applied; it is the "structure, not access" row.)
//   G19 NEW  FAIL/PASS  vs the DEPLOYED server (base tree, same seed), every account but #16, by name: nothing
//                       lost; the only gain is receiveApprovalNotices, for exactly #1, #2 Evander, #13, #14, #17, #18.
//   G20 REG  PASS/FAIL  #16 vs deployed: gains nothing. PREDICTED FAIL on change: #16 stays on the legacy path
//                       (no company) and its template partnerships_operations now carries receiveApprovalNotices,
//                       so it gains it. Disabled today, but decision 7 makes it re-enable-able, and decision 5
//                       names only today's recipients plus Evander.
//   G21 NEW  FAIL/PASS  boot 5 prints "applied: 20 position row(s); 22 account(s) on their own position row;
//                       0 naming a row that does not exist."
//   G22 NR   PASS/PASS  boot 5 writes nothing to the three stores (the applied store is stable).
//
// REFUSALS (fresh store each; boot without, then with the printed hash)
//   RA1 NEW  FAIL/PASS  #4 Mortimer with roleKey "manager" (title Sr. Tax Associate, template staff_senior):
//                       the plan line says "would be REFUSED" naming kozman "Sr. Tax Associate" and #4 (his base
//                       is SENIOR + the manager row = 16 vs 11 for the other three).
//   RA2 NEW  FAIL/PASS  applying with that plan's hash still refuses ("REFUSED, nothing changed", same reason).
//   RA3 NR   PASS/PASS  ...stores byte-identical, ledger without the id, no backups.
//   RB1 NEW  FAIL/PASS  #16 given companyId 1: the plan line names #16 as not the dormant company-less account.
//   RB2 NEW  FAIL/PASS  applying with that hash refuses naming #16.
//   RB3 NR   PASS/PASS  ...stores byte-identical, ledger without the id, #16 still active.
//
// ROLLBACK
//   R1 — accounts.json read-only (fs.chmodSync 0o444) for the apply boot, attribute restored afterwards:
//   K1  NEW  FAIL/PASS  the apply boot prints "FAILED and ROLLED BACK".
//   K2  NR   PASS/PASS  accounts.json byte-identical (its write failed; nothing else can touch it).
//   K3  REG  PASS/FAIL  roles.json byte-identical. PREDICTED FAIL on change: saveRoles() lands first (33 rows on
//                       disk), then saveAccounts() fails; rollBack() copies the accounts backup FIRST, onto the
//                       read-only accounts.json — CopyFile refuses a read-only destination — and the same try
//                       block then never restores roles.json. The log says "RESTORING THE BACKUPS FAILED".
//   K4  NR   PASS/PASS  role-migrations.json does not record the id.
//   K5  NEW  FAIL/FAIL  after the attribute is restored, the next no-variable boot plans cleanly (NOT APPLIED, no
//                       refusal). PREDICTED FAIL on change as K3's consequence: the 20 position rows left on disk
//                       make the plan refuse ("a stored row already uses the position key ..."), so the approved
//                       apply can never run again until roles.json is restored by hand. Base: no line.
//   R2 — roles.json read-only for the apply boot:
//   K6  NEW  FAIL/PASS  "FAILED and ROLLED BACK".
//   K7  NR   PASS/PASS  both stores byte-identical, ledger without the id (roles was never written; the accounts
//                       copy-back rewrites identical bytes).
//   R3 — a write that lands but re-reads differently (an unpositioned account #25 whose stored status carries a
//        U+202E; the store sink strips it on save, so the verify step sees status "invited" vs planned):
//   K8  NEW  FAIL/PASS  "FAILED and ROLLED BACK (the re-read differs from the plan" and "both stores restored".
//   K9  NR   PASS/PASS  both stores byte-identical to before, ledger without the id.
//   K10 NEW  FAIL/PASS  the next no-variable boot plans cleanly (NOT APPLIED, no refusal).
//
// WRITERS on the split store (gate store after the apply, boot 5; the Administrator writes)
//   WA1 NEW  FAIL/PASS  invite "Brand & Partnerships Executive" at Kozman, template brand_partnerships: stored
//                       positionKey kozman.brand_and_partnerships_executive.
//   WA2 NEW  FAIL/PASS  ...resolves to exactly the brand_partnerships template (5, no manageMembers). Base: 8
//                       (template + the shared operations row: addLead, manageMembers, manageClientContacts).
//   WA3 NR   PASS/PASS  the same title with template crm_executive: no position (template differs); resolves as
//                       before the split: crm_executive + operations row = 15.
//   WA4 NR   PASS/PASS  a Kozman-only title ("Tax Associate") invited at Benchmark: no position; 5.
//   WB1 NEW  FAIL/PASS  PUT #7 Harlan to "Sr. Tax Associate" + staff_senior: positionKey kozman.sr_tax_associate,
//                       roleKey senior.
//   WB2 NR   PASS/PASS  ...and #7 resolves exactly as #3 (a Sr. Tax Associate) does (11).
//   WB3 NEW  FAIL/PASS  a rename-only PUT on #9 keeps positionKey kozman.tax_associate.
//   WB4 NR   PASS/PASS  PUT #8's title to "Sr. Tax Associate" but keep staff_basic: no position; still 5.
//   WB5 NEW  FAIL/PASS  PUT #10 to Benchmark as "Accountant": positionKey benchmark.accountant.
//   WC1 NEW  FAIL/PASS  roster reconciliation (the tree's own module) creates Marisande Somerset, K, "Sr. Executive -
//                       Strategic Partnerships & Executive office": positionKey
//                       kozman.sr_executive_strategic_partnerships_and_executive_office.
//   WC2 NEW  FAIL/PASS  ...resolves to exactly crm_executive (13; no manageMembers, no manageClientContacts).
//                       Base: 15.
//   WD1 NR   PASS/PASS  the same on an UNSPLIT store: positionKey null.
//   WD2 NR   PASS/PASS  ...resolves as today: crm_executive + operations row = 15.
//
// DISABLE / ENABLE (gate store, boot 5)
//   D06c NR  PASS/PASS  CONTROL: a reset link the Administrator issues to Hester validates (200) before the disable.
//   D01 NEW  FAIL/PASS  the Administrator disables #13 Hester: disk status disabled, statusBeforeDisable active.
//   D02 NEW  FAIL/PASS  her session files are gone from SESSION_DIR (>=1 before, 0 after).
//   D03 NEW  FAIL/PASS  her live cookie gets 401 on /me.
//   D04 NEW  FAIL/PASS  her sign-in is refused (401).
//   D05 NEW  FAIL/PASS  audit-log.json: a security entry, #13 active -> disabled, actor #1.
//   D06 NEW  FAIL/PASS  the reset link issued before the disable no longer validates (400).
//   D07 NEW  FAIL/PASS  enable: disk status active, sign-in 200 again, an "enabled" audit entry.
//   D08 NEW  FAIL/PASS  her PRE-disable cookie is still refused after the enable (destroyed, not suspended).
//   D09c NR  PASS/PASS  CONTROL: Monique holds manageMembers (through the fixture operations row), so D09 is the
//                       Administrator-only check and not the outer capability gate.
//   D09 NEW  FAIL/PASS  Monique disabling #14 => 403 ADMINISTRATOR_ONLY. Base: the route is undeclared, so she gets
//                       the default-deny 403 SCOPE_FORBIDDEN_WRITE instead.
//   D10 NR   PASS/PASS  ...and nothing changed: #14 active on disk, his session 200, no audit entry for #14.
//   D11 NEW  FAIL/PASS  the Administrator disabling #1 => 400; #1 active; the admin session still 200. Base: 404.
//   D12 NEW  FAIL/PASS  a reset token planted on the DISABLED #16 (a state no route produces; e.g. a restored
//                       backup) neither validates nor completes (400/400), and #16's password is unchanged.
//                       Base: #16 is active there, so the link works and the password changes.
//
// WRITER DISAGREEMENT (fresh store: #24 Naylor, title "Junior Accountant", template staff_senior, sole holder)
//   MM1 NEW  FAIL/PASS  the migration applies and puts #24 on benchmark.junior_accountant with his own set (11):
//                       planRoleSplit positions by title alone and never compares the account's template.
//   MM2 NEW  FAIL/FAIL  a rename-only PUT keeps his positionKey. PREDICTED FAIL on change: positionKeyForAccount
//                       requires position template == account template, so the PUT writes null — two writers of
//                       positionKey disagree on the same, unchanged account.
//   MM3 REG  PASS/FAIL  a new Benchmark "Junior Accountant" invited with staff_basic resolves to the staff_basic
//                       set + its legacy row (5), as on base. PREDICTED FAIL on change: she lands on the row
//                       seeded from #24's senior set and gets 11 (assignEmployees, approveTaskCompletion, ...).
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════
//
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════
// ROUND 2 PREDICTIONS (8884fd2) — written BEFORE the first round-2 run, from `git show 8884fd2`, the change
// tree's server at 8884fd2, the round-1 author and skeptic reports, and the base server. Not edited after the
// run; misses go in the separate ROUND 2 MISSES block below, with their explanation.
// Columns: predicted BASE / CHANGE. Every row listed; "as r1" = same prediction and same test as round 1.
// Rows whose TEST changed say how; rows whose PREDICTION changed say why.
//
// GATE (one store; boots 1, 2, 3, 4, 4b (new), 5, 6 (roster read), 7 (new, Managing Partner repair))
//   G01 NEW  FAIL/PASS  as r1.
//   G02 NEW  FAIL/PASS  as r1 (the 22 gate holders all carry their position's template, so 22 / 2 kept).
//   G03 NR   PASS/PASS  TEST CHANGED: boot 1 leaves accounts.json byte-identical; the ledger keeps the 12 seed
//                       ids, lacks the role-split id, and gains nothing except "2026-09-receive-approval-notices"
//                       (8884fd2's one-shot migration runs on the first boot of the change tree and is recorded;
//                       base gains nothing). As written in r1 ("ledger byte-identical") it would now be red.
//   G03b NEW FAIL/PASS  boot 1 (unsplit store): the ledger records 2026-09-receive-approval-notices; on disk the
//                       stored coo row carries receiveApprovalNotices and the hr_head row does not; #17 (coo)
//                       resolves WITH it and #16 (hr_head, same template) WITHOUT it. Base: none of it.
//   G04 NR   PASS/PASS  as r1 (the one-shot is recorded at boot 1, so boot 2 writes nothing).
//   G05 NEW  FAIL/PASS  as r1.
//   G06 NEW  FAIL/PASS  as r1; RELABELLED: a made-up hash is refused by any check; the stale approval is ST1.
//   G07 NR   PASS/PASS  as r1.
//   G08-G12 NEW FAIL/PASS as r1.
//   G13c CTL PASS/PASS  TEST CHANGED: #16's seeded reset link (200) AND seeded invite link (200) both work at
//                       boot 1, so G13 and G13e are not vacuous.
//   G13 NEW  FAIL/PASS  as r1; RELABELLED: the 400 comes from the disabled status; the clearing is G12 (disk)
//                       and G13e (effect).
//   G13e NEW FAIL/PASS  boot 4b: the Administrator re-enables #16; #16 is active on disk and its pre-apply reset
//                       link (400) and invite link (404) stay dead: the apply cleared them, not just the status.
//                       Base: the status route does not exist (404), #16 was never touched, both links 200.
//   G14 NEW  FAIL/PASS  as r1.
//   G15 NEW  FAIL/PASS  as r1.
//   G15L NEW FAIL/PASS  the two Managing Partner rows are stored locked:true and equal full access (38 names,
//                       no resetPassword); the other 18 position rows locked:false. Base: no rows.
//   G16 NEW  FAIL/PASS  as r1; RELABELLED self-referential (rows and "before" come from the same tree; G19 is the
//                       independent check).
//   G17 NEW  FAIL/PASS  TEST CHANGED: the hand copy of the templates is updated to 8884fd2 (partnerships_
//                       operations no longer carries receiveApprovalNotices; the unheld Benchmark Head of P&O row
//                       must equal it). RELABELLED: a hand copy of the change tree's own templates.
//   G18 NR   PASS/PASS  as r1.
//   G19 NEW  FAIL/PASS  as r1 (#17's receiveApprovalNotices now comes from the stored coo row, not the template:
//                       same gainers #1,#2,#13,#14,#17,#18).
//   G20 NR   PASS/PASS  PREDICTION CHANGED (r1 REG PASS/FAIL): #16 (disabled, split store) gains nothing vs the
//                       deployed figures: the template no longer carries receiveApprovalNotices and the hr_head
//                       row never did.
//   G20u NR  PASS/PASS  #16 on the UNSPLIT store (boot 1) vs deployed: gains nothing. (Base: it IS the deployed
//                       figure, so this can only fail on the change tree.)
//   G20e NR  PASS/PASS  #16 RE-ENABLED on the split store (boot 4b) vs deployed: gains nothing, status active.
//                       (Base: never disabled; the same comparison trivially holds.)
//   G21 NEW  FAIL/PASS  as r1.
//   G22 NR   PASS/PASS  as r1 (the Managing Partner rows already equal full access, so the boot-5 repair writes
//                       nothing).
//
// WRITERS (boot 5) — as r1: WA1 NEW F/P, WA2 NEW F/P, WA3 NR P/P, WA4 NR P/P, WB1 NEW F/P, WB3 NEW F/P,
//   WB4 NR P/P, WB5 NEW F/P, WC1 NEW F/P, WC2 NEW F/P, WD1 NR P/P, WD2 NR P/P.
//   WB2 NR   PASS/PASS  TEST CHANGED: #7 is compared with a hand-computed set (staff_senior + the fixture's senior
//                       row = 11), not with #3, who sits on the same row (equal by construction).
//
// DISABLE / ENABLE (boot 5)
//   D06c CTL PASS/PASS  as r1.   D01, D02, D04, D05, D06, D07, D08 NEW FAIL/PASS as r1.
//   D03 NEW  FAIL/PASS  as r1; RELABELLED: it passes on the status check alone; session destruction is D02/D08.
//   D06e NEW FAIL/PASS  after the ENABLE, Hester's reset link issued before the disable still fails to validate
//                       (400) and to complete (400), password unchanged: the disable cleared it. Base: 200/200.
//   D09c CTL PASS/PASS  as r1.   D10 NR PASS/PASS as r1.
//   D09 NEW  FAIL/PASS  as r1; RELABELLED: base fails by CODE only (default-deny 403); the effect (D10) is the same.
//   D11 NEW  FAIL/PASS  as r1; RELABELLED: base fails by CODE only (404); #1 stays active on both.
//   D12 NEW  FAIL/PASS  as r1.
//   DI0c CTL PASS/PASS  an invite link the Administrator retrieves (POST /accounts/:id/invite-link) for a new
//                       invitee validates (200) before anything is disabled.
//   DI1 NEW  FAIL/PASS  the Administrator disables that invitee: disk disabled (was invited), 4 invite fields
//                       null, the link 404. Base: 404 on the status route, link 200.
//   DI2 NEW  FAIL/PASS  re-enabled, the invitee is "invited" again on disk and the OLD link is still dead (GET
//                       404, complete 404): the disable cleared the token. Base: link 200 / complete 200.
//   DI3 NEW  FAIL/PASS  an invite token planted on the disabled #16 (beside D12's reset token): GET 404,
//                       complete 404, #16 still disabled, password unchanged (liveInvite refuses a disabled
//                       account). Base: #16 is active: 200/200, #16 active with a new password.
//   DH1 NEW  FAIL/PASS  the Administrator disables #12; Halden (#18, manageMembers, not the Administrator) re-invites
//                       #12 -> 409 ACCOUNT_DISABLED, and his invite-link request -> 400; #12's stored record is
//                       unchanged by both (still disabled, no invite token) and #12's sign-in is 401.
//                       Base: the disable 404s, #12 stays active, Halden's invite is 400 (active), sign-in 200.
//
// MANAGING PARTNER (boot 7, new): the Managing Partner rows hand-drifted on disk before the boot (kozman: minus
//   customizeKpis, plus resetPassword; benchmark: minus viewEmailCenter).
//   MP1 NEW  FAIL/PASS  after the boot both rows are back to exactly full access (38, no resetPassword), still
//                       locked, and Halden resolves to full access. Base: no rows.
//   MP2 NEW  FAIL/PASS  the Administrator's PUT /roles on each Managing Partner row -> 403/403, roles.json
//                       byte-identical, Halden still full access. Base: 404/404 (no rows).
//   MP2c NEW FAIL/PASS  CONTROL for MP2 on the change tree: the Administrator's PUT on an UNLOCKED, unheld position
//                       row (benchmark.business_operations_executive, minus viewInsights) -> 200 and the row is
//                       saved, so MP2's 403 is the lock. Base: 404 (the row does not exist).
//
// REFUSALS — RA1 NEW F/P, RA2 NEW F/P, RA3 NR P/P, RB1 NEW F/P, RB2 NEW F/P, RB3 NR P/P: as r1.
//   RC1 NEW  FAIL/PASS  UID1723_BENCHMARK_COMPANY_ID unset: the plan line says it would be REFUSED because the
//                       Kozman and Benchmark company ids are not both configured.
//   RC2 NEW  FAIL/PASS  applying with that plan's own hash refuses the same way.
//   RC3 NR   PASS/PASS  stores byte-identical, ledger without the id, 0 backups.
//   ST1 NEW  FAIL/PASS  STALE APPROVAL: rehearse (hash H1), the Administrator then changes #12's title through
//                       PUT, apply with H1 -> "REFUSED, nothing changed" naming H1 and a DIFFERENT live hash.
//   ST2 NR   PASS/PASS  ...stores byte-identical to the post-PUT state (#12's new title is on disk, so the
//                       change really happened), 0 backups, not recorded, 0 positionKeys, #16 active.
//   ST3 NEW  FAIL/PASS  the next rehearsal prints exactly the live hash the refusal named (not H1).
//
// ROLLBACK (graded by the stores' sha256 against the pre-apply images; the line only has to tell the truth)
//   K1 NEW  FAIL/PASS  TEST CHANGED: accounts.json read-only. "FAILED and ROLLED BACK (the account store could
//                       not be written" ; accounts.json = pre (line: unchanged); roles.json = pre (line:
//                       restored); ledger without the id. Base: no line.
//   K2 CTL  PASS/PASS  RELABELLED CONTROL (read-only through the boot: cannot change): accounts.json unchanged;
//                       plus no stray .tmp from the atomic write in DATA_DIR.
//   K3 NR   PASS/PASS  PREDICTION CHANGED (r1 REG PASS/FAIL): roles.json byte-identical — each store is now
//                       restored on its own, so the failed accounts copy-back no longer skips roles.json (and
//                       the atomic write never touches the read-only file).
//   K4 NR   PASS/PASS  as r1.
//   K5 NEW  FAIL/PASS  PREDICTION CHANGED (r1 NEW FAIL/FAIL) and TEST TIGHTENED: the next boot prints NOT
//                       APPLIED with the SAME plan hash as the rehearsal and no refusal (the approval still fits).
//   K6 NEW  FAIL/PASS  TEST CHANGED: roles.json read-only. "FAILED and ROLLED BACK (the role store could not be
//                       written"; accounts.json = pre (line: unchanged); roles.json = pre (line: unchanged).
//   K7 CTL  PASS/PASS  RELABELLED CONTROL: both stores byte-identical, not recorded (nothing is written before the
//                       failing roles write; this fails only if the write order changes).
//   K8 NEW  FAIL/PASS  TEST CHANGED: re-read differs (#25's U+202E status). "FAILED and ROLLED BACK (the re-read
//                       differs from the plan"; accounts.json = pre (line: restored); roles.json = pre (line:
//                       restored); not recorded.
//   K9 NR   PASS/PASS  as r1.
//   K10 NEW FAIL/PASS  TEST TIGHTENED: NOT APPLIED with the SAME plan hash, no refusal.
//   KL1 NEW FAIL/PASS  role-migrations.json read-only for the apply boot: "FAILED and ROLLED BACK (the migration
//                       ledger could not be written"; accounts.json = pre (line: restored); roles.json = pre
//                       (line: restored); ledger = pre; no role-split audit entry. Base: no line.
//   KL2 NR   PASS/PASS  THE RUNNING SERVER after that rollback: GET /accounts shows 0 positionKeys and #16 active;
//                       then an ordinary rename (PUT #3) and a role write (create + delete a custom position)
//                       leave 0 positionKeys, #16 active and 0 position rows on disk, the roles equal to the
//                       pre-apply roles; the three writes 200/200/200 and #3's new name on disk (non-vacuous).
//   KL3 NEW FAIL/PASS  with the attribute restored, the next boot prints NOT APPLIED with the SAME plan hash, no
//                       refusal (a rename and a create+delete change nothing the hash reads).
//   KL4 NEW FAIL/PASS  and applying that same hash now succeeds: APPLIED, ledger records the id, 22 positioned.
//
// WRITER DISAGREEMENT (#24 Naylor, "Junior Accountant", template staff_senior, sole holder) — REDEFINED to 8884fd2's
//   rule (a position is held only when its template is the account's own):
//   MM1 NEW  FAIL/PASS  PREDICTION + TEST CHANGED: the plan counts him as kept ("21 account(s) positioned, 3 kept"),
//                       the apply succeeds, #24 has no positionKey on disk, and the audit's assignments omit him.
//   MM1b NEW FAIL/PASS  #24 resolves as before the apply (his 11, staff_senior + senior row), and
//                       benchmark.junior_accountant is the staff_basic template alone (5). Base: no row.
//   MM2 NR   PASS/PASS  PREDICTION + TEST CHANGED (r1 NEW FAIL/FAIL): a rename-only PUT keeps his positionKey null
//                       and his set 11.
//   MM3 NR   PASS/PASS  PREDICTION CHANGED (r1 REG PASS/FAIL): a new staff_basic Benchmark Junior Accountant
//                       resolves to 5 (on the change tree she sits on the template-seeded row).
//
// EDGE (new scenario: gate seed + #13 allow viewInsights, #14 deny editTaskPriority, #25 a client account,
//   #26 "Audit Intern" (a title with no position), #27 Benchmark "Sr. Accountant <U+2013> Team Leader",
//   staff_oversight)
//   E1 NEW  FAIL/PASS  the plan says "20 position row(s), 23 account(s) positioned, 4 kept on their current row,
//                       disable #16" and the apply succeeds.
//   E2 NEW  FAIL/PASS  #27 (en dash) holds benchmark.sr_accountant_team_leader, resolves as before, the row = her set.
//   E3 NR   PASS/PASS  #25 (client) and #26 (no position) keep byte-identical stored records and their sets.
//   E4 NEW  FAIL/PASS  the per-account overrides survive and are NOT written onto the rows: kozman.tax_supervisor
//                       lacks viewInsights while Hester holds it; kozman.tax_manager has editTaskPriority while
//                       Fenwick lacks it; both overrides unchanged on disk.
//   E5 NEW  FAIL/PASS  a Tax Supervisor invited after the split sits on kozman.tax_supervisor and resolves to
//                       staff_oversight + the fixture manager row, WITHOUT Hester's viewInsights. Base: no position.
//   E6 NEW  FAIL/PASS  an invite with an EM dash title at Benchmark ("Sr. Accountant <U+2014> Team Leader",
//                       staff_oversight) is stored on benchmark.sr_accountant_team_leader. Base: null.
//
// Round-2 summary of predictions: CHANGE all PASS. BASE fails exactly the NEW rows.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════
//
// ROUND 3 (the builder, after the round-2 checkers; the builder's commit on top of 8884fd2). One deliberate
// behaviour change touches this suite: the invite-link route now answers a DISABLED account 409 ACCOUNT_DISABLED
// (it said 400 "already active"). DH1's link half is changed from 400 to 409 to match; its effect halves (record
// unchanged, disabled, no token, sign-in 401) are unchanged. First observed as a miss on the round-3 fix tree
// (got "link 409"), then this row was edited, then re-run. Predictions for every other row are unchanged.
//
// ROUND 3b (the operator's company check): the plan now reads a roster sheet (every role-split suite passes one built
// from its own store, docs/lib/role-split-roster.mjs) and its summary line ends ", roster sheet N people". G02 and E1
// compare that line exactly, so their wanted text gains the count; first observed as two misses on e169d2e (got the
// same text plus the count), then these two rows were edited, then re-run. The sheet check itself is graded by the
// authority suite's R rows.
//
// ROUND 2 MISSES (recorded after the runs, separately from the predictions above): NONE. Two full runs
// (ports 6040 and 6045): CHANGE 100/100, BASE red on exactly the 68 NEW rows, identical verdicts, exit 0.
//
// ROUND 2 MUTANTS (scratch copies of the change tree, node_modules by junction; predictions written first;
// every mutant replacement asserted to match exactly once). CHANGE rows that turned red, each exactly as predicted:
//   X1  a plan hash constant; b rollBack keeps the split in memory; c row base includes the holder's overrides;
//       d the status route clears no token             -> ST1 ST2 ST3 | KL2 KL3 KL4 | E4 E5 | D06e DI1 DI2
//   X2  e liveInvite ignores disabled; f no 409 on re-invite; g the apply clears no token; h the P&O template keeps
//       receiveApprovalNotices; i Managing Partner rows unlocked; m a ledger failure is ignored
//                                                        -> DI3 | DH1 | G12 G13e | G03b G17 G20 G20u G20e |
//                                                           G15L MP1 MP2 | KL1 KL2 KL3 KL4
//   X3  j the full-access repair ignores Managing Partner rows; k rollBack copies nothing and claims "restored";
//       l the planner ignores the template rule     -> MP1 MP2 | K1 K3 K5 K8 K9 K10 KL1 | MM1 MM1b MM3
//   (k leaves KL2-KL4 green by design: the ordinary writes in KL2 rewrite disk from the restored memory; l leaves
//   MM2 green: the rename PUT drops #24 to null either way.) BASE unchanged in every mutant run.
//
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════
// ROUND 4 (the role split rebased onto main a23a03c, the new CRM, live as a23a03c9; change tree abe9320) — written
// BEFORE the first round-4 run, from the review synthesis (M4), the merged shared/company-role-model.mjs and
// server/role-split.mjs, and the base server at a23a03c. Not edited after the run; misses go in ROUND 4 MISSES.
//
// WHAT CHANGED UNDER THIS SUITE. The CRM added six capabilities: crmPipeline, crmFull, crmStartWork, crmSign (the
// four every CRM position holds) and crmHandover, crmAssignPm (only the two assigning positions). The templates
// grant them: crm_executive and brand_partnerships the four; partnerships_operations and business_operations all
// six; company_ceo the four. The server hides all six on GET /accounts from every account but the exact
// Administrator until CRM_ROLLOUT=all (crmVisibleCapabilities). This suite reads access from that page, so before
// this round every "access unchanged" row (G18, G19, G20*) compared sets with the CRM keys stripped and could not
// see a lost one, and G16 (a raw stored row against a stripped page set) failed on the correct tree.
//
// THE PIN. childEnv deletes every inherited CRM_* variable and sets CRM_ROLLOUT=all, so the page shows the raw
// resolved set and no shell decides a verdict. One separate pass (VISIBLE, below) pins CRM_ROLLOUT=admin, the live
// setting today, and asserts only the visible no-regression.
//
// THE HAND COPIES now follow the merged model: ALL 45 names; crm_executive 17 and brand_partnerships 9 (+ the four);
// partnerships_operations 21 and business_operations 12 (+ the four + crmHandover, crmAssignPm); company_ceo = FULL
// = ALL minus resetPassword, crmHandover, crmAssignPm = 42. The suite stops (exit 2) if a copy is not that size.
//
// BASE is now D:/r50-base at a23a03c (it was D:/r45-dd at 9c8e896). Where the CRM changed the base's behaviour:
//   WA3, WD2 NR   crm_executive + the operations row: 15 becomes 19 on BOTH trees (the template's four CRM keys,
//                 visible under the pin). Still PASS/PASS.
//   WA2 NEW       base figure 8 becomes 12 (brand_partnerships 9 + the operations row's manageMembers,
//                 manageClientContacts, addLead); the change wants 9 (was 5). Still FAIL/PASS.
//   WC2 NEW       base figure 15 becomes 19; the change wants 17 (was 13). Still FAIL/PASS.
//   G19 NEW       the deployed figures now carry the CRM keys of #1 (6), #15 (6), #17 (6), #18 (4) and the change
//                 must keep each one. Base still FAIL (compared with itself, nobody gains receiveApprovalNotices,
//                 which a23a03c does not have).
//   G20, G20u, G20e NR  #16's figures now include its six CRM keys on both trees (partnerships_operations template,
//                 legacy path, the unstamped hr_head row). Still "none" on both.
//   G15L, MP1, MP2 NEW  full access is 42 names, not 38. Base still FAIL (no position rows).
//   No other base prediction changes: the CRM added no role migration and no boot write to the three stores, and
//   every other route this suite calls on the base answers as it did at 9c8e896.
//
// Rows whose TEST changed (prediction unchanged):
//   G01        the note carries the refusal text when there is one, so a refused plan names its accounts in the report.
//   G02, E1    the summary is matched up to "roster sheet N people" and no further, so a clause appended after it
//              (M1 proposes "access changes N; CRM keys carried for M account(s)") cannot change these rows.
//   G15L, MP1, MP2   "(38)" is now "(42)".
//   G16        the holders' page sets are raw under the pin, so the comparison now covers the CRM keys.
//   G17        the hand copy is the merged model's templates.
//   WA2, WA3, WC2, WD2   wanted counts as above.
//
// NEW ROWS
//   G00c CTL  PASS/PASS  CONTROL for the pin: boot 1 prints "[crm] rollout=all" and the page shows #1 6 CRM keys, #15 6,
//                        #16 6, #17 6, #18 4 (the sets a lost key would be missing from). Fails only if the pin did
//                        not take.
//   G16c NEW  FAIL/PASS  roles.json on disk after the apply: each of the 10 CRM position rows (Managing Partner, Head of
//                        P&O, Sr. Executive, Brand & Partnerships, Business Operations, at both companies) holds every
//                        CRM key its template grants (4 or 6), named per row. Read raw from disk, so no rollout setting
//                        can hide a missing key. Base: no rows ("missing" x10).
//   VISIBLE pass (a fresh gate store; CRM_ROLLOUT=admin pinned; boot 1 plans, boot 2 applies with that hash):
//   VA0 CTL   PASS/PASS  CONTROL for the admin pin: the boot prints "[crm] rollout=admin"; #1 shows its 6 CRM keys; none
//                        of the other 23 shows any. Fails only if the pin did not take.
//   VA1 NR    PASS/PASS  the apply changes nobody's VISIBLE set (24, by name). CHANGE wants "APPLIED; 0 of 24"; the base
//                        has no role-split step and wants "no role-split step; 0 of 24", so a change tree that refused
//                        cannot pass it by applying nothing.
//   VA2 NR    PASS/PASS  vs the deployed server at the same pin, every account: nothing visible lost, and no visible gain
//                        but receiveApprovalNotices. (Base against itself: nothing lost, nothing gained.)
//   These three are the visible no-regression only. They cannot see a lost CRM key and are not meant to (MX1v).
//
// Round-4 summary of predictions: CHANGE all PASS; BASE red on exactly the NEW rows (now including G16c).
//
// ROUND 4 MUTANTS — predictions, written before any mutant run. Each is ONE edit to a scratch copy of the change tree
// (server/, shared/, src/, docs/, package*.json; node_modules by junction); its anchor must match exactly once, line
// endings aside, or the mutant is reported as not applied. The suite then runs with RSX_TREE=<copy>; BASE is D:/r50-base
// as always and must come out exactly as in the plain run.
//   MX1   server/role-split.mjs, baseCapabilities:
//           from  return new Set(resolveCapabilities({ ...account, capabilities: [], capabilityOverrides: { allow: [], deny: [] } }, roles));
//           to    the same, then .filter((k) => ![the six CRM keys].includes(k)) inside the Set
//         A held position row loses what its holders hold today. M1 (abe9320) now refuses that plan: #15, #17 and #18
//         would lose keys (the three holders of a CRM position in the gate roster), so NOTHING IS APPLIED anywhere.
//         PREDICTED red on CHANGE, and nothing else:
//           G01 G06 G08 G09 G10 G11 G12 G13 G13e G14 G15 G15L G16 G16c G17 G21 | WA1 WA2 WB1 WB3 WB5 | WC1 WC2 |
//           MP1 MP2 MP2c | ST1 ST3 | K1 K5 K6 K8 K10 | KL1 KL3 KL4 | MM1 MM1b | E1 E2 E4 E5 E6 | VA1
//         G18 and G19 stay GREEN: nothing was applied, so no set changed between the boots. The refusal is what stops
//         the loss, and the rows see it as: G01 "REFUSED" with "#15 ...: the split would change its access (gains [],
//         loses [crm...])" for #15, #17, #18 in its note; G06, ST1 get the refusal line instead of the hash comparison;
//         G08, K1, K6, K8, KL1, MM1, E1, VA1 see no APPLIED or rollback line; G16, G16c, G17 find the rows "missing".
//   MX1v  server/role-split.mjs, the import block: resolveCapabilities is imported as rawResolveCapabilities and the
//         module's own resolveCapabilities becomes rawResolveCapabilities(...).filter(not a CRM key). The planner then
//         measures everything (base, before, after, verify) through a CRM-blind resolver, the way it would if it read
//         the rollout=admin view. Its before and after agree, M1 sees nothing, verify agrees, and the plan APPLIES,
//         while the server resolves the stored rows with the real resolver. This is the loss M1 cannot catch.
//         PREDICTED red on CHANGE, and nothing else: G15L G16 G16c G18 G19.
//           (G15L: the held kozman Managing Partner row is stored at 38 and the next boot's full-access repair puts
//           the 4 back, so MP1, MP2, G22 stay green. The unheld rows come from the template, so G17 and the unheld
//           rows of G16c stay green; G16c names kozman.managing_partner 0/4, kozman.head_of_partnerships_and_operations
//           0/6, kozman.business_operations_executive 0/6. G18 and G19 name #15, #17, #18.)
//         VA0, VA1, VA2 stay GREEN: under rollout=admin the lost keys were never visible. That is the blindness the
//         pin removes.
//
// ROUND 4 MISSES (recorded after the runs, separately from the predictions above): NONE. Two full runs on the change
// tree abe9320 + this file (ports 6040 and 6042; server/index.js, server/role-split.mjs, shared/company-role-model.mjs
// byte-identical before and after): CHANGE 105/105, BASE (D:/r50-base @ a23a03c) red on exactly the 69 NEW rows,
// identical verdicts, exit 0.
//
// ROUND 4 MUTANT RESULTS (scratch copies of that same tree, each edit confirmed live and its anchor matched once;
// BASE identical to the plain run in both):
//   MX1   CHANGE red on exactly the 44 predicted rows. G16, G16c, G17 find all rows "missing"; G18 ("0 of 24 changed")
//         and G19 stay green because M1 refused the plan and nothing was applied. G01's note reads: would be REFUSED:
//         #15 ... loses [crmPipeline, crmFull, crmStartWork, crmSign, crmHandover, crmAssignPm] | #17 ... loses [the
//         same six] | #18 ... loses [crmPipeline, crmFull, crmStartWork, crmSign].
//   MX1v  CHANGE red on exactly G15L G16 G16c G18 G19. G16c: kozman.managing_partner 0/4, kozman.head_of_partnerships_
//         and_operations 0/6, kozman.business_operations_executive 0/6 (the 7 unheld CRM rows full). G18: #15, #17, #18
//         changed. G19: #15 and #17 lost the six, #18 lost the four. VA0, VA1, VA2 green: the rollout=admin pass could
//         not see it.
//
// Usage: node docs/role-split-migration-matrix.mjs     Env: RSX_TREE, RSX_BASE, RSX_PORT (6040-6049), RSX_OUT
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { pathToFileURL, fileURLToPath } from "node:url";
import { rosterEnv } from "./lib/role-split-roster.mjs";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";
import { changeTree, baseTree } from "./lib/role-split-trees.mjs";
import { round7Retired, withoutRetired, R7_LEDGER_IDS } from "./lib/round7-retired.mjs";

const PRED = {
  G01: ["NEW", "FAIL", "PASS"], G02: ["NEW", "FAIL", "PASS"], G03: ["NR", "PASS", "PASS"], G04: ["NR", "PASS", "PASS"],
  G05: ["NEW", "FAIL", "PASS"], G06: ["NEW", "FAIL", "PASS"], G07: ["NR", "PASS", "PASS"], G08: ["NEW", "FAIL", "PASS"],
  G09: ["NEW", "FAIL", "PASS"], G10: ["NEW", "FAIL", "PASS"], G11: ["NEW", "FAIL", "PASS"], G12: ["NEW", "FAIL", "PASS"],
  G13c: ["NR", "PASS", "PASS"], G13: ["NEW", "FAIL", "PASS"], G14: ["NEW", "FAIL", "PASS"], G15: ["NEW", "FAIL", "PASS"],
  G16: ["NEW", "FAIL", "PASS"], G17: ["NEW", "FAIL", "PASS"], G18: ["NR", "PASS", "PASS"], G19: ["NEW", "FAIL", "PASS"],
  G20: ["REG", "PASS", "FAIL"], G21: ["NEW", "FAIL", "PASS"], G22: ["NR", "PASS", "PASS"],
  RA1: ["NEW", "FAIL", "PASS"], RA2: ["NEW", "FAIL", "PASS"], RA3: ["NR", "PASS", "PASS"],
  RB1: ["NEW", "FAIL", "PASS"], RB2: ["NEW", "FAIL", "PASS"], RB3: ["NR", "PASS", "PASS"],
  K1: ["NEW", "FAIL", "PASS"], K2: ["NR", "PASS", "PASS"], K3: ["REG", "PASS", "FAIL"], K4: ["NR", "PASS", "PASS"],
  K5: ["NEW", "FAIL", "FAIL"], K6: ["NEW", "FAIL", "PASS"], K7: ["NR", "PASS", "PASS"], K8: ["NEW", "FAIL", "PASS"],
  K9: ["NR", "PASS", "PASS"], K10: ["NEW", "FAIL", "PASS"],
  WA1: ["NEW", "FAIL", "PASS"], WA2: ["NEW", "FAIL", "PASS"], WA3: ["NR", "PASS", "PASS"], WA4: ["NR", "PASS", "PASS"],
  WB1: ["NEW", "FAIL", "PASS"], WB2: ["NR", "PASS", "PASS"], WB3: ["NEW", "FAIL", "PASS"], WB4: ["NR", "PASS", "PASS"],
  WB5: ["NEW", "FAIL", "PASS"], WC1: ["NEW", "FAIL", "PASS"], WC2: ["NEW", "FAIL", "PASS"], WD1: ["NR", "PASS", "PASS"],
  WD2: ["NR", "PASS", "PASS"],
  D06c: ["NR", "PASS", "PASS"], D01: ["NEW", "FAIL", "PASS"], D02: ["NEW", "FAIL", "PASS"], D03: ["NEW", "FAIL", "PASS"],
  D04: ["NEW", "FAIL", "PASS"], D05: ["NEW", "FAIL", "PASS"], D06: ["NEW", "FAIL", "PASS"], D07: ["NEW", "FAIL", "PASS"],
  D08: ["NEW", "FAIL", "PASS"], D09c: ["NR", "PASS", "PASS"], D09: ["NEW", "FAIL", "PASS"], D10: ["NR", "PASS", "PASS"],
  D11: ["NEW", "FAIL", "PASS"], D12: ["NEW", "FAIL", "PASS"],
  MM1: ["NEW", "FAIL", "PASS"], MM2: ["NEW", "FAIL", "FAIL"], MM3: ["REG", "PASS", "FAIL"],
};
// ROUND 2 (8884fd2) — the table the grading uses. PRED above is round 1, kept as history.
const NEWP = ["NEW", "FAIL", "PASS"]; const NRP = ["NR", "PASS", "PASS"]; const CTLP = ["CTL", "PASS", "PASS"];
const PRED2 = {
  G01: NEWP, G02: NEWP, G03: NRP, G03b: NEWP, G04: NRP, G05: NEWP, G06: NEWP, G07: NRP, G08: NEWP, G09: NEWP, G10: NEWP,
  G11: NEWP, G12: NEWP, G13c: CTLP, G13: NEWP, G13e: NEWP, G14: NEWP, G15: NEWP, G15L: NEWP, G16: NEWP, G17: NEWP,
  G18: NRP, G19: NEWP, G20: NRP, G20u: NRP, G20e: NRP, G21: NEWP, G22: NRP,
  G00c: CTLP, G16c: NEWP, VA0: CTLP, VA1: NRP, VA2: NRP,   // round 4 (a23a03c): the CRM keys
  WA1: NEWP, WA2: NEWP, WA3: NRP, WA4: NRP, WB1: NEWP, WB2: NRP, WB3: NEWP, WB4: NRP, WB5: NEWP,
  WC1: NEWP, WC2: NEWP, WD1: NRP, WD2: NRP,
  D06c: CTLP, D01: NEWP, D02: NEWP, D03: NEWP, D04: NEWP, D05: NEWP, D06: NEWP, D07: NEWP, D08: NEWP, D06e: NEWP,
  D09c: CTLP, D09: NEWP, D10: NRP, D11: NEWP, D12: NEWP, DI0c: CTLP, DI1: NEWP, DI2: NEWP, DI3: NEWP, DH1: NEWP,
  MP1: NEWP, MP2: NEWP, MP2c: NEWP,
  RA1: NEWP, RA2: NEWP, RA3: NRP, RB1: NEWP, RB2: NEWP, RB3: NRP, RC1: NEWP, RC2: NEWP, RC3: NRP,
  ST1: NEWP, ST2: NRP, ST3: NEWP,
  K1: NEWP, K2: CTLP, K3: NRP, K4: NRP, K5: NEWP, K6: NEWP, K7: CTLP, K8: NEWP, K9: NRP, K10: NEWP,
  KL1: NEWP, KL2: NRP, KL3: NEWP, KL4: NEWP,
  MM1: NEWP, MM1b: NEWP, MM2: NRP, MM3: NRP,
  E1: NEWP, E2: NEWP, E3: NRP, E4: NEWP, E5: NEWP, E6: NEWP,
};

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CHANGE_TREE = changeTree();
const BASE_TREE = baseTree();
const PORT = Number(process.env.RSX_PORT || 6040);
if (!(Number.isInteger(PORT) && PORT >= 6040 && PORT <= 6049)) { console.error("RSX_PORT must be within 6040-6049"); process.exit(2); }
const ORIGIN = `http://127.0.0.1:${PORT}`;
const ROLES_FIXTURE = path.join(HERE, "fixtures", "settings-admin-only-live-roles-2026-09-19.json");
const RUN = crypto.randomBytes(4).toString("hex");
const PW = `Rsx-${crypto.randomBytes(5).toString("hex")}-Aa9!`;
const PW2 = `Rsx-${crypto.randomBytes(5).toString("hex")}-Bb8!`;
// Random fake secrets: the server suppresses any output line containing a configured secret's VALUE.
const FAKE = (what) => `fake-${what}-${crypto.randomBytes(9).toString("hex")}`;
const sha256 = (x) => crypto.createHash("sha256").update(x).digest("hex");
const T16 = crypto.randomBytes(32).toString("base64url");   // #16's seeded (live) reset token
const T16B = crypto.randomBytes(32).toString("base64url");  // planted on the disabled #16 before boot 5
const T16I = crypto.randomBytes(32).toString("base64url");  // an INVITE token planted beside it (DI3)
const RLO = String.fromCharCode(0x202e);
const MIGRATION_ID = "2026-09-role-split-one-row-per-position";
const LEDGER = ["2026-07-add-managemembers-capability", "2026-07-add-senior-role", "2026-07-declare-stage-phases",
  "2026-07-drop-dead-page-keys", "2026-07-drop-stored-clientname", "2026-07-manager-lost", "2026-07-remove-odoo-admin-role",
  "2026-07-revalidate-stage-phase-pins", "2026-07-role-rank-hierarchy", "2026-08-add-manageclientcontacts-capability",
  "2026-08-add-runfirmwidejobs-capability", "seed-project-managers-from-engagements"];
const COMPANY = { kozman: 1, benchmark: 2 };
const K = 1; const B = 2;

// ── the synthetic roster (brief) ─────────────────────────────────────────────────────────────────────
const ROSTER = [
  [1, "Administrator", "admin", "administrator", null, "Administrator"],
  [2, "Evander Ashdown", "operations", "operations_manager", K, "Operations Manager - Audit & Tax"],
  [3, "Abner Rowan Thackeray", "senior", "staff_senior", K, "Sr. Tax Associate"],
  [4, "Mortimer Abernathy", "senior", "staff_senior", K, "Sr. Tax Associate"],
  [5, "Alder Arden", "senior", "staff_senior", K, "Sr. Tax Associate"],
  [6, "Anselm Garrick", "senior", "staff_senior", K, "Sr. Tax Associate"],
  [7, "Harlan Ingram", "employee", "staff_basic", K, "Tax Associate"],
  [8, "Malcolm Easton", "employee", "staff_basic", K, "Tax Associate"],
  [9, "Acton Alcott", "employee", "staff_basic", K, "Tax Associate"],
  [10, "Abner Aubrey Adair", "employee", "staff_basic", K, "Tax Associate"],
  [11, "Abbot Ashby", "employee", "staff_basic", K, "Jr. Tax Associate"],
  [12, "Marlow Mercer", "employee", "staff_basic", K, "Jr. Tax Associate"],
  [13, "Hester Hartley", "manager", "staff_oversight", K, "Tax Supervisor"],
  [14, "Alder Fenwick", "manager", "staff_oversight", K, "Tax Manager"],
  [15, "Monique Whitlock", "operations", "business_operations", K, "Business Operations Executive"],
  [16, "Dalia Legacy", "hr_head", "partnerships_operations", null, "HR Head"],
  [17, "Dorrit Kestrel", "coo", "partnerships_operations", K, "Head of Partnerships & Operations"],
  [18, "Halden Kestrel", "ceo", "company_ceo", K, "Managing Partner"],
  [19, "Kester Oakes", "senior", "staff_senior", B, "Sr. Accountant"],
  [20, "Malcolm Ellery", "senior", "staff_senior", B, "Sr. Accountant"],
  [21, "Amory Ainsley", "senior", "staff_senior", B, "Sr. Accountant"],
  [22, "Mirabel Hollins", "employee", "staff_basic", B, "Accountant"],
  [23, "Marisa Merriweather", "employee", "staff_basic", B, "Accountant"],
  [24, "Naylor Ebdon", "employee", "staff_basic", B, "Junior Accountant"],
];
const EMAIL = (name, companyId) => `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@${companyId === B ? "benchmark" : companyId === K ? "kozman" : "rsx"}.example.test`;
const emailOf = (id) => { const r = ROSTER.find((x) => x[0] === id); return EMAIL(r[1], r[4]); };
const ADMIN_EMAIL = emailOf(1);

// The twenty positions, hard-coded from the operator's decision (not imported from either tree).
const POS = {
  "kozman.tax_associate": ["kozman", "Tax Associate", "staff_basic"],
  "kozman.jr_tax_associate": ["kozman", "Jr. Tax Associate", "staff_basic"],
  "kozman.sr_tax_associate": ["kozman", "Sr. Tax Associate", "staff_senior"],
  "kozman.tax_supervisor": ["kozman", "Tax Supervisor", "staff_oversight"],
  "kozman.tax_manager": ["kozman", "Tax Manager", "staff_oversight"],
  "kozman.operations_manager_audit_and_tax": ["kozman", "Operations Manager - Audit & Tax", "operations_manager"],
  "kozman.managing_partner": ["kozman", "Managing Partner", "company_ceo"],
  "kozman.head_of_partnerships_and_operations": ["kozman", "Head of Partnerships & Operations", "partnerships_operations"],
  "kozman.sr_executive_strategic_partnerships_and_executive_office": ["kozman", "Sr. Executive - Strategic Partnerships & Executive Office", "crm_executive"],
  "kozman.brand_and_partnerships_executive": ["kozman", "Brand & Partnerships Executive", "brand_partnerships"],
  "kozman.business_operations_executive": ["kozman", "Business Operations Executive", "business_operations"],
  "benchmark.managing_partner": ["benchmark", "Managing Partner", "company_ceo"],
  "benchmark.sr_accountant_team_leader": ["benchmark", "Sr. Accountant - Team Leader", "staff_oversight"],
  "benchmark.sr_accountant": ["benchmark", "Sr. Accountant", "staff_senior"],
  "benchmark.accountant": ["benchmark", "Accountant", "staff_basic"],
  "benchmark.junior_accountant": ["benchmark", "Junior Accountant", "staff_basic"],
  "benchmark.sr_executive_strategic_partnerships_and_executive_office": ["benchmark", "Sr. Executive - Strategic Partnerships & Executive Office", "crm_executive"],
  "benchmark.head_of_partnerships_and_operations": ["benchmark", "Head of Partnerships & Operations", "partnerships_operations"],
  "benchmark.brand_and_partnerships_executive": ["benchmark", "Brand & Partnerships Executive", "brand_partnerships"],
  "benchmark.business_operations_executive": ["benchmark", "Business Operations Executive", "business_operations"],
};
const EXPECTED_POSITION = {
  2: "kozman.operations_manager_audit_and_tax", 3: "kozman.sr_tax_associate", 4: "kozman.sr_tax_associate",
  5: "kozman.sr_tax_associate", 6: "kozman.sr_tax_associate", 7: "kozman.tax_associate", 8: "kozman.tax_associate",
  9: "kozman.tax_associate", 10: "kozman.tax_associate", 11: "kozman.jr_tax_associate", 12: "kozman.jr_tax_associate",
  13: "kozman.tax_supervisor", 14: "kozman.tax_manager", 15: "kozman.business_operations_executive",
  17: "kozman.head_of_partnerships_and_operations", 18: "kozman.managing_partner", 19: "benchmark.sr_accountant",
  20: "benchmark.sr_accountant", 21: "benchmark.sr_accountant", 22: "benchmark.accountant", 23: "benchmark.accountant",
  24: "benchmark.junior_accountant",
};
// The change tree's templates, hard-coded from the diff (shared/company-role-model.mjs @ a38de65, updated to
// 8884fd2: partnerships_operations no longer carries receiveApprovalNotices; updated again in round 4 to the model
// merged with the new CRM at a23a03c). A hand copy: G17 cannot catch a wrong template, only a row that differs from
// this copy.
// The new CRM's keys (a23a03c). NEW_CRM: every CRM position. ASSIGN: only the two positions that assign Project
// Managers (Head of Partnerships & Operations, Business Operations Executive). The Managing Partner holds NEW_CRM only.
const NEW_CRM = ["crmPipeline", "crmFull", "crmStartWork", "crmSign"];
const ASSIGN = ["crmHandover", "crmAssignPm"];
const CRM6 = [...NEW_CRM, ...ASSIGN];
const ALL = ["viewDashboard", "viewProjects", "viewPersonalTodo", "viewSupportCenter", "viewCrm", "viewActivity", "viewLostClients",
  "viewClientContacts", "viewClosings", "viewInsights", "viewOrganization", "viewAdministration", "viewEmailCenter", "viewNexoraAi",
  "viewPortal", "viewFinancialCharts", "completeOwnTask", "approveTaskCompletion", "assignEmployees", "editTaskDeadline",
  "editTaskPriority", "viewUnassignedMetrics", "signoffMonthlyClosing", "addLead", "assignProjectManager", "assignClientHandler",
  "startAssignedProject", "manageRoles", "firmWideAccess", "createEngagement", "manageMembers", "manageClientContacts",
  "viewAllClientContacts", "manageIntegrations", "runFirmWideJobs", "resetPassword", "useEmailActions", "customizeKpis",
  ...CRM6, "receiveApprovalNotices"];
const BASIC = ["viewDashboard", "viewProjects", "viewPersonalTodo", "viewSupportCenter", "completeOwnTask"];
const SENIOR = [...BASIC, "viewClientContacts", "viewUnassignedMetrics", "assignEmployees", "editTaskDeadline", "editTaskPriority", "approveTaskCompletion"];
const OVERSIGHT = [...SENIOR, "viewClosings", "signoffMonthlyClosing", "assignProjectManager", "startAssignedProject", "receiveApprovalNotices"];
const CRM = ["viewDashboard", "viewCrm", "viewActivity", "viewLostClients", "viewClientContacts", "viewPersonalTodo", "viewSupportCenter",
  "addLead", "assignProjectManager", "assignClientHandler", "viewAllClientContacts", "createEngagement", "startAssignedProject"];
// Full access as the every-boot repair (UID 1537) computes it, and the Managing Partner's template: every capability
// except resetPassword (off by default) and the two assigning keys (Q45: only the two assigning positions act on them).
const FULL = ALL.filter((k) => !["resetPassword", ...ASSIGN].includes(k));
const TEMPLATE = {
  staff_basic: BASIC, staff_senior: SENIOR, staff_oversight: OVERSIGHT, operations_manager: [...OVERSIGHT, "viewInsights"],
  crm_executive: [...CRM, ...NEW_CRM], partnerships_operations: [...CRM, "viewInsights", "firmWideAccess", ...NEW_CRM, ...ASSIGN],
  brand_partnerships: ["viewDashboard", "viewCrm", "viewClientContacts", "viewPersonalTodo", "viewSupportCenter", ...NEW_CRM],
  business_operations: ["viewDashboard", "viewInsights", "viewClientContacts", "viewAllClientContacts", "viewPersonalTodo", "viewSupportCenter",
    ...NEW_CRM, ...ASSIGN],
  company_ceo: FULL,
};
// The CRM keys each template grants, from the hand copy (G16c). A position whose template grants none is not a CRM position.
const CRM_OF_TEMPLATE = Object.fromEntries(Object.entries(TEMPLATE).map(([k, caps]) => [k, CRM6.filter((c) => caps.includes(c))]));
// The sizes the round-4 predictions name. A typo in a hand copy stops the suite rather than move a verdict.
{
  const want = { ALL: 45, FULL: 42, crm_executive: 17, partnerships_operations: 21, brand_partnerships: 9, business_operations: 12, company_ceo: 42 };
  const got = { ALL: new Set(ALL).size, FULL: new Set(FULL).size, ...Object.fromEntries(Object.keys(want).filter((k) => TEMPLATE[k]).map((k) => [k, new Set(TEMPLATE[k]).size])) };
  const off = Object.keys(want).filter((k) => got[k] !== want[k]);
  if (off.length) { console.error(`the suite's hand copies are not the sizes round 4 names: ${off.map((k) => `${k} ${got[k]} (want ${want[k]})`).join(", ")}`); process.exit(2); }
}
// The fixture's legacy rows that the unpositioned paths union in.
const OPERATIONS_ROW = ["addLead", "manageMembers", "manageClientContacts"];
const EMPLOYEE_ROW = ["completeOwnTask"];
const SENIOR_ROW = ["completeOwnTask"];
const MANAGER_ROW = ["useEmailActions", "createEngagement", "assignEmployees", "completeOwnTask", "addLead", "approveTaskCompletion", "runFirmWideJobs", "manageClientContacts"];
const EN_DASH = String.fromCharCode(0x2013); const EM_DASH = String.fromCharCode(0x2014);

// ── plumbing ─────────────────────────────────────────────────────────────────────────────────────────
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "rsx-"));
const children = new Set();
const rows = [];
const surprises = [];
// New CRM round 7, on a tree that carries it: the seven names it retired leave every set below that comes from the
// deployed server or from the hand copies above (docs/lib/round7-retired.mjs). A tree before round 7 takes out
// nothing, so every BASE want is exactly as the split wrote it.
const R7 = new Map();   // tree -> the names round 7 retired there ([] before round 7)
const r7 = (ctx, list) => withoutRetired(list, R7.get(ctx.tree) || []);
const r7Ledger = (ctx) => ((R7.get(ctx.tree) || []).length ? R7_LEDGER_IDS : []);
let DEPLOYED = null;   // the base tree's own /accounts on the gate seed: the deployed server's figures
const PW_HASH = (() => { const salt = crypto.randomBytes(16).toString("hex"); return `${salt}:${crypto.scryptSync(PW, salt, 64).toString("hex")}`; })();

const setStr = (xs) => [...new Set(Array.isArray(xs) ? xs : [])].sort().join(",");
const readJson = (file, fallback = null) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; } };
const FILES = ["accounts.json", "roles.json", "role-migrations.json"];
const snap = (data) => Object.fromEntries(FILES.map((f) => [f, fs.existsSync(path.join(data, f)) ? fs.readFileSync(path.join(data, f)) : null]));
const changedFiles = (a, b, files = FILES) => files.filter((f) => !(a[f] && b[f] && a[f].equals(b[f])));
const roleSplitLines = (logs) => logs.split(/\r?\n/).filter((l) => l.includes("[role-split]"));
const planHashOf = (lines) => lines.join(" ").match(/plan ([0-9a-f]{64})/)?.[1] || null;
const roleSplitBackups = (data) => {
  const dir = path.join(data, "backups");
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.includes(`.pre-${MIGRATION_ID}.`)).map((f) => path.join(dir, f)) : [];
};
const sessionCount = (dir, accountId) => (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((f) => f.endsWith(".json"))
  .filter((f) => Number(readJson(path.join(dir, f), {})?.accountId) === accountId).length;
const auditOf = (data) => readJson(path.join(data, "audit-log.json"), []) || [];
const maxAuditId = (data) => auditOf(data).reduce((m, e) => Math.max(m, Number(e?.id) || 0), 0);

// The hand copies of fixture rows above must be the fixture's (they are inputs, not the tree's output).
{
  const fx = JSON.parse(fs.readFileSync(ROLES_FIXTURE, "utf8"));
  for (const [key, copy] of [["operations", OPERATIONS_ROW], ["employee", EMPLOYEE_ROW], ["senior", SENIOR_ROW], ["manager", MANAGER_ROW]]) {
    if (setStr(fx.find((r) => r.key === key)?.actions) !== setStr(copy)) { console.error(`fixture row ${key} differs from the suite's copy`); process.exit(2); }
  }
}
const shaOrAbsent = (buf) => (buf ? sha256(buf) : "absent");
const sameBytes = (a, b, f) => shaOrAbsent(a[f]) === shaOrAbsent(b[f]);
const positionKeysOn = (list) => (Array.isArray(list) ? list : []).filter((a) => typeof a?.positionKey === "string" && a.positionKey).length;
const positionRowsIn = (list) => (Array.isArray(list) ? list : []).filter((r) => r?.positionOf && typeof r.positionOf === "object").length;
// The rollback line's own account of each store, beside what the stores' hashes say.
function rollbackReport(j, reason, s1, s2) {
  const head = j.includes(`[role-split] FAILED and ROLLED BACK (${reason}`) ? `FAILED and ROLLED BACK (${reason}`
    : j.includes("RESTORE INCOMPLETE") ? "RESTORE INCOMPLETE" : j.includes("[role-split] APPLIED:") ? "APPLIED" : "no rollback line";
  const m = j.match(/accounts\.json (unchanged|restored|NOT RESTORED), roles\.json (unchanged|restored|NOT RESTORED)/);
  const st = (f, word) => `${f} ${sameBytes(s1, s2, f) ? "= pre" : "CHANGED"} (line: ${word || "-"})`;
  return `${head}; ${st("accounts.json", m?.[1])}; ${st("roles.json", m?.[2])}`;
}

function check(ctx, id, name, want, got, note = "") {
  if (!PRED2[id]) throw new Error(`row ${id} has no round-2 prediction`);
  rows.push({ tree: ctx.label, id, name, want: String(want), got: String(got), ok: String(want) === String(got), note: String(note ?? "") });
}

function scenarioDir(ctx, name) {
  const dir = path.join(ROOT, `${ctx.label.toLowerCase()}-${name}`);
  const data = path.join(dir, "data"); const sessions = path.join(dir, "sessions");
  fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(sessions, { recursive: true });
  return { dir, data, sessions, name };
}

function seedStore(S, mutate = () => {}) {
  const now = new Date().toISOString(); const later = new Date(Date.now() + 3 * 3600 * 1000).toISOString();
  const accounts = ROSTER.map(([id, name, roleKey, roleTemplateKey, companyId, title]) => ({
    id, name, email: EMAIL(name, companyId), role: title, position: title, roleKey, roleTemplateKey, companyId,
    allowedPages: null, clientId: null, capabilities: [], capabilityOverrides: { allow: [], deny: [] },
    status: "active", passwordHash: PW_HASH, createdAt: now, invitedBy: "rsx fixture", rosterListed: !(id === 1 || id === 16),
  }));
  // #16's live links, so the apply's clearing of them is observable by effect (G13) as well as on disk (G12).
  Object.assign(accounts.find((a) => a.id === 16), {
    passwordResetTokenHash: sha256(T16), passwordResetAction: "dashboard-password-reset", passwordResetIssuedAt: now, passwordResetExpiresAt: later,
    inviteTokenHash: sha256(`invite-${T16}`), inviteTokenAction: "dashboard-account-invitation", inviteIssuedAt: now, inviteExpiresAt: later,
  });
  mutate(accounts);
  fs.writeFileSync(path.join(S.data, "accounts.json"), JSON.stringify(accounts, null, 2));
  fs.copyFileSync(ROLES_FIXTURE, path.join(S.data, "roles.json"));
  fs.writeFileSync(path.join(S.data, "role-migrations.json"), `${JSON.stringify(LEDGER, null, 2)}\n`);
  fs.writeFileSync(path.join(S.data, "account-sequence.json"), `${JSON.stringify({ highWater: Math.max(...accounts.map((a) => a.id)) })}\n`);
}

function childEnv(S, extra) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) {
    if (/^(ODOO|SMTP|AZURE|ADMIN|UID17|ROLE_SPLIT|MAIL|EMAIL|GRAPH|SESSION_SECRET|DATA_DIR|SESSION_DIR|DOTENV|API_PORT|PORT$|APP_BASE_URL|ROUTE_AUTHORITY|WORKSPACE_FAIL|ACCOUNT_SEQUENCE|CRM_)/i.test(k)) delete env[k];
  }
  // CRM_ROLLOUT is pinned, never inherited: "all", so GET /accounts shows every account's raw resolved set, the CRM
  // keys included. The VISIBLE pass overrides it with "admin" through `extra`.
  return { ...env, DATA_DIR: S.data, SESSION_DIR: S.sessions, API_PORT: String(PORT), NODE_ENV: "development", CRM_ROLLOUT: "all",
    TMPDIR: S.dir, TMP: S.dir, TEMP: S.dir, DOTENV_CONFIG_PATH: path.join(S.dir, "absent.env"),
    ODOO_URL: loopbackOdooUrl("http://127.0.0.1:9/rsx"), ODOO_DB: "kozmandb", ODOO_USERNAME: FAKE("user"), ODOO_PASSWORD: FAKE("pw"), ODOO_API_KEY: FAKE("key"),
    APP_BASE_URL: "https://rsx.example.test", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
    AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
    AZURE_CLIENT_SECRET: FAKE("azure"), AZURE_REDIRECT_URI: `${ORIGIN}/auth/callback`,
    UID1723_KOZMAN_COMPANY_ID: String(COMPANY.kozman), UID1723_BENCHMARK_COMPANY_ID: String(COMPANY.benchmark), ...rosterEnv(S.data), ROLE_SPLIT_APPLY: "", ...extra };
}

async function call(cookie, method, url, body) {
  const r = await fetch(`${ORIGIN}${url}`, { method, headers: { "Content-Type": "application/json", Cookie: cookie || "" },
    body: method === "GET" || body === undefined ? undefined : JSON.stringify(body) });
  let json = null; try { json = await r.json(); } catch {}
  return { status: r.status, json };
}
async function signIn(email, password = PW) {
  const r = await fetch(`${ORIGIN}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
  let json = null; try { json = await r.json(); } catch {}
  return { status: r.status, cookie: (r.headers.get("set-cookie") || "").split(";")[0], json };
}

// Boots a tree on a scenario store and PROVES the answering server is this run's: our child must still be alive,
// and this run's random fixture credential must sign in as this run's Administrator.
async function boot(ctx, S, extra = {}, label = "") {
  const srv = spawn(process.execPath, ["server/index.js"], { cwd: ctx.tree, env: childEnv(S, extra), stdio: ["ignore", "pipe", "pipe"] });
  children.add(srv);
  let logs = ""; let exited = null;
  srv.stdout.on("data", (d) => (logs += d)); srv.stderr.on("data", (d) => (logs += d));
  srv.on("exit", (code) => { exited = code ?? "signal"; children.delete(srv); });
  let up = false;
  for (let i = 0; i < 240 && !up && exited === null; i += 1) {
    try { const r = await fetch(`${ORIGIN}/integrations/odoo/me`); up = r.status === 401 || r.ok; } catch {}
    if (!up) await new Promise((r) => setTimeout(r, 250));
  }
  const stop = async () => {
    if (exited !== null) return;
    const gone = new Promise((r) => srv.once("exit", r));
    try { srv.kill(); } catch {}
    await Promise.race([gone, new Promise((r) => setTimeout(r, 6000))]);
    await new Promise((r) => setTimeout(r, 200));
  };
  if (!up || exited !== null || /EADDRINUSE/.test(logs)) {
    await stop();
    throw new Error(`${ctx.label} ${S.name} ${label}: no server of ours on :${PORT} (${exited !== null ? `exited ${exited}` : /EADDRINUSE/.test(logs) ? "port held by another process" : "no answer"})\n${logs.slice(-2500)}`);
  }
  const admin = await signIn(ADMIN_EMAIL);
  if (admin.status !== 200 || admin.json?.account?.email !== ADMIN_EMAIL || admin.json?.account?.name !== "Administrator" || exited !== null) {
    await stop();
    throw new Error(`${ctx.label} ${S.name} ${label}: the server on :${PORT} did not sign in this run's Administrator (status ${admin.status}) — not ours`);
  }
  return { cookie: admin.cookie, logs: () => logs, lines: () => roleSplitLines(logs), stop };
}
async function accountsPage(cookie) {
  const r = await call(cookie, "GET", "/integrations/odoo/accounts");
  if (r.status !== 200 || !Array.isArray(r.json?.accounts) || r.json?.scoped) throw new Error(`GET /accounts as the Administrator: ${r.status}`);
  return r.json.accounts;
}

// ── GATE + WRITERS + DISABLE/ENABLE ──────────────────────────────────────────────────────────────────
async function gate(ctx) {
  const S = scenarioDir(ctx, "gate");
  seedStore(S);
  const s0 = snap(S.data);
  const auditPath = path.join(S.data, "audit-log.json");

  // boot 1 — no variable
  let h = await boot(ctx, S, {}, "boot 1");
  const l1 = h.lines(); const hash1 = planHashOf(l1);
  const pre = await accountsPage(h.cookie);
  const g13c = await call("", "GET", `/integrations/odoo/password-reset/${encodeURIComponent(T16)}`);
  const g13ci = await call("", "GET", `/integrations/odoo/invites/${encodeURIComponent(`invite-${T16}`)}`);
  await h.stop();
  const s1 = snap(S.data);
  if (ctx.label === "BASE") DEPLOYED = pre;
  const j1 = l1.join(" | ");
  {
    const crmLine = h.logs().split(/\r?\n/).find((l) => l.startsWith("[crm] rollout=")) || "";
    const crmCount = (id) => (pre.find((a) => a.id === id)?.resolvedCapabilities || []).filter((k) => CRM6.includes(k)).length;
    check(ctx, "G00c", "CONTROL for the pin: the boot says rollout=all, and the page shows the CRM holders their CRM keys (raw sets)",
      "rollout=all; #1 6, #15 6, #16 6, #17 6, #18 4",
      `${/^\[crm\] rollout=all /.test(crmLine) ? "rollout=all" : `(${crmLine || "no [crm] rollout line"})`}; ${[1, 15, 16, 17, 18].map((id) => `#${id} ${crmCount(id)}`).join(", ")}`);
  }
  const refusedAt = j1.indexOf("would be REFUSED");
  check(ctx, "G01", "boot without ROLE_SPLIT_APPLY: NOT APPLIED with a plan hash, no refusal", "NOT APPLIED + plan hash; no refusal",
    `${/\] NOT APPLIED: plan [0-9a-f]{64}/.test(j1) ? "NOT APPLIED + plan hash" : "no NOT APPLIED line"}; ${/would be REFUSED/.test(j1) ? "REFUSED" : "no refusal"}`,
    refusedAt >= 0 ? j1.slice(refusedAt, refusedAt + 900) : j1.slice(0, 260));
  check(ctx, "G02", "the plan's summary", "20 position row(s), 22 account(s) positioned, 2 kept on their current row, disable #16, roster sheet 22 people",
    j1.match(/: (\d+ position row\(s\), \d+ account\(s\) positioned, \d+ kept on their current row, disable [^,.;]+, roster sheet (?:\d+ people|not given))/)?.[1] || "(no summary)");
  const rolesChangedAtBoot1 = changedFiles(s0, s1, ["roles.json"]).length
    ? (() => { const a = JSON.parse(s0["roles.json"]); const b = JSON.parse(s1["roles.json"]);
      return b.filter((r) => JSON.stringify(r) !== JSON.stringify(a.find((x) => x.key === r.key))).map((r) => r.key).join(",") || "formatting only"; })()
    : "unchanged";
  const ledger1 = readJson(path.join(S.data, "role-migrations.json"), []);
  const ledgerAdded = ledger1.filter((x) => !LEDGER.includes(x));
  const ledgerOk = LEDGER.every((x) => ledger1.includes(x)) && !ledger1.includes(MIGRATION_ID)
    && ledgerAdded.every((x) => x === "2026-09-receive-approval-notices" || r7Ledger(ctx).includes(x));
  check(ctx, "G03", "boot 1: accounts.json byte-identical; the ledger keeps its 12 ids and gains at most the receive-approval one-shot (and, on a round-7 tree, round 7's two)", "accounts unchanged; ledger ok",
    `accounts ${changedFiles(s0, s1, ["accounts.json"]).length ? "CHANGED" : "unchanged"}; ledger ${ledgerOk ? "ok" : `NOT ok (+${ledgerAdded.join(",") || "-"}${ledger1.includes(MIGRATION_ID) ? ", role-split id" : ""})`}`,
    `roles.json by the startup repair: ${rolesChangedAtBoot1}; ledger added: ${ledgerAdded.join(",") || "nothing"}`);
  {
    const r1 = readJson(path.join(S.data, "roles.json"), []);
    const has = (key) => (r1.find((r) => r.key === key)?.actions || []).includes("receiveApprovalNotices");
    const res = (id) => (pre.find((a) => a.id === id)?.resolvedCapabilities || []).includes("receiveApprovalNotices");
    check(ctx, "G03b", "boot 1, unsplit: the one-shot is recorded; the coo row gets receiveApprovalNotices, hr_head not; #17 holds it, #16 not",
      "recorded; coo row yes; hr_head row no; #17 yes; #16 no",
      `${ledger1.includes("2026-09-receive-approval-notices") ? "recorded" : "not recorded"}; coo row ${has("coo") ? "yes" : "no"}; hr_head row ${has("hr_head") ? "yes" : "no"}; #17 ${res(17) ? "yes" : "no"}; #16 ${res(16) ? "yes" : "no"}`);
  }
  check(ctx, "G13c", "CONTROL: #16's seeded reset link AND invite link validate at boot 1", "200/200", `${g13c.status}/${g13ci.status}`);
  if (DEPLOYED || ctx.label === "BASE") {
    const dep16 = r7(ctx, (DEPLOYED || pre).find((a) => a.id === 16)?.resolvedCapabilities || []); const now16 = pre.find((a) => a.id === 16)?.resolvedCapabilities || [];
    check(ctx, "G20u", "#16 on the UNSPLIT store (boot 1) vs the deployed server: gains and loses nothing", "none",
      [now16.filter((c) => !dep16.includes(c)).length ? `gains ${now16.filter((c) => !dep16.includes(c)).join(",")}` : "",
        dep16.filter((c) => !now16.includes(c)).length ? `loses ${dep16.filter((c) => !now16.includes(c)).join(",")}` : ""].filter(Boolean).join("; ") || "none");
  } else check(ctx, "G20u", "#16 on the UNSPLIT store vs the deployed server", "-", "COULD NOT LOOK: no base figures");

  // boot 2 — no variable
  h = await boot(ctx, S, {}, "boot 2");
  const l2 = h.lines(); await h.stop();
  const s2 = snap(S.data);
  check(ctx, "G04", "boot 2 (no variable) leaves all three stores byte-identical to boot 1's output", "none changed", changedFiles(s1, s2).join(",") || "none changed");
  check(ctx, "G05", "the plan hash is stable across boots", "same 64-hex plan hash on both boots",
    hash1 && hash1 === planHashOf(l2) ? "same 64-hex plan hash on both boots" : `boot1=${hash1} boot2=${planHashOf(l2)}`);

  // boot 3 — a wrong hash
  const wrong = hash1 === "f".repeat(64) ? "e".repeat(64) : "f".repeat(64);
  h = await boot(ctx, S, { ROLE_SPLIT_APPLY: wrong }, "boot 3 (wrong hash)");
  const l3 = h.lines(); await h.stop();
  const s3 = snap(S.data); const j3 = l3.join(" | ");
  check(ctx, "G06", "a made-up ROLE_SPLIT_APPLY is REFUSED, naming both hashes (any check refuses this; the stale approval is ST1)", "REFUSED naming the wrong and the live hash",
    j3.includes("[role-split] REFUSED, nothing changed") && j3.includes(wrong) && hash1 && j3.includes(hash1) ? "REFUSED naming the wrong and the live hash" : `(${j3.slice(0, 200) || "no line"})`);
  check(ctx, "G07", "...and the stores are byte-identical, no role-split backup", "unchanged; 0 backups",
    `${changedFiles(s2, s3).join(",") || "unchanged"}; ${roleSplitBackups(S.data).length} backups`);

  // boot 4 — the right hash
  const auditMax = maxAuditId(S.data);
  h = await boot(ctx, S, { ROLE_SPLIT_APPLY: hash1 || `no-plan-hash-on-this-tree-${RUN}` }, "boot 4 (apply)");
  const l4 = h.lines(); const j4 = l4.join(" | ");
  const post = await accountsPage(h.cookie);
  const g13 = await call("", "GET", `/integrations/odoo/password-reset/${encodeURIComponent(T16)}`);
  await h.stop();
  const s4 = snap(S.data);
  const disk = readJson(path.join(S.data, "accounts.json"), []); const diskById = new Map(disk.map((a) => [a.id, a]));
  const rolesDisk = readJson(path.join(S.data, "roles.json"), []); const ledger = readJson(path.join(S.data, "role-migrations.json"), []);
  check(ctx, "G08", "the right hash APPLIES", "APPLIED", /\] APPLIED:/.test(j4) ? "APPLIED" : `(${j4.slice(0, 200) || "no line"})`);
  check(ctx, "G09", "the ledger records the id and keeps the 12 earlier ids", "recorded; 12 kept",
    `${ledger.includes(MIGRATION_ID) ? "recorded" : "not recorded"}; ${LEDGER.filter((x) => ledger.includes(x)).length} kept`);
  const bk = roleSplitBackups(S.data);
  const bkA = bk.filter((f) => path.basename(f).startsWith("accounts.pre-")); const bkR = bk.filter((f) => path.basename(f).startsWith("roles.pre-"));
  check(ctx, "G10", "two verified backups whose sha256 equal the pre-images", "accounts 1 = pre-image; roles 1 = pre-image",
    `accounts ${bkA.length}${bkA.length === 1 ? (sha256(fs.readFileSync(bkA[0])) === sha256(s3["accounts.json"]) ? " = pre-image" : " != pre-image") : ""}; `
    + `roles ${bkR.length}${bkR.length === 1 ? (sha256(fs.readFileSync(bkR[0])) === sha256(s3["roles.json"]) ? " = pre-image" : " != pre-image") : ""}`, bk.map((f) => path.basename(f)).join(", "));
  const newAudit = auditOf(S.data).filter((e) => Number(e?.id) > auditMax);
  const aRoles = newAudit.find((e) => e.category === "roles" && e.facts?.planHash === hash1 && e.facts?.rows?.length === 20 && e.facts?.assignments?.length === 22);
  const aSec = newAudit.find((e) => e.category === "security" && e.facts?.accountId === 16 && e.facts?.statusBefore === "active" && e.facts?.statusAfter === "disabled");
  check(ctx, "G11", "audit log: the roles entry and the security entry (#16 disabled)", "roles entry + security entry",
    `${aRoles ? "roles entry" : "no roles entry"} + ${aSec ? "security entry" : "no security entry"}`, newAudit.map((e) => `${e.category}: ${String(e.message).slice(0, 70)}`).join(" / "));
  const d16 = diskById.get(16) || {};
  const tokenFields = ["inviteTokenHash", "inviteTokenAction", "inviteIssuedAt", "inviteExpiresAt", "passwordResetTokenHash", "passwordResetAction", "passwordResetIssuedAt", "passwordResetExpiresAt"];
  check(ctx, "G12", "#16 on disk: disabled, statusBeforeDisable, disabledAt, token fields null", "disabled (was active), disabledAt set, 8 token fields null",
    `${d16.status} (was ${d16.statusBeforeDisable ?? "-"}), disabledAt ${d16.disabledAt ? "set" : "unset"}, ${tokenFields.filter((k) => d16[k] === null).length} token fields null`);
  check(ctx, "G13", "#16's pre-apply reset link is refused after the apply (by the disabled status; the clearing is G12 on disk, G13e by effect)", 400, g13.status);
  const posProblems = [];
  for (const a of disk) {
    const want = EXPECTED_POSITION[a.id] ?? null;
    if ((a.positionKey ?? null) !== want) posProblems.push(`#${a.id} ${a.positionKey ?? "none"} (want ${want ?? "none"})`);
  }
  check(ctx, "G14", "accounts.json: positionKey = own title in own company; #1, #16 none", "all 24 as expected", posProblems.join("; ") || "all 24 as expected");
  const preRoles = JSON.parse(s3["roles.json"]);
  const legacyAfter = rolesDisk.filter((r) => !(r?.positionOf && typeof r.positionOf === "object"));
  const added = rolesDisk.filter((r) => r?.positionOf && typeof r.positionOf === "object");
  const addedProblems = [];
  if (setStr(added.map((r) => r.key)) !== setStr(Object.keys(POS))) addedProblems.push(`keys ${added.length}: ${setStr(added.map((r) => r.key)).slice(0, 120)}`);
  for (const r of added) {
    const p = POS[r.key]; if (!p) continue;
    if (r.positionOf.company !== p[0] || r.positionOf.title !== p[1] || r.positionOf.template !== p[2]) addedProblems.push(`${r.key} positionOf ${JSON.stringify(r.positionOf)}`);
    if (r.capabilitySchemaVersion !== 1) addedProblems.push(`${r.key} schema ${r.capabilitySchemaVersion}`);
  }
  check(ctx, "G15", "roles.json: 13 legacy rows unchanged + exactly the 20 position rows", "13 legacy unchanged; 20 position rows as specified",
    `${JSON.stringify(legacyAfter) === JSON.stringify(preRoles) ? `${legacyAfter.length} legacy unchanged` : `legacy rows CHANGED (${legacyAfter.length} vs ${preRoles.length})`}; ${addedProblems.length ? addedProblems.join("; ") : `${added.length} position rows as specified`}`);
  {
    const mp = added.filter((r) => r.positionOf?.template === "company_ceo"); const others = added.filter((r) => r.positionOf?.template !== "company_ceo");
    const mpOk = mp.filter((r) => r.locked === true && setStr(r.actions) === setStr(r7(ctx, FULL))).length;
    check(ctx, "G15L", "the two Managing Partner rows are stored locked and equal to full access; the other 18 unlocked",
      `2 Managing Partner rows locked at full access (${r7(ctx, FULL).length}); 18 others unlocked`,
      `${mpOk} Managing Partner rows locked at full access (${r7(ctx, FULL).length})${mp.length !== 2 ? ` [of ${mp.length}]` : ""}${mp.filter((r) => setStr(r.actions) !== setStr(r7(ctx, FULL))).map((r) => ` ${r.key} ${r.actions?.length}`).join("")}; `
      + `${others.filter((r) => r.locked === false).length} others unlocked${others.length !== 18 ? ` [of ${others.length}]` : ""}`);
  }
  const preById = new Map(pre.map((a) => [a.id, a]));
  const heldProblems = []; const unheldProblems = [];
  for (const [key, [, , tpl]] of Object.entries(POS)) {
    const row = added.find((r) => r.key === key);
    const holders = Object.entries(EXPECTED_POSITION).filter(([, k]) => k === key).map(([id]) => Number(id));
    if (!row) { (holders.length ? heldProblems : unheldProblems).push(`${key} missing`); continue; }
    if (holders.length) {
      const sets = [...new Set(holders.map((id) => setStr(preById.get(id)?.resolvedCapabilities)))];
      if (sets.length !== 1) heldProblems.push(`${key}: holders differ before the apply`);
      else if (setStr(row.actions) !== sets[0]) heldProblems.push(`${key}: row ${row.actions?.length} vs holders ${sets[0].split(",").length}`);
    } else if (setStr(row.actions) !== setStr(r7(ctx, TEMPLATE[tpl]))) unheldProblems.push(`${key}: row ${row.actions?.length} [${setStr(row.actions)}] vs ${tpl} ${r7(ctx, TEMPLATE[tpl]).length}`);
  }
  check(ctx, "G16", "each held row = the set its holders resolved to before the apply, CRM keys included (the page is raw under the pin; self-referential: both sides from this tree; G19 is independent)", "12 held rows = their holders' sets", heldProblems.join("; ") || "12 held rows = their holders' sets");
  // G16c: the CRM keys on disk, per row, against the hand copy of each template's CRM grant. Raw, so no rollout
  // setting can hide a missing key; every one of the ten rows must be there, so no row can pass by being absent.
  {
    const crmRows = Object.entries(POS).filter(([, [, , tpl]]) => CRM_OF_TEMPLATE[tpl]?.length);
    const line = (key, tpl, row) => {
      const want = CRM_OF_TEMPLATE[tpl];
      if (!row) return `${key} missing`;
      const lacking = want.filter((k) => !(Array.isArray(row.actions) && row.actions.includes(k)));
      return `${key} ${want.length - lacking.length}/${want.length}${lacking.length ? ` lacks ${lacking.join(",")}` : ""}`;
    };
    check(ctx, "G16c", "roles.json on disk: every CRM position row holds each CRM key its template grants (the hidden ones included), named per row",
      crmRows.map(([key, [, , tpl]]) => `${key} ${CRM_OF_TEMPLATE[tpl].length}/${CRM_OF_TEMPLATE[tpl].length}`).join("; "),
      crmRows.map(([key, [, , tpl]]) => line(key, tpl, added.find((r) => r.key === key))).join("; "));
  }
  check(ctx, "G17", "each unheld row = its template alone (a hand copy of the merged model's templates @ a23a03c + the split)", "8 unheld rows = their templates", unheldProblems.join("; ") || "8 unheld rows = their templates");
  const postById = new Map(post.map((a) => [a.id, a]));
  const selfDiffs = pre.filter((a) => setStr(a.resolvedCapabilities) !== setStr(postById.get(a.id)?.resolvedCapabilities)).map((a) => `#${a.id} ${a.name}`);
  check(ctx, "G18", "the apply changes nobody's resolved set on its own tree, CRM keys included (24 accounts, by name)", "0 of 24 changed", selfDiffs.length ? `changed: ${selfDiffs.join(", ")}` : "0 of 24 changed");
  // vs the deployed server's own figures
  if (!DEPLOYED) {
    check(ctx, "G19", "vs the deployed server: only receiveApprovalNotices, for today's recipients + Evander", "-", "COULD NOT LOOK: no base figures");
    check(ctx, "G20", "#16 vs the deployed server: gains nothing", "-", "COULD NOT LOOK: no base figures");
  } else {
    const RECIPIENT_NAMES = ["manager", "admin", "ceo", "coo", "cfo"];
    const recipients = DEPLOYED.filter((a) => RECIPIENT_NAMES.includes(String(a.roleKey)) || a.name === "Evander Ashdown").map((a) => a.id).sort((x, y) => x - y);
    const deviations = []; const gainers = [];
    for (const d of DEPLOYED) {
      if (d.id === 16) continue;
      const after = postById.get(d.id)?.resolvedCapabilities || [];
      const before = r7(ctx, d.resolvedCapabilities || []);
      const gained = after.filter((c) => !before.includes(c)); const lost = before.filter((c) => !after.includes(c));
      if (lost.length) deviations.push(`#${d.id} ${d.name} lost ${lost.join(",")}`);
      if (gained.some((c) => c !== "receiveApprovalNotices")) deviations.push(`#${d.id} ${d.name} gained ${gained.join(",")}`);
      if (gained.includes("receiveApprovalNotices")) gainers.push(d.id);
    }
    const missing = recipients.filter((id) => !gainers.includes(id)); const extra = gainers.filter((id) => !recipients.includes(id));
    if (missing.length) deviations.push(`recipients without receiveApprovalNotices: ${missing.map((x) => `#${x}`).join(",")}`);
    if (extra.length) deviations.push(`non-recipients gaining it: ${extra.map((x) => `#${x}`).join(",")}`);
    check(ctx, "G19", "vs the deployed server (every account but #16, by name): only receiveApprovalNotices, for today's recipients + Evander",
      "nothing lost; only receiveApprovalNotices, gained by exactly #1,#2,#13,#14,#17,#18",
      deviations.length ? deviations.join("; ") : `nothing lost; only receiveApprovalNotices, gained by exactly ${gainers.sort((x, y) => x - y).map((x) => `#${x}`).join(",")}`,
      `recipients by role name + Evander on the deployed page: ${recipients.map((x) => `#${x}`).join(",")}`);
    const dep16 = r7(ctx, DEPLOYED.find((a) => a.id === 16)?.resolvedCapabilities || []); const post16 = postById.get(16)?.resolvedCapabilities || [];
    const g16 = post16.filter((c) => !dep16.includes(c)); const l16 = dep16.filter((c) => !post16.includes(c));
    check(ctx, "G20", "#16 (disabled, but re-enable-able) vs the deployed server: gains and loses nothing", "none",
      [g16.length ? `gains ${g16.join(",")}` : "", l16.length ? `loses ${l16.join(",")}` : ""].filter(Boolean).join("; ") || "none", `status after: ${diskById.get(16)?.status}`);
  }

  // boot 4b — the Administrator re-enables #16 (decision 7: disabled, not deleted), the links the apply cleared
  // are tried, #16's set is read; then #16 is switched off again so the rest of the gate sees the applied state.
  h = await boot(ctx, S, {}, "boot 4b (re-enable #16)");
  try {
    const en = await call(h.cookie, "POST", "/integrations/odoo/accounts/16/status", { status: "active" });
    const st16 = readJson(path.join(S.data, "accounts.json"), []).find((a) => a.id === 16)?.status;
    const rT = await call("", "GET", `/integrations/odoo/password-reset/${encodeURIComponent(T16)}`);
    const iT = await call("", "GET", `/integrations/odoo/invites/${encodeURIComponent(`invite-${T16}`)}`);
    const page4b = await accountsPage(h.cookie);
    check(ctx, "G13e", "#16 re-enabled by the Administrator: active, and its pre-apply reset and invite links stay dead", "active; reset 400; invite 404",
      `${st16}; reset ${rT.status}; invite ${iT.status}`, `enable ${en.status} ${en.json?.code || en.json?.error || ""}`);
    if (DEPLOYED) {
      const dep16 = r7(ctx, DEPLOYED.find((a) => a.id === 16)?.resolvedCapabilities || []); const re16 = page4b.find((a) => a.id === 16) || {};
      const now16 = re16.resolvedCapabilities || [];
      const g = now16.filter((c) => !dep16.includes(c)); const l = dep16.filter((c) => !now16.includes(c));
      check(ctx, "G20e", "#16 RE-ENABLED on the split store vs the deployed server: active, gains and loses nothing", "active; none",
        `${re16.status}; ${[g.length ? `gains ${g.join(",")}` : "", l.length ? `loses ${l.join(",")}` : ""].filter(Boolean).join("; ") || "none"}`);
    } else check(ctx, "G20e", "#16 re-enabled vs the deployed server", "-", "COULD NOT LOOK: no base figures");
    await call(h.cookie, "POST", "/integrations/odoo/accounts/16/status", { status: "disabled" });
  } finally { await h.stop(); }

  // Plant a reset token (D12) and an invite token (DI3) on #16 (disabled on the change tree), server stopped.
  {
    const accts = readJson(path.join(S.data, "accounts.json"), []); const a16 = accts.find((a) => a.id === 16);
    Object.assign(a16, { passwordResetTokenHash: sha256(T16B), passwordResetAction: "dashboard-password-reset",
      passwordResetIssuedAt: new Date().toISOString(), passwordResetExpiresAt: new Date(Date.now() + 2 * 3600 * 1000).toISOString(),
      inviteTokenHash: sha256(T16I), inviteTokenAction: "dashboard-account-invitation", inviteIssuedAt: new Date().toISOString(),
      inviteExpiresAt: new Date(Date.now() + 2 * 3600 * 1000).toISOString(), inviteUsedAt: null });
    fs.writeFileSync(path.join(S.data, "accounts.json"), JSON.stringify(accts, null, 2));
  }
  const sPlanted = snap(S.data);
  const pw16Before = readJson(path.join(S.data, "accounts.json"), []).find((a) => a.id === 16)?.passwordHash;

  // boot 5 — no variable; the steady line, then the writers and the status route on this server
  h = await boot(ctx, S, {}, "boot 5");
  const l5 = h.lines(); const j5 = l5.join(" | ");
  const s5 = snap(S.data);
  check(ctx, "G21", "the next boot reports the applied store", "applied: 20 rows; 22 accounts on their own row; 0 dangling",
    /\] applied: 20 position row\(s\); 22 account\(s\) on their own position row; 0 naming a row that does not exist\./.test(j5)
      ? "applied: 20 rows; 22 accounts on their own row; 0 dangling" : `(${j5.slice(0, 220) || "no line"})`);
  check(ctx, "G22", "boot 5 writes nothing to the three stores", "none changed", changedFiles(sPlanted, s5).join(",") || "none changed");
  try {
    await writers(ctx, S, h);
    await disableEnable(ctx, S, h, pw16Before);
  } finally { await h.stop(); }
  await rosterRows(ctx, S, "WC");
  await managingPartner(ctx, S);
}

// boot 7 — the Managing Partner rows hand-drifted on disk; the every-boot full-access repair must put them back,
// and PUT /roles must refuse them (locked), while an unlocked position row still takes a PUT.
async function managingPartner(ctx, S) {
  const rolesPath = path.join(S.data, "roles.json");
  const rs = readJson(rolesPath, []);
  const kmp = rs.find((r) => r.key === "kozman.managing_partner"); const bmp = rs.find((r) => r.key === "benchmark.managing_partner");
  if (kmp) kmp.actions = [...kmp.actions.filter((k) => k !== "customizeKpis"), "resetPassword"];
  if (bmp) bmp.actions = bmp.actions.filter((k) => k !== "viewEmailCenter");
  fs.writeFileSync(rolesPath, `${JSON.stringify(rs, null, 2)}\n`);
  const planted = `${kmp ? "kozman drifted" : "no kozman row"}, ${bmp ? "benchmark drifted" : "no benchmark row"}`;
  const h = await boot(ctx, S, {}, "boot 7 (Managing Partner repair)");
  try {
    const disk = readJson(rolesPath, []);
    const page = await accountsPage(h.cookie);
    const halden = () => page.find((a) => a.id === 18)?.resolvedCapabilities || [];
    const rowState = (key) => { const r = disk.find((x) => x.key === key); return r ? `${setStr(r.actions) === setStr(r7(ctx, FULL)) ? "full" : `${r.actions?.length} not full`}${r.locked === true ? " locked" : " UNLOCKED"}` : "absent"; };
    check(ctx, "MP1", "hand-drifted Managing Partner rows are repaired to full access at boot and stay locked; Halden full",
      `kozman full locked; benchmark full locked; Halden full (${r7(ctx, FULL).length})`,
      `kozman ${rowState("kozman.managing_partner")}; benchmark ${rowState("benchmark.managing_partner")}; Halden ${setStr(halden()) === setStr(r7(ctx, FULL)) ? `full (${r7(ctx, FULL).length})` : halden().length}`,
      `${planted}; ${h.logs().split(/\r?\n/).filter((l) => /UID 1537: repaired/.test(l)).join(" ").slice(0, 160)}`);
    const before = fs.readFileSync(rolesPath);
    const put = (key) => { const r = disk.find((x) => x.key === key);
      return call(h.cookie, "PUT", `/integrations/odoo/roles/${encodeURIComponent(key)}`, { actions: r7(ctx, FULL).filter((k) => k !== "customizeKpis"), allowedPages: r?.allowedPages || [] }); };
    const p1 = await put("kozman.managing_partner"); const p2 = await put("benchmark.managing_partner");
    const after = fs.readFileSync(rolesPath);
    const page2 = await accountsPage(h.cookie); const halden2 = page2.find((a) => a.id === 18)?.resolvedCapabilities || [];
    check(ctx, "MP2", "the Administrator's PUT /roles on either Managing Partner row is refused; the store and Halden are unchanged",
      `403/403; roles.json unchanged; Halden full (${r7(ctx, FULL).length})`,
      `${p1.status}/${p2.status}; roles.json ${sha256(before) === sha256(after) ? "unchanged" : "CHANGED"}; Halden ${setStr(halden2) === setStr(r7(ctx, FULL)) ? `full (${r7(ctx, FULL).length})` : halden2.length}`, `${p1.json?.error || ""}`);
    const ctlKey = "benchmark.business_operations_executive"; const ctl = disk.find((x) => x.key === ctlKey);
    const want = (ctl?.actions || TEMPLATE.business_operations).filter((k) => k !== "viewInsights");
    const p3 = await call(h.cookie, "PUT", `/integrations/odoo/roles/${encodeURIComponent(ctlKey)}`, { actions: want, allowedPages: ctl?.allowedPages || [] });
    const saved = readJson(rolesPath, []).find((x) => x.key === ctlKey);
    check(ctx, "MP2c", "CONTROL for MP2: an unlocked, unheld position row takes the same kind of PUT", "200; saved without viewInsights",
      `${p3.status}; ${saved ? (setStr(saved.actions) === setStr(want) ? "saved without viewInsights" : `row ${saved.actions?.length}`) : "no row"}`, `${p3.json?.error || ""}`);
  } finally { await h.stop(); }
}

async function writers(ctx, S, h) {
  const admin = h.cookie;
  const inv = (name, email, position, roleTemplateKey, companyId) => call(admin, "POST", "/integrations/odoo/invites",
    { name, email, role: position, position, roleTemplateKey, companyId, rosterListed: true });
  const brand = `salma.brand.${RUN}@kozman.example.test`; const crmx = `omar.crm.${RUN}@kozman.example.test`; const cross = `tarek.cross.${RUN}@benchmark.example.test`;
  const r1 = await inv("Salma Brand", brand, "Brand & Partnerships Executive", "brand_partnerships", 1);
  const r2 = await inv("Omar Crm", crmx, "Brand & Partnerships Executive", "crm_executive", 1);
  const r3 = await inv("Tarek Cross", cross, "Tax Associate", "staff_basic", 2);
  const p7 = await call(admin, "PUT", "/integrations/odoo/accounts/7", { position: "Sr. Tax Associate", role: "Sr. Tax Associate", roleTemplateKey: "staff_senior" });
  const p9 = await call(admin, "PUT", "/integrations/odoo/accounts/9", { name: "Acton Alcott" });
  const p8 = await call(admin, "PUT", "/integrations/odoo/accounts/8", { position: "Sr. Tax Associate", role: "Sr. Tax Associate" });
  const p10 = await call(admin, "PUT", "/integrations/odoo/accounts/10", { companyId: 2, position: "Accountant", role: "Accountant" });
  const disk = readJson(path.join(S.data, "accounts.json"), []);
  const byEmail = (e) => disk.find((a) => a.email === e); const byIdD = (id) => disk.find((a) => a.id === id);
  const page = await accountsPage(admin);
  const res = (pred) => page.find(pred)?.resolvedCapabilities || [];
  const describe = (got, expected, label) => (setStr(got) === setStr(expected) ? label : `${got.length} [${setStr(got)}]`);
  const sBrand = res((a) => a.email === brand);
  check(ctx, "WA1", "invite Brand & Partnerships Executive @Kozman (brand_partnerships): positionKey", "kozman.brand_and_partnerships_executive",
    byEmail(brand)?.positionKey ?? "null", `invite ${r1.status} ${r1.json?.error || ""}`);
  check(ctx, "WA2", "...resolves to exactly the brand_partnerships template, its four CRM keys included (no manageMembers)", `exactly brand_partnerships (${r7(ctx, TEMPLATE.brand_partnerships).length})`,
    describe(sBrand, r7(ctx, TEMPLATE.brand_partnerships), `exactly brand_partnerships (${r7(ctx, TEMPLATE.brand_partnerships).length})`), `manageMembers: ${sBrand.includes("manageMembers")}`);
  check(ctx, "WA3", "same title with template crm_executive: no position; resolves as before the split", `null; crm_executive + operations row (${r7(ctx, [...TEMPLATE.crm_executive, ...OPERATIONS_ROW]).length})`,
    `${byEmail(crmx)?.positionKey ?? "null"}; ${describe(res((a) => a.email === crmx), r7(ctx, [...TEMPLATE.crm_executive, ...OPERATIONS_ROW]), `crm_executive + operations row (${r7(ctx, [...TEMPLATE.crm_executive, ...OPERATIONS_ROW]).length})`)}`, `invite ${r2.status} ${r2.json?.error || ""}`);
  check(ctx, "WA4", "a Kozman-only title invited at Benchmark: no position; staff_basic + employee row", "null; staff_basic + employee row (5)",
    `${byEmail(cross)?.positionKey ?? "null"}; ${describe(res((a) => a.email === cross), [...BASIC, ...EMPLOYEE_ROW], "staff_basic + employee row (5)")}`, `invite ${r3.status} ${r3.json?.error || ""}`);
  check(ctx, "WB1", "PUT #7 to Sr. Tax Associate + staff_senior: the position follows", "kozman.sr_tax_associate roleKey senior",
    `${byIdD(7)?.positionKey ?? "null"} roleKey ${byIdD(7)?.roleKey}`, `PUT ${p7.status} ${p7.json?.error || ""}`);
  check(ctx, "WB2", "...and #7 resolves to the Sr. Tax Associate set, hand-computed (staff_senior + the fixture senior row)", "staff_senior + senior row (11)",
    describe(res((a) => a.id === 7), [...SENIOR, ...SENIOR_ROW], "staff_senior + senior row (11)"), `#3 resolves ${res((a) => a.id === 3).length}`);
  check(ctx, "WB3", "a rename-only PUT on #9 keeps its position", "kozman.tax_associate", byIdD(9)?.positionKey ?? "null", `PUT ${p9.status} ${p9.json?.error || ""}`);
  check(ctx, "WB4", "PUT #8's title to Sr. Tax Associate but keep staff_basic: no position; still 5", "null; staff_basic + employee row (5)",
    `${byIdD(8)?.positionKey ?? "null"}; ${describe(res((a) => a.id === 8), [...BASIC, ...EMPLOYEE_ROW], "staff_basic + employee row (5)")}`, `PUT ${p8.status} ${p8.json?.error || ""}`);
  check(ctx, "WB5", "PUT #10 to Benchmark as Accountant: the position follows the company", "benchmark.accountant", byIdD(10)?.positionKey ?? "null", `PUT ${p10.status} ${p10.json?.error || ""}`);
}

async function disableEnable(ctx, S, h, pw16Before) {
  const admin = h.cookie; const data = S.data;
  const disk = () => readJson(path.join(data, "accounts.json"), []);
  const hester = await signIn(emailOf(13)); const monique = await signIn(emailOf(15)); const fenwick = await signIn(emailOf(14));
  if (hester.status !== 200 || monique.status !== 200 || fenwick.status !== 200) throw new Error(`fixture sign-ins failed: ${hester.status}/${monique.status}/${fenwick.status}`);
  const rl = await call(admin, "POST", "/integrations/odoo/accounts/13/reset-password-link", {});
  let token = null; try { token = new URL(rl.json?.resetLink).searchParams.get("reset"); } catch {}
  const v0 = await call("", "GET", `/integrations/odoo/password-reset/${encodeURIComponent(token || "none")}`);
  check(ctx, "D06c", "CONTROL: a reset link issued to Hester validates before the disable", 200, v0.status, `issue ${rl.status}`);
  const sessBefore = sessionCount(S.sessions, 13); const auditMax = maxAuditId(data);
  const d = await call(admin, "POST", "/integrations/odoo/accounts/13/status", { status: "disabled" });
  const a13 = disk().find((a) => a.id === 13) || {};
  check(ctx, "D01", "the Administrator disables Hester: status on disk", "disabled (was active)", `${a13.status} (was ${a13.statusBeforeDisable ?? "-"})`, `POST ${d.status} ${d.json?.code || d.json?.error || ""}`);
  const sessAfter = sessionCount(S.sessions, 13);
  check(ctx, "D02", "...her session files are gone from SESSION_DIR", "destroyed (>=1 -> 0)", sessBefore >= 1 && sessAfter === 0 ? "destroyed (>=1 -> 0)" : `${sessBefore} -> ${sessAfter}`);
  check(ctx, "D03", "...her live cookie is refused (the status check alone; session destruction is D02/D08)", 401, (await call(hester.cookie, "GET", "/integrations/odoo/me")).status);
  check(ctx, "D04", "...her sign-in is refused", 401, (await signIn(emailOf(13))).status);
  const aud1 = auditOf(data).filter((e) => Number(e?.id) > auditMax);
  const disEntry = aud1.find((e) => e.category === "security" && e.facts?.accountId === 13 && e.facts?.statusBefore === "active" && e.facts?.statusAfter === "disabled" && e.actorAccountId === 1);
  check(ctx, "D05", "...audit: security entry, #13 active -> disabled, by #1", "present", disEntry ? "present" : "absent", aud1.map((e) => `${e.category}: ${String(e.message).slice(0, 60)}`).join(" / "));
  check(ctx, "D06", "...the reset link issued before the disable no longer validates", 400, (await call("", "GET", `/integrations/odoo/password-reset/${encodeURIComponent(token || "none")}`)).status);
  const auditMax2 = maxAuditId(data);
  const e = await call(admin, "POST", "/integrations/odoo/accounts/13/status", { status: "active" });
  const hester2 = await signIn(emailOf(13));
  const enEntry = auditOf(data).filter((x) => Number(x?.id) > auditMax2).find((x) => x.category === "security" && x.facts?.accountId === 13 && x.facts?.statusAfter === "active");
  check(ctx, "D07", "enable: status active, sign-in works, an enabled audit entry", "active / sign-in 200 / enabled entry",
    `${disk().find((a) => a.id === 13)?.status} / sign-in ${hester2.status} / ${enEntry ? "enabled entry" : "no enabled entry"}`, `POST ${e.status} ${e.json?.code || e.json?.error || ""}`);
  check(ctx, "D08", "her PRE-disable cookie is still refused after the enable", 401, (await call(hester.cookie, "GET", "/integrations/odoo/me")).status);
  {
    const pwBefore = disk().find((a) => a.id === 13)?.passwordHash;
    const tv = await call("", "GET", `/integrations/odoo/password-reset/${encodeURIComponent(token || "none")}`);
    const tc = await call("", "POST", "/integrations/odoo/password-reset/complete", { token: token || "none", password: PW2, confirmation: PW2 });
    check(ctx, "D06e", "AFTER the enable, the reset link issued before the disable is still dead (the disable cleared it)", "400/400, password unchanged",
      `${tv.status}/${tc.status}, password ${disk().find((a) => a.id === 13)?.passwordHash === pwBefore ? "unchanged" : "CHANGED"}`);
  }
  const page = await accountsPage(admin);
  check(ctx, "D09c", "CONTROL: Monique holds manageMembers", true, (page.find((a) => a.id === 15)?.resolvedCapabilities || []).includes("manageMembers"));
  const before14 = JSON.stringify(disk().find((a) => a.id === 14)); const auditMax3 = maxAuditId(data);
  const m = await call(monique.cookie, "POST", "/integrations/odoo/accounts/14/status", { status: "disabled" });
  check(ctx, "D09", "Monique (manageMembers, not the Administrator) disabling #14 (base fails by CODE only; the effect is D10)", "403 ADMINISTRATOR_ONLY", `${m.status} ${m.json?.code || "-"}`);
  const aud3 = auditOf(data).filter((x) => Number(x?.id) > auditMax3 && x.facts?.accountId === 14);
  const f14 = await call(fenwick.cookie, "GET", "/integrations/odoo/me");
  check(ctx, "D10", "...and nothing changed for #14", "#14 unchanged / session 200 / 0 audit entries",
    `#14 ${JSON.stringify(disk().find((a) => a.id === 14)) === before14 ? "unchanged" : "CHANGED"} / session ${f14.status} / ${aud3.length} audit entries`);
  const x = await call(admin, "POST", "/integrations/odoo/accounts/1/status", { status: "disabled" });
  const meAdmin = await call(admin, "GET", "/integrations/odoo/me");
  check(ctx, "D11", "the Administrator cannot disable the Administrator (base fails by CODE only: 404; #1 stays active on both)", "400; #1 active; session 200",
    `${x.status}; #1 ${disk().find((a) => a.id === 1)?.status}; session ${meAdmin.status}`);
  const v16 = await call("", "GET", `/integrations/odoo/password-reset/${encodeURIComponent(T16B)}`);
  const c16 = await call("", "POST", "/integrations/odoo/password-reset/complete", { token: T16B, password: PW2, confirmation: PW2 });
  const pw16After = disk().find((a) => a.id === 16)?.passwordHash;
  check(ctx, "D12", "a reset token planted on the disabled #16 neither validates nor completes", "400/400, password unchanged",
    `${v16.status}/${c16.status}, password ${pw16After === pw16Before ? "unchanged" : "CHANGED"}`, `#16 status ${disk().find((a) => a.id === 16)?.status}`);

  // DI3 — an INVITE token planted beside it (liveInvite must refuse a disabled account).
  {
    const pw = disk().find((a) => a.id === 16)?.passwordHash;
    const vi = await call("", "GET", `/integrations/odoo/invites/${encodeURIComponent(T16I)}`);
    const ci = await call("", "POST", `/integrations/odoo/invites/${encodeURIComponent(T16I)}/complete`, { password: PW2, confirmation: PW2 });
    const a16 = disk().find((a) => a.id === 16) || {};
    check(ctx, "DI3", "an invite token planted on the disabled #16 neither validates nor completes", "404/404; #16 disabled; password unchanged",
      `${vi.status}/${ci.status}; #16 ${a16.status}; password ${a16.passwordHash === pw ? "unchanged" : "CHANGED"}`);
  }

  // DI0c/DI1/DI2 — an invite link produced by the routes: retrieved, then the invitee disabled, then re-enabled.
  {
    const email = `inas.invite.${RUN}@kozman.example.test`;
    const inv = await call(admin, "POST", "/integrations/odoo/invites", { name: "Inas Invite", email, role: "Tax Associate", position: "Tax Associate", roleTemplateKey: "staff_basic", companyId: 1, rosterListed: true });
    const id = Number(inv.json?.account?.id) || Number(disk().find((a) => a.email === email)?.id) || 0;
    const link = await call(admin, "POST", `/integrations/odoo/accounts/${id}/invite-link`, {});
    let it = null; try { it = new URL(link.json?.inviteLink).searchParams.get("invite"); } catch {}
    const g0 = await call("", "GET", `/integrations/odoo/invites/${encodeURIComponent(it || "none")}`);
    check(ctx, "DI0c", "CONTROL: an invite link the Administrator retrieves for a new invitee validates", 200, g0.status, `invite ${inv.status}, link ${link.status}, #${id}`);
    const dis = await call(admin, "POST", `/integrations/odoo/accounts/${id}/status`, { status: "disabled" });
    const a1 = disk().find((a) => a.id === id) || {};
    const g1 = await call("", "GET", `/integrations/odoo/invites/${encodeURIComponent(it || "none")}`);
    const nulls = ["inviteTokenHash", "inviteTokenAction", "inviteIssuedAt", "inviteExpiresAt"].filter((k) => a1[k] === null).length;
    check(ctx, "DI1", "the Administrator disables the invitee: disabled on disk, invite fields cleared, the link dead", "disabled (was invited); 4 invite fields null; link 404",
      `${a1.status} (was ${a1.statusBeforeDisable ?? "-"}); ${nulls} invite fields null; link ${g1.status}`, `POST ${dis.status} ${dis.json?.code || dis.json?.error || ""}`);
    const en = await call(admin, "POST", `/integrations/odoo/accounts/${id}/status`, { status: "active" });
    const a2 = disk().find((a) => a.id === id) || {};
    const g2 = await call("", "GET", `/integrations/odoo/invites/${encodeURIComponent(it || "none")}`);
    const c2 = await call("", "POST", `/integrations/odoo/invites/${encodeURIComponent(it || "none")}/complete`, { password: PW2, confirmation: PW2 });
    check(ctx, "DI2", "re-enabled, the invitee is invited again and the OLD link is still dead (the disable cleared it)", "invited; link 404; complete 404",
      `${disk().find((a) => a.id === id)?.status}; link ${g2.status}; complete ${c2.status}`, `enable ${en.status}; status right after enable ${a2.status}`);
  }

  // DH1 — a disabled account cannot be re-invited, not even by Halden (manageMembers, not the Administrator).
  {
    const dis = await call(admin, "POST", "/integrations/odoo/accounts/12/status", { status: "disabled" });
    const halden = await signIn(emailOf(18));
    if (halden.status !== 200) throw new Error(`Halden's sign-in failed: ${halden.status}`);
    const before = JSON.stringify(disk().find((a) => a.id === 12));
    const ri = await call(halden.cookie, "POST", "/integrations/odoo/invites", { name: "Marlow Mercer", email: emailOf(12), role: "Jr. Tax Associate", position: "Jr. Tax Associate", roleKey: "employee", companyId: 1, rosterListed: true });
    const rl2 = await call(halden.cookie, "POST", "/integrations/odoo/accounts/12/invite-link", {});
    const a12 = disk().find((a) => a.id === 12) || {};
    const si = await signIn(emailOf(12));
    check(ctx, "DH1", "Halden re-inviting the disabled #12: 409 ACCOUNT_DISABLED; his invite-link 409; #12 untouched, still disabled, no token; sign-in 401",
      "409 ACCOUNT_DISABLED; link 409; record unchanged, disabled, no invite token; sign-in 401",
      `${ri.status} ${ri.json?.code || "-"}; link ${rl2.status}; record ${JSON.stringify(a12) === before ? "unchanged" : "CHANGED"}, ${a12.status}, ${a12.inviteTokenHash ? "invite token" : "no invite token"}; sign-in ${si.status}`,
      `disable ${dis.status} ${dis.json?.code || dis.json?.error || ""}; ${ri.json?.error || ""}`);
  }
}

// Roster reconciliation through the tree's own module; then a boot to read the created account's resolved set.
async function rosterRows(ctx, S, prefix) {
  const mod = await import(pathToFileURL(path.join(ctx.tree, "server", "company-account-reconciliation.mjs")).href);
  const email = `marisande.somerset.${RUN}@kozman.example.test`;
  const sheets = [{ name: "Kozman", rows: [["#", "Name", "Email", "Position", "Status", "Department"],
    [1, "Marisande Somerset", email, "Sr. Executive - Strategic Partnerships & Executive office", "Active", "Partnerships"]] }];
  const { desired, skipped } = mod.desiredRosterAccounts(sheets, COMPANY);
  const accountsPath = path.join(S.data, "accounts.json"); const rolesPath = path.join(S.data, "roles.json"); const auditPath = path.join(S.data, "audit-log.json");
  if (!fs.existsSync(auditPath)) fs.writeFileSync(auditPath, "[]");
  const sourceHash = sha256(`rsx-roster-${RUN}`);
  const preview = mod.createAccountReconciliationPreview({ accountsPath, rolesPath, desired, sourceHash, skipped, authenticatedAccountId: 1 });
  mod.applyAccountReconciliation({ accountsPath, rolesPath, auditPath, sessionDir: S.sessions, desired, sourceHash, skipped,
    previewToken: preview.previewToken, authenticatedAccountId: 1 });
  const stored = readJson(accountsPath, []).find((a) => a.email === email);
  const h = await boot(ctx, S, {}, `${prefix} read`);
  let resolved = [];
  try { resolved = (await accountsPage(h.cookie)).find((a) => a.email === email)?.resolvedCapabilities || []; } finally { await h.stop(); }
  const describe = (got, expected, label) => (setStr(got) === setStr(expected) ? label : `${got.length} [${setStr(got)}]`);
  const note = `created #${stored?.id} "${stored?.position}" template ${stored?.roleTemplateKey}, desired ${desired.length}`;
  if (prefix === "WC") {
    check(ctx, "WC1", "roster reconciliation on the SPLIT store creates Marisande on her position", "kozman.sr_executive_strategic_partnerships_and_executive_office",
      stored ? (stored.positionKey ?? "null") : "(not created)", note);
    check(ctx, "WC2", "...and she resolves to exactly crm_executive (17, its four CRM keys included; no manageMembers, no manageClientContacts)", `exactly crm_executive (${r7(ctx, TEMPLATE.crm_executive).length})`,
      describe(resolved, r7(ctx, TEMPLATE.crm_executive), `exactly crm_executive (${r7(ctx, TEMPLATE.crm_executive).length})`));
  } else {
    check(ctx, "WD1", "roster reconciliation on an UNSPLIT store: no position", "null", stored ? (stored.positionKey ?? "null") : "(not created)", note);
    check(ctx, "WD2", "...and she resolves as today: crm_executive + operations row (19)", `crm_executive + operations row (${r7(ctx, [...TEMPLATE.crm_executive, ...OPERATIONS_ROW]).length})`,
      describe(resolved, r7(ctx, [...TEMPLATE.crm_executive, ...OPERATIONS_ROW]), `crm_executive + operations row (${r7(ctx, [...TEMPLATE.crm_executive, ...OPERATIONS_ROW]).length})`));
  }
}

async function unsplitRoster(ctx) {
  const S = scenarioDir(ctx, "unsplit");
  seedStore(S);
  await rosterRows(ctx, S, "WD");
}

// ── VISIBLE: one pass at CRM_ROLLOUT=admin, the live setting today ──────────────────────────────────────
// Only the visible no-regression: what each account sees on the page before and after the apply, and against the
// deployed server at the same setting. The page hides the six CRM keys from all but the Administrator here, so
// these rows cannot see a lost CRM key; G16c, G18 and G19 (rollout=all) are the rows that can.
let DEPLOYED_VISIBLE = null;   // the base tree's /accounts on the gate seed at rollout=admin
async function visiblePass(ctx) {
  const S = scenarioDir(ctx, "visible");
  seedStore(S);
  const pin = { CRM_ROLLOUT: "admin" };
  const crmOf = (a) => (a?.resolvedCapabilities || []).filter((k) => CRM6.includes(k));
  let h = await boot(ctx, S, pin, "visible: plan (rollout=admin)");
  const hash = planHashOf(h.lines());
  const crmLine = h.logs().split(/\r?\n/).find((l) => l.startsWith("[crm] rollout=")) || "";
  let pre = [];
  try { pre = await accountsPage(h.cookie); } finally { await h.stop(); }
  if (ctx.label === "BASE") DEPLOYED_VISIBLE = pre;
  const showing = pre.filter((a) => a.id !== 1 && crmOf(a).length);
  check(ctx, "VA0", "CONTROL for the admin pin: the boot says rollout=admin; only the Administrator's page set shows CRM keys",
    "rollout=admin; #1 shows 6 CRM keys; 0 of 23 others show any",
    `${/^\[crm\] rollout=admin /.test(crmLine) ? "rollout=admin" : `(${crmLine || "no [crm] rollout line"})`}; #1 shows ${crmOf(pre.find((a) => a.id === 1)).length} CRM keys; `
      + `${showing.length} of ${pre.length - 1} others show any`, showing.map((a) => `#${a.id} ${crmOf(a).join(",")}`).join("; "));
  h = await boot(ctx, S, { ...pin, ROLE_SPLIT_APPLY: hash || `no-plan-hash-on-this-tree-${RUN}` }, "visible: apply (rollout=admin)");
  const j2 = h.lines().join(" | ");
  let post = [];
  try { post = await accountsPage(h.cookie); } finally { await h.stop(); }
  const postById = new Map(post.map((a) => [a.id, a]));
  const changed = pre.filter((a) => setStr(a.resolvedCapabilities) !== setStr(postById.get(a.id)?.resolvedCapabilities)).map((a) => `#${a.id} ${a.name}`);
  const step = /\] APPLIED:/.test(j2) ? "APPLIED" : j2 ? "not applied" : "no role-split step";
  check(ctx, "VA1", "rollout=admin: the apply changes nobody's VISIBLE set (24 accounts, by name; blind to CRM keys by design)",
    `${ctx.label === "BASE" ? "no role-split step" : "APPLIED"}; 0 of 24 visible sets changed`,
    `${step}; ${changed.length ? `changed: ${changed.join(", ")}` : `0 of ${pre.length} visible sets changed`}`, j2.slice(0, 200));
  if (!DEPLOYED_VISIBLE) { check(ctx, "VA2", "rollout=admin: vs the deployed server at the same pin", "-", "COULD NOT LOOK: no base figures"); return; }
  const deviations = []; const gainers = [];
  for (const d of DEPLOYED_VISIBLE) {
    const now = postById.get(d.id)?.resolvedCapabilities || []; const was = r7(ctx, d.resolvedCapabilities || []);
    const lost = was.filter((c) => !now.includes(c)); const gained = now.filter((c) => !was.includes(c));
    if (lost.length) deviations.push(`#${d.id} ${d.name} lost ${lost.join(",")}`);
    if (gained.some((c) => c !== "receiveApprovalNotices")) deviations.push(`#${d.id} ${d.name} gained ${gained.join(",")}`);
    if (gained.includes("receiveApprovalNotices")) gainers.push(`#${d.id}`);
  }
  check(ctx, "VA2", "rollout=admin: vs the deployed server at the same pin (every account): nothing visible lost; no visible gain but receiveApprovalNotices",
    "nothing visible lost; no visible gain but receiveApprovalNotices",
    deviations.length ? deviations.join("; ") : "nothing visible lost; no visible gain but receiveApprovalNotices",
    `receiveApprovalNotices gained by: ${gainers.join(",") || "nobody"}`);
}

// ── REFUSALS ─────────────────────────────────────────────────────────────────────────────────────────
async function refusal(ctx, tag, mutate, mustName, extraCheck = () => "", env = {}) {
  const S = scenarioDir(ctx, `refusal-${tag}`);
  seedStore(S, mutate);
  let h = await boot(ctx, S, env, "plan"); const l1 = h.lines(); await h.stop();
  const hash = planHashOf(l1); const s1 = snap(S.data); const j1 = l1.join(" | ");
  h = await boot(ctx, S, { ...env, ROLE_SPLIT_APPLY: hash || `no-plan-hash-on-this-tree-${RUN}` }, "apply"); const l2 = h.lines(); await h.stop();
  const s2 = snap(S.data); const j2 = l2.join(" | ");
  const names = (j) => mustName.every((x) => j.includes(x));
  check(ctx, `R${tag}1`, `the plan says it would be REFUSED, naming ${mustName.join(" and ")}`, "would be REFUSED, naming it",
    /would be REFUSED/.test(j1) && names(j1) ? "would be REFUSED, naming it" : `(${j1.slice(0, 220) || "no line"})`, j1.slice(0, 400));
  check(ctx, `R${tag}2`, "applying with that plan's own hash still refuses", "REFUSED, nothing changed, naming it",
    j2.includes("[role-split] REFUSED, nothing changed") && names(j2) ? "REFUSED, nothing changed, naming it" : `(${j2.slice(0, 220) || "no line"})`);
  const ledger = readJson(path.join(S.data, "role-migrations.json"), []);
  check(ctx, `R${tag}3`, "...stores byte-identical, ledger without the id, no backups", "unchanged; not recorded; 0 backups" + extraCheck(true),
    `${changedFiles(s1, s2).join(",") || "unchanged"}; ${ledger.includes(MIGRATION_ID) ? "recorded" : "not recorded"}; ${roleSplitBackups(S.data).length} backups${extraCheck(false, S)}`);
}

// A STALE approval: the store changes (through a route) between the rehearsal and the apply.
async function stale(ctx) {
  const S = scenarioDir(ctx, "stale");
  seedStore(S);
  let h = await boot(ctx, S, {}, "rehearsal"); const h1 = planHashOf(h.lines());
  let put;
  try { put = await call(h.cookie, "PUT", "/integrations/odoo/accounts/12", { position: "Tax Associate", role: "Tax Associate" }); } finally { await h.stop(); }
  const s1 = snap(S.data);
  h = await boot(ctx, S, { ROLE_SPLIT_APPLY: h1 || `no-plan-hash-on-this-tree-${RUN}` }, "apply the stale approval"); const j2 = h.lines().join(" | "); await h.stop();
  const s2 = snap(S.data);
  const live = j2.match(/but the live stores give ([0-9a-f]{64})/)?.[1] || null;
  check(ctx, "ST1", "a title changed after the rehearsal: applying the OLD hash is REFUSED, naming it and a different live hash",
    "REFUSED naming the approved hash and a different live hash",
    j2.includes("[role-split] REFUSED, nothing changed") && h1 && j2.includes(`names ${h1}`) && live && live !== h1
      ? "REFUSED naming the approved hash and a different live hash" : `(${j2.slice(0, 220) || "no line"})`, `PUT #12 ${put?.status}`);
  const acc = readJson(path.join(S.data, "accounts.json"), []); const ledger = readJson(path.join(S.data, "role-migrations.json"), []);
  check(ctx, "ST2", "...nothing applied: stores byte-identical to the post-PUT state (#12 retitled), 0 backups, not recorded, 0 positionKeys, #16 active",
    "#12 retitled; unchanged; 0 backups; not recorded; 0 positionKeys; #16 active",
    `#12 ${acc.find((a) => a.id === 12)?.position === "Tax Associate" ? "retitled" : "NOT retitled"}; ${changedFiles(s1, s2).join(",") || "unchanged"}; ${roleSplitBackups(S.data).length} backups; `
    + `${ledger.includes(MIGRATION_ID) ? "recorded" : "not recorded"}; ${positionKeysOn(acc)} positionKeys; #16 ${acc.find((a) => a.id === 16)?.status}`);
  h = await boot(ctx, S, {}, "re-rehearsal"); const h3 = planHashOf(h.lines()); await h.stop();
  check(ctx, "ST3", "the next rehearsal prints exactly the live hash the refusal named (not the approved one)", "the named live hash",
    h3 && live && h3 === live && h3 !== h1 ? "the named live hash" : `rehearsal ${h3} / named ${live} / approved ${h1}`);
}

// ── ROLLBACK ─────────────────────────────────────────────────────────────────────────────────────────
async function rollbackReadOnly(ctx, file) {
  const tag = file === "accounts.json" ? "ro-accounts" : "ro-roles";
  const S = scenarioDir(ctx, `rollback-${tag}`);
  seedStore(S);
  let h = await boot(ctx, S, {}, "plan"); const hash = planHashOf(h.lines()); await h.stop();
  const s1 = snap(S.data);
  const target = path.join(S.data, file);
  fs.chmodSync(target, 0o444);
  let writable = true; try { fs.accessSync(target, fs.constants.W_OK); } catch { writable = false; }
  if (writable) surprises.push(`${ctx.label} ${tag}: ${file} is still writable after chmod 0o444`);
  let j2 = "";
  try {
    h = await boot(ctx, S, { ROLE_SPLIT_APPLY: hash || `no-plan-hash-on-this-tree-${RUN}` }, `apply with ${file} read-only`);
    j2 = h.lines().join(" | "); await h.stop();
  } finally { fs.chmodSync(target, 0o666); }
  const s2 = snap(S.data); const ledger = readJson(path.join(S.data, "role-migrations.json"), []);
  const recorded = ledger.includes(MIGRATION_ID) ? "recorded" : "not recorded";
  if (file === "accounts.json") {
    check(ctx, "K1", "accounts.json read-only: rolled back, graded by the stores' sha256 (the line only has to agree)",
      "FAILED and ROLLED BACK (the account store could not be written; accounts.json = pre (line: unchanged); roles.json = pre (line: restored); not recorded",
      `${rollbackReport(j2, "the account store could not be written", s1, s2)}; ${recorded}`, j2.slice(0, 500));
    const tmps = fs.readdirSync(S.data).filter((f) => f.endsWith(".tmp"));
    check(ctx, "K2", "CONTROL (read-only through the boot, so it cannot change): accounts.json byte-identical; no stray .tmp in DATA_DIR", "unchanged; 0 .tmp",
      `${changedFiles(s1, s2, ["accounts.json"]).length ? "CHANGED" : "unchanged"}; ${tmps.length} .tmp`, tmps.join(", "));
    const rolesNow = readJson(path.join(S.data, "roles.json"), []);
    check(ctx, "K3", "...roles.json byte-identical", "unchanged", changedFiles(s1, s2, ["roles.json"]).length ? `CHANGED (${rolesNow.length} rows on disk, ${rolesNow.filter((r) => r?.positionOf).length} position rows)` : "unchanged");
    check(ctx, "K4", "...the ledger does not record the id", "not recorded", recorded);
    h = await boot(ctx, S, {}, "re-plan after the attribute is restored"); const j3 = h.lines().join(" | "); await h.stop();
    check(ctx, "K5", "after restoring the attribute, the next boot plans cleanly with the SAME hash (NOT APPLIED, no refusal)", "NOT APPLIED, same hash, no refusal",
      /\] NOT APPLIED: plan [0-9a-f]{64}/.test(j3) && !/would be REFUSED/.test(j3) && hash && planHashOf(h.lines()) === hash ? "NOT APPLIED, same hash, no refusal" : `(${j3.slice(0, 260) || "no line"})`);
  } else {
    check(ctx, "K6", "roles.json read-only: rolled back, graded by the stores' sha256 (the line only has to agree)",
      "FAILED and ROLLED BACK (the role store could not be written; accounts.json = pre (line: unchanged); roles.json = pre (line: unchanged); not recorded",
      `${rollbackReport(j2, "the role store could not be written", s1, s2)}; ${recorded}`, j2.slice(0, 500));
    check(ctx, "K7", "CONTROL (nothing is written before the failing roles write): both stores byte-identical, ledger without the id",
      "unchanged; not recorded", `${changedFiles(s1, s2).join(",") || "unchanged"}; ${recorded}`);
  }
}

async function rollbackReread(ctx) {
  const S = scenarioDir(ctx, "rollback-reread");
  seedStore(S, (accounts) => accounts.push({ id: 25, name: "Rollback Probe", email: `rollback.probe.${RUN}@kozman.example.test`, role: "Intern", position: "Intern",
    roleKey: "employee", roleTemplateKey: "staff_basic", companyId: 1, allowedPages: null, clientId: null, capabilities: [],
    capabilityOverrides: { allow: [], deny: [] }, status: `invited${RLO}`, passwordHash: null, createdAt: new Date().toISOString(), invitedBy: "rsx fixture", rosterListed: false }));
  let h = await boot(ctx, S, {}, "plan"); const hash = planHashOf(h.lines()); await h.stop();
  const s1 = snap(S.data);
  h = await boot(ctx, S, { ROLE_SPLIT_APPLY: hash || `no-plan-hash-on-this-tree-${RUN}` }, "apply"); const j2 = h.lines().join(" | "); await h.stop();
  const s2 = snap(S.data); const ledger = readJson(path.join(S.data, "role-migrations.json"), []);
  const recorded = ledger.includes(MIGRATION_ID) ? "recorded" : "not recorded";
  check(ctx, "K8", "a write that re-reads differently: rolled back, graded by the stores' sha256 (the line only has to agree)",
    "FAILED and ROLLED BACK (the re-read differs from the plan; accounts.json = pre (line: restored); roles.json = pre (line: restored); not recorded",
    `${rollbackReport(j2, "the re-read differs from the plan", s1, s2)}; ${recorded}`, j2.slice(0, 400));
  check(ctx, "K9", "...both stores byte-identical, ledger without the id", "unchanged; not recorded", `${changedFiles(s1, s2).join(",") || "unchanged"}; ${recorded}`);
  h = await boot(ctx, S, {}, "re-plan"); const j3 = h.lines().join(" | "); const h3 = planHashOf(h.lines()); await h.stop();
  check(ctx, "K10", "the next boot plans cleanly with the SAME hash (NOT APPLIED, no refusal)", "NOT APPLIED, same hash, no refusal",
    /\] NOT APPLIED: plan [0-9a-f]{64}/.test(j3) && !/would be REFUSED/.test(j3) && hash && h3 === hash ? "NOT APPLIED, same hash, no refusal" : `(${j3.slice(0, 260) || "no line"})`);
}

// The ledger cannot be written: the apply must be undone, the RUNNING server must hold the pre-apply state, and
// the approved hash must still apply once the fault is cleared.
async function rollbackLedger(ctx) {
  const S = scenarioDir(ctx, "rollback-ledger");
  seedStore(S);
  let h = await boot(ctx, S, {}, "plan"); const hash = planHashOf(h.lines()); await h.stop();
  const s1 = snap(S.data); const auditMax = maxAuditId(S.data);
  const ledgerPath = path.join(S.data, "role-migrations.json");
  fs.chmodSync(ledgerPath, 0o444);
  let writable = true; try { fs.accessSync(ledgerPath, fs.constants.W_OK); } catch { writable = false; }
  if (writable) surprises.push(`${ctx.label} rollback-ledger: role-migrations.json is still writable after chmod 0o444`);
  let j2 = ""; let s2 = null; let mem = []; let w = [];
  const probeName = `Abner Rowan Thackeray ${RUN}`;
  try {
    h = await boot(ctx, S, { ROLE_SPLIT_APPLY: hash || `no-plan-hash-on-this-tree-${RUN}` }, "apply with the ledger read-only");
    try {
      j2 = h.lines().join(" | "); s2 = snap(S.data);
      mem = await accountsPage(h.cookie);
      const put = await call(h.cookie, "PUT", "/integrations/odoo/accounts/3", { name: probeName });
      const post = await call(h.cookie, "POST", "/integrations/odoo/roles", { label: `Rsx Probe ${RUN}`, actions: ["viewDashboard"], allowedPages: ["dashboard"] });
      const del = post.json?.role?.key ? await call(h.cookie, "DELETE", `/integrations/odoo/roles/${encodeURIComponent(post.json.role.key)}`) : { status: "-" };
      w = [put.status, post.status, del.status];
    } finally { await h.stop(); }
  } finally { fs.chmodSync(ledgerPath, 0o666); }
  const newAudit = auditOf(S.data).filter((e) => Number(e?.id) > auditMax);
  const splitAudit = newAudit.filter((e) => (e.category === "roles" && e.facts?.planHash) || (e.category === "security" && e.facts?.accountId === 16)).length;
  check(ctx, "KL1", "role-migrations.json read-only: the apply is undone, graded by sha256; ledger as before; no role-split audit entry",
    "FAILED and ROLLED BACK (the migration ledger could not be written; accounts.json = pre (line: restored); roles.json = pre (line: restored); ledger = pre; 0 role-split audit entries",
    `${rollbackReport(j2, "the migration ledger could not be written", s1, s2)}; ledger ${sameBytes(s1, s2, "role-migrations.json") ? "= pre" : "CHANGED"}; ${splitAudit} role-split audit entries`, j2.slice(0, 500));
  const accD = readJson(path.join(S.data, "accounts.json"), []); const rolesD = readJson(path.join(S.data, "roles.json"), []);
  const rolesPre = JSON.parse(s1["roles.json"]);
  check(ctx, "KL2", "the RUNNING server after that rollback holds the pre-apply state: an ordinary rename + a role write put no position on disk",
    "memory: 0 positionKeys, #16 active; writes 200/200/200; #3 renamed on disk; disk: 0 positionKeys, #16 active, 0 position rows, roles = pre",
    `memory: ${positionKeysOn(mem)} positionKeys, #16 ${mem.find((a) => a.id === 16)?.status}; writes ${w.join("/")}; #3 ${accD.find((a) => a.id === 3)?.name === probeName ? "renamed" : "NOT renamed"} on disk; `
    + `disk: ${positionKeysOn(accD)} positionKeys, #16 ${accD.find((a) => a.id === 16)?.status}, ${positionRowsIn(rolesD)} position rows, roles ${JSON.stringify(rolesD) === JSON.stringify(rolesPre) ? "= pre" : "CHANGED"}`);
  h = await boot(ctx, S, {}, "re-plan with the ledger writable"); const j3 = h.lines().join(" | "); const h3 = planHashOf(h.lines()); await h.stop();
  check(ctx, "KL3", "with the attribute restored, the next boot plans cleanly with the SAME hash", "NOT APPLIED, same hash, no refusal",
    /\] NOT APPLIED: plan [0-9a-f]{64}/.test(j3) && !/would be REFUSED/.test(j3) && hash && h3 === hash ? "NOT APPLIED, same hash, no refusal" : `(${j3.slice(0, 260) || "no line"})`);
  h = await boot(ctx, S, { ROLE_SPLIT_APPLY: hash || `no-plan-hash-on-this-tree-${RUN}` }, "re-apply"); const j4 = h.lines().join(" | "); await h.stop();
  const acc4 = readJson(path.join(S.data, "accounts.json"), []); const led4 = readJson(ledgerPath, []);
  check(ctx, "KL4", "...and the same approved hash now applies", "APPLIED; recorded; 22 positioned",
    `${/\] APPLIED:/.test(j4) ? "APPLIED" : "not applied"}; ${led4.includes(MIGRATION_ID) ? "recorded" : "not recorded"}; ${positionKeysOn(acc4)} positioned`, j4.slice(0, 300));
}

// ── WRITER DISAGREEMENT ──────────────────────────────────────────────────────────────────────────────
async function mismatch(ctx) {
  const S = scenarioDir(ctx, "mismatch");
  seedStore(S, (accounts) => { const n = accounts.find((a) => a.id === 24); n.roleKey = "senior"; n.roleTemplateKey = "staff_senior"; });
  let h = await boot(ctx, S, {}, "plan"); const hash = planHashOf(h.lines()); const j1 = h.lines().join(" | ");
  const pre24 = (await accountsPage(h.cookie)).find((a) => a.id === 24)?.resolvedCapabilities || [];
  await h.stop();
  const auditMax = maxAuditId(S.data);
  h = await boot(ctx, S, { ROLE_SPLIT_APPLY: hash || `no-plan-hash-on-this-tree-${RUN}` }, "apply"); const j2 = h.lines().join(" | ");
  let post24 = [];
  try { post24 = (await accountsPage(h.cookie)).find((a) => a.id === 24)?.resolvedCapabilities || []; } finally { await h.stop(); }
  const d24 = readJson(path.join(S.data, "accounts.json"), []).find((a) => a.id === 24) || {};
  const row = readJson(path.join(S.data, "roles.json"), []).find((r) => r?.key === "benchmark.junior_accountant");
  const aRoles = auditOf(S.data).filter((e) => Number(e?.id) > auditMax).find((e) => e.category === "roles" && e.facts?.planHash === hash);
  const counted = j1.match(/(\d+) account\(s\) positioned, (\d+) kept on their current row/);
  check(ctx, "MM1", "a holder whose template differs from his title's is KEPT on his current row: counted as kept, applied, unpositioned",
    "21 positioned, 3 kept; APPLIED; #24 no positionKey; audit omits #24",
    `${counted ? `${counted[1]} positioned, ${counted[2]} kept` : "no count"}; ${/\] APPLIED:/.test(j2) ? "APPLIED" : "not applied"}; #24 ${d24.positionKey ? `on ${d24.positionKey}` : "no positionKey"}; `
    + `audit ${aRoles ? (aRoles.facts.assignments.some((x) => x.id === 24) ? "names #24" : "omits #24") : "absent"}`);
  check(ctx, "MM1b", "...#24 resolves as before (staff_senior + senior row), and benchmark.junior_accountant is the staff_basic template alone",
    "#24 as before (11); row = staff_basic (5)",
    `#24 ${setStr(post24) === setStr(pre24) && setStr(pre24) === setStr([...SENIOR, ...SENIOR_ROW]) ? `as before (${pre24.length})` : `${pre24.length} -> ${post24.length}`}; `
    + `row = ${row ? (setStr(row.actions) === setStr(BASIC) ? "staff_basic (5)" : `${row.actions?.length} [${setStr(row.actions)}]`) : "absent"}`);
  h = await boot(ctx, S, {}, "writers");
  const newbie = `youssef.new.${RUN}@benchmark.example.test`;
  let put; let invite; let page;
  try {
    put = await call(h.cookie, "PUT", "/integrations/odoo/accounts/24", { name: "Naylor Ebdon" });
    invite = await call(h.cookie, "POST", "/integrations/odoo/invites", { name: "Youssef New", email: newbie, role: "Junior Accountant", position: "Junior Accountant", roleTemplateKey: "staff_basic", companyId: 2, rosterListed: true });
    page = await accountsPage(h.cookie);
  } finally { await h.stop(); }
  const disk = readJson(path.join(S.data, "accounts.json"), []);
  const after24 = page.find((a) => a.id === 24)?.resolvedCapabilities || [];
  check(ctx, "MM2", "a rename-only PUT on #24 keeps him unpositioned, on his 11", "null; 11",
    `${disk.find((a) => a.id === 24)?.positionKey ?? "null"}; ${setStr(after24) === setStr([...SENIOR, ...SENIOR_ROW]) ? "11" : `${after24.length} [${setStr(after24)}]`}`,
    `PUT ${put.status}; #24 resolves ${pre24.length} -> ${after24.length}`);
  const nb = page.find((a) => a.email === newbie)?.resolvedCapabilities || [];
  check(ctx, "MM3", "a new Benchmark Junior Accountant (staff_basic) resolves to staff_basic + employee row (5), as on base", "staff_basic + employee row (5)",
    setStr(nb) === setStr([...BASIC, ...EMPLOYEE_ROW]) ? "staff_basic + employee row (5)" : `${nb.length} [${setStr(nb)}]`,
    `invite ${invite.status}; positionKey ${disk.find((a) => a.email === newbie)?.positionKey ?? "null"}`);
}

// ── EDGE: overrides, a client, a title with no position, dashes ─────────────────────────────────────
async function edge(ctx) {
  const S = scenarioDir(ctx, "edge");
  const clientEmail = `clara.client.${RUN}@client.example.test`; const internEmail = `ines.intern.${RUN}@kozman.example.test`;
  const dashTitle = `Sr. Accountant ${EN_DASH} Team Leader`;
  seedStore(S, (accounts) => {
    const now = new Date().toISOString();
    accounts.find((a) => a.id === 13).capabilityOverrides = { allow: ["viewInsights"], deny: [] };
    accounts.find((a) => a.id === 14).capabilityOverrides = { allow: [], deny: ["editTaskPriority"] };
    const common = { allowedPages: null, clientId: null, capabilities: [], capabilityOverrides: { allow: [], deny: [] }, status: "active",
      passwordHash: PW_HASH, createdAt: now, invitedBy: "rsx fixture" };
    accounts.push({ id: 25, name: "Clara Client", email: clientEmail, role: "Client", position: "Client", roleKey: "client", roleTemplateKey: "client",
      companyId: null, rosterListed: false, ...common });
    accounts.push({ id: 26, name: "Ines Intern", email: internEmail, role: "Audit Intern", position: "Audit Intern", roleKey: "employee",
      roleTemplateKey: "staff_basic", companyId: K, rosterListed: true, ...common });
    accounts.push({ id: 27, name: "Nour Endash", email: `nour.endash.${RUN}@benchmark.example.test`, role: dashTitle, position: dashTitle,
      roleKey: "manager", roleTemplateKey: "staff_oversight", companyId: B, rosterListed: true, ...common });
  });
  let h = await boot(ctx, S, {}, "plan"); const hash = planHashOf(h.lines()); const j1 = h.lines().join(" | ");
  let pre = [];
  try { pre = await accountsPage(h.cookie); } finally { await h.stop(); }
  const s1 = snap(S.data); const acc1 = JSON.parse(s1["accounts.json"]);
  h = await boot(ctx, S, { ROLE_SPLIT_APPLY: hash || `no-plan-hash-on-this-tree-${RUN}` }, "apply"); const j2 = h.lines().join(" | ");
  let post = []; let page2 = []; let r5; let r6;
  const supEmail = `tess.supervisor.${RUN}@kozman.example.test`; const emEmail = `emil.emdash.${RUN}@benchmark.example.test`;
  let acc2 = []; let roles2 = [];
  try {
    acc2 = readJson(path.join(S.data, "accounts.json"), []); roles2 = readJson(path.join(S.data, "roles.json"), []);
    post = await accountsPage(h.cookie);
    r5 = await call(h.cookie, "POST", "/integrations/odoo/invites", { name: "Tess Supervisor", email: supEmail, role: "Tax Supervisor", position: "Tax Supervisor", roleTemplateKey: "staff_oversight", companyId: K, rosterListed: true });
    const emTitle = `Sr. Accountant ${EM_DASH} Team Leader`;
    r6 = await call(h.cookie, "POST", "/integrations/odoo/invites", { name: "Emil Emdash", email: emEmail, role: emTitle, position: emTitle, roleTemplateKey: "staff_oversight", companyId: B, rosterListed: true });
    page2 = await accountsPage(h.cookie);
  } finally { await h.stop(); }
  const acc3 = readJson(path.join(S.data, "accounts.json"), []);
  const by = (list, id) => list.find((a) => a.id === id) || {};
  const set = (list, id) => by(list, id).resolvedCapabilities || [];
  const row = (key) => roles2.find((r) => r.key === key);
  const counted = j1.match(/: (\d+ position row\(s\), \d+ account\(s\) positioned, \d+ kept on their current row, disable [^,.;]+, roster sheet (?:\d+ people|not given))/)?.[1] || "(no summary)";
  check(ctx, "E1", "the plan counts the edge accounts (23 positioned, 4 kept) and applies", "20 position row(s), 23 account(s) positioned, 4 kept on their current row, disable #16, roster sheet 23 people; APPLIED",
    `${counted}; ${/\] APPLIED:/.test(j2) ? "APPLIED" : "not applied"}`, j2.slice(0, 200));
  const tl = row("benchmark.sr_accountant_team_leader");
  check(ctx, "E2", "an en-dash title holds its position: #27 on benchmark.sr_accountant_team_leader, resolving as before; the row is her set",
    "#27 on benchmark.sr_accountant_team_leader; as before; row = her set",
    `#27 on ${by(acc2, 27).positionKey ?? "null"}; ${setStr(set(pre, 27)) === setStr(set(post, 27)) ? "as before" : "CHANGED"}; row = ${tl ? (setStr(tl.actions) === setStr(set(pre, 27)) ? "her set" : `${tl.actions?.length} other`) : "absent"}`);
  const same = (id) => JSON.stringify(by(acc1, id)) === JSON.stringify(by(acc2, id)) && setStr(set(pre, id)) === setStr(set(post, id));
  check(ctx, "E3", "a client (#25) and a title with no position (#26) keep their stored records and their sets", "#25 unchanged; #26 unchanged",
    `#25 ${same(25) ? "unchanged" : `CHANGED (${by(acc2, 25).positionKey ?? "-"})`}; #26 ${same(26) ? "unchanged" : `CHANGED (${by(acc2, 26).positionKey ?? "-"})`}`);
  const sup = row("kozman.tax_supervisor"); const man = row("kozman.tax_manager");
  const e4 = [
    `Hester on ${by(acc2, 13).positionKey ?? "null"}`,
    `row ${sup ? (sup.actions.includes("viewInsights") ? "HAS viewInsights" : "without viewInsights") : "absent"}`,
    `she ${set(post, 13).includes("viewInsights") ? "holds it" : "LACKS it"}`,
    `override ${JSON.stringify(by(acc2, 13).capabilityOverrides) === JSON.stringify({ allow: ["viewInsights"], deny: [] }) ? "kept" : "CHANGED"}`,
    `Fenwick on ${by(acc2, 14).positionKey ?? "null"}`,
    `row ${man ? (man.actions.includes("editTaskPriority") ? "with editTaskPriority" : "WITHOUT editTaskPriority") : "absent"}`,
    `he ${set(post, 14).includes("editTaskPriority") ? "HOLDS it" : "lacks it"}`,
    `override ${JSON.stringify(by(acc2, 14).capabilityOverrides) === JSON.stringify({ allow: [], deny: ["editTaskPriority"] }) ? "kept" : "CHANGED"}`,
  ].join("; ");
  check(ctx, "E4", "per-account overrides survive the split and are not written onto the position rows",
    "Hester on kozman.tax_supervisor; row without viewInsights; she holds it; override kept; Fenwick on kozman.tax_manager; row with editTaskPriority; he lacks it; override kept", e4);
  const tess = page2.find((a) => a.email === supEmail) || {}; const tessDisk = acc3.find((a) => a.email === supEmail) || {};
  const supSet = r7(ctx, [...OVERSIGHT, ...MANAGER_ROW]);
  check(ctx, "E5", "a Tax Supervisor invited after the split: on kozman.tax_supervisor, WITHOUT Hester's override", "kozman.tax_supervisor; staff_oversight + manager row, no viewInsights",
    `${tessDisk.positionKey ?? "null"}; ${setStr(tess.resolvedCapabilities) === setStr(supSet) ? "staff_oversight + manager row, no viewInsights" : `${(tess.resolvedCapabilities || []).length} [${setStr(tess.resolvedCapabilities)}]`}`,
    `invite ${r5?.status} ${r5?.json?.error || ""}`);
  check(ctx, "E6", "an invite with an EM-dash title is stored on its position", "benchmark.sr_accountant_team_leader",
    acc3.find((a) => a.email === emEmail)?.positionKey ?? "null", `invite ${r6?.status} ${r6?.json?.error || ""}`);
}

// ── run ──────────────────────────────────────────────────────────────────────────────────────────────
const killAll = () => { for (const c of children) { try { c.kill(); } catch {} } };
process.on("exit", killAll);
const makeWritable = (dir) => {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) makeWritable(p); else { try { fs.chmodSync(p, 0o666); } catch {} }
  }
};

let crashed = null;
const trees = [{ label: "BASE", tree: BASE_TREE }, { label: "CHANGE", tree: CHANGE_TREE }];
const steps = [
  ["gate", gate], ["visible (CRM_ROLLOUT=admin)", visiblePass], ["unsplit roster", unsplitRoster],
  ["refusal A", (ctx) => refusal(ctx, "A", (a) => { a.find((x) => x.id === 4).roleKey = "manager"; },
    ['kozman "Sr. Tax Associate": its holders resolve differently today', "#4 Mortimer Abernathy:"])],
  ["refusal B", (ctx) => refusal(ctx, "B", (a) => { a.find((x) => x.id === 16).companyId = 1; },
    ["account #16 is not the dormant, company-less staff account"],
    (want, S) => (want ? "; #16 active" : `; #16 ${readJson(path.join(S.data, "accounts.json"), []).find((x) => x.id === 16)?.status}`))],
  ["refusal C (company ids)", (ctx) => refusal(ctx, "C", () => {},
    ["the Kozman and Benchmark company ids are not both configured"], () => "", { UID1723_BENCHMARK_COMPANY_ID: "" })],
  ["stale approval", stale],
  ["rollback read-only accounts", (ctx) => rollbackReadOnly(ctx, "accounts.json")],
  ["rollback read-only roles", (ctx) => rollbackReadOnly(ctx, "roles.json")],
  ["rollback re-read", rollbackReread],
  ["rollback ledger", rollbackLedger],
  ["mismatch", mismatch],
  ["edge", edge],
];
try {
  for (const t of trees) R7.set(t.tree, await round7Retired(t.tree));
  for (const ctx of trees) {
    console.log(`── ${ctx.label}: ${ctx.tree}`);
    for (const [name, fn] of steps) {
      const t0 = Date.now();
      try { await fn(ctx); } catch (e) { crashed = crashed || e; console.error(`COULD NOT LOOK (${ctx.label} ${name}): ${e.stack || e}`); }
      console.log(`   ${name}: ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    }
  }
} finally {
  killAll();
  await new Promise((r) => setTimeout(r, 800));
  makeWritable(ROOT);
  try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch (e) { console.error(`cleanup: ${e.message}`); }
}

// ── report ───────────────────────────────────────────────────────────────────────────────────────────
const pad = (v, n) => (String(v) + " ".repeat(n)).slice(0, n);
for (const r of rows) {
  console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.tree, 6)} ${pad(r.id, 5)} ${pad(PRED2[r.id][0], 3)} ${r.name}`);
  console.log(`          want=${r.want}`);
  console.log(`          got =${r.got}${r.note ? `   [${r.note}]` : ""}`);
}
const misses = [];
for (const [id, [cls, base, change]] of Object.entries(PRED2)) {
  for (const [label, predicted] of [["BASE", base], ["CHANGE", change]]) {
    const r = rows.find((x) => x.tree === label && x.id === id);
    const actual = r ? (r.ok ? "PASS" : "FAIL") : "NOT RUN";
    if (actual !== predicted) misses.push(`${label} ${id} (${cls}): predicted ${predicted}, got ${actual}`);
  }
}
const changeRows = rows.filter((r) => r.tree === "CHANGE"); const baseRows = rows.filter((r) => r.tree === "BASE");
console.log(`\nCHANGE: ${changeRows.filter((r) => r.ok).length}/${changeRows.length} passed; red: ${changeRows.filter((r) => !r.ok).map((r) => r.id).join(", ") || "none"}`);
console.log(`BASE:   ${baseRows.filter((r) => !r.ok).length}/${baseRows.length} red: ${baseRows.filter((r) => !r.ok).map((r) => r.id).join(", ") || "none"}`);
console.log(`PREDICTION MISSES: ${misses.length ? `\n  ${misses.join("\n  ")}` : "none"}`);
if (surprises.length) console.log(`SURPRISES:\n  ${surprises.join("\n  ")}`);
if (process.env.RSX_OUT) fs.writeFileSync(process.env.RSX_OUT, JSON.stringify({ rows, misses, surprises }, null, 1));
// Round 1 vs round 2, for the record (PRED is history; PRED2 grades).
const r1diff = Object.keys(PRED2).filter((id) => JSON.stringify(PRED[id] || null) !== JSON.stringify(PRED2[id])).map((id) => `${id} ${PRED[id] ? PRED[id].join("/") : "(new)"} -> ${PRED2[id].join("/")}`);
console.log(`ROUND 1 -> ROUND 2 prediction changes (${r1diff.length}): ${r1diff.join("; ")}`);
const allRan = Object.keys(PRED2).every((id) => rows.some((r) => r.tree === "CHANGE" && r.id === id) && rows.some((r) => r.tree === "BASE" && r.id === id));
const baseExact = Object.entries(PRED2).every(([id, [, base]]) => { const r = rows.find((x) => x.tree === "BASE" && x.id === id); return r && (r.ok ? "PASS" : "FAIL") === base; });
process.exit(crashed || !allRan ? 2 : changeRows.every((r) => r.ok) && baseExact ? 0 : 1);
