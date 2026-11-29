import React from "react";
import { AlertTriangle, ArrowRight, BarChart3, Building2, CheckCircle2, ChevronLeft, ChevronRight, ClipboardList, Clock, FileText, Mail, OctagonAlert, Pencil, Plus, RefreshCw, User, Users, X } from "lucide-react";
import { catByIndex } from "../../lib/palette";
import { appPageKeys } from "../../lib/constants";
import { restrictedButtonProps } from "../../lib/permissions";
import PanelMove from "../PanelMove";
import { useActions } from "../../context/ActionsContext.js";

// Phase 3 view #13 — extraction of the "dashboard" (home) view. ~800 lines, the BIGGEST and LAST.
// Owns NO state. Unblocked by the visibleApps memoization (53729fe) + the five-memo prerequisite.
//
// GATE FIRST (tools/block-deps.mjs dashboard): block src/App.jsx:3190-3989, 71 free identifiers from
// the AST; boundary verified — the shell below (ProjectsView mount, engSetupModal, TaskPanel) is NOT
// swallowed. dashboardUsers, which one analysis agent hallucinated as a dep, is NOT in the parser
// list and is NOT passed.
//
// §4 — owns ZERO view-local useState. Two overlays render in-block, dashPicker and dashDrill; BOTH
// are in App's global Escape chain, so their state AND Escape branches stay App-owned and are NOT
// relocated — the overlay markup moves only as a prop-driven render (dashDrill/setDashDrill,
// dashPicker/setDashPicker). The task/email overlays render outside the block; the view only
// fires their App setters. dashEdit stays App-owned (a revisit would otherwise reset edit mode).
//
// COPY-NEVER-RETYPE trap (the sharpest in the refactor): coContacts and coInvoices are company-scoped
// memoized slices whose ONLY out-of-block refs are inside roleKpiMap — the chain-dead QuickBooks
// scaffolding. A refCount-by-LIVE-usage pass sees them as dashboard-only and would inline them from
// raw odooData, silently dropping the inCompany company filter (invisible to Rule 8/build/§6). They
// are passed as the memoized props, NEVER re-derived — the trap avoided by construction. Same for
// projectsWithTasks/editedOdooTasks/scopedOdooTasks/activeScopedTasks/clientProgressGroups.
//
// Round 7 (plan §1 Q4): the old CRM's cards (crm_deals, won_revenue, pipeline_value), their drill-downs,
// the stage_breakdown panel and the CFO/COO/HR-head CRM panels are removed with the old CRM's data source,
// so coOpportunities, crmStageOptions, isWonStage and isClosedStage are no longer read. A card or panel id
// a user saved in the browser is ignored safely: cards filter on LIB[id], panels on __panels[pid].
//
// MOVED IN — both dashboard-only (refCount 0 outside the block): activeProject (selects from the
// memoized projectsWithTasks by selectedProjectId) and odooAvatarSrc (a pure base64->data-URI helper,
// reads only its arg). Computed here rather than passed; un-memoized inside a view is harmless.
//
// currentUser is rebuilt every render (Rule 3): the block's two reads pass as primitives —
//   currentUser.name -> currentUserName · currentUser.roleKey -> roleKey
// Shared helpers isActiveOdooTask/serviceNameOf/odooUserFor/loadOdooData + the five dashboard
// handlers (addQuickTask — hoisted function, bag#1; openApp/persistDashCards/moveDashPanel/
// resetDashCards — const arrows, bag#2) come from ActionsContext.
// catByIndex/PAGE_META/appPageKeys/restrictedButtonProps/PanelMove resolve to direct imports.

function DashboardView({
  activeScopedTasks, clientProgressGroups, coContacts, coInvoices, displayedEmailItems, editedOdooTasks, projectsWithTasks, scopedOdooTasks, visibleApps, pageMeta, brandName, dashCards, dashDrill, dashEdit, dashPanels, dashPicker, emailItems, odooData, odooLoading, pendingApprovals, quickTaskForm, selectedProjectId, setActivePage, setDashDrill, setDashEdit, setDashPicker, setQuickTaskForm, setSelectedEmail, setSelectedProjectId, setSelectedTask, canCustomizeKpis, canViewFinancialCharts, isEmployeeDashboard, currentAccountId, currentUserName, roleKey,
}) {
  const { addQuickTask, isActiveOdooTask, loadOdooData, moveDashPanel, odooUserFor, openApp, persistDashCards, resetDashCards, serviceNameOf } = useActions();

  // Moved in from App (dashboard-only; see header). activeProject reads projectsWithTasks + selectedProjectId props.
  const activeProject = projectsWithTasks.find((project) => Number(project.id) === Number(selectedProjectId)) || projectsWithTasks[0] || null;
  function odooAvatarSrc(user) {
    if (!user?.image) return "";
    const b64 = user.image;
    if (b64.startsWith("PD9") || b64.startsWith("PHN")) return `data:image/svg+xml;base64,${b64}`;
    if (b64.startsWith("/9j/")) return `data:image/jpeg;base64,${b64}`;
    if (b64.startsWith("R0lG")) return `data:image/gif;base64,${b64}`;
    return `data:image/png;base64,${b64}`;
  }

  return (
          <>
            <section className="app-launcher">
              <div className="app-launcher-head"><p className="eyebrow">Your apps</p><h2>Jump to</h2></div>
              <div className="app-launcher-grid">
                {visibleApps.map((app) => {
                  const Icon = app.icon; const pages = appPageKeys(app);
                  return (
                    <div className="launch-card" key={app.id}>
                      <button type="button" className="launch-card-head" onClick={() => openApp(app)}>
                        <span className="launch-ico"><Icon size={20} /></span>
                        <span className="launch-nm">{app.label}</span>
                        <ChevronRight size={15} className="launch-go" />
                      </button>
                      <div className="launch-links">
                        {pages.map((p) => { const M = pageMeta[p] || {}; const I = M.icon; return (
                          <button type="button" className="launch-link" key={p} onClick={() => setActivePage(p)}>{I && <I size={14} />}{M.label || p}</button>
                        ); })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
            {/* Greeting bar + headline KPIs — standalone fidelity */}
            <div className="dash-greet">
              <div>
                <h2 className="dash-greet-title">Welcome, {currentUserName.split(" ")[0]}</h2>
                <p className="dash-greet-sub">Here's what's happening across {brandName} today.</p>
              </div>
              <button type="button" className="secondary-action" onClick={loadOdooData} disabled={odooLoading}>
                <RefreshCw size={14} />{odooLoading ? "Syncing..." : "Refresh Odoo"}
              </button>
            </div>
            {(() => {
              // ── T2: editable dashboard card board ── metric library (all computed from loaded data)
              const dashToday = new Date().toISOString().slice(0, 10);
              const allT = projectsWithTasks.flatMap((p) => p.tasks || []);
              const isActive = (t) => isActiveOdooTask(t);
              const doneCount = allT.filter((t) => !isActive(t)).length;
              const pendingCount = allT.filter(isActive).length;
              const ownPending = (pendingApprovals || []).filter((row) => Number(row.submittedByAccountId) === Number(currentAccountId));
              const overdueCount = allT.filter((t) => isActive(t) && t.deadline && String(t.deadline).slice(0, 10) < dashToday).length;
              const unassignedCount = allT.filter((t) => isActive(t) && !((t.assignees || []).length)).length;
              const delayedProjects = projectsWithTasks.filter((p) => p.tasks.some((t) => isActive(t) && t.deadline && String(t.deadline).slice(0, 10) < dashToday)).length;
              const avgCompletion = clientProgressGroups.length ? Math.round(clientProgressGroups.reduce((s, g) => s + g.progress, 0) / clientProgressGroups.length) : 0;
              const fmtLE = (v) => `${Number(v || 0).toLocaleString()} LE`;
              const LIB = {
                projects: { label: "Projects", value: projectsWithTasks.length, sub: "Active in Odoo", icon: <ClipboardList size={18} />, tint: "accent" },
                active_tasks: { label: "Active Tasks", value: activeScopedTasks.length, sub: "Not completed", icon: <BarChart3 size={18} />, tint: "accent" },
                delayed: { label: "Delayed Projects", value: delayedProjects, sub: delayedProjects ? "Needs attention" : "On track", icon: <AlertTriangle size={18} />, tint: delayedProjects ? "danger" : "success" },
                active_clients: { label: "Active Clients", value: clientProgressGroups.length, sub: "With projects", icon: <Building2 size={18} />, tint: "accent" },
                completed_tasks: { label: "Completed Tasks", value: doneCount, sub: "Done in Odoo", icon: <CheckCircle2 size={18} />, tint: "success" },
                pending_tasks: { label: "Pending Tasks", value: pendingCount, sub: "Open tasks", icon: <Clock size={18} />, tint: "accent" },
                pending_confirmation: { label: "Pending Confirmation", value: ownPending.length, sub: "Your submissions awaiting review", icon: <Clock size={18} />, tint: "warning" },
                overdue_tasks: { label: "Overdue Tasks", value: overdueCount, sub: "Need follow-up", icon: <OctagonAlert size={18} />, tint: "danger" },
                unassigned: { label: "Unassigned", value: unassignedCount, sub: "Need an owner", icon: <Users size={18} />, tint: "accent" },
                avg_completion: { label: "Avg Completion", value: `${avgCompletion}%`, sub: "Across projects", icon: <BarChart3 size={18} />, tint: "accent" },
                invoices: { label: "Invoices", value: coInvoices.length, sub: "Finance (QuickBooks soon)", icon: <FileText size={18} />, tint: "warning" },
                contacts: { label: "Contacts", value: coContacts.length, sub: "Partners in Odoo", icon: <Users size={18} />, tint: "accent" },
              };
              const order = Object.keys(LIB);
              const cards = dashCards.filter((id) => LIB[id]);
              const available = order.filter((id) => !cards.includes(id));
              const tBg = (t) => `rgba(var(--${t}-rgb), .13)`;
              const move = (i, dir) => { const j = i + dir; if (j < 0 || j >= cards.length) return; const n = [...cards]; [n[i], n[j]] = [n[j], n[i]]; persistDashCards(n); };
              // KPI drill-down — the underlying records behind each metric (click a card to see them).
              const tItems = (arr) => arr.slice(0, 60).map((t) => ({ name: t.name || `#${t.id}`, meta: t.deadline ? `due ${String(t.deadline).slice(0, 10)}` : "no deadline" }));
              const drillFor = (id) => {
                switch (id) {
                  case "active_tasks": return { title: "Active tasks", items: tItems(activeScopedTasks) };
                  case "completed_tasks": return { title: "Completed tasks", items: tItems(allT.filter((t) => !isActive(t))) };
                  case "pending_tasks": return { title: "Pending tasks", items: tItems(allT.filter(isActive)) };
                  case "pending_confirmation": return { title: "Pending confirmation", items: ownPending.slice(0, 60).map((row) => ({ name: row.taskName || `#${row.taskId}`, meta: row.projectName || "Awaiting review" })) };
                  case "overdue_tasks": return { title: "Overdue tasks", items: tItems(allT.filter((t) => isActive(t) && t.deadline && String(t.deadline).slice(0, 10) < dashToday)) };
                  case "unassigned": return { title: "Unassigned tasks", items: tItems(allT.filter((t) => isActive(t) && !((t.assignees || []).length))) };
                  case "projects": return { title: "Active projects", items: projectsWithTasks.slice(0, 60).map((p) => ({ name: p.name || p.client || "Project", meta: `${(p.tasks || []).length} tasks` })) };
                  case "delayed": return { title: "Delayed projects", items: projectsWithTasks.filter((p) => p.tasks.some((t) => isActive(t) && t.deadline && String(t.deadline).slice(0, 10) < dashToday)).map((p) => ({ name: p.name || p.client || "Project", meta: "has overdue tasks" })) };
                  case "active_clients": return { title: "Active clients", items: clientProgressGroups.slice(0, 60).map((g) => ({ name: g.client || g.name || "Client", meta: `${g.progress}% complete` })) };
                  case "contacts": return { title: "Contacts", items: coContacts.slice(0, 60).map((c) => ({ name: c.name || "Contact", meta: c.email || c.companyName || "" })) };
                  case "invoices": return { title: "Invoices", items: coInvoices.slice(0, 60).map((v) => ({ name: v.name || v.number || "Invoice", meta: v.amount ? fmtLE(v.amount) : "" })) };
                  default: return null;
                }
              };
              return (
                <>
                  <div className="dash-board-head">
                    <div><p className="eyebrow">Performance</p><h2>Key metrics</h2></div>
                    <div style={{ display: "flex", gap: "8px" }}>
                      {dashEdit && <button type="button" className="secondary-action" onClick={resetDashCards}>Reset</button>}
                      <button type="button" className="primary-action" style={{ height: "34px", fontSize: "13px" }} onClick={() => setDashEdit((e) => !e)} {...restrictedButtonProps(canCustomizeKpis)}>
                        {dashEdit ? "Done" : <><Pencil size={14} /> Edit Dashboard</>}
                      </button>
                    </div>
                  </div>
                  <div className="dash-cards">
                    {cards.map((id, i) => {
                      const m = LIB[id];
                      const dd = dashEdit ? null : drillFor(id);
                      return (
                        <div className={`hl-kpi${dashEdit ? " editing" : (dd ? " drillable" : "")}`} key={id} onClick={dd ? () => setDashDrill(dd) : undefined} role={dd ? "button" : undefined} title={dd ? "Click to see the underlying records" : undefined}>
                          {dashEdit && (
                            <div className="dash-card-tools">
                              <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move left"><ChevronLeft size={14} /></button>
                              <button type="button" onClick={() => move(i, 1)} disabled={i === cards.length - 1} aria-label="Move right"><ChevronRight size={14} /></button>
                              <button type="button" className="rm" onClick={() => persistDashCards(cards.filter((x) => x !== id))} aria-label="Remove"><X size={14} /></button>
                            </div>
                          )}
                          <div className="hl-kpi-top"><span className="hl-kpi-icon" style={{ background: tBg(m.tint), color: `var(--${m.tint})` }}>{m.icon}</span></div>
                          <div className="hl-kpi-val">{m.value}</div>
                          <div className="hl-kpi-label">{m.label}</div>
                          <div className="hl-kpi-sub">{m.sub}</div>
                        </div>
                      );
                    })}
                    {dashEdit && (
                      <button type="button" className="dash-add-card" onClick={() => setDashPicker(true)} disabled={!available.length}>
                        <Plus size={18} />{available.length ? "Add card" : "All added"}
                      </button>
                    )}
                  </div>
                  {dashPicker && (
                    <div className="crm-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setDashPicker(false); }}>
                      <div className="crm-modal" style={{ width: 540, maxHeight: "80vh", overflowY: "auto" }}>
                        <div className="crm-modal-title">Add a card</div>
                        {available.length === 0 ? (
                          <p className="team-muted">All available cards are already on your dashboard.</p>
                        ) : (
                          <div className="dash-picker-grid">
                            {available.map((id) => { const m = LIB[id]; return (
                              <button type="button" key={id} className="dash-picker-item" onClick={() => { persistDashCards([...cards, id]); setDashPicker(false); }}>
                                <span className="hl-kpi-icon" style={{ background: tBg(m.tint), color: `var(--${m.tint})` }}>{m.icon}</span>
                                <div className="dash-picker-meta"><strong>{m.label}</strong><span>{m.value}</span></div>
                              </button>
                            ); })}
                          </div>
                        )}
                        <div className="crm-modal-actions"><button type="button" className="secondary-action" onClick={() => setDashPicker(false)}>Close</button></div>
                      </div>
                    </div>
                  )}
                  {dashDrill && (
                    <div className="crm-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setDashDrill(null); }}>
                      <div className="crm-modal" style={{ width: 560, maxHeight: "80vh", overflowY: "auto" }}>
                        <div className="crm-modal-title">{dashDrill.title} <span style={{ color: "var(--text-dim)", fontWeight: 400 }}>· {dashDrill.items.length}</span></div>
                        {dashDrill.items.length === 0 ? (
                          <p className="team-muted">Nothing to show here right now.</p>
                        ) : (
                          <div className="drill-list">
                            {dashDrill.items.map((it, idx) => (
                              <div className="drill-row" key={idx}><span className="drill-name">{it.name}</span>{it.meta && <span className="drill-meta">{it.meta}</span>}</div>
                            ))}
                          </div>
                        )}
                        <div className="crm-modal-actions"><button type="button" className="secondary-action" onClick={() => setDashDrill(null)}>Close</button></div>
                      </div>
                    </div>
                  )}
                </>
              );
            })()}

            {/* ── CEO / Admin — Executive Overview ── */}
            {canViewFinancialCharts && roleKey !== "cfo" && (
              <section className="role-dashboard">
                <div className="exec-panels-grid">
                  {(() => { const __panels = {
                  active_projects: (<div className="panel exec-panel-cell" key="active_projects">
                    <PanelMove id="active_projects" editing={dashEdit} order={dashPanels} onMove={moveDashPanel} />
                    <div className="panel-head">
                      <div><p className="eyebrow">Odoo projects</p><h2>Active project list</h2></div>
                      <ClipboardList size={22} />
                    </div>
                    <div className="project-list compact">
                      {projectsWithTasks.length ? projectsWithTasks.slice(0, 8).map((project) => (
                        <button type="button" className="project-card" key={project.id} onClick={() => setActivePage("projects")}>
                          <strong>{project.name}</strong>
                          <span>{project.partner || "No client"} / {project.totalTasks} task{project.totalTasks === 1 ? "" : "s"}</span>
                          <div className="progress-track"><div style={{ width: `${project.progress}%` }} /></div>
                        </button>
                      )) : <article className="ticket-empty"><strong>No Odoo projects returned.</strong><span>Refresh Odoo integration.</span></article>}
                    </div>
                  </div>),
                  service_mix: (<div className="panel exec-panel-cell" key="service_mix">
                    <PanelMove id="service_mix" editing={dashEdit} order={dashPanels} onMove={moveDashPanel} />
                    <div className="panel-head">
                      <div><p className="eyebrow">Engagements</p><h2>Service mix</h2></div>
                    </div>
                    {(() => {
                      const per = {};
                      projectsWithTasks.forEach((p) => { const s = serviceNameOf(p).split("(")[0].trim() || "Other"; per[s] = (per[s] || 0) + 1; });
                      const rows = Object.entries(per).sort((a, b) => b[1] - a[1]);
                      const max = Math.max(1, ...rows.map((r) => r[1]));
                      if (!rows.length) return <p className="email-empty">No active projects to chart.</p>;
                      return (
                        <div className="svc-mix-list">
                          {rows.map(([name, n], i) => (
                            <div className="svc-mix-row" key={name}>
                              <div className="svc-mix-top"><span>{name}</span><span>{n}</span></div>
                              <div className="svc-mix-bar"><div style={{ width: `${(n / max) * 100}%`, background: catByIndex(i) }} /></div>
                            </div>
                          ))}
                        </div>
                      );
                    })()}
                  </div>),
                  active_tasks: (<div className="panel exec-panel-cell" key="active_tasks">
                    <PanelMove id="active_tasks" editing={dashEdit} order={dashPanels} onMove={moveDashPanel} />
                    <div className="panel-head">
                      <div><p className="eyebrow">Odoo tasks</p><h2>Active tasks</h2></div>
                    </div>
                    <div className="odoo-list">
                      {activeScopedTasks.slice(0, 8).map((task) => {
                        const assigneeNames = (task.assignees || []).map((uid) => odooUserFor(uid)?.name).filter(Boolean);
                        const today = new Date().toISOString().slice(0, 10);
                        const overdue = task.deadline && task.deadline < today;
                        return (
                          <article className="odoo-item" key={task.id}>
                            <strong>{task.name}</strong>
                            <span>{task.project || "No project"} / <em style={{ color: "var(--text-muted)" }}>{task.stage || "No stage"}</em></span>
                            {assigneeNames.length > 0 && <span style={{ fontSize: "12px", color: "var(--text-muted)" }}><ArrowRight size={12} /> {assigneeNames.join(", ")}</span>}
                            {task.deadline && <small style={{ color: overdue ? "var(--danger)" : "var(--success)" }}>{overdue ? "Overdue: " : "Due: "}{task.deadline}</small>}
                            <button type="button" className="crm-detail-link" onClick={() => setSelectedTask(task)}>Open</button>
                          </article>
                        );
                      })}
                      {!activeScopedTasks.length && <p className="email-empty">No active Odoo tasks returned.</p>}
                    </div>
                  </div>),
                  delayed_tasks: (<div className="panel exec-panel-cell" key="delayed_tasks">
                    <PanelMove id="delayed_tasks" editing={dashEdit} order={dashPanels} onMove={moveDashPanel} />
                    <div className="panel-head">
                      <div><p className="eyebrow">Risk</p><h2>Delayed tasks</h2></div>
                      <AlertTriangle size={20} style={{ color: "var(--warning)" }} />
                    </div>
                    <div className="odoo-list">
                      {(() => {
                        const today = new Date().toISOString().slice(0, 10);
                        const overdue = editedOdooTasks.filter(t => t.deadline && String(t.deadline).slice(0, 10) < today && isActiveOdooTask(t));
                        if (!overdue.length) return <p className="email-empty">No overdue tasks in Odoo.</p>;
                        return overdue.map(task => {
                          const daysLate = Math.floor((Date.now() - new Date(String(task.deadline).slice(0, 10)).getTime()) / 86400000);
                          const assigneeNames = (task.assignees || []).map(uid => odooUserFor(uid)?.name).filter(Boolean);
                          return (
                            <article className="odoo-item" key={task.id}>
                              <strong>{task.name}</strong>
                              <span>{task.project || "No project"} / <em style={{ color: "var(--text-muted)" }}>{task.stage}</em></span>
                              {assigneeNames.length > 0 && <span style={{ fontSize: "12px", color: "var(--text-muted)" }}><ArrowRight size={12} /> {assigneeNames.join(", ")}</span>}
                              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                                <span className="badge delayed">{daysLate} day{daysLate !== 1 ? "s" : ""} late</span>
                                <small style={{ color: "var(--text-muted)" }}>Due: {String(task.deadline).slice(0, 10)}</small>
                              </div>
                              <button type="button" className="crm-detail-link" onClick={() => setSelectedTask(task)}>Open task</button>
                            </article>
                          );
                        });
                      })()}
                    </div>
                  </div>),
                  }; return dashPanels.map((pid) => __panels[pid]).filter(Boolean); })()}
                </div>
              </section>
            )}

            {/* ── CFO — Financial Overview ── */}
            {canViewFinancialCharts && roleKey === "cfo" && (
              <section className="role-dashboard">
                <div className="exec-bottom-grid">
                  <div className="panel">
                    <div className="panel-head">
                      <div><p className="eyebrow">Odoo tasks — overdue</p><h2>Delayed tasks</h2></div>
                      <AlertTriangle size={20} style={{ color: "var(--danger)" }} />
                    </div>
                    <div className="odoo-list">
                      {(() => {
                        const today = new Date().toISOString().slice(0, 10);
                        const overdue = editedOdooTasks.filter(t =>
                          t.deadline && String(t.deadline).slice(0, 10) < today && isActiveOdooTask(t)
                        );
                        if (!overdue.length) return <p className="email-empty">No overdue tasks in Odoo.</p>;
                        return overdue.map(task => {
                          const daysLate = Math.floor((Date.now() - new Date(String(task.deadline).slice(0, 10)).getTime()) / 86400000);
                          const assigneeNames = (task.assignees || []).map(uid => odooUserFor(uid)?.name).filter(Boolean);
                          return (
                            <article className="odoo-item" key={task.id}>
                              <strong>{task.name}</strong>
                              <span>{task.project || "No project"} / <em style={{ color: "var(--text-muted)" }}>{task.stage}</em></span>
                              {assigneeNames.length > 0 && <span style={{ fontSize: "12px", color: "var(--text-muted)" }}><ArrowRight size={12} /> {assigneeNames.join(", ")}</span>}
                              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                                <span className="badge delayed">{daysLate} day{daysLate !== 1 ? "s" : ""} late</span>
                                <small style={{ color: "var(--text-muted)" }}>Due: {String(task.deadline).slice(0, 10)}</small>
                              </div>
                              <button type="button" className="crm-detail-link" onClick={() => setSelectedTask(task)}>Open task</button>
                            </article>
                          );
                        });
                      })()}
                    </div>
                  </div>
                  <div className="panel">
                    <div className="panel-head">
                      <div><p className="eyebrow">account.move</p><h2>Invoices</h2></div>
                    </div>
                    <div className="odoo-list">
                      {coInvoices.length ? coInvoices.slice(0, 10).map((invoice) => {
                        const outstanding = Number(invoice.amountResidual || 0);
                        const total = Number(invoice.amountTotal || 0);
                        const today = new Date().toISOString().slice(0, 10);
                        const isPastDue = invoice.dueDate && invoice.dueDate < today && invoice.paymentState !== "paid";
                        return (
                          <article className="odoo-item" key={invoice.id}>
                            <div className="odoo-item-line">
                              <strong>{invoice.name}</strong>
                              <span className={`status ${invoice.paymentState || "open"}`}>{invoice.paymentState || invoice.state || "open"}</span>
                            </div>
                            <span>{invoice.partner || "No customer"} / {invoice.currency || "LE"} {total.toLocaleString()}</span>
                            {outstanding > 0 && <span style={{ fontSize: "12px", color: isPastDue ? "var(--danger)" : "var(--warning)" }}>Outstanding: {invoice.currency || "LE"} {outstanding.toLocaleString()}</span>}
                            <small style={{ color: isPastDue ? "var(--danger)" : "var(--text-muted)" }}>Due {invoice.dueDate || "n/a"}{isPastDue ? " — OVERDUE" : ""}</small>
                          </article>
                        );
                      }) : <p className="email-empty">No invoices returned from Odoo.</p>}
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* ── COO — Operational Overview ── */}
            {roleKey === "coo" && (
              <section className="role-dashboard">
                <div className="exec-main-grid">
                  <div className="panel wide">
                    <div className="panel-head">
                      <div><p className="eyebrow">Operations</p><h2>Project pipeline</h2></div>
                      <ClipboardList size={22} />
                    </div>
                    <div className="project-list compact">
                      {projectsWithTasks.length ? projectsWithTasks.slice(0, 8).map((project) => (
                        <button type="button" className="project-card" key={project.id} onClick={() => setActivePage("projects")}>
                          <strong>{project.name}</strong>
                          <span>{project.partner || "No client"} / {project.totalTasks} task{project.totalTasks === 1 ? "" : "s"}</span>
                          <div className="progress-track"><div style={{ width: `${project.progress}%` }} /></div>
                        </button>
                      )) : <article className="ticket-empty"><strong>No projects loaded.</strong><span>Refresh Odoo integration.</span></article>}
                    </div>
                  </div>
                  <div className="panel">
                    <div className="panel-head">
                      <div><p className="eyebrow">Tasks</p><h2>Needs attention</h2></div>
                    </div>
                    <div className="odoo-list">
                      {activeScopedTasks.slice(0, 8).map((task) => {
                        const assigneeNames = (task.assignees || []).map((uid) => odooUserFor(uid)?.name).filter(Boolean);
                        const today = new Date().toISOString().slice(0, 10);
                        const overdue = task.deadline && task.deadline < today;
                        return (
                          <article className="odoo-item" key={task.id}>
                            <strong>{task.name}</strong>
                            <span>{task.project || "No project"} / <em style={{ color: "var(--text-muted)" }}>{task.stage || "No stage"}</em></span>
                            {assigneeNames.length > 0 && <span style={{ fontSize: "12px", color: "var(--text-muted)" }}><ArrowRight size={12} /> {assigneeNames.join(", ")}</span>}
                            {task.deadline && <small style={{ color: overdue ? "var(--danger)" : "var(--success)" }}>{overdue ? "Overdue: " : "Due: "}{task.deadline}</small>}
                            <button type="button" className="crm-detail-link" onClick={() => setSelectedTask(task)}>Open</button>
                          </article>
                        );
                      })}
                      {!activeScopedTasks.length && <p className="email-empty">No active tasks.</p>}
                    </div>
                  </div>
                  <div className="panel">
                    <div className="panel-head">
                      <div><p className="eyebrow">Communications</p><h2>Email items</h2></div>
                      <Mail size={22} />
                    </div>
                    <div className="odoo-list">
                      {emailItems.slice(0, 6).map((email) => (
                        <article className="odoo-item" key={email.id}>
                          <strong>{email.subject}</strong>
                          <span>{email.sender} / {email.status}</span>
                          <button type="button" className="crm-detail-link" onClick={() => { setActivePage("email"); setSelectedEmail(email); }}>Open</button>
                        </article>
                      ))}
                      {!emailItems.length && <p className="email-empty">No email items.</p>}
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* ── HR Head — People & Client Overview ── */}
            {roleKey === "hr_head" && (
              <section className="role-dashboard">
                <div className="exec-main-grid">
                  <div className="panel wide">
                    <div className="panel-head">
                      <div><p className="eyebrow">People</p><h2>Employee task overview</h2></div>
                      <User size={22} />
                    </div>
                    <div className="odoo-list">
                      {odooData.users.length ? odooData.users.map((odooUser) => {
                        const userTasks = editedOdooTasks.filter((task) => (task.assignees || []).map(Number).includes(Number(odooUser.id)));
                        const openCount = userTasks.filter((t) => isActiveOdooTask(t)).length;
                        const today = new Date().toISOString().slice(0, 10);
                        const overdueTasks = userTasks.filter((t) => isActiveOdooTask(t) && t.deadline && t.deadline < today);
                        return (
                          <article className="odoo-item" key={odooUser.id}>
                            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                              {odooUser.image && <img src={odooAvatarSrc(odooUser)} alt="" style={{ width: "28px", height: "28px", borderRadius: "50%", objectFit: "cover" }} />}
                              <strong>{odooUser.name}</strong>
                            </div>
                            <span>{userTasks.length} total / <strong style={{ color: openCount > 3 ? "var(--danger)" : "var(--success)" }}>{openCount} open</strong>{overdueTasks.length > 0 ? <span style={{ color: "var(--danger)", marginLeft: "6px" }}>· {overdueTasks.length} overdue</span> : null}</span>
                            <div className="progress-track" style={{ marginTop: "4px" }}>
                              <div style={{ width: userTasks.length ? `${((userTasks.length - openCount) / userTasks.length) * 100}%` : "0%" }} />
                            </div>
                            {openCount > 0 && <p style={{ fontSize: "11px", color: "var(--text-muted)", marginTop: "4px" }}>{userTasks.filter((t) => isActiveOdooTask(t)).slice(0, 2).map((t) => t.name).join(" · ")}{openCount > 2 ? ` +${openCount - 2} more` : ""}</p>}
                          </article>
                        );
                      }) : <p className="email-empty">No Odoo users loaded.</p>}
                    </div>
                  </div>
                  <div className="panel">
                    <div className="panel-head">
                      <div><p className="eyebrow">Operations</p><h2>Active projects</h2></div>
                      <ClipboardList size={22} />
                    </div>
                    <div className="project-list compact">
                      {projectsWithTasks.slice(0, 6).map((project) => (
                        <button type="button" className="project-card" key={project.id} onClick={() => setActivePage("projects")}>
                          <strong>{project.name}</strong>
                          <span>{project.partner || "No client"} / {project.totalTasks} tasks</span>
                          <div className="progress-track"><div style={{ width: `${project.progress}%` }} /></div>
                        </button>
                      ))}
                      {!projectsWithTasks.length && <p className="email-empty">No projects loaded.</p>}
                    </div>
                  </div>
                  <div className="panel">
                    <div className="panel-head">
                      <div><p className="eyebrow">Communications</p><h2>Client email</h2></div>
                      <Mail size={22} />
                    </div>
                    <div className="odoo-list">
                      {emailItems.slice(0, 6).map((email) => (
                        <article className="odoo-item" key={email.id}>
                          <strong>{email.subject}</strong>
                          <span>{email.clientName} / {email.status}</span>
                          <button type="button" className="crm-detail-link" onClick={() => { setActivePage("email"); setSelectedEmail(email); }}>Open</button>
                        </article>
                      ))}
                      {!emailItems.length && <p className="email-empty">No email items.</p>}
                    </div>
                  </div>
                </div>
              </section>
            )}


            {/* ── Employee — Personal Work Dashboard ── */}
            {isEmployeeDashboard && (() => {
              const empSelectedProject = projectsWithTasks.find(p => Number(p.id) === Number(selectedProjectId)) || null;
              const empProjectTasks = empSelectedProject
                ? activeScopedTasks.filter(t => t.projectId === empSelectedProject.id || t.project === empSelectedProject.name)
                : activeScopedTasks;
              return (
                <section className="employee-dashboard-grid">
                  <div className="panel wide">
                    <div className="panel-head">
                      <div><p className="eyebrow">Assigned projects</p><h2>My work</h2></div>
                      <ClipboardList size={22} />
                    </div>
                    <div className="project-list compact">
                      {projectsWithTasks.length ? projectsWithTasks.slice(0, 6).map((project) => {
                        const isSelected = Number(project.id) === Number(selectedProjectId);
                        return (
                          <button
                            type="button"
                            className="project-card"
                            key={project.id}
                            onClick={() => setSelectedProjectId(isSelected ? null : project.id)}
                            style={{ border: isSelected ? "1px solid var(--accent)" : undefined, background: isSelected ? "rgba(var(--accent-rgb),0.1)" : undefined }}
                          >
                            <strong style={{ color: isSelected ? "var(--accent-strong)" : undefined }}>{project.name}</strong>
                            <span>{project.partner || "No client"} / {project.totalTasks} task{project.totalTasks === 1 ? "" : "s"}</span>
                            <div className="progress-track"><div style={{ width: `${project.progress}%` }} /></div>
                          </button>
                        );
                      }) : <article className="ticket-empty"><strong>No assigned projects.</strong><span>Odoo has no projects or tasks assigned to this employee.</span></article>}
                    </div>
                  </div>
                  <div className="panel">
                    <div className="panel-head">
                      <div>
                        <p className="eyebrow">Active tasks</p>
                        <h2>{empSelectedProject ? empSelectedProject.name : "All my tasks"}</h2>
                      </div>
                      {empSelectedProject && (
                        <button type="button" onClick={() => setSelectedProjectId(null)} style={{ background: "none", border: "none", color: "var(--text-dim)", cursor: "pointer", fontSize: "12px", padding: "4px 8px", borderRadius: "4px" }}>
                          Clear <X size={13} />
                        </button>
                      )}
                    </div>
                    <div className="odoo-list">
                      {empProjectTasks.length ? empProjectTasks.slice(0, 10).map((task) => {
                        const today = new Date().toISOString().slice(0, 10);
                        const overdue = task.deadline && String(task.deadline).slice(0, 10) < today;
                        return (
                          <article className="odoo-item" key={task.id}>
                            <strong>{task.name}</strong>
                            <span>{task.project || "No project"} / <em style={{ color: "var(--text-muted)" }}>{task.stage || "No stage"}</em></span>
                            {task.deadline && <small style={{ color: overdue ? "var(--danger)" : "var(--success)" }}>{overdue ? "Overdue: " : "Due: "}{String(task.deadline).slice(0, 10)}</small>}
                            <button type="button" className="crm-detail-link" onClick={() => setSelectedTask(task)}>Open</button>
                          </article>
                        );
                      }) : <p className="email-empty">{empSelectedProject ? `No active tasks in "${empSelectedProject.name}".` : "No active tasks assigned to you."}</p>}
                    </div>
                  </div>
                  <div className="panel">
                    <div className="panel-head">
                      <div><p className="eyebrow">Assigned email</p><h2>Email work</h2></div>
                      <Mail size={22} />
                    </div>
                    <div className="odoo-list">
                      {displayedEmailItems.slice(0, 6).map((email) => (
                        <article className="odoo-item" key={email.id}>
                          <strong>{email.subject}</strong>
                          <span>{email.sender} / {email.status}</span>
                          <button type="button" className="crm-detail-link" onClick={() => { setActivePage("email"); setSelectedEmail(email); }}>Open email</button>
                        </article>
                      ))}
                      {!displayedEmailItems.length && <p className="email-empty">No emails are assigned to this employee.</p>}
                    </div>
                  </div>
                </section>
              );
            })()}
          </>
  );
}

export default React.memo(DashboardView);
