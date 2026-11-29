// ASK THE ROUTER. Prints every route the real server registers, and whether its handlers call the
// Settings guard, as JSON on stdout.
//
// Why this exists: docs/settings-guarded-set.mjs used to read the route table out of the SOURCE with a
// parser, and a parser is an enumeration of the forms its author thought of. A registration written as
// app["post"](...), or made inside a helper, is invisible to it — and the control only ever injected the
// literal form, so it could not see its own blindness. Express knows what was registered; this asks it.
//
// HOW: every route method on Express's application prototype is wrapped BEFORE the server module is
// imported, so each registration is recorded as it happens, whatever syntax made it. The handler
// functions are recorded by source (Function.prototype.toString), which is the running code rather than a
// re-parse of the file. The server boots for real against a scratch DATA_DIR and a loopback Odoo URL that
// nothing answers; the process prints and exits without serving a request.
//
// Run: node docs/settings-route-dump.mjs            (prints JSON)
// Env: SRD_APP (tree to import, default this one), SRD_PORT (a free port to listen on), SRD_DATA (scratch).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(process.env.SRD_APP || path.join(HERE, ".."));
const SCRATCH = process.env.SRD_DATA || fs.mkdtempSync(path.join(os.tmpdir(), "kozman-srd-"));
const DATA_DIR = path.join(SCRATCH, "data");
const SESSION_DIR = path.join(SCRATCH, "sessions");
fs.mkdirSync(DATA_DIR, { recursive: true }); fs.mkdirSync(SESSION_DIR, { recursive: true });
// The server refuses to boot against an empty DATA_DIR rather than seeding in-code defaults over a real
// one — correct, and it means this dump has to hand it a store. Empty accounts, the live role rows: no
// request is ever served, so nothing here is a fixture anyone could mistake for a test population.
if (!fs.existsSync(path.join(DATA_DIR, "accounts.json"))) fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), "[]\n");
if (!fs.existsSync(path.join(DATA_DIR, "roles.json"))) {
  fs.copyFileSync(path.join(HERE, "fixtures", "settings-admin-only-live-roles-2026-09-19.json"), path.join(DATA_DIR, "roles.json"));
}

process.env.DATA_DIR = DATA_DIR;
process.env.SESSION_DIR = SESSION_DIR;
process.env.API_PORT = String(process.env.SRD_PORT || 5199);
process.env.NODE_ENV = "development";
process.env.TMPDIR = SCRATCH; process.env.TMP = SCRATCH; process.env.TEMP = SCRATCH;
// Loopback, and a port nothing listens on: the schedulers fire a few seconds after boot and must reach
// nothing. This process exits before then in any case.
process.env.ODOO_URL = loopbackOdooUrl("http://127.0.0.1:9");
process.env.ODOO_DB = "kozmandb"; process.env.ODOO_USERNAME = "dump"; process.env.ODOO_PASSWORD = "dump"; process.env.ODOO_API_KEY = "dump";
process.env.ADMIN_EMAIL = ""; process.env.ADMIN_PASSWORD = "";
process.env.AZURE_CLIENT_ID = "11111111-1111-4111-8111-111111111111";
process.env.AZURE_TENANT_ID = "22222222-2222-4222-8222-222222222222";
process.env.AZURE_CLIENT_SECRET = "dump-dummy";
process.env.AZURE_REDIRECT_URI = "http://127.0.0.1:9/auth/callback";

const express = (await import(pathToFileURL(path.join(APP, "node_modules", "express", "index.js")).href)).default;

// VIEW 1 — the registration calls, as they happen. Cheap, and it carries the handler sources; but it is
// still a list of FORMS: a chained app.route("/x").get(...), an array path, a RegExp path or a route
// inside a mounted sub-router go past it. That is why view 2 exists.
const registrations = [];
const METHODS = ["get", "post", "put", "patch", "delete", "options", "head", "all"];
for (const method of METHODS) {
  const original = express.application[method];
  express.application[method] = function patched(first, ...rest) {
    // app.get("trust proxy") — one argument — is the SETTINGS getter, not a route. Only a call carrying
    // handlers is a registration.
    const handlers = rest.filter((h) => typeof h === "function");
    if ((typeof first === "string" || Array.isArray(first) || first instanceof RegExp) && handlers.length) {
      for (const one of Array.isArray(first) ? first : [first]) {
        registrations.push({ method: method.toUpperCase(), path: String(one), handlers: handlers.map((h) => String(h)) });
      }
    }
    return original.call(this, first, ...rest);
  };
}

// VIEW 2 — THE ROUTER'S OWN TABLE, walked after boot. Whatever syntax registered a route, Express ends up
// with a layer for it, so this sees the forms view 1 cannot: chained definitions, array and RegExp paths,
// and routes inside mounted sub-routers. The app instance is captured from listen(), which every server
// calls on itself, so nothing about the server has to change for this to work.
let appInstance = null;
const originalListen = express.application.listen;
express.application.listen = function patchedListen(...args) { appInstance = this; return originalListen.apply(this, args); };

function mountPrefixOf(layer) {
  if (typeof layer.path === "string" && layer.path) return layer.path;
  const source = layer.regexp?.source || "";
  if (!source || source === "^\\/?(?=\\/|$)") return "";
  // Best effort, and labelled as such: a mounted prefix is a regular expression by the time it is here.
  const literal = source.replace(/^\^/, "").replace(/\\\//g, "/").replace(/\(\?=\/\|\$\)/, "").replace(/\$$/, "").replace(/\?/g, "");
  return literal.startsWith("/") ? literal : `«regexp:${source}»`;
}
function walkRouter(app) {
  const out = [];
  const seen = new Set();
  const visit = (layers, prefix) => {
    for (const layer of layers || []) {
      if (layer.route) {
        const routePath = layer.route.path;
        for (const one of Array.isArray(routePath) ? routePath : [routePath]) {
          const full = `${prefix}${one instanceof RegExp ? `«regexp:${one.source}»` : String(one ?? "")}`;
          for (const [method, enabled] of Object.entries(layer.route.methods || {})) {
            if (!enabled) continue;
            const key = `${method.toUpperCase()} ${full}`;
            if (seen.has(key)) continue;
            seen.add(key);
            out.push({ method: method.toUpperCase(), path: full, handlers: (layer.route.stack || []).map((s) => String(s.handle)) });
          }
        }
        continue;
      }
      const sub = layer.handle?.stack || layer.handle?.router?.stack;
      if (Array.isArray(sub)) visit(sub, prefix + mountPrefixOf(layer));
    }
  };
  visit(app?.router?.stack || app?._router?.stack, "");
  return out;
}

// THE CONTROL TRAVELS WITH THE MECHANISM. A synthetic app registers a route in each form the walker is
// supposed to see; if the walker stops seeing one, this says so in the same run rather than the suite
// silently reporting green with a route unseen — which is exactly what happened to view 1.
function traversalControl() {
  const probe = express();
  const sub = express.Router();
  probe.route("/control/chained").get((_q, _s) => {}).post((_q, _s) => {});
  probe.get(["/control/array-one", "/control/array-two"], (_q, _s) => {});
  probe.get(/^\/control\/regexp$/, (_q, _s) => {});
  sub.post("/inside", (_q, _s) => {});
  probe.use("/control/mounted", sub);
  const found = walkRouter(probe).map((r) => `${r.method} ${r.path}`);
  return {
    chainedGet: found.includes("GET /control/chained"),
    chainedPost: found.includes("POST /control/chained"),
    arrayBoth: found.includes("GET /control/array-one") && found.includes("GET /control/array-two"),
    regexp: found.some((k) => k.startsWith("GET «regexp:") || k.includes("regexp")),
    mounted: found.some((k) => k.startsWith("POST ") && k.includes("/inside")),
    found,
  };
}

// The server listens on import; that is fine, and it is why this runs as its own process.
await import(pathToFileURL(path.join(APP, "server", "index.js")).href);
// To a FILE, not stdout: the server writes its own boot lines there (the roles drift warning, the
// scheduler's configuration line), and a reader that parsed stdout would be parsing those too.
const fromRouter = walkRouter(appInstance);
const control = traversalControl();
const out = process.env.SRD_OUT || path.join(SCRATCH, "routes.json");
fs.writeFileSync(out, JSON.stringify({
  app: APP,
  capturedApp: Boolean(appInstance),
  count: fromRouter.length,
  registrations: fromRouter,          // the router's own table — the authority
  fromRegistrationCalls: registrations, // the call-site view, kept as a cross-check
  traversalControl: control,
}, null, 1));
console.log(`SRD_WROTE ${out} (router ${fromRouter.length}, calls ${registrations.length}, app captured: ${Boolean(appInstance)})`);
process.exit(0);
