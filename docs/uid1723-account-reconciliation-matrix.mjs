// UID 1723 — idempotent company+email account reconciliation with synthetic identities only.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  applyAccountReconciliation, createAccountReconciliationPreview, desiredRosterAccounts, reconcileAccounts,
} from "../server/company-account-reconciliation.mjs";

let passed = 0;
const check = (label, expected, actual) => { assert.deepEqual(actual, expected, label); passed += 1; console.log(`PASS ${label}: ${JSON.stringify(actual)}`); };
const root = fs.mkdtempSync(path.join(os.tmpdir(), "uid1723-reconcile-"));
const makeDesired = () => Array.from({ length: 32 }, (_, index) => ({
  companyKey: index < 19 ? "kozman" : "benchmark", companyId: index < 19 ? 101 : 202,
  name: `Synthetic Person ${index + 1}`, email: `person${index + 1}@example.test`,
  position: index % 4 === 0 ? "Tax Manager" : "Tax Associate", department: "Synthetic",
  roleTemplateKey: index % 4 === 0 ? "staff_oversight" : "staff_basic", rosterListed: true,
}));
const desired = makeDesired();
const seeded = desired.slice(0, 16).map((row, index) => ({
  id: index + 10, name: `Old ${index}`, email: index === 0 ? `  ${row.email.toUpperCase()}\u00a0` : row.email,
  companyId: row.companyId, role: "Old title", position: "Old title", roleKey: "employee", status: "active", passwordHash: "fixture",
}));
seeded.push({ id: 1, name: "Synthetic Administrator", email: "admin@example.test", companyId: null, roleKey: "admin", status: "active", passwordHash: "fixture" });
seeded.push({ id: 99, name: "Synthetic Unlisted Invite", email: "unlisted@example.test", companyId: 101, roleKey: "employee", status: "invited",
  inviteTokenHash: crypto.createHash("sha256").update("existing-fixture-token").digest("hex"), inviteTokenAction: "dashboard-account-invitation",
  inviteIssuedAt: "2026-09-14T00:00:00.000Z", inviteExpiresAt: "2026-09-17T00:00:00.000Z", inviteUsedAt: null });
const sourceHash = crypto.createHash("sha256").update("synthetic-roster-v1").digest("hex");

const sheets = [{ name: "Kozman & Co", rows: [
  ["No.", "Name", "Email", "Position", "Status", "Department"],
  ["1", "Synthetic A", "A@EXAMPLE.TEST\u00a0", "Jr. Associate - 1/2", "Active", "Tax"],
  ["2", "", "vacancy@example.test", "Tax Associate - 3/3", "Inactive", "Tax"],
  ["3", "Synthetic B", "b@example.test", "Head of Partner Ships & Operations", "Active", "Office"],
]}];
const parsed = desiredRosterAccounts(sheets, { kozman: 101, benchmark: 202 });
check("vacancy rows create no desired account", 2, parsed.desired.length);
// Contract changed by the roster-reader round (2026-09-19): a skipped row names its sheet and its REAL sheet
// row (the vacancy is serial 2 on sheet row 3), and its reason is specific. The old {row: serial} could be
// null, which left a dropped person untraceable.
check("vacancy rows are reported without becoming identities", [{ sheet: "Kozman & Co", row: 3, reason: "not-active" }], parsed.skipped);
check("ordinary and non-breaking email whitespace is normalized", "a@example.test", parsed.desired[0].email);
check("Jr. Associate and capacity suffix normalize canonically", "Jr. Tax Associate", parsed.desired[0].position);
check("partnerships title normalizes canonically", "Head of Partnerships & Operations", parsed.desired[1].position);

const plan = reconcileAccounts(seeded, desired);
check("synthetic production-shaped reconciliation has the required census", { desired: 32, matched: 16, missing: 16 },
  { desired: plan.desiredCount, matched: plan.matchedCount, missing: plan.missingCount });
check("Administrator and unlisted invitation are preserved/reportable", [1, 99], plan.unlisted.map((row) => row.id).sort((a, b) => a - b));
const representationOnly = reconcileAccounts([{
  id: 501, name: desired[0].name, email: `  ${desired[0].email.toUpperCase()}\u00a0`, companyId: desired[0].companyId,
  position: desired[0].position, role: desired[0].position, roleKey: "manager", roleTemplateKey: desired[0].roleTemplateKey,
  rosterListed: true,
}], [desired[0]]);
check("representation-only identity normalization is not a persistent change", { changed: 0, unchanged: 1 },
  { changed: representationOnly.changedCount, unchanged: representationOnly.unchangedCount });

const writeFixture = (dir) => {
  fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(path.join(dir, "sessions"), { recursive: true });
  fs.writeFileSync(path.join(dir, "accounts.json"), `${JSON.stringify(seeded, null, 2)}\n`);
  fs.writeFileSync(path.join(dir, "roles.json"), "[]\n"); fs.writeFileSync(path.join(dir, "audit-log.json"), "[]\n");
  for (const row of seeded.slice(0, 3)) fs.writeFileSync(path.join(dir, "sessions", `s-${row.id}.json`), JSON.stringify({ accountId: row.id }));
  return { accountsPath: path.join(dir, "accounts.json"), rolesPath: path.join(dir, "roles.json"), auditPath: path.join(dir, "audit-log.json"), sessionDir: path.join(dir, "sessions") };
};

try {
  const paths = writeFixture(path.join(root, "success"));
  let callerActorRejected = false;
  try { createAccountReconciliationPreview({ ...paths, desired, sourceHash, actorId: 1 }); } catch { callerActorRejected = true; }
  check("caller-supplied actorId cannot establish preview authority", true, callerActorRejected);
  let missingAuthenticatedIdentityRejected = false;
  try { createAccountReconciliationPreview({ ...paths, desired, sourceHash }); } catch { missingAuthenticatedIdentityRejected = true; }
  check("preview requires an authenticated stable account ID", true, missingAuthenticatedIdentityRejected);
  const preview = createAccountReconciliationPreview({ ...paths, desired, sourceHash, authenticatedAccountId: 1, nowMs: () => Date.parse("2026-09-14T00:00:00.000Z") });
  const result = applyAccountReconciliation({ ...paths, desired, sourceHash, previewToken: preview.previewToken,
    authenticatedAccountId: 1, now: () => "2026-09-14T00:00:01.000Z", nowMs: () => Date.parse("2026-09-14T00:00:01.000Z") });
  check("first apply creates exactly the missing accounts", 16, result.created.length);
  const after = JSON.parse(fs.readFileSync(paths.accountsPath, "utf8"));
  check("apply preserves all prior stable IDs", true, seeded.every((before) => after.some((row) => row.id === before.id)));
  check("missing accounts store only hashed, expiring invitation credentials", true,
    result.created.every(({ id }) => { const row = after.find((item) => item.id === id); return row.status === "invited" && row.passwordHash === null
      && !("inviteToken" in row) && /^[a-f0-9]{64}$/.test(row.inviteTokenHash) && row.inviteTokenAction === "dashboard-account-invitation"
      && Date.parse(row.inviteExpiresAt) > Date.parse(row.inviteIssuedAt) && row.inviteUsedAt === null; }));
  check("authority-changing sessions are invalidated", { invalidated: 3, remaining: 0 },
    { invalidated: result.invalidatedSessions, remaining: fs.readdirSync(paths.sessionDir).length });
  const auditText = fs.readFileSync(paths.auditPath, "utf8");
  check("audit records IDs and before/after authority without identities or tokens", true,
    /accountChanges/.test(auditText) && !/@example\.test|inviteToken|reset|https?:\/\//i.test(auditText));
  const auditEvent = JSON.parse(auditText).at(-1);
  check("audit contains only genuinely changed and created account IDs", { changed: 16, created: 16, unchanged: 0 },
    { changed: auditEvent.facts.accountChanges.length, created: auditEvent.facts.created.length,
      unchanged: auditEvent.facts.accountChanges.filter((row) => JSON.stringify(row.before) === JSON.stringify(row.after)).length });
  check("unlisted invitation state is preserved without regeneration", seeded.find((row) => row.id === 99).inviteTokenHash,
    after.find((row) => row.id === 99).inviteTokenHash);
  // THE RENAME CLOCK. Two readers bound a display-name fallback by nameChangedAt — the audit feed's
  // own-events filter and the notification tray's addressee test — and this path wrote a NAME onto an
  // existing account without moving it. An account renamed here therefore read the previous holder of
  // that name's legacy rows, and the withheld count said zero. These rows read the STORE, not the plan:
  // the stamp happens at apply rather than in the plan (a timestamp inside a hashed plan would not
  // survive its own preview/apply comparison), so the plan cannot witness it.
  check("every reconciled rename stamps the rename clock", [],
    result.changedIds.filter((id) => !after.find((row) => row.id === id)?.nameChangedAt));
  check("the stamp is the apply's own clock, not a copied field", "2026-09-14T00:00:01.000Z",
    after.find((row) => row.id === 10).nameChangedAt);
  check("a created account starts its own clock", [],
    result.created.filter(({ id }) => !after.find((row) => row.id === id)?.nameChangedAt).map(({ id }) => id));
  check("accounts the roster never touched are given no clock", [undefined, undefined],
    [after.find((row) => row.id === 1)?.nameChangedAt, after.find((row) => row.id === 99)?.nameChangedAt]);
  let replayRefused = false;
  try { applyAccountReconciliation({ ...paths, desired, sourceHash, previewToken: preview.previewToken, authenticatedAccountId: 1 }); } catch { replayRefused = true; }
  check("consumed preview token cannot be replayed", true, replayRefused);
  const firstBytes = [paths.accountsPath, paths.rolesPath, paths.auditPath].map((file) => fs.readFileSync(file));
  const firstSessionNames = fs.readdirSync(paths.sessionDir);
  const secondPreview = createAccountReconciliationPreview({ ...paths, desired, sourceHash, authenticatedAccountId: 1 });
  const replay = applyAccountReconciliation({ ...paths, desired, sourceHash, previewToken: secondPreview.previewToken,
    authenticatedAccountId: 1, now: () => "2026-09-14T00:01:00.000Z" });
  const secondBytes = [paths.accountsPath, paths.rolesPath, paths.auditPath].map((file) => fs.readFileSync(file));
  check("second apply creates zero duplicates", { matched: 32, missing: 0, created: 0 }, { matched: replay.matchedCount, missing: replay.missingCount, created: replay.created.length });
  check("second apply reports every exact match unchanged", { changed: 0, unchanged: 32, invalidated: 0 },
    { changed: replay.changedIds.length, unchanged: replay.unchangedIds.length, invalidated: replay.invalidatedSessions });
  check("second identical apply is byte-identical across business, role and audit stores", true,
    firstBytes.every((buf, i) => sha256(buf) === sha256(secondBytes[i])));
  check("second identical apply leaves session state byte-identical", firstSessionNames, fs.readdirSync(paths.sessionDir));
  // THE CONTROL FOR THOSE ROWS. Stamping every changed row would pass all four above and quietly decay
  // the bound to "nothing written before this account's last edit of any kind" — which would hide the
  // account's own history after a title change. So: apply a change that is not a rename, and require the
  // clock to stay where the rename left it.
  {
    const clockPaths = writeFixture(path.join(root, "rename-clock-control"));
    const firstPreview = createAccountReconciliationPreview({ ...clockPaths, desired, sourceHash, authenticatedAccountId: 1 });
    applyAccountReconciliation({ ...clockPaths, desired, sourceHash, previewToken: firstPreview.previewToken,
      authenticatedAccountId: 1, now: () => "2026-09-14T00:00:01.000Z" });
    const readRow = (id) => JSON.parse(fs.readFileSync(clockPaths.accountsPath, "utf8")).find((row) => row.id === id);
    const stampedAt = readRow(10).nameChangedAt;
    const titleOnly = desired.map((row, index) => (index === 0 ? { ...row, position: "Tax Director" } : row));
    const secondPreviewToken = createAccountReconciliationPreview({ ...clockPaths, desired: titleOnly, sourceHash, authenticatedAccountId: 1 }).previewToken;
    const titleResult = applyAccountReconciliation({ ...clockPaths, desired: titleOnly, sourceHash, previewToken: secondPreviewToken,
      authenticatedAccountId: 1, now: () => "2026-09-14T02:00:00.000Z" });
    check("the control's second apply changes something that is not a name",
      { changed: [10], position: "Tax Director", name: desired[0].name },
      { changed: titleResult.changedIds, position: readRow(10).position, name: readRow(10).name });
    check("a change that is not a rename leaves the clock alone", stampedAt, readRow(10).nameChangedAt);
  }
  const ambiguousWorkbookEmail = reconcileAccounts([], [desired[0], { ...desired[0], companyKey: "benchmark", companyId: 202 }]);
  check("one workbook email targeting multiple companies fails closed", { missing: 0, conflicts: 1 },
    { missing: ambiguousWorkbookEmail.missingCount, conflicts: ambiguousWorkbookEmail.conflictCount });
  check("display name is never an identity fallback", 2,
    reconcileAccounts([], [desired[0], { ...desired[0], email: "separate@example.test", companyKey: "benchmark", companyId: 202 }]).missingCount);

  for (const failedTarget of ["accounts.json", "audit-log.json"]) {
    const failurePaths = writeFixture(path.join(root, `failure-${failedTarget}`));
    const before = Object.fromEntries([failurePaths.accountsPath, failurePaths.rolesPath, failurePaths.auditPath].map((file) => [file, fs.readFileSync(file)]));
    const fsApi = Object.create(fs);
    fsApi.renameSync = (from, to) => { if (path.basename(to) === failedTarget) throw new Error(`synthetic ${failedTarget} failure`); return fs.renameSync(from, to); };
    const failurePreview = createAccountReconciliationPreview({ ...failurePaths, desired, sourceHash, authenticatedAccountId: 1 });
    let failed = false;
    try { applyAccountReconciliation({ ...failurePaths, desired, sourceHash, previewToken: failurePreview.previewToken, authenticatedAccountId: 1, fsApi }); } catch { failed = true; }
    check(`${failedTarget} fault fails the apply`, true, failed);
    check(`${failedTarget} fault restores all business/audit stores byte-identical`, true,
      Object.entries(before).every(([file, bytes]) => fs.readFileSync(file).equals(bytes)));
    check(`${failedTarget} fault leaves no staging files`, [], fs.readdirSync(path.dirname(failurePaths.accountsPath)).filter((name) => name.endsWith(".tmp")));
  }

  const driftPaths = writeFixture(path.join(root, "preview-drift"));
  const driftPreview = createAccountReconciliationPreview({ ...driftPaths, desired, sourceHash, authenticatedAccountId: 1 });
  const accountBytes = fs.readFileSync(driftPaths.accountsPath); const roleBytes = fs.readFileSync(driftPaths.rolesPath); const auditBytes = fs.readFileSync(driftPaths.auditPath);
  fs.appendFileSync(driftPaths.accountsPath, " ");
  let accountDrift = false; try { applyAccountReconciliation({ ...driftPaths, desired, sourceHash, previewToken: driftPreview.previewToken, authenticatedAccountId: 1 }); } catch { accountDrift = true; }
  check("account-store drift after preview is refused", true, accountDrift);
  fs.writeFileSync(driftPaths.accountsPath, accountBytes); fs.appendFileSync(driftPaths.rolesPath, " ");
  let roleDrift = false; try { applyAccountReconciliation({ ...driftPaths, desired, sourceHash, previewToken: driftPreview.previewToken, authenticatedAccountId: 1 }); } catch { roleDrift = true; }
  check("role-store drift after preview is refused", true, roleDrift);
  fs.writeFileSync(driftPaths.rolesPath, roleBytes);
  let sourceDrift = false; try { applyAccountReconciliation({ ...driftPaths, desired, sourceHash: crypto.createHash("sha256").update("changed").digest("hex"), previewToken: driftPreview.previewToken, authenticatedAccountId: 1 }); } catch { sourceDrift = true; }
  check("source-workbook drift after preview is refused", true, sourceDrift);
  let actorMismatch = false; try { applyAccountReconciliation({ ...driftPaths, desired, sourceHash, previewToken: driftPreview.previewToken, authenticatedAccountId: 2 }); } catch { actorMismatch = true; }
  check("preview is bound to the exact operator", true, actorMismatch);
  let planMismatch = false; try { applyAccountReconciliation({ ...driftPaths, desired: desired.slice(0, 31), sourceHash, previewToken: driftPreview.previewToken, authenticatedAccountId: 1 }); } catch { planMismatch = true; }
  check("operation-plan mismatch is refused", true, planMismatch);
  const skippedPreview = createAccountReconciliationPreview({ ...driftPaths, desired, skipped: [{ row: 40, reason: "inactive-or-unnamed" }], sourceHash, authenticatedAccountId: 1 });
  let skippedMismatch = false; try { applyAccountReconciliation({ ...driftPaths, desired, skipped: [{ row: 41, reason: "inactive-or-unnamed" }], sourceHash,
    previewToken: skippedPreview.previewToken, authenticatedAccountId: 1 }); } catch { skippedMismatch = true; }
  check("skipped-row plan mismatch is refused", true, skippedMismatch);
  check("all preview mismatches occur before business or audit writes", true,
    fs.readFileSync(driftPaths.accountsPath).equals(accountBytes) && fs.readFileSync(driftPaths.rolesPath).equals(roleBytes) && fs.readFileSync(driftPaths.auditPath).equals(auditBytes));

  const expiryPaths = writeFixture(path.join(root, "preview-expiry"));
  const expiryPreview = createAccountReconciliationPreview({ ...expiryPaths, desired, sourceHash, authenticatedAccountId: 1,
    nowMs: () => Date.parse("2026-09-14T00:00:00.000Z") });
  let expired = false; try { applyAccountReconciliation({ ...expiryPaths, desired, sourceHash, previewToken: expiryPreview.previewToken,
    authenticatedAccountId: 1, nowMs: () => Date.parse("2026-09-14T00:06:00.000Z") }); } catch { expired = true; }
  check("expired preview is refused", true, expired);
  let missingPreview = false; try { applyAccountReconciliation({ ...expiryPaths, desired, sourceHash, authenticatedAccountId: 1 }); } catch { missingPreview = true; }
  check("apply without a preview token is refused", true, missingPreview);
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
check("temporary reconciliation stores are removed", false, fs.existsSync(root));
console.log(`UID 1723 account-reconciliation matrix: ${passed}/${passed} checks pass`);

function sha256(value) { return crypto.createHash("sha256").update(value).digest("hex"); }
