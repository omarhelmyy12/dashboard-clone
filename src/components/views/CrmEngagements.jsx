import React, { useEffect } from "react";
import { RefreshCw, Pencil, MapPin } from "lucide-react";
import {
  CRM_LABELS as L, CRM_FAMILIES, CRM_SALE_TYPES, CRM_BASES, CRM_CURRENCIES, CRM_SOURCES, CRM_ENGAGEMENT_STATE_LABELS,
  crmListLabel,
} from "../../../shared/crm-vocabulary.mjs";
import { TotalsFigure, money, wholeUnits, BASES_BY_TYPE } from "./CrmPipeline.jsx";

// New CRM, rounds 2-3: the Engagements tab (plan §4, "CrmEngagements.jsx"). One row per service per client per
// term: what was actually agreed. Signing here is the same W2 as on the Won card, through the same fields.
//
// Same rules as the other tabs: every piece of state a user can see lives in the App-owned `crmHub` atom (under
// `eng`); every string comes from the vocabulary; every error shown is the server's own `error`. Unlike the
// pipeline, the latest-request token lives IN THE ATOM too (`eng.token`), and an answer is applied by a
// functional update that checks it, so an answer from an unmounted view cannot land after a company switch.
//
// Imports from CrmPipeline.jsx and CrmPipeline.jsx imports from here: every use on both sides is inside a
// function (render or event time), never at module load, so the cycle is safe.

const familyLabel = (key) => crmListLabel(CRM_FAMILIES, key);
const typeLabel = (key) => crmListLabel(CRM_SALE_TYPES, key);
const basisLabel = (key) => crmListLabel(CRM_BASES, key);
const stateLabel = (key) => crmListLabel(CRM_ENGAGEMENT_STATE_LABELS, key);
const egp = CRM_CURRENCIES[0].key;
const aed = CRM_CURRENCIES[1].key;
// Mirrors CRM_LIVE_STATES in server/crm-core.mjs (the page imports only from shared/): W3 edits only these.
const LIVE_STATES = ["provisional", "active"];

// Marks tabs' data stale so each reloads the next time it is shown. "clients" is the root `loadedFor` (the
// Clients tab's); the others are slices (`pipe`, `eng`, `handover`, `workload`).
export function crmMarkStale(update, slices) {
  update((prev) => {
    const next = {};
    for (const slice of slices) {
      if (slice === "clients") next.loadedFor = null;
      else next[slice] = { ...(prev[slice] || {}), loadedFor: null };
    }
    return next;
  });
}

// "60" as typed → 60; anything else goes to the server as typed, so its FIELD_INVALID is what the user reads.
const typedNumber = (typed) => { const text = String(typed ?? "").trim(); return /^\d+$/.test(text) ? Number(text) : text; };

// The sign dialog's fields, shared by the Won card and the Engagements row (plan §3, "Sign dialog"). The
// deposit is recorded, never required (Q20); notice days apply to recurring work only.
export function SignDialogFields({ type, value, onChange }) {
  return (
    <>
      <label className="crm2-inline-check crm2-sign-deposit">
        <input type="checkbox" checked={Boolean(value.depositReceived)} onChange={(e) => onChange({ depositReceived: e.target.checked })} /> {L.depositReceived}
      </label>
      {type === "recurring" && (
        <label className="modal-label">{L.noticeDays}
          <input className="crm-form-input" inputMode="numeric" value={value.noticeDays} onChange={(e) => onChange({ noticeDays: e.target.value })} />
        </label>
      )}
    </>
  );
}
// The part of the W2 body those fields fill. Notice days left empty are not sent: the server keeps the
// engagement's own, or its default for new recurring work. A deposit the dialog does not know (null: the Won
// card of started work, which cannot see it) is not sent either until the box is ticked or cleared: the server
// keeps the engagement's own, so a deposit recorded through Edit is not turned back to false.
export function signBodyFrom(value, type) {
  const body = {};
  if (typeof value.depositReceived === "boolean") body.depositReceived = value.depositReceived;
  const days = String(value.noticeDays ?? "").trim();
  if (type === "recurring" && days) body.noticeDays = typedNumber(days);
  return body;
}

// A timestamp as the browser's calendar date (the firm works in Cairo and Dubai).
export function crmDay(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? String(iso).slice(0, 10) : date.toLocaleDateString("en-CA");
}
// "ends 2027-08-31" for a recurring term, "to 2026-11-30" for a one-off (DS:473).
export function engagementTermText(e) {
  if (!e || !e.termEnd) return "";
  return e.type === "recurring" ? L.termEnds(e.termEnd) : L.termTo(e.termEnd);
}
// The state chip (DS:475-478): unsigned with its age, then an expired or due term, else the state's own label.
function stateChip(e) {
  if (e.state === "provisional") return { key: "provisional", text: L.stateUnsigned(e.daysUnsigned ?? 0) };
  if (e.overdue) return { key: "overdue", text: L.stateTermExpired };
  if (e.renewalDue) return { key: "due", text: L.renewalDueTag };
  return { key: e.state, text: stateLabel(e.state) };
}

// The list's query: cancelled engagements, and an archived client's (operator, 28 Sep), only when their box is
// ticked. The route stays written out where it is sent (tools/crm-labels-export.mjs finds requests by it). Exported
// for docs/crm-clean-start-matrix.mjs (H4).
export function engagementsListQuery({ showCancelled = false, showArchived = false } = {}) {
  const query = [showCancelled && "includeCancelled=1", showArchived && "includeArchived=1"].filter(Boolean);
  return query.length ? `?${query.join("&")}` : "";
}

export default function CrmEngagements({ hub, update, withCompany, companyKey, waitingForCompany, call, canFull, canSign }) {
  const eng = hub.eng || {};
  const setEng = (patch) => update((prev) => ({ eng: { ...(prev.eng || {}), ...(typeof patch === "function" ? patch(prev.eng || {}) : patch) } }));

  // A box just ticked passes its new value (`eng` still holds the old one until the next render).
  const load = async (show = {}) => {
    if (waitingForCompany) return;
    const showCancelled = show.showCancelled ?? eng.showCancelled;
    const showArchived = show.showArchived ?? eng.showArchived;
    const token = `${companyKey}|${showCancelled ? 1 : 0}|${showArchived ? 1 : 0}|${Date.now()}|${Math.random()}`;
    setEng({ token, loading: true, error: "" });
    const r = await call("GET", withCompany(`/integrations/crm/engagements${engagementsListQuery({ showCancelled, showArchived })}`));
    update((prev) => {
      const cur = prev.eng || {};
      if (cur.token !== token) return {};
      if (r.status !== 200) {
        // A failed refresh keeps this company's rows; it never shows another company's.
        const keep = cur.loadedFor === companyKey;
        return { eng: { ...cur, loading: false, error: r.json.error || L.loadEngagementsFailed, loadedFor: companyKey,
          rows: keep ? cur.rows : [], unsignedExposure: keep ? cur.unsignedExposure : null } };
      }
      return { eng: { ...cur, loading: false, error: "", loadedFor: companyKey, rows: r.json.engagements || [],
        unsignedExposure: r.json.unsignedExposure || null, exchangeRate: r.json.exchangeRate || null } };
    });
  };
  // Reloads on a company switch, and when another tab marked this one stale (crmMarkStale).
  useEffect(() => {
    if (!waitingForCompany && eng.loadedFor !== companyKey) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyKey, waitingForCompany, eng.loadedFor]);

  const ready = eng.loadedFor === companyKey;
  const rows = ready ? (eng.rows || []) : [];
  const exposure = ready ? eng.unsignedExposure : null;
  const dialog = eng.dialog;
  const setDialog = (patch) => setEng((p) => ({ dialog: p.dialog && { ...p.dialog, ...patch } }));
  const target = dialog ? rows.find((e) => e.id === dialog.id) : null;
  // A write's answer replaces its row at once; the reload that follows brings the exposure and the derived
  // flags (follow-up due, days unsigned) from the server.
  const applyRow = (next) => setEng((p) => ({ rows: (p.rows || []).map((e) => (e.id === next.id ? { ...e, ...next } : e)) }));

  // ── writes ──────────────────────────────────────────────────────────────────────────────────────
  const openDialog = (e, kind, extra = {}) => setEng({ notice: "", dialog: { kind, id: e.id, busy: false, error: "", ...extra } });
  const openSign = (e) => openDialog(e, "sign", { depositReceived: e.depositReceived === true, noticeDays: e.noticeDays == null ? "" : String(e.noticeDays) });
  const openEdit = (e) => openDialog(e, "edit", { noticeDays: e.noticeDays == null ? "" : String(e.noticeDays), depositReceived: e.depositReceived === true,
    start: e.term?.start || "", months: e.term?.months == null ? "" : String(e.term.months), end: e.term?.end || "",
    basis: e.basis, amount: String(e.amount ?? ""), currency: e.currency });
  // W5 "create": the user chooses the service and the fee (P0:272 rejects the design's fixed retainer fee).
  const openFollowUp = async (e) => {
    const source = (CRM_SOURCES.find((s) => s.key === "existing_client") || CRM_SOURCES[0]).key;
    const type = CRM_SALE_TYPES[0].key;
    openDialog(e, "followUp", { mode: "create", templateId: "", type, basis: BASES_BY_TYPE[type][0], amount: "",
      currency: e.clientDubai ? aed : egp, source, note: "", services: null, servicesError: "" });
    const r = await call("GET", "/integrations/crm/services");
    const services = r.status === 200 ? (r.json.services || []).filter((s) => s.ready) : [];
    setEng((p) => (p.dialog && p.dialog.kind === "followUp" && p.dialog.id === e.id
      ? { dialog: { ...p.dialog, services, servicesError: r.status === 200 ? "" : (r.json.error || "") } } : {}));
  };
  const pickService = (templateId) => {
    const svc = (dialog.services || []).find((s) => s.id === templateId);
    const type = (svc && svc.suggestedType) || dialog.type;
    setDialog({ templateId, type, basis: BASES_BY_TYPE[type] ? BASES_BY_TYPE[type][0] : dialog.basis });
  };

  // W3 sends only what changed. The type never changes; the fee only while unsigned; the term only while the
  // handover allows it (round 4b: the server's termEditable, from crmHandoverTermEditable: queued, refused or
  // failed with no delivery row or project on record); notice (recurring) and deposit until the engagement
  // closes. The server re-checks each.
  const editBody = (d, e) => {
    const body = { version: e.version };
    if (e.type === "recurring" && d.noticeDays.trim() && d.noticeDays.trim() !== (e.noticeDays == null ? "" : String(e.noticeDays))) body.noticeDays = typedNumber(d.noticeDays);
    if (d.depositReceived !== (e.depositReceived === true)) body.depositReceived = d.depositReceived;
    if (e.handover?.termEditable === true) {
      if (e.type === "one_time" && d.end !== (e.term?.end || "")) body.term = { end: d.end };
      if (e.type === "recurring" && (d.start !== (e.term?.start || "") || typedNumber(d.months) !== e.term?.months)) body.term = { start: d.start, months: typedNumber(d.months) };
    }
    if (e.state === "provisional") {
      if (d.basis !== e.basis) body.basis = d.basis;
      if (wholeUnits(d.amount) !== e.amount) body.amount = wholeUnits(d.amount);
      if (d.currency !== e.currency) body.currency = d.currency;
    }
    return body;
  };

  const submit = async () => {
    const d = dialog; const e = target;
    if (!d || !e || d.busy) return;
    setDialog({ busy: true, error: "" });
    let r; let notice = L.engagementSaved; let stale = ["handover", "clients"];
    if (d.kind === "sign") {
      // W2 is addressed by the opportunity, with both versions: a fee edit since this page loaded is caught.
      r = await call("POST", `/integrations/crm/opportunities/${e.opportunityId}/sign`, { version: e.opportunityVersion, engagementVersion: e.version, ...signBodyFrom(d, e.type) });
      notice = L.signedNotice; stale = ["pipe", "handover", "clients"];
    } else if (d.kind === "complete") {
      r = await call("POST", `/integrations/crm/engagements/${e.id}/complete`, { version: e.version });
      notice = L.completedNotice;
    } else if (d.kind === "followUp") {
      const body = d.mode === "dismiss" ? { version: e.version, action: "dismiss", note: d.note }
        : { version: e.version, action: "create", templateId: d.templateId, type: d.type, basis: d.basis, amount: wholeUnits(d.amount), currency: d.currency, source: d.source };
      r = await call("POST", `/integrations/crm/engagements/${e.id}/follow-up`, body);
      notice = d.mode === "dismiss" ? L.engagementSaved : L.leadCreated(1); stale = ["pipe", "handover", "clients"];
    } else {
      r = await call("PATCH", `/integrations/crm/engagements/${e.id}`, editBody(d, e));
    }
    if (r.status === 200 || r.status === 201) {
      if (r.json.engagement && r.json.engagement.id === e.id) applyRow(r.json.engagement);
      setEng({ dialog: null, notice, error: "" });
      crmMarkStale(update, stale);
      load();
    } else setDialog({ busy: false, error: r.json.error || L.loadEngagementsFailed });
  };

  // ── render ──────────────────────────────────────────────────────────────────────────────────────
  const dialogTitle = !dialog ? "" : dialog.kind === "sign" ? L.signTitle : dialog.kind === "complete" ? L.markComplete : dialog.kind === "followUp" ? L.followUp : L.edit;
  const confirmText = !dialog ? "" : dialog.kind === "sign" ? L.confirmSign : dialog.kind === "complete" ? L.markComplete
    : dialog.kind === "followUp" ? (dialog.mode === "dismiss" ? L.followUpDismiss : L.followUpCreate) : L.save;
  const followUpBlocked = dialog && dialog.kind === "followUp" && dialog.mode === "create" && !dialog.templateId;

  return (
    <>
      <div className="contacts-toolbar">
        <div className="crm2-eng-stat">
          <span>{L.unsignedExposure}</span>
          {exposure && <TotalsFigure totals={exposure.totals} />}
          {exposure && <span className="crm2-eng-count">{L.unsignedExposureCount(exposure.count)}</span>}
        </div>
        <div className="contacts-filters">
          <label className="crm2-inline-check">
            <input type="checkbox" checked={Boolean(eng.showCancelled)} onChange={(e) => { setEng({ showCancelled: e.target.checked }); load({ showCancelled: e.target.checked }); }} /> {L.showCancelled}
          </label>
          <label className="crm2-inline-check">
            <input type="checkbox" checked={Boolean(eng.showArchived)} onChange={(e) => { setEng({ showArchived: e.target.checked }); load({ showArchived: e.target.checked }); }} /> {L.showArchived}
          </label>
          <button type="button" className="contacts-refresh" onClick={() => load()} disabled={eng.loading}><RefreshCw size={14} /> {L.refresh}</button>
        </div>
      </div>
      <div className="crm2-eng-notes">
        <p className="crm2-hint">{L.engNoteAgreed}</p>
        <p className="crm2-hint">{L.engNoteType}</p>
      </div>

      {eng.notice && <div className="crm2-notice" role="status">{eng.notice}</div>}
      {eng.error && <div className="crm2-error" role="alert">{eng.error}</div>}

      {dialog && target && (
        <div className="crm2-panel crm2-dialog" role="dialog" aria-label={dialogTitle}>
          <p className="crm2-dialog-title"><strong>{target.clientName}</strong> · {target.serviceMissing ? L.serviceMissing : target.serviceName}</p>
          {dialog.kind === "sign" && (
            <>
              <p className="crm2-hint">{L.signTitle}</p>
              <SignDialogFields type={target.type} value={dialog} onChange={setDialog} />
            </>
          )}
          {dialog.kind === "edit" && (
            <>
              <label className="crm2-inline-check crm2-sign-deposit">
                <input type="checkbox" checked={Boolean(dialog.depositReceived)} onChange={(ev) => setDialog({ depositReceived: ev.target.checked })} /> {L.depositReceived}
              </label>
              {target.type === "recurring" && (
                <label className="modal-label">{L.noticeDays}
                  <input className="crm-form-input" inputMode="numeric" value={dialog.noticeDays} onChange={(ev) => setDialog({ noticeDays: ev.target.value })} />
                </label>
              )}
              {target.handover?.termEditable === true && (target.type === "one_time" ? (
                <label className="modal-label">{L.termEnd}<input className="crm-form-input" type="date" value={dialog.end} onChange={(ev) => setDialog({ end: ev.target.value })} /></label>
              ) : (
                <div className="crm2-row2">
                  <label className="modal-label">{L.termStart}<input className="crm-form-input" type="month" value={dialog.start} onChange={(ev) => setDialog({ start: ev.target.value })} /></label>
                  <label className="modal-label">{L.termMonths}<input className="crm-form-input" inputMode="numeric" value={dialog.months} onChange={(ev) => setDialog({ months: ev.target.value })} /></label>
                </div>
              ))}
              {target.state === "provisional" && (
                <div className="crm2-sale-row crm2-eng-fee">
                  <select className="crm-form-input" aria-label={L.saleBasis} value={dialog.basis} onChange={(ev) => setDialog({ basis: ev.target.value })}>
                    {(BASES_BY_TYPE[target.type] || []).map((b) => <option key={b} value={b}>{basisLabel(b)}</option>)}
                  </select>
                  <input className="crm-form-input" inputMode="numeric" aria-label={L.saleAmount} value={dialog.amount} onChange={(ev) => setDialog({ amount: ev.target.value })} />
                  <select className="crm-form-input" aria-label={L.saleCurrency} value={dialog.currency} onChange={(ev) => setDialog({ currency: ev.target.value })}>
                    {CRM_CURRENCIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                  </select>
                </div>
              )}
            </>
          )}
          {dialog.kind === "followUp" && (
            <>
              <div className="crm2-pills" role="group">
                <button type="button" className={`crm2-pill${dialog.mode === "create" ? " on" : ""}`} aria-pressed={dialog.mode === "create"} onClick={() => setDialog({ mode: "create", error: "" })}>{L.followUpCreate}</button>
                <button type="button" className={`crm2-pill${dialog.mode === "dismiss" ? " on" : ""}`} aria-pressed={dialog.mode === "dismiss"} onClick={() => setDialog({ mode: "dismiss", error: "" })}>{L.followUpDismiss}</button>
              </div>
              {dialog.mode === "dismiss" ? (
                <label className="modal-label">{L.followUpNote}
                  <input className="crm-form-input" maxLength={512} value={dialog.note} onChange={(ev) => setDialog({ note: ev.target.value })} autoFocus />
                </label>
              ) : (
                <>
                  {dialog.services === null && <p className="crm2-hint">{L.loading}</p>}
                  {dialog.services && !dialog.services.length && <p className="crm2-hint">{dialog.servicesError || L.leadNoServices}</p>}
                  {dialog.services && dialog.services.length > 0 && (
                    <>
                      <label className="modal-label">{L.engColService}
                        <select className="crm-form-input" value={dialog.templateId} onChange={(ev) => pickService(ev.target.value)}>
                          <option value="" />
                          {dialog.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </select>
                      </label>
                      <div className="crm2-sale-row crm2-sale-edit">
                        <select className="crm-form-input" aria-label={L.saleType} value={dialog.type} onChange={(ev) => setDialog({ type: ev.target.value, basis: BASES_BY_TYPE[ev.target.value][0] })}>
                          {CRM_SALE_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                        </select>
                        <select className="crm-form-input" aria-label={L.saleBasis} value={dialog.basis} onChange={(ev) => setDialog({ basis: ev.target.value })}>
                          {BASES_BY_TYPE[dialog.type].map((b) => <option key={b} value={b}>{basisLabel(b)}</option>)}
                        </select>
                        <input className="crm-form-input" inputMode="numeric" aria-label={L.saleAmount} placeholder={L.saleAmount} value={dialog.amount} onChange={(ev) => setDialog({ amount: ev.target.value })} />
                        <select className="crm-form-input" aria-label={L.saleCurrency} value={dialog.currency} onChange={(ev) => setDialog({ currency: ev.target.value })}>
                          {CRM_CURRENCIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                        </select>
                        <select className="crm-form-input" aria-label={L.leadSource} value={dialog.source} onChange={(ev) => setDialog({ source: ev.target.value })}>
                          {CRM_SOURCES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                        </select>
                      </div>
                    </>
                  )}
                </>
              )}
            </>
          )}
          {dialog.error && <div className="crm2-error" role="alert">{dialog.error}</div>}
          <div className="crm2-actions">
            <button type="button" className="contacts-refresh" onClick={() => setEng({ dialog: null })} disabled={dialog.busy}>{L.cancel}</button>
            <button type="button" className="primary-action" onClick={submit} disabled={dialog.busy || followUpBlocked}>{confirmText}</button>
          </div>
        </div>
      )}

      {!ready && <div className="contacts-empty">{L.loading}</div>}
      {ready && !rows.length && !eng.error && <div className="contacts-empty">{L.noEngagements}</div>}
      {rows.length > 0 && (
        <div className="lost-table crm2-eng-table">
          <div className="lost-table-head">
            <span>{L.engColClient}</span><span>{L.engColService}</span><span>{L.engColType}</span><span>{L.engColTerm}</span>
            <span>{L.engColValue}</span><span>{L.engColState}</span><span />
          </div>
          {rows.map((e) => {
            const chip = stateChip(e);
            return (
              <div className="lost-table-row" key={e.id} data-engagement={e.id} data-state={e.state}>
                <span className="lost-client">{e.clientName}{e.clientDubai && <span className="crm2-tag"><MapPin size={11} /> {L.dubaiTag}</span>}{e.clientArchived && <span className="crm2-tag">{L.archived}</span>}</span>
                <span className="crm2-eng-cell">{e.serviceMissing ? L.serviceMissing : e.serviceName}{e.family && <span className="crm2-sub">{familyLabel(e.family)}</span>}</span>
                <span><span className={`crm2-tag crm2-tag-flush crm2-tag-${e.type}`}>{typeLabel(e.type)}</span></span>
                <span className="crm2-eng-cell crm2-eng-term">{engagementTermText(e)}{e.workStartedAt && <span className="crm2-sub">{L.workStartedOn(crmDay(e.workStartedAt))}</span>}</span>
                <span className="crm2-eng-value">
                  {e.type === "recurring" ? <>{money(e.annualValue, e.currency)} <em>{L.perYearShort}</em></> : money(e.amount, e.currency)}
                </span>
                <span className="crm2-eng-cell">
                  <span className={`crm2-tag crm2-tag-flush crm2-eng-state crm2-state-${chip.key}`}>{chip.text}</span>
                  {e.followUpDue && <span className="crm2-sub">{L.followUpDue}</span>}
                </span>
                <span className="lost-actions crm2-eng-acts">
                  {e.state === "provisional" && canFull && canSign && <button type="button" className="link-btn" onClick={() => openSign(e)}>{L.markSigned}</button>}
                  {e.state === "active" && e.type === "one_time" && <button type="button" className="link-btn" onClick={() => openDialog(e, "complete")}>{L.markComplete}</button>}
                  {e.followUpDue && <button type="button" className="link-btn" onClick={() => openFollowUp(e)}>{L.followUp}</button>}
                  {LIVE_STATES.includes(e.state) && <button type="button" className="link-btn" onClick={() => openEdit(e)}><Pencil size={13} /> {L.edit}</button>}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
