// Writes docs/crm-guides/labels.md: the wording table of the CRM, for the operator and the terminology owner.
//
//   node tools/crm-labels-export.mjs
//
// One row per user-facing text in shared/crm-vocabulary.mjs: every CRM_LABELS entry, every list label, every error
// and handover-outcome message, the report definitions, the Today digest, the stage hints and the notifications.
// Columns: Key, Current wording, Where it appears, and Agreed wording (blank). Rerunning keeps every Agreed wording
// already filled in, matched by Key; one whose key has left the code moves to a section at the end, never dropped.
//
// Read-only over the code: it parses source files and writes this one Markdown file. It starts no server, reads no
// .env and makes no network call.
//
// HOW "WHERE IT APPEARS" IS FOUND. Nothing here is a hand-kept list of usages:
//  * the rows come from the module's exports, in source order. An export of a shape this script does not know stops
//    it, so a new kind of text cannot be left out silently;
//  * the client side is every file under src/. A use of a vocabulary export is placed on a screen by CLIENT_SCREENS
//    below; a use inside a helper is followed to where the helper is used (in its file, and in the files importing
//    it) until a screen component is reached;
//  * the server side: an error or outcome code is found by its code string in server/ and shared/, and a message by
//    its member (CRM_ERRORS.X). From there the script follows the enclosing function up through its callers to the
//    requests (routes) that reach it; each request's screens are the places in src/ that send it. So an error is
//    listed where the person is when the request fails. A value stored in a module-level variable is followed to
//    the places that read it.
// The hand-kept parts are CLIENT_SCREENS (which component or region of a file is which screen) and OUTCOME_RECORDERS
// (below). Every name and anchor in them is checked against its file, so a renamed component stops the script instead
// of mislabelling rows.
//
// What the server side skips: a code only compared or listed (`code === "X"`, `new Set(["X"])`), a code sent with its
// own message (`deliveryError("X", "...")`, or `{ error: CRM_ERRORS.Y }` beside it), a caller that keeps only `.ok` or
// `.value` of an answer, and a request that answers with no CRM_ERRORS text at all. A handover outcome is always
// placed on the handover's row.
//
// A CODE THAT IS NOT THE ANSWER'S CODE. Many code strings are both a CRM_ERRORS key and a CRM_HANDOVER_OUTCOMES key
// (KNOWN_SHARED_CODES below). Where the server only records such a code as a handover outcome, or puts it in a data
// field the page words itself, the page shows other text, so the CRM_ERRORS row is not credited there:
//  * the handover attempt: an async function started detached (`void f().catch(...)`, not handed `res`) is followed
//    no further for an error's screens, since the request was answered without anything it returns or throws. Route
//    13 answers 202 and only then starts the attempt this way, and the attempt records every stop as an outcome;
//  * OUTCOME_RECORDERS below: a code passed to one (directly, or through a local variable) is recorded as the
//    handover's outcome, not answered;
//  * a code in a nested object (`odoo: { code: "X" }` in the answer, as Workload sends it) is a data field, not the
//    answer's code.
// A notification is still followed through a detached call: it is sent whatever the request answers.
//
// KNOWN LIMITS:
//  * server-side lists (CRM_STAGES and the rest) are read for their keys only, so a list's rows come from src/;
//  * OUTCOME_RECORDERS is kept by hand (each name is checked against its file). A new function that records a code as
//    an outcome without being listed there lets that code's error row name the Handover tab again;
//  * callers are followed by name and one step of local data: a helper whose answer is dropped further up can still
//    count, so a row can name a screen where that message cannot in fact appear. A row the script could not follow to
//    any screen says so, with the server file and line that hold the code.
//  * `--trace <key>[,<key>]` prints, for those rows, each server use and the requests it was followed to.
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parse } from "@babel/parser";
import _traverse from "@babel/traverse";
const traverse = _traverse.default ?? _traverse;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VOCAB_FILE = "shared/crm-vocabulary.mjs";
const OUT_FILE = "docs/crm-guides/labels.md";
const VOCAB = await import(pathToFileURL(path.join(ROOT, VOCAB_FILE)).href);
const warnings = [];
// --trace <key>[,<key>]: print each server use of those rows and the requests it was followed to.
const TRACE = process.argv.includes("--trace") ? String(process.argv[process.argv.indexOf("--trace") + 1] || "").split(",") : [];

// ── The screens ────────────────────────────────────────────────────────────────────────────────────────────────
// Per client file: `components` (top-level component name -> screen), `rules` (checked first, in order: `names` =
// a function or local constant the use sits in, `jsx` = a className of an enclosing element, `region` = [first line
// containing A, up to the first later line containing B, or the end]) and `default` (the screen of any other use).
// A screen reads "Area: detail"; the part before the colon is the heading the row is grouped under.
const S = {
  sidebar: "Sidebar: the page list",
  header: "CRM: the page header",
  tabBar: "CRM: the tab bar",
  tabUnavailable: "CRM: a tab the account cannot use",
  anyCrm: "Any CRM screen (the page or tab does not open)",
  today: "Today tab",
  pipeline: "Pipeline tab",
  pipelineLead: "Pipeline tab: the New lead panel",
  pipelineDialogs: "Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit)",
  pipelineBoard: "Pipeline tab: the board",
  pipelineLost: "Pipeline tab: the Lost opportunities list",
  signDialog: "Mark signed window (Pipeline and Engagements tabs)",
  renewals: "Renewals tab",
  engagements: "Engagements tab",
  clients: "Clients tab",
  clientForm: "New client form (Clients tab, and Create a new client on the Pipeline tab)",
  reports: "Reports tab",
  reportsDubai: "Reports tab: the Dubai clients section",
  handover: "Handover tab",
  handoverOutcome: "Handover tab: the outcome line on a handover's row",
  workload: "Workload tab",
  settingsCrm: "Settings: the CRM section",
  settingsRoles: "Settings: Roles & Positions, the CRM row",
  settingsServices: "Settings: Services & checklists",
  closings: "Closings page: the Edit engagement window",
  notifications: "Notifications: the bell at the top of every page",
  contacts: "Client Contacts page: the empty directory",
};
const AREA_ORDER = ["Sidebar", "CRM", "Any CRM screen (the page or tab does not open)", "Today tab", "Pipeline tab",
  "Mark signed window (Pipeline and Engagements tabs)", "Renewals tab", "Engagements tab", "Clients tab",
  "New client form (Clients tab, and Create a new client on the Pipeline tab)", "Reports tab", "Handover tab", "Workload tab",
  "Settings", "Closings page", "Client Contacts page", "Notifications"];
const SHARED_AREA = "Shared by several screens";
const UNTRACED_AREA = "Not traced to a screen";
// A row whose code the server only records as a handover outcome or sends in a data field: no screen shows its text.
const NOT_SHOWN_AREA = "Not shown with this wording";

const V = "src/components/views";
const CLIENT_SCREENS = {
  "src/lib/constants.js": { default: S.sidebar },
  "src/App.jsx": { rules: [
    { names: ["loadCrmSettings", "loadCrmRenewalSettings", "saveCrmRate", "saveCrmServiceFields", "saveCrmRenewalSettings"], screen: S.settingsCrm },
    { names: ["saveEngSetup", "deleteEngagement"], screen: S.closings },
    { names: ["saveService", "archiveService", "deleteService"], screen: S.settingsServices },
    { names: ["brandedPageMeta", "visibleNavItems"], screen: S.sidebar },
    { jsx: "topbar", screen: S.header },
  ] },
  [`${V}/SettingsView.jsx`]: { components: { SettingsView: S.settingsRoles }, default: S.settingsRoles },
  [`${V}/CrmSettingsSection.jsx`]: { components: { CrmSettingsSection: S.settingsCrm } },
  [`${V}/CrmHubView.jsx`]: {
    components: { CrmHubView: S.clients },
    rules: [
      { names: ["visibleTabs"], screen: S.tabBar },
      { names: ["openDraft", "setDraft", "submitDraft", "loadHandlers", "clientDraftPanel"], screen: S.clientForm },
      { region: ["const timer = useRef(null)", "const openDraft"], screen: S.clientForm },
      { jsx: "insights-tabs", screen: S.tabBar },
      // The body shown instead of a tab the account cannot use, one line per tab, up to the Clients tab's own body.
      { region: ['{tab === "pipeline" && !canPipeline', '{tab === "clients" && canFull'], screen: S.tabUnavailable },
    ],
  },
  [`${V}/CrmToday.jsx`]: { components: { CrmToday: S.today } },
  [`${V}/CrmPipeline.jsx`]: {
    components: { CrmPipeline: S.pipeline },
    rules: [
      { jsx: "crm2-lead", screen: S.pipelineLead },
      { jsx: "crm2-dialog", screen: S.pipelineDialogs },
      { jsx: "crm2-board", screen: S.pipelineBoard },
      { jsx: "crm2-lost", screen: S.pipelineLost },
    ],
  },
  [`${V}/CrmEngagements.jsx`]: { components: { CrmEngagements: S.engagements, SignDialogFields: S.signDialog } },
  [`${V}/CrmRenewals.jsx`]: { components: { CrmRenewals: S.renewals } },
  [`${V}/CrmReports.jsx`]: {
    components: { CrmReports: S.reports },
    rules: [{ names: ["DUBAI_GROUPS"], screen: S.reportsDubai }, { jsx: "crm2-dubai", screen: S.reportsDubai }],
  },
  [`${V}/CrmHandover.jsx`]: { components: { CrmHandoverQueue: S.handover, CrmWorkload: S.workload } },
  [`${V}/ContactsView.jsx`]: { components: { ContactsView: S.contacts } },
};
// Places the code shows a text it does not name by key: the handover outcome (stored on the row, then shown) and the
// notifications (stored, then listed under the bell). Each anchor is checked against its file.
const OUTCOME_DISPLAY = { file: `${V}/CrmHandover.jsx`, anchor: "{o.message}", screen: S.handoverOutcome };
const NOTIFICATION_DISPLAY = { file: "src/App.jsx", anchor: 'className="notif-dropdown-head">Notifications<', screen: S.notifications };
// Server functions that record a code as the handover's outcome instead of answering the request with it (route 13's
// local checks: localProblem's answer goes to recordRefusal). Each name is checked against its file.
const OUTCOME_RECORDERS = { "server/crm-handover.mjs": ["recordRefusal"] };
// The codes that are keys of both CRM_ERRORS and CRM_HANDOVER_OUTCOMES when this was written. The script compares
// this list with the module and warns when it no longer matches, so the header above cannot drift silently.
const KNOWN_SHARED_CODES = ["COMPANY_REQUIRED", "PARTNER_INVALID", "PARTNER_ALREADY_LINKED", "ODOO_UNAVAILABLE", "SAVE_FAILED",
  "TERM_INVALID", "ENGAGEMENT_STATE", "ODOO_COMPANY_NOT_VISIBLE", "PARTNER_REQUIRED", "PARTNER_MISMATCH", "PM_LOCKED",
  "ODOO_WRITES_OFF", "CRM_ODOO_WRITES_OFF", "DELIVERY_ROW_BUSY", "TASKS_INCOMPLETE", "NOT_A_CRM_ROW"];

// ── Rows, from the module's exports ───────────────────────────────────────────────────────────────────────────
const NOT_USER_FACING = { CRM_PAGE_KEY: "the page's internal key" };
const NON_TEXT_FIELDS = new Set(["key", "tab", "labelKey", "capability", "available"]);
const labelKeys = new Set(Object.keys(VOCAB.CRM_LABELS));
// id -> { id, exportName, wording: [lines], usages, screens, triggers (a notification's sending screens), files,
// through (rows of the module whose text contains this one) }
const rows = new Map();
const rowsOfExport = new Map(); // export -> [row ids]
const pointers = new Map(); // export -> Map(item key -> CRM_LABELS key): exports that only point at labels
const skipped = [];

function paramNames(fn) {
  const text = fn.toString();
  const m = text.match(/^\s*(?:async\s+)?(?:function\b[^(]*)?\(([^)]*)\)/) || text.match(/^\s*(?:async\s+)?([A-Za-z_$][\w$]*)\s*=>/);
  return m ? m[1].split(",").map((s) => s.replace(/=.*$/s, "").trim()).filter(Boolean) : [];
}
// A builder is shown called with {placeholders}; a wording that changes when one of them is 1 or empty is added.
function renderBuilder(fn) {
  const names = paramNames(fn);
  const call = (args) => { try { return String(fn(...args)); } catch { return null; } };
  const base = call(names.map((n) => `{${n}}`));
  const lines = [base ?? "(this wording could not be shown with sample values)"];
  const seen = new Set([base]);
  names.forEach((name, i) => {
    for (const [value, when] of [[1, `When {${name}} is 1`], ["", `When {${name}} is empty`]]) {
      const text = call(names.map((other, j) => (j === i ? value : `{${other}}`)));
      if (text === null || seen.has(text)) continue;
      if (base !== null && text === base.split(`{${name}}`).join(String(value))) continue; // only the value changed
      seen.add(text);
      lines.push(`${when}: ${text}`);
    }
  });
  return lines;
}
function addRow(exportName, id, value) {
  const wording = typeof value === "function" ? renderBuilder(value) : [String(value)];
  rows.set(id, { id, exportName, wording, usages: [], screens: new Set(), triggers: new Set(), files: new Set(), through: new Set() });
  if (!rowsOfExport.has(exportName)) rowsOfExport.set(exportName, []);
  rowsOfExport.get(exportName).push(id);
}

// ── Parsing ───────────────────────────────────────────────────────────────────────────────────────────────────
function listFiles(dir, exts, recurse) {
  const out = [];
  for (const entry of readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`;
    if (entry.isDirectory()) { if (recurse && entry.name !== "node_modules") out.push(...listFiles(rel, exts, recurse)); }
    else if (exts.some((e) => entry.name.endsWith(e)) && !/\.test\.[a-z]+$/.test(entry.name)) out.push(rel);
  }
  return out.sort();
}
const keyName = (k) => (!k ? null : k.type === "Identifier" ? k.name : k.type === "StringLiteral" ? k.value : null);
const HTTP = new Set(["get", "post", "put", "patch", "delete", "all", "use"]);
function routeOfCall(node) {
  const c = node.callee;
  if (c && c.type === "MemberExpression" && !c.computed && c.object.type === "Identifier" && c.object.name === "app"
    && c.property.type === "Identifier" && HTTP.has(c.property.name) && node.arguments[0] && node.arguments[0].type === "StringLiteral")
    return `${c.property.name.toUpperCase()} ${node.arguments[0].value}`;
  return null;
}
const HANDLER_ROUTES = new Map(); // property or identifier registered as a route handler -> Set(route)
const ALL_ROUTES = new Set();
const addTo = (map, key, value) => { if (!map.has(key)) map.set(key, new Set()); map.get(key).add(value); };
const pushTo = (map, key, value) => { if (!map.has(key)) map.set(key, []); map.get(key).push(value); };

function load(file) {
  const code = readFileSync(path.join(ROOT, file), "utf8");
  const ast = parse(code, { sourceType: "module", plugins: ["jsx"], errorRecovery: true, allowAwaitOutsideFunction: true,
    allowReturnOutsideFunction: true, allowImportExportEverywhere: true });
  const info = { file, code, ast, program: null, imports: new Map(), exports: new Map(), memberMentions: new Map(),
    strings: [], templates: [], computedLabelLookup: false };
  traverse(ast, {
    Program(p) { info.program = p; },
    ImportDeclaration(p) {
      const src = p.node.source.value;
      const from = src.startsWith(".") ? path.posix.normalize(path.posix.join(path.posix.dirname(file), src)) : src;
      for (const s of p.node.specifiers) info.imports.set(s.local.name, { file: from, name: s.type === "ImportDefaultSpecifier" ? "default" : s.type === "ImportNamespaceSpecifier" ? "*" : keyName(s.imported) });
    },
    ExportNamedDeclaration(p) {
      const d = p.node.declaration;
      if (d && d.id) info.exports.set(d.id.name, d.id.name);
      if (d && d.declarations) for (const x of d.declarations) if (x.id.type === "Identifier") info.exports.set(x.id.name, x.id.name);
      for (const s of p.node.specifiers || []) if (s.local) info.exports.set(keyName(s.exported), s.local.name);
    },
    ExportDefaultDeclaration(p) {
      const d = p.node.declaration;
      info.exports.set("default", d.type === "Identifier" ? d.name : d.id ? d.id.name : "default");
    },
    CallExpression(p) {
      const route = routeOfCall(p.node);
      if (!route) return;
      ALL_ROUTES.add(route);
      for (const a of p.node.arguments.slice(1)) {
        if (a.type === "MemberExpression" && !a.computed) addTo(HANDLER_ROUTES, a.property.name, route);
        else if (a.type === "Identifier") addTo(HANDLER_ROUTES, a.name, route);
      }
    },
    MemberExpression(p) { if (!p.node.computed && p.node.property.type === "Identifier") pushTo(info.memberMentions, p.node.property.name, p); },
    StringLiteral(p) { info.strings.push(p); },
    TemplateLiteral(p) { info.templates.push(p); },
  });
  return info;
}

const labels = new WeakMap();
function labelOf(fp) {
  if (labels.has(fp.node)) return labels.get(fp.node);
  const n = fp.node, parent = fp.parent;
  let label = null;
  if (parent.type === "CallExpression" && parent.arguments.includes(n) && routeOfCall(parent)) label = { route: routeOfCall(parent) };
  else if (n.id && n.id.name) label = { name: n.id.name };
  else if (parent.type === "VariableDeclarator" && parent.init === n && parent.id.type === "Identifier") label = { name: parent.id.name };
  else if (parent.type === "ObjectProperty" && parent.value === n && !parent.computed) label = { name: keyName(parent.key), property: true };
  else if ((n.type === "ObjectMethod" || n.type === "ClassMethod") && !n.computed) label = { name: keyName(n.key), property: true };
  else if (parent.type === "AssignmentExpression" && parent.right === n) {
    const l = parent.left;
    label = l.type === "Identifier" ? { name: l.name } : l.type === "MemberExpression" && !l.computed ? { name: l.property.name, property: true } : null;
  }
  if (label && label.name === null) label = null;
  labels.set(fp.node, label);
  return label;
}
function bindingOf(fp, label) {
  if (label.property) return null;
  const n = fp.node, parent = fp.parent;
  if (n.type === "FunctionDeclaration") return fp.scope.parent ? fp.scope.parent.getBinding(n.id.name) : null;
  if (parent.type === "VariableDeclarator") return fp.parentPath.scope.getBinding(label.name);
  if (parent.type === "AssignmentExpression") return fp.parentPath.scope.getBinding(label.name);
  return null;
}
// The names a use sits in, innermost first: enclosing functions and the constants being declared.
function nameChain(p) {
  const names = [];
  for (let q = p; q; q = q.parentPath) {
    if (q.isFunction()) { const l = labelOf(q); if (l && l.name) names.push(l.name); }
    else if (q.isVariableDeclarator() && q.node.id.type === "Identifier") names.push(q.node.id.name);
  }
  return names;
}
function topName(p) {
  let q = p;
  while (q.parentPath && !q.parentPath.isProgram()) {
    if (q.isVariableDeclarator() && q.parentPath.parentPath && (q.parentPath.parentPath.isProgram() || q.parentPath.parentPath.isExportNamedDeclaration()))
      return q.node.id.type === "Identifier" ? q.node.id.name : null;
    q = q.parentPath;
  }
  const s = q.node;
  const d = s.declaration || s;
  return d.id && d.id.name ? d.id.name : null;
}

const SERVER = [...listFiles("server", [".js", ".mjs"], false), ...listFiles("shared", [".mjs"], false).filter((f) => f !== VOCAB_FILE)].map(load);
const CLIENT = listFiles("src", [".js", ".jsx", ".mjs"], true).map(load);
const VOCAB_INFO = load(VOCAB_FILE);
const byFile = new Map([...SERVER, ...CLIENT].map((i) => [i.file, i]));

// ── The rows (source order) ───────────────────────────────────────────────────────────────────────────────────
const exportOrder = [];
for (const stmt of VOCAB_INFO.ast.program.body) {
  if (stmt.type !== "ExportNamedDeclaration" || !stmt.declaration) continue;
  const d = stmt.declaration;
  if (d.id) exportOrder.push(d.id.name);
  for (const x of d.declarations || []) exportOrder.push(x.id.name);
}
const missingFromOrder = Object.keys(VOCAB).filter((k) => !exportOrder.includes(k));
if (missingFromOrder.length) throw new Error(`exports not found in source order: ${missingFromOrder.join(", ")}`);
for (const name of exportOrder) {
  const value = VOCAB[name];
  if (NOT_USER_FACING[name]) { skipped.push(`${name} (${NOT_USER_FACING[name]})`); continue; }
  if (typeof value === "function") { skipped.push(`${name} (a helper, no text of its own)`); continue; }
  if (typeof value === "string") { addRow(name, name, value); continue; }
  if (Array.isArray(value)) {
    if (value.every((item) => item && typeof item.labelKey === "string")) {
      pointers.set(name, new Map(value.map((item) => [item.key, item.labelKey])));
      skipped.push(`${name} (points at CRM_LABELS entries; its uses are counted on them)`);
      continue;
    }
    for (const item of value) {
      if (!item || typeof item.key !== "string") throw new Error(`${name}: an item without a key`);
      const fields = Object.entries(item).filter(([field, v]) => !NON_TEXT_FIELDS.has(field) && (typeof v === "string" || typeof v === "function"));
      const unknown = Object.entries(item).filter(([field, v]) => !NON_TEXT_FIELDS.has(field) && typeof v !== "string" && typeof v !== "function");
      if (unknown.length) throw new Error(`${name}.${item.key}: field(s) of an unknown shape: ${unknown.map(([f]) => f).join(", ")}`);
      for (const [field, v] of fields) addRow(name, fields.length === 1 && field === "label" ? `${name}.${item.key}` : `${name}.${item.key}.${field}`, v);
    }
    continue;
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value);
    if (entries.length && entries.every(([, v]) => typeof v === "string" && labelKeys.has(v)) && name !== "CRM_LABELS") {
      pointers.set(name, new Map(entries));
      skipped.push(`${name} (points at CRM_LABELS entries; its uses are counted on them)`);
      continue;
    }
    for (const [k, v] of entries) {
      if (typeof v !== "string" && typeof v !== "function") throw new Error(`${name}.${k}: a value of an unknown shape`);
      addRow(name, `${name}.${k}`, v);
    }
    continue;
  }
  throw new Error(`${name}: an export of an unknown shape`);
}

// ── Where each row is used ────────────────────────────────────────────────────────────────────────────────────
// A use names one row, every row of an export ("*"), or, for a pointer export, the CRM_LABELS rows it points at.
function targetsOf(exportName, member) {
  if (pointers.has(exportName)) {
    const map = pointers.get(exportName);
    const keys = member !== "*" && map.has(member) ? [map.get(member)] : [...map.values()];
    return keys.map((k) => `CRM_LABELS.${k}`);
  }
  if (member !== "*" && rows.has(`${exportName}.${member}`)) return [`${exportName}.${member}`];
  return rowsOfExport.get(exportName) || [];
}
function record(ids, info, p, side) { for (const id of ids) if (rows.has(id)) rows.get(id).usages.push({ info, path: p, side }); }

// Server side: only these exports carry text the server sends; lists are read there for their keys.
const SERVER_TEXT = new Set(["CRM_ERRORS", "CRM_HANDOVER_OUTCOMES", "CRM_LABELS", "CRM_NOTIFICATIONS", "CRM_CLIENT_STATUS"]);
function scanVocabularyUses(info, side) {
  for (const [local, imp] of info.imports) {
    if (imp.file !== VOCAB_FILE || !(imp.name in VOCAB)) continue;
    const exportName = imp.name;
    if (side === "server" && !SERVER_TEXT.has(exportName)) continue;
    const binding = info.program.scope.getBinding(local);
    for (const ref of binding ? binding.referencePaths : []) {
      const parent = ref.parent;
      if (parent.type === "MemberExpression" && parent.object === ref.node) {
        const member = !parent.computed ? parent.property.name : parent.property.type === "StringLiteral" ? parent.property.value : null;
        if (member === null) {
          // `CRM_LOST_REASONS[0].key`: an item read only for a field that holds no text shows none of the list's wording.
          const up = ref.parentPath.parentPath;
          if (up && up.isMemberExpression() && up.node.object === parent && !up.node.computed && NON_TEXT_FIELDS.has(up.node.property.name)) continue;
          if (exportName === "CRM_LABELS") { info.computedLabelLookup = true; continue; } // looked up by name: see below
          if (side === "server" && (exportName === "CRM_ERRORS" || exportName === "CRM_HANDOVER_OUTCOMES")) continue; // the code string carries it
          record(targetsOf(exportName, "*"), info, ref, side);
        } else record(targetsOf(exportName, member), info, ref, side);
      } else if (!ref.parentPath.isExportSpecifier()) record(targetsOf(exportName, "*"), info, ref, side);
    }
  }
  // CRM_LABELS[name] on a page: the names are string constants in the same file (for example DUBAI_GROUPS). Only
  // names with a capital letter count, so a plain word such as "all" or "archived" used for something else is not
  // taken for one. (The server's one such lookup goes through CRM_CLIENT_STATUS, counted above.)
  if (side === "client" && info.computedLabelLookup) for (const s of info.strings) if (labelKeys.has(s.node.value) && /[A-Z]/.test(s.node.value)) record([`CRM_LABELS.${s.node.value}`], info, s, side);
}
for (const info of CLIENT) scanVocabularyUses(info, "client");
for (const info of SERVER) scanVocabularyUses(info, "server");
// Error and outcome codes, by their code string on the server.
const codeRows = new Map();
for (const exportName of ["CRM_ERRORS", "CRM_HANDOVER_OUTCOMES"]) for (const code of Object.keys(VOCAB[exportName])) if (/^[A-Z][A-Z0-9_]+$/.test(code)) pushTo(codeRows, code, `${exportName}.${code}`);
for (const info of SERVER) for (const s of info.strings) {
  const ids = codeRows.get(s.node.value);
  if (!ids) continue;
  if (s.parentPath.isImportDeclaration() || s.parentPath.isExportDeclaration() || (s.parentPath.isObjectProperty() && s.parent.key === s.node)) continue;
  if (readsTheCode(s)) continue;
  record(ids, info, s, "server");
}
// `outcome.code === "ODOO_WRITES_OFF"`, `case "X":` and `new Set(["X", ...])` read a code; they do not answer with it.
function readsTheCode(p) {
  const parent = p.parentPath;
  if (parent.isBinaryExpression() && ["===", "!==", "==", "!="].includes(parent.node.operator)) return true;
  if (parent.isSwitchCase() && parent.node.test === p.node) return true;
  if (parent.isArrayExpression()) {
    const up = parent.parentPath;
    return up.isNewExpression() || (up.isMemberExpression() && up.node.object === parent.node);
  }
  return false;
}
// A code built from parts, such as `DELIVERY_${code}` with code "PROJECT_MISSING" or "PROJECT_ARCHIVED".
for (const info of SERVER) for (const t of info.templates) {
  if (!t.node.expressions.length) continue;
  for (const value of new Set(resolveText(t))) if (codeRows.has(value)) record(codeRows.get(value), info, t, "server");
}

// ── Client screens ────────────────────────────────────────────────────────────────────────────────────────────
function lineOf(info, anchor, from = 0) {
  const lines = info.code.split(/\r?\n/);
  for (let i = from; i < lines.length; i += 1) if (lines[i].includes(anchor)) return i + 1;
  return 0;
}
// Every name, anchor and component in CLIENT_SCREENS must exist in its file.
for (const [file, cfg] of Object.entries(CLIENT_SCREENS)) {
  const info = byFile.get(file);
  if (!info) throw new Error(`CLIENT_SCREENS names ${file}, which does not exist`);
  const declared = (name) => new RegExp(`\\b(?:const|let|var|function)\\s+${name}\\b`).test(info.code);
  for (const name of Object.keys(cfg.components || {})) if (!declared(name)) throw new Error(`${file}: component ${name} not found`);
  for (const rule of cfg.rules || []) {
    for (const name of rule.names || []) if (!declared(name)) throw new Error(`${file}: ${name} not found`);
    if (rule.jsx && !new RegExp(`className="[^"]*\\b${rule.jsx}\\b`).test(info.code)) throw new Error(`${file}: className ${rule.jsx} not found`);
    if (rule.region) {
      const start = lineOf(info, rule.region[0]);
      if (!start) throw new Error(`${file}: anchor ${rule.region[0]} not found`);
      const end = rule.region[1] === null ? Infinity : lineOf(info, rule.region[1], start);
      if (!end) throw new Error(`${file}: anchor ${rule.region[1]} not found after ${rule.region[0]}`);
      rule.lines = [start, end];
    }
  }
}
for (const d of [OUTCOME_DISPLAY, NOTIFICATION_DISPLAY]) if (!byFile.get(d.file) || !byFile.get(d.file).code.includes(d.anchor)) throw new Error(`${d.file}: ${d.anchor} not found`);
// The binding of each OUTCOME_RECORDERS name: exactly one declaration of it in its file, or the script stops.
const RECORDER_BINDINGS = new Set();
for (const [file, names] of Object.entries(OUTCOME_RECORDERS)) {
  const info = byFile.get(file);
  if (!info) throw new Error(`OUTCOME_RECORDERS names ${file}, which does not exist`);
  for (const name of names) {
    const found = [];
    info.program.traverse({
      FunctionDeclaration(p) { if (p.node.id && p.node.id.name === name) found.push(p.parentPath.scope.getBinding(name)); },
      VariableDeclarator(p) { if (p.node.id.type === "Identifier" && p.node.id.name === name) found.push(p.scope.getBinding(name)); },
    });
    if (found.length !== 1 || !found[0]) throw new Error(`${file}: OUTCOME_RECORDERS names ${name}, declared ${found.length} times there`);
    RECORDER_BINDINGS.add(found[0]);
  }
}
{
  const shared = Object.keys(VOCAB.CRM_ERRORS).filter((code) => Object.prototype.hasOwnProperty.call(VOCAB.CRM_HANDOVER_OUTCOMES, code));
  const added = shared.filter((c) => !KNOWN_SHARED_CODES.includes(c)), gone = KNOWN_SHARED_CODES.filter((c) => !shared.includes(c));
  if (added.length || gone.length) warnings.push(`KNOWN_SHARED_CODES is out of date (now in both: ${added.join(", ") || "none"}; no longer in both: ${gone.join(", ") || "none"}); check that each new one's error row names only screens that show its CRM_ERRORS text`);
}

function jsxClasses(p) {
  const out = new Set();
  for (let q = p; q; q = q.parentPath) {
    if (!q.isJSXElement()) continue;
    for (const attr of q.node.openingElement.attributes) {
      if (attr.type === "JSXAttribute" && attr.name.name === "className" && attr.value && attr.value.type === "StringLiteral")
        for (const token of attr.value.value.split(/\s+/)) out.add(token);
    }
  }
  return out;
}
// The screens of one place in a client file, or [] when it leads nowhere (then the caller uses the file's default).
function clientScreensOf(info, p, seen = new Set()) {
  const cfg = CLIENT_SCREENS[info.file] || {};
  const line = p.node.loc ? p.node.loc.start.line : 0;
  const chain = nameChain(p);
  for (const rule of cfg.rules || []) {
    if (rule.names && chain.some((n) => rule.names.includes(n))) return [rule.screen];
    if (rule.jsx && jsxClasses(p).has(rule.jsx)) return [rule.screen];
    if (rule.lines && line >= rule.lines[0] && line < rule.lines[1]) return [rule.screen];
  }
  const top = topName(p);
  if (!top) return [];
  if (cfg.components && cfg.components[top]) return [cfg.components[top]];
  const key = `${info.file}#${top}`;
  if (seen.has(key)) return [];
  seen.add(key);
  // A helper: its screens are those of the places that use it, in this file and in the files importing it.
  const out = new Set();
  const binding = info.program.scope.getBinding(top);
  for (const ref of binding ? binding.referencePaths : []) {
    if (ref.parentPath.isExportSpecifier() || ref.parentPath.isExportDefaultDeclaration()) continue;
    for (const s of clientScreensOf(info, ref, seen)) out.add(s);
  }
  const exportedAs = [...info.exports].filter(([, local]) => local === top).map(([exported]) => exported);
  for (const other of CLIENT) for (const [local, imp] of other.imports) {
    if (imp.file.replace(/\.(jsx?|mjs)$/, "") !== info.file.replace(/\.(jsx?|mjs)$/, "") || !exportedAs.includes(imp.name)) continue;
    const b = other.program.scope.getBinding(local);
    for (const ref of b ? b.referencePaths : []) for (const s of clientScreensOf(other, ref, seen)) out.add(s);
  }
  return [...out];
}
function clientScreensOrDefault(info, p) {
  const found = clientScreensOf(info, p);
  if (found.length) return found;
  const cfg = CLIENT_SCREENS[info.file];
  if (cfg && cfg.default) return [cfg.default];
  const where = `${info.file}:${p.node.loc ? p.node.loc.start.line : "?"}`;
  warnings.push(`no screen named for ${where}; add it to CLIENT_SCREENS`);
  return [`${shortFile(info.file)} (screen not named yet)`];
}

// ── Requests the client sends, and their screens ──────────────────────────────────────────────────────────────
function resolveText(np, depth = 0) {
  if (!np || !np.node || depth > 8) return [];
  const n = np.node;
  if (n.type === "StringLiteral") return [n.value];
  if (n.type === "TemplateLiteral") {
    let acc = [""];
    n.quasis.forEach((q, i) => {
      acc = acc.map((s) => s + q.value.cooked);
      if (i < n.expressions.length) {
        const values = resolveText(np.get(`expressions.${i}`), depth + 1);
        acc = acc.flatMap((s) => (values.length ? values.map((v) => s + v) : [s + (s.endsWith("/") ? ":param" : "")]));
      }
    });
    return acc;
  }
  if (n.type === "Identifier") {
    const b = np.scope.getBinding(n.name);
    return b && b.constant && b.path.isVariableDeclarator() && b.path.node.init ? resolveText(b.path.get("init"), depth + 1) : [];
  }
  if (n.type === "ConditionalExpression") return [...resolveText(np.get("consequent"), depth + 1), ...resolveText(np.get("alternate"), depth + 1)];
  if (n.type === "LogicalExpression") return [...resolveText(np.get("left"), depth + 1), ...resolveText(np.get("right"), depth + 1)];
  if (n.type === "BinaryExpression" && n.operator === "+") {
    const left = resolveText(np.get("left"), depth + 1), right = resolveText(np.get("right"), depth + 1);
    return left.flatMap((l) => (right.length ? right.map((r) => l + r) : [l]));
  }
  if (n.type === "CallExpression" && n.arguments.length) return resolveText(np.get("arguments.0"), depth + 1); // a wrapper, e.g. withCompany(url)
  return [];
}
const METHODS = /^(GET|POST|PUT|PATCH|DELETE)$/;
function methodsOf(call) {
  const a0 = call.node.arguments[0];
  if (a0 && a0.type === "StringLiteral" && METHODS.test(a0.value)) return [a0.value];
  for (const a of call.node.arguments) {
    if (a.type !== "ObjectExpression") continue;
    const m = a.properties.find((pr) => pr.type === "ObjectProperty" && keyName(pr.key) === "method");
    if (!m) continue;
    const v = m.value;
    if (v.type === "StringLiteral") return [v.value.toUpperCase()];
    if (v.type === "ConditionalExpression") return [v.consequent, v.alternate].filter((x) => x.type === "StringLiteral").map((x) => x.value.toUpperCase());
  }
  return ["GET"];
}
function matchRoutes(method, url) {
  const segs = url.split("?")[0].replace(/\/+$/, "").split("/");
  let best = [], bestLoose = Infinity;
  for (const key of ALL_ROUTES) {
    const [m, p] = key.split(" ");
    if (m === "USE" || (m !== method && m !== "ALL")) continue;
    const ps = p.split("/");
    if (ps.length !== segs.length || !ps.every((s, i) => s === segs[i] || (s.startsWith(":") && segs[i] !== ""))) continue;
    const loose = ps.filter((s, i) => s.startsWith(":") && !segs[i].startsWith(":")).length; // a named segment taken as a parameter
    if (loose < bestLoose) { best = [key]; bestLoose = loose; } else if (loose === bestLoose) best.push(key);
  }
  return best;
}
const REQUESTS = []; // { route, info, path }
for (const info of CLIENT) {
  info.program.traverse({
    CallExpression(p) {
      if (p.parentPath.isCallExpression() && p.parent.arguments.includes(p.node)) return; // the outer call reads it
      for (let i = 0; i < p.node.arguments.length; i += 1) {
        const urls = resolveText(p.get(`arguments.${i}`)).filter((u) => u.startsWith("/integrations/"));
        if (!urls.length) continue;
        for (const method of methodsOf(p)) for (const url of urls) for (const route of matchRoutes(method, url)) REQUESTS.push({ route, info, path: p });
        break;
      }
    },
  });
}
// Plain words for a request that no screen sends (checked: each must still be a request the server answers).
const NO_PAGE_NOTES = {
  "POST /integrations/odoo/engagements/:id/materialize": "only after a by-hand request, which no screen sends, that adds a month's tasks to a CRM delivery row",
};
for (const route of Object.keys(NO_PAGE_NOTES)) if (!ALL_ROUTES.has(route)) throw new Error(`NO_PAGE_NOTES names ${route}, which the server no longer answers`);
const routeScreenMemo = new Map();
function screensOfRoute(route) {
  if (routeScreenMemo.has(route)) return routeScreenMemo.get(route);
  let screens;
  if (route.startsWith("USE ")) screens = route.startsWith("USE /integrations/crm") ? [S.anyCrm] : [];
  else {
    const set = new Set();
    for (const r of REQUESTS) if (r.route === route) for (const s of clientScreensOrDefault(r.info, r.path)) set.add(s);
    screens = set.size ? [...set] : [`Not on a page: ${NO_PAGE_NOTES[route] || `no screen sends the request ${route}`}`];
  }
  routeScreenMemo.set(route, screens);
  return screens;
}

// ── Server: from a place in the code to the requests that reach it ────────────────────────────────────────────
const ROUTE_KEY = /^(GET|POST|PUT|PATCH|DELETE|USE) \//;
// One memo per way of following: `dataOnly` (the answer is a returned value, so a caller that drops it does not count)
// and `responseOnly` (only what can reach the request's answer counts: not a detached call, not an outcome recorder).
const routeMemos = new Map();
const memoFor = (dataOnly, responseOnly) => {
  const key = `${dataOnly}|${responseOnly}`;
  if (!routeMemos.has(key)) routeMemos.set(key, new Map());
  return routeMemos.get(key);
};
// A code the function RETURNS (rather than sends with `res`) reaches only the callers that keep the answer: a caller
// that reads `.ok` or `.value` of it, negates it or tests it has dropped the code.
function isReturnedData(p) {
  for (let q = p.parentPath; q && !q.isFunction(); q = q.parentPath) {
    if (q.isCallExpression() && q.node.arguments.some((a) => a.type === "Identifier" && a.name === "res")) return false;
    if (q.isReturnStatement()) return true;
  }
  return false;
}
// Reading one of these from an answer passes its code or message on; reading anything else (`.ok`, `.value`,
// `.highWater`), negating it or testing it does not.
const CARRIERS = new Set(["code", "error", "message", "fail"]);
// A call to one of OUTCOME_RECORDERS: its callee is bound to the declaration found for it (RECORDER_BINDINGS).
const recordsAnOutcome = (call) => call.isCallExpression() && call.node.callee.type === "Identifier"
  && RECORDER_BINDINGS.has(call.scope.getBinding(call.node.callee.name));
// `outcomes`: a value handed to an outcome recorder is recorded as the handover's outcome, not passed on.
function valueDropped(v, depth = 0, outcomes = false) {
  while ((v.parentPath.isConditionalExpression() && v.parent.test !== v.node) || v.parentPath.isLogicalExpression() || v.parentPath.isAwaitExpression()) v = v.parentPath;
  const use = v.parentPath;
  if (use.isMemberExpression() && use.node.object === v.node) return !(!use.node.computed && CARRIERS.has(use.node.property.name));
  if (use.isUnaryExpression({ operator: "!" })) return true;
  if ((use.isIfStatement() || use.isConditionalExpression()) && use.node.test === v.node) return true;
  if (outcomes && use.node.arguments && use.node.arguments.includes(v.node) && recordsAnOutcome(use)) return true;
  if (use.isVariableDeclarator() && use.node.init === v.node && depth < 3) {
    const id = use.node.id;
    if (id.type === "ObjectPattern") return !id.properties.some((pr) => pr.type === "RestElement" || CARRIERS.has(keyName(pr.key)));
    const b = id.type === "Identifier" ? use.scope.getBinding(id.name) : null;
    return Boolean(b) && b.referencePaths.length > 0 && b.referencePaths.every((r) => valueDropped(r, depth + 1, outcomes));
  }
  return false;
}
function dropsTheAnswer(mention, outcomes = false) {
  const call = mention.parentPath;
  if (!call || !call.isCallExpression() || call.node.callee !== mention.node) return false;
  return valueDropped(call, 0, outcomes);
}
// A call whose promise is dropped (`void f(...)`, or `f(...).catch(...)` as a statement) and that is not handed `res`.
// For an async function nothing it returns or throws reaches the request's answer: route 13 answers 202, then starts
// the handover attempt this way.
function detachedCall(mention) {
  const call = mention.parentPath;
  if (!call || !call.isCallExpression() || call.node.callee !== mention.node) return false;
  if (call.node.arguments.some((a) => a.type === "Identifier" && a.name === "res")) return false;
  let top = call;
  while (top.parentPath.isMemberExpression() && top.parent.object === top.node && !top.parent.computed
    && ["then", "catch", "finally"].includes(top.parent.property.name)
    && top.parentPath.parentPath.isCallExpression() && top.parentPath.parent.callee === top.parent) top = top.parentPath.parentPath;
  return top.parentPath.isUnaryExpression({ operator: "void" }) || (top !== call && top.parentPath.isExpressionStatement());
}
// `x.name(...)` can call a function handed out as a property (ctx.fail, runner.run) unless `x` is plainly something
// else: a global (JSON, Math), a package import, or an object built with `new` (AsyncLocalStorage's own .run).
function couldHoldIt(member) {
  const obj = member.node.object;
  if (obj.type !== "Identifier") return true;
  const b = member.scope.getBinding(obj.name);
  if (!b) return false;
  if (b.kind === "module") return b.path.parent.source.value.startsWith(".");
  const init = b.path.isVariableDeclarator() ? b.path.node.init : null;
  return !(init && init.type === "NewExpression");
}
function routesOfFunction(info, fp, label, seen, dataOnly = false, responseOnly = false) {
  const node = fp.node;
  const memo = memoFor(dataOnly, responseOnly);
  if (memo.has(node)) return memo.get(node);
  if (seen.has(node)) return new Set();
  seen.add(node);
  const binding = bindingOf(fp, label);
  const memberNames = new Set(label.property ? [label.name] : []);
  const refs = [];
  if (binding) {
    for (const r of binding.referencePaths) {
      if (r.parentPath.isObjectProperty() && r.parent.value === r.node && !r.parent.computed) memberNames.add(keyName(r.parent.key));
      else if (!r.parentPath.isExportSpecifier()) refs.push({ info, path: r });
    }
    if (binding.scope.path.isProgram()) {
      for (const other of SERVER) for (const [local, imp] of other.imports) {
        if (imp.file !== info.file || imp.name !== label.name) continue;
        const b = other.program.scope.getBinding(local);
        for (const r of b ? b.referencePaths : []) refs.push({ info: other, path: r });
      }
    }
  }
  const direct = new Set();
  for (const m of memberNames) for (const r of HANDLER_ROUTES.get(m) || []) direct.add(r);
  if (binding && binding.scope.path.isProgram()) for (const r of HANDLER_ROUTES.get(label.name) || []) direct.add(r);
  if (direct.size) { memo.set(node, direct); return direct; }
  for (const m of memberNames) for (const other of SERVER) for (const r of other.memberMentions.get(m) || []) if (couldHoldIt(r)) refs.push({ info: other, path: r });
  const out = new Set();
  for (const ref of refs) {
    if (dataOnly && dropsTheAnswer(ref.path, responseOnly)) continue;
    if (responseOnly && node.async && detachedCall(ref.path)) continue;
    for (const route of routesOfSite(ref.info, ref.path, seen, false, responseOnly)) out.add(route);
  }
  memo.set(node, out);
  return out;
}
// A value stored in a module-level variable is shown wherever that variable is read (crmUnavailable, read by the
// CRM gate). One local variable may sit in between: `const decision = check(); crmUnavailable = { code: decision.code }`.
function moduleVariableRoutes(info, p, seen, hop, responseOnly = false) {
  const out = new Set();
  const holder = p.findParent((q) => q.isFunction() || q.isAssignmentExpression() || q.isVariableDeclarator());
  if (!holder || holder.isFunction()) return out;
  const id = holder.isAssignmentExpression() ? holder.node.left : holder.node.id;
  const b = id && id.type === "Identifier" ? holder.scope.getBinding(id.name) : null;
  if (!b || seen.has(b)) return out;
  seen.add(b);
  // A read that only tests the variable (`if (crmUnavailable)`) shows its own text, not the stored one.
  if (b.scope.path.isProgram()) { for (const r of b.referencePaths) if (!valueDropped(r)) for (const x of routesOfSite(info, r, seen, false, responseOnly)) out.add(x); }
  else if (hop === 0) for (const r of b.referencePaths) if (!valueDropped(r)) for (const x of moduleVariableRoutes(info, r, seen, 1, responseOnly)) out.add(x);
  return out;
}
function routesOfSite(info, p, seen = new Set(), dataOnly = false, responseOnly = false) {
  const out = new Set();
  const listed = p.findParent((q) => q.isArrayExpression() && q.node.elements[0] && q.node.elements[0].type === "StringLiteral" && ROUTE_KEY.test(q.node.elements[0].value));
  if (listed) { out.add(listed.node.elements[0].value); return out; }
  for (const x of moduleVariableRoutes(info, p, seen, 0, responseOnly)) out.add(x);
  for (let fp = p.getFunctionParent(); fp; fp = fp.parentPath ? fp.parentPath.getFunctionParent() : null) {
    const label = labelOf(fp);
    if (!label) continue;
    if (label.route) out.add(label.route);
    else for (const x of routesOfFunction(info, fp, label, seen, dataOnly, responseOnly)) out.add(x);
    break;
  }
  return out;
}

// ── Screens per row ───────────────────────────────────────────────────────────────────────────────────────────
function shortFile(file) { return file.replace(/^src\/components\//, "").replace(/^src\//, ""); }
// An error code string is CRM_ERRORS text only on a request that answers with CRM_ERRORS: one reached by a use of
// CRM_ERRORS (crmFail's CRM_ERRORS[code] among them). The same code string elsewhere (another page's own
// "NOT_FOUND") is not this module's text; nor is a code thrown or sent together with its own message.
const CRM_ERROR_ROUTES = new Set();
for (const info of SERVER) for (const [local, imp] of info.imports) {
  if (imp.file !== VOCAB_FILE || imp.name !== "CRM_ERRORS") continue;
  const b = info.program.scope.getBinding(local);
  for (const ref of b ? b.referencePaths : []) for (const route of routesOfSite(info, ref)) CRM_ERROR_ROUTES.add(route);
}
function fieldOf(p) {
  for (let q = p.parentPath; q && !q.isFunction(); q = q.parentPath) if (q.isObjectProperty() && !q.node.computed) return keyName(q.node.key);
  return null;
}
const readerMemo = new Map();
function fieldReaders(field) {
  if (!readerMemo.has(field)) {
    const set = new Set();
    for (const info of CLIENT) for (const m of info.memberMentions.get(field) || []) for (const s of clientScreensOrDefault(info, m)) set.add(s);
    readerMemo.set(field, [...set]);
  }
  return readerMemo.get(field);
}
// A code sent beside a message of its own: `deliveryError("X", "...")`, or `refusal(res, 409, "X", { error: ... })`.
const sentWithOwnMessage = (p) => p.parentPath.isCallExpression()
  && p.parent.arguments.some((a) => a !== p.node && ((a.type === "StringLiteral" && /\s/.test(a.value)) || a.type === "TemplateLiteral"
    || (a.type === "ObjectExpression" && a.properties.some((pr) => pr.type === "ObjectProperty" && !pr.computed && keyName(pr.key) === "error"))));
// `odoo = { available: false, code: "X" }`, then `res.json({ ..., odoo })`: a code in an object that is itself a
// property value of another object (directly, or through a local variable that is only passed on that way or read for
// something else) is a data field of the answer, not the answer's code. The page words that field itself.
function inDataField(p) {
  if (!p.parentPath.isObjectProperty() || p.parent.value !== p.node) return false;
  const obj = p.parentPath.parentPath;
  if (!obj.isObjectExpression()) return false;
  const nested = (v) => v.parentPath.isObjectProperty() && v.parent.value === v.node;
  if (nested(obj)) return true;
  let id = null;
  if (obj.parentPath.isAssignmentExpression() && obj.parent.right === obj.node) id = obj.parent.left;
  else if (obj.parentPath.isVariableDeclarator() && obj.parent.init === obj.node) id = obj.parent.id;
  if (!id || id.type !== "Identifier") return false;
  const b = obj.scope.getBinding(id.name);
  if (!b || b.scope.path.isProgram()) return false; // a module-level holder is followed where it is read
  return b.referencePaths.some(nested) && b.referencePaths.every((r) => nested(r) || valueDropped(r));
}
const notShownAt = (row, site) => { row.notShown = (row.notShown || new Set()).add(site); };
for (const row of rows.values()) {
  for (const u of row.usages) {
    if (u.side === "client") { row.files.add(shortFile(u.info.file)); for (const s of clientScreensOrDefault(u.info, u.path)) row.screens.add(s); continue; }
    const literal = u.path.isStringLiteral() || u.path.isTemplateLiteral();
    const site = `${shortFile(u.info.file)}:${u.path.node.loc.start.line}`;
    const trace = (text) => { if (TRACE.includes(row.id)) console.log(`trace ${row.id}: ${u.info.file}:${u.path.node.loc.start.line} -> ${text}`); };
    if (literal && row.exportName === "CRM_ERRORS" && sentWithOwnMessage(u.path)) { trace("(sent with its own message)"); continue; }
    if (literal && row.exportName === "CRM_ERRORS" && inDataField(u.path)) { notShownAt(row, site); trace("(a data field of the answer)"); continue; }
    // A handover outcome is stored on the handover and shown on its row, whichever request or run recorded it.
    if (row.exportName === "CRM_HANDOVER_OUTCOMES") { row.files.add(shortFile(u.info.file)); continue; }
    // A label the server puts in a field (statusLabel) is shown where the pages read that field.
    const field = row.exportName === "CRM_LABELS" ? fieldOf(u.path) : null;
    const readers = field ? fieldReaders(field) : [];
    if (readers.length) { row.files.add(shortFile(u.info.file)); for (const s of readers) row.screens.add(s); continue; }
    // Only what can reach a request's answer counts for a text shown on the page; a notification is sent whatever the
    // request answers, so its sending request is followed through a detached call too.
    const dataOnly = literal && isReturnedData(u.path);
    const responseOnly = row.exportName !== "CRM_NOTIFICATIONS";
    const errorRoutes = (set) => (literal ? new Set([...set].filter((r) => CRM_ERROR_ROUTES.has(r))) : set);
    const routes = errorRoutes(routesOfSite(u.info, u.path, new Set(), dataOnly, responseOnly));
    if (!routes.size && responseOnly && errorRoutes(routesOfSite(u.info, u.path, new Set(), dataOnly, false)).size) {
      notShownAt(row, site); trace("(only the handover attempt, or an outcome recorder)"); continue;
    }
    row.files.add(shortFile(u.info.file));
    trace([...routes].join(", ") || "(none)");
    // A notification is read under the bell; the requests that send it say after which action.
    const into = row.exportName === "CRM_NOTIFICATIONS" ? row.triggers : row.screens;
    for (const route of routes) for (const s of screensOfRoute(route)) into.add(s);
    if (!routes.size) row.untraced = (row.untraced || new Set()).add(`${shortFile(u.info.file)}:${u.path.node.loc.start.line}`);
  }
  if (row.exportName === "CRM_HANDOVER_OUTCOMES") { row.screens.add(OUTCOME_DISPLAY.screen); row.files.add(shortFile(OUTCOME_DISPLAY.file)); }
  if (row.exportName === "CRM_NOTIFICATIONS" && row.usages.length) { row.screens.add(NOTIFICATION_DISPLAY.screen); row.files.add(shortFile(NOTIFICATION_DISPLAY.file)); }
}
// Text used inside another text of the module (for example a label quoted in the report definitions, or the step
// names inside a handover message) also appears where that text appears.
function vocabContainers(p, seen = new Set()) {
  for (let q = p; q && !q.isProgram(); q = q.parentPath) {
    if (q.isObjectProperty() && !q.node.computed) {
      const obj = q.parentPath;
      const call = obj.parentPath;
      const decl = call && call.isCallExpression() ? call.parentPath : null;
      if (decl && decl.isVariableDeclarator() && decl.node.id.type === "Identifier" && rows.has(`${decl.node.id.name}.${keyName(q.node.key)}`))
        return [`${decl.node.id.name}.${keyName(q.node.key)}`];
    }
  }
  const top = topName(p);
  if (!top || seen.has(top)) return [];
  seen.add(top);
  if (rowsOfExport.has(top)) return rowsOfExport.get(top);
  const b = VOCAB_INFO.program.scope.getBinding(top);
  return (b ? b.referencePaths : []).flatMap((r) => vocabContainers(r, seen));
}
for (const [name] of rowsOfExport) {
  const b = VOCAB_INFO.program.scope.getBinding(name);
  for (const ref of b ? b.referencePaths : []) {
    const parent = ref.parent;
    const member = parent.type === "MemberExpression" && parent.object === ref.node && !parent.computed ? parent.property.name : "*";
    const targets = targetsOf(name, member);
    const containers = vocabContainers(ref).filter((c) => !targets.includes(c));
    for (const t of targets) for (const c of containers) rows.get(t).through.add(c);
  }
}
for (let pass = 0; pass < 3; pass += 1) {
  for (const row of rows.values()) for (const c of row.through) {
    for (const s of rows.get(c).screens) row.screens.add(s);
    for (const f of rows.get(c).files) row.files.add(f);
  }
}

// ── The document ──────────────────────────────────────────────────────────────────────────────────────────────
const areaOf = (screen) => screen.split(":")[0].trim();
const areaRank = (area) => { const i = AREA_ORDER.findIndex((a) => area === a || area.startsWith(`${a} `)); return i < 0 ? AREA_ORDER.length : i; };
const byScreen = (a, b) => areaRank(areaOf(a)) - areaRank(areaOf(b)) || a.localeCompare(b);
const esc = (text) => String(text).replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r?\n/g, " ");

const agreed = new Map();
const outPath = path.join(ROOT, OUT_FILE);
if (existsSync(outPath)) {
  for (const line of readFileSync(outPath, "utf8").split(/\r?\n/)) {
    if (!line.startsWith("| `")) continue;
    const cells = line.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim());
    const key = (cells[0] || "").replace(/`/g, "");
    const value = cells[cells.length - 1] || "";
    if (key && cells.length >= 4 && value) agreed.set(key, value);
  }
}
const groups = new Map();
for (const row of rows.values()) {
  const areas = new Set([...row.screens].map(areaOf));
  const area = areas.size === 0 ? (row.notShown && !row.untraced ? NOT_SHOWN_AREA : UNTRACED_AREA) : areas.size === 1 ? [...areas][0] : SHARED_AREA;
  pushTo(groups, area, row);
}
const areaList = [...groups.keys()].sort((a, b) => {
  const rank = (x) => (x === SHARED_AREA ? AREA_ORDER.length + 1 : x === NOT_SHOWN_AREA ? AREA_ORDER.length + 2 : x === UNTRACED_AREA ? AREA_ORDER.length + 3 : areaRank(x));
  return rank(a) - rank(b) || a.localeCompare(b);
});
const out = [
  "# CRM wording",
  "",
  "The operator and the terminology owner fill in the last column, Agreed wording; a blank cell keeps the current wording.",
  "This file is regenerated from the code by `node tools/crm-labels-export.mjs`; regenerating keeps every Agreed wording already filled in.",
  "",
];
// The shared group is long, so it is split by kind of text; every other group is one table.
const kindOf = (row) => (row.exportName === "CRM_LABELS" ? "Labels and messages" : row.exportName === "CRM_ERRORS" ? "Error messages"
  : row.exportName === "CRM_HANDOVER_OUTCOMES" ? "Handover outcomes" : Array.isArray(VOCAB[row.exportName]) ? "List values" : "Other text");
const TABLE_HEAD = ["| Key | Current wording | Where it appears | Agreed wording |", "| --- | --- | --- | --- |"];
function tableRow(row) {
  const screens = [...row.screens].sort(byScreen);
  const where = [];
  if (screens.length) where.push(screens.map(esc).join("; "));
  if (row.triggers.size) where.push(`Sent after an action on: ${[...row.triggers].sort(byScreen).map(esc).join("; ")}`);
  if (row.notShown && !screens.length) where.push(`Not shown with this wording: the code is only recorded as a handover outcome, or sent in a data field the page words itself (code at ${[...row.notShown].sort().join(", ")})`);
  if (row.untraced && !screens.length) where.push(`Not traced to a screen by the script (code at ${[...row.untraced].sort().join(", ")})`);
  if (!row.usages.length && !row.through.size) where.push("No use found in src/ or server/");
  if (row.through.size) {
    const byExport = new Map();
    for (const c of row.through) pushTo(byExport, rows.get(c).exportName, c);
    where.push(`Also inside: ${[...byExport].map(([e, ids]) => (ids.length > 2 ? `${e} (${ids.length} entries)` : ids.join(", "))).join("; ")}`);
  }
  if (row.files.size) where.push(`Files: ${[...row.files].sort().join(", ")}`);
  const kept = agreed.get(row.id) || "";
  agreed.delete(row.id);
  return `| \`${row.id}\` | ${row.wording.map(esc).join("<br>")} | ${where.join("<br>")} | ${kept} |`;
}
for (const area of areaList) {
  out.push(`## ${area}`, "");
  const tables = new Map();
  for (const row of groups.get(area)) pushTo(tables, area === SHARED_AREA ? kindOf(row) : "", row);
  for (const [kind, list] of tables) {
    if (kind) out.push(`### ${kind}`, "");
    out.push(...TABLE_HEAD, ...list.map(tableRow), "");
  }
}
if (agreed.size) {
  out.push("## Agreed wording for keys no longer in the code", "", ...TABLE_HEAD);
  for (const [key, value] of agreed) out.push(`| \`${key}\` | (no longer in the code) |  | ${value} |`);
  out.push("");
}
mkdirSync(path.dirname(outPath), { recursive: true });
writeFileSync(outPath, out.join("\n"));

// ── Report ────────────────────────────────────────────────────────────────────────────────────────────────────
const count = (area) => (groups.get(area) || []).length;
console.log(`${OUT_FILE}: ${rows.size} rows in ${areaList.length} groups`);
for (const area of areaList) console.log(`  ${String(count(area)).padStart(4)}  ${area}`);
console.log(`not rows: ${skipped.join("; ")}`);
const untraced = [...rows.values()].filter((r) => !r.screens.size);
if (untraced.length) console.log(`rows with no screen (${untraced.length}): ${untraced.map((r) => r.id).join(", ")}`);
const unrequested = [...routeScreenMemo].filter(([, s]) => s.length === 1 && s[0].startsWith("Not on a page")).map(([r]) => r);
if (unrequested.length) console.log(`requests no page sends: ${unrequested.join(", ")}`);
for (const w of [...new Set(warnings)]) console.log(`WARNING: ${w}`);
