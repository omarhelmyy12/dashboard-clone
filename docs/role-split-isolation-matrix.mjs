// ROLE-SPLIT ISOLATION MATRIX, ROUND 2 (change 8884fd2) — "granting a capability to one position changes no
// other position. Test every pair that shared a row." Round 2 adds removals, overrides, an account whose
// template differs from its title's position, a failing contamination guard, and the Managing Partner lock.
// The ROUND 1 header (a38de65) follows this one VERBATIM, as history; its predictions and misses are not edited.
//
// WHAT IT DOES (round 2)
//   THE STORE. The brief's roster (#1-#24), one active holder for each position that roster leaves empty
//   (#25-#32), and, new in round 2:
//     #33 "Override Tax Associate"   Kozman Tax Associate, overrides allow [viewClientContacts] deny [viewCrm]
//     #34 "Override Business Ops BM" Benchmark Business Operations Executive, allow [addLead] deny [viewInsights]
//     (with new CRM round 7 on the change tree: #33 denies viewClosings, #34 allows manageMembers; see R7_CHANGE)
//     #35 "Mismatch Team Leader"     Benchmark "Sr. Accountant - Team Leader" on senior/staff_senior: its title
//                                    names the Team Leader position (staff_oversight), which is NOT its template
//     #36 Kozman "Chairman" ceo/company_ceo, #37 Kozman "Tax Intern" employee/staff_basic, #38 Kozman "Audit
//     Manager" manager/staff_oversight, #39 Kozman "Operations Coordinator" operations/operations_manager, #40
//     Benchmark "Partnerships Lead" coo/partnerships_operations: titles with no position, one on each old row.
//   So every old shared row still serves exactly one unpositioned account after the split (#35-#40).
//
//   BOOTS (both trees). Boot 1 plain: the plan line is read AND the Administrator snapshots every account
//   (the pre-split state). Boot 2 with ROLE_SPLIT_APPLY=<hash>. Boot 3 plain: everything below runs there.
//
//   GRADED ON EFFECTS: resolved sets from GET /integrations/odoo/accounts read as the Administrator, per-account
//   fields (status, roleKey, template, positionKey, rank, company, overrides), accounts.json / roles.json
//   re-read from disk, and GET /roles effectiveActions. A status code is graded only where the claim IS the
//   refusal (the Managing Partner lock), and then together with "nothing changed". Notifications are not an
//   effect of a role edit and are not read here (the notifications suite owns them).
//
//   PAIR ROWS. For every ordered pair (P, Q) of positions that shared a legacy row (66):
//     Pnn GRANT: tick X on P's row as SettingsView does (open on effectiveActions; App.jsx saveRoleModal
//         payload), then untick it. X = the first capability, in the server's vocabulary order, that NO holder
//         of ANY position on P's old row holds — so no holder of Q holds it either (round-1 sub-check b was
//         blind in 10 pairs where Q already held X).
//     Rnn REMOVE: untick Y on P's row, then tick it back. Y = the first capability every holder of every
//         position on P's old row holds that is one of P's SHARED-ROW EXTRAS (on the old row's stored list and
//         not in P's template); if P has none (employee, senior, ceo), the first capability they all hold.
//     Sub-checks, each graded:
//       put  the grant's status: 200, or 403 where P is a Managing Partner (locked on both trees);
//       a    every holder of P changes by exactly +X (a holder DENYING X: no change) / -Y (a holder ALLOWING Y:
//            no change), nothing else in its fields; and it lacked X / held Y before (not vacuous);
//       b    every holder of Q is identical, AND Q's row is unchanged on disk and in GET /roles effectiveActions;
//       c    every other account (positioned, unpositioned, #1, #16) is identical;
//       d    after the undo every account is back where it started;
//       disk accounts.json byte-identical throughout; roles.json after the edit differs ONLY in P's row, by
//            exactly +X/-Y (a locked row: not at all); after the undo roles.json equals before;
//       pre  THE CONTAMINATION GUARD, now a failing check: this cycle's starting state (every account's fields
//            and roles.json) equals the tree's first boot-3 snapshot. Round 1 only wrote a note.
//     Roles are compared AS ACCESS: each row's actions as a set. The editor appends a re-ticked capability at
//     the end of the list, so after a removal-undo the stored ORDER differs while the set is identical.
//     CHANGE: one grant cycle and one removal cycle per ordered pair, all on the boot-3 server.
//     BASE: the base has no positions; its only lever is the shared legacy row, edited as the BASE editor
//     would (stored `actions`, `!!canAssign`). A base save stamps v1 and a base undo does not restore, so the
//     base boots a FRESH store per (P, grant) and per (P, remove): 40 boots. X and Y do not depend on Q.
//
//   THE MANAGING PARTNER (decision 3). Its rows are locked; isolation for it is BY LOCK: P63/P64 and R63/R64
//   want 403 and no change (and so pass on the base too, where the ceo row is locked). S9 checks the lock and
//   the full-access set on disk.
//
//   SETUP / STATE ROWS
//     S1  [control] the server answering is ours. It cannot fail as a row: a foreign server aborts the run.
//     S2  [control] the seed: 20/20 positions held, each holder on the old row the brief names.
//     S3  (log line) boot 1: NOT APPLIED, plan hash, no refusal, 20 rows / 32 positioned / 8 kept / disable #16.
//     S4  (log line) boot 2: APPLIED, the same counts.
//     S5  (disk) 20 position rows; the 32 positioned holders each on their own company+title row; #1, #16 and
//         #35-#40 on none.
//     S6  RESOLVES TO THE ROW, NOT THE TEMPLATE. Round 1's S6 could not fail (every row contained its whole
//         template, so a resolver re-adding the template looked identical). Now: at rest, then after REMOVING
//         one TEMPLATE capability T from each of the 18 unlocked position rows, every positioned holder
//         resolves to exactly (its row's list ∪ allow) − deny and none still holds T; nobody else changes; the
//         18 rows are then restored and the store must equal the start.
//     S7  (log line) boot 3: the steady line, 20 rows, 32 positioned, 0 dangling.
//     S8  [no-regression on the base] every account resolves at boot 3 exactly as at boot 1 (pre-split).
//     S9  (disk) both Managing Partner rows locked: true and equal to the ceo row's full-access set.
//     O1  overrides survive the split: #33, #34 positioned, overrides on disk as seeded, same set as boot 1,
//         exactly row ∪ allow − deny.
//     O2  an override survives a grant to its row: in the K-TA grant cycles X is #33's DENY; the other K-TA
//         holders gain it, #33 does not change, its allow stays.
//     O3  in the B-BO removal cycles Y is #34's ALLOW: #30 loses it, #34 keeps it; in the B-BO grant cycles
//         both gain X; #34 never holds its deny.
//     U1  [no-regression on the base] #35 (template differs from its title's position) holds no position after
//         the split, resolves exactly as at boot 1, and is still senior/staff_senior.
//     U2  [no-regression on the base] every edit of the position row #35's title names (B-TL) lands and
//         reaches #25, and never reaches #35. (Base: the lever for that title is the manager row.)
//     U3  [no-regression on the base] an ordinary edit (rename, PUT /accounts/:id {name}) of #25, #33 and #35
//         keeps each one's positionKey and access, and changes nobody else — the class the round-1 skeptic
//         found (a rename dropped a mismatched account's position).
//     L-<row> the OLD shared row as the lever, after all pairs: X = first capability no holder of the row's
//         positions nor its unpositioned account holds. It must land on the row and reach EXACTLY its
//         unpositioned account (+X), no positioned account, and the undo must restore. Round 1's "changed=0"
//         was partly empty because nobody resolved through these rows any more.
//     L-ceo [no-regression: locked on both trees] 403; #36, who resolves through the ceo row, is unchanged.
//
// Usage: [RSX_TREE=<change tree; default: the checkout this file is in>] [RSX_BASE=<default D:/r51-base, which must
//        be at the deployed 330b8502>] [RSX_PORT=6020] [RSX_MOCK=6029] [RSX_OUT=rows.json]
//        [RSX_SKIP_BASE=1] [RSX_SERVER_NODE_OPTIONS=--import=<hook>] node docs/role-split-isolation-matrix.mjs
// CRM_ROLLOUT is "all" for every server (round 4), whatever the shell says.
// Ports must be two different ports in 6020-6029. Odoo is a loopback JSON-RPC mock; no other host is
// contacted; the server gets a minimal environment and a DOTENV_CONFIG_PATH that does not exist. Every
// server is killed and every temp dir deleted at the end. RSX_SERVER_NODE_OPTIONS is handed to the SERVER
// process as NODE_OPTIONS (round-1 mutation knob); leave it unset for a real run. Round-2 mutants run on a
// scratch COPY of the change tree through RSX_TREE instead.
//
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════
// ROUND 2 PREDICTIONS (8884fd2) — written BEFORE the first round-2 run. Not edited after it; misses are
// recorded in the block below this one.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════
// CHANGE tree (D:/r48-roles @ 8884fd2) — every row PASSES, 153/153:
//   S1, S2       PASS  (controls).
//   S3           PASS  "NOT APPLIED: plan <hash>: 20 position row(s), 32 account(s) positioned, 8 kept on their
//                      current row, disable #16", no refusal. The 8 kept: #1 (Administrator), #16 (no company),
//                      #35 (template mismatch, decision 1), #36-#40 (titles with no position). (The a38de65
//                      planner would REFUSE this store: #25 and #35 would share one position and resolve
//                      differently.)
//   S4           PASS  APPLIED with the same counts.
//   S5           PASS  20 rows; 32 holders on their own row; #1, #16, #35-#40 on none.
//   S6           PASS  rest: 0 differ. T = viewDashboard on all 18 unlocked rows (the first template capability
//                      each holds, in vocabulary order; no holder allows it); after removing it 0 holders differ
//                      from row ∪ allow − deny, 0 still hold T, 0 other accounts changed; restored.
//   S7           PASS  "applied: 20 position row(s); 32 account(s) on their own position row; 0 naming a row
//                      that does not exist".
//   S8           PASS  0 of 40 accounts resolve differently at boot 3 than at boot 1.
//   S9           PASS  2 Managing Partner rows, 2 locked, 2 equal to the ceo row's set (38 capabilities: the
//                      vocabulary minus resetPassword).
//   O1           PASS  positioned 2/2, overrides 2/2, preserved 2/2, formula 2/2.
//   O2           PASS  X = viewCrm = #33's deny in P01-P03; #7-#10 gain +viewCrm; #33 unchanged; allow held.
//   O3           PASS  Y = addLead = #34's allow in R57-R62: #30 -addLead, #34 unchanged; X = viewOrganization in
//                      P57-P62: #30 and #34 both +viewOrganization; #34 never holds viewInsights.
//   U1           PASS  #35: positionKey none, same set as boot 1, senior/staff_senior.
//   U2           PASS  P19, P20, R19, R20 (P = B-TL) land on benchmark.sr_accountant_team_leader and reach #25;
//                      #35 is never reached.
//   U3           PASS  renamed 3/3, positionKey kept 3/3 (B-TL row, K-TA row, none), access unchanged 3/3,
//                      others changed 0.
//   P01-P62, P65-P66  PASS  "put=200 a=ok b=ok c=ok d=ok disk=ok pre=ok". X: viewCrm for employee (P01-P12),
//                      senior (P13-P14) and manager (P15-P20); viewOrganization for operations (P21-P62);
//                      viewProjects for coo (P65-P66).
//   P63, P64     PASS  "put=403 a=ok b=ok c=ok d=ok disk=ok pre=ok", X = resetPassword. BY LOCK.
//   R01-R62, R65-R66  PASS  "put=200 a=ok b=ok c=ok d=ok disk=ok pre=ok". Y: viewDashboard for employee and
//                      senior (R01-R14: those rows add nothing to their templates); addLead for manager
//                      (R15-R20, a manager-row extra), for K-OM (R21-R26), K-BP/B-BP (R39-R50) and K-BO/B-BO
//                      (R51-R62) (an operations-row extra); manageMembers for K-SX/B-SX (R27-R38: addLead is
//                      in crm_executive's own template, manageMembers is the first extra); approveTaskCompletion
//                      for coo (R65-R66, a coo-row extra).
//   R63, R64     PASS  "put=403 ...", Y = viewDashboard. BY LOCK.
//   L-employee (#37, X viewCrm), L-senior (#35, viewCrm), L-manager (#38, viewCrm), L-operations (#39,
//   viewOrganization), L-coo (#40, viewProjects)  PASS  put=200, landed, U=[#n +X], positioned 0, others 0,
//                      revert 0.
//   L-ceo        PASS  put=403, not landed, U=[#36 no change], 0, 0, 0 (X = resetPassword). [no-regression]
//
// BASE tree (D:/r45-dd @ 9c8e896):
//   GREEN: S1, S2 (controls); S8, U1, U2, U3 (no-regression: the base positions nobody and a rename changes no
//          access; the base lever for B-TL's title is the manager row, never #35's senior row); P63, P64, R63,
//          R64, L-ceo (no-regression: the ceo row is locked on the base too — 403 and nothing changes).
//   RED:   S3, S4, S7 (no [role-split] line); S5, S6 (no position rows); S9 (no Managing Partner rows);
//          O1 (positioned 0/2, formula 0/2: no row); O2 (#7-#10 collapse to {completeOwnTask, viewCrm} on the v1
//          stamp; #33 loses its template set); O3 (#30 and #34 collapse on the v1 stamp);
//          P01-P62, P65-P66 and R01-R62, R65-R66 all "put=200 a=FAIL b=FAIL c=FAIL d=FAIL disk=FAIL pre=ok"
//          (c now fails for senior and coo too: #35 and #40 sit on those rows); L-employee, L-senior,
//          L-manager, L-operations, L-coo (every account on the row changes, not by +X).
//          Base X and Y are the change's, pair for pair.
//   Red set = {S3, S4, S5, S6, S7, S9, O1, O2, O3, P01-P62, P65, P66, R01-R62, R65, R66, L-employee, L-senior,
//              L-manager, L-operations, L-coo}: 142 rows. Green: 11 rows.
//   Differences from round 1: P63/P64 are now "403, no change" and green on BOTH trees (round 1 wanted the
//   grant to land, and the base failed them); the base sub-pattern for senior and coo pairs gains c=FAIL.
//
// EXIT 0 only if the CHANGE is all green (with 66 grant + 66 removal rows) AND the base's red rows are exactly
// the predicted red set.
//
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════
// ROUND 2 PREDICTION MISSES — recorded after the run (the round-2 predictions above are left as written):
//   NONE. Run 1 (2026-09-22, change 8884fd2, base 9c8e896; the file's sha256 with the predictions and before
//   any round-2 run was 2290c79c...9bd0): CHANGE 153/153 PASS (66 grant + 66 removal rows); BASE red = exactly
//   the 142 predicted rows (green: S1, S2, S8, U1, U2, U3, P63, P64, R63, R64, L-ceo); every base pair row
//   matched its predicted sub-pattern; all 172 X/Y choices (132 change, 40 base) were the predicted ones;
//   46 boots, 151 s, exit 0. Run 2 (after this note-only edit) is recorded in the round-2 report.
//   Non-row observations: the ceo row holds 38 actions on the change (receiveApprovalNotices added by full
//   access) and 37 on the base; after the base v1 stamp the Operations Manager keeps 4 capabilities.
//   MUTATION CHECK (scratch COPIES of the change tree, node_modules junctioned, RSX_SKIP_BASE=1; each anchor
//   asserted to occur once; expectations written before the runs):
//     MA positioned accounts also get their template        -> S6, R01-R14 red (as expected)
//     MB positioned accounts also get their OLD row's list  -> O3, R15-R62, R65, R66, the five unlocked L rows,
//                                                              and U2 (expected all but U2: #25 keeps addLead
//                                                              through the manager row, so R19/R20 miss it)
//     MC Managing Partner rows created unlocked             -> S9, P63, P64, R63, R64, and S6 (expected all but
//                                                              S6: S6 then diverges 20 unlocked rows, not 18)
//     MO positioned allow/deny overrides ignored            -> S6, S8, O1, O2, O3, P01-P03, R57-R62 (as expected)
//     ML PUT /roles ignores `locked`                        -> P63, P64, R63, R64, L-ceo (as expected)
//     MT an unpositioned account resolves through the row
//        its title names                                    -> S6, S8, U1, U2, P19, P20, R19, R20, L-senior
//                                                              (as expected)
//     MK kozman.tax_associate never loses a capability      -> S6, O2, every P and R row; 126 of the 132 pair
//                                                              rows are red by pre=FAIL ALONE (a b c d disk ok)
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════
//
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════
// ROUND 4 PREDICTIONS (M5 of the rebase onto main a23a03c, the new CRM) — written BEFORE the first round-4 run.
// Not edited after it; misses go in a block below this one.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════
// WHY. The CRM merged first. Until CRM_ROLLOUT=all the server hides six CRM keys (crmPipeline crmFull
// crmStartWork crmSign crmHandover crmAssignPm) from every account but the exact Administrator, in GET
// /accounts too, which is where every fingerprint here comes from. Unpinned, S8 and every a/b/c/d sub-check
// compared filtered with filtered and could not see a lost CRM key. From this round every server this suite
// boots gets CRM_ROLLOUT=all in its (minimal, never inherited) environment, and boot() stops the run (exit 2)
// unless the server prints "[crm] rollout=all".
// THE SUITE'S OWN TABLE of the CRM keys each template grants (typed here, never read from the tree under test):
//   crm_executive, brand_partnerships, company_ceo: crmPipeline crmFull crmStartWork crmSign;
//   partnerships_operations, business_operations: all six; every other template: none.
// NEW ROWS
//   C0   [control; no-regression on the base] the pin took. At boot 1 (before the split), every account but the
//        Administrator shows exactly the table's CRM keys for its template (plus allow, minus deny; no seeded
//        override names a CRM key). 14 accounts show some: #15 #17 #30 #32 #34 #40 and the company-less #16
//        (six each), #18 #26 #27 #28 #29 #31 #36 (the four). Want "14 hold CRM keys, 0 wrong". Under
//        CRM_ROLLOUT=admin the page shows them none: red.
//   CX1  [split-only] a CRM grant to ONE position: tick crmAssignPm on kozman.brand_and_partnerships_executive,
//        then untick it (the pair cycle, run after the 132 pair cycles on the boot-3 server). Want
//        "put=200 held=ok lacked=ok holder=ok others=0 disk=ok undo=0 pre=ok": #28, its one holder, held
//        exactly the four CRM keys its template grants and not crmAssignPm before (held, lacked); it changes by
//        exactly +crmAssignPm, 12 -> 13, and nothing else in its fields (holder); every other account is
//        identical (others: #29 on the Benchmark row of the same position does not gain it; #15 #17 #30 #32 #34
//        #40, who hold it already, do not move); accounts.json byte-identical, roles.json changes only that row,
//        by exactly +crmAssignPm, and is back after the undo (disk); every account back after the undo (undo);
//        the cycle starts from the first boot-3 snapshot (pre). The base has no such row: its lever is the
//        shared "operations" row, on a fresh store; predicted got "put=200 held=ok lacked=ok holder=FAIL
//        others=8 disk=FAIL undo=9 pre=ok" (the v1 stamp: #28 12 -> 8, keeping the stored three, the four CRM
//        keys main's rule keeps, and +crmAssignPm).
// CHANGE tree (D:/r50-roles, abe9320 + this round) — every row PASSES, 155/155 (153 + C0 + CX1). With the
//   CRM keys visible the round-2 rows keep their round-2 results: S8 "0 differ" (now over sets that carry the
//   CRM keys); S9's rows hold 42 each (the vocabulary minus resetPassword, crmHandover, crmAssignPm), equal to
//   the ceo row; S6 T = viewDashboard on all 18 unlocked rows; the 132 change and 40 base X/Y choices are
//   round 2's (no CRM key precedes a chosen X or Y in the vocabulary, and no stored row names one).
// BASE tree (D:/r50-base @ a23a03c, the deployed main: the CRM, no split). Red = round 2's 142 + CX1 = 143;
//   green = round 2's 11 + C0 = 12. Every base pair row keeps its round-2 sub-pattern (main's rule keeps the
//   CRM keys through the v1 stamp, but every holder on the edited row still loses its template's other keys).
// MUTANTS (one edit each, on a scratch copy of the change tree, RSX_SKIP_BASE=1):
//   MX1 server/role-split.mjs baseCapabilities drops every CRM key. M1 (in abe9320) refuses the plan (#15 #17
//       #18 #26 #27 #28 #29 #30 #31 #32 #34 would lose keys), so nothing is split. Red: S3 S4 S5 S6 S7 S9, O1 O2 O3,
//       U2, all 132 pair rows (no position row to use as the lever), CX1, L-employee L-senior L-manager L-coo
//       (each lands on its unsplit row and reaches the positioned accounts) and L-operations (409
//       ROLE_ROW_SHARED): 148. Green: S1 S2 S8 C0 U1 U3 L-ceo.
//   MV  server/role-split.mjs inVocabularyOrder drops every crm* key: the planner measures without them too, so
//       it refuses nothing, verifies clean, and the split APPLIES with no CRM key on any position row (boot 3's
//       full-access repair gives both Managing Partner rows theirs back). Red: S8 (9 differ: #15 #17 #26 #27 #28
//       #29 #30 #32 #34 each lost its CRM keys), O1 (#34 not preserved), CX1 (held=FAIL): 3 rows. Every pair row
//       stays green: they compare each cycle with its own start, so they cannot see a loss at the split.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════
// ROUND 4 PREDICTION MISSES — recorded after the runs (the round-4 predictions above are left as written): NONE.
//   The file's sha256 with the predictions and before any round-4 run: a2b0a3dd...6a43. Both runs were started with
//   CRM_ROLLOUT=admin in the shell (this suite's servers never inherit it). The change tree carried other lanes'
//   uncommitted edits (src/, shared/crm-vocabulary.mjs, docs files); server/ was abe9320's.
//   Run 1 (2026-09-23 23:47Z) and run 2 (23:55Z): CHANGE 155/155 PASS (66 + 66 pair rows); BASE red = exactly the
//   143 predicted, green = exactly S1 S2 S8 U1 U2 U3 P63 P64 R63 R64 L-ceo C0; every base pair row on its predicted
//   sub-pattern; all 172 X/Y choices as predicted; 47 boots, 164 s / 152 s; exit 0. C0 "14 hold CRM keys, 0 wrong"
//   on both trees (#15 #16 #17 #30 #32 #34 #40 six, #18 #26 #27 #28 #29 #31 #36 four; the Administrator six). CX1
//   change: #28 12 -> 13 +crmAssignPm, others same 39 (#1 #15 #16 #17 #30 #32 #34 #40 already held it and did not
//   move). CX1 base got exactly the predicted "put=200 held=ok lacked=ok holder=FAIL others=8 disk=FAIL undo=9
//   pre=ok" (#28 12 -> 8). S9 change: both Managing Partner rows 42, ceo row 42.
//   MUTANTS (one edit to server/role-split.mjs each, on a scratch copy of the change tree, RSX_SKIP_BASE=1; the
//   anchors and edits are the ones recorded in docs/role-split-editor-matrix.mjs, ROUND 4 RECORD):
//     MX1 -> 148/155 red, exactly as predicted (7 green: S1 S2 S8 C0 U1 U3 L-ceo).
//     MV  -> 3/155 red, exactly as predicted: S8 (9 differ, #15 15 -> 9 ... #29 12 -> 8), O1 (#34 preserved 1/2),
//            CX1 (held=FAIL: #28 showed no CRM key before the grant). The planner neither refused nor failed its
//            re-read: S3 S4 S7 green.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════
//
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════
// ROUND 1 HEADER (a38de65) — HISTORY, VERBATIM. Its row set and design are superseded by the round-2 header.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════
// ROLE-SPLIT ISOLATION MATRIX — "granting a capability to one position changes no other position.
// Test every pair that shared a row."
//
// WHAT IT DOES
//   A synthetic store: the brief's roster (#1-#24) plus one active holder for every position that roster
//   leaves empty (#25-#32), so each of the twenty positions has at least one holder. Kozman = company 1,
//   Benchmark = company 2. Every account signs in with a fixture scrypt hash; only the Administrator is used.
//
//   CHANGE tree (RSX_TREE, default D:/r48-roles): boot 1 without ROLE_SPLIT_APPLY (reads the plan hash),
//   boot 2 with ROLE_SPLIT_APPLY=<hash> (applies it), boot 3 plain (the steady state production runs after
//   the one apply boot). On boot 3, for EVERY ordered pair (P, Q) of positions that shared a legacy row:
//     - open the editor on P's row exactly as SettingsView does (effectiveActions, canAssign || assign),
//       tick ONE capability X, save (PUT /roles/<P key>, the App.jsx saveRoleModal payload);
//     - X = the first capability in the server's own vocabulary order that NO holder of P resolves to;
//     - (a) every holder of P gains exactly X and nothing else; (b) every holder of Q is identical;
//       (c) every other account is identical; then reopen the editor, untick X, save; (d) every account is
//       back where it started; (disk) accounts.json is byte-identical throughout, roles.json after the grant
//       differs from before ONLY in P's row and only by +X, and after the revert roles.json is equal to before.
//     One row per ordered pair: 66 rows. Each pair is its own grant/revert cycle on the same server, and each
//     cycle's "before" is checked against the very first snapshot, so a cycle cannot inherit a previous one.
//   Then the L rows: the OLD shared rows still exist after the split. Ticking X on each old shared row (the
//   only lever the base has) must land on that row and change NOBODY.
//
//   BASE tree (RSX_BASE, default D:/r45-dd): the base has no positions. THE BASE COMPARISON USES THE ONLY
//   LEVER THE BASE OFFERS: the shared legacy row itself, edited as the BASE editor would (its SettingsView opens
//   on the row's own stored `actions` and `!!canAssign`; the same saveRoleModal payload). The grade is the
//   same five sub-checks. A base "revert" does NOT restore (the base save stamps v1 and drops the template
//   union), so the base cannot run 66 cycles on one server: it boots a FRESH store for each P (20 boots),
//   grants X_P once, reverts once, and grades every (P, Q) of that P from that one cycle. The grant does not
//   depend on Q, so this is the same measurement a fresh boot per pair would make.
//
// GRADED ON EFFECTS: resolved capability sets from GET /integrations/odoo/accounts read as the Administrator,
// and accounts.json / roles.json re-read from disk. A status code is only ever a note.
// Odoo is a loopback JSON-RPC mock on RSX_MOCK (default 6029). No other host is contacted; the server gets a
// minimal environment (no inherited secrets) and DOTENV_CONFIG_PATH pointing at a file that does not exist.
// Every temp dir is deleted and every server killed at the end.
//
// Usage: [RSX_TREE=D:/r48-roles] [RSX_BASE=D:/r45-dd] [RSX_PORT=6020] [RSX_MOCK=6029] [RSX_OUT=rows.json]
//        [RSX_SKIP_BASE=1] [RSX_SERVER_NODE_OPTIONS=--import=<hook>] node docs/role-split-isolation-matrix.mjs
// RSX_SERVER_NODE_OPTIONS is handed to the SERVER process as NODE_OPTIONS. It exists for the mutation check (a
// loader hook that rewrites one function of the tree IN MEMORY, never on disk); leave it unset for a real run.
//
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════
// PREDICTIONS — written BEFORE the first run. Not edited after it; misses are recorded below them.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════
// Row ids: S1-S7 setup, P01-P66 pairs, L-<row> old-shared-row levers.
//
// CHANGE tree — every row PASSES:
//   S1 ID        PASS  the server answering is ours (fixture Administrator signs in, /me carries this run's name).
//   S2 COVER     PASS  all 20 positions have >= 1 active holder, each on the legacy row the brief names.
//   S3 PLAN      PASS  boot 1 prints "[role-split] NOT APPLIED: plan <64 hex>" and no refusal.
//   S4 APPLY     PASS  boot 2 with ROLE_SPLIT_APPLY=<hash> prints "[role-split] APPLIED".
//   S5 POSITIONED PASS 20 rows with positionOf on disk; each of the 30 holders carries the key of the row whose
//                      positionOf is its own company + title (Odile's short "Sr. Executive - Strategic
//                      Partnerships" title included, via the alias); #1 and #16 carry none.
//   S6 EXPLICIT  PASS  every positioned holder resolves to exactly its row's stored list (no template union).
//   S7 STEADY    PASS  boot 3: "applied: 20 position row(s); 30 account(s) ...; 0 naming a row that does not exist".
//   P01-P66      PASS  a=ok b=ok c=ok d=ok disk=ok. Why: a positioned account resolves ONLY through the row with
//                      its exact positionKey (resolveCapabilities' first branch), and PUT /roles/:key replaces
//                      only `row === role`. The revert reopens on effectiveActions (a position row's own list, in
//                      vocabulary order — the order the plan stored it in), so the stored row comes back equal.
//                      Expected X: viewCrm for Tax Associate, Jr. Tax Associate, Accountant, Junior Accountant,
//                      Sr. Tax Associate, Sr. Accountant, Tax Supervisor, Tax Manager, Team Leader and the
//                      Operations Manager; viewProjects for both Sr. Executives, both Brand, both Business
//                      Operations and both Heads of Partnerships; resetPassword for both Managing Partners.
//   L-employee, L-senior, L-manager, L-operations, L-coo  PASS  the edit LANDS on the old row (it gains X on
//                      disk) and nobody changes: no account resolves through those rows any more (#1 uses
//                      `admin`, #16 uses `hr_head`), so ROLE_ROW_SHARED does not fire either.
//   L-ceo        PASS  (NO-REGRESSION ROW) the ceo row is still locked: 403, nothing changes.
//
// BASE tree:
//   S1, S2       PASS  (NO-REGRESSION ROWS: harness identity and store coverage, not properties of the change).
//   S3-S7        FAIL  no role split exists on the base: no [role-split] line, no position rows.
//   P01-P66      FAIL, all 66. Sub-patterns by the shared row, with the reason:
//     employee   (12 pairs) a=FAIL b=FAIL c=FAIL d=FAIL disk=FAIL — the base editor sends the stored list
//                [completeOwnTask] + viewCrm; the save stamps v1, dropping the template union, so EVERY
//                staff_basic holder of all four positions goes from 5 capabilities to {completeOwnTask, viewCrm};
//                the "revert" leaves them all at {completeOwnTask} (the 5 -> 1 bug); the row gains a v1 stamp.
//     senior     (2)  a=FAIL b=FAIL c=ok   d=FAIL disk=FAIL — only these two positions sit on that row.
//     manager    (6)  a=FAIL b=FAIL c=FAIL d=FAIL disk=FAIL.
//     operations (42) a=FAIL b=FAIL c=FAIL d=FAIL disk=FAIL — all seven positions resolve through `operations`
//                by role name; after the grant every holder of all seven holds exactly
//                {addLead, manageMembers, manageClientContacts, X_P}.
//     ceo        (2)  a=FAIL b=ok   c=ok   d=ok   disk=FAIL — the ceo row is LOCKED (403): the base offers no lever
//                at all to give one Managing Partner anything, so P cannot gain X; nothing changes.
//     coo        (2)  a=FAIL b=FAIL c=ok   d=FAIL disk=FAIL.
//     Expected base X: viewCrm (basic, senior, oversight positions, Operations Manager), viewProjects (Sr.
//     Executive, Brand, Business Operations, Heads of Partnerships), resetPassword (Managing Partners).
//   L-employee, L-senior, L-manager, L-operations, L-coo  FAIL  the edit lands and changes every holder.
//   L-ceo        PASS  (NO-REGRESSION ROW) locked on both trees.
//
// EXIT 0 only if the CHANGE is all green AND the base's red rows are exactly
//   {S3, S4, S5, S6, S7, P01-P66, L-employee, L-senior, L-manager, L-operations, L-coo}.
//
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════
// PREDICTION MISSES — recorded after the run (the predictions above are left exactly as written):
//   NONE. Run 1 (2026-09-22, change a38de65, base 9c8e896): CHANGE 79/79 PASS; BASE red = exactly the 76
//   predicted rows (S1, S2, L-ceo green); every base pair row matched its predicted sub-pattern; every X was the
//   predicted one on both trees. Run 2 (after note-text-only edits: "no change" wording, S6's got string on a
//   store with no position rows, the RSX_SERVER_NODE_OPTIONS knob) gave the identical result, exit 0.
//   Non-row observations from that run (not predictions): the base "revert" leaves 9 (employee), 7 (senior,
//   operations), 3 (manager) and 2 (coo) accounts changed; after the base grant the Operations Manager
//   resolves to 4 capabilities (was 19). On the change, PUT /roles/kozman.managing_partner and
//   benchmark.managing_partner answered 200 (P63, P64): the Managing Partner POSITION rows are not locked,
//   where the base's ceo row answers 403 "locked to full access".
//   MUTATION CHECK (scratch driver, RSX_SKIP_BASE=1, each mutant applied in memory by a load hook that
//   throws unless its anchor occurs once): M1 resolver finds the first position row with the same template
//   -> 60 pair rows red; M2 PUT also writes every same-template position row -> 60 red; M3 title lookup
//   ignores the company -> 40 pair rows + S5 + S6 red. The 6 pairs M1/M2 leave green are the Operations
//   Manager's, whose template no other position shares — as those mutants predict.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { rosterEnv } from "./lib/role-split-roster.mjs";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";
import { changeTree, baseTree } from "./lib/role-split-trees.mjs";
import { round7Retired } from "./lib/round7-retired.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CHANGE = changeTree();
const BASE = baseTree();
// New CRM round 7 on the change tree (docs/lib/round7-retired.mjs): viewCrm and addLead are retired, and its boot
// strips them from every account override. #33's deny and #34's allow must then name capabilities that still exist,
// chosen the way the originals were: #33 denies the capability the K-TA grant cycles tick (X, the first one no K-TA
// holder has: viewClosings), #34 allows the one the B-BO removal cycles untick (Y: manageMembers). On the base tree
// neither choice changes anything: no K-TA holder holds viewClosings, and #34 already holds manageMembers.
const R7_CHANGE = (await round7Retired(CHANGE)).length > 0;
const PORT = Number(process.env.RSX_PORT || 6020);
const MOCK = Number(process.env.RSX_MOCK || 6029);
if (![PORT, MOCK].every((p) => Number.isInteger(p) && p >= 6020 && p <= 6029) || PORT === MOCK) {
  console.error("COULD NOT LOOK: RSX_PORT and RSX_MOCK must be two different ports in 6020-6029 (this suite's range)."); process.exit(2);
}
const ORIGIN = `http://127.0.0.1:${PORT}`;
const TAG = crypto.randomBytes(4).toString("hex");
const PW = `Isolation-${crypto.randomBytes(6).toString("hex")}!`;
// Random values only: the server suppresses any output line that contains a configured secret's VALUE.
const FAKE = (what) => `fake-${what}-${crypto.randomBytes(9).toString("hex")}`;
const ROLES_FIXTURE = path.join(HERE, "fixtures", "settings-admin-only-live-roles-2026-09-19.json");
const LEDGER = ["2026-07-add-managemembers-capability", "2026-07-add-senior-role", "2026-07-declare-stage-phases",
  "2026-07-drop-dead-page-keys", "2026-07-drop-stored-clientname", "2026-07-manager-lost", "2026-07-remove-odoo-admin-role",
  "2026-07-revalidate-stage-phase-pins", "2026-07-role-rank-hierarchy", "2026-08-add-manageclientcontacts-capability",
  "2026-08-add-runfirmwidejobs-capability", "seed-project-managers-from-engagements"];
const COMPANY = { kozman: 1, benchmark: 2 };

// ── THE SUITE'S OWN POSITION TABLE (not imported from the tree under test) ───────────────────────────
// group = the legacy stored row the position shared before the split (the brief's list).
const SX = "Sr. Executive - Strategic Partnerships & Executive Office";
const POS = [
  ["K-TA", "kozman", "Tax Associate", "staff_basic", "employee"],
  ["K-JTA", "kozman", "Jr. Tax Associate", "staff_basic", "employee"],
  ["B-ACC", "benchmark", "Accountant", "staff_basic", "employee"],
  ["B-JACC", "benchmark", "Junior Accountant", "staff_basic", "employee"],
  ["K-STA", "kozman", "Sr. Tax Associate", "staff_senior", "senior"],
  ["B-SACC", "benchmark", "Sr. Accountant", "staff_senior", "senior"],
  ["K-TS", "kozman", "Tax Supervisor", "staff_oversight", "manager"],
  ["K-TM", "kozman", "Tax Manager", "staff_oversight", "manager"],
  ["B-TL", "benchmark", "Sr. Accountant - Team Leader", "staff_oversight", "manager"],
  ["K-OM", "kozman", "Operations Manager - Audit & Tax", "operations_manager", "operations"],
  ["K-SX", "kozman", SX, "crm_executive", "operations"],
  ["B-SX", "benchmark", SX, "crm_executive", "operations"],
  ["K-BP", "kozman", "Brand & Partnerships Executive", "brand_partnerships", "operations"],
  ["B-BP", "benchmark", "Brand & Partnerships Executive", "brand_partnerships", "operations"],
  ["K-BO", "kozman", "Business Operations Executive", "business_operations", "operations"],
  ["B-BO", "benchmark", "Business Operations Executive", "business_operations", "operations"],
  ["K-MP", "kozman", "Managing Partner", "company_ceo", "ceo"],
  ["B-MP", "benchmark", "Managing Partner", "company_ceo", "ceo"],
  ["K-HPO", "kozman", "Head of Partnerships & Operations", "partnerships_operations", "coo"],
  ["B-HPO", "benchmark", "Head of Partnerships & Operations", "partnerships_operations", "coo"],
].map(([id, company, title, template, group]) => ({ id, company, title, template, group }));
const POS_BY_ID = Object.fromEntries(POS.map((p) => [p.id, p]));
const GROUPS = ["employee", "senior", "manager", "operations", "ceo", "coo"];

// ── THE CRM KEYS (round 4): the suite's own table of what each template grants, never read from the tree ──
const CRM_KEYS = ["crmPipeline", "crmFull", "crmStartWork", "crmSign", "crmHandover", "crmAssignPm"];
const CRM_FOUR = CRM_KEYS.slice(0, 4);
const TEMPLATE_CRM = { crm_executive: CRM_FOUR, brand_partnerships: CRM_FOUR, company_ceo: CRM_FOUR,
  partnerships_operations: CRM_KEYS, business_operations: CRM_KEYS };
const templateCrm = (templateKey) => TEMPLATE_CRM[templateKey] || [];
const crmOf = (caps) => CRM_KEYS.filter((k) => (caps || []).includes(k));

// ── THE STORE ─────────────────────────────────────────────────────────────────────────────────────────
// Positioned holders: [id, name, position id, title override, per-account overrides]
const HOLDERS = [
  [2, "Evander Ashdown", "K-OM"],
  [3, "Abner Rowan Thackeray", "K-STA"], [4, "Mortimer Abernathy", "K-STA"], [5, "Alder Arden", "K-STA"], [6, "Anselm Garrick", "K-STA"],
  [7, "Harlan Ingram", "K-TA"], [8, "Malcolm Easton", "K-TA"], [9, "Acton Alcott", "K-TA"], [10, "Abner Aubrey Adair", "K-TA"],
  [11, "Abbot Ashby", "K-JTA"], [12, "Marlow Mercer", "K-JTA"],
  [13, "Hester Hartley", "K-TS"], [14, "Alder Fenwick", "K-TM"], [15, "Monique Whitlock", "K-BO"],
  [17, "Dorrit Kestrel", "K-HPO"], [18, "Halden Kestrel", "K-MP"],
  [19, "Kester Oakes", "B-SACC"], [20, "Malcolm Ellery", "B-SACC"], [21, "Amory Ainsley", "B-SACC"],
  [22, "Mirabel Hollins", "B-ACC"], [23, "Marisa Merriweather", "B-ACC"], [24, "Naylor Ebdon", "B-JACC"],
  // extras — every position the roster leaves empty gets one active holder
  [25, "Maxine Radley", "B-TL"],
  [26, "Marisande Somerset", "K-SX"],
  [27, "Odile Ellsworth", "B-SX", "Sr. Executive - Strategic Partnerships"], // the short title the alias maps
  [28, "Nerys Ingram", "K-BP"],
  [29, "Monique Whitlock BM", "B-BP"],
  [30, "Nerys Ingram BM", "B-BO"],
  [31, "Sylvan Hatherley", "B-MP"],
  [32, "Dorrit Kestrel BM", "B-HPO"],
  // round 2 — per-account overrides on a position (allow one capability, deny one)
  [33, "Override Tax Associate", "K-TA", null, { allow: ["viewClientContacts"], deny: [R7_CHANGE ? "viewClosings" : "viewCrm"] }],
  [34, "Override Business Ops BM", "B-BO", null, { allow: [R7_CHANGE ? "manageMembers" : "addLead"], deny: ["viewInsights"] }],
];
// Round 2 — accounts no position may take, one on each old shared row. #35's title NAMES a position whose
// template is not its own (decision 1: it stays on its legacy row); the others' titles name no position.
const UNPOS = [
  [35, "Mismatch Team Leader", "benchmark", "Sr. Accountant - Team Leader", "senior", "staff_senior"],
  [36, "Unpositioned Chairman", "kozman", "Chairman", "ceo", "company_ceo"],
  [37, "Unpositioned Tax Intern", "kozman", "Tax Intern", "employee", "staff_basic"],
  [38, "Unpositioned Audit Manager", "kozman", "Audit Manager", "manager", "staff_oversight"],
  [39, "Unpositioned Ops Coordinator", "kozman", "Operations Coordinator", "operations", "operations_manager"],
  [40, "Unpositioned Partnerships Lead", "benchmark", "Partnerships Lead", "coo", "partnerships_operations"],
].map(([id, name, company, title, roleKey, template]) => ({ id, name, company, title, roleKey, template }));
const MISMATCH_ID = 35;
const holdersOf = (posId) => HOLDERS.filter((h) => h[2] === posId).map((h) => h[0]);
const groupHolders = (g) => POS.filter((p) => p.group === g).flatMap((p) => holdersOf(p.id));
const unposOn = (g) => UNPOS.filter((u) => u.roleKey === g).map((u) => u.id);
const OVR = Object.fromEntries(HOLDERS.filter((h) => h[4]).map((h) => [h[0], h[4]]));
const allowOf = (id) => OVR[id]?.allow || [];
const denyOf = (id) => OVR[id]?.deny || [];
const POSITIONED_IDS = HOLDERS.map((h) => h[0]);
const UNPOS_IDS = [1, 16, ...UNPOS.map((u) => u.id)];
const ALL_IDS = [...POSITIONED_IDS, ...UNPOS_IDS].sort((p, q) => p - q);

const scrypt = (p) => { const salt = crypto.randomBytes(16).toString("hex"); return `${salt}:${crypto.scryptSync(p, salt, 64).toString("hex")}`; };
const HASHES = new Map(ALL_IDS.map((id) => [id, scrypt(PW)]));
const adminEmail = `admin-${TAG}@rsx.example.test`;

function seedStore(dir, adminName) {
  const data = path.join(dir, "data"); const sessions = path.join(dir, "sessions");
  fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(sessions, { recursive: true });
  const now = new Date().toISOString();
  const acct = (id, name, email, roleKey, roleTemplateKey, companyId, title, extra = {}) => ({
    id, name, email, role: title, position: title, roleKey, roleTemplateKey, companyId,
    allowedPages: null, clientId: null, capabilities: [], capabilityOverrides: { allow: [], deny: [] },
    status: "active", passwordHash: HASHES.get(id), createdAt: now, invitedBy: "rsx-isolation", rosterListed: true, ...extra,
  });
  const accounts = [
    acct(1, adminName, adminEmail, "admin", "administrator", null, "Administrator", { rosterListed: false }),
    acct(16, "Dormant Legacy Account", `dormant-${TAG}@rsx.example.test`, "hr_head", "partnerships_operations", null, "Head of HR", { rosterListed: false }),
    ...HOLDERS.map(([id, name, posId, titleOverride, ovr]) => {
      const p = POS_BY_ID[posId];
      return acct(id, name, `a${id}-${TAG}@rsx.example.test`, p.group, p.template, COMPANY[p.company], titleOverride || p.title,
        ovr ? { capabilityOverrides: { allow: [...ovr.allow], deny: [...ovr.deny] } } : {});
    }),
    ...UNPOS.map((u) => acct(u.id, u.name, `a${u.id}-${TAG}@rsx.example.test`, u.roleKey, u.template, COMPANY[u.company], u.title)),
  ].sort((p, q) => p.id - q.id);
  fs.writeFileSync(path.join(data, "accounts.json"), JSON.stringify(accounts, null, 1));
  fs.copyFileSync(ROLES_FIXTURE, path.join(data, "roles.json"));
  fs.writeFileSync(path.join(data, "role-migrations.json"), JSON.stringify(LEDGER, null, 1));
  fs.writeFileSync(path.join(data, "account-sequence.json"), JSON.stringify({ highWater: Math.max(...ALL_IDS) }));
  return { data, sessions };
}

// ── helpers ───────────────────────────────────────────────────────────────────────────────────────────
const stripBom = (text) => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
const readJson = (f) => JSON.parse(stripBom(fs.readFileSync(f, "utf8")));
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const canon = (v) => {
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(",")}}`;
  return JSON.stringify(v === undefined ? null : v);
};
const sorted = (xs) => [...new Set(xs || [])].sort();
const sameList = (x, y) => JSON.stringify(sorted(x)) === JSON.stringify(sorted(y));
const lines = (text) => String(text).split(/\r?\n/);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isPosRow = (r) => Boolean(r?.positionOf && typeof r.positionOf === "object");
// Roles compared AS ACCESS: each row's actions as a set, every other field exactly. (The editor appends a
// re-ticked capability at the end of the list; the order of a stored list is not access.)
const rowCanon = (r) => (r ? canon({ ...r, actions: sorted(r.actions) }) : "(no row)");
const rolesCanon = (list) => canon((list || []).map((r) => ({ ...r, actions: sorted(r?.actions) })));

const rows = [];
const check = (tree, id, cls, name, want, got, note = "") =>
  rows.push({ tree, id, cls, name, want: String(want), got: String(got), ok: String(want) === String(got), note: String(note) });

// ── the loopback Odoo mock (answers everything with an empty, well-formed result) ────────────────────
let mockCalls = 0;
const mock = http.createServer((req, res) => {
  let body = ""; req.on("data", (d) => (body += d));
  req.on("end", () => {
    mockCalls += 1;
    let out = [];
    try {
      const { params } = JSON.parse(body || "{}");
      if (params?.service === "common") out = 2;
      else if (params?.service === "object" && params.method === "execute_kw") {
        const method = params.args?.[4];
        out = method === "fields_get" ? {} : method === "search_count" ? 0 : method === "create" ? 7 : method === "write" ? true : [];
      }
    } catch { out = []; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: out }));
  });
});

// ── a server process ──────────────────────────────────────────────────────────────────────────────────
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "rsx-iso-"));
const live = new Set();
const BASIC_ENV_KEYS = ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "windir", "WINDIR", "ComSpec", "COMSPEC", "PATHEXT", "SystemDrive",
  "USERPROFILE", "APPDATA", "LOCALAPPDATA", "HOMEDRIVE", "HOMEPATH", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "OS"];
let bootCount = 0; const bootTimes = [];
async function portAnswers() {
  try { await fetch(`${ORIGIN}/integrations/odoo/me`, { signal: AbortSignal.timeout(1500) }); return true; } catch { return false; }
}
async function boot(tree, store, extraEnv, label) {
  if (await portAnswers()) throw new Error(`${label}: something already answers on :${PORT} before this boot — not ours`);
  const env = {};
  for (const k of BASIC_ENV_KEYS) if (process.env[k] !== undefined) env[k] = process.env[k];
  Object.assign(env, {
    DATA_DIR: store.data, SESSION_DIR: store.sessions, API_PORT: String(PORT), NODE_ENV: "development",
    TMPDIR: ROOT, TMP: ROOT, TEMP: ROOT, DOTENV_CONFIG_PATH: path.join(ROOT, "no-such-file.env"),
    ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${MOCK}/rsx`), ODOO_DB: "rsxdb", ODOO_USERNAME: FAKE("user"), ODOO_PASSWORD: FAKE("pw"), ODOO_API_KEY: FAKE("key"),
    APP_BASE_URL: "https://rsx.example.test", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
    AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
    AZURE_CLIENT_SECRET: FAKE("azure"), AZURE_REDIRECT_URI: `${ORIGIN}/auth/callback`,
    UID1723_KOZMAN_COMPANY_ID: String(COMPANY.kozman), UID1723_BENCHMARK_COMPANY_ID: String(COMPANY.benchmark), ...rosterEnv(store.data), ROLE_SPLIT_APPLY: "",
    ...extraEnv,
    // Round 4: the CRM released to everyone, so GET /accounts (every fingerprint here) shows the six CRM keys the
    // server otherwise hides from all but the Administrator. Last, so nothing above can override it.
    CRM_ROLLOUT: "all",
  });
  if (process.env.RSX_SERVER_NODE_OPTIONS) env.NODE_OPTIONS = process.env.RSX_SERVER_NODE_OPTIONS;
  const t0 = Date.now();
  const srv = spawn(process.execPath, ["server/index.js"], { cwd: tree, env, stdio: ["ignore", "pipe", "pipe"] });
  live.add(srv); bootCount += 1;
  let logs = ""; let exited = null;
  srv.stdout.on("data", (d) => (logs += d)); srv.stderr.on("data", (d) => (logs += d));
  const exitP = new Promise((resolve) => srv.once("exit", (code) => { exited = code ?? "signal"; live.delete(srv); resolve(); }));
  let up = false;
  for (let i = 0; i < 240 && !up && exited === null; i += 1) {
    try { const r = await fetch(`${ORIGIN}/integrations/odoo/me`, { signal: AbortSignal.timeout(2000) }); up = r.status === 401 || r.ok; } catch {}
    if (!up) await sleep(250);
  }
  const stop = async () => { if (exited === null) { srv.kill(); await Promise.race([exitP, sleep(15000)]); } };
  if (/EADDRINUSE/.test(logs) || !up || exited !== null) {
    await stop();
    throw new Error(`${label}: the server did not come up on :${PORT} (${/EADDRINUSE/.test(logs) ? "port held by another process" : exited !== null ? `exited ${exited}` : "no answer"})\n${logs.slice(-2500)}`);
  }
  bootTimes.push(Date.now() - t0);
  await sleep(300); // let the pipes deliver what was printed before listen()
  // The pin must have taken on THIS server, or every fingerprint below is blind to the CRM keys. Not retried.
  for (let i = 0; i < 30 && !/\[crm\] rollout=/.test(logs); i += 1) await sleep(100);
  if (!/\[crm\] rollout=all\b/.test(logs)) {
    await stop();
    throw new Error(`${label}: the server did not print "[crm] rollout=all": the CRM_ROLLOUT pin did not take (${(logs.match(/\[crm\] rollout=\S+/) || ["no rollout line"])[0]})`);
  }
  return { logs: () => logs, stop, splitLines: () => lines(logs).filter((l) => l.startsWith("[role-split]")) };
}

// A signed-in Administrator session on a booted server, proven to be OUR store by the account name.
async function adminSession(tree, store, srv, expectName, label) {
  const r = await fetch(`${ORIGIN}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: adminEmail, password: PW }) });
  const cookie = (r.headers.get("set-cookie") || "").split(";")[0];
  const me = await (await fetch(`${ORIGIN}/integrations/odoo/me`, { headers: { cookie } })).json().catch(() => ({}));
  const name = me?.account?.name ?? me?.name ?? null;
  if (r.status !== 200 || name !== expectName) throw new Error(`${label}: the server on :${PORT} is not ours (sign-in ${r.status}, /me name ${JSON.stringify(name)}, want ${JSON.stringify(expectName)})`);
  const call = async (method, url, body) => {
    const res = await fetch(`${ORIGIN}${url}`, { method, headers: { "Content-Type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    let json = null; try { json = await res.json(); } catch {}
    return { status: res.status, json };
  };
  const accountsPath = path.join(store.data, "accounts.json"); const rolesPath = path.join(store.data, "roles.json");
  async function snapshot() {
    const r2 = await call("GET", "/integrations/odoo/accounts");
    if (r2.status !== 200 || !Array.isArray(r2.json?.accounts) || r2.json.scoped) throw new Error(`${label}: GET /accounts as the Administrator gave ${r2.status}`);
    const fp = new Map(); const caps = new Map();
    for (const a of r2.json.accounts) {
      caps.set(a.id, sorted(a.resolvedCapabilities));
      fp.set(a.id, canon({ caps: sorted(a.resolvedCapabilities), status: a.status ?? null, roleKey: a.roleKey ?? null, template: a.roleTemplateKey ?? null,
        positionKey: a.positionKey ?? null, rank: a.securityRank ?? null, companyId: a.companyId ?? null,
        overrides: { allow: sorted(a.capabilityOverrides?.allow), deny: sorted(a.capabilityOverrides?.deny) } }));
    }
    return { fp, caps, accountsSha: sha(fs.readFileSync(accountsPath)), rolesDisk: readJson(rolesPath), accountsDisk: readJson(accountsPath) };
  }
  const roles = async () => {
    const r3 = await call("GET", "/integrations/odoo/roles");
    if (r3.status !== 200 || !Array.isArray(r3.json?.roles)) throw new Error(`${label}: GET /roles gave ${r3.status}`);
    return { roles: r3.json.roles, vocab: (r3.json.capabilities || []).map((c) => c.key),
      templates: Object.fromEntries((r3.json.roleTemplates || []).map((t) => [t.key, [...(t.capabilities || [])]])) };
  };
  return { name, call, snapshot, roles };
}

// The editor, as SettingsView + App.jsx saveRoleModal do it. On the CHANGE the dialog opens on the row's
// effectiveActions and canAssign || effective includes assignEmployees; the BASE server sends no
// effectiveActions and the base dialog opens on the stored `actions` and `!!canAssign` — the same code path.
// A checkbox adds to / deletes from a Set of the open list, so a re-ticked capability lands at the END.
function editorOpen(row) {
  const eff = Array.isArray(row.effectiveActions) ? row.effectiveActions : (row.actions || []);
  return { label: row.label, rank: row.rank, allowedPages: [...(row.allowedPages || [])], actions: [...eff], reviewer: !!row.reviewer,
    canAssign: !!row.canAssign || (Array.isArray(row.effectiveActions) && row.effectiveActions.includes("assignEmployees")) };
}
const tick = (open, x) => { const cur = new Set(open.actions); cur.add(x); return { ...open, actions: [...cur] }; };
const untick = (open, x) => { const cur = new Set(open.actions); cur.delete(x); return { ...open, actions: [...cur] }; };
const payload = (m, actorName) => ({ label: m.label, rank: m.rank, allowedPages: m.allowedPages || [], actions: m.actions || [], reviewer: !!m.reviewer, canAssign: !!m.canAssign, actorName });
const roleUrl = (key) => `/integrations/odoo/roles/${encodeURIComponent(key)}`;

const posRowOnChange = (list, p) => (list || []).find((r) => isPosRow(r) && r.positionOf.company === p.company && r.positionOf.title === p.title) || null;
const leverRow = (tree, list, p) => (tree === "CHANGE" ? posRowOnChange(list, p) : (list || []).find((r) => r.key === p.group && !isPosRow(r)) || null);
// X: the first capability, in the server's own vocabulary order, that NO account in `ids` resolves to.
const chooseX = (vocab, snap, ids) => vocab.find((k) => ids.every((id) => !(snap.caps.get(id) || []).includes(k))) || null;
// Y: the first capability every account in `ids` resolves to that is one of P's SHARED-ROW EXTRAS (on P's
// old row's stored list and not in P's template, as the server reports its templates); else the first they
// all hold.
function chooseY(vocab, snap, ids, P, templates) {
  const heldByAll = (k) => ids.every((id) => (snap.caps.get(id) || []).includes(k));
  const legacy = snap.rolesDisk.find((r) => r.key === P.group && !isPosRow(r));
  const tpl = templates[P.template] || [];
  const extras = (legacy?.actions || []).filter((k) => !tpl.includes(k));
  const pick = vocab.find((k) => extras.includes(k) && heldByAll(k));
  return { y: pick || vocab.find(heldByAll) || null, extra: Boolean(pick) };
}
const diffIds = (a, b, ids) => ids.filter((id) => a.fp.get(id) !== b.fp.get(id));
const capDelta = (before, after, id) => {
  const b = before.caps.get(id) || [], a = after.caps.get(id) || [];
  const plus = a.filter((k) => !b.includes(k)), minus = b.filter((k) => !a.includes(k));
  if (before.fp.get(id) === after.fp.get(id)) return "no change";
  return `${plus.length ? `+${plus.join(",+")}` : ""}${plus.length && minus.length ? " " : ""}${minus.length ? `-${minus.join(",-")}` : ""}` || "(non-capability fields changed)";
};
const nameOf = (id) => (id === 1 ? "Administrator" : id === 16 ? "Dormant" : (HOLDERS.find((h) => h[0] === id) || [])[1] || UNPOS.find((u) => u.id === id)?.name || `#${id}`);

// ── one edit/undo cycle through a lever row ───────────────────────────────────────────────────────────
// kind "grant": tick x, then untick it. kind "remove": untick x, then tick it back.
async function cycle(s, rowPick, x, kind, pre) {
  const before = pre || await s.snapshot();
  const r0 = await s.roles(); const row = rowPick(r0.roles);
  if (!row) return { error: "lever row not found" };
  const [first, second] = kind === "grant" ? [tick, untick] : [untick, tick];
  const grant = await s.call("PUT", roleUrl(row.key), payload(first(editorOpen(row), x), s.name));
  const after = await s.snapshot();
  const r1 = await s.roles(); const row1 = r1.roles.find((r) => r.key === row.key);
  const revert = await s.call("PUT", roleUrl(row.key), payload(second(editorOpen(row1), x), s.name));
  const back = await s.snapshot();
  return { before, after, back, r0, r1, rowKey: row.key, grant, revert };
}

const cycleLog = [];

// Grade one ordered pair from one cycle.
function gradePair(tree, rowId, kind, P, Q, x, c, start) {
  const locked = P.template === "company_ceo";
  const want = `put=${locked ? 403 : 200} a=ok b=ok c=ok d=ok disk=ok pre=ok`;
  const name = `${kind === "grant" ? "grant" : "remove"} ${P.id} -> ${Q.id} (${P.group})${locked ? "  [BY LOCK; no-regression: locked on both trees]" : ""}`;
  const cls = kind === "grant" ? "PAIR" : "REMOVE";
  if (c.error || !x) { check(tree, rowId, cls, name, want, `COULD NOT RUN: ${c.error || "no capability to use"}`); return; }
  const pIds = holdersOf(P.id), qIds = holdersOf(Q.id);
  const others = ALL_IDS.filter((id) => !pIds.includes(id) && !qIds.includes(id));
  const { before, after, back } = c;
  const idsSame = [before, after, back].every((sn) => sameList([...sn.fp.keys()], ALL_IDS));
  // (a) the holder's own expected set: +X unless it denies X; -Y unless it allows Y; a locked row: no change.
  const expectAfter = (id, b) => {
    if (locked) return b;
    if (kind === "grant") return sorted(denyOf(id).includes(x) ? b : [...b, x]);
    return sorted(allowOf(id).includes(x) ? b : b.filter((k) => k !== x));
  };
  const aBad = pIds.filter((id) => {
    const b = before.caps.get(id) || [], a = after.caps.get(id) || [];
    const precondition = kind === "grant" ? !b.includes(x) : b.includes(x);
    const bf = JSON.parse(before.fp.get(id) || "{}"), af = JSON.parse(after.fp.get(id) || "{}");
    delete bf.caps; delete af.caps;
    return !precondition || JSON.stringify(a) !== JSON.stringify(expectAfter(id, b)) || canon(bf) !== canon(af);
  });
  // (b) Q's holders, AND Q's row on disk and in GET /roles effectiveActions.
  const bBad = diffIds(before, after, qIds);
  const qDiskB = leverRow(tree, before.rolesDisk, Q), qDiskA = leverRow(tree, after.rolesDisk, Q);
  const qApiB = leverRow(tree, c.r0.roles, Q), qApiA = leverRow(tree, c.r1.roles, Q);
  const effOf = (r) => (Array.isArray(r?.effectiveActions) ? r.effectiveActions : r?.actions);
  const qRowSame = Boolean(qDiskB && qDiskA && qApiB && qApiA) && rowCanon(qDiskB) === rowCanon(qDiskA) && sameList(effOf(qApiB), effOf(qApiA));
  const cBad = diffIds(before, after, others);
  const dBad = diffIds(before, back, ALL_IDS);
  // disk
  const rowB = before.rolesDisk.find((r) => r.key === c.rowKey), rowA = after.rolesDisk.find((r) => r.key === c.rowKey);
  const otherRowsSame = before.rolesDisk.length === after.rolesDisk.length
    && before.rolesDisk.every((r) => r.key === c.rowKey || rowCanon(r) === rowCanon(after.rolesDisk.find((y) => y.key === r.key)));
  const wantRowA = !rowB ? null : locked ? rowB
    : { ...rowB, actions: kind === "grant" ? [...(rowB.actions || []), x] : (rowB.actions || []).filter((k) => k !== x) };
  const leverOk = Boolean(rowB && rowA) && rowCanon(wantRowA) === rowCanon(rowA);
  const shaSame = after.accountsSha === before.accountsSha && back.accountsSha === before.accountsSha;
  const diskRevert = rolesCanon(back.rolesDisk) === rolesCanon(before.rolesDisk);
  const diskNotes = [];
  if (!shaSame) diskNotes.push("accounts.json rewritten");
  if (!otherRowsSame) diskNotes.push("another stored row changed");
  if (!leverOk) {
    const extra = rowA ? Object.keys({ ...rowA, ...rowB }).filter((k) => k !== "actions" && canon(rowA[k]) !== canon(rowB?.[k])) : ["(row gone)"];
    diskNotes.push(`lever row after the edit is not before${locked ? "" : kind === "grant" ? "+X" : "-Y"}${extra.length ? ` (fields changed: ${extra.map((k) => `${k} ${JSON.stringify(rowB?.[k])}->${JSON.stringify(rowA?.[k])}`).join(", ")})` : ""}`);
  }
  if (!diskRevert) {
    const rb = back.rolesDisk.find((r) => r.key === c.rowKey);
    const extra = rb ? Object.keys({ ...rb, ...rowB }).filter((k) => (k === "actions" ? !sameList(rb[k], rowB?.[k]) : canon(rb[k]) !== canon(rowB?.[k]))) : ["(row gone)"];
    diskNotes.push(`roles.json after the undo != before (${c.rowKey}: ${extra.join(", ") || "another row"})`);
  }
  // pre — the contamination guard: this cycle starts from the tree's first boot-3 state.
  const preBad = start ? diffIds(start, before, ALL_IDS) : [];
  const preRolesOk = !start || rolesCanon(start.rolesDisk) === rolesCanon(before.rolesDisk);
  const preOk = !preBad.length && preRolesOk;
  const got = `put=${c.grant.status} a=${aBad.length || !idsSame ? "FAIL" : "ok"} b=${bBad.length || !qRowSame ? "FAIL" : "ok"} c=${cBad.length ? "FAIL" : "ok"} d=${dBad.length ? "FAIL" : "ok"} disk=${shaSame && otherRowsSame && leverOk && diskRevert ? "ok" : "FAIL"} pre=${preOk ? "ok" : "FAIL"}`;
  const sign = kind === "grant" ? "X" : "Y";
  const pD = pIds.map((id) => `#${id}:${capDelta(before, after, id)}`);
  const note = [
    `${sign}=${x} via ${c.rowKey} (PUT ${c.grant.status}${c.grant.json?.code ? ` ${c.grant.json.code}` : ""}${c.grant.json?.unchanged ? " unchanged" : ""} / undo ${c.revert.status})`,
    `P holders ${pIds.length}: ${[...new Set(pD.map((d) => d.split(":").slice(1).join(":")))].join(" | ")}${aBad.length ? ` [a bad: ${aBad.map((id) => `#${id}`).join(",")}]` : ""}`,
    bBad.length ? `Q changed ${bBad.length}/${qIds.length}: ${[...new Set(bBad.map((id) => capDelta(before, after, id)))].join(" | ")}` : `Q same ${qIds.length}/${qIds.length}`,
    qRowSame ? "Q row same" : `Q ROW CHANGED (${qDiskA?.key ?? "none"})`,
    cBad.length ? `others changed ${cBad.length}/${others.length}: ${cBad.slice(0, 8).map((id) => `#${id} ${nameOf(id)}`).join(", ")}` : `others same ${others.length}`,
    dBad.length ? `after the undo ${dBad.length} differ from before (e.g. #${dBad[0]} ${capDelta(before, back, dBad[0])})` : "undo: all back",
    preOk ? "" : `CONTAMINATED: ${preBad.length} account(s) differ from the first snapshot${preRolesOk ? "" : "; roles.json differs from the first snapshot"}`,
    ...diskNotes,
  ].filter(Boolean).join("; ");
  check(tree, rowId, cls, name, want, got, note);
}

// The ordered pairs, numbered once so both trees use the same ids; Rnn is the same ordered pair as Pnn.
const PAIRS = [];
for (const g of GROUPS) {
  const members = POS.filter((p) => p.group === g);
  for (const P of members) for (const Q of members) if (P !== Q) PAIRS.push({ id: `P${String(PAIRS.length + 1).padStart(2, "0")}`, P, Q });
}
const rowIdFor = (kind, pr) => (kind === "grant" ? pr.id : `R${pr.id.slice(1)}`);
function pickCapability(kind, vocab, snap, P, templates) {
  const ids = groupHolders(P.group);
  if (kind === "grant") return { x: chooseX(vocab, snap, ids), extra: false };
  const { y, extra } = chooseY(vocab, snap, ids, P, templates);
  return { x: y, extra };
}

// ── setup rows (both trees) ──────────────────────────────────────────────────────────────────────────
const PLAN_COUNTS = "20 position row\\(s\\), 32 account\\(s\\) positioned, 8 kept on their current row, disable #16";
function setupRows(tree, s, snap, logs, boot1) {
  check(tree, "S1", "ID", "the server answering is ours  [control: cannot fail as a row — a foreign server aborts the run]", "ours", "ours", s.name);
  const holes = [];
  for (const p of POS) {
    const ids = holdersOf(p.id);
    if (!ids.length) holes.push(`${p.id}: no holder`);
    for (const id of ids) {
      const f = JSON.parse(snap.fp.get(id) || "null");
      if (!f || f.status !== "active" || f.roleKey !== p.group || f.template !== p.template) holes.push(`${p.id} #${id}: ${f ? `${f.status}/${f.roleKey}/${f.template}` : "absent"}`);
    }
  }
  check(tree, "S2", "COVER", "all 20 positions have >= 1 active holder on the legacy row the brief names  [control: the seed]", "20/20", holes.length ? `holes: ${holes.join("; ")}` : "20/20");
  const [plan, apply, steady] = logs;
  const planText = plan.join(" "), applyText = apply.join(" "), steadyText = steady.join(" ");
  const planHash = planText.match(/plan ([0-9a-f]{64})/)?.[1] || null;
  check(tree, "S3", "SPLIT", "(log line) boot 1: NOT APPLIED, a plan hash, no refusal, 20 rows / 32 positioned / 8 kept / disable #16",
    "NOT APPLIED + hash + no refusal + counts",
    `${/\] NOT APPLIED:/.test(planText) ? "NOT APPLIED" : "no NOT APPLIED line"} + ${planHash ? "hash" : "no hash"} + ${/REFUSED/.test(planText) ? "REFUSED" : "no refusal"} + ${new RegExp(`plan [0-9a-f]{64}: ${PLAN_COUNTS}`).test(planText) ? "counts" : "other counts"}`,
    planText.slice(0, 400) || "(no [role-split] line)");
  check(tree, "S4", "SPLIT", "(log line) boot 2 (ROLE_SPLIT_APPLY=<hash>): APPLIED, the same counts", "APPLIED + counts",
    `${/\] APPLIED:/.test(applyText) ? "APPLIED" : "not applied"} + ${new RegExp(`APPLIED: plan [0-9a-f]{64}: ${PLAN_COUNTS}`).test(applyText) ? "counts" : "other counts"}`,
    applyText.slice(0, 300) || "(no [role-split] line)");
  const posRows = snap.rolesDisk.filter(isPosRow);
  const wrong = [];
  for (const p of POS) {
    const row = posRowOnChange(posRows, p);
    if (!row) { wrong.push(`${p.id}: no row`); continue; }
    for (const id of holdersOf(p.id)) {
      const a = snap.accountsDisk.find((x) => x.id === id);
      if (a?.positionKey !== row.key) wrong.push(`#${id} ${nameOf(id)}: ${a?.positionKey ?? "none"} (want ${row.key})`);
    }
  }
  for (const id of UNPOS_IDS) { const a = snap.accountsDisk.find((x) => x.id === id); if (a?.positionKey) wrong.push(`#${id}: ${a.positionKey} (want none)`); }
  check(tree, "S5", "SPLIT", "(disk) 20 position rows; every holder on its OWN company+title row; #1, #16, #35-#40 on none", "20 rows, 0 wrong",
    `${posRows.length} rows, ${wrong.length} wrong`, wrong.slice(0, 6).join("; "));
  check(tree, "S7", "SPLIT", "(log line) boot 3 (plain): the steady line of an applied store", "applied: 20 rows, 32 positioned, 0 dangling",
    /\] applied: 20 position row\(s\); 32 account\(s\) on their own position row; 0 naming a row that does not exist/.test(steadyText)
      ? "applied: 20 rows, 32 positioned, 0 dangling" : "not the steady line", steadyText.slice(0, 300) || "(no [role-split] line)");
  const differ = ALL_IDS.filter((id) => !sameList(boot1.caps.get(id), snap.caps.get(id)));
  check(tree, "S8", "PRESERVE", "every account resolves at boot 3 exactly as at boot 1 (before the split)  [no-regression on the base]", "0 differ",
    `${differ.length} differ`, differ.slice(0, 6).map((id) => `#${id} ${nameOf(id)}: ${boot1.caps.get(id)?.length ?? "-"} -> ${snap.caps.get(id)?.length ?? "-"}`).join("; "));
  const mpRows = posRows.filter((r) => r.positionOf.template === "company_ceo");
  const ceoRow = snap.rolesDisk.find((r) => r.key === "ceo" && !isPosRow(r));
  const lockedN = mpRows.filter((r) => r.locked === true).length;
  const fullN = mpRows.filter((r) => ceoRow && sameList(r.actions, ceoRow.actions) && !(r.actions || []).includes("resetPassword")).length;
  check(tree, "S9", "LOCK", "(disk) both Managing Partner rows locked: true and at the ceo row's full-access set", "2 rows, 2 locked, 2 at full access",
    `${mpRows.length} rows, ${lockedN} locked, ${fullN} at full access`,
    `${mpRows.map((r) => `${r.key}: locked ${r.locked}, ${r.actions?.length} actions`).join("; ") || "no Managing Partner rows"}; ceo row ${ceoRow?.actions?.length ?? "-"} actions`);
}

// O1 + U1: state after the split, against boot 1.
function stateRows(tree, snap, boot1) {
  let positioned = 0, kept = 0, preserved = 0, formula = 0; const notes = [];
  for (const id of [33, 34]) {
    const acc = snap.accountsDisk.find((a) => a.id === id);
    const p = POS_BY_ID[HOLDERS.find((h) => h[0] === id)[2]];
    const row = posRowOnChange(snap.rolesDisk, p);
    if (row && acc?.positionKey === row.key) positioned += 1;
    if (sameList(acc?.capabilityOverrides?.allow, allowOf(id)) && sameList(acc?.capabilityOverrides?.deny, denyOf(id))) kept += 1;
    if (sameList(boot1.caps.get(id), snap.caps.get(id))) preserved += 1;
    const caps = snap.caps.get(id) || [];
    if (row) {
      const want = sorted([...(row.actions || []), ...allowOf(id)].filter((k) => !denyOf(id).includes(k)));
      if (JSON.stringify(want) === JSON.stringify(caps) && allowOf(id).every((k) => caps.includes(k)) && denyOf(id).every((k) => !caps.includes(k))) formula += 1;
    }
    notes.push(`#${id} ${acc?.positionKey ?? "no position"}: ${caps.length} caps, allow ${allowOf(id)} ${caps.includes(allowOf(id)[0]) ? "held" : "NOT held"}, deny ${denyOf(id)} ${caps.includes(denyOf(id)[0]) ? "HELD" : "absent"}`);
  }
  check(tree, "O1", "OVERRIDE", "per-account overrides survive the split: #33, #34 positioned, overrides as seeded, set as at boot 1, = row + allow - deny",
    "positioned 2/2, overrides 2/2, preserved 2/2, formula 2/2", `positioned ${positioned}/2, overrides ${kept}/2, preserved ${preserved}/2, formula ${formula}/2`, notes.join("; "));
  const m = snap.accountsDisk.find((a) => a.id === MISMATCH_ID);
  check(tree, "U1", "UNPOS", "#35 (template staff_senior, title = the staff_oversight Team Leader position) holds no position and keeps its access  [no-regression on the base]",
    "positionKey=none access=as at boot 1 row=senior/staff_senior",
    `positionKey=${m?.positionKey ?? "none"} access=${sameList(boot1.caps.get(MISMATCH_ID), snap.caps.get(MISMATCH_ID)) ? "as at boot 1" : "CHANGED"} row=${m?.roleKey}/${m?.roleTemplateKey}`,
    `${snap.caps.get(MISMATCH_ID)?.length ?? "-"} caps`);
}

// S6: resolves to the ROW, not the template — at rest, then with one template capability removed from each
// unlocked position row, then restored.
async function s6Row(tree, s, start) {
  const name = "positioned holders resolve to their ROW (+allow -deny), not the template: at rest, and with a template capability removed from every unlocked row";
  const want = "rest=0 diverged=18 differ=0 stillT=0 others=0 restored=yes";
  if (!start.rolesDisk.some(isPosRow)) { check(tree, "S6", "SPLIT", name, want, "no position rows"); return; }
  const formulaBad = (snap) => POSITIONED_IDS.filter((id) => {
    const acc = snap.accountsDisk.find((a) => a.id === id);
    const row = snap.rolesDisk.find((r) => isPosRow(r) && r.key === acc?.positionKey);
    if (!row) return true;
    const want2 = sorted([...(row.actions || []), ...(acc.capabilities || []), ...(acc.capabilityOverrides?.allow || [])].filter((k) => !(acc.capabilityOverrides?.deny || []).includes(k)));
    return JSON.stringify(want2) !== JSON.stringify(snap.caps.get(id) || []);
  });
  const rest = formulaBad(start);
  const { roles: list, vocab, templates } = await s.roles();
  const unlocked = list.filter((r) => isPosRow(r) && !r.locked);
  const T = {}; const statuses = [];
  for (const r of unlocked) {
    const tpl = templates[r.positionOf.template] || [];
    const holderIds = start.accountsDisk.filter((a) => a.positionKey === r.key).map((a) => a.id);
    T[r.key] = vocab.find((k) => tpl.includes(k) && (r.effectiveActions || r.actions || []).includes(k) && holderIds.every((id) => !allowOf(id).includes(k))) || null;
    if (!T[r.key]) continue;
    statuses.push((await s.call("PUT", roleUrl(r.key), payload(untick(editorOpen(r), T[r.key]), s.name))).status);
  }
  const mid = await s.snapshot();
  const diverged = unlocked.filter((r) => {
    const b = start.rolesDisk.find((y) => y.key === r.key), a = mid.rolesDisk.find((y) => y.key === r.key);
    return T[r.key] && b && a && rowCanon({ ...b, actions: (b.actions || []).filter((k) => k !== T[r.key]) }) === rowCanon(a);
  }).length;
  const differ = formulaBad(mid);
  const stillT = mid.accountsDisk.filter((a) => a.positionKey && T[a.positionKey] && (mid.caps.get(a.id) || []).includes(T[a.positionKey]) && !allowOf(a.id).includes(T[a.positionKey]));
  const othersChanged = diffIds(start, mid, UNPOS_IDS);
  const { roles: list2 } = await s.roles();
  for (const r of unlocked) {
    if (!T[r.key]) continue;
    const r2 = list2.find((y) => y.key === r.key);
    statuses.push((await s.call("PUT", roleUrl(r.key), payload(tick(editorOpen(r2), T[r.key]), s.name))).status);
  }
  const end = await s.snapshot();
  const restored = !diffIds(start, end, ALL_IDS).length && rolesCanon(start.rolesDisk) === rolesCanon(end.rolesDisk) && end.accountsSha === start.accountsSha;
  check(tree, "S6", "SPLIT", name, want,
    `rest=${rest.length} diverged=${diverged} differ=${differ.length} stillT=${stillT.length} others=${othersChanged.length} restored=${restored ? "yes" : "no"}`,
    `T: ${[...new Set(Object.values(T))].join(",")}; PUT statuses ${[...new Set(statuses)].join(",")}${differ.length ? `; differ ${differ.slice(0, 6).map((id) => `#${id}`).join(",")}` : ""}${stillT.length ? `; still hold T ${stillT.slice(0, 6).map((a) => `#${a.id}`).join(",")}` : ""}`);
}

// O2, O3, U2 — graded from the recorded pair cycles.
function derivedRows(tree) {
  const log = cycleLog.filter((e) => e.tree === tree);
  const eq = (sn, id, list) => JSON.stringify(sn.caps.get(id) || []) === JSON.stringify(sorted(list));
  // O2
  const ta = log.filter((e) => e.kind === "grant" && e.P === "K-TA");
  const others33 = holdersOf("K-TA").filter((id) => id !== 33);
  const o2 = ta.length ? [
    `X is #33's deny=${ta.every((e) => denyOf(33).includes(e.x)) ? "yes" : "no"}`,
    `other holders +X=${ta.every((e) => others33.every((id) => eq(e.c.after, id, [...(e.c.before.caps.get(id) || []), e.x]))) ? "ok" : "FAIL"}`,
    `#33 unchanged=${ta.every((e) => e.c.before.fp.get(33) === e.c.after.fp.get(33)) ? "ok" : "FAIL"}`,
    `allow held, deny absent=${ta.every((e) => [e.c.before, e.c.after, e.c.back].every((sn) => allowOf(33).every((k) => (sn.caps.get(33) || []).includes(k)) && denyOf(33).every((k) => !(sn.caps.get(33) || []).includes(k)))) ? "ok" : "FAIL"}`,
  ].join(" ") : "COULD NOT RUN: no K-TA grant cycle";
  check(tree, "O2", "OVERRIDE", "a grant of #33's DENIED capability to its row reaches the other K-TA holders, not #33; its allow stays",
    "X is #33's deny=yes other holders +X=ok #33 unchanged=ok allow held, deny absent=ok", o2,
    ta.map((e) => `${e.x} via ${e.c.rowKey}: #33 ${capDelta(e.c.before, e.c.after, 33)}; #7 ${capDelta(e.c.before, e.c.after, 7)}`).slice(0, 2).join(" | "));
  // O3
  const boR = log.filter((e) => e.kind === "remove" && e.P === "B-BO"), boG = log.filter((e) => e.kind === "grant" && e.P === "B-BO");
  const o3 = boR.length && boG.length ? [
    `Y is #34's allow=${boR.every((e) => allowOf(34).includes(e.x)) ? "yes" : "no"}`,
    `#30 -Y=${boR.every((e) => eq(e.c.after, 30, (e.c.before.caps.get(30) || []).filter((k) => k !== e.x))) ? "ok" : "FAIL"}`,
    `#34 unchanged=${boR.every((e) => e.c.before.fp.get(34) === e.c.after.fp.get(34)) ? "ok" : "FAIL"}`,
    `grant +X both=${boG.every((e) => [30, 34].every((id) => eq(e.c.after, id, [...(e.c.before.caps.get(id) || []), e.x]))) ? "ok" : "FAIL"}`,
    `deny absent=${[...boR, ...boG].every((e) => [e.c.before, e.c.after, e.c.back].every((sn) => denyOf(34).every((k) => !(sn.caps.get(34) || []).includes(k)))) ? "ok" : "FAIL"}`,
  ].join(" ") : "COULD NOT RUN: no B-BO cycles";
  check(tree, "O3", "OVERRIDE", "#34's ALLOW survives a removal of that capability from its row; a grant to its row reaches it; its deny holds",
    "Y is #34's allow=yes #30 -Y=ok #34 unchanged=ok grant +X both=ok deny absent=ok", o3,
    boR.slice(0, 1).map((e) => `-${e.x} via ${e.c.rowKey}: #30 ${capDelta(e.c.before, e.c.after, 30)}; #34 ${capDelta(e.c.before, e.c.after, 34)}`).join(" | "));
  // U2
  const tl = log.filter((e) => e.P === "B-TL");
  const u2 = tl.length ? [
    `edits landed=${tl.every((e) => { const rA = e.c.after.rolesDisk.find((r) => r.key === e.c.rowKey); return e.kind === "grant" ? (rA?.actions || []).includes(e.x) : !(rA?.actions || []).includes(e.x); }) ? "all" : "NOT ALL"}`,
    `#25 reached=${tl.every((e) => e.c.before.fp.get(25) !== e.c.after.fp.get(25)) ? "all" : "NOT ALL"}`,
    `#35 reached=${tl.filter((e) => e.c.before.fp.get(MISMATCH_ID) !== e.c.after.fp.get(MISMATCH_ID) || e.c.before.fp.get(MISMATCH_ID) !== e.c.back.fp.get(MISMATCH_ID)).length}`,
  ].join(" ") : "COULD NOT RUN: no B-TL cycles";
  check(tree, "U2", "UNPOS", "every edit of the row #35's title names (B-TL) lands and reaches #25, never #35  [no-regression on the base]",
    "edits landed=all #25 reached=all #35 reached=0", u2, `${tl.length} cycle(s) via ${[...new Set(tl.map((e) => e.c.rowKey))].join(",")}`);
}

// U3: an ordinary edit (rename) keeps the position rule.
async function renameRow(tree, s) {
  const ids = [25, 33, MISMATCH_ID];
  const before = await s.snapshot();
  const statuses = [];
  for (const id of ids) {
    const acc = before.accountsDisk.find((a) => a.id === id);
    statuses.push((await s.call("PUT", `/integrations/odoo/accounts/${id}`, { name: `${acc?.name} (renamed)` })).status);
  }
  const after = await s.snapshot();
  const disk = (sn, id) => sn.accountsDisk.find((a) => a.id === id);
  const renamed = ids.filter((id) => String(disk(after, id)?.name || "").endsWith("(renamed)")).length;
  const keptKey = ids.filter((id) => (disk(before, id)?.positionKey ?? null) === (disk(after, id)?.positionKey ?? null)).length;
  const sameAccess = ids.filter((id) => before.fp.get(id) === after.fp.get(id)).length;
  const othersChanged = diffIds(before, after, ALL_IDS.filter((id) => !ids.includes(id))).length;
  check(tree, "U3", "UNPOS", "a rename (PUT /accounts/:id {name}) of #25, #33, #35 keeps positionKey and access; nobody else changes  [no-regression on the base]",
    "renamed 3/3, positionKey kept 3/3, access unchanged 3/3, others changed 0",
    `renamed ${renamed}/3, positionKey kept ${keptKey}/3, access unchanged ${sameAccess}/3, others changed ${othersChanged}`,
    `PUT ${statuses.join(",")}; keys ${ids.map((id) => `#${id} ${disk(after, id)?.positionKey ?? "none"}`).join(", ")}`);
}

// ── C rows (round 4): the CRM keys ─────────────────────────────────────────────────────────────────────
// Every account's template, as seeded (the Administrator's is administrator; the dormant #16's the Head of P&O's).
const templateOf = (id) => (id === 1 ? "administrator" : id === 16 ? "partnerships_operations"
  : POS_BY_ID[(HOLDERS.find((h) => h[0] === id) || [])[2]]?.template || UNPOS.find((u) => u.id === id)?.template || null);
const crmWant = (id) => crmOf([...templateCrm(templateOf(id)), ...allowOf(id)].filter((k) => !denyOf(id).includes(k)));
const CRM_HOLDER_IDS = ALL_IDS.filter((id) => id !== 1 && crmWant(id).length);

// C0: the pin took. At boot 1 (before the split) every account but the Administrator shows exactly the table's
// CRM keys for its template. The Administrator is left out: it sees every key under either rollout.
function pinRow(tree, boot1) {
  const others = ALL_IDS.filter((id) => id !== 1);
  const wrong = others.filter((id) => JSON.stringify(crmOf(boot1.caps.get(id))) !== JSON.stringify(crmWant(id)));
  const holding = others.filter((id) => crmOf(boot1.caps.get(id)).length);
  check(tree, "C0", "PIN", "the CRM_ROLLOUT=all pin took: at boot 1 every account but the Administrator shows exactly its template's CRM keys  [control; no-regression on the base]",
    `${CRM_HOLDER_IDS.length} hold CRM keys, 0 wrong`, `${holding.length} hold CRM keys, ${wrong.length} wrong`,
    `${holding.map((id) => `#${id}:${crmOf(boot1.caps.get(id)).length}`).join(" ") || "nobody shows a CRM key"}`
    + `${wrong.length ? `; wrong: ${wrong.slice(0, 6).map((id) => `#${id} shows [${crmOf(boot1.caps.get(id))}] want [${crmWant(id)}]`).join("; ")}` : ""}`
    + `; the Administrator shows ${crmOf(boot1.caps.get(1)).length}`);
}

// CX1: a CRM grant to ONE position reaches its holder and nobody else: crmAssignPm on the Kozman Brand &
// Partnerships Executive row, whose template grants the four other CRM keys and not this one. One cycle (tick,
// then untick), graded like a pair row but against EVERY other account at once.
const CX = { pos: "K-BP", cap: "crmAssignPm" };
async function crmGrantRow(tree, s, start) {
  const P = POS_BY_ID[CX.pos]; const X = CX.cap; const pIds = holdersOf(CX.pos);
  const name = `CRM grant: tick ${X} on ${P.id}'s row, then untick it; its holder gains exactly ${X}, nobody else changes${tree === "BASE" ? "  (base lever: the shared operations row, fresh store)" : ""}`;
  const want = "put=200 held=ok lacked=ok holder=ok others=0 disk=ok undo=0 pre=ok";
  const pre = await s.snapshot();
  const c = await cycle(s, (list) => leverRow(tree, list, P), X, "grant", pre);
  if (c.error) { check(tree, "CX1", "CRM", name, want, `COULD NOT RUN: ${c.error}`); return; }
  const { before, after, back } = c;
  const others = ALL_IDS.filter((id) => !pIds.includes(id));
  const held = pIds.length > 0 && pIds.every((id) => JSON.stringify(crmOf(before.caps.get(id))) === JSON.stringify(templateCrm(P.template)));
  const lacked = pIds.length > 0 && pIds.every((id) => !(before.caps.get(id) || []).includes(X));
  const holderBad = pIds.filter((id) => {
    const bf = JSON.parse(before.fp.get(id) || "{}"), af = JSON.parse(after.fp.get(id) || "{}");
    const capsOk = JSON.stringify(af.caps || []) === JSON.stringify(sorted([...(bf.caps || []), X]));
    delete bf.caps; delete af.caps;
    return !capsOk || canon(bf) !== canon(af);
  });
  const othersChanged = diffIds(before, after, others);
  const rowB = before.rolesDisk.find((r) => r.key === c.rowKey), rowA = after.rolesDisk.find((r) => r.key === c.rowKey);
  const otherRowsSame = before.rolesDisk.length === after.rolesDisk.length
    && before.rolesDisk.every((r) => r.key === c.rowKey || rowCanon(r) === rowCanon(after.rolesDisk.find((y) => y.key === r.key)));
  const leverOk = Boolean(rowB && rowA) && rowCanon({ ...rowB, actions: [...(rowB.actions || []), X] }) === rowCanon(rowA);
  const shaSame = after.accountsSha === before.accountsSha && back.accountsSha === before.accountsSha;
  const diskRevert = rolesCanon(back.rolesDisk) === rolesCanon(before.rolesDisk);
  const undoChanged = diffIds(before, back, ALL_IDS);
  const preOk = start && !diffIds(start, before, ALL_IDS).length && rolesCanon(start.rolesDisk) === rolesCanon(before.rolesDisk);
  const got = `put=${c.grant.status} held=${held ? "ok" : "FAIL"} lacked=${lacked ? "ok" : "FAIL"} holder=${holderBad.length ? "FAIL" : "ok"} others=${othersChanged.length}`
    + ` disk=${shaSame && otherRowsSame && leverOk && diskRevert ? "ok" : "FAIL"} undo=${undoChanged.length} pre=${preOk ? "ok" : "FAIL"}`;
  const note = [
    `${X} via ${c.rowKey} (PUT ${c.grant.status}${c.grant.json?.code ? ` ${c.grant.json.code}` : ""}${c.grant.json?.unchanged ? " unchanged" : ""} / undo ${c.revert.status})`,
    ...pIds.map((id) => `#${id} ${nameOf(id)}: ${before.caps.get(id)?.length ?? "-"} -> ${after.caps.get(id)?.length ?? "-"} ${capDelta(before, after, id)}; CRM before [${crmOf(before.caps.get(id))}]`),
    othersChanged.length ? `others changed: ${othersChanged.slice(0, 9).map((id) => `#${id} ${capDelta(before, after, id)}`).join(" | ")}` : `others same ${others.length}`,
    `holders of ${X} before, untouched: ${ALL_IDS.filter((id) => (before.caps.get(id) || []).includes(X)).map((id) => `#${id}`).join(" ") || "none"}`,
    shaSame ? "" : "accounts.json rewritten", otherRowsSame ? "" : "another stored row changed", leverOk ? "" : "lever row after the edit is not before+X",
    diskRevert ? "" : "roles.json after the undo != before",
  ].filter(Boolean).join("; ");
  check(tree, "CX1", "CRM", name, want, got, note);
}

// ── L rows: the OLD shared row as the lever (after every pair) ───────────────────────────────────────
async function leverRows(tree, s) {
  for (const g of GROUPS) {
    const U = unposOn(g);
    const pre = await s.snapshot(); const { vocab } = await s.roles();
    const x = chooseX(vocab, pre, [...groupHolders(g), ...U]);
    const c = await cycle(s, (list) => list.find((r) => r.key === g && !isPosRow(r)), x, "grant", pre);
    const locked = g === "ceo";
    const name = `the OLD shared row "${g}": ${locked ? "locked — refused, its unpositioned account unchanged  [no-regression: locked on both trees]" : "lands, reaches exactly its unpositioned account (+X), no positioned account"}`;
    const want = `put=${locked ? 403 : 200} landed=${locked ? "no" : "yes"} U=[${U.map((id) => `#${id} ${locked ? "no change" : `+${x}`}`).join(", ")}] positioned=0 others=0 revert=0`;
    if (c.error || !x) { check(tree, `L-${g}`, "LEVER", name, want, `COULD NOT RUN: ${c.error || "no X"}`); continue; }
    const landed = Boolean(c.after.rolesDisk.find((r) => r.key === g && !isPosRow(r))?.actions?.includes(x));
    const posChanged = diffIds(c.before, c.after, POSITIONED_IDS);
    const othersChanged = diffIds(c.before, c.after, UNPOS_IDS.filter((id) => !U.includes(id)));
    const revertChanged = diffIds(c.before, c.back, ALL_IDS);
    const got = `put=${c.grant.status} landed=${landed ? "yes" : "no"} U=[${U.map((id) => `#${id} ${capDelta(c.before, c.after, id)}`).join(", ")}] positioned=${posChanged.length} others=${othersChanged.length} revert=${revertChanged.length}`;
    check(tree, `L-${g}`, "LEVER", name, want, got,
      `X=${x}; PUT ${c.grant.status}${c.grant.json?.code ? ` ${c.grant.json.code}` : ""}${c.grant.json?.error && c.grant.status >= 400 ? ` "${String(c.grant.json.error).slice(0, 60)}"` : ""} / undo ${c.revert.status}`
      + `${posChanged.length ? `; positioned changed: ${posChanged.slice(0, 5).map((id) => `#${id} ${capDelta(c.before, c.after, id)}`).join(" | ")}` : ""}`);
  }
}

// ── one tree ─────────────────────────────────────────────────────────────────────────────────────────
const xLog = [];
async function runTree(tree, dir) {
  const adminName = (suffix) => `Administrator RSX ${TAG} ${tree} ${suffix}`;
  const tdir = fs.mkdtempSync(path.join(ROOT, `${tree.toLowerCase()}-`));
  const store = seedStore(path.join(tdir, "main"), adminName("main"));
  let srv = await boot(dir, store, {}, `${tree} boot 1`);
  const planLines = srv.splitLines();
  let boot1;
  try { const s1 = await adminSession(tree, store, srv, adminName("main"), `${tree} boot 1`); boot1 = await s1.snapshot(); } finally { await srv.stop(); }
  const hash = planLines.join(" ").match(/plan ([0-9a-f]{64})/)?.[1] || "0".repeat(64);
  srv = await boot(dir, store, { ROLE_SPLIT_APPLY: hash }, `${tree} boot 2`);
  const applyLines = srv.splitLines(); await srv.stop();
  srv = await boot(dir, store, {}, `${tree} boot 3`);
  const steadyLines = srv.splitLines();
  let start;
  try {
    const s = await adminSession(tree, store, srv, adminName("main"), `${tree} boot 3`);
    start = await s.snapshot();
    setupRows(tree, s, start, [planLines, applyLines, steadyLines], boot1);
    stateRows(tree, start, boot1);
    pinRow(tree, boot1);
    await s6Row(tree, s, start);
    if (tree === "CHANGE") {
      for (const pr of PAIRS) for (const kind of ["grant", "remove"]) {
        const pre = await s.snapshot(); const { vocab, templates } = await s.roles();
        const { x, extra } = pickCapability(kind, vocab, pre, pr.P, templates);
        const c = x ? await cycle(s, (list) => leverRow(tree, list, pr.P), x, kind, pre) : { error: "no capability to use" };
        gradePair(tree, rowIdFor(kind, pr), kind, pr.P, pr.Q, x, c, start);
        if (!c.error) cycleLog.push({ tree, kind, P: pr.P.id, x, c });
        xLog.push({ tree, kind, P: pr.P.id, x, extra });
      }
      await crmGrantRow(tree, s, start);
    }
    await renameRow(tree, s);
    await leverRows(tree, s);
  } finally { await srv.stop(); }
  if (tree === "BASE") {
    // One FRESH store per (P, kind): a base save stamps v1 and a base undo does not restore.
    for (const P of POS) for (const kind of ["grant", "remove"]) {
      const pstore = seedStore(path.join(tdir, `${P.id}-${kind}`), adminName(`${P.id} ${kind}`));
      const psrv = await boot(dir, pstore, {}, `${tree} ${P.id} ${kind}`);
      try {
        const s = await adminSession(tree, pstore, psrv, adminName(`${P.id} ${kind}`), `${tree} ${P.id} ${kind}`);
        const pre = await s.snapshot(); const { vocab, templates } = await s.roles();
        const { x, extra } = pickCapability(kind, vocab, pre, P, templates);
        const c = x ? await cycle(s, (list) => leverRow(tree, list, P), x, kind, pre) : { error: "no capability to use" };
        for (const pr of PAIRS.filter((q) => q.P === P)) gradePair(tree, rowIdFor(kind, pr), kind, pr.P, pr.Q, x, c, start);
        if (!c.error) cycleLog.push({ tree, kind, P: P.id, x, c });
        xLog.push({ tree, kind, P: P.id, x, extra });
      } finally { await psrv.stop(); }
    }
    // CX1 (round 4) on its own fresh store, for the same reason.
    const xstore = seedStore(path.join(tdir, "CX1"), adminName("CX1"));
    const xsrv = await boot(dir, xstore, {}, `${tree} CX1`);
    try {
      const s = await adminSession(tree, xstore, xsrv, adminName("CX1"), `${tree} CX1`);
      await crmGrantRow(tree, s, start);
    } finally { await xsrv.stop(); }
  }
  derivedRows(tree);
}

// ── run: base, then change ───────────────────────────────────────────────────────────────────────────
const PREDICTED_BASE_RED = new Set(["S3", "S4", "S5", "S6", "S7", "S9", "O1", "O2", "O3",
  ...PAIRS.filter((p) => p.P.group !== "ceo").flatMap((p) => [p.id, rowIdFor("remove", p)]),
  "L-employee", "L-senior", "L-manager", "L-operations", "L-coo",
  "CX1"]);   // round 4: C0 is predicted green on the base (control), CX1 red (split-only)
const PREDICTED_BASE_PATTERN = { ceo: "put=403 a=ok b=ok c=ok d=ok disk=ok pre=ok", other: "put=200 a=FAIL b=FAIL c=FAIL d=FAIL disk=FAIL pre=ok" };
const PREDICTED_X = { employee: "viewCrm", senior: "viewCrm", manager: "viewCrm", operations: "viewOrganization", ceo: "resetPassword", coo: "viewProjects" };
const PREDICTED_Y = { "K-TA": "viewDashboard", "K-JTA": "viewDashboard", "B-ACC": "viewDashboard", "B-JACC": "viewDashboard", "K-STA": "viewDashboard",
  "B-SACC": "viewDashboard", "K-TS": "addLead", "K-TM": "addLead", "B-TL": "addLead", "K-OM": "addLead", "K-SX": "manageMembers", "B-SX": "manageMembers",
  "K-BP": "addLead", "B-BP": "addLead", "K-BO": "addLead", "B-BO": "addLead", "K-MP": "viewDashboard", "B-MP": "viewDashboard",
  "K-HPO": "approveTaskCompletion", "B-HPO": "approveTaskCompletion" };
// Round 7 on the change tree: the grant picks that were viewCrm move to viewClosings (staff) and viewInsights (the
// manager positions); the removal picks that were addLead move to manageMembers (the operations-row positions) and
// createEngagement (the manager positions). Measured on the rebased tree, 24 Sep.
const R7_CHANGE_X = { employee: "viewClosings", senior: "viewClosings", manager: "viewInsights" };
const R7_CHANGE_Y = { "K-TS": "createEngagement", "K-TM": "createEngagement", "B-TL": "createEngagement", "K-OM": "manageMembers",
  "K-BP": "manageMembers", "B-BP": "manageMembers", "K-BO": "manageMembers", "B-BO": "manageMembers" };
let crashed = null;
const killAll = () => { for (const p of live) { try { p.kill(); } catch {} } };
process.on("SIGINT", () => { killAll(); try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch {} process.exit(130); });
const t0 = Date.now();
try {
  await new Promise((resolve, reject) => { mock.once("error", reject); mock.listen(MOCK, "127.0.0.1", resolve); });
  if (process.env.RSX_SKIP_BASE !== "1") await runTree("BASE", BASE);
  await runTree("CHANGE", CHANGE);
} catch (e) { crashed = e; }
killAll(); await sleep(800);
try { mock.close(); } catch {}
let cleaned = false;
for (let i = 0; i < 10 && !cleaned; i += 1) { try { fs.rmSync(ROOT, { recursive: true, force: true }); cleaned = !fs.existsSync(ROOT); } catch { await sleep(500); } }

const pad = (v, n) => (String(v) + " ".repeat(n)).slice(0, n);
const ORDER = { S: 0, O: 1, U: 2, P: 3, R: 4, L: 5, C: 6 };
rows.sort((p, q) => (p.tree === q.tree ? 0 : p.tree === "BASE" ? -1 : 1) || (ORDER[p.id[0]] ?? 9) - (ORDER[q.id[0]] ?? 9) || p.id.localeCompare(q.id));
for (const r of rows) console.log(`${r.ok ? "PASS" : "FAIL"}  ${pad(r.tree, 6)} ${pad(r.id, 12)} ${pad(r.name, 70)} want=${pad(r.want, 44)} got=${pad(r.got, 44)} ${r.note}`);
const changeRows = rows.filter((r) => r.tree === "CHANGE");
const baseRows = rows.filter((r) => r.tree === "BASE");
const baseRed = new Set(baseRows.filter((r) => !r.ok).map((r) => r.id));
const unpredictedRed = [...baseRed].filter((id) => !PREDICTED_BASE_RED.has(id));
const predictedButGreen = [...PREDICTED_BASE_RED].filter((id) => baseRows.some((r) => r.id === id) && !baseRed.has(id));
const missingBase = [...PREDICTED_BASE_RED].filter((id) => !baseRows.some((r) => r.id === id));
const patternMisses = baseRows.filter((r) => r.cls === "PAIR" || r.cls === "REMOVE").filter((r) => {
  const g = PAIRS.find((p) => p.id === `P${r.id.slice(1)}`)?.P.group; return r.got !== PREDICTED_BASE_PATTERN[g === "ceo" ? "ceo" : "other"];
}).map((r) => `${r.id} got ${r.got}`);
const predictedPick = (e) => {
  const r7 = R7_CHANGE && e.tree === "CHANGE";
  return e.kind === "grant" ? ((r7 && R7_CHANGE_X[POS_BY_ID[e.P].group]) || PREDICTED_X[POS_BY_ID[e.P].group]) : ((r7 && R7_CHANGE_Y[e.P]) || PREDICTED_Y[e.P]);
};
const xMisses = xLog.filter((e) => e.x !== predictedPick(e)).map((e) => `${e.tree} ${e.kind} ${e.P}: ${e.x}`);
console.log("");
console.log(`CHANGE: ${changeRows.filter((r) => r.ok).length}/${changeRows.length} PASS (${changeRows.filter((r) => r.cls === "PAIR").length} grant + ${changeRows.filter((r) => r.cls === "REMOVE").length} removal pair rows)`);
if (process.env.RSX_SKIP_BASE !== "1") {
  console.log(`BASE:   ${baseRed.size}/${baseRows.length} red; predicted red ${PREDICTED_BASE_RED.size}; unpredicted red: ${unpredictedRed.join(", ") || "none"}; predicted red but green: ${predictedButGreen.join(", ") || "none"}${missingBase.length ? `; NOT RUN: ${missingBase.join(", ")}` : ""}`);
  console.log(`BASE sub-pattern vs prediction: ${patternMisses.length ? `${patternMisses.length} miss(es): ${patternMisses.join("; ")}` : "every pair row matches its predicted pattern"}`);
}
console.log(`X/Y vs prediction: ${xMisses.length ? `${xMisses.length} miss(es): ${xMisses.join("; ")}` : `all ${xLog.length} as predicted`}; Y was a shared-row extra for ${[...new Set(xLog.filter((e) => e.kind === "remove" && e.extra && e.tree === "CHANGE").map((e) => e.P))].join(",") || "none"}`);
console.log(`boots: ${bootCount} (median ${bootTimes.length ? [...bootTimes].sort((p, q) => p - q)[Math.floor(bootTimes.length / 2)] : "-"} ms); mock calls: ${mockCalls}; ${Math.round((Date.now() - t0) / 1000)} s; temp dirs removed: ${cleaned}`);
if (crashed) console.error("COULD NOT LOOK:", crashed.stack || crashed);
if (process.env.RSX_OUT) fs.writeFileSync(process.env.RSX_OUT, JSON.stringify({ rows, xLog, tag: TAG }, null, 1));
const changeGreen = changeRows.length > 0 && changeRows.every((r) => r.ok)
  && changeRows.filter((r) => r.cls === "PAIR").length === PAIRS.length && changeRows.filter((r) => r.cls === "REMOVE").length === PAIRS.length;
const baseAsPredicted = process.env.RSX_SKIP_BASE === "1" || (!unpredictedRed.length && !predictedButGreen.length && !missingBase.length);
process.exit(crashed ? 2 : changeGreen && baseAsPredicted ? 0 : 1);
