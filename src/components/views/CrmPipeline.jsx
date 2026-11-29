import React, { useEffect, useRef } from "react";
import { Plus, RefreshCw, Pencil, X, RotateCcw, AlertTriangle, MapPin } from "lucide-react";
import {
  CRM_LABELS as L, CRM_STAGES, CRM_FAMILIES, CRM_SALE_TYPES, CRM_BASES, CRM_SOURCES, CRM_LOST_REASONS,
  CRM_CURRENCIES, CRM_STAGE_HINTS, crmListLabel,
} from "../../../shared/crm-vocabulary.mjs";
import { pipelineTotals } from "../../../shared/crm-money.mjs";
import { SignDialogFields, signBodyFrom, crmMarkStale } from "./CrmEngagements.jsx";

// New CRM, round 1b: the Pipeline tab (contract docs/branches/t1-new-crm-r1b.md §1.10). Rounds 2-3 add Start
// work and Mark signed on a Won card; a signed card leaves the board (its opportunity carries `engagement`).
//
// Same rules as the Clients tab: every piece of state a user can see lives in the App-owned `crmHub` atom
// (under `pipe`), so leaving the page keeps a half-typed lead; every string comes from the vocabulary; every
// error shown is the server's own `error`. The totals are computed by shared/crm-money.mjs, the same
// function the tests import.

// Which basis goes with which sale type. It mirrors server/crm-core.mjs, which is the authority: a
// mismatch here can only offer a choice the server then refuses, never store one.
// Exported for the Engagements tab's forms, so there is one copy on the page.
export const BASES_BY_TYPE = { recurring: ["per_year", "per_month", "per_quarter"], one_time: ["total"] };
const NO_FILTER = "all";
const stageLabel = (key) => crmListLabel(CRM_STAGES, key);
const familyLabel = (key) => crmListLabel(CRM_FAMILIES, key);
const typeLabel = (key) => crmListLabel(CRM_SALE_TYPES, key);
const basisLabel = (key) => crmListLabel(CRM_BASES, key);
const sourceLabel = (key) => crmListLabel(CRM_SOURCES, key);
const reasonLabel = (key) => crmListLabel(CRM_LOST_REASONS, key);
const currencyLabel = (key) => crmListLabel(CRM_CURRENCIES, key);
// A total past Number.MAX_SAFE_INTEGER arrives from shared/crm-money.mjs as an exact digit string.
const number = (n) => (typeof n === "string" && /^\d+$/.test(n) ? BigInt(n) : Number(n || 0)).toLocaleString("en-US");
export const money = (amount, currency) => `${currencyLabel(currency)} ${number(amount)}`;
const egp = CRM_CURRENCIES[0].key;
const aed = CRM_CURRENCIES[1].key;

// §1.5: the total, and the line that explains it. Round 2 splits it in two: TotalsFigure draws a totals object
// the server already computed with the same shared function (a client's recurring value, the unsigned
// exposure), and TotalFigure is TotalsFigure over pipelineTotals, so the board's DOM is unchanged.
export function TotalsFigure({ totals }) {
  const t = totals || pipelineTotals([], null);
  if (!t.aed) return <span className="crm2-money">{money(t.egp, egp)}</span>;
  if (t.total !== null) {
    return (
      <span className="crm2-money" title={L.totalIncludesAed(number(t.aed), t.rate, t.asOf)}>
        {money(t.total, egp)}
        <em className="crm2-money-note">{L.totalIncludesAed(number(t.aed), t.rate, t.asOf)}</em>
      </span>
    );
  }
  return (
    <span className="crm2-money" title={L.totalAedSeparate}>
      {money(t.egp, egp)} + {money(t.aed, aed)}
      <em className="crm2-money-note">{L.totalAedSeparate}</em>
    </span>
  );
}
function TotalFigure({ list, exchangeRate }) {
  return <TotalsFigure totals={pipelineTotals(list, exchangeRate)} />;
}

// "12,000" or "12 000" as typed → 12000. Anything that is not whole digits after that goes to the server as
// typed, so the server's own AMOUNT_INVALID message is what the user reads. Exported for the Engagements tab.
export function wholeUnits(typed) {
  const text = String(typed ?? "").trim().replace(/[,\s\u00a0\u202f]/g, "");
  return /^\d+$/.test(text) ? Number(text) : String(typed ?? "");
}

async function asJson(response) {
  try { return { status: response.status, json: (await response.json()) || {} }; } catch { return { status: response.status, json: {} }; }
}

function termText(o) {
  if (!o.term) return "";
  return o.term.end ? L.termOneTime(o.term.end) : L.termRecurring(o.term.start, o.term.months);
}

// The engagement a card acts on. A cancelled one (its opportunity was marked lost, then reopened) is no
// engagement at all: the card may start work again, and the pencil comes back (the server refuses PATCH only
// while a non-cancelled engagement exists).
const liveEngagement = (o) => (o && o.engagement && o.engagement.state !== "cancelled" ? o.engagement : null);
// The Mark signed dialog a Won card opens. The card cannot see a started engagement's deposit (the opportunity
// carries only its id, state and version), so there the box starts unknown (null) and signBodyFrom leaves it out
// unless the user ticks or clears it; with no engagement it starts unticked. Exported for docs/crm-r23-matrix.mjs.
export const signDialogFor = (o) => ({ kind: "sign", id: o.id, depositReceived: liveEngagement(o) ? null : false, noticeDays: "", busy: false, error: "" });
// The W2 body the card sends from that dialog. W2 checks the engagement's version too once work has started (a
// fee edit made after this page loaded).
export function cardSignBody(o, d) {
  const eng = liveEngagement(o);
  const body = { version: o.version, ...signBodyFrom(d, o.type) };
  if (eng && eng.state === "provisional") body.engagementVersion = eng.version;
  return body;
}

// The list's query: lost deals, and an archived client's (operator, 28 Sep), only when their box is ticked. The
// route stays written out where it is sent (tools/crm-labels-export.mjs finds requests by it). Exported for
// docs/crm-clean-start-matrix.mjs (H4).
export function opportunitiesListQuery({ showLost = false, showArchived = false } = {}) {
  const query = [showLost && "includeLost=1", showArchived && "includeArchived=1"].filter(Boolean);
  return query.length ? `?${query.join("&")}` : "";
}

export default function CrmPipeline({ hub, update, withCompany, companyParam, companyKey, waitingForCompany, call, openClientDraft, clientDraftPanel,
  canFull, canStartWork, canSign }) {
  const pipe = hub.pipe || {};
  const setPipe = (patch) => update((prev) => ({ pipe: { ...(prev.pipe || {}), ...(typeof patch === "function" ? patch(prev.pipe || {}) : patch) } }));

  // A response lands only if it answers the LATEST load (company switch, a box ticked, refresh). A box just ticked
  // passes its new value (`pipe` still holds the old one until the next render).
  const latest = useRef("");
  const load = async (show = {}) => {
    if (waitingForCompany) return;
    const showLost = show.showLost ?? pipe.showLost;
    const showArchived = show.showArchived ?? pipe.showArchived;
    const token = `${companyKey}|${showLost ? 1 : 0}|${showArchived ? 1 : 0}|${Date.now()}|${Math.random()}`;
    latest.current = token;
    setPipe({ loading: true, error: "" });
    // The two firm-wide reads (the template list, the rate) are literal fetches on purpose: the Settings
    // screen reads the same two routes, and docs/settings-guarded-set.mjs recognises a route as SHARED (so
    // not Settings-only) by seeing another screen fetch it.
    const [opps, services, rate] = await Promise.all([
      call("GET", withCompany(`/integrations/crm/opportunities${opportunitiesListQuery({ showLost, showArchived })}`)),
      fetch("/integrations/crm/services", { credentials: "include" }).then(asJson, () => ({ status: 0, json: {} })),
      fetch("/integrations/crm/exchange-rate", { credentials: "include" }).then(asJson, () => ({ status: 0, json: {} })),
    ]);
    if (latest.current !== token) return;
    if (opps.status !== 200) { setPipe({ loading: false, error: opps.json.error || L.loadPipelineFailed, loadedFor: companyKey }); return; }
    setPipe({ loading: false, error: "", loadedFor: companyKey, opportunities: opps.json.opportunities || [],
      exchangeRate: rate.status === 200 ? (rate.json.exchangeRate || null) : (opps.json.exchangeRate || null),
      services: services.status === 200 ? (services.json.services || []) : [] });
  };
  useEffect(() => {
    if (!waitingForCompany && pipe.loadedFor !== companyKey) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyKey, waitingForCompany]);

  const services = pipe.services || [];
  const serviceById = new Map(services.map((s) => [s.id, s]));
  const readyServices = services.filter((s) => s.ready);
  const familiesInUse = CRM_FAMILIES.filter((f) => services.some((s) => s.family === f.key));
  const opportunities = pipe.opportunities || [];
  const family = pipe.family || NO_FILTER;
  const query = String(pipe.query || "").trim().toLowerCase();
  const matches = (o) => (family === NO_FILTER || o.family === family)
    && (!query || `${o.clientName || ""} ${o.serviceName || ""}`.toLowerCase().includes(query));
  // A signed deal leaves the board and the Open pipeline total (DS:340): it is an engagement now.
  const open = opportunities.filter((o) => !o.lost && !o.engagement?.signed && matches(o));
  const lost = opportunities.filter((o) => o.lost);
  const replace = (next) => setPipe((p) => ({ opportunities: (p.opportunities || []).map((o) => (o.id === next.id ? next : o)) }));

  // ── writes ──────────────────────────────────────────────────────────────────────────────────────
  const moveTo = async (o, to) => {
    if (to === "won") {
      setPipe({ dialog: { kind: "won", id: o.id, start: "", months: "12", end: "", busy: false, error: "" }, notice: "" });
      return;
    }
    const r = await call("POST", `/integrations/crm/opportunities/${o.id}/stage`, { version: o.version, to });
    if (r.status === 200) { replace(r.json.opportunity); setPipe({ notice: L.moved, error: "" }); }
    else setPipe({ error: r.json.error || L.loadPipelineFailed, notice: "" });
  };
  // Rounds 2-3: Start work (W1) needs no input, so it is one click; a second click answers 200 `already`.
  // Start work, Sign and Lost each change what the Engagements, Handover and Clients tabs show, so those
  // slices are marked stale and reload when next opened.
  const startWork = async (o) => {
    if (pipe.acting) return;
    setPipe({ acting: o.id, notice: "", error: "" });
    const r = await call("POST", `/integrations/crm/opportunities/${o.id}/start-work`, { version: o.version });
    if (r.status === 200 || r.status === 201) {
      if (r.json.opportunity) replace(r.json.opportunity);
      setPipe({ acting: null, notice: L.workStartedNotice, error: "" });
      crmMarkStale(update, ["eng", "handover", "clients"]);
    } else setPipe({ acting: null, error: r.json.error || L.loadPipelineFailed, notice: "" });
  };
  // Mark signed opens its OWN dialog, never the Won one (docs/crm-r1b-rendered.mjs drives the Won dialog by its
  // first numeric input). The Engagements tab opens the same fields (SignDialogFields).
  const openSign = (o) => setPipe({ notice: "", dialog: signDialogFor(o) });
  const dialog = pipe.dialog;
  const setDialog = (patch) => setPipe((p) => ({ dialog: p.dialog && { ...p.dialog, ...patch } }));
  const dialogTarget = dialog ? opportunities.find((o) => o.id === dialog.id) : null;
  const termFrom = (type, d) => (type === "one_time" ? { end: d.end } : { start: d.start, months: Number(d.months) });

  const submitDialog = async () => {
    const d = dialog; const o = dialogTarget;
    if (!d || !o || d.busy) return;
    setDialog({ busy: true, error: "" });
    let r; let notice = L.saved;
    if (d.kind === "won") {
      r = await call("POST", `/integrations/crm/opportunities/${o.id}/stage`, { version: o.version, to: "won", term: termFrom(o.type, d) });
      notice = L.moved;
    } else if (d.kind === "lost") {
      const body = { version: o.version, reasonKey: d.reasonKey };
      if (d.note.trim()) body.note = d.note;
      r = await call("POST", `/integrations/crm/opportunities/${o.id}/lost`, body);
      notice = L.markedLost;
    } else if (d.kind === "reopen") {
      r = await call("POST", `/integrations/crm/opportunities/${o.id}/reopen`, { version: o.version, note: d.note });
      notice = L.reopened;
    } else if (d.kind === "sign") {
      r = await call("POST", `/integrations/crm/opportunities/${o.id}/sign`, cardSignBody(o, d));
      notice = L.signedNotice;
    } else {
      const body = { version: o.version };
      if (d.type !== o.type) body.type = d.type;
      if (d.basis !== o.basis) body.basis = d.basis;
      if (wholeUnits(d.amount) !== o.amount) body.amount = wholeUnits(d.amount);
      if (d.currency !== o.currency) body.currency = d.currency;
      if (d.source !== o.source) body.source = d.source;
      if (o.stage === "won") {
        const term = termFrom(d.type, d);
        if (d.type !== o.type || JSON.stringify(term) !== JSON.stringify(o.term)) body.term = term;
      }
      r = await call("PATCH", `/integrations/crm/opportunities/${o.id}`, body);
    }
    if (r.status === 200 || (r.status === 201 && d.kind === "sign")) {
      if (r.json.opportunity) replace(r.json.opportunity); else load();
      setPipe({ dialog: null, notice, error: "" });
      if (d.kind === "sign" || d.kind === "lost") crmMarkStale(update, ["eng", "handover", "clients"]);
    } else setDialog({ busy: false, error: r.json.error || L.loadPipelineFailed });
  };
  const openEdit = (o) => setPipe({ notice: "", dialog: { kind: "edit", id: o.id, type: o.type, basis: o.basis, amount: String(o.amount), currency: o.currency,
    source: o.source, start: o.term?.start || "", months: String(o.term?.months || 12), end: o.term?.end || "", busy: false, error: "" } });

  // ── the lead panel ──────────────────────────────────────────────────────────────────────────────
  const lead = pipe.lead;
  const setLead = (patch) => setPipe((p) => ({ lead: p.lead && { ...p.lead, ...(typeof patch === "function" ? patch(p.lead) : patch) } }));
  const openLead = () => setPipe({ notice: "", lead: { client: null, lookup: "", results: null, searching: false, picked: {}, order: [], source: CRM_SOURCES[0].key, busy: false, error: "" } });
  const lookupTimer = useRef(null);
  const lookupText = lead ? lead.lookup : "";
  useEffect(() => {
    if (!lead || lead.client) return undefined;
    window.clearTimeout(lookupTimer.current);
    const q = lookupText.trim();
    if ([...q].length < 2) { setLead({ results: null, searching: false }); return undefined; }
    lookupTimer.current = window.setTimeout(async () => {
      setLead({ searching: true });
      const r = await call("GET", withCompany(`/integrations/crm/clients/lookup?q=${encodeURIComponent(q)}`));
      setLead((l) => (l.lookup.trim() === q ? { searching: false, results: r.status === 200 ? (r.json.clients || []) : [] } : {}));
    }, 300);
    return () => window.clearTimeout(lookupTimer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookupText, companyKey, Boolean(lead && lead.client)]);

  // Q88: a Dubai client's sales default to AED; any sale can be changed.
  const defaultCurrency = (client) => (client && client.dubai ? aed : egp);
  const pickClient = (client) => setLead((l) => ({ client, results: null,
    picked: Object.fromEntries(Object.entries(l.picked).map(([id, s]) => [id, s.currencyTouched ? s : { ...s, currency: defaultCurrency(client) }])) }));
  const toggleService = (s) => setLead((l) => {
    if (l.picked[s.id]) {
      const { [s.id]: _gone, ...rest } = l.picked;
      return { picked: rest, order: l.order.filter((id) => id !== s.id) };
    }
    const type = s.suggestedType || CRM_SALE_TYPES[0].key;
    return { picked: { ...l.picked, [s.id]: { type, basis: BASES_BY_TYPE[type][0], amount: "", currency: defaultCurrency(l.client), currencyTouched: false } },
      order: [...l.order, s.id] };
  });
  const setPicked = (id, patch) => setLead((l) => ({ picked: { ...l.picked, [id]: { ...l.picked[id], ...patch } } }));
  const submitLead = async () => {
    const l = lead; if (!l || l.busy || !l.client || !l.order.length) return;
    setLead({ busy: true, error: "" });
    const body = { clientId: l.client.id, source: l.source, services: l.order.map((id) => {
      const s = l.picked[id];
      return { templateId: id, type: s.type, basis: s.basis, amount: wholeUnits(s.amount), currency: s.currency };
    }) };
    if (companyParam) body.companyId = Number(companyParam);
    const r = await call("POST", "/integrations/crm/opportunities", body);
    if (r.status === 201) {
      const created = r.json.opportunities || [];
      setPipe((p) => ({ lead: null, family: NO_FILTER, query: "", notice: L.leadCreated(created.length), opportunities: [...(p.opportunities || []), ...created] }));
      return;
    }
    const where = Number.isInteger(r.json.index) ? serviceById.get(l.order[r.json.index]) : null;
    setLead({ busy: false, error: `${where ? `${where.name}: ` : ""}${r.json.error || L.loadPipelineFailed}` });
  };
  // A client created from the lead panel (the Clients-tab form, opened in place) is picked on success.
  useEffect(() => {
    if (lead && !lead.client && hub.createdForLead) { pickClient(hub.createdForLead); update({ createdForLead: null }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hub.createdForLead]);

  const familyGroups = CRM_FAMILIES.map((f) => ({ family: f, items: readyServices.filter((s) => s.family === f.key) })).filter((g) => g.items.length);

  // ── render ──────────────────────────────────────────────────────────────────────────────────────
  return (
    <>
      <div className="contacts-toolbar crm2-pipe-toolbar">
        <div className="crm2-pills" role="group">
          <button type="button" className={`crm2-pill${family === NO_FILTER ? " on" : ""}`} aria-pressed={family === NO_FILTER} onClick={() => setPipe({ family: NO_FILTER })}>{L.all}</button>
          {familiesInUse.map((f) => (
            <button key={f.key} type="button" className={`crm2-pill${family === f.key ? " on" : ""}`} aria-pressed={family === f.key} onClick={() => setPipe({ family: f.key })}>{f.label}</button>
          ))}
          <input className="crm-form-input crm2-search" placeholder={L.searchPipeline} value={pipe.query || ""} onChange={(e) => setPipe({ query: e.target.value })} />
        </div>
        <div className="contacts-filters">
          <label className="crm2-inline-check">
            <input type="checkbox" checked={Boolean(pipe.showLost)} onChange={(e) => { setPipe({ showLost: e.target.checked }); load({ showLost: e.target.checked }); }} /> {L.showLost}
          </label>
          <label className="crm2-inline-check">
            <input type="checkbox" checked={Boolean(pipe.showArchived)} onChange={(e) => { setPipe({ showArchived: e.target.checked }); load({ showArchived: e.target.checked }); }} /> {L.showArchived}
          </label>
          {!lead && <button type="button" className="primary-action" onClick={openLead}><Plus size={15} /> {L.newLead}</button>}
          <button type="button" className="contacts-refresh" onClick={() => load()} disabled={pipe.loading}><RefreshCw size={14} /> {L.refresh}</button>
        </div>
      </div>

      {pipe.notice && <div className="crm2-notice" role="status">{pipe.notice}</div>}
      {pipe.error && <div className="crm2-error" role="alert">{pipe.error}</div>}

      {lead && (
        <div className="crm2-panel crm2-lead">
          <label className="modal-label">{L.leadClient}</label>
          {lead.client ? (
            <p className="crm2-picked">
              <strong>{lead.client.name}</strong>{lead.client.dubai && <span className="crm2-tag"><MapPin size={11} /> {L.dubaiTag}</span>}
              <button type="button" className="link-btn" onClick={() => setLead({ client: null })} disabled={lead.busy}>{L.leadChangeClient}</button>
            </p>
          ) : (
            <>
              <input className="crm-form-input" value={lead.lookup} maxLength={160} placeholder={L.leadClientSearch} onChange={(e) => setLead({ lookup: e.target.value })} autoFocus />
              <p className="crm2-hint">{lead.searching ? L.searching : L.leadClientHint}</p>
              {lead.results && (
                <ul className="crm2-matches crm2-lookup">
                  {lead.results.map((c) => (
                    <li key={c.id}><button type="button" className="link-btn" onClick={() => pickClient(c)}>{c.name}</button>{c.dubai && <span className="crm2-tag"><MapPin size={11} /> {L.dubaiTag}</span>}</li>
                  ))}
                  {!lead.results.length && <li>{L.leadNoClientMatch}</li>}
                </ul>
              )}
              {!hub.draft && <button type="button" className="link-btn" onClick={() => openClientDraft(lead.lookup)}><Plus size={13} /> {L.leadCreateClient}</button>}
              {hub.draft && hub.draft.forLead && clientDraftPanel}
            </>
          )}

          <label className="modal-label">{L.leadServices}</label>
          {!readyServices.length && <p className="crm2-hint">{L.leadNoServices}</p>}
          <div className="crm2-chips">
            {familyGroups.map((g) => (
              <div key={g.family.key} className="crm2-chip-group">
                <div className="crm2-chip-family">{g.family.label}</div>
                {g.items.map((s) => (
                  <button key={s.id} type="button" className={`crm2-chip${lead.picked[s.id] ? " on" : ""}`} aria-pressed={Boolean(lead.picked[s.id])} onClick={() => toggleService(s)}>{s.name}</button>
                ))}
              </div>
            ))}
          </div>
          <p className="crm2-hint">{lead.order.length > 1 ? L.leadServicesMany(lead.order.length) : L.leadServicesHint}</p>
          {lead.order.map((id) => {
            const s = lead.picked[id]; const svc = serviceById.get(id);
            return (
              <div key={id} className="crm2-sale-row">
                <div className="crm2-sale-name"><strong>{svc ? svc.name : id}</strong>{svc && svc.family && <span>{familyLabel(svc.family)}</span>}</div>
                <select className="crm-form-input" aria-label={L.saleType} value={s.type} onChange={(e) => setPicked(id, { type: e.target.value, basis: BASES_BY_TYPE[e.target.value][0] })}>
                  {CRM_SALE_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
                </select>
                <select className="crm-form-input" aria-label={L.saleBasis} value={s.basis} onChange={(e) => setPicked(id, { basis: e.target.value })}>
                  {BASES_BY_TYPE[s.type].map((b) => <option key={b} value={b}>{basisLabel(b)}</option>)}
                </select>
                <input className="crm-form-input" inputMode="numeric" aria-label={L.saleAmount} placeholder={L.saleAmount} value={s.amount} onChange={(e) => setPicked(id, { amount: e.target.value })} />
                <select className="crm-form-input" aria-label={L.saleCurrency} value={s.currency} onChange={(e) => setPicked(id, { currency: e.target.value, currencyTouched: true })}>
                  {CRM_CURRENCIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                </select>
                <button type="button" className="svc-x" aria-label={L.leadRemoveService} onClick={() => toggleService(svc || { id })}><X size={13} /></button>
              </div>
            );
          })}

          <div className="crm2-lead-foot">
            <label className="modal-label">{L.leadSource}
              <select className="crm-form-input" value={lead.source} onChange={(e) => setLead({ source: e.target.value })}>
                {CRM_SOURCES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </label>
            <div className="modal-label">{L.leadStage}<div className="crm2-locked">{L.leadStageAuto}</div></div>
          </div>
          {lead.error && <div className="crm2-error" role="alert">{lead.error}</div>}
          <div className="crm2-actions">
            <button type="button" className="contacts-refresh" onClick={() => update((prev) => ({ draft: prev.draft && prev.draft.forLead ? null : prev.draft, pipe: { ...(prev.pipe || {}), lead: null } }))} disabled={lead.busy}>{L.cancel}</button>
            <button type="button" className="primary-action" onClick={submitLead} disabled={lead.busy || !lead.client || !lead.order.length}>{L.leadCreate}</button>
          </div>
        </div>
      )}

      {dialog && dialogTarget && (
        <div className="crm2-panel crm2-dialog" role="dialog" aria-label={dialog.kind === "won" ? L.wonTitle : dialog.kind === "lost" ? L.confirmLost : dialog.kind === "reopen" ? L.confirmReopen : dialog.kind === "sign" ? L.signTitle : L.edit}>
          <p className="crm2-dialog-title"><strong>{dialogTarget.clientName}</strong> · {dialogTarget.serviceName || L.serviceMissing}</p>
          {dialog.kind === "won" && <p className="crm2-hint">{L.wonTitle}</p>}
          {dialog.kind === "sign" && (
            <>
              <p className="crm2-hint">{L.signTitle}</p>
              <SignDialogFields type={dialogTarget.type} value={dialog} onChange={setDialog} />
            </>
          )}
          {(dialog.kind === "won" || (dialog.kind === "edit" && dialogTarget.stage === "won")) && (
            (dialog.kind === "won" ? dialogTarget.type : dialog.type) === "one_time" ? (
              <label className="modal-label">{L.termEnd}<input className="crm-form-input" type="date" value={dialog.end} onChange={(e) => setDialog({ end: e.target.value })} /></label>
            ) : (
              <div className="crm2-row2">
                <label className="modal-label">{L.termStart}<input className="crm-form-input" type="month" value={dialog.start} onChange={(e) => setDialog({ start: e.target.value })} /></label>
                <label className="modal-label">{L.termMonths}<input className="crm-form-input" inputMode="numeric" value={dialog.months} onChange={(e) => setDialog({ months: e.target.value })} /></label>
              </div>
            )
          )}
          {dialog.kind === "edit" && (
            <div className="crm2-sale-row crm2-sale-edit">
              <select className="crm-form-input" aria-label={L.saleType} value={dialog.type} onChange={(e) => setDialog({ type: e.target.value, basis: BASES_BY_TYPE[e.target.value][0] })}>
                {CRM_SALE_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
              </select>
              <select className="crm-form-input" aria-label={L.saleBasis} value={dialog.basis} onChange={(e) => setDialog({ basis: e.target.value })}>
                {BASES_BY_TYPE[dialog.type].map((b) => <option key={b} value={b}>{basisLabel(b)}</option>)}
              </select>
              <input className="crm-form-input" inputMode="numeric" aria-label={L.saleAmount} value={dialog.amount} onChange={(e) => setDialog({ amount: e.target.value })} />
              <select className="crm-form-input" aria-label={L.saleCurrency} value={dialog.currency} onChange={(e) => setDialog({ currency: e.target.value })}>
                {CRM_CURRENCIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
              <select className="crm-form-input" aria-label={L.leadSource} value={dialog.source} onChange={(e) => setDialog({ source: e.target.value })}>
                {CRM_SOURCES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </div>
          )}
          {dialog.kind === "lost" && (
            <>
              {liveEngagement(dialogTarget)?.state === "provisional" && <p className="crm2-hint crm2-warn">{L.lostCancelsWork}</p>}
              <label className="modal-label">{L.lostReason}
                <select className="crm-form-input" value={dialog.reasonKey} onChange={(e) => setDialog({ reasonKey: e.target.value })}>
                  {CRM_LOST_REASONS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
                </select>
              </label>
              <label className="modal-label">{dialog.reasonKey === "other" ? L.lostNoteRequired : L.lostNote}
                <input className="crm-form-input" maxLength={512} value={dialog.note} onChange={(e) => setDialog({ note: e.target.value })} />
              </label>
            </>
          )}
          {dialog.kind === "reopen" && (
            <label className="modal-label">{L.reopenNote}
              <input className="crm-form-input" maxLength={512} value={dialog.note} onChange={(e) => setDialog({ note: e.target.value })} autoFocus />
            </label>
          )}
          {dialog.error && <div className="crm2-error" role="alert">{dialog.error}</div>}
          <div className="crm2-actions">
            <button type="button" className="contacts-refresh" onClick={() => setPipe({ dialog: null })} disabled={dialog.busy}>{L.cancel}</button>
            <button type="button" className="primary-action" onClick={submitDialog} disabled={dialog.busy}>
              {dialog.kind === "won" ? L.confirmWon : dialog.kind === "lost" ? L.confirmLost : dialog.kind === "reopen" ? L.confirmReopen : dialog.kind === "sign" ? L.confirmSign : L.save}
            </button>
          </div>
        </div>
      )}

      {(pipe.loading || waitingForCompany) && !opportunities.length && <div className="contacts-empty">{L.loading}</div>}

      {!waitingForCompany && (
        <>
          <div className="crm2-pipe-stat"><span>{L.openPipeline}</span> <TotalFigure list={open} exchangeRate={pipe.exchangeRate} /></div>
          <div className="crm2-board">
            {CRM_STAGES.map((stage) => {
              const cards = open.filter((o) => o.stage === stage.key);
              return (
                <div key={stage.key} className="crm2-col" data-stage={stage.key}>
                  <div className="crm2-col-hd">
                    <div className="crm2-col-name">{stage.label}</div>
                    <div className="crm2-col-fig"><span><b>{cards.length}</b> {L.deals}</span><TotalFigure list={cards} exchangeRate={pipe.exchangeRate} /></div>
                  </div>
                  <div className="crm2-col-body">
                    {!cards.length && <p className="crm2-col-empty">{family !== NO_FILTER || query ? L.noMatches : L.nothingHere}</p>}
                    {cards.map((o) => {
                      const eng = liveEngagement(o);
                      // Only full-CRM users start work or sign (OD:29-30); each also needs its own key, so either
                      // can be switched off per account. The server checks both again.
                      const mayStart = o.stage === "won" && canFull && canStartWork && !eng;
                      const maySign = o.stage === "won" && canFull && canSign && (!eng || eng.state === "provisional");
                      return (
                      <div key={o.id} className={`crm2-card ${o.type}`} data-opportunity={o.id}>
                        <div className="crm2-card-who">{o.clientName}{o.existingAtCreation && <span className="crm2-tag crm2-tag-existing">{L.existing}</span>}{o.clientArchived && <span className="crm2-tag">{L.archived}</span>}</div>
                        <div className="crm2-card-svc">{o.serviceMissing ? L.serviceMissing : o.serviceName}{o.serviceArchived && <span className="crm2-tag">{L.serviceArchivedTag}</span>}</div>
                        {o.family && <div className="crm2-card-fam">{familyLabel(o.family)}</div>}
                        <div className="crm2-card-tags">
                          <span className={`crm2-tag crm2-tag-${o.type}`}>{typeLabel(o.type)}</span>
                          {eng && eng.state === "provisional" && <span className="crm2-tag crm2-tag-work">{L.workStarted}</span>}
                        </div>
                        <div className="crm2-card-val">{money(o.amount, o.currency)} <em>{basisLabel(o.basis)}</em></div>
                        {o.term && <div className="crm2-card-term">{termText(o)}</div>}
                        {(mayStart || maySign) && (
                          <div className="crm2-card-work">
                            {mayStart && <button type="button" className="link-btn" onClick={() => startWork(o)} disabled={Boolean(pipe.acting)}>{L.startWork}</button>}
                            {maySign && <button type="button" className="link-btn" onClick={() => openSign(o)}>{L.markSigned}</button>}
                          </div>
                        )}
                        <div className="crm2-card-foot">
                          <span className={`crm2-age${o.stalled ? " stalled" : ""}`} title={o.stalled ? L.stalled : undefined}>
                            {o.stalled && <AlertTriangle size={11} />} {L.daysShort(o.daysInStage)}
                          </span>
                          <span className="crm2-card-acts">
                            {o.stage !== "won" && (
                              <select className="crm2-move" aria-label={L.move} value="" onChange={(e) => { if (e.target.value) moveTo(o, e.target.value); }}>
                                <option value="">{L.moveTo}</option>
                                {CRM_STAGES.filter((s) => s.key !== o.stage).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                              </select>
                            )}
                            {/* Once work has started the engagement owns the fee and term: the opportunity is no
                                longer edited (409 ENGAGEMENT_EXISTS). Lost on unsigned work cancels it, which only a
                                full-CRM user may do. */}
                            {!eng && <button type="button" className="link-btn" aria-label={L.edit} onClick={() => openEdit(o)}><Pencil size={12} /></button>}
                            {!(eng && eng.state === "provisional" && !canFull) && (
                              <button type="button" className="link-btn danger" onClick={() => setPipe({ notice: "", dialog: { kind: "lost", id: o.id, reasonKey: CRM_LOST_REASONS[0].key, note: "", busy: false, error: "" } })}>{L.markLost}</button>
                            )}
                          </span>
                        </div>
                      </div>
                      );
                    })}
                  </div>
                  <p className="crm2-col-hint">{CRM_STAGE_HINTS[stage.key]}</p>
                </div>
              );
            })}
          </div>
        </>
      )}

      {pipe.showLost && (
        <div className="crm2-panel crm2-lost">
          <p className="crm2-dialog-title"><strong>{L.lostTitle}</strong></p>
          {!lost.length && <p className="crm2-hint">{L.nothingHere}</p>}
          {lost.map((o) => (
            <div key={o.id} className="crm2-lost-row" data-opportunity={o.id}>
              <span><strong>{o.clientName}</strong>{o.clientArchived && <span className="crm2-tag">{L.archived}</span>} · {o.serviceMissing ? L.serviceMissing : o.serviceName} · {stageLabel(o.stage)}</span>
              <span>{reasonLabel(o.lost.reasonKey)}{o.lost.note ? `: ${o.lost.note}` : ""}</span>
              <span>{money(o.amount, o.currency)} <em>{basisLabel(o.basis)}</em> · {sourceLabel(o.source)}</span>
              <button type="button" className="link-btn" onClick={() => setPipe({ notice: "", dialog: { kind: "reopen", id: o.id, note: "", busy: false, error: "" } })}><RotateCcw size={12} /> {L.reopen}</button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
