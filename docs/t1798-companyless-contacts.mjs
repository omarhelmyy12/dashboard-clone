// Ticket 1798 — contacts with no owning company were hidden from everyone, the Administrator included.
//
// THE DEFECT. GET /integrations/odoo/client-contacts already sends the whole directory to the exact
// Administrator (server/index.js, `scoped: "administrator"`). The browser then kept only the rows whose
// `companyOwnerId` equals the selected company (App.jsx `companyClientContacts`, added by UID 1739), and a
// res.partner with `company_id = false` is normalised to `companyOwnerId: null`. So the two company-less
// individuals on live never reached ContactsView, although the view files them under "Direct contacts".
//
// THE RULE (operator default, recorded as an assumption in the branch report): the exact Administrator
// sees company-less contacts under whichever company is selected; nobody else does. A positive owner id
// that is not the selected company is ANOTHER company, never "company-less", so even the Administrator
// does not see the other company's owned rows inside this company's view.
//
// WHAT IS EXERCISED, AND HOW.
//  - The SHIPPED helper, imported from src/lib/companyScope.js (never a copy of it).
//  - App.jsx's OWN memo: its source is taken from App.jsx with @babel/parser and evaluated with the
//    fixture as its scope, so the render rows go through the wiring the app ships, not through a model of it.
//  - The REAL ContactsView, rendered with react-dom/server (the r30-contacts-dom-fixture.mjs pattern).
// STATED LIMIT: server-rendered markup, not a live browser. The server route is not started here; it is
// unchanged by this ticket.
//
// Run: node docs/t1798-companyless-contacts.mjs
// Graded by: node docs/t1798-companyless-contacts-mutants.mjs
//
// ContactsView is JSX and node cannot load it directly, so on first entry this bundles ITSELF with the
// project's own esbuild and re-runs the bundle. Every app import below the guard is DYNAMIC: a static
// import of a .jsx would be hoisted above the guard.
if (!process.argv.includes("--bundled")) {
  const { build } = await import("esbuild");
  const pathMod = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const { execFileSync } = await import("node:child_process");
  const self = fileURLToPath(import.meta.url);
  // Inside the project, so node resolves the externals from the bundle's own location.
  const out = pathMod.join(pathMod.dirname(self), `.t1798-contacts.${process.pid}.bundled.mjs`);
  await build({
    entryPoints: [self], outfile: out, bundle: true, format: "esm", platform: "node",
    jsx: "automatic",
    external: ["react", "react-dom", "react-dom/server", "esbuild", "lucide-react", "@babel/parser"],
    logLevel: "silent",
  });
  const fsMod = await import("node:fs");
  let status = 0;
  try {
    execFileSync(process.execPath, [out, "--bundled"], { stdio: "inherit" });
  } catch (err) {
    status = typeof err.status === "number" ? err.status : 1;
  } finally {
    try { fsMod.unlinkSync(out); } catch { /* already gone */ }
  }
  process.exit(status);
}

const fs = await import("node:fs");
const { fileURLToPath } = await import("node:url");
const React = (await import("react")).default;
const { renderToStaticMarkup } = await import("react-dom/server");
const { parse } = await import("@babel/parser");
const ContactsView = (await import("../src/components/views/ContactsView.jsx")).default;
const { ActionsContext } = await import("../src/context/ActionsContext.js");
const scopeModule = await import("../src/lib/companyScope.js");
const { LEGACY_ROLE_TEMPLATE, TEMPLATE_LEGACY_ROLE, ROLE_TEMPLATES, POSITIONS } =
  await import("../shared/company-role-model.mjs");

const helper = scopeModule.clientContactsForCompany;
const HELPER_ABSENT = "HELPER ABSENT";

let pass = 0, fail = 0;
function check(label, want, got) {
  const ok = JSON.stringify(want) === JSON.stringify(got);
  ok ? pass++ : fail++;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) console.log(`        want ${JSON.stringify(want)}\n        got  ${JSON.stringify(got)}`);
}

// ── FIXTURE ──────────────────────────────────────────────────────────────────────────────────────
// Company-less comes in three shapes: an explicit null (what the server's normaliser emits for
// company_id = false), a missing key, and 0 (never emitted by the server; included so the helper's
// treatment of it is pinned).
const CONTACTS = [
  { id: 1, partnerId: 1, name: "K-Co", isCompany: true, companyOwnerId: 1, source: "partner" },
  { id: 2, partnerId: 2, name: "B-Co", isCompany: true, companyOwnerId: 2, source: "partner" },
  { id: 3, partnerId: 3, name: "Loose Person", companyOwnerId: null, source: "partner" },
  { id: 4, partnerId: 4, name: "Loose Co", isCompany: true, companyOwnerId: null, source: "partner" },
  { id: 5, partnerId: 5, name: "NoField Person", source: "partner" },
  { id: 6, partnerId: 6, name: "Zero Person", companyOwnerId: 0, source: "partner" },
];
const COMPANYLESS = ["Loose Person", "Loose Co", "NoField Person", "Zero Person"];
const ADMIN = { roleKey: "admin" };

// The non-admin universe is DERIVED from the role maps (the uid1739 matrix's method), plus the position
// keys of the role split, plus impostors that look like the Administrator but are not it.
const NON_ADMIN_KEYS = [...new Set([
  ...Object.keys(LEGACY_ROLE_TEMPLATE),
  ...Object.values(TEMPLATE_LEGACY_ROLE),
  ...ROLE_TEMPLATES.map((t) => t.key),
  ...POSITIONS.map((p) => p.key),
])].filter((k) => k && k !== "admin").sort();
const IMPOSTORS = ["Admin", "ADMIN", "administrator", " admin", "admin ", undefined, null, ""];
const NON_ADMIN_USERS = [
  ...NON_ADMIN_KEYS.map((roleKey) => ({ label: roleKey, user: { roleKey } })),
  ...IMPOSTORS.map((roleKey) => ({ label: `impostor ${JSON.stringify(roleKey)}`, user: { roleKey } })),
  { label: "null user", user: null },
  { label: "forged position label", user: { roleKey: "employee", position: "Administrator" } },
];

const names = (rows) => (Array.isArray(rows) ? rows.map((r) => r.name) : rows);
const run = (rows, companyId, user) => (typeof helper === "function" ? names(helper(rows, companyId, user)) : HELPER_ABSENT);

console.log("\n-- preconditions");
check("PRECONDITION — the fixture holds company-less rows (null, missing key, 0) AND an other-company row, so no row below passes vacuously",
  { nullOwner: true, missingKey: true, zeroOwner: true, otherCompany: true },
  {
    nullOwner: CONTACTS.some((c) => c.companyOwnerId === null),
    missingKey: CONTACTS.some((c) => !("companyOwnerId" in c)),
    zeroOwner: CONTACTS.some((c) => c.companyOwnerId === 0),
    otherCompany: CONTACTS.some((c) => c.companyOwnerId === 1) && CONTACTS.some((c) => c.companyOwnerId === 2),
  });
check("PRECONDITION — the non-admin role-key universe is derived and broad (a collapsed universe would make the non-admin rows vacuous)",
  { broad: true, hasKnown: true, adminExcluded: true },
  { broad: NON_ADMIN_KEYS.length > 5, hasKnown: ["ceo", "manager", "auditor", "company_ceo"].every((k) => NON_ADMIN_KEYS.includes(k)),
    adminExcluded: !NON_ADMIN_KEYS.includes("admin") });

console.log("\n-- the shipped helper");
check("src/lib/companyScope.js exports clientContactsForCompany", "function", typeof helper);
check("the Administrator, company 1: its own company's row plus EVERY company-less row",
  ["K-Co", ...COMPANYLESS], run(CONTACTS, 1, ADMIN));
check("the Administrator, company 2: its own company's row plus EVERY company-less row",
  ["B-Co", ...COMPANYLESS], run(CONTACTS, 2, ADMIN));
// Fails closed: an absent helper reports its marker, never an empty "does not include" (the first base
// run of this row passed vacuously that way).
const includesOr = (got, name) => (Array.isArray(got) ? got.includes(name) : got);
check("the Administrator never gets the OTHER company's owned row (owned is not company-less)",
  { co1HasBCo: false, co2HasKCo: false },
  { co1HasBCo: includesOr(run(CONTACTS, 1, ADMIN), "B-Co"), co2HasKCo: includesOr(run(CONTACTS, 2, ADMIN), "K-Co") });
const mismatches = (companyId, want) => NON_ADMIN_USERS
  .map(({ label, user }) => [label, run(CONTACTS, companyId, user)])
  .filter(([, got]) => JSON.stringify(got) !== JSON.stringify(want))
  .map(([label, got]) => `${label}=${JSON.stringify(got)}`);
check(`every non-admin position and impostor (${NON_ADMIN_USERS.length}), company 1: exactly its own company's row, no company-less row`,
  [], mismatches(1, ["K-Co"]));
check(`every non-admin position and impostor (${NON_ADMIN_USERS.length}), company 2: exactly its own company's row, no company-less row`,
  [], mismatches(2, ["B-Co"]));
const NO_COMPANY = [null, undefined, 0, "", -1, "abc"];
check("with no company selected, NOBODY gets any row, the Administrator included",
  NO_COMPANY.map(() => ({ admin: [], ceo: [] })),
  NO_COMPANY.map((c) => ({ admin: run(CONTACTS, c, ADMIN), ceo: run(CONTACTS, c, { roleKey: "ceo" }) })));

console.log("\n-- App.jsx wiring (read from source)");
const APP_SRC = fs.readFileSync(fileURLToPath(new URL("../src/App.jsx", import.meta.url)), "utf8");
const SCOPE_SRC = fs.readFileSync(fileURLToPath(new URL("../src/lib/companyScope.js", import.meta.url)), "utf8");
function findMemo(src) {
  let ast;
  try { ast = parse(src, { sourceType: "module", plugins: ["jsx"] }); } catch (err) { return { error: `parse: ${String(err.message).slice(0, 80)}` }; }
  const found = [];
  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (node.type === "VariableDeclarator" && node.id?.name === "companyClientContacts") found.push(node);
    for (const k of Object.keys(node)) if (k !== "loc" && !k.endsWith("Comments")) walk(node[k]);
  };
  walk(ast.program);
  if (found.length !== 1) return { error: `declarations found: ${found.length}` };
  const init = found[0].init;
  if (init?.type !== "CallExpression" || init.callee?.name !== "useMemo" || init.arguments.length !== 2) return { error: "not a two-argument useMemo" };
  const [fnNode, depsNode] = init.arguments;
  return {
    fn: src.slice(fnNode.start, fnNode.end),
    deps: depsNode.type === "ArrayExpression" ? depsNode.elements.map((e) => src.slice(e.start, e.end)) : null,
  };
}
const memo = findMemo(APP_SRC);
check("App.jsx imports clientContactsForCompany from ./lib/companyScope.js",
  true, /import \{[^}]*\bclientContactsForCompany\b[^}]*\} from "\.\/lib\/companyScope\.js";/.test(APP_SRC));
check("the companyClientContacts memo calls the shared helper with the selected company and the user's role, and recomputes on all three",
  { found: true, callsHelper: true, deps: ["clientContacts", "currentCompany", "currentUser.roleKey"] },
  { found: !memo.error, callsHelper: /clientContactsForCompany\(\s*clientContacts\s*,\s*currentCompany\s*,/.test(memo.fn || ""),
    deps: memo.deps ? [...memo.deps].sort() : memo.error });
check("the old exact-owner inline filter is gone from App.jsx",
  false, APP_SRC.includes("clientContacts.filter((row) => Number(row.companyOwnerId) === Number(currentCompany))"));
check("ContactsView is fed the memo's output",
  true, /<ContactsView [^>]*clientContacts=\{companyClientContacts\}/.test(APP_SRC));
// docs/uid1739-company-scope-probes.mjs replaces the FIRST match of this line; a second copy would move its probe.
const PROBE_ANCHOR = "return selected !== null && positiveId(record?.[field]) === selected;";
check("the uid1739 probe anchor (recordBelongsToCompany's return line) occurs exactly once in companyScope.js",
  1, SCOPE_SRC.split(PROBE_ANCHOR).length - 1);

// App's own memo, evaluated with the fixture as its scope. A rename or a new free variable throws here
// and is reported as a FAIL, never skipped.
function appMemoOutput(currentUser, currentCompany) {
  if (memo.error) return { error: memo.error };
  try {
    // eslint-disable-next-line no-new-func
    const f = new Function("clientContacts", "currentCompany", "currentUser", "clientContactsForCompany", `return (${memo.fn})();`);
    return f(CONTACTS, currentCompany, currentUser, helper);
  } catch (err) { return { error: String(err.message).slice(0, 80) }; }
}

function render(currentUser, currentCompany) {
  const rows = appMemoOutput(currentUser, currentCompany);
  if (!Array.isArray(rows)) return `MEMO ERROR ${JSON.stringify(rows)}`;
  const actions = { setLiveMessage() {}, loadClientContacts() {}, submitAddContact() {} };
  return renderToStaticMarkup(
    React.createElement(ActionsContext.Provider, { value: actions },
      React.createElement(ContactsView, {
        currentCompany, currentUser, currentUserName: "T1798 Fixture",
        clientContacts: rows, contactsLoading: false, contactsError: null,
        contactSearch: "", setContactSearch() {},
        // The "Direct contacts" group is selected so its members are in the detail pane; a user who has no
        // such group falls back to the first group, which is what the app does too.
        selectedCompanyKey: "__direct__", setSelectedCompanyKey() {},
        addContact: null, setAddContact() {},
      })));
}
const has = (m) => ({
  direct: m.includes("Direct contacts"), loosePerson: m.includes("Loose Person"), noField: m.includes("NoField Person"),
  looseCo: m.includes("Loose Co"), otherCompany: m.includes("B-Co"), zero: m.includes("Zero Person"),
});

console.log("\n-- rendered ContactsView, fed by App's own memo");
const adminMarkup = render({ roleKey: "admin", name: "Fixture Admin" }, 1);
const ceoMarkup = render({ roleKey: "ceo", name: "Fixture CEO" }, 1);
check("PRECONDITION — the component renders for both users and the company's own client is in the markup",
  { admin: true, ceo: true }, { admin: adminMarkup.length > 200 && adminMarkup.includes("K-Co"), ceo: ceoMarkup.length > 200 && ceoMarkup.includes("K-Co") });
// Zero Person is expected ABSENT: ContactsView's own inCo drops an owner id of 0 (it keeps === selected or
// == null only). The server never emits 0, so this is pinned, not a defect this ticket fixes.
check("THE TICKET — the Administrator sees the company-less contacts under \"Direct contacts\", the company-less client company, and not the other company's client",
  { direct: true, loosePerson: true, noField: true, looseCo: true, otherCompany: false, zero: false }, has(adminMarkup));
const leaks = NON_ADMIN_USERS.filter(({ user }) => user).map(({ label, user }) => {
  const h = has(render(user, 1));
  return [label, h.direct || h.loosePerson || h.noField || h.looseCo || h.zero || h.otherCompany];
}).filter(([, leak]) => leak).map(([label]) => label);
check(`no non-admin render shows a company-less row, the "Direct contacts" group, or the other company (${NON_ADMIN_USERS.filter(({ user }) => user).length} users)`,
  [], leaks);

console.log(`\n${pass} passed, ${fail} failed  (${pass + fail} assertions)`);
process.exit(fail ? 1 : 0);
