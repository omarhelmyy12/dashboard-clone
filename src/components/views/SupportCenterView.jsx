import { useEffect, useMemo, useRef, useState } from "react";
import { Paperclip, Plus, Send, ShieldCheck } from "lucide-react";

const empty = { recipientAccountId: "", subject: "", message: "", priority: "medium", dueDate: "" };
const emptyList = () => ({ tickets: [], loading: false, error: "" });
const statuses = ["open", "in_progress", "waiting_for_requester", "resolved", "closed"];
const attachmentAccept = ".pdf,.txt,.csv,.png,.jpg,.jpeg,.docx,.xlsx";

export default function SupportCenterView() {
  const [tab, setTab] = useState("open");
  const [recipients, setRecipients] = useState([]);
  const [recipientState, setRecipientState] = useState({ loading: true, error: "" });
  const [lists, setLists] = useState({ received: emptyList(), sent: emptyList() });
  const [selected, setSelected] = useState(null);
  const [form, setForm] = useState(empty);
  const [file, setFile] = useState(null);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [filters, setFilters] = useState({ status: "all", priority: "all" });
  const pendingKey = useRef(null);
  const activeTab = useRef("open");
  const listRequest = useRef(0);
  const detailRequest = useRef(0);

  const loadRecipients = async () => {
    setRecipientState({ loading: true, error: "" });
    try {
      const response = await fetch("/integrations/odoo/support/recipients");
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load recipients.");
      setRecipients(data.recipients || []);
      setRecipientState({ loading: false, error: "" });
    } catch (loadError) {
      setRecipientState({ loading: false, error: loadError.message || "Could not load recipients." });
    }
  };

  const loadTickets = async (scope) => {
    const requestId = ++listRequest.current;
    setLists((current) => ({ ...current, [scope]: { ...current[scope], loading: true, error: "" } }));
    try {
      const query = scope === "sent" ? "?scope=created" : "";
      const response = await fetch(`/integrations/odoo/support/tickets${query}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `Could not load ${scope} tickets.`);
      if (requestId !== listRequest.current || activeTab.current !== scope) return;
      setLists((current) => ({ ...current, [scope]: { tickets: data.tickets || [], loading: false, error: "" } }));
    } catch (loadError) {
      if (requestId !== listRequest.current || activeTab.current !== scope) return;
      setLists((current) => ({ ...current, [scope]: { ...current[scope], loading: false, error: loadError.message || `Could not load ${scope} tickets.` } }));
    }
  };

  useEffect(() => { loadRecipients(); }, []);
  useEffect(() => { if (tab === "received" || tab === "sent") loadTickets(tab); }, [tab]);

  const chooseTab = (next) => {
    activeTab.current = next;
    listRequest.current += 1;
    detailRequest.current += 1;
    setSelected(null);
    setError("");
    setTab(next);
  };
  const tickets = tab === "received" || tab === "sent" ? lists[tab].tickets : [];
  const visible = useMemo(() => tickets.filter((ticket) => (filters.status === "all" || ticket.status === filters.status) && (filters.priority === "all" || ticket.priority === filters.priority)), [tickets, filters]);
  const readFile = (chosenFile) => new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve({ fileName: chosenFile.name, mimeType: chosenFile.type, data: String(reader.result).split(",")[1] || "" }); reader.onerror = reject; reader.readAsDataURL(chosenFile); });
  const refreshActiveList = () => { if (activeTab.current === "received" || activeTab.current === "sent") loadTickets(activeTab.current); };

  const create = async (event) => {
    event.preventDefault(); setBusy(true); setError(""); pendingKey.current ||= globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
    try {
      const attachment = file ? await readFile(file) : undefined;
      const response = await fetch("/integrations/odoo/support/tickets", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...form, attachment, idempotencyKey: pendingKey.current }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || "Could not create ticket.");
      pendingKey.current = null; setForm(empty); setFile(null);
      setLists((current) => ({ ...current, sent: { tickets: [data.ticket, ...current.sent.tickets.filter((ticket) => ticket.ticketId !== data.ticket.ticketId)], loading: false, error: "" } }));
      chooseTab("sent"); setSelected(data.ticket);
    } catch (createError) { setError(createError.message || "Could not create ticket."); } finally { setBusy(false); }
  };
  const updateStatus = async (status) => { const response = await fetch(`/integrations/odoo/support/tickets/${selected.ticketId}/status`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) }); const data = await response.json(); if (!response.ok) { setError(data.error || "That status change is not allowed."); return; } setSelected(data.ticket); refreshActiveList(); };
  const updateTicket = async (update) => { const response = await fetch(`/integrations/odoo/support/tickets/${selected.ticketId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(update) }); const data = await response.json(); if (!response.ok) { setError(data.error || "That ticket change is not allowed."); return; } setSelected(data.ticket); refreshActiveList(); };
  const loadDetail = async (ticketId) => { const requestId = ++detailRequest.current; const response = await fetch(`/integrations/odoo/support/tickets/${ticketId}`); const data = await response.json(); if (requestId === detailRequest.current && response.ok) setSelected(data.ticket); };
  const postReply = async (event) => { event.preventDefault(); if (!selected || !reply.trim()) return; const response = await fetch(`/integrations/odoo/support/tickets/${selected.ticketId}/messages`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body: reply }) }); const data = await response.json(); if (!response.ok) { setError(data.error || "Could not send reply."); return; } setReply(""); await loadDetail(selected.ticketId); refreshActiveList(); };
  const addAttachment = async (chosenFile) => { if (!selected || !chosenFile) return; const attachment = await readFile(chosenFile); const response = await fetch(`/integrations/odoo/support/tickets/${selected.ticketId}/attachments`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ attachment }) }); const data = await response.json(); if (!response.ok) { setError(data.error || "Could not upload attachment."); return; } await loadDetail(selected.ticketId); refreshActiveList(); };

  const listState = tab === "received" || tab === "sent" ? lists[tab] : null;
  return <section className="workspace-page">
    <div className="workspace-head"><div><p className="eyebrow">Employee support</p><h2>Support Center</h2><p className="auth-muted">Open a ticket for an authorized teammate and track the response.</p></div><ShieldCheck size={24} color="var(--accent)" /></div>
    <div className="support-tabs"><button className={tab === "open" ? "active" : ""} onClick={() => chooseTab("open")}><Plus size={15} />Open Ticket</button><button className={tab === "received" ? "active" : ""} onClick={() => chooseTab("received")}>Received Tickets ({lists.received.tickets.length})</button><button className={tab === "sent" ? "active" : ""} onClick={() => chooseTab("sent")}>Sent Tickets ({lists.sent.tickets.length})</button></div>
    {error && <p className="auth-error">{error}</p>}
    {tab === "open" ? <form className="panel support-form" onSubmit={create}>
      <h3>Open a support ticket</h3>{recipientState.loading && <div className="empty-state">Loading recipients…</div>}{recipientState.error && <p className="auth-error">{recipientState.error}</p>}
      <div className="form-row"><label>Recipient<select required disabled={recipientState.loading || Boolean(recipientState.error)} value={form.recipientAccountId} onChange={(event) => setForm({ ...form, recipientAccountId: event.target.value })}><option value="">Choose a teammate</option>{recipients.map((recipient) => <option key={recipient.id} value={recipient.id}>{recipient.name} · {recipient.role}</option>)}</select></label><label>Priority<select value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}><option>low</option><option>medium</option><option>high</option><option>urgent</option></select></label><label>Due date<input type="date" value={form.dueDate} onChange={(event) => setForm({ ...form, dueDate: event.target.value })} /></label></div>
      <label>Subject<input required maxLength={200} value={form.subject} onChange={(event) => setForm({ ...form, subject: event.target.value })} /></label><label>Message<textarea required maxLength={4000} value={form.message} onChange={(event) => setForm({ ...form, message: event.target.value })} /></label>
      <label className="file-picker"><Paperclip size={15} />Attach document<input type="file" accept={attachmentAccept} onChange={(event) => setFile(event.target.files?.[0] || null)} />{file && <span>{file.name}</span>}</label><small className="auth-muted">Supported: PDF, TXT, CSV, PNG, JPG, DOCX, and XLSX.</small>
      <button className="primary-action" disabled={busy}>{busy ? "Submitting…" : <><Send size={15} />Submit ticket</>}</button>
    </form> : <div className="support-layout">
      <div className="panel ticket-list"><div className="filter-row"><select value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value })}><option value="all">All statuses</option>{statuses.map((status) => <option key={status}>{status}</option>)}</select><select value={filters.priority} onChange={(event) => setFilters({ ...filters, priority: event.target.value })}><option value="all">All priorities</option><option>low</option><option>medium</option><option>high</option><option>urgent</option></select></div>
        {listState.loading && <div className="empty-state">Loading {tab} tickets…</div>}{listState.error && <p className="auth-error">{listState.error}</p>}{!listState.loading && !listState.error && !visible.length && <div className="empty-state">No {tab} tickets found.</div>}
        {!listState.loading && visible.map((ticket) => <button className={`ticket-row ${selected?.ticketId === ticket.ticketId ? "selected" : ""}`} key={ticket.ticketId} onClick={() => loadDetail(ticket.ticketId)}><strong>{ticket.ticketId}</strong><span>{ticket.subject}</span><small>{ticket.priority} · {ticket.status}</small></button>)}
      </div>
      <div className="panel ticket-detail">{selected ? <><div className="ticket-detail-head"><div><p className="eyebrow">{selected.ticketId}</p><h3>{selected.subject}</h3></div><select value={selected.status} onChange={(event) => updateStatus(event.target.value)}>{statuses.map((status) => <option key={status}>{status}</option>)}</select></div><p className="ticket-meta">From {selected.requester} · Assigned to {selected.recipient} · {selected.priority}{selected.dueDate ? ` · due ${selected.dueDate}` : ""}</p><div className="ticket-controls"><label>Assigned to<select value={selected.recipientAccountId} onChange={(event) => updateTicket({ recipientAccountId: Number(event.target.value) })}>{recipients.map((recipient) => <option key={recipient.id} value={recipient.id}>{recipient.name}</option>)}</select></label><label>Due date<input type="date" value={selected.dueDate || ""} onChange={(event) => updateTicket({ dueDate: event.target.value })} /></label></div><p className="ticket-message">{selected.message}</p>{selected.attachments?.map((attachment) => <a className="attachment-row" key={attachment.id} href={attachment.downloadUrl}><Paperclip size={14} />{attachment.fileName}</a>)}<label className="file-picker"><Paperclip size={14} />Add attachment<input type="file" accept={attachmentAccept} onChange={(event) => addAttachment(event.target.files?.[0])} /></label><small className="auth-muted">Supported: PDF, TXT, CSV, PNG, JPG, DOCX, and XLSX.</small><form className="ticket-reply" onSubmit={postReply}><textarea value={reply} onChange={(event) => setReply(event.target.value)} placeholder="Reply to this ticket…" /><button className="secondary-action" disabled={!reply.trim()}><Send size={14} />Reply</button></form><div className="ticket-history">{selected.messages?.map((message) => <div key={message.id}><small>{message.authorAccountId} · {new Date(message.createdAt).toLocaleString()}</small><p>{message.body}</p></div>)}</div></> : <div className="empty-state">Select a ticket to view its history and attachments.</div>}</div>
    </div>}
  </section>;
}
