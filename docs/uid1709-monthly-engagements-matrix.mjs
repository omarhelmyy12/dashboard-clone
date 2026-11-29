// UID 1709 — scheduler target + exact-template monthly reconciliation matrix.
// All Odoo traffic is trapped by an in-process loopback mock and every store is disposable.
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
import { scheduledOdooTargetDecision } from "../server/scheduled-odoo-target.mjs";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PASSWORD = "UID-1709-disposable-password!";
const TEMPLATE = {
  name: "UID 1709 Monthly", archived: false, recurring: true,
  stages: {
    Collection: [{ name: "Collect", requires: "document" }, { name: "Confirm", requires: "message" }],
    Filing: [{ name: "File", requires: "either" }],
  },
  stagePhases: { collection: "collection", filing: "internal" },
};
const EXPECTED = [
  { stage: "Collection", name: "📎 Collect" },
  { stage: "Collection", name: "💬 Confirm" },
  { stage: "Filing", name: "💬📎 File" },
];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer();
  probe.once("error", reject);
  probe.listen(0, "127.0.0.1", () => { const port = probe.address().port; probe.close(() => resolve(port)); });
});
const hash = (value) => { const salt = crypto.randomBytes(16).toString("hex"); return `${salt}:${crypto.scryptSync(value, salt, 64).toString("hex")}`; };
let passed = 0;
function check(label, expected, actual) {
  assert.deepEqual(actual, expected, label);
  passed += 1;
  console.log(`PASS ${label}: ${JSON.stringify(actual)}`);
}

function taskRows(milestoneId, startId = 1, take = EXPECTED.length) {
  return EXPECTED.slice(0, take).map((row, index) => ({
    id: startId + index, name: row.name, stage_id: [row.stage === "Collection" ? 501 : 502, row.stage],
    milestone_id: [milestoneId, "fixture"], project_id: [900, "UID fixture"],
  }));
}

async function scenario({ septemberCount, database = "kozmandb", projectId = 900, targetHost = "127.0.0.1" }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "uid1709-monthly-"));
  const data = path.join(root, "data"); const sessions = path.join(root, "sessions");
  fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(sessions, { recursive: true });
  fs.writeFileSync(path.join(data, "accounts.json"), JSON.stringify([{
    id: 1, name: "UID 1709 Admin", email: "admin@uid1709.test", role: "Administrator", roleKey: "admin",
    status: "active", passwordHash: hash(PASSWORD), allowedPages: null, clientId: null,
  }], null, 2));
  fs.writeFileSync(path.join(data, "service-templates.json"), JSON.stringify([TEMPLATE], null, 2));
  fs.writeFileSync(path.join(data, "engagements.json"), JSON.stringify([{
    id: 4, clientName: "UID 1709 Client", clientId: 400, service: TEMPLATE.name, managerId: 77,
    type: "retainer", cadence: "monthly", termStart: "2026-07", durationMonths: 3,
    durationConfirmed: true, ongoing: false, closingOffsetDays: 7, projectId,
    generatedPeriods: ["2026-07", "2026-08"], status: "active", lastRun: "2026-08-01",
  }], null, 2));

  const milestones = projectId ? [
    { id: 1001, name: "Jul 2026 — Monthly Closing", project_id: [900, "UID fixture"] },
    { id: 1002, name: "Aug 2026 — Monthly Closing", project_id: [900, "UID fixture"] },
    { id: 1003, name: "Sep 2026 — Monthly Closing", project_id: [900, "UID fixture"] },
  ] : [];
  const tasks = projectId ? [...taskRows(1001, 1), ...taskRows(1002, 10), ...taskRows(1003, 20, septemberCount)] : [];
  const writes = [];
  const odooCalls = [];
  let nextTask = 100;
  const mock = http.createServer(async (req, res) => {
    let raw = ""; for await (const chunk of req) raw += chunk;
    const rpc = JSON.parse(raw || "{}"); const [db, uid, password, model, method, args = [], kwargs = {}] = rpc.params?.args || [];
    odooCalls.push({ service: rpc.params?.service, method: rpc.params?.method, model, modelMethod: method });
    let result;
    if (rpc.params?.service === "common" && rpc.params?.method === "authenticate") result = 1;
    else if (model === "project.project" && method === "create") {
      writes.push({ model, method, id: 900, name: args[0]?.name }); result = 900;
    } else if (model === "project.milestone" && method === "search_read") {
      const domain = args[0] || []; const name = domain.find((row) => row[0] === "name")?.[2]; const wantedProject = domain.find((row) => row[0] === "project_id")?.[2];
      result = milestones.filter((row) => (!name || row.name === name) && (!wantedProject || row.project_id[0] === Number(wantedProject)));
    } else if (model === "project.milestone" && method === "create") {
      const row = { id: 1003, ...args[0], project_id: [Number(args[0].project_id), "UID fixture"] };
      milestones.push(row); writes.push({ model, method, id: row.id, name: row.name }); result = row.id;
    } else if (model === "project.task" && method === "search_read") {
      const ids = (args[0] || []).find((row) => row[0] === "milestone_id")?.[2] || [];
      result = tasks.filter((row) => ids.includes(row.milestone_id[0]));
    } else if (model === "project.task.type" && method === "search_read") {
      const name = (args[0] || []).find((row) => row[0] === "name")?.[2];
      result = name ? [{ id: name === "Collection" ? 501 : 502, name }] : [];
    } else if (model === "project.task" && method === "create") {
      const values = args[0]; const stage = values.stage_id === 501 ? "Collection" : "Filing";
      const row = { id: nextTask++, ...values, stage_id: [values.stage_id, stage], milestone_id: [values.milestone_id, "fixture"], project_id: [values.project_id, "UID fixture"] };
      tasks.push(row); writes.push({ model, method, id: row.id, name: row.name }); result = row.id;
    } else throw new Error(`Unhandled mock call ${model}.${method} ${JSON.stringify({ args, kwargs, db, uid, password: password ? "[present]" : "" })}`);
    res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result }));
  });
  let child; let log = ""; let cookie = "";
  try {
    await new Promise((resolve, reject) => { mock.once("error", reject); mock.listen(0, "127.0.0.1", resolve); });
    const apiPort = await freePort();
    child = spawn(process.execPath, ["server/index.js"], { cwd: APP, env: {
      ...process.env, DATA_DIR: data, SESSION_DIR: sessions, API_PORT: String(apiPort), NODE_ENV: "test",
      ODOO_URL: loopbackOdooUrl(`http://${targetHost}:${mock.address().port}`), ODOO_DB: database,
      ODOO_USERNAME: "fixture", ODOO_PASSWORD: "fixture", SESSION_SECRET: "uid1709-session-secret",
      AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "true",
      AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "common",
      AZURE_CLIENT_SECRET: "uid1709", AZURE_REDIRECT_URI: `http://127.0.0.1:${apiPort}/auth/callback`,
    }, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", (chunk) => { log += chunk; }); child.stderr.on("data", (chunk) => { log += chunk; });
    for (let i = 0; i < 100 && !/running on http/i.test(log); i++) await wait(50);
    if (!/running on http/i.test(log)) throw new Error(`server failed to boot\n${log}`);
    const call = async (method, route, body) => {
      const response = await fetch(`http://127.0.0.1:${apiPort}${route}`, { method, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
      const setCookie = response.headers.get("set-cookie"); if (setCookie) cookie = setCookie.split(";")[0];
      return { status: response.status, body: await response.json() };
    };
    await call("POST", "/integrations/odoo/signin", { email: "admin@uid1709.test", password: PASSWORD });
    return { root, data, milestones, tasks, writes, odooCalls, log: () => log, call, child, mock };
  } catch (error) {
    try { child?.kill(); } catch {} try { mock.close(); } catch {} fs.rmSync(root, { recursive: true, force: true });
    throw error;
  }
}

async function cleanup(run) {
  try { run.child.kill(); await Promise.race([once(run.child, "exit"), wait(1000)]); } catch {}
  try { await new Promise((resolve) => run.mock.close(resolve)); } catch {}
  fs.rmSync(run.root, { recursive: true, force: true });
}

check("production loopback target is explicitly allowed", true, scheduledOdooTargetDecision({ configured: true, baseUrl: "http://127.0.0.1:8069", database: "kozmandb" }).allowed);
check("approved public host is explicitly allowed", true, scheduledOdooTargetDecision({ configured: true, baseUrl: "http://144.21.58.183:8069", database: "kozmandb" }).allowed);
check("public-host substring in an unknown target path is blocked", false, scheduledOdooTargetDecision({ configured: true, baseUrl: "https://odoo.invalid/144.21.58.183", database: "kozmandb" }).allowed);
check("unknown host is blocked", "ODOO_TARGET_UNAPPROVED", scheduledOdooTargetDecision({ configured: true, baseUrl: "https://odoo.invalid", database: "kozmandb" }).code);
check("unknown database is blocked", "ODOO_DATABASE_UNAPPROVED", scheduledOdooTargetDecision({ configured: true, baseUrl: "http://127.0.0.1:8069", database: "other" }).code);

const zero = await scenario({ septemberCount: 0 });
try {
  const preview = await zero.call("POST", "/integrations/odoo/engagements/4/materialize", { period: "2026-09", dryRun: true });
  check("empty September batch is classified zero", "zero", preview.body.before.state);
  check("dry-run plans the exact three template tasks", 3, preview.body.before.planned.createTasks.length);
  check("dry-run performs zero writes", 0, zero.writes.length);
  while (zero.tasks.filter((row) => row.milestone_id[0] === 1003).length < 3) await wait(100);
  check("loopback scheduler creates one complete September batch", 3, zero.tasks.filter((row) => row.milestone_id[0] === 1003).length);
  for (let i = 0; i < 50 && !JSON.parse(fs.readFileSync(path.join(zero.data, "engagements.json"), "utf8"))[0].generatedPeriods.includes("2026-09"); i += 1) await wait(50);
  const stored = JSON.parse(fs.readFileSync(path.join(zero.data, "engagements.json"), "utf8"))[0];
  check("July/August ledger is extended with complete September", ["2026-07", "2026-08", "2026-09"], stored.generatedPeriods);
  const first = zero.writes.length;
  const apply1 = await zero.call("POST", "/integrations/odoo/engagements/4/materialize", { period: "2026-09", dryRun: false });
  const apply2 = await zero.call("POST", "/integrations/odoo/engagements/4/materialize", { period: "2026-09", dryRun: false });
  check("repeated apply remains complete", ["complete", "complete"], [apply1.body.after.state, apply2.body.after.state]);
  check("repeated apply creates no duplicate tasks", first, zero.writes.length);
  zero.tasks.push({ ...zero.tasks.find((row) => row.milestone_id[0] === 1003), id: 9999 });
  const duplicate = await zero.call("POST", "/integrations/odoo/engagements/4/materialize", { period: "2026-09", dryRun: true });
  check("duplicate template task is detected", "duplicate", duplicate.body.before.state);
  const beforeDuplicateApply = zero.writes.length;
  await zero.call("POST", "/integrations/odoo/engagements/4/materialize", { period: "2026-09", dryRun: false });
  check("duplicate batch is not multiplied", beforeDuplicateApply, zero.writes.length);
  zero.milestones.splice(zero.milestones.findIndex((row) => row.id === 1003), 1);
  for (let index = zero.tasks.length - 1; index >= 0; index--) if (zero.tasks[index].milestone_id[0] === 1003) zero.tasks.splice(index, 1);
  const missingMilestone = await zero.call("POST", "/integrations/odoo/engagements/4/materialize", { period: "2026-09", dryRun: true });
  check("missing milestone is reported before writing", true, missingMilestone.body.before.planned.createMilestone);
  check("missing milestone dry-run reports its complete task plan", 3, missingMilestone.body.before.planned.createTasks.length);
} finally { await cleanup(zero); }

const partial = await scenario({ septemberCount: 1 });
try {
  const preview = await partial.call("POST", "/integrations/odoo/engagements/4/materialize", { period: "2026-09", dryRun: true });
  check("partial September batch is classified partial", "partial", preview.body.before.state);
  check("partial batch plans only missing tasks", 2, preview.body.before.planned.createTasks.length);
  while (partial.tasks.filter((row) => row.milestone_id[0] === 1003).length < 3) await wait(100);
  check("partial batch is reconciled to exact size", 3, partial.tasks.filter((row) => row.milestone_id[0] === 1003).length);
  check("partial reconciliation creates only two tasks", 2, partial.writes.length);
} finally { await cleanup(partial); }

const unexpected = await scenario({ septemberCount: 3 });
try {
  unexpected.tasks.push({
    id: 8888, name: "Unrelated production task", stage_id: [501, "Collection"],
    milestone_id: [1003, "fixture"], project_id: [900, "UID fixture"],
  });
  const preview = await unexpected.call("POST", "/integrations/odoo/engagements/4/materialize", { period: "2026-09", dryRun: true });
  check("expected multiset plus one unrelated task is non-complete", "unexpected", preview.body.before.state);
  check("unexpected task is reported by exact stable ID", [8888], preview.body.before.unexpected.map((row) => row.id));
  const appliedUnexpected = await unexpected.call("POST", "/integrations/odoo/engagements/4/materialize", { period: "2026-09", dryRun: false });
  check("unexpected task is preserved rather than auto-deleted", true, unexpected.tasks.some((row) => row.id === 8888));
  check("unexpected batch remains non-complete after reconciliation", "unexpected", appliedUnexpected.body.after.state);
  const stored = JSON.parse(fs.readFileSync(path.join(unexpected.data, "engagements.json"), "utf8"))[0];
  check("unexpected batch is excluded from generatedPeriods", false, stored.generatedPeriods.includes("2026-09"));
  check("reconciliation ledger reports exact expected and unexpected records", { expected: 3, unexpected: [8888] }, {
    expected: appliedUnexpected.body.ledger.expected.length,
    unexpected: appliedUnexpected.body.ledger.unexpected.map((row) => row.id),
  });
} finally { await cleanup(unexpected); }

const unmaterialized = await scenario({ septemberCount: 0, projectId: null });
try {
  const preview = await unmaterialized.call("POST", "/integrations/odoo/engagements/4/materialize", { period: "2026-09", dryRun: true });
  check("unmaterialized engagement reports the planned project before writing", true, preview.body.before.planned.createProject);
  check("unmaterialized dry-run makes no Odoo call", 0, unmaterialized.odooCalls.length);
  const applied = await unmaterialized.call("POST", "/integrations/odoo/engagements/4/materialize", { period: "2026-09", dryRun: false });
  check("apply ledger identifies exact created project and milestone", { project: { id: 900, disposition: "created" }, milestone: { id: 1003, name: "Sep 2026 — Monthly Closing", disposition: "created" } }, { project: applied.body.ledger.project, milestone: applied.body.ledger.milestone });
  check("apply ledger identifies every created task ID and name", [
    { id: 100, name: "📎 Collect", disposition: "created" },
    { id: 101, name: "💬 Confirm", disposition: "created" },
    { id: 102, name: "💬📎 File", disposition: "created" },
  ], applied.body.ledger.tasks.map(({ id, name, disposition }) => ({ id, name, disposition })));
  check("new external project ID is persisted before successful response", 900, JSON.parse(fs.readFileSync(path.join(unmaterialized.data, "engagements.json"), "utf8"))[0].projectId);
} finally { await cleanup(unmaterialized); }

const blocked = await scenario({ septemberCount: 0, database: "unknown" });
try {
  await wait(5500);
  check("unknown database prevents every scheduled Odoo call", 0, blocked.odooCalls.length);
  check("blocked scheduler logs an explicit safe reason", true, /monthly engagements skipped: .*ODOO_DATABASE_UNAPPROVED/.test(blocked.log()));
} finally { await cleanup(blocked); }

const unknownTarget = await scenario({ septemberCount: 0, targetHost: "127.0.0.2" });
try {
  await wait(5500);
  check("unknown target prevents every scheduled Odoo call", 0, unknownTarget.odooCalls.length);
  check("unknown target skip is logged explicitly", true, /monthly engagements skipped: .*ODOO_TARGET_UNAPPROVED/.test(unknownTarget.log()));
} finally { await cleanup(unknownTarget); }

console.log(`UID 1709 monthly-engagement matrix: ${passed}/${passed} checks pass`);
