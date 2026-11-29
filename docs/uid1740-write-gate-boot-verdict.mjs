// UID 1740 — the write gate's verdict must print at boot, on permit AND on refusal, and it must be the
// verdict the gate actually reaches.
//
// STANDING RULE THIS FILE EXISTS UNDER: a harness imports the shipped function; it never rebuilds it,
// however faithfully. The first version of this file reconstructed the boot line ("Mirrors
// logScheduledOdooTargetVerdict()"). Mutating the SHIPPED line to read odooDatabase() — the exact regression
// the round was written to prevent — left it 7/7, exit 0. Its "unset db not reported as kozmandb" control
// passed on its own copy, and both non-vacuity controls inherited the same blindness: a control inside a
// reconstruction can only certify the reconstruction.
//
// So every behavioural row below runs shipped code. The derivation and the line builder are IMPORTED from
// server/scheduled-odoo-target.mjs; the boot rows run the real server/index.js, read the line it prints,
// and then make the gate ACT and count what reaches a mock Odoo — so the line is checked against the gate's
// behaviour, not against a model of it. The source rows assert STRUCTURE only (one derivation, one inputs
// function); they match identifiers, so they cannot protect the line/gate agreement and do not claim to.
//
// Exit: 0 all rows pass · 1 a row failed · 2 could not look (a boot did not come up).
//
// Run: node docs/uid1740-write-gate-boot-verdict.mjs
import fs from "node:fs";
import os from "node:os";
import net from "node:net";
import http from "node:http";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parse } from "@babel/parser";
import { gatedOdooDatabase, scheduledOdooTargetVerdictLine } from "../server/scheduled-odoo-target.mjs";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

// UID 1740c — EXIT ABORT. On the auditor's machine this harness aborted at process exit while V8 was still
// recompiling fetch's WASM HTTP parser (dynamic tier-up racing teardown), and it cost one grader run a
// score. The auditor verified two fixes there: a short delay before exit, or --no-wasm-dynamic-tiering, and
// measured four other approaches that did not work. This uses the flag — deterministic, not a timing bet —
// by re-running itself under it when it was not given. The parent never calls fetch, so it cannot hit the
// race; it only relays the child's exit status, and a signal death is reported as exit 70, which every
// grader reads as a crash, never a result. NOT reproduced on the builder's machine (0 aborts in 10 runs
// before the change), so the proof that it now exits cleanly belongs on the machine where it aborted.
if (!process.execArgv.includes("--no-wasm-dynamic-tiering")) {
  const child = spawnSync(process.execPath,
    ["--no-wasm-dynamic-tiering", ...process.execArgv, fileURLToPath(import.meta.url), ...process.argv.slice(2)], { stdio: "inherit" });
  if (child.status === null) console.log(`  harness child ended by ${child.signal || child.error?.message || "unknown"} — reported as exit 70 (a crash, not a result)`);
  process.exit(child.status ?? 70);
}

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const results = [];
const check = (name, want, got) => {
  const ok = JSON.stringify(want) === JSON.stringify(got);
  results.push({ name, ok });
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) console.log(`        want ${JSON.stringify(want)}\n        got  ${JSON.stringify(got)}`);
};

// ── 1. THE ONE DERIVATION, IMPORTED ─────────────────────────────────────────────────────────────────
// Every write gate and the boot line read the database through this function. It must return the RAW
// value: an unset database is empty, never odooDefaults.db ("kozmandb"), which is the only allowlisted
// database and would therefore read as PERMITTED.
const DERIVATION_CASES = [
  ["unset", {}, ""],
  ["empty", { ODOO_DB: "" }, ""],
  ["whitespace", { ODOO_DB: "   " }, ""],
  ["padded allowlisted", { ODOO_DB: "  kozmandb  " }, "kozmandb"],
  ["other", { ODOO_DB: "otherdb" }, "otherdb"],
];
check("DERIVATION — gatedOdooDatabase() returns the raw trimmed ODOO_DB; unset is empty, never the kozmandb fallback",
  DERIVATION_CASES.map(([label, , want]) => [label, want]),
  DERIVATION_CASES.map(([label, env]) => [label, gatedOdooDatabase(env)]));

// ── 2. THE LINE BUILDER, IMPORTED ───────────────────────────────────────────────────────────────────
const OK_URL = "http://144.21.58.183:8069";
const BRANCHES = [
  ["permitted — approved db", { configured: true, baseUrl: OK_URL, database: "kozmandb" }, "PERMITTED", null, "will run"],
  ["refused — db not on allowlist", { configured: true, baseUrl: OK_URL, database: "otherdb" }, "REFUSED", "ODOO_DATABASE_UNAPPROVED", "will refuse"],
  ["refused — ODOO_DB unset", { configured: true, baseUrl: OK_URL, database: "" }, "REFUSED", "ODOO_DATABASE_UNAPPROVED", "will refuse"],
  ["refused — not configured", { configured: false, baseUrl: OK_URL, database: "kozmandb" }, "REFUSED", "ODOO_CONFIG_INCOMPLETE", "will refuse"],
  ["refused — invalid target url", { configured: true, baseUrl: "not a url", database: "kozmandb" }, "REFUSED", "ODOO_TARGET_INVALID", "will refuse"],
];
const describeLine = (line) => ({
  prefix: line.startsWith("[odoo-write-gate] "),
  verdict: (/verdict=(PERMITTED|REFUSED)/.exec(line) || [])[1] || null,
  code: (/\((ODOO_[A-Z_]+) —/.exec(line) || [])[1] || null,
  tail: (/scheduled writes (will run|will refuse)\.$/.exec(line) || [])[1] || null,
});
check("BUILDER — every decision branch prints its own verdict, refusal code and consequence",
  BRANCHES.map(([label, , verdict, code, tail]) => [label, { prefix: true, verdict, code, tail }]),
  BRANCHES.map(([label, input]) => [label, describeLine(scheduledOdooTargetVerdictLine(input).line)]));

// A HAND-COMPOSED pairing of the imported derivation and the imported builder. This is NOT the boot's own
// composition — that is scheduledOdooTargetInputs() in server/index.js, which this row never calls, so a
// mutation there (P5) leaves this row green. An earlier version of this comment claimed "composed exactly as
// the boot composes it", which is the same claim that went wrong in ac0b74d. The boot's REAL composition is
// covered by BOOT_UNSET and GATE_UNSET below, which run the real server.
const unsetLine = scheduledOdooTargetVerdictLine({ configured: true, baseUrl: OK_URL, database: gatedOdooDatabase({}) }).line;
check("BUILDER CONTROL — with ODOO_DB unset the line reports database=(unset) and REFUSED, never the kozmandb fallback",
  { unset: true, namesFallback: false, verdict: "REFUSED" },
  { unset: /database=\(unset\);/.test(unsetLine), namesFallback: /database=kozmandb/.test(unsetLine),
    verdict: describeLine(unsetLine).verdict });
const permittedLine = scheduledOdooTargetVerdictLine({ configured: true, baseUrl: OK_URL, database: gatedOdooDatabase({ ODOO_DB: "kozmandb" }) }).line;
check("BUILDER CONTROL — the permitted and refused lines differ (a builder that ignored its input would pass the rows above only by luck)",
  true, permittedLine !== unsetLine);

// ── 3. THE BOOT, RUN — the line it prints, AND what the gate then does ──────────────────────────────
// The real server/index.js, booted twice with the R-36 scratch recipe (temp DATA_DIR and SESSION_DIR,
// fixture credentials, DOTENV_CONFIG_PATH pointed at a file that does not exist so no .env can refill the
// unset case), against a MOCK Odoo on loopback that answers JSON-RPC and COUNTS every call. Never a real Odoo.
//
// Two observations per boot. The LINE the server prints at startup. And what the GATE DOES: sign in as a
// fixture holder of runFirmWideJobs, trigger POST /notifications/scan-overdue, and count the Odoo calls made
// during that one request. REFUSED must mean zero calls; PERMITTED, more than zero.
//
// HOW FAR THAT REACHES — a behavioural row is only as broad as the paths the subject executes under test:
//   - When the gate PERMITS, the scan runs the overdue scan, automations, closings and one-time advancement
//     (monthly engagements is disabled in these boots and returns before its gate). The permitted row asks
//     for MORE THAN ZERO calls, not for each job, so one job refusing silently under a PERMITTED line still
//     passes it (the audit's misspelled-field variant: 3 calls instead of 5, green).
//   - When the gate REFUSES, runOverdueScan returns at its FIRST check, so automations, closings and
//     one-time advancement never consult their gates at all. The refused row therefore sees one gate check.
//     A job with its own divergent check (the audit kept the skip log and made 18 writes) is never driven.
//   - No boot talks to Odoo before the trigger, so a fallback that fires only once Odoo has logged in is
//     never reached (the audit: 37 calls including 18 writes, line REFUSED, row green).
//   - Only two database values are booted, so a case variant is never tried (the audit: uppercase, line
//     REFUSED, 5 calls, green).
// What the rows DO catch is drift in the SHARED gate path that changes the first check's verdict — the
// kill switch through the inputs (P11, P11-pre) and the helper / inline / alias / destructured variants in
// scheduledJobTarget itself (P12-P15). Widening them to the four gaps above is recorded as recommended work.
//
// WHY BOTH, STILL. The line is a CLAIM about the gate, and the audit of 91547d8 showed claim and gate agreeing
// by coincidence: a fourth gate input the builder did not pass through printed "PERMITTED; scheduled writes
// will run." while the gate refused every job. Rows that read only the line or the source stayed green.
const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once("error", reject);
  server.listen(0, "127.0.0.1", () => { const port = server.address().port; server.close(() => resolve(port)); });
});
class CouldNotLook extends Error {}

// A loopback JSON-RPC stand-in for Odoo. It answers the calls the server makes with empty, well-formed
// results and records every one. Its answers do not steer any gate: the gate decides before calling it.
function startMockOdoo() {
  return new Promise((resolve, reject) => {
    const calls = [];
    const server = http.createServer((req, res) => {
      let body = "";
      req.on("data", (c) => { body += c; });
      req.on("end", () => {
        let params = {};
        try { params = JSON.parse(body || "{}").params || {}; } catch {}
        const { service, method, args = [] } = params;
        const op = method === "execute_kw" ? args[4] : null;
        calls.push({ service, method, model: method === "execute_kw" ? args[3] : null, op });
        let result = [];
        if (service === "common" && (method === "authenticate" || method === "login")) result = 2;
        else if (service === "common" && method === "version") result = { server_version: "19.0" };
        else if (op === "fields_get") result = {};
        else if (op === "search_count") result = 0;
        else if (op === "create") result = 1;
        else if (op === "write" || op === "unlink") result = true;
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result }));
      });
    });
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve({
      port: server.address().port, calls,
      close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); }),
    }));
  });
}

const FIXTURE_EMAIL = "fixture@uid1740.fixture";
const FIXTURE_PW = "uid1740-fixture-not-a-credential";

async function bootAndObserve(odooDb) {
  const mock = await startMockOdoo();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "uid1740-boot-"));
  const DATA_DIR = path.join(root, "data"); const SESSION_DIR = path.join(root, "sessions");
  fs.mkdirSync(DATA_DIR, { recursive: true }); fs.mkdirSync(SESSION_DIR, { recursive: true });
  // The server refuses to boot on an EMPTY DATA_DIR (it will not seed a base with in-code defaults), so
  // this is the R-36 minimal store: one role, one fixture account. Nothing here is a real credential.
  // The role carries runFirmWideJobs because the scan trigger requires it (the R-36 fixture role did too).
  fs.writeFileSync(path.join(DATA_DIR, "roles.json"), JSON.stringify([{
    key: "manager", label: "Manager", rank: 2, allowedPages: ["dashboard"], actions: ["runFirmWideJobs"], reviewer: false,
    canAssign: false, locked: false, protected: true, isCustom: false }], null, 2));
  const salt = crypto.randomBytes(16).toString("hex");
  fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([{
    id: 1740, name: "UID1740 fixture", email: FIXTURE_EMAIL, role: "manager", roleKey: "manager",
    allowedPages: null, clientId: null, portalCategories: null, status: "active", inviteToken: null,
    passwordHash: `${salt}:${crypto.scryptSync(FIXTURE_PW, salt, 64).toString("hex")}`,
    createdAt: "2026-09-18T00:00:00.000Z", invitedBy: "uid1740" }], null, 2));
  const port = await freePort();
  // Strip inherited secrets FIRST, then set fixtures, so no real SMTP/Azure value from this shell can reach
  // the child. The Azure fixtures are the R-36 ones: the server's MSAL client will not construct without them.
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/^SMTP_|^ADMIN_|^R1[234]_|^AZURE_|^ODOO_/.test(key)) delete env[key];
  Object.assign(env, { DATA_DIR, SESSION_DIR, ODOO_URL: loopbackOdooUrl(`http://127.0.0.1:${mock.port}`),
    ODOO_USERNAME: "fixture", ODOO_API_KEY: "fixture", API_PORT: String(port), NODE_ENV: "test",
    SESSION_SECRET: "uid1740-fixture-session-secret-not-real",
    DOTENV_CONFIG_PATH: path.join(root, "no-such.env"),
    AZURE_CLIENT_ID: "00000000-0000-0000-0000-000000000000", AZURE_TENANT_ID: "common",
    AZURE_CLIENT_SECRET: "uid1740-fixture-client-secret-not-real",
    AZURE_REDIRECT_URI: `http://127.0.0.1:${port}/auth/callback` });
  if (odooDb === undefined) delete env.ODOO_DB; else env.ODOO_DB = odooDb;
  const child = spawn(process.execPath, [path.join(APP, "server", "index.js")], { cwd: APP, env, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", (d) => { log += d; });
  child.stderr.on("data", (d) => { log += d; });
  await new Promise((resolve) => {
    const timeout = setTimeout(resolve, 30000);
    const tick = setInterval(() => {
      if (/running on http/i.test(log) && /\[odoo-write-gate\][^\n]*\n/.test(log)) { clearTimeout(timeout); clearInterval(tick); resolve(); }
    }, 50);
    child.once("exit", () => { clearTimeout(timeout); clearInterval(tick); resolve(); });
  });
  const label = `ODOO_DB=${odooDb ?? "(unset)"}`;
  const cleanup = async () => { child.kill(); await mock.close(); try { fs.rmSync(root, { recursive: true, force: true }); } catch {} };
  if (!/running on http/i.test(log)) { await cleanup(); throw new CouldNotLook(`server did not boot (${label})\n${log.slice(-1500)}`); }

  // Make the gate act. A sign-in that fails, or a trigger that is refused, would produce ZERO Odoo calls —
  // indistinguishable from a refusing gate. So either one is COULD NOT LOOK, never a reading.
  const base = `http://127.0.0.1:${port}`;
  const signin = await fetch(`${base}/integrations/odoo/signin`, { method: "POST",
    headers: { "content-type": "application/json" }, body: JSON.stringify({ email: FIXTURE_EMAIL, password: FIXTURE_PW }) });
  const cookie = (signin.headers.getSetCookie?.() || []).map((c) => c.split(";")[0]).join("; ");
  if (signin.status !== 200 || !cookie) { await cleanup(); throw new CouldNotLook(`sign-in returned ${signin.status} (${label}) — cannot trigger the gate`); }
  const before = mock.calls.length;
  const logBefore = log.length;
  const scan = await fetch(`${base}/integrations/odoo/notifications/scan-overdue`, { method: "POST", headers: { cookie } });
  const scanCalls = mock.calls.slice(before);
  const lines = log.split(/\r?\n/).filter((l) => l.startsWith("[odoo-write-gate]"));
  // Which gated jobs LOGGED a skip during the scan — printed, not asserted (see section 3: a refusal at the
  // first check stops every job behind it, so only one skip line is expected in the refused boot).
  const skips = [...log.slice(logBefore).matchAll(/\[scheduler\] (.+?) skipped:/g)].map((m) => m[1]);
  await cleanup();
  if (scan.status !== 200) throw new CouldNotLook(`scan trigger returned ${scan.status} (${label}) — a refused trigger reads exactly like a refusing gate`);
  const ops = [...new Set(scanCalls.map((c) => c.model ? `${c.model}.${c.op}` : `${c.service}.${c.method}`))].sort();
  return { lines, scanOdooCalls: scanCalls.length, ops, skips };
}

let permittedBoot, unsetBoot;
try {
  permittedBoot = await bootAndObserve("kozmandb");
  unsetBoot = await bootAndObserve(undefined);
} catch (err) {
  if (err instanceof CouldNotLook) {
    console.log(`\n  COULD NOT LOOK — ${err.message}`);
    console.log("  A boot that does not come up is not a pass and not a finding. Exit 2.");
    process.exit(2);
  }
  throw err;
}
// The artefact itself, verbatim — the rows below judge it, but a reader should see what was printed.
console.log(`        booted ODOO_DB=kozmandb  → ${permittedBoot.lines.join(" | ") || "(no verdict line)"}`);
console.log(`        booted ODOO_DB unset     → ${unsetBoot.lines.join(" | ") || "(no verdict line)"}`);
console.log(`        gated scan reached Odoo  → kozmandb: ${permittedBoot.scanOdooCalls} call(s) [${permittedBoot.ops.join(", ")}] · unset: ${unsetBoot.scanOdooCalls} call(s) [${unsetBoot.ops.join(", ")}]`);
console.log(`        jobs that logged a skip  → kozmandb: [${permittedBoot.skips.join(", ")}] · unset: [${unsetBoot.skips.join(", ")}]  (informational)`);
const bootSummary = (b) => ({ lines: b.lines.length,
  database: (/database=([^;]*);/.exec(b.lines[0] || "") || [])[1] || null, ...describeLine(b.lines[0] || "") });
check("BOOT — with ODOO_DB=kozmandb the real server prints exactly one verdict line: PERMITTED, will run",
  { lines: 1, database: "kozmandb", prefix: true, verdict: "PERMITTED", code: null, tail: "will run" },
  bootSummary(permittedBoot));
check("BOOT — with ODOO_DB UNSET the real server prints exactly one verdict line: database=(unset), REFUSED, will refuse — never the kozmandb fallback",
  { lines: 1, database: "(unset)", prefix: true, verdict: "REFUSED", code: "ODOO_DATABASE_UNAPPROVED", tail: "will refuse" },
  bootSummary(unsetBoot));

// THE ROUND'S CENTRAL CLAIM, asserted at runtime ON THE PATHS THIS TRIGGER DRIVES (see the list above for
// what that excludes): what the line says is what the gate does. The want is a constant, not derived from
// the line, so a line and a gate that are wrong TOGETHER still fail here.
// The kozmandb boot is also this pair's non-vacuity control: the same trigger, the same mock and the same
// counter must see calls when the gate permits, or the unset boot's zero proves nothing.
const lineVerdict = (b) => describeLine(b.lines[0] || "").verdict;
check("GATE — booted with ODOO_DB=kozmandb: the line says PERMITTED and the gated scan actually reaches Odoo",
  { verdict: "PERMITTED", reachedOdoo: true },
  { verdict: lineVerdict(permittedBoot), reachedOdoo: permittedBoot.scanOdooCalls > 0 });
check("GATE — booted with ODOO_DB UNSET: the line says REFUSED and the gated scan makes ZERO Odoo calls",
  { verdict: "REFUSED", reachedOdoo: false },
  { verdict: lineVerdict(unsetBoot), reachedOdoo: unsetBoot.scanOdooCalls > 0 });

// ── 4. STRUCTURE IN server/index.js, FROM THE PARSED SHIPPED SOURCE ─────────────────────────────────
// WHAT THESE ROWS ARE FOR, AND WHAT THEY ARE NOT. They assert STRUCTURE — one derivation, one inputs
// function — which no runtime row can see: a gate that re-grows its own identical copy (P2) behaves exactly
// like the shared one. They do NOT protect the agreement between the line and the gate, and they cannot:
// they match IDENTIFIERS. A helper that calls odooDatabase(), an alias of it, an inline `|| "kozmandb"`, or
// `const { ODOO_DB } = process.env` all walk past every row in this section (the audit demonstrated all four,
// and probes P12-P15 keep them). A source row keyed on an identifier is an enumeration wearing a parser.
// The GATE rows catch those four where they sit in scheduledJobTarget (P12-P15) — and NOT the same shapes
// placed where the gate rows never drive (the list in section 3). Each label below says only what it compares.
function analyseWiring(source) {
  const ast = parse(source, { sourceType: "module", errorRecovery: false });
  const fns = new Map();
  const envReads = [];
  const walk = (node, owner) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { for (const n of node) walk(n, owner); return; }
    let nextOwner = owner;
    if (node.type === "FunctionDeclaration" && node.id) { nextOwner = node.id.name; fns.set(node.id.name, node); }
    if (node.type === "VariableDeclarator" && node.id?.type === "Identifier"
      && (node.init?.type === "ArrowFunctionExpression" || node.init?.type === "FunctionExpression")) {
      fns.set(node.id.name, node.init);
      walk(node.init, node.id.name);
      return;
    }
    // process.env.ODOO_DB, in either dotted or bracketed form.
    if ((node.type === "MemberExpression" || node.type === "OptionalMemberExpression")
      && node.object?.type === "MemberExpression" && node.object.object?.type === "Identifier"
      && node.object.object.name === "process" && node.object.property?.name === "env"
      && ((!node.computed && node.property?.name === "ODOO_DB") || (node.computed && node.property?.value === "ODOO_DB"))) {
      envReads.push(owner);
    }
    for (const key of Object.keys(node)) {
      if (key === "loc" || key === "start" || key === "end" || key.endsWith("Comments")) continue;
      walk(node[key], nextOwner);
    }
  };
  walk(ast.program, "(module)");

  const callsIn = (fnNode) => {
    const names = new Set();
    const visit = (n) => {
      if (!n || typeof n !== "object") return;
      if (Array.isArray(n)) { n.forEach(visit); return; }
      if ((n.type === "CallExpression" || n.type === "OptionalCallExpression") && n.callee?.type === "Identifier") names.add(n.callee.name);
      for (const key of Object.keys(n)) if (key !== "loc" && !key.endsWith("Comments")) visit(n[key]);
    };
    if (fnNode) visit(fnNode.body);
    return names;
  };
  const GATE_PATHS = ["scheduledOdooTargetInputs", "logScheduledOdooTargetVerdict", "scheduledJobTarget", "rejectNonTestServerWrite"];

  // The `database` value scheduledOdooTargetInputs() returns, rendered from the source text.
  let inputsDatabase = "(scheduledOdooTargetInputs missing)";
  const inputsFn = fns.get("scheduledOdooTargetInputs");
  if (inputsFn) {
    inputsDatabase = "(no database property returned)";
    const findReturn = (n) => {
      if (!n || typeof n !== "object") return;
      if (Array.isArray(n)) { n.forEach(findReturn); return; }
      if (n.type === "ReturnStatement" && n.argument?.type === "ObjectExpression") {
        const prop = n.argument.properties.find((p) => p.type === "ObjectProperty" && !p.computed && p.key?.name === "database");
        if (prop) inputsDatabase = source.slice(prop.value.start, prop.value.end);
      }
      for (const key of Object.keys(n)) if (key !== "loc" && !key.endsWith("Comments")) findReturn(n[key]);
    };
    findReturn(inputsFn.body);
  }
  return {
    envReadOwners: envReads.slice().sort(),
    inputsDatabase,
    sharedInputs: {
      logScheduledOdooTargetVerdict: fns.has("logScheduledOdooTargetVerdict") ? callsIn(fns.get("logScheduledOdooTargetVerdict")).has("scheduledOdooTargetInputs") : "(missing)",
      scheduledJobTarget: fns.has("scheduledJobTarget") ? callsIn(fns.get("scheduledJobTarget")).has("scheduledOdooTargetInputs") : "(missing)",
      rejectNonTestServerWrite: fns.has("rejectNonTestServerWrite") ? callsIn(fns.get("rejectNonTestServerWrite")).has("gatedOdooDatabase") : "(missing)",
    },
    callsAccessor: Object.fromEntries(GATE_PATHS.map((name) =>
      [name, fns.has(name) ? callsIn(fns.get(name)).has("odooDatabase") : "(missing)"])),
  };
}

// The control comes FIRST: a walker that saw nothing would pass every row below while blind. This source
// carries the pre-fix shapes — three raw copies of the derivation and a gate path calling the accessor —
// and the walker must report every one of them.
const CONTROL_SOURCE = [
  "function odooDatabase() { return process.env.ODOO_DB || 'kozmandb'; }",
  "function scheduledOdooTargetInputs() { return { configured: true, baseUrl: 'x', database: odooDatabase() }; }",
  "function logScheduledOdooTargetVerdict() { const database = String(process.env.ODOO_DB || '').trim(); return database; }",
  "function scheduledJobTarget() { return decide({ database: String(process.env['ODOO_DB'] || '').trim() }); }",
  "function rejectNonTestServerWrite() { const database = String(process.env.ODOO_DB || '').trim(); return database; }",
].join("\n");
check("SOURCE CONTROL — the walker REPORTS the pre-fix shapes: three raw copies (dotted and bracketed), an accessor-fed inputs function, and no shared inputs",
  { envReadOwners: ["logScheduledOdooTargetVerdict", "odooDatabase", "rejectNonTestServerWrite", "scheduledJobTarget"],
    inputsDatabase: "odooDatabase()",
    sharedInputs: { logScheduledOdooTargetVerdict: false, scheduledJobTarget: false, rejectNonTestServerWrite: false },
    callsAccessor: { scheduledOdooTargetInputs: true, logScheduledOdooTargetVerdict: false, scheduledJobTarget: false, rejectNonTestServerWrite: false } },
  analyseWiring(CONTROL_SOURCE));

const shipped = analyseWiring(fs.readFileSync(path.join(APP, "server", "index.js"), "utf8"));
check("SOURCE — process.env.ODOO_DB is read by member access (dotted or bracketed) in server/index.js only inside odooDatabase(); a destructured `const { ODOO_DB } = process.env` is not seen by this row",
  ["odooDatabase"], shipped.envReadOwners);
check("SOURCE — scheduledOdooTargetInputs() returns `database: gatedOdooDatabase()`, the one raw derivation (what a caller then does with it is not this row's subject)",
  "gatedOdooDatabase()", shipped.inputsDatabase);
check("SOURCE — the boot line and the scheduled gate each CALL scheduledOdooTargetInputs(), and the write rejector CALLS gatedOdooDatabase(); a call followed by an override of `database` still passes this row",
  { logScheduledOdooTargetVerdict: true, scheduledJobTarget: true, rejectNonTestServerWrite: true }, shipped.sharedInputs);
check("SOURCE — no gate-path function body calls odooDatabase() by NAME; a helper, an alias, an inline fallback or a destructured read is not seen by this row",
  { scheduledOdooTargetInputs: false, logScheduledOdooTargetVerdict: false, scheduledJobTarget: false, rejectNonTestServerWrite: false },
  shipped.callsAccessor);

const failed = results.filter((r) => !r.ok).length;
console.log(`\n  ${results.length - failed}/${results.length} passed\n`);
process.exit(failed ? 1 : 0);
