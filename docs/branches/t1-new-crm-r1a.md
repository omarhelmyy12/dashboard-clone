# T1 — New CRM · Round 1a: foundation and clients

Branch `t1/new-crm`, on top of the Phase 0 report (`docs/branches/t1-new-crm-phase0.md`, rev 2 `88ae936`),
base `origin/main` @ `72c1d5c`. Operator's answers: `T1-crm-phase0-answers.md` (21 Sep, revised).

**Status: built; audited under the audit standard; two fix rounds.** The first fix round (§11) answers the
audit `3f4c950`. The second (§12, 22 Sep) answers the operator's Q97: the second audit `02c55d6`'s merge blocker
and its `CRM_ROLLOUT=all` blockers. The operator then answered Q98 "no", and `bdcedd8` removes the look-alike rule
(§12.6). **The commit to re-audit is `bdcedd8`.** Not merged. The operator's order is this round's re-audit, the
merge, then round 1b rebased onto it.

The contract (section 1) was written first, before any code. The test matrix was written
against this contract, not against the implementation, and was run on the base before the code existed.

> **ERRATUM, added 2026-09-21 after the round and before its audit. The document changes; the code does not
> (it is identical to `93bf568`).** §4.1 and Q87 below said the shorter Sr. Executive title "matches no
> position template" and that its holder would get "no CRM access at all". **That was wrong.**
>
> I measured `roleTemplateForPosition` in isolation. Its only caller is the roster reconciliation
> (`server/company-account-reconciliation.mjs:147`, in `desiredRosterAccounts`). Before that lookup:
> - line 141 normalises the title (`normalizePosition`, which turns an en dash into a hyphen);
> - line 143 appends the missing `.com` to `@benchmark-consultancy` addresses;
> - line 144 rewrites both spellings of the title to the long one.
>
> *(The first version of this erratum cited line 143 for the rewrite. That was wrong too; a verification
> pass caught it on 22 Sep.)*
>
> Running the shipped `parseRosterWorkbookBytes` and `desiredRosterAccounts` on the real sheet, with the pair
> {1, 2}, gives:
>
> | Head Office sheet row | Company | Title | Template |
> |---|---|---|---|
> | 4 | company 1 | long | `crm_executive` |
> | 6 | company 1 | short | `crm_executive` |
> | 13 | company 2 | short | `crm_executive` |
>
> The operator's Q87 decision (same position, full CRM) therefore **already holds**, and no code change is
> needed. The round-1a matrix's POSITION "finding" rows remain true of `roleTemplateForPosition` alone. They
> are not the effective behaviour. Round 1b adds a row that pins the roster path.

---

## 1. Contract

### 1.1 Switches (environment, read once at boot)

| Variable | Values | Effect |
|---|---|---|
| `CRM_ROLLOUT` | `all`; anything else, or unset, means `admin` | `admin`: the CRM is visible to the exact Administrator only (operator decision 7). `all`: visible to every account holding a CRM capability. |
| `CRM_SEQUENCE_INIT` | `1` | Allows a missing or behind `crm-sequence.json` to be initialised from the records and the audit ledger. Without it, the CRM refuses to start issuing ids. |
| `UID1723_KOZMAN_COMPANY_ID`, `UID1723_BENCHMARK_COMPANY_ID` | positive integers (existing) | The only companies the Administrator may choose for a CRM record (answer Q-E1). Company ids are not hard-coded. |

The boot log prints one line for each of the two CRM facts:

```
[crm] rollout=admin — the CRM is visible to the Administrator only.
[crm] rollout=all — the CRM is visible to every account holding a CRM capability.
[crm] store=ready records=<n> highWater=<h>
[crm] store=unavailable (<CODE>: <reason>)
```

### 1.2 Stores (DATA_DIR root, so the deploy read-back covers them)

**`crm-records.json`** is a JSON array of typed records. Round 1a has one kind, `client`:

```
{ kind: "client", id, companyId, name, nameKey, dubai, clientHandlerAccountId, odooPartnerId,
  archived, version, createdAt, createdByAccountId, updatedAt, updatedByAccountId }
```

| Field | Rule |
|---|---|
| `id`, `companyId`, `clientHandlerAccountId`, `createdByAccountId`, `updatedByAccountId` | positive safe integers |
| `name` | 1-160 code points, no control characters |
| `nameKey` | §1.7 |
| `dubai`, `archived` | booleans |
| `odooPartnerId` | a positive integer, or `null` |
| `version` | an integer, 1 or more |
| `createdAt`, `updatedAt` | ISO strings |

**`crm-sequence.json`** is `{ "highWater": <integer ≥ 0> }`. It is the only source of new ids. The mark is
written **before** the id is used, so no id is ever issued twice, even after a record is removed by hand or
the records file is replaced.

**Loading at boot:**

| Records file | Result |
|---|---|
| absent | `[]` (first boot) |
| unparseable, not an array, any record failing the shape above, or a duplicate id | **CRM unavailable.** The file is copied byte-for-byte to `DATA_DIR/backups/crm-records.pre-malformed.<stamp>.json` and **never written** while unavailable. Every CRM route answers 503. The rest of the dashboard runs normally (answer Q35). |

| Sequence file | Result |
|---|---|
| absent or malformed, with no records and no `crm` audit entry | initialised to `{highWater: 0}` |
| absent or malformed, otherwise | unavailable, code `CRM_SEQUENCE_UNAVAILABLE`, unless `CRM_SEQUENCE_INIT=1`. Then `highWater` = the largest of every record id and every `facts.recordId` in `crm` audit entries, and it is written. |
| lower than the largest record id | unavailable, code `CRM_SEQUENCE_BEHIND`, with the same `CRM_SEQUENCE_INIT=1` repair. The records file is not the stale one here, so it is not backed up. *(Clarified before code: an earlier draft also listed "an id above `highWater`" under the malformed-records row; this row governs.)* |

When the CRM is unavailable the response is `{ code, error }`. For a malformed records file the error reads:
*"The CRM is switched off: its data file could not be read. A copy was kept in backups/<file>. The rest of
the dashboard is not affected."*

Records are **archived, never deleted** (Q37). There is no DELETE route.

### 1.3 The gate on every `/integrations/crm/…` request

This runs after the existing `/integrations` layers (sign-in, client deny, staff read scope). The first
check that fails answers:

| # | Check | Answer |
|---|---|---|
| 1 | Not signed in | 401 (existing) |
| 2 | Client portal account | 403 (existing client deny) |
| 3 | Rollout is `admin` and the caller is not the exact Administrator | 403 `CRM_NOT_RELEASED` |
| 4 | Caller holds neither `crmPipeline` nor `crmFull` | 403 `CAPABILITY_DISABLED` |
| 5 | Store unavailable | 503 with the store's code |

### 1.4 Company, on every verb (reads included)

- **Non-admin:**
  - The company is the account's own `companyId`. With none: 403 `NO_COMPANY` (empty means nothing in
    scope).
  - Naming a different `companyId` in the query or body: 403 `COMPANY_MISMATCH`, and nothing is written.
- **The exact Administrator** must name `companyId`: the `companyId` query parameter on reads, the body on
  create.
  - Missing: 400 `COMPANY_REQUIRED`.
  - Not one of the configured pair: 400 `COMPANY_UNKNOWN`.
  - The pair itself is not configured: 503 `COMPANY_PAIR_UNCONFIGURED`.
- **A record addressed by id** (PATCH) must exist and belong to the caller's company. The Administrator
  may address any record. Otherwise the answer is **404 `NOT_FOUND`**, the same as a missing id, so ids in
  the other company cannot be probed.

### 1.5 Routes

Each write route is declared in `ROUTE_AUTHORITY` with one capability, and in
`docs/uid1620-expected-route-policy.mjs`. Each read route is on `STAFF_READ_ALLOWED`, because its handler
scopes by company first.

| Route | Capability | Notes |
|---|---|---|
| `GET /integrations/crm/clients` | `crmFull` (the Clients tab), checked in the handler | `?companyId=` (Administrator), `?includeArchived=1` |
| `GET /integrations/crm/clients/search?q=` | `crmPipeline` | search before create |
| `GET /integrations/crm/client-handlers` | `crmPipeline` | who can be a Client Handler |
| `POST /integrations/crm/clients` | `crmPipeline` (declared) | create |
| `PATCH /integrations/crm/clients/:id` | `crmPipeline` (declared) | edit, archive |

**A client, as every route returns it:**

```
{ id, companyId, name, dubai, clientHandlerAccountId, clientHandlerName, odooPartnerId, archived,
  status: "prospect", statusLabel, version, createdAt, updatedAt }
```

Round 1a has no opportunities or engagements, so every client's status is `prospect`.

**GET clients** returns `{ companyId, clients: [...] }`, sorted by name. Archived clients are left out
unless `includeArchived=1`.

**GET search** returns:

```
{ companyId, query,
  crm:  [ { id, name, match: "exact"|"near", archived } ],
  odoo: { available, partners: [ { id, name, match: "exact"|"near"|null, linkedClientId } ] } }
```

- `q` is trimmed and must be 2-160 code points, else 400 `QUERY_INVALID`.
- **CRM results:** the company's clients (archived included, flagged) whose `nameKey` is an exact or near
  match to the key of `q`.
- **Odoo results:** a read-only `res.partner search_read`, filtered to:
  - `is_company = true`;
  - `company_id` = the company;
  - `name ilike` the longest token of the key (3 characters or more).

  The results then exclude the firm's own `res.company` partners, are capped at 50, and are classified
  in the server. `linkedClientId` names the CRM client that already links that partner. If Odoo cannot be
  read, `available` is `false` and `partners` is `[]`.

**GET client-handlers** returns `{ companyId, handlers: [ { id, name } ] }`. These are the active accounts
in the company holding `crmPipeline` or `crmFull`, resolved without the rollout switch and sorted by name.
Pipeline-only accounts are eligible (Q10).

**POST create** takes this body:

```
{ name, dubai?, clientHandlerAccountId, odooPartnerId?, confirmNear?, companyId? }
```

`companyId` is for the Administrator only. The checks run in this order; the first failure answers, and
nothing is written:

| Check | Refusal |
|---|---|
| `name` is 1-160 code points after trimming, with no control characters | 400 `NAME_INVALID` |
| `dubai`, if present, is a boolean | 400 `FIELD_INVALID` |
| handler: an active account in the company holding `crmPipeline` or `crmFull` | 400 `HANDLER_INVALID` |
| no exact `nameKey` match among the company's CRM clients, archived included | 409 `DUPLICATE_CLIENT {existingClientId}` |
| with `odooPartnerId`: the partner exists, is a company, is active, has `company_id` = the company, and is not one of the firm's own `res.company` partners | 400 `PARTNER_INVALID` |
| with `odooPartnerId`: no other CRM client in the company already links it | 409 `PARTNER_ALREADY_LINKED {existingClientId}` |
| without `odooPartnerId`: no exact-key Odoo match in the company | 409 `ODOO_CLIENT_EXISTS {partners:[{id,name}]}`. Linking it is the way forward. |
| near matches, CRM or Odoo, unless `confirmNear === true` | 409 `NEAR_MATCH {candidates:[{source:"crm"\|"odoo", id, name}]}` |
| Odoo could be read | 503 `ODOO_UNAVAILABLE` |
| the session account has a name, so the audit cannot fall back to a body field | 403 `SESSION_ACTOR_REQUIRED` |

**Success** answers 201 `{ client }` with `version: 1`. At the same time:
- **Audit:** category `crm`, message `created CRM client #<id>`, facts
  `{recordId, companyId, clientHandlerAccountId, dubai, odooPartnerId}`. The actor and `actorAccountId`
  come from the session, whatever the body or `x-actor-name` says.
- **Handler notification:** only when rollout is `all` and the handler is not the caller. Type
  `crm_client_handler`, addressed by `targetAccountId`, message *"You are the Client Handler for
  <name>."*, `dedupeKey` `crm:client:<id>:handler:<handlerId>:v<version>`. The version is in the key so that
  handing a client back to an earlier handler notifies them again (clarified before code). While rollout is `admin` nobody is notified,
  so trial records do not reach staff. A failure to notify never undoes the create.

**PATCH** takes this body:

```
{ version, name?, dubai?, clientHandlerAccountId?, archived?, confirmNear? }
```

Checked in this order (clarified before code); the first failure answers, and nothing is written:

| Condition | Answer |
|---|---|
| a non-admin caller has no company, or names a different `companyId` | 403 `NO_COMPANY` / `COMPANY_MISMATCH` |
| `:id` is not a positive integer, or fails the company check | 404 `NOT_FOUND` |
| `version` is not an integer | 400 `VERSION_REQUIRED` |
| `version` differs from the stored one | 409 `VERSION_CONFLICT {currentVersion}` |
| `odooPartnerId` present (not editable in round 1a) | 400 `FIELD_NOT_EDITABLE` |
| no editable field present | 400 `NO_CHANGES` |

A new name gets the same validation and the same CRM duplicate and near checks, excluding the client
itself. A new handler gets the same validation. `archived` must be a boolean.

**Success** answers 200 `{ client }` with `version + 1`. The audit entry is `updated CRM client #<id>`
with facts `{recordId, companyId, changed:[...]}`. A new handler is notified under the same rule as create.

**Every write is synchronous from its last `await` to the store write.** The version check, the duplicate
check, id allocation and the write happen in one section, so two requests cannot both pass a check.

### 1.6 Capabilities, page, positions

- **New capabilities:**
  - `crmPipeline` — "Use the CRM pipeline and client search", page `crm2`.
  - `crmFull` — "Use the full CRM", page `crm2`.

  They are separately switchable (operator decision 9).
- **Templates** that gain **both**: `crm_executive`, `partnerships_operations`, `brand_partnerships` and
  `business_operations` (decision 9: every CRM position gets full CRM for now). The `administrator` and
  `company_ceo` templates hold every key by construction (Q45). This round's code edits no stored role
  row. **Corrected after the first test run:** the existing boot repair (UID 1537) assigns the full
  capability list to the stored `admin` and `ceo` rows on every boot, so on the first boot of this build
  those two rows gain exactly `crmPipeline` and `crmFull`, as they did for every earlier capability. No
  other row changes. The draft said "no stored role row is edited"; the test showed it was wrong.
- **Page:** `crm2`, not user-facing; its label comes from the vocabulary. `PAGE_CAPABILITY.crm2 =
  "crmPipeline"`, and `crm2` is in the server's `ALL_PAGES`.
- **While rollout is `admin`,** `resolvedCapabilities` (on `/me` and the account lists) **omits
  `crmPipeline` and `crmFull` for every account except the exact Administrator**. The page therefore does
  not appear for them. This is the same rule as the gate, from one function.
- **Position titles:** `normalizePosition` treats U+2010-U+2015 (the hyphen and dash family, including the
  en dash) and U+2212 as `-` (Q51).

### 1.7 Client name key (Q13)

`normalizeClientName(name)` builds the key in seven steps:

1. NFKC, then lower case.
2. `&` becomes ` and `.
3. Periods and apostrophes (`.`, `'`, `’`, `` ` ``) are removed.
4. Every other character that is not a letter or a digit becomes a space.
5. Whitespace is collapsed and trimmed.
6. Trailing legal-suffix tokens are dropped, repeatedly: `llc`, `ltd`, `limited`, `inc`, `plc`, `sae`,
   `co`, `company`, `corp`, `corporation`, `fze`, `fzco`, `fzllc`, `jsc`, `llp`, and the pair `fz llc`.
7. If nothing remains, the key from step 5 is used.

**Near** means two different keys where any of these holds:
- they are equal once spaces are removed;
- their edit distance is ≤ 1 when the longer key is 12 characters or fewer, and ≤ 2 otherwise;
- the smaller token set has at least 2 tokens and is a subset of the larger.

Arabic and Latin spellings are never matched to each other.

### 1.8 Labels

Every user-facing CRM string (tab names, the page label, status labels, error messages) lives in
`shared/crm-vocabulary.mjs`, which both the server and the client import.

### 1.9 Names the tests rely on

| File | Exports |
|---|---|
| `server/crm-core.mjs` (pure functions, no Express and no file access) | `normalizeClientName(name) → string`; `classifyClientMatch(keyA, keyB) → "exact" \| "near" \| null` |
| `shared/crm-vocabulary.mjs` | `CRM_PAGE_KEY` (`"crm2"`); `CRM_LABELS` (an object of display strings); `CRM_ERRORS` (a code → message map) |
| `src/components/views/CrmHubView.jsx` | the page |

Every CRM error response is `{ code, error }`, where `error === CRM_ERRORS[code]` unless the contract gives a
more specific message (the malformed-store message names the backup file). **One exception, clarified before
code:** a write refused by the shared `ROUTE_AUTHORITY` wrapper (the declared capability is missing) answers
403 `{ error }` with no `code`, because that boundary is shared by every route in the dashboard. Its `error` is
`CRM_ERRORS.CAPABILITY_DISABLED`.

---

## 2. What was built

| File | Change |
|---|---|
| `shared/crm-vocabulary.mjs` | **new.** The page key, every CRM label, the tab list, the error messages and the notification text. |
| `server/crm-core.mjs` | **new, pure.** Covers: the name key and match classification (Q13); name and query validation; the store shape check; the sequence decision; the company decision (Q-E1); and the company pair read from the host. |
| `server/index.js` | The new code: one block holding the store load, the gate and the five client routes; the rollout switch, read after `.env`; `resolvedCapabilities` filtered by the rollout. Entries added to existing lists: one `STAFF_READ_ALLOWED` entry; `crm2` in `ALL_PAGES`; two `ROUTE_AUTHORITY` declarations. |
| `shared/company-role-model.mjs` | Two capabilities, the `crm2` page, the four CRM templates, and dash normalisation in position titles (Q51). |
| `src/components/views/CrmHubView.jsx` | **new.** The page: six tabs, and the Clients tab with search-before-create, create, edit and archive. |
| `src/App.jsx`, `src/lib/constants.js`, `src/styles.css` | The App-owned state atom, the mount point, the topbar, the nav entry (first page of the CRM app) and a few `crm2-` styles. |
| `docs/uid1620-expected-route-policy.mjs` | The two new declarations, in the same commit. |
| `docs/settings-admin-only-matrix.mjs` | The Administrator's capability count 38 → 40. It is the only count that moves (§3.4). |
| `docs/crm-r1a-matrix.mjs`, `docs/crm-r1a-rendered.mjs`, `docs/crm-r1a-mutants.mjs` | The evidence (§3). |

**Nothing in this round writes to Odoo.** Search-before-create and partner linking only read `res.partner`
and `res.company`. The matrix confirms this at the end of its run: zero `res.partner` writes against the
mock.

### 2.1 Where the build departed from the contract, and why

- **Four clarifications before code**, marked in §1:
  - a records file ahead of the sequence is `CRM_SEQUENCE_BEHIND`, not a malformed store;
  - the handler notification key carries the version;
  - PATCH checks run in a stated order;
  - a refusal by the shared route wrapper carries `{ error }` only.
- **One correction after the first test run.** "No stored role row is edited" was wrong: the existing boot
  repair (UID 1537) gives the stored `admin` and `ceo` rows the two new keys (§1.6).
- **One code change to meet the contract.** A non-boolean `confirmNear` had been refused with 400. The
  contract says it is simply not a confirmation, so it now gets 409 `NEAR_MATCH`, like no confirmation at
  all.

### 2.2 Defects found in this round's own code, fixed before commit

- **A stale answer overwrote a good one on the first load.** The page mounted before the Administrator's
  company was known and sent a request with no company. That request's 400 arrived after the
  company-scoped answer and left "Choose a company first." on screen. It was seen in the first
  screenshot. **Fix:** the Administrator's page waits for the company, and a response is applied only if it
  answers the latest request of its kind. The rendered check now forces that ordering and turns red
  without the fix (§3.3).
- **The page said "No clients yet." while it was still waiting for the company.** It now says "Loading…".

---

## 3. Evidence

All runs are local, against a loopback Odoo mock whose hostname is asserted before the server starts. I
built this round, so none of this is an audit.

**Audit.** Audits on this project are no longer independent, by the operator's decision (22 Sep). This round
was **audited under the audit standard, with the auditor's disclosed conflict**: in the same session the auditor
had audited `t1/default-deny-writes` and pushed a proposed patch to `server/index.js`, and declined on that
basis. The operator waived the rule and directed it to proceed. The auditor had no contact with the CRM code
before the audit. The verdict was **merge after one fix**. The audit and its probes are commit `3f4c950` on
`origin/claude/new-session-uubzzo`. §11 records the fix round.

**Which tree each figure was measured on.** §3.1-§3.3 were measured on `0bced6b`'s code. `93bf568` differs
from it only in `server/index.js`: the client PATCH's flag assignments are written out field by field (`af38865`,
for the `clientid-write-sites` sweep), which changes no behaviour. The auditor re-ran the matrix at `93bf568`,
463/463, and at the base `88ae936`, 65 pass / 398 fail. The fix round's figures are in §11, each with its tree.

### 3.1 The contract matrix, `docs/crm-r1a-matrix.mjs`

- **Who wrote it:** a separate agent, working from the contract alone (§1) while the code was being
  written. A second agent then reviewed it adversarially, walking the contract clause by clause and
  hunting rows that cannot fail. Its coverage table is kept with the run artefacts.
- **The builder's only edits to it:** the two stored-role-row rows, tightened to the corrected §1.6. The
  edit is marked in the harness.
- **Size:** 463 rows, 16 server boots, 7 phases:
  - A: rollout unset;
  - A0: malformed sequence file, no records;
  - B: rollout `all`;
  - C: restart after a record is removed by hand;
  - D: four malformed stores;
  - E: sequence file missing, malformed or behind;
  - F: no company pair;
  - G: a {1,3} company pair, which proves company ids are not hard-coded.
- **Every refusal row also checks its effect.** The records file, the sequence file and the `crm` ledger
  count must be unchanged, and so must the CRM notifications where one could have been sent.

| Tree | Result |
|---|---|
| **This round**, measured at `0bced6b` (the auditor re-ran it at the pinned `93bf568`: 463 / 463) | **463 / 463** |
| **Base** (`88ae936`, no CRM code) | 65 pass / 398 fail (exit 1, verdicts only, no could-not-look) |

The rows that pass at base are listed with a reason each in the review report
(`docs/branches/t1-new-crm-r1a-matrix-review.md`). It lists 67; since then the two stored-role-row
rows, tightened to the corrected §1.6, fail at base as they should, which leaves 65. They are controls (the
existing 401 and client deny, `/me` still answering while the store is malformed), absence guards (five
templates hold no CRM key, the page is closed for non-CRM accounts), and harness diagnostics.

Per class at this round: NAMEKEY 49, POSITION 11, CAPS 32, PAGE 51, CENSUS 3, LABELS 10, SEQUENCE 28,
BOOT 13, ROLLOUT 43, COMPANY 43, SHAPE 12, AUDIT 6, HANDLER 16, VERSION 13, NOTIFY 9, ORDER 13, DUP 3,
NEAR 6, ARCHIVE 5, ODOO 21, VALID 18, SWITCH 10, RACE 3, MALFORMED 45. Every class is full.

**The first run against the code found two real defects:**
- the Arabic/Latin rule (two one-letter keys in different scripts were "near");
- a foreign `companyId` in a PATCH **query** passed.

It also found a contract error (§1.6). Two harness mismatches from contract clarifications were fixed by
the reviewer.

### 3.2 The rendered page, `docs/crm-r1a-rendered.mjs`

The real server, the real client (Vite) and headless Chrome over CDP. Result: **13 / 13**, on the working
tree that became `0bced6b`, and again 13 / 13 on the fix round's tree (§11).

| Row | What it checks |
|---|---|
| R1 | The Administrator reaches the page from the sidebar. |
| R2 | Six tabs, only Clients available, **no error banner after the first load**. |
| R3 | A client created through the form appears, and is on disk in company 1. |
| R4 | A half-typed draft **survives leaving the page, with the view proven to unmount**, and coming back. |
| R5 | While rollout is admin-only, a non-admin CRM holder sees the old CRM, and no nav item for the new one. |
| R6 | No exception and no console error. |

On the base it cannot run: the page does not exist there.

Two of its own defects were fixed before it counted:
- an R4 draft that "survived" because the test never actually left the page;
- a proxy that crashed the run.

The first-load race is forced deterministically by an ordering hop between Vite and the API.

### 3.3 Mutation, `docs/crm-r1a-mutants.mjs`

Each mutant is one exact-text break, applied to a scratch copy, with a predicted class written down before
the run. The baselines ran on `0bced6b`'s code: matrix 463/463, rendered 13/13.

- **41 mutants. 40 killed** on a row of their predicted class.
- **One detected outside its prediction:** `gate-capability` removes the gate's own capability check. It
  turned 6 rows red, in ROLLOUT, MALFORMED and LABELS, not in the classes I predicted, because the routes
  and wrappers behind the gate still refuse, with a different answer. It was declared possibly equivalent
  before the run.
- **Inconclusive: 0.**

Two runner defects were found and fixed on the way. Either would have misreported:
- a crashed harness counted as "survived";
- a two-edit mutant applied only its second edit.

### 3.4 Existing suites

- `docs/settings-admin-only-matrix.mjs`: **210 / 210**, after the one deliberate update (Administrator 38 →
  40). Before the update it failed on exactly that row and nothing else.
- Regression sweep of `docs/`: §3.5.

### 3.5 Regression sweep of the existing `docs/` suites

**Method.**
1. Every `docs/*.mjs` except this round's own was run in a snapshot worktree of this round's code.
2. Every suite that did not exit 0 was run again on the **committed** code (`0bced6b`, a clean tree,
   since some suites refuse a dirty one) and on the **base** (`88ae936`), with exit codes and summary
   lines compared.

**Excluded from the comparison:**
- **Three live probes that are not tests:**
  - `rbac-fixture-dump.mjs` reads the real `.env` of the main dashboard folder and calls production Odoo
    **(one attempted connection, see §9)**;
  - `live-readcheck.mjs` and `odoo-ilike-cert.mjs` both refused to start with no credentials set.
- **Two page fixtures that serve until killed:** `org-ui-fixture.mjs` and `picker-dom-fixture.mjs`.

**Differences, and what was done about each:**

| Suites | Cause | Action |
|---|---|---|
| `r30-router-authority`, `r30-phase2-gate`, `uid1620-exact-policy`, `uid1620-nexora-contract`, `uid1620-runtime-authority-class`, `uid1724-1728-server`, `personal-workspace`, `uid1705-workspace-route-authority`, `uid1723-authenticated-reconciliation-http` | They pin the route census: 71 routes, 71 declared, capability=54, and 70 built. This round adds exactly two declared capability routes. Two of them crashed (libuv exit 127) on the census mismatch instead of failing cleanly. | Each pinned number updated, with a comment on the line: 73 routes, 73 declared, capability=56, 72 built. |
| `settings-admin-only`, `settings-identity-and-recovery` | They pin the Administrator's capability count at 38. | 40 (+ `crmPipeline`, `crmFull`). |
| `uid1739-company-scope` | It counts and **names** every `isExactAdministrator()` call site in the server: 9. This round adds three. | 12, with the three new sites **named by shape**: the CRM rollout rule, the CRM company decision and the CRM client PATCH. The count cannot absorb an unnamed one. |
| `clientid-write-sites` | It found one more unverifiable computed-key assignment: `next[flag] = b[flag]` in the CRM PATCH. | Rewritten field by field. The count is back to the base's 4. |
| `identity-leak-check` | It found 9 more hits of the generic kind. They are the firm names used as company keys by the position lookup, plus `admin`, `client` and `name`, matched against the check's own derived list. **No personal identity.** It fails on the base too. | The rendered check's mock companies no longer use the firm names. |

**After the updates**, every one of those suites passes:
- 25/25, 37/37, 72/72, 62/62, 210/210 and 25/25;
- `uid1739-predicate-probes` 7/7 probes graded;
- the route-census suites all exit 0.

The two suites that require a clean tree were run after this commit (§3.6).

**Failing on the base as well, unchanged by this round.** 26 suites give an identical exit code and summary
on both trees. Another 15 are identical apart from the application path printed in the summary (including
`deploy-gate-mutation`, which timed out at 10 minutes on both), for
example `client-blockers 18/39`, `t1-r1-attachment-delete 63/126` and `normaliser 7/20`.
`uid1739-company-scope-probes` (4/6) looks for a row named "seven boundaries" that already read "nine" on
`main`: a stale probe, not touched here. These are existing test debt and are listed, not fixed.

### 3.6 The suites that require a clean tree

These ran on committed `af38865`. All three exit 0:
- `uid1620-nexora-contract-matrix`;
- `uid1620-runtime-authority-class-matrix`, including its failed-measurement probes;
- `uid1620-exact-policy-matrix`.

---

## 4. The items the operator asked to check in round 1a

1. **~~The shorter Sr. Executive title matches no position template.~~ Wrong; see the erratum at the top.** "Sr. Executive - Strategic Partnerships", without
   "& Executive Office", returns no template in either company, and that is measured after the dash fix
   (matrix, POSITION finding row). Consequence: its holder, one of the two main CRM users, gets no CRM access at all. **The fix is one line in
   `POSITION_TEMPLATE`, mapping the short title to `crm_executive` in both companies. I have not made it:
   it grants access, so it is your decision (Q87).** The role specification treats the two spellings as
   one position, which argues for yes.
2. **The Benchmark email flagged in the sheet.** This round creates no accounts, so there is nothing to change in code. The
   sheet correction stands.
3. **"Head of Financial Services".** It maps to no template, so an account holding it gets no capabilities.
   Left unmapped as instructed.
4. **The dormant, company-less legacy account.** It resolves to the Head of P&O template, so once the CRM is
   released it holds both CRM capabilities, and every CRM route answers it `NO_COMPANY` (matrix, CAPS and
   COMPANY rows). It sees nothing, but it should still be **disabled before `CRM_ROLLOUT=all`** (Q46,
   §7).

## 5. Benchmark: what else stands in the way (answer A.1)

The code in this round treats company 2 exactly as it treats company 1. In the matrix, the Administrator
creates and reads back a client in company 2, and a Benchmark account is scoped to company 2 on every verb.
Beyond the held-back accounts, these stand in the way:

- **Q83**, the integration user's access to company 2 (the operator is checking). Without it, no Benchmark
  partner can be searched in round 1a, and no Benchmark project can be created in round 4.
- **No Sr. Accountant – Team Leader account exists** in production (read on 21 Sep). Benchmark handovers
  (round 4) have no eligible PM until one does.
- **The handover queue's two Benchmark positions** are among the held-back accounts, so the queue is
  staffed only once they exist.
- **The role-row split and `CRM_ROLLOUT=all`**, both already sequenced before release (decisions 7 and 11).

Nothing else in this round is company-specific.

## 6. The Odoo `crm.tag` written on every template save (answer A.5)

- **Today:** `POST /services`, and `PUT /services/:name` when it renames, call `ensureCrmTag`. That creates
  an Odoo `crm.tag` in production when no tag has the exact name, and a failure is silent.
- **Who reads it:** only the **old** CRM. Its new-lead service picker and its project creation
  (`recordPendingEngagements`) read the lead's tags to find the template. The new CRM never reads it.
- **Recommendation:** keep it until round 7 and remove it in the same change that retires the old CRM.
  Removing it earlier would break the old CRM's service picker while the two coexist.

## 7. Before `CRM_ROLLOUT=all`

1. The role-row split has landed (decision 11).
2. The dormant, company-less legacy account is disabled (Q46).
3. The decision on the shorter Sr. Executive title (Q87) is made.
4. For the deploy of this build:
   - **the first boot rewrites the `admin` and `ceo` role rows** (+2 keys, UID 1537, expected);
   - `crm-sequence.json` appears on the first boot and `crm-records.json` on the first create, both at the
     DATA_DIR root, so the read-back covers them;
   - leaving `CRM_ROLLOUT` unset keeps the CRM Administrator-only.
5. *(Added 22 Sep, second fix round.)* The second audit's blockers for `all` are fixed (§12). The look-alike part
   of its §5.4 is the exception: the operator's Q98 answer closes it as not a defect (§12.6). `CRM_ROLLOUT` must
   be exactly `all`; a padded value boots `admin` with a warning line. When the role split lands (item 1), the CRM
   keys granted by position must be carried into its position rows by whichever of the two merges second.

## 8. What the operator's answers mean for round 1b

- **Services come from templates** (A.5):
  - the Settings editor needs `family` and a suggested recurring/one-time type;
  - the service list is the non-archived templates.
  - **Templates have no id today.** They are keyed by name, and a rename orphans whatever references them.
    Round 1b should give templates a stable id, or refuse renames of a template in use, before an
    opportunity references one (Q89).
  - Templates can be written only by the Administrator on this build (Q72).
- **Money** (A.6, and the rate decision):
  - an opportunity amount carries its currency, LE or AED;
  - pipeline totals are in EGP, and converted AED is labelled with the Administrator's rate and its date;
  - with no rate set, AED is shown separately.
  - This moves a small CRM settings store (the rate and its date) from round 5 to round 1b.
  - Whether a Dubai client's currency is **derived** from its Dubai tag or chosen per sale is Q88.
- **The Client Handler is once per client** (Q9). That is already built here: the handler lives on the
  client record, and opportunities will not carry one.

## 9. What I did not check

- **Production:** nothing was read or run on purpose for this round. **One unintended attempt:** the
  regression sweep ran `docs/rbac-fixture-dump.mjs`, which is not a test. It is a read-only live probe
  that loads the real Odoo credentials from the main dashboard folder's `.env` and calls `common.login`
  and `search_read`. It tried `144.21.58.183:8069` and got a connect timeout: that port has been closed
  to the internet since August, so nothing was sent. It is excluded from every later run, and sweeps are
  now built from a deliberate list.
- **Real Odoo behaviour:**
  - `ilike` and archived partners in `res.partner search_read`;
  - `res.company.partner_id`;
  - access to company 2 (Q83).

  The mock evaluates the domains it is sent, and says so when it meets one it cannot.
- **The browser:**
  - only headless Chrome, at 1440×960, in the dark theme;
  - no mobile width;
  - no light theme;
  - no screen reader or keyboard-only pass.
- **Merges:** not checked against the unmerged branches (default-deny-writes, round 1b). The new write
  routes are declared, so the default-deny backstop passes them.

## 10. New questions

- **Q87** Should the short title "Sr. Executive - Strategic Partnerships" map to `crm_executive` in both
  companies, as the long one does? (§4.1)
- **Q88** Is a Dubai client's currency derived from its Dubai tag (always AED), or chosen per sale, with
  AED suggested for Dubai clients?
- **Q89** Round 1b needs a stable identity for service templates before opportunities reference them. Add
  an id to each template (a store migration), or refuse renaming or deleting a template in use?

---

## 11. The fix round, after the audit (22 Sep)

Brief: `T1-builder-brief-crm-1a-fixes.md`. The audit's verdict was "merge after one fix". This section records
each item, what was done, and the evidence, **measured on this fix commit's tree and on the audited commit
`93bf568`**. The auditor's own probes were run unmodified against both.

### 11.1 F1: the script that reached for production Odoo

**Removed.** `docs/rbac-fixture-dump.mjs` is deleted. Nothing in it was needed: nothing referenced it, and the
fixture it produced is already committed.

**The rule is now code, not prose:**

- **One shared check, `docs/lib/odoo-loopback.mjs`.** `loopbackOdooUrl(value)` returns the value when its
  host is loopback, and **throws** otherwise.
  - Loopback means 127.0.0.0/8, `localhost` or `::1`. The URL parser canonicalises first, so `127.1` and
    `0x7f.0.0.1` are judged as what they are.
  - An **unset** value is refused too: a server started with no `ODOO_URL` falls back to the real test host.
- **Every one of the 65 `docs/` scripts that sets `ODOO_URL`** now passes each value through that check. This was
  done by a parser-based codemod, not by hand. The one exception is a line that puts the caller's own
  environment back after a run. It carries a marker, and the census allows only that exact shape.
- **`docs/odoo-loopback-census.mjs`** (13 rows) checks every `.mjs` on disk under `docs/`, tracked or not:
  - R1: a file that sets `ODOO_URL` imports the check from the shared module;
  - R2: every value it sets is a direct call to the check;
  - R3: no string names a path in a user's home folder, the shape F1 used.

  **Six planted controls** must be caught, or the census fails:
  - a new unchecked script;
  - an imported check with one site left unwrapped;
  - a home-folder path;
  - the check stripped from a real script;
  - a shorthand `{ ODOO_URL }`;
  - an import from the wrong module.
- **`docs/run-suites.mjs`, the sweep:**
  - It runs the census **first**, and runs **nothing** if it fails (exit 2).
  - It runs only files git tracks.
  - Every child gets a dead loopback `ODOO_URL`, a dotenv path that does not exist, and no proxy variables.
  - It names the files that are not suites, with the reason for each.
  - Measured: an untracked script dropped into `docs/` with a production `ODOO_URL` makes the sweep refuse,
    exit 2, with nothing run.
- **The two deliberate live probes** (`live-readcheck.mjs`, `odoo-ilike-cert.mjs`) moved from `docs/` to
  `tools/live/`. They exist to read a real Odoo, so the check would disable them. Outside `docs/`, no sweep runs
  them. Both already refuse to start without credentials passed explicitly, and both refuse every write
  method themselves. **This is my call. Deleting them instead is the alternative.**

| Census | This fix | Audited `93bf568` |
|---|---|---|
| `docs/odoo-loopback-census.mjs` | **13 / 13** | 7 / 13 (6 rows fail): all 65 setters unchecked, the home-folder path in the deleted script, the script present, no check module. *(Corrected 22 Sep: the first version gave 6 / 13 and 63 setters, measured by mistake on the Phase 0 base `88ae936`, not on `93bf568`.)* |

### 11.2 The weakest property: "the CRM makes no writes to Odoo"

**It now has a chokepoint.**

- `crmOdoo()` in `server/index.js` is the only way CRM code reaches Odoo.
- It asks `crmOdooMethodAllowed()` (`server/crm-core.mjs`), which allows **`search_read` and `read` only**.
  Anything else is refused and logged, before any network call.
- The CRM's three Odoo calls go through it.
- Round 4b's handover writes are to be added there deliberately, behind the operator's switch.

`docs/crm-odoo-read-only.mjs` grades it (10 rows):
- **A:** the decision, per method.
- **B:** the chokepoint. Inside the CRM block, the only `executeOdoo(` is the one inside the wrapper.
- **C:** a **planted write**. A scratch copy gets one line in the create-client route that asks Odoo to create
  a partner, the way CRM code reaches Odoo in that tree. The real server runs against a counting loopback mock.
- **D:** the same plant with the wrapper's check removed. There, row C's assertion must turn red.

| | This fix | Audited `93bf568` |
|---|---|---|
| `docs/crm-odoo-read-only.mjs` | **10 / 10**. The planted write was refused and logged, and 0 writes reached the mock. With the check removed, `res.partner.create` reached the mock (D). | 3 / 10. **The planted write reached the mock.** There is no wrapper and no decision function. |

### 11.3 The rollout gate's capability check: kept

**Which:** kept, with its rows named for the layer they grade.

**Why:** the check is not in fact unseen.
- Rows already assert the **coded** refusal on the writes: POST by three accounts with no CRM key, and PATCH
  by one. Without the gate, those answers come from the shared route wrapper, **code-less**, so the rows turn red.
- They sit in the ROLLOUT class. My mutant's prediction named SWITCH, CAPS, COMPANY and HANDLER. That is why
  the audit saw it "detected outside its prediction".

Two changes:
- The prediction is corrected to ROLLOUT.
- The rows' labels now say which layer refused.

The gate stays as the one place that gives every CRM route, including future ones, the contract's
`{ code, error }` answer for an account holding no CRM key.

Measured: `CRM_MUTANTS=gate-capability`. Baseline 470/470; the mutant is **killed on prediction**, with 6 rows
red in ROLLOUT, MALFORMED and LABELS.

### 11.4 The cross-script rule (audit F2; operator: "any two names in different scripts, digits included, are not similar")

- **Scripts are compared by set.** A key's script is the set of writing systems its letters and digits belong
  to. Two keys whose sets differ are never similar.
- **A digit that belongs to a script counts as that script.** Arabic-Indic `٥` is Script=Arabic.
  - My first version counted letters only, and the auditor's own probe caught it: `٥` against `5` was
    still near.
- **An ASCII digit is Script=Common.** It is neutral beside letters ("Delta Mills" and "Delta Mills 2" are both
  Latin). It counts as its own script, "digits", only in a key with nothing else.
- **Seven rows were added to the matrix**, marked as builder-written in the fix round:
  - five cross-script pairs, all near at the audited commit;
  - two controls.

**Not done:** the auditor also noted that **any two one-character keys in the same script** are near under edit
distance alone ("a" against "b"). The operator's instruction was the script rule. Guarding short keys would
change same-script matching. **That is the operator's call (Q90).**

| | This fix | Audited `93bf568` |
|---|---|---|
| The matrix, now 470 rows | **470 / 470** | 465 / 470: exactly the five new cross-script rows fail |
| The auditor's `namefuzz.mjs`, cross-script pairs that slip through | **0** | 15 |

### 11.5 The record

- **§3's figures now name the tree they were measured on.**
- **The "independent audit is still owed" line is replaced.** It now records the audit under the audit standard,
  with the auditor's disclosed conflict.

### 11.6 The auditor's probes, re-run unmodified against both trees

The probes are commit `3f4c950`. They were written on Linux and import absolute paths, which Node on Windows
refuses. They were run **unmodified**, with a four-line resolve hook that turns a drive-letter path into a file
URL.

| Probe | This fix | Audited `93bf568` |
|---|---|---|
| `attacks123` (company scope, Odoo writes, records) | 40 / 40, Odoo calls 12, writes 0 | 40 / 40, 12, 0 |
| `rollout` (22 values of `CRM_ROLLOUT`) | 80 / 80 | 80 / 80 |
| `searchcreate` | 35 / 35 | 35 / 35 |
| `malformed` | 42 / 48 | 42 / 48 |
| `restart` (ids across three boots) | 3, 4, 5, never reissued | the same |
| `capcensus` | identical output | identical output |
| `mutant7` | 2 of 5 answers differ (the two writes lose `code`) | the same |
| `namefuzz` | 0 cross-script slips | 15 |

**`malformed`, 42/48 on both trees.** The auditor measured 48/48 on Linux. The six failures are the "a BACKUP
was made" rows:
- the probe looks for the backup at the data folder's top level;
- the server writes it into `data/backups/`.

The server does the same on both trees. The matrix's MALFORMED rows check the backup file in `data/backups/`
directly and pass. I have not found why the same probe saw it on Linux, so this is stated, not explained.

### 11.7 The regression sweep, with the new runner

**Method:**
- `node docs/run-suites.mjs` on a clean snapshot of this fix commit. The census gate passed first.
- The **same list** of 119 suites was then run on the audited commit `93bf568`. That tree still holds the deleted
  script and the two live probes; they are not on the list, so they did not run there.

**Result:** 78 of 119 exit 0 on the fix, and 77 on the audited commit. The extra one is
`crm-odoo-read-only`, which is new.

- **112 suites give an identical exit code and summary line on both trees.**
- **The other 7:**

| Suite | Fix | Audited | Why |
|---|---|---|---|
| `crm-odoo-read-only` | 10 / 10 | absent | new (§11.2) |
| `crm-r1a-matrix` | 470 / 470 | 463 / 463 | the seven rows added (§11.4) |
| `identity-leak-check` | exit 1, 174 hits | exit 1, 178 hits | **Corrected 22 Sep.** The net −4 is 8 hits leaving the check's scope and 4 new ones. Of the 8, 2 were in the deleted script. **The other 6 were in the two live probes moved to `tools/live/`, outside the check's scope. Three of those were a real person's email address, used as a sample value in `odoo-ilike-cert.mjs`'s offline self-test.** Moving the file had hidden that debt, not removed it. The address is now replaced with a synthetic one; the self-test still passes 26/26 with no network call. The 4 new hits are the company name, in `crm-odoo-read-only.mjs` (3) and `odoo-loopback-census.mjs` (1). Existing failure. |
| `uid1701-support-center-browser` | exit 1 | exit 1, the same error | the line number moved by one: the import the loopback codemod added. Existing failure. |
| `uid1717-auto-monthly-matrix` | 137 / 137 | 137 / 137 | only the last printed line differed; rerun and counted |
| `crm-r1a-mutants`, `deploy-gate-mutation` | 10-minute timeout | 10-minute timeout | mutation runners longer than the sweep's per-suite limit, on both trees. `crm-r1a-mutants` is graded separately (§11.3). |

**No suite that passes on the audited commit fails on the fix.** The failures that exist on both trees are
listed, not fixed. They are the same ones §3.5 already recorded, for example `client-blockers` 18/39,
`normaliser` 7/20 and `t1-r1-attachment-delete` 63/126.

### 11.8 New question

- **Q90** Two one-character names in the same script (for example "a" and "b") are "near" under edit
  distance alone. It is a confirmable warning, never a refusal. Should names this short be excluded from the
  near rule?

## 12. The second fix round: the other audit's blockers (Q97, 22 Sep)

**The operator, answering Q97 (22 Sep).** Round 1a takes these fixes before either branch merges:
- the valid client create that switches the CRM off at the next restart;
- the second audit's blockers for switching the CRM on for everyone;
- its existing fix brief (§11: the script that reached for live Odoo is gone, and every CRM call to Odoo goes
  through one read-only wrapper).

Round 1a's rendered harness also gets round 1b's event-driven first-load timer. Every CRM harness must prove that
the server it tests is its own, with a sign-in unique to each run, because a different process on the same port
could answer the earlier one.

The order is:
1. this round;
2. round 1a's re-audit;
3. merge round 1a;
4. rebase round 1b onto it;
5. round 1b's audit, then its merge.

**The second audit** (`audit/crm-r1a` @ `02c55d6`, written under the audit standard with its conflict disclosed)
blocks merge on its §3. It blocks `CRM_ROLLOUT=all` on:
- §3;
- §5.2;
- §5.4;
- the padded rollout value (C1.1a, ATTACK-2).

Its §5.3 was closed by §11.1. This round takes all four. (The builder's note to the operator counted "two" `all`
blockers, §5.2 and §5.4. The audit also lists the padded value, which is small, so it is included.)

### 12.1 Contract (written before the code)

**12.1.1 The name key never exceeds what the store keeps (audit §3).**
- `CRM_KEY_MAX` is 512 code points. That is the store writer's bound on every string field (`RECORD_FIELD_MAX`).
  The server refuses to boot if the two constants differ.
- A client name is valid only if its key is at most `CRM_KEY_MAX` code points. Create and rename otherwise answer
  **400 `NAME_KEY_TOO_LONG`**, at the place `NAME_INVALID` holds in the check order, so nothing is written and
  Odoo is not called. The text: *"This name is too long once its combined characters are written out in full.
  Shorten it."*
- **Why.** A name is at most 160 code points, but NFKC can expand one character into eighteen (U+FDFA). The
  writer cuts any longer string down to 512 code points. The loader then re-derives the key, finds a mismatch, and
  switches the whole CRM off at the next restart (the audit's `p03`: 29 × U+FDFA).
- **Why length is the only channel.** The name itself cannot change in the writer: it is at most 160 code points
  and holds no character the writer strips (§1). The key holds only letters, digits and spaces, which the writer
  never strips.

**12.1.2 The key's definition: Arabic spelling variants (audit §5.4).** Step 1 of §1.7 becomes: NFKC, lower case,
then these steps:
- remove combining marks (`\p{Mn}`: Arabic harakat, the superscript alef, Quranic marks). Until now they became
  spaces and split a word;
- remove tatweel (U+0640);
- alef with hamza above or below, alef with madda, and alef wasla (U+0623, U+0625, U+0622, U+0671) become bare
  alef (U+0627);
- alef maqsura (U+0649) becomes yeh (U+064A), and teh marbuta (U+0629) becomes heh (U+0647);
- Persian keheh (U+06A9) becomes kaf (U+0643), and Farsi yeh (U+06CC) becomes yeh (U+064A);
- Persian digits (U+06F0-U+06F9) become Arabic-Indic digits (U+0660-U+0669). They stay Arabic script, so §11.4
  still keeps them apart from `0`-`9`.

These are the usual Arabic search normalisations. Hamza on waw or yeh (U+0624, U+0626) and the standalone hamza
are kept.

- **A name with no letter or digit is refused** (its key is empty; the audit's `!!!` posted twice made two
  clients). The answer is 400 `NAME_INVALID`, whose text becomes *"A client name is 1 to 160 characters on one
  line, with at least one letter or digit."*
- **The Odoo partner search** narrows by the longest token of the name as typed. Marks and tatweel are removed,
  but **no letter is folded**, because Odoo's `ilike` compares letters as they are stored. Its results are then
  compared by key, as before. A folded token would stop the hamza spelling as typed from finding the same
  spelling in Odoo.
- **No key migration.** Round 1a has never run against a live store, so no stored key follows the old
  definition. A fingerprint row pins the definition (§12.1.6), so a later change cannot ship without its author
  deciding how existing stores move.

**12.1.3 Look-alike letters from other scripts are near (audit §5.4): WITHDRAWN (Q98: no).**
- As first written, two different keys were near when their skeletons were equal, even across scripts. The
  skeleton replaced each Cyrillic or Greek letter that looks like a Latin one with that Latin letter
  (`CONFUSABLE_TO_LATIN`, a reduced form of Unicode's confusables). `744176b` built it. It added an exception to
  "names in different scripts are never similar", so it went to the operator as Q98.
- **The operator's answer (22 Sep): no.** Names in different alphabets are never similar, with no exception.
  `bdcedd8` removes the table, the skeleton, their rows and their mutant (§12.6).
- So `Асме` (Cyrillic) against `acme` is not similar, and neither is `aсme` (one Cyrillic letter): its script is
  Cyrillic+Latin, not Latin. A client with such a name is created with no warning.
- The Arabic spelling variants (§12.1.2) are unchanged: they compare letters within one alphabet.
- The audit's §5.4 named look-alikes among its `all` blockers. That part is closed by the operator's decision,
  not by code.

**12.1.4 Rollout: exactly `all` (audit C1.1a, ATTACK-2).**
- `CRM_ROLLOUT` opens the CRM to everyone only when its value is exactly `all`: no trimming and no case folding.
  Any other value means `admin`.
- When the value is not exactly `all` but becomes `all` once trimmed or lower-cased, the boot prints
  `[crm] CRM_ROLLOUT <json value> is not exactly "all": rollout=admin`.

**12.1.5 CRM access by position survives a role-row save (audit §5.2).** Until the role split gives each position
its own row:
- `crmPipeline` and `crmFull`, when granted by an account's template, stay granted when its role row carries
  `capabilitySchemaVersion: 1`. A row saved through the Roles editor carries that version. Before this fix, one
  save of the shared `operations` row, even with nothing changed, took both keys from every `crm_executive`,
  `brand_partnerships` and `business_operations` account (`crm_executive` went from 17 capabilities to 3).
- A per-account deny still removes them. A row can still add them, to every account on the row, but cannot remove
  what a position grants. The Roles editor says so under the New CRM page's two capabilities: *"CRM positions hold
  these through their position, whatever this row says. To take them from one person, deny them in that person's
  capabilities on the Organisation page."*
- Every other capability keeps today's rule.
- **Who holds them (clarified):**
  - accounts whose template is one of the four CRM templates, whether set explicitly or mapped from the legacy
    role (`coo` and `hr_head` map to `partnerships_operations`);
  - the `admin` and `ceo` rows, which hold every capability (§1.6);
  - anyone a row or an override grants them to.
- **Carry-over (operator, 22 Sep):** once the role split lands, grants that come only from position templates stop
  applying. Whichever of the CRM and the role split merges second moves the CRM keys into the split's position
  rows.

**12.1.6 Harnesses.**
- **`docs/crm-r1a-rendered.mjs`** orders the first-load race by events, as round 1b's does since `7264e93`:
  - `/data` is released when a company-less CRM request arrives, or once the CRM view has mounted;
  - every company-less answer is held until the first load is over, then released together;
  - timers only stop a hang.
- **Every CRM harness proves the server it tests is its own:**
  - a password made fresh for each run and never printed;
  - fixture accounts that exist only in that run's `DATA_DIR`;
  - a sign-in with them that must succeed;
  - `/me` naming the run's account.

  A port that answers before the harness's server starts, or a sign-in that fails, stops the run as COULD NOT
  LOOK. This covers `crm-r1a-matrix`, `crm-r1a-rendered`, `crm-odoo-read-only` and the new harness.
- **`docs/crm-r1a-q97.mjs`** (new) holds the rows for §12.1.1 to §12.1.5 and runs on the base first. It also has
  the fingerprint row: `normalizeClientName` over a fixed corpus, hashed and pinned.
- **`docs/crm-r1a-mutants.mjs`** gains at least one mutant per clause, each with its predicted rows.

**12.1.7 Unchanged.** The audit files these as tickets, not blockers:
- C1.5e (the check order with Odoo down);
- C1.8 and C1.9 (wording);
- ATTACK-5, ATTACK-7b and ATTACK-9;
- its §2 sequence hardening;
- ATTACK-8c and 8d, both pre-existing. With `ODOO_URL` unset the server still falls back to the production
  host. Every `docs/` script must set it, and the loopback census (§11.1) enforces that.

### 12.2 What was built

The commits are `31f5ab0` (the contract), `a4c1e6a` (the harnesses) and `744176b` (the code). The harnesses were
written and run on round 1a's unchanged code before the code was written. `a4c1e6a` is that state, so it is the
base below.

| File | Change |
|---|---|
| `server/crm-core.mjs` | `CRM_KEY_MAX` (512). The key is built from the name with marks and tatweel removed and the Arabic variants folded (§12.1.2). `normalizeClientNameAsTyped` does the same without folding, for the Odoo token. `CONFUSABLE_TO_LATIN` and a skeleton: equal skeletons are near (§12.1.3; **removed by `bdcedd8`**, Q98). `validateClientName` returns the refusal's code, and the key when the name is valid, so a route stores exactly the key it checked. |
| `server/index.js` | `CRM_ROLLOUT` is `all` only when exactly `all`, with the warning line (§12.1.4). The server refuses to boot if `CRM_KEY_MAX` and `RECORD_FIELD_MAX` differ (§12.1.1). Create and rename answer the validator's code and store its key. The Odoo candidates are searched by the typed token. |
| `shared/company-role-model.mjs` | `resolveCapabilities`: CRM keys granted by the template survive a row's v1 stamp (§12.1.5). |
| `shared/crm-vocabulary.mjs` | `NAME_INVALID`'s text; `NAME_KEY_TOO_LONG`; `rolesPositionNote`. |
| `src/components/views/SettingsView.jsx` | The note under the New CRM page's capabilities in the Roles editor. |
| `docs/crm-r1a-q97.mjs` | **New.** The rows for §12.1 (below). |
| `docs/crm-r1a-rendered.mjs` | The event-driven hop. A per-run password, a silent-port check and an identity check. No inherited proxy or `.env`. Row R7. |
| `docs/crm-odoo-read-only.mjs` | The same identity proof. |
| `docs/crm-r1a-mutants.mjs` | The `q97` harness, an anchors-only mode, and 15 mutants. `name-control`'s anchor is updated. |
| `docs/crm-r1a-matrix.mjs` | The Arabic key row now expects teh marbuta folded to heh (§12.1.2), marked `BUILDER EDIT`. |

### 12.3 Evidence

*These figures are for `744176b`. §12.6 measures `bdcedd8`, the commit to re-audit, which removes §12.1.3.*

Each tree ran from a clean detached worktree of its commit, with `git status` empty before and after. Every boot
printed its identity line. Odoo was a loopback mock throughout.

**`docs/crm-r1a-q97.mjs`, base against fix:**

| Class | What it grades | Base `a4c1e6a` | Fix `744176b` |
|---|---|---|---|
| KEY | Arabic folding; names with no letter or digit | 5 / 21 | **21 / 21** |
| BOUND | the key bound; the brick end to end (29 × U+FDFA refused; 28 × stored whole and ready after a restart) | 2 / 10 | **10 / 10** |
| NEAR | look-alikes near; Arabic against Latin still null (withdrawn by Q98: at `bdcedd8` this class is SCRIPT, §12.6) | 3 / 7 | **7 / 7** |
| SEARCH | the Odoo token as typed | 0 / 2 | **2 / 2** |
| ROLLOUT | six padded or cased values boot `admin` with the warning; exactly `all` opens | 1 / 7 | **7 / 7** |
| CAPS | position-granted keys survive a no-op save of the `operations` row, in the model and through the real route | 8 / 15 | **15 / 15** |
| PIN | the key's fingerprint | 0 / 1 | **1 / 1** |
| **Total** | | **19 / 63** | **63 / 63** |

Notes:
- On the base, the harness reproduces every finding end to end:
  - a 29 × U+FDFA create answers 201, and after a restart the store is "unavailable … stale name key";
  - `"all "` opens the CRM;
  - after the no-op role save, the Sr. Executive has neither key and the client list answers 403;
  - the bare-alef, heh spelling is created as a second client.
- The base's passes are controls, or rules this round keeps:
  - Latin accents;
  - hamza on waw kept;
  - Arabic against Latin null;
  - a deny still removes;
  - a row can still add a key;
  - non-CRM keys follow the row;
  - exactly `all`.
- One route row was vacuous on the first base run: it compared the error text with the vocabulary's, and both
  were `undefined`. It now compares with the contract's text, written in the harness.
- **PIN** holds the fingerprint of the new definition. It was set from the fixed code, after the code, so it is a
  guard for later changes, not evidence for this one.

**Round 1a's other harnesses:**

| Harness | Base | Fix |
|---|---|---|
| `docs/crm-r1a-matrix.mjs` | 469 / 470: the Arabic key row, which now expects §12.1.2 | **470 / 470** |
| `docs/crm-r1a-rendered.mjs` | 13 / 14: R7, the note | **14 / 14** |
| `docs/crm-odoo-read-only.mjs` | 10 / 10 | **10 / 10** |
| `docs/odoo-loopback-census.mjs` | | 13 / 13 (126 scripts) |

**The second audit's own probes** (`02c55d6`, unmodified), base against fix:

| Probe | Base | Fix |
|---|---|---|
| `p03-nfkc-brick` | 28 survives. **29: create 201, then after the restart the store is unavailable ("record 1 has a stale name key")** | 28 survives. 29 is refused; after the restart the store is ready (0 records) |
| `search-probe` | **8 FAIL:** tatweel, one Cyrillic letter, a Cyrillic word, a Persian spelling, a bare alef, `!!!` twice, `؟؟؟` twice, C1.5e | **1 FAIL: C1.5e** (the check order with Odoo down; a ticket, §12.1.7) |
| `caps-probe` B5 (no-op save of `operations`) | four CRM accounts hold neither key (403); the account with `crmFull` denied holds none either | **every account keeps its keys** (200). The account with `crmFull` denied keeps `crmPipeline` only |
| `rollout-probe` | `" all"`, `"all "`, `"\tall"`, `"all\r"`: **OPEN** | every padded value: **ADMIN-ONLY (refused on all 5 routes)**. Exactly `all`: OPEN, as on the base |

**The first-load race, measured on round 1a's own harness:**
- `view-race-guard` was killed in three runs of three on the fix: once in the mutant run and twice more alone.
- **With the CRM click delayed 10 s** (a probe-only variant, never committed), the new hop killed it. **Round 1a's
  old hop (`17d1c4a`) let it survive**, with a green baseline. The weakness round 1b found (its §3.7) was in round
  1a's own copy too, and is closed here.

**Mutation** (`docs/crm-r1a-mutants.mjs`, on the fix): **57 killed on prediction of 57, 0 survived, 0
inconclusive, none declared equivalent.** The baselines were the matrix at 470/470, the rendered check at 14/14
and the new harness at 63/63. It ran as four disjoint groups (12 + 14 + 16 + 15), each its own runner with its own
copy, baselines and ports.
- The 42 earlier mutants all still apply. One anchor, `name-control`, was updated for the refusal codes.
- The 15 new ones:

| Clause | Mutants | Red rows |
|---|---|---|
| §12.1.1 | the key bound; create's code; rename's code; the writer's bound drifting below the key's with the boot check gone | BOUND 5, 2, 1, 3 |
| §12.1.2 | the empty-key refusal; the alef, teh marbuta and Persian folds; marks kept; tatweel kept; the Odoo search by the folded key | KEY 5; KEY+PIN 4, 4, 2, 3; KEY+PIN+SEARCH 4; SEARCH 2 |
| §12.1.3 | the skeleton (removed with the clause by `bdcedd8`) | NEAR 4 |
| §12.1.4 | the rollout trimmed; the warning line removed | ROLLOUT 4, 6 |
| §12.1.5 | the position grant; the Roles editor note | CAPS 6; R7 1 |

**The regression sweep** (`node docs/run-suites.mjs` on the fix, alone on the machine; its census gate 13/13 over
126 scripts), against round 1a's previous sweep (`17c4753`, §11.7):
- **120 suites, 79 exit 0**; the previous sweep had 78 of 119. **115 of the 119 shared suites are identical** once
  the tree's path is taken out. **Nothing that passed there fails here.**
- The four that differ:

| Suite | Before | Now | Why |
|---|---|---|---|
| `crm-r1a-rendered` | 13 / 13 | 14 / 14 | row R7 |
| `crm-r1a-mutants`, `deploy-gate-mutation` | timeout | timeout | the same; only the last mutant reached differs (57 / 57 on its own, above) |
| `identity-leak-check` | exit 1, 174 hits | exit 1, 180 | 6 more, compared per file, and no file lost a hit. 4 are in the new harness: the two company names in the required `UID1723_*` variable names, the mock database name, a scratch-folder prefix and the fixture firm's name. 2 are in the mutant runner: the word "mark" (the `MARK` constant its anchors quote). No address and no personal identity. An existing failure |

- The one new suite, `crm-r1a-q97`, exits 0 (63 / 63).

### 12.4 What this round does not do

- **The tickets the audit files as tickets** (§12.1.7): C1.5e, C1.8, C1.9, ATTACK-5, ATTACK-7b, ATTACK-9, and the
  sequence hardening. **ATTACK-8d** also stands: with `ODOO_URL` unset the server still falls back to the
  production host. The loopback census makes every `docs/` script set it; the server's own default is unchanged.
- **No key migration.** Round 1a has never run against a live store. The PIN row makes a later change to the key
  fail until its author re-pins it and says how stored keys move.
- **A row can still add the CRM keys** to every account on it; only a per-account deny removes them. The Roles
  editor says so.
- **The role split** (`t1/role-split`) makes template-only grants stop applying. Whichever of it and the CRM merges
  second moves the CRM keys into its position rows (operator, 22 Sep). §7 already lists the split as a
  precondition for `CRM_ROLLOUT=all`.
- **The merge onto `main`** needs the two test changes round 1b's record measured (its §3.9):
  - the loopback wrap of `main`'s four `default-deny-*` scripts;
  - round 1a's two CRM write routes added to `default-deny-seven-templates`' request table.

  They are made when the merge is made.

### 12.5 For the re-audit

- **The commit to re-audit is `bdcedd8`** (the operator, answering Q98). It is `744176b` with the look-alike rule
  removed (§12.6). The branch tip carries it, with this record. The base for comparisons is still `a4c1e6a`: round
  1a's code at `17d1c4a`, with this round's harnesses.
- Round 1a's CRM harnesses now prove the server they grade is the run's own. Each run has a fresh password, the
  port is checked silent before the boot, and `/me` must name the run's Administrator. The operator asks the same
  of the re-audit's own probes.

**Q98.** Look-alike Cyrillic and Greek letters make two names near (§12.1.3). This adds an exception to "names in
different scripts are never similar". It warns and asks for confirmation; it never refuses. Confirm.

**Answered (operator, 22 Sep): no.** Names in different alphabets are never similar, with no exception. The rule
is removed (§12.1.3, §12.6). The Arabic spelling-variant rules stay.

### 12.6 Q98: names in different alphabets are never similar (`bdcedd8`)

**The operator, answering Q98 (22 Sep): no.** Names in different alphabets are never similar, with no exception.
The look-alike warning goes completely: from the code, the messages and the tests. The Arabic spelling-variant
rules stay, because they compare within one alphabet.

`bdcedd8` sits on top of `b84e526`, which changed only this record. So its code is `744176b` plus this change:

| File | Change |
|---|---|
| `server/crm-core.mjs` | `CONFUSABLE_TO_LATIN`, `skeleton()` and the skeleton check in `classifyClientMatch` are removed. The cross-script rule now comes straight after `exact`, with no exception. Nothing else in the file changes. |
| `docs/crm-r1a-q97.mjs` | Class NEAR becomes SCRIPT. The three look-alike pairs now expect null. The route row expects a Cyrillic look-alike of an existing Latin client to be created (201) with no `NEAR_MATCH`. The controls stay: Cyrillic against Latin `orion`, Arabic against Latin, Latin exact. |
| `docs/crm-r1a-mutants.mjs` | `q97-skeleton` is removed. 56 mutants remain. |

- **Messages:** no text changes. No message named look-alikes. `NEAR_MATCH` stays, for near names within one
  script.
- **Nothing of the rule is left in code or tests.** A search of the tree for the table, the skeleton and the
  word "look-alike" finds only:
  - this record;
  - the new SCRIPT rows, whose labels use the word to assert that no warning is given;
  - unrelated uses: the invite-code alphabet that drops `0`/`O` and `1`/`l`/`I`, a diagnostic tool's comment, and
    the app's loading placeholders (the `skeleton-*` classes in `src/App.jsx`, `CrmView.jsx` and `styles.css`).
- **Unchanged:**
  - the Arabic folds (§12.1.2);
  - the key and its fingerprint (PIN passes on the same pin);
  - the bound;
  - the rollout;
  - the position grant.

**Evidence.** Each tree ran from a clean detached worktree, with `git status` empty before and after. Every boot
printed its identity line, and Odoo was a loopback mock.

**`docs/crm-r1a-q97.mjs` at `bdcedd8`, run on three trees:**

| Class | Base `a4c1e6a` | `744176b` | **`bdcedd8`** |
|---|---|---|---|
| KEY | 5 / 21 | 21 / 21 | **21 / 21** |
| BOUND | 2 / 10 | 10 / 10 | **10 / 10** |
| SCRIPT (Q98) | 7 / 7 | 3 / 7 | **7 / 7** |
| SEARCH | 0 / 2 | 2 / 2 | **2 / 2** |
| ROLLOUT | 1 / 7 | 7 / 7 | **7 / 7** |
| CAPS | 8 / 15 | 15 / 15 | **15 / 15** |
| PIN | 0 / 1 | 1 / 1 | **1 / 1** |
| **Total** | **23 / 63** | **59 / 63** | **63 / 63** |

- On `744176b`, exactly the four look-alike rows fail. The three pairs are near, and the route answers 409
  `NEAR_MATCH` naming the Latin client.
- On the base, all seven SCRIPT rows pass. The cross-script rule (§11.4) already said "not similar" there, so for
  the base they are controls. `744176b` added the exception, and `bdcedd8` removes it.

**Round 1a's other harnesses on `bdcedd8`:**

| Harness | `bdcedd8` |
|---|---|
| `docs/crm-r1a-matrix.mjs` | **470 / 470** |
| `docs/crm-r1a-rendered.mjs` | **14 / 14** |
| `docs/crm-odoo-read-only.mjs` | **10 / 10** |
| `docs/odoo-loopback-census.mjs` | **13 / 13** (126 scripts) |

**The second audit's probes** (`02c55d6`, unmodified) on `bdcedd8`:
- `search-probe`: **3 FAIL.**
  - Two are its Cyrillic rows: `Aсme` (one Cyrillic letter) and `Асме`, each against the seeded Latin `Acme`.
    Each is now created (201) where the probe wants 409. These rows assert the look-alike rule, which the
    operator's Q98 answer declines, so they fail by decision.
  - The third is C1.5e, the ticket (§12.1.7), as on `744176b`.
  - After the restart the store is ready, with 13 records, the two Cyrillic clients among them.
- `p03-nfkc-brick`, `caps-probe` and `rollout-probe` print output identical to `744176b`'s once ports, process
  ids, paths and backup timestamps are taken out:
  - the brick stays fixed: 29 × U+FDFA is refused, and the store is ready after the restart;
  - after the B5 save every CRM account keeps its keys, and the account with `crmFull` denied keeps
    `crmPipeline` only;
  - every padded rollout value boots Administrator-only.

**Mutation** (`docs/crm-r1a-mutants.mjs`, on `bdcedd8`): **56 killed on prediction of 56, 0 survived, 0
inconclusive, none declared equivalent.** The baselines were the matrix at 470/470, the rendered check at 14/14 and
the Q97 harness at 63/63. Four disjoint groups (12 + 13 + 16 + 15) named the runner's list exactly. Every mutant
turned the same rows red as on `744176b`: the same count and the same classes. The only difference is
`q97-skeleton`, which is gone.

**The regression sweep** was run on the merge onto `main` instead (operator's fast track, 22 Sep: no re-check;
merge when the suites pass). The tree was `main` `9c8e896` + this branch + the two test changes §12.4 names
(`c823ae9`), alone on the machine:
- **126 suites, 85 exit 0**; census gate 13/13. **Nothing that passed on `744176b`'s sweep fails** (116 of 120
  shared suites identical).
- All six of `main`'s default-deny suites exit 0, including `default-deny-seven-templates-run` (568 pairs
  identical, 0 regressions; coverage 71/71 on its base, 73/73 on the merge).
- Differences: `deploy-gate-mutation` times out on both; two suites now print `main`'s default-deny boot line; the
  leak check goes from 180 to 189 hits, all nine in `main`'s own default-deny scripts, and no file lost a hit.
