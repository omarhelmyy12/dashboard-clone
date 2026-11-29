// LIVE, READ-ONLY: the check for the supervised CRM handover session and for round 7's pre-deploy read.
//
// It answers what the app cannot answer about itself. The CRM's Odoo wrapper allows only search_read and read
// (server/index.js crmOdoo; server/crm-core.mjs), so fields_get and search_count cannot be run through the app;
// Workload never asks Odoo about a company whose Project Manager pool is empty; a finished handover answers
// "already" with no Odoo call, so the marker search cannot be re-run after creation; and the id of the crm.tag
// that a template save creates on 330b850 is never shown.
//
// Modes (docs/crm-first-handover-runbook.md names the step each one serves):
//   stores        --data-dir D --model M [--dormant-id N] [--test-token T] [--test-service S]
//                 file reads only; no credentials, no Odoo call. M must be a file named company-role-model.mjs
//                 (on the host, the DEPLOYED copy), imported to resolve each account's capabilities unfiltered.
//   before        --expect-db DB --company <firm key> --data-dir D --pm-account ID --test-token T
//                 --template-name S --client-name S --stage-name S
//   tag           --expect-db DB --template-name S [--since ISO]
//   after         --expect-db DB --data-dir D --backup-dir B --engagement E --test-token T --template-name S
//                 --since ISO [--partial]
//   after-removal --expect-db DB --data-dir D --engagement E --test-token T --template-name S --plan FILE
//                 (FILE is the cleanup tool's --plan-out)
//
// Configuration mirrors the app: the URL is ODOO_URL, else the app's fallback (server/index.js odooDefaults,
// built from server/scheduled-odoo-target.mjs); the secret is ODOO_PASSWORD or ODOO_API_KEY. ODOO_DB is REQUIRED
// and must equal --expect-db: the write gate reads the raw value, not the connection fallback
// (server/scheduled-odoo-target.mjs gatedOdooDatabase). The tool prints the effective host and db and which of
// the five setting names were present; never a value of the others.
//
// Safety, each held by code rather than by this comment:
//   - one rpc() gate allows only search, search_read, read, search_count and fields_get (plus common.version
//     and common.authenticate) and throws before the network on anything else;
//   - it refuses unless ODOO_DB equals --expect-db, before any network call;
//   - network text passes safeText (an allowlist of printable characters, after the secret's every
//     representation is scrubbed), behind the stdout/stderr credential guard of tools/live/live-readcheck.mjs,
//     extended to both secret names;
//   - it prints ids, counts, model names, the host and db, and the test names; never a person's name or email;
//   - it imports no file-writing API.
//
// Exit codes: 0 ok; 1 a FAIL row; 2 refused (or could not read); 3 the credential guard fired.
// Run on the host with node --env-file=<the service's .env> (Node 20.6+). It has no npm dependencies.
// Tested by docs/crm-handover-tools-matrix.mjs against a loopback mock; never run it in a sweep.
import { readFileSync, existsSync, readdirSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// ── kit: identical in both tools (docs/crm-handover-tools-matrix.mjs T11 compares the two copies) ─────────────
export const FALLBACK_ODOO_URL = "http://144.21.58.183:8069";
export const SETTING_NAMES = Object.freeze(["ODOO_URL", "ODOO_DB", "ODOO_USERNAME", "ODOO_PASSWORD", "ODOO_API_KEY"]);
export const READ_METHODS = Object.freeze(["search", "search_read", "read", "search_count", "fields_get"]);
export const COMMON_METHODS = Object.freeze(["version", "authenticate"]);
// The two firm keys, spelled in pieces so that neither firm name is a word in this file (identity leak rule).
export const FIRM_KEYS = Object.freeze([["KOZ", "MAN"], ["BENC", "HMARK"]].map((parts) => parts.join("").toLowerCase()));
export const ALL_RECORDS = Object.freeze({ active_test: false });
export class Refusal extends Error {}

export const positiveId = (v) => {
  const n = typeof v === "string" && /^[1-9]\d{0,15}$/.test(v) ? Number(v) : v;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};
export const m2oId = (v) => (Array.isArray(v) ? positiveId(v[0]) : positiveId(v));
export const idList = (v) => (Array.isArray(v) ? v.map((x) => m2oId(x)).filter(Boolean) : []);
export const uniqueIds = (list) => [...new Set(list.filter(Boolean))].sort((a, b) => a - b);
export const escapeLike = (s) => String(s).replace(/([\\%_])/g, "\\$1");
export const partnerMarker = (clientId) => `[[KZCRM|client:${clientId}]]`;
export const projectMarker = (engagementId, deliveryId) => `[[KZCRM|eng:${engagementId}|delivery:${deliveryId}]]`;
// Odoo stores datetimes as "YYYY-MM-DD HH:MM:SS" in UTC.
export const odooTime = (s) => (typeof s === "string" && /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}/.test(s)
  ? Date.parse(`${s.slice(0, 10)}T${s.slice(11, 19)}Z`) : NaN);
export const odooStamp = (ms) => new Date(ms).toISOString().slice(0, 19).replace("T", " ");
export function parseSince(value) {
  const ok = typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(value);
  const ms = ok ? Date.parse(value) : NaN;
  if (!Number.isFinite(ms)) throw new Refusal("--since must be an ISO time with its zone, for example the output of: date -u +%FT%TZ");
  return ms;
}

export function resolveOdooSettings(env) {
  const present = SETTING_NAMES.filter((name) => typeof env[name] === "string" && env[name] !== "");
  const url = String(env.ODOO_URL || FALLBACK_ODOO_URL).replace(/\/+$/, "");
  let host = null;
  try { const u = new URL(url); if (u.protocol === "http:" || u.protocol === "https:") host = u.host; } catch { host = null; }
  return {
    url, host, urlFrom: env.ODOO_URL ? "ODOO_URL" : "fallback", present,
    db: typeof env.ODOO_DB === "string" ? env.ODOO_DB : "",
    user: typeof env.ODOO_USERNAME === "string" ? env.ODOO_USERNAME : "",
    secret: env.ODOO_PASSWORD || env.ODOO_API_KEY || "",
  };
}
export function targetLine(settings, S, note) {
  return `[target] host=${settings.host ? S(settings.host, 80) : "(invalid)"} db=${settings.db ? S(settings.db, 60) : "(unset)"} `
    + `url-from=${settings.urlFrom} settings-present=${settings.present.join(",") || "none"} (${note})`;
}
export function requireOdooSettings(settings, expectDb) {
  if (!settings.host) throw new Refusal("the Odoo URL is not a valid http(s) URL");
  if (!settings.db) throw new Refusal("ODOO_DB is not set. It is required: the write gate reads the raw value, not the app's fallback");
  if (settings.db !== expectDb) throw new Refusal("ODOO_DB does not equal --expect-db; nothing was sent to Odoo");
  if (!settings.user) throw new Refusal("ODOO_USERNAME is not set");
  if (!settings.secret) throw new Refusal("neither ODOO_PASSWORD nor ODOO_API_KEY is set");
}
export function configuredCompanyId(env, firmKey) {
  const raw = env[`UID1723_${String(firmKey).toUpperCase()}_COMPANY_ID`];
  return typeof raw === "string" && /^[1-9]\d{0,15}$/.test(raw) ? Number(raw) : null;
}

// Every representation of BOTH secret names, so a re-encoded credential is still recognised (live-readcheck.mjs).
export function secretFormsOf(env) {
  const forms = new Set();
  for (const name of ["ODOO_PASSWORD", "ODOO_API_KEY"]) {
    const raw = typeof env[name] === "string" ? env[name] : "";
    if (!raw) continue;
    forms.add(raw);
    try { forms.add(JSON.stringify(raw).slice(1, -1)); } catch { /* not representable */ }
    try { forms.add(encodeURIComponent(raw)); } catch { /* not representable */ }
    try { forms.add(Buffer.from(raw, "utf8").toString("base64")); } catch { /* not representable */ }
    forms.add(raw.replace(/\\/g, "\\\\"));
  }
  return [...forms].filter((f) => f && f.length >= 4);
}
// Text that came from the network (or the command line) is scrubbed, then reduced to an allowlist of printable
// characters, before it is shown. The guard below is the backstop, not the filter.
export function makeSafeText(forms) {
  const scrub = (s) => { let out = String(s ?? ""); for (const f of forms) out = out.split(f).join("[REDACTED]"); return out; };
  return (s, max = 200) => scrub(s).replace(/[^\x20-\x7E]/g, ".").replace(/[^A-Za-z0-9 .,:;()\[\]\/_|-]/g, ".").slice(0, max);
}
export function installOutputGuard(forms) {
  for (const stream of ["stdout", "stderr"]) {
    const w = process[stream].write.bind(process[stream]);
    process[stream].write = (chunk, ...rest) => {
      const text = typeof chunk === "string" ? chunk : Buffer.isBuffer(chunk) ? chunk.toString("utf8") : String(chunk);
      if (forms.some((f) => text.includes(f))) {
        w(`\n[FATAL] a credential was about to be written to ${stream}; aborting instead. This is a bug in this tool:\n`
          + "        fix the leak path, never the guard.\n");
        process.exit(3);
      }
      return w(chunk, ...rest);
    };
  }
}

// THE ONLY NETWORK FUNCTION. The secret never leaves it inside an error: every failure is re-raised as a bare Error
// carrying a message constructed here (or Odoo's own message, which callers pass through safeText). Redirects are
// refused, so a server cannot forward the credential elsewhere.
export function makeTransport(baseUrl, { timeoutMs = 45000 } = {}) {
  const endpoint = `${baseUrl}/jsonrpc`;
  let seq = 0;
  return async function transport(service, method, args) {
    let res;
    try {
      res = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" }, redirect: "error", signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: { service, method, args }, id: ++seq }),
      });
    } catch (err) {
      const code = err?.name === "TimeoutError" ? "timeout" : String(err?.cause?.code || err?.cause?.message || err?.code || "error").slice(0, 80);
      throw new Error(`${service}.${method} transport failure: ${code}`);
    }
    if (!res.ok) throw new Error(`${service}.${method} transport failure: HTTP ${res.status}`);
    let data;
    try { data = await res.json(); } catch { throw new Error(`${service}.${method}: the answer was not JSON`); }
    if (data && data.error) throw new Error(String(data.error?.data?.message || data.error?.message || "Odoo error"));
    return data ? data.result : undefined;
  };
}
export function makeCommon(transport) {
  return (method, args) => {
    if (!COMMON_METHODS.includes(method)) throw new Error(`BLOCKED common.${method}`);
    return transport("common", method, args);
  };
}
export async function connect(settings, transport, S) {
  const common = makeCommon(transport);
  let version;
  try { version = await common("version", []); } catch (e) { throw new Refusal(`common.version failed: ${S(e.message)}`); }
  let uid;
  try { uid = await common("authenticate", [settings.db, settings.user, settings.secret, {}]); } catch (e) { throw new Refusal(`authentication failed: ${S(e.message)}`); }
  uid = positiveId(uid);
  if (!uid) throw new Refusal("authentication failed: check ODOO_USERNAME and the password or API key");
  return { uid, version: S(version?.server_version ?? "unknown", 40) };
}

export function parseArgs(argv, { values = [], booleans = [] } = {}) {
  const out = { positional: [], values: {}, flags: {} };
  for (let i = 0; i < argv.length; i += 1) {
    const a = String(argv[i]);
    if (!a.startsWith("--")) { out.positional.push(a); continue; }
    if (booleans.includes(a)) {
      if (out.flags[a]) throw new Refusal(`${a} is given twice`);
      out.flags[a] = true;
      continue;
    }
    if (values.includes(a)) {
      if (a in out.values) throw new Refusal(`${a} is given twice`);
      const v = argv[i + 1];
      if (v === undefined || String(v).startsWith("--")) throw new Refusal(`${a} needs a value`);
      out.values[a] = String(v);
      i += 1;
      continue;
    }
    throw new Refusal(`unknown option ${a}`);
  }
  return out;
}
export function readStore(dir, name) {
  const file = path.join(dir, name);
  if (!existsSync(file)) return { present: false, value: undefined };
  try { return { present: true, value: JSON.parse(readFileSync(file, "utf8")) }; } catch { return { present: true, malformed: true, value: undefined }; }
}
export function storeArray(dir, name, { required = false } = {}) {
  const s = readStore(dir, name);
  if (s.present && !s.malformed && Array.isArray(s.value)) return s.value;
  if (required) throw new Refusal(`${name} is ${s.present ? "malformed" : "missing"} in the data directory`);
  return [];
}
export function templateShape(templates, template) {
  const resolved = template && template.cloneOf ? templates.find((t) => t && t.name === template.cloneOf) || null : template;
  const stages = resolved && resolved.stages && typeof resolved.stages === "object" ? resolved.stages : {};
  return { stageNames: Object.keys(stages), taskCount: Object.values(stages).reduce((n, list) => n + (Array.isArray(list) ? list.length : 0), 0) };
}
// The handover's records, as the stores hold them. Refuses when the engagement is not there.
export function handoverRecords(dataDir, engagementId) {
  if (!existsSync(dataDir)) throw new Refusal("the data directory does not exist");
  const records = storeArray(dataDir, "crm-records.json", { required: true });
  const engagement = records.find((r) => r && r.kind === "engagement" && r.id === engagementId) || null;
  if (!engagement) throw new Refusal(`crm-records.json holds no engagement #${engagementId}`);
  const client = records.find((r) => r && r.kind === "client" && r.id === engagement.clientId) || null;
  const rows = storeArray(dataDir, "engagements.json", { required: true });
  const templates = storeArray(dataDir, "service-templates.json", { required: true });
  const handover = engagement.handover && typeof engagement.handover === "object" ? engagement.handover : {};
  const deliveryId = positiveId(handover.deliveryEngagementId);
  const row = deliveryId ? rows.find((r) => r && Number(r.id) === deliveryId) || null : null;
  const template = templates.find((t) => t && t.id === engagement.templateId) || null;
  return { records, engagement, client, handover, deliveryId, row, rows, templates, template };
}

// Records Odoo may make by itself around a project, its tasks or a contact. Reported, never graded as a failure
// when the integration user cannot read the model.
export const ODOO_MADE = Object.freeze([
  Object.freeze(["mail.message", "model", "res_id"]),
  Object.freeze(["mail.followers", "res_model", "res_id"]),
  Object.freeze(["mail.activity", "res_model", "res_id"]),
  Object.freeze(["ir.attachment", "res_model", "res_id"]),
]);
export async function odooMadeRecords(rpc, targets, S) {
  const found = []; const unreadable = [];
  for (const [model, modelField, idField] of ODOO_MADE) {
    for (const t of targets) {
      if (!t.ids.length) continue;
      try {
        const rows = await rpc(model, "search_read", [[[modelField, "=", t.model], [idField, "in", t.ids]]], { fields: ["id", idField], context: ALL_RECORDS });
        for (const r of Array.isArray(rows) ? rows : []) found.push({ model, id: positiveId(r.id), on: t.model, onId: positiveId(r[idField]) });
      } catch (e) { unreadable.push({ model, reason: S(e.message, 120) }); break; }
    }
  }
  return { found, unreadable };
}
// mail.alias and account.analytic.account linked from a project, where fields_get shows such a many2one field.
export async function linkedFromProjects(rpc, projectIds, S) {
  if (!projectIds.length) return { found: [], unreadable: [] };
  let fields;
  try { fields = await rpc("project.project", "fields_get", [], { attributes: ["type", "relation"] }); }
  catch (e) { return { found: [], unreadable: [{ model: "project.project (fields)", reason: S(e.message, 120) }] }; }
  const links = Object.entries(fields || {})
    .filter(([, f]) => f && f.type === "many2one" && ["mail.alias", "account.analytic.account"].includes(f.relation)).map(([n, f]) => [n, f.relation]);
  if (!links.length) return { found: [], unreadable: [] };
  const rows = await rpc("project.project", "search_read", [[["id", "in", projectIds]]], { fields: links.map(([n]) => n), context: ALL_RECORDS });
  const found = [];
  for (const r of Array.isArray(rows) ? rows : []) for (const [n, rel] of links) { const id = m2oId(r[n]); if (id) found.push({ model: rel, id, on: "project.project", onId: positiveId(r.id), field: n }); }
  return { found, unreadable: [] };
}

// Runs `run` when this file is the entry point: the guard first, then the tool, then a drained exit.
export async function runMain(run, moduleUrl) {
  let entry = ""; let self = moduleUrl;
  try { entry = process.argv[1] ? pathToFileURL(realpathSync(process.argv[1])).href : ""; } catch { entry = ""; }
  try { self = pathToFileURL(realpathSync(fileURLToPath(moduleUrl))).href; } catch { self = moduleUrl; }
  if (!entry || entry !== self) return;
  const forms = secretFormsOf(process.env);
  installOutputGuard(forms);
  const S = makeSafeText(forms);
  process.on("unhandledRejection", (e) => { console.error(`ERROR: ${S(e?.message || e)}`); process.exit(2); });
  process.on("uncaughtException", (e) => { console.error(`ERROR: ${S(e?.message || e)}`); process.exit(2); });
  const code = await run({ argv: process.argv.slice(2), env: process.env });
  await new Promise((resolve) => process.stdout.write("", resolve));
  await new Promise((resolve) => process.stderr.write("", resolve));
  // Exit by letting the event loop drain, not with process.exit(): on Windows, Node 24 aborts with a libuv assertion
  // (exit 0xC0000409) when process.exit() runs while fetch's idle keep-alive socket is open, which replaces the exit
  // code the runbook reads. Idle sockets and AbortSignal.timeout timers do not hold the loop; the unref'd timer is a
  // backstop that still exits with the same code if anything else ever does.
  process.exitCode = code;
  setTimeout(() => process.exit(code), 10000).unref();
}
// ── end kit ──────────────────────────────────────────────────────────────────────────────────────────────────

// The capability names and page keys round 7 retires (plan §1). Named here so the stores mode works against the
// deployed 330b850 model, which still knows them.
export const RETIRED_CAPABILITIES = Object.freeze(["viewCrm", "viewActivity", "viewLostClients", "addLead",
  "assignProjectManager", "assignClientHandler", "startAssignedProject"]);
export const RETIRED_PAGES = Object.freeze(["crm", "activity", "lost"]);
export const OLD_CRM_VIEW_KEYS = Object.freeze(["viewCrm", "viewActivity", "viewLostClients"]);
export const NEW_CRM_ENTRY_KEYS = Object.freeze(["crmPipeline", "crmHandover"]);
// The files the session is expected to change between the B2 backup and C1.
export const SESSION_CHANGED_STORES = Object.freeze(["crm-records.json", "crm-sequence.json", "engagements.json",
  "engagement-sequence.json", "service-templates.json", "audit-log.json"]);
// The fields the handover writes (and the ones it reads on res.users), with the loopback mock's types
// (docs/crm-r4-matrix.mjs MOCK_FIELDS). A missing field FAILs; a different type is reported.
export const HANDOVER_FIELDS = Object.freeze({
  "res.partner": { name: "char", is_company: "boolean", customer_rank: "integer", company_id: "many2one", comment: "html" },
  "project.project": { name: "char", partner_id: "many2one", user_id: "many2one", company_id: "many2one", date_start: "date",
    date: "date", allow_milestones: "boolean", description: "html" },
  "project.task.type": { name: "char", sequence: "integer", project_ids: "many2many" },
  "project.task": { name: "char", project_id: "many2one", priority: "selection", stage_id: "many2one", user_ids: "many2many",
    date_deadline: "date", allocated_hours: "float", description: "html", milestone_id: "many2one" },
  "project.milestone": { name: "char", project_id: "many2one", deadline: "date", sequence: "integer" },
  "res.users": { login: "char", company_id: "many2one", company_ids: "many2many", share: "boolean", active: "boolean" },
  "crm.tag": { name: "char" },
});
const AUTOMATIC_FIELDS = new Set(["id", "display_name", "create_uid", "create_date", "write_uid", "write_date", "__last_update"]);
export const CREATED_SINCE_MODELS = Object.freeze(["res.partner", "project.project", "project.task", "project.task.type",
  "project.milestone", "crm.tag", "mail.message", "mail.followers", "mail.activity", "mail.alias", "ir.attachment",
  "account.analytic.account"]);

// THE READ-ONLY GATE. Every model call funnels here; a method that is not a read never reaches the transport.
export function makeReadGate(transport, { db, uid, secret }) {
  return async function rpc(model, method, args = [], kwargs = {}) {
    if (!READ_METHODS.includes(method)) throw new Error(`BLOCKED non-read method: ${method}`);
    return transport("object", "execute_kw", [db, uid, secret, model, method, args, kwargs]);
  };
}

const FLAGS = {
  values: ["--data-dir", "--model", "--dormant-id", "--test-token", "--test-service", "--expect-db", "--company", "--pm-account",
    "--template-name", "--client-name", "--stage-name", "--since", "--backup-dir", "--engagement", "--plan"],
  booleans: ["--partial"],
};
const REQUIRED = {
  stores: ["--data-dir", "--model"],
  before: ["--expect-db", "--company", "--data-dir", "--pm-account", "--test-token", "--template-name", "--client-name", "--stage-name"],
  tag: ["--expect-db", "--template-name"],
  after: ["--expect-db", "--data-dir", "--backup-dir", "--engagement", "--test-token", "--template-name", "--since"],
  "after-removal": ["--expect-db", "--data-dir", "--engagement", "--test-token", "--template-name", "--plan"],
};

export async function run({ argv, env, transport = null, out = (line) => console.log(line) }) {
  const S = makeSafeText(secretFormsOf(env));
  const counts = { PASS: 0, FAIL: 0 };
  const line = (tag, label, detail) => out(`${tag.padEnd(5)} ${label}${detail !== undefined && detail !== "" ? `: ${detail}` : ""}`);
  const ctx = {
    env, S, out,
    pass: (label, detail) => { counts.PASS += 1; line("PASS", label, detail); },
    fail: (label, detail) => { counts.FAIL += 1; line("FAIL", label, detail); },
    grade: (ok, label, detail) => { counts[ok ? "PASS" : "FAIL"] += 1; line(ok ? "PASS" : "FAIL", label, detail); },
    info: (label, detail) => line("INFO", label, detail),
  };
  let mode = "";
  try {
    const parsed = parseArgs(argv, FLAGS);
    mode = parsed.positional[0] || "";
    if (parsed.positional.length !== 1 || !REQUIRED[mode]) throw new Refusal(`the first argument must be one mode of: ${Object.keys(REQUIRED).join(", ")}`);
    for (const flag of REQUIRED[mode]) if (!(flag in parsed.values)) throw new Refusal(`${mode} needs ${flag}`);
    if (parsed.flags["--partial"] && mode !== "after") throw new Refusal("--partial belongs to the after mode");
    ctx.a = parsed.values;
    ctx.partial = Boolean(parsed.flags["--partial"]);
    out(`[mode] ${mode}${ctx.partial ? " --partial" : ""} (read-only)`);
    if (mode === "stores") await storesMode(ctx);
    else {
      const settings = resolveOdooSettings(env);
      out(targetLine(settings, S, "read-only"));
      requireOdooSettings(settings, ctx.a["--expect-db"]);
      const t = transport || makeTransport(settings.url);
      const { uid, version } = await connect(settings, t, S);
      ctx.uid = uid;
      ctx.rpc = makeReadGate(t, { db: settings.db, uid, secret: settings.secret });
      ctx.info("Odoo", `version ${version}; integration uid ${uid}`);
      if (mode === "before") await beforeMode(ctx);
      else if (mode === "tag") await tagMode(ctx);
      else if (mode === "after") await afterMode(ctx);
      else await afterRemovalMode(ctx);
    }
  } catch (e) {
    if (e instanceof Refusal) { out(`REFUSED: ${e.message}`); return 2; }
    out(`COULD NOT READ: ${S(e?.message || e, 300)}`);
    return 2;
  }
  out(`RESULT: ${mode}${ctx.partial ? " --partial" : ""}: ${counts.PASS} PASS, ${counts.FAIL} FAIL`);
  return counts.FAIL ? 1 : 0;
}

const idsText = (ids) => `[${ids.join(", ")}]`;
const leadIdKind = (row) => (!("leadId" in row) ? "absent" : row.leadId === null ? "null"
  : (typeof row.leadId === "number" && Number.isFinite(row.leadId)) || (typeof row.leadId === "string" && /^\d+$/.test(row.leadId)) ? "number" : "other");
const flagOf = (b) => (b ? "yes" : "no");

// ── stores: file reads only ──────────────────────────────────────────────────────────────────────────────
async function storesMode(ctx) {
  const { a, S, out } = ctx;
  const D = path.resolve(a["--data-dir"]);
  if (!existsSync(D)) throw new Refusal("the data directory does not exist");
  const M = path.resolve(a["--model"]);
  if (path.basename(M) !== "company-role-model.mjs") throw new Refusal("--model must be a file named company-role-model.mjs");
  if (!existsSync(M)) throw new Refusal("the --model file does not exist");
  let model;
  try { model = await import(pathToFileURL(M).href); } catch (e) { throw new Refusal(`the model could not be imported: ${S(e.message)}`); }
  if (typeof model.resolveCapabilities !== "function") throw new Refusal("the model exports no resolveCapabilities");
  const token = a["--test-token"] ?? null;
  const service = a["--test-service"] ?? null;
  const dormant = a["--dormant-id"] !== undefined ? positiveId(a["--dormant-id"]) : null;
  if (a["--dormant-id"] !== undefined && !dormant) throw new Refusal("--dormant-id must be a positive account id");
  const put = (key, value) => out(`STORE ${key}: ${value}`);

  // engagements.json: per row, never the client name.
  const eng = readStore(D, "engagements.json");
  const rows = eng.present && !eng.malformed && Array.isArray(eng.value) ? eng.value : [];
  put("engagements", eng.present ? (eng.malformed || !Array.isArray(eng.value) ? "malformed" : `${rows.length} row(s)`) : "absent");
  for (const r of rows) {
    if (!r || typeof r !== "object") continue;
    out(`ROW engagement ${S(r.id, 12)}: leadId=${leadIdKind(r)} status=${S(r.status ?? "(none)", 24)} type=${S(r.type ?? "(none)", 24)} origin=${"origin" in r ? S(r.origin, 24) : "absent"}`);
  }
  const ids = (list) => uniqueIds(list.map((r) => positiveId(r.id)));
  put("engagements.numericLeadIdRows", idsText(ids(rows.filter((r) => r && leadIdKind(r) === "number"))));
  put("engagements.originCrmRows", idsText(ids(rows.filter((r) => r && r.origin === "crm"))));
  if (service !== null) put("engagements.testServiceRows", idsText(ids(rows.filter((r) => r && r.service === service))));

  // crm-workflows.json: the old CRM's workflow rows (read-only loader kept by round 7).
  const wf = readStore(D, "crm-workflows.json");
  const wfRows = wf.present && !wf.malformed && Array.isArray(wf.value) ? wf.value : [];
  put("crmWorkflows", wf.present ? (wf.malformed || !Array.isArray(wf.value) ? "malformed" : `present, ${wfRows.length} row(s)`) : "absent");
  if (wfRows.length) {
    const deliveryLeads = new Set(rows.filter((r) => r && leadIdKind(r) === "number").map((r) => Number(r.leadId)));
    const leadOf = (w) => positiveId(w?.leadId) || null;
    put("crmWorkflows.pendingOnboardingLeads", idsText(uniqueIds(wfRows.filter((w) => w && w.lifecycleStatus === "pending_onboarding").map(leadOf))));
    put("crmWorkflows.leadsWithDeliveryRow", idsText(uniqueIds(wfRows.map(leadOf).filter((id) => id && deliveryLeads.has(id)))));
    if (service !== null) {
      put("crmWorkflows.leadsNamingTestService", idsText(uniqueIds(wfRows.filter((w) => w && Object.values(w).some((v) => v === service)).map(leadOf))));
    }
  }

  // The two sequences and the recovery ledger.
  for (const [key, file] of [["engagementSequence", "engagement-sequence.json"], ["crmSequence", "crm-sequence.json"]]) {
    const s = readStore(D, file);
    put(key, !s.present ? "absent" : s.malformed || !s.value || typeof s.value !== "object" ? "malformed"
      : Number.isSafeInteger(s.value.highWater) ? `highWater=${s.value.highWater}` : "malformed");
  }
  const ledger = readStore(D, "engagement-project-recovery.json");
  put("recoveryLedger", !ledger.present ? "absent" : ledger.malformed || !Array.isArray(ledger.value) ? "malformed" : `${ledger.value.length} entr${ledger.value.length === 1 ? "y" : "ies"}`);
  const state = readStore(D, "engagement-project-recovery-state.json");
  put("recoveryState", !state.present ? "absent" : state.malformed || !state.value || typeof state.value !== "object" ? "malformed"
    : `initialized=${state.value.initialized === true} version=${S(state.value.version, 8)}`);

  // service-templates.json.
  const tpl = readStore(D, "service-templates.json");
  const templates = tpl.present && !tpl.malformed && Array.isArray(tpl.value) ? tpl.value : [];
  put("serviceTemplates", tpl.present ? (tpl.malformed || !Array.isArray(tpl.value) ? "malformed" : `${templates.length} template(s)`) : "absent");
  put("serviceTemplates.vatReturnIndex", String(templates.findIndex((t) => t && t.name === "VAT Return")));
  templates.forEach((t, index) => {
    const name = String(t?.name ?? "");
    const hasToken = token !== null && token !== "" && name.includes(token);
    const isService = service !== null && name === service;
    if (hasToken || isService) put("serviceTemplates.testName", `index=${index} archived=${t?.archived === true} containsToken=${flagOf(hasToken)} equalsService=${flagOf(isService)}`);
  });

  // crm-records.json: counts by kind, and every handover that is not finished.
  const cr = readStore(D, "crm-records.json");
  const records = cr.present && !cr.malformed && Array.isArray(cr.value) ? cr.value : [];
  const kinds = {};
  for (const r of records) { const k = typeof r?.kind === "string" ? S(r.kind, 24) : "(none)"; kinds[k] = (kinds[k] || 0) + 1; }
  put("crmRecords", cr.present ? (cr.malformed || !Array.isArray(cr.value) ? "malformed" : Object.entries(kinds).map(([k, n]) => `${k}=${n}`).join(" ") || "empty") : "absent");
  for (const r of records) {
    const h = r && r.kind === "engagement" && r.handover && typeof r.handover === "object" ? r.handover : null;
    if (h && !["created", "already_existed"].includes(h.state)) put("crmRecords.unfinishedHandover", `engagement=${S(r.id, 12)} state=${S(h.state, 24)}`);
  }

  // automations.json: the enabled rules.
  const au = readStore(D, "automations.json");
  const rules = au.present && !au.malformed && Array.isArray(au.value) ? au.value : [];
  put("automations.enabled", `[${rules.filter((r) => r && r.enabled === true).map((r) => S(r.id, 40)).join(", ")}]`);

  // roles.json and accounts.json against the retired names.
  const roles = storeArray(D, "roles.json");
  const keysOf = (list) => `[${list.map((r) => S(r.key, 40)).join(", ")}]`;
  put("roles.listingRetiredPages", keysOf(roles.filter((r) => r && Array.isArray(r.allowedPages) && r.allowedPages.some((p) => RETIRED_PAGES.includes(p)))));
  put("roles.listingRetiredActions", keysOf(roles.filter((r) => r && Array.isArray(r.actions) && r.actions.some((x) => RETIRED_CAPABILITIES.includes(x)))));
  const accounts = storeArray(D, "accounts.json");
  const names = (acc) => [...(Array.isArray(acc?.capabilities) ? acc.capabilities : []),
    ...(Array.isArray(acc?.capabilityOverrides?.allow) ? acc.capabilityOverrides.allow : []),
    ...(Array.isArray(acc?.capabilityOverrides?.deny) ? acc.capabilityOverrides.deny : [])];
  put("accounts.namingRetiredCapability", idsText(uniqueIds(accounts.filter((acc) => names(acc).some((x) => RETIRED_CAPABILITIES.includes(x))).map((acc) => positiveId(acc?.id)))));
  const oldOnly = [];
  for (const acc of accounts) {
    let caps;
    try { caps = model.resolveCapabilities(acc, roles); } catch (e) { throw new Refusal(`the model could not resolve account ${S(acc?.id, 12)}: ${S(e.message)}`); }
    const list = Array.isArray(caps) ? caps : [];
    if (list.some((k) => OLD_CRM_VIEW_KEYS.includes(k)) && !list.some((k) => NEW_CRM_ENTRY_KEYS.includes(k))) oldOnly.push(positiveId(acc?.id));
  }
  put("accounts.oldCrmWithoutNewKeys", idsText(uniqueIds(oldOnly)));
  if (dormant) {
    const acc = accounts.find((x) => x && Number(x.id) === dormant);
    put(`account.${dormant}`, acc ? `status=${S(acc.status ?? "(none)", 24)} roleKey=${S(acc.roleKey ?? "(none)", 40)} company=${flagOf(positiveId(acc.companyId))}` : "absent");
  }
  out("STORES: read only; nothing was written.");
}

// ── before: Go 1, R5 ─────────────────────────────────────────────────────────────────────────────────────
async function beforeMode(ctx) {
  const { a, env, S, rpc, uid, grade, info } = ctx;
  const firm = String(a["--company"]).toLowerCase();
  if (!FIRM_KEYS.includes(firm)) throw new Refusal(`--company must be one of the two firm keys (${FIRM_KEYS.join(", ")})`);
  const K = configuredCompanyId(env, firm);
  const otherFirm = FIRM_KEYS.find((k) => k !== firm);
  const other = configuredCompanyId(env, otherFirm);
  if (!K) throw new Refusal("the company pair is not configured in this environment (UID1723_*_COMPANY_ID)");
  const D = path.resolve(a["--data-dir"]);
  if (!existsSync(D)) throw new Refusal("the data directory does not exist");
  const pmId = positiveId(a["--pm-account"]);
  if (!pmId) throw new Refusal("--pm-account must be a positive account id");
  const T = a["--test-token"]; const tplName = a["--template-name"]; const clientName = a["--client-name"]; const stageName = a["--stage-name"];

  // Q83: the integration user's companies.
  const [me] = await rpc("res.users", "read", [[uid]], { fields: ["company_id", "company_ids", "share"] });
  const companies = idList(me?.company_ids);
  grade(companies.includes(K), `the integration user's company_ids hold the ${firm} company id ${K}`);
  info(`the integration user's company_ids hold the ${otherFirm} company id ${other ?? "(not configured)"}`, other ? flagOf(companies.includes(other)) : "not asked");
  info("the integration user is a share user", flagOf(me?.share === true));

  // fields_get against the fields the handover writes.
  for (const [model, want] of Object.entries(HANDOVER_FIELDS)) {
    const got = await rpc(model, "fields_get", [], { attributes: ["type", "relation", "required", "store"] });
    const missing = Object.keys(want).filter((f) => !got || !got[f]);
    grade(missing.length === 0, `${model}: every field the handover uses exists`, missing.length ? `missing ${missing.join(", ")}` : `${Object.keys(want).length} field(s)`);
    const differ = Object.entries(want).filter(([f, type]) => got && got[f] && got[f].type !== type).map(([f, type]) => `${f} ${type}->${S(got[f].type, 20)}`);
    if (differ.length) info(`${model}: type differs from the loopback mock`, differ.join(", "));
    const requiredNotSent = Object.entries(got || {}).filter(([f, d]) => d && d.required === true && d.store !== false && !(f in want) && !AUTOMATIC_FIELDS.has(f)).map(([f]) => S(f, 40));
    if (requiredNotSent.length) info(`${model}: required fields the handover does not send (Odoo defaults fill them, or the create fails)`, requiredNotSent.join(", "));
  }

  // The markers, archived included.
  const partnersMarked = await rpc("res.partner", "search_count", [[["comment", "like", "[[KZCRM|"]]], { context: ALL_RECORDS });
  grade(partnersMarked === 0, "res.partner comment carrying [[KZCRM| (archived included)", String(partnersMarked));
  const projectsMarked = await rpc("project.project", "search_count", [[["description", "like", "[[KZCRM|"]]], { context: ALL_RECORDS });
  grade(projectsMarked === 0, "project.project description carrying [[KZCRM| (archived included)", String(projectsMarked));

  // The test names are free (archived included).
  const count = (model, domain) => rpc(model, "search_count", [domain], { context: ALL_RECORDS });
  const free = async (label, model, domain) => { const n = await count(model, domain); grade(n === 0, `${label} is free`, `${n} match(es)`); };
  await free("the client name in res.partner (=ilike)", "res.partner", [["name", "=ilike", escapeLike(clientName)]]);
  await free("the test token in res.partner names (ilike)", "res.partner", [["name", "ilike", escapeLike(T)]]);
  await free("the project name in project.project (=ilike)", "project.project", [["name", "=ilike", escapeLike(`${clientName} — ${tplName}`)]]);
  await free("the test token in project.project names (ilike)", "project.project", [["name", "ilike", escapeLike(T)]]);
  await free("the stage name in project.task.type (=ilike)", "project.task.type", [["name", "=ilike", escapeLike(stageName)]]);
  await free("the template name as a crm.tag (exact)", "crm.tag", [["name", "=", tplName]]);
  await containment(ctx, tplName, true);

  // The Project Manager's Odoo user, by email login only. The email is read here and never printed.
  const accounts = storeArray(D, "accounts.json", { required: true });
  const pm = accounts.find((x) => x && Number(x.id) === pmId) || null;
  if (!pm) ctx.fail(`Project Manager account #${pmId}`, "not in accounts.json");
  else {
    info(`Project Manager account #${pmId}`, `status=${S(pm.status ?? "(none)", 24)} in the ${firm} company: ${flagOf(Number(pm.companyId) === K)}`);
    const link = await odooUserByEmail(rpc, pm);
    grade(link.activeExact.length === 1 && link.activeExact[0].companies.includes(K), `Project Manager account #${pmId}: exactly one active, non-share Odoo user by email login, in company ${K}`,
      `${link.exact.length} exact login match(es), ${link.activeExact.length} active${link.activeExact.length === 1 ? `; uid ${link.activeExact[0].id}` : ""}`);
  }

  // The stages of the seven VAT projects: how many projects each is linked to.
  const legacy = storeArray(D, "engagements.json", { required: true }).filter((r) => r && !("origin" in r) && positiveId(r.projectId));
  const projectIds = uniqueIds(legacy.map((r) => positiveId(r.projectId)));
  info("legacy delivery rows with a project", `${legacy.length} row(s), projects ${idsText(projectIds)}`);
  const projectFields = await rpc("project.project", "fields_get", [], { attributes: ["type", "relation"] });
  if (!projectFields || !projectFields.type_ids) info("stages of the legacy projects", "project.project has no type_ids field; not read");
  else if (projectIds.length) {
    const projects = await rpc("project.project", "search_read", [[["id", "in", projectIds]]], { fields: ["type_ids"], context: ALL_RECORDS });
    const stageIds = uniqueIds((Array.isArray(projects) ? projects : []).flatMap((p) => idList(p.type_ids)));
    const stages = stageIds.length ? await rpc("project.task.type", "search_read", [[["id", "in", stageIds]]], { fields: ["project_ids"], context: ALL_RECORDS }) : [];
    for (const s of Array.isArray(stages) ? stages : []) info(`stage ${positiveId(s.id)}`, `linked to ${idList(s.project_ids).length} project(s)`);
    info("stages of the legacy projects linked to more than one project", String((Array.isArray(stages) ? stages : []).filter((s) => idList(s.project_ids).length > 1).length));
  }

  // Q2: the old CRM's records in Odoo, counted and left alone.
  for (const [model, kwargs] of [["crm.lead", { context: ALL_RECORDS }], ["crm.tag", {}]]) {
    try { info(`${model} count`, String(await rpc(model, "search_count", [[]], kwargs))); }
    catch (e) { info(`${model} count`, `unreadable (${S(e.message, 120)})`); }
  }
}

// The old CRM's rule (server/index.js findMatchingTemplate at 330b850): a tag reaches a template when either
// lower-cased name contains the other. Lists every crm.tag that collides with the template name.
async function containment(ctx, tplName, graded) {
  const { rpc, grade, info } = ctx;
  const tags = await rpc("crm.tag", "search_read", [[]], { fields: ["id", "name"], limit: 20000, context: ALL_RECORDS });
  const list = Array.isArray(tags) ? tags : [];
  const n = String(tplName).toLowerCase().trim();
  const hits = uniqueIds(list.filter((t) => { const x = String(t?.name ?? "").toLowerCase().trim(); return x === n || x.includes(n) || n.includes(x); }).map((t) => positiveId(t.id)));
  const detail = `${hits.length} tag(s) ${idsText(hits)} of ${list.length} read${list.length >= 20000 ? " (the read hit its limit)" : ""}`;
  if (graded) grade(hits.length === 0 && list.length < 20000, "no crm.tag name is contained in the template name or contains it", detail);
  else info("crm.tag names contained in the template name or containing it", detail);
}

async function odooUserByEmail(rpc, account) {
  const email = String(account?.email || "").trim().toLowerCase();
  if (!email) return { exact: [], activeExact: [] };
  const rows = await rpc("res.users", "search_read", [[["login", "=ilike", escapeLike(email)], ["share", "=", false]]],
    { fields: ["id", "login", "company_ids", "active"], limit: 5, context: ALL_RECORDS });
  const exact = (Array.isArray(rows) ? rows : []).filter((r) => String(r?.login || "").trim().toLowerCase() === email)
    .map((r) => ({ id: positiveId(r.id), active: r.active !== false, companies: idList(r.company_ids) }));
  return { exact, activeExact: exact.filter((r) => r.active) };
}

// ── tag: B3a and L3 ──────────────────────────────────────────────────────────────────────────────────────
async function tagMode(ctx) {
  const { a, rpc, uid, info, S } = ctx;
  const tplName = a["--template-name"];
  const since = a["--since"] !== undefined ? parseSince(a["--since"]) : null;
  const tags = await rpc("crm.tag", "search_read", [[["name", "=", tplName]]], { fields: ["id", "create_uid", "create_date"], context: ALL_RECORDS });
  const list = Array.isArray(tags) ? tags : [];
  info("crm.tag named exactly the template name", `${list.length} tag(s)`);
  for (const t of list) {
    const id = positiveId(t.id);
    const leads = await rpc("crm.lead", "search_count", [[["tag_ids", "in", [id]]]], { context: ALL_RECORDS });
    const created = odooTime(t.create_date);
    const byIntegration = m2oId(t.create_uid) === uid;
    info(`crm.tag ${id}`, `created ${S(t.create_date, 19)} by the integration user: ${flagOf(byIntegration)}; `
      + `${since === null ? "no --since given" : `created at or after --since: ${flagOf(Number.isFinite(created) && created >= since)}`}; used by ${leads} crm.lead(s), archived included`);
  }
  await containment(ctx, tplName, false);
}

// ── after: C1 ────────────────────────────────────────────────────────────────────────────────────────────
async function afterMode(ctx) {
  const { a, env, S, rpc, uid, grade, info } = ctx;
  const D = path.resolve(a["--data-dir"]);
  const B = path.resolve(a["--backup-dir"]);
  if (!existsSync(B)) throw new Refusal("the backup directory does not exist");
  const E = positiveId(a["--engagement"]);
  if (!E) throw new Refusal("--engagement must be a positive id");
  const T = a["--test-token"]; const tplName = a["--template-name"];
  const since = parseSince(a["--since"]);
  const h = handoverRecords(D, E);
  const { engagement: e, client, handover, row } = h;
  const K = positiveId(e.companyId);
  const configuredK = configuredCompanyId(env, FIRM_KEYS[0]);
  grade(K !== null && K === configuredK, `engagement #${E} is in the ${FIRM_KEYS[0]} company`, `company ${K ?? "(none)"}, configured ${configuredK ?? "(not configured)"}`);
  grade(Boolean(h.template) && h.template.name === tplName, `engagement #${E}'s template is the test template`);
  const shape = templateShape(h.templates, h.template);

  // The seven VAT rows first: on every path they must equal the backup.
  legacyRowsCheck(ctx, D, B);

  const clientId = positiveId(e.clientId);
  const partnerIds = uniqueIds([positiveId(handover.odooPartnerId), positiveId(client?.odooPartnerId), positiveId(row?.clientId)]);
  const projectIds = uniqueIds([positiveId(handover.odooProjectId), positiveId(row?.projectId)]);
  const pMarker = clientId ? partnerMarker(clientId) : null;
  const jMarker = h.deliveryId ? projectMarker(E, h.deliveryId) : null;
  const byPartnerMarker = pMarker ? await rpc("res.partner", "search_read", [[["comment", "like", pMarker], ["company_id", "=", K], ["active", "in", [true, false]]]], { fields: ["id"], context: ALL_RECORDS }) : [];
  const byProjectMarker = jMarker ? await rpc("project.project", "search_read", [[["description", "like", jMarker], ["company_id", "=", K], ["active", "in", [true, false]]]], { fields: ["id"], context: ALL_RECORDS }) : [];
  const partnerMarked = uniqueIds(byPartnerMarker.map((r) => positiveId(r.id)));
  const projectMarked = uniqueIds(byProjectMarker.map((r) => positiveId(r.id)));
  info("contacts by recorded id", idsText(partnerIds));
  info("contacts by marker", pMarker ? idsText(partnerMarked) : "no client id");
  info("projects by recorded id", idsText(projectIds));
  info("projects by marker", jMarker ? idsText(projectMarked) : "no delivery row recorded");

  if (ctx.partial) {
    await partialIdentity(ctx, { K, T, since, partnerIds: uniqueIds([...partnerIds, ...partnerMarked]), projectIds: uniqueIds([...projectIds, ...projectMarked]) });
  } else {
    await createdChecks(ctx, { h, K, T, E, shape, partnerMarked, projectMarked, pMarker, jMarker, D, B });
  }

  // Records Odoo made by itself, and everything the integration user created since --since. Reported only.
  const allProjects = uniqueIds([...projectIds, ...projectMarked]);
  const tasks = allProjects.length ? await rpc("project.task", "search_read", [[["project_id", "in", allProjects]]], { fields: ["id"], context: ALL_RECORDS }) : [];
  const taskIds = uniqueIds((Array.isArray(tasks) ? tasks : []).map((t) => positiveId(t.id)));
  await reportOdooMade(ctx, [{ model: "project.project", ids: allProjects }, { model: "project.task", ids: taskIds },
    { model: "res.partner", ids: uniqueIds([...partnerIds, ...partnerMarked]) }], allProjects);
  for (const model of CREATED_SINCE_MODELS) {
    try {
      const rows = await rpc(model, "search_read", [[["create_uid", "=", uid], ["create_date", ">=", odooStamp(since)]]], { fields: ["id"], limit: 500, context: ALL_RECORDS });
      const list = uniqueIds((Array.isArray(rows) ? rows : []).map((r) => positiveId(r.id)));
      info(`created by the integration user since --since: ${model}`, `${list.length} ${idsText(list)}`);
    } catch (err) { info(`created by the integration user since --since: ${model}`, `unreadable (${S(err.message, 120)})`); }
  }
  if (!ctx.partial) info("Workload", "check in the app that the Project Manager owns one more project");
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
  return JSON.stringify(value ?? null);
}
// Every delivery row the backup holds that the handover did not write (no origin "crm") must be canonical-equal
// in the live store: the seven VAT clients are untouched.
function legacyRowsCheck(ctx, D, B) {
  const before = readStore(B, "engagements.json");
  if (!before.present || before.malformed || !Array.isArray(before.value)) { ctx.fail("legacy delivery rows equal the backup", "the backup's engagements.json is missing or malformed"); return; }
  const now = storeArray(D, "engagements.json", { required: true });
  const legacy = before.value.filter((r) => r && r.origin !== "crm");
  const differ = [];
  for (const r of legacy) {
    const live = now.find((x) => x && Number(x.id) === Number(r.id));
    if (!live || canonical(live) !== canonical(r)) differ.push(positiveId(r.id) ?? "?");
  }
  ctx.grade(legacy.length > 0 && differ.length === 0, "legacy delivery rows equal the backup (canonical)",
    differ.length ? `differ: ${idsText(differ)}` : `${legacy.length} row(s) ${idsText(uniqueIds(legacy.map((r) => positiveId(r.id))))}`);
}

async function reportOdooMade(ctx, targets, projectIds) {
  const { rpc, S, info } = ctx;
  const made = await odooMadeRecords(rpc, targets, S);
  const linked = await linkedFromProjects(rpc, projectIds, S);
  const byModel = {};
  for (const r of [...made.found, ...linked.found]) (byModel[r.model] ||= []).push(`${r.id} on ${r.on} ${r.onId}`);
  for (const [model, list] of Object.entries(byModel)) info(`Odoo-made ${model}`, list.join("; "));
  if (!Object.keys(byModel).length) info("Odoo-made records", "none found");
  for (const u of [...made.unreadable, ...linked.unreadable]) info(`Odoo-made ${u.model}`, `unreadable (${u.reason})`);
  return { made, linked };
}

async function createdChecks(ctx, { h, K, T, E, shape, partnerMarked, projectMarked, pMarker, jMarker, D, B }) {
  const { rpc, uid, S, grade, info } = ctx;
  const { engagement: e, client, handover, row } = h;
  const P = positiveId(handover.odooProjectId); const Q = positiveId(handover.odooPartnerId); const Dn = h.deliveryId;
  // Engagement E.
  grade(e.state === "active" && e.sale?.type === "one_time", `engagement #${E} is active and one-time`, `state=${S(e.state, 20)} type=${S(e.sale?.type, 20)}`);
  grade(handover.state === "created", `engagement #${E}'s handover is created`, `state=${S(handover.state, 24)}`);
  grade(Boolean(P && Q && Dn), "the handover records its project, contact and delivery row", `project ${P ?? "-"}, contact ${Q ?? "-"}, delivery row ${Dn ?? "-"}`);
  grade(handover.intent === null, "the handover's intent is null");
  const tasksOut = handover.outcome?.tasks || {};
  grade(tasksOut.created === shape.taskCount && tasksOut.expected === shape.taskCount && shape.taskCount > 0, "tasks created = expected = the template's task count",
    `created ${S(tasksOut.created, 8)}, expected ${S(tasksOut.expected, 8)}, template ${shape.taskCount}`);
  grade(Array.isArray(handover.outcome?.skippedAssignees) && handover.outcome.skippedAssignees.length === 0, "no assignee was skipped");
  grade(handover.outcome?.notified === "suppressed", "the Project Manager notification was suppressed", S(handover.outcome?.notified ?? "(none)", 24));
  // Client C.
  grade(Boolean(client) && positiveId(client.odooPartnerId) === Q, `client #${positiveId(e.clientId)} is linked to contact ${Q ?? "-"}`);
  // Delivery row D.
  if (!row) grade(false, `delivery row #${Dn ?? "-"} exists in engagements.json`);
  else {
    const want = { origin: "crm", crmEngagementId: E, clientId: Q, companyId: K, projectManagerAccountId: positiveId(handover.projectManagerAccountId),
      type: "one_time", status: "active", projectId: P, projectMarker: Dn ? projectMarker(E, Dn) : null };
    const bad = Object.entries(want).filter(([k, v]) => row[k] !== v).map(([k]) => k);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(row.startDate)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(row.endDate))) bad.push("startDate/endDate");
    if ("leadId" in row) bad.push("leadId (the key must be absent)");
    grade(bad.length === 0, `delivery row #${Dn}: origin, engagement, contact, company, Project Manager account, one-time, active, project, marker, dates, no leadId`, bad.length ? `wrong: ${bad.join(", ")}` : "");
  }
  // The Project Manager's uid, by email login, as the app links it.
  const accounts = storeArray(D, "accounts.json");
  const pm = accounts.find((x) => x && Number(x.id) === positiveId(row?.projectManagerAccountId)) || null;
  const link = pm ? await odooUserByEmail(rpc, pm) : { activeExact: [] };
  const pmUid = link.activeExact.length === 1 ? link.activeExact[0].id : null;
  grade(Boolean(pmUid) && positiveId(row?.managerId) === pmUid, "the delivery row's managerId is the Project Manager's Odoo user (by email login)", `uid ${pmUid ?? "not linked"}`);
  // The stores.
  const seq = readStore(D, "engagement-sequence.json");
  grade(Boolean(Dn) && seq.value?.highWater === Dn, "engagement-sequence.json highWater is the delivery row id", S(seq.value?.highWater ?? "(none)", 12));
  const ledger = readStore(D, "engagement-project-recovery.json");
  grade(Array.isArray(ledger.value) && ledger.value.length === 0, "the recovery ledger is []");
  const phases = readStore(D, "stage-phases.json");
  const pins = phases.value && typeof phases.value === "object" ? Object.values(phases.value).filter((p) => p && Number(p.projectId) === P).length : 0;
  grade(pins === 0, `no stage-phase pin for project ${P ?? "-"}`, String(pins));
  const changed = changedStores(D, B);
  const unexpected = changed.filter((n) => !SESSION_CHANGED_STORES.includes(n));
  grade(unexpected.length === 0, "only the expected stores changed since the backup", `changed: ${changed.map((n) => S(n, 60)).join(", ") || "none"}${unexpected.length ? `; unexpected: ${unexpected.map((n) => S(n, 60)).join(", ")}` : ""}`);
  // The audit entries.
  const audit = storeArray(D, "audit-log.json");
  const crmText = audit.filter((x) => x && x.category === "crm").map((x) => String(x.message || ""));
  const mentions = (re) => crmText.some((m) => re.test(m));
  const O = positiveId(e.opportunityId); const C = positiveId(e.clientId);
  const missing = [[`client #${C}`, new RegExp(`client #${C}(?!\\d)`)], [`opportunity #${O}`, new RegExp(`opportunity #${O}(?!\\d)`)],
    [`engagement #${E}`, new RegExp(`engagement #${E}(?!\\d)`)], [`delivery row #${Dn}`, new RegExp(`delivery row #${Dn}(?!\\d)`)]].filter(([, re]) => !mentions(re)).map(([l]) => l);
  const serviceEntry = audit.some((x) => x && String(x.message || "").startsWith(`created service "${h.template?.name}"`));
  grade(missing.length === 0 && serviceEntry, "the audit log holds the crm entries for the client, opportunity, engagement and delivery row, and the service entry",
    [missing.length ? `missing ${missing.join(", ")}` : "", serviceEntry ? "" : "no created-service entry"].filter(Boolean).join("; "));

  // Odoo: the project, by id.
  const [p] = P ? await rpc("project.project", "search_read", [[["id", "=", P]]],
    { fields: ["id", "name", "company_id", "partner_id", "user_id", "date_start", "date", "active", "allow_milestones", "description"], context: ALL_RECORDS }) : [];
  if (!p) grade(false, `project ${P ?? "-"} exists`);
  else {
    const bad = [];
    if (!row || p.name !== `${row.clientName} — ${row.service}` || !String(p.name).includes(T)) bad.push("name");
    if (m2oId(p.company_id) !== K) bad.push("company");
    if (m2oId(p.partner_id) !== Q) bad.push("partner");
    if (!pmUid || m2oId(p.user_id) !== pmUid) bad.push("user_id");
    if (!row || String(p.date_start).slice(0, 10) !== row.startDate || String(p.date).slice(0, 10) !== row.endDate) bad.push("dates");
    if (p.active !== true) bad.push("active");
    if (p.allow_milestones !== false) bad.push("allow_milestones");
    if (!jMarker || !String(p.description || "").includes(jMarker)) bad.push("marker in the description");
    grade(bad.length === 0, `project ${P}: name, company, contact, owner, dates, active, no milestones, marker`, bad.length ? `wrong: ${bad.join(", ")}` : "");
    info(`project ${P}: the stored description`, S(p.description, 160));
  }
  // The marker searches (the retry path's guarantee).
  grade(projectMarked.length === 1 && projectMarked[0] === P, "the project marker search returns exactly the project", idsText(projectMarked));
  grade(partnerMarked.length === 1 && partnerMarked[0] === Q, "the contact marker search returns exactly the contact", idsText(partnerMarked));
  // The contact.
  const [q] = Q ? await rpc("res.partner", "search_read", [[["id", "=", Q]]], { fields: ["id", "is_company", "company_id", "customer_rank", "active", "comment"], context: ALL_RECORDS }) : [];
  if (!q) grade(false, `contact ${Q ?? "-"} exists`);
  else {
    const bad = [];
    if (q.is_company !== true) bad.push("is_company");
    if (m2oId(q.company_id) !== K) bad.push("company");
    if (q.customer_rank !== 1) bad.push("customer_rank");
    if (q.active !== true) bad.push("active");
    if (!pMarker || !String(q.comment || "").includes(pMarker)) bad.push("marker in the comment");
    grade(bad.length === 0, `contact ${Q}: a company, in the company, customer_rank 1, active, marker`, bad.length ? `wrong: ${bad.join(", ")}` : "");
    info(`contact ${Q}: the stored comment`, S(q.comment, 160));
  }
  // Tasks, stages and milestones of the project.
  const tasks = P ? await rpc("project.task", "search_read", [[["project_id", "=", P]]], { fields: ["id", "name", "user_ids", "date_deadline"], context: ALL_RECORDS }) : [];
  const taskList = Array.isArray(tasks) ? tasks : [];
  const inTerm = (t) => row && String(t.date_deadline || "").slice(0, 10) >= row.startDate && String(t.date_deadline || "").slice(0, 10) <= row.endDate;
  grade(taskList.length === shape.taskCount && taskList.every((t) => String(t.name || "").includes(T) && idList(t.user_ids).length === 0 && inTerm(t)),
    `tasks of project ${P ?? "-"}: the template's count, the token in each name, no assignee, deadlines inside the term`,
    `${taskList.length} task(s) ${idsText(uniqueIds(taskList.map((t) => positiveId(t.id))))}`);
  const stages = P ? await rpc("project.task.type", "search_read", [[["project_ids", "in", [P]]]], { fields: ["id", "project_ids", "create_uid"], context: ALL_RECORDS }) : [];
  const stageList = Array.isArray(stages) ? stages : [];
  grade(stageList.length === shape.stageNames.length && stageList.every((s) => { const l = idList(s.project_ids); return l.length === 1 && l[0] === P && m2oId(s.create_uid) === uid; }),
    `stages of project ${P ?? "-"}: the template's count, each linked to the project alone, made by the integration user`,
    `${stageList.length} stage(s) ${idsText(uniqueIds(stageList.map((s) => positiveId(s.id))))}`);
  const milestones = P ? await rpc("project.milestone", "search_count", [[["project_id", "=", P]]], { context: ALL_RECORDS }) : 0;
  grade(milestones === 0, `milestones of project ${P ?? "-"}`, String(milestones));
  // Global.
  const partnersMarked = await rpc("res.partner", "search_count", [[["comment", "like", "[[KZCRM|"]]], { context: ALL_RECORDS });
  const projectsAll = await rpc("project.project", "search_count", [[["description", "like", "[[KZCRM|"]]], { context: ALL_RECORDS });
  grade(partnersMarked === 1 && projectsAll === 1, "one contact and one project carry [[KZCRM| (archived included)", `contacts ${partnersMarked}, projects ${projectsAll}`);
  const tagCount = await rpc("crm.tag", "search_count", [[["name", "=", h.template?.name ?? ""]]], { context: ALL_RECORDS });
  grade(tagCount === 0, "no crm.tag is named the template name", String(tagCount));
}

function changedStores(D, B) {
  const list = (dir) => readdirSync(dir, { withFileTypes: true }).filter((d) => d.isFile() && d.name.endsWith(".json")).map((d) => d.name);
  const names = [...new Set([...list(D), ...list(B)])].sort();
  return names.filter((n) => {
    const a = existsSync(path.join(D, n)) ? readFileSync(path.join(D, n)) : null;
    const b = existsSync(path.join(B, n)) ? readFileSync(path.join(B, n)) : null;
    return !a || !b || !a.equals(b);
  });
}

// --partial: what exists, by recorded id and by marker, graded on identity only.
async function partialIdentity(ctx, { K, T, since, partnerIds, projectIds }) {
  const { rpc, uid, grade, info } = ctx;
  const identity = (model, r, { company = true } = {}) => {
    const bad = [];
    if (!String(r.name || "").includes(T)) bad.push("token not in the name");
    if (m2oId(r.create_uid) !== uid) bad.push("not made by the integration user");
    const t = odooTime(r.create_date);
    if (!Number.isFinite(t) || t < since) bad.push("made before --since");
    if (company && m2oId(r.company_id) !== K) bad.push("another company");
    grade(bad.length === 0, `${model} ${positiveId(r.id)}: identity`, bad.join(", ") || `active=${r.active !== false}`);
  };
  const read = async (model, ids, fields) => (ids.length ? await rpc(model, "search_read", [[["id", "in", ids]]], { fields, context: ALL_RECORDS }) : []);
  const partners = await read("res.partner", partnerIds, ["id", "name", "create_uid", "create_date", "company_id", "active"]);
  for (const r of partners) identity("res.partner", r);
  const gone = (want, got) => want.filter((id) => !got.some((r) => positiveId(r.id) === id));
  if (gone(partnerIds, partners).length) info("contacts recorded but not found", idsText(gone(partnerIds, partners)));
  const projects = await read("project.project", projectIds, ["id", "name", "create_uid", "create_date", "company_id", "active"]);
  for (const r of projects) identity("project.project", r);
  if (gone(projectIds, projects).length) info("projects recorded but not found", idsText(gone(projectIds, projects)));
  const found = uniqueIds(projects.map((r) => positiveId(r.id)));
  if (!found.length) { info("tasks, stages and milestones", "no project exists"); return; }
  const tasks = await rpc("project.task", "search_read", [[["project_id", "in", found]]], { fields: ["id", "name", "create_uid", "create_date", "company_id", "active"], context: ALL_RECORDS });
  for (const r of Array.isArray(tasks) ? tasks : []) identity("project.task", r);
  const stages = await rpc("project.task.type", "search_read", [[["project_ids", "in", found]]], { fields: ["id", "name", "create_uid", "create_date", "project_ids"], context: ALL_RECORDS });
  for (const r of Array.isArray(stages) ? stages : []) {
    identity("project.task.type", r, { company: false });
    info(`project.task.type ${positiveId(r.id)}`, `linked to projects ${idsText(idList(r.project_ids))}`);
  }
  const milestones = await rpc("project.milestone", "search_read", [[["project_id", "in", found]]], { fields: ["id", "name", "create_uid", "create_date"], context: ALL_RECORDS });
  for (const r of Array.isArray(milestones) ? milestones : []) identity("project.milestone", r, { company: false });
}

// ── after-removal: L3 ────────────────────────────────────────────────────────────────────────────────────
async function afterRemovalMode(ctx) {
  const { a, S, rpc, grade, info } = ctx;
  const D = path.resolve(a["--data-dir"]);
  const E = positiveId(a["--engagement"]);
  if (!E) throw new Refusal("--engagement must be a positive id");
  const h = handoverRecords(D, E);
  const { handover, client, row } = h;
  let plan;
  try { plan = JSON.parse(readFileSync(path.resolve(a["--plan"]), "utf8")); } catch { throw new Refusal("--plan is not a readable plan file (the cleanup tool's --plan-out)"); }
  if (!plan || plan.tool !== "crm-handover-cleanup" || !Array.isArray(plan.steps)) throw new Refusal("--plan is not a crm-handover-cleanup plan");
  const planned = (model) => uniqueIds(plan.steps.filter((s) => s && s.model === model).flatMap((s) => (Array.isArray(s.ids) ? s.ids.map(positiveId) : [])));
  const Q = uniqueIds([positiveId(handover.odooPartnerId), positiveId(client?.odooPartnerId), positiveId(row?.clientId)]);
  const projects = uniqueIds([positiveId(handover.odooProjectId), positiveId(row?.projectId), ...planned("project.project")]);
  const tasks = planned("project.task"); const stages = planned("project.task.type"); const milestones = planned("project.milestone"); const tags = planned("crm.tag");
  const gone = async (model, ids, label) => {
    if (!ids.length) { info(label, "none recorded or planned"); return; }
    const rows = await rpc(model, "search_read", [[["id", "in", ids]]], { fields: ["id"], context: ALL_RECORDS });
    const left = uniqueIds((Array.isArray(rows) ? rows : []).map((r) => positiveId(r.id)));
    grade(left.length === 0, `${label} return nothing, archived included`, left.length ? `still there: ${idsText(left)}` : idsText(ids));
  };
  await gone("project.project", projects, "the recorded and planned projects");
  await gone("project.task", tasks, "the planned tasks");
  await gone("project.task.type", stages, "the planned stages");
  await gone("project.milestone", milestones, "the planned milestones");
  await gone("crm.tag", tags, "the planned tags");
  if (projects.length) {
    for (const [model, field] of [["project.task", "project_id"], ["project.milestone", "project_id"], ["project.task.type", "project_ids"]]) {
      const n = await rpc(model, "search_count", [[[field, "in", projects]]], { context: ALL_RECORDS });
      grade(n === 0, `no ${model} still points at a removed project`, String(n));
    }
  }
  const tagCount = await rpc("crm.tag", "search_count", [[["name", "=", a["--template-name"]]]], { context: ALL_RECORDS });
  grade(tagCount === 0, "no crm.tag is named the template name", String(tagCount));
  if (!Q.length) info("the contact", "none recorded");
  else {
    const rows = await rpc("res.partner", "search_read", [[["id", "in", Q]]], { fields: ["id", "active"], context: ALL_RECORDS });
    const list = Array.isArray(rows) ? rows : [];
    grade(list.length === Q.length && list.every((r) => r.active === false), "the contact is archived, not deleted", `${idsText(Q)}: ${list.map((r) => `${positiveId(r.id)} active=${r.active}`).join(", ") || "not found"}`);
  }
  // The records Odoo made must not point at a removed id.
  const made = await odooMadeRecords(rpc, [{ model: "project.project", ids: projects }, { model: "project.task", ids: tasks },
    { model: "project.task.type", ids: stages }, { model: "project.milestone", ids: milestones }], S);
  grade(made.found.length === 0, "no Odoo-made record points at a removed id", made.found.map((r) => `${r.model} ${r.id} on ${r.on} ${r.onId}`).join("; "));
  for (const u of made.unreadable) info(`Odoo-made ${u.model}`, `unreadable (${u.reason})`);
  // Active markers.
  const partnersMarked = await rpc("res.partner", "search_count", [[["comment", "like", "[[KZCRM|"]]], {});
  const projectsMarked = await rpc("project.project", "search_count", [[["description", "like", "[[KZCRM|"]]], {});
  grade(partnersMarked === 0 && projectsMarked === 0, "no ACTIVE contact or project carries [[KZCRM|", `contacts ${partnersMarked}, projects ${projectsMarked}`);
  info("Active Clients", "returns within about 5 minutes, once the app's Odoo cache expires");
}

await runMain(run, import.meta.url);
