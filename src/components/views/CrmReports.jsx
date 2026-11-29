import React from "react";
import { RefreshCw } from "lucide-react";
import {
  CRM_LABELS as L, CRM_STAGES, CRM_LOST_REASONS, CRM_LAPSE_REASONS, CRM_REVENUE_SOURCES, CRM_REPORT_DEFINITIONS,
  CRM_CLIENT_STATUS, CRM_CURRENCIES, crmListLabel,
} from "../../../shared/crm-vocabulary.mjs";
import { TotalsFigure, money } from "./CrmPipeline.jsx";
import { useCrmSliceFresh } from "./CrmHandover.jsx";
import { StatTile } from "./CrmToday.jsx";

// New CRM, round 6: the Reports tab and its Dubai section (plan §2.7, "Reports"). Every figure is computed by the
// server (G6, GET /integrations/crm/reports) from the definitions in CRM_REPORT_DEFINITIONS, and each panel shows its
// definition under it. The page only draws: bar widths are presentation, never a figure.
//
// Opportunities lost and retainers lapsed are two separate panels, and no element anywhere shows their sum (operator
// decision). The Dubai section is a section of this page, not a tab: its figures are in AED, and any part billed in
// LE is shown beside them and never converted (no EGP-to-AED rule exists).
//
// Same rules as the other tabs: the answer lives in the App-owned `crmHub` atom (`reports`); it reloads on every
// mount while it keeps showing the answer it has; every string comes from the vocabulary; every error shown is the
// server's `error`.

const REPORTS_PATH = "/integrations/crm/reports";
const EGP = CRM_CURRENCIES[0].key;
const AED = CRM_CURRENCIES[1].key;
const DUBAI_GROUPS = [["current", "dubaiCurrent", "dubaiCurrentHint"], ["prospective", "dubaiProspective", "dubaiProspectiveHint"], ["former", "dubaiFormer", "dubaiFormerHint"]];
const statusLabel = (key) => (CRM_CLIENT_STATUS[key] ? L[CRM_CLIENT_STATUS[key]] : key || "");
const stageLabel = (key) => (key === "signed" ? L.funnelSigned : crmListLabel(CRM_STAGES, key));
const isNumber = (v) => typeof v === "number" && Number.isFinite(v);
// A basis-point ratio as a percent: one decimal, or none.
const percent = (bp, digits = 1) => (isNumber(bp) ? `${(bp / 100).toFixed(digits)}%` : L.noValue);
// A total's size, for a bar only: the converted total, else EGP when there is no AED; null (no bar) when AED cannot be
// converted. Presentation only (plan §2.7): never shown as a figure.
function barValue(t) {
  if (!t) return null;
  if (t.total !== null && t.total !== undefined) return Number(t.total);
  return Number(t.aed) ? null : Number(t.egp) || 0;
}
const positive = (v) => (typeof v === "string" ? /^[1-9]\d*$/.test(v) : Number(v) > 0);
// A Dubai client's LE part: a flag, an amount, or a totals object (its `egp`); shown as a tag only.
const billedInLe = (v) => (v && typeof v === "object" ? positive(v.egp) : typeof v === "number" ? v > 0 : v === true);

// The Dubai figure (plan §2.7): AED as the figure; any part billed in LE beside it, never converted.
function AedFigure({ totals }) {
  const t = totals || {};
  const egp = positive(t.egp);
  return (
    <span className="crm2-money crm2-aed">
      {money(t.aed ?? 0, AED)}
      {egp && <em className="crm2-money-note">+ {money(t.egp, EGP)} · {L.dubaiEgpNotConverted}</em>}
    </span>
  );
}

// One bar row (DS:535-537): the label, the bar, the figure and a small line under it.
function Bar({ label, value, max, figure, sub, tone = "" }) {
  const width = value !== null && max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : null;
  return (
    <div className={`crm2-rbar${tone ? ` ${tone}` : ""}`}>
      <span className="crm2-rbar-k">{label}</span>
      <span className="crm2-rbar-t">{width !== null && <i style={{ width: `${width}%` }} />}</span>
      <span className="crm2-rbar-v">{figure}{sub && <span>{sub}</span>}</span>
    </div>
  );
}
const maxOf = (values) => Math.max(0, ...values.filter((v) => v !== null && Number.isFinite(v)));

// A panel: its heading and hint, what it draws, then its written definition (and the rate note where money is
// converted).
function Panel({ name, title, hint, definition, rates = false, extra = null, children }) {
  return (
    <div className="crm2-report-panel" data-panel={name}>
      <div className="crm2-panel-hd">
        <h3>{title}</h3>
        {hint && <span className="crm2-panel-hint">{hint}</span>}
      </div>
      {children}
      {extra}
      <p className="crm2-report-def">{definition}</p>
      {rates && <p className="crm2-report-def">{L.ratesAtCurrent}</p>}
    </div>
  );
}

// Lost or lapsed, by reason: every reason the list names, zeros kept (the server sends them all).
function ReasonBars({ group, reasons, tone, countText }) {
  const byReason = new Map(((group && group.byReason) || []).map((r) => [r.reasonKey, r]));
  const rows = reasons.map((reason) => ({ reason, row: byReason.get(reason.key) || { count: 0, totals: null } }));
  const max = maxOf(rows.map(({ row }) => barValue(row.totals)));
  return rows.map(({ reason, row }) => (
    <Bar key={reason.key} label={reason.label} value={barValue(row.totals)} max={max} tone={tone}
      figure={<TotalsFigure totals={row.totals} />} sub={countText(Number(row.count) || 0)} />
  ));
}

export default function CrmReports(props) {
  const { state, load, data, ready } = useCrmSliceFresh("reports", REPORTS_PATH, L.loadReportsFailed, props);
  const win = (data && data.window) || {};

  return (
    <>
      <div className="contacts-toolbar crm2-view-toolbar">
        <p className="crm2-hint crm2-report-window">{data ? L.reportsWindow(win.from || "", win.to || "") : ""}</p>
        <div className="contacts-filters">
          <button type="button" className="contacts-refresh" onClick={() => load()} disabled={state.loading}><RefreshCw size={14} /> {L.refresh}</button>
        </div>
      </div>
      {state.error && <div className="crm2-error" role="alert">{state.error}</div>}
      {!ready && <div className="contacts-empty">{L.loading}</div>}
      {ready && data && <ReportPanels data={data} />}
    </>
  );
}

function ReportPanels({ data }) {
  const floor = Number(data.floorPercent) || 0;

  // ── where revenue came from ──
  const mix = data.revenueMix || {};
  const mixRows = CRM_REVENUE_SOURCES.map((source) => ({ source, group: mix[source.key] || { count: 0, totals: null } }));
  const mixValues = mixRows.map(({ group }) => barValue(group.totals));
  const mixMax = maxOf(mixValues);
  // Shares only when every total has a value (a total with AED and no rate has none), and something was signed.
  const mixSum = mixValues.every((v) => v !== null) ? mixValues.reduce((a, v) => a + v, 0) : 0;
  const unattributed = Number(mix.unattributed) || 0;

  // ── lost, lapsed ── (two panels; nothing adds them)
  const lost = data.lost || {};
  const lapsed = data.lapsed || {};

  // ── the funnel ──
  const stages = (data.funnel && data.funnel.stages) || [];
  const reachedMax = Math.max(1, ...stages.map((s) => Number(s.reached) || 0));

  // ── the four figures ──
  const renewals = data.renewals || {};
  const decidedLate = Number(renewals.decidedLate) || 0;
  const overdueNow = Number(renewals.overdueNow) || 0;
  const services = data.servicesPerClient || {};
  const average = isNumber(services.averageX100) ? (services.averageX100 / 100).toFixed(2) : L.noValue;
  const upliftLow = isNumber(renewals.averageUpliftBp) && renewals.averageUpliftBp < floor * 100;
  const distribution = [["one", L.servicesN(1)], ["two", L.servicesN(2)], ["three", L.servicesN(3)], ["fourPlus", L.servicesFourPlus]]
    .map(([key, label]) => ({ key, label, n: Number(services[key]) || 0 }));
  const distributionMax = Math.max(0, ...distribution.map((d) => d.n));

  // ── Dubai ──
  const dubai = data.dubai || {};
  const dubaiClients = Array.isArray(dubai.clients) ? dubai.clients : [];
  const dubaiStats = dubai.stats || {};
  const statTotals = (s) => (s && s.totals ? s.totals : s);
  const runningCount = (v) => (Array.isArray(v) ? v.length : Number(v) || 0);

  return (
    <>
      <Panel name="mix" title={L.mixTitle} hint={L.mixHint} definition={CRM_REPORT_DEFINITIONS.mix} rates
        extra={unattributed > 0 ? <p className="crm2-hint crm2-report-note">{L.mixUnattributed(unattributed)}</p> : null}>
        {mixRows.map(({ source, group }, i) => (
          <Bar key={source.key} label={source.label} value={mixValues[i]} max={mixMax} tone={`crm2-rbar-${source.key}`}
            figure={<TotalsFigure totals={group.totals} />}
            sub={[L.dealsCount(Number(group.count) || 0), mixSum > 0 ? `${Math.round((mixValues[i] * 100) / mixSum)}%` : ""].filter(Boolean).join(" · ")} />
        ))}
      </Panel>

      <Panel name="lost" title={L.reportLostTitle} definition={CRM_REPORT_DEFINITIONS.lost} rates
        hint={<>{L.reportLostHint} · {L.dealsCount(Number(lost.count) || 0)} · <TotalsFigure totals={lost.totals} /></>}>
        <ReasonBars group={lost} reasons={CRM_LOST_REASONS} tone="crm2-rbar-lost" countText={L.dealsCount} />
      </Panel>

      <Panel name="lapsed" title={L.reportLapsedTitle} definition={CRM_REPORT_DEFINITIONS.lapsed} rates
        hint={<>{L.reportLapsedHint} · {L.retainersCount(Number(lapsed.count) || 0)} · <TotalsFigure totals={lapsed.totals} /></>}
        extra={<p className="crm2-hint crm2-report-note">{L.reportNeverAdd}</p>}>
        <ReasonBars group={lapsed} reasons={CRM_LAPSE_REASONS} tone="crm2-rbar-lapsed" countText={L.retainersCount} />
      </Panel>

      <Panel name="funnel" title={L.funnelTitle} hint={L.reportsWindow((data.window || {}).from || "", (data.window || {}).to || "")} definition={CRM_REPORT_DEFINITIONS.funnel}>
        <div className="crm2-funnel">
          {stages.map((s, i) => {
            const reached = Number(s.reached) || 0;
            const bp = isNumber(s.conversionBp) ? s.conversionBp : null;
            return (
              <div key={s.key} className="crm2-funnel-step" data-stage={s.key}>
                <div className="crm2-funnel-b" style={{ height: `${40 + (reached / reachedMax) * 70}px` }}><span>{reached}</span></div>
                <div className="crm2-funnel-l">{stageLabel(s.key)}</div>
                <div className={`crm2-funnel-d${bp !== null && bp < 8000 ? " bad" : ""}`}>{i > 0 ? percent(bp, 0) : ""}</div>
              </div>
            );
          })}
        </div>
      </Panel>

      <div className="crm2-report-panel crm2-report-stats" data-panel="stats">
        <div className="crm2-stats">
          <StatTile label={L.statAverageUplift(floor)} alarm={upliftLow}
            sub={<>{L.upliftDetail(Number(renewals.upliftPairs) || 0, Number(renewals.belowFloor) || 0)}<span className="crm2-stat-def">{CRM_REPORT_DEFINITIONS.uplift}</span></>}>
            {percent(renewals.averageUpliftBp)}
          </StatTile>
          <StatTile label={L.statRenewalRate}
            sub={<>{L.overdueNowNote(overdueNow)}<span className="crm2-stat-def">{CRM_REPORT_DEFINITIONS.renewalRate}</span></>}>
            {percent(renewals.rateBp)}
          </StatTile>
          <StatTile label={L.statWentOverdue} alarm={decidedLate + overdueNow > 0}
            sub={<>{L.wentOverdueDetail(decidedLate, overdueNow)}<span className="crm2-stat-def">{CRM_REPORT_DEFINITIONS.wentOverdue}</span></>}>
            {decidedLate + overdueNow}
          </StatTile>
          <StatTile label={L.statServicesPerClient}
            sub={<>{L.clientsCount(Number(services.clients) || 0)}<span className="crm2-stat-def">{CRM_REPORT_DEFINITIONS.servicesPerClient}</span></>}>
            {average}
          </StatTile>
        </div>
        <p className="crm2-report-def">{L.ratesAtCurrent}</p>
      </div>

      <Panel name="services" title={L.servicesTitle} hint={L.servicesHint} definition={CRM_REPORT_DEFINITIONS.servicesPerClient}>
        {distribution.map((d) => (
          <Bar key={d.key} label={d.label} value={d.n} max={distributionMax} tone="crm2-rbar-services" figure={d.n} sub={L.clientsCount(d.n)} />
        ))}
      </Panel>

      <div className="crm2-report-panel crm2-dubai" data-panel="dubai">
        <div className="crm2-panel-hd">
          <h3>{L.dubaiTitle}</h3>
          <span className="crm2-panel-hint">{L.dubaiHint}</span>
        </div>
        <div className="crm2-stats crm2-dubai-stats">
          <StatTile label={L.statRecurringUnderContract}><AedFigure totals={statTotals(dubaiStats.recurringUnderContract)} /></StatTile>
          <StatTile label={L.openPipeline}><AedFigure totals={statTotals(dubaiStats.openPipeline)} /></StatTile>
          <StatTile label={L.unsignedExposure} sub={dubaiStats.unsignedExposure ? L.unsignedExposureCount(Number(dubaiStats.unsignedExposure.count) || 0) : null}>
            <AedFigure totals={statTotals(dubaiStats.unsignedExposure)} />
          </StatTile>
          <StatTile label={L.statUpForRenewal}><AedFigure totals={statTotals(dubaiStats.upForRenewal)} /></StatTile>
          <StatTile label={L.statSignedInWindow}><AedFigure totals={statTotals(dubaiStats.signedInWindow)} /></StatTile>
        </div>
        {!dubaiClients.length && <div className="contacts-empty">{L.dubaiNone}</div>}
        {dubaiClients.length > 0 && DUBAI_GROUPS.map(([group, titleKey, hintKey]) => {
          const list = dubaiClients.filter((c) => c && c.group === group);
          return (
            <div key={group} className="crm2-dubai-group" data-group={group}>
              <div className="crm2-renew-hd">
                <h4>{L[titleKey]}</h4>
                <span className="crm2-renew-count">{list.length}</span>
                <span className="crm2-dubai-hint">{L[hintKey]}</span>
                <span className="crm2-renew-rule" />
              </div>
              {list.length > 0 && (
                <div className="lost-table crm2-dubai-table">
                  <div className="lost-table-head">
                    <span>{L.nameColumn}</span><span>{L.runningColumn}</span><span>{L.recurringColumn}</span><span>{L.openPipeline}</span>
                  </div>
                  {list.map((c) => (
                    <div key={c.id} className="lost-table-row crm2-dubai-client" data-client={c.id}>
                      <span className="lost-client">
                        <span className="crm2-dubai-name">{c.name}</span>
                        <span className="crm2-tag">{statusLabel(c.status)}</span>
                        {billedInLe(c.billedInEgp) && <span className="crm2-tag crm2-tag-egp">{L.dubaiBilledInEgp}</span>}
                      </span>
                      <span>{L.dubaiRunning(runningCount(c.runningServices))}</span>
                      <span><AedFigure totals={c.recurring} /></span>
                      <span><AedFigure totals={c.openPipeline} /></span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        <p className="crm2-report-def">{CRM_REPORT_DEFINITIONS.dubai}</p>
        <p className="crm2-report-def">{L.dubaiEgpNotConverted}</p>
      </div>
    </>
  );
}
