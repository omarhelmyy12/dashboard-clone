// T1.4 Part 1 (#1140) — the portal data-collection list must include EVERY client requirement in the
// Data Collection stage: 📎 document, 💬 message, and 💬📎 EITHER. The old inline filter used
// name.startsWith("📎"), which silently dropped 💬 and 💬📎 — the latter the exact "either satisfies"
// case the portal UI promises. Pure-function test of the extracted predicate; no server, no Odoo.
//
// Non-vacuity is shown INLINE: each requirement type is checked against the OLD predicate (the parent's
// startsWith("📎"), reproduced here) and the NEW isRequirementTask — the two disagree exactly on the
// dropped cases.
//   Run: node docs/t1-portal-requirement-filter-matrix.mjs
import { isRequirementTask } from "../src/lib/messages.js";

const oldStartsWithDoc = (name) => String(name).startsWith("📎"); // the parent's inline PortalView filter

const results = [];
const check = (name, want, got) => results.push({ name, want: String(want), got: String(got), ok: String(want) === String(got) });

// ── THE BUG: either / message requirements were dropped by the old filter, now included ─────────────
check("either (💬📎): OLD filter dropped it", false, oldStartsWithDoc("💬📎 Bank statement 2026-07"));
check("either (💬📎): NEW filter includes it", true, isRequirementTask("💬📎 Bank statement 2026-07"));
check("message (💬): OLD filter dropped it", false, oldStartsWithDoc("💬 Confirm registered address"));
check("message (💬): NEW filter includes it", true, isRequirementTask("💬 Confirm registered address"));

// ── Non-regression: document still matches; the change is additive for the doc case ────────────────
check("document (📎): OLD matched", true, oldStartsWithDoc("📎 Passport scan"));
check("document (📎): NEW matches too", true, isRequirementTask("📎 Passport scan"));

// ── Must NOT over-match: an unbadged (internal) task is not a client requirement ────────────────────
check("unbadged internal task excluded", false, isRequirementTask("Prepare VAT working papers"));
check("empty name excluded", false, isRequirementTask(""));
check("null name excluded", false, isRequirementTask(null));

// ── Robustness: leading whitespace before the badge is tolerated ────────────────────────────────────
check("leading space + 📎 matches", true, isRequirementTask("  📎 Doc"));
check("leading space + 💬📎 matches", true, isRequirementTask("  💬📎 Either"));

const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.name, 40)} want=${pad(r.want, 6)} got=${r.got}`); }
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
