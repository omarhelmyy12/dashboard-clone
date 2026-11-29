// NEW CRM, rounds 5 and 6 — the Today digest (G5), Reports with its Dubai section (G6), and the Renewals summary
// that G4 answers with.
//
// PURE FIGURES, THEN A HANDLER FACTORY. Every figure is computed here, on the server, from the written definitions
// (plan §2.6). The same definitions are the text the page shows under each figure (CRM_REPORT_DEFINITIONS in the
// shared vocabulary), so a change to one is a change to both. The page draws what it is sent and works out no figure
// of its own. The handlers are registered literally by the main server file (the Settings guard census parses that
// file alone); everything they need arrives in `ctx`.
//
// LOCAL STATE ONLY. The one input is the CRM store (ctx.records), one company per request. The delivery rows of the
// retainers set up before the CRM are never read (Q7), nothing here reaches Odoo, and nothing here writes. This module
// imports only the pure core, the shared money functions and the vocabulary: no file system, no network, and not the
// main server file.
//
// LEFT OUT OF FIGURES (round 8). crmFiguresInput is the first step of crmTodayDigest and crmReport: a client the
// Administrator marked "Leave out of figures" (excludeFromFigures === true), with its opportunities and engagements,
// is in no Today figure and no Reports panel (the Dubai section included). crmRenewalSummary is not filtered.
//
// MONEY. Amounts are summed only by pipelineTotals (shared/crm-money.mjs): annualised in their own currency and
// converted once, on the sum, at today's Administrator rate, for every period. Nothing is summed across currencies
// without a rate. A ratio is integer basis points in BigInt, taken on total ?? (aed === 0 ? egp : null), so it is never
// taken across currencies without a rate either. Lapsed retainers are never summed with lost opportunities, and no field
// holds their sum (operator decision). The Dubai section is in AED with any LE part beside it, never converted: its
// totals come from pipelineTotals with no rate.

import { CRM_LOST_REASONS, CRM_LAPSE_REASONS, CRM_TODAY_DIGEST, CRM_REVENUE_SOURCES } from "../shared/crm-vocabulary.mjs";
import { pipelineTotals } from "../shared/crm-money.mjs";
import {
  CRM_SIGNED_STATES, CRM_LIVE_STATES, CRM_STALL_DAYS, CRM_STAGE_KEYS,
  crmToday, crmDateOf, crmAddDays, daysInStage, engagementDerived, engagementTermDates, engagementsByOpportunity,
  followUpDue, crmClientStatus, crmEngagementRunning, renewalBelowFloor, renewalSettingsOrDefaults,
} from "./crm-core.mjs";

const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const positive = (v) => Number.isSafeInteger(v) && v > 0;
const recordsOf = (records) => (Array.isArray(records) ? records : []).filter(isObject);
const timeOf = (iso) => { const t = typeof iso === "string" ? Date.parse(iso) : NaN; return Number.isFinite(t) ? t : null; };
const dayOrToday = (today, nowMs) => (typeof today === "string" && today ? today : crmToday(nowMs));
// { count, totals } for a list of records carrying `sale`.
const figure = (list, exchangeRate) => ({ count: list.length, totals: pipelineTotals(list, exchangeRate) });
const groupBy = (list, keyOf) => {
  const map = new Map();
  for (const item of list) { const key = keyOf(item); if (!map.has(key)) map.set(key, []); map.get(key).push(item); }
  return map;
};
// Open pipeline: not lost, and its non-cancelled engagement (if any) is not signed. The board's `open` filter
// without the family and search filters (a provisional engagement is still open).
const isOpenOpportunity = (o, byOpportunity) => !o.lost && !CRM_SIGNED_STATES.includes(byOpportunity.get(o.id)?.state);
const activeRecurring = (e) => e.state === "active" && e.sale?.type === "recurring";

// ── Left out of figures ────────────────────────────────────────────────────────────────────────────────
// A new array: the store without every client whose excludeFromFigures === true, and without every opportunity and
// engagement whose clientId is such a client (record ids are one sequence, so an id names one record). Every other
// record is kept, uncopied and unchanged.
export function crmFiguresInput(records) {
  const all = recordsOf(records);
  const left = new Set(all.filter((r) => r.kind === "client" && r.excludeFromFigures === true).map((r) => r.id));
  return all.filter((r) => !(r.kind === "client" && r.excludeFromFigures === true)
    && !((r.kind === "opportunity" || r.kind === "engagement") && left.has(r.clientId)));
}

// ── Windows and ratios ─────────────────────────────────────────────────────────────────────────────────
// The report window: the 365 Cairo calendar days ending `today`, inclusive.
export function crmReportWindow(today) {
  return { from: crmAddDays(today, -364), to: today };
}
const inWindow = (day, window) => typeof day === "string" && Boolean(window?.from) && day >= window.from && day <= window.to;

const toBig = (v) => (typeof v === "bigint" ? v : typeof v === "number" && Number.isSafeInteger(v) ? BigInt(v)
  : typeof v === "string" && /^-?\d+$/.test(v) ? BigInt(v) : null);
// numerator × 10000 / denominator, truncated, in BigInt; null when either side is missing or the denominator is not
// above zero.
export function ratioBp(numerator, denominator) {
  const n = toBig(numerator); const d = toBig(denominator);
  if (n === null || d === null || d <= 0n) return null;
  return Number((n * 10000n) / d);
}
// The one value a ratio may use from a totals object: the converted total, or the LE sum when there is no AED at all.
export function ratioValue(totals) {
  if (!isObject(totals)) return null;
  return totals.total ?? (String(totals.aed) === "0" ? totals.egp : null);
}

// ── Renewals summary (G4) ──────────────────────────────────────────────────────────────────────────────
// Takes the company's engagements (stored records; the public shape with a flat type/basis/amount/currency is
// accepted too). Overdue: an active recurring term past its end. Notice window: renewalDue (inside the notice, not
// overdue). Watching: active recurring, neither. Value at renewal: overdue plus notice window.
const asRecord = (e) => (isObject(e.sale) ? e : { ...e, sale: { type: e.type, basis: e.basis, amount: e.amount, currency: e.currency } });
export function crmRenewalSummary(engagements, { today = null, nowMs = Date.now(), exchangeRate = null, companyId = null } = {}) {
  const day = dayOrToday(today, nowMs);
  const list = recordsOf(engagements)
    .filter((e) => (e.kind === undefined || e.kind === "engagement") && (companyId === null || e.companyId === companyId))
    .map(asRecord)
    .filter(activeRecurring)
    .map((e) => ({ e, d: engagementDerived(e, day, nowMs) }));
  const overdue = list.filter(({ d }) => d.overdue).map(({ e }) => e);
  const noticeWindow = list.filter(({ d }) => d.renewalDue).map(({ e }) => e);
  const watching = list.filter(({ d }) => d.termEnd !== null && !d.overdue && !d.renewalDue).map(({ e }) => e);
  return {
    overdue: figure(overdue, exchangeRate),
    noticeWindow: figure(noticeWindow, exchangeRate),
    watching: figure(watching, exchangeRate),
    valueAtRenewal: pipelineTotals([...overdue, ...noticeWindow], exchangeRate),
  };
}

// ── Today (G5) ─────────────────────────────────────────────────────────────────────────────────────────
// Current-state counts (Q32), never a snapshot. Answers { stats, digest }:
//   stats.recurringUnderContract  recurring engagements in state active, overdue ones included
//   stats.unsignedExposure        provisional engagements (G4's formula)
//   stats.upForRenewal            active recurring terms that are due or overdue
//   stats.openPipeline            opportunities not lost whose non-cancelled engagement is not signed
//   digest                        CRM_TODAY_DIGEST's rows in order: overdue, notice_window (due), unsigned
//                                 (provisional), stalled (open, more than CRM_STALL_DAYS in the stage), follow_up_due
export function crmTodayDigest(records, { companyId, today = null, nowMs = Date.now(), exchangeRate = null } = {}) {
  const day = dayOrToday(today, nowMs);
  const all = crmFiguresInput(records);
  const engagements = all.filter((r) => r.kind === "engagement" && r.companyId === companyId);
  const opportunities = all.filter((r) => r.kind === "opportunity" && r.companyId === companyId);
  const byOpportunity = engagementsByOpportunity(all);
  const recurring = engagements.filter(activeRecurring).map((e) => ({ e, d: engagementDerived(e, day, nowMs) }));
  const overdue = recurring.filter(({ d }) => d.overdue).map(({ e }) => e);
  const due = recurring.filter(({ d }) => d.renewalDue).map(({ e }) => e);
  const provisional = engagements.filter((e) => e.state === "provisional");
  const open = opportunities.filter((o) => isOpenOpportunity(o, byOpportunity));
  const counts = {
    overdue: overdue.length,
    notice_window: due.length,
    unsigned: provisional.length,
    stalled: open.filter((o) => daysInStage(o.history, nowMs) > CRM_STALL_DAYS).length,
    follow_up_due: engagements.filter((e) => followUpDue(e, all)).length,
  };
  return {
    stats: {
      recurringUnderContract: figure(recurring.map(({ e }) => e), exchangeRate),
      unsignedExposure: figure(provisional, exchangeRate),
      upForRenewal: figure([...overdue, ...due], exchangeRate),
      openPipeline: figure(open, exchangeRate),
    },
    digest: CRM_TODAY_DIGEST.map((row) => ({ key: row.key, count: counts[row.key] ?? 0, tab: row.tab })),
  };
}

// ── Revenue mix ────────────────────────────────────────────────────────────────────────────────────────
// Running at T: start ≤ T < end, where start = workStartedAt ?? signedAt and end = lapse.at ?? completedAt ??
// renewal.renewedAt ?? cancelled.at ?? ∞ (a closed engagement with none of those stamps ends at its last update).
function runningAt(e, t) {
  const start = timeOf(e.workStartedAt) ?? timeOf(e.signedAt);
  if (start === null || t < start) return false;
  const end = timeOf(e.lapse?.at) ?? timeOf(e.completedAt) ?? timeOf(e.renewal?.renewedAt) ?? timeOf(e.cancelled?.at)
    ?? (CRM_LIVE_STATES.includes(e.state) ? null : timeOf(e.updatedAt));
  return end === null || t < end;
}
function lapsedBefore(e, t) {
  if (e.state !== "lapsed") return false;
  const at = timeOf(e.lapse?.at) ?? timeOf(e.updatedAt);
  return at !== null && at < t;
}
// Exactly one category per engagement, in this order: renewal (it has a previousTermId); unattributed (no
// opportunity found); new_client (the opportunity's existingAtCreation is false); reactivation (the client had an
// engagement lapsed before the opportunity was created, and no other engagement of the client was running then);
// expansion (everything else).
function categoryOf(e, opportunityById, clientEngagements) {
  if (positive(e.previousTermId)) return "renewal";
  const o = e.opportunityId === null || e.opportunityId === undefined ? null : opportunityById.get(e.opportunityId) || null;
  if (!o) return "unattributed";
  if (o.existingAtCreation === false) return "new_client";
  const t = timeOf(o.createdAt);
  const others = clientEngagements.filter((x) => x !== e && x.id !== e.id);
  if (t !== null && others.some((x) => lapsedBefore(x, t)) && !others.some((x) => runningAt(x, t))) return "reactivation";
  return "expansion";
}
// One engagement's category, looked up in `records` (the store).
export function revenueCategory(e, records) {
  const all = recordsOf(records);
  const opportunityById = new Map(all.filter((r) => r.kind === "opportunity").map((r) => [r.id, r]));
  return categoryOf(e, opportunityById, all.filter((r) => r.kind === "engagement" && r.clientId === e?.clientId));
}

// ── The Dubai section ──────────────────────────────────────────────────────────────────────────────────
// The company's clients with dubai === true and archived === false, each in one group, from its engagements
// (cancelled ones ignored): current (at least one running engagement, provisional or active); former (nothing
// running, and a completed, lapsed or renewed engagement); prospective (nothing running and nothing ever signed:
// only opportunities, only cancelled work, or nothing). Each client also carries its Clients-tab status key, which
// is NOT the group (a one-off completed long ago is "project" there and "former" here).
// Per client: runningServices (running engagements), recurring (its active recurring value), openPipeline (its open
// opportunities), billedInEgp (running work billed in LE). Stats: the four Today figures plus the value signed in the
// window, Dubai clients only. Every totals object here has no rate: AED and LE stay apart, never converted.
export function crmDubaiSection(records, { companyId, today = null, nowMs = Date.now(), window = null } = {}) {
  const day = dayOrToday(today, nowMs);
  const span = isObject(window) && typeof window.from === "string" ? window : crmReportWindow(day);
  const all = recordsOf(records);
  const clients = all.filter((r) => r.kind === "client" && r.companyId === companyId && r.dubai === true && r.archived === false);
  const ids = new Set(clients.map((c) => c.id));
  const engagements = all.filter((r) => r.kind === "engagement" && r.companyId === companyId && ids.has(r.clientId));
  const opportunities = all.filter((r) => r.kind === "opportunity" && r.companyId === companyId && ids.has(r.clientId));
  const byOpportunity = engagementsByOpportunity(all);
  const byClient = groupBy(engagements, (e) => e.clientId);
  const open = opportunities.filter((o) => isOpenOpportunity(o, byOpportunity));
  const openByClient = groupBy(open, (o) => o.clientId);
  const rows = clients.map((c) => {
    const own = byClient.get(c.id) || [];
    const kept = own.filter((e) => e.state !== "cancelled");
    const running = crmEngagementRunning(kept);
    const group = running.length ? "current" : kept.some((e) => CRM_SIGNED_STATES.includes(e.state)) ? "former" : "prospective";
    return {
      id: c.id, name: c.name, status: crmClientStatus(own, day), group, runningServices: running.length,
      recurring: pipelineTotals(kept.filter(activeRecurring), null),
      openPipeline: pipelineTotals(openByClient.get(c.id) || [], null),
      billedInEgp: running.some((e) => e.sale?.currency === "EGP"),
    };
  }).sort((a, b) => String(a.name).localeCompare(String(b.name)) || a.id - b.id);
  const recurring = engagements.filter(activeRecurring).map((e) => ({ e, d: engagementDerived(e, day, nowMs) }));
  return {
    clients: rows,
    counts: {
      current: rows.filter((r) => r.group === "current").length,
      prospective: rows.filter((r) => r.group === "prospective").length,
      former: rows.filter((r) => r.group === "former").length,
    },
    stats: {
      recurringUnderContract: figure(recurring.map(({ e }) => e), null),
      openPipeline: figure(open, null),
      unsignedExposure: figure(engagements.filter((e) => e.state === "provisional"), null),
      upForRenewal: figure(recurring.filter(({ d }) => d.overdue || d.renewalDue).map(({ e }) => e), null),
      signedInWindow: figure(engagements.filter((e) => e.state !== "cancelled" && inWindow(crmDateOf(e.signedAt), span)), null),
    },
  };
}

// ── Reports (G6) ───────────────────────────────────────────────────────────────────────────────────────
// The whole G6 answer for one company:
//   { companyId, today, window, exchangeRate, floorPercent, revenueMix, lost, lapsed, funnel, renewals,
//     servicesPerClient, dubai }
// `floorPercent` (or `settings`, the renewal settings in force) is the CURRENT floor: it is used only for a renewal
// whose old term has no stored review.
export function crmReport(records, { companyId, today = null, nowMs = Date.now(), exchangeRate = null, floorPercent = null, settings = null } = {}) {
  const day = dayOrToday(today, nowMs);
  const window = crmReportWindow(day);
  const floor = renewalSettingsOrDefaults(isObject(settings) ? settings : { feeFloorPercent: floorPercent }).feeFloorPercent;
  const all = crmFiguresInput(records);
  const own = (kind) => all.filter((r) => r.kind === kind && r.companyId === companyId);
  const clients = own("client");
  const opportunities = own("opportunity");
  const engagements = own("engagement");
  const opportunityById = new Map(opportunities.map((o) => [o.id, o]));
  const engagementById = new Map(engagements.map((e) => [e.id, e]));
  const byClient = groupBy(engagements, (e) => e.clientId);
  const byOpportunity = engagementsByOpportunity(all);
  const inSpan = (iso) => inWindow(crmDateOf(iso), window);

  // Revenue mix: engagements not cancelled whose signedAt falls in the window, each in exactly one category.
  const buckets = new Map(CRM_REVENUE_SOURCES.map(({ key }) => [key, []]));
  let unattributed = 0;
  for (const e of engagements) {
    if (e.state === "cancelled" || !inSpan(e.signedAt)) continue;
    const category = categoryOf(e, opportunityById, byClient.get(e.clientId) || []);
    if (buckets.has(category)) buckets.get(category).push(e); else unattributed += 1;
  }
  const revenueMix = {};
  for (const { key } of CRM_REVENUE_SOURCES) revenueMix[key] = figure(buckets.get(key), exchangeRate);
  revenueMix.unattributed = unattributed;

  // Lost: opportunities still lost whose lost.at falls in the window, at their current sale, by reason (every key,
  // zeros kept). Lapsed: engagements in state lapsed whose lapse.at falls in the window, by reason (every key). Two
  // separate answers: nothing here adds one to the other.
  const lostList = opportunities.filter((o) => isObject(o.lost) && inSpan(o.lost.at));
  const lost = { ...figure(lostList, exchangeRate),
    byReason: CRM_LOST_REASONS.map(({ key }) => ({ reasonKey: key, ...figure(lostList.filter((o) => o.lost.reasonKey === key), exchangeRate) })) };
  const lapsedList = engagements.filter((e) => e.state === "lapsed" && isObject(e.lapse) && inSpan(e.lapse.at));
  const lapsed = { ...figure(lapsedList, exchangeRate),
    byReason: CRM_LAPSE_REASONS.map(({ key }) => ({ reasonKey: key, ...figure(lapsedList.filter((e) => e.lapse.reasonKey === key), exchangeRate) })) };

  // Funnel ("reached"): the opportunities created in the window. reached(stage) counts those whose highest stage,
  // over their history and their current stage, is at least that stage (so reached(new) is the cohort); signed
  // counts those with a non-cancelled engagement in a signed state. conversionBp is reached over the stage before.
  const stageIndex = new Map(CRM_STAGE_KEYS.map((key, i) => [key, i]));
  const cohort = opportunities.filter((o) => inSpan(o.createdAt));
  const highest = (o) => Math.max(stageIndex.get(o.stage) ?? 0,
    ...(Array.isArray(o.history) ? o.history : []).map((h) => stageIndex.get(h?.stage) ?? 0));
  const reached = CRM_STAGE_KEYS.map((key, i) => ({ key, reached: cohort.filter((o) => highest(o) >= i).length }));
  reached.push({ key: "signed", reached: cohort.filter((o) => CRM_SIGNED_STATES.includes(byOpportunity.get(o.id)?.state)).length });
  const funnel = { cohort: cohort.length,
    stages: reached.map((s, i) => ({ key: s.key, reached: s.reached, conversionBp: i === 0 ? null : ratioBp(s.reached, reached[i - 1].reached) })) };

  // Renewals. Pairs: next terms (not cancelled) signed in the window, each with the term it renewed (same basis and
  // currency, by construction). Uplift: the simple mean of each pair's truncated basis points. Below the floor: the
  // flag stored with the old term's review (the floor in force then); the current floor only when no review is
  // stored. Rate by value: renewed in the window over renewed plus lapsed in the window (terms still overdue are not
  // in it; overdueNow is shown beside it). Decided late: renewals and lapses decided (Cairo date) after the term end.
  const pairs = [];
  for (const next of engagements) {
    if (!positive(next.previousTermId) || next.state === "cancelled" || !inSpan(next.signedAt)) continue;
    const old = engagementById.get(next.previousTermId);
    if (!old || !positive(old.sale?.amount) || !positive(next.sale?.amount)) continue;
    if (old.sale.basis !== next.sale.basis || old.sale.currency !== next.sale.currency) continue;
    pairs.push({ old, next });
  }
  const upliftBps = pairs.map(({ old, next }) => Number((BigInt(next.sale.amount - old.sale.amount) * 10000n) / BigInt(old.sale.amount)));
  const belowFloor = pairs.filter(({ old, next }) => {
    const review = old.renewal?.review;
    return isObject(review) && typeof review.belowFloor === "boolean" ? review.belowFloor
      : renewalBelowFloor(next.sale.amount, old.sale.amount, floor);
  }).length;
  const renewedList = engagements.filter((e) => e.state === "renewed" && inSpan(e.renewal?.renewedAt));
  const decidedAfterEnd = (e, iso) => { const end = engagementTermDates(e).termEnd; const decided = crmDateOf(iso); return end !== null && decided !== null && decided > end; };
  const renewals = {
    averageUpliftBp: upliftBps.length ? Math.trunc(upliftBps.reduce((sum, bp) => sum + bp, 0) / upliftBps.length) : null,
    upliftPairs: pairs.length,
    belowFloor,
    renewed: figure(renewedList, exchangeRate),
    lapsed: figure(lapsedList, exchangeRate),
    rateBp: ratioBp(ratioValue(pipelineTotals(renewedList, exchangeRate)), ratioValue(pipelineTotals([...renewedList, ...lapsedList], exchangeRate))),
    decidedLate: renewedList.filter((e) => decidedAfterEnd(e, e.renewal.renewedAt)).length
      + lapsedList.filter((e) => decidedAfterEnd(e, e.lapse.at)).length,
    overdueNow: engagements.filter((e) => engagementDerived(e, day, nowMs).overdue).length,
  };

  // Services per client: clients not archived with at least one running engagement (provisional or active).
  const servicesPerClient = { clients: 0, one: 0, two: 0, three: 0, fourPlus: 0, averageX100: null };
  let runningTotal = 0;
  for (const c of clients) {
    if (c.archived) continue;
    const n = crmEngagementRunning(byClient.get(c.id) || []).length;
    if (!n) continue;
    servicesPerClient.clients += 1;
    runningTotal += n;
    if (n === 1) servicesPerClient.one += 1;
    else if (n === 2) servicesPerClient.two += 1;
    else if (n === 3) servicesPerClient.three += 1;
    else servicesPerClient.fourPlus += 1;
  }
  if (servicesPerClient.clients) servicesPerClient.averageX100 = Math.round((runningTotal * 100) / servicesPerClient.clients);

  return {
    companyId, today: day, window, exchangeRate: exchangeRate ?? null, floorPercent: floor,
    revenueMix, lost, lapsed, funnel, renewals, servicesPerClient,
    dubai: crmDubaiSection(all, { companyId, today: day, nowMs, window }),
  };
}

// ── The handlers (G5, G6) ──────────────────────────────────────────────────────────────────────────────
// Full CRM on the first line, then the company rule (ctx.company: the Administrator names a company of the pair;
// everyone else reads their own). Reads only: no await, no write, no audit entry.
export function createCrmReportHandlers(ctx) {
  const settingsInForce = () => renewalSettingsOrDefaults(typeof ctx.renewalSettings === "function" ? ctx.renewalSettings() : null);

  // G5 · GET /integrations/crm/today
  function today(req, res) {
    if (!ctx.accountCan(req.account, "crmFull")) return ctx.fail(res, 403, "CAPABILITY_DISABLED");
    const company = ctx.company(req, req.query?.companyId);
    if (!company.ok) return ctx.fail(res, company.status, company.code);
    const companyId = company.companyId;
    const nowMs = Date.now();
    const day = crmToday(nowMs);
    const exchangeRate = ctx.exchangeRatePublic();
    const { stats, digest } = crmTodayDigest(ctx.records(), { companyId, today: day, nowMs, exchangeRate });
    res.json({ companyId, today: day, exchangeRate, stats, digest });
  }

  // G6 · GET /integrations/crm/reports
  function reports(req, res) {
    if (!ctx.accountCan(req.account, "crmFull")) return ctx.fail(res, 403, "CAPABILITY_DISABLED");
    const company = ctx.company(req, req.query?.companyId);
    if (!company.ok) return ctx.fail(res, company.status, company.code);
    const nowMs = Date.now();
    res.json(crmReport(ctx.records(), { companyId: company.companyId, today: crmToday(nowMs), nowMs,
      exchangeRate: ctx.exchangeRatePublic(), settings: settingsInForce() }));
  }

  return Object.freeze({ today, reports });
}
