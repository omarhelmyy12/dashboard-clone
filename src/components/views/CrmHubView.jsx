import React, { useEffect, useRef } from "react";
import { UserPlus, RefreshCw, Pencil, Archive, ArchiveRestore, Link2, MapPin, Eye, EyeOff } from "lucide-react";
import { CRM_LABELS as L, CRM_TABS } from "../../../shared/crm-vocabulary.mjs";
import CrmPipeline, { TotalsFigure } from "./CrmPipeline.jsx";
import CrmEngagements from "./CrmEngagements.jsx";
import { CrmHandoverQueue, CrmWorkload } from "./CrmHandover.jsx";
import CrmToday from "./CrmToday.jsx";
import CrmRenewals from "./CrmRenewals.jsx";
import CrmReports from "./CrmReports.jsx";

// New CRM, round 1a: the page shell and the Clients tab. Round 1b adds the Pipeline tab (CrmPipeline.jsx),
// which opens this file's client form in place when a lead is for a client that does not exist yet. Rounds
// 2-3 add Engagements (CrmEngagements.jsx), and Handover and Workload (CrmHandover.jsx) for crmHandover holders.
// Round 4b: crmAssignPm holders (canAssignPm) also act on the Handover tab: assign, start and retry handovers.
// Rounds 5-6: Today, Renewals and Reports (CrmToday.jsx, CrmRenewals.jsx, CrmReports.jsx, with the Dubai section
// inside Reports), shown to every CRM user like Engagements and Clients, and filled only for crmFull holders.
// Round 8: the exact Administrator (isAdmin) leaves a client out of the figures on Clients, and retires a stale
// delivery row on Handover.
//
// THIS VIEW OWNS NO STATE THAT A USER CAN SEE. Everything (the loaded clients, the open create panel and
// what was typed into it, the row being edited, the active tab) lives in ONE App-owned atom, `crmHub`,
// and arrives as a prop with its setter. Views unmount on navigation; the Contacts view lost typed input
// that way twice (usage locality is not lifetime locality). The only local thing is the search debounce
// timer, which holds nothing a user can see.
//
// EVERY USER-FACING STRING comes from shared/crm-vocabulary.mjs. Error text is the server's `error`, which
// is itself the vocabulary's message for that code.

async function call(method, url, body) {
  const init = { method, credentials: "include", headers: {} };
  if (body !== undefined) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(body); }
  try {
    const response = await fetch(url, init);
    let json = null; try { json = await response.json(); } catch { json = null; }
    return { status: response.status, json: json || {} };
  } catch {
    return { status: 0, json: {} };
  }
}

const CrmHubView = React.memo(function CrmHubView({
  crmHub, setCrmHub, currentCompany, isAdmin, canPipeline, canFull, canStartWork, canSign, canHandover, canAssignPm,
}) {
  const hub = crmHub;
  const update = (patch) => setCrmHub((prev) => ({ ...prev, ...(typeof patch === "function" ? patch(prev) : patch) }));
  const companyParam = isAdmin && currentCompany ? String(currentCompany) : "";
  const withCompany = (url) => (companyParam ? `${url}${url.includes("?") ? "&" : "?"}companyId=${encodeURIComponent(companyParam)}` : url);
  const companyKey = companyParam || "own";
  // Rounds 2-3: a tab that names a capability (Handover, Workload) shows only to its holders, so the handover
  // right stays separately switchable (Q55). The others keep round 1's rule: shown, and "coming later" inside.
  const visibleTabs = CRM_TABS.filter((t) => t.capability !== "crmHandover" || canHandover);
  // Round 1b: the pipeline is the working surface, so it is the default for anyone who can use it. A remembered
  // tab counts only while it is still visible and available (the atom outlives a capability change); a
  // handover-only account lands on the queue.
  const fallbackTab = canPipeline ? "pipeline" : canFull ? "clients" : canHandover ? "handover" : "clients";
  const tab = visibleTabs.some((t) => t.key === hub.tab && t.available) ? hub.tab : fallbackTab;

  // The Administrator acts in the company chosen in the switcher; until one is chosen there is nothing to
  // load. Without this guard the first request went out company-less, and its late 400 overwrote the good
  // answer that followed it (measured: a stale error banner, and an empty handler list).
  const waitingForCompany = isAdmin && !companyParam;
  // A response is applied only if it answers the LATEST request of its kind: switching company or toggling
  // archived while a request is in flight must not let the older answer land last.
  const latestClients = useRef(""); const latestHandlers = useRef("");
  const loadClients = async (showArchived = hub.showArchived) => {
    if (!canFull || waitingForCompany) return;
    const token = `${companyKey}|${showArchived ? 1 : 0}|${Date.now()}|${Math.random()}`;
    latestClients.current = token;
    update({ loading: true, error: "" });
    const r = await call("GET", withCompany(`/integrations/crm/clients${showArchived ? "?includeArchived=1" : ""}`));
    if (latestClients.current !== token) return;
    if (r.status === 200) update({ loading: false, error: "", clients: r.json.clients || [], loadedFor: companyKey });
    else update({ loading: false, error: r.json.error || L.loadFailed, loadedFor: companyKey });
  };
  const loadHandlers = async () => {
    if (waitingForCompany) return;
    const token = `${companyKey}|${Date.now()}|${Math.random()}`;
    latestHandlers.current = token;
    const r = await call("GET", withCompany("/integrations/crm/client-handlers"));
    if (latestHandlers.current !== token) return;
    update({ handlers: r.status === 200 ? (r.json.handlers || []) : [] });
  };

  // Also re-run on a tab switch: a write on another tab marks the list stale (loadedFor null, crmMarkStale),
  // and the list stays mounted with the page. An up-to-date list is not refetched.
  useEffect(() => {
    if (!waitingForCompany && hub.loadedFor !== companyKey) { loadClients(); if (canPipeline) loadHandlers(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyKey, tab]);

  // Search before create: debounced, read-only, results kept in the App-owned draft.
  const timer = useRef(null);
  const draftName = hub.draft ? hub.draft.name : "";
  useEffect(() => {
    if (!hub.draft) return undefined;
    window.clearTimeout(timer.current);
    const query = draftName.trim();
    if ([...query].length < 2) { update((prev) => ({ draft: prev.draft && { ...prev.draft, search: null, searching: false } })); return undefined; }
    timer.current = window.setTimeout(async () => {
      update((prev) => ({ draft: prev.draft && { ...prev.draft, searching: true } }));
      const r = await call("GET", withCompany(`/integrations/crm/clients/search?q=${encodeURIComponent(query)}`));
      update((prev) => (prev.draft && prev.draft.name.trim() === query
        ? { draft: { ...prev.draft, searching: false, search: r.status === 200 ? r.json : null } } : {}));
    }, 400);
    return () => window.clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftName, companyKey]);

  const openDraft = (name = "", forLead = false) => update({ draft: { name, forLead, dubai: false, handlerId: "", partnerId: null, partnerName: "", search: null, searching: false, error: "", near: null, odooExists: null, busy: false }, notice: "" });
  const setDraft = (patch) => update((prev) => ({ draft: prev.draft && { ...prev.draft, ...patch } }));

  const submitDraft = async (confirmNear = false) => {
    const d = hub.draft; if (!d || d.busy) return;
    setDraft({ busy: true, error: "", near: null, odooExists: null });
    const body = { name: d.name, dubai: d.dubai, clientHandlerAccountId: Number(d.handlerId) || 0 };
    if (d.partnerId) body.odooPartnerId = d.partnerId;
    if (confirmNear) body.confirmNear = true;
    if (companyParam) body.companyId = Number(companyParam);
    const r = await call("POST", "/integrations/crm/clients", body);
    if (r.status === 201) {
      // A client created from the lead panel is handed to it (createdForLead) and picked there.
      update((prev) => ({ draft: null, notice: d.forLead ? prev.notice : L.created,
        createdForLead: d.forLead ? { id: r.json.client.id, name: r.json.client.name, dubai: r.json.client.dubai } : prev.createdForLead,
        clients: [...(prev.clients || []), r.json.client].sort((a, b) => a.name.localeCompare(b.name)) }));
      return;
    }
    setDraft({ busy: false, error: r.json.error || L.saveFailed,
      near: r.json.code === "NEAR_MATCH" ? (r.json.candidates || []) : null,
      odooExists: r.json.code === "ODOO_CLIENT_EXISTS" ? (r.json.partners || []) : null });
  };

  const saveEdit = async () => {
    const e = hub.editing; if (!e || e.busy) return;
    const original = (hub.clients || []).find((c) => c.id === e.id); if (!original) return;
    const body = { version: e.version };
    if (e.name !== original.name) body.name = e.name;
    if (e.dubai !== original.dubai) body.dubai = e.dubai;
    if (Number(e.handlerId) !== original.clientHandlerAccountId) body.clientHandlerAccountId = Number(e.handlerId);
    update({ editing: { ...e, busy: true, error: "" } });
    const r = await call("PATCH", `/integrations/crm/clients/${e.id}`, body);
    if (r.status === 200) {
      update((prev) => ({ editing: null, notice: L.updated, clients: (prev.clients || []).map((c) => (c.id === e.id ? r.json.client : c)) }));
    } else {
      update({ editing: { ...e, busy: false, error: r.json.error || L.saveFailed } });
    }
  };

  const toggleArchive = async (client) => {
    const r = await call("PATCH", `/integrations/crm/clients/${client.id}`, { version: client.version, archived: !client.archived });
    if (r.status === 200) {
      update((prev) => ({ notice: L.updated, clients: (prev.clients || [])
        .map((c) => (c.id === client.id ? r.json.client : c))
        .filter((c) => prev.showArchived || !c.archived) }));
    } else update({ error: r.json.error || L.saveFailed });
  };
  // Round 8: the exact Administrator leaves a client (and its deals) out of the Today and Reports figures, or counts
  // it again. The server refuses the field from anyone else. Today and Reports reload on every visit.
  const toggleFigures = async (client) => {
    const r = await call("PATCH", `/integrations/crm/clients/${client.id}`, { version: client.version, excludeFromFigures: !client.excludeFromFigures });
    if (r.status === 200) {
      update((prev) => ({ notice: L.updated, clients: (prev.clients || []).map((c) => (c.id === client.id ? r.json.client : c)) }));
    } else update({ error: r.json.error || L.saveFailed });
  };

  const handlerOptions = (hub.handlers || []).map((h) => <option key={h.id} value={h.id}>{h.name}</option>);
  const d = hub.draft;
  const search = d && d.search;
  // The round-1a client form, built once: the Clients tab shows it, and so does the lead panel when the
  // lead's client does not exist yet (a pipeline-only user can create one without the Clients tab).
  const clientDraftPanel = d && (
    <div className="crm2-panel">
      <label className="modal-label">{L.clientName}
        <input className="crm-form-input" value={d.name} maxLength={160} onChange={(e) => setDraft({ name: e.target.value, partnerId: null, partnerName: "", near: null, odooExists: null, error: "" })} autoFocus />
      </label>
      <p className="crm2-hint">{d.searching ? L.searching : L.searchHint}</p>
      {search && (search.crm || []).length > 0 && (
        <ul className="crm2-matches">
          {search.crm.map((m) => <li key={`c${m.id}`}><strong>{m.match === "exact" ? L.existsInCrm : L.similarInCrm}</strong> {m.name}{m.archived ? ` · ${L.archived}` : ""}</li>)}
        </ul>
      )}
      {search && search.odoo && !search.odoo.available && <p className="crm2-hint">{L.odooUnavailable}</p>}
      {search && search.odoo && (search.odoo.partners || []).filter((p) => p.match).length > 0 && (
        <ul className="crm2-matches">
          {search.odoo.partners.filter((p) => p.match).map((p) => (
            <li key={`o${p.id}`}>
              <strong>{p.match === "exact" ? L.existsInOdoo : L.similarInOdoo}</strong> {p.name}{" "}
              {p.linkedClientId ? <em>{L.linkedToClient}</em> : (
                <button type="button" className="link-btn" onClick={() => setDraft({ partnerId: p.id, partnerName: p.name, odooExists: null })}><Link2 size={13} /> {L.linkThisOdoo}</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {d.partnerId && <p className="crm2-hint"><Link2 size={13} /> {L.linkedOdoo}: {d.partnerName}</p>}
      <label className="modal-label">{L.clientHandler}
        <select className="crm-form-input" value={d.handlerId} onChange={(e) => setDraft({ handlerId: e.target.value })}>
          <option value="">{L.chooseHandler}</option>
          {handlerOptions}
        </select>
      </label>
      <label className="crm2-inline-check">
        <input type="checkbox" checked={d.dubai} onChange={(e) => setDraft({ dubai: e.target.checked })} /> {L.dubaiClient}
      </label>
      {d.error && <div className="crm2-error" role="alert">{d.error}</div>}
      {d.odooExists && (
        <ul className="crm2-matches">
          {d.odooExists.map((p) => <li key={`x${p.id}`}>{p.name} <button type="button" className="link-btn" onClick={() => setDraft({ partnerId: p.id, partnerName: p.name, odooExists: null, error: "" })}><Link2 size={13} /> {L.linkThisOdoo}</button></li>)}
        </ul>
      )}
      {d.near && (
        <ul className="crm2-matches">
          {d.near.map((c) => <li key={`${c.source}${c.id}`}>{c.name}</li>)}
        </ul>
      )}
      <div className="crm2-actions">
        <button type="button" className="contacts-refresh" onClick={() => update({ draft: null })} disabled={d.busy}>{L.cancel}</button>
        {d.near && <button type="button" className="contacts-refresh" onClick={() => submitDraft(true)} disabled={d.busy}>{L.createAnyway}</button>}
        <button type="button" className="primary-action" onClick={() => submitDraft(false)} disabled={d.busy || !d.name.trim() || !d.handlerId}>{L.create}</button>
      </div>
    </div>
  );

  return (
    <section className="contacts-page crm2-page">
      <div className="insights-tabs" role="tablist">
        {visibleTabs.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key}
            className={`insights-tab${tab === t.key ? " on" : ""}${t.available ? "" : " crm2-tab-later"}`}
            disabled={!t.available} title={t.available ? undefined : L.comingLater}
            onClick={() => update({ tab: t.key })}>{L[t.labelKey]}</button>
        ))}
      </div>

      {tab === "pipeline" && !canPipeline && <div className="contacts-empty">{L.comingLater}</div>}
      {tab === "pipeline" && canPipeline && (
        <CrmPipeline hub={hub} update={update} withCompany={withCompany} companyParam={companyParam} companyKey={companyKey}
          waitingForCompany={waitingForCompany} call={call} openClientDraft={(name) => openDraft(name, true)} clientDraftPanel={clientDraftPanel}
          canFull={canFull} canStartWork={canStartWork} canSign={canSign} />
      )}

      {tab === "today" && !canFull && <div className="contacts-empty">{L.comingLater}</div>}
      {tab === "today" && canFull && (
        <CrmToday hub={hub} update={update} withCompany={withCompany} companyParam={companyParam} companyKey={companyKey}
          waitingForCompany={waitingForCompany} call={call} canFull={canFull} canPipeline={canPipeline} />
      )}

      {tab === "renewals" && !canFull && <div className="contacts-empty">{L.comingLater}</div>}
      {tab === "renewals" && canFull && (
        <CrmRenewals hub={hub} update={update} withCompany={withCompany} companyParam={companyParam} companyKey={companyKey}
          waitingForCompany={waitingForCompany} call={call} canFull={canFull} />
      )}

      {tab === "reports" && !canFull && <div className="contacts-empty">{L.comingLater}</div>}
      {tab === "reports" && canFull && (
        <CrmReports hub={hub} update={update} withCompany={withCompany} companyParam={companyParam} companyKey={companyKey}
          waitingForCompany={waitingForCompany} call={call} canFull={canFull} />
      )}

      {tab === "engagements" && !canFull && <div className="contacts-empty">{L.comingLater}</div>}
      {tab === "engagements" && canFull && (
        <CrmEngagements hub={hub} update={update} withCompany={withCompany} companyParam={companyParam} companyKey={companyKey}
          waitingForCompany={waitingForCompany} call={call} canFull={canFull} canSign={canSign} />
      )}

      {tab === "handover" && !canHandover && <div className="contacts-empty">{L.comingLater}</div>}
      {tab === "handover" && canHandover && (
        <CrmHandoverQueue hub={hub} update={update} withCompany={withCompany} companyParam={companyParam} companyKey={companyKey}
          waitingForCompany={waitingForCompany} call={call} canFull={canFull} canSign={canSign} canAssignPm={canAssignPm} isAdmin={isAdmin} />
      )}

      {tab === "workload" && !canHandover && <div className="contacts-empty">{L.comingLater}</div>}
      {tab === "workload" && canHandover && (
        <CrmWorkload hub={hub} update={update} withCompany={withCompany} companyParam={companyParam} companyKey={companyKey}
          waitingForCompany={waitingForCompany} call={call} canFull={canFull} canSign={canSign} />
      )}

      {tab === "clients" && !canFull && <div className="contacts-empty">{L.comingLater}</div>}

      {tab === "clients" && canFull && (
        <>
          <div className="contacts-toolbar">
            <label className="crm2-inline-check">
              <input type="checkbox" checked={Boolean(hub.showArchived)} onChange={(e) => { update({ showArchived: e.target.checked }); loadClients(e.target.checked); }} />
              {L.showArchived}
            </label>
            <div className="contacts-filters">
              {canPipeline && !d && <button type="button" className="primary-action" onClick={() => openDraft()}><UserPlus size={15} /> {L.newClient}</button>}
              <button type="button" className="contacts-refresh" onClick={() => loadClients()} disabled={hub.loading}><RefreshCw size={14} /> {L.refresh}</button>
            </div>
          </div>

          {hub.notice && <div className="crm2-notice" role="status">{hub.notice}</div>}
          {hub.error && <div className="crm2-error" role="alert">{hub.error}</div>}

          {d && !d.forLead && clientDraftPanel}

          {(hub.loading || waitingForCompany) && <div className="contacts-empty">{L.loading}</div>}
          {!hub.loading && !waitingForCompany && !(hub.clients || []).length && <div className="contacts-empty">{L.noClients}</div>}
          {!hub.loading && (hub.clients || []).length > 0 && (
            <div className="lost-table crm2-table">
              <div className="lost-table-head">
                <span>{L.nameColumn}</span><span>{L.statusColumn}</span><span>{L.handlerColumn}</span>
                <span>{L.runningColumn}</span><span>{L.recurringColumn}</span><span>{L.servicesColumn}</span><span>{L.odooColumn}</span><span />
              </div>
              {(hub.clients || []).map((c) => {
                const e = hub.editing && hub.editing.id === c.id ? hub.editing : null;
                // Rounds 2-3 (DS:487-495): what the client has running now (unsigned or active engagements), its
                // recurring value as totals the server computed, and how many services. The first three children
                // stay name, status and handler (docs/crm-r1a-rendered.mjs reads them by position).
                const summary = c.engagementSummary || {};
                const running = summary.running || [];
                const recurring = summary.recurring;
                const noRecurring = !recurring || (Number(recurring.egp || 0) === 0 && Number(recurring.aed || 0) === 0);
                return (
                  <div className="lost-table-row" key={c.id}>
                    <span className="lost-client">
                      {e ? <input className="crm-form-input" value={e.name} maxLength={160} onChange={(ev) => update({ editing: { ...e, name: ev.target.value } })} /> : c.name}
                      {!e && c.dubai && <span className="crm2-tag"><MapPin size={11} /> {L.dubaiTag}</span>}
                      {!e && c.archived && <span className="crm2-tag">{L.archived}</span>}
                      {!e && c.excludeFromFigures && <span className="crm2-tag">{L.leftOutOfFiguresTag}</span>}
                      {e && <label className="crm2-inline-check"><input type="checkbox" checked={e.dubai} onChange={(ev) => update({ editing: { ...e, dubai: ev.target.checked } })} /> {L.dubaiTag}</label>}
                    </span>
                    <span>{c.statusLabel}</span>
                    <span>{e ? (
                      <select className="crm-form-input" value={e.handlerId} onChange={(ev) => update({ editing: { ...e, handlerId: ev.target.value } })}>{handlerOptions}</select>
                    ) : (c.clientHandlerName || "")}</span>
                    <span className="crm2-running">
                      {running.length ? running.map((r) => <span key={r.engagementId}>{r.serviceName || L.serviceMissing}</span>)
                        : <em className="crm2-muted">{L.nothingActive}</em>}
                    </span>
                    <span>{noRecurring ? <em className="crm2-muted">{L.noValue}</em> : <TotalsFigure totals={recurring} />}</span>
                    <span>{summary.services ? summary.services : <em className="crm2-muted">{L.noValue}</em>}</span>
                    <span>{c.odooPartnerId ? L.linkedOdoo : L.notLinked}</span>
                    <span className="lost-actions">
                      {e ? (
                        <>
                          <button type="button" className="link-btn" onClick={saveEdit} disabled={e.busy}>{L.save}</button>
                          <button type="button" className="link-btn" onClick={() => update({ editing: null })} disabled={e.busy}>{L.cancel}</button>
                          {e.error && <span className="crm2-error" role="alert">{e.error}</span>}
                        </>
                      ) : canPipeline && (
                        <>
                          <button type="button" className="link-btn" onClick={() => update({ editing: { id: c.id, name: c.name, dubai: c.dubai, handlerId: String(c.clientHandlerAccountId), version: c.version, busy: false, error: "" } })}><Pencil size={13} /> {L.edit}</button>
                          <button type="button" className="link-btn" onClick={() => toggleArchive(c)}>{c.archived ? <><ArchiveRestore size={13} /> {L.unarchive}</> : <><Archive size={13} /> {L.archive}</>}</button>
                          {isAdmin && <button type="button" className="link-btn" onClick={() => toggleFigures(c)}>{c.excludeFromFigures ? <><Eye size={13} /> {L.countInFigures}</> : <><EyeOff size={13} /> {L.leaveOutOfFigures}</>}</button>}
                        </>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
});

export default CrmHubView;
