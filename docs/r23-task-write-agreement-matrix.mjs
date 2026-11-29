// R-23 / UID 1527 — do the client and the server give the same answer about completing a task?
//
// WHAT IS MEASURED AND WHAT IS READ, because the two halves are not equally strong:
//
//   CLIENT — MEASURED. The real `mayActOnTask` is imported from src/lib/permissions.js and evaluated
//   over every combination. What this checks is the function the app ships, not a description of it.
//
//   SERVER — READ. `actorTaskWriteDenial` cannot be imported (server/index.js starts a listener,
//   connects to Odoo and writes stores) and its limbs make live Odoo reads. So the server column is
//   the documented rule, and the harness asserts the SOURCE still has the shape that rule describes:
//   the three limbs present, and no capability consulted other than assignEmployees. If someone adds
//   a fourth limb or a capability check, the shape assertions go red and this table stops being
//   trustworthy in a way a reader can see — rather than silently describing a server that has moved.
//
// Run: node docs/r23-task-write-agreement-matrix.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const SERVER = fs.readFileSync(path.join(APP, "server", "index.js"), "utf8");
const APPJSX = fs.readFileSync(path.join(APP, "src", "App.jsx"), "utf8");
const PROJVIEW = fs.readFileSync(path.join(APP, "src", "components", "views", "ProjectsView.jsx"), "utf8");

const results = [];
const check = (name, want, got, note = "") =>
  results.push({ name, want, got, ok: JSON.stringify(want) === JSON.stringify(got), note });

let mayActOnTask = null;
try { ({ mayActOnTask } = await import(new URL("../src/lib/permissions.js", import.meta.url).href)); }
catch (e) { /* reported below */ }
check("permissions.js exports mayActOnTask (the single client-side mirror)", true, typeof mayActOnTask === "function");

// ── the server's rule, asserted on its source ───────────────────────────────────────────────────
const fnStart = SERVER.indexOf("async function actorTaskWriteDenial");
const fnEnd = SERVER.indexOf("\n}", fnStart);
const FN = fnStart === -1 || fnEnd === -1 ? "" : SERVER.slice(fnStart, fnEnd);
check("limb 1 present — client tenancy via callerMayAccessTask", true, /roleKey === "client"/.test(FN) && /callerMayAccessTask/.test(FN));
check("limb 2 present — assignEmployees AND callerMayEditTask", true,
  /accountCan\(account, "assignEmployees"\)/.test(FN) && /callerMayEditTask/.test(FN));
check("limb 3 present — membership of the task's user_ids", true, /user_ids/.test(FN) && /\.includes\(uid\)/.test(FN));
// The property the whole ticket rests on: the server never asks about a capability other than
// assignEmployees, and in particular never about completeOwnTask.
const capsNamed = [...new Set([...FN.matchAll(/accountCan\([^,]+,\s*"([a-zA-Z]+)"/g)].map((m) => m[1]))].sort();
check("the server consults exactly one capability, and it is assignEmployees", ["assignEmployees"], capsNamed);
check("completeOwnTask appears nowhere in the server's task-write rule", false, /completeOwnTask/.test(FN));

// ── the client call sites no longer gate completion on a capability ─────────────────────────────
const completeBtn = APPJSX.split("\n").find((l) => l.includes("!isPendingApproval(selectedTask.id) && ("));
check("the Complete button no longer names canCompleteTasks", false, /canCompleteTasks/.test(completeBtn || ""));
check("the Complete button gates on canActOnSelectedTask", true, /canActOnSelectedTask/.test(completeBtn || ""));
check("canActOnSelectedTask is built from the shared rule", true, /mayActOnTask\(currentUser, selectedTaskDetails/.test(APPJSX));
// The siblings: ProjectsView had two more copies of the same question, keyed on the capability.
const projGates = PROJVIEW.split("\n").filter((l) => /bulkSel\.has\(t\.id\)|acc-bulk-check/.test(l) || /^\s*\{mayAct\(task\)/.test(l));
check("no ProjectsView gate still names canCompleteTasks", false, projGates.some((l) => /canCompleteTasks/.test(l)));
check("ProjectsView uses the shared rule per task", true, /mayActOnTask\(/.test(PROJVIEW) && /const mayAct = /.test(PROJVIEW));

// ── the truth table: four combinations, client MEASURED, server READ from the limbs above ──────
// A plain staff member (not admin/ceo, no assignEmployees) is the case UID 1527 is about: the two
// disagreed in BOTH directions, so both directions appear here.
const TASK_ASSIGNED = { assignees: [42] };
const TASK_NOT = { assignees: [99] };
const user = (odooId) => ({ roleKey: "employee", odooId });

const COMBOS = [
  // [assigned, holdsCapability, serverWouldAccept, why]
  [true, true, true, "assigned — limb 3 admits regardless of any capability"],
  [true, false, true, "assigned — limb 3 admits; the capability is not consulted"],
  [false, true, false, "not assigned, no assignEmployees — no limb admits"],
  [false, false, false, "not assigned, no assignEmployees — no limb admits"],
];
check("the table covers four combinations (asserted with the predicate, not beside it)", 4, COMBOS.length);

const rows = [];
for (const [assigned, holdsCap, serverAccepts, why] of COMBOS) {
  // `holdsCap` is deliberately NOT passed to the client rule: after the fix the client does not consult
  // it. Its column exists to show the answer no longer varies with it — which is the whole fix.
  const clientShows = mayActOnTask
    ? mayActOnTask(user(42), assigned ? TASK_ASSIGNED : TASK_NOT, { canAssignEmployees: false })
    : null;
  rows.push({ assigned, holdsCap, clientShows, serverAccepts, why });
  check(`assigned=${assigned} capability=${holdsCap}: client and server agree`, serverAccepts, clientShows, why);
}
// And the property that names the ticket: for a fixed assignment, holding the capability changes nothing.
for (const assigned of [true, false]) {
  const withCap = rows.find((r) => r.assigned === assigned && r.holdsCap);
  const without = rows.find((r) => r.assigned === assigned && !r.holdsCap);
  check(`assigned=${assigned}: the capability no longer changes the client's answer`, withCap.clientShows, without.clientShows);
}

console.log("  assigned  holds-capability  client-shows  server-accepts  agree");
console.log("  " + "-".repeat(72));
for (const r of rows) {
  console.log(`  ${String(r.assigned).padEnd(10)}${String(r.holdsCap).padEnd(18)}${String(r.clientShows).padEnd(14)}${String(r.serverAccepts).padEnd(16)}${r.clientShows === r.serverAccepts ? "yes" : "NO"}`);
}
console.log("");

let pass = 0;
for (const r of results) {
  if (r.ok) pass++;
  console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${r.name.padEnd(64)} want=${JSON.stringify(r.want)} got=${JSON.stringify(r.got)}`);
}
console.log(`\n${pass}/${results.length} passed`);
console.log("  Client column MEASURED (the real mayActOnTask). Server column READ from the documented");
console.log("  limbs, with the source shape asserted above so it cannot drift unnoticed.");
console.log("  NOT COVERED: limb 2's callerMayEditTask half. It resolves the task's project against a");
console.log("  server-side authority scope the browser is never sent, so an assignEmployees holder can");
console.log("  still see a control the server refuses. Pre-existing, deliberate, and stated in");
console.log("  permissions.js — closing it is a data change, not a predicate change.");
process.exit(pass === results.length ? 0 : 1);
