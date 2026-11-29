// UIDs 1722-1729: one vocabulary for role defaults, account overrides and UI/server gates.
// Display positions are deliberately absent from every authorization predicate in this module.

export const CAPABILITIES = Object.freeze([
  ["viewDashboard", "Open the executive dashboard", "dashboard"],
  ["viewProjects", "Open projects", "projects"],
  ["viewPersonalTodo", "Use Personal To-Do", "todo"],
  ["viewSupportCenter", "Use Support Center", "support"],
  ["viewClientContacts", "Open client contacts", "contacts"],
  ["viewClosings", "Open monthly closings", "closings"],
  ["viewInsights", "Open company insights", "insights"],
  ["viewOrganization", "Open Organization", "org"],
  ["viewAdministration", "Open Administration and settings", "settings"],
  ["viewEmailCenter", "Open the email center", "email"],
  ["viewNexoraAi", "Open Nexora AI", "ai"],
  ["viewPortal", "Open the client portal", "portal"],
  ["viewFinancialCharts", "View financial charts", "dashboard"],
  ["completeOwnTask", "Complete an assigned task", "projects"],
  ["approveTaskCompletion", "Approve task completion", "projects"],
  ["assignEmployees", "Assign employees to tasks", "projects"],
  ["editTaskDeadline", "Edit task deadlines", "projects"],
  ["editTaskPriority", "Edit task priority", "projects"],
  ["viewUnassignedMetrics", "View unassigned dashboard metrics", "dashboard"],
  ["signoffMonthlyClosing", "Sign off a monthly closing", "closings"],
  ["manageRoles", "Manage role capabilities", "settings"],
  ["firmWideAccess", "Access all records in the account company", null],
  // Existing capabilities remain atomic and retain their current route contracts.
  // Round 7: no page. The old CRM page it was filed under is retired, and the capability acts in Closings,
  // Projects and Settings, so the Roles editor lists it under "Not tied to a section".
  ["createEngagement", "Create and manage engagements", null],
  ["manageMembers", "Manage company accounts", "org"],
  ["manageClientContacts", "Edit client contacts", "contacts"],
  ["viewAllClientContacts", "View every client contact in the account company", "contacts"],
  ["manageIntegrations", "Configure external services", "settings"],
  ["runFirmWideJobs", "Run company-wide scans and automations", null],
  ["resetPassword", "Issue password reset links", null],
  ["useEmailActions", "Use email actions", "email"],
  ["customizeKpis", "Customize dashboard KPIs", "dashboard"],
  // New CRM (round 1a). Two capabilities, separately switchable (operator decision 9): the pipeline and
  // client search, and the full CRM (the other tabs). Both open the same page.
  ["crmPipeline", "Use the CRM pipeline and client search", "crm2"],
  ["crmFull", "Use the full CRM", "crm2"],
  // New CRM (rounds 2 and 3). Three more, each separately switchable (operator: every capability stays
  // switchable). Start work and Sign also need crmFull at the route; crmHandover is view-only in round 3.
  ["crmStartWork", "Start work on a won deal before it is signed", "crm2"],
  ["crmSign", "Mark a won deal signed", "crm2"],
  ["crmHandover", "See the handover queue and Workload", "crm2"],
  // Round 4b: assigning the Project Manager and starting the handover (the Odoo contact, the project and its
  // tasks). Separate from crmHandover, which stays view-only.
  ["crmAssignPm", "Assign a Project Manager and create the project", "crm2"],
  // Role split: approval requests route to holders of this capability, not to role names. It reaches exactly
  // the accounts that received them by name (manager, admin, ceo, coo, cfo) plus the Operations Manager, whose
  // role name stopped matching after the roster backfill: through the oversight and operations-manager
  // templates, the all-keys Administrator and CEO sets, and the stored coo row (migration
  // 2026-09-receive-approval-notices). NOT through the Head of P&O template, which the hr_head name shares.
  ["receiveApprovalNotices", "Receive task approval requests", null],
].map(([key, description, page]) => Object.freeze({ key, description, page })));

export const CAPABILITY_KEYS = Object.freeze(CAPABILITIES.map(({ key }) => key));
export const PAGE_CAPABILITY = Object.freeze({
  dashboard: "viewDashboard", projects: "viewProjects", todo: "viewPersonalTodo", support: "viewSupportCenter",
  contacts: "viewClientContacts",
  closings: "viewClosings", insights: "viewInsights", org: "viewOrganization", settings: "viewAdministration",
  email: "viewEmailCenter", ai: "viewNexoraAi", portal: "viewPortal",
  crm2: "crmPipeline",
});

const BASIC = ["viewDashboard", "viewProjects", "viewPersonalTodo", "viewSupportCenter", "completeOwnTask"];
const SENIOR = [...BASIC, "viewClientContacts", "viewUnassignedMetrics", "assignEmployees", "editTaskDeadline", "editTaskPriority", "approveTaskCompletion"];
// Round 7 retired the old CRM screen and the seven capabilities that served only it. CRM access is the NEW_CRM
// keys below.
const OVERSIGHT = [...SENIOR, "viewClosings", "signoffMonthlyClosing", "receiveApprovalNotices"];
const CRM = ["viewDashboard", "viewClientContacts", "viewPersonalTodo", "viewSupportCenter", "viewAllClientContacts", "createEngagement"];
const CRM_READ = ["viewDashboard", "viewClientContacts", "viewPersonalTodo", "viewSupportCenter"];
// New CRM: every CRM position gets the full CRM for now (operator decision 9). Granted through the
// TEMPLATES, because before the role split four positions shared the `operations` row and only a template
// could tell them apart (Phase 0 report section 3). Since the split each position has its own row, seeded
// from its holders' sets (or from this template when nobody holds it), CRM keys included.
const NEW_CRM = ["crmPipeline", "crmFull", "crmStartWork", "crmSign"];
// The handover queue and Workload (round 3): only the two positions that assign Project Managers
// (operator: the Business Operations Executive and the Head of Partnerships & Operations).
const CRM_HANDOVER = ["crmHandover"];
// Assigning the Project Manager and creating the project (round 4b): the same two positions only.
const CRM_ASSIGN_PM = ["crmAssignPm"];
// Every key a CRM position holds through its template, kept through a Roles-editor save of a LEGACY row
// (resolveCapabilities); a position row's list is its own, so a key unticked there is gone.
export const CRM_POSITION_KEYS = Object.freeze([...NEW_CRM, ...CRM_HANDOVER, ...CRM_ASSIGN_PM]);
// What the Managing Partner's template does NOT hold: password resets, the handover queue and assigning a
// Project Manager (Q45: nobody but the two assigning positions acts on it; the Administrator holds both through
// its own template).
export const CEO_WITHHELD_KEYS = Object.freeze(["resetPassword", "crmHandover", "crmAssignPm"]);

const template = (key, label, securityRank, capabilities, options = {}) => Object.freeze({
  key, label, securityRank, capabilities: Object.freeze([...new Set(capabilities)]), ...options,
});

export const ROLE_TEMPLATES = Object.freeze([
  template("administrator", "Administrator", 0, CAPABILITY_KEYS, { locked: true }),
  template("company_ceo", "Company CEO", 1, CAPABILITY_KEYS.filter((key) => !CEO_WITHHELD_KEYS.includes(key)), { locked: true }),
  template("staff_oversight", "Oversight staff", 2, OVERSIGHT),
  template("operations_manager", "Operations Manager", 2, [...OVERSIGHT, "viewInsights"]),
  template("staff_senior", "Senior staff", 3, SENIOR),
  template("staff_basic", "Basic staff", 4, BASIC),
  template("crm_executive", "Strategic partnerships executive", 3, [...CRM, ...NEW_CRM]),
  template("partnerships_operations", "Partnerships and operations lead", 2, [...CRM, "viewInsights", "firmWideAccess", ...NEW_CRM, ...CRM_HANDOVER, ...CRM_ASSIGN_PM]),
  template("brand_partnerships", "Brand and partnerships executive", 4, [...CRM_READ, ...NEW_CRM]),
  template("business_operations", "Business operations executive", 4, ["viewDashboard", "viewInsights", "viewClientContacts", "viewAllClientContacts", "viewPersonalTodo", "viewSupportCenter", ...NEW_CRM, ...CRM_HANDOVER, ...CRM_ASSIGN_PM]),
  template("client", "Client portal", 5, ["viewPortal"]),
]);

export const ROLE_TEMPLATE_BY_KEY = Object.freeze(Object.fromEntries(ROLE_TEMPLATES.map((row) => [row.key, row])));

export const LEGACY_ROLE_TEMPLATE = Object.freeze({
  admin: "administrator", ceo: "company_ceo", coo: "partnerships_operations",
  cfo: "staff_oversight", hr_head: "partnerships_operations", manager: "staff_oversight",
  operations: "operations_manager", senior: "staff_senior", employee: "staff_basic",
  odoo_user: "staff_basic", auditor: "staff_basic", hr: "staff_basic", client: "client",
});

export const TEMPLATE_LEGACY_ROLE = Object.freeze({
  administrator: "admin", company_ceo: "ceo", staff_oversight: "manager",
  operations_manager: "operations", staff_senior: "senior", staff_basic: "employee",
  crm_executive: "operations", partnerships_operations: "coo",
  brand_partnerships: "operations", business_operations: "operations", client: "client",
});

// Role split: ONE stored row per position, per company (operator decision: twenty rows; permissions follow
// each account's own title in that account's company). A title in one company never carries over to the
// other. POSITION_TEMPLATE is derived from this table so the two cannot drift.
const positionSlug = (title) => String(title).toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const position = (company, title, templateKey) => Object.freeze({
  key: `${company}.${positionSlug(title)}`, company, title, templateKey,
});
export const POSITIONS = Object.freeze([
  position("kozman", "Tax Associate", "staff_basic"),
  position("kozman", "Jr. Tax Associate", "staff_basic"),
  position("kozman", "Sr. Tax Associate", "staff_senior"),
  position("kozman", "Tax Supervisor", "staff_oversight"),
  position("kozman", "Tax Manager", "staff_oversight"),
  position("kozman", "Operations Manager - Audit & Tax", "operations_manager"),
  position("kozman", "Managing Partner", "company_ceo"),
  position("kozman", "Head of Partnerships & Operations", "partnerships_operations"),
  position("kozman", "Sr. Executive - Strategic Partnerships & Executive Office", "crm_executive"),
  position("kozman", "Brand & Partnerships Executive", "brand_partnerships"),
  position("kozman", "Business Operations Executive", "business_operations"),
  position("benchmark", "Managing Partner", "company_ceo"),
  position("benchmark", "Sr. Accountant - Team Leader", "staff_oversight"),
  position("benchmark", "Sr. Accountant", "staff_senior"),
  position("benchmark", "Accountant", "staff_basic"),
  position("benchmark", "Junior Accountant", "staff_basic"),
  position("benchmark", "Sr. Executive - Strategic Partnerships & Executive Office", "crm_executive"),
  position("benchmark", "Head of Partnerships & Operations", "partnerships_operations"),
  position("benchmark", "Brand & Partnerships Executive", "brand_partnerships"),
  position("benchmark", "Business Operations Executive", "business_operations"),
]);
export const POSITION_BY_KEY = Object.freeze(Object.fromEntries(POSITIONS.map((row) => [row.key, row])));

export const POSITION_TEMPLATE = Object.freeze(Object.fromEntries(["kozman", "benchmark"].map((company) => [company,
  Object.freeze(Object.fromEntries(POSITIONS.filter((row) => row.company === company).map((row) => [row.title.toLowerCase(), row.templateKey])))])));

export function normalizePosition(value) {
  const title = String(value ?? "")
    // Q51 (operator): an en dash and a hyphen in a position title are the same character. The whole
    // hyphen/dash family U+2010 to U+2015 and the minus sign U+2212 read as "-".
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/\u00a0/g, " ")
    .replace(/\s*-\s*\d+\s*\/\s*\d+\s*$/u, "")
    .replace(/\s*-\s*\d+\s*$/u, "")
    .replace(/\bJr\.\s*Associate\b/giu, "Jr. Tax Associate")
    .replace(/Head of Partner Ships & Operations/giu, "Head of Partnerships & Operations")
    .replace(/\s+/g, " ").trim();
  // Operator decision (Q87, 2026-09-21, recorded in the new-CRM round 1a report): "Sr. Executive - Strategic
  // Partnerships" is the same position as "Sr. Executive - Strategic Partnerships & Executive Office". The roster
  // reader already rewrote it; now every path agrees.
  return /^sr\. executive - strategic partnerships$/iu.test(title) ? "Sr. Executive - Strategic Partnerships & Executive Office" : title;
}

export function roleTemplateForPosition(companyKey, position) {
  const company = String(companyKey ?? "").trim().toLowerCase();
  const title = normalizePosition(position).toLowerCase();
  return POSITION_TEMPLATE[company]?.[title] || null;
}

// The position an account holds: its own title, in its own company. "Managing Director..." is the Managing
// Partner position of that company, as the roster reader already treats it. A title with no position
// leaves the account resolving exactly as it did before the split.
export function positionForTitle(companyKey, title) {
  const company = String(companyKey ?? "").trim().toLowerCase();
  const normal = normalizePosition(title).toLowerCase();
  const own = POSITIONS.find((row) => row.company === company && row.title.toLowerCase() === normal);
  if (own) return own;
  if (/^(managing director|managing partner)/i.test(normal)) return POSITIONS.find((row) => row.company === company && row.templateKey === "company_ceo") || null;
  return null;
}

export function accountRoleTemplateKey(account) {
  const explicit = String(account?.roleTemplateKey || "").trim();
  if (ROLE_TEMPLATE_BY_KEY[explicit]) return explicit;
  return LEGACY_ROLE_TEMPLATE[String(account?.roleKey || "").trim().toLowerCase()] || null;
}

export function securityRankForAccount(account) {
  return ROLE_TEMPLATE_BY_KEY[accountRoleTemplateKey(account)]?.securityRank ?? 99;
}

const cleanOverride = (values) => [...new Set((Array.isArray(values) ? values : []).map(String).filter((key) => CAPABILITY_KEYS.includes(key)))];

export function validateCapabilityArray(value, { allowed = CAPABILITY_KEYS } = {}) {
  if (!Array.isArray(value)) return null;
  const allowedSet = new Set(allowed);
  if (value.some((key) => typeof key !== "string" || !allowedSet.has(key))) return null;
  if (new Set(value).size !== value.length) return null;
  return [...value];
}

// A position row is found by its EXACT key, never by the first row matching a role name, and it carries an
// explicit list: no template is unioned in. An account naming a position row that does not exist resolves
// to nothing but its own overrides (fail closed), and the boot census names it.
export function positionRowFor(account, roleRows = []) {
  const key = typeof account?.positionKey === "string" ? account.positionKey : "";
  if (!key) return null;
  const row = Array.isArray(roleRows) ? roleRows.find((candidate) => candidate?.key === key) : null;
  return row && row.positionOf && typeof row.positionOf === "object" ? row : null;
}

export function resolveCapabilities(account, roleRows = []) {
  if (!account) return Object.freeze([]);
  if (typeof account.positionKey === "string" && account.positionKey) {
    const row = positionRowFor(account, roleRows);
    const base = new Set(row && Array.isArray(row.actions) ? row.actions.filter((key) => CAPABILITY_KEYS.includes(key)) : []);
    for (const key of cleanOverride(account.capabilities)) base.add(key);
    for (const key of cleanOverride(account.capabilityOverrides?.allow)) base.add(key);
    for (const key of cleanOverride(account.capabilityOverrides?.deny)) base.delete(key);
    return Object.freeze([...base]);
  }
  const templateKey = accountRoleTemplateKey(account);
  const canonical = ROLE_TEMPLATE_BY_KEY[templateKey]?.capabilities || [];
  const roleKey = String(account.roleKey || "");
  // Role split: a POSITION row is reached only through positionKey, never through a role name. Otherwise any
  // account whose roleKey were set to a position key would take that position's list, from any company.
  const configuredRole = Array.isArray(roleRows)
    ? roleRows.find((row) => !(row?.positionOf && typeof row.positionOf === "object") && (row?.key === roleKey || row?.key === templateKey))
    : null;
  const configured = configuredRole?.actions;
  // Pre-1722 role stores did not know the page/action vocabulary. Merge their legacy actions with the
  // canonical template exactly once in memory; a role saved through the new editor carries schema v1
  // and its explicit omissions are then respected as deliberate disables.
  const base = new Set(configuredRole?.capabilitySchemaVersion === 1
    ? (Array.isArray(configured) ? configured.filter((key) => CAPABILITY_KEYS.includes(key)) : [])
    : [...canonical, ...(Array.isArray(configured) ? configured.filter((key) => CAPABILITY_KEYS.includes(key)) : [])]);
  // CRM access is granted by POSITION until the role split gives each position its own row (audit 02c55d6 §5.2;
  // round 1a contract §12.1.5). A row saved through the Roles editor carries schema v1, and its actions are then
  // the whole list: one save of a shared row, even with nothing changed, took the CRM keys from every CRM position
  // on it. So every CRM_POSITION_KEYS key the template grants (the pipeline, the full CRM, Start work, Sign and,
  // for the two assigning positions, the handover queue and assigning a Project Manager) survives the stamp. A row
  // can still ADD them; only a per-account deny below removes what a position grants. Since the role split this
  // line serves only accounts WITHOUT a positionKey: the positionKey branch above returns the position row's own
  // list, where a removal sticks. Keep it: the split's planner seeds a held position row from its holders' sets,
  // and a holder on a v1 legacy row has its CRM keys only through this line (docs/role-split-crm-carry.mjs MX4).
  if (configuredRole?.capabilitySchemaVersion === 1) for (const key of canonical) if (CRM_POSITION_KEYS.includes(key)) base.add(key);
  // Legacy per-account capabilities are retained as explicit allows.
  for (const key of cleanOverride(account.capabilities)) base.add(key);
  for (const key of cleanOverride(account.capabilityOverrides?.allow)) base.add(key);
  for (const key of cleanOverride(account.capabilityOverrides?.deny)) base.delete(key);
  return Object.freeze([...base]);
}

export function accountHasCapability(account, capability, roleRows = []) {
  return resolveCapabilities(account, roleRows).includes(capability);
}

export function accountCompanyId(account) {
  const value = Number(account?.companyId);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function sameCompany(account, companyId) {
  const expected = accountCompanyId(account); const actual = Number(companyId);
  return expected !== null && Number.isSafeInteger(actual) && expected === actual;
}

// UID 1739 — firm-wide company access is a role identity decision, not a capability or
// display-label decision. Keep this exact: aliases, case variants and forged labels must not
// acquire the Administrator's cross-company boundary.
export function isExactAdministrator(account) {
  return account?.roleKey === "admin";
}

export function sanitizeCapabilityOverrides(value) {
  if (value === undefined) return { allow: [], deny: [] };
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const keys = Object.keys(value);
  if (keys.length !== 2 || !keys.includes("allow") || !keys.includes("deny")) return null;
  const allow = validateCapabilityArray(value.allow); const deny = validateCapabilityArray(value.deny);
  if (!allow || !deny || allow.some((key) => deny.includes(key))) return null;
  // This value is persisted on account rows. Store neutralisation deliberately walks and rewrites its
  // input at the sink, so returning a frozen request-derived object would make every account save fail.
  // Canonical capability/template definitions remain frozen; this is only a sanitized mutable copy.
  return { allow, deny };
}

export function companyBrand(company) {
  const name = String(company?.name || "").trim();
  return /benchmark/i.test(name) ? "Benchmark" : (name || "Kozman");
}
