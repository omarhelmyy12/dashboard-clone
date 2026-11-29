// R-30 PHASE 2 + UID 1606 — exercised, not read.
//
// Covers three things that only a booted server can answer:
//
//   1. UID 1606a — the three /client-contacts routes are capability-gated, and the fill migration reaches
//      an EXISTING store. A fresh DATA_DIR seeds from DEFAULT_ROLES, which already contains the new
//      capability, so a fresh-store run makes the migration a 0-change no-op and proves nothing. That is
//      the population trap R-22b was caught by; this file seeds a PRE-1606 store instead.
//
//   2. UID 1606b — an environment refusal is distinguishable from an authority refusal. Both are 403.
//      The proof is that the SAME request answers with different `code`s under two ODOO_URL values, and
//      that the authority refusal carries no environment code at all.
//
//   3. UID 1450 — the report-only router gate is INERT. An undeclared route still answers exactly as it
//      did, and the same route under ROUTE_AUTHORITY_MODE=enforce answers the fail-closed UID 1620
//      structural code. Both
//      directions, because "report mode changed nothing" and "the gate can refuse" are separate claims
//      and a single run can only ever support one of them.
//
// The test database is the environment pin. The URL is deliberately a dead loopback endpoint so a holder
// can pass the environment gate and reach a controlled 502 without contacting either Odoo host. A second
// run uses a production database name and must be refused before any connection attempt.
//
// Run: node docs/r30-phase2-gate-matrix.mjs
import fs from "node:fs";
import os from "node:os";
import net from "node:net";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TEST_HOST = "144.21.58.183";
const ODOO_LOCAL_DEAD = `http://127.0.0.1:9/${TEST_HOST}`;   // dead loopback endpoint; goes nowhere
const ODOO_OFF_HOST = "http://127.0.0.1:1";                  // also dead; the database name drives refusal
const TEST_DB = "kozmandb";
const PW = "r30-fixture-password-not-a-credential";

let pass = 0, fail = 0;
function check(label, want, got) {
  const ok = JSON.stringify(want) === JSON.stringify(got);
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) console.log(`      want ${JSON.stringify(want)}\n      got  ${JSON.stringify(got)}`);
}
const hash = (pw) => { const s = crypto.randomBytes(16).toString("hex"); return `${s}:${crypto.scryptSync(pw, s, 64).toString("hex")}`; };
const portFree = (port) => new Promise((res) => {
  const s = net.createConnection({ host: "127.0.0.1", port });
  s.on("connect", () => { s.destroy(); res(false); });
  s.on("error", () => res(true));
  setTimeout(() => { s.destroy(); res(true); }, 800);
});

const acct = (id, email, roleKey) => ({
  id, name: `R30 ${roleKey}`, email, role: roleKey, roleKey,
  capabilityOverrides: roleKey === "auditor" ? { allow: ["viewClientContacts", "viewNexoraAi"], deny: [] } : { allow: [], deny: [] },
  allowedPages: null, clientId: null, portalCategories: null, status: "active", inviteToken: null,
  passwordHash: hash(PW), createdAt: new Date("2026-08-13T00:00:00Z").toISOString(), invitedBy: "r30",
});

// A store shaped like a DEPLOYED one BEFORE UID 1606a: the five base holders without the new capability,
// `coo` already carrying it (idempotence), a CUSTOM position an operator created (must NOT be granted),
// and a position with no mutation capability to drive the gates with. Its account receives only the
// two page-entry capabilities needed to reach the pre-existing route-local and report-mode probes.
const PRE_1606_ROLES = [
  { key: "admin", label: "Administrator", rank: 0, allowedPages: ["dashboard"], actions: ["manageRoles", "manageMembers"], reviewer: true, canAssign: true, locked: true, protected: true, isCustom: false },
  { key: "coo", label: "COO", rank: 1, allowedPages: ["dashboard"], actions: ["manageMembers", "manageClientContacts"], reviewer: true, canAssign: true, locked: false, protected: true, isCustom: false },
  { key: "cfo", label: "CFO", rank: 1, allowedPages: ["dashboard"], actions: ["customizeKpis", "manageMembers"], reviewer: true, canAssign: false, locked: false, protected: true, isCustom: false },
  { key: "hr_head", label: "Head of HR", rank: 1, allowedPages: ["dashboard"], actions: ["manageMembers", "manageRoles"], reviewer: true, canAssign: false, locked: false, protected: true, isCustom: false },
  { key: "operations", label: "Operations", rank: 1, allowedPages: ["dashboard"], actions: ["addLead", "manageMembers"], reviewer: false, canAssign: false, locked: false, protected: true, isCustom: false },
  { key: "manager", label: "Manager", rank: 2, allowedPages: ["dashboard"], actions: ["assignEmployees", "addLead"], reviewer: true, canAssign: true, locked: false, protected: true, isCustom: false },
  { key: "client_liaison", label: "Client Liaison (custom)", rank: 2, allowedPages: ["dashboard"], actions: ["addLead"], reviewer: false, canAssign: false, locked: false, protected: false, isCustom: true },
  { key: "auditor", label: "Auditor", rank: 4, allowedPages: ["dashboard"], actions: [], reviewer: false, canAssign: false, locked: false, protected: true, isCustom: false },
];

function seed() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "r30-p2-"));
  const DATA_DIR = path.join(root, "data");
  const SESSION_DIR = path.join(root, "sessions");
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(SESSION_DIR, { recursive: true });
  fs.writeFileSync(path.join(DATA_DIR, "roles.json"), `${JSON.stringify(PRE_1606_ROLES, null, 2)}\n`);
  fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), `${JSON.stringify([
    acct("r30-auditor", "auditor@r30.fixture", "auditor"),
    acct("r30-cfo", "cfo@r30.fixture", "cfo"),
  ], null, 2)}\n`);
  fs.writeFileSync(path.join(DATA_DIR, "named-templates.json"), `${JSON.stringify([
    { id: 1, name: "r30-seed-template", stages: {}, defaultForManagerId: null, createdAt: "2026-08-13T00:00:00.000Z" },
  ], null, 2)}\n`);
  return { root, DATA_DIR, SESSION_DIR };
}

function boot({ DATA_DIR, SESSION_DIR, port, odooUrl, mode, db = TEST_DB }) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^AZURE_|^SMTP_|^R1[234]_|^ADMIN_|^ROUTE_AUTHORITY_/.test(k)) delete env[k];
  const child = spawn(process.execPath, [path.join(APP, "server", "index.js")], {
    cwd: APP,
    env: {
      ...env,
      DATA_DIR, SESSION_DIR,
      ODOO_URL: loopbackOdooUrl(odooUrl), ODOO_DB: db, ODOO_USERNAME: "none", ODOO_API_KEY: "none",
      API_PORT: String(port), NODE_ENV: "test",
      SESSION_SECRET: "r30-fixture-not-a-real-secret-000000",
      ...(mode ? { ROUTE_AUTHORITY_MODE: mode } : {}),
      AZURE_CLIENT_ID: "00000000-0000-0000-0000-000000000000",
      AZURE_TENANT_ID: "common",
      AZURE_CLIENT_SECRET: "r30-fixture-value-not-a-credential",
      AZURE_REDIRECT_URI: `http://127.0.0.1:${port}/auth/callback`,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  child.stdout.on("data", (d) => { log += d; });
  child.stderr.on("data", (d) => { log += d; });
  const ready = new Promise((resolve) => {
    const t = setTimeout(() => resolve(false), 20000);
    const tick = setInterval(() => { if (/running on http/.test(log)) { clearTimeout(t); clearInterval(tick); resolve(true); } }, 80);
    child.on("exit", () => { clearTimeout(t); clearInterval(tick); resolve(false); });
  });
  return { child, ready, log: () => log };
}

function client(port) {
  let cookie = "";
  return async function call(method, url, body) {
    const res = await fetch(`http://127.0.0.1:${port}${url}`, {
      method,
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.getSetCookie?.() || [];
    if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
    let payload = null;
    try { payload = await res.json(); } catch { payload = null; }
    return { status: res.status, error: payload?.error || null, code: payload?.code || null };
  };
}

const CONTACTS = [
  { m: "POST", u: "/integrations/odoo/client-contacts", b: { name: "R30 probe contact" } },
  { m: "PUT", u: "/integrations/odoo/client-contacts/1", b: { name: "R30 renamed" } },
  { m: "DELETE", u: "/integrations/odoo/client-contacts/1", b: undefined },
];

// ══ RUN 1 — pre-1606 store, test database allowlist satisfied so the capability gate is reachable ══
const P1 = 5451;
check("port is free before run 1 (a stale process answering would fake every row)", true, await portFree(P1));
const s1 = seed();
const r1 = boot({ ...s1, port: P1, odooUrl: ODOO_LOCAL_DEAD, db: TEST_DB });
check("run 1 booted", true, await r1.ready);

// ── UID 1606a — the migration reached an EXISTING store ──────────────────────────────────────────
const after1 = JSON.parse(fs.readFileSync(path.join(s1.DATA_DIR, "roles.json"), "utf8"));
const holds = (k) => (after1.find((r) => r.key === k)?.actions || []).includes("manageClientContacts");
check("the migration granted the capability to every base holder that lacked it — the SET, not a count",
  { cfo: true, hr_head: true, operations: true, manager: true, coo: true },
  { cfo: holds("cfo"), hr_head: holds("hr_head"), operations: holds("operations"), manager: holds("manager"), coo: holds("coo") });
check("a CUSTOM position an operator created is NOT granted it — the migration widens nobody",
  false, holds("client_liaison"));
check("a position without the mutation capability is NOT granted it", false, holds("auditor"));
check("coo, which already held it, is not given a duplicate (idempotent per role)",
  1, (after1.find((r) => r.key === "coo")?.actions || []).filter((a) => a === "manageClientContacts").length);
check("the migration REPORTED what it did, positively (silence must not read as nothing-to-do)",
  true, /UID 1606a: granted manageClientContacts to 4 position\(s\)/.test(r1.log()));

// ── UID 1450 — the boot audit ────────────────────────────────────────────────────────────────────
const auditLine = (r1.log().match(/\[route-authority\] mode=.*/) || [""])[0];
console.log(`\n  ${auditLine}\n`);
// THE REPORT IS CLEAN, which is the precondition for enforcement. Asserted as the full tally rather than
// as "undeclared 0" alone: a table that declared nothing would also report zero undeclared if the route
// list were empty, so the route count and the per-class counts are in the same expression.
check("the boot report is CLEAN — every mutating route declared, none stale, counts asserted together",
  // Role split (t1/role-split, rebased onto main 330b850): + POST /integrations/odoo/accounts/:id/status (disable/enable, capability class): 92/75.
  // 83/66 since round 7: the old CRM screen's eight writes (all capability class) are retired.
  // 84/67 with both: the role split's status route (+1) and round 7's eight retired old-CRM writes (-8).
  // 85/68 since new CRM round 8: + POST /integrations/crm/delivery-rows/:id/retire (capability class).
  // 91/74 since new CRM rounds 5-6: + the four renewal writes (review, propose, renew, lapse) and PUT
  // /integrations/crm/renewal-settings (all capability class).
  // 86/69 since new CRM round 4b: + POST /integrations/crm/handovers/:id (capability class).
  // 85/68 since new CRM rounds 2-3: + start-work, sign and the three engagement writes (all capability class).
  // 80/63 since new CRM round 1b: + the five opportunity writes, PUT /integrations/crm/exchange-rate and
  // PATCH /integrations/crm/services/:templateId (all capability class). 73/56 since round 1a: + POST and
  // PATCH /integrations/crm/clients.
  true, /mode=report — 85 mutating route\(s\) on the router; declared 85 \(capability=68 ownership=11 public=5 unbuilt=1\); undeclared 0; stale 0/.test(auditLine));
check("no route is named as WOULD REFUSE, because none is undeclared",
  0, [...r1.log().matchAll(/WOULD REFUSE \(undeclared\): (.+)/g)].length);
check("no STALE declaration — the table has not drifted from the router", true, /stale 0/.test(auditLine));

// ── UID 1606a on the wire — a no-mutation-capability account is refused on all three ─────────────
const asAuditor = client(P1);
check("PRECONDITION — the no-mutation-capability subject signs in", 200,
  (await asAuditor("POST", "/integrations/odoo/signin", { email: "auditor@r30.fixture", password: PW })).status);
const auditorRows = [];
for (const c of CONTACTS) auditorRows.push({ ...c, ...(await asAuditor(c.m, c.u, c.b)) });
console.log("");
for (const r of auditorRows) console.log(`  auditor  ${r.m.padEnd(7)}${r.u.padEnd(46)} ${r.status}  code=${r.code || "-"}  ${String(r.error || "").slice(0, 48)}`);
check(`all three /client-contacts routes refuse a no-mutation-capability account — ${CONTACTS.length} routes`,
  { probed: 3, refused: 3 }, { probed: 3, refused: auditorRows.filter((r) => r.status === 403).length });
check("every refusal is an AUTHORITY refusal — the family error, and NO environment code",
  { authority: 3, withEnvironmentCode: 0 },
  {
    authority: auditorRows.filter((r) => /permission to manage client contacts/i.test(r.error || "")).length,
    withEnvironmentCode: auditorRows.filter((r) => r.code && /^ODOO_|^ENVIRONMENT_/.test(r.code)).length,
  });

// ── a HOLDER gets past the gate (the gate is not simply closed to everyone) ───────────────────────
const asCfo = client(P1);
check("PRECONDITION — the cfo holder signs in", 200,
  (await asCfo("POST", "/integrations/odoo/signin", { email: "cfo@r30.fixture", password: PW })).status);
const cfoRows = [];
for (const c of CONTACTS) cfoRows.push({ ...c, ...(await asCfo(c.m, c.u, c.b)) });
for (const r of cfoRows) console.log(`  cfo      ${r.m.padEnd(7)}${r.u.padEnd(46)} ${r.status}  code=${r.code || "-"}  ${String(r.error || "").slice(0, 48)}`);
check("a holder is NOT refused on any of the three — it reached the Odoo call and failed THERE (502)",
  { refused403: 0, reachedOdoo: 3 },
  { refused403: cfoRows.filter((r) => r.status === 403).length, reachedOdoo: cfoRows.filter((r) => r.status === 502).length });
check("cfo is exactly the role R-14's assignEmployees choice would have refused — the widening is real",
  false, (PRE_1606_ROLES.find((r) => r.key === "cfo").actions).includes("assignEmployees"));

r1.child.kill();

// ══ RUN 2 — the SAME requests with a production database: environment refusals ════════════════════
const P2 = 5452;
check("port is free before run 2", true, await portFree(P2));
const s2 = seed();
const r2 = boot({ ...s2, port: P2, odooUrl: ODOO_OFF_HOST, db: "production" });
check("run 2 booted", true, await r2.ready);
const asCfo2 = client(P2);
await asCfo2("POST", "/integrations/odoo/signin", { email: "cfo@r30.fixture", password: PW });
const envRows = [];
for (const c of CONTACTS) envRows.push({ ...c, ...(await asCfo2(c.m, c.u, c.b)) });
console.log("");
for (const r of envRows) console.log(`  cfo/env  ${r.m.padEnd(7)}${r.u.padEnd(46)} ${r.status}  code=${r.code || "-"}`);
check("UID 1606b — the environment kill-switch refuses with the SAME 403 but a DISTINGUISHING code",
  { status403: 3, envCode: 3 },
  { status403: envRows.filter((r) => r.status === 403).length, envCode: envRows.filter((r) => r.code === "ODOO_NOT_TEST_DATABASE").length });
// THE ROW THAT MAKES THE POINT: identical method, identical path, identical 403 — and the two runs are
// told apart only by the code. Without it, run 1's authority refusal and run 2's environment refusal are
// the same response, and neither verifies anything.
check("the same request answers 403 in BOTH runs, and only the code separates authority from environment",
  { sameStatus: true, run1Codes: [null, null, null], run2Codes: ["ODOO_NOT_TEST_DATABASE", "ODOO_NOT_TEST_DATABASE", "ODOO_NOT_TEST_DATABASE"] },
  {
    sameStatus: auditorRows.every((r) => r.status === 403) && envRows.every((r) => r.status === 403),
    run1Codes: auditorRows.map((r) => r.code), run2Codes: envRows.map((r) => r.code),
  });
r2.child.kill();

// ══ RUNS 3 & 4 — MUTATION: the gate's mechanism, proven WITHOUT relying on a real hole ════════════
//
// The previous version of this section drove `POST /named-templates` because it was undeclared. It is
// declared now, so those rows started failing — and that exposed the flaw in them: they could only ever
// work WHILE a hole existed. A gate tested only by the holes it happens to have is untested the moment it
// succeeds, which is precisely when it most needs to be trusted.
//
// So a declaration is REMOVED from the table instead, and the gate is measured against the route that
// removal makes undeclared. The subject is `POST /nexora-ai/chat`: it writes no store and touches no
// external service, so a run against it cannot leave anything behind. Restored from a byte copy taken
// beforehand, hash-verified, and the restore is bound to process exit as well as the happy path —
// aborting mid-mutation would leave a hole in the table for the next thing to read.
const SERVER = path.join(APP, "server", "index.js");
const serverOriginal = fs.readFileSync(SERVER);
const serverSha = crypto.createHash("sha256").update(serverOriginal).digest("hex");
const restoreServer = () => fs.writeFileSync(SERVER, serverOriginal);
process.on("exit", restoreServer);
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => { restoreServer(); process.exit(130); });

const DECL = '  ["POST /nexora-ai/chat", unbuiltAuthority()],';
{
  const src = fs.readFileSync(SERVER, "utf8");
  check("the mutation anchor exists exactly once (a silent no-op would make every row below vacuous)",
    1, src.split(DECL).length - 1);
  fs.writeFileSync(SERVER, src.replace(DECL + "\r\n", "").replace(DECL + "\n", ""));
  const after = fs.readFileSync(SERVER, "utf8");
  check("the declaration is really gone from the mutated tree", 0, after.split(DECL).length - 1);
}

// RUN 3 — report mode against the now-undeclared route: named, and still served.
const P3 = 5453;
check("port is free before run 3", true, await portFree(P3));
const s3 = seed();
const r3 = boot({ ...s3, port: P3, odooUrl: ODOO_LOCAL_DEAD });
check("run 3 booted (report mode, one declaration removed)", true, await r3.ready);
check("the boot report now names the route the mutation undeclared",
  true, /WOULD REFUSE \(undeclared\): POST \/nexora-ai\/chat/.test(r3.log()));
check("...and the tally moved by exactly one", true, /declared 84 \(.*\); undeclared 1; stale 0/.test(r3.log()));   // 84 = 85 declared (the role split, round 7 and round 8) less the one removed
const asAuditor3 = client(P3);
await asAuditor3("POST", "/integrations/odoo/signin", { email: "auditor@r30.fixture", password: PW });
const inertHit = await asAuditor3("POST", "/nexora-ai/chat", { message: "r30 report-only probe" });
// REPORT MODE STILL CHANGES NOTHING — but the request no longer reaches the handler. The default-deny on
// staff writes (t1/default-deny-writes) refuses a scoped account's write to any route that is not
// declared, and this run removed the declaration: the mutation above is exactly the "missed guard" that
// backstop exists to catch. This row used to want 200, which encoded that hole as baseline behaviour.
//
// What it protects is unchanged, and it is still measured: the two layers are independent and their
// order is fixed. routeAuthorityAudit is mounted at app level (server/index.js:2927) AHEAD of
// staffScopeDeny (:3064), so a request can only receive SCOPE_FORBIDDEN_WRITE if report mode first called
// next(). That code is therefore POSITIVE proof report mode passed the request on, and
// ROUTE_AUTHORITY_CLASS_MISMATCH here would mean report mode had started enforcing — the regression this
// row exists to catch. The auditor probe is scoped staff on purpose: a firm-wide probe would skip the
// backstop and could not tell the two layers apart.
check("REPORT MODE CHANGED NOTHING: it passed the request on, and the refusal is the write backstop's, not report mode's",
  { status: 403, code: "SCOPE_FORBIDDEN_WRITE" }, { status: inertHit.status, code: inertHit.code });
check("...while the live report recorded the request it would have refused",
  true, /WOULD REFUSE \(undeclared, hit \d+\): POST \/nexora-ai\/chat/.test(r3.log()));
r3.child.kill();

// RUN 4 — the same tree in ENFORCE mode: the gate refuses, and only the undeclared route.
const P4b = 5455;
check("port is free before run 4", true, await portFree(P4b));
const s4 = seed();
const r4b = boot({ ...s4, port: P4b, odooUrl: ODOO_LOCAL_DEAD, mode: "enforce" });
check("run 4 booted in enforce mode", true, await r4b.ready);
check("the boot audit says which mode it is in", true, /mode=enforce/.test(r4b.log()));
const asAuditor4 = client(P4b);
await asAuditor4("POST", "/integrations/odoo/signin", { email: "auditor@r30.fixture", password: PW });
const enforced = await asAuditor4("POST", "/nexora-ai/chat", { message: "r30 enforce probe" });
check("ENFORCE refuses the undeclared route with the structural mismatch code",
  { status: 403, code: "ROUTE_AUTHORITY_CLASS_MISMATCH" }, { status: enforced.status, code: enforced.code });
// Exact measurement is one boot decision. Once the declaration set is incomplete, even a separately
// declared mutation must not run under a partially trusted census.
const declaredUnderEnforce = await asAuditor4("PUT", "/integrations/odoo/named-templates/1", { name: "r30-x" });
check("a declaration-set failure closes every mutating route before its local handler",
  { status: 403, code: "ROUTE_AUTHORITY_CLASS_MISMATCH" },
  { status: declaredUnderEnforce.status, code: declaredUnderEnforce.code });
check("...and the response identifies unavailable authority structure rather than a local capability denial",
  true, /authorization configuration is unavailable/i.test(declaredUnderEnforce.error || ""));
r4b.child.kill();

restoreServer();
check("server/index.js restored BYTE-IDENTICAL (sha256) — the mutation cannot leak into a commit",
  serverSha, crypto.createHash("sha256").update(fs.readFileSync(SERVER)).digest("hex"));

// ── the second boot: the migration is ledgered and does not re-run ───────────────────────────────
const P4 = 5454;
const r4 = boot({ ...s1, port: P4, odooUrl: ODOO_LOCAL_DEAD });
check("a second boot against the SAME store starts", true, await r4.ready);
check("the migration does NOT re-run (ledgered, so an operator's later removal stays removed)",
  false, /UID 1606a: granted manageClientContacts to [1-9]/.test(r4.log()));
r4.child.kill();

console.log(`\n${pass} passed, ${fail} failed  (${pass + fail} assertions)`);
process.exit(fail ? 1 : 0);
