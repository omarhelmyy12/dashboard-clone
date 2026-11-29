import React from "react";
import { RefreshCw } from "lucide-react";
import { CRM_LABELS as L, CRM_TODAY_DIGEST } from "../../../shared/crm-vocabulary.mjs";
import { TotalsFigure } from "./CrmPipeline.jsx";
import { useCrmSliceFresh } from "./CrmHandover.jsx";

// New CRM, round 5: the Today tab (plan §2.7, "Today"). Four figures and five digest rows, every one computed by the
// server (G5, GET /integrations/crm/today) from its Cairo "today"; the page only draws them. The counts describe the
// current state (Q32), so the heading says "Needs attention today", never "what changed overnight".
//
// Same rules as the other tabs: the answer lives in the App-owned `crmHub` atom (`today`), loaded by useCrmSlice
// with the latest-request token in the atom; it reloads on every mount (other tabs' writes change it) while it keeps
// showing the answer it has; every string comes from the vocabulary; every error shown is the server's `error`.

const TODAY_PATH = "/integrations/crm/today";
// The rows whose count is a problem to fix today (the design marks them red when not zero).
const HOT = ["overdue", "unsigned"];

// The server's Cairo "YYYY-MM-DD" as a long date. Formatted at midnight UTC in UTC, so the browser's own zone cannot
// move the day; the page never asks the browser what day it is.
export function crmLongDate(day) {
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return "";
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return date.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

// One figure tile: the value (a totals object the server computed), its label, and an optional line under it.
export function StatTile({ label, alarm = false, sub = null, children }) {
  return (
    <div className={`crm2-stat${alarm ? " alarm" : ""}`}>
      <div className="crm2-stat-n">{children}</div>
      <div className="crm2-stat-l">{label}</div>
      {sub && <div className="crm2-stat-sub">{sub}</div>}
    </div>
  );
}

export default function CrmToday(props) {
  const { update, canPipeline } = props;
  const { state, load, data, ready } = useCrmSliceFresh("today", TODAY_PATH, L.loadTodayFailed, props);
  const stats = (data && data.stats) || {};
  const counts = new Map(((data && data.digest) || []).map((row) => [row && row.key, row]));
  // The stalled-deals row opens the Pipeline tab, which a crmFull holder without crmPipeline cannot use.
  const rows = CRM_TODAY_DIGEST.filter((row) => canPipeline || row.tab !== "pipeline");
  const exposure = stats.unsignedExposure || null;
  const exposureCount = exposure ? Number(exposure.count) || 0 : 0;

  return (
    <>
      <div className="contacts-toolbar crm2-view-toolbar">
        <span />
        <div className="contacts-filters">
          <button type="button" className="contacts-refresh" onClick={() => load()} disabled={state.loading}><RefreshCw size={14} /> {L.refresh}</button>
        </div>
      </div>
      {state.error && <div className="crm2-error" role="alert">{state.error}</div>}
      {!ready && <div className="contacts-empty">{L.loading}</div>}
      {ready && data && (
        <>
          <div className="crm2-stats" data-panel="today-stats">
            <StatTile label={L.statRecurringUnderContract}><TotalsFigure totals={stats.recurringUnderContract?.totals} /></StatTile>
            <StatTile label={L.unsignedExposure} alarm={exposureCount > 0} sub={L.unsignedExposureCount(exposureCount)}>
              <TotalsFigure totals={exposure?.totals} />
            </StatTile>
            <StatTile label={L.statUpForRenewal}><TotalsFigure totals={stats.upForRenewal?.totals} /></StatTile>
            <StatTile label={L.openPipeline}><TotalsFigure totals={stats.openPipeline?.totals} /></StatTile>
          </div>
          <div className="crm2-report-panel crm2-digest" data-panel="digest">
            <div className="crm2-panel-hd">
              <h3>{crmLongDate(data.today)}</h3>
              <span className="crm2-panel-hint">{L.todayHint}</span>
            </div>
            {rows.map((row) => {
              const answer = counts.get(row.key);
              const n = answer ? Number(answer.count) || 0 : 0;
              const tab = (answer && answer.tab) || row.tab;
              return (
                <div key={row.key} className="crm2-digest-row" data-digest={row.key}>
                  <span className={`crm2-digest-n${HOT.includes(row.key) && n > 0 ? " hot" : ""}`}>{n}</span>
                  <span className="crm2-digest-t">{row.label}<span>{row.hint}</span></span>
                  <button type="button" className="contacts-refresh" onClick={() => update({ tab })}>{L.openTab}</button>
                </div>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
