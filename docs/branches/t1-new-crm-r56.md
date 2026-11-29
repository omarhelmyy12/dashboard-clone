# T1 — New CRM · Rounds 5 and 6: renewals, Today, Reports and the Dubai section

Branch `t1/new-crm-r56`, from `main` @ `a23a03c` (rounds 1a-4b merged and deployed). Built under the operator's
fast track as one branch and one merge. **Status: built, tested and merged (§3).** Built
from a plan (a read-only map of the code, then a plan checked by a critic).

## 1. What was built

**Round 5 — renewals, lapse, Today, renewal settings (local state only; no Odoo call, no delivery-row write).**
- **Renewals tab** on active recurring terms: **Review** records a proposed fee and checks it against the fee floor
  on the server (below the floor: a warning and a required note, never a block); **Propose** records that the proposal
  went out; **Renew** creates the next term as a new record chained to the old one (`previousTermId`) and sets the old
  term to *renewed*, in one write; **Lapse** takes a reason from a fixed list (Other needs a note) and is offered on
  every active recurring row, so an early end is possible. The seven live VAT retainers are not CRM engagements and
  stay out, as agreed (Q7); the tab says so.
- **Today tab:** the digest (overdue renewals, notice window, unsigned work, stalled deals, finished work with no
  follow-up) and four figures, computed on the server from Cairo's date.
- **Renewal settings** in Settings → CRM (Administrator only): fee floor %, suggested uplift %, default notice days,
  firm-wide. They live in a new file, `crm-renewal-settings.json`, so no older build ever reads them.

**Round 6 — Reports and the Dubai section.** Every figure is computed on the server from one written definition,
which the page shows under the figure. Money is never summed across currencies (EGP totals include converted AED only
at the rate the Administrator set, with the rate and date shown; no rate means AED shown separately). Lapsed is
reported separately from lost and never added to it. The **Dubai section** lists the company's Dubai-tagged clients —
current, prospective, and former — with their statistics in AED; amounts billed in LE are shown beside, never converted.

No capability was added: every new write is declared `crmFull`, and every new read checks it.

## 2. Defaults taken, and what only the operator decides

Defaults (the operator may overturn any): renewal is a new chained term (Q27); a fee below the floor warns and needs
a note (Q29); the renewal settings are one firm-wide set (Q38) with floor 12 %, uplift 15 %, notice 60 days; "today" is
Cairo's date (Q34); Reports sit under full CRM (Q43); the report definitions as shown on the page (Q-R1..Q-R3).

**Only the operator decides:**
1. **Q28:** a renewed term keeps its existing Odoo project. Once handovers are live, the delivery row must be extended
   before a CRM project's first term ends, or the next term gets no tasks.
2. **Cancelling a signed engagement** is left out: a recurring client who leaves is lapsed.
3. **The Dubai "former" group** (signed before, nothing running now) — you asked for current and prospective.

## 3. Tested

- **New suite `docs/crm-r56-matrix.mjs`: 78/78**, including the rollback rows: the store and settings this round
  writes load on the deployed build `a23a03c`; the next term's `opportunityId` is null; `crm-settings.json` is never
  written; zero Odoo calls; `engagements.json` unchanged.
- **The seven VAT clients:** VERDICT EQUIVALENT 9/9 against `a23a03c`.
- **Existing suites, one at a time:** rounds 4, 2/3, 1a, 1b (74, 52, 470, 943), q97, the read-only check,
  template-save-failure, round 1a's rendered check 15/15, round 1b's rendered check **52/52** (P18-P20: Today,
  Renewals, Reports in the browser), default-deny seven-templates, settings-guarded-set 19/19, every suite that pins
  the route count. A production build succeeds. Five suites fail exactly as on `main`.
- **The full sweep** on the committed branch (`cc73b54`), alone, tree clean before and after: **134 suites, 92 exit 0;
  nothing that passed on the round 4 sweep fails** (127 of 133 shared identical). The new suite shows 77/77 there:
  without `CRM_BASE_APP` its rollback row against the deployed build is skipped, by design; it passed in the
  verifier's run (78/78).

## 4. Not fixed (listed, per the fast track)

- Cancelling a signed engagement; the CRM delivery row is not extended on renew, nor stopped on an early lapse
  (no CRM delivery row exists while the Odoo-writes switch is off).
- The "Handed over" list drops a renewed term; a fee cannot be edited after renew.
- W3 term edits on a next term whose handover is null answer `HANDOVER_STARTED` (cosmetic).
- A stale `in_progress` handover blocks renew and lapse (as it blocks complete); a retry clears it.
- No Renewals badge; the Engagements, Handover and Settings dates use the browser's clock.
- Every period is converted at today's rate (no historical rate); Reports under-report their first 12 months (the CRM
  started empty); the Dubai tag has no history; Reports are per company only.
- Mutant anchors are not updated (mutation testing is paused).

## 5. Before deploying

- A rollback from this round to the deployed `a23a03c` is safe (the store loads there; the new settings file is
  ignored). **Never roll back to a 1a or 1b build.**
- First boot adds no role keys (no capability added). The boot prints a new `[crm] renewal-settings=` line.
