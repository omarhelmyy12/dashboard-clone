// ROLE SPLIT — the CRM carry (B1). The position rows must carry every CRM key their holders hold today,
// INCLUDING the six the server hides from everyone but the exact Administrator until CRM_ROLLOUT=all.
//
// Why this suite exists. The new CRM merged first. Until the operator sets CRM_ROLLOUT=all, GET /accounts strips
// crmPipeline, crmFull, crmStartWork, crmSign, crmHandover and crmAssignPm from every account except the exact
// Administrator (server/index.js crmVisibleCapabilities). A check that reads that page cannot see a lost CRM key:
// a split that dropped the keys would pass it, and everyone would lose CRM access the moment the CRM is opened
// up. So every row here reads the RAW resolver (resolveCapabilities, in-process) and the stored rows the split
// writes. Nothing reads a page, nothing boots a server, nothing reads CRM_ROLLOUT, nothing sets ODOO_URL, and
// nothing leaves this process.
//
// It imports shared/company-role-model.mjs, server/role-split.mjs and server/crm-core.mjs from the tree under
// test: RSX_TREE, default this checkout (docs/lib/role-split-trees.mjs changeTree()).
// Usage: node docs/role-split-crm-carry.mjs      (RSX_TREE = another tree; RSX_OUT = a file to write the rows to)
// Exit 0 only when every row passes; 1 when any row fails; 2 when the tree's role model cannot be imported.
//
// FIXTURE (synthetic names; company ids K = 101 Kozman, B = 202 Benchmark)
//   #1  Administrator (admin)                                  no position (identity row kept)
//   #15 business_operations, K, per-account deny crmSign       Kozman Business Operations Executive
//   #16 dormant, company-less (employee)                       no position (disabled by the split)
//   #17 coo, partnerships_operations, K                        Kozman Head of Partnerships & Operations
//   #18 ceo, company_ceo, K                                    Kozman Managing Partner
//   #26 crm_executive, K, per-account allow crmHandover        Kozman Sr. Executive
//   #27 crm_executive, B, the short Q87 title                  Benchmark Sr. Executive
//   #28 brand_partnerships, K                                  Kozman Brand & Partnerships Executive
//   #29 hr_head, partnerships_operations, B                    Benchmark Head of Partnerships & Operations
//   #30 business_operations, B                                 Benchmark Business Operations Executive
//   #31 Tax Associate (employee), K                            Kozman Tax Associate
//   #32 Operations Manager (operations), K                     Kozman Operations Manager - Audit & Tax
//   #40 client, K                                              no position
// Unheld CRM positions: Benchmark Managing Partner and Benchmark Brand & Partnerships Executive (plus eight unheld
// staff positions). The roster sheet lists every staff account that has a company, at its own company and title.
// Stored rows: admin and ceo at full access (every key but resetPassword, crmHandover, crmAssignPm); coo, hr_head
// and operations with a few non-CRM keys; manager, senior, employee, client.
//   V1: the legacy rows unstamped, as in the live fixture of 2026-09-19.
//   V2: coo, hr_head and operations stamped capabilitySchemaVersion 1 WITHOUT any CRM key, so their holders get
//       the CRM keys only through the CRM's survival rule (company-role-model.mjs, the v1 line).
//
// ROWS (each variant runs all of them; a row id is "<variant>/<row>")
//   CK0 <template>  the template's CRM keys equal a list pinned here BY NAME: crm_executive and brand_partnerships
//                   the four (crmPipeline, crmFull, crmStartWork, crmSign); partnerships_operations and
//                   business_operations all six; company_ceo the four, without crmHandover or crmAssignPm;
//                   staff_basic, staff_senior, staff_oversight and operations_manager none.
//   CK0 key lists   the model's CRM_POSITION_KEYS and the server's CRM_CAPABILITY_KEYS (crm-core) are exactly the six.
//   CK0n            non-vacuity: each non-admin account's raw CRM keys before the split equal a pinned list, 40
//                   (account, key) pairs in all: #15:5 (no crmSign), #17:6, #18:4, #26:5 (+crmHandover), #27:4,
//                   #28:4, #29:6, #30:6; #16, #31, #32, #40 none.
//   CK1 <row>       each HELD CRM position row (8: Kozman MP, HPO, SX, BP, BO; Benchmark SX, HPO, BO), as stored
//                   after the split, is held by its pinned holder and lists EXACTLY its template's CRM keys (the
//                   Managing Partner row: the four). The fixture's legacy rows add no CRM key beyond a template, so
//                   a key beyond them is a holder's personal allow baked into the row (the verifier's MY2, which
//                   survived when only the Managing Partner row had this upper bound).
//   CK2 <row>       each UNHELD position row (10) is held by nobody and its CRM keys equal its template's exactly.
//   CK3 #id         per account (13): the raw CRM keys before the split equal those after. #15 stays without
//                   crmSign and its deny stays on the account; #26 keeps crmHandover and its allow stays on it.
//   CK4 #id         per account (13): the whole raw set before equals the whole raw set after.
//   CK5             the planner refuses nothing (plan.refusals is []) and verifyRoleSplit returns [].
//   CK6 rows        planted control: strip the six keys from every stored row with positionOf; CK1's own check must
//                   then flag exactly the 8 held CRM rows. Otherwise CK1 is blind and the suite fails.
//   CK6 accounts    the same strip; CK3's own check must flag exactly #15, #17, #18, #26, #27, #28, #29, #30.
//   CK7 removal sticks  a Kozman Business Operations position row without crmStartWork (built here, not by the
//                   planner) makes #15 lose crmStartWork: a removal on a position row is real.
//   CK7 survival    a v1 operations row holding only viewDashboard still resolves the four for a crm_executive
//                   account: the CRM's survival rule, which V2 relies on, still works on legacy rows.
//   CK8             blindness, shown every run: on the CK6 strip, the whole-set comparison through the rollout=admin
//                   filter (the non-Administrator branch of crmVisibleCapabilities, which the server does not
//                   export: drop crm-core's CRM_CAPABILITY_KEYS) finds 0 differences, while the raw one finds some.
//                   It also prints the same two counts for the real plan. This is why no row reads a page.
//
// PREDICTIONS (written before the first run of these rows)
//   Change tree (D:/r50-roles, abe9320 plus this file): every row passes in V1 and V2 (122 rows); exit 0.
//   Base tree (RSX_TREE=D:/r50-base, a23a03c): there is no server/role-split.mjs, so no plan and no position rows.
//     Pass in both variants: CK0 (all 10 rows: the templates and key lists are main's), CK0n, CK7 survival.
//     Fail in both variants: CK1 (8), CK2 (10), CK3 (13), CK4 (13), CK5, CK6 rows, CK6 accounts, CK8, each
//     saying the tree has no role split; and CK7 removal sticks, because the base resolver ignores positionKey
//     and #15 still resolves crmStartWork through its legacy row. Exit 1.
//   Mutants (docs/role-split-round3-mutants.mjs, one edit each in a scratch copy; red rows, both variants unless noted):
//     MX1 baseCapabilities drops the six keys (role-split.mjs): CK1 all 8 held rows; CK3 and CK4 #15, #17, #18,
//         #26, #27, #28, #29, #30; CK5 (the planner now refuses a loss, round M1).
//     MX2 the unheld-template branch drops the six keys (role-split.mjs): CK2 benchmark.managing_partner and
//         benchmark.brand_and_partnerships_executive only. CK3, CK4 and CK5 stay green: nobody holds those rows,
//         so before==after alone cannot see it.
//     MX3 baseCapabilities drops crmHandover and crmAssignPm only: CK1 kozman and benchmark
//         head_of_partnerships_and_operations and business_operations_executive; CK3 and CK4 #15, #17, #29, #30;
//         CK5. #26 stays green: its crmHandover is its own allow, which stays on the account.
//     MX4 the survival line is deleted (company-role-model.mjs):
//         V1: CK7 survival only (unstamped rows union the template, so nothing else moves).
//         V2: CK0n (40 falls to 5: #18's four and #26's own allow); CK1 kozman head_of_partnerships_and_operations,
//             sr_executive_strategic_partnerships_and_executive_office, brand_and_partnerships_executive,
//             business_operations_executive and benchmark sr_executive..., head_of_partnerships_and_operations,
//             business_operations_executive (7; the Managing Partner row comes from the unstamped ceo row);
//             CK6 accounts (with nothing held before, the strip can only take #18's keys); CK7 survival.
//             CK3, CK4 and CK5 stay green: before and after both lack the keys. That is why V2 and CK1 exist.
//     MX5 the position branch of the resolver drops the six keys (company-role-model.mjs): CK3 and CK4 #15, #17,
//         #18, #26, #27, #28, #29, #30; CK5. CK1 and CK2 stay green: the rows are right, the resolver ignores them.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { changeTree } from "./lib/role-split-trees.mjs";

const TREE = changeTree();
const OUT = process.env.RSX_OUT || "";
const inTree = (rel) => path.join(TREE, ...rel.split("/"));
const headOfTree = () => {
  try { return execFileSync("git", ["-C", TREE, "rev-parse", "HEAD"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; }
};
const digest = (rel) => (fs.existsSync(inTree(rel)) ? crypto.createHash("sha256").update(fs.readFileSync(inTree(rel))).digest("hex").slice(0, 12) : "absent");

// Pinned here by name, never taken from the tree under test: a tree that shrank its own key list would
// otherwise shrink what these rows look at.
const CRM6 = ["crmPipeline", "crmFull", "crmStartWork", "crmSign", "crmHandover", "crmAssignPm"];
const FOUR = CRM6.slice(0, 4);
const EXPECT_TEMPLATE = {
  crm_executive: FOUR, brand_partnerships: FOUR, partnerships_operations: CRM6, business_operations: CRM6,
  company_ceo: FOUR, staff_basic: [], staff_senior: [], staff_oversight: [], operations_manager: [],
};
const K = 101, B = 202;
const COMPANY_IDS = { kozman: K, benchmark: B };
const SX = "sr_executive_strategic_partnerships_and_executive_office";
const HELD_CRM = {
  "kozman.managing_partner": { holder: 18, template: "company_ceo" },
  "kozman.head_of_partnerships_and_operations": { holder: 17, template: "partnerships_operations" },
  [`kozman.${SX}`]: { holder: 26, template: "crm_executive" },
  "kozman.brand_and_partnerships_executive": { holder: 28, template: "brand_partnerships" },
  "kozman.business_operations_executive": { holder: 15, template: "business_operations" },
  [`benchmark.${SX}`]: { holder: 27, template: "crm_executive" },
  "benchmark.head_of_partnerships_and_operations": { holder: 29, template: "partnerships_operations" },
  "benchmark.business_operations_executive": { holder: 30, template: "business_operations" },
};
const UNHELD = {
  "kozman.jr_tax_associate": "staff_basic", "kozman.sr_tax_associate": "staff_senior",
  "kozman.tax_supervisor": "staff_oversight", "kozman.tax_manager": "staff_oversight",
  "benchmark.managing_partner": "company_ceo", "benchmark.sr_accountant_team_leader": "staff_oversight",
  "benchmark.sr_accountant": "staff_senior", "benchmark.accountant": "staff_basic",
  "benchmark.junior_accountant": "staff_basic", "benchmark.brand_and_partnerships_executive": "brand_partnerships",
};
const CRM_BEFORE = {
  15: ["crmPipeline", "crmFull", "crmStartWork", "crmHandover", "crmAssignPm"], 16: [], 17: CRM6, 18: FOUR,
  26: [...FOUR, "crmHandover"], 27: FOUR, 28: FOUR, 29: CRM6, 30: CRM6, 31: [], 32: [], 40: [],
};
const CRM_PAIRS = 40;
const PLANTED_ACCOUNTS = [15, 17, 18, 26, 27, 28, 29, 30];

// ── the tree ───────────────────────────────────────────────────────────────────────────────────────────
let M;
try { M = await import(pathToFileURL(inTree("shared/company-role-model.mjs")).href); }
catch (e) { console.error(`CANNOT IMPORT the role model from ${TREE}: ${e.message}`); process.exit(2); }
let R = null; let noPlanner = "";
if (!fs.existsSync(inTree("server/role-split.mjs"))) noPlanner = "this tree has no server/role-split.mjs: no role split, so no plan and no position rows";
else {
  try { R = await import(pathToFileURL(inTree("server/role-split.mjs")).href); }
  catch (e) { noPlanner = `server/role-split.mjs did not import: ${e.message}`; }
}
let C = null; let noCrmCore = "";
if (!fs.existsSync(inTree("server/crm-core.mjs"))) noCrmCore = "this tree has no server/crm-core.mjs";
else {
  try { C = await import(pathToFileURL(inTree("server/crm-core.mjs")).href); }
  catch (e) { noCrmCore = `server/crm-core.mjs did not import: ${e.message}`; }
}
const HEAD = headOfTree();
console.log(`ROLE SPLIT: CRM carry, in-process, raw resolver only`);
console.log(`  tree ${TREE} at ${HEAD || "(not a git checkout: a scratch copy)"}`);
console.log(`  sha256/12 company-role-model ${digest("shared/company-role-model.mjs")}, role-split ${digest("server/role-split.mjs")}, crm-core ${digest("server/crm-core.mjs")}`);
console.log(`  CRM_ROLLOUT in this shell: ${JSON.stringify(process.env.CRM_ROLLOUT ?? null)} (no row reads it)`);
if (noPlanner) console.log(`  ${noPlanner}`);
if (noCrmCore) console.log(`  ${noCrmCore}`);

// ── helpers ────────────────────────────────────────────────────────────────────────────────────────────
const rows = [];
const record = (variant, id, pass, detail) => {
  rows.push({ id: `${variant}/${id}`, pass: Boolean(pass), detail: detail || "" });
  console.log(`${pass ? "PASS" : "FAIL"} ${variant}/${id}${detail ? `  ${detail}` : ""}`);
};
const crm = (list) => CRM6.filter((k) => (list || []).includes(k));
const same = (x, y) => JSON.stringify([...x].sort()) === JSON.stringify([...y].sort());
const show = (list) => `[${list.join(", ")}]`;
const clone = (x) => JSON.parse(JSON.stringify(x));
const isPositionRow = (r) => Boolean(r && r.positionOf && typeof r.positionOf === "object");
const heldBy = (source) => {
  const s = String(source || "");
  if (!s.startsWith("held by #")) return null;
  return s.slice("held by ".length, s.indexOf(":")).split(",").map((x) => Number(x.trim().slice(1)));
};

function fixture(variant) {
  const full = M.CAPABILITY_KEYS.filter((k) => !["resetPassword", "crmHandover", "crmAssignPm"].includes(k));
  const stamp = (row) => (variant === "V2" ? { ...row, capabilitySchemaVersion: 1 } : row);
  const roles = [
    { key: "admin", actions: [...full], locked: true },
    { key: "ceo", actions: [...full], locked: true },
    stamp({ key: "coo", actions: ["useEmailActions", "customizeKpis", "createEngagement"] }),
    stamp({ key: "hr_head", actions: ["useEmailActions", "viewDashboard"] }),
    stamp({ key: "operations", actions: ["addLead", "manageMembers", "manageClientContacts", "viewDashboard"] }),
    { key: "manager", actions: ["useEmailActions"] },
    { key: "senior", actions: ["completeOwnTask"] },
    { key: "employee", actions: ["completeOwnTask"] },
    { key: "client", actions: [] },
  ];
  const acc = (id, name, roleKey, roleTemplateKey, companyId, position, extra = {}) => ({
    id, name, email: `carry.${id}@${companyId === B ? "benchmark" : "kozman"}.example.test`, status: "active",
    roleKey, roleTemplateKey, companyId, position, capabilityOverrides: { allow: [], deny: [] }, ...extra,
  });
  const accounts = [
    acc(1, "Carry Administrator", "admin", "administrator", null, "Administrator"),
    acc(15, "Carry Business Ops K", "operations", "business_operations", K, "Business Operations Executive", { capabilityOverrides: { allow: [], deny: ["crmSign"] } }),
    acc(16, "Carry Dormant", "employee", "staff_basic", null, "Former Associate"),
    acc(17, "Carry Head of PO K", "coo", "partnerships_operations", K, "Head of Partnerships & Operations"),
    acc(18, "Carry Managing Partner K", "ceo", "company_ceo", K, "Managing Partner"),
    acc(26, "Carry Sr Executive K", "operations", "crm_executive", K, "Sr. Executive - Strategic Partnerships & Executive Office", { capabilityOverrides: { allow: ["crmHandover"], deny: [] } }),
    acc(27, "Carry Sr Executive B", "operations", "crm_executive", B, "Sr. Executive - Strategic Partnerships"),
    acc(28, "Carry Brand K", "operations", "brand_partnerships", K, "Brand & Partnerships Executive"),
    acc(29, "Carry Head of PO B", "hr_head", "partnerships_operations", B, "Head of Partnerships & Operations"),
    acc(30, "Carry Business Ops B", "operations", "business_operations", B, "Business Operations Executive"),
    acc(31, "Carry Tax Associate K", "employee", "staff_basic", K, "Tax Associate"),
    acc(32, "Carry Ops Manager K", "operations", "operations_manager", K, "Operations Manager - Audit & Tax"),
    acc(40, "Carry Client", "client", "client", K, ""),
  ];
  const roster = accounts.filter((a) => a.roleKey !== "admin" && a.roleKey !== "client" && a.companyId)
    .map((a) => ({ email: a.email, companyId: a.companyId, companyKey: a.companyId === K ? "kozman" : "benchmark", position: a.position }));
  return { roles, accounts, roster };
}

// CK1's check, used as-is by the CK6 control.
function ck1Problem(key, storedRows, rowSource) {
  const pin = HELD_CRM[key];
  const r = storedRows.find((x) => x?.key === key && isPositionRow(x));
  if (!r) return "no such position row after the split";
  const holders = heldBy(rowSource?.[key]);
  if (!holders || holders.join(",") !== String(pin.holder)) return `not held by #${pin.holder} (${rowSource?.[key] || "no source"})`;
  const want = EXPECT_TEMPLATE[pin.template];
  const have = crm(r.actions);
  const missing = want.filter((k) => !have.includes(k));
  const extra = have.filter((k) => !want.includes(k));
  if (missing.length || extra.length) return `lists ${show(have)}; missing ${show(missing)}${extra.length ? `; beyond the ${pin.template} template's ${show(extra)}` : ""}`;
  return null;
}
function ck2Problem(key, storedRows, rowSource) {
  const r = storedRows.find((x) => x?.key === key && isPositionRow(x));
  if (!r) return "no such position row after the split";
  if (!String(rowSource?.[key] || "").startsWith("held by nobody")) return `expected unheld, but ${rowSource?.[key] || "no source"}`;
  const want = EXPECT_TEMPLATE[UNHELD[key]]; const have = crm(r.actions);
  return same(have, want) ? null : `lists ${show(have)}; the ${UNHELD[key]} template grants ${show(want)}`;
}
// CK3's check, used as-is by the CK6 control.
function ck3Problem(id, beforeSet, afterSet, accountAfter) {
  const b = crm(beforeSet); const x = crm(afterSet);
  if (!same(b, x)) return `CRM before ${show(b)}, after ${show(x)}`;
  if (id === 15 && (x.includes("crmSign") || !(accountAfter?.capabilityOverrides?.deny || []).includes("crmSign"))) return "#15's deny of crmSign did not stay on the account";
  if (id === 26 && (!x.includes("crmHandover") || !(accountAfter?.capabilityOverrides?.allow || []).includes("crmHandover"))) return "#26's allow of crmHandover did not stay on the account";
  return null;
}

// ── the rows ───────────────────────────────────────────────────────────────────────────────────────────
for (const variant of ["V1", "V2"]) {
  console.log(`\n── ${variant}: ${variant === "V1" ? "legacy rows unstamped" : "coo, hr_head and operations stamped v1 without CRM keys"}`);
  const { roles, accounts, roster } = fixture(variant);
  const resolve = (a, roleRows) => [...M.resolveCapabilities(a, roleRows)];
  const before = new Map(accounts.map((a) => [a.id, resolve(a, roles)]));

  // CK0
  for (const [t, want] of Object.entries(EXPECT_TEMPLATE)) {
    const tpl = M.ROLE_TEMPLATE_BY_KEY?.[t];
    const have = tpl ? crm(tpl.capabilities) : null;
    record(variant, `CK0 ${t}`, have !== null && same(have, want), have ? `template ${show(have)}, pinned ${show(want)}` : "no such template in this tree");
  }
  {
    const modelKeys = Array.isArray(M.CRM_POSITION_KEYS) ? [...M.CRM_POSITION_KEYS] : null;
    const serverKeys = C && Array.isArray(C.CRM_CAPABILITY_KEYS) ? [...C.CRM_CAPABILITY_KEYS] : null;
    record(variant, "CK0 key lists", Boolean(modelKeys && serverKeys && same(modelKeys, CRM6) && same(serverKeys, CRM6)),
      `CRM_POSITION_KEYS ${modelKeys ? show(modelKeys) : "absent"}; crm-core CRM_CAPABILITY_KEYS ${serverKeys ? show(serverKeys) : noCrmCore || "absent"}`);
  }
  // CK0n
  {
    const nonAdmin = accounts.filter((a) => a.roleKey !== "admin");
    const pairs = nonAdmin.reduce((n, a) => n + crm(before.get(a.id)).length, 0);
    const wrong = nonAdmin.filter((a) => !same(crm(before.get(a.id)), CRM_BEFORE[a.id] || []));
    record(variant, "CK0n", pairs === CRM_PAIRS && !wrong.length,
      `non-admin (account, CRM key) pairs before the split: ${pairs}, pinned ${CRM_PAIRS} (${nonAdmin.filter((a) => crm(before.get(a.id)).length).map((a) => `#${a.id}:${crm(before.get(a.id)).length}`).join(" ")})`
      + (wrong.length ? `; not the pinned list: ${wrong.map((a) => `#${a.id} ${show(crm(before.get(a.id)))}`).join("; ")}` : ""));
  }

  // The plan, applied to copies (the stores as they would be on disk after the split).
  let plan = null; let acc2 = null; let roles2 = null; let after = null; let stripped = null; let afterStripped = null;
  let planFailure = noPlanner;
  if (R) {
    try {
      plan = R.planRoleSplit({ accounts: clone(accounts), roles: clone(roles), companyIds: COMPANY_IDS, roster: clone(roster) });
      if (!Array.isArray(plan?.rows)) planFailure = `the planner returned no rows (${(plan?.refusals || []).join("; ")})`;
      else {
        acc2 = clone(accounts); roles2 = clone(roles);
        R.applyRoleSplitInMemory(plan, { accounts: acc2, roles: roles2, now: "2026-01-01T00:00:00.000Z" });
        after = new Map(acc2.map((a) => [a.id, resolve(a, roles2)]));
        stripped = roles2.map((r) => (isPositionRow(r) ? { ...r, actions: (r.actions || []).filter((k) => !CRM6.includes(k)) } : r));
        afterStripped = new Map(acc2.map((a) => [a.id, resolve(a, stripped)]));
      }
    } catch (e) { planFailure = `the planner threw: ${e.message}`; plan = null; }
  }
  const planned = Boolean(plan && after);
  const accountAfter = (id) => acc2?.find((a) => a.id === id) || null;

  // CK1, CK2
  for (const key of Object.keys(HELD_CRM)) {
    if (!planned) { record(variant, `CK1 ${key}`, false, planFailure); continue; }
    const problem = ck1Problem(key, roles2, plan.rowSource);
    const r = roles2.find((x) => x?.key === key);
    record(variant, `CK1 ${key}`, !problem, problem || `held by #${HELD_CRM[key].holder}, lists ${show(crm(r.actions))}`);
  }
  for (const key of Object.keys(UNHELD)) {
    if (!planned) { record(variant, `CK2 ${key}`, false, planFailure); continue; }
    const problem = ck2Problem(key, roles2, plan.rowSource);
    const r = roles2.find((x) => x?.key === key);
    record(variant, `CK2 ${key}`, !problem, problem || `unheld, lists ${show(crm(r.actions))}`);
  }
  // CK3, CK4
  for (const a of accounts) {
    if (!planned) { record(variant, `CK3 #${a.id}`, false, planFailure); continue; }
    const problem = ck3Problem(a.id, before.get(a.id), after.get(a.id), accountAfter(a.id));
    record(variant, `CK3 #${a.id}`, !problem, problem || `${a.name}: CRM ${show(crm(before.get(a.id)))} before and after`);
  }
  for (const a of accounts) {
    if (!planned) { record(variant, `CK4 #${a.id}`, false, planFailure); continue; }
    const b = before.get(a.id); const x = after.get(a.id);
    const lost = b.filter((k) => !x.includes(k)); const gained = x.filter((k) => !b.includes(k));
    record(variant, `CK4 #${a.id}`, same(b, x), same(b, x) ? `${b.length} capabilities before and after` : `loses ${show(lost)}, gains ${show(gained)}`);
  }
  // CK5
  if (!planned) record(variant, "CK5", false, planFailure);
  else {
    const verify = R.verifyRoleSplit(plan, { accounts: acc2, roles: roles2 });
    const refusals = plan.refusals || [];
    const cut = (list) => (list.length > 3 ? [...list.slice(0, 3), `... ${list.length - 3} more`] : list);
    record(variant, "CK5", !refusals.length && !verify.length,
      `refusals ${refusals.length}${refusals.length ? ` (${cut(refusals).join(" | ")})` : ""}; verify ${verify.length}${verify.length ? ` (${cut(verify).join(" | ")})` : ""}`);
  }
  // CK6
  if (!planned) { record(variant, "CK6 rows", false, planFailure); record(variant, "CK6 accounts", false, planFailure); }
  else {
    const rowFlags = Object.keys(HELD_CRM).filter((key) => ck1Problem(key, stripped, plan.rowSource));
    record(variant, "CK6 rows", same(rowFlags, Object.keys(HELD_CRM)),
      `CRM keys stripped from every position row: CK1 flags ${rowFlags.length} of the ${Object.keys(HELD_CRM).length} held CRM rows${same(rowFlags, Object.keys(HELD_CRM)) ? "" : `; unflagged ${show(Object.keys(HELD_CRM).filter((k) => !rowFlags.includes(k)))}`}`);
    const accFlags = accounts.filter((a) => ck3Problem(a.id, before.get(a.id), afterStripped.get(a.id), accountAfter(a.id))).map((a) => a.id);
    record(variant, "CK6 accounts", same(accFlags, PLANTED_ACCOUNTS),
      `same strip: CK3 flags ${show(accFlags.map((id) => `#${id}`))}, expected ${show(PLANTED_ACCOUNTS.map((id) => `#${id}`))}`);
  }
  // CK7
  {
    const tpl = [...(M.ROLE_TEMPLATE_BY_KEY?.business_operations?.capabilities || [])];
    const handRow = { key: "kozman.business_operations_executive", label: "Business Operations Executive (Kozman)",
      positionOf: { company: "kozman", title: "Business Operations Executive", template: "business_operations" },
      actions: tpl.filter((k) => k !== "crmStartWork"), capabilitySchemaVersion: 1 };
    const a15 = { ...accounts.find((a) => a.id === 15), positionKey: handRow.key };
    const got = resolve(a15, [...roles, handRow]);
    record(variant, "CK7 removal sticks", tpl.includes("crmStartWork") && !got.includes("crmStartWork"),
      got.includes("crmStartWork") ? "#15 on a position row without crmStartWork still resolves crmStartWork" : "#15 on a position row without crmStartWork resolves without it");
    const probe = resolve({ id: 901, name: "Carry survival probe", roleKey: "operations", roleTemplateKey: "crm_executive" },
      [{ key: "operations", actions: ["viewDashboard"], capabilitySchemaVersion: 1 }]);
    record(variant, "CK7 survival", FOUR.every((k) => probe.includes(k)),
      `a crm_executive account on a v1 operations row [viewDashboard] resolves CRM ${show(crm(probe))}`);
  }
  // CK8
  if (!planned || !C) record(variant, "CK8", false, planned ? noCrmCore : planFailure);
  else {
    const visible = (a, caps) => (M.isExactAdministrator(a) ? caps : caps.filter((k) => !C.CRM_CAPABILITY_KEYS.includes(k)));
    const diff = (afterMap, view) => accounts.filter((a) => !same(view(a, before.get(a.id)), view(accountAfter(a.id), afterMap.get(a.id)))).map((a) => `#${a.id}`);
    const raw = (a, caps) => caps;
    const plantedRaw = diff(afterStripped, raw); const plantedPage = diff(afterStripped, visible);
    const realRaw = diff(after, raw); const realPage = diff(after, visible);
    record(variant, "CK8", plantedPage.length === 0 && plantedRaw.length > 0,
      `planted strip: raw ${plantedRaw.length} ${show(plantedRaw)}, through the rollout=admin filter ${plantedPage.length}; this plan: raw ${realRaw.length}${realRaw.length ? ` ${show(realRaw)}` : ""}, filtered ${realPage.length}`);
  }
}

// ── verdict ────────────────────────────────────────────────────────────────────────────────────────────
const failed = rows.filter((r) => !r.pass);
console.log(`\n${rows.length} rows: ${rows.length - failed.length} pass, ${failed.length} fail`);
if (failed.length) console.log(`failing: ${failed.map((r) => r.id).join(", ")}`);
if (OUT) fs.writeFileSync(OUT, JSON.stringify({ suite: "role-split-crm-carry", tree: TREE, head: HEAD,
  modules: { model: digest("shared/company-role-model.mjs"), roleSplit: digest("server/role-split.mjs"), crmCore: digest("server/crm-core.mjs") },
  rows }, null, 2));
process.exit(failed.length ? 1 : 0);
