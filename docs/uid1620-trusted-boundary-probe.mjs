import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const moduleRoot = path.resolve(process.argv[2]);
const marker = path.resolve(process.argv[3]);
const { createRouteAuthorityRegistry } = await import(pathToFileURL(path.join(moduleRoot, "route-authority-policy.mjs")));
const { installAndMeasureRouteAuthority } = await import(pathToFileURL(path.join(moduleRoot, "route-authority-registration.mjs")));

const roles = [
  { key: "operator", actions: ["manageIntegrations"] },
  { key: "wrong-capability", actions: ["manageRoles"] },
  { key: "employee", actions: [] },
];
let effectCalls = 0;
let ownershipCalls = 0;
let resolveDeniedOwnership;
const deniedOwnership = new Promise((resolve) => { resolveDeniedOwnership = resolve; });
const effect = async (_req, _res, next) => { effectCalls += 1; next?.(); };
const decideOwnership = async (req) => {
  ownershipCalls += 1;
  if (req.account?.id === 7) return true;
  await deniedOwnership;
  return false;
};
const response = () => ({
  headersSent: false, statusCode: null, body: null,
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; this.headersSent = true; return this; },
});

function build({ duplicateDeclaration = false, duplicateRoute = false } = {}) {
  const registry = createRouteAuthorityRegistry({ rolesProvider: () => roles });
  const fixed = registry.fixedUnbuiltHandler("POST /fixed", { status: 200, body: { ok: false, error: "Not implemented." } });
  const cap = registry.policy.capability("manageIntegrations");
  const entries = [
    ["PUT /cap", cap],
    ["PATCH /owned", registry.policy.ownership(decideOwnership)],
    ["POST /public", registry.policy.public()],
    ["POST /fixed", registry.policy.unbuilt()],
  ];
  if (duplicateDeclaration) entries.push(["PUT /cap", cap]);
  registry.define(entries);
  const layers = new Map([
    ["PUT /cap", [{ handle: effect }]],
    ["PATCH /owned", [{ handle: effect }]],
    ["POST /public", [{ handle: effect }]],
    ["POST /fixed", [{ handle: fixed }]],
  ]);
  const runtime = installAndMeasureRouteAuthority({
    registry, routeLayers: layers,
    duplicateRoutes: duplicateRoute ? [{ key: "PUT /cap", count: 2 }] : [],
  });
  return { registry, layers, runtime, fixed };
}

const baseline = build();
assert.equal(effectCalls, 0, "registration executed an effectful handler");
assert.equal(ownershipCalls, 0, "registration executed an ownership predicate");
assert.equal(baseline.runtime.available, true, "clean runtime measurement is unavailable");
assert.deepEqual(Object.values(baseline.runtime.completeness).flat(), [], "clean runtime measurement is incomplete");

const invoke = async (key, account) => {
  const res = response(); let nextCalls = 0;
  await baseline.layers.get(key)[0].handle({ account }, res, () => { nextCalls += 1; });
  return { status: res.statusCode, nextCalls };
};
assert.deepEqual(await invoke("PUT /cap", { id: 8, roleKey: "employee" }), { status: 403, nextCalls: 0 });
assert.equal(effectCalls, 0, "zero-capability employee reached the effect");
assert.deepEqual(await invoke("PUT /cap", { id: 9, roleKey: "wrong-capability" }), { status: 403, nextCalls: 0 });
assert.equal(effectCalls, 0, "wrong capability reached the effect");
assert.deepEqual(await invoke("PUT /cap", { id: 7, roleKey: "operator" }), { status: null, nextCalls: 1 });
assert.equal(effectCalls, 1, "authorized capability did not reach exactly one effect");

const deniedResponse = response(); let deniedNext = 0;
const deniedCall = baseline.layers.get("PATCH /owned")[0]
  .handle({ account: { id: 8, roleKey: "employee" } }, deniedResponse, () => { deniedNext += 1; });
await new Promise((resolve) => setImmediate(resolve));
assert.equal(effectCalls, 1, "ownership effect ran before awaiting the ownership decision");
resolveDeniedOwnership(false);
await deniedCall;
assert.deepEqual({ status: deniedResponse.statusCode, nextCalls: deniedNext, effects: effectCalls },
  { status: 403, nextCalls: 0, effects: 1 });
assert.deepEqual(await invoke("PATCH /owned", { id: 7, roleKey: "employee" }), { status: null, nextCalls: 1 });
assert.equal(effectCalls, 2, "authorized ownership did not reach exactly one effect");
assert.deepEqual(await invoke("POST /public", null), { status: null, nextCalls: 1 });
assert.equal(effectCalls, 3, "public boundary did not reach exactly one effect");

delete globalThis.__uid1620_unbuilt_effect;
const fixedResponse = response();
await baseline.layers.get("POST /fixed")[0].handle({}, fixedResponse);
assert.deepEqual({ status: fixedResponse.statusCode, body: fixedResponse.body },
  { status: 200, body: { ok: false, error: "Not implemented." } });
assert.equal(globalThis.__uid1620_unbuilt_effect, undefined, "fixed unbuilt boundary produced an effect");
assert.equal(fs.existsSync(marker), false, "fixed unbuilt boundary created a filesystem artifact");

const copiedMetadata = Object.assign(function permissive(_req, _res, next) { next(); }, {
  authorityClass: "capability", capabilities: ["manageIntegrations"],
});
assert.equal(baseline.registry.inspect("PUT /cap", [{ handle: copiedMetadata }]).authentic, false,
  "copyable metadata authenticated an ordinary function");
assert.equal(baseline.registry.inspect("POST /fixed", [baseline.layers.get("POST /fixed")[0], { handle: effect }]).authentic, false,
  "an appended handler remained a valid fixed-unbuilt boundary");
assert.equal(baseline.registry.inspect("POST /fixed", [{ handle: function fixedUnbuiltRoute() {} }]).authentic, false,
  "a replaced fixed-unbuilt handler authenticated by its name");

const registryA = createRouteAuthorityRegistry({ rolesProvider: () => roles });
const registryB = createRouteAuthorityRegistry({ rolesProvider: () => roles });
registryA.define([["POST /foreign", registryB.policy.public()]]);
const foreign = installAndMeasureRouteAuthority({
  registry: registryA,
  routeLayers: new Map([["POST /foreign", [{ handle: effect }]]]),
  duplicateRoutes: [],
});
assert.equal(foreign.available, false, "a foreign-registry policy authenticated");
assert.equal(foreign.invalidDeclarations[0]?.reason, "foreign-or-forged-policy");

const duplicateDeclaration = build({ duplicateDeclaration: true });
assert.equal(duplicateDeclaration.runtime.available, false, "a duplicate policy declaration was collapsed or ignored");
assert.equal(duplicateDeclaration.runtime.duplicateDeclarations.length, 1);
const duplicateRoute = build({ duplicateRoute: true });
assert.equal(duplicateRoute.runtime.available, false, "a duplicate router registration was ignored");
assert.equal(duplicateRoute.runtime.duplicateRoutes.length, 1);

console.log("trusted-boundary probe passed");
