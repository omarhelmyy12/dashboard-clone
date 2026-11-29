// UID 1255 — the shared done-ness predicate. Imports the REAL module (src/lib/taskStatus.js), so this is
// a test of the shipped code, not a copy of its logic.
//
// THE HEADLINE is the disagreement this closes: a CLIENT task whose stage is NAMED like an ending but whose
// state is in-progress. The server stamps done:false (state-only, T1.4b-2); the old browser derivations
// read the stage NAME and called it done. They must now agree with the server — done:false wins.
//
// THE OTHER HALF is that STAFF numbers do not move: a staff row has no `done` flag, so the predicate must
// fall back to EXACTLY the historical isActiveOdooTask logic. This asserts that equivalence directly,
// against a replica of the old predicate, over a matrix of inputs.
//   Run: node docs/task-status-matrix.mjs
// Resolve as a file:// URL (bare Windows paths like "d:\..." are rejected by the ESM loader).
const { isTaskDone, isTaskActive } = await import(new URL("../src/lib/taskStatus.js", import.meta.url).href);

// The predicate as it stood BEFORE this fix (the App.jsx isActiveOdooTask body) — the staff fallback must
// match this exactly, because a staff row carries no `done` flag.
const OLD_isActive = (t) => !["1_done", "1_canceled"].includes(t.state) && !/done|closed|complete|cancel/i.test(String(t.stage || ""));

const results = [];
const check = (name, want, got) => results.push({ name, want: String(want), got: String(got), ok: String(want) === String(got) });

// ── 1. THE SERVER FLAG WINS (client rows) ─────────────────────────────────────────────────────────────
check("done:true => done", true, isTaskDone({ done: true }));
check("done:false => NOT done", false, isTaskDone({ done: false }));
// The flag is authoritative over BOTH state and stage name — the two ways the browser used to guess.
check("done:false BEATS a 1_done state", false, isTaskDone({ done: false, state: "1_done" }));
check("done:true BEATS an in-progress state", true, isTaskDone({ done: true, state: "01_in_progress" }));

// ── 2. THE HEADLINE BUG (UID 1255) ────────────────────────────────────────────────────────────────────
// Client task: server says NOT done (state-only), stage NAME says "Complete". Old browser logic called it
// done; the fix must call it active, agreeing with the timeline the server sent.
const bug = { done: false, state: "01_in_progress", stage: "Data Collection — Complete" };
check("client row: name says 'Complete' but server flag says NOT done => ACTIVE", true, isTaskActive(bug));
check("  ...and the OLD name-based logic would have DISAGREED (called it done)", false, OLD_isActive(bug));

// ── 3. STAFF FALLBACK == the OLD predicate, over a matrix ─────────────────────────────────────────────
// No `done` flag on any of these (staff rows). Every one must match OLD_isActive exactly.
const staffCases = [
  { state: "1_done" },
  { state: "1_canceled" },
  { state: "01_in_progress" },
  { state: "01_in_progress", stage: "Data & Documents Collection" },
  { state: "01_in_progress", stage: "Review — Complete" },
  { state: "01_in_progress", stage: "Closed folder" },
  { state: "01_in_progress", stage: "Cancelled batch" },
  { state: "03_approved", stage: "VAT Preparation" },
  { state: "", stage: "" },
  { stage: "done" },
];
let mism = 0;
for (const t of staffCases) if (isTaskActive(t) !== OLD_isActive(t)) mism++;
check("staff rows (no flag) behave IDENTICALLY to the old predicate", 0, mism);
// Spot the ones that matter, by name.
check("  staff: state 1_done => done", true, isTaskDone({ state: "1_done" }));
check("  staff: in-progress in a normal stage => active", true, isTaskActive({ state: "01_in_progress", stage: "Data & Documents Collection" }));
check("  staff: in-progress in a 'Complete'-named stage => still done (name heuristic kept)", true, isTaskDone({ state: "01_in_progress", stage: "Review — Complete" }));

// ── 4. isTaskActive is exactly the negation ───────────────────────────────────────────────────────────
let negOk = true;
for (const t of [...staffCases, bug, { done: true }, { done: false }]) if (isTaskActive(t) !== !isTaskDone(t)) negOk = false;
check("isTaskActive === !isTaskDone everywhere", true, negOk);

// ── 5. robustness — null/garbage never throws, reads as active ────────────────────────────────────────
check("null task => active (not done), no throw", true, isTaskActive(null));
check("empty object => active", true, isTaskActive({}));
check("done as a non-boolean is IGNORED (falls through)", true, isTaskDone({ done: "yes", state: "1_done" }));

const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.name, 62)} want=${pad(r.want, 8)} got=${r.got}`); }
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
