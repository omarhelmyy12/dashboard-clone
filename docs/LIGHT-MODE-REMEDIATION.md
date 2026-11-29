# Light-mode remediation — shippability verdict

**Auditor verdict — independent reproduction, no builder summary trusted.**

> ## VERDICT: SHIPPABLE WITH CAVEATS
> Light mode adapts correctly below the tokens and the surfaces that matter meet WCAG AA in
> **both** themes on the served tree. The remaining issues are theme-independent, cosmetic, dead
> code, or verification-coverage gaps — none blocks shipping light mode. Each is named precisely
> below.

| Field | Value |
|---|---|
| Tree audited | `refactor/split-app-jsx` @ `8e9e757` ("Phase 3 architecture decision") |
| Worktree | `.claude/worktrees/refactor-rebase/` |
| Verdict branch | `audit/light-mode-verdict` (off the live tip `8e9e757`) |
| Method | Re-ran every grep; extracted token tables from `styles.css`; computed WCAG contrast, alpha-compositing, CVD (Machado 2009) and ΔE (CIEDE2000) from scratch; **measured the real rendered elements in the browser on the served tree**, both themes, via `getComputedStyle` on the live stylesheet. |
| Read-only | Source untouched; the only write is this document. |

---

## Check 1 — Themeable raw hex across `src/` = **0** (in shippable code)

Command re-run by the auditor:

```
$ grep -rnoE '#[0-9a-fA-F]{3,8}\b' src --include=*.jsx --include=*.js   # JS/JSX
$ grep -noE  '#[0-9a-fA-F]{3,8}\b' src/styles.css                        # CSS
$ grep -noE  '#[0-9a-fA-F]{3,8}\b' src/components/KozmanLogo.css          # component CSS
```

Full accounting of every hex literal found:

| Location | Count | Classification |
|---|---:|---|
| `src/styles.css`, lines 2522–2668 | 70 | **Token definitions** — the brand ramp + per-theme semantic tokens + `--cat` ramp. This is the source-of-truth layer; hex belongs here. |
| `src/styles.css`, 8 × `#fff` avatars + 1 × `#fff` toggle knob | 9 | **Decorative white** (check 3). |
| `src/styles.css:813` `#ffffff` (`.insight-title span`) | 1 | **Dead CSS** — `.insight-title` is referenced nowhere in `src/*.jsx`; never rendered. |
| `src/components/KozmanLogo.css` | 0 | Uses brand-ramp tokens. |
| `src/App.jsx:2408–2432` (`#7c2d92`, `#fff`, `#d946ef`, `#111`) | 6 | **Dev-only** — inside the `DEV_PERSONA` persona-switcher overlay, gated by `import.meta.env.DEV`; stripped from every production build; intentionally theme-neutral debug chrome. |

**Result:** raw hex that *should be a token but isn't*, in shippable code = **0**. Every hex literal is either a token definition, a decorative white (check 3), dead CSS, or dev-only chrome absent from production. Not a bare "zero" — the precise accounting is above.

There are also **no non-adapting dark *rgba* fills carrying text** (the class of bug the theme doc's intro warns about). A sweep for literal-rgba backgrounds:

```
$ grep -noE '(background|background-color)\s*:\s*rgba\([0-9][^;]*' src/styles.css | grep -v 'var('
```

returns 6 hits — **5 full-screen modal/panel scrims** (`.modal-overlay`, `.panel-overlay`,
`.task-expanded-overlay`, `.ins-emp-overlay`, one more; all `position:fixed; inset:0`, carry no
text) and **1** 15%-black darken overlay on a gold chip's inner span. None is a text-bearing
component fill. The token-driven architecture (one `:root[data-theme="light"]` block redefining
all tokens; components consume tokens) is intact — the "only three light rules" framing in the
theme doc's intro describes the *pre-remediation* problem, not the current, token-consuming state.

---

## Check 2 — Palette CVD-validated and balanced — **partially substantiated (caveat)**

`src/lib/palette.js` resolves everything through CSS vars (`--cat-1..8`, `--cat-N-rgb`); the values
live in `styles.css`. Reproduced independently with **Machado-2009** dichromacy simulation (severity
1.0, applied in linear RGB) and **CIEDE2000**:

| Metric (CIEDE2000) | Dark ramp | Light ramp |
|---|---|---|
| Worst **adjacent** pair, normal vision | 14.1 | 20.7 |
| Worst adjacent, protanopia / deuteranopia / tritanopia | 11.1 / 7.3 / 5.6 | 15.2 / 18.4 / 9.6 |
| Worst **all-pairs**, protanopia | **1.79** (slot 1 blue ↔ 5 violet) | 5.36 (4 ↔ 7) |
| Lightness balance — L\* spread across the 8 | 7.3 (balanced) | **39.5** (cat-3 yellow L\*72 ↔ cat-5 violet L\*32) |
| Marks vs surface (chart marks, ≥3 non-text) | 4.24 min ✓ | 2.04 min ✗ for the lightest slots |

Findings:
- **Adjacent, sequential use is fine** — the ramp is assigned in fixed order and always ships with
  a label (never colour-alone; no green slot, so a series can't be mistaken for `--success`).
  Adjacent separations hold up under all three CVD simulations.
- **Not robustly CVD-safe for arbitrary pairs.** Under protanopia in **dark** mode, `--cat-1`
  (blue) and `--cat-5` (violet) collapse to ΔE **1.79** — below the just-noticeable threshold, i.e.
  effectively indistinguishable. Any chart placing those two non-adjacent series together and
  distinguishing them by colour alone would lose information for a protanope.
- **The light ramp is not lightness-balanced** (L\* spans 32→72); the lightest slots (yellow,
  orange, pink) fall below 3:1 against the cream surface as chart *marks*.
- The builder's headline numbers (`ΔE 21.5` dark / `36.6` light in the code comments) are
  **normal-vision CIE76 adjacent separations** (my CIE76 reproduction: 25.4 / 41.1 adjacent), which
  do **not** by themselves demonstrate CVD-safety — that requires the dichromacy simulation above.

**This is theme-independent** (the dark ramp is the worse of the two) and mitigated by labelled,
sequential use — so it does **not** block light mode. But "CVD-validated and balanced" overstates
what independent simulation confirms; treat it as *adequate for its labelled/sequential use, with
the two named limits.*

---

## Check 3 — Decorative exceptions each have a legitimate theme-neutral reason — **yes (with caveats)**

| Exception | Theme-neutral reason | Auditor note |
|---|---|---|
| **Avatar `#fff`** (`avBg = catColor`, 8 sites) | Background is *always* a full-saturation `--cat` colour (never the page surface), so white never sits on a themed surface — it doesn't need to flip. **Valid.** | White-on-`--cat` is below 4.5:1 for most slots in *both* themes (2.17–8.56 light, 3.07–3.94 dark). Mitigated: the person/company **name is shown adjacent** in nearly every usage (initials are redundant), and `.acc-av.none` falls back to a neutral tint + `--text-dim` text. Pre-existing, both-themes — see caveat 2. |
| **Scrims** | A scrim is a dimming veil, dark by definition; `--scrim` is even themed per-theme (dark `rgba(12,9,7,.62)` / light `rgba(40,34,28,.34)`). **Valid.** | 5 modal/panel overlays hardcode their own dark navy scrim (`rgba(5,10,20,.6)` etc.) instead of using `--scrim`. Harmless — dark scrims dim correctly on a light page and carry no text — but inconsistent with the token that exists (caveat 3). |
| **Shadows** | A drop shadow is darker than any backdrop; works on light or dark. The primary `--shadow` token is themed (dark black / light warm-brown). **Valid.** | 26 raw `rgba(0,0,0,α)` box-shadows bypass the token; theme-neutral by nature, no legibility impact. |

---

## Check 4 — AA on the surfaces that mattered, both themes, **measured on the served tree** — **PASS**

Measured with `getComputedStyle` on the live `styles.css` cascade (real class structures; tint
backgrounds alpha-composited over the resolved `--surface`). The served token values were confirmed
byte-identical to `styles.css`. Bar: 4.5:1 for text.

| Surface | Dark | Light | |
|---|---:|---:|---|
| **Primary button** `.primary-action` (`--accent-on` on `--accent-fill`) | 7.72 | 7.72 | ✓ — also confirmed on the **real** rendered `.primary-action.auth-submit` sign-in button, in situ |
| **Status pill** success / `.won` | 5.98 | 5.53 | ✓ |
| **Status pill** danger (`.rejected`) | 5.04 | 5.11 | ✓ |
| **Status pill** warning (`.pending`→`--warning`) | 6.75 | 5.10 | ✓ |
| **Closing tracker** — KPI tiles (green/amber/red) | 6.65–9.70 | 6.14–6.70 | ✓ |
| **Closing tracker** — cell buttons closed/ready/in\_progress/not\_started/overdue/scheduled | 4.98–7.10 | 4.63–5.53 | ✓ |
| **Closing tracker** — legend chips | 4.98–8.22 | 4.63–6.70 | ✓ |
| **Closing tracker** — `pending`/`scheduled` `·` placeholder glyph (`--text-dim`) | 3.47 | 3.85 | low-information placeholder dot, ~3.5:1, **equal across themes** (not a light regression) |
| Text tokens on surface (text / muted / dim) | 14.5 / 7.5 / 5.0 | 15.4 / 5.7 / 4.6 | ✓ — reproduces the theme doc's table |

> **Process note:** my first pass on the closing-tracker cells returned a false **1.09:1 FAIL** — a
> test-markup error (I put the state class on the `<td>`, but the colour lives on the child
> `.cmx-cell-btn`, and I used `in`/`not` instead of the real `in_progress`/`not_started`). Corrected
> to the real structure `<td class="cmx-cell {status}"><button class="cmx-cell-btn">`, every cell
> passes as shown. Recording the miss because the charter says reproduce, don't assume — and I
> nearly shipped a false BLOCK from a bad harness.

**One discovered AA fail, not user-facing:** `.insight-title span` (white on `--text-dim`) measures
**3.35:1 in dark** (4.90 in light). It is **dead CSS** — `.insight-title` is referenced in no
`src/*.jsx` — so it never renders. Cleanup opportunity, not a live defect.

### What I could and couldn't verify

- **Could** (served tree, real CSS cascade, both themes): token integrity; the theme-flip mechanism;
  the primary button (incl. the genuinely-rendered sign-in CTA in situ); all status pills; the entire
  closing tracker (KPI tiles, cell buttons for every status, legend chips); avatars; text tokens.
- **Couldn't** (requires backend auth + the persona switcher, and the switcher itself requires being
  signed in — no credentials are available, and entering them is out of bounds): the **live
  authenticated dashboard in its real DOM context** — the closing tracker as rendered for a CFO/COO
  with real data, and the other role-gated surfaces (Insights, CFO/COO/HR dashboards). I measured
  their real CSS classes by injecting the exact class structures into the served stylesheet, which
  faithfully resolves colour contrast, but not the in-context nesting (a more-specific ancestor
  selector or unusual nested background could differ). This is a **verification-coverage gap, not a
  known defect.**

---

## Caveats (precise), in priority order

1. **Palette CVD robustness is partial.** Dark protanopia renders `--cat-1` (blue) and `--cat-5`
   (violet) near-indistinguishable (CIEDE2000 ΔE 1.79); the light `--cat` ramp is not
   lightness-balanced (L\* 32–72), and its lightest slots fall below 3:1 as chart marks on cream.
   Theme-independent; mitigated by fixed-order, always-labelled use. **Fix if charts ever rely on
   `--cat` colour alone:** re-tune slots 1/5 for protan separation and compress the light ramp's
   lightness range.
2. **Avatar initials are low-contrast** — white on `--cat` is <4.5:1 for most slots in both themes
   (min 2.17:1 on light `--cat-3` yellow). Legitimate as a theme-neutral decorative exception and
   mitigated by the adjacent name label, but the initials themselves don't meet text AA. **Fix:**
   darken the avatar `--cat` fills, or switch initials to `--accent-on`-style ink on the lighter
   slots.
3. **Modal/panel scrims bypass `--scrim`** — 5 overlays hardcode a dark navy scrim instead of the
   themed token. Harmless, inconsistent. **Fix:** route them through `var(--scrim)`.
4. **Dead CSS carries a latent fail** — `.insight-title span` (white on `--text-dim`) fails AA in
   dark (3.35) but never renders. **Fix:** delete the rule, or repoint the colour if the class is
   revived.
5. **Verification-coverage gap** — the live authenticated dashboard (role-gated surfaces in real DOM
   context) was measured via the served stylesheet's classes, not the running authed page, because
   auth requires credentials unavailable to the audit. **Close the gap:** re-run the AA spot-checks
   signed in, using the DEV persona switcher to render the CFO/COO/HR and closings surfaces in
   context.

**Minor note:** the inline comment at `styles.css:2548` (`--text-dim … ~3.3:1`) is stale — the
token measures 4.98:1 (dark) / 4.63:1 (light) on `--surface`.

---

## Bottom line

**SHIPPABLE WITH CAVEATS.** The light-mode-specific question — does light mode adapt below the
tokens, and do the surfaces that matter meet AA in light as well as dark — is **yes**, proven by
independent reproduction on the served tree: raw themeable hex is eliminated from shippable code, no
non-adapting dark fill carries text, and primary buttons, status pills, and the closing tracker all
clear 4.5:1 in both themes. The five caveats above are real and worth tracking, but each is either
theme-independent (palette CVD, avatar initials), cosmetic (scrim token consistency), dead code, or
a verification-coverage gap — none is a light-mode blocker.

*Issued by the Auditor · independent reproduction · tree `refactor/split-app-jsx` @ `8e9e757` ·
verdict branch `audit/light-mode-verdict`.*
