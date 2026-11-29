import React from "react";
import { CheckCircle2, Mail } from "lucide-react";
import { restrictedButtonProps } from "../../lib/permissions";
import { cleanEmailBody } from "../../lib/email";
import { useActions } from "../../context/ActionsContext.js";

// Phase 3 view #12 — extraction of the "email" (Email Center) view. 147 lines. Owns NO state.
// The view the original plan listed as one of the 13 (docs/phase3-architecture.md:38) but that was
// skipped between cycles; caught by the Auditor's dashboard audit and reconciled before consolidation.
//
// GATE FIRST (tools/block-deps.mjs email): block src/App.jsx:3340-3486, 23 free identifiers.
//
// §4 — owns ZERO view-local useState (confirmed: 0 useState in-block; reads NO currentUser). Per the
// design docs it is the smallest real extraction, "a props-passing exercise": the reply/reminder
// modals and showPreviousEmailThread are SHELL CHROME rendered in App (3019-3137, outside the block),
// so they stay App-owned; the view only fires their setters (setSelectedEmail/setReminderEmail and the
// openReplyModal action). The emailMode loader stays in App (liveEmails feeds the dashboard). No
// busy-flags in the block (the email write-guards live in the App-side handlers).
//
// MOVED IN — all three email-only (refCount 0 outside the block) and pure/const: emailFilters (the
// filter-tab list) + formatUpdatedAt / formatDateTime (pure date formatters, read only their arg).
//
// openReplyModal / createTicketFromEmail / markEmailHandled route through ActionsContext (added to
// bag#1 — function declarations, they hoist): they close over App email state, and the first two are
// ALSO fired from the shell's email-preview modal, so they must stay App-side.
// CheckCircle2/Mail (lucide), restrictedButtonProps (permissions), cleanEmailBody (lib/email) are
// direct imports. displayedEmailItems is the memoized slice (shared with the dashboard).

function EmailView({
  displayedEmailItems, emailDrafts, emailFilter, emailMode, emailReminders, liveEmailError, liveEmailLoading, outlookStatus, canUseEmailActions, setEmailFilter, setEmailMode, setReminderEmail, setSelectedEmail,
}) {
  const { openReplyModal, createTicketFromEmail, markEmailHandled } = useActions();

  // Moved in from App (email-only, pure/const; see header).
  const emailFilters = ["All", "Missing Documents", "Contracts", "Follow-ups", "Meetings"];
  function formatUpdatedAt(value) {
    if (!value) return "just now";
    return new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  function formatDateTime(value) {
    if (!value) return "n/a";
    return new Date(value).toLocaleString([], {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    });
  }

  return (
          <section className="email-center-page">
            <div className="email-connected-card">
              <div>
                <p className="eyebrow">Integration status</p>
                <h2>{emailMode === "live" ? "Live Outlook" : "Company email connected"}</h2>
                <span>
                  {emailMode === "live"
                    ? outlookStatus.connected
                      ? `${outlookStatus.user?.username || "Outlook account"} / Microsoft Graph`
                      : "Outlook not connected"
                    : "demo.inbox@kozman-co.example / simulated sync"}
                </span>
              </div>
              <div className="email-connect-actions">
                <div className="email-mode-toggle" aria-label="Email mode">
                  <button type="button" className={emailMode === "demo" ? "active" : ""} onClick={() => setEmailMode("demo")}>
                    Demo Mode
                  </button>
                  <button type="button" className={emailMode === "live" ? "active" : ""} onClick={() => setEmailMode("live")}>
                    Live Outlook
                  </button>
                </div>
                {emailMode === "live" && !outlookStatus.connected ? (
                  <button type="button" className="primary-action" onClick={() => { window.location.href = "/auth/login"; }}>
                    <Mail size={16} />
                    Connect Outlook
                  </button>
                ) : (
                  <span className={`connected-system-status ${emailMode === "live" && !outlookStatus.connected ? "error" : "connected"}`}>
                    <span className="status-icon" aria-hidden="true"><CheckCircle2 size={13} /></span>
                    <span className="status-label">{emailMode === "live" ? "Live Outlook" : "Connected"}</span>
                  </span>
                )}
              </div>
            </div>

            {emailMode === "live" && liveEmailError && (
              <div className="system-alert email-connection-banner">
                <span>{liveEmailError}</span>
                <div className="email-banner-actions">
                  {!outlookStatus.connected && (
                    <button type="button" onClick={() => { window.location.href = "/auth/login"; }}>
                      Connect Outlook
                    </button>
                  )}
                  <button type="button" onClick={() => setEmailMode("demo")}>Use Demo Mode</button>
                </div>
              </div>
            )}

            <div className="email-filters" aria-label="Email filters">
              {emailFilters.map((filter) => (
                <button
                  type="button"
                  className={emailFilter === filter ? "email-filter-btn active" : "email-filter-btn"}
                  key={filter}
                  onClick={() => setEmailFilter(filter)}
                >
                  {filter}
                </button>
              ))}
            </div>

            <div className="email-layout">
              <div className="email-main">
                {emailMode === "live" && liveEmailLoading && <div className="email-empty">Loading Outlook emails...</div>}
                <div className="email-list">
                  {displayedEmailItems
                    .filter((email) => emailFilter === "All" || email.category === emailFilter)
                    .map((email) => (
                      <article
                        className={email.status === "Handled" ? "email-item handled" : "email-item"}
                        key={email.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedEmail(email)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") setSelectedEmail(email);
                        }}
                      >
                        <div className="email-item-main">
                          <div className="email-avatar"><Mail size={17} /></div>
                          <div>
                            <div className="email-title-line">
                              <strong>{email.sender}</strong>
                              <span>{email.receivedTime}</span>
                            </div>
                            <p>{email.subject}</p>
                            {email.bodyPreview && <small className="email-preview-line">{cleanEmailBody(email.bodyPreview).body}</small>}
                            <div className="email-meta">
                              <span>{email.clientName || email.client}</span>
                              <span>{email.linkedProject}</span>
                              <span>{email.category}</span>
                              {email.source === "Outlook" && <span className="email-live-badge">Live Outlook</span>}
                              <span className={`email-status ${email.status.toLowerCase().replace(/\s+/g, "-")}`}>{email.status}</span>
                            </div>
                          </div>
                        </div>
                        <div className="email-actions" onClick={(event) => event.stopPropagation()}>
                          <button type="button" onClick={() => openReplyModal(email)} {...restrictedButtonProps(canUseEmailActions)}>Generate AI Reply</button>
                          <button type="button" onClick={() => setReminderEmail(email)} {...restrictedButtonProps(canUseEmailActions)}>Create Reminder</button>
                          <button type="button" onClick={() => createTicketFromEmail(email)} {...restrictedButtonProps(canUseEmailActions)}>Create Odoo Task</button>
                          <button type="button" onClick={() => markEmailHandled(email.id)} {...restrictedButtonProps(canUseEmailActions)}>Mark as handled</button>
                        </div>
                      </article>
                    ))}
                </div>
              </div>

              <aside className="email-side">
                <div className="email-side-card">
                  <p className="eyebrow">Reminders</p>
                  <h2>Email follow-ups</h2>
                  <div className="email-reminder-list">
                    {emailReminders.length ? (
                      emailReminders.map((reminder) => (
                        <div className="email-reminder" key={reminder.id}>
                          <strong>{reminder.clientName}</strong>
                          <span>{reminder.subject}</span>
                          <small>{formatDateTime(reminder.dueAt)}</small>
                        </div>
                      ))
                    ) : (
                      <p className="email-empty">No reminders yet.</p>
                    )}
                  </div>
                </div>
                <div className="email-side-card">
                  <p className="eyebrow">Drafts</p>
                  <h2>Saved replies</h2>
                  <div className="email-reminder-list">
                    {emailDrafts.length ? (
                      emailDrafts.map((draft) => (
                        <div className="email-reminder" key={draft.id}>
                          <strong>{draft.clientName}</strong>
                          <span>{draft.subject}</span>
                          <small>Saved {formatUpdatedAt(draft.savedAt)}</small>
                        </div>
                      ))
                    ) : (
                      <p className="email-empty">No saved drafts.</p>
                    )}
                  </div>
                </div>
              </aside>
            </div>
          </section>
  );
}

export default React.memo(EmailView);
