import React from "react";
import { ArrowLeft, ArrowRight, Calendar, Check, CheckCircle2, Circle, ClipboardList, Clock, MessageSquare, Paperclip, RefreshCw, Search, Star, Undo2, User } from "lucide-react";
import AssignSelect from "../AssignSelect.jsx";
import ProjectMonthSections, { buildProjectMonthSections } from "../ProjectMonthSections.jsx";
import { avatarStyle, avatarColor, avatarInk } from "../../lib/palette";
import { mayActOnTask } from "../../lib/permissions";
import { canEditProjectOwner } from "../../lib/projectOwnerAccess";
import { useActions } from "../../context/ActionsContext.js";

export function tasksForProject(project, projects, tasks) {
  const projectId = Number(project?.id);
  const projectName = String(project?.name || "");
  const sameNameProjects = (Array.isArray(projects) ? projects : []).filter((row) => String(row?.name || "") === projectName);
  return (Array.isArray(tasks) ? tasks : []).filter((task) => {
    const taskProjectId = Number(task?.projectId);
    if (Number.isFinite(taskProjectId) && taskProjectId > 0) return taskProjectId === projectId;
    // Legacy rows without IDs may use a name only when that name identifies exactly one project.
    return Boolean(projectName && task?.project === projectName && sameNameProjects.length === 1);
  });
}

// Phase 3 view #9 — extraction of the "projects" (Projects & Tasks) view. 335 lines; the last
// mid-tier view. Owns NO state.
//
// MAPPED BY THE RULE 8 GATE FIRST — `node tools/block-deps.mjs projects` enumerated 50 free
// identifiers from the AST before a line was written, and the gate resolved BOTH of this view's
// documented landmines by construction rather than by inspection:
//
//   * `selectedTask` — the mid-tier map flagged it as App-global with 8+ setters, "do NOT move".
//     The enumeration shows the block never READS it: only `setSelectedTask()` appears. So the view
//     takes the stable setter and nothing else; there was never anything to move.
//   * `activeProject` NAME SHADOWING — App.jsx declares one (:1938) and the block declares another.
//     `activeProject` does NOT appear in the dependency list at all, because the gate analyses the
//     IIFE BODY, so the block's own locals are bound. That is proof the block uses its OWN
//     activeProject and never App's — the wires cannot cross. A grep would have conflated the two.
//
// Everything else is App-owned and arrives as a prop; nothing here is view-local:
//   * projectsWithTasks — the memoized cross-view value (2952602). Taken as a prop, NEVER re-derived
//     locally: re-deriving would produce a fresh array per render and defeat this view's own memo.
//   * editedOdooTasks / odooData / namedTemplates / pendingApprovals — App state or memoized.
//   * tplModal — App-owned: it is in App's global Escape chain (App.jsx:731 + dep array), so its
//     branch stays there and nothing is relocated (the activityModal trap, avoided by construction).
//   * teamAssignBusy / bulkBusy — busy flags gating non-idempotent writes -> MUST_SURVIVE per §4.
//   * clientSearch / selectedClientName / projectServiceTab / teamAssignDraft / bulkSel — App-owned:
//     each is user state that survives navigation today (clientSearch is the same shape as orgSearch,
//     kept App-owned after measurement).
//
// The four capability flags (canAdminEditTasks / canApproveCompletion / canAssignEmployees /
// canCompleteTasks) are already booleans in App — primitives, so memo-safe. The block calls no
// canPerform() itself.
//
// renderStageGroups / isActiveOdooTask / clientNameOf / serviceNameOf / canApproveTaskId and the
// handlers come through the stable ActionsContext — they are re-created every App render, so as raw
// props their identity would defeat React.memo. canApproveTaskId is a `const` at :1072, below the
// bag's first assignment, so it uses the SECOND actionsImpl refresh (the portal TDZ lesson); the rest
// are hoisted or declared above it. Verified before writing this file.
//
// NAMED CHANGES (see docs/phase3-projects-evidence.md):
//   currentUser.odooId -> currentUserOdooId (10) · currentUser.name -> currentUserName (3)
const ProjectsView = React.memo(function ProjectsView({
  projectsWithTasks, editedOdooTasks, odooData, odooError, odooLoading,
  namedTemplates, pendingApprovals, tplModal, setTplModal,
  clientSearch, setClientSearch, selectedClientName, setSelectedClientName,
  projectServiceTab, setProjectServiceTab, teamAssignDraft, setTeamAssignDraft, teamAssignBusy,
  bulkSel, setBulkSel, bulkBusy, setSelectedTask,
  canAdminEditTasks, canApproveCompletion, canAssignEmployees, canCompleteTasks,
  currentUserName, currentUserOdooId, currentUserRoleKey,
}) {
  // R-23 / UID 1527 — the same rule the task panel uses, applied per row. These two controls gated on
  // canCompleteTasks, a CAPABILITY, while every completion they lead to is decided by the server on
  // OWNERSHIP. Fixing only the task panel would have left the identical disagreement here, which is how
  // this project keeps finding a converted call site beside an unconverted twin.
  //
  // The synthetic user carries only what this rule reads: roleKey for the admin/ceo limb (canAdminEditTasks
  // is exactly ["admin","ceo"]) and odooId for the assignee limb. canAssignEmployees is passed through as
  // a flag so the view does not need the whole user object it was never given.
  const mayAct = (task) => mayActOnTask(
    { roleKey: canAdminEditTasks ? "admin" : "", odooId: currentUserOdooId },
    task,
    { canAssignEmployees },
  );
  const {
    approveTaskCompletion, rejectTaskCompletion, approveAllPending, runBulkComplete,
    saveTeamAssignments, setProjectOwner, loadNamedTemplates, loadOdooData,
    odooUserFor, isPendingApproval, canApproveTaskId,
    clientNameOf, serviceNameOf, isActiveOdooTask, renderStageGroups,
  } = useActions();
const today = new Date().toISOString().slice(0, 10);
const tasksOf = (project) => tasksForProject(project, projectsWithTasks, editedOdooTasks);
const initials = (n = "") => n.split(" ").slice(0, 2).map(w => w[0] || "").join("").toUpperCase() || "—";
const av = avatarStyle;  // fill + readable ink, keyed on the person's/client's NAME (src/lib/palette.js)

// Group projects by client
const clientMap = {};
projectsWithTasks.forEach((project) => {
  const client = clientNameOf(project);
  if (!clientMap[client]) clientMap[client] = [];
  clientMap[client].push(project);
});

// ── Company detail view: tasks grouped into stage containers ──
if (selectedClientName && clientMap[selectedClientName]) {
  const companyProjects = clientMap[selectedClientName];
  const companyTaskCount = companyProjects.reduce((s, p) => s + tasksOf(p).length, 0);
  const companyOverdue = companyProjects.reduce((s, p) => s + tasksOf(p).filter(t => isActiveOdooTask(t) && t.deadline && String(t.deadline).slice(0, 10) < today).length, 0);

  const svcIdx = Math.min(projectServiceTab, companyProjects.length - 1);
  const activeProject = companyProjects[svcIdx];
  const employeeUsers = odooData.users.filter(u => !["OdooBot"].includes(u.name));
  const canManageThisProject = canAssignEmployees || canAdminEditTasks || (Number(currentUserOdooId) && Number(activeProject?.userId) === Number(currentUserOdooId));
  const canEditOwner = canEditProjectOwner({
    roleKey: currentUserRoleKey,
    odooId: currentUserOdooId,
    canAssignEmployees,
    projects: projectsWithTasks,
    activeProject,
  });
  const stTasks = tasksOf(activeProject).slice().sort((a, b) => Number(a.id) - Number(b.id));
  const stOrder = []; const stByStage = {};
  stTasks.forEach((t) => { const s = t.stage || "No stage"; if (!stByStage[s]) { stByStage[s] = []; stOrder.push(s); } stByStage[s].push(t); });
  const effAssignees = (t) => (teamAssignDraft[t.id] !== undefined ? (teamAssignDraft[t.id] || []).map(String) : (t.assignees || []).map(String));
  const sameSet = (a, b) => { const x = [...a].map(String).sort(); const y = [...b].map(String).sort(); return x.length === y.length && x.every((v, i) => v === y[i]); };
  const assignedCount = stTasks.filter(t => effAssignees(t).length).length;
  const hasDraftChanges = stTasks.some(t => teamAssignDraft[t.id] !== undefined && !sameSet(teamAssignDraft[t.id] || [], (t.assignees || []).map(String)));
  // Requirement indicator as an SVG icon (emoji render as tofu "?" boxes on some systems).
  const reqIcon = (t) => {
    const n = t.name || "";
    const doc = /📎/.test(n), msg = /💬/.test(n);
    if (msg && doc) return <span style={{ display: "inline-flex", gap: 1 }}><MessageSquare size={12} /><Paperclip size={12} /></span>;
    if (doc) return <Paperclip size={13} />;
    if (msg) return <MessageSquare size={13} />;
    return <Circle size={7} aria-hidden="true" />;
  };
  // T8: assignment templates — build stage→employee from current assignments, apply/save/delete.
  const buildCurrentStages = () => {
    const s = {};
    stOrder.forEach((stage) => {
      const counts = {};
      (stByStage[stage] || []).forEach((t) => { effAssignees(t).forEach((id) => { if (id) counts[id] = (counts[id] || 0) + 1; }); });
      const top = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
      if (top) s[stage] = Number(top[0]);
    });
    return s;
  };
  const applyTemplate = (tpl) => {
    const draft = {};
    stTasks.forEach((t) => { const uid = tpl.stages?.[t.stage]; if (uid) draft[t.id] = [String(uid)]; });
    setTeamAssignDraft((d) => ({ ...d, ...draft }));
    setTplModal(null);
  };
  // A refused write (for example a failed save, 500 SAVE_FAILED) is shown in the modal, and what was typed is kept.
  const tplFailure = async (r, fallback) => { const d = await r.json().catch(() => ({})); setTplModal((m) => ({ ...(m || { mode: "list" }), busy: false, error: d.error || fallback })); };
  const saveTemplate = async (name, asDefault) => {
    setTplModal((m) => ({ ...m, busy: true, error: "" }));
    try {
      const r = await fetch("/integrations/odoo/named-templates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, stages: buildCurrentStages(), defaultForManagerId: asDefault && currentUserOdooId ? currentUserOdooId : null, actorName: currentUserName }) });
      if (!r.ok) { await tplFailure(r, "The template could not be saved."); return; }
      await loadNamedTemplates();
      setTplModal({ mode: "list", name: "", asDefault: false });
    } catch (e) { setTplModal((m) => ({ ...m, busy: false, error: "The template could not be saved." })); }
  };
  const setTemplateDefault = async (id, makeDefault) => {
    try {
      const r = await fetch(`/integrations/odoo/named-templates/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ defaultForManagerId: makeDefault && currentUserOdooId ? currentUserOdooId : null, actorName: currentUserName }) });
      if (!r.ok) await tplFailure(r, "The template could not be changed.");
      await loadNamedTemplates();
    } catch (e) { setTplModal((m) => ({ ...(m || { mode: "list" }), error: "The template could not be changed." })); }
  };
  const deleteTemplate = async (id) => {
    try {
      const r = await fetch(`/integrations/odoo/named-templates/${id}`, { method: "DELETE", headers: { "x-actor-name": currentUserName } });
      if (!r.ok) await tplFailure(r, "The template could not be deleted.");
      await loadNamedTemplates();
    } catch (e) { setTplModal((m) => ({ ...(m || { mode: "list" }), error: "The template could not be deleted." })); }
  };

  return (
    <section className="projects-page">
      <div className="proj-breadcrumb">
        <button type="button" className="link-btn" onClick={() => { setSelectedClientName(null); setProjectServiceTab(0); }}><ArrowLeft size={13} /> All clients</button>
        <span className="proj-crumb-sep">/</span>
        <span className="proj-crumb-name">{selectedClientName}</span>
      </div>

      <section className="proj-detail-head">
        <span className="proj-detail-av" style={{ ...av(selectedClientName) }}>{initials(selectedClientName)}</span>
        <div className="proj-detail-info">
          <h2>{selectedClientName}</h2>
          <div className="proj-detail-meta">
            <span>{companyProjects.length} service{companyProjects.length !== 1 ? "s" : ""}</span>
            <span className="dot">·</span><span>{companyTaskCount} task{companyTaskCount !== 1 ? "s" : ""}</span>
            {companyOverdue > 0 && <><span className="dot">·</span><span className="proj-detail-overdue">{companyOverdue} overdue</span></>}
          </div>
        </div>
        <button type="button" className="primary-action" onClick={loadOdooData} disabled={odooLoading}><RefreshCw size={16} />{odooLoading ? "Syncing..." : "Refresh"}</button>
      </section>

      <div className="proj-svc-tabs">
        {companyProjects.map((p, i) => (
          <button type="button" key={p.id} className={`proj-svc-tab${i === svcIdx ? " on" : ""}`} onClick={() => setProjectServiceTab(i)}>
            <span>{serviceNameOf(p)}</span>
            <span className="proj-svc-tab-meta">{p.progress}%</span>
          </button>
        ))}
      </div>

      {canManageThisProject && (
        <div className="proj-assign-bar">
          <span>{assignedCount}/{stTasks.length} tasks assigned in this service</span>
          <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
            {canEditOwner && (
              <span style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                <span style={{ fontSize: "12px", opacity: 0.7 }}><User size={12} /> Owner</span>
                <AssignSelect value={String(activeProject?.userId || "")} placeholder="— Owner —" align="left" options={employeeUsers.map(u => ({ value: String(u.id), label: u.name, initials: initials(u.name), avatar: avatarColor(u.name), ink: avatarInk(u.name) }))} onChange={(val) => setProjectOwner(activeProject.id, val)} />
              </span>
            )}
            <button type="button" className="secondary-action" style={{ padding: "5px 12px", fontSize: "12px" }} onClick={() => setTplModal({ mode: "list", name: "", asDefault: false })}>
              <ClipboardList size={14} /> Assignment Templates
            </button>
            <button type="button" className="primary-action" style={{ padding: "5px 12px", fontSize: "12px" }} disabled={teamAssignBusy || !hasDraftChanges} onClick={() => saveTeamAssignments(stTasks)}>
              {teamAssignBusy ? "Saving…" : "Save Assignments"}
            </button>
          </div>
        </div>
      )}

      {(() => {
        const selTasks = stTasks.filter((t) => bulkSel.has(t.id) && isActiveOdooTask(t) && !isPendingApproval(t.id) && mayAct(t));
        if (!selTasks.length) return null;
        return (
          <div className="bulk-bar">
            <span className="bulk-bar-count"><strong>{selTasks.length}</strong> task{selTasks.length === 1 ? "" : "s"} selected</span>
            <div className="bulk-bar-actions">
              <button type="button" className="primary-action" disabled={bulkBusy} onClick={() => runBulkComplete(selTasks.map((t) => t.id))}>
                {bulkBusy ? "Working…" : (canApproveCompletion
                  ? (<><CheckCircle2 size={14} aria-hidden="true" />Complete {selTasks.length}</>)
                  : (<><Clock size={14} aria-hidden="true" />Submit {selTasks.length} for approval</>))}
              </button>
              <button type="button" className="secondary-action" onClick={() => setBulkSel(new Set())}>Clear</button>
            </div>
          </div>
        );
      })()}

      {tplModal && (
        <div className="crm-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setTplModal(null); }}>
          <div className="crm-modal" style={{ width: 520, maxHeight: "82vh", overflowY: "auto" }}>
            <div className="crm-modal-title">Assignment Templates</div>
            <p style={{ fontSize: 12.5, color: "var(--text-muted)", margin: "0 0 14px" }}>Save a reusable set of stage → employee assignments, apply one to <strong>{serviceNameOf(activeProject)}</strong> in one click, or mark one as your <strong>default</strong> so it auto‑applies to every new project you create.</p>
            <div className="crm-form-row">
              <label className="crm-form-label">Save the current service's assignments as a template</label>
              <div style={{ display: "flex", gap: "8px" }}>
                <input className="crm-form-input" placeholder="Template name (e.g. Bookkeeping — Mazen)" value={tplModal.name || ""} onChange={(e) => setTplModal((m) => ({ ...m, name: e.target.value }))} />
                <button type="button" className="primary-action" disabled={tplModal.busy || !String(tplModal.name || "").trim()} onClick={() => saveTemplate(String(tplModal.name).trim(), tplModal.asDefault)}>{tplModal.busy ? "Saving…" : "Save"}</button>
              </div>
              {currentUserOdooId ? (
                <label className="set-pref" style={{ marginTop: 10 }}><input type="checkbox" checked={!!tplModal.asDefault} onChange={(e) => setTplModal((m) => ({ ...m, asDefault: e.target.checked }))} /> Set as my default — auto‑apply to new projects I create</label>
              ) : (
                <p className="team-muted" style={{ fontSize: 11, marginTop: 8 }}>Switch to a real Odoo user to set a personal default.</p>
              )}
              {tplModal.error && <p role="alert" data-tpl-error style={{ color: "var(--danger)", fontSize: 12, margin: "8px 0 0" }}>{tplModal.error}</p>}
            </div>
            <div className="crm-form-row">
              <label className="crm-form-label">Saved templates</label>
              {namedTemplates.length === 0 ? (
                <p className="team-muted">No templates yet — save one above.</p>
              ) : (
                <div className="tpl-list">
                  {namedTemplates.map((tpl) => {
                    const isMyDefault = currentUserOdooId && Number(tpl.defaultForManagerId) === Number(currentUserOdooId);
                    return (
                      <div className="tpl-row" key={tpl.id}>
                        <div className="tpl-meta">
                          <strong>{tpl.name}{isMyDefault && <span className="tpl-default-badge"><Star size={11} fill="currentColor" /> your default</span>}</strong>
                          <span>{Object.entries(tpl.stages || {}).map(([st, uid]) => `${st} → ${odooUserFor(uid)?.name || "—"}`).join(" · ") || "No stage assignments"}</span>
                        </div>
                        <div style={{ display: "flex", gap: "6px", flex: "none", alignItems: "center" }}>
                          {currentUserOdooId && <button type="button" className={`tpl-default-btn${isMyDefault ? " on" : ""}`} title={isMyDefault ? "Stop auto-applying this" : "Auto-apply to my new projects"} onClick={() => setTemplateDefault(tpl.id, !isMyDefault)}>{isMyDefault ? <><Star size={12} fill="currentColor" /> Default</> : <><Star size={12} /> Set default</>}</button>}
                          <button type="button" className="primary-action" style={{ padding: "5px 12px", fontSize: "12px" }} onClick={() => applyTemplate(tpl)}>Apply</button>
                          <button type="button" className="link-btn danger" onClick={() => deleteTemplate(tpl.id)}>Delete</button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <div className="crm-modal-actions"><button type="button" className="secondary-action" onClick={() => setTplModal(null)}>Close</button></div>
          </div>
        </div>
      )}

      <div className="svc-accordion">
        {(() => {
          const TaskRow = (task) => {
            const overdue = task.deadline && String(task.deadline).slice(0, 10) < today;
            const isDone = !isActiveOdooTask(task);
            const aAvs = (task.assignees || []).map(uid => { const u = odooUserFor(uid); return u ? { name: u.name, ini: initials(u.name) } : null; }).filter(Boolean);
            return (
              <div className="acc-task-wrap" key={task.id}>
                {mayAct(task) && !isDone && !isPendingApproval(task.id) && (
                  <input type="checkbox" className="acc-bulk-check" title="Select for bulk action" checked={bulkSel.has(task.id)} onChange={(e) => setBulkSel((s) => { const n = new Set(s); if (e.target.checked) n.add(task.id); else n.delete(task.id); return n; })} />
                )}
                <button type="button" className="acc-task" onClick={() => setSelectedTask(task)}>
                  <span className={`acc-check${isDone ? " done" : ""}`}>{isDone ? <Check size={12} /> : ""}</span>
                  <span className="acc-type">{reqIcon(task)}</span>
                  <span className={`acc-task-title${isDone ? " done" : ""}`}>{task.name.replace(/^[\s💬📎]+/, "")}</span>
                  {isPendingApproval(task.id) && <span className="pending-chip">pending</span>}
                  {task.deadline && <span className={`acc-due${overdue ? " overdue" : ""}`}><Calendar size={11} /> {String(task.deadline).slice(5, 10)}</span>}
                  {aAvs.slice(0, 3).map((a, i) => <span key={i} className="acc-av" style={{ ...av(a.name) }}>{a.ini}</span>)}
                  {!aAvs.length && <span className="acc-av none">–</span>}
                </button>
                {canManageThisProject && (
                  <AssignSelect multiple value={effAssignees(task)} placeholder="— Assign —" align="right" options={employeeUsers.map(u => ({ value: String(u.id), label: u.name, initials: initials(u.name), avatar: avatarColor(u.name), ink: avatarInk(u.name) }))} onChange={(vals) => setTeamAssignDraft(d => ({ ...d, [task.id]: vals }))} />
                )}
              </div>
            );
          };
          const monthSections = buildProjectMonthSections(activeProject.id, odooData.milestones || [], stTasks);
          if (!monthSections.length) {
            return renderStageGroups(stTasks, TaskRow);
          }
          return <ProjectMonthSections projectId={activeProject.id} milestones={odooData.milestones || []} tasks={stTasks} isTaskActive={isActiveOdooTask} renderStageGroups={renderStageGroups} renderTask={TaskRow} />;
        })()}
      </div>
    </section>
  );
}

// ── Company grid (default) ──
const q = clientSearch.trim().toLowerCase();
const companyCards = Object.entries(clientMap)
  .filter(([name]) => !q || name.toLowerCase().includes(q))
  .map(([name, projects]) => {
    const tasks = projects.flatMap(tasksOf);
    const done = tasks.filter(t => !isActiveOdooTask(t)).length;
    const overdue = tasks.filter(t => isActiveOdooTask(t) && t.deadline && String(t.deadline).slice(0, 10) < today).length;
    const activeTasks = tasks.filter(isActiveOdooTask);
    const assignedActive = activeTasks.filter(t => (t.assignees || []).length).length;
    const assignStatus = activeTasks.length === 0 ? "full" : assignedActive === 0 ? "unassigned" : assignedActive < activeTasks.length ? "partial" : "full";
    return { name, projects, total: tasks.length, done, overdue, assignStatus, progress: tasks.length ? Math.round((done / tasks.length) * 100) : 0 };
  })
  .sort((a, b) => a.name.localeCompare(b.name));

return (
  <section className="projects-page">
    <div className="odoo-header">
      <div>
        <p className="eyebrow">project.project</p>
        <h2>Projects &amp; Tasks</h2>
      </div>
      <button type="button" className="primary-action" onClick={loadOdooData} disabled={odooLoading}>
        <RefreshCw size={16} />{odooLoading ? "Syncing..." : "Refresh"}
      </button>
    </div>

    {odooError && <div className="system-alert"><span>{odooError}</span></div>}

    <div className="section-search">
      <Search size={16} />
      <input value={clientSearch} onChange={(e) => setClientSearch(e.target.value)} placeholder="Search clients…" />
    </div>

    {canApproveCompletion && pendingApprovals.some((a) => canApproveTaskId(a.taskId)) && (() => {
      const myApprovals = pendingApprovals.filter((a) => canApproveTaskId(a.taskId));
      return (
      <div className="approval-queue">
        <div className="approvals-banner"><strong><Clock size={13} aria-hidden="true" />{myApprovals.length} task{myApprovals.length === 1 ? "" : "s"} awaiting your approval</strong><button type="button" className="secondary-action" disabled={bulkBusy} onClick={approveAllPending}>{bulkBusy ? "Working…" : (<><CheckCircle2 size={14} aria-hidden="true" />Approve all</>)}</button></div>
        {myApprovals.map((a) => (
          <div className="approval-q-row" key={a.taskId}>
            <div className="approval-q-main"><strong>{a.taskName}</strong><span>{a.projectName ? a.projectName + " · " : ""}submitted by {a.submittedBy}</span></div>
            <button type="button" className="primary-action" onClick={() => approveTaskCompletion(a.taskId)}><CheckCircle2 size={14} aria-hidden="true" />Approve</button>
            <button type="button" className="secondary-action" onClick={() => rejectTaskCompletion(a.taskId, "")}><Undo2 size={14} aria-hidden="true" />Send back</button>
          </div>
        ))}
      </div>
      );
    })()}

    {projectsWithTasks.length === 0 ? (
      <article className="ticket-empty">
        <strong>No projects loaded.</strong>
        <span>Sync Odoo data to see client projects and tasks.</span>
      </article>
    ) : companyCards.length === 0 ? (
      <div className="crm-empty" style={{ padding: "32px" }}>No clients match “{clientSearch}”.</div>
    ) : (
      <div className="company-grid">
        {companyCards.map((c) => (
          <button type="button" className="company-card" key={c.name} onClick={() => setSelectedClientName(c.name)}>
            <div className="company-card-head">
              <span className="company-av" style={{ ...av(c.name) }}>{initials(c.name)}</span>
              <div className="company-card-title">
                <div className="company-card-name-row">
                  <strong>{c.name}</strong>
                  <span className="company-health" title={c.overdue > 0 ? "At risk" : "Healthy"} style={{ background: c.overdue > 0 ? "var(--danger)" : "var(--success)" }} />
                </div>
                <span className="company-card-sub">{c.projects.length} service{c.projects.length !== 1 ? "s" : ""}</span>
              </div>
              {c.overdue > 0 && <span className="company-overdue">{c.overdue} overdue</span>}
            </div>
            <div className="company-services">
              {c.projects.map((p) => <span key={p.id} className="company-service-badge">{serviceNameOf(p)}</span>)}
            </div>
            <div className="cpc-bar"><div className="cpc-bar-fill" style={{ width: `${c.progress}%` }} /></div>
            <div className="company-card-meta">
              <span>{c.projects.length} service{c.projects.length !== 1 ? "s" : ""}</span>
              <span>{c.done}/{c.total} tasks</span>
              <span>{c.progress}%</span>
            </div>
            <span className="company-card-cta">View tasks <ArrowRight size={13} /></span>
          </button>
        ))}
      </div>
    )}
  </section>
);
        
});

export default ProjectsView;
