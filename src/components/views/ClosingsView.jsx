import React, { useEffect, useRef, useState } from "react";
import { Check, Pencil, RefreshCw, X } from "lucide-react";
import { useActions } from "../../context/ActionsContext.js";

// Phase 3 view #7 — extraction of the "closings" (monthly close tracker) view.
//
// This view owns NO state. It is the view the closingMatrix memoization (404991b) was for.
//
// EVERY atom stays App-owned and arrives as a prop — none is view-local:
//   * closingMatrix — CROSS-VIEW (portal reads it too) and memoized in 404991b. An un-memoized
//     object prop would make React.memo dead weight (Rule 3); this view is why that commit exists.
//   * closingDrill — MUST_SURVIVE, and it fails BOTH §4 criteria, not just lifetime:
//       (1) not usage-local — App's own deleteEngagement calls setClosingDrill (App.jsx:594);
//       (2) not lifetime-local — .cmx-drill is an INLINE FLOW PANEL (no position, no z-index, no
//           overlay), so the nav is plainly clickable while a drill is open, and the nav-reset effect
//           does not touch it. Localizing it would collapse the open month drill-down on every
//           navigation and force the user to re-hunt the client row + month column.
//     This was the standing "contacts lesson on UI state" finding, carried since the mid-tier map.
//   * engagements — App-owned (CRM reads it); its loader stays in App.
//   * engSetupModal / engDelete — their JSX are SHELL overlays rendered outside this block
//     (App.jsx:4228, :4250) and are opened from crm/projects too. Only the setter comes in.
//
// closeMonth / reopenMonth / loadEngagements / loadOdooData stay App-side via the stable
// ActionsContext: closeMonth/reopenMonth are closings-only but sit among the engagement handlers
// that must stay (saveEngSetup owns engSetupModal; deleteEngagement owns engDelete AND writes
// closingDrill), so keeping them together is the smaller, clearer diff.
//
// colLabel MOVED IN: it is closings-only (all 3 call sites were in this block) and is a pure
// function of closingMatrix, which arrives as a prop.
//
// NO Escape branch: closingDrill is not in App's global Escape chain (verified) — it closes via its
// own "✕ Close" link. Nothing to relocate.
//
// NAMED CHANGES (see docs/phase3-closings-evidence.md):
//   canPerform(currentUser, "createEngagement")      -> canCreateEngagement prop
//   canPerform(currentUser, "approveTaskCompletion") -> canApproveCompletion prop
// currentUser is rebuilt on every App render, so passing it would defeat React.memo. Both booleans
// are precomputed in App alongside its existing capability flags (:998-1005); canApproveCompletion
// ALREADY existed there and is byte-identical to the inline call this replaces.
const ClosingsView = React.memo(function ClosingsView({
  closingMatrix, closingDrill, setClosingDrill, engagements, currentCompany,
  currentAccountId, canSignoffMonthlyClosing,
  canCreateEngagement, canApproveCompletion, setSelectedTask, setEngSetupModal,
  editedOdooTasks, todayStr,
}) {
  const { loadEngagements, loadOdooData, closeMonth, reopenMonth, isActiveOdooTask, formatDate, renderStageGroups } = useActions();
  const [signoffs, setSignoffs] = useState([]);
  const [signForm, setSignForm] = useState({ answers: ["", "", ""], busy: false, error: "" });
  const loadSequence = useRef(0);
  useEffect(() => {
    const seq = ++loadSequence.current; const controller = new AbortController();
    fetch("/integrations/odoo/closing-signoffs", { credentials: "include", signal: controller.signal })
      .then(async (response) => ({ response, body: await response.json().catch(() => ({})) }))
      .then(({ response, body }) => { if (seq === loadSequence.current && response.ok) setSignoffs(Array.isArray(body.closings) ? body.closings : []); })
      .catch(() => {});
    return () => controller.abort();
  }, [currentCompany]);
  useEffect(() => { setSignForm({ answers: ["", "", ""], busy: false, error: "" }); }, [closingDrill?.engId, closingDrill?.ym]);

  // Ticket 1866: the submit EVENT and the engagement ROW are two arguments. They were one ("e"), so preventDefault
  // ran on the row, threw, and the browser submitted the form natively: a page reload, and nothing sent.
  async function submitClosingSignoff(event, row, cell, period) {
    event.preventDefault();
    const answers = signForm.answers.map((value) => value.trim());
    if (answers.some((value) => !value)) { setSignForm((form) => ({ ...form, error: "All three closing answers are required." })); return; }
    setSignForm((form) => ({ ...form, busy: true, error: "" }));
    try {
      const response = await fetch("/integrations/odoo/closing-signoffs", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId: Number(currentCompany), clientId: Number(row.clientId), projectId: Number(row.projectId), milestoneId: Number(cell.milestone.id), period, answers }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "The closing could not be signed.");
      setSignoffs((rows) => [...rows, body.closing]); setSignForm({ answers: ["", "", ""], busy: false, error: "" });
    } catch (error) { setSignForm((form) => ({ ...form, busy: false, error: error.message })); }
  }
  // Moved from App (:2362) — closings-only, and a pure function of the closingMatrix prop.
  const colLabel = (p) => `${closingMatrix.MONTHS[Number(p.slice(5, 7)) - 1]} ${p.slice(0, 4)}`;

  return (
  <section className="closings-page">
    <div className="odoo-header">
      <div>
        <p className="eyebrow">Monthly closings</p>
        <h2>Closing tracker</h2>
        <span>{closingMatrix.rows.length} engagement{closingMatrix.rows.length === 1 ? "" : "s"} · {closingMatrix.groups.length} client{closingMatrix.groups.length === 1 ? "" : "s"}{currentCompany ? " · company-filtered" : ""}</span>
      </div>
      <div className="cmx-head-actions">
        <button type="button" className="secondary-action" onClick={() => { loadEngagements(); loadOdooData(); }}><RefreshCw size={15} /> Refresh</button>
      </div>
    </div>

    <div className="cmx-kpis">
      <div className="cmx-kpi green"><span>Closed · {closingMatrix.kpi.label}</span><strong>{closingMatrix.kpi.closed}/{closingMatrix.kpi.total}</strong><em>months closed</em></div>
      <div className="cmx-kpi amber"><span>In progress</span><strong>{closingMatrix.kpi.inProgress + closingMatrix.kpi.ready}</strong><em>{closingMatrix.kpi.ready} ready to close</em></div>
      <div className="cmx-kpi red"><span>Overdue</span><strong>{closingMatrix.kpi.overdue}</strong><em>past close deadline</em></div>
      <div className="cmx-kpi"><span>Engagements</span><strong>{closingMatrix.rows.length}</strong><em>active monthly clients</em></div>
    </div>

    {closingMatrix.rows.length === 0 ? (
      <p className="email-empty">No monthly engagements yet. When a contract is won with a recurring service — or you add an engagement — its month-by-month closings appear here as a clients × months grid.</p>
    ) : (
      <div className="cmx-wrap">
        <table className="cmx-table">
          <thead>
            <tr>
              <th className="cmx-rowhead cmx-corner">Client · Service</th>
              {closingMatrix.columns.map((p) => <th key={p} className={`cmx-col${p === closingMatrix.curYm ? " cur" : ""}`}>{colLabel(p)}</th>)}
            </tr>
          </thead>
          {closingMatrix.groups.map((g) => (
            <tbody key={g.client} className="cmx-group">
              <tr className="cmx-client-row"><th className="cmx-client" colSpan={closingMatrix.columns.length + 1}>{g.client}</th></tr>
              {g.engagements.map((e) => (
                <tr key={e.id}>
                  <th className="cmx-rowhead">
                    <span className="cmx-svc">{e.service}</span>
                    <span className="cmx-term">{e.durationMonths} mo{e.status && e.status !== "active" ? ` · ${e.status}` : ""}{e.renewalDue ? " · renew" : ""}</span>
                    {(e.status === "active" || !e.status) && canCreateEngagement && (
                      <button type="button" className="cmx-renew" onClick={() => { const en = engagements.find((x) => x.id === e.id) || e; setEngSetupModal({ id: en.id, active: true, clientName: en.clientName, service: en.service, type: en.type || "retainer", cadence: en.cadence || "monthly", ongoing: !!en.ongoing, durationMonths: en.durationMonths || 12, managerId: en.managerId || "", busy: false, error: "" }); }}><Pencil size={13} /> Edit</button>
                    )}
                  </th>
                  {closingMatrix.columns.map((p) => {
                    const c = e.cells[p];
                    if (!c) return <td key={p} className="cmx-cell cmx-out">·</td>;
                    const sel = closingDrill && closingDrill.engId === e.id && closingDrill.ym === p;
                    const glyph = c.status === "closed" ? <Check size={13} /> : c.status === "overdue" ? "!" : (c.status === "scheduled" || c.status === "pending") ? "·" : c.total ? `${c.progress}%` : "·";
                    return (
                      <td key={p} className={`cmx-cell ${c.status}${p === closingMatrix.curYm ? " cur" : ""}${sel ? " sel" : ""}`}>
                        <button type="button" className="cmx-cell-btn" onClick={() => setClosingDrill(sel ? null : { engId: e.id, ym: p })} title={`${colLabel(p)} — ${c.status.replace("_", " ")}${c.total ? ` · ${c.done}/${c.total} tasks` : ""}${c.deadline ? ` · due ${formatDate(c.deadline)}` : ""}`}>{glyph}</button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    )}

    <div className="cmx-legend">
      <span className="cmx-chip closed"><Check size={12} /> Closed</span>
      <span className="cmx-chip ready">Ready</span>
      <span className="cmx-chip in_progress">In progress</span>
      <span className="cmx-chip not_started">Not started</span>
      <span className="cmx-chip overdue">! Overdue</span>
      <span className="cmx-chip scheduled">Scheduled</span>
    </div>

    {closingDrill && (() => {
      const e = closingMatrix.rows.find((r) => r.id === closingDrill.engId);
      const c = e && e.cells[closingDrill.ym];
      if (!e || !c) return null;
      const ms = c.milestone;
      const tasks = ms ? editedOdooTasks.filter((t) => t.milestoneId === ms.id) : [];
      const signed = signoffs.find((row) => Number(row.projectId) === Number(e.projectId) && row.period === closingDrill.ym);
      const eligibleToSign = Boolean(ms && canSignoffMonthlyClosing && Number(e.closingManagerByPeriod?.[closingDrill.ym]) === Number(currentAccountId));
      return (
        <div className="cmx-drill">
          <div className="cmx-drill-head">
            <div>
              <p className="eyebrow">{e.clientName} · {e.service}</p>
              <h3>{colLabel(closingDrill.ym)} closing <span className={`cmx-status-tag ${c.status}`}>{c.status.replace("_", " ")}</span></h3>
              <span>{ms ? `Due ${formatDate(c.deadline)}` : "Scheduled — not yet generated"}{ms && ms.isReached && ms.reachedDate ? ` · closed ${formatDate(ms.reachedDate)}` : ""} · {c.done}/{c.total} tasks done</span>
            </div>
            <div className="cmx-drill-actions">
              {ms && canApproveCompletion && (ms.isReached
                ? <button type="button" className="secondary-action" onClick={() => reopenMonth(ms.id)}>↩ Reopen</button>
                : <button type="button" className="primary-action" disabled={!c.total || c.done < c.total} onClick={() => closeMonth(ms.id)} title={c.total && c.done < c.total ? `Complete all ${c.total} tasks to close this month` : "Mark this month's closing complete"}><Check size={14} /> Close month</button>
              )}
              <button type="button" className="link-btn" onClick={() => setClosingDrill(null)}><X size={14} /></button>
            </div>
          </div>
          {tasks.length === 0 ? (
            <p className="email-empty">{ms ? "No tasks under this closing." : "This month is scheduled — its tasks are created automatically when the month arrives (or via the engagement’s materialize action)."}</p>
          ) : (
            <div className="cmx-task-list">
              {/* Task 3: same staging block as Projects — tasks grouped by stage in workflow order (Data & Documents Collection first). */}
              {renderStageGroups(tasks, (t) => {
                const done = !isActiveOdooTask(t);
                const od = !done && t.deadline && String(t.deadline).slice(0, 10) < todayStr;
                return (
                  <button type="button" className="cmx-task-row" key={t.id} onClick={() => setSelectedTask(t)}>
                    <span className={`cmx-task-dot ${done ? "done" : od ? "od" : "open"}`} />
                    <span className="cmx-task-name">{t.name.replace(/^[\s💬📎]+/, "")}</span>
                    <span className="cmx-task-meta">{t.deadline ? formatDate(String(t.deadline).slice(0, 10)) : "—"}</span>
                  </button>
                );
              })}
            </div>
          )}
          {signed ? (
            <div className="cmx-signoff-complete" data-testid="closing-signed">
              <strong>Monthly closing signed</strong><span>{formatDate(signed.signedAt)} · record #{signed.id}</span>
            </div>
          ) : eligibleToSign ? (
            <form className="cmx-signoff" data-testid="closing-signoff-form" onSubmit={(event) => submitClosingSignoff(event, e, c, closingDrill.ym)}>
              <h4>Project Manager sign-off</h4>
              {["Closing question 1", "Closing question 2", "Closing question 3"].map((label, index) => (
                <label key={label}>{label}<textarea value={signForm.answers[index]} onChange={(event) => setSignForm((form) => ({ ...form, answers: form.answers.map((answer, at) => at === index ? event.target.value : answer) }))} /></label>
              ))}
              {signForm.error && <p className="auth-error">{signForm.error}</p>}
              <button type="submit" className="primary-action" disabled={signForm.busy}>{signForm.busy ? "Signing…" : "Sign monthly closing"}</button>
            </form>
          ) : canSignoffMonthlyClosing && ms ? (
            <p className="team-muted" data-testid="closing-not-assigned">Only the assigned CRM Project Manager may sign this closing.</p>
          ) : null}
        </div>
      );
    })()}
  </section>
  );
});

export default ClosingsView;
