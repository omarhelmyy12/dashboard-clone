// R-9 — assertions for R-2..R-6. (R-1 has its own behavioural harness: email-visibility-matrix.mjs.)
//
// These five are source-level facts — a CSS rule, a deleted function, two comments that stopped being
// true, and a contrast ratio. Four of them cannot be asserted behaviourally because a comment has no
// behaviour; R-6 CAN be, and is: the contrast is recomputed from the tokens rather than trusted from a
// comment, which is the whole point of that ticket.
//
// Run: node docs/r9-small-fixes-matrix.mjs     At base (eb50c3d) every row FAILS.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const CSS = read("src/styles.css");
const SRV = read("server/index.js");
const APP = read("src/App.jsx");

const results = [];
const check = (n, want, got, note = "") =>
  results.push({ n, want: String(want), got: String(got), ok: String(want) === String(got), note });

// ── R-2 (UID 1204) — nav icon squash ──────────────────────────────────────────────────────────────
// The assertion is on the RULE, not on a rendered width: jsdom does not do flex layout, so a DOM
// assertion here would be theatre. What can be wrong is whether a rule exists that covers all three
// icon paths in that button.
check("R-2 .nav-appswitch-btn svg has flex:none", true,
  /\.nav-appswitch-btn\s+svg\s*\{[^}]*flex:\s*none/.test(CSS), "one rule, covers all icon paths");
check("R-2 rule is on the BUTTON, not one icon", true,
  !/\.nav-appswitch-btn\s+svg:(first|last)-child/.test(CSS), "a per-icon rule would miss a 4th path");
// The three paths must still be present and bare — if someone adds a className the rule must still match.
check("R-2 all three icon paths still in the button", 3,
  (APP.match(/<(activeApp\.icon|LayoutGrid|ChevronDown) size=\{1[46]\}/g) || []).length,
  "activeApp.icon | LayoutGrid | ChevronDown");

// ── R-3 (UID 1360) — dead code deleted ────────────────────────────────────────────────────────────
check("R-3 isClosedOdooTaskStage is gone", 0,
  (SRV.match(/isClosedOdooTaskStage/g) || []).length, "definition was the only occurrence in the repo");

// ── R-4 (UID 1238) — reject-completion comment ────────────────────────────────────────────────────
const rejIdx = SRV.indexOf('app.post("/integrations/odoo/tasks/:id/reject-completion"');
const rejComment = SRV.slice(Math.max(0, rejIdx - 700), rejIdx);
// The SUMMARY line is what a reader takes away, and it is what was wrong. Asserting on the whole block
// would fail on the historical note that records the old claim — and that note is correct to keep, by
// the same discriminator R-5 uses: describing history may name a thing that is no longer true.
// Walk back over the contiguous `//` block above the handler and take its FIRST line. Taking the last
// one grabs the historical note instead, which mentions reopen by design — the assertion would then
// fail on a correct comment.
const commentBlock = [];
for (const line of rejComment.split("\n").reverse()) {
  if (!line.trim().startsWith("//")) { if (commentBlock.length) break; else continue; }
  commentBlock.unshift(line);
}
const summaryLine = commentBlock[0] || "";
check("R-4 summary line makes no reopen claim", false,
  /reopen/i.test(summaryLine), "the line a reader actually takes away");
check("R-4 comment says it writes no task state", true,
  /writes NO task state|no state has to be written/i.test(rejComment));
// The comment must match the code, so prove the handler really does not write task state. The body is
// bounded at the handler's own closing `});` — an earlier draft sliced all the way to the reopen route
// and swallowed the app.patch task-edit handler in between, which DOES write project.task. An
// over-wide window is a false positive that reads exactly like a real finding.
const rejEnd = SRV.indexOf("\n});", rejIdx);
const rejBody = SRV.slice(rejIdx, rejEnd);
check("R-4 handler writes no project.task state", false,
  /executeOdoo\("project\.task",\s*"write"/.test(rejBody), "bounded to this handler, not to the next route");
check("R-4 body window excludes the next handler", false,
  /app\.(patch|post|get)\(/.test(rejBody.slice(60)), "precondition: the window is the handler alone");
check("R-4 handler does post to chatter", true,
  /message_post/.test(rejBody), "what it does do instead");

// ── R-5 (UID 1243) — the route list names a deleted symbol ────────────────────────────────────────
// The discriminator: a comment describing CURRENT BEHAVIOUR must name a live symbol; one describing
// HISTORY is correct to name the dead one. :3542 is the second kind and is deliberately left alone.
check("R-5 actorCanWriteTask has no definition", 0,
  (SRV.match(/(function|const)\s+actorCanWriteTask/g) || []).length, "it is deleted");
const listBlock = SRV.slice(SRV.indexOf("const CLIENT_ALLOWED_ROUTES"), SRV.indexOf("const CLIENT_ALLOWED_ROUTES") + 1400);
check("R-5 route list no longer names it", false,
  /actorCanWriteTask/.test(listBlock), "header promises each entry names its real check");
check("R-5 route list names the live rejecter", true,
  /rejectUnlessActorMayWriteTask/.test(listBlock));
check("R-5 live rejecter actually exists", true,
  /async function rejectUnlessActorMayWriteTask/.test(SRV), "so the list points somewhere real");
const linkComment = SRV.slice(SRV.indexOf("//   unmatched"), SRV.indexOf("//   unmatched") + 260);
check("R-5 link-state comment names the live check", true,
  /actorTaskWriteDenial/.test(linkComment) && !/actorCanWriteTask/.test(linkComment),
  "describes current behaviour, so must name a live symbol");
check("R-5 the HISTORICAL mention is preserved", true,
  /The old boolean helper \(actorCanWriteTask\)/.test(SRV), "names it as deleted — correct, left alone");

// ── R-6 (UID 1134) — contrast, recomputed from the tokens ─────────────────────────────────────────
const hex = (h) => { h = h.replace("#", ""); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };
const lin = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const lum = (a) => 0.2126 * lin(a[0]) + 0.7152 * lin(a[1]) + 0.0722 * lin(a[2]);
const ratio = (a, b) => { const x = lum(a), y = lum(b); const [h1, l1] = x > y ? [x, y] : [y, x]; return (h1 + 0.05) / (l1 + 0.05); };
const over = (fg, al, bg) => fg.map((c, i) => Math.round(c * al + bg[i] * (1 - al)));

// Tokens read from the stylesheet, so the assertion tracks the file rather than a copy of it.
const tok = (name, from) => {
  const scope = CSS.slice(from);
  const m = scope.match(new RegExp("--" + name + ":\\s*(#[0-9A-Fa-f]{6}|[0-9]+,\\s*[0-9]+,\\s*[0-9]+)"));
  return m ? (m[1].startsWith("#") ? hex(m[1]) : m[1].split(",").map((n) => Number(n.trim()))) : null;
};
const DARK = CSS.indexOf("--bg: #161311"), LIGHT = CSS.indexOf("--bg: #F5F1EA");
const countColour = (CSS.match(/\.acc-stage-count\s*\{[^}]*color:\s*var\(--([a-z0-9-]+)\)/) || [])[1];
check("R-6 .acc-stage-count no longer uses --text-dim", true, countColour !== "text-dim", "now: --" + countColour);

for (const [label, at] of [["dark", DARK], ["light", LIGHT]]) {
  const fg = tok(countColour, at), neutral = tok("neutral-rgb", at);
  let worst = Infinity, worstOn = "";
  for (const s of ["surface", "surface-2", "panel", "bg"]) {
    const r = ratio(fg, over(neutral, 0.08, tok(s, at)));
    if (r < worst) { worst = r; worstOn = s; }
  }
  check(`R-6 ${label}: AA on the tint, worst surface`, true, worst >= 4.5,
    `${worst.toFixed(2)}:1 on --${worstOn} (was 4.07 dark / 4.48 light)`);
}
check("R-6 dark token comment drops the ~3.3 claim", false,
  /--text-dim:\s*#968B78;\s*\/\*\s*~3\.3:1\s*\*\//.test(CSS), "it understated a passing value");
check("R-6 dark token comment carries measured figures", true,
  /#968B78;[\s\S]{0,120}4\.62:1[\s\S]{0,200}5\.51:1/.test(CSS), "the real range");

const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) {
  if (r.ok) pass++;
  console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.n, 46)} want=${pad(r.want, 6)} got=${pad(r.got, 6)} ${r.note}`);
}
console.log(`\n${pass}/${results.length} passed  (node ${process.version})`);
process.exit(pass === results.length ? 0 : 1);
