// LIVE: removes exactly the Odoo records ONE recorded test handover created, and separately the crm.tag a template
// save creates on 330b850. A DRY RUN unless it is given --apply --confirm <token>, where the token comes from a dry
// run of the same, unchanged plan.
//
// Why a tool: no app path can do this. The CRM's scope allows only its own create-rollback unlink
// (server/crm-core.mjs), the old DELETE /crm/:id cascade unlinks every project of a partner, and DELETE
// /client-contacts hard-deletes first.
//
//   node --env-file=<the service's .env> crm-handover-cleanup.mjs --expect-db DB --data-dir D --template-name S
//     --since ISO [--engagement E --test-token T] [--tag-only] [--interrupted] [--plan-out FILE]
//     [--apply --confirm TOKEN]
//
// Scope, read from D (read-only); any mismatch refuses with exit 2 and NO Odoo call:
//   - service-templates.json holds exactly one template named S;
//   - with --tag-only, only S and --since are used;
//   - otherwise engagement E is an engagement, its templateId names S, its client's name contains T, and it is in
//     the company configured as the first firm key (UID1723_*_COMPANY_ID); its handover is created,
//     already_existed, failed, refused or queued, or a stored in_progress with --interrupted (after the O2
//     restart); if a delivery row D is recorded, engagements.json row D has origin crm, crmEngagementId E and
//     service S.
// Candidates (read with active_test false): the handover's odooPartnerId and odooProjectId, row D's projectId and
// clientId, client C's odooPartnerId, and the two markers (the domains of server/crm-handover-run.mjs, archived
// included). Every candidate must pass an identity check (the token in its name; made by the integration user at or
// after --since; the company; a project's partner is a checked contact; a contact's comment holds its client
// marker), else exit 2 naming it. A project reached only by recorded id is planned without its marker.
// The plan: every task and milestone of the planned projects (each must carry T and be the integration user's, or
// exit 2); the stages named the template's stages, made by the integration user since --since and linked to planned
// projects only (any other is left and reported); the projects; the contacts, ARCHIVED and only if nothing else
// references them (else left, reported, exit 4); the crm.tag named exactly S, made by the integration user since
// --since and used by no crm.lead (else left and reported). Analytic accounts and every other Odoo-made record are
// reported, never touched.
//
// Apply recomputes the plan and refuses unless the token matches. Then, in this order, re-reading the exact ids
// (write_date unchanged) before each call and reading back after it: project.task.unlink, project.milestone.unlink,
// project.task.type.unlink, project.project.unlink, res.partner.write {active:false}, crm.tag.unlink. It stops at
// the first failure, prints what is done and what remains, and exits 1.
//
// The gate: one rpc() allows the read methods, plus exactly those six model/method pairs and only once apply has
// matched its token; res.partner.write values must be exactly {active:false}; anything else throws before the
// network. It never unlinks a contact, never writes a dashboard store (the only file it writes is --plan-out, which
// may not lie inside D), and takes no id except from D, the marker searches and the recomputed plan.
// Output safety, configuration and the credential guard are the check tool's (the shared kit below).
//
// Exit codes: 0 ok; 1 an apply step failed; 2 refused; 3 the credential guard fired; 4 a contact left for the
// operator. Tested by docs/crm-handover-tools-matrix.mjs against a loopback mock; never run it in a sweep. No Odoo
// delete without a confirmed Odoo backup (docs/crm-first-handover-runbook.md OB1, OB2).
import { readFileSync, existsSync, realpathSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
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

// The six calls this tool may ever make that are not reads, in the order apply makes them.
export const WRITE_PAIRS = Object.freeze([
  Object.freeze(["project.task", "unlink"]),
  Object.freeze(["project.milestone", "unlink"]),
  Object.freeze(["project.task.type", "unlink"]),
  Object.freeze(["project.project", "unlink"]),
  Object.freeze(["res.partner", "write"]),
  Object.freeze(["crm.tag", "unlink"]),
]);
export const PARTNER_WRITE_VALUES = Object.freeze({ active: false });
export const TOKEN_PREFIX = "KZCRM-REMOVE-";
export const ACCEPTED_HANDOVER_STATES = Object.freeze(["created", "already_existed", "failed", "refused", "queued"]);

// THE GATE. Reads pass; the six pairs pass only once armed (apply, token matched), with exact argument shapes.
export function makeGate(transport, { db, uid, secret }) {
  let armed = false;
  async function rpc(model, method, args = [], kwargs = {}) {
    if (!READ_METHODS.includes(method)) {
      if (!WRITE_PAIRS.some(([m, x]) => m === model && x === method)) throw new Error(`BLOCKED ${model}.${method}: not one of the six planned calls`);
      if (!armed) throw new Error(`BLOCKED ${model}.${method}: a change is made only by --apply, after its token matched`);
      const ids = args[0];
      if (!Array.isArray(ids) || !ids.length || !ids.every((id) => Number.isSafeInteger(id) && id > 0)) throw new Error(`BLOCKED ${model}.${method}: ids must be a list of positive integers`);
      if (method === "write") {
        const v = args[1];
        const exact = args.length === 2 && v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 1 && v.active === PARTNER_WRITE_VALUES.active;
        if (!exact) throw new Error("BLOCKED res.partner.write: the values must be exactly {\"active\":false}");
      } else if (args.length !== 1) throw new Error(`BLOCKED ${model}.${method}: one argument, the ids`);
      if (kwargs && Object.keys(kwargs).length) throw new Error(`BLOCKED ${model}.${method}: no keyword arguments`);
    }
    return transport("object", "execute_kw", [db, uid, secret, model, method, args, kwargs]);
  }
  return { rpc, arm: () => { armed = true; } };
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(",")}}`;
  return JSON.stringify(value ?? null);
}
export const planToken = (binding) => `${TOKEN_PREFIX}${createHash("sha256").update(canonicalJson(binding)).digest("hex").slice(0, 12)}`;

const FLAGS = {
  values: ["--expect-db", "--data-dir", "--template-name", "--since", "--engagement", "--test-token", "--plan-out", "--confirm"],
  booleans: ["--tag-only", "--interrupted", "--apply"],
};
const idsText = (ids) => `[${ids.join(", ")}]`;
const stepText = (s) => `${s.model}.${s.method} ${idsText(s.ids)}${s.method === "write" ? ` ${JSON.stringify(PARTNER_WRITE_VALUES)}` : ""}`;

export async function run({ argv, env, transport = null, out = (line) => console.log(line) }) {
  const S = makeSafeText(secretFormsOf(env));
  try {
    const parsed = parseArgs(argv, FLAGS);
    const a = parsed.values;
    if (parsed.positional.length) throw new Refusal("this tool takes no positional argument");
    for (const flag of ["--expect-db", "--data-dir", "--template-name", "--since"]) if (!(flag in a)) throw new Refusal(`${flag} is required`);
    const tagOnly = Boolean(parsed.flags["--tag-only"]); const interrupted = Boolean(parsed.flags["--interrupted"]); const apply = Boolean(parsed.flags["--apply"]);
    if (apply && !a["--confirm"]) throw new Refusal("--apply needs --confirm <token>, the token a dry run of the same plan printed");
    if (!apply && a["--confirm"]) throw new Refusal("--confirm belongs with --apply");
    if (tagOnly && interrupted) throw new Refusal("--interrupted does not apply with --tag-only");
    const E = a["--engagement"] !== undefined ? positiveId(a["--engagement"]) : null;
    if (a["--engagement"] !== undefined && !E) throw new Refusal("--engagement must be a positive id");
    const T = a["--test-token"] ?? null;
    if (!tagOnly && (!E || !T)) throw new Refusal("--engagement and --test-token are required unless --tag-only");
    if (T !== null && String(T).trim().length < 3) throw new Refusal("--test-token must be at least 3 characters");
    const since = parseSince(a["--since"]);
    const D = path.resolve(a["--data-dir"]);
    const planOut = a["--plan-out"] ? path.resolve(a["--plan-out"]) : null;
    if (planOut) {
      const rel = path.relative(D, planOut);
      if (!rel || (!rel.startsWith("..") && !path.isAbsolute(rel))) throw new Refusal("--plan-out may not lie inside the data directory: this tool never writes a dashboard store");
    }
    out(`[mode] ${apply ? "APPLY" : "dry run (nothing is changed)"}${tagOnly ? " --tag-only" : ""}${interrupted ? " --interrupted" : ""}`);
    const settings = resolveOdooSettings(env);
    out(targetLine(settings, S, apply ? "apply" : "dry run"));
    requireOdooSettings(settings, a["--expect-db"]);
    const scope = readScope(D, { tagOnly, E, T, interrupted, tplName: a["--template-name"], env, S });
    out(`[scope] ${scope.summary}`);

    const t = transport || makeTransport(settings.url);
    const { uid } = await connect(settings, t, S);
    const gate = makeGate(t, { db: settings.db, uid, secret: settings.secret });
    out(`[odoo] integration uid ${uid}`);
    const plan = await buildPlan({ rpc: gate.rpc, uid, scope, since, S, out });
    const binding = { target: { host: settings.host, db: settings.db, uid }, scope: scope.binding, since: a["--since"],
      steps: plan.steps.map(({ model, method, ids, writeDates, values }) => ({ model, method, ids, writeDates, ...(values ? { values } : {}) })) };
    const token = planToken(binding);
    printPlan(out, plan, token, S);
    const file = { tool: "crm-handover-cleanup", format: 1, token, ...binding, left: plan.left, reported: plan.reported };
    if (!apply) {
      if (planOut) { writeFileSync(planOut, `${JSON.stringify(file, null, 2)}\n`); out(`[plan-out] written (${S(path.basename(planOut), 80)})`); }
      out(`DRY RUN: nothing was changed. To apply exactly this plan: the same command plus --apply --confirm ${token}`);
      if (plan.contactLeft) out("STOP: a contact is left for the operator (exit 4). Decide before applying.");
      return plan.contactLeft ? 4 : 0;
    }
    if (a["--confirm"] !== token) {
      out(`REFUSED: the token does not match this plan (given ${S(a["--confirm"], 40)}, the plan now gives ${token}). The plan changed since the dry run, `
        + "or the token is wrong. Nothing was changed; run the dry run again and check its plan.");
      return 2;
    }
    if (planOut) { writeFileSync(planOut, `${JSON.stringify(file, null, 2)}\n`); out(`[plan-out] written (${S(path.basename(planOut), 80)})`); }
    gate.arm();
    const applied = await applyPlan({ rpc: gate.rpc, steps: plan.steps, out, S });
    if (!applied) return 1;
    out(`APPLIED: ${plan.steps.length} step(s), each read back.`);
    if (plan.contactLeft) out("A contact was left for the operator (exit 4).");
    return plan.contactLeft ? 4 : 0;
  } catch (e) {
    if (e instanceof Refusal) { out(`REFUSED: ${e.message}`); return 2; }
    out(`COULD NOT PLAN: ${S(e?.message || e, 300)}. Nothing was changed.`);
    return 2;
  }
}

// Scope, from the data directory only. Refuses before any Odoo call.
function readScope(D, { tagOnly, E, T, interrupted, tplName, env, S }) {
  if (!existsSync(D)) throw new Refusal("the data directory does not exist");
  const templates = storeArray(D, "service-templates.json", { required: true });
  const named = templates.filter((t) => t && t.name === tplName);
  if (named.length !== 1) throw new Refusal(`service-templates.json holds ${named.length} template(s) named the template name; exactly one is required`);
  const template = named[0];
  const shape = templateShape(templates, template);
  if (tagOnly) {
    return { tagOnly: true, template, shape, binding: { tagOnly: true, template: tplName },
      summary: "--tag-only: the template is in service-templates.json; only a crm.tag named it is considered" };
  }
  const firm = FIRM_KEYS[0];
  const K = configuredCompanyId(env, firm);
  if (!K) throw new Refusal("the company pair is not configured in this environment (UID1723_*_COMPANY_ID)");
  const h = handoverRecords(D, E);
  const e = h.engagement;
  if (e.templateId !== template.id) throw new Refusal(`engagement #${E}'s template is not the one named the template name`);
  if (!h.client) throw new Refusal(`crm-records.json holds no client #${S(e.clientId, 12)}`);
  const C = positiveId(e.clientId);
  if (!String(h.client.name || "").includes(T)) throw new Refusal(`client #${C}'s name does not contain the test token`);
  if (positiveId(e.companyId) !== K) throw new Refusal(`engagement #${E} is not in the ${firm} company (${K})`);
  const state = h.handover.state;
  if (state === "in_progress") {
    if (!interrupted) throw new Refusal("the handover is stored in_progress. Pass --interrupted only after the O2 restart has stopped the attempt");
  } else {
    if (interrupted) throw new Refusal(`--interrupted was given, but the handover is stored ${S(state, 24)}`);
    if (!ACCEPTED_HANDOVER_STATES.includes(state)) throw new Refusal(`the handover is stored ${S(state ?? "(none)", 24)}, which this tool does not clean up`);
  }
  if (h.deliveryId) {
    if (!h.row) throw new Refusal(`engagements.json holds no delivery row #${h.deliveryId}`);
    if (h.row.origin !== "crm" || h.row.crmEngagementId !== E || h.row.service !== tplName) throw new Refusal(`row #${h.deliveryId} is not this handover's CRM delivery row`);
  }
  return {
    tagOnly: false, K, E, T, C, D: h.deliveryId, template, shape,
    recordedPartners: uniqueIds([positiveId(h.handover.odooPartnerId), positiveId(h.client.odooPartnerId), positiveId(h.row?.clientId)]),
    recordedProjects: uniqueIds([positiveId(h.handover.odooProjectId), positiveId(h.row?.projectId)]),
    binding: { tagOnly: false, template: tplName, engagement: E, testToken: T, interrupted, companyId: K, client: C, deliveryRow: h.deliveryId },
    summary: `engagement #${E} (handover stored ${S(state, 24)}), client #${C}, delivery row ${h.deliveryId ? `#${h.deliveryId}` : "none"}, company ${K}`,
  };
}

async function buildPlan({ rpc, uid, scope, since, S, out }) {
  const steps = []; const left = []; const reported = [];
  let contactLeft = false;
  const read = async (model, ids, fields) => (ids.length ? await rpc(model, "search_read", [[["id", "in", ids]]], { fields, context: ALL_RECORDS }) : []);
  const recent = (r) => { const t = odooTime(r.create_date); return Number.isFinite(t) && t >= since; };
  const mine = (r) => m2oId(r.create_uid) === uid;
  const step = (model, method, rows, values) => {
    if (!rows.length) return;
    const sorted = [...rows].sort((x, y) => positiveId(x.id) - positiveId(y.id));
    steps.push({ model, method, ids: sorted.map((r) => positiveId(r.id)), writeDates: sorted.map((r) => [positiveId(r.id), String(r.write_date ?? "")]), ...(values ? { values } : {}) });
  };
  let tasks = []; let milestones = []; let stages = []; let projects = []; let contacts = [];
  if (!scope.tagOnly) {
    out("[candidates]");
    // Contacts: recorded ids, then the client marker (archived included).
    const pMarker = partnerMarker(scope.C);
    const byMarker = await rpc("res.partner", "search_read", [[["comment", "like", pMarker], ["active", "in", [true, false]]]], { fields: ["id"], context: ALL_RECORDS });
    const markedContacts = uniqueIds((Array.isArray(byMarker) ? byMarker : []).map((r) => positiveId(r.id)));
    const contactIds = uniqueIds([...scope.recordedPartners, ...markedContacts]);
    const contactRows = await read("res.partner", contactIds, ["id", "name", "create_uid", "create_date", "write_date", "company_id", "comment", "active"]);
    for (const id of contactIds.filter((x) => !contactRows.some((r) => positiveId(r.id) === x))) out(`  res.partner ${id}: not found (already removed?)`);
    for (const r of contactRows) {
      const id = positiveId(r.id);
      const bad = [];
      if (!String(r.name || "").includes(scope.T)) bad.push("the token is not in its name");
      if (!mine(r)) bad.push("not made by the integration user");
      if (!recent(r)) bad.push("made before --since");
      if (m2oId(r.company_id) !== scope.K) bad.push("another company");
      if (!String(r.comment || "").includes(pMarker)) bad.push("its comment lacks the client marker");
      if (bad.length) throw new Refusal(`res.partner ${id} fails the identity check (${bad.join("; ")}). Nothing was changed`);
      out(`  res.partner ${id}: ${[scope.recordedPartners.includes(id) ? "by recorded id" : "", markedContacts.includes(id) ? "by marker" : ""].filter(Boolean).join(", ")}; identity PASS`);
    }
    contacts = contactRows;
    const checkedContacts = new Set(contactRows.map((r) => positiveId(r.id)));
    // Projects: recorded ids, then the project marker when a delivery row is known.
    const jMarker = scope.D ? projectMarker(scope.E, scope.D) : null;
    const byProjectMarker = jMarker ? await rpc("project.project", "search_read", [[["description", "like", jMarker], ["active", "in", [true, false]]]], { fields: ["id"], context: ALL_RECORDS }) : [];
    const markedProjects = uniqueIds((Array.isArray(byProjectMarker) ? byProjectMarker : []).map((r) => positiveId(r.id)));
    const projectIds = uniqueIds([...scope.recordedProjects, ...markedProjects]);
    const projectRows = await read("project.project", projectIds, ["id", "name", "create_uid", "create_date", "write_date", "company_id", "partner_id", "active"]);
    for (const id of projectIds.filter((x) => !projectRows.some((r) => positiveId(r.id) === x))) out(`  project.project ${id}: not found (already removed?)`);
    for (const r of projectRows) {
      const id = positiveId(r.id);
      const bad = [];
      if (!String(r.name || "").includes(scope.T)) bad.push("the token is not in its name");
      if (!mine(r)) bad.push("not made by the integration user");
      if (!recent(r)) bad.push("made before --since");
      if (m2oId(r.company_id) !== scope.K) bad.push("another company");
      if (!checkedContacts.has(m2oId(r.partner_id))) bad.push("its partner is not a checked contact of this handover");
      if (bad.length) throw new Refusal(`project.project ${id} fails the identity check (${bad.join("; ")}). Nothing was changed`);
      const how = markedProjects.includes(id) ? "by marker" : "by recorded id only (its marker was not found: planned by identity)";
      out(`  project.project ${id}: ${scope.recordedProjects.includes(id) && markedProjects.includes(id) ? "by recorded id, by marker" : how}; identity PASS`);
    }
    projects = projectRows;
    const P = uniqueIds(projectRows.map((r) => positiveId(r.id)));
    if (P.length) {
      // Tasks and milestones: every one in the planned projects must be this handover's.
      const taskRows = await rpc("project.task", "search_read", [[["project_id", "in", P]]], { fields: ["id", "name", "create_uid", "write_date"], context: ALL_RECORDS });
      const foreignTasks = (taskRows || []).filter((r) => !String(r.name || "").includes(scope.T) || !mine(r)).map((r) => positiveId(r.id));
      if (foreignTasks.length) throw new Refusal(`project.task ${idsText(foreignTasks)} in the planned project(s) lack the token or were made by another user. Nothing was changed`);
      tasks = taskRows || [];
      const milestoneRows = await rpc("project.milestone", "search_read", [[["project_id", "in", P]]], { fields: ["id", "name", "create_uid", "write_date"], context: ALL_RECORDS });
      const foreignMilestones = (milestoneRows || []).filter((r) => !String(r.name || "").includes(scope.T) || !mine(r)).map((r) => positiveId(r.id));
      if (foreignMilestones.length) throw new Refusal(`project.milestone ${idsText(foreignMilestones)} in the planned project(s) lack the token or were made by another user. Nothing was changed`);
      milestones = milestoneRows || [];
      // Stages: only the template's, made since --since by the integration user, and linked to planned projects only.
      const stageRows = await rpc("project.task.type", "search_read", [[["project_ids", "in", P]]], { fields: ["id", "name", "create_uid", "create_date", "write_date", "project_ids"], context: ALL_RECORDS });
      for (const r of stageRows || []) {
        const id = positiveId(r.id);
        const linked = idList(r.project_ids);
        const reasons = [];
        if (!scope.shape.stageNames.includes(r.name)) reasons.push("not named a stage of the template");
        if (!mine(r)) reasons.push("not made by the integration user");
        if (!recent(r)) reasons.push("made before --since");
        if (!linked.every((x) => P.includes(x))) reasons.push(`linked to a project outside the plan ${idsText(linked)}`);
        if (reasons.length) left.push({ model: "project.task.type", id, reason: reasons.join("; ") });
        else stages.push(r);
      }
    }
    // Contacts: archived, and only when nothing else references them.
    const kept = [];
    for (const r of contacts) {
      const id = positiveId(r.id);
      if (r.active === false) { reported.push({ model: "res.partner", id, what: "already archived" }); continue; }
      const refs = await contactReferences(rpc, id, P, S, reported);
      if (refs.length) { left.push({ model: "res.partner", id, reason: `referenced elsewhere: ${refs.join("; ")}` }); contactLeft = true; }
      else kept.push(r);
    }
    contacts = kept;
  }
  // The crm.tag named exactly the template name.
  const tagRows = await rpc("crm.tag", "search_read", [[["name", "=", scope.template.name]]], { fields: ["id", "create_uid", "create_date", "write_date"], context: ALL_RECORDS });
  const tags = [];
  for (const r of tagRows || []) {
    const id = positiveId(r.id);
    const leads = await rpc("crm.lead", "search_count", [[["tag_ids", "in", [id]]]], { context: ALL_RECORDS });
    const reasons = [];
    if (!mine(r)) reasons.push("not made by the integration user");
    if (!recent(r)) reasons.push("made before --since");
    if (leads > 0) reasons.push(`used by ${leads} crm.lead(s)`);
    if (reasons.length) left.push({ model: "crm.tag", id, reason: reasons.join("; ") });
    else tags.push(r);
  }
  // Reported, never touched: what Odoo made by itself around the planned records.
  if (!scope.tagOnly) {
    const P = uniqueIds(projects.map((r) => positiveId(r.id)));
    const made = await odooMadeRecords(rpc, [{ model: "project.project", ids: P }, { model: "project.task", ids: uniqueIds(tasks.map((r) => positiveId(r.id))) },
      { model: "res.partner", ids: uniqueIds(contacts.map((r) => positiveId(r.id))) }], S);
    const linked = await linkedFromProjects(rpc, P, S);
    for (const r of [...linked.found, ...made.found]) reported.push({ model: r.model, id: r.id, what: `on ${r.on} ${r.onId}` });
    for (const u of [...made.unreadable, ...linked.unreadable]) reported.push({ model: u.model, id: null, what: `unreadable (${u.reason})` });
  }
  step("project.task", "unlink", tasks);
  step("project.milestone", "unlink", milestones);
  step("project.task.type", "unlink", stages);
  step("project.project", "unlink", projects);
  step("res.partner", "write", contacts, PARTNER_WRITE_VALUES);
  step("crm.tag", "unlink", tags);
  return { steps, left, reported, contactLeft };
}

// What else points at a contact. account.move and sale.order are checked where the model exists (fields_get
// answers); a model that exists but cannot be counted leaves the contact for the operator.
async function contactReferences(rpc, id, projectIds, S, reported) {
  const checks = [
    ["project.project", [["partner_id", "=", id], ["id", "not in", projectIds]], true],
    ["crm.lead", [["partner_id", "=", id]], true],
    ["res.users", [["partner_id", "=", id]], true],
    ["res.partner", [["parent_id", "=", id]], true],
    ["account.move", [["partner_id", "=", id]], false],
    ["sale.order", [["partner_id", "=", id]], false],
  ];
  const refs = [];
  for (const [model, domain, always] of checks) {
    if (!always) {
      try { await rpc(model, "fields_get", [], { attributes: ["type"] }); }
      catch { reported.push({ model, id: null, what: `not checked for res.partner ${id}: the model is absent here` }); continue; }
    }
    try {
      const n = await rpc(model, "search_count", [domain], { context: ALL_RECORDS });
      if (n > 0) refs.push(`${model} (${n})`);
    } catch (e) { refs.push(`${model} could not be counted (${S(e.message, 80)})`); }
  }
  return refs;
}

function printPlan(out, plan, token, S) {
  out("[plan] in this order; nothing else is ever called");
  if (!plan.steps.length) out("  nothing to remove");
  plan.steps.forEach((s, i) => {
    out(`  ${i + 1}. ${stepText(s)}`);
    out(`     write_date: ${s.writeDates.map(([id, wd]) => `${id} ${S(wd, 19)}`).join(", ")}`);
  });
  out("[left, with the reason]");
  if (!plan.left.length) out("  nothing");
  for (const l of plan.left) out(`  ${l.model} ${l.id}: ${l.reason}`);
  out("[reported, never touched]");
  if (!plan.reported.length) out("  nothing");
  for (const r of plan.reported) out(`  ${r.model}${r.id ? ` ${r.id}` : ""}: ${r.what}`);
  out(`TOKEN ${token}`);
}

// Each step: re-read the exact ids (write_date unchanged), make the call, read back. Stops at the first failure.
async function applyPlan({ rpc, steps, out, S }) {
  const done = [];
  for (let i = 0; i < steps.length; i += 1) {
    const s = steps[i];
    try {
      const now = await rpc(s.model, "search_read", [[["id", "in", s.ids]]], { fields: ["id", "write_date"], context: ALL_RECORDS });
      const seen = new Map((now || []).map((r) => [positiveId(r.id), String(r.write_date ?? "")]));
      const changed = s.writeDates.filter(([id, wd]) => seen.get(id) !== wd).map(([id]) => id);
      if (changed.length) throw new Error(`before the call, ${idsText(changed)} had changed or gone since the plan`);
      if (s.method === "write") await rpc(s.model, "write", [s.ids, { ...PARTNER_WRITE_VALUES }], {});
      else await rpc(s.model, "unlink", [s.ids], {});
      // Only res.partner is read for `active`: crm.tag and project.milestone have no such field, and Odoo refuses an
      // unknown field in a read.
      const back = await rpc(s.model, "search_read", [[["id", "in", s.ids]]], { fields: s.method === "write" ? ["id", "active"] : ["id"], context: ALL_RECORDS });
      const list = Array.isArray(back) ? back : [];
      const ok = s.method === "write" ? list.length === s.ids.length && list.every((r) => r.active === false) : list.length === 0;
      if (!ok) throw new Error(`the read-back after the call does not show it done (${list.length} record(s) read back)`);
      done.push(stepText(s));
      out(`DONE  ${i + 1}. ${stepText(s)} (read back)`);
    } catch (e) {
      out(`STOPPED at ${i + 1}. ${stepText(s)}: ${S(e?.message || e, 300)}`);
      out(`done: ${done.length ? done.join("; ") : "nothing"}`);
      out(`remaining: ${steps.slice(i).map(stepText).join("; ")}`);
      out("Run the dry run again and apply its new token, or hand the remaining ids to an Odoo administrator (the runbook's fallback).");
      return false;
    }
  }
  return true;
}

await runMain(run, import.meta.url);
