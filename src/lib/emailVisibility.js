// R-1 (UID 1345) — which Email Center items belong to the signed-in user.
//
// Extracted from the two inline filters in App.jsx so the rule can be ASSERTED rather than read. It is a
// pure function for the same reason `orgAccountState` is: what can be wrong here is the matching rule,
// and that is a function of data, not of rendering.
//
// ── THE DEFECT THIS REPLACES ──────────────────────────────────────────────────────────────────────
//
// Both call sites concatenated every field into one string and asked `text.includes(login)`. Testing
// whether an address appears INSIDE a blob of text errs in two directions once a login and an address
// diverge:
//
//   UNDER-MATCH  `h.short@…` is not a substring of `sam.short@…` — `sam` is not `h.` — so a person sees
//                none of their own mail. The name branch cannot compensate, because a name carries a
//                space (`sam short`) and an address carries a dot.
//
//   OVER-MATCH   a SHORT login is a substring of a LONGER address belonging to someone else, so one
//                person sees a colleague's mail. This is the serious direction.
//
// MEASURED on the demo Odoo, 2026-07-29, across 47 distinct addresses (`res.users.login` +
// `hr.employee.work_email`): the over-match direction was NOT hypothetical. THREE PAIRS, all on a live
// and active admin account. The shape, de-identified:
//
//     <company>@<domain>            (the admin login)   is a suffix of
//     <firstname>.<company>@<domain>                    (three colleagues)
//
// It generalises by construction rather than by accident: a firm named after the family that owns it has
// the company name recurring as a surname, so the admin's login is a suffix of every family member's
// address. Nothing unusual in the data was required. It was unreachable only because live mail has never
// worked (UID 1346) — not because the rule was sound.
//
// The actual addresses are deliberately NOT here: real staff addresses belong in the change record on the
// trunk, which is a document, not in source or fixtures. See `docs/live-data-changes.md`.
//
// ── WHAT THIS FUNCTION CHANGES, AND WHAT IT DELIBERATELY DOES NOT ─────────────────────────────────
//
// Changed: the LOGIN branch compares against ADDRESS FIELDS BY EQUALITY. An address is an identifier,
// not prose, and identifiers compare whole.
//
// Unchanged: the name and project branches still test `includes` over the concatenated text. They match
// NAMES, where substring is the intended semantic (an `assignedTo` of "Sam Short, Other Person" should
// match either person). Narrowing those is a different question and is not in this fix.
//
// ADDRESS_FIELDS is the list of fields that carry an address rather than a display name. Live mode sets
// `email` and `senderEmail` to the same value; demo mode sets only `email`. Everything else in the blob
// (`sender`, `clientName`, `client`, `assignedTo`, `linkedProject`) is a person or company NAME — live
// mode sets `client: sender`, which is why it is not treated as an address here.

const norm = (v) => String(v || "").trim().toLowerCase();

const ADDRESS_FIELDS = ["email", "senderEmail"];
const TEXT_FIELDS = ["assignedTo", "email", "senderEmail", "sender", "clientName", "client", "linkedProject"];

// The address-bearing values on one email item, normalised and de-duplicated.
export function emailAddresses(email) {
  const out = [];
  for (const f of ADDRESS_FIELDS) {
    const v = norm(email && email[f]);
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}

// The blob the NAME and PROJECT branches search. Kept as the union of both former call sites: site 1
// included `client` and site 2 did not, and live mode sets `client` to the same value as `sender`, so
// the union adds no field whose value was not already present under another key.
export function emailMatchText(email) {
  return TEXT_FIELDS.map((f) => (email && email[f]) || "").join(" ").toLowerCase();
}

export function emailMatchesUser(email, user, projectNames = []) {
  const login = norm(user && user.login);
  // ADDRESS: whole-value equality. Never `includes` — that is the defect.
  if (login && emailAddresses(email).includes(login)) return true;

  const text = emailMatchText(email);
  const name = norm(user && user.name);
  if (name && text.includes(name)) return true;

  const names = Array.isArray(projectNames) ? projectNames : [...(projectNames || [])];
  return names.some((n) => n && text.includes(norm(n)));
}
