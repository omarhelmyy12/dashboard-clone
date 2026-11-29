// ROLE-SPLIT REHEARSAL — the before-and-after table the operator approves, produced by the real server.
//
// Input: the two pages the LIVE server (330b8502) serves to the Administrator, saved as files:
//   RS_PAGES/live-accounts.json   GET /integrations/odoo/accounts   (every account + the server's own resolvedCapabilities)
//   RS_PAGES/live-roles.json      GET /integrations/odoo/roles      (the stored rows AFTER the startup repair, and the
//                                                                    server's own roleTemplates)
// Neither carries a password or token hash (publicAccount strips them), and neither is modified.
//
// THE CRM KEYS. The live server runs with CRM_ROLLOUT unset (rollout=admin), so its accounts page HIDES the six CRM
// keys (crmPipeline, crmFull, crmStartWork, crmSign, crmHandover, crmAssignPm) from every account but the exact
// Administrator. The split must still carry them onto the position rows: if it does not, every CRM position loses the
// CRM the moment it is opened (CRM_ROLLOUT=all). So this rehearsal never takes anyone's access from a filtered page:
//   - TODAY is the deployed resolver (RS_BASE_TREE) run over the page's own rows: raw, CRM keys included;
//   - AFTER is the changed server's /accounts with CRM_ROLLOUT=all pinned on every scratch boot (raw too), checked
//     against its own stores re-read from disk;
//   - the accounts page is used only to prove step 1: the raw result, put through the SAME visibility rule as the live
//     server (RS_LIVE_CRM_ROLLOUT), must reproduce it for every account.
// CRM_ROLLOUT is never inherited from the shell: every CRM_* variable is removed from a scratch boot's environment,
// CRM_ROLLOUT=all is set, and each boot must print "[crm] rollout=all" itself.
//
// What it does, in order, and what each step proves:
//   1. REPRODUCE: the deployed resolver over the server's own rows, filtered by the live rollout rule, gives the server's
//      own resolvedCapabilities for EVERY account, by name; the page's roleTemplates equal the deployed templates, key by
//      key (that is the page's own unfiltered statement of who is granted the hidden keys). A planted mismatch in each
//      comparison must be caught, so neither comparison can pass by construction.
//   1b. CRM HOLDERS (non-vacuity): names every account other than the Administrator that holds a CRM key today, with the
//      keys. STOPS if there are none while such an account holds a CRM template: "today" would not be raw.
//   2. BUILD a scratch store from the pages (a fixture password on #1 only, so this harness can sign in to its own
//      scratch server; the full one-shot ledger; the account-id mark).
//   3. BOOT the change (RS_TREE) on it WITHOUT ROLE_SPLIT_APPLY: it must say NOT APPLIED and name the plan hash. A plan
//      the server would refuse STOPS here, with each refusal on its own line and the CRM holders it names.
//   4. BOOT again WITH ROLE_SPLIT_APPLY=<that hash>: it must say APPLIED; its own re-read must pass.
//   5. READ the server's own /accounts and the stores from disk; BOOT a third time, require the steady line, and re-read
//      the stores: the third boot must change nobody's access.
//   6. TABLE: every account, by name: today (raw) vs after (the changed server's), every capability gained or lost, the
//      CRM keys today and after by name, and the account status before and after.
//   6b. CRM CARRY: every CRM holder keeps exactly its CRM keys.
//   6c. CONTROL: strip the CRM keys from every position row of the applied store and run the SAME invariant: it must flag
//      exactly the CRM holders whose keys come from a position row (named), or the invariant is blind to them. STOPS
//      otherwise.
//   7. INVARIANT: every account identical, or differing only as approved. Exit 0 only then.
// Odoo is a dead loopback port (never a real host). Every scratch path is deleted at the end.
//
// Usage: RS_PAGES=<dir> [RS_LIVE_CRM_ROLLOUT=admin|all (default admin: what the live server runs)]
//        [RS_TREE=<change tree, default this checkout>] [RS_BASE_TREE=<checkout of the deployed commit, default D:/r51-base>]
//        [RS_PORT=5910] [RS_KOZMAN=1 RS_BENCHMARK=2] [RS_OUT=<dir for table.md and table.json>]
//        [RS_ROSTER=<the roster workbook .xlsx, or a .json { people: [ { name, email, company, position } ] }>]
//        node docs/role-split-rehearsal.mjs
// RS_BASE_TREE must be at the deployed commit (docs/lib/role-split-trees.mjs checks it; RSX_BASE_HEAD overrides 330b8502).
// RS_LIVE_CRM_ROLLOUT: the CRM_ROLLOUT of the server the pages were saved from. Anything but exactly "admin" or "all"
// exits 2. A wrong value STOPS at step 1 (the CRM holders fail to reproduce), so it cannot be guessed past.
// RS_ROSTER: the LIVE rehearsal passes the operator's workbook, which the server reads as ROLE_SPLIT_ROSTER and binds into
// the plan hash; the real apply must name the same file. A .json roster is read the way the server reads one. Without
// RS_ROSTER the harness writes a sheet from the store itself (fine for synthetic pages, meaningless for the live table).
//
// PREDICTIONS (written before the first run of the CRM rows; graded on the synthetic pages under
// scratchpad/roles/synthetic-pages-a23a03c/, served by D:/r50-base with CRM_ROLLOUT unset: 24 accounts, all twenty
// positions held, the hr_head row stamped v1 without CRM keys; RS_ROSTER = the roster.json built from the same store):
//   REAL (RS_TREE = this checkout, rollout admin): exit 0.
//     1: 24 of 24 reproduced under the rollout=admin rule; without the rule 11 would not; templates 11 of 11; both planted
//        mismatches caught.
//     1b: 11 CRM holders, 54 account-key pairs: #15 (5, no crmSign: its own deny), #16 (6, through the v1 survival rule),
//        #17 (6), #18 (4), #19 (4), #26 (5: crmHandover is its own allow), #27 (4), #28 (4), #29 (6, survival rule),
//        #30 (6), #31 (4).
//     3: NOT APPLIED, 20 position rows, 21 accounts positioned, 3 kept on their row, disable #16, roster 21 people.
//     5: steady; the third boot changes nobody (24 of 24).
//     6: server and disk agree for 24 of 24; 9 differ from today: +receiveApprovalNotices for #1, #2, #7, #8, #17, #18,
//        #19, #20, and #16 active -> disabled. 6b: 11 of 11 holders keep exactly their CRM keys.
//     6c: the stripped store flags exactly #15, #17, #18, #19, #26, #27, #28, #29, #30, #31; #16 is out of reach (no
//        position row). 7: 24 of 24.
//   BASE FIRST (RS_TREE = D:/r50-base): exit 1 at step 3, "NO [role-split] LINE" (the deployed code has no split).
//   MX1 (scratch copy; server/role-split.mjs baseCapabilities drops the six CRM keys): exit 1 at step 3; the refusal
//     names exactly the ten positioned holders #15, #17, #18, #19, #26, #27, #28, #29, #30, #31 as losing CRM keys (#26
//     keeps crmHandover, its own allow); #16 is not named.
//   MXS (scratch copy; server/index.js crmReleasedFor ignores CRM_ROLLOUT, so the changed server hides the CRM keys even
//     when it is opened): steps 1 to 5 pass; 6: server and disk agree for 13 of 24; 6b: 0 of 11 carried; 6c passes (it
//     reads the disk); 7 names the 11 holders as NOT APPROVED; exit 1.
//   MH (scratch copy of THIS file without the CRM_ROLLOUT pin in boot()): exit 1 at boot 1, the server did not print
//     "[crm] rollout=all".
//   ROLLOUT WRONG: RS_LIVE_CRM_ROLLOUT=all on the admin pages, and admin on pages saved under CRM_ROLLOUT=all: exit 1 at
//     step 1, MISMATCH for exactly the 11 holders (resolver only / page only: their CRM keys). all on the rollout=all
//     pages: exit 0 with the same plan hash as REAL (the pages differ only in derived fields). "bogus": exit 2.
// GRADED 2026-09-24: every prediction above held, on this checkout and on an unedited scratch copy of it (REAL-COPY,
// exit 0, same plan hash). Not predicted: MXS also reports 16 accounts differing from today, the 9 approved changes and
// the 11 holders together (#16, #17, #18 and #19 are in both).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { pathToFileURL, fileURLToPath } from "node:url";
import { rosterEnv } from "./lib/role-split-roster.mjs";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";
import { baseTree, headOf } from "./lib/role-split-trees.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TREE = path.resolve(process.env.RS_TREE || path.join(HERE, ".."));
const BASE_TREE = baseTree(process.env.RS_BASE_TREE);
const PAGES = process.env.RS_PAGES ? path.resolve(process.env.RS_PAGES) : null;
const LIVE_ROLLOUT = process.env.RS_LIVE_CRM_ROLLOUT === undefined || process.env.RS_LIVE_CRM_ROLLOUT === "" ? "admin" : process.env.RS_LIVE_CRM_ROLLOUT;
const PORT = Number(process.env.RS_PORT || 5910);
const COMPANY = { kozman: Number(process.env.RS_KOZMAN || 1), benchmark: Number(process.env.RS_BENCHMARK || 2) };
const OUT = process.env.RS_OUT ? path.resolve(process.env.RS_OUT) : null;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const PW = `Rehearsal-${crypto.randomBytes(6).toString("hex")}!`;
const FAKE = (what) => `fake-${what}-${crypto.randomBytes(9).toString("hex")}`;
const LEDGER = ["2026-07-add-managemembers-capability", "2026-07-add-senior-role", "2026-07-declare-stage-phases",
  "2026-07-drop-dead-page-keys", "2026-07-drop-stored-clientname", "2026-07-manager-lost", "2026-07-remove-odoo-admin-role",
  "2026-07-revalidate-stage-phase-pins", "2026-07-role-rank-hierarchy", "2026-08-add-manageclientcontacts-capability",
  "2026-08-add-runfirmwidejobs-capability", "seed-project-managers-from-engagements"];
const DERIVED = ["resolvedCapabilities", "securityRank", "clientName", "hasPassword", "odooUserId", "odooUserLink", "effectiveActions"];

if (!PAGES) { console.error("RS_PAGES is required (the folder holding live-accounts.json and live-roles.json)"); process.exit(2); }
if (!["admin", "all"].includes(LIVE_ROLLOUT)) { console.error(`RS_LIVE_CRM_ROLLOUT must be exactly "admin" or "all" (the live server's CRM_ROLLOUT), not ${JSON.stringify(LIVE_ROLLOUT)}`); process.exit(2); }
let scratch = null;
const cleanup = () => { if (scratch) { try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {} } };
const fail = (msg) => { cleanup(); console.error(`STOP: ${msg}`); process.exit(1); };
const readJson = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const accountsPage = readJson(path.join(PAGES, "live-accounts.json"));
const rolesPage = readJson(path.join(PAGES, "live-roles.json"));
if (accountsPage.scoped) fail(`the accounts page is a SCOPED view (${accountsPage.scoped}); it must be read as the Administrator`);
const liveAccounts = accountsPage.accounts; const liveRoles = rolesPage.roles;
if (!Array.isArray(liveAccounts) || !Array.isArray(liveRoles)) fail("expected {accounts:[...]} and {roles:[...]}");
if (!Array.isArray(rolesPage.roleTemplates)) fail("the roles page has no roleTemplates: save it from GET /integrations/odoo/roles on the live server");
const pageHash = crypto.createHash("sha256").update(fs.readFileSync(path.join(PAGES, "live-accounts.json"))).update(fs.readFileSync(path.join(PAGES, "live-roles.json"))).digest("hex");

const baseModel = await import(pathToFileURL(path.join(BASE_TREE, "shared/company-role-model.mjs")).href);
// The list the live server's rollout filter removes (crmVisibleCapabilities filters CRM_CAPABILITY_KEYS), from the
// deployed tree itself, so step 1 applies the server's own list rather than a copy of it.
const baseCrm = await import(pathToFileURL(path.join(BASE_TREE, "server/crm-core.mjs")).href);
const newModel = await import(pathToFileURL(path.join(TREE, "shared/company-role-model.mjs")).href);
const ORDER = newModel.CAPABILITY_KEYS;
const ordered = (xs) => ORDER.filter((k) => xs.includes(k)).concat([...xs].filter((k) => !ORDER.includes(k)).sort());
const same = (p, q) => JSON.stringify(p) === JSON.stringify(q);
const CRM_KEYS = [...baseCrm.CRM_CAPABILITY_KEYS];
if (!same([...CRM_KEYS].sort(), [...(newModel.CRM_POSITION_KEYS || [])].sort())) fail(`the change tree's CRM keys [${newModel.CRM_POSITION_KEYS || []}] are not the deployed ones [${CRM_KEYS}]; "CRM keys after" would measure a different list`);
const crmOf = (xs) => xs.filter((k) => CRM_KEYS.includes(k));
const tag = (a) => `#${a.id} ${a.name}`;
const headLabel = (tree) => (fs.existsSync(path.join(tree, ".git")) ? headOf(tree).slice(0, 12) : "") || "not a git checkout";
console.log(`0. INPUTS: pages ${PAGES} (sha256 ${pageHash.slice(0, 16)}…); live CRM_ROLLOUT=${LIVE_ROLLOUT}${LIVE_ROLLOUT === "admin" ? " (the accounts page hides the CRM keys from everyone but the Administrator)" : ""}; `
  + `change tree ${TREE} (${headLabel(TREE)}); base tree ${BASE_TREE} (${headLabel(BASE_TREE)}); every scratch boot runs CRM_ROLLOUT=all`);

// ── 1. reproduce the running server's figures ───────────────────────────────────────────────────────
// The live server's rule (server/index.js crmReleasedFor + crmVisibleCapabilities): the CRM keys are shown only when
// CRM_ROLLOUT is exactly "all", or to the exact Administrator.
const released = (a) => LIVE_ROLLOUT === "all" || baseModel.isExactAdministrator(a);
const visible = (a, caps) => (released(a) ? caps : caps.filter((k) => !CRM_KEYS.includes(k)));
const today = new Map(liveAccounts.map((a) => [a.id, ordered([...baseModel.resolveCapabilities(a, liveRoles)])]));
let reproduced = 0; let ruleMatters = 0; const mismatches = [];
for (const a of liveAccounts) {
  const server = ordered(a.resolvedCapabilities || []);
  const mine = visible(a, today.get(a.id));
  if (!same(today.get(a.id), mine)) ruleMatters += 1;
  if (same(server, mine)) { reproduced += 1; continue; }
  const pageOnly = server.filter((k) => !mine.includes(k)); const mineOnly = mine.filter((k) => !server.includes(k));
  mismatches.push(`${tag(a)}: page ${server.length}, resolver under rollout=${LIVE_ROLLOUT} ${mine.length} (page only: [${pageOnly.join(", ")}]; resolver only: [${mineOnly.join(", ")}])`);
}
const probe = liveAccounts.find((a) => (a.resolvedCapabilities || []).length);
const controlCaught = probe ? !same(ordered(probe.resolvedCapabilities.slice(1)), visible(probe, today.get(probe.id))) : false;
// The templates: every key the page lists, with exactly the deployed capabilities, and none missing.
const templateDiffs = (pageTemplates, modelTemplates) => {
  const out = []; const pageBy = new Map(pageTemplates.map((t) => [t?.key, t]));
  for (const t of modelTemplates) {
    const p = pageBy.get(t.key);
    if (!p) { out.push(`${t.key}: missing from the page`); continue; }
    const pc = Array.isArray(p.capabilities) ? p.capabilities : [];
    const missing = t.capabilities.filter((k) => !pc.includes(k)); const extra = pc.filter((k) => !t.capabilities.includes(k));
    if (missing.length || extra.length || pc.length !== t.capabilities.length) out.push(`${t.key}: page lacks [${missing.join(", ")}], page adds [${extra.join(", ")}]`);
  }
  for (const p of pageTemplates) if (!modelTemplates.some((t) => t.key === p?.key)) out.push(`${p?.key}: on the page, not in the deployed model`);
  return out;
};
const tplDiffs = templateDiffs(rolesPage.roleTemplates, baseModel.ROLE_TEMPLATES);
const plantedTpl = rolesPage.roleTemplates.map((t) => ({ ...t, capabilities: [...(t.capabilities || [])] }));
const plantedAt = plantedTpl.find((t) => t.capabilities.includes("crmAssignPm"));
if (plantedAt) plantedAt.capabilities = plantedAt.capabilities.filter((k) => k !== "crmAssignPm");
const tplControlCaught = Boolean(plantedAt) && same(templateDiffs(plantedTpl, baseModel.ROLE_TEMPLATES), [`${plantedAt.key}: page lacks [crmAssignPm], page adds []`]);
console.log(`1. REPRODUCE: ${reproduced} of ${liveAccounts.length} accounts' server figures reproduced by the deployed resolver under the rollout=${LIVE_ROLLOUT} rule `
  + `(without the rule, ${ruleMatters} would not); planted mismatch caught: ${controlCaught}. `
  + `Templates: ${baseModel.ROLE_TEMPLATES.length - tplDiffs.length} of ${baseModel.ROLE_TEMPLATES.length} on the page equal the deployed ones; planted template difference caught: ${tplControlCaught}`);
for (const m of mismatches) console.log(`   MISMATCH ${m}`);
for (const m of tplDiffs) console.log(`   TEMPLATE ${m}`);
if (mismatches.length || !controlCaught) fail(`the deployed resolver does not reproduce the server's own figures under rollout=${LIVE_ROLLOUT}${mismatches.length ? " (is RS_LIVE_CRM_ROLLOUT what the live server runs?)" : ""}`);
if (tplDiffs.length || !tplControlCaught) fail("the roles page's roleTemplates are not the deployed templates");

// ── 1b. who holds CRM keys today (non-vacuity) ──────────────────────────────────────────────────────
const holders = liveAccounts.filter((a) => !baseModel.isExactAdministrator(a) && crmOf(today.get(a.id)).length).sort((p, q) => p.id - q.id);
const crmTemplateHeld = liveAccounts.filter((a) => !baseModel.isExactAdministrator(a)
  && crmOf([...(baseModel.ROLE_TEMPLATE_BY_KEY[baseModel.accountRoleTemplateKey(a)]?.capabilities || [])]).length);
const pairs = holders.reduce((n, a) => n + crmOf(today.get(a.id)).length, 0);
console.log(`1b. CRM HOLDERS: ${holders.length} account(s) other than the Administrator hold CRM keys today (${pairs} account-key pairs)`
  + `${holders.length && LIVE_ROLLOUT === "admin" ? ", none of them shown on the accounts page until the CRM is opened" : ""}${holders.length ? ":" : "."}`);
for (const a of holders) console.log(`   ${tag(a)}: ${crmOf(today.get(a.id)).join(", ")}`);
if (!holders.length && crmTemplateHeld.length) fail(`nobody but the Administrator holds a CRM key, yet ${crmTemplateHeld.map(tag).join(", ")} hold a CRM template: "today" is not being read raw`);

// ── 2. the scratch store ────────────────────────────────────────────────────────────────────────────
scratch = fs.mkdtempSync(path.join(os.tmpdir(), "rs-rehearsal-"));
const data = path.join(scratch, "data"); const sessions = path.join(scratch, "sessions");
fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(sessions, { recursive: true });
const hash = (p) => { const salt = crypto.randomBytes(16).toString("hex"); return `${salt}:${crypto.scryptSync(p, salt, 64).toString("hex")}`; };
const admin = liveAccounts.find((a) => a.roleKey === "admin" && a.status === "active");
if (!admin) fail("no active Administrator on the accounts page");
const storeAccounts = liveAccounts.map((a) => {
  const row = { ...a }; for (const k of DERIVED) delete row[k];
  if (a.id === admin.id) row.passwordHash = hash(PW);   // fixture credential for THIS scratch copy only
  return row;
});
fs.writeFileSync(path.join(data, "accounts.json"), JSON.stringify(storeAccounts, null, 1));
fs.writeFileSync(path.join(data, "roles.json"), JSON.stringify(liveRoles.map((r) => { const x = { ...r }; delete x.effectiveActions; return x; }), null, 1));
fs.writeFileSync(path.join(data, "role-migrations.json"), JSON.stringify(LEDGER, null, 1));
fs.writeFileSync(path.join(data, "account-sequence.json"), JSON.stringify({ highWater: Math.max(...liveAccounts.map((a) => Number(a.id) || 0)) }));

const answers = async () => { try { await fetch(`${ORIGIN}/integrations/odoo/me`); return true; } catch { return false; } };
async function boot(extraEnv, label) {
  // The port must be free before the spawn, so every figure below comes from THIS harness's server.
  if (await answers()) fail(`${label}: something already answers on :${PORT} before the scratch server started`);
  const env = { ...process.env };
  for (const k of Object.keys(env)) {
    if (/^(ODOO|SMTP|AZURE|ADMIN|UID17|ROLE_SPLIT|CRM_|MAIL|EMAIL|GRAPH|SESSION_SECRET|DATA_DIR|SESSION_DIR|DOTENV|API_PORT|PORT$|APP_BASE_URL|ROUTE_AUTHORITY|WORKSPACE_FAIL|ACCOUNT_SEQUENCE)/i.test(k)) delete env[k];
  }
  Object.assign(env, { DATA_DIR: data, SESSION_DIR: sessions, API_PORT: String(PORT), NODE_ENV: "development",
    TMPDIR: scratch, TMP: scratch, TEMP: scratch, DOTENV_CONFIG_PATH: path.join(scratch, "absent.env"),
    ODOO_URL: loopbackOdooUrl("http://127.0.0.1:9/rehearsal"), ODOO_DB: "kozmandb",
    // Random fake secrets: the server suppresses any output line containing a configured secret's VALUE, so a
    // fake password that is an ordinary word ("rehearsal") would silently swallow the [role-split] line.
    ODOO_USERNAME: FAKE("user"), ODOO_PASSWORD: FAKE("pw"), ODOO_API_KEY: FAKE("key"), APP_BASE_URL: "https://rehearsal.example.test",
    ADMIN_EMAIL: "", ADMIN_PASSWORD: "", AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111",
    AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222", AZURE_CLIENT_SECRET: FAKE("azure"), AZURE_REDIRECT_URI: `${ORIGIN}/auth/callback`,
    UID1723_KOZMAN_COMPANY_ID: String(COMPANY.kozman), UID1723_BENCHMARK_COMPANY_ID: String(COMPANY.benchmark), ...(process.env.RS_ROSTER ? { ROLE_SPLIT_ROSTER: path.resolve(process.env.RS_ROSTER) } : rosterEnv(data)), ROLE_SPLIT_APPLY: "", ...extraEnv,
    // The CRM opened, on every scratch boot: the changed server's /accounts then shows the CRM keys it would hide.
    CRM_ROLLOUT: "all" });
  const srv = spawn(process.execPath, ["server/index.js"], { cwd: TREE, env, stdio: ["ignore", "pipe", "pipe"] });
  let logs = ""; let exited = false;
  srv.stdout.on("data", (d) => (logs += d)); srv.stderr.on("data", (d) => (logs += d)); srv.on("exit", () => (exited = true));
  let up = false;
  for (let i = 0; i < 160 && !up && !exited; i += 1) {
    up = await answers();
    if (!up) await new Promise((r) => setTimeout(r, 250));
  }
  const stop = async () => {
    srv.kill();
    for (let i = 0; i < 40 && (!exited || await answers()); i += 1) await new Promise((r) => setTimeout(r, 150));
  };
  if (!up || exited) { await stop(); fail(`${label}: the scratch server did not come up on :${PORT} (${/EADDRINUSE/.test(logs) ? "port held by another process" : exited ? "it exited" : "no answer"})\n${logs.slice(-1500)}`); }
  await new Promise((r) => setTimeout(r, 200));
  if (!logs.includes("[crm] rollout=all")) { await stop(); fail(`${label}: the scratch server did not print "[crm] rollout=all", so its /accounts would hide the CRM keys\n${logs.slice(-1500)}`); }
  return { logs: () => logs, stop };
}
const splitLine = (logs) => logs.split(/\r?\n/).filter((l) => l.startsWith("[role-split]"));

// ── 3. plan ─────────────────────────────────────────────────────────────────────────────────────────
let s = await boot({}, "boot 1");
const planLines = splitLine(s.logs()); await s.stop();
const planText = planLines.join(" ");
const planHash = planText.match(/plan ([0-9a-f]{64})/)?.[1];
console.log(`3. PLAN (boot without ROLE_SPLIT_APPLY): ${planText || "NO [role-split] LINE"}`);
if (!planHash || !/NOT APPLIED/.test(planText)) { const tail = s.logs().slice(-2500); fail(`the first boot did not report a plan
${tail}`); }
if (/would be REFUSED/.test(planText)) {
  const refusals = (planText.split("it would be REFUSED: ")[1] || "").replace(/\. To apply the approved rehearsal[\s\S]*$/, "").split(" | ");
  for (const r of refusals) console.log(`   REFUSED ${r}`);
  const named = holders.filter((a) => refusals.some((r) => r.startsWith(`#${a.id} `)));
  console.log(`   CRM holders the refusal names: ${named.length} of ${holders.length}${named.length ? `: ${named.map(tag).join(", ")}` : ""}`
    + `${named.length < holders.length ? `; not named: ${holders.filter((a) => !named.includes(a)).map(tag).join(", ")}` : ""}`);
  fail("the plan would be refused — see the lines above");
}

// ── 4. apply ────────────────────────────────────────────────────────────────────────────────────────
s = await boot({ ROLE_SPLIT_APPLY: planHash }, "boot 2");
const applyLines = splitLine(s.logs());
console.log(`4. APPLY (boot with ROLE_SPLIT_APPLY=${planHash.slice(0, 16)}…): ${applyLines.join(" ") || "NO [role-split] LINE"}`);
if (!/\] APPLIED:/.test(applyLines.join(" "))) { await s.stop(); fail("the apply boot did not apply"); }

// ── 5. read the changed server's own figures, and the stores from disk ──────────────────────────────
const signin = await fetch(`${ORIGIN}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: admin.email, password: PW }) });
const cookie = (signin.headers.get("set-cookie") || "").split(";")[0];
const after = await (await fetch(`${ORIGIN}/integrations/odoo/accounts`, { headers: { cookie } })).json();
await s.stop();
if (signin.status !== 200 || !Array.isArray(after.accounts) || after.scoped) fail(`could not read the changed server's own /accounts (sign-in ${signin.status})`);
const diskAccounts = readJson(path.join(data, "accounts.json")); const diskRoles = readJson(path.join(data, "roles.json"));
s = await boot({}, "boot 3");
const steadyLines = splitLine(s.logs()); await s.stop();
const disk3Accounts = readJson(path.join(data, "accounts.json")); const disk3Roles = readJson(path.join(data, "roles.json"));
const disk3ById = new Map(disk3Accounts.map((a) => [a.id, a]));
const movedAtBoot3 = diskAccounts.filter((d) => !same(ordered([...newModel.resolveCapabilities(d, diskRoles)]), ordered([...newModel.resolveCapabilities(disk3ById.get(d.id), disk3Roles)]))
  || (d.status ?? null) !== (disk3ById.get(d.id)?.status ?? null));
console.log(`5. STEADY (third boot, no variable): ${steadyLines.join(" ")} Re-read from disk after it: ${diskAccounts.length - movedAtBoot3.length} of ${diskAccounts.length} accounts' access and status unchanged by the third boot`
  + `${movedAtBoot3.length ? `; CHANGED: ${movedAtBoot3.map(tag).join(", ")}` : ""}.`);
if (!/\] applied: 20 position row\(s\)/.test(steadyLines.join(" ")) || !/ 0 naming a row that does not exist/.test(steadyLines.join(" "))) fail("the steady line is not what an applied store reports");

// ── 6. the table ────────────────────────────────────────────────────────────────────────────────────
const serverAfter = new Map(after.accounts.map((a) => [a.id, a]));
const diskById = new Map(diskAccounts.map((a) => [a.id, a]));
// The roster sheet as the server read it: the operator's workbook (or .json roster) through the change tree's own
// reader, or the roster this harness wrote from the store. Shown next to each account so a swapped company stands out.
const COMPANY_LABEL = { [COMPANY.kozman]: "Kozman", [COMPANY.benchmark]: "Benchmark" };
const KEY_LABEL = { kozman: "Kozman", benchmark: "Benchmark" };
let sheetRows = [];
{
  const rec = await import(pathToFileURL(path.join(TREE, "server/company-account-reconciliation.mjs")).href);
  const file = process.env.RS_ROSTER ? path.resolve(process.env.RS_ROSTER) : null;
  if (file && /\.json$/i.test(file)) {
    // The same rows server/index.js loadRoleSplitRoster makes from a .json roster, read by the same reader.
    const doc = readJson(file);
    const sheets = [["kozman", "Kozman & Co User Accounts"], ["benchmark", "Benchmark User Accounts"]].map(([company, name]) => ({ name,
      rows: (doc.people || []).filter((p) => String(p?.company || "").toLowerCase() === company)
        .map((p, i) => [String(i + 1), String(p.name || p.email || ""), String(p.email || ""), String(p.position || ""), "Active", ""]) }));
    sheetRows = rec.desiredRosterAccounts(sheets, COMPANY).desired;
  } else if (file) sheetRows = rec.desiredRosterAccounts(rec.parseRosterWorkbook(file), COMPANY).desired;
  else {
    const doc = readJson(path.join(scratch, "role-split-roster.json"));
    sheetRows = (doc.people || []).map((x) => ({ email: String(x.email).toLowerCase(), companyId: COMPANY[x.company], companyKey: x.company, position: x.position }));
  }
}
const sheetFor = (a) => {
  const mine = sheetRows.filter((r) => String(r.email).toLowerCase() === String(a.email || "").trim().toLowerCase());
  const match = mine.find((r) => Number(r.companyId) === Number(a.companyId));
  if (match) return { text: `${KEY_LABEL[match.companyKey]} · ${match.position}`, agrees: true };
  if (mine.length) return { text: `**only at ${mine.map((r) => KEY_LABEL[r.companyKey]).join(" and ")}**`, agrees: false };
  return { text: "not in the sheet", agrees: null };
};
const withDiff = (r, afterSet) => ({ ...r, after: afterSet, gained: afterSet.filter((c) => !r.before.includes(c)), lost: r.before.filter((c) => !afterSet.includes(c)), crmAfter: crmOf(afterSet) });
const rows = []; let serverDiskAgree = 0;
for (const live of [...liveAccounts].sort((p, q) => p.id - q.id)) {
  const a = serverAfter.get(live.id); const d = diskById.get(live.id);
  const before = today.get(live.id);                       // raw: the deployed resolver on the live stores
  const afterSet = ordered(a?.resolvedCapabilities || []);   // raw: the changed server, CRM_ROLLOUT=all
  const fromDisk = ordered([...newModel.resolveCapabilities(d, diskRoles)]);
  if (same(fromDisk, afterSet)) serverDiskAgree += 1;
  const positionCompany = d?.positionKey ? KEY_LABEL[newModel.POSITION_BY_KEY[d.positionKey]?.company] || "?" : null;
  const sheet = sheetFor(live);
  const company = COMPANY_LABEL[live.companyId] || (live.companyId ? `id ${live.companyId}` : "none");
  rows.push(withDiff({ id: live.id, name: live.name, companyId: live.companyId ?? null, company, title: live.position ?? "", roleKey: live.roleKey,
    positionKey: d?.positionKey ?? null, positionCompany, sheet: sheet.text, sheetAgrees: sheet.agrees,
    companyMismatch: Boolean(positionCompany && positionCompany !== company) || sheet.agrees === false,
    statusBefore: live.status, statusAfter: d?.status ?? null, before, crmToday: crmOf(before),
    crmHiddenToday: !released(live) && crmOf(before).length > 0 }, afterSet));
}
const changed = rows.filter((r) => r.gained.length || r.lost.length || r.statusBefore !== r.statusAfter);
// THE INVARIANT (brief: "identical before and after, except the approved changes", account by account, by name).
// Approved, and nothing else:
//   - receiveApprovalNotices for today's approval recipients: role name manager, admin, ceo, coo or cfo, exactly the
//     names the DEPLOYED notificationAddressedTo matches (330b850 server/index.js); for them the key only renames what
//     they already receive;
//   - receiveApprovalNotices for the Operations Manager (the operator's 22 Sep decision, "today's recipients plus
//     Emam"): NOT a recipient today (his roleKey is operations), so this is a NEW recipient and the table says so.
//     (Until 24 Sep this harness counted him as a recipient today, and the table could not show the difference.)
//   - the dormant account #16: status -> disabled. It may also gain receiveApprovalNotices through its template,
//     which reaches nobody while it is disabled; the table says so.
// Any lost key is unapproved, the CRM keys included: "today" and "after" are both raw.
const RECIPIENT_NAMES = ["manager", "admin", "ceo", "coo", "cfo"];
const liveById = new Map(liveAccounts.map((a) => [a.id, a]));
const isRecipientToday = (live) => RECIPIENT_NAMES.includes(String(live.roleKey).toLowerCase());
const isDecidedNewRecipient = (live) => !isRecipientToday(live) && newModel.accountRoleTemplateKey(live) === "operations_manager";
const noticeNote = (r) => {
  if (!r.gained.includes("receiveApprovalNotices")) return "";
  const live = liveById.get(r.id);
  if (isRecipientToday(live)) return " (already receives approval requests)";
  if (isDecidedNewRecipient(live)) return " (**NEW**: starts receiving approval requests; your 22 Sep decision)";
  return " (reaches nobody: disabled)";
};
const unapprovedOf = (list) => list.filter((r) => {
  const live = liveById.get(r.id);
  const disabledNow = r.id === 16 && r.statusAfter === "disabled";
  if (r.lost.length) return true;
  if (r.gained.some((c) => c !== "receiveApprovalNotices")) return true;
  if (r.gained.includes("receiveApprovalNotices") && !isRecipientToday(live) && !isDecidedNewRecipient(live) && !disabledNow) return true;
  if (!r.after.includes("receiveApprovalNotices") && isRecipientToday(live) && r.statusAfter !== "disabled") return true;
  if (r.statusBefore !== r.statusAfter && !disabledNow) return true;
  return false;
});
const unapproved = unapprovedOf(rows);
console.log(`6. TABLE: ${rows.length} accounts; the changed server's /accounts agrees with its own stores re-read from disk for ${serverDiskAgree}; ${changed.length} account(s) differ from today.`);
for (const r of rows) {
  const diff = [r.gained.length ? `+${r.gained.join(" +")}` : "", r.lost.length ? `-${r.lost.join(" -")}` : "", r.statusBefore !== r.statusAfter ? `status ${r.statusBefore} -> ${r.statusAfter}` : ""].filter(Boolean).join("; ");
  console.log(`   #${String(r.id).padEnd(3)} ${r.name.padEnd(24)} ${String(r.company).padEnd(9)} ${String(r.positionKey ? `${r.positionKey} (${r.positionCompany})` : "(no position: " + r.roleKey + ")").padEnd(74)} ${String(r.before.length).padStart(2)} -> ${String(r.after.length).padStart(2)}  crm ${r.crmToday.length} -> ${r.crmAfter.length}  ${diff || "identical"}${r.companyMismatch ? "  *** COMPANY MISMATCH ***" : ""}`);
}

// ── 6b. the CRM keys, by person ─────────────────────────────────────────────────────────────────────
const crmRows = rows.filter((r) => r.crmToday.length || r.crmAfter.length);
const holderIds = new Set(holders.map((a) => a.id));
const carried = rows.filter((r) => holderIds.has(r.id) && same(r.crmToday, r.crmAfter));
console.log(`6b. CRM CARRY: ${carried.length} of ${holders.length} CRM holder(s) keep exactly their CRM keys${LIVE_ROLLOUT === "admin" ? " (today's are hidden until the CRM is opened)" : ""}:`);
for (const r of crmRows) {
  const lost = r.crmToday.filter((k) => !r.crmAfter.includes(k)); const gained = r.crmAfter.filter((k) => !r.crmToday.includes(k));
  console.log(`   #${String(r.id).padEnd(3)} ${r.name.padEnd(24)} today [${r.crmToday.join(", ")}]  after ${same(r.crmToday, r.crmAfter) ? "the same" : `[${r.crmAfter.join(", ")}]  LOST [${lost.join(", ")}] GAINED [${gained.join(", ")}]`}`);
}

// ── 6c. planted control: the invariant must see a CRM key a position row fails to carry ─────────────
// The applied store with the six CRM keys stripped from every position row, resolved with the change tree's resolver
// and graded by the SAME invariant. It must flag exactly the holders whose CRM keys come (at least in part) from a
// position row: the ones on a position row with a CRM key that is not their own per-account addition.
const isPositionRow = (r) => r?.positionOf && typeof r.positionOf === "object";
const strippedRoles = diskRoles.map((r) => (isPositionRow(r) ? { ...r, actions: (r.actions || []).filter((k) => !CRM_KEYS.includes(k)) } : r));
const strippedRows = rows.map((r) => withDiff(r, ordered([...newModel.resolveCapabilities(diskById.get(r.id), strippedRoles)])));
const flagged = unapprovedOf(strippedRows).map((r) => r.id).sort((p, q) => p - q);
const ownAdds = (d) => new Set([...(Array.isArray(d?.capabilities) ? d.capabilities : []), ...(Array.isArray(d?.capabilityOverrides?.allow) ? d.capabilityOverrides.allow : [])]);
const reachable = holders.filter((a) => { const d = diskById.get(a.id); return d?.positionKey && crmOf(today.get(a.id)).some((k) => !ownAdds(d).has(k)); });
const outOfReach = holders.filter((a) => !reachable.includes(a)).map((a) => `${tag(a)} (${diskById.get(a.id)?.positionKey ? "every CRM key is its own per-account addition" : "not on a position row"})`);
const controlOk = same(flagged, reachable.map((a) => a.id)) && (reachable.length > 0 || holders.length === 0);
console.log(`6c. CONTROL: with the CRM keys stripped from all ${diskRoles.filter(isPositionRow).length} position rows, the invariant flags ${flagged.length}: ${flagged.map((id) => tag(liveById.get(id))).join(", ") || "nobody"}; `
  + `expected exactly the ${reachable.length} holder(s) whose CRM keys come from a position row${outOfReach.length ? `; out of its reach: ${outOfReach.join(", ")}` : ""}. ${controlOk ? "Caught." : "NOT CAUGHT."}`);
if (!controlOk) fail(reachable.length || !holders.length ? "the invariant does not flag exactly the CRM holders when their position rows lose the CRM keys" : "no CRM holder is on a position row, so the control cannot show the invariant sees the CRM keys");

// ── the verdict, and the position rows nobody holds ──────────────────────────────────────────────────
// The table is what the operator approves, so it carries this run's verdict itself: a run that exits 1 must never
// leave a table that reads as clean. (Round 4: with an every-boot repair that stripped the CRM keys after the apply,
// the run exited 1 at step 5 but table.md was identical to a passing run's.) Position rows nobody holds are graded
// here too: no account sits on them, so no account row can show a CRM key they lack.
const unheldRows = diskRoles.filter(isPositionRow).filter((r) => !diskAccounts.some((a) => a.positionKey === r.key)).map((r) => {
  const want = crmOf([...(newModel.ROLE_TEMPLATE_BY_KEY[r.positionOf.template]?.capabilities || [])]).sort();
  const have = crmOf(r.actions || []).sort();
  return { key: r.key, template: r.positionOf.template, have, want, ok: same(have, want) };
});
const badUnheld = unheldRows.filter((u) => !u.ok);
const problems = [];
if (serverDiskAgree !== rows.length) problems.push(`the changed server's /accounts disagrees with its own stores for ${rows.length - serverDiskAgree} account(s)`);
if (unapproved.length) problems.push(`not approved: ${unapproved.map((r) => `#${r.id} ${r.name}`).join(", ")}`);
if (carried.length !== holders.length) problems.push(`${holders.length - carried.length} of ${holders.length} CRM holder(s) do not keep exactly their CRM keys`);
if (movedAtBoot3.length) problems.push(`the third boot changed ${movedAtBoot3.map(tag).join(", ")}, so the figures in this table (the second boot's) do not last`);
if (badUnheld.length) problems.push(`position row(s) nobody holds whose CRM keys are not their template's: ${badUnheld.map((u) => u.key).join(", ")}`);
const verdict = problems.length ? `FAIL: do not approve. ${problems.join("; ")}.` : "PASS: every check of this run held.";
console.log(`6d. UNHELD POSITION ROWS: ${unheldRows.length}; ${unheldRows.length - badUnheld.length} carry exactly their template's CRM keys${badUnheld.length ? `; WRONG: ${badUnheld.map((u) => `${u.key} [${u.have.join(", ")}] vs [${u.want.join(", ")}]`).join("; ")}` : ""}.`);

if (OUT) {
  fs.mkdirSync(OUT, { recursive: true });
  const crmTodayHead = LIVE_ROLLOUT === "admin" ? "CRM keys today (hidden until the CRM is opened)" : "CRM keys today";
  const keysCell = (keys) => (keys.length ? keys.join(", ") : "—");
  const todayCell = (r) => keysCell(r.crmToday) + (r.crmToday.length && LIVE_ROLLOUT === "admin" && !r.crmHiddenToday ? " (shown: the Administrator)" : "");
  const md = [`# Role split: rehearsal table`, ``, `**VERDICT: ${verdict}**`, ``, `Pages sha256 \`${pageHash}\` · plan \`${planHash}\` · change tree \`${TREE}\` · live CRM_ROLLOUT=${LIVE_ROLLOUT}`, ``,
    `Access today is the deployed resolver on the live stores, and access after is the changed server with the CRM opened, so both include the six CRM keys${LIVE_ROLLOUT === "admin" ? " that the live accounts page hides from everyone but the Administrator" : ""}.`, ``,
    `Company mix-ups: each account's company is shown beside its title, beside what the roster sheet says, and beside the company of the position it lands on. The migration refuses to apply if any of them disagree; ${rows.filter((r) => r.companyMismatch).length} row(s) here disagree.`, ``,
    `CRM holders today, other than the Administrator: ${holders.length} (${pairs} account-key pairs); ${carried.length} keep exactly their CRM keys. Control: stripping the CRM keys from every position row is flagged for ${flagged.length} of the ${reachable.length} holders whose keys come from a position row${outOfReach.length ? ` (out of its reach: ${outOfReach.join(", ")})` : ""}.`, ``,
    `The figures below are the second boot's (the apply). A third boot with no variable left ${diskAccounts.length - movedAtBoot3.length} of ${diskAccounts.length} accounts' access and status unchanged${movedAtBoot3.length ? `; it CHANGED ${movedAtBoot3.map(tag).join(", ")}` : ""}.`, ``,
    `Notices. Task-approval requests go to whoever holds receiveApprovalNotices: ${rows.filter((r) => r.gained.includes("receiveApprovalNotices") && isRecipientToday(liveById.get(r.id))).length} account(s) already receive them today by role name, ${rows.filter((r) => r.gained.includes("receiveApprovalNotices") && isDecidedNewRecipient(liveById.get(r.id))).map((r) => `#${r.id} ${r.name}`).join(", ") || "nobody"} start(s) receiving them. Monthly-closing notices go to the Administrator and the closing's Project Manager (today only the Administrator sees them). Both routing changes arrive with the new code on its first boot, not with the apply: the apply itself changes positions and #16's status only.`, ``,
    `| # | Account | Company | Title | Roster sheet (company · title) | Position after (its company) | Status | Capabilities today | After | Gained | Lost | ${crmTodayHead} | CRM keys after |`, `|---|---|---|---|---|---|---|---|---|---|---|---|---|`,
    ...rows.map((r) => `| ${r.id} | ${r.name} | **${r.company}** | ${r.title || "—"} | ${r.sheet} | ${r.positionKey ? `${r.positionKey} (**${r.positionCompany}**)` : `(none: stays on \`${r.roleKey}\`)`}${r.companyMismatch ? " ⚠ MISMATCH" : ""} | ${r.statusBefore}${r.statusAfter !== r.statusBefore ? ` → **${r.statusAfter}**` : ""} | ${r.before.length} | ${r.after.length} | ${r.gained.join(", ") || "—"}${noticeNote(r)} | ${r.lost.join(", ") || "—"} | ${todayCell(r)} | ${same(r.crmToday, r.crmAfter) ? keysCell(r.crmAfter) : `**${keysCell(r.crmAfter)}**`} |`),
    ``, `## Every account's capabilities, by name`, ``,
    ...rows.map((r) => `- **#${r.id} ${r.name}** (${r.before.length} → ${r.after.length}): ${r.after.join(", ") || "none"}`),
    ``, `## Position rows nobody holds`, ``,
    ...(unheldRows.length ? [`| Row | Template | CRM keys on the row | The template's CRM keys |`, `|---|---|---|---|`,
      ...unheldRows.map((u) => `| ${u.key} | ${u.template} | ${keysCell(u.have)} | ${keysCell(u.want)}${u.ok ? "" : " ⚠ DIFFERENT"} |`)] : [`None: every position is held.`])].join("\n");
  fs.writeFileSync(path.join(OUT, "table.md"), md + "\n");
  fs.writeFileSync(path.join(OUT, "table.json"), JSON.stringify({ verdict, problems, pageHash, planHash, liveCrmRollout: LIVE_ROLLOUT, unheldRows, crmHolders: holders.map((a) => a.id), control: { flagged, expected: reachable.map((a) => a.id) }, rows }, null, 1));
  console.log(`   written: ${path.join(OUT, "table.md")}`);
}
cleanup();
console.log(`7. INVARIANT: ${rows.length - unapproved.length} of ${rows.length} accounts are identical or differ only as approved${unapproved.length ? `; NOT APPROVED: ${unapproved.map((r) => `#${r.id} ${r.name}`).join(", ")}` : ""}.`);
console.log(`\nVERDICT: ${verdict}`);
console.log(`PLAN HASH ${planHash}`);
process.exit(problems.length ? 1 : 0);
