// Independent, test-only UID 1620 policy specification. This is deliberately not imported by the
// server: production enforcement has one catalog, while this external oracle detects policy edits.
const capability = (key, capabilities) => Object.freeze({
  key, authorityClass: "capability",
  capabilities: Object.freeze([...(Array.isArray(capabilities) ? capabilities : [capabilities])]),
});
const ownership = (key) => Object.freeze({ key, authorityClass: "ownership", capabilities: Object.freeze([]) });
const publicRoute = (key) => Object.freeze({ key, authorityClass: "public", capabilities: Object.freeze([]) });
const unbuilt = (key) => Object.freeze({ key, authorityClass: "unbuilt", capabilities: Object.freeze([]) });

export const UID1620_EXPECTED_ROUTE_POLICY = Object.freeze([
  capability("POST /integrations/odoo/client-contacts", "manageClientContacts"),
  capability("PUT /integrations/odoo/client-contacts/:id", "manageClientContacts"),
  capability("DELETE /integrations/odoo/client-contacts/:id", "manageClientContacts"),
  capability("PUT /integrations/odoo/users/:id/companies", "manageMembers"),
  // Round 7 retired the old CRM screen: its eight writes on /integrations/odoo/crm* and /activities/:msgId are gone (91 -> 83).
  capability("POST /integrations/odoo/tasks/:id/message", ["assignEmployees", "completeOwnTask", "viewPortal"]),
  capability("POST /integrations/odoo/tasks/:id/attachment", ["assignEmployees", "completeOwnTask", "viewPortal"]),
  capability("POST /integrations/odoo/named-templates", "createEngagement"),
  ownership("POST /integrations/odoo/notifications/read"),
  ownership("POST /integrations/odoo/personal-tasks"),
  ownership("PATCH /integrations/odoo/personal-tasks/:id"),
  ownership("DELETE /integrations/odoo/personal-tasks/:id"),
  ownership("POST /integrations/odoo/support/tickets"),
  capability("PATCH /integrations/odoo/support/tickets/:ticketId", "manageMembers"),
  capability("DELETE /integrations/odoo/support/tickets/:ticketId", "manageMembers"),
  ownership("PATCH /integrations/odoo/support/tickets/:ticketId/status"),
  ownership("POST /integrations/odoo/support/tickets/:ticketId/messages"),
  ownership("POST /integrations/odoo/support/tickets/:ticketId/attachments"),
  unbuilt("POST /nexora-ai/chat"),
  capability("PUT /integrations/odoo/named-templates/:id", "createEngagement"),
  capability("DELETE /integrations/odoo/named-templates/:id", "createEngagement"),
  capability("POST /integrations/odoo/services", ["createEngagement", "manageRoles"]),
  capability("PUT /integrations/odoo/services/:name", ["createEngagement", "manageRoles"]),
  capability("PATCH /integrations/odoo/services/:name/archive", ["createEngagement", "manageRoles"]),
  capability("DELETE /integrations/odoo/services/:name", ["createEngagement", "manageRoles"]),
  capability("PUT /integrations/odoo/email-config", "manageIntegrations"),
  capability("POST /integrations/odoo/invites", "manageMembers"),
  publicRoute("POST /integrations/odoo/invites/:token/complete"),
  capability("PUT /integrations/odoo/accounts/:id", "manageMembers"),
  capability("POST /integrations/odoo/accounts/:id/reset-password", "resetPassword"),
  capability("POST /integrations/odoo/accounts/:id/reset-password-link", "resetPassword"),
  capability("DELETE /integrations/odoo/accounts/:id", "manageMembers"),
  capability("POST /integrations/odoo/accounts/:id/invite-link", "manageMembers"),
  // Role split (round 3): enable a DISABLED account again. Declared manageMembers; the handler admits only the
  // exact Administrator.
  capability("POST /integrations/odoo/accounts/:id/status", "manageMembers"),
  ownership("POST /integrations/odoo/admin/account-reconciliation"),
  publicRoute("POST /integrations/odoo/signin"),
  publicRoute("POST /integrations/odoo/signout"),
  publicRoute("POST /integrations/odoo/password-reset/request"),
  publicRoute("POST /integrations/odoo/password-reset/complete"),
  capability("POST /integrations/odoo/roles", "manageRoles"),
  capability("PUT /integrations/odoo/roles/:key", "manageRoles"),
  capability("DELETE /integrations/odoo/roles/:key", "manageRoles"),
  capability("PATCH /integrations/odoo/tasks/:id/assign", "assignEmployees"),
  capability("PATCH /integrations/odoo/projects/:id/owner", "assignEmployees"),
  capability("POST /integrations/odoo/tasks/:id/complete", ["approveTaskCompletion", "assignEmployees"]),
  capability("POST /integrations/odoo/tasks/:id/submit-completion", ["assignEmployees", "completeOwnTask", "viewPortal"]),
  capability("POST /integrations/odoo/tasks/:id/approve-completion", "approveTaskCompletion"),
  capability("POST /integrations/odoo/tasks/:id/reject-completion", "approveTaskCompletion"),
  capability("PATCH /integrations/odoo/tasks/:id", ["assignEmployees", "editTaskDeadline", "editTaskPriority"]),
  capability("POST /integrations/odoo/tasks/:id/reopen", "approveTaskCompletion"),
  capability("POST /integrations/odoo/attachments/:id/share", "assignEmployees"),
  capability("DELETE /integrations/odoo/attachments/:id", "assignEmployees"),
  capability("POST /integrations/odoo/portal/prepare", "manageMembers"),
  capability("POST /integrations/odoo/notifications/scan-overdue", "runFirmWideJobs"),
  ownership("DELETE /integrations/odoo/admin/test-artifacts"),
  capability("PUT /integrations/odoo/automations/:id", "runFirmWideJobs"),
  capability("POST /integrations/odoo/automations/run", "runFirmWideJobs"),
  ownership("PATCH /integrations/odoo/tasks/:id/recurrence"),
  capability("PUT /integrations/odoo/engagements/:id", ["createEngagement", "assignEmployees"]),
  capability("DELETE /integrations/odoo/engagements/:id", "createEngagement"),
  capability("POST /integrations/odoo/engagements/:id/materialize", "createEngagement"),
  capability("POST /integrations/odoo/milestones/:id/close", "createEngagement"),
  capability("POST /integrations/odoo/milestones/:id/reopen", "createEngagement"),
  capability("POST /integrations/odoo/closings/scan", "createEngagement"),
  capability("POST /integrations/odoo/closing-signoffs", "signoffMonthlyClosing"),
  // New CRM, round 1a (docs/branches/t1-new-crm-r1a.md section 1.5).
  capability("POST /integrations/crm/clients", "crmPipeline"),
  capability("PATCH /integrations/crm/clients/:id", "crmPipeline"),
  // New CRM, round 1b (docs/branches/t1-new-crm-r1b.md section 1.8). Routes 10 and 11 also apply the
  // Settings rule (exact Administrator) in the handler, after this declared capability.
  capability("POST /integrations/crm/opportunities", "crmPipeline"),
  capability("PATCH /integrations/crm/opportunities/:id", "crmPipeline"),
  capability("POST /integrations/crm/opportunities/:id/stage", "crmPipeline"),
  capability("POST /integrations/crm/opportunities/:id/lost", "crmPipeline"),
  capability("POST /integrations/crm/opportunities/:id/reopen", "crmPipeline"),
  capability("PUT /integrations/crm/exchange-rate", "crmFull"),
  capability("PATCH /integrations/crm/services/:templateId", "crmFull"),
  // New CRM, rounds 2 and 3. Start work and Sign also require crmFull in the handler, after this capability.
  capability("POST /integrations/crm/opportunities/:id/start-work", "crmStartWork"),
  capability("POST /integrations/crm/opportunities/:id/sign", "crmSign"),
  capability("PATCH /integrations/crm/engagements/:id", "crmFull"),
  capability("POST /integrations/crm/engagements/:id/complete", "crmFull"),
  capability("POST /integrations/crm/engagements/:id/follow-up", "crmFull"),
  // New CRM, round 4b: the handover (docs/branches/t1-new-crm-r4.md). The handler checks crmAssignPm again first.
  capability("POST /integrations/crm/handovers/:id", "crmAssignPm"),
  // New CRM, rounds 5 and 6: the four renewal writes (handlers in server/crm-engagements.mjs) and the renewal
  // settings, whose handler also applies the Settings rule (exact Administrator) after this declared capability.
  capability("POST /integrations/crm/engagements/:id/renewal/review", "crmFull"),
  capability("POST /integrations/crm/engagements/:id/renewal/propose", "crmFull"),
  capability("POST /integrations/crm/engagements/:id/renewal/renew", "crmFull"),
  capability("POST /integrations/crm/engagements/:id/lapse", "crmFull"),
  capability("PUT /integrations/crm/renewal-settings", "crmFull"),
  // New CRM, round 8: retire a stale CRM delivery row (handler in server/crm-handover.mjs, which also requires the
  // exact Administrator after this declared capability).
  capability("POST /integrations/crm/delivery-rows/:id/retire", "crmFull"),
]);
