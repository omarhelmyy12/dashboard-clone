export const AUTO_MONTHLY_ENGAGEMENTS_ENV = "AUTO_MONTHLY_ENGAGEMENTS_ENABLED";

const disabled = (code, reason, extra = {}) => ({ enabled: false, configured: false, source: null, code, reason, ...extra });
const exactDecision = (value, source) => ({
  enabled: value === "true",
  configured: true,
  source,
  code: value === "true" ? "AUTO_MONTHLY_ENGAGEMENTS_ENABLED" : "AUTO_MONTHLY_ENGAGEMENTS_DISABLED",
  reason: `automatic monthly engagement processing is explicitly ${value === "true" ? "enabled" : "disabled"}`,
});

function rawDotenvDeclaration(source) {
  if (source === null || source === undefined) return { present: false };
  const candidates = [];
  for (const rawLine of String(source).split(/\n/)) {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    if (/^\s*#/.test(line) || !line.includes(AUTO_MONTHLY_ENGAGEMENTS_ENV)) continue;
    // Only lines whose assignment key is, or appears intended to be, this setting are candidates.
    // A mention inside another variable's value is unrelated and must not poison the decision.
    const probe = line.replace(/^\uFEFF/, "");
    if (new RegExp(`^\\s*(?:export\\s+)?${AUTO_MONTHLY_ENGAGEMENTS_ENV}(?:\\s|=|:|$)`).test(probe)) candidates.push(line);
  }
  if (!candidates.length) return { present: false };
  if (candidates.length !== 1) {
    return { present: true, valid: false, code: "AUTO_MONTHLY_ENGAGEMENTS_CONFIG_INVALID_AMBIGUOUS", reason: "the environment file contains multiple automatic-monthly declarations" };
  }
  const match = candidates[0].match(/^AUTO_MONTHLY_ENGAGEMENTS_ENABLED=(true|false)$/);
  if (!match) {
    return { present: true, valid: false, code: "AUTO_MONTHLY_ENGAGEMENTS_CONFIG_INVALID", reason: "the environment-file declaration is not in the required exact form" };
  }
  return { present: true, valid: true, value: match[1] };
}

// This is the single raw-ingress authority for both server startup and deployment preflight. It must
// run before dotenv mutates process.env. No raw line or value is included in any returned reason.
export function automaticMonthlyEngagementsRawDecision({ processEnvironment = {}, dotenvSource = null, dotenvReadError = false } = {}) {
  if (dotenvReadError) return disabled("AUTO_MONTHLY_ENGAGEMENTS_CONFIG_INVALID_ENV_FILE", "the environment file could not be read safely");
  const file = rawDotenvDeclaration(dotenvSource);
  const processPresent = Object.prototype.hasOwnProperty.call(processEnvironment, AUTO_MONTHLY_ENGAGEMENTS_ENV);
  const processValue = processPresent ? processEnvironment[AUTO_MONTHLY_ENGAGEMENTS_ENV] : undefined;

  if (file.present && processPresent) {
    return disabled("AUTO_MONTHLY_ENGAGEMENTS_CONFIG_INVALID_SOURCE_CONFLICT", "both process and environment-file sources provide the automatic-monthly setting");
  }
  if (file.present && !file.valid) return disabled(file.code, file.reason);
  if (processPresent && processValue !== "true" && processValue !== "false") {
    return disabled("AUTO_MONTHLY_ENGAGEMENTS_CONFIG_INVALID", "the process-environment setting is not an exact supported value");
  }
  if (file.valid) return exactDecision(file.value, "environment-file");
  if (processPresent) return exactDecision(processValue, "process-environment");
  return disabled("AUTO_MONTHLY_ENGAGEMENTS_DISABLED_BY_DEFAULT", "automatic monthly engagement processing is disabled because the setting is not configured");
}

// Compatibility export for existing process-environment-only probes. Runtime and preflight use the
// raw-ingress API above; this wrapper deliberately represents a source with no .env declaration.
export function automaticMonthlyEngagementsDecision(processEnvironment = {}) {
  return automaticMonthlyEngagementsRawDecision({ processEnvironment, dotenvSource: null });
}
