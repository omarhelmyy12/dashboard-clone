# T1 — New CRM · Round 1b: pipeline, services and money

Branch `t1/new-crm-r1b` is on top of round 1a: `t1/new-crm` @ `17d1c4a`. That is round 1a's audit fix round, whose code is
`17c4753`; the commits after it change only the record and the two live probes. Rebased from `aff43c5` on 22 Sep.
Round 1a was audited under the operator's audit standard ("merge after one fix"); its fixes are waiting for the
same auditor's re-run. **Neither branch is merged until round 1a's fixes are confirmed** (operator, 22 Sep).

Sources:
- the operator's Phase 0 answers (`T1-crm-phase0-answers.md`, revised 21 Sep);
- the answers to Q87-Q89 (21 Sep);
- the Phase 0 report (`docs/branches/t1-new-crm-phase0.md` rev 2);
- the design (`crm-final.html`).

**Status (22 Sep, the operator's fast track): rebased onto round 1a as merged on `main`, and merged.** The
operator stopped round 1a's re-audit and asked for each round to merge when the suites pass; §5 below is this
round's merge. The history that follows (§0-§5) is unchanged from the audited build.

---

## 0. The operator's answers this round builds on

- **Q87.** "Sr. Executive - Strategic Partnerships" is the same position as the long title, with full CRM.
  **This already holds on the shipped code, and this round changes nothing for it.** Round 1a's finding was
  wrong; see the erratum at the top of `t1-new-crm-r1a.md`. The reasons:
  - A position title chooses a role template in exactly one place: the roster reconciliation,
    `desiredRosterAccounts` in `server/company-account-reconciliation.mjs`. The lookup is at line 147. Before it,
    line 141 normalises the title (an en dash becomes a hyphen), line 143 appends the missing `.com` to
    `@benchmark-consultancy` addresses, and line 144 rewrites the short title to the long one.
  - Invites and account edits never derive a template from a title. They store the template the
    Administrator picks. See the invite route, `POST /integrations/odoo/invites`, where the stored value is
    `req.body?.roleTemplateKey || …`, and the account edit, `PUT /integrations/odoo/accounts/:id`, where it is
    `req.body.roleTemplateKey`.

  **Every account that gains CRM access through this decision:**

  | Where | Account | Company | Title in the sheet | Template | State on 2026-09-21 |
  |---|---|---|---|---|---|
  | live store, read-only, 21 Sep 20:22 UTC | none: 24 accounts, and no position is either Sr. Executive title | | | | |
  | roster, Head Office sheet row 6 | not created | 1 | short | `crm_executive` | held back |
  | roster, Head Office sheet row 13 | not created | 2 | short (email lacks `.com`; the tool appends it) | `crm_executive` | held back |
  | roster, Head Office sheet row 4 | not created | 1 | long (already mapped; listed for completeness) | `crm_executive` | held back |

  **Evidence for the table:**
  - **The live store.** One read-only query of the production account store, on 21 Sep at 20:22 UTC, printed
    only the account count and the distinct positions:
    ```
    accounts: 24
    distinct positions: ['accountant', 'administrator', 'business operations executive', 'head of hr',
      'head of partnerships & operations', 'jr. tax associate', 'junior accountant', 'managing partner',
      'operations manager - audit & tax', 'sr. accountant', 'sr. tax associate', 'tax associate',
      'tax manager', 'tax supervisor']
    ```
  - **The sheet.** Re-derived locally on 22 Sep with the shipped parser, printing for each match only the row,
    the section, the status, the title and whether the address has a domain ending (no name, no address). The
    output is saved with this round's run logs:
    - row 4, Kozman: the long title;
    - row 6, Kozman: the short title;
    - row 13, Benchmark: the short title, with an address that has no TLD.
  - **The mapping.** The shipped `parseRosterWorkbookBytes` and `desiredRosterAccounts`, run on the real sheet with
    the pair {1, 2}, gave 32 desired accounts, of which 3 are Sr. Executive. All three become "Sr. Executive -
    Strategic Partnerships & Executive Office" with `crm_executive`: two in company 1, one in company 2, and the
    company-2 address gains its `.com`. (The same saved output.)

  - With the live role rows, `crm_executive` resolves to 17 capabilities: `addLead`,
    `assignClientHandler`, `assignProjectManager`, `createEngagement`, `crmFull`, `crmPipeline`,
    `manageClientContacts`, `manageMembers`, `startAssignedProject`, `viewActivity`,
    `viewAllClientContacts`, `viewClientContacts`, `viewCrm`, `viewDashboard`, `viewLostClients`,
    `viewPersonalTodo`, `viewSupportCenter`.
  - `manageMembers` and `manageClientContacts` come from the shared `operations` role row, not from the
    CRM. The role-row split (Q48) is what removes them.
  - **This list holds only while the `operations` role row has never been saved in the Roles editor.** A save,
    even one that changes nothing, stamps the row's capability schema, and from then on the templates on that row
    grant nothing of their own. Measured with the shipped `resolveCapabilities` and the live rows: `crm_executive`
    falls from 17 capabilities to 3 (`addLead`, `manageMembers`, `manageClientContacts`), `brand_partnerships`
    from 10 to 3 and `business_operations` from 11 to 3. `partnerships_operations` (the `coo` row) keeps all 25.
    This is the second audit of round 1a, §5.2, reproduced here (§3.8). None of the live rows read on 21 Sep had
    been saved that way.
  - This round adds a matrix row that pins the roster path for both dash forms (§1.12, row group Q87).
- **Q88.** A Dubai client's currency **defaults** to AED, and **each sale can change it** (§1.4).
- **Q89.** Every service template gets a **permanent id**, and everything new links to that id, so a rename
  changes only the display name (§1.2).
  - **The existing project creation keeps finding templates by name** (7 live VAT clients depend on it).
    Its lookup does not change until round 4a.
  - This round must **show that the 7 live clients behave exactly as before** (§1.12, the equivalence
    harness).
- **Exchange rate** (moved here from round 5, as planned):
  - The Administrator sets the AED-to-EGP rate and its date in Settings.
  - Every total that includes converted AED shows that rate and date.
  - A live rate is never fetched. With no rate set, AED amounts are shown separately (§1.5).
- **Part B defaults used here:**
  - Q10: the Client Handler is from the same company, and pipeline-only accounts are eligible.
  - Q12: an existing client is defined in §1.6.
  - Q14: opportunities are independent after creation.
  - Q17/Q18: the volume-tiered and by-milestone bases and the volume gauge are left out.
  - Q19: stages move backwards before Won; Lost can be reopened with a note; Signed is final.
  - Q21: a recurring term starts on a month; a one-off ends on the agreed date.
  - Q22: the design's lost reasons plus "Other" with a required note, fixed in code.
  - Q33: stalled means more than 14 days, fixed.
  - Q36: notes over 512 characters are refused.
  - Q37: records are archived, never deleted.
  - Q-E1: the Administrator names the company from the host pair.

**Not in this round:** Start work and Sign (round 2), engagements and the computed client status (round 2),
the handover (rounds 3 and 4), Renewals and Today (round 5), and Reports, including the Dubai section (round 6).

---

## 1. Contract

*(Clarified 22 Sep, after the build, from a verification finding.)* Round 1a's sequence rule treats a `crm`
audit entry as evidence that records existed. Since this round also audits the rate under `crm` (route 10, no
record id), **only a `crm` entry that names a record id (`facts.recordId`) counts**. Otherwise a lost sequence
file would switch the CRM off although no id had ever been issued.

Everything in round 1a's contract still holds: the rollout switch, the store and sequence rules, the gate,
the company rule on every verb, the audit and notification rules, and one synchronous section from the last
`await` to the write. This section adds to it.

### 1.1 Vocabulary (`shared/crm-vocabulary.mjs`)

Every key below has its label in the vocabulary. Behaviour keys on the key, never on the label.

| List | Keys → labels |
|---|---|
| `CRM_STAGES` (in order) | `new` New · `assessment` Assessment · `proposition` Proposition · `won` Won |
| `CRM_FAMILIES` (in order) | `tax` Tax · `bookkeeping` Bookkeeping · `payroll` Payroll · `audit` Audit · `corporate` Corporate · `other` Other |
| `CRM_SALE_TYPES` | `recurring` Recurring · `one_time` One-time |
| `CRM_BASES` | `per_year` Per year · `per_month` Per month · `per_quarter` Per quarter (all three recurring only) · `total` Total (one-time only) |
| `CRM_SOURCES` | `referral` Referral · `existing_client` Existing client · `inbound` Inbound · `outbound` Outbound |
| `CRM_LOST_REASONS` | `price` Price · `went_elsewhere` Went elsewhere · `not_needed` No longer needed · `went_quiet` Went quiet · `other` Other (a note is required) |
| `CRM_CURRENCIES` | `EGP` shown as "LE" · `AED` shown as "AED" |

- The families are the design's five, plus `other` for a service that fits none of them (Q40). The list is
  fixed in code, like the lost reasons (Q22).
- *(Clarified 22 Sep, after the matrix was written, which read the draft literally: the draft marked only
  `per_quarter` as recurring-only, so it could be read as allowing a one-time sale per year or per month. The
  design settles it: its one-off bases are Total, By milestone and Volume tiered, and Q17 leaves out the last
  two. A one-time sale's only basis in this round is `total`.

  Two matrix rows had graded the literal reading:
  - a SALE row, "one-time per_year → ok", which failed on the build and was changed;
  - a MONEY row, `annualValue` for one-time per month, which passed and was later removed by the matrix writer.

  A SALE row for one-time per month, refused, was added. In the harness the SALE rows carry a `CLARIFIED 22 Sep`
  note; the MONEY row's removal is recorded only in the review file.)*
- The `existing_client` **source** records where the lead came from, as the user tells it. It has no effect
  on the starting stage, which the server computes (§1.6).

### 1.2 Service templates: a permanent id and the CRM fields (Q89, answer A.5)

Templates stay in `service-templates.json`, keyed by the array the existing code reads (`projectTemplates`).
This round **adds three things to a template** and changes nothing else about it:

```
id:  "tpl_" + 32 lowercase hex characters      // permanent, never reissued, never edited
crm: { family: <CRM_FAMILIES key> | null, suggestedType: "recurring" | "one_time" | null }   // absent = both null
```

**Writing the template file** *(clarified 22 Sep, after the build, from a verification finding)*: every forward
write of `service-templates.json` is atomic, and `saveServiceTemplates` returns the real outcome. That covers the
existing Settings saves, the boot's id write and route 11. A half-written file used to be possible, and the next
boot then reseeded the built-ins, **giving VAT Return a new id and orphaning every opportunity that linked the old
one**. *(Narrowed 22 Sep, from the claim check, §3.10.)* Two writes are still not atomic, both existing code:
route 11's rollback when its audit entry cannot be made durable (the shared snapshot restore), and the one-time
seed copy into an empty `DATA_DIR`. And the existing loader still reseeds, with no backup, whenever the file is
missing, unparseable, or not a non-empty array. All three are left for round 4a (§4).

**Assigning ids.** At boot, after the existing template migrations:
- if every template has a well-formed id, nothing is written;
- otherwise, **back up** `service-templates.json` (`backupStoreFile`, reason `template-ids`), give every
  template that lacks one a fresh random id, and write the file with a **checked atomic write** (the return
  value of `writeStoreFile` is read. The draft's reason for not using `saveServiceTemplates`, that it reported
  success on a failed write, no longer holds since the clarification above; the block still reads the result
  itself);
- if the backup or the write fails, the ids assigned in memory are **removed again**, and nothing is
  handed out that is not on disk. The templates without an id are then not offered to the CRM.

  An id that is not on disk would vanish on restart and leave every opportunity that linked it dangling.

The boot log prints exactly one line:

```
[crm] service templates: <n> with ids, <k> assigned now
[crm] service templates: ids NOT assigned (<reason>) — <k> template(s) are not offered to the CRM
[crm] service templates: duplicate id <id> on <m> templates — those templates are not offered to the CRM
```

*(Clarified 22 Sep, after the build, from a verification finding.)* The third form above is **superseded**;
no boot prints it. When some ids are duplicated, there is still exactly one line. It is the assignment line
(the first or second form), with
`; duplicate id(s) <id> on <m> templates, … — those templates are not offered to the CRM` appended, naming
every duplicated id. With no id missing, the line is the first form with the duplicate note appended. As in
`template(s)`, the `(s)` is printed as written. The build had printed only the duplicate line after a
successful assignment, and one line per duplicated id. The first fix then printed `id`/`ids` instead of
`id(s)`; the matrix's three DUP rows caught that (§3.7).

**The Settings routes** (`/integrations/odoo/services…`):
- `POST` gives the new template a fresh id.
- `PUT` (edit, including rename) and `PATCH …/archive` keep the id. A body `id` is ignored.
- **`DELETE` is refused with 409 `TEMPLATE_IN_USE`** when any CRM opportunity references the template's
  id. The error reads *"This service is used by CRM opportunities. Archive it instead."*
- `DELETE` is refused with 503 `CRM_STORE_UNAVAILABLE` while the CRM store is unavailable, because the
  references cannot be checked then.
- `serviceSummary` (the `GET` list) gains `id` and `crm`.
- Nothing else in these routes changes.

**Unchanged, by the operator's condition (until round 4a):**
- `resolvedProjectTemplate`, `findMatchingTemplate`, `recordPendingEngagements`,
  `expectedMonthlyTemplateTasks`, `createTemplateTasks` and every delivery-engagement path still find a
  template **by name**.
- The template's existing `recurring` flag is **not** the CRM's suggested type. `recurring` changes the
  tasks the old path creates ("Recurring task", in `createTemplateTasks`). The suggested type is the separate `crm` field
  and is read only by the new CRM.
- **Until round 4a, renaming "VAT Return" in Settings still affects the 7 live clients**, exactly as it
  does today. The equivalence harness records what that behaviour is on both builds (§1.12).

**Setting the CRM fields** is its own narrow write (§1.8 route 11), so setting a family can never touch a
template's stages. Only the exact Administrator can do it (Settings rule, Q72).

**A template is offered to the CRM** ("ready") when it has a well-formed, unique id, is not archived, and has
both `crm.family` and `crm.suggestedType`. Opportunities that already link a template keep showing it after
it is archived or renamed. They show the template's current name, looked up by id.

### 1.3 Stores

**`crm-records.json` gains the kind `opportunity`:**

```
{ kind: "opportunity", id, companyId, clientId, templateId, batchId, source,
  sale: { type, basis, amount, currency },
  stage, term, lost, existingAtCreation, history: [ entry, … ],
  version, createdAt, createdByAccountId, updatedAt, updatedByAccountId }
```

| Field | Rule |
|---|---|
| `id`, `companyId`, `clientId`, `batchId`, `…ByAccountId` | positive safe integers |
| `clientId` | names a `client` record **in the same file with the same `companyId`** |
| `templateId` | a well-formed template id. The template itself may be missing: that is a display state, not a malformed store. |
| `source` | a `CRM_SOURCES` key |
| `sale.type` / `sale.basis` | a type key; a basis valid for that type (§1.1) |
| `sale.amount` | a safe integer, 1 to 10,000,000,000, in whole units of `sale.currency`, excluding VAT (Q15) |
| `sale.currency` | `EGP` or `AED` |
| `stage` | a `CRM_STAGES` key |
| `term` | `null`, or `{ start: "YYYY-MM", months }` (recurring; `months` 1-120), or `{ end: "YYYY-MM-DD" }` (one-time). Present exactly when `stage` is `won`, and its shape matches `sale.type`. |
| `lost` | `null`, or `{ reasonKey, note, at, byAccountId }`. `note` is `null` or a valid note (§1.7), and is not `null` when `reasonKey` is `other`. |
| `existingAtCreation` | boolean (§1.6) |
| `history` | at least one entry. The first is `created`. |
| history entry | `{ event, stage, at, byAccountId }` plus, by event: `lost` adds `reasonKey` and `note`; `reopened` adds `note`. `event` ∈ `created`, `moved`, `lost`, `reopened`. `stage` is the stage the opportunity was at **after** the event. |

A client record is unchanged. The existing load rule applies: any record failing its shape, or an
opportunity whose `clientId` does not name a same-company client, makes the store **malformed**. The file is
then backed up and the CRM is switched off (Q35).

**`crm-settings.json`** (new, DATA_DIR root) is **one object**, not an array:

```
{ version: <integer ≥ 0>, exchangeRate: null | { rate: "<decimal string>", scaled: <integer>, asOf: "YYYY-MM-DD",
  updatedAt: <ISO>, updatedByAccountId: <positive integer> } }
```

- `rate` is 1-4 integer digits with an optional 1-4 decimal digits, greater than zero. `scaled` is
  `rate × 10,000` as an integer, so `"13.45"` is stored as `134500`. The two must agree.
- The file absent means `{ version: 0, exchangeRate: null }`.
- A malformed file (unparseable, wrong shape, `rate` and `scaled` disagreeing) is **backed up** (reason
  `malformed`) and marked unavailable:
  - the rate reads as **unavailable**, never as a number: `GET` answers `exchangeRate: null`,
    `available: false`;
  - the rate write answers 503 `SETTINGS_UNAVAILABLE`;
  - the file is not written while unavailable;
  - **the CRM itself stays on.**
- The boot log prints `[crm] settings=ready rate=<rate|none>` or `[crm] settings=unavailable (<reason>)`.

### 1.4 Money (Q15, Q16, Q88)

- An amount is whole units of the opportunity's own currency, excluding VAT.
- **Currency default (Q88):** when a service in a create request omits `currency`, the server uses `AED`
  if the client is tagged Dubai, else `EGP`. The form pre-selects the same default. The currency can be
  changed at create and later (PATCH), per opportunity. Changing a client's Dubai tag later does not change
  any existing opportunity's currency.
- **Annual value** (`annualValue(sale)`, shared module): `per_month` × 12, `per_quarter` × 4, `per_year`
  × 1, `total` × 1. The result is in the opportunity's currency.

### 1.5 Totals and the exchange rate

`pipelineTotals(opportunities, exchangeRate)` (shared module, used by the page) sums the annual values of the
given opportunities:

```
{ egp, aed, converted: <EGP integer> | null, total: <EGP integer> | null, rate: "<decimal>" | null, asOf: "<date>" | null }
```

- `egp` is the sum of `EGP` annual values; `aed` is the sum of `AED` annual values.
- With a rate, `converted` = round-half-up(`aed × scaled / 10,000`), computed in integers (BigInt, no
  floating point), and `total` = `egp + converted`.
- Without a rate, `converted`, `total`, `rate` and `asOf` are `null`.
- *(Clarified 22 Sep, after the build, from a verification finding.)* The contract's bounds allow a sum past
  2^53. **Every total (`egp`, `aed`, `converted`, `total`) is summed and converted in BigInt**, and a total above
  `Number.MAX_SAFE_INTEGER` is returned as its exact decimal string, never as a rounded Number. (One sale's
  annual value stays a Number: the bounds keep it at or below 1.2 × 10^11. The text sent to the matrix writer said
  "every figure"; it is narrowed here to what the code and the MONEY rows do.) The page formats either form. The build had returned a
  Number and lost exactness there.

**Display:**

| Case | What is shown |
|---|---|
| `aed = 0` | `LE <egp>` |
| `aed > 0`, rate set | `LE <total>` and, beside it, *"includes AED <aed> at <rate> EGP per AED (rate of <asOf>)"* |
| `aed > 0`, no rate | `LE <egp> + AED <aed>` and *"No AED rate is set, so AED is shown separately."* |

- A live rate is never fetched: no code path reads a rate from anywhere but `crm-settings.json`.
- Each pipeline column shows its own total, and the board header shows the open-pipeline total. Both
  cover only the cards the current filters show.

### 1.6 The starting stage (Q12)

The server computes the stage; a `stage` in the create body is ignored. `existingAtCreation` records the
answer on each opportunity, and the card's "Existing" tag reads it.

A client is **existing** when any of these holds:
1. *(a CRM engagement exists for it — none can exist before round 2; the rule is written here so round 2
   only has to add the kind)*;
2. it links an Odoo client (`odooPartnerId`) and a **delivery engagement row** (`engagements.json`, any
   status) has `clientId` equal to that partner id;
3. it links an Odoo client, and Odoo reports **at least one project** for it:
   `project.project search_read [["partner_id","child_of",<id>],["active","in",[true,false]]]` with
   `{ fields: ["id"], limit: 1 }` (read-only). The partner was checked to be in the client's company when it
   was linked (round 1a).

   *(Clarified 22 Sep, **together with the code**, not before it: the draft said `search_count`. Round 1a's audit
   fix routes every CRM call to Odoo through one wrapper that allows only `search_read` and `read`, so this is a
   one-row `search_read`. The contract text, the code and the matrix writer changed together; the first commit
   carrying the new text is the code commit. See §2.1.)*

- **Existing** → the stage is `assessment`; otherwise `new`. A client with only lost opportunities is new.
- Step 3 runs only when steps 1 and 2 do not settle it.
- If step 3 cannot be read, the create answers 503 `ODOO_UNAVAILABLE` and writes nothing.

### 1.7 Notes

A note is a string that, after trimming, is 1-512 code points long with no control, format, line or paragraph
separator characters (the same character rule as client names). Longer or multi-line notes are **refused**,
never truncated (Q36).

### 1.8 Routes

Every route sits behind the round-1a gate (§1.3 of 1a) and the company rule (§1.4 of 1a). Every write is
declared in `ROUTE_AUTHORITY` with one capability and in `docs/uid1620-expected-route-policy.mjs`. Every read
is on `STAFF_READ_ALLOWED`, because its handler scopes to the company, or is firm-wide by nature (templates,
the rate).

| # | Route | Capability | Notes |
|---|---|---|---|
| 1 | `GET /integrations/crm/opportunities` | `crmPipeline` (handler) | `?companyId=` (Administrator), `?includeLost=1` |
| 2 | `GET /integrations/crm/services` | `crmPipeline` (handler) | firm-wide: templates have no company |
| 3 | `GET /integrations/crm/clients/lookup?q=` | `crmPipeline` (handler) | pick an existing client in the lead form |
| 4 | `GET /integrations/crm/exchange-rate` | `crmPipeline` (handler) | firm-wide |
| 5 | `POST /integrations/crm/opportunities` | `crmPipeline` (declared) | multi-service create |
| 6 | `PATCH /integrations/crm/opportunities/:id` | `crmPipeline` (declared) | sale fields, source, term |
| 7 | `POST /integrations/crm/opportunities/:id/stage` | `crmPipeline` (declared) | move; Won takes the term |
| 8 | `POST /integrations/crm/opportunities/:id/lost` | `crmPipeline` (declared) | reason required |
| 9 | `POST /integrations/crm/opportunities/:id/reopen` | `crmPipeline` (declared) | note required |
| 10 | `PUT /integrations/crm/exchange-rate` | `crmFull` (declared) + exact Administrator | Settings |
| 11 | `PATCH /integrations/crm/services/:templateId` | `crmFull` (declared) + exact Administrator | Settings |

Routes 10 and 11 are Settings acts. After the declared capability they apply the **existing** Settings rule
(`settingsAdministratorOnly`): anyone but the exact Administrator gets 403
`{ error: "Only the Administrator can use Settings." }` with no `code`. That is the Settings screen's own
refusal, so the page's message matches the other Settings writes.

**An opportunity, as every route returns it:**

```
{ id, companyId, clientId, clientName, clientDubai, templateId, serviceName, family, serviceArchived,
  serviceMissing, source, type, basis, amount, currency, annualValue, stage, term, lost,
  existingAtCreation, daysInStage, stalled, batchId, history, version, createdAt, updatedAt }
```

- `serviceName` and `family` come from the template **looked up by id**, at read time. With no such
  template, `serviceMissing` is `true` and both are `null`.
- `daysInStage` = whole days (floor) since the `at` of the last history entry whose event is `created`,
  `moved` or `reopened`, against the server clock.
- `stalled` = `daysInStage > 14` and not lost (Q33).
- No labels are returned. The page takes every label from the vocabulary by key.

**1 · GET opportunities** answers `{ companyId, opportunities, exchangeRate }`:
- the company's opportunities, sorted by `id`;
- lost ones only with `includeLost=1`;
- `exchangeRate` as in route 4.

**2 · GET services** answers `{ services: [ { id, name, family, suggestedType, archived, ready } ] }`:
- every template with a well-formed, unique id, archived ones included (flagged), in the array's order;
- `ready` as defined in §1.2.

**3 · GET lookup** answers `{ companyId, clients: [ { id, name, dubai } ] }`:
- the company's **non-archived** clients whose `nameKey` contains `normalizeClientName(q)`, or whose name
  contains `q` case-insensitively;
- sorted by name, at most 20;
- `q` follows round 1a's search rule (2-160 code points), else 400 `QUERY_INVALID`.

**4 · GET exchange-rate** answers `{ available, version, exchangeRate: null | { rate, scaled, asOf, updatedAt } }`.

**5 · POST opportunities.** The body:

```
{ clientId, source, services: [ { templateId, type, basis, amount, currency? } ], companyId? }
```

Checked in this order; the first failure answers, and nothing is written:

| Check | Refusal |
|---|---|
| company (1a rule; `companyId` for the Administrator) | 403 / 400 / 503 as in 1a |
| `clientId` names a client **in the company** | 400 `CLIENT_INVALID` |
| that client is not archived | 400 `CLIENT_ARCHIVED` |
| `source` is a `CRM_SOURCES` key | 400 `FIELD_INVALID` |
| `services` is an array of 1-20 items | 400 `SERVICES_INVALID` |
| for each item, in order (the answer carries `{ index }`): | |
| · `templateId` names a template with a unique, well-formed id | 400 `SERVICE_UNKNOWN` |
| · that template is ready (§1.2) | 400 `SERVICE_NOT_READY` |
| · the same `templateId` does not appear earlier in this request | 400 `SERVICE_DUPLICATED` |
| · `type` is a sale type, and `basis` is valid for it | 400 `SALE_INVALID` |
| · `amount` is a safe integer from 1 to 10,000,000,000 | 400 `AMOUNT_INVALID` |
| · `currency`, if present, is `EGP` or `AED` | 400 `SALE_INVALID` |
| · no **open** (not lost) opportunity exists for this client and template | 409 `OPEN_OPPORTUNITY_EXISTS { index, opportunityId }` |
| the starting stage can be computed (§1.6) | 503 `ODOO_UNAVAILABLE` |
| **after the last `await`, in one synchronous section**, everything above is checked again | the same refusals |
| the session account has a name | 403 `SESSION_ACTOR_REQUIRED` |
| N ids can be allocated (the mark is raised by N in **one** sequence write) | 500 `SAVE_FAILED` |

**Success** answers 201 `{ opportunities: [...] }`, in request order:
- One record per service. They share `batchId` (the first new id) and the computed stage, and are
  independent afterwards (Q14).
- `history` is `[ { event: "created", stage, at, byAccountId } ]`; `term` and `lost` are `null`; `version`
  is 1.
- **One store write and one audit entry for the whole lead:** category `crm`, message
  `created N CRM opportunit(y|ies) for client #<clientId>`, facts
  `{ recordId: <largest new id>, recordIds, companyId, clientId, batchId, stage, templateIds }`.
  - `recordId` is the largest id, so the sequence's audit floor (1a §1.2) covers the whole batch.
- **Notification:** the client's Client Handler is notified once per lead, under 1a's rule (rollout `all`
  only; not when the handler is the caller; a failure never undoes the write):
  - type `crm_opportunity`, `targetAccountId` the handler;
  - message *"New opportunity for <client>: <n> service(s)."*;
    *(Clarified 22 Sep, from the claim check, §3.10: in this user-facing message `(s)` is a plural. The build
    prints "1 service." or "3 services.", and the matrix accepts either reading. The boot lines of §1.2 print
    `(s)` as written.)*
  - `dedupeKey` `crm:batch:<batchId>:handler:<handlerId>`.
  - *(Clarified 22 Sep, after the build, from a verification finding.)* The stored handler is **re-checked when
    the notification is sent**, with the rule that chose them: active, not a client account, in the client's
    company, and holding a CRM capability. If they no longer qualify, for example because they moved to the
    other company since the client was saved, the lead is still created and **nobody is notified**. The build
    checked only "active", and would have told a handler in the other company about this company's lead.

**The id routes (6-9)** begin with the same checks, in this order:

| Condition | Answer |
|---|---|
| a non-admin caller has no company, or names a different `companyId` (query or body) | 403 `NO_COMPANY` / `COMPANY_MISMATCH` |
| `:id` is not a positive integer, is not an opportunity, or is in another company (the Administrator may address any) | 404 `NOT_FOUND` |
| `version` is not an integer | 400 `VERSION_REQUIRED` |
| `version` differs from the stored one | 409 `VERSION_CONFLICT { currentVersion }` |

Each then has no `await`: every check and the write are one synchronous section. **Success** answers 200
`{ opportunity }` with `version + 1`, `updatedAt` and `updatedByAccountId` from the session, and one audit
entry (category `crm`, facts including `recordId` and `companyId`).

**6 · PATCH.** The body is `{ version, type?, basis?, amount?, currency?, source?, term? }`.

| Condition | Answer |
|---|---|
| the opportunity is lost | 409 `OPPORTUNITY_LOST` |
| any of `clientId`, `templateId`, `stage`, `lost`, `history`, `companyId`, `batchId`, `existingAtCreation` is present | 400 `FIELD_NOT_EDITABLE` |
| none of the editable fields is present | 400 `NO_CHANGES` |
| the resulting `type` and `basis` are not a valid pair (changing `type` requires a `basis` valid for the new type) | 400 `SALE_INVALID` |
| `amount` invalid | 400 `AMOUNT_INVALID` |
| `currency` invalid | 400 `SALE_INVALID` |
| `source` invalid | 400 `FIELD_INVALID` |
| `term` present while the stage is not `won` | 400 `TERM_NOT_EDITABLE` |
| at `won`: the resulting `term` does not match the resulting `type` (changing `type` at Won requires a new `term` in the same request) | 400 `TERM_INVALID` |
| the session account has a name | 403 `SESSION_ACTOR_REQUIRED` |

- The audit message is `updated CRM opportunity #<id>`, with facts `{ recordId, companyId, changed }`.
- `changed` lists the fields whose values differ. A PATCH that changes nothing still writes and counts
  as a version.

**7 · Stage.** The body is `{ version, to, term? }`.

| Condition | Answer |
|---|---|
| the opportunity is lost | 409 `OPPORTUNITY_LOST` |
| `to` is not a `CRM_STAGES` key | 400 `STAGE_INVALID` |
| `to` equals the current stage | 400 `STAGE_UNCHANGED` |
| the current stage is `won` (nothing moves back from Won; Lost is its own route; Signed is round 2) | 409 `STAGE_LOCKED` |
| `to` is `won` and `term` is missing or does not match `sale.type` | 400 `TERM_INVALID` |
| `to` is not `won` and `term` is present | 400 `FIELD_INVALID` |
| the session account has a name | 403 `SESSION_ACTOR_REQUIRED` |

- Any move among `new`, `assessment` and `proposition` is allowed, forwards or backwards (Q19), and so is
  any of them to `won`.
- Success sets `stage`, appends `{ event: "moved", stage: to, at, byAccountId }`, and at `won` sets `term`.
- The audit message is `moved CRM opportunity #<id> to <to>`.

**Terms (Q21):**
- **Recurring:** `{ start: "YYYY-MM", months }`. The month is 01-12, the year 2000-2100, and `months` an
  integer 1-120.
- **One-time:** `{ end: "YYYY-MM-DD" }`, a real calendar date from 2000 to 2100.
- A term object with any other key is refused (`TERM_INVALID`).

**8 · Lost.** The body is `{ version, reasonKey, note? }`.

| Condition | Answer |
|---|---|
| already lost | 409 `OPPORTUNITY_LOST` |
| `reasonKey` is not a `CRM_LOST_REASONS` key | 400 `REASON_INVALID` |
| `reasonKey` is `other` and `note` is missing or blank | 400 `NOTE_REQUIRED` |
| `note` present and not a valid note (§1.7) | 400 `NOTE_INVALID` |
| the session account has a name | 403 `SESSION_ACTOR_REQUIRED` |

- Lost is allowed from any stage, `won` included.
- Success sets `lost = { reasonKey, note, at, byAccountId }` (`note` is `null` when absent) and keeps
  `stage` as it was, so reopen knows the last stage.
- It appends `{ event: "lost", stage, at, byAccountId, reasonKey, note }`.
- The audit message is `marked CRM opportunity #<id> lost`, with facts
  `{ recordId, companyId, reasonKey }`.

**9 · Reopen.** The body is `{ version, note }`.

| Condition | Answer |
|---|---|
| not lost | 409 `OPPORTUNITY_NOT_LOST` |
| `note` missing or blank | 400 `NOTE_REQUIRED` |
| `note` not a valid note | 400 `NOTE_INVALID` |
| the client is archived | 400 `CLIENT_ARCHIVED` |
| another open opportunity exists for the same client and template | 409 `OPEN_OPPORTUNITY_EXISTS { opportunityId }` |
| the session account has a name | 403 `SESSION_ACTOR_REQUIRED` |

- Success sets `lost = null`, keeps `stage` (and the term, at `won`), and appends
  `{ event: "reopened", stage, at, byAccountId, note }`.
- The stall clock restarts at the reopen.
- The audit message is `reopened CRM opportunity #<id>`.

**10 · PUT exchange-rate.** The body is `{ version, rate, asOf }`, or `{ version, rate: null }` to clear.

| Condition | Answer |
|---|---|
| declared capability `crmFull` missing | 403 `{ error }` (the shared wrapper) |
| not the exact Administrator | 403 `{ error: "Only the Administrator can use Settings." }` |
| settings unavailable | 503 `SETTINGS_UNAVAILABLE` |
| `version` not an integer | 400 `VERSION_REQUIRED` |
| `version` differs | 409 `VERSION_CONFLICT { currentVersion }` |
| `rate` not `null` and not a string or number matching §1.3's rule, or zero | 400 `RATE_INVALID` |
| `rate` set and `asOf` not a real `YYYY-MM-DD` date from 2000 on, and no later than the server's UTC date plus one day | 400 `DATE_INVALID` |
| the session account has a name | 403 `SESSION_ACTOR_REQUIRED` |

- Success writes `crm-settings.json` (atomic) and one audit entry (category `crm`, message
  `set the AED to EGP rate` or `cleared the AED to EGP rate`, facts `{ rate, asOf }`).
- It answers 200 with route 4's body.

**11 · PATCH services/:templateId.** The body is `{ family?, suggestedType? }`.

| Condition | Answer |
|---|---|
| declared capability `crmFull` missing | 403 `{ error }` (the shared wrapper) |
| not the exact Administrator | 403 Settings refusal (as route 10) |
| no template with that id (or its id is duplicated) | 404 `NOT_FOUND` |
| neither field present | 400 `NO_CHANGES` |
| `family` present and not a `CRM_FAMILIES` key or `null` | 400 `FIELD_INVALID` |
| `suggestedType` present and not a sale type or `null` | 400 `FIELD_INVALID` |
| the session account has a name | 403 `SESSION_ACTOR_REQUIRED` |

- Success sets only `crm` on that template: no other field of any template changes, and the array order
  is unchanged.
- It writes `service-templates.json` atomically, with the audit entry (category `service`, message
  `set CRM fields on service template <id>`, facts `{ templateId, family, suggestedType }`).
- It answers 200 `{ service }` (route 2's item shape).

### 1.9 Company

The 1a rule applies to every route here, with these additions:
- An opportunity's `companyId` is always its client's `companyId`. The create takes it from the client,
  after the client was found in the caller's company.
- Templates and the rate are firm-wide. Routes 2 and 4 ignore `companyId`, and routes 10 and 11 are
  Administrator-only.
- Route 3 takes the company exactly as route 1 does.

### 1.10 The page

- **The Pipeline tab becomes available** (`CRM_TABS`). It needs `crmPipeline`; the Clients tab still needs
  `crmFull`.
- **The board** has four columns, New → Won, built as the design builds them:
  - Each column shows its count and value total (§1.5) and the stage's one-line exit hint.
  - Family pills (All plus the families of ready templates, in vocabulary order) and a search box
    (client or service name, case-insensitive) filter the cards. The totals follow the filter.
  - Each card shows: the client; the "Existing" tag; the service and its family; the Recurring or One-time
    tag; the amount with its currency and basis; the days in stage, with the stalled mark over 14; at Won,
    the term; and the Move, Edit and Lost actions.
  - A "Show lost" toggle lists lost opportunities with their reason, and a Reopen action that asks for a
    note.
- **The lead panel** ("New lead"):
  1. **Client.** A lookup of existing clients (route 3). If none fits, the round-1a client form opens in
     place: search before create, handler, Dubai. The new client is then selected. A pipeline-only user
     can do this without the Clients tab.
  2. **Services.** Chips of the ready templates, grouped by family. Each chosen service gets its type
     (pre-filled from `suggestedType`), its basis, an amount and a currency. The currency is pre-filled AED
     for a Dubai client, else LE.
  3. **Source.**
  4. **Stage.** Shown as *"set automatically"*.

  The panel lives in the App-owned `crmHub` state, so navigating away keeps what was typed.
- **Moving to Won** asks for the term: start month and months, or the end date. **Lost** asks for the
  reason and, for Other, a note.
- **Settings → CRM** (Administrator):
  - the AED-to-EGP rate and its date, with the current value and when it was set;
  - for each service template, its family and suggested type, saved through route 11;
  - templates not yet ready are marked *"not offered in the CRM"*.
  - *(Clarified 22 Sep, after the build, from verification findings.)*
    - The section reloads on every visit to Settings, and whenever the template list above it changes. That
      covers a template created, renamed, archived or deleted in "Services & checklists". What is being typed
      is kept. The build loaded it once per session.
    - A refused delete in "Services & checklists" (§1.2: 409 `TEMPLATE_IN_USE`, or 503 while the CRM store
      is unavailable) shows the server's `error`, and keeps an edit in progress. The build swallowed it.
- Every string comes from the vocabulary. Every error shown is the server's `error`.

### 1.11 Names the tests rely on

| File | Exports |
|---|---|
| `server/crm-core.mjs` | round 1a's exports, plus `validateCrmRecords(value)` (now also opportunities), `validateNote(raw)`, `validateTerm(type, term)`, `validateSale({ type, basis, amount, currency })`, `decideStageMove({ stage, lost, to, type, term })`, `parseExchangeRate(raw)`, `validateCrmSettings(value)`, `daysInStage(history, nowMs)`, `isTemplateId(value)`, `templateIdProblems(list)`, `newTemplateId()` |
| `shared/crm-money.mjs` (new; server and page) | `annualValue(sale)`, `pipelineTotals(opportunities, exchangeRate)`, `convertAedToEgp(aed, scaled)` |
| `shared/crm-vocabulary.mjs` | the lists in §1.1 (each an ordered frozen array of `{ key, label }`), `CRM_ERRORS` with every new code, `CRM_NOTIFICATIONS.newOpportunities(clientName, count)` |

The decision functions return `{ ok: true, value }` or `{ ok: false, code }`, and `code` is the route's code.

### 1.12 Evidence required

1. **The contract matrix** (`docs/crm-r1b-matrix.mjs`):
   - written from this contract by an agent that has not seen the implementation;
   - run on the base (round 1a, `aff43c5`) before the code exists;
   - it starts the real server on a disposable DATA_DIR, against a loopback Odoo mock;
   - every route and every refusal row above, the company rule on every route, the synchronous re-check
     (a request that races a second one across the create's `await`), the boot lines, the malformed
     settings file, and the template-id assignment (backup present, checked write, failed write rolled
     back);
   - **Q87 rows:** `desiredRosterAccounts` maps the short title, with a hyphen and with an en dash, in
     both companies, to `crm_executive`.
2. **The live-clients equivalence harness** (`docs/crm-r1b-live-clients.mjs`, Q89):
   - Seven synthetic delivery rows shaped like the live ones: ids 4-10; `leadId: null`; positive
     `clientId`; `service: "VAT Return"`; `termStart 2026-07`; 12 months; three generated periods;
     `closingOffsetDays 7`; an existing `projectId`; status `active`.
   - The VAT Return template in its live shape: 6 stages, 19 tasks, `stagePhases`, **no id**.
   - Run **the same scenarios on the base and on this branch**, each against a recording mock:
     - boot with `AUTO_MONTHLY_ENGAGEMENTS_ENABLED` on;
     - `POST /engagements/:id/materialize` for each row;
     - a Settings save of the template, unchanged;
     - a Settings rename of the template.
   - Compare: the full ordered list of Odoo calls (model, method, arguments), the final
     `engagements.json`, and `service-templates.json`.
   - **Pass** means the call lists and `engagements.json` are identical, and the template file differs
     only by the added `id` (and, where set, `crm`).
   - The harness prints what the rename does on both builds, whatever it is.
3. **The rendered page** (`docs/crm-r1b-rendered.mjs`, headless Chrome against a Vite build of this
   branch): board, filters, totals with and without a rate, create lead (existing client and new client),
   move to Won with a term, Lost with Other and a note, reopen, and the Settings CRM section.
4. **Mutation** (`docs/crm-r1b-mutants.mjs`): each guard in §1.8 disabled in turn must turn a predicted row
   red. The runner rules from round 1a apply: edits accumulate per file, and a crash or a short run is
   inconclusive, never a survivor. *(Clarified 22 Sep, from the claim check, §3.10: the runner covers a named
   selection of §1.8's guards, not each one, so this requirement is only partly met; §3.4 names the selection.)*
5. **Regression:** the existing suites that import the changed modules or census the routes, run on the
   base and on this branch, from a **deliberate list**. Live probes are excluded: nothing reads a `.env`
   or names a non-loopback host.


---

## 2. What was built

| File | Change |
|---|---|
| `shared/crm-vocabulary.mjs` | The §1.1 lists: stages, families, sale types, bases, sources, lost reasons, currencies. Also the stage exit hints, every new CRM label, error and notification, and the Pipeline tab made available. (One new fallback message outside the CRM, in the Settings template editor's delete, is written in `App.jsx`: "The service could not be deleted.") `VERSION_CONFLICT` now says "record", not "client". |
| `shared/crm-money.mjs` | **new, pure.** `annualValue` (one sale; a Number, since the contract's bound keeps it at or below 1.2 × 10^11), and `convertAedToEgp` and `pipelineTotals`, which sum and convert in BigInt with one round-half-up rule. A total past `Number.MAX_SAFE_INTEGER` is returned as its exact decimal string. The page and the tests import the same functions. |
| `server/crm-core.mjs` | The opportunity store shape, including the cross-record rule. Also note, term, sale and stage decisions; `daysInStage`; template-id helpers; the rate parser; and the settings-file check. |
| `server/index.js` | **Template ids:** assigned at boot, with a backup and a checked write, and rolled back on failure. **Template routes:** `POST /services` gives an id; `DELETE /services` is refused when a CRM opportunity links the template; `serviceSummary` carries `id` and `crm`. **The settings store**, with the malformed rule. **Routes 1-11.** **Declarations:** seven `ROUTE_AUTHORITY` entries and one `STAFF_READ_ALLOWED` pattern. **Odoo:** the starting-stage Odoo read goes through round 1a's read-only wrapper. **From the verification pass (§3.7):** the notification re-checks the stored handler; every forward write of `service-templates.json` is atomic (§1.2 names the two that are not); the template-id boot line is exactly one line; round 1a's sequence rule counts only `crm` entries that name a record. |
| `src/components/views/CrmPipeline.jsx` | **new.** The board, filters, totals, lead panel, the Won, Lost, Reopen and Edit dialogs, and the lost list. |
| `src/components/views/CrmHubView.jsx` | The Pipeline tab is the default for a pipeline user. Round 1a's client form is built once and shown in the Clients tab, or inside the lead panel when a lead's client is new. |
| `src/components/views/CrmSettingsSection.jsx` | **new.** Settings → CRM: the rate and each template's family and suggested type. It holds no state and makes no request. It reloads on each visit and whenever the template list changes (`templatesKey`). |
| `src/App.jsx`, `SettingsView.jsx` | App-owned `crmHub.pipe` and `crmSettingsUi` state, plus three Settings actions (`loadCrmSettings`, `saveCrmRate`, `saveCrmServiceFields`) that SettingsView takes from `useActions()`. The existing template delete now shows a refusal instead of swallowing it. |
| `src/styles.css` | The board, lead panel and Settings styles. At 720 px and below, the lead, edit, Settings and lost-list rows collapse to one column, and the board becomes a row of four columns (each at least 78% of the screen) that scrolls sideways inside its own box. |
| Existing suites | The census numbers: 80 routes, 80 declared, capability 63, 79 built. The route policy gains seven entries. `isExactAdministrator` sites go from 12 to 13, the new one named. Round 1a's rendered and matrix harnesses gain the new tab set and route count. |

### 2.1 Where the build departed from the contract, and why

- **§1.6 step 3 uses `search_read`** of one id (`limit: 1`), not `search_count`.
  - Round 1a's audit fix sends every CRM call to Odoo through one wrapper that allows only `search_read` and
    `read`.
  - **This came with the fix, not before the code.** By the builder's account, the first draft of the code,
    never committed, used `search_count` through `executeOdoo`; git holds no copy of it, and every committed
    version uses the wrapper. Round 1a's audit fix introduced the wrapper (`17c4753`, 22 Sep 00:33). The code,
    the contract and the matrix writer were changed together, and the first commit carrying the new text is the
    code commit. The pre-code contract commit (`a6f494d`, now `59f422a`) still says `search_count`.
- **The page reads the rate from route 4.** It falls back to route 1's `exchangeRate` only if route 4 does not
  answer 200. Both routes are implemented as the contract says.
  - The Settings screen reads routes 2 and 4 too. `docs/settings-guarded-set.mjs` recognises a route as
    shared, so correctly unguarded, by seeing another screen fetch it with a literal URL.
  - So the pipeline fetches routes 2 and 4 literally.
- **The Settings calls are App actions.** They are not in the section's own file, for the same suite: it derives
  "what Settings owns" from SettingsView's `useActions()` closure. A fetch in a separate component read as
  another screen's, and the suite then flagged routes 10 and 11 as guarded routes Settings did not own. That
  failing run was not kept; the code carries comments giving this reason, and the suite passes 19/19 (§3.5).


---

## 3. Evidence

All runs are local, against loopback Odoo mocks whose hostnames are asserted (now by the shared check,
`docs/lib/odoo-loopback.mjs`). I built this round, so none of this is an audit. Each figure names the tree it
was measured on:
- **the build:** `7264e93`, this round's final code and harnesses. It is `06f1eb8` plus one harness change,
  round 1a's rendered check (§3.7); `git diff --stat 06f1eb8 7264e93` names that one file. So:
  - figures that run that harness (round 1a's rendered check, its four rendered mutants, the sweep) were
    measured on `7264e93`;
  - every other figure labelled "the build" was measured on `06f1eb8`, and runs nothing the change touched.
  Each ran from a clean detached worktree of its commit, with `git status` empty before and after;
- **the branch tip:** `79c33ad`, `7264e93` plus two comments and one row note, corrected after the record's claim
  check (§3.10). On it the matrix is 943/943, with the corrected note;
- **`06455bb`**, where the verification fixes landed. It differs from `06f1eb8` only in the boot line's
  duplicate note (§3.7). Figures from it are labelled;
- **`da7784c`**, the build as the verification pass found it (§3.7);
- **the parent:** `17c4753`, round 1a with its audit fixes. Its tree is round 1a's clean snapshot.

### 3.1 The contract matrix, `docs/crm-r1b-matrix.mjs`

- **Who wrote it:** a separate agent, from the contract, while the build was being written. It was told not to
  open round 1b's implementation, and its transcript never touches a round 1b path. Round 1a's code (the base)
  was readable and runnable to it. **Blindness was an instruction**; beyond that transcript no log can prove it.
  The reports and the timeline are kept in `t1-new-crm-r1b-matrix-review.md`, with only local paths redacted.
- **What ran first:** the agent reports a base run of its first draft (877 rows, 96 pass); that report carries
  no time. The build's first run against the draft was at 00:43. **The version reported here is later.** It took its final form after that first run, from the review below, the
  builder's two edits and the post-build clarifications (§3.7). The final version first ran on the base after the
  build had already run the draft.
- **Who reviewed it:** a second agent, adversarially, under the same instruction. It found **18 defects**. Its
  report is kept, and they included:
  - rows that could not fail (sort orders equal to insertion order; a `TEMPLATE_IN_USE` control run before any
    opportunity existed);
  - fixtures a wrong build passes (the starting-stage delivery row matched by name; a rollback that dropped
    every id);
  - missing coverage: races on the id routes, no company pair, pipeline-only success on routes 7-9, the
    six tab flags.

  **The original agent fixed all 18, under the same instruction.** Its report says what it did for each, and
  lists at least four places where it departed from the reviewer's suggestion (requiring ids made a mode, defect
  13 moved to F2, defect 1's T2 row, defect 8's control), with its reasons.
- **The builder's edits** (marked `BUILDER EDIT` in the draft harness; in the reported harness one is attributed
  in a comment and the other is labelled a clarification):
  - Six rows read a field with `x?.k ?? "<absent>"`. `??` treats `null` as missing, so the correct `null`
    could not pass for any implementation. They now use a `hasOwnProperty` read.
  - Two rows graded the draft's literal reading of the one-time bases (§1.1). The SALE row that failed was
    changed and a sibling was added. The MONEY row that passed was later removed by the matrix writer.

  **Both were found on the first run against the build, and are reported here, not folded in quietly.**
- **The verification pass's rows:** the same matrix writer added rows for the five post-build clarifications
  (§3.7). It was sent the contract text as quoted, with the same instruction not to open the implementation. The
  rows: HANDLER, DUP2 and DUP3 (and a changed DUP row), seven "written atomically" rows (six for the template
  file, one for `crm-settings.json`), SEQ-ledger, SEQ-rate and
  SEQ-client, MONEY past 2^53, and ROTPL. It ran them on the base first: 942 rows, 100 pass. Its report is §4 of
  `t1-new-crm-r1b-matrix-review.md`.
- **Size:** 943 rows (942 on the parent: one RATE row exists only where route 10 answers), 23 server boots, in
  these phases:
  - M: pure modules;
  - T1/T2: rollout admin, then all;
  - F1, F1b, F2: the id write and backup failing, then recovering;
  - DUP, DUP2, DUP3, MALID: duplicate, duplicate-and-missing, and malformed ids;
  - SEED: old timestamps;
  - three malformed stores and two malformed settings files;
  - NOPAIR: a boot with no company pair;
  - HANDLER: stored handlers that no longer qualify;
  - SEQ-ledger, SEQ-rate and SEQ-client (each rate and client phase rebooted once): the sequence evidence;
  - ROTPL: a read-only template file.

| Tree | Result |
|---|---|
| **The build** (`06f1eb8`) | **943 / 943** |
| `06455bb` | 940 / 943: the three DUP boot-line rows (§3.7) |
| **Parent** (`17c4753`) | 100 pass / 842 fail, of 942 |

**Per class at the build** (all full): VOCAB 26, MONEY 30, STORE 42, NOTE 12, TERM 45, SALE 17, STAGE 46,
RATE 71, SETTINGS-STORE 27, DAYS 7, TEMPLATE-ID 71, Q87 7, CENSUS 14, ODOO 5, BOOT 6, SERVICES 11,
TEMPLATE-CRM 39, ORDER 67, AUDIT 24, GATE 30, COMPANY 54, SETUP 3, RACE 10, CREATE 55, NOTIFY 11, SWITCH 22,
SHAPE 5, EXISTING 14, IDROUTE 36, PATCH 39, LOST 26, REOPEN 17, READ 30, MALFORMED 18, SEQUENCE 3, LABELS 3.

**The 100 rows that pass on the parent** each carry their reason in the run output:
- **STORE 30:** the refused store shapes. Round 1a rejects any opportunity record, and each has a control that
  fails.
- **Q87 7:** the roster path already maps the short title (§0).
- **MALFORMED 18:** round 1a treats any opportunity store as malformed. The control fails.
- **GATE 18:**
  - 14 refusals on routes 5-11: round 1a's gate answers every `/integrations/crm` path, existing or not, so it
    refuses before any route. Seven are a CRM holder under rollout `admin`, seven an account with no CRM key
    under `all`;
  - 4 controls from existing layers: two not-signed-in 401s and two client-portal 403s.
- **TEMPLATE-ID 10:**
  - 7 absence rows ("nothing written", "the preset id kept"). Each is paired with a row that shows the build
    does write, and that row fails on the parent;
  - 2 controls of unchanged Settings behaviour: an unreferenced delete still deletes, and a duplicate name is
    still refused 409;
  - ROTPL, which cannot fail on this host (§4).
- **SEQUENCE 1:** the control that a real client's entry still counts as evidence. It shows the two new rows do
  not pass by switching the check off.
- **BOOT 6, SETUP 3, CENSUS 2, LABELS 1, ODOO 4:** controls and run health.

**Q87 rows:** four rows check that `desiredRosterAccounts` maps "Sr. Executive - Strategic Partnerships", with a
hyphen and with an en dash, in both companies, to `crm_executive`. Three are controls: the long title maps to it,
and two non-CRM titles map to `staff_basic`. 7/7 on both trees. **They pass on the parent because the behaviour
already existed.** They are the pin §0 promised, not a fix.

### 3.2 The seven live VAT clients (Q89), `docs/crm-r1b-live-clients.mjs`

Written by the same agent, under the same instruction, and hardened after the review (reports in
`t1-new-crm-r1b-matrix-review.md`). **Then edited by the builder**, marked `BUILDER EDIT (22 Sep)`:
`compareTemplates` compares a run-assigned id by shape, not by value (without that, this build against itself
failed with "an existing id changed"), and `ODOO_URL` goes through the loopback check.

**Setup:**
- The **same** scenarios run on the parent and on this build, each against a recording Odoo mock.
- The fixture is seven delivery rows shaped like the live ones (ids 4-10, `leadId: null`, VAT Return, July 2026,
  12 months, three generated periods, `closingOffsetDays` 7).
- The template is the one the parent itself seeds (6 stages, 19 tasks, `stagePhases`, no id).

**Scenarios:**
- (a) the startup monthly job;
- (b) materialise all seven;
- (c) an unchanged Settings save, then materialise;
- (d) a rename, then materialise;
- (a2), (b2), (d2): the same with a decoy template ahead of VAT Return. This separates "found by name" from
  "fell back to the first template".

**The verdict compares:**
- every Odoo call in order, with model, method, args and kwargs;
- `engagements.json`;
- the template file, which may differ only by an added id;
- a digest of each HTTP answer: status, batch states and counts, `createdTasks`, and, in (b), (b2) and (c), any
  error (the rename scenarios' digests carry no error field). The Settings PUT's
  full body differs by design (this build adds the template's `id` and `crm`), so full bodies are not compared.

It requires an id on every template of this build. Premise checks prove the scenarios ran: base (b) answers
three complete batches of 19, and (a) makes milestone calls.

| Run | Result |
|---|---|
| **Parent `17c4753` vs the build `06f1eb8`** | **EQUIVALENT, 7 / 7**, with an id required on every template of the build. The calls are identical (169, 169, 25, 27, 169, 169, 48), `engagements.json` is identical, the templates differ only by the id, and the answer digests are identical. The same on `06455bb`, and on `06455bb` against itself |
| Controls (the agent's, on the base) | self vs self 7/7; the same run requiring ids 0/7 (no ids on the base); a sabotaged `engagementPeriods` 0/7; a Settings save setting `recurring` 4/7 |

**Found, and the same on both trees (existing behaviour, left for round 4a by the operator's condition).** If
"VAT Return" is **renamed** in Settings, the old creation path cannot find it by name and falls back to the
first template:
- With VAT Return alone, that is the renamed template itself. Row 4, materialised through the manual route after
  the rename, is unchanged (three complete batches of 19, no task created). The other six rows and the monthly
  job were not run after a rename; that they behave the same is inferred. The rename still writes an Odoo
  `crm.tag` for the new name.
- **With another template ahead of it, the seven clients' monthly materialisation would create that other
  template's tasks in the VAT projects** and mark the months "unexpected". It also writes an Odoo `crm.tag` for
  the new name.

**Until round 4a, "VAT Return" should not be renamed, and no template should be put ahead of it.**

### 3.3 The rendered page, `docs/crm-r1b-rendered.mjs`

Real server, real client (Vite), headless Chrome over CDP, synthetic fixture. **39 / 39** on the build
(`06f1eb8`), and 39 / 39 on `06455bb`.

| Row | What it checks |
|---|---|
| P1 | The page lands; Pipeline and Clients are available; Pipeline is selected. |
| P2 | Four columns in order with their exit hints; the seeded 20-day card is marked stalled. |
| P3 | A lead for an existing client, through the lookup: the card, `LE 1,000 Per month`. |
| P4 | A lead for a **new Dubai client created inside the lead panel**: the currency is pre-set to AED (Q88), and it is on disk as AED. |
| P5 | No rate: `LE 12,000 + AED 5,000`, with the note. |
| P6 | Settings → CRM sets 13.45 as of 2026-09-20; the total becomes `LE 79,250`, naming the rate and date. |
| P7 | The family pill and search filter the cards, and the column total follows. |
| P8 | Move → Won asks for the term; the card shows "From 2026-10, 12 months". |
| P9 | Lost with Other and no note shows the server's refusal; with a note the card leaves; Show lost lists it; Reopen puts it back. |
| P10 | A half-typed lead survives leaving the page, with the view proven to unmount. |
| P11 | No exception and no console error. |
| P12 | At 390 px the page does not overflow its container; the board scrolls inside its own box. |
| P13 | In "Services & checklists", deleting a template an opportunity links shows the server's `TEMPLATE_IN_USE` text, and the template stays (§3.7, finding 5). That an edit in progress is kept is **not** graded. |
| P14 | A template created in "Services & checklists" appears in Settings → CRM without a browser reload (§3.7, finding 4). |

**Round 1a's rendered check on the build (`7264e93`): 14 / 14** (and 14 / 14 on `06455bb` with the earlier hop).
Three changes:
- Its tab rows now expect Pipeline and Clients available, with Pipeline selected.
- **Its first-load row was split in two, after a mutant survived.** With Pipeline as the default tab, the Clients
  tab's error banner is not on screen at first load. The Clients list still loads at mount, so a stale answer
  written there went unseen. The row now checks the Pipeline tab's banner, opens Clients, and checks that
  banner too. Round 1a's `view-race-guard` mutant is killed again.
- **Its ordering hop was rebuilt twice.** It now holds every company-less answer until the first load is over,
  then releases them together, so each lands after every part of the good load. `/data` is released by an event
  (a company-less request, or the CRM view having mounted), not after 8 s. Firm-wide reads (templates, rate) are
  never held.
  - The first version released every held answer after the first scoped answer from any route, and it held the
    pipeline's firm-wide reads. The pipeline's good load landed last, and a new `view-pipeline-race-guard` mutant
    survived.
  - The second ordered the race per route, 50 ms after each route's scoped answer. Its kills depended on the
    machine's speed; the probes that show it, and the variant runs, are in §3.7.

### 3.4 Mutation, `docs/crm-r1b-mutants.mjs`

- **55 mutants** over a selection of §1.8's guards: create, starting stage, id routes, patch, stage, term, lost,
  note, reopen, rate, settings and template. Also money, store, template-id, census and page mutants, and seven
  for the verification fixes (§3.7). Each has its predicted class written down before the run.
- Round 1a's runner rules apply: edits accumulate per file, and a crash or a short run is inconclusive. The runner
  also refuses to start on a baseline with any red row. It did refuse on `06455bb`, whose baseline had the three
  DUP rows red (§3.7).
- **On the build (`06f1eb8`): 55 killed on prediction, 0 outside it, 0 survived, 0 inconclusive.** Run as four disjoint groups (13 + 14 + 14 + 14 = 55, each name once),
  each its own runner, with its own copy of the app and its own baselines: the matrix at 943/943 in all four, and
  the rendered check at 39/39 in group 1, which holds all five rendered mutants (a runner builds only the
  baselines its mutants use).
- Earlier passes, on the working tree that became `da7784c` (the log ends 24 s before that commit): 48/48,
  against the matrix at 918 rows and the rendered check at 36. Before the
  matrix's review: 48/48 against 878 and 34.
- **Round 1a's own mutants, on the build: 42 killed of 42, 0 survived, 0 inconclusive, none declared
  equivalent.** The baselines were round 1a's matrix at 470/470 and its rendered check at 14/14.
  - The 38 that run round 1a's matrix were measured on `06f1eb8`. They do not run the one file `7264e93`
    changes.
  - The four rendered mutants were killed on `06f1eb8`, with the per-route hop, and again on `7264e93`, with
    the event-driven hop. On `7264e93` the two race mutants were killed in three runs of three (§3.7).
  - Three of the runner's anchors changed, each marked:
    - `notify-suppression` now names its function;
    - `notify-self` now includes the line before it (round 1b's notification repeats both guard lines);
    - `staff-read` follows the widened allow-list line.
  - It gains one mutant for this round's page, `view-pipeline-race-guard`.
  - **The first run on round 1b (41 mutants, at 03:52, before either harness change) found `view-race-guard`
    SURVIVING.** That is how the
    blinded first-load row above was found. Which of the harness's two defects hid it is measured in §3.7.

### 3.5 Existing suites touched by this round

From the sweep of the build (`7264e93`, §3.6):

| Suite | Result on the build | What changed |
|---|---|---|
| `docs/crm-r1a-matrix.mjs` | 470 / 470 | declared routes 73 → 80 |
| `docs/crm-r1a-rendered.mjs` | 14 / 14 | the tab rows, the two-tab first-load row, and the event-driven hop (§3.3, §3.7) |
| `docs/crm-r1a-mutants.mjs` | 42 / 42 on its own (§3.4); a timeout in the sweep, as on the parent | three anchors; one new mutant |
| `docs/uid1739-company-scope-matrix.mjs` | 25 / 25 | `isExactAdministrator` sites 12 → 13, the new one named by shape; the client-PATCH pattern anchored to its handler (§3.7, finding 2) |
| `docs/settings-guarded-set.mjs` | 19 / 19 | none. It found two things, both fixed in the build, not in the suite: the Settings section's calls must live in App's Settings closure, and the pipeline must fetch routes 2 and 4 literally (§2.1) |
| `docs/odoo-loopback-census.mjs` | 13 / 13, as the sweep's gate (129 scripts graded) | this round's harnesses apply the check |
| `docs/crm-odoo-read-only.mjs` | 10 / 10 | the starting-stage Odoo read is inside the wrapper |
| route-census suites (`r30-*`, `uid1620-*`, `uid1705`, `uid1723-…-http`, `uid1724-1728`, `personal-workspace`) | each as on the parent (§3.6) | 73/56 → 80/63; 72 → 79 built |

### 3.6 The regression sweep

**Method:**
- `node docs/run-suites.mjs` on a clean detached worktree of the build (`7264e93`), with no other lane of this
  session running (some suites use fixed ports). Processes outside this session were not checked. Its census gate passed first: 13/13.
- The baseline is the same runner's sweep of the parent (`17c4753`, §11.7 of round 1a's record).

**Result:** 123 suites, **81 exit 0**; the parent was 78 of 119. **116 of the 119 shared suites give an identical
exit code and summary line**, once the tree's path is taken out of the summary. **No suite that passes on the
parent fails on the build.**

| Suite | Parent | The build | Why |
|---|---|---|---|
| `crm-r1b-matrix`, `crm-r1b-rendered`, `crm-r1b-live-clients` | absent | 0, 0, 0 | new. The sweep runs the equivalence harness with both roots on the build (self against self); the parent comparison is §3.2 |
| `crm-r1b-mutants` | absent | timeout | longer than the sweep's 10-minute limit; run on its own (§3.4) |
| `crm-r1a-mutants` | timeout | timeout | the same; its summary line is just the last mutant reached. Run on its own, 42/42 (§3.4) |
| `crm-r1a-rendered` | 0, 13/13 | 0, 14/14 | the first-load row split in two (§3.3) |
| `identity-leak-check` | exit 1, 174 hits | exit 1, 186 hits | **12 more, all in three new harness files, and no file lost a hit** (compared per file, both trees run on their own): `crm-r1b-matrix` 5, `crm-r1b-rendered` 4, `crm-r1b-live-clients` 3, `crm-r1b-mutants` 0. The tokens are the two company names and the word "mark". The company names come from the required `UID1723_KOZMAN_COMPANY_ID` / `UID1723_BENCHMARK_COMPANY_ID` names, the mock database name `kozmandb`, a scratch-folder prefix and, in the matrix, the fixture companies' names. "Mark" is the sequence mark in the matrix and the "Mark won" / "Mark lost" buttons in the rendered check. No address and no personal identity. An existing failure |
| `deploy-gate-mutation`, `r32-persistence-mutation` | timeout | timeout | the same on both |

**The failures on both trees are round 1a's recorded debt.** Three were checked by hand and fail the same way:
- `stage1-runtime-claims`: "login failed … 401";
- `uid1739-company-scope-probes`: "each named boundary is present by its own shape";
- `identity-leak-check.selftest`: 20 passed, 1 failed.

`crm-r1a-mutants` is a timeout on both trees, and `crm-r1b-mutants` (absent on the parent) on the build. In a
sweep they cannot finish, which is why §3.4 runs them on their own.

**An earlier sweep of this round** (`da7784c`) showed `crm-r1a-mutants` failing at once, because its pre-flight
stopped at an anchor round 1b had made ambiguous. The anchors were fixed (§3.4), and it is a timeout again, as on
the parent.

### 3.7 The verification pass, and what it changed

**What it was.** On 22 Sep, after this record's first draft, the builder ran a verification workflow over the
build as it then stood and over this record. The build was `da7784c`'s code plus uncommitted harness changes
(round 1a's runner anchors, `view-pipeline-race-guard` and the per-route hop). It had two parts:
- **Claim check.** 173 factual claims were taken, 171 from this record and 2 from round 1a's. Each went to an agent with the tree, the git
  history and the run logs. The agent was told to call a claim refuted when no evidence supports it. **139 held;
  34 were refuted or unverifiable.**
- **Adversarial review.** Agents looked for defects through three lenses: tests a change had blinded, company
  scope and security, and the contract's edges. Each finding went to a second agent told to refute it. **8 were
  confirmed and 5 rejected.**

**It is not an audit.** The builder briefed every agent in it, from the builder's own session, so it can share
the builder's framing. It is the builder's own check, run before the round goes to the auditor.

**The 34 claims.** Each is corrected in this record, or in round 1a's record where it belonged there. (The
record's own claim check, §3.10, found two of these corrections not carried everywhere they applied; they now
are.)

| § | n | Claim as drafted | Now |
|---|---|---|---|
| header | 1 | on top of `17c4753` | on top of `17d1c4a`, whose code is `17c4753` |
| 0 | 2 | line 143 rewrites the title; the invite and edit stores at `index.js:7638` and `:7853` | line 144 rewrites it (143 appends `.com`); the invite and edit are cited by route |
| 0 | 1 | no live account holds either title | the read-only query's printed output is quoted, with its time |
| 0 | 1 | three sheet rows map to `crm_executive` | re-derived from the sheet on 22 Sep and run through the shipped functions; the output is saved (§0) |
| 2 | 1 | at 720 px the page becomes one column | the rows collapse; the board scrolls sideways inside its own box |
| 2.1, 1.6 | 1 | `search_read` clarified before any code depended on it | clarified together with the code; the first commit carrying the text is the code commit |
| 2.1 | 1 | the page reads the rate from route 4, not route 1 | from route 4, falling back to route 1's `exchangeRate` when route 4 does not answer 200 |
| 3.1 | 1 | the matrix ran on the base before the code existed | only a draft did (by the agent's untimed report); the reported version first ran on the base after the build had run the draft |
| 3.1, 3.2 | 2 | 18 defects; both agents blind | the reports are kept, local paths redacted, in `t1-new-crm-r1b-matrix-review.md`. Blindness was an instruction to each agent (§3.1, §3.2) |
| 3.1 | 1 | one builder edit changed one row | two rows: a SALE row changed, with a sibling added; a MONEY row later removed |
| 3.1 | 1 | about 20 server boots | counted in the run: 23 on the final matrix |
| 3.1 | 2 | GATE 18 and TEMPLATE-ID 9 pass on the parent, one reason each | broken down row by row (§3.1) |
| 3.1 | 1 | the Q87 rows pass because line 143 rewrites the title | line 144, in the record and, since `79c33ad`, in the row note |
| 3.2 | 1 | the answers are identical | digests of the answers are identical; full bodies are not compared |
| 3.2 | 1 | with VAT Return alone, nothing visible changes | the materialisation is unchanged, but the rename writes an Odoo `crm.tag` |
| 3.3, 3.4 | 3 | both race mutants killed; round 1a's mutants a placeholder (`PENDING`) | unmeasured when checked (a run in progress, and a placeholder); measured now (§3.4) |
| 3.3 | 1 | the first hop version let `view-pipeline-race-guard` survive | no log of that run was kept; measured now by the attribution runs below |
| 3.4 | 1 | the first run's survival is how the blinded row was found | two harness defects could each have hidden it; the attribution runs below say which did |
| 3.4 | 1 | one mutant per guard in §1.8 | a selection of §1.8's guards, named |
| 3.4 | 1 | two anchors changed | three |
| 3.6 | 1 | the pre-flight refused the changed anchors | it stopped at the first ambiguous one |
| 3.6 | 1 | 41/41 apply, and the full run is in §3.4 | the first full run exited 1 with `view-race-guard` surviving; §3.4 has the final run, at 42 |
| 3.6 | 1 | every shared failure is round 1a's debt | except `crm-r1a-mutants`, which this round broke and fixed |
| 4 | 1 | nothing was read on production | exactly one read-only query, stated with its time (§0) |
| 4 | 1 | the first boot will log one assigned id | measured since on a scratch boot of the live shape; the backup on the matrix's fixture (§4) |
| 4 | 1 | the default-deny backstop passes the new routes | it was not measured then; §3.9 now measures it on a trial merge with today's `main` |
| 5 | 1 | Q91: the template editor is unaffected | delete is refused (503) while the CRM store is unavailable |
| 1a §11.1 | 1 | on the audited commit the census is 6/13 | 7/13, with all 65 setters unchecked (round 1a's record, `17d1c4a`) |
| 1a §11.7 | 1 | the leak check fell by 4 because a script was deleted | 8 hits left the check's scope: 2 with the deleted script, 6 with the two live probes moved to `tools/live/`, 3 of those a personal address. The address was replaced with a synthetic one, not just moved (`17d1c4a`) |

**The 8 confirmed findings** (severity as the verifier set it):

| # | Finding | Severity | Fix | Evidence |
|---|---|---|---|---|
| 1 | A new-lead notification could reach a Client Handler who had since moved to the other company, lost every CRM capability, or become a client account (an inactive one was already excluded) | medium | the handler is re-checked when the notification is sent, with the rule that chose them; if they no longer qualify, the lead is saved and nobody is notified (§1.8) | matrix boot HANDLER: four ineligible cases notify nobody, and a control shows an eligible one is notified; mutant `notify-eligibility` turns three of the four red (the fourth, an inactive handler, the old code already caught) |
| 2 | uid1739's named row for the CRM client PATCH could be satisfied by round 1b's identical line in `crmOpportunityAddressed`, so widening the PATCH's Administrator check left the suite green | low | the pattern is anchored to the handler's opening lines (the new site already had a named row of its own) | a probe, in memory, widening the check and testing each tree's **own** suite regex: parent red; `da7784c` **green** (the match ran on to line 13085); final red. The call-site count was unchanged in all three |
| 3 | A failed, non-atomic Settings save could leave `service-templates.json` half-written. The next boot reseeded it and gave VAT Return a new id, orphaning every opportunity that linked the old one | low | every forward write of the file is atomic, and `saveServiceTemplates` returns the outcome (§1.2, which names the two writes that are not) | matrix rows "written atomically" for POST, PUT, archive and DELETE; mutant `template-save-atomic` |
| 4 | Settings → CRM loaded once per session, so a template created or renamed in "Services & checklists" could not be made ready without reloading the browser | low | the section reloads on each visit and whenever the template list changes (§1.10) | rendered P14; mutant `view-settings-reload` |
| 5 | A refused Settings delete (409 `TEMPLATE_IN_USE`, or 503) was swallowed, and an edit in progress was discarded | low | the page shows the server's `error` and keeps the edit (§1.10) | rendered P13; mutant `view-delete-refusal` |
| 6 | With ids both missing and duplicated, the boot printed only the duplicate line, one per id, hiding that the file was rewritten | low | exactly one line, with the duplicates appended (§1.2) | matrix DUP, DUP2 and DUP3; mutant `boot-line-duplicates` |
| 7 | `pipelineTotals` returned Numbers, inexact past 2^53, which the contract's own bounds allow | low | sums and conversion in BigInt (one sale's annual value stays a Number, exact within the amount bound); a total past `Number.MAX_SAFE_INTEGER` is returned as its exact decimal string (§1.5) | MONEY rows, 27 → 30; mutant `money-exact` |
| 8 | Route 10's `crm` audit entries made round 1a's sequence rule believe records existed, so a lost sequence file would switch the CRM off with a false reason | low | only a `crm` entry naming a record id counts (§1) | three SEQUENCE rows, one a control that a real entry still counts; mutant `sequence-evidence` |

**A defect in one of the fixes.** The fix for finding 6 printed `duplicate id` or `duplicate ids`. The contract
writes `duplicate id(s)`, as it writes `template(s)` in the second form, which the code already printed as
written. The matrix's three DUP rows failed on `06455bb` (940/943). `06f1eb8` prints the contract's text, and the
matrix passes 943/943 there. That commit changes one template literal and adds a comment. The superseded third
form in §1.2's list is now marked.

**The 5 rejected findings**, with the verifier's reason in short:
- *Round 1a's MALFORMED row cannot see round 1b's DELETE refusal.* The refusal is in the contract, written before
  the code, and round 1b's own row grades it: it fails on the parent. The finding did catch a real wording error
  in Q91, now corrected.
- *`t1-phase-model`'s rows A no longer see the migration's own write, because the id write rewrites the file
  after it.* The rows still catch the trap they were written for, and the finding's scenario cannot occur in
  production.
- *`settings-admin-only-matrix`'s hand-written list misses routes 10 and 11.* Removing either guard is caught by
  this round's matrix (its mutants `rate-admin-only` and `template-crm-admin-only` are killed), and by design,
  though not measured, by `settings-guarded-set`. The matrix's refusal rows, which require the store unchanged,
  also catch a guard moved after the write.
- *The id rollback deletes a malformed id that was there before, instead of restoring it.* A malformed id is never
  read or linked anywhere, so nothing is handed out that is not on disk.
- *A malformed settings file shows "No rate set".* The contract defines "unavailable" at the route (`null`,
  `available: false`, 503 on a write), and the server does all of it. The page shows the contract's no-rate text
  and converts nothing.

**Which harness change made round 1a's race mutants visible again.** The first run on round 1b (03:52) found
`view-race-guard` surviving, and the harness then had two defects, so that run could not say which one hid it.
Measured on 22 Sep, on `06f1eb8`'s code, with four variants of round 1a's rendered harness and three runs each
(K killed, S survived):

| Harness | `view-race-guard` | `view-pipeline-race-guard` |
|---|---|---|
| V0: neither change (the harness at `da7784c`) | S S S | S S S |
| V1: the two-tab first-load row only | K K K | S S S |
| V2: the per-route hop only | S S S | K K **S** |
| V3: both (`06455bb`) | K K K | K K K |

- **Each defect hid one mutant on its own.** The single-tab row hid `view-race-guard`. The hop's shared state hid
  `view-pipeline-race-guard`. Both of the record's claims that the verifier could not check now have runs behind
  them.
- **The kills depended on timing.** V2's third run, made while five other runners loaded the machine, missed the
  pipeline mutant. Two probe-only variants of V3, never committed, show why:
  - **With the CRM click delayed 10 s, V3 missed both mutants**, with a green baseline. The hop released `/data`
    8 s after the page asked for it. A view that mounted later already knew the company, sent no company-less
    request, and never raced.
  - **With the firm-wide reads answering 2 s late, V3 missed `view-pipeline-race-guard`** (and still killed
    `view-race-guard`). The hop released a stale answer 50 ms after the
    same route's scoped answer. The pipeline's good load is a `Promise.all` that also waits on the firm-wide reads
    (the template list and the rate).
- **The hop is now event-driven** (`7264e93`, harness only). `/data` is released when a company-less request
  arrives, or once the CRM view has mounted. Every company-less answer is held until the first load is over: a
  scoped answer has been sent, and nothing else has been in flight for a second. They are then released together.
  The timers are only a net against a hang. Under the same probes, on the final code, baselines 14/14 each
  time:
  - firm-wide reads 2 s late: both mutants killed;
  - the CRM click 10 s late: both mutants killed;
  - two ordinary runs: both mutants killed each time;
  - on the committed tree (`7264e93`): round 1a's rendered check 14/14; its four rendered mutants all killed;
    the two race mutants killed in three runs of three.
- Round 1a's own copy of the harness, on `t1/new-crm`, keeps the 8-s timer, so its race row can miss on a slow
  machine. It is not changed there, because that branch waits for the same auditor's re-run (the operator's brief,
  22 Sep).

### 3.8 A second audit of round 1a, and what it finds in this build

**It exists.** Round 1a has a second audit: branch `audit/crm-r1a`, head `02c55d6`, written by another session under
the audit standard, with its conflict disclosed in its own §0. Its verdict is **ALLOW WITH REQUIRED FIXES**. It
blocks merge on its §3, and `CRM_ROLLOUT=all` on its §3, §5.2 and §5.4 (and a padded-rollout trim). Round 1a's
fix round was scoped from the other audit (`3f4c950`), as the brief directed, and **fixes none of these**. That
audit's §14 says so: *"A fixes round scoped from `3f4c950` alone fixes F1 and merges §3."* I found it after this
round was built, on 22 Sep.

**Reproduced here with that audit's own probes**, unmodified, on round 1a's fix code (`17c4753`) and on this build
(`06f1eb8`, and the brick again on `7264e93`). Their harness asserts a loopback Odoo mock; each run's `DATA_DIR`
is a fresh scratch folder (made by `mkdtemp`, not asserted). The outputs are saved with this round's run logs:

| Its finding | Probe | `17c4753` | This build |
|---|---|---|---|
| **§3: one legal create switches the CRM off at the next restart.** A name of 29 × U+FDFA is 29 code points, but its NFKC key is 522. The store writer bounds every string at 512 and truncates the key. On the next boot the loader re-derives the key, finds a mismatch, and marks the store unavailable | `p03-nfkc-brick.mjs` | control (28, key 504) survives; **29: create 201; after the restart the boot marks the store unavailable (`record 1 has a stale name key`), and `GET /integrations/crm/clients` answers 503 `CRM_STORE_UNAVAILABLE`.** The gate refuses every CRM route in that state | **the same** |
| **§5.2: a Settings save that changes nothing strips the CRM.** Saving the shared `operations` role row stamps its capability schema, and the templates on that row then grant nothing of their own (§0 has the counts) | `caps-probe.mjs` B5 | `PUT /roles/operations` with its own actions: 200. Five of the six accounts checked then hold neither CRM key (403 `CAPABILITY_DISABLED`): four had held both, one `crmPipeline` only. The account on the `coo` row keeps both | **the same** |
| **§5.4: spelling variants create duplicate clients** | `search-probe.mjs` | 8 FAIL rows: a tatweel, one Cyrillic letter, a whole Cyrillic word, a Persian spelling, a bare alef for a hamza, `!!!` twice, `؟؟؟` twice, and one create-order row | **the same 8 rows**, and every other row identical |
| its C1.7c: `acme ن` was near `acme n` | `search-probe.mjs` | passes: round 1a's set-based script rule (its fix round, F2) closed it | passes |

**What this means for round 1b:**
- The brick is round 1a's code, and this round inherits it unchanged. This round adds no second instance. It
  stores one derived value that the loader re-checks, the exchange rate and its scaled integer, but the writer
  cannot alter either: the rate is at most nine ASCII characters, and the scaled value is a number. Its note
  bound (512) equals the writer's, and the writer strips only characters the note check already refuses, so a
  valid note is stored as validated.
- That audit's §10 warns that any change to `normalizeClientName` bricks every existing store unless it ships with
  a key migration. Neither round 1a's fixes nor this round change it: its source text is identical from `93bf568`
  to `06f1eb8`, and 13 sample names (Latin, Arabic, full-width, math-bold, U+FDFA) give identical keys on both.
- That audit's §2 ticket (the sequence mark is computed from memory, not `max(on disk, memory)`) applies to this
  round's `crmAllocateIds` too, which follows round 1a's `crmAllocateId`. A raise of the file made by hand while
  the server runs is overwritten by the next allocation (that audit measured 500 → 8). The contract does not
  support editing a store under a running server. At boot, a mark below the largest record id is refused
  (`CRM_SEQUENCE_BEHIND`).
- §5.2 reaches further here. The pipeline is what `crmPipeline` now opens, so the same Settings save would take
  the pipeline away from every `crm_executive`, `brand_partnerships` and `business_operations` account. It would
  not touch the head of partnerships and operations (the `coo` row) or the Administrator. §0's capability list for `crm_executive` holds only while the
  `operations` role row has never been saved in the Roles editor. The live rows read on 21 Sep carry no
  capability schema version, so today it holds.
- **Neither is fixed in either branch.** Whether round 1a's fixes should take them before merge is the operator's
  decision (Q97). That audit names the §3 fix: refuse a name whose derived key exceeds the store's field bound,
  before anything is written, on create and on rename.

### 3.9 The merge position, against today's `main`

**Why.** While this round was built, `main` moved 15 commits, to `9c8e896`: the default-deny on writes is merged
and deployed. It sits ahead of the CRM on `/integrations` and refuses any write from a caller who is not
firm-wide, unless that write reaches a route declared in `ROUTE_AUTHORITY`. Round 1b adds nine write routes.

**The trial merge.** It was made in a scratch worktree and **never pushed**. It merged the build (`7264e93`) into
`origin/main` (`9c8e896`), giving `42c5957`. (The branch tip, `79c33ad`, differs from `7264e93` only in comments
and one row note.)
- **Conflicts: none.** 97 files. `package.json` and `package-lock.json` are identical on both sides.
- **The loopback census fails on the merge: 12/13.** Four of `main`'s new scripts set `ODOO_URL` without the
  shared check: `default-deny-design-comparison`, `default-deny-legit-writes`, `default-deny-seven-templates` and
  `default-deny-writes-matrix`. All four point at a `127.0.0.1` mock, so they are safe in fact but not enforced.
  This is round 1a's F1 control doing its job on scripts it had never seen. Because `run-suites` refuses to run
  while the census fails, **the merge needs these four sites wrapped.** Round 1a's codemod wrapped exactly those
  four (4 files, 8 + / 4 −), and the census then passes 13/13. That commit (`af1c465`, also never pushed) is the
  tree measured below.

**The merged server's own boot lines** (a scratch boot, dead loopback Odoo; output saved):

| Tree | Route census | Default-deny |
|---|---|---|
| `main` `9c8e896` | 71 declared of 71 on the router | guards 71 declared routes; *"0 write registration(s) no non-firm-wide write can pass"* |
| the build `7264e93` | 80 of 80 | not on this branch |
| the merge `af1c465` | 80 of 80; 0 undeclared, 0 duplicates | guards 80 declared routes; *"0 write registration(s) no non-firm-wide write can pass"* |

That boot is seeded with the built-in templates, the live shape (one template). On the build and on the merge it
logs the first-boot line §4 refers to: `[crm] service templates: 1 with ids, 1 assigned now`.

**On the merge:**

| Check | Result |
|---|---|
| round 1b's matrix | **943 / 943**, including every write by a CRM account that is not firm-wide |
| round 1b's rendered check | **39 / 39** |
| round 1a's rendered check | **14 / 14** |
| the seven VAT clients, **deployed `main` (base) against the merge** | **EQUIVALENT, 7 / 7**, ids required on the merge. The calls are identical (169, 169, 25, 27, 169, 169, 48) |
| `main`'s six default-deny suites, on `main` and on the merge, run the same way | on `main`: all six exit 0. On the merge: five exit 0 with the same results (for example the writes matrix 137/137, its mutants 11/11 killed). **`default-deny-seven-templates-run` fails its coverage guard: 80 routes declared, 71 fired.** Its request table is hand-written, one request per route declared on `main`, and every declared route must fire exactly once. The nine missing are the CRM's write routes: round 1a's two and this round's seven |
| the sweep of the merge | 129 suites, **86 exit 0**; its census gate 13/13. Of the 123 suites shared with the build's sweep, **117 are identical** once the tree's path is taken out. The other six: three timeouts on both, where only the last mutant reached differs (`crm-r1a-mutants`, `crm-r1b-mutants`, `deploy-gate-mutation`); two that exit 0 on both and now print `main`'s default-deny boot line as their summary (`settings-route-dump`, `uid1620-exact-policy-matrix`); and `identity-leak-check`, 186 → 195 hits, all nine in `main`'s four default-deny scripts, with the counts they carry on `main` alone (179 hits there). The six suites only on the merge are `main`'s default-deny suites, as in the row above |

**The position.** The merge is clean in code. It needs two changes to `main`'s own tests, neither of which
belongs in this branch:
1. wrap the four `ODOO_URL` setters in `main`'s default-deny scripts in the loopback check, or `run-suites`
   refuses to run anything (round 1a's census gate);
2. add the CRM's write routes to `default-deny-seven-templates`' request table, or its coverage guard fails.
   Round 1a's merge alone needs its two routes there; this round adds seven more. What each template should get
   from them is for whoever extends the table to decide.

Beyond those two, nothing this round adds is refused by today's default-deny (943/943, including every write by a
CRM account that is not firm-wide), the seven VAT clients behave exactly as on deployed `main`, and no suite that
passes on the build fails on the merge. **The merge still waits on round 1a**: its audit fixes to be confirmed,
and Q97.

### 3.10 The record's own claim check

After §3.1-§3.8 were written, the builder ran a second check, over this record rather than the code: eight agents,
one per section, and a completeness critic. They worked read-only (no servers, no harnesses, no writes), and each
was told to call a claim refuted or unverifiable unless the trees, git or the run logs support it exactly. Like
§3.7, the builder briefed it, so it is not an audit.

- **446 claims checked; 382 held; 64 did not** (45 refuted, 19 unverifiable). Each is corrected where it stands
  above, or narrowed to what the evidence shows.
- **What it found that was more than wording:**
  - two writes of `service-templates.json` are still not atomic, and the loader reseeds in more cases than the
    record said (§1.2, §4). Not fixed: both are existing code;
  - a Settings save strips far more than the two CRM keys (§0, §3.8);
  - the agents' blindness was stated as fact; it was an instruction (§3.1, §3.2);
  - the builder's edit to the equivalence harness went unmentioned (§3.2);
  - three outputs existed only in the builder's console: the Q87 derivation, the brick probe and the boot lines.
    All three were run again and saved with this round's run logs, together with the capability counts §0 now
    gives;
  - a code comment and two harness notes were stale. `79c33ad` corrects them: comments and one row note only. The
    mutant anchors still apply (55/55 and 42/42), and the matrix on it is 943/943.
- **Still unverifiable, and said so where each stands:** the never-committed `search_count` draft (§2.1), the
  failing `settings-guarded-set` run (§2.1), the time of the matrix agent's first base run (§3.1), and the
  agents' briefs, which are in the builder's session.

## 4. What I did not check

- **Production.** This round made exactly one read-only query, for §0's Q87 table: on 21 Sep at 20:22 UTC, the
  account count and the distinct positions of the production account store, quoted in §0. It also relies on one
  earlier read-only read, made during Phase 0: the live role rows, read on 21 Sep (13:42 UTC), which §0's
  capability counts and §3.8 use. Nothing else was read or run.
  - The shapes the equivalence harness uses (the template and the seven delivery rows) come from the parent's
    own seed and from the read-only facts recorded in Phase 0 (21 Sep).
  - The id assignment has **not** run on the live store; neither round is on `main`. What the first boot will do
    is shown in pieces, not on the live file:
    - a scratch boot seeded with the built-in templates, the live shape (one template), logs
      `[crm] service templates: 1 with ids, 1 assigned now` (§3.9, output saved);
    - the backup is shown by the matrix's first-boot phase, on an 11-template fixture;
    - the equivalence harness shows the id changes nothing for the seven clients.
- **Real Odoo:**
  - how `project.project search_read` evaluates `child_of` and `active in [true, false]` on the real server;
  - the speed of that read.

  The mock follows `child_of` through parent contacts and counts archived projects.
- **The browser:**
  - headless Chrome only, dark theme: round 1b's check at 1500 px and 390 px, round 1a's at 1440 px;
  - no light theme;
  - no screen-reader or keyboard-only pass.
- **Round 2's side:**
  - "Open" means not lost. Won counts as open, and so will Signed when round 2 adds it.
  - Whether a signed deal still blocks a new opportunity for the same service is round 2's decision.
- **The template file, beyond the atomic writes (finding 3, §3.7):**
  - `saveServiceTemplates` now returns the write's outcome, but the existing Settings routes do not read it. A
    save onto an unwritable `service-templates.json` answers 200 and keeps the change in memory only, until the
    next restart. The contract changed these routes only where §1.2 lists, and a failed save is not among them,
    so this is not fixed (Q96).
  - The matrix's ROTPL row checks that such a save never leaves a partial file. **It cannot fail on this host**:
    Windows refuses to open a read-only file for writing, so even a direct write leaves it intact. The atomic
    writes are graded by the six rows that see the template file replaced (a new file id), not by ROTPL; a seventh
    sees `crm-settings.json` replaced. Those rows rely
    on NTFS giving a renamed-over file a new id; on another file system they are unmeasured.
  - Still not atomic, both existing code: route 11's rollback when its audit entry cannot be made durable, and the
    seed copy into an empty `DATA_DIR`. The existing loader still reseeds a missing, unparseable or non-array file
    with no backup, and VAT Return then gets a new id. All three are round 4a's (§1.2).
- **"A live rate is never fetched"** is graded as behaviour: the harness's proxy trap receives every HTTP(S)
  request to a non-loopback host that honours the proxy settings (its positive control shows `fetch` and `axios`
  do), and none arrived. A raw socket would bypass it. It is not a proof that no such code exists.
- **Merges with branches that are not on `main`** (the roster reader, the role split and others) are not
  checked. The merge with today's `main`, which now carries the default-deny on writes, is measured in §3.9.

## 5. New questions

- **Q91** While the CRM records file is unreadable, round 1a's gate switches off every `/integrations/crm` route.
  That includes the firm-wide template list and the rate in Settings → CRM. In the Settings template editor,
  create, edit and archive keep working, but **delete is refused (503)**, because the links cannot be checked.
  Should Settings → CRM keep working in that state?
- **Q92** A template's CRM family and suggested type are set in Settings → CRM, not in the "Services & checklists"
  create form. A new template is therefore not offered in the CRM until someone sets both. Is that the flow you
  want, or should the create form ask for them?
- **Q93** One open opportunity per client per service. This was my decision in the contract (§1.8 route 5,
  `OPEN_OPPORTUNITY_EXISTS`), made to stop a double-submitted lead creating two; the contract does not state that
  reason. Two engagements of the same service for one client (for example, two
  entities) would then need two clients. Does that match how the firm sells?
- **Q94** Deleting a template that an opportunity links is refused, with "archive it instead". Confirm.
- **Q95** A one-time sale's only basis is Total (clarified from the design, §1.1). Confirm.
- **Q96** A Settings template save that cannot be written still answers 200, and the change lasts only until the
  next restart. This is existing behaviour; this round's contract changed those routes only where §1.2 lists.
  Should a failed save answer an error? It is a small change, but to existing Settings routes (§4).
- **Q97** A second audit of round 1a (`02c55d6`) blocks merge on one legal create that switches the CRM off at
  the next restart, and blocks `CRM_ROLLOUT=all` on a Settings save that strips the CRM and on Arabic spelling
  duplicates. All three reproduce on round 1a's fix code and on this build (§3.8). Round 1a's fix round was
  scoped from the other audit and fixes none of them. Should round 1a take them before either branch merges?
- **Standing advice until round 4a:** do not rename "VAT Return", and do not put another template ahead of it
  (§3.2).

## 6. Rebased onto round 1a and merged (fast track, 22 Sep)

**Rebase.** The eight round 1b commits were replayed onto `main` after round 1a's merge (`0ee0172`). Three
conflicts in the first code commit were additions on both sides (an import list, the vocabulary, SettingsView's
imports) and keep both. Round 1a's own rendered check conflicted because both rounds had rewritten its first-load
timer. It was rebuilt once, as round 1a's version (the event-driven hop, the per-run sign-in, row R7) plus round
1b's three changes to it: Pipeline is the default tab, the firm-wide reads are never held, and the first-load
banner check covers both tabs.

**The early fix (operator, 22 Sep): template saves that fail are reported as failures.** This answers Q96.
- The four Settings routes that change a service template, and the three assignment-template routes, ignored the
  write's outcome and answered success. A template could look saved and vanish at the next restart.
- A failed write now restores the in-memory list and answers 500 `SAVE_FAILED`. The assignment-template store is
  written atomically. The Settings screen shows a refused archive; the assignment-template modal shows a refusal
  and keeps what was typed.
- `docs/template-save-failure.mjs` (new): **15/15**. On the commit before the fix it is **6/15**: every failed save
  answered 200 and changed the list.

**Merge prep.** `default-deny-seven-templates` fires this round's seven CRM write routes, only on a tree that
declares them, as it does round 1a's two.

**Tested.** The full sweep ran alone on the rebased branch (`7022d67`), with the tree clean before and after: **131 suites, 89 exit 0; nothing that passed on round 1a's merge sweep fails** (117 of 126 shared suites identical). This round's matrix passes; its rendered check is 39/39; round 1a's rendered check is 15/15; the live-clients check passes; `template-save-failure` is 15/15; all six default-deny suites pass with 80 routes declared. The leak check, already failing on `main`, goes from 189 to 204 hits, all 15 in this round's test files: firm names and one local part in synthetic fixtures, no address. The first sweep of this branch was void: a suite killed at the 600 s timeout left a mutant in `server/scheduled-odoo-target.mjs` for every later suite. The file was restored and the sweep run again.

**Not fixed (listed, per the fast track):**
- The seed write at boot (`loadServiceTemplates`, first run only) still ignores a failed write.
- The existing notes from §3.10 stand: the loader reseeds `service-templates.json` in more cases than §1.2 said.
- The leak check's 15 new hits (firm names and a local part in synthetic test fixtures) are not removed; the check already fails on `main`.
- `docs/deploy-boot-guard-write-gate.probes.mjs` leaves its mutant in `server/scheduled-odoo-target.mjs` when killed at the sweep's timeout.
