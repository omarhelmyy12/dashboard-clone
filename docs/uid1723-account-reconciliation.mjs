#!/usr/bin/env node
// UID 1723 read-only preparation tool. Reconciliation authority belongs to an authenticated
// application session; local shell/filesystem access never grants Administrator authority.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { desiredRosterAccounts, parseRosterWorkbook, reconcileAccounts } from "../server/company-account-reconciliation.mjs";

function fail(message) { console.error(message); process.exit(2); }
const args = process.argv.slice(2);
if (args.filter((arg) => arg === "--dry-run").length !== 1) {
  fail("This tool is read-only. Use exactly one --dry-run argument; authenticated preview/apply uses the application API.");
}
const read = (name) => {
  const hits = args.filter((arg) => arg.startsWith(`${name}=`));
  if (hits.length !== 1) fail(`Use exactly one ${name}=... argument.`);
  return hits[0].slice(name.length + 1);
};
const known = /^(--dry-run|--workbook=.+|--data-dir=.+|--kozman-company-id=\d+|--benchmark-company-id=\d+)$/;
if (args.some((arg) => !known.test(arg))) {
  fail("Unknown, positional, mutation, identity, token, session, empty or malformed argument.");
}
const workbook = path.resolve(read("--workbook"));
const dataDir = path.resolve(read("--data-dir"));
const sourceHash = crypto.createHash("sha256").update(fs.readFileSync(workbook)).digest("hex");
const companyIds = { kozman: Number(read("--kozman-company-id")), benchmark: Number(read("--benchmark-company-id")) };
const { desired, skipped } = desiredRosterAccounts(parseRosterWorkbook(workbook), companyIds);
const accountsPath = path.join(dataDir, "accounts.json");
const rolesPath = path.join(dataDir, "roles.json");
const existing = fs.existsSync(accountsPath) ? JSON.parse(fs.readFileSync(accountsPath, "utf8")) : [];
const roleRows = fs.existsSync(rolesPath) ? JSON.parse(fs.readFileSync(rolesPath, "utf8")) : [];
const plan = reconcileAccounts(existing, desired, { roleRows });
const safe = {
  version: plan.version, sourceHash, desiredCount: plan.desiredCount, matchedCount: plan.matchedCount,
  changedCount: plan.changedCount, unchangedCount: plan.unchangedCount, missingCount: plan.missingCount,
  legacyMigrationCount: plan.legacyMigrationCount, conflictCount: plan.conflictCount,
  matched: plan.matched.map(({ id, classification, before, after }) => ({ id, classification, before, after })),
  legacyMigrations: plan.legacyMigrations.map(({ id, classification, before, after }) => ({ id, classification, before, after })),
  missing: plan.missing.map(({ companyKey, companyId, position, roleTemplateKey }) => ({ companyKey, companyId, position, roleTemplateKey })),
  conflicts: plan.conflicts, unlisted: plan.unlisted, skippedCount: skipped.length, skipped,
};
console.log(JSON.stringify({ mode: "read-only-preparation", businessWrites: 0, previewIssued: false, ...safe }, null, 2));
