import React from "react";
import { Calendar, Check } from "lucide-react";

const monthSortKey = (name) => {
  const match = String(name || "").match(/([A-Za-z]{3,})\s+(\d{4})/);
  if (!match) return Number.MAX_SAFE_INTEGER;
  const parsed = new Date(`${match[1]} 1, ${match[2]}`).getTime();
  return Number.isFinite(parsed) ? parsed : Number.MAX_SAFE_INTEGER;
};

export function buildProjectMonthSections(projectId, milestones = [], tasks = []) {
  const sections = [];
  const byId = new Map();
  const byName = new Map();
  for (const milestone of milestones.filter((row) => Number(row.projectId) === Number(projectId))) {
    const section = { key: `milestone:${milestone.id}`, name: milestone.name || "Unscheduled", milestone, tasks: [] };
    sections.push(section);
    byId.set(Number(milestone.id), section);
    if (!byName.has(section.name)) byName.set(section.name, []);
    byName.get(section.name).push(section);
  }

  for (const task of tasks.filter((row) => {
    const stableProjectId = Number(row.projectId);
    return !(Number.isFinite(stableProjectId) && stableProjectId > 0) || stableProjectId === Number(projectId);
  })) {
    const stableMilestoneId = Number(task.milestoneId);
    let section = Number.isFinite(stableMilestoneId) && stableMilestoneId > 0 ? byId.get(stableMilestoneId) : null;
    let legacyResolution = "unmatched";
    // A stable but foreign/missing milestone ID is never reinterpreted through its display name.
    if (!section && !(Number.isFinite(stableMilestoneId) && stableMilestoneId > 0) && task.milestone) {
      const matches = byName.get(task.milestone) || [];
      if (matches.length === 1) { section = matches[0]; legacyResolution = "matched"; }
      else if (matches.length > 1) legacyResolution = "ambiguous";
    }
    // An ambiguous legacy name is not evidence of ownership by either milestone. Exclude it instead
    // of turning the name into a synthetic section that visually defeats the ambiguity refusal.
    if (!section && legacyResolution === "ambiguous") continue;
    if (!section) {
      const name = Number.isFinite(stableMilestoneId) && stableMilestoneId > 0
        ? `Unmatched milestone #${stableMilestoneId}`
        : task.milestone || "Unscheduled";
      const key = `task-label:${name}`;
      section = sections.find((row) => row.key === key);
      if (!section) { section = { key, name, milestone: null, tasks: [] }; sections.push(section); }
    }
    section.tasks.push(task);
  }

  return sections.sort((left, right) => {
    const byMonth = monthSortKey(left.name) - monthSortKey(right.name);
    if (byMonth) return byMonth;
    const bySequence = Number(left.milestone?.sequence || 0) - Number(right.milestone?.sequence || 0);
    return bySequence || String(left.key).localeCompare(String(right.key));
  });
}

export default function ProjectMonthSections({ projectId, milestones, tasks, isTaskActive, renderStageGroups, renderTask }) {
  const sections = buildProjectMonthSections(projectId, milestones, tasks);
  if (!sections.length) return null;
  const firstOpen = sections.findIndex((section) => section.tasks.some(isTaskActive));
  const openIndex = firstOpen === -1 ? sections.length - 1 : firstOpen;
  return sections.map((section, index) => {
    const done = section.tasks.filter((task) => !isTaskActive(task)).length;
    const percent = section.tasks.length ? Math.round((done / section.tasks.length) * 100) : 0;
    const allDone = section.tasks.length > 0 && done === section.tasks.length;
    return (
      <details className="acc-stage acc-month" data-month-name={section.name} data-task-count={section.tasks.length} data-section-kind={section.milestone ? "milestone" : "task-label"} key={section.key} open={index === openIndex}>
        <summary style={{ cursor: "pointer", listStyle: "none" }}>
          <div className="acc-stage-head">
            <span className="acc-stage-name"><Calendar size={13} /> {section.name.replace(/\s*—\s*Monthly Closing$/i, "")}{allDone ? <> <Check size={12} /> closed</> : ""}</span>
            <span className="acc-stage-count">{section.tasks.length ? `${done}/${section.tasks.length}` : "0 tasks"}</span>
            <div className="acc-stage-bar"><div className="acc-stage-fill" style={{ width: `${percent}%` }} /></div>
          </div>
        </summary>
        {section.tasks.length ? (
          <div className="acc-month-stages">{renderStageGroups(section.tasks, renderTask)}</div>
        ) : (
          <p className="email-empty" data-task-generation="missing">Task generation missing — this milestone has 0 tasks.</p>
        )}
      </details>
    );
  });
}
