import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { UID1620_EXPECTED_ROUTE_POLICY } from "./uid1620-expected-route-policy.mjs";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "uid1620-exact-policy-"));
let pass = 0;
const check = (label, expected, actual) => {
  assert.deepEqual(actual, expected, label);
  pass += 1;
  console.log(`PASS ${label}`);
};
const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once("error", reject);
  server.listen(0, "127.0.0.1", () => { const port = server.address().port; server.close(() => resolve(port)); });
});
const canonical = (row) => ({
  key: row.key,
  authorityClass: row.authorityClass,
  capabilities: [...(row.capabilities || [])].sort(),
});
function comparePolicy(expectedRows, actualRows) {
  const duplicates = (rows) => {
    const counts = new Map();
    for (const row of rows) counts.set(row.key, (counts.get(row.key) || 0) + 1);
    return [...counts].filter(([, count]) => count > 1).map(([key]) => key).sort();
  };
  const expectedDuplicates = duplicates(expectedRows);
  const actualDuplicates = duplicates(actualRows);
  const expected = new Map(expectedRows.map((row) => [row.key, canonical(row)]));
  const actual = new Map(actualRows.map((row) => [row.key, canonical(row)]));
  const missing = [...expected.keys()].filter((key) => !actual.has(key)).sort();
  const extra = [...actual.keys()].filter((key) => !expected.has(key)).sort();
  const disagreements = [...expected.keys()].filter((key) => actual.has(key)
    && JSON.stringify(expected.get(key)) !== JSON.stringify(actual.get(key))).sort();
  return Object.freeze({
    ready: expectedDuplicates.length === 0 && actualDuplicates.length === 0
      && missing.length === 0 && extra.length === 0 && disagreements.length === 0,
    expectedDuplicates, actualDuplicates, missing, extra, disagreements,
  });
}
const changed = (rows, key, changes) => rows.map((row) => row.key === key ? { ...row, ...changes } : row);

try {
  fs.mkdirSync(path.join(root, "data"));
  fs.mkdirSync(path.join(root, "sessions"));
  const port = await freePort();
  Object.assign(process.env, {
    WORKSPACE_TEST_MODE: "1",
    SEED_DATA_DIR: "1",
    ROUTE_AUTHORITY_MODE: "enforce",
    AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false",
    DATA_DIR: path.join(root, "data"),
    SESSION_DIR: path.join(root, "sessions"),
    API_PORT: String(port), PORT: String(port), NODE_ENV: "development",
    ODOO_URL: loopbackOdooUrl("http://127.0.0.1:1"), ODOO_DB: "none", ODOO_USERNAME: "none", ODOO_PASSWORD: "none",
    SESSION_SECRET: crypto.randomBytes(32).toString("hex"),
    AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111",
    AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
    AZURE_CLIENT_SECRET: "uid1620-exact-policy-test",
    AZURE_REDIRECT_URI: `http://127.0.0.1:${port}/auth/callback`,
  });
  const { ROUTE_AUTHORITY, routeAuthorityState } = await import(`../server/index.js?uid1620-exact=${Date.now()}`);
  const actual = Object.entries(ROUTE_AUTHORITY).map(([key, policy]) => ({ key, ...policy }));
  const baseline = comparePolicy(UID1620_EXPECTED_ROUTE_POLICY, actual);
  // 83/66 since round 7: the old CRM screen's eight writes (all capability class) are retired.
  // 85/68 since new CRM round 8: + POST /integrations/crm/delivery-rows/:id/retire (capability class).
  // 91/74 since new CRM rounds 5-6: + the four renewal writes (review, propose, renew, lapse) and PUT
  // /integrations/crm/renewal-settings (all capability class).
  // 86/69 since new CRM round 4b: + POST /integrations/crm/handovers/:id (capability class).
  // 85/68 since new CRM rounds 2-3: + start-work, sign and the three engagement writes (all capability class).
  // 80/63 since new CRM round 1b: + the five opportunity writes, PUT /integrations/crm/exchange-rate and
  // PATCH /integrations/crm/services/:templateId (all capability class). 73/56 since round 1a: + POST and
  // PATCH /integrations/crm/clients.
  check("production runtime policy exactly matches the independent 85-route specification", true, baseline.ready);
  check("authority census has 85 routes and 85 unique declarations", { routes: 85, declarations: 85 }, {
    routes: routeAuthorityState.total, declarations: routeAuthorityState.declared,
  });
  const counts = Object.fromEntries(["capability", "ownership", "public", "unbuilt"]
    .map((authorityClass) => [authorityClass, actual.filter((row) => row.authorityClass === authorityClass).length]));
  check("independent class census is 68/11/5/1", { capability: 68, ownership: 11, public: 5, unbuilt: 1 }, counts);
  check("runtime measurement is exact and complete", {
    available: true, undeclared: 0, stale: 0, duplicates: 0, disagreements: 0, incomplete: 0,
  }, {
    available: routeAuthorityState.runtime.available,
    undeclared: routeAuthorityState.undeclared.length,
    stale: routeAuthorityState.stale.length,
    duplicates: routeAuthorityState.runtime.duplicateRoutes.length + routeAuthorityState.runtime.duplicateDeclarations.length,
    disagreements: routeAuthorityState.runtime.disagreements.length,
    incomplete: Object.values(routeAuthorityState.runtime.completeness).flat().length,
  });

  const expectDrift = (label, rows, field, key) => {
    const result = comparePolicy(UID1620_EXPECTED_ROUTE_POLICY, rows);
    check(label, { ready: false, evidence: [key] }, { ready: result.ready, evidence: result[field] });
  };
  expectDrift("wrong exact capability is detected",
    changed(actual, "PUT /integrations/odoo/email-config", { capabilities: ["manageRoles"] }),
    "disagreements", "PUT /integrations/odoo/email-config");
  expectDrift("capability changed to ownership is detected",
    changed(actual, "PUT /integrations/odoo/email-config", { authorityClass: "ownership", capabilities: [] }),
    "disagreements", "PUT /integrations/odoo/email-config");
  expectDrift("ownership changed to capability is detected",
    changed(actual, "POST /integrations/odoo/personal-tasks", { authorityClass: "capability", capabilities: ["manageRoles"] }),
    "disagreements", "POST /integrations/odoo/personal-tasks");
  expectDrift("public changed to ownership is detected",
    changed(actual, "POST /integrations/odoo/signin", { authorityClass: "ownership" }),
    "disagreements", "POST /integrations/odoo/signin");
  expectDrift("unbuilt changed to public is detected",
    changed(actual, "POST /nexora-ai/chat", { authorityClass: "public" }),
    "disagreements", "POST /nexora-ai/chat");
  expectDrift("missing declaration is detected", actual.filter((row) => row.key !== "PUT /integrations/odoo/email-config"),
    "missing", "PUT /integrations/odoo/email-config");
  expectDrift("duplicate declaration is detected", [...actual, actual.find((row) => row.key === "PUT /integrations/odoo/email-config")],
    "actualDuplicates", "PUT /integrations/odoo/email-config");
  expectDrift("stale or extra declaration is detected", [...actual, { key: "POST /stale", authorityClass: "public", capabilities: [] }],
    "extra", "POST /stale");
  expectDrift("a differently named extra declaration is detected", [...actual, { key: "DELETE /extra", authorityClass: "ownership", capabilities: [] }],
    "extra", "DELETE /extra");
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}

check("temporary exact-policy stores are removed", false, fs.existsSync(root));
console.log(`UID 1620 exact-policy matrix: ${pass}/${pass} checks pass`);
process.exit(0);
