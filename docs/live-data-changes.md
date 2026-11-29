# Live data change ledger

**Every write to live Odoo or `DATA_DIR` that no release carries.** These changes have no commit, no
deploy and no diff — without this file the only record of them is a chat message, which is not storage
(see `docs/standing-rules.md`, SR-1).

Newest first. Each entry records: model, id, **before** (the rollback value), after, `write_date` read
back **from Odoo** rather than taken from our clock, `write_uid`, the guard in force, and why rollback is
or is not trivial.

Real staff addresses appear here deliberately. This is the document they belong in — not source, not
fixtures.

---

## 2026-07-30 00:54:38 UTC — uid 16, the Hani/Hany correction

**Server:** TEST (`144.21.58.183`). Production untouched.
**Authority:** operator ruling — *"the name is correct. He is Hani."* So `res.users.name` was the
authority and the address was the wrong value, not the other way round.

| Model | ID | Field | Before (rollback) | After | `write_date` | `write_uid` |
|---|---|---|---|---|---|---|
| `res.users` | 16 | `login` | `hany.kozman@faroukkozman.net` | `hani.kozman@faroukkozman.net` | 2026-07-30 00:54:38 | 59 |
| `hr.employee` | 2 | `work_email` | `hany.kozman@faroukkozman.net` | `hani.kozman@faroukkozman.net` | 2026-07-30 00:54:38 | 59 |

`res.users.name` = `Hani Kozman` — **unchanged**, it is the authority the correction was derived from.

### The guard that was in force

Both fields were re-read **immediately before** writing and the operation would have aborted with **zero
writes** if either differed from the expected `hany.kozman@faroukkozman.net`. Both matched. Two further
preconditions were checked in the same guard:

- the `hr.employee` row is actually linked to uid 16 (it is — employee 2)
- the target login is free, since `res.users.login` is unique-constrained — `=ilike` and `=` both
  returned **0 rows**, so the write could not fail opaquely on a collision

**Both fields were written in one operation, with rollback**: had the `hr.employee` write failed after
the `res.users` write succeeded, the login would have been restored. It did not fail. The two must move
together — divergence between `login` and `work_email` has required manual repair twice, and the shipped
Email Center fix depends on them being equal.

### Rollback

Write the "before" column back. **Trivial, and the two fields differ in why:**

- `work_email` is **display-only** — nothing matches, joins or resolves on it, so nothing derived needs
  unwinding.
- `login` **is** the binding key, but uid 16 has **no dashboard account**, so no `account.email` is out
  of step, and uid 16 has **never authenticated**, so no session or credential depends on it.

### Verified after

- `login == work_email` on uid 16 ✓
- binding across all 13 accounts: **13 via login, 0 name-fallback, 0 ambiguous, 0 unmatched** ✓
- `login != work_email` drift across all 42 linked employees: **0 rows** ✓
- duplicate `res.users.name`: **0** ✓

### The substring check did NOT come back clean — and that is not the correction's doing

The brief expected it to be clean *("this one shortens nothing")*. It is not:

> `kozman@faroukkozman.net` (uid 59, the admin) is a substring of `hani.kozman@faroukkozman.net`.

**It was equally a substring of `hany.kozman@faroukkozman.net`.** Measured both ways, before and after:
`inside-others = 0`, `others-inside = 1`, **net change 0**. The correction neither armed nor disarmed
anything.

This is UID 1345 restated: the admin login is a suffix of every `<first>.kozman@` address in the firm,
by construction rather than accident. It is closed by the **R-9 fix** (address equality, not substring),
which is on `t1/r9-small-fixes` — **not merged and not deployed**. So on the currently deployed tree
(`0334a2e`) the property is still live, and it is live for Dalia and Dina too, not only this record.
Inert in practice only because live mail has never worked (UID 1346).

### The fourth field — 2026-07-30 01:13:10 UTC, authorised separately and now corrected

**Appended to this record rather than opened as a new one: same person, same correction, finished.**

`hr.employee.name` was **not in the brief's three-field table**, so the first pass moved two of four fields
and left the *displayed* name disagreeing with both. Authorised and written separately:

| Model | ID | Field | Before (rollback) | After | `write_date` | `write_uid` |
|---|---|---|---|---|---|---|
| `hr.employee` | 2 | `name` | `Hany Kozman` | `Hani Kozman` | 2026-07-30 01:13:10 | 59 |

**Guard:** the field was re-read immediately before writing and required to be exactly `Hany Kozman` —
abort with zero writes otherwise. It matched. The employee row was re-confirmed linked to `res.users`
uid 16 in the same guard, so the write could not land on a re-pointed record.

**All four fields now agree**, each read back from Odoo:

| Field | Value |
|---|---|
| `res.users.name` | `Hani Kozman` |
| `res.users.login` | `hani.kozman@faroukkozman.net` |
| `hr.employee.name` | `Hani Kozman` |
| `hr.employee.work_email` | `hani.kozman@faroukkozman.net` |

**Binding re-verified after the name edit:** 13 of 13 via login, **0** name-fallback, **0** ambiguous,
**0** unmatched, **0** duplicate `res.users` names.

#### One correction: this write could not have armed the fallback

The authorising brief expected a *name* edit to be the one capable of arming the name-fallback rebind, and
said the check mattered more here than for the address writes. **It could not.**
`odooUserLinkForAccount` matches `account.name` against **`res.users.name`**; the field written was
**`hr.employee.name`**, which that resolver never reads. `res.users.name` was already `Hani Kozman` and is
unchanged. The check was run anyway and passed — but this write carried *less* risk than the brief
assigned it, not more, and the reasoning is worth correcting because "changing a name is the dangerous
one" is true only of the name in `res.users`.

**Rollback:** write `Hany Kozman` back. Display-only — the Organization tree renders it, nothing resolves
on it.

#### How a brief authorising this correction came to miss the field

Not carelessness; it is genuinely easy to miss. `res.users` and `hr.employee` **both** carry a `name`, the
whole investigation had been reasoning about *addresses*, and the three-field model
(`login` / `work_email` / `account.email`) is the right model **for addresses**. `hr.employee.name` sits
outside it. It surfaced only because a table joined the two models and printed both names side by side.

**The general form: a field model built for one attribute silently excludes the other attributes of the
same records.** Three-fields-for-addresses is correct, and it is not a roster of everything a correction
to those records might need to touch. The state it produced — an address corrected, the displayed name
left wrong — was *visibly worse than before the correction ran*, which is the argument for treating a
brief's field enumeration as a starting point rather than a boundary.

---

## 2026-07-29 14:43:23 UTC — two `work_email` corrections

Recorded in `docs/branches/t1-org-invite.md` under **LIVE DATA CHANGE RECORD**, and summarised here so
this ledger is complete:

| Model | ID | Field | Before | After |
|---|---|---|---|---|
| `hr.employee` | 25 (Hazem Ibrahim) | `work_email` | `hazem.ibrahim@faroukkozman.net` | `h.ibrahim@faroukkozman.net` |
| `hr.employee` | 26 (Abdallah Ashraf) | `work_email` | `abdullah.ashraf@faroukkozman.net` | `a.ashraf@faroukkozman.net` |

Same guard: refused unless each pre-write value matched the survey exactly. `write_uid` 59 both.

---

## Why `write_uid` is always 59, and what that costs

Every entry above shows `write_uid = 59`. **Confirmed 2026-07-30:** the dashboard's bootstrap admin
account `kozman@faroukkozman.net` resolves to **uid 59**, which is also the identity the application
itself authenticates as (`ODOO_USERNAME`; `authenticate` returned uid 59 in the same run).

**So the application and the human admin are indistinguishable in Odoo.** Anything stamped `write_uid 59`
could be the app acting on anyone's behalf, or that admin acting personally, and no Odoo-side field
separates them. Not a defect and not in scope — but attribution in `res.*` records cannot resolve to a
person, which is why this ledger names who authorised each change. The `DATA_DIR/audit-log.json` ledger
does carry real actor names and remains the place attribution actually lives.

### Reconciling two readings of that account

An earlier note said this account *"matches no `res.users`"*; a later one said 13 of 13 accounts resolve
via login. **Both described something real; the first was worded wrongly.** Measured:

- `kozman@faroukkozman.net` **does** match a `res.users` — uid 59, by login, exactly.
- uid 59 has **zero `hr.employee` rows**.

The accurate statement is **"has no employee record"**, not "matches no user". It is why uid 59 appears
in `/integrations/odoo/accounts` but never in the Organization tree, which renders `hr.employee`.
