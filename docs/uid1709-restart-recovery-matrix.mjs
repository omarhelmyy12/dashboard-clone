// UID 1709 restart recovery. All files and Odoo records live in one disposable temp fixture.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PASSWORD = "UID-1709-restart-disposable!";
const PERIOD = "2026-09";
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer(); server.once("error", reject);
  server.listen(0, "127.0.0.1", () => { const port = server.address().port; server.close(() => resolve(port)); });
});
const passwordHash = (value) => { const salt = crypto.randomBytes(16).toString("hex"); return `${salt}:${crypto.scryptSync(value, salt, 64).toString("hex")}`; };
let passed = 0;
const check = (label, expected, actual) => { assert.deepEqual(actual, expected, label); passed += 1; console.log(`PASS ${label}: ${JSON.stringify(actual)}`); };

async function fixture(failurePoint) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "uid1709-restart-"));
  const data = path.join(root, "data"); const sessions = path.join(root, "sessions");
  fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(sessions, { recursive: true });
  fs.writeFileSync(path.join(data, "accounts.json"), JSON.stringify([{
    id: 1, name: "Restart Admin", email: "restart@uid1709.test", role: "Administrator", roleKey: "admin",
    status: "active", passwordHash: passwordHash(PASSWORD), allowedPages: null,
  }], null, 2));
  fs.writeFileSync(path.join(data, "service-templates.json"), JSON.stringify([{
    name: "Restart Template", archived: false, recurring: true,
    stages: { Collection: [{ name: "One", requires: "document" }, { name: "Two", requires: "message" }], Filing: [{ name: "Three", requires: "either" }] },
    stagePhases: { collection: "collection", filing: "internal" },
  }], null, 2));
  const engagementPath = path.join(data, "engagements.json");
  fs.writeFileSync(engagementPath, JSON.stringify([{
    id: 4, clientName: "Restart Client", clientId: 400, service: "Restart Template", managerId: 77,
    type: "retainer", cadence: "monthly", termStart: "2026-07", durationMonths: 3,
    durationConfirmed: true, ongoing: false, closingOffsetDays: 7, projectId: null,
    generatedPeriods: ["2026-07", "2026-08"], status: "paused", lastRun: "2026-08-01",
  }], null, 2));

  const projects = []; const milestones = []; const tasks = [];
  const attempts = []; let nextTask = 3000; let injected = false; let displacedEngagementPath = null;
  const fail = (point) => !injected && failurePoint === point && (injected = true);
  const odoo = http.createServer(async (req, res) => {
    let raw = ""; for await (const chunk of req) raw += chunk;
    const rpc = JSON.parse(raw || "{}"); const [, , , model, method, args = []] = rpc.params?.args || [];
    const respond = (result, error = null) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, ...(error ? { error: { code: 1, message: error } } : { result }) })); };
    if (rpc.params?.service === "common") { respond(1); return; }
    attempts.push(`${model}.${method}`);
    if (model === "project.project" && method === "create") {
      const row = { id: 900 + projects.length, ...args[0] }; projects.push(row);
      if (failurePoint === "engagement-store" && !injected) {
        injected = true; displacedEngagementPath = `${engagementPath}.original`;
        fs.renameSync(engagementPath, displacedEngagementPath); fs.mkdirSync(engagementPath);
      }
      respond(row.id); return;
    }
    if (model === "project.project" && method === "unlink") { const ids = args[0] || []; for (let i = projects.length - 1; i >= 0; i--) if (ids.includes(projects[i].id)) projects.splice(i, 1); respond(true); return; }
    if (model === "project.milestone" && method === "search_read") {
      const domain = args[0] || []; const projectId = domain.find((row) => row[0] === "project_id")?.[2]; const name = domain.find((row) => row[0] === "name")?.[2];
      respond(milestones.filter((row) => row.project_id[0] === projectId && row.name === name)); return;
    }
    if (model === "project.milestone" && method === "create") {
      if (fail("after-project")) { respond(null, "injected after project creation"); return; }
      const row = { id: 1900, ...args[0], project_id: [args[0].project_id, "Restart Project"] }; milestones.push(row); respond(row.id); return;
    }
    if (model === "project.task" && method === "search_read") {
      const ids = (args[0] || []).find((row) => row[0] === "milestone_id")?.[2] || [];
      respond(tasks.filter((row) => ids.includes(row.milestone_id[0]))); return;
    }
    if (model === "project.task.type" && method === "search_read") {
      const name = (args[0] || []).find((row) => row[0] === "name")?.[2]; respond([{ id: name === "Collection" ? 501 : 502, name }]); return;
    }
    if (model === "project.task" && method === "create") {
      if (failurePoint === "after-milestone" && tasks.length === 0 && !injected) { injected = true; respond(null, "injected after milestone creation"); return; }
      if (failurePoint === "partial-task" && tasks.length === 1 && !injected) { injected = true; respond(null, "injected after partial task creation"); return; }
      const values = args[0]; const stageName = values.stage_id === 501 ? "Collection" : "Filing";
      const row = { id: nextTask++, ...values, stage_id: [values.stage_id, stageName], milestone_id: [values.milestone_id, "Sep fixture"], project_id: [values.project_id, "Restart Project"] };
      tasks.push(row); respond(row.id); return;
    }
    respond(null, `unhandled ${model}.${method}`);
  });
  await new Promise((resolve, reject) => { odoo.once("error", reject); odoo.listen(0, "127.0.0.1", resolve); });

  let child = null; let cookie = ""; let log = "";
  const start = async () => {
    const port = await freePort(); cookie = ""; log = "";
    child = spawn(process.execPath, ["server/index.js"], { cwd: APP, env: {
      ...process.env, DATA_DIR: data, SESSION_DIR: sessions, API_PORT: String(port), PORT: String(port), NODE_ENV: "test",
      ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${odoo.address().port}`), ODOO_DB: "kozmandb", ODOO_USERNAME: "fixture", ODOO_PASSWORD: "fixture",
      AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "true",
      SESSION_SECRET: "uid1709-restart-secret", AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "common",
      AZURE_CLIENT_SECRET: "uid1709", AZURE_REDIRECT_URI: `http://127.0.0.1:${port}/auth/callback`,
    }, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", (chunk) => { log += chunk; }); child.stderr.on("data", (chunk) => { log += chunk; });
    for (let i = 0; i < 120 && !/running on http/i.test(log); i++) await wait(50);
    if (!/running on http/i.test(log)) throw new Error(`server failed to boot\n${log}`);
    const call = async (method, route, body) => {
      const response = await fetch(`http://127.0.0.1:${port}${route}`, { method, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
      const setCookie = response.headers.get("set-cookie"); if (setCookie) cookie = setCookie.split(";")[0];
      return { status: response.status, body: await response.json() };
    };
    await call("POST", "/integrations/odoo/signin", { email: "restart@uid1709.test", password: PASSWORD });
    call.baseUrl = `http://127.0.0.1:${port}`;
    return call;
  };
  const stop = async () => { if (!child) return; child.kill(); await Promise.race([once(child, "exit"), wait(1500)]).catch(() => {}); child = null; };
  const cleanup = async () => { await stop(); await new Promise((resolve) => odoo.close(resolve)); fs.rmSync(root, { recursive: true, force: true }); };
  const recoveryPath = path.join(data, "engagement-project-recovery.json");
  const blockedRecoveryPath = `${recoveryPath}.before-block`;
  const blockRecoveryStore = () => { fs.renameSync(recoveryPath, blockedRecoveryPath); fs.mkdirSync(recoveryPath); };
  const unblockRecoveryStore = () => { fs.rmSync(recoveryPath, { recursive: true, force: true }); fs.renameSync(blockedRecoveryPath, recoveryPath); };
  const restoreEngagementStore = () => {
    if (!displacedEngagementPath) return;
    fs.rmSync(engagementPath, { recursive: true, force: true }); fs.renameSync(displacedEngagementPath, engagementPath); displacedEngagementPath = null;
  };
  const damageRecovery = (kind) => {
    const target = path.join(data, "engagement-project-recovery.json");
    if (kind === "missing") { fs.rmSync(target, { force: true }); return; }
    if (kind === "unreadable") { fs.rmSync(target, { force: true }); fs.mkdirSync(target); return; }
    fs.writeFileSync(target, kind === "schema" ? '[{"engagementId":4}]' : kind === "truncated" ? '[{"engagementId":4' : '{malformed');
  };
  const recoveryEvidence = () => {
    const target = path.join(data, "engagement-project-recovery.json");
    if (!fs.existsSync(target)) return { kind: "missing" };
    if (fs.statSync(target).isDirectory()) return { kind: "directory" };
    return { kind: "file", bytes: fs.readFileSync(target, "utf8") };
  };
  const setActive = () => {
    const rows = JSON.parse(fs.readFileSync(engagementPath, "utf8")); rows[0].status = "active"; fs.writeFileSync(engagementPath, JSON.stringify(rows, null, 2));
  };
  const runBackfill = (baseUrl) => new Promise((resolve) => {
    const processHandle = spawn(process.execPath, [path.join(APP, "docs", "uid1709-september-backfill.mjs"), "--apply", "--confirm=UID1709-SEPTEMBER-2026-ENGAGEMENTS-4-10"], {
      cwd: APP, env: { ...process.env, BACKFILL_APP_URL: baseUrl, BACKFILL_ADMIN_EMAIL: "restart@uid1709.test", BACKFILL_ADMIN_PASSWORD: PASSWORD }, stdio: ["ignore", "pipe", "pipe"],
    });
    let output = ""; processHandle.stdout.on("data", (chunk) => { output += chunk; }); processHandle.stderr.on("data", (chunk) => { output += chunk; });
    processHandle.once("exit", (code) => resolve({ code, output }));
  });
  return { data, projects, milestones, tasks, attempts, start, stop, cleanup, restoreEngagementStore, blockRecoveryStore, unblockRecoveryStore, damageRecovery, recoveryEvidence, setActive, runBackfill, log: () => log };
}

const initialized = await fixture("none");
try {
  let call = await initialized.start();
  check("first run initializes a validated empty recovery ledger", [], JSON.parse(fs.readFileSync(path.join(initialized.data, "engagement-project-recovery.json"), "utf8")));
  check("first run records a separate initialized-state marker", { version: 1, initialized: true }, JSON.parse(fs.readFileSync(path.join(initialized.data, "engagement-project-recovery-state.json"), "utf8")));
  const firstPreview = await call("POST", "/integrations/odoo/engagements/4/materialize", { period: PERIOD, dryRun: true });
  check("healthy first-run recovery state permits dry-run without creates", { status: 200, creates: 0 }, { status: firstPreview.status, creates: initialized.projects.length });
  await initialized.stop();
  call = await initialized.start();
  const emptyPreview = await call("POST", "/integrations/odoo/engagements/4/materialize", { period: PERIOD, dryRun: true });
  check("validated empty ledger remains available after restart", { status: 200, creates: 0 }, { status: emptyPreview.status, creates: initialized.projects.length });
} finally { await initialized.cleanup(); }

for (const failurePoint of ["after-project", "after-milestone", "partial-task", "engagement-store", "checkpoint-store"]) {
  const run = await fixture(failurePoint);
  try {
    let call = await run.start();
    if (failurePoint === "checkpoint-store") run.blockRecoveryStore();
    const failed = await call("POST", "/integrations/odoo/engagements/4/materialize", { period: PERIOD, dryRun: false });
    check(`${failurePoint}: injected operation returns an error`, true, failed.status >= 500);
    await run.stop();
    if (failurePoint === "engagement-store") run.restoreEngagementStore();
    if (failurePoint === "checkpoint-store") run.unblockRecoveryStore();

    const beforeRestart = JSON.parse(fs.readFileSync(path.join(run.data, "engagements.json"), "utf8"))[0];
    check(`${failurePoint}: failed run never marks September generated`, false, beforeRestart.generatedPeriods.includes(PERIOD));
    if (failurePoint === "engagement-store") {
      const checkpoint = JSON.parse(fs.readFileSync(path.join(run.data, "engagement-project-recovery.json"), "utf8"));
      check("engagement-store: durable checkpoint retains exact project ID", [{ engagementId: 4, projectId: 900 }], checkpoint.map(({ engagementId, projectId }) => ({ engagementId, projectId })));
    } else if (failurePoint === "checkpoint-store") {
      check("checkpoint-store: exact created project is rolled back when no checkpoint can persist", { projects: 0, projectId: null }, { projects: run.projects.length, projectId: beforeRestart.projectId });
    } else {
      check(`${failurePoint}: project ID was durably stored before child creation`, 900, beforeRestart.projectId);
    }

    call = await run.start();
    const recovered = await call("POST", "/integrations/odoo/engagements/4/materialize", { period: PERIOD, dryRun: false });
    check(`${failurePoint}: clean restart completes the missing task multiset`, { status: 200, state: "complete", tasks: 3 }, { status: recovered.status, state: recovered.body.after?.state, tasks: run.tasks.length });
    check(`${failurePoint}: recovery ledger preserves created/reused provenance`, {
      project: failurePoint === "checkpoint-store" ? "created" : "recovered-created",
      milestone: ["after-milestone", "partial-task"].includes(failurePoint) ? "recovered-created" : "created",
      recoveredTasks: failurePoint === "partial-task" ? 1 : 0,
    }, {
      project: recovered.body.ledger?.project?.disposition,
      milestone: recovered.body.ledger?.milestone?.disposition,
      recoveredTasks: recovered.body.ledger?.tasks?.filter((row) => row.disposition === "recovered-created").length,
    });
    check(`${failurePoint}: retry reuses one project and one milestone`, { projects: 1, milestones: 1 }, { projects: run.projects.length, milestones: run.milestones.length });
    check(`${failurePoint}: generatedPeriods becomes truthful after successful persistence`, ["2026-07", "2026-08", "2026-09"], JSON.parse(fs.readFileSync(path.join(run.data, "engagements.json"), "utf8"))[0].generatedPeriods);
    const second = await call("POST", "/integrations/odoo/engagements/4/materialize", { period: PERIOD, dryRun: false });
    check(`${failurePoint}: repeated retry is idempotent`, { state: "complete", projects: 1, milestones: 1, tasks: 3, created: 0 }, {
      state: second.body.after?.state, projects: run.projects.length, milestones: run.milestones.length, tasks: run.tasks.length, created: second.body.createdTasks,
    });
  } finally { await run.cleanup(); }
}

for (const damage of ["missing", "malformed"]) {
  const run = await fixture("engagement-store");
  try {
    let call = await run.start();
    const failed = await call("POST", "/integrations/odoo/engagements/4/materialize", { period: PERIOD, dryRun: false });
    check(`${damage} ledger reproduction: precondition leaves project 900 checkpointed`, { status: 502, projects: [900] }, { status: failed.status, projects: run.projects.map((row) => row.id) });
    await run.stop(); run.restoreEngagementStore(); run.damageRecovery(damage);
    const damagedBefore = run.recoveryEvidence();
    const createsBefore = run.attempts.filter((row) => row.endsWith(".create")).length;
    call = await run.start();
    const refused = await call("POST", "/integrations/odoo/engagements/4/materialize", { period: PERIOD, dryRun: false });
    check(`${damage} ledger reproduction: retry fails closed with a distinct recovery code`, { status: 503, code: damage === "missing" ? "ENGAGEMENT_RECOVERY_LEDGER_MISSING" : "ENGAGEMENT_RECOVERY_LEDGER_INVALID" }, { status: refused.status, code: refused.body.code });
    check(`${damage} ledger reproduction: retry creates no project 901 or child record`, { projects: [900], newCreates: 0 }, { projects: run.projects.map((row) => row.id), newCreates: run.attempts.filter((row) => row.endsWith(".create")).length - createsBefore });
    check(`${damage} ledger reproduction: generatedPeriods and lastRun do not advance`, { generatedPeriods: ["2026-07", "2026-08"], lastRun: "2026-08-01" }, (() => { const row = JSON.parse(fs.readFileSync(path.join(run.data, "engagements.json"), "utf8"))[0]; return { generatedPeriods: row.generatedPeriods, lastRun: row.lastRun }; })());
    check(`${damage} ledger reproduction: damaged evidence is not replaced`, damagedBefore, run.recoveryEvidence());
  } finally { await run.cleanup(); }
}

for (const damage of ["truncated", "schema", "unreadable"]) {
  const run = await fixture("none");
  try {
    await run.start(); await run.stop(); run.damageRecovery(damage);
    const damagedBefore = run.recoveryEvidence();
    const call = await run.start();
    const refused = await call("POST", "/integrations/odoo/engagements/4/materialize", { period: PERIOD, dryRun: false });
    check(`${damage} recovery evidence is refused`, { status: 503, code: "ENGAGEMENT_RECOVERY_LEDGER_INVALID", creates: 0 }, { status: refused.status, code: refused.body.code, creates: run.attempts.filter((row) => row.endsWith(".create")).length });
    check(`${damage} recovery evidence remains byte/type identical`, damagedBefore, run.recoveryEvidence());
  } finally { await run.cleanup(); }
}

const scheduledAndBackfill = await fixture("none");
try {
  await scheduledAndBackfill.start(); await scheduledAndBackfill.stop();
  scheduledAndBackfill.setActive(); scheduledAndBackfill.damageRecovery("schema");
  const evidenceBefore = scheduledAndBackfill.recoveryEvidence();
  const call = await scheduledAndBackfill.start();
  await wait(5600);
  check("scheduler names the recovery-integrity refusal safely", true, /monthly-engagements\] skipped: ENGAGEMENT_RECOVERY_LEDGER_INVALID/.test(scheduledAndBackfill.log()));
  check("scheduler recovery refusal makes zero Odoo creation calls", 0, scheduledAndBackfill.attempts.filter((row) => row.endsWith(".create")).length);
  const backfill = await scheduledAndBackfill.runBackfill(call.baseUrl);
  check("backfill application fails non-zero on unavailable recovery integrity", true, backfill.code !== 0);
  check("backfill recovery refusal makes zero Odoo creation calls", 0, scheduledAndBackfill.attempts.filter((row) => row.endsWith(".create")).length);
  check("scheduler/backfill refusal does not advance engagement metadata", { generatedPeriods: ["2026-07", "2026-08"], lastRun: "2026-08-01" }, (() => { const row = JSON.parse(fs.readFileSync(path.join(scheduledAndBackfill.data, "engagements.json"), "utf8"))[0]; return { generatedPeriods: row.generatedPeriods, lastRun: row.lastRun }; })());
  check("scheduler/backfill refusal preserves damaged evidence", evidenceBefore, scheduledAndBackfill.recoveryEvidence());
  check("backfill output contains no credential material", false, backfill.output.includes(PASSWORD) || /kozman\.sid/i.test(backfill.output));
} finally { await scheduledAndBackfill.cleanup(); }

console.log(`UID 1709 restart-recovery matrix: ${passed}/${passed} checks pass`);
