// R-30 / UID 1450 — PHASE 1b: the capability-vocabulary property, stated as a PARTITION.
//
// WHY NOT MORE LOOPS. The property has been checked by directional loops. Two covered the intersection
// and both differences and missed the region outside both; a third was added and still missed further
// regions, each mutation-proved, each passing the suite with a live capability planted in it. Every fix
// added the region someone had just thought of. A set of loops is a list of the regions someone thought
// of; a partition is exhaustive by construction.
//
// THE CONSTRUCTION. A capability occupies a point in a 5-dimensional boolean space:
//
//   D  declared  — in the server's vocabulary (ALL_ACTIONS u GRANTABLE_CAPABILITIES)
//   O  offered   — in CAPABILITY_OPTIONS, the Settings position editor
//   R  read      — named as a string literal by at least one accountCan/hasCapability call
//   H  held      — carried by at least one position in the role STORE under test
//   P  planned   — carries `planned:` in CAPABILITY_OPTIONS, declaring itself not-built-yet
//
// 2^5 = 32 regions, every name in exactly one, no region reachable only by someone remembering it.
// 23 of the 32 are reachable; the other 9 are refused by a STATED INVARIANT rather than by a list,
// and the refusal is computed here rather than asserted in a comment.
//
// ── R-34: WHY P IS AN AXIS AND NOT A FOOTNOTE ────────────────────────────────────────────────────
// It was a footnote, and that is exactly how it went ungraded. `planned` DECIDES THE VERDICT — it is
// the right-hand arm of the R conjunct — but the mutation loop below planted its phantom into
// declared/offered/read/held and NEVER into plannedSet. So all 16 rows were graded with planned=false,
// and the 8 regions where planned=true were never graded at all.
//
// Among those 8 is the region where the live split actually occurs. `customizeKpis` and
// `useEmailActions` carry `planned:` and `completeOwnTask` does not; all three sit on the same
// D,O,-,H cell; and the verdict splits on `planned` alone — one cell, two verdicts, in a slice the
// harness could not reach. A dimension that decides the answer is an axis, not a parameter.
//
// HEALTH IS ONE PREDICATE, NOT THIRTY-TWO MARKED ROWS — otherwise the partition's classification is
// the very list it replaces. The rule is stated ONCE, as executable code (`SPEC` below), and the
// predicate is asserted to agree with it on every reachable region:
//
//   healthy  <=>  D  and  O  and  (R or P)
//
// ── R-34: AND THAT IS WHY THE RULE IS CODE ───────────────────────────────────────────────────────
// This line used to read `D and (O or grantable) and (R or planned)`, describing a `grantable` arm
// that was removed from the predicate below (see :139-144) and never removed from the sentence. A
// later round read the sentence, concluded the predicate had six inputs, and designed against a rule
// the code had not implemented for some time. A prose rule drifts silently; an executable one fails a
// row. So SPEC is the rule, this comment is its transcription, and the "stated rule IS the implemented
// rule" check makes a drift break the suite instead of misleading the next reader.
//
// with each failing conjunct naming its own consequence:
//   !D         -> sanitizeRolePayload filters saves to ASSIGNABLE_ACTIONS, so a position save
//                 DROPS it, and admin/ceo never receive it from [...ALL_ACTIONS]
//   !O         -> no control exists to grant or revoke it — UNLESS it is grantable, in which case
//                 that sentence is false and the harness STOPS rather than print it (see below)
//   !R and !P  -> nothing consults it; the switch does nothing
//
// GRANTABLE IS A PINNED ARM, NOT A SIXTH AXIS — and the pin is a fact about DATA, not about structure.
// Every name in GRANTABLE_CAPABILITIES happens also to be in CAPABILITY_OPTIONS (`resetPassword` is),
// so the !O reason is true for every name the predicate actually meets. If that ever stops being true
// the reason becomes a WRONG ANSWER: grantables are granted through the per-member control, so "no
// control exists to grant or revoke it" would be false. A harness that prints a false reason is worse
// than one that stops, so health() THROWS on that combination and the run exits non-zero. The stop is
// mutation-tested below — an unexercised guard is not a guard, which is the same reasoning that
// removed the `grantable` arm from the predicate in the first place.
//
// H IS IN THE REGION BUT NOT IN THE RULE. Whether a position currently holds a capability is an
// operator's decision, not a property of the vocabulary — R-22b's holder set is restored-to-base
// precisely because that call is the operator's. H is the SEVERITY axis instead: a defect positions
// actually hold is live, the same defect held by nobody is latent. P is the opposite kind of fact: it
// is a declaration made in the vocabulary itself, so it decides the verdict.
//
// WHICH STORE (R-34 decision 3). The default below is `server/data/roles.json`, and that file is
// PRE-NORMALISER: admin holds 9 of the 12 names in ALL_ACTIONS, because the UID 1528 / UID 1537
// normalisers only run at BOOT. It therefore describes a state the running system never has, and the
// H axis measured from it is a measurement of the wrong population. The store R-34's regions were
// measured from is `docs/fixtures/r34-booted-roles.json` — the same file after one boot — and the
// choice moves three capabilities (manageClientContacts, manageIntegrations, runFirmWideJobs) from
// region DOR-- to DORH-. It changes no VERDICT here, but the H axis is severity, so a store that
// under-reports holders under-reports how live a defect is. To regenerate the fixture:
//
//   cp server/data/roles.json <scratch>/roles.json
//   DATA_DIR=<scratch> SESSION_DIR=<scratch-sessions> API_PORT=<free> ODOO_URL=http://127.0.0.1:9 \
//     node server/index.js      # wait for the UID 1537 "repaired ... full-access role(s)" line, then stop
//
// Pin ODOO_URL and SESSION_DIR: neither configured Odoo host is a sandbox, and the session store
// defaults to a path shared with the operator's own dev server.
//
// Run: node docs/r30-vocabulary-partition.mjs
//      R30_ROLE_STORE=docs/fixtures/r34-booted-roles.json node docs/r30-vocabulary-partition.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let pass = 0, fail = 0;

// R-34 decision 2. The stop health() raises has to LAND as a stop: registered before anything else so
// there is no window in which the throw escapes as a bare stack trace, and it exits NON-ZERO so a
// caller that reads only the exit code cannot mistake it for a pass. It reports "could not describe
// this vocabulary", which is a different outcome from both clean and defective.
process.on("uncaughtException", (err) => {
  if (err?.name === "GrantableNotOffered") {
    console.error(`\nSTOP — ${err.message}`);
    console.error("  A grantable capability is granted through the per-member control in Org & Teams, so the");
    console.error("  predicate's `NOT OFFERED — no control exists to grant or revoke it` would be FALSE of it.");
    console.error("  This harness stops rather than print a wrong reason. Restore the name to CAPABILITY_OPTIONS,");
    console.error("  or give the predicate a described case for grantable-and-unoffered before running again.");
    process.exit(1);
  }
  console.error(err);
  process.exit(1);
});
function check(label, want, got) {
  const ok = JSON.stringify(want) === JSON.stringify(got);
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) console.log(`      want ${JSON.stringify(want)}\n      got  ${JSON.stringify(got)}`);
}

// ── the four sets, each from its own authority ────────────────────────────────────────────────────
const require = createRequire(path.join(APP, "package.json"));
const parser = require("@babel/parser");
const t = require("@babel/types");
const SERVER_SRC = fs.readFileSync(path.join(APP, "server", "index.js"), "utf8");
const ast = parser.parse(SERVER_SRC, { sourceType: "module" });

function walk(node, cb) {
  if (!node || typeof node.type !== "string") return;
  if (cb(node) === false) return;
  for (const k of t.VISITOR_KEYS[node.type] || []) {
    const v = node[k];
    if (Array.isArray(v)) { for (const c of v) walk(c, cb); } else walk(v, cb);
  }
}

// D — read off the DECLARATIONS by asking the parser for the array literals, not by regexing the text.
// A regex for `const ALL_ACTIONS = [...]` is a second model of a JS array initialiser; the parser is
// already here and it is the same one Node uses.
function arrayOfStrings(name) {
  let out = null;
  walk(ast, (n) => {
    if (n.type === "VariableDeclarator" && n.id?.name === name && n.init?.type === "ArrayExpression") {
      out = n.init.elements.filter((e) => e?.type === "StringLiteral").map((e) => e.value);
    }
    return true;
  });
  return out;
}
// ALL_ACTIONS is no longer a literal in server/index.js — it is DERIVED there as
//   const ALL_ACTIONS = CAPABILITY_KEYS.filter((key) => !CEO_WITHHELD_KEYS.includes(key));
// so asking the parser for an array literal returns nothing (it is a CallExpression). Reproduce the
// server's OWN derivation from the exported source arrays (imported, like CAPABILITY_OPTIONS below), and
// return a fresh MUTABLE copy — the mutation test further down pushes a PHANTOM onto it and restores it.
const { CAPABILITY_KEYS, CEO_WITHHELD_KEYS } = await import(pathToFileURL(path.join(APP, "shared", "company-role-model.mjs")).href);
const ALL_ACTIONS = CAPABILITY_KEYS.filter((key) => !CEO_WITHHELD_KEYS.includes(key));
const GRANTABLE = arrayOfStrings("GRANTABLE_CAPABILITIES");
check("PRECONDITION — ALL_ACTIONS parsed, non-empty (an empty parse would pass every check vacuously)",
  true, Array.isArray(ALL_ACTIONS) && ALL_ACTIONS.length >= 10);
check("PRECONDITION — GRANTABLE_CAPABILITIES parsed, non-empty",
  true, Array.isArray(GRANTABLE) && GRANTABLE.length >= 1);

// R — every capability named as a STRING LITERAL by a real SERVER-SIDE check. The check forms are
// accountCan/hasCapability (capability is the 2nd argument) and capabilityAuthority (the route-gate
// factory, capability is the 1st argument); a route-authority TABLE names the capability a generic
// enforcer then checks, either as `capability: "X"` or as the second entry of a `["/path", "X"]` pair.
// The CRM routes are registered from sibling server modules, so those are scanned too. Dynamic calls that
// iterate a role's stored list are still excluded on purpose: a name reached only by iterating whatever a
// store happens to contain is not evidence that anything reads it — that is how completeOwnTask looked live.
const ATOMIC = new Set(["accountCan", "hasCapability"]);   // capability is arg 1
const readNames = new Set();
let dynamicCallSites = 0;
const collectReads = (root) => walk(root, (n) => {
  if (n.type === "CallExpression") {
    // The check may be a bare call (accountCan(...)) or a method call (ctx.accountCan(...), as the CRM
    // modules write it); both carry the capability in the same argument slot.
    const callee = n.callee;
    const calleeName = callee?.type === "Identifier" ? callee.name
      : (callee?.type === "MemberExpression" && !callee.computed && callee.property?.type === "Identifier") ? callee.property.name : null;
    if (calleeName && ATOMIC.has(calleeName)) {
      const a = n.arguments[1];
      if (a?.type === "StringLiteral") readNames.add(a.value); else dynamicCallSites += 1;
    } else if (calleeName === "capabilityAuthority") {
      const a = n.arguments[0];
      if (a?.type === "StringLiteral") readNames.add(a.value); else dynamicCallSites += 1;
    }
  }
  if (n.type === "ObjectProperty" && !n.computed
      && (n.key?.name === "capability" || n.key?.value === "capability")
      && n.value?.type === "StringLiteral") readNames.add(n.value.value);   // route table { capability: "X" }
  if (n.type === "ArrayExpression" && n.elements.length === 2
      && n.elements[0]?.type === "StringLiteral" && n.elements[0].value.startsWith("/")
      && n.elements[1]?.type === "StringLiteral") readNames.add(n.elements[1].value);   // ["/path", "X"] pair
  return true;
});
collectReads(ast);
for (const mod of ["crm-handover.mjs", "crm-engagements.mjs", "crm-reports.mjs"]) {
  const modPath = path.join(APP, "server", mod);
  if (fs.existsSync(modPath)) collectReads(parser.parse(fs.readFileSync(modPath, "utf8"), { sourceType: "module" }));
}
check("PRECONDITION — literal guard names found (non-vacuity)", true, readNames.size >= 5);

// O — IMPORTED, so the assertions read the real exported array rather than a transcription of it.
const { CAPABILITY_OPTIONS } = await import(pathToFileURL(path.join(APP, "src", "lib", "constants.js")).href);
const offered = CAPABILITY_OPTIONS.map((c) => c.action);
const plannedSet = new Set(CAPABILITY_OPTIONS.filter((c) => c.planned).map((c) => c.action));
check("PRECONDITION — CAPABILITY_OPTIONS imported, non-empty", true, offered.length >= 8);

// H — the role STORE. Which store is a real question, and the answer is printed rather than assumed:
// the code's role defaults and the live role store are different populations, and a store that has not
// been through a boot has not been through the admin/ceo normaliser either.
const STORE_PATH = process.env.R30_ROLE_STORE || path.join(APP, "server", "data", "roles.json");
const storeRoles = JSON.parse(fs.readFileSync(STORE_PATH, "utf8"));
const held = new Set(storeRoles.flatMap((r) => r.actions || []));
const adminActions = (storeRoles.find((r) => r.key === "admin")?.actions || []).slice().sort();
const normalised = JSON.stringify(adminActions) === JSON.stringify([...ALL_ACTIONS].sort());
console.log(`\n  role store under test : ${STORE_PATH}`);
console.log(`  positions             : ${storeRoles.length}`);
console.log(`  distinct names held   : ${held.size}`);
console.log(`  admin == ALL_ACTIONS  : ${normalised ? "yes (post-normaliser)" : "NO (pre-normaliser, or drifted)"}`);

// THE STORE IS A MANDATORY SUBJECT, NOT AN OPTIONAL ONE. This is the structural cause of the five blind
// regions: none of the three shipped directional loops ever iterates the role store, so no amount of
// additional looping over CODE can reach a name that exists only on disk. A harness that silently
// tolerated an unreadable or empty store would reproduce exactly that blindness while reporting green,
// so the store's own numbers are asserted before anything is derived from them.
check("PRECONDITION — the role STORE was read and holds positions (an unreadable store must not pass as clean)",
  true, Array.isArray(storeRoles) && storeRoles.length > 0);
check("PRECONDITION — the store's action lists were parsed, so the `held` axis is a measurement",
  true, held.size > 0);

// ── the universe: every name that appears in ANY of the four sets ─────────────────────────────────
// The server's true vocabulary is CAPABILITY_KEYS = ALL_ACTIONS ∪ CEO_WITHHELD_KEYS (the ceo/admin seed
// plus the names withheld from the ceo but still held by admin via its template), and GRANTABLE ⊂
// CEO_WITHHELD. "declared" = what survives a position save (sanitizeRolePayload → ASSIGNABLE_ACTIONS =
// CAPABILITY_KEYS), so it must include the withheld names — otherwise crmHandover/crmAssignPm read as
// undeclared though admin legitimately holds and the CRM routes check them.
const universe = [...new Set([...(ALL_ACTIONS || []), ...(GRANTABLE || []), ...CEO_WITHHELD_KEYS, ...offered, ...readNames, ...held])].sort();

// ── the region of a name, and the ONE health predicate ────────────────────────────────────────────
const regionOf = (n, sets) => ({
  D: sets.declared.has(n), O: sets.offered.has(n), R: sets.read.has(n), H: sets.held.has(n),
  P: sets.planned.has(n),
});
const regionKey = (r) => `${r.D ? "D" : "-"}${r.O ? "O" : "-"}${r.R ? "R" : "-"}${r.H ? "H" : "-"}${r.P ? "P" : "-"}`;

// THE RULE, STATED ONCE, EXECUTABLE. Everything downstream compares against this rather than against
// a sentence. See the R-34 note in the header: the sentence at :21 drifted from health() and a whole
// round was designed against the drift. SPEC takes the region bits alone — no sets, no names — so it
// cannot accidentally re-derive itself from the same expression health() uses.
const SPEC = (r) => Boolean(r.D && r.O && (r.R || r.P));
const SPEC_TEXT = "healthy <=> D and O and (R or P)";

// Decision 2 (R-34): a grantable name that is NOT offered makes the !O reason factually wrong, and
// this harness must never print a wrong reason. Thrown, not returned, so it cannot be read as a
// verdict; caught at the top level, where it fails the run rather than skipping a row.
class GrantableNotOffered extends Error {
  constructor(name) {
    super(`a grantable capability is not offered — the predicate cannot describe it: ${name}`);
    this.name = "GrantableNotOffered";
    this.capability = name;
  }
}

// NO EXEMPTION FOR GRANTABLE_CAPABILITIES, and that is a decision rather than an oversight. The first
// draft carried `if (!r.O && !grantable)`, reasoning that an off-by-default capability is granted through
// the per-member control rather than the position editor. Measured: `resetPassword` IS in
// CAPABILITY_OPTIONS, so the branch never fired — an unexercised permissive branch in a check whose
// whole purpose is to stop unexercised permissive states. It is removed, and the fact that made it
// unnecessary is asserted below instead of assumed.
function health(n, sets) {
  const r = regionOf(n, sets);
  const reasons = [];
  if (!r.D) reasons.push("NOT DECLARED — a position save drops it (sanitizeRolePayload filters to ASSIGNABLE_ACTIONS) and admin/ceo never receive it");
  if (!r.O) {
    // R-34 decision 2. NOT a permissive branch — the opposite. The removed `grantable` arm made this
    // case pass silently; this makes it STOP. A grantable capability IS grantable, via the per-member
    // control in Org & Teams, so "no control exists to grant or revoke it" is a false statement about
    // it. The pin asserted at the `no grantable capability needs an OFFERED exemption` row below is
    // what keeps this unreachable on real data; if that row ever fails, this is what stops the run
    // from also emitting a wrong answer on the way past.
    if (sets.grantable.has(n)) throw new GrantableNotOffered(n);
    reasons.push("NOT OFFERED — no control exists to grant or revoke it");
  }
  // "NOT READ" is scoped precisely: no LITERAL server-side capability check names it. A name may still
  // be consulted by the browser, or by a guard that iterates a role's stored list — completeOwnTask is
  // both, which is why the wording says what was measured rather than "nothing consults it".
  if (!r.R && !r.P) reasons.push("NOT READ BY ANY LITERAL SERVER-SIDE CHECK — no accountCan/hasCapability call names it");
  return { region: r, key: regionKey(r), healthy: reasons.length === 0, reasons, live: r.H };
}

const sets = {
  declared: new Set([...(ALL_ACTIONS || []), ...(GRANTABLE || []), ...CEO_WITHHELD_KEYS]),
  offered: new Set(offered), read: readNames, held,
  grantable: new Set(GRANTABLE || []), planned: plannedSet,
};

// ── the real measurement ─────────────────────────────────────────────────────────────────────────
console.log("\n── EVERY CAPABILITY NAME, AND ITS REGION ─────────────────────────────────────────────");
const verdicts = universe.map((n) => ({ name: n, ...health(n, sets) }));
// ── R-34f: LAYOUT IS SHARED, SEMANTICS ARE NOT ─────────────────────────────────────
//
// R-34e moved ONE table out of a render loop and then named the single residual it had thought of. A
// parser sweep (docs/r34f-emission-sweep.mjs) found the same shape at NINE sites. This is one of them,
// and the worst: taking each tag from the NEXT verdict printed
//     ok     DO-H-  completeOwnTask         NOT READ BY ANY LITERAL SERVER-SIDE CHECK
// — clearing the single known live defect while still printing its reason — at 34/34 exit 0 on both
// stores. A derivation, not a substitution.
//
// EVERY LAYOUT HELPER IS PURE INTERPOLATION OF ITS OWN PARAMETERS, and that is a ROW —
// `layout helpers interpolate BARE PARAMETERS ONLY` — rather than a sentence. R-34f stated it as a
// sentence, and stated it wrongly: it claimed a defect in one of these could only misalign a column.
// `${tag}` replaced by the literal `ok    ` printed
//     ok     DO-H-  completeOwnTask         NOT READ BY ANY LITERAL SERVER-SIDE CHECK
// at 39/39 exit 0 — byte-identical to the line this file twice calls the failure it exists to close.
// A shared helper that DROPS a parameter moves both sides together, which is why R-34e's rule needed
// R-34f's correction: a shared FUNCTION over two data sources still diverges, and only a shared
// EXPRESSION is unconditionally equal. A helper that decides nothing is neither. So padding, joining,
// counting and branching all moved OUT to the call sites, where each side computes its own, and what
// remains here cannot reach a verdict at all.
const layVerdict = (tag, key, name, note) => `  ${tag} ${key}  ${name}${note}`;
const layDetail = (name, key, held, reasonBlock) => `      ${name} [${key}] ${held}\n        - ${reasonBlock}`;
const verdictTable = verdicts.map((v) => layVerdict(v.healthy ? "ok    " : (v.live ? "DEFECT" : "defect"), v.key, String(v.name).padEnd(24),
  v.healthy ? (sets.planned.has(v.name) ? "planned" : "") : v.reasons.map((r) => r.split(" — ")[0]).join("; "))).join("\n");
const unhealthy = verdicts.filter((v) => !v.healthy);
const unhealthyDetail = unhealthy.map((v) => layDetail(v.name, v.key, v.live ? "HELD BY A POSITION" : "held by nobody", v.reasons.join("\n        - "))).join("\n");
console.log(verdictTable);
if (unhealthyDetail) console.log(unhealthyDetail);
// The expected side recomputes the MEANING from health() by different expressions — `reasons.length`
// rather than `healthy`, `region.H` rather than `live` — so a mutated tag on the observed side has
// nothing to move the expectation with.
const expectedVerdictTable = universe.map((n) => {
  const h = health(n, sets);
  const tag = h.reasons.length === 0 ? "ok    " : (h.region.H ? "DEFECT" : "defect");
  const note = h.reasons.length === 0 ? (sets.planned.has(n) ? "planned" : "") : h.reasons.map((x) => x.split(" — ")[0]).join("; ");
  return layVerdict(tag, h.key, String(n).padEnd(24), note);
}).join("\n");
const expectedUnhealthyDetail = universe.map((n) => ({ n, h: health(n, sets) })).filter((x) => x.h.reasons.length > 0)
  .map((x) => layDetail(x.n, x.h.key, x.h.region.H ? "HELD BY A POSITION" : "held by nobody", x.h.reasons.join("\n        - "))).join("\n");
check(`the per-name verdict table an operator reads IS the compared one — every tag bound to its own name, and the defect detail with it`,
  { table: expectedVerdictTable, detail: expectedUnhealthyDetail },
  { table: verdictTable, detail: unhealthyDetail });

// The exemption is asserted rather than assumed: with resetPassword offered, the health rule needs no
// carve-out for off-by-default capabilities, so there is no permissive branch to go stale.
check("no grantable capability needs an OFFERED exemption — every one is in CAPABILITY_OPTIONS",
  { grantable: (GRANTABLE || []).length, offered: (GRANTABLE || []).length },
  { grantable: (GRANTABLE || []).length, offered: (GRANTABLE || []).filter((g) => sets.offered.has(g)).length });

// ONE KNOWN OCCUPANT, ASSERTED BY NAME RATHER THAN EXCUSED BY FILTER. The legacy direction-1 loop
// carries `.filter((a) => a !== "completeOwnTask")` — a name written into the checker, which is the
// shape this whole phase replaces. So the partition does NOT exempt it; it reports it, and the expected
// SET is asserted so both directions fail: a NEW defect breaks this row, and so does fixing this one
// without updating it. UID 1527/1522 — the behaviour is ownership-based (actorTaskWriteDenial contains
// zero occurrences of the name) while the browser gates the Complete button on the capability, so the
// two disagree in both directions. Held by operator decision, not by this harness.
const KNOWN = ["completeOwnTask"];   // the one HELD known occupant (its own name — the offenders row keys off held ∩ ACCEPTED)
// ACCEPTED — every capability the partition legitimately reports as not "healthy", asserted BY NAME so a
// NEW anomaly still breaks the run and fixing one of these without updating the list breaks it too:
//   completeOwnTask                       the browser gates its Complete button while the server
//                                         authorises by ownership (UID 1527/1522); held, so also the
//                                         one known store occupant.
//   viewAdministration, viewFinancialCharts, viewUnassignedMetrics
//                                         page/widget capabilities the CLIENT gates via canPerform
//                                         (src/App.jsx, src/lib/permissions.js) with NO server-side
//                                         literal check — the same not-read shape as completeOwnTask,
//                                         but held by nobody.
//   addLead                               retired in new-CRM round 7 and gone from CAPABILITY_KEYS, yet
//                                         still in the seed role store; the boot normaliser strips names
//                                         outside CAPABILITY_KEYS, so it is not a live authority. Root
//                                         fix is to migrate it out of server/data/roles.json — noted,
//                                         not done, under this test-only change.
const ACCEPTED = [...KNOWN, "viewAdministration", "viewFinancialCharts", "viewUnassignedMetrics", "addLead"];
check(`the universe's defect set is EXACTLY the accepted one — ${universe.length} names examined`,
  { examined: universe.length, defects: [...ACCEPTED].sort() },
  { examined: universe.length, defects: unhealthy.map((v) => v.name).sort() });

// ── ITERATING THE LIVE STORE, POSITION BY POSITION ───────────────────────────────────────────────
// The loop no code-side loop can substitute for. `held` alone is a flattened set; walking the positions
// says WHICH position carries a defect-region name, which is the difference between a finding and an
// actionable one. It is also the only direction that can see a name that exists nowhere but on disk.
console.log("\n── THE LIVE STORE, ITERATED PER POSITION ─────────────────────────────────────────────");
const perPosition = storeRoles.map((r) => {
  const names = Array.isArray(r.actions) ? r.actions : [];
  const bad = names.filter((n) => !health(n, sets).healthy);
  const malformed = !Array.isArray(r.actions);
  const tag = malformed ? "MALFORMED" : bad.length ? `DEFECT: ${bad.join(", ")}` : "ok";
  // R-34e — THE OPERATOR'S LINE IS A FIELD OF THE COMPARED ROW, not a second derivation of it.
  return { key: r.key, count: names.length, names, bad, malformed,
    line: `  ${String(r.key).padEnd(18)} ${String(names.length).padStart(2)} name(s)   ${tag}` };
});
// ── R-34e: EMISSION, NOT DERIVATION ─────────────────────────────────────────────
//
// What stood here was a SECOND loop that rebuilt the tag, the count and the padding from `p`, entirely
// downstream of every check. Three probes passed 34/34 exit 0 on BOTH stores at 96957ad: rendering each
// tag from the NEXT position printed `ceo  9 name(s)   ok` while ceo holds completeOwnTask — a false
// clearance of a named position, the exact failure this sequence exists to close; `count + 1` made every
// number wrong; skipping empty positions turned twelve rows into nine.
//
// The row was never dead — the same falsehood introduced in the MODEL fails it alone. The difference was
// only which side of the render boundary it sat on. So the boundary is REMOVED rather than policed: the
// line is built once, inside the compared structure, and the statement below only puts it on the screen.
const observedTable = perPosition.map((p) => p.line).join("\n");
console.log(observedTable);
// ── R-34b: THIS ROW PASSED THE SAME EXPRESSION AS BOTH SIDES ─────────────────────────────────────
//
// It read `{ positions: storeRoles.length, examined: perPosition.length }` on the want side AND the got
// side. The comparator stringifies each, so it was unconditionally true — and its label promised the
// single property it lacked: "a zero-length walk cannot pass".
//
// Measured before the fix, on this store: `slice(0, 2)` dropped 11 of 13 positions with the suite still
// reporting 34 passed, 0 failed. At `slice(0, 0)` the run did go red, but from the OFFENDERS row below
// and only because dropping every position also drops the known occupant — so the coverage was
// accidental, and it would have expired the day `completeOwnTask` was fixed. Proven by simulating that
// fix: with the defect neutralised, the truncated and untruncated failure sets were byte-identical.
//
// The expectation is derived from the STORE and the observation from the WALK, so the two sides
// cannot be the same expression.
//
// ── R-34c: THAT WAS NECESSARY AND NOT SUFFICIENT ─────────────────────────────────────
//
// A sorted key list says the walk saw the right POSITIONS; a global name total says it saw the right
// NUMBER of names. Neither says WHICH position holds WHICH names, and both are invariant under
// permuting holdings across positions. That binding is the only thing this section produces that an
// operator would act on.
//
// Measured on both stores before this fix: giving every position the next one's actions left the
// suite at 34/34, the grader at 15/15 and the sweep at 5/5, while the printed table moved
// completeOwnTask off ceo and onto client. A walk that mis-bound names to positions would have
// printed a false accusation against a named position and passed every check in this file.
//
// So the comparison is PER POSITION on both sides. The brief asked for key -> count; this is
// key -> its own sorted names, which subsumes the count and closes a case the count cannot see: two
// positions holding the same NUMBER of different names. Not hypothetical on this store, which has
// three positions holding exactly one name each and three holding none, so a count map would pass a
// swap within either group. Entries are sorted by key on both sides, so the comparison is about
// content rather than the order the walk happened to emit.
// ── R-34c/R-34d: WHAT THIS ROW COMPARES, AND WHY IT IS SHAPED THIS WAY ──────────────────────────
//
// R-34b made the two sides different EXPRESSIONS. R-34c bound names to their position. R-34d found
// that neither was enough, in three separate ways, and one comparison closes all of them.
//
//   G1  count was compared to NOTHING. Setting count:0 for every position printed "0 name(s)" twelve
//       times at 34/34 exit 0. The parent commit caught this; R-34c lost the detection by comparing
//       names alone.
//
//   G1b a walk that visits a position TWICE was invisible: Object.fromEntries collapsed the duplicate
//       key, so 13 printed rows compared equal to 12 stored positions. The parent's sorted key list
//       carried the duplicate and fired. Also a lost detection — and it had been in an earlier
//       regression battery and was dropped from a later one, which is exactly how it got missed.
//
//   G2  the two operands were THE SAME ARRAY OBJECT. `names` is `r.actions`, not a copy, so
//       `p.names === storeRoles[i].actions` held for 12 of 12 positions — measured from inside the
//       running program, not inferred. An in-place pop or push moved BOTH sides together and stayed
//       silent at 34/34. The previous comment here claimed the two sides "cannot be the same
//       expression": true of the syntax, and false of the data. A syntactic sweep is structurally
//       blind to this, which is why r34-vacuous-row-sweep.mjs reported the row clean.
//
// So: a SORTED ARRAY OF PAIRS, so a duplicated position survives instead of collapsing; carrying
// EVERY value the table prints AND THE EMITTED TEXT ITSELF; with the expected side built from a
// RE-READ of the store file, which makes the sides independent IN DATA rather than only in syntax.
// If the file changes underneath a run the row fails, and that is correct: the table would be
// describing a store that no longer exists.
//
// R-34e — THIS SENTENCE USED TO BE FALSE, and that is why it is worded differently now. It said
// “carrying every value the table prints, so nothing displayed is unchecked” while the table was
// printed by a SECOND loop that rebuilt the tag, the count and the padding from `p`, downstream of
// every check. The values were carried; the RENDERING of them was not. Three probes passed 34/34
// exit 0 on both stores, one of them printing `ceo  9 name(s)   ok` for a position holding
// completeOwnTask. The guarantee is now true because the line is a FIELD of the compared row and
// `table` above is the exact string emitted — not because the wording was softened.
//
// WHAT REMAINS CONSTRUCTIBLE — REWRITTEN IN R-34f FROM A SWEEP, NOT FROM MEMORY.
//
// The R-34e version of this paragraph named ONE residual and called it 'not a derivation'. It was
// written after fixing one site and before looking for others, and it was false: eight further
// model-rendering derivations existed in this file, one of which could print
//     ok     DO-H-  completeOwnTask         NOT READ BY ANY LITERAL SERVER-SIDE CHECK
// — clearing the only known live defect, at 34/34 exit 0. A bound stated before the measurement is how
// this file's original stale-comment premise survived four rounds; this one is now computed.
//
// THE MEASUREMENT: docs/r34f-emission-sweep.mjs parses this file, classifies every console emission,
// and asserts that none is model-rendering — inside an iteration AND derived from that iteration's own
// binding. It carries a positive control, so a clean report is distinguishable from a broken sweep. It
// fails this repository if a new one appears. Read its output rather than trusting this paragraph.
//
// TWO THINGS IT DOES NOT COVER. Both are stated as GAPS, not as bounds — nothing here limits how large
// either could turn out to be, and neither sentence should be read as doing so:
//
//   1. SUBSTITUTION OF AN EMISSION. Nothing checks that a console.log prints the value that was
//      compared. Replacing any of these arguments with another expression passes while showing a false
//      table — measured. Catching it needs the run's own stdout as a subject.
//
//   2. TWO ROWS DEMONSTRATED BY PROBE, NOT CARRIED BY A MUTANT. In docs/r34-vacuous-row-sweep.mjs,
//      `mutants that grade a DIFFERENT subject...` and `every mutant key is CLASSIFIED` were each shown
//      to fail against a deliberate break — once, by hand. Nothing re-runs those breaks. Carrying them
//      needs the grader to take that sweep as a third subject.
//
// R-34g DELETED A THIRD ITEM THAT STOOD HERE. It asserted that a defect in a shared layout helper could
// only misalign a column. That was false — see the `layout helpers interpolate BARE PARAMETERS ONLY`
// row — and it survived an entire round of fixes to the code around it, because the phrase wrapped
// across two comment lines and a line-based grep found only one of its two copies.
const storeOnDisk = JSON.parse(fs.readFileSync(STORE_PATH, "utf8"));
const expectedRows = storeOnDisk.map((r) => {
  const names = Array.isArray(r.actions) ? r.actions : [];
  const flagged = names.filter((n) => !health(n, sets).healthy);
  // R-34e: the expected line is built HERE, from the re-read store, by its own expression.
  //
  // R-34f CORRECTS THE REASON, not the decision. R-34e said a shared formatter 'would be the R-34b
  // defect returning'. That is too strong: a shared FUNCTION applied to two independently-derived data
  // sources still diverges when one source is wrong — only a shared EXPRESSION is unconditionally equal.
  // The tables added in R-34f rely on exactly that, sharing `lay*` for padding while computing every
  // value that carries meaning per side. Here the derivation stays duplicated because the two sides
  // read different sources (the walk, and a re-read of the file) and the shapes genuinely differ.
  const state = Array.isArray(r.actions) ? (flagged.length ? "DEFECT: " + flagged.join(", ") : "ok") : "MALFORMED";
  return [String(r.key), {
    count: names.length,
    names: names.slice().sort(),
    bad: flagged.slice().sort(),
    malformed: !Array.isArray(r.actions),
    line: "  " + String(r.key).padEnd(18) + " " + String(names.length).padStart(2) + " name(s)   " + state,
  }];
});
const observedRows = perPosition.map((p) => [String(p.key), {
  count: p.count, names: p.names.slice().sort(), bad: p.bad.slice().sort(), malformed: p.malformed, line: p.line,
}]);
// Canonicalised to sorted JSON strings: a total order that does not merge equal keys, so two entries
// for one position remain two entries.
const canonRows = (pairs) => pairs.map((x) => JSON.stringify(x)).sort();
// ONE ROW, WIDENED — not a second check policing the renderer. A check per boundary is a cost paid
// forever; carrying the emitted text INSIDE the row that already compares the walk against the store
// pays it once. `table` is the exact string printed, in EMISSION order, so a filtered or reordered
// table fails here too — orderings the sorted `rows` comparison deliberately erases.
check(`every position examined exactly once, with every printed value bound to it AND the emitted table itself compared — the WALK against a RE-READ of the store, so a truncated, duplicated, permuted, reordered, mis-counted, mis-rendered or in-place-mutated walk fails on its own`,
  { rows: canonRows(expectedRows), table: expectedRows.map(([, v]) => v.line).join("\n") },
  { rows: canonRows(observedRows), table: observedTable });
check(`no position holds a name in an unpermitted region, except the accepted held ones`,
  { offenders: ACCEPTED.filter((n) => held.has(n)).sort() },
  { offenders: [...new Set(perPosition.flatMap((p) => p.bad))].sort() });
check(`no position has a MALFORMED actions field (a non-array reads as empty and grants nothing, silently)`,
  { malformed: 0 }, { malformed: perPosition.filter((p) => p.malformed).length });
// Both directions of the population gap, named rather than implied: a declared name no position holds is
// legitimate (an operator may revoke), but a HELD name that is not declared is the UID 1528 shape and the
// region the loops cannot see. Reported as a count so a store that acquires one is visible immediately.
const heldNotDeclared = [...held].filter((n) => !sets.declared.has(n));
// The only held-and-undeclared name is the retired addLead (see ACCEPTED); any OTHER one is the UID 1528
// shape and breaks this row.
check(`no name is held by a position while absent from the server's vocabulary (the UID 1528 shape)`,
  { heldButUndeclared: ACCEPTED.filter((n) => held.has(n) && !sets.declared.has(n)).sort() },
  { heldButUndeclared: heldNotDeclared.sort() });

// ── the 16 regions, enumerated, and MUTATION-TESTED one at a time ─────────────────────────────────
//
// The legacy loops are transcribed here so the comparison can be made at all; the transcription is
// asserted to agree with the shipped suite on the real data below, and the source-level confirmation
// for the regions it reports as blind is in the branch document.
function legacyLoops(sets) {
  const off = [...sets.offered], gn = [...sets.read], decl = [...(ALL_ACTIONS || []), ...(GRANTABLE || []), ...CEO_WITHHELD_KEYS];
  const d1 = off.filter((a) => !gn.includes(a)).filter((a) => !sets.planned.has(a)).filter((a) => !ACCEPTED.includes(a));
  const vocab = new Set([...(ALL_ACTIONS || []), ...(GRANTABLE || []), ...CEO_WITHHELD_KEYS, ...off]);
  const d2 = gn.filter((g) => !vocab.has(g));
  const d3 = decl.filter((a) => !gn.includes(a)).filter((a) => !off.includes(a));
  return [...d1, ...d2, ...d3];
}
check("the transcribed legacy loops agree with the shipped suite on the real tree (both report nothing)",
  { legacyFindings: 0 }, { legacyFindings: legacyLoops(sets).length });

const PHANTOM = "r30PhantomCapability";

// ── REACHABILITY IS COMPUTED, NOT LISTED ─────────────────────────────────────────────────────────
//
// The previous loop called a region "occupiable" with `D || O || R || H` — one expression covering one
// mechanism. With P in the space there are two mechanisms, and a hand-maintained list of which regions
// are impossible is the same "list of regions someone thought of" this file exists to replace. So each
// invariant is stated with the mechanism that enforces it, and a region is reachable IFF planting the
// phantom to its coordinates leaves every invariant intact.
//
// Both are asserted to HOLD ON THE REAL SETS first. An invariant that is false of the real data would
// declare regions unreachable that the real vocabulary already occupies — unreachability proved from a
// false premise is how a region goes ungraded while reading as impossible.
const INVARIANTS = [
  {
    id: "planned-implies-offered",
    why: "plannedSet is a FILTER of the very CAPABILITY_OPTIONS array that `offered` is a MAP of (:103-104), so a planned name is an offered name by construction — there is no way to author one that is not",
    holds: (s) => [...s.planned].every((n) => s.offered.has(n)),
  },
  {
    id: "in-the-universe",
    why: "the universe is the union of D, O, R and H (:131); a name in none of the four is never examined, so it occupies no region at all",
    holds: (s, n) => s.declared.has(n) || s.offered.has(n) || s.read.has(n) || s.held.has(n),
  },
];
// NON-VACUITY: `planned-implies-offered` is trivially true of an empty plannedSet, and an empty one
// would ALSO make the 8 planned regions unreachable for the wrong reason — the exact shape that hid
// them. So the set is asserted non-empty before its invariant is trusted.
check("PRECONDITION — plannedSet is non-empty, so `planned-implies-offered` has teeth (an empty one would prove the planned regions unreachable for the wrong reason)",
  true, sets.planned.size >= 1);
check("PRECONDITION — `planned-implies-offered` holds on the REAL sets (reachability is proved from it)",
  { violations: [] }, { violations: [...sets.planned].filter((n) => !sets.offered.has(n)) });
// Checked over EVERY universe name rather than a convenient one: passing a single name that happens to
// be declared would satisfy this invariant no matter how the universe was built, which is a check that
// cannot fail. This form fails if the universe ever acquires a name from a fifth source.
check("PRECONDITION — `in-the-universe` holds for every name in the universe (so the universe really is D u O u R u H)",
  { outsideAllFourSets: [] },
  { outsideAllFourSets: universe.filter((n) => !INVARIANTS[1].holds(sets, n)) });

function plant(b) {
  return {
    declared: new Set([...sets.declared, ...(b.D ? [PHANTOM] : [])]),
    offered: new Set([...sets.offered, ...(b.O ? [PHANTOM] : [])]),
    read: new Set([...sets.read, ...(b.R ? [PHANTOM] : [])]),
    held: new Set([...sets.held, ...(b.H ? [PHANTOM] : [])]),
    planned: new Set([...sets.planned, ...(b.P ? [PHANTOM] : [])]),
    grantable: sets.grantable,
  };
}

const regions = [];
for (let m = 0; m < 32; m += 1) {
  const b = { D: Boolean(m & 16), O: Boolean(m & 8), R: Boolean(m & 4), H: Boolean(m & 2), P: Boolean(m & 1) };
  const mutated = plant(b);
  const violated = INVARIANTS.filter((inv) => !inv.holds(mutated, PHANTOM));
  const reachable = violated.length === 0;

  // The mutated ALL_ACTIONS the legacy loops read (they read the module-level array, not the set).
  const savedAll = ALL_ACTIONS.slice();
  if (b.D) ALL_ACTIONS.push(PHANTOM);
  const legacyCaught = reachable && legacyLoops(mutated).includes(PHANTOM);
  ALL_ACTIONS.length = 0; ALL_ACTIONS.push(...savedAll);

  // GRADED, NOT MERELY RUN. `spec` is derived from the region's own coordinates via the one stated
  // rule; `h.healthy` is what the shipped predicate answers when a capability is really planted there.
  // Asserting the two agree is what makes each row a test of health() rather than a printout of it.
  const h = reachable ? health(PHANTOM, mutated) : null;
  const spec = SPEC(b);
  regions.push({
    key: regionKey(b), bits: b, reachable,
    blockedBy: violated.map((v) => v.id), blockedWhy: violated.map((v) => v.why),
    healthy: h ? h.healthy : null, spec, agrees: h ? h.healthy === spec : null,
    live: b.H, legacyCaught, partitionCaught: h ? !h.healthy : null, reasons: h ? h.reasons : [],
  });
}

const reachableRegions = regions.filter((r) => r.reachable);
const unreachable = regions.filter((r) => !r.reachable);
const defectRegions = reachableRegions.filter((r) => !r.healthy);
const permittedRegions = reachableRegions.filter((r) => r.healthy);

console.log("\n── ALL 32 REGIONS, EACH REACHABLE ONE MUTATION-TESTED WITH A CAPABILITY PLANTED IN IT ─");
console.log("   region  reachable  verdict    spec  agrees  legacy-loops  partition");
// R-34f: same structural fix as the verdict table — layout shared, semantics computed per side.
const layUnreach = (key, blocked) => `   ${key}   no         unreachable: ${blocked}`;
const layReach = (key, verdict, spec, agrees, cmp, part) => `   ${key}   yes        ${verdict}  ${spec}   ${agrees}   ${cmp}  ${part}`;
const regionTable = regions.map((r) => !r.reachable ? layUnreach(r.key, r.blockedBy.join(", "))
  : layReach(r.key, r.healthy ? "permitted" : (r.live ? "DEFECT   " : "defect   "), r.spec ? "ok " : "bad", r.agrees ? "yes " : "NO  ",
      !r.healthy ? (r.legacyCaught ? "caught      " : "MISSED      ") : "n/a         ",
      !r.healthy ? (r.partitionCaught ? "caught" : "MISSED") : "n/a")).join("\n");
console.log(regionTable);
// Expected side: `reasons.length` for healthy, `bits.H` for live, `blockedBy.length` for reachable —
// different expressions for the same facts. `legacyCaught` is a primary measurement with no second
// derivation, so it is consulted on both sides; a mutation that stops the OBSERVED side consulting it
// still diverges, which is the case that matters.
const expectedRegionTable = regions.map((r) => {
  const reach = r.blockedBy.length === 0;
  if (!reach) return layUnreach(r.key, r.blockedBy.join(", "));
  const ok = r.reasons.length === 0;
  return layReach(r.key, ok ? "permitted" : (r.bits.H ? "DEFECT   " : "defect   "), r.spec ? "ok " : "bad", (ok === r.spec) ? "yes " : "NO  ",
    ok ? "n/a         " : (r.legacyCaught ? "caught      " : "MISSED      "),
    ok ? "n/a" : "caught");
}).join("\n");
check(`the 32-region table an operator reads IS the compared one — verdict, spec, agreement and both coverage columns`,
  expectedRegionTable, regionTable);

// ── the partition properties, asserted ───────────────────────────────────────────────────────────
check(`the 32 regions partition into permitted + defect + unreachable, summing to 32`,
  32, permittedRegions.length + defectRegions.length + unreachable.length);
check(`reachability, computed from the invariants rather than listed — 23 of 32 reachable`,
  { reachable: 23, unreachable: 9 }, { reachable: reachableRegions.length, unreachable: unreachable.length });

// UNREACHABILITY IS PROVED WITH A MECHANISM, AND THE MECHANISM IS ASSERTED PER REGION. A count alone
// would pass if the right number of regions were blocked for the wrong reasons.
console.log(`\n── THE ${unreachable.length} UNREACHABLE REGIONS, EACH WITH THE MECHANISM THAT REFUSES IT ────────────`);
const layInv = (id, count, keys, why) => `   ${id} — ${count} region(s): ${keys}\n        ${why}`;
const invariantTable = INVARIANTS.map((inv) =>
  layInv(inv.id, unreachable.filter((r) => r.blockedBy.includes(inv.id)).length,
    unreachable.filter((r) => r.blockedBy.includes(inv.id)).map((r) => r.key).join(" "), inv.why)).join("\n");
console.log(invariantTable);
// Expected side reaches the same regions from `regions` by its own predicate rather than from the
// pre-filtered `unreachable` array.
const expectedInvariantTable = INVARIANTS.map((inv) =>
  layInv(inv.id, regions.filter((r) => r.blockedBy.length > 0 && r.blockedBy.indexOf(inv.id) >= 0).length,
    regions.filter((r) => r.blockedBy.length > 0 && r.blockedBy.indexOf(inv.id) >= 0).map((r) => r.key).join(" "), inv.why)).join("\n");
check(`the unreachable-by-invariant list an operator reads IS the compared one`,
  expectedInvariantTable, invariantTable);
// THE TWO MECHANISMS OVERLAP ON EXACTLY ONE REGION, and saying so is the point of listing keys rather
// than counts: `----P` is planned-but-not-offered AND absent from all four universe sets, so 8 + 2 is
// 9 unreachable regions, not 10. A pair of count-only rows would have read as consistent either way.
check(`the 8 planned-but-not-offered regions are refused by \`planned-implies-offered\`, by name`,
  { keys: ["----P", "---HP", "--R-P", "--RHP", "D---P", "D--HP", "D-R-P", "D-RHP"] },
  { keys: unreachable.filter((r) => r.blockedBy.includes("planned-implies-offered")).map((r) => r.key).sort() });
check(`the 2 all-absent regions are refused by \`in-the-universe\` — a name enters the universe by being in a set`,
  { keys: ["-----", "----P"].sort() },
  { keys: unreachable.filter((r) => r.blockedBy.includes("in-the-universe")).map((r) => r.key).sort() });
check(`the two mechanisms overlap on exactly \`----P\`, which is why 8 + 2 refuses 9 regions rather than 10`,
  { both: ["----P"], union: 9 },
  { both: unreachable.filter((r) => r.blockedBy.length === 2).map((r) => r.key), union: unreachable.length });

// ── the graded rows ──────────────────────────────────────────────────────────────────────────────
// THE APPLIED-ASSERTION RULE. Not "the loop visited 23 regions" but "the shipped predicate returned
// the stated rule's answer in all 23". A row that merely ran is not a graded row.
check(`the stated rule IS the implemented rule — health() agrees with \`${SPEC_TEXT}\` on all ${reachableRegions.length} reachable regions`,
  { graded: reachableRegions.length, disagreements: [] },
  { graded: reachableRegions.length, disagreements: reachableRegions.filter((r) => !r.agrees).map((r) => r.key) });
// ── R-34b: THIS ROW WAS A TAUTOLOGY ──────────────────────────────────────────────────────────────
//
// `defectRegions` is filtered on `!healthy`, and `partitionCaught` IS `!healthy`. So the miss list read
// `¬healthy ∧ healthy` — empty for every possible input — with the same count on both sides. Measured:
// replacing the predicate with a constant that catches nothing left this row GREEN while its own count
// slid from 17 to 0 in silence. The oracle row above caught that mutant; this row, which exists
// specifically to say the partition does not miss anything, did not.
//
// Both sides now come from different derivations. The expectation is taken from SPEC — the stated rule,
// which is computed from region coordinates and knows nothing about health() — and the observation is
// what health() actually RETURNED. Reasons are the observable rather than the `healthy` boolean, so a
// predicate that flags a region without naming a reason fails here even though the oracle passes.
// Key lists are compared, not counts, so a count cannot slide.
const ruleSaysDefect = reachableRegions.filter((r) => !r.spec).map((r) => r.key).sort();
const predicateGaveReasons = reachableRegions.filter((r) => r.reasons.length > 0).map((r) => r.key).sort();
check(`the partition reports a defect in every region the RULE calls one — ${ruleSaysDefect.length} regions, compared by key`,
  { caught: ruleSaysDefect }, { caught: predicateGaveReasons });

// ── R-34's own finding, asserted so it cannot silently regress ───────────────────────────────────
// The 8 regions the previous loop could not reach, named. If someone reverts the plannedSet mutation
// these rows go back to being ungraded — and this check is what says so out loud.
const plannedRegions = reachableRegions.filter((r) => r.bits.P);
check(`R-34 — the 8 regions with planned=true are now GRADED; the loop before this one never planted into plannedSet, so every one of them was ungraded`,
  { newlyGraded: 8, allAgree: true },
  { newlyGraded: plannedRegions.length, allAgree: plannedRegions.every((r) => r.agrees) });
check(`R-34 — and they are not all one verdict, so grading them was not a formality`,
  { permitted: 4, defect: 4 },
  { permitted: plannedRegions.filter((r) => r.healthy).length, defect: plannedRegions.filter((r) => !r.healthy).length });

const missed = defectRegions.filter((r) => !r.legacyCaught);
console.log(`\n── REGIONS THE THREE DIRECTIONAL LOOPS DO NOT COVER: ${missed.length} ─────────────────────────────────`);
const layMissed = (key, held, reasonLines) => `   ${key}  ${held}\n${reasonLines}`
const missedTable = missed.map((r) => layMissed(r.key, r.live ? "(a position holds it)" : "(held by nobody)", r.reasons.map((x) => `        ${x}`).join("\n"))).join("\n");
console.log(missedTable);
// `bits.H` rather than `live` — inverting the observed ternary cannot invert this one.
const expectedMissedTable = missed.map((r) => layMissed(r.key, r.bits.H ? "(a position holds it)" : "(held by nobody)", r.reasons.map((x) => `        ${x}`).join("\n"))).join("\n");
check(`the blind-region list an operator reads IS the compared one — including whether a position holds it`,
  expectedMissedTable, missedTable);
// ── R-34b: A THIRD VACUOUS ROW, FOUND BY FOLLOWING THE AUDIT'S OWN LESSON ────────────────────────
//
// The audit named two rows. It also observed that the grader named neither, and that the ungraded
// sections were exactly where the vacuous rows were. Walking the rest of the ungraded set found this
// one: `missed` is DEFINED as `defectRegions.filter((r) => !r.legacyCaught)`, and the got side
// recomputed that same filter — so `missed.length === <the same expression>.length` for every input,
// with `listed` identical on both sides. Textually the two operands differ, so the syntactic sweep in
// r34-vacuous-row-sweep.mjs reports it clean; this is the semantic-tautology class that sweep states
// it cannot see, caught by the grading question instead.
//
// The expectation is now the nine KEYS, written out. A literal list is the one expectation that cannot
// be re-derived from the computation it is checking — and it fails in both directions: a change in
// what the legacy loops cover breaks it, and so does a change in the region space.
check(`the blind regions are enumerated BY KEY — ${missed.length} regions, so a change in what the legacy loops cover cannot pass silently`,
  { blind: ["---H-", "-O--P", "-O-HP", "-OR--", "-OR-P", "-ORH-", "-ORHP", "D-R--", "D-RH-"] },
  { blind: missed.map((r) => r.key).sort() });
check(`...and the loops are not blind everywhere — they do catch some regions (so the comparison is real)`,
  true, defectRegions.some((r) => r.legacyCaught));

// ── R-34's REGRESSION TEST: THE LIVE SPLIT, ON REAL NAMES ────────────────────────────────────────
//
// The phantom proves the 8 planned regions are gradeable. This proves the split is not hypothetical:
// three capabilities in the real vocabulary share one 4-axis cell and receive OPPOSITE verdicts, and
// the only thing that differs between them is `planned`. Asserted on real names rather than on the
// phantom because the phantom would still pass if `planned:` vanished from constants.js tomorrow.
//
// It fails in BOTH directions on purpose, the same way the KNOWN row does: dropping `planned:` from
// either capability breaks it, and so does "fixing" completeOwnTask without revisiting this.
const SPLIT = ["completeOwnTask", "customizeKpis", "useEmailActions"];
const splitCells = [...new Set(SPLIT.map((n) => regionKey(regionOf(n, sets)).slice(0, 4)))];
check("R-34 — the three split capabilities all sit in ONE 4-axis cell, so `planned` is the only thing between them",
  { cells: ["DO-H"] }, { cells: splitCells });
check(`R-34 — and that one cell carries TWO verdicts: the split is on \`planned\` alone`,
  { completeOwnTask: { P: false, healthy: false }, customizeKpis: { P: true, healthy: true }, useEmailActions: { P: true, healthy: true } },
  Object.fromEntries(SPLIT.map((n) => [n, { P: sets.planned.has(n), healthy: health(n, sets).healthy }])));

// ── DECISION 2, MUTATION-TESTED: THE STOP MUST ACTUALLY STOP ────────────────────────────────────
//
// health() throws when a grantable name is not offered. On the real tree that never happens, which is
// exactly the condition under which a guard rots — the previous `grantable` arm was removed for being
// an unexercised permissive branch, and an unexercised REFUSING branch is no better evidenced. So the
// state is constructed and the throw is observed, with a positive control either side of it:
//   · the same name, still offered, must NOT throw (or the row would pass by throwing at everything)
//   · a non-grantable name that is not offered must NOT throw, and must still report NOT OFFERED
let stopFired = null, wrongReasonEmitted = null;
{
  const g = [...sets.grantable][0];
  const notOffered = { ...plant({}), offered: new Set([...sets.offered].filter((n) => n !== g)) };
  try {
    const h = health(g, notOffered);
    stopFired = false;
    wrongReasonEmitted = h.reasons.some((r) => r.startsWith("NOT OFFERED"));
  } catch (err) {
    stopFired = err instanceof GrantableNotOffered && err.capability === g;
    wrongReasonEmitted = false;
  }
}
check(`DECISION 2 — a grantable capability that is not offered STOPS the run instead of printing "no control exists to grant or revoke it", which would be false of it`,
  { stopped: true, wrongReasonPrinted: false }, { stopped: stopFired, wrongReasonPrinted: wrongReasonEmitted });
check(`DECISION 2 positive control — the same grantable name, still offered, does NOT throw (the stop is conditional, not blanket)`,
  { threw: false, healthy: true },
  (() => { try { const h = health([...sets.grantable][0], sets); return { threw: false, healthy: h.healthy }; }
           catch { return { threw: true, healthy: null }; } })());
check(`DECISION 2 positive control — a NON-grantable unoffered name still reports NOT OFFERED rather than stopping`,
  { threw: false, notOffered: true },
  (() => { try { const h = health(PHANTOM, plant({ D: true })); return { threw: false, notOffered: h.reasons.some((r) => r.startsWith("NOT OFFERED")) }; }
           catch { return { threw: true, notOffered: null }; } })());

// ── EVERY CAPABILITY IN EXACTLY ONE REGION ──────────────────────────────────────────────────────
// The partition's defining property, asserted rather than assumed from the fact that regionKey returns
// one string. Buckets are summed back to the universe so a name that fell out of the walk is visible.
const buckets = new Map();
for (const n of universe) {
  const k = regionKey(regionOf(n, sets));
  if (!buckets.has(k)) buckets.set(k, []);
  buckets.get(k).push(n);
}
check(`every capability lands in exactly one region — ${universe.length} names, buckets sum back to the universe`,
  { names: universe.length, bucketed: universe.length },
  { names: universe.length, bucketed: [...buckets.values()].reduce((a, b) => a + b.length, 0) });
check(`every occupied region is one the partition says is reachable (an occupied-but-unreachable region would disprove the invariants)`,
  { occupiedButUnreachable: [] },
  { occupiedButUnreachable: [...buckets.keys()].filter((k) => !reachableRegions.some((r) => r.key === k)).sort() });
console.log("\n── OCCUPANCY: WHICH OF THE 23 REACHABLE REGIONS THE REAL VOCABULARY ACTUALLY USES ────");
const layOcc = (key, verdict, occupants) => `   ${key}  ${verdict}  ${occupants}`;
const occupancyTable = reachableRegions.map((r) => layOcc(r.key, r.healthy ? "permitted" : "defect   ", (buckets.get(r.key) || []).length ? (buckets.get(r.key) || []).join(", ") : "(empty)")).join("\n");
console.log(occupancyTable);
const expectedOccupancyTable = reachableRegions.map((r) => layOcc(r.key, r.reasons.length === 0 ? "permitted" : "defect   ", (buckets.get(r.key) || []).length > 0 ? (buckets.get(r.key) || []).join(", ") : "(empty)")).join("\n");
check(`the occupancy table an operator reads IS the compared one`,
  expectedOccupancyTable, occupancyTable);

// ── R-34g: THE LAYOUT BOUND, AS A ROW ────────────────────────────────────────────
//
// R-34f asserted in prose that a defect in a layout helper could only misalign a column. Nothing
// enforced it, and the assertion is not reproduced verbatim here — a refuted bound left in the source
// as a quotation is still a sentence a later reader can find and believe. Replacing `${tag}` with
// the literal `ok    ` in layVerdict
// printed the exact line this file twice names as the failure it exists to close, at 39/39 exit 0,
// because a SHARED helper that drops a parameter moves the expectation with the observation. `layInv`
// also computed `${keys.length}`: `+ 1` printed '9 region(s)' above eight keys, likewise green.
//
// The helpers now interpolate BARE PARAMETERS ONLY — counting, joining, padding and branching all moved
// to the call sites, where each side computes its own. This row is the enforcement: it parses THIS FILE
// and reads every `lay*` helper's body. A helper that gains a conditional, an arithmetic expression, a
// method call, or that stops using one of its parameters, is named here by its own name.
const SELF_SRC = fs.readFileSync(fileURLToPath(import.meta.url), "utf8");
const selfAst = parser.parse(SELF_SRC, { sourceType: "module" });
const layoutHelpers = [];
walk(selfAst, (n) => {
  if (n.type !== "VariableDeclarator") return true;
  const nm = n.id && n.id.name;
  if (!nm || !/^lay[A-Z]/.test(nm)) return true;
  const fn = n.init;
  if (!fn || fn.type !== "ArrowFunctionExpression") { layoutHelpers.push({ name: nm, why: "not an arrow function" }); return true; }
  const params = fn.params.map((p) => (p.type === "Identifier" ? p.name : "<destructured>"));
  const body = fn.body;
  if (!body || body.type !== "TemplateLiteral") { layoutHelpers.push({ name: nm, params, why: "body is not a single template literal" }); return true; }
  const kinds = [...new Set(body.expressions.map((e) => e.type))];
  const used = body.expressions.filter((e) => e.type === "Identifier").map((e) => e.name);
  const bare = body.expressions.length === used.length;
  const exact = JSON.stringify(used.slice().sort()) === JSON.stringify(params.slice().sort());
  layoutHelpers.push({ name: nm, params, used, kinds,
    why: !bare ? `interpolates a non-identifier: ${kinds.join(", ")}` : !exact ? `parameters [${params}] but interpolates [${used}]` : null });
  return true;
});
// The offender LIST is the observation, and the count of helpers examined rides in the same expression,
// so a walk that finds no helpers at all cannot report a clean bound.
check(`layout helpers interpolate BARE PARAMETERS ONLY — no conditional, no arithmetic, no call, no dropped input`,
  { offenders: [], helpersExamined: true },
  { offenders: layoutHelpers.filter((h) => h.why).map((h) => `${h.name}: ${h.why}`).sort(), helpersExamined: layoutHelpers.length > 0 });
console.log(`  layout helpers examined: ${layoutHelpers.length} — ${layoutHelpers.map((h) => h.name).join(", ")}`);
console.log(`\n${pass} passed, ${fail} failed  (${pass + fail} assertions)`);
console.log(`  regions: 32 total, ${reachableRegions.length} reachable and every one mutation-graded, ${unreachable.length} refused by a stated invariant`);
console.log(`  permitted regions: ${permittedRegions.map((r) => r.key).join(" ")}`);
console.log(`  dynamic (non-literal) guard call sites, excluded from R: ${dynamicCallSites}`);
process.exit(fail ? 1 : 0);
