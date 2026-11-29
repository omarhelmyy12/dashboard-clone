// UID 1709 one-period operator tool. Dry-run is the default and production is never selected implicitly.
// Apply requires: --apply --confirm=UID1709-SEPTEMBER-2026-ENGAGEMENTS-4-10
const PERIOD = "2026-09";
const ENGAGEMENT_IDS = Object.freeze([4, 5, 6, 7, 8, 9, 10]);
const APPLY_CONFIRMATION = "UID1709-SEPTEMBER-2026-ENGAGEMENTS-4-10";
function parseArguments(argv) {
  let apply = false; let confirmation = ""; let applyCount = 0; let confirmationCount = 0;
  for (const arg of argv) {
    if (arg === "--apply") { apply = true; applyCount += 1; continue; }
    if (arg.startsWith("--confirm=")) { confirmation = arg.slice("--confirm=".length); confirmationCount += 1; continue; }
    throw new Error(`Unsupported argument: ${arg}`);
  }
  if (applyCount > 1 || confirmationCount > 1) throw new Error("Duplicate flags are not allowed.");
  if (!apply && confirmationCount) throw new Error("--confirm is valid only with --apply.");
  if (apply && confirmation !== APPLY_CONFIRMATION) {
    throw new Error(`Apply refused. Use exactly --apply --confirm=${APPLY_CONFIRMATION} after reviewing a dry-run.`);
  }
  return { apply };
}
let apply;
try { ({ apply } = parseArguments(process.argv.slice(2))); }
catch (error) { console.error(error.message); process.exit(2); }
const baseUrl = String(process.env.BACKFILL_APP_URL || "").replace(/\/+$/, "");
const email = String(process.env.BACKFILL_ADMIN_EMAIL || "");
const password = String(process.env.BACKFILL_ADMIN_PASSWORD || "");

if (!baseUrl || !email || !password) {
  console.error("BACKFILL_APP_URL, BACKFILL_ADMIN_EMAIL, and BACKFILL_ADMIN_PASSWORD are required. Values are never printed.");
  process.exit(2);
}
let parsedBase;
try { parsedBase = new URL(baseUrl); } catch { console.error("BACKFILL_APP_URL must be a valid URL."); process.exit(2); }
if (!["http:", "https:"].includes(parsedBase.protocol) || parsedBase.username || parsedBase.password) {
  console.error("BACKFILL_APP_URL must be an HTTP(S) application URL without embedded credentials.");
  process.exit(2);
}
let cookie = "";
async function call(method, route, body) {
  const response = await fetch(`${baseUrl}${route}`, {
    method,
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "error",
  });
  const setCookie = response.headers.get("set-cookie");
  if (setCookie) cookie = setCookie.split(";")[0];
  let payload = null;
  try { payload = await response.json(); } catch { /* status is reported without response internals */ }
  if (!response.ok) throw new Error(`${method} ${route} returned HTTP ${response.status}: ${String(payload?.error || "request failed")}`);
  return payload;
}

const signin = await call("POST", "/integrations/odoo/signin", { email, password });
if (!signin?.account || signin.account.roleKey !== "admin") throw new Error("The supplied account is not an Administrator.");
const me = await call("GET", "/integrations/odoo/me");
if (me?.account?.roleKey !== "admin") throw new Error("The authenticated session is not an Administrator session.");

const previews = [];
function exactLedger(mode, result) {
  const snapshot = mode === "dry-run" ? result.before : result.after;
  const ledger = result.ledger || {};
  return {
    mode,
    engagementId: Number(result.engagementId),
    period: PERIOD,
    project: ledger.project || snapshot?.project || { id: result.projectId || null, disposition: "unknown" },
    milestone: ledger.milestone || snapshot?.milestone || null,
    tasks: ledger.tasks || snapshot?.tasks || [],
    expected: ledger.expected || snapshot?.expected || [],
    missing: ledger.missing || snapshot?.missing || [],
    duplicate: ledger.duplicate || snapshot?.duplicates || [],
    unexpected: ledger.unexpected || snapshot?.unexpected || [],
    stateBefore: ledger.stateBefore || result.before?.state,
    finalState: ledger.finalState || snapshot?.state,
    metadata: ledger.metadata || null,
    planned: result.before?.planned || null,
  };
}
for (const engagementId of ENGAGEMENT_IDS) {
  const result = await call("POST", `/integrations/odoo/engagements/${engagementId}/materialize`, { period: PERIOD, dryRun: true });
  if (Number(result.engagementId) !== engagementId || result.before?.period !== PERIOD) throw new Error(`Unexpected preview identity for engagement ${engagementId}.`);
  previews.push(result);
  console.log(JSON.stringify(exactLedger("dry-run", result)));
}

if (!apply) {
  console.log(`UID 1709 dry-run complete: ${previews.length}/${ENGAGEMENT_IDS.length} engagements planned; no writes requested.`);
} else {
  for (const engagementId of ENGAGEMENT_IDS) {
    const result = await call("POST", `/integrations/odoo/engagements/${engagementId}/materialize`, { period: PERIOD, dryRun: false });
    console.log(JSON.stringify(exactLedger("apply", result)));
    if (result.after?.state !== "complete") throw new Error(`Engagement ${engagementId} did not reconcile to a complete batch.`);
  }

  for (const engagementId of ENGAGEMENT_IDS) {
    const verify = await call("POST", `/integrations/odoo/engagements/${engagementId}/materialize`, { period: PERIOD, dryRun: true });
    if (verify.before?.state !== "complete" || verify.before?.planned?.createProject || verify.before?.planned?.createMilestone || verify.before?.planned?.createTasks?.length) {
      throw new Error(`Post-apply idempotency verification failed for engagement ${engagementId}.`);
    }
  }
  console.log(`UID 1709 apply complete: ${ENGAGEMENT_IDS.length}/${ENGAGEMENT_IDS.length} engagements reconciled; verification plans zero additional writes.`);
}
