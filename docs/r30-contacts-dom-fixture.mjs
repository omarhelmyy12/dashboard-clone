// R-30 / UID 1606a — the Contacts controls are gated on the CAPABILITY, asserted on RENDERED OUTPUT.
//
// The server half is proven by r30-phase2-gate-matrix.mjs. This is the other half of the same claim:
// that no control is shown to somebody the server will refuse, and none is hidden from somebody it will
// allow. A green `vite build` says the file compiles; it says nothing about what the component emits.
//
// It renders the REAL ContactsView through react-dom/server. Only the props and the context are
// fixtures — a copy of the gating rule would be the very defect this round is about.
//
// WHY NOT THE LIVE BROWSER: reaching Contacts as seven different positions needs seven signed-in
// sessions, and a scratch boot on this machine shares the session store (cookies ignore ports), so it
// can sign the operator out of the real server. This needs no server, no session and no credentials.
//
// STATED LIMIT: server-rendered markup, not a live browser DOM. It proves the component emits (or omits)
// the controls per position. It does not prove the stylesheet paints them, and it does not exercise the
// click path.
//
// Run: node docs/r30-contacts-dom-fixture.mjs
//
// ContactsView is JSX and node cannot load it directly, so on first entry this bundles ITSELF with the
// project's own esbuild and re-runs the bundle — the same toolchain that compiles it for production.
// The app imports are DYNAMIC on purpose: a static import of a .jsx is hoisted above the guard below, so
// node would reach the JSX before the bundler branch ran.
if (!process.argv.includes("--bundled")) {
  const { build } = await import("esbuild");
  const pathMod = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const { execFileSync } = await import("node:child_process");
  // fileURLToPath, NOT `new URL(...).pathname` — the latter leaves the path percent-encoded, and every
  // checkout of this project lives under a directory with a space in it ("Karim Hanna" -> "Karim%20Hanna").
  // esbuild then cannot resolve its own entry point. That is the recorded reason the R-22 DOM fixture
  // exits 1 on this machine, and it is a property of the path rather than of the test.
  const self = fileURLToPath(import.meta.url);
  // INSIDE the project: the externals below are resolved by node from the bundle's own location, and a
  // temp dir has no node_modules to find them in.
  const out = pathMod.join(pathMod.dirname(self), ".r30-contacts-dom.bundled.mjs");
  await build({
    entryPoints: [self], outfile: out, bundle: true, format: "esm", platform: "node",
    jsx: "automatic", external: ["react", "react-dom", "react-dom/server", "esbuild", "lucide-react"],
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

// EVERY app import here is DYNAMIC, and that is load-bearing rather than stylistic. A static
// `import ... from "*.jsx"` is hoisted above the bundler guard above, so node reaches the JSX before the
// guard can re-exec the bundle and dies with ERR_UNKNOWN_FILE_EXTENSION. Measured, not anticipated: the
// first version of this file did exactly that. esbuild inlines these when it bundles.
const React = (await import("react")).default;
const { renderToStaticMarkup } = await import("react-dom/server");
const ContactsView = (await import("../src/components/views/ContactsView.jsx")).default;
const { ActionsContext } = await import("../src/context/ActionsContext.js");
const { setRoleRegistry, canPerform } = await import("../src/lib/permissions.js");
const { CAPABILITY_OPTIONS } = await import("../src/lib/constants.js");

let pass = 0, fail = 0;
function check(label, want, got) {
  const ok = JSON.stringify(want) === JSON.stringify(got);
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) console.log(`      want ${JSON.stringify(want)}\n      got  ${JSON.stringify(got)}`);
}

// The registry as the live app receives it from GET /roles. Seeded to match DEFAULT_ROLES after UID 1606a.
const REGISTRY = {
  admin: { actions: ["manageClientContacts", "manageMembers", "manageRoles"] },
  ceo: { actions: ["manageClientContacts", "manageMembers", "manageRoles"] },
  coo: { actions: ["manageMembers", "manageClientContacts", "assignEmployees"] },
  cfo: { actions: ["customizeKpis", "manageMembers", "manageClientContacts"] },
  hr_head: { actions: ["manageMembers", "manageClientContacts", "manageRoles"] },
  operations: { actions: ["addLead", "manageMembers", "manageClientContacts"] },
  manager: { actions: ["assignEmployees", "addLead", "manageClientContacts"] },
  senior: { actions: ["completeOwnTask"] },
  employee: { actions: ["completeOwnTask"] },
  auditor: { actions: [] },
};
setRoleRegistry(REGISTRY);

const CONTACTS = [
  { id: 10, name: "Acme Holdings", isCompany: true, partnerId: 10, companyOwnerId: null, source: "partner" },
  { id: 11, name: "Nour Adel", company: "Acme Holdings", email: "nour@acme.test", jobPosition: "Finance Manager", companyOwnerId: null, source: "partner" },
];

function render(roleKey) {
  const actions = { setLiveMessage() {}, loadClientContacts() {}, submitAddContact() {} };
  return renderToStaticMarkup(
    React.createElement(ActionsContext.Provider, { value: actions },
      React.createElement(ContactsView, {
        currentCompany: null, roleKey, currentUserName: "R30 Fixture",
        clientContacts: CONTACTS, contactsLoading: false, contactsError: null,
        contactSearch: "", setContactSearch() {},
        selectedCompanyKey: null, setSelectedCompanyKey() {},
        addContact: null, setAddContact() {},
      })));
}

// ── PRECONDITION: the fixture renders something at all ───────────────────────────────────────────
// Without this, every "control is absent" row below would pass on an empty string — the vacuous-green
// shape this project has shipped twice, in the instruments built to prove a round about inert switches.
const adminMarkup = render("admin");
check("PRECONDITION — the component renders, and the seeded contact is in the markup",
  { rendered: true, contact: true, company: true },
  { rendered: adminMarkup.length > 200, contact: adminMarkup.includes("Nour Adel"), company: adminMarkup.includes("Acme Holdings") });
check("PRECONDITION — the capability is OFFERED, so the position editor can grant what this gates on",
  true, CAPABILITY_OPTIONS.some((c) => c.action === "manageClientContacts"));

// ── THE CLAIM: the controls follow the CAPABILITY, for every position ────────────────────────────
// The expected column is computed from canPerform, not hand-written — a hand-written list here would be
// a second copy of the very role list this change deleted, and it would drift from the registry.
const POSITIONS = ["admin", "ceo", "coo", "cfo", "hr_head", "operations", "manager", "senior", "employee", "auditor"];
console.log("\n  position      holds cap   Add contact   Delete   Edit");
const rows = POSITIONS.map((roleKey) => {
  const m = render(roleKey);
  const holds = canPerform({ roleKey }, "manageClientContacts");
  const row = {
    roleKey, holds,
    add: m.includes("Add contact"),
    del: m.includes("Delete contact"),
    edit: m.includes("Edit contact"),
    renders: m.includes("Nour Adel"),
  };
  console.log(`  ${roleKey.padEnd(14)}${String(holds).padEnd(12)}${String(row.add).padEnd(14)}${String(row.del).padEnd(9)}${row.edit}`);
  return row;
});

check(`every position's markup rendered the directory — no row passes by rendering nothing (${rows.length} positions)`,
  { positions: rows.length, rendered: rows.length },
  { positions: rows.length, rendered: rows.filter((r) => r.renders).length });
check("the Add contact control appears EXACTLY when the position holds the capability",
  { mismatches: [] }, { mismatches: rows.filter((r) => r.add !== r.holds).map((r) => r.roleKey) });
check("the Delete control appears EXACTLY when the position holds the capability",
  { mismatches: [] }, { mismatches: rows.filter((r) => r.del !== r.holds).map((r) => r.roleKey) });
check("the Edit control appears EXACTLY when the position holds the capability",
  { mismatches: [] }, { mismatches: rows.filter((r) => r.edit !== r.holds).map((r) => r.roleKey) });

// BOTH DIRECTIONS, asserted as counts so neither can be satisfied by an all-hidden or all-shown render.
// An all-hidden component would pass every "absent" row above; an all-shown one would pass every
// "present" row. Requiring both populations to be non-empty is what makes the pair meaningful.
check("both populations are non-empty — some positions see the controls and some do not",
  { holders: true, nonHolders: true },
  { holders: rows.some((r) => r.holds && r.add), nonHolders: rows.some((r) => !r.holds && !r.add) });
check("the holder set is exactly the role list this change replaced — nobody who could see these loses them",
  ["admin", "ceo", "cfo", "coo", "hr_head", "manager", "operations"],
  rows.filter((r) => r.add).map((r) => r.roleKey).sort());

// ── THE STRUCTURAL ROW: a list wearing a capability's clothes must fail ──────────────────────────
// A harness that only checks WHICH positions see the buttons cannot tell a capability check from a
// hardcoded role list that happens to name the same roles — the list produces identical markup. So the
// source is asserted too: the old list must be GONE, and the capability must be the thing consulted.
// If someone reintroduces the role list, the rows above stay green and this one goes red.
const SRC = await (await import("node:fs")).promises
  .readFile(new URL("../src/components/views/ContactsView.jsx", import.meta.url), "utf8");
check("ContactsView no longer contains a hardcoded role list for this decision",
  false, /\["admin",\s*"ceo",\s*"coo",\s*"cfo",\s*"hr_head",\s*"operations",\s*"manager"\]/.test(SRC));
check("...and it consults the capability by name", true, /canPerform\(\s*\{\s*roleKey\s*\}\s*,\s*"manageClientContacts"\s*\)/.test(SRC));

// ── The registry-missing fallback, which is the case a deleted position lands in ─────────────────
setRoleRegistry(null);
const fallbackRows = ["cfo", "operations", "manager", "employee", "auditor"].map((roleKey) => ({
  roleKey, holds: canPerform({ roleKey }, "manageClientContacts"), add: render(roleKey).includes("Add contact"),
}));
check("with NO live registry, the hardcoded fallback still agrees with the rendered controls",
  { mismatches: [] }, { mismatches: fallbackRows.filter((r) => r.add !== r.holds).map((r) => r.roleKey) });
// The label says THREE OF, not "the five", because that is what this row samples: coo and hr_head are
// not in the list above. Naming the sample rather than implying the population is the difference between
// a row that means what it says and one that reads stronger than its evidence.
check("...and that fallback grants it to the three sampled seeded positions, and to neither zero-cap one",
  { granted: ["cfo", "manager", "operations"], refused: ["auditor", "employee"] },
  {
    granted: fallbackRows.filter((r) => r.holds).map((r) => r.roleKey).sort(),
    refused: fallbackRows.filter((r) => !r.holds).map((r) => r.roleKey).sort(),
  });

console.log(`\n${pass} passed, ${fail} failed  (${pass + fail} assertions)`);
process.exit(fail ? 1 : 0);
