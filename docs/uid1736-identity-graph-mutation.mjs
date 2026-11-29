// UID 1736 — external mutation controls for identity-graph conflict checks.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { createAccountReconciliationPreview as createBaselinePreview } from "../server/company-account-reconciliation.mjs";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

let passed = 0;
const check = (label, expected, actual) => {
  assert.deepEqual(actual, expected, label); passed += 1;
  console.log(`PASS ${label}: ${JSON.stringify(actual)}`);
};
const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");
const repositoryRoot = path.resolve(import.meta.dirname, "..");
const subjectPath = path.join(repositoryRoot, "server", "company-account-reconciliation.mjs");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "uid1736-identity-mutation-"));
const mutantPaths = [];
let odooCalls = 0;
let trap = null;
const originalOdooUrl = process.env.ODOO_URL;
const statusBefore = execFileSync("git", ["status", "--short"], { cwd: repositoryRoot, encoding: "utf8" });

const desired = [
  { companyKey: "kozman", companyId: 101, name: "Mutation One", email: "one@uid1736.invalid",
    position: "Tax Associate", department: "Synthetic", roleTemplateKey: "staff_basic", rosterListed: true },
  { companyKey: "benchmark", companyId: 202, name: "Mutation Two", email: "two@uid1736.invalid",
    position: "Tax Associate", department: "Synthetic", roleTemplateKey: "staff_basic", rosterListed: true },
];
const baseAccount = { role: "Employee", position: "Tax Associate", roleKey: "employee",
  roleTemplateKey: "staff_basic", status: "active", passwordHash: "disposable-hash", rosterListed: false };

function fixture(name, accounts) {
  const dir = path.join(root, name); const sessionDir = path.join(dir, "sessions");
  fs.mkdirSync(sessionDir, { recursive: true });
  const paths = { accountsPath: path.join(dir, "accounts.json"), rolesPath: path.join(dir, "roles.json"),
    auditPath: path.join(dir, "audit-log.json"), previewPath: path.join(dir, "previews.json"), sessionDir };
  fs.writeFileSync(paths.accountsPath, `${JSON.stringify(accounts, null, 2)}\n`);
  fs.writeFileSync(paths.rolesPath, "[]\n"); fs.writeFileSync(paths.auditPath, "[]\n");
  return paths;
}

const businessHashes = (paths) => ({ accounts: sha256(fs.readFileSync(paths.accountsPath)),
  roles: sha256(fs.readFileSync(paths.rolesPath)), audit: sha256(fs.readFileSync(paths.auditPath)) });

function previewOutcome(createPreview, paths, fixtureDesired) {
  const before = businessHashes(paths); let code = null; let tokenIssued = false;
  try {
    const preview = createPreview({ ...paths, desired: fixtureDesired, skipped: [], sourceHash: sha256("mutation-source"),
      authenticatedAccountId: 1, nowMs: () => Date.parse("2026-09-15T00:00:00.000Z") });
    tokenIssued = Boolean(preview?.previewToken);
  } catch (error) {
    code = error.code;
  }
  return { code, tokenIssued, businessUnchanged: JSON.stringify(before) === JSON.stringify(businessHashes(paths)) };
}

async function importMutant(name, source, anchor, replacement) {
  assert.equal(source.split(anchor).length - 1, 1, `${name} mutation anchor must occur exactly once`);
  const mutantPath = path.join(path.dirname(subjectPath), `.uid1736-${process.pid}-${name}.mjs`);
  mutantPaths.push(mutantPath);
  fs.writeFileSync(mutantPath, source.replace(anchor, replacement));
  return import(`${pathToFileURL(mutantPath).href}?mutation=${crypto.randomUUID()}`);
}

try {
  trap = http.createServer((_request, response) => { odooCalls += 1; response.writeHead(500); response.end(); });
  await new Promise((resolve, reject) => {
    trap.once("error", reject); trap.listen(0, "127.0.0.1", resolve);
  });
  process.env.ODOO_URL = loopbackOdooUrl(`http://127.0.0.1:${trap.address().port}`);
  const source = fs.readFileSync(subjectPath, "utf8");

  const collisionAccounts = [
    { ...baseAccount, id: 10, name: "Legacy", email: desired[0].email, companyId: null },
    { ...baseAccount, id: 20, name: "Target", email: desired[0].email, companyId: 101 },
  ];
  const collisionBaselinePaths = fixture("collision-baseline", collisionAccounts);
  check("unmodified target-plus-legacy control refuses before token issuance",
    { code: "RECONCILIATION_IDENTITY_CONFLICT", tokenIssued: false, businessUnchanged: true },
    previewOutcome(createBaselinePreview, collisionBaselinePaths, [desired[0]]));
  const collisionAnchor = "if (assignedCandidates.length && legacyCandidates.length) {";
  const collisionMutant = await importMutant("target-legacy", source, collisionAnchor,
    "if (false && assignedCandidates.length && legacyCandidates.length) {");
  const collisionMutantPaths = fixture("collision-mutant", collisionAccounts);
  check("target-plus-legacy mutant is killed because it issues an unsafe actionable token",
    { code: null, tokenIssued: true, businessUnchanged: true },
    previewOutcome(collisionMutant.createAccountReconciliationPreview, collisionMutantPaths, [desired[0]]));

  const unlistedCollisionAccounts = [
    { ...baseAccount, id: 30, name: "Unlisted target", email: "unlisted-collision@uid1736.invalid", companyId: 101 },
    { ...baseAccount, id: 31, name: "Unlisted legacy", email: "unlisted-collision@uid1736.invalid", companyId: null },
  ];
  const unlistedBaselinePaths = fixture("unlisted-collision-baseline", unlistedCollisionAccounts);
  check("unmodified complete-graph control refuses an unlisted collision before token issuance",
    { code: "RECONCILIATION_IDENTITY_CONFLICT", tokenIssued: false, businessUnchanged: true },
    previewOutcome(createBaselinePreview, unlistedBaselinePaths, [desired[1]]));
  const graphAnchor = "const graph = validatePersistedIdentityGraph(existing);";
  const workbookOnlyMutant = await importMutant("workbook-only", source, graphAnchor,
    "const workbookEmails = new Set(desired.map((row) => normalizeEmail(row.email)));\n"
      + "  const graph = validatePersistedIdentityGraph(existing.filter((account) => workbookEmails.has(normalizeEmail(account?.email))));");
  const unlistedMutantPaths = fixture("unlisted-collision-mutant", unlistedCollisionAccounts);
  check("workbook-email-only validation mutant is killed by the unlisted-collision regression",
    { code: null, tokenIssued: true, businessUnchanged: true },
    previewOutcome(workbookOnlyMutant.createAccountReconciliationPreview, unlistedMutantPaths, [desired[1]]));

  const duplicateIdAccounts = [
    { ...baseAccount, id: 7, name: "First", email: desired[0].email, companyId: null },
    { ...baseAccount, id: 7, name: "Second", email: desired[1].email, companyId: null },
  ];
  const duplicateBaselinePaths = fixture("duplicate-id-baseline", duplicateIdAccounts);
  check("unmodified duplicate stable-ID control refuses before token issuance",
    { code: "RECONCILIATION_IDENTITY_CONFLICT", tokenIssued: false, businessUnchanged: true },
    previewOutcome(createBaselinePreview, duplicateBaselinePaths, desired));
  const duplicateIdAnchor = "if (candidates.length > 1) conflicts.push({ reason: \"account-id-duplicate\", companyKeys: [],";
  const duplicateIdMutant = await importMutant("duplicate-id", source, duplicateIdAnchor,
    "if (false && candidates.length > 1) conflicts.push({ reason: \"account-id-duplicate\", companyKeys: [],");
  const duplicateMutantPaths = fixture("duplicate-id-mutant", duplicateIdAccounts);
  check("duplicate stable-ID mutant is killed because it issues an unsafe actionable token",
    { code: null, tokenIssued: true, businessUnchanged: true },
    previewOutcome(duplicateIdMutant.createAccountReconciliationPreview, duplicateMutantPaths, desired));

  check("mutation controls make zero loopback Odoo calls", 0, odooCalls);
} finally {
  if (trap) await new Promise((resolve) => trap.close(resolve));
  // odoo-loopback: restores the caller's own value (this process makes no Odoo call after this line).
  if (originalOdooUrl === undefined) delete process.env.ODOO_URL; else process.env.ODOO_URL = originalOdooUrl; // odoo-loopback: restores the caller's own value
  for (const mutantPath of mutantPaths) fs.rmSync(mutantPath, { force: true });
  fs.rmSync(root, { recursive: true, force: true });
}

check("all disposable mutation stores are removed", false, fs.existsSync(root));
check("all temporary mutant modules are removed", true, mutantPaths.every((mutantPath) => !fs.existsSync(mutantPath)));
check("mutation harness restores the subject worktree status", statusBefore,
  execFileSync("git", ["status", "--short"], { cwd: repositoryRoot, encoding: "utf8" }));
console.log(`UID 1736 identity-graph mutation matrix: ${passed}/${passed} checks pass`);
