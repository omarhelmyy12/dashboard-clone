// R-9c §4 — proof that the de-identified fixture still DISCRIMINATES.
//
// ── WHY THE SUITE'S OWN BASE MODE IS NOT THIS PROOF ───────────────────────────────────────────────
//
// `email-visibility-matrix.mjs` reports 0/20 at base. That looks like strong non-vacuity and is not:
// at base `src/lib/emailVisibility.js` does not exist, so every row fails from a MISSING FILE. A fixture
// whose values had lost the containment property — synthetic strings that no longer demonstrate anything —
// would fail identically and read as armed. "0/20 at base" is evidence about module resolution, not
// about the fixture.
//
// So this file transcribes the PRE-FIX PREDICATE from `origin/main:src/App.jsx` (the two inline filters
// R-1 replaced) and runs the SAME fixture rows through both predicates. A row that returns the same
// answer under both proves nothing about the fix; a row whose answer CHANGES is a row the fixture
// actually tests.
//
// Expected: 3 discriminating rows. Both UNDER-match rows behave identically before and after BY DESIGN —
// they are regression guards for a deliberate non-fix (the name/project branches still use `includes`),
// so their agreeing across predicates is the correct result, not a weakness.
//
// Run: node docs/email-visibility-nonvacuity.mjs
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const { emailMatchesUser } = await import(pathToFileURL(path.join(ROOT, "src/lib/emailVisibility.js")).href);

// ── the PRE-FIX predicate, transcribed from origin/main:src/App.jsx:1628-1632 ─────────────────────
// Verbatim in behaviour: one concatenated blob, `includes` for all three branches.
function preFix(email, user, projectNames = []) {
  const userName = String(user?.name || "").toLowerCase();
  const login = String(user?.login || "").toLowerCase();
  const e = email || {};
  const text = `${e.assignedTo || ""} ${e.email || ""} ${e.senderEmail || ""} ${e.sender || ""} ${e.clientName || ""} ${e.client || ""} ${e.linkedProject || ""}`.toLowerCase();
  return text.includes(userName) || (login && text.includes(login)) ||
    [...(projectNames || [])].some((n) => text.includes(String(n).toLowerCase()));
}

// ── the fixture values, identical to the suite's ──────────────────────────────────────────────────
const ADMIN = { name: "Acme Administrator", login: "acme@example.test" };
const PEER  = { name: "Rowan Acme", login: "rowan.acme@example.test" };
const SHORT = { name: "Sam Short", login: "h.short@example.test" };

const mailToPeer  = { sender: "Rowan Acme", senderEmail: "rowan.acme@example.test", email: "rowan.acme@example.test", clientName: "Internal", subject: "x" };
const mailToAdmin = { sender: "Acme Administrator", senderEmail: "acme@example.test", email: "acme@example.test", clientName: "Internal", subject: "x" };
const mailShort   = { sender: "Client", senderEmail: "h.short@example.test", email: "h.short@example.test", clientName: "Orion" };
const mailLong    = { sender: "Client", senderEmail: "sam.short@example.test", email: "sam.short@example.test", clientName: "Orion" };

const ROWS = [
  ["OVER  admin vs peer's mail",        mailToPeer,  ADMIN, []],
  ["OVER  peer sees own",               mailToPeer,  PEER,  []],
  ["OVER  admin sees own",              mailToAdmin, ADMIN, []],
  ["UNDER short-login sees own",        mailShort,   SHORT, []],
  ["UNDER short-login vs long address", mailLong,    SHORT, []],
  ["NAME  assignedTo match",            { assignedTo: "Sam Short, Other Person", email: "x@y.test" }, SHORT, []],
  ["NAME  unrelated name",              { assignedTo: "Other Person", email: "x@y.test" }, SHORT, []],
  ["PROJ  linked project",              { linkedProject: "Audit au-2026-001", email: "x@y.test" }, SHORT, ["audit au-2026-001"]],
  ["PROJ  unlisted project",            { linkedProject: "Audit au-2026-009", email: "x@y.test" }, SHORT, ["audit au-2026-001"]],
  ["case-insensitive address",          { email: "H.Short@Example.test" }, SHORT, []],
  ["whitespace tolerated",              { email: "  h.short@example.test " }, SHORT, []],
  ["empty login matches nothing",       { email: "someone@else.test", sender: "X" }, { name: "", login: "" }, []],
  ["senderEmail alone",                 { senderEmail: "h.short@example.test" }, SHORT, []],
  ["address in a NAME field",           { clientName: "h.short@example.test" }, SHORT, []],
];

console.log("=== A. every fixture row, under BOTH predicates ===");
let discriminating = 0;
for (const [label, email, user, projects] of ROWS) {
  const before = preFix(email, user, projects);
  const after = emailMatchesUser(email, user, projects);
  const d = before !== after;
  if (d) discriminating++;
  console.log(`  ${d ? "DISCRIMINATES" : "  same       "}  ${label.padEnd(34)} pre=${String(before).padEnd(5)} post=${String(after)}`);
}
console.log("");
console.log(`  discriminating rows: ${discriminating}  (expected 3)`);

// ── B. the four containment relations, asserted on the LITERAL fixture values ─────────────────────
// Not on values re-derived from each other — the earlier attempt sliced an address to the login's length
// and tested login.includes(login), which is true for any two strings and proves nothing.
console.log("");
console.log("=== B. containment relations on the literal values ===");
const rel = [
  ["over-match ARMED:   admin login is a suffix of peer address",
    "rowan.acme@example.test".includes("acme@example.test"), true],
  ["under-match KEPT:   short login NOT inside long address",
    "sam.short@example.test".includes("h.short@example.test"), false],
  ["reflexive:          short login inside itself",
    "h.short@example.test".includes("h.short@example.test"), true],
  ["CONTROL (must FAIL if the check is real): unrelated address contains the admin login",
    "someone@else.test".includes("acme@example.test"), false],
];
let relOk = 0;
for (const [label, got, want] of rel) {
  const ok = got === want;
  if (ok) relOk++;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label.padEnd(72)} got=${got} want=${want}`);
}

// ── C. the tautology guard ────────────────────────────────────────────────────────────────────────
// If the control above could not fail, B would be decoration. Prove the relation is falsifiable by
// showing the same operator returns BOTH answers on this data.
console.log("");
console.log("=== C. tautology guard — the relation returns both answers on this data ===");
const answers = new Set(rel.map(([, got]) => got));
console.log(`  distinct results across the four relations: ${[...answers].join(", ")}`);
const falsifiable = answers.size === 2;
console.log(`  ${falsifiable ? "PASS" : "FAIL"}  the containment test is falsifiable, not a tautology`);

const ok = discriminating === 3 && relOk === rel.length && falsifiable;
console.log("");
console.log(ok ? "NON-VACUITY PROVEN" : "NON-VACUITY NOT ESTABLISHED");
process.exit(ok ? 0 : 1);
