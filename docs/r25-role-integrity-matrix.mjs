// R-25 — role-store integrity: malformed fields (UID 1550), the seed-versus-store holder claim
// (UID 1548), and the leak check that never ran on the success path (UID 1549).
//
// Boots the REAL server against a seeded temp DATA_DIR, with SESSION_DIR isolated (the session store is
// shared and cookies ignore ports — a scratch boot against the real one can sign the operator out) and
// ODOO_URL pinned unreachable, so neither Odoo host is contacted and the live store is never touched.
//
// Every row here fails at fe6f284. Run: node docs/r25-role-integrity-matrix.mjs
//   exit 0 = all pass.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const SERVER = path.join(APP, "server", "index.js");
const DEFAULTS = JSON.parse(fs.readFileSync(path.join(APP, "server", "data", "roles.json"), "utf8"));

const rows = [];
function check(name, want, got, note = "") {
  const ok = JSON.stringify(want) === JSON.stringify(got);
  rows.push(ok);
  const w = JSON.stringify(want), g = JSON.stringify(got);
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name.padEnd(74)} want=${w.padEnd(12)} got=${g}${note ? "  " + note : ""}`);
  return ok;
}

let PORT = 5400;
function boot(DATA_DIR, SESSION_DIR) {
  const port = PORT++;
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^AZURE_/.test(k) || /^SMTP_/.test(k)) delete env[k];
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [SERVER], {
      cwd: APP,
      env: { ...env, DATA_DIR, SESSION_DIR,
        ODOO_URL: loopbackOdooUrl("http://127.0.0.1:1"), ODOO_DB: "none", ODOO_USERNAME: "none", ODOO_API_KEY: "none",
        API_PORT: String(port), PORT: String(port), NODE_ENV: "production",
        SESSION_SECRET: "r25-fixture-not-a-real-secret-000000000000",
        AZURE_CLIENT_ID: "00000000-0000-0000-0000-000000000000", AZURE_TENANT_ID: "common",
        AZURE_CLIENT_SECRET: "r25-fixture-value-not-a-credential",
        AZURE_REDIRECT_URI: `http://127.0.0.1:${port}/auth/callback` },
      stdio: ["ignore", "pipe", "pipe"] });
    let out = ""; let settled = false; let listened = false;
    const fin = (code) => { if (settled) return; settled = true; try { child.kill(); } catch {} resolve({ out, code, listened }); };
    child.stdout.on("data", (d) => { out += d; if (/running on http/.test(out)) { listened = true; setTimeout(() => fin(null), 300); } });
    child.stderr.on("data", (d) => { out += d; });
    child.on("exit", (code) => fin(code));
    setTimeout(() => fin(null), 30000);
  });
}

function seedStore(mutate) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "r25-"));
  const DATA_DIR = path.join(root, "data");
  const SESSION_DIR = path.join(root, "sessions");
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(SESSION_DIR, { recursive: true });
  fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), "[]\n");
  const seed = JSON.parse(JSON.stringify(DEFAULTS));
  mutate(seed);
  fs.writeFileSync(path.join(DATA_DIR, "roles.json"), `${JSON.stringify(seed, null, 2)}\n`);
  return { root, DATA_DIR, SESSION_DIR };
}
const storeAt = (DATA_DIR) => JSON.parse(fs.readFileSync(path.join(DATA_DIR, "roles.json"), "utf8"));
const holdersOf = (store, cap) => store.filter((r) => (r.actions || []).includes(cap)).map((r) => r.key).sort();

console.log("=== R-25 role-store integrity ===\n");

// ── UID 1550 — a malformed array field must not crash the boot ───────────────────────────────────
console.log("UID 1550  a malformed `actions` crashes fe6f284; it must not crash here");
for (const [label, field, bad] of [
  ["a bare string", "actions", "manageRoles"],
  ["an object", "actions", { manageRoles: true }],
  ["a bare string", "allowedPages", "dashboard"],
]) {
  const s = seedStore((seed) => { seed.find((r) => r.key === "manager")[field] = bad; });
  const r = await boot(s.DATA_DIR, s.SESSION_DIR);
  check(`${field} = ${label}: the server reaches listen`, true, r.listened);
  check(`${field} = ${label}: it is named, not thrown through`, true,
    /UID 1550: \d+ malformed array field\(s\)/.test(r.out) && /manager\.\w+/.test(r.out));
  check(`${field} = ${label}: no uncaught TypeError`, false, /TypeError/.test(r.out));
  // Fail CLOSED: the malformed value grants nothing. Asserted as "an array, and nothing derived from
  // the bad value" rather than "empty" — a later migration may legitimately re-add a DEFAULT entry
  // (2026-07-manager-lost puts the `lost` page back), and that is a default being restored, not the
  // malformed value surviving. The failure mode this rules out is a string spread into characters.
  const victim = storeAt(s.DATA_DIR).find((x) => x.key === "manager");
  const val = victim[field];
  check(`${field} = ${label}: it becomes an ARRAY with no remnant of the bad value`, true,
    Array.isArray(val) && !val.includes(bad) && val.every((e) => typeof e === "string" && e.length > 1),
    `[${(Array.isArray(val) ? val : [String(val)]).join(", ")}]`);
  // the ORIGINAL is preserved — normalising must not turn a typo into permanent capability loss
  const backups = fs.existsSync(path.join(s.DATA_DIR, "backups")) ? fs.readdirSync(path.join(s.DATA_DIR, "backups")) : [];
  check(`${field} = ${label}: the original file is backed up before any write`, true,
    backups.some((f) => f.includes("uid1550-malformed-array-field")), `[${backups.length} backup file(s)]`);
  fs.rmSync(s.root, { recursive: true, force: true });
}

// a well-formed store must NOT trip the guard — otherwise the rows above prove nothing
{
  const s = seedStore(() => {});
  const r = await boot(s.DATA_DIR, s.SESSION_DIR);
  check("CONTROL: a well-formed store reports NO malformed field", false, /UID 1550: \d+ malformed/.test(r.out));
  check("CONTROL: and it still reaches listen", true, r.listened);
  fs.rmSync(s.root, { recursive: true, force: true });
}

// ── UID 1548 — the holder set on a LIVE pre-existing store, not on the seed ──────────────────────
console.log("\nUID 1548  the holder equality is a property of the BOOTED store, not of DEFAULT_ROLES");
{
  // A real pre-existing store: it carries createEngagement and has never heard of runFirmWideJobs.
  const s = seedStore((seed) => seed.forEach((r) => {
    if (Array.isArray(r.actions)) r.actions = r.actions.filter((a) => a !== "runFirmWideJobs");
  }));
  const before = storeAt(s.DATA_DIR);
  check("CONTROL: the seeded store is PRE-migration (no runFirmWideJobs anywhere)", [], holdersOf(before, "runFirmWideJobs"));
  check("CONTROL: and it does carry createEngagement holders", true, holdersOf(before, "createEngagement").length >= 3);
  const r = await boot(s.DATA_DIR, s.SESSION_DIR);
  const after = storeAt(s.DATA_DIR);
  check("after boot, the LIVE store's holders match (excl. admin/ceo, which hold everything)",
    holdersOf(after, "createEngagement").filter((k) => !["admin", "ceo"].includes(k)),
    holdersOf(after, "runFirmWideJobs").filter((k) => !["admin", "ceo"].includes(k)));
  check("and the round's five are the holders", ["admin", "ceo", "coo", "hr_head", "manager"], holdersOf(after, "runFirmWideJobs"));
  check("the migration's affirmative line is present", true, /UID 1528:/.test(r.out));
  fs.rmSync(s.root, { recursive: true, force: true });
}

// ── UID 1548 — a CUSTOM position breaking the equality must be REPORTED ──────────────────────────
console.log("\nUID 1548  a custom position reaching scanClosings() without createEngagement is reported");
{
  const s = seedStore((seed) => seed.push({
    key: "jobs_only", label: "Jobs Only", rank: 3, allowedPages: ["dashboard"],
    // Round 7: addLead is retired, so the position's other (surviving) capability is manageClientContacts.
    actions: ["manageClientContacts", "runFirmWideJobs"], reviewer: false, canAssign: false,
    locked: false, protected: false, isCustom: true }));
  await boot(s.DATA_DIR, s.SESSION_DIR);          // boot 1
  const r2 = await boot(s.DATA_DIR, s.SESSION_DIR); // boot 2 — the success path
  check("CONTROL: the custom position survives both boots (the check must not 'fix' it silently)",
    true, storeAt(s.DATA_DIR).some((x) => x.key === "jobs_only" && (x.actions || []).includes("runFirmWideJobs")));
  check("boot 2 REPORTS it, naming the position and both capabilities", true,
    /UID 1549:/.test(r2.out) && /jobs_only/.test(r2.out) && /runFirmWideJobs/.test(r2.out) && /createEngagement/.test(r2.out));
  check("boot 2 does NOT print the clean full-access line over it", false, /0 full-access drift/.test(r2.out));
  check("it is identified as custom — the population warnRoleDrift skips", true, /jobs_only \(custom\)/.test(r2.out));
  fs.rmSync(s.root, { recursive: true, force: true });
}

// ── UID 1549 — the check runs on the SUCCESS path, and a healthy store still passes ──────────────
console.log("\nUID 1549  the integrity check covers the nothing-to-repair path");
{
  const s = seedStore(() => {});
  await boot(s.DATA_DIR, s.SESSION_DIR);          // boot 1 normalises
  const r2 = await boot(s.DATA_DIR, s.SESSION_DIR); // boot 2 takes the early-return success path
  check("MUST-PASS: a healthy store still prints the affirmative line", true, /0 full-access drift/.test(r2.out));
  check("and the line now states the disk re-read, not an in-memory re-check", true,
    /re-read from disk|integrity re-read from disk/.test(r2.out));
  check("no integrity finding on a healthy store", false, /UID 1549: \w+ holds/.test(r2.out));
  check("CONTROL: boot 2 really took the nothing-to-repair path", true, /Already normalised/.test(r2.out));
  fs.rmSync(s.root, { recursive: true, force: true });
}

// ── UID 1549 — a legitimate operator grant must NOT be reported as a leak ────────────────────────
console.log("\nUID 1549  granting an off-by-default capability to an ordinary position is SUPPORTED");
{
  // resetPassword is in GRANTABLE_CAPABILITIES: an operator may grant it to a position deliberately.
  // Only an INHERENT hold on admin/ceo is wrong. Reporting the legitimate case would be a false alarm,
  // and a check that cries wolf is how a real finding gets waved through.
  const s = seedStore((seed) => seed.find((r) => r.key === "manager").actions.push("resetPassword"));
  await boot(s.DATA_DIR, s.SESSION_DIR);
  const r2 = await boot(s.DATA_DIR, s.SESSION_DIR);
  check("a granted resetPassword on `manager` survives (not stripped)", true,
    (storeAt(s.DATA_DIR).find((x) => x.key === "manager").actions || []).includes("resetPassword"));
  check("and it is NOT reported as an integrity finding", false, /UID 1549: manager holds/.test(r2.out));
  fs.rmSync(s.root, { recursive: true, force: true });
}

const passed = rows.filter(Boolean).length;
console.log(`\n${passed}/${rows.length} passed`);
console.log("  Booted the real server against seeded temp DATA_DIRs, SESSION_DIR isolated and ODOO_URL");
console.log("  pinned unreachable. Neither Odoo host was contacted and the real store was untouched.");
process.exit(passed === rows.length ? 0 : 1);
