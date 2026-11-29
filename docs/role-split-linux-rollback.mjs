// ROLE SPLIT — THE ROLLBACK, ON LINUX (the operator's condition before the live rehearsal: "One rollback test depends on
// how Windows handles files, and the server runs Linux. Run it on Linux ... and show it actually restores the data.")
//
// Runs INSIDE Linux as a NON-ROOT user (root ignores file permissions, which would make every trigger here vacuous),
// on the machine's own filesystem (not a Windows bind mount, whose permission semantics are not Linux's). It refuses
// to run otherwise. The tree to test is RSX_TREE (default: the folder above this file). Odoo is a dead loopback port;
// run the container with --network none.
//
// Why a new trigger: the Windows row made accounts.json read-only. The apply writes the account store ATOMICALLY
// (temp file + rename), and on Linux rename(2) replaces a read-only file whenever the FOLDER is writable, so that
// trigger never fires on Linux (L4 shows it). The Linux-real failure of an atomic write is a folder that refuses new
// files: L1 makes the data folder read-only (its backups folder stays writable, so the verified backups can be taken).
//
// Run (from Windows, with Docker Desktop; the n8nio/n8n image is Alpine Linux with node 22 and a non-root user 'node'):
//   MSYS_NO_PATHCONV=1 docker run --rm --network none -u node -v "D:/r48-roles:/src:ro" --entrypoint sh n8nio/n8n:latest \n//     -c 'set -e; mkdir -p /tmp/app; cd /src; cp -r server shared docs package.json node_modules /tmp/app/; cd /tmp/app;
//         node docs/role-split-linux-rollback.mjs'
//   The source is mounted READ-ONLY and copied onto the container's own filesystem before anything runs.
//
// PREDICTIONS (written before the first run):
//   C0  control: running as a non-root user, a write to a 0444 file is refused (EACCES), so permissions are enforced.
//   L0  control: a fresh store, plan then apply: "APPLIED", the ledger records it, 24 accounts on their position rows.
//   L1  data folder 0555 (backups folder writable, both stores writable in place): the role store is written in place,
//       the account store's atomic write cannot create its temp file -> "FAILED and ROLLED BACK (the account store
//       could not be written): accounts.json unchanged, roles.json restored". Both stores byte-identical (sha256) to
//       their pre-images; no positionKey on disk; no position row; ledger without the id. Folder restored to 0755,
//       the next boot plans cleanly with the SAME hash, and an apply then works.
//   L2  roles.json 0444: the role store write fails first -> "FAILED and ROLLED BACK (the role store could not be
//       written): accounts.json unchanged, roles.json unchanged". Stores byte-identical; ledger without the id.
//   L3  the re-read differs (an account's status carries U+202E, which the save neutralises): BOTH stores were written,
//       then "FAILED and ROLLED BACK (the re-read differs ...): accounts.json restored, roles.json restored". Stores
//       byte-identical to their pre-images (the U+202E is back); ledger without the id.
//   L4  the Windows trigger on Linux: accounts.json 0444 in a writable folder -> the apply SUCCEEDS ("APPLIED"): the
//       rename replaces the read-only file. Recorded as a fact about Linux, not a defect.
// MISSES: none. Run 1 (n8nio/n8n image: Alpine Linux, node 22.21.0, uid 1000, --network none, the tree copied onto the
//   container's filesystem): 7/7 as predicted. The printed FAILED line was cut at its first full stop; widened to the
//   whole line (display only, the grading regexes were already on the whole line) and re-run: 7/7.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TREE = path.resolve(process.env.RSX_TREE || path.join(HERE, ".."));
const PORT = Number(process.env.RSX_PORT || 6060);
const ORIGIN = `http://127.0.0.1:${PORT}`;
if (process.platform !== "linux") { console.error(`REFUSED: this is ${process.platform}; this harness proves Linux behaviour and runs only on Linux`); process.exit(2); }
if (typeof process.getuid === "function" && process.getuid() === 0) { console.error("REFUSED: running as root, which ignores file permissions; run as a normal user"); process.exit(2); }

const FAKE = (w) => `fake-${w}-${crypto.randomBytes(9).toString("hex")}`;
const LEDGER = ["2026-07-add-managemembers-capability", "2026-07-add-senior-role", "2026-07-declare-stage-phases",
  "2026-07-drop-dead-page-keys", "2026-07-drop-stored-clientname", "2026-07-manager-lost", "2026-07-remove-odoo-admin-role",
  "2026-07-revalidate-stage-phase-pins", "2026-07-role-rank-hierarchy", "2026-08-add-manageclientcontacts-capability",
  "2026-08-add-runfirmwidejobs-capability", "seed-project-managers-from-engagements"];
const K = 1, B = 2;
const acct = (id, name, companyId, position, roleKey, roleTemplateKey, extra = {}) => ({ id, name, email: `l${id}@linux.example.test`,
  companyId, position, role: position, roleKey, roleTemplateKey, capabilities: [], capabilityOverrides: { allow: [], deny: [] },
  status: "active", rosterListed: true, passwordHash: null, createdAt: "2026-09-22T00:00:00.000Z", ...extra });
const ROSTER = () => [
  acct(1, "Linux Administrator", null, "Administrator", "admin", "administrator", { rosterListed: false }),
  acct(2, "Evander Ashdown", K, "Operations Manager - Audit & Tax", "operations", "operations_manager"),
  ...["Abner Rowan Thackeray", "Mortimer Abernathy", "Alder Arden", "Anselm Garrick"].map((n, i) => acct(3 + i, n, K, "Sr. Tax Associate", "senior", "staff_senior")),
  ...["Harlan Ingram", "Malcolm Easton", "Acton Alcott", "Abner Aubrey Adair"].map((n, i) => acct(7 + i, n, K, "Tax Associate", "employee", "staff_basic")),
  ...["Abbot Ashby", "Marlow Mercer"].map((n, i) => acct(11 + i, n, K, "Jr. Tax Associate", "employee", "staff_basic")),
  acct(13, "Hester Hartley", K, "Tax Supervisor", "manager", "staff_oversight"),
  acct(14, "Alder Fenwick", K, "Tax Manager", "manager", "staff_oversight"),
  acct(15, "Monique Whitlock", K, "Business Operations Executive", "operations", "business_operations"),
  acct(16, "Dormant Account", null, "HR Head", "hr_head", "partnerships_operations", { rosterListed: false }),
  acct(17, "Dorrit Kestrel", K, "Head of Partnerships & Operations", "coo", "partnerships_operations"),
  acct(18, "Halden Kestrel", K, "Managing Partner", "ceo", "company_ceo"),
  ...["Kester Oakes", "Malcolm Ellery", "Amory Ainsley"].map((n, i) => acct(19 + i, n, B, "Sr. Accountant", "senior", "staff_senior")),
  acct(22, "Mirabel Hollins", B, "Accountant", "employee", "staff_basic"),
  acct(23, "Marisa Merriweather", B, "Accountant", "employee", "staff_basic"),
  acct(24, "Naylor Ebdon", B, "Junior Accountant", "employee", "staff_basic", { status: "invited" }),
  acct(26, "Marisande Somerset", K, "Sr. Executive - Strategic Partnerships & Executive Office", "operations", "crm_executive"),
  acct(27, "Odile Ellsworth", B, "Sr. Executive - Strategic Partnerships", "operations", "crm_executive"),
];

const sha = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const rows = [];
const check = (row, what, want, got, ok, note = "") => {
  rows.push({ row, ok: Boolean(ok) });
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${row.padEnd(4)} ${what}\n        want ${want}\n        got  ${got}${note ? `\n        note ${note}` : ""}`);
};

function seed() {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "rs-linux-"));
  const data = path.join(scratch, "data"); const sessions = path.join(scratch, "sessions");
  fs.mkdirSync(path.join(data, "backups"), { recursive: true }); fs.mkdirSync(sessions, { recursive: true });
  const fixture = JSON.parse(fs.readFileSync(path.join(TREE, "docs/fixtures/settings-admin-only-live-roles-2026-09-19.json"), "utf8"));
  const accounts = ROSTER();
  fs.writeFileSync(path.join(data, "accounts.json"), JSON.stringify(accounts, null, 1));
  fs.writeFileSync(path.join(data, "roles.json"), JSON.stringify(fixture.roles || fixture, null, 1));
  fs.writeFileSync(path.join(data, "role-migrations.json"), JSON.stringify(LEDGER));
  fs.writeFileSync(path.join(data, "account-sequence.json"), JSON.stringify({ highWater: 40 }));
  fs.writeFileSync(path.join(data, "notifications.json"), "[]");
  fs.writeFileSync(path.join(data, "audit-log.json"), "[]");
  const people = accounts.filter((a) => a.companyId && a.roleKey !== "admin" && a.roleKey !== "client")
    .map((a) => ({ name: a.name, email: a.email, company: a.companyId === K ? "kozman" : "benchmark", position: a.position }));
  const roster = path.join(scratch, "roster.json"); fs.writeFileSync(roster, JSON.stringify({ people }));
  return { scratch, data, sessions, roster };
}
async function boot(S, extraEnv = {}) {
  const env = { PATH: process.env.PATH, HOME: process.env.HOME || S.scratch, DATA_DIR: S.data, SESSION_DIR: S.sessions, API_PORT: String(PORT),
    NODE_ENV: "development", TMPDIR: S.scratch, DOTENV_CONFIG_PATH: path.join(S.scratch, "no-such.env"),
    ODOO_URL: loopbackOdooUrl("http://127.0.0.1:9/linux"), ODOO_DB: "kozmandb", ODOO_USERNAME: FAKE("u"), ODOO_PASSWORD: FAKE("p"), ODOO_API_KEY: FAKE("k"),
    APP_BASE_URL: "https://linux.example.test", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
    AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
    AZURE_CLIENT_SECRET: FAKE("az"), AZURE_REDIRECT_URI: `${ORIGIN}/auth/callback`,
    UID1723_KOZMAN_COMPANY_ID: String(K), UID1723_BENCHMARK_COMPANY_ID: String(B), ROLE_SPLIT_ROSTER: S.roster, ROLE_SPLIT_APPLY: "", ...extraEnv };
  const srv = spawn(process.execPath, ["server/index.js"], { cwd: TREE, env, stdio: ["ignore", "pipe", "pipe"] });
  let logs = ""; srv.stdout.on("data", (d) => (logs += d)); srv.stderr.on("data", (d) => (logs += d));
  let up = false; let exited = false; srv.on("exit", () => { exited = true; });
  for (let i = 0; i < 160 && !up && !exited; i += 1) { try { const r = await fetch(`${ORIGIN}/integrations/odoo/me`); up = r.status === 401 || r.ok; } catch {} if (!up) await new Promise((r) => setTimeout(r, 250)); }
  srv.kill(); await new Promise((r) => setTimeout(r, 500));
  if (!up) throw new Error(`the server did not come up (exited: ${exited})\n${logs.slice(-2000)}`);
  return logs.split(/\r?\n/).filter((l) => l.startsWith("[role-split]")).join(" ");
}
const state = (S) => {
  const accounts = JSON.parse(fs.readFileSync(path.join(S.data, "accounts.json"), "utf8"));
  const roles = JSON.parse(fs.readFileSync(path.join(S.data, "roles.json"), "utf8"));
  const ledger = JSON.parse(fs.readFileSync(path.join(S.data, "role-migrations.json"), "utf8"));
  return { positioned: accounts.filter((a) => a.positionKey).length, positionRows: roles.filter((r) => r.positionOf).length,
    ledgered: ledger.includes("2026-09-role-split-one-row-per-position") };
};
const cleanup = (S) => { try { fs.chmodSync(S.data, 0o755); } catch {} for (const f of ["accounts.json", "roles.json"]) { try { fs.chmodSync(path.join(S.data, f), 0o644); } catch {} } fs.rmSync(S.scratch, { recursive: true, force: true }); };

console.log(`Linux ${os.release()} · node ${process.version} · uid ${process.getuid()} · tree ${TREE}`);

// C0 — permissions are enforced for this user
{
  const probe = path.join(os.tmpdir(), `rs-linux-probe-${process.pid}`); fs.writeFileSync(probe, "x"); fs.chmodSync(probe, 0o444);
  let code = "written"; try { fs.writeFileSync(probe, "y"); } catch (e) { code = e.code; }
  fs.chmodSync(probe, 0o644); fs.rmSync(probe, { force: true });
  check("C0", "control: as this non-root user, writing a 0444 file is refused", "EACCES", code, code === "EACCES");
}

// Plan, snapshot the pre-images, run one scenario's apply boot, then compare.
async function scenario(label, arm, disarm, seedMutate = null) {
  const S = seed();
  if (seedMutate) seedMutate(S);   // before the plan: the plan hash covers what is planted
  try {
    const plan = await boot(S);
    const hash = plan.match(/plan ([0-9a-f]{64})/)?.[1];
    if (!hash || /would be REFUSED/.test(plan)) throw new Error(`${label}: no clean plan: ${plan}`);
    const pre = { accounts: sha(path.join(S.data, "accounts.json")), roles: sha(path.join(S.data, "roles.json")) };
    arm(S);
    let line; try { line = await boot(S, { ROLE_SPLIT_APPLY: hash }); } finally { disarm(S); }
    const post = { accounts: sha(path.join(S.data, "accounts.json")), roles: sha(path.join(S.data, "roles.json")) };
    const st = state(S);
    const next = await boot(S);
    return { S, hash, line, pre, post, st, next };
  } catch (e) { cleanup(S); throw e; }
}

// L0 — control
{
  const r = await scenario("L0", () => {}, () => {});
  check("L0", "control: a normal apply on Linux", "APPLIED; ledgered; 24 positioned; 20 rows",
    `${/\] APPLIED:/.test(r.line) ? "APPLIED" : r.line.slice(0, 120)}; ${r.st.ledgered ? "ledgered" : "not ledgered"}; ${r.st.positioned} positioned; ${r.st.positionRows} rows`,
    /\] APPLIED:/.test(r.line) && r.st.ledgered && r.st.positioned === 24 && r.st.positionRows === 20);
  cleanup(r.S);
}
const restored = (r, want) => {
  const same = r.pre.accounts === r.post.accounts && r.pre.roles === r.post.roles;
  return { ok: same && r.st.positioned === 0 && r.st.positionRows === 0 && !r.st.ledgered && new RegExp(want).test(r.line),
    got: `${(r.line.match(/FAILED.*?(nothing is applied\.|\*\*\*)/) || [r.line.slice(0, 200)])[0]} | accounts ${r.pre.accounts === r.post.accounts ? "identical" : "DIFFERS"}, roles ${r.pre.roles === r.post.roles ? "identical" : "DIFFERS"}; ${r.st.positioned} positioned; ${r.st.positionRows} position rows; ${r.st.ledgered ? "LEDGERED" : "not ledgered"}` };
};
// L1 — the account store's atomic write fails the Linux way
{
  const r = await scenario("L1", (S) => fs.chmodSync(S.data, 0o555), (S) => fs.chmodSync(S.data, 0o755));
  const g = restored(r, "FAILED and ROLLED BACK \\(the account store could not be written\\): accounts\\.json unchanged, roles\\.json restored");
  check("L1", "data folder not writable: the atomic account write fails; the role store is restored from its verified backup", "FAILED and ROLLED BACK ... accounts.json unchanged, roles.json restored | both identical; 0; 0; not ledgered", g.got, g.ok);
  const again = r.next.match(/plan ([0-9a-f]{64})/)?.[1];
  const apply = await boot(r.S, { ROLE_SPLIT_APPLY: again || "none" });
  check("L1b", "after the folder is writable again: the next boot plans cleanly with the SAME hash, and an apply then works",
    "same hash; not refused; APPLIED", `${again === r.hash ? "same hash" : `hash ${again}`}; ${/would be REFUSED/.test(r.next) ? "REFUSED" : "not refused"}; ${/\] APPLIED:/.test(apply) ? "APPLIED" : apply.slice(0, 100)}`,
    again === r.hash && !/would be REFUSED/.test(r.next) && /\] APPLIED:/.test(apply));
  cleanup(r.S);
}
// L2 — the role store is read-only
{
  const r = await scenario("L2", (S) => fs.chmodSync(path.join(S.data, "roles.json"), 0o444), (S) => fs.chmodSync(path.join(S.data, "roles.json"), 0o644));
  const g = restored(r, "FAILED and ROLLED BACK \\(the role store could not be written\\): accounts\\.json unchanged, roles\\.json unchanged");
  check("L2", "roles.json read-only: the role write fails first; nothing to restore, and the line says so", "FAILED and ROLLED BACK ... accounts.json unchanged, roles.json unchanged | both identical; 0; 0; not ledgered", g.got, g.ok);
  cleanup(r.S);
}
// L3 — the re-read differs after BOTH stores were written (planted before the plan, so the hash covers it)
{
  const r = await scenario("L3", () => {}, () => {}, (S) => {
    const file = path.join(S.data, "accounts.json"); const list = JSON.parse(fs.readFileSync(file, "utf8"));
    list.find((a) => a.id === 24).status = "invited\u202e"; fs.writeFileSync(file, JSON.stringify(list, null, 1));
  });
  const g = restored(r, "FAILED and ROLLED BACK \\(the re-read differs from the plan[^)]*\\): accounts\\.json restored, roles\\.json restored");
  const onDisk = JSON.parse(fs.readFileSync(path.join(r.S.data, "accounts.json"), "utf8")).find((a) => a.id === 24)?.status;
  check("L3", "the re-read differs: both stores had been written; both are restored from their verified backups (the planted status is back)",
    "FAILED and ROLLED BACK ... accounts.json restored, roles.json restored | both identical; 0; 0; not ledgered; #24 status \"invited\\u202e\"",
    `${g.got}; #24 status ${JSON.stringify(onDisk)}`, g.ok && onDisk === "invited\u202e");
  cleanup(r.S);
}
// L4 — the Windows row's trigger, on Linux
{
  const r = await scenario("L4", (S) => fs.chmodSync(path.join(S.data, "accounts.json"), 0o444), (S) => { try { fs.chmodSync(path.join(S.data, "accounts.json"), 0o644); } catch {} });
  check("L4", "fact: a read-only accounts.json in a WRITABLE folder does not stop the atomic write on Linux (rename replaces it)",
    "APPLIED (the Windows trigger does not fire on Linux)", /\] APPLIED:/.test(r.line) ? "APPLIED (the Windows trigger does not fire on Linux)" : r.line.slice(0, 160), /\] APPLIED:/.test(r.line));
  cleanup(r.S);
}

const red = rows.filter((x) => !x.ok).map((x) => x.row);
console.log(`\n${rows.length - red.length}/${rows.length} rows as predicted${red.length ? `; RED: ${red.join(" ")}` : ""}`);
process.exit(red.length ? 1 : 0);
