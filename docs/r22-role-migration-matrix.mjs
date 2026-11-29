// R-22 / UID 1528 — the boot migration that drops capability names no longer in the vocabulary.
//
// EXERCISED, NOT READ. This boots the REAL server twice against a seeded temporary DATA_DIR and asserts
// on what it logged and what it wrote, because a migration that has never run is a description of one.
//
// SAFETY, and why each pin is here rather than left to the ambient environment:
//   DATA_DIR    a temp dir seeded with a roles.json shaped like the live one. Never the real store.
//   SESSION_DIR a temp dir. The session store is shared and cookies ignore ports, so an unpinned
//               scratch boot can sign the operator out of the real server.
//   ODOO_URL    pinned to an unreachable local port. NEITHER Odoo host is a sandbox — not the test
//               server and certainly not production — so a scratch boot must never be able to reach one.
//   API_PORT    a high port. PORT is ignored on this path.
//
// Run: node docs/r22-role-migration-matrix.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const APP = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const DEAD = ["approveHrTicket", "createTicket", "updateActionTicket", "syncTicketToOdoo",
  "seeFinancials", "seeInternalNotes", "uploadDocument", "inviteClient"];

// Shaped like the live store: built-in keys, a mix of live and dead names, and one role holding only
// dead ones — so "the role ends up with an empty action list" is exercised rather than assumed away.
const SEED = [
  { key: "admin", label: "Administrator", rank: 0, allowedPages: ["dashboard"], actions: ["manageRoles", "manageMembers", ...DEAD], reviewer: true, canAssign: true, locked: true, protected: true, isCustom: false },
  // Round 7: addLead is retired (the boot now drops it too), so the second live name here is createEngagement.
  { key: "manager", label: "Manager", rank: 2, allowedPages: ["dashboard"], actions: ["assignEmployees", "createEngagement", "createTicket", "seeInternalNotes"], reviewer: true, canAssign: true, locked: false, protected: true, isCustom: false },
  { key: "auditor", label: "Auditor", rank: 3, allowedPages: ["dashboard"], actions: ["updateActionTicket", "uploadDocument"], reviewer: false, canAssign: false, locked: false, protected: true, isCustom: false },
  { key: "employee", label: "Employee", rank: 4, allowedPages: ["dashboard"], actions: ["completeOwnTask"], reviewer: false, canAssign: false, locked: false, protected: true, isCustom: false },
];

const root = fs.mkdtempSync(path.join(os.tmpdir(), "r22-mig-"));
const DATA_DIR = path.join(root, "data");
const SESSION_DIR = path.join(root, "sessions");
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(SESSION_DIR, { recursive: true });
const ROLES = path.join(DATA_DIR, "roles.json");
fs.writeFileSync(ROLES, `${JSON.stringify(SEED, null, 2)}\n`);
// Accounts must exist or the empty-DATA_DIR guard treats this as a fresh store.
fs.writeFileSync(path.join(DATA_DIR, "accounts.json"), "[]\n");

// The ambient environment is a fixture input whether or not anyone intends it to be. Inheriting it
// wholesale booted MSAL with whatever AZURE_* happened to be exported and the process died with
// `invalid_client_credential` BEFORE the migration ran — the harness then reported the migration
// absent, which is true and completely misleading. Cleared explicitly, by name.
const childEnv = () => {
  const e = { ...process.env };
  for (const k of Object.keys(e)) if (/^AZURE_/.test(k) || /^SMTP_/.test(k)) delete e[k];
  return e;
};

const boot = (label) => new Promise((resolve) => {
  const child = spawn(process.execPath, [path.join(APP, "server", "index.js")], {
    cwd: APP,
    env: {
      ...childEnv(),
      DATA_DIR, SESSION_DIR,
      ODOO_URL: loopbackOdooUrl("http://127.0.0.1:1"),           // unreachable on purpose
      ODOO_DB: "none", ODOO_USERNAME: "none", ODOO_API_KEY: "none",
      API_PORT: "5199", PORT: "5199",
      NODE_ENV: "production",
      SESSION_SECRET: "r22-fixture-not-a-real-secret-value-000000",
      // OBVIOUSLY-FAKE, and required: msalClient is constructed unconditionally at module load with
      // `|| ""` fallbacks, and MSAL throws invalid_client_credential on an empty secret — so the server
      // cannot reach the migration, or any other line, without these set to something non-empty. No
      // network call happens at construction. (Found by booting it, not by reading it.)
      AZURE_CLIENT_ID: "00000000-0000-0000-0000-000000000000",
      AZURE_TENANT_ID: "common",
      AZURE_CLIENT_SECRET: "r22-fixture-value-not-a-credential",
      AZURE_REDIRECT_URI: "http://127.0.0.1:5199/auth/callback",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  const done = () => { try { child.kill(); } catch {} resolve(out); };
  child.stdout.on("data", (d) => { out += d; if (/UID 1528/.test(out) && /running on http/.test(out)) done(); });
  child.stderr.on("data", (d) => { out += d; });
  child.on("exit", () => resolve(out));
  setTimeout(done, 25000);
});

const results = [];
const check = (name, want, got) => results.push({ name, want, got, ok: JSON.stringify(want) === JSON.stringify(got) });

const first = await boot("first");
const afterFirst = JSON.parse(fs.readFileSync(ROLES, "utf8"));
const backupsDir = path.join(DATA_DIR, "backups");
const allBackups = fs.existsSync(backupsDir) ? fs.readdirSync(backupsDir) : [];
// Scoped to THIS migration's label. Other migrations back up the same file, so counting everything in
// the directory measured how many migrations ran, not whether this one took its backup.
const backups = allBackups.filter((f) => f.includes("uid1528-unknown-actions"));

// ── the control: the migration must actually have run, or every assertion below is vacuous ──────
check("the migration announced itself on the first boot", true, /\[roles\] UID 1528/.test(first));

// ── what it logged ──────────────────────────────────────────────────────────────────────────────
check("logged the BEFORE state per affected role", true,
  /admin before = \[/.test(first) && /manager before = \[/.test(first) && /auditor before = \[/.test(first));
check("the before-state log names a dropped capability (not just the survivors)", true,
  /admin before = \[[^\]]*approveHrTicket/.test(first));
check("logged which names were dropped, per role", true,
  /admin dropping \d+ unknown name\(s\)/.test(first) && /auditor dropping 2 unknown name\(s\)/.test(first));
check("logged the backup path", true, /UID 1528: backup .+backups/.test(first));
check("logged the post-write re-check as a positive statement", true,
  /re-checked after write — 0 remain/.test(first));

// ── what it wrote ───────────────────────────────────────────────────────────────────────────────
const survivingDead = afterFirst.flatMap((r) => (r.actions || []).filter((a) => DEAD.includes(a)));
check("no dead name survives in roles.json", [], survivingDead);
// A SUBSET, not an exact list: OTHER one-shot migrations in this file also rewrite roles.json — the
// seeded manager comes back holding approveTaskCompletion, patched in from DEFAULT_ROLES by a
// different migration entirely. Asserting an exact array made this harness a test of every migration
// that has ever run, which is not what it is for.
const mgr = afterFirst.find((r) => r.key === "manager")?.actions || [];
check("live capabilities were NOT dropped", true,
  mgr.includes("assignEmployees") && mgr.includes("createEngagement"));   // round 7: was addLead, now retired
check("completeOwnTask survived (held this round by operator decision)", true,
  (afterFirst.find((r) => r.key === "employee")?.actions || []).includes("completeOwnTask"));
check("a role left with nothing keeps an empty array, not undefined", [],
  afterFirst.find((r) => r.key === "auditor")?.actions);

// ── the backup ──────────────────────────────────────────────────────────────────────────────────
check("exactly one backup carries THIS migration's label", 1, backups.length);
const backupBody = backups.length ? JSON.parse(fs.readFileSync(path.join(backupsDir, backups[0]), "utf8")) : [];
const deadInBackup = [...new Set(backupBody.flatMap((r) => (r.actions || []).filter((a) => DEAD.includes(a))))].sort();
// The backup is the record, so it must still hold every dead name the store carried. Asserting the SET
// rather than a hand-computed count: the count was wrong on the first run and a wrong count that
// happens to match would pass.
check("the backup still holds every dropped name (it is the record, so it must)",
  [...DEAD].sort(), deadInBackup);

// ── idempotence, asserted positively ────────────────────────────────────────────────────────────
const second = await boot("second");
check("the second boot states affirmatively that it examined the roles", true,
  /UID 1528: examined \d+ role\(s\) against \d+ assignable name\(s\) — 0 unknown\. Already normalised\./.test(second));
check("the second boot did NOT re-run the drop", false, /dropping \d+ unknown/.test(second));
const backupsAfter = (fs.existsSync(backupsDir) ? fs.readdirSync(backupsDir) : [])
  .filter((f) => f.includes("uid1528-unknown-actions"));
check("the second boot wrote no further backup under this label", backups.length, backupsAfter.length);

fs.rmSync(root, { recursive: true, force: true });

let pass = 0;
for (const r of results) {
  if (r.ok) pass++;
  console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${r.name.padEnd(66)} want=${JSON.stringify(r.want)} got=${JSON.stringify(r.got)}`);
}
console.log(`\n${pass}/${results.length} passed`);
console.log("  Booted the real server twice against a seeded temp DATA_DIR, with SESSION_DIR isolated and");
console.log("  ODOO_URL pinned unreachable. Neither Odoo host was contacted and the real store was untouched.");
process.exit(pass === results.length ? 0 : 1);
