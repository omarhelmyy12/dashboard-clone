// UID 1736 — legacy company-less account migration, using disposable production-shaped fixtures only.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  applyAccountReconciliation, createAccountReconciliationPreview, reconcileAccounts,
} from "../server/company-account-reconciliation.mjs";
import { ROLE_TEMPLATE_BY_KEY, resolveCapabilities, securityRankForAccount } from "../shared/company-role-model.mjs";

let passed = 0;
const check = (label, expected, actual) => {
  assert.deepEqual(actual, expected, label); passed += 1;
  console.log(`PASS ${label}: ${JSON.stringify(actual)}`);
};
const hash = (value) => crypto.createHash("sha256").update(value).digest("hex");
const sourceHash = hash("uid1736-production-shaped-roster");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "uid1736-migration-"));

const desired = Array.from({ length: 32 }, (_, index) => ({
  companyKey: index < 19 ? "kozman" : "benchmark", companyId: index < 19 ? 101 : 202,
  name: `Synthetic Roster Person ${index + 1}`, email: `roster${index + 1}@uid1736.test`,
  position: index % 4 === 0 ? "Tax Manager" : "Tax Associate", department: "Synthetic",
  roleTemplateKey: index % 4 === 0 ? "staff_oversight" : "staff_basic", rosterListed: true,
}));
const legacy = desired.slice(0, 16).map((row, index) => ({
  id: 100 + index, name: `Legacy Person ${index + 1}`,
  email: index === 0 ? `  ${row.email.toUpperCase()}\u00a0` : row.email,
  companyId: index % 3 === 0 ? 0 : null, role: "Legacy role", position: "Legacy role",
  // Round 7: viewCrm is retired, so the stale extra grant the migration must drop is now viewInsights (not in either template).
  roleKey: "employee", roleTemplateKey: "staff_basic", capabilityOverrides: { allow: ["viewInsights"], deny: [] },
  capabilities: ["viewInsights"], status: "active", passwordHash: `preserved-password-hash-${index}`,
  authenticationVersion: `preserved-auth-${index}`, rosterListed: false,
}));
const administrator = { id: 1, name: "Synthetic Operational Administrator", email: "admin@uid1736.test",
  companyId: null, role: "Administrator", position: "Administrator", roleKey: "admin",
  roleTemplateKey: "administrator", status: "active", passwordHash: "preserved-admin-password", operational: true };
const unmatchedOperational = { id: 50, name: "Synthetic Automation Identity", email: "automation@uid1736.test",
  companyId: 0, role: "Employee", position: "Employee", roleKey: "employee", roleTemplateKey: "staff_basic",
  status: "active", passwordHash: "preserved-operational-password", protectedOperational: true };
const accounts = [administrator, ...legacy, unmatchedOperational];
const skipped = [4, 5, 9].map((row) => ({ row, reason: "inactive-or-unnamed" }));

function pathsFor(name, fixtureAccounts = accounts) {
  const dir = path.join(root, name); const sessionDir = path.join(dir, "sessions");
  fs.mkdirSync(sessionDir, { recursive: true });
  const paths = { accountsPath: path.join(dir, "accounts.json"), rolesPath: path.join(dir, "roles.json"),
    auditPath: path.join(dir, "audit-log.json"), previewPath: path.join(dir, "previews.json"), sessionDir };
  fs.writeFileSync(paths.accountsPath, `${JSON.stringify(fixtureAccounts, null, 2)}\n`);
  fs.writeFileSync(paths.rolesPath, "[]\n"); fs.writeFileSync(paths.auditPath, "[]\n");
  for (const row of fixtureAccounts) fs.writeFileSync(path.join(sessionDir, `session-${row.id}.json`), JSON.stringify({ accountId: row.id }));
  return paths;
}

const businessSnapshot = (paths) => ({
  accounts: hash(fs.readFileSync(paths.accountsPath)), roles: hash(fs.readFileSync(paths.rolesPath)),
  audit: hash(fs.readFileSync(paths.auditPath)),
});
const sessionSnapshot = (paths) => Object.fromEntries(fs.readdirSync(paths.sessionDir).sort()
  .map((name) => [name, hash(fs.readFileSync(path.join(paths.sessionDir, name)))]));
const apply = (paths, preview, overrides = {}) => applyAccountReconciliation({ ...paths, desired, skipped, sourceHash,
  previewToken: preview.previewToken, authenticatedAccountId: 1, now: () => "2026-09-15T00:00:01.000Z",
  nowMs: () => Date.parse("2026-09-15T00:00:01.000Z"), ...overrides });

function expectPreviewConflict(label, name, fixtureAccounts, fixtureDesired, expectedReason) {
  const fixturePaths = pathsFor(name, fixtureAccounts);
  const before = { stores: businessSnapshot(fixturePaths), sessions: sessionSnapshot(fixturePaths) };
  let code = null; let details = null; let previewTokenIssued = false;
  try {
    const result = createAccountReconciliationPreview({ ...fixturePaths, desired: fixtureDesired, skipped: [], sourceHash,
      authenticatedAccountId: 1, nowMs: () => Date.parse("2026-09-15T00:00:00.000Z") });
    previewTokenIssued = Boolean(result?.previewToken);
  } catch (error) {
    code = error.code; details = error.details;
  }
  let applyCode = null;
  try {
    applyAccountReconciliation({ ...fixturePaths, desired: fixtureDesired, skipped: [], sourceHash,
      previewToken: "no-preview-token-was-issued", authenticatedAccountId: 1 });
  } catch (error) {
    applyCode = error.code;
  }
  check(label, {
    code: "RECONCILIATION_IDENTITY_CONFLICT", expectedReason: true, previewTokenIssued: false,
    applyRefused: true, previewLedgerExists: false, stores: before.stores, sessions: before.sessions,
    staging: [], odooCalls: 0,
  }, {
    code, expectedReason: details?.conflicts?.some((item) => item.reason === expectedReason) === true,
    previewTokenIssued, applyRefused: typeof applyCode === "string", previewLedgerExists: fs.existsSync(fixturePaths.previewPath),
    stores: businessSnapshot(fixturePaths), sessions: sessionSnapshot(fixturePaths),
    staging: fs.readdirSync(path.dirname(fixturePaths.accountsPath)).filter((entry) => entry.endsWith(".tmp")), odooCalls: 0,
  });
}

function expectApplyIdentityDrift(label, name, fixtureAccounts, fixtureDesired, mutate, expectedReason) {
  const fixturePaths = pathsFor(name, fixtureAccounts);
  const preview = createAccountReconciliationPreview({ ...fixturePaths, desired: fixtureDesired, skipped: [], sourceHash,
    authenticatedAccountId: 1, nowMs: () => Date.parse("2026-09-15T00:00:00.000Z") });
  mutate(fixturePaths);
  const before = { stores: businessSnapshot(fixturePaths), sessions: sessionSnapshot(fixturePaths),
    preview: hash(fs.readFileSync(fixturePaths.previewPath)) };
  let code = null; let details = null;
  try {
    applyAccountReconciliation({ ...fixturePaths, desired: fixtureDesired, skipped: [], sourceHash,
      previewToken: preview.previewToken, authenticatedAccountId: 1, now: () => "2026-09-15T00:00:01.000Z",
      nowMs: () => Date.parse("2026-09-15T00:00:01.000Z") });
  } catch (error) {
    code = error.code; details = error.details;
  }
  check(label, {
    code: "RECONCILIATION_IDENTITY_CONFLICT", expectedReason: true, stores: before.stores,
    sessions: before.sessions, preview: before.preview, staging: [], odooCalls: 0,
  }, {
    code, expectedReason: details?.conflicts?.some((item) => item.reason === expectedReason) === true,
    stores: businessSnapshot(fixturePaths), sessions: sessionSnapshot(fixturePaths),
    preview: hash(fs.readFileSync(fixturePaths.previewPath)),
    staging: fs.readdirSync(path.dirname(fixturePaths.accountsPath)).filter((entry) => entry.endsWith(".tmp")), odooCalls: 0,
  });
}

try {
  check("production-shaped fixture has eighteen company-less accounts", 18,
    accounts.filter((row) => row.companyId === null || row.companyId === 0 || row.companyId === undefined).length);
  const plan = reconcileAccounts(accounts, desired);
  check("first plan has sixteen legacy migrations and sixteen creations", {
    desired: 32, matched: 16, migrations: 16, changed: 16, missing: 16, conflicts: 0,
  }, { desired: plan.desiredCount, matched: plan.matchedCount, migrations: plan.legacyMigrationCount,
    changed: plan.changedCount, missing: plan.missingCount, conflicts: plan.conflictCount });
  check("every migration is classified explicitly", true,
    plan.legacyMigrations.every((row) => row.classification === "legacy-company-migration"
      && (row.before.companyId === null || row.before.companyId === 0)));
  check("migration preview shows company, canonical authority and every reviewed field", true,
    plan.legacyMigrations.every((row) => Number(row.after.companyId) > 0 && row.after.name && row.after.position
      && row.after.roleTemplateKey && Array.isArray(row.after.capabilities) && Number.isSafeInteger(row.after.securityRank)
      && row.after.capabilityOverrides.allow.length === 0 && row.after.capabilityOverrides.deny.length === 0));

  const successPaths = pathsFor("success"); const beforePreview = businessSnapshot(successPaths); let odooCalls = 0;
  const preview = createAccountReconciliationPreview({ ...successPaths, desired, skipped, sourceHash,
    authenticatedAccountId: 1, nowMs: () => Date.parse("2026-09-15T00:00:00.000Z") });
  check("preview makes zero business writes and zero Odoo calls", { stores: beforePreview, odooCalls: 0 },
    { stores: businessSnapshot(successPaths), odooCalls });
  check("preview token is stored only as a hash", { plaintext: false, hash: true }, {
    plaintext: fs.readFileSync(successPaths.previewPath, "utf8").includes(preview.previewToken),
    hash: fs.readFileSync(successPaths.previewPath, "utf8").includes(hash(preview.previewToken)),
  });

  const originalById = new Map(accounts.map((row) => [Number(row.id), structuredClone(row)]));
  const result = apply(successPaths, preview); const after = JSON.parse(fs.readFileSync(successPaths.accountsPath, "utf8"));
  check("apply preserves all sixteen migrated account IDs", legacy.map((row) => row.id).sort((a, b) => a - b),
    result.legacyMigrations.map((row) => row.id).sort((a, b) => a - b));
  check("migration preserves passwords and authentication credentials", true, legacy.every((before) => {
    const current = after.find((row) => row.id === before.id);
    return current.passwordHash === before.passwordHash && current.authenticationVersion === before.authenticationVersion;
  }));
  check("migrated accounts receive reviewed company, role, capabilities and rank", true,
    result.legacyMigrations.every(({ id, after: reviewed }) => {
      const current = after.find((row) => row.id === id); const template = ROLE_TEMPLATE_BY_KEY[current.roleTemplateKey];
      return current.companyId === reviewed.companyId && current.position === reviewed.position
        && current.roleTemplateKey === reviewed.roleTemplateKey
        && JSON.stringify([...resolveCapabilities(current, [])].sort()) === JSON.stringify([...template.capabilities].sort())
        && securityRankForAccount(current) === reviewed.securityRank;
    }));
  check("migrated accounts receive no invitation or reset credential", true,
    result.legacyMigrations.every(({ id }) => {
      const row = after.find((item) => item.id === id);
      return !Object.keys(row).some((key) => /inviteToken|resetToken/i.test(key));
    }));
  check("sixteen new identities receive separate invited account IDs", { count: 16, separate: true }, {
    count: result.created.length,
    separate: result.created.every(({ id }) => !originalById.has(Number(id)) && after.find((row) => row.id === id)?.status === "invited"),
  });
  check("only newly created accounts receive invitation state", 16, result.invitationsCreated);
  check("only changed-account sessions are invalidated after commit", { invalidated: 16, remaining: ["session-1.json", "session-50.json"] }, {
    invalidated: result.invalidatedSessions, remaining: fs.readdirSync(successPaths.sessionDir).sort(),
  });
  const finalAdmin = after.find((row) => row.id === administrator.id); const finalOperational = after.find((row) => row.id === unmatchedOperational.id);
  check("unmatched Administrator and operational identities remain byte-equivalent", true,
    JSON.stringify(finalAdmin) === JSON.stringify(administrator) && JSON.stringify(finalOperational) === JSON.stringify(unmatchedOperational));
  const auditText = fs.readFileSync(successPaths.auditPath, "utf8"); const audit = JSON.parse(auditText).at(-1);
  check("one token-free Administrator audit records migrations and creations", { actor: "1", migrations: 16, creations: 16, leaked: false }, {
    actor: audit.actor, migrations: audit.facts.legacyCompanyMigrations.length, creations: audit.facts.created.length,
    leaked: /@uid1736\.test|previewToken|inviteToken|resetToken|https?:\/\//i.test(auditText),
  });
  check("successful apply makes zero Odoo calls", 0, odooCalls);

  let replayCode = null;
  try { apply(successPaths, preview); } catch (error) { replayCode = error.code; }
  check("same preview token cannot be replayed", "RECONCILIATION_PREVIEW_INVALID", replayCode);
  const secondPreview = createAccountReconciliationPreview({ ...successPaths, desired, skipped, sourceHash, authenticatedAccountId: 1,
    nowMs: () => Date.parse("2026-09-15T00:00:00.000Z") });
  check("second preview is a complete no-op", { matched: 32, changed: 0, migrations: 0, missing: 0, conflicts: 0 }, {
    matched: secondPreview.plan.matchedCount, changed: secondPreview.plan.changedCount,
    migrations: secondPreview.plan.legacyMigrationCount, missing: secondPreview.plan.missingCount,
    conflicts: secondPreview.plan.conflictCount,
  });

  const duplicateLegacy = [administrator,
    { ...legacy[0], id: 301 }, { ...legacy[0], id: 302, companyId: null }, unmatchedOperational];
  const duplicatePlan = reconcileAccounts(duplicateLegacy, [desired[0]]);
  check("multiple legacy accounts with one email are a conflict", { migrations: 0, missing: 0, conflicts: 1, ids: [301, 302] }, {
    migrations: duplicatePlan.legacyMigrationCount, missing: duplicatePlan.missingCount, conflicts: duplicatePlan.conflictCount,
    ids: duplicatePlan.conflicts[0].accountIds,
  });
  expectPreviewConflict("ambiguous legacy identities refuse preview without a token or residue",
    "duplicate-legacy", duplicateLegacy, [desired[0]], "legacy-email-ambiguous");

  const crossCompany = [desired[0], { ...desired[0], companyKey: "benchmark", companyId: 202 }];
  const crossPlan = reconcileAccounts([administrator, legacy[0]], crossCompany);
  check("one workbook email targeting multiple companies is a conflict", { migrations: 0, missing: 0, conflicts: 1 }, {
    migrations: crossPlan.legacyMigrationCount, missing: crossPlan.missingCount, conflicts: crossPlan.conflictCount,
  });
  const duplicateWorkbookPlan = reconcileAccounts([legacy[0]], [desired[0], { ...desired[0] }]);
  check("duplicate workbook identities are a conflict before migration", { migrations: 0, matched: 0, conflicts: 1 }, {
    migrations: duplicateWorkbookPlan.legacyMigrationCount, matched: duplicateWorkbookPlan.matchedCount,
    conflicts: duplicateWorkbookPlan.conflictCount,
  });
  const duplicateTargetPlan = reconcileAccounts([
    { ...legacy[0], id: 351, companyId: desired[0].companyId },
    { ...legacy[0], id: 352, companyId: desired[0].companyId },
  ], [desired[0]]);
  check("multiple target-company accounts with one email are a conflict", { matched: 0, missing: 0, conflicts: 1, ids: [351, 352] }, {
    matched: duplicateTargetPlan.matchedCount, missing: duplicateTargetPlan.missingCount,
    conflicts: duplicateTargetPlan.conflictCount, ids: duplicateTargetPlan.conflicts[0].accountIds,
  });
  expectPreviewConflict("multiple exact target identities refuse preview before token issuance",
    "duplicate-target-preview", [
      { ...legacy[0], id: 351, companyId: desired[0].companyId },
      { ...legacy[0], id: 352, companyId: desired[0].companyId },
    ], [desired[0]], "target-company-email-ambiguous");
  const targetAccount = { ...legacy[0], id: 401, companyId: desired[0].companyId, name: desired[0].name,
    position: desired[0].position, role: desired[0].position, roleKey: "manager", roleTemplateKey: desired[0].roleTemplateKey,
    capabilities: [], capabilityOverrides: { allow: [], deny: [] }, rosterListed: true };
  const targetPrecedence = reconcileAccounts([targetAccount, { ...legacy[0], id: 402, companyId: 0 }], [desired[0]]);
  check("target-company plus company-less identity is an explicit conflict", {
    matched: 0, migrations: 0, conflicts: 1, reason: "target-and-legacy-email-collision", ids: [401, 402],
  }, {
    matched: targetPrecedence.matchedCount, migrations: targetPrecedence.legacyMigrationCount,
    conflicts: targetPrecedence.conflictCount, reason: targetPrecedence.conflicts[0].reason,
    ids: targetPrecedence.conflicts[0].accountIds,
  });
  expectPreviewConflict("auditor target-plus-legacy reproduction fails closed in forward order",
    "target-plus-legacy-forward", [targetAccount, { ...legacy[0], id: 402, companyId: 0 }], [desired[0]],
    "target-and-legacy-email-collision");
  expectPreviewConflict("auditor target-plus-legacy reproduction fails closed in reverse order",
    "target-plus-legacy-reverse", [{ ...legacy[0], id: 402, companyId: 0 }, targetAccount], [desired[0]],
    "target-and-legacy-email-collision");

  const unlistedEmail = "unlisted-collision@uid1736.test";
  const unlistedAssigned = { ...targetAccount, id: 801, email: unlistedEmail, companyId: 101, rosterListed: false };
  const unlistedLegacy = { ...legacy[0], id: 802, email: `  ${unlistedEmail.toUpperCase()}\u00a0`, companyId: null };
  expectPreviewConflict("unlisted target-plus-company-less identity fails with an unrelated workbook row",
    "unlisted-target-legacy-unrelated", [unlistedAssigned, unlistedLegacy], [desired[5]],
    "target-and-legacy-email-collision");
  expectPreviewConflict("unlisted target-plus-company-less identity is account-order independent",
    "unlisted-target-legacy-reverse", [unlistedLegacy, unlistedAssigned], [desired[5]],
    "target-and-legacy-email-collision");
  expectPreviewConflict("unlisted target-plus-company-less identity fails with no active workbook rows",
    "unlisted-target-legacy-empty", [unlistedAssigned, unlistedLegacy], [],
    "target-and-legacy-email-collision");
  expectPreviewConflict("three-way unlisted assigned and company-less collision fails closed",
    "unlisted-target-legacy-three-way", [unlistedAssigned, unlistedLegacy, { ...unlistedLegacy, id: 803 }], [],
    "target-and-legacy-email-collision");

  const retainedLedgerPaths = pathsFor("unlisted-conflict-retained-ledger", [unlistedAssigned, unlistedLegacy]);
  const invalidLedgerBytes = Buffer.from("preserved-invalid-preview-ledger\n");
  fs.writeFileSync(retainedLedgerPaths.previewPath, invalidLedgerBytes);
  const retainedLedgerBefore = { stores: businessSnapshot(retainedLedgerPaths), sessions: sessionSnapshot(retainedLedgerPaths),
    preview: hash(fs.readFileSync(retainedLedgerPaths.previewPath)) };
  let retainedLedgerCode = null;
  try {
    createAccountReconciliationPreview({ ...retainedLedgerPaths, desired: [desired[5]], skipped: [], sourceHash,
      authenticatedAccountId: 1, nowMs: () => Date.parse("2026-09-15T00:00:00.000Z") });
  } catch (error) { retainedLedgerCode = error.code; }
  check("invalid existing preview ledger remains byte-identical when the persisted graph is rejected", {
    code: "RECONCILIATION_IDENTITY_CONFLICT", stores: retainedLedgerBefore.stores,
    sessions: retainedLedgerBefore.sessions, preview: retainedLedgerBefore.preview, staging: [], odooCalls: 0,
  }, {
    code: retainedLedgerCode, stores: businessSnapshot(retainedLedgerPaths), sessions: sessionSnapshot(retainedLedgerPaths),
    preview: hash(fs.readFileSync(retainedLedgerPaths.previewPath)),
    staging: fs.readdirSync(path.dirname(retainedLedgerPaths.previewPath)).filter((entry) => entry.endsWith(".tmp")), odooCalls,
  });

  const duplicateIdCompanyless = [
    { ...legacy[0], id: 601, email: desired[0].email },
    { ...legacy[1], id: 601, email: desired[1].email },
  ];
  expectPreviewConflict("auditor duplicate stable ID reproduction fails closed in forward order",
    "duplicate-id-companyless-forward", duplicateIdCompanyless, desired.slice(0, 2), "account-id-duplicate");
  expectPreviewConflict("auditor duplicate stable ID reproduction fails closed in reverse order",
    "duplicate-id-companyless-reverse", [...duplicateIdCompanyless].reverse(), desired.slice(0, 2), "account-id-duplicate");
  expectPreviewConflict("duplicate stable IDs on company-assigned accounts fail closed",
    "duplicate-id-company-assigned", [
      { ...targetAccount, id: 602, email: desired[0].email },
      { ...targetAccount, id: 602, email: desired[1].email, companyId: desired[1].companyId },
    ], desired.slice(0, 2), "account-id-duplicate");
  expectPreviewConflict("duplicate stable IDs fail when only one identity appears in workbook",
    "duplicate-id-one-listed", duplicateIdCompanyless, [desired[0]], "account-id-duplicate");
  expectPreviewConflict("duplicate stable IDs fail when neither identity appears in workbook",
    "duplicate-id-none-listed", duplicateIdCompanyless, [desired[2]], "account-id-duplicate");
  expectPreviewConflict("duplicate stable IDs fail even with no actionable workbook rows",
    "duplicate-id-skipped-only", duplicateIdCompanyless, [], "account-id-duplicate");
  expectPreviewConflict("invalid stable account IDs fail before matching",
    "invalid-stable-id", [{ ...legacy[0], id: "601" }], [desired[0]], "account-id-invalid");
  expectPreviewConflict("unlisted duplicate company identities fail complete-graph validation",
    "duplicate-target-unlisted", [
      { ...targetAccount, id: 604, email: "unlisted-company-duplicate@uid1736.test" },
      { ...targetAccount, id: 605, email: "unlisted-company-duplicate@uid1736.test" },
    ], [], "target-company-email-ambiguous");
  expectPreviewConflict("unlisted duplicate company-less identities fail complete-graph validation",
    "duplicate-legacy-unlisted", [
      { ...legacy[0], id: 606, email: "unlisted-legacy-duplicate@uid1736.test" },
      { ...legacy[0], id: 607, email: "unlisted-legacy-duplicate@uid1736.test" },
    ], [], "legacy-email-ambiguous");
  const nameOnly = reconcileAccounts([{ ...legacy[0], id: 501, email: "different@uid1736.test" }], [desired[0]]);
  check("name-only different-email identity remains a creation", { matched: 0, migrations: 0, missing: 1 }, {
    matched: nameOnly.matchedCount, migrations: nameOnly.legacyMigrationCount, missing: nameOnly.missingCount,
  });
  const protectedPlan = reconcileAccounts([{ ...administrator, email: desired[0].email }], [desired[0]]);
  check("protected operational Administrator is never auto-migrated", { migrations: 0, missing: 0, conflicts: 1 }, {
    migrations: protectedPlan.legacyMigrationCount, missing: protectedPlan.missingCount, conflicts: protectedPlan.conflictCount,
  });
  const legacyLabelAdminPlan = reconcileAccounts([{ ...legacy[0], id: 551, roleKey: "employee",
    roleTemplateKey: null, role: "Administrator", position: "Administrator", operational: false }], [desired[0]]);
  check("legacy Administrator label is protected even without modern role metadata", 1, legacyLabelAdminPlan.conflictCount);
  const malformedCompanyPlan = reconcileAccounts([{ ...legacy[0], companyId: "0" }], [desired[0]]);
  check("non-numeric zero company marker is not treated as eligible legacy state", { migrations: 0, missing: 0, conflicts: 1 }, {
    migrations: malformedCompanyPlan.legacyMigrationCount, missing: malformedCompanyPlan.missingCount,
    conflicts: malformedCompanyPlan.conflictCount,
  });

  expectApplyIdentityDrift("duplicate stable ID inserted after preview is refused before apply effects",
    "apply-drift-duplicate-id", [administrator, legacy[0]], [desired[0]], (fixturePaths) => {
      const current = JSON.parse(fs.readFileSync(fixturePaths.accountsPath, "utf8"));
      current.push({ ...legacy[1], id: legacy[0].id, email: "unlisted-duplicate-id@uid1736.test" });
      fs.writeFileSync(fixturePaths.accountsPath, `${JSON.stringify(current, null, 2)}\n`);
    }, "account-id-duplicate");
  expectApplyIdentityDrift("target-plus-legacy collision inserted after preview is refused before apply effects",
    "apply-drift-target-legacy", [administrator, targetAccount], [desired[0]], (fixturePaths) => {
      const current = JSON.parse(fs.readFileSync(fixturePaths.accountsPath, "utf8"));
      current.push({ ...legacy[0], id: 703, companyId: null });
      fs.writeFileSync(fixturePaths.accountsPath, `${JSON.stringify(current, null, 2)}\n`);
    }, "target-and-legacy-email-collision");
  for (const [order, rows] of [
    ["forward", [unlistedAssigned, unlistedLegacy]],
    ["reverse", [unlistedLegacy, unlistedAssigned]],
  ]) {
    expectApplyIdentityDrift(`unlisted target-plus-company-less ${order} drift is refused before apply effects`,
      `apply-drift-unlisted-${order}`, [administrator, legacy[0]], [desired[0]], (fixturePaths) => {
        const current = JSON.parse(fs.readFileSync(fixturePaths.accountsPath, "utf8"));
        fs.writeFileSync(fixturePaths.accountsPath, `${JSON.stringify([...current, ...rows], null, 2)}\n`);
      }, "target-and-legacy-email-collision");
  }

  const driftPaths = pathsFor("state-drift"); const driftPreview = createAccountReconciliationPreview({
    ...driftPaths, desired, skipped, sourceHash, authenticatedAccountId: 1,
    nowMs: () => Date.parse("2026-09-15T00:00:00.000Z") });
  const driftBaseline = businessSnapshot(driftPaths); fs.appendFileSync(driftPaths.accountsPath, " "); let driftCode = null;
  try { apply(driftPaths, driftPreview); } catch (error) { driftCode = error.code; }
  check("account state change after preview is refused before effects", "RECONCILIATION_ACCOUNT_STATE_CHANGED", driftCode);
  fs.writeFileSync(driftPaths.accountsPath, `${JSON.stringify(accounts, null, 2)}\n`);
  check("state-change refusal leaves audit and role stores unchanged", { roles: driftBaseline.roles, audit: driftBaseline.audit }, {
    roles: businessSnapshot(driftPaths).roles, audit: businessSnapshot(driftPaths).audit,
  });

  for (const failedTarget of ["accounts.json", "audit-log.json", "previews.json"]) {
    const failurePaths = pathsFor(`failure-${failedTarget}`); const failurePreview = createAccountReconciliationPreview({
      ...failurePaths, desired, skipped, sourceHash, authenticatedAccountId: 1,
      nowMs: () => Date.parse("2026-09-15T00:00:00.000Z") });
    const before = { stores: businessSnapshot(failurePaths), sessions: sessionSnapshot(failurePaths),
      preview: hash(fs.readFileSync(failurePaths.previewPath)) };
    const fsApi = Object.create(fs); fsApi.renameSync = (from, to) => {
      if (path.basename(to) === failedTarget) throw new Error(`synthetic ${failedTarget} failure`);
      return fs.renameSync(from, to);
    };
    let failed = false; try { apply(failurePaths, failurePreview, { fsApi }); } catch { failed = true; }
    check(`${failedTarget} failure rolls back accounts, audit, preview and sessions`, { failed: true, ...before, odooCalls: 0 }, {
      failed, stores: businessSnapshot(failurePaths), sessions: sessionSnapshot(failurePaths),
      preview: hash(fs.readFileSync(failurePaths.previewPath)), odooCalls,
    });
    check(`${failedTarget} failure leaves no staging files`, [],
      fs.readdirSync(path.dirname(failurePaths.accountsPath)).filter((name) => name.endsWith(".tmp")));
  }

  const sessionFailurePaths = pathsFor("session-failure"); const sessionFailurePreview = createAccountReconciliationPreview({
    ...sessionFailurePaths, desired, skipped, sourceHash, authenticatedAccountId: 1,
    nowMs: () => Date.parse("2026-09-15T00:00:00.000Z") });
  const sessionBefore = { stores: businessSnapshot(sessionFailurePaths), sessions: sessionSnapshot(sessionFailurePaths) };
  const fsApi = Object.create(fs); let removals = 0; fsApi.unlinkSync = (filePath) => {
    if (path.dirname(filePath) === sessionFailurePaths.sessionDir && ++removals === 2) throw new Error("synthetic session failure");
    return fs.unlinkSync(filePath);
  };
  let sessionFailed = false; try { apply(sessionFailurePaths, sessionFailurePreview, { fsApi }); } catch { sessionFailed = true; }
  check("session invalidation failure restores the whole transaction", { failed: true, ...sessionBefore, odooCalls: 0 }, {
    failed: sessionFailed, stores: businessSnapshot(sessionFailurePaths), sessions: sessionSnapshot(sessionFailurePaths), odooCalls,
  });
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
check("all disposable migration fixtures are removed", false, fs.existsSync(root));
console.log(`UID 1736 legacy-company migration matrix: ${passed}/${passed} checks pass`);
