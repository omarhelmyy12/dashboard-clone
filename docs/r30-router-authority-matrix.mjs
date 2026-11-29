// R-30 / UID 1620 — live router census. Authority is measured from the trusted wrappers that the
// server installed, never by searching handler source for capability calls.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

if (process.argv.includes("--child")) {
  const require = createRequire(path.join(APP, "package.json"));
  const express = require("express");
  const uses = [];
  const realUse = express.application.use;
  express.application.use = function (...args) {
    const mount = typeof args[0] === "string" ? args[0] : null;
    for (const fn of args.filter((value) => typeof value === "function")) uses.push({ mount, fn, name: fn.name || null });
    return realUse.apply(this, args);
  };
  let app = null;
  express.application.listen = function () {
    app = this;
    // once(): the server arms its schedulers on the 'listening' event (ticket 1788). The stand-in never emits it, so no
    // scheduler starts here, which is what a router census wants.
    return { on() { return this; }, once() { return this; }, close(callback) { callback?.(); }, address() { return { port: 0 }; } };
  };
  await import(pathToFileURL(path.join(APP, "server", "index.js")).href);
  if (!app) process.exit(2);

  const routes = [];
  const layerCounts = new Map();
  for (const layer of (app.router || app._router).stack) {
    if (!layer.route) continue;
    for (const method of Object.keys(layer.route.methods || {})) {
      const key = `${method.toUpperCase()} ${layer.route.path}`;
      layerCounts.set(key, (layerCounts.get(key) || 0) + 1);
      routes.push({ key, method: method.toUpperCase(), path: layer.route.path,
        handlers: (layer.route.stack || []).map((entry) => entry.handle?.name || "<anonymous>") });
    }
  }

  const call = (entry, method, fullPath, account) => {
    const mount = entry.mount || "";
    if (mount && !(fullPath.toLowerCase() === mount.toLowerCase() || fullPath.toLowerCase().startsWith(`${mount.toLowerCase()}/`))) return "not-mounted";
    const baseUrl = mount ? fullPath.slice(0, mount.length) : "";
    const requestPath = mount ? fullPath.slice(mount.length) || "/" : fullPath;
    const req = { method, baseUrl, path: requestPath, originalUrl: fullPath, url: requestPath, headers: {}, query: {}, body: {}, params: {}, session: account ? { accountId: account.id } : {}, account, get() {} };
    let status = null; let nexted = false;
    const res = { headersSent: false, status(code) { status = code; return this; }, json() { this.headersSent = true; return this; }, send() { this.headersSent = true; return this; }, end() { this.headersSent = true; return this; }, setHeader() {} };
    try { entry.fn(req, res, () => { nexted = true; }); } catch { return "threw"; }
    return nexted ? "next" : `halt-${status ?? "unknown"}`;
  };
  const nobody = { id: "nobody", roleKey: "__none__", status: "active" };
  const admin = { id: "admin", roleKey: "admin", status: "active" };
  const probes = uses.map((entry) => ({ name: entry.name, mount: entry.mount,
    privateAnon: call(entry, "GET", "/integrations/odoo/data", null),
    publicAnon: call(entry, "POST", "/integrations/odoo/signin", null),
    capNobody: call(entry, "PUT", "/integrations/odoo/accounts/1", nobody),
    capAdmin: call(entry, "PUT", "/integrations/odoo/accounts/1", admin) }));
  const variants = ["/integrations/odoo/accounts/1", "/integrations/odoo/accounts/1/", "/Integrations/odoo/accounts/1", "/integrations/ODOO/Accounts/1", "/integrations/odoo/accounts/1//"];
  const variantDenied = variants.every((variant) => uses.some((entry) => call(entry, "PUT", variant, nobody) === "halt-403"));
  console.log("###R30JSON###");
  console.log(JSON.stringify({ routes, duplicateLayers: [...layerCounts].filter(([, count]) => count > 1), probes, variantDenied }));
  process.exit(0);
}

let pass = 0; let fail = 0;
function check(label, expected, actual) {
  const ok = JSON.stringify(expected) === JSON.stringify(actual);
  ok ? pass += 1 : fail += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) console.log(`      want ${JSON.stringify(expected)}\n      got  ${JSON.stringify(actual)}`);
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), "r30-router-"));
const data = path.join(root, "data"); const sessions = path.join(root, "sessions");
fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(sessions, { recursive: true });
fs.writeFileSync(path.join(data, "accounts.json"), "[]\n");
const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "--child"], {
  cwd: APP,
  env: { ...process.env, DATA_DIR: data, SESSION_DIR: sessions, ROUTE_AUTHORITY_MODE: "report", AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false", ODOO_URL: loopbackOdooUrl("http://127.0.0.1:1"), ODOO_DB: "none", ODOO_USERNAME: "none", ODOO_API_KEY: "none", API_PORT: "5307", PORT: "5307", NODE_ENV: "production", SESSION_SECRET: "r30-fixture-not-a-secret-000000", AZURE_CLIENT_ID: "00000000-0000-0000-0000-000000000000", AZURE_TENANT_ID: "common", AZURE_CLIENT_SECRET: "fixture", AZURE_REDIRECT_URI: "http://127.0.0.1:5307/auth/callback" },
  stdio: ["ignore", "pipe", "pipe"],
});
let output = ""; child.stdout.on("data", (chunk) => { output += chunk; }); child.stderr.on("data", (chunk) => { output += chunk; });
const exitCode = await new Promise((resolve) => child.on("exit", resolve));
const marker = output.indexOf("###R30JSON###");
if (exitCode !== 0 || marker < 0) { console.error(output.slice(-5000)); fs.rmSync(root, { recursive: true, force: true }); process.exit(1); }
const live = JSON.parse(output.slice(marker + 13));
const boot = output.slice(0, marker);
fs.rmSync(root, { recursive: true, force: true });

const mutating = live.routes.filter((route) => ["POST", "PUT", "PATCH", "DELETE"].includes(route.method));
const census = /\[route-authority\] mode=(\w+) — (\d+) mutating route\(s\).*declared (\d+) \(capability=(\d+) ownership=(\d+) public=(\d+) unbuilt=(\d+)\); undeclared (\d+); stale (\d+); duplicates (\d+); class disagreements (\d+); measurement=(\w+)/.exec(boot);
const wrapped = mutating.filter((route) => route.handlers[0] === "routeAuthorityBoundary");
const fixed = mutating.filter((route) => route.handlers[0] === "fixedUnbuiltRoute");
const authLayer = live.probes.find((probe) => probe.mount === "/integrations" && probe.privateAnon === "halt-401");
const capLayers = live.probes.filter((probe) => probe.mount === "/integrations" && probe.capNobody === "halt-403" && probe.capAdmin === "next");

console.log("\n═══ R-30 LIVE STRUCTURAL ROUTER AUTHORITY CENSUS ═══\n");
check("router registers routes", true, live.routes.length > 0);
// 83/66 since round 7: the old CRM screen's eight writes (all capability class) are retired; wrapped 90 -> 82.
// 91/74 since new CRM rounds 5-6: + the four renewal writes (review, propose, renew, lapse) and PUT
// /integrations/crm/renewal-settings (all capability class).
// 86/69 since new CRM round 4b: + POST /integrations/crm/handovers/:id (capability class).
// 85/68 since new CRM rounds 2-3: + start-work, sign and the three engagement writes (all capability class).
// 80/63 since new CRM round 1b: + the five opportunity writes, PUT /integrations/crm/exchange-rate and
// PATCH /integrations/crm/services/:templateId (all capability class). 73/56 since round 1a: + POST and
// PATCH /integrations/crm/clients.
// Role split (rebased onto main 330b850): + POST /integrations/odoo/accounts/:id/status (capability class): 92/75.
// 84/67 with both: the role split's status route (+1) and round 7's eight retired old-CRM writes (-8).
// 85/68 since new CRM round 8: + POST /integrations/crm/delivery-rows/:id/retire (capability class); wrapped 83 -> 84.
check("mutating route count", 85, mutating.length);
check("no route is registered twice", 0, live.duplicateLayers.length);
check("every mutating route has a handler", true, mutating.every((route) => route.handlers.length > 0));
check("affirmative runtime census is present", true, Boolean(census));
check("census reports 85 mutating routes", "85", census?.[2]);
check("census reports 85 declarations", "85", census?.[3]);
check("capability policy count", "68", census?.[4]);
check("ownership policy count", "11", census?.[5]);
check("public policy count", "5", census?.[6]);
check("unbuilt policy count", "1", census?.[7]);
check("zero undeclared routes", "0", census?.[8]);
check("zero stale declarations", "0", census?.[9]);
check("zero duplicate routes/declarations", "0", census?.[10]);
check("zero class disagreements", "0", census?.[11]);
check("private-wrapper measurement is ready", "ready", census?.[12]);
check("all built mutations carry the trusted boundary wrapper", 84, wrapped.length);
check("the new disable/enable route is one of them", true, wrapped.some((route) => route.key === "POST /integrations/odoo/accounts/:id/status"));
check("exactly one fixed unbuilt handler exists", 1, fixed.length);
check("the fixed handler belongs only to Nexora", ["POST /nexora-ai/chat"], fixed.map((route) => route.key));
check("the unbuilt route accepts no handler behind its response", 1, fixed[0]?.handlers.length);
check("private integrations retain authentication", true, Boolean(authLayer));
check("public sign-in remains reachable anonymously", "next", authLayer?.publicAnon);
check("exactly one defence-in-depth capability layer is active", 1, capLayers.length);
check("capability layer denies nobody and admits Administrator", { nobody: "halt-403", admin: "next" }, { nobody: capLayers[0]?.capNobody, admin: capLayers[0]?.capAdmin });
check("all Express path variants remain denied", true, live.variantDenied);

console.log(`\n${pass} passed, ${fail} failed  (${pass + fail} assertions)`);
process.exit(fail ? 1 : 0);
