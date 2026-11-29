// R-30 / UID 1450 — PHASE 1, the failing state PROVEN rather than read.
//
// r30-router-authority-matrix.mjs computes, from the router and the parser, that three mutating routes
// are reachable with no authority check of any kind. That is a code-read. This drives them over the
// wire with a real signed-in ZERO-CAPABILITY staff account and asserts they answer 200 — and that the
// write LANDED, because a 200 that wrote nothing is a weaker claim than it looks.
//
// THE SUBJECT is `auditor`: the only built-in staff position seeded with `actions: []`. Not `employee`,
// which carries completeOwnTask and would leave "but it holds something" available as an explanation.
//
// THE CONTROLS ARE THE POINT. Every row here would also pass in an environment where everything
// answers 200 — a broken fixture, an unauthenticated session silently accepted, a server that never
// booted and a stale one answering instead. So the file asserts, in the same run:
//   · the port was FREE before boot (an identical result from a stale process is the trap this project
//     has already hit: kill by port-owning PID, and read the boot log rather than assuming);
//   · sign-in SUCCEEDS (which also detects password-scheme drift, since the seed hashes with scrypt
//     the way the server does — if that ever diverges this row goes red instead of every probe 401ing
//     and reading as "gated");
//   · the subject holds zero capabilities READ OFF THE LIVE STORE after boot, not off DEFAULT_ROLES —
//     the code's role defaults and the live role store are different populations;
//   · three routes that ARE gated answer 403 to the same session on the same boot.
// If the environment were uniformly permissive, the 403 rows fail. If it were uniformly hostile, the
// sign-in row fails. Neither direction can produce a green run.
//
// SAFETY: DATA_DIR / SESSION_DIR temp; ODOO_URL pinned unreachable (NEITHER Odoo host is a sandbox);
// AZURE_* obviously fake and required (msalClient is built at module load); every R12_/R14_ disable
// flag deleted BY NAME, because a disable flag inherited from the ambient environment would switch off
// the very gates the control rows depend on.
//
// Run: node docs/r30-residue-reachability.mjs
import fs from "node:fs";
import os from "node:os";
import net from "node:net";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 5411;
const BASE = `http://127.0.0.1:${PORT}`;
const PW = "r30-fixture-password-not-a-credential";

let pass = 0, fail = 0;
const rows = [];
function check(label, want, got) {
  const ok = JSON.stringify(want) === JSON.stringify(got);
  ok ? pass++ : fail++;
  rows.push({ ok, label });
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) console.log(`      want ${JSON.stringify(want)}\n      got  ${JSON.stringify(got)}`);
}

// Same construction the server verifies against (salt:scrypt-64). Sign-in is asserted below, so a
// divergence surfaces as a failed precondition rather than as silent 401s that read like refusals.
const hash = (pw) => { const salt = crypto.randomBytes(16).toString("hex"); return `${salt}:${crypto.scryptSync(pw, salt, 64).toString("hex")}`; };

const portFree = () => new Promise((resolve) => {
  const s = net.createConnection({ host: "127.0.0.1", port: PORT });
  s.on("connect", () => { s.destroy(); resolve(false); });
  s.on("error", () => resolve(true));
  setTimeout(() => { s.destroy(); resolve(true); }, 800);
});

// ── seed ─────────────────────────────────────────────────────────────────────────────────────────
const root = fs.mkdtempSync(path.join(os.tmpdir(), "r30-reach-"));
const DATA_DIR = path.join(root, "data");
const SESSION_DIR = path.join(root, "sessions");
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(SESSION_DIR, { recursive: true });

const acct = (id, email, roleKey) => ({
  id, name: `R30 ${roleKey}`, email, role: roleKey, roleKey,
  allowedPages: null, clientId: null, portalCategories: null,
  status: "active", inviteToken: null, passwordHash: hash(PW),
  createdAt: new Date("2026-08-12T00:00:00Z").toISOString(), invitedBy: "r30-fixture",
});
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), JSON.stringify([
  acct("r30-auditor", "auditor@r30.fixture", "auditor"),
], null, 2));
// NO notifications.json is seeded, deliberately. An earlier version of this fixture wrote one and then
// asserted against it — but `notifications` is `const notifications = []`, in-memory, never read from
// disk. Seeding a file the server does not open, and asserting on it, is a green row that measures its
// own input. Left absent so nothing here can look like a store the server consults.
// A template must already exist, or the PUT control would 404 before its capability gate and the row
// would pass for the wrong reason.
fs.writeFileSync(path.join(DATA_DIR, "named-templates.json"), JSON.stringify([
  { id: 1, name: "r30-seed-template", stages: {}, defaultForManagerId: null, createdAt: new Date("2026-08-12T00:00:00Z").toISOString() },
], null, 2));

// ── boot ─────────────────────────────────────────────────────────────────────────────────────────
check("the port was FREE before boot (no stale process answering in its place)", true, await portFree());

const env = { ...process.env };
for (const k of Object.keys(env)) {
  if (/^AZURE_/.test(k) || /^SMTP_/.test(k) || /^R1[234]_/.test(k) || /^ADMIN_/.test(k)) delete env[k];
}
const child = spawn(process.execPath, [path.join(APP, "server", "index.js")], {
  cwd: APP,
  env: {
    ...env,
    DATA_DIR, SESSION_DIR,
    ODOO_URL: loopbackOdooUrl("http://127.0.0.1:1"), ODOO_DB: "none", ODOO_USERNAME: "none", ODOO_API_KEY: "none",
    API_PORT: String(PORT),
    // NOT production, deliberately: in production the session cookie is `secure`, so it is never sent
    // over http and every probe would arrive unauthenticated — 401 everywhere, reading as "gated".
    NODE_ENV: "test",
    SESSION_SECRET: "r30-fixture-not-a-real-secret-000000",
    AZURE_CLIENT_ID: "00000000-0000-0000-0000-000000000000",
    AZURE_TENANT_ID: "common",
    AZURE_CLIENT_SECRET: "r30-fixture-value-not-a-credential",
    AZURE_REDIRECT_URI: `${BASE}/auth/callback`,
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
child.stdout.on("data", (d) => { log += d; });
child.stderr.on("data", (d) => { log += d; });

const booted = await new Promise((resolve) => {
  const t = setTimeout(() => resolve(false), 20000);
  const tick = setInterval(() => {
    if (/running on http/.test(log)) { clearTimeout(t); clearInterval(tick); resolve(true); }
  }, 100);
  child.on("exit", () => { clearTimeout(t); clearInterval(tick); resolve(false); });
});
check("the server booted and said so (read off ITS log, not inferred from a successful request)", true, booted);
check("the boot log shows no EADDRINUSE", false, /EADDRINUSE|failed to start/i.test(log));
if (!booted) {
  console.log(`\n--- boot log ---\n${log.slice(-3000)}`);
  try { child.kill(); } catch { /* already gone */ }
  process.exit(1);
}

// ── the subject really is zero-capability, read off the LIVE store ───────────────────────────────
const liveRoles = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "roles.json"), "utf8"));
const auditorRole = liveRoles.find((r) => r.key === "auditor");
check("the subject position exists in the LIVE role store (not just in DEFAULT_ROLES)", true, Boolean(auditorRole));
check("the subject holds ZERO capabilities in the live store — the count, with the predicate",
  { actions: 0 }, { actions: (auditorRole?.actions || []).length });

// ── session ──────────────────────────────────────────────────────────────────────────────────────
let cookie = "";
async function call(method, url, body) {
  const res = await fetch(`${BASE}${url}`, {
    method,
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const set = res.headers.getSetCookie?.() || [];
  if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
  let payload = null;
  try { payload = await res.json(); } catch { payload = null; }
  return { status: res.status, payload };
}

const signin = await call("POST", "/integrations/odoo/signin", { email: "auditor@r30.fixture", password: PW });
check("PRECONDITION — the zero-capability subject can sign in (also detects password-scheme drift)",
  200, signin.status);
check("PRECONDITION — the session is real: /me returns the subject",
  { status: 200, roleKey: "auditor" },
  { status: (await call("GET", "/integrations/odoo/me")).status, roleKey: signin.payload?.account?.roleKey ?? null });

// ── CONTROLS — routes that ARE capability-gated must refuse this same session ─────────────────────
// THE STATUS CODE IS NOT ENOUGH, and this file learned that from its own first run. The original third
// control was `PATCH /tasks/:id/assign`, which is genuinely gated on assignEmployees — and it answered
// 403 "Write operations are only permitted on the test server", i.e. rejectNonTestServerWrite fired
// FIRST. The row went green while proving nothing about the capability model: a control that passes for
// the wrong reason is a control that has stopped controlling. Every control now asserts the refusal
// carries an AUTHORITY message and specifically NOT the environment one, and the two Odoo-touching
// members are replaced by two that refuse in the OUTER MATCHER TABLE, upstream of any handler — which
// also exercises that table over the wire rather than only through the synthetic middleware probe.
const ENV_REFUSAL = /only permitted on the test server|connection is read-only/i;
const AUTHORITY_REFUSAL = /do not have permission|Not available for/i;
const controls = [
  { m: "PUT", u: "/integrations/odoo/named-templates/1", b: { name: "r30-control" }, cap: "createEngagement", where: "handler" },
  { m: "PUT", u: "/integrations/odoo/email-config", b: { host: "smtp.example.invalid" }, cap: "manageIntegrations", where: "handler" },
  { m: "POST", u: "/integrations/odoo/roles", b: { key: "r30-control", label: "R30" }, cap: "manageRoles", where: "matcher table" },
  { m: "DELETE", u: "/integrations/odoo/accounts/r30-auditor", b: undefined, cap: "manageMembers", where: "matcher table" },
];
const controlResults = [];
for (const c of controls) {
  const r = await call(c.m, c.u, c.b);
  const msg = String(r.payload?.error || "");
  controlResults.push({ ...c, status: r.status, error: msg, authority: AUTHORITY_REFUSAL.test(msg), env: ENV_REFUSAL.test(msg) });
  console.log(`  control  ${c.m} ${c.u} -> ${r.status}  [${c.where}]  ${msg.slice(0, 58)}`);
}
check(`CONTROL — every capability-gated route refuses this session with 403 — ${controls.length} routes`,
  { probed: controls.length, refused: controls.length },
  { probed: controls.length, refused: controlResults.filter((r) => r.status === 403).length });
check(`CONTROL — every refusal is an AUTHORITY refusal, none is the environment kill-switch wearing 403`,
  { authority: controls.length, environment: 0 },
  { authority: controlResults.filter((r) => r.authority).length, environment: controlResults.filter((r) => r.env).length });
check(`CONTROL — the outer matcher table is exercised over the wire, not only synthetically`,
  { matcherControls: 2, refusedByMatcher: 2 },
  {
    matcherControls: controls.filter((c) => c.where === "matcher table").length,
    refusedByMatcher: controlResults.filter((r) => r.where === "matcher table" && r.status === 403 && r.authority).length,
  });

// ── THE THREE ROUTES, NOW THAT THEY ARE DECIDED ──────────────────────────────────────────────────
//
// WHAT THIS FILE MEASURED WHEN IT WAS WRITTEN, and the reason it exists: all three answered 200 to this
// same zero-capability `auditor` session, and the named-templates write was read back out of the store.
// That was the failing state, proven rather than read. Two are now closed, so the rows below assert the
// CLOSED state — a harness kept asserting a hole after the hole is fixed is a harness that will be
// deleted rather than believed. The historical figures stay in this comment because the fix is only
// meaningful against them.
//
//   POST /named-templates      200 + write landed  ->  403, createEngagement          (R-31)
//   POST /notifications/read   200, marked ALL     ->  200, scoped to your own tray   (R-31)
//   POST /nexora-ai/chat       200                 ->  200, declared `unbuilt`        (named exception)
const claims = [
  { m: "POST", u: "/integrations/odoo/named-templates", b: { name: "r30-proof-of-reachability" }, want: 403, what: "now gated on createEngagement" },
  { m: "POST", u: "/integrations/odoo/notifications/read", b: {}, want: 200, what: "accepted, but scoped — see the rows below" },
  { m: "POST", u: "/nexora-ai/chat", b: { message: "r30 probe" }, want: 200, what: "the `unbuilt` named exception: a local stub" },
];
const claimResults = [];
console.log("");
for (const c of claims) {
  const r = await call(c.m, c.u, c.b);
  claimResults.push({ ...c, status: r.status, error: r.payload?.error || null, payload: r.payload });
  console.log(`  ${c.m.padEnd(5)} ${c.u.padEnd(46)} ${r.status} (want ${c.want})  ${c.what}`);
}
check(`each route answers as its decision requires — asserted per route, not as a tally`,
  claims.map((c) => `${c.u} ${c.want}`),
  claimResults.map((r) => `${r.u} ${r.status}`));
check("the named-templates refusal is an AUTHORITY refusal, not the environment kill-switch",
  { authority: true, envCode: null },
  {
    authority: /permission to change service templates/i.test(claimResults[0].error || ""),
    envCode: claimResults[0].payload?.code ?? null,
  });

// ── and the write did NOT land — a 403 that still wrote is the failure a gate exists to prevent ───
const templatesAfter = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "named-templates.json"), "utf8"));
check("the REFUSED write did not reach the store (a 403 that still wrote would be the real defect)",
  false, templatesAfter.some((t) => t.name === "r30-proof-of-reachability"));
check("the seeded template is untouched — the refusal changed nothing at all",
  true, templatesAfter.some((t) => t.name === "r30-seed-template"));

// ── notifications/read: WHAT THIS FIXTURE CAN AND CANNOT ESTABLISH ───────────────────────────────
//
// `notifications` is `const notifications = []` — an IN-MEMORY list, never loaded from disk and never
// written to it. The first version of this section seeded `DATA_DIR/notifications.json` and then asserted
// the entry was still unread there. That row PASSED, and it was VACUOUS: it read the fixture's own seed
// file, which the server never opens. A green row measuring nothing but my own input file is the exact
// failure this file's controls exist to prevent, so it is deleted rather than weakened.
//
// Creating a real notification requires a route that pushes one, and every such route goes through Odoo.
// So the SCOPE'S BEHAVIOUR IS NOT EXERCISED HERE. What is asserted instead:
//   · both callers are ACCEPTED (200) and report zero marked against an empty list — which is the honest
//     reading of an empty list, and is asserted as such rather than dressed up as a scope result;
//   · the route's decision is STRUCTURALLY the read decision — same function, one authority.
const readAsAuditor = claimResults[1].payload || {};
check("the route now reports what it did, rather than answering a bare ok",
  { hasMarked: true, hasWithheld: true },
  { hasMarked: typeof readAsAuditor.marked === "number", hasWithheld: typeof readAsAuditor.withheld === "number" });
check("on an EMPTY in-memory list both counts are zero — stated as an empty-list result, not as a scope proof",
  { marked: 0, withheld: 0 }, { marked: readAsAuditor.marked, withheld: readAsAuditor.withheld });

// THE STRUCTURAL ROW, which is what actually holds the scope in place. The write gate must be the READ
// gate: one function, consulted by both. A second copy of an audience rule drifts permissively, and the
// behavioural row that would catch that cannot run here.
const SERVER_SRC = fs.readFileSync(path.join(APP, "server", "index.js"), "utf8");
const addressedToCalls = (SERVER_SRC.match(/notificationAddressedTo\s*\(/g) || []).length;
check("ONE audience predicate exists, and both the GET and the read-marking route call it — count asserted",
  { definition: 1, callSites: 2 },
  {
    definition: (SERVER_SRC.match(/function notificationAddressedTo\s*\(/g) || []).length,
    callSites: addressedToCalls - (SERVER_SRC.match(/function notificationAddressedTo\s*\(/g) || []).length,
  });
check("the read-marking route no longer contains an inline audience rule of its own",
  false, /notifications\.forEach\(\(n\) => \{ if \(!ids \|\| ids\.includes\(n\.id\)\) n\.read = true; \}\)/.test(SERVER_SRC));
check("LIMIT — notifications are in-memory only, so this fixture cannot create one to exercise the scope",
  { persisted: false },
  { persisted: /NOTIFICATIONS_PATH|saveNotifications/.test(SERVER_SRC) });

// ── stated limit, asserted rather than described ─────────────────────────────────────────────────
// The other three no-capability routes (POST/DELETE client-contacts, PATCH tasks/:id/recurrence) all
// write res.partner or project.task through Odoo. rejectNonTestServerWrite answers 403 whenever
// ODOO_URL is not the test host — so against a safely-unreachable Odoo they refuse for an ENVIRONMENT
// reason wearing an authority reason's status code. They are NOT exercised here, and this row exists so
// that limit is a measured fact in the output rather than a sentence in a document.
const envRefusal = await call("POST", "/integrations/odoo/client-contacts", { name: "r30-should-not-reach-odoo" });
check("LIMIT — the Odoo-dependent routes refuse for an ENVIRONMENT reason, so this fixture cannot judge them",
  { status: 403, environmentNotAuthority: true },
  { status: envRefusal.status, environmentNotAuthority: /only permitted on the test server/i.test(envRefusal.payload?.error || "") });

try { child.kill(); } catch { /* already gone */ }
console.log(`\n${pass} passed, ${fail} failed  (${pass + fail} assertions)`);
console.log(`fixture data left at ${root}`);
process.exit(fail ? 1 : 0);
