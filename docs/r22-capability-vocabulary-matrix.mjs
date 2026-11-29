// R-22 — the capability vocabulary revision. UIDs 1460 / 1461 / 1462; unblocks 1450.
//
// WHAT THIS MEASURES, AND HOW — because the two halves are not equally strong:
//
//   src/lib/constants.js is IMPORTED. The assertions below read the real exported arrays, so what they
//   check is the value the app uses, not a description of it.
//
//   server/index.js is READ AS TEXT. It cannot be imported — importing it starts a listener, connects to
//   Odoo and writes stores. So the server-side assertions anchor on source lines. That is weaker, and it
//   is weaker in a specific direction: a guard expressed in a way these anchors do not match reads as
//   ABSENT. Every anchor below therefore asserts BOTH the new form present AND the old form gone, so a
//   silent non-match cannot pass as a successful change.
//
// Run: node docs/r22-capability-vocabulary-matrix.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const SERVER = fs.readFileSync(path.join(APP, "server", "index.js"), "utf8");
const SETTINGS = fs.readFileSync(path.join(APP, "src", "components", "views", "SettingsView.jsx"), "utf8");
const { CAPABILITY_OPTIONS, CAPABILITY_PAGE } = await import(
  new URL("../src/lib/constants.js", import.meta.url).href
);

const results = [];
const check = (name, want, got, note = "") => {
  results.push({ name, want, got, ok: JSON.stringify(want) === JSON.stringify(got), note });
};

// ── the server's vocabulary, extracted from source ──────────────────────────────────────────────
const listAfter = (decl) => {
  const i = SERVER.indexOf(decl);
  if (i === -1) return null;
  const line = SERVER.slice(i, SERVER.indexOf("\n", i));
  return (line.match(/"[a-zA-Z]+"/g) || []).map((s) => s.slice(1, -1));
};
const ALL_ACTIONS = listAfter("const ALL_ACTIONS = [");
const GRANTABLE = listAfter("const GRANTABLE_CAPABILITIES = [");

// Every capability name the server passes to a check, as a LITERAL. Dynamic call sites (which iterate a
// role's action list) are not enumerable this way and are excluded from the "is it read" direction on
// purpose: a capability that is only ever reached by iterating whatever happens to be stored is not
// evidence that anything READS it.
const guardNames = [...new Set(
  [...SERVER.matchAll(/(?:accountCan|hasCapability)\([^,]+,\s*"([a-zA-Z]+)"/g)].map((m) => m[1])
)].sort();

// ── R-1 (reported, not acted on): completeOwnTask stays, and its asymmetry is UID 1522 ──────────
check("completeOwnTask still in ALL_ACTIONS (held this round, by operator decision)",
  true, (ALL_ACTIONS || []).includes("completeOwnTask"));
check("completeOwnTask is STILL not a server-side guard name (the asymmetry UID 1522 records)",
  false, guardNames.includes("completeOwnTask"));

// ── R-4 — manageIntegrations exists and is admin-only ───────────────────────────────────────────
check("manageIntegrations in ALL_ACTIONS", true, (ALL_ACTIONS || []).includes("manageIntegrations"));
check("manageIntegrations offered in the Settings UI",
  true, CAPABILITY_OPTIONS.some((c) => c.action === "manageIntegrations"));
check("manageIntegrations has a section in CAPABILITY_PAGE",
  true, Object.prototype.hasOwnProperty.call(CAPABILITY_PAGE, "manageIntegrations"));
// Admin-only: it must not be handed to any DEFAULT_ROLES entry that lists its actions explicitly.
// admin and ceo take [...ALL_ACTIONS] wholesale, which is what "admin-only" means here.
const explicitRoleLines = SERVER.split("\n").filter((l) => /^\s*\{ key: "/.test(l) && /actions: \[/.test(l));
const rolesWithIntegrations = explicitRoleLines
  .filter((l) => l.includes('"manageIntegrations"'))
  .map((l) => (l.match(/key: "([a-z_]+)"/) || [])[1]);
check("no non-all-access role is given manageIntegrations by default", [], rolesWithIntegrations);

// ── R-4 — PUT /email-config moves off manageRoles ───────────────────────────────────────────────
const emailCfgLine = SERVER.split("\n").find((l) => l.includes("change the firm's email configuration"));
check("PUT /email-config names manageIntegrations", true, /"manageIntegrations"/.test(emailCfgLine || ""));
check("PUT /email-config no longer names manageRoles", false, /"manageRoles"/.test(emailCfgLine || ""));

// ── R-22b — the three firm-wide job routes move onto runFirmWideJobs ────────────────────────────
// The function's ACTUAL extent, not a fixed character count. A 260-char window was the first version,
// and adding three comment lines pushed the guard past it — the check then reported "does not name
// manageIntegrations" about code that does. A width is a model of how long the function is; the closing
// brace is the function saying so itself.
//
// The GUARD LINE, not the whole function: the comment above the guard names both superseded
// capabilities on purpose (it explains why each was wrong), so a body-wide "no longer names X" would
// fail on prose. The assertion anchors on the executable accountCan(...) call.
const scanStart = SERVER.indexOf("function rejectScanTrigger");
const scanEnd = SERVER.indexOf("\n}", scanStart);
const scanFn = scanStart === -1 || scanEnd === -1 ? "" : SERVER.slice(scanStart, scanEnd);
const scanGuards = scanFn.split("\n").filter((l) => /accountCan\(/.test(l));
check("rejectScanTrigger has exactly one accountCan guard", 1, scanGuards.length);
check("rejectScanTrigger names runFirmWideJobs", true, /accountCan\(req\.account, "runFirmWideJobs"\)/.test(scanGuards.join("\n")));
check("rejectScanTrigger no longer gates on manageIntegrations", false, /accountCan\(req\.account, "manageIntegrations"\)/.test(scanGuards.join("\n")));
check("rejectScanTrigger no longer gates on createEngagement", false, /accountCan\(req\.account, "createEngagement"\)/.test(scanGuards.join("\n")));

// THE COUNT IS PART OF THE PREDICATE. A capability move is written per-route and applied per-helper:
// this one helper is the guard for THREE routes, and moving it moved all three. Asserting the count in
// the same expression is what stops "I changed the guard I was looking at" from reading as complete.
const scanCallers = (SERVER.match(/if \(rejectScanTrigger\(req, res\)\) return;/g) || []).length;
check("rejectScanTrigger gates exactly 3 routes (count asserted with the predicate)", 3, scanCallers);

// ── R-22b — manageIntegrations keeps PUT /email-config ALONE ────────────────────────────────────
const integrationGuards = (SERVER.match(/accountCan\(req\.account, "manageIntegrations"\)/g) || []).length;
check("manageIntegrations is named by exactly one guard", 1, integrationGuards);

// ── R-22b — the holder set for the three routes is the BASE one (who held createEngagement) ─────
//
// R-25 / UID 1548 — WHAT THESE THREE ROWS DO AND DO NOT PROVE, CORRECTED.
// They read DEFAULT_ROLES source lines. DEFAULT_ROLES is the SEED: it is copied only into a store that
// does not yet exist. Every deployed roles.json already exists, so these rows describe a population the
// running system is not in, and the server comment that once called the holder sets identical "by
// construction" was drawing a runtime guarantee from a seed. They are kept — the seed is worth pinning,
// and a narrowing here would still be a real regression — but they are LABELLED as the seed, and the
// live-store property is asserted separately below.
const roleLine = (key) => SERVER.split("\n").find((l) => new RegExp(`^\\s*\\{ key: "${key}"`).test(l)) || "";
const DEFAULT_ROLE_KEYS = [...SERVER.matchAll(/^\s*\{ key: "([a-z_]+)"/gm)].map((m) => m[1]);
const holdersOf = (cap) => DEFAULT_ROLE_KEYS
  .filter((k) => k === "admin" || k === "ceo" ? (ALL_ACTIONS || []).includes(cap) : roleLine(k).includes(`"${cap}"`))
  .sort();
check("runFirmWideJobs is in ALL_ACTIONS", true, (ALL_ACTIONS || []).includes("runFirmWideJobs"));
check("SEED ONLY — in DEFAULT_ROLES, runFirmWideJobs holders == createEngagement holders",
  holdersOf("createEngagement"), holdersOf("runFirmWideJobs"));
check("SEED ONLY — DEFAULT_ROLES holders are exactly the five named in the round",
  ["admin", "ceo", "coo", "hr_head", "manager"], holdersOf("runFirmWideJobs"));

// ── the LIVE STORE, which is the population that matters ────────────────────────────────────────
//
// A tracked roles.json on disk is a PRE-MIGRATION store: it carries createEngagement and not
// runFirmWideJobs, because the fill migration runs at BOOT, not at checkout. So the equality is not a
// property of the file — it is a property of the store AFTER the server has started. A static harness
// cannot establish that, and pretending otherwise is the confusion this round exists to remove:
//   · the booted proof over a real pre-existing store lives in docs/r25-role-integrity-matrix.mjs
//     (and the operator-edited case in docs/r22b-drift-repair-matrix.mjs);
//   · what this file asserts is that the RUNTIME check exists and is wired on BOTH boot paths, since
//     that check — not any construction — is what holds the property for stores nobody has seen.
const trackedStorePath = path.join(APP, "server", "data", "roles.json");
if (fs.existsSync(trackedStorePath)) {
  const store = JSON.parse(fs.readFileSync(trackedStorePath, "utf8"));
  const liveHolders = (cap) => store.filter((r) => (r.actions || []).includes(cap)).map((r) => r.key).sort();
  check("the tracked store is PRE-migration (createEngagement present, runFirmWideJobs absent) — so it is NOT evidence of the equality",
    true, liveHolders("createEngagement").length > 0 && liveHolders("runFirmWideJobs").length === 0,
    `createEngagement=[${liveHolders("createEngagement").join(",")}] runFirmWideJobs=[${liveHolders("runFirmWideJobs").join(",")}]`);
}
check("the runtime integrity check exists and reads the store FROM DISK",
  true, /function roleStoreIntegrityFindings/.test(SERVER) && /function readRoleStoreFromDisk/.test(SERVER));
check("it inspects EVERY position for the runFirmWideJobs/createEngagement incoherence, custom included",
  true, /runFirmWideJobs.*createEngagement|createEngagement.*runFirmWideJobs/s.test(
    (SERVER.match(/function roleStoreIntegrityFindings[\s\S]*?\n\}/) || [""])[0]));
check("it is wired on BOTH boot paths — the nothing-to-repair path AND post-write", 2,
  (SERVER.match(/reportRoleStoreIntegrity\(/g) || []).length - 1);   // -1 for the definition itself

// ── R-5 — PATCH /tasks/:id stage move: manageRoles -> assignEmployees ───────────────────────────
const stageLine = SERVER.split("\n").findIndex((l) => l.includes("permission to move a task between stages"));
const stageGuard = stageLine > 0 ? SERVER.split("\n").slice(stageLine - 2, stageLine).join("\n") : "";
check("the stage-move guard names assignEmployees", true, /accountCan\(req\.account, "assignEmployees"\)/.test(stageGuard));
check("the stage-move guard no longer names manageRoles", false, /accountCan\(req\.account, "manageRoles"\)/.test(stageGuard));

// ── R-5 — the four /services matchers: addLead -> createEngagement ──────────────────────────────
// `check:` is required, not just the path: a fifth line matches the same path in the read-allowance
// table (no method, no check). Counting that one as a capability matcher was this harness's own first
// error, caught by the base run wanting 4 and getting 5.
const serviceMatchers = SERVER.split("\n")
  .filter((l) => /re: \/\^\\\/integrations\\\/odoo\\\/services/.test(l) && l.includes("check:"));
check("four /services matchers found", 4, serviceMatchers.length);
check("every /services matcher names createEngagement",
  true, serviceMatchers.length === 4 && serviceMatchers.every((l) => l.includes('"createEngagement"')));
check("no /services matcher still names addLead",
  false, serviceMatchers.some((l) => l.includes('"addLead"')));

// ── R-3 — the two placeholders are marked inert by a PROPERTY, not a hard-coded pair ────────────
const planned = CAPABILITY_OPTIONS.filter((c) => c.planned).map((c) => c.action).sort();
check("customizeKpis and useEmailActions carry the planned flag",
  ["customizeKpis", "useEmailActions"], planned);
// `.every()` on an empty array is true, so at base this passed while there was nothing to check —
// a vacuous green in the round whose whole subject is switches that do nothing. The count is asserted
// in the same expression so the check cannot pass on an empty list.
check("every planned capability carries a reason string (non-vacuous: count asserted too)",
  true, CAPABILITY_OPTIONS.filter((c) => c.planned).length === 2
    && CAPABILITY_OPTIONS.filter((c) => c.planned).every((c) => typeof c.planned === "string" && c.planned.length > 8));
// The mechanism must be a property the renderer reads, not two names written into the JSX. If either
// name appears in SettingsView, it is a list wearing a flag's clothes.
check("SettingsView does not name the placeholders individually",
  false, /customizeKpis|useEmailActions/.test(SETTINGS));
check("SettingsView reads the planned property", true, /\.planned/.test(SETTINGS));

// ── THE ROUND'S PROPERTY — both directions ─────────────────────────────────────────────────────
// Direction 1: every capability offered in the UI is read by at least one server-side guard,
// EXCEPT those explicitly marked planned. A planned capability is unread BY DECLARATION.
const offered = CAPABILITY_OPTIONS.map((c) => c.action);
const unreadNotPlanned = offered
  .filter((a) => !guardNames.includes(a))
  .filter((a) => !CAPABILITY_OPTIONS.find((c) => c.action === a)?.planned)
  // completeOwnTask is held this round by operator decision and is recorded as UID 1522, not silently
  // excused: it is named here so removing this line is what closes the ticket.
  .filter((a) => a !== "completeOwnTask");
check("every offered capability is read by a guard (planned + UID 1522 excepted)", [], unreadNotPlanned);

// Direction 2: every capability a guard names exists in the vocabulary.
const vocabulary = new Set([...(ALL_ACTIONS || []), ...(GRANTABLE || []), ...offered]);
const guardsNamingNothing = guardNames.filter((g) => !vocabulary.has(g));
check("every guard names a capability that exists", [], guardsNamingNothing);

// Direction 3 (R-22b) — every DECLARED name is either offered or guarded.
//
// ADDED BECAUSE THE FIRST TWO DIRECTIONS HAVE A SHARED BLIND SPOT, AND IT WAS MEASURED, NOT ARGUED.
// Direction 1 iterates `offered`, so a name absent from CAPABILITY_OPTIONS is never a candidate.
// Direction 2 iterates `guardNames`, so a name in no guard is never a candidate. `ALL_ACTIONS` enters
// only as a permissive membership Set on the line above — it is never itself the subject of a check.
// A name added to ALL_ACTIONS and to DEFAULT_ROLES but offered nowhere and read by nothing therefore
// satisfies BOTH directions at once: this suite was run in exactly that half-finished state during
// R-22b and reported all-green. "0 unread, 0 undeclared" was true and still missed a live capability
// granted to two positions that did nothing.
//
// This is the direction that catches a vocabulary entry with no consumer — the failure the whole round
// is about, since the seven dead names in roles.json are precisely that shape.
const declared = [...(ALL_ACTIONS || [])];
const declaredWithNoConsumer = declared
  .filter((a) => !guardNames.includes(a))
  .filter((a) => !offered.includes(a));
check("every declared capability is offered or guarded (no consumer-less vocabulary entry)",
  [], declaredWithNoConsumer);
// Non-vacuous: the count is asserted in the same expression, so an empty/failed ALL_ACTIONS parse
// cannot pass this as "nothing to check" — the failure mode this file's own R-3 row exists to prevent.
check("...and the declared list was actually read (count asserted with the predicate)",
  true, declared.length >= 10);

// ── R-2 — the seven are absent from the REPO ────────────────────────────────────────────────────
// HONEST STATUS: this passes at the base commit too. The seven never existed in the repo — they exist
// only in the live roles.json, which is why R-2 became a boot migration. This is a REGRESSION GUARD,
// not a demonstration that the round removed something.
const SEVEN = ["approveHrTicket", "createTicket", "updateActionTicket", "syncTicketToOdoo",
  "seeFinancials", "seeInternalNotes", "uploadDocument"];
const strayInRepo = SEVEN.filter((n) => SERVER.includes(`"${n}"`) || offered.includes(n));
check("the seven are absent from repo source (REGRESSION GUARD — also true at base)", [], strayInRepo);

// ── report ─────────────────────────────────────────────────────────────────────────────────────
let pass = 0;
for (const r of results) {
  if (r.ok) pass++;
  console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${r.name.padEnd(66)} want=${JSON.stringify(r.want)} got=${JSON.stringify(r.got)}`);
}
console.log(`\n${pass}/${results.length} passed`);
console.log("  server/index.js is read as TEXT (it cannot be imported); constants.js is IMPORTED.");
console.log("  Every server anchor asserts the new form present AND the old form gone, so a non-matching");
console.log("  anchor cannot read as a successful change.");
process.exit(pass === results.length ? 0 : 1);
