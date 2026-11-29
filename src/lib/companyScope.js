import { isExactAdministrator } from "../../shared/company-role-model.mjs";

const positiveId = (value) => {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

export function allowedCompanyIdsForUser(user, companies) {
  const available = new Set((companies || []).map((row) => positiveId(row?.id)).filter(Boolean));
  if (isExactAdministrator(user)) return [...available];

  const defaultId = positiveId(user?.companyId);
  if (defaultId) return available.has(defaultId) ? [defaultId] : [];

  return [...new Set((Array.isArray(user?.companyIds) ? user.companyIds : [])
    .map(positiveId).filter((id) => id && available.has(id)))];
}

export function recordBelongsToCompany(record, companyId, field = "companyId") {
  const selected = positiveId(companyId);
  return selected !== null && positiveId(record?.[field]) === selected;
}

// Ticket 1798: a client contact whose res.partner has no owning company (company_id false -> companyOwnerId null)
// belongs to neither company. The exact Administrator is company-global (UID 1739) and sees it under whichever
// company is selected; nobody else does (operator default). A positive owner id that is not the selected
// company is ANOTHER company, never "company-less".
export function clientContactsForCompany(rows, companyId, user) {
  const selected = positiveId(companyId);
  if (!selected) return [];
  const admin = isExactAdministrator(user);
  return (rows || []).filter((row) => recordBelongsToCompany(row, selected, "companyOwnerId")
    || (admin && positiveId(row?.companyOwnerId) === null));
}

export function scopeOdooDataToCompany(data, companyId) {
  const source = data || {};
  const selected = positiveId(companyId);
  const direct = (rows) => selected ? (rows || []).filter((row) => recordBelongsToCompany(row, selected)) : [];
  const projects = direct(source.projects);
  const projectIds = new Set(projects.map((row) => positiveId(row?.id)).filter(Boolean));
  const projectRows = (rows) => selected ? (rows || []).filter((row) => projectIds.has(positiveId(row?.projectId))) : [];
  const tasks = (source.tasks || []).filter((row) => selected && (
    projectIds.has(positiveId(row?.projectId)) || recordBelongsToCompany(row, selected)
  ));
  const opportunities = direct(source.opportunities);
  const leadIds = new Set(opportunities.map((row) => positiveId(row?.id)).filter(Boolean));
  const recurringTasks = projectRows(source.recurringTasks);
  const recurrenceIds = new Set([...tasks, ...recurringTasks].map((row) => positiveId(row?.recurrenceId)).filter(Boolean));

  return {
    ...source,
    contacts: direct(source.contacts),
    invoices: direct(source.invoices),
    projects,
    tasks,
    milestones: projectRows(source.milestones),
    opportunities,
    recurringTasks,
    recurrences: (source.recurrences || []).filter((row) => recurrenceIds.has(positiveId(row?.id))),
    leadMessages: (source.leadMessages || []).filter((row) => leadIds.has(positiveId(row?.leadId))),
    users: (source.users || []).filter((row) => selected && (
      recordBelongsToCompany(row, selected)
      || (Array.isArray(row?.companyIds) && row.companyIds.map(positiveId).includes(selected))
    )),
    departments: direct(source.departments),
    employees: direct(source.employees),
    // The legal-entity directory drives the switcher and must retain every server-authorized choice.
    companies: source.companies || [],
  };
}
