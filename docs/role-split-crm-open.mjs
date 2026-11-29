// ROLE SPLIT: THE CRM OPENED TO EVERYONE AFTER THE SPLIT, AND EVERY HOLDER USES IT.
//
// The operator's requirement for the rebase onto the new CRM: the migration must carry the CRM permissions that stay
// hidden until the CRM is switched on for everyone; if it does not, everyone loses CRM access the moment it is opened.
// docs/role-split-crm-carry.mjs proves the carry in-process, on the planner's rows and the raw resolver. This suite
// proves it on the server, in the order it will happen live, with each holder calling the CRM itself:
//   boot A  CRM_ROLLOUT=all, BEFORE the split: what everyone would get if the CRM were opened today.
//   boot 1  CRM_ROLLOUT unset (rollout=admin, as the live server runs): the plan.
//   boot 2  CRM_ROLLOUT unset: the apply (ROLE_SPLIT_APPLY = the plan's hash). The CRM stays closed to everyone but
//           the Administrator.
//   boot 3  CRM_ROLLOUT=all: the CRM opened after the split.
//   boot 4  CRM_ROLLOUT=all again: the every-boot store repairs have run once more on the split store.
// On boots A, 3 and 4 every account signs in and calls one CRM route per CRM key: a route whose gate is that key
// (capabilityAuthority or the handler's accountCan). The targets do not exist (id 999999), so a call the gate lets
// through ends in the handler's own refusal (404/400) and changes nothing; the handover queue is a read. An answer is
// "refused" when it is a 403, "through" otherwise.
//
// Why this exists: the round-4 verifiers showed that the other suites grade the CRM carry on the apply boot, through
// the Administrator's view, or for two of the six keys only. An every-boot repair that strips CRM keys after the
// apply (the full-access repair, the unknown-action filter), a CRM gate that refuses positioned accounts, or an
// accountCan that refuses four keys to them all left those suites green. Each of them fails a row here.
//
// Rows
//   A0            boot A printed "[crm] rollout=all".
//   A1 #id        non-vacuity: the account's CRM keys on boot A (the server's own /accounts, raw once the CRM is
//                 open) equal a pinned list: #1 the six; #15 five (its own deny of crmSign); #17 six; #18 four;
//                 #26 five (its own allow of crmHandover); #27 four; #28 four; #29 six; #30 six; #31 and #32 none.
//                 45 (account, key) pairs in all, 11 of them the two keys hidden longest (crmHandover, crmAssignPm).
//   A2 #id        on boot A each of the six calls is "through" exactly when the account holds the key: the gate is
//                 seen letting through AND refusing, so a "same as boot A" row below cannot pass by refusing everyone.
//   P1            boot 1 printed "[crm] rollout=admin" and a plan that would apply (no refusal).
//   P2            boot 2 printed "[crm] rollout=admin" and APPLIED.
//   P3            on boot 2 the CRM stays closed: every account but the Administrator gets 403 CRM_NOT_RELEASED on its
//                 pipeline call; the Administrator gets through.
//   S0            after the apply, on disk, each staff account sits on its own position (the split really moved
//                 them, so the rows below grade position rows, not the legacy rows they came from), and the
//                 dormant #16 (in the store only; it never signs in) is disabled, as approved.
//   B3 / B4       boot 3 / boot 4 printed "[crm] rollout=all".
//   B3 #id set    the account's whole /accounts set on boot 3 equals its boot-A set. B4 the same on boot 4.
//   B3 #id calls  each of the six answers on boot 3 is the boot-A answer ("through"/"refused"). B4 the same.
//
// PREDICTIONS (written before the first run)
//   Change tree (this checkout, the role split on 330b850): every row passes (73 rows); exit 0. The hidden-key summary
//   reads 11 pairs through on boot A and 11 on boots 3 and 4.
//   Base tree (RSX_TREE=D:/r51-base, 330b850, no role split): A0, A1 (11) and A2 (11) pass; P1 fails (no [role-split]
//   line), and P2, P3, S0 and every B row fail with "no split on this tree"; exit 1.
//   Mutants (docs/role-split-round3-mutants.mjs, run config OPEN; single edits on scratch copies):
//     MX1  the planner's baseCapabilities drops the six CRM keys: the planner refuses the plan, so P1 fails and P2,
//          P3, S0 and every B row fail "the plan was refused". A rows pass.
//     VM1  the CRM release check (crmReleasedFor) refuses positioned accounts even with rollout=all: B3 and B4 "calls"
//          AND "set" turn red for the 8 positioned holders (#15 #17 #18 #26 #27 #28 #29 #30): the page filters with
//          the same check (crmVisibleCapabilities), so their CRM keys also leave /accounts. #31 and #32 hold none:
//          refused before and after, so they stay green. 32 red rows.
//     VM2  the every-boot full-access repair drops the CRM keys: at boot 3 the Managing Partner row falls to 38, so
//          B3 #18 set, B3 #18 calls, B4 #18 set and B4 #18 calls turn red. The apply boot itself is not affected.
//     VM3  accountCan refuses crmStartWork, crmSign, crmHandover and crmAssignPm to a positioned account: B3 and B4
//          "calls" for every positioned holder of one of those keys (#15 #17 #18 #26 #27 #28 #29 #30) turn red; the
//          sets stay green (resolvedCapabilities does not go through accountCan).
//     MV1  the unknown-action filter strips the CRM keys at every boot: from boot 3 every position row loses them;
//          UID 1537 restores the Managing Partner rows, so B3 and B4 "set" and "calls" turn red for #15 #17 #26 #27
//          #28 #29 #30, and #18 stays green.
//   MISSES (recorded after the runs; the predictions above are as written):
//     - the A1 prose said "45 (account, key) pairs"; the pinned lists sum to 46 (6+5+6+4+5+4+4+6+6). The rows were right.
//     - the first change-tree run stopped at P1: the planner refuses without the dormant #16 (DORMANT_ACCOUNT_ID), which
//       the fixture left out. #16 is now in the store only, and S0 checks the apply disabled it. Base run unaffected.
//
// Env: RSX_TREE (the tree under test; default this checkout), RSX_OPEN_PORT (default 6070), RSX_OUT (optional: rows as
// JSON). CRM_ROLLOUT, ODOO_*, SESSION_*, ROLE_SPLIT_* and the other secrets are NEVER inherited from the shell. Odoo is
// a dead loopback port. Synthetic names only; fake secrets are random per run; no .env is read.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import net from "node:net";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loopbackOdooUrl } from "./lib/odoo-loopback.mjs";
import { changeTree } from "./lib/role-split-trees.mjs";
import { rosterEnv } from "./lib/role-split-roster.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TREE = changeTree();
if (!fs.existsSync(path.join(TREE, "server", "index.js"))) { console.error(`not a tree: ${TREE}`); process.exit(2); }
const PORT = Number(process.env.RSX_OPEN_PORT || 6070);
const ORIGIN = `http://127.0.0.1:${PORT}`;
const RUN = crypto.randomBytes(4).toString("hex");
const FAKE = (w) => `fake-${w}-${crypto.randomBytes(9).toString("hex")}`;
const PW = `Open-${crypto.randomBytes(6).toString("hex")}!`;
const K = 1, B = 2;
const LEDGER = ["2026-07-add-managemembers-capability", "2026-07-add-senior-role", "2026-07-declare-stage-phases",
  "2026-07-drop-dead-page-keys", "2026-07-drop-stored-clientname", "2026-07-manager-lost", "2026-07-remove-odoo-admin-role",
  "2026-07-revalidate-stage-phase-pins", "2026-07-role-rank-hierarchy", "2026-08-add-manageclientcontacts-capability",
  "2026-08-add-runfirmwidejobs-capability", "seed-project-managers-from-engagements"];
// The six keys, pinned here, never read from the tree under test.
const CRM6 = ["crmPipeline", "crmFull", "crmStartWork", "crmSign", "crmHandover", "crmAssignPm"];
const HIDDEN_LONGEST = ["crmHandover", "crmAssignPm"];
const FOUR = ["crmPipeline", "crmFull", "crmStartWork", "crmSign"];
const SX = "Sr. Executive - Strategic Partnerships & Executive Office";

const hashPw = (p) => { const salt = crypto.randomBytes(16).toString("hex"); return `${salt}:${crypto.scryptSync(p, salt, 64).toString("hex")}`; };
const acct = (id, name, roleKey, roleTemplateKey, companyId, position, extra = {}) => ({ id, name,
  email: `open.${id}.${RUN}@${companyId === B ? "benchmark" : "kozman"}.example.test`, companyId, position, role: position, roleKey, roleTemplateKey,
  capabilities: [], capabilityOverrides: { allow: [], deny: [] }, status: "active", rosterListed: roleKey !== "admin",
  passwordHash: hashPw(PW), createdAt: "2026-09-24T00:00:00.000Z", ...extra });
const ACCOUNTS = [
  acct(1, "Open Administrator", "admin", "administrator", null, "Administrator"),
  acct(15, "Open Business Ops K", "operations", "business_operations", K, "Business Operations Executive", { capabilityOverrides: { allow: [], deny: ["crmSign"] } }),
  acct(17, "Open Head of PO K", "coo", "partnerships_operations", K, "Head of Partnerships & Operations"),
  acct(18, "Open Managing Partner K", "ceo", "company_ceo", K, "Managing Partner"),
  acct(26, "Open Sr Executive K", "operations", "crm_executive", K, SX, { capabilityOverrides: { allow: ["crmHandover"], deny: [] } }),
  acct(27, "Open Sr Executive B", "operations", "crm_executive", B, "Sr. Executive - Strategic Partnerships"),
  acct(28, "Open Brand K", "operations", "brand_partnerships", K, "Brand & Partnerships Executive"),
  acct(29, "Open Head of PO B", "hr_head", "partnerships_operations", B, "Head of Partnerships & Operations"),
  acct(30, "Open Business Ops B", "operations", "business_operations", B, "Business Operations Executive"),
  acct(31, "Open Tax Associate K", "employee", "staff_basic", K, "Tax Associate"),
  acct(32, "Open Ops Manager K", "operations", "operations_manager", K, "Operations Manager - Audit & Tax"),
];
// In the store only, never signed in: the planner refuses without the dormant, company-less #16 it disables (the
// operator's decision; server/role-split.mjs DORMANT_ACCOUNT_ID). Disabled by the apply, it could not sign in after.
const DORMANT = acct(16, "Open Dormant", "employee", "staff_basic", null, "Former Associate", { rosterListed: false });
const PIN_CRM = {
  1: CRM6, 15: ["crmPipeline", "crmFull", "crmStartWork", "crmHandover", "crmAssignPm"], 17: CRM6, 18: FOUR,
  26: [...FOUR, "crmHandover"], 27: FOUR, 28: FOUR, 29: CRM6, 30: CRM6, 31: [], 32: [],
};
// Where each staff account must sit after the apply (company, title), resolved to a key by the model in THIS checkout.
const WANT_POSITION = { 15: ["kozman", "Business Operations Executive"], 17: ["kozman", "Head of Partnerships & Operations"],
  18: ["kozman", "Managing Partner"], 26: ["kozman", SX], 27: ["benchmark", SX], 28: ["kozman", "Brand & Partnerships Executive"],
  29: ["benchmark", "Head of Partnerships & Operations"], 30: ["benchmark", "Business Operations Executive"],
  31: ["kozman", "Tax Associate"], 32: ["kozman", "Operations Manager - Audit & Tax"] };
const HOME_MODEL = await import(pathToFileURL(path.join(HERE, "..", "shared", "company-role-model.mjs")).href);
const positionKeyOf = (id) => { const [c, t] = WANT_POSITION[id]; return HOME_MODEL.positionForTitle(c, t)?.key || `(no position for ${c} "${t}")`; };
// One call per key. Each route's gate is that key; the ids do not exist, so nothing is changed.
const MISSING = 999999;
const CALLS = {
  crmPipeline: (a) => ["POST", `/integrations/crm/opportunities/${MISSING}/stage`, { stage: "qualified" }],
  crmFull: (a) => ["POST", `/integrations/crm/engagements/${MISSING}/complete`, {}],
  crmStartWork: (a) => ["POST", `/integrations/crm/opportunities/${MISSING}/start-work`, {}],
  crmSign: (a) => ["POST", `/integrations/crm/opportunities/${MISSING}/sign`, {}],
  crmHandover: (a) => ["GET", `/integrations/crm/handovers?companyId=${a.companyId || K}`, undefined],
  crmAssignPm: (a) => ["POST", `/integrations/crm/handovers/${MISSING}`, {}],
};

const head = (() => { try { return execFileSync("git", ["-C", TREE, "rev-parse", "HEAD"], { encoding: "utf8" }).trim(); } catch { return "(not a git checkout)"; } })();
const rows = [];
const record = (id, pass, detail) => { rows.push({ id, pass: Boolean(pass), detail }); console.log(`${pass ? "PASS" : "FAIL"} ${id}  ${detail}`); };
const same = (p, q) => JSON.stringify([...p].sort()) === JSON.stringify([...q].sort());
const show = (xs) => `[${xs.join(", ")}]`;
const crmOf = (xs) => (xs || []).filter((k) => CRM6.includes(k));
const portFree = () => new Promise((r) => { const s = net.createServer(); s.once("error", () => r(false)); s.listen(PORT, "127.0.0.1", () => s.close(() => r(true))); });

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "rs-open-"));
const data = path.join(scratch, "data"); const sessions = path.join(scratch, "sessions");
fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(sessions, { recursive: true });
const fx = JSON.parse(fs.readFileSync(path.join(HERE, "fixtures", "settings-admin-only-live-roles-2026-09-19.json"), "utf8"));
fs.writeFileSync(path.join(data, "accounts.json"), JSON.stringify([...ACCOUNTS, DORMANT].sort((p, q) => p.id - q.id), null, 1));
fs.writeFileSync(path.join(data, "roles.json"), JSON.stringify(fx.roles || fx, null, 1));
fs.writeFileSync(path.join(data, "role-migrations.json"), JSON.stringify(LEDGER));
fs.writeFileSync(path.join(data, "account-sequence.json"), JSON.stringify({ highWater: 40 }));

let xff = 0;
async function boot(label, rollout, extraEnv, fn) {
  if (!(await portFree())) throw new Error(`port ${PORT} is held by another process`);
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CRM_|ODOO|SMTP|MAIL|EMAIL|GRAPH|AZURE|ADMIN|SESSION|ROLE_SPLIT|UID17|DOTENV|API_PORT|PORT$|DATA_DIR|APP_BASE_URL|ROUTE_AUTHORITY|ACCOUNT_SEQUENCE)/i.test(k)));
  const env = { ...inherited, DATA_DIR: data, SESSION_DIR: sessions, API_PORT: String(PORT), NODE_ENV: "development",
    TMPDIR: scratch, TMP: scratch, TEMP: scratch, DOTENV_CONFIG_PATH: path.join(scratch, "no-such.env"),
    ODOO_URL: loopbackOdooUrl("http://127.0.0.1:9/rs-open"), ODOO_DB: "rs-open-db", ODOO_USERNAME: FAKE("u"), ODOO_PASSWORD: FAKE("p"), ODOO_API_KEY: FAKE("k"),
    SESSION_SECRET: FAKE("s"), APP_BASE_URL: "https://rs-open.example.test", ADMIN_EMAIL: "", ADMIN_PASSWORD: "",
    AZURE_CLIENT_ID: "11111111-1111-4111-8111-111111111111", AZURE_TENANT_ID: "22222222-2222-4222-8222-222222222222",
    AZURE_CLIENT_SECRET: FAKE("az"), AZURE_REDIRECT_URI: `${ORIGIN}/auth/callback`, AUTO_MONTHLY_ENGAGEMENTS_ENABLED: "false",
    UID1723_KOZMAN_COMPANY_ID: String(K), UID1723_BENCHMARK_COMPANY_ID: String(B), ...rosterEnv(data, { kozman: K, benchmark: B }), ...extraEnv };
  delete env.CRM_ROLLOUT;
  if (rollout === "all") env.CRM_ROLLOUT = "all";   // "admin" = unset, exactly as the live server runs
  const srv = spawn(process.execPath, ["server/index.js"], { cwd: TREE, env, stdio: ["ignore", "pipe", "pipe"] });
  let logs = ""; srv.stdout.on("data", (d) => (logs += d)); srv.stderr.on("data", (d) => (logs += d));
  try {
    let up = false;
    for (let i = 0; i < 200 && !up && srv.exitCode === null; i += 1) { try { const r = await fetch(`${ORIGIN}/integrations/odoo/me`); up = r.status === 401 || r.ok; } catch {} if (!up) await new Promise((r) => setTimeout(r, 250)); }
    if (!up) throw new Error(`${label}: the server did not come up\n${logs.slice(-1500)}`);
    const signIn = async (a) => {
      xff += 1;
      const r = await fetch(`${ORIGIN}/integrations/odoo/signin`, { method: "POST", headers: { "Content-Type": "application/json", "X-Forwarded-For": `10.71.${Math.floor(xff / 250)}.${xff % 250 + 1}` }, body: JSON.stringify({ email: a.email, password: PW }) });
      return { status: r.status, cookie: (r.headers.get("set-cookie") || "").split(";")[0] };
    };
    const admin = await signIn(ACCOUNTS[0]);
    const me = await (await fetch(`${ORIGIN}/integrations/odoo/me`, { headers: { cookie: admin.cookie } })).json().catch(() => ({}));
    if (me?.account?.email !== ACCOUNTS[0].email) throw new Error(`${label}: the server answering on :${PORT} is not this run's (/me ${JSON.stringify(me).slice(0, 120)})`);
    const call = async (cookie, [method, url, body]) => {
      const r = await fetch(`${ORIGIN}${url}`, { method, headers: { cookie, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
      const j = await r.json().catch(() => null);
      return { status: r.status, code: j?.code || null, class: r.status === 403 ? "refused" : "through" };
    };
    // Each account's six answers, signed in as that account.
    const answers = async () => {
      const out = new Map();
      for (const a of ACCOUNTS) {
        const s = a.id === 1 ? admin : await signIn(a);
        if (s.status !== 200 || !s.cookie) { out.set(a.id, { signin: s.status }); continue; }
        const got = {};
        for (const key of CRM6) got[key] = await call(s.cookie, CALLS[key](a));
        out.set(a.id, got);
      }
      return out;
    };
    const accountsPage = async () => {
      const r = await fetch(`${ORIGIN}/integrations/odoo/accounts`, { headers: { cookie: admin.cookie } });
      const j = await r.json().catch(() => ({}));
      return new Map((j.accounts || []).map((a) => [a.id, [...(a.resolvedCapabilities || [])].sort()]));
    };
    return await fn({ logs: () => logs, answers, accountsPage, call, signIn });
  } finally { srv.kill(); await new Promise((r) => setTimeout(r, 900)); }
}
const rolloutLine = (logs) => (logs.match(/\[crm\] rollout=\w+/) || ["(no [crm] rollout line)"])[0];
const splitText = (logs) => logs.split(/\r?\n/).filter((l) => l.startsWith("[role-split]")).join(" ");
const answerText = (got) => (got?.signin ? `sign-in ${got.signin}` : CRM6.map((k) => `${k} ${got[k].status}${got[k].code ? ` ${got[k].code}` : ""}`).join(", "));
const hiddenThrough = (ans) => [...ans.values()].reduce((n, got) => n + (got.signin ? 0 : HIDDEN_LONGEST.filter((k) => got[k].class === "through").length), 0);

let exitCode = 0;
try {
  console.log(`ROLE SPLIT: the CRM opened after the split\n  tree ${TREE} at ${head}; port ${PORT}; run ${RUN}\n`);
  // ── boot A: opened, before the split ─────────────────────────────────────────────────────────────
  let setsA = null; let ansA = null;
  await boot("boot A", "all", {}, async (s) => {
    record("A0", /\[crm\] rollout=all\b/.test(s.logs()), rolloutLine(s.logs()));
    setsA = await s.accountsPage(); ansA = await s.answers();
  });
  for (const a of ACCOUNTS) {
    const have = crmOf(setsA.get(a.id) || []); const want = PIN_CRM[a.id];
    record(`A1 #${a.id}`, same(have, want), `${a.name}: CRM on boot A ${show(have)}${same(have, want) ? "" : `; pinned ${show(want)}`}`);
  }
  for (const a of ACCOUNTS) {
    const got = ansA.get(a.id); const held = setsA.get(a.id) || [];
    const wrong = got?.signin ? ["sign-in"] : CRM6.filter((k) => (got[k].class === "through") !== held.includes(k));
    record(`A2 #${a.id}`, !wrong.length, `${answerText(got)}${wrong.length ? `; not as held: ${show(wrong)}` : ""}`);
  }
  const pairsA = [...setsA.values()].reduce((n, set) => n + crmOf(set).length, 0);
  console.log(`   boot A: ${pairsA} (account, CRM key) pairs; ${hiddenThrough(ansA)} calls through on the two keys hidden longest\n`);

  // ── boots 1 and 2: plan and apply with the CRM closed, as live ───────────────────────────────────
  let planHash = null; let applied = false; let planState = "none";   // none: no [role-split] line; refused; ok
  await boot("boot 1", "admin", {}, async (s) => {
    const t = splitText(s.logs());
    planHash = t.match(/NOT APPLIED: plan ([0-9a-f]{64})/)?.[1] || null;
    if (t) planState = /REFUSED/.test(t) || !planHash ? "refused" : "ok";
    const ok = /\[crm\] rollout=admin\b/.test(s.logs()) && planState === "ok";
    record("P1", ok, `${rolloutLine(s.logs())}; ${t ? t.slice(0, 260) : "no [role-split] line: no split on this tree"}`);
    if (!ok) planHash = null;
  });
  if (planHash) {
    await boot("boot 2", "admin", { ROLE_SPLIT_APPLY: planHash }, async (s) => {
      const t = splitText(s.logs());
      applied = /\[crm\] rollout=admin\b/.test(s.logs()) && /\] APPLIED:/.test(t);
      record("P2", applied, `${rolloutLine(s.logs())}; ${t.slice(0, 200)}`);
      if (applied) {
        const closed = [];
        for (const a of ACCOUNTS) {
          const sgn = a.id === 1 ? null : await s.signIn(a);
          const r = a.id === 1 ? null : await s.call(sgn.cookie, CALLS.crmPipeline(a));
          if (a.id !== 1 && !(r.status === 403 && r.code === "CRM_NOT_RELEASED")) closed.push(`#${a.id} ${r.status} ${r.code || ""}`.trim());
        }
        record("P3", !closed.length, closed.length ? `the CRM is not closed to: ${closed.join(", ")}` : `every account but the Administrator gets 403 CRM_NOT_RELEASED (${ACCOUNTS.length - 1} accounts)`);
      }
    });
  }
  const why = planState === "none" ? "no split on this tree" : planState === "refused" ? "the plan was refused" : "not applied";
  if (!planHash) record("P2", false, why);
  if (!applied) {
    for (const id of ["P3", "S0", "B3", ...ACCOUNTS.flatMap((a) => [`B3 #${a.id} set`, `B3 #${a.id} calls`]), "B4", ...ACCOUNTS.flatMap((a) => [`B4 #${a.id} set`, `B4 #${a.id} calls`])]) {
      if (!rows.some((r) => r.id === id)) record(id, false, why);
    }
  } else {
    const disk = JSON.parse(fs.readFileSync(path.join(data, "accounts.json"), "utf8"));
    const off = Object.keys(WANT_POSITION).map(Number).filter((id) => disk.find((a) => a.id === id)?.positionKey !== positionKeyOf(id));
    const dormantStatus = disk.find((a) => a.id === DORMANT.id)?.status ?? "missing";
    record("S0", !off.length && dormantStatus === "disabled", `${off.length ? `not on their position: ${off.map((id) => `#${id} ${disk.find((a) => a.id === id)?.positionKey || "none"} (want ${positionKeyOf(id)})`).join("; ")}` : `${Object.keys(WANT_POSITION).length} staff accounts on their own position rows`}; #16 ${dormantStatus}`);
    // ── boots 3 and 4: the CRM opened after the split ──────────────────────────────────────────────
    for (const label of ["B3", "B4"]) {
      await boot(label === "B3" ? "boot 3" : "boot 4", "all", {}, async (s) => {
        record(label, /\[crm\] rollout=all\b/.test(s.logs()), rolloutLine(s.logs()));
        const sets = await s.accountsPage(); const ans = await s.answers();
        for (const a of ACCOUNTS) {
          const before = setsA.get(a.id) || []; const now = sets.get(a.id) || [];
          const lost = before.filter((k) => !now.includes(k)); const gained = now.filter((k) => !before.includes(k));
          record(`${label} #${a.id} set`, same(before, now), same(before, now) ? `${now.length} capabilities, CRM ${show(crmOf(now))}, as on boot A` : `lost ${show(lost)}, gained ${show(gained)}`);
          const got = ans.get(a.id); const was = ansA.get(a.id);
          const diff = got?.signin || was?.signin ? ["sign-in"] : CRM6.filter((k) => got[k].class !== was[k].class);
          record(`${label} #${a.id} calls`, !diff.length, diff.length ? `differs from boot A on ${show(diff)}: ${answerText(got)}` : `as on boot A: ${answerText(got)}`);
        }
        console.log(`   ${label}: ${hiddenThrough(ans)} calls through on the two keys hidden longest (boot A: ${hiddenThrough(ansA)})\n`);
      });
    }
  }
} catch (e) {
  console.error(`HARNESS: ${e.message}`); exitCode = 2;
} finally {
  try { fs.rmSync(scratch, { recursive: true, force: true }); } catch {}
}
const failed = rows.filter((r) => !r.pass);
if (process.env.RSX_OUT) fs.writeFileSync(process.env.RSX_OUT, JSON.stringify({ tree: TREE, head, rows }, null, 1));
console.log(`\n${rows.length} rows: ${rows.length - failed.length} pass, ${failed.length} fail${failed.length ? `\nfailing: ${failed.map((r) => r.id).join(", ")}` : ""}`);
process.exit(exitCode || (failed.length ? 1 : 0));
