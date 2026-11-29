import React from "react";
import { Check, Hourglass, Pencil, RefreshCw, Square } from "lucide-react";
import { useActions } from "../../context/ActionsContext.js";
import { isRequirementTask } from "../../lib/messages.js";
import { isTaskDone } from "../../lib/taskStatus.js";

// Phase 3 view #6 — extraction of the "portal" (client portal) view.
//
// This view owns no state. Round 7 removed its one atom, the "Updates from our team" feed (portalUpdates),
// with the old CRM it read: the feed looked the client's lead up in the old CRM's opportunities and fetched
// that lead's activities, and the client /data branch always sent opportunities: [], so it was already
// empty for every real client (plan §1, Q3).
//
// Everything is App-owned and arrives as a prop:
//   * portalNote — MUST_SURVIVE. It is an inline editor (.pdc-note-editor: no overlay, no z-index),
//     so the nav is plainly clickable while it is open and a client's typed update would be
//     destroyed on revisit. It is reachable in DEV via the persona switcher.
//   * projectsWithTasks / closingMatrix — the two CROSS-VIEW derived values, both memoized in App
//     (2952602 and 404991b, both PASSed). Before those landed, passing either here would have been
//     memo theatre: a fresh array/object every render defeats React.memo's shallow compare (Rule 3).
//     Portal is the view that forced both.
//   * todayStr — a string, so stable by value; it rolls over at the date change.
//
// portalUpload / portalMessage STAY here: both are called only from this block. portalMessage writes
// portalNote through the `setPortalNote` PROP — a useState setter is referentially stable, so the
// view may write App-owned state without breaking the memo. (The constraint that bites is the
// REVERSE: App cannot call a setter for a useState declared inside a view — the svcBusy lesson.)
//
// The pure helpers clientNameOf / serviceNameOf / isActiveOdooTask / formatDate come through the
// stable ActionsContext rather than as props: they are re-created every App render, so as raw props
// their changing identity would defeat React.memo. This follows the existing crmTagFor precedent.
// (Moving them to src/lib/ would be cleaner and is a candidate follow-up — NOT folded in here, Rule 6.)
//
// NO Escape branch: portalNote is not in App's global Escape chain (verified) — only Cancel closes it.
//
// NAMED CHANGES (see docs/phase3-portal-evidence.md):
//   currentUser.clientName -> clientName · currentUser.name -> currentUserName
//   currentUser.odooId -> currentUserOdooId
const PortalView = React.memo(function PortalView({
  projectsWithTasks, closingMatrix, todayStr, odooLoading,
  clientName, currentUserName, currentUserOdooId, portalNote, setPortalNote, portalMeta, brandName,
}) {
  // T1.6-a. `portalMeta` is null for staff (who reach this view through the persona switcher, ungated)
  // and null for a client on a pre-T1.6 server — both mean "no trim was applied", so both see everything.
  // A client whose grant is [] gets `categories: []`, which is a DIFFERENT statement and must NOT default.
  const grantedCats = Array.isArray(portalMeta?.categories) ? portalMeta.categories : null;
  const mayCollect = !grantedCats || grantedCats.includes("collection");
  const mayProgress = !grantedCats || grantedCats.includes("progress");
  const unclassified = Number(portalMeta?.unclassified) || 0;
  const { loadOdooData, setLiveMessage, clientNameOf, serviceNameOf, formatDate } = useActions();

  // T1.2b: /data and /engagements are now SERVER-scoped to the caller's client — projects/tasks/closings
  // for their company only — so the portal TRUSTS that scope instead of re-deriving it from a fragile
  // client-side NAME match. That match wrongly hid a project owned by a CONTACT of the company (its name
  // ≠ the company name), and a client-side relabel was never a security boundary anyway — the server is
  // (that relabel WAS the persona-switcher hole). Everything a real client session receives is already theirs.
  const myProjects = projectsWithTasks;
  // T1.4b-2 / UID 1255: done-ness comes from the SERVER's state-derived flag, via the shared isTaskDone.
  // For a real client row that flag is present (state-only); the fallback (state or stage-name) only runs
  // for unstamped rows, i.e. the DEV persona preview where the server saw a staff session.
  // UID 1255 — the same shared predicate the rest of the app now uses. It already prefers the server
  // `done` flag, so this is exactly what the old inline version did, minus the duplication.
  const taskDone = isTaskDone;
  // T1.6-b — a request the client has submitted but the firm has not yet confirmed. The task is NOT done;
  // it is waiting on a staff member. The portal shows this as its own state so the client neither thinks
  // nothing happened (and re-uploads) nor is told it is "complete" (which would be a lie until confirmed).
  const taskAwaiting = (t) => t.awaitingConfirmation === true;
  // Authorship, completion and confirmation are all decided by the SERVER from the session now — the body
  // no longer carries actorId / asClient (a client could set them; the server ignored them, T1.6-b), so
  // the portal simply says "this is done being collected, please confirm" via `complete`.
  async function portalUpload(taskId, file) {
    if (!file) return;
    const dataUrl = await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file); });
    const base64 = String(dataUrl).split(",")[1] || "";
    try {
      const res = await fetch(`/integrations/odoo/tasks/${taskId}/attachment`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fileName: file.name, data: base64, complete: true }) });
      if (!res.ok) throw new Error("Upload failed.");
      setLiveMessage(`Uploaded ${file.name} — sent to your ${brandName} team for confirmation.`); window.setTimeout(() => setLiveMessage(""), 2600);
      await loadOdooData();
    } catch (err) { setLiveMessage(err.message); window.setTimeout(() => setLiveMessage(""), 2600); }
  }
  async function portalMessage(taskId, text) {
    const body = String(text || "").trim();
    if (!body) return;
    setPortalNote((n) => (n ? { ...n, busy: true } : n));
    try {
      const res = await fetch(`/integrations/odoo/tasks/${taskId}/message`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body, complete: true }) });
      if (!res.ok) throw new Error("Couldn't send your update.");
      setPortalNote(null); setLiveMessage(`Update sent — awaiting confirmation from your ${brandName} team.`); window.setTimeout(() => setLiveMessage(""), 2600);
      await loadOdooData();
    } catch (err) { setPortalNote((n) => (n ? { ...n, busy: false } : n)); setLiveMessage(err.message); window.setTimeout(() => setLiveMessage(""), 2600); }
  }
  return (
    <section className="portal-page">
      <div className="odoo-header">
        <div>
          <p className="eyebrow">Welcome</p>
          <h2>{clientName || "Your engagement"}</h2>
          <span>Your engagement progress with {brandName}.</span>
        </div>
        <button type="button" className="primary-action" onClick={loadOdooData} disabled={odooLoading}>
          <RefreshCw size={16} />{odooLoading ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      {/* Task 7b/7c: the client lands on Data Collection — outstanding document uploads across all projects, with due/overdue status computed on load. */}
      {(() => {
        // T1.6-a: the server already removed these rows, so the card would otherwise render "you're all
        // caught up" — which is false, and the exact silent-omission failure this workstream exists to
        // stop. Say the section is turned off, and who turns it back on.
        if (!mayCollect) return (
          <div className="portal-datacoll">
            <div className="portal-datacoll-head"><div><h3>Data collection</h3>
              <p>Document requests aren’t part of your portal access. If you were expecting to upload documents here, ask your {brandName} contact to enable them.</p>
            </div></div>
          </div>
        );
        // What the CLIENT acts on is the "collection" PHASE — declared on the service template and pinned
        // per Odoo stage id by the server (T1.4b). This replaces a browser-side /data.*collection/i test on
        // the stage NAME, which was never enforcement and failed OPEN: "Data Collection Review" and
        // "Data Cleanup — Collection Notes" both matched it. Later 📎 stages (Prepare/Submit/File) are the
        // firm's own work and are phase "internal", so they never appear here.
        // Within that phase, match ALL requirement types (📎 document, 💬 message, 💬📎 either) — the old
        // startsWith("📎") silently dropped 💬 and 💬📎, the exact "either satisfies" case this card promises.
        const allDocs = myProjects.flatMap((p) => (p.tasks || []).filter((t) => t.phase === "collection" && isRequirementTask(t.name)).map((t) => ({ ...t, _service: serviceNameOf(p) })));
        // Three states, not two. A submitted-but-unconfirmed item is neither "still needed" (it would nag
        // the client to re-upload) nor "received" (the firm hasn't accepted it yet) — it is awaiting.
        const awaiting = allDocs.filter((t) => !taskDone(t) && taskAwaiting(t));
        const pending = allDocs.filter((t) => !taskDone(t) && !taskAwaiting(t));
        const received = allDocs.filter((t) => taskDone(t)).length;
        const overdueCount = pending.filter((t) => t.deadline && String(t.deadline).slice(0, 10) < todayStr).length;
        const dueInfo = (t) => {
          const dl = t.deadline ? String(t.deadline).slice(0, 10) : "";
          if (!dl) return { cls: "", label: "No due date" };
          if (dl < todayStr) return { cls: "overdue", label: `Overdue — was due ${formatDate(dl)}` };
          const soon = (new Date(dl).getTime() - new Date(todayStr).getTime()) <= 7 * 86400000;
          return { cls: soon ? "soon" : "upcoming", label: `Due ${formatDate(dl)}` };
        };
        return (
          <div className="portal-datacoll">
            <div className="portal-datacoll-head">
              <div>
                <h3>Data collection{pending.length ? " — action needed" : ""}</h3>
                <p>For each item, upload the requested document <strong>or</strong> send a short update — either one satisfies the request so we can start your work. New requirements open the first week of each month.</p>
              </div>
              <div className="portal-datacoll-stats">
                <span className="pdc-stat need">{pending.length} needed</span>
                {overdueCount > 0 && <span className="pdc-stat od">{overdueCount} overdue</span>}
                {awaiting.length > 0 && <span className="pdc-stat await">{awaiting.length} awaiting confirmation</span>}
                {received > 0 && <span className="pdc-stat done">{received} received</span>}
              </div>
            </div>
            {/* T1.6-b: submitted items the firm has not yet confirmed. Shown as their own read-only group so
                the client sees their submission landed and is being reviewed — never back under "needed". */}
            {awaiting.length > 0 && (
              <div className="portal-datacoll-await">
                {awaiting.map((t) => (
                  <div className="portal-datacoll-awaitrow" key={`await-${t.id}`}>
                    <Check size={14} />
                    <span className="pdc-name">{String(t.name).replace(/^[\s💬📎]+/, "")}</span>
                    <span className="pdc-sub">Submitted — awaiting confirmation from your {brandName} team.</span>
                  </div>
                ))}
              </div>
            )}
            {/* T1.6-a: a stage the server could not classify is HIDDEN, and a hidden request is
                indistinguishable from no request at all. Report the count rather than swallow it, so the
                client knows to ask rather than assume nothing is owed. */}
            {unclassified > 0 && (
              <p className="portal-datacoll-empty">{unclassified} item{unclassified === 1 ? "" : "s"} could not be classified and {unclassified === 1 ? "is" : "are"} not shown here — please check with your {brandName} contact.</p>
            )}
            {pending.length === 0 ? (
              <p className="portal-datacoll-empty"><Check size={14} /> You're all caught up — nothing to upload right now.</p>
            ) : (
              <div className="portal-datacoll-list">
                {pending.map((t) => { const di = dueInfo(t); const editing = portalNote?.taskId === t.id; return (
                  <div className="portal-datacoll-rowwrap" key={t.id}>
                    <div className={`portal-datacoll-row ${di.cls}`}>
                      <div className="pdc-main">
                        <span className="pdc-name">{String(t.name).replace(/^[\s💬📎]+/, "")}</span>
                        <span className="pdc-sub">{t._service}{t.milestone ? ` · ${String(t.milestone).replace(/\s*—\s*Monthly Closing$/i, "")}` : ""} · {di.label}</span>
                      </div>
                      <div className="pdc-actions">
                        <button type="button" className="pdc-update-btn" onClick={() => setPortalNote(editing ? null : { taskId: t.id, text: "", busy: false })}><Pencil size={13} /> Send update</button>
                        <label className="task-upload-btn">Upload<input type="file" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; if (f) portalUpload(t.id, f); e.target.value = ""; }} /></label>
                      </div>
                    </div>
                    {editing && (
                      <div className="pdc-note-editor">
                        <textarea className="crm-form-input" rows={2} value={portalNote.text} onChange={(e) => setPortalNote((n) => ({ ...n, text: e.target.value }))} placeholder="Send an update instead of a file — e.g. “Emailed the documents” or “Not applicable this month.” Either an update or a document satisfies this request." autoFocus />
                        <div className="pdc-note-actions">
                          <button type="button" className="secondary-action" onClick={() => setPortalNote(null)}>Cancel</button>
                          <button type="button" className="primary-action" disabled={portalNote.busy || !portalNote.text.trim()} onClick={() => portalMessage(t.id, portalNote.text)}>{portalNote.busy ? "Sending…" : "Send update"}</button>
                        </div>
                      </div>
                    )}
                  </div>
                ); })}
              </div>
            )}
          </div>
        );
      })()}

      {/* T1.6-a: without the `progress` grant the server ships no milestones and strips each project's
          progress, so these timelines would render as uniformly 0%-complete — a false statement about the
          firm's work, not an absence of one. Withhold the section explicitly instead. */}
      {!mayProgress ? (
        <div className="crm-empty" style={{ padding: "48px", textAlign: "center" }}>
          Progress tracking isn’t part of your portal access. Ask your {brandName} contact if you need it.
        </div>
      ) : myProjects.length === 0 ? (
        <div className="crm-empty" style={{ padding: "48px", textAlign: "center" }}>
          Your engagement is being set up. Progress will appear here shortly.
        </div>
      ) : myProjects.map((project) => {
        // Order stages by each stage's first task id (creation = template/workflow order) so the timeline reads Data Collection → … → Closure.
        const stageFirstId = {};
        (project.tasks || []).forEach((t) => { const s = t.stage; if (s && (stageFirstId[s] === undefined || (Number(t.id) || 0) < stageFirstId[s])) stageFirstId[s] = Number(t.id) || 0; });
        const orderedStages = Object.keys(stageFirstId).sort((a, b) => stageFirstId[a] - stageFirstId[b]);
        const doneStages = orderedStages.filter((s) => project.tasks.filter((t) => t.stage === s).every((t) => taskDone(t)));
        const currentStage = orderedStages.find((s) => !doneStages.includes(s)) || orderedStages[orderedStages.length - 1];
        return (
          <div className="portal-project-card" key={project.id}>
            <div className="portal-project-head">
              <strong>{serviceNameOf(project)}</strong>
              <span>{project.progress}% complete</span>
            </div>
            <div className="portal-timeline">
              {orderedStages.map((s) => {
                const state = doneStages.includes(s) ? "done" : s === currentStage ? "current" : "todo";
                return (
                  <div className={`portal-step ${state}`} key={s}>
                    <span className="portal-step-dot">{state === "done" ? <Check size={16} aria-hidden="true" /> : state === "current" ? <Hourglass size={15} aria-hidden="true" /> : <Square size={14} aria-hidden="true" />}</span>
                    <span className="portal-step-label">{s}</span>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      {(() => {
        const myClosings = closingMatrix.rows; // T1.2b: /engagements is server-scoped to the caller's client, so trust it (no fragile name re-filter)
        if (!myClosings.length) return null;
        return (
          <div className="portal-project-card">
            <div className="portal-project-head"><strong>Monthly closings</strong><span>Your month-by-month status</span></div>
            {myClosings.map((r) => (
              <div key={r.id} className="portal-closings">
                <div className="portal-closings-svc">{r.service}</div>
                <div className="portal-closings-months">
                  {r.periods.map((p) => { const c = r.cells[p]; if (!c) return null; const lbl = `${closingMatrix.MONTHS[Number(p.slice(5, 7)) - 1]} ${p.slice(0, 4)}`; return (
                    <div key={p} className={`portal-closing-cell ${c.status}`}>
                      <span className="pcc-mon">{lbl}</span>
                      <span className="pcc-stat">{c.status === "closed" ? <><Check size={12} /> Closed</> : c.status === "overdue" ? "Overdue" : c.status === "scheduled" ? "Upcoming" : c.total ? `${c.progress}%` : "—"}</span>
                    </div>
                  ); })}
                </div>
              </div>
            ))}
          </div>
        );
      })()}
    </section>
  );
});

export default PortalView;
