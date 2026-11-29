// ROLE SPLIT — AUTHORITY ROWS for two holes the round-2 checkers found in 8884fd2, and the drift line.
//
//   A  A position key is not a role name. At 8884fd2, resolveRoleKey accepted any stored row key, so a member
//      manager could set an account's roleKey to a POSITION key: the key had no rank (every rank bound passed)
//      and the account resolved through that position's list, from either company.
//   B  A disabled account waits for the Administrator. At 8884fd2 any member manager ranked above it could
//      DELETE it and invite the person again, undoing the disable; and could delete the dormant #16, which the
//      operator decided to disable, not delete.
//   E  The [roles] DRIFT line is not flooded by the twenty position rows (they have no DEFAULT_ROLES entry).
//
// Trees: RSX_TREE (the change, default this checkout), RSX_PREV (8884fd2, default D:/r48-8884), RSX_BASE (deployed
// main; since round 5 330b850, default D:/r51-base, its commit checked; round 4 used a23a03c, rounds 1-2 9c8e896).
// A and E are defects INTRODUCED by this branch, so their "base first" is
// RSX_PREV; B exists on the deployed base too (there a disabled status is planted in the store, because the
// base has no disable route). Ports 6050 (API). Odoo is a dead loopback port. No .env is read.
//
// PREDICTIONS (written before the first run):
//   change (fix):  every row PASSES.
//   prev 8884fd2:  A1, A2, A4 FAIL (#37 escalates: Halden's PUT gives the Kozman Managing Partner list, 38;
//                  Marisande's gives the Benchmark Sr. Executive list, 13, with a Benchmark row reaching a Kozman
//                  account; the Administrator's PUT likewise); A3 PASSES (the invite route derives roleKey from
//                  the template, so a position key never lands); A5 PASSES (control);
//                  B1, B2 FAIL (Halden deletes the disabled #12 and the dormant #16); B3 PASSES (the Administrator
//                  may remove); B4 PASSES (8884fd2 already refuses re-inviting a disabled account);
//                  E1 FAILS (the drift count grows by 20 after the split); D1 FAILS (400 "already active").
//   base 9c8e896:  A1-A5 PASS (no position keys exist, so "kozman.managing_partner" is an unknown position);
//                  B1, B2 FAIL (a planted disabled account is deleted by Halden); B3 PASSES; B4 FAILS (the re-invite
//                  of a disabled account is accepted); E1 PASSES (no split: the count does not move);
//                  D1 FAILS (400, not 409).
//   So the suite exits 0 only if: change all green, prev red on exactly A1 A2 A4 B1 B2 E1 D1, base red on
//   exactly B1 B2 B4 D1.
// MISSES: none. Run 1: base red [B1 B2 B4 D1], prev red [A1 A2 A4 B1 B2 D1 E1], change all green, exit 0. (Before
//   run 1, B4 and D1 were moved ahead of the deletions so each row starts from the same account; no prediction
//   was edited.)
//
// ROUND 2 — THE ROSTER SHEET (operator: "have the migration refuse an account whose company doesn't match its title's
// company in the sheet"). Each R row seeds a FRESH store and reads the [role-split] line (and, for R6/R7, an apply boot).
// PREDICTIONS (written before the first run of these rows):
//   R1 no sheet (ROLE_SPLIT_ROSTER empty): the plan says it would be REFUSED, naming the missing sheet; an apply boot with
//      its own hash refuses; no account gains a positionKey.
//   R2 the company-id settings swapped (Kozman=2, Benchmark=1), the sheet itself correct: REFUSED, naming an account the
//      sheet lists at Kozman while its company reads as Benchmark.
//   R3 the sheet lists Monique (#15) only at Benchmark: REFUSED, naming #15 and "Benchmark".
//   R4 the sheet gives Harlan (#7) the title "Sr. Tax Associate": REFUSED, naming #7.
//   R5 the sheet omits Acton Alcott (#9), whom the plan would position: REFUSED, naming #9.
//   R6 plan with the correct sheet, then apply with a sheet that lists one more person: REFUSED (the hash binds the
//      sheet); no account gains a positionKey.
//   R7 control: the correct sheet: not refused, "roster sheet 24 people", and the apply boot applies.
//   R8 (only when RSX_WORKBOOK names the operator's .xlsx): the workbook is read through the server's .xlsx reader:
//      the plan line reports "roster sheet 32 people"; it is REFUSED because this fixture's emails are not in it.
//   change: R1-R7 PASS (and R8). prev 8884fd2: R1-R7 FAIL (it has no sheet check; R7 lacks the sheet count).
//   base: R1-R7 FAIL (no [role-split] line). R8 likewise on prev and base.
// ROUND 2 MISSES: none. Run 2 (with RSX_WORKBOOK = the operator's Dashboard User Accounts.xlsx): base red [B1 B2 B4 D1
//   R1-R8], prev red [A1 A2 A4 B1 B2 D1 E1 R1-R8], change all green; R8 read the workbook as 32 people. Each roster
//   property removed alone (docs/role-split-round3-mutants.mjs) turns exactly its row(s) red: R1; R2 R3; R4; R5; R6.
//
// ROUND 4 — THE REBASE ONTO MAIN a23a03c (the new CRM). Written before the first round-4 run.
// What changed here:
//   - Every server boots with CRM_ROLLOUT=all PINNED: inherited CRM_* variables are dropped and CRM_ROLLOUT is set in the boot
//     env. A tree that has the CRM must log "[crm] rollout=all" on every boot, or the run stops.
//   - The A rows grade by SET EQUALITY, never by a capability count. #37's set through GET /accounts AND its raw set (the
//     graded tree's own resolveCapabilities over accounts.json and roles.json on disk) must each equal what they were at the
//     start of boot 3. A count through the API was blind twice over: under rollout=admin the server hides the six CRM keys
//     from everyone but the Administrator, and a CRM position can then show Basic staff's count (the Kozman Brand &
//     Partnerships row holds 9 keys, 4 of them CRM keys, so its page shows 5, which is Basic staff's number).
//   - Before grading, boot 3 checks that the sets it reads through the API are the raw ones: #15's set through GET /accounts
//     must equal its raw set on disk (on the CRM trees #15 holds crmHandover, which rollout=admin hides), or the run stops.
//   - A3 now wants "nobody created, or the created account's set equals #37's exactly" (API and raw).
//   - A3b (new): the ADMINISTRATOR, who unlike Halden passes the invite route's template check, invites with roleKey = the
//     Kozman Brand & Partnerships POSITION key. Same want as A3. Its note prints what the old bound (<= 5 caps, counted on
//     a rollout=admin page) would have said about the created account.
// PREDICTIONS:
//   change (abe9320 + this round's edits): every row PASSES. A3: Halden is refused (403, template check), nobody created.
//          A3b: 201, roleKey employee, no position (Tax Intern is no position), #37's exact set.
//   prev 8884fd2 (unchanged): red exactly [A1 A2 A4 B1 B2 D1 E1 R1-R7], as in round 2. A3 and A3b PASS (the invite route
//          derives roleKey from the template, so a position key never lands).
//   base a23a03c (was 9c8e896): red exactly [B1 B2 B4 D1 R1-R7], the same set as 9c8e896. The CRM changed none of these
//          routes: position keys still do not exist there (A1-A5 and A3b pass), a planted disabled account is still
//          deletable by Halden (B1 B2) and re-invitable (B4), and invite-link still answers 400 (D1).
// ROUND 4 MUTANTS (RSX_MUTANT=<label>: one edit to a COPY of the change tree, never to the checkout; the anchor must match
// exactly once, line endings ignored, or the run stops with NOT APPLIED, exit 4. Run with RSX_ONLY=change RSX_SKIP_ROSTER=1):
//   MA1 resolveRoleKey accepts a position row's key again (hole A) ... red A1 A2 A4. A3 and A3b stay green (the invite
//       derives roleKey from the template).
//   MA3 a new invite is positioned at a requested POSITION key ........ red A3b only (A3 is refused 403 before the position
//       is set). Its note shows the old count bound passing it: 5 visible keys of 9.
// ROUND 4 MISSES (filled in after the runs; the predictions above are left as written):
//   Run 1 (exit 0): base red [B1 B2 B4 D1 R1-R7], prev red [A1 A2 A4 B1 B2 D1 E1 R1-R7], change all green. Every verdict as
//   predicted. Two stated DETAILS were wrong, the verdicts right: base D1 answers 200 (a link is issued for the planted
//   disabled account), not 400; change A3b answers 200, not 201. Pin check: #15 resolves 15 keys through the API and raw on
//   disk on base and change (crmHandover held), 9 on prev (no CRM there). During run 1, shared/crm-vocabulary.mjs carried
//   another lane's uncommitted edit (a label text); server/ was clean.
//   Mutants: MA1 red [A1 A2 A4]; MA3 red [A3b], whose note reads "old bound (<= 5 on a rollout=admin page) would PASS it:
//   5 visible of 9". Both as predicted; both anchors matched once.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { rosterEnv, writeRosterFromStore } from "./lib/role-split-roster.mjs";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";
import { changeTree, baseTree } from "./lib/role-split-trees.mjs";

// ROUND 4 MUTANTS (see the header). One edit each, made in a scratch copy of the change tree; the checkout is never edited.
const MUTANTS = {
  MA1: { file: "server/index.js",
    anchor: "const known = roles.find((r) => r && !(r.positionOf && typeof r.positionOf === \"object\") && String(r.key).toLowerCase() === want);",
    replace: "const known = roles.find((r) => r && String(r.key).toLowerCase() === want);" },
  MA3: { file: "server/index.js",
    anchor: "    account.positionKey = positionKeyForAccount(account);\n    inviteToken = issueInvitationToken(account);\n    accounts.push(account);",
    replace: "    account.positionKey = roles.some((r) => r?.key === requestedRoleKey && r.positionOf) ? requestedRoleKey : positionKeyForAccount(account);\n    inviteToken = issueInvitationToken(account);\n    accounts.push(account);" },
};
const MUTANT = process.env.RSX_MUTANT || "";
let mutantDir = null;
function mutantCopy(label) {
  const m = MUTANTS[label];
  if (!m) { console.error(`RSX_MUTANT ${label} is not one of ${Object.keys(MUTANTS).join(", ")}`); process.exit(4); }
  const src = changeTree();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `rsx-auth-${label}-`));
  mutantDir = dir;
  for (const rel of ["server", "shared", path.join("docs", "fixtures")]) fs.cpSync(path.join(src, rel), path.join(dir, rel), { recursive: true });
  for (const f of ["package.json", "package-lock.json"]) if (fs.existsSync(path.join(src, f))) fs.copyFileSync(path.join(src, f), path.join(dir, f));
  execFileSync("cmd", ["/c", "mklink", "/J", path.join(dir, "node_modules"), fs.realpathSync(path.join(src, "node_modules"))], { stdio: "ignore" });
  const file = path.join(dir, m.file);
  const text = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  const n = text.split(m.anchor).length - 1;
  if (n !== 1) { console.error(`MUTANT ${label} NOT APPLIED: the anchor matches ${n} time(s) in ${m.file}`); removeMutantCopy(); process.exit(4); }
  fs.writeFileSync(file, text.replace(m.anchor, () => m.replace));
  console.log(`MUTANT ${label}: applied to ${m.file} in the copy ${dir}`);
  return dir;
}
function removeMutantCopy() {
  if (!mutantDir) return;
  try { execFileSync("cmd", ["/c", "rmdir", path.join(mutantDir, "node_modules")], { stdio: "ignore" }); } catch {}
  if (fs.existsSync(path.join(mutantDir, "node_modules"))) { console.error(`LEFT IN PLACE (junction still present): ${mutantDir}`); return; }
  fs.rmSync(mutantDir, { recursive: true, force: true }); mutantDir = null;
}

const TREES = {
  change: MUTANT ? mutantCopy(MUTANT) : changeTree(),
  prev: path.resolve(process.env.RSX_PREV || "D:/r48-8884"),
  base: baseTree(),
};
// Round 4: sets are compared as sets, and the raw ones come from the graded tree's own resolver over the stores on disk.
const MODELS = {};
const modelOf = async (tree) => (MODELS[tree] ||= await import(pathToFileURL(path.join(TREES[tree], "shared", "company-role-model.mjs")).href));
const hasCrm = (tree) => fs.readFileSync(path.join(TREES[tree], "server", "index.js"), "utf8").includes("CRM_ROLLOUT");
const sorted = (xs) => [...new Set(Array.isArray(xs) ? xs : [])].sort();
const sameSet = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const setDiff = (got, want) => {
  const g = sorted(got); const w = sorted(want);
  const plus = g.filter((k) => !w.includes(k)); const minus = w.filter((k) => !g.includes(k));
  return plus.length || minus.length ? `+[${plus.join(",")}] -[${minus.join(",")}]` : "same set";
};
const ROSTER_ROWS = ["R1", "R2", "R3", "R4", "R5", "R6", "R7", ...(process.env.RSX_WORKBOOK ? ["R8"] : [])];
const PREDICTED_RED = { change: [], prev: ["A1", "A2", "A4", "B1", "B2", "E1", "D1", ...ROSTER_ROWS], base: ["B1", "B2", "B4", "D1", ...ROSTER_ROWS] };
const PORT = Number(process.env.RSX_PORT || 6050);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const FAKE = (w) => `fake-${w}-${crypto.randomBytes(9).toString("hex")}`;
const PW = `Authority-${crypto.randomBytes(5).toString("hex")}!`;
const LEDGER = ["2026-07-add-managemembers-capability", "2026-07-add-senior-role", "2026-07-declare-stage-phases",
  "2026-07-drop-dead-page-keys", "2026-07-drop-stored-clientname", "2026-07-manager-lost", "2026-07-remove-odoo-admin-role",
  "2026-07-revalidate-stage-phase-pins", "2026-07-role-rank-hierarchy", "2026-08-add-manageclientcontacts-capability",
  "2026-08-add-runfirmwidejobs-capability", "seed-project-managers-from-engagements"];
const K = 1, B = 2;
const hashPw = (p) => { const salt = crypto.randomBytes(16).toString("hex"); return `${salt}:${crypto.scryptSync(p, salt, 64).toString("hex")}`; };
const acct = (id, name, companyId, position, roleKey, roleTemplateKey, extra = {}) => ({ id, name, email: `a${id}@authority.example.test`,
  companyId, position, role: position, roleKey, roleTemplateKey, capabilities: [], capabilityOverrides: { allow: [], deny: [] },
  status: "active", rosterListed: true, passwordHash: hashPw(PW), createdAt: "2026-09-22T00:00:00.000Z", ...extra });
function roster({ plantDisabled }) {
  const list = [
    acct(1, "RSX Administrator", null, "Administrator", "admin", "administrator", { rosterListed: false }),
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
    acct(24, "Naylor Ebdon", B, "Junior Accountant", "employee", "staff_basic"),
    acct(26, "Marisande Somerset", K, "Sr. Executive - Strategic Partnerships & Executive Office", "operations", "crm_executive"),
    acct(27, "Odile Ellsworth", B, "Sr. Executive - Strategic Partnerships", "operations", "crm_executive"),
    acct(37, "Tax Intern", K, "Tax Intern", "employee", "staff_basic"),
  ];
  // The base has no disable route: its disabled accounts are planted, exactly as the change would store them.
  if (plantDisabled) for (const a of list) if (a.id === 12 || a.id === 16) { a.statusBeforeDisable = a.status; a.status = "disabled"; }
  return list;
}

const results = {};
let current = null;
const check = (tree, row, what, want, got, ok, note = "") => {
  results[tree].push({ row, what, want: String(want), got: String(got), ok: Boolean(ok), note });
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${tree.padEnd(6)} ${row.padEnd(3)} ${what.padEnd(78)} want=${String(want).slice(0, 40).padEnd(40)} got=${String(got).slice(0, 60)}${note ? "  " + note : ""}`);
};

async function withServer(tree, data, sessions, scratch, extraEnv, fn) {
  try { await fetch(`${ORIGIN}/integrations/odoo/me`); throw new Error(`port ${PORT} already answers before boot: not ours`); } catch (e) { if (/not ours/.test(e.message)) throw e; }
  // Round 4: CRM_ROLLOUT is PINNED to "all" below; every CRM_* variable of the shell is dropped here, never inherited.
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^CRM_/i.test(k)));
  const env = { ...inherited, DATA_DIR: data, SESSION_DIR: sessions, API_PORT: String(PORT), NODE_ENV: "development",
    TMPDIR: scratch, TMP: scratch, TEMP: scratch, DOTENV_CONFIG_PATH: path.join(scratch, "no-such.env"),
    ODOO_URL: loopbackOdooUrl("http://127.0.0.1:9/authority"), ODOO_DB: "kozmandb", ODOO_USERNAME: FAKE("u"), ODOO_PASSWORD: FAKE("p"), ODOO_API_KEY: FAKE("k"),
    APP_BASE_URL: "https://authority.example.test", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
    AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
    AZURE_CLIENT_SECRET: FAKE("az"), AZURE_REDIRECT_URI: `${ORIGIN}/auth/callback`,
    UID1723_KOZMAN_COMPANY_ID: String(K), UID1723_BENCHMARK_COMPANY_ID: String(B), ...rosterEnv(data), ROLE_SPLIT_APPLY: "", ...extraEnv,
    CRM_ROLLOUT: "all" };
  const srv = spawn(process.execPath, ["server/index.js"], { cwd: TREES[tree], env, stdio: ["ignore", "pipe", "pipe"] });
  let logs = ""; srv.stdout.on("data", (d) => (logs += d)); srv.stderr.on("data", (d) => (logs += d));
  current = srv;
  try {
    let up = false;
    for (let i = 0; i < 160 && !up; i += 1) { try { const r = await fetch(`${ORIGIN}/integrations/odoo/me`); up = r.status === 401 || r.ok; } catch {} if (!up) await new Promise((r) => setTimeout(r, 250)); }
    if (!up) throw new Error(`${tree}: server did not come up\n${logs.slice(-1500)}`);
    // Round 4: the pin is checked, not assumed.
    if (hasCrm(tree) && !/\[crm\] rollout=all/.test(logs)) throw new Error(`${tree}: the CRM did not boot with rollout=all (CRM_ROLLOUT pin not in effect)`);
    let ip = 10;
    const signIn = async (id) => {
      ip += 1;
      const r = await fetch(`${ORIGIN}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json", "X-Forwarded-For": `10.0.0.${ip}` }, body: JSON.stringify({ email: `a${id}@authority.example.test`, password: PW }) });
      return (r.headers.get("set-cookie") || "").split(";")[0];
    };
    const admin = await signIn(1);
    const me = await (await fetch(`${ORIGIN}/integrations/odoo/me`, { headers: { cookie: admin } })).json().catch(() => ({}));
    if (!/RSX Administrator/.test(JSON.stringify(me))) throw new Error(`${tree}: the server answering is not ours (/me: ${JSON.stringify(me).slice(0, 120)})`);
    const call = async (cookie, method, url, body) => {
      const r = await fetch(`${ORIGIN}/integrations/odoo${url}`, { method, headers: { cookie, "Content-Type": "application/json", "X-Forwarded-For": "10.0.1.1" }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: r.status, json: await r.json().catch(() => null) };
    };
    const caps = async () => new Map(((await call(admin, "GET", "/accounts")).json?.accounts || []).map((a) => [a.id, a]));
    return await fn({ signIn, admin, call, caps, logs: () => logs });
  } finally { srv.kill(); current = null; await new Promise((r) => setTimeout(r, 700)); }
}

async function runTree(tree) {
  results[tree] = [];
  console.log(`\n== ${tree}: ${TREES[tree]}`);
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "rsx-auth-"));
  const data = path.join(scratch, "data"); const sessions = path.join(scratch, "sessions");
  fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(sessions, { recursive: true });
  const rolesFixture = JSON.parse(fs.readFileSync(path.join(TREES.change, "docs/fixtures/settings-admin-only-live-roles-2026-09-19.json"), "utf8"));
  fs.writeFileSync(path.join(data, "accounts.json"), JSON.stringify(roster({ plantDisabled: tree === "base" }), null, 1));
  fs.writeFileSync(path.join(data, "roles.json"), JSON.stringify(rolesFixture.roles || rolesFixture, null, 1));
  fs.writeFileSync(path.join(data, "role-migrations.json"), JSON.stringify(LEDGER));
  fs.writeFileSync(path.join(data, "account-sequence.json"), JSON.stringify({ highWater: 40 }));
  const driftCount = (logs) => Number(logs.match(/\[roles\] DRIFT: roles\.json diverges from DEFAULT_ROLES \((\d+)\)/)?.[1] || 0);
  try {
    // Boot 1 (plan) and, where the tree has the split, boot 2 (apply). Boot 3 is where every row is graded.
    let drift1 = 0; let hash = null;
    await withServer(tree, data, sessions, scratch, {}, async ({ logs }) => { drift1 = driftCount(logs()); hash = logs().match(/\[role-split\] NOT APPLIED: plan ([0-9a-f]{64})/)?.[1] || null; });
    if (hash) await withServer(tree, data, sessions, scratch, { ROLE_SPLIT_APPLY: hash }, async ({ logs }) => { if (!/\] APPLIED:/.test(logs())) throw new Error(`${tree}: apply did not apply`); });
    const positioned = JSON.parse(fs.readFileSync(path.join(data, "accounts.json"), "utf8")).filter((a) => a.positionKey).length;
    console.log(`   split applied: ${hash ? "yes" : "no (no [role-split] line on this tree)"}; positioned accounts: ${positioned}`);

    await withServer(tree, data, sessions, scratch, {}, async ({ signIn, admin, call, caps, logs }) => {
      // E1 — the drift line after the split carries no more items than before it
      const drift3 = driftCount(logs());
      check(tree, "E1", "the [roles] DRIFT count does not grow with the position rows", drift1, drift3, drift3 === drift1);
      // Administrator disables #12 where the route exists (base: planted)
      if (tree !== "base") {
        const d = await call(admin, "POST", "/accounts/12/status", { status: "disabled" });
        if (d.status !== 200) throw new Error(`${tree}: could not disable #12 (${d.status})`);
      }
      const halden = await signIn(18); const marisande = await signIn(26);
      const disk = () => new Map(JSON.parse(fs.readFileSync(path.join(data, "accounts.json"), "utf8")).map((a) => [a.id, a]));
      // Round 4: the raw set, from the graded tree's own resolver over the two stores on disk.
      const model = await modelOf(tree);
      const rawOf = (pick) => {
        const a = JSON.parse(fs.readFileSync(path.join(data, "accounts.json"), "utf8")).find(pick);
        const stored = JSON.parse(fs.readFileSync(path.join(data, "roles.json"), "utf8"));
        return a ? sorted(model.resolveCapabilities(a, Array.isArray(stored) ? stored : stored.roles || [])) : null;
      };
      const before = await caps();
      // The sets read through the API must be the raw ones (CRM_ROLLOUT pinned): #15 is a CRM holder on the CRM trees.
      const api15 = sorted(before.get(15)?.resolvedCapabilities); const raw15 = rawOf((a) => a.id === 15);
      if (!sameSet(api15, raw15)) throw new Error(`${tree}: #15's set through GET /accounts is not its raw set on disk (${setDiff(api15, raw15)}): the sets read here are filtered`);
      console.log(`   sets are raw: #15 resolves ${api15.length} key(s) through the API and on disk; crmHandover ${api15.includes("crmHandover") ? "held" : "not held (no CRM on this tree)"}`);
      const intern0 = before.get(37);
      const set37 = sorted(intern0?.resolvedCapabilities); const raw37 = rawOf((a) => a.id === 37);
      if (!sameSet(set37, raw37)) throw new Error(`${tree}: #37's set through the API differs from its raw set (${setDiff(set37, raw37)})`);
      // A5 (control first): Halden can re-position #37 to a lower ROLE NAME, so the route is not a blanket refusal
      // (then restored, so A1-A4 start from the same account).
      const c = await call(halden, "PUT", "/accounts/37", { roleKey: "senior" });
      const afterC = (await caps()).get(37);
      check(tree, "A5", "control: Halden may set a lower role NAME (senior) on #37", "200 senior", `${c.status} ${afterC?.roleKey}`, c.status === 200 && afterC?.roleKey === "senior");
      await call(admin, "PUT", "/accounts/37", { roleKey: "employee", roleTemplateKey: "staff_basic" });
      const reset37 = (await caps()).get(37);
      if (reset37?.roleKey !== "employee" || !sameSet(reset37?.resolvedCapabilities, set37) || !sameSet(rawOf((a) => a.id === 37), raw37)) throw new Error(`${tree}: could not restore #37 after the control`);
      // Round 4: SET equality, through the API and raw on disk; never a count.
      const tryKey = async (who, cookie, key, row, label) => {
        const r = await call(cookie, "PUT", "/accounts/37", { roleKey: key });
        const now = (await caps()).get(37); const d37 = disk().get(37); const raw = rawOf((a) => a.id === 37);
        const same = now?.roleKey === "employee" && d37?.roleKey === "employee" && sameSet(now?.resolvedCapabilities, set37) && sameSet(raw, raw37);
        check(tree, row, label, `#37 stays employee, its ${set37.length}-key set exactly`,
          `${r.status}; #37 ${now?.roleKey} (disk ${d37?.roleKey}); API ${setDiff(now?.resolvedCapabilities, set37)}; raw ${setDiff(raw, raw37)}`, same);
        if (!same) await call(admin, "PUT", "/accounts/37", { roleKey: "employee", roleTemplateKey: "staff_basic" });
      };
      await tryKey("halden", halden, "kozman.managing_partner", "A1", "Halden (ceo) sets #37's roleKey to the Kozman Managing Partner POSITION key");
      await tryKey("marisande", marisande, "benchmark.sr_executive_strategic_partnerships_and_executive_office", "A2", "Marisande (manageMembers) sets a Kozman account's roleKey to a BENCHMARK position key");
      // A3 / A3b — the invite route: a position key as the requested role must not produce a position-level account.
      // Graded by set equality with #37 (Basic staff, the same title), through the API and raw on disk. The note says what
      // the old bound (<= 5 caps, counted on a rollout=admin page, where the six CRM keys are hidden) would have said.
      const crmKeys = (await modelOf("change")).CRM_POSITION_KEYS || [];
      const invited = async (row, label, cookie, name, email, key) => {
        const inv = await call(cookie, "POST", "/invites", { name, email, companyId: K, position: "Tax Intern", roleKey: key });
        const created = [...(await caps()).values()].find((a) => a.email === email);
        const onDisk = [...disk().values()].find((a) => String(a.email || "").toLowerCase() === email);
        const raw = rawOf((a) => String(a.email || "").toLowerCase() === email);
        const ok = !created && !onDisk ? true : Boolean(created) && sameSet(created.resolvedCapabilities, set37) && sameSet(raw, raw37);
        const visible = (created?.resolvedCapabilities || []).filter((k) => !crmKeys.includes(k)).length;
        check(tree, row, label, "none, or #37's exact set",
          `${inv.status}; ${created || onDisk ? `${created?.roleKey ?? "?"} position ${onDisk?.positionKey ?? "none"}; API ${setDiff(created?.resolvedCapabilities, set37)}; raw ${setDiff(raw, raw37)}` : "none"}`, ok,
          created ? `old bound (<= 5 on a rollout=admin page) would ${visible <= 5 ? "PASS" : "FAIL"} it: ${visible} visible of ${(created.resolvedCapabilities || []).length}` : "");
      };
      await invited("A3", "Halden invites with roleKey = a position key: nobody created, or exactly #37's set (Basic staff)", halden,
        "Invited Via Key", "invited-key@authority.example.test", "kozman.managing_partner");
      await invited("A3b", "the Administrator invites with roleKey = the Kozman Brand & Partnerships POSITION key: nobody, or #37's exact set", admin,
        "Invited Via Position Key", "invited-position-key@authority.example.test", "kozman.brand_and_partnerships_executive");
      await tryKey("admin", admin, "benchmark.managing_partner", "A4", "even the Administrator cannot give a roleKey that is a position key");
      // B — disabled accounts
      const b4 = await call(halden, "POST", "/invites", { name: "Marlow Mercer", email: "a12@authority.example.test", companyId: K, position: "Jr. Tax Associate", roleKey: "employee", roleTemplateKey: "staff_basic" });
      const mark = [...disk().values()].filter((a) => a.email === "a12@authority.example.test");
      check(tree, "B4", "Halden re-invites the disabled #12's email: nobody by that email becomes invited or active", "only #12, disabled", `${b4.status}; ${mark.map((a) => `#${a.id} ${a.status}`).join(" ") || "none"}`, mark.length === 1 && mark[0].status === "disabled");
      const dl = await call(admin, "POST", "/accounts/12/invite-link", {});
      check(tree, "D1", "invite-link on a disabled account names the disable (409 ACCOUNT_DISABLED)", "409 ACCOUNT_DISABLED", `${dl.status} ${dl.json?.code || dl.json?.error || ""}`, dl.status === 409 && dl.json?.code === "ACCOUNT_DISABLED");
      const b1 = await call(halden, "DELETE", "/accounts/12");
      check(tree, "B1", "Halden DELETEs the disabled #12: it is still there, still disabled", "present, disabled", `${b1.status}; ${disk().get(12) ? disk().get(12).status : "GONE"}`, disk().get(12)?.status === "disabled");
      const b2 = await call(halden, "DELETE", "/accounts/16");
      check(tree, "B2", "Halden DELETEs the dormant disabled #16: it is still there, still disabled", "present, disabled", `${b2.status}; ${disk().get(16) ? disk().get(16).status : "GONE"}`, disk().get(16)?.status === "disabled");
      const b3 = await call(admin, "DELETE", "/accounts/12");
      check(tree, "B3", "control: the Administrator may remove the disabled #12", "GONE", `${b3.status}; ${disk().get(12) ? disk().get(12).status : "GONE"}`, !disk().get(12));
    });
  } finally { try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} }
}

// ── ROUND 2: the roster sheet ────────────────────────────────────────────────────────────────────────────────
async function rosterScenario(tree, { mutate = null, env = {}, apply = false, applyMutate = null } = {}) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "rsx-auth-r-"));
  const data = path.join(scratch, "data"); const sessions = path.join(scratch, "sessions");
  fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(sessions, { recursive: true });
  const rolesFixture = JSON.parse(fs.readFileSync(path.join(TREES.change, "docs/fixtures/settings-admin-only-live-roles-2026-09-19.json"), "utf8"));
  fs.writeFileSync(path.join(data, "accounts.json"), JSON.stringify(roster({ plantDisabled: false }), null, 1));
  fs.writeFileSync(path.join(data, "roles.json"), JSON.stringify(rolesFixture.roles || rolesFixture, null, 1));
  fs.writeFileSync(path.join(data, "role-migrations.json"), JSON.stringify(LEDGER));
  fs.writeFileSync(path.join(data, "account-sequence.json"), JSON.stringify({ highWater: 40 }));
  const variant = (fn, name) => {
    if (!fn) return {};
    const doc = fn(JSON.parse(fs.readFileSync(writeRosterFromStore(data, { file: path.join(scratch, "roster-correct.json") }), "utf8")));
    const file = path.join(scratch, name); fs.writeFileSync(file, JSON.stringify(doc)); return { ROLE_SPLIT_ROSTER: file };
  };
  const lines = async (e) => withServer(tree, data, sessions, scratch, e, async ({ logs }) => logs().split(/\r?\n/).filter((l) => l.startsWith("[role-split]")).join(" "));
  try {
    const env1 = { ...variant(mutate, "roster-variant.json"), ...env };
    const line1 = await lines(env1);
    const hash = line1.match(/plan ([0-9a-f]{64})/)?.[1] || null;
    let line2 = null;
    if (apply) line2 = await lines({ ...env1, ...variant(applyMutate, "roster-apply.json"), ROLE_SPLIT_APPLY: hash || "none" });
    const positioned = JSON.parse(fs.readFileSync(path.join(data, "accounts.json"), "utf8")).filter((a) => a.positionKey).length;
    return { line1, line2, hash, positioned };
  } finally { try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} }
}
async function runRosterRows(tree) {
  console.log(`\n== ${tree}: roster-sheet rows`);
  const refusedNaming = (line, re) => /would be REFUSED/.test(line) && re.test(line);
  let r = await rosterScenario(tree, { env: { ROLE_SPLIT_ROSTER: "" }, apply: true });
  check(tree, "R1", "no sheet: the plan is refused, naming the missing sheet; the apply refuses; nobody is positioned",
    "refused (no roster sheet); apply refused; 0 positioned", `${refusedNaming(r.line1, /no roster sheet/) ? "refused (no roster sheet)" : "NOT refused"}; apply ${/\] REFUSED/.test(r.line2 || "") ? "refused" : "NOT refused"}; ${r.positioned} positioned`,
    refusedNaming(r.line1, /no roster sheet/) && /\] REFUSED/.test(r.line2 || "") && r.positioned === 0, (r.line1 || "no [role-split] line").slice(0, 160));
  r = await rosterScenario(tree, { env: { UID1723_KOZMAN_COMPANY_ID: String(B), UID1723_BENCHMARK_COMPANY_ID: String(K) } });
  check(tree, "R2", "company-id settings swapped: refused, naming an account the sheet lists at Kozman whose company reads as Benchmark",
    "refused: sheet says Kozman, account reads Benchmark", refusedNaming(r.line1, /at Kozman, but the account's company is Benchmark/) ? "refused: sheet says Kozman, account reads Benchmark" : `NOT (${(r.line1 || "no line").slice(0, 120)})`,
    refusedNaming(r.line1, /at Kozman, but the account's company is Benchmark/));
  r = await rosterScenario(tree, { mutate: (d) => ({ people: d.people.map((x) => (x.email === "a15@authority.example.test" ? { ...x, company: "benchmark", position: "Business Operations Executive" } : x)) }) });
  check(tree, "R3", "the sheet lists Monique (#15) only at Benchmark: refused, naming #15 and Benchmark",
    "refused naming #15 at Benchmark", refusedNaming(r.line1, /#15 Monique Whitlock: the sheet lists \S+ at Benchmark, but the account's company is Kozman/) ? "refused naming #15 at Benchmark" : `NOT (${(r.line1 || "no line").slice(0, 120)})`,
    refusedNaming(r.line1, /#15 Monique Whitlock: the sheet lists \S+ at Benchmark, but the account's company is Kozman/));
  r = await rosterScenario(tree, { mutate: (d) => ({ people: d.people.map((x) => (x.email === "a7@authority.example.test" ? { ...x, position: "Sr. Tax Associate" } : x)) }) });
  check(tree, "R4", "the sheet gives Harlan (#7) another title: refused, naming #7",
    "refused naming #7", refusedNaming(r.line1, /#7 Harlan Ingram: the sheet names "Sr\. Tax Associate"/) ? "refused naming #7" : `NOT (${(r.line1 || "no line").slice(0, 120)})`,
    refusedNaming(r.line1, /#7 Harlan Ingram: the sheet names "Sr\. Tax Associate"/));
  r = await rosterScenario(tree, { mutate: (d) => ({ people: d.people.filter((x) => x.email !== "a9@authority.example.test") }) });
  check(tree, "R5", "the sheet omits Acton Alcott (#9), whom the plan would position: refused, naming #9",
    "refused naming #9", refusedNaming(r.line1, /#9 Acton Alcott: the plan would put it on kozman\.tax_associate, but the roster sheet does not list/) ? "refused naming #9" : `NOT (${(r.line1 || "no line").slice(0, 120)})`,
    refusedNaming(r.line1, /#9 Acton Alcott: the plan would put it on kozman\.tax_associate, but the roster sheet does not list/));
  r = await rosterScenario(tree, { apply: true, applyMutate: (d) => ({ people: [...d.people, { name: "Extra Person", email: "extra@authority.example.test", company: "kozman", position: "Tax Associate" }] }) });
  check(tree, "R6", "plan with the correct sheet, apply with a different sheet: the hash binds the sheet, the apply refuses; nobody positioned",
    "planned; apply refused (hash); 0 positioned", `${r.hash && !/would be REFUSED/.test(r.line1) ? "planned" : "NOT planned"}; apply ${/\] REFUSED[^|]*live stores give/.test(r.line2 || "") ? "refused (hash)" : "NOT refused"}; ${r.positioned} positioned`,
    Boolean(r.hash) && !/would be REFUSED/.test(r.line1) && /\] REFUSED[^|]*live stores give/.test(r.line2 || "") && r.positioned === 0, (r.line2 || "no apply line").slice(0, 160));
  r = await rosterScenario(tree, { apply: true });
  check(tree, "R7", "control: the correct sheet plans cleanly (24 people) and the apply applies",
    "not refused; roster sheet 24 people; applied", `${/would be REFUSED/.test(r.line1) || !r.hash ? "REFUSED or no plan" : "not refused"}; ${(r.line1.match(/roster sheet [^,.]*/) || ["no sheet count"])[0]}; ${/\] APPLIED:/.test(r.line2 || "") ? "applied" : "NOT applied"}`,
    Boolean(r.hash) && !/would be REFUSED/.test(r.line1) && /roster sheet 24 people/.test(r.line1) && /\] APPLIED:/.test(r.line2 || ""), (r.line1 || "no line").slice(0, 160));
  if (process.env.RSX_WORKBOOK) {
    r = await rosterScenario(tree, { env: { ROLE_SPLIT_ROSTER: path.resolve(process.env.RSX_WORKBOOK) } });
    check(tree, "R8", "the operator's .xlsx is read through the server's workbook reader: 32 people; refused (this fixture's emails are not in it)",
      "roster sheet 32 people; refused", `${(r.line1.match(/roster sheet [^,.;]*/) || ["no sheet count"])[0]}; ${/would be REFUSED/.test(r.line1) ? "refused" : "NOT refused"}`,
      /roster sheet 32 people/.test(r.line1) && /would be REFUSED/.test(r.line1));
  }
}

process.on("exit", () => { try { current?.kill(); } catch {} try { removeMutantCopy(); } catch {} });
if (MUTANT && process.env.RSX_ONLY !== "change") { console.error("a mutant run grades the change copy only: set RSX_ONLY=change"); process.exit(4); }
// RSX_ONLY=change (a mutant run): grade that one tree, print its red rows, exit 3 (a partial run is not a verdict).
const ONLY = process.env.RSX_ONLY ? [process.env.RSX_ONLY] : ["base", "prev", "change"];
for (const t of ONLY) { await runTree(t); if (!process.env.RSX_SKIP_ROSTER) await runRosterRows(t); }
if (process.env.RSX_OUT) fs.writeFileSync(process.env.RSX_OUT, JSON.stringify(results, null, 1));
let exit = 0;
console.log("\nSUMMARY");
if (process.env.RSX_ONLY) { console.log(`  PARTIAL (${process.env.RSX_ONLY}) red: [${results[process.env.RSX_ONLY].filter((r) => !r.ok).map((r) => r.row).sort().join(" ")}]`); process.exit(3); }
for (const t of ["base", "prev", "change"]) {
  const red = results[t].filter((r) => !r.ok).map((r) => r.row).sort();
  const want = [...PREDICTED_RED[t]].sort();
  const match = JSON.stringify(red) === JSON.stringify(want);
  if (!match) exit = 1;
  console.log(`  ${t.padEnd(6)} red: [${red.join(" ")}]  predicted: [${want.join(" ")}]  ${match ? "as predicted" : "MISMATCH"}`);
}
process.exit(exit);
