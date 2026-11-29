// Own-events attribution for GET /integrations/odoo/audit-log, extracted so the identity/recovery grader
// exercises the SHIPPED decision (server/index.js imports and calls this) instead of a copy, and without
// booting the server. Given the ledger and the caller, it decides which rows are the caller's, how many of
// the caller's CURRENT-name legacy rows the rename bound withholds, and — the 1846 fix — whether the
// caller has renamed away from a prior name whose id-less legacy rows can be attributed to nobody.
//
// The row-attribution rule is unchanged (id when a row carries one; otherwise the current name, bounded by
// nameChangedAt so taking somebody's name reaches none of their history).
export function auditOwnEvents(events, account) {
  const list = Array.isArray(events) ? events : [];
  const meId = Number.isInteger(account?.id) ? account.id : null;
  const meName = String(account?.name || "").trim().toLowerCase();
  const renamedAt = Date.parse(account?.nameChangedAt || "");
  const createdAt = Date.parse(account?.createdAt || "");
  const legacyNameMatch = (e) => Boolean(meName) && String(e.actor || "").trim().toLowerCase() === meName;
  const isMine = (e) => {
    if (Number.isInteger(e.actorAccountId)) return meId !== null && e.actorAccountId === meId;
    if (!legacyNameMatch(e)) return false;
    // Written SINCE the caller took this name. A row that matches the current name but predates the rename
    // was written while somebody else held it. An account never renamed has no stamp and keeps everything.
    return !Number.isFinite(renamedAt) || Date.parse(e.ts || "") >= renamedAt;
  };
  const mine = meId === null ? [] : list.filter(isMine);
  // Rows carrying the caller's CURRENT name, no id, excluded only by the rename bound (the A→B→A cost).
  // Counted over `events`, not `mine`, so ownership dropping them cannot also hide them.
  const withheldUnattributed = meId === null ? 0
    : list.filter((e) => !Number.isInteger(e.actorAccountId) && legacyNameMatch(e) && !isMine(e)).length;

  // 1846 — THE LOSS THAT WENT UNDISCLOSED. withheldUnattributed only sees rows matching the caller's
  // CURRENT name. When a caller renames A→B and STAYS B, their own legacy rows (id-less, actor = A) match
  // neither the id nor the current name B, so isMine and withheldUnattributed BOTH miss them: neither
  // returned nor counted, and the response read `unattributed: 0` — "some rows can't be attributed" shown
  // as "nothing was withheld". The server keeps no name history, so it cannot single those rows out from
  // other people's id-less rows; it DISCLOSES the loss as a flag rather than miscounting it. The flag is
  // set when the caller has renamed away from the name they were created with (nameChangedAt strictly after
  // createdAt — a fresh account stamps both together, so it never trips) AND id-less rows predating the
  // rename exist that the caller cannot claim under the current name. Over-disclosure (the flag can also be
  // tripped by a foreign account's old id-less rows) is the safe direction; silent zero was not.
  const renamedAwayFromPriorName = meId !== null && Number.isFinite(renamedAt) && Number.isFinite(createdAt) && renamedAt > createdAt;
  const unattributablePriorNameRows = renamedAwayFromPriorName
    && list.some((e) => !Number.isInteger(e.actorAccountId) && !legacyNameMatch(e)
        && Number.isFinite(Date.parse(e.ts || "")) && Date.parse(e.ts || "") < renamedAt);

  return { mine, withheldUnattributed, unattributablePriorNameRows };
}
