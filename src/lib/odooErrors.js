// The server's errors[] array is the authority for Odoo section health. Keep presentation derived from
// that array so a client-side reconstruction cannot drift from what the operator was actually told.
export function odooErrorSections(errors) {
  return (Array.isArray(errors) ? errors : [])
    .filter((error) => error && typeof error.section === "string" && error.section.length > 0)
    .map((error) => error.section);
}

export function odooWarningSections(errors) {
  return (Array.isArray(errors) ? errors : [])
    .filter((error) => error?.optional === true && typeof error.section === "string")
    .map((error) => error.section);
}

export function formatOdooErrorBanner(errors) {
  const sections = odooErrorSections(errors);
  if (!sections.length) return "";
  return `${sections.length} Odoo section${sections.length === 1 ? "" : "s"} reported a problem: ${sections.join(", ")}. Try Refresh Odoo again in a moment.`;
}
