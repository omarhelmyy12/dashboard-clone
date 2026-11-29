// NEW CRM, round 4b — the handover's background attempt (plan r4 §2.7 A-D).
//
// Route 13 (server/crm-handover.mjs) claims the handover in one synchronous commit (state in_progress and a new
// attempt), answers 202, and only then starts run(), which it never awaits. The attempt, in write order:
//   A  read-only checks through ctx.odoo, nothing written: the integration user sees the company; the Project
//      Manager's Odoo user, by email login only; the Odoo client (stored or linked: read by id; created: a marker
//      search FIRST, then the collision scan); an existing delivery for this client and service; the write
//      environment; the template again (it may have been deleted since the claim).
//   B  writes, all inside ctx.runHandoverScope, where every Odoo call is judged by the one CRM write gate:
//      B1 the Odoo client (create, adopt a marked one, link, or the stored one); B2 the delivery row and its claim;
//      B3 the project: a marker search before any create, adopting a project whose create committed in Odoo and
//      then failed here, once its company, client and Project Manager are read back; B4 the project and its tasks through the shared creator (ctx.activateDeliveryRow), which
//      reads the project back before the row turns active.
//   C  the outcome, in one commit. D  the Project Manager's notification, then its result.
// An intent is written BEFORE the Odoo create it covers and cleared only once that create is durable; a failed
// outcome never clears one. The marker searches run whether or not an intent exists, so the intent is diagnostic.
//
// ONE try/catch/finally: nothing escapes (nobody awaits this), the catch records "failed" at the current step and
// keeps any intent, and the finally releases the delivery-row claim, then the client key.
//
// ODOO. Reads through ctx.odoo (the CRM's read-only wrapper) and writes through ctx.odooWrite, only inside the
// scope; this module names no other way to Odoo. It imports the pure core, the vocabulary, the role model and the
// handover module's shared read helpers, never the main server file.

import { CRM_HANDOVER_OUTCOMES, CRM_NOTIFICATIONS } from "../shared/crm-vocabulary.mjs";
import { sameCompany } from "../shared/company-role-model.mjs";
import {
  CRM_LIVE_STATES, crmPmEligible, crmHandoverDelivered, crmHandoverRefusalState, crmPartnerLinkProblem, crmPartnerMarker,
  crmDeliveryRowFields,
} from "./crm-core.mjs";
import {
  crmOdooUserByEmail, integrationSeesCompany, crmPartnerScan, crmCommitHandover, crmHandoverOutcome, crmHandoverMessage,
  crmHandoverOutcomeCode, crmAttemptsWith,
} from "./crm-handover.mjs";

const positive = (v) => { const n = Number(v); return Number.isSafeInteger(n) && n > 0 ? n : null; };
const many2oneId = (v) => (Array.isArray(v) ? positive(v[0]) : positive(v));
const rowsOf = (v) => (Array.isArray(v) ? v : []);

// A refusal or failure the attempt records and stops at. Thrown (it unwinds out of the scope too) and caught once,
// in run(). `state` is set where the plan fixes it; otherwise a stop before the first write is recorded with
// crmHandoverRefusalState and one after it as "failed".
class HandoverStop {
  constructor(code, { state = null, retrySafe = true, candidates = null, projectId = null, detail = null, step = null } = {}) {
    Object.assign(this, { code, state, retrySafe, candidates, projectId, detail, step });
  }
}
const stop = (code, options) => new HandoverStop(code, options);

export function createCrmHandoverRunner(ctx) {
  const running = new Set();       // engagement ids whose attempt runs in this process
  const clientKeys = new Map();    // CRM client id -> { engagementId, token }: one Odoo-client write per client

  const engagementById = (id) => ctx.records().find((r) => r.kind === "engagement" && r.id === id) || null;
  const accountById = (id) => ctx.accounts().find((a) => Number(a?.id) === Number(id)) || null;
  const lastAttemptOf = (e) => { const list = Array.isArray(e?.handover?.attempts) ? e.handover.attempts : []; return list[list.length - 1] || null; };
  // This attempt still owns the handover: in progress, and the last attempt is this one.
  const owns = (e, attemptId) => Boolean(e) && e.handover?.state === "in_progress" && lastAttemptOf(e)?.attemptId === attemptId;
  const serviceOf = (e) => { const t = ctx.templateById(e.templateId); return t ? String(t.name || "") : null; };
  // Another CRM client of the company already linked to this Odoo contact, or null.
  const linkedElsewhere = (partnerId, companyId, clientId) => ctx.records().find((r) => r.kind === "client"
    && r.companyId === companyId && r.odooPartnerId === partnerId && r.id !== clientId)?.id ?? null;

  function clientKeyHolder(clientId) { return clientKeys.get(clientId)?.engagementId ?? null; }
  function takeClientKey(clientId, engagementId) {
    const key = { clientId, token: Symbol(`crm-client-${clientId}`) };
    clientKeys.set(clientId, { engagementId, token: key.token });
    return key;
  }
  function releaseClientKey(key) {
    if (key && clientKeys.get(key.clientId)?.token === key.token) clientKeys.delete(key.clientId);
  }
  function isRunning(engagementId) { return running.has(engagementId); }

  async function run(req, engagementId, attemptId, { clientKey = null } = {}) {
    running.add(engagementId);
    const st = { step: "checks", writing: false, deliveryId: null, token: null };
    try {
      const e = engagementById(engagementId);
      if (!owns(e, attemptId)) {
        console.error(`[crm] handover attempt ${attemptId} of engagement #${engagementId} no longer owns the handover; nothing was done`);
        return;
      }
      const done = await attempt(req, e, attemptId, st);
      finish(req, e, attemptId, done);
    } catch (error) {
      try { recordStop(req, engagementId, attemptId, st, error); } catch (inner) {
        console.error(`[crm] the failure of handover attempt ${attemptId} (engagement #${engagementId}) could not be recorded:`, inner?.message || inner);
      }
    } finally {
      if (st.token !== null) {
        try { ctx.releaseDeliveryRow(st.deliveryId, st.token); } catch (error) {
          console.error(`[crm] delivery row ${st.deliveryId} could not be released:`, error?.message || error);
        }
      }
      releaseClientKey(clientKey);
      running.delete(engagementId);
    }
  }

  // A and B. Returns { row, result } once the shared creator activated the row; throws a HandoverStop otherwise.
  async function attempt(req, e, attemptId, st) {
    const C = e.companyId;
    const client = ctx.clientById(e.clientId);
    if (!CRM_LIVE_STATES.includes(e.state) || !client) throw stop("ENGAGEMENT_STATE");
    const h = e.handover;
    const pmAccount = accountById(h.projectManagerAccountId);
    const pmAccountId = positive(pmAccount?.id);
    const choice = h.partnerChoice && typeof h.partnerChoice === "object" ? h.partnerChoice : {};

    // ── A · read-only checks ─────────────────────────────────────────────────────────────────────
    st.step = "checks";
    // A1 · the integration user can see the company (Q83).
    const seen = await integrationSeesCompany(ctx, C);
    if (!seen.ok) throw stop("ODOO_UNAVAILABLE");
    if (!seen.visible) throw stop("ODOO_COMPANY_NOT_VISIBLE");
    // A2 · the Project Manager's Odoo user, by email login only (Q59: never by name).
    if (!pmAccountId || !crmPmEligible(pmAccount, C)) throw stop("PM_NOT_ELIGIBLE");
    const link = await crmOdooUserByEmail(ctx, pmAccount, C);
    if (link.link === "unavailable") throw stop("ODOO_UNAVAILABLE");
    if (link.link !== "linked") throw stop("PM_NOT_LINKED");
    if (!link.inCompany) throw stop("PM_WRONG_COMPANY");
    const pmUid = link.uid;
    // A3 · the Odoo client. The mode comes from the stored client; the saved choice only says how to fill it.
    let mode; let partnerId = null;
    const stored = positive(client.odooPartnerId);
    if (stored) {
      if (choice.create === true || (choice.linkId !== undefined && positive(choice.linkId) !== stored)) throw stop("PARTNER_MISMATCH", { state: "failed", retrySafe: false });
      mode = "stored"; partnerId = stored;
    } else if (positive(choice.linkId)) {
      mode = "link"; partnerId = positive(choice.linkId);
    } else if (choice.create === true) {
      mode = "create";
    } else {
      throw stop("PARTNER_REQUIRED");
    }
    if (mode === "stored" || mode === "link") {
      let partner = null; let firm = null;
      try {
        const rows = await ctx.odoo("res.partner", "read", [[partnerId]], { fields: ["id", "name", "is_company", "company_id", "active"] });
        partner = rowsOf(rows).find((r) => Number(r?.id) === partnerId) || null;
        if (mode === "link") firm = await ctx.firmPartnerIds();
      } catch (error) {
        console.error(`[crm] handover of engagement #${e.id}: Odoo client ${partnerId} could not be read:`, error?.message || error);
        throw stop("ODOO_UNAVAILABLE");
      }
      const problem = crmPartnerLinkProblem(partner, C, firm, mode === "link" ? linkedElsewhere(partnerId, C, client.id) : null);
      if (problem) throw stop(problem);
    } else {
      // Create: ALWAYS the marker search first. A create that committed in Odoo and then failed here left this
      // client's marker on a contact, and that contact is adopted, never duplicated.
      let marked;
      try {
        marked = rowsOf(await ctx.odoo("res.partner", "search_read",
          [[["comment", "like", crmPartnerMarker(client.id)], ["company_id", "=", C], ["active", "in", [true, false]]]],
          { fields: ["id", "name", "active"], limit: 2 }));
      } catch (error) {
        console.error(`[crm] handover of engagement #${e.id}: the Odoo client marker search failed:`, error?.message || error);
        throw stop("ODOO_UNAVAILABLE");
      }
      if (marked.length >= 2) throw stop("PARTNER_MARKER_AMBIGUOUS", { state: "failed", retrySafe: false });
      if (marked.length === 1) {
        if (marked[0].active === false) throw stop("PARTNER_ARCHIVED", { state: "failed", retrySafe: false });
        partnerId = positive(marked[0].id);
        if (!partnerId) throw stop("ODOO_UNAVAILABLE");
        mode = "adopt";
      } else {
        const scan = await crmPartnerScan(ctx, { companyId: C, name: client.name, clientKey: client.nameKey, clientId: client.id });
        if (!scan.available || scan.truncated) throw stop("ODOO_UNAVAILABLE");
        const exact = scan.partners.filter((p) => p.match === "exact");
        if (exact.length) throw stop("PARTNER_EXISTS", { candidates: exact });
        const near = scan.partners.filter((p) => p.match === "near");
        if (near.length && choice.confirmNear !== true) throw stop("PARTNER_NEAR_MATCH", { candidates: near });
      }
    }
    // A4 · a delivery already running for this client and service (Q73), now that the client is known.
    if (partnerId !== null) {
      const existing = ctx.existingDeliveryFor({ partnerId, templateId: e.templateId, templateName: serviceOf(e) ?? "", exceptCrmEngagementId: e.id });
      if (existing) throw stop("EXISTING_PROJECT", { projectId: positive(existing.projectId) });
    }
    // A5 · the write environment, then the template again: one deleted since the claim refuses before any write.
    const problem = ctx.writeEnvironmentProblem();
    if (problem) throw stop(problem === "ODOO_NOT_TEST_DATABASE" || problem === "ODOO_READ_ONLY" ? "WRITE_GATE" : "RECOVERY_UNAVAILABLE");
    const template = ctx.deliveryTemplate(e.templateId, { allowArchived: crmHandoverDelivered(e.handover) });
    if (!template || !template.ok) throw stop(template?.code === "TEMPLATE_ARCHIVED" ? "TEMPLATE_ARCHIVED" : "TEMPLATE_MISSING");

    // ── B · writes, inside the one CRM scope ──────────────────────────────────────────────────────────
    const scope = { companyId: C, partnerId, pmUid, partnerMarker: crmPartnerMarker(client.id), projectMarker: null,
      allowPartnerCreate: mode === "create", allowProjectCreate: false, deliveryEngagementId: null, projectId: null,
      createdProjectIds: [], created: { partner: 0, project: 0 } };
    let entered = false;
    try {
      return await ctx.runHandoverScope(scope, async () => {
        entered = true;
        st.writing = true;
        return writes(req, e, attemptId, st, { client, mode, scope, pmUid, pmAccount, pmAccountId, template: template.template });
      });
    } catch (error) {
      // The scope refused to open (the switch or the write environment): nothing was written.
      if (!entered && !(error instanceof HandoverStop)) {
        if (error?.code === "WRITE_GATE") throw stop("WRITE_GATE");
        if (error?.code === "CRM_ODOO_WRITES_OFF") throw stop("CRM_ODOO_WRITES_OFF");
      }
      throw error;
    }
  }

  async function writes(req, e, attemptId, st, { client, mode, scope, pmUid, pmAccount, pmAccountId, template }) {
    const C = e.companyId;
    // B1 · the Odoo client. Route 13 is the only writer of client.odooPartnerId (PATCH refuses it).
    st.step = "partner";
    if (mode === "create") {
      if (!commitIntent(req, e, attemptId, "creating_partner", "partner")) throw stop("SAVE_FAILED");
      const created = positive(await ctx.odooWrite("res.partner", "create", [{ name: client.name, is_company: true, customer_rank: 1,
        company_id: C, comment: scope.partnerMarker }]));
      if (!created) throw new Error("Odoo did not return a valid contact id.");
      linkClient(req, e, client, created);
      // Read it back: the contact the client is now linked to must be what the handover asked for.
      const back = rowsOf(await ctx.odoo("res.partner", "read", [[created]], { fields: ["id", "name", "is_company", "company_id", "active"] }))
        .find((r) => Number(r?.id) === created) || null;
      const problem = crmPartnerLinkProblem(back, C, null, null);
      if (problem) throw stop(problem, { retrySafe: false });
      scope.partnerId = created;
    } else if (mode === "adopt" || mode === "link") {
      linkClient(req, e, client, scope.partnerId);
    }
    scope.partnerId = positive(client.odooPartnerId);
    if (!scope.partnerId) throw stop("PARTNER_REQUIRED");

    // B2 · the delivery row, found by its back-reference (never by a stored id alone), and its claim, held to the end.
    st.step = "delivery_row";
    let row = ctx.findDeliveryRow(e.id);
    if (!row) {
      let id = positive(e.handover.deliveryEngagementId);
      if (!id) {
        id = positive(ctx.allocateDeliveryId());
        if (!id) throw stop("DELIVERY_ID_UNAVAILABLE");
        // The id goes on the handover FIRST, so a row that is written and then lost is still reached by it.
        const saved = crmCommitHandover(ctx, req, e, (h) => ({ deliveryEngagementId: id, attempts: crmAttemptsWith(h.attempts, attemptId, { step: "delivery_row" }) }),
          `recorded delivery row #${id} for the handover of CRM engagement #${e.id}`, { facts: { deliveryEngagementId: id, attemptId } });
        if (!saved) throw stop("SAVE_FAILED");
      }
      const inserted = ctx.insertDeliveryRow(crmDeliveryRowFields({ engagement: e, client, template, pmAccount, pmUid,
        partnerId: scope.partnerId, deliveryId: id, now: new Date().toISOString() }));
      if (!inserted || !inserted.ok) {
        const code = inserted?.code || "DELIVERY_ROW_INVALID";
        throw stop(code, { retrySafe: code !== "DELIVERY_ID_TAKEN" });
      }
      row = ctx.findDeliveryRow(e.id);
      if (!row) throw stop("DELIVERY_ROW_MISSING");
    }
    if (positive(row.clientId) !== scope.partnerId || positive(row.companyId) !== C) throw stop("PARTNER_MISMATCH", { retrySafe: false });
    const token = ctx.claimDeliveryRow(row.id);
    if (!token) throw stop("DELIVERY_ROW_BUSY");
    st.token = token; st.deliveryId = row.id;
    scope.deliveryEngagementId = row.id;
    scope.projectMarker = typeof row.projectMarker === "string" && row.projectMarker ? row.projectMarker : null;
    scope.projectId = positive(row.projectId);
    // Before a project exists the PM may change: the row is re-pointed to this attempt's PM (C11).
    if (!positive(row.projectId) && (positive(row.managerId) !== pmUid || positive(row.projectManagerAccountId) !== pmAccountId)) {
      const moved = ctx.setDeliveryRowManager(row.id, token, { managerId: pmUid, projectManagerAccountId: pmAccountId });
      if (!moved || !moved.ok) throw stop(moved?.code || "SAVE_FAILED");
    }
    scope.pmUid = positive(row.managerId);

    // B3 · the project. With none on the row, ALWAYS a marker search first.
    st.step = "project";
    if (!positive(row.projectId)) {
      if (!scope.projectMarker) throw stop("DELIVERY_ROW_INVALID", { retrySafe: false });
      let marked;
      try {
        marked = rowsOf(await ctx.odoo("project.project", "search_read",
          [[["description", "like", scope.projectMarker], ["company_id", "=", C], ["active", "in", [true, false]]]],
          { fields: ["id", "active"], limit: 2 }));
      } catch (error) {
        console.error(`[crm] handover of engagement #${e.id}: the project marker search failed:`, error?.message || error);
        throw stop("ODOO_UNAVAILABLE");
      }
      if (marked.length >= 2) throw stop("PROJECT_MARKER_AMBIGUOUS", { retrySafe: false });
      if (marked.length === 1) {
        const projectId = positive(marked[0].id);
        if (!projectId) throw stop("ODOO_UNAVAILABLE");
        if (marked[0].active === false) throw stop("PROJECT_ARCHIVED", { retrySafe: false });
        let project;
        try {
          const rows = rowsOf(await ctx.odoo("project.project", "read", [[projectId]], { fields: ["company_id", "partner_id", "user_id"] }));
          project = rows.find((r) => Number(r?.id) === projectId) || rows[0] || null;
        } catch (error) {
          console.error(`[crm] handover of engagement #${e.id}: project ${projectId} could not be read back:`, error?.message || error);
          throw stop("ODOO_UNAVAILABLE");
        }
        if (!project || many2oneId(project.company_id) !== C || many2oneId(project.partner_id) !== scope.partnerId || !many2oneId(project.user_id)) {
          throw stop("PROJECT_MISMATCH", { retrySafe: false, projectId });
        }
        // Made by an earlier attempt under ANOTHER Project Manager (C11 let the PM change, since no project was on
        // record). Refused BEFORE adoption: no task is made in it, the row keeps no projectId, so the PM stays
        // changeable, and a retry with the PM it was made for adopts it. C1's read-back would refuse it only after the
        // tasks, with the PM then locked.
        if (many2oneId(project.user_id) !== scope.pmUid) {
          throw stop("PROJECT_OTHER_PM", { projectId, detail: projectMadeFor(e, pmAccountId) });
        }
        // Adopted by id, under the claim: the row's projectId is persisted through the creator's checkpoint.
        ctx.adoptDeliveryProject(row, projectId, token);
        scope.projectId = projectId;
      } else {
        if (!commitIntent(req, e, attemptId, "creating_project", "project")) throw stop("SAVE_FAILED");
        scope.allowProjectCreate = true;
      }
    }

    // B4 · the project (when none exists) and its tasks, through the shared creator, which reads the project back
    // before it activates the row.
    st.step = positive(scope.projectId) ? "tasks" : "project";
    const result = await ctx.activateDeliveryRow(row.id, token, {});
    if (!result || !result.ok) {
      throw stop(crmHandoverOutcomeCode(result?.code), { step: result?.step && result.step !== "store" ? result.step : st.step,
        retrySafe: result?.code !== "PROJECT_MISMATCH", projectId: positive(result?.projectId) });
    }
    return { row, result };
  }

  // The name of the Project Manager an earlier attempt's project was made for, for PROJECT_OTHER_PM: the PM of the
  // attempt that recorded the creating_project intent (a failed outcome keeps it), when that is another account.
  // null when it is not known; the text then names no one.
  function projectMadeFor(e, pmAccountId) {
    const h = e.handover || {};
    if (h.intent?.step !== "creating_project") return null;
    const made = (Array.isArray(h.attempts) ? h.attempts : []).find((a) => a?.attemptId === h.intent.attemptId);
    const accountId = positive(made?.projectManagerAccountId);
    const account = accountId && accountId !== pmAccountId ? accountById(accountId) : null;
    return account && account.name ? String(account.name) : null;
  }

  // The intent, written BEFORE the Odoo create it covers (plan r4 §2.6).
  function commitIntent(req, e, attemptId, intentStep, step) {
    return crmCommitHandover(ctx, req, e, (h, now) => ({ intent: { attemptId, step: intentStep, at: now },
      attempts: crmAttemptsWith(h.attempts, attemptId, { step }) }),
    `recorded the ${intentStep.replace("_", " ")} intent of CRM engagement #${e.id}`, { facts: { intent: intentStep, attemptId } });
  }

  // The client's Odoo contact, in ONE commit with the client's version and (for a created or adopted contact) the
  // partner intent cleared: that create is durable only once the link is. Re-checked synchronously at the commit.
  function linkClient(req, e, client, partnerId) {
    const current = positive(client.odooPartnerId);
    if (current === partnerId) return;
    if (current) throw stop("PARTNER_MISMATCH", { retrySafe: false });
    if (linkedElsewhere(partnerId, client.companyId, client.id) !== null) throw stop("PARTNER_ALREADY_LINKED", { retrySafe: false });
    const priorClient = structuredClone(client);
    const priorEngagement = structuredClone(e);
    const now = new Date().toISOString();
    const actorId = Number(req.account.id);
    const saved = ctx.commit(req, {
      apply: () => {
        Object.assign(client, { odooPartnerId: partnerId, version: client.version + 1, updatedAt: now, updatedByAccountId: actorId });
        const h = e.handover;
        e.handover = { ...h, odooPartnerId: partnerId, ...(h.intent?.step === "creating_partner" ? { intent: null } : {}) };
      },
      restore: () => {
        for (const key of Object.keys(client)) delete client[key];
        Object.assign(client, priorClient);
        for (const key of Object.keys(e)) delete e[key];
        Object.assign(e, priorEngagement);
      },
      message: `linked CRM client #${client.id} to Odoo contact ${partnerId} (handover of engagement #${e.id})`,
      facts: { recordId: client.id, companyId: client.companyId, odooPartnerId: partnerId, engagementId: e.id },
    });
    if (!saved) throw stop("SAVE_FAILED");
  }

  // C · the outcome, then D · the notification. The intents are durable by now: the project is on the row and the
  // client is linked.
  function finish(req, e, attemptId, { row, result }) {
    if (!owns(e, attemptId)) { console.error(`[crm] handover attempt ${attemptId} of engagement #${e.id} lost the handover before its outcome`); return; }
    const state = result.projectCreated ? "created" : "already_existed";
    const tasks = result.tasks && typeof result.tasks === "object" ? result.tasks : null;
    const n = Number(tasks?.created) || 0;
    const client = ctx.clientById(e.clientId);
    const saved = crmCommitHandover(ctx, req, e, (h, now) => ({
      state, deliveryEngagementId: row.id, odooProjectId: positive(result.projectId), odooPartnerId: positive(client?.odooPartnerId),
      intent: null,
      attempts: crmAttemptsWith(h.attempts, attemptId, { step: "tasks", result: state, code: null, endedAt: now }),
      outcome: crmHandoverOutcome({ code: null, message: state === "created" ? CRM_HANDOVER_OUTCOMES.created(n) : CRM_HANDOVER_OUTCOMES.alreadyExisted,
        step: null, tasks, projectExists: true, retrySafe: true, skippedAssignees: result.assignment?.skippedAssignees || [],
        assigneesUnverified: result.assignment?.assigneesUnverified === true, at: now }),
    }), `handed over CRM engagement #${e.id}: Odoo project ${positive(result.projectId)} (${state})`,
    { bump: true, facts: { handover: state, deliveryEngagementId: row.id, odooProjectId: positive(result.projectId), attemptId } });
    if (!saved) {
      console.error(`[crm] the outcome of handover attempt ${attemptId} (engagement #${e.id}, project ${result.projectId}) could not be saved; the handover shows as interrupted and a retry adopts the project`);
      return;
    }
    notify(req, e, positive(result.projectId));
  }

  // D (plan r4 §2.10): to the Project Manager only, by account id, after the outcome is durable; suppressed until the
  // CRM is released to everyone. Its own try/catch: a failed notification save throws, and never changes the outcome.
  function notify(req, e, projectId) {
    const pmId = positive(e.handover?.projectManagerAccountId);
    const pm = pmId ? accountById(pmId) : null;
    let notified;
    if (ctx.rollout() !== "all" || !pm || pm.status !== "active" || pm.roleKey === "client" || !sameCompany(pm, e.companyId)) {
      notified = "suppressed";
    } else {
      try {
        const client = ctx.clientById(e.clientId);
        const entry = ctx.pushNotification({ type: "crm_project_manager", audience: "all", targetAccountId: pmId, projectId,
          message: CRM_NOTIFICATIONS.projectManagerAssigned(client ? client.name : "", serviceOf(e) ?? "", projectId),
          dedupeKey: `crm:engagement:${e.id}:pm:${pmId}:project:${projectId}` });
        notified = entry ? "sent" : "failed";
        if (!entry) console.error(`[crm] the Project Manager notification for engagement #${e.id} was not saved`);
      } catch (error) {
        console.error(`[crm] the Project Manager notification for engagement #${e.id} failed:`, error?.message || error);
        notified = "failed";
      }
    }
    const saved = crmCommitHandover(ctx, req, e, (h) => ({ outcome: { ...(h.outcome || {}), notified } }),
      `recorded the Project Manager notification of CRM engagement #${e.id} (${notified})`, { facts: { notified } });
    if (!saved) console.error(`[crm] the notification result of engagement #${e.id} could not be saved`);
  }

  // The catch: a HandoverStop is recorded with its code; anything else as ODOO_WRITE_FAILED (or the known code it
  // carries) at the current step. projectExists comes from the row; any intent is kept.
  function recordStop(req, engagementId, attemptId, st, error) {
    const e = engagementById(engagementId);
    if (!owns(e, attemptId)) {
      console.error(`[crm] handover attempt ${attemptId} of engagement #${engagementId} ended (${error?.code || error?.message || error}) after losing the handover`);
      return;
    }
    const rowProject = positive(ctx.findDeliveryRow(e.id)?.projectId);
    let code; let state; let step = st.step; let retrySafe = true; let details = {};
    if (error instanceof HandoverStop) {
      code = crmHandoverOutcomeCode(error.code);
      step = error.step || st.step;
      retrySafe = error.retrySafe !== false;
      details = error;
      state = error.state || (st.writing ? "failed" : crmHandoverRefusalState(e.handover, code));
    } else {
      console.error(`[crm] handover attempt ${attemptId} of engagement #${e.id} failed at the ${st.step} step:`, error?.message || error);
      // A project whose create returned and whose task create then failed: the tasks step.
      if (step === "project" && rowProject) step = "tasks";
      code = crmHandoverOutcomeCode(error?.code);
      state = "failed";
    }
    const client = ctx.clientById(e.clientId);
    const saved = crmCommitHandover(ctx, req, e, (h, now) => ({
      state,
      odooPartnerId: positive(client?.odooPartnerId) ?? h.odooPartnerId ?? null,
      odooProjectId: rowProject ?? h.odooProjectId ?? null,
      attempts: crmAttemptsWith(h.attempts, attemptId, { step, result: state, code, endedAt: now }),
      outcome: crmHandoverOutcome({ code, step, retrySafe, at: now,
        message: crmHandoverMessage(code, { service: serviceOf(e), projectId: details.projectId ?? null, detail: details.detail ?? null, step }),
        projectExists: Boolean(rowProject || h.odooProjectId), candidates: details.candidates }),
    }), `the handover of CRM engagement #${e.id} ${state === "refused" ? "was refused" : "failed"} at the ${step} step (${code})`,
    { bump: true, facts: { handover: state, code, step, attemptId } });
    if (!saved) console.error(`[crm] the ${state} outcome of handover attempt ${attemptId} (engagement #${e.id}) could not be saved; it shows as interrupted`);
  }

  return Object.freeze({ run, isRunning, clientKeyHolder, takeClientKey });
}
