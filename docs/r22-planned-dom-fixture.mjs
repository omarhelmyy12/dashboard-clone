// R-22 / R-3 — the two placeholders render as INERT, asserted on the RENDERED OUTPUT.
//
// The brief requires this verified on the DOM rather than by reading the JSX, and this renders the REAL
// SettingsView component — same file the app ships — through react-dom/server, then asserts on the
// markup it produces. Nothing here re-implements the renderer; only the props and the context are
// fixtures, and a copy of the rendering rule would be the very defect this round is about.
//
// WHY NOT THE LIVE APP: reaching Settings -> Roles & Positions needs a signed-in admin session, and a
// scratch boot on this machine shares the session store (cookies ignore ports), so it can sign the
// operator out of the real server. The precedent fixture in docs/ pins DATA_DIR and SESSION_DIR to
// temp dirs for exactly that reason, and still requires the operator to sign in by hand. This route
// needs no server, no session and no credentials.
//
// STATED LIMIT: this is server-rendered markup, not a live browser DOM. It proves the component emits
// the marker and the class for the planned capabilities and not for the others. It does not prove the
// stylesheet paints them differently — the class is asserted, the pixels are not.
//
// Run: node docs/r22-planned-dom-fixture.mjs
//
// SettingsView is JSX and node cannot load it directly, so on first entry this bundles ITSELF with the
// project's own esbuild (the same one vite uses) and re-runs the bundle. One file, one command, and the
// component is compiled by the toolchain that compiles it for production rather than by a second
// transform configured here.
// The app imports are DYNAMIC on purpose: a static `import ... from "*.jsx"` is hoisted above the guard
// below, so node reaches the JSX before the bundler branch ever runs. (Measured, not anticipated — the
// first version failed with ERR_UNKNOWN_FILE_EXTENSION.) esbuild inlines these when bundling.
if (!process.argv.includes("--bundled")) {
  const { build } = await import("esbuild");
  const os = await import("node:os");
  const pathMod = await import("node:path");
  const { execFileSync } = await import("node:child_process");
  const self = new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
  // INSIDE the project, not os.tmpdir(): the externals below (react, lucide-react) are resolved by node
  // from the bundle's own location, and a temp dir has no node_modules to find them in. Measured — the
  // first version failed with ERR_MODULE_NOT_FOUND for lucide-react.
  const out = pathMod.join(pathMod.dirname(self), ".r22-dom.bundled.mjs");
  await build({
    entryPoints: [self], outfile: out, bundle: true, format: "esm", platform: "node",
    jsx: "automatic", external: ["react", "react-dom", "react-dom/server", "esbuild", "lucide-react"],
    logLevel: "silent",
  });
  const fsMod = await import("node:fs");
  let status = 0;
  try {
    execFileSync(process.execPath, [out, "--bundled"], { stdio: "inherit" });
  } catch (e) { status = e.status ?? 1; }
  fsMod.rmSync(out, { force: true });
  process.exit(status);
}

const React = (await import("react")).default;
const { renderToStaticMarkup } = await import("react-dom/server");
const SettingsView = (await import("../src/components/views/SettingsView.jsx")).default;
const { ActionsContext } = await import("../src/context/ActionsContext.js");
const { CAPABILITY_OPTIONS } = await import("../src/lib/constants.js");

const noop = () => {};
const actionStubs = new Proxy({}, { get: () => noop });

// The role modal, open, on a position that holds every capability — so a marker's absence cannot be
// explained away by the capability simply not being ticked.
const roleModal = {
  mode: "edit", key: "manager", label: "Manager", rank: 2,
  allowedPages: ["dashboard", "projects", "crm", "email", "org", "settings", "insights", "lost", "activity", "progress"],
  actions: CAPABILITY_OPTIONS.map((c) => c.action),
  reviewer: true, canAssign: true, isCustom: false, protected: false, busy: false, error: null,
};

const props = {
  odooStatus: { ok: true }, systemsRetrying: false, accounts: [], dashboardUsers: [],
  roleList: [], roleModal, setRoleModal: noop,
  customServices: [], svcForm: { name: "", stages: [] }, setSvcForm: noop, svcEditing: null, svcBusy: false, svcError: null,
  emailCfg: {}, setEmailCfg: noop, emailPass: "", setEmailPass: noop, emailBusy: false, emailMsg: null, emailNotif: {},
  notifPrefs: {}, automations: [], automationBusy: null, auditEvents: [], auditWithheld: 0,
  auditCat: "all", setAuditCat: noop, auditSearch: "", setAuditSearch: noop,
  roleKey: "admin", currentUserName: "Fixture", currentUserRole: "Administrator",
  currentUserLogin: "fixture@example.invalid", canAddLead: true,
};

const html = renderToStaticMarkup(
  React.createElement(ActionsContext.Provider, { value: actionStubs },
    React.createElement(SettingsView, props))
);

// ── assertions, on the rendered markup ─────────────────────────────────────────────────────────
const planned = CAPABILITY_OPTIONS.filter((c) => c.planned).map((c) => c.action);
const notPlanned = CAPABILITY_OPTIONS.filter((c) => !c.planned).map((c) => c.action);

// Each rendered privilege label, with the classes it carries.
const labels = [...html.matchAll(/<label class="([^"]*role-perm-priv[^"]*)"[^>]*>(.*?)<\/label>/gs)]
  .map((m) => ({ cls: m[1], body: m[2] }));
const markerFor = (action) => labels.find((l) => l.body.includes(`data-planned="${action}"`));

const results = [];
const check = (name, want, got) => results.push({ name, want, got, ok: JSON.stringify(want) === JSON.stringify(got) });

check("the modal rendered any privileges at all (control — a blank render must not pass)",
  true, labels.length >= CAPABILITY_OPTIONS.length - 1);

// PRECONDITION, and it is here because this fixture reported "3/3 passed" at the base commit. With no
// planned capabilities the loop below emits ZERO assertions and everything else passes on an empty set —
// a green from an instrument with nothing to measure, which is the defect this whole round is about,
// occurring inside the instrument built to prove the round. Asserting the count makes the base run fail.
check("there are exactly 2 planned capabilities to check (guards against a vacuous green)",
  2, planned.length);

for (const a of planned) {
  const m = markerFor(a);
  check(`${a}: carries the "not built yet" marker in the markup`, true, Boolean(m));
  check(`${a}: its label carries the inert class`, true, Boolean(m && /\binert\b/.test(m.cls)));
  check(`${a}: ticked but still marked (the tick must not hide the marker)`, true, Boolean(m && /\bon\b/.test(m.cls)));
}

// The other direction: a capability that is NOT planned must carry neither.
const strayMarkers = notPlanned.filter((a) => markerFor(a));
check("no non-planned capability carries the marker", [], strayMarkers);

// And the marker count must equal the planned count — not merely be non-zero.
const markerCount = (html.match(/data-planned="/g) || []).length;
check("marker count equals the planned count", planned.length, markerCount);

let pass = 0;
for (const r of results) {
  if (r.ok) pass++;
  console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${r.name.padEnd(70)} want=${JSON.stringify(r.want)} got=${JSON.stringify(r.got)}`);
}
console.log(`\n${pass}/${results.length} passed   (rendered markup from the real component; ${labels.length} privilege labels rendered)`);
console.log("  LIMIT: server-rendered markup, not a live browser DOM. Class and marker are asserted;");
console.log("  whether the stylesheet paints them differently is not.");
process.exit(pass === results.length ? 0 : 1);
