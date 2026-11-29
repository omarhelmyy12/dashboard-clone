// ROLE-SPLIT EDITOR MATRIX — "an unchanged Save is a no-op", and every Save moves exactly the access it names.
//
// The measurement that found the defect (2026-09-19): open a position in Settings -> Roles & Positions, change
// nothing, press Save. On main the six Kozman Tax Associates went from 5 capabilities to 1 and the three Sr. Tax
// Associates from 11 to 1, because the dialog opened on the row's STORED list, the PUT stamped
// capabilitySchemaVersion 1 onto it, and the resolver then stopped unioning the template. This suite re-runs that
// measurement against a REAL server on each tree and grades the EFFECTS: every account's resolved set (GET
// /integrations/odoo/accounts as the Administrator, by name), roles.json re-read from disk, audit-log.json re-read
// from disk. A status code is graded only NEXT TO its effects, never instead of them.
//
// THE SAVE IS DRIVEN EXACTLY AS THE BROWSER DRIVES IT, on each tree, from THAT tree's source text (anchors must
// match exactly once, CRLF-agnostic):
//   - SettingsView.jsx: the edit-dialog initialiser  setRoleModal({ mode: "edit", ... error: "" })  and, when it
//     names `effective`, the statement  const effective = ...;  that defines it in the same row callback;
//   - SettingsView.jsx: the capability checkbox updater (tick AND untick), the page checkbox updater, the
//     position-name input updater and the reviewer checkbox updater (EX2), and the guard that renders Edit only
//     for a row that is not locked;
//   - App.jsx: the payload builder  const payload = { label: m.label, ... };  the url expression; and the fetch
//     call itself  fetch(url, { method: ..., headers: ..., body: JSON.stringify(payload) })  evaluated with a
//     capturing fetch, whose url/method/headers/body are then sent over HTTP as the signed-in Administrator.
//   The dialog's input row is the row GET /integrations/odoo/roles returns on that tree.
//
// STORE: docs/fixtures/settings-admin-only-live-roles-2026-09-19.json (13 legacy rows, none v1) + the synthetic
// roster. ROUND 2 restores #5 Alder Arden on senior/staff_senior (the synthetic roster and the live store today:
// the Phase A report, "Why the brief measured three"), so the senior row has FOUR Sr. Tax Associates; the
// headline rows H2/H4 still name the THREE measured on 2026-09-19 and H2b/H4b grade Arden on his own. Suite
// extensions (the only ones; the roster is only ever extended): probes #25-#29 on the rows nobody on the roster
// resolves through (cfo, odoo_user, auditor, hr, client), and ROUND 2's #30 "Probe Staff" on the employee row with
// a title no position matches, so after the split the legacy employee row still has exactly one unpositioned
// holder beside nine positioned accounts whose roleKey is still "employee" (row L2).
//
// ROWS (ids; every row prints its kind: [no-regression] = predicted PASS on both trees; [split-only] = the base
// fails because the base has no split, not because of the editor defect):
// PHASE 1 (a FRESH store and server per stored row K in employee senior manager operations coo cfo hr_head
//   odoo_user auditor hr client), one unchanged Save of K:
//   P1.K.e  the set the row reports (GET effectiveActions) AND the set the dialog opens on each equal the resolved
//           set of every account on K whose template is K's own (LEGACY_ROLE_TEMPLATE[K]); holders named.
//   P1.K.s  the PUT answers 200 with unchanged:true.       P1.K.a  every account's resolved set identical, by name.
//   P1.K.b  roles.json byte-identical, the row unstamped.  P1.K.c  no new audit entry.
//   H1 / H2 the headline counts (6 Tax/Jr. Tax Associates 5 -> 5; the 3 measured Sr. Tax Associates 11 -> 11);
//   H2b     Arden (#5) 11 -> 11.
// PHASE 1b (a fresh unsplit store and server per save):
//   X1      a REAL save (rename only) of "operations", which Evander (operations_manager) and Monique (business_operations)
//           share: 409 ROLE_ROW_SHARED naming #15, nobody's access moves, roles.json byte-identical, no audit entry.
//   N1.<rename|pages|reviewer>.land / .access / .audit: a rename-only, a page-only (support on) and a
//           reviewer-only (on) save of "employee": the change lands on disk; nobody's resolved set moves; one audit
//           entry whose effective.from and .to both equal every holder's set, added = removed = [], and whose
//           accountIds are the row's 10 holders.
// PHASE 2 (the split; boot 1 prints the plan, boot 2 applies it; then on that ONE server):
//   P2.PLAN / P2.APPLY as in round 1.
//   for each of the 20 position rows P: P2.P.e (holders = accounts whose positionKey is P, named; a locked row is
//     never opened by the UI, so only effectiveActions is compared there), P2.P.s, P2.P.a, P2.P.b, P2.P.c.
//     The two Managing Partner rows are LOCKED (8884fd2): .s grades that GET reports locked:true and the PUT is
//     refused 403; .a/.b/.c that nothing moved.
//   H3 / H3j / H4 as in round 1; H4b Arden on kozman.sr_tax_associate 11 -> 11.
//   N2.rename (kozman.jr_tax_associate), N2.pages (benchmark.accountant, support on), N2.reviewer
//     (kozman.tax_supervisor, reviewer off): .land / .access / .audit as N1, on position rows.
//   R2      a REMOVAL: untick editTaskDeadline on kozman.sr_tax_associate. R2.a only #3 #4 #5 #6 lose it (11 -> 10);
//           R2.b the audit's effective removed/added/from/to and accountIds; R2.c the stored list loses exactly it.
//   R1      as in round 1 (tick editTaskDeadline on the row #7 resolves through); R1.d the audit's effective.from/to
//           equal the holders' sets before and after.
//   L1      a REAL edit of the legacy "client" row after the split (tick viewSupportCenter): only #29 moves (1 -> 2).
//   L2      a REAL edit of the legacy "employee" row after the split (tick editTaskPriority): only #30 moves
//           (5 -> 6); the nine positioned accounts whose roleKey is still "employee" do not.
//           L*.a the diff, L*.b the audit (from/to/added/removed/accountIds), L*.c the save lands.
//
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// PREDICTIONS — written BEFORE the first run. Not edited after it; misses are recorded under "MISSES" below.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// CHANGE TREE (D:/r48-roles @ a38de65): EVERY row PASSES.
//   Phase 1: GET /roles adds effectiveActions = template(LEGACY_ROLE_TEMPLATE[key]) ∪ stored list for a legacy row;
//   the dialog opens on it (actions: [...effective], canAssign: !!r.canAssign || effective has assignEmployees);
//   the payload sends it back unchanged; the PUT handler's sameSet test (actions == roleEffectiveActions(row),
//   same label, same pages, same reviewer, canAssign == row.canAssign || effective has assignEmployees) holds and it
//   answers unchanged:true BEFORE any store write or audit append. So: no account changes, roles.json is not
//   rewritten, no audit entry. H1: the 6 Kozman Tax/Jr. Tax Associates 5 -> 5. H2: the 3 Sr. Tax Associates 11 -> 11.
//   Phase 2: boot 1 prints "[role-split] NOT APPLIED: plan <64 hex>" with no refusal (Arden dropped, so the 3 Sr.
//   Tax Associates resolve identically); boot 2 prints "[role-split] APPLIED" and roles.json holds 20 positionOf
//   rows. Every position row is v1 with positionOf, so effectiveActions == its own list; the unchanged Save is the
//   same no-op for all 20. H3: the 4 Tax Associates keep 5 (kozman.tax_associate); H3j: the 2 Jr. Tax Associates
//   keep 5 (kozman.jr_tax_associate); H4: the 3 Sr. Tax Associates keep 11 (kozman.sr_tax_associate).
//   R1.a: ONLY #7-#10 (the 4 Kozman Tax Associates) gain editTaskDeadline; nobody loses anything.
//   R1.b: exactly one new audit entry; facts.effective.added == [editTaskDeadline], facts.effective.removed == [],
//         facts.accountIds == [7,8,9,10].
//   R1.c: roles.json changes ONLY kozman.tax_associate, whose stored list gains exactly editTaskDeadline.
// BASE TREE (D:/r45-dd @ 9c8e896): EVERY row FAILS except the no-regression rows R1.c and EX.
//   Phase 1 (a): the dialog opens on the STORED list; the PUT stamps v1 onto it; resolution drops the template.
//     employee : #7-#12, #22-#24  5 -> 1   (-viewDashboard -viewProjects -viewPersonalTodo -viewSupportCenter)
//     senior   : #3 #4 #6 #19-#21 11 -> 1
//     manager  : #13 #14          20 -> 8
//     operations: #2 Evander 19 -> 3; #15 Monique 9 -> 3
//     coo      : #17 Dorrit         23 -> 10
//     cfo      : #25 probe        18 -> 3
//     hr_head  : #16              22 -> 9
//     odoo_user: #26 probe 5 -> 1;  auditor: #27 probe 5 -> 0;  hr: #28 probe 5 -> 0;  client: #29 probe 1 -> 0
//   Phase 1 (b): roles.json rewritten; row K's only changed field is capabilitySchemaVersion (absent -> 1).
//   Phase 1 (c): exactly one new audit entry, category "role", "updated permissions for position ...".
//   H1: 5 -> 1 for all 6.  H2: 11 -> 1 for all 3.
//   Phase 2: PLAN and APPLY fail (the base has no [role-split] step at all); every P2 row and H3/H3j/H4 fail on
//     "present: false" (no position row exists on the base).
//   R1.a fails: the target is the shared "employee" row, so 9 accounts (#7-#12, #22-#24) gain editTaskDeadline and
//     each also loses the 4 template capabilities (the v1 stamp).  R1.b fails: the base's facts carry no
//     effective/accountIds.
// NO-REGRESSION rows (predicted to PASS on BOTH trees, and labelled so in the output):
//   EX   — the four client fragments are found exactly once on each tree and evaluate.
//   R1.c — a REAL edit lands on both: only the target row changes and its stored list gains exactly the ticked
//          capability. This is the non-vacuity control: a server that never wrote anything would pass every
//          unchanged-Save row and fail this one.
// MISSES (filled in after running; predictions above are untouched):
//   None. Runs 1 and 2 (2026-09-22): change 104/104 PASS; base 2/104 PASS (EX, R1.c), 102 FAIL, every base
//   figure as predicted (5->1 x9, 11->1 x6, 20->8, 19->3 / 9->3, 23->10, 18->3, 22->9, 5->1, 5->0, 5->0, 1->0).
// RECORD (after running) — MUTANTS of the change tree, run from copies in a scratch dir (the tree was not edited):
//   M1 server no-op disabled (`if (false && sameSet(...`): change 63/104. Caught by every P1 .b/.c except
//      operations (a 409 ROLE_ROW_SHARED refuses that save before it writes) and by every P2 .c. Every .a row
//      PASSES under M1: the dialog already sends the effective set, so the v1 stamp changes nobody's access —
//      the audit rows (.c) are what catch a server that writes on an unchanged Save. Predicted 40 fails, got 41:
//      P2.kozman.tax_associate.b too, because the PUT path writes roles.json without the trailing newline that
//      saveRoles() (the split's writer) adds — content identical, bytes not (pre-existing serializer mismatch).
//   M2 dialog reverted to the stored list: change 72/104, failing exactly P1.<10 rows>.a/.b/.c + H1 + H2 (as
//      predicted); every P2 row passes, because a position row's stored list IS its effective set.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// ROUND 2 PREDICTIONS (8884fd2) — written BEFORE the first round-2 run. Not edited after it; misses are recorded
// under "ROUND 2 MISSES" below. Figures come from the shipped modules run in-process (no server), roster as above.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// CHANGE TREE (D:/r48-roles @ 8884fd2): EVERY row PASSES.
//   Boot (every fresh store): migration 2026-09-receive-approval-notices adds receiveApprovalNotices to the stored
//   coo row; the partnerships_operations template no longer carries it.
//   P1.K.e holders and the set each resolves to (= effectiveActions = the dialog's opening set):
//     employee #7-#12 #22-#24 #30 : 5     senior #3 #4 #5 #6 #19 #20 #21 : 11     manager #13 #14 : 21
//     operations #2 : 20 (Monique #15, business_operations, is on the row but not a holder: she holds 9)
//     coo #17 : 24 (incl. receiveApprovalNotices, from the migrated stored row)   cfo #25 : 19
//     hr_head #16 : 22 (NO receiveApprovalNotices; round 1 sent 23)   odoo_user #26, auditor #27, hr #28 : 5   client #29 : 1
//   P1.K.s: PUT 200 unchanged:true for all 11 (operations too: its dialog sends Evander's 20, which is the row's
//     effective set, so the same-set test answers before the 409 check).  P1.K.a/.b/.c: nothing moves.
//   H1: #7-#12 5 -> 5.  H2: #3 #4 #6 11 -> 11.  H2b: #5 11 -> 11.
//   X1: 409, code ROLE_ROW_SHARED, the error names #15 only; no account moves; roles.json byte-identical; 0 audit.
//   N1.rename ("Employee (renamed)"), N1.pages (allowedPages dashboard projects org support), N1.reviewer (true):
//     .land 200, not unchanged, the field on disk as asked, no other row changed; .access: nobody moves;
//     .audit: 1 entry, added [] removed [], from = to = the holders' 5-set, accountIds #7-#12 #22-#24 #30.
//   P2.PLAN: NOT APPLIED with a plan hash, no refusal: 20 rows, 22 accounts positioned, 8 kept (#1 #16 #25-#30),
//     disable #16.  P2.APPLY: applied; the 20 rows on disk; #7 holds kozman.tax_associate.
//   P2.P.e holders : set (= row's list = each holder's resolved set)
//     kozman.tax_associate #7-#10 : 5            kozman.jr_tax_associate #11 #12 : 5
//     kozman.sr_tax_associate #3 #4 #5 #6 : 11   kozman.tax_supervisor #13 : 21   kozman.tax_manager #14 : 21
//     kozman.operations_manager_audit_and_tax #2 : 20      kozman.managing_partner #18 : 38 (locked)
//     kozman.head_of_partnerships_and_operations #17 : 24  kozman.business_operations_executive #15 : 9
//     benchmark.sr_accountant #19-#21 : 11   benchmark.accountant #22 #23 : 5   benchmark.junior_accountant #24 : 5
//     NO holder (template alone): kozman.sr_executive_... 13, kozman.brand_... 5, benchmark.managing_partner 38
//     (locked), benchmark.sr_accountant_team_leader 16, benchmark.sr_executive_... 13,
//     benchmark.head_of_partnerships_and_operations 15 (round 1: 16; the template lost receiveApprovalNotices),
//     benchmark.brand_... 5, benchmark.business_operations_executive 6.
//   P2.P.s: 200 unchanged:true for the 18 unlocked rows; for both Managing Partner rows GET says locked:true and
//     the PUT is 403.  P2.P.a/.b/.c: nothing moves, for all 20.  H3 / H3j: 5 -> 5.  H4: 11 -> 11.  H4b: 11 -> 11.
//   N2.rename / N2.pages / N2.reviewer: land; nobody moves; audit from = to = the holders' set (5, 5, 21),
//     accountIds #11 #12 / #22 #23 / #13.
//   R2.a: #3 #4 #5 #6 11 -> 10 -editTaskDeadline, nobody else.  R2.b: 1 entry, added [], removed [editTaskDeadline],
//     accountIds #3-#6, from 11 = holders before, to 10 = holders after.  R2.c: stored list loses exactly it.
//   R1.a/.b/.c as in round 1 (#7-#10 5 -> 6).  R1.d: from 5 = holders before, to 6 = holders after.
//   L1.a: #29 1 -> 2 +viewSupportCenter only.  L1.b: added [viewSupportCenter], removed [], accountIds [29], from 1,
//     to 2.  L1.c: lands (the tick is in the stored list, the row is v1, no other row changed).
//   L2.a: #30 5 -> 6 +editTaskPriority only.  L2.b: added [editTaskPriority], removed [], accountIds [30], from 5,
//     to 6.  L2.c: lands.
// BASE TREE (D:/r45-dd @ 9c8e896): EVERY row FAILS except the [no-regression] rows EX, EX2, N1.rename.land,
//   N1.pages.land, N1.reviewer.land, R1.c, L1.c, L2.c (8 rows), which PASS.
//   P1.K.e: GET /roles carries no effectiveActions, and the dialog opens on the stored list (employee 1, senior 1,
//     manager 8, operations 3, coo 10, cfo 3, hr_head 9, odoo_user 1, auditor 0, hr 0, client 0), which no holder
//     holds.  P1.K.s: 200 without unchanged.
//   P1.K.a: employee #7-#12 #22-#24 #30 5 -> 1; senior #3-#6 #19-#21 11 -> 1; manager #13 #14 20 -> 8;
//     operations #2 19 -> 3, #15 9 -> 3; coo #17 23 -> 10; cfo #25 18 -> 3; hr_head #16 22 -> 9; odoo_user #26 5 -> 1;
//     auditor #27 5 -> 0; hr #28 5 -> 0; client #29 1 -> 0.  P1.K.b: only capabilitySchemaVersion (absent -> 1).
//     P1.K.c: one "updated permissions" entry.  H1 5 -> 1 x6; H2 11 -> 1 x3; H2b 11 -> 1.
//   X1: 200 and the save lands: #2 19 -> 3, #15 9 -> 3.
//   N1.*.land PASS (the base writes label / pages / reviewer too); N1.*.access: the 10 holders 5 -> 1 (the stamp);
//     N1.*.audit: the base's facts carry no effective / accountIds.
//   P2.PLAN / P2.APPLY and every P2.P.*, H3 H3j H4 H4b, N2.*, R2.*: fail on "present: false" / no [role-split] line.
//   R1 (target "employee" on the base, the row #7 resolves through): R1.a 10 accounts (#7-#12 #22-#24 #30) 5 -> 2
//     (+editTaskDeadline, -4 each); R1.b / R1.d: no effective facts; R1.c PASS.
//   L1 (client row, unsplit): L1.a #29 1 -> 1 +viewSupportCenter -viewPortal; L1.b no effective facts; L1.c PASS.
//   L2 (employee row, already stamped by R1 on the base): L2.a the 10 accounts 2 -> 3 +editTaskPriority;
//     L2.b no effective facts; L2.c PASS.
// ROUND 2 MISSES (filled in after running; the predictions above are untouched):
//   None. Run 1 (2026-09-22 07:38Z): change 198/198 PASS; base 8/198 PASS (exactly the 8 [no-regression] rows),
//   190 FAIL; every figure as predicted: plan 20 rows / 22 positioned / 8 kept / disable #16; P1 .e sets 5 11 21 20
//   24 19 22 5 5 5 1; P2 .e sets as listed (hr_head 22, benchmark Head of P&O 15); MP rows locked, PUT 403; X1 409
//   naming #15; base R1.a 10 accounts 5 -> 2, L1.a #29 1 -> 1 +viewSupportCenter -viewPortal, L2.a 10 accounts 2 -> 3.
//   Suite change AFTER run 1 (grading untouched): the unit() boot retry. The first M4 attempt died FATAL on "the
//   server on :6010 is not ours (sign-in 401)" and the first M5 attempt on ":6010 already answers before boot":
//   another session's process held :6010 for a moment (this machine's dynamic TCP range starts at 1024). The
//   ownership proof caught it; the retry now re-runs such a unit from a fresh store and prints every retry.
//   Final run (with the retry): GREEN, exit 0; 0 retries; every row's got identical to run 1; plan 3d8936b8...cf13.
// ROUND 2 RECORD — mutants (after running), each ONE edit on a scratch COPY of the change tree (node_modules
// junctioned; the tree itself never edited); predictions written first (scratchpad rsx2/mutant-predictions.txt):
//   M1  server unchanged-Save branch off         68 fail, as predicted: P1 .s x11, .b/.c x10 (operations 409s),
//                                                P2 .s/.c x18, P2.kozman.tax_associate.b (trailing-newline bytes).
//   M2  dialog back on the STORED list          65 fail, as predicted: P1 .e/.s x11, .a/.b/.c x10, H1 H2 H2b,
//                                                N1 .access/.audit x3, L1.a/b L2.a/b. Every P2 row passes.
//   M3  M1 + M2 (the whole editor fix removed)  102 fail, as predicted; P1.operations.s and .e now FAIL (S1).
//   M4  legacy effective set from staff_oversight  21 fail; PREDICTED 19. Miss: L1.c and L2.c fail too — under M4
//        the dialog already shows viewSupportCenter / editTaskPriority (both in the oversight set), so the tick is a
//        no-op, the PUT answers unchanged:true and the edit never lands. Caught either way (S3 closed by P1 .e x9).
//   M5  unchanged Save answers 409              29 fail, as predicted: every unlocked .s (S4).
//   M6  same-save test ignores label/pages/reviewer  13 fail, as predicted: N1/N2 .land/.audit x6 each, X1 (S5).
//   M7  Managing Partner rows written locked:false   2 fail, as predicted: both MP .s.
//   M8  ROLE_ROW_SHARED 409 off                  1 fail, as predicted: X1.
//   M9  audit effective.from = the stored list   5 fail, as predicted: N1 .audit x3, L1.b, L2.b.
//   M10 accountsResolvingThrough counts positioned accounts  1 fail, as predicted: L2.b.
//   M11 a positioned account also unions its legacy roleKey row  1 fail, as predicted: L2.a.
//
// ── ROUND 3 PREDICTIONS (the builder, on the operator's condition; written BEFORE the first round-3 run) ─────────
// "Test saving several permissions at once in the editor. That's exactly what I'll do when I remove the extra
// permissions afterwards." Three saves on the SPLIT store, each changing several capabilities in ONE dialog, driven
// by the tree's own checkbox updater (toggleCap) exactly as the browser does, graded by SETS:
//   MC1 kozman.business_operations_executive (Monique #15, 9): untick addLead + manageMembers + manageClientContacts
//       (the operator's planned removal). .a Monique +[] -[addLead,manageClientContacts,manageMembers], nobody else;
//       .b one audit entry, added [], removed those 3, accountIds [15], from 9 = before, to 6 = after;
//       .c only that row changes, its stored list loses exactly those 3.
//   MC2 kozman.tax_manager (Fenwick #14, 21): a SWAP in one save, untick useEmailActions + tick viewInsights (the size
//       does not change, so a save detector that compared sizes would drop it). .a Fenwick +[viewInsights]
//       -[useEmailActions], nobody else; .b added [viewInsights] removed [useEmailActions], [14], 21 -> 21; .c exact.
//   MC3 benchmark.sr_accountant (#19 #20 #21, 11): tick viewCrm + viewInsights, untick editTaskPriority +
//       editTaskDeadline. .a each +[viewCrm,viewInsights] -[editTaskDeadline,editTaskPriority], nobody else; .b the
//       two added, the two removed, [19,20,21], 11 -> 11; .c exact.
//   Change: all 9 PASS. Base: all 9 FAIL (split-only: the position rows do not exist there).
// ROUND 3 MISSES: none. First round-3 run (e169d2e's tree before commit): change 207/207, the 9 MC rows PASS; base the
//   9 MC rows FAIL as predicted; VERDICT GREEN. Mutants (docs/role-split-round3-mutants.mjs): unchanged-by-size turns
//   exactly MC2.* and MC3.* red; first-removal-only exactly MC1.* and MC3.*.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
//
// ── ROUND 4 PREDICTIONS (M5 of the rebase onto main a23a03c, the new CRM; written BEFORE the first round-4 run) ──
// WHY. The CRM merged first. Until CRM_ROLLOUT=all the server hides six CRM keys (crmPipeline crmFull crmStartWork
// crmSign crmHandover crmAssignPm) from every account but the exact Administrator, and GET /accounts, where this
// suite reads access, is filtered the same way. Unpinned, every "nothing moved" row compared filtered sets and could
// not see a lost CRM key, and P1.K.e / P2.P.e compared the RAW effectiveActions with FILTERED holder sets (they
// failed on the correct tree: #17 row 29, page 23). So, from this round:
//   - every server this suite boots is given CRM_ROLLOUT=all explicitly (the shell's value is overwritten), and
//     boot() stops the run unless that server prints "[crm] rollout=all". GET /accounts is then the raw set;
//   - P1.K.e / P2.P.e compare raw with raw. They cannot see a CRM loss AT THE SPLIT by construction (a position
//     row and its holders come from the same list); CR1 and CR3 below are the rows that see it.
// THE SUITE'S OWN TABLE of the CRM keys each template grants (typed here, never read from the tree under test):
//   crm_executive, brand_partnerships, company_ceo: crmPipeline crmFull crmStartWork crmSign;
//   partnerships_operations, business_operations: all six; every other template: none.
// NEW ROWS
//   CR0   [no-regression] the pin took. On the first Phase 1 snapshot, the accounts other than the Administrator
//         that show any CRM key, with their keys, are exactly the table applied to each account's template:
//         #15 six, #16 six, #17 six, #18 the four. Under CRM_ROLLOUT=admin the page shows them none: red.
//   CR3   [split-only] after the split (boot 2, before any save): 20 position rows on disk, every account resolves
//         exactly as at boot 1 (the plan boot, before the split), by name, and the CRM holders at boot 1 are the
//         four CR0 names.
//   CR1.<row>.open [split-only], for the 8 CRM position rows (Sr. Executive, Brand & Partnerships, Business
//         Operations and Head of P&O, at Kozman and at Benchmark): the CRM keys ticked when the dialog opens, and
//         the CRM keys in GET effectiveActions, each equal the table for the row's template (four or six).
//   CR1.<row>.save [split-only], graded on the unchanged Save the P2 loop already makes of that row: 200 with
//         unchanged:true, roles.json byte-identical, the row on disk still stores the table's CRM keys, and every
//         holder's CRM keys at boot 1 and after the save both equal the table (#17 on kozman Head of P&O, #15 on
//         kozman Business Operations: six each; the other six rows have no holder).
//   CR2   [split-only] a CRM removal on a position row, run LAST in Phase 2: untick crmSign on
//         kozman.business_operations_executive. .a only #15 changes: 12 -> 11 -crmSign (15 at the split, minus
//         the three MC1 removes). .b one audit entry, added [], removed [crmSign], accountIds [15], from 12 = #15
//         before, to 11 = #15 after. .c roles.json changes only that row; its stored list loses exactly crmSign.
// CHANGED ROW: MC1.b wants from 15 / to 12 (was 9 / 6). With the pin #15 shows the six CRM keys: 15 = the
//   business_operations template's 12 + the operations row's addLead, manageMembers, manageClientContacts.
// CHANGE TREE (D:/r50-roles, abe9320 + this round): EVERY row PASSES, 228/228 (207 + CR0 + CR3 + 16 CR1 + 3 CR2).
//   P1.K.e sets (raw): employee 5, senior 11, manager 21, operations 20, coo 30 (was 24: +6 CRM), cfo 19,
//   hr_head 28 (was 22: +6 CRM), odoo_user / auditor / hr 5, client 1.
//   P2.P.e sets: as round 2, except the rows with CRM keys: kozman.managing_partner #18 42 (was 38),
//   kozman.head_of_partnerships_and_operations #17 30, kozman.business_operations_executive #15 15; unheld
//   kozman / benchmark Sr. Executive 17, Brand & Partnerships 9, benchmark.managing_partner 42,
//   benchmark.head_of_partnerships_and_operations 21, benchmark.business_operations_executive 12.
// BASE TREE (D:/r50-base @ a23a03c, the deployed main: it HAS the CRM and has no split): the rows that pass are the
//   eight round-2 [no-regression] rows plus CR0, 9 of 228; the other 219 fail, CR3 / CR1 / CR2 on "no position
//   rows". Base figures the CRM changes (with the pin; main's rule keeps a template's CRM keys through the v1
//   stamp): P1.operations.a #2 19 -> 3, #15 15 -> 9; P1.coo.a #17 29 -> 16; P1.hr_head.a #16 28 -> 15; X1 #2 19 -> 3,
//   #15 15 -> 9. Every other base figure is round 2's.
// MUTANTS (one edit each, on a scratch copy of the change tree; the tree itself is never edited):
//   MX1 server/role-split.mjs baseCapabilities drops every CRM key (a held position loses its holders' CRM keys).
//       M1 (in abe9320) refuses that plan: boot 1 prints "it would be REFUSED" naming #15, #17, #18; boot 2
//       applies nothing. Red: P2.PLAN, P2.APPLY, CR3, every P2.<row>.* (100), H3 H3j H4 H4b, every CR1 (16),
//       N2.* (9), R2.* (3), MC1-MC3 (9), CR2 (3), R1.a R1.b R1.c (R1 lands on the unsplit employee row: ten
//       accounts gain, and the dialog's effective set is stamped), L2.a L2.b (the employee row reaches all ten):
//       152 rows. Green: every Phase 1 / 1b row (CR0 included), R1.d, L1.*, L2.c.
//   MV  server/role-split.mjs inVocabularyOrder drops every crm* key. The planner then measures without them too
//       (rows, before and after alike), so M1 refuses nothing and verifyRoleSplit passes: the split APPLIES with
//       no CRM key on any position row. Only the rows that know where the keys should be see it. Red: CR3 (#15
//       15 -> 9, #17 30 -> 24, #18 42 -> 38), all 16 CR1 rows, MC1.b (from 9, not 15), CR2.a/.b/.c (the untick is
//       a no-op: unchanged:true): 21 rows. Every other row stays green, P2.P.e included.
// ROUND 4 MISSES (filled in after running; the predictions above are untouched): NONE.
//   The file's sha256 with these predictions and before any round-4 run: 28b87640...c5bf16. Both runs were started
//   with CRM_ROLLOUT=admin in the shell, to show the pin wins. The change tree carried other lanes' uncommitted edits
//   (src/App.jsx, SettingsView.jsx, OrgView.jsx, styles.css, shared/crm-vocabulary.mjs and docs files; git diff
//   sha256 34d337de... for run 1, da4ed10e... for run 2); server/ was abe9320's in both.
//   Run 1 (2026-09-23 23:47Z) and run 2 (23:55Z): change 228/228 PASS; base 9/228 PASS, exactly EX EX2 CR0
//   N1.*.land R1.c L1.c L2.c; 0 retries; VERDICT GREEN, exit 0. Every figure as predicted: P1 .e sets 5 11 21 20 30
//   19 28 5 5 5 1; P2 CRM rows 42 30 17 9 15 / 42 17 21 9 12; CR0 and CR3 name #15 #16 #17 (six) and #18 (four);
//   MC1.b 15 -> 12; CR2 #15 12 -> 11 -crmSign, audit removed [crmSign] accountIds [15]; base #2 19 -> 3, #15 15 -> 9,
//   #17 29 -> 16, #16 28 -> 15.
// ROUND 4 RECORD — mutants, after running. Each is ONE edit to server/role-split.mjs on a scratch copy of the change
//   tree (no .git, node_modules junctioned; the anchor must occur exactly once, CRLF-agnostic, or the mutant is
//   "not applied"). The same two edits, for reproduction:
//   MX1 anchor  `  return new Set(resolveCapabilities({ ...account, capabilities: [], capabilityOverrides: { allow: [], deny: [] } }, roles));`
//       becomes `... }, roles).filter((key) => !["crmPipeline", "crmFull", "crmStartWork", "crmSign", "crmHandover", "crmAssignPm"].includes(key)));`
//       (the same edit as MX1 in docs/role-split-round3-mutants.mjs).
//   MV  anchor  `const inVocabularyOrder = (set) => CAPABILITY_KEYS.filter((key) => set.has(key));`
//       becomes `... set.has(key) && !["crmPipeline", "crmFull", "crmStartWork", "crmSign", "crmHandover", "crmAssignPm"].includes(key));`
//   MX1: 152/228 red, exactly the predicted 152 (P2.PLAN names #15 #17 #18 losing their CRM keys); base unchanged.
//   MV:  21/228 red, exactly the predicted 21. P2.PLAN and P2.APPLY PASS: the planner's refusal and verifyRoleSplit
//        both measure through inVocabularyOrder, so neither sees the keys it drops. CR3 names #15 15 -> 9, #17 30 -> 24,
//        #18 42 -> 38, each losing exactly its CRM keys. That is the case these server rows exist for.
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
//
// Run:  node docs/role-split-editor-matrix.mjs
// Env:  RSX_TREE (change tree, default: the checkout this file is in), RSX_BASE (base tree, default D:/r51-base,
//       which must be at the deployed 330b8502; see docs/lib/role-split-trees.mjs), RSX_OUT (optional: write every
//       row as JSON there). CRM_ROLLOUT is set to "all" for every server, whatever the shell says. Ports 6010-6013
//       only. Odoo is a dead loopback port.
// Boot: every server proves it is this run's (nothing answers before boot; this run's random credential signs in;
//       /me names this run's Administrator). A unit whose boot fails that proof is re-run from a FRESH store (at
//       most 4 attempts); its rows are discarded and the summary lists every retry.
// Exit: 0 only if the change is all-green AND the base fails exactly the predicted rows.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { pathToFileURL, fileURLToPath } from "node:url";
import { rosterEnv } from "./lib/role-split-roster.mjs";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";
import { changeTree, baseTree } from "./lib/role-split-trees.mjs";
import { round7Retired, withoutRetired } from "./lib/round7-retired.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CHANGE_TREE = changeTree();
const BASE_TREE = baseTree();
// New CRM round 7, on a tree that carries it (docs/lib/round7-retired.mjs): the server knows none of the seven names
// it retired, so a save neither ticks nor unticks them, and each holder starts smaller by the retired names it held.
// A tree before round 7 changes nothing below.
const R7 = { base: await round7Retired(BASE_TREE), change: await round7Retired(CHANGE_TREE) };
const r7 = (tree, list) => withoutRetired(list, R7[tree] || []);
// The retired names the holders of each row edited below held on the split tree: the staff_oversight template's two
// assigning names and the shared manager row's addLead; the shared operations row's addLead.
const R7_HELD = { "kozman.tax_supervisor": ["assignProjectManager", "startAssignedProject", "addLead"],
  "kozman.tax_manager": ["assignProjectManager", "startAssignedProject", "addLead"], "kozman.business_operations_executive": ["addLead"] };
const r7Len = (tree, key, n) => n - ((R7[tree] || []).length ? R7_HELD[key].length : 0);
// A tick of a retired name has nothing to tick on a round-7 tree: its place goes to a capability the row also lacks.
const R7_SWAP = { viewCrm: "viewClosings" };
const r7Swap = (tree, list) => ((R7[tree] || []).length ? list.map((k) => R7_SWAP[k] || k) : list);
const ROLES_FIXTURE = path.join(HERE, "fixtures", "settings-admin-only-live-roles-2026-09-19.json");
const PORTS = { base: { p1: 6010, p2: 6012 }, change: { p1: 6011, p2: 6013 } };
const RUN = crypto.randomBytes(4).toString("hex");
const PW = `Rsx-${crypto.randomBytes(9).toString("hex")}-Aa1!`;
const FAKE = (what) => `fake-${what}-${crypto.randomBytes(9).toString("hex")}`;
const LEDGER = ["2026-07-add-managemembers-capability", "2026-07-add-senior-role", "2026-07-declare-stage-phases",
  "2026-07-drop-dead-page-keys", "2026-07-drop-stored-clientname", "2026-07-manager-lost", "2026-07-remove-odoo-admin-role",
  "2026-07-revalidate-stage-phase-pins", "2026-07-role-rank-hierarchy", "2026-08-add-manageclientcontacts-capability",
  "2026-08-add-runfirmwidejobs-capability", "seed-project-managers-from-engagements"];
const LEGACY_ROWS = ["employee", "senior", "manager", "operations", "coo", "cfo", "hr_head", "odoo_user", "auditor", "hr", "client"];
const TICK = "editTaskDeadline";
const KOZMAN = 1, BENCHMARK = 2;

// ── the roster ──────────────────────────────────────────────────────────────────────────────────────────────
// [id, name, companyId, title, roleKey, roleTemplateKey, rosterListed, extra]
const ROSTER = [
  [1, "Administrator", null, "Administrator", "admin", "administrator", false],
  [2, "Evander Ashdown", KOZMAN, "Operations Manager - Audit & Tax", "operations", "operations_manager", true],
  [3, "Abner Rowan Thackeray", KOZMAN, "Sr. Tax Associate", "senior", "staff_senior", true],
  [4, "Mortimer Abernathy", KOZMAN, "Sr. Tax Associate", "senior", "staff_senior", true],
  // Round 2: Arden restored as the synthetic roster and the live store have him (round 1 dropped him).
  [5, "Alder Arden", KOZMAN, "Sr. Tax Associate", "senior", "staff_senior", true],
  [6, "Anselm Garrick", KOZMAN, "Sr. Tax Associate", "senior", "staff_senior", true],
  [7, "Harlan Ingram", KOZMAN, "Tax Associate", "employee", "staff_basic", true],
  [8, "Malcolm Easton", KOZMAN, "Tax Associate", "employee", "staff_basic", true],
  [9, "Acton Alcott", KOZMAN, "Tax Associate", "employee", "staff_basic", true],
  [10, "Abner Aubrey Adair", KOZMAN, "Tax Associate", "employee", "staff_basic", true],
  [11, "Abbot Ashby", KOZMAN, "Jr. Tax Associate", "employee", "staff_basic", true],
  [12, "Marlow Mercer", KOZMAN, "Jr. Tax Associate", "employee", "staff_basic", true],
  [13, "Hester Hartley", KOZMAN, "Tax Supervisor", "manager", "staff_oversight", true],
  [14, "Alder Fenwick", KOZMAN, "Tax Manager", "manager", "staff_oversight", true],
  [15, "Monique Whitlock", KOZMAN, "Business Operations Executive", "operations", "business_operations", true],
  [16, "Dormant Account", null, "Head of HR", "hr_head", "partnerships_operations", false],
  [17, "Dorrit Kestrel", KOZMAN, "Head of Partnerships & Operations", "coo", "partnerships_operations", true],
  [18, "Halden Kestrel", KOZMAN, "Managing Partner", "ceo", "company_ceo", true],
  [19, "Kester Oakes", BENCHMARK, "Sr. Accountant", "senior", "staff_senior", true],
  [20, "Malcolm Ellery", BENCHMARK, "Sr. Accountant", "senior", "staff_senior", true],
  [21, "Amory Ainsley", BENCHMARK, "Sr. Accountant", "senior", "staff_senior", true],
  [22, "Mirabel Hollins", BENCHMARK, "Accountant", "employee", "staff_basic", true],
  [23, "Marisa Merriweather", BENCHMARK, "Accountant", "employee", "staff_basic", true],
  [24, "Naylor Ebdon", BENCHMARK, "Junior Accountant", "employee", "staff_basic", true],
  // Suite extension: one probe per stored row nobody on the roster resolves through (see the header).
  [25, "Probe CFO", KOZMAN, "CFO", "cfo", "staff_oversight", false],
  [26, "Probe ERP Staff", KOZMAN, "Staff (ERP)", "odoo_user", "staff_basic", false],
  [27, "Probe Auditor", KOZMAN, "Auditor", "auditor", "staff_basic", false],
  [28, "Probe HR", KOZMAN, "HR", "hr", "staff_basic", false],
  [29, "Probe Client", KOZMAN, "Client", "client", "client", false, { clientId: 501 }],
  // Round 2 extension: an UNPOSITIONED holder of the legacy employee row after the split (row L2).
  [30, "Probe Staff", KOZMAN, "Staff (unlisted)", "employee", "staff_basic", false],
];
const NAME = new Map(ROSTER.map(([id, name]) => [id, name]));
const lbl = (id) => `#${id} ${NAME.get(id)}`;
const TAX_ASSOCIATES = [7, 8, 9, 10];
const TAX_AND_JR = [7, 8, 9, 10, 11, 12];
const SR_TAX = [3, 4, 6];            // the three measured on 2026-09-19 (the headline)
const ARDEN = 5;
const SR_TAX_NOW = [3, 4, 5, 6];
const emailFor = (id) => `acct${id}.${RUN}@rsx-editor.example.test`;
const ADMIN_EMAIL = emailFor(1);

// Who resolves through each row. Phase 1: the accounts on legacy row K whose template is K's own. Phase 2: the
// accounts whose positionKey is the row. The observed set is graded against these (the want), by name.
const P1_HOLDERS = { employee: [7, 8, 9, 10, 11, 12, 22, 23, 24, 30], senior: [3, 4, 5, 6, 19, 20, 21], manager: [13, 14],
  operations: [2], coo: [17], cfo: [25], hr_head: [16], odoo_user: [26], auditor: [27], hr: [28], client: [29] };
const P2_HOLDERS = {
  "kozman.tax_associate": [7, 8, 9, 10], "kozman.jr_tax_associate": [11, 12], "kozman.sr_tax_associate": [3, 4, 5, 6],
  "kozman.tax_supervisor": [13], "kozman.tax_manager": [14], "kozman.operations_manager_audit_and_tax": [2],
  "kozman.managing_partner": [18], "kozman.head_of_partnerships_and_operations": [17],
  "kozman.sr_executive_strategic_partnerships_and_executive_office": [], "kozman.brand_and_partnerships_executive": [],
  "kozman.business_operations_executive": [15], "benchmark.managing_partner": [], "benchmark.sr_accountant_team_leader": [],
  "benchmark.sr_accountant": [19, 20, 21], "benchmark.accountant": [22, 23], "benchmark.junior_accountant": [24],
  "benchmark.sr_executive_strategic_partnerships_and_executive_office": [], "benchmark.head_of_partnerships_and_operations": [],
  "benchmark.brand_and_partnerships_executive": [], "benchmark.business_operations_executive": [],
};
const LOCKED_POSITIONS = new Set(["kozman.managing_partner", "benchmark.managing_partner"]);

// ── the CRM keys (round 4) ──────────────────────────────────────────────────────────────────────────────────
// The suite's own table of the CRM keys each template grants, typed here and never read from the tree under test,
// so a tree that stopped granting them cannot also move the want. Every other template grants none.
const CRM_KEYS = ["crmPipeline", "crmFull", "crmStartWork", "crmSign", "crmHandover", "crmAssignPm"];
const CRM_FOUR = CRM_KEYS.slice(0, 4);
const TEMPLATE_CRM = { crm_executive: CRM_FOUR, brand_partnerships: CRM_FOUR, company_ceo: CRM_FOUR,
  partnerships_operations: CRM_KEYS, business_operations: CRM_KEYS };
const templateCrm = (templateKey) => TEMPLATE_CRM[templateKey] || [];
const crmOf = (caps) => CRM_KEYS.filter((k) => (caps || []).includes(k));
// The CRM position rows the split writes, with their templates: the dialogs CR1 opens.
const CRM_ROWS = {
  "kozman.sr_executive_strategic_partnerships_and_executive_office": "crm_executive",
  "kozman.brand_and_partnerships_executive": "brand_partnerships",
  "kozman.business_operations_executive": "business_operations",
  "kozman.head_of_partnerships_and_operations": "partnerships_operations",
  "benchmark.sr_executive_strategic_partnerships_and_executive_office": "crm_executive",
  "benchmark.brand_and_partnerships_executive": "brand_partnerships",
  "benchmark.business_operations_executive": "business_operations",
  "benchmark.head_of_partnerships_and_operations": "partnerships_operations",
};
// Who shows CRM keys before the split: every account but the Administrator whose template grants any, with the
// table's keys (this roster has no per-account overrides). The Administrator is left out: the exact Administrator
// sees every key under either rollout, so it proves nothing about the pin.
const CRM_HOLDERS_WANT = ROSTER.filter(([id, , , , , tpl]) => id !== 1 && templateCrm(tpl).length)
  .map(([id, , , , , tpl]) => `${lbl(id)}: ${templateCrm(tpl).join(" ")}`);
const crmHoldersOf = (snap) => [...snap.keys()].sort((p, q) => p - q).filter((id) => id !== 1 && crmOf(snap.get(id).caps).length)
  .map((id) => `${lbl(id)}: ${crmOf(snap.get(id).caps).join(" ")}`);

// ── predictions as data (mirrors the ROUND 2 and ROUND 4 blocks; the exit code compares against it) ─────────
const BASE_PASS = new Set(["EX", "EX2", "N1.rename.land", "N1.pages.land", "N1.reviewer.land", "R1.c", "L1.c", "L2.c", "CR0"]);
function predictedBase(id) { return BASE_PASS.has(id) ? "PASS" : "FAIL"; }
// Every row prints what it is, honestly (the round-1 checker showed which rows cannot fail, or pass for an
// unrelated reason).
function kindOf(id) {
  if (BASE_PASS.has(id)) return "no-regression";
  if (/^(P2\.|N2\.|R2\.|MC\d|H3|H4|CR[123])/.test(id)) return "split-only";
  return "";
}
function noteOf(id) {
  if (/managing_partner\.[abc]$/.test(id)) return "locked row: the PUT is refused before any write";
  if (/^P1\.operations\.[abc]$/.test(id)) return "also held by the 409 ROLE_ROW_SHARED guard (it passes with the no-op removed); P1.operations.s grades the no-op";
  if (/^P2\..*\.a$/.test(id)) return "a position row's stored list IS its effective set: no dialog can move access by saving it unchanged; this guards the server";
  if (/^P2\..*\.e$/.test(id) && P2_HOLDERS[id.slice(3, -2)]?.length === 0) return "no holder: grades only that nobody holds it";
  if (/^(H3|H3j|H4|H4b)$/.test(id)) return "counts only; the sets are graded by the row's .a and .e";
  if (/^CR1\..*\.save$/.test(id) && P2_HOLDERS[id.slice(4, -5)]?.length === 0) return "no holder: grades the unchanged Save and the stored row";
  return "";
}

// ── helpers ─────────────────────────────────────────────────────────────────────────────────────────────────
const norm = (s) => s.replace(/\r\n/g, "\n");
const readSrc = (tree, rel) => norm(fs.readFileSync(path.join(tree, rel), "utf8"));
const countOf = (src, needle) => src.split(needle).length - 1;
function sliceOnce(src, start, end, label) {
  const n = countOf(src, start);
  if (n !== 1) throw new Error(`${label}: start anchor matched ${n} time(s), want exactly 1`);
  const i = src.indexOf(start);
  const j = src.indexOf(end, i + start.length);
  if (j < 0) throw new Error(`${label}: end anchor not found`);
  return src.slice(i, j + end.length);
}
function exactlyOnce(src, needle, label) {
  const n = countOf(src, needle);
  if (n !== 1) throw new Error(`${label}: matched ${n} time(s), want exactly 1`);
  return needle;
}
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sortedIds = (xs) => [...xs].map(Number).sort((a, b) => a - b);
const sameSet = (x, y) => JSON.stringify([...x].sort()) === JSON.stringify([...y].sort());
const delta = (have, shown) => { const plus = shown.filter((k) => !have.includes(k)); const minus = have.filter((k) => !shown.includes(k));
  return `${plus.length ? ` +${plus.join(" +")}` : ""}${minus.length ? ` -${minus.join(" -")}` : ""}`; };

const results = { base: [], change: [] };
function check(tree, id, label, want, got, detail = "") {
  const pass = JSON.stringify(want) === JSON.stringify(got);
  const kind = kindOf(id); const note = noteOf(id);
  results[tree].push({ id, label, kind, note, want, got, pass, detail });
  console.log(`  ${pass ? "PASS" : "FAIL"} [${tree}] ${id}${kind ? ` [${kind}]` : ""} ${label}`);
  if (note) console.log(`       (${note})`);
  console.log(`       want ${JSON.stringify(want)}`);
  console.log(`       got  ${JSON.stringify(got)}`);
  if (detail) console.log(`       ${detail}`);
}
// A unit = one fresh store + its server(s) + the rows graded on them. This machine's dynamic TCP range starts at
// 1024 (netsh int ipv4 show dynamicport tcp), so ANOTHER process can hold one of our ports for a moment; boot()
// then refuses (nothing answers before boot / this run's credential signs in / /me names this run's
// Administrator). Such a refusal is retried from a NEW store, the failed attempt's rows are discarded, and every
// retry is printed and counted in the summary. Ownership is proven on every attempt; nothing else is retried.
const retries = [];
const RETRYABLE = /already answers before boot|is not ours|did not come up/;
async function unit(tree, label, fn) {
  for (let attempt = 1; ; attempt += 1) {
    const mark = results[tree].length;
    try { return await fn(); }
    catch (err) {
      const first = String(err?.message || err).split("\n")[0];
      if (!RETRYABLE.test(first) || attempt >= 4) throw err;
      results[tree].length = mark;
      retries.push(`[${tree}] ${label} attempt ${attempt}: ${first}`);
      console.log(`  RETRY [${tree}] ${label} (attempt ${attempt} discarded, its rows dropped): ${first}`);
      await sleep(5000 * attempt);
    }
  }
}

// ── the browser's code, extracted from THIS tree ────────────────────────────────────────────────────────────
function extractUi(tree) {
  const sv = readSrc(tree, "src/components/views/SettingsView.jsx");
  const app = readSrc(tree, "src/App.jsx");
  const init = sliceOnce(sv, 'setRoleModal({ mode: "edit",', 'error: "" })', "edit-dialog initialiser");
  const initObj = init.replace(/^setRoleModal\(/, "").replace(/\)$/, "");
  let effectiveSrc = "";
  if (/\beffective\b/.test(initObj)) {
    effectiveSrc = sliceOnce(sv, "const effective = ", ";\n", "effective set");
    // It must be defined in the SAME row callback as the Edit button: after the roles list opens, before the init.
    const listAt = sv.indexOf('<div className="roles-list">');
    const effAt = sv.indexOf(effectiveSrc); const initAt = sv.indexOf(init);
    if (!(listAt >= 0 && listAt < effAt && effAt < initAt)) throw new Error("effective is not defined in the roles-list row callback");
  }
  const modalFromRow = new Function("r", `${effectiveSrc}\nreturn (${initObj});`);
  // The capability checkbox updater (two identical copies: sectioned privileges and unscoped ones).
  const tickStart = "setRoleModal((x) => { const cur = new Set(x.actions || []);";
  const tickEnd = "return { ...x, actions: [...cur] }; })";
  const tickCount = countOf(sv, tickStart);
  const copies = [];
  for (let at = sv.indexOf(tickStart); at >= 0; at = sv.indexOf(tickStart, at + 1)) copies.push(sv.slice(at, sv.indexOf(tickEnd, at) + tickEnd.length));
  if (tickCount < 1 || new Set(copies).size !== 1) throw new Error(`capability checkbox updater: ${tickCount} copies, ${new Set(copies).size} distinct`);
  const tickArrow = copies[0].replace(/^setRoleModal\(/, "").replace(/\)$/, "");
  const toggleCap = (m, action, checked) => new Function("e", "c", `return (${tickArrow});`)({ target: { checked } }, { action })(m);
  const tick = (m, action) => toggleCap(m, action, true);
  const payloadSrc = sliceOnce(app, "const payload = { label: m.label,", "actorName: currentUser.name };", "payload builder");
  const urlSrc = sliceOnce(app, 'const url = m.mode === "edit"', '"/integrations/odoo/roles";', "url");
  const fetchSrc = sliceOnce(app, 'fetch(url, { method: m.mode === "edit" ? "PUT" : "POST"', "body: JSON.stringify(payload) })", "save fetch");
  // saveRoleModal, in order: label guard, payload, url, fetch. The fetch is captured, then replayed over HTTP.
  const request = new Function("m", "currentUser", "fetch", `${payloadSrc}\n${urlSrc}\nreturn ${fetchSrc};`);
  const saveRequest = (m, currentUser) => {
    if (!String(m.label || "").trim()) throw new Error("the dialog would refuse: no label");
    let captured = null;
    request(m, currentUser, (url, init) => { captured = { url, init }; return null; });
    return captured;
  };
  // ROUND 2 (EX2): the other three field updaters of the dialog, and the Edit button's lock guard. Captured
  // separately so EX keeps grading exactly what it graded in round 1.
  let extras = null; let extrasError = null;
  try {
    const arrowOf = (src) => src.replace(/^setRoleModal\(/, "").replace(/\)$/, "");
    const labelArrow = arrowOf(exactlyOnce(sv, "setRoleModal((x) => ({ ...x, label: e.target.value }))", "position-name updater"));
    const reviewerArrow = arrowOf(exactlyOnce(sv, "setRoleModal((x) => ({ ...x, reviewer: e.target.checked }))", "reviewer updater"));
    const pageArrow = arrowOf(sliceOnce(sv, "setRoleModal((x) => { const cur = new Set(x.allowedPages || []);", "return { ...x, allowedPages: [...cur] }; })", "page checkbox updater"));
    const guard = exactlyOnce(sv, '{!r.locked && <button type="button" className="link-btn" onClick={() => setRoleModal({ mode: "edit",', "Edit button lock guard");
    extras = {
      rename: (m, value) => new Function("e", `return (${labelArrow});`)({ target: { value } })(m),
      reviewer: (m, checked) => new Function("e", `return (${reviewerArrow});`)({ target: { checked } })(m),
      page: (m, page, checked) => new Function("e", "n", `return (${pageArrow});`)({ target: { checked } }, { page })(m),
      untick: (m, action) => toggleCap(m, action, false),
      fragments: { labelArrow, reviewerArrow, pageArrow, guard },
    };
  } catch (err) { extrasError = err.message; }
  return { modalFromRow, tick, saveRequest, extras, extrasError, fragments: { init, effectiveSrc, tickArrow, payloadSrc, urlSrc, fetchSrc } };
}

// ── store + server ──────────────────────────────────────────────────────────────────────────────────────────
const tempDirs = [];
function seedStore() {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "rsx-editor-"));
  tempDirs.push(scratch);
  const data = path.join(scratch, "data"); const sessions = path.join(scratch, "sessions");
  fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(sessions, { recursive: true });
  const salt = crypto.randomBytes(16).toString("hex");
  const passwordHash = `${salt}:${crypto.scryptSync(PW, salt, 64).toString("hex")}`;
  const now = new Date().toISOString();
  const accounts = ROSTER.map(([id, name, companyId, title, roleKey, roleTemplateKey, rosterListed, extra = {}]) => ({
    id, name, email: emailFor(id), role: title, position: title, roleKey, roleTemplateKey, companyId,
    allowedPages: null, clientId: null, capabilities: [], capabilityOverrides: { allow: [], deny: [] },
    status: "active", passwordHash, createdAt: now, invitedBy: "rsx", rosterListed, ...extra,
  }));
  fs.writeFileSync(path.join(data, "accounts.json"), JSON.stringify(accounts, null, 1));
  fs.writeFileSync(path.join(data, "account-sequence.json"), JSON.stringify({ highWater: Math.max(...ROSTER.map(([id]) => id)) }));
  fs.copyFileSync(ROLES_FIXTURE, path.join(data, "roles.json"));
  fs.writeFileSync(path.join(data, "role-migrations.json"), JSON.stringify(LEDGER, null, 1));
  return { scratch, data, sessions };
}

async function boot(tree, port, store, extraEnv = {}) {
  const origin = `http://127.0.0.1:${port}`;
  // Nothing may be answering our port before we start: a server we did not start would be graded otherwise.
  try { await fetch(`${origin}/integrations/odoo/me`, { signal: AbortSignal.timeout(1500) }); throw new Error(`port ${port} already answers before boot: not ours`); }
  catch (err) { if (/not ours/.test(err.message)) throw err; }
  const env = { ...process.env, DATA_DIR: store.data, SESSION_DIR: store.sessions, API_PORT: String(port), NODE_ENV: "development",
    TMPDIR: store.scratch, TMP: store.scratch, TEMP: store.scratch, ODOO_URL: loopbackOdooUrl("http://127.0.0.1:9/x"), ODOO_DB: "rsxdb",
    ODOO_USERNAME: FAKE("user"), ODOO_PASSWORD: FAKE("pw"), ODOO_API_KEY: FAKE("key"), APP_BASE_URL: "https://rsx-editor.example.test",
    ADMIN_EMAIL: "", ADMIN_PASSWORD: "", AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111",
    AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222", AZURE_CLIENT_SECRET: FAKE("azure"), AZURE_REDIRECT_URI: `${origin}/auth/callback`,
    UID1723_KOZMAN_COMPANY_ID: String(KOZMAN), UID1723_BENCHMARK_COMPANY_ID: String(BENCHMARK), ...rosterEnv(store.data), ROLE_SPLIT_APPLY: "",
    // Never a tree's .env: both trees read DOTENV_CONFIG_PATH || ".env" (cwd = the tree). Point it at a file that
    // does not exist in our own scratch dir, so a .env appearing in a tree later still cannot reach this server.
    DOTENV_CONFIG_PATH: path.join(store.scratch, "no-such.env"), ...extraEnv,
    // Round 4: the CRM released to everyone, so GET /accounts shows the six CRM keys the server otherwise hides
    // from all but the Administrator. Set here, after the shell's environment, so the shell can never decide it.
    CRM_ROLLOUT: "all" };
  const srv = spawn(process.execPath, ["server/index.js"], { cwd: tree, env, stdio: ["ignore", "pipe", "pipe"] });
  let logs = ""; let exited = false;
  srv.stdout.on("data", (d) => (logs += d)); srv.stderr.on("data", (d) => (logs += d));
  srv.on("exit", () => { exited = true; });
  let up = false;
  for (let i = 0; i < 240 && !up && !exited; i += 1) {
    try { const r = await fetch(`${origin}/integrations/odoo/me`); up = r.status === 401 || r.ok; } catch {}
    if (!up) await sleep(250);
  }
  const stop = async () => {
    if (!exited) { try { srv.kill(); } catch {} }
    for (let i = 0; i < 40 && !exited; i += 1) await sleep(100);
  };
  if (!up || /EADDRINUSE/.test(logs)) { await stop(); throw new Error(`server on :${port} did not come up (${/EADDRINUSE/.test(logs) ? "EADDRINUSE" : "no answer"})\n${logs.slice(-2000)}`); }
  // PROVE IT IS OURS: this run's random credential signs in, and /me names this run's Administrator.
  const r = await fetch(`${origin}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: ADMIN_EMAIL, password: PW }) });
  const cookie = (r.headers.get("set-cookie") || "").split(";")[0];
  const me = await (await fetch(`${origin}/integrations/odoo/me`, { headers: { Cookie: cookie } })).json().catch(() => ({}));
  if (r.status !== 200 || me?.account?.email !== ADMIN_EMAIL || me?.account?.roleKey !== "admin") {
    await stop(); throw new Error(`the server on :${port} is not ours (sign-in ${r.status}, /me ${me?.account?.email})`);
  }
  // The pin must have taken on THIS server: it prints its rollout once at boot. Not retried: a server that did not
  // release the CRM would make every access row here blind to the CRM keys.
  for (let i = 0; i < 30 && !/\[crm\] rollout=/.test(logs); i += 1) await sleep(100);
  if (!/\[crm\] rollout=all\b/.test(logs)) {
    await stop(); throw new Error(`the server on :${port} did not print "[crm] rollout=all": the CRM_ROLLOUT pin did not take (${(logs.match(/\[crm\] rollout=\S+/) || ["no rollout line"])[0]})`);
  }
  return { origin, cookie, me: me.account, logs: () => logs, stop };
}
const splitLines = (logs) => logs.split(/\r?\n/).filter((l) => l.startsWith("[role-split]"));

async function getJson(srv, url) {
  const r = await fetch(`${srv.origin}${url}`, { headers: { Cookie: srv.cookie } });
  const j = await r.json().catch(() => null);
  return { status: r.status, json: j };
}
async function accountsSnapshot(srv) {
  const { status, json } = await getJson(srv, "/integrations/odoo/accounts");
  if (status !== 200 || !Array.isArray(json?.accounts) || json.scoped) throw new Error(`GET /accounts as the Administrator: ${status}`);
  const map = new Map(json.accounts.map((a) => [Number(a.id), { name: a.name, caps: [...(a.resolvedCapabilities || [])].sort(), status: a.status,
    positionKey: a.positionKey ?? null, roleKey: a.roleKey ?? null, roleTemplateKey: a.roleTemplateKey ?? null }]));
  // Every roster account, by name, or the snapshot cannot say "every account".
  const missing = ROSTER.filter(([id, name]) => map.get(id)?.name !== name).map(([id, name]) => `#${id} ${name}`);
  if (missing.length || map.size !== ROSTER.length) throw new Error(`GET /accounts does not list the roster exactly: missing ${missing.join(", ") || "-"}; ${map.size} rows`);
  return map;
}
function accountDiff(before, after) {
  const out = [];
  for (const id of [...before.keys()].sort((p, q) => p - q)) {
    const b = before.get(id); const a = after.get(id);
    if (!a) { out.push(`#${id} ${b.name}: missing after`); continue; }
    const lost = b.caps.filter((k) => !a.caps.includes(k)); const gained = a.caps.filter((k) => !b.caps.includes(k));
    if (lost.length || gained.length) out.push(`#${id} ${b.name}: ${b.caps.length} -> ${a.caps.length}${gained.length ? ` +${gained.join(" +")}` : ""}${lost.length ? ` -${lost.join(" -")}` : ""}`);
  }
  return out;
}
const counts = (before, after, ids) => Object.fromEntries(ids.map((id) => [lbl(id), `${before.get(id)?.caps.length} -> ${after.get(id)?.caps.length}`]));

// One save exactly as the browser makes it, bracketed by disk and server snapshots. `edit` is what the operator
// does in the dialog between Edit and Save (null: nothing).
async function measuredSave(srv, store, key, { ui, edit = null }) {
  const rolesPage = await getJson(srv, "/integrations/odoo/roles");
  const row = Array.isArray(rolesPage.json?.roles) ? rolesPage.json.roles.find((r) => r.key === key) : null;
  if (!row) return { present: false };
  const rolesFile = path.join(store.data, "roles.json"); const auditFile = path.join(store.data, "audit-log.json");
  const before = await accountsSnapshot(srv);
  const rolesBytesBefore = fs.readFileSync(rolesFile); const rowsBefore = JSON.parse(rolesBytesBefore.toString("utf8"));
  const auditBefore = readJson(auditFile, []);
  let m = ui.modalFromRow(row);                                   // Edit clicked
  if (edit) m = edit(m);                                          // what the operator changes in the dialog
  const req = ui.saveRequest(m, { name: srv.me.name });           // Save clicked
  const r = await fetch(`${srv.origin}${req.url}`, { method: req.init.method, headers: { ...req.init.headers, Cookie: srv.cookie }, body: req.init.body });
  const resp = await r.json().catch(() => null);
  const auditAfter = readJson(auditFile, []);
  const rolesBytesAfter = fs.readFileSync(rolesFile); const rowsAfter = JSON.parse(rolesBytesAfter.toString("utf8"));
  const after = await accountsSnapshot(srv);
  const beforeIds = new Set(auditBefore.map((e) => e.id));
  const newAudit = auditAfter.filter((e) => !beforeIds.has(e.id));
  const rowB = rowsBefore.find((x) => x.key === key); const rowA = rowsAfter.find((x) => x.key === key);
  const fields = [...new Set([...Object.keys(rowB || {}), ...Object.keys(rowA || {})])].sort();
  const rowChanged = fields.filter((f) => JSON.stringify(rowB?.[f]) !== JSON.stringify(rowA?.[f]));
  const otherRowsChanged = [...new Set([...rowsBefore, ...rowsAfter].map((x) => x.key))].filter((k) => k !== key
    && JSON.stringify(rowsBefore.find((x) => x.key === k)) !== JSON.stringify(rowsAfter.find((x) => x.key === k)));
  return { present: true, row, modal: m, request: req, status: r.status, resp, before, after, diff: accountDiff(before, after),
    fileIdentical: sha(rolesBytesBefore) === sha(rolesBytesAfter), rowB, rowA, rowChanged, otherRowsChanged, newAudit };
}

// P1.K.e / P2.P.e — the set the row reports and the set the dialog opens on, against what its holders HOLD.
function gradeEffective(tree, id, key, res, observedIds, wantIds, ui, othersNote = "") {
  // Raw with raw: effectiveActions is never filtered, and with CRM_ROLLOUT=all pinned neither is GET /accounts.
  const label = `"${key}": the set GET /roles reports (effectiveActions)${res.present && res.row.locked ? "" : " and the set the dialog opens on"} equal every holder's resolved set (raw: CRM_ROLLOUT=all)`;
  const want = { present: true, holders: wantIds.map(lbl), mismatches: [] };
  if (!res.present) { check(tree, id, label, want, { present: false }); return; }
  const eff = Array.isArray(res.row.effectiveActions) ? [...res.row.effectiveActions].sort() : null;
  const dialog = [...ui.modalFromRow(res.row).actions].sort();
  const mismatches = [];
  for (const hid of observedIds) {
    const caps = res.before.get(hid).caps;
    if (!eff) mismatches.push(`${lbl(hid)}: holds ${caps.length}; GET /roles reports no effectiveActions`);
    else if (!sameSet(eff, caps)) mismatches.push(`${lbl(hid)}: holds ${caps.length}, effectiveActions ${eff.length}${delta(caps, eff)}`);
    // A locked row has no Edit button (the guard EX2 extracts), so its dialog is never opened.
    if (!res.row.locked && !sameSet(dialog, caps)) mismatches.push(`${lbl(hid)}: holds ${caps.length}, the dialog opens on ${dialog.length}${delta(caps, dialog)}`);
  }
  check(tree, id, label, want, { present: true, holders: observedIds.map(lbl), mismatches },
    `row reports ${eff ? eff.length : "no effectiveActions"}; dialog opens on ${dialog.length}${res.row.locked ? " (locked: never opened)" : ""}${othersNote ? `; ${othersNote}` : ""}`);
}

function gradeUnchanged(tree, prefix, key, res, { locked = false } = {}) {
  const sent = res.present ? JSON.parse(res.request.init.body).actions.length : 0;
  const detail = res.present ? `PUT ${res.status}${res.resp?.unchanged ? " unchanged:true" : ""}${res.resp?.error ? ` "${res.resp.error}"` : ""}; dialog sent ${sent} actions` : "";
  if (locked) {
    check(tree, `${prefix}.${key}.s`, `"${key}" is locked (GET) and a PUT of it, shaped as the dialog's (the UI offers no Edit), is refused 403`,
      { present: true, locked: true, status: 403 }, res.present ? { present: true, locked: res.row.locked === true, status: res.status } : { present: false }, detail);
  } else {
    check(tree, `${prefix}.${key}.s`, `unchanged Save of "${key}": the PUT answers 200 with unchanged:true`,
      { present: true, status: 200, unchanged: true }, res.present ? { present: true, status: res.status, unchanged: res.resp?.unchanged === true } : { present: false }, detail);
  }
  const verb = locked ? "refused PUT of" : "unchanged Save of";
  check(tree, `${prefix}.${key}.a`, `${verb} "${key}": every account's resolved set identical, by name`,
    { present: true, changed: [] }, res.present ? { present: true, changed: res.diff } : { present: false }, detail);
  check(tree, `${prefix}.${key}.b`, `${verb} "${key}": roles.json byte-identical, the row unstamped and unchanged`,
    { present: true, fileIdentical: true, rowFieldsChanged: [], otherRowsChanged: [] },
    res.present ? { present: true, fileIdentical: res.fileIdentical, rowFieldsChanged: res.rowChanged.map((f) => `${f}: ${JSON.stringify(res.rowB?.[f] ?? null)} -> ${JSON.stringify(res.rowA?.[f] ?? null)}`), otherRowsChanged: res.otherRowsChanged } : { present: false });
  check(tree, `${prefix}.${key}.c`, `${verb} "${key}": no new audit entry`,
    { present: true, newAuditEntries: [] }, res.present ? { present: true, newAuditEntries: res.newAudit.map((e) => `${e.category}: ${e.message}`) } : { present: false });
}

// The audit entry of a real save, against the ACCESS it recorded: effective.from/to must each equal what every
// holder resolves to before/after (GET /accounts), and the accountIds must be exactly the holders.
function auditFacts(res, holderIds) {
  if (!res.present) return { present: false };
  const f = res.newAudit?.[0]?.facts || {};
  const from = Array.isArray(f.effective?.from) ? [...f.effective.from].sort() : null;
  const to = Array.isArray(f.effective?.to) ? [...f.effective.to].sort() : null;
  const fromOk = from !== null && holderIds.length > 0 && holderIds.every((id) => sameSet(res.before.get(id).caps, from));
  const toOk = to !== null && holderIds.length > 0 && holderIds.every((id) => sameSet(res.after.get(id).caps, to));
  return { present: true, entries: res.newAudit?.length ?? 0, added: f.effective?.added ?? null, removed: f.effective?.removed ?? null,
    accountIds: Array.isArray(f.accountIds) ? sortedIds(f.accountIds) : null,
    from: from === null ? null : `${from.length} ${fromOk ? "=" : "!="} every holder's set before`,
    to: to === null ? null : `${to.length} ${toOk ? "=" : "!="} every holder's set after` };
}
const auditWant = ({ added, removed, holderIds, fromLen, toLen }) => ({ present: true, entries: 1, added, removed, accountIds: holderIds,
  from: `${fromLen} = every holder's set before`, to: `${toLen} = every holder's set after` });

// A save that must LAND and move nobody's access (rename-only, page-only, reviewer-only).
function gradeNoAccessSave(tree, id, key, res, { field, want, holderIds, setLen, what }) {
  const shown = (v) => (Array.isArray(v) ? [...v].sort() : v ?? null);
  check(tree, `${id}.land`, `${what} of "${key}" lands: 200, not "unchanged", roles.json holds the new ${field}, no other row changed`,
    { present: true, status: 200, unchanged: false, [field]: shown(want), otherRowsChanged: [] },
    res.present ? { present: true, status: res.status, unchanged: res.resp?.unchanged === true, [field]: shown(res.rowA?.[field]), otherRowsChanged: res.otherRowsChanged } : { present: false },
    res.present ? `PUT ${res.status}${res.resp?.error ? ` "${res.resp.error}"` : ""}; row fields changed: ${res.rowChanged.join(", ") || "none"}` : "");
  check(tree, `${id}.access`, `${what} of "${key}": nobody's resolved set moves, by name`,
    { present: true, changed: [] }, res.present ? { present: true, changed: res.diff } : { present: false });
  check(tree, `${id}.audit`, `${what} of "${key}": one audit entry, effective from = to = the holders' set, nothing added or removed, accountIds = the holders`,
    auditWant({ added: [], removed: [], holderIds, fromLen: setLen, toLen: setLen }), auditFacts(res, holderIds),
    res.newAudit?.[0] ? `audit: ${res.newAudit[0].message}` : "");
}

// ── PHASE 1 ─────────────────────────────────────────────────────────────────────────────────────────────────
async function phase1(tree, treeDir, ui, legacyTemplate) {
  console.log(`\n=== [${tree}] PHASE 1: an unchanged Save of every non-locked stored row (fresh store + server each) ===`);
  for (const key of LEGACY_ROWS) await unit(tree, `P1.${key}`, async () => {
    const store = seedStore();
    const srv = await boot(treeDir, PORTS[tree].p1, store);
    try {
      const res = await measuredSave(srv, store, key, { ui });
      if (res.present) {
        const on = [...res.before].filter(([, a]) => !a.positionKey && a.roleKey === key);
        const observed = on.filter(([, a]) => a.roleTemplateKey === legacyTemplate[key]).map(([id]) => id).sort((p, q) => p - q);
        const others = on.filter(([, a]) => a.roleTemplateKey !== legacyTemplate[key]).map(([id, a]) => `${lbl(id)} (${a.roleTemplateKey}) is on the row and holds ${a.caps.length}`);
        gradeEffective(tree, `P1.${key}.e`, key, res, observed, P1_HOLDERS[key], ui, others.join("; "));
      } else gradeEffective(tree, `P1.${key}.e`, key, res, [], P1_HOLDERS[key], ui);
      gradeUnchanged(tree, "P1", key, res);
      if (key === "employee") {
        // CR0 (round 4): the pin took. Graded on the snapshot taken BEFORE the save, so no save can move it.
        check(tree, "CR0", "the CRM_ROLLOUT=all pin took: the accounts other than the Administrator that show CRM keys, with the keys, are the table applied to their templates",
          { present: true, holders: CRM_HOLDERS_WANT }, res.present ? { present: true, holders: crmHoldersOf(res.before) } : { present: false },
          res.present ? `the Administrator shows ${crmOf(res.before.get(1)?.caps).length} CRM keys` : "");
        check(tree, "H1", "HEADLINE: the 6 Kozman Tax/Jr. Tax Associates keep 5 after an unchanged Save of their row",
          Object.fromEntries(TAX_AND_JR.map((id) => [lbl(id), "5 -> 5"])), res.present ? counts(res.before, res.after, TAX_AND_JR) : { present: false });
      }
      if (key === "senior") {
        check(tree, "H2", "HEADLINE: the 3 Kozman Sr. Tax Associates measured on 2026-09-19 keep 11 after an unchanged Save of their row",
          Object.fromEntries(SR_TAX.map((id) => [lbl(id), "11 -> 11"])), res.present ? counts(res.before, res.after, SR_TAX) : { present: false });
        check(tree, "H2b", "Alder Arden (#5, the fourth Sr. Tax Associate today) keeps 11 after an unchanged Save of the senior row",
          { [lbl(ARDEN)]: "11 -> 11" }, res.present ? counts(res.before, res.after, [ARDEN]) : { present: false });
      }
    } finally { await srv.stop(); }
  });
}

// ── PHASE 1b: real saves on a fresh UNSPLIT store ───────────────────────────────────────────────────────────
async function phase1Real(tree, treeDir, ui) {
  console.log(`\n=== [${tree}] PHASE 1b: real saves on the unsplit store (fresh store + server each) ===`);
  const ex = ui.extras;
  if (!ex) throw new Error(`[${tree}] the dialog's field updaters were not extracted: ${ui.extrasError}`);
  await unit(tree, "X1", async () => {
    const store = seedStore();
    const srv = await boot(treeDir, PORTS[tree].p1, store);
    try {
      const res = await measuredSave(srv, store, "operations", { ui, edit: (m) => ex.rename(m, "Operations (renamed)") });
      const err = String(res.resp?.error || "");
      check(tree, "X1", `a real Save (rename only) of the shared "operations" row is refused 409 ROLE_ROW_SHARED naming #15, and nothing moves`,
        { present: true, status: 409, code: "ROLE_ROW_SHARED", namesAccounts: ["#15"], changed: [], fileIdentical: true, newAuditEntries: 0 },
        res.present ? { present: true, status: res.status, code: res.resp?.code ?? null, namesAccounts: err.match(/#\d+/g) || [], changed: res.diff,
          fileIdentical: res.fileIdentical, newAuditEntries: res.newAudit.length } : { present: false },
        res.present ? `PUT ${res.status}${err ? ` "${err}"` : ""}` : "");
    } finally { await srv.stop(); }
  });
  const saves = [
    ["rename", "a rename-only Save", (m) => ex.rename(m, "Employee (renamed)"), "label", "Employee (renamed)"],
    ["pages", "a page-only Save (Support on)", (m) => ex.page(m, "support", true), "allowedPages", ["dashboard", "projects", "org", "support"]],
    ["reviewer", "a reviewer-only Save (on)", (m) => ex.reviewer(m, true), "reviewer", true],
  ];
  for (const [kind, what, edit, field, want] of saves) await unit(tree, `N1.${kind}`, async () => {
    const store = seedStore();
    const srv = await boot(treeDir, PORTS[tree].p1, store);
    try {
      const res = await measuredSave(srv, store, "employee", { ui, edit });
      gradeNoAccessSave(tree, `N1.${kind}`, "employee", res, { field, want, holderIds: P1_HOLDERS.employee, setLen: 5, what });
    } finally { await srv.stop(); }
  });
}

// ── PHASE 2 ─────────────────────────────────────────────────────────────────────────────────────────────────
async function phase2(tree, treeDir, ui, positionKeys) {
  console.log(`\n=== [${tree}] PHASE 2: after the split — every position row, then real saves ===`);
  const ex = ui.extras;
  if (!ex) throw new Error(`[${tree}] the dialog's field updaters were not extracted: ${ui.extrasError}`);
  const store = seedStore();
  let srv = await boot(treeDir, PORTS[tree].p2, store);
  const planLines = splitLines(srv.logs()).join(" ");
  // Round 4: every account's resolved set on the plan boot, BEFORE the split (CR3 and CR1 compare with it).
  let boot1Snap;
  try { boot1Snap = await accountsSnapshot(srv); } finally { await srv.stop(); }
  const planHash = planLines.match(/NOT APPLIED: plan ([0-9a-f]{64})/)?.[1] || null;
  check(tree, "P2.PLAN", "boot 1 (no ROLE_SPLIT_APPLY) prints NOT APPLIED with a plan hash and no refusal",
    { notApplied: true, planHash: true, refused: false },
    { notApplied: /NOT APPLIED/.test(planLines), planHash: Boolean(planHash), refused: /REFUSED/.test(planLines) }, planLines || "no [role-split] line");
  srv = await boot(treeDir, PORTS[tree].p2, store, { ROLE_SPLIT_APPLY: planHash || "" });
  try {
    const applyLines = splitLines(srv.logs()).join(" ");
    const diskRoles = readJson(path.join(store.data, "roles.json"), []);
    const diskAccounts = readJson(path.join(store.data, "accounts.json"), []);
    const positionRows = diskRoles.filter((r) => r?.positionOf && typeof r.positionOf === "object").map((r) => r.key).sort();
    check(tree, "P2.APPLY", "boot 2 (ROLE_SPLIT_APPLY=<hash>) applies: the 20 position rows are on disk and #7 holds kozman.tax_associate",
      { applied: true, positionRows: [...positionKeys].sort(), harlanPosition: "kozman.tax_associate" },
      { applied: /\] APPLIED:/.test(applyLines), positionRows, harlanPosition: diskAccounts.find((a) => a.id === 7)?.positionKey ?? null },
      applyLines || "no [role-split] line");
    // CR3 (round 4): the split carries every account's access, the CRM keys the server hides until rollout
    // included. Read before any save, against the plan boot's snapshot; the boot-1 CRM holders are named.
    const afterSplit = await accountsSnapshot(srv);
    check(tree, "CR3", "after the split, before any save: 20 position rows, every account resolves exactly as on the plan boot (raw), and the CRM holders then are named",
      { positionRows: 20, changed: [], crmHoldersAtBoot1: CRM_HOLDERS_WANT },
      { positionRows: positionRows.length, changed: accountDiff(boot1Snap, afterSplit), crmHoldersAtBoot1: crmHoldersOf(boot1Snap) });
    for (const key of positionKeys) {
      const locked = LOCKED_POSITIONS.has(key);
      const res = await measuredSave(srv, store, key, { ui });
      const observed = res.present ? [...res.before].filter(([, a]) => a.positionKey === key).map(([id]) => id).sort((p, q) => p - q) : [];
      gradeEffective(tree, `P2.${key}.e`, key, res, observed, P2_HOLDERS[key], ui);
      gradeUnchanged(tree, "P2", key, res, { locked });
      if (CRM_ROWS[key]) gradeCrmRow(tree, key, res, boot1Snap, ui);
      if (key === "kozman.tax_associate" || key === "kozman.jr_tax_associate") {
        const ids = key === "kozman.tax_associate" ? TAX_ASSOCIATES : [11, 12];
        check(tree, key === "kozman.tax_associate" ? "H3" : "H3j", `HEADLINE after the split: unchanged Save of ${key} leaves its holders at 5`,
          Object.fromEntries(ids.map((id) => [lbl(id), "5 -> 5"])), res.present ? counts(res.before, res.after, ids) : { present: false });
      }
      if (key === "kozman.sr_tax_associate") {
        check(tree, "H4", "HEADLINE after the split: unchanged Save of kozman.sr_tax_associate leaves the 3 measured Sr. Tax Associates at 11",
          Object.fromEntries(SR_TAX.map((id) => [lbl(id), "11 -> 11"])), res.present ? counts(res.before, res.after, SR_TAX) : { present: false });
        check(tree, "H4b", "after the split: unchanged Save of kozman.sr_tax_associate leaves Alder Arden (#5) at 11",
          { [lbl(ARDEN)]: "11 -> 11" }, res.present ? counts(res.before, res.after, [ARDEN]) : { present: false });
      }
    }
    // N2 — saves that must land and move nobody, on position rows.
    for (const [kind, key, what, edit, field, want, setLen] of [
      ["rename", "kozman.jr_tax_associate", "a rename-only Save", (m) => ex.rename(m, "Jr. Tax Associate (Kozman, renamed)"), "label", "Jr. Tax Associate (Kozman, renamed)", 5],
      ["pages", "benchmark.accountant", "a page-only Save (Support on)", (m) => ex.page(m, "support", true), "allowedPages", ["dashboard", "projects", "org", "support"], 5],
      ["reviewer", "kozman.tax_supervisor", "a reviewer-only Save (off)", (m) => ex.reviewer(m, false), "reviewer", false, r7Len(tree, "kozman.tax_supervisor", 21)],
    ]) {
      const res = await measuredSave(srv, store, key, { ui, edit });
      gradeNoAccessSave(tree, `N2.${kind}`, key, res, { field, want, holderIds: P2_HOLDERS[key], setLen, what });
    }
    // R2 — a REMOVAL on a position row: only its holders lose it.
    {
      const key = "kozman.sr_tax_associate";
      const res = await measuredSave(srv, store, key, { ui, edit: (m) => ex.untick(m, TICK) });
      check(tree, "R2.a", `removal: untick ${TICK} on "${key}" — ONLY its 4 holders lose it; nobody else changes`,
        SR_TAX_NOW.map((id) => `${lbl(id)}: 11 -> 10 -${TICK}`), res.present ? res.diff : ["row absent"], res.present ? `PUT ${res.status}` : "");
      check(tree, "R2.b", "removal: one audit entry — removed exactly it, added nothing, from/to = the holders' sets, accountIds = the holders",
        auditWant({ added: [], removed: [TICK], holderIds: SR_TAX_NOW, fromLen: 11, toLen: 10 }), auditFacts(res, SR_TAX_NOW),
        res.newAudit?.[0] ? `audit: ${res.newAudit[0].message}` : "");
      const sB = Array.isArray(res.rowB?.actions) ? res.rowB.actions : []; const sA = Array.isArray(res.rowA?.actions) ? res.rowA.actions : [];
      check(tree, "R2.c", "removal LANDS: roles.json changes only the target row; its stored list loses exactly the unticked capability",
        { fileChanged: true, otherRowsChanged: [], storedGained: [], storedLost: [TICK] },
        { fileChanged: res.present ? !res.fileIdentical : false, otherRowsChanged: res.otherRowsChanged ?? null,
          storedGained: sA.filter((k) => !sB.includes(k)), storedLost: sB.filter((k) => !sA.includes(k)) });
    }
    // R1 — the one REAL edit of round 1, on the row Harlan Ingram (#7, Kozman Tax Associate) resolves through ON THIS TREE.
    const harlan = readJson(path.join(store.data, "accounts.json"), []).find((a) => a.id === 7);
    const rowsNow = readJson(path.join(store.data, "roles.json"), []);
    const target = typeof harlan?.positionKey === "string" && harlan.positionKey
      ? harlan.positionKey
      : rowsNow.find((r) => r.key === harlan.roleKey || r.key === harlan.roleTemplateKey)?.key;
    console.log(`  R1 target on ${tree}: "${target}" (the row #7 Harlan Ingram resolves through); ticking ${TICK}`);
    const res = await measuredSave(srv, store, target, { ui, edit: (m) => ui.tick(m, TICK) });
    const want = Object.fromEntries(TAX_ASSOCIATES.map((id) => [id, `${lbl(id)}: 5 -> 6 +${TICK}`]));
    check(tree, "R1.a", `real edit: tick ${TICK} on "${target}" — ONLY the 4 Kozman Tax Associates gain it; nobody else changes`,
      Object.values(want), res.present ? res.diff : ["row absent"], `PUT ${res.status}`);
    const facts = res.newAudit?.[0]?.facts || {};
    check(tree, "R1.b", "real edit: one audit entry whose facts name the effective added capability and exactly those account ids",
      { entries: 1, added: [TICK], removed: [], accountIds: TAX_ASSOCIATES },
      { entries: res.newAudit?.length ?? 0, added: facts.effective?.added ?? null, removed: facts.effective?.removed ?? null, accountIds: Array.isArray(facts.accountIds) ? sortedIds(facts.accountIds) : null },
      res.newAudit?.[0] ? `audit: ${res.newAudit[0].message}` : "");
    const storedB = Array.isArray(res.rowB?.actions) ? res.rowB.actions : []; const storedA = Array.isArray(res.rowA?.actions) ? res.rowA.actions : [];
    check(tree, "R1.c", "real edit LANDS (non-vacuity control): roles.json changes only the target row; its stored list gains exactly the ticked capability",
      { fileChanged: true, otherRowsChanged: [], storedGained: [TICK], storedLost: [] },
      { fileChanged: res.present ? !res.fileIdentical : false, otherRowsChanged: res.otherRowsChanged ?? null,
        storedGained: storedA.filter((k) => !storedB.includes(k)), storedLost: storedB.filter((k) => !storedA.includes(k)) });
    const r1 = auditFacts(res, TAX_ASSOCIATES);
    check(tree, "R1.d", "real edit: the audit's effective.from / .to equal the holders' resolved sets before / after",
      { from: "5 = every holder's set before", to: "6 = every holder's set after" }, { from: r1.from ?? null, to: r1.to ?? null });
    // MC — SEVERAL capabilities in ONE save (round 3, the operator's condition). Graded by sets, per holder.
    const multi = async (id, key, ticks, unticks, holderIds, fromLen, what) => {
      const r = await measuredSave(srv, store, key, { ui, edit: (m) => { let x = m; for (const c of ticks) x = ui.tick(x, c); for (const c of unticks) x = ex.untick(x, c); return x; } });
      const plusMinus = (g, l) => `+[${[...g].sort().join(",")}] -[${[...l].sort().join(",")}]`;
      const holdersGot = r.present ? holderIds.map((hid) => { const b = r.before.get(hid)?.caps || []; const a = r.after.get(hid)?.caps || [];
        return `${lbl(hid)}: ${plusMinus(a.filter((k) => !b.includes(k)), b.filter((k) => !a.includes(k)))}`; }) : ["row absent"];
      const others = r.present ? [...r.before.keys()].filter((hid) => !holderIds.includes(hid) && !sameSet(r.before.get(hid).caps, r.after.get(hid)?.caps || [])).map(lbl) : ["row absent"];
      check(tree, `${id}.a`, `several at once: ${what} on "${key}" in ONE save; each holder changes by exactly that, nobody else changes`,
        { holders: holderIds.map((hid) => `${lbl(hid)}: ${plusMinus(ticks, unticks)}`), othersChanged: [] },
        { holders: holdersGot, othersChanged: others }, r.present ? `PUT ${r.status}${r.resp?.unchanged ? " unchanged:true" : ""}${r.resp?.error ? ` "${r.resp.error}"` : ""}` : "");
      const f = r.newAudit?.[0]?.facts || {}; const af = auditFacts(r, holderIds);
      check(tree, `${id}.b`, "several at once: one audit entry naming every added and removed capability, the holders, and their sets before/after",
        { entries: 1, added: [...ticks].sort(), removed: [...unticks].sort(), accountIds: holderIds,
          from: `${fromLen} = every holder's set before`, to: `${fromLen + ticks.length - unticks.length} = every holder's set after` },
        r.present ? { entries: af.entries, added: Array.isArray(f.effective?.added) ? [...f.effective.added].sort() : null,
          removed: Array.isArray(f.effective?.removed) ? [...f.effective.removed].sort() : null, accountIds: af.accountIds, from: af.from, to: af.to } : { present: false },
        r.newAudit?.[0] ? `audit: ${r.newAudit[0].message}` : "");
      const sB = Array.isArray(r.rowB?.actions) ? r.rowB.actions : []; const sA = Array.isArray(r.rowA?.actions) ? r.rowA.actions : [];
      check(tree, `${id}.c`, "several at once LANDS: only that row changes; its stored list gains and loses exactly those",
        { fileChanged: true, otherRowsChanged: [], storedGained: [...ticks].sort(), storedLost: [...unticks].sort() },
        { fileChanged: r.present ? !r.fileIdentical : false, otherRowsChanged: r.otherRowsChanged ?? null,
          storedGained: sA.filter((k) => !sB.includes(k)).sort(), storedLost: sB.filter((k) => !sA.includes(k)).sort() });
    };
    // Round 4: #15 holds 15 with the CRM keys visible (the pin), not the 9 the filtered page showed.
    await multi("MC1", "kozman.business_operations_executive", [], r7(tree, ["addLead", "manageMembers", "manageClientContacts"]), [15], r7Len(tree, "kozman.business_operations_executive", 15), "untick the shared-row extras");
    await multi("MC2", "kozman.tax_manager", ["viewInsights"], ["useEmailActions"], [14], r7Len(tree, "kozman.tax_manager", 21), "a swap, one off and one on (the size does not change)");
    await multi("MC3", "benchmark.sr_accountant", r7Swap(tree, ["viewCrm", "viewInsights"]), ["editTaskPriority", "editTaskDeadline"], [19, 20, 21], 11, "tick two and untick two");
    // L1 / L2 — REAL edits of LEGACY rows after the split: only the accounts still resolving through them move.
    for (const [id, key, tick, holderIds, fromLen, what] of [
      ["L1", "client", "viewSupportCenter", [29], 1, "only #29 (the client row's one holder) gains it"],
      ["L2", "employee", "editTaskPriority", [30], 5, "only #30 (its one UNPOSITIONED holder) gains it; the 9 positioned accounts whose roleKey is still employee do not"],
    ]) {
      const r = await measuredSave(srv, store, key, { ui, edit: (m) => ui.tick(m, tick) });
      check(tree, `${id}.a`, `real edit of the legacy "${key}" row after the split: tick ${tick} — ${what}`,
        holderIds.map((hid) => `${lbl(hid)}: ${fromLen} -> ${fromLen + 1} +${tick}`), r.present ? r.diff : ["row absent"], r.present ? `PUT ${r.status}${r.resp?.error ? ` "${r.resp.error}"` : ""}` : "");
      check(tree, `${id}.b`, `real edit of "${key}": one audit entry — added exactly ${tick}, from/to = the holders' sets, accountIds = the holders`,
        auditWant({ added: [tick], removed: [], holderIds, fromLen, toLen: fromLen + 1 }), auditFacts(r, holderIds),
        r.newAudit?.[0] ? `audit: ${r.newAudit[0].message}` : "");
      const stored = Array.isArray(r.rowA?.actions) ? r.rowA.actions : [];
      check(tree, `${id}.c`, `real edit of "${key}" LANDS: roles.json changes only that row, which now stores ${tick} and is v1`,
        { fileChanged: true, otherRowsChanged: [], tickStored: true, v1: true },
        { fileChanged: r.present ? !r.fileIdentical : false, otherRowsChanged: r.otherRowsChanged ?? null, tickStored: stored.includes(tick), v1: r.rowA?.capabilitySchemaVersion === 1 });
    }
    // CR2 (round 4) — a CRM REMOVAL on a position row, LAST, so no earlier row starts from it: untick crmSign on
    // the Kozman Business Operations Executive. On a position row the list is the whole grant, so it sticks, and
    // only that position's holder loses it. #15 is at 12 here (15 at the split, minus MC1's three).
    {
      const key = "kozman.business_operations_executive"; const cap = "crmSign";
      const r = await measuredSave(srv, store, key, { ui, edit: (m) => ex.untick(m, cap) });
      check(tree, "CR2.a", `CRM removal: untick ${cap} on "${key}" — only #15 loses it, and only it; nobody else changes`,
        [`${lbl(15)}: 12 -> 11 -${cap}`], r.present ? r.diff : ["row absent"],
        r.present ? `PUT ${r.status}${r.resp?.unchanged ? " unchanged:true" : ""}${r.resp?.error ? ` "${r.resp.error}"` : ""}` : "");
      check(tree, "CR2.b", `CRM removal: one audit entry — removed exactly ${cap}, added nothing, from/to = #15's sets, accountIds = [15]`,
        auditWant({ added: [], removed: [cap], holderIds: [15], fromLen: 12, toLen: 11 }), auditFacts(r, [15]),
        r.newAudit?.[0] ? `audit: ${r.newAudit[0].message}` : "");
      const sB = Array.isArray(r.rowB?.actions) ? r.rowB.actions : []; const sA = Array.isArray(r.rowA?.actions) ? r.rowA.actions : [];
      check(tree, "CR2.c", `CRM removal LANDS: roles.json changes only "${key}"; its stored list loses exactly ${cap}`,
        { fileChanged: true, otherRowsChanged: [], storedGained: [], storedLost: [cap] },
        { fileChanged: r.present ? !r.fileIdentical : false, otherRowsChanged: r.otherRowsChanged ?? null,
          storedGained: sA.filter((k) => !sB.includes(k)), storedLost: sB.filter((k) => !sA.includes(k)) });
    }
  } finally { await srv.stop(); }
}

// CR1 (round 4) — a CRM position row: the dialog opens with the CRM keys its template grants ticked, and the
// unchanged Save the P2 loop just made keeps them, on disk and for every holder. `res` is that save.
function gradeCrmRow(tree, key, res, boot1, ui) {
  const want = templateCrm(CRM_ROWS[key]);
  const holders = P2_HOLDERS[key];
  check(tree, `CR1.${key}.open`, `"${key}" opens with exactly the CRM keys its template grants ticked, and GET effectiveActions carries them`,
    { present: true, dialogTicked: want, effectiveActions: want },
    res.present ? { present: true, dialogTicked: crmOf(ui.modalFromRow(res.row).actions), effectiveActions: crmOf(res.row.effectiveActions) } : { present: false });
  const detail = res.present ? `PUT ${res.status}${res.resp?.unchanged ? " unchanged:true" : ""}; stored row ${res.rowA?.actions?.length ?? "-"} actions` : "";
  check(tree, `CR1.${key}.save`, `unchanged Save of "${key}": 200 unchanged:true, roles.json byte-identical, the stored row keeps its CRM keys, every holder keeps the CRM keys it held before the split`,
    { present: true, status: 200, unchanged: true, fileIdentical: true, storedCrm: want,
      holders: holders.map((id) => `${lbl(id)}: before the split [${want.join(" ")}], after the save [${want.join(" ")}]`) },
    res.present ? { present: true, status: res.status, unchanged: res.resp?.unchanged === true, fileIdentical: res.fileIdentical, storedCrm: crmOf(res.rowA?.actions),
      holders: holders.map((id) => `${lbl(id)}: before the split [${crmOf(boot1.get(id)?.caps).join(" ")}], after the save [${crmOf(res.after.get(id)?.caps).join(" ")}]`) } : { present: false },
    detail);
}

// ── main ────────────────────────────────────────────────────────────────────────────────────────────────────
const changeModel = await import(pathToFileURL(path.join(CHANGE_TREE, "shared/company-role-model.mjs")).href);
const POSITION_KEYS = changeModel.POSITIONS.map((p) => p.key);   // the 20 rows the split writes (from the change tree)
if (POSITION_KEYS.length !== 20) throw new Error(`expected 20 positions, the change tree declares ${POSITION_KEYS.length}`);
if (JSON.stringify([...POSITION_KEYS].sort()) !== JSON.stringify(Object.keys(P2_HOLDERS).sort())) throw new Error("P2_HOLDERS does not name exactly the change tree's 20 positions");
// Which template a legacy row's holders share: the change tree's shipped table (the base has the same keys).
const LEGACY_TEMPLATE = changeModel.LEGACY_ROLE_TEMPLATE;
console.log(`change ${CHANGE_TREE}, base ${BASE_TREE}; run ${RUN}; ${ROSTER.length} accounts; ${LEGACY_ROWS.length} legacy rows; ${POSITION_KEYS.length} position rows`);

let fatal = null;
try {
  for (const [tree, dir] of [["base", BASE_TREE], ["change", CHANGE_TREE]]) {
    console.log(`\n##### ${tree.toUpperCase()} ${dir} #####`);
    let ui = null; let exErr = null;
    try { ui = extractUi(dir); } catch (err) { exErr = err.message; }
    check(tree, "EX", "the dialog initialiser, checkbox updater, payload builder, url and save fetch are each found exactly once and evaluate",
      { extracted: true }, { extracted: Boolean(ui) }, exErr || (ui ? `dialog uses effective: ${Boolean(ui.fragments.effectiveSrc)}; payload: ${ui.fragments.payloadSrc}` : ""));
    if (!ui) throw new Error(`[${tree}] extraction failed: ${exErr}`);
    check(tree, "EX2", "the name, page and reviewer updaters and the Edit button's !r.locked guard are each found exactly once and evaluate",
      { extracted: true }, { extracted: Boolean(ui.extras) }, ui.extrasError || "");
    await phase1(tree, dir, ui, LEGACY_TEMPLATE);
    await phase1Real(tree, dir, ui);
    await unit(tree, "phase 2", () => phase2(tree, dir, ui, POSITION_KEYS));
  }
} catch (err) { fatal = err; console.error(`\nFATAL: ${err.stack || err.message}`); }
finally {
  for (const d of tempDirs) { try { fs.rmSync(d, { recursive: true, force: true }); } catch {} }
}

// ── verdict ─────────────────────────────────────────────────────────────────────────────────────────────────
const changeFails = results.change.filter((r) => !r.pass).map((r) => r.id);
const baseFails = new Set(results.base.filter((r) => !r.pass).map((r) => r.id));
const predictedBaseFails = new Set(results.base.filter((r) => predictedBase(r.id) === "FAIL").map((r) => r.id));
const baseUnexpectedFail = [...baseFails].filter((id) => !predictedBaseFails.has(id));
const baseUnexpectedPass = [...predictedBaseFails].filter((id) => !baseFails.has(id));
const sameRows = JSON.stringify(results.base.map((r) => r.id)) === JSON.stringify(results.change.map((r) => r.id));
const kinds = (tree) => { const k = {}; for (const r of results[tree]) k[r.kind || "graded"] = (k[r.kind || "graded"] || 0) + 1; return JSON.stringify(k); };
console.log(`\n==================== SUMMARY ====================`);
console.log(`change: ${results.change.length - changeFails.length}/${results.change.length} PASS${changeFails.length ? `; FAIL: ${changeFails.join(", ")}` : ""}  rows by kind ${kinds("change")}`);
console.log(`base:   ${results.base.length - baseFails.size}/${results.base.length} PASS; ${baseFails.size} FAIL (predicted ${predictedBaseFails.size})`);
console.log(`base passes: ${results.base.filter((r) => r.pass).map((r) => r.id).join(", ") || "none"}`);
console.log(`base failures not predicted: ${baseUnexpectedFail.join(", ") || "none"}`);
console.log(`base passes predicted to fail: ${baseUnexpectedPass.join(", ") || "none"}`);
console.log(`same row set on both trees: ${sameRows}`);
console.log(`boot retries (a port held by another process; each attempt proves ownership): ${retries.length ? retries.join(" | ") : "none"}`);
if (process.env.RSX_OUT) { fs.mkdirSync(process.env.RSX_OUT, { recursive: true }); fs.writeFileSync(path.join(process.env.RSX_OUT, "rows.json"), JSON.stringify(results, null, 1)); }
const ok = !fatal && sameRows && results.change.length > 0 && !changeFails.length && !baseUnexpectedFail.length && !baseUnexpectedPass.length;
console.log(ok ? "VERDICT: GREEN (change all-green; base fails exactly the predicted rows)" : "VERDICT: RED");
process.exit(ok ? 0 : 1);
