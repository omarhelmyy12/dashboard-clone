import React from "react";
import { AlertTriangle, CheckCircle2, Pencil, RefreshCw, Trash2, UserPlus, X } from "lucide-react";
import { AUDIT_CATS, AUDIT_CAT_MAP, NOTIF_CATS, UNSCOPED_CAPABILITIES, capabilitiesForPage, connectedSystems, navItems } from "../../lib/constants";
import { fmtAuditTime } from "../../lib/format";
import { useActions } from "../../context/ActionsContext.js";
import { canAccessPage } from "../../lib/permissions";
import { CRM_LABELS, CRM_PAGE_KEY } from "../../../shared/crm-vocabulary.mjs";
import CrmSettingsSection from "./CrmSettingsSection.jsx";

// Phase 3 view #8 — extraction of the "settings" (Administration) view. 321 lines, the largest yet.
//
// FIRST VIEW MAPPED BY THE RULE 8 GATE RATHER THAN BY GUESSWORK. `node tools/block-deps.mjs settings`
// enumerated the block's free identifiers from the AST — 60 of them — before a line was written. That
// is the method whose absence shipped the closings blank screen (a suspect-list grep missed
// formatDate). Every one of the 60 is accounted for below; none was dismissed because "it renders".
//
// This view owns NO state. Everything is an import, a prop, an action, or computed here.
//
// LANDMINE — `roleList` STAYS App-owned (prop). It feeds the global ROLE_REGISTRY that
// canAccessPage/canPerform read app-wide (App.jsx:186), so localizing it is a PERMISSIONS BUG, not a
// cosmetic one: every permission check in the app would read a stale/empty registry. It is also not
// lifetime-local (loaded once at App mount) nor usage-local (applyRoles/loadRoles are App-side).
//
// `roleModal` STAYS App-owned: it is in App's global Escape chain (App.jsx:729 + its dep array), so
// its branch stays there and nothing is relocated — the activityModal trap, avoided by construction.
//
// BUSY FLAGS stay App-owned per the §4 standing rule — `svcBusy`/`emailBusy`/`automationBusy` each
// gate a non-idempotent write, and their App-side writers (saveService/saveEmailCfg/commitAutomation)
// could not reach a setter declared in here anyway (the svcBusy lesson, literally).
//
// MOVED IN: `visibleConnectedSystems` + `hasSystemErrors`. Both are settings-only (3 and 2 refs, all
// here) and derive from `connectedSystems` (a lib CONSTANT — stable by definition) plus the
// `odooStatus` prop. Note this is an UN-MEMOIZED .map(): harmless precisely because it is computed
// INSIDE the view rather than passed as a prop. Had it stayed in App and been passed, it would have
// been memo theatre and needed a Rule 5 memoization first (as projectsWithTasks/closingMatrix did).
//
// `connectedSystems` and `navItems` are lib constants, so they are imported directly rather than
// threaded through props — module scope is already stable.
//
// NAMED CHANGES (see docs/phase3-settings-evidence.md):
//   isExactAdministrator(currentUser) -> canManageServices prop   (precomputed in App; round 7 retired
//   addLead, which used to gate the service-template editor, and the server's own rule on every template
//   route is the exact Administrator)
//   currentUser.roleKey -> roleKey · .name -> currentUserName · .role -> currentUserRole
//   currentUser.login -> currentUserLogin
// currentUser is a NEW OBJECT every App render; the block reads only these four primitives, so all of
// them are memo-safe. The build script aborts if any currentUser/canPerform reference survives.
const SettingsView = React.memo(function SettingsView({
  odooStatus, systemsRetrying, accounts, dashboardUsers, roleList, roleModal, setRoleModal,
  customServices, svcForm, setSvcForm, svcEditing, svcBusy, svcError,
  emailCfg, setEmailCfg, emailPass, setEmailPass, emailBusy, emailMsg, emailNotif,
  notifPrefs, automations, automationBusy, auditEvents, auditWithheld, auditCat, setAuditCat, auditSearch, setAuditSearch,
  roleKey, currentUserName, currentUserRole, currentUserLogin, canManageServices, brandName, crmSettingsUi, setCrmSettingsUi,
}) {
  const {
    retryDataLoad, formatRelativeSyncLabel,
    startEditService, cancelEditService, saveService, archiveService, deleteService,
    saveEmailCfg, toggleEmailNotif, toggleNotifPref,
    toggleAutomation, updateAutomationLocal, commitAutomation, runAutomationsNow,
    saveRoleModal, deleteRole, loadAuditLog,
    loadCrmSettings, saveCrmRate, saveCrmServiceFields, saveCrmRenewalSettings,
  } = useActions();

  // Moved from App (:2163-2171) — settings-only, and derived from the connectedSystems CONSTANT plus
  // the odooStatus prop. Un-memoized is fine here: it is computed inside the view, not passed to one.
  const visibleConnectedSystems = connectedSystems.map((system) => {
    if (system.name !== "Odoo") return system;
    return {
      ...system,
      status: odooStatus.checking ? "Syncing" : odooStatus.connected ? "Connected" : "Error",
      lastSyncMinutes: odooStatus.connected ? 0 : system.lastSyncMinutes
    };
  });
  const hasSystemErrors = visibleConnectedSystems.some((system) => system.status === "Error");

  return (
  <section className="settings-page">
    {/* Integrations health — moved here from the Executive dashboard */}
    <section className="connected-systems-section">
      <div className="connected-systems-header">
        <p className="eyebrow">Integrations</p>
        <h2>Connected Systems</h2>
      </div>
      {hasSystemErrors && (
        <div className="system-alert" role="status" aria-live="polite">
          <span>1 integration requires attention. Some values may be stale.</span>
          <button type="button" onClick={retryDataLoad} disabled={systemsRetrying}>
            {systemsRetrying ? "Retrying..." : "Retry sync"}
          </button>
        </div>
      )}
      <div className="connected-systems-grid">
        {visibleConnectedSystems.map((system) => (
          <article className="connected-system-card" key={system.name}>
            <div>
              <strong>{system.name}</strong>
              <span>Last sync: {formatRelativeSyncLabel(system.lastSyncMinutes)}</span>
            </div>
            <span className={`connected-system-status ${system.status.toLowerCase()}`}>
              <span className="status-icon" aria-hidden="true">
                {system.status === "Connected" ? (
                  <CheckCircle2 size={13} />
                ) : system.status === "Syncing" ? (
                  <RefreshCw size={13} />
                ) : (
                  <AlertTriangle size={13} />
                )}
              </span>
              <span className="status-label">{system.status}</span>
            </span>
          </article>
        ))}
      </div>
    </section>
    {/* Enterprise: configurable roles & positions (admin / CEO only) */}
    {(roleKey === "admin" || roleKey === "ceo") && (
      <div className="settings-card">
        <div className="roles-head">
          <div>
            <p className="eyebrow">Enterprise structure</p>
            <h2>Roles &amp; Positions</h2>
            <p style={{ maxWidth: 620 }}>Model your company's structure: define each position, its place in the hierarchy, and exactly what it can see and do. Changes apply across the whole dashboard immediately. Built-in positions can be re-tailored; positions you add can be removed.</p>
          </div>
          <button type="button" className="primary-action" onClick={() => setRoleModal({ mode: "add", label: "", rank: 99, allowedPages: ["dashboard"], actions: [], reviewer: false, canAssign: false, busy: false, error: "" })}><UserPlus size={15} /> Add position</button>
        </div>
        <div className="roles-list">
          {/* Role split: one row per position per company, grouped by company; the rows still shared by
              role name (the Administrator, the client portal, unpositioned legacy accounts) come after. */}
          {[...roleList].sort((a, b) => (Number(Boolean(b.positionOf)) - Number(Boolean(a.positionOf)))
            || String(a.positionOf?.company || "").localeCompare(String(b.positionOf?.company || ""))
            || (a.rank - b.rank) || String(a.label).localeCompare(String(b.label))).map((r) => {
            const effective = Array.isArray(r.effectiveActions) ? r.effectiveActions : (r.actions || []);
            // Counted over EVERY account, not the selected company's: a row applies firm-wide, and with Kozman
            // selected every Benchmark position row used to show 0 staff.
            const head = r.positionOf
              ? accounts.filter((a) => a.positionKey === r.key).length
              : dashboardUsers.filter((u) => u.roleKey === r.key).length + accounts.filter((a) => !a.positionKey && a.roleKey === r.key).length;
            return (
              <div className="role-row" key={r.key}>
                <span className="role-rank" title="Hierarchy rank — 1 is most senior">L{r.rank}</span>
                <div className="role-row-main">
                  <div className="role-row-title">
                    <strong>{r.label}</strong>
                    {r.locked && <span className="role-tag locked">full access · locked</span>}
                    {r.isCustom && <span className="role-tag custom">custom</span>}
                    {r.reviewer && <span className="role-tag rev">reviewer</span>}
                    {r.positionOf && <span className="role-tag custom">{r.positionOf.company === "benchmark" ? "Benchmark" : "Kozman"}</span>}
                    {effective.includes("assignEmployees") && <span className="role-tag asg">can assign</span>}
                  </div>
                  <div className="role-row-meta">{r.locked ? "All pages · all actions" : `${(r.allowedPages || []).length} pages · ${effective.length} capabilities`}</div>
                </div>
                <span className="role-head" title="People currently holding this position">{head} staff</span>
                {/* Opens on what the row EFFECTIVELY grants, so saving it unchanged changes nothing. positionOf
                    travels too: the editor says different things about the CRM keys on a position row. It is
                    display-only; saveRoleModal sends the same fields as before. */}
                {!r.locked && <button type="button" className="link-btn" onClick={() => setRoleModal({ mode: "edit", key: r.key, label: r.label, rank: r.rank, allowedPages: [...(r.allowedPages || [])], actions: [...effective], reviewer: !!r.reviewer, canAssign: !!r.canAssign || effective.includes("assignEmployees"), protected: r.protected, isCustom: r.isCustom, positionOf: r.positionOf || null, busy: false, error: "" })}><Pencil size={13} /> Edit</button>}
              </div>
            );
          })}
        </div>
      </div>
    )}

    {roleModal && (
      <div className="crm-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setRoleModal(null); }}>
        <div className="crm-modal" style={{ width: 640, maxHeight: "88vh", overflowY: "auto" }}>
          <div className="crm-modal-title">{roleModal.mode === "edit" ? `Edit position — ${roleModal.label}` : "Add a position"}</div>
          <div className="crm-form-row"><label className="crm-form-label">Position name</label><input className="crm-form-input" value={roleModal.label} onChange={(e) => setRoleModal((x) => ({ ...x, label: e.target.value }))} placeholder="e.g. Senior Associate" /></div>
          <div className="crm-form-row">
            <label className="crm-form-label">Security rank</label>
            <p className="team-muted" data-security-rank-immutable="true">L{roleModal.rank} — immutable anti-escalation policy; capability edits cannot change it.</p>
          </div>
          {/* F4 — access and privileges are shown TOGETHER, section by section. They used to be two flat,
              unrelated grids: a list of pages, then a list of capabilities, with nothing indicating which
              privilege acts where. That made two things invisible — what a position can actually DO inside
              a section it has been given, and that a privilege is inert without its page (granting "Add &
              manage CRM leads" to a position that cannot open CRM did nothing).

              The SAVED SHAPE is unchanged — allowedPages and actions, exactly as before — so the server
              contract and sanitizeRolePayload are untouched. This is presentation. */}
          <div className="crm-form-row">
            <label className="crm-form-label">Access &amp; privileges</label>
            <p className="team-muted" style={{ fontSize: 11, margin: "0 0 10px" }}>
              Turn on a section to let this position open it, then choose what they may do inside it.
              Dashboard is always available.
            </p>
            <div className="role-perm-list">
              {/* P4.1: closings/contacts/portal are handled specially by canAccessPage (role-based /
                  always-internal / client-only) and are not in the server's ALL_PAGES, so a checkbox
                  here saved nothing — 3 silently-inert toggles. Offer only grid-grantable pages. */}
              {navItems.filter((n) => n.page !== "portal").map((n) => {
                const locked = n.page === "dashboard";
                // The New CRM page opens with the pipeline or the handover privilege, never from the page list:
                // the page gate (canAccessPage) and the server's CRM gate both ignore allowedPages for it, and no
                // stored row lists it. Decided here by that same gate, so a row holding crmPipeline shows the page
                // open rather than drawing its keys as inert. Its checkbox follows the privileges, so it is
                // read-only; ticking it used to change nothing but allowedPages.
                const byPrivilege = n.page === CRM_PAGE_KEY;
                const on = locked || (byPrivilege
                  ? canAccessPage({ resolvedCapabilities: roleModal.actions || [] }, CRM_PAGE_KEY)
                  : (roleModal.allowedPages || []).includes(n.page));
                const privs = capabilitiesForPage(n.page);
                return (
                  <div className={`role-perm-group${on ? " on" : ""}`} key={n.page}>
                    <label className="role-perm-page">
                      <input type="checkbox" checked={on} disabled={locked || byPrivilege} onChange={(e) => setRoleModal((x) => { const cur = new Set(x.allowedPages || []); if (e.target.checked) cur.add(n.page); else cur.delete(n.page); cur.add("dashboard"); return { ...x, allowedPages: [...cur] }; })} />
                      <span className="role-perm-page-label">{n.page === "insights" ? `${brandName} Insights` : n.page === "ai" ? `${brandName} AI` : n.label}</span>
                      {locked && <span className="role-perm-always">always on</span>}
                      {byPrivilege && <span className="role-perm-always">{CRM_LABELS.rolesPageByPrivilege}</span>}
                      {!privs.length && <span className="role-perm-none">view only</span>}
                    </label>
                    {privs.length > 0 && (
                      <div className="role-perm-privs">
                        {privs.map((c) => {
                          const granted = (roleModal.actions || []).includes(c.action);
                          // R-22 — a capability nothing reads yet SAYS SO, on the screen. Driven by the
                          // record's own `planned` field, so the next placeholder is marked by adding the
                          // field rather than by editing this component.
                          return (
                            <label key={c.action} className={`role-perm-priv${granted ? " on" : ""}${on && !c.planned ? "" : " inert"}`}
                              title={c.planned || (on ? undefined : byPrivilege ? `${n.label} ${CRM_LABELS.rolesPageByPrivilege}.` : `Turn on ${n.label} for this privilege to take effect.`)}>
                              <input type="checkbox" checked={granted} onChange={(e) => setRoleModal((x) => { const cur = new Set(x.actions || []); if (e.target.checked) cur.add(c.action); else cur.delete(c.action); return { ...x, actions: [...cur] }; })} />
                              {c.label}
                              {c.planned && <span className="role-perm-planned" data-planned={c.action}>not built yet</span>}
                            </label>
                          );
                        })}
                        {/* Said, not hidden: a privilege ticked here does nothing until the section is on.
                            Silently ignoring it is how an operator ends up believing a position has an
                            ability it does not have. */}
                        {!on && privs.some((c) => (roleModal.actions || []).includes(c.action)) && (
                          <p className="role-perm-warn">Not in effect — this position cannot open {n.label}.</p>
                        )}
                        {/* Round 1a §12.1.5, and the role split: which note depends on the row. On a legacy row
                            (shared by role name) a stamped save keeps every CRM key the accounts' template grants,
                            so unticking one there takes it from nobody. A position row is the position's exact
                            grant: unticking a key there removes it from everyone holding the position. */}
                        {n.page === CRM_PAGE_KEY && (roleModal.positionOf
                          ? <p className="role-perm-warn" data-crm-position-note="position">{CRM_LABELS.rolesPositionRowNote}</p>
                          : <p className="role-perm-warn" data-crm-position-note="legacy">{CRM_LABELS.rolesPositionNote}</p>)}
                      </div>
                    )}
                  </div>
                );
              })}
              {UNSCOPED_CAPABILITIES.length > 0 && (
                <div className="role-perm-group on">
                  <div className="role-perm-page"><span className="role-perm-page-label">Not tied to a section</span></div>
                  <div className="role-perm-privs">
                    {UNSCOPED_CAPABILITIES.map((c) => {
                      const granted = (roleModal.actions || []).includes(c.action);
                      return (
                        <label key={c.action} className={`role-perm-priv${granted ? " on" : ""}${c.planned ? " inert" : ""}`}
                          title={c.planned || undefined}>
                          <input type="checkbox" checked={granted} onChange={(e) => setRoleModal((x) => { const cur = new Set(x.actions || []); if (e.target.checked) cur.add(c.action); else cur.delete(c.action); return { ...x, actions: [...cur] }; })} />
                          {c.label}
                          {c.planned && <span className="role-perm-planned" data-planned={c.action}>not built yet</span>}
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
          <label className="set-pref"><input type="checkbox" checked={!!roleModal.reviewer} onChange={(e) => setRoleModal((x) => ({ ...x, reviewer: e.target.checked }))} /> This position reviews / approves others' work (an oversight &amp; visibility layer)</label>
          {roleModal.error && <p className="auth-error">{roleModal.error}</p>}
          <div className="crm-modal-actions" style={{ justifyContent: "space-between" }}>
            <div>{roleModal.mode === "edit" && roleModal.isCustom && !roleModal.protected && <button type="button" className="link-btn danger" onClick={() => deleteRole(roleModal.key)}><Trash2 size={13} /> Delete position</button>}</div>
            <div style={{ display: "flex", gap: "8px" }}>
              <button type="button" className="secondary-action" onClick={() => setRoleModal(null)}>Cancel</button>
              <button type="button" className="primary-action" disabled={roleModal.busy} onClick={saveRoleModal}>{roleModal.busy ? "Saving…" : roleModal.mode === "edit" ? "Save changes" : "Create position"}</button>
            </div>
          </div>
        </div>
      </div>
    )}

    {/* Activity / audit log — accountability trail (leadership oversight) */}
    {["admin", "ceo", "coo"].includes(roleKey) && (
      <div className="settings-card">
        <div className="roles-head">
          <div>
            <p className="eyebrow">Accountability</p>
            <h2>Activity Log</h2>
            <p style={{ maxWidth: 620 }}>A chronological record of who changed what — role &amp; permission edits, automations, services, assignment templates, approvals, invites, recurring engagements and email settings. Your internal audit trail.</p>
          </div>
          <button type="button" className="secondary-action" onClick={loadAuditLog}><RefreshCw size={15} /> Refresh</button>
        </div>
        <div className="audit-filters">
          <div className="audit-cat-chips">
            {AUDIT_CATS.map((c) => (
              <button key={c.key} type="button" className={`audit-chip${auditCat === c.key ? " active" : ""}`} onClick={() => setAuditCat(c.key)}>{c.label}</button>
            ))}
          </div>
          <input className="crm-form-input" style={{ maxWidth: 240 }} placeholder="Search actor or action…" value={auditSearch} onChange={(e) => setAuditSearch(e.target.value)} />
        </div>
        {/* AUD-R6-F-7: an empty feed and a blanked one used to render identically. The server has always
            known which it was; this is the surface saying so, with the reason, so the route from
            "nothing here" to "a client company name is shadowing your own records" exists at all. */}
        {auditWithheld && auditWithheld.total > 0 && (
          <p className="team-muted" style={{ marginTop: 12, marginBottom: 0 }}>
            {auditWithheld.rosterAvailable === false
              ? `Withholding all ${auditWithheld.total} of your entries: the client roster could not be read, so none of them can be checked. This is a system fault, not an empty log — tell an administrator.`
              : `${auditWithheld.total} of your own ${auditWithheld.total === 1 ? "entry is" : "entries are"} withheld from this view${
                  auditWithheld.because
                    ? ` (${auditWithheld.because.foreignClient} naming a client outside your projects, ${auditWithheld.because.unclassifiable} too long or too deeply nested to check)`
                    : ""
                }.`}
          </p>
        )}
        {(() => {
          const q = auditSearch.trim().toLowerCase();
          const rows = auditEvents.filter((e) => (auditCat === "all" || e.category === auditCat) && (!q || `${e.actor} ${e.message}`.toLowerCase().includes(q)));
          if (!rows.length) return <p className="team-muted" style={{ marginTop: 14 }}>{auditEvents.length ? "No activity matches this filter." : (auditWithheld && auditWithheld.total > 0) ? "Every entry in your feed is withheld — see the note above." : "No activity recorded yet — changes you make will appear here."}</p>;
          return (
            <div className="audit-list">
              {rows.map((e) => {
                const cat = AUDIT_CAT_MAP[e.category] || { label: e.category, color: "var(--text-muted)", tint: "rgba(var(--neutral-rgb), 0.14)" };
                return (
                  <div className="audit-row" key={e.id}>
                    <span className="audit-cat" style={{ background: cat.tint, color: (cat.color === "var(--danger)" || cat.color === "var(--success)") ? cat.color : "var(--text)", borderColor: "transparent" }}>{cat.label}</span>
                    <div className="audit-main">
                      <span className="audit-msg"><strong>{e.actor}</strong> {e.message}</span>
                      {/* A structured field added to defeat truncation is not a fix until a reader
                          renders it (AUD-R4-B-4). `facts` is what the SERVER asserts about what an
                          operation destroyed; it has its own budget, so no length of caller-supplied
                          text can evict it from the line above. Rendered here so it is actually
                          readable by the person the record exists for. */}
                      {e.facts?.clearedApproval && (
                        <span className="audit-facts">
                          cleared a pending approval — source <strong>{e.facts.clearedApproval.source}</strong>
                          {"; "}evidence at submit{" "}
                          <strong>
                            {e.facts.clearedApproval.evidenceAtSubmit
                              ? `${e.facts.clearedApproval.evidenceAtSubmit.msg} update(s) / ${e.facts.clearedApproval.evidenceAtSubmit.att} document(s)`
                              : "not recorded"}
                          </strong>
                          {e.facts.clearedApproval.submittedBy?.value && (
                            <>
                              {"; submitted by "}
                              {e.facts.clearedApproval.submittedBy.value}
                              {e.facts.clearedApproval.submittedBy.attested === false && (
                                <em title="Supplied by the submitter, not verified by the system"> (self-declared)</em>
                              )}
                            </>
                          )}
                        </span>
                      )}
                      <span className="audit-time">{fmtAuditTime(e.ts)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })()}
      </div>
    )}

    {/* Automations — alert/reminder recipes (operations leadership) */}
    {["admin", "ceo", "coo"].includes(roleKey) && (
      <div className="settings-card">
        <div className="roles-head">
          <div>
            <p className="eyebrow">Workflow</p>
            <h2>Automations</h2>
            <p style={{ maxWidth: 620 }}>Switch on rules that watch your tasks and send alerts automatically — no manual checking. They run on a daily schedule; use “Run now” to test immediately. These only send notifications — nothing is changed or deleted.</p>
          </div>
          <button type="button" className="secondary-action" disabled={automationBusy} onClick={runAutomationsNow}>{automationBusy ? "Running…" : "Run now"}</button>
        </div>
        <div className="auto-rules">
          {automations.map((a) => (
            <div className={`auto-rule${a.enabled ? " on" : ""}`} key={a.id}>
              <label className="auto-rule-switch">
                <input type="checkbox" checked={a.enabled} onChange={(e) => toggleAutomation(a.id, e.target.checked)} />
                <span className="auto-rule-track" />
              </label>
              <div className="auto-rule-main">
                <strong>{a.label}</strong>
                <span>{a.description}</span>
                {a.enabled && a.type === "deadline_reminder" && (
                  <div className="auto-rule-cfg">Days before due:<input type="number" min="1" max="30" value={a.config?.daysBefore ?? 3} onChange={(e) => updateAutomationLocal(a.id, { daysBefore: Math.max(1, Math.min(30, Number(e.target.value) || 1)) })} onBlur={() => commitAutomation(a.id)} /></div>
                )}
                {a.enabled && a.type === "review_reminder" && (
                  <div className="auto-rule-cfg">Stage name contains:<input type="text" value={a.config?.stageKeyword ?? "Review"} onChange={(e) => updateAutomationLocal(a.id, { stageKeyword: e.target.value })} onBlur={() => commitAutomation(a.id)} /></div>
                )}
              </div>
              <span className="auto-rule-meta">{a.lastRun ? `Last run ${new Date(a.lastRun).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })} · ${a.lastCount || 0} alert${a.lastCount === 1 ? "" : "s"}` : "Not run yet"}</span>
            </div>
          ))}
        </div>
      </div>
    )}

    {/* T10: basic user settings */}
    <div className="settings-card">
      <p className="eyebrow">Account</p>
      <h2>User settings</h2>
      <p>Your profile and preferences.</p>
      <div className="mypos-grid" style={{ marginTop: "14px" }}>
        <div className="mypos-cell"><span className="mypos-label">Name</span><div className="mypos-val" style={{ color: "var(--text)", fontWeight: 600 }}>{currentUserName}</div></div>
        <div className="mypos-cell"><span className="mypos-label">Role</span><div className="mypos-val"><span className={`partner-role-badge role-${roleKey}`}>{currentUserRole}</span></div></div>
        <div className="mypos-cell"><span className="mypos-label">Email</span><div className="mypos-val" style={{ color: "var(--text-muted)" }}>{currentUserLogin || `${currentUserName.split(" ")[0].toLowerCase()}@faroukkozman.net`}</div></div>
      </div>
      <div className="notif-prefs">
        <h3 className="notif-prefs-head">Notifications</h3>
        <p className="team-muted" style={{ fontSize: 11.5, margin: "0 0 10px" }}>Choose which alerts appear in your bell. Muting a category hides it from both the bell list and the unread badge — useful for cutting noise.</p>
        <div className="notif-prefs-list">
          {NOTIF_CATS.map((c) => {
            const on = notifPrefs[c.key] !== false;
            return (
              <label key={c.key} className={`notif-pref-row${on ? " on" : ""}`}>
                <input type="checkbox" checked={on} onChange={() => toggleNotifPref(c.key)} />
                <span className="notif-pref-text"><strong>{c.label}</strong><span>{c.hint}</span></span>
              </label>
            );
          })}
        </div>
        <label className="set-pref" style={{ marginTop: 16 }}><input type="checkbox" checked={emailNotif} onChange={toggleEmailNotif} /> Also email me about overdue tasks &amp; assignments</label>
      </div>
    </div>

    {/* T10: service creation. Round 7: the exact Administrator only, the server's rule on every template route. */}
    {canManageServices && (
      <div className="settings-card">
        <p className="eyebrow">Configuration</p>
        <h2>Services &amp; checklists</h2>
        <p>Each service is a stage-by-stage task checklist. It becomes the project's tasks when a project is created from it. Edit any template, archive the ones you're not using, or build a new one below.</p>
        {(() => {
          const active = customServices.filter((s) => !s.archived);
          const archived = customServices.filter((s) => s.archived);
          const svcRow = (s) => (
            <div className="svc-existing-row" key={s.name}>
              <div className="svc-existing-meta">
                <strong>{s.name}{s.builtin ? <span style={{ marginLeft: 8, fontSize: 10, fontWeight: 600, color: "var(--text-dim, var(--text-dim))", border: "1px solid var(--border)", borderRadius: 6, padding: "1px 6px", textTransform: "uppercase", letterSpacing: 0.4 }}>built-in</span> : null}</strong>
                <span>{(s.stageCount ?? Object.keys(s.stages || {}).length)} stage(s) · {(s.taskCount ?? Object.values(s.stages || {}).reduce((n, a) => n + (a?.length || 0), 0))} tasks</span>
              </div>
              <div style={{ display: "flex", gap: 12, alignItems: "center", flexShrink: 0 }}>
                {!s.archived && <button type="button" className="link-btn" onClick={() => startEditService(s)}>Edit</button>}
                {s.archived
                  ? <button type="button" className="link-btn" onClick={() => archiveService(s.name, false)}>Restore</button>
                  : <button type="button" className="link-btn" onClick={() => archiveService(s.name, true)}>Archive</button>}
                {!s.builtin && <button type="button" className="link-btn danger" onClick={() => deleteService(s.name)}>Delete</button>}
              </div>
            </div>
          );
          return (
            <>
              {active.length > 0 && (<div className="svc-existing"><p style={{ margin: "0 0 6px", fontSize: 11, fontWeight: 700, letterSpacing: 0.4, textTransform: "uppercase", color: "var(--text-dim, var(--text-dim))" }}>Active services ({active.length})</p>{active.map(svcRow)}</div>)}
              {archived.length > 0 && (
                <details className="svc-existing" style={{ marginTop: 10 }}>
                  <summary style={{ cursor: "pointer", fontSize: 11, fontWeight: 700, letterSpacing: 0.4, textTransform: "uppercase", color: "var(--text-dim, var(--text-dim))" }}>Archived ({archived.length})</summary>
                  <div style={{ marginTop: 8 }}>{archived.map(svcRow)}</div>
                </details>
              )}
            </>
          );
        })()}
        <div className="svc-builder">
          <p style={{ margin: "4px 0 10px", fontSize: 13, fontWeight: 700, color: "var(--text, var(--text))" }}>{svcEditing ? `Editing: ${svcEditing}` : "New template"}</p>
          <input className="crm-form-input" placeholder="Service name (e.g. VAT Return)" value={svcForm.name} onChange={(e) => setSvcForm((f) => ({ ...f, name: e.target.value }))} />
          {svcForm.stages.map((st, si) => (
            <div className="svc-stage-block" key={si}>
              <div className="svc-stage-head">
                <input className="crm-form-input" placeholder={`Stage ${si + 1} name (e.g. Data Collection)`} value={st.name} onChange={(e) => setSvcForm((f) => { const s = [...f.stages]; s[si] = { ...s[si], name: e.target.value }; return { ...f, stages: s }; })} />
                {svcForm.stages.length > 1 && <button type="button" className="link-btn danger" onClick={() => setSvcForm((f) => ({ ...f, stages: f.stages.filter((_, i) => i !== si) }))}>Remove stage</button>}
              </div>
              {st.tasks.map((t, ti) => (
                <div className="svc-task-row" key={ti}>
                  <input className="crm-form-input" placeholder="Task name" value={t.name} onChange={(e) => setSvcForm((f) => { const s = [...f.stages]; const tk = [...s[si].tasks]; tk[ti] = { ...tk[ti], name: e.target.value }; s[si] = { ...s[si], tasks: tk }; return { ...f, stages: s }; })} />
                  <select className="crm-form-input" style={{ maxWidth: 150 }} value={t.requires} onChange={(e) => setSvcForm((f) => { const s = [...f.stages]; const tk = [...s[si].tasks]; tk[ti] = { ...tk[ti], requires: e.target.value }; s[si] = { ...s[si], tasks: tk }; return { ...f, stages: s }; })}>
                    <option value="message">💬 Message</option>
                    <option value="document">📎 Document</option>
                    <option value="either">💬📎 Message or document</option>
                  </select>
                  {st.tasks.length > 1 && <button type="button" className="svc-x" onClick={() => setSvcForm((f) => { const s = [...f.stages]; s[si] = { ...s[si], tasks: s[si].tasks.filter((_, i) => i !== ti) }; return { ...f, stages: s }; })}><X size={13} /></button>}
                </div>
              ))}
              <button type="button" className="link-btn" onClick={() => setSvcForm((f) => { const s = [...f.stages]; s[si] = { ...s[si], tasks: [...s[si].tasks, { name: "", requires: "message" }] }; return { ...f, stages: s }; })}>+ Add task</button>
            </div>
          ))}
          <div className="svc-builder-actions">
            <button type="button" className="secondary-action" onClick={() => setSvcForm((f) => ({ ...f, stages: [...f.stages, { name: "", tasks: [{ name: "", requires: "message" }] }] }))}>+ Add stage</button>
            {svcEditing && <button type="button" className="link-btn" onClick={cancelEditService}>Cancel</button>}
            <button type="button" className="primary-action" disabled={svcBusy} onClick={saveService}>{svcBusy ? "Saving…" : svcEditing ? "Save changes" : "Create service"}</button>
          </div>
          {svcError && <p style={{ color: "var(--danger)", fontSize: 12, margin: "8px 0 0" }}>{svcError}</p>}
        </div>
      </div>
    )}

    {/* New CRM round 1b: the AED-to-EGP rate and each template's CRM fields; rounds 5-6 add the renewal settings.
        The exact Administrator only (roleKey "admin"), matching the server's Settings rule on those routes. */}
    {roleKey === "admin" && <CrmSettingsSection ui={crmSettingsUi} setUi={setCrmSettingsUi} load={loadCrmSettings} saveRate={saveCrmRate} saveService={saveCrmServiceFields} saveRenewal={saveCrmRenewalSettings}
      templatesKey={customServices.map((s) => `${s.id || ""}:${s.name}:${s.archived ? 1 : 0}`).join("|")} />}

    {/* T10/T5: email (SMTP) config — admin/CEO only */}
    {(roleKey === "ceo" || roleKey === "admin") && emailCfg && (
      <div className="settings-card">
        <p className="eyebrow">Integrations</p>
        <h2>Email (SMTP) for invites</h2>
        <p>Used to send sign-up invitations from your company mailbox (e.g. <strong>kozman@faroukkozman.net</strong>). Credentials are stored on the server and never shown back. Until set, invites generate a copyable link instead of sending.</p>
        <div className="email-cfg-grid">
          <label>From name<input className="crm-form-input" value={emailCfg.fromName || ""} onChange={(e) => setEmailCfg((c) => ({ ...c, fromName: e.target.value }))} /></label>
          <label>From email<input className="crm-form-input" value={emailCfg.fromEmail || ""} onChange={(e) => setEmailCfg((c) => ({ ...c, fromEmail: e.target.value }))} /></label>
          <label>SMTP host<input className="crm-form-input" placeholder="mail.privateemail.com" value={emailCfg.host || ""} onChange={(e) => setEmailCfg((c) => ({ ...c, host: e.target.value }))} /></label>
          <label>Port<input className="crm-form-input" type="number" value={emailCfg.port || 587} onChange={(e) => setEmailCfg((c) => ({ ...c, port: e.target.value }))} /></label>
          <label>Username<input className="crm-form-input" value={emailCfg.user || ""} onChange={(e) => setEmailCfg((c) => ({ ...c, user: e.target.value }))} /></label>
          <label>Password{emailCfg.hasPassword ? " (set — blank keeps it)" : ""}<input className="crm-form-input" type="password" value={emailPass} onChange={(e) => setEmailPass(e.target.value)} placeholder={emailCfg.hasPassword ? "••••••••" : "App password"} /></label>
          <label className="set-pref" style={{ gridColumn: "1 / -1" }}><input type="checkbox" checked={!!emailCfg.secure} onChange={(e) => setEmailCfg((c) => ({ ...c, secure: e.target.checked }))} /> Use SSL/TLS (typically port 465)</label>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "10px", marginTop: "12px" }}>
          <button type="button" className="primary-action" disabled={emailBusy} onClick={saveEmailCfg}>{emailBusy ? "Saving…" : "Save email settings"}</button>
          {emailMsg && <span style={{ fontSize: 12, color: "var(--success)" }}>{emailMsg}</span>}
        </div>
      </div>
    )}
  </section>
  );
});

export default SettingsView;
