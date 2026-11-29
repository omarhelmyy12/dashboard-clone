import React from "react";
import { Search, UserPlus, RefreshCw, User, Building2, Mail, Pencil } from "lucide-react";
import { useActions } from "../../context/ActionsContext.js";
import { canPerform } from "../../lib/permissions.js";
import { CRM_LABELS } from "../../../shared/crm-vocabulary.mjs";

// Phase 3 view #4 — the "contacts" (Client Contacts directory) view.
//
// This view owns NO state. Both the DIRECTORY DATA (clientContacts / contactsLoading /
// contactsError) and the UI STATE (contactSearch / selectedCompanyKey / addContact) are App-owned
// and arrive as props; loadClientContacts and submitAddContact stay App-side and are reached via the
// stable ActionsContext. deleteContact stays here — it touches no App-owned UI state.
//
// THIS VIEW HAS NOW BEEN FIXED TWICE FOR THE SAME MISTAKE, one level apart:
//   * v1 full-moved clientContacts in. It reset on unmount and re-loaded on every revisit — a
//     measured UX regression the Auditor BLOCKed. 0faf2ec lifted the DATA back to App.
//   * 0faf2ec's own comment then said "the view owns only its UI state", treating that as obviously
//     safe. It was not. The UI state is user-visible on a revisit too, and all three atoms were
//     confirmed regressions. Usage locality is not lifetime locality (§4 corrected).
// The first fix corrected the instance; it did not correct the reasoning. That is the whole lesson.
//
// What each atom did when it lived here (measured — docs/phase3-contacts-uistate-fix-evidence.md):
//   * contactSearch      — the typed query emptied; the directory silently un-filtered.
//   * selectedCompanyKey — reset to null, then fell through the `|| gFiltered[0]` fallback below, so
//     it did NOT show an empty state: it silently selected the alphabetically-FIRST company and
//     rendered its contacts as though you had chosen them. A WRONG record, not a missing one.
//   * addContact         — an open add/edit modal and everything typed into it were destroyed. This
//     one was originally CLEARED as "unreachable — the overlay covers the nav and closes on click".
//     That premise is void: the overlay blocks the MOUSE only. There is no focus trap / inert /
//     aria-modal anywhere in this app and the nav items are real <button>s preceding the modal in DOM
//     order, so Tab -> Enter navigates with the modal wide open. Never argue unreachability from
//     z-index again (§4, void check #4).
//
// addContact is NOT in App's global Escape chain (verified against 9568395) — only the overlay click
// and Cancel close it — so, unlike activityModal, there is no Escape branch to restore.
//
// NAMED CHANGES (not pure move — see the evidence package):
//  - deleteContact x-actor-name: currentUser.name -> currentUserName prop.
//  - canManageContacts: currentUser.roleKey -> roleKey prop.
const ContactsView = React.memo(function ContactsView({
  currentCompany, currentUser, currentUserName, clientContacts, contactsLoading, contactsError,
  contactSearch, setContactSearch, selectedCompanyKey, setSelectedCompanyKey, addContact, setAddContact,
}) {
  const { setLiveMessage, loadClientContacts, submitAddContact } = useActions();
  // Task 4: delete a client contact — confirm, then DELETE (server hard-deletes or archives if blocked).
  const deleteContact = async (c) => {
    if (!window.confirm(`Delete contact "${c.name}"? This removes them from Odoo (or archives them if they have linked records).`)) return;
    try {
      const r = await fetch(`/integrations/odoo/client-contacts/${c.id}`, { method: "DELETE", headers: { "x-actor-name": currentUserName }, credentials: "include" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setLiveMessage(d.error || "Could not delete contact."); window.setTimeout(() => setLiveMessage(""), 3000); return; }
      setLiveMessage(d.archived ? "Contact archived (it had linked records)." : "Contact deleted.");
      window.setTimeout(() => setLiveMessage(""), 2600);
      await loadClientContacts();
    } catch (e) { setLiveMessage("Network error deleting contact."); window.setTimeout(() => setLiveMessage(""), 2600); }
  };
  // UID 1606a — THE CAPABILITY, not a hardcoded role list. The list this replaces was a seventh authority
  // that disagreed with the server: it showed Edit to cfo/hr_head/operations while PUT /client-contacts/:id
  // demanded `assignEmployees`, which none of them holds — a button that 403s. `manageClientContacts` is
  // seeded to exactly the roles this list named, so nobody who could see these controls loses them.
  //
  // canPerform only ever reads user.roleKey, so the roleKey prop is the whole input it needs.
  const canManageContacts = canPerform(currentUser, "manageClientContacts");

  const q = contactSearch.trim().toLowerCase();
  // Respect the top-bar company switcher (same rule as the rest of the dashboard).
  const inCo = (c) => !currentCompany || c.companyOwnerId === currentCompany || c.companyOwnerId == null;
  const base = clientContacts.filter(inCo);
  // Group contacts under their company: real res.partner companies seed a group and
  // their people (children / same-company leads) nest under it; people with no company
  // fall into "Direct contacts".
  const keyOf = (s) => String(s || "").trim().toLowerCase();
  const groups = new Map();
  const direct = [];
  const ensure = (name) => { const k = keyOf(name); if (!groups.has(k)) groups.set(k, { key: k, name, company: null, companyId: null, companyOwnerId: null, contacts: [] }); return groups.get(k); };
  for (const c of base) {
    if (c.isCompany) { const g = ensure(c.name); g.company = c; g.companyId = c.partnerId; g.companyOwnerId = c.companyOwnerId; }
    else if (c.company) { const g = ensure(c.company); g.contacts.push(c); if (g.companyOwnerId == null) g.companyOwnerId = c.companyOwnerId; }
    else direct.push(c);
  }
  let groupList = [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
  if (direct.length) groupList.push({ key: "__direct__", name: "Direct contacts", company: null, companyId: null, contacts: direct, isDirect: true });
  const gFiltered = !q ? groupList : groupList.filter((g) => g.name.toLowerCase().includes(q) || g.contacts.some((c) => [c.name, c.email, c.phone, c.jobPosition].filter(Boolean).some((v) => String(v).toLowerCase().includes(q))));
  const selected = gFiltered.find((g) => g.key === selectedCompanyKey) || gFiltered[0] || null;
  const companyCount = groupList.filter((g) => !g.isDirect).length;
  const totalContacts = base.filter((c) => !c.isCompany).length;
  const openAdd = (g) => setAddContact({ name: "", email: "", phone: "", jobPosition: "", companyName: g && !g.isDirect ? g.name : "", companyId: g && !g.isDirect ? g.companyId : null, busy: false, error: "" });
  return (
    <section className="contacts-page">
      <div className="contacts-toolbar">
        <div className="search contacts-search">
          <Search size={16} />
          <input type="text" placeholder="Search company, contact, email…" value={contactSearch} onChange={(e) => { setContactSearch(e.target.value); setSelectedCompanyKey(null); }} />
        </div>
        <div className="contacts-filters">
          <span className="contacts-count">{companyCount} companies · {totalContacts} contacts</span>
          {canManageContacts && <button type="button" className="primary-action" onClick={() => openAdd(selected)}><UserPlus size={15} /> Add contact</button>}
          <button type="button" className="contacts-refresh" onClick={loadClientContacts} disabled={contactsLoading}><RefreshCw size={14} /> {contactsLoading ? "…" : "Refresh"}</button>
        </div>
      </div>
      {contactsLoading && !clientContacts.length ? (
        <div className="contacts-empty">Loading contacts from Odoo…</div>
      ) : contactsError && !clientContacts.length ? (
        <div className="contacts-empty">{contactsError}<div style={{ marginTop: 12 }}><button type="button" className="contacts-refresh" onClick={loadClientContacts}><RefreshCw size={14} /> Retry</button></div></div>
      ) : !groupList.length ? (
        <div className="contacts-empty">No client contacts yet. Click &ldquo;Add contact&rdquo;, or add a lead in {CRM_LABELS.navLabel} → {CRM_LABELS.tabPipeline}.</div>
      ) : (
        <div className="contacts-layout">
          <div className="contacts-list">
            {gFiltered.map((g) => (
              <button key={g.key} type="button" className={selected && selected.key === g.key ? "contact-row active" : "contact-row"} onClick={() => setSelectedCompanyKey(g.key)}>
                <span className="contact-avatar">{g.isDirect ? <User size={16} /> : <Building2 size={16} />}</span>
                <span className="contact-row-main">
                  <span className="contact-row-name">{g.name}</span>
                  <span className="contact-row-sub">{g.contacts.length} contact{g.contacts.length === 1 ? "" : "s"}</span>
                </span>
                {g.company ? <span className="contact-tag contact">Client</span> : (!g.isDirect ? <span className="contact-tag lead">Prospect</span> : null)}
              </button>
            ))}
            {!gFiltered.length && <div className="contacts-empty small">No matches.</div>}
          </div>
          {selected && (
            <div className="contact-detail">
              <div className="contact-detail-head">
                <span className="contact-avatar lg">{selected.isDirect ? <User size={22} /> : <Building2 size={22} />}</span>
                <div>
                  <h3>{selected.name}</h3>
                  <p>{selected.contacts.length} contact{selected.contacts.length === 1 ? "" : "s"}{selected.company && selected.company.companyOwner ? ` · ${selected.company.companyOwner}` : ""}</p>
                </div>
                {!selected.isDirect && canManageContacts && <button type="button" className="primary-action" onClick={() => openAdd(selected)}><UserPlus size={14} /> Add contact</button>}
              </div>
              {selected.company && (selected.company.email || selected.company.phone || selected.company.website || selected.company.address) && (
                <div className="contact-detail-grid">
                  {selected.company.email && <div><span>Email</span><a href={`mailto:${selected.company.email}`}>{selected.company.email}</a></div>}
                  {selected.company.phone && <div><span>Phone</span><strong>{selected.company.phone}</strong></div>}
                  {selected.company.address && <div><span>Address</span><strong>{selected.company.address}</strong></div>}
                  {selected.company.website && <div><span>Website</span><a href={selected.company.website} target="_blank" rel="noreferrer">{selected.company.website}</a></div>}
                </div>
              )}
              <div className="company-contacts">
                <div className="company-contacts-head">Contacts</div>
                {selected.contacts.length === 0 ? (
                  <div className="contacts-empty small">No contacts yet{selected.isDirect ? "" : ` for ${selected.name}`}.{!selected.isDirect && canManageContacts && <> <button type="button" className="link-btn" onClick={() => openAdd(selected)}>Add one</button></>}</div>
                ) : selected.contacts.map((c) => (
                  <div className="company-contact-row" key={c.id}>
                    <span className="contact-avatar sm"><User size={14} /></span>
                    <div className="company-contact-main">
                      <div className="company-contact-name">{c.name}{c.jobPosition ? <em> · {c.jobPosition}</em> : ""}{c.source === "lead" ? <span className="contact-tag lead">Lead</span> : null}</div>
                      <div className="company-contact-sub">{[c.email, c.phone].filter(Boolean).join("  ·  ") || "No contact details"}</div>
                    </div>
                    {c.email && <a className="company-contact-mail" href={`mailto:${c.email}`} title="Email"><Mail size={14} /></a>}
                    {c.source !== "lead" && canManageContacts && (
                      <span className="company-contact-actions">
                        <button type="button" className="link-btn" title="Edit contact" onClick={() => setAddContact({ mode: "edit", id: c.id, name: c.name || "", email: c.email || "", phone: c.phone || "", jobPosition: c.jobPosition || "", busy: false, error: "" })}><Pencil size={13} /> Edit</button>
                        <button type="button" className="link-btn danger" title="Delete contact" onClick={() => deleteContact(c)}>Delete</button>
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
      {addContact && (
        <div className="modal-overlay" onClick={() => !addContact.busy && setAddContact(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3>{addContact.mode === "edit" ? "Edit contact" : `Add contact${addContact.companyName ? ` — ${addContact.companyName}` : ""}`}</h3>
            <label className="modal-label">Full name<input className="crm-form-input" value={addContact.name} onChange={(e) => setAddContact((x) => ({ ...x, name: e.target.value }))} placeholder="e.g. Nour Adel" autoFocus /></label>
            {!addContact.companyId && addContact.mode !== "edit" && <label className="modal-label">Company<input className="crm-form-input" value={addContact.companyName} onChange={(e) => setAddContact((x) => ({ ...x, companyName: e.target.value }))} placeholder="Company name (optional)" /></label>}
            <label className="modal-label">Job position<input className="crm-form-input" value={addContact.jobPosition} onChange={(e) => setAddContact((x) => ({ ...x, jobPosition: e.target.value }))} placeholder="e.g. Finance Manager" /></label>
            <label className="modal-label">Email<input className="crm-form-input" type="email" value={addContact.email} onChange={(e) => setAddContact((x) => ({ ...x, email: e.target.value }))} placeholder="name@company.com" /></label>
            <label className="modal-label">Phone<input className="crm-form-input" value={addContact.phone} onChange={(e) => setAddContact((x) => ({ ...x, phone: e.target.value }))} placeholder="+20 …" /></label>
            {addContact.error && <p className="auth-error">{addContact.error}</p>}
            <div className="modal-actions">
              <button type="button" className="link-btn" onClick={() => setAddContact(null)} disabled={addContact.busy}>Cancel</button>
              <button type="button" className="primary-action" onClick={submitAddContact} disabled={addContact.busy}>{addContact.busy ? "Saving…" : addContact.mode === "edit" ? "Save changes" : "Add contact"}</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
});

export default ContactsView;
