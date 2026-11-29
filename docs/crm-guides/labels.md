# CRM wording

The operator and the terminology owner fill in the last column, Agreed wording; a blank cell keeps the current wording.
This file is regenerated from the code by `node tools/crm-labels-export.mjs`; regenerating keeps every Agreed wording already filled in.

## CRM

| Key | Current wording | Where it appears | Agreed wording |
| --- | --- | --- | --- |
| `CRM_LABELS.eyebrow` | Clients and pipeline | CRM: the page header<br>Files: App.jsx |  |
| `CRM_LABELS.tabToday` | Today | CRM: the tab bar<br>Files: views/CrmHubView.jsx |  |
| `CRM_LABELS.tabRenewals` | Renewals | CRM: the tab bar<br>Files: views/CrmHubView.jsx |  |
| `CRM_LABELS.tabEngagements` | Engagements | CRM: the tab bar<br>Files: views/CrmHubView.jsx |  |
| `CRM_LABELS.tabClients` | Clients | CRM: the tab bar<br>Files: views/CrmHubView.jsx |  |
| `CRM_LABELS.tabReports` | Reports | CRM: the tab bar<br>Files: views/CrmHubView.jsx |  |
| `CRM_LABELS.comingLater` | This part of the CRM arrives in a later round. | CRM: a tab the account cannot use; CRM: the tab bar<br>Files: views/CrmHubView.jsx |  |
| `CRM_LABELS.tabHandover` | Handover | CRM: the tab bar<br>Files: views/CrmHubView.jsx |  |

## Any CRM screen (the page or tab does not open)

| Key | Current wording | Where it appears | Agreed wording |
| --- | --- | --- | --- |
| `CRM_ERRORS.CRM_NOT_RELEASED` | The CRM is not available to your account yet. | Any CRM screen (the page or tab does not open)<br>Files: server/index.js |  |

## Today tab

| Key | Current wording | Where it appears | Agreed wording |
| --- | --- | --- | --- |
| `CRM_LABELS.todayHint` | Needs attention today | Today tab<br>Files: views/CrmToday.jsx |  |
| `CRM_LABELS.openTab` | Open | Today tab<br>Files: views/CrmToday.jsx |  |
| `CRM_LABELS.loadTodayFailed` | Today could not be loaded. | Today tab<br>Files: views/CrmToday.jsx |  |
| `CRM_TODAY_DIGEST.overdue.label` | Terms expired with nothing signed | Today tab<br>Files: views/CrmToday.jsx |  |
| `CRM_TODAY_DIGEST.overdue.hint` | Working without a letter. Fix today. | Today tab<br>Files: views/CrmToday.jsx |  |
| `CRM_TODAY_DIGEST.notice_window.label` | Renewals inside the notice window | Today tab<br>Files: views/CrmToday.jsx |  |
| `CRM_TODAY_DIGEST.notice_window.hint` | Each needs a fee review before anything goes out. | Today tab<br>Files: views/CrmToday.jsx |  |
| `CRM_TODAY_DIGEST.unsigned.label` | Engagements with work started but unsigned | Today tab<br>Files: views/CrmToday.jsx |  |
| `CRM_TODAY_DIGEST.unsigned.hint` | Delivering on a Won deal with nothing signed. | Today tab<br>Files: views/CrmToday.jsx |  |
| `CRM_TODAY_DIGEST.stalled.label` | Deals stalled over 14 days | Today tab<br>Files: views/CrmToday.jsx |  |
| `CRM_TODAY_DIGEST.stalled.hint` | Mostly sitting after a verbal yes. | Today tab<br>Files: views/CrmToday.jsx |  |
| `CRM_TODAY_DIGEST.follow_up_due.label` | Finished projects with no follow-up | Today tab<br>Files: views/CrmToday.jsx |  |
| `CRM_TODAY_DIGEST.follow_up_due.hint` | Best moment to sell a retainer. | Today tab<br>Files: views/CrmToday.jsx |  |

## Pipeline tab

| Key | Current wording | Where it appears | Agreed wording |
| --- | --- | --- | --- |
| `CRM_LABELS.newLead` | New lead | Pipeline tab<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.leadClient` | Client | Pipeline tab: the New lead panel<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.leadClientHint` | Find the client, or create a new one. | Pipeline tab: the New lead panel<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.leadClientSearch` | Start typing a client name… | Pipeline tab: the New lead panel<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.leadNoClientMatch` | No client with that name yet. | Pipeline tab: the New lead panel<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.leadCreateClient` | Create a new client | Pipeline tab: the New lead panel<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.leadChangeClient` | Change | Pipeline tab: the New lead panel<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.leadServices` | Services | Pipeline tab: the New lead panel<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.leadServicesHint` | Pick services, then set how each one is being sold. | Pipeline tab: the New lead panel<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.leadServicesMany` | {n} services → {n} separate opportunities, each with its own type and value. | Pipeline tab: the New lead panel<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.leadStage` | Stage | Pipeline tab: the New lead panel<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.leadStageAuto` | set automatically | Pipeline tab: the New lead panel<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.leadCreate` | Create lead | Pipeline tab: the New lead panel<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.leadRemoveService` | Remove | Pipeline tab: the New lead panel<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.all` | All | Pipeline tab<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.searchPipeline` | Search client or service… | Pipeline tab<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.deals` | deals | Pipeline tab: the board<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.nothingHere` | Nothing here | Pipeline tab: the board; Pipeline tab: the Lost opportunities list<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.noMatches` | No matches | Pipeline tab: the board<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.existing` | Existing | Pipeline tab: the board<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.stalled` | Stalled over 14 days | Pipeline tab: the board<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.daysShort` | {n}d | Pipeline tab: the board<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.move` | Move | Pipeline tab: the board<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.moveTo` | Move to… | Pipeline tab: the board<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.markLost` | Lost | Pipeline tab: the board<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.reopen` | Reopen | Pipeline tab: the Lost opportunities list<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.showLost` | Show lost | Pipeline tab<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.lostTitle` | Lost opportunities | Pipeline tab: the Lost opportunities list<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.lostNote` | Note | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit)<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.lostNoteRequired` | Note (required for Other) | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit)<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.confirmLost` | Mark lost | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit)<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.reopenNote` | Why is it being reopened? | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit)<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.confirmReopen` | Reopen | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit)<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.wonTitle` | Won: record the term | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit)<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.confirmWon` | Mark won | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit)<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.termRecurring` | From {start}, {months} months<br>When {months} is 1: From {start}, 1 month | Pipeline tab: the board<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.termOneTime` | Ends {end} | Pipeline tab: the board<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.serviceArchivedTag` | Archived service | Pipeline tab: the board<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.moved` | Opportunity moved. | Pipeline tab<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.markedLost` | Opportunity marked lost. | Pipeline tab<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.reopened` | Opportunity reopened. | Pipeline tab<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.loadPipelineFailed` | The pipeline could not be loaded. | Pipeline tab<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.startWork` | Start work | Pipeline tab: the board<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.workStarted` | Work started | Pipeline tab: the board<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.workStartedNotice` | Work started. The client is in the handover queue. | Pipeline tab<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.lostCancelsWork` | Work has started: marking this lost cancels the unsigned engagement. | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit)<br>Files: views/CrmPipeline.jsx |  |
| `CRM_STAGE_HINTS.new` | Enquiry logged, source captured | Pipeline tab: the board<br>Files: views/CrmPipeline.jsx |  |
| `CRM_STAGE_HINTS.assessment` | Scope reviewed: you know the fee | Pipeline tab: the board<br>Files: views/CrmPipeline.jsx |  |
| `CRM_STAGE_HINTS.proposition` | Engagement letter sent | Pipeline tab: the board<br>Files: views/CrmPipeline.jsx |  |
| `CRM_STAGE_HINTS.won` | They said yes. Work may start; nothing is billable. | Pipeline tab: the board<br>Files: views/CrmPipeline.jsx |  |
| `CRM_ERRORS.SERVICES_INVALID` | Choose between 1 and 20 services. | Pipeline tab<br>Files: server/index.js |  |
| `CRM_ERRORS.SERVICE_DUPLICATED` | The same service is listed twice. | Pipeline tab<br>Files: server/index.js |  |
| `CRM_ERRORS.OPPORTUNITY_NOT_LOST` | This opportunity is not lost. | Pipeline tab<br>Files: server/index.js |  |
| `CRM_ERRORS.STAGE_INVALID` | That stage does not exist. | Pipeline tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.STAGE_UNCHANGED` | The opportunity is already at that stage. | Pipeline tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.STAGE_LOCKED` | A won opportunity cannot move back. Mark it lost instead. | Pipeline tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.TERM_NOT_EDITABLE` | The term is recorded when the opportunity is won. | Pipeline tab<br>Files: server/index.js |  |
| `CRM_ERRORS.OPPORTUNITY_SIGNED` | This opportunity is signed. Signing cannot be undone; the engagement lapses or is cancelled instead. | Pipeline tab<br>Files: server/index.js |  |
| `CRM_ERRORS.ENGAGEMENT_EXISTS` | Work has started or the deal is signed, so the opportunity can no longer be edited. Edit the engagement instead. | Pipeline tab<br>Files: server/index.js |  |
| `CRM_ERRORS.HANDOVER_PROJECT` | The handover has started or has made a delivery project, so this deal cannot be marked lost. | Pipeline tab<br>Files: server/index.js |  |

## Renewals tab

| Key | Current wording | Where it appears | Agreed wording |
| --- | --- | --- | --- |
| `CRM_LABELS.renewalsNote` | Renewals of CRM engagements only. Retainers set up before the CRM are not listed here. | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.statOverdue` | Overdue | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.statNoticeWindow` | In notice window | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.statWatching` | Watching | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.statValueAtRenewal` | Value at renewal | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.groupOverdue` | Overdue | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.groupNoticeWindow` | In the notice window | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.groupWatching` | Watching | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.colEnds` | Ends | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.colValue` | Value | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.colNoticeOpens` | Notice opens | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.daysOverdue` | {n}d overdue | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.daysLeft` | {n}d left | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.noticeDaysNote` | {n}-day notice | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.reviewFee` | Review fee | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.markProposed` | Mark proposed | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.markRenewed` | Mark renewed | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.markLapsed` | Lapsed | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.reviewTitle` | Review the fee: {client} | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.reviewLede` | {service} · term ends {end}. Nothing goes out until this is done. | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.proposedFee` | Proposed fee for the next term | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.reviewNote` | Note for the file | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.reviewNoteRequired` | Note (required below the floor) | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.floorHint` | {pct} on {last}: below your {floor}% floor, a real-terms cut. A note is required.<br>When {pct} is 1: +1.0% on {last}: below your {floor}% floor, a real-terms cut. A note is required.<br>When {below} is empty: {pct} on {last}: at or above your {floor}% floor. | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.saveReview` | Save review | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.reviewedNotice` | {client} reviewed at {amount}. | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.proposedNotice` | Proposal of {amount} to {client} recorded. | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.renewTitle` | Renew: {client} | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.renewLede` | The next term runs from {from} to {to} at {amount}. This term is closed as renewed. | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.confirmRenew` | Confirm renewed | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.renewedNotice` | {client} renewed at {amount}, to {end}. | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.lapseTitle` | Lapse: {client} | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.lapseLede` | A reason is required. | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.lapseReason` | Reason | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.lapseNote` | Note (required for Other) | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.confirmLapse` | Confirm lapse | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.lapsedNotice` | {client} lapsed. | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.feeHistory` | Fee history | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.proposedShort` | proposed | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.noRenewals` | Nothing is due for renewal. | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_LABELS.loadRenewalsFailed` | Renewals could not be loaded. | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_RENEWAL_STAGES.due` | Due | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_RENEWAL_STAGES.reviewed` | Reviewed | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_RENEWAL_STAGES.proposed` | Proposed | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_RENEWAL_STAGES.renewed` | Renewed | Renewals tab<br>Files: views/CrmRenewals.jsx |  |
| `CRM_ERRORS.NOT_RECURRING` | Only a recurring engagement is renewed or lapses; a one-time engagement is completed instead. | Renewals tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.REVIEW_REQUIRED` | Review the fee for the next term first. | Renewals tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.PROPOSAL_REQUIRED` | Record that the fee was proposed to the client first. | Renewals tab<br>Files: server/crm-core.mjs |  |

## Engagements tab

| Key | Current wording | Where it appears | Agreed wording |
| --- | --- | --- | --- |
| `CRM_LABELS.engNoteAgreed` | What was actually agreed. One record per service per client per term. | Engagements tab<br>Files: views/CrmEngagements.jsx |  |
| `CRM_LABELS.engNoteType` | Recurring or one-time lives here, not on the service. | Engagements tab<br>Files: views/CrmEngagements.jsx |  |
| `CRM_LABELS.engColType` | Type | Engagements tab<br>Files: views/CrmEngagements.jsx |  |
| `CRM_LABELS.engColTerm` | Term | Engagements tab<br>Files: views/CrmEngagements.jsx |  |
| `CRM_LABELS.engColValue` | Value | Engagements tab<br>Files: views/CrmEngagements.jsx |  |
| `CRM_LABELS.engColState` | State | Engagements tab<br>Files: views/CrmEngagements.jsx |  |
| `CRM_LABELS.workStartedOn` | work started {date} | Engagements tab<br>Files: views/CrmEngagements.jsx |  |
| `CRM_LABELS.stateUnsigned` | Unsigned · {n}d | Engagements tab<br>Files: views/CrmEngagements.jsx |  |
| `CRM_LABELS.stateTermExpired` | Term expired | Engagements tab<br>Files: views/CrmEngagements.jsx |  |
| `CRM_LABELS.renewalDueTag` | Renewal due | Engagements tab<br>Files: views/CrmEngagements.jsx |  |
| `CRM_LABELS.markComplete` | Mark complete | Engagements tab<br>Files: views/CrmEngagements.jsx |  |
| `CRM_LABELS.completedNotice` | Engagement completed. | Engagements tab<br>Files: views/CrmEngagements.jsx |  |
| `CRM_LABELS.followUp` | Follow up | Engagements tab<br>Files: views/CrmEngagements.jsx |  |
| `CRM_LABELS.followUpCreate` | Create follow-up opportunity | Engagements tab<br>Files: views/CrmEngagements.jsx |  |
| `CRM_LABELS.followUpDismiss` | No follow-up | Engagements tab<br>Files: views/CrmEngagements.jsx |  |
| `CRM_LABELS.followUpNote` | Why no follow-up? | Engagements tab<br>Files: views/CrmEngagements.jsx |  |
| `CRM_LABELS.followUpDue` | Finished, no follow-up yet | Engagements tab<br>Files: views/CrmEngagements.jsx |  |
| `CRM_LABELS.showCancelled` | Show cancelled | Engagements tab<br>Files: views/CrmEngagements.jsx |  |
| `CRM_LABELS.noEngagements` | No engagements yet. | Engagements tab<br>Files: views/CrmEngagements.jsx |  |
| `CRM_LABELS.loadEngagementsFailed` | The engagements could not be loaded. | Engagements tab<br>Files: views/CrmEngagements.jsx |  |
| `CRM_LABELS.engagementSaved` | Engagement saved. | Engagements tab<br>Files: views/CrmEngagements.jsx |  |
| `CRM_ERRORS.NOT_ONE_TIME` | Only a one-time engagement is completed; a recurring one runs to its term. | Engagements tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.SALE_LOCKED` | The fee is fixed once the engagement is signed. | Engagements tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.HANDOVER_STARTED` | The handover has started, so the term cannot change here. | Engagements tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.FOLLOW_UP_DONE` | The follow-up for this engagement is already recorded. | Engagements tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.ACTION_INVALID` | Choose to create a follow-up opportunity or to dismiss. | Engagements tab<br>Files: server/crm-core.mjs |  |

## Clients tab

| Key | Current wording | Where it appears | Agreed wording |
| --- | --- | --- | --- |
| `CRM_LABELS.newClient` | New client | Clients tab<br>Files: views/CrmHubView.jsx |  |
| `CRM_LABELS.archive` | Archive | Clients tab<br>Files: views/CrmHubView.jsx |  |
| `CRM_LABELS.unarchive` | Restore | Clients tab<br>Files: views/CrmHubView.jsx |  |
| `CRM_LABELS.countInFigures` | Count in figures | Clients tab<br>Files: views/CrmHubView.jsx |  |
| `CRM_LABELS.leftOutOfFiguresTag` | Left out of figures | Clients tab<br>Files: views/CrmHubView.jsx |  |
| `CRM_LABELS.noClients` | No clients yet. | Clients tab<br>Files: views/CrmHubView.jsx |  |
| `CRM_LABELS.statusColumn` | Status | Clients tab<br>Files: views/CrmHubView.jsx |  |
| `CRM_LABELS.handlerColumn` | Client Handler | Clients tab<br>Files: views/CrmHubView.jsx |  |
| `CRM_LABELS.odooColumn` | Odoo | Clients tab<br>Files: views/CrmHubView.jsx |  |
| `CRM_LABELS.updated` | Client updated. | Clients tab<br>Files: views/CrmHubView.jsx |  |
| `CRM_LABELS.servicesColumn` | Services | Clients tab<br>Files: views/CrmHubView.jsx |  |
| `CRM_LABELS.nothingActive` | nothing active | Clients tab<br>Files: views/CrmHubView.jsx |  |

## New client form (Clients tab, and Create a new client on the Pipeline tab)

| Key | Current wording | Where it appears | Agreed wording |
| --- | --- | --- | --- |
| `CRM_LABELS.clientName` | Client name | New client form (Clients tab, and Create a new client on the Pipeline tab)<br>Files: views/CrmHubView.jsx |  |
| `CRM_LABELS.clientHandler` | Client Handler | New client form (Clients tab, and Create a new client on the Pipeline tab)<br>Files: views/CrmHubView.jsx |  |
| `CRM_LABELS.dubaiClient` | Dubai-based client | New client form (Clients tab, and Create a new client on the Pipeline tab)<br>Files: views/CrmHubView.jsx |  |
| `CRM_LABELS.create` | Create client | New client form (Clients tab, and Create a new client on the Pipeline tab)<br>Files: views/CrmHubView.jsx |  |
| `CRM_LABELS.createAnyway` | Create anyway | New client form (Clients tab, and Create a new client on the Pipeline tab)<br>Files: views/CrmHubView.jsx |  |
| `CRM_LABELS.searchHint` | Search before creating: this stops duplicates. | New client form (Clients tab, and Create a new client on the Pipeline tab)<br>Files: views/CrmHubView.jsx |  |
| `CRM_LABELS.existsInCrm` | Already in the CRM | New client form (Clients tab, and Create a new client on the Pipeline tab)<br>Files: views/CrmHubView.jsx |  |
| `CRM_LABELS.similarInCrm` | Similar client in the CRM | New client form (Clients tab, and Create a new client on the Pipeline tab)<br>Files: views/CrmHubView.jsx |  |
| `CRM_LABELS.chooseHandler` | Choose a Client Handler | New client form (Clients tab, and Create a new client on the Pipeline tab)<br>Files: views/CrmHubView.jsx |  |
| `CRM_LABELS.created` | Client created. | New client form (Clients tab, and Create a new client on the Pipeline tab)<br>Files: views/CrmHubView.jsx |  |
| `CRM_ERRORS.PARTNER_INVALID` | That Odoo client cannot be linked: it must be an active client company in this company. | New client form (Clients tab, and Create a new client on the Pipeline tab)<br>Files: server/index.js |  |
| `CRM_ERRORS.PARTNER_ALREADY_LINKED` | That Odoo client is already linked to another CRM client. | New client form (Clients tab, and Create a new client on the Pipeline tab)<br>Files: server/index.js |  |
| `CRM_ERRORS.ODOO_CLIENT_EXISTS` | This client already exists in Odoo. Link it instead of creating a new one. | New client form (Clients tab, and Create a new client on the Pipeline tab)<br>Files: server/index.js |  |

## Reports tab

| Key | Current wording | Where it appears | Agreed wording |
| --- | --- | --- | --- |
| `CRM_LABELS.reportsWindow` | Rolling 12 months: {from} to {to} | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.mixTitle` | Where revenue came from | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.mixHint` | Signed value, rolling 12 months | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.mixUnattributed` | {n} signed engagements have no opportunity on record and are not in the bars.<br>When {n} is 1: 1 signed engagement has no opportunity on record and is not in the bars. | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.reportLostTitle` | Opportunities lost | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.reportLostHint` | Money you never had | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.reportLapsedTitle` | Retainers lapsed | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.reportLapsedHint` | Money you had and lost | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.reportNeverAdd` | Never add this to the table above. A lost pitch means the pricing was off. A lapsed retainer means something went wrong with work already being done. | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.funnelTitle` | Where deals die | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.funnelSigned` | Signed | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.statAverageUplift` | Average uplift at renewal, against your {floor}% floor | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.statRenewalRate` | Renewal rate by value | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.statWentOverdue` | Renewals that went overdue | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.statServicesPerClient` | Average services per client | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.upliftDetail` | {pairs} renewals, {below} below the floor<br>When {pairs} is 1: 1 renewal, {below} below the floor | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.overdueNowNote` | {n} overdue now, not counted | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.wentOverdueDetail` | {late} decided after the term ended, {now} overdue now | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.servicesTitle` | Services per client | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.servicesHint` | The cross-sell picture: a distribution, not an average | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.servicesN` | {n} services<br>When {n} is 1: 1 service | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.servicesFourPlus` | 4+ | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.dealsCount` | {n} deals<br>When {n} is 1: 1 deal | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.clientsCount` | {n} clients<br>When {n} is 1: 1 client | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.retainersCount` | {n} retainers<br>When {n} is 1: 1 retainer | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.ratesAtCurrent` | AED is converted at the current rate, for every period. | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.loadReportsFailed` | Reports could not be loaded. | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.dubaiTitle` | Dubai clients | Reports tab: the Dubai clients section<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.dubaiHint` | Clients tagged Dubai, per company. Figures are in AED; amounts billed in LE are shown beside them. | Reports tab: the Dubai clients section<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.dubaiCurrent` | Current | Reports tab: the Dubai clients section<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.dubaiProspective` | Prospective | Reports tab: the Dubai clients section<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.dubaiFormer` | Former | Reports tab: the Dubai clients section<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.dubaiCurrentHint` | Something is running now | Reports tab: the Dubai clients section<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.dubaiProspectiveHint` | Never signed | Reports tab: the Dubai clients section<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.dubaiFormerHint` | Signed before, nothing running now | Reports tab: the Dubai clients section<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.dubaiRunning` | {n} running | Reports tab: the Dubai clients section<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.statSignedInWindow` | Signed, rolling 12 months | Reports tab: the Dubai clients section<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.dubaiBilledInEgp` | billed in LE | Reports tab: the Dubai clients section<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.dubaiEgpNotConverted` | Amounts billed in LE are not converted. | Reports tab: the Dubai clients section<br>Files: views/CrmReports.jsx |  |
| `CRM_LABELS.dubaiNone` | No client is tagged Dubai. | Reports tab: the Dubai clients section<br>Files: views/CrmReports.jsx |  |
| `CRM_REVENUE_SOURCES.new_client` | New clients | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_REVENUE_SOURCES.expansion` | Expansion | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_REVENUE_SOURCES.reactivation` | Reactivation | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_REVENUE_SOURCES.renewal` | Renewals | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_REPORT_DEFINITIONS.mix` | Engagements signed in the last 365 days and not cancelled, each counted once: a renewal term; a new client (the client was not existing when the opportunity was created); a reactivation (an earlier retainer of the client had lapsed, and nothing of the client was running, when the opportunity was created); or an expansion (everything else); recurring fees are annualised, one-off work counts at its total, and signed work with no opportunity on record is counted but not drawn. Clients marked "Leave out of figures", and their deals, are not counted. | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_REPORT_DEFINITIONS.lost` | Opportunities marked lost in the last 365 days that are still lost today, valued at their annualised fee and grouped by reason. Clients marked "Leave out of figures", and their deals, are not counted. | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_REPORT_DEFINITIONS.lapsed` | Retainers lapsed in the last 365 days, valued at their annualised fee and grouped by reason; this is never added to the opportunities lost. Clients marked "Leave out of figures", and their deals, are not counted. | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_REPORT_DEFINITIONS.funnel` | Opportunities created in the last 365 days, each counted at every stage up to the furthest it has reached, plus those whose engagement is signed; each percentage is the share of the stage before. Clients marked "Leave out of figures", and their deals, are not counted. | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_REPORT_DEFINITIONS.uplift` | The simple average fee increase of the renewal terms signed in the last 365 days over the term each renewed; a renewal counts as below the floor by the floor in force when its fee was reviewed, and by the current floor only when no review is on record, so changing the floor never restates past figures. Clients marked "Leave out of figures", and their deals, are not counted. | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_REPORT_DEFINITIONS.renewalRate` | The annualised value of the terms renewed in the last 365 days, divided by that value plus the value of the terms lapsed in the same period; terms still overdue are not counted, and are shown beside the rate. Clients marked "Leave out of figures", and their deals, are not counted. | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_REPORT_DEFINITIONS.wentOverdue` | Terms renewed or lapsed in the last 365 days after their end date, plus the terms overdue today. Clients marked "Leave out of figures", and their deals, are not counted. | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_REPORT_DEFINITIONS.servicesPerClient` | Clients that are not archived and have at least one engagement running now (unsigned or active): how many each has running, and the average. Clients marked "Leave out of figures", and their deals, are not counted. | Reports tab<br>Files: views/CrmReports.jsx |  |
| `CRM_REPORT_DEFINITIONS.dubai` | Clients tagged Dubai that are not archived: current means something is running now, prospective means never signed, and former means signed before with nothing running now; figures are in AED, and amounts billed in LE are shown beside them and never converted. Clients marked "Leave out of figures", and their deals, are not counted. | Reports tab: the Dubai clients section<br>Files: views/CrmReports.jsx |  |

## Handover tab

| Key | Current wording | Where it appears | Agreed wording |
| --- | --- | --- | --- |
| `CRM_LABELS.queueTitle` | Handover queue | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.queueEmpty` | Nothing is waiting for handover. | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.queuedByStartWork` | work started | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.queuedBySign` | signed | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.loadQueueFailed` | The handover queue could not be loaded. | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.handoverSwitchOff` | Odoo writes are off. You can choose the Project Manager and the Odoo client now; they are saved. Once the operator turns Odoo writes on, open the row and press Start handover. | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.assignPm` | Assign Project Manager | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.startHandover` | Start handover | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.retryHandover` | Retry | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.waitingForSwitch` | Waiting for the Odoo switch | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.handoverReadyToStart` | Project Manager chosen, ready to start | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.stillRunning` | Still running — this can take several minutes; the page keeps checking. | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.retrySafe` | Retry is safe | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.handoverStep` | Step: {step} | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.handoverProject` | Project #{id} | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.handoverTasks` | Tasks {n} of {m} | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.handoverPm` | Project Manager: {name} | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.handoverAttempts` | {n} attempts, last {when}<br>When {n} is 1: 1 attempt, last {when}<br>When {when} is empty: {n} attempts | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.skippedAssignees` | Not auto-assigned (their Odoo user is not in this company): {list} | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.nearCandidates` | Similar clients in Odoo: {list} | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.handoverPmLabel` | Project Manager | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.choosePm` | Choose a Project Manager | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.pmLocked` | The project exists in Odoo, so its Project Manager is fixed. | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.handoverOdooClient` | Odoo client | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.linkedOdooContact` | Linked to Odoo contact #{id} | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.partnerSearch` | Search Odoo | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.partnerTruncated` | More clients match than can be shown. Type more of the name. | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.partnerNone` | No client company in Odoo matches this name. | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.partnerNotLinkable` | Cannot be linked | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.partnerChosen` | Will link to {name} | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.createInOdoo` | Create in Odoo | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.createBlockedExact` | This client already exists in Odoo. Link it, or restore it or set its company in Odoo, instead of creating a second one. | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.nearMatchConfirm` | None of these is this client | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.handedOver` | Handed over | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.showAllHandedOver` | Show all | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.handedOverNone` | Nothing has been handed over yet. | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.handedOverRecentNone` | Nothing was handed over in the last 14 days. | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.handoverAlreadyNotice` | This handover was already done. | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.handoverRecordedNotice` | The handover did not go ahead. The reason is shown on its row. | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.handoverStartedNotice` | Handover started. The row shows the outcome when it finishes. | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.handoverWaitingNotice` | Saved. Start the handover once Odoo writes are on. | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.handoverSendFailed` | The handover could not be sent. Try again. | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.retireDeliveryRow` | Retire delivery row | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.deliveryRetiredTag` | Delivery row retired | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.deliveryProjectMissing` | The Odoo project for this delivery no longer exists. Nothing was done. | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.deliveryProjectArchived` | The Odoo project for this delivery is archived. Nothing was done. | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.queuedByRenew` | renewed | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_HANDOVER_STATE_LABELS.queued` | Waiting for a Project Manager | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_HANDOVER_STATE_LABELS.in_progress` | In progress | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_HANDOVER_STATE_LABELS.refused` | Refused | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_HANDOVER_STATE_LABELS.failed` | Failed | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_HANDOVER_STATE_LABELS.interrupted` | Interrupted | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_HANDOVER_STATE_LABELS.created` | Project created | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_HANDOVER_STATE_LABELS.already_existed` | Project already existed | Handover tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_HANDOVER_STEPS.checks` | Checks | Handover tab; Handover tab: the outcome line on a handover's row<br>Also inside: CRM_LABELS.handoverStep; CRM_HANDOVER_OUTCOMES.ODOO_WRITE_FAILED<br>Files: server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_STEPS.partner` | Odoo client | Handover tab; Handover tab: the outcome line on a handover's row<br>Also inside: CRM_LABELS.handoverStep; CRM_HANDOVER_OUTCOMES.ODOO_WRITE_FAILED<br>Files: server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_STEPS.delivery_row` | Delivery row | Handover tab; Handover tab: the outcome line on a handover's row<br>Also inside: CRM_LABELS.handoverStep; CRM_HANDOVER_OUTCOMES.ODOO_WRITE_FAILED<br>Files: server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_STEPS.project` | Project | Handover tab; Handover tab: the outcome line on a handover's row<br>Also inside: CRM_LABELS.handoverStep; CRM_HANDOVER_OUTCOMES.ODOO_WRITE_FAILED<br>Files: server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_STEPS.tasks` | Tasks | Handover tab; Handover tab: the outcome line on a handover's row<br>Also inside: CRM_LABELS.handoverStep; CRM_HANDOVER_OUTCOMES.ODOO_WRITE_FAILED<br>Files: server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_STEPS.template` | Template | Handover tab; Handover tab: the outcome line on a handover's row<br>Also inside: CRM_LABELS.handoverStep; CRM_HANDOVER_OUTCOMES.ODOO_WRITE_FAILED<br>Files: server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_STEPS.store` | Saving | Handover tab; Handover tab: the outcome line on a handover's row<br>Also inside: CRM_LABELS.handoverStep; CRM_HANDOVER_OUTCOMES.ODOO_WRITE_FAILED<br>Files: server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_ERRORS.HANDOVER_BUSY` | Another engagement of this client is setting up its Odoo client right now. Try again when it finishes. | Handover tab<br>Files: server/crm-handover.mjs |  |
| `CRM_ERRORS.PARTNER_REQUIRED` | Choose the client's Odoo contact: link an existing one, or create it. | Handover tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.PARTNER_MISMATCH` | This client is already linked to an Odoo contact, and the handover uses that one. | Handover tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.PM_LOCKED` | The project already exists, so its Project Manager cannot change here. | Handover tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.ODOO_WRITES_OFF` | Odoo writes are off, so this handover cannot run now. Nothing was changed. | Handover tab<br>Files: server/crm-handover.mjs |  |
| `CRM_ERRORS.ROW_NOT_STALE` | The Odoo project for this delivery still exists and is not archived, so the delivery row was not retired. | Handover tab<br>Files: server/crm-core.mjs, server/crm-handover.mjs |  |
| `CRM_ERRORS.NOT_A_CRM_ROW` | This delivery row does not belong to the CRM, so it cannot be retired here. Nothing was changed. | Handover tab<br>Files: server/crm-core.mjs, server/crm-handover.mjs |  |
| `CRM_ERRORS.HANDOVER_NOT_DONE` | This delivery row is not the finished handover of its CRM engagement, so it cannot be retired. Nothing was changed. | Handover tab<br>Files: server/crm-handover.mjs |  |
| `CRM_HANDOVER_OUTCOMES.ODOO_WRITES_OFF` | Odoo writes are off. The Project Manager and client choice are saved; start the handover again once the operator turns Odoo writes on. This attempt made no Odoo call. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover.mjs, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.TEMPLATE_MISSING` | No usable project template exists for "{service}". A template has to be written for it before it can be handed over. Nothing was created.<br>When {service} is empty: No usable project template exists for this service. A template has to be written for it before it can be handed over. Nothing was created. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover-run.mjs, server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.TEMPLATE_ARCHIVED` | The template for "{service}" is archived. Restore it in Settings before handing this over. Nothing was created.<br>When {service} is empty: The template for this service is archived. Restore it in Settings before handing this over. Nothing was created. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover-run.mjs, server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.TERM_INVALID` | The term cannot be handed over: no start date is recorded, or it is after the agreed end date. Fix the term, then try again. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-core.mjs, server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.PM_NOT_ELIGIBLE` | That person cannot be a Project Manager in this company. Choose someone from the Project Manager list. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover-run.mjs, server/crm-handover.mjs, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.PM_NOT_LINKED` | The Project Manager has no Odoo user whose login is their email address, or two Odoo users share it. Fix the Odoo user, then try again. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover-run.mjs, server/crm-handover.mjs, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.PM_WRONG_COMPANY` | The Project Manager's Odoo user does not belong to this company in Odoo. Add the company to that user in Odoo, then try again. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover-run.mjs, server/crm-handover.mjs, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.ODOO_COMPANY_NOT_VISIBLE` | The Odoo integration user cannot see this company, so nothing was created. Give it access in Odoo, then try again. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover-run.mjs, server/crm-handover.mjs, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.ODOO_UNAVAILABLE` | Odoo could not be reached, so the handover stopped. Try again; nothing is made twice. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-core.mjs, server/crm-handover-run.mjs, server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.EXISTING_PROJECT` | This client already has a delivery project for this service (Odoo project #{projectId}). A second one was not created.<br>When {projectId} is empty: This client already has a delivery row for this service that is not completed. A second project was not created. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover-run.mjs, server/crm-handover.mjs, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.WRITE_GATE` | This server may not write to this Odoo database right now. Nothing was created. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover-run.mjs, server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.RECOVERY_UNAVAILABLE` | Project creation is paused: the project recovery ledger is unavailable. Nothing was created. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover-run.mjs, server/crm-handover.mjs, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.PARTNER_INVALID` | That Odoo client cannot be linked: it was not found, or it is one of the firm's own companies. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-core.mjs, server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.PARTNER_NOT_A_COMPANY` | That Odoo contact is a person, not a company. Link the client company instead. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-core.mjs, server/crm-handover.mjs, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.PARTNER_WRONG_COMPANY` | That Odoo client belongs to another company, or to none. Link a client of this company. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-core.mjs, server/crm-handover.mjs, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.PARTNER_ARCHIVED` | That Odoo client is archived. Restore it in Odoo, then try again. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-core.mjs, server/crm-handover-run.mjs, server/crm-handover.mjs, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.PARTNER_ALREADY_LINKED` | That Odoo client is already linked to another CRM client. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-core.mjs, server/crm-handover-run.mjs, server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.PARTNER_MARKER_AMBIGUOUS` | Two Odoo clients carry this client's CRM marker. Archive or merge the extra one in Odoo, then try again. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover-run.mjs, server/crm-handover.mjs, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.PARTNER_EXISTS` | This client already exists in Odoo (it may be archived or have no company). Link it, restore it, or set its company in Odoo; a second one was not created. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover-run.mjs, server/crm-handover.mjs, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.PARTNER_NEAR_MATCH` | Odoo has clients with similar names. Check them; if none is this client, confirm that and start the handover again. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover-run.mjs, server/crm-handover.mjs, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.PARTNER_MISMATCH` | The CRM client was linked to another Odoo client while this handover ran. Start the handover again. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-core.mjs, server/crm-handover-run.mjs, server/crm-handover.mjs, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.PARTNER_REQUIRED` | The delivery row has no Odoo client. Start the handover again. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-core.mjs, server/crm-handover-run.mjs, server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.DELIVERY_ID_UNAVAILABLE` | A delivery-row number could not be issued. Nothing was created in Odoo; try again. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover-run.mjs, server/crm-handover.mjs, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.DELIVERY_ID_TAKEN` | The delivery-row number is already used by another row. An administrator must check the delivery rows. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.DELIVERY_ROW_BUSY` | The delivery row is busy with another run (the monthly job or a manual run). Try again in a few minutes. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover-run.mjs, server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.DELIVERY_ROW_INVALID` | The delivery row could not be written. Nothing more was created in Odoo; try again. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover-run.mjs, server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.DELIVERY_ROW_MISSING` | The delivery row was not found. Start the handover again. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover-run.mjs, server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.NOT_A_CRM_ROW` | The delivery row does not belong to the CRM. An administrator must check the delivery rows. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-core.mjs, server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.DELIVERY_ROW_NOT_CLAIMED` | The delivery row was not held by this attempt. Start the handover again. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.DELIVERY_ROW_STATE` | The delivery row is not pending or active. An administrator must check the delivery rows. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.PM_LOCKED` | The project already exists, so its Project Manager cannot change here. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-core.mjs, server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.SAVE_FAILED` | A change could not be saved, so the handover stopped. Try again; nothing is made twice. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-engagements.mjs, server/crm-handover-run.mjs, server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.PROJECT_MISMATCH` | The Odoo project found for this handover belongs to another company, client or Project Manager. An administrator must check it in Odoo. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover-run.mjs, server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.PROJECT_OTHER_PM` | The Odoo project already made for this handover belongs to {name}, not to the Project Manager chosen now. Start the handover again with {name} as Project Manager; nothing was added to the project.<br>When {name} is empty: The Odoo project already made for this handover belongs to another Project Manager. Start the handover again with the Project Manager it was made for; nothing was added to the project. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover-run.mjs, server/crm-handover.mjs, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.PROJECT_ARCHIVED` | The Odoo project made for this handover is archived. Restore it in Odoo, then try again. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover-run.mjs, server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.PROJECT_MARKER_AMBIGUOUS` | Two Odoo projects carry this handover's marker. Archive the extra one in Odoo, then try again. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover-run.mjs, server/crm-handover.mjs, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.COMPANY_REQUIRED` | The delivery row has no company. An administrator must check the delivery rows. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-core.mjs, server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.MANAGER_REQUIRED` | The delivery row has no Project Manager. Start the handover again. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.STAGE_UNAVAILABLE` | A task stage could not be found or made in the project. Try again. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.TASKS_INCOMPLETE` | The project exists but its tasks are incomplete ({detail}). Retry to add the missing ones.<br>When {detail} is empty: The project exists but its tasks are incomplete. Retry to add the missing ones. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.CRM_ODOO_HANDOVER_REFUSED` | An Odoo call the handover may not make was refused before it reached Odoo. An administrator must check the server log. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.CRM_ODOO_WRITES_OFF` | Odoo writes are off, so the handover stopped before writing anything. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover-run.mjs, server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.ENGAGEMENT_STATE` | The engagement is no longer unsigned or active, so it cannot be handed over. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-core.mjs, server/crm-handover-run.mjs, server/crm-handover.mjs, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.ODOO_WRITE_FAILED` | The handover stopped at the {step} step: a call to Odoo or a save did not complete. Retry is safe: it looks for what was already made before creating anything. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.created` | Project created in Odoo with {n} tasks.<br>When {n} is 1: Project created in Odoo with 1 task. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover-run.mjs, server/crm-handover.mjs, views/CrmHandover.jsx |  |
| `CRM_HANDOVER_OUTCOMES.alreadyExisted` | The project already existed in Odoo. It is linked to this engagement and its tasks are complete. | Handover tab: the outcome line on a handover's row<br>Files: server/crm-handover-run.mjs, server/crm-handover.mjs, views/CrmHandover.jsx |  |

## Workload tab

| Key | Current wording | Where it appears | Agreed wording |
| --- | --- | --- | --- |
| `CRM_LABELS.workloadHint` | Open Odoo tasks of each person who can be a Project Manager in this company. | Workload tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.colPerson` | Person | Workload tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.colOpenTasks` | Open tasks | Workload tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.colDueThisMonth` | Due by month end | Workload tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.colOverdue` | Overdue | Workload tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.colOwnedProjects` | Projects owned | Workload tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.workloadOdooDown` | Odoo could not be reached. Open task counts are unknown. | Workload tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.workloadCompanyNotVisible` | The Odoo integration user cannot see this company. Open task counts are unknown. | Workload tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.workloadTruncated` | at least {n} | Workload tab<br>Files: views/CrmHandover.jsx |  |

## Settings

| Key | Current wording | Where it appears | Agreed wording |
| --- | --- | --- | --- |
| `CRM_LABELS.rolesPositionNote` | CRM positions hold these through their position, whatever this row says. To take them from one person, deny them in that person's capabilities on the Organisation page. | Settings: Roles & Positions, the CRM row<br>Files: views/SettingsView.jsx |  |
| `CRM_LABELS.rolesPositionRowNote` | This position's CRM access is exactly what is ticked here; unticking removes it from everyone in this position. | Settings: Roles & Positions, the CRM row<br>Files: views/SettingsView.jsx |  |
| `CRM_LABELS.rolesPageByPrivilege` | opens with the pipeline or the handover queue | Settings: Roles & Positions, the CRM row<br>Files: views/SettingsView.jsx |  |
| `CRM_LABELS.settingsCrmTitle` | CRM | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsCrmLede` | The exchange rate used for pipeline totals, how each service appears in the CRM, and the renewal settings. | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsRateTitle` | AED to EGP rate | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsRateHint` | Used only to convert AED amounts into EGP totals. It is never fetched from anywhere: set it here. | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsRate` | EGP per 1 AED | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsRateDate` | Rate date | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsRateNone` | No rate set. AED amounts are shown separately. | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsRateCurrent` | Current: {rate} EGP per AED (rate of {asOf}) | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsRateSave` | Save rate | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsRateClear` | Clear rate | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsServicesTitle` | Services in the CRM | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsServicesHint` | A service is offered in the CRM once it has a family and a suggested type. | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsFamily` | Family | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsSuggestedType` | Suggested type | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsNotSet` | Not set | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsNotOffered` | not offered in the CRM | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsOffered` | offered in the CRM | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsSave` | Save | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsRenewalTitle` | Renewals | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsRenewalHint` | The fee floor and the suggested uplift used when a renewal fee is reviewed, and the notice period a new recurring engagement starts with. Engagements already signed keep their own notice. | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsFeeFloor` | Fee floor (%) | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsUplift` | Suggested uplift (%) | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsNoticeDefault` | Default notice (days) | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsDefault` | Default: {n} | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsRenewalNotSet` | Not set: the defaults apply. | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsRenewalStored` | Saved {when}. | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsRenewalSave` | Save renewal settings | Settings: the CRM section<br>Files: views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.settingsRenewalSaved` | Renewal settings saved. | Settings: the CRM section<br>Files: App.jsx |  |
| `CRM_ERRORS.RATE_INVALID` | The rate must be a positive number with up to 4 decimal places. | Settings: the CRM section<br>Files: server/crm-core.mjs, server/index.js |  |
| `CRM_ERRORS.DATE_INVALID` | The rate date must be a real date, and not in the future. | Settings: the CRM section<br>Files: server/index.js |  |
| `CRM_ERRORS.SETTINGS_UNAVAILABLE` | The CRM settings file could not be read, so it cannot be changed. A copy was kept in backups. | Settings: the CRM section<br>Files: server/index.js |  |
| `CRM_ERRORS.TEMPLATE_IN_USE` | This service is used by CRM opportunities. Archive it instead. | Settings: Services & checklists<br>Files: server/index.js |  |
| `CRM_ERRORS.RENEWAL_SETTINGS_UNAVAILABLE` | The renewal settings file could not be read, so it cannot be changed. The defaults apply, and a copy was kept in backups. | Settings: the CRM section<br>Files: server/index.js, views/CrmSettingsSection.jsx |  |
| `CRM_ERRORS.SETTING_INVALID` | Each renewal setting must be a whole number within its range. | Settings: the CRM section<br>Files: server/crm-core.mjs |  |

## Notifications

| Key | Current wording | Where it appears | Agreed wording |
| --- | --- | --- | --- |
| `CRM_NOTIFICATIONS.clientHandler` | You are the Client Handler for {clientName}. | Notifications: the bell at the top of every page<br>Sent after an action on: Clients tab; New client form (Clients tab, and Create a new client on the Pipeline tab)<br>Files: App.jsx, server/index.js |  |
| `CRM_NOTIFICATIONS.newOpportunities` | New opportunity for {clientName}: {count} services.<br>When {count} is 1: New opportunity for {clientName}: 1 service. | Notifications: the bell at the top of every page<br>Sent after an action on: Pipeline tab; Engagements tab<br>Files: App.jsx, server/index.js |  |
| `CRM_NOTIFICATIONS.handoverQueued` | {clientName} is waiting for handover: {serviceName}. | Notifications: the bell at the top of every page<br>Sent after an action on: Pipeline tab; Renewals tab; Engagements tab<br>Files: App.jsx, server/crm-engagements.mjs |  |
| `CRM_NOTIFICATIONS.projectManagerAssigned` | You are the Project Manager for {clientName}: {serviceName} (Odoo project #{projectId}). | Notifications: the bell at the top of every page<br>Sent after an action on: Handover tab<br>Files: App.jsx, server/crm-handover-run.mjs |  |

## Not on a page

| Key | Current wording | Where it appears | Agreed wording |
| --- | --- | --- | --- |
| `CRM_ERRORS.CRM_ODOO_WRITES_OFF` | Odoo writes from the CRM handover are switched off, so this delivery row cannot be materialized now. | Not on a page: only after a by-hand request, which no screen sends, that adds a month's tasks to a CRM delivery row<br>Files: server/index.js |  |
| `CRM_ERRORS.TASKS_INCOMPLETE` | Some of this delivery row's task batches are still incomplete. The progress is saved; run it again, or check the listed periods in Odoo. | Not on a page: only after a by-hand request, which no screen sends, that adds a month's tasks to a CRM delivery row<br>Files: server/index.js |  |
| `CRM_ERRORS.DELIVERY_PROJECT_MISSING` | The Odoo project for this delivery no longer exists, so nothing was done. The Administrator can retire this delivery row. | Not on a page: only after a by-hand request, which no screen sends, that adds a month's tasks to a CRM delivery row<br>Files: server/index.js |  |
| `CRM_ERRORS.DELIVERY_PROJECT_ARCHIVED` | The Odoo project for this delivery is archived, so nothing was done. The Administrator can retire this delivery row. | Not on a page: only after a by-hand request, which no screen sends, that adds a month's tasks to a CRM delivery row<br>Files: server/index.js |  |

## Shared by several screens

### Labels and messages

| Key | Current wording | Where it appears | Agreed wording |
| --- | --- | --- | --- |
| `CRM_LABELS.navLabel` | CRM | Sidebar: the page list; Settings: Roles & Positions, the CRM row; Client Contacts page: the empty directory<br>Files: lib/constants.js, views/ContactsView.jsx |  |
| `CRM_LABELS.title` | CRM | CRM: the page header; Settings: the CRM section<br>Files: App.jsx, views/CrmSettingsSection.jsx |  |
| `CRM_LABELS.tabPipeline` | Pipeline | CRM: the tab bar; Client Contacts page: the empty directory<br>Files: views/ContactsView.jsx, views/CrmHubView.jsx |  |
| `CRM_LABELS.statusProspect` | Prospect | Clients tab; Reports tab: the Dubai clients section<br>Files: server/index.js, views/CrmReports.jsx |  |
| `CRM_LABELS.dubaiTag` | Dubai | Pipeline tab: the New lead panel; Renewals tab; Engagements tab; Clients tab; Handover tab<br>Files: views/CrmEngagements.jsx, views/CrmHandover.jsx, views/CrmHubView.jsx, views/CrmPipeline.jsx, views/CrmRenewals.jsx |  |
| `CRM_LABELS.linkedOdoo` | Linked to Odoo | Clients tab; New client form (Clients tab, and Create a new client on the Pipeline tab); Handover tab<br>Files: views/CrmHandover.jsx, views/CrmHubView.jsx |  |
| `CRM_LABELS.notLinked` | Not linked | Clients tab; Handover tab<br>Files: views/CrmHandover.jsx, views/CrmHubView.jsx |  |
| `CRM_LABELS.archived` | Archived | Pipeline tab: the board; Pipeline tab: the Lost opportunities list; Engagements tab; Clients tab; New client form (Clients tab, and Create a new client on the Pipeline tab); Handover tab<br>Files: views/CrmEngagements.jsx, views/CrmHandover.jsx, views/CrmHubView.jsx, views/CrmPipeline.jsx |  |
| `CRM_LABELS.showArchived` | Show archived | Pipeline tab; Engagements tab; Clients tab<br>Files: views/CrmEngagements.jsx, views/CrmHubView.jsx, views/CrmPipeline.jsx |  |
| `CRM_LABELS.leaveOutOfFigures` | Leave out of figures | Clients tab; Reports tab; Reports tab: the Dubai clients section<br>Also inside: CRM_REPORT_DEFINITIONS (9 entries)<br>Files: views/CrmHubView.jsx, views/CrmReports.jsx |  |
| `CRM_LABELS.edit` | Edit | Pipeline tab: the board; Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Engagements tab; Clients tab<br>Files: views/CrmEngagements.jsx, views/CrmHubView.jsx, views/CrmPipeline.jsx |  |
| `CRM_LABELS.save` | Save | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Engagements tab; Clients tab; Handover tab<br>Files: views/CrmEngagements.jsx, views/CrmHandover.jsx, views/CrmHubView.jsx, views/CrmPipeline.jsx |  |
| `CRM_LABELS.cancel` | Cancel | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Pipeline tab: the New lead panel; Renewals tab; Engagements tab; Clients tab; New client form (Clients tab, and Create a new client on the Pipeline tab); Handover tab<br>Files: views/CrmEngagements.jsx, views/CrmHandover.jsx, views/CrmHubView.jsx, views/CrmPipeline.jsx, views/CrmRenewals.jsx |  |
| `CRM_LABELS.searching` | Checking for existing clients… | Pipeline tab: the New lead panel; New client form (Clients tab, and Create a new client on the Pipeline tab); Handover tab<br>Files: views/CrmHandover.jsx, views/CrmHubView.jsx, views/CrmPipeline.jsx |  |
| `CRM_LABELS.existsInOdoo` | Existing client in Odoo | New client form (Clients tab, and Create a new client on the Pipeline tab); Handover tab<br>Files: views/CrmHandover.jsx, views/CrmHubView.jsx |  |
| `CRM_LABELS.similarInOdoo` | Similar client in Odoo | New client form (Clients tab, and Create a new client on the Pipeline tab); Handover tab<br>Files: views/CrmHandover.jsx, views/CrmHubView.jsx |  |
| `CRM_LABELS.linkThisOdoo` | Use this Odoo client | New client form (Clients tab, and Create a new client on the Pipeline tab); Handover tab<br>Files: views/CrmHandover.jsx, views/CrmHubView.jsx |  |
| `CRM_LABELS.linkedToClient` | Already linked to a CRM client | New client form (Clients tab, and Create a new client on the Pipeline tab); Handover tab<br>Files: views/CrmHandover.jsx, views/CrmHubView.jsx |  |
| `CRM_LABELS.odooUnavailable` | Odoo could not be checked right now. | New client form (Clients tab, and Create a new client on the Pipeline tab); Handover tab<br>Files: views/CrmHandover.jsx, views/CrmHubView.jsx |  |
| `CRM_LABELS.loading` | Loading… | Today tab; Pipeline tab; Renewals tab; Engagements tab; Clients tab; Reports tab; Handover tab; Workload tab; Settings: the CRM section<br>Files: views/CrmEngagements.jsx, views/CrmHandover.jsx, views/CrmHubView.jsx, views/CrmPipeline.jsx, views/CrmRenewals.jsx, views/CrmReports.jsx, views/CrmSettingsSection.jsx, views/CrmToday.jsx |  |
| `CRM_LABELS.loadFailed` | The clients could not be loaded. | Clients tab; Settings: the CRM section<br>Files: App.jsx, views/CrmHubView.jsx | QUESTION FOR THE TERMINOLOGY OWNER, NOT AN AGREED WORDING: this text is also shown when Settings: the CRM section fails to load or save (the rate, the services, the renewal settings), and when creating, editing, archiving or leaving out of figures a client fails on the Clients tab. No clients were being loaded there, so those places need their own text (a code change). |
| `CRM_LABELS.saveFailed` | The change could not be saved. | Clients tab; New client form (Clients tab, and Create a new client on the Pipeline tab); Settings: the CRM section<br>Files: App.jsx, views/CrmHubView.jsx |  |
| `CRM_LABELS.nameColumn` | Client | Clients tab; Reports tab: the Dubai clients section<br>Files: views/CrmHubView.jsx, views/CrmReports.jsx |  |
| `CRM_LABELS.refresh` | Refresh | Today tab; Pipeline tab; Renewals tab; Engagements tab; Clients tab; Reports tab; Handover tab; Workload tab<br>Files: views/CrmEngagements.jsx, views/CrmHandover.jsx, views/CrmHubView.jsx, views/CrmPipeline.jsx, views/CrmRenewals.jsx, views/CrmReports.jsx, views/CrmToday.jsx |  |
| `CRM_LABELS.leadNoServices` | No service is set up for the CRM yet. The Administrator sets each service's family and type in Settings. | Pipeline tab: the New lead panel; Engagements tab<br>Files: views/CrmEngagements.jsx, views/CrmPipeline.jsx |  |
| `CRM_LABELS.leadSource` | Source | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Pipeline tab: the New lead panel; Engagements tab<br>Files: views/CrmEngagements.jsx, views/CrmPipeline.jsx |  |
| `CRM_LABELS.leadCreated` | {n} opportunities created.<br>When {n} is 1: 1 opportunity created. | Pipeline tab; Engagements tab<br>Files: views/CrmEngagements.jsx, views/CrmPipeline.jsx |  |
| `CRM_LABELS.saleType` | Type | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Pipeline tab: the New lead panel; Engagements tab<br>Files: views/CrmEngagements.jsx, views/CrmPipeline.jsx |  |
| `CRM_LABELS.saleBasis` | Basis | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Pipeline tab: the New lead panel; Engagements tab<br>Files: views/CrmEngagements.jsx, views/CrmPipeline.jsx |  |
| `CRM_LABELS.saleAmount` | Expected revenue | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Pipeline tab: the New lead panel; Engagements tab<br>Files: views/CrmEngagements.jsx, views/CrmPipeline.jsx |  |
| `CRM_LABELS.saleCurrency` | Currency | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Pipeline tab: the New lead panel; Engagements tab<br>Files: views/CrmEngagements.jsx, views/CrmPipeline.jsx |  |
| `CRM_LABELS.openPipeline` | Open pipeline | Today tab; Pipeline tab; Reports tab: the Dubai clients section<br>Files: views/CrmPipeline.jsx, views/CrmReports.jsx, views/CrmToday.jsx |  |
| `CRM_LABELS.lostReason` | Reason | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Handover tab<br>Files: views/CrmHandover.jsx, views/CrmPipeline.jsx |  |
| `CRM_LABELS.termStart` | First month | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Engagements tab<br>Files: views/CrmEngagements.jsx, views/CrmPipeline.jsx |  |
| `CRM_LABELS.termMonths` | Months | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Engagements tab<br>Files: views/CrmEngagements.jsx, views/CrmPipeline.jsx |  |
| `CRM_LABELS.termEnd` | Agreed end date | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Engagements tab<br>Files: views/CrmEngagements.jsx, views/CrmPipeline.jsx |  |
| `CRM_LABELS.serviceMissing` | Service removed | Pipeline tab: the board; Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Pipeline tab: the Lost opportunities list; Renewals tab; Engagements tab; Clients tab; Handover tab<br>Files: views/CrmEngagements.jsx, views/CrmHandover.jsx, views/CrmHubView.jsx, views/CrmPipeline.jsx, views/CrmRenewals.jsx |  |
| `CRM_LABELS.saved` | Saved. | Pipeline tab; Settings: the CRM section<br>Files: App.jsx, views/CrmPipeline.jsx |  |
| `CRM_LABELS.totalIncludesAed` | includes AED {aed} at {rate} EGP per AED (rate of {asOf}) | Today tab; Pipeline tab; Pipeline tab: the board; Renewals tab; Engagements tab; Clients tab; Reports tab<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.totalAedSeparate` | No AED rate is set, so AED is shown separately. | Today tab; Pipeline tab; Pipeline tab: the board; Renewals tab; Engagements tab; Clients tab; Reports tab<br>Files: views/CrmPipeline.jsx |  |
| `CRM_LABELS.tabWorkload` | Workload | CRM: the tab bar; Workload tab<br>Files: views/CrmHandover.jsx, views/CrmHubView.jsx |  |
| `CRM_LABELS.statusRetained` | Retained | Clients tab; Reports tab: the Dubai clients section<br>Files: server/index.js, views/CrmReports.jsx |  |
| `CRM_LABELS.statusRenewalOverdue` | Renewal overdue | Clients tab; Reports tab: the Dubai clients section<br>Files: server/index.js, views/CrmReports.jsx |  |
| `CRM_LABELS.statusRenewalDue` | Renewal due | Clients tab; Reports tab: the Dubai clients section<br>Files: server/index.js, views/CrmReports.jsx |  |
| `CRM_LABELS.statusUnsigned` | Unsigned work | Clients tab; Reports tab: the Dubai clients section<br>Files: server/index.js, views/CrmReports.jsx |  |
| `CRM_LABELS.statusProject` | Project client | Clients tab; Reports tab: the Dubai clients section<br>Files: server/index.js, views/CrmReports.jsx |  |
| `CRM_LABELS.statusChurned` | Churned | Clients tab; Reports tab: the Dubai clients section<br>Files: server/index.js, views/CrmReports.jsx |  |
| `CRM_LABELS.markSigned` | Mark signed | Pipeline tab: the board; Engagements tab<br>Files: views/CrmEngagements.jsx, views/CrmPipeline.jsx |  |
| `CRM_LABELS.signTitle` | Mark signed: the deal becomes billable | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Engagements tab<br>Files: views/CrmEngagements.jsx, views/CrmPipeline.jsx |  |
| `CRM_LABELS.confirmSign` | Confirm signed | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Engagements tab<br>Files: views/CrmEngagements.jsx, views/CrmPipeline.jsx |  |
| `CRM_LABELS.depositReceived` | Deposit received | Mark signed window (Pipeline and Engagements tabs); Engagements tab<br>Files: views/CrmEngagements.jsx |  |
| `CRM_LABELS.noticeDays` | Notice (days) | Mark signed window (Pipeline and Engagements tabs); Engagements tab<br>Files: views/CrmEngagements.jsx |  |
| `CRM_LABELS.signedNotice` | Signed. The client is in the handover queue. | Pipeline tab; Engagements tab<br>Files: views/CrmEngagements.jsx, views/CrmPipeline.jsx |  |
| `CRM_LABELS.engColClient` | Client | Renewals tab; Engagements tab<br>Files: views/CrmEngagements.jsx, views/CrmRenewals.jsx |  |
| `CRM_LABELS.engColService` | Service | Renewals tab; Engagements tab<br>Files: views/CrmEngagements.jsx, views/CrmRenewals.jsx |  |
| `CRM_LABELS.termEnds` | ends {end} | Renewals tab; Engagements tab; Handover tab<br>Files: views/CrmEngagements.jsx, views/CrmRenewals.jsx |  |
| `CRM_LABELS.termTo` | to {end} | Engagements tab; Handover tab<br>Files: views/CrmEngagements.jsx |  |
| `CRM_LABELS.perYearShort` | /yr | Renewals tab; Engagements tab<br>Files: views/CrmEngagements.jsx, views/CrmRenewals.jsx |  |
| `CRM_LABELS.unsignedExposure` | Unsigned exposure | Today tab; Engagements tab; Reports tab: the Dubai clients section<br>Files: views/CrmEngagements.jsx, views/CrmReports.jsx, views/CrmToday.jsx |  |
| `CRM_LABELS.unsignedExposureCount` | {n} unsigned engagements<br>When {n} is 1: 1 unsigned engagement | Today tab; Engagements tab; Reports tab: the Dubai clients section<br>Files: views/CrmEngagements.jsx, views/CrmReports.jsx, views/CrmToday.jsx |  |
| `CRM_LABELS.runningColumn` | Running now | Clients tab; Reports tab: the Dubai clients section<br>Files: views/CrmHubView.jsx, views/CrmReports.jsx |  |
| `CRM_LABELS.recurringColumn` | Recurring value | Clients tab; Reports tab: the Dubai clients section<br>Files: views/CrmHubView.jsx, views/CrmReports.jsx |  |
| `CRM_LABELS.noValue` | — | Clients tab; Reports tab<br>Files: views/CrmHubView.jsx, views/CrmReports.jsx |  |
| `CRM_LABELS.linkNotLinked` | Not linked | Handover tab; Workload tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.linkAmbiguous` | Two Odoo users share this login | Handover tab; Workload tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.linkNoEmail` | No email on the account | Handover tab; Workload tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.linkUnavailable` | Could not check Odoo | Handover tab; Workload tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.notInCompany` | Odoo user not in this company | Handover tab; Workload tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.workloadPoolEmpty` | No Project Manager positions in this company. | Handover tab; Workload tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.loadWorkloadFailed` | Workload could not be loaded. | Handover tab; Workload tab<br>Files: views/CrmHandover.jsx |  |
| `CRM_LABELS.statRecurringUnderContract` | Recurring under contract | Today tab; Reports tab: the Dubai clients section<br>Files: views/CrmReports.jsx, views/CrmToday.jsx |  |
| `CRM_LABELS.statUpForRenewal` | Up for renewal | Today tab; Reports tab: the Dubai clients section<br>Files: views/CrmReports.jsx, views/CrmToday.jsx |  |

### List values

| Key | Current wording | Where it appears | Agreed wording |
| --- | --- | --- | --- |
| `CRM_STAGES.new` | New | Pipeline tab: the board; Pipeline tab: the Lost opportunities list; Reports tab<br>Files: views/CrmPipeline.jsx, views/CrmReports.jsx |  |
| `CRM_STAGES.assessment` | Assessment | Pipeline tab: the board; Pipeline tab: the Lost opportunities list; Reports tab<br>Files: views/CrmPipeline.jsx, views/CrmReports.jsx |  |
| `CRM_STAGES.proposition` | Proposition | Pipeline tab: the board; Pipeline tab: the Lost opportunities list; Reports tab<br>Files: views/CrmPipeline.jsx, views/CrmReports.jsx |  |
| `CRM_STAGES.won` | Won | Pipeline tab: the board; Pipeline tab: the Lost opportunities list; Reports tab<br>Files: views/CrmPipeline.jsx, views/CrmReports.jsx |  |
| `CRM_FAMILIES.tax` | Tax | Pipeline tab; Pipeline tab: the board; Pipeline tab: the New lead panel; Renewals tab; Engagements tab; Handover tab; Settings: the CRM section<br>Files: views/CrmEngagements.jsx, views/CrmHandover.jsx, views/CrmPipeline.jsx, views/CrmRenewals.jsx, views/CrmSettingsSection.jsx |  |
| `CRM_FAMILIES.bookkeeping` | Bookkeeping | Pipeline tab; Pipeline tab: the board; Pipeline tab: the New lead panel; Renewals tab; Engagements tab; Handover tab; Settings: the CRM section<br>Files: views/CrmEngagements.jsx, views/CrmHandover.jsx, views/CrmPipeline.jsx, views/CrmRenewals.jsx, views/CrmSettingsSection.jsx |  |
| `CRM_FAMILIES.payroll` | Payroll | Pipeline tab; Pipeline tab: the board; Pipeline tab: the New lead panel; Renewals tab; Engagements tab; Handover tab; Settings: the CRM section<br>Files: views/CrmEngagements.jsx, views/CrmHandover.jsx, views/CrmPipeline.jsx, views/CrmRenewals.jsx, views/CrmSettingsSection.jsx |  |
| `CRM_FAMILIES.audit` | Audit | Pipeline tab; Pipeline tab: the board; Pipeline tab: the New lead panel; Renewals tab; Engagements tab; Handover tab; Settings: the CRM section<br>Files: views/CrmEngagements.jsx, views/CrmHandover.jsx, views/CrmPipeline.jsx, views/CrmRenewals.jsx, views/CrmSettingsSection.jsx |  |
| `CRM_FAMILIES.corporate` | Corporate | Pipeline tab; Pipeline tab: the board; Pipeline tab: the New lead panel; Renewals tab; Engagements tab; Handover tab; Settings: the CRM section<br>Files: views/CrmEngagements.jsx, views/CrmHandover.jsx, views/CrmPipeline.jsx, views/CrmRenewals.jsx, views/CrmSettingsSection.jsx |  |
| `CRM_FAMILIES.other` | Other | Pipeline tab; Pipeline tab: the board; Pipeline tab: the New lead panel; Renewals tab; Engagements tab; Handover tab; Settings: the CRM section<br>Files: views/CrmEngagements.jsx, views/CrmHandover.jsx, views/CrmPipeline.jsx, views/CrmRenewals.jsx, views/CrmSettingsSection.jsx |  |
| `CRM_SALE_TYPES.recurring` | Recurring | Pipeline tab: the board; Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Pipeline tab: the New lead panel; Engagements tab; Handover tab; Settings: the CRM section<br>Files: views/CrmEngagements.jsx, views/CrmHandover.jsx, views/CrmPipeline.jsx, views/CrmSettingsSection.jsx |  |
| `CRM_SALE_TYPES.one_time` | One-time | Pipeline tab: the board; Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Pipeline tab: the New lead panel; Engagements tab; Handover tab; Settings: the CRM section<br>Files: views/CrmEngagements.jsx, views/CrmHandover.jsx, views/CrmPipeline.jsx, views/CrmSettingsSection.jsx |  |
| `CRM_BASES.per_year` | Per year | Pipeline tab: the board; Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Pipeline tab: the Lost opportunities list; Pipeline tab: the New lead panel; Renewals tab; Engagements tab<br>Files: views/CrmEngagements.jsx, views/CrmPipeline.jsx, views/CrmRenewals.jsx |  |
| `CRM_BASES.per_month` | Per month | Pipeline tab: the board; Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Pipeline tab: the Lost opportunities list; Pipeline tab: the New lead panel; Renewals tab; Engagements tab<br>Files: views/CrmEngagements.jsx, views/CrmPipeline.jsx, views/CrmRenewals.jsx |  |
| `CRM_BASES.per_quarter` | Per quarter | Pipeline tab: the board; Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Pipeline tab: the Lost opportunities list; Pipeline tab: the New lead panel; Renewals tab; Engagements tab<br>Files: views/CrmEngagements.jsx, views/CrmPipeline.jsx, views/CrmRenewals.jsx |  |
| `CRM_BASES.total` | Total | Pipeline tab: the board; Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Pipeline tab: the Lost opportunities list; Pipeline tab: the New lead panel; Renewals tab; Engagements tab<br>Files: views/CrmEngagements.jsx, views/CrmPipeline.jsx, views/CrmRenewals.jsx |  |
| `CRM_SOURCES.referral` | Referral | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Pipeline tab: the Lost opportunities list; Pipeline tab: the New lead panel; Engagements tab<br>Files: views/CrmEngagements.jsx, views/CrmPipeline.jsx |  |
| `CRM_SOURCES.existing_client` | Existing client | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Pipeline tab: the Lost opportunities list; Pipeline tab: the New lead panel; Engagements tab<br>Files: views/CrmEngagements.jsx, views/CrmPipeline.jsx |  |
| `CRM_SOURCES.inbound` | Inbound | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Pipeline tab: the Lost opportunities list; Pipeline tab: the New lead panel; Engagements tab<br>Files: views/CrmEngagements.jsx, views/CrmPipeline.jsx |  |
| `CRM_SOURCES.outbound` | Outbound | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Pipeline tab: the Lost opportunities list; Pipeline tab: the New lead panel; Engagements tab<br>Files: views/CrmEngagements.jsx, views/CrmPipeline.jsx |  |
| `CRM_LOST_REASONS.price` | Price | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Pipeline tab: the Lost opportunities list; Reports tab<br>Files: views/CrmPipeline.jsx, views/CrmReports.jsx |  |
| `CRM_LOST_REASONS.went_elsewhere` | Went elsewhere | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Pipeline tab: the Lost opportunities list; Reports tab<br>Files: views/CrmPipeline.jsx, views/CrmReports.jsx |  |
| `CRM_LOST_REASONS.not_needed` | No longer needed | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Pipeline tab: the Lost opportunities list; Reports tab<br>Files: views/CrmPipeline.jsx, views/CrmReports.jsx |  |
| `CRM_LOST_REASONS.went_quiet` | Went quiet | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Pipeline tab: the Lost opportunities list; Reports tab<br>Files: views/CrmPipeline.jsx, views/CrmReports.jsx |  |
| `CRM_LOST_REASONS.other` | Other | Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Pipeline tab: the Lost opportunities list; Reports tab<br>Files: views/CrmPipeline.jsx, views/CrmReports.jsx |  |
| `CRM_CURRENCIES.EGP` | LE | Today tab; Pipeline tab; Pipeline tab: the board; Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Pipeline tab: the Lost opportunities list; Pipeline tab: the New lead panel; Renewals tab; Engagements tab; Clients tab; Reports tab; Reports tab: the Dubai clients section<br>Files: views/CrmEngagements.jsx, views/CrmPipeline.jsx |  |
| `CRM_CURRENCIES.AED` | AED | Today tab; Pipeline tab; Pipeline tab: the board; Pipeline tab: the card windows (Won, Mark lost, Reopen, Mark signed, Edit); Pipeline tab: the Lost opportunities list; Pipeline tab: the New lead panel; Renewals tab; Engagements tab; Clients tab; Reports tab; Reports tab: the Dubai clients section<br>Files: views/CrmEngagements.jsx, views/CrmPipeline.jsx |  |
| `CRM_ENGAGEMENT_STATE_LABELS.provisional` | Unsigned | Engagements tab; Handover tab<br>Files: views/CrmEngagements.jsx, views/CrmHandover.jsx |  |
| `CRM_ENGAGEMENT_STATE_LABELS.active` | Active | Engagements tab; Handover tab<br>Files: views/CrmEngagements.jsx, views/CrmHandover.jsx |  |
| `CRM_ENGAGEMENT_STATE_LABELS.completed` | Completed | Engagements tab; Handover tab<br>Files: views/CrmEngagements.jsx, views/CrmHandover.jsx |  |
| `CRM_ENGAGEMENT_STATE_LABELS.cancelled` | Cancelled | Engagements tab; Handover tab<br>Files: views/CrmEngagements.jsx, views/CrmHandover.jsx |  |
| `CRM_ENGAGEMENT_STATE_LABELS.lapsed` | Lapsed | Engagements tab; Handover tab<br>Files: views/CrmEngagements.jsx, views/CrmHandover.jsx |  |
| `CRM_ENGAGEMENT_STATE_LABELS.renewed` | Renewed | Engagements tab; Handover tab<br>Files: views/CrmEngagements.jsx, views/CrmHandover.jsx |  |
| `CRM_LAPSE_REASONS.fee` | Fee: went to a cheaper firm | Renewals tab; Reports tab<br>Files: views/CrmRenewals.jsx, views/CrmReports.jsx |  |
| `CRM_LAPSE_REASONS.in_house` | Took the work in-house | Renewals tab; Reports tab<br>Files: views/CrmRenewals.jsx, views/CrmReports.jsx |  |
| `CRM_LAPSE_REASONS.closed` | Business closed or dormant | Renewals tab; Reports tab<br>Files: views/CrmRenewals.jsx, views/CrmReports.jsx |  |
| `CRM_LAPSE_REASONS.not_needed` | Service no longer needed | Renewals tab; Reports tab<br>Files: views/CrmRenewals.jsx, views/CrmReports.jsx |  |
| `CRM_LAPSE_REASONS.poor_experience` | Poor experience with us | Renewals tab; Reports tab<br>Files: views/CrmRenewals.jsx, views/CrmReports.jsx |  |
| `CRM_LAPSE_REASONS.went_quiet` | Went quiet, no response | Renewals tab; Reports tab<br>Files: views/CrmRenewals.jsx, views/CrmReports.jsx |  |
| `CRM_LAPSE_REASONS.other` | Other | Renewals tab; Reports tab<br>Files: views/CrmRenewals.jsx, views/CrmReports.jsx |  |

### Error messages

| Key | Current wording | Where it appears | Agreed wording |
| --- | --- | --- | --- |
| `CRM_ERRORS.CAPABILITY_DISABLED` | This part of the CRM is disabled for your account. | Any CRM screen (the page or tab does not open); Today tab; Pipeline tab; Renewals tab; Engagements tab; Clients tab; New client form (Clients tab, and Create a new client on the Pipeline tab); Reports tab; Handover tab; Workload tab; Settings: the CRM section<br>Files: server/crm-engagements.mjs, server/crm-handover.mjs, server/crm-reports.mjs, server/index.js |  |
| `CRM_ERRORS.CRM_STORE_UNAVAILABLE` | The CRM is switched off: its data file could not be read. The rest of the dashboard is not affected. | Any CRM screen (the page or tab does not open); Settings: Services & checklists; Not on a page: no screen sends the request POST /integrations/odoo/notifications/scan-overdue; Not on a page: only after a by-hand request, which no screen sends, that adds a month's tasks to a CRM delivery row<br>Files: server/index.js |  |
| `CRM_ERRORS.CRM_SEQUENCE_UNAVAILABLE` | The CRM is switched off: its record-number file is missing or unreadable. An administrator must initialise it (CRM_SEQUENCE_INIT=1). | Any CRM screen (the page or tab does not open); Not on a page: no screen sends the request POST /integrations/odoo/notifications/scan-overdue<br>Files: server/crm-core.mjs, server/index.js |  |
| `CRM_ERRORS.CRM_SEQUENCE_BEHIND` | The CRM is switched off: its record-number file is behind the records. An administrator must initialise it (CRM_SEQUENCE_INIT=1). | Any CRM screen (the page or tab does not open); Not on a page: no screen sends the request POST /integrations/odoo/notifications/scan-overdue<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.NO_COMPANY` | Your account has no company, so no CRM records are in scope. | Today tab; Pipeline tab; Renewals tab; Engagements tab; Clients tab; New client form (Clients tab, and Create a new client on the Pipeline tab); Reports tab; Handover tab; Workload tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.COMPANY_MISMATCH` | That company is not yours. | Today tab; Pipeline tab; Renewals tab; Engagements tab; Clients tab; New client form (Clients tab, and Create a new client on the Pipeline tab); Reports tab; Handover tab; Workload tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.COMPANY_REQUIRED` | Choose a company first. | Today tab; Pipeline tab; Renewals tab; Engagements tab; Clients tab; New client form (Clients tab, and Create a new client on the Pipeline tab); Reports tab; Handover tab; Workload tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.COMPANY_UNKNOWN` | That company is not one of the firm's two companies. | Today tab; Pipeline tab; Renewals tab; Engagements tab; Clients tab; New client form (Clients tab, and Create a new client on the Pipeline tab); Reports tab; Handover tab; Workload tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.COMPANY_PAIR_UNCONFIGURED` | The firm's company pair is not configured on this server. | Today tab; Pipeline tab; Renewals tab; Engagements tab; Clients tab; New client form (Clients tab, and Create a new client on the Pipeline tab); Reports tab; Handover tab; Workload tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.NOT_FOUND` | That CRM record was not found. | Pipeline tab; Renewals tab; Engagements tab; Clients tab; Handover tab; Settings: the CRM section<br>Files: server/crm-core.mjs, server/crm-handover.mjs, server/index.js |  |
| `CRM_ERRORS.QUERY_INVALID` | Type between 2 and 160 characters to search. | Pipeline tab; New client form (Clients tab, and Create a new client on the Pipeline tab); Handover tab<br>Files: server/crm-handover.mjs, server/index.js |  |
| `CRM_ERRORS.NAME_INVALID` | A client name is 1 to 160 characters on one line, with at least one letter or digit. | Clients tab; New client form (Clients tab, and Create a new client on the Pipeline tab)<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.NAME_KEY_TOO_LONG` | This name is too long once its combined characters are written out in full. Shorten it. | Clients tab; New client form (Clients tab, and Create a new client on the Pipeline tab)<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.FIELD_INVALID` | One of the fields has the wrong type. | Pipeline tab; Engagements tab; Clients tab; New client form (Clients tab, and Create a new client on the Pipeline tab); Handover tab; Settings: the CRM section<br>Files: server/crm-core.mjs, server/crm-handover.mjs, server/index.js |  |
| `CRM_ERRORS.HANDLER_INVALID` | The Client Handler must be an active account in this company with CRM access. | Clients tab; New client form (Clients tab, and Create a new client on the Pipeline tab)<br>Files: server/index.js |  |
| `CRM_ERRORS.DUPLICATE_CLIENT` | This client already exists in the CRM. | Clients tab; New client form (Clients tab, and Create a new client on the Pipeline tab)<br>Files: server/index.js |  |
| `CRM_ERRORS.NEAR_MATCH` | A similar client already exists. Check it, or confirm to create anyway. | Clients tab; New client form (Clients tab, and Create a new client on the Pipeline tab)<br>Files: server/index.js |  |
| `CRM_ERRORS.ODOO_UNAVAILABLE` | Odoo could not be checked for an existing client. Nothing was created; try again. | Pipeline tab; New client form (Clients tab, and Create a new client on the Pipeline tab)<br>Files: server/crm-core.mjs, server/index.js |  |
| `CRM_ERRORS.SESSION_ACTOR_REQUIRED` | Your account has no name, so this change could not be attributed. | Pipeline tab; Renewals tab; Engagements tab; Clients tab; New client form (Clients tab, and Create a new client on the Pipeline tab); Handover tab; Settings: the CRM section<br>Files: server/crm-engagements.mjs, server/crm-handover.mjs, server/index.js |  |
| `CRM_ERRORS.VERSION_REQUIRED` | The record version is missing. | Pipeline tab; Renewals tab; Engagements tab; Clients tab; Handover tab; Settings: the CRM section<br>Files: server/crm-core.mjs, server/index.js |  |
| `CRM_ERRORS.VERSION_CONFLICT` | Someone else changed this record. Reload and try again. | Pipeline tab; Renewals tab; Engagements tab; Clients tab; Handover tab; Settings: the CRM section<br>Files: server/crm-core.mjs, server/index.js |  |
| `CRM_ERRORS.NO_CHANGES` | Nothing to change. | Pipeline tab; Engagements tab; Clients tab; Settings: the CRM section<br>Files: server/crm-core.mjs, server/index.js |  |
| `CRM_ERRORS.FIELD_NOT_EDITABLE` | That field cannot be changed here. | Pipeline tab; Engagements tab; Clients tab; Settings: the CRM section<br>Files: server/crm-core.mjs, server/index.js |  |
| `CRM_ERRORS.SAVE_FAILED` | The change could not be saved. Nothing was changed. | Pipeline tab; Renewals tab; Engagements tab; Clients tab; New client form (Clients tab, and Create a new client on the Pipeline tab); Handover tab; Settings: Services & checklists; Settings: the CRM section<br>Files: server/crm-engagements.mjs, server/crm-handover.mjs, server/index.js, views/CrmHandover.jsx |  |
| `CRM_ERRORS.CLIENT_INVALID` | Choose a client in this company. | Pipeline tab; Engagements tab; Handover tab<br>Files: server/crm-core.mjs, server/index.js |  |
| `CRM_ERRORS.CLIENT_ARCHIVED` | That client is archived. Restore it before adding or reopening opportunities. | Pipeline tab; Renewals tab; Engagements tab<br>Files: server/crm-core.mjs, server/index.js |  |
| `CRM_ERRORS.SERVICE_UNKNOWN` | That service does not exist. | Pipeline tab; Engagements tab<br>Files: server/crm-core.mjs, server/index.js |  |
| `CRM_ERRORS.SERVICE_NOT_READY` | That service is not set up for the CRM yet. The Administrator sets its family and type in Settings. | Pipeline tab; Engagements tab<br>Files: server/crm-core.mjs, server/index.js |  |
| `CRM_ERRORS.SALE_INVALID` | The sale type, basis or currency is not valid. | Pipeline tab; Engagements tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.AMOUNT_INVALID` | The amount must be a whole number from 1 to 10,000,000,000. | Pipeline tab; Renewals tab; Engagements tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.OPEN_OPPORTUNITY_EXISTS` | This client already has an open opportunity for that service. | Pipeline tab; Engagements tab<br>Files: server/crm-core.mjs, server/index.js |  |
| `CRM_ERRORS.OPPORTUNITY_LOST` | This opportunity is lost. Reopen it first. | Pipeline tab; Engagements tab<br>Files: server/crm-core.mjs, server/index.js |  |
| `CRM_ERRORS.TERM_INVALID` | The term is missing, or does not match the sale type. | Pipeline tab; Renewals tab; Engagements tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.REASON_INVALID` | Choose a reason from the list. | Pipeline tab; Renewals tab<br>Files: server/crm-core.mjs, server/index.js |  |
| `CRM_ERRORS.NOTE_REQUIRED` | A note is required. | Pipeline tab; Renewals tab; Engagements tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.NOTE_INVALID` | A note is 1 to 512 characters, on one line. | Pipeline tab; Renewals tab; Engagements tab<br>Files: server/crm-core.mjs, server/index.js |  |
| `CRM_ERRORS.NOT_WON` | Only a won opportunity can start work or be signed. | Pipeline tab; Engagements tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.ENGAGEMENT_OVERLAP` | This client already has a live engagement for that service. | Pipeline tab; Renewals tab; Engagements tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.ENGAGEMENT_STATE` | The engagement is not in a state that allows this. | Renewals tab; Engagements tab; Handover tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.ENGAGEMENT_NOT_SIGNED` | Sign the engagement first. | Renewals tab; Engagements tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.HANDOVER_IN_PROGRESS` | A handover attempt for this engagement is running. Wait for its outcome. | Renewals tab; Engagements tab; Handover tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.HANDOVER_UNFINISHED` | The handover started but did not finish. Retry the handover first. | Renewals tab; Engagements tab<br>Files: server/crm-core.mjs |  |
| `CRM_ERRORS.CRM_DELIVERY_ROW` | This delivery row belongs to a CRM handover and is changed only from the CRM. | Closings page: the Edit engagement window; Not on a page: only after a by-hand request, which no screen sends, that adds a month's tasks to a CRM delivery row<br>Files: server/index.js |  |
| `CRM_ERRORS.DELIVERY_ROW_BUSY` | This delivery row is being worked on by another run. Try again in a few minutes. | Handover tab; Not on a page: only after a by-hand request, which no screen sends, that adds a month's tasks to a CRM delivery row<br>Files: server/crm-handover.mjs, server/index.js |  |
| `CRM_ERRORS.ROW_ALREADY_RETIRED` | This delivery row is already retired. Nothing was changed. | Handover tab; Not on a page: only after a by-hand request, which no screen sends, that adds a month's tasks to a CRM delivery row<br>Files: server/crm-core.mjs, server/crm-handover.mjs, server/index.js |  |
| `CRM_ERRORS.PROJECT_UNREADABLE` | Odoo could not be reached to check this delivery's project. Nothing was changed; try again. | Handover tab; Not on a page: only after a by-hand request, which no screen sends, that adds a month's tasks to a CRM delivery row<br>Files: server/crm-core.mjs, server/index.js |  |

## Not shown with this wording

| Key | Current wording | Where it appears | Agreed wording |
| --- | --- | --- | --- |
| `CRM_ERRORS.ODOO_COMPANY_NOT_VISIBLE` | The Odoo integration user cannot see this company. | Not shown with this wording: the code is only recorded as a handover outcome, or sent in a data field the page words itself (code at server/crm-handover-run.mjs:116, server/crm-handover.mjs:489) |  |
