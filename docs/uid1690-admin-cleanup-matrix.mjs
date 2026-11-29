// UID 1690 — Administrator-only cleanup for controlled test artifacts.
// Every row boots a real server against a fresh temporary DATA_DIR; production is never contacted.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "uid1690-cleanup-"));
const DATA_DIR = path.join(root, "data");
const SESSION_DIR = path.join(root, "sessions");
const PORT = 5871;
const BASE = `http://127.0.0.1:${PORT}`;
const ADMIN_PASSWORD = "uid1690-cleanup-admin-not-production";
const MANAGER_PASSWORD = "uid1690-cleanup-manager-not-production";
const hash = (password) => { const salt = crypto.randomBytes(16).toString("hex"); return `${salt}:${crypto.scryptSync(password, salt, 64).toString("hex")}`; };
const account = (id, name, email, roleKey, password) => ({ id, name, email, role: roleKey === "admin" ? "Administrator" : "Manager", roleKey, allowedPages: null, clientId: null, inviteToken: null, status: "active", createdAt: new Date().toISOString(), invitedBy: "uid1690-cleanup", passwordHash: hash(password) });
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(SESSION_DIR, { recursive: true });
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([account(1, "Cleanup Administrator", "uid1690-admin@example.test", "admin", ADMIN_PASSWORD), account(2, "Cleanup Manager", "uid1690-manager@example.test", "manager", MANAGER_PASSWORD), account(3, "Other Administrator", "uid1690-other-admin@example.test", "admin", ADMIN_PASSWORD)], null, 2));
fs.writeFileSync(path.join(DATA_DIR, "engagements.json"), JSON.stringify([
  { id: 11, leadId: 92, clientName: "UID1690 synthetic orphan", clientId: null, projectId: null, status: "pending", managerId: 2 },
  { id: 12, leadId: 93, clientName: "Unrelated engagement", clientId: 900, projectId: 901, status: "active", managerId: 2 },
  { id: 13, leadId: 94, clientName: "Unrelated orphan engagement", clientId: null, projectId: null, status: "pending", managerId: 2 }
], null, 2));
fs.writeFileSync(path.join(DATA_DIR, "notifications.json"), JSON.stringify([
  { id: 2, type: "manager_assigned", message: "UID1690 synthetic orphan", taskId: null, projectId: null, audience: "managers", targetUser: null, createdAt: new Date().toISOString(), read: false },
  { id: 3, type: "manager_assigned", message: "UID1690 synthetic orphan", taskId: null, projectId: null, audience: "managers", targetUser: null, createdAt: new Date().toISOString(), read: false },
  { id: 4, type: "engagement_pending", message: "UID1690 synthetic orphan", taskId: null, projectId: null, audience: "managers", targetUser: null, createdAt: new Date().toISOString(), read: false },
  { id: 5, type: "unrelated", message: "Unrelated notification", taskId: null, projectId: null, audience: "managers", targetUser: null, createdAt: new Date().toISOString(), read: true }
], null, 2));

let child; let logs = ""; let passed = 0;
const check = (condition, message) => { assert.equal(condition, true, message); passed += 1; console.log(`PASS ${message}`); };
const call = async (cookie, method, url, body) => { const r = await fetch(`${BASE}${url}`, { method, headers: { Cookie: cookie, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
const login = async (email, password) => { const r = await fetch(`${BASE}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) }); return (r.headers.get("set-cookie") || "").split(";")[0]; };
try {
  child = spawn(process.execPath, ["server/index.js"], { cwd: APP, env: { ...process.env, DATA_DIR, SESSION_DIR, API_PORT: String(PORT), PORT: String(PORT), TEST_CLEANUP_PREVIEW_TTL_MS: "1000", NODE_ENV: "development", ODOO_URL: loopbackOdooUrl("http://127.0.0.1:1"), ODOO_DB: "none", ODOO_USERNAME: "none", ODOO_PASSWORD: "none", AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222", AZURE_CLIENT_SECRET: "uid1690-cleanup", AZURE_REDIRECT_URI: `http://127.0.0.1:${PORT}/auth/callback` }, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", (x) => { logs += x; }); child.stderr.on("data", (x) => { logs += x; });
  let listening = false;
  for (let i = 0; i < 240; i += 1) { try { const r = await fetch(`${BASE}/health`); if (r.status === 200) { listening = true; break; } } catch {} await new Promise((r) => setTimeout(r, 100)); }
  if (!listening) throw new Error(`server did not boot\n${logs || "<no child output>"}`);
  const admin = await login("uid1690-admin@example.test", ADMIN_PASSWORD); const manager = await login("uid1690-manager@example.test", MANAGER_PASSWORD); const otherAdmin = await login("uid1690-other-admin@example.test", ADMIN_PASSWORD);
  check((await call(manager, "GET", "/integrations/odoo/admin/test-artifacts?engagementId=11&notificationIds=2,3,4")).status === 403, "non-Administrator cannot list cleanup artifacts");
  check((await call(manager, "DELETE", "/integrations/odoo/admin/test-artifacts", { engagementId: 11, notificationIds: [2, 3, 4], dryRun: false, confirm: true })).status === 403, "non-Administrator cannot delete cleanup artifacts");
  check((await call(admin, "GET", "/integrations/odoo/admin/test-artifacts?engagementId=*&notificationIds=2,3,4")).status === 400, "wildcard engagement cleanup is refused");
  check((await call(admin, "DELETE", "/integrations/odoo/admin/test-artifacts", { engagementId: 11, notificationIds: ["*"], dryRun: false, confirm: true })).status === 400, "wildcard notification cleanup is refused");
  const before = fs.readFileSync(path.join(DATA_DIR, "engagements.json"), "utf8") + fs.readFileSync(path.join(DATA_DIR, "notifications.json"), "utf8");
  const noPreview = await call(admin, "DELETE", "/integrations/odoo/admin/test-artifacts", { engagementId: 11, notificationIds: [2, 3, 4], dryRun: false, confirm: true });
  check(noPreview.status === 400, "confirmation without a preceding preview is refused");
  const preview = await call(admin, "GET", "/integrations/odoo/admin/test-artifacts?engagementId=11&notificationIds=2,3,4");
  check(preview.status === 200 && preview.body.dryRun === true && preview.body.exactMatchCount === 4, "dry-run lists exactly the requested artifacts");
  const token = preview.body.previewToken;
  check(before === fs.readFileSync(path.join(DATA_DIR, "engagements.json"), "utf8") + fs.readFileSync(path.join(DATA_DIR, "notifications.json"), "utf8"), "dry-run does not mutate stores");
  check((await call(admin, "DELETE", "/integrations/odoo/admin/test-artifacts", { engagementId: 12, notificationIds: [2, 3, 4], previewToken: token, dryRun: false, confirm: true })).status === 409, "confirmation with mismatched engagement ID is refused");
  check((await call(otherAdmin, "DELETE", "/integrations/odoo/admin/test-artifacts", { engagementId: 11, notificationIds: [2, 3, 4], previewToken: token, dryRun: false, confirm: true })).status === 409, "confirmation by another Administrator is refused");
  check((await call(admin, "POST", "/integrations/odoo/notifications/read", { ids: [2] })).status === 200, "control state mutation changes a previewed artifact");
  check((await call(admin, "DELETE", "/integrations/odoo/admin/test-artifacts", { engagementId: 11, notificationIds: [2, 3, 4], previewToken: token, dryRun: false, confirm: true })).status === 409, "confirmation after artifact state change is refused");
  const expiredPreview = await call(admin, "GET", "/integrations/odoo/admin/test-artifacts?engagementId=11&notificationIds=2,3,4");
  await new Promise((r) => setTimeout(r, 1100));
  check((await call(admin, "DELETE", "/integrations/odoo/admin/test-artifacts", { engagementId: 11, notificationIds: [2, 3, 4], previewToken: expiredPreview.body.previewToken, dryRun: false, confirm: true })).status === 409, "expired preview token is refused");
  const finalPreview = await call(admin, "GET", "/integrations/odoo/admin/test-artifacts?engagementId=11&notificationIds=2,3,4");
  const deleted = await call(admin, "DELETE", "/integrations/odoo/admin/test-artifacts", { engagementId: 11, notificationIds: [2, 3, 4], previewToken: finalPreview.body.previewToken, dryRun: false, confirm: true });
  check(deleted.status === 200 && deleted.body.ok === true, "Administrator exact cleanup succeeds");
  check((await call(admin, "DELETE", "/integrations/odoo/admin/test-artifacts", { engagementId: 11, notificationIds: [2, 3, 4], previewToken: finalPreview.body.previewToken, dryRun: false, confirm: true })).status === 409, "preview token replay is refused");
  const after = await call(admin, "GET", "/integrations/odoo/admin/test-artifacts?engagementId=11&notificationIds=2,3,4");
  check(after.status === 200 && after.body.exactMatchCount === 0, "deleted engagement and notifications are absent");
  const unrelated = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "engagements.json"), "utf8")); const notes = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "notifications.json"), "utf8"));
  check(unrelated.some((e) => e.id === 12), "unrelated engagement survives exact cleanup"); check(notes.some((n) => n.id === 5), "unrelated notification survives exact cleanup");
  const unrelatedEngagementPreview = await call(admin, "GET", "/integrations/odoo/admin/test-artifacts?engagementId=12&notificationIds=5");
  const unrelatedEngagementAttempt = await call(admin, "DELETE", "/integrations/odoo/admin/test-artifacts", { engagementId: 12, notificationIds: [5], previewToken: unrelatedEngagementPreview.body.previewToken, dryRun: false, confirm: true });
  check(unrelatedEngagementAttempt.status === 409, "live unrelated engagement is refused");
  const unrelatedNotificationPreview = await call(admin, "GET", "/integrations/odoo/admin/test-artifacts?engagementId=13&notificationIds=5");
  const unrelatedNotificationAttempt = await call(admin, "DELETE", "/integrations/odoo/admin/test-artifacts", { engagementId: 13, notificationIds: [5], previewToken: unrelatedNotificationPreview.body.previewToken, dryRun: false, confirm: true });
  check(unrelatedNotificationAttempt.status === 409, "unmarked unrelated notification is refused");
  const audit = await call(admin, "GET", "/integrations/odoo/audit-log?limit=20"); const cleanupEvents = audit.body.events.filter((e) => e.category === "test-cleanup");
  check(cleanupEvents.length === 4, "every deletion writes one audit event"); check(cleanupEvents.every((e) => e.actor === "Cleanup Administrator"), "audit events identify the authenticated Administrator");
  console.log(`UID 1690 Administrator cleanup matrix: ${passed}/21 checks pass`);
} finally { if (child && !child.killed) child.kill("SIGTERM"); fs.rmSync(root, { recursive: true, force: true }); }
