import { PAGE_CAPABILITY, accountHasCapability, isExactAdministrator, securityRankForAccount } from "../../shared/company-role-model.mjs";

// Permissions & role registry — the live gate for every page and every action.
// ROLE_REGISTRY is mutable module state: setRoleRegistry writes it; canAccessPage / canPerform read it
// within this module; App reaches it via getRoleRegistry() — a live getter, never a snapshot, so a role
// edit (setRoleRegistry) takes effect immediately, with no reload.

export const permissionTooltip = "You do not have permission to perform this action.";
// The operator's 5-tier hierarchy. MIRRORS server/index.js ROLE_RANK — the server is authoritative and
// re-checks everything; this copy exists only so the UI can hide a control the server would refuse.
// Drift between the two shows up as a button that 403s, which is the failure mode this whole change
// set exists to remove, so keep them in step.
//   admin  >  [ceo = coo = cfo = hr_head = operations]  >  manager  >  senior  >  employee
export const DEFAULT_RANK = { admin: 0, ceo: 1, coo: 1, cfo: 1, hr_head: 1, operations: 1, manager: 2, senior: 3, employee: 4, odoo_user: 4, auditor: 4, hr: 4, client: 5 };
const RANK_FLOOR = 99;
// securityRank reads the CODE table ONLY — never the live registry, unlike App's rankOfRole (which
// prefers registry rank for approval routing). Settings → Positions lets a manageRoles holder edit a
// position's rank, so a rank that decides authority must not be reachable from there. Unknown keys
// (custom positions, deleted roles) fall to the FLOOR: they outrank nobody and reach nobody.
export function securityRank(roleOrUser) {
  if (roleOrUser && typeof roleOrUser === "object") return securityRankForAccount(roleOrUser);
  const r = DEFAULT_RANK[String(roleOrUser || "").trim().toLowerCase()];
  return Number.isFinite(r) ? r : RANK_FLOOR;
}
// The one hierarchy predicate, mirroring the server's. Peers are never below each other.
export function isStrictlyBelow(actorRoleOrUser, targetRoleOrUser) {
  return securityRank(targetRoleOrUser) > securityRank(actorRoleOrUser);
}
const LEADERSHIP_MAX_RANK = 1;
export function canGrantCapabilities(user) {
  return Boolean(user) && securityRank(user) <= LEADERSHIP_MAX_RANK;
}
// Off-by-default capabilities. Deliberately NOT routed through canPerform: that helper short-circuits
// admin AND ceo to true for every action, which would show a ceo reset controls it does not have.
// Only admin is inherent; everyone else needs a grant, per role (registry) or per user (account).
export function hasCapability(user, capability) {
  if (!user) return false;
  if (Array.isArray(user.resolvedCapabilities)) return user.resolvedCapabilities.includes(capability);
  return accountHasCapability(user, capability, ROLE_REGISTRY ? Object.values(ROLE_REGISTRY) : []);
}
// May `user` reset `targetRoleKey`'s password? Capability AND rank, exactly as the server evaluates it.
export function canResetPasswordFor(user, targetRoleOrUser) {
  return hasCapability(user, "resetPassword") && isStrictlyBelow(user, targetRoleOrUser);
}
// The single member-management gate. Org & Teams used to carry four hardcoded role arrays that
// disagreed with the server's capability, which is why cfo/operations saw buttons that 403'd and the
// ERP Admin was hidden from controls it could actually use. One capability, both sides.
export function canManageMembers(user) {
  return canPerform(user, "manageMembers");
}
// May `user` assign `targetRoleKey` to someone / re-position a member currently holding it? Mirrors the
// server's roleGrantError: all-access is admin-only, everything else is strictly below your own rank.
export function canAssignRole(user, targetRoleKey) {
  if (!canManageMembers(user)) return false;
  if (user?.roleKey === "admin") return true;
  if (targetRoleKey === "admin" || targetRoleKey === "ceo") return false; // all-access ⇒ admin only
  return isStrictlyBelow(user, targetRoleKey);
}

let ROLE_REGISTRY = null;
export function setRoleRegistry(list) {
  if (!Array.isArray(list)) { ROLE_REGISTRY = null; return; }
  const map = {};
  list.forEach((r) => { if (r && r.key) map[r.key] = r; });
  ROLE_REGISTRY = map;
}

export function canAccessPage(user, page) {
  if (!user) return false;
  if (user.roleKey === "client") return page === "portal"; // clients only ever see their own portal — never the internal dashboard
  if (page === "portal") return false; // portal is exclusively for clients — hidden from internal staff
  // Settings is Administrator-only (operator, 2026-09-19) while the Roles & Positions editor strips access
  // on an unchanged Save. ADDED TO the viewAdministration check below, not in place of it, and no
  // capability is changed. The server enforces the same rule on every Settings route
  // (settingsAdministratorOnly in server/index.js); this copy only hides the page. Interim: review once
  // that editor defect is fixed.
  if (page === "settings" && !isExactAdministrator(user)) return false;
  // New CRM rounds 2-3 (Q55): the crm2 page also opens for a crmHandover holder, whose only tabs there are the
  // handover queue and Workload. Each key stays separately switchable (OD:29-30), so the handover right must
  // not ride on crmPipeline. PAGE_CAPABILITY.crm2 itself stays "crmPipeline".
  if (page === "crm2") return hasCapability(user, "crmPipeline") || hasCapability(user, "crmHandover");
  const pageCapability = PAGE_CAPABILITY[page];
  if (pageCapability) return hasCapability(user, pageCapability);
  // Monthly Closings tracker — a role-based MANAGEMENT VIEW, granted AHEAD of the per-user page override
  // (exactly like `contacts` above). A custom allowedPages set customizes the page GRID; it must NOT
  // silently revoke a role's Closings, which is not a grid toggle and so had no path back (P4.1). C-level
  // is covered by the escape hatch above.
  if (page === "closings") return ["coo", "cfo", "hr_head", "operations", "manager", "senior"].includes(user.roleKey);
  // Per-user access override (set by HR/Operations when adding a user). Dashboard + Org are always allowed.
  if (Array.isArray(user.allowedPages)) return page === "dashboard" || page === "org" || user.allowedPages.includes(page);
  // Configured position privileges (live registry) take precedence over the hardcoded defaults. Dashboard is always allowed.
  if (ROLE_REGISTRY && ROLE_REGISTRY[user.roleKey]) return page === "dashboard" || (ROLE_REGISTRY[user.roleKey].allowedPages || []).includes(page);
  // Round 7: the old CRM's page keys (crm, activity, lost) are retired and listed nowhere here. The new CRM
  // (crm2) is decided by its capabilities above, never by these fallbacks.
  if (user.roleKey === "coo") return ["dashboard", "projects", "insights", "progress", "email", "ai", "org", "settings"].includes(page);
  if (user.roleKey === "cfo") return ["dashboard", "insights", "progress", "ai", "org", "settings"].includes(page);
  if (user.roleKey === "hr_head") return ["dashboard", "projects", "insights", "progress", "email", "ai", "org", "settings"].includes(page);
  if (user.roleKey === "manager") return ["dashboard", "projects", "insights", "progress", "email", "org"].includes(page);
  if (user.roleKey === "operations") return ["dashboard", "projects", "insights", "progress", "org"].includes(page);
  if (user.roleKey === "employee") return ["dashboard", "projects", "org"].includes(page);
  if (user.roleKey === "odoo_user") return ["dashboard", "projects", "ai", "org"].includes(page);
  if (user.roleKey === "auditor") return ["dashboard", "projects"].includes(page);
  if (user.roleKey === "hr") return page === "dashboard";
  if (user.roleKey === "client") return page === "portal";
  return false;
}

export function canPerform(user, action) {
  if (!user) return false;
  if (Array.isArray(user.resolvedCapabilities)) return user.resolvedCapabilities.includes(action);
  if (ROLE_REGISTRY || user.roleTemplateKey || user.capabilityOverrides) return hasCapability(user, action);
  // Configured position privileges (live registry) take precedence over the hardcoded defaults.
  if (ROLE_REGISTRY && ROLE_REGISTRY[user.roleKey]) return (ROLE_REGISTRY[user.roleKey].actions || []).includes(action);
  // These fallbacks run ONLY when the live registry has no entry for the role — i.e. exactly the case a
  // removed position lands in. "odoo_admin" was listed in every one of them, so deleting the position
  // while leaving these would have FAILED OPEN: the registry lookup would miss and the fallbacks would
  // hand it six capabilities and near-full page access. They are removed together, deliberately.
  if (action === "useEmailActions") return ["manager", "coo", "hr_head"].includes(user.roleKey);
  if (action === "customizeKpis") return ["ceo", "coo", "cfo", "hr_head"].includes(user.roleKey);
  if (action === "createEngagement") return ["admin", "manager", "ceo", "coo", "hr_head"].includes(user.roleKey);
  if (action === "manageMembers") return ["coo", "cfo", "hr_head", "operations"].includes(user.roleKey); // admin/ceo via the hatch above
  // Workstream C — service-delivery workflow capabilities
  if (action === "assignEmployees") return ["manager", "coo"].includes(user.roleKey);
  if (action === "completeOwnTask") return ["manager", "employee", "odoo_user"].includes(user.roleKey);
  if (action === "approveTaskCompletion") return ["manager", "coo", "hr_head"].includes(user.roleKey); // default approvers (registry can override)
  // UID 1606a — mirrors the DEFAULT_ROLES seed, which mirrors the role list ContactsView used to gate on.
  if (action === "manageClientContacts") return ["coo", "cfo", "hr_head", "operations", "manager"].includes(user.roleKey);
  return false;
}

// Owners = high-level leadership who see the Insights / Overdue feed alongside Managers & Operations.
export function isOwnerRole(user) {
  return ["admin", "ceo", "coo", "cfo"].includes(user?.roleKey);
}

export function restrictedButtonProps(allowed) {
  return allowed ? {} : { disabled: true, title: permissionTooltip };
}

// Live getter so App.rankOfRole reads the CURRENT registry (never a captured snapshot).
export function getRoleRegistry() { return ROLE_REGISTRY; }

// ── R-23 / UID 1527 — ONE CLIENT-SIDE MIRROR OF THE SERVER'S TASK-WRITE RULE ────────────────────
//
// The server decides task writes in `actorTaskWriteDenial`, on WHO YOU ARE RELATIVE TO THE TASK, never
// on a capability. The client asked a different question — "do you hold completeOwnTask?" — and the two
// disagreed BOTH ways: assigned without the capability gave no button on a write the server would
// accept, and holding the capability without assignment gave a button the server refused.
//
// THE SERVER'S THREE LIMBS, AND WHAT THIS MIRRORS:
//   1. client tenancy — a `client` reaches tasks only through the portal, which never renders these
//      controls. Deliberately not mirrored: there is no case here for it to get wrong.
//   2. assignEmployees AND callerMayEditTask — only the FIRST HALF is mirrored. The second resolves the
//      task's project against `callerAuthorityScope`, a server-side set of projects and clients the
//      browser is never sent. So an assignEmployees holder sees the control on a task whose project lies
//      outside their authority and the server then refuses with AUTHORITY_ERROR.
//      *** A KNOWN, DELIBERATE, PRE-EXISTING DIFFERENCE. *** Not introduced here: the same expression
//      already governed the post-update and upload controls. Closing it needs the authority scope on the
//      client, which is a data change and its own round.
//   3. membership of the task's assignee list — mirrored exactly (`user_ids` server-side).
//   Plus admin/ceo, which accountCan short-circuits to true server-side.
//
// ONE DEFINITION, not one per view. Three call sites gated completion controls and each carried its own
// copy of the question; a rule with three copies is three rules that will drift.
export function mayActOnTask(user, task, flags = {}) {
  if (!user || !task) return false;
  if (["admin", "ceo"].includes(user.roleKey)) return true;
  const canAssign = flags.canAssignEmployees ?? canPerform(user, "assignEmployees");
  if (canAssign) return true;
  const uid = Number(user.odooId);
  if (!Number.isFinite(uid) || !uid) return false;
  return (task.assignees || []).map(Number).includes(uid);
}
