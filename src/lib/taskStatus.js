// Done-ness for a task row — the single source of truth for every browser derivation that asks "is this
// task finished": progress bars, monthly-closing cells, stage-group counters, KPIs.
//
// It PREFERS the server's state-derived `done` flag when present. That flag is what T1.4b-2 stamps onto a
// CLIENT's task rows, computed from Odoo `state` ALONE — so a client's progress bar and closings now agree
// with the timeline the server already sent, instead of being recomputed a second, divergent way in the
// browser. Before this, `projectsWithTasks.progress` and `closingMatrix` decided done-ness from the stage
// NAME (a /done|closed|complete/i test), which disagreed with the timeline the moment a stage was merely
// NAMED like an ending while its state said otherwise (UID 1255).
//
// STAFF rows carry no `done` flag — the server sees a staff session and does not stamp one — so they fall
// back to the historical predicate: Odoo state 1_done/1_canceled, OR a stage named like an ending. That
// name heuristic is kept for STAFF ONLY and deliberately: whether staff completion should be counted from
// the stage or the state is a separate call (its own follow-up), not this fix. Keying the client path on
// the server flag changes NO staff number — a staff row has no `done`, so it takes the exact old branch.
export const isTaskDone = (task) => {
  if (typeof task?.done === "boolean") return task.done; // server truth (client rows, state-derived)
  const state = String(task?.state || "");
  if (state === "1_done" || state === "1_canceled") return true;
  return /done|closed|complete|cancel/i.test(String(task?.stage || ""));
};

export const isTaskActive = (task) => !isTaskDone(task);
