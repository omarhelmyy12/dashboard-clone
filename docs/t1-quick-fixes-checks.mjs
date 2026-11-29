// T1 quick fixes — the checks for tickets 1908 (a) and (c) and 1265 that need no server or browser.
//
//  1908a  The Handover queue labels a queued row from its real state: "Waiting for a Project Manager" only when none
//         is chosen; a chosen one reads as ready to start. The "Odoo writes are off" outcome saved while writes were
//         off is not shown once they are on (it still is while they are off).
//  1908c  The Contacts empty state names the CRM's pipeline by its current name, not "CRM Pipeline".
//  1265   runBulkComplete itself skips a task awaiting approval: passed in directly, it is not posted.
// (1908b, 1897 and 1898 are rows P23-P25 of docs/crm-r1b-rendered.mjs; 1900 is row 10 of docs/crm-r8-matrix.mjs; 1257
// is two rows of docs/t1-audit-remediation-matrix.mjs.)
//
// WHAT IS EXERCISED. The REAL CrmHandoverQueue and ContactsView, rendered with react-dom/server (the pattern of
// docs/t1798-companyless-contacts.mjs), and the SHIPPED runBulkComplete, taken from App.jsx with @babel/parser and
// run with recording stubs for what it closes over. STATED LIMIT: server-rendered markup, not a live browser.
//
// Run: node docs/t1-quick-fixes-checks.mjs
//
// The views are JSX, so on first entry this bundles ITSELF with the project's esbuild and re-runs the bundle. Every
// app import below the guard is DYNAMIC: a static import of a .jsx would be hoisted above the guard.
if (!process.argv.includes("--bundled")) {
  const { build } = await import("esbuild");
  const pathMod = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const { execFileSync } = await import("node:child_process");
  const self = fileURLToPath(import.meta.url);
  const out = pathMod.join(pathMod.dirname(self), `.t1-quick-fixes.${process.pid}.bundled.mjs`);
  await build({
    entryPoints: [self], outfile: out, bundle: true, format: "esm", platform: "node", jsx: "automatic",
    external: ["react", "react-dom", "react-dom/server", "esbuild", "lucide-react", "@babel/parser"], logLevel: "silent",
  });
  const fsMod = await import("node:fs");
  let status = 0;
  try { execFileSync(process.execPath, [out, "--bundled"], { stdio: "inherit" }); }
  catch (err) { status = typeof err.status === "number" ? err.status : 1; }
  finally { try { fsMod.unlinkSync(out); } catch { /* already gone */ } }
  process.exit(status);
}

const fs = await import("node:fs");
const path = await import("node:path");
const { fileURLToPath } = await import("node:url");
const React = (await import("react")).default;
const { renderToStaticMarkup } = await import("react-dom/server");
const { parse } = await import("@babel/parser");
const { CrmHandoverQueue } = await import("../src/components/views/CrmHandover.jsx");
const ContactsView = (await import("../src/components/views/ContactsView.jsx")).default;
const { ActionsContext } = await import("../src/context/ActionsContext.js");
const { CRM_LABELS: L, CRM_HANDOVER_OUTCOMES } = await import("../shared/crm-vocabulary.mjs");

// The bundle runs from docs/, so the repository root is one folder up from it.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let pass = 0, fail = 0;
function check(name, want, got) {
  const ok = JSON.stringify(want) === JSON.stringify(got);
  if (ok) pass++; else fail++;
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `\n        want=${JSON.stringify(want)}\n        got =${JSON.stringify(got)}`}`);
}

// ── 1908a: the Handover queue ─────────────────────────────────────────────────────────────────────
console.log("-- 1908a the Handover queue's labels");
const engagement = (id, handover) => ({ id, version: 1, serviceName: `Harness Service ${id}`, family: "tax", type: "recurring",
  state: "active", term: { start: "2026-09", months: 12 }, handover: { queuedAt: "2026-09-20T10:00:00.000Z", queuedBy: "sign", ...handover } });
const NO_PM = 101, PM_SAVED_OFF = 102, PM_CHOSEN = 103;
const queueData = (odooWrites) => ({ companyId: 1, odooWrites, mayAssign: true, done: [], clients: [{ clientId: 1, clientName: "Harness Client", clientDubai: false, odooPartnerId: null,
  engagements: [
    engagement(NO_PM, { state: "queued" }),
    // A PM and client chosen while Odoo writes were off: the waiting outcome, as the server records it.
    engagement(PM_SAVED_OFF, { state: "queued", projectManagerAccountId: 7, projectManagerName: "Harness Manager", waitingForSwitch: true,
      outcome: { code: "ODOO_WRITES_OFF", message: CRM_HANDOVER_OUTCOMES.ODOO_WRITES_OFF, step: "checks" } }),
    engagement(PM_CHOSEN, { state: "queued", projectManagerAccountId: 8, projectManagerName: "Harness Other Manager" }),
  ] }] });
function renderQueue(odooWrites) {
  return renderToStaticMarkup(React.createElement(CrmHandoverQueue, {
    hub: { handover: { loadedFor: "k1", data: queueData(odooWrites) } }, update() {}, withCompany: (u) => u, companyKey: "k1",
    companyParam: "1", waitingForCompany: false, call: async () => ({ status: 0, json: {} }), canAssignPm: true, isAdmin: true,
  }));
}
// The markup of one queue row (up to the next row), by its engagement id.
const rowOf = (markup, id) => { const at = markup.indexOf(`data-engagement="${id}"`); if (at < 0) return ""; const next = markup.indexOf("data-engagement=", at + 20); return markup.slice(at, next < 0 ? undefined : next); };
const queuedLabel = L.handoverReadyToStart;
const waitingLabel = "Waiting for a Project Manager";
for (const writes of ["on", "off"]) {
  const m = renderQueue(writes);
  check(`writes ${writes}: no PM chosen reads "${waitingLabel}"`, [true, false], [rowOf(m, NO_PM).includes(waitingLabel), rowOf(m, NO_PM).includes(queuedLabel)]);
  check(`writes ${writes}: a chosen PM reads "${queuedLabel}" (both rows), never "${waitingLabel}"`,
    [true, true, false, false], [rowOf(m, PM_SAVED_OFF).includes(queuedLabel), rowOf(m, PM_CHOSEN).includes(queuedLabel),
      rowOf(m, PM_SAVED_OFF).includes(waitingLabel), rowOf(m, PM_CHOSEN).includes(waitingLabel)]);
}
{
  const on = renderQueue("on"); const off = renderQueue("off");
  check("writes on: the old \"Odoo writes are off\" outcome and the switch-off banner are not shown", [false, false],
    [rowOf(on, PM_SAVED_OFF).includes(CRM_HANDOVER_OUTCOMES.ODOO_WRITES_OFF), on.includes(L.handoverSwitchOff)]);
  check("writes off: the outcome and the banner still say so (the note is true then)", [true, true],
    [rowOf(off, PM_SAVED_OFF).includes(CRM_HANDOVER_OUTCOMES.ODOO_WRITES_OFF), off.includes(L.handoverSwitchOff)]);
  check("writes on: the row still names its Project Manager", true, rowOf(on, PM_SAVED_OFF).includes("Harness Manager"));
}

// ── 1908c: the Contacts empty state ───────────────────────────────────────────────────────────────
console.log("-- 1908c the Contacts empty state");
{
  const actions = { setLiveMessage() {}, loadClientContacts() {}, submitAddContact() {} };
  const m = renderToStaticMarkup(React.createElement(ActionsContext.Provider, { value: actions },
    React.createElement(ContactsView, { currentCompany: 1, currentUser: { roleKey: "admin", name: "Fixture Admin" }, currentUserName: "Fixture Admin",
      clientContacts: [], contactsLoading: false, contactsError: null, contactSearch: "", setContactSearch() {},
      selectedCompanyKey: null, setSelectedCompanyKey() {}, addContact: null, setAddContact() {} })));
  const want = `${L.navLabel} → ${L.tabPipeline}`;
  check(`the empty state names "${want}", and "CRM Pipeline" appears nowhere`, [true, false], [m.includes(want), m.includes("CRM Pipeline")]);
}

// ── 1265: runBulkComplete, as shipped ─────────────────────────────────────────────────────────────
console.log("-- 1265 runBulkComplete skips a task awaiting approval");
{
  const src = fs.readFileSync(path.join(ROOT, "src", "App.jsx"), "utf8");
  let fnSrc = null;
  (function walk(node) {
    if (!node || typeof node !== "object" || fnSrc) return;
    if (node.type === "FunctionDeclaration" && node.id?.name === "runBulkComplete") { fnSrc = src.slice(node.start, node.end); return; }
    for (const k of Object.keys(node)) { const v = node[k]; if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v.type === "string") walk(v); }
  })(parse(src, { sourceType: "module", plugins: ["jsx"] }));
  check("runBulkComplete is found in App.jsx", true, Boolean(fnSrc));
  const PENDING = 7, OPEN = 8;
  const posted = []; let message = "";
  const scope = {
    setBulkBusy() {}, setBulkSel() {}, setLiveMessage: (m) => { if (m) message = m; }, loadApprovals: async () => {}, loadOdooData() {},
    isPendingApproval: (id) => id === PENDING, canApproveTaskId: () => true, currentUser: { odooId: 1, name: "Fixture" },
    canAdminEditTasks: false, canAssignEmployees: false, window: { setTimeout() {} },
    fetch: async (url) => { posted.push(url); return { status: 200, ok: true, json: async () => ({}) }; },
  };
  let run = null;
  try {
    // eslint-disable-next-line no-new-func
    run = new Function(...Object.keys(scope), `return (${fnSrc});`)(...Object.values(scope));
  } catch (err) { check("runBulkComplete evaluates", "ok", String(err.message).slice(0, 80)); }
  if (run) {
    await run([PENDING, OPEN]);
    check("a pending task passed in directly is not posted; the other one is", [`/integrations/odoo/tasks/${OPEN}/complete`], posted);
    check("the summary says it was skipped", true, /1 skipped \(awaiting approval\)/.test(message));
  }
}

console.log(`\n${pass} passed, ${fail} failed  (${pass + fail} assertions)`);
process.exit(fail ? 1 : 0);
