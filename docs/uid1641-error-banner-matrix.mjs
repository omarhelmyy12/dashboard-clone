// UID 1641 — the UI error banner and section guards must consume the server errors[] payload directly.
// Run: node docs/uid1641-error-banner-matrix.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { formatOdooErrorBanner, odooErrorSections, odooWarningSections } from "../src/lib/odooErrors.js";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const APP_SRC = fs.readFileSync(path.join(APP, "src", "App.jsx"), "utf8");
const results = [];
function check(label, expected, actual) {
  const ok = expected === actual;
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
}

const serverErrors = [
  { section: "companies", code: "load_failed", optional: false, message: "Unable to load this section." },
  { section: "departments", code: "access_denied", optional: true, message: "The configured Odoo API user does not have permission to read this model." },
  { section: "employees", code: "load_failed", optional: false, message: "Unable to load this section." },
];

// A server-reported failure appears in the operator banner, including the optional/access-denied case.
const banner = formatOdooErrorBanner(serverErrors);
check("server-reported companies failure appears in the UI banner", true, banner.includes("companies"));
check("server-reported departments warning appears in the UI banner", true, banner.includes("departments"));
check("server-reported employees failure appears in the UI banner", true, banner.includes("employees"));

// Valid empty results are successful because no errors[] entry exists; no data-length heuristic is used.
check("valid empty result has no failed sections", "", formatOdooErrorBanner([]));
check("valid empty result has no warning sections", 0, odooWarningSections([]).length);

// The banner population is exactly the server population: every error section is present, with no client-only
// section invented from empty arrays or omitted because it is optional.
const bannerSections = odooErrorSections(serverErrors);
check("banner section list equals errors[] section list", JSON.stringify(["companies", "departments", "employees"]), JSON.stringify(bannerSections));
check("no client-derived empty-data failure can appear", false, bannerSections.includes("projects"));
check("optional server section remains available to feature guards", JSON.stringify(["departments"]), JSON.stringify(odooWarningSections(serverErrors)));

// Structural guards prevent a future second derivation from returning. The only payload assignment and the
// banner call both name the canonical odooErrors state; the old duplicate locals are gone.
check("App stores the server errors[] payload as the canonical state", true,
  APP_SRC.includes("setOdooErrors(Array.isArray(payload.errors) ? payload.errors : [])"));
check("App banner reads the canonical errors state", true, APP_SRC.includes("formatOdooErrorBanner(odooErrors)"));
check("App no longer derives a separate failedSections population", false, APP_SRC.includes("const failedSections"));
check("App no longer derives a separate blockingErrors population", false, APP_SRC.includes("const blockingErrors"));

const passed = results.filter(Boolean).length;
const failed = results.length - passed;
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
