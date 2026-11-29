// UID 1739 — the exact Administrator is company-global; everything else fails closed.
//
// THE DEFECT. `visibleProjectIds` read `isFirmWideRole(account) && !Number(account?.companyId)`, so an
// Administrator who happened to carry a companyId fell straight through the firm-wide branch and was
// narrowed to one company. Six further boundaries keyed on the same account field with no Administrator
// exemption at all.
//
// TWO FAIL-OPENS FOUND ALONGSIDE IT, AND THEY ARE NOT THE SAME BUG. Neither was ticketed, and both are
// DISCLOSURE defaults rather than access defaults — they widen what is shown, silently:
//   (a) an EMPTY `companyIds` list was read as "every company" instead of "no company";
//   (b) a record whose `companyId` was null was visible inside EVERY company rather than none.
// They get their own rows here. Coverage inherited from the Administrator fix would not have caught
// either, because the Administrator path never reaches them.
//
// An absent scope value fails CLOSED. Empty and null mean nothing, never everything.
//
// Run: node docs/uid1739-company-scope-matrix.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { allowedCompanyIdsForUser, scopeOdooDataToCompany, recordBelongsToCompany } from "../src/lib/companyScope.js";
import { parse } from "@babel/parser";
import { isExactAdministrator, LEGACY_ROLE_TEMPLATE, TEMPLATE_LEGACY_ROLE, ROLE_TEMPLATES }
  from "../shared/company-role-model.mjs";

const APP = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const results = [];
const check = (name, want, got) => {
  const ok = JSON.stringify(want) === JSON.stringify(got);
  results.push({ name, ok });
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) console.log(`        want ${JSON.stringify(want)}\n        got  ${JSON.stringify(got)}`);
};

const COMPANIES = [{ id: 1, name: "Kozman & Co." }, { id: 2, name: "Benchmark Consultancy" }];

// ── 1. THE PREDICATE IS EXACT ───────────────────────────────────────────────────────────────────
// The brief's constraint is one role key. Aliases, case variants, capability holders and forged labels
// must not acquire the Administrator's cross-company boundary. Each of these is a way someone could
// arrive claiming to be an administrator.
const IMPOSTORS = [
  { label: "ceo", account: { roleKey: "ceo" } },
  { label: "manager", account: { roleKey: "manager" } },
  { label: "coo", account: { roleKey: "coo" } },
  { label: "uppercase ADMIN", account: { roleKey: "ADMIN" } },
  { label: "padded ' admin '", account: { roleKey: " admin " } },
  { label: "administrator (template key, not role key)", account: { roleKey: "administrator" } },
  { label: "forged position label", account: { roleKey: "employee", position: "Administrator" } },
  { label: "forged role label", account: { roleKey: "employee", role: "admin" } },
  { label: "capability-only", account: { roleKey: "employee", capabilities: ["firmWideAccess"] } },
  { label: "forged flag", account: { roleKey: "employee", isAdmin: true, protected: true } },
  { label: "null account", account: null },
  { label: "empty object", account: {} },
];
check("ONLY roleKey === \"admin\" is the exact Administrator — no alias, case variant, capability or forged label",
  IMPOSTORS.map((i) => [i.label, false]),
  IMPOSTORS.map((i) => [i.label, isExactAdministrator(i.account)]));
check("the genuine Administrator IS recognised (the row above must not pass by rejecting everything)",
  true, isExactAdministrator({ roleKey: "admin" }));

// ── 2. THE ADMINISTRATOR IS COMPANY-GLOBAL ──────────────────────────────────────────────────────
// This is the defect itself: an Administrator carrying stale company metadata must still see both.
check("an Administrator WITH a stored companyId still gets every company (the exact defect)",
  [1, 2], allowedCompanyIdsForUser({ roleKey: "admin", companyId: 1 }, COMPANIES));
check("an Administrator with NO companyId gets every company",
  [1, 2], allowedCompanyIdsForUser({ roleKey: "admin" }, COMPANIES));
check("an Administrator whose companyId names a company that does not exist still gets every company",
  [1, 2], allowedCompanyIdsForUser({ roleKey: "admin", companyId: 999 }, COMPANIES));

// ── 3. FAIL-OPEN (a): AN EMPTY LIST MEANS NOTHING, NOT EVERYTHING ───────────────────────────────
// Its own row. The previous client code read an empty companyIds as "all companies".
check("FAIL-OPEN (a) — a non-admin with an EMPTY companyIds list is scoped to NOTHING, not everything",
  [], allowedCompanyIdsForUser({ roleKey: "manager", companyIds: [] }, COMPANIES));
check("FAIL-OPEN (a) — a non-admin with NO company fields at all is scoped to nothing",
  [], allowedCompanyIdsForUser({ roleKey: "manager" }, COMPANIES));
check("FAIL-OPEN (a) — a non-admin keeps a legitimately granted multi-company list",
  [1, 2], allowedCompanyIdsForUser({ roleKey: "manager", companyIds: [1, 2] }, COMPANIES));
check("FAIL-OPEN (a) — a non-admin's companyId wins and is a single company",
  [1], allowedCompanyIdsForUser({ roleKey: "manager", companyId: 1, companyIds: [1, 2] }, COMPANIES));
check("FAIL-OPEN (a) — a granted company that does not exist is dropped, not trusted",
  [], allowedCompanyIdsForUser({ roleKey: "manager", companyIds: [999] }, COMPANIES));

// ── 4. FAIL-OPEN (b): A NULL companyId IS NOT VISIBLE EVERYWHERE ────────────────────────────────
// Its own row, and separate from (a). The previous predicate was
//   (rec) => !currentCompany || rec.companyId === currentCompany || rec.companyId == null
// so any record with a missing company identity appeared inside EVERY company.
const MIXED = {
  projects: [
    { id: 10, companyId: 1, name: "kozman project" },
    { id: 20, companyId: 2, name: "benchmark project" },
    { id: 30, companyId: null, name: "company-less project" },
    { id: 40, name: "no companyId field at all" },
  ],
  tasks: [], milestones: [], recurringTasks: [], recurrences: [], opportunities: [],
  leadMessages: [], users: [], departments: [], employees: [], contacts: [], invoices: [],
  companies: COMPANIES,
};
check("FAIL-OPEN (b) — a null-company record is withheld from company 1",
  [10], scopeOdooDataToCompany(MIXED, 1).projects.map((p) => p.id));
check("FAIL-OPEN (b) — the same record is withheld from company 2 (it was visible in BOTH)",
  [20], scopeOdooDataToCompany(MIXED, 2).projects.map((p) => p.id));
check("FAIL-OPEN (b) — a record with no companyId FIELD is withheld too, not just an explicit null",
  { inCompany1: false, inCompany2: false },
  { inCompany1: scopeOdooDataToCompany(MIXED, 1).projects.some((p) => p.id === 40),
    inCompany2: scopeOdooDataToCompany(MIXED, 2).projects.some((p) => p.id === 40) });
check("FAIL-OPEN (b) — with NO company selected, nothing company-tagged is disclosed",
  [], scopeOdooDataToCompany(MIXED, null).projects.map((p) => p.id));
check("recordBelongsToCompany refuses null/undefined/0/'' as a selector rather than matching broadly",
  [false, false, false, false, false],
  [recordBelongsToCompany({ companyId: 1 }, null), recordBelongsToCompany({ companyId: 1 }, undefined),
   recordBelongsToCompany({ companyId: 1 }, 0), recordBelongsToCompany({ companyId: 1 }, ""),
   recordBelongsToCompany({ companyId: null }, null)]);

// ── 5. THE SWITCHER DIRECTORY IS DELIBERATELY NOT NARROWED ──────────────────────────────────────
// `companies` must survive the projection or an Administrator would lose the control they are being
// given. Stated as a row so the exception is deliberate rather than an oversight someone later "fixes".
check("the legal-entity directory survives the projection (it drives the switcher)",
  [1, 2], scopeOdooDataToCompany(MIXED, 1).companies.map((c) => c.id));

// ── 6. CHILD ROWS FOLLOW THEIR PARENT, NOT THEIR OWN LABEL ──────────────────────────────────────
const NESTED = {
  ...MIXED,
  projects: [{ id: 10, companyId: 1 }, { id: 20, companyId: 2 }],
  tasks: [{ id: 101, projectId: 10 }, { id: 102, projectId: 20 }, { id: 103, projectId: 999 }],
  milestones: [{ id: 201, projectId: 10 }, { id: 202, projectId: 20 }],
};
check("tasks follow the surviving projects; an orphan task belonging to no visible project is withheld",
  [101], scopeOdooDataToCompany(NESTED, 1).tasks.map((t) => t.id));
check("milestones follow the surviving projects",
  [201], scopeOdooDataToCompany(NESTED, 1).milestones.map((m) => m.id));

// ── 7. THE TWO ADMIN PREDICATES MUST AGREE ──────────────────────────────────────────────────────
// `isProtectedOperationalIdentity()` governs PROVISIONING (server/company-account-reconciliation.mjs);
// `isExactAdministrator()` governs RUNTIME. Both encode "this identity is not bound to one company",
// at different boundaries, and nothing tied them together — a change to one would leave the other
// stating the opposite, silently, at the boundary nobody edited.
//
// CHOICE MADE, AND WHY: they are NOT collapsed into one function. Provisioning is deliberately WIDER —
// it must also refuse to migrate legacy rows carrying an "administrator" template key or a stale
// "Administrator" position label, because those are exactly the ambiguous identities a migration must
// not silently bind. Runtime must be NARROWER, because a forged label must never acquire cross-company
// read access. Making one call the other would drag provisioning's tolerance into the runtime boundary,
// which is the widening the brief forbids. So they stay separate and this row asserts the relationship
// that must hold between them: RUNTIME IMPLIES PROVISIONING, never the reverse.
const recon = await import("../server/company-account-reconciliation.mjs").catch(() => null);
if (!recon || typeof recon.isProtectedOperationalIdentity !== "function") {
  check("the provisioning predicate is reachable for comparison (a gap here is not a pass)",
    { reachable: true }, { reachable: false });
} else {
  const isProtected = recon.isProtectedOperationalIdentity;
  const CASES = [
    ...IMPOSTORS.map((i) => i.account),
    { roleKey: "admin" }, { roleKey: "admin", companyId: 1 },
    { roleKey: "employee", position: "administrator" },
    { roleKey: "employee", role: "Administrator" },
    { roleKey: "employee", protectedOperational: true },
  ];
  // CARDINALITY, NOT SUBSET. The row that stood here quantified a subset relation over a hand-written
  // list of cases, and was therefore blind to any widening its author had not already imagined: adding
  // `roleKey: "auditor"` to the runtime predicate left the whole suite at 22/22, because no hand-written
  // case carried "auditor" — a REAL role key, one of the thirteen in LEGACY_ROLE_TEMPLATE.
  //
  // Subset is also the wrong invariant. Runtime is a SINGLE-POINT predicate: exactly one accepted
  // identity. Subset stays true when runtime grows a second one, which is precisely the event that must
  // never happen at a security boundary. Cardinality is strictly stronger and fails on that event.
  //
  // The universe is DERIVED FROM THE ROLE MAP, not written here. If the role map gains a key, this row
  // sees it without anyone remembering to add it.
  const ROLE_KEY_UNIVERSE = [...new Set([
    ...Object.keys(LEGACY_ROLE_TEMPLATE),
    ...Object.values(TEMPLATE_LEGACY_ROLE),
    ...ROLE_TEMPLATES.map((t) => t.key),
  ])].filter(Boolean).sort();

  // Without this, a universe that collapsed to ["admin"] would satisfy the cardinality row vacuously.
  check("CONTROL — the derived role-key universe is populated and broad (a collapsed universe would make the row below vacuous)",
    { populated: true, broaderThanOne: true, containsKnownNonAdmins: true },
    { populated: ROLE_KEY_UNIVERSE.length > 0, broaderThanOne: ROLE_KEY_UNIVERSE.length > 5,
      containsKnownNonAdmins: ["ceo", "manager", "auditor"].every((k) => ROLE_KEY_UNIVERSE.includes(k)) });

  const acceptedKeys = ROLE_KEY_UNIVERSE.filter((k) => isExactAdministrator({ roleKey: k }));
  check("CARDINALITY — across the ENTIRE role map, isExactAdministrator accepts exactly ONE role key, and it is \"admin\"",
    { count: 1, accepted: ["admin"] },
    { count: acceptedKeys.length, accepted: acceptedKeys });
  // The reverse must NOT hold, and asserting it keeps the two from being quietly collapsed later.
  const widerBy = CASES.filter((a) => isProtected(a) && !isExactAdministrator(a));
  check("provisioning is deliberately WIDER than runtime (so neither may be replaced by the other)",
    { strictlyWider: true }, { strictlyWider: widerBy.length > 0 });
}

// ── 7b. THE PREDICATE'S SHAPE, NOT ITS MEMBERSHIP ───────────────────────────────────────────────
// WHY A THIRD ASSERTION RATHER THAN A WIDER UNIVERSE. The cardinality row above quantifies over a
// role-key universe derived from three STATIC maps. There is a FOURTH source and it is RUNTIME-MUTABLE:
// Settings -> Positions mints keys through `slugifyRoleKey(label)` with `isCustom: true`
// (server/index.js POST /integrations/odoo/roles), and `resolveRoleKey()` resolves an account's roleKey
// against the LIVE roles store rather than any static map — so a custom key is a real, assignable
// roleKey that appears in none of the three. MEASURED: widening isExactAdministrator to also accept
// "regional_director" leaves the suite at 23/23, exit 0, with the edit confirmed live on disk.
//
// ADDING A FOURTH UNION TERM WOULD NOT FIX THAT. An enumeration of SOURCES fails exactly the way an
// enumeration of KEYS did, one level up: the fifth source is missed identically, and roles.json is
// mutable at runtime so no static union can ever be complete. So this row stops asking WHICH keys are
// accepted and asserts the SHAPE of the acceptance test: a body that is ONE `===` against ONE string
// literal cannot be widened by any key from any origin — no second comparison, no `||`, no regex, no
// membership test, no imported set, no normalising call. That is the property the boundary needs, and
// it is the one thing no list of sources can deliver.
//
// DELIBERATELY STRICT ABOUT FORM. `/^admin$/.test(x)` accepts exactly the same single string today and
// is one character from accepting more, with no structural change for a reviewer to notice. This row
// refuses the forms whose widening would be invisible, not only the widenings themselves. A legitimate
// refactor of this predicate must therefore update this row consciously. That is the intent, not a
// side effect.
//
// WHAT THIS ROW DOES NOT BOUND, MEASURED RATHER THAN REASONED. It bounds THE PREDICATE'S BODY. It says
// nothing about the seven CALL SITES, and a widening placed at one of them is invisible to every row in
// this lane. Two probes, each restored byte-identical:
//   - `isFirmWideRole = (account) => isExactAdministrator(account) || account?.roleKey === "auditor" || ...`
//     -> this suite 25/25, tamper matrix 12/12. The §8 regex below permits a trailing `||` clause.
//   - an ADDED `if (account?.roleKey === "auditor") return "ALL";` one line above visibleProjectIds'
//     administrator branch -> 25/25 and 12/12, and the call-site COUNT row stays at 7 because the new
//     exemption never calls this predicate at all.
// So the guarantee delivered here is "the Administrator predicate is single-point", NOT "no role key
// acquires firm-wide scope". The second is a stronger claim that would need its own row, and it is
// written up as a gap in docs/branches/t1-r37-uid1738-1739.md rather than implied by this one.
const walkAst = (node, visit) => {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) { for (const n of node) walkAst(n, visit); return; }
  if (typeof node.type === "string") visit(node);
  for (const key of Object.keys(node)) {
    if (key === "loc" || key === "leadingComments" || key === "trailingComments" || key === "comments") continue;
    walkAst(node[key], visit);
  }
};

// Describes a predicate's BODY structurally. Fails closed: a body it cannot find or parse is reported
// as `found: false`, which cannot equal the expected shape — never as a silent pass.
function describePredicateShape(src, name) {
  let ast;
  try { ast = parse(src, { sourceType: "module" }); }
  catch (err) { return { found: false, parseError: String(err?.message || err).slice(0, 80) }; }
  let fn = null;
  walkAst(ast.program, (n) => {
    if ((n.type === "FunctionDeclaration" || n.type === "FunctionExpression") && n.id?.name === name) fn = n;
    if (n.type === "VariableDeclarator" && n.id?.type === "Identifier" && n.id.name === name
      && (n.init?.type === "ArrowFunctionExpression" || n.init?.type === "FunctionExpression")) fn = n.init;
  });
  if (!fn) return { found: false };

  const d = { found: true, params: fn.params.length, defaultedParams: 0, comparisons: 0, operators: [],
    logicalOps: 0, calls: 0, regexes: 0, conditionals: 0, collections: 0,
    stringLiterals: [], otherLiterals: 0, properties: [], freeIdentifiers: [] };
  for (const p of fn.params) if (p.type === "AssignmentPattern") d.defaultedParams += 1;
  const paramNames = new Set(fn.params.map((p) => (p.type === "Identifier" ? p.name : p.left?.name || "")));

  // Identifiers that name a property (`x.roleKey`) or an object key are NOT free variable references.
  // Collected by node IDENTITY, so the distinction survives identical names.
  const boundAsNames = new Set();
  walkAst(fn.body, (n) => {
    if ((n.type === "MemberExpression" || n.type === "OptionalMemberExpression") && !n.computed && n.property) boundAsNames.add(n.property);
    if ((n.type === "ObjectProperty" || n.type === "ObjectMethod") && !n.computed && n.key) boundAsNames.add(n.key);
  });
  walkAst(fn.body, (n) => {
    switch (n.type) {
      case "BinaryExpression":
        if (["===", "!==", "==", "!=", "<", ">", "<=", ">=", "in", "instanceof"].includes(n.operator)) {
          d.comparisons += 1; d.operators.push(n.operator);
        }
        break;
      case "LogicalExpression": d.logicalOps += 1; break;
      case "CallExpression": case "OptionalCallExpression": case "NewExpression": case "TaggedTemplateExpression":
        d.calls += 1; break;
      case "RegExpLiteral": d.regexes += 1; break;
      case "ConditionalExpression": case "IfStatement": case "SwitchStatement": d.conditionals += 1; break;
      case "ArrayExpression": case "ObjectExpression": d.collections += 1; break;
      case "StringLiteral": d.stringLiterals.push(n.value); break;
      case "NumericLiteral": case "BooleanLiteral": case "NullLiteral": case "TemplateLiteral":
        d.otherLiterals += 1; break;
      case "MemberExpression": case "OptionalMemberExpression":
        if (!n.computed && n.property?.type === "Identifier") d.properties.push(n.property.name);
        break;
      case "Identifier":
        if (!boundAsNames.has(n) && !paramNames.has(n.name)) d.freeIdentifiers.push(n.name);
        break;
      default: break;
    }
  });
  d.operators.sort(); d.stringLiterals.sort(); d.properties.sort();
  d.freeIdentifiers = [...new Set(d.freeIdentifiers)].sort();
  return d;
}

const SINGLE_COMPARISON_SHAPE = {
  found: true, params: 1, defaultedParams: 0, comparisons: 1, operators: ["==="],
  logicalOps: 0, calls: 0, regexes: 0, conditionals: 0, collections: 0,
  stringLiterals: ["admin"], otherLiterals: 0, properties: ["roleKey"], freeIdentifiers: [],
};
const hasSingleComparisonShape = (shape) => JSON.stringify(shape) === JSON.stringify(SINGLE_COMPARISON_SHAPE);

// The control comes FIRST: a describer that returned the expected shape for every input would make the
// row below vacuous, and it would look exactly like a pass. Each variant is a real way to widen — or,
// in the regex case, a form that is one character from widening.
const SHAPE_VARIANTS = [
  ["the genuine one-comparison body", 'export function isExactAdministrator(account) {\n  return account?.roleKey === "admin";\n}', true],
  ["a second comparison joined by ||", 'export function isExactAdministrator(account) {\n  return account?.roleKey === "admin" || account?.roleKey === "auditor";\n}', false],
  ["membership over an array literal", 'export function isExactAdministrator(account) {\n  return ["admin", "regional_director"].includes(account?.roleKey);\n}', false],
  ["a case-insensitive regex", 'export function isExactAdministrator(account) {\n  return /^admin$/i.test(account?.roleKey);\n}', false],
  ["an anchored regex accepting the SAME one string", 'export function isExactAdministrator(account) {\n  return /^admin$/.test(account?.roleKey);\n}', false],
  ["a free identifier in place of the literal", 'export function isExactAdministrator(account) {\n  return account?.roleKey === ADMIN_KEY;\n}', false],
  ["a normalising call before the comparison", 'export function isExactAdministrator(account) {\n  return String(account?.roleKey).trim().toLowerCase() === "admin";\n}', false],
  ["a Set imported from elsewhere", 'export function isExactAdministrator(account) {\n  return ADMIN_KEYS.has(account?.roleKey);\n}', false],
  ["the predicate is absent entirely", "export const unrelated = 1;\n", false],
  ["the source does not parse", "export function isExactAdministrator(account) {\n  return account?.roleKey ===\n", false],
];
check("CONTROL — the shape describer accepts the genuine single-comparison body and REJECTS every widened or widenable form, including an absent and an unparseable one",
  SHAPE_VARIANTS.map(([label, , want]) => [label, want]),
  SHAPE_VARIANTS.map(([label, source]) => [label, hasSingleComparisonShape(describePredicateShape(source, "isExactAdministrator"))]));

const sharedSrc = fs.readFileSync(path.join(APP, "shared/company-role-model.mjs"), "utf8");
check("SHAPE — isExactAdministrator's body is a SINGLE === comparison of one property against the literal \"admin\": no ||, no second comparison, no call, no regex, no collection, no free identifier. A one-comparison predicate cannot be widened by a role key from ANY origin, including a runtime-minted roles.json key that no static map contains",
  SINGLE_COMPARISON_SHAPE, describePredicateShape(sharedSrc, "isExactAdministrator"));

// ── 8. THE NINETEEN SERVER BOUNDARIES, ENUMERATED FROM SOURCE ───────────────────────────────────
// Counted from the file, not from any list written by the change that introduced them.
// Seven from UID 1739; two added by t1/settings-admin-only (2026-09-19): the Settings route guard and the
// audit log's firm-wide feed. Three added by the new CRM, round 1a (2026-09-21): the CRM rollout rule (the
// CRM is released to the exact Administrator first), the CRM company decision (the Administrator names a
// company from the host's pair; everyone else is held to their own), and the CRM client PATCH (the
// Administrator may address a record in either company). One added by the new CRM, round 1b (2026-09-21):
// the opportunity id routes' shared prelude (the same rule as the client PATCH, for the four routes that
// address an opportunity by id). All are named below, so the count cannot absorb an unnamed addition.
// One added by the new CRM, rounds 2-3: the engagement id routes' shared prelude (the same rule, for engagements).
// Three added by t1/role-split (2026-09-22): only the Administrator removes a DISABLED account, only the
// Administrator disables or enables one, and a monthly-closing notice reaches the Administrator (plus the
// closing's own Project Manager). One added by 1817 (t2/b2-company-scope): the firm-wide pass on a task, milestone or
// engagement write is company-scoped (firmWidePassesCompanyScope), and the exact Administrator keeps it everywhere.
// One added by 1841 (same branch): member administration is company-scoped (memberOutsideCompany), not for the Administrator.
const serverSrc = fs.readFileSync(path.join(APP, "server/index.js"), "utf8");
const callSites = (serverSrc.match(/isExactAdministrator\(/g) || []).length;
check("the Administrator predicate guards exactly the nineteen server boundaries it is supposed to",
  19, callSites);
// Named individually, so losing one is visible as the specific boundary it is.
const BOUNDARIES = [
  ["isFirmWideRole", /const isFirmWideRole = \(account\) => isExactAdministrator\(account\)/],
  ["visibleProjectIds returns ALL", /if \(isExactAdministrator\(account\)\) return "ALL";/],
  ["isStage2FirmWide", /const isStage2FirmWide = \(account\) => isExactAdministrator\(account\)/],
  ["callerMayEditProject", /if \(isExactAdministrator\(req\.account\)\) return true;/],
  ["/client-contacts", /if \(isExactAdministrator\(req\.account\)\) \{\s*\n\s*res\.json\(\{ source: "Odoo", contacts, scoped: "administrator" \}\)/],
  ["/data company narrowing", /if \(!isExactAdministrator\(req\.account\) && Number\.isSafeInteger\(accountCompanyId\)/],
  ["/accounts company narrowing", /const companyRows = !isExactAdministrator\(req\.account\) && Number\.isSafeInteger\(accountCompanyId\)/],
  ["Settings route guard", /function settingsAdministratorOnly\(req, res\) \{\s*\n\s*if \(isExactAdministrator\(req\.account\)\) return false;/],
  ["/audit-log firm-wide feed", /const events = auditLog\.slice\(-limit\)\.reverse\(\);\s*\n\s*if \(isExactAdministrator\(req\.account\)\) \{/],
  ["CRM rollout rule", /return CRM_ROLLOUT === "all" \|\| isExactAdministrator\(account\);/],
  ["CRM company decision", /function crmCompany\(req, requested\) \{\s*\n\s*const isAdmin = isExactAdministrator\(req\.account\);/],
  // Anchored to the handler's own first lines (round 1b). The unbounded [\s\S]*? it replaced could be satisfied
  // by the SAME line later in the file (crmOpportunityAddressed), so widening this PATCH's check left the row green.
  ["CRM client PATCH", /app\.patch\("\/integrations\/crm\/clients\/:id", \(req, res\) => \{\s*\n\s*const b = [^\n]*\n\s*const isAdmin = isExactAdministrator\(req\.account\);/],
  ["CRM opportunity addressed by id", /function crmOpportunityAddressed\(req, res, b\) \{\s*\n\s*const isAdmin = isExactAdministrator\(req\.account\);/],
  ["CRM engagement addressed by id", /function crmEngagementAddressed\(req, res, b\) \{\s*\n\s*const isAdmin = isExactAdministrator\(req\.account\);/],
  ["DELETE of a disabled account", /if \(a\.status === "disabled" && !isExactAdministrator\(req\.account\)\) \{\s*\n\s*res\.status\(409\)/],
  ["/accounts/:id/status", /app\.post\("\/integrations\/odoo\/accounts\/:id\/status", async \(req, res\) => \{\s*\n\s*if \(!isExactAdministrator\(req\.account\)\) \{ res\.status\(403\)/],
  ["closing-notice audience", /if \(n\.audience === "closing"\) \{\s*\n\s*return isExactAdministrator\(account\) \|\| \(n\.closingManagerAccountId != null/],
  ["firm-wide write pass (1817)", /async function firmWidePassesCompanyScope\(req, readShows\) \{\s*\n\s*if \(isExactAdministrator\(req\.account\)\) return true;/],
  ["member administration by company (1841)", /function memberOutsideCompany\(actor, target\) \{\s*\n\s*if \(isExactAdministrator\(actor\)\) return false;/],
];
check("each named boundary is present by its own shape",
  BOUNDARIES.map(([n]) => [n, true]),
  BOUNDARIES.map(([n, re]) => [n, re.test(serverSrc)]));

const failed = results.filter((r) => !r.ok).length;
console.log(`\n  ${results.length - failed}/${results.length} passed\n`);
process.exit(failed ? 1 : 0);
