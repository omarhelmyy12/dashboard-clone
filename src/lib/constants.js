// Data constants extracted from App.jsx (no behaviour change; moved verbatim from the reconciled source).
import {
  LayoutDashboard, TrendingUp, ClipboardList, Zap, CalendarCheck,
  Mail, Bot, Users, User, Network, Settings, CheckSquare, LifeBuoy, Handshake
} from "lucide-react";
import { CAPABILITIES as SHARED_CAPABILITIES } from "../../shared/company-role-model.mjs";
import { CRM_LABELS, CRM_PAGE_KEY } from "../../shared/crm-vocabulary.mjs";

export const navItems = [
  { label: "Dashboard", page: "dashboard", icon: LayoutDashboard },
  { label: CRM_LABELS.navLabel, page: CRM_PAGE_KEY, icon: Handshake },
  { label: "Projects", page: "projects", icon: ClipboardList },
  { label: "Kozman Insights", page: "insights", icon: Zap },
  { label: "Closings", page: "closings", icon: CalendarCheck },
  { label: "Email Center", page: "email", icon: Mail },
  { label: "Personal To-Do", page: "todo", icon: CheckSquare },
  { label: "Support Center", page: "support", icon: LifeBuoy },
  { label: "Kozman AI", page: "ai", icon: Bot },
  { label: "Client Contacts", page: "contacts", icon: Users },
  { label: "My Portal", page: "portal", icon: User },
  { label: "Org & Teams", page: "org", icon: Network },
  { label: "Settings", page: "settings", icon: Settings }
];
// App/module grouping for the sidebar launcher + switcher (data-driven — add a module by adding an entry here).
export const APPS = [
  { id: "crm", label: "CRM", icon: TrendingUp, pages: [CRM_PAGE_KEY] },
  { id: "clients", label: "Clients", icon: Users, groups: [
    { label: "Directory", pages: ["contacts"] },
    { label: "Projects & delivery", pages: ["projects", "closings"] },
    { label: "Services insights", pages: ["insights"] },
  ] },
  { id: "workspace", label: "Workspace", icon: Mail, pages: ["email", "ai", "todo", "support"] },
  { id: "admin", label: "Administration", icon: Settings, pages: ["org", "settings"] },
];
export const PAGE_META = Object.fromEntries(navItems.map((n) => [n.page, n]));
export const appPageKeys = (app) => (app.groups ? app.groups.flatMap((g) => g.pages) : (app.pages || []));

// T2: default cards shown on the editable dashboard board (ids map to the metric library in the render).
export const DEFAULT_DASH_CARDS = ["projects", "active_tasks", "delayed", "active_clients", "completed_tasks", "pending_tasks", "overdue_tasks", "unassigned"];
// Default order of the larger exec panels (moveable in Edit Dashboard mode).
export const DEFAULT_DASH_PANELS = ["active_projects", "service_mix", "active_tasks", "delayed_tasks"];
// T5: role choices + per-user page toggles for the Add/Edit member modal
export const MEMBER_ROLE_OPTIONS = [
  { roleKey: "manager", role: "Manager" },
  { roleKey: "operations", role: "Operations" },
  { roleKey: "senior", role: "Senior Associate" },
  { roleKey: "employee", role: "Employee" },
  { roleKey: "hr_head", role: "HR" },
  { roleKey: "cfo", role: "CFO (Finance)" },
  { roleKey: "coo", role: "COO (Operations Lead)" },
];
// DEV-ONLY persona switcher — one entry per internal role that produces a distinct, role-gated
// dashboard variant. Lets an authenticated admin preview each role's surfaces (CFO revenue chart /
// KPI tiles, COO / HR-head / Odoo-admin / Employee blocks) which are otherwise unreachable because
// the signed-in Odoo account's job title pins the role. Rendered only when import.meta.env.DEV is
// true (App gates on it), so this never ships in a production build. Ordered leadership → delivery.
export const DEV_ROLE_OPTIONS = [
  { roleKey: "ceo", role: "Managing Partner (CEO)" },
  { roleKey: "cfo", role: "CFO — Finance" },
  { roleKey: "coo", role: "COO — Operations" },
  { roleKey: "hr_head", role: "Head of Brand (HR Head)" },
  { roleKey: "manager", role: "Manager" },
  { roleKey: "operations", role: "Operations" },
  { roleKey: "senior", role: "Senior Associate" },
  { roleKey: "employee", role: "Employee" },
  { roleKey: "odoo_user", role: "Odoo User" },
  { roleKey: "auditor", role: "Auditor" },
  { roleKey: "hr", role: "HR" },
  { roleKey: "client", role: "Client (Portal)" },
];
// T1.5: the two portal sections a client contact can be granted. These keys MUST match the server's
// PORTAL_CATEGORIES — the server is authoritative and filters any submitted value against its own closed
// set, so a key that drifts here is silently dropped there rather than granting anything.
// "Engagement progress" deliberately covers the timeline, monthly closings AND the updates feed: the
// browser computes closing cells from the same task array that feeds the timeline, so splitting them
// would render FALSE percentages rather than withholding the card.
export const PORTAL_CATEGORY_TOGGLES = [
  { key: "collection", label: "Documents & requests" },
  { key: "progress", label: "Engagement progress" },
];
export const MEMBER_PAGE_TOGGLES = [
  { page: "projects", label: "Projects" },
  { page: "insights", label: "Kozman Insights" },
  { page: "email", label: "Email Center" },
  { page: "settings", label: "Settings" },
];
// Enterprise roles: friendly capability labels mapped to canPerform action keys.
const LEGACY_CAPABILITY_OPTIONS = [
  { action: "createEngagement", label: "Create & manage engagements" },
  { action: "assignEmployees", label: "Assign work to staff" },
  { action: "completeOwnTask", label: "Complete own tasks" },
  { action: "approveTaskCompletion", label: "Approve task completion" },
  // R-22 — `planned` MARKS A CAPABILITY NOTHING READS YET, and its string is what the screen shows.
  //
  // A property on the record, not two names written into the renderer: the next placeholder is marked
  // by adding this field and the UI picks it up without being edited. An inert toggle that is not
  // MARKED inert is the defect — the operator ticks it, the screen accepts it, and nothing happens.
  { action: "customizeKpis", label: "Customize dashboard KPIs", planned: "Not built yet — this switch does nothing today." },
  { action: "useEmailActions", label: "Use email actions", planned: "Not built yet — the Email Centre is planned." },
  { action: "manageMembers", label: "Manage team members" },
  // UID 1606a — the client CONTACT DIRECTORY, which is not "team members": manageMembers governs who is
  // on the FIRM's team. Offered here because a capability the server reads and the position editor does
  // not offer is a live privilege with no control to grant or revoke it (region D-R- of the R-30
  // partition), which is a defect in its own right.
  { action: "manageClientContacts", label: "Manage client contacts" },
  { action: "manageRoles", label: "Manage roles & positions" },
  // R-22b — admin-only, and now genuinely small: it carries PUT /email-config ALONE, the route it was
  // designed around and one that becomes credential-holding the moment SMTP is configured.
  //
  // THE SPLIT HAPPENED. R-22 folded the firm-wide job routes in here and wrote a trigger — "if a SECOND
  // firm-wide-job route appears, split" — that was ALREADY SATISFIED when it was written: the population
  // was never one. Two job routes plus a config route shared one helper, and they did at base. A
  // count-based trigger reads as a condition someone will check later and is in fact a decision already
  // made, so the replacement is `runFirmWideJobs` below and no numeric trigger is attached to it.
  { action: "manageIntegrations", label: "Configure external services" },
  // R-22b — "may cause firm-wide jobs to run". Three routes: POST /notifications/scan-overdue,
  // POST /automations/run, PUT /automations/:id. The third edits a standing rule rather than running
  // one, and that imprecision is deliberate and reasoned: the scheduler re-evaluates whatever is
  // enabled, so a rule you can enable is a job you can cause. Server-side rationale at the PUT route.
  { action: "runFirmWideJobs", label: "Run firm-wide scans & automations" },
  // Off by default and inherent to admin alone. Ticking it here grants it to a POSITION; the per-user
  // grant lives on the member's own dialog in Org & Teams. Either way the holder's reach is bounded by
  // their own rank — they can only ever reset someone below their level.
  { action: "resetPassword", label: "Reset passwords (members below their level)" },
];
export const CAPABILITY_OPTIONS = SHARED_CAPABILITIES.map(({ key, description, page }) => ({
  action: key,
  label: description,
  page,
  ...(LEGACY_CAPABILITY_OPTIONS.find((row) => row.action === key)?.planned
    ? { planned: LEGACY_CAPABILITY_OPTIONS.find((row) => row.action === key).planned }
    : {}),
}));

// F4 — WHICH SECTION EACH PRIVILEGE ACTS IN, so Roles & Positions can present them together instead of as
// two unrelated checkbox grids. Before this, an operator saw a list of pages and a separate list of
// capabilities with nothing connecting them, and no way to tell that (say) "Add & manage CRM leads" is
// inert unless the position can also open the CRM page.
//
// `page` is the section the privilege operates in — a grouping and a warning, NOT a new rule: the server's
// authority is unchanged (sanitizeRolePayload still stores allowedPages and actions exactly as before),
// so this changes how the choice is PRESENTED, never what it means. `page: null` means the privilege is
// not tied to one section.
const LEGACY_CAPABILITY_PAGE = {
  assignEmployees: "projects",
  completeOwnTask: "projects",
  approveTaskCompletion: "projects",
  customizeKpis: "dashboard",
  useEmailActions: "email",
  manageMembers: "org",
  manageRoles: "settings",
  manageIntegrations: "settings", // email configuration lives in Settings
  // R-22b — NULL, NOT "settings", and the difference is a false statement on screen. `page` drives the
  // warning "Not in effect — this position cannot open <page>". The server gate for this capability
  // (rejectScanTrigger) is capability-only with NO page component, so `manager` — which holds the
  // capability and does not have the Settings page — would be told the privilege is inert while the
  // server honours it. That is the fail-OPEN direction of the same misrepresentation the warning exists
  // to prevent, so the capability is declared unscoped rather than pinned to a page it does not require.
  // UID 1606a — NULL for the same reason as runFirmWideJobs, and it is measured rather than assumed:
  // "contacts" is NOT in ALL_PAGES, and canAccessPage returns true for it ahead of every registry check,
  // so the Contacts screen is open to all staff. Pinning this capability to a page would make the editor
  // render "Not in effect - this position cannot open contacts" about a page no position can be denied.
  manageClientContacts: null,
  runFirmWideJobs: null,
  resetPassword: null, // spans Org (per-member) and Settings (per-position); bounded by rank, not by page
};
export const CAPABILITY_PAGE = Object.freeze(Object.fromEntries(CAPABILITY_OPTIONS.map((row) => [row.action, row.page ?? LEGACY_CAPABILITY_PAGE[row.action] ?? null])));
// The privileges that act inside a given page, in CAPABILITY_OPTIONS order.
export const capabilitiesForPage = (page) => CAPABILITY_OPTIONS.filter((c) => CAPABILITY_PAGE[c.action] === page);
// The ones that belong to no single page.
export const UNSCOPED_CAPABILITIES = CAPABILITY_OPTIONS.filter((c) => !CAPABILITY_PAGE[c.action]);
// Activity / audit log — category metadata (chip label + colour) and a compact timestamp formatter.
// color = the category's identity/status hue (left border + coloured text for the two status rows);
// tint = its .14 fill for the tinted chip. Identity rows use --cat-* (label text falls back to ink,
// since categorical slots aren't text-safe); approval/security keep their text-safe status colour.
export const AUDIT_CAT_MAP = {
  role:       { label: "Role",       color: "var(--cat-5)",  tint: "rgba(var(--cat-5-rgb), 0.14)" },
  automation: { label: "Automation", color: "var(--accent)", tint: "rgba(var(--accent-rgb), 0.14)" },
  service:    { label: "Service",    color: "var(--cat-1)",  tint: "rgba(var(--cat-1-rgb), 0.14)" },
  template:   { label: "Template",   color: "var(--cat-3)",  tint: "rgba(var(--cat-3-rgb), 0.14)" },
  approval:   { label: "Approval",   color: "var(--success)", tint: "rgba(var(--success-rgb), 0.14)" },
  invite:     { label: "Invite",     color: "var(--cat-7)",  tint: "rgba(var(--cat-7-rgb), 0.14)" },
  email:      { label: "Email",      color: "var(--cat-4)",  tint: "rgba(var(--cat-4-rgb), 0.14)" },
  recurring:  { label: "Recurring",  color: "var(--cat-8)",  tint: "rgba(var(--cat-8-rgb), 0.14)" },
  security:   { label: "Security",   color: "var(--danger)", tint: "rgba(var(--danger-rgb), 0.14)" },
};
export const AUDIT_CATS = [
  { key: "all", label: "All" },
  { key: "role", label: "Roles" },
  { key: "automation", label: "Automations" },
  { key: "service", label: "Services" },
  { key: "template", label: "Templates" },
  { key: "approval", label: "Approvals" },
  { key: "invite", label: "Invites" },
  { key: "email", label: "Email" },
  { key: "recurring", label: "Recurring" },
  { key: "security", label: "Security" },
];
// Notification preferences — map each notification type to a user-facing category that can be muted (per user, in localStorage).
export const NOTIF_TYPE_CAT = {
  manager_assigned: "assignment", task_assigned: "assignment",
  approval_requested: "approval", approval_rejected: "approval", task_completed: "approval",
  mention: "mention", task_message: "mention",
  followup_due: "crm", lead_lost: "crm", stage_change: "crm",
  // New CRM (round 7): the three CRM notices mute with the CRM category; the Project Manager notice is an
  // assignment of work, so it mutes with task assignments.
  crm_client_handler: "crm", crm_opportunity: "crm", crm_handover: "crm",
  crm_project_manager: "assignment",
  document_uploaded: "document",
  automation: "alert",
  recurring_engagement: "recurring",
};
export const NOTIF_CATS = [
  { key: "assignment", label: "Task assignments", hint: "When work is assigned to you or your team" },
  { key: "approval", label: "Approvals & completions", hint: "Approval requests, sign-offs and send-backs" },
  { key: "mention", label: "Mentions & messages", hint: "When you're @mentioned or a task gets a message" },
  { key: "crm", label: "CRM & leads", hint: "Clients you handle, their new opportunities, handovers waiting" },
  { key: "document", label: "Document uploads", hint: "When a document is attached to a task" },
  { key: "alert", label: "Automated alerts", hint: "Overdue / SLA reminders from automations" },
  { key: "recurring", label: "Recurring engagements", hint: "When a scheduled engagement spins up a project" },
];
export const suggestedPromptsByRole = {
  odoo_user: ["what tasks are assigned to me", "show my overdue tasks", "what is due this week"],
  cfo: ["which contracts are delayed", "show outstanding invoices", "summarize financial exposure"],
  hr_head: ["show employee task load", "who has overdue tasks", "summarize team performance"],
  default: ["show audit risks", "which contracts are delayed", "summarize client performance"]
};
export const removedKpiLabels = new Set(["Won Contracts", "Pending Pipeline", "Avg Audit Completion", "Delayed Contracts", "YTD Revenue"]);
export const projectKanbanStages = ["Data Collection", "Bookkeeping", "Reporting", "First Review", "Second Review"];
// Service names for project-type pickers now come from the server's active templates (see `allServiceNames`), not a hardcoded list.
export const fallbackUser = {
  id: "odoo-loading",
  name: "Loading Odoo Users",
  role: "Odoo",
  roleKey: "odoo_user",
  assignedClientIds: []
};

// Leadership/role personas mapped to REAL employees (merged with their Odoo users by name at runtime,
// so the roleKey drives access while the odooId resolves "My Tasks" scoping). One persona per access level.
export const partnerPersonas = [
  { id: "persona-hany", name: "Hany Kozman", role: "Managing Partner", roleKey: "ceo", assignedClientIds: [], odooId: null, groups: [] },
  { id: "persona-dina", name: "Dina Kozman", role: "Head of Partnerships & Operations", roleKey: "coo", assignedClientIds: [], odooId: null, groups: [] },
  { id: "persona-sherif", name: "Sherif Hanna", role: "Financial Advisor", roleKey: "cfo", assignedClientIds: [], odooId: null, groups: [] },
  { id: "persona-dalia", name: "Dalia Kozman", role: "Head of Brand Excellence", roleKey: "hr_head", assignedClientIds: [], odooId: null, groups: [] },
  { id: "persona-manager", name: "Emam Adel", role: "Operations Manager – Audit & Tax", roleKey: "manager", assignedClientIds: [], odooId: null, groups: [] },
  { id: "persona-employee", name: "Mostafa Abdel Razik", role: "Sr. Tax Associate", roleKey: "employee", assignedClientIds: [], odooId: null, groups: [] }
];

// Names of manager-role personas — used to filter the "Manager" assignment dropdown to managers.
export const MANAGER_NAMES = partnerPersonas.filter((p) => p.roleKey === "manager").map((p) => p.name);
export const initialQuickProjectForm = {
  name: "",
  partner: "",
  manager: "",
  dateStart: "",
  dateEnd: ""
};

export const initialQuickTaskForm = {
  name: "",
  projectId: "",
  assigneeId: "",
  deadline: "",
  priority: "0"
};
export const connectedSystems = [
  { name: "QuickBooks", status: "Syncing", lastSyncMinutes: 0 },
  { name: "Odoo", status: "Error", lastSyncMinutes: 18 }
];

// Live localStorage keys — one namespace so two features can never silently collide on a string.
export const STORAGE_KEYS = {
  currentDemoUser: "nexora-current-demo-user",
  devRoleOverride: "kozman-dev-role-override", // DEV-only persona switcher; ignored unless import.meta.env.DEV
  emailCenter: "nexora-email-center",
  emailReminders: "nexora-email-reminders",
  emailDrafts: "nexora-email-drafts",
  taskEvidence: "kozman-task-evidence",
  taskEdits: "kozman-task-edits",
};
