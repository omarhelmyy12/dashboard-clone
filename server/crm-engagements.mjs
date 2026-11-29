// NEW CRM, round 2 — engagements: Start work, Sign, the engagement list, edit, complete and follow-up.
// Round 5 adds the renewal routes 14-17 (review, propose, renew, lapse) and the renewal keys of the list.
// Local state only: no route here calls Odoo (plan §2.8), and none reads or writes the delivery rows.
//
// A HANDLER FACTORY, NOT A ROUTER. The main server file registers each handler with a literal
// app.<verb>("/path", handler) call (plan §2.4, finding 1): docs/settings-guarded-set.mjs parses that file alone
// and must see every route the router holds. Everything this module needs arrives in `ctx` (CRM_ROUTE_CONTEXT,
// built there); it imports only the pure core, the pure report figures (round 5: the Renewals summary), the shared
// vocabulary, the shared money functions and the role model.
// The rules themselves (refusal order, what may change) are the pure decisions in server/crm-core.mjs; the
// handlers here address, commit and answer.
//
// THE WRITE HANDLERS (W1-W5, routes 14-17) HAVE NO AWAIT. Every check and the write happen in one synchronous
// section, so two Start work or Sign requests cannot both create an engagement: the second finds the first and
// answers `already: true`; two Renew requests cannot both create a next term: the second finds the first term
// renewed. Each write goes through ctx.commit with facts.recordId = the created or changed record (the largest
// id the write used), which keeps the sequence's audit-ledger floor honest.

import { sameCompany } from "../shared/company-role-model.mjs";
import { CRM_NOTIFICATIONS } from "../shared/crm-vocabulary.mjs";
import { annualValue, pipelineTotals } from "../shared/crm-money.mjs";
import {
  crmToday, engagementDerived, engagementForOpportunity, liveEngagementFor, followUpDue,
  decideStartWork, decideSign, newEngagementRecord, decideEngagementPatch, decideComplete, decideFollowUp,
  crmHandoverView, renewalSettingsOrDefaults, crmRenewalTiming, renewalView, feeHistory,
  decideRenewalReview, decideRenewalPropose, decideRenew, newRenewalTermRecord, decideLapse,
} from "./crm-core.mjs";
import { crmRenewalSummary } from "./crm-reports.mjs";

export function createCrmEngagementHandlers(ctx) {
  const opportunityOf = (records, id) => records.find((r) => r.kind === "opportunity" && r.id === id) || null;
  // The renewal settings in force (plan §2.4), always through ctx.renewalSettings(): { feeFloorPercent,
  // suggestedUpliftPercent, defaultNoticeDays }, field by field the default when missing or out of range (an absent or
  // malformed file serves the defaults).
  const settingsInForce = () => renewalSettingsOrDefaults(ctx.renewalSettings());

  // ── EngagementPublic (plan §2.5): exactly these keys, no *Label key (the page maps keys to labels) ──────
  // `opportunityVersion` and `version` together let the Engagements tab call Sign with both versions. `handover` is
  // the round-4b view (crmHandoverView): the stored keys, "interrupted" derived for an attempt of an earlier boot, and
  // termEditable / delivered, which the page reads instead of re-deriving the W3 rule.
  // Round 5 (plan §2.5): previousTermId, lapse, renewal (renewalView with the renewal settings; null for one-time
  // work; its nextTerm dates come from the server), feeHistory (oldest first), noticeOpens (termEnd − the notice the
  // renewalDue flag uses), daysToEnd (negative when overdue) and watching. Every date is the server's Cairo date.
  function engagementPublic(e, { nowMs = Date.now(), today = crmToday(nowMs), records = ctx.records(), opportunities = null, settings = null } = {}) {
    const client = ctx.clientById(e.clientId);
    const t = ctx.templateById(e.templateId);
    const o = e.opportunityId === null || e.opportunityId === undefined ? null
      : opportunities ? opportunities.get(e.opportunityId) || null : opportunityOf(records, e.opportunityId);
    const derived = engagementDerived(e, today, nowMs);
    const timing = crmRenewalTiming(e, today);
    return {
      id: e.id, companyId: e.companyId, clientId: e.clientId,
      clientName: client ? client.name : null, clientDubai: client ? client.dubai : false,
      clientArchived: client ? client.archived === true : false,
      opportunityId: e.opportunityId ?? null, opportunityVersion: o ? o.version : null,
      templateId: e.templateId, serviceName: t ? String(t.name || "") : null,
      family: t ? ctx.templateFields(t).family : null, serviceMissing: !t,
      type: e.sale.type, basis: e.sale.basis, amount: e.sale.amount, currency: e.sale.currency,
      annualValue: annualValue(e.sale), term: e.term, termStart: derived.termStart, termEnd: derived.termEnd,
      state: e.state, overdue: derived.overdue, renewalDue: derived.renewalDue, daysUnsigned: derived.daysUnsigned,
      workStartedAt: e.workStartedAt ?? null, signedAt: e.signedAt ?? null,
      depositReceived: e.depositReceived ?? null, noticeDays: e.noticeDays ?? null,
      completedAt: e.completedAt ?? null, cancelled: e.cancelled ?? null, followUp: e.followUp ?? null,
      followUpDue: followUpDue(e, records), handover: crmHandoverView(e.handover, ctx.bootId()),
      previousTermId: e.previousTermId ?? null, lapse: e.lapse ?? null,
      renewal: renewalView(e, settings ?? settingsInForce()),
      feeHistory: feeHistory(e, records),
      noticeOpens: timing.noticeOpens, daysToEnd: timing.daysToEnd, watching: timing.watching,
      version: e.version, createdAt: e.createdAt, updatedAt: e.updatedAt,
    };
  }

  // One write of one engagement: version + 1, the session actor, one audit entry; restored whole on failure.
  function saveEngagement(req, e, changes, message, facts = {}) {
    const prior = structuredClone(e);
    const now = new Date().toISOString();
    return ctx.commit(req, {
      apply: () => { Object.assign(e, changes, { version: e.version + 1, updatedAt: now, updatedByAccountId: Number(req.account.id) }); },
      restore: () => { for (const key of Object.keys(e)) delete e[key]; Object.assign(e, prior); },
      message, facts: { recordId: e.id, companyId: e.companyId, ...facts },
    });
  }

  // A new engagement: built by the core (which refuses, by throwing, a record the loader would refuse at the next
  // boot), then pushed in one commit whose restore takes that exact object back out. null when either step fails.
  function insertEngagement(req, fields, message, facts) {
    let e;
    try { e = newEngagementRecord(fields); } catch (error) {
      console.error(`[crm] engagement #${fields.id} was not built:`, error.message);
      return null;
    }
    const saved = ctx.commit(req, {
      apply: () => { ctx.records().push(e); },
      restore: () => { const records = ctx.records(); const at = records.indexOf(e); if (at >= 0) records.splice(at, 1); },
      message: message(e), facts: { recordId: e.id, companyId: e.companyId, ...facts },
    });
    return saved ? e : null;
  }

  // ── Notifications (plan §2.7) ────────────────────────────────────────────────────────────────────
  // Only when an engagement is CREATED (W1, or W2 with no provisional engagement). To every active, non-client
  // account of the engagement's company holding crmHandover, except the actor, by its checked account id (an
  // unresolved target with audience "all" would reach everyone). Suppressed until the CRM is released to
  // everyone. EACH call has its own try/catch: a failed notification save throws inside pushNotification, and one
  // try around the loop would silently skip every later recipient. Nothing here undoes the write it follows.
  function notifyHandoverQueued(req, e) {
    if (ctx.rollout() !== "all") return "suppressed";
    const actorId = Number(req.account?.id);
    const client = ctx.clientById(e.clientId);
    const t = ctx.templateById(e.templateId);
    let sent = 0;
    for (const a of ctx.accounts()) {
      const targetId = Number(a?.id);
      if (!Number.isSafeInteger(targetId) || targetId <= 0 || targetId === actorId) continue;
      if (a.status !== "active" || a.roleKey === "client" || !sameCompany(a, e.companyId) || !ctx.accountCan(a, "crmHandover")) continue;
      try {
        const entry = ctx.pushNotification({ type: "crm_handover", audience: "all", targetAccountId: targetId,
          message: CRM_NOTIFICATIONS.handoverQueued(client ? client.name : "", t ? String(t.name || "") : ""),
          dedupeKey: `crm:engagement:${e.id}:handover:${targetId}` });
        if (entry === null) console.error(`[crm] handover notification for engagement #${e.id} to account ${targetId} was not saved`);
        else sent += 1;
      } catch (error) {
        console.error(`[crm] handover notification for engagement #${e.id} to account ${targetId} failed:`, error.message);
      }
    }
    return sent;
  }

  // A core decision's refusal ({ ok:false, status, code, extra }) as the answer.
  const refuse = (res, d) => ctx.fail(res, d.status, d.code, d.extra || {});

  // ── W1 · Start work (POST /opportunities/:id/start-work) ──────────────────────────────────────────
  // Full CRM only (OD:29-30), on top of the declared crmStartWork. A Won opportunity with a term gets a
  // provisional engagement, and its handover is queued.
  function startWork(req, res) {
    if (!ctx.accountCan(req.account, "crmFull")) return ctx.fail(res, 403, "CAPABILITY_DISABLED");
    const b = ctx.body(req);
    const o = ctx.opportunityAddressed(req, res, b);
    if (!o) return;
    const records = ctx.records();
    const decision = decideStartWork({ opportunity: o, client: ctx.clientById(o.clientId),
      engagement: engagementForOpportunity(records, o.id),
      overlap: liveEngagementFor(records, { clientId: o.clientId, templateId: o.templateId, exceptOpportunityId: o.id }) });
    if (!decision.ok) return refuse(res, decision);
    if (decision.already) {
      return res.json({ already: true, engagement: engagementPublic(decision.engagement), opportunity: ctx.opportunityPublic(o) });
    }
    if (!ctx.sessionNamed(req)) return ctx.fail(res, 403, "SESSION_ACTOR_REQUIRED");
    const id = ctx.allocateId();
    if (id === null) return ctx.fail(res, 500, "SAVE_FAILED");
    // Q30 (round 5): the notice default comes from the renewal settings (the core ignores it for one-time work).
    const e = insertEngagement(req, { id, opportunity: o, state: "provisional", now: new Date().toISOString(), actorId: Number(req.account.id),
      noticeDays: settingsInForce().defaultNoticeDays },
      (created) => `started work on CRM opportunity #${o.id} (engagement #${created.id})`,
      { opportunityId: o.id, clientId: o.clientId, state: "provisional", handover: "queued" });
    if (!e) return ctx.fail(res, 500, "SAVE_FAILED");
    notifyHandoverQueued(req, e);
    res.status(201).json({ engagement: engagementPublic(e), opportunity: ctx.opportunityPublic(o) });
  }

  // ── W2 · Sign (POST /opportunities/:id/sign) ─────────────────────────────────────────────────────
  // Full CRM only, on top of the declared crmSign. Activates the provisional engagement (200; its handover is
  // left as it is) or creates an active one (201; handover queued by "sign", and notified). Cannot be undone
  // (Q19). The deposit is recorded, never required (Q20). When work has started, `engagementVersion` is required,
  // so a fee edited after the signer loaded the page is caught.
  function sign(req, res) {
    if (!ctx.accountCan(req.account, "crmFull")) return ctx.fail(res, 403, "CAPABILITY_DISABLED");
    const b = ctx.body(req);
    const o = ctx.opportunityAddressed(req, res, b);
    if (!o) return;
    const records = ctx.records();
    const engagement = engagementForOpportunity(records, o.id);
    const actorId = Number(req.account.id);
    const now = new Date().toISOString();
    const decision = decideSign({ opportunity: o, client: ctx.clientById(o.clientId), engagement,
      overlap: engagement ? null : liveEngagementFor(records, { clientId: o.clientId, templateId: o.templateId, exceptOpportunityId: o.id }),
      body: b, now, actorId, defaultNoticeDays: settingsInForce().defaultNoticeDays });
    if (!decision.ok) return refuse(res, decision);
    if (decision.already) {
      return res.json({ already: true, engagement: engagementPublic(decision.engagement), opportunity: ctx.opportunityPublic(o) });
    }
    if (!ctx.sessionNamed(req)) return ctx.fail(res, 403, "SESSION_ACTOR_REQUIRED");
    if (decision.mode === "activate") {
      const e = decision.engagement;
      const saved = saveEngagement(req, e, decision.next, `signed CRM engagement #${e.id} (opportunity #${o.id})`,
        { opportunityId: o.id, state: "active", activated: true });
      if (!saved) return ctx.fail(res, 500, "SAVE_FAILED");
      return res.json({ engagement: engagementPublic(e), opportunity: ctx.opportunityPublic(o) });
    }
    const id = ctx.allocateId();
    if (id === null) return ctx.fail(res, 500, "SAVE_FAILED");
    const e = insertEngagement(req,
      { id, opportunity: o, state: "active", now, actorId, depositReceived: decision.depositReceived, noticeDays: decision.noticeDays },
      (created) => `signed CRM opportunity #${o.id} (engagement #${created.id})`,
      { opportunityId: o.id, clientId: o.clientId, state: "active", handover: "queued" });
    if (!e) return ctx.fail(res, 500, "SAVE_FAILED");
    notifyHandoverQueued(req, e);
    res.status(201).json({ engagement: engagementPublic(e), opportunity: ctx.opportunityPublic(o) });
  }

  // ── G4 · the company's engagements (GET /engagements[?includeCancelled=1][&includeArchived=1]) ───
  // An archived client's engagements are listed only when asked for (operator, 28 Sep: the Clients tab's "Show
  // archived" rule). The figures (unsigned exposure, renewal summary) still count every engagement of the company.
  function list(req, res) {
    if (!ctx.accountCan(req.account, "crmFull")) return ctx.fail(res, 403, "CAPABILITY_DISABLED");
    const company = ctx.company(req, req.query?.companyId);
    if (!company.ok) return ctx.fail(res, company.status, company.code);
    const companyId = company.companyId;
    const includeCancelled = req.query?.includeCancelled === "1";
    const includeArchived = req.query?.includeArchived === "1";
    const nowMs = Date.now();
    const today = crmToday(nowMs);
    const records = ctx.records();
    const settings = settingsInForce();
    const opportunities = new Map(records.filter((r) => r.kind === "opportunity" && r.companyId === companyId).map((r) => [r.id, r]));
    const own = records.filter((r) => r.kind === "engagement" && r.companyId === companyId);
    const names = new Map(own.map((e) => [e.clientId, String(ctx.clientById(e.clientId)?.name ?? "")]));
    const engagements = own
      .filter((e) => (includeCancelled || e.state !== "cancelled") && (includeArchived || ctx.clientById(e.clientId)?.archived !== true))
      .sort((a, b) => names.get(a.clientId).localeCompare(names.get(b.clientId)) || a.id - b.id)
      .map((e) => engagementPublic(e, { nowMs, today, records, opportunities, settings }));
    // Unsigned exposure: annualised per currency by the shared totals function, never raw amounts summed across
    // currencies. The page renders this computed totals object as it is.
    const exchangeRate = ctx.exchangeRatePublic();
    const provisional = own.filter((e) => e.state === "provisional");
    // Round 5: the Renewals stats, over the company's active recurring terms (overdue, notice window, watching,
    // value at renewal), whatever includeCancelled says.
    res.json({ companyId, today, engagements,
      unsignedExposure: { count: provisional.length, totals: pipelineTotals(provisional.map((e) => e.sale), exchangeRate) },
      renewalSummary: crmRenewalSummary(own, { today, nowMs, exchangeRate, companyId }),
      exchangeRate });
  }

  // ── W3 · edit (PATCH /engagements/:id) ────────────────────────────────────────────────────────────
  // The fee while provisional, the term while the handover is queued, refused or failed with nothing delivered
  // (round 4b), notice and deposit until closed. The type is never editable; `companyId` is only a scope hint.
  function edit(req, res) {
    const b = ctx.body(req);
    const e = ctx.engagementAddressed(req, res, b);
    if (!e) return;
    const decision = decideEngagementPatch(e, b);
    if (!decision.ok) return refuse(res, decision);
    if (!ctx.sessionNamed(req)) return ctx.fail(res, 403, "SESSION_ACTOR_REQUIRED");
    const saved = saveEngagement(req, e, decision.next, `updated CRM engagement #${e.id}`, { changed: decision.changed });
    if (!saved) return ctx.fail(res, 500, "SAVE_FAILED");
    res.json({ engagement: engagementPublic(e) });
  }

  // ── W4 · complete an active one-time engagement (POST /engagements/:id/complete) ─────────────────
  // The handover is not touched: a completed one-off leaves the queue by its state. Round 4b: refused while a
  // handover attempt runs, and once a handover has recorded a delivery row or a project without finishing (retry it
  // first), so an unfinished handover's outcome stays in the queue (decideComplete).
  function complete(req, res) {
    const b = ctx.body(req);
    const e = ctx.engagementAddressed(req, res, b);
    if (!e) return;
    const decision = decideComplete(e, { now: new Date().toISOString(), actorId: Number(req.account.id) });
    if (!decision.ok) return refuse(res, decision);
    if (!ctx.sessionNamed(req)) return ctx.fail(res, 403, "SESSION_ACTOR_REQUIRED");
    const saved = saveEngagement(req, e, decision.next, `completed CRM engagement #${e.id}`, { state: "completed" });
    if (!saved) return ctx.fail(res, 500, "SAVE_FAILED");
    res.json({ engagement: engagementPublic(e) });
  }

  // ── W5 · follow-up of a completed one-off (POST /engagements/:id/follow-up) ─────────────────────────
  // "dismiss" records why there is none (a 1-512 character note); "create" adds a follow-up opportunity at
  // Assessment in the SAME commit that records the follow-up, and tells the client's Client Handler. The user
  // chooses the service and the fee (P0:272).
  function followUp(req, res) {
    const b = ctx.body(req);
    const e = ctx.engagementAddressed(req, res, b);
    if (!e) return;
    const actorId = Number(req.account.id);
    const now = new Date().toISOString();
    const decision = decideFollowUp(e, b, { client: ctx.clientById(e.clientId), templateById: ctx.templateById,
      templateReady: ctx.templateReady, openOpportunityFor: ctx.openOpportunityFor, now, actorId });
    if (!decision.ok) return refuse(res, decision);
    if (!ctx.sessionNamed(req)) return ctx.fail(res, 403, "SESSION_ACTOR_REQUIRED");
    if (decision.action === "dismiss") {
      const saved = saveEngagement(req, e, { followUp: decision.followUp }, `recorded no follow-up for CRM engagement #${e.id}`,
        { followUp: "dismissed" });
      if (!saved) return ctx.fail(res, 500, "SAVE_FAILED");
      return res.json({ engagement: engagementPublic(e) });
    }
    const client = decision.client;
    const id = ctx.allocateId();
    if (id === null) return ctx.fail(res, 500, "SAVE_FAILED");
    // The round-1b opportunity shape, exactly as the loader accepts it: its own batch, at Assessment, existing
    // (the client has an engagement, so it is existing by step 1 with no Odoo call).
    const opportunity = {
      kind: "opportunity", id, companyId: e.companyId, clientId: client.id, templateId: decision.templateId, batchId: id,
      source: decision.source, sale: decision.sale, stage: "assessment", term: null, lost: null, existingAtCreation: true,
      history: [{ event: "created", stage: "assessment", at: now, byAccountId: actorId }],
      version: 1, createdAt: now, createdByAccountId: actorId, updatedAt: now, updatedByAccountId: actorId,
    };
    const prior = structuredClone(e);
    const saved = ctx.commit(req, {
      apply: () => {
        ctx.records().push(opportunity);
        Object.assign(e, { followUp: { kind: "opportunity", opportunityId: id, at: now, byAccountId: actorId },
          version: e.version + 1, updatedAt: now, updatedByAccountId: actorId });
      },
      restore: () => {
        const records = ctx.records(); const at = records.indexOf(opportunity); if (at >= 0) records.splice(at, 1);
        for (const key of Object.keys(e)) delete e[key];
        Object.assign(e, prior);
      },
      message: `created follow-up CRM opportunity #${id} from engagement #${e.id}`,
      // recordId is the NEW opportunity, the largest id this write used (the sequence's audit-ledger floor).
      facts: { recordId: id, companyId: e.companyId, engagementId: e.id, clientId: client.id, templateId: decision.templateId, followUp: "opportunity" },
    });
    if (!saved) return ctx.fail(res, 500, "SAVE_FAILED");
    ctx.notifyNewOpportunities(req, client, [opportunity]);
    res.status(201).json({ engagement: engagementPublic(e), opportunity: ctx.opportunityPublic(opportunity) });
  }

  // ── Round 5 · renewals and lapse of an ACTIVE RECURRING term (routes 14-17, plan §2.3) ──────────────
  // Declared crmFull; the same check is repeated on the first line. The engagement is resolved from the stored
  // record (the page sends no companyId): 404 for another company's id, then VERSION_REQUIRED / VERSION_CONFLICT.
  // The shared state refusals (ENGAGEMENT_NOT_SIGNED, ENGAGEMENT_STATE, NOT_RECURRING) and every rule are the core
  // decisions'; the handlers address, commit and answer. No handler here reads or writes a delivery row or calls Odoo.

  // Route 14 · POST /engagements/:id/renewal/review { version, proposedAmount, note? }. Records the proposed fee
  // against the floor in force (stored with the review, so Reports never restate it); a new review clears an
  // earlier proposal. Below the floor a note is required (Q29: warn, not block).
  function review(req, res) {
    if (!ctx.accountCan(req.account, "crmFull")) return ctx.fail(res, 403, "CAPABILITY_DISABLED");
    const b = ctx.body(req);
    const e = ctx.engagementAddressed(req, res, b);
    if (!e) return;
    const decision = decideRenewalReview(e, b, { settings: settingsInForce(), now: new Date().toISOString(), actorId: Number(req.account.id) });
    if (!decision.ok) return refuse(res, decision);
    if (!ctx.sessionNamed(req)) return ctx.fail(res, 403, "SESSION_ACTOR_REQUIRED");
    const saved = saveEngagement(req, e, decision.next, `reviewed the renewal fee of CRM engagement #${e.id}`,
      { renewal: "reviewed", proposedAmount: decision.review.proposedAmount, floorPercent: decision.floorPercent, belowFloor: decision.belowFloor });
    if (!saved) return ctx.fail(res, 500, "SAVE_FAILED");
    res.json({ engagement: engagementPublic(e) });
  }

  // Route 15 · POST /engagements/:id/renewal/propose { version }. Needs a review (REVIEW_REQUIRED); already
  // proposed answers 200 { already: true }.
  function propose(req, res) {
    if (!ctx.accountCan(req.account, "crmFull")) return ctx.fail(res, 403, "CAPABILITY_DISABLED");
    const b = ctx.body(req);
    const e = ctx.engagementAddressed(req, res, b);
    if (!e) return;
    const decision = decideRenewalPropose(e, { now: new Date().toISOString(), actorId: Number(req.account.id) });
    if (!decision.ok) return refuse(res, decision);
    if (decision.already) return res.json({ already: true, engagement: engagementPublic(e) });
    if (!ctx.sessionNamed(req)) return ctx.fail(res, 403, "SESSION_ACTOR_REQUIRED");
    const saved = saveEngagement(req, e, decision.next, `recorded the renewal proposal of CRM engagement #${e.id}`,
      { renewal: "proposed" });
    if (!saved) return ctx.fail(res, 500, "SAVE_FAILED");
    res.json({ engagement: engagementPublic(e) });
  }

  // Route 16 · POST /engagements/:id/renewal/renew { version }. In ONE commit: the next term is pushed as a new
  // record chained by previousTermId (opportunityId null by construction, so the one-engagement-per-opportunity
  // rule never sees it and an older build still loads the store), and the old term becomes "renewed" with
  // renewal.nextTermId = the new id. Refused while a handover attempt runs or a delivery row is on record and
  // unfinished. The next term's handover (Q28): null when the old one is null or finished (the existing project
  // continues; no second one is made), else a fresh queued one (queuedBy "renew"). facts.recordId = the new id.
  function renew(req, res) {
    if (!ctx.accountCan(req.account, "crmFull")) return ctx.fail(res, 403, "CAPABILITY_DISABLED");
    const b = ctx.body(req);
    const e = ctx.engagementAddressed(req, res, b);
    if (!e) return;
    const actorId = Number(req.account.id);
    const now = new Date().toISOString();
    const settings = settingsInForce();
    // The overlap check excludes this term itself (exceptEngagementId), so only ANOTHER live term refuses.
    const decision = decideRenew(e, { records: ctx.records(), client: ctx.clientById(e.clientId), settings, now, actorId });
    if (!decision.ok) return refuse(res, decision);
    if (!ctx.sessionNamed(req)) return ctx.fail(res, 403, "SESSION_ACTOR_REQUIRED");
    const id = ctx.allocateId();
    if (id === null) return ctx.fail(res, 500, "SAVE_FAILED");
    // Built, and checked against the loader's rule, before anything is written: a throw answers 500 with no write.
    // The notice is copied from the old term (the setting's default only when the stored value is invalid).
    let successor;
    let oldChanges;
    try {
      successor = newRenewalTermRecord({ id, previous: e, amount: decision.amount, term: decision.term, handover: decision.handover,
        noticeDays: decision.noticeDays, defaultNoticeDays: settings.defaultNoticeDays, now, actorId });
      oldChanges = decision.oldChangesFor(id); // { state:"renewed", renewal:{ …, renewedAt, renewedByAccountId, nextTermId:id } }
    } catch (error) {
      console.error(`[crm] the next term #${id} of engagement #${e.id} was not built:`, error.message);
      return ctx.fail(res, 500, "SAVE_FAILED");
    }
    const handover = successor.handover && successor.handover.state === "queued" ? "queued" : "none";
    const prior = structuredClone(e);
    const saved = ctx.commit(req, {
      apply: () => {
        ctx.records().push(successor);
        Object.assign(e, oldChanges, { version: e.version + 1, updatedAt: now, updatedByAccountId: actorId });
      },
      restore: () => {
        const records = ctx.records(); const at = records.indexOf(successor); if (at >= 0) records.splice(at, 1);
        for (const key of Object.keys(e)) delete e[key];
        Object.assign(e, prior);
      },
      message: `renewed CRM engagement #${e.id} as engagement #${id}`,
      // recordId is the NEW term, the largest id this write used (the sequence's audit-ledger floor).
      facts: { recordId: id, companyId: e.companyId, previousTermId: e.id, amount: successor.sale.amount, handover },
    });
    if (!saved) return ctx.fail(res, 500, "SAVE_FAILED");
    if (handover === "queued") notifyHandoverQueued(req, successor);
    res.status(201).json({ engagement: engagementPublic(successor), previous: engagementPublic(e) });
  }

  // Route 17 · POST /engagements/:id/lapse { version, reasonKey, note? }. An active recurring term ends, at any
  // time (Q23: an early end too), with a reason from CRM_LAPSE_REASONS; "other" needs a note. Refused while a
  // handover attempt runs or a delivery row is on record and unfinished.
  function lapse(req, res) {
    if (!ctx.accountCan(req.account, "crmFull")) return ctx.fail(res, 403, "CAPABILITY_DISABLED");
    const b = ctx.body(req);
    const e = ctx.engagementAddressed(req, res, b);
    if (!e) return;
    const decision = decideLapse(e, b, { now: new Date().toISOString(), actorId: Number(req.account.id) });
    if (!decision.ok) return refuse(res, decision);
    if (!ctx.sessionNamed(req)) return ctx.fail(res, 403, "SESSION_ACTOR_REQUIRED");
    const saved = saveEngagement(req, e, decision.next, `recorded CRM engagement #${e.id} as lapsed`,
      { state: "lapsed", reasonKey: decision.next.lapse.reasonKey });
    if (!saved) return ctx.fail(res, 500, "SAVE_FAILED");
    res.json({ engagement: engagementPublic(e) });
  }

  return Object.freeze({ startWork, sign, list, edit, complete, followUp, review, propose, renew, lapse });
}
