import React, { useState, useEffect } from "react";
import { Search, UserPlus, Pencil, Copy } from "lucide-react";
import { avatarStyle } from "../../lib/palette";
import { MEMBER_ROLE_OPTIONS, MEMBER_PAGE_TOGGLES, PORTAL_CATEGORY_TOGGLES } from "../../lib/constants";
import { canManageMembers as canManageMembersFn, canResetPasswordFor, canAssignRole, canGrantCapabilities, isStrictlyBelow } from "../../lib/permissions";
import { ORG_ACCOUNT_STATE, offerableRoleOptions } from "../../lib/orgAccountState";
import { useActions } from "../../context/ActionsContext.js";
import { CAPABILITIES, ROLE_TEMPLATES, TEMPLATE_LEGACY_ROLE } from "../../../shared/company-role-model.mjs";

// Phase 3 view #5 — extraction of the "org" (Org & Teams) view.
//
// This view owns NO state. Everything it renders is App-owned and arrives as a PROP:
//
//  - SERVER DATA: the odooData slices (employees/departments/companies/users), plus accounts /
//    roleList / companyAccessBusy. odooData is cross-navigation cached by App's loader, and
//    accounts/roleList load once at App mount and are shared (roleList also feeds the global
//    ROLE_REGISTRY), so localizing any of them would drop the cache / break permissions.
//
//  - UI STATE: orgSearch / orgSelectedId / memberModal. These look view-local — nothing outside the
//    org block reads them — but they are NOT. This view is mounted as {activePage === "org" && ...},
//    so it UNMOUNTS on navigation, while App never does. MEASURED on the pristine pre-extraction
//    tree (8df0c19): a typed search, a selected person, and even an open member modal all SURVIVE a
//    navigate-away-and-back. Declaring them here instead would reset all three on revisit — a
//    user-visible UX regression, and the same trap that BLOCKed the contacts extraction (there it
//    was cached data; the rule generalizes to UI state). App keeps them; we take value + setter.
//    useState setters are referentially stable, so taking them as props costs no re-render.
//
// Because memberModal stays App-owned, `submitMemberInvite` (which closes over it) and the Escape
// branch of App's global key handler BOTH stay in App, untouched — so the Escape priority chain
// keeps its exact "first match wins, and only it closes" semantics. Nothing to relocate, and no
// listener-ordering hazard. submitMemberInvite/deleteAccount/setUserCompanyAccess come through the
// stable ActionsContext (they are re-created each render; as raw props they would defeat React.memo).
//
// Props are Rule-3 SLICES (employees/departments/companies/users), never the odooData container.
//
// NAMED CHANGES (not pure move — see docs/phase3-org-evidence.md):
//  - currentUser.roleKey -> roleKey prop (3 sites).
//  - odooData.employees/departments/companies/users -> the four slice props (6 sites).
//  - the block's IIFE wrapper is flattened into the component body (structure only).
// T1.5: ONE toggle grid, used by BOTH the page-access and the portal-category checkboxes. Hand-writing a
// second grid is precisely what P4.1 had to go and correct — a spare copy is how drift returns.
//
// `emptyValue` is load-bearing and DIFFERS per use, which is why it is an explicit prop rather than a
// default: page access collapses an empty set to null (meaning "fall back to the role's default"), while
// portal categories must keep [] (meaning "granted nothing"). Passing the wrong one would silently turn
// "the operator ticked nothing" into a FULL grant.
// onChange receives a COMPUTE FUNCTION rather than a finished value, so the caller can apply it inside
// its state updater and the transition always reads the latest list — the original inline code did this
// and computing from the render-time prop instead would drop the earlier of two toggles batched into one
// render. The empty/dedupe rule still lives in exactly one place: here.
function ToggleGrid({ options, selected, onChange, emptyValue }) {
  const list = Array.isArray(selected) ? selected : [];
  return (
    <div className="page-toggles">
      {options.map((o) => {
        const on = list.includes(o.key);
        return (
          <label key={o.key} className={`page-toggle${on ? " on" : ""}`}>
            <input type="checkbox" checked={on} onChange={(e) => {
              const checked = e.target.checked;
              onChange((cur) => {
                const from = Array.isArray(cur) ? cur : [];
                const next = checked ? [...new Set([...from, o.key])] : from.filter((k) => k !== o.key);
                return next.length ? next : emptyValue;
              });
            }} />{o.label}
          </label>
        );
      })}
    </div>
  );
}
const PAGE_TOGGLE_OPTIONS = MEMBER_PAGE_TOGGLES.map((p) => ({ key: p.page, label: p.label }));
const PORTAL_CATEGORY_KEYS = PORTAL_CATEGORY_TOGGLES.map((c) => c.key);

const OrgView = React.memo(function OrgView({ employees, departments, companies, users, accounts, disabledAccounts, clientCompanies, roleList, companyAccessBusy, currentCompany, roleKey, userCapabilities, currentAccountId, orgSearch, setOrgSearch, orgSelectedId, setOrgSelectedId, memberModal, setMemberModal }) {
  const { submitMemberInvite, deleteAccount, setAccountStatus, setUserCompanyAccess, loadClientCompanies } = useActions();
  // T1.3: lazily fetch the client-company list the first time a member modal targets a client-role
  // account, so the picker has options without every Org & Teams visit hitting Odoo.
  const clientCos = clientCompanies || { list: [], loaded: false, busy: false, error: "" };
  useEffect(() => {
    if (memberModal && memberModal.roleKey === "client" && !clientCos.loaded && !clientCos.busy) loadClientCompanies();
  }, [memberModal, clientCos.loaded, clientCos.busy, loadClientCompanies]);

  // ── Org & Teams — avatar colours + member-management permission gates ──
  const initials = (n = "") => n.split(" ").slice(0, 2).map((w) => w[0] || "").join("").toUpperCase() || "—";
  const av = avatarStyle;  // fill + readable ink, keyed on the person's name (src/lib/palette.js)
  // The identity every gate below is evaluated against. roleKey + capabilities arrive as primitives
  // rather than the currentUser object, which is rebuilt each render and would defeat React.memo.
  const currentAccount = (accounts || []).find((account) => Number(account.id) === Number(currentAccountId));
  const me = { ...(currentAccount || {}), roleKey, resolvedCapabilities: userCapabilities || currentAccount?.resolvedCapabilities || null };
  // ONE capability, replacing the four hardcoded role arrays this view used to carry (member controls,
  // page-access toggles, company-access toggles). Those arrays disagreed with the server — cfo and
  // operations were shown buttons that 403'd, and the ERP Admin was hidden from controls it could
  // actually use — because each was an independent guess at the same authority. canPerform reads the
  // live registry, which is the same source the server's accountCan reads, so a control is now shown
  // if and only if the server would accept it.
  const canManage = canManageMembersFn(me);
  // Per-row gates. Hierarchical actions are bounded by rank on BOTH sides, mirroring the server: you
  // may rename anyone you manage (a rename is not a privilege change), but you may only REMOVE or
  // RESET someone strictly below your own level. Evaluating per row is what keeps the button set
  // honest — a peer's row simply has no Remove button rather than one that fails.
  // Self-removal is refused by the server (400 "You can't remove your own account"), so the button must
  // not be offered on your own row either — the whole point of gating on the real rule is that no
  // control is shown that the server would turn down.
  const canRemove = (a) => canManage && a.id !== currentAccountId && (roleKey === "admin" || isStrictlyBelow(me, a));
  const canReset = (a) => canResetPasswordFor(me, a);
  const canGrantTo = (targetRoleKey) => canGrantCapabilities(me) && isStrictlyBelow(me, { roleKey: targetRoleKey });

  // The reset URL is credential-equivalent, so it is held only in this component until copied or closed.
  const [pwReset, setPwReset] = useState(null);
  async function resetPassword(a) {
    setPwReset({ id: a.id, name: a.name, email: a.email, busy: true, error: "", link: "", copied: false });
    try {
      const r = await fetch(`/integrations/odoo/accounts/${a.id}/reset-password-link`, { method: "POST", credentials: "include" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setPwReset((p) => (p ? { ...p, busy: false, error: d.error || "Could not reset the password." } : p)); return; }
      setPwReset((p) => (p ? { ...p, busy: false, link: String(d.resetLink || "") } : p));
    } catch {
      setPwReset((p) => (p ? { ...p, busy: false, error: "Could not reach the server." } : p));
    }
  }

  // R-3 — the invite link, retrieved from the ONE endpoint allowed to issue it. Same §4 exception as
  // pwReset above and for the same reason: the link is credential-equivalent (whoever holds the token
  // can set that account's password), so the shortest lifetime is the point. Navigating away discards
  // it; retrieving again is one click and is audited each time.
  //
  // Both call sites — the Organization sidebar and the members list — use this one function, which
  // calls the one server boundary. The rows are different objects (a person vs an account) so they are
  // not unified, but nothing about issuing a link is written twice.
  const [inviteLink, setInviteLink] = useState(null);
  async function fetchInviteLink(a) {
    setInviteLink({ id: a.id, name: a.name, email: a.email, busy: true, error: "", link: "", copied: false });
    try {
      const r = await fetch(`/integrations/odoo/accounts/${a.id}/invite-link`, {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: "{}",
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setInviteLink((p) => (p ? { ...p, busy: false, error: d.error || "Could not issue a sign-up link." } : p)); return; }
      setInviteLink((p) => (p ? { ...p, busy: false, link: String(d.inviteLink || "") } : p));
    } catch {
      setInviteLink((p) => (p ? { ...p, busy: false, error: "Could not reach the server." } : p));
    }
  }

  // UID 1729 — the chart is the approved dashboard roster, not a loose name join against Odoo HR.
  // Only active, explicitly roster-listed accounts in the selected company become people here.
  const orgEmps = (accounts || [])
    .filter((account) => account.status === "active" && account.rosterListed === true && account.roleKey !== "admin"
      && (!currentCompany || Number(account.companyId) === Number(currentCompany)) && String(account.name || "").trim())
    .map((account) => ({ id: `account:${account.id}`, accountId: account.id, account, userId: account.odooUserId || null,
      name: account.name, email: account.email || "", jobTitle: account.position || account.role || "—",
      department: account.department || "Team", departmentId: `${account.companyId}:${account.department || "Team"}`,
      companyId: Number(account.companyId), company: (companies || []).find((row) => Number(row.id) === Number(account.companyId))?.name || "Company",
      managerId: null }));
  const orgDepts = [...new Map(orgEmps.map((employee) => [employee.departmentId, {
    id: employee.departmentId, name: employee.department, companyId: employee.companyId, parentId: null, managerId: null,
  }])).values()];
  const orgComps = companies || [];
  const visibleComps = currentCompany ? orgComps.filter((c) => c.id === currentCompany) : orgComps;
  const oq = orgSearch.trim().toLowerCase();
  const empMatch = (e) => !oq || e.name.toLowerCase().includes(oq) || String(e.jobTitle || "").toLowerCase().includes(oq) || String(e.department || "").toLowerCase().includes(oq);
  const empsInDept = (deptId) => orgEmps.filter((e) => e.departmentId === deptId && empMatch(e));
  const topDeptsOf = (cid) => orgDepts.filter((d) => d.companyId === cid && !d.parentId);
  const childDeptsOf = (pid, cid) => orgDepts.filter((d) => d.parentId === pid && d.companyId === cid);
  const compHead = (cid) => orgEmps.filter((e) => e.companyId === cid).length;
  const orgTotal = currentCompany ? compHead(currentCompany) : orgEmps.length;
  const empById = (id) => orgEmps.find((e) => e.id === id) || null;
  const selEmp = empById(orgSelectedId);
  const orgMgr = selEmp && selEmp.managerId ? empById(selEmp.managerId) : null;
  const orgReports = selEmp ? orgEmps.filter((e) => e.managerId === selEmp.id) : [];
  const EmpChip = ({ e }) => (
    <button type="button" className={`team-chip team-chip-btn${selEmp && selEmp.id === e.id ? " sel" : ""}`} onClick={() => setOrgSelectedId(e.id)}>
      <span className="team-chip-av" style={{ ...av(e.name) }}>{initials(e.name)}</span>{e.name}<small>{e.jobTitle || "—"}</small>
    </button>
  );
  const renderDept = (d, cid, depth) => {
    const people = empsInDept(d.id);
    const kids = childDeptsOf(d.id, cid);
    if (oq && people.length === 0 && kids.every((k) => empsInDept(k.id).length === 0)) return null;
    const head = d.managerId ? empById(d.managerId) : null;
    return (
      <div className={`org-dept${depth ? " org-dept-sub" : ""}`} key={d.id}>
        <div className="org-dept-head">
          <strong>{d.name}</strong>
          {head && <span className="org-dept-mgr">Head: {head.name}</span>}
          <span className="org-dept-count">{people.length}</span>
        </div>
        {people.length > 0 && <div className="org-dept-people">{people.map((e) => <EmpChip key={e.id} e={e} />)}</div>}
        {kids.map((k) => renderDept(k, cid, depth + 1))}
      </div>
    );
  };

  return (
    <section className="org-page">
      <div className="org-layout">
        <div className="org-main">
          <div className="org-headline">
            <div><p className="eyebrow">Organisation</p><h2 style={{ margin: "2px 0 0" }}>{currentCompany ? (orgComps.find((c) => c.id === currentCompany)?.name || "Company") : "All companies"}</h2></div>
            <span className="org-headcount">{orgTotal} people</span>
          </div>
          <div className="org-toolbar">
            <div className="section-search org-search"><Search size={16} /><input value={orgSearch} onChange={(e) => setOrgSearch(e.target.value)} placeholder="Search people by name, title or department…" /></div>
            {canManage && <button type="button" className="primary-action" onClick={() => setMemberModal({ mode: "add", name: "", email: "", role: "Team Member", position: "", roleKey: "employee", origRoleKey: null, roleTemplateKey: "staff_basic", companyId: currentCompany || "", capabilityOverrides: { allow: [], deny: [] }, rosterListed: false, capabilities: [], allowedPages: null, clientId: null, portalCategories: null, busy: false, error: "", result: null })}><UserPlus size={15} /> Add member</button>}
          </div>
          <div className="org-companies">
            {orgEmps.length === 0 ? (
              <div className="team-muted" style={{ padding: "20px" }}>No active roster-listed people belong to this company.</div>
            ) : visibleComps.map((co) => (
              <div className="org-company" key={co.id}>
                <div className="org-company-head"><h3>{co.name}</h3><span className="org-headcount">{compHead(co.id)} people</span></div>
                {topDeptsOf(co.id).map((d) => renderDept(d, co.id, 0))}
              </div>
            ))}
          </div>

          {canManage && accounts.length > 0 && (
            <div className="org-accounts">
              <div className="org-accounts-head"><h3>Added &amp; invited members</h3><span className="org-headcount">{accounts.length}</span></div>
              <div className="org-accounts-list">
                {accounts.map((a) => (
                  <div className="org-account-row" key={a.id}>
                    <span className="team-chip-av" style={{ ...av(a.name) }}>{initials(a.name)}</span>
                    <div className="org-account-meta"><strong>{a.name}</strong><span>{a.email} · {a.role}</span></div>
                    <span className={`acct-status acct-${a.status}`}>{a.status === "active" ? "Active" : a.status === "disabled" ? "Disabled" : "Invited"}</span>
                    {/* origRoleKey is the member's role as STORED. submitMemberInvite compares against it
                        and omits roleKey from the PUT unless the position actually changed, so a rename
                        never reaches the server's grant boundary — the fix for "a CEO cannot rename an
                        admin member". capabilities travels too so the grant toggle can render its state. */}
                    <button type="button" className="link-btn" onClick={() => setMemberModal({ mode: "edit", id: a.id, name: a.name, email: a.email, role: a.role, position: a.position || a.role || "", roleKey: a.roleKey, origRoleKey: a.roleKey, roleTemplateKey: a.roleTemplateKey || "staff_basic", companyId: a.companyId || currentCompany || "", capabilityOverrides: a.capabilityOverrides || { allow: [], deny: [] }, rosterListed: a.rosterListed === true, capabilities: Array.isArray(a.capabilities) ? [...a.capabilities] : [], allowedPages: a.allowedPages || null, clientId: a.clientId || null, portalCategories: Array.isArray(a.portalCategories) ? [...a.portalCategories] : null, busy: false, error: "", result: null })}><Pencil size={13} /> Edit</button>
                    {canReset(a) && a.status === "active" && (
                      <button type="button" className="link-btn" onClick={() => resetPassword(a)}>Reset password</button>
                    )}
                    {/* R-3b. An ADDITION to the invited branch, not a replacement: reset renders only for
                        `active` and this only for `invited`, so no row ever shows both. Same endpoint and
                        same boundary as the sidebar control — one place issues a link. */}
                    {canManage && a.status === "invited" && (
                      <button type="button" className="link-btn" onClick={() => fetchInviteLink(a)}>Invite link</button>
                    )}
                    {/* Role split: a disabled account is switched back on here, by the Administrator only. */}
                    {roleKey === "admin" && a.status === "disabled" && (
                      <button type="button" className="link-btn" onClick={() => setAccountStatus(a, "active")}>Enable</button>
                    )}
                    {canRemove(a) && <button type="button" className="link-btn danger" onClick={() => deleteAccount(a)}>Remove</button>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Role split: disabled accounts with no company. No company's list above can show them, so without
              this the account the split disables (#16) could never be switched back on from the screen. The
              Administrator only (App passes an empty list to everyone else, and the status route refuses them).
              Enable is the only control: Edit would default the member form to the selected company. */}
          {roleKey === "admin" && (disabledAccounts || []).length > 0 && (
            <div className="org-accounts" data-disabled-companyless>
              <div className="org-accounts-head"><h3>Disabled, with no company</h3><span className="org-headcount">{disabledAccounts.length}</span></div>
              <p className="team-muted" style={{ margin: "0 0 8px", fontSize: 12 }}>These accounts belong to no company, so no company's list shows them. Enable switches one back on; nothing else about it changes.</p>
              <div className="org-accounts-list">
                {disabledAccounts.map((a) => (
                  <div className="org-account-row" key={a.id}>
                    <span className="team-chip-av" style={{ ...av(a.name) }}>{initials(a.name)}</span>
                    <div className="org-account-meta"><strong>{a.name}</strong><span>{a.email} · {a.role}</span></div>
                    <span className="acct-status acct-disabled">Disabled</span>
                    <button type="button" className="link-btn" onClick={() => setAccountStatus(a, "active")}>Enable</button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* R-3: the retrieved sign-up link. Credential-equivalent — whoever holds the token can set
              that account's password — so it lives only in this component's state and is discarded when
              the dialog closes. Retrieving again is one click and is audited each time. */}
          {inviteLink && (
            <div className="crm-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setInviteLink(null); }}>
              <div className="crm-modal" style={{ width: 480 }}>
                <div className="crm-modal-title">Sign-up link — {inviteLink.name}</div>
                {inviteLink.busy && <p className="team-muted">Issuing…</p>}
                {inviteLink.error && <p style={{ color: "var(--danger)", fontSize: 13 }}>{inviteLink.error}</p>}
                {inviteLink.link && (
                  <>
                    <p style={{ fontSize: 13, color: "var(--text-2)" }}>Send this to {inviteLink.email}. They set their own password — nobody else sees it. The link expires in 72 hours.</p>
                    <div className="invite-link-box">
                      <input readOnly value={inviteLink.link} onFocus={(e) => e.target.select()} />
                      <button type="button" className="secondary-action" onClick={() => { try { navigator.clipboard.writeText(inviteLink.link); setInviteLink((p) => (p ? { ...p, copied: true } : p)); } catch (e) { /* ignore */ } }}>
                        <Copy size={14} /> {inviteLink.copied ? "Copied" : "Copy"}
                      </button>
                    </div>
                  </>
                )}
                <div className="crm-modal-actions"><button type="button" className="primary-action" onClick={() => setInviteLink(null)}>Done</button></div>
              </div>
            </div>
          )}

          {/* One-time reset-link handoff. The token is never rendered separately or logged. */}
          {pwReset && (
            <div className="crm-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setPwReset(null); }}>
              <div className="crm-modal" style={{ width: 460 }}>
                <div className="crm-modal-title">Reset password — {pwReset.name}</div>
                {pwReset.busy ? (
                  <p style={{ fontSize: 13, color: "var(--text-2)", margin: 0 }}>Generating a reset link…</p>
                ) : pwReset.error ? (
                  <p style={{ fontSize: 13, color: "var(--danger)", margin: 0 }}>{pwReset.error}</p>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                    <p style={{ fontSize: 13, color: "var(--text-2)", margin: 0 }}>
                      Send this to {pwReset.name} ({pwReset.email}). <strong>It expires in 15 minutes and works once</strong> — closing this dialog discards it.
                    </p>
                    <div className="invite-link-box">
                      <input className="crm-form-input" readOnly value={pwReset.link} onFocus={(e) => e.target.select()} />
                      <button type="button" className="secondary-action" onClick={() => { navigator.clipboard?.writeText(pwReset.link); setPwReset((p) => (p ? { ...p, copied: true } : p)); }}>
                        <Copy size={14} /> {pwReset.copied ? "Copied" : "Copy"}
                      </button>
                    </div>
                    <p className="team-muted" style={{ fontSize: 11, margin: 0 }}>
                      Their old password stops working after they complete the reset; active sessions are ended then.
                    </p>
                  </div>
                )}
                <div className="crm-modal-actions">
                  <button type="button" className="primary-action" onClick={() => setPwReset(null)}>{pwReset.link ? "Done" : "Close"}</button>
                </div>
              </div>
            </div>
          )}

          {memberModal && (
            <div className="crm-modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setMemberModal(null); }}>
              <div className="crm-modal" style={{ width: 540, maxHeight: "86vh", overflowY: "auto" }}>
                <div className="crm-modal-title">{memberModal.mode === "edit" ? "Edit member" : "Add a team member"}</div>
                {memberModal.result ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                    <p style={{ fontSize: 13, color: "var(--text-2)", margin: 0 }}>{memberModal.result.emailed ? `An invitation email was sent to ${memberModal.email}. They'll click the link to set a password, then sign in.` : "SMTP isn't configured yet, so share this sign-up link with them directly:"}</p>
                    {/* UID 1202: the box only renders once there is a link to put in it. It used to render
                        unconditionally against an undefined value, so an empty field and a Copy button
                        that copied nothing were indistinguishable from a link that had failed to issue. */}
                    {!memberModal.result.emailed && memberModal.result.inviteLink && (
                      <div className="invite-link-box">
                        <input readOnly value={memberModal.result.inviteLink} onFocus={(e) => e.target.select()} />
                        <button type="button" className="secondary-action" onClick={() => { try { navigator.clipboard.writeText(memberModal.result.inviteLink); } catch (e) { /* ignore */ } }}><Copy size={14} /> Copy</button>
                      </div>
                    )}
                    {!memberModal.result.emailed && !memberModal.result.inviteLink && (
                      <p style={{ fontSize: 12, color: "var(--danger)", margin: 0 }}>
                        {memberModal.result.linkError || "The sign-up link could not be issued. Re-invite this person to generate a new one."}
                      </p>
                    )}
                    {!memberModal.result.emailed && memberModal.result.emailReason && <p className="team-muted" style={{ fontSize: 11, margin: 0 }}>(Email not sent: {memberModal.result.emailReason} — configure SMTP in Settings to send automatically.)</p>}
                    <div className="crm-modal-actions"><button type="button" className="primary-action" onClick={() => setMemberModal(null)}>Done</button></div>
                  </div>
                ) : (
                  <>
                    <div className="crm-form-row"><label className="crm-form-label">Full name</label><input className="crm-form-input" value={memberModal.name} onChange={(e) => setMemberModal((x) => ({ ...x, name: e.target.value }))} placeholder="e.g. Omar Khaled" /></div>
                    <div className="crm-form-row"><label className="crm-form-label">Email</label><input className="crm-form-input" type="email" disabled={memberModal.mode === "edit"} value={memberModal.email} onChange={(e) => setMemberModal((x) => ({ ...x, email: e.target.value }))} placeholder="name@faroukkozman.net" /></div>
                    <div className="crm-form-row"><label className="crm-form-label">Display position</label>
                      <input className="crm-form-input" value={memberModal.position || ""} onChange={(e) => setMemberModal((x) => ({ ...x, position: e.target.value, role: e.target.value }))} placeholder="e.g. Sr. Tax Associate" />
                    </div>
                    <div className="crm-form-row"><label className="crm-form-label">Role template</label>
                      <select className="crm-form-input" value={memberModal.roleTemplateKey || "staff_basic"} disabled={roleKey !== "admin"}
                        onChange={(e) => { const template = ROLE_TEMPLATES.find((row) => row.key === e.target.value); setMemberModal((x) => ({ ...x, roleTemplateKey: e.target.value, roleKey: TEMPLATE_LEGACY_ROLE[e.target.value] || x.roleKey, securityRank: template?.securityRank })); }}>
                        {ROLE_TEMPLATES.filter((row) => row.key !== "client" || memberModal.roleKey === "client").map((row) => <option key={row.key} value={row.key}>{row.label}</option>)}
                      </select>
                      <p className="team-muted" data-security-rank-immutable="true" style={{ fontSize: 11, margin: "6px 0 0" }}>Security rank L{ROLE_TEMPLATES.find((row) => row.key === memberModal.roleTemplateKey)?.securityRank ?? 99} is immutable and cannot be edited as a capability.</p>
                    </div>
                    <div className="crm-form-row"><label className="crm-form-label">Company membership</label>
                      <select className="crm-form-input" value={memberModal.companyId || ""} disabled={roleKey !== "admin"}
                        onChange={(e) => setMemberModal((x) => ({ ...x, companyId: Number(e.target.value) || "" }))}>
                        <option value="">Select one company…</option>
                        {(companies || []).map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
                      </select>
                    </div>
                    {/* T1.3: client-company picker — the login's clientId. Shown only for a client role;
                        required (submit is disabled without it) and verified server-side. Sourced from
                        the manageMembers-gated /client-companies endpoint, loaded on demand above. */}
                    {memberModal.roleKey === "client" && (
                      <div className="crm-form-row">
                        <label className="crm-form-label">Client company</label>
                        <p className="team-muted" style={{ fontSize: 11, margin: "0 0 8px" }}>The Odoo company whose data this client login may see. Required — the portal shows nothing without it.</p>
                        {/* R-8d R-1 (UID 1402): the server marks colliding rows unselectable with a reason,
                            and this picker ignored all of it — two identically named companies rendered as
                            ordinary options, so an operator picked one, got a 400, and had no way to see
                            which entries conflicted or why. The bind was always refused, so this was never
                            a security defect; it made a correct gate look arbitrary, which is how correct
                            gates get worked around. Colliding rows stay VISIBLE and become unselectable —
                            hiding them is the silent-omission class, where a company you can see in Odoo is
                            simply missing here. */}
                        <select className="crm-form-input" value={memberModal.clientId || ""} disabled={clientCos.busy}
                          onChange={(e) => { const v = Number(e.target.value) || null; setMemberModal((x) => ({ ...x, clientId: v })); }}>
                          <option value="">{clientCos.busy ? "Loading companies…" : "Select a client company…"}</option>
                          {clientCos.list.map((c) => (
                            <option key={c.id} value={c.id} disabled={c.selectable === false}
                              title={c.selectable === false ? (c.conflictReason || "") : undefined}>
                              {c.name} (#{c.id}){c.selectable === false ? ` — conflicts with #${(c.conflictsWith || []).join(", #")}` : ""}
                            </option>
                          ))}
                        </select>
                        {clientCos.list.some((c) => c.selectable === false) && (
                          <p className="team-muted" data-testid="company-conflict-note" style={{ fontSize: 11, marginTop: 6 }}>
                            {clientCos.list.filter((c) => c.selectable === false).length} entries are unselectable: more than one Odoo
                            record matches the same name, so the id would not identify one client. Merge or rename the duplicate in
                            Odoo, then bind the account.
                          </p>
                        )}
                        {/* R-8d R-2 (UID 1408): the list is a page. Say so, rather than letting a company be
                            absent for no visible reason. */}
                        {clientCos.truncated && (
                          <p className="team-muted" data-testid="company-truncation-note" style={{ fontSize: 11, marginTop: 6 }}>
                            Showing {clientCos.shown} of {clientCos.total} companies — {clientCos.total - clientCos.shown} are not
                            listed. If the one you need is missing, it may be beyond this page rather than absent from Odoo.
                          </p>
                        )}
                        {clientCos.error && <p className="team-muted" style={{ fontSize: 11, marginTop: 6 }}>{clientCos.error} <button type="button" className="link-btn" onClick={() => loadClientCompanies()}>Retry</button></p>}
                      </div>
                    )}
                    {/* T1.5: which sections of their portal this contact may see. Absent/null means BOTH,
                        so the grid renders an unset contact as fully ticked — identical to today. Unticking
                        everything stores [] (granted nothing), which is why emptyValue is [] and NOT null:
                        null would mean "unset" and silently restore the full default. */}
                    {memberModal.roleKey === "client" && (
                      <div className="crm-form-row">
                        <label className="crm-form-label">Portal sections</label>
                        <p className="team-muted" style={{ fontSize: 11, margin: "0 0 8px" }}>What this contact sees in their portal. Both are on unless you change them. Uploading documents is only ever possible in <strong>Documents &amp; requests</strong>.</p>
                        <ToggleGrid
                          options={PORTAL_CATEGORY_TOGGLES}
                          selected={memberModal.portalCategories ?? PORTAL_CATEGORY_KEYS}
                          emptyValue={[]}
                          // An unset (null) grant renders all-ticked, so the updater must start from that
                          // same default — otherwise the first untick would compute from [] and store the
                          // OTHER category rather than removing one.
                          onChange={(compute) => setMemberModal((x) => ({ ...x, portalCategories: compute(x.portalCategories ?? PORTAL_CATEGORY_KEYS) }))}
                        />
                        {Array.isArray(memberModal.portalCategories) && memberModal.portalCategories.length === 0 && (
                          <p className="team-muted" style={{ fontSize: 11, marginTop: 6 }}>This contact will see an empty portal — they can sign in but nothing will be shown.</p>
                        )}
                      </div>
                    )}
                    {/* Per-USER capability grant. The per-ROLE half lives in Settings → Positions; this is
                        the individual grant, for when one person needs it without their whole position
                        getting it. Shown only to a granter who outranks this member — and the grant never
                        widens their REACH, which the server bounds by the grantee's own rank at use time. */}
                    {memberModal.mode === "edit" && canGrantTo(memberModal.origRoleKey) && (
                      <div className="crm-form-row">
                        <label className="crm-form-label">Extra capabilities</label>
                        <label className="set-pref">
                          <input
                            type="checkbox"
                            checked={(memberModal.capabilities || []).includes("resetPassword")}
                            onChange={(e) => setMemberModal((x) => {
                              const cur = Array.isArray(x.capabilities) ? x.capabilities : [];
                              return { ...x, capabilities: e.target.checked ? [...new Set([...cur, "resetPassword"])] : cur.filter((c) => c !== "resetPassword") };
                            })}
                          /> Can reset passwords (for members below their own level only)
                        </label>
                      </div>
                    )}
                    {roleKey === "admin" && memberModal.roleKey !== "client" && (
                      <div className="crm-form-row" data-testid="account-capability-overrides">
                        <label className="crm-form-label">Account capability overrides</label>
                        <p className="team-muted" style={{ fontSize: 11, margin: "0 0 8px" }}>Inherit the role template, or explicitly allow/deny one capability for this account. Deny wins.</p>
                        <div className="capability-grid">
                          {CAPABILITIES.map((capability) => {
                            const allow = memberModal.capabilityOverrides?.allow || []; const deny = memberModal.capabilityOverrides?.deny || [];
                            const value = deny.includes(capability.key) ? "deny" : allow.includes(capability.key) ? "allow" : "inherit";
                            return <label key={capability.key} className="capability-row"><span>{capability.description}</span>
                              <select value={value} onChange={(event) => setMemberModal((current) => {
                                const before = current.capabilityOverrides || { allow: [], deny: [] }; const next = event.target.value;
                                return { ...current, capabilityOverrides: {
                                  allow: next === "allow" ? [...new Set([...before.allow.filter((key) => key !== capability.key), capability.key])] : before.allow.filter((key) => key !== capability.key),
                                  deny: next === "deny" ? [...new Set([...before.deny.filter((key) => key !== capability.key), capability.key])] : before.deny.filter((key) => key !== capability.key),
                                } };
                              })}><option value="inherit">Inherit</option><option value="allow">Allow</option><option value="deny">Deny</option></select>
                            </label>;
                          })}
                        </div>
                      </div>
                    )}
                    {canManage && (
                      <div className="crm-form-row">
                        <label className="crm-form-label">Page access {Array.isArray(memberModal.allowedPages) ? "(custom)" : "(role default)"}</label>
                        <p className="team-muted" style={{ fontSize: 11, margin: "0 0 8px" }}>Leave all unchecked to use the role's default access. Tick pages to grant a custom set — Dashboard &amp; Org &amp; Teams are always available.</p>
                        {/* emptyValue null: unticking everything means "use the role's default pages". */}
                        <ToggleGrid
                          options={PAGE_TOGGLE_OPTIONS}
                          selected={memberModal.allowedPages}
                          emptyValue={null}
                          onChange={(compute) => setMemberModal((x) => ({ ...x, allowedPages: compute(x.allowedPages) }))}
                        />
                      </div>
                    )}
                    {memberModal.error && <p className="auth-error">{memberModal.error}</p>}
                    <div className="crm-modal-actions">
                      <button type="button" className="secondary-action" onClick={() => setMemberModal(null)}>Cancel</button>
                      <button type="button" className="primary-action" disabled={memberModal.busy || (memberModal.roleKey !== "admin" && !(Number(memberModal.companyId) > 0)) || (memberModal.roleKey === "client" && !(Number(memberModal.clientId) > 0))} onClick={submitMemberInvite}>{memberModal.busy ? "Saving…" : memberModal.mode === "edit" ? "Save changes" : "Send invite"}</button>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </div>

        <aside className="org-detail">
          {selEmp ? (
            <>
              <div className="org-detail-head">
                <span className="org-detail-av" style={{ ...av(selEmp.name) }}>{initials(selEmp.name)}</span>
                <div className="org-detail-id"><strong>{selEmp.name}</strong><span>{selEmp.jobTitle || "—"}</span></div>
              </div>
              {/* R-2: the selected person's DASHBOARD ACCOUNT state, joined on the server-resolved
                  res.users id (never work_email or name — see src/lib/orgAccountState.js).
                  `unknown` is styled apart from the other three deliberately: it is not a fact about
                  this person but about the last fetch, it is transient and self-healing, and the
                  operator should reload rather than act on it. */}
              {(() => {
                const acct = { state: selEmp.account.status === "active" ? ORG_ACCOUNT_STATE.ACTIVE : ORG_ACCOUNT_STATE.INVITED,
                  account: selEmp.account, canInvite: selEmp.account.status === "invited", reason: null };
                const label = {
                  [ORG_ACCOUNT_STATE.ACTIVE]: "Active — has signed in",
                  [ORG_ACCOUNT_STATE.INVITED]: "Invited — has not set a password yet",
                  [ORG_ACCOUNT_STATE.NONE]: "No dashboard account",
                  [ORG_ACCOUNT_STATE.AMBIGUOUS]: "Cannot be determined",
                  [ORG_ACCOUNT_STATE.UNKNOWN]: "Link state unavailable",
                }[acct.state];
                return (
                  <div className="org-detail-section">
                    <span className="mypos-label">Dashboard account</span>
                    <div className="mypos-val">
                      <span className={`acct-state acct-state-${acct.state}`}>{label}</span>
                    </div>
                    {acct.reason && <p className="team-muted" style={{ fontSize: 11, margin: "4px 0 0" }}>{acct.reason}</p>}
                    {acct.account && <p className="team-muted" style={{ fontSize: 11, margin: "4px 0 0", wordBreak: "break-all" }}>{acct.account.email} · {acct.account.role}</p>}
                    {/* R-3a. `canInvite` is false for active (out of scope until SMTP) and for both
                        non-facts, ambiguous and unknown — so the control is absent exactly where acting
                        would be a guess. The identity offered is the linked res.users LOGIN, never
                        work_email: measured on this data they diverge (Abdallah's work_email still
                        carries the old spelling), and using work_email would recreate the A-1 binding
                        failure the new account is supposed to avoid. */}
                    {canManage && acct.canInvite && (() => {
                      const login = String(((users || []).find((u) => u.id === selEmp.userId) || {}).login || "");
                      if (acct.state === ORG_ACCOUNT_STATE.INVITED && acct.account) {
                        return (
                          <button type="button" className="link-btn" style={{ marginTop: 8 }} onClick={() => fetchInviteLink(acct.account)}>
                            Get invite link
                          </button>
                        );
                      }
                      if (!login) {
                        return <p className="team-muted" style={{ fontSize: 11, margin: "8px 0 0" }}>No Odoo login on file for this person, so there is no address to invite.</p>;
                      }
                      return (
                        <button type="button" className="link-btn" style={{ marginTop: 8 }} onClick={() => setMemberModal({
                          mode: "add", fromOrg: true, name: selEmp.name || "", email: login,
                          role: "Employee", roleKey: "employee", allowedPages: null, capabilities: [],
                          clientId: null, portalCategories: null, busy: false, error: "",
                        })}>
                          Create account &amp; invite
                        </button>
                      );
                    })()}
                  </div>
                );
              })()}
              <div className="org-detail-section"><span className="mypos-label">Company</span><div className="mypos-val">{selEmp.company || "—"}</div></div>
              <div className="org-detail-section"><span className="mypos-label">Department</span><div className="mypos-val">{selEmp.department || "—"}</div></div>
              {selEmp.email && <div className="org-detail-section"><span className="mypos-label">Email</span><div className="mypos-val" style={{ wordBreak: "break-all", fontSize: "12.5px" }}>{selEmp.email}</div></div>}
              <div className="org-detail-section"><span className="mypos-label">Reports to</span><div className="mypos-val">{orgMgr ? <EmpChip e={orgMgr} /> : <span className="team-muted">— top of the company —</span>}</div></div>
              <div className="org-detail-section"><span className="mypos-label">{orgReports.length ? `Direct reports · ${orgReports.length}` : "Direct reports"}</span><div className="mypos-val">{orgReports.length ? orgReports.map((e) => <EmpChip key={e.id} e={e} />) : <span className="team-muted">—</span>}</div></div>
              {canManage && selEmp.userId && companies.length > 1 && (() => {
                const su = (users || []).find((u) => u.id === selEmp.userId);
                const cur = (su && su.companyIds) || [];
                return (
                  <div className="org-detail-section">
                    <span className="mypos-label">Company access</span>
                    <div className="company-access-toggles">
                      {(companies || []).map((co) => {
                        const on = cur.includes(co.id);
                        return (
                          <label key={co.id} className={`company-access-row${on ? " on" : ""}`}>
                            <input type="checkbox" checked={on} disabled={companyAccessBusy} onChange={(e) => {
                              const next = e.target.checked ? [...new Set([...cur, co.id])] : cur.filter((x) => x !== co.id);
                              if (next.length) setUserCompanyAccess(selEmp.userId, next);
                            }} />{co.name}
                          </label>
                        );
                      })}
                    </div>
                    <p className="team-muted" style={{ fontSize: 11, marginTop: 6 }}>Which companies this person can view in the dashboard. {companyAccessBusy && "Saving…"}</p>
                  </div>
                );
              })()}
            </>
          ) : (
            <div className="org-detail-empty"><p className="team-muted">Select a person to see their title, department and reporting line.</p></div>
          )}
        </aside>
      </div>
    </section>
  );
});

export default OrgView;
