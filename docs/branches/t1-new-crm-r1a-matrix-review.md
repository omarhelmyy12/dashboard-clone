# New CRM round 1a — test-matrix authoring and review reports

Kept with the round record (`t1-new-crm-r1a.md` section 3.1). Written by the two agents that authored and then
adversarially reviewed `docs/crm-r1a-matrix.mjs` from the contract alone, before and while the code was written.
Paths to scratch files refer to the authoring session; the row counts are the base runs at the time.

## 1. Author report

I wrote the harness at `D:/crm-p0/docs/crm-r1a-matrix.mjs`. Against the base tree it exits 1: 385 rows, 60 pass, 325 fail, about 49 seconds and 12 server boots. Setup and the identity check succeed on every boot, so the failures are verdicts, not could-not-look.

Command used: `CRM_APP=D:/crm-r1a-base CRM_TMP=<scratchpad>/r1a-harness CRM_OUT=<scratchpad>/r1a-harness/base-rows.json node D:/crm-p0/docs/crm-r1a-matrix.mjs`. Full output is in `<scratchpad>/r1a-harness/base-run.txt`.

**Per class (pass at base / rows):** NAMEKEY 0/31, POSITION 4/11, CAPS 10/30, PAGE 35/51, CENSUS 1/3, LABELS 1/10, BOOT 2/10, ROLLOUT 2/39, COMPANY 0/34, SEQUENCE 0/17, SHAPE 0/10, AUDIT 0/6, HANDLER 0/16, NOTIFY 0/5, DUP 0/3, NEAR 0/5, ARCHIVE 0/5, ODOO 1/16, VALID 0/15, SWITCH 0/10, VERSION 0/11, RACE 0/2, MALFORMED 4/45.

**The 60 rows that pass at base, and why that is legitimate:**
- **POSITION (4):**
  - The ASCII-hyphen "Sr. Executive - Strategic Partnerships & Executive Office" maps to crm_executive. It is a control: the table already has that spelling.
  - Three FINDING rows: "Sr. Executive - Strategic Partnerships" (kozman and benchmark, plus the en-dash kozman spelling) maps to no template. The expected value is null before and after the change. They record the finding the operator asked about: that title gets no CRM access.
- **CAPS (10):**
  - Five templates hold no CRM key: operations_manager, staff_oversight, staff_senior, staff_basic, client. Absence is already true at base; the rows guard against over-granting.
  - "No stored role row gains a CRM key or changes its actions" (contract: "No stored role row is edited").
  - In phase B, `/me` for the Operations Manager, Tax Manager, Tax Associate and client resolves no CRM key.
- **PAGE (35):**
  - Phase A: `/me` shows no CRM key and `canAccessPage("crm2")` is false for each of the 14 non-admin accounts (28 rows). The account list shows no CRM key on any non-admin row (1 row). Nobody holds a CRM key at base. These are the rollout=admin half and only mean something next to the phase-B rows, which fail at base.
  - Control: a role save naming an unknown page is still refused 400.
  - Phase B: `canAccessPage("crm2")` is false for the Operations Manager, Tax Manager, Tax Associate, full-only override and client. The full-only one is false because `PAGE_CAPABILITY.crm2` is crmPipeline.
- **CENSUS (1):** no DELETE route is declared under /integrations/crm.
- **BOOT (2):** the route census is clean (undeclared/stale/duplicates/disagreements all 0, measurement ready) in phases A and B. The separate "declared 73" row fails at base, which declares 71.
- **ROLLOUT (2):** not signed in gives 401, and a client portal account gives 403. The contract marks both gate checks as existing layers.
- **MALFORMED (4):** `/me` and `/services` still answer 200 with each malformed file. That is true at base because the base ignores the file.
- **ODOO (1):** the mock met no domain it could not evaluate (harness control).
- **LABELS (1):** no CRM request was rate-limited with a 429 (harness diagnostic).

**How the harness was checked:**
- Two full-only SWITCH rows (search and client-handlers) first passed at base: the base's own 403 (`SCOPE_FORBIDDEN`) satisfied a status-only check. They now require the code and fail at base.
- An independent scratch reference of §1.7 agrees with every hand-written NAMEKEY expectation (0 mismatches).
- No client name the harness creates, and no name it expects to be refused, accidentally matches another name.
- A smoke test showed the mock filters the search domains correctly, treats an unknown operator as matching nothing, and returns the JSON-RPC error when res.partner is switched down.

**Contract ambiguities and how I read them:**
1. **Malformed-store code.** The contract only says "Every CRM route answers 503" and prints `store=unavailable (<CODE>: …)`; it names no code for a malformed records file. I used `CRM_STORE_UNAVAILABLE`, as the brief says.
2. **"An id above `highWater`".** It sits in the malformed-records row (backup, unavailable), but the sequence table says "lower than the largest record id | unavailable, code `CRM_SEQUENCE_BEHIND`, with the same `CRM_SEQUENCE_INIT=1` repair". I graded that state as `CRM_SEQUENCE_BEHIND` and did not require a backup for it.
3. **Create check order.** "Odoo could be read | 503 `ODOO_UNAVAILABLE`" is listed after the Odoo-exact and near checks, which themselves need Odoo. The row uses a name with no CRM duplicate or near match, so any order gives 503 with nothing written.
4. **`SESSION_ACTOR_REQUIRED`** ("the session account has a name…"). I tested it with a company-2 CRM executive whose name is empty. By the rule "active accounts in the company holding crmPipeline or crmFull", that account is also in the fixed company-2 handler list [15, 5, 14], first because the empty name sorts first.
5. **PATCH with only `odooPartnerId`.** "No editable field present | 400 `NO_CHANGES`" comes before "`odooPartnerId` present | 400 `FIELD_NOT_EDITABLE`", so that body fits both. The row sends `{version, dubai: true, odooPartnerId}` so only `FIELD_NOT_EDITABLE` applies.
6. **"`archived` must be a boolean".** No code is named, so that row grades 400 and an unchanged record only.
7. **`companyId` in a PATCH body.** The PATCH body schema has no `companyId`, but §1.4 says "Naming a different `companyId` in the query or body: 403 `COMPANY_MISMATCH`" on every verb. I expect 403 `COMPANY_MISMATCH` with nothing written.
8. **crmFull-only caller on search and client-handlers (crmPipeline routes).** No code is named; gate check 4 only covers holding neither key. I require 403 `CAPABILITY_DISABLED`: it is the contract's only capability code, and "Every CRM error response is `{ code, error }`".
9. **Declared-wrapper refusal.** The contract says the create route is "crmPipeline (declared)", and also that every CRM error is `{ code, error }`. The shared route wrapper answers `{error}` only. The full-only POST and PATCH rows grade 403 and nothing written; those answers are exempt from the `{code, error}` row only when they carry no code.
10. **Odoo results with no match.** The contract has "match: exact|near|null" and "the results then exclude the firm's own res.company partners, are capped at 50, and are classified". I read null-match partners as included, so the "Harness Zeta" row needs partners 7001, 7005 and 7006 present, and 7002, 7003, 9001 and 9002 absent. The archived partner (7004) is not graded, because the search filters don't name `active`.
11. **`actorName` in the create body.** The body schema doesn't list it, but the brief requires sending it. I assumed unknown fields are not refused. If the implementation refuses them, the AUDIT rows fail and the operator needs to decide which rule holds.
12. **`dubai` omitted** is expected to store and audit as `false`.
13. **Ids.** The first id is 1, from the initialised `{highWater: 0}`. The "ids 1..N" row reads "nothing is written" on a refusal as including the sequence file. `store=same` on every refusal compares crm-records.json, crm-sequence.json and the number of `crm` ledger entries.
14. **"`CRM_ROLLOUT`: anything else means admin".** Tested with `everyone` (phase F), not case variants such as `ALL`.
15. **"Sorted by name".** Either locale order or code-unit order is accepted.
16. **Role save with `crm2`.** I used the least invasive route: POST a new custom position, then DELETE it. A PUT on a live row would stamp it as schema version 1 and change the fixture's resolved capabilities.
17. **"Arabic and Latin spellings are never matched".** Tested with a pure Arabic name against its Latin transliteration, and two different Arabic names. Mixed-script names are not tested.
18. **Legacy hr_head.** In phase A it gets `CRM_NOT_RELEASED`, because gate check 3 comes before the company check. In phase B it holds both keys and gets `NO_COMPANY`.
19. **Departure from the house style.** A server that exits on the deliberately malformed stores (phases D, E, F) is recorded as a FAIL row, not exit 2, because the contract says the rest of the dashboard keeps running. Port, identity and normal-phase boot failures are still exit 2.
20. **Sequence repair.** Phase E removes the highest record by hand so its id exists only in the `crm` ledger. A seeded non-`crm` ledger entry with `facts.recordId` 500 must not count.

**Notes:**
- If the implementation rate-limits CRM writes (the existing `workspaceWriteLimiter` allows 30 a minute), phase B would hit 429s. The LABELS rate-limit row names that case.
- I read only the contract, the Phase 0 report and the base tree, not the implementation in D:/crm-p0. The base tree has no changes.
- Two other changes appeared in D:/crm-p0 during the run and are not mine: `docs/settings-admin-only-matrix.mjs` (modified) and `docs/crm-r1a-mutants.mjs` (new).

Files are in `C:/Users/KARIMH~1/AppData/Local/Temp/claude/C--Users-Karim-Hanna-OneDrive-Desktop-Test-ERP/074d76f0-fa41-456d-84de-79bf5089ac80/scratchpad/r1a-harness/`:
- base-run.txt
- base-rows.json

## 2. Review report

I reviewed the harness against the contract, fixed it in place and re-ran it on the base: it exits 1 with 463 rows, 67 passing and 396 failing, in 44 s over 16 boots. Setup and the identity check succeeded on every boot, and `D:/crm-r1a-base` has no changes.

The two most important fixes: two rows could never pass on a correct server, and another two passed on any 403. The contract was clarified after the first pass, and those three rows had not caught up with it:
- The notification rows looked for a dedupeKey without the `:v<version>` suffix.
- The Odoo-down search row wanted client A2's id while it read A1's.
- The two full-only create and edit rows graded the status alone. The contract now says the shared route wrapper answers 403 with no `code`, and its `error` equals `CRM_ERRORS.CAPABILITY_DISABLED`.

One code comes from your brief, not the contract. The contract names no code for a malformed records file. The harness still requires `CRM_STORE_UNAVAILABLE`, as the brief says.

## Clause coverage (contract 1.1–1.9)

| Clause | Rows covering it |
|---|---|
| **1.1** `CRM_ROLLOUT` unset / `all` / anything else | Boot lines in phases A, B and F. Phase A: `CRM_NOT_RELEASED` on GET, POST and PATCH clients, search and client-handlers. Phase B: CRM holders answered. Phase F: `everyone` still refused. |
| **1.1** `CRM_SEQUENCE_INIT` | Phase E repair rows (malformed and behind), and the unavailable rows when it is not set |
| **1.1** Company pair | `COMPANY_UNKNOWN` on clients, search, client-handlers and POST. Phase F: `COMPANY_PAIR_UNCONFIGURED` ×4. **New phase G**: a {1,3} pair, which proves ids are not hard-coded |
| **1.1** Boot log lines | Rollout line in A, B, F. `store=ready` in A0, A, B, C and E. `store=unavailable (<CODE>:` in D ×4 and E ×4 |
| **1.2** Record shape | Stored keys, stored values (now also id, companyId, handler and ISO timestamps), created-client values |
| **1.2** Sequence is the only id source; never reissued | First id is 1 and highWater is 1; ids are exactly 1..N (sorted); highWater = highest id; phase C does not reissue a hand-removed id; **new** race row: two concurrent creates get distinct ids and highWater +2 |
| **1.2** Records file absent or malformed | Phase A `records=0`. Phase D ×4 variants: boot line; 503 on 6 requests (each with store=same); one byte-identical backup; message names the backup; file byte-identical afterwards; `/me` and `/services` answer 200 |
| **1.2** Sequence table, row 1 | **New phase A0**: a malformed sequence file with no records and only a non-`crm` ledger entry is initialised to 0 (phase A covers the absent file) |
| **1.2** Sequence table, row 2 | Phase E missing, **malformed (new)** and **records file replaced by `[]` (new)**. Each is unavailable and the sequence file is left untouched. The repair row now repairs a malformed file |
| **1.2** Sequence table, row 3 | Phase E behind (GET and **POST (new)** get 503, file unchanged) and behind + repair. **New** row: phase E makes no records backup |
| **1.2** Archived, never deleted; no DELETE route | ARCHIVE ×5 (the DELETE row now grades a 4xx and store=same). The route-policy census declares no DELETE |
| **1.3** Checks 1 and 2 | 401 on GET and **POST**; `CLIENT_FORBIDDEN` on GET and **POST** (now through the store-effect check) |
| **1.3** Check 3 | Phase A rows, plus the **PATCH row (new)** and phase F |
| **1.3** Check 4 | om, tm and ta on GET, POST, search and client-handlers; **om PATCH gets the coded gate answer (new)** |
| **1.3** Check 5, and the check order | Phase D/E 503 rows. Order: 2 before 3 (client in A), 3 before 4 (om in A), 4 before 5 (om in D) |
| **1.4** Non-admin scoping | se and bpe2 lists; **search scoping for se and bpe2 (new)**; handler lists for companies 1 and 2; **Odoo query filtered to company 2 (new)** |
| **1.4** `NO_COMPANY`, `COMPANY_MISMATCH` | hr_head ×5. Mismatch on GET ×3, POST body, PATCH body, **PATCH query (new)** |
| **1.4** Admin `COMPANY_*` codes | `COMPANY_REQUIRED` ×4, `COMPANY_UNKNOWN` ×4 plus G, pair unconfigured ×4. Admin creates in company 2 and reads it back. **New**: admin search in company 1 |
| **1.4** PATCH on another company's id | `NOT_FOUND` with store=same; identical body to a missing id; non-integer ids ×4; admin may address any record (want now written down) |
| **1.5** Route declarations and read routes | Census "declared 73" and "clean"; the policy file lists both write routes; non-firm-wide accounts get 200 on reads |
| **1.5** Per-route capability | Pipeline-only: GET clients gets 403; search, client-handlers, create and PATCH work. Full-only: GET clients works; search and client-handlers get 403; create and PATCH get the wrapper's answer (fixed) |
| **1.5** Client shape and GET clients | Create, **PATCH (new)** and list shape; statusLabel; prospect; **`{companyId, clients}` (new)**; sorted; archived left out unless asked |
| **1.5** Search | Answer and partner shape. `q` bounds: 1, 161, missing, trimmed, **astral 1 code point and 81 code points (new)**. CRM exact and near. Odoo filter: is_company, company and **name ilike, now checked by value** (the first pass accepted any 3-character string). **New**: the filter uses the key's *longest* token; results **capped at 50** (55-partner fixture); **null match, null link**; **near match**. Firm's own partners excluded. Odoo down: create gets 503, search still answers |
| **1.5** client-handlers | Fixed lists in A and B; shape; the pipeline-only account is eligible |
| **1.5** Create checks | VALID ×11 (**new**: 160 code points plus spaces is accepted, since the bound is after trimming); HANDLER ×11 + PATCH; DUP ×3; ODOO (`ODOO_CLIENT_EXISTS` now also checks partner names); NEAR; `SESSION_ACTOR_REQUIRED` |
| **1.5** Create check *order* | **New ORDER ×7**: each body trips two adjacent checks and wants the earlier one. The last row puts the session-name check last |
| **1.5** Create audit | Actor comes from the session despite a forged name; message; exact facts; no impostor anywhere |
| **1.5** Handler notification | **Rewritten, 9 rows**: create key `…:v1`; no row when the handler is the caller (create and PATCH); PATCH notifies the new handler; its key carries the new version; handing back notifies again; phase A notifies nobody on create or handler change; **a notification that cannot be saved does not undo the create** |
| **1.5** PATCH | Version conflict, version required ×2, no changes, not editable, archived must be boolean (status only, no code named), name / duplicate / **near (new)**, handler. Success is version +1 (+ISO timestamp); PATCH audit; **confirmNear on PATCH (new)** |
| **1.5** PATCH check order | **New ORDER ×6**: mismatch before not-found; not-found before version-required; conflict before not-editable; conflict before no-changes; not-editable before no-changes; version-required before no-changes |
| **1.5** Synchronous write section | RACE ×3 |
| **1.6** Capabilities and templates | CAPABILITIES ×2; templates ×11; /me in B ×15; **every row of the account list in B (new)**; role rows unedited after boot **and after phase B (new)** |
| **1.6** Page, rollout rule, positions | `PAGE_CAPABILITY.crm2`; role save naming `crm2`, restore, and unknown-page control; phase A /me and page rows (now fail on a failed /me); POSITION ×8 + 3 findings |
| **1.7** Name key and matching | NAMEKEY 30 key rows (**16 new**: every suffix, `'` and backtick, `fz` alone, a suffix in the middle, step 7 after two drops) + 18 match rows (**new** `ن` vs `n`) |
| **1.8** Labels | CrmHubView imports the vocabulary and holds no label literal; **the server imports the vocabulary (new)** |
| **1.9** Named modules and error format | Module exports; **crm-core imports no Express, file or network module (new)**; run-wide `{code, error}` and `error === CRM_ERRORS[code]`; malformed-store message; wrapper exception (SWITCH) |

**Not covered.** A black-box run cannot see these, or the contract leaves them open:
- "Mark written before the id is used": would need fault injection between the two writes.
- "Read once at boot."
- The code for a non-boolean `archived` (none named).
- Whether `ODOO_UNAVAILABLE` or a near match answers first.
- Control characters other than newline and tab.
- Whether the PATCH dedupeKey version is the new or the old one. I read it as the new version and kept it in its own row, separate from the delivery row.

## Changes and why

1. **Rows that contradicted the contract.** The notification key now carries `:v<version>`. The Odoo-down row now wants A1. The wrapper rows want `403 -` and `error=CRM_ERRORS.CAPABILITY_DISABLED`. The race PATCH's second writer now makes a real change, so a "no change" reading cannot turn it into a false fail.
2. **Rows that could pass on a broken server.**
   - The page rows passed when `/me` failed, because the page check on a null account returns false. They now fail on a failed `/me`.
   - The run-wide "wrapper carries a message" row accepted any string; the SWITCH rows now grade it fully.
   - Store-line and version wants are now fixed values (phase B records=3 highWater=3, admin PATCH version 2) instead of being read from the store.
   - The "no row when handler is caller" row now counts before and after, not by name.
3. **"Nothing written" now includes CRM notifications.** The DELETE row now checks the store too.
4. **Server failures are now FAIL rows, not could-not-look (exit 2).**
   - A server that dies on a request, or never answers one (30 s), makes the rows it touched fail with status 0 or "timeout", and run-wide BOOT rows name it.
   - A fixture account that cannot sign in is a FAIL row.
   - Phases A0, C and G may crash and still produce verdicts.
   - Only a connection failure to a server that is still alive, or a failed identity check, is still exit 2.
   - Boot polling now has a 60 s wall-clock limit.
   - I checked this against a scratch fake server that crashes mid-phase B, hangs in phase F, and refuses one sign-in. The run exits 1 and the three BOOT rows name each cause.
5. **No non-loopback host.**
   - The server process gets no proxy variables and `NO_PROXY=127.0.0.1,localhost`. Otherwise an inherited proxy would carry the Odoo traffic off the machine.
   - `DOTENV_CONFIG_PATH` points to a file that does not exist in scratch, so a `.env` in the app directory is never loaded.
   - Seven more risky variables are scrubbed.
6. **Timing.**
   - Mock calls are numbered, and rows read only the calls made during their own request. The old "last call" logic could pick up a background job, and the old index broke when the call log was trimmed.
   - Side-effect rows poll for up to 2 s; "nobody notified" rows wait 400 ms first.
   - Creates that may notify wait 400 ms before the next row's snapshot.
   - The ids row compares a sorted set.
   - Earlier malformed-store backups are moved aside before each phase-D boot, so a same-second filename cannot hide a new one.
7. **New rows for uncovered clauses:** every row marked "new" in the table.

## Final base run

`CRM_APP=D:/crm-r1a-base node D:/crm-p0/docs/crm-r1a-matrix.mjs` → exit 1, 463 rows, 67 pass, 396 fail.

| Class | Pass / rows |
|---|---|
| NAMEKEY | 0/49 |
| POSITION | 4/11 |
| CAPS | 11/32 |
| PAGE | 35/51 |
| CENSUS | 1/3 |
| LABELS | 1/10 |
| SEQUENCE | 1/28 |
| BOOT | 5/13 |
| ROLLOUT | 4/43 |
| COMPANY | 0/43 |
| SHAPE | 0/12 |
| AUDIT | 0/6 |
| HANDLER | 0/16 |
| VERSION | 0/13 |
| NOTIFY | 0/9 |
| ORDER | 0/13 |
| DUP | 0/3 |
| NEAR | 0/6 |
| ARCHIVE | 0/5 |
| ODOO | 1/21 |
| VALID | 0/18 |
| SWITCH | 0/10 |
| RACE | 0/3 |
| MALFORMED | 4/45 |

## The 67 rows that pass at base, and why each is legitimate

Each of these can fail if the implementation gets it wrong.

- **POSITION (4).**
  - The ASCII-hyphen title maps to `crm_executive`: a control, since the table already has that spelling.
  - Three FINDING rows: the short "Sr. Executive – Strategic Partnerships" titles map to null. That is expected both before and after the change, and records that the title gets no CRM access.
- **CAPS (11).**
  - Five templates hold no CRM key (operations_manager, staff_oversight, staff_senior, staff_basic, client): guards against over-granting.
  - Two "no stored role row edited" rows: the base edits no role row.
  - Four phase-B /me rows: om, tm, ta and client resolve no CRM key.
- **PAGE (35).**
  - Phase A: /me shows no CRM key and the `crm2` page is closed for the 14 non-admins (28 rows). The account list shows no CRM key on any non-admin row (1 row). This is the rollout=admin half; nobody holds a CRM key at base.
  - An unknown page is still refused on a role save (control).
  - Phase B: the page is closed for om, tm, ta, full-only (the page follows `crmPipeline`) and client (5 rows).
- **CENSUS (1).** No DELETE route under `/integrations/crm` is declared.
- **BOOT (5).**
  - The route census is clean in phases A and B. At base it is clean with 71 routes; "declared 73" is a separate row that fails.
  - Three run-wide rows: every sign-in succeeded, no server exited on its own, no request hung.
- **ROLLOUT (4).** 401 on GET and POST without a session, and `CLIENT_FORBIDDEN` on GET and POST for the client account. These are existing layers and nothing is written.
- **MALFORMED (4).** `/me` and `/services` answer 200 with each malformed file; the base ignores the file.
- **SEQUENCE (1).** Phase E makes no records backup: the base makes none at all, and the contract forbids one.
- **ODOO (1).** The mock met no domain it could not evaluate (harness control).
- **LABELS (1).** No CRM request was rate-limited.

Scratch files are in `C:/Users/KARIMH~1/AppData/Local/Temp/claude/C--Users-Karim-Hanna-OneDrive-Desktop-Test-ERP/074d76f0-fa41-456d-84de-79bf5089ac80/scratchpad/r1a-harness/`:
- base-run-v3.txt
- base-rows-v3.json
- fake-run.txt (the crash-path test)
- check-namekey.mjs (the 48 NAMEKEY expectations against the reference: 0 mismatches)

The only file I edited is `D:/crm-p0/docs/crm-r1a-matrix.mjs`. Some row names changed, but `docs/crm-r1a-mutants.mjs` counts red rows rather than matching names, so it is unaffected.