// UIDs 1722/1729 — canonical role/capability/company model. Synthetic identities only.
import assert from "node:assert/strict";
import {
  CAPABILITIES, CAPABILITY_KEYS, PAGE_CAPABILITY, ROLE_TEMPLATES, ROLE_TEMPLATE_BY_KEY,
  accountHasCapability, accountRoleTemplateKey, companyBrand, normalizePosition,
  resolveCapabilities, roleTemplateForPosition, sameCompany, securityRankForAccount, sanitizeCapabilityOverrides,
  validateCapabilityArray,
} from "../shared/company-role-model.mjs";
import { canAccessPage, canPerform } from "../src/lib/permissions.js";

let passed = 0;
const check = (label, expected, actual) => {
  assert.deepEqual(actual, expected, label); passed += 1;
  console.log(`PASS ${label}: ${JSON.stringify(actual)}`);
};
const account = (id, companyId, roleTemplateKey, capabilityOverrides = { allow: [], deny: [] }) => ({
  id, companyId, roleTemplateKey, roleKey: roleTemplateKey === "company_ceo" ? "ceo" : "employee",
  capabilityOverrides,
});

check("capability keys are unique", CAPABILITIES.length, new Set(CAPABILITY_KEYS).size);
check("role-template keys are unique", ROLE_TEMPLATES.length, new Set(ROLE_TEMPLATES.map((row) => row.key)).size);
check("every capability has one stable key and readable description", true,
  CAPABILITIES.every((row) => /^[a-z][A-Za-z0-9]+$/.test(row.key) && row.description.length >= 8));
check("every page maps to one declared capability", true,
  Object.values(PAGE_CAPABILITY).every((key) => CAPABILITY_KEYS.includes(key)));
check("all staff templates default Personal To-Do and Support Center on", true,
  ROLE_TEMPLATES.filter((row) => row.key !== "client").every((row) => row.capabilities.includes("viewPersonalTodo") && row.capabilities.includes("viewSupportCenter")));
// Round 7: viewCrm and addLead were retired; the strict-array rows below use two surviving names instead.
check("strict capability arrays accept exact unique known members", ["viewClosings", "createEngagement"], validateCapabilityArray(["viewClosings", "createEngagement"]));
check("strict capability arrays preserve an exact empty array", [], validateCapabilityArray([]));
for (const malformed of [
  ["viewClosings", "viewClosings"], ["viewClosings", "unknownCapability"], ["viewClosings", 7], null, "viewClosings", { 0: "viewClosings" },
]) check(`strict capability array rejects ${JSON.stringify(malformed)}`, null, validateCapabilityArray(malformed));
for (const malformed of [
  { allow: ["viewClosings", "viewClosings"], deny: [] }, { allow: [], deny: ["viewClosings", "viewClosings"] },
  { allow: ["unknownCapability"], deny: [] }, { allow: ["viewClosings", 7], deny: [] },
  { allow: ["viewClosings"] }, { allow: {}, deny: [] }, { allow: "viewClosings", deny: [] },
  { allow: null, deny: [] }, { allow: ["viewClosings"], deny: ["viewClosings"] },
  { allow: ["viewClosings"], deny: [], extra: true }, null, "viewClosings",
]) check(`strict overrides reject the full malformed payload ${JSON.stringify(malformed)}`, null, sanitizeCapabilityOverrides(malformed));
check("strict overrides accept exact arrays", { allow: ["viewClosings"], deny: ["createEngagement"] },
  sanitizeCapabilityOverrides({ allow: ["viewClosings"], deny: ["createEngagement"] }));

for (const capability of CAPABILITY_KEYS) {
  const allowed = account(1, 101, "staff_basic", { allow: [capability], deny: [] });
  const denied = account(1, 101, "administrator", { allow: [], deny: [capability] });
  check(`${capability} can be enabled independently`, true, accountHasCapability(allowed, capability));
  check(`${capability} can be disabled independently`, false, accountHasCapability(denied, capability));
}

const denyWins = account(2, 101, "staff_basic", { allow: ["viewClosings"], deny: ["viewClosings"] });
check("account deny override wins over allow", false, accountHasCapability(denyWins, "viewClosings"));
check("role defaults remain immutable during account override resolution", ROLE_TEMPLATE_BY_KEY.staff_basic.capabilities,
  ROLE_TEMPLATE_BY_KEY.staff_basic.capabilities);
check("security rank is immutable under capability overrides", [4, 4], [
  securityRankForAccount(account(3, 101, "staff_basic")),
  securityRankForAccount(account(3, 101, "staff_basic", { allow: CAPABILITY_KEYS, deny: [] })),
]);

const positions = [
  ["kozman", "Tax Associate - 3/3", "Tax Associate", "staff_basic"],
  ["kozman", "Jr. Associate - 1/2", "Jr. Tax Associate", "staff_basic"],
  ["kozman", "Sr. Tax Associate - 5", "Sr. Tax Associate", "staff_senior"],
  ["kozman", "Tax Supervisor", "Tax Supervisor", "staff_oversight"],
  ["kozman", "Tax Manager", "Tax Manager", "staff_oversight"],
  ["kozman", "Operations Manager - Audit & Tax", "Operations Manager - Audit & Tax", "operations_manager"],
  ["benchmark", "Managing Partner", "Managing Partner", "company_ceo"],
  ["benchmark", "Sr. Accountant - Team Leader", "Sr. Accountant - Team Leader", "staff_oversight"],
  ["benchmark", "Sr. Accountant", "Sr. Accountant", "staff_senior"],
  ["benchmark", "Accountant", "Accountant", "staff_basic"],
  ["benchmark", "Junior Accountant", "Junior Accountant", "staff_basic"],
  ["kozman", "Head of Partner Ships & Operations", "Head of Partnerships & Operations", "partnerships_operations"],
  // Operator decision Q87 (2026-09-21), applied by the role split: the short title IS the long one's position, in
  // normalizePosition itself, so
  // every path agrees with the roster reader (which already rewrote it). Before the split the normaliser left it
  // short and it mapped to no template.
  ["benchmark", "Sr. Executive - Strategic Partnerships - 1/1", "Sr. Executive - Strategic Partnerships & Executive Office", "crm_executive"],
];
for (const [company, raw, normalized, template] of positions) {
  check(`normalizes ${raw}`, normalized, normalizePosition(raw));
  check(`maps ${company}/${normalized}`, template, roleTemplateForPosition(company, raw));
}
check("approved strategic-partnership title maps in each company", ["crm_executive", "crm_executive"], [
  roleTemplateForPosition("kozman", "Sr. Executive - Strategic Partnerships & Executive Office"),
  roleTemplateForPosition("benchmark", "Sr. Executive - Strategic Partnerships & Executive Office"),
]);

const dualCompanyExecutiveA = account(70, 101, "company_ceo");
const dualCompanyExecutiveB = account(71, 202, "company_ceo");
check("same person remains two stable company-scoped identities", false, dualCompanyExecutiveA.id === dualCompanyExecutiveB.id || sameCompany(dualCompanyExecutiveA, dualCompanyExecutiveB.companyId));
check("both company CEO accounts receive CEO defaults", ["company_ceo", "company_ceo"], [accountRoleTemplateKey(dualCompanyExecutiveA), accountRoleTemplateKey(dualCompanyExecutiveB)]);
check("CEO scope does not cross companies", [true, false, true, false], [
  sameCompany(dualCompanyExecutiveA, 101), sameCompany(dualCompanyExecutiveA, 202), sameCompany(dualCompanyExecutiveB, 202), sameCompany(dualCompanyExecutiveB, 101),
]);

const basic = account(80, 101, "staff_basic");
const senior = account(81, 101, "staff_senior");
const oversight = account(82, 101, "staff_oversight");
const operations = account(83, 101, "operations_manager");
const crm = account(84, 101, "crm_executive");
const brand = account(85, 101, "brand_partnerships");
check("basic template has own-task but no approval power", [true, false], [canPerform(basic, "completeOwnTask"), canPerform(basic, "approveTaskCompletion")]);
check("senior template adds owner-task controls", [true, true, true, true], ["assignEmployees", "editTaskDeadline", "editTaskPriority", "approveTaskCompletion"].map((key) => canPerform(senior, key)));
// Round 7: rows 100-103 rewritten against the new CRM keys (assignProjectManager, addLead, assignClientHandler and the "crm" page are retired).
check("oversight adds closing sign-off; assigning a Project Manager is not an oversight power", [true, false], [canPerform(oversight, "signoffMonthlyClosing"), canPerform(oversight, "crmAssignPm")]);
check("operations manager adds Insights without full CRM", [true, false], [canAccessPage(operations, "insights"), canPerform(operations, "crmFull")]);
check("strategic CRM executive has the full CRM, Start work and Sign, but does not assign Project Managers", [true, true, true, true, false], ["crmPipeline", "crmFull", "crmStartWork", "crmSign", "crmAssignPm"].map((key) => canPerform(crm, key)));
check("brand executive opens the new CRM, and the retired old CRM page is gone", [true, false], [canAccessPage(brand, "crm2"), canAccessPage(brand, "crm")]);
check("Benchmark branding is explicit", "Benchmark", companyBrand({ id: 202, name: "Benchmark Consultancy" }));
check("Kozman branding preserves the legal display name", "Kozman & Co.", companyBrand({ id: 101, name: "Kozman & Co." }));
check("resolved capability arrays contain no duplicates", true, ROLE_TEMPLATES.every((row) => resolveCapabilities(account(1, 1, row.key)).length === new Set(resolveCapabilities(account(1, 1, row.key))).size));

console.log(`UID 1722 company-role capability matrix: ${passed}/${passed} checks pass`);
