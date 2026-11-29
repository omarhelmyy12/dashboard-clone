import fs from "node:fs";
import path from "node:path";
import { automaticMonthlyEngagementsRawDecision, AUTO_MONTHLY_ENGAGEMENTS_ENV } from "../server/automatic-monthly-engagements.mjs";

// Usage: node docs/deploy-auto-monthly-preflight.mjs [environment-file] [--expect=true|false]
//
// With no --expect, or with --expect=false, it PASSES only when automatic monthly processing is explicitly
// DISABLED. That is the check before a deployment restart, and it is unchanged: the verification boot of a new
// build stays write-disabled (UID 1717), because the startup trigger writes to Odoo 5 s after boot.
// --expect=true is the check for the SEPARATE, later step that restores a recorded `true` once the deployment is
// verified (docs/deploy-runbook.md, "Restore automatic monthly processing"): it PASSES only when processing is
// explicitly ENABLED by one unambiguous source. A mismatch, or an invalid, duplicate or conflicting value, FAILS
// (exit 1) in both modes.
// Usage errors exit 2 before anything is read: more than one environment file, an option other than exactly
// --expect=true or --expect=false, or --expect given twice.
const USAGE = "AUTO MONTHLY PREFLIGHT: FAIL — usage: node docs/deploy-auto-monthly-preflight.mjs [environment-file] [--expect=true|false]";
const files = []; let expect = null; let usageError = false;
for (const arg of process.argv.slice(2)) {
  if (!arg.startsWith("--")) { files.push(arg); continue; }
  const option = /^--expect=(true|false)$/.exec(arg);
  if (!option || expect !== null) { usageError = true; break; }
  expect = option[1];
}
if (usageError || files.length > 1) {
  console.error(USAGE);
  process.exit(2);
}
const expectEnabled = expect === "true";

const environmentPath = path.resolve(files[0] || ".env");
let source = null; let readError = false;
try { source = fs.readFileSync(environmentPath, "utf8"); }
catch (error) { if (error?.code !== "ENOENT") readError = true; }

// This is the same pre-dotenv decision used by server/index.js. Inherited process state is included,
// so a valid file cannot hide a conflicting service-level environment value.
const decision = automaticMonthlyEngagementsRawDecision({
  processEnvironment: process.env,
  dotenvSource: source,
  dotenvReadError: readError,
});
const wantedCode = expectEnabled ? "AUTO_MONTHLY_ENGAGEMENTS_ENABLED" : "AUTO_MONTHLY_ENGAGEMENTS_DISABLED";
if (!decision.configured || decision.enabled !== expectEnabled || decision.code !== wantedCode) {
  const consequence = expectEnabled
    ? "Expected state=enabled (--expect=true): automatic monthly processing is not restored."
    : "Deployment restart must remain write-disabled.";
  console.error(`AUTO MONTHLY PREFLIGHT: FAIL — ${decision.code}; state=${decision.enabled ? "enabled" : "disabled"}; source=${decision.source || "none"}. ${consequence}`);
  process.exit(1);
}

console.log(`AUTO MONTHLY PREFLIGHT: PASS — ${decision.code}; state=${expectEnabled ? "enabled" : "disabled"}; source=${decision.source}. ${AUTO_MONTHLY_ENGAGEMENTS_ENV} is supplied by one unambiguous source.`);
