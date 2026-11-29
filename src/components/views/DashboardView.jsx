import React from "react";
import {
  AlertTriangle, ArrowRight, BarChart3, Building2, CheckCircle2,
  ChevronLeft, ChevronRight, ClipboardList, Clock, FileText,
  Mail, OctagonAlert, Pencil, Plus, Send, User, Users, X
} from "lucide-react";
import { avatarStyle, catByIndex } from "../../lib/palette";
import { chatInitials } from "../../lib/format";
import { appPageKeys } from "../../lib/constants";
import { restrictedButtonProps } from "../../lib/permissions";
import PanelMove from "../PanelMove";
import { useActions } from "../../context/ActionsContext.js";

function DashboardView({
  activeScopedTasks, clientProgressGroups, coContacts, coInvoices, displayedEmailItems, editedOdooTasks, projectsWithTasks, scopedOdooTasks, visibleApps, pageMeta, brandName, dashCards, dashDrill, dashEdit, dashPanels, dashPicker, emailItems, odooData, odooLoading, pendingApprovals, quickTaskForm, selectedProjectId, setActivePage, setDashDrill, setDashEdit, setDashPicker, setQuickTaskForm, setSelectedEmail, setSelectedProjectId, setSelectedTask, canCustomizeKpis, canViewFinancialCharts, isEmployeeDashboard, currentAccountId, currentUserName, roleKey, aiMessages = [], chatInput = "", setChatInput = () => {}, chatBusy = false,
}) {
  const { isActiveOdooTask, moveDashPanel, odooUserFor, openApp, persistDashCards, resetDashCards, sendChatMessage, serviceNameOf } = useActions();

  function odooAvatarSrc(user) {
    if (!user?.image) return "";
    const b64 = user.image;
    if (b64.startsWith("PD9") || b64.startsWith("PHN")) return `data:image/svg+xml;base64,${b64}`;
    if (b64.startsWith("/9j/")) return `data:image/jpeg;base64,${b64}`;
    if (b64.startsWith("R0lG")) return `data:image/gif;base64,${b64}`;
    return `data:image/png;base64,${b64}`;
  }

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
    projects: { label: "Projects", value: projectsWithTasks.length, sub: "Active in Odoo", icon: <ClipboardList size={17} />, tint: "accent" },
    active_tasks: { label: "Active Tasks", value: activeScopedTasks.length, sub: "Not completed", icon: <BarChart3 size={17} />, tint: "accent" },
    delayed: { label: "Delayed Projects", value: delayedProjects, sub: delayedProjects ? "Needs attention" : "On track", badge: delayedProjects ? "Attention" : "", icon: <Clock size={17} />, tint: delayedProjects ? "danger" : "success" },
    active_clients: { label: "Active Clients", value: clientProgressGroups.length, sub: "With projects", icon: <Building2 size={17} />, tint: "accent" },
    completed_tasks: { label: "Completed Tasks", value: doneCount, sub: "Done in Odoo", icon: <CheckCircle2 size={17} />, tint: "success" },
    pending_tasks: { label: "Pending Tasks", value: pendingCount, sub: "Open tasks", icon: <Clock size={17} />, tint: "accent" },
    pending_confirmation: { label: "Pending Confirmation", value: ownPending.length, sub: "Awaiting review", icon: <Clock size={17} />, tint: "warning" },
    overdue_tasks: { label: "Overdue Tasks", value: overdueCount, sub: "Need follow-up", badge: overdueCount ? "Overdue" : "", icon: <OctagonAlert size={17} />, tint: "danger" },
    unassigned: { label: "Unassigned", value: unassignedCount, sub: "Need an owner", icon: <Users size={17} />, tint: "accent" },
    avg_completion: { label: "Avg Completion", value: `${avgCompletion}%`, sub: "Across projects", icon: <BarChart3 size={17} />, tint: "accent" },
    invoices: { label: "Invoices", value: coInvoices.length, sub: "Finance", icon: <FileText size={17} />, tint: "warning" },
    contacts: { label: "Contacts", value: coContacts.length, sub: "Partners in Odoo", icon: <Users size={17} />, tint: "accent" },
  };
  const order = Object.keys(LIB);
  const cards = dashCards.filter((id) => LIB[id]);
  const available = order.filter((id) => !cards.includes(id));
  const tBg = (t) => `rgba(var(--${t}-rgb), .14)`;
  const move = (i, dir) => { const j = i + dir; if (j < 0 || j >= cards.length) return; const n = [...cards]; [n[i], n[j]] = [n[j], n[i]]; persistDashCards(n); };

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

  const showRightRail = roleKey !== "client";
  const railEmails = (isEmployeeDashboard ? displayedEmailItems : (displayedEmailItems.length ? displayedEmailItems : emailItems)).slice(0, 4);
  const lastAiReply = [...aiMessages].reverse().find((m) => m && m.role !== "user" && m.answer);

  const renderTaskTableRows = (tasks, emptyMsg) => {
    if (!tasks.length) return <p className="email-empty">{emptyMsg}</p>;
    return (
      <div className="bento-table-wrap">
        <table className="bento-table">
          <thead>
            <tr>
              <th>Task Name</th>
              <th>Client / Project</th>
              <th>Assignee</th>
              <th>Due Date</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {tasks.map((task) => {
              const assigneeNames = (task.assignees || []).map((uid) => odooUserFor(uid)?.name).filter(Boolean);
              const primaryAssignee = assigneeNames[0] || "";
              const due = task.deadline ? String(task.deadline).slice(0, 10) : "";
              const overdue = due && due < dashToday && isActive(task);
              const stageLower = String(task.stage || "").toLowerCase();
              const statusKind = overdue ? "delayed" : (stageLower.includes("review") ? "review" : (isActive(task) ? "progress" : "done"));
              const statusLabel = overdue ? "Delayed" : (task.stage || (isActive(task) ? "In Progress" : "Done"));
              return (
                <tr key={task.id} className="bento-table-row" onClick={() => setSelectedTask(task)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelectedTask(task); } }}>
                  <td className="bento-td-title">
                    <strong>{task.name}</strong>
                  </td>
                  <td className="bento-td-muted">{task.project || "No project"}</td>
                  <td>
                    {primaryAssignee ? (
                      <span className="bento-assignee">
                        <span className="bento-avatar" style={avatarStyle(primaryAssignee)}>{chatInitials(primaryAssignee)}</span>
                        <span>{primaryAssignee}{assigneeNames.length > 1 ? ` +${assigneeNames.length - 1}` : ""}</span>
                      </span>
                    ) : (
                      <span className="bento-td-muted">Unassigned</span>
                    )}
                  </td>
                  <td className={`bento-td-date${overdue ? " is-late" : ""}`}>{due || "—"}</td>
                  <td>
                    <span className={`bento-status-pill is-${statusKind}`}>{statusLabel}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div className={`dash-bento-layout${showRightRail ? "" : " no-rail"}`}>
      <div className="dash-bento-main">
        {/* ── Your Apps Quick-Launch Strip ── */}
        {visibleApps.length > 0 && (
          <section className="panel app-launcher bento-reveal" aria-label="Your Apps">
            <div className="app-launcher-bar-head">
              <h2>Your Apps</h2>
              {canCustomizeKpis && (
                <div className="dash-edit-bar">
                  {dashEdit && <button type="button" className="secondary-action" style={{ height: "30px", fontSize: "12px" }} onClick={resetDashCards}>Reset</button>}
                  <button
                    type="button"
                    className={`dash-edit-btn${dashEdit ? " primary-action" : " secondary-action"}`}
                    onClick={() => setDashEdit((e) => !e)}
                    {...restrictedButtonProps(canCustomizeKpis)}
                  >
                    {dashEdit ? "Done" : <><Pencil size={13} /> Edit Dashboard</>}
                  </button>
                </div>
              )}
            </div>
            <div className="app-launcher-strip">
              {visibleApps.map((app) => {
                const Icon = app.icon;
                const pages = appPageKeys(app);
                return (
                  <button
                    type="button"
                    className="launch-strip-card"
                    key={app.id}
                    onClick={() => openApp(app)}
                    title={pages.map((p) => (pageMeta[p] || {}).label || p).join(" · ")}
                  >
                    <span className="launch-strip-ico"><Icon size={17} /></span>
                    <span className="launch-strip-nm">{app.label}</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* ── KPI Bento Cards ── */}
        <section className="bento-reveal" aria-label="Key Metrics">
          <div className="dash-cards">
            {cards.map((id, i) => {
              const m = LIB[id];
              const dd = dashEdit ? null : drillFor(id);
              return (
                <div
                  className={`hl-kpi${dashEdit ? " editing" : (dd ? " drillable" : "")}`}
                  key={id}
                  onClick={dd ? () => setDashDrill(dd) : undefined}
                  role={dd ? "button" : undefined}
                  title={dd ? "Click to see the underlying records" : undefined}
                >
                  {dashEdit && (
                    <div className="dash-card-tools">
                      <button type="button" onClick={(e) => { e.stopPropagation(); move(i, -1); }} disabled={i === 0} aria-label="Move left"><ChevronLeft size={14} /></button>
                      <button type="button" onClick={(e) => { e.stopPropagation(); move(i, 1); }} disabled={i === cards.length - 1} aria-label="Move right"><ChevronRight size={14} /></button>
                      <button type="button" className="rm" onClick={(e) => { e.stopPropagation(); persistDashCards(cards.filter((x) => x !== id)); }} aria-label="Remove"><X size={14} /></button>
                    </div>
                  )}
                  <div className="hl-kpi-top">
                    <span className="hl-kpi-icon" style={{ background: tBg(m.tint), color: `var(--${m.tint})` }}>{m.icon}</span>
                    {!dashEdit && m.badge && <span className={`hl-kpi-badge is-${m.tint}`}>{m.badge}</span>}
                  </div>
                  <div className="hl-kpi-label">{m.label}</div>
                  <div className="hl-kpi-val">{m.value}</div>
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
                    {available.map((id) => {
                      const m = LIB[id];
                      return (
                        <button type="button" key={id} className="dash-picker-item" onClick={() => { persistDashCards([...cards, id]); setDashPicker(false); }}>
                          <span className="hl-kpi-icon" style={{ background: tBg(m.tint), color: `var(--${m.tint})` }}>{m.icon}</span>
                          <div className="dash-picker-meta"><strong>{m.label}</strong><span>{m.value}</span></div>
                        </button>
                      );
                    })}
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
        </section>

        {/* ── CEO / Admin — Executive Bento Grid ── */}
        {canViewFinancialCharts && roleKey !== "cfo" && (
          <section className="role-dashboard bento-reveal">
            <div className="exec-panels-grid">
              {(() => {
                const __panels = {
                  service_mix: (
                    <div className="panel exec-panel-cell" key="service_mix">
                      <PanelMove id="service_mix" editing={dashEdit} order={dashPanels} onMove={moveDashPanel} />
                      <div className="panel-head">
                        <div><h2>Service Mix</h2></div>
                      </div>
                      {(() => {
                        const per = {};
                        projectsWithTasks.forEach((p) => { const s = serviceNameOf(p).split("(")[0].trim() || "Other"; per[s] = (per[s] || 0) + 1; });
                        const rows = Object.entries(per).sort((a, b) => b[1] - a[1]);
                        const total = rows.reduce((acc, r) => acc + r[1], 0) || 1;
                        if (!rows.length) return <p className="email-empty">No active projects to chart.</p>;
                        return (
                          <div className="svc-mix-list bento-svc-list">
                            {rows.slice(0, 6).map(([name, n]) => {
                              const pct = Math.round((n / total) * 100);
                              return (
                                <div className="bento-svc-row" key={name}>
                                  <div className="bento-svc-track">
                                    <div className="bento-svc-fill" style={{ width: `${Math.max(18, pct)}%` }}>
                                      <span>{name}</span>
                                    </div>
                                    <span className="bento-svc-pct">{pct}%</span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })()}
                    </div>
                  ),
                  active_projects: (
                    <div className="panel exec-panel-cell" key="active_projects">
                      <PanelMove id="active_projects" editing={dashEdit} order={dashPanels} onMove={moveDashPanel} />
                      <div className="panel-head">
                        <div><h2>Active Project List</h2></div>
                        <button type="button" className="crm-detail-link" onClick={() => setActivePage("projects")}>View all</button>
                      </div>
                      <div className="bento-proj-list">
                        {projectsWithTasks.length ? projectsWithTasks.slice(0, 6).map((project) => (
                          <button type="button" className="bento-proj-row" key={project.id} onClick={() => setActivePage("projects")}>
                            <span className="bento-proj-name" title={project.name}>{project.name}</span>
                            <span className="bento-proj-bar"><span style={{ width: `${project.progress}%` }} /></span>
                            <span className="bento-proj-pct">{project.progress}%</span>
                          </button>
                        )) : <article className="ticket-empty"><strong>No Odoo projects returned.</strong><span>Refresh Odoo integration.</span></article>}
                      </div>
                    </div>
                  ),
                  active_tasks: (
                    <div className="panel exec-panel-cell exec-panel-wide" key="active_tasks">
                      <PanelMove id="active_tasks" editing={dashEdit} order={dashPanels} onMove={moveDashPanel} />
                      <div className="panel-head">
                        <div><h2>Active &amp; Delayed Tasks</h2></div>
                        <button type="button" className="crm-detail-link" onClick={() => setActivePage("projects")}>Open Projects</button>
                      </div>
                      {renderTaskTableRows(activeScopedTasks.slice(0, 8), "No active Odoo tasks returned.")}
                    </div>
                  ),
                  delayed_tasks: (
                    <div className="panel exec-panel-cell exec-panel-wide" key="delayed_tasks">
                      <PanelMove id="delayed_tasks" editing={dashEdit} order={dashPanels} onMove={moveDashPanel} />
                      <div className="panel-head">
                        <div><h2>Overdue Risk Queue</h2></div>
                        <AlertTriangle size={18} style={{ color: "var(--warning)" }} />
                      </div>
                      {(() => {
                        const overdue = editedOdooTasks.filter((t) => t.deadline && String(t.deadline).slice(0, 10) < dashToday && isActiveOdooTask(t));
                        return renderTaskTableRows(overdue.slice(0, 8), "No overdue tasks in Odoo.");
                      })()}
                    </div>
                  ),
                };
                return dashPanels.map((pid) => __panels[pid]).filter(Boolean);
              })()}
            </div>
          </section>
        )}

        {/* ── CFO — Financial Overview ── */}
        {canViewFinancialCharts && roleKey === "cfo" && (
          <section className="role-dashboard bento-reveal">
            <div className="exec-bottom-grid">
              <div className="panel">
                <div className="panel-head">
                  <div><p className="eyebrow">Odoo tasks — overdue</p><h2>Delayed tasks</h2></div>
                  <AlertTriangle size={18} style={{ color: "var(--danger)" }} />
                </div>
                {(() => {
                  const overdue = editedOdooTasks.filter((t) => t.deadline && String(t.deadline).slice(0, 10) < dashToday && isActiveOdooTask(t));
                  return renderTaskTableRows(overdue.slice(0, 8), "No overdue tasks in Odoo.");
                })()}
              </div>
              <div className="panel">
                <div className="panel-head">
                  <div><p className="eyebrow">account.move</p><h2>Invoices</h2></div>
                </div>
                <div className="odoo-list">
                  {coInvoices.length ? coInvoices.slice(0, 10).map((invoice) => {
                    const outstanding = Number(invoice.amountResidual || 0);
                    const total = Number(invoice.amountTotal || 0);
                    const isPastDue = invoice.dueDate && invoice.dueDate < dashToday && invoice.paymentState !== "paid";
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
          <section className="role-dashboard bento-reveal">
            <div className="exec-panels-grid">
              <div className="panel exec-panel-cell">
                <div className="panel-head">
                  <div><p className="eyebrow">Operations</p><h2>Project pipeline</h2></div>
                  <ClipboardList size={18} />
                </div>
                <div className="bento-proj-list">
                  {projectsWithTasks.length ? projectsWithTasks.slice(0, 8).map((project) => (
                    <button type="button" className="bento-proj-row" key={project.id} onClick={() => setActivePage("projects")}>
                      <span className="bento-proj-name">{project.name}</span>
                      <span className="bento-proj-bar"><span style={{ width: `${project.progress}%` }} /></span>
                      <span className="bento-proj-pct">{project.progress}%</span>
                    </button>
                  )) : <article className="ticket-empty"><strong>No projects loaded.</strong><span>Refresh Odoo integration.</span></article>}
                </div>
              </div>
              <div className="panel exec-panel-cell">
                <div className="panel-head">
                  <div><p className="eyebrow">Tasks</p><h2>Needs attention</h2></div>
                </div>
                <div className="odoo-list">
                  {activeScopedTasks.slice(0, 6).map((task) => {
                    const assigneeNames = (task.assignees || []).map((uid) => odooUserFor(uid)?.name).filter(Boolean);
                    const overdue = task.deadline && task.deadline < dashToday;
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
            </div>
          </section>
        )}

        {/* ── HR Head — People & Client Overview ── */}
        {roleKey === "hr_head" && (
          <section className="role-dashboard bento-reveal">
            <div className="exec-panels-grid">
              <div className="panel exec-panel-cell exec-panel-wide">
                <div className="panel-head">
                  <div><p className="eyebrow">People</p><h2>Employee task overview</h2></div>
                  <User size={18} />
                </div>
                <div className="odoo-list">
                  {odooData.users.length ? odooData.users.map((odooUser) => {
                    const userTasks = editedOdooTasks.filter((task) => (task.assignees || []).map(Number).includes(Number(odooUser.id)));
                    const openCount = userTasks.filter((t) => isActiveOdooTask(t)).length;
                    const overdueTasks = userTasks.filter((t) => isActiveOdooTask(t) && t.deadline && t.deadline < dashToday);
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
            </div>
          </section>
        )}

        {/* ── Employee — Personal Work Dashboard ── */}
        {isEmployeeDashboard && (() => {
          const empSelectedProject = projectsWithTasks.find((p) => Number(p.id) === Number(selectedProjectId)) || null;
          const empProjectTasks = empSelectedProject
            ? activeScopedTasks.filter((t) => t.projectId === empSelectedProject.id || t.project === empSelectedProject.name)
            : activeScopedTasks;
          return (
            <section className="exec-panels-grid bento-reveal">
              <div className="panel exec-panel-cell">
                <div className="panel-head">
                  <div><p className="eyebrow">Assigned projects</p><h2>My work</h2></div>
                  <ClipboardList size={18} />
                </div>
                <div className="bento-proj-list">
                  {projectsWithTasks.length ? projectsWithTasks.slice(0, 6).map((project) => {
                    const isSelected = Number(project.id) === Number(selectedProjectId);
                    return (
                      <button
                        type="button"
                        className={`bento-proj-row${isSelected ? " is-selected" : ""}`}
                        key={project.id}
                        onClick={() => setSelectedProjectId(isSelected ? null : project.id)}
                      >
                        <span className="bento-proj-name">{project.name}</span>
                        <span className="bento-proj-bar"><span style={{ width: `${project.progress}%` }} /></span>
                        <span className="bento-proj-pct">{project.progress}%</span>
                      </button>
                    );
                  }) : <article className="ticket-empty"><strong>No assigned projects.</strong><span>Odoo has no projects or tasks assigned to this employee.</span></article>}
                </div>
              </div>
              <div className="panel exec-panel-cell">
                <div className="panel-head">
                  <div>
                    <p className="eyebrow">Active tasks</p>
                    <h2>{empSelectedProject ? empSelectedProject.name : "All my tasks"}</h2>
                  </div>
                  {empSelectedProject && (
                    <button type="button" className="crm-detail-link" onClick={() => setSelectedProjectId(null)}>
                      Clear <X size={13} />
                    </button>
                  )}
                </div>
                <div className="odoo-list">
                  {empProjectTasks.length ? empProjectTasks.slice(0, 8).map((task) => {
                    const overdue = task.deadline && String(task.deadline).slice(0, 10) < dashToday;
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
            </section>
          );
        })()}
      </div>

      {/* ── Right Docked Rail: Kozman AI Assistant + Email Center ── */}
      {showRightRail && (
        <aside className="dash-bento-rail bento-reveal" aria-label="Workspace Assistant and Inbox">
          <section className="panel dash-ai-card">
            <div className="dash-ai-hero">
              <div className="dash-ai-prism" aria-hidden="true">
                <svg width="86" height="82" viewBox="0 0 86 82" fill="none">
                  <defs>
                    <linearGradient id="kzPrismA" x1="16" y1="8" x2="64" y2="72" gradientUnits="userSpaceOnUse">
                      <stop stopColor="#F8E4BE" />
                      <stop offset="0.5" stopColor="#D3AD68" />
                      <stop offset="1" stopColor="#7A5E22" />
                    </linearGradient>
                    <linearGradient id="kzPrismB" x1="43" y1="8" x2="78" y2="66" gradientUnits="userSpaceOnUse">
                      <stop stopColor="#E8D0A4" stopOpacity="0.95" />
                      <stop offset="1" stopColor="#3B2E1A" stopOpacity="0.9" />
                    </linearGradient>
                    <linearGradient id="kzPrismC" x1="10" y1="54" x2="76" y2="74" gradientUnits="userSpaceOnUse">
                      <stop stopColor="#F1CF9D" stopOpacity="0.85" />
                      <stop offset="1" stopColor="#9A7838" stopOpacity="0.7" />
                    </linearGradient>
                  </defs>
                  <polygon points="43,6 10,56 43,72" fill="url(#kzPrismA)" opacity="0.92" />
                  <polygon points="43,6 76,56 43,72" fill="url(#kzPrismB)" />
                  <polygon points="43,6 43,42 10,56" fill="#FFF3D6" opacity="0.28" />
                  <polygon points="10,56 43,72 76,56 43,48" fill="url(#kzPrismC)" opacity="0.55" />
                  <path d="M43 6L10 56L43 72L76 56Z" stroke="#F1CF9D" strokeOpacity="0.6" strokeWidth="1.2" />
                  <path d="M43 6V72" stroke="#FFF4D8" strokeOpacity="0.45" strokeWidth="1" />
                </svg>
              </div>
            </div>
            <div className="dash-ai-copy">
              <h2>{brandName} AI Assistant</h2>
              <p>
                {lastAiReply
                  ? String(lastAiReply.answer).slice(0, 150) + (String(lastAiReply.answer).length > 150 ? "…" : "")
                  : `${projectsWithTasks.length} active project${projectsWithTasks.length === 1 ? "" : "s"} tracked. ${overdueCount ? `${overdueCount} overdue task${overdueCount === 1 ? "" : "s"} await partner review.` : "All active audit schedules are on track."}`}
              </p>
              {lastAiReply && (
                <button type="button" className="crm-detail-link" onClick={() => setActivePage("ai")}>
                  Open full conversation
                </button>
              )}
            </div>
            <form
              className="dash-ai-composer"
              onSubmit={(e) => {
                e.preventDefault();
                if (!chatInput.trim() || chatBusy) return;
                sendChatMessage(chatInput);
                setActivePage("ai");
              }}
            >
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Ask about overdue audits or client closings..."
                aria-label="Ask Kozman AI"
              />
              <button type="submit" className="dash-ai-send" disabled={chatBusy || !chatInput.trim()} aria-label="Send to Kozman AI">
                <Send size={14} />
              </button>
            </form>
          </section>

          <section className="panel dash-email-card">
            <div className="panel-head">
              <h2>Email Center</h2>
              <button type="button" className="crm-detail-link" onClick={() => setActivePage("email")}>View all</button>
            </div>
            <div className="dash-email-list">
              {railEmails.length ? railEmails.map((email) => {
                const needsReply = /needs reply|pending|unread/i.test(String(email.status || "Needs reply"));
                return (
                  <button
                    type="button"
                    className="dash-email-item"
                    key={email.id}
                    onClick={() => { setSelectedEmail(email); }}
                  >
                    <span className="dash-email-ico" aria-hidden="true"><Mail size={14} /></span>
                    <span className="dash-email-body">
                      <span className="dash-email-top">
                        <strong>{email.sender || email.clientName || "Client"}</strong>
                        <small>{email.receivedTime || ""}</small>
                      </span>
                      <span className="dash-email-sub">
                        <span className="dash-email-subj">{email.subject}</span>
                        <span className={`dash-email-pill${needsReply ? " is-gold" : ""}`}>{email.status || "Needs reply"}</span>
                      </span>
                    </span>
                  </button>
                );
              }) : (
                <p className="email-empty">No recent emails.</p>
              )}
            </div>
          </section>
        </aside>
      )}
    </div>
  );
}

export default React.memo(DashboardView);
