// ROLE SPLIT — NOTIFICATION RECIPIENTS BY ACCOUNT ID (approvals and monthly closings), BASE vs CHANGE.
//
// Brief: planted approval and closing events reach exactly the same account ids as before, except as the operator
// decided: approvals = today's recipients plus Evander (#2); closings = the Project Manager who signs that closing
// off plus the Administrator, and if that PM cannot be found, the Administrator ONLY (never widened).
//
// HOW IT MEASURES (effects, not status codes):
//   - every scenario boots a COPY of a tree (server/, shared/, package*.json, node_modules junctioned) on a fresh
//     scratch DATA_DIR, against a stateful loopback Odoo JSON-RPC mock on 127.0.0.1:6031 (API on 6030). The
//     mock answers only the calls it knows (listed in KNOWN below) and records every other call as UNKNOWN; each
//     scenario has a row that fails on any unknown call. Nothing leaves 127.0.0.1; no .env is read
//     (DOTENV_CONFIG_PATH points at a file that does not exist, and the copy has no .env).
//   - "recipients of row N" = the account ids whose OWN session, after signing in, sees N in
//     GET /integrations/odoo/notifications. Every one of the 25 synthetic accounts (24 in round 1) is signed in each time.
//     (The sign-in limiter allows 20 attempts per IP per boot; the server trusts one proxy hop, so each sign-in
//     carries its own X-Forwarded-For. This touches nothing under test.)
//   - store files are re-read from disk (notifications.json for projectId / closingManagerAccountId / row
//     counts, accounts.json for status and positionKey, roles.json + role-migrations.json for the round-2
//     migration row); capability holders come from GET /accounts as the Administrator (resolvedCapabilities).
//   - the server answering is proven ours on every boot: the run-unique Administrator signs in and /me names
//     "RSX Administrator" with this run's email.
//
// VARIANTS (every row runs on all three):
//   BASE     D:/r45-dd (9c8e896, deployed main) on the synthetic store. ROLE_SPLIT_APPLY means nothing there.
//   UNSPLIT  the change tree (round 1: a38de65; round 2: 8884fd2) on the same store, plan NOT applied (the state
//            after a deploy whose ROLE_SPLIT_APPLY is unset or refused).
//   SPLIT    the change tree, plan APPLIED: a first boot prints the plan hash, a second boot with
//            ROLE_SPLIT_APPLY=<hash> applies it; the scenario runs on the applied store.
//
// FIXTURE (round 2; round-1 values in brackets where they changed). Companies Kozman=1, Benchmark=2; the
// 25-account [24] synthetic roster below (Odoo uid = 100 + account id); roles.json =
// docs/fixtures/settings-admin-only-live-roles-2026-09-19.json (13 legacy rows, none v1).
//   Accounts: #25 Rami Roaming is NEW in round 2: roleKey manager, staff_oversight template, NO company (so the
//             role split leaves it unpositioned, and no company filter bounds what it sees). It holds
//             signoffMonthlyClosing and is a legitimate approval recipient by name (manager).
//   Projects: P1 501 Kozman (owner admin), P2 502 Kozman (owner Alder Fenwick #14), P3 503 Benchmark,
//             P4 504 Benchmark, P5 505 Kozman, P6 506 Kozman, P7 507 Benchmark [no P7].
//   Tasks:    T1 7001 in P1 (Hester #13, Evander #2, Abner Rowan #3 Sr. Tax Associate, Monique #15; in S4 also #16)
//             [round 1: 13 and 2 only]; T2 7002 in P2 (Harlan #7); T3 7003 in P3 (Kester #19); T4 7004 in P4
//             (#25) [none]; in S2/S2r/S3 only: T5 7005 in P5 (Hester) and T6 7006 in P1 (Fenwick) [none].
//             WHY: #3 and #15 can see P1 but must NOT receive approvals, so a leak of approvals to "everyone in
//             scope" or to the role name "operations" (Monique's roleKey) is visible on N1; Hester sees P5 and Fenwick
//             sees P1, so a closing row cross-delivered to the other project's PM is visible; #25 sees P4, so
//             the recipients half of the P4 row can fail.
//   Milestones: every project has an overdue "Monthly Closing" (today-10d); P1 has a SECOND overdue one
//             (today-40d) [none], so "one row per project and type" is distinguishable from "one row per
//             milestone"; P1 and P3 also a due-soon one (today+2d); P2 also a reached Monthly Closing and an
//             overdue "Kickoff" (both must be filtered out).
//   Planted notifications (every scenario): N1/N2/N3 = approval_requested, audience "managers", taskId T1/T2/T3
//             (the shape all three real push sites write); V1..V7 [V1..V6] = audience "all", projectId P1..P7 —
//             SCOPE PROBES: recipients(Vk) is exactly who can see Pk, measured, so "Evander can see the project" and
//             every "this person could have received it" claim is measured, not assumed.
//   S1e/S2/S2r/S3 engagements (S1e has NO crm-workflows.json; S2/S2r/S3 have one):
//             P1 -> PM Hester #13 (valid); P2 -> PM Harlan #7 (staff_basic: lacks signoffMonthlyClosing, but sees P2);
//             P4 (Benchmark, engagement company 2) -> PM #25 [round 1: Hester] (no company, holds the capability,
//             SEES P4); P5 -> PM Alder Fenwick #14 (valid); P6 -> PM Hester, engagement companyId null (a lead without
//             company; the PROJECT is Kozman in Odoo); P7 (Benchmark in Odoo) -> PM Hester with the engagement
//             STORED as Kozman, Hester's own company [no P7]; P3 -> no engagement.
//
// SCENARIOS
//   S1  approvals + closings with NO engagements.json and NO crm-workflows.json; the approval-capability migration.
//   S1e (round 2) engagements.json present, NO crm-workflows.json: the production shape the skeptic named.
//   S2  closings with the CRM workflow store; second scan; milestone close; RESTART; third scan; P6 and P7 sign-offs.
//   S2r (round 2) the S2 store, but the mock REFUSES the project-company read (project.project read company_id)
//       during the first scan: decision 4's "a failed read names nobody".
//   S3  Hester (P1's PM) disabled through POST /accounts/13/status before the scan, switched back on after it.
//   S4  the dormant #16 (hr_head, partnerships_operations template, no company) put on T1 so it can see P1.
//
// ROW KINDS: FIXTURE = certifies the setup, must pass on all three; NEW = new behaviour, must fail on BASE and
// pass on the change; NOREG = no-regression, passes on BASE and must pass on the change; NOREG* = no-regression
// that BASE passes STRUCTURALLY (BASE's closing and milestone rows carry no projectId, so scoped readers never
// see them, and no closingManagerAccountId, so the manager reads "-"): on BASE it certifies nothing, on the change
// it is a guard; PROBE = (round 1 only) a row I expected the change to fail, i.e. a defect claim. In round 2
// no row is a PROBE: the three round-1 probes (A.holders on UNSPLIT, P.P6, D.A) are NEW or NOREG rows now.
// A row's name says which half of it can fail when only one half can ("control" marks the half that cannot).
//
// ── PREDICTIONS (written before the first run; not edited after it — misses are recorded beside them) ──────────
//
// Expected scope (from the fixture, confirmed by the V rows):
//   S1/S4: V1 {1,2,13,17,18} (+16 in S4), V2 {1,7,14,17,18}, V3 {1,19}, V4 {1}, V5 {1,17,18}, V6 {1,17,18}
//   S2/S3: V1 {1,2,13,17,18}, V2 {1,7,14,17,18}, V3 {1,19}, V4 {1}, V5 {1,14,17,18}, V6 {1,13,17,18}
//   (admin = ALL; Dorrit #17 and Halden #18 are firm-wide inside company 1; Evander sees P1 through T1 only; the CRM
//   PM path adds P5 for Fenwick and P6 for Hester; P4 is removed from Hester by the company filter.)
//
// S1  FIXTURE F.ours, F.store, F.scope, F.scan, F.odoo ............ PASS on BASE, UNSPLIT, SPLIT
//     A.holders  active accounts resolving receiveApprovalNotices == {1,2,13,14,17,18}
//                BASE FAIL (the capability does not exist: {}); UNSPLIT FAIL — PROBE-grade finding: #16 (active,
//                hr_head row unioned with the partnerships_operations template) also resolves it on an unsplit
//                store; SPLIT PASS (#16 is disabled by the plan, so not active).
//     A.T1  N1 (T1/P1) reaches exactly {1,2,13,17,18} ........ NEW: BASE FAIL (gets {1,13,17,18}: role-name
//                audience, Evander's role "operations" is not in it); UNSPLIT PASS; SPLIT PASS.
//     A.T2  N2 (T2/P2) reaches exactly {1,14,17,18} .......... NOREG: PASS everywhere (Evander cannot see P2; Harlan
//                can see P2 but holds no receiving capability).
//     A.T3  N3 (T3/P3) reaches exactly {1} ................... NOREG: PASS everywhere (Kester sees P3, holds nothing).
//     A.delta  recipients(Nk) == BASE's measured recipients(Nk) ∪ ({2} ∩ Vk) for k=1..3
//                BASE FAIL (N1 lacks Evander); UNSPLIT PASS; SPLIT PASS.
//     C.a   after POST /closings/scan, every closing_* row reaches exactly {1} ... NOREG: PASS everywhere (base:
//                rows carry no project, so scoped readers are withheld; change: nobody is the PM).
//     C.d   the closing rows on disk are one per project and type: overdue P1..P6, due P1 and P3
//                NEW: BASE FAIL (two aggregate rows without a projectId); UNSPLIT PASS; SPLIT PASS.
//     C.a.disk  every closing row names no manager on disk ...... NOREG: PASS everywhere.
// S2  FIXTURE F.ours, F.store, F.scan, F.scope, F.ours.restart, F.odoo .. PASS everywhere
//     C.b.P1  P1's closing rows reach exactly {1,13} and name 13 on disk .. NEW: BASE FAIL (1 / -); change PASS
//     C.b.P5  P5's rows reach exactly {1,14} and name 14 .......... NEW: BASE FAIL; change PASS
//     C.b.P3  P3's rows (no engagement) reach {1}, name nobody .... NOREG: PASS everywhere
//     C.c.P2  P2's rows (PM lacks signoffMonthlyClosing, SEES P2) reach {1}, name nobody .. NOREG: PASS everywhere
//     C.c.P4  P4's rows (PM in the other company) reach {1}, name nobody on disk .. NOREG: PASS everywhere
//     C.f   a second scan the same day adds no row ............. NEW: BASE FAIL (+2 rows); change PASS
//     M.P1  closing P1's milestone -> the milestone_closed row reaches {1,13}, names 13, carries P1
//                NEW: BASE FAIL (1 / - / -); change PASS
//     M.P3  closing P3's milestone -> reaches exactly {1}, names nobody .. NOREG: PASS everywhere
//     C.e   after a RESTART, P1's closing rows and its milestone_closed row still reach exactly {1,13}
//                NEW: BASE FAIL; change PASS
//     C.f2  a scan after the restart, same day, adds no row ....... NEW: BASE FAIL (+2); change PASS
//     P.P6  PROBE (new): Hester signs P6's closing off (201: she is its CRM PM, same company as the PROJECT) and
//                P6's closing rows reach {1,13} naming 13. BASE FAIL; UNSPLIT FAIL; SPLIT FAIL — predicted
//                finding: closingNoticeManagerId checks the ENGAGEMENT's stored companyId (null for a lead
//                without a company), while POST /closing-signoffs checks the project's Odoo company, so the
//                PM who signs the closing off is not notified (Administrator only). Under-delivery, never wider.
// S3  FIXTURE F.ours, F.store, F.scan, F.scope, F.odoo ........... PASS everywhere
//     C.c.disabled.status  POST /accounts/13/status disabled -> disk "disabled", Hester's sign-in 401
//                NEW: BASE FAIL (the route does not exist; Hester stays active); change PASS
//     C.c.disabled  P1's rows written while Hester was disabled name nobody and reach exactly {1}, measured AFTER
//                she is switched back on (and V1 shows she sees P1) .. NOREG: PASS everywhere
// S4  FIXTURE F.ours, F.store, D.disabled, D.scope, F.odoo ....... PASS everywhere (D.disabled: BASE/UNSPLIT
//                #16 active and signs in; SPLIT #16 disabled by the plan, 401, then switched back on by the
//                Administrator: active, 200. D.scope: #16 is in V1.)
//     D.A   PROBE (no-regression): #16, able to see P1, does NOT receive N1 (it does not today)
//                BASE PASS; UNSPLIT FAIL — predicted finding: on an unsplit store #16 resolves
//                receiveApprovalNotices through its template and receives approvals for every project it can
//                see; SPLIT FAIL — predicted finding: the plan leaves #16 unpositioned (no company), so once the
//                Administrator switches it back on (the operator's stated reason for disabling rather than
//                deleting) it receives approvals it never received.
//
// PREDICTED FAILING ROWS — BASE (12): S1/A.holders S1/A.T1 S1/A.delta S1/C.d S2/C.b.P1 S2/C.b.P5 S2/C.f S2/M.P1
//   S2/C.e S2/C.f2 S2/P.P6 S3/C.c.disabled.status.   UNSPLIT (3): S1/A.holders S2/P.P6 S4/D.A.
//   SPLIT (2): S2/P.P6 S4/D.A.   Everything else passes. The suite therefore EXITS 1 when my predictions hold,
//   because rule 6 demands an all-green change; the three change-side failures are the defect claims above.
//
// MISSES (filled in after the run, predictions above left as written):
//   Run 1 (4c313223): 0 misses — every row landed where predicted; BASE failed exactly the 12, UNSPLIT the 3, SPLIT the 2.
//   Harness correction after run 1 (not a prediction change): P.P6 graded P6's rows from the disk read taken AFTER the
//   third scan while its recipients came from the collection taken BEFORE it, so on BASE the third scan's two new
//   aggregate rows showed as "none". It now grades the disk read taken with that collection (d5). Verdicts unchanged.
//   Run 2 (ada5898e), after the correction: 0 misses, identical verdicts; BASE P.P6 now reads "signoff 201; 1 / -". Suite exits 1
//   because the change fails the three predicted rows (UNSPLIT A.holders, P.P6, D.A; SPLIT P.P6, D.A).
//
// ── ROUND 2 PREDICTIONS (8884fd2) — written before the first round-2 run; not edited after it ─────────────────
// The round-1 block above is history: it was written for a38de65 and the round-1 fixture. Everything below is for
// change = 8884fd2 and base = 9c8e896 on the ROUND-2 fixture described in the header. "all" = BASE, UNSPLIT, SPLIT.
//
// Expected scope (V rows):
//   S1, S1e: P1 {1,2,3,13,15,17,18} P2 {1,7,14,17,18} P3 {1,19} P4 {1,25} P5 {1,17,18} P6 {1,17,18} P7 {1}
//   S4:      as S1 with 16 added to P1 (on SPLIT after the Administrator switches #16 back on)
//   S2, S2r, S3: P1 {1,2,3,13,14,15,17,18} P2 {1,7,14,17,18} P3 {1,19} P4 {1,25} P5 {1,13,14,17,18}
//            P6 {1,13,17,18} P7 {1}   (Hester is P7's CRM PM but P7 is Benchmark in Odoo: the company filter drops it)
//   The same on BASE: its visibility code (owned + assigned + CRM PM, then the company filter) is the change's.
//
// S1  FIXTURE F.ours, F.store, F.scope, F.scan, F.odoo ... PASS all. F.store as round 1 (#25 has no company, so
//            SPLIT still positions 22 accounts and disables only #16).
//     A.holders  CHANGED: ALL accounts, any status, resolving receiveApprovalNotices == {1,2,13,14,17,18,25}
//            (round 1 counted only active ones, which is why SPLIT passed with #16 still holding it).
//            BASE FAIL (none: the capability does not exist); UNSPLIT PASS (#16 no longer holds it: the Head of P&O
//            template dropped it and the hr_head row never had it); SPLIT PASS (#16, disabled, holds it neither).
//     R.coo  NEW: roles.json on disk: the legacy (non-position) rows other than admin/ceo that hold
//            receiveApprovalNotices are exactly "coo"; admin and ceo hold it (the every-boot full-access
//            repair); role-migrations.json records 2026-09-receive-approval-notices.
//            BASE FAIL ("none | none | ledger no"); UNSPLIT PASS; SPLIT PASS (the split appends position rows
//            and leaves the legacy rows as they are).
//     A.T1   NEW: N1 reaches exactly {1,2,13,17,18}; #3 and #15 now SEE P1 and must not receive it.
//            BASE FAIL (1,13,17,18); UNSPLIT PASS; SPLIT PASS.
//     A.T2   NOREG: {1,14,17,18} PASS all.      A.T3  NOREG: {1} PASS all.
//     A.delta NEW (on BASE its N2/N3 parts compare BASE with itself; on the change it restates A.T1-A.T3):
//            BASE FAIL (N1 lacks Evander); UNSPLIT PASS; SPLIT PASS.
//     C.a    NOREG*: every closing row reaches exactly {1}. PASS all (change: 9 rows, P1..P7 overdue + P1, P3 due).
//     C.d    NEW: closing rows on disk: closing_due 501, 503; closing_overdue 501..507, ONE for P1 although P1 has
//            two overdue milestones. BASE FAIL (two rows without a project); UNSPLIT PASS; SPLIT PASS.
//     C.a.disk NOREG*: no closing row names a manager. PASS all.
// S1e FIXTURE F.ours, F.store, F.scope (S1's sets), F.scan, F.odoo ... PASS all.
//     C.a    NOREG*: engagements present, NO workflow file: every closing row reaches exactly {1}. PASS all.
//     C.a.disk NOREG*: and names nobody on disk. PASS all.
//     M.P1   NOREG*: closing P1's milestone (P1 has an engagement, no workflow): the row reaches {1}, names nobody
//            ("1 / -"). PASS all.
// S2  FIXTURE F.ours, F.store, F.scan, F.scope, F.ours.restart, F.odoo ... PASS all.
//     C.b.P1 NEW: "1,13 / 13" — now also Evander, #3, Fenwick, Monique, Dorrit, Halden see P1 and must not get it.
//            BASE FAIL (1 / -); UNSPLIT PASS; SPLIT PASS.
//     C.b.P5 NEW: "1,14 / 14" — Hester sees P5 now, so a cross-delivery to her shows. BASE FAIL; UNSPLIT, SPLIT PASS.
//     C.b.P3 NOREG*: "1 / -" (can fail only by widening to P3's viewer Kester). PASS all.
//     C.c.P2 NOREG*: "1 / -" (PM Harlan lacks the capability, sees P2). PASS all.
//     C.c.P4 NOREG*: "1 / -" — PM #25 has no company (so it is in no project's company), holds the capability and
//            SEES P4: both halves can fail now. PASS all.
//     C.c.P7 NOREG*: "1 / -" — P7 is Benchmark in Odoo, its engagement is stored as Kozman = PM Hester's company; the
//            rule reads Odoo's company, so nobody is named ON DISK (a38de65's engagement-company rule would name
//            13). Recipients half = control: Hester cannot see a Benchmark project. PASS all.
//     C.f    NEW: +0 rows. BASE FAIL (+2); UNSPLIT, SPLIT PASS.
//     M.P1   NEW: "1,13 / 13 / 501". BASE FAIL (1 / - / -); UNSPLIT, SPLIT PASS.
//     M.P3   NOREG*: "1 / -" (can fail only by widening to Kester). PASS all.
//     C.e    NEW: "1,13" after the restart. BASE FAIL (1); UNSPLIT, SPLIT PASS.
//     C.f2   NEW: +0 rows. BASE FAIL (+2); UNSPLIT, SPLIT PASS.
//     P.P6   NEW [round-1 PROBE]: "signoff 201; 1,13 / 13" — the PM is checked against the PROJECT's Odoo
//            company (Kozman), not the null engagement company. BASE FAIL (signoff 201; 1 / -); UNSPLIT PASS; SPLIT PASS.
//     P.P7   NOREG*: "signoff 400; 1 / -" — Hester's sign-off of P7 as Kozman is refused by the sign-off route
//            (Odoo says Benchmark) and the notice names nobody: the two facts agree. PASS all (BASE: the same
//            route answers 400; its rows are aggregate).
// S2r FIXTURE F.ours, F.store, F.scan, F.scope (S2's sets), F.odoo ... PASS all.
//     F.fail FIXTURE: project-company reads the mock refused during the scan: BASE "0 refused" (BASE makes no such
//            read), UNSPLIT/SPLIT "1 refused" (the one projectCompanies call). PASS all.
//     C.r    NOREG*: after the refused read, every closing row names nobody and reaches exactly {1} ("1 / -"),
//            while Hester sees P1/P6 and Fenwick sees P5. PASS all.
// S3  FIXTURE F.ours, F.store, F.scan, F.scope (S2's sets), F.odoo ... PASS all.
//     C.c.disabled.status NEW: "disabled/signin 401". BASE FAIL (active/signin 200, route 404); UNSPLIT, SPLIT PASS.
//     C.c.disabled NOREG*: "1 / -" (now Evander, #3, Fenwick, Monique, Dorrit, Halden and Hester herself see P1). PASS all.
// S4  FIXTURE F.ours, F.store, D.disabled, D.scope, F.odoo ... PASS all.
//     D.A    NOREG [round-1 PROBE]: #16, able to see P1, does NOT receive N1. PASS all (UNSPLIT: #16 no longer
//            resolves the capability; SPLIT: nor after the Administrator switches it back on).
//     D.caps NOREG: GET /accounts: #16's resolvedCapabilities lack receiveApprovalNotices (SPLIT: after switch-on).
//            PASS all (BASE: the capability does not exist).
//
// ROUND 2 PREDICTED FAILING ROWS — BASE (13): S1/A.holders S1/R.coo S1/A.T1 S1/A.delta S1/C.d S2/C.b.P1 S2/C.b.P5
//   S2/C.f S2/M.P1 S2/C.e S2/C.f2 S2/P.P6 S3/C.c.disabled.status.   UNSPLIT: none.   SPLIT: none.
//   So the suite should EXIT 0: the change all-green and BASE failing exactly these 13.
//
// ROUND 2 MISSES (filled in after the run; the round-2 predictions above are left as written):
//   Run 1 (10eba109): 0 misses. BASE 49/62, failing exactly the 13; UNSPLIT 62/62; SPLIT 62/62; exit 0.
//
// ── ROUND 2b PREDICTIONS — two rows added AFTER run 1 (decision 4 on the second writer), written before run 2 ──
// S2r F.fail2 FIXTURE: project-company reads refused during POST /milestones/8011/close: BASE "0 refused" (its
//            milestone route reads no company), UNSPLIT/SPLIT "1 refused". PASS all.
//     M.r    NOREG*: that milestone_closed row names nobody and reaches exactly {1} ("1 / -") while Hester sees P1.
//            PASS all (BASE: its row carries no project and no manager).
//   BASE's predicted failing set is unchanged (the 13 above); UNSPLIT and SPLIT: none. Expected exit 0.
//
// ROUND 2b MISSES (filled in after run 2):
//   Run 2 (a0f9c118): 0 misses. BASE 51/64, failing exactly the 13; UNSPLIT 64/64; SPLIT 64/64; exit 0.
//
// ── ROUND 3 PREDICTIONS (the builder, after the round-2 checker; written before the first round-3 run) ──
// The closing notice's same-day key now names the recipient set (`type:project:day:manager|admin-only`), so a scan
// after a FAILED project-company read no longer swallows the Project Manager's row for the rest of the day.
// S2r C.rec NEW: after C.r, the SAME day, Odoo healthy, a second POST /closings/scan adds P1 row(s) that reach
//            {1,13} naming 13 ("1,13 / 13").
//            BASE FAIL (its rows carry no project: no P1 row is added); 8884fd2 FAIL (its key has no manager, so
//            the earlier Administrator-only row dedupes the re-scan: no new P1 row); UNSPLIT/SPLIT PASS.
//   BASE's predicted failing set gains S2r/C.rec (14 rows); UNSPLIT and SPLIT: none. Every other row as in round 2.
// ROUND 3 MISSES: none. Fix tree: BASE 51/65 failing exactly the 14, UNSPLIT 65/65, SPLIT 65/65, exit 0. 8884fd2 (S2r only,
//   UNSPLIT+SPLIT): C.rec FAIL "no new P1 row" on both, as predicted.
//
// ROUND 2 MUTANTS (each one edit on a scratch COPY of 8884fd2, run as UNSPLIT on the named scenarios; A.delta
// always fails in these partial runs because BASE is not measured there, so it is not credited):
//   M8  approvals to everyone in scope ........... A.T1 (+3,15), A.T2 (+7), A.T3 (+19), D.A
//   M9  approvals also to roleKey "operations" .... A.T1 (+15)                  [round 1: nothing caught it]
//   M13 any account that is PM of any project ..... C.b.P1 (+14), C.b.P5 (+13), C.c.P2, C.c.P4, M.P1, C.e
//   MD  PM company check dropped .................. C.c.P4 (1,25 / 25: both halves), C.c.P7 (1 / 13), P.P7
//   ME  engagement's stored company (a38de65 rule)  C.c.P7, P.P6, P.P7
//   MF  failed company read -> engagement company . S2r C.r, M.r
//   MK  same, only in the milestone-close route ... S2r M.r
//   MG  no workflow -> first sign-off holder ....... S1e C.a (1 | 1,2), C.a.disk, M.P1   [round 1: nothing caught it]
//   MH  migration also grants hr_head ............. A.holders (+16), R.coo (coo,hr_head), D.A, D.caps (UNSPLIT and SPLIT)
//   MI  Head of P&O template regains it ........... A.holders (+16), D.A, D.caps (UNSPLIT and SPLIT); R.coo passes (migration intact)
//   MJ  migration grants nothing .................. A.holders (-17), R.coo (none), A.T1 (-17), A.T2 (-17)
//   MC  one closing row per milestone ............. C.d (closing_overdue:501 twice)
//   a38de65 (the round-1 change, UNSPLIT+SPLIT) ... A.holders, R.coo, C.c.P7, P.P6, P.P7, S2r F.fail + C.r, D.A, D.caps
//
// ── ROUND 4 PREDICTIONS (the role split rebased onto main a23a03c, the new CRM) — written before the first round-4 run ──
// Trees: change = this checkout (abe9320 plus the other lanes' edits of this round), BASE = D:/r50-base at a23a03c (live as
// a23a03c9), checked by docs/lib/role-split-trees.mjs. Every server boots with CRM_ROLLOUT=all PINNED: every inherited CRM_*
// variable is dropped and CRM_ROLLOUT is set to "all" in the boot env. A boot of a tree that has the CRM stops the run unless
// its log says "[crm] rollout=all", so the pin is checked, not assumed.
// What the CRM merge changed in the routing these rows read: one input only. projectManagerAccountId now returns a CRM
// delivery row's stored Project Manager (round 4a, C5), on main and so on both trees. Approval addressing, closing
// addressing and project scope are otherwise the same code on a23a03c as on 9c8e896, and the rollout switch reaches only
// the serialized capability list, the CRM gate and the CRM's own notifications. So every round-2/3 row keeps its want, and
// the approval_requested and closing routing is unchanged by the CRM merge when:
//   BASE (a23a03c) fails exactly the 14 rows 9c8e896 failed, and UNSPLIT and SPLIT pass every one of them.
//
// S5 (new): the CRM live, on the S1 store (S1's tasks, no crm-workflows.json), plus
//   - crm-records.json: one CRM client (#1, Kozman, Client Handler #17, no Odoo partner); crm-sequence.json at 1;
//   - engagements.json: ONE row, a CRM delivery row (origin "crm") for P5 whose stored Project Manager is Fenwick #14;
//   - four CRM notifications planted in the shape their push sites write (audience "all", targetAccountId):
//     11 crm_client_handler -> #15, 12 crm_opportunity -> #17, 13 crm_handover -> #17, 14 crm_project_manager -> #14
//     (with projectId P5). On SPLIT they are on disk through the plan boot and the apply boot: UNSPLIT is "before the
//     apply", SPLIT "after it".
//   Scope: S1's sets, and P5 adds #14 through the delivery row's Project Manager: P5 {1,14,17,18}.
//   F.ours, F.store, F.odoo  FIXTURE, as in every scenario. PASS all.
//   F.crm      FIXTURE "rollout=all; client 1 handler 17": the CRM is on for everyone and its store loaded. PASS all.
//   X.handlers NOREG  GET /integrations/crm/client-handlers as the Administrator: "K:15,17,18 B:none" (active, same company,
//              crmPipeline or crmFull, read by the server's own accountCan). This is the CRM access the split must carry:
//              on SPLIT #15, #17 and #18 resolve through position rows. PASS all.
//   F.scope    FIXTURE S5's sets. PASS all.
//   X.planted  NOREG  "11:15 12:17 13:17 14:14": each planted CRM row reaches exactly its target. The Administrator (who
//              sees every project) does not get them; #17 and #18 see P5 and do not get row 14. PASS all.
//   A.same     NOREG  the approval rows, with the CRM live and CRM rows in the trays, reach what S1's A rows measure in
//              this variant: BASE "N1:1,13,17,18 N2:1,14,17,18 N3:1"; UNSPLIT and SPLIT "N1:1,2,13,17,18 N2:1,14,17,18 N3:1".
//              PASS all.
//   X.handler  NOREG  the Administrator moves client 1 to #15 (PATCH, the real push site):
//              "200; 1 new crm_client_handler -> 15; reaches 15". PASS all.
//   X.opp      NOREG  the Administrator records one lead for client 1 (one service template made CRM-ready first; the
//              client has no Odoo partner, so no Odoo call): "201; 1 new crm_opportunity -> 15; reaches 15". PASS all.
//   F.scan     FIXTURE. PASS all.
//   C.crm      NEW  P5's closing rows reach exactly {1,14} and name 14 on disk: "1,14 / 14". BASE FAIL ("1 / -": its rows
//              are aggregate, without a project); UNSPLIT PASS; SPLIT PASS.
//   C.crm.others NOREG*  every other closing row reaches {1} and names nobody: "1 / -". PASS all.
//   M.crm      NEW  closing P5's milestone (8051): "1,14 / 14 / 505". BASE FAIL ("1 / - / -"); UNSPLIT, SPLIT PASS.
// ROUND 4 PREDICTED FAILING ROWS: BASE (16) = the 14 of round 3 + S5/C.crm + S5/M.crm. UNSPLIT: none. SPLIT: none. Exit 0.
//
// ROUND 4 MUTANTS (RSX_MUTANT=<label>: ONE edit to the change tree's COPY, never to the checkout; the anchor must match
// exactly once, line endings ignored, or the run stops with NOT APPLIED, exit 4. Run as a partial run:
// RSX_VARIANTS=UNSPLIT,SPLIT RSX_SCENARIOS=S5, exit 3). Predicted red rows:
//   MN1 notificationAddressedTo loses its targetAccountId line ........ UNSPLIT and SPLIT: X.planted
//       ("11:1,15 12:1,17 13:1,17 14:1,14,17,18"), X.handler (reaches 1,15), X.opp (reaches 1,15). Nothing else.
//   MN2 projectManagerAccountId ignores a delivery row's stored PM ..... UNSPLIT and SPLIT: F.scope (P5 loses #14),
//       C.crm ("1 / -"), M.crm ("1 / - / 505"). X.planted stays green: row 14 is addressed by id.
//   MN3 the planner seeds held rows without the six CRM keys (MX1 at server level: baseCapabilities filters them) ...
//       UNSPLIT: none. SPLIT: S5 stops at the plan (S5/CRASH): the plan is REFUSED, and the refusal names #15, #17 and #18.
//       The planner's own before/after check (M1) catches it before any row here runs.
//   MN4 the server's capability check (accountCanFromRoles) refuses crm* keys to a POSITIONED account, while roles.json
//       and GET /accounts still carry them ... UNSPLIT: none. SPLIT: X.handlers ("K:none B:none"), X.handler (400, 0 new),
//       X.opp (201, 0 new: the stored handler #17 is no longer eligible). Neither the planner nor verifyRoleSplit, nor
//       any row that reads roles.json or resolvedCapabilities, can see this one.
//
// ROUND 4 MISSES (filled in after the runs; the round-4 predictions above are left as written):
//   Run 1 (61ff3074, change abe9320 with another lane's uncommitted edit to shared/crm-vocabulary.mjs, a label text; server/
//   clean; base a23a03c): 0 misses. BASE 63/79, failing exactly the 16; UNSPLIT 79/79; SPLIT 79/79; exit 0. S5 on SPLIT:
//   X.handlers "K:15,17,18 B:none", X.planted "11:15 12:17 13:17 14:14", X.handler and X.opp each one row reaching #15 only.
//   Mutants, each anchor matched once: MN1 red [X.handler X.opp X.planted] on UNSPLIT and SPLIT (X.planted
//   "11:1,15 12:1,17 13:1,17 14:1,14,17,18"); MN2 red [C.crm F.scope M.crm] on both ("1 / -", P5 "1,17,18", "1 / - / 505");
//   MN3: UNSPLIT none, SPLIT [S5/CRASH], the plan REFUSED naming #15 and #17 (lose all six keys) and #18 (loses the four);
//   MN4: UNSPLIT none, SPLIT red [X.handler X.handlers X.opp] ("K:none B:none", "400; 0 new", "201; 0 new"). All as predicted.
//
// Run:  node docs/role-split-notifications-matrix.mjs
// Env:  RSX_TREE (change, default this checkout), RSX_BASE (default D:/r51-base, must be at 330b8502), RSX_OUT (optional:
//       rows as JSON)
//       RSX_VARIANTS / RSX_SCENARIOS (optional, comma lists, e.g. "UNSPLIT" / "S2,S2r"): a PARTIAL run for mutant
//       sweeps. It grades the rows it runs but is not a verdict: it always exits 3.
//       RSX_MUTANT (optional, a label from ROUND 4 MUTANTS): grade a copy of the change tree with that one edit.
import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { rosterEnv } from "./lib/role-split-roster.mjs";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";
import { changeTree, baseTree } from "./lib/role-split-trees.mjs";

const TREE = changeTree();
const BASE = baseTree();
// ROUND 4 MUTANTS (see the header). One edit each, applied to the change tree's scratch copy only.
const MUTANTS = {
  MN1: { file: "server/index.js", anchor: "  if (n.targetAccountId) return Number(n.targetAccountId) === Number(account?.id);\n", replace: "" },
  MN2: { file: "server/index.js", anchor: "  if (isCrmDeliveryRow(engagement)) return asPositiveId(engagement.projectManagerAccountId);\n", replace: "" },
  MN3: { file: "server/role-split.mjs",
    anchor: "  return new Set(resolveCapabilities({ ...account, capabilities: [], capabilityOverrides: { allow: [], deny: [] } }, roles));",
    replace: "  return new Set(resolveCapabilities({ ...account, capabilities: [], capabilityOverrides: { allow: [], deny: [] } }, roles).filter((k) => !/^crm(Pipeline|Full|StartWork|Sign|Handover|AssignPm)$/.test(k)));" },
  MN4: { file: "server/account-capabilities.mjs", anchor: "  return accountHasCapability(account, action, roles);\n",
    replace: "  return accountHasCapability(account, action, roles) && !(account?.positionKey && /^crm[A-Z]/.test(String(action)));\n" },
};
const MUTANT = process.env.RSX_MUTANT || "";
if (MUTANT && !MUTANTS[MUTANT]) { console.error(`RSX_MUTANT ${MUTANT} is not one of ${Object.keys(MUTANTS).join(", ")}`); process.exit(4); }
// The CRM client's name key comes from the shipped normaliser, and both trees must agree on it.
const crmCore = async (tree) => import(pathToFileURL(path.join(tree, "server", "crm-core.mjs")).href);
const CRM_CLIENT_ID = 1;
const CRM_CLIENT_NAME = "RSX Crm Client One";
const CRM_CLIENT_KEY = (await crmCore(TREE)).normalizeClientName(CRM_CLIENT_NAME);
if ((await crmCore(BASE)).normalizeClientName(CRM_CLIENT_NAME) !== CRM_CLIENT_KEY) { console.error("the two trees normalise the CRM client name differently"); process.exit(2); }
const PORT = 6030;
const MOCK_PORT = 6031;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = `${ORIGIN}/integrations/odoo`;
const RUN = crypto.randomBytes(4).toString("hex");
const PW = `Rsx-${RUN}-Pw!9`;
const FAKE = (what) => `fake-${what}-${crypto.randomBytes(9).toString("hex")}`;
const SECRETS = { user: FAKE("user"), pw: FAKE("pw"), key: FAKE("key"), azure: FAKE("azure"), session: FAKE("session") };
const ROLES_FIXTURE = path.join(TREE, "docs", "fixtures", "settings-admin-only-live-roles-2026-09-19.json");
const LEDGER = ["2026-07-add-managemembers-capability", "2026-07-add-senior-role", "2026-07-declare-stage-phases",
  "2026-07-drop-dead-page-keys", "2026-07-drop-stored-clientname", "2026-07-manager-lost", "2026-07-remove-odoo-admin-role",
  "2026-07-revalidate-stage-phase-pins", "2026-07-role-rank-hierarchy", "2026-08-add-manageclientcontacts-capability",
  "2026-08-add-runfirmwidejobs-capability", "seed-project-managers-from-engagements"];
const LF = "\n";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lines = (s) => String(s).split(/\r?\n/);

// ── time guards: the in-process daily scan fires at 09:00 LOCAL; scanClosings keys "today" on the UTC date ──
{
  const now = new Date();
  const localMin = now.getHours() * 60 + now.getMinutes();
  const utcMin = now.getUTCHours() * 60 + now.getUTCMinutes();
  if (localMin >= 8 * 60 + 40 && localMin <= 9 * 60 + 5) { console.error("REFUSED: within 20 minutes of the server's 09:00 local daily scan; run later"); process.exit(2); }
  if (utcMin >= 23 * 60 + 40 || utcMin <= 5) { console.error("REFUSED: too close to UTC midnight (the closing dedupe key is the UTC date); run later"); process.exit(2); }
}
const dayIso = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const TODAY = dayIso(0);
const OVERDUE = dayIso(-10);
const OVERDUE_EARLIER = dayIso(-40);
const DUE_SOON = dayIso(2);

// ── the synthetic roster ─────────────────────────────────────────────────────────────────────────────
const K = 1, B = 2;
const R = (id, name, roleKey, tpl, companyId, title, rosterListed = true) => ({ id, name, roleKey, tpl, companyId, title, rosterListed,
  email: id === 1 ? `admin-${RUN}@rsx.example.test` : `u${id}-${RUN}@rsx.example.test` });
const ROSTER = [
  R(1, "RSX Administrator", "admin", "administrator", null, "Administrator", false),
  R(2, "Evander Ashdown", "operations", "operations_manager", K, "Operations Manager - Audit & Tax"),
  R(3, "Abner Rowan Thackeray", "senior", "staff_senior", K, "Sr. Tax Associate"),
  R(4, "Mortimer Abernathy", "senior", "staff_senior", K, "Sr. Tax Associate"),
  R(5, "Alder Arden", "senior", "staff_senior", K, "Sr. Tax Associate"),
  R(6, "Anselm Garrick", "senior", "staff_senior", K, "Sr. Tax Associate"),
  R(7, "Harlan Ingram", "employee", "staff_basic", K, "Tax Associate"),
  R(8, "Malcolm Easton", "employee", "staff_basic", K, "Tax Associate"),
  R(9, "Acton Alcott", "employee", "staff_basic", K, "Tax Associate"),
  R(10, "Abner Aubrey Adair", "employee", "staff_basic", K, "Tax Associate"),
  R(11, "Abbot Ashby", "employee", "staff_basic", K, "Jr. Tax Associate"),
  R(12, "Marlow Mercer", "employee", "staff_basic", K, "Jr. Tax Associate"),
  R(13, "Hester Hartley", "manager", "staff_oversight", K, "Tax Supervisor"),
  R(14, "Alder Fenwick", "manager", "staff_oversight", K, "Tax Manager"),
  R(15, "Monique Whitlock", "operations", "business_operations", K, "Business Operations Executive"),
  R(16, "Dalia Dormant", "hr_head", "partnerships_operations", null, "Head of HR", false),
  R(17, "Dorrit Kestrel", "coo", "partnerships_operations", K, "Head of Partnerships & Operations"),
  R(18, "Halden Kestrel", "ceo", "company_ceo", K, "Managing Partner"),
  R(19, "Kester Oakes", "senior", "staff_senior", B, "Sr. Accountant"),
  R(20, "Malcolm Ellery", "senior", "staff_senior", B, "Sr. Accountant"),
  R(21, "Amory Ainsley", "senior", "staff_senior", B, "Sr. Accountant"),
  R(22, "Mirabel Hollins", "employee", "staff_basic", B, "Accountant"),
  R(23, "Marisa Merriweather", "employee", "staff_basic", B, "Accountant"),
  R(24, "Naylor Ebdon", "employee", "staff_basic", B, "Junior Accountant"),
  // Round 2: a company-less oversight account (a legitimate approval recipient by its role name "manager").
  R(25, "Rami Roaming", "manager", "staff_oversight", null, "Tax Manager", false),
];
const byId = new Map(ROSTER.map((a) => [a.id, a]));
const uidOf = (accountId) => 100 + accountId;
const COMPANY_NAME = { 1: "RSX Kozman", 2: "RSX Benchmark" };
const PASSWORD_HASH = (() => { const salt = crypto.randomBytes(16).toString("hex"); return `${salt}:${crypto.scryptSync(PW, salt, 64).toString("hex")}`; })();
const P1 = 501, P2 = 502, P3 = 503, P4 = 504, P5 = 505, P6 = 506, P7 = 507;
const PROJECTS = [P1, P2, P3, P4, P5, P6, P7];
const T1 = 7001, T2 = 7002, T3 = 7003, T4 = 7004, T5 = 7005, T6 = 7006;
const N = { A1: 1, A2: 2, A3: 3 };                       // approval rows
const V = { [P1]: 4, [P2]: 5, [P3]: 6, [P4]: 7, [P5]: 8, [P6]: 9, [P7]: 10 }; // audience-all scope probes
const WITH_ENGAGEMENTS = new Set(["S1e", "S2", "S2r", "S3"]);
const WITH_WORKFLOWS = new Set(["S2", "S2r", "S3"]);
// Round 4: the CRM's own store, one CRM delivery row, and the CRM's four notification types planted by account id.
const WITH_CRM = new Set(["S5"]);
const CRM_PLANTED = [
  { id: 11, type: "crm_client_handler", target: 15, projectId: null },
  { id: 12, type: "crm_opportunity", target: 17, projectId: null },
  { id: 13, type: "crm_handover", target: 17, projectId: null },
  { id: 14, type: "crm_project_manager", target: 14, projectId: 505 },
];

// Expected scope sets (the V rows), per scenario.
const SCOPE_S1 = { [P1]: [1, 2, 3, 13, 15, 17, 18], [P2]: [1, 7, 14, 17, 18], [P3]: [1, 19], [P4]: [1, 25], [P5]: [1, 17, 18], [P6]: [1, 17, 18], [P7]: [1] };
const SCOPE_S2 = { ...SCOPE_S1, [P1]: [1, 2, 3, 13, 14, 15, 17, 18], [P5]: [1, 13, 14, 17, 18], [P6]: [1, 13, 17, 18] };
const SCOPE_S4 = { ...SCOPE_S1, [P1]: [1, 2, 3, 13, 15, 16, 17, 18] };
const SCOPE_S5 = { ...SCOPE_S1, [P5]: [1, 14, 17, 18] };

// ── rows, predictions ───────────────────────────────────────────────────────────────────────────────
// ROUND 2 (8884fd2). The round-1 sets are in the header's round-1 block (history).
const PREDICTED_FAIL = {
  BASE: new Set(["S1/A.holders", "S1/R.coo", "S1/A.T1", "S1/A.delta", "S1/C.d", "S2/C.b.P1", "S2/C.b.P5", "S2/C.f", "S2/M.P1",
    "S2/C.e", "S2/C.f2", "S2/P.P6", "S3/C.c.disabled.status", "S2r/C.rec",
    // Round 4 (base a23a03c): the CRM delivery row's Project Manager is named on the change's per-project rows only.
    "S5/C.crm", "S5/M.crm"]),
  UNSPLIT: new Set([]),
  SPLIT: new Set([]),
};
const rows = [];
function check(variant, scen, id, kind, name, want, got, note = "") {
  rows.push({ variant, scen, id, key: `${scen}/${id}`, kind, name, want: String(want), got: String(got), ok: String(want) === String(got), note: String(note) });
}
const fmt = (ids) => [...new Set([...ids].map(Number))].sort((a, b) => a - b).join(",") || "none";

// ── the loopback Odoo JSON-RPC mock ─────────────────────────────────────────────────────────────────
const FIELDS = {
  "res.users": ["id", "name", "login", "active", "share", "company_id", "company_ids", "email"],
  "project.project": ["id", "name", "display_name", "company_id", "user_id", "partner_id", "active"],
  "project.task": ["id", "name", "project_id", "user_ids", "stage_id", "date_deadline", "company_id", "active"],
  "project.milestone": ["id", "name", "deadline", "project_id", "is_reached", "reached_date"],
};
const KNOWN = new Set(["res.users.fields_get", "res.users.search_read",
  "project.project.fields_get", "project.project.search_read", "project.project.read",
  "project.task.fields_get", "project.task.search_read", "project.task.read",
  "project.milestone.fields_get", "project.milestone.search_read", "project.milestone.read", "project.milestone.write"]);
let odoo = null; let calls = []; let unknown = [];
// S2r: while set, the mock refuses (JSON-RPC error) every project.project read whose fields are exactly
// ["company_id"] — the project-company read decision 4 says must name nobody when it fails. Recorded, not unknown.
let refuseCompanyRead = false; let refusedReads = [];
function freshOdoo(scen) {
  const proj = (id, name, cid, ownerId) => ({ id, name, display_name: name, company_id: [cid, COMPANY_NAME[cid]],
    user_id: ownerId ? [uidOf(ownerId), byId.get(ownerId).name] : false, partner_id: [9000 + id, `RSX Client ${name}`], active: true });
  const ms = (id, pid, name, deadline, reached = false) => ({ id, name, deadline, project_id: [pid, odoo_project_name(pid)], is_reached: reached, reached_date: reached ? OVERDUE : false });
  const PROJECT_NAMES = { [P1]: "RSX Alpha Holdings", [P2]: "RSX Beta Trading", [P3]: "RSX Gamma Benchmark", [P4]: "RSX Delta Benchmark", [P5]: "RSX Epsilon", [P6]: "RSX Zeta", [P7]: "RSX Eta Benchmark" };
  function odoo_project_name(pid) { return PROJECT_NAMES[pid]; }
  const task = (id, name, pid, cid, accountIds) => ({ id, name, project_id: [pid, PROJECT_NAMES[pid]], user_ids: accountIds.map(uidOf),
    company_id: [cid, COMPANY_NAME[cid]], active: true, date_deadline: DUE_SOON, stage_id: false });
  odoo = {
    "res.users": ROSTER.map((a) => ({ id: uidOf(a.id), name: a.name, login: a.email, email: a.email, active: true, share: false,
      company_id: [a.companyId || 1, COMPANY_NAME[a.companyId || 1]], company_ids: [a.companyId || 1] })),
    "project.project": [proj(P1, PROJECT_NAMES[P1], 1, 1), proj(P2, PROJECT_NAMES[P2], 1, 14), proj(P3, PROJECT_NAMES[P3], 2, 1),
      proj(P4, PROJECT_NAMES[P4], 2, 1), proj(P5, PROJECT_NAMES[P5], 1, 1), proj(P6, PROJECT_NAMES[P6], 1, 1), proj(P7, PROJECT_NAMES[P7], 2, 1)],
    "project.task": [
      task(T1, "RSX VAT return", P1, 1, scen === "S4" ? [13, 2, 3, 15, 16] : [13, 2, 3, 15]),
      task(T2, "RSX Payroll", P2, 1, [7]),
      task(T3, "RSX Bookkeeping", P3, 2, [19]),
      task(T4, "RSX Delta audit", P4, 2, [25]),
      ...(WITH_WORKFLOWS.has(scen) ? [task(T5, "RSX Epsilon review", P5, 1, [13]), task(T6, "RSX Alpha review", P1, 1, [14])] : []),
    ],
    "project.milestone": [
      ...PROJECTS.map((pid) => ms(8000 + (pid - 500) * 10 + 1, pid, `Monthly Closing - ${OVERDUE.slice(0, 7)}`, OVERDUE)),
      ms(8013, P1, `Monthly Closing - ${OVERDUE_EARLIER.slice(0, 7)} (earlier)`, OVERDUE_EARLIER),
      ms(8012, P1, `Monthly Closing - ${DUE_SOON.slice(0, 7)} (next)`, DUE_SOON),
      ms(8032, P3, `Monthly Closing - ${DUE_SOON.slice(0, 7)} (next)`, DUE_SOON),
      ms(8023, P2, "Kickoff", OVERDUE),
      ms(8024, P2, "Monthly Closing - reached", OVERDUE, true),
    ],
  };
  calls = []; unknown = []; refuseCompanyRead = false; refusedReads = [];
}
const m2oId = (v) => (Array.isArray(v) ? v[0] : v);
function condOk(model, row, cond) {
  if (!Array.isArray(cond) || cond.length !== 3) return { known: false };
  const [field, op, want] = cond;
  if (!FIELDS[model].includes(field)) return { known: false };
  const v = row[field];
  if (op === "=") {
    if (typeof want === "boolean") return { known: true, ok: v === want };
    if (field.endsWith("_id")) return { known: true, ok: v !== false && v != null && Number(m2oId(v)) === Number(want) };
    return { known: true, ok: String(v) === String(want) };
  }
  if (op === "=ilike") {
    const raw = String(want);
    if (/(^|[^\\])[%_]/.test(raw)) return { known: false };               // a wildcard nobody should send
    const plain = raw.replace(/\\([\\%_])/g, "$1").toLowerCase();
    return { known: true, ok: String(v ?? "").toLowerCase() === plain };
  }
  if (op === "ilike") return { known: true, ok: String(v ?? "").toLowerCase().includes(String(want).replace(/%/g, "").toLowerCase()) };
  if (op === "in") {
    const w = (Array.isArray(want) ? want : [want]).map(Number);
    if (Array.isArray(v) && field.endsWith("_ids")) return { known: true, ok: v.some((x) => w.includes(Number(x))) };
    return { known: true, ok: v !== false && w.includes(Number(m2oId(v))) };
  }
  return { known: false };
}
function pick(model, row, fields) {
  const f = Array.isArray(fields) && fields.length ? fields : FIELDS[model];
  const out = { id: row.id };
  for (const k of f) if (k !== "id") out[k] = row[k] ?? false;
  return out;
}
function execute(model, method, args = [], kwargs = {}) {
  const key = `${model}.${method}`;
  calls.push({ key, args, kwargs });
  const fail = (why) => { unknown.push(`${key} ${why} ${JSON.stringify(args).slice(0, 160)}`); return method === "write" ? false : []; };
  if (!KNOWN.has(key)) return fail("(not a known call)");
  const rs = odoo[model];
  if (method === "fields_get") return Object.fromEntries(FIELDS[model].map((k) => [k, { type: "char", string: k }]));
  if (method === "search_read") {
    const domain = args[0];
    if (!Array.isArray(domain)) return fail("(domain is not a list)");
    let out = [];
    for (const r of rs) {
      let all = true;
      for (const c of domain) { const res = condOk(model, r, c); if (!res.known) return fail(`(unsupported condition ${JSON.stringify(c)})`); if (!res.ok) { all = false; break; } }
      if (all) out.push(r);
    }
    if (Number.isFinite(Number(kwargs?.limit)) && Number(kwargs.limit) > 0) out = out.slice(0, Number(kwargs.limit));
    return out.map((r) => pick(model, r, kwargs?.fields));
  }
  if (method === "read") {
    const ids = (Array.isArray(args[0]) ? args[0] : [args[0]]).map(Number);
    if (refuseCompanyRead && model === "project.project" && JSON.stringify(kwargs?.fields || args[1] || []) === JSON.stringify(["company_id"])) {
      refusedReads.push(`${key} ${JSON.stringify(ids)}`);
      return { __rsxError: "rsx mock: injected failure (project company read)" };
    }
    return rs.filter((r) => ids.includes(Number(r.id))).map((r) => pick(model, r, kwargs?.fields || args[1]));
  }
  if (method === "write") {
    const ids = (args[0] || []).map(Number); const vals = args[1] || {};
    if (Object.keys(vals).join(",") !== "is_reached") return fail("(unexpected write values)");
    for (const r of rs.filter((x) => ids.includes(Number(x.id)))) { r.is_reached = vals.is_reached === true; r.reached_date = r.is_reached ? TODAY : false; }
    return true;
  }
  return fail("(no handler)");
}
const mock = http.createServer((req, res) => {
  let raw = ""; req.on("data", (c) => (raw += c));
  req.on("end", () => {
    let result = null, id = 1, error = null;
    try {
      const p = JSON.parse(raw || "{}"); id = p.id ?? 1; const params = p.params || {};
      if (!/\/jsonrpc$/.test(req.url)) { unknown.push(`HTTP ${req.method} ${req.url}`); error = { message: "rsx mock: unknown endpoint" }; }
      else if (params.service === "common" && params.method === "authenticate") { calls.push({ key: "common.authenticate" }); result = 2; }
      else if (params.service === "object" && params.method === "execute_kw") {
        const [db, , , model, method, args = [], kwargs = {}] = params.args || [];
        if (db !== "kozmandb") unknown.push(`execute_kw against database ${JSON.stringify(db)}`);
        result = execute(model, method, args, kwargs);
        if (result && typeof result === "object" && !Array.isArray(result) && result.__rsxError) { error = { message: result.__rsxError }; result = null; }
      } else { unknown.push(`jsonrpc ${params.service}.${params.method}`); error = { message: "rsx mock: unknown service call" }; }
    } catch (e) { unknown.push(`unparseable request: ${e.message}`); error = { message: "rsx mock: bad request" }; }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(error ? { jsonrpc: "2.0", id, error: { code: 200, message: error.message, data: { message: error.message } } } : { jsonrpc: "2.0", id, result }));
  });
});
mock.on("clientError", (e, s) => { try { s.destroy(); } catch {} });

// ── tree copies, stores, boots ──────────────────────────────────────────────────────────────────────
const cleanups = [];
const live = new Set(); // stop() of every server still running
async function portFree(port) {
  return new Promise((resolve) => { const s = net.createServer(); s.once("error", () => resolve(false)); s.listen(port, "127.0.0.1", () => s.close(() => resolve(true))); });
}
function treeCopy(src, label) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `rsx-${label}-`));
  cleanups.push({ kind: "tree", dir });
  for (const rel of ["server", "shared"]) fs.cpSync(path.join(src, rel), path.join(dir, rel), { recursive: true });
  for (const f of ["package.json", "package-lock.json"]) if (fs.existsSync(path.join(src, f))) fs.copyFileSync(path.join(src, f), path.join(dir, f));
  execFileSync("cmd", ["/c", "mklink", "/J", path.join(dir, "node_modules"), fs.realpathSync(path.join(src, "node_modules"))], { stdio: "ignore" });
  return dir;
}
function removeTreeCopy(dir) {
  const nm = path.join(dir, "node_modules");
  try { execFileSync("cmd", ["/c", "rmdir", nm], { stdio: "ignore" }); } catch {}
  if (fs.existsSync(nm)) { console.error(`LEFT IN PLACE (junction still present, not deleting through it): ${dir}`); return false; }
  fs.rmSync(dir, { recursive: true, force: true });
  return true;
}
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
function seedStore(scen) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), `rsx-data-${scen}-`));
  cleanups.push({ kind: "scratch", dir: scratch });
  const data = path.join(scratch, "data"), sessions = path.join(scratch, "sessions");
  fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(sessions, { recursive: true });
  const now = new Date().toISOString();
  const hourAgo = new Date(Date.now() - 3600000).toISOString();
  fs.writeFileSync(path.join(data, "accounts.json"), JSON.stringify(ROSTER.map((a) => ({
    id: a.id, name: a.name, email: a.email, role: a.title, position: a.title, roleKey: a.roleKey, roleTemplateKey: a.tpl,
    companyId: a.companyId, allowedPages: null, clientId: null, capabilities: [], capabilityOverrides: { allow: [], deny: [] },
    status: "active", passwordHash: PASSWORD_HASH, createdAt: now, invitedBy: "rsx", rosterListed: a.rosterListed,
  })), null, 1));
  fs.copyFileSync(ROLES_FIXTURE, path.join(data, "roles.json"));
  fs.writeFileSync(path.join(data, "role-migrations.json"), JSON.stringify(LEDGER, null, 1));
  fs.writeFileSync(path.join(data, "account-sequence.json"), JSON.stringify({ highWater: Math.max(...ROSTER.map((a) => a.id)) }));
  const note = (id, type, audience, extra, message) => ({ id, type, message, taskId: null, projectId: null, audience, targetUser: null,
    targetAccountId: null, dedupeKey: null, createdAt: hourAgo, read: false, ...extra });
  fs.writeFileSync(path.join(data, "notifications.json"), JSON.stringify([
    note(N.A1, "approval_requested", "managers", { taskId: T1 }, "Approval needed: \"RSX VAT return\" submitted by Hester Hartley"),
    note(N.A2, "approval_requested", "managers", { taskId: T2 }, "Approval needed: \"RSX Payroll\" submitted by Harlan Ingram"),
    note(N.A3, "approval_requested", "managers", { taskId: T3 }, "Approval needed: \"RSX Bookkeeping\" submitted by Kester Oakes"),
    ...PROJECTS.map((pid) => note(V[pid], "notice", "all", { projectId: pid }, `RSX scope probe for project ${pid}`)),
    // Round 4: the shape the CRM's push sites write (audience "all", addressed by account id; the PM notice carries its project).
    ...(WITH_CRM.has(scen) ? CRM_PLANTED.map((p) => note(p.id, p.type, "all",
      { targetAccountId: p.target, projectId: p.projectId, dedupeKey: `rsx:${p.type}:${p.target}` }, `RSX ${p.type} notice for account ${p.target}`)) : []),
  ], null, 1));
  if (WITH_CRM.has(scen)) {
    fs.writeFileSync(path.join(data, "crm-records.json"), JSON.stringify([{ kind: "client", id: CRM_CLIENT_ID, companyId: 1, name: CRM_CLIENT_NAME,
      nameKey: CRM_CLIENT_KEY, dubai: false, clientHandlerAccountId: 17, odooPartnerId: null, archived: false, version: 1,
      createdAt: hourAgo, createdByAccountId: 1, updatedAt: hourAgo, updatedByAccountId: 1 }], null, 1));
    fs.writeFileSync(path.join(data, "crm-sequence.json"), JSON.stringify({ highWater: CRM_CLIENT_ID }));
    // One CRM delivery row (origin "crm"): its Project Manager is STORED on the row (round 4a, C5), with no lead to look up.
    fs.writeFileSync(path.join(data, "engagements.json"), JSON.stringify([{ id: 31, origin: "crm", crmEngagementId: 41, projectId: P5,
      companyId: 1, clientId: 9000 + P5, templateId: `tpl_${crypto.randomBytes(16).toString("hex")}`, service: "RSX CRM Service",
      projectMarker: `rsx-crm-${RUN}`, managerId: uidOf(14), projectManagerAccountId: 14, type: "retainer", cadence: "monthly",
      termStart: "2026-01", durationMonths: 12, durationConfirmed: true, closingOffsetDays: 7, generatedPeriods: [], status: "active",
      createdAt: now, lastRun: null }], null, 1));
  }
  if (WITH_ENGAGEMENTS.has(scen)) {
    const eng = (id, projectId, leadId, companyId) => ({ id, leadId, projectId, companyId, clientName: `RSX Client ${projectId}`, clientId: 9000 + projectId,
      service: "Bookkeeping", managerId: null, type: "retainer", cadence: "monthly", termStart: "2026-01", durationMonths: 12, durationConfirmed: true,
      closingOffsetDays: 7, generatedPeriods: [], status: "active", createdAt: now, lastRun: null });
    // P7's engagement is STORED as Kozman (1) although Odoo says the project is Benchmark (2).
    fs.writeFileSync(path.join(data, "engagements.json"), JSON.stringify([
      eng(1, P1, 9001, 1), eng(2, P2, 9002, 1), eng(4, P4, 9004, 2), eng(5, P5, 9005, 1), eng(6, P6, 9006, null), eng(7, P7, 9007, 1),
    ], null, 1));
  }
  if (WITH_WORKFLOWS.has(scen)) {
    const wf = (leadId, companyId, pm) => ({ leadId, companyId, projectManagerAccountId: pm, clientHandlerAccountId: 17,
      projectManagerAssignmentVersion: 1, updatedAt: now });
    fs.writeFileSync(path.join(data, "crm-workflows.json"), JSON.stringify([
      wf(9001, 1, 13), wf(9002, 1, 7), wf(9004, 2, 25), wf(9005, 1, 14), wf(9006, 1, 13), wf(9007, 1, 13),
    ], null, 1));
    // Ticket 1866: a closing's Project Manager now comes from the NEW CRM's delivery row for the same client
    // (crmPmForClosing), never from crm-workflows.json (absent in production). So each workflow above has its CRM
    // delivery row, as production would after the handover: same client (9000 + project), the workflow's company and
    // Project Manager, no project of its own yet (pending), ongoing so it covers every month the scenarios use.
    const crmRow = (id, projectId, companyId, pm) => ({ id, origin: "crm", crmEngagementId: 100 + id, clientName: `RSX Client ${projectId}`,
      clientId: 9000 + projectId, service: "Bookkeeping", templateId: "tpl_rsx", managerId: null, projectManagerAccountId: pm, companyId,
      type: "retainer", cadence: "monthly", termStart: "2026-01", ongoing: true, durationMonths: null, durationConfirmed: true,
      closingOffsetDays: 7, projectId: null, generatedPeriods: [], status: "pending", createdAt: now, lastRun: null });
    const withCrm = JSON.parse(fs.readFileSync(path.join(data, "engagements.json"), "utf8"));
    fs.writeFileSync(path.join(data, "engagements.json"), JSON.stringify([...withCrm,
      crmRow(41, P1, 1, 13), crmRow(42, P2, 1, 7), crmRow(44, P4, 2, 25), crmRow(45, P5, 1, 14), crmRow(46, P6, 1, 13), crmRow(47, P7, 1, 13),
    ], null, 1));
  }
  return { scratch, data, sessions };
}
function serverEnv(store, extra = {}) {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (/^(ODOO|SMTP|MAIL|EMAIL|AZURE|ADMIN|SESSION|ROLE_SPLIT|UID17|AUTO_MONTHLY|DOTENV|API_PORT|PORT|DATA_DIR|NODE_ENV|APP_BASE_URL|INTERNAL_EMAIL|TMP|TEMP|TMPDIR)$/i.test(k)) continue;
    if (/^(ODOO_|SMTP_|MAIL_|AZURE_|ADMIN_|SESSION_|ROLE_SPLIT|UID17|AUTO_MONTHLY|DOTENV_|CRM_)/i.test(k)) continue;
    env[k] = v;
  }
  // Round 4: CRM_ROLLOUT is PINNED, never inherited (every CRM_* variable of the shell is dropped above). Under "admin" the
  // server hides the six CRM keys from everyone but the Administrator and suppresses the CRM's notifications.
  return { ...env, DATA_DIR: store.data, SESSION_DIR: store.sessions, API_PORT: String(PORT), NODE_ENV: "development",
    TMPDIR: store.scratch, TMP: store.scratch, TEMP: store.scratch, DOTENV_CONFIG_PATH: path.join(store.scratch, "absent.env"),
    ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${MOCK_PORT}/rsx`), ODOO_DB: "kozmandb", ODOO_USERNAME: SECRETS.user, ODOO_PASSWORD: SECRETS.pw, ODOO_API_KEY: SECRETS.key,
    SESSION_SECRET: SECRETS.session, APP_BASE_URL: "https://rsx.example.test", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
    AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
    AZURE_CLIENT_SECRET: SECRETS.azure, AZURE_REDIRECT_URI: `${ORIGIN}/auth/callback`,
    UID1723_KOZMAN_COMPANY_ID: "1", UID1723_BENCHMARK_COMPANY_ID: "2", ...rosterEnv(store.data), ROLE_SPLIT_APPLY: "", AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false",
    ...extra, CRM_ROLLOUT: "all" };
}
let xff = 0;
async function api(cookie, method, url, body, headers = {}) {
  const r = await fetch(`${API}${url}`, { method, headers: { "Content-Type": "application/json", Cookie: cookie || "", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body) });
  let json = null; try { json = await r.json(); } catch {}
  return { status: r.status, json, cookie: (r.headers.get("set-cookie") || "").split(";")[0] };
}
// Round 4: the CRM's routes live under /integrations/crm.
async function crm(cookie, method, url, body) {
  const r = await fetch(`${ORIGIN}/integrations/crm${url}`, { method, headers: { "Content-Type": "application/json", Cookie: cookie || "" },
    body: body === undefined ? undefined : JSON.stringify(body) });
  let json = null; try { json = await r.json(); } catch {}
  return { status: r.status, json };
}
async function signIn(accountId) {
  xff += 1;
  const a = byId.get(accountId);
  const r = await api("", "POST", "/signin", { email: a.email, password: PW }, { "X-Forwarded-For": `10.${(xff >> 16) & 255}.${(xff >> 8) & 255}.${xff & 255}` });
  return { status: r.status, cookie: r.status === 200 ? r.cookie : "" };
}
async function boot(dir, store, extraEnv, label) {
  for (let i = 0; i < 20 && !(await portFree(PORT)); i += 1) await sleep(250);
  if (!(await portFree(PORT))) throw new Error(`${label}: port ${PORT} is held by another process; the server answering it would not be ours`);
  const srv = spawn(process.execPath, ["server/index.js"], { cwd: dir, env: serverEnv(store, extraEnv), stdio: ["ignore", "pipe", "pipe"] });
  let logs = ""; srv.stdout.on("data", (d) => (logs += d)); srv.stderr.on("data", (d) => (logs += d));
  const stop = async () => {
    live.delete(stop);
    if (srv.exitCode === null && srv.signalCode === null) {
      srv.kill();
      await new Promise((r) => { const t = setTimeout(r, 5000); srv.once("exit", () => { clearTimeout(t); r(); }); });
    }
    for (let i = 0; i < 20 && !(await portFree(PORT)); i += 1) await sleep(250);
  };
  live.add(stop);
  let up = false;
  for (let i = 0; i < 200 && srv.exitCode === null; i += 1) {
    try { const r = await fetch(`${API}/me`); if (r.status === 401 || r.ok) { up = true; break; } } catch {}
    await sleep(250);
  }
  if (!up || /EADDRINUSE/.test(logs)) { await stop(); throw new Error(`${label}: the server did not come up on :${PORT}${LF}${lines(logs).slice(-25).join(LF)}`); }
  // PROVE IT IS OURS: this run's Administrator signs in and /me names it.
  const s = await signIn(1);
  const me = s.cookie ? await api(s.cookie, "GET", "/me") : { status: s.status, json: null };
  const ours = me.status === 200 && me.json?.account?.name === "RSX Administrator" && me.json?.account?.email === byId.get(1).email;
  if (!ours) { await stop(); throw new Error(`${label}: the server on :${PORT} is not ours (sign-in ${s.status}, /me ${me.status} ${me.json?.account?.email || ""})`); }
  // Round 4: the pin is checked, not assumed. A tree that has the CRM must say it booted with rollout=all.
  if (fs.readFileSync(path.join(dir, "server", "index.js"), "utf8").includes("CRM_ROLLOUT") && !/\[crm\] rollout=all/.test(logs)) {
    await stop(); throw new Error(`${label}: the CRM did not boot with rollout=all (CRM_ROLLOUT pin not in effect)`);
  }
  return { logs: () => logs, stop, adminCookie: s.cookie, ours: `ours: ${me.json.account.name} <${me.json.account.email === byId.get(1).email ? "this run" : "other"}>` };
}
const splitLines = (logs) => lines(logs).filter((l) => l.startsWith("[role-split]"));

// ── measurement helpers ─────────────────────────────────────────────────────────────────────────────
async function collect() {
  const out = new Map();
  for (const a of ROSTER) {
    const s = await signIn(a.id);
    if (s.status !== 200) { out.set(a.id, { signin: s.status, ids: null }); continue; }
    const r = await api(s.cookie, "GET", "/notifications");
    if (r.status !== 200 || !Array.isArray(r.json?.notifications)) throw new Error(`GET /notifications as #${a.id} answered ${r.status}`);
    if (r.json.notifications.length >= 50) throw new Error(`#${a.id} sees 50 rows: the tray cap would hide rows from this measurement`);
    out.set(a.id, { signin: 200, ids: new Set(r.json.notifications.map((n) => Number(n.id))) });
  }
  return out;
}
const recipients = (col, nid) => ROSTER.filter((a) => col.get(a.id)?.ids?.has(Number(nid))).map((a) => a.id);
const isClosing = (r) => r.type === "closing_overdue" || r.type === "closing_due";
function closingRowsFor(disk, pid) {
  const closing = disk.filter(isClosing);
  // BASE writes aggregate rows with no project; each of them concerns every project, so they stand for pid there.
  return closing.some((r) => r.projectId) ? closing.filter((r) => Number(r.projectId) === pid) : closing;
}
// Distinct "recipients / manager-on-disk [/ project]" across the given rows.
function describe(rowsIn, col, { manager = true, project = false } = {}) {
  if (!rowsIn.length) return "no rows";
  const parts = rowsIn.map((r) => [fmt(recipients(col, r.id)), ...(manager ? [r.closingManagerAccountId ?? "-"] : []), ...(project ? [r.projectId ?? "-"] : [])].join(" / "));
  return [...new Set(parts)].join(" | ");
}
const scopeGot = (col, scope) => Object.keys(scope).map((pid) => `P${pid - 500}:${fmt(recipients(col, V[pid]))}`).join(" ");
const scopeWant = (scope) => Object.keys(scope).map((pid) => `P${pid - 500}:${fmt(scope[pid])}`).join(" ");
async function scan(b) {
  const before = calls.filter((c) => c.key === "project.milestone.search_read").length;
  const r = await api(b.adminCookie, "POST", "/closings/scan", {});
  const after = calls.filter((c) => c.key === "project.milestone.search_read").length;
  return `${r.status} / ${after - before} milestone search_read`;
}

// ── scenarios ───────────────────────────────────────────────────────────────────────────────────────
const BASE_APPROVALS = {};
async function driveS1(v, b, store) {
  const S = "S1";
  const disk = () => readJson(path.join(store.data, "notifications.json")) || [];
  const acc = await api(b.adminCookie, "GET", "/accounts");
  const activeHolders = (acc.json?.accounts || []).filter((a) => a.status === "active" && (a.resolvedCapabilities || []).includes("receiveApprovalNotices")).map((a) => a.id);
  const allHolders = (acc.json?.accounts || []).filter((a) => (a.resolvedCapabilities || []).includes("receiveApprovalNotices")).map((a) => a.id);
  // Round 2: EVERY account, whatever its status (round 1 filtered on "active", so the disabled #16 hid there).
  check(v, S, "A.holders", "NEW", "ALL accounts, any status, resolving receiveApprovalNotices (GET /accounts as the Administrator) = today's recipients by name (manager/admin/ceo/coo/cfo: 1,13,14,17,18,25) + Evander; never #16",
    fmt([1, 2, 13, 14, 17, 18, 25]), fmt(allHolders), `active holders: ${fmt(activeHolders)}; #16 status ${(acc.json?.accounts || []).find((a) => a.id === 16)?.status ?? "?"}; /accounts ${acc.status}`);
  // Round 2: the one-shot migration grants the capability to exactly the stored coo row (read from disk).
  {
    const rolesDisk = readJson(path.join(store.data, "roles.json")) || [];
    const ledger = readJson(path.join(store.data, "role-migrations.json")) || [];
    const holds = (r) => Array.isArray(r?.actions) && r.actions.includes("receiveApprovalNotices");
    const legacy = rolesDisk.filter((r) => !(r?.positionOf && typeof r.positionOf === "object"));
    const nonFull = legacy.filter((r) => !["admin", "ceo"].includes(r.key) && holds(r)).map((r) => r.key).sort();
    const full = legacy.filter((r) => ["admin", "ceo"].includes(r.key) && holds(r)).map((r) => r.key).sort();
    const positionHolders = rolesDisk.filter((r) => r?.positionOf && holds(r)).map((r) => r.key);
    const migLine = lines(b.logs()).find((l) => l.includes("receiveApprovalNotices granted")) || "(no migration line in this boot's log)";
    check(v, S, "R.coo", "NEW", "roles.json on disk: the legacy rows other than admin/ceo holding receiveApprovalNotices are exactly coo (the migration); admin and ceo hold it (full-access repair); the ledger records 2026-09-receive-approval-notices",
      "coo | admin,ceo | ledger yes", `${nonFull.join(",") || "none"} | ${full.join(",") || "none"} | ledger ${ledger.includes("2026-09-receive-approval-notices") ? "yes" : "no"}`,
      `hr_head row holds it: ${holds(legacy.find((r) => r.key === "hr_head"))}; position rows holding it: ${positionHolders.join(",") || "none"}; log: ${migLine.trim().slice(0, 120)}`);
  }
  const col = await collect();
  check(v, S, "F.scope", "FIXTURE", "scope probes V1..V7 (audience all, one per project) reach exactly who can see each project",
    scopeWant(SCOPE_S1), scopeGot(col, SCOPE_S1));
  const got = { 1: recipients(col, N.A1), 2: recipients(col, N.A2), 3: recipients(col, N.A3) };
  check(v, S, "A.T1", "NEW", "approval N1 (T1, project P1) reaches exactly today's recipients + Evander (#3 Sr. Tax Associate and Monique #15, roleKey operations, SEE P1 and must not get it)",
    fmt([1, 2, 13, 17, 18]), fmt(got[1]), `P1 seen by ${fmt(recipients(col, V[P1]))}`);
  check(v, S, "A.T2", "NOREG", "approval N2 (T2, project P2; Evander cannot see it, Harlan can) reaches exactly {1,14,17,18}", fmt([1, 14, 17, 18]), fmt(got[2]));
  check(v, S, "A.T3", "NOREG", "approval N3 (T3, Benchmark P3; Kester sees it) reaches exactly {1}", fmt([1]), fmt(got[3]));
  if (v === "BASE") Object.assign(BASE_APPROVALS, got);
  const vsets = { 1: recipients(col, V[P1]), 2: recipients(col, V[P2]), 3: recipients(col, V[P3]) };
  const deltaWant = [1, 2, 3].map((k) => `N${k}:${BASE_APPROVALS[k] ? fmt([...BASE_APPROVALS[k], ...(vsets[k].includes(2) ? [2] : [])]) : "base-not-measured"}`).join(" ");
  check(v, S, "A.delta", "NEW", "every approval reaches BASE's measured recipients plus Evander where Evander can see the project (on BASE the N2/N3 parts compare BASE with itself; on the change it restates A.T1-A.T3)",
    deltaWant, [1, 2, 3].map((k) => `N${k}:${fmt(got[k])}`).join(" "), `Evander in V1/V2/V3: ${[1, 2, 3].map((k) => vsets[k].includes(2)).join("/")}`);
  check(v, S, "F.scan", "FIXTURE", "the Administrator's POST /closings/scan runs against the mock", "200 / 1 milestone search_read", await scan(b));
  const d = disk(); const col2 = await collect();
  const closing = d.filter(isClosing);
  check(v, S, "C.a", "NOREG*", "(a) no engagements, no crm-workflows.json: every closing row reaches exactly the Administrator",
    "1", describe(closing, col2, { manager: false }), `${closing.length} closing row(s)`);
  check(v, S, "C.d", "NEW", "(d) the closing rows on disk are one per project and type (P1 has TWO overdue milestones: still one row), each carrying its projectId",
    ["closing_due:501", "closing_due:503", ...PROJECTS.map((p) => `closing_overdue:${p}`)].sort().join(" "),
    closing.map((r) => `${r.type}:${r.projectId ?? "none"}`).sort().join(" "));
  check(v, S, "C.a.disk", "NOREG*", "(a) every closing row on disk names no Project Manager", "-",
    [...new Set(closing.map((r) => r.closingManagerAccountId ?? "-"))].join(",") || "no rows");
  return b;
}
// S1e (round 2): engagements.json present, NO crm-workflows.json — the production shape. Closings reach the
// Administrator only: the missing-workflow branch of the PM lookup is reached here (S1 has no engagements at all).
async function driveS1e(v, b, store) {
  const S = "S1e";
  const disk = () => readJson(path.join(store.data, "notifications.json")) || [];
  check(v, S, "F.scan", "FIXTURE", "the Administrator's POST /closings/scan runs against the mock", "200 / 1 milestone search_read", await scan(b));
  const before = new Set(disk().map((r) => r.id));
  const close = await api(b.adminCookie, "POST", "/milestones/8011/close", {});
  const d = disk(); const col = await collect();
  check(v, S, "F.scope", "FIXTURE", "scope probes V1..V7 (no workflow file: no CRM PM path)", scopeWant(SCOPE_S1), scopeGot(col, SCOPE_S1));
  const closing = d.filter(isClosing);
  check(v, S, "C.a", "NOREG*", "engagements present, NO crm-workflows.json: every closing row reaches exactly the Administrator",
    "1", describe(closing, col, { manager: false }), `${closing.length} closing row(s); Hester sees P1: ${recipients(col, V[P1]).includes(13)}; Evander sees P1: ${recipients(col, V[P1]).includes(2)}`);
  check(v, S, "C.a.disk", "NOREG*", "engagements present, NO crm-workflows.json: every closing row on disk names no Project Manager", "-",
    [...new Set(closing.map((r) => r.closingManagerAccountId ?? "-"))].join(",") || "no rows");
  const added = d.filter((x) => !before.has(x.id) && x.type === "milestone_closed");
  check(v, S, "M.P1", "NOREG*", "engagements present, NO workflow: closing P1's milestone -> the milestone_closed row reaches exactly {1} and names nobody", "1 / -",
    added.length === 1 ? describe(added, col) : `no single row (close ${close.status}, ${added.length} added)`, `close ${close.status}; project on the row: ${added[0]?.projectId ?? "-"}`);
  return b;
}
async function driveS2(v, b, store, dir, env) {
  const S = "S2";
  const disk = () => readJson(path.join(store.data, "notifications.json")) || [];
  check(v, S, "F.scan", "FIXTURE", "the Administrator's POST /closings/scan runs against the mock", "200 / 1 milestone search_read", await scan(b));
  const d1 = disk(); const col1 = await collect();
  check(v, S, "F.scope", "FIXTURE", "scope probes V1..V7 reach exactly who can see each project (CRM PM path included)", scopeWant(SCOPE_S2), scopeGot(col1, SCOPE_S2));
  check(v, S, "C.b.P1", "NEW", "(b) P1's closing rows reach exactly {Administrator, Hester} and name Hester (13) on disk (Evander, #3, Fenwick, Monique, Dorrit, Halden also see P1)", "1,13 / 13", describe(closingRowsFor(d1, P1), col1),
    `${closingRowsFor(d1, P1).length} row(s); P1 seen by ${fmt(recipients(col1, V[P1]))}`);
  check(v, S, "C.b.P5", "NEW", "(b) P5's closing rows reach exactly {Administrator, Alder Fenwick} and name 14: not cross-delivered to Hester, who SEES P5 (T5)", "1,14 / 14",
    describe(closingRowsFor(d1, P5), col1), `${closingRowsFor(d1, P5).length} row(s); P5 seen by ${fmt(recipients(col1, V[P5]))}`);
  check(v, S, "C.b.P3", "NOREG*", "(b) P3's closing rows (no engagement, no PM) reach exactly {1} and name nobody (can fail only by widening to P3's viewer Kester)", "1 / -", describe(closingRowsFor(d1, P3), col1),
    `${closingRowsFor(d1, P3).length} row(s)`);
  check(v, S, "C.c.P2", "NOREG*", "(c) P2's PM Harlan lacks signoffMonthlyClosing (but sees P2): its rows reach exactly {1}, name nobody", "1 / -",
    describe(closingRowsFor(d1, P2), col1), `Harlan sees P2: ${recipients(col1, V[P2]).includes(7)}`);
  check(v, S, "C.c.P4", "NOREG*", "(c) P4's PM #25 has no company (so is in no project's company), holds signoffMonthlyClosing and SEES P4: rows reach exactly {1} and name nobody (both halves can fail)", "1 / -",
    describe(closingRowsFor(d1, P4), col1), `#25 sees P4: ${recipients(col1, V[P4]).includes(25)}`);
  check(v, S, "C.c.P7", "NOREG*", "(c) P7 is Benchmark in Odoo; its engagement is STORED as Kozman = PM Hester's company: rows name nobody ON DISK (discriminating half) and reach {1} (control half: Hester cannot see a Benchmark project)", "1 / -",
    describe(closingRowsFor(d1, P7), col1), `Hester sees P7: ${recipients(col1, V[P7]).includes(13)}`);
  const n1 = d1.length;
  await scan(b);
  const d2 = disk();
  check(v, S, "C.f", "NEW", "(f) a second scan the same day adds no row", "+0 rows", `+${d2.length - n1} rows`,
    `closing rows ${d1.filter(isClosing).length} -> ${d2.filter(isClosing).length}`);
  const closeOne = async (mid) => {
    const before = new Set(disk().map((r) => r.id));
    const r = await api(b.adminCookie, "POST", `/milestones/${mid}/close`, {});
    const added = disk().filter((x) => !before.has(x.id) && x.type === "milestone_closed");
    return { status: r.status, row: added.length === 1 ? added[0] : null, added: added.length };
  };
  const mP1 = await closeOne(8011); const mP3 = await closeOne(8031);
  const col2 = await collect();
  check(v, S, "M.P1", "NEW", "closing P1's milestone: the milestone_closed row reaches exactly {1,13}, names 13, carries P1", "1,13 / 13 / 501",
    mP1.row ? describe([mP1.row], col2, { project: true }) : `no row (close ${mP1.status}, ${mP1.added} added)`, `close ${mP1.status}`);
  check(v, S, "M.P3", "NOREG*", "closing P3's milestone: the milestone_closed row reaches exactly {1}, names nobody (can fail only by widening to Kester)", "1 / -",
    mP3.row ? describe([mP3.row], col2) : `no row (close ${mP3.status}, ${mP3.added} added)`, `close ${mP3.status}; project on the row: ${mP3.row?.projectId ?? "-"}`);
  // (e) RESTART on the same store.
  await b.stop();
  const b2 = await boot(dir, store, env, `${v} S2 restart`);
  check(v, S, "F.ours.restart", "FIXTURE", "after the restart the server answering is ours", "ours: RSX Administrator <this run>", b2.ours,
    splitLines(b2.logs()).join(" ").slice(0, 160));
  const col3 = await collect(); const d5 = disk();
  const p1Rows = [...closingRowsFor(d5, P1), ...(mP1.row ? d5.filter((r) => r.id === mP1.row.id) : [])];
  check(v, S, "C.e", "NEW", "(e) after a restart, P1's closing rows and its milestone_closed row still reach exactly {1,13}", "1,13",
    describe(p1Rows, col3, { manager: false }), `${p1Rows.length} row(s); Hester sees P1: ${recipients(col3, V[P1]).includes(13)}`);
  const n5 = d5.length;
  const sc3 = await scan(b2);
  const d6 = disk();
  check(v, S, "C.f2", "NEW", "(f) a scan after the restart, same day, adds no row", "+0 rows", `+${d6.length - n5} rows`, `scan ${sc3}`);
  // Round 1 PROBE, round 2 NEW: the PM who signs P6's closing off (engagement stored without a company) is the one notified.
  const hester = await signIn(13);
  const so = await api(hester.cookie, "POST", "/closing-signoffs", { projectId: P6, milestoneId: 8061, companyId: 1, clientId: 9000 + P6,
    period: OVERDUE.slice(0, 7), answers: ["rsx answer one", "rsx answer two", "rsx answer three"] });
  check(v, S, "P.P6", "NEW", "Hester signs P6's closing off (its CRM PM; engagement stored with companyId null; the PROJECT is Kozman in Odoo) and P6's closing rows reach {1,13} naming 13",
    "signoff 201; 1,13 / 13", `signoff ${so.status}; ${describe(closingRowsFor(d5, P6), col3)}`, so.json?.error || "");
  // Round 2: the refusing side of the same agreement. P7's engagement says Kozman, Odoo says Benchmark: the
  // sign-off route refuses Hester, and the notice names nobody.
  const so7 = await api(hester.cookie, "POST", "/closing-signoffs", { projectId: P7, milestoneId: 8071, companyId: 1, clientId: 9000 + P7,
    period: OVERDUE.slice(0, 7), answers: ["rsx answer one", "rsx answer two", "rsx answer three"] });
  check(v, S, "P.P7", "NOREG*", "Hester's sign-off of P7 as Kozman (the engagement's stored company) is refused by the sign-off route (Odoo: Benchmark), and P7's rows name nobody: the two facts agree",
    "signoff 400; 1 / -", `signoff ${so7.status}; ${describe(closingRowsFor(d5, P7), col3)}`, so7.json?.error || "");
  return b2;
}
// S2r (round 2): the S2 store; the project-company read is refused during the first scan. Decision 4: a failed
// read names nobody (Administrator only), never falls back to the engagement's stored company.
async function driveS2r(v, b, store) {
  const S = "S2r";
  const disk = () => readJson(path.join(store.data, "notifications.json")) || [];
  refuseCompanyRead = true;
  let sc;
  try { sc = await scan(b); } finally { refuseCompanyRead = false; }
  check(v, S, "F.scan", "FIXTURE", "the Administrator's POST /closings/scan runs against the mock", "200 / 1 milestone search_read", sc);
  check(v, S, "F.fail", "FIXTURE", "project-company reads the mock refused during the scan (BASE makes none; the change makes one)",
    v === "BASE" ? "0 refused" : "1 refused", `${refusedReads.length} refused`, refusedReads.join(" || "));
  const d1 = disk(); const col = await collect();
  check(v, S, "F.scope", "FIXTURE", "scope probes V1..V7 (CRM PM path included)", scopeWant(SCOPE_S2), scopeGot(col, SCOPE_S2));
  const closing = d1.filter(isClosing);
  check(v, S, "C.r", "NOREG*", "after the project-company read FAILED, every closing row names nobody and reaches exactly {1} (Hester sees P1/P6, Fenwick sees P5)",
    "1 / -", describe(closing, col), `${closing.length} closing row(s); Hester sees P1: ${recipients(col, V[P1]).includes(13)}; Fenwick sees P5: ${recipients(col, V[P5]).includes(14)}`);
  // Round 3: the SAME day, Odoo healthy again, a second scan must reach P1's Project Manager (Hester).
  const beforeRec = new Set(disk().map((r) => r.id));
  const scRec = await scan(b);
  const addedRec = disk().filter((x) => !beforeRec.has(x.id) && isClosing(x) && Number(x.projectId) === P1);
  const colRec = await collect();
  check(v, S, "C.rec", "NEW", "after the FAILED read, a same-day re-scan with Odoo healthy reaches P1's Project Manager (Hester); the earlier Administrator-only row does not swallow it",
    "1,13 / 13", addedRec.length ? describe(addedRec, colRec) : "no new P1 row", `re-scan ${scRec}; ${addedRec.length} new P1 row(s)`);
  // Round 2b: the other writer of closing notices (POST /milestones/:id/close) under the same refused read.
  const before = new Set(disk().map((r) => r.id)); const refusedBefore = refusedReads.length;
  refuseCompanyRead = true;
  let close;
  try { close = await api(b.adminCookie, "POST", "/milestones/8011/close", {}); } finally { refuseCompanyRead = false; }
  check(v, S, "F.fail2", "FIXTURE", "project-company reads the mock refused during the milestone close (BASE makes none; the change makes one)",
    v === "BASE" ? "0 refused" : "1 refused", `${refusedReads.length - refusedBefore} refused`, `close ${close.status}; ${refusedReads.slice(refusedBefore).join(" || ")}`);
  const added = disk().filter((x) => !before.has(x.id) && x.type === "milestone_closed");
  const col2 = await collect();
  check(v, S, "M.r", "NOREG*", "after the project-company read FAILED, closing P1's milestone: the milestone_closed row names nobody and reaches exactly {1} (Hester sees P1)", "1 / -",
    added.length === 1 ? describe(added, col2) : `no single row (close ${close.status}, ${added.length} added)`,
    `close ${close.status}; project on the row: ${added[0]?.projectId ?? "-"}; Hester sees P1: ${recipients(col2, V[P1]).includes(13)}`);
  return b;
}
async function driveS3(v, b, store) {
  const S = "S3";
  const disk = () => readJson(path.join(store.data, "notifications.json")) || [];
  const diskStatus = (id) => (readJson(path.join(store.data, "accounts.json")) || []).find((a) => a.id === id)?.status ?? "absent";
  const off = await api(b.adminCookie, "POST", "/accounts/13/status", { status: "disabled", reason: "rsx suite" });
  const s = await signIn(13);
  check(v, S, "C.c.disabled.status", "NEW", "POST /accounts/13/status disabled: Hester is disabled on disk and her sign-in is refused",
    "disabled/signin 401", `${diskStatus(13)}/signin ${s.status}`, `route ${off.status}`);
  check(v, S, "F.scan", "FIXTURE", "the Administrator's POST /closings/scan runs against the mock", "200 / 1 milestone search_read", await scan(b));
  const d1 = disk();
  const on = await api(b.adminCookie, "POST", "/accounts/13/status", { status: "active" });
  const col = await collect();
  check(v, S, "F.scope", "FIXTURE", "scope probes V1..V7 (Hester switched back on sees P1, P5 and P6 again)", scopeWant(SCOPE_S2), scopeGot(col, SCOPE_S2));
  check(v, S, "C.c.disabled", "NOREG*", "(c) P1's rows written while its PM was disabled name nobody and reach exactly {1}, measured after she is switched back on (and with Evander, #3, Fenwick, Monique, Dorrit, Halden seeing P1)",
    "1 / -", describe(closingRowsFor(d1, P1), col), `switch-on ${on.status}; Hester now ${diskStatus(13)}, sees P1: ${recipients(col, V[P1]).includes(13)}`);
  return b;
}
async function driveS4(v, b, store) {
  const S = "S4";
  const diskStatus = (id) => (readJson(path.join(store.data, "accounts.json")) || []).find((a) => a.id === id)?.status ?? "absent";
  const d0 = diskStatus(16); const s0 = await signIn(16);
  let got = `before: ${d0}/${s0.status}`;
  let want = "before: active/200";
  if (v === "SPLIT") {
    const on = await api(b.adminCookie, "POST", "/accounts/16/status", { status: "active" });
    const s1 = await signIn(16);
    got += `; after switch-on: ${diskStatus(16)}/${s1.status}`;
    want = "before: disabled/401; after switch-on: active/200";
    if (on.status !== 200) got += ` (route ${on.status})`;
  }
  check(v, S, "D.disabled", "FIXTURE", "#16's state: BASE/UNSPLIT active; SPLIT disabled by the plan, then switched back on by the Administrator", want, got);
  const col = await collect();
  check(v, S, "D.scope", "FIXTURE", "#16 is on T1 and can see P1 (it is in V1)", "yes", recipients(col, V[P1]).includes(16) ? "yes" : "no", `V1: ${fmt(recipients(col, V[P1]))}`);
  check(v, S, "D.A", "NOREG", "#16, able to see P1, does NOT receive approval N1 (it does not today; SPLIT: after the Administrator switches it back on) [round-1 PROBE]", "no",
    recipients(col, N.A1).includes(16) ? "yes" : "no", `N1 reaches ${fmt(recipients(col, N.A1))}`);
  const acc = await api(b.adminCookie, "GET", "/accounts");
  const a16 = (acc.json?.accounts || []).find((a) => a.id === 16);
  check(v, S, "D.caps", "NOREG", "GET /accounts as the Administrator: #16's resolvedCapabilities lack receiveApprovalNotices (SPLIT: after switch-on)", "no",
    !a16 ? `#16 absent (/accounts ${acc.status})` : (a16.resolvedCapabilities || []).includes("receiveApprovalNotices") ? "yes" : "no",
    `#16 status ${a16?.status ?? "?"}, ${(a16?.resolvedCapabilities || []).length} capabilities`);
  return b;
}
// S5 (round 4): the CRM live (rollout=all) on the S1 store, with a CRM client, one CRM delivery row (P5, PM #14) and the four
// planted CRM notifications. The CRM's own notifications reach exactly their target before and after the apply; the CRM access
// the split carries still makes #15, #17 and #18 Client Handlers; the approval rows reach what S1 measures; and a closing on a
// CRM-delivered project names that row's Project Manager.
async function driveS5(v, b, store) {
  const S = "S5";
  const disk = () => readJson(path.join(store.data, "notifications.json")) || [];
  const admin = b.adminCookie;
  const cl = await crm(admin, "GET", "/clients?companyId=1");
  const c1 = (cl.json?.clients || []).find((c) => c.id === CRM_CLIENT_ID);
  check(v, S, "F.crm", "FIXTURE", "the CRM is live for everyone (this boot logged rollout=all) and its store loaded: client 1, Kozman, Client Handler #17",
    "rollout=all; client 1 handler 17", `${/\[crm\] rollout=all/.test(b.logs()) ? "rollout=all" : "rollout NOT all"}; ${c1 ? `client ${c1.id} handler ${c1.clientHandlerAccountId}` : `no client 1 (GET ${cl.status} ${cl.json?.code || ""})`}`);
  const handlersOf = async (cid) => {
    const r = await crm(admin, "GET", `/client-handlers?companyId=${cid}`);
    return r.status === 200 ? fmt((r.json?.handlers || []).map((h) => h.id)) : `GET ${r.status} ${r.json?.code || ""}`;
  };
  check(v, S, "X.handlers", "NOREG", "the accounts the CRM offers as Client Handler (active, same company, crmPipeline or crmFull through the server's own accountCan): Kozman #15, #17, #18; Benchmark nobody",
    "K:15,17,18 B:none", `K:${await handlersOf(1)} B:${await handlersOf(2)}`);
  const col = await collect();
  check(v, S, "F.scope", "FIXTURE", "scope probes V1..V7 (P5 adds #14, the CRM delivery row's Project Manager)", scopeWant(SCOPE_S5), scopeGot(col, SCOPE_S5));
  check(v, S, "X.planted", "NOREG", "each planted CRM notification (client handler, opportunity, handover, Project Manager) reaches exactly its target account (SPLIT: planted before the plan and apply boots)",
    CRM_PLANTED.map((p) => `${p.id}:${p.target}`).join(" "), CRM_PLANTED.map((p) => `${p.id}:${fmt(recipients(col, p.id))}`).join(" "),
    `P5 seen by ${fmt(recipients(col, V[P5]))}`);
  check(v, S, "A.same", "NOREG", "with the CRM live and CRM rows in the trays, the approval rows reach what S1's A rows measure in this variant",
    v === "BASE" ? "N1:1,13,17,18 N2:1,14,17,18 N3:1" : "N1:1,2,13,17,18 N2:1,14,17,18 N3:1",
    [1, 2, 3].map((k) => `N${k}:${fmt(recipients(col, N[`A${k}`]))}`).join(" "));
  // The real push sites: the Administrator moves the client to #15, then records one lead for it.
  const before = new Set(disk().map((r) => r.id));
  const mv = await crm(admin, "PATCH", `/clients/${CRM_CLIENT_ID}`, { version: 1, clientHandlerAccountId: 15 });
  const svc = await crm(admin, "GET", "/services");
  const pick = (svc.json?.services || []).find((s) => typeof s.id === "string" && s.id && !s.archived);
  const ready = pick ? await crm(admin, "PATCH", `/services/${pick.id}`, { family: "tax", suggestedType: "recurring" }) : { status: `no service (GET ${svc.status})`, json: null };
  const opp = pick ? await crm(admin, "POST", "/opportunities", { companyId: 1, clientId: CRM_CLIENT_ID, source: "referral",
    services: [{ templateId: pick.id, type: "recurring", basis: "per_month", amount: 1000 }] }) : { status: "not sent", json: null };
  const added = disk().filter((r) => !before.has(r.id));
  const col2 = await collect();
  const pushed = (type) => {
    const rs = added.filter((r) => r.type === type);
    return `${rs.length} new ${type}${rs.length ? ` -> ${[...new Set(rs.map((r) => r.targetAccountId ?? "-"))].join(",")}; reaches ${[...new Set(rs.map((r) => fmt(recipients(col2, r.id))))].join(" | ")}` : ""}`;
  };
  check(v, S, "X.handler", "NOREG", "the Administrator moves client 1's Client Handler to #15: one crm_client_handler row, addressed to #15, reaching #15 only",
    "200; 1 new crm_client_handler -> 15; reaches 15", `${mv.status}; ${pushed("crm_client_handler")}`, mv.json?.code || "");
  check(v, S, "X.opp", "NOREG", "the Administrator records one lead for client 1: one crm_opportunity row, addressed to its Client Handler #15, reaching #15 only",
    "201; 1 new crm_opportunity -> 15; reaches 15", `${opp.status}; ${pushed("crm_opportunity")}`,
    `service ${pick?.id ?? "none"} made CRM-ready: ${ready.status}; ${opp.json?.code || ""}`);
  // Closings on a CRM-delivered project.
  check(v, S, "F.scan", "FIXTURE", "the Administrator's POST /closings/scan runs against the mock", "200 / 1 milestone search_read", await scan(b));
  const beforeClose = new Set(disk().map((r) => r.id));
  const close = await api(admin, "POST", "/milestones/8051/close", {});
  const d = disk(); const col3 = await collect();
  check(v, S, "C.crm", "NEW", "P5's only engagement is a CRM delivery row whose stored Project Manager is Fenwick (#14): its closing rows reach exactly {1,14} and name 14 on disk",
    "1,14 / 14", describe(closingRowsFor(d, P5), col3), `${closingRowsFor(d, P5).length} row(s); P5 seen by ${fmt(recipients(col3, V[P5]))}`);
  const others = d.filter(isClosing).filter((r) => Number(r.projectId) !== P5);
  check(v, S, "C.crm.others", "NOREG*", "every other closing row (no engagement) reaches exactly {1} and names nobody", "1 / -", describe(others, col3), `${others.length} row(s)`);
  const addedM = d.filter((x) => !beforeClose.has(x.id) && x.type === "milestone_closed");
  check(v, S, "M.crm", "NEW", "closing P5's milestone: the milestone_closed row reaches exactly {1,14}, names 14, carries P5", "1,14 / 14 / 505",
    addedM.length === 1 ? describe(addedM, col3, { project: true }) : `no single row (close ${close.status}, ${addedM.length} added)`, `close ${close.status}`);
  return b;
}
const ALL_SCENARIOS = [["S1", driveS1], ["S1e", driveS1e], ["S2", driveS2], ["S2r", driveS2r], ["S3", driveS3], ["S4", driveS4], ["S5", driveS5]];
// Partial runs (mutant sweeps): RSX_VARIANTS / RSX_SCENARIOS. Never a verdict: such a run exits 3.
const ONLY_V = (process.env.RSX_VARIANTS || "").split(",").map((x) => x.trim()).filter(Boolean);
const ONLY_S = (process.env.RSX_SCENARIOS || "").split(",").map((x) => x.trim()).filter(Boolean);
const PARTIAL = ONLY_V.length > 0 || ONLY_S.length > 0 || Boolean(MUTANT);
// One edit on the change tree's scratch copy. Counted with line endings ignored; anything but exactly one match stops the run.
function applyMutant(dir, label) {
  const m = MUTANTS[label];
  const file = path.join(dir, m.file);
  const text = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  const n = text.split(m.anchor).length - 1;
  if (n !== 1) return `NOT APPLIED: the anchor matches ${n} time(s) in ${m.file}`;
  fs.writeFileSync(file, text.replace(m.anchor, () => m.replace));
  return `applied to ${m.file} in the copy ${dir}`;
}
const SCENARIOS = ALL_SCENARIOS.filter(([s]) => !ONLY_S.length || ONLY_S.includes(s));

async function runScenario(v, dir, scen, drive) {
  freshOdoo(scen);
  const store = seedStore(scen);
  let b = null;
  const envBase = {};
  try {
    let applyLog = "";
    if (v === "SPLIT") {
      const p = await boot(dir, store, {}, `${v} ${scen} plan`);
      const planLines = splitLines(p.logs()).join(" ");
      await p.stop();
      const hash = planLines.match(/NOT APPLIED: plan ([0-9a-f]{64})/)?.[1];
      if (!hash || /would be REFUSED/.test(planLines)) throw new Error(`${v} ${scen}: no applicable plan: ${planLines || "(no [role-split] line)"}`);
      b = await boot(dir, store, { ROLE_SPLIT_APPLY: hash }, `${v} ${scen} apply`);
      applyLog = splitLines(b.logs()).join(" ");
    } else {
      b = await boot(dir, store, envBase, `${v} ${scen}`);
      applyLog = splitLines(b.logs()).join(" ");
    }
    check(v, scen, "F.ours", "FIXTURE", "the server answering :6030 is ours (this run's Administrator signs in; /me names it)", "ours: RSX Administrator <this run>", b.ours);
    const accountsOnDisk = readJson(path.join(store.data, "accounts.json")) || [];
    const line = /\[role-split\] APPLIED:/.test(applyLog) ? "APPLIED" : /\[role-split\] NOT APPLIED/.test(applyLog) ? "NOT APPLIED" : applyLog ? applyLog.slice(0, 80) : "no [role-split] line";
    const storeGot = `${line}; positionKey ${accountsOnDisk.filter((a) => a.positionKey).length}; #16 ${accountsOnDisk.find((a) => a.id === 16)?.status}`;
    const storeWant = { BASE: "no [role-split] line; positionKey 0; #16 active", UNSPLIT: "NOT APPLIED; positionKey 0; #16 active", SPLIT: "APPLIED; positionKey 22; #16 disabled" }[v];
    check(v, scen, "F.store", "FIXTURE", "the store is in the variant's state (boot line, positionKeys on disk, #16)", storeWant, storeGot);
    b = await drive(v, b, store, dir, envBase);
  } finally {
    for (const stop of [...live]) await stop();
  }
  const counts = {}; for (const c of calls) counts[c.key] = (counts[c.key] || 0) + 1;
  console.log(`  [${v} ${scen}] Odoo calls: ${Object.entries(counts).map(([k, n]) => `${k}=${n}`).join(" ")}`);
  check(v, scen, "F.odoo", "FIXTURE", "the mock received no call it does not know (every Odoo call the server made was anticipated)", "0 unknown",
    `${unknown.length} unknown`, unknown.slice(0, 3).join(" || "));
}

// ── main ────────────────────────────────────────────────────────────────────────────────────────────
let crashed = null;
const commit = (t) => { try { return execFileSync("git", ["-C", t, "rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim(); } catch { return "?"; } };
const dirty = (t) => { try { return execFileSync("git", ["-C", t, "status", "--porcelain", "--", "server", "shared"], { encoding: "utf8" }).trim() || "clean"; } catch { return "?"; } };
console.log(`change ${TREE} @ ${commit(TREE)} (server/shared ${dirty(TREE)}); base ${BASE} @ ${commit(BASE)} (server/shared ${dirty(BASE)}); run ${RUN}; today(UTC) ${TODAY}`);
try {
  if (!(await portFree(MOCK_PORT))) throw new Error(`port ${MOCK_PORT} (Odoo mock) is held by another process`);
  if (!(await portFree(PORT))) throw new Error(`port ${PORT} (API) is held by another process`);
  await new Promise((r, j) => { mock.once("error", j); mock.listen(MOCK_PORT, "127.0.0.1", r); });
  const wantV = ["BASE", "UNSPLIT", "SPLIT"].filter((x) => !ONLY_V.length || ONLY_V.includes(x));
  const baseDir = wantV.includes("BASE") ? treeCopy(BASE, "base") : null;
  const changeDir = wantV.some((x) => x !== "BASE") ? treeCopy(TREE, "change") : null;
  if (MUTANT) {
    const how = changeDir ? applyMutant(changeDir, MUTANT) : "NOT APPLIED: no change variant in this run";
    console.log(`MUTANT ${MUTANT}: ${how}`);
    if (how.startsWith("NOT APPLIED")) throw Object.assign(new Error(`MUTANT ${MUTANT} ${how}`), { notApplied: true });
  }
  for (const [v, dir] of [["BASE", baseDir], ["UNSPLIT", changeDir], ["SPLIT", changeDir]].filter(([x]) => wantV.includes(x))) {
    for (const [scen, drive] of SCENARIOS) {
      try { await runScenario(v, dir, scen, drive); }
      catch (e) { check(v, scen, "CRASH", "FIXTURE", "the scenario ran to the end", "ran", "crashed", e.message.split(LF)[0]); console.error(`[${v} ${scen}] ${e.stack || e}`); }
    }
  }
} catch (e) { crashed = e; }
try { mock.close(); } catch {}
for (const c of cleanups.reverse()) {
  try { if (c.kind === "tree") removeTreeCopy(c.dir); else fs.rmSync(c.dir, { recursive: true, force: true }); } catch (e) { console.error(`cleanup ${c.dir}: ${e.message}`); }
}

const pad = (s, n) => (String(s) + " ".repeat(n)).slice(0, n);
let misses = 0;
for (const v of ["BASE", "UNSPLIT", "SPLIT"]) {
  console.log(`${LF}── ${v} ──`);
  for (const r of rows.filter((x) => x.variant === v)) {
    const predictedOk = !PREDICTED_FAIL[v].has(r.key);
    const miss = predictedOk !== r.ok; if (miss) misses += 1;
    console.log(`  ${r.ok ? "PASS" : "FAIL"}${miss ? " MISS" : "     "} ${pad(r.key, 26)} ${pad(r.kind, 7)} ${r.name}${LF}      want=${r.want}${LF}      got =${r.got}${r.note ? `${LF}      note: ${r.note}` : ""}`);
  }
}
const tally = (v) => { const rs = rows.filter((r) => r.variant === v); return `${rs.filter((r) => r.ok).length}/${rs.length} pass`; };
const baseFails = new Set(rows.filter((r) => r.variant === "BASE" && !r.ok).map((r) => r.key));
const baseExact = baseFails.size === PREDICTED_FAIL.BASE.size && [...baseFails].every((k) => PREDICTED_FAIL.BASE.has(k));
const changeGreen = rows.filter((r) => r.variant !== "BASE").every((r) => r.ok);
console.log(`${LF}BASE ${tally("BASE")} (fails exactly the predicted rows: ${baseExact}); UNSPLIT ${tally("UNSPLIT")}; SPLIT ${tally("SPLIT")}; prediction misses: ${misses}`);
console.log(`change-side failures: ${rows.filter((r) => r.variant !== "BASE" && !r.ok).map((r) => `${r.variant}:${r.key}`).join(", ") || "none"}`);
if (process.env.RSX_OUT) fs.writeFileSync(process.env.RSX_OUT, JSON.stringify({ run: RUN, rows }, null, 1));
if (crashed) console.error("COULD NOT LOOK:", crashed.stack || crashed);
if (crashed?.notApplied) process.exit(4);
if (PARTIAL) {
  for (const v of ["BASE", "UNSPLIT", "SPLIT"]) {
    const rs = rows.filter((r) => r.variant === v);
    if (rs.length) console.log(`  ${v} red: [${rs.filter((r) => !r.ok).map((r) => r.key).sort().join(" ")}]`);
  }
  console.log(`PARTIAL RUN (variants ${ONLY_V.join(",") || "all"}; scenarios ${ONLY_S.join(",") || "all"}${MUTANT ? `; mutant ${MUTANT}` : ""}): not a verdict, exit 3`);
  process.exit(crashed ? 2 : 3);
}
process.exit(crashed ? 2 : changeGreen && baseExact && rows.length ? 0 : 1);
