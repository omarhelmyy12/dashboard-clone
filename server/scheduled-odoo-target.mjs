const APPROVED_SCHEDULED_ODOO_HOSTS = new Set(["127.0.0.1", "144.21.58.183"]);
const APPROVED_SCHEDULED_ODOO_DATABASES = new Set(["kozmandb"]);

// Scheduled Odoo work is a deployment decision, not a substring test.  The URL is parsed and its
// hostname is compared exactly; credentials, paths and query strings never participate in (or appear
// in the explanation of) the decision.  The database check deliberately mirrors the R-36 allowlist.
export function scheduledOdooTargetDecision({ configured, baseUrl, database }) {
  if (!configured) {
    return { allowed: false, code: "ODOO_CONFIG_INCOMPLETE", reason: "Odoo configuration is incomplete" };
  }

  let parsed;
  try { parsed = new URL(String(baseUrl || "")); }
  catch {
    return { allowed: false, code: "ODOO_TARGET_INVALID", reason: "the configured Odoo target is not a valid URL" };
  }

  const protocol = String(parsed.protocol || "").toLowerCase();
  const hostname = String(parsed.hostname || "").toLowerCase();
  if (!["http:", "https:"].includes(protocol) || !APPROVED_SCHEDULED_ODOO_HOSTS.has(hostname)) {
    return { allowed: false, code: "ODOO_TARGET_UNAPPROVED", reason: "the configured Odoo host is not an approved scheduled-job target" };
  }

  const db = String(database || "").trim();
  if (!APPROVED_SCHEDULED_ODOO_DATABASES.has(db)) {
    return { allowed: false, code: "ODOO_DATABASE_UNAPPROVED", reason: "the configured Odoo database is not in the scheduled-job write allowlist" };
  }

  return {
    allowed: true,
    code: hostname === "127.0.0.1" ? "ODOO_TARGET_PRODUCTION_LOOPBACK" : "ODOO_TARGET_APPROVED_PUBLIC_HOST",
    reason: hostname === "127.0.0.1" ? "approved production loopback target" : "approved public-host target",
  };
}

// UID 1740 — THE database every Odoo write gate evaluates. One function, used by the scheduled-job gate,
// the boot verdict line and the interactive write rejector (rejectNonTestServerWrite); it was three
// textually identical copies, and identical text is not a property: the next edit lands at one site and
// the other two keep stating the old rule.
//
// It is the RAW ODOO_DB value, trimmed, and deliberately NOT odooDatabase(), the connection accessor, which
// falls back to odooDefaults.db = "kozmandb". That fallback is the ONLY database on the allowlist, so with
// ODOO_DB unset a fallback-derived reading does not merely name the wrong database: it reports PERMITTED,
// "scheduled writes will run", while the gate refuses every write — a refusing gate with a boot line
// announcing the opposite, which is the one state the deploy guard exists never to pass. An unset
// database must read as unset.
export function gatedOdooDatabase(env = process.env) {
  return String(env.ODOO_DB || "").trim();
}

// UID 1740 — the boot verdict line, built from the SAME decision function the gate uses. Exported so the
// harness imports the shipped builder instead of reconstructing it: the first version's harness rebuilt
// this line, so a regression in the shipped copy left it green, and every control inside it was blind too.
//
// UID 1740b — EVERY input is passed through, never re-listed. The first version destructured three fields
// and handed only those to the decision, so the line knew fewer inputs than the gate. The independent audit
// added a fourth input through the shared inputs function — a kill switch — and the real server printed
// "PERMITTED; scheduled writes will run." while the gate refused every job: the incident's exact shape,
// reproduced against the fix built to prevent it. Only `database` is normalised here, for display.
export function scheduledOdooTargetVerdictLine(inputs) {
  const db = String(inputs?.database || "").trim();
  const decision = scheduledOdooTargetDecision({ ...inputs, database: db });
  const allowlist = scheduledOdooTargetPolicy.databases.join(", ");
  const detail = decision.allowed ? "" : ` (${decision.code} — ${decision.reason})`;
  const line = `[odoo-write-gate] database=${db || "(unset)"}; allowlist=[${allowlist}]; `
    + `verdict=${decision.allowed ? "PERMITTED" : "REFUSED"}${detail}; `
    + `scheduled writes ${decision.allowed ? "will run" : "will refuse"}.`;
  return { line, decision };
}

export const scheduledOdooTargetPolicy = Object.freeze({
  hosts: Object.freeze([...APPROVED_SCHEDULED_ODOO_HOSTS]),
  databases: Object.freeze([...APPROVED_SCHEDULED_ODOO_DATABASES]),
});
