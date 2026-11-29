// UID 1717 — automatic monthly materialization is opt-in; manual backfill remains available.
// Every server and Odoo endpoint in this matrix is a disposable loopback fixture.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { automaticMonthlyEngagementsRawDecision } from "../server/automatic-monthly-engagements.mjs";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PASSWORD = "UID-1717-disposable-password!";
const PERIOD = "2026-09";
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const freePort = () => new Promise((resolve, reject) => { const server = net.createServer(); server.once("error", reject); server.listen(0, "127.0.0.1", () => { const port = server.address().port; server.close(() => resolve(port)); }); });
const passwordHash = (value) => { const salt = crypto.randomBytes(16).toString("hex"); return `${salt}:${crypto.scryptSync(value, salt, 64).toString("hex")}`; };
let passed = 0;
const check = (label, expected, actual) => { assert.deepEqual(actual, expected, label); passed += 1; console.log(`PASS ${label}: ${JSON.stringify(actual)}`); };
const expectedTasks = [
  { name: "📎 Collect", stage: "Collection", stageId: 501 },
  { name: "💬 Confirm", stage: "Collection", stageId: 501 },
  { name: "💬📎 File", stage: "Filing", stageId: 502 },
];

async function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "uid1717-auto-monthly-"));
  const data = path.join(root, "data"); const sessions = path.join(root, "sessions");
  fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(sessions, { recursive: true });
  const engagementsPath = path.join(data, "engagements.json");
  const recoveryPath = path.join(data, "engagement-project-recovery.json");
  const recoveryStatePath = path.join(data, "engagement-project-recovery-state.json");
  fs.writeFileSync(path.join(data, "accounts.json"), JSON.stringify([{
    id: 1, name: "UID 1717 Admin", email: "admin@uid1717.test", role: "Administrator", roleKey: "admin",
    status: "active", passwordHash: passwordHash(PASSWORD), allowedPages: null, clientId: null,
  }], null, 2));
  fs.writeFileSync(path.join(data, "service-templates.json"), JSON.stringify([{
    name: "UID 1717 Monthly", archived: false, recurring: true,
    stages: { Collection: [{ name: "Collect", requires: "document" }, { name: "Confirm", requires: "message" }], Filing: [{ name: "File", requires: "either" }] },
    stagePhases: { collection: "collection", filing: "internal" },
  }], null, 2));
  const primaryEngagement = {
    id: 4, clientName: "UID 1717 Client", clientId: 400, service: "UID 1717 Monthly", managerId: 77,
    type: "retainer", cadence: "monthly", termStart: "2026-07", durationMonths: 3,
    durationConfirmed: true, ongoing: false, closingOffsetDays: 7, projectId: 900,
    generatedPeriods: ["2026-07", "2026-08"], status: "active", lastRun: "2026-08-01",
  };
  // The real operator tool is fixed to IDs 4-10. The six paused rows share this disposable project's
  // external batch so the confirmed CLI path can be exercised without broadening its production scope.
  const fixtureEngagements = [primaryEngagement, ...[5, 6, 7, 8, 9, 10].map((id) => ({
    ...primaryEngagement, id, clientName: `UID 1717 Client ${id}`, clientId: 400 + id,
    generatedPeriods: ["2026-07", "2026-08"], status: "paused",
  }))];
  fs.writeFileSync(engagementsPath, JSON.stringify(fixtureEngagements, null, 2));
  fs.writeFileSync(recoveryPath, "[]\n");
  fs.writeFileSync(recoveryStatePath, JSON.stringify({ version: 1, initialized: true }, null, 2));

  const milestones = ["Jul", "Aug", "Sep"].map((month, index) => ({ id: 1001 + index, name: `${month} 2026 — Monthly Closing`, project_id: [900, "UID fixture"] }));
  const tasks = [];
  for (const milestone of milestones.slice(0, 2)) for (const row of expectedTasks) tasks.push({
    id: tasks.length + 1, name: row.name, stage_id: [row.stageId, row.stage], milestone_id: [milestone.id, milestone.name], project_id: [900, "UID fixture"],
  });
  const calls = []; let nextTaskId = 100; let child = null; let log = ""; let cookie = "";
  const mock = http.createServer(async (req, res) => {
    let raw = ""; for await (const chunk of req) raw += chunk;
    const rpc = JSON.parse(raw || "{}"); const [db, uid, secret, model, method, args = []] = rpc.params?.args || [];
    calls.push({ service: rpc.params?.service, method: rpc.params?.method, model, modelMethod: method });
    let result = [];
    if (rpc.params?.service === "common" && rpc.params?.method === "authenticate") result = 1;
    else if (model === "project.project" && method === "create") { result = 900; }
    else if (model === "project.milestone" && method === "search_read") {
      const domain = args[0] || []; const wantedName = domain.find((row) => row[0] === "name" && row[1] === "=")?.[2]; const projectId = domain.find((row) => row[0] === "project_id")?.[2];
      result = milestones.filter((row) => (!wantedName || row.name === wantedName) && (!projectId || row.project_id[0] === Number(projectId)));
    } else if (model === "project.milestone" && method === "create") {
      const values = args[0]; const row = { id: 2000 + milestones.length, name: values.name, project_id: [values.project_id, "UID fixture"] }; milestones.push(row); result = row.id;
    } else if (model === "project.task" && method === "search_read") {
      const milestoneIds = (args[0] || []).find((row) => row[0] === "milestone_id")?.[2];
      result = Array.isArray(milestoneIds) ? tasks.filter((row) => milestoneIds.includes(row.milestone_id[0])) : [];
    } else if (model === "project.task.type" && method === "search_read") {
      const name = (args[0] || []).find((row) => row[0] === "name")?.[2]; result = name ? [{ id: name === "Collection" ? 501 : 502, name }] : [];
    } else if (model === "project.task" && method === "create") {
      const values = args[0]; const stage = values.stage_id === 501 ? "Collection" : "Filing";
      const row = { id: nextTaskId++, name: values.name, stage_id: [values.stage_id, stage], milestone_id: [values.milestone_id, "fixture"], project_id: [values.project_id, "UID fixture"] };
      tasks.push(row); result = row.id;
    } else if (method === "search_read") result = [];
    else if (method === "fields_get") result = {};
    else throw new Error(`Unhandled loopback fixture call ${model}.${method} (${db ? "db" : "no-db"}/${uid || 0}/${secret ? "secret" : "no-secret"})`);
    res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result }));
  });
  await new Promise((resolve, reject) => { mock.once("error", reject); mock.listen(0, "127.0.0.1", resolve); });

  const environmentFile = path.join(root, "runtime.env");
  const start = async ({ processValue, dotenvSource } = {}) => {
    const apiPort = await freePort(); log = ""; cookie = "";
    fs.rmSync(environmentFile, { force: true });
    if (dotenvSource !== null && dotenvSource !== undefined) fs.writeFileSync(environmentFile, dotenvSource);
    const environment = {
      ...process.env, DATA_DIR: data, SESSION_DIR: sessions, API_PORT: String(apiPort), NODE_ENV: "test",
      ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${mock.address().port}`), ODOO_DB: "kozmandb", ODOO_USERNAME: "fixture", ODOO_PASSWORD: "fixture",
      SESSION_SECRET: "uid1717-session-secret", AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "common",
      AZURE_CLIENT_SECRET: "uid1717", AZURE_REDIRECT_URI: `http://127.0.0.1:${apiPort}/auth/callback`, DOTENV_CONFIG_PATH: environmentFile,
    };
    delete environment.AUTO_MONTHLY_ENGAGEMENTS_ENABLED;
    if (processValue !== undefined) environment.AUTO_MONTHLY_ENGAGEMENTS_ENABLED = processValue;
    child = spawn(process.execPath, ["server/index.js"], { cwd: APP, env: environment, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", (chunk) => { log += chunk; }); child.stderr.on("data", (chunk) => { log += chunk; });
    for (let i = 0; i < 160 && !/running on http/i.test(log); i += 1) await wait(50);
    if (!/running on http/i.test(log)) throw new Error(`fixture did not boot\n${log}`);
    const request = async (method, route, body) => {
      const response = await fetch(`http://127.0.0.1:${apiPort}${route}`, { method, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
      const setCookie = response.headers.get("set-cookie"); if (setCookie) cookie = setCookie.split(";")[0];
      const text = await response.text(); return { status: response.status, body: text ? JSON.parse(text) : {} };
    };
    await request("POST", "/integrations/odoo/signin", { email: "admin@uid1717.test", password: PASSWORD });
    request.baseUrl = `http://127.0.0.1:${apiPort}`;
    return request;
  };
  const stop = async () => { if (!child) return; child.kill(); await Promise.race([once(child, "exit"), wait(1500)]).catch(() => {}); child = null; };
  const snapshot = () => ({
    engagements: fs.readFileSync(engagementsPath, "utf8"), recovery: fs.readFileSync(recoveryPath, "utf8"), recoveryState: fs.readFileSync(recoveryStatePath, "utf8"),
    milestones: JSON.stringify(milestones), tasks: JSON.stringify(tasks), creates: calls.filter((row) => row.modelMethod === "create").length,
  });
  const runBackfill = (baseUrl) => new Promise((resolve) => {
    const processHandle = spawn(process.execPath, [path.join(APP, "docs", "uid1709-september-backfill.mjs"), "--apply", "--confirm=UID1709-SEPTEMBER-2026-ENGAGEMENTS-4-10"], {
      cwd: APP, env: { ...process.env, BACKFILL_APP_URL: baseUrl, BACKFILL_ADMIN_EMAIL: "admin@uid1717.test", BACKFILL_ADMIN_PASSWORD: PASSWORD }, stdio: ["ignore", "pipe", "pipe"],
    });
    let output = ""; processHandle.stdout.on("data", (chunk) => { output += chunk; }); processHandle.stderr.on("data", (chunk) => { output += chunk; });
    processHandle.once("exit", (code) => resolve({ code, output }));
  });
  const cleanup = async () => { await stop(); await new Promise((resolve) => mock.close(resolve)); fs.rmSync(root, { recursive: true, force: true }); };
  return { start, stop, cleanup, snapshot, runBackfill, calls, tasks, milestones, log: () => log };
}

const preflightDir = fs.mkdtempSync(path.join(os.tmpdir(), "uid1717-preflight-"));
try {
  // Ticket 1800 (D1): `options` go after the file, or before it with `optionsFirst`; `extraFiles` repeats the file
  // argument. Every row that existed before passes none of them, so it runs exactly the command it ran before.
  const preflight = (dotenvSource, processValue, options = [], { optionsFirst = false, extraFiles = 0 } = {}) => {
    const file = path.join(preflightDir, `${crypto.randomUUID()}.env`);
    if (dotenvSource !== null && dotenvSource !== undefined) fs.writeFileSync(file, dotenvSource);
    const environment = { ...process.env }; delete environment.AUTO_MONTHLY_ENGAGEMENTS_ENABLED;
    if (processValue !== undefined) environment.AUTO_MONTHLY_ENGAGEMENTS_ENABLED = processValue;
    const files = [file, ...Array.from({ length: extraFiles }, () => file)];
    const argv = optionsFirst ? [...options, ...files] : [...files, ...options];
    try { return { code: 0, output: execFileSync(process.execPath, [path.join(APP, "docs", "deploy-auto-monthly-preflight.mjs"), ...argv], { encoding: "utf8", env: environment }) }; }
    catch (error) { return { code: error.status ?? 1, output: `${error.stdout || ""}${error.stderr || ""}` }; }
  };
  const rawCases = [
    ["exact file false", "AUTO_MONTHLY_ENGAGEMENTS_ENABLED=false\n", undefined, "AUTO_MONTHLY_ENGAGEMENTS_DISABLED", false, 0],
    ["exact file true", "AUTO_MONTHLY_ENGAGEMENTS_ENABLED=true\n", undefined, "AUTO_MONTHLY_ENGAGEMENTS_ENABLED", true, 1],
    ["auditor padded true", "AUTO_MONTHLY_ENGAGEMENTS_ENABLED= true\n", undefined, "AUTO_MONTHLY_ENGAGEMENTS_CONFIG_INVALID", false, 1],
    ["auditor padded false", "AUTO_MONTHLY_ENGAGEMENTS_ENABLED= false\n", undefined, "AUTO_MONTHLY_ENGAGEMENTS_CONFIG_INVALID", false, 1],
    ["false followed by true", "AUTO_MONTHLY_ENGAGEMENTS_ENABLED=false\nAUTO_MONTHLY_ENGAGEMENTS_ENABLED=true\n", undefined, "AUTO_MONTHLY_ENGAGEMENTS_CONFIG_INVALID_AMBIGUOUS", false, 1],
    ["true followed by false", "AUTO_MONTHLY_ENGAGEMENTS_ENABLED=true\nAUTO_MONTHLY_ENGAGEMENTS_ENABLED=false\n", undefined, "AUTO_MONTHLY_ENGAGEMENTS_CONFIG_INVALID_AMBIGUOUS", false, 1],
    ["duplicate identical", "AUTO_MONTHLY_ENGAGEMENTS_ENABLED=false\nAUTO_MONTHLY_ENGAGEMENTS_ENABLED=false\n", undefined, "AUTO_MONTHLY_ENGAGEMENTS_CONFIG_INVALID_AMBIGUOUS", false, 1],
    ["missing", "NODE_ENV=production\n", undefined, "AUTO_MONTHLY_ENGAGEMENTS_DISABLED_BY_DEFAULT", false, 1],
    ["empty", "AUTO_MONTHLY_ENGAGEMENTS_ENABLED=\n", undefined, "AUTO_MONTHLY_ENGAGEMENTS_CONFIG_INVALID", false, 1],
    ["quoted", "AUTO_MONTHLY_ENGAGEMENTS_ENABLED=\"true\"\n", undefined, "AUTO_MONTHLY_ENGAGEMENTS_CONFIG_INVALID", false, 1],
    ["uppercase", "AUTO_MONTHLY_ENGAGEMENTS_ENABLED=TRUE\n", undefined, "AUTO_MONTHLY_ENGAGEMENTS_CONFIG_INVALID", false, 1],
    ["numeric", "AUTO_MONTHLY_ENGAGEMENTS_ENABLED=1\n", undefined, "AUTO_MONTHLY_ENGAGEMENTS_CONFIG_INVALID", false, 1],
    ["malformed assignment", "AUTO_MONTHLY_ENGAGEMENTS_ENABLED true\n", undefined, "AUTO_MONTHLY_ENGAGEMENTS_CONFIG_INVALID", false, 1],
    ["whitespace before key", " AUTO_MONTHLY_ENGAGEMENTS_ENABLED=true\n", undefined, "AUTO_MONTHLY_ENGAGEMENTS_CONFIG_INVALID", false, 1],
    ["whitespace before equals", "AUTO_MONTHLY_ENGAGEMENTS_ENABLED =true\n", undefined, "AUTO_MONTHLY_ENGAGEMENTS_CONFIG_INVALID", false, 1],
    ["process-only false", null, "false", "AUTO_MONTHLY_ENGAGEMENTS_DISABLED", false, 0],
    ["process-only true", null, "true", "AUTO_MONTHLY_ENGAGEMENTS_ENABLED", true, 1],
    ["invalid process value", null, "TRUE", "AUTO_MONTHLY_ENGAGEMENTS_CONFIG_INVALID", false, 1],
    ["conflicting sources", "AUTO_MONTHLY_ENGAGEMENTS_ENABLED=false\n", "true", "AUTO_MONTHLY_ENGAGEMENTS_CONFIG_INVALID_SOURCE_CONFLICT", false, 1],
  ];
  // Ticket 1800 (D1): `--expect=true|false`. No option is the deployment check (the rows further down, unchanged);
  // `--expect=false` is that same check spelled out, with the same exit and the same output; `--expect=true` is the
  // check for the separate restore step and passes only on an exact enabled value from one source. These rows run
  // no server, so they come first. Exit codes are compared exactly here (0, 1 or 2), not folded to 0/1.
  for (const [label, dotenvSource, processValue, expectedCode, , preflightExit] of rawCases) {
    const plain = preflight(dotenvSource, processValue);
    const asFalse = preflight(dotenvSource, processValue, ["--expect=false"]);
    check(`${label}: preflight --expect=false exit equals the default check's`, preflightExit, asFalse.code);
    check(`${label}: preflight --expect=false prints what the default check prints`, plain.output, asFalse.output);
    const asTrue = preflight(dotenvSource, processValue, ["--expect=true"]);
    check(`${label}: preflight --expect=true exit`, expectedCode === "AUTO_MONTHLY_ENGAGEMENTS_ENABLED" ? 0 : 1, asTrue.code);
    check(`${label}: preflight --expect=true reports shared decision`, true, asTrue.output.includes(expectedCode));
  }
  for (const [label, dotenvSource, want] of [["exact file true", "AUTO_MONTHLY_ENGAGEMENTS_ENABLED=true\n", [0, 1]], ["exact file false", "AUTO_MONTHLY_ENGAGEMENTS_ENABLED=false\n", [1, 0]]]) {
    check(`${label}: an option before the file is read the same (--expect=true, --expect=false)`, want,
      [preflight(dotenvSource, undefined, ["--expect=true"], { optionsFirst: true }).code, preflight(dotenvSource, undefined, ["--expect=false"], { optionsFirst: true }).code]);
  }
  check("exact file true: preflight --expect=true prints PASS state=enabled", true,
    /^AUTO MONTHLY PREFLIGHT: PASS — AUTO_MONTHLY_ENGAGEMENTS_ENABLED; state=enabled; source=environment-file\./.test(preflight("AUTO_MONTHLY_ENGAGEMENTS_ENABLED=true\n", undefined, ["--expect=true"]).output));
  // Usage errors exit 2 and decide nothing. The file holds an exact `true`, so a parser that let a bad option
  // through as --expect=true would PASS here instead of refusing.
  for (const [label, options, extraFiles] of [
    ["upper-case value", ["--expect=TRUE"]], ["empty value", ["--expect="]], ["no value", ["--expect"]], ["separate value", ["--expect", "true"]],
    ["other value", ["--expect=yes"]], ["duplicate", ["--expect=true", "--expect=true"]], ["conflicting", ["--expect=true", "--expect=false"]],
    ["misspelled option", ["--expected=true"]], ["unknown option", ["--force"]], ["two environment files", ["--expect=true"], 1],
  ]) {
    const refused = preflight("AUTO_MONTHLY_ENGAGEMENTS_ENABLED=true\n", undefined, options, { extraFiles: extraFiles || 0 });
    check(`preflight usage error (${label}) exits 2 with the usage line and no decision`, { code: 2, usage: true, decided: false },
      { code: refused.code, usage: /usage: node docs\/deploy-auto-monthly-preflight\.mjs \[environment-file\] \[--expect=true\|false\]/.test(refused.output), decided: /AUTO_MONTHLY_ENGAGEMENTS_ENABLED;|PREFLIGHT: PASS/.test(refused.output) });
  }
  for (const [label, dotenvSource, processValue, expectedCode, enabled, preflightExit] of rawCases) {
    const direct = automaticMonthlyEngagementsRawDecision({ processEnvironment: processValue === undefined ? {} : { AUTO_MONTHLY_ENGAGEMENTS_ENABLED: processValue }, dotenvSource });
    check(`${label}: raw parser decision`, { code: expectedCode, enabled }, { code: direct.code, enabled: direct.enabled });
    const checked = preflight(dotenvSource, processValue);
    check(`${label}: deployment preflight exit`, preflightExit, checked.code === 0 ? 0 : 1);
    check(`${label}: deployment preflight reports shared decision`, true, checked.output.includes(expectedCode));
    const runtime = await fixture();
    try {
      const before = runtime.snapshot(); const call = await runtime.start({ processValue, dotenvSource });
      check(`${label}: real server reports shared decision`, true, runtime.log().includes(`configuration: ${expectedCode}; state=${enabled ? "enabled" : "disabled"}`));
      await call("GET", "/integrations/odoo/data");
      if (enabled) for (let i = 0; i < 60 && runtime.snapshot().creates === before.creates; i += 1) await wait(50);
      check(`${label}: real automatic behavior follows decision`, enabled ? true : before.creates, enabled ? runtime.snapshot().creates > before.creates : runtime.snapshot().creates);
      if (!enabled) check(`${label}: disabled decision preserves state`, true, JSON.stringify({ ...before, creates: undefined }) === JSON.stringify({ ...runtime.snapshot(), creates: undefined }));
    } finally { await runtime.cleanup(); }
  }
} finally { fs.rmSync(preflightDir, { recursive: true, force: true }); }

const disabled = await fixture();
try {
  const before = disabled.snapshot(); const call = await disabled.start({ dotenvSource: "AUTO_MONTHLY_ENGAGEMENTS_ENABLED=false\n" }); await wait(5500);
  const afterStartup = disabled.snapshot();
  check("disabled restart performs zero Odoo creates", before.creates, afterStartup.creates);
  check("disabled restart preserves engagement recovery milestone and task state", true, JSON.stringify({ ...before, creates: undefined }) === JSON.stringify({ ...afterStartup, creates: undefined }));
  check("startup logs a safe explicit disabled reason", true, /startup trigger skipped: AUTO_MONTHLY_ENGAGEMENTS_DISABLED/.test(disabled.log()));
  const createsBeforeRecurring = disabled.snapshot().creates;
  const recurring = await call("POST", "/integrations/odoo/notifications/scan-overdue");
  check("recurring scheduler path remains operational", 200, recurring.status);
  check("recurring scheduler invocation performs zero monthly creates", createsBeforeRecurring, disabled.snapshot().creates);
  check("recurring scheduler logs its monthly skip reason", true, /recurring scheduler skipped: AUTO_MONTHLY_ENGAGEMENTS_DISABLED/.test(disabled.log()));
  check("unrelated overdue scheduler still executes", true, /\[overdue-scan\]/.test(disabled.log()));

  const createsBeforePreview = disabled.snapshot().creates;
  const preview = await call("POST", "/integrations/odoo/engagements/4/materialize", { period: PERIOD, dryRun: true });
  check("manual dry-run remains available while automation is disabled", 200, preview.status);
  check("manual dry-run performs zero Odoo creates", createsBeforePreview, disabled.snapshot().creates);
  check("manual dry-run emits the exact September ledger", {
    engagementId: 4, project: { id: 900, disposition: "reused" }, milestone: { id: 1003, name: "Sep 2026 — Monthly Closing", disposition: "reused" },
    state: "zero", missing: expectedTasks.map((row) => row.name),
  }, {
    engagementId: preview.body.ledger.engagementId, project: preview.body.ledger.project, milestone: preview.body.ledger.milestone,
    state: preview.body.before.state, missing: preview.body.ledger.missing.map((row) => row.name),
  });
  const confirmedApply = await disabled.runBackfill(call.baseUrl);
  check("explicitly confirmed backfill apply remains available", 0, confirmedApply.code);
  check("confirmed apply reports successful zero-change verification", true, /verification plans zero additional writes/.test(confirmedApply.output));
  check("explicit apply creates exactly the three missing September tasks", 3, disabled.tasks.filter((row) => row.milestone_id[0] === 1003).length);
  check("confirmed apply output contains no credentials or session material", false, confirmedApply.output.includes(PASSWORD) || /kozman\.sid/i.test(confirmedApply.output));
  const afterApplyCreates = disabled.snapshot().creates;
  await disabled.stop(); await disabled.start({ dotenvSource: "AUTO_MONTHLY_ENGAGEMENTS_ENABLED=true\n" }); await wait(5500);
  check("enabling automation after verified apply creates no duplicate records", afterApplyCreates, disabled.snapshot().creates);
  check("post-apply restart retains one milestone and exact task multiset", { milestones: 3, septemberTasks: 3 }, { milestones: disabled.milestones.length, septemberTasks: disabled.tasks.filter((row) => row.milestone_id[0] === 1003).length });
} finally { await disabled.cleanup(); }

for (const [label, dotenvSource, code] of [
  ["missing", null, "AUTO_MONTHLY_ENGAGEMENTS_DISABLED_BY_DEFAULT"],
  ["malformed", "AUTO_MONTHLY_ENGAGEMENTS_ENABLED= true\n", "AUTO_MONTHLY_ENGAGEMENTS_CONFIG_INVALID"],
  ["invalid", "AUTO_MONTHLY_ENGAGEMENTS_ENABLED=yes\n", "AUTO_MONTHLY_ENGAGEMENTS_CONFIG_INVALID"],
]) {
  const run = await fixture();
  try {
    const before = run.snapshot(); const call = await run.start({ dotenvSource });
    await call("GET", "/integrations/odoo/data");
    check(`${label} configuration cannot silently enable lazy writes`, before.creates, run.snapshot().creates);
    check(`${label} configuration names a safe fail-closed reason`, true, new RegExp(`lazy dashboard trigger skipped: ${code}`).test(run.log()));
    check(`${label} configuration preserves monthly state`, true, JSON.stringify({ ...before, creates: undefined }) === JSON.stringify({ ...run.snapshot(), creates: undefined }));
  } finally { await run.cleanup(); }
}

console.log(`UID 1717 automatic-monthly matrix: ${passed}/${passed} checks pass`);
