# Stage-1 runtime claims — result (R-10 / audit UID 1213)

Three Stage-1 sub-items were recorded UNKNOWN at audit because they are **runtime** properties that
read-only code inspection cannot settle. `docs/stage1-runtime-claims.mjs` exercises them against the real
`server/index.js` and a loopback mock Odoo, asserting on **recorded effects** (the mock's mutation ledger;
the store the notification tray is built from), never on status codes.

Run: `node docs/stage1-runtime-claims.mjs` (loopback only; one server boot). Node v24.11.1: **14/14**.

| # | claim | verdict | evidence (recorded effect) |
|---|---|---|---|
| 1 | **notifications runtime** — an action fires a notification and the tray is scoped at runtime | **HOLDS** | An owner's task message fires a `task_message` notification the owner sees; a manager who cannot see that project does **not** see it (0 leaks) though he passes the audience filter; admin does see it (non-vacuity); `unread` never exceeds the scoped list. |
| 2 | **mutations still work** — Stage-1 read-scoping did not break writes | **HOLDS** | An authorized owner's write **lands** in Odoo (`project.task.message_post` recorded in the ledger, status 201); a foreign write is refused (403) and leaves **no** ledger entry. Proven non-vacuously — the landing write is asserted before any write result is trusted. |
| 3 | **aggregates compute AND scope at runtime** (dashboard KPIs) — *see caveat* | **HOLDS** | The "Odoo Projects" tile returns 7 for admin (firm-wide), 2 for scoped manager Heba, 2 for scoped manager Emam — real per-scope numbers, not blank and not firm-wide. |
| — | *bonus, not one of the three:* **Odoo-down degradation** | **HOLDS** | With the mock killed, a scoped `/data` read returns 200 (not 500) and degrades to a scoped empty state. |

## Caveat on claim 3

The brief names claims 1 and 2 and refers to "the third named in the row." That row is **audit UID 1213**,
which is **not present in any ref of this repository** — the audit UID tracker is external to the repo, so
the third claim could not be identified verbatim. Claim 3 above exercises the strongest remaining Stage-1
runtime property (scoped aggregates returning real per-scope numbers rather than blank or firm-wide),
which is the most likely referent. **What would settle its identity:** the UID 1213 audit row itself. If
that row names a different third property, this harness should be extended by one group; the notifications
and mutations results stand regardless.

## Fail-when-it-should

Non-vacuity gates are wired in (the landing write; admin's visible notification proves the manager's
`0` is a real scope result, not an empty tray). Demonstrated directly: run with the write gate disarmed
(the `144.21.58.183` test-host substring removed from `ODOO_URL`, which is how `rejectNonTestServerWrite`
grants loopback write permission) and claim 2's "write LANDED" assertion **fails** (`NO WRITE`, 403), exit
1 — the harness detects a non-landing write instead of passing over it.

No claim turned out to be a defect, so nothing was logged as one. This lane does not touch application code.
