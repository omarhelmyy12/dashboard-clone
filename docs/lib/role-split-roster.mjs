// A roster sheet for a TEST store, in the JSON form the server's ROLE_SPLIT_ROSTER accepts (the server turns it into
// sheet rows and reads them with its own roster reader, exactly like the workbook). It lists every staff account
// whose title names a position at its own company, as the roster workbook would. The migration refuses to apply
// without a sheet, so every role-split suite passes one; the sheet check itself is graded by the migration suite
// with sheets that DISAGREE with the store.
//
// Written next to the data folder, never inside it, so no store glob or read-back picks it up. The model comes from
// the tree this helper sits in (the suites always run from the change tree).
import fs from "node:fs";
import path from "node:path";
import { positionForTitle } from "../../shared/company-role-model.mjs";

export function writeRosterFromStore(dataDir, { kozman = 1, benchmark = 2, file = null } = {}) {
  const accounts = JSON.parse(fs.readFileSync(path.join(dataDir, "accounts.json"), "utf8"));
  const people = [];
  for (const a of accounts) {
    if (!a || a.roleKey === "admin" || a.roleKey === "client") continue;
    const company = Number(a.companyId) === Number(kozman) ? "kozman" : Number(a.companyId) === Number(benchmark) ? "benchmark" : null;
    if (!company || !positionForTitle(company, a.position)) continue;
    people.push({ name: a.name, email: a.email, company, position: a.position });
  }
  const out = file || path.join(path.dirname(path.resolve(dataDir)), "role-split-roster.json");
  fs.writeFileSync(out, JSON.stringify({ people }, null, 1));
  return out;
}

// The env entry for a boot: { ROLE_SPLIT_ROSTER: <file> }, regenerated from the store as it is at that boot.
export function rosterEnv(dataDir, options = {}) {
  try { return { ROLE_SPLIT_ROSTER: writeRosterFromStore(dataDir, options) }; } catch { return {}; }
}
