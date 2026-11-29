// THE CRM PART OF THE CLEAN START: plan, console script, undo script and read-only check (docs/crm-clean-start.md).
//
// What the clean start does to the CRM (operator-approved scope): every CRM engagement ended (Complete for an active
// one-time, Lapse for an active recurring, Lost on the opportunity for a provisional one, which cancels it), every
// open deal marked Lost, every CRM delivery row still live retired, every client archived and marked "Leave out of
// figures". Only the Administrator's own audited routes; archive, never delete; no sequence reset; no Odoo write
// (the retire makes one Odoo read, by the app). Every id changed goes into an undo list.
//
// THIS TOOL NEVER SENDS A REQUEST. It imports no network module and calls no fetch. It reads store files (a COPY of
// DATA_DIR) and the app tree's own pure modules, and writes only the file named by --out, which must not exist yet.
// The requests are sent by the console script it emits, which the operator pastes into the browser console of the
// app, signed in as the Administrator (#1), after the operator's go.
//
// Modes:
//   plan    --data-dir <copy of DATA_DIR> [--tree <app tree>] [--out plan.json]
//           Validates crm-records.json with the tree's own validateCrmRecords (refuses an invalid store) and
//           computes the plan: the steps (phase order engagements, deals, retire, clients; within the engagements
//           phase by the id of the engagement the step ends, otherwise by the step's id), the stops, what no route
//           can undo, and the deals the undo will not reopen. planSha256 is the SHA-256 of JSON.stringify({steps,
//           stops}). Prints a summary of ids, counts, company ids and states (never a name). --out must be a new
//           file outside --data-dir.
//   console --plan plan.json --approved-sha <planSha256 the operator approved> [--phases engagements,deals,retire,clients]
//           [--out file.js]
//           Refuses unless the plan's planSha256 is the approved one. Emits a self-contained console script for the
//           selected phases (default: all four, in order); its first line names the planSha256.
//   undo    --undo undo.json[,more.json] (repeatable; every undo list of every run, in the order they ran) [--out file.js]
//           Emits the console script of the route-level undo, and prints what no route can undo.
//   check   --data-dir <dir> [--tree <tree>] [--before-dir <dir>] [--phase-done engagements|deals|retire|clients|all]
//           [--expect-unretired <row id,...>]
//           Read-only post-conditions. RESULT line "check: n PASS, m FAIL".
// --tree defaults to the repository holding this file; on the host pass the deployed tree.
// Exit: 0 done (check: every row passed); 1 check: a row failed; 2 refused (bad arguments, a store that cannot be
// read or does not validate for plan, a plan that does not verify or is not the approved one, an --out that exists,
// an undo list that does not parse).
import nodeCrypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..");
const FORMAT = 2;
const NOTE = "Trial system reset before go-live (Sep 2026)";
const RETIRE_REASON = "Trial system reset before go-live: Odoo project archived";
const UNDO_NOTE = "Undo of the trial system reset";
const PHASES = Object.freeze(["engagements", "deals", "retire", "clients"]);
const PHASE_OF_KIND = Object.freeze({ engagement: "engagements", opportunity: "deals", deliveryRow: "retire", client: "clients" });
const ACTIONS = Object.freeze(["complete", "lapse", "lost", "retire", "archive"]);
class Refused extends Error {}

const isObj = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const positive = (v) => { const n = Number(v); return Number.isSafeInteger(n) && n > 0 ? n : null; };
const sha256 = (text) => nodeCrypto.createHash("sha256").update(text, "utf8").digest("hex");
// What planSha256 covers: the steps and the stops, in this one spelling (the console script hashes the same text).
const hashedText = (steps, stops) => JSON.stringify({ steps, stops });

// ── arguments ─────────────────────────────────────────────────────────────────────────────────────────
const USAGE = "usage: crm-clean-start.mjs plan --data-dir <dir> [--tree <tree>] [--out plan.json]\n"
  + "       crm-clean-start.mjs console --plan plan.json --approved-sha <sha> [--phases engagements,deals,retire,clients] [--out file.js]\n"
  + "       crm-clean-start.mjs undo --undo undo.json[,more.json] [--out file.js]\n"
  + "       crm-clean-start.mjs check --data-dir <dir> [--tree <tree>] [--before-dir <dir>] [--phase-done <phase|all>] [--expect-unretired <ids>]";
function parseArgs(argv) {
  const known = {
    plan: ["--data-dir", "--tree", "--out"],
    console: ["--plan", "--approved-sha", "--phases", "--out"],
    undo: ["--undo", "--out"],
    check: ["--data-dir", "--tree", "--before-dir", "--phase-done", "--expect-unretired"],
  };
  const mode = argv[0];
  if (!Object.prototype.hasOwnProperty.call(known, mode)) throw new Refused(USAGE);
  const a = { mode, undo: [] };
  for (let i = 1; i < argv.length; i += 1) {
    const k = argv[i];
    if (!known[mode].includes(k)) throw new Refused(`unknown argument ${JSON.stringify(k)} for mode ${mode}\n${USAGE}`);
    if (i + 1 >= argv.length) throw new Refused(`${k} needs a value`);
    const v = argv[++i];
    if (k === "--undo") { a.undo.push(...v.split(",").map((s) => s.trim()).filter(Boolean)); continue; }
    if (a[k] !== undefined) throw new Refused(`${k} is given twice`);
    a[k] = v;
  }
  return a;
}

// ── the tree and the stores ───────────────────────────────────────────────────────────────────────────
function gitSha(tree) {
  try {
    const out = execFileSync("git", ["-C", tree, "rev-parse", "HEAD"], { encoding: "utf8", timeout: 20000, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }).trim();
    return /^[0-9a-f]{40}$/.test(out) ? out : null;
  } catch { return null; }
}
// The tree's own pure modules: what the deployed code decides is read from the deployed code, never copied here.
async function importTree(tree) {
  const root = path.resolve(tree || REPO);
  const file = (rel) => path.join(root, ...rel.split("/"));
  for (const rel of ["server/crm-core.mjs", "server/crm-reports.mjs"]) {
    if (!fs.existsSync(file(rel))) throw new Refused(`--tree ${root} holds no ${rel}`);
  }
  const core = await import(pathToFileURL(file("server/crm-core.mjs")).href);
  const reports = await import(pathToFileURL(file("server/crm-reports.mjs")).href);
  for (const [mod, name] of [[core, "validateCrmRecords"], [core, "engagementForOpportunity"], [core, "crmHandoverDelivered"],
    [reports, "crmFiguresInput"], [reports, "crmTodayDigest"], [reports, "crmReport"]]) {
    if (typeof mod[name] !== "function") throw new Refused(`the tree's CRM modules do not export ${name}`);
  }
  for (const name of ["CRM_SIGNED_STATES", "CRM_LIVE_STATES", "CRM_HANDOVER_DONE_STATES"]) {
    if (!Array.isArray(core[name])) throw new Refused(`server/crm-core.mjs does not export ${name}`);
  }
  return { root, core, reports, sha: gitSha(root) };
}
function readJson(file, what) {
  let text;
  try { text = fs.readFileSync(file, "utf8"); } catch (e) { throw new Refused(`${what}: cannot read ${file} (${e?.code || e?.message || e})`); }
  try { return JSON.parse(text); } catch { throw new Refused(`${what}: ${file} is not valid JSON`); }
}
function readSequence(file) {
  if (!fs.existsSync(file)) return { present: false, highWater: null };
  let v;
  try { v = JSON.parse(fs.readFileSync(file, "utf8")); } catch { return { present: true, highWater: null }; }
  return { present: true, highWater: v && Number.isSafeInteger(v.highWater) && v.highWater >= 0 ? v.highWater : null };
}
// A store is crm-records.json and engagements.json of one folder; both must be there (a wrong folder is refused,
// never read as an empty store, whose plan would be a silent zero).
function loadStore(dir, core, flag) {
  if (!dir) throw new Refused(`${flag} is required`);
  const abs = path.resolve(dir);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) throw new Refused(`${flag} ${abs} is not a folder`);
  const records = readJson(path.join(abs, "crm-records.json"), "crm-records.json");
  const rows = readJson(path.join(abs, "engagements.json"), "engagements.json");
  if (!Array.isArray(rows)) throw new Refused(`engagements.json in ${flag} does not hold a list`);
  const seq = readSequence(path.join(abs, "crm-sequence.json"));
  const engSeq = readSequence(path.join(abs, "engagement-sequence.json"));
  const verdict = core.validateCrmRecords(records, seq.highWater);
  return { dir: abs, records: Array.isArray(records) ? records : [], rows, seq, engSeq, verdict };
}

// ── the plan ──────────────────────────────────────────────────────────────────────────────────────────
function zeroCounts() {
  return {
    clients: { total: 0, toArchive: 0, alreadyDone: 0 },
    opportunities: { total: 0, toLose: 0, lostAlready: 0, signed: 0, handledByEngagementStep: 0 },
    engagements: { total: 0, toComplete: 0, toLapse: 0, toCancelViaLost: 0, alreadyEnded: 0, stop: 0 },
    crmDeliveryRows: { total: 0, retired: 0, toRetire: 0 },
  };
}
const handoverWord = (h) => (isObj(h) ? `handover ${h.state}` : "no handover");
// The CRM engagement a delivery row delivers, as the retire route decides it (crm-handover.mjs
// crmDeliveryRowEngagement): the row names it, it names the row back, same company.
function rowEngagement(row, engagements) {
  const rowId = positive(row?.id); const companyId = positive(row?.companyId);
  if (!rowId || !companyId) return null;
  const e = engagements.find((r) => r.id === positive(row.crmEngagementId)) || null;
  return e && isObj(e.handover) && positive(e.handover.deliveryEngagementId) === rowId && positive(e.companyId) === companyId ? e : null;
}
function stepFor(n, phase, item) {
  const base = { n, phase, action: item.action, kind: item.kind };
  if (item.action === "complete" || item.action === "lapse") {
    const e = item.rec;
    return { ...base, id: e.id, companyId: e.companyId, expectVersion: e.version, method: "POST",
      path: `/integrations/crm/engagements/${e.id}/${item.action}`,
      body: item.action === "complete" ? { version: e.version } : { version: e.version, reasonKey: "other", note: NOTE } };
  }
  if (item.action === "lost") {
    // cancelsEngagementId: the provisional engagement this Lost cancels (engagements phase), or null (deals phase:
    // the deal has no engagement that is not cancelled). The console script reads the deal again before each Lost
    // and sends nothing unless the app shows exactly this.
    const o = item.rec;
    return { ...base, id: o.id, companyId: o.companyId, expectVersion: o.version, cancelsEngagementId: item.cancels ?? null, method: "POST",
      path: `/integrations/crm/opportunities/${o.id}/lost`, body: { version: o.version, reasonKey: "other", note: NOTE } };
  }
  if (item.action === "retire") {
    const id = positive(item.row.id);
    return { ...base, id, companyId: positive(item.row.companyId), expectVersion: null, method: "POST",
      path: `/integrations/crm/delivery-rows/${id}/retire`, body: { reason: RETIRE_REASON } };
  }
  const c = item.rec;
  return { ...base, id: c.id, companyId: c.companyId, expectVersion: c.version, method: "PATCH",
    path: `/integrations/crm/clients/${c.id}`, body: { version: c.version, archived: true, excludeFromFigures: true } };
}
// The whole plan from one store. `words` are the summary's words for each step (states only) and `notes` what the
// operator should expect; neither is part of the plan JSON.
function computePlan(store, core) {
  const records = store.records;
  const byId = (a, b) => a.id - b.id;
  const clients = records.filter((r) => isObj(r) && r.kind === "client").sort(byId);
  const opps = records.filter((r) => isObj(r) && r.kind === "opportunity").sort(byId);
  const engs = records.filter((r) => isObj(r) && r.kind === "engagement").sort(byId);
  const oppById = new Map(opps.map((o) => [o.id, o]));
  const clientById = new Map(clients.map((c) => [c.id, c]));
  const SIGNED = core.CRM_SIGNED_STATES; const DONE = core.CRM_HANDOVER_DONE_STATES;
  const counts = zeroCounts();
  const raw = { engagements: [], deals: [], retire: [], clients: [] };
  const stops = []; const notes = [];
  const handled = new Set(); const held = new Map();

  // (1) engagements, by stored state. The STOP rules are the routes' own refusals (crm-core.mjs decideComplete,
  // decideLapse; index.js lost): a step the route would refuse is never planned.
  counts.engagements.total = engs.length;
  for (const e of engs) {
    const h = isObj(e.handover) ? e.handover : null;
    const inProgress = h?.state === "in_progress";
    const delivered = core.crmHandoverDelivered(e.handover) === true;
    const done = Boolean(h) && DONE.includes(h.state);
    const stop = (reason) => { stops.push({ kind: "engagement", id: e.id, reason }); counts.engagements.stop += 1; };
    if (e.state === "active") {
      if (inProgress) stop(`active ${e.sale?.type}; its stored handover state is in_progress: Complete and Lapse refuse HANDOVER_IN_PROGRESS`);
      else if (delivered && !done) stop(`active ${e.sale?.type}; a delivery row or project is recorded and its handover is ${h?.state}, neither created nor already_existed: Complete and Lapse refuse HANDOVER_UNFINISHED`);
      else if (e.sale?.type === "one_time") { raw.engagements.push({ sortId: e.id, action: "complete", kind: "engagement", rec: e, word: `active one_time, ${handoverWord(h)}` }); counts.engagements.toComplete += 1; }
      else if (e.sale?.type === "recurring") { raw.engagements.push({ sortId: e.id, action: "lapse", kind: "engagement", rec: e, word: `active recurring, ${handoverWord(h)}${e.opportunityId == null ? ", a renewal term" : ""}` }); counts.engagements.toLapse += 1; }
      else stop(`active, with a sale type that is neither one_time nor recurring`);
    } else if (e.state === "provisional") {
      const o = oppById.get(e.opportunityId) || null;
      if (!o) stop("provisional; its opportunity is not in the store: no route cancels it");
      else if (o.lost !== null) stop(`provisional; its opportunity #${o.id} is already lost: Lost refuses OPPORTUNITY_LOST and no other route cancels it`);
      else if (inProgress) stop(`provisional; its stored handover state is in_progress: Lost on opportunity #${o.id} refuses HANDOVER_PROJECT`);
      else if (delivered) stop(`provisional; a delivery row or project is recorded (${handoverWord(h)}): Lost on opportunity #${o.id} refuses HANDOVER_PROJECT`);
      else {
        raw.engagements.push({ sortId: e.id, action: "lost", kind: "opportunity", rec: o, cancels: e.id,
          word: `stage ${o.stage}; cancels provisional engagement #${e.id}, ${handoverWord(h)}` });
        handled.add(o.id); counts.engagements.toCancelViaLost += 1;
      }
      if (o && !handled.has(o.id)) held.set(o.id, e.id);
    } else {
      counts.engagements.alreadyEnded += 1;
    }
  }

  // (2) deals: open (lost null) and not signed, not already handled by (1).
  counts.opportunities.total = opps.length;
  for (const o of opps) {
    if (o.lost !== null) { counts.opportunities.lostAlready += 1; continue; }
    const e = core.engagementForOpportunity(records, o.id);
    if (e && SIGNED.includes(e.state)) { counts.opportunities.signed += 1; continue; }
    if (handled.has(o.id)) { counts.opportunities.handledByEngagementStep += 1; continue; }
    if (held.has(o.id)) { notes.push(`opportunity #${o.id} stays open: it is held by the stop on engagement #${held.get(o.id)}`); continue; }
    const cancelled = records.filter((r) => isObj(r) && r.kind === "engagement" && r.opportunityId === o.id && r.state === "cancelled").map((r) => r.id);
    raw.deals.push({ sortId: o.id, action: "lost", kind: "opportunity", rec: o,
      word: `stage ${o.stage}, ${e ? `engagement #${e.id} ${e.state}` : cancelled.length ? `engagement #${cancelled.join(",#")} cancelled` : "no engagement"}` });
    counts.opportunities.toLose += 1;
  }

  // (3) CRM delivery rows still live.
  const crmRows = store.rows.filter((r) => isObj(r) && r.origin === "crm").sort((a, b) => Number(a.id) - Number(b.id));
  counts.crmDeliveryRows.total = crmRows.length;
  for (const row of crmRows) {
    if (row.retired != null) { counts.crmDeliveryRows.retired += 1; continue; }
    const e = rowEngagement(row, engs);
    const expect = !e ? "its CRM engagement does not name it back: expect 409 HANDOVER_NOT_DONE (a row stop)"
      : !DONE.includes(e.handover.state) ? `engagement #${e.id}'s handover is ${e.handover.state}: expect 409 HANDOVER_NOT_DONE (a row stop)`
        : !positive(row.projectId) ? "it names no Odoo project: expect 409 ROW_NOT_STALE (a row stop)"
          : `retires only if Odoo project #${positive(row.projectId)} is archived or missing; otherwise 409 ROW_NOT_STALE (a row stop)`;
    notes.push(`delivery row #${positive(row.id)}: ${expect}`);
    raw.retire.push({ sortId: Number(row.id), action: "retire", kind: "deliveryRow", row,
      word: `status ${row.status}, project #${positive(row.projectId) ?? "none"}, CRM engagement #${positive(row.crmEngagementId) ?? "none"}${e ? ` (${handoverWord(e.handover)})` : " (not linked)"}` });
    counts.crmDeliveryRows.toRetire += 1;
  }

  // (4) clients: all but those already archived AND left out of figures.
  counts.clients.total = clients.length;
  for (const c of clients) {
    if (c.archived === true && c.excludeFromFigures === true) { counts.clients.alreadyDone += 1; continue; }
    raw.clients.push({ sortId: c.id, action: "archive", kind: "client", rec: c,
      word: `archived ${c.archived}, excludeFromFigures ${c.excludeFromFigures === undefined ? "absent" : c.excludeFromFigures}${c.dubai ? ", Dubai" : ""}` });
    counts.clients.toArchive += 1;
  }

  const steps = []; const notUndoableByRoute = []; const words = new Map();
  for (const phase of PHASES) {
    for (const item of raw[phase].sort((a, b) => a.sortId - b.sortId)) {
      const step = stepFor(steps.length + 1, phase, item);
      steps.push(step); words.set(step.n, item.word);
      if (item.action === "complete" || item.action === "lapse") notUndoableByRoute.push({ kind: "engagement", id: item.rec.id, action: item.action });
      if (item.cancels) notUndoableByRoute.push({ kind: "engagement", id: item.cancels, action: "cancel" });
      if (item.action === "retire") notUndoableByRoute.push({ kind: "deliveryRow", id: step.id, action: "retire" });
    }
  }

  // What the route-level undo will leave lost, as its routes decide it (index.js reopen): it puts the clients back
  // first, so a client archived BEFORE the run goes back to archived and Reopen refuses CLIENT_ARCHIVED; it then
  // reopens the run's lost deals in step order, so a second deal for the same client and service meets the first one
  // (or a deal the run left open), reopened: OPEN_OPPORTUNITY_EXISTS.
  const lostSteps = steps.filter((s) => s.action === "lost");
  const lostIds = new Set(lostSteps.map((s) => s.id));
  const openAfter = opps.filter((o) => o.lost === null && !lostIds.has(o.id) && !SIGNED.includes(core.engagementForOpportunity(records, o.id)?.state));
  const undoWillNotReopen = []; const reopened = [];
  for (const s of lostSteps) {
    const o = oppById.get(s.id); const c = clientById.get(o.clientId);
    if (!c || c.archived === true) { undoWillNotReopen.push({ kind: "opportunity", id: o.id, code: "CLIENT_ARCHIVED", clientId: o.clientId }); continue; }
    const other = [...openAfter, ...reopened].find((x) => x.clientId === o.clientId && x.templateId === o.templateId);
    if (other) { undoWillNotReopen.push({ kind: "opportunity", id: o.id, code: "OPEN_OPPORTUNITY_EXISTS", openOpportunityId: other.id }); continue; }
    reopened.push(o);
  }

  // "Finished, no follow-up yet" (crm-core.mjs followUpDue): a completed one-time engagement with no follow-up shows
  // it, with a Follow up button, on the Engagements tab. Not a figure; no route of the approved scope clears it.
  if (typeof core.followUpDue === "function") {
    const byComplete = steps.filter((s) => s.action === "complete").map((s) => engs.find((e) => e.id === s.id))
      .filter((e) => e && e.sale?.type === "one_time" && (e.followUp === null || e.followUp === undefined)).map((e) => `#${e.id}`);
    const already = engs.filter((e) => core.followUpDue(e, records) === true).map((e) => `#${e.id}`);
    if (byComplete.length || already.length) {
      notes.push(`after the run, completed one-time engagements show "Finished, no follow-up yet" with a Follow up button on the Engagements tab (not a figure; outside the approved scope): ${[
        byComplete.length ? `${byComplete.join(", ")} (by this run's Complete)` : null, already.length ? `${already.join(", ")} (already)` : null].filter(Boolean).join("; ")}`);
    }
  }
  return { counts, steps, stops, notUndoableByRoute, undoWillNotReopen, notes, words };
}

function planSummary(plan, extra) {
  const c = plan.counts; const out = [];
  out.push(`crm-clean-start plan (format ${plan.format}); tree ${plan.tree ?? "null (not a git tree)"}; computed ${plan.computedAt}`);
  out.push(`clients:          total ${c.clients.total}, toArchive ${c.clients.toArchive}, alreadyDone ${c.clients.alreadyDone}`);
  out.push(`opportunities:    total ${c.opportunities.total}, toLose ${c.opportunities.toLose}, lostAlready ${c.opportunities.lostAlready}, signed ${c.opportunities.signed}, handledByEngagementStep ${c.opportunities.handledByEngagementStep}`);
  out.push(`engagements:      total ${c.engagements.total}, toComplete ${c.engagements.toComplete}, toLapse ${c.engagements.toLapse}, toCancelViaLost ${c.engagements.toCancelViaLost}, alreadyEnded ${c.engagements.alreadyEnded}, stop ${c.engagements.stop}`);
  out.push(`crmDeliveryRows:  total ${c.crmDeliveryRows.total}, retired ${c.crmDeliveryRows.retired}, toRetire ${c.crmDeliveryRows.toRetire}`);
  out.push(`steps (${plan.steps.length}):`);
  for (const s of plan.steps) {
    out.push(`  n=${String(s.n).padEnd(3)} ${s.phase.padEnd(11)} ${s.action.padEnd(8)} ${`${s.kind} #${s.id}`.padEnd(18)} company ${s.companyId ?? "-"}${extra.words.get(s.n) ? `  (${extra.words.get(s.n)})` : ""}`);
  }
  out.push(`stops (${plan.stops.length}):${plan.stops.length ? " any stop halts the CRM part at the engagements phase; the main builder and the operator decide" : " none"}`);
  for (const s of plan.stops) out.push(`  STOP ${s.kind} #${s.id}: ${s.reason}`);
  if (extra.notes.length) { out.push("expect:"); for (const n of extra.notes) out.push(`  ${n}`); }
  out.push(`not undoable by any route (backup restore only): ${plan.notUndoableByRoute.map((u) => `${u.action} ${u.kind} #${u.id}`).join(", ") || "none"}`);
  out.push(`the undo will not reopen (these deals stay lost after the route-level undo; backup restore only): ${plan.undoWillNotReopen.map((u) => (u.code === "CLIENT_ARCHIVED"
    ? `opportunity #${u.id} (CLIENT_ARCHIVED: client #${u.clientId} was archived before the run and goes back to archived)`
    : `opportunity #${u.id} (OPEN_OPPORTUNITY_EXISTS: opportunity #${u.openOpportunityId}, same client and service, is open first)`)).join(", ") || "none"}`);
  out.push(`planSha256 ${plan.planSha256} (the SHA-256 of the steps and the stops)`);
  return out.join("\n");
}

// ── the console scripts: each runtime is ONE self-contained function, emitted by its source text ──────────
// Nothing in these two functions may name anything outside them: they run in the browser (or a test's vm), not here.
async function runConsole(P, __fetch) {
  const out = (line) => console.log(line);
  const undo = []; const rowStops = []; const warnings = [];
  let stopped = null;
  const refuse = (why) => { out(`REFUSED: ${why}`); out("RESULT: refused; no step was sent"); return undo; };
  async function call(method, url, body) {
    const init = { method, credentials: "include", headers: { Accept: "application/json" } };
    if (body !== undefined) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(body); }
    let r;
    try { r = await __fetch(url, init); } catch (e) { return { status: 0, code: null, json: null, text: String((e && e.message) || e) }; }
    let text = ""; try { text = await r.text(); } catch (e) { text = ""; }
    let json = null; try { json = JSON.parse(text); } catch (e) { json = null; }
    return { status: r.status, code: json && typeof json.code === "string" ? json.code : null, json, text };
  }
  out(`crm-clean-start console: phases ${P.phases.join(",")}; planSha256 ${P.planSha256}`);
  // 1. The embedded steps and stops are the ones planSha256 names: their SHA-256, before any request. (That the
  // planSha256 is the APPROVED one is checked by the console mode, and by the operator on line 1 before pasting.)
  let digest = null;
  try {
    const subtle = globalThis.crypto && globalThis.crypto.subtle;
    if (subtle && typeof TextEncoder === "function") {
      const buf = await subtle.digest("SHA-256", new TextEncoder().encode(P.planJson));
      digest = Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
    }
  } catch (e) { digest = null; }
  if (digest === null) return refuse("this page cannot compute SHA-256 (no crypto.subtle); open the app over https");
  if (digest !== P.planSha256) return refuse(`the embedded steps and stops are not the ones planSha256 names (their sha256 is ${digest}); emit the script again from the approved plan`);
  out(`planSha256 verified: ${digest}`);
  const embedded = JSON.parse(P.planJson);
  const steps = embedded.steps.filter((s) => P.phases.includes(s.phase));
  // 2. Who is signed in: the Administrator, account #1.
  const me = await call("GET", "/integrations/odoo/me");
  const account = me.json && me.json.account;
  if (me.status !== 200 || !account) return refuse(`GET /integrations/odoo/me answered ${me.status}; sign in as the Administrator first`);
  if (account.id !== 1 || account.roleKey !== "admin") return refuse(`signed in as account #${account.id} (roleKey ${account.roleKey}); only the Administrator, account #1, may run this`);
  // 3. No stop of the plan in the phases this script runs.
  const phaseOf = { engagement: "engagements", opportunity: "deals", deliveryRow: "retire", client: "clients" };
  const blocking = embedded.stops.filter((s) => P.phases.includes(phaseOf[s.kind]));
  if (blocking.length) return refuse(`the plan has ${blocking.length} stop(s) in the phases this script runs (${blocking.map((s) => `${s.kind} #${s.id}`).join(", ")}); the main builder and the operator decide; copy the store again and plan again`);
  out(`signed in as the Administrator (#1); ${steps.length} step(s) to send`);
  // 4. The clients' values before the run, for the undo list, read from the app.
  const before = new Map();
  const companies = [...new Set(steps.filter((s) => s.action === "archive").map((s) => s.companyId))];
  for (const companyId of companies) {
    const r = await call("GET", `/integrations/crm/clients?companyId=${encodeURIComponent(companyId)}&includeArchived=1`);
    if (r.status !== 200 || !r.json || !Array.isArray(r.json.clients)) return refuse(`could not read company ${companyId}'s clients for the undo list (HTTP ${r.status} ${r.code || "-"})`);
    for (const c of r.json.clients) before.set(c.id, { archived: c.archived, excludeFromFigures: c.excludeFromFigures === true });
  }
  for (const s of steps) if (s.action === "archive" && !before.has(s.id)) return refuse(`client #${s.id} is not listed by the app; copy the store again and plan again`);
  // 5. Every deal a Lost step acts on, read from the app: it must still be as planned. Lost cancels whatever
  // provisional engagement the deal has at the time, and Start work adds one without raising the deal's version, so
  // the version alone cannot show it. Nothing is sent unless every deal is open, at its planned version, and has
  // exactly the planned engagement (none; or the provisional one its Lost cancels). Read again before each Lost.
  const oppProblem = (s, o) => {
    if (!o) return "is not listed by the app";
    if (o.lost !== null) return "is lost already";
    if (o.version !== s.expectVersion) return `is at version ${o.version}, the plan's is ${s.expectVersion}`;
    const e = o.engagement || null;
    if (s.cancelsEngagementId === null || s.cancelsEngagementId === undefined) {
      if (e) return `now has engagement #${e.id} (${e.state}); the plan saw none, and its Lost would ${e.state === "provisional" ? "cancel that engagement" : "be refused"}`;
    } else if (!e || e.id !== s.cancelsEngagementId || e.state !== "provisional") {
      return `has ${e ? `engagement #${e.id} (${e.state})` : "no engagement"}; the plan's Lost cancels provisional engagement #${s.cancelsEngagementId}`;
    }
    return null;
  };
  async function readOpps(companyId) {
    const r = await call("GET", `/integrations/crm/opportunities?companyId=${encodeURIComponent(companyId)}&includeLost=1&includeSigned=1&includeArchived=1`);
    return r.status === 200 && r.json && Array.isArray(r.json.opportunities) ? { ok: true, list: r.json.opportunities } : { ok: false, r };
  }
  const lostSteps = steps.filter((s) => s.action === "lost");
  const problems = [];
  for (const companyId of [...new Set(lostSteps.map((s) => s.companyId))]) {
    const got = await readOpps(companyId);
    if (!got.ok) return refuse(`could not read company ${companyId}'s opportunities (HTTP ${got.r.status} ${got.r.code || "-"})`);
    for (const s of lostSteps.filter((x) => x.companyId === companyId)) {
      const why = oppProblem(s, got.list.find((o) => o.id === s.id));
      if (why) problems.push(`opportunity #${s.id} (step ${s.n}) ${why}`);
    }
  }
  if (problems.length) return refuse(`${problems.length} deal(s) are not as planned: ${problems.join("; ")}. Someone wrote to the CRM after the copy; tell the main builder, copy the stores and plan again`);
  const entryFor = (s, versionAfter, at) => {
    const entry = { n: s.n, phase: s.phase, kind: s.kind, id: s.id, companyId: s.companyId, action: s.action };
    if (s.action === "archive") entry.before = before.get(s.id);
    if (s.action === "lost" && s.cancelsEngagementId) entry.cancelledEngagementId = s.cancelsEngagementId;
    entry.versionAfter = versionAfter;
    entry.at = at;
    return entry;
  };
  // 6. The steps, in order. The first unexpected answer stops the run; a retire refused ROW_NOT_STALE or
  // HANDOVER_NOT_DONE is a stop for that row only. A stop whose answer cannot show that nothing was written (a 200
  // without the expected state, no answer at all, a 5xx other than 500 SAVE_FAILED) is POSSIBLY APPLIED: its step
  // goes into the undo list with "uncertain": true.
  for (const s of steps) {
    const label = `step ${s.n} (${s.phase} ${s.action} ${s.kind} #${s.id})`;
    if (s.action === "lost") {
      const got = await readOpps(s.companyId);
      const why = got.ok ? oppProblem(s, got.list.find((o) => o.id === s.id)) : `could not be read (HTTP ${got.r.status} ${got.r.code || "-"})`;
      if (why) {
        stopped = { n: s.n, sent: false };
        out(`STOPPED before ${label}: opportunity #${s.id} ${why}. Nothing was sent for this step.`);
        out("Nothing after this step was sent.");
        break;
      }
    }
    const r = await call(s.method, s.path, s.body);
    const at = new Date().toISOString();
    if (s.action === "retire" && r.status === 409 && (r.code === "ROW_NOT_STALE" || r.code === "HANDOVER_NOT_DONE")) {
      rowStops.push({ n: s.n, id: s.id, status: r.status, code: r.code });
      out(`ROW STOP ${label}: HTTP ${r.status} ${r.code}; this row is left as it is (reported); the run goes on`);
      continue;
    }
    const got = r.json || {};
    const want = s.expectVersion === null ? null : s.expectVersion + 1;
    let ok = false; let versionAfter = null;
    if (r.status === 200) {
      if (s.action === "complete" || s.action === "lapse") {
        const e = got.engagement;
        ok = Boolean(e) && e.id === s.id && e.state === (s.action === "complete" ? "completed" : "lapsed") && e.version === want;
        versionAfter = e ? e.version : null;
      } else if (s.action === "lost") {
        const o = got.opportunity;
        ok = Boolean(o) && o.id === s.id && Boolean(o.lost) && o.lost.reasonKey === s.body.reasonKey && o.version === want && o.engagement === null;
        versionAfter = o ? o.version : null;
      } else if (s.action === "retire") {
        const row = got.row;
        ok = got.ok === true && Boolean(row) && row.id === s.id && row.retired === true && row.status === "completed";
      } else if (s.action === "archive") {
        const c = got.client;
        ok = Boolean(c) && c.id === s.id && c.archived === true && c.excludeFromFigures === true && c.version === want;
        versionAfter = c ? c.version : null;
      }
    }
    if (!ok) {
      const maybe = r.status === 200 || r.status === 0 || (r.status >= 500 && !(r.status === 500 && r.code === "SAVE_FAILED"));
      stopped = { n: s.n, sent: true, status: r.status, code: r.code, possiblyApplied: maybe };
      out(`STOPPED at ${label}: HTTP ${r.status} ${r.code || "-"}${r.status === 200 ? " (the answer does not show the expected new state)" : ""}${got.error ? `: ${got.error}` : ""}`);
      if (maybe) {
        undo.push({ ...entryFor(s, null, at), uncertain: true });
        out(`POSSIBLY APPLIED ${label}: an answer of HTTP ${r.status} does not show whether the app wrote it. It is in the undo list with "uncertain": true; check this record in a fresh copy of the stores before planning again.`);
      }
      out("Nothing after this step was sent.");
      break;
    }
    const entry = entryFor(s, versionAfter, at);
    if (s.action === "retire") {
      entry.deliveryCheckRecorded = got.deliveryCheckRecorded === true;
      if (!entry.deliveryCheckRecorded) {
        warnings.push(s.n);
        out(`WARNING ${label}: the row is retired, but the app did not record RETIRED on its CRM engagement (deliveryCheckRecorded ${JSON.stringify(got.deliveryCheckRecorded)}); tell the main builder`);
      }
    }
    undo.push(entry);
    out(`ok ${label}: HTTP 200${versionAfter !== null ? `, version ${versionAfter}` : ""}`);
  }
  // 7. The summary and the undo list.
  const certain = undo.filter((u) => !u.uncertain);
  const tally = {};
  for (const u of certain) tally[u.action] = (tally[u.action] || 0) + 1;
  out(`done: ${certain.length} of ${steps.length} step(s) (${Object.keys(tally).map((k) => `${k} ${tally[k]}`).join(", ") || "none"})${certain.length < undo.length ? `; ${undo.length - certain.length} POSSIBLY APPLIED` : ""}`);
  for (const rs of rowStops) out(`row stop: delivery row #${rs.id} (step ${rs.n}) HTTP ${rs.status} ${rs.code}`);
  const how = !stopped ? "completed"
    : stopped.sent ? `stopped at step ${stopped.n} (HTTP ${stopped.status} ${stopped.code || "-"})${stopped.possiblyApplied ? ", POSSIBLY APPLIED" : ""}`
      : `stopped before step ${stopped.n} (nothing sent for it)`;
  out(`RESULT: ${how}; ${certain.length} step(s) done; ${rowStops.length} row stop(s); ${warnings.length} warning(s)`);
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  out(`UNDO LIST (save the next line as a NEW file, undo-${P.phases.join("+")}-${stamp}.json, in the run folder; never overwrite an earlier one; the undo mode reads them all):`);
  const json = JSON.stringify(undo);
  out(json);
  try { if (typeof copy === "function") { copy(json); out("(the undo list is also on the clipboard)"); } } catch (e) { /* no clipboard here */ }
  return undo;
}

async function runUndo(U, __fetch) {
  const out = (line) => console.log(line);
  const done = []; const reported = [];
  let stopped = null;
  const result = () => ({ done, reported, notUndoable: U.notUndoable, stopped });
  const refuse = (why) => { out(`REFUSED: ${why}`); out("RESULT: refused; nothing was sent"); return result(); };
  async function call(method, url, body) {
    const init = { method, credentials: "include", headers: { Accept: "application/json" } };
    if (body !== undefined) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(body); }
    let r;
    try { r = await __fetch(url, init); } catch (e) { return { status: 0, code: null, json: null, text: String((e && e.message) || e) }; }
    let text = ""; try { text = await r.text(); } catch (e) { text = ""; }
    let json = null; try { json = JSON.parse(text); } catch (e) { json = null; }
    return { status: r.status, code: json && typeof json.code === "string" ? json.code : null, json, text };
  }
  out(`crm-clean-start undo: ${U.entries.length} entr${U.entries.length === 1 ? "y" : "ies"} of the runs' undo lists`);
  const me = await call("GET", "/integrations/odoo/me");
  const account = me.json && me.json.account;
  if (me.status !== 200 || !account) return refuse(`GET /integrations/odoo/me answered ${me.status}; sign in as the Administrator first`);
  if (account.id !== 1 || account.roleKey !== "admin") return refuse(`signed in as account #${account.id} (roleKey ${account.roleKey}); only the Administrator, account #1, may run this`);
  const stop = (label, r, why) => {
    stopped = { label, status: r.status, code: r.code };
    out(`STOPPED at ${label}: HTTP ${r.status} ${r.code || "-"}${why ? ` (${why})` : ""}${r.json && r.json.error ? `: ${r.json.error}` : ""}`);
    out("Nothing after this was sent.");
  };
  // 1. Clients back to their before-values FIRST (a reopen needs its client not archived). Each client's CURRENT
  // version is read from the app just before its PATCH.
  for (const e of U.entries.filter((x) => x.action === "archive")) {
    const label = `client #${e.id}`;
    const list = await call("GET", `/integrations/crm/clients?companyId=${encodeURIComponent(e.companyId)}&includeArchived=1`);
    const cur = list.status === 200 && list.json && Array.isArray(list.json.clients) ? list.json.clients.find((c) => c.id === e.id) : null;
    if (!cur) { stop(label, list, "the client is not listed"); break; }
    if (cur.archived === e.before.archived && (cur.excludeFromFigures === true) === e.before.excludeFromFigures) {
      reported.push({ kind: "client", id: e.id, what: "already at its before-values; not written" });
      out(`reported ${label}: already archived ${cur.archived}, excludeFromFigures ${cur.excludeFromFigures}; not written`);
      continue;
    }
    const r = await call("PATCH", `/integrations/crm/clients/${e.id}`, { version: cur.version, archived: e.before.archived, excludeFromFigures: e.before.excludeFromFigures });
    const c = r.json && r.json.client;
    if (!(r.status === 200 && c && c.id === e.id && c.archived === e.before.archived && c.excludeFromFigures === e.before.excludeFromFigures)) { stop(label, r); break; }
    done.push({ kind: "client", id: e.id, action: "restore", archived: c.archived, excludeFromFigures: c.excludeFromFigures, versionAfter: c.version });
    out(`ok ${label}: archived ${c.archived}, excludeFromFigures ${c.excludeFromFigures}, version ${c.version}`);
  }
  // 2. Reopen each deal the run marked lost, at its CURRENT version.
  if (!stopped) {
    for (const e of U.entries.filter((x) => x.action === "lost")) {
      const label = `opportunity #${e.id}`;
      const list = await call("GET", `/integrations/crm/opportunities?companyId=${encodeURIComponent(e.companyId)}&includeLost=1&includeSigned=1&includeArchived=1`);
      const o = list.status === 200 && list.json && Array.isArray(list.json.opportunities) ? list.json.opportunities.find((x) => x.id === e.id) : null;
      if (!o) { stop(label, list, "the opportunity is not listed"); break; }
      if (o.lost === null) { reported.push({ kind: "opportunity", id: e.id, what: "not lost now; not reopened" }); out(`reported ${label}: not lost now; not reopened`); continue; }
      const r = await call("POST", `/integrations/crm/opportunities/${e.id}/reopen`, { version: o.version, note: U.note });
      const got = r.json && r.json.opportunity;
      if (r.status === 200 && got && got.id === e.id && got.lost === null) {
        done.push({ kind: "opportunity", id: e.id, action: "reopen", versionAfter: got.version });
        out(`ok ${label}: reopened at stage ${got.stage}, version ${got.version}`);
        continue;
      }
      if (r.status === 409 && r.code === "OPEN_OPPORTUNITY_EXISTS") {
        reported.push({ kind: "opportunity", id: e.id, what: `OPEN_OPPORTUNITY_EXISTS (opportunity #${r.json && r.json.opportunityId} is open for the same client and service)` });
        out(`reported ${label}: 409 OPEN_OPPORTUNITY_EXISTS (opportunity #${r.json && r.json.opportunityId}); left lost`);
        continue;
      }
      if (r.status === 400 && r.code === "CLIENT_ARCHIVED") {
        reported.push({ kind: "opportunity", id: e.id, what: "CLIENT_ARCHIVED (its client is archived: it was archived before the run, or its restore did not run)" });
        out(`reported ${label}: 400 CLIENT_ARCHIVED; left lost`);
        continue;
      }
      stop(label, r); break;
    }
  }
  // 3. What no route can undo.
  out("NOT UNDOABLE BY ANY ROUTE (a store restore from the backup, with the service stopped, is the only way back):");
  for (const n of U.notUndoable) out(`  ${n.action} ${n.kind} #${n.id}${n.uncertain ? " (POSSIBLY APPLIED: the run stopped at it without knowing; check the record)" : ""}`);
  if (!U.notUndoable.length) out("  none");
  out(`RESULT: ${stopped ? `stopped at ${stopped.label}` : "completed"}; ${done.length} undone; ${reported.length} reported; ${U.notUndoable.length} not undoable by route`);
  return result();
}

function consoleScriptText(plan, phases) {
  const payload = { tool: "crm-clean-start", format: FORMAT, script: "console", phases, planSha256: plan.planSha256 };
  const selected = plan.steps.filter((s) => phases.includes(s.phase));
  return [
    `// crm-clean-start console script: planSha256 ${plan.planSha256}; phases ${phases.join(",")}; ${selected.length} step(s).`,
    "// BEFORE PASTING: the planSha256 on the line above must be the approved one. Paste into the browser console of the",
    "// app, signed in as the Administrator (#1). It checks the embedded steps' and stops' SHA-256 and the account, reads",
    "// every deal it will mark lost, sends exactly the plan's steps of these phases in order, stops at the first",
    "// unexpected answer, and prints the undo list. It sends nothing else.",
    "(async () => {",
    "  const __fetch = (typeof __crmFetch !== \"undefined\") ? __crmFetch : fetch;",
    `  const P = ${JSON.stringify(payload)};`,
    `  P.planJson = ${JSON.stringify(hashedText(plan.steps, plan.stops))};`,
    `  return (${runConsole.toString()})(P, __fetch);`,
    "})();",
    "",
  ].join("\n");
}
function undoScriptText(entries, notUndoable) {
  const U = { tool: "crm-clean-start", format: FORMAT, script: "undo", note: UNDO_NOTE, entries, notUndoable };
  return [
    `// crm-clean-start undo script: ${entries.length} undo-list entries; ${notUndoable.length} action(s) no route can undo.`,
    "// Paste into the browser console of the app, signed in as the Administrator (#1). Clients go back to their",
    "// before-values first, then each deal the run marked lost is reopened; each record's current version is read first.",
    "(async () => {",
    "  const __fetch = (typeof __crmFetch !== \"undefined\") ? __crmFetch : fetch;",
    `  const U = ${JSON.stringify(U)};`,
    `  return (${runUndo.toString()})(U, __fetch);`,
    "})();",
    "",
  ].join("\n");
}

// ── plan, console, undo ───────────────────────────────────────────────────────────────────────────────
// --out is always a NEW file (an undo list, a plan or a script is never overwritten), and never inside a store
// folder the tool reads.
const inside = (dir, file) => { const rel = path.relative(path.resolve(dir), path.resolve(file)); return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel)); };
function checkOut(file, dirs = []) {
  if (!file) return;
  if (fs.existsSync(path.resolve(file))) throw new Refused(`--out ${path.resolve(file)} exists already; give each run its own new file`);
  for (const [flag, dir] of dirs) if (dir && inside(dir, file)) throw new Refused(`--out ${path.resolve(file)} lies inside ${flag}; write it outside the store copy`);
}
function writeOut(file, text) {
  if (!file) { process.stdout.write(text.endsWith("\n") ? text : `${text}\n`); return; }
  try { fs.writeFileSync(path.resolve(file), text, { flag: "wx" }); } catch (e) {
    throw new Refused(`--out ${path.resolve(file)}: ${e?.code === "EEXIST" ? "exists already" : `cannot be written (${e?.code || e?.message || e})`}`);
  }
}
async function modePlan(a) {
  checkOut(a["--out"], [["--data-dir", a["--data-dir"]]]);
  const tree = await importTree(a["--tree"]);
  const store = loadStore(a["--data-dir"], tree.core, "--data-dir");
  if (store.verdict?.ok !== true) throw new Refused(`the tree's validateCrmRecords refuses crm-records.json: ${store.verdict?.reason ?? "no verdict"}`);
  const p = computePlan(store, tree.core);
  // dataDir: the copy's folder name only (a full path would carry the workstation's user folder).
  const plan = { tool: "crm-clean-start", format: FORMAT, tree: tree.sha, dataDir: path.basename(store.dir), computedAt: new Date().toISOString(),
    counts: p.counts, steps: p.steps, stops: p.stops, notUndoableByRoute: p.notUndoableByRoute, undoWillNotReopen: p.undoWillNotReopen,
    planSha256: sha256(hashedText(p.steps, p.stops)) };
  if (a["--out"]) writeOut(a["--out"], `${JSON.stringify(plan, null, 2)}\n`);
  console.log(planSummary(plan, p));
  if (!a["--out"]) console.log(JSON.stringify(plan, null, 2));
}
function loadPlan(file) {
  if (!file) throw new Refused("--plan is required");
  const plan = readJson(path.resolve(file), "--plan");
  if (!isObj(plan) || plan.tool !== "crm-clean-start" || plan.format !== FORMAT || !Array.isArray(plan.steps) || !Array.isArray(plan.stops)
    || !Array.isArray(plan.notUndoableByRoute) || !Array.isArray(plan.undoWillNotReopen)) throw new Refused(`--plan is not a crm-clean-start plan (format ${FORMAT})`);
  if (sha256(hashedText(plan.steps, plan.stops)) !== plan.planSha256) throw new Refused("--plan: its steps and stops do not match its planSha256 (edited after planning?); plan again");
  return plan;
}
function modeConsole(a) {
  const approved = String(a["--approved-sha"] ?? "").trim().toLowerCase();
  if (!approved) throw new Refused("--approved-sha is required: the planSha256 the operator approved, from the approval record (not from the plan file)");
  if (!/^[0-9a-f]{64}$/.test(approved)) throw new Refused("--approved-sha must be a SHA-256 (64 hex digits)");
  checkOut(a["--out"]);
  const plan = loadPlan(a["--plan"]);
  if (plan.planSha256 !== approved) throw new Refused(`--plan's planSha256 ${plan.planSha256} is not the approved ${approved}: wrong plan file, or a replan not yet approved; nothing written`);
  const phases = a["--phases"] ? a["--phases"].split(",").map((s) => s.trim()).filter(Boolean) : [...PHASES];
  for (const ph of phases) if (!PHASES.includes(ph)) throw new Refused(`unknown phase ${JSON.stringify(ph)} (phases: ${PHASES.join(", ")})`);
  if (new Set(phases).size !== phases.length) throw new Refused("--phases names a phase twice");
  const ordered = PHASES.filter((ph) => phases.includes(ph));
  const text = consoleScriptText(plan, ordered);
  writeOut(a["--out"], text);
  const selected = plan.steps.filter((s) => ordered.includes(s.phase));
  const blocking = plan.stops.filter((s) => ordered.includes(PHASE_OF_KIND[s.kind]));
  const msg = `console script: phases ${ordered.join(",")}; ${selected.length} step(s) (n ${selected.length ? `${selected[0].n}-${selected[selected.length - 1].n}` : "-"}); planSha256 ${plan.planSha256} (the approved one)`
    + (blocking.length ? `\nWARNING: the plan has ${blocking.length} stop(s) in these phases; the script will refuse to run` : "")
    + (plan.stops.length && !blocking.length ? `\nWARNING: the plan has ${plan.stops.length} stop(s) (engagements phase); run a later phase only on the main builder's and the operator's decision` : "");
  (a["--out"] ? console.log : console.error)(msg);
}
function modeUndo(a) {
  if (!a.undo.length) throw new Refused("--undo is required");
  checkOut(a["--out"]);
  // Every undo list of every run, in the order they ran (the n of a step is its plan's: never compared across
  // files). A record in two lists keeps its FIRST entry (the earliest before-values), and is uncertain only if every
  // entry for it is.
  const byKey = new Map(); const entries = [];
  for (const file of a.undo) {
    const v = readJson(path.resolve(file), "--undo");
    const list = Array.isArray(v) ? v : isObj(v) && Array.isArray(v.undo) ? v.undo : null;
    if (!list) throw new Refused(`--undo ${file} holds no undo list (an array)`);
    for (const e of list) {
      const bad = !isObj(e) || !positive(e.n) || !positive(e.id) || !ACTIONS.includes(e.action) || !PHASE_OF_KIND[e.kind]
        || ((e.action === "archive" || e.action === "lost") && !positive(e.companyId))
        || (e.action === "archive" && !(isObj(e.before) && typeof e.before.archived === "boolean" && typeof e.before.excludeFromFigures === "boolean"))
        || (e.uncertain !== undefined && typeof e.uncertain !== "boolean")
        || (e.cancelledEngagementId !== undefined && !positive(e.cancelledEngagementId));
      if (bad) throw new Refused(`--undo ${file}: an entry is not an undo-list entry: ${JSON.stringify(e).slice(0, 200)}`);
      const key = `${e.action}:${e.kind}:${e.id}`;
      if (byKey.has(key)) { if (e.uncertain !== true) byKey.get(key).uncertain = false; continue; }
      const kept = { ...e, uncertain: e.uncertain === true };
      byKey.set(key, kept); entries.push(kept);
    }
  }
  const notUndoable = [];
  for (const e of entries) {
    const u = e.uncertain ? { uncertain: true } : {};
    if (e.action === "complete" || e.action === "lapse") notUndoable.push({ kind: "engagement", id: e.id, action: e.action, ...u });
    if (e.action === "lost" && positive(e.cancelledEngagementId)) notUndoable.push({ kind: "engagement", id: e.cancelledEngagementId, action: "cancel", ...u });
    if (e.action === "retire") notUndoable.push({ kind: "deliveryRow", id: e.id, action: "retire", ...u });
  }
  writeOut(a["--out"], undoScriptText(entries, notUndoable));
  const say = a["--out"] ? console.log : console.error;
  say(`undo script: ${entries.filter((e) => e.action === "archive").length} client(s) back to their before-values, then ${entries.filter((e) => e.action === "lost").length} deal(s) reopened`);
  say(`NOT UNDOABLE BY ANY ROUTE (backup restore with the service stopped only): ${notUndoable.map((n) => `${n.action} ${n.kind} #${n.id}${n.uncertain ? " (possibly)" : ""}`).join(", ") || "none"}`);
  const maybe = entries.filter((e) => e.uncertain);
  if (maybe.length) say(`POSSIBLY APPLIED (the run stopped at them without knowing; check each record): ${maybe.map((e) => `${e.action} ${e.kind} #${e.id}`).join(", ")}`);
  const noCheck = entries.filter((e) => e.action === "retire" && e.deliveryCheckRecorded === false);
  if (noCheck.length) say(`retired without their RETIRED record on the CRM engagement: ${noCheck.map((e) => `deliveryRow #${e.id}`).join(", ")}`);
}

// ── check ─────────────────────────────────────────────────────────────────────────────────────────────
// A record with handover.deliveryCheck left out: a retire may add that key (crm-handover.mjs crmRecordDeliveryCheck:
// no version raise), and nothing else.
function withoutDeliveryCheck(r) {
  const c = structuredClone(r);
  if (isObj(c.handover)) delete c.handover.deliveryCheck;
  return JSON.stringify(c);
}
async function modeCheck(a) {
  const tree = await importTree(a["--tree"]);
  const phaseDone = a["--phase-done"] || "all";
  if (phaseDone !== "all" && !PHASES.includes(phaseDone)) throw new Refused(`--phase-done must be one of ${PHASES.join(", ")}, all`);
  const expectUnretired = (a["--expect-unretired"] || "").split(",").map((s) => s.trim()).filter(Boolean).map(Number);
  if (expectUnretired.some((n) => !positive(n))) throw new Refused("--expect-unretired takes delivery row ids, comma-separated");
  const done = phaseDone === "all" ? [...PHASES] : PHASES.slice(0, PHASES.indexOf(phaseDone) + 1);
  const store = loadStore(a["--data-dir"], tree.core, "--data-dir");
  let pass = 0; let fail = 0;
  const row = (ok, name, detail = "") => { if (ok) pass += 1; else fail += 1; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  [${detail}]` : ""}`); };
  const info = (line) => console.log(`INFO  ${line}`);
  console.log(`crm-clean-start check: phases done ${done.join(",")}; tree ${tree.sha ?? "null"}`);
  row(store.verdict?.ok === true, "the tree's validateCrmRecords accepts crm-records.json", store.verdict?.ok === true ? "" : store.verdict?.reason);
  const plan = computePlan(store, tree.core);
  const left = (phase) => plan.steps.filter((s) => s.phase === phase);
  const ids = (list) => list.map((s) => `${s.kind} #${s.id}`).join(", ");
  const recs = store.records.filter(isObj);
  const unretired = store.rows.filter((r) => isObj(r) && r.origin === "crm" && r.retired == null);
  const unretiredWord = () => unretired.map((r) => {
    const e = rowEngagement(r, recs.filter((x) => x.kind === "engagement"));
    return `row #${positive(r.id)} project #${positive(r.projectId) ?? "none"} ${e ? handoverWord(e.handover) : "not linked"}`;
  }).join("; ");
  const sameSet = (xs, ys) => { const a1 = [...new Set(xs)].sort((p, q) => p - q); const b1 = [...new Set(ys)].sort((p, q) => p - q); return JSON.stringify(a1) === JSON.stringify(b1); };
  for (const phase of done) {
    if (phase === "engagements") {
      row(left("engagements").length === 0, "engagements: no engagement step left to send", ids(left("engagements")));
      if (plan.stops.length) info(`stops still in place (never sent): ${plan.stops.map((s) => `${s.kind} #${s.id}`).join(", ")}`);
    }
    if (phase === "deals") row(left("deals").length === 0, "deals: no open, unsigned deal left to mark lost", ids(left("deals")));
    if (phase === "retire") {
      row(sameSet(unretired.map((r) => positive(r.id)), expectUnretired),
        `retire: the CRM delivery rows not retired are exactly the expected row stops (${expectUnretired.length ? expectUnretired.join(",") : "none"})`, unretiredWord());
    }
    if (phase === "clients") row(left("clients").length === 0, "clients: every client archived and left out of figures", ids(left("clients")));
  }
  if (phaseDone === "all") {
    const live = recs.filter((r) => r.kind === "engagement" && tree.core.CRM_LIVE_STATES.includes(r.state));
    row(live.length === 0, "all: no live engagement (provisional or active)", live.map((e) => `engagement #${e.id} ${e.state}`).join(", "));
    const open = recs.filter((r) => r.kind === "opportunity" && r.lost === null
      && !tree.core.CRM_SIGNED_STATES.includes(tree.core.engagementForOpportunity(recs, r.id)?.state));
    row(open.length === 0, "all: no open opportunity (lost null and not signed)", open.map((o) => `opportunity #${o.id}`).join(", "));
    const input = tree.reports.crmFiguresInput(recs);
    row(input.filter((r) => r.kind === "opportunity" || r.kind === "engagement").length === 0,
      "all: the figures' input (crmFiguresInput) holds no opportunity and no engagement",
      `${input.filter((r) => r.kind === "opportunity").length} opportunities, ${input.filter((r) => r.kind === "engagement").length} engagements`);
    const companies = [...new Set(recs.filter((r) => ["client", "opportunity", "engagement"].includes(r.kind)).map((r) => r.companyId))].sort((p, q) => p - q);
    const nowMs = Date.now();
    for (const companyId of companies) {
      const t = tree.reports.crmTodayDigest(recs, { companyId, nowMs });
      const statCounts = Object.entries(t?.stats || {}).map(([k, v]) => `${k}=${v?.count}`);
      const digestCounts = (t?.digest || []).map((d) => `${d.key}=${d.count}`);
      row(Object.values(t?.stats || {}).every((v) => v?.count === 0) && (t?.digest || []).every((d) => d.count === 0),
        `all: company ${companyId}: Today (crmTodayDigest) counts no deal`, [...statCounts, ...digestCounts].filter((w) => !w.endsWith("=0")).join(" "));
      const rp = tree.reports.crmReport(recs, { companyId, nowMs });
      const nonzero = [];
      for (const [k, v] of Object.entries(rp?.revenueMix || {})) { const n = typeof v === "number" ? v : v?.count; if (n !== 0) nonzero.push(`revenueMix.${k}=${n}`); }
      for (const [k, n] of [["lost", rp?.lost?.count], ["lapsed", rp?.lapsed?.count], ["funnel.cohort", rp?.funnel?.cohort],
        ["renewals.renewed", rp?.renewals?.renewed?.count], ["renewals.lapsed", rp?.renewals?.lapsed?.count], ["renewals.upliftPairs", rp?.renewals?.upliftPairs],
        ["renewals.overdueNow", rp?.renewals?.overdueNow], ["servicesPerClient.clients", rp?.servicesPerClient?.clients],
        ["dubai.clients", rp?.dubai?.clients?.length]]) if (n !== 0) nonzero.push(`${k}=${n}`);
      row(nonzero.length === 0, `all: company ${companyId}: Reports (crmReport) counts no deal`, nonzero.join(" "));
    }
    // Not a figure, so not graded: the per-engagement cue excludeFromFigures does not filter.
    if (typeof tree.core.followUpDue === "function") {
      const due = recs.filter((r) => r.kind === "engagement" && tree.core.followUpDue(r, recs) === true).map((e) => `#${e.id}`);
      info(`completed one-time engagements that show "Finished, no follow-up yet" with a Follow up button on the Engagements tab (not a figure; outside the approved scope): ${due.join(", ") || "none"}`);
    }
  }
  if (a["--before-dir"]) {
    const before = loadStore(a["--before-dir"], tree.core, "--before-dir");
    const plan0 = computePlan(before, tree.core);
    const nowById = new Map(recs.map((r) => [r.id, r]));
    const beforeRecs = before.records.filter(isObj);
    const beforeById = new Map(beforeRecs.map((r) => [r.id, r]));
    const deleted = beforeRecs.filter((r) => !nowById.has(r.id) || nowById.get(r.id).kind !== r.kind);
    row(deleted.length === 0, "before: no CRM record deleted (every record of the copy is there, same kind)", deleted.map((r) => `${r.kind} #${r.id}`).join(", "));
    const added = recs.filter((r) => !beforeById.has(r.id));
    row(added.length === 0, "before: no CRM record added (a FAIL here means someone wrote to the CRM during the run)", added.map((r) => `${r.kind} #${r.id}`).join(", "));
    row(before.seq.highWater !== null && store.seq.highWater === before.seq.highWater, "before: crm-sequence.json highWater unchanged",
      `before ${before.seq.highWater} now ${store.seq.highWater}`);
    // The records the phases done may change, compared whole: each step's record and the engagement a lost step
    // cancels. The CRM engagement a retire records its check on may change in handover.deliveryCheck only (compared
    // with that key left out), unless a step of its own allows it whole.
    const whole = new Set(); const retireOnly = new Set();
    for (const s of plan0.steps.filter((x) => done.includes(x.phase))) {
      if (s.kind !== "deliveryRow") whole.add(s.id);
      if (positive(s.cancelsEngagementId)) whole.add(positive(s.cancelsEngagementId));
      if (s.kind === "deliveryRow") { const r0 = before.rows.find((r) => isObj(r) && positive(r.id) === s.id); if (positive(r0?.crmEngagementId)) retireOnly.add(positive(r0.crmEngagementId)); }
    }
    const changed = recs.filter((r) => beforeById.has(r.id) && JSON.stringify(r) !== JSON.stringify(beforeById.get(r.id))).map((r) => r.id);
    const unplanned = changed.filter((id) => !whole.has(id)
      && !(retireOnly.has(id) && withoutDeliveryCheck(nowById.get(id)) === withoutDeliveryCheck(beforeById.get(id))));
    row(unplanned.length === 0, `before: only planned CRM records changed (${changed.length} changed; a retire's CRM engagement only in handover.deliveryCheck)`,
      unplanned.map((id) => `${beforeById.get(id).kind} #${id}`).join(", "));
    const nowRows = new Map(store.rows.filter(isObj).map((r) => [positive(r.id), r]));
    const rowsGone = before.rows.filter((r) => isObj(r) && !nowRows.has(positive(r.id)));
    const crmGone = rowsGone.filter((r) => r.origin === "crm");
    row(crmGone.length === 0, "before: no CRM delivery row deleted from engagements.json", crmGone.map((r) => `row #${positive(r.id)}`).join(", "));
    if (rowsGone.length > crmGone.length) info(`delivery rows without origin "crm" gone since the copy: ${rowsGone.filter((r) => r.origin !== "crm").map((r) => `#${positive(r.id)}`).join(", ")} (not this tool's)`);
    const plannedRows = new Set(done.includes("retire") ? plan0.steps.filter((s) => s.phase === "retire").map((s) => s.id) : []);
    const rowChanged = before.rows.filter((r) => isObj(r) && nowRows.has(positive(r.id)) && JSON.stringify(r) !== JSON.stringify(nowRows.get(positive(r.id))));
    const crmUnplanned = rowChanged.filter((r) => r.origin === "crm" && !plannedRows.has(positive(r.id)));
    row(crmUnplanned.length === 0, "before: only planned CRM delivery rows changed", crmUnplanned.map((r) => `row #${positive(r.id)}`).join(", "));
    const otherChanged = rowChanged.filter((r) => r.origin !== "crm");
    info(`delivery rows without origin "crm" changed since the copy: ${otherChanged.length ? otherChanged.map((r) => `#${positive(r.id)}`).join(", ") : "none"} (not this tool's; the legacy rows are the other lane's)`);
    info(`engagement-sequence.json highWater: before ${before.engSeq.highWater} now ${store.engSeq.highWater}`);
  }
  console.log(`check: ${pass} PASS, ${fail} FAIL`);
  return fail ? 1 : 0;
}

// ── main ──────────────────────────────────────────────────────────────────────────────────────────────
let code = 0;
try {
  const a = parseArgs(process.argv.slice(2));
  if (a.mode === "plan") await modePlan(a);
  else if (a.mode === "console") modeConsole(a);
  else if (a.mode === "undo") modeUndo(a);
  else code = await modeCheck(a);
} catch (e) {
  if (e instanceof Refused) { console.error(`crm-clean-start: refused: ${e.message}`); code = 2; }
  else { console.error(`crm-clean-start: error: ${e?.stack || e}`); code = 2; }
}
process.exitCode = code;
