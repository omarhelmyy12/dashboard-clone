# Kozman & Co. — Theme & Liquid-Glass System

A full **light/dark** theme built on the **Kozman & Co. brand palette** (sampled from the logo) with a **liquid-glass** visual language. The **token layer** is sound and fully themed. The **component layer is not** — this is measured, not assumed: light mode was, in effect, never implemented below the tokens. The whole stylesheet has only **three** `[data-theme="light"]` rules, so ~118 component surfaces that hardcode a dark fill, a near-white foreground, or the cool `--blue` token never adapt when the page flips to light. It is being migrated cause-by-cause (see the light-mode audit; `--blue` was Commit 1). Components *should* resolve every color from a semantic token — many do not yet, and the contrast tables below were historically blind to hardcoded **fills** (the class of bug that produced a 1.06:1 element).

## Architecture (two layers)

1. **Brand ramp** — theme-independent gold/ink, defined once on `:root`. Never consumed directly by components.
2. **Semantic tokens** — redefined per theme under `:root, :root[data-theme="dark"]` and `:root[data-theme="light"]`. **Components consume these only.**

Legacy `--cx-*` names are kept as aliases that point at semantic tokens, so older class rules follow the theme automatically.

### Brand ramp (never themed)
| Token | Hex | Role |
|---|---|---|
| `--brand-gold-200` | `#F1CF9D` | Highlight / sheen |
| `--brand-gold-300` | `#E8D0A4` | Accent on dark, gradient stop |
| `--brand-gold-500` | `#D3AD68` | Primary accent (dark) |
| `--brand-gold-600` | `#B8914D` | Accent on light (base) |
| `--brand-gold-700` | `#9A7838` | Darkened gold |
| `--brand-ink-900` | `#231F20` | Logo stroke — text on gold |
| `--brand-ink-700` | `#413B37` | Warm neutral |

### Semantic tokens (excerpt)
| Token | Dark | Light |
|---|---|---|
| `--bg` | `#161311` (warm near-black) | `#F5F1EA` (warm off-white) |
| `--surface` | `#221D17` | `#FBF8F2` |
| `--panel` | `#1E1913` | `#FDFBF7` |
| `--text` | `#F4EEE3` | `#231F20` |
| `--text-muted` | `#B7AC99` | `#6B6155` |
| `--text-dim` | `#968B78` | `#78705F` |
| `--accent` | `#D3AD68` | `#96742F` (icons/borders/active — not fills behind text) |
| `--accent-fill` | `#D3AD68` | `#D3AD68` (gold FILLS behind text — ink ≈ 7.7:1) |
| `--accent-strong` | `#E8D0A4` | `#7A5E22` (readable gold text) |
| `--accent-on` | `#231F20` | `#231F20` (text on gold fills) |
| `--accent-rgb` | `211,173,104` (= `--accent`) | `184,145,77` (**≠** `--accent` **by design** — brand-gold-600, tints/fills only) |
| `--divider` / `--border` | warm gold-tinted rgba | warm ink rgba |
| `--glass-card` | `rgba(40,34,27,.58)` | `rgba(255,253,249,.64)` |
| `--glass-chrome` | `rgba(30,25,20,.78)` | `rgba(250,246,239,.82)` |
| `--glass-highlight` | `rgba(255,255,255,.55)` | `rgba(255,255,255,.95)` |
| `--scrim` | `rgba(12,9,7,.62)` | `rgba(40,34,28,.34)` |

Neutrals are **warm** (derived from `#231F20`), never blue-gray, to stay tied to the logo. `--accent-rgb` / `--neutral-rgb` hold the raw triples for `rgba(var(--accent-rgb), α)` glows.

### Light gold is a two-tier system: dark **marks** vs light **fills** — one design, not separate tokens to reconcile
In **light** mode the accent golds split by role. The values are deliberately different — **do not "sync" any of them together**. There are two tiers:

**Marks** — dark gold, because it sits *on* the cream `--surface` and must clear contrast there:
- `--accent` = **`#96742F`** (150,116,47) — the *darkened* **solid**: icons, borders, active states, gold text-marks (~4.1:1, the ≥3 non-text bar).
- `--accent-strong` = **`#7A5E22`** — darker still, for small readable gold **text** (~5.7:1).

**Fills** — light gold, because content sits *on top of* the gold. Same tier in two opacities:
- `--accent-fill` = **`#D3AD68`** (brand-gold-500) — the **opaque** gold surface that carries `--accent-on` ink (≈ 7.7:1, both themes): primary CTAs, badges, `.rcal-count`, workspace toggle (see the contrast table).
- `--accent-rgb` = **`184,145,77`** (`#B8914D`, brand-gold-600) — the **translucent** form: every `rgba(var(--accent-rgb), α)` tint, wash, glow, and soft border. A step deeper than `--accent-fill` so it still reads as gold once diluted into the surface at low α; it matches `--accent-tint` (`rgba(184,145,77,.16)`) and `--glass-gold`.

So `--accent-fill` (`#D3AD68`) and light `--accent-rgb` (`#B8914D`) are **the same idea, not two footnotes**: both are the *fill* side of the gold — light gold behind content — just opaque vs translucent, and both are intentionally lighter than the `--accent` / `--accent-strong` *mark* side. The tiers were authored together in the first theme commit (`8ea322d`) and the fill/mark values have never been equal.

**Dark mode collapses the split** — the surface is dark, so gold reads as both mark and fill at one value: `--accent`, `--accent-fill`, and `--accent-rgb` are all `#D3AD68` (`211,173,104`). This note is therefore light-only.

> **Not the same case as the semantic `--*-rgb` sync (`faaa2d7`).** There, `--success`/`--danger`/`--warning` and their `-rgb` triples *started equal*, then a later commit darkened only the solids for text-AA and stranded the triples at their pre-darkening (lighter) values — an accidental split, correctly fixed by re-syncing each triple to its solid ("tint hue must match the solid"). `--accent` is the opposite: its lighter tint triple is the *intended* fill hue, not a stale leftover. Leave `--accent-rgb` at `184,145,77`.

## Theming mechanism
- **Default = OS preference.** A pre-paint script in `index.html` reads `localStorage['kz-theme']`, falling back to `prefers-color-scheme`, and stamps `data-theme` on `<html>` **before first paint** — no flash.
- **Toggle** lives in the top bar: a real `<button>` with `aria-pressed` + a destination `aria-label` ("Switch to light mode"), 44×44, sun/moon crossfade (opacity+transform only, no layout shift). It flips `data-theme` and **persists** to `localStorage`.
- **Reduced motion** respected (`prefers-reduced-motion` disables the toggle crossfade and the ambient drift).

## Liquid glass — how it's built
A glass surface is four layers:
1. **Tinted fill** — `background: var(--glass-card)` (opaque enough that text hierarchy survives).
2. **Refraction** — `backdrop-filter: blur(18px) saturate(155%)` (+ `-webkit-` prefix). KPI cards use a lighter `blur(10px)` since many render at once.
3. **Specular edge** — a `::after` overlay, 135° gradient `highlight → transparent → faint gold`, `mix-blend-mode: overlay`, plus `inset 0 1px 0 var(--glass-highlight)` on the box-shadow.
4. **Lift** — a soft wide `var(--shadow)`.

Glass sits over an **ambient field**: `body::before` = 3 large gold/ink blobs on a slow 30s drift; `body::after` = a faint dot grid so the blur has texture. Both are `position: fixed` behind `#root`; the drift is disabled under reduced-motion.

Applied to: top bar, KPI cards, panels, launch cards, portal/settings cards, modals, dropdowns, the app-switcher popover, and the theme toggle. Fallback: `@supports not (backdrop-filter…)` raises the fill to opaque `--surface`.

### Add a new glass surface
Add your class to the glass selector group in `styles.css` (search `Liquid glass — primary surfaces`):
```css
.panel, .launch-card, /* …, */ .my-new-card { /* gets fill + blur + border + lift */ }
.panel::after, /* …, */ .my-new-card::after { /* gets the specular edge */ }
.my-new-card > * { position: relative; z-index: 1; } /* keep content above the specular */
```
Then style content with semantic tokens (`--text`, `--text-muted`, `--accent`, …). **Never** hardcode hex.

## Measured contrast (WCAG AA, computed in-browser on the RENDERED element — not the token)
AA is **4.5:1 for all normal-size text** regardless of hierarchy; non-text UI (icons/borders) needs ≥3.
Every row below was read off a real rendered element (or a resolved token pair), because measuring a
token in isolation once produced a number the button never actually rendered — see *Why this was rebuilt*.

| Pair | Dark | Light | Bar |
|---|---|---|---|
| `--text` / `--surface` | **14.5** | **15.4** | ≥4.5 ✓ |
| `--text-muted` / `--surface` | **7.5** | **5.7** | ≥4.5 ✓ |
| `--text-dim` / `--surface` (secondary text) | **5.0** | **4.6** | ≥4.5 ✓ |
| `--accent` / `--surface` (icons/borders/active — non-text) | **7.9** | **4.1** | ≥3 ✓ |
| `--accent-strong` / `--surface` (small gold text) | **11.1** | **5.7** | ≥4.5 ✓ |
| **ink on gold FILLS — measured on the rendered button, not the token** ↓ | | | |
| `--accent-on` on `--accent-fill` (primary CTAs, chat bubble, composer send, `.stack .audit`, badges, workspace toggle) | **7.7** | **7.7** | ≥4.5 ✓ |
| **status colours as text on `--surface`** ↓ | | | |
| `--success` / `--surface` | **8.2** | **6.7** | ≥4.5 ✓ |
| `--danger` / `--surface` | **6.7** | **6.2** | ≥4.5 ✓ |
| `--warning` / `--surface` | **9.7** | **6.1** | ≥4.5 ✓ |
| **status PILLS — text on its OWN `.13`/`.16` tint, composited (Commit 2 rebuild)** ↓ | | | |
| success pill (`.status.done`, `.won`, `.connected`…) | **6.0** | **5.7** | ≥4.5 ✓ |
| danger pill (`.status.rejected`, `.lost-reason-tag`, `.ins-status`…) | **5.0** | **5.2** | ≥4.5 ✓ |
| warning pill (`.pending`/`.warn`, `.svc-assign-banner`…) | **6.8** | **5.2** | ≥4.5 ✓ |

### Why this table was rebuilt
The gold CTAs (primary buttons, the user chat bubble, the composer send button, `.stack .audit`) do **not**
consume `--accent`. A late rule paints them from the theme-independent brand-gold ramp, and their *text* was
`--cx-white` (= `--text`). That alias is the trap: in **light**, `--text` is ink, so ink-on-gold measured ~5.6:1
and passed; in **dark**, `--text` is near-white, so **near-white on light gold measured 1.3:1 — unreadable, and
only in the theme shipped by default.** Measuring the *token* `--accent` (ink on `#96742F` = 3.75:1) described a
surface the button never renders — a wrong number in both directions.

The fix repaints those elements from a **flat `--accent-fill` (`#D3AD68`) with ink (`--accent-on`)**: one contrast
number, **7.72:1**, identical in both themes, with no variance across the button's surface (the old three-stop
gradient meant the ratio changed end-to-end — you were always measuring the worst stop and hoping). This also
aligns the CTAs with `.rcal-count` and the workspace toggle, which already used the flat fill.

**Status pills / badges / banners (Commit 2).** The pill family was authored dark-only — near-black green/amber/red
fills with pale text, no light override. It is now one semantic system: `background: rgba(var(--success-rgb),
var(--pill-a)); color: var(--success)` (+ `border-color: rgba(var(--success-rgb), .32)`), same shape for danger/
warning. Both the tint hue (`--*-rgb`) and the text token flip per theme, so **light = muted tint + dark text**,
**dark = tint + pale text**, from one rule. Subtlety worth keeping: a tint of the **same hue** as the text eats
contrast, so the *light* text tokens were darkened past their bare-`--surface` requirement (`#2A6340` / `#A5372A`
/ `#7C570D`) to clear 4.5 **on their own pill tint** (measured 5.2–5.7), not just on plain `--surface` (6.1–6.7).
`.pending`/`.warn` were also **semantically** corrected — they rendered `var(--blue)` (blue in *both* themes) but
mean *warning*, so they now use `--warning`. These tokens are text-only or a 14%-into-`--surface` card tint behind
ink, so darkening never reduced a fill's contrast. `--text-dim` (light) was likewise darkened to `#78705F` (→ 4.6).

Gold as **small body text** must use `--accent-strong` (light). `--accent` is for active states, borders, icons,
and large/bold gold; gold **fills** behind text use `--accent-fill` + `--accent-on`. Body copy is always
`--text` / `--text-muted`.

## What was swept
The app began as a dark blue/teal theme; a bulk pass remapped **~200 raw cool-palette values** (blue-grays, slate borders, the old teal accent, cool card/panel backgrounds) to warm semantic tokens. Info-blue was preserved as a themed `--blue`; teal became gold. The sidebar brand mark is now a fixed **ink-and-gold plate** (`KozmanLogo.css`, brand-ramp tokens) instead of the old navy tile.

## Known follow-ups
- **Status pills** (small success/danger/warning badges — e.g. "approved", evidence-complete chips) keep their saturated dark-tint fills with light-tint text. They read as colored tags in both themes, but a few look dark on the light page. Making them fully theme-adaptive means coupling each pill's background **and** text to `color-mix(... var(--success/danger/warning) ...)` per pill (a blind sweep breaks pairs like light-green text on the green toast), so it's deliberately left as a scoped follow-up. The CRM "won" **card** was already converted to a `color-mix` tint as the template for this.
- A few intentionally multicolor accents remain (app-switcher tile blues/violets/pinks) — these are decorative category colors, not neutrals.
