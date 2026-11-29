// New CRM round 7 retired the old CRM screen: seven capability names and three page keys left the vocabulary, and
// two ledgered migrations strip them from stored rows and account overrides at boot. Suites written for a tree
// without round 7 (the role split's) compare with figures that still hold them: the deployed server, hand copies of
// the templates, the migration ledger. On a round-7 tree they take out exactly these, and nothing else.
//
// Written down, not read from the model. round7Retired() then checks the tree agrees: all seven gone (round 7),
// or all seven present (a tree before it). A tree with only some of them gone is neither, and stops the suite.
import path from "node:path";
import { pathToFileURL } from "node:url";

export const R7_RETIRED_CAPABILITIES = Object.freeze(["viewCrm", "viewActivity", "viewLostClients", "addLead",
  "assignProjectManager", "assignClientHandler", "startAssignedProject"]);
export const R7_RETIRED_PAGES = Object.freeze(["crm", "activity", "lost"]);
// The role-migration ledger ids round 7 adds.
export const R7_LEDGER_IDS = Object.freeze(["2026-09-drop-old-crm-page-keys", "2026-09-drop-retired-capability-names"]);

// The seven names when `appRoot` carries round 7, [] when it predates it.
export async function round7Retired(appRoot) {
  const model = await import(pathToFileURL(path.join(appRoot, "shared", "company-role-model.mjs")).href);
  const present = R7_RETIRED_CAPABILITIES.filter((k) => model.CAPABILITY_KEYS.includes(k));
  if (present.length === R7_RETIRED_CAPABILITIES.length) return Object.freeze([]);
  if (present.length === 0) return R7_RETIRED_CAPABILITIES;
  throw new Error(`${appRoot}: round 7 is half there (${present.join(", ")} still in the vocabulary)`);
}

// `list` less the names `retired` names (the result of round7Retired for the tree under test).
export const withoutRetired = (list, retired) => (list || []).filter((k) => !retired.includes(k));
