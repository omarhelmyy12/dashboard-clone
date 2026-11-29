// ROLE SPLIT — one stored row per position, per company (operator decisions, 2026-09-22).
//
// Before this, fifteen positions sat on six shared stored rows, so a capability could not be given to one
// position without its neighbours, and a template was silently unioned into every legacy row. This module
// PLANS the migration from the stores as they are. It is pure: it reads what it is given and returns a
// plan. The server applies a plan only when the operator has approved its rehearsal (ROLE_SPLIT_APPLY must
// equal the plan's hash, computed again from the live stores at that boot).
//
// THE RULES THE PLAN ENCODES (each one an operator decision):
//   1. Twenty rows: one per company and title. Permissions follow each account's OWN title in ITS company.
//   2. Each account gets a `positionKey`. `roleKey` keeps its value, so every rule that reads a role name
//      (identity, rank, notification audiences, boot repairs) behaves exactly as before.
//   3. Every existing account keeps exactly the access it has today. A position someone holds gets the
//      set its holders resolve to now, before their own overrides; if two holders of one position resolve
//      differently, the plan REFUSES rather than change either of them.
//   4. A position nobody holds starts from its template alone, so none of the shared-row extras flow to it.
//   5. The dormant, company-less account (#16) is disabled — not deleted — and the audit log says so.
//   6. THE ROSTER SHEET decides company and title. Every account the sheet lists must be at the sheet's company
//      with the sheet's title (compared as positions); an account the plan would position that the sheet does
//      not list is refused too. The sheet is read with the server's own roster reader and the SAME company-id
//      settings, so a swapped id maps the Kozman section onto the Benchmark id and every account is refused.
//      No sheet, no apply.
import crypto from "node:crypto";
import {
  CAPABILITY_KEYS, POSITIONS, POSITION_BY_KEY, ROLE_TEMPLATE_BY_KEY, TEMPLATE_LEGACY_ROLE,
  accountRoleTemplateKey, positionForTitle, resolveCapabilities,
} from "../shared/company-role-model.mjs";

export const ROLE_SPLIT_MIGRATION_ID = "2026-09-role-split-one-row-per-position";
export const DORMANT_ACCOUNT_ID = 16;
const COMPANY_LABEL = { kozman: "Kozman", benchmark: "Benchmark" };

const inVocabularyOrder = (set) => CAPABILITY_KEYS.filter((key) => set.has(key));
const canonical = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
  return JSON.stringify(value === undefined ? null : value);
};
const sha256 = (text) => crypto.createHash("sha256").update(text).digest("hex");
const normEmail = (value) => String(value ?? "").trim().toLowerCase();

// What decides an account's access, and nothing else — so ordinary activity (sign-ins, notifications, a
// name typo fixed) never changes the hash, while any change to who holds what does.
function accountInput(a) {
  return {
    id: a.id, status: a.status ?? null, companyId: a.companyId ?? null, roleKey: a.roleKey ?? null,
    roleTemplateKey: accountRoleTemplateKey(a), position: a.position ?? null, positionKey: a.positionKey ?? null,
    capabilities: Array.isArray(a.capabilities) ? [...a.capabilities].sort() : [],
    allow: Array.isArray(a.capabilityOverrides?.allow) ? [...a.capabilityOverrides.allow].sort() : [],
    deny: Array.isArray(a.capabilityOverrides?.deny) ? [...a.capabilityOverrides.deny].sort() : [],
  };
}
const roleInput = (r) => ({ key: r?.key ?? null, actions: Array.isArray(r?.actions) ? [...r.actions] : null,
  capabilitySchemaVersion: r?.capabilitySchemaVersion ?? null, positionOf: r?.positionOf ?? null });

// The set an account resolves to from its ROW (and template), without its own per-account additions or
// removals. Those stay on the account and apply on top of the position row exactly as they did before.
function baseCapabilities(account, roles) {
  return new Set(resolveCapabilities({ ...account, capabilities: [], capabilityOverrides: { allow: [], deny: [] } }, roles));
}

export function companyKeyForAccount(account, companyIds) {
  const id = Number(account?.companyId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  if (id === Number(companyIds?.kozman)) return "kozman";
  if (id === Number(companyIds?.benchmark)) return "benchmark";
  return null;
}

// roster: the sheet's rows [{ email, companyId, companyKey, position }] (desiredRosterAccounts), or a string saying
// why it could not be read, or null when none was given.
export function planRoleSplit({ accounts, roles, companyIds, appliedMigrations = [], roster = null }) {
  const refusals = [];
  if (!Array.isArray(accounts) || !Array.isArray(roles)) return { refusals: ["accounts and roles must be arrays"] };
  if (!companyIds?.kozman || !companyIds?.benchmark || Number(companyIds.kozman) === Number(companyIds.benchmark)) {
    refusals.push("the Kozman and Benchmark company ids are not both configured (UID1723_KOZMAN_COMPANY_ID, UID1723_BENCHMARK_COMPANY_ID)");
  }
  if (appliedMigrations.includes(ROLE_SPLIT_MIGRATION_ID)) refusals.push("already applied (the migration ledger records it)");
  if (accounts.some((a) => typeof a?.positionKey === "string" && a.positionKey)) refusals.push("an account already carries a positionKey");
  for (const p of POSITIONS) if (roles.some((r) => r?.key === p.key)) refusals.push(`a stored row already uses the position key ${p.key}`);

  // 1. Who holds which position. Clients and the exact Administrator keep their identity rows untouched.
  const assignments = []; const unpositioned = [];
  for (const a of accounts) {
    if (a?.roleKey === "client" || a?.roleKey === "admin") { unpositioned.push({ id: a.id, name: a.name, reason: a.roleKey === "admin" ? "the Administrator (identity row kept)" : "a client portal account" }); continue; }
    const company = companyKeyForAccount(a, companyIds);
    if (!company) { unpositioned.push({ id: a.id, name: a.name, reason: "no company" }); continue; }
    const pos = positionForTitle(company, a.position);
    if (!pos) { unpositioned.push({ id: a.id, name: a.name, reason: `title ${JSON.stringify(a.position ?? "")} has no position at ${COMPANY_LABEL[company]}` }); continue; }
    // The same rule every writer applies (positionKeyForAccount, rosterPositionKey): the position's template
    // must be the account's own. Otherwise the account stays on its current row, unchanged and listed, rather
    // than seed a position with another template's set, or lose its position at its next ordinary edit.
    if (pos.templateKey !== accountRoleTemplateKey(a)) {
      unpositioned.push({ id: a.id, name: a.name, reason: `title ${JSON.stringify(pos.title)} is the ${pos.templateKey} position, but the account's template is ${accountRoleTemplateKey(a) ?? "none"}` });
      continue;
    }
    assignments.push({ id: a.id, name: a.name, positionKey: pos.key, company, title: pos.title, template: pos.templateKey, accountTemplate: accountRoleTemplateKey(a) });
  }

  // 2. The rows. A held position gets its holders' common base; an unheld one its template.
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const rows = []; const rowSource = {};
  for (const pos of POSITIONS) {
    const holders = assignments.filter((x) => x.positionKey === pos.key);
    let actions;
    if (holders.length) {
      const bases = holders.map((h) => ({ h, set: inVocabularyOrder(baseCapabilities(byId.get(h.id), roles)) }));
      const first = JSON.stringify(bases[0].set);
      const differing = bases.filter((b) => JSON.stringify(b.set) !== first);
      if (differing.length) {
        refusals.push(`${pos.company} ${JSON.stringify(pos.title)}: its holders resolve differently today (${bases.map((b) => `#${b.h.id} ${b.h.name}: ${b.set.length}`).join("; ")}), so one row cannot keep all of them unchanged`);
      }
      actions = bases[0].set;
      rowSource[pos.key] = `held by ${holders.map((h) => `#${h.id}`).join(", ")}: their current set`;
    } else {
      actions = inVocabularyOrder(new Set(ROLE_TEMPLATE_BY_KEY[pos.templateKey].capabilities));
      rowSource[pos.key] = `held by nobody: the ${pos.templateKey} template alone`;
    }
    const legacy = roles.find((r) => r?.key === TEMPLATE_LEGACY_ROLE[pos.templateKey]) || null;
    rows.push({
      key: pos.key, label: `${pos.title} (${COMPANY_LABEL[pos.company]})`,
      positionOf: { company: pos.company, title: pos.title, template: pos.templateKey },
      rank: Number.isFinite(Number(legacy?.rank)) ? Number(legacy.rank) : ROLE_TEMPLATE_BY_KEY[pos.templateKey].securityRank,
      allowedPages: Array.isArray(legacy?.allowedPages) ? [...legacy.allowedPages] : [],
      actions, reviewer: legacy?.reviewer === true, canAssign: actions.includes("assignEmployees"),
      // The Managing Partner stays locked to full access, exactly as the ceo row is today (the every-boot
      // full-access repair covers these rows too). Unlocking it is the operator's decision, not this round's.
      locked: pos.templateKey === "company_ceo", protected: true, isCustom: false, capabilitySchemaVersion: 1,
    });
  }

  // 3. The dormant account.
  const dormant = byId.get(DORMANT_ACCOUNT_ID) || null;
  let disable = null;
  if (!dormant) refusals.push(`account #${DORMANT_ACCOUNT_ID} (the dormant account to disable) does not exist`);
  else if (dormant.roleKey === "admin" || dormant.roleKey === "client" || companyKeyForAccount(dormant, companyIds) || (dormant.companyId != null && dormant.companyId !== 0)) {
    refusals.push(`account #${DORMANT_ACCOUNT_ID} is not the dormant, company-less staff account the operator named (roleKey ${dormant.roleKey}, companyId ${dormant.companyId ?? "none"})`);
  } else if (dormant.status !== "disabled") disable = { id: dormant.id, name: dormant.name, statusBefore: dormant.status ?? null };

  // 4. The roster sheet (rule 6).
  const assignmentById = new Map(assignments.map((x) => [x.id, x]));
  const sheetById = new Map();
  if (roster === null || roster === undefined) refusals.push("no roster sheet was given: set ROLE_SPLIT_ROSTER to the roster workbook the rehearsal used");
  else if (typeof roster === "string") refusals.push(roster);
  else {
    const byEmail = new Map();
    for (const r of roster) { const e = normEmail(r.email); if (!byEmail.has(e)) byEmail.set(e, []); byEmail.get(e).push(r); }
    for (const a of accounts) {
      if (a?.roleKey === "client" || a?.roleKey === "admin") continue;
      const listed = byEmail.get(normEmail(a.email)) || [];
      const x = assignmentById.get(a.id);
      const company = companyKeyForAccount(a, companyIds);
      const titlePos = company ? positionForTitle(company, a.position) : null;   // by company and title, whatever the template
      if (!listed.length) {
        if (x) refusals.push(`#${a.id} ${a.name}: the plan would put it on ${x.positionKey}, but the roster sheet does not list ${a.email}`);
        continue;
      }
      const same = listed.find((r) => Number(r.companyId) === Number(a.companyId));
      if (!same) {
        refusals.push(`#${a.id} ${a.name}: the sheet lists ${a.email} at ${listed.map((r) => COMPANY_LABEL[r.companyKey] || r.companyKey).join(" and ")}, but the account's company is ${company ? COMPANY_LABEL[company] : `id ${a.companyId ?? "none"}`}`);
        continue;
      }
      const sheetPos = positionForTitle(same.companyKey, same.position);
      sheetById.set(a.id, { company: same.companyKey, title: same.position, positionKey: sheetPos?.key || null });
      if ((sheetPos?.key || null) !== (titlePos?.key || null)) {
        refusals.push(`#${a.id} ${a.name}: the sheet names ${JSON.stringify(same.position)} at ${COMPANY_LABEL[same.companyKey]} (${sheetPos?.key || "no position"}), but the account's title is ${JSON.stringify(a.position ?? "")} (${titlePos?.key || "no position"})`);
      }
    }
  }

  // 5. Before and after, for every account.
  const rolesAfter = [...roles, ...rows];
  const people = accounts.map((a) => {
    const x = assignmentById.get(a.id);
    const after = x ? { ...a, positionKey: x.positionKey } : a;
    const before = inVocabularyOrder(new Set(resolveCapabilities(a, roles)));
    const afterSet = inVocabularyOrder(new Set(resolveCapabilities(after, rolesAfter)));
    const company = companyKeyForAccount(a, companyIds);
    return {
      id: a.id, name: a.name, companyId: a.companyId ?? null, company: company ? COMPANY_LABEL[company] : null,
      positionCompany: x ? COMPANY_LABEL[POSITION_BY_KEY[x.positionKey]?.company] || null : null,
      sheet: sheetById.get(a.id) ? { company: COMPANY_LABEL[sheetById.get(a.id).company], title: sheetById.get(a.id).title } : null,
      status: a.status ?? null,
      statusAfter: disable && disable.id === a.id ? "disabled" : (a.status ?? null),
      position: a.position ?? null, positionKey: x?.positionKey ?? null, before, after: afterSet,
      gained: afterSet.filter((c) => !before.includes(c)), lost: before.filter((c) => !afterSet.includes(c)),
    };
  });
  // The operator's rule: every existing account keeps exactly its access. Measured with the RAW resolver, so it
  // also sees the CRM keys the server hides from everyone but the Administrator until CRM_ROLLOUT=all; a plan
  // that would drop them (or add anything) is refused, by name, before it can be applied.
  for (const p of people) {
    if (p.gained.length || p.lost.length) {
      refusals.push(`#${p.id} ${p.name}: the split would change its access (gains [${p.gained.join(", ")}], loses [${p.lost.join(", ")}])`);
    }
  }

  const inputs = { accounts: accounts.map(accountInput).sort((p, q) => Number(p.id) - Number(q.id)), roles: roles.map(roleInput),
    // The sheet is an input too: the apply must use the sheet the rehearsal used.
    roster: Array.isArray(roster) ? roster.map((r) => ({ email: normEmail(r.email), companyId: Number(r.companyId) || null, position: String(r.position ?? "") }))
      .sort((p, q) => (p.email + p.companyId).localeCompare(q.email + q.companyId)) : null };
  const outputs = { rows, assignments: assignments.map(({ id, positionKey }) => ({ id, positionKey })), disable: disable ? disable.id : null };
  const planHash = sha256(canonical({ migration: ROLE_SPLIT_MIGRATION_ID, companyIds: { kozman: Number(companyIds?.kozman) || null, benchmark: Number(companyIds?.benchmark) || null }, inputs, outputs }));
  return { migration: ROLE_SPLIT_MIGRATION_ID, planHash, refusals, rows, rowSource, assignments, unpositioned, disable, people,
    rosterPeople: Array.isArray(roster) ? roster.length : null };
}

// Applies an approved plan to the given arrays IN PLACE. The caller persists, re-reads and verifies.
export function applyRoleSplitInMemory(plan, { accounts, roles, now = new Date().toISOString() }) {
  for (const row of plan.rows) roles.push(JSON.parse(JSON.stringify(row)));
  const byId = new Map(accounts.map((a) => [a.id, a]));
  for (const x of plan.assignments) byId.get(x.id).positionKey = x.positionKey;
  if (plan.disable) {
    const a = byId.get(plan.disable.id);
    a.statusBeforeDisable = a.status ?? null;
    a.status = "disabled"; a.disabledAt = now; a.disabledReason = "role split: the dormant, company-less legacy account (operator decision)";
    // A disabled account must not be re-entered through a link issued before it was disabled.
    for (const k of ["inviteToken", "inviteTokenHash", "inviteTokenAction", "inviteIssuedAt", "inviteExpiresAt",
      "passwordResetTokenHash", "passwordResetAction", "passwordResetIssuedAt", "passwordResetExpiresAt"]) if (k in a) a[k] = null;
  }
}

// The resolved set of every account read back from disk, compared with the plan. Any difference is a
// failure the caller must roll back.
export function verifyRoleSplit(plan, { accounts, roles }) {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const problems = [];
  for (const p of plan.people) {
    const a = byId.get(p.id);
    if (!a) { problems.push(`#${p.id} ${p.name}: missing after the write`); continue; }
    const got = inVocabularyOrder(new Set(resolveCapabilities(a, roles)));
    if (JSON.stringify(got) !== JSON.stringify(p.after)) problems.push(`#${p.id} ${p.name}: resolves to ${got.length}, planned ${p.after.length}`);
    // Against the account's access BEFORE the split too, not only the plan's own prediction: a planner that
    // dropped keys and predicted the drop would otherwise verify clean.
    if (JSON.stringify(got) !== JSON.stringify(p.before)) problems.push(`#${p.id} ${p.name}: resolves to ${got.length}, had ${p.before.length} before the split`);
    if ((a.status ?? null) !== p.statusAfter) problems.push(`#${p.id} ${p.name}: status ${a.status}, planned ${p.statusAfter}`);
    if ((a.positionKey ?? null) !== p.positionKey) problems.push(`#${p.id} ${p.name}: positionKey ${a.positionKey ?? "none"}, planned ${p.positionKey ?? "none"}`);
  }
  for (const row of plan.rows) if (!roles.some((r) => r?.key === row.key && JSON.stringify(r.actions) === JSON.stringify(row.actions))) problems.push(`row ${row.key} missing or different after the write`);
  return problems;
}
