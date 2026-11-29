import { useState } from "react";
import { ChevronDown, Search, Check } from "lucide-react";

// Themed dropdown for assigning a user — replaces the native <select> so the open list matches the dark theme.
// options: [{ value, label, initials?, avatar?, ink? }]. avatar/ink come as a pair from
// avatarColor()/avatarInk() — pass both, or light fills get unreadable initials.
// Auto-shows a search box past 8 options (scales to ~100 users).
export default function AssignSelect({ value, options, placeholder = "— Assign —", onChange, disabled, align = "left", multiple = false }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const sel = multiple ? (Array.isArray(value) ? value.map(String) : []) : [];
  const isOn = (v) => (multiple ? sel.includes(String(v)) : String(v) === String(value));
  const toggle = (v) => { const s = String(v); onChange(sel.includes(s) ? sel.filter((x) => x !== s) : [...sel, s]); };
  const current = options.find((o) => String(o.value) === String(value));
  const isEmpty = multiple ? sel.length === 0 : !current;
  const btnLabel = multiple
    ? (sel.length === 0 ? placeholder : sel.length === 1 ? (options.find((o) => String(o.value) === sel[0])?.label || "1 selected") : `${sel.length} selected`)
    : (current ? current.label : placeholder);
  const ql = q.trim().toLowerCase();
  const filtered = ql ? options.filter((o) => o.label.toLowerCase().includes(ql)) : options;
  const close = () => { setOpen(false); setQ(""); };
  return (
    <div className={`asel${disabled ? " is-disabled" : ""}`}>
      <button
        type="button"
        className={`asel-btn${isEmpty ? " is-empty" : ""}`}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => !disabled && setOpen((o) => !o)}
      >
        <span className="asel-btn-label">{btnLabel}</span>
        <ChevronDown size={14} className="asel-chev" />
      </button>
      {open && !disabled && (
        <>
          <div className="asel-overlay" onClick={close} />
          <div className={`asel-pop asel-${align}`} role="listbox" onKeyDown={(e) => { if (e.key === "Escape") close(); }}>
            {options.length > 8 && (
              <div className="asel-searchwrap">
                <Search size={13} />
                <input className="asel-search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people…" />
              </div>
            )}
            <div className="asel-list">
              <button type="button" className={`asel-opt${isEmpty ? " sel" : ""}`} role="option" aria-selected={isEmpty} onClick={() => { onChange(multiple ? [] : ""); if (!multiple) close(); }}>
                <span className="asel-opt-label asel-muted">{multiple ? "Clear all" : placeholder}</span>
                {isEmpty && <Check size={14} className="asel-check" />}
              </button>
              {filtered.map((o) => (
                <button type="button" key={o.value} className={`asel-opt${isOn(o.value) ? " sel" : ""}`} role="option" aria-selected={isOn(o.value)} onClick={() => { if (multiple) { toggle(o.value); } else { onChange(String(o.value)); close(); } }}>
                  {o.avatar && <span className="asel-av" style={{ background: o.avatar, color: o.ink }}>{o.initials}</span>}
                  <span className="asel-opt-label">{o.label}</span>
                  {isOn(o.value) && <Check size={14} className="asel-check" />}
                </button>
              ))}
              {filtered.length === 0 && <div className="asel-empty">No matches</div>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
