# Branch — R-8d: four small follow-ups

**Base:** `main` @ `e1e7fc8` — fetched and confirmed. It matched.
**Branch:** `t1/r8d-followups`, pushed the day it was created.
Request: `T1-builder-brief-R8d.md`. Nothing here gates anything.

Frozen tips checked before and after: `b1ac8d6` · `a20935b` · `cf4d54e` · `dc5b764` · `4455928` ·
`3228e76` — all unmoved.

---

## R-1 — the picker now reads its own conflict data (UID 1402)

The server was already correct; the UI ignored every field it sent. Colliding rows now render **visible
and unselectable**, each naming the other id, plus a summary note. Hiding them was never an option —
that is the silent-omission class, where a company you can see in Odoo is simply missing here.

**Verified on the rendered DOM, not the JSX.** From the live `<option>` elements:

```
DISABLED_COUNT: 2
  "AAA Twin Holdings (#900) — conflicts with #901"   disabledAttr: true
  "AAA Twin Holdings (#901) — conflicts with #900"   disabledAttr: true
  title: "More than one client company record matches this name (ids 900 and 901)…"
firstSelectable: "Company 001 (#1001)"
```

`disabledAttr: true` is the real attribute on the real element, not a prop that was passed.

---

## R-2 — the picker says when the list is a page (UID 1408)

The gate refuses when its scan hits the bound; the picker used the same bound and said nothing. Same
question, two opposite treatments in one commit. `/client-companies` now returns `total`, `shown`,
`truncated` and `limit`, and the UI renders:

> Showing 500 of 520 companies — 20 are not listed. If the one you need is missing, it may be beyond
> this page rather than absent from Odoo.

**`truncated` is derived from a COUNT, not from `rows.length === limit`.** A firm with exactly 500
companies would otherwise warn about truncation forever, and a warning that is sometimes wrong stops
being read. It costs one extra `search_count`.

---

## R-3 — splice by identity (UID 1407)

`accounts.pop()` removed the last element, which after an `await` need not be the account this request
pushed. Now `indexOf` + `splice`.

**The double-check is intact.** The early `verifyClientCompanyId` is what makes this line nearly
unreachable — it refuses before the push, so the rollback runs only when the two verifications disagree,
which needs Odoo state to change mid-request. Removing it to "simplify" would arm the defect while
appearing to tidy the code.

---

## R-4 — the sweep is an AST walk now, and its coverage is measured

`docs/clientid-write-sites.mjs` was a line-by-line regex sweep. **Measured against six bypass forms, it
caught two** — reproduced here before changing anything:

| Form | regex | AST |
|---|---|---|
| `account.clientId = v` | caught | caught |
| `a.clientId = v` | caught | caught |
| `account["clientId"] = v` | **missed** | caught |
| `Object.assign(account, { clientId: v })` | **missed** | caught |
| `const k = "clientId"; account[k] = v` | **missed** | caught |
| `Object.assign(account, JSON.parse(…))` | **missed** | caught |

**6/6**, and the audit's own false positive avoided: `const { clientId, ...rest } = account` is a
destructuring **omit**, not a write, and flagging it would penalise the safest way to strip the field.
Both facts are re-measured by `docs/clientid-bypass-forms.mjs`, which injects each form at a real
reachable point, runs the detector, restores the file, and fails if any form is missed **or** the omit is
flagged. Coverage is measured, not asserted.

Form 6 is caught structurally rather than by reading keys: `Object.assign(target, <not-an-object-literal>)`
onto an account-shaped target is reported as **opaque** — its keys are not statically knowable, and an
unverifiable write is made visible rather than passed over.

### Two things the AST walk reports rather than hides

**Unresolvable computed keys are a separate bucket, not a failure.** `a[f] = clean` inside a
field-neutralisation loop cannot be proven safe — `f` is a runtime value. Treating it as a violation
would mean the invariant can never be green while any such loop exists, and *an invariant that cannot be
satisfied gets switched off*. Three such sites are listed every run, with the limit stated: the walk can
show you where they are, not prove they are not `clientId`.

**A serialiser is not a write.** `clientId: a.clientId ?? null` inside `publicAccount` reads the field and
ships it outward. Flagging it would make every response shape a bypass.

---

## What I got wrong on the way, since the harness caught it

- **My own new fixture reproduced instrument defect #11.** The Organization tree rendered "0 people"
  because the seeded `hr.employee` rows lacked `active: true` — the exact bug documented on `t1/org-invite`,
  in a fixture written by the person who documented it. Fixed and annotated in place.
- **The mock ignored `order`.** It sliced to `limit` in insertion order, so the colliding pair fell
  outside the 500-row window while the fixture claimed to be demonstrating it. The mock was quietly
  answering a different question than the server asked.
- **A duplicate object key** (`hr.department` twice) silently blanked departments; the later `=> []` won.
- **The fixture ran `NODE_ENV=production`**, which forces `secure` on the session cookie. A browser drops
  that over plain HTTP on loopback, so sign-in returned **200** and every following request **401**. The
  fixture now runs the API in development and serves `dist/` through its own static+proxy server — which
  is what production mode would have supplied.

None of these were defects in the subject. All four were the instrument reporting on itself.

---

## Re-verified, not inherited

`clientid-write-sites` INVARIANT HOLDS · `clientid-bypass-forms` 6/6 + omit control ·
`tenancy-key-matrix` 34/34 · `rbac-stage1` 110/110 · `rbac-stage2` 78/78 · `crm-hotfix` 132/132 ·
`project-managerid` 26/26 · `email-visibility` 20/20 · `org-account-state` 19/19 · `r9-small-fixes` 20/20 ·
`identity-leak-check` 0 with control passing. Build clean.
