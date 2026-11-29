// R-2 — what the Organization sidebar knows about the selected person's dashboard account.
//
// The Organization tree renders the ODOO directory; dashboard accounts are a separate list. This
// derives the join for ONE employee, and it is a pure function so it can be asserted directly rather
// than through a rendered DOM.
//
// THE JOIN KEY IS THE SERVER'S RESOLVED res.users ID (R-1), never work_email and never name.
// `employee.userId` and `account.odooUserId` are the same kind of id, so the match is exact.
//
// ── WHICH FIELD MEANS WHAT (reconciled 2026-07-29, measured across 42 employees and 13 accounts) ──
//
//   res.users.login          THE BINDING KEY. odooUserIdForAccount resolves an account to a person by
//                            it; /portal/prepare searches and creates on it; App's baseUser merge
//                            compares it to account.email; and the Email Center filters on it. Odoo
//                            unique-constrains it. Changing it changes who the system thinks someone is.
//
//   hr.employee.work_email   DISPLAY ONLY. Read once (fetchOdooEmployees), mapped to `employee.email`,
//                            and rendered in the Organization sidebar. No code matches, joins or
//                            resolves on it. Odoo does not unique-constrain it.
//
//   account.email            AUTHORITATIVE. Measured: account.email == login for all 13 accounts, and
//                            new accounts are created from the login, so they start aligned.
//
// The reconciliation found work_email stale on exactly two rows (Hazem, Abdallah) — both created by the
// A-1 login rewrite, which did not touch work_email. Both were corrected. A join written on work_email
// would have missed both, which is why this one does not use it.
//
// Do not "fix" this join to compare work_email. It is the field with no constraint, no consumer, and a
// demonstrated history of going stale.
//
// res.users.email is a RELATED field (store=false) that writes through to the partner — so "also syncing
// the email" is a partner write, not a user write. Named here because that is the adjacent thing someone
// reaches for while aligning addresses.
//
// WHAT MAKES THIS MORE THAN A LOOKUP: an account whose link did not resolve HAS NO uid, so it cannot be
// found from the employee side at all. Left there, such a person renders as "no account" and the
// operator is invited to create a second one. So the absence of a match is not automatically "none" —
// the REASON the roster failed to resolve decides what we are allowed to claim:
//
//   unavailable  Odoo was unreachable for at least one account, so the roster is incomplete and the
//                join is unreliable FOR EVERYONE. Transient and self-healing: the operator should
//                reload, not act. Rendered distinctly from the other states for that reason — it is
//                not a fact about this person, it is a fact about the last fetch.
//   ambiguous    an account matched two or more Odoo users by name. If one of those could be this
//                person, creating another account would be picking between them. Suppressed.
//
// Both suppress the invite control, for different reasons: one because we would be choosing a person,
// the other because we do not know. Neither may read as "no account, go ahead."
//
// `unmatched` accounts are deliberately NOT searched for here. An account is unmatched precisely
// because its email matches no res.users login and its name matches no single user — so there is no
// key left that could tie it to this employee without guessing, and guessing is what this whole branch
// exists to stop. Such an account is visible and actionable in the members list, which is where an
// account with no Odoo identity belongs.

export const ORG_ACCOUNT_STATE = {
  ACTIVE: "active",
  INVITED: "invited",
  NONE: "none",
  AMBIGUOUS: "ambiguous",
  UNKNOWN: "unknown",
};

const norm = (v) => String(v || "").trim().toLowerCase();

export function orgAccountState(employee, accounts) {
  const list = Array.isArray(accounts) ? accounts : [];
  const uid = employee && Number(employee.userId);

  // 1. The authoritative match: the server resolved this account to this Odoo user.
  if (Number.isFinite(uid) && uid > 0) {
    const linked = list.find((a) => Number(a.odooUserId) === uid);
    if (linked) {
      return {
        state: linked.status === "active" ? ORG_ACCOUNT_STATE.ACTIVE : ORG_ACCOUNT_STATE.INVITED,
        account: linked,
        canInvite: linked.status !== "active",   // invited => reissue a link; active => out of scope
        reason: "",
      };
    }
  }

  // 2. No match. Before claiming "no account", ask whether the roster was even in a position to say so.
  if (list.some((a) => a.odooUserLink === "unavailable")) {
    return {
      state: ORG_ACCOUNT_STATE.UNKNOWN,
      account: null,
      canInvite: false,
      reason: "Odoo could not be reached, so account links are incomplete. Reload before acting.",
    };
  }

  // 3. An ambiguous account carries no uid, so it cannot be matched by id. It can only be recognised by
  //    the thing that made it ambiguous — its name matched more than one Odoo user. If that name is
  //    this person's, one of those users may BE them.
  const empName = norm(employee && employee.name);
  if (empName && list.some((a) => a.odooUserLink === "ambiguous" && norm(a.name) === empName)) {
    return {
      state: ORG_ACCOUNT_STATE.AMBIGUOUS,
      account: null,
      canInvite: false,
      reason: "An existing account matches more than one Odoo user with this name. Resolve the duplicate before inviting.",
    };
  }

  return { state: ORG_ACCOUNT_STATE.NONE, account: null, canInvite: true, reason: "" };
}

// Which positions the dialog may OFFER, before the actor's own rank is applied on top.
//
// Extracted from the JSX so the rule can be asserted rather than read. From the Organization surface
// `client` is ABSENT rather than merely defaulted away from: that surface lists Odoo STAFF, so a client
// login is never a correct outcome there, and an option that is present can be chosen by mistake.
// Provisioning a client stays an explicit act from the members list, where the client-company picker
// and the clientId it requires actually live.
export function offerableRoleOptions(source, { fromOrg = false } = {}) {
  const list = Array.isArray(source) ? source : [];
  return fromOrg ? list.filter((o) => o && o.roleKey !== "client") : list;
}
