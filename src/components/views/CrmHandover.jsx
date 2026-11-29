import React, { useEffect } from "react";
import { RefreshCw, MapPin, Link2 } from "lucide-react";
import {
  CRM_LABELS as L, CRM_ERRORS, CRM_FAMILIES, CRM_SALE_TYPES, CRM_ENGAGEMENT_STATE_LABELS, CRM_HANDOVER_STATE_LABELS, crmListLabel,
} from "../../../shared/crm-vocabulary.mjs";
import { engagementTermText, crmDay, crmMarkStale } from "./CrmEngagements.jsx";

// New CRM, round 3: the handover queue and Workload tabs (plan §4, "CrmHandover.jsx"). Round 4b (plan §2.12)
// makes the queue a working surface for crmAssignPm holders: assign the Project Manager, choose the client's
// Odoo contact (link a G10 candidate, or create one), start or retry the handover, and read each attempt's
// outcome. Workload stays read-only.
//
// Same rules as the other tabs: state lives in the App-owned `crmHub` atom (`handover`, `workload`), with the
// latest-request token IN THE ATOM, applied by a functional update that checks it; rows render only when the
// slice was loaded for the company on screen; every string comes from the vocabulary. The handover dialog, the
// "show all handed over" choice and the polling window live in the same slice (`handover.dialog`,
// `handover.includeDone`, `handover.pollSince`).
//
// Round 8: a handed-over row shows what was last found about its Odoo project (`deliveryCheck`: missing, archived or
// retired), and the exact Administrator can retire its delivery row (`handover.retire`, the reason dialog).

const familyLabel = (key) => crmListLabel(CRM_FAMILIES, key);
const typeLabel = (key) => crmListLabel(CRM_SALE_TYPES, key);
const engagementStateLabel = (key) => crmListLabel(CRM_ENGAGEMENT_STATE_LABELS, key);
const handoverStateLabel = (key) => crmListLabel(CRM_HANDOVER_STATE_LABELS, key);
// Ticket 1908: a queued row whose Project Manager is already chosen is not waiting for one.
const queueStateLabel = (h) => (h.state === "queued" && asId(h.projectManagerAccountId) ? L.handoverReadyToStart : handoverStateLabel(h.state));

const QUEUE_PATH = "/integrations/crm/handovers";
const QUEUE_PATH_ALL = `${QUEUE_PATH}?includeDone=1`;
// Plan §2.12 (Q84): after a 202 the page asks every 3 s while a handover runs, for 10 minutes; after that every
// 30 s, with a "still running" note. The timer lives in this view, so a tab change or unmount stops it.
const POLL_FAST_MS = 3000;
const POLL_SLOW_MS = 30000;
const POLL_FAST_FOR_MS = 10 * 60 * 1000;
// Which rows offer which action (the server decides again on every POST, plan §2.7 step 3 and step 7).
const WAITING_STATES = ["queued", "refused"];   // Assign Project Manager, or Start handover once a choice is saved
const RETRY_STATES = ["failed", "interrupted"];  // Retry, only while Odoo writes are on (plan §2.3)

const asId = (value) => { const n = Number(value); return Number.isSafeInteger(n) && n > 0 ? n : 0; };
// A timestamp as the browser's date and time (the last attempt, a handed-over row).
function crmWhen(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? String(iso) : date.toLocaleString("en-CA", { dateStyle: "short", timeStyle: "short" });
}

// One loader for both tabs. The answer is kept whole in `data`; a failed load clears it, so a list from the
// previous company can never show under this one. `load(path)` may name another path of the same slice (the
// queue with every handed-over row). Rounds 5-6: exported, and used by Today, Renewals and Reports too.
export function useCrmSlice(slice, path, failedText, { hub, update, withCompany, companyKey, waitingForCompany, call }) {
  const state = hub[slice] || {};
  const load = async (pathOverride) => {
    if (waitingForCompany) return;
    const token = `${companyKey}|${Date.now()}|${Math.random()}`;
    update((prev) => ({ [slice]: { ...(prev[slice] || {}), token, loading: true, error: "" } }));
    const r = await call("GET", withCompany(typeof pathOverride === "string" ? pathOverride : path));
    update((prev) => {
      const cur = prev[slice] || {};
      if (cur.token !== token) return {};
      return { [slice]: r.status === 200
        ? { ...cur, loading: false, error: "", loadedFor: companyKey, data: r.json }
        : { ...cur, loading: false, error: r.json.error || failedText, loadedFor: companyKey, data: null } };
    });
  };
  // Reloads on a company switch, and when a write elsewhere marked the slice stale (crmMarkStale).
  useEffect(() => {
    if (!waitingForCompany && state.loadedFor !== companyKey) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyKey, waitingForCompany, state.loadedFor]);
  return { state, load, data: state.loadedFor === companyKey ? state.data : null, ready: state.loadedFor === companyKey };
}
// Rounds 5-6 (plan §2.7): Today, Renewals and Reports read what every other tab writes, and several of those writes
// mark nothing stale (Clients create, edit and archive; lead create; stage moves). So each also reloads on EVERY
// mount, and keeps showing the answer it has while it does (a load keeps `data`). useCrmSlice's own effect already
// loads a slice that is stale or another company's; this effect covers the one that is up to date, so a mount sends
// exactly one request.
export function useCrmSliceFresh(slice, path, failedText, props) {
  const result = useCrmSlice(slice, path, failedText, props);
  const { companyKey, waitingForCompany } = props;
  useEffect(() => {
    if (!waitingForCompany && result.state.loadedFor === companyKey) result.load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return result;
}

function Toolbar({ title, loading, onRefresh }) {
  return (
    <div className="contacts-toolbar">
      <p className="crm2-dialog-title"><strong>{title}</strong></p>
      <div className="contacts-filters">
        <button type="button" className="contacts-refresh" onClick={onRefresh} disabled={loading}><RefreshCw size={14} /> {L.refresh}</button>
      </div>
    </div>
  );
}

// The row's action, or null. "assign": nothing chosen yet; "start": a choice is saved (the waiting row);
// "retry": a failed or interrupted attempt, offered only while Odoo writes are on.
function rowAction(h, odooWrites) {
  if (RETRY_STATES.includes(h.state)) return odooWrites === "on" ? "retry" : null;
  if (!WAITING_STATES.includes(h.state)) return null;
  return h.waitingForSwitch || asId(h.projectManagerAccountId) ? "start" : "assign";
}
function actionLabel(action) {
  if (action === "retry") return L.retryHandover;
  if (action === "start") return L.startHandover;
  return L.assignPm;
}
// The PM is fixed once a project is on record (plan §2.7 step 3, PM_LOCKED); the server re-checks.
function pmLocked(h) {
  return Boolean(h.delivered) && (asId(h.odooProjectId) > 0 || Boolean(h.outcome && h.outcome.projectExists === true));
}
// A Workload person as one option line: the name, and why that person may not be usable in Odoo.
function personOption(p) {
  const note = p.link !== "linked" ? linkLabel(p.link) : p.odooUserInCompany === false ? L.notInCompany : "";
  return note ? `${p.name} · ${note}` : String(p.name || "");
}
// What the POST answered, as the notice over the queue.
function noticeFor(result) {
  if (result === "started") return L.handoverStartedNotice;
  if (result === "waiting") return L.handoverWaitingNotice;
  if (result === "already") return L.handoverAlreadyNotice;
  if (result === "refused" || result === "failed") return L.handoverRecordedNotice;
  return "";
}
// `done` grouped per client. The server may send client groups (like `clients`) or plain rows; both show.
function groupDone(done) {
  if (!Array.isArray(done)) return [];
  const groups = [];
  const byClient = new Map();
  for (const item of done) {
    if (!item || typeof item !== "object") continue;
    if (Array.isArray(item.engagements)) { groups.push({ key: `c${item.clientId}`, clientName: item.clientName, rows: item.engagements }); continue; }
    const key = item.clientId != null ? `c${item.clientId}` : `e${item.id}`;
    if (!byClient.has(key)) { const group = { key, clientName: item.clientName ?? null, rows: [] }; byClient.set(key, group); groups.push(group); }
    byClient.get(key).rows.push(item);
  }
  return groups;
}
// Round 8: the message for a done row's deliveryCheck, or "" (RETIRED shows as the tag instead).
function deliveryCheckText(check) {
  const code = check && typeof check === "object" ? check.code : null;
  if (code === "PROJECT_MISSING") return L.deliveryProjectMissing;
  if (code === "PROJECT_ARCHIVED") return L.deliveryProjectArchived;
  return "";
}

// What the last attempt left on the row: the outcome's message and facts, the PM and the attempts.
function HandoverDetail({ h, stillRunning, odooWrites }) {
  const o = h.outcome && typeof h.outcome === "object" ? h.outcome : null;
  // Ticket 1908: the "Odoo writes are off" outcome of a choice saved while they were off is stale once they are on.
  const staleSwitchNote = Boolean(o && o.code === "ODOO_WRITES_OFF" && odooWrites === "on");
  const tasks = o && o.tasks && typeof o.tasks === "object" ? o.tasks : null;
  const skipped = o && Array.isArray(o.skippedAssignees) ? o.skippedAssignees : [];
  const near = o && Array.isArray(o.candidates) ? o.candidates : [];
  const attempts = Number(h.attempts) || 0;
  const last = h.lastAttempt && typeof h.lastAttempt === "object" ? h.lastAttempt : null;
  const facts = [
    o && o.step ? L.handoverStep(o.step) : null,
    asId(h.odooProjectId) ? L.handoverProject(h.odooProjectId) : null,
    tasks ? L.handoverTasks(Number(tasks.created) || 0, Number(tasks.expected) || 0) : null,
    o && o.retrySafe === true && RETRY_STATES.includes(h.state) ? L.retrySafe : null,
  ].filter(Boolean);
  const who = [
    h.projectManagerName ? L.handoverPm(h.projectManagerName) : null,
    attempts > 0 ? L.handoverAttempts(attempts, crmWhen(last && (last.at || last.endedAt))) : null,
  ].filter(Boolean);
  if (!stillRunning && !(o && o.message && !staleSwitchNote) && !facts.length && !skipped.length && !near.length && !who.length) return null;
  return (
    <div className="crm2-queue-detail">
      {stillRunning && <p className="crm2-queue-running">{L.stillRunning}</p>}
      {o && o.message && !staleSwitchNote && <p className={`crm2-queue-outcome crm2-outcome-${h.state}`}>{o.message}</p>}
      {facts.length > 0 && <p className="crm2-sub">{facts.join(" · ")}</p>}
      {skipped.length > 0 && <p className="crm2-sub">{L.skippedAssignees(skipped.map((uid) => `#${uid}`).join(", "))}</p>}
      {near.length > 0 && <p className="crm2-sub">{L.nearCandidates(near.map((p) => (p && p.name) || `#${p && p.id}`).join(", "))}</p>}
      {who.length > 0 && <p className="crm2-sub">{who.join(" · ")}</p>}
    </div>
  );
}

// G7: live engagements (unsigned or active) whose handover is not done, grouped per client; then the handed-over
// rows (`done`). Route 13 (POST /integrations/crm/handovers/:id) runs from the row's dialog.
export function CrmHandoverQueue(props) {
  const { hub, update, withCompany, companyParam, call, canAssignPm, isAdmin } = props;
  const includeDone = Boolean(hub.handover && hub.handover.includeDone);
  const { state, load, data, ready } = useCrmSlice("handover", includeDone ? QUEUE_PATH_ALL : QUEUE_PATH, L.loadQueueFailed, props);
  const clients = (data && data.clients) || [];
  const done = groupDone(data && data.done);
  const odooWrites = data ? data.odooWrites : undefined;
  // The page's capability and the server's answer must both allow it; the server re-checks crmAssignPm anyway.
  const mayAssign = Boolean(canAssignPm && data && data.mayAssign === true);
  const setSlice = (patch) => update((prev) => {
    const cur = prev.handover || {};
    return { handover: { ...cur, ...(typeof patch === "function" ? patch(cur) : patch) } };
  });
  const dialog = state.dialog || null;
  const setDialog = (patch) => setSlice((cur) => ({ dialog: cur.dialog && { ...cur.dialog, ...patch } }));

  // ── polling ───────────────────────────────────────────────────────────────────────────────────
  const running = ready && clients.some((c) => (c.engagements || []).some((e) => e.handover && e.handover.state === "in_progress"));
  const pollSince = state.pollSince || null;
  useEffect(() => {
    if (!running) {
      if (pollSince && ready) setSlice({ pollSince: null });
      return undefined;
    }
    if (!pollSince) { setSlice({ pollSince: Date.now() }); return undefined; }
    if (state.loading) return undefined;
    const slow = Date.now() - pollSince >= POLL_FAST_FOR_MS;
    const timer = window.setTimeout(() => load(), slow ? POLL_SLOW_MS : POLL_FAST_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, ready, pollSince, state.loading, state.token]);
  const stillRunning = running && Boolean(pollSince) && Date.now() - pollSince >= POLL_FAST_FOR_MS;

  // ── the dialog ────────────────────────────────────────────────────────────────────────────────
  const findRow = (id) => {
    for (const c of clients) {
      const row = (c.engagements || []).find((e) => e.id === id);
      if (row) return { client: c, row };
    }
    return null;
  };
  // Workload's people, with their link state, for the PM select.
  const loadPeople = async (key) => {
    const r = await call("GET", withCompany("/integrations/crm/workload"));
    setSlice((cur) => (cur.dialog && cur.dialog.key === key
      ? { dialog: { ...cur.dialog, people: r.status === 200 ? (r.json.people || []) : [], peopleError: r.status === 200 ? "" : (r.json.error || L.loadWorkloadFailed) } }
      : {}));
  };
  // G10: this company's Odoo contacts whose name matches (the client's name unless the user typed another).
  const loadCandidates = async (key, id, q) => {
    const searchKey = `${key}|${Date.now()}|${Math.random()}`;
    setSlice((cur) => (cur.dialog && cur.dialog.key === key ? { dialog: { ...cur.dialog, searching: true, searchKey } } : {}));
    const query = String(q || "").trim();
    const r = await call("GET", withCompany(`${QUEUE_PATH}/${id}/partner-candidates${query ? `?q=${encodeURIComponent(query)}` : ""}`));
    setSlice((cur) => {
      const d = cur.dialog;
      if (!d || d.key !== key || d.searchKey !== searchKey) return {};
      const candidates = r.status === 200 ? r.json : null;
      // A saved link shows its contact's name once the list holds it.
      const picked = d.partner;
      const named = picked && picked.mode === "link" && !picked.name && candidates
        ? (candidates.partners || []).find((p) => p.id === picked.id) : null;
      return { dialog: { ...d, searching: false, candidates, candidatesError: r.status === 200 ? "" : (r.json.error || L.odooUnavailable),
        partner: named ? { ...picked, name: named.name } : picked } };
    });
  };
  // Pre-filled from what the handover saved (plan §2.12): the PM and the partner choice.
  const openDialog = (c, e, kind) => {
    const h = e.handover || {};
    const choice = h.partnerChoice && typeof h.partnerChoice === "object" ? h.partnerChoice : null;
    const partner = c.odooPartnerId ? null
      : choice && asId(choice.linkId) ? { mode: "link", id: asId(choice.linkId), name: "" }
        : choice && choice.create === true ? { mode: "create" } : null;
    const key = `${e.id}|${Date.now()}|${Math.random()}`;
    setSlice({ notice: "", dialog: { key, kind, id: e.id, pm: asId(h.projectManagerAccountId) ? String(asId(h.projectManagerAccountId)) : "",
      partner, confirmNear: Boolean(choice && choice.confirmNear === true), q: "", candidates: null, candidatesError: "", searching: false,
      searchKey: "", people: null, peopleError: "", busy: false, error: "" } });
    loadPeople(key);
    if (!c.odooPartnerId) loadCandidates(key, e.id, "");
  };
  // A write's answer replaces its row at once. A load already in flight asked before the write, so it is dropped
  // (a new token) and cannot put the old state back.
  const applyRow = (next) => setSlice((cur) => {
    if (!cur.data) return {};
    const swap = (list) => (Array.isArray(list) ? list.map((e) => (e && e.id === next.id ? { ...e, ...next } : e)) : list);
    const doneList = Array.isArray(cur.data.done)
      ? cur.data.done.map((item) => (item && Array.isArray(item.engagements) ? { ...item, engagements: swap(item.engagements) } : (item && item.id === next.id ? { ...item, ...next } : item)))
      : cur.data.done;
    return { token: `${cur.token || ""}|write`, loading: false,
      data: { ...cur.data, clients: (cur.data.clients || []).map((c) => ({ ...c, engagements: swap(c.engagements) })), done: doneList } };
  });
  const submit = async () => {
    const d = dialog; if (!d || d.busy) return;
    const found = findRow(d.id); if (!found) return;
    const { client: c, row: e } = found;
    const body = { version: e.version, projectManagerAccountId: Number(d.pm) };
    if (companyParam) body.companyId = Number(companyParam);
    // A linked client sends no partner: the server takes the stored link (plan §2.7 step 3).
    if (!c.odooPartnerId && d.partner) body.partner = d.partner.mode === "link" ? { linkId: d.partner.id } : (d.confirmNear ? { create: true, confirmNear: true } : { create: true });
    setDialog({ busy: true, error: "" });
    const r = await call("POST", `${QUEUE_PATH}/${e.id}`, body);
    if (r.status === 200 || r.status === 202) {
      if (r.json.engagement && r.json.engagement.id === e.id) applyRow(r.json.engagement);
      setSlice((cur) => ({ dialog: null, notice: noticeFor(r.json.result), pollSince: r.status === 202 ? Date.now() : cur.pollSince }));
      crmMarkStale(update, ["workload", "eng", "clients"]);
      // 202: the attempt runs on the server; the polling above reads its outcome.
      if (r.status !== 202) load();
      return;
    }
    setDialog({ busy: false, error: r.json.error || L.handoverSendFailed });
    // A newer version, or an attempt already running: reload so the row shows it.
    if (r.status === 409) load();
  };
  const search = () => { if (dialog) loadCandidates(dialog.key, dialog.id, dialog.q); };
  const showAll = () => { setSlice({ includeDone: true }); load(QUEUE_PATH_ALL); };

  // ── round 8: retire a done row's delivery row (the exact Administrator; the server decides again) ──────
  const retire = state.retire || null;
  const setRetire = (patch) => setSlice((cur) => ({ retire: cur.retire && { ...cur.retire, ...patch } }));
  const submitRetire = async () => {
    const d = retire; if (!d || d.busy) return;
    const reason = String(d.reason || "").trim(); if (!reason) return;
    setRetire({ busy: true, error: "" });
    const r = await call("POST", `/integrations/crm/delivery-rows/${d.rowId}/retire`, { reason });
    if (r.status === 200) {
      setSlice({ retire: null, notice: L.deliveryRetiredTag });
      load();
      return;
    }
    setRetire({ busy: false, error: r.json.error || CRM_ERRORS.SAVE_FAILED });
    // The row changed meanwhile (already retired, or its project is back): reload so it shows that.
    if (r.status === 409) load();
  };
  const retirePanel = (g, e) => (
    <div className="crm2-panel crm2-dialog" role="dialog" aria-label={L.retireDeliveryRow}>
      <p className="crm2-dialog-title"><strong>{g.clientName || ""}</strong> · {e.serviceName || L.serviceMissing}</p>
      <label className="modal-label">{L.lostReason}
        <input className="crm-form-input" value={retire.reason} maxLength={200} disabled={retire.busy} onChange={(ev) => setRetire({ reason: ev.target.value, error: "" })} autoFocus />
      </label>
      {retire.error && <div className="crm2-error" role="alert">{retire.error}</div>}
      <div className="crm2-actions">
        <button type="button" className="contacts-refresh" onClick={() => setSlice({ retire: null })} disabled={retire.busy}>{L.cancel}</button>
        <button type="button" className="primary-action" onClick={submitRetire} disabled={retire.busy || !String(retire.reason || "").trim()}>{L.retireDeliveryRow}</button>
      </div>
    </div>
  );

  const dialogPanel = (c, e) => {
    const d = dialog;
    const h = e.handover || {};
    const locked = pmLocked(h);
    const people = d.people;
    const savedPm = asId(h.projectManagerAccountId);
    const savedMissing = savedPm > 0 && Array.isArray(people) && !people.some((p) => Number(p.accountId) === savedPm);
    const cand = d.candidates;
    const partners = cand && Array.isArray(cand.partners) ? cand.partners : [];
    const exact = partners.some((p) => p.match === "exact");
    // Near matches from the picker; while Odoo could not be searched, the ones the last attempt recorded.
    const nearList = cand && cand.available !== false ? partners.filter((p) => p.match === "near")
      : (h.outcome && Array.isArray(h.outcome.candidates) ? h.outcome.candidates : []);
    const creating = Boolean(d.partner && d.partner.mode === "create");
    const partnerReady = Boolean(c.odooPartnerId)
      || Boolean(d.partner && d.partner.mode === "link" && asId(d.partner.id))
      || (creating && !exact && (!nearList.length || d.confirmNear === true));
    const canSubmit = !d.busy && asId(d.pm) > 0 && partnerReady;
    const title = actionLabel(d.kind);
    return (
      <div className="crm2-panel crm2-dialog crm2-handover-dialog" role="dialog" aria-label={title}>
        <p className="crm2-dialog-title"><strong>{c.clientName}</strong> · {e.serviceName || L.serviceMissing}</p>
        <label className="modal-label">{L.handoverPmLabel}
          <select className="crm-form-input" value={d.pm} disabled={locked || d.busy || people === null} onChange={(ev) => setDialog({ pm: ev.target.value, error: "" })}>
            <option value="">{people === null ? L.loading : L.choosePm}</option>
            {savedMissing && <option value={String(savedPm)}>{h.projectManagerName || `#${savedPm}`}</option>}
            {(people || []).map((p) => <option key={p.accountId} value={String(p.accountId)}>{personOption(p)}</option>)}
          </select>
        </label>
        {locked && <p className="crm2-hint">{L.pmLocked}</p>}
        {d.peopleError && <p className="crm2-hint crm2-warn">{d.peopleError}</p>}
        {Array.isArray(people) && !people.length && !d.peopleError && <p className="crm2-hint">{L.workloadPoolEmpty}</p>}

        <p className="crm2-dialog-title crm2-handover-section"><strong>{L.handoverOdooClient}</strong></p>
        {c.odooPartnerId ? (
          <p className="crm2-hint"><Link2 size={13} /> {L.linkedOdooContact(c.odooPartnerId)}</p>
        ) : (
          <>
            <div className="crm2-handover-search">
              <input className="crm-form-input" value={d.q} maxLength={160} placeholder={c.clientName || ""} aria-label={L.partnerSearch}
                onChange={(ev) => setDialog({ q: ev.target.value })}
                onKeyDown={(ev) => { if (ev.key === "Enter") { ev.preventDefault(); search(); } }} />
              <button type="button" className="contacts-refresh" onClick={search} disabled={d.searching || d.busy}>{L.partnerSearch}</button>
            </div>
            {d.searching && <p className="crm2-hint">{L.searching}</p>}
            {d.candidatesError && <p className="crm2-hint crm2-warn">{d.candidatesError}</p>}
            {cand && cand.available === false && <p className="crm2-hint">{L.odooUnavailable}</p>}
            {cand && cand.truncated === true && <p className="crm2-hint">{L.partnerTruncated}</p>}
            {cand && cand.available !== false && !partners.length && <p className="crm2-hint">{L.partnerNone}</p>}
            {partners.length > 0 && (
              <ul className="crm2-matches crm2-lookup">
                {partners.map((p) => (
                  <li key={p.id} data-partner={p.id}>
                    {p.match === "exact" && <strong>{L.existsInOdoo}</strong>}
                    {p.match === "near" && <strong>{L.similarInOdoo}</strong>}
                    <span>{p.name}</span>
                    {p.active === false && <em className="crm2-muted">{L.archived}</em>}
                    {p.linkable === true ? (
                      <button type="button" className="link-btn" disabled={d.busy} onClick={() => setDialog({ partner: { mode: "link", id: p.id, name: p.name }, error: "" })}><Link2 size={13} /> {L.linkThisOdoo}</button>
                    ) : (
                      <em className="crm2-muted">{p.linkedClientId ? L.linkedToClient : L.partnerNotLinkable}</em>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <div className="crm2-pills" role="group">
              <button type="button" className={`crm2-pill${creating ? " on" : ""}`} aria-pressed={creating} disabled={exact || d.busy}
                onClick={() => setDialog({ partner: { mode: "create" }, error: "" })}>{L.createInOdoo}</button>
            </div>
            {exact && <p className="crm2-hint crm2-warn">{L.createBlockedExact}</p>}
            {d.partner && d.partner.mode === "link" && <p className="crm2-hint"><Link2 size={13} /> {L.partnerChosen(d.partner.name || `#${d.partner.id}`)}</p>}
            {creating && (nearList.length > 0 || d.confirmNear === true) && (
              <>
                {nearList.length > 0 && <p className="crm2-hint">{L.nearCandidates(nearList.map((p) => (p && p.name) || `#${p && p.id}`).join(", "))}</p>}
                <label className="crm2-inline-check crm2-near-confirm">
                  <input type="checkbox" checked={d.confirmNear === true} onChange={(ev) => setDialog({ confirmNear: ev.target.checked })} /> {L.nearMatchConfirm}
                </label>
              </>
            )}
          </>
        )}
        {d.error && <div className="crm2-error" role="alert">{d.error}</div>}
        <div className="crm2-actions">
          <button type="button" className="contacts-refresh" onClick={() => setSlice({ dialog: null })} disabled={d.busy}>{L.cancel}</button>
          <button type="button" className="primary-action" onClick={submit} disabled={!canSubmit}>{odooWrites === "on" ? (d.kind === "retry" ? L.retryHandover : L.startHandover) : L.save}</button>
        </div>
      </div>
    );
  };

  return (
    <>
      <Toolbar title={L.queueTitle} loading={state.loading} onRefresh={() => load()} />
      {ready && data && odooWrites === "off" && <div className="crm2-banner" role="status">{L.handoverSwitchOff}</div>}
      {state.notice && <div className="crm2-notice" role="status">{state.notice}</div>}
      {state.error && <div className="crm2-error" role="alert">{state.error}</div>}
      {!ready && <div className="contacts-empty">{L.loading}</div>}
      {ready && data && !clients.length && <div className="contacts-empty">{L.queueEmpty}</div>}
      {clients.length > 0 && (
        <div className="crm2-queue">
          {clients.map((c) => (
            <div key={c.clientId} className="crm2-panel crm2-queue-client" data-client={c.clientId}>
              <p className="crm2-dialog-title">
                <strong>{c.clientName}</strong>
                {c.clientDubai && <span className="crm2-tag"><MapPin size={11} /> {L.dubaiTag}</span>}
                <span className="crm2-tag">{c.odooPartnerId ? L.linkedOdoo : L.notLinked}</span>
              </p>
              {(c.engagements || []).map((e) => {
                const h = e.handover || {};
                const action = mayAssign ? rowAction(h, odooWrites) : null;
                return (
                  <React.Fragment key={e.id}>
                    <div className="crm2-queue-row" data-engagement={e.id} data-handover={h.state}>
                      <span className="crm2-eng-cell"><strong>{e.serviceName || L.serviceMissing}</strong>{e.family && <span className="crm2-sub">{familyLabel(e.family)}</span>}</span>
                      <span className="crm2-eng-cell">
                        <span><span className={`crm2-tag crm2-tag-flush crm2-tag-${e.type}`}>{typeLabel(e.type)}</span></span>
                        <span className="crm2-sub">{engagementTermText(e)}</span>
                      </span>
                      <span><span className={`crm2-tag crm2-tag-flush crm2-eng-state crm2-state-${e.state}`}>{engagementStateLabel(e.state)}</span></span>
                      <span className="crm2-eng-cell">
                        {queueStateLabel(h)}
                        {h.waitingForSwitch === true && odooWrites !== "on" && <span className="crm2-tag crm2-tag-flush crm2-tag-wait">{L.waitingForSwitch}</span>}
                        <span className="crm2-sub">{crmDay(h.queuedAt)} · {h.queuedBy === "sign" ? L.queuedBySign : h.queuedBy === "renew" ? L.queuedByRenew : L.queuedByStartWork}</span>
                      </span>
                      <span className="lost-actions crm2-queue-acts">
                        {action && (
                          <button type="button" className="link-btn" disabled={Boolean(dialog && dialog.busy)} onClick={() => openDialog(c, e, action)}>{actionLabel(action)}</button>
                        )}
                      </span>
                      <HandoverDetail h={h} odooWrites={odooWrites} stillRunning={stillRunning && h.state === "in_progress"} />
                    </div>
                    {dialog && dialog.id === e.id && dialogPanel(c, e)}
                  </React.Fragment>
                );
              })}
            </div>
          ))}
        </div>
      )}
      {ready && data && Array.isArray(data.done) && (
        <div className="crm2-panel crm2-done" data-done={includeDone ? "all" : "recent"}>
          <div className="crm2-done-head">
            <p className="crm2-dialog-title"><strong>{L.handedOver}</strong></p>
            {!includeDone && <button type="button" className="link-btn" onClick={showAll} disabled={state.loading}>{L.showAllHandedOver}</button>}
          </div>
          {!done.length && <p className="crm2-hint">{includeDone ? L.handedOverNone : L.handedOverRecentNone}</p>}
          {done.map((g) => g.rows.map((e) => {
            const h = e.handover || {};
            const last = h.lastAttempt && typeof h.lastAttempt === "object" ? h.lastAttempt : null;
            // Round 8: the delivery row's state (read-only) and what was last found about its Odoo project.
            const deliveryRow = e.deliveryRow && typeof e.deliveryRow === "object" ? e.deliveryRow : null;
            const checkText = deliveryCheckText(e.deliveryCheck);
            const retired = Boolean(deliveryRow && deliveryRow.retired === true) || (e.deliveryCheck && e.deliveryCheck.code === "RETIRED");
            const mayRetire = Boolean(isAdmin && deliveryRow && !retired && asId(deliveryRow.projectId) > 0);
            const retiring = Boolean(retire && retire.engagementId === e.id);
            return (
              <React.Fragment key={e.id}>
                <div className="crm2-queue-row crm2-done-row" data-engagement={e.id} data-handover={h.state}>
                  <span className="crm2-eng-cell"><strong>{g.clientName || ""}</strong><span className="crm2-sub">{e.serviceName || L.serviceMissing}</span></span>
                  <span className="crm2-eng-cell">
                    <span><span className={`crm2-tag crm2-tag-flush crm2-tag-${e.type}`}>{typeLabel(e.type)}</span></span>
                    <span className="crm2-sub">{engagementTermText(e)}</span>
                  </span>
                  <span><span className={`crm2-tag crm2-tag-flush crm2-eng-state crm2-state-${e.state}`}>{engagementStateLabel(e.state)}</span></span>
                  <span className="crm2-eng-cell">
                    {handoverStateLabel(h.state)}
                    {asId(h.odooProjectId) > 0 && <span className="crm2-sub">{L.handoverProject(h.odooProjectId)}</span>}
                  </span>
                  <span className="crm2-eng-cell">
                    {h.projectManagerName ? L.handoverPm(h.projectManagerName) : ""}
                    <span className="crm2-sub">{crmWhen((h.outcome && h.outcome.at) || (last && (last.endedAt || last.at)))}</span>
                  </span>
                  {(retired || checkText || mayRetire) && (
                    <div className="crm2-queue-detail" data-delivery-check={(e.deliveryCheck && e.deliveryCheck.code) || ""}>
                      {retired && <span><span className="crm2-tag crm2-tag-flush">{L.deliveryRetiredTag}</span></span>}
                      {!retired && checkText && <p className="crm2-queue-outcome">{checkText}</p>}
                      {mayRetire && !retiring && (
                        <span><button type="button" className="link-btn" onClick={() => setSlice({ retire: { engagementId: e.id, rowId: deliveryRow.id, reason: "", busy: false, error: "" } })}>{L.retireDeliveryRow}</button></span>
                      )}
                    </div>
                  )}
                </div>
                {retiring && retirePanel(g, e)}
              </React.Fragment>
            );
          }))}
        </div>
      )}
    </>
  );
}

// Why a person has no count: the link state, never a 0 (a 0 is only ever a completed read that found nothing).
function linkLabel(link) {
  if (link === "not_linked") return L.linkNotLinked;
  if (link === "ambiguous") return L.linkAmbiguous;
  if (link === "no_email") return L.linkNoEmail;
  return L.linkUnavailable; // "unavailable", or linked while Odoo could not be read
}
const isCount = (value) => typeof value === "number" && Number.isFinite(value);

// G8: open Odoo work of each person who can be a Project Manager in this company. Counts only (Q52).
export function CrmWorkload(props) {
  const { state, load, data, ready } = useCrmSlice("workload", "/integrations/crm/workload", L.loadWorkloadFailed, props);
  const odoo = (data && data.odoo) || {};
  const people = (data && data.people) || [];
  const truncated = Boolean(odoo.truncated);
  // Once a read hit its limit (tasks or projects: the server flags either), every count is a lower bound.
  const cell = (p, value) => (isCount(value) ? (truncated ? L.workloadTruncated(value) : String(value)) : linkLabel(p.link));
  return (
    <>
      <Toolbar title={L.tabWorkload} loading={state.loading} onRefresh={() => load()} />
      <p className="crm2-hint">{L.workloadHint}</p>
      {state.error && <div className="crm2-error" role="alert">{state.error}</div>}
      {ready && data && odoo.available === false && (
        <div className="crm2-error" role="alert">{odoo.code === "ODOO_COMPANY_NOT_VISIBLE" ? L.workloadCompanyNotVisible : L.workloadOdooDown}</div>
      )}
      {!ready && <div className="contacts-empty">{L.loading}</div>}
      {ready && data && data.poolEmpty && <div className="contacts-empty">{L.workloadPoolEmpty}</div>}
      {people.length > 0 && (
        <div className="lost-table crm2-workload">
          <div className="lost-table-head">
            <span>{L.colPerson}</span><span>{L.colOpenTasks}</span><span>{L.colDueThisMonth}</span><span>{L.colOverdue}</span><span>{L.colOwnedProjects}</span>
          </div>
          {people.map((p) => {
            const counts = [p.openTasks, p.dueByMonthEnd, p.overdue, p.ownedProjects];
            return (
              <div key={p.accountId} className="lost-table-row" data-account={p.accountId} data-link={p.link}>
                <span className="lost-client">
                  {p.name}
                  {p.link === "linked" && p.odooUserInCompany === false && <span className="crm2-tag">{L.notInCompany}</span>}
                </span>
                {counts.every((value) => !isCount(value)) ? (
                  <span className="crm2-workload-na">{linkLabel(p.link)}</span>
                ) : (
                  <>
                    <span>{cell(p, p.openTasks)}</span>
                    <span>{cell(p, p.dueByMonthEnd)}</span>
                    <span>{cell(p, p.overdue)}</span>
                    <span>{cell(p, p.ownedProjects)}</span>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
