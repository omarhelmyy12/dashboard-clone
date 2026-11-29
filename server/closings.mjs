// Monthly closings (ticket 1866): the pure helpers the sign-off route, the closing notices and the Closings screen
// share. Main builder's lane. Nothing here reads a store, calls Odoo or writes anything.

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

// The month a closing COVERS, read from its milestone name ("Aug 2026 — Monthly Closing" -> "2026-08"): the name
// is what the server writes (closingName) and what the tracker's columns come from. Not the deadline's month: with
// the usual 7-day offset the August closing is due 7 September, so its deadline sits in the next month. Not
// today's month either: the August closing is signed in the first week of September. A name that carries the month
// as "YYYY-MM" instead ("Monthly Closing - 2026-08") is read the same way. null when the name holds neither.
export function closingPeriodOfMilestone(name) {
  const text = String(name ?? "");
  const match = /^\s*([A-Za-z]{3,})\.?\s+(\d{4})\b/.exec(text);
  if (match) {
    const index = MONTHS.indexOf(match[1].slice(0, 3).toLowerCase());
    if (index >= 0) return `${match[2]}-${String(index + 1).padStart(2, "0")}`;
  }
  const iso = /\b(\d{4})-(0[1-9]|1[0-2])\b/.exec(text);
  return iso ? `${iso[1]}-${iso[2]}` : null;
}
