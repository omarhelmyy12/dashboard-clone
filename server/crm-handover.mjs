// NEW CRM, rounds 3 and 4b — the handover queue, Workload, the handover itself (route 13) and its partner picker.
//
// A HANDLER FACTORY, NOT A ROUTER. The main server file registers each handler with a literal app.<verb>("/path", …)
// call (plan §2.4, finding 1): docs/settings-guarded-set.mjs parses that file alone and must see every route the
// router holds. Everything this module needs arrives in `ctx` (CRM_ROUTE_CONTEXT, built there) and in the runner
// (server/crm-handover-run.mjs, built there from the same ctx); it imports only the pure core and the vocabulary.
//
// ODOO. The only way this module reaches Odoo is ctx.odoo, the CRM's read-only wrapper (search_read and read
// only, server/crm-core.mjs crmOdooMethodAllowed), and ctx.odooUid, the integration user's cached
// authentication. A Project Manager's Odoo user is found by EMAIL ONLY, never by display name, and nothing is
// cached between requests. Round 4b's Odoo WRITES are made by the background attempt in crm-handover-run.mjs, through
// ctx.odooWrite inside ctx.runHandoverScope; nothing in this file writes to Odoo.
//
// ROUTE 13 HAS NO AWAIT (plan r4 §2.7). Addressing the engagement, the claim decision, the in-memory client key, the
// local checks and the commit that claims the handover are one synchronous section, so two requests cannot both
// claim it: the second finds the first's attempt and answers HANDOVER_IN_PROGRESS. The attempt starts only after the
// 202 is sent, and is never awaited here.
//
// ROUND 8 · RETIRE A STALE DELIVERY ROW (the exact Administrator only; the wiring passes ctx.isAdministrator, so
// this file names no admin predicate of the server's). One Odoo READ of the row's project, through ctx.odoo, so it
// runs with the handover's Odoo writes off or on; the row's claim is held across it, so no handover attempt,
// /materialize or monthly run writes the row meanwhile. Only that row of engagements.json changes.

import { CRM_HANDOVER_OUTCOMES } from "../shared/crm-vocabulary.mjs";
import {
  CRM_LIVE_STATES, CRM_HANDOVER_DONE_STATES, CRM_WORKLOAD_TASK_LIMIT, CRM_HANDOVER_ATTEMPTS_KEPT,
  crmToday, engagementTermDates, crmPmEligible, crmLoginPattern, crmWorkloadCounts,
  classifyClientMatch, normalizeClientName, normalizeClientNameAsTyped, odooSearchToken, validateSearchQuery,
  crmHandoverView, crmHandoverDelivered, crmHandoverRefusalState, decideHandoverClaim,
  crmDeliveryProjectState, crmRetireDeliveryRow, crmDeliveryCheckRecord,
} from "./crm-core.mjs";

// project.project rows read per request: one more than is used, so an overflow is seen rather than hidden.
const WORKLOAD_PROJECT_LIMIT = 500;
// Odoo contacts one partner scan reads (plan r4 §2.8): one more than is used, so an overflow is seen.
export const CRM_PARTNER_SCAN_LIMIT = 50;
// The queue's handed-over list: the last 14 days unless ?includeDone=1.
const DONE_RECENT_DAYS = 14;
const OUTCOME_MESSAGE_MAX = 512;
const CANDIDATES_KEPT = 20;
// The retire's reason, in characters (round 8).
const RETIRE_REASON_MAX = 200;

const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const positive = (v) => { const n = Number(v); return Number.isSafeInteger(n) && n > 0 ? n : null; };

// ── Odoo reads shared by Workload, the partner picker and the handover's attempt (hoisted in round 4b) ────────
// linked | not_linked | ambiguous | unavailable | no_email. The login is compared again in JavaScript after Odoo's
// case-insensitive match, and two Odoo users answering to one login are "ambiguous", never a guess.
export async function crmOdooUserByEmail(ctx, account, companyId) {
  const email = String(account?.email || "").trim().toLowerCase();
  if (!email) return { link: "no_email", uid: null, inCompany: null };
  let rows;
  try {
    rows = await ctx.odoo("res.users", "search_read",
      [[["login", "=ilike", crmLoginPattern(email)], ["share", "=", false]]],
      { fields: ["id", "login", "company_ids"], limit: 2 });
  } catch (error) {
    console.error(`[crm] the Odoo user of account ${Number(account?.id)} could not be looked up:`, error.message);
    return { link: "unavailable", uid: null, inCompany: null };
  }
  const exact = (Array.isArray(rows) ? rows : []).filter((row) => String(row?.login || "").trim().toLowerCase() === email);
  if (!exact.length) return { link: "not_linked", uid: null, inCompany: null };
  if (exact.length > 1) return { link: "ambiguous", uid: null, inCompany: null };
  const uid = Number(exact[0].id);
  if (!Number.isSafeInteger(uid) || uid <= 0) return { link: "not_linked", uid: null, inCompany: null };
  const companies = Array.isArray(exact[0].company_ids) ? exact[0].company_ids.map(Number) : [];
  return { link: "linked", uid, inCompany: companies.includes(companyId) };
}
// Can the integration user see company C at all? A company it cannot see would answer every read with
// nothing, and nothing would read as "no work" (Phase 0 Q83). { ok:false } when it could not be asked.
export async function integrationSeesCompany(ctx, companyId) {
  try {
    const { uid } = await ctx.odooUid();
    const rows = await ctx.odoo("res.users", "read", [[uid]], { fields: ["company_ids"] });
    const list = Array.isArray(rows) ? rows : [];
    const row = list.find((r) => Number(r?.id) === Number(uid)) || list[0] || null;
    const companies = Array.isArray(row?.company_ids) ? row.company_ids.map(Number) : [];
    return { ok: true, visible: companies.includes(companyId) };
  } catch (error) {
    console.error("[crm] the integration user's companies could not be read:", error.message);
    return { ok: false };
  }
}
// The collision scan (plan r4 §2.8): client companies of THIS company or of none, archived included, whose name holds
// the longest token of `name` as typed; each classified against the CRM client's key (`clientKey`). The firm's own
// company partners are left out. { available, truncated, partners:[{ id, name, active, companyId|null,
// match:"exact"|"near"|null, linkedClientId, linkable }] }. Never matched or adopted by name: this only refuses a
// create (an exact match) or asks for a confirmation (a near one), and lists what a person may link by id.
export async function crmPartnerScan(ctx, { companyId, name, clientKey, clientId = null } = {}) {
  const typed = normalizeClientNameAsTyped(name);
  const token = odooSearchToken(typed) || typed || null;
  if (!token) return { available: true, truncated: false, partners: [] };
  let rows; let firm;
  try {
    [rows, firm] = await Promise.all([
      ctx.odoo("res.partner", "search_read",
        [[["is_company", "=", true], ["company_id", "in", [companyId, false]], ["name", "ilike", token], ["active", "in", [true, false]]]],
        { fields: ["id", "name", "is_company", "company_id", "active"], limit: CRM_PARTNER_SCAN_LIMIT + 1 }),
      ctx.firmPartnerIds(),
    ]);
  } catch (error) {
    console.error("[crm] the Odoo client scan failed:", error.message);
    return { available: false, truncated: false, partners: [] };
  }
  const list = Array.isArray(rows) ? rows : [];
  const firmIds = firm instanceof Set ? firm : new Set();
  const clients = ctx.records().filter((r) => r.kind === "client" && r.companyId === companyId);
  const partners = [];
  for (const row of list.slice(0, CRM_PARTNER_SCAN_LIMIT)) {
    const id = positive(row?.id);
    if (!id || row.is_company !== true || firmIds.has(id)) continue;
    const rowCompany = Array.isArray(row.company_id) ? positive(row.company_id[0]) : null;
    if (rowCompany !== null && rowCompany !== companyId) continue;
    const linked = clients.find((r) => r.odooPartnerId === id);
    const linkedClientId = linked ? linked.id : null;
    const active = row.active !== false;
    partners.push({ id, name: String(row.name || ""), active, companyId: rowCompany,
      match: classifyClientMatch(clientKey, normalizeClientName(row.name)), linkedClientId,
      linkable: active && rowCompany === companyId && (linkedClientId === null || linkedClientId === clientId) });
  }
  return { available: true, truncated: list.length > CRM_PARTNER_SCAN_LIMIT, partners };
}

// ── The handover record (plan r4 §2.6), shared with the attempt ─────────────────────────────────────────────
// The outcome's text, from the vocabulary only. A code the vocabulary has no text for is recorded as
// ODOO_WRITE_FAILED at its step (crmHandoverOutcomeCode), so no other text can reach the queue.
export function crmHandoverOutcomeCode(code) {
  if (typeof code === "string" && /^ENGAGEMENT_RECOVERY_/.test(code)) return "RECOVERY_UNAVAILABLE";
  return typeof code === "string" && /^[A-Z][A-Z_]*$/.test(code) && Object.prototype.hasOwnProperty.call(CRM_HANDOVER_OUTCOMES, code)
    ? code : "ODOO_WRITE_FAILED";
}
export function crmHandoverMessage(code, { service = null, projectId = null, detail = null, step = null } = {}) {
  const known = crmHandoverOutcomeCode(code);
  const entry = CRM_HANDOVER_OUTCOMES[known];
  if (known === "TEMPLATE_MISSING" || known === "TEMPLATE_ARCHIVED") return entry(service);
  if (known === "EXISTING_PROJECT") return entry(projectId);
  if (known === "TASKS_INCOMPLETE" || known === "PROJECT_OTHER_PM") return entry(detail);
  if (typeof entry === "string") return entry;
  return CRM_HANDOVER_OUTCOMES.ODOO_WRITE_FAILED(step);
}
export function crmHandoverOutcome({ code = null, message, step = null, tasks = null, projectExists = false, retrySafe = true,
  skippedAssignees = [], assigneesUnverified = false, candidates = null, at } = {}) {
  const outcome = { code, message: [...String(message ?? "")].slice(0, OUTCOME_MESSAGE_MAX).join(""), step, tasks,
    projectExists: Boolean(projectExists), retrySafe: retrySafe !== false, skippedAssignees: Array.isArray(skippedAssignees) ? skippedAssignees : [],
    assigneesUnverified: Boolean(assigneesUnverified), notified: null, at };
  if (Array.isArray(candidates) && candidates.length) {
    outcome.candidates = candidates.slice(0, CANDIDATES_KEPT).map((p) => ({ id: Number(p.id), name: String(p.name || "") }));
  }
  return outcome;
}
// The attempts list with one attempt changed; and with every attempt left open (an interrupted one) closed.
export function crmAttemptsWith(attempts, attemptId, changes) {
  return (Array.isArray(attempts) ? attempts : []).map((a) => (isObject(a) && a.attemptId === attemptId ? { ...a, ...changes } : a));
}
function attemptsClosed(attempts, at) {
  return (Array.isArray(attempts) ? attempts : []).map((a) => (isObject(a) && (a.result === null || a.result === undefined)
    ? { ...a, result: "failed", code: a.code ?? "INTERRUPTED", endedAt: a.endedAt ?? at } : a));
}
// One write of an engagement's handover: `update(handover, now)` answers the handover keys to change. `bump` raises the
// engagement's version (the claim, a refusal, a saved choice and the final outcome do; the attempt's bookkeeping
// between them does not, so the version a page holds stays valid while an attempt runs). Restored whole on failure.
export function crmCommitHandover(ctx, req, e, update, message, { bump = false, facts = {} } = {}) {
  const prior = structuredClone(e);
  const now = new Date().toISOString();
  return ctx.commit(req, {
    apply: () => {
      const h = isObject(e.handover) ? e.handover : {};
      e.handover = { ...h, ...update(h, now) };
      if (bump) Object.assign(e, { version: e.version + 1, updatedAt: now, updatedByAccountId: Number(req.account.id) });
    },
    restore: () => { for (const key of Object.keys(e)) delete e[key]; Object.assign(e, prior); },
    message, facts: { recordId: e.id, companyId: e.companyId, ...facts },
  });
}
// Round 8 (review fix): the CRM engagement a delivery row delivers, or null. The row names it (crmEngagementId), and
// it must name the row back (handover.deliveryEngagementId) and be of the row's company; a row that points at an
// engagement which does not point back is never taken for that engagement's delivery.
function crmDeliveryRowEngagement(ctx, row) {
  const rowId = isObject(row) ? positive(row.id) : null;
  const companyId = isObject(row) ? positive(row.companyId) : null;
  if (!rowId || !companyId) return null;
  const e = ctx.records().find((r) => r?.kind === "engagement" && r.id === positive(row.crmEngagementId)) || null;
  return e && isObject(e.handover) && positive(e.handover.deliveryEngagementId) === rowId && positive(e.companyId) === companyId ? e : null;
}
// Round 8: what /materialize or the retire found about a delivery row's Odoo project, recorded on its CRM engagement
// as handover.deliveryCheck (crmDeliveryCheckRecord) through the CRM store's normal save and audit. The key is only
// added (the loader reads handover.state alone) and the version is not raised, as for an attempt's bookkeeping, so a
// page holding the engagement stays valid. `row` is the engagements.json delivery row the check is about.
// Review fixes: nothing is recorded (false, never a throw) unless that engagement names this row as its delivery and
// is of the row's company, and the check is about this row; a check with the same code, project and row as the one
// stored is not saved or audited again (true: it is already on record). False also when the save failed.
export function crmRecordDeliveryCheck(ctx, req, row, check) {
  const e = crmDeliveryRowEngagement(ctx, row);
  if (!e || !isObject(check) || positive(check.deliveryEngagementId) !== positive(row.id)) return false;
  const stored = e.handover.deliveryCheck;
  if (isObject(stored) && stored.code === check.code && positive(stored.projectId) === positive(check.projectId)
    && positive(stored.deliveryEngagementId) === positive(check.deliveryEngagementId)) return true;
  // A retired row stays retired: a stale check that finishes after a retire (its Odoo read was out meanwhile) never
  // overwrites the RETIRED record.
  if (isObject(stored) && stored.code === "RETIRED" && check.code !== "RETIRED"
    && positive(stored.deliveryEngagementId) === positive(check.deliveryEngagementId)) return true;
  return crmCommitHandover(ctx, req, e, () => ({ deliveryCheck: check }),
    `recorded the delivery check ${check.code} on CRM engagement #${e.id} (delivery row #${check.deliveryEngagementId})`,
    { facts: { deliveryCheck: check.code, deliveryEngagementId: check.deliveryEngagementId, projectId: check.projectId } });
}
// Round 8: a delivery row as the queue and the retire answer show it. Read-only.
const deliveryRowPublic = (row) => ({ id: Number(row.id), status: String(row.status ?? ""), retired: row.retired != null,
  projectId: positive(row.projectId) });

export function createCrmHandoverHandlers(ctx, runner = null) {
  const accountById = (id) => ctx.accounts().find((a) => Number(a?.id) === Number(id)) || null;
  // The boot id the handover view is derived with. While this process runs an engagement's attempt, a stored
  // in_progress is that attempt; otherwise it can only be an attempt that ended without its outcome being saved (or
  // one from an earlier boot), and is shown and claimed as interrupted.
  const viewBootId = (e) => (!runner || runner.isRunning(e.id) ? ctx.bootId() : null);

  // ── G7 · the handover queue ────────────────────────────────────────────────────────────────────
  // Live engagements (provisional or active) whose handover is not done, grouped per client, and (round 4b) the
  // done ones: `done`, the last 14 days unless ?includeDone=1. A completed one-off leaves both by its state.
  function queue(req, res) {
    if (!ctx.accountCan(req.account, "crmHandover")) return ctx.fail(res, 403, "CAPABILITY_DISABLED");
    const company = ctx.company(req, req.query?.companyId);
    if (!company.ok) return ctx.fail(res, company.status, company.code);
    const companyId = company.companyId;
    const includeDone = req.query?.includeDone === "1";
    const since = Date.now() - DONE_RECENT_DAYS * 86_400_000;
    const byClient = new Map();
    const done = [];
    for (const e of ctx.records()) {
      if (e.kind !== "engagement" || e.companyId !== companyId || !CRM_LIVE_STATES.includes(e.state)) continue;
      const handover = e.handover && typeof e.handover === "object" ? e.handover : null;
      if (!handover) continue;
      if (CRM_HANDOVER_DONE_STATES.includes(handover.state)) {
        const at = doneAt(e);
        if (includeDone || !(Date.parse(at) < since)) done.push({ at, row: doneRow(e) });
        continue;
      }
      if (!byClient.has(e.clientId)) byClient.set(e.clientId, []);
      byClient.get(e.clientId).push(e);
    }
    const clients = [...byClient].map(([clientId, list]) => {
      const client = ctx.clientById(clientId);
      return {
        clientId, clientName: client ? client.name : null, clientDubai: client ? client.dubai : false,
        odooPartnerId: client ? client.odooPartnerId : null,
        engagements: list.sort((a, b) => a.id - b.id).map(queueRow),
      };
    }).sort((a, b) => String(a.clientName ?? "").localeCompare(String(b.clientName ?? "")) || a.clientId - b.clientId);
    done.sort((a, b) => String(b.at).localeCompare(String(a.at)) || b.row.id - a.row.id);
    res.json({ companyId, odooWrites: ctx.handoverWritesOn() ? "on" : "off", mayAssign: ctx.accountCan(req.account, "crmAssignPm"),
      clients, done: done.map((d) => d.row) });
  }
  // When a handover finished: its outcome's time, else its last attempt's end, else the engagement's last change.
  function doneAt(e) {
    const h = e.handover;
    const attempts = Array.isArray(h.attempts) ? h.attempts : [];
    return String(h.outcome?.at || attempts[attempts.length - 1]?.endedAt || e.updatedAt || "");
  }
  // Round 8: a done item also carries what was last found about its Odoo project (handover.deliveryCheck, or null)
  // and, when it has one, its delivery row; the page shows the message and, to the Administrator, the retire button.
  function doneRow(e) {
    const row = ctx.findDeliveryRow(e.id);
    return { ...queueRow(e), deliveryCheck: isObject(e.handover?.deliveryCheck) ? e.handover.deliveryCheck : null,
      deliveryRow: row ? deliveryRowPublic(row) : null };
  }
  // `bootId`: the 202 names this boot, because its attempt is claimed but, by design, not yet started.
  function queueRow(e, bootId = viewBootId(e)) {
    const t = ctx.templateById(e.templateId);
    const dates = engagementTermDates(e);
    const client = ctx.clientById(e.clientId);
    const handover = crmHandoverView(e.handover, bootId);
    if (handover) {
      const pm = positive(handover.projectManagerAccountId) ? accountById(handover.projectManagerAccountId) : null;
      handover.projectManagerName = pm ? String(pm.name || "") : null;
    }
    return {
      id: e.id, clientId: e.clientId, clientName: client ? client.name : null,
      opportunityId: e.opportunityId ?? null, templateId: e.templateId,
      serviceName: t ? String(t.name || "") : null, family: t ? ctx.templateFields(t).family : null,
      type: e.sale.type, basis: e.sale.basis, amount: e.sale.amount, currency: e.sale.currency,
      term: e.term, termStart: dates.termStart, termEnd: dates.termEnd, state: e.state,
      workStartedAt: e.workStartedAt ?? null, signedAt: e.signedAt ?? null, version: e.version,
      handover,
    };
  }

  // ── Route 13 · POST /integrations/crm/handovers/:id (plan r4 §2.7) ─────────────────────────────────
  // Body: { version, companyId?, projectManagerAccountId, partner?: {linkId} | {create:true, confirmNear?:true} }.
  // Answers 200 { result:"already"|"waiting"|"refused"|"failed", engagement } or 202 { result:"started", attemptId,
  // engagement }, where engagement is the queue row; coded refusals through ctx.fail. NO AWAIT in this function.
  function handover(req, res) {
    if (!ctx.accountCan(req.account, "crmAssignPm")) return ctx.fail(res, 403, "CAPABILITY_DISABLED");
    const b = ctx.body(req);
    const e = ctx.engagementAddressed(req, res, b);
    if (!e) return;
    const h = e.handover && typeof e.handover === "object" ? e.handover : null;
    const row = ctx.findDeliveryRow(e.id);
    const projectOnRecord = (h !== null && h.odooProjectId !== null && h.odooProjectId !== undefined) || Number(row?.projectId) > 0;
    const client = ctx.clientById(e.clientId);
    // 3 · the claim decision: state, body, the partner mode (from the stored client, never the body), the PM lock.
    const decision = decideHandoverClaim({ engagement: e, client, body: b, bootId: viewBootId(e), projectOnRecord });
    if (!decision.ok) return ctx.fail(res, decision.status, decision.code, decision.extra || {});
    if (decision.already) return res.json({ result: "already", engagement: queueRow(e) });
    // 4 · one Odoo-client write per unlinked client at a time: another engagement of this client holds it.
    if (decision.mode !== "stored" && runner && runner.clientKeyHolder(client.id) !== null) return ctx.fail(res, 409, "HANDOVER_BUSY");
    // 5 · the actor.
    if (!ctx.sessionNamed(req)) return ctx.fail(res, 403, "SESSION_ACTOR_REQUIRED");
    // 7 (first half) · while the switch is off, only a queued or refused handover with nothing delivered can save a
    // choice; any other (failed or interrupted) records nothing, so its failure details stay.
    const writesOn = ctx.handoverWritesOn() === true;
    const mayWait = (h.state === "queued" || h.state === "refused") && !crmHandoverDelivered(h);
    if (!writesOn && !mayWait) return ctx.fail(res, 409, "ODOO_WRITES_OFF");
    // 6 · the local business checks, each recorded (refused only while nothing is delivered).
    const problem = localProblem(e, h, decision);
    if (problem) return recordRefusal(req, res, e, problem, projectOnRecord);
    // 7 · the switch is off: the choice is saved and a person starts the handover again later. No Odoo call at all.
    if (!writesOn) return recordWaiting(req, res, e, decision);
    if (!runner) return ctx.fail(res, 500, "SAVE_FAILED");
    // 8 · the claim, in one commit: in_progress, the assignment, the partner choice and a new attempt. The intent of
    // an earlier attempt is kept (a failed outcome never clears it).
    const attemptId = ctx.newAttemptId();
    const actorId = Number(req.account.id);
    const saved = crmCommitHandover(ctx, req, e, (cur, now) => ({
      state: "in_progress",
      projectManagerAccountId: decision.projectManagerAccountId, assignedByAccountId: actorId, assignedAt: now,
      partnerChoice: decision.partnerChoice, outcome: null,
      attempts: [...attemptsClosed(cur.attempts, now), { attemptId, bootId: ctx.bootId(), at: now, byAccountId: actorId,
        projectManagerAccountId: decision.projectManagerAccountId, confirmNear: decision.confirmNear, step: "checks",
        result: null, code: null, endedAt: null }].slice(-CRM_HANDOVER_ATTEMPTS_KEPT),
    }), `started the handover of CRM engagement #${e.id} (attempt ${attemptId})`,
    { bump: true, facts: { handover: "in_progress", attemptId, projectManagerAccountId: decision.projectManagerAccountId, partner: decision.mode } });
    if (!saved) return ctx.fail(res, 500, "SAVE_FAILED");
    const clientKey = decision.mode === "stored" ? null : runner.takeClientKey(client.id, e.id);
    try {
      res.status(202).json({ result: "started", attemptId, engagement: queueRow(e, ctx.bootId()) });
    } finally {
      // Detached: the route wrapper sends a throw to next(), so the attempt catches everything itself.
      void runner.run(req, e.id, attemptId, { clientKey }).catch((error) => {
        console.error(`[crm] the handover attempt ${attemptId} of engagement #${e.id} escaped its own handling:`, error?.message || error);
      });
    }
  }
  // Step 6: { code, service?, projectId? } or null.
  function localProblem(e, h, decision) {
    const t = ctx.templateById(e.templateId);
    const service = t ? String(t.name || "") : null;
    const found = ctx.deliveryTemplate(e.templateId, { allowArchived: crmHandoverDelivered(h) });
    if (!found || !found.ok) return { code: found?.code === "TEMPLATE_ARCHIVED" ? "TEMPLATE_ARCHIVED" : "TEMPLATE_MISSING", service };
    if (e.sale?.type === "one_time") {
      const dates = engagementTermDates(e);
      if (!dates.termStart || !dates.termEnd || dates.termStart > dates.termEnd) return { code: "TERM_INVALID" };
    }
    if (!crmPmEligible(accountById(decision.projectManagerAccountId), e.companyId)) return { code: "PM_NOT_ELIGIBLE" };
    if (decision.partnerId !== null) {
      const existing = ctx.existingDeliveryFor({ partnerId: decision.partnerId, templateId: e.templateId,
        templateName: String(found.template?.name ?? ""), exceptCrmEngagementId: e.id });
      if (existing) return { code: "EXISTING_PROJECT", projectId: positive(existing.projectId) };
    }
    return null;
  }
  function recordRefusal(req, res, e, problem, projectOnRecord) {
    const state = crmHandoverRefusalState(e.handover, problem.code);
    const saved = crmCommitHandover(ctx, req, e, (cur, now) => ({
      state, attempts: attemptsClosed(cur.attempts, now),
      outcome: crmHandoverOutcome({ code: problem.code, message: crmHandoverMessage(problem.code, problem), step: "checks",
        projectExists: projectOnRecord, retrySafe: true, at: now }),
    }), `the handover of CRM engagement #${e.id} was not started (${problem.code})`, { bump: true, facts: { handover: state, code: problem.code } });
    if (!saved) return ctx.fail(res, 500, "SAVE_FAILED");
    res.json({ result: state, engagement: queueRow(e) });
  }
  function recordWaiting(req, res, e, decision) {
    const actorId = Number(req.account.id);
    const saved = crmCommitHandover(ctx, req, e, (cur, now) => ({
      state: "queued", projectManagerAccountId: decision.projectManagerAccountId, assignedByAccountId: actorId, assignedAt: now,
      partnerChoice: decision.partnerChoice, attempts: attemptsClosed(cur.attempts, now),
      outcome: crmHandoverOutcome({ code: "ODOO_WRITES_OFF", message: CRM_HANDOVER_OUTCOMES.ODOO_WRITES_OFF, step: "checks",
        projectExists: false, retrySafe: true, at: now }),
    }), `saved the handover choice of CRM engagement #${e.id} (Odoo writes are off)`,
    { bump: true, facts: { handover: "queued", code: "ODOO_WRITES_OFF", projectManagerAccountId: decision.projectManagerAccountId, partner: decision.mode } });
    if (!saved) return ctx.fail(res, 500, "SAVE_FAILED");
    res.json({ result: "waiting", engagement: queueRow(e) });
  }

  // ── G10 · GET /integrations/crm/handovers/:id/partner-candidates?companyId=&q= (plan r4 §2.8) ────────────
  // Read-only. The engagement must be in the company the caller acts in (404 otherwise, exactly as for a missing
  // id). `q` defaults to the client's name. The firm's own company partners are left out.
  async function partnerCandidates(req, res) {
    if (!ctx.accountCan(req.account, "crmAssignPm")) return ctx.fail(res, 403, "CAPABILITY_DISABLED");
    const company = ctx.company(req, req.query?.companyId);
    if (!company.ok) return ctx.fail(res, company.status, company.code);
    const companyId = company.companyId;
    const rawId = String(req.params?.id || "");
    const id = /^[1-9][0-9]*$/.test(rawId) ? Number(rawId) : null;
    const e = id !== null ? ctx.records().find((r) => r.kind === "engagement" && r.id === id) : null;
    const client = e ? ctx.clientById(e.clientId) : null;
    if (!e || e.companyId !== companyId || !client) return ctx.fail(res, 404, "NOT_FOUND");
    let q = client.name;
    if (req.query?.q !== undefined && req.query.q !== "") {
      const checked = validateSearchQuery(req.query.q);
      if (!checked.ok) return ctx.fail(res, 400, "QUERY_INVALID");
      q = checked.value;
    }
    const scan = await crmPartnerScan(ctx, { companyId, name: q, clientKey: client.nameKey, clientId: client.id });
    res.json({ companyId, engagementId: e.id, clientId: client.id, odooPartnerId: client.odooPartnerId, query: q,
      available: scan.available, truncated: scan.truncated, partners: scan.partners });
  }

  // ── Round 8 · POST /integrations/crm/delivery-rows/:id/retire (the exact Administrator only) ──────────────────
  // Body { reason }: 1 to 200 characters. A CRM delivery row whose Odoo project no longer exists or is archived is set
  // "completed" with a `retired` stamp (crmRetireDeliveryRow), so the monthly job and /materialize stop feeding it,
  // and the retirement is recorded on its CRM engagement (handover.deliveryCheck, code RETIRED). Answers 200
  // { ok, row, deliveryCheckRecorded }; refusals 403, 404, 400 FIELD_INVALID, 409 with the refusal's code, and 409
  // DELIVERY_ROW_BUSY while another run holds the row. Review fix: 409 HANDOVER_NOT_DONE unless the row is the one its
  // CRM engagement's handover delivered (crmDeliveryRowEngagement) and that handover is done.
  const handoverDoneFor = (row) => {
    const e = crmDeliveryRowEngagement(ctx, row);
    return Boolean(e) && CRM_HANDOVER_DONE_STATES.includes(e.handover.state);
  };
  async function retireDeliveryRow(req, res) {
    if (ctx.isAdministrator(req.account) !== true) return ctx.fail(res, 403, "CAPABILITY_DISABLED");
    const rawId = String(req.params?.id || "");
    const id = /^[1-9][0-9]*$/.test(rawId) ? Number(rawId) : null;
    const found = id !== null ? ctx.deliveryRowById(id) : null;
    if (!found) return ctx.fail(res, 404, "NOT_FOUND");
    const b = ctx.body(req);
    const reason = typeof b.reason === "string" ? b.reason.trim() : "";
    if (!reason || [...reason].length > RETIRE_REASON_MAX) return ctx.fail(res, 400, "FIELD_INVALID");
    if (!ctx.sessionNamed(req)) return ctx.fail(res, 403, "SESSION_ACTOR_REQUIRED");
    // Refused before any Odoo read when the answer cannot depend on it. A row with no project has none gone stale.
    if (found.origin !== "crm") return ctx.fail(res, 409, "NOT_A_CRM_ROW");
    if (found.retired != null) return ctx.fail(res, 409, "ROW_ALREADY_RETIRED");
    if (!handoverDoneFor(found)) return ctx.fail(res, 409, "HANDOVER_NOT_DONE");
    const projectId = positive(found.projectId);
    if (!projectId) return ctx.fail(res, 409, "ROW_NOT_STALE");
    const claim = ctx.claimDeliveryRow(found.id);
    if (!claim) return ctx.fail(res, 409, "DELIVERY_ROW_BUSY");
    try {
      const project = await crmDeliveryProjectState({ odoo: ctx.odoo, projectId });
      const row = ctx.deliveryRowById(found.id);
      if (row !== found) return ctx.fail(res, 404, "NOT_FOUND");
      // Taken again after the read, as /materialize does.
      if (!handoverDoneFor(row)) return ctx.fail(res, 409, "HANDOVER_NOT_DONE");
      const now = new Date().toISOString();
      const decision = crmRetireDeliveryRow({ row, projectState: project, byAccountId: Number(req.account.id), reason, now });
      if (!decision.ok) return ctx.fail(res, 409, decision.code);
      const saved = ctx.retireDeliveryRow(req, row.id, claim, decision.row, {
        message: `retired CRM delivery row #${row.id} (Odoo project ${projectId} ${project.state})`,
        facts: { engagementId: row.id, crmEngagementId: positive(row.crmEngagementId), statusBefore: row.status,
          statusAfter: decision.row.status, projectId, projectState: project.state },
      });
      if (!saved) return ctx.fail(res, 500, "SAVE_FAILED");
      const deliveryCheckRecorded = crmRecordDeliveryCheck(ctx, req, row,
        crmDeliveryCheckRecord({ code: "RETIRED", projectId, deliveryEngagementId: row.id, at: now }));
      if (!deliveryCheckRecorded) {
        console.error(`[crm] delivery row #${row.id} was retired, but CRM engagement #${row.crmEngagementId} could not record it`);
      }
      res.json({ ok: true, row: deliveryRowPublic(row), deliveryCheckRecorded });
    } finally {
      ctx.releaseDeliveryRow(found.id, claim);
    }
  }

  // ── G8 · Workload (plan §2.5, "Workload, step by step") ─────────────────────────────────────────
  // Counts only: no task, project or client name and no Odoo login leaves this handler (Q52). Unknown is null,
  // never 0: a count is 0 only after a completed read returned nothing for that person.
  async function workload(req, res) {
    if (!ctx.accountCan(req.account, "crmHandover")) return ctx.fail(res, 403, "CAPABILITY_DISABLED");
    const company = ctx.company(req, req.query?.companyId);
    if (!company.ok) return ctx.fail(res, company.status, company.code);
    const companyId = company.companyId;
    const nowMs = Date.now();
    const today = crmToday(nowMs);
    const head = { companyId, generatedAt: new Date(nowMs).toISOString(), today };
    // 1 · the pool: the explicit staff_oversight template, active, same company. Never signoffMonthlyClosing,
    // which also reaches the Operations Manager and the Managing Partner.
    const pool = ctx.accounts().filter((a) => crmPmEligible(a, companyId))
      .sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")) || Number(a.id) - Number(b.id));
    // 2 · an empty pool is not "no work": Odoo is not asked, so its availability is unknown (null).
    if (!pool.length) return res.json({ ...head, poolEmpty: true, odoo: { available: null, code: null, truncated: false }, people: [] });

    // 3 · the integration user's companies and each person's Odoo user, in parallel.
    const [visibility, links] = await Promise.all([
      integrationSeesCompany(ctx, companyId),
      Promise.all(pool.map((a) => crmOdooUserByEmail(ctx, a, companyId))),
    ]);
    let odoo = { available: true, code: null, truncated: false };
    if (!visibility.ok) odoo = { available: false, code: "ODOO_UNAVAILABLE", truncated: false };
    else if (!visibility.visible) odoo = { available: false, code: "ODOO_COMPANY_NOT_VISIBLE", truncated: false };

    // 4 · the linked people's open tasks and owned projects in company C, in parallel.
    const uids = [...new Set(links.filter((l) => l.link === "linked").map((l) => l.uid))];
    let counts = null;
    if (odoo.available && uids.length) {
      try {
        const [taskRows, projectRows] = await Promise.all([
          ctx.odoo("project.task", "search_read",
            [[["user_ids", "in", uids], ["project_id", "!=", false], ["company_id", "=", companyId], ["state", "not in", ["1_done", "1_canceled"]]]],
            { fields: ["id", "user_ids", "state", "stage_id", "date_deadline", "company_id"], limit: CRM_WORKLOAD_TASK_LIMIT + 1 }),
          ctx.odoo("project.project", "search_read",
            [[["user_id", "in", uids], ["company_id", "=", companyId]]],
            { fields: ["id", "user_id", "company_id"], limit: WORKLOAD_PROJECT_LIMIT + 1 }),
        ]);
        // 5 · company re-checked in JavaScript; an overflow is flagged and cut, never silently counted.
        const allTasks = Array.isArray(taskRows) ? taskRows : [];
        const allProjects = Array.isArray(projectRows) ? projectRows : [];
        const truncated = allTasks.length > CRM_WORKLOAD_TASK_LIMIT || allProjects.length > WORKLOAD_PROJECT_LIMIT;
        const inCompany = (row) => Array.isArray(row?.company_id) && Number(row.company_id[0]) === companyId;
        const tasks = allTasks.slice(0, CRM_WORKLOAD_TASK_LIMIT).filter(inCompany);
        const projects = allProjects.slice(0, WORKLOAD_PROJECT_LIMIT).filter(inCompany);
        // uid -> { openTasks, dueByMonthEnd, overdue, ownedProjects }, open by crmTaskIsOpen (Q53).
        counts = crmWorkloadCounts({ tasks, projects, uids, today, companyId });
        odoo = { available: true, code: null, truncated };
      } catch (error) {
        console.error("[crm] Workload: the Odoo task or project read failed:", error.message);
        odoo = { available: false, code: "ODOO_UNAVAILABLE", truncated: false };
        counts = null;
      }
    }

    // 6 · nulls, never zeros.
    const people = pool.map((a, i) => {
      const link = links[i];
      const row = { accountId: Number(a.id), name: String(a.name || ""), link: link.link,
        odooUserInCompany: link.link === "linked" ? link.inCompany : null,
        openTasks: null, dueByMonthEnd: null, overdue: null, ownedProjects: null };
      const mine = odoo.available && counts && link.link === "linked" ? counts[link.uid] : null;
      if (!mine) return row;
      return { ...row, openTasks: mine.openTasks, dueByMonthEnd: mine.dueByMonthEnd, overdue: mine.overdue, ownedProjects: mine.ownedProjects };
    });
    res.json({ ...head, poolEmpty: false, odoo, people });
  }

  return Object.freeze({ queue, workload, handover, partnerCandidates, retireDeliveryRow });
}
