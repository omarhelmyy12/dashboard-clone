import React from "react";
import { RefreshCw, MapPin } from "lucide-react";
import {
  CRM_LABELS as L, CRM_FAMILIES, CRM_BASES, CRM_RENEWAL_STAGES, CRM_LAPSE_REASONS, crmListLabel,
} from "../../../shared/crm-vocabulary.mjs";
import { TotalsFigure, money, wholeUnits } from "./CrmPipeline.jsx";
import { crmMarkStale } from "./CrmEngagements.jsx";
import { useCrmSliceFresh } from "./CrmHandover.jsx";
import { StatTile } from "./CrmToday.jsx";

// New CRM, round 5: the Renewals tab (plan §2.7, "Renewals"). Built on G4 (GET /integrations/crm/engagements),
// whose rows carry the renewal keys the server computes: renewal.stage, the suggested fee, the floor in force,
// the next term's dates (renewal.nextTerm), feeHistory, daysToEnd, noticeOpens and watching. The page never works a
// business date out itself.
//
// Every active recurring term is on this tab: Overdue, In the notice window, and the Watching table. Review fee,
// Mark proposed and Mark renewed are offered on the overdue and notice-window rows (routes 14-16); Lapsed on every
// row, Watching included (route 17), so any active recurring term can be ended from here, early too (Q23).
//
// Only CRM engagements are listed (crm-records.json). The retainers set up before the CRM are delivery rows with no
// CRM engagement, so they are not here (Q7): the note at the top says so.
//
// Same rules as the other tabs: the answer and the open dialog live in the App-owned `crmHub` atom (`renew`, and
// `renew.dialog`); it reloads on every mount while it keeps showing the answer it has; every string comes from the
// vocabulary; every error shown is the server's `error`.

const RENEW_PATH = "/integrations/crm/engagements";
// Every active recurring term stays here, an archived client's too (live work that can still be renewed or ended);
// only the Engagements tab leaves an archived client's rows out by default (operator, 28 Sep).
const RENEW_LIST_PATH = `${RENEW_PATH}?includeArchived=1`;
// A countdown is "near" at 21 days or less (DS:355-356).
const NEAR_DAYS = 21;
const familyLabel = (key) => crmListLabel(CRM_FAMILIES, key);
const basisLabel = (key) => crmListLabel(CRM_BASES, key);
const stageLabel = (key) => crmListLabel(CRM_RENEWAL_STAGES, key);
const serviceText = (e) => (e.serviceMissing ? L.serviceMissing : e.serviceName || "");
const recurringActive = (e) => Boolean(e) && e.type === "recurring" && e.state === "active";
const byDaysToEnd = (a, b) => (Number(a.daysToEnd) || 0) - (Number(b.daysToEnd) || 0) || a.id - b.id;
// A change in percent with its sign, one decimal ("+12.5%").
const signedPercent = (p) => `${p >= 0 ? "+" : ""}${p.toFixed(1)}%`;
// The server's floor rule, in integers: proposed × 100 < last × (100 + floor).
const belowFloor = (proposed, last, floor) => proposed * 100 < last * (100 + floor);

// "12d left", "3d overdue": from the server's daysToEnd (negative once the term has ended).
export function Countdown({ days }) {
  if (typeof days !== "number" || !Number.isFinite(days)) return null;
  const tone = days < 0 ? "over" : days <= NEAR_DAYS ? "near" : "calm";
  return <span className={`crm2-countdown ${tone}`}>{days < 0 ? L.daysOverdue(-days) : L.daysLeft(days)}</span>;
}

// Due, Reviewed, Proposed, Renewed: lit up to the stage the server computed.
function StageDots({ stage }) {
  const at = CRM_RENEWAL_STAGES.findIndex((s) => s.key === stage);
  return (
    <span className="crm2-stage-dots" data-stage={stage}>
      {CRM_RENEWAL_STAGES.map((s, i) => <i key={s.key} className={i <= at ? "on" : ""} />)}
      <span>{stageLabel(stage)}</span>
    </span>
  );
}

// The fee chain (DS:361-368): each term's fee, oldest first, then the proposed fee; between two, the change in
// percent, red below the floor. Bar heights are presentation only.
function FeeChain({ history, proposed, currency, floor }) {
  const terms = history.map((h) => ({ key: `t${h.termId}`, amount: Number(h.amount) || 0, label: String(h.termStart || "").slice(0, 7), next: false }));
  if (proposed !== null) terms.push({ key: "next", amount: proposed, label: L.proposedShort, next: true });
  if (!terms.length) return null;
  const max = Math.max(...terms.map((t) => t.amount), 1);
  return (
    <div className="crm2-chain">
      {terms.map((t, i) => {
        const prev = i > 0 ? terms[i - 1].amount : 0;
        return (
          <React.Fragment key={t.key}>
            {i > 0 && prev > 0 && (
              <span className={`crm2-chain-link ${belowFloor(t.amount, prev, floor) ? "low" : "good"}`}>{signedPercent(((t.amount - prev) * 100) / prev)}</span>
            )}
            <span className="crm2-chain-term">
              <span className="crm2-chain-v">{money(t.amount, currency)}</span>
              <span className={`crm2-chain-bar${t.next ? " next" : ""}`} style={{ height: `${18 + (t.amount / max) * 54}px` }} />
              <span className="crm2-chain-y">{t.label}</span>
            </span>
          </React.Fragment>
        );
      })}
    </div>
  );
}

function GroupHead({ title, count, over = false }) {
  return (
    <div className="crm2-renew-hd">
      <h4 className={over ? "over" : ""}>{title}</h4>
      <span className="crm2-renew-count">{count}</span>
      <span className="crm2-renew-rule" />
    </div>
  );
}

export default function CrmRenewals(props) {
  const { update, call } = props;
  const { state, load, data, ready } = useCrmSliceFresh("renew", RENEW_LIST_PATH, L.loadRenewalsFailed, props);
  const setSlice = (patch) => update((prev) => {
    const cur = prev.renew || {};
    return { renew: { ...cur, ...(typeof patch === "function" ? patch(cur) : patch) } };
  });
  const rows = (data && data.engagements) || [];
  const summary = (data && data.renewalSummary) || {};
  const active = rows.filter(recurringActive);
  const overdue = active.filter((e) => e.overdue).sort(byDaysToEnd);
  const noticeWindow = active.filter((e) => !e.overdue && e.renewalDue).sort(byDaysToEnd);
  const watching = active.filter((e) => !e.overdue && !e.renewalDue && e.watching !== false).sort(byDaysToEnd);
  const countOf = (group, fallback) => (group && Number.isFinite(Number(group.count)) ? Number(group.count) : fallback);
  const overdueCount = countOf(summary.overdue, overdue.length);

  const dialog = state.dialog || null;
  const setDialog = (patch) => setSlice((cur) => ({ dialog: cur.dialog && { ...cur.dialog, ...patch } }));
  const target = dialog ? rows.find((e) => e.id === dialog.id) || null : null;

  // A write's answer replaces its rows at once (a renewal also adds the next term). A load already in flight asked
  // before the write, so it is dropped (a new token) and cannot put the old state back; the load after the write
  // brings the stats and the groups from the server.
  const applyRows = (list) => setSlice((cur) => {
    if (!cur.data) return {};
    const answered = list.filter((e) => e && typeof e.id === "number");
    const byId = new Map(answered.map((e) => [e.id, e]));
    const engagements = (cur.data.engagements || []).map((e) => (byId.has(e.id) ? { ...e, ...byId.get(e.id) } : e));
    for (const e of answered) if (!engagements.some((x) => x.id === e.id)) engagements.push(e);
    return { token: `${cur.token || ""}|write`, loading: false, data: { ...cur.data, engagements } };
  });
  // What a renewal or a lapse changes elsewhere: the Engagements list, the client's status, the handover queue (a
  // renewal may queue a handover), Today's counts and the Reports.
  const afterWrite = () => {
    load();
    crmMarkStale(update, ["eng", "clients", "handover", "today", "reports"]);
  };

  // ── writes ──────────────────────────────────────────────────────────────────────────────────────
  const openDialog = (e, kind, extra = {}) => setSlice({ notice: "", error: "", dialog: { kind, id: e.id, busy: false, error: "", ...extra } });
  const openReview = (e) => openDialog(e, "review", {
    amount: e.renewal && e.renewal.suggestedAmount != null ? String(e.renewal.suggestedAmount) : String(e.amount ?? ""), note: "" });
  const openRenew = (e) => openDialog(e, "renew");
  const openLapse = (e) => openDialog(e, "lapse", { reasonKey: "", note: "" });

  // Route 15 needs no input, so it is one click, guarded by `acting`; a second click answers 200 `already`.
  const propose = async (e) => {
    if (state.acting) return;
    setSlice({ acting: e.id, notice: "", error: "" });
    const r = await call("POST", `${RENEW_PATH}/${e.id}/renewal/propose`, { version: e.version });
    if (r.status === 200) {
      if (r.json.engagement) applyRows([r.json.engagement]);
      const amount = e.renewal && e.renewal.review ? e.renewal.review.proposedAmount : e.amount;
      setSlice({ acting: null, notice: L.proposedNotice(e.clientName || "", money(amount, e.currency)), error: "" });
      afterWrite();
      return;
    }
    setSlice({ acting: null, error: r.json.error || L.loadRenewalsFailed, notice: "" });
    // A newer version (someone else acted): reload so the row shows it.
    if (r.status === 409) load();
  };

  const submit = async () => {
    const d = dialog; const e = target;
    if (!d || !e || d.busy) return;
    setDialog({ busy: true, error: "" });
    let r;
    let notice = "";
    if (d.kind === "review") {
      const proposedAmount = wholeUnits(d.amount);
      const body = { version: e.version, proposedAmount };
      if (String(d.note || "").trim()) body.note = d.note;
      r = await call("POST", `${RENEW_PATH}/${e.id}/renewal/review`, body);
      notice = L.reviewedNotice(e.clientName || "", money(proposedAmount, e.currency));
    } else if (d.kind === "renew") {
      r = await call("POST", `${RENEW_PATH}/${e.id}/renewal/renew`, { version: e.version });
      const next = r.json.engagement || null;
      if (next) notice = L.renewedNotice(e.clientName || "", money(next.amount, next.currency || e.currency), next.termEnd || "");
    } else {
      const body = { version: e.version, reasonKey: d.reasonKey };
      if (String(d.note || "").trim()) body.note = d.note;
      r = await call("POST", `${RENEW_PATH}/${e.id}/lapse`, body);
      notice = L.lapsedNotice(e.clientName || "");
    }
    if (r.status === 200 || r.status === 201) {
      applyRows([r.json.engagement, r.json.previous]);
      setSlice({ dialog: null, notice, error: "" });
      afterWrite();
      return;
    }
    setDialog({ busy: false, error: r.json.error || L.loadRenewalsFailed });
    if (r.status === 409) load();
  };

  // ── the dialog, under the row it acts on ──────────────────────────────────────────────────────
  const reviewBody = (e, d) => {
    const floor = Number(e.renewal && e.renewal.floorPercent) || 0;
    const last = Number(e.amount) || 0;
    const typed = wholeUnits(d.amount);
    const valid = typeof typed === "number" && typed > 0 && last > 0;
    const below = valid && belowFloor(typed, last, floor);
    const history = Array.isArray(e.feeHistory) && e.feeHistory.length ? e.feeHistory
      : [{ termId: e.id, termStart: e.termStart, amount: e.amount }];
    return (
      <>
        <p className="crm2-hint">{L.reviewLede(serviceText(e), e.termEnd || "")}</p>
        <p className="crm2-chain-title">{L.feeHistory}</p>
        <FeeChain history={history} proposed={valid ? typed : null} currency={e.currency} floor={floor} />
        <label className="modal-label">{L.proposedFee}
          <input className="crm-form-input crm2-renew-amount" inputMode="numeric" value={d.amount} onChange={(ev) => setDialog({ amount: ev.target.value, error: "" })} autoFocus />
        </label>
        {valid && (
          <p className={`crm2-hint crm2-floor-hint${below ? " crm2-warn" : ""}`}>{L.floorHint(((typed - last) * 100) / last, money(last, e.currency), floor, below)}</p>
        )}
        <label className="modal-label">{below ? L.reviewNoteRequired : L.reviewNote}
          <input className="crm-form-input" maxLength={512} value={d.note} onChange={(ev) => setDialog({ note: ev.target.value })} />
        </label>
      </>
    );
  };
  const renewBody = (e) => {
    const next = e.renewal && e.renewal.nextTerm ? e.renewal.nextTerm : null;
    const amount = e.renewal && e.renewal.review ? e.renewal.review.proposedAmount : null;
    return next && amount !== null ? <p className="crm2-hint crm2-renew-lede">{L.renewLede(money(amount, e.currency), next.termStart || "", next.termEnd || "")}</p> : null;
  };
  const lapseBody = (e, d) => (
    <>
      <p className="crm2-hint">{L.lapseLede}</p>
      <label className="modal-label">{L.lapseReason}
        <select className="crm-form-input crm2-lapse-reason" value={d.reasonKey} onChange={(ev) => setDialog({ reasonKey: ev.target.value, error: "" })}>
          <option value="" />
          {CRM_LAPSE_REASONS.map((reason) => <option key={reason.key} value={reason.key}>{reason.label}</option>)}
        </select>
      </label>
      <label className="modal-label">{L.lapseNote}
        <input className="crm-form-input" maxLength={512} value={d.note} onChange={(ev) => setDialog({ note: ev.target.value })} />
      </label>
    </>
  );
  const dialogPanel = (e) => {
    const d = dialog;
    const client = e.clientName || "";
    const title = d.kind === "review" ? L.reviewTitle(client) : d.kind === "renew" ? L.renewTitle(client) : L.lapseTitle(client);
    const confirmText = d.kind === "review" ? L.saveReview : d.kind === "renew" ? L.confirmRenew : L.confirmLapse;
    return (
      <div className="crm2-panel crm2-dialog crm2-renew-dialog" role="dialog" aria-label={title} data-dialog={d.kind}>
        <p className="crm2-dialog-title"><strong>{title}</strong></p>
        {d.kind === "review" && reviewBody(e, d)}
        {d.kind === "renew" && renewBody(e)}
        {d.kind === "lapse" && lapseBody(e, d)}
        {d.error && <div className="crm2-error" role="alert">{d.error}</div>}
        <div className="crm2-actions">
          <button type="button" className="contacts-refresh" onClick={() => setSlice({ dialog: null })} disabled={d.busy}>{L.cancel}</button>
          <button type="button" className="primary-action" onClick={submit} disabled={d.busy}>{confirmText}</button>
        </div>
      </div>
    );
  };

  const dubaiTag = (e) => e.clientDubai && <span className="crm2-tag"><MapPin size={11} /> {L.dubaiTag}</span>;
  // An overdue or notice-window row (DS:429-439): who and what, the fee and its basis, the countdown and the stage,
  // the actions for the stage the server computed.
  const renewRow = (e) => {
    const stage = (e.renewal && e.renewal.stage) || "due";
    return (
      <React.Fragment key={e.id}>
        <div className={`crm2-renew-row${e.overdue ? " over" : ""}`} data-engagement={e.id} data-stage={stage}>
          <div className="crm2-renew-main">
            <div className="crm2-renew-client">{e.clientName}{dubaiTag(e)}</div>
            <div className="crm2-sub">{[serviceText(e), e.family ? familyLabel(e.family) : "", e.termEnd ? L.termEnds(e.termEnd) : ""].filter(Boolean).join(" · ")}</div>
          </div>
          <div className="crm2-renew-fee">{money(e.amount, e.currency)}<span className="crm2-sub">{basisLabel(e.basis)}</span></div>
          <div className="crm2-renew-when"><Countdown days={e.daysToEnd} /><StageDots stage={stage} /></div>
          <div className="crm2-renew-acts">
            {(stage === "due" || stage === "reviewed") && <button type="button" className="link-btn" onClick={() => openReview(e)}>{L.reviewFee}</button>}
            {stage === "reviewed" && <button type="button" className="link-btn" disabled={Boolean(state.acting)} onClick={() => propose(e)}>{L.markProposed}</button>}
            {stage === "proposed" && <button type="button" className="link-btn" onClick={() => openRenew(e)}>{L.markRenewed}</button>}
            <button type="button" className="link-btn danger" onClick={() => openLapse(e)}>{L.markLapsed}</button>
          </div>
        </div>
        {dialog && dialog.id === e.id && dialogPanel(e)}
      </React.Fragment>
    );
  };

  return (
    <>
      <div className="contacts-toolbar crm2-view-toolbar">
        <p className="crm2-hint crm2-renew-note">{L.renewalsNote}</p>
        <div className="contacts-filters">
          <button type="button" className="contacts-refresh" onClick={() => load()} disabled={state.loading}><RefreshCw size={14} /> {L.refresh}</button>
        </div>
      </div>
      {state.notice && <div className="crm2-notice" role="status">{state.notice}</div>}
      {state.error && <div className="crm2-error" role="alert">{state.error}</div>}
      {!ready && <div className="contacts-empty">{L.loading}</div>}
      {ready && data && (
        <>
          <div className="crm2-stats" data-panel="renewal-stats">
            <StatTile label={L.statOverdue} alarm={overdueCount > 0}>{overdueCount}</StatTile>
            <StatTile label={L.statNoticeWindow}>{countOf(summary.noticeWindow, noticeWindow.length)}</StatTile>
            <StatTile label={L.statWatching}>{countOf(summary.watching, watching.length)}</StatTile>
            <StatTile label={L.statValueAtRenewal}><TotalsFigure totals={summary.valueAtRenewal} /></StatTile>
          </div>
          {!overdue.length && !noticeWindow.length && <div className="contacts-empty">{L.noRenewals}</div>}
          {overdue.length > 0 && (
            <div className="crm2-renew-group" data-group="overdue">
              <GroupHead title={L.groupOverdue} count={overdue.length} over />
              {overdue.map(renewRow)}
            </div>
          )}
          {noticeWindow.length > 0 && (
            <div className="crm2-renew-group" data-group="notice">
              <GroupHead title={L.groupNoticeWindow} count={noticeWindow.length} />
              {noticeWindow.map(renewRow)}
            </div>
          )}
          <div className="crm2-renew-group" data-group="watching">
            <GroupHead title={L.groupWatching} count={watching.length} />
            {watching.length > 0 && (
              <div className="lost-table crm2-watch-table">
                <div className="lost-table-head">
                  <span>{L.engColClient}</span><span>{L.engColService}</span><span>{L.colEnds}</span><span>{L.colValue}</span><span>{L.colNoticeOpens}</span><span />
                </div>
                {watching.map((e) => (
                  <React.Fragment key={e.id}>
                    <div className="lost-table-row" data-engagement={e.id}>
                      <span className="lost-client">{e.clientName}{dubaiTag(e)}</span>
                      <span className="crm2-eng-cell">{serviceText(e)}{e.family && <span className="crm2-sub">{familyLabel(e.family)}</span>}</span>
                      <span className="crm2-eng-cell">{e.termEnd || ""}<Countdown days={e.daysToEnd} /></span>
                      <span className="crm2-eng-value">{money(e.annualValue, e.currency)} <em>{L.perYearShort}</em></span>
                      <span className="crm2-eng-cell">
                        {e.noticeOpens || ""}
                        {typeof e.noticeDays === "number" && <span className="crm2-sub">{L.noticeDaysNote(e.noticeDays)}</span>}
                      </span>
                      <span className="lost-actions">
                        <button type="button" className="link-btn danger" onClick={() => openLapse(e)}>{L.markLapsed}</button>
                      </span>
                    </div>
                    {dialog && dialog.id === e.id && dialogPanel(e)}
                  </React.Fragment>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}
