#!/usr/bin/env node
// HELD ACCOUNTS REHEARSAL (long run item 8). READ-ONLY: it reads the live pages and the roster workbook, and writes a
// before-and-after table to --out. It creates, invites and changes nothing, and it holds no personal data itself: the
// people it rehearses come from --held (a local JSON list), and the output goes outside the repository.
//
// For each held person it answers what the invite would create TODAY, on the live store AFTER the role split:
//   company, title (the workbook's position), role template (the roster reader's mapping), the position row the
//   account lands on (the same rule as the server's positionKeyForAccount / the reconciliation's rosterPositionKey:
//   the title's position in the account's OWN company, only when its template is the account's template and the row
//   exists), and the permissions that account resolves to (the shipped resolveCapabilities over the post-split rows).
// Before: the person has no account (the shipped reconcileAccounts lists them as missing, with no identity conflict).
//
// The pages may be from before the role split (as the ones the rehearsal of plan 19da721c used). Then the split is
// applied in-process with the shipped planner and the same roster (planRoleSplit + applyRoleSplitInMemory). The server
// planned after its other boot-time updates, so the in-process hash differs from the approved one (--expect-plan
// reports it as a note). That is exact for a position NOBODY held at the split (its row is the template alone) and not
// for a held one (its row is its holders' set): a rehearsed person on a held row FAILS the verdict, and the tool must
// then be re-run on pages saved after the split. Pages saved after the split are used as they are.
//
// Usage: node docs/held-accounts-rehearsal.mjs --pages=<dir: live-accounts.json, live-roles.json> --workbook=<xlsx>
//          --held=<json [{ "name": "...", "company": "kozman"|"benchmark" }]> [--excluded=<json, same shape>]
//          --out=<dir> [--kozman=1 --benchmark=2] [--expect-plan=<64 hex>]
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { desiredRosterAccounts, parseRosterWorkbook, reconcileAccounts } from "../server/company-account-reconciliation.mjs";
import { planRoleSplit, applyRoleSplitInMemory, ROLE_SPLIT_MIGRATION_ID } from "../server/role-split.mjs";
import { resolveCapabilities, positionForTitle, CAPABILITIES, CAPABILITY_KEYS } from "../shared/company-role-model.mjs";

const arg = (name, fallback = null) => { const hit = process.argv.slice(2).find((a) => a.startsWith(`--${name}=`)); return hit ? hit.slice(name.length + 3) : fallback; };
const need = (name) => { const v = arg(name); if (!v) { console.error(`--${name}= is required`); process.exit(2); } return v; };
const PAGES = path.resolve(need("pages")); const WORKBOOK = path.resolve(need("workbook")); const HELD = path.resolve(need("held"));
const EXCLUDED = arg("excluded") ? path.resolve(arg("excluded")) : null; const OUT = path.resolve(need("out"));
const COMPANY = { kozman: Number(arg("kozman", "1")), benchmark: Number(arg("benchmark", "2")) };
const EXPECT_PLAN = arg("expect-plan");
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const norm = (v) => String(v ?? "").normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
const clone = (v) => JSON.parse(JSON.stringify(v));

// ── the live store, after the role split ─────────────────────────────────────────────────────────────────────────
let accounts = readJson(path.join(PAGES, "live-accounts.json")); let roles = readJson(path.join(PAGES, "live-roles.json"));
if (!Array.isArray(accounts)) accounts = accounts.accounts || [];
if (!Array.isArray(roles)) roles = roles.roles || [];
const sheets = parseRosterWorkbook(WORKBOOK);
const { desired, skipped } = desiredRosterAccounts(sheets, COMPANY);
const workbookSha = crypto.createHash("sha256").update(fs.readFileSync(WORKBOOK)).digest("hex");
const alreadySplit = roles.some((r) => r?.positionOf && typeof r.positionOf === "object");
let planHash = null; let rowSource = null; const findings = []; const notes = [];
if (!alreadySplit) {
  const roster = desired.map((r) => ({ email: r.email, companyId: r.companyId, companyKey: r.companyKey, position: r.position }));
  const plan = planRoleSplit({ accounts: clone(accounts), roles: clone(roles), companyIds: COMPANY, appliedMigrations: [], roster });
  planHash = plan.planHash; rowSource = plan.rowSource || {};
  if (plan.refusals?.length) findings.push(`the split planner refuses these pages: ${plan.refusals.join(" | ")}`);
  // In-process, the plan is computed on the raw pages; the server computed it after its other boot-time updates, so
  // the hash differs. That changes nothing for a position NOBODY held (its row is the template alone), and it matters
  // for a held one (its row is its holders' set). So a mismatch fails only when a rehearsed person lands on a held row.
  if (EXPECT_PLAN && plan.planHash !== EXPECT_PLAN) notes.push(`the in-process split plan is ${plan.planHash}, not the approved ${EXPECT_PLAN} (the server planned after its boot-time updates)`);
  const state = { accounts: clone(accounts), roles: clone(roles) };
  applyRoleSplitInMemory(plan, state);
  accounts = state.accounts; roles = state.roles;
}
const positionRows = roles.filter((r) => r?.positionOf && typeof r.positionOf === "object");

// ── who is held, who is held back ────────────────────────────────────────────────────────────────────────────────
const held = readJson(HELD); const excluded = EXCLUDED ? readJson(EXCLUDED) : [];
const plan = reconcileAccounts(accounts, desired, { roleRows: roles });
const missing = plan.missing || [];
const byNameCompany = (list, who) => list.filter((r) => norm(r.name) === norm(who.name) && r.companyKey === who.company);
const LABEL = Object.fromEntries(CAPABILITIES.map((c) => [c.key, c.label]));
// Permissions an operator should look at before approving: company-wide reach, account management, settings,
// password resets, and the CRM keys (inactive for non-administrators until CRM_ROLLOUT=all).
const SENSITIVE = new Set(["firmWideAccess", "runFirmWideJobs", "manageMembers", "viewAdministration", "resetPassword"]);
const rows = held.map((who) => {
  const inSheet = byNameCompany(desired, who);
  const notes = [];
  if (inSheet.length !== 1) { notes.push(inSheet.length ? `${inSheet.length} rows in the workbook` : "not in the workbook for that company"); return { who, ok: false, notes }; }
  const r = inSheet[0];
  const hasAccount = !byNameCompany(missing, who).length;
  if (hasAccount) notes.push("already has an account (not missing)");
  const pos = positionForTitle(r.companyKey, r.position);
  let positionKey = null;
  if (!pos) notes.push(`the title "${r.position}" is no position in ${r.companyKey}`);
  else if (pos.templateKey !== r.roleTemplateKey) notes.push(`the position's template ${pos.templateKey} differs from the roster's ${r.roleTemplateKey}`);
  else if (!positionRows.some((row) => row.key === pos.key)) notes.push(`no position row ${pos.key} in the store`);
  else positionKey = pos.key;
  const account = { id: 0, name: r.name, companyId: r.companyId, roleTemplateKey: r.roleTemplateKey, position: r.position, positionKey,
    status: "active", capabilityOverrides: { allow: [], deny: [] } };
  const caps = [...resolveCapabilities(account, roles)].filter((k) => CAPABILITY_KEYS.includes(k));
  const ordered = CAPABILITY_KEYS.filter((k) => caps.includes(k));
  return { who, ok: !hasAccount && Boolean(positionKey), name: r.name, email: r.email, companyKey: r.companyKey, companyId: r.companyId,
    title: r.position, roleTemplateKey: r.roleTemplateKey, positionKey,
    holders: accounts.filter((a) => a.positionKey && a.positionKey === positionKey).length,
    permissions: ordered, sensitive: ordered.filter((k) => SENSITIVE.has(k)), crm: ordered.filter((k) => /^crm[A-Z]/.test(k)), notes };
});
if (rowSource) for (const r of rows) {
  if (!r.positionKey) continue;
  const source = String(rowSource[r.positionKey] || "");
  if (source.startsWith("held by nobody")) r.rowFrom = "the template alone (nobody held it at the split)";
  else { r.rowFrom = source; findings.push(`${r.name} (${r.companyKey}) lands on ${r.positionKey}, a row seeded from its holders (${source}): re-run on post-split pages for its exact permissions`); }
}
const heldBack = excluded.map((who) => ({ who, inMissing: byNameCompany(missing, who).length, inHeldList: held.some((h) => norm(h.name) === norm(who.name) && h.company === who.company) }));
for (const h of heldBack) if (h.inHeldList) findings.push(`${h.who.name} (${h.who.company}) is both held and excluded`);
for (const r of rows) if (!r.ok) findings.push(`${r.who.name} (${r.who.company}): ${r.notes.join("; ")}`);
if (plan.conflictCount) findings.push(`the reconciliation reports ${plan.conflictCount} identity conflict(s)`);
const verdict = findings.length ? "FAIL" : "PASS";

// ── the table ────────────────────────────────────────────────────────────────────────────────────────────────────
fs.mkdirSync(OUT, { recursive: true });
const md = [];
md.push("# Held accounts: rehearsal (nothing is created)", "");
md.push(`VERDICT: ${verdict}. ${rows.length} held account(s) rehearsed; ${rows.filter((r) => r.ok).length} land on their own position row with no account today.${findings.length ? " Findings below." : ""}`, "");
md.push(`- Workbook sha256 ${workbookSha}; ${desired.length} roster row(s), ${skipped.length} skipped.`);
md.push(`- Store: ${alreadySplit ? "the pages are already split" : `the pages are pre-split; the split was applied in-process (plan ${planHash}${EXPECT_PLAN ? (planHash === EXPECT_PLAN ? ", equal to the approved plan" : ", NOT the approved plan") : ""})`}; ${positionRows.length} position row(s).`);
for (const n of notes) md.push(`- Note: ${n}.`);
md.push(`- Position rows can be edited in Settings after the split (for example to narrow CRM access): re-run this on the pages saved just before approval.`);
md.push(`- Before: none of them has an account. After: the invite creates the account below; the invite link is issued separately, one person at a time.`, "");
md.push("| # | Person | Company | Title | Template | Position row | Holders today | Permissions (named) | Look at before approving |");
md.push("|---|---|---|---|---|---|---|---|---|");
rows.forEach((r, i) => {
  if (!r.name) { md.push(`| ${i + 1} | ${r.who.name} | ${r.who.company} | - | - | - | - | - | ${r.notes.join("; ")} |`); return; }
  const perms = r.permissions.map((k) => `${LABEL[k] || k}`).join("; ");
  const look = [...r.sensitive.map((k) => LABEL[k] || k), ...(r.crm.length ? [`${r.crm.length} CRM permission(s), inactive until the CRM opens`] : []), ...r.notes].join("; ") || "-";
  md.push(`| ${i + 1} | ${r.name} | ${r.companyKey === "kozman" ? "Kozman" : "Benchmark"} | ${r.title} | ${r.roleTemplateKey} | ${r.positionKey || "NONE"} | ${r.holders} | ${perms} | ${look} |`);
});
md.push("", "## Held back (not in this rehearsal)", "");
for (const h of heldBack) md.push(`- ${h.who.name} (${h.who.company}): ${h.inMissing ? "still has no account" : "not listed as missing"}; left out on purpose (pending the parked cross-company fix).`);
if (findings.length) { md.push("", "## Findings", ""); for (const f of findings) md.push(`- ${f}`); }
fs.writeFileSync(path.join(OUT, "held-accounts.md"), `${md.join("\n")}\n`);
fs.writeFileSync(path.join(OUT, "held-accounts.json"), `${JSON.stringify({ verdict, findings, notes, workbookSha, planHash, rows, heldBack, migration: ROLE_SPLIT_MIGRATION_ID }, null, 1)}\n`);
console.log(`VERDICT: ${verdict}; ${rows.length} held; findings ${findings.length}; table -> ${path.join(OUT, "held-accounts.md")}`);
process.exit(verdict === "PASS" ? 0 : 1);
