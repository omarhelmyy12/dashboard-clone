// The single source of chart / avatar / tag colours.
//
// Everything visual that needs a colour by IDENTITY (a series, a person, a category) draws from
// here, and every value is a CSS custom property (defined per theme in styles.css), so it adapts
// to light/dark automatically. A raw hex written where a palette colour belongs will NOT theme and
// duplicates a set that already exists here — so it is the wrong path by construction. Import from here.
//
// Three RESERVED colour roles, never mixed:
//   • brand accent — var(--accent): single-series charts, emphasis (e.g. the Area default).
//   • categorical  — CATEGORICAL: identity (services, people, stages, activity types).
//   • status       — STATUS: state (done / late / pending). Always ships with an icon + label,
//                    never colour-alone. The categorical ramp has NO green slot, so a series can
//                    never be mistaken for a --success "done" indicator.
//
// The ramp is validated CVD-safe (dataviz skill's checker) on both the cream and near-black surfaces
// — but that validation is of ADJACENT pairs (worst adjacent ΔE 21.5 dark / 36.6 light), which is the
// right bar for an ordered series. Avatars hash to an arbitrary slot, so any TWO slots can sit side by
// side, and one non-adjacent pair does collide:
//
//   ACCEPTED CVD COLLISION — dark cat-1 (#3987e5 blue) vs cat-5 (#9085e9 violet).
//   Measured: normal ΔE 20.7, but protanopia ΔE 2.2 and deuteranopia ΔE 10.1 (light theme is fine:
//   19.5 / 16.5). Accepted, not fixed, because: (a) every avatar renders initials, so colour is never
//   the sole signal; (b) a hue search over 245–330° found NO violet that separates — protanopes lose
//   red, so violet collapses onto blue, and every viable candidate landed at 320–326° (hot pink),
//   duplicating cat-7's magenta and cutting non-CVD separation; (c) cat-N is global (charts, tags,
//   the latent statusColor "review" slot), so re-hueing it to fix avatars is a systemic change.
//   IF colour ever becomes the SOLE signal (an unlabelled legend or dot), this must be revisited —
//   re-hue cat-5 toward 323° (e.g. #f25fb9: protanopia ΔE 20.6, ink 5.52:1, review-pill 4.65:1)
//   and re-validate the whole ramp, not just this pair.

// 8-slot categorical ramp — theme-aware via CSS vars. Assigned in fixed order, never cycled/generated.
export const CATEGORICAL = [
  "var(--cat-1)", "var(--cat-2)", "var(--cat-3)", "var(--cat-4)",
  "var(--cat-5)", "var(--cat-6)", "var(--cat-7)", "var(--cat-8)",
];
const N = CATEGORICAL.length;

// deterministic slot from a string seed (avatars, tags keyed by a name/id — same seed, same colour).
const seedSlot = (seed) => {
  const s = String(seed ?? "");
  let h = 0;
  for (let i = 0; i < s.length; i++) h += s.charCodeAt(i);
  return Math.abs(h) % N;
};
export const catColor = (seed) => CATEGORICAL[seedSlot(seed)];
export const catByIndex = (i) => CATEGORICAL[(((i | 0) % N) + N) % N]; // ordered series (stages, chart order)

// Tint fill from the same slot — built from the *-rgb var, so alpha never mangles the hex.
// (This is the fix for the `${hex}22` trap: rgba(var(--cat-N-rgb), a) is always valid.)
export const catTint = (seed, a = 0.14) => `rgba(var(--cat-${seedSlot(seed) + 1}-rgb), ${a})`;
export const catTintByIndex = (i, a = 0.14) => `rgba(var(--cat-${((((i | 0) % N) + N) % N) + 1}-rgb), ${a})`;

// ── AVATARS ────────────────────────────────────────────────────────────────────────────────────
// Readable ink for text sitting ON a slot fill. Per-slot + per-theme because NO single ink clears
// 3:1 everywhere: light cat-5 (#4a3aa7) is too dark for dark ink (1.91:1) while light cat-2/3/7 are
// too light for white (2.82 / 2.17 / 2.69:1). The rule lives in the --cat-N-ink tokens (styles.css).
export const catInk = (seed) => `var(--cat-${seedSlot(seed) + 1}-ink)`;

// THE avatar identity key is the person's (or client's) DISPLAY NAME — never an id, an index, or
// initials. Name is the only key available on EVERY surface: task chatter has just the author's
// name, so keying anything on an id guarantees that person is a different colour in chatter than
// on the boards. Same name in, same colour out, everywhere. Pass the full name; never pre-hash it.
export const avatarColor = (name) => catColor(name);
export const avatarInk = (name) => catInk(name);
// One call for both halves, so a consumer can't set the fill and forget the ink (that omission is
// exactly what put white initials on light fills). Spread it: style={{ ...avatarStyle(u.name) }}.
export const avatarStyle = (name) => ({ background: avatarColor(name), color: avatarInk(name) });

// STATUS — state, not identity. Reserved; always pair with an icon + label, never colour-alone.
export const STATUS = {
  success: "var(--success)",
  warning: "var(--warning)",
  danger: "var(--danger)",
  info: "var(--blue)",        // informational-blue token (text-tuned, legible on cream); never a status green/red
  neutral: "var(--text-muted)",
};
export const statusTint = (key, a = 0.14) => ({
  success: `rgba(var(--success-rgb), ${a})`,
  warning: `rgba(var(--warning-rgb), ${a})`,
  danger: `rgba(var(--danger-rgb), ${a})`,
  info: `rgba(var(--blue-rgb), ${a})`,
  neutral: `rgba(var(--neutral-rgb), ${a})`,
}[key] || "transparent");

// Priority scale — semantic where it carries meaning, neutral otherwise.
export const priorityColor = (name) =>
  ({ Critical: STATUS.danger, High: STATUS.warning, Normal: STATUS.info, Low: STATUS.neutral }[name] || STATUS.neutral);

// Task stage → colour. Health states use STATUS; "review" is a workflow stage (identity), so it
// takes a categorical slot kept distinct from in-progress. In-progress is neutral-active (info/blue),
// NEVER warning — a task being worked is the healthy state, not a caution. This is the source of that
// rule: any consumer of statusColor gets blue for in-progress without having to know it.
export const statusColor = (stage) => {
  const s = String(stage || "").toLowerCase();
  if (s.includes("block")) return STATUS.danger;
  if (s.includes("done") || s.includes("complete") || s.includes("closed")) return STATUS.success;
  if (s.includes("progress") || s.includes("doing")) return STATUS.info;
  if (s.includes("review")) return CATEGORICAL[4];
  return STATUS.neutral;
};
