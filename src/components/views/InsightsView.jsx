import React from "react";
import { AlertTriangle, ArrowRight, BarChart3, Building2, Calendar, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Circle, Clock, Diamond, Download, Hourglass, OctagonAlert, PartyPopper, Square, Triangle, TrendingUp, Users } from "lucide-react";
import { STATUS, avatarStyle, catTintByIndex, statusTint } from "../../lib/palette";
import { MANAGER_NAMES } from "../../lib/constants";
import { useActions } from "../../context/ActionsContext.js";

// Phase 3 view #11 — extraction of the "insights" (Kozman Insights) view. ~590 lines. Owns NO state.
// The second of the hard three; unblocked once clientProgressGroups was memoized (5567586).
//
// MAPPED BY THE RULE 8 GATE FIRST (tools/block-deps.mjs insights): block src/App.jsx:4289-4878, 41
// free identifiers enumerated from the AST before a line was written; 0 unresolved.
//
// §4 — owns ZERO view-local useState. Every insights atom (insightsTab / calOffset / workloadCap /
// insightsEmpOpen / overduePrioFilter) is App useState ABOVE the block, passed as value+setter props.
//   * insightsEmpOpen — the employee slide-in overlay renders IN this view, but its Escape lives in
//     App's global chain (handler + dep array). So the Escape STAYS in App and is NOT relocated; only
//     the overlay JSX + its setInsightsEmpOpen close move. The activityModal double-close trap is
//     avoided by construction (nothing relocated), exactly as in crm/projects.
//   * NO busy-flags — the view issues no POST/PATCH/DELETE. exportInsights builds a client-side CSV
//     Blob and clicks an <a download>; it is not a network write, so nothing is MUST_SURVIVE.
//
// MOVED IN — overdueTasksList (+ its private helper daysBetween), both insights-only (refCount 0
// outside this view). Computed HERE rather than passed: a view-only derivation as a prop would be
// memo theatre (Rule 5), forcing App to memoize an insights-only value as scaffolding; un-memoized
// INSIDE the view is harmless — it cannot affect InsightsView's own React.memo, which compares props.
// The allServiceNames / pendingEngagements precedent. Bodies COPIED verbatim from App (2344, 2347-58).
//   * isEmployeeDashboard is copied with it (the ternary scopedOdooTasks : editedOdooTasks) — dropping
//     it would silently widen the list from scoped to all tasks (the crm dropped-clause class).
//
// currentUser is rebuilt every render (Rule 3), so the block's three reads are passed as primitives:
//   currentUser.roleKey -> roleKey · currentUser.id -> currentUserId · currentUser.odooId -> currentUserOdooId
// Shared helpers isActiveOdooTask / serviceNameOf / clientNameOf / odooUserFor come from ActionsContext
// (already carried in the bags — no new entries, no TDZ work). STATUS / avatarStyle / catTintByIndex /
// statusTint / MANAGER_NAMES resolve to lib imports, not the bag.

function InsightsView({
  insightsTab, setInsightsTab, calOffset, setCalOffset, workloadCap, setWorkloadCap,
  insightsEmpOpen, setInsightsEmpOpen, overduePrioFilter, setOverduePrioFilter,
  odooData, teamAssignments, clientProgressGroups, projectsWithTasks,
  dashboardUsers, editedOdooTasks, scopedOdooTasks,
  setActivePage, setSelectedClientName, setSelectedTask,
  canAssignEmployees,
  roleKey, currentUserId, currentUserOdooId,
  isEmployeeDashboard, todayStr, brandName,
}) {
  const { isActiveOdooTask, serviceNameOf, clientNameOf, odooUserFor } = useActions();

  // Moved in from App (insights-only; see header). daysBetween reads the todayStr prop.
  const daysBetween = (dateStr) => Math.floor((new Date(todayStr) - new Date(String(dateStr).slice(0, 10))) / 86400000);
  const overdueTasksList = (isEmployeeDashboard ? scopedOdooTasks : editedOdooTasks)
    .filter((t) => isActiveOdooTask(t) && t.deadline && String(t.deadline).slice(0, 10) < todayStr)
    .map((t) => {
      const proj = projectsWithTasks.find((p) => p.id === t.projectId || p.name === t.project);
      return {
        ...t,
        clientName: proj ? clientNameOf(proj) : (t.project || "—"),
        serviceName: proj ? serviceNameOf(proj) : "",
        daysOverdue: daysBetween(t.deadline)
      };
    })
    .sort((a, b) => b.daysOverdue - a.daysOverdue);

          // ── shared helpers ──
          const initials = (n = "") => n.split(" ").slice(0, 2).map(w => w[0] || "").join("").toUpperCase() || "—";
          const av = avatarStyle;  // fill + readable ink, keyed on the person's/client's NAME (never id)
          // priority scale (reference prioMap): [color, tintBg, glyph]
          const PRIO = { Critical: [STATUS.danger, statusTint("danger"), Diamond], High: [STATUS.warning, statusTint("warning"), Triangle], Normal: [STATUS.info, statusTint("info"), Square], Low: [STATUS.neutral, statusTint("neutral"), ChevronDown] };
          // NOTE: Odoo project.task priority only distinguishes Normal('0')/High('1') by default; Critical/Low appear only if a 4-level priority is configured in Odoo.
          const prioName = (p) => { const s = String(p); return s === "3" ? "Critical" : s === "2" ? "High" : s === "1" ? "Normal" : "Low"; }; // Odoo project.task.priority: 0=Low 1=Normal 2=High 3=Critical
          const prioLabel = (p) => prioName(p);
          const prioColor = (p) => PRIO[prioName(p)][0];
          const prioGlyph = (p) => { const G = PRIO[prioName(p)][2]; return <G size={10} />; };
          const prioTint = (p) => PRIO[prioName(p)][1];
          // status from the task's Odoo stage
          const statusOf = (t) => {
            const s = String(t.stage || "").toLowerCase();
            if (s.includes("review")) return ["Review", "var(--text)", catTintByIndex(4)];   // stage (identity): cat-5 violet FILL, ink text (cat slots aren't text-safe — one rule: colour=status, ink=categorical)
            if (s.includes("block")) return ["Blocked", STATUS.danger, statusTint("danger")];
            if (s.includes("to do") || s.includes("todo") || s.includes("new") || s.includes("backlog")) return ["To Do", STATUS.neutral, statusTint("neutral")];
            return ["In Progress", STATUS.info, statusTint("info")];   // active = healthy, not a warning
          };
          const fmtDate = (d) => (d ? new Date(String(d).slice(0, 10)).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "—");
          // tiny SVG charts (presentational)
          const Area = ({ values, color = "var(--accent)" }) => {
            const max = Math.max(1, ...values), n = values.length;
            const pts = values.map((v, i) => [n === 1 ? 0 : (i / (n - 1)) * 100, 40 - (v / max) * 36]);
            const line = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");
            const area = `${line} L100 40 L0 40 Z`;
            return (
              <svg viewBox="0 0 100 40" preserveAspectRatio="none" style={{ display: "block", width: "100%", height: "100%" }}>
                <defs><linearGradient id="kzArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity="0.28" /><stop offset="100%" stopColor={color} stopOpacity="0" /></linearGradient></defs>
                <path d={area} fill="url(#kzArea)" />
                <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
              </svg>
            );
          };
          const Spark = ({ values, color = "var(--accent)" }) => {
            const max = Math.max(1, ...values), n = values.length;
            const line = values.map((v, i) => `${i ? "L" : "M"}${n === 1 ? 0 : (i / (n - 1)) * 100} ${26 - (v / max) * 22}`).join(" ");
            return <svg viewBox="0 0 100 26" preserveAspectRatio="none" style={{ display: "block", width: "90px", height: "26px" }}><path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" /></svg>;
          };
          const TODO = "—"; // NOTE: connect to time-tracking — hours / utilization / velocity / on-time / delivery-speed / trends are not present in Odoo project.task

          // ── derived data from existing sources ──
          // Round 7: the old CRM's lead-name set is gone with its data source; portal (share) users stay out of the team by their own flag.
          const team = odooData.users.filter(u => !/odoobot|administrator|portal/i.test(u.name) && !u.share);
          const allTasks = editedOdooTasks;
          const overdue = overdueTasksList; // {id,name,clientName,serviceName,daysOverdue,assignees,deadline,priority,project,...}
          // ── task effort (hours) ── Est = Odoo allocated_hours (set on creation); fallback avg for older tasks.
          const DEFAULT_TASK_HOURS = 3; // NOTE: fallback when a task predates allocated_hours seeding
          const estOf = (t) => (Number(t.allocatedHours) > 0 ? Number(t.allocatedHours) : DEFAULT_TASK_HOURS);
          // INS-5: removed synthetic workedOf/leftOf (no Odoo timesheet module → "Worked"/"Left" were always 0/full for active tasks).
          // INS-3 fix: REAL monthly completion — count DONE tasks by their (staggered) deadline month, which reflects the
          // engagement closing-month cadence. (A weekly view misled because the bulk-completed history clusters every
          // stage-update timestamp at "now"; the deadline month is the meaningful axis.)
          const monthBuckets = (count) => { const out = []; const now = new Date(); for (let i = count - 1; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); out.push({ ym: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, label: d.toLocaleString(undefined, { month: "short" }) }); } return out; };
          const completedByMonth = (taskArr, count = 6) => monthBuckets(count).map((m) => (taskArr || []).filter((t) => !isActiveOdooTask(t) && String(t.deadline || "").slice(0, 7) === m.ym).length);
          const monthLabels = (count = 6) => monthBuckets(count).map((m) => m.label);
          const win6Done = (taskArr) => completedByMonth(taskArr, 6).reduce((s, n) => s + n, 0); // tasks completed in the last 6 months
          const _nowYm = new Date(); const curYm = `${_nowYm.getFullYear()}-${String(_nowYm.getMonth() + 1).padStart(2, "0")}`; // local — matches monthBuckets (avoids UTC month-boundary drift)
          const tasksForUser = (uid) => allTasks.filter((t) => (t.assignees || []).includes(uid));
          const filteredOverdue = overdue.filter(t => overduePrioFilter === "all" || prioLabel(t.priority).toLowerCase() === overduePrioFilter);
          const overdueByClient = (() => {
            const m = {};
            filteredOverdue.forEach(t => { (m[t.clientName] = m[t.clientName] || []).push(t); });
            return Object.entries(m).sort((a, b) => b[1].length - a[1].length);
          })();

          // T1: Progress is merged in as the "Delivery" tab. Managers see ONLY Delivery, scoped to their team + assigned clients.
          const isMgrInsights = roleKey === "manager";
          const insightsTabs = isMgrInsights
            ? [{ key: "delivery", label: "Delivery", icon: <BarChart3 size={15} /> }]
            : [
                { key: "overdue", label: "Overdue Tasks", icon: <AlertTriangle size={15} /> },
                { key: "clients", label: "Client Progress", icon: <Building2 size={15} /> },
                { key: "employees", label: "Employees", icon: <Users size={15} /> },
                { key: "workload", label: "Workload", icon: <TrendingUp size={15} /> },
                { key: "calendar", label: "Calendar", icon: <Clock size={15} /> },
                { key: "delivery", label: "Delivery", icon: <BarChart3 size={15} /> },
              ];
          const activeInsTab = insightsTabs.some((t) => t.key === insightsTab) ? insightsTab : insightsTabs[0].key;

          function exportInsights() {
            let rows = [];
            if (activeInsTab === "overdue") {
              rows = [["Client", "Task", "Service", "Assignee", "Due", "Days late", "Priority"]];
              filteredOverdue.forEach(t => rows.push([t.clientName, t.name, t.serviceName, (t.assignees || []).map(id => odooUserFor(id)?.name).filter(Boolean).join("; "), fmtDate(t.deadline), t.daysOverdue, prioLabel(t.priority)]));
            } else if (activeInsTab === "clients") {
              rows = [["Client", "Services", "Progress %", "Tasks done", "Total tasks", "Overdue"]];
              clientProgressGroups.forEach(g => rows.push([g.client, g.projects.length, g.progress, g.doneTasks, g.totalTasks, g.overdueCount]));
            } else {
              rows = [["Employee", "Role", "Done", "Active", "Delayed"]];
              team.forEach(u => {
                const done = allTasks.filter(t => (t.assignees || []).includes(u.id) && !isActiveOdooTask(t)).length;
                const act = allTasks.filter(t => (t.assignees || []).includes(u.id) && isActiveOdooTask(t)).length;
                const del = overdue.filter(t => (t.assignees || []).includes(u.id)).length;
                rows.push([u.name, (MANAGER_NAMES.includes(u.name) ? "Manager" : "Team member"), done, act, del]);
              });
            }
            const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
            const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = `kozman-insights-${insightsTab}.csv`; a.click();
          }

          return (
            <section className="insights-page">
              <div className="odoo-header">
                <div><p className="eyebrow">Analytics</p><h2>{brandName} Insights</h2><span>Overdue tasks, client progress &amp; team performance</span></div>
                <button type="button" className="primary-action" onClick={exportInsights}><Download size={16} /> Export Report</button>
              </div>

              {/* sub-tab pill bar */}
              <div className="insights-tabs">
                {insightsTabs.map(tb => (
                  <button key={tb.key} type="button" className={`insights-tab${activeInsTab === tb.key ? " on" : ""}`} onClick={() => setInsightsTab(tb.key)}>
                    {tb.icon}{tb.label}
                  </button>
                ))}
              </div>

              {/* ===== TAB 1: OVERDUE ===== */}
              {activeInsTab === "overdue" && (() => {
                const clientsAffected = new Set(overdue.map(t => t.clientName)).size; // INS-6: real — was always-0 "Critical" (Odoo priority unused in seed)
                const unassigned = overdue.filter(t => !(t.assignees || []).length).length;
                const avgLate = overdue.length ? Math.round(overdue.reduce((s, t) => s + t.daysOverdue, 0) / overdue.length) : 0;
                const overdueMaxLate = Math.max(1, ...filteredOverdue.map(t => t.daysOverdue)); // INS-5: scale for the real Lateness bar
                const stats = [
                  { icon: <AlertTriangle size={20} />, tint: "danger", value: overdue.length, label: "Overdue Tasks" },
                  { icon: <Building2 size={20} />, tint: "warning", value: clientsAffected, label: "Clients Affected" },
                  { icon: <Users size={20} />, tint: "accent", value: unassigned, label: "Unassigned" },
                  { icon: <Clock size={20} />, tint: "accent", value: `${avgLate}d`, label: "Avg Days Late" },
                ];
                const filters = ["all", "critical", "high", "normal", "low"]; // Odoo project.task.priority is 4-level: 3=Critical 2=High 1=Normal 0=Low
                return (
                  <div>
                    <div className="ins-stat-row">
                      {stats.map((s, i) => (
                        <div className="ins-stat" key={i}>
                          <span className="ins-stat-icon" style={{ background: `rgba(var(--${s.tint}-rgb), .13)`, color: `var(--${s.tint})` }}>{s.icon}</span>
                          <div><div className="ins-stat-val">{s.value}</div><div className="ins-stat-label">{s.label}</div></div>
                        </div>
                      ))}
                    </div>
                    <div className="ins-filters">
                      {filters.map(f => (
                        <button key={f} type="button" className={`ins-chip${overduePrioFilter === f ? " on" : ""}`} onClick={() => setOverduePrioFilter(f)}>{f === "all" ? "All" : f[0].toUpperCase() + f.slice(1)}</button>
                      ))}
                    </div>
                    <section className="ins-table-wrap">
                      <div style={{ overflowX: "auto" }}><div style={{ minWidth: "900px" }}>
                        <div className="ins-overdue-row ins-thead">
                          <span>Task</span><span>Assigned</span><span>Due</span><span>Status</span><span>Priority</span><span style={{ textAlign: "right" }}>Est</span><span>Lateness</span>
                        </div>
                        {overdueByClient.length === 0 && <div className="ins-empty">No overdue tasks for this filter. <PartyPopper size={14} /></div>}
                        {overdueByClient.map(([client, tasks]) => (
                          <div key={client}>
                            <div className="ins-group-head">
                              <span className="ins-av sm" style={{ ...av(client) }}>{initials(client)}</span>
                              <span className="ins-group-name">{client}</span>
                              <span className="ins-group-count">{tasks.length}</span>
                            </div>
                            {tasks.map(t => {
                              const [stName, stColor, stBg] = statusOf(t);
                              return (
                              <div className="ins-overdue-row ins-trow" key={t.id}>
                                <div style={{ display: "flex", alignItems: "center", gap: "11px", minWidth: 0 }}>
                                  <span className="ins-check" />
                                  <div style={{ minWidth: 0 }}>
                                    <div className="ins-task-title">{t.name}</div>
                                    <div className="ins-task-sub">{t.serviceName || "—"}</div>
                                  </div>
                                </div>
                                <div style={{ display: "flex", gap: "5px" }}>
                                  {(t.assignees || []).slice(0, 2).map(id => <span key={id} className="ins-av xs" style={{ ...av(odooUserFor(id)?.name) }} title={odooUserFor(id)?.name}>{initials(odooUserFor(id)?.name)}</span>)}
                                  {!(t.assignees || []).length && <span className="ins-task-sub">—</span>}
                                </div>
                                <div><div className="ins-due">{fmtDate(t.deadline)}</div><div className="ins-late">{t.daysOverdue}d late</div></div>
                                <span style={{ justifySelf: "start", fontSize: "11px", fontWeight: 600, color: stColor, background: stBg, padding: "4px 10px", borderRadius: "999px", whiteSpace: "nowrap" }}>{stName}</span>
                                <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "11.5px", fontWeight: 600, color: prioColor(t.priority) }}><span style={{ fontSize: "9px" }}>{prioGlyph(t.priority)}</span>{prioLabel(t.priority)}</span>
                                <span className="ins-num">{estOf(t)}h</span>
                                <div><div className="ins-bar-lbl"><span style={{ color: t.daysOverdue >= 21 ? "var(--danger)" : "var(--text-muted)" }}>{t.daysOverdue}d late</span></div><div className="ins-bar"><div className="ins-bar-fill" style={{ width: `${Math.min(100, Math.round((t.daysOverdue / overdueMaxLate) * 100))}%`, background: t.daysOverdue >= 21 ? "var(--danger)" : t.daysOverdue >= 7 ? "var(--warning)" : "var(--accent)" }} /></div></div>
                              </div>
                              );
                            })}
                          </div>
                        ))}
                      </div></div>
                    </section>
                  </div>
                );
              })()}

              {/* ===== TAB 2: CLIENTS ===== */}
              {activeInsTab === "clients" && (() => {
                const avgComp = clientProgressGroups.length ? Math.round(clientProgressGroups.reduce((s, g) => s + g.progress, 0) / clientProgressGroups.length) : 0;
                const kpis = [
                  { label: "Active Clients", value: clientProgressGroups.length, tint: "accent", icon: <Building2 size={16} />, delta: "With active projects" }, // round 7: the old CRM's leads count went with its data source
                  { label: "Avg Completion", value: `${avgComp}%`, tint: "accent", icon: <BarChart3 size={16} />, delta: "Across active projects" },
                  { label: "Overdue Tasks", value: overdue.length, tint: "danger", icon: <AlertTriangle size={16} />, delta: "Across active clients" }, // INS-2: was "On-time Rate" placeholder
                  { label: "On-track Clients", value: clientProgressGroups.filter((g) => !(g.overdueCount > 0)).length, tint: "success", icon: <CheckCircle2 size={16} />, delta: "No overdue tasks" }, // INS-2: was "Avg Delivery" placeholder
                ];
                // INS-2 fix: real per-service completion % (done/total tasks grouped by service) — was hardcoded sample days.
                const svcAgg = {};
                projectsWithTasks.forEach((p) => {
                  const nm = serviceNameOf(p).split("(")[0].trim(); if (!nm) return;
                  const ts = p.tasks || []; const a = svcAgg[nm] || { done: 0, total: 0 };
                  a.done += ts.filter((t) => !isActiveOdooTask(t)).length; a.total += ts.length; svcAgg[nm] = a;
                });
                const serviceSpeed = Object.entries(svcAgg).slice(0, 6).map(([name, a]) => {
                  const pctNum = a.total ? Math.round((a.done / a.total) * 100) : 0;
                  const color = pctNum >= 67 ? "var(--success)" : pctNum >= 34 ? "var(--warning)" : "var(--danger)";
                  return { name, d: pctNum, color, pct: `${pctNum}%` };
                });
                const trendWeeks = monthLabels(6);
                const clientTrend = completedByMonth(allTasks, 6); // INS-3: real monthly completion, bucketed by deadline month
                const trend6moTotal = clientTrend.reduce((s, n) => s + n, 0);
                return (
                  <div>
                    <div className="ins-kpi-row">
                      {kpis.map((k, i) => (
                        <div className="ins-kpi" key={i} style={{ background: "var(--surface)" }}>
                          <div className="ins-kpi-top"><span className="ins-kpi-label">{k.label}</span><span className="ins-kpi-icon" style={{ background: `rgba(var(--${k.tint}-rgb), .13)`, color: `var(--${k.tint})` }}>{k.icon}</span></div>
                          <div className="ins-kpi-val">{k.value}</div><div className="ins-kpi-delta">{k.delta}</div>
                        </div>
                      ))}
                    </div>
                    <div className="ins-grid-2">
                      <section className="ins-card ins-chart-card">
                        <div className="ins-card-head"><div><h3>Tasks completed over time</h3><p>Across all clients · last 6 months</p></div><div style={{ textAlign: "right" }}><div className="ins-big" style={{ color: "var(--accent)" }}>{trend6moTotal}</div><div className="ins-kpi-delta">last 6 months</div></div></div>
                        <div style={{ height: "150px" }}><Area values={clientTrend} color="var(--accent)" /></div>
                        <div className="ins-chart-x">{trendWeeks.map(w => <span key={w}>{w}</span>)}</div>
                      </section>
                      <section className="ins-card">
                        <h3>Service completion</h3>
                        <p className="ins-card-sub">% of tasks completed, by service</p>
                        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                          {serviceSpeed.map((s) => (
                            <div key={s.name}>
                              <div className="ins-svc-lbl"><span>{s.name}</span><span style={{ color: s.color }}>{s.d}%</span></div>
                              <div className="ins-bar" style={{ height: "8px" }}><div className="ins-bar-fill" style={{ width: s.pct, background: s.color }} /></div>
                            </div>
                          ))}
                          {serviceSpeed.length === 0 && <p className="ins-empty">No active projects.</p>}
                        </div>
                      </section>
                    </div>
                    <section className="ins-table-wrap">
                      <div className="ins-client-row ins-thead">
                        <span>Client</span><span>Progress</span><span>6-mo trend</span><span style={{ textAlign: "right" }}>Overdue</span><span style={{ textAlign: "right" }}>Done</span><span></span>
                      </div>
                      {clientProgressGroups.map(g => (
                        <div className="ins-client-row ins-trow" key={g.client}>
                          <div style={{ display: "flex", alignItems: "center", gap: "11px", minWidth: 0 }}>
                            <span className="ins-av" style={{ ...av(g.client) }}>{initials(g.client)}</span>
                            <div style={{ minWidth: 0 }}><div className="ins-task-title">{g.client}</div><div className="ins-task-sub">{g.projects.length} service{g.projects.length !== 1 ? "s" : ""}</div></div>
                          </div>
                          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}><div className="ins-bar" style={{ flex: 1 }}><div className="ins-bar-fill" style={{ width: `${g.progress}%`, background: g.progress >= 67 ? "var(--success)" : g.progress >= 34 ? "var(--warning)" : "var(--danger)" }} /></div><span style={{ fontSize: "11.5px", fontWeight: 700, width: "32px", textAlign: "right" }}>{g.progress}%</span></div>
                          <div style={{ color: "var(--accent)" }}><Spark values={completedByMonth(g.projects.flatMap((p) => p.tasks || []), 6)} color="var(--accent)" /></div>
                          <span className="ins-num" style={{ color: g.overdueCount > 0 ? "var(--danger)" : "var(--text-dim)" }}>{g.overdueCount || 0}</span>
                          <span className="ins-num">{g.doneTasks}/{g.totalTasks}</span>
                          <button type="button" className="ins-view-btn" onClick={() => { setSelectedClientName(g.client); setActivePage("projects"); }}>View <ArrowRight size={13} /></button>
                        </div>
                      ))}
                      {clientProgressGroups.length === 0 && <div className="ins-empty">No active clients yet.</div>}
                    </section>
                  </div>
                );
              })()}

              {/* ===== TAB 3: EMPLOYEES ===== */}
              {activeInsTab === "employees" && (() => {
                const rows = team.map(u => {
                  const userTasks = tasksForUser(u.id);
                  const done = userTasks.filter(t => !isActiveOdooTask(t)).length;
                  const active = userTasks.filter(t => isActiveOdooTask(t)).length;
                  const delayed = overdue.filter(t => (t.assignees || []).includes(u.id));
                  const win6 = win6Done(userTasks); // INS-1/INS-3: real tasks completed in the last 6 months (per person)
                  const completion = (done + active) ? Math.round((done / (done + active)) * 100) : 0; // INS-1: real completion % (was sample util)
                  return { ...u, done, active, delayedTasks: delayed, delayed: delayed.length, win6, completion, role: MANAGER_NAMES.includes(u.name) ? "Manager" : "Team member" };
                });
                // INS-1: team-level KPIs use DISTINCT task counts (per-employee sums double-count multi-assignee tasks).
                const distinctDone = allTasks.filter(t => !isActiveOdooTask(t)).length;
                const window6Done = win6Done(allTasks);
                const topContributors = [...rows].sort((a, b) => b.win6 - a.win6).slice(0, 9);
                const maxWin6 = Math.max(1, ...rows.map((r) => r.win6));
                const kpis = [
                  { icon: <Users size={20} />, tint: "accent", value: rows.length, label: "Team Members" },
                  { icon: <CheckCircle2 size={20} />, tint: "accent", value: distinctDone, label: "Tasks Completed" }, // distinct (was per-assignee sum → inflated)
                  { icon: <Clock size={20} />, tint: "accent", value: window6Done, label: "Completed (6 mo)" }, // INS-1/3: was "Avg Hours / Week" placeholder
                  { icon: <AlertTriangle size={20} />, tint: "danger", value: overdue.length, label: "Overdue Tasks" }, // INS-1/6: distinct overdue (was "Utilization" placeholder)
                ];
                return (
                  <div>
                    <div className="ins-stat-row">
                      {kpis.map((k, i) => (
                        <div className="ins-stat" key={i}><span className="ins-stat-icon" style={{ background: `rgba(var(--${k.tint}-rgb), .13)`, color: `var(--${k.tint})` }}>{k.icon}</span><div><div className="ins-stat-val">{k.value}</div><div className="ins-stat-label">{k.label}</div></div></div>
                      ))}
                    </div>
                    <div className="ins-grid-2 emp">
                      <section className="ins-card">
                        <h3>Top contributors · last 6 months</h3>
                        <p className="ins-card-sub">Tasks completed per team member</p>
                        <div style={{ display: "flex", alignItems: "flex-end", gap: "10px", height: "150px" }}>
                          {topContributors.map((r) => {
                            const pct = Math.min(100, (r.win6 / maxWin6) * 100);
                            const c = r.win6 === 0 ? "var(--text-muted)" : r.win6 >= maxWin6 * 0.66 ? "var(--accent)" : "var(--warning)";
                            return <div key={r.id} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: "7px", height: "100%", justifyContent: "flex-end" }}><span style={{ fontSize: "10px", fontWeight: 700, color: "var(--text-muted)" }}>{r.win6}</span><div style={{ width: "100%", borderRadius: "6px 6px 0 0", background: c, height: `${pct}%`, minHeight: "6px" }} /><span style={{ fontSize: "9.5px", color: "var(--text-dim)", whiteSpace: "nowrap" }}>{r.name.split(" ")[0]}</span></div>;
                          })}
                        </div>
                      </section>
                      <section className="ins-card ins-chart-card">
                        <div className="ins-card-head"><div><h3>Tasks completed by the team</h3><p>Last 6 months</p></div><div style={{ textAlign: "right" }}><div className="ins-big" style={{ color: "var(--accent)" }}>{distinctDone}</div><div className="ins-kpi-delta">all-time done</div></div></div>
                        <div style={{ height: "150px" }}><Area values={completedByMonth(allTasks, 6)} color="var(--accent)" /></div>
                        <div className="ins-chart-x">{monthLabels(6).map(m => <span key={m}>{m}</span>)}</div>
                      </section>
                    </div>
                    <section className="ins-table-wrap">
                      <div style={{ overflowX: "auto" }}><div style={{ minWidth: "920px" }}>
                        <div className="ins-emp-row ins-thead">
                          <span>Employee</span><span style={{ textAlign: "right" }}>Done</span><span>Completion</span><span>6-mo trend</span><span style={{ textAlign: "right" }}>6-mo</span><span style={{ textAlign: "right" }}>Overdue</span><span style={{ textAlign: "right" }}>Active</span><span></span>
                        </div>
                        {rows.map(r => {
                          const util = r.completion; // INS-1: real completion % (done / done+active) — was sample utilization
                          const uc = util >= 85 ? "var(--success)" : util >= 50 ? "var(--warning)" : "var(--text-muted)";
                          return (
                            <button type="button" className="ins-emp-row ins-trow clickable" key={r.id} onClick={() => setInsightsEmpOpen(r)}>
                              <div style={{ display: "flex", alignItems: "center", gap: "11px", minWidth: 0 }}>
                                <span className="ins-av" style={{ ...av(r.name) }}>{initials(r.name)}</span>
                                <div style={{ minWidth: 0 }}>
                                  <div style={{ display: "flex", alignItems: "center", gap: "7px" }}><span className="ins-task-title">{r.name}</span>{r.delayed > 0 && <span className="ins-delayed">{r.delayed} delayed</span>}</div>
                                  <div className="ins-task-sub">{r.role}</div>
                                </div>
                              </div>
                              <span style={{ fontSize: "14px", fontWeight: 700, color: "var(--text)", textAlign: "right" }}>{r.done}</span>
                              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}><div className="ins-bar" style={{ flex: 1 }}><div className="ins-bar-fill" style={{ width: `${util}%`, background: uc }} /></div><span style={{ fontSize: "11px", fontWeight: 600, color: uc, width: "32px", textAlign: "right" }}>{util}%</span></div>
                              <div style={{ color: "var(--accent)" }}><Spark values={completedByMonth(tasksForUser(r.id), 6)} color="var(--accent)" /></div>
                              <span className="ins-num">{r.win6}</span>
                              <span className="ins-num" style={{ color: r.delayed > 0 ? "var(--danger)" : "var(--text-dim)" }}>{r.delayed}</span>
                              <span className="ins-num">{r.active}</span>
                              <span style={{ justifySelf: "end", color: "var(--text-dim)" }}><ChevronRight size={16} /></span>
                            </button>
                          );
                        })}
                        {rows.length === 0 && <div className="ins-empty">No team members found.</div>}
                      </div></div>
                    </section>
                  </div>
                );
              })()}

              {/* ===== TAB: WORKLOAD (capacity per person) ===== */}
              {activeInsTab === "workload" && (() => {
                const cap = Math.max(1, workloadCap);
                // INS-4: scope workload to CURRENT load — active tasks due through end of this month (incl. overdue / undated), not all future months.
                const isCurrentLoad = (t) => { const dl = String(t.deadline || "").slice(0, 10); return !dl || dl <= `${curYm}-31`; };
                const rows = team.map((u) => {
                  const active = allTasks.filter((t) => (t.assignees || []).includes(u.id) && isActiveOdooTask(t) && isCurrentLoad(t)).length;
                  const overdueN = overdue.filter((t) => (t.assignees || []).includes(u.id)).length;
                  return { id: u.id, name: u.name, role: MANAGER_NAMES.includes(u.name) ? "Manager" : "Team member", active, overdue: overdueN };
                }).filter((r) => r.active > 0 || r.overdue > 0).sort((a, b) => b.active - a.active);
                const totalActive = allTasks.filter((t) => isActiveOdooTask(t) && isCurrentLoad(t)).length; // distinct open tasks (per-person bars overlap on shared tasks)
                const overloaded = rows.filter((r) => r.active > cap);
                const busiest = rows[0];
                const tierColor = (a) => (a > cap ? "var(--danger)" : a > cap * 0.7 ? "var(--warning)" : "var(--success)");
                const tierTint = (a) => (a > cap ? statusTint("danger") : a > cap * 0.7 ? statusTint("warning") : statusTint("success"));
                const tierLabel = (a) => (a > cap ? "Overloaded" : a > cap * 0.7 ? "Near capacity" : "Healthy");
                const kpis = [
                  { icon: <Users size={20} />, tint: "accent", value: rows.length, label: "Active members" },
                  { icon: <BarChart3 size={20} />, tint: "accent", value: totalActive, label: "Open this month" },
                  { icon: <AlertTriangle size={20} />, tint: "danger", value: overloaded.length, label: "Over capacity" },
                  { icon: <TrendingUp size={20} />, tint: "accent", value: busiest ? busiest.active : 0, label: busiest ? `Busiest · ${busiest.name.split(" ")[0]}` : "Busiest" },
                ];
                return (
                  <div>
                    <div className="ins-stat-row">
                      {kpis.map((k, i) => (
                        <div className="ins-stat" key={i}><span className="ins-stat-icon" style={{ background: `rgba(var(--${k.tint}-rgb), .13)`, color: `var(--${k.tint})` }}>{k.icon}</span><div><div className="ins-stat-val">{k.value}</div><div className="ins-stat-label">{k.label}</div></div></div>
                      ))}
                    </div>
                    <section className="ins-card">
                      <div className="ins-card-head">
                        <div><h3>Team workload</h3><p>Tasks due through {monthLabels(1)[0]} (incl. overdue) per person vs. capacity · red bars are over capacity</p></div>
                        <label className="wl-cap">Capacity / person<input type="number" min="1" max="100" value={workloadCap} onChange={(e) => setWorkloadCap(Math.max(1, Math.min(100, Number(e.target.value) || 1)))} /></label>
                      </div>
                      <div className="wl-list">
                        {rows.length === 0 ? <p className="ins-empty">No assigned active tasks.</p> : rows.map((r) => {
                          const pct = Math.min(100, Math.round((r.active / cap) * 100));
                          const over = Math.max(0, r.active - cap);
                          const col = tierColor(r.active);
                          return (
                            <div className="wl-row" key={r.id}>
                              <div className="wl-emp"><span className="ins-av" style={{ ...av(r.name) }}>{initials(r.name)}</span><div className="wl-emp-meta"><strong>{r.name}</strong><span>{r.role}</span></div></div>
                              <div className="wl-bar-wrap">
                                <div className="wl-bar"><div className="wl-bar-fill" style={{ width: `${pct}%`, background: col }} /></div>
                                <span className="wl-count">{r.active}<small>/{cap}</small>{over > 0 && <em className="wl-over">+{over}</em>}</span>
                              </div>
                              {r.overdue > 0 ? <span className="wl-overdue">{r.overdue} overdue</span> : <span className="wl-overdue placeholder" />}
                              <span className="wl-status" style={{ color: col, background: tierTint(r.active) }}>{tierLabel(r.active)}</span>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  </div>
                );
              })()}

              {/* ===== TAB: CALENDAR (task deadlines) ===== */}
              {activeInsTab === "calendar" && (() => {
                const base = new Date(); base.setDate(1); base.setMonth(base.getMonth() + calOffset);
                const year = base.getFullYear(); const month = base.getMonth();
                const monthName = base.toLocaleString(undefined, { month: "long", year: "numeric" });
                const firstDow = new Date(year, month, 1).getDay();
                const daysInMonth = new Date(year, month + 1, 0).getDate();
                const todayStr = new Date().toISOString().slice(0, 10);
                const pad2 = (n) => String(n).padStart(2, "0");
                const byDay = {};
                allTasks.forEach((t) => {
                  if (!t.deadline) return;
                  const parts = String(t.deadline).slice(0, 10).split("-").map(Number);
                  if (parts[0] === year && parts[1] - 1 === month) { (byDay[parts[2]] = byDay[parts[2]] || []).push(t); }
                });
                const cells = [];
                for (let i = 0; i < firstDow; i++) cells.push(null);
                for (let d = 1; d <= daysInMonth; d++) cells.push(d);
                const totalDue = Object.values(byDay).reduce((s, a) => s + a.length, 0);
                return (
                  <div className="ins-calendar">
                    <div className="cal-head">
                      <button type="button" className="secondary-action cal-nav" onClick={() => setCalOffset((o) => o - 1)} aria-label="Previous month"><ChevronLeft size={14} /></button>
                      <h3>{monthName}</h3>
                      <button type="button" className="secondary-action cal-nav" onClick={() => setCalOffset((o) => o + 1)} aria-label="Next month"><ChevronRight size={14} /></button>
                      {calOffset !== 0 && <button type="button" className="link-btn" onClick={() => setCalOffset(0)}>Today</button>}
                      <span className="cal-count">{totalDue} task{totalDue === 1 ? "" : "s"} due this month</span>
                    </div>
                    <div className="cal-grid cal-dow-row">
                      {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <div key={d} className="cal-dow">{d}</div>)}
                    </div>
                    <div className="cal-grid">
                      {cells.map((d, i) => {
                        if (d === null) return <div key={`b${i}`} className="cal-cell empty" />;
                        const dateStr = `${year}-${pad2(month + 1)}-${pad2(d)}`;
                        const tasks = byDay[d] || [];
                        return (
                          <div key={d} className={`cal-cell${dateStr === todayStr ? " today" : ""}`}>
                            <span className="cal-day-num">{d}</span>
                            {tasks.slice(0, 3).map((t) => {
                              const od = isActiveOdooTask(t) && dateStr < todayStr;
                              return <button type="button" key={t.id} className={`cal-task${od ? " overdue" : ""}`} title={t.name} onClick={() => setSelectedTask(t)}>{t.name}</button>;
                            })}
                            {tasks.length > 3 && <span className="cal-more">+{tasks.length - 3} more</span>}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* ===== TAB 4: DELIVERY (merged Progress) ===== */}
              {activeInsTab === "delivery" && (() => {
                const isMgr = roleKey === "manager";
                // Manager scope: self + their team from Org & Teams (explicit assignment, else round-robin default — same as the Org page).
                const orgManagers = dashboardUsers.filter(u => u.roleKey === "manager");
                const orgEmployees = dashboardUsers.filter(u => ["employee", "odoo_user"].includes(u.roleKey) && !/portal|administrator|odoobot/i.test(u.name) && !u.share); // round 7: was the lead-name set; share users are already roleKey "client"
                const effMgrOf = (emp) => teamAssignments[emp.id] || (orgManagers.length ? orgManagers[orgEmployees.indexOf(emp) % orgManagers.length].id : null);
                const myTeamEmps = orgEmployees.filter(e => effMgrOf(e) === currentUserId);
                const myIds = new Set([currentUserOdooId, ...myTeamEmps.map(e => e.odooId)].filter(Boolean));
                const mine = (t) => !isMgr || (t.assignees || []).some(id => myIds.has(id));
                const groups = isMgr ? clientProgressGroups.filter(g => g.projects.some(p => (p.tasks || []).some(mine))) : clientProgressGroups;
                const delOverdue = overdue.filter(mine);
                const delTasks = isMgr ? allTasks.filter(mine) : projectsWithTasks.flatMap(p => p.tasks || []);
                const totalT = delTasks.length;
                const doneT = delTasks.filter(t => !isActiveOdooTask(t)).length;
                const ovT = delOverdue.length;
                const ipT = Math.max(0, totalT - doneT - ovT);
                const pct = (n) => (totalT ? Math.round((n / totalT) * 100) : 0);
                const donePct = pct(doneT), ipPct = pct(ipT), ovPct = totalT === 0 ? 0 : Math.max(0, 100 - donePct - ipPct);
                const donut = totalT === 0
                  ? "conic-gradient(rgba(var(--neutral-rgb),.18) 0% 100%)"
                  : `conic-gradient(${STATUS.success} 0% ${donePct}%, ${STATUS.info} ${donePct}% ${donePct + ipPct}%, ${STATUS.danger} ${donePct + ipPct}% 100%)`;
                const legend = [{ name: "Done", color: STATUS.success, pct: donePct }, { name: "In Progress", color: STATUS.info, pct: ipPct }, { name: "Overdue", color: STATUS.danger, pct: ovPct }];
                const awaiting = (isMgr ? projectsWithTasks.filter(p => (p.tasks || []).some(mine)) : projectsWithTasks).filter(p => p.tasks.some(t => isActiveOdooTask(t) && !((t.assignees || []).length)));
                return (
                  <div>
                    {canAssignEmployees && awaiting.length > 0 && (
                      <div className="assign-banner">
                        <span className="assign-banner-icon"><Hourglass size={16} /></span>
                        <span className="assign-banner-text"><strong>{awaiting.length} project{awaiting.length === 1 ? "" : "s"}</strong> awaiting team assignment — open a client to assign employees.</span>
                        <button type="button" className="assign-banner-btn" onClick={() => setActivePage("projects")}>Assign now <ArrowRight size={13} /></button>
                      </div>
                    )}
                    <div className="progress-2col">
                      <section className="insights-band">
                        <div className="insights-head"><OctagonAlert size={17} /><h3>At-risk &amp; overdue work</h3><span className="insights-count">{delOverdue.length} late</span></div>
                        {delOverdue.length === 0 ? (
                          <p className="insights-empty"><CheckCircle2 size={14} aria-hidden="true" />Nothing overdue{isMgr ? " for your team" : ""}. On track.</p>
                        ) : (
                          <div className="insights-list">
                            {delOverdue.slice(0, 12).map(t => (
                              <div className="insight-row" key={t.id}>
                                <span className="insight-late">{t.daysOverdue}d late</span>
                                <span className="insight-task">{t.name}</span>
                                <span className="insight-client">{t.clientName}{t.serviceName ? ` · ${t.serviceName}` : ""}</span>
                                <span className="insight-assignee">{t.assignees?.length ? t.assignees.map(id => odooUserFor(id)?.name || id).join(", ") : "Unassigned"}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </section>
                      <section className="delivery-health">
                        <h3>Delivery health</h3>
                        <p className="ins-card-sub">{isMgr ? "Your team's tasks" : "All tasks"} by status</p>
                        <div className="dh-body">
                          <div className="dh-donut" style={{ background: donut }}>
                            <div className="dh-donut-hole"><div className="dh-donut-num">{totalT}</div><div className="dh-donut-lbl">tasks</div></div>
                          </div>
                          <div className="dh-legend">
                            {legend.map(l => (<div className="dh-legend-row" key={l.name}><span className="dh-dot" style={{ background: l.color }} /><span className="dh-legend-name">{l.name}</span><span className="dh-legend-pct">{l.pct}%</span></div>))}
                          </div>
                        </div>
                      </section>
                    </div>
                    <section className="ins-card">
                      <h3>{isMgr ? "Your clients' progress" : "Delivery progress by client"}</h3>
                      <p className="ins-card-sub">Completion across {isMgr ? "your assigned" : "active"} engagements</p>
                      {groups.length === 0 ? (
                        <p className="ins-empty">{isMgr ? "No clients assigned to your team yet." : "No active clients yet."}</p>
                      ) : (
                        <div className="client-progress-grid" style={{ marginTop: "8px" }}>
                          {groups.map(g => (
                            <div className="client-progress-card" key={g.client}>
                              <div className="cpc-head"><strong>{g.client}</strong>{g.overdueCount > 0 && <span className="cpc-overdue"><Circle size={9} fill="currentColor" /> {g.overdueCount}</span>}</div>
                              <div className="cpc-services">{g.projects.map(p => <span key={p.id} className="cpc-service-badge">{p.service}</span>)}</div>
                              <div className="cpc-bar"><div className="cpc-bar-fill" style={{ width: `${g.progress}%` }} /></div>
                              <div className="cpc-meta"><span>{g.doneTasks}/{g.totalTasks} tasks</span><span>{g.progress}%</span></div>
                              <div className="cpc-actions"><button type="button" className="secondary-action cpc-view" onClick={() => { setSelectedClientName(g.client); setActivePage("projects"); }}>View Tasks</button></div>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>
                  </div>
                );
              })()}

              {/* employee slide-in panel */}
              {insightsEmpOpen && (
                <>
                  <div className="ins-emp-overlay" onClick={() => setInsightsEmpOpen(null)} />
                  <aside className="ins-emp-panel">
                    <div className="ins-emp-panel-head">
                      <span className="ins-av lg" style={{ ...av(insightsEmpOpen.name) }}>{initials(insightsEmpOpen.name)}</span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="eyebrow" style={{ marginBottom: "4px" }}>Missed &amp; delayed</div>
                        <h3 style={{ margin: 0, fontSize: "18px", color: "var(--text)" }}>{insightsEmpOpen.name}</h3>
                        <div style={{ fontSize: "12px", color: "var(--text-dim)", marginTop: "2px" }}>{insightsEmpOpen.role}</div>
                      </div>
                      <button type="button" className="modal-close" onClick={() => setInsightsEmpOpen(null)}>×</button>
                    </div>
                    <div style={{ padding: "20px", display: "flex", flexDirection: "column", gap: "18px" }}>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: "10px" }}>
                        <div className="ins-mini danger"><div className="ins-mini-val" style={{ color: "var(--danger)" }}>{insightsEmpOpen.delayed}</div><div className="ins-mini-lbl">Delayed</div></div>
                        <div className="ins-mini"><div className="ins-mini-val">{insightsEmpOpen.done}</div><div className="ins-mini-lbl">Done</div></div>
                        <div className="ins-mini"><div className="ins-mini-val">{insightsEmpOpen.active}</div><div className="ins-mini-lbl">Active</div></div>
                      </div>
                      <div>
                        <div style={{ fontSize: "12px", fontWeight: 600, color: "var(--text-muted)", marginBottom: "11px" }}>Overdue &amp; delayed tasks</div>
                        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                          {insightsEmpOpen.delayedTasks.length === 0 && <p className="ins-empty">No delayed tasks. <PartyPopper size={14} /></p>}
                          {insightsEmpOpen.delayedTasks.map(t => (
                            <div className="ins-emp-task" key={t.id}>
                              <span style={{ width: "9px", height: "9px", borderRadius: "999px", background: prioColor(t.priority), flex: "none", marginTop: "5px" }} />
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontSize: "13.5px", fontWeight: 600, color: "var(--text)" }}>{t.name}</div>
                                <div style={{ fontSize: "11.5px", color: "var(--text-dim)", marginTop: "2px" }}>{t.project || t.clientName}</div>
                                <div style={{ display: "flex", gap: "8px", marginTop: "9px" }}>
                                  <span className="ins-pill danger"><Calendar size={12} /> {fmtDate(t.deadline)} · {t.daysOverdue}d late</span>
                                  <span className="ins-pill" style={{ color: prioColor(t.priority), background: prioTint(t.priority) }}>{prioLabel(t.priority)}</span>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </aside>
                </>
              )}
            </section>
          );
}

export default React.memo(InsightsView);
