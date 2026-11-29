// UID 1709 operator-tool contract matrix. The tool talks only to this disposable local HTTP fixture.
import assert from "node:assert/strict";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const IDS = [4, 5, 6, 7, 8, 9, 10];
const EMAIL = "uid1709-admin@example.test";
const PASSWORD = "UID1709-secret-never-print";
const requests = [];
let applied = new Set();
let failApplyOnceFor = null;
const resultFor = (id, complete, dryRun) => {
  const tasks = complete ? [1, 2, 3].map((offset) => ({ id: id * 100 + offset, name: `task-${offset}`, stageName: "Fixture", disposition: "reused" })) : [];
  const expected = [1, 2, 3].map((offset) => ({ key: `key-${offset}`, name: `task-${offset}`, stageName: "Fixture" }));
  const snapshot = {
    period: "2026-09", state: complete ? "complete" : "zero", expectedCount: 3, existingCount: complete ? 3 : 0,
    project: { id: 900 + id, disposition: "reused" },
    milestone: { id: 1900 + id, name: "Sep 2026 — Monthly Closing", disposition: "reused" },
    tasks, expected, missing: complete ? [] : expected, duplicates: [], unexpected: [],
    planned: { createProject: false, createMilestone: false, createTasks: complete ? [] : expected },
  };
  return {
    engagementId: id, projectId: 900 + id,
    before: dryRun ? snapshot : { ...snapshot, state: "zero", tasks: [], missing: expected },
    after: snapshot,
    ledger: {
      engagementId: id, project: snapshot.project, milestone: snapshot.milestone, tasks,
      expected, missing: snapshot.missing, duplicate: [], unexpected: [],
      stateBefore: dryRun ? snapshot.state : "zero", finalState: snapshot.state,
      metadata: { before: { generatedPeriods: ["2026-07", "2026-08"], lastRun: "2026-08-01" }, after: { generatedPeriods: complete ? ["2026-07", "2026-08", "2026-09"] : ["2026-07", "2026-08"], lastRun: complete ? "2026-09-12" : "2026-08-01" } },
    },
  };
};
const server = http.createServer(async (req, res) => {
  let raw = ""; for await (const chunk of req) raw += chunk;
  const body = raw ? JSON.parse(raw) : {};
  requests.push({ method: req.method, url: req.url, body: { ...body, password: body.password ? "[redacted]" : undefined } });
  let status = 200; let payload = {};
  if (req.url === "/integrations/odoo/signin") {
    payload = { account: { id: 1, roleKey: "admin" } }; res.setHeader("set-cookie", "kozman.sid=fixture; HttpOnly");
  } else if (req.url === "/integrations/odoo/me") payload = { account: { id: 1, roleKey: "admin" } };
  else {
    const match = req.url.match(/^\/integrations\/odoo\/engagements\/(\d+)\/materialize$/);
    const id = Number(match?.[1]);
    if (!IDS.includes(id) || body.period !== "2026-09") { status = 400; payload = { error: "unexpected request" }; }
    else if (body.dryRun !== false) {
      const complete = applied.has(id);
      payload = resultFor(id, complete, true);
    } else {
      if (failApplyOnceFor === id) { failApplyOnceFor = null; status = 503; payload = { error: "injected interruption" }; }
      else { applied.add(id); payload = resultFor(id, true, false); }
    }
  }
  res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(payload));
});

const run = (args = []) => new Promise((resolve) => {
  const child = spawn(process.execPath, [path.join(APP, "docs", "uid1709-september-backfill.mjs"), ...args], {
    cwd: APP, env: { ...process.env, BACKFILL_APP_URL: `http://127.0.0.1:${server.address().port}`, BACKFILL_ADMIN_EMAIL: EMAIL, BACKFILL_ADMIN_PASSWORD: PASSWORD },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = ""; child.stdout.on("data", (chunk) => { out += chunk; }); child.stderr.on("data", (chunk) => { out += chunk; });
  child.once("exit", (code) => resolve({ code, out }));
});
let pass = 0;
const check = (label, expected, actual) => { assert.deepEqual(actual, expected, label); pass += 1; console.log(`PASS ${label}: ${JSON.stringify(actual)}`); };

try {
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  let start = requests.length;
  const dry = await run();
  if (dry.code !== 0) console.error(dry.out);
  const dryRequests = requests.slice(start);
  check("tool defaults to a successful dry-run", 0, dry.code);
  check("dry-run is restricted to exact engagement IDs 4-10", IDS, dryRequests.filter((row) => /materialize$/.test(row.url)).map((row) => Number(row.url.match(/engagements\/(\d+)/)[1])));
  check("dry-run requests no writes", true, dryRequests.filter((row) => /materialize$/.test(row.url)).every((row) => row.body.dryRun === true));
  check("dry-run reports planned project/milestone/task state", true, /"planned":/.test(dry.out));
  check("dry-run ledger names project, milestone, expected, missing, duplicate, unexpected, and metadata", true,
    ["project", "milestone", "expected", "missing", "duplicate", "unexpected", "metadata"].every((key) => dry.out.includes(`"${key}"`)));
  check("credentials and cookies are absent from output", false, dry.out.includes(EMAIL) || dry.out.includes(PASSWORD) || /kozman\.sid/i.test(dry.out));

  applied = new Set(); start = requests.length;
  const appliedRun = await run(["--apply", "--confirm=UID1709-SEPTEMBER-2026-ENGAGEMENTS-4-10"]);
  const applyRequests = requests.slice(start).filter((row) => /materialize$/.test(row.url));
  check("explicitly confirmed apply succeeds against fixture", 0, appliedRun.code);
  check("apply writes each allowlisted engagement exactly once", IDS, applyRequests.filter((row) => row.body.dryRun === false).map((row) => Number(row.url.match(/engagements\/(\d+)/)[1])));
  check("post-apply verification covers all IDs", IDS, applyRequests.slice(-7).map((row) => Number(row.url.match(/engagements\/(\d+)/)[1])));
  check("post-apply verification requests zero further changes", true, /verification plans zero additional writes/.test(appliedRun.out));
  check("apply output also contains no credential/session material", false, appliedRun.out.includes(EMAIL) || appliedRun.out.includes(PASSWORD) || /kozman\.sid/i.test(appliedRun.out));
  check("apply ledger contains exact project milestone and task IDs", true, /"project":\{"id":904/.test(appliedRun.out) && /"milestone":\{"id":1904/.test(appliedRun.out) && /"id":401,"name":"task-1"/.test(appliedRun.out));

  for (const args of [
    ["--all"], ["--period=2026-10"], ["--unknown"], ["positional"],
    ["--apply", "--apply", `--confirm=${"UID1709-SEPTEMBER-2026-ENGAGEMENTS-4-10"}`],
    ["--apply"], ["--confirm=UID1709-SEPTEMBER-2026-ENGAGEMENTS-4-10"],
    ["--apply", "--confirm=wrong"], ["--engagement-ids=4,5"],
  ]) {
    const before = requests.length;
    const rejected = await run(args);
    check(`invalid CLI grammar fails before network: ${args.join(" ")}`, { nonzero: true, requests: 0 }, { nonzero: rejected.code !== 0, requests: requests.length - before });
  }

  applied = new Set(); failApplyOnceFor = 7;
  const interrupted = await run(["--apply", "--confirm=UID1709-SEPTEMBER-2026-ENGAGEMENTS-4-10"]);
  check("interrupted apply fails closed", true, interrupted.code !== 0);
  check("interrupted apply retains completed prefix only", [4, 5, 6], [...applied]);
  const resumed = await run(["--apply", "--confirm=UID1709-SEPTEMBER-2026-ENGAGEMENTS-4-10"]);
  check("repeated backfill resumes and completes idempotently", { code: 0, ids: IDS }, { code: resumed.code, ids: [...applied].sort((a, b) => a - b) });
  check("resumed ledger marks previously completed project/task records reused", true, /"engagementId":4.*"disposition":"reused"/.test(resumed.out));
  console.log(`UID 1709 backfill-tool matrix: ${pass}/${pass} checks pass`);
} finally {
  if (server.listening) await new Promise((resolve) => server.close(resolve));
}
