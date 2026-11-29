import { avatarColor, avatarInk } from "./palette";

export function fmtAuditTime(iso) {
  try { return new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }); } catch { return ""; }
}

// Chatter helpers — avatar colour/initials and relative time.
// Chatter keys the avatar on the author's NAME (it has nothing else), which is exactly why name is
// the one avatar key across the whole app — see avatarColor in src/lib/palette.js. Routed through
// that helper so chatter and the boards can never drift apart again.
export function chatAvatar(s) { return avatarColor(s); }
export function chatAvatarInk(s) { return avatarInk(s); }
export function chatInitials(n = "") { return n.split(" ").slice(0, 2).map((w) => w[0] || "").join("").toUpperCase() || "—"; }
export function relTime(iso) {
  if (!iso) return "";
  const s = String(iso).replace(" ", "T");
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s + "Z");
  const secs = (Date.now() - d.getTime()) / 1000;
  if (isNaN(secs)) return "";
  if (secs < 60) return "just now";
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`;
  if (secs < 86400) return `${Math.floor(secs / 3600)}h ago`;
  if (secs < 604800) return `${Math.floor(secs / 86400)}d ago`;
  return d.toLocaleDateString();
}

export function daysUntilDate(value) {
  if (!value) return 0;
  const today = new Date();
  const target = new Date(`${value}T00:00:00`);
  return Math.ceil((target - today) / 86400000);
}

export const usdCurrency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0
});
