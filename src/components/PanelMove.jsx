import { ChevronLeft, ChevronRight } from "lucide-react";

// T2: move-controls shown on each large dashboard panel in Edit Dashboard mode.
export default function PanelMove({ id, editing, order, onMove }) {
  if (!editing) return null;
  const i = order.indexOf(id);
  return (
    <div className="dash-card-tools panel-tools">
      <button type="button" onClick={() => onMove(id, -1)} disabled={i <= 0} aria-label="Move earlier"><ChevronLeft size={14} /></button>
      <button type="button" onClick={() => onMove(id, 1)} disabled={i < 0 || i >= order.length - 1} aria-label="Move later"><ChevronRight size={14} /></button>
    </div>
  );
}
