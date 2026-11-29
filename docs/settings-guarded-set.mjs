// EVERY SETTINGS-OWNED ROUTE IS GUARDED — derived, never listed.
//
// The audit's weakest-property finding: enforcement of "Settings is Administrator-only" was a twelve-entry
// call-site list, and 67 of 119 matrix rows survived deleting all twelve. A thirteenth Settings route
// added next month would be invisible to every suite in the repository. A list is an enumeration, and
// enumerations here have always eventually met a case their author did not imagine.
//
// So the set is DERIVED, from the shipped sources, and the suite fails until a new one is guarded:
//   1. WHAT THE SETTINGS SCREEN CALLS. Every screen here reaches App's functions through useActions(),
//      so SettingsView's own destructuring list is the seed — plus whatever the Settings data effect
//      calls — closed over calls between App functions. Every fetch in that closure is a Settings call.
//      (The action callbacks are NOT props: reading the <SettingsView> props found none of them.)
//   2. WHAT EVERY OTHER SCREEN CALLS. The same derivation from every other view's useActions() list,
//      plus every call in App.jsx outside the Settings closure, plus every fetch in the other files.
//   A route is SETTINGS-OWNED when the Settings closure calls it and nothing else does. A route both
//   reach — GET /roles for the rank registry, GET /services for the CRM list — is SHARED and must NOT be
//   guarded, because guarding it would break the other screen.
//   3. WHAT THE SERVER REGISTERS AND GUARDS — FROM THE ROUTER, NOT A PARSE. docs/settings-route-dump.mjs
//      boots the real server with Express's route methods wrapped and records every registration with
//      its handlers' own source. The parse of server/index.js is kept only to be checked against it: a
//      registration the parse cannot see (a const path, a bracket call, one made inside a helper) shows
//      up as a route the router has and the parse lacks. That comparison found one the day it was
//      written — POST /admin/account-reconciliation, registered with a const.
//
// Then: every Settings-owned route is guarded, and every guarded route is Settings-owned (drift in both
// directions is a finding, not a matter of taste).
//
// FIVE CONTROLS, run every time, so the suite cannot quietly stop detecting:
//   A. a new Settings route — a route added to the server and called from a Settings function — must be
//      reported UNGUARDED;
//   B. removing one real guard must be reported;
//   C. a route the Settings screen calls that another screen also calls must be classified SHARED, not
//      Settings-owned (or the suite would demand a guard that breaks the other screen);
//   D. a route the PARSE cannot see must be caught by the comparison with the router;
//   E. a Settings call made through a WRAPPER — the URL at the call site, the fetch one function away —
//      must still be attributed to Settings. Without it the suite reported 11/11 with a route unseen.
//
// STATED LIMIT: the route table is the router's, but OWNERSHIP is still derived from the client source.
// A Settings call reaching the network by a route this analysis cannot follow would be missed; control E
// covers the wrapper shape, and what it does not cover is what the next reader should attack. The runtime
// BEHAVIOUR of each route is docs/settings-admin-only-matrix.mjs, against a real server.
//
// Run: node docs/settings-guarded-set.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parse } from "@babel/parser";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(process.env.SGS_APP || path.join(HERE, ".."));
const GUARD = "settingsAdministratorOnly";
// A Settings route is guarded by the helper, or by an inline Administrator check inside the handler —
// GET /audit-log decides its whole response shape on isExactAdministrator and has no helper call. Both
// count, and which one is used is printed, so a route that drifts from the helper is visible rather than
// silently accepted. What CANNOT pass is a Settings route with no Administrator check at all.
const INLINE_GUARD = "isExactAdministrator";

const rows = [];
const check = (name, want, got, note = "") => rows.push({ name, want: JSON.stringify(want), got: JSON.stringify(got), ok: JSON.stringify(want) === JSON.stringify(got), note });
// The one line both injecting controls anchor on, so a rewording fails them loudly rather than quietly.
const effectGuardForControls = `    if (activePage !== "settings" || !canAccessPage(currentUser, "settings")) return;`;

const ast = (source) => parse(source, { sourceType: "module", plugins: ["jsx"], errorRecovery: false });
function walk(node, visit, parents = []) {
  if (!node || typeof node.type !== "string") return;
  visit(node, parents);
  const next = [...parents, node];
  for (const key of Object.keys(node)) {
    if (key === "loc" || key === "leadingComments" || key === "trailingComments" || key === "extra") continue;
    const value = node[key];
    if (Array.isArray(value)) { for (const child of value) if (child && typeof child.type === "string") walk(child, visit, next); }
    else if (value && typeof value.type === "string") walk(value, visit, next);
  }
}

// `/integrations/odoo/automations/${id}` -> "/integrations/odoo/automations/:param"; query dropped.
function routePattern(urlText) {
  const inner = urlText.replace(/^[`'"]|[`'"]$/g, "");
  return inner.replace(/\$\{[^}]*\}/g, ":param").split("?")[0];
}
const methodOf = (optionsNode, source) => {
  if (!optionsNode || optionsNode.type !== "ObjectExpression") return "GET";
  for (const prop of optionsNode.properties) {
    if (prop.type === "ObjectProperty" && (prop.key.name || prop.key.value) === "method") {
      const raw = source.slice(prop.value.start, prop.value.end).replace(/^[`'"]|[`'"]$/g, "");
      return raw.toUpperCase();
    }
  }
  return "GET";
};

// The names a view takes from useActions() — how every screen in this app reaches App's functions. The
// Settings screen's own list is the seed for "what Settings calls"; every other screen's list seeds
// "what something else calls".
function actionNames(source) {
  const names = new Set();
  walk(ast(source), (node) => {
    if (node.type !== "VariableDeclarator" || node.id?.type !== "ObjectPattern") return;
    const init = node.init;
    if (!init || init.type !== "CallExpression" || init.callee.type !== "Identifier" || init.callee.name !== "useActions") return;
    for (const prop of node.id.properties) {
      if (prop.type === "ObjectProperty" && prop.value?.type === "Identifier") names.add(prop.value.name);
      else if (prop.type === "ObjectProperty" && prop.key?.type === "Identifier") names.add(prop.key.name);
    }
  });
  return names;
}

// ── 1 + 2: what the client calls, and from where ────────────────────────────────────────────────
function clientCalls(appSource, settingsViewSource, otherFiles, knownRoutes) {
  const tree = ast(appSource);
  // Every function defined in App.jsx, by name.
  const functions = new Map();
  walk(tree, (node) => {
    if (node.type === "FunctionDeclaration" && node.id) functions.set(node.id.name, node);
    if (node.type === "VariableDeclarator" && node.id?.type === "Identifier" && node.init
      && /FunctionExpression|ArrowFunctionExpression/.test(node.init.type)) functions.set(node.id.name, node.init);
  });
  const closure = (seedNames) => {
    const reached = new Set();
    const queue = [...seedNames].filter((n) => functions.has(n));
    while (queue.length) {
      const name = queue.pop();
      if (reached.has(name)) continue;
      reached.add(name);
      walk(functions.get(name), (n) => {
        if (n.type === "CallExpression" && n.callee.type === "Identifier" && functions.has(n.callee.name)) queue.push(n.callee.name);
      });
    }
    return reached;
  };

  // SETTINGS SEEDS: the actions the Settings screen itself takes from useActions(), plus anything called
  // under a condition on `activePage === "settings"` (the effect that loads the Settings-only data).
  const settingsSeeds = new Set([...actionNames(settingsViewSource)].filter((n) => functions.has(n)));
  const settingsBlocks = [];
  const markSettingsBlock = (node) => {
    settingsBlocks.push([node.start, node.end]);
    walk(node, (n) => { if (n.type === "CallExpression" && n.callee.type === "Identifier" && functions.has(n.callee.name)) settingsSeeds.add(n.callee.name); });
  };
  walk(tree, (node) => {
    // A conditional on the Settings page...
    if (/IfStatement|LogicalExpression|ConditionalExpression/.test(node.type)
      && /activePage\s*[!=]==\s*"settings"/.test(appSource.slice(node.start, node.end))) markSettingsBlock(node);
    // ...and the effect that loads the Settings-only data, whose guard is an EARLY RETURN, so the calls
    // are siblings of the condition rather than inside it. Scoped to a useEffect callback on purpose:
    // the component's render also tests `activePage === "settings"`, and marking THAT would swallow the
    // whole file. Measured: without this the nine loader routes came out as everything-else calls.
    if (node.type === "CallExpression" && node.callee.type === "Identifier" && node.callee.name === "useEffect") {
      const cb = node.arguments[0];
      if (cb && /Function|Arrow/.test(cb.type) && /activePage\s*[!=]==\s*"settings"/.test(appSource.slice(cb.start, cb.end))) markSettingsBlock(cb);
    }
  });
  const S = closure(settingsSeeds);

  // EVERYTHING-ELSE SEEDS: the actions every OTHER view takes from useActions(), plus every call inside
  // App.jsx that is neither in a Settings-conditioned block nor inside a function Settings already
  // reaches. A function in both closures means the route it fetches is SHARED — guarding it would break
  // the other screen. GET /services is exactly that: the Settings editor saves through it, and the mount
  // effect loads it for the CRM lead form.
  const otherSeeds = new Set();
  for (const [file, source] of otherFiles) {
    if (file.endsWith("SettingsView.jsx")) continue;
    for (const n of actionNames(source)) if (functions.has(n)) otherSeeds.add(n);
  }
  walk(tree, (node, parents) => {
    if (node.type !== "CallExpression" || node.callee.type !== "Identifier" || !functions.has(node.callee.name)) return;
    if (settingsBlocks.some(([a, b]) => node.start >= a && node.end <= b)) return;
    const owner = enclosingName(parents);
    if (owner && S.has(owner)) return;
    otherSeeds.add(node.callee.name);
  });
  const O = closure(otherSeeds);

  const settingsCalls = new Map(); // "METHOD path" -> the function that fetches it
  const otherCalls = new Map();
  walk(tree, (node, parents) => {
    if (node.type !== "CallExpression" || node.callee.type !== "Identifier" || node.callee.name !== "fetch") return;
    const urlNode = node.arguments[0];
    if (!urlNode) return;
    const owner = enclosingName(parents) || "(top level)";
    const inSettingsBlock = settingsBlocks.some(([a, b]) => node.start >= a && node.end <= b);
    // The URL is usually a literal. Four of the twelve are not: saveService and saveRoleModal choose
    // between two URLs and two methods first (`const url = editing ? ... : ...`, `method: editing ? ...`),
    // and reading only the literal argument made those four routes invisible — they came out as guarded
    // routes nobody owned. When the argument is not a literal, every route-shaped literal and every
    // method literal IN THAT FUNCTION are paired, and only pairs the router actually has are kept.
    let keys = [];
    const direct = routePattern(appSource.slice(urlNode.start, urlNode.end));
    if (direct.startsWith("/")) keys = [`${methodOf(node.arguments[1], appSource)} ${direct}`];
    else {
      const fn = owner && functions.get(owner);
      if (fn) {
        const patterns = new Set(), methods = new Set();
        walk(fn, (n) => {
          if (n.type === "StringLiteral" && n.value.startsWith("/")) patterns.add(routePattern(n.value));
          if (n.type === "TemplateLiteral") {
            const text = routePattern(appSource.slice(n.start, n.end));
            if (text.startsWith("/")) patterns.add(text);
          }
          if (n.type === "ObjectProperty" && (n.key.name || n.key.value) === "method") {
            walk(n.value, (v) => { if (v.type === "StringLiteral") methods.add(v.value.toUpperCase()); });
          }
        });
        if (!methods.size) methods.add("GET");
        for (const m of methods) for (const p of patterns) keys.push(`${m} ${p}`);
        keys = keys.filter((k) => knownRoutes.has(k));
      }
    }
    for (const key of keys) {
      if ((S.has(owner) || inSettingsBlock) && !O.has(owner)) { if (!settingsCalls.has(key)) settingsCalls.set(key, owner); }
      else if (!otherCalls.has(key)) otherCalls.set(key, owner);
    }
  });
  // Fetches in the other files. One in SettingsView itself would be a Settings call by definition.
  for (const [file, source] of otherFiles) {
    walk(ast(source), (node) => {
      if (node.type !== "CallExpression" || node.callee.type !== "Identifier" || node.callee.name !== "fetch") return;
      const urlNode = node.arguments[0];
      if (!urlNode) return;
      const pattern = routePattern(source.slice(urlNode.start, urlNode.end));
      if (!pattern.startsWith("/")) return;
      const key = `${methodOf(node.arguments[1], source)} ${pattern}`;
      const bucket = file.endsWith("SettingsView.jsx") ? settingsCalls : otherCalls;
      if (!bucket.has(key)) bucket.set(key, path.basename(file));
    });
  }
  return { settingsCalls, otherCalls, S, O };
}

// The FUNCTION a node sits in. A VariableDeclarator counts only when what it declares IS a function:
// `const r = await fetch(...)` names the response, not the caller, and taking that as the owner
// attributed nine of the twelve Settings fetches to variables called `r` — which is how the first run of
// this file found three Settings-owned routes instead of twelve.
function enclosingName(parents) {
  for (let i = parents.length - 1; i >= 0; i -= 1) {
    const p = parents[i];
    if (p.type === "FunctionDeclaration" && p.id) return p.id.name;
    if (p.type === "VariableDeclarator" && p.id?.type === "Identifier" && p.init
      && /FunctionExpression|ArrowFunctionExpression/.test(p.init.type)) return p.id.name;
  }
  return null;
}

function* otherSources() {
  const root = path.join(APP, "src");
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { stack.push(full); continue; }
      if (!/\.(jsx?|mjs)$/.test(entry.name)) continue;
      if (full === path.join(APP, "src", "App.jsx")) continue;
      yield [full, fs.readFileSync(full, "utf8")];
    }
  }
}

// ── 3: what the server registers and what it guards, READ FROM THE SOURCE ───────────────────────
// Kept only as a cross-check against the router (see the comparison rows). Its blind spots are the
// point: the first version took a StringLiteral path and nothing else, so POST /admin/account-
// reconciliation — registered with a const — was invisible to it, and the comparison is what said so.
// Const paths are resolved here; whatever form it still cannot see, the router will report.
function serverRoutes(serverSource) {
  const tree = ast(serverSource);
  // Module-level `const NAME = "/path"` so an identifier path resolves.
  const constants = new Map();
  walk(tree, (node) => {
    if (node.type !== "VariableDeclarator" || node.id?.type !== "Identifier") return;
    if (node.init?.type === "StringLiteral" && node.init.value.startsWith("/")) constants.set(node.id.name, node.init.value);
  });
  const routes = new Map(); // "METHOD path" -> { guarded, inline, guardedAtAll, conditional }
  walk(tree, (node, parents) => {
    if (node.type !== "CallExpression" || node.callee.type !== "MemberExpression") return;
    const obj = node.callee.object, prop = node.callee.property;
    if (obj.type !== "Identifier" || obj.name !== "app" || prop.type !== "Identifier") return;
    if (!["get", "post", "put", "patch", "delete"].includes(prop.name)) return;
    const [pathNode, ...handlers] = node.arguments;
    if (!pathNode) return;
    const raw = pathNode.type === "StringLiteral" ? pathNode.value
      : (pathNode.type === "Identifier" ? constants.get(pathNode.name) : null);
    if (typeof raw !== "string") return;
    const pattern = raw.replace(/:[A-Za-z0-9_]+/g, ":param");
    let guarded = false, inline = false;
    for (const h of handlers) walk(h, (n) => {
      if (n.type !== "CallExpression" || n.callee.type !== "Identifier") return;
      if (n.callee.name === GUARD) guarded = true;
      if (n.callee.name === INLINE_GUARD) inline = true;
    });
    // Registered under a condition — a diagnostics route behind an env flag, say — so the router will
    // not have it unless that condition held at boot. That difference is expected; an UNCONDITIONAL
    // route the router does not have would not be.
    const conditional = parents.some((p) => p.type === "IfStatement");
    routes.set(`${prop.name.toUpperCase()} ${pattern}`, { guarded, inline, guardedAtAll: guarded || inline, conditional });
  });
  return routes;
}

// ── the derivation, on the shipped sources ──────────────────────────────────────────────────────
const appSource = fs.readFileSync(path.join(APP, "src", "App.jsx"), "utf8");
const settingsViewSource = fs.readFileSync(path.join(APP, "src", "components", "views", "SettingsView.jsx"), "utf8");
const serverSource = fs.readFileSync(path.join(APP, "server", "index.js"), "utf8");

function classify(appSrc, settingsSrc, serverSrc, otherFiles = OTHER_FILES, routerTable = null) {
  // The router's table when there is one; the parse only when a control is exercising the parse itself.
  const routes = routerTable || serverRoutes(serverSrc);
  const { settingsCalls, otherCalls } = clientCalls(appSrc, settingsSrc, otherFiles, new Set(routes.keys()));
  const owned = [], shared = [], unknown = [];
  for (const [key, owner] of settingsCalls) {
    if (!routes.has(key)) { unknown.push({ key, owner }); continue; }
    const r = routes.get(key);
    (otherCalls.has(key) ? shared : owned).push({ key, owner, guarded: r.guardedAtAll, how: r.guarded ? "helper" : (r.inline ? "inline" : "none") });
  }
  const guardedRoutes = [...routes].filter(([, v]) => v.guarded).map(([k]) => k);
  return { owned, shared, unknown, guardedRoutes, routes };
}

const OTHER_FILES = [...otherSources()];

// ── THE ROUTE TABLE COMES FROM THE ROUTER, NOT FROM THE PARSER ──────────────────────────────────
// A parser is an enumeration of the registration forms its author imagined: app["post"](...), or a
// registration made inside a helper, is invisible to it, and the controls only ever injected the literal
// form, so the suite could not see its own blindness. docs/settings-route-dump.mjs boots the real server
// with Express's route methods wrapped and records what is actually registered, with each handler's own
// source. That is the authority here; the parse is kept only to be CHECKED AGAINST it.
const dumpOut = path.join(os.tmpdir(), `sgs-routes-${process.pid}.json`);
const dump = spawnSync(process.execPath, [path.join(HERE, "settings-route-dump.mjs")], {
  env: { ...process.env, SRD_APP: APP, SRD_OUT: dumpOut, SRD_PORT: String(process.env.SGS_DUMP_PORT || 5199) },
  encoding: "utf8", timeout: 300000,
});
if (dump.status !== 0 || !fs.existsSync(dumpOut)) {
  console.error("COULD NOT LOOK: the runtime route dump did not run.");
  console.error(String(dump.stderr || dump.stdout || "").slice(-600));
  process.exit(2);
}
const runtime = JSON.parse(fs.readFileSync(dumpOut, "utf8"));
fs.rmSync(dumpOut, { force: true });
// THE SET comes from the router's own table. GUARDEDNESS comes from the registration calls: the
// route-authority registry wraps every mutating route's first layer at boot, so the handler the router
// holds is a wrapper whose source contains no guard — reading guardedness there reported 2 of 12.
// A route the router has and the calls do not is guard-UNKNOWN, and unknown counts as unguarded: a
// Settings route registered in a form this cannot inspect must fail, not pass quietly.
const normalise = (value) => String(value).replace(/:[A-Za-z0-9_]+/g, ":param");
const callGuards = new Map(runtime.fromRegistrationCalls.map((r) => [
  `${r.method} ${normalise(r.path)}`,
  { guarded: r.handlers.some((h) => h.includes(GUARD)), inline: r.handlers.some((h) => h.includes(INLINE_GUARD)) },
]));
const runtimeRoutes = new Map(runtime.registrations.map((r) => {
  const key = `${r.method} ${normalise(r.path)}`;
  const fromCalls = callGuards.get(key);
  const guarded = fromCalls ? fromCalls.guarded : r.handlers.some((h) => h.includes(GUARD));
  const inline = fromCalls ? fromCalls.inline : r.handlers.some((h) => h.includes(INLINE_GUARD));
  return [key, { guarded, inline, guardInspectable: Boolean(fromCalls) }];
}));
for (const [, value] of runtimeRoutes) value.guardedAtAll = value.guarded || value.inline;
check("the route dump captured the app and walked its router", true, runtime.capturedApp === true && runtime.count > 0,
  `router ${runtime.count}, calls ${runtime.fromRegistrationCalls.length}`);
// The walker's own control, run inside the dump against a synthetic app carrying one route in each exotic
// form. The audit found all four invisible to the call-site view, and the suite reported green.
{
  const c = runtime.traversalControl || {};
  check("the walk sees a chained definition, an array path, a RegExp path and a mounted router",
    [true, true, true, true, true],
    [c.chainedGet === true, c.chainedPost === true, c.arrayBoth === true, c.regexp === true, c.mounted === true]);
}

const live = classify(appSource, settingsViewSource, serverSource, OTHER_FILES, runtimeRoutes);

console.log("  Settings-owned routes (the Settings screen calls them and nothing else does):");
for (const r of live.owned.sort((a, b) => a.key.localeCompare(b.key))) console.log(`    ${r.guarded ? (r.how === "helper" ? "guarded  " : "inline   ") : "UNGUARDED"} ${r.key.padEnd(52)} via ${r.owner}`);
console.log("  Shared with another screen (must NOT be guarded):");
for (const r of live.shared.sort((a, b) => a.key.localeCompare(b.key))) console.log(`    ${r.guarded ? "GUARDED! " : "open     "} ${r.key.padEnd(52)} via ${r.owner}`);
if (live.unknown.length) console.log(`  Called by Settings but not found in the router: ${live.unknown.map((u) => u.key).join(", ")}`);

// The two descriptions of the same server must agree. A registration the parser cannot see (bracket
// notation, or one made inside a helper) shows up here as a route the router has and the parse does not.
const parsed = serverRoutes(serverSource);
const routerOnly = [...runtimeRoutes.keys()].filter((k) => !parsed.has(k));
const parseOnly = [...parsed.keys()].filter((k) => !runtimeRoutes.has(k));
check("the parser sees every route the router registers", [], routerOnly, `router: ${runtimeRoutes.size}, parsed: ${parsed.size}`);
// The other direction is not symmetrical: a route registered under a condition the boot did not meet is
// legitimately absent from the router. What must not happen is an UNCONDITIONAL route the router lacks.
const unconditionalParseOnly = parseOnly.filter((k) => !parsed.get(k)?.conditional);
check("every route the parse has and the router lacks is a conditional one", [], unconditionalParseOnly,
  parseOnly.length ? `${parseOnly.length} conditional: ${parseOnly.slice(0, 3).join(", ")}...` : "none");
const guardDisagreement = [...runtimeRoutes].filter(([k, v]) => parsed.has(k) && parsed.get(k).guardedAtAll !== v.guardedAtAll).map(([k]) => k);
check("the two agree on which routes are guarded", [], guardDisagreement);

// A Settings-owned route whose guard cannot be inspected is reported, because "we could not look" must
// not read as "it is guarded".
check("every Settings-owned route's guard is inspectable", [],
  live.owned.filter((r) => runtimeRoutes.get(r.key) && !runtimeRoutes.get(r.key).guardInspectable).map((r) => r.key));
check("every route the Settings screen owns is guarded", [], live.owned.filter((r) => !r.guarded).map((r) => r.key));
check("no route another screen also uses is guarded", [], live.shared.filter((r) => r.guarded).map((r) => r.key));
check("every Settings call resolves to a real route", [], live.unknown.map((u) => u.key));
check("routes guarded by an inline check rather than the helper", ["GET /integrations/odoo/audit-log"], live.owned.filter((r) => r.how === "inline").map((r) => r.key));
check("every guarded route is one the Settings screen owns", [],
  live.guardedRoutes.filter((k) => !live.owned.some((r) => r.key === k)));
check("the derivation found the Settings screen at all", true, live.owned.length + live.shared.length > 0,
  `${live.owned.length} owned, ${live.shared.length} shared`);

// ── the controls ────────────────────────────────────────────────────────────────────────────────
// A: a NEW Settings route, added to the server and called from a Settings function, must come out unguarded.
{
  const newRouteServer = serverSource.replace(
    `app.get("/integrations/odoo/email-config", (req, res) => {`,
    `app.post("/integrations/odoo/settings-probe", (req, res) => { res.json({ ok: true }); });\napp.get("/integrations/odoo/email-config", (req, res) => {`);
  // Anchored on the CURRENT shape of the Settings data effect, whose guard is an early return. If that
  // line is reworded the injection stops working and the row below fails — which is the behaviour to
  // want: a control that quietly stops controlling is exactly what this suite exists to prevent.
  const effectGuard = effectGuardForControls;
  check("CONTROL A: its injection point still exists in App.jsx", true, appSource.includes(effectGuard));
  const newRouteApp = appSource
    .replace(`  const loadEmailConfig = async () => {`,
      `  const loadSettingsProbe = async () => { await fetch("/integrations/odoo/settings-probe", { method: "POST" }); };\n  const loadEmailConfig = async () => {`)
    .replace(effectGuard, `${effectGuard}\n    loadSettingsProbe();`);
  const c = classify(newRouteApp, settingsViewSource, newRouteServer);
  const flagged = c.owned.filter((r) => !r.guarded).map((r) => r.key);
  check("CONTROL A: an unguarded NEW Settings route is caught", ["POST /integrations/odoo/settings-probe"], flagged);
}
// B: removing one real guard must be caught.
{
  const firstGuarded = live.owned.find((r) => r.guarded);
  const oneGuardRemoved = serverSource.replace(`  if (${GUARD}(req, res)) return;`, "");
  const c = classify(appSource, settingsViewSource, oneGuardRemoved);
  const flagged = c.owned.filter((r) => !r.guarded).map((r) => r.key);
  check("CONTROL B: removing one guard is caught", true, flagged.length === 1 && Boolean(firstGuarded), `${flagged.join(", ") || "nothing flagged"}`);
}
// C: a Settings route that ANOTHER screen also calls must be classified shared, not owned — otherwise the
// suite would demand a guard that breaks that screen.
{
  // The probe goes into the in-memory copy of another screen's source; nothing on disk is touched.
  const orgFile = path.join(APP, "src", "components", "views", "OrgView.jsx");
  const marker = "export default OrgView;";
  const probed = OTHER_FILES.map(([file, source]) => (file === orgFile
    ? [file, source.replace(marker, `const sgsProbe = async () => { await fetch("/integrations/odoo/email-config"); };\n${marker}`)]
    : [file, source]));
  check("CONTROL C: its injection point still exists in OrgView.jsx", true,
    (OTHER_FILES.find(([f]) => f === orgFile)?.[1] || "").includes(marker));
  const c = classify(appSource, settingsViewSource, serverSource, probed);
  const key = "GET /integrations/odoo/email-config";
  check("CONTROL C: a route another screen also calls is shared, not owned", true,
    c.shared.some((r) => r.key === key) && !c.owned.some((r) => r.key === key),
    `owned=${c.owned.some((r) => r.key === key)} shared=${c.shared.some((r) => r.key === key)}`);
}

// D: a blind spot in the parser must be caught by the agreement row above. Simulated by hiding one route
// from the parse — the shape a bracket-notation or helper registration actually has.
{
  const hidden = "POST /integrations/odoo/roles";
  const blinded = new Map([...parsed].filter(([k]) => k !== hidden));
  const missed = [...runtimeRoutes.keys()].filter((k) => !blinded.has(k));
  check("CONTROL D: a route the parse cannot see is caught by the comparison", [hidden], missed);
}
// E: a Settings call made through a WRAPPER — the URL at the call site, the fetch one function away — is
// still attributed to Settings. Without this the suite reported 11/11 while a Settings route went unseen.
{
  const wrapped = appSource
    .replace(`  const loadEmailConfig = async () => {`,
      `  const sgsPost = async (url) => fetch(url, { method: "POST" });\n  const loadWrappedProbe = async () => { await sgsPost("/integrations/odoo/roles"); };\n  const loadEmailConfig = async () => {`)
    .replace(effectGuardForControls, `${effectGuardForControls}\n    loadWrappedProbe();`);
  const c = classify(wrapped, settingsViewSource, serverSource, OTHER_FILES, runtimeRoutes);
  check("CONTROL E: a Settings call made through a wrapper is still seen", true,
    c.owned.some((r) => r.key === "POST /integrations/odoo/roles"),
    c.owned.map((r) => r.key).filter((k) => k.includes("roles")).join(", "));
}

let pass = 0;
for (const r of rows) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${r.name.padEnd(62)} want=${r.want} got=${r.got} ${r.note}`); }
console.log(`\n${pass}/${rows.length} passed  (APP=${APP})`);
console.log("  LIMIT: a static derivation of the SET. The runtime behaviour of each route is");
console.log("  docs/settings-admin-only-matrix.mjs, against a real server.");
process.exit(pass === rows.length ? 0 : 1);
