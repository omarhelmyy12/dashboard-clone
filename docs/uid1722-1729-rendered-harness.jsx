import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { ActionsContext } from "/src/context/ActionsContext.js";
import DashboardView from "/src/components/views/DashboardView.jsx";
import ClosingsView from "/src/components/views/ClosingsView.jsx";
import OrgView from "/src/components/views/OrgView.jsx";
import KozmanLogo from "/src/components/KozmanLogo.jsx";
import { CAPABILITY_KEYS } from "/shared/company-role-model.mjs";
// Round 7: the old CRM screen (CrmView) is retired, so its fixture, its action stubs and its render are gone.

const noop = () => {};
const actions = {
  addQuickTask: noop, loadOdooData: noop, moveDashPanel: noop, odooUserFor: () => null,
  openApp: noop, persistDashCards: noop, resetDashCards: noop, serviceNameOf: (project) => project.service || "Service",
  isActiveOdooTask: (task) => !["1_done", "1_canceled", "completed"].includes(task.state || task.status),
  loadEngagements: noop, closeMonth: noop, reopenMonth: noop, formatDate: (value) => String(value || ""),
  renderStageGroups: (tasks, renderTask) => <div>{tasks.map(renderTask)}</div>,
  submitMemberInvite: noop, deleteAccount: noop, setUserCompanyAccess: noop, loadClientCompanies: noop,
};
const odooData = { projects: [], tasks: [], contacts: [], invoices: [], opportunities: [], crmStages: [], crmTags: [], users: [], milestones: [] };
const projects = [{ id: 900, name: "Synthetic project", service: "VAT Return", progress: 50, totalTasks: 2, tasks: [
  { id: 1, name: "Open", status: "open", deadline: "2020-01-01", assignees: [] },
  { id: 2, name: "Done", status: "completed", assignees: [102] },
] }];
const dashboardProps = {
  activeScopedTasks: [projects[0].tasks[0]], clientProgressGroups: [], coContacts: [], coInvoices: [], coOpportunities: [],
  crmStageOptions: [], displayedEmailItems: [], editedOdooTasks: projects[0].tasks, projectsWithTasks: projects,
  scopedOdooTasks: projects[0].tasks, visibleApps: [], pageMeta: {}, brandName: "Synthetic Company", dashDrill: null,
  dashEdit: false, dashPanels: [], dashPicker: false, emailItems: [], odooData, odooLoading: false,
  pendingApprovals: [{ taskId: 1, taskName: "Mine", submittedByAccountId: 2 }, { taskId: 2, taskName: "Other", submittedByAccountId: 99 }],
  quickTaskForm: {}, selectedProjectId: 900, setActivePage: noop, setDashDrill: noop, setDashEdit: noop,
  setDashPicker: noop, setQuickTaskForm: noop, setSelectedEmail: noop, setSelectedProjectId: noop, setSelectedTask: noop,
  isWonStage: () => false, isClosedStage: () => false, canCustomizeKpis: false, isEmployeeDashboard: true,
  currentAccountId: 2, currentUserName: "Basic Person", roleKey: "employee",
};

function DashboardFixtures() {
  return <div data-rendered-dashboard="true">
    <section data-dashboard="basic"><DashboardView {...dashboardProps} dashCards={["active_tasks", "pending_confirmation", "overdue_tasks", "completed_tasks"]} canViewFinancialCharts={false} /></section>
    <section data-dashboard="senior"><DashboardView {...dashboardProps} currentUserName="Senior Person" roleKey="senior" dashCards={["active_tasks", "pending_confirmation", "overdue_tasks", "completed_tasks", "unassigned"]} canViewFinancialCharts={false} /></section>
    <section data-dashboard="financial"><DashboardView {...dashboardProps} currentUserName="Executive Person" roleKey="admin" dashCards={["active_tasks"]} canViewFinancialCharts={true} /></section>
  </div>;
}

const closingRow = { id: 1, clientId: 501, projectId: 900, clientName: "Synthetic Client", service: "VAT Return", durationMonths: 12,
  // Ticket 1866: who may sign each month comes from the server's closing lookup (closingManagerByPeriod).
  status: "active", projectManagerAccountId: 4, closingManagerByPeriod: { "2026-09": 4 }, cells: { "2026-09": { status: "ready", done: 1, total: 1, deadline: "2026-09-30", milestone: { id: 1900, isReached: false } } } };
const closingMatrix = { MONTHS: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  rows: [closingRow], groups: [{ client: "Synthetic Client", engagements: [closingRow] }], columns: ["2026-09"], curYm: "2026-09", kpi: { label: "Sep", closed: 0, total: 1, inProgress: 0, ready: 1, overdue: 0 } };
// Round 7: ClosingsView lost canStartAssignedProject with the retired Closings start-now block.
function ClosingFixtures() {
  const base = { closingMatrix, closingDrill: { engId: 1, ym: "2026-09" }, setClosingDrill: noop, engagements: [], currentCompany: 101,
    canCreateEngagement: false, canApproveCompletion: false, setSelectedTask: noop, setEngSetupModal: noop,
    editedOdooTasks: [], todayStr: "2026-09-14" };
  return <div data-rendered-closings="true">
    <section data-closing="assigned"><ClosingsView {...base} currentAccountId={4} canSignoffMonthlyClosing /></section>
    <section data-closing="unassigned"><ClosingsView {...base} currentAccountId={7} canSignoffMonthlyClosing /></section>
  </div>;
}

const companies = [{ id: 101, name: "Kozman & Co." }, { id: 202, name: "Benchmark Consultancy" }];
const roster = [
  { id: 20, name: "Kozman Roster Person", companyId: 101, position: "Tax Associate", role: "Tax Associate", roleKey: "employee", roleTemplateKey: "staff_basic", status: "active", rosterListed: true },
  { id: 21, name: "Benchmark Roster Person", companyId: 202, position: "Accountant", role: "Accountant", roleKey: "employee", roleTemplateKey: "staff_basic", status: "active", rosterListed: true },
  { id: 22, name: "Unlisted Person", companyId: 202, position: "Accountant", role: "Accountant", roleKey: "employee", status: "active", rosterListed: false },
  { id: 23, name: "System Administrator", companyId: 202, position: "Administrator", role: "Administrator", roleKey: "admin", status: "active", rosterListed: false },
  { id: 24, name: "Inactive Person", companyId: 202, position: "Vacancy", role: "Vacancy", roleKey: "employee", status: "disabled", rosterListed: true },
];
const adminModal = { mode: "new", name: "", email: "", role: "Tax Associate", position: "Tax Associate", roleKey: "employee", roleTemplateKey: "staff_basic",
  companyId: 101, capabilityOverrides: { allow: [], deny: [] }, rosterListed: true, allowedPages: null, clientId: null, busy: false, error: "" };
function OrgFixture({ companyId, modal = null }) {
  const [member, setMember] = useState(modal); const [selected, setSelected] = useState(null);
  return <OrgView employees={[]} departments={[]} companies={companies} users={[]} accounts={roster} clientCompanies={{ list: [], loaded: true }} roleList={[]}
    companyAccessBusy={false} currentCompany={companyId} roleKey="admin" userCapabilities={CAPABILITY_KEYS} currentAccountId={1}
    orgSearch="" setOrgSearch={noop} orgSelectedId={selected} setOrgSelectedId={setSelected} memberModal={member} setMemberModal={setMember} />;
}

createRoot(document.getElementById("root")).render(<ActionsContext.Provider value={actions}>
  <main>
    <div data-brand="benchmark"><KozmanLogo brandName="Benchmark" /></div>
    <section data-admin-editor="true"><OrgFixture companyId={101} modal={adminModal} /></section>
    <DashboardFixtures />
    <ClosingFixtures />
    <section data-org-company="kozman"><OrgFixture companyId={101} /></section>
    <section data-org-company="benchmark"><OrgFixture companyId={202} /></section>
  </main>
</ActionsContext.Provider>);
