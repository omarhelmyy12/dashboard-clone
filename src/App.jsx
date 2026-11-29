import {
  AlertTriangle,
  Bell,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Clock,
  Copy,
  Eye,
  FileText,
  FlaskConical,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Mail,
  MessageSquare,
  Moon,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Paperclip,
  RefreshCw,
  Search,
  Settings,
  Sun,
  Trash2,
  Undo2,
  User
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import KozmanLogo from "./components/KozmanLogo";
import PanelMove from "./components/PanelMove";
import AssignSelect from "./components/AssignSelect";
import AiView from "./components/views/AiView.jsx";
import ContactsView from "./components/views/ContactsView.jsx";
import OrgView from "./components/views/OrgView.jsx";
import PortalView from "./components/views/PortalView.jsx";
import ClosingsView from "./components/views/ClosingsView.jsx";
import SettingsView from "./components/views/SettingsView.jsx";
import ProjectsView from "./components/views/ProjectsView.jsx";
import InsightsView from "./components/views/InsightsView.jsx";
import DashboardView from "./components/views/DashboardView.jsx";
import EmailView from "./components/views/EmailView.jsx";
import PersonalTodoView from "./components/views/PersonalTodoView.jsx";
import SupportCenterView from "./components/views/SupportCenterView.jsx";
import { ActionsContext } from "./context/ActionsContext.js";
import { loadJsonList, saveJsonList } from "./lib/storage";
import { fmtAuditTime, chatAvatar, chatAvatarInk, chatInitials, relTime, usdCurrency } from "./lib/format";
import { cleanEmailBody, buildEmailReply } from "./lib/email";
import { emailMatchesUser } from "./lib/emailVisibility";
import { isChatterMsg, isWorkUpdateMsg, stripMsgMarker } from "./lib/messages";
import { isTaskDone, isTaskActive } from "./lib/taskStatus";
import { catColor, catByIndex, CATEGORICAL, STATUS, statusTint, catTintByIndex } from "./lib/palette";
import {
  navItems, APPS, appPageKeys, DEFAULT_DASH_CARDS, DEFAULT_DASH_PANELS,
  MEMBER_ROLE_OPTIONS, MEMBER_PAGE_TOGGLES, CAPABILITY_OPTIONS, AUDIT_CAT_MAP, AUDIT_CATS, DEV_ROLE_OPTIONS,
  NOTIF_TYPE_CAT, NOTIF_CATS, removedKpiLabels,
  projectKanbanStages, fallbackUser, partnerPersonas, MANAGER_NAMES,
  initialQuickProjectForm, initialQuickTaskForm, connectedSystems, STORAGE_KEYS
} from "./lib/constants";
import { formatOdooErrorBanner, odooWarningSections } from "./lib/odooErrors";
import { setRoleRegistry, getRoleRegistry, canAccessPage, canPerform, isOwnerRole, restrictedButtonProps, mayActOnTask, DEFAULT_RANK, permissionTooltip } from "./lib/permissions";
import { companyBrand, isExactAdministrator } from "../shared/company-role-model.mjs";
import { CRM_LABELS, CRM_PAGE_KEY } from "../shared/crm-vocabulary.mjs";
import { passwordRuleError, PASSWORD_RULE_HINT } from "../shared/password-rule.mjs";
import CrmHubView from "./components/views/CrmHubView.jsx";
import { allowedCompanyIdsForUser, clientContactsForCompany, scopeOdooDataToCompany } from "./lib/companyScope.js";

// @mention highlighting in message bodies — returns JSX, so it's a component (not a util) and stays here; other chatter helpers live in lib/format.js.
function renderMentions(body, names) {
  if (!body) return null;
  const sorted = [...(names || [])].filter(Boolean).sort((a, b) => b.length - a.length);
  if (!sorted.length) return body;
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp("@(" + sorted.map(esc).join("|") + ")", "g");
  const out = []; let last = 0, m;
  while ((m = re.exec(body))) {
    if (m.index > last) out.push(body.slice(last, m.index));
    out.push(<span className="chatter-mention" key={`${m.index}-${m[1]}`}>@{m[1]}</span>);
    last = m.index + m[0].length;
  }
  if (last < body.length) out.push(body.slice(last));
  return out;
}

// getSuggestedPrompts moved into AiView (Phase 3 view #3) — it was used only by the ai chat view.

// Derive a dashboard roleKey from an employee's Odoo department + job title, so every real employee
// resolves to the right role/access when you switch into their view (instead of the generic
// "odoo_user" default). Mirrors the firm's positions; returns null when there's no usable position.
function roleFromPosition(department, jobTitle) {
  const t = String(jobTitle || "").toLowerCase();
  const d = String(department || "").toLowerCase();
  if (!d || d.includes("administration")) return null; // Odoo Administrator / no position → fall back
  // C-level (by title)
  if (/managing partner|managing director/.test(t)) return { roleKey: "ceo", role: jobTitle };
  if (/head of partnerships|partnerships & operations|head of operations/.test(t)) return { roleKey: "coo", role: jobTitle };
  if (/financial advisor|technical director|chief financial officer|\bcfo\b/.test(t)) return { roleKey: "cfo", role: jobTitle };
  if (/head of brand|brand excellence/.test(t)) return { roleKey: "hr_head", role: jobTitle };
  // Team leads / managers / supervisors / department heads
  if (/manager|supervisor|team leader|head of/.test(t)) return { roleKey: "manager", role: jobTitle };
  // Business / operations functions (partnerships, business support, people)
  if (/strategic partnerships|human capital|business support/.test(d)) return { roleKey: "operations", role: jobTitle || "Operations" };
  // Everyone else with a position (Finance, Tax & Audit teams, Technical Team) = delivery staff
  return { roleKey: "employee", role: jobTitle || "Team Member" };
}

// "YYYY-MM" → the following month (used to pre-fill a renewal term right after an engagement ends).
function ymNext(ym) { const [y, m] = String(ym).split("-").map(Number); const d = new Date(Date.UTC(y, m, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; }


const demoEmails = [
  {
    id: "email-001",
    category: "Missing Documents",
    sender: "Orion Finance Team",
    email: "mariam@orionfoods.example",
    clientName: "Orion Foods Group",
    subject: "Bank confirmations still pending",
    receivedTime: "Today, 9:18 AM",
    linkedProject: "Audit au-2026-001",
    status: "Needs reply",
    body: "We can provide the bank confirmations tomorrow morning. Please confirm whether signed PDFs are acceptable for the audit file."
  },
  {
    id: "email-002",
    category: "Contracts",
    sender: "Tarek Fahmy",
    email: "tarek@heliomed.example",
    clientName: "HelioMed Clinics",
    subject: "Advisory contract approval timeline",
    receivedTime: "Today, 10:42 AM",
    linkedProject: "Contract co-9002",
    status: "Review",
    body: "Our legal team reviewed the controls advisory contract and asked for confirmation on the implementation milestones before signature."
  },
  {
    id: "email-003",
    category: "Follow-ups",
    sender: "Nadine Selim",
    email: "nadine@blueharbor.example",
    clientName: "Blue Harbor Capital",
    subject: "Follow-up on AML policy request",
    receivedTime: "Yesterday, 4:05 PM",
    linkedProject: "Audit au-2026-004",
    status: "Open",
    body: "Following up on the AML policy evidence request. We can send the revised policy and board approval note by end of week."
  },
  {
    id: "email-004",
    category: "Meetings",
    sender: "Youssef Amin",
    email: "youssef@northstar.example",
    clientName: "Northstar Retail",
    subject: "Kickoff meeting for IFRS conversion",
    receivedTime: "Apr 28, 2:30 PM",
    linkedProject: "Contract co-9005",
    status: "Scheduled",
    body: "Can we schedule the IFRS conversion kickoff for Monday at 11:00 AM? Finance and operations leads will attend."
  }
];

function loadEmailItems() {
  const stored = loadJsonList(STORAGE_KEYS.emailCenter, null);
  if (stored) return stored;
  saveJsonList(STORAGE_KEYS.emailCenter, demoEmails);
  return demoEmails;
}

function clientIdsForUser(user) {
  if (!user || user.roleKey === "admin") return null;
  // Scoping is by explicitly-assigned clients. (The auditor/manager lead/owner derivations were
  // driven by the removed audits/contracts mock and are gone with it.)
  return new Set(user.assignedClientIds || []);
}

// Enterprise roles registry — module-level mirror of the server roles.json, set by the App when roles load.
// canAccessPage / canPerform consult it first so configured privileges gate the whole app live.

function App({ authAccount = null, onLogout = () => {}, justSignedIn = false }) {
  const [currentUserId, setCurrentUserId] = useState(() => window.localStorage.getItem(STORAGE_KEYS.currentDemoUser) || "");
  // ── LOCAL-DEV-ONLY persona switcher ─────────────────────────────────────────────────────────
  // It exists because once you sign in, authAccount pins your role to your Odoo job title, bypassing
  // the currentUserId demo path; an admin therefore can't reach the CFO / COO / HR-head / Odoo-admin /
  // Employee dashboard variants to verify them. This forces the role for eyeballing those surfaces.
  //
  // TWO independent conditions, because either one alone has already failed here:
  //   * import.meta.env.DEV — NOT trustworthy in this project. `.env` sets NODE_ENV=development and
  //     Vite honours that during `vite build`, so the BUILT bundle evaluates DEV === true (it even
  //     ships the jsxDEV runtime). The previous comment claimed this "compiles out of production
  //     bundles"; it did not, and the switcher was live for testers on the server.
  //   * hostname — this affordance belongs on a developer's own machine and nowhere else. A deployed
  //     host cannot satisfy it however the bundle was built, so it holds even while NODE_ENV is wrong.
  // NOTE: reached via a LAN IP (vite --host) the switcher stays hidden. That is the safe default;
  // use localhost when you need it. And note this is a UI gate only — the SERVER never trusts a
  // previewed role (see the notifications handler), so hiding it is not what makes it safe.
  const IS_LOCALHOST = typeof window !== "undefined"
    && /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(window.location.hostname);
  const DEV_PERSONA = import.meta.env.DEV && IS_LOCALHOST;
  const [devRoleOverride, setDevRoleOverride] = useState(() =>
    DEV_PERSONA ? (window.localStorage.getItem(STORAGE_KEYS.devRoleOverride) || "") : ""
  );
  const applyDevRole = (rk) => {
    setDevRoleOverride(rk);
    try {
      if (rk) window.localStorage.setItem(STORAGE_KEYS.devRoleOverride, rk);
      else window.localStorage.removeItem(STORAGE_KEYS.devRoleOverride);
    } catch { /* ignore storage failures */ }
  };
  const [data, setData] = useState({ kpis: null, tickets: null });
  const [loading, setLoading] = useState(true);
  // SCAFFOLDING — INTENTIONALLY RETAINED. Write-only today: setLastUpdated fires from the Odoo
  // refresh, but nothing reads `lastUpdated`. Kept because the writers are wired to real data, so
  // this is an unfinished "last synced at…" feature, not debris. Do NOT delete as dead state.
  // (Phase 3 dead-state audit; see docs/phase3-lifetime-reclassification.md.)
  const [lastUpdated, setLastUpdated] = useState({ dashboard: null, tickets: null, ai: null });
  const [activePage, setActivePage] = useState("dashboard");
  const [appMenuOpen, setAppMenuOpen] = useState(false); // app-switcher grid popover
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { return window.localStorage.getItem("kz-sidebar-collapsed") === "1"; } catch { return false; }
  });
  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try { window.localStorage.setItem("kz-sidebar-collapsed", next ? "1" : "0"); } catch { /* ignore */ }
      return next;
    });
  };
  const [globalSearch, setGlobalSearch] = useState("");
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  // chatInput / chatBusy are App-owned and passed to AiView as props. They are read only by the ai
  // view, but usage locality is not lifetime locality: App never unmounts and AiView is mounted as
  // {activePage === "ai" && ...}, so owning them there reset a half-typed question on every revisit.
  // See docs/phase3-architecture.md §4 and docs/phase3-ai-revisit-fix-evidence.md.
  const [chatInput, setChatInput] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [liveMessage, setLiveMessage] = useState("");
  const [relativeSyncMinutes, setRelativeSyncMinutes] = useState(0);
  const [systemsRetrying, setSystemsRetrying] = useState(false);
  const [emailItems, setEmailItems] = useState(() => loadEmailItems());
  const [emailFilter, setEmailFilter] = useState("All");
  const [replyEmail, setReplyEmail] = useState(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [reminderEmail, setReminderEmail] = useState(null);
  const [reminderDateTime, setReminderDateTime] = useState("");
  const [emailReminders, setEmailReminders] = useState(() => loadJsonList(STORAGE_KEYS.emailReminders));
  const [emailDrafts, setEmailDrafts] = useState(() => loadJsonList(STORAGE_KEYS.emailDrafts));
  const [emailMode, setEmailMode] = useState("demo");
  const [outlookStatus, setOutlookStatus] = useState({ connected: false, configured: false, user: null });
  const [odooStatus, setOdooStatus] = useState({ connected: false, configured: false, checking: true });
  // portalUpdates moved into PortalView (Phase 3 view #6) WITH its loader — the rare atom that is both
  // usage-local AND lifetime-local: App's loader already force-cleared it on every nav away, so the
  // view's unmount reproduces that exactly. portalNote STAYS here: it is an inline editor with no
  // overlay, so a client's typed update would be destroyed on revisit (§4 corrected).
  const [portalNote, setPortalNote] = useState(null); // inline "send an update" editor in the portal data-collection list: { taskId, text, busy }
  // F2: deleting a document is destructive and irreversible, so it is confirmed rather than one-click.
  const [confirmDeleteDoc, setConfirmDeleteDoc] = useState(null); // { taskId, id, name }
  // Light/dark theme — the no-flash script in index.html sets the initial data-theme; this toggles + persists it.
  const [theme, setTheme] = useState(() => (typeof document !== "undefined" && document.documentElement.getAttribute("data-theme")) || "dark");
  const toggleTheme = () => {
    setTheme((prev) => {
      const next = prev === "light" ? "dark" : "light";
      try { document.documentElement.setAttribute("data-theme", next); window.localStorage.setItem("kz-theme", next); } catch (e) { /* ignore */ }
      return next;
    });
  };
  // Client Contacts directory (mirrors Odoo Contacts + surfaces CRM leads)
  // Client Contacts — ALL App-owned, delivered to ContactsView as props. contactsLoading seeds TRUE
  // so the first paint shows "Loading…" instead of a false "No contacts yet" empty-state flash.
  //
  // The DIRECTORY DATA was lifted back here in 0faf2ec after the Auditor BLOCKed v1 for reloading on
  // every revisit. The UI STATE below is the same lesson, one level up: `0faf2ec`'s comment claimed
  // "the view owns only its UI state", treating that as obviously safe. It was not — usage locality
  // is not lifetime locality (Phase 3 §4 corrected), and all three are user-visible on a revisit:
  //   * contactSearch    — the typed query empties and the directory un-filters.
  //   * selectedCompanyKey — resets to null, which falls through the `|| gFiltered[0]` fallback in the
  //     view, so it does NOT show an empty state: it silently selects the alphabetically-FIRST
  //     company and shows that company's contacts as if you had picked them. A wrong record, not a
  //     missing one — the worst shape of this bug.
  //   * addContact       — an open add/edit modal and everything typed into it are destroyed.
  const [clientContacts, setClientContacts] = useState([]);
  const [contactsLoading, setContactsLoading] = useState(true);
  const [contactsError, setContactsError] = useState("");
  const [contactSearch, setContactSearch] = useState("");
  // New CRM (round 1a): ONE App-owned atom for everything the CRM page shows or has typed into it, so
  // leaving the page and coming back loses nothing (usage locality is not lifetime locality). Rounds 2-3 add
  // one slice per new tab (Engagements, Handover, Workload); each keeps its latest-request token in here too.
  // Rounds 5-6 add Today (today), Renewals (renew) and Reports (reports), the same way.
  const [crmHub, setCrmHub] = useState({ tab: null, loadedFor: null, clients: [], loading: false, error: "", showArchived: false, draft: null, handlers: [], editing: null, notice: "", pipe: {}, eng: {}, handover: {}, workload: {}, today: {}, renew: {}, reports: {}, createdForLead: null });
  // New CRM round 1b: Settings -> CRM (the rate and the templates' CRM fields). App-owned, like crmHub.
  const [crmSettingsUi, setCrmSettingsUi] = useState({ loaded: false });
  const [selectedCompanyKey, setSelectedCompanyKey] = useState(null);
  const [addContact, setAddContact] = useState(null); // add-contact modal: { name, email, phone, jobPosition, companyName, companyId, busy, error }
  const [notifications, setNotifications] = useState([]);
  // SCAFFOLDING — INTENTIONALLY RETAINED. Write-only today: setNotifUnread fires from the
  // notifications fetch, but nothing reads `notifUnread` — the bell badge computes its own count via
  // visibleNotifs.filter(n => !n.read).length instead. Kept: the writers carry real data, so this is
  // an unfinished/superseded counter, not debris. Do NOT delete as dead state.
  const [notifUnread, setNotifUnread] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);
  const [inviteModal, setInviteModal] = useState(null); // { clientName, service, email, busy, draft, tempPassword, status }
  const [teamAssignDraft, setTeamAssignDraft] = useState({}); // { [taskId]: employeeUserId|"" }
  const [teamAssignBusy, setTeamAssignBusy] = useState(false);
  // T8: named, reusable assignment templates
  const [namedTemplates, setNamedTemplates] = useState([]);
  const [tplModal, setTplModal] = useState(null); // null | { mode:"list"|"save", name, busy }
  const loadNamedTemplates = async () => {
    try { const r = await fetch("/integrations/odoo/named-templates"); const d = await r.json(); setNamedTemplates(d.templates || []); } catch (e) { /* ignore */ }
  };
  // Service templates (built-in + custom), managed in Settings. `customServices` holds the full set with {archived, builtin, stageCount, taskCount}.
  const [customServices, setCustomServices] = useState([]);
  // Project-type pickers list only ACTIVE (non-archived) templates, sourced from the server — so archiving a service hides it everywhere.
  const [svcEditing, setSvcEditing] = useState(null); // name of the template being edited, or null when creating a new one
  const [svcForm, setSvcForm] = useState({ name: "", stages: [{ name: "", tasks: [{ name: "", requires: "message" }] }] });
  const [svcBusy, setSvcBusy] = useState(false);
  const [svcError, setSvcError] = useState("");
  const [emailCfg, setEmailCfg] = useState(null);
  const [emailPass, setEmailPass] = useState("");
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailMsg, setEmailMsg] = useState("");
  const [emailNotif, setEmailNotif] = useState(() => { try { const v = window.localStorage.getItem("kz-email-notif"); return v === null ? true : JSON.parse(v); } catch { return true; } });
  const toggleEmailNotif = () => setEmailNotif((v) => { const n = !v; try { window.localStorage.setItem("kz-email-notif", JSON.stringify(n)); } catch (e) { /* ignore */ } return n; });
  // Per-user notification preferences — a category is muted only when explicitly set false (default = on).
  const [notifPrefs, setNotifPrefs] = useState(() => { try { return JSON.parse(window.localStorage.getItem("kz-notif-prefs")) || {}; } catch { return {}; } });
  const toggleNotifPref = (cat) => setNotifPrefs((p) => { const n = { ...p, [cat]: p[cat] === false ? true : false }; try { window.localStorage.setItem("kz-notif-prefs", JSON.stringify(n)); } catch (e) { /* ignore */ } return n; });
  const notifPrefAllows = (n) => notifPrefs[NOTIF_TYPE_CAT[n.type]] !== false;
  const loadServices = async () => { try { const r = await fetch("/integrations/odoo/services"); const d = await r.json(); setCustomServices(d.services || []); } catch (e) { /* ignore */ } };
  const loadEmailConfig = async () => { try { const r = await fetch("/integrations/odoo/email-config"); const d = await r.json(); setEmailCfg(d.config || {}); } catch (e) { /* ignore */ } };
  function resetSvcForm() { setSvcForm({ name: "", stages: [{ name: "", tasks: [{ name: "", requires: "message" }] }] }); }
  function startEditService(s) {
    const stages = Object.entries(s.stages || {}).map(([name, tasks]) => ({ name, tasks: (Array.isArray(tasks) ? tasks : []).map((t) => ({ name: t.name, requires: ["document", "either"].includes(t.requires) ? t.requires : "message" })) }));
    setSvcForm({ name: s.name, stages: stages.length ? stages : [{ name: "", tasks: [{ name: "", requires: "message" }] }] });
    setSvcEditing(s.name); setSvcError("");
    try { requestAnimationFrame(() => document.querySelector(".svc-builder")?.scrollIntoView({ behavior: "smooth", block: "center" })); } catch (e) { /* ignore */ }
  }
  function cancelEditService() { setSvcEditing(null); setSvcError(""); resetSvcForm(); }
  async function saveService() {
    const name = svcForm.name.trim();
    if (!name) { setSvcError("Service name is required."); return; }
    const stages = {};
    svcForm.stages.forEach((st) => {
      const sName = st.name.trim();
      const tasks = st.tasks.map((t) => ({ name: t.name.trim(), requires: t.requires })).filter((t) => t.name);
      if (sName && tasks.length) stages[sName] = tasks;
    });
    if (!Object.keys(stages).length) { setSvcError("Add at least one stage with a named task."); return; }
    setSvcBusy(true); setSvcError("");
    try {
      const editing = svcEditing;
      const url = editing ? `/integrations/odoo/services/${encodeURIComponent(editing)}` : "/integrations/odoo/services";
      const r = await fetch(url, { method: editing ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, stages, actorName: currentUser.name }) });
      const d = await r.json();
      if (!r.ok) { setSvcError(d.error || "Failed to save service."); setSvcBusy(false); return; }
      await loadServices();
      setSvcEditing(null); resetSvcForm();
    } catch (e) { setSvcError("Network error."); }
    setSvcBusy(false);
  }
  async function archiveService(name, archived) {
    try {
      const r = await fetch(`/integrations/odoo/services/${encodeURIComponent(name)}/archive`, { method: "PATCH", headers: { "Content-Type": "application/json", "x-actor-name": currentUser.name }, body: JSON.stringify({ archived, actorName: currentUser.name }) });
      if (!r.ok) { const d = await r.json().catch(() => ({})); setSvcError(d.error || "The service could not be archived."); }
      else setSvcError("");
      await loadServices();
    } catch (e) { setSvcError("The service could not be archived."); }
  }
  async function deleteService(name) {
    if (!window.confirm(`Delete the "${name}" template permanently? This can't be undone — use Archive if you may need it later.`)) return;
    // Round 1b: the server can now REFUSE (409 TEMPLATE_IN_USE while a CRM opportunity links the template;
    // 503 while the CRM store is unavailable). The refusal is shown, and an edit in progress is kept, instead
    // of being swallowed with the edit discarded (verification finding, 22 Sep).
    try {
      const r = await fetch(`/integrations/odoo/services/${encodeURIComponent(name)}`, { method: "DELETE", headers: { "x-actor-name": currentUser.name } });
      if (!r.ok) { const d = await r.json().catch(() => ({})); setSvcError(d.error || "The service could not be deleted."); return; }
      setSvcError("");
      if (svcEditing === name) cancelEditService();
      await loadServices();
    } catch (e) { setSvcError("The service could not be deleted."); }
  }
  async function saveEmailCfg() {
    setEmailBusy(true); setEmailMsg("");
    try {
      const body = { ...emailCfg, actorName: currentUser.name }; if (emailPass) body.pass = emailPass;
      const r = await fetch("/integrations/odoo/email-config", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json(); setEmailCfg(d.config || emailCfg); setEmailPass(""); setEmailMsg("Saved.");
    } catch (e) { setEmailMsg("Failed to save."); }
    setEmailBusy(false);
  }
  // New CRM round 1b: Settings -> CRM. App-owned like every other Settings writer, and reached through
  // useActions() from SettingsView, so the Settings closure owns these calls: the guarded-set suite
  // (docs/settings-guarded-set.mjs) derives which routes Settings owns from exactly that closure.
  const crmSettingsForms = (services, prevForms = {}) => Object.fromEntries((services || []).map((s) => [s.id,
    prevForms[s.id]?.dirty ? prevForms[s.id] : { family: s.family || "", suggestedType: s.suggestedType || "", dirty: false }]));
  const crmRateForm = (x) => ({ rate: x ? x.rate : "", asOf: x ? x.asOf : new Date().toISOString().slice(0, 10), dirty: false });
  // Rounds 5-6: the renewal settings (fee floor, suggested uplift, default notice), firm-wide, in their own file on
  // the server. Loaded by loadCrmSettings but with their OWN error, busy flag and notice, so a refusal here never
  // blanks the rate and services blocks. A form being typed into is kept across a reload.
  const crmRenewalForm = (d) => {
    const v = (d && d.values) || {};
    const text = (n) => (n === null || n === undefined ? "" : String(n));
    return { feeFloorPercent: text(v.feeFloorPercent), suggestedUpliftPercent: text(v.suggestedUpliftPercent), defaultNoticeDays: text(v.defaultNoticeDays), dirty: false };
  };
  async function loadCrmRenewalSettings() {
    // Ticket 1897, as 1894: only the latest renewal load is applied, and never over a save that landed after it was
    // asked (renewalSavedAt): that answer may predate the save, and its older version would make the next Save a 409.
    const token = `${Date.now()}|${Math.random()}`;
    const askedAt = Date.now();
    setCrmSettingsUi((prev) => ({ ...prev, renewalToken: token }));
    const stale = (prev) => prev.renewalToken !== token || (prev.renewalSavedAt || 0) >= askedAt;
    try {
      const r = await fetch("/integrations/crm/renewal-settings");
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setCrmSettingsUi((prev) => (stale(prev) ? prev : { ...prev, renewalError: d.error || CRM_LABELS.loadFailed })); return; }
      setCrmSettingsUi((prev) => (stale(prev) ? prev : { ...prev, renewal: d, renewalError: "",
        renewalForm: prev.renewalForm && prev.renewalForm.dirty ? prev.renewalForm : crmRenewalForm(d) }));
    } catch {
      setCrmSettingsUi((prev) => (stale(prev) ? prev : { ...prev, renewalError: CRM_LABELS.loadFailed }));
    }
  }
  async function saveCrmRenewalSettings() {
    const ui = crmSettingsUi; if (ui.renewalBusy) return;
    const form = ui.renewalForm || {}; const version = ui.renewal?.version ?? 0;
    // "15" as typed -> 15; anything else goes to the server as typed, so its SETTING_INVALID is what the user reads.
    const typed = (value) => { const t = String(value ?? "").trim(); return /^\d+$/.test(t) ? Number(t) : t; };
    setCrmSettingsUi((prev) => ({ ...prev, renewalBusy: true, renewalError: "", renewalNotice: "" }));
    try {
      const body = { version, feeFloorPercent: typed(form.feeFloorPercent), suggestedUpliftPercent: typed(form.suggestedUpliftPercent), defaultNoticeDays: typed(form.defaultNoticeDays) };
      const r = await fetch("/integrations/crm/renewal-settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (r.ok) setCrmSettingsUi((prev) => ({ ...prev, renewalBusy: false, renewalNotice: CRM_LABELS.settingsRenewalSaved, renewal: d, renewalForm: crmRenewalForm(d), renewalSavedAt: Date.now() }));
      else {
        setCrmSettingsUi((prev) => ({ ...prev, renewalBusy: false, renewalError: d.error || CRM_LABELS.saveFailed }));
        // Someone saved first: take their version (the typed form is kept), so the next Save can go through.
        if (r.status === 409) loadCrmRenewalSettings();
      }
    } catch {
      setCrmSettingsUi((prev) => ({ ...prev, renewalBusy: false, renewalError: CRM_LABELS.saveFailed }));
    }
  }
  async function loadCrmSettings() {
    // Ticket 1894: each load carries its own token, as useCrmSlice does, and only the latest load's answer is applied.
    // An older answer that lands after a newer load's is dropped whole: it never replaces the rows, and never rebuilds
    // a form from what it read. A save that lands between them is covered by servicesSavedAt below.
    const token = `${Date.now()}|${Math.random()}`;
    setCrmSettingsUi((prev) => ({ ...prev, token, loading: true, error: "" }));
    // Its own request and its own error (see above); not awaited, so the two blocks load side by side.
    loadCrmRenewalSettings();
    const askedAt = Date.now();
    try {
      const [rateRes, servicesRes] = await Promise.all([fetch("/integrations/crm/exchange-rate"), fetch("/integrations/crm/services")]);
      const rate = await rateRes.json().catch(() => ({})); const services = await servicesRes.json().catch(() => ({}));
      if (!rateRes.ok || !servicesRes.ok) {
        setCrmSettingsUi((prev) => (prev.token !== token ? prev
          : { ...prev, loading: false, loaded: true, error: (!rateRes.ok ? rate.error : services.error) || CRM_LABELS.loadFailed }));
        return;
      }
      setCrmSettingsUi((prev) => {
        if (prev.token !== token) return prev;
        // Ticket 1894: a template saved after this load was asked keeps the row its save answered (what is stored
        // now); the list read here may predate that save and would show the old values, clean, as if stored.
        const savedAt = prev.servicesSavedAt || {};
        const list = (services.services || []).map((s) => ((savedAt[s.id] || 0) >= askedAt && (prev.services || []).find((p) => p.id === s.id)) || s);
        // Ticket 1897: the same for the rate. A rate saved after this load was asked keeps what its save answered.
        const rateSaved = (prev.rateSavedAt || 0) >= askedAt;
        return { ...prev, loading: false, loaded: true, error: "", rate: rateSaved ? prev.rate : rate,
          rateForm: rateSaved || (prev.rateForm && prev.rateForm.dirty) ? prev.rateForm : crmRateForm(rate.exchangeRate),
          services: list, forms: crmSettingsForms(list, prev.forms) };
      });
    } catch {
      setCrmSettingsUi((prev) => (prev.token !== token ? prev : { ...prev, loading: false, loaded: true, error: CRM_LABELS.loadFailed }));
    }
  }
  async function saveCrmRate(clear = false) {
    const ui = crmSettingsUi; if (ui.busy) return;
    const form = ui.rateForm || {}; const version = ui.rate?.version ?? 0;
    setCrmSettingsUi((prev) => ({ ...prev, busy: true, error: "", notice: "" }));
    try {
      const body = clear ? { version, rate: null } : { version, rate: String(form.rate || "").trim(), asOf: form.asOf };
      const r = await fetch("/integrations/crm/exchange-rate", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (r.ok) setCrmSettingsUi((prev) => ({ ...prev, busy: false, notice: CRM_LABELS.saved, rate: d, rateForm: crmRateForm(d.exchangeRate), rateSavedAt: Date.now() }));
      else setCrmSettingsUi((prev) => ({ ...prev, busy: false, error: d.error || CRM_LABELS.saveFailed }));
    } catch {
      setCrmSettingsUi((prev) => ({ ...prev, busy: false, error: CRM_LABELS.saveFailed }));
    }
  }
  async function saveCrmServiceFields(templateId) {
    const ui = crmSettingsUi; const form = (ui.forms || {})[templateId]; if (!form || ui.busy) return;
    // Ticket 1894: both fields, always. One the form does not hold goes as stored, never as "not set" (which clears it).
    const stored = (ui.services || []).find((s) => s.id === templateId) || {};
    const chosen = (key) => (Object.prototype.hasOwnProperty.call(form, key) ? form[key] : stored[key]) || null;
    setCrmSettingsUi((prev) => ({ ...prev, busy: true, error: "", notice: "" }));
    try {
      const r = await fetch(`/integrations/crm/services/${encodeURIComponent(templateId)}`, { method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ family: chosen("family"), suggestedType: chosen("suggestedType") }) });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        const next = d.service;
        setCrmSettingsUi((prev) => ({ ...prev, busy: false, notice: CRM_LABELS.saved,
          services: (prev.services || []).map((s) => (s.id === next.id ? next : s)),
          servicesSavedAt: { ...(prev.servicesSavedAt || {}), [next.id]: Date.now() },
          forms: { ...(prev.forms || {}), [next.id]: { family: next.family || "", suggestedType: next.suggestedType || "", dirty: false } } }));
      } else setCrmSettingsUi((prev) => ({ ...prev, busy: false, error: d.error || CRM_LABELS.saveFailed }));
    } catch {
      setCrmSettingsUi((prev) => ({ ...prev, busy: false, error: CRM_LABELS.saveFailed }));
    }
  }
  // T5: invite / signup / sign-in + member accounts
  const [authView, setAuthView] = useState(null); // null | "signup" | "signin"
  const [inviteToken, setInviteToken] = useState("");
  const [inviteData, setInviteData] = useState(null); // { name, email, role } | { error }
  const [authPw, setAuthPw] = useState("");
  const [authPw2, setAuthPw2] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [signinEmail, setSigninEmail] = useState("");
  const [signinPw, setSigninPw] = useState("");
  const [signinError, setSigninError] = useState("");
  const [signinUser, setSigninUser] = useState(null);
  const [accounts, setAccounts] = useState([]);
  // memberModal STAYS App-owned and is delivered to OrgView as a prop (Phase 3 view #5). Measured:
  // at baseline this modal survives a navigate-away-and-back (App never unmounts), so moving it into
  // the view would close it on revisit — a UX regression. Same reason submitMemberInvite and the
  // Escape branch stay here. See docs/phase3-org-evidence.md §5.
  const [memberModal, setMemberModal] = useState(null); // { mode, id?, name, email, role, roleKey, allowedPages, busy, result }
  const loadAccounts = async () => { try { const r = await fetch("/integrations/odoo/accounts"); const d = await r.json(); setAccounts(d.accounts || []); } catch (e) { /* ignore */ } };
  // T1.3: client companies for the provisioning picker (Odoo res.partner, is_company). Loaded lazily the
  // first time a member modal targets a client-role account. The endpoint is gated to manageMembers, so
  // this is not a client-roster oracle for ordinary staff.
  const [clientCompanies, setClientCompanies] = useState({ list: [], loaded: false, busy: false, error: "" });
  const loadClientCompanies = async () => {
    setClientCompanies((s) => ({ ...s, busy: true, error: "" }));
    try {
      const r = await fetch("/integrations/odoo/client-companies");
      const d = await r.json();
      if (!r.ok) { setClientCompanies({ list: [], loaded: false, busy: false, error: d.error || "Couldn't load client companies." }); return; }
      // R-8d R-2: carry the truncation facts through, not just the rows. The picker cannot tell an
      // operator that a company is missing rather than absent unless it knows the page was a page.
      setClientCompanies({ list: Array.isArray(d.companies) ? d.companies : [], loaded: true, busy: false,
        error: d.error || "", total: Number(d.total) || 0, shown: Number(d.shown) || 0, truncated: Boolean(d.truncated) });
    } catch (e) { setClientCompanies({ list: [], loaded: false, busy: false, error: "Couldn't load client companies." }); }
  };
  // Task 5: remove a dashboard account (Org & Teams). Server guards self-delete + last-admin.
  const deleteAccount = async (a) => {
    if (!window.confirm(`Remove ${a.name} (${a.email}) from the dashboard? They lose access. This does not change Odoo.`)) return;
    try {
      const r = await fetch(`/integrations/odoo/accounts/${a.id}`, { method: "DELETE", headers: { "x-actor-name": currentUser.name }, credentials: "include" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setLiveMessage(d.error || "Could not remove account."); window.setTimeout(() => setLiveMessage(""), 3000); return; }
      setLiveMessage(`Removed ${a.name}.`); window.setTimeout(() => setLiveMessage(""), 2400);
      await loadAccounts();
    } catch (e) { setLiveMessage("Network error removing account."); window.setTimeout(() => setLiveMessage(""), 2400); }
  };
  // Role split: the Administrator can switch an account back on (or off). Nothing is deleted either way.
  const setAccountStatus = async (a, status) => {
    if (status === "disabled" && !window.confirm(`Disable ${a.name} (${a.email})? They are signed out and cannot sign in until enabled again. Nothing is deleted.`)) return;
    try {
      const r = await fetch(`/integrations/odoo/accounts/${a.id}/status`, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify({ status }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setLiveMessage(d.error || "Could not change the account status."); window.setTimeout(() => setLiveMessage(""), 3000); return; }
      setLiveMessage(`${status === "disabled" ? "Disabled" : "Enabled"} ${a.name}.`); window.setTimeout(() => setLiveMessage(""), 2400);
      await loadAccounts();
    } catch (e) { setLiveMessage("Network error changing the account status."); window.setTimeout(() => setLiveMessage(""), 2400); }
  };
  // loadClientContacts loads the App-owned directory data; it stays in App (with the data) and is
  // exposed via ActionsContext so the view's deleteContact and its Refresh/Retry buttons can trigger
  // a reload.
  const loadClientContacts = async () => {
    setContactsLoading(true); setContactsError("");
    try {
      const r = await fetch("/integrations/odoo/client-contacts", { credentials: "include" });
      const d = await r.json().catch(() => ({}));
      if (r.ok) setClientContacts(Array.isArray(d.contacts) ? d.contacts : []);
      else setContactsError(d.error || "Could not load contacts.");
    } catch (e) { setContactsError("Could not reach the server."); }
    setContactsLoading(false);
  };

  // submitAddContact stays App-side with the state it closes over (addContact, and it writes
  // selectedCompanyKey on success to jump to the new contact's company). ContactsView reaches it via
  // the stable ActionsContext. deleteContact stays in the view: it touches no App-owned UI state.
  const submitAddContact = async () => {
    const m = addContact; if (!m) return;
    if (!String(m.name || "").trim()) { setAddContact((x) => ({ ...x, error: "A name is required." })); return; }
    setAddContact((x) => ({ ...x, busy: true, error: "" }));
    try {
      if (m.mode === "edit") {
        // Task 4: edit an existing client contact (res.partner) via PUT.
        const r = await fetch(`/integrations/odoo/client-contacts/${m.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify({ name: m.name.trim(), email: m.email, phone: m.phone, jobPosition: m.jobPosition }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) { setAddContact((x) => ({ ...x, busy: false, error: d.error || "Could not save contact." })); return; }
        setAddContact(null); await loadClientContacts(); return;
      }
      const body = { name: m.name.trim(), email: m.email, phone: m.phone, jobPosition: m.jobPosition };
      if (m.companyId) body.companyId = m.companyId; else if (String(m.companyName || "").trim()) body.companyName = m.companyName.trim();
      const r = await fetch("/integrations/odoo/client-contacts", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setAddContact((x) => ({ ...x, busy: false, error: d.error || "Could not add contact." })); return; }
      const co = String(m.companyName || "").trim();
      setAddContact(null);
      await loadClientContacts();
      if (co) setSelectedCompanyKey(co.toLowerCase());
    } catch (e) { setAddContact((x) => ({ ...x, busy: false, error: "Network error." })); }
  };

  // Enterprise roles & positions registry (configurable privileges)
  const [roleList, setRoleList] = useState([]);
  const [roleModal, setRoleModal] = useState(null); // { mode:"add"|"edit", key?, label, rank, allowedPages, actions, reviewer, canAssign, busy, error }
  function applyRoles(list) { setRoleRegistry(list); setRoleList(list); }
  const loadRoles = async () => { try { const r = await fetch("/integrations/odoo/roles"); const d = await r.json(); if (Array.isArray(d.roles)) applyRoles(d.roles); } catch (e) { /* ignore */ } };
  async function saveRoleModal() {
    const m = roleModal; if (!m) return;
    if (!String(m.label || "").trim()) { setRoleModal((x) => ({ ...x, error: "A position name is required." })); return; }
    setRoleModal((x) => ({ ...x, busy: true, error: "" }));
    const payload = { label: m.label, rank: m.rank, allowedPages: m.allowedPages || [], actions: m.actions || [], reviewer: !!m.reviewer, canAssign: !!m.canAssign, actorName: currentUser.name };
    try {
      const url = m.mode === "edit" ? `/integrations/odoo/roles/${m.key}` : "/integrations/odoo/roles";
      const r = await fetch(url, { method: m.mode === "edit" ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const d = await r.json();
      if (!r.ok) { setRoleModal((x) => ({ ...x, busy: false, error: d.error || "Could not save." })); return; }
      await loadRoles(); setRoleModal(null);
    } catch (e) { setRoleModal((x) => ({ ...x, busy: false, error: "Network error." })); }
  }
  async function deleteRole(key) {
    try { await fetch(`/integrations/odoo/roles/${key}`, { method: "DELETE", headers: { "x-actor-name": currentUser.name } }); await loadRoles(); } catch (e) { /* ignore */ }
    setRoleModal(null);
  }
  // Activity / audit log — chronological accountability trail (leadership view in Settings).
  const [auditEvents, setAuditEvents] = useState([]);
  // AUD-R6-F-7. The server has reported how many of the caller's own entries it withheld since the
  // containment filter shipped, and nothing read the field — so the Activity Log said "No activity
  // recorded yet" whether the feed was genuinely empty or entirely blanked, which is the state the count
  // exists to end. Visibility is a property of the surface the affected person looks at, not of the
  // transport: a count emitted by an API that no consumer renders satisfies the letter of a disclosure
  // requirement and none of its purpose.
  const [auditWithheld, setAuditWithheld] = useState(null);
  const [auditCat, setAuditCat] = useState("all");
  const [auditSearch, setAuditSearch] = useState("");
  const loadAuditLog = async () => {
    try {
      const r = await fetch("/integrations/odoo/audit-log?limit=300");
      const d = await r.json();
      setAuditEvents(Array.isArray(d.events) ? d.events : []);
      setAuditWithheld(Number.isFinite(Number(d?.withheld))
        ? { total: Number(d.withheld), because: d.withheldBecause || null, rosterAvailable: d.rosterAvailable !== false }
        : null);
    } catch (e) { /* ignore */ }
  };
  // Task-completion approvals — tasks a non-approver finished, awaiting a higher-up's sign-off.
  const [pendingApprovals, setPendingApprovals] = useState([]);
  const loadApprovals = async () => { try { const r = await fetch("/integrations/odoo/task-approvals"); const d = await r.json(); setPendingApprovals(Array.isArray(d.approvals) ? d.approvals : []); } catch (e) { /* ignore */ } };
  const isPendingApproval = (taskId) => pendingApprovals.some((a) => a.taskId === taskId);
  async function approveTaskCompletion(taskId) {
    try {
      const res = await fetch(`/integrations/odoo/tasks/${taskId}/approve-completion`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actorId: currentUser.odooId, approverName: currentUser.name }) });
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || "Could not approve."); }
      setOdooData((d) => ({ ...d, tasks: d.tasks.map((t) => (t.id === taskId ? { ...t, state: "1_done" } : t)) }));
      setLiveMessage("Completion approved.");
      window.setTimeout(() => setLiveMessage(""), 2400);
      await loadApprovals(); setSelectedTask(null); loadOdooData();
    } catch (err) { setLiveMessage(err.message); window.setTimeout(() => setLiveMessage(""), 2600); }
  }
  async function rejectTaskCompletion(taskId, reason) {
    try {
      const res = await fetch(`/integrations/odoo/tasks/${taskId}/reject-completion`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actorId: currentUser.odooId, approverName: currentUser.name, reason: reason || "" }) });
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || "Could not send back."); }
      setLiveMessage("Task sent back to the assignee.");
      window.setTimeout(() => setLiveMessage(""), 2600);
      await loadApprovals(); setSelectedTask(null);
    } catch (err) { setLiveMessage(err.message); window.setTimeout(() => setLiveMessage(""), 2600); }
  }
  // Bulk-complete: run the selected tasks through complete (approvers) or submit-completion (others).
  // The server enforces the evidence gate (409), so tasks lacking a message/document are tallied, not silently dropped.
  //
  // The endpoint is chosen PER TASK, via the same predicate the single-task path uses. It used to be one
  // decision for the whole batch from the bare `canApproveCompletion` capability, which knows nothing
  // about assignees: a capability holder bulk-completing tasks they are assigned to on projects they do
  // not own POSTed /complete, was refused by separation of duties, and the refusals were tallied as
  // "failed" with no re-route and nothing said about why. Same dead end as the single-task path had, one
  // function over.
  async function runBulkComplete(taskIds) {
    if (!taskIds.length) return;
    setBulkBusy(true);
    let done = 0, submitted = 0, noEvidence = 0, failed = 0, pending = 0;
    for (const id of taskIds) {
      // Ticket 1265: a task already submitted for completion and awaiting approval is never posted again from here,
      // whatever the caller passed (ProjectsView also filters these out; this no longer depends on it).
      if (isPendingApproval(id)) { pending++; continue; }
      const mayComplete = canApproveTaskId(id);
      const endpoint = mayComplete ? "complete" : "submit-completion";
      try {
        const res = await fetch(`/integrations/odoo/tasks/${id}/${endpoint}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actorId: currentUser.odooId, actorIsManager: canAdminEditTasks || canAssignEmployees, submittedBy: currentUser.name }) });
        if (res.status === 409) noEvidence++;
        else if (res.ok) { if (mayComplete) done++; else submitted++; }
        else failed++;
      } catch (e) { failed++; }
    }
    setBulkBusy(false); setBulkSel(new Set());
    const parts = [];
    if (done) parts.push(`${done} completed`);
    if (submitted) parts.push(`${submitted} submitted for approval`);
    if (noEvidence) parts.push(`${noEvidence} skipped (need a message or document)`);
    if (pending) parts.push(`${pending} skipped (awaiting approval)`);
    if (failed) parts.push(`${failed} failed`);
    setLiveMessage(parts.join(" · ") || "Nothing to do.");
    window.setTimeout(() => setLiveMessage(""), 4000);
    await loadApprovals(); loadOdooData();
  }
  async function approveAllPending() {
    const ids = pendingApprovals.filter((a) => canApproveTaskId(a.taskId)).map((a) => a.taskId);
    if (!ids.length) return;
    setBulkBusy(true);
    let done = 0;
    for (const id of ids) {
      try { const r = await fetch(`/integrations/odoo/tasks/${id}/approve-completion`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actorId: currentUser.odooId, approverName: currentUser.name }) }); if (r.ok) done++; } catch (e) { /* ignore */ }
    }
    setBulkBusy(false);
    setLiveMessage(`Approved ${done} task${done === 1 ? "" : "s"}.`);
    window.setTimeout(() => setLiveMessage(""), 3000);
    await loadApprovals(); loadOdooData();
  }
  // Automation recipes (Settings → Automations) — alert/reminder rules toggled on/off.
  const [automations, setAutomations] = useState([]);
  const [automationBusy, setAutomationBusy] = useState(false);
  const loadAutomations = async () => { try { const r = await fetch("/integrations/odoo/automations"); const d = await r.json(); if (Array.isArray(d.automations)) setAutomations(d.automations); } catch (e) { /* ignore */ } };
  async function putAutomation(id, body) {
    try { const r = await fetch(`/integrations/odoo/automations/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, actorName: currentUser.name }) }); const d = await r.json(); if (d.automation) setAutomations((list) => list.map((a) => (a.id === id ? d.automation : a))); } catch (e) { /* ignore */ }
  }
  function toggleAutomation(id, enabled) { setAutomations((list) => list.map((a) => (a.id === id ? { ...a, enabled } : a))); putAutomation(id, { enabled }); }
  function updateAutomationLocal(id, config) { setAutomations((list) => list.map((a) => (a.id === id ? { ...a, config: { ...a.config, ...config } } : a))); }
  function commitAutomation(id) { const a = automations.find((x) => x.id === id); if (a) putAutomation(id, { enabled: a.enabled, config: a.config }); }
  async function runAutomationsNow() {
    setAutomationBusy(true);
    try { const r = await fetch("/integrations/odoo/automations/run", { method: "POST", headers: { "x-actor-name": currentUser.name } }); const d = await r.json(); if (Array.isArray(d.automations)) setAutomations(d.automations); setLiveMessage("Automations ran — check the notifications bell."); window.setTimeout(() => setLiveMessage(""), 3000); } catch (e) { /* ignore */ }
    setAutomationBusy(false);
  }
  // Monthly engagements (term + milestone "closings") — drive the Closing Tracker page.
  const [engagements, setEngagements] = useState([]);
  const [closingDrill, setClosingDrill] = useState(null); // { engId, ym } selected matrix cell
  const [engSetupModal, setEngSetupModal] = useState(null); // pending-engagement setup editor { id, clientName, service, type, cadence, ongoing, durationMonths, busy, error }
  const [engDelete, setEngDelete] = useState(null); // delete-engagement confirm { id, clientName, service, busy, error }
  const loadEngagements = async () => { try { const r = await fetch("/integrations/odoo/engagements"); const d = await r.json(); if (Array.isArray(d.engagements)) setEngagements(d.engagements); } catch (e) { /* ignore */ } };
  async function closeMonth(milestoneId) {
    try { const r = await fetch(`/integrations/odoo/milestones/${milestoneId}/close`, { method: "POST", headers: { "x-actor-name": currentUser.name } }); const d = await r.json(); if (!r.ok) throw new Error(d.error || "Failed"); setLiveMessage("Month closed."); await loadOdooData(); }
    catch (e) { setLiveMessage(e.message); }
    window.setTimeout(() => setLiveMessage(""), 2800);
  }
  async function reopenMonth(milestoneId) {
    try { const r = await fetch(`/integrations/odoo/milestones/${milestoneId}/reopen`, { method: "POST", headers: { "x-actor-name": currentUser.name } }); if (!r.ok) { const d = await r.json(); throw new Error(d.error || "Failed"); } setLiveMessage("Month reopened."); await loadOdooData(); }
    catch (e) { setLiveMessage(e.message); }
    window.setTimeout(() => setLiveMessage(""), 2500);
  }
  async function saveEngSetup() {
    const m = engSetupModal; if (!m) return;
    setEngSetupModal((x) => ({ ...x, busy: true, error: "" }));
    try {
      const r = await fetch(`/integrations/odoo/engagements/${m.id}`, { method: "PUT", headers: { "Content-Type": "application/json", "x-actor-name": currentUser.name }, body: JSON.stringify({ type: m.type, cadence: m.cadence, ongoing: !!m.ongoing, durationMonths: Number(m.durationMonths) || 12, managerId: m.managerId ? Number(m.managerId) : undefined, durationConfirmed: true }) });
      if (!r.ok) { const d = await r.json(); setEngSetupModal((x) => ({ ...x, busy: false, error: d.error || "Failed." })); return; }
      setEngSetupModal(null); setLiveMessage(m.active ? "Engagement updated — upcoming closings regenerated." : "Engagement setup saved."); await loadEngagements(); if (m.active) await loadOdooData();
    } catch (e) { setEngSetupModal((x) => ({ ...x, busy: false, error: "Network error." })); }
    window.setTimeout(() => setLiveMessage(""), 2500);
  }
  // Remove a mis-created engagement. Server keeps the Odoo project; this only drops it from the tracker.
  async function deleteEngagement() {
    const m = engDelete; if (!m) return;
    setEngDelete((x) => ({ ...x, busy: true, error: "" }));
    try {
      const r = await fetch(`/integrations/odoo/engagements/${m.id}`, { method: "DELETE", headers: { "x-actor-name": currentUser.name } });
      if (!r.ok) { const d = await r.json().catch(() => ({})); setEngDelete((x) => ({ ...x, busy: false, error: d.error || "Failed to remove engagement." })); return; }
      setEngDelete(null); setEngSetupModal(null); setClosingDrill(null);
      setLiveMessage("Engagement removed — the Odoo project was kept.");
      window.setTimeout(() => setLiveMessage(""), 3000);
      await loadEngagements(); await loadOdooData();
    } catch (e) { setEngDelete((x) => ({ ...x, busy: false, error: "Network error." })); }
  }
  async function setTaskRecurrence(taskId, body) {
    try {
      const r = await fetch(`/integrations/odoo/tasks/${taskId}/recurrence`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const d = await r.json(); if (!r.ok) throw new Error(d.error || "Failed");
      setOdooData((dd) => ({ ...dd, tasks: dd.tasks.map((t) => (t.id === taskId ? { ...t, recurring_task: !!body.enabled, isRecurring: !!body.enabled } : t)) }));
      setLiveMessage(body.enabled ? "Task set to repeat on completion." : "Recurrence removed.");
      window.setTimeout(() => setLiveMessage(""), 2800);
      loadOdooData();
    } catch (e) { setLiveMessage(e.message); window.setTimeout(() => setLiveMessage(""), 2800); }
  }
  async function completeSignup() {
    // 1811 / 1853: the shared rule, and the confirmation is sent (the server checks the match itself).
    const ruleError = passwordRuleError(authPw, authPw2);
    if (ruleError) { setAuthError(ruleError); return; }
    setAuthBusy(true); setAuthError("");
    try {
      const r = await fetch(`/integrations/odoo/invites/${inviteToken}/complete`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: authPw, confirmation: authPw2 }) });
      const d = await r.json();
      if (!r.ok) { setAuthError(d.error || "Could not complete signup."); setAuthBusy(false); return; }
      setSigninEmail(d.email || (inviteData && inviteData.email) || "");
      setAuthView("signin"); setAuthPw(""); setAuthPw2("");
    } catch (e) { setAuthError("Network error."); }
    setAuthBusy(false);
  }
  async function doSignin() {
    setAuthBusy(true); setSigninError("");
    try {
      const r = await fetch("/integrations/odoo/signin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: signinEmail, password: signinPw }) });
      const d = await r.json();
      if (!r.ok) { setSigninError(d.error || "Sign in failed."); setAuthBusy(false); return; }
      setSigninUser(d.account);
    } catch (e) { setSigninError("Network error."); }
    setAuthBusy(false);
  }
  function enterDashboard() {
    try { window.history.replaceState({}, "", window.location.pathname); } catch (e) { /* ignore */ }
    setAuthView(null); setSigninPw(""); setSigninUser(null);
  }
  // submitMemberInvite stays App-side (Phase 3 view #5) — it closes over the App-owned memberModal.
  // OrgView reaches it through the stable ActionsContext, so passing it costs the view no re-render.
  async function submitMemberInvite() {
    const m = memberModal; if (!m) return;
    if (!m.name.trim() || !m.email.trim()) { setMemberModal((x) => ({ ...x, error: "Name and email are required." })); return; }
    // T1.3: a client login must carry the company whose data it may see, or the portal shows nothing
    // (silent-empty). Required here, disabled on the button, and re-checked server-side.
    if (m.roleKey === "client" && !(Number(m.clientId) > 0)) { setMemberModal((x) => ({ ...x, error: "Select the client company this login represents." })); return; }
    setMemberModal((x) => ({ ...x, busy: true, error: "" }));
    try {
      if (m.mode === "edit" && m.id) {
        // roleKey is sent ONLY when the position actually changed. Sending it on every save is what made
        // a pure rename fail: the server's grant boundary fires on the TARGET's existing all-access role
        // whether or not the value differs, so editing an admin or ceo member's NAME came back 403
        // "Only an administrator can grant or remove all-access positions". A rename now carries no
        // roleKey and never reaches that boundary; a real position change still does, and still faces it
        // in full. Compare against origRoleKey — the role as STORED when the dialog opened — not against
        // the live account, which this same save may be updating.
        const payload = { name: m.name, role: m.position || m.role, position: m.position || m.role,
          roleTemplateKey: m.roleTemplateKey, companyId: Number(m.companyId) || null,
          capabilityOverrides: m.capabilityOverrides || { allow: [], deny: [] }, allowedPages: m.allowedPages || null };
        // T1.3: send the client company for a client login, or null for any other role — so demoting a
        // client to staff clears the stale binding, and the server verifies it before applying.
        payload.clientId = m.roleKey === "client" ? (Number(m.clientId) || null) : null;
        // T1.5: send the array verbatim — including an EMPTY one, which means "granted nothing". Coercing
        // with `|| null` here would turn that into the full default, the exact inversion the server guards.
        payload.portalCategories = m.roleKey === "client" ? (Array.isArray(m.portalCategories) ? m.portalCategories : null) : null;
        if (m.roleKey !== m.origRoleKey) payload.roleKey = m.roleKey;
        if (Array.isArray(m.capabilities)) payload.capabilities = m.capabilities;
        const r = await fetch(`/integrations/odoo/accounts/${m.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
        const d = await r.json(); if (!r.ok) { setMemberModal((x) => ({ ...x, busy: false, error: d.error || "Failed." })); return; }
        await loadAccounts(); setMemberModal(null);
      } else {
        const r = await fetch("/integrations/odoo/invites", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: m.name, email: m.email, role: m.position || m.role, position: m.position || m.role, roleKey: m.roleKey, roleTemplateKey: m.roleTemplateKey, companyId: Number(m.companyId) || null, capabilityOverrides: m.capabilityOverrides || { allow: [], deny: [] }, rosterListed: Boolean(m.rosterListed), allowedPages: m.allowedPages || null, clientId: m.roleKey === "client" ? (Number(m.clientId) || null) : null, portalCategories: m.roleKey === "client" ? (Array.isArray(m.portalCategories) ? m.portalCategories : null) : null, invitedBy: currentUser.name }) });
        const d = await r.json(); if (!r.ok) { setMemberModal((x) => ({ ...x, busy: false, error: d.error || "Failed to invite." })); return; }
        await loadAccounts();
        // UID 1202. The create response deliberately no longer carries the token (R-4), so this box was
        // rendering `undefined` and the Copy button copied nothing. The link is fetched from the one
        // endpoint that may issue it, which bounds and records the issuance. Only needed when the email
        // did not go out; if SMTP delivered it, the invitee already has it.
        let inviteLink = "";
        let linkError = "";
        if (!d.emailed && d.account?.id) {
          try {
            const lr = await fetch(`/integrations/odoo/accounts/${d.account.id}/invite-link`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
            const lj = await lr.json().catch(() => ({}));
            if (lr.ok) inviteLink = lj.inviteLink || "";
            else linkError = lj.error || "Could not retrieve the sign-up link.";
          } catch (e) { linkError = "Could not retrieve the sign-up link."; }
        }
        setMemberModal((x) => ({ ...x, busy: false, result: { inviteLink, linkError, emailed: d.emailed, emailReason: d.emailReason } }));
      }
    } catch (e) { setMemberModal((x) => ({ ...x, busy: false, error: "Network error." })); }
  }
  const [odooData, setOdooData] = useState({
    contacts: [],
    invoices: [],
    projects: [],
    tasks: [],
    taskStages: [],
    recurringTasks: [],
    recurrences: [],
    users: [],
    companies: [],
    departments: [],
    employees: [],
    milestones: []
  });
  const [odooLoading, setOdooLoading] = useState(false);
  const [currentCompany, setCurrentCompany] = useState(() => {
    const stored = Number(window.localStorage.getItem("kozman.activeCompanyId"));
    return Number.isSafeInteger(stored) && stored > 0 ? stored : null;
  }); // null only until an authorized company resolves; there is deliberately no mixed "All" view
  // UID 1739 — all company-specific UI derives from one exact-ID projection. Records with missing
  // company identity are withheld instead of being blended into whichever company is selected.
  // One exception (ticket 1798): the contacts directory shows company-less contacts to the exact Administrator.
  const companyOdooData = useMemo(
    () => scopeOdooDataToCompany(odooData, currentCompany),
    [odooData, currentCompany]
  );
  // All three company-scoped slices are memoized (Phase 3 Rule 5): a stable reference while
  // [odooData, currentCompany] are unchanged, so the memoized views they feed can bail on unrelated
  // renders. `inCompany` closes over currentCompany only, which is already a dep.
  //
  // The pilot memoized the first of these slices; coProjects/coTasks sat un-memoized one line away
  // because nothing consumed them across a memo boundary yet. They do now — they are the head of the
  // chain that produces `projectsWithTasks`, which PortalView (and closings/projects/dashboard/
  // insights) take as a prop. An un-memoized array prop makes React.memo dead weight: `.map()`/
  // `.filter()` return a new reference every render, so the shallow compare never matches and the
  // view re-renders on every unrelated App render. See docs/phase3-rule5-memoization-evidence.md.
  const coProjects = useMemo(
    () => companyOdooData.projects,
    [companyOdooData]
  );
  const coTasks = useMemo(
    () => companyOdooData.tasks,
    [companyOdooData]
  );
  // Referentially-stable actions bag (docs/phase3-architecture.md §2). Declared HERE — above the
  // `if (loading)` early return further down — so these hooks run on every render (Rules of Hooks;
  // a hook after a conditional return unmounts the tree). actionsImpl is refreshed each render so
  // wrappers call the latest closures (fresh state); `actions` is built once (useMemo []), so its
  // identity never changes and ActionsContext consumers never re-render from a state change.
  // Handlers go through the bag rather than being passed as props because they are re-created every
  // render — as raw props their changing identity would defeat each view's React.memo (Rule 3).
  //
  // ── THE TDZ RULE (the only thing that decides which assignment an entry belongs in) ──
  // `actionsImpl.current = {...}` executes DURING RENDER, so every name in it must already be
  // initialised at that moment. What decides that is the DECLARATION KIND, not the line number:
  //   * `function` / `async function` declarations HOIST -> safe in this first assignment no matter
  //     where in App they are written (saveTeamAssignments, for one, is declared far BELOW here).
  //   * `const` / `let` arrows do NOT hoist -> naming one here that is declared further down reads it
  //     in the temporal dead zone and throws a ReferenceError at render: a blank screen no build can
  //     catch (the 32aabe5 class). Those belong in the SECOND refresh, after their declarations.
  // A `const` declared ABOVE this line is also fine (deleteAccount, loadAuditLog, …).
  //
  // Comments on individual entries below state the KIND, never a line number: line numbers drift with
  // every extraction — two of them silently rotted before this rule was written down here — and a
  // comment that misdescribes correct code is a trap, because the next reader may "fix" the code to
  // match the comment.
  const actionsImpl = useRef(null);
  actionsImpl.current = { setLiveMessage, loadClientContacts, submitAddContact, submitMemberInvite, loadClientCompanies, deleteAccount, setAccountStatus, setUserCompanyAccess, sendChatMessage, loadOdooData, formatDate, loadEngagements, closeMonth, reopenMonth, retryDataLoad, formatRelativeSyncLabel, startEditService, cancelEditService, saveService, archiveService, deleteService, saveEmailCfg, toggleEmailNotif, toggleNotifPref, toggleAutomation, updateAutomationLocal, commitAutomation, runAutomationsNow, saveRoleModal, deleteRole, loadAuditLog, loadCrmSettings, saveCrmRate, saveCrmServiceFields, saveCrmRenewalSettings, approveTaskCompletion, rejectTaskCompletion, approveAllPending, runBulkComplete, saveTeamAssignments, setProjectOwner, loadNamedTemplates, odooUserFor, isPendingApproval, addQuickTask, openReplyModal, createTicketFromEmail, markEmailHandled };
  const actions = useMemo(() => {
    const call = (name) => (...args) => actionsImpl.current[name](...args);
    return {
      setLiveMessage: call("setLiveMessage"),
      loadClientContacts: call("loadClientContacts"),
      submitAddContact: call("submitAddContact"),
      submitMemberInvite: call("submitMemberInvite"),
      loadClientCompanies: call("loadClientCompanies"),
      deleteAccount: call("deleteAccount"),
      setAccountStatus: call("setAccountStatus"),
      setUserCompanyAccess: call("setUserCompanyAccess"),
      sendChatMessage: call("sendChatMessage"),
      loadOdooData: call("loadOdooData"),
      // ClosingsView (view #7). closeMonth/reopenMonth are closings-only but sit among the engagement
      // handlers that must stay App-side (saveEngSetup owns engSetupModal; deleteEngagement owns
      // engDelete AND writes closingDrill), so they stay together. All three are declared above the
      // bag — loadEngagements is a const at :567, closeMonth/reopenMonth are hoisted functions — so
      // no TDZ here (unlike the portal helpers, which needed the second refresh).
      loadEngagements: call("loadEngagements"),
      closeMonth: call("closeMonth"),
      reopenMonth: call("reopenMonth"),
      // SettingsView (view #8). All 17 are declared ABOVE the bag (:711) — three are consts
      // (loadAuditLog :485, toggleEmailNotif :335, toggleNotifPref :338) and the rest are hoisted
      // functions — so none needs the second refresh. Verified before writing the component, per the
      // portal TDZ lesson.
      retryDataLoad: call("retryDataLoad"),
      formatRelativeSyncLabel: call("formatRelativeSyncLabel"),
      startEditService: call("startEditService"),
      cancelEditService: call("cancelEditService"),
      saveService: call("saveService"),
      archiveService: call("archiveService"),
      deleteService: call("deleteService"),
      saveEmailCfg: call("saveEmailCfg"),
      toggleEmailNotif: call("toggleEmailNotif"),
      toggleNotifPref: call("toggleNotifPref"),
      toggleAutomation: call("toggleAutomation"),
      updateAutomationLocal: call("updateAutomationLocal"),
      commitAutomation: call("commitAutomation"),
      runAutomationsNow: call("runAutomationsNow"),
      saveRoleModal: call("saveRoleModal"),
      deleteRole: call("deleteRole"),
      loadAuditLog: call("loadAuditLog"),
      // New CRM round 1b: Settings -> CRM. All three are hoisted async functions (no TDZ).
      loadCrmSettings: call("loadCrmSettings"),
      saveCrmRate: call("saveCrmRate"),
      saveCrmServiceFields: call("saveCrmServiceFields"),
      // Rounds 5-6: the renewal settings (also a hoisted async function).
      saveCrmRenewalSettings: call("saveCrmRenewalSettings"),
      // Pure helpers PortalView needs. They are re-created every App render, so as raw props their
      // changing identity would defeat React.memo (Rule 3) — the bag makes them stable. (Moving these
      // to src/lib/ would be cleaner and is a candidate follow-up — not folded in here, Rule 6.)
      formatDate: call("formatDate"),
      clientNameOf: call("clientNameOf"),
      serviceNameOf: call("serviceNameOf"),
      isActiveOdooTask: call("isActiveOdooTask"),
      // ClosingsView's drill panel renders task rows through this. Shared with the projects view, and
      // a `const` arrow -> does not hoist -> second refresh (the TDZ rule above).
      renderStageGroups: call("renderStageGroups"),
      // ProjectsView (view #9). canApproveTaskId is a `const` arrow -> second refresh.
      canApproveTaskId: call("canApproveTaskId"),
      approveTaskCompletion: call("approveTaskCompletion"),
      rejectTaskCompletion: call("rejectTaskCompletion"),
      approveAllPending: call("approveAllPending"),
      runBulkComplete: call("runBulkComplete"),
      saveTeamAssignments: call("saveTeamAssignments"),
      setProjectOwner: call("setProjectOwner"),
      loadNamedTemplates: call("loadNamedTemplates"),
      odooUserFor: call("odooUserFor"),
      isPendingApproval: call("isPendingApproval"),
      // DashboardView (view #13, the last). Split by DECLARATION KIND per the TDZ rule at bag#1:
      // addQuickTask is a `function` DECLARATION -> it hoists -> bag#1 is safe. openApp / persistDashCards /
      // moveDashPanel / resetDashCards are `const` arrows declared below bag#1 -> they do NOT hoist -> second refresh (bag#2).
      addQuickTask: call("addQuickTask"),
      openApp: call("openApp"),
      persistDashCards: call("persistDashCards"),
      moveDashPanel: call("moveDashPanel"),
      resetDashCards: call("resetDashCards"),
      // EmailView (view #12 — the one skipped between cycles). All three are `function` DECLARATIONS
      // -> they hoist -> bag#1 is safe. They stay App-side because they close over App email state
      // (emailDrafts/emailItems/replyEmail/reminderEmail) and openReplyModal/createTicketFromEmail are
      // ALSO fired from the shell's email-preview modal, not just the view.
      openReplyModal: call("openReplyModal"),
      createTicketFromEmail: call("createTicketFromEmail"),
      markEmailHandled: call("markEmailHandled"),
    };
  }, []);
    // Memoized (Rule 5) — same shape and deps as coProjects/coTasks above (inCompany
  // closes over currentCompany, which is already a dep). The dashboard takes it as a prop, and an
  // un-memoized .filter() would defeat that view's React.memo (Rule 3: memo theatre).
const coInvoices = useMemo(() => companyOdooData.invoices, [companyOdooData]);
    // Memoized (Rule 5) — see coInvoices.
const coContacts = useMemo(() => companyOdooData.contacts, [companyOdooData]);
  // Top heads can set which companies a person may view (writes res.users.company_ids on the test Odoo).
  const [companyAccessBusy, setCompanyAccessBusy] = useState(false);
  async function setUserCompanyAccess(userId, companyIds) {
    if (!userId || !companyIds.length) return;
    setCompanyAccessBusy(true);
    try {
      const r = await fetch(`/integrations/odoo/users/${userId}/companies`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companyIds, actorName: currentUser.name }) });
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || "Failed to update company access."); }
      setLiveMessage("Company access updated."); window.setTimeout(() => setLiveMessage(""), 2200);
      await loadOdooData();
    } catch (e) { setLiveMessage(e.message); window.setTimeout(() => setLiveMessage(""), 2600); }
    finally { setCompanyAccessBusy(false); }
  }
  // Canonical server-owned health state. The banner and feature guards must both read this exact
  // errors[] payload; neither is allowed to infer failures from empty data arrays.
  const [odooErrors, setOdooErrors] = useState([]);
  const [selectedProjectId, setSelectedProjectId] = useState(null);
  const [selectedClientName, setSelectedClientName] = useState(null);
  const [projectServiceTab, setProjectServiceTab] = useState(0);
  const [clientSearch, setClientSearch] = useState("");
  // Team structure: employee userId -> manager userId. Assigned by COO / Operations / CEO. Persisted client-side.
  // SETTER-DEAD BUT LIVE — do not confuse with the retained scaffolding above. It is genuinely read
  // (Insights workload), but has no setter and nothing anywhere in src/ or server/ ever writes
  // `kz-team-assignments`. So it is frozen at whatever localStorage holds. Do NOT delete, and do NOT
  // convert it out of useState inside an extraction commit (Rule 6 — that is a logic change).
  const [teamAssignments] = useState(() => {
    try { return JSON.parse(localStorage.getItem("kz-team-assignments") || "{}"); } catch { return {}; }
  });
  // Org & Teams page: search + selected person
  // orgSearch / orgSelectedId STAY App-owned and are delivered to OrgView as props (Phase 3 view #5).
  // They are used only by that view, but they are NOT view-local: measured at baseline, a typed search
  // and a selected person both survive a navigate-away-and-back. Moving them into the (conditionally
  // rendered, so unmounting) view resets both — measured. See docs/phase3-org-evidence.md §5.
  const [orgSearch, setOrgSearch] = useState("");
  const [orgSelectedId, setOrgSelectedId] = useState(null);
  const [insightsTab, setInsightsTab] = useState("overdue");
  const [calOffset, setCalOffset] = useState(0); // Insights → Calendar month offset from current
  const [workloadCap, setWorkloadCap] = useState(10); // Insights → Workload: tasks-per-person capacity
  const [insightsEmpOpen, setInsightsEmpOpen] = useState(null);
  const [overduePrioFilter, setOverduePrioFilter] = useState("all");
  const [selectedTask, setSelectedTask] = useState(null);
  const [taskEvidence, setTaskEvidence] = useState(() => loadJsonList(STORAGE_KEYS.taskEvidence, {}));
  // Live evidence from Odoo for the open task: { messages: [], attachments: [] }
  const [liveTaskEvidence, setLiveTaskEvidence] = useState({ messages: [], attachments: [] });
  const [taskEvidenceLoading, setTaskEvidenceLoading] = useState(false);
  const [taskMessageDraft, setTaskMessageDraft] = useState("");
  const [taskUpdateDraft, setTaskUpdateDraft] = useState(""); // Activity panel "post update" composer (separate from Chatter chat)
  const [taskTab, setTaskTab] = useState("activity"); // task panel view: "activity" | "chatter"
  const [taskExpanded, setTaskExpanded] = useState(false); // expand task panel to a centered full workspace
  const [taskActionBusy, setTaskActionBusy] = useState(false);
  const [bulkSel, setBulkSel] = useState(() => new Set()); // bulk-complete: selected task ids
  const [bulkBusy, setBulkBusy] = useState(false);
  const [mention, setMention] = useState(null); // chatter @mention autocomplete: { at, query, caret } | null
  const [taskEdits, setTaskEdits] = useState(() => loadJsonList(STORAGE_KEYS.taskEdits, {}));
  // SCAFFOLDING — INTENTIONALLY RETAINED. Chain-dead: read only inside addQuickProject, which has
  // zero call sites (the dashboard's quick-add form submits addQuickTask instead). An unfinished
  // "quick add project" feature. Do NOT delete as dead state without a product call.
  const [quickProjectForm, setQuickProjectForm] = useState(initialQuickProjectForm);
  const [quickTaskForm, setQuickTaskForm] = useState(initialQuickTaskForm);
  const [liveEmails, setLiveEmails] = useState([]);
  const [liveEmailLoading, setLiveEmailLoading] = useState(false);
  const [liveEmailError, setLiveEmailError] = useState("");
  const [selectedEmail, setSelectedEmail] = useState(null);
  const [showPreviousEmailThread, setShowPreviousEmailThread] = useState(false);
  // T2: fully editable dashboard card board (add/remove/move from a metric library, persisted per browser).
  const [dashCards, setDashCards] = useState(() => {
    try { const s = JSON.parse(window.localStorage.getItem("kz-dash-cards")); return Array.isArray(s) && s.length ? s : DEFAULT_DASH_CARDS.slice(); } catch { return DEFAULT_DASH_CARDS.slice(); }
  });
  const [dashEdit, setDashEdit] = useState(false);
  const [dashPicker, setDashPicker] = useState(false);
  const [dashDrill, setDashDrill] = useState(null); // KPI drill-down: { title, items:[{name,meta}] }
  const [dashPanels, setDashPanels] = useState(() => {
    try { const s = JSON.parse(window.localStorage.getItem("kz-dash-panels")); return Array.isArray(s) && s.length ? s : DEFAULT_DASH_PANELS.slice(); } catch { return DEFAULT_DASH_PANELS.slice(); }
  });
  const persistDashCards = (next) => { setDashCards(next); try { window.localStorage.setItem("kz-dash-cards", JSON.stringify(next)); } catch (e) { /* ignore */ } };
  const persistDashPanels = (next) => { setDashPanels(next); try { window.localStorage.setItem("kz-dash-panels", JSON.stringify(next)); } catch (e) { /* ignore */ } };
  const moveDashPanel = (id, dir) => { const i = dashPanels.indexOf(id); if (i < 0) return; const j = i + dir; if (j < 0 || j >= dashPanels.length) return; const n = [...dashPanels]; [n[i], n[j]] = [n[j], n[i]]; persistDashPanels(n); };
  const resetDashCards = () => { try { window.localStorage.removeItem("kz-dash-cards"); window.localStorage.removeItem("kz-dash-panels"); } catch (e) { /* ignore */ } setDashCards(DEFAULT_DASH_CARDS.slice()); setDashPanels(DEFAULT_DASH_PANELS.slice()); };
  // T4: Esc closes the topmost open menu / modal / panel (click-outside is handled per-overlay).
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (roleModal) return setRoleModal(null);
      if (memberModal) return setMemberModal(null);
      if (tplModal) return setTplModal(null);
      if (dashDrill) return setDashDrill(null);
      if (dashPicker) return setDashPicker(false);
      if (globalSearchOpen) return setGlobalSearchOpen(false);
      if (notifOpen) return setNotifOpen(false);
      if (selectedEmail) return setSelectedEmail(null);
      if (taskExpanded) return setTaskExpanded(false);
      if (selectedTask) return setSelectedTask(null);
      if (insightsEmpOpen) return setInsightsEmpOpen(null);
      if (inviteModal) return setInviteModal(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [notifOpen, globalSearchOpen, selectedEmail, selectedTask, taskExpanded, insightsEmpOpen, inviteModal, dashPicker, dashDrill, tplModal, memberModal, roleModal]);
  // Reset the task panel view when a different task is opened (or it closes).
  useEffect(() => { setTaskTab("activity"); setTaskExpanded(false); setTaskUpdateDraft(""); }, [selectedTask?.id]);
  // T4: click-outside closes the notifications dropdown (document listener — robust against the topbar's backdrop-filter).
  useEffect(() => {
    if (!notifOpen) return;
    const onDown = (e) => { if (!e.target.closest || !e.target.closest(".notif-bell-wrap")) setNotifOpen(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [notifOpen]);
  useEffect(() => {
    if (!globalSearchOpen) return;
    const onDown = (e) => { if (!e.target.closest || !e.target.closest(".top-search-wrap")) setGlobalSearchOpen(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [globalSearchOpen]);
  // T1: Progress is merged into Kozman Insights — redirect any old "progress" navigation to the Delivery tab.
  useEffect(() => {
    if (activePage === "progress") { setActivePage("insights"); setInsightsTab("delivery"); }
  }, [activePage]);
  // T8/T10: load named templates & custom services once.
  useEffect(() => { loadNamedTemplates(); loadServices(); loadAccounts(); loadRoles(); loadApprovals(); loadEngagements(); }, []);
  // Settings-only data (SMTP config, automation rules, the audit feed) loads on entering Settings, not at
  // mount: those routes are Administrator-only on the server now, so loading them for every user would
  // only produce 403s. The nav already hides Settings from everyone else; the check is repeated here so a
  // stray activePage value can never fire the requests either.
  // Load each ONCE, as the mount effect used to: re-fetching on every entry would overwrite whatever is
  // in the SMTP form (emailCfg IS the form state) and any automation value typed but not yet committed.
  // The audit log is a read-only feed and was already refreshed on entering Settings, so it still is.
  useEffect(() => {
    if (activePage !== "settings" || !canAccessPage(currentUser, "settings")) return;
    if (!emailCfg) loadEmailConfig();
    if (!automations.length) loadAutomations();
    loadAuditLog();
  }, [activePage]);
  // T5: if the URL carries an ?invite=TOKEN, open the signup screen pre-filled from the invite.
  useEffect(() => {
    let tok = "";
    try { tok = new URLSearchParams(window.location.search).get("invite") || ""; } catch (e) { tok = ""; }
    if (!tok) return;
    setInviteToken(tok); setAuthView("signup");
    fetch(`/integrations/odoo/invites/${tok}`)
      .then((r) => r.json())
      .then((d) => { setInviteData(d.invite ? d.invite : { error: d.error || "Invalid invitation." }); })
      .catch(() => setInviteData({ error: "Could not load this invitation." }));
  }, []);
  // The ai chat thread is App-owned and passed to AiView as a prop. Owning it in the view destroyed
  // the ENTIRE conversation on every navigation away and back (measured: 3 messages -> 1), because
  // AiView unmounts and App does not. There is no persistence layer to recover it from. This is the
  // most severe instance of the usage-locality-vs-lifetime-locality error; see the evidence package.
  const [messages, setMessages] = useState([
    {
      id: "welcome",
      role: "assistant",
      answer: "Ask me about audit risks, delayed contracts, missing documents, or client performance.",
      bullets: [
        "Try: show audit risks",
        "Try: which contracts are delayed",
        "Try: summarize client performance"
      ],
      sources: ["audits", "contracts", "documents"]
    }
  ]);

  // SCAFFOLDING — INTENTIONALLY RETAINED. Chain-dead, not reference-dead: `customKpis` IS read (via
  // rawDisplayedKpis -> displayedKpis -> roleKpiMap -> employeeDisplayedKpis), but that terminus is
  // never consumed, and all four KPI writers (handleAddKpi/handleRemoveKpi/move/resetKpis) have zero
  // call sites. Kept because roleKpiMap's own note says CFO KPIs get wired to QuickBooks once that
  // integration lands (`cfo: []` is deliberately empty) — this is scaffolding for planned work.
  // Do NOT delete as dead state. Re-verify all four hops before ever reconsidering.
  const [customKpis, setCustomKpis] = useState(() => {
    try {
      const stored = window.localStorage.getItem("nexora-custom-kpis");
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });

  const dashboardUsers = useMemo(() => {
    const empByName = new Map(odooData.employees.map((e) => [String(e.name || "").toLowerCase(), e]));
    const odooUsers = odooData.users.map((user) => {
      const emp = empByName.get(String(user.name || "").toLowerCase());
      // The Odoo Administrator used to be stamped "odoo_admin" here, which is the ONLY thing that ever
      // produced that roleKey — no dashboard account has ever carried it. The position is retired, so
      // the ERP admin now derives from its position like everyone else: its department is
      // "Administration", which roleFromPosition returns null for, so it lands on "odoo_user" — a real,
      // low-privilege position rather than an orphan key. That is deliberately the fail-CLOSED landing:
      // an Odoo administrator is an ERP identity, not a dashboard authority.
      const derived = roleFromPosition(emp?.department, emp?.jobTitle);
      // Q9: portal/external (share) users get the restricted "client" role (canAccessPage limits them to My Portal),
      // never an internal role — so a client identity can't see Org & Teams, CRM, etc.
      const isPortal = Boolean(user.share);
      return {
        id: `odoo-${user.id}`,
        odooId: user.id,
        name: user.name,
        login: user.login,
        share: isPortal,
        role: isPortal ? "Client (Portal)" : (derived?.role || "Odoo User"),
        roleKey: isPortal ? "client" : (derived?.roleKey || "odoo_user"),
        department: emp?.department || "",
        jobTitle: emp?.jobTitle || "",
        assignedClientIds: [],
        avatar: user.image,
        groups: user.groups || [],
        companyId: user.companyId || null,
        company: user.company || "",
        companyIds: user.companyIds || []
      };
    });
    const partnerNames = new Set(partnerPersonas.map((p) => p.name.toLowerCase()));
    const enrichedPersonas = partnerPersonas.map((persona) => {
      const match = odooUsers.find((u) => u.name.toLowerCase() === persona.name.toLowerCase());
      return match ? { ...persona, odooId: match.odooId, avatar: match.avatar, login: match.login, companyId: match.companyId, company: match.company, companyIds: match.companyIds } : persona;
    });
    const remainingOdooUsers = odooUsers.filter((u) => !partnerNames.has(u.name.toLowerCase()));
    return [...enrichedPersonas, ...remainingOdooUsers];
  }, [odooData.users, odooData.employees]);
  // When authenticated (production), the signed-in account IS the current user.
  // We merge a matching Odoo persona for extras (avatar, company access), but
  // identity, role and page access always come from the authenticated account.
  const baseUser = authAccount
    ? (() => {
        const match = dashboardUsers.find(
          (u) => (u.login && authAccount.email && String(u.login).toLowerCase() === String(authAccount.email).toLowerCase())
            || (u.name && authAccount.name && u.name.toLowerCase() === authAccount.name.toLowerCase())
        );
        return {
          ...(match || {}),
          id: match?.id || `account-${authAccount.id}`,
          accountId: authAccount.id,
          name: authAccount.name,
          email: authAccount.email,
          role: authAccount.role,
          roleKey: authAccount.roleKey,
          position: authAccount.position || authAccount.role,
          roleTemplateKey: authAccount.roleTemplateKey || null,
          companyId: authAccount.companyId ?? match?.companyId ?? null,
          companyIds: authAccount.companyId ? [Number(authAccount.companyId)] : (authAccount.companyIds ?? match?.companyIds ?? []),
          allowedPages: (authAccount.allowedPages ?? match?.allowedPages ?? null),
          // T1.2 — client identity travels with the ACCOUNT, never inferred from the person's name.
          // clientId is the key; clientName is derived server-side from it (publicAccount). Listing
          // them explicitly matters: this object copies fields by name, and omitting these is exactly
          // what forced the portal to guess the client from the signed-in person's display name.
          clientId: authAccount.clientId ?? null,
          clientName: authAccount.clientName ?? null,
          // Per-user capability grants (e.g. resetPassword). Listed explicitly for the same reason
          // clientId/clientName are: this object copies fields by NAME, so anything omitted here simply
          // does not reach the UI — and a missing capability list reads as "not granted", silently
          // hiding a control the server would allow.
          capabilities: Array.isArray(authAccount.capabilities) ? authAccount.capabilities : null,
          capabilityOverrides: authAccount.capabilityOverrides || null,
          resolvedCapabilities: Array.isArray(authAccount.resolvedCapabilities) ? authAccount.resolvedCapabilities : null
        };
      })()
    : (dashboardUsers.find((user) => user.id === currentUserId) || dashboardUsers[0] || fallbackUser);
  // DEV-only persona override: force the previewed role. Clears allowedPages so the role's DEFAULT page
  // access applies (an authAccount.allowedPages array would otherwise pin the sidebar to the real account).
  // Identity, company access and odooId stay the signed-in account's — this previews role-gated SURFACES,
  // not a different Odoo user. In production DEV_PERSONA is false, so currentUser === baseUser (a no-op).
  const currentUser = (DEV_PERSONA && devRoleOverride)
    ? { ...baseUser, roleKey: devRoleOverride, role: (DEV_ROLE_OPTIONS.find((o) => o.roleKey === devRoleOverride)?.role || baseUser.role), allowedPages: null }
    : baseUser;
  // Exact Administrators receive the complete server-provided legal-entity directory even when old
  // account/Odoo metadata names only one default company. Every other identity fails closed to its
  // declared company membership; an empty list is never interpreted as firm-wide access.
  const allowedCompanyIds = allowedCompanyIdsForUser(currentUser, odooData.companies);
  const switchableCompanies = odooData.companies.filter((c) => allowedCompanyIds.includes(Number(c.id)));
  // Sorted for display; also drives the default selection. There is no "All" view — a user with
  // access to both companies toggles one at a time, so the selection always resolves to a real company.
  const sortedSwitchable = [...switchableCompanies].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const activeCompanyRecord = odooData.companies.find((company) => Number(company.id) === Number(currentCompany)) || null;
  const activeBrand = companyBrand(activeCompanyRecord);
  const companyAccounts = useMemo(
    () => currentCompany ? accounts.filter((row) => Number(row.companyId) === Number(currentCompany)) : [],
    [accounts, currentCompany]
  );
  // Role split: the one account the split disables (#16) has no company, so no company's list in Org & Teams shows
  // it, and its Enable button could never render. The Administrator (the only one the status route accepts) gets
  // the disabled accounts that have no company as a list of their own.
  const disabledCompanylessAccounts = useMemo(
    () => currentUser.roleKey === "admin" ? accounts.filter((row) => row.status === "disabled" && !(Number(row.companyId) > 0)) : [],
    [accounts, currentUser.roleKey]
  );
  // Ticket 1798: the Administrator also gets the contacts that have no owning company (see companyScope.js).
  // roleKey, not currentUser, is the dependency: currentUser is rebuilt on every render.
  const companyClientContacts = useMemo(
    () => clientContactsForCompany(clientContacts, currentCompany, { roleKey: currentUser.roleKey }),
    [clientContacts, currentCompany, currentUser.roleKey]
  );
  const companyEngagements = useMemo(
    () => currentCompany ? engagements.filter((row) => Number(row.companyId) === Number(currentCompany)) : [],
    [engagements, currentCompany]
  );
  const companyPendingApprovals = useMemo(() => {
    const taskIds = new Set(companyOdooData.tasks.map((row) => Number(row.id)));
    return pendingApprovals.filter((row) => taskIds.has(Number(row.taskId)));
  }, [pendingApprovals, companyOdooData]);
  const companyTeamAssignments = useMemo(() => {
    const projectIds = new Set(companyOdooData.projects.map((row) => Number(row.id)));
    return Object.fromEntries(Object.entries(teamAssignments || {}).filter(([projectId]) => projectIds.has(Number(projectId))));
  }, [teamAssignments, companyOdooData]);
  const brandedPageMeta = useMemo(() => Object.fromEntries(navItems.map((item) => [item.page, {
    ...item,
    label: item.page === "insights" ? `${activeBrand} Insights` : item.page === "ai" ? `${activeBrand} AI` : item.label,
  }])), [activeBrand]);
  const visibleNavItems = navItems.filter((item) => canAccessPage(currentUser, item.page)).map((item) => brandedPageMeta[item.page]);
  // App model: keep only the apps/pages this user can access; find the app that owns the current page.
  // Memoized (Rule 5) — DashboardView consumes visibleApps as a prop (the app launcher), and the chrome
  // (app menu + activeApp) reads it too, so an un-memoized new-array-every-render would be memo theatre
  // for the biggest view (Rule 3/5). canAccessPage reads ONLY user.roleKey + user.allowedPages plus the
  // module-level ROLE_REGISTRY, which applyRoles keeps in sync with `roleList` (setRoleRegistry +
  // setRoleList together) — so roleList is the dep that captures a role edit even though it is not a
  // lexical read here (memo-deps will flag it as "dep not read" — that is intentional, not a bug). The
  // callback is fed {roleKey, allowedPages} rather than the currentUser object (rebuilt every render,
  // Rule 3); canAccessPage's result depends only on those two fields, so this is logic-identical.
  const _uRoleKey = currentUser.roleKey, _uAllowedPages = currentUser.allowedPages;
  const _uCapabilities = currentUser.resolvedCapabilities || currentUser.capabilities || null;
  const visibleApps = useMemo(() => {
    const u = { roleKey: _uRoleKey, allowedPages: _uAllowedPages, resolvedCapabilities: _uCapabilities };
    return APPS.map((app) => {
      const keep = (pages) => (pages || []).filter((p) => canAccessPage(u, p));
      if (app.groups) { const groups = app.groups.map((g) => ({ ...g, pages: keep(g.pages) })).filter((g) => g.pages.length); return groups.length ? { ...app, groups } : null; }
      const pages = keep(app.pages); return pages.length ? { ...app, pages } : null;
    }).filter(Boolean);
  }, [_uRoleKey, _uAllowedPages, _uCapabilities, roleList]);
  const activeApp = visibleApps.find((a) => appPageKeys(a).includes(activePage)) || null;
  const openApp = (app) => { const first = appPageKeys(app)[0]; if (first) setActivePage(first); setAppMenuOpen(false); };
  // Task 4: who can edit/delete client contacts (admins + owner/management roles).
  // canManageContacts moved into ContactsView (Phase 3 view #4) — used only by that view.
  const canUseEmailActions = canPerform(currentUser, "useEmailActions");
  const canCustomizeKpis = canPerform(currentUser, "customizeKpis");
  const canWriteOdoo = Boolean(odooStatus.connected && !odooStatus.readOnly);
  const canAdminEditTasks = ["admin", "ceo"].includes(currentUser.roleKey);
  // F3 — who may move a task between STAGES. Mirrors the server, which gates that field on manageRoles
  // (a stage decides the task's phase, and the phase decides what a client can see). It is deliberately
  // NOT canAdminEditTasks: that is ["admin","ceo"], while coo and hr_head also ship with manageRoles, so
  // keying the control off it hid the picker from users the server would have allowed — the same
  // browser/server disagreement, just pointing the other way.
  // Workstream C — derived capability flags
  const canCompleteTasks = canPerform(currentUser, "completeOwnTask") || canAdminEditTasks;
  const canAssignEmployees = canPerform(currentUser, "assignEmployees");
  const canEditTaskDeadline = canPerform(currentUser, "editTaskDeadline");
  const canEditTaskPriority = canPerform(currentUser, "editTaskPriority");
  const canApproveCompletion = canPerform(currentUser, "approveTaskCompletion");
  // Precomputed for ClosingsView (Phase 3 view #7): the block called canPerform(currentUser, ...)
  // inline, but currentUser is rebuilt every render, so passing it as a prop would defeat the
  // view's React.memo (Rule 3). A boolean is a primitive and memo-safe. Same pattern as the flags
  // above; canApproveCompletion already existed and is reused as-is.
  const canCreateEngagement = canPerform(currentUser, "createEngagement");
  // Precomputed for SettingsView (view #8) — same reason as canCreateEngagement: currentUser is
  // rebuilt every render, so it must never cross a React.memo boundary as a prop (Rule 3).
  // Round 7: the service-template editor is the exact Administrator's, the server's own rule on every
  // template route. It was gated on a capability of the retired old CRM.
  const canManageServices = isExactAdministrator(currentUser);
  const canSignoffMonthlyClosing = canPerform(currentUser, "signoffMonthlyClosing");
  const canViewUnassignedMetrics = canPerform(currentUser, "viewUnassignedMetrics");
  const canViewFinancialCharts = canPerform(currentUser, "viewFinancialCharts");
  const basicDashCards = ["active_tasks", "pending_confirmation", "overdue_tasks", "completed_tasks"];
  const roleAwareDashCards = canViewFinancialCharts
    ? dashCards
    : canViewUnassignedMetrics ? [...basicDashCards, "unassigned"] : basicDashCards;
  // ── Scoped task approval (Owner + seniority chain) ──────────────────────────────
  // Lower rank number = more senior. Falls back to defaults for built-in roles not in the live registry.
  // rankOfRole reads the LIVE registry via the getter (never a captured snapshot), so a role's rank
  // edit takes effect immediately. DEFAULT_RANK now lives in lib/permissions.js.
  const rankOfRole = (rk) => { const reg = getRoleRegistry(); return reg && reg[rk] && Number.isFinite(Number(reg[rk].rank)) ? Number(reg[rk].rank) : (DEFAULT_RANK[rk] ?? 9); };
  const taskById = (id) => (companyOdooData.tasks || []).find((t) => Number(t.id) === Number(id));
  const projectOwnerId = (task) => { const p = (companyOdooData.projects || []).find((pp) => Number(pp.id) === Number(task && task.projectId)); return p && p.userId ? Number(p.userId) : null; };
  // A user may approve a task if: admin/CEO, OR the project owner, OR they have the approve capability AND are
  // strictly SENIOR to whoever did the work. Never self-approve. Covers manager-on-leave (a senior/head/owner steps in).
  // `clientSubmitted` mirrors the server's T1.6-b relaxation: when the pending approval came from the
  // CLIENT, the assigned staff member IS the intended confirmer (the client did the work), so the
  // self-approval block does not apply. Callers that know the pending entry pass it; the direct-complete
  // path does not, which is correct — that path is never a client confirmation.
  function canApproveTask(task, { clientSubmitted = false } = {}) {
    if (!task) return false;
    const me = Number(currentUser.odooId) || null;
    const ownerId = projectOwnerId(task);
    const assignees = (task.assignees || []).map(Number);
    // SELF-APPROVAL, tested FIRST — ahead of the admin/ceo short-circuit, because the server tests it for
    // EVERYONE. It used to sit below, so an admin/ceo assignee on a project they do not own was offered
    // "Complete" and the server refused it with "submit it for approval instead" — an action this
    // function's own result had already hidden from them. The two must agree on who may sign off, and the
    // server is the one that decides; this makes the browser say the same thing and route them to
    // submit-for-approval instead of a dead end.
    if (!clientSubmitted && me && assignees.includes(me) && me !== ownerId) return false;
    if (currentUser.roleKey === "admin" || currentUser.roleKey === "ceo") return true;
    if (me && ownerId && me === ownerId) return true;
    if (!canApproveCompletion) return false;
    // Same relaxation as step 1, for the same reason: on a CLIENT submission the assignee is the intended
    // confirmer. Leaving this one unconditional would deny a capability-holding assignee the confirmation
    // the server grants them.
    if (!clientSubmitted && me && assignees.includes(me)) return false; // no self-approval
    const byOdoo = {}; (dashboardUsers || []).forEach((u) => { if (u.odooId) byOdoo[Number(u.odooId)] = u.roleKey; });
    const myRank = rankOfRole(currentUser.roleKey);
    const ranks = assignees.map((id) => rankOfRole(byOdoo[id] || "employee"));
    const minRank = ranks.length ? Math.min(...ranks) : 9;
    return myRank < minRank;
  }
  // The approvals LIST asks about a pending entry, so it carries that entry's `source` through — without
  // it the self-approval test above would hide client submissions from the assigned staff member, i.e.
  // from exactly the person T1.6-b routes them to.
  const canApproveTaskId = (id) => canApproveTask(taskById(id), {
    clientSubmitted: (pendingApprovals.find((a) => Number(a.taskId) === Number(id)) || {}).source === "client",
  });
  // Chatter @mention — mentionable teammates (excludes self + system accounts) + the autocomplete handlers.
  const mentionNames = [...new Set(dashboardUsers.map((u) => u.name).filter((n) => n && n !== currentUser.name && !/portal|administrator|odoobot/i.test(n)))];
  const mentionCandidates = mention ? mentionNames.filter((n) => n.toLowerCase().includes((mention.query || "").toLowerCase())).slice(0, 6) : [];
  const onComposerChange = (e) => {
    const val = e.target.value, caret = e.target.selectionStart;
    setTaskMessageDraft(val);
    const m = val.slice(0, caret).match(/@([A-Za-z]{0,30})$/);
    setMention(m ? { at: caret - m[1].length - 1, query: m[1], caret } : null);
  };
  const insertMention = (name) => {
    if (!mention) return;
    const at = mention.at;
    const next = `${taskMessageDraft.slice(0, at)}@${name} ${taskMessageDraft.slice(mention.caret)}`;
    setTaskMessageDraft(next);
    setMention(null);
    requestAnimationFrame(() => { const el = document.getElementById("task-composer"); if (el) { const pos = at + name.length + 2; el.focus(); try { el.setSelectionRange(pos, pos); } catch (e2) { /* ignore */ } } });
  };
  const userIsOwner = isOwnerRole(currentUser);
  const isEmployeeRole = currentUser.roleKey === "employee" || currentUser.roleKey === "odoo_user";
  const isClientRole = currentUser.roleKey === "client";
  const rawDisplayedKpis = customKpis || data.kpis?.kpis || [];
  const displayedKpis = rawDisplayedKpis.filter((kpi) => !removedKpiLabels.has(kpi.label));

  // Keep the selected demo user valid as Odoo users load in.
  useEffect(() => {
    if (dashboardUsers.length && !dashboardUsers.some((user) => user.id === currentUserId)) {
      setCurrentUserId(dashboardUsers[0].id);
      window.localStorage.setItem(STORAGE_KEYS.currentDemoUser, dashboardUsers[0].id);
    }
  }, [dashboardUsers, currentUserId]);

  // Reset open selections + enforce access ONLY when the page or persona actually changes.
  // Must NOT depend on currentUser/dashboardUsers — those get new references on every data
  // reload, which would otherwise close the open task panel and bounce to the projects grid.
  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEYS.currentDemoUser, currentUser.id);
    if (!canAccessPage(currentUser, activePage)) {
      setActivePage(visibleNavItems[0]?.page || "dashboard");
    }
    setSelectedClientName(null);
    setSelectedProjectId(null);
    setSelectedTask(null);
    // devRoleOverride: a DEV persona switch must re-enforce page access (bounce off a page the
    // previewed role can't see) exactly as a currentUserId switch does. No-op in production.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePage, currentUserId, devRoleOverride]);
  // Keep the company filter within what the current user may see (lock to it if they only have one company).
  useEffect(() => {
    if (!sortedSwitchable.length) return; // companies not loaded yet / none assigned
    // No "All" view: if the selection is missing or not allowed for this user, lock onto a real company (the first).
    if (!currentCompany || !allowedCompanyIds.includes(Number(currentCompany))) {
      setCurrentCompany(sortedSwitchable[0].id);
      return;
    }
    window.localStorage.setItem("kozman.activeCompanyId", String(currentCompany));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUserId, currentCompany, odooData.companies.length]);

  function saveCustomKpis(newKpis) {
    setCustomKpis(newKpis);
    window.localStorage.setItem("nexora-custom-kpis", JSON.stringify(newKpis));
  }

  function handleAddKpi() {
    if (!canCustomizeKpis) return;
    const newKpi = { label: "New Metric", value: "0", trend: "+0%" };
    saveCustomKpis([...displayedKpis, newKpi]);
  }

  function handleRemoveKpi(index) {
    if (!canCustomizeKpis) return;
    const nextKpis = [...displayedKpis];
    nextKpis.splice(index, 1);
    saveCustomKpis(nextKpis);
  }

  function handleUpdateKpi(index, field, value) {
    if (!canCustomizeKpis) return;
    const nextKpis = [...displayedKpis];
    nextKpis[index] = { ...nextKpis[index], [field]: value };
    saveCustomKpis(nextKpis);
  }

  function handleMoveKpi(index, direction) {
    if (!canCustomizeKpis) return;
    if ((direction === -1 && index === 0) || (direction === 1 && index === displayedKpis.length - 1)) return;
    const nextKpis = [...displayedKpis];
    const temp = nextKpis[index];
    nextKpis[index] = nextKpis[index + direction];
    nextKpis[index + direction] = temp;
    saveCustomKpis(nextKpis);
  }

  function resetKpis() {
    if (!canCustomizeKpis) return;
    setCustomKpis(null);
    window.localStorage.removeItem("nexora-custom-kpis");
  }

  function updateEmailItems(nextItems) {
    setEmailItems(nextItems);
    saveJsonList(STORAGE_KEYS.emailCenter, nextItems);
  }

  function openReplyModal(email) {
    if (!canUseEmailActions) return;
    setReplyEmail(email);
    setReplyDraft(emailDrafts.find((draft) => draft.emailId === email.id)?.text || buildEmailReply(email));
  }

  function saveEmailDraft() {
    if (!replyEmail) return;
    const draft = {
      id: `draft-${replyEmail.id}`,
      emailId: replyEmail.id,
      clientName: replyEmail.clientName,
      subject: replyEmail.subject,
      text: replyDraft,
      savedAt: new Date().toISOString()
    };
    const nextDrafts = [draft, ...emailDrafts.filter((item) => item.emailId !== replyEmail.id)];
    setEmailDrafts(nextDrafts);
    saveJsonList(STORAGE_KEYS.emailDrafts, nextDrafts);
    setLiveMessage("Draft saved locally.");
    window.setTimeout(() => setLiveMessage(""), 2000);
  }

  async function copyEmailDraft() {
    try {
      await navigator.clipboard.writeText(replyDraft);
      setLiveMessage("Draft copied to clipboard.");
    } catch {
      saveEmailDraft();
      setLiveMessage("Clipboard unavailable. Draft saved locally.");
    } finally {
      window.setTimeout(() => setLiveMessage(""), 2200);
    }
  }

  function createEmailReminder(event) {
    event.preventDefault();
    if (!canUseEmailActions) return;
    if (!reminderEmail || !reminderDateTime) return;
    const reminder = {
      id: `reminder-${Date.now()}`,
      emailId: reminderEmail.id,
      clientName: reminderEmail.clientName,
      subject: reminderEmail.subject,
      dueAt: reminderDateTime,
      createdAt: new Date().toISOString()
    };
    const nextReminders = [reminder, ...emailReminders];
    setEmailReminders(nextReminders);
    saveJsonList(STORAGE_KEYS.emailReminders, nextReminders);
    setReminderEmail(null);
    setReminderDateTime("");
    setLiveMessage("Email reminder created.");
    window.setTimeout(() => setLiveMessage(""), 2200);
  }

  function createTicketFromEmail(email) {
    if (!canUseEmailActions) return;
    setLiveMessage("Tickets now come only from Odoo tasks. Create the follow-up in Project Management.");
    window.setTimeout(() => setLiveMessage(""), 2200);
  }

  function markEmailHandled(emailId) {
    if (!canUseEmailActions) return;
    if (emailMode === "live") {
      setLiveEmails(liveEmails.map((email) => (email.id === emailId ? { ...email, status: "Handled" } : email)));
      setLiveMessage("Live email marked as handled locally.");
      window.setTimeout(() => setLiveMessage(""), 2000);
      return;
    }
    updateEmailItems(emailItems.map((email) => (email.id === emailId ? { ...email, status: "Handled" } : email)));
    setLiveMessage("Email marked as handled.");
    window.setTimeout(() => setLiveMessage(""), 2000);
  }

  useEffect(() => {
    async function load() {
      const kpis = await fetch("/dashboard/kpis").then((response) => response.json());
      const now = new Date().toISOString();
      setData({ kpis });
      setLastUpdated({ dashboard: now, ai: now });
      setLoading(false);
    }

    load().catch(() => setLoading(false));
  }, []);

  useEffect(() => {
    const interval = window.setInterval(() => {
      setRelativeSyncMinutes((current) => current + 1);
    }, 60000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    async function checkOutlookStatus() {
      try {
        const response = await fetch("/auth/status", { credentials: "include" });
        if (!response.ok) throw new Error("status failed");
        setOutlookStatus(await response.json());
      } catch {
        setOutlookStatus({ connected: false, configured: false, user: null });
      }
    }

    checkOutlookStatus();
  }, []);

  useEffect(() => {
    async function checkOdooStatus() {
      try {
        const response = await fetch("/integrations/odoo/status");
        const status = response.ok ? await response.json() : { connected: false, configured: true };
        setOdooStatus({ ...status, checking: false });
      } catch {
        setOdooStatus({ connected: false, configured: false, checking: false });
      }
    }

    checkOdooStatus();
  }, []);

  // PERF: share ONE in-flight /data request. Both loader effects guard on "do I already have data"
  // (hasCore / odooData.users.length) but NOT on "is a request already running", so three triggers —
  // mount, odooStatus.connected flipping, and currentUser.id settling — all passed the guard before
  // any request finished. Measured on a single load: THREE concurrent /data calls taking 17,039 /
  // 11,494 / 5,827 ms, contending with each other for one ~6s endpoint.
  //
  // Concurrent callers now join the request already in flight. Two properties this MUST keep:
  //   * the ref is cleared in .finally() — on FAILURE as well as success. A ref left set by a failed
  //     request would make the app unable to reload for the rest of the session.
  //   * it only shares GENUINELY concurrent calls. A later refresh (user-initiated or post-action)
  //     still fetches: by then the request has settled and the ref is null again.
  const dataInFlight = useRef(null);
  function loadOdooData() {
    if (dataInFlight.current) return dataInFlight.current;
    const request = fetchOdooDataOnce().finally(() => { dataInFlight.current = null; });
    dataInFlight.current = request;
    return request;
  }
  async function fetchOdooDataOnce() {
    setOdooLoading(true);
    setOdooErrors([]);
    try {
      // The aggregate endpoint makes many sequential Odoo calls; give it a generous timeout
      // so a slow round-trip fails clearly instead of hanging.
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 45000);
      let response;
      try {
        response = await fetch("/integrations/odoo/data", { signal: controller.signal });
      } finally {
        window.clearTimeout(timeoutId);
      }
      if (!response.ok) throw new Error("odoo data");
      const payload = await response.json();

      setOdooData({
        contacts: payload.contacts || [],
        invoices: payload.invoices || [],
        projects: payload.projects || [],
        tasks: payload.tasks || [],
        taskStages: payload.taskStages || [],
        recurringTasks: payload.recurringTasks || [],
        recurrences: payload.recurrences || [],
        users: payload.users || [],
        companies: payload.companies || [],
        departments: payload.departments || [],
        employees: payload.employees || [],
        milestones: payload.milestones || [],
        // T1.6-a: the grant this payload was trimmed against, plus the count of rows the server could not
        // classify. Carried through verbatim so the portal can distinguish "withheld" from "none yet".
        portal: payload.portal || null
      });
      // Keep the server's errors[] payload intact. All operator-facing failure presentation derives
      // from this state; empty data arrays are not inferred to mean failure.
      setOdooErrors(Array.isArray(payload.errors) ? payload.errors : []);
    } catch {
      // If we already have data loaded, keep showing it and surface only a brief, non-blocking
      // note instead of wiping the view with a hard error (e.g. a transient refresh failure).
      const hasData = odooData.projects.length || odooData.tasks.length;
      if (hasData) {
        setLiveMessage("Couldn't refresh Odoo just now — showing the last loaded data.");
        window.setTimeout(() => setLiveMessage(""), 3000);
      } else {
        setLiveMessage("Unable to load Odoo extractions right now. Click Refresh to try again.");
      }
    } finally {
      setOdooLoading(false);
    }
  }

  useEffect(() => {
    if (!["dashboard", "projects", "insights", "progress", "portal", "contacts", "recurring", "org"].includes(activePage)) return;
    if (!canAccessPage(currentUser, activePage)) return;
    // Auto-load Odoo data only when it isn't already in memory. Switching between pages must NOT
    // re-fetch (the aggregate call is slow); the Refresh buttons and post-action calls reload explicitly.
    const hasCore = odooData.tasks.length || odooData.projects.length || odooData.users.length;
    if (hasCore) return;
    loadOdooData();
  }, [activePage, currentUser.id]);

  // Load the Client Contacts directory when that page opens (internal roles only). Kept in App so
  // the data + its cache persist across navigation — revisiting Contacts is instant, no reload.
  useEffect(() => {
    if (activePage !== "contacts" || currentUser.roleKey === "client") return;
    if (!clientContacts.length) loadClientContacts();
  }, [activePage, currentUser.id]);

  useEffect(() => {
    if (!odooStatus.connected || odooData.users.length) return;
    loadOdooData();
  }, [odooStatus.connected]);

  useEffect(() => {
    if (emailMode !== "live") return;

    async function loadLiveEmails() {
      setLiveEmailLoading(true);
      setLiveEmailError("");
      try {
        const statusResponse = await fetch("/auth/status", { credentials: "include" });
        const status = statusResponse.ok ? await statusResponse.json() : { connected: false };
        setOutlookStatus(status);

        if (!status.connected) {
          setLiveEmails([]);
          setLiveEmailError("Connect Outlook to load live email. Demo Mode remains available.");
          return;
        }

        const emailResponse = await fetch("/emails/live", { credentials: "include" });
        if (emailResponse.status === 401) {
          setLiveEmails([]);
          setLiveEmailError("Your Outlook session expired. Please reconnect or switch to Demo Mode.");
          return;
        }
        if (!emailResponse.ok) throw new Error("email fetch failed");
        const payload = await emailResponse.json();
        setLiveEmails(payload.emails || []);
      } catch {
        setLiveEmails([]);
        setLiveEmailError("Live Outlook email is unavailable right now. You can switch back to Demo Mode.");
      } finally {
        setLiveEmailLoading(false);
      }
    }

    loadLiveEmails();
  }, [emailMode]);

  const displayedEmailItems = useMemo(() => {
    const sourceEmails = emailMode === "live" ? liveEmails : emailItems;
    if (currentUser.roleKey === "admin") return sourceEmails;
    if (currentUser.roleKey === "odoo_user") {
      const odooUserId = Number(currentUser.odooId);
      const assignedTasks = companyOdooData.tasks.filter((task) => (task.assignees || []).map(Number).includes(odooUserId));
      const assignedProjectNames = new Set([
        ...assignedTasks.map((task) => String(task.project || "").toLowerCase()),
        ...companyOdooData.projects
          .filter((project) => Number(project.userId) === odooUserId)
          .map((project) => String(project.name || "").toLowerCase())
      ].filter(Boolean));
      // R-1 (UID 1345): the login is compared to the ADDRESS FIELDS BY EQUALITY inside emailMatchesUser.
      // The former inline test asked whether the login appeared INSIDE this blob, which let a short login
      // match a longer colleague's address — measured as real: 3 pairs, on the live admin account.
      return sourceEmails.filter((email) => emailMatchesUser(email, currentUser, [...assignedProjectNames]));
    }
    if (!["manager"].includes(currentUser.roleKey)) return [];
    // Manager client-name scoping was derived from the removed audits mock (always empty). Until it's
    // rewired onto a live client source, managers get no client-scoped email list here.
    return [];
  }, [currentUser, emailItems, emailMode, liveEmails, companyOdooData.projects, companyOdooData.tasks]);
  const selectedEmailBody = useMemo(() => {
    if (!selectedEmail) return null;
    return cleanEmailBody({
      content: selectedEmail.body || selectedEmail.bodyPreview || "",
      contentType: selectedEmail.bodyContentType || selectedEmail.contentType || ""
    });
  }, [selectedEmail]);

  useEffect(() => {
    setShowPreviousEmailThread(false);
  }, [selectedEmail?.id]);

  // sendChatMessage moved into AiView (Phase 3 view #3) — it closes over the view's own chat
  // state (chatInput/chatBusy/messages) and posts to the (stubbed) /nexora-ai/chat endpoint as-is.

  // Stays App-side with the state it closes over (the submitMemberInvite pattern). AiView reaches it
  // through the stable ActionsContext. Keeping it here also means an in-flight answer survives a
  // navigation: the post-await setMessages used to land on an unmounted AiView and be dropped.
  // STUB NOTE (unchanged by this fix): /nexora-ai/chat is a server-side stub — the AI is not wired to
  // Odoo yet (a logged backlog item). This restores the client code AS-IS; it does not wire the stub.
  async function sendChatMessage(message = chatInput) {
    const trimmed = message.trim();
    if (!trimmed || chatBusy) return;

    const userMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      answer: trimmed,
      bullets: []
    };

    setMessages((current) => [...current, userMessage]);
    setChatInput("");
    setChatBusy(true);

    try {
      const response = await fetch("/nexora-ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: trimmed })
      });
      const aiMessage = await response.json();
      setMessages((current) => [...current, aiMessage]);
      setLiveMessage("AI response received.");
      window.setTimeout(() => setLiveMessage(""), 2000);
    } catch {
      setMessages((current) => [
        ...current,
        {
          id: `error-${Date.now()}`,
          role: "assistant",
          answer: "I could not reach the AI service. Please try again.",
          bullets: [],
          sources: []
        }
      ]);
      setLiveMessage("Unable to reach AI service.");
      window.setTimeout(() => setLiveMessage(""), 2000);
    } finally {
      setChatBusy(false);
    }
  }

  async function refreshDashboard() {
    const kpis = await fetch("/dashboard/kpis").then((response) => response.json());
    setData((current) => ({ ...current, kpis }));
    const now = new Date().toISOString();
    setLastUpdated((current) => ({ ...current, dashboard: now, ai: now }));
  }

  function formatRelativeSyncLabel(minutesSinceSync) {
    const total = minutesSinceSync + relativeSyncMinutes;
    if (total <= 0) return "Just now";
    if (total < 60) return `${total} min ago`;
    const hours = Math.floor(total / 60);
    return `${hours} hr ago`;
  }

  function formatDate(value) {
    if (!value) return "n/a";
    const date = new Date(`${value}T00:00:00`);
    if (Number.isNaN(date.getTime())) return "n/a";
    return date.toLocaleDateString("en-GB");
  }

  function saveTaskEvidence(taskId, patch) {
    setTaskEvidence((current) => {
      const next = {
        ...current,
        [taskId]: {
          ...(current[taskId] || {}),
          ...patch,
          updatedAt: new Date().toISOString()
        }
      };
      saveJsonList(STORAGE_KEYS.taskEvidence, next);
      return next;
    });
  }

  async function loadNotifications() {
    try {
      // No role/user params: the server derives both from the session. Passing them would imply the
      // browser gets to choose whose notifications it sees — it does not, and must not look like it.
      const res = await fetch("/integrations/odoo/notifications");
      if (!res.ok) return;
      const data = await res.json();
      setNotifications(data.notifications || []);
      setNotifUnread(data.unread || 0);
    } catch (_) {}
  }

  async function markNotificationsRead() {
    try {
      await fetch(`/integrations/odoo/notifications/read`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({})
      });
      setNotifUnread(0);
      setNotifications((list) => list.map((n) => ({ ...n, read: true }))); // optimistic — keeps the pref-aware badge in sync on open
    } catch (_) {}
  }

  // Clicking a notification jumps to the relevant place: open the linked task, else the right page.
  // Round 7: the old CRM's three types (followup_due, lead_lost, stage_change) open nothing now. The new
  // CRM's notices open the CRM; a Project Manager assignment opens Projects.
  const NOTIF_PAGE_BY_TYPE = {
    crm_client_handler: CRM_PAGE_KEY, crm_opportunity: CRM_PAGE_KEY, crm_handover: CRM_PAGE_KEY,
    crm_project_manager: "projects",
    recurring_engagement: "recurring",
    automation: "projects", task_assigned: "projects", manager_assigned: "projects",
    task_completed: "projects", approval_requested: "projects", approval_rejected: "projects",
    document_uploaded: "projects", mention: "projects", task_message: "projects",
  };
  function openNotification(n) {
    setNotifOpen(false);
    if (!n) return;
    if (n.taskId) {
      const task = companyOdooData.tasks.find((t) => Number(t.id) === Number(n.taskId));
      if (task) {
        if (canAccessPage(currentUser, "projects")) setActivePage("projects");
        setSelectedTask(task);
        return;
      }
    }
    const page = NOTIF_PAGE_BY_TYPE[n.type];
    if (page && canAccessPage(currentUser, page)) setActivePage(page);
  }

  function openInviteClient(clientName, service) {
    const slug = String(clientName || "client").toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.|\.$/g, "");
    setInviteModal({ clientName, service: service || "your engagement", email: `${slug}@example.com`, busy: false, draft: null, tempPassword: null, status: null });
  }

  async function prepareInvite() {
    if (!inviteModal?.email) return;
    setInviteModal((m) => ({ ...m, busy: true }));
    try {
      const res = await fetch("/integrations/odoo/portal/prepare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: inviteModal.email, clientName: inviteModal.clientName, service: inviteModal.service })
      });
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || "Failed to prepare invitation."); }
      const data = await res.json();
      setInviteModal((m) => ({ ...m, busy: false, draft: data.emailDraft, tempPassword: data.tempPassword, status: data.portalStatus }));
    } catch (err) {
      setInviteModal((m) => ({ ...m, busy: false }));
      setLiveMessage(err.message);
      window.setTimeout(() => setLiveMessage(""), 2600);
    }
  }

  // Save drafted per-task employee assignments for a set of tasks.
  async function saveTeamAssignments(taskList) {
    const sameSet = (a, b) => { const x = [...a].map(String).sort(); const y = [...b].map(String).sort(); return x.length === y.length && x.every((v, i) => v === y[i]); };
    const changes = taskList.filter(t => {
      const draft = teamAssignDraft[t.id];
      if (draft === undefined) return false;
      return !sameSet(draft || [], (t.assignees || []).map(String));
    });
    if (!changes.length) { setLiveMessage("No assignment changes to save."); window.setTimeout(() => setLiveMessage(""), 2000); return; }
    setTeamAssignBusy(true);
    try {
      for (const t of changes) {
        const uids = (teamAssignDraft[t.id] || []).map(Number).filter(Number.isFinite);
        await fetch(`/integrations/odoo/tasks/${t.id}/assign`, {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userIds: uids })
        });
      }
      setLiveMessage(`Saved ${changes.length} assignment${changes.length > 1 ? "s" : ""}.`);
      window.setTimeout(() => setLiveMessage(""), 2400);
      setTeamAssignDraft({});
      await loadOdooData();
    } catch (err) {
      setLiveMessage("Failed to save assignments.");
      window.setTimeout(() => setLiveMessage(""), 2600);
    } finally {
      setTeamAssignBusy(false);
    }
  }

  // Set the Project Owner (manager-assigned, any level) — the project's lead for assignment + approval.
  async function setProjectOwner(projectId, userId) {
    try {
      const res = await fetch(`/integrations/odoo/projects/${projectId}/owner`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: userId ? Number(userId) : null }) });
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || "Failed to set owner."); }
      setLiveMessage("Project owner updated."); window.setTimeout(() => setLiveMessage(""), 2200);
      await loadOdooData();
    } catch (err) { setLiveMessage(err.message); window.setTimeout(() => setLiveMessage(""), 2600); }
  }

  async function loadTaskEvidence(taskId) {
    if (!taskId) return;
    setTaskEvidenceLoading(true);
    try {
      const res = await fetch(`/integrations/odoo/tasks/${taskId}/evidence`);
      if (!res.ok) throw new Error("Unable to load task evidence.");
      const data = await res.json();
      setLiveTaskEvidence({ messages: data.messages || [], attachments: data.attachments || [] });
    } catch (err) {
      setLiveTaskEvidence({ messages: [], attachments: [] });
    } finally {
      setTaskEvidenceLoading(false);
    }
  }

  // Chatter — a team chat message (tagged 💬 so it shows only in the Chatter panel), supports @mentions.
  async function postTaskMessage() {
    const text = taskMessageDraft.trim();
    if (!selectedTask || !text) return;
    const mentions = mentionNames.filter((n) => text.includes("@" + n));
    setTaskActionBusy(true);
    try {
      const res = await fetch(`/integrations/odoo/tasks/${selectedTask.id}/message`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: `💬 ${text}`, mentions, actorName: currentUser.name, actorId: currentUser.odooId, actorIsManager: canAdminEditTasks || canAssignEmployees })
      });
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || "Failed to send message."); }
      setTaskMessageDraft("");
      await loadTaskEvidence(selectedTask.id);
      setLiveMessage("Message sent.");
      window.setTimeout(() => setLiveMessage(""), 2200);
    } catch (err) {
      setLiveMessage(err.message);
      window.setTimeout(() => setLiveMessage(""), 2600);
    } finally {
      setTaskActionBusy(false);
    }
  }

  // Activity — a work update on the task (tagged 📝 so it shows in the Activity panel). Counts as evidence; does NOT complete the task.
  async function postTaskUpdate() {
    const text = taskUpdateDraft.trim();
    if (!selectedTask || !text) return;
    setTaskActionBusy(true);
    try {
      const res = await fetch(`/integrations/odoo/tasks/${selectedTask.id}/message`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: `📝 ${text}`, mentions: [], actorName: currentUser.name, actorId: currentUser.odooId, actorIsManager: canAdminEditTasks || canAssignEmployees })
      });
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || "Failed to post update."); }
      setTaskUpdateDraft("");
      await loadTaskEvidence(selectedTask.id);
      setLiveMessage("Update posted to task.");
      window.setTimeout(() => setLiveMessage(""), 2200);
    } catch (err) {
      setLiveMessage(err.message);
      window.setTimeout(() => setLiveMessage(""), 2600);
    } finally {
      setTaskActionBusy(false);
    }
  }

  async function uploadTaskDocument(file) {
    if (!selectedTask || !file) return;
    setTaskActionBusy(true);
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const base64 = String(dataUrl).split(",")[1] || "";
      const res = await fetch(`/integrations/odoo/tasks/${selectedTask.id}/attachment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileName: file.name, data: base64, actorId: currentUser.odooId, actorIsManager: canAdminEditTasks || canAssignEmployees })
      });
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(res.status === 413 ? "File is too large to upload." : (j.error || "Failed to upload document.")); }
      await loadTaskEvidence(selectedTask.id);
      setLiveMessage(`Uploaded ${file.name}.`);
      window.setTimeout(() => setLiveMessage(""), 2200);
    } catch (err) {
      setLiveMessage(err.message);
      window.setTimeout(() => setLiveMessage(""), 2600);
    } finally {
      setTaskActionBusy(false);
    }
  }

  async function completeSelectedTask() {
    if (!selectedTask) return;
    // Higher-ups (roles with the "Approve task completion" capability) finalize directly;
    // everyone else submits the finished task for a reviewer's sign-off.
    const needsApproval = !canApproveTask(selectedTask);
    const endpoint = needsApproval ? "submit-completion" : "complete";
    setTaskActionBusy(true);
    try {
      const res = await fetch(`/integrations/odoo/tasks/${selectedTask.id}/${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actorId: currentUser.odooId, actorIsManager: canAdminEditTasks || canAssignEmployees, submittedBy: currentUser.name })
      });
      if (res.status === 409) {
        const j = await res.json().catch(() => ({}));
        setLiveMessage(j.error || "Add a message or document before completing this task.");
        window.setTimeout(() => setLiveMessage(""), 3000);
        return;
      }
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error || "Failed to complete task."); }
      const tid = selectedTask.id;
      if (needsApproval) {
        setLiveMessage("Submitted for approval — a reviewer will sign off.");
        await loadApprovals();
      } else {
        // Optimistic update so the green "done" state shows instantly, then refresh in background.
        setOdooData(d => ({ ...d, tasks: d.tasks.map(t => (t.id === tid ? { ...t, state: "1_done" } : t)) }));
        setLiveMessage("Task completed.");
      }
      window.setTimeout(() => setLiveMessage(""), 2600);
      setSelectedTask(null);
      loadOdooData();
    } catch (err) {
      setLiveMessage(err.message);
      window.setTimeout(() => setLiveMessage(""), 2600);
    } finally {
      setTaskActionBusy(false);
    }
  }

  // F3 — task edits now PERSIST. This used to write only to localStorage, so an edit was a private
  // per-browser overlay: no colleague saw it and Odoo never learned about it. It goes to the server, and
  // the server decides per field (deadline/priority need write authority; stage needs manageRoles).
  //
  // The local `taskEdits` overlay is still applied optimistically so the panel responds immediately, and
  // is reconciled from the server's response — but it is no longer the source of truth.
  async function saveTaskEdit(taskId, patch) {
    const prev = taskEdits[taskId];
    setTaskEdits((current) => {
      const next = { ...current, [taskId]: { ...(current[taskId] || {}), ...patch, editedAt: new Date().toISOString() } };
      saveJsonList(STORAGE_KEYS.taskEdits, next);
      return next;
    });
    try {
      const res = await fetch(`/integrations/odoo/tasks/${taskId}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Unable to save this change.");
      setLiveMessage("Saved."); window.setTimeout(() => setLiveMessage(""), 1600);
      await loadOdooData();
    } catch (err) {
      // Roll the optimistic edit back, so the panel never shows a value the server refused.
      setTaskEdits((current) => {
        const next = { ...current };
        if (prev) next[taskId] = prev; else delete next[taskId];
        saveJsonList(STORAGE_KEYS.taskEdits, next);
        return next;
      });
      setLiveMessage(err.message); window.setTimeout(() => setLiveMessage(""), 3200);
    }
  }

  // F2 — remove an uploaded document. The server decides who may: staff with write authority on the task,
  // or the client for a file they uploaded while the task is still open.
  async function deleteTaskDocument(taskId, attachmentId, name) {
    try {
      const res = await fetch(`/integrations/odoo/attachments/${attachmentId}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Unable to delete this document.");
      setLiveTaskEvidence((e) => ({ ...e, attachments: (data.attachments || e.attachments.filter((a) => a.id !== attachmentId)) }));
      setLiveMessage(`Removed ${name}.`); window.setTimeout(() => setLiveMessage(""), 2200);
      await loadTaskEvidence(taskId);
    } catch (err) { setLiveMessage(err.message); window.setTimeout(() => setLiveMessage(""), 3200); }
  }

  // F1 — reopen a completed task. Approvers only; the server enforces it.
  async function reopenTask(taskId) {
    try {
      const res = await fetch(`/integrations/odoo/tasks/${taskId}/reopen`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Unable to reopen this task.");
      // UID 1334. The panel renders `selectedTaskDetails`, which spreads the CAPTURED `selectedTask`
      // snapshot (:2560) and not the refreshed `odooData` — so awaiting loadOdooData() alone left the
      // footer showing "Task complete" until the user clicked off the task and back, and a second press
      // of Reopen then 409'd ("already open"), which reads as a broken button.
      //
      // completeSelectedTask does not hit this because it calls setSelectedTask(null) and dismisses the
      // panel outright. Reopen keeps the user on the task, so the snapshot has to be patched. The value
      // written here is the one the route writes (state "01_in_progress"), and the refresh below
      // replaces it with the server's own record a moment later.
      const rid = Number(taskId);
      setOdooData((d) => ({ ...d, tasks: (d.tasks || []).map((t) => (Number(t.id) === rid ? { ...t, state: "01_in_progress" } : t)) }));
      setSelectedTask((prev) => (prev && Number(prev.id) === rid ? { ...prev, state: "01_in_progress" } : prev));
      setLiveMessage("Task reopened."); window.setTimeout(() => setLiveMessage(""), 2200);
      await loadApprovals(); await loadOdooData();
    } catch (err) { setLiveMessage(err.message); window.setTimeout(() => setLiveMessage(""), 3200); }
  }

  function taskHasEvidence(task) {
    const evidence = taskEvidence[task.id] || {};
    return Boolean(String(evidence.message || "").trim() || evidence.fileName);
  }

  // Live evidence: a task is satisfied if Odoo shows ≥1 message OR ≥1 attachment.
  const liveTaskHasEvidence = (liveTaskEvidence.messages || []).some(isWorkUpdateMsg) || (liveTaskEvidence.attachments?.length || 0) > 0;

  useEffect(() => {
    if (selectedTask?.id) {
      setTaskMessageDraft("");
      setLiveTaskEvidence({ messages: [], attachments: [] });
      loadTaskEvidence(selectedTask.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTask?.id]);

  // Poll notifications for the bell (skip client role — they use the portal).
  useEffect(() => {
    if (currentUser.roleKey === "client") return;
    loadNotifications();
    const id = window.setInterval(loadNotifications, 60000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser.roleKey]);

  // The portal's shared-updates loader moved into PortalView (Phase 3 view #6) with the atom it
  // writes. It becomes a mount effect there: App's version force-cleared portalUpdates whenever
  // activePage left "portal", which is exactly what the view's unmount now does.

  function addQuickProject(event) {
    event.preventDefault();
    if (!canAdminEditTasks) {
      setLiveMessage(permissionTooltip);
      window.setTimeout(() => setLiveMessage(""), 2200);
      return;
    }
    if (!quickProjectForm.name.trim()) return;
    const manager = companyOdooData.users.find((user) => user.name === quickProjectForm.manager);
    const project = {
      id: `local-project-${Date.now()}`,
      name: quickProjectForm.name.trim(),
      partner: quickProjectForm.partner.trim(),
      userId: manager?.id || currentUser.odooId || null,
      user: quickProjectForm.manager || currentUser.name,
      dateStart: quickProjectForm.dateStart,
      dateEnd: quickProjectForm.dateEnd,
      taskCount: 0,
      active: true,
      localOnly: true
    };
    setOdooData((current) => ({ ...current, projects: [project, ...current.projects] }));
    setSelectedProjectId(project.id);
    setQuickProjectForm(initialQuickProjectForm);
    setLiveMessage("Project added locally.");
    window.setTimeout(() => setLiveMessage(""), 2200);
  }

  function addQuickTask(event) {
    event.preventDefault();
    if (!canAdminEditTasks) {
      setLiveMessage(permissionTooltip);
      window.setTimeout(() => setLiveMessage(""), 2200);
      return;
    }
    if (!quickTaskForm.name.trim() || !quickTaskForm.projectId) return;
    const project = companyOdooData.projects.find((item) => String(item.id) === String(quickTaskForm.projectId));
    const assignee = companyOdooData.users.find((user) => String(user.id) === String(quickTaskForm.assigneeId));
    const task = {
      id: `local-task-${Date.now()}`,
      name: quickTaskForm.name.trim(),
      project: project?.name || "",
      projectId: project?.id || quickTaskForm.projectId,
      assignees: assignee ? [assignee.id] : [],
      deadline: quickTaskForm.deadline,
      stage: taskStageOptions[0] || "New",
      priority: quickTaskForm.priority,
      childIds: [],
      localOnly: true
    };
    setOdooData((current) => ({
      ...current,
      tasks: [task, ...current.tasks],
      projects: current.projects.map((item) => String(item.id) === String(task.projectId)
        ? { ...item, taskCount: Number(item.taskCount || 0) + 1 }
        : item)
    }));
    setQuickTaskForm({ ...initialQuickTaskForm, projectId: String(task.projectId) });
    setLiveMessage("Task added locally.");
    window.setTimeout(() => setLiveMessage(""), 2200);
  }

  async function retryDataLoad() {
    setSystemsRetrying(true);
    try {
      await refreshDashboard();
      setLiveMessage("Data refresh completed.");
    } catch {
      setLiveMessage("Refresh failed. Please try again.");
    } finally {
      window.setTimeout(() => setLiveMessage(""), 2200);
      setSystemsRetrying(false);
    }
  }

  // visibleConnectedSystems + hasSystemErrors moved into SettingsView (Phase 3 view #8) — both were
  // settings-only. They derive from the `connectedSystems` lib constant plus odooStatus, and the
  // un-memoized .map() is harmless there because it is computed inside the view rather than passed
  // to one (passed, it would have been memo theatre and needed a Rule 5 memoization first).
  const odooError = formatOdooErrorBanner(odooErrors);
  const odooWarningSectionSet = new Set(odooWarningSections(odooErrors));
  const invoicesReadBlocked = odooWarningSectionSet.has("invoices");
  // R-3d (UID 1274) — the picker is scoped to the SELECTED TASK'S OWN PROJECT.
  //
  // It used to build a deduped union of stage names across EVERY project, while the server resolves a
  // stage name within the task's own project and 404s otherwise. So the control offered options it would
  // always refuse — the inverse of this branch's usual failure, the UI looser than the server rather than
  // the server tighter than needed, but the same root cause: written against the field rather than what
  // the field can validly hold in context.
  //
  // The fallback list stays unscoped: it is a static set used only when Odoo returned no stages at all,
  // where there is no project association to filter on.
  const stageOptionsFor = (projectId) => {
    const live = odooData.taskStages || [];
    if (!live.length) return projectKanbanStages.slice();
    const pid = Number(projectId);
    // Rows carry projectIds since R-3d. A row without them (an older payload) is not assumed to belong to
    // this project — showing an option the server will refuse is the defect being fixed.
    const mine = Number.isFinite(pid) && pid
      ? live.filter((st) => (st.projectIds || []).map(Number).includes(pid))
      : [];
    return mine
      .slice()
      .sort((a, b) => Number(a.sequence || 0) - Number(b.sequence || 0))
      .map((stage) => stage.name)
      .filter((name, index, arr) => arr.indexOf(name) === index);
  };
  // Kept for the callers that have no task in hand (quick-task creation seeds the first stage name).
  const taskStageOptions = (odooData.taskStages.length ? odooData.taskStages : projectKanbanStages.map((name, index) => ({ id: name, name, sequence: index })))
    .slice()
    .sort((a, b) => Number(a.sequence || 0) - Number(b.sequence || 0))
    .map((stage) => stage.name)
    .filter((name, index, arr) => arr.indexOf(name) === index); // dedupe: Odoo returns one stage record per project, so names repeat — keep unique names for stable keys/options
  // ── The projectsWithTasks derivation chain — memoized end-to-end (Phase 3 Rule 5) ──
  // Chain: odooData -> coTasks/coProjects -> editedOdooTasks -> scopedOdooTasks -> scopedOdooProjects
  //        -> projectsWithTasks. Each link was a bare .map()/.filter(), i.e. a NEW array reference on
  // every App render, so every downstream link was unstable too. `projectsWithTasks` alone has ~29
  // references across dashboard/projects/insights/closings/email/portal, and the extracted views take
  // it as a prop — an unstable prop makes React.memo dead weight (Rule 3: "memo theatre").
  //
  // These hooks sit ABOVE App's `if (loading)` early return at ~2500 — verified. A hook below a
  // conditional return changes the hook order when the condition flips and unmounts the tree; that is
  // exactly what blanked the app at 32aabe5.
  //
  // Deps are the FULL closure of each expression. A missing dep here does not cause an extra render —
  // it silently serves STALE DATA (an edited task keeps showing its old values), which no render-count
  // check can see. Hence the data-freshness proof in docs/phase3-rule5-memoization-evidence.md.
  const editedOdooTasks = useMemo(
    () => coTasks.map((task) => ({ ...task, ...(taskEdits[task.id] || {}) })),
    [coTasks, taskEdits]
  );
  const currentOdooUserId = currentUser.odooId ? Number(currentUser.odooId) : null;
  const isPartnerRole = ["ceo", "coo", "cfo", "hr_head"].includes(currentUser.roleKey);
  const isEmployeeDashboard = currentUser.roleKey === "odoo_user" || currentUser.roleKey === "employee";
  // ── VISIBILITY IS NOW ENFORCED SERVER-SIDE (RBAC Stage 1) ──────────────────────────────────────
  // What stood here was the whole bug: a hardcoded two-role check —
  //   isEmployeeDashboard = roleKey === "odoo_user" || roleKey === "employee"
  // — that narrowed the list in the BROWSER. Every other role, senior included, hit the else-branch
  // and got `coProjects` whole, which is why a senior saw all seven projects. It also could not have
  // been a security control at any point: the server had already shipped the firm-wide payload, so the
  // rows were on the wire regardless of what was rendered.
  //
  // /data now returns only the projects and tasks this caller may see, so these links are pass-through.
  // Re-narrowing here would be WRONG, not merely redundant: model §2 gives an employee ALL tasks in a
  // project they are on (they simply cannot act on the others), and the old filter cut that down to
  // their own tasks — the opposite of the approved model.
  //
  // "Is this task MINE" is a genuinely different question from "may I see it", and it still has real
  // consumers (the My Tasks tiles, highlighting). It keeps its own predicate rather than riding on a
  // visibility flag, which is how the two got conflated in the first place.
  const assignedToMe = (task) => Boolean(currentOdooUserId) && (task.assignees || []).map(Number).includes(currentOdooUserId);
  const scopedOdooTasks = editedOdooTasks;   // server-scoped; editedOdooTasks is already memoized
  const scopedOdooProjects = coProjects;     // server-scoped
  const myOdooTasks = useMemo(
    () => editedOdooTasks.filter(assignedToMe),
    [editedOdooTasks, currentOdooUserId]
  );
  const projectsWithTasks = useMemo(
    () => scopedOdooProjects.map((project) => {
      const projectTasks = editedOdooTasks.filter((task) => task.projectId === project.id || task.project === project.name);
      // UID 1255 — done-ness through the shared predicate, so a CLIENT's progress bar uses the server's
      // state-derived flag and agrees with their timeline, instead of this stage-NAME test that disagreed.
      // Staff rows have no flag and take the identical old branch, so staff progress is unchanged.
      const doneTasks = projectTasks.filter(isTaskDone).length;
      const totalTasks = projectTasks.length || Number(project.taskCount || 0);
      return {
        ...project,
        tasks: projectTasks,
        progress: totalTasks ? Math.round((doneTasks / totalTasks) * 100) : 0,
        totalTasks
      };
    }),
    [scopedOdooProjects, editedOdooTasks]
  );
  // UID 1255 — the app-wide active/done predicate now lives in ./lib/taskStatus and prefers the server's
  // `done` flag (client rows) before the state-or-stage-name fallback (staff rows). Kept as a named local
  // so the ~30 call sites and the ActionsContext passthrough are untouched.
  const isActiveOdooTask = isTaskActive;
  // Shared "staging block": group tasks by their stage → an .acc-stage section each (name + progress + rows).
  // Reused by the Projects detail (Task 2) and, with reverse:true, by the Closings drill (Task 3). `renderRow(task)` renders one row.
  const renderStageGroups = (tasks, renderRow, { reverse = false } = {}) => {
    const order = []; const byStage = {};
    // Sort by task id (creation order = template/stage order) so stage order is deterministic regardless of the caller's array order; then reverse if asked.
    [...(tasks || [])].sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0)).forEach((t) => { const s = t.stage || "No stage"; if (!byStage[s]) { byStage[s] = []; order.push(s); } byStage[s].push(t); });
    const stages = reverse ? [...order].reverse() : order;
    return stages.map((stage) => {
      const list = byStage[stage];
      const done = list.filter((t) => !isActiveOdooTask(t)).length;
      const pct = list.length ? Math.round((done / list.length) * 100) : 0;
      return (
        <section className="acc-stage" key={stage}>
          <div className="acc-stage-head">
            <span className="acc-stage-name">{stage}</span>
            <span className="acc-stage-count">{done}/{list.length}</span>
            <div className="acc-stage-bar"><div className="acc-stage-fill" style={{ width: `${pct}%` }} /></div>
          </div>
          <div>{list.map(renderRow)}</div>
        </section>
      );
    });
  };

  // ── Workstream D: client-level aggregation for Progress + Insights + Portal ──
  const todayStr = new Date().toISOString().slice(0, 10);
  const clientNameOf = (p) => {
    if (p.partner) return p.partner;
    const match = String(p.name || "").match(/^(.+?)\s*[-–—]\s*.+$/);
    return match ? match[1].trim() : (p.name || "Other");
  };
  const serviceNameOf = (p) => {
    const match = String(p.name || "").match(/^.+?\s*[-–—]\s*(.+)$/);
    return match ? match[1].trim() : (p.name || "Service");
  };
  // SECOND refresh of the actions impl (§2's latest-ref pattern is built for exactly this: the impl
  // is refreshed each render; the `actions` façade is still built once, so its identity never changes
  // and consumers never re-render because of it).
  //
  // Why it cannot go in the first assignment above: isActiveOdooTask / clientNameOf / serviceNameOf
  // are `const` arrows declared HERE, ~1500 lines BELOW it. `actionsImpl.current = {...}` executes
  // during render, so naming them up there would read them in the temporal dead zone and throw a
  // ReferenceError — a blank screen a green build cannot catch (the 32aabe5 class). loadOdooData and
  // formatDate are hoisted `function` declarations, which is why they are safe up there.
  actionsImpl.current = { ...actionsImpl.current, clientNameOf, serviceNameOf, isActiveOdooTask, renderStageGroups, canApproveTaskId, openApp, persistDashCards, moveDashPanel, resetDashCards };

  // Projects grouped by client → services with progress (feeds Manager grid + Client portal)
    // Memoized (Rule 5) — the THIRD cross-view derived value, and the last of the memoization debt the
  // mid-tier map predicted. Read by BOTH dashboard and insights, so neither could be React.memo'd
  // while this returned a fresh array every render.
  //
  // Deps are the full closure. clientNameOf / isActiveOdooTask / serviceNameOf are PURE helpers with
  // no state closure, so they are deliberately excluded (new identity every render; fixed behaviour).
  // todayStr IS included: the body compares deadlines against it, and it is a STRING — stable by
  // value AND it rolls over at the date change, so the memo recomputes exactly when the clock would
  // have changed the answer. That is the closingMatrix midnight lesson, applied.
const clientProgressGroups = useMemo(() => {
    const map = {};
    projectsWithTasks.forEach((project) => {
      const client = clientNameOf(project);
      if (!map[client]) map[client] = { client, projects: [], totalTasks: 0, doneTasks: 0, overdueCount: 0, nextDeadline: null };
      const done = project.tasks.filter((t) => !isActiveOdooTask(t)).length;
      const overdue = project.tasks.filter((t) => isActiveOdooTask(t) && t.deadline && String(t.deadline).slice(0, 10) < todayStr).length;
      const deadlines = project.tasks.map((t) => t.deadline).filter(Boolean).sort();
      map[client].projects.push({ ...project, service: serviceNameOf(project), done, overdue, total: project.totalTasks });
      map[client].totalTasks += project.totalTasks;
      map[client].doneTasks += done;
      map[client].overdueCount += overdue;
      if (deadlines.length && (!map[client].nextDeadline || deadlines[0] < map[client].nextDeadline)) map[client].nextDeadline = deadlines[0];
    });
    return Object.values(map)
      .map((g) => ({ ...g, progress: g.totalTasks ? Math.round((g.doneTasks / g.totalTasks) * 100) : 0 }))
      .sort((a, b) => a.client.localeCompare(b.client));
  }, [projectsWithTasks, todayStr]);
  // ── Monthly Closing Tracker: engagements × months matrix (Phase 3) ──
  // Rows come from the engagement store (authoritative client/service/term); per-cell status is
  // derived from each month's milestone (odooData.milestones) + that milestone's tasks (milestone_id).
  // Memoized (Phase 3 Rule 5) — the SECOND cross-view derived value, and the one the mid-tier map
  // predicted: closingMatrix is read by BOTH the closings view (:4527-4595) and the portal view
  // (:4482, :4491), so PortalView cannot be React.memo'd while this returns a fresh object every
  // render (Rule 3: memo theatre). Cheap now that editedOdooTasks is itself memoized.
  //
  // Deps are the full closure: odooData (.milestones), editedOdooTasks, engagements, currentCompany,
  // todayStr. Note todayStr (:2243) is a STRING, so it is stable by value AND it rolls over at
  // midnight — which is what keeps the internal `new Date()`/curYm honest: a memo keyed only on
  // object identity would freeze curYm for the whole session. Above App's `if (loading)` early return
  // at ~:2540 (hook legality — the 32aabe5 class). See docs/phase3-rule5-closingmatrix-evidence.md.
  const closingMatrix = useMemo(() => {
    const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const nowD = new Date();
    const curYm = `${nowD.getFullYear()}-${String(nowD.getMonth() + 1).padStart(2, "0")}`;
    const parsePeriod = (name) => { const m = /^([A-Za-z]{3,})\s+(\d{4})/.exec(name || ""); if (!m) return null; const i = MONTHS.findIndex((x) => x.toLowerCase() === m[1].slice(0, 3).toLowerCase()); return i < 0 ? null : `${m[2]}-${String(i + 1).padStart(2, "0")}`; };
    const msByProject = {};
    (companyOdooData.milestones || []).forEach((ms) => { const p = parsePeriod(ms.name); if (!p) return; (msByProject[ms.projectId] = msByProject[ms.projectId] || {})[p] = ms; });
    const tasksByMs = {};
    editedOdooTasks.forEach((t) => { if (t.milestoneId) (tasksByMs[t.milestoneId] = tasksByMs[t.milestoneId] || []).push(t); });
    const visible = companyEngagements.filter((e) => e.status !== "pending" && e.type !== "one_time");
    const periodSet = new Set();
    const rows = visible.map((e) => {
      const periods = Array.isArray(e.periods) ? e.periods : [];
      const cells = {};
      periods.forEach((p) => {
        periodSet.add(p);
        const ms = (msByProject[e.projectId] || {})[p] || null;
        const tasks = ms ? (tasksByMs[ms.id] || []) : [];
        const total = tasks.length;
        const done = tasks.filter((t) => !isActiveOdooTask(t)).length;
        const dl = ms && ms.deadline ? String(ms.deadline).slice(0, 10) : null;
        const overdue = Boolean(dl && dl < todayStr && !(ms && ms.isReached) && total > 0 && done < total);
        let status;
        if (ms && ms.isReached) status = "closed";
        else if (!ms || total === 0) status = p > curYm ? "scheduled" : "pending";
        else if (done === total) status = "ready";
        else if (overdue) status = "overdue";
        else if (done > 0) status = "in_progress";
        else status = "not_started";
        cells[p] = { status, total, done, progress: total ? Math.round((done / total) * 100) : 0, milestone: ms, deadline: dl };
      });
      return { ...e, cells };
    });
    const columns = Array.from(periodSet).sort();
    const byClient = {};
    rows.forEach((r) => { (byClient[r.clientName] = byClient[r.clientName] || []).push(r); });
    const groups = Object.keys(byClient).sort().map((client) => ({ client, engagements: byClient[client] }));
    const curCells = rows.map((r) => r.cells[curYm]).filter(Boolean);
    const kpi = {
      label: `${MONTHS[Number(curYm.slice(5, 7)) - 1]} ${curYm.slice(0, 4)}`,
      total: curCells.length,
      closed: curCells.filter((c) => c.status === "closed").length,
      ready: curCells.filter((c) => c.status === "ready").length,
      inProgress: curCells.filter((c) => ["in_progress", "not_started"].includes(c.status)).length,
      overdue: rows.reduce((n, r) => n + Object.values(r.cells).filter((c) => c.status === "overdue").length, 0)
    };
    return { MONTHS, curYm, columns, groups, rows, kpi };
  }, [companyOdooData, editedOdooTasks, companyEngagements, currentCompany, todayStr]);
  // colLabel moved into ClosingsView (Phase 3 view #7) — closings-only, and a pure function of
  // closingMatrix, which the view receives as a prop.
    // Memoized (Rule 5) — dashboard prop. isActiveOdooTask is a PURE helper (no state closure), so it
  // is deliberately NOT a dep: it is a new identity every render and including it would defeat the
  // memo, while its behaviour cannot change. Same precedent as inCompany / taskAssignedToCurrentUser.
const activeScopedTasks = useMemo(() => (scopedOdooTasks.filter(isActiveOdooTask)), [scopedOdooTasks]);
  const assignedEmailItems = (emailMode === "live" ? liveEmails : emailItems).filter((email) => {
    if (!isEmployeeDashboard) return true;
    // R-1 (UID 1345): same rule as displayedEmailItems, from the same function — see emailVisibility.js.
    const visibleProjectNames = projectsWithTasks.map((project) => String(project.name || "").toLowerCase());
    return emailMatchesUser(email, currentUser, visibleProjectNames);
  });
  const totalInvoiceAmount = coInvoices.reduce((s, inv) => s + Number(inv.amountTotal || 0), 0);

  const roleKpiMap = {
    ceo: displayedKpis,
    admin: displayedKpis,
    // NOTE: the CFO financial KPI is derived from Odoo invoices as an interim source (round 7 removed the two
    // old-CRM revenue tiles with their data source).
    // These will be wired to QuickBooks once that integration is live (the user is connecting the CFO via QuickBooks later).
    cfo: [
      { label: "Total Invoices", value: totalInvoiceAmount.toLocaleString() + " LE", trend: `${coInvoices.length} records` }
    ],
    coo: [
      { label: "Active Projects", value: projectsWithTasks.length, trend: "In Odoo" },
      { label: "Active Tasks", value: activeScopedTasks.length, trend: "Not completed" },
      { label: "Email Items", value: emailItems.length, trend: "Inbox" }
    ],
    hr_head: [
      { label: "Team Projects", value: projectsWithTasks.length, trend: "Active" },
      { label: "All Tasks", value: editedOdooTasks.length, trend: "All records" },
      { label: "Open Tasks", value: activeScopedTasks.length, trend: "Not done" },
      { label: "Client Emails", value: emailItems.length, trend: "Communications" }
    ],
    odoo_user: [
      { label: "My Projects", value: projectsWithTasks.length, trend: "Assigned in Odoo" },
      // These two say "My", so they count tasks ASSIGNED to the caller. They used to read
      // scopedOdooTasks, which was only ever "mine" as a side effect of the visibility filter also
      // being an assignment filter. Now that the server decides visibility, "mine" needs saying.
      { label: "My Tasks", value: myOdooTasks.length, trend: "Assigned to me" },
      // Chain-dead scaffolding (see the customKpis note above): on revival for QuickBooks/CFO, classify with the
      // canonical isActiveOdooTask here — this stage-only test under-counts done/cancelled (its rendered equivalents already use it).
      { label: "Open Tasks", value: myOdooTasks.filter((task) => !/done|closed|complete/i.test(task.stage || "")).length, trend: "Not completed" },
      { label: "My Emails", value: assignedEmailItems.length, trend: "Assigned email work" }
    ]
  };
  const employeeDisplayedKpis = roleKpiMap[currentUser.roleKey] || displayedKpis;
  const selectedTaskDetails = selectedTask ? { ...selectedTask, ...(taskEdits[selectedTask.id] || {}) } : null;
  // A user may write to (message/upload/complete) a task only if they're a manager/admin or
  // it's assigned to them. Everyone with access can still VIEW the task and its progress.
  // R-23 / UID 1527 — the rule now lives in one place (permissions.mayActOnTask) and mirrors the
  // server's actorTaskWriteDenial. This expression was already the same shape; ProjectsView carried a
  // second and third copy keyed on a CAPABILITY instead, which is what disagreed with the server.
  const canActOnSelectedTask = Boolean(selectedTaskDetails)
    && mayActOnTask(currentUser, selectedTaskDetails, { canAssignEmployees });
  const selectedTaskProject = selectedTaskDetails && (companyOdooData.projects || []).find((project) => Number(project.id) === Number(selectedTaskDetails.projectId));
  const ownsSelectedTaskProject = Boolean(selectedTaskProject && Number(currentUser.odooId) > 0
    && Number(selectedTaskProject.userId) === Number(currentUser.odooId));
  const canScheduleSelectedTask = ownsSelectedTaskProject && (canAssignEmployees || canEditTaskDeadline || canEditTaskPriority);
  const selectedTaskIsDone = Boolean(selectedTaskDetails) && (
    ["1_done", "1_canceled"].includes(selectedTaskDetails.state) ||
    /done|closed|complete|cancel/i.test(String(selectedTaskDetails.stage || ""))
  );
  // Split the task's message thread: Chatter (💬 chat) vs Activity (work updates 📝 + system/log notes).
  const taskChatMessages = (liveTaskEvidence.messages || []).filter(isChatterMsg);
  const taskActivityMessages = (liveTaskEvidence.messages || []).filter((m) => !isChatterMsg(m));
  // Activity panel — work updates, document uploads, and the system/log feed. Posting here does NOT complete the task.
  const renderTaskActivityPane = () => (
    <div className="task-pane">
      <div className="task-pane-head"><strong><ClipboardList size={14} aria-hidden="true" />Activity</strong><span>Work updates &amp; documents — logged progress, not completion</span></div>
      {canActOnSelectedTask && !selectedTaskIsDone && (
        <div className="task-composer-block">
          <label className="task-composer-wrap">
            <span className="task-composer-label">Post an update</span>
            <textarea value={taskUpdateDraft} onChange={(e) => setTaskUpdateDraft(e.target.value)} placeholder="Log progress, a blocker, or what was done…" />
          </label>
          <div className="task-evidence-actions">
            <button type="button" className="secondary-action" onClick={postTaskUpdate} disabled={taskActionBusy || !taskUpdateDraft.trim()}>{taskActionBusy ? "Working…" : "Post update"}</button>
            <label className="task-upload-btn"><Paperclip size={14} aria-hidden="true" />Upload document<input type="file" style={{ display: "none" }} onChange={(event) => { const file = event.target.files?.[0]; if (file) uploadTaskDocument(file); event.target.value = ""; }} /></label>
          </div>
        </div>
      )}
      {!canActOnSelectedTask && <p className="task-readonly-note"><Eye size={14} aria-hidden="true" />View only — only the assigned employee or a manager can post updates or upload documents.</p>}
      <div className="task-evidence-feed">
        {taskEvidenceLoading && <p className="task-evidence-loading">Loading…</p>}
        {!taskEvidenceLoading && liveTaskEvidence.attachments.length > 0 && (
          <div className="task-evidence-group">
            <span className="task-evidence-group-title"><Paperclip size={12} aria-hidden="true" />Documents ({liveTaskEvidence.attachments.length})</span>
            {/* F2: each document carries a remove control for callers who may act on the task. The
                server is the authority — it refuses a client's attempt on someone else's file, or on any
                file once the task is confirmed — so this only has to offer the action, not adjudicate it. */}
            {liveTaskEvidence.attachments.map((att) => (
              <span key={att.id} className="task-file-chip-wrap">
                <a className="task-file-chip" href={att.url} target="_blank" rel="noreferrer">{att.name}</a>
                {canActOnSelectedTask && !selectedTaskIsDone && (
                  <button type="button" className="task-file-del" title={`Remove ${att.name}`} aria-label={`Remove ${att.name}`}
                    onClick={() => setConfirmDeleteDoc({ taskId: selectedTask.id, id: att.id, name: att.name })}>
                    <Trash2 size={12} aria-hidden="true" />
                  </button>
                )}
              </span>
            ))}
          </div>
        )}
        {!taskEvidenceLoading && taskActivityMessages.length > 0 && (
          <div className="task-evidence-group">
            <span className="task-evidence-group-title"><FileText size={12} aria-hidden="true" />Updates &amp; log ({taskActivityMessages.length})</span>
            {taskActivityMessages.slice(0, 30).map((msg) => (
              <div key={msg.id} className="chatter-msg">
                <span className="chatter-av" style={{ background: chatAvatar(msg.author), color: chatAvatarInk(msg.author) }}>{chatInitials(msg.author)}</span>
                <div className="chatter-body">
                  <div className="chatter-meta"><strong>{msg.author}</strong>{msg.date && <span>{relTime(msg.date)}</span>}</div>
                  <div className="chatter-text">{renderMentions(stripMsgMarker(msg.body), mentionNames)}</div>
                </div>
              </div>
            ))}
          </div>
        )}
        {!taskEvidenceLoading && liveTaskEvidence.attachments.length === 0 && taskActivityMessages.length === 0 && (<p className="task-evidence-empty">No updates or documents yet.</p>)}
      </div>
    </div>
  );
  // Chatter panel — purely the team chat, with @mentions.
  const renderTaskChatterPane = () => (
    <div className="task-pane">
      <div className="task-pane-head"><strong><MessageSquare size={14} aria-hidden="true" />Chatter</strong><span>Team chat — @mention a teammate</span></div>
      {canActOnSelectedTask && !selectedTaskIsDone && (
        <div className="task-composer-block">
          <label className="task-composer-wrap">
            <span className="task-composer-label">Message <span className="task-composer-hint">type @ to mention a teammate</span></span>
            <textarea id="task-composer" value={taskMessageDraft} onChange={onComposerChange} onBlur={() => window.setTimeout(() => setMention(null), 150)} placeholder="Write a message or @mention a teammate" />
            {mention && mentionCandidates.length > 0 && (
              <div className="mention-pop">
                {mentionCandidates.map((n) => (<button type="button" key={n} className="mention-item" onMouseDown={(e) => { e.preventDefault(); insertMention(n); }}><span className="mention-av" style={{ background: chatAvatar(n), color: chatAvatarInk(n) }}>{chatInitials(n)}</span>{n}</button>))}
              </div>
            )}
          </label>
          <div className="task-evidence-actions">
            <button type="button" className="secondary-action" onClick={postTaskMessage} disabled={taskActionBusy || !taskMessageDraft.trim()}>{taskActionBusy ? "Working…" : "Send message"}</button>
          </div>
        </div>
      )}
      {!canActOnSelectedTask && <p className="task-readonly-note"><Eye size={14} aria-hidden="true" />View only — you can read the discussion but not post.</p>}
      <div className="task-evidence-feed">
        {taskEvidenceLoading && <p className="task-evidence-loading">Loading…</p>}
        {!taskEvidenceLoading && taskChatMessages.length > 0 ? (
          <div className="task-evidence-group">
            {taskChatMessages.slice(0, 40).map((msg) => (
              <div key={msg.id} className="chatter-msg">
                <span className="chatter-av" style={{ background: chatAvatar(msg.author), color: chatAvatarInk(msg.author) }}>{chatInitials(msg.author)}</span>
                <div className="chatter-body">
                  <div className="chatter-meta"><strong>{msg.author}</strong>{msg.date && <span>{relTime(msg.date)}</span>}</div>
                  <div className="chatter-text">{renderMentions(stripMsgMarker(msg.body), mentionNames)}</div>
                </div>
              </div>
            ))}
          </div>
        ) : (!taskEvidenceLoading && <p className="task-evidence-empty">No chat yet — start the conversation.</p>)}
      </div>
    </div>
  );

  function odooUserFor(userId) {
    return companyOdooData.users.find((user) => Number(user.id) === Number(userId));
  }

  function getInsightTicketDetails(insight) {
    const clientName =
      insight.body.match(/^(.+?) (is missing|has a pending|has)/)?.[1] ||
      "Client";
    const issue = insight.type === "audit_missing_documents" ? "Collect missing documents" : insight.title;

    return {
      clientName,
      title: `${issue} - ${clientName}`,
      assignedTo: insight.assignedTo || audit?.lead || contract?.owner || "Current User",
      dueDate: audit?.dueDate || contract?.expectedClose || new Date().toISOString().slice(0, 10)
    };
  }

  function incrementTicketKpis(kpis) {
    return kpis.map((kpi) => {
      if (kpi.label === "Pending Tasks" || kpi.label === "Open Issues") {
        const numericValue = Number(kpi.value);
        return Number.isNaN(numericValue) ? kpi : { ...kpi, value: numericValue + 1 };
      }

      return kpi;
    });
  }

  if (loading) {
    return (
      <div className="boot">
        <div className="loading-shell" aria-live="polite" aria-busy="true">
          <div className="skeleton-line large" />
          <div className="skeleton-grid">
            {Array.from({ length: 6 }).map((_, index) => (
              <div className="skeleton-card" key={index} />
            ))}
          </div>
          <div className="skeleton-panel" />
        </div>
      </div>
    );
  }

  return (
    <ActionsContext.Provider value={actions}>
    <div className={`app-shell${sidebarCollapsed ? " sidebar-collapsed" : ""}${justSignedIn ? " intro-reveal" : ""}`}>
      {/* LOCAL-DEV-ONLY persona switcher — preview any role's dashboard so role-gated surfaces can be
          eyeballed. Guarded by DEV_PERSONA (dev build AND localhost). It does NOT compile out of this
          project's builds — `.env` sets NODE_ENV=development, so `vite build` emits a dev bundle and the
          strings ship; the localhost condition is what keeps it off deployed hosts. */}
      {DEV_PERSONA && (
        <div
          role="region"
          aria-label="Developer role preview"
          style={{
            position: "fixed", bottom: 12, left: 12, zIndex: 99999,
            display: "flex", alignItems: "center", gap: 8,
            padding: "6px 10px", borderRadius: 8,
            background: devRoleOverride ? "#7c2d92" : "rgba(17,17,24,0.92)",
            color: "#fff", font: "600 12px/1.2 system-ui, -apple-system, sans-serif",
            border: "1px dashed #d946ef", boxShadow: "0 6px 18px rgba(0,0,0,0.4)"
          }}
        >
          <span title="Dev-only: preview the dashboard as another role. Not present in production builds." style={{ letterSpacing: 0.3, whiteSpace: "nowrap" }}>
            <FlaskConical size={13} aria-hidden="true" /> View&nbsp;as
          </span>
          <select
            aria-label="Preview dashboard as role"
            value={devRoleOverride}
            onChange={(e) => applyDevRole(e.target.value)}
            style={{ font: "inherit", color: "#111", background: "#fff", borderRadius: 5, padding: "3px 6px", border: "none", cursor: "pointer" }}
          >
            <option value="">signed-in · {baseUser.roleKey || "—"}</option>
            {DEV_ROLE_OPTIONS.map((o) => (
              <option key={o.roleKey} value={o.roleKey}>{o.role} · {o.roleKey}</option>
            ))}
          </select>
          {devRoleOverride && (
            <button
              type="button"
              onClick={() => applyDevRole("")}
              title="Reset to the signed-in account"
              style={{ font: "inherit", cursor: "pointer", background: "transparent", color: "#fff", border: "1px solid rgba(255,255,255,0.55)", borderRadius: 5, padding: "3px 7px" }}
            >
              Reset
            </button>
          )}
        </div>
      )}
      {/* Legacy in-app auth overlay — superseded by the AuthGate wrapper; never rendered while authenticated. */}
      {!authAccount && authView && (
        <div className="auth-screen">
          <div className="auth-card">
            <div className="auth-brand"><span className="auth-logo">KOZMAN <b>&amp; Co.</b></span><span className="auth-sub">Audit &amp; Advisory</span></div>
            {authView === "signup" && (
              inviteData && inviteData.error ? (
                <div className="auth-body">
                  <h2>Invitation problem</h2>
                  <p className="auth-error">{inviteData.error}</p>
                  <button type="button" className="primary-action auth-submit" onClick={() => setAuthView("signin")}>Go to sign in</button>
                </div>
              ) : !inviteData ? (
                <div className="auth-body"><p className="auth-muted">Loading your invitation…</p></div>
              ) : (
                <div className="auth-body">
                  <p className="eyebrow">Welcome aboard</p>
                  <h2>Set up your account</h2>
                  <p className="auth-muted">You were invited by your team. Confirm your details and choose a password.</p>
                  <div className="auth-prefill">
                    <div><span>Name</span><strong>{inviteData.name}</strong></div>
                    <div><span>Email</span><strong>{inviteData.email}</strong></div>
                    <div><span>Role</span><strong>{inviteData.role}</strong></div>
                  </div>
                  <label className="auth-field">Password<input type="password" value={authPw} onChange={(e) => setAuthPw(e.target.value)} placeholder={PASSWORD_RULE_HINT} /></label>
                  <label className="auth-field">Confirm password<input type="password" value={authPw2} onChange={(e) => setAuthPw2(e.target.value)} placeholder="Re-enter password" /></label>
                  {authError && <p className="auth-error">{authError}</p>}
                  <button type="button" className="primary-action auth-submit" disabled={authBusy} onClick={completeSignup}>{authBusy ? "Creating…" : "Create account"}</button>
                </div>
              )
            )}
            {authView === "signin" && (
              <div className="auth-body">
                {signinUser ? (
                  <>
                    <p className="eyebrow">You're all set</p>
                    <h2>Welcome, {signinUser.name}</h2>
                    <p className="auth-muted">Signed in as {signinUser.role}.</p>
                    <button type="button" className="primary-action auth-submit" onClick={enterDashboard}>Enter dashboard →</button>
                  </>
                ) : (
                  <>
                    <p className="eyebrow">Sign in</p>
                    <h2>Welcome back</h2>
                    <p className="auth-muted">Sign in with your email and the password you just created.</p>
                    <label className="auth-field">Email<input type="email" value={signinEmail} onChange={(e) => setSigninEmail(e.target.value)} placeholder="you@faroukkozman.net" /></label>
                    <label className="auth-field">Password<input type="password" value={signinPw} onChange={(e) => setSigninPw(e.target.value)} placeholder="Your password" /></label>
                    {signinError && <p className="auth-error">{signinError}</p>}
                    <button type="button" className="primary-action auth-submit" disabled={authBusy} onClick={doSignin}>{authBusy ? "Signing in…" : "Sign in"}</button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}
      <div className="sr-only" role="status" aria-live="polite">
        {liveMessage}
      </div>
      <aside className="sidebar">
        <div className="logoBanner">
          {sidebarCollapsed ? (
            <div className="kozmanLogo kozmanLogo--mini" title={activeBrand} aria-label={activeBrand}>
              <span>{String(activeBrand || "K").charAt(0).toUpperCase()}</span>
            </div>
          ) : (
            <KozmanLogo brandName={activeBrand} />
          )}
        </div>
        {isClientRole ? (
          <nav className="sidebar-nav">
            <div className="nav-group">
              {!sidebarCollapsed && <div className="nav-group-label">Portal</div>}
              <div className="nav-tree">
                {visibleNavItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button className={activePage === item.page ? "nav-item active" : "nav-item"} key={item.label} title={sidebarCollapsed ? item.label : undefined} onClick={() => setActivePage(item.page)}>
                      <Icon size={17} />{!sidebarCollapsed && <span>{item.label}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          </nav>
        ) : (
          <nav className="sidebar-nav">
            {[
              { label: "Main", pages: ["dashboard", CRM_PAGE_KEY, "projects", "closings"] },
              { label: "Intelligence", pages: ["insights", "ai", "email", "todo"] },
              { label: "Admin", pages: ["contacts", "portal", "org", "support", "settings"] },
            ].map((group) => {
              const items = group.pages
                .filter((p) => canAccessPage(currentUser, p))
                .map((p) => brandedPageMeta[p])
                .filter(Boolean);
              if (!items.length) return null;
              return (
                <div className="nav-group" key={group.label}>
                  {!sidebarCollapsed && <div className="nav-group-label">{group.label}</div>}
                  <div className="nav-tree">
                    {items.map((item) => {
                      const Icon = item.icon;
                      return (
                        <button
                          type="button"
                          className={activePage === item.page ? "nav-item active" : "nav-item"}
                          key={item.page}
                          title={sidebarCollapsed ? item.label : undefined}
                          onClick={() => { setActivePage(item.page); setAppMenuOpen(false); }}
                        >
                          {Icon && <Icon size={17} />}
                          {!sidebarCollapsed && <span>{item.label}</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </nav>
        )}
        <div className="sidebar-footer">
          {!sidebarCollapsed && <div className="sidebar-powered">Powered by CogneraX</div>}
          <button
            type="button"
            className="sidebar-collapse-btn"
            onClick={toggleSidebar}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {sidebarCollapsed ? <PanelLeftOpen size={17} /> : <><PanelLeftClose size={17} /><span>Collapse</span></>}
          </button>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="topbar-title-wrap">
            {activePage === "dashboard" ? (
              <>
                <h1>Welcome back, {currentUser.name.split(" ")[0]}</h1>
                <p className="eyebrow">
                  {activeBrand} Workspace · {odooStatus.connected ? "Odoo Live" : "Local Workspace"}
                </p>
              </>
            ) : (
              <>
                <p className="eyebrow">
                  {activeApp && <span className="topcrumb">{activeApp.label}<ChevronRight size={11} /></span>}
                  {activePage === "ai"
                    ? `${activeBrand} AI workspace`
                    : activePage === "settings"
                      ? "Access control"
                      : activePage === "org"
                      ? "People"
                      : activePage === CRM_PAGE_KEY
                        ? CRM_LABELS.eyebrow
                      : activePage === "insights"
                        ? "Analytics"
                      : activePage === "projects"
                        ? "Project management"
                      : activePage === "progress"
                        ? "Delivery progress"
                      : activePage === "contacts"
                        ? "Client directory"
                      : activePage === "portal"
                        ? "Client portal"
                      : activePage === "recurring"
                        ? "Recurring work calendar"
                      : activePage === "email"
                        ? "Email center"
                      : activePage === "todo"
                        ? "Personal task list"
                      : activePage === "support"
                        ? "Employee support"
                      : activePage === "closings"
                        ? "Monthly closings"
                        : "Consultancy operations"}
                </p>
                <h1>
                  {activePage === "ai"
                    ? `${activeBrand} AI chat`
                    : activePage === "settings"
                      ? "Settings"
                      : activePage === "org"
                      ? "Org & Teams"
                      : activePage === CRM_PAGE_KEY
                        ? CRM_LABELS.title
                      : activePage === "insights"
                        ? `${activeBrand} Insights`
                      : activePage === "projects"
                        ? "Project Management"
                      : activePage === "progress"
                        ? "Progress & Insights"
                      : activePage === "contacts"
                        ? "Client Contacts"
                      : activePage === "portal"
                        ? "My Portal"
                      : activePage === "recurring"
                        ? "Recurring Tasks"
                      : activePage === "email"
                        ? "Email Center"
                      : activePage === "todo"
                        ? "Personal To-Do"
                      : activePage === "support"
                        ? "Support Center"
                      : activePage === "closings"
                        ? "Closings"
                        : "Dashboard"}
                </h1>
              </>
            )}
          </div>
          <div className="top-actions">
            {switchableCompanies.length > 1 ? (
              <div className="company-switcher" role="group" aria-label="Switch company">
                {sortedSwitchable.map((co) => (
                  <button type="button" key={co.id} className={currentCompany === co.id ? "active" : ""} onClick={() => setCurrentCompany(co.id)}>{co.name}</button>
                ))}
              </div>
            ) : switchableCompanies.length === 1 ? (
              <div className="company-switcher single" title="You have access to one company"><button type="button" className="active" disabled>{switchableCompanies[0].name}</button></div>
            ) : null}
            <div className="odoo-sync-pill" title={odooStatus.connected ? "Connected to Odoo" : "Odoo not connected"}>
              <span className={`odoo-sync-dot${odooStatus.connected ? " live" : ""}`} aria-hidden="true" />
              <span>{odooStatus.checking ? "Checking Odoo…" : (odooStatus.connected ? "Odoo Synced" : "Odoo Offline")}</span>
            </div>
            <button type="button" className="primary-action top-refresh-btn" onClick={loadOdooData} disabled={odooLoading}>
              <RefreshCw size={14} className={odooLoading ? "spin" : undefined} />
              <span>{odooLoading ? "Syncing…" : "Refresh Odoo"}</span>
            </button>
            <div className="top-search-wrap">
              <div className="top-search-box">
                <Search size={14} className="top-search-ico" aria-hidden="true" />
                <input
                  type="search"
                  value={globalSearch}
                  onFocus={() => setGlobalSearchOpen(true)}
                  onChange={(e) => { setGlobalSearch(e.target.value); setGlobalSearchOpen(true); }}
                  placeholder="Search projects, tasks, clients..."
                  aria-label="Search projects, tasks, clients"
                />
              </div>
              {globalSearchOpen && globalSearch.trim().length > 0 && (() => {
                const q = globalSearch.trim().toLowerCase();
                const matchedProjects = projectsWithTasks.filter((p) => `${p.name || ""} ${p.partner || ""}`.toLowerCase().includes(q)).slice(0, 4);
                const matchedTasks = activeScopedTasks.filter((t) => `${t.name || ""} ${t.project || ""}`.toLowerCase().includes(q)).slice(0, 4);
                const matchedContacts = companyClientContacts.filter((c) => `${c.name || ""} ${c.email || ""} ${c.companyName || ""}`.toLowerCase().includes(q)).slice(0, 3);
                const empty = !matchedProjects.length && !matchedTasks.length && !matchedContacts.length;
                return (
                  <div className="top-search-pop">
                    {empty ? (
                      <div className="top-search-empty">No matches for “{globalSearch.trim()}”.</div>
                    ) : (
                      <>
                        {matchedProjects.length > 0 && (
                          <div className="top-search-sec">
                            <div className="top-search-label">Projects</div>
                            {matchedProjects.map((p) => (
                              <button type="button" className="top-search-row" key={`p-${p.id}`} onClick={() => { setActivePage("projects"); setSelectedClientName(p.partner || p.name || ""); setGlobalSearchOpen(false); }}>
                                <strong>{p.name}</strong>
                                <span>{p.partner || `${p.totalTasks} tasks`}</span>
                              </button>
                            ))}
                          </div>
                        )}
                        {matchedTasks.length > 0 && (
                          <div className="top-search-sec">
                            <div className="top-search-label">Tasks</div>
                            {matchedTasks.map((t) => (
                              <button type="button" className="top-search-row" key={`t-${t.id}`} onClick={() => { setSelectedTask(t); setGlobalSearchOpen(false); }}>
                                <strong>{t.name}</strong>
                                <span>{t.project || "No project"}</span>
                              </button>
                            ))}
                          </div>
                        )}
                        {matchedContacts.length > 0 && (
                          <div className="top-search-sec">
                            <div className="top-search-label">Clients</div>
                            {matchedContacts.map((c, idx) => (
                              <button type="button" className="top-search-row" key={`c-${c.id || idx}`} onClick={() => { setActivePage("contacts"); setContactSearch(c.name || c.email || ""); setGlobalSearchOpen(false); }}>
                                <strong>{c.name}</strong>
                                <span>{c.email || c.companyName || ""}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })()}
            </div>
            {currentUser.roleKey !== "client" && (() => {
              const visibleNotifs = notifications.filter(notifPrefAllows);
              const visibleUnread = visibleNotifs.filter((n) => !n.read).length;
              return (
              <div className="notif-bell-wrap">
                <button
                  type="button"
                  className="notif-bell"
                  aria-label="Notifications"
                  onClick={() => { const next = !notifOpen; setNotifOpen(next); if (next && visibleUnread) markNotificationsRead(); }}
                >
                  <Bell size={18} />
                  {visibleUnread > 0 && <span className="notif-badge">{visibleUnread > 9 ? "9+" : visibleUnread}</span>}
                </button>
                {notifOpen && (
                  <div className="notif-dropdown">
                    <div className="notif-dropdown-head">Notifications</div>
                    {visibleNotifs.length === 0 ? (
                      <p className="notif-empty">{notifications.length ? "No notifications in your enabled categories." : "No notifications yet."}</p>
                    ) : (
                      visibleNotifs.slice(0, 20).map((n) => {
                        const actionable = Boolean(n.taskId) || Boolean(NOTIF_PAGE_BY_TYPE[n.type]);
                        const time = new Date(n.createdAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
                        return actionable ? (
                          <button type="button" className="notif-item clickable" key={n.id} onClick={() => openNotification(n)}>
                            <span className="notif-msg">{n.message}</span>
                            <span className="notif-time">{time}<span className="notif-go">›</span></span>
                          </button>
                        ) : (
                          <div className="notif-item" key={n.id}>
                            <span className="notif-msg">{n.message}</span>
                            <span className="notif-time">{time}</span>
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
              );
              })()}
            <button type="button" className="theme-toggle" aria-pressed={theme === "light"} aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`} title={`Switch to ${theme === "light" ? "dark" : "light"} mode`} onClick={toggleTheme}>
              <Sun size={18} className="tt-ico tt-sun" aria-hidden="true" />
              <Moon size={18} className="tt-ico tt-moon" aria-hidden="true" />
            </button>
            <div className="rbac-switcher" title={`${currentUser.name} — ${currentUser.role}`}>
              <span className="top-avatar" aria-hidden="true">{chatInitials(currentUser.name)}</span>
              <span className="signed-in-as"><strong>{currentUser.name}</strong><small>{currentUser.role}</small></span>
              <button type="button" className="logout-btn" onClick={onLogout} title="Log out" aria-label="Log out">
                <LogOut size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
        </header>

        {inviteModal && (
          <div className="crm-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setInviteModal(null); }}>
            <div className="crm-modal" style={{ width: 600 }}>
              <div className="crm-modal-title"><Mail size={16} aria-hidden="true" />Invite Client — {inviteModal.clientName}</div>
              {!inviteModal.draft ? (
                <>
                  <div className="crm-form-row">
                    <label className="crm-form-label">Client Email</label>
                    <input
                      className="crm-form-input"
                      type="email"
                      value={inviteModal.email}
                      onChange={(e) => setInviteModal((m) => ({ ...m, email: e.target.value }))}
                      placeholder="client@company.com"
                      autoFocus
                    />
                  </div>
                  <p style={{ fontSize: 12.5, color: "var(--text-muted)", margin: "4px 0 0" }}>
                    A portal user will be created on the test server and an invitation email will be <strong>drafted</strong>. Nothing is sent automatically.
                  </p>
                  <div className="crm-modal-actions">
                    <button type="button" className="secondary-action" onClick={() => setInviteModal(null)}>Cancel</button>
                    <button type="button" className="primary-action" onClick={prepareInvite} disabled={inviteModal.busy || !inviteModal.email}>
                      {inviteModal.busy ? "Preparing…" : "Prepare Invitation"}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="invite-status">
                    {inviteModal.status === "created" && <span className="invite-pill ok">Portal user created</span>}
                    {inviteModal.status === "created_no_group" && <span className="invite-pill warn">User created — assign the Portal role in Odoo</span>}
                    {inviteModal.status === "existing_user" && <span className="invite-pill ok">Existing user reused</span>}
                    {(inviteModal.status === "create_failed" || inviteModal.status === "draft_only") && <span className="invite-pill warn">Draft only — create the portal user in Odoo manually</span>}
                  </div>
                  <p style={{ fontSize: 12.5, color: "var(--danger)", margin: "8px 0" }}><AlertTriangle size={13} aria-hidden="true" style={{ verticalAlign: -2, marginRight: 4 }} />Sending is disabled. Copy the message below and send it manually.</p>
                  <div className="crm-form-row">
                    <label className="crm-form-label">Temporary Password</label>
                    <input className="crm-form-input" readOnly value={inviteModal.tempPassword || ""} />
                  </div>
                  <div className="crm-form-row">
                    <label className="crm-form-label">Email Draft — {inviteModal.draft.subject}</label>
                    <textarea className="crm-form-input" readOnly rows={14} value={inviteModal.draft.body} style={{ fontFamily: "monospace", fontSize: 12 }} />
                  </div>
                  <div className="crm-modal-actions">
                    <button type="button" className="secondary-action" onClick={() => navigator.clipboard?.writeText(`${inviteModal.draft.subject}\n\n${inviteModal.draft.body}`)}>Copy</button>
                    <button type="button" className="primary-action" onClick={() => setInviteModal(null)}>Done</button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {replyEmail && (
          <div className="modal-backdrop" role="presentation" onMouseDown={() => setReplyEmail(null)}>
            <div className="engagement-modal email-draft-modal" onMouseDown={(event) => event.stopPropagation()}>
              <div className="engagement-modal-head">
                <div>
                  <p className="eyebrow">AI reply draft</p>
                  <h2>{replyEmail.clientName}</h2>
                </div>
                <button type="button" className="modal-close" onClick={() => setReplyEmail(null)} aria-label="Close reply draft">
                  &times;
                </button>
              </div>
              <div className="email-context">
                <strong>{replyEmail.subject}</strong>
                <span>{replyEmail.sender} / {replyEmail.linkedProject}</span>
              </div>
              <textarea
                className="email-draft-textarea"
                value={replyDraft}
                onChange={(event) => setReplyDraft(event.target.value)}
                aria-label="AI generated email reply draft"
              />
              <div className="engagement-modal-actions">
                <button type="button" className="secondary-action" onClick={saveEmailDraft}>
                  Save Draft
                </button>
                <button type="button" className="primary-action" onClick={copyEmailDraft}>
                  Copy Draft
                </button>
              </div>
            </div>
          </div>
        )}

        {reminderEmail && (
          <div className="modal-backdrop" role="presentation" onMouseDown={() => setReminderEmail(null)}>
            <form className="engagement-modal reminder-modal" onSubmit={createEmailReminder} onMouseDown={(event) => event.stopPropagation()}>
              <div className="engagement-modal-head">
                <div>
                  <p className="eyebrow">Email reminder</p>
                  <h2>{reminderEmail.clientName}</h2>
                </div>
                <button type="button" className="modal-close" onClick={() => setReminderEmail(null)} aria-label="Close reminder form">
                  &times;
                </button>
              </div>
              <div className="email-context">
                <strong>{reminderEmail.subject}</strong>
                <span>{reminderEmail.linkedProject}</span>
              </div>
              <label className="reminder-field">
                Reminder date and time
                <input
                  type="datetime-local"
                  value={reminderDateTime}
                  onChange={(event) => setReminderDateTime(event.target.value)}
                  required
                />
              </label>
              <div className="engagement-modal-actions">
                <button type="button" className="secondary-action" onClick={() => setReminderEmail(null)}>
                  Cancel
                </button>
                <button type="submit" className="primary-action">
                  <Clock size={16} />
                  Create Reminder
                </button>
              </div>
            </form>
          </div>
        )}

        {selectedEmail && (
          <div className="modal-backdrop" role="presentation" onMouseDown={() => setSelectedEmail(null)}>
            <div className="engagement-modal email-preview-modal" onMouseDown={(event) => event.stopPropagation()}>
              <div className="engagement-modal-head">
                <div>
                  <p className="eyebrow">{selectedEmail.source === "Outlook" ? "Live Outlook email" : "Demo email"}</p>
                  <h2>{selectedEmail.subject}</h2>
                </div>
                <button type="button" className="modal-close" onClick={() => setSelectedEmail(null)} aria-label="Close email preview">
                  &times;
                </button>
              </div>
              <div className="email-preview-meta">
                <div>
                  <span>Sender</span>
                  <strong>{selectedEmail.sender}</strong>
                  <small>{selectedEmail.senderEmail || selectedEmail.email || "No sender email"}</small>
                </div>
                <div>
                  <span>Received</span>
                  <strong>{selectedEmail.receivedTime}</strong>
                </div>
                <div>
                  <span>Linked project/client</span>
                  <strong>{selectedEmail.linkedProject || selectedEmail.clientName || selectedEmail.client || "Not detected"}</strong>
                </div>
                <div>
                  <span>Status</span>
                  <strong>{selectedEmail.status}</strong>
                </div>
              </div>
              <div className="email-preview-body">
                <div className="email-message-reader">
                  {(selectedEmailBody?.latestParagraphs?.length ? selectedEmailBody.latestParagraphs : ["No email body returned."]).map((paragraph, index) => (
                    <p key={`latest-${index}`}>{paragraph}</p>
                  ))}
                </div>
                {selectedEmailBody?.hasPreviousThread && (
                  <>
                    <button
                      type="button"
                      className="email-thread-toggle"
                      onClick={() => setShowPreviousEmailThread((current) => !current)}
                    >
                      {showPreviousEmailThread ? "Hide previous thread" : "Show previous thread"}
                    </button>
                    {showPreviousEmailThread && (
                      <div className="email-previous-thread">
                        {selectedEmailBody.previousSections.length ? (
                          selectedEmailBody.previousSections.map((section, sectionIndex) => (
                            <div className="email-thread-message" key={`${section.id}-${sectionIndex}`}>
                              {section.paragraphs.map((paragraph, paragraphIndex) => (
                                <p key={`previous-${sectionIndex}-${paragraphIndex}`}>{paragraph}</p>
                              ))}
                            </div>
                          ))
                        ) : (
                          selectedEmailBody.previousParagraphs.map((paragraph, index) => (
                            <p key={`previous-${index}`}>{paragraph}</p>
                          ))
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
              <div className="email-preview-attachments">
                <p className="eyebrow">Attachments</p>
                {selectedEmail.hasAttachments ? (
                  <span className="email-live-badge">Attachments available in Outlook</span>
                ) : (
                  <span>No attachments detected.</span>
                )}
              </div>
              <div className="engagement-modal-actions">
                <button type="button" className="secondary-action" onClick={() => { setReminderEmail(selectedEmail); setSelectedEmail(null); }} {...restrictedButtonProps(canUseEmailActions)}>
                  Create Reminder
                </button>
                <button type="button" className="secondary-action" onClick={() => { createTicketFromEmail(selectedEmail); setSelectedEmail(null); }} {...restrictedButtonProps(canUseEmailActions)}>
                  Create Odoo Task
                </button>
                <button type="button" className="primary-action" onClick={() => { openReplyModal(selectedEmail); setSelectedEmail(null); }} {...restrictedButtonProps(canUseEmailActions)}>
                  Generate AI Reply
                </button>
              </div>
            </div>
          </div>
        )}

        {activePage === "dashboard" && <DashboardView activeScopedTasks={activeScopedTasks} clientProgressGroups={clientProgressGroups} coContacts={coContacts} coInvoices={coInvoices} displayedEmailItems={displayedEmailItems} editedOdooTasks={editedOdooTasks} projectsWithTasks={projectsWithTasks} scopedOdooTasks={scopedOdooTasks} visibleApps={visibleApps} pageMeta={brandedPageMeta} brandName={activeBrand} dashCards={roleAwareDashCards} dashDrill={dashDrill} dashEdit={canViewUnassignedMetrics && dashEdit} dashPanels={dashPanels} dashPicker={dashPicker} emailItems={emailItems} odooData={companyOdooData} odooLoading={odooLoading} pendingApprovals={companyPendingApprovals} quickTaskForm={quickTaskForm} selectedProjectId={selectedProjectId} setActivePage={setActivePage} setDashDrill={setDashDrill} setDashEdit={setDashEdit} setDashPicker={setDashPicker} setQuickTaskForm={setQuickTaskForm} setSelectedEmail={setSelectedEmail} setSelectedProjectId={setSelectedProjectId} setSelectedTask={setSelectedTask} canCustomizeKpis={canCustomizeKpis && canViewUnassignedMetrics} canViewFinancialCharts={canViewFinancialCharts} isEmployeeDashboard={isEmployeeDashboard} currentAccountId={currentUser.accountId || currentUser.id} currentUserName={currentUser.name} roleKey={currentUser.roleKey} aiMessages={messages} chatInput={chatInput} setChatInput={setChatInput} chatBusy={chatBusy} />}

        {activePage === "projects" && <ProjectsView projectsWithTasks={projectsWithTasks} editedOdooTasks={editedOdooTasks} odooData={companyOdooData} odooError={odooError} odooLoading={odooLoading} namedTemplates={namedTemplates} pendingApprovals={companyPendingApprovals} tplModal={tplModal} setTplModal={setTplModal} clientSearch={clientSearch} setClientSearch={setClientSearch} selectedClientName={selectedClientName} setSelectedClientName={setSelectedClientName} projectServiceTab={projectServiceTab} setProjectServiceTab={setProjectServiceTab} teamAssignDraft={teamAssignDraft} setTeamAssignDraft={setTeamAssignDraft} teamAssignBusy={teamAssignBusy} bulkSel={bulkSel} setBulkSel={setBulkSel} bulkBusy={bulkBusy} setSelectedTask={setSelectedTask} canAdminEditTasks={canAdminEditTasks} canApproveCompletion={canApproveCompletion} canAssignEmployees={canAssignEmployees} canCompleteTasks={canCompleteTasks} currentUserName={currentUser.name} currentUserOdooId={currentUser.odooId} currentUserRoleKey={currentUser.roleKey} />}

        {/* Engagement setup (retainer vs one-time) — global modal, opened from the Closings matrix's ✎ Edit (round 7 retired the old CRM Pipeline's "Awaiting onboarding" panel that also opened it). */}
        {engSetupModal && (
          <div className="crm-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setEngSetupModal(null); }}>
            <div className="crm-modal" style={{ width: 520 }}>
              <div className="crm-modal-title">{engSetupModal.active ? "Edit engagement" : "Engagement setup"} — {engSetupModal.clientName}</div>
              <p className="recur-eng-sub" style={{ marginTop: -4, marginBottom: 10 }}>{engSetupModal.service} · {engSetupModal.active ? "adjust term, cadence, or manager. Service and client are locked here; saving regenerates upcoming closings." : "confirm how this runs. It activates (project + closings) when the deal reaches Onboarded."}</p>
              {!engSetupModal.active && <div className="crm-form-row"><label className="crm-form-label">Type</label><select className="crm-form-input" value={engSetupModal.type} onChange={(e) => setEngSetupModal((x) => ({ ...x, type: e.target.value }))}><option value="retainer">Retainer (recurring closings)</option><option value="one_time">One-time (single delivery)</option></select></div>}
              {engSetupModal.type === "retainer" && (<>
                <div className="crm-form-row"><label className="crm-form-label">Cadence</label><select className="crm-form-input" value={engSetupModal.cadence} onChange={(e) => setEngSetupModal((x) => ({ ...x, cadence: e.target.value }))}><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="yearly">Yearly</option></select></div>
                <div className="crm-form-row"><label className="crm-form-label">Term</label><div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}><label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}><input type="checkbox" checked={engSetupModal.ongoing} onChange={(e) => setEngSetupModal((x) => ({ ...x, ongoing: e.target.checked }))} /> Ongoing (no end date)</label>{!engSetupModal.ongoing && <span style={{ display: "flex", alignItems: "center", gap: 6 }}><input type="number" min="1" max="60" className="crm-form-input" style={{ width: 80 }} value={engSetupModal.durationMonths} onChange={(e) => setEngSetupModal((x) => ({ ...x, durationMonths: e.target.value }))} /><span style={{ fontSize: 13, color: "var(--text-soft,var(--text-dim))" }}>months</span></span>}</div></div>
              </>)}
              <div className="crm-form-row"><label className="crm-form-label">Manager</label><select className="crm-form-input" value={engSetupModal.managerId || ""} onChange={(e) => setEngSetupModal((x) => ({ ...x, managerId: e.target.value }))}><option value="">— Unassigned —</option>{[...(companyOdooData.users || [])].filter((u) => !/^(Administrator|OdooBot|Public user|Mitchell Admin|Default)/i.test(u.name || "")).sort((a, b) => (a.name || "").localeCompare(b.name || "")).map((u) => <option key={u.id} value={String(u.id)}>{u.name}</option>)}</select></div>
              {engSetupModal.error && <p className="auth-error">{engSetupModal.error}</p>}
              <div className="crm-modal-actions" style={{ justifyContent: "space-between" }}>
                <button type="button" className="danger-action" onClick={() => setEngDelete({ id: engSetupModal.id, clientName: engSetupModal.clientName, service: engSetupModal.service, busy: false, error: "" })}><Trash2 size={15} /> Delete engagement</button>
                <div style={{ display: "flex", gap: 8 }}>
                  <button type="button" className="secondary-action" onClick={() => setEngSetupModal(null)}>Cancel</button>
                  <button type="button" className="primary-action" disabled={engSetupModal.busy} onClick={saveEngSetup}>{engSetupModal.busy ? "Saving…" : "Save setup"}</button>
                </div>
              </div>
            </div>
          </div>
        )}
        {engDelete && (
          <div className="crm-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget && !engDelete.busy) setEngDelete(null); }}>
            <div className="crm-modal" style={{ width: 460 }}>
              <div className="crm-modal-title" style={{ display: "flex", alignItems: "center", gap: 8 }}><AlertTriangle size={18} style={{ color: "var(--warning)" }} /> Remove engagement?</div>
              <p style={{ fontSize: 13, color: "var(--text-muted)", lineHeight: 1.5 }}>
                Remove <strong>{engDelete.service}</strong> for <strong>{engDelete.clientName}</strong> from the closing tracker? This action <strong>cannot be undone</strong>. The Odoo project and any work already logged are kept.
              </p>
              {engDelete.error && <p className="auth-error">{engDelete.error}</p>}
              <div className="crm-modal-actions">
                <button type="button" className="secondary-action" onClick={() => setEngDelete(null)} disabled={engDelete.busy}>Cancel</button>
                <button type="button" className="danger-action" onClick={deleteEngagement} disabled={engDelete.busy}>{engDelete.busy ? "Removing…" : "Remove engagement"}</button>
              </div>
            </div>
          </div>
        )}

        {/* F2: removing a document is irreversible, so it is confirmed. The wording says what actually
            happens — the file leaves Odoo, not just this view. */}
        {confirmDeleteDoc && (
          <div className="crm-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setConfirmDeleteDoc(null); }}>
            <div className="crm-modal" style={{ width: 460 }}>
              <div className="crm-modal-title" style={{ display: "flex", alignItems: "center", gap: 8 }}><AlertTriangle size={18} style={{ color: "var(--warning)" }} /> Remove this document?</div>
              <p style={{ fontSize: 13, color: "var(--text-muted)", lineHeight: 1.5 }}>
                <strong>{confirmDeleteDoc.name}</strong> will be deleted from Odoo and will no longer count as evidence for this task. This <strong>cannot be undone</strong>.
              </p>
              <div className="crm-modal-actions">
                <button type="button" className="secondary-action" onClick={() => setConfirmDeleteDoc(null)}>Cancel</button>
                <button type="button" className="danger-action" onClick={() => { const d = confirmDeleteDoc; setConfirmDeleteDoc(null); deleteTaskDocument(d.taskId, d.id, d.name); }}>Remove document</button>
              </div>
            </div>
          </div>
        )}

        {selectedTaskDetails && (
          <>
          <div className={`panel-overlay${taskExpanded ? " task-expanded-overlay" : ""}`} onClick={() => (taskExpanded ? setTaskExpanded(false) : setSelectedTask(null))} />
          <aside className={`crm-detail-panel task-detail-panel${taskExpanded ? " task-detail-expanded" : ""}`}>
            <div className="engagement-modal-head">
              <div>
                <p className="eyebrow">Task detail</p>
                <h2>{selectedTaskDetails.name}</h2>
              </div>
              <button type="button" className="modal-close" onClick={() => setSelectedTask(null)} aria-label="Close task detail">
                &times;
              </button>
            </div>

            <div className="crm-detail-grid">
              <article><span>Project</span><strong>{selectedTaskDetails.project || "No project"}</strong></article>
              <article><span>Stage</span><strong>{selectedTaskDetails.stage || "No stage"}</strong></article>
              <article><span>Deadline</span><strong>{formatDate(selectedTaskDetails.deadline)}</strong></article>
              <article><span>Priority</span><strong>{selectedTaskDetails.priority || "0"}</strong></article>
              <article><span>Assignees</span><strong>{selectedTaskDetails.assignees?.length ? selectedTaskDetails.assignees.map((id) => odooUserFor(id)?.name || id).join(", ") : "Unassigned"}</strong></article>
              <article><span>Subtasks</span><strong>{selectedTaskDetails.childIds?.length || 0}</strong></article>
            </div>

            {/* F3: shown to anyone who can act on the task, not just admin/ceo — a MANAGER can now set a
                deadline and priority, which is scheduling. STAGE is gated separately below: it decides the
                task's phase, and the phase decides what a client may see, so it carries the same authority
                as the phase map itself. The server enforces both independently of this. */}
            {canScheduleSelectedTask && (
              <section className="task-admin-editor">
                <h3>Edit task scheduling</h3>
                <label>
                  Stage
                  <select value={selectedTaskDetails.stage || ""} disabled={!canAssignEmployees}
                    title={canAssignEmployees ? undefined : "Moving a task between stages requires task-assignment authority."}
                    onChange={(event) => saveTaskEdit(selectedTaskDetails.id, { stage: event.target.value })}>
                    <option value="">No stage</option>
                    {stageOptionsFor(selectedTaskDetails.projectId).map((stageName) => <option key={stageName}>{stageName}</option>)}
                  </select>
                  {!canAssignEmployees && <span className="task-admin-hint">Changing the stage requires task-assignment authority on a project you own.</span>}
                </label>
                <label>
                  Deadline
                  <input type="date" disabled={!canEditTaskDeadline} value={selectedTaskDetails.deadline || ""} onChange={(event) => saveTaskEdit(selectedTaskDetails.id, { deadline: event.target.value })} />
                </label>
                <label>
                  Priority
                  <select disabled={!canEditTaskPriority} value={selectedTaskDetails.priority || "0"} onChange={(event) => saveTaskEdit(selectedTaskDetails.id, { priority: event.target.value })}>
                    <option value="0">Low</option>
                    <option value="1">Normal</option>
                    <option value="2">High</option>
                    <option value="3">Critical</option>
                  </select>
                </label>
              </section>
            )}

            <section className="task-evidence-panel">
              <div className="task-pane-bar">
                {!taskExpanded ? (
                  <div className="task-tabs">
                    <button type="button" className={`task-tab${taskTab === "activity" ? " active" : ""}`} onClick={() => setTaskTab("activity")}><ClipboardList size={13} aria-hidden="true" />Activity</button>
                    <button type="button" className={`task-tab${taskTab === "chatter" ? " active" : ""}`} onClick={() => setTaskTab("chatter")}><MessageSquare size={13} aria-hidden="true" />Chatter{taskChatMessages.length ? ` (${taskChatMessages.length})` : ""}</button>
                  </div>
                ) : (
                  <h3 className="task-pane-bar-title">Task workspace — Activity &amp; Chatter</h3>
                )}
                <button type="button" className="task-expand-btn" onClick={() => setTaskExpanded((v) => !v)} title={taskExpanded ? "Collapse panel" : "Expand to full view"}>{taskExpanded ? "⤡ Collapse" : "⤢ Expand"}</button>
              </div>

              <div className={taskExpanded ? "task-panes split" : "task-panes single"}>
                {taskExpanded
                  ? (<>{renderTaskActivityPane()}{renderTaskChatterPane()}</>)
                  : (taskTab === "activity" ? renderTaskActivityPane() : renderTaskChatterPane())}
              </div>

              <div className="task-req-footer">
                {selectedTaskIsDone ? (
                  <>
                    <span className="task-evidence-badge complete"><CheckCircle2 size={13} aria-hidden="true" />Task complete</span>
                    {/* F1: a completion used to be permanent — there was no way back. Offered only to
                        approvers, which is the same authority that could have signed it off; the server
                        enforces it either way. */}
                    {canApproveCompletion && (
                      <button type="button" className="link-btn" onClick={() => reopenTask(selectedTask.id)}>
                        <Undo2 size={13} aria-hidden="true" /> Reopen task
                      </button>
                    )}
                  </>
                ) : (
                  <span className={liveTaskHasEvidence ? "task-evidence-badge complete" : "task-evidence-badge missing"}>{liveTaskHasEvidence ? "Evidence requirement satisfied" : "Needs an update or a document"}</span>
                )}
              </div>

              {!selectedTaskIsDone && isPendingApproval(selectedTask.id) && (
                <div className="task-approval-box">
                  <span className="task-approval-badge"><Clock size={12} aria-hidden="true" />Pending approval</span>
                  {/* canApproveTaskId, NOT canApproveTask: this block is about a PENDING entry, so it must
                      carry that entry's `source`. Asking the bare predicate applied the self-approval test
                      with clientSubmitted=false and hid "Approve" from the assigned staff member on a
                      CLIENT submission — the exact person T1.6-b routes the confirmation to, and an action
                      the server grants. */}
                  {canApproveTaskId(selectedTask.id) ? (
                    <>
                      <p className="task-approval-note">This task was submitted for sign-off. Review the evidence above, then:</p>
                      <div className="task-approval-actions">
                        <button type="button" className="primary-action" onClick={() => approveTaskCompletion(selectedTask.id)}><CheckCircle2 size={14} aria-hidden="true" />Approve completion</button>
                        <button type="button" className="secondary-action" onClick={() => rejectTaskCompletion(selectedTask.id, "")}><Undo2 size={14} aria-hidden="true" />Send back</button>
                      </div>
                    </>
                  ) : (
                    <p className="task-approval-note">Awaiting a reviewer's sign-off before this task is marked complete.</p>
                  )}
                </div>
              )}

              {/* R-23 / UID 1527 — the Complete button gated on OWNERSHIP, as the server does.
                  It used to read `canCompleteTasks && canActOnSelectedTask`, and that extra conjunct
                  was the whole disagreement: the client asked "do you hold completeOwnTask?" while the
                  server (actorTaskWriteDenial) asks only who you are relative to the task. It differed
                  BOTH ways — assigned without the capability meant no button on a write the server
                  would accept; holding the capability without assignment meant a button the server
                  refused. Removing a conjunct can only WIDEN what the button offers, so nobody who
                  could complete a task before loses it.
                  canActOnSelectedTask is already the client's mirror of the server's limbs: admin/ceo,
                  assignEmployees, or membership of the task's assignee list. */}
              {canActOnSelectedTask && !selectedTaskIsDone && !isPendingApproval(selectedTask.id) && (
                <button type="button" className="primary-action task-complete-btn" onClick={completeSelectedTask} disabled={taskActionBusy}>
                  {taskActionBusy ? "Working…" : (canApproveTask(selectedTask)
                    ? (<><CheckCircle2 size={14} aria-hidden="true" />Mark Complete</>)
                    : (<><Clock size={14} aria-hidden="true" />Submit for approval</>))}
                </button>
              )}

            </section>
          </aside>
          </>
        )}

        {activePage === CRM_PAGE_KEY && <CrmHubView crmHub={crmHub} setCrmHub={setCrmHub} currentCompany={currentCompany} isAdmin={isExactAdministrator(currentUser)} canPipeline={canPerform(currentUser, "crmPipeline")} canFull={canPerform(currentUser, "crmFull")} canStartWork={canPerform(currentUser, "crmStartWork")} canSign={canPerform(currentUser, "crmSign")} canHandover={canPerform(currentUser, "crmHandover")} canAssignPm={canPerform(currentUser, "crmAssignPm")} />}
        {activePage === "contacts" && <ContactsView currentCompany={currentCompany} currentUser={currentUser} currentUserName={currentUser.name} clientContacts={companyClientContacts} contactsLoading={contactsLoading} contactsError={contactsError} contactSearch={contactSearch} setContactSearch={setContactSearch} selectedCompanyKey={selectedCompanyKey} setSelectedCompanyKey={setSelectedCompanyKey} addContact={addContact} setAddContact={setAddContact} />}
        {activePage === "portal" && <PortalView brandName={activeBrand} portalMeta={companyOdooData.portal} projectsWithTasks={projectsWithTasks} closingMatrix={closingMatrix} todayStr={todayStr} odooLoading={odooLoading} roleKey={currentUser.roleKey} clientName={currentUser.clientName} currentUserName={currentUser.name} currentUserOdooId={currentUser.odooId} portalNote={portalNote} setPortalNote={setPortalNote} />}

        {activePage === "closings" && <ClosingsView closingMatrix={closingMatrix} closingDrill={closingDrill} setClosingDrill={setClosingDrill} engagements={companyEngagements} currentCompany={currentCompany} currentAccountId={currentUser.accountId || currentUser.id} canSignoffMonthlyClosing={canSignoffMonthlyClosing} canCreateEngagement={canCreateEngagement} canApproveCompletion={canApproveCompletion} setSelectedTask={setSelectedTask} setEngSetupModal={setEngSetupModal} editedOdooTasks={editedOdooTasks} todayStr={todayStr} />}

        {activePage === "email" && <EmailView displayedEmailItems={displayedEmailItems} emailDrafts={emailDrafts} emailFilter={emailFilter} emailMode={emailMode} emailReminders={emailReminders} liveEmailError={liveEmailError} liveEmailLoading={liveEmailLoading} outlookStatus={outlookStatus} canUseEmailActions={canUseEmailActions} setEmailFilter={setEmailFilter} setEmailMode={setEmailMode} setReminderEmail={setReminderEmail} setSelectedEmail={setSelectedEmail} />}

        {activePage === "todo" && <PersonalTodoView />}
        {activePage === "support" && <SupportCenterView />}

        {activePage === "insights" && <InsightsView brandName={activeBrand} insightsTab={insightsTab} setInsightsTab={setInsightsTab} calOffset={calOffset} setCalOffset={setCalOffset} workloadCap={workloadCap} setWorkloadCap={setWorkloadCap} insightsEmpOpen={insightsEmpOpen} setInsightsEmpOpen={setInsightsEmpOpen} overduePrioFilter={overduePrioFilter} setOverduePrioFilter={setOverduePrioFilter} odooData={companyOdooData} teamAssignments={companyTeamAssignments} clientProgressGroups={clientProgressGroups} projectsWithTasks={projectsWithTasks} dashboardUsers={dashboardUsers} editedOdooTasks={editedOdooTasks} scopedOdooTasks={scopedOdooTasks} setActivePage={setActivePage} setSelectedClientName={setSelectedClientName} setSelectedTask={setSelectedTask} canAssignEmployees={canAssignEmployees} roleKey={currentUser.roleKey} currentUserId={currentUser.id} currentUserOdooId={currentUser.odooId} isEmployeeDashboard={isEmployeeDashboard} todayStr={todayStr} />}

        {activePage === "ai" && <AiView roleKey={currentUser.roleKey} messages={messages} chatInput={chatInput} setChatInput={setChatInput} chatBusy={chatBusy} />}

        {activePage === "settings" && <SettingsView brandName={activeBrand} odooStatus={odooStatus} systemsRetrying={systemsRetrying} accounts={accounts} dashboardUsers={dashboardUsers} roleList={roleList} roleModal={roleModal} setRoleModal={setRoleModal} customServices={customServices} svcForm={svcForm} setSvcForm={setSvcForm} svcEditing={svcEditing} svcBusy={svcBusy} svcError={svcError} emailCfg={emailCfg} setEmailCfg={setEmailCfg} emailPass={emailPass} setEmailPass={setEmailPass} emailBusy={emailBusy} emailMsg={emailMsg} emailNotif={emailNotif} notifPrefs={notifPrefs} automations={automations} automationBusy={automationBusy} auditEvents={auditEvents} auditWithheld={auditWithheld} auditCat={auditCat} setAuditCat={setAuditCat} auditSearch={auditSearch} setAuditSearch={setAuditSearch} roleKey={currentUser.roleKey} currentUserName={currentUser.name} currentUserRole={currentUser.role} currentUserLogin={currentUser.login} canManageServices={canManageServices} crmSettingsUi={crmSettingsUi} setCrmSettingsUi={setCrmSettingsUi} />}

        {activePage === "org" && <OrgView employees={companyOdooData.employees} departments={companyOdooData.departments} companies={odooData.companies} users={companyOdooData.users} accounts={companyAccounts} disabledAccounts={disabledCompanylessAccounts} clientCompanies={clientCompanies} roleList={roleList} companyAccessBusy={companyAccessBusy} currentCompany={currentCompany} roleKey={currentUser.roleKey} userCapabilities={currentUser.resolvedCapabilities || currentUser.capabilities} currentAccountId={currentUser.accountId || currentUser.id} orgSearch={orgSearch} setOrgSearch={setOrgSearch} orgSelectedId={orgSelectedId} setOrgSelectedId={setOrgSelectedId} memberModal={memberModal} setMemberModal={setMemberModal} />}
      </main>
    </div>
    </ActionsContext.Provider>
  );
}

export default App;
