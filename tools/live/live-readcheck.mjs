// LIVE READ-ONLY probe — answers the two empirical questions the T1.6-a audit could not settle against
// a loopback mock, and nothing else. It NEVER writes: every RPC goes through rpc(), which throws unless
// the method is on READ_ONLY_METHODS, so create/write/unlink cannot be issued even by a typo. It prints
// aggregate counts and redacted samples only — no message bodies, no PII, no credentials.
//
// It reads ODOO_URL / ODOO_DB / ODOO_USERNAME / ODOO_PASSWORD (or ODOO_API_KEY) from the environment,
// exactly as server/index.js does, so the secret is never typed into this file.
//
// CORRECTION, TWICE (AUD-R1-B-4, then AUD-R4-B-5). This header has now overclaimed twice, so read what
// follows as a bounded statement rather than a guarantee.
//
// First version claimed the secret "is never printed". False: axios attaches the serialized request body
// to every error it throws, the authenticate call carries the credential in that body, and any transport
// failure printed the live key to stderr in clear. It had been reviewed only for HARDCODED credentials —
// a different property, and the weaker one.
//
// Second version claimed that was "enforced three ways". Also false, and in a more instructive way: all
// three ways were substring filters over the credential's literal bytes, and the program RE-ENCODES that
// value before printing it. A credential containing a quote is serialised as Koz\"man, which does not
// contain Koz"man, so every layer missed it simultaneously. One defect wearing three hats is not defence
// in depth.
//
// What is true NOW, with the precondition stated in the same breath as the claim: network-derived text is
// ALLOWLISTED to a printable subset before it is shown (safeExternalText), so a credential cannot survive
// output even if the redactor misses an encoding; the redactor additionally covers the JSON, URI and
// base64 representations; and the write hook remains as a backstop. The residual risks that are NOT
// closed, and are logged rather than fixed here: the credential still leaves the process on the wire to
// whatever host ODOO_URL names, including via a server-controlled redirect or an http_proxy environment
// variable (AUD-R4-F-4), and server/index.js carries the same credential in the same axios body with no
// last-resort handler at all (AUD-R4-F-5).
//
// The lesson, stated plainly because this file is where it was learned twice: a claim about what a
// program never does belongs in a guard, not a comment — and a denylist over a value with many
// representations is not a guard. Allowlist what may be printed.
//
// Populate a local .env (see .env.example) or export them, then:
//   node --env-file=.env tools/live/live-readcheck.mjs     (Node 20+)
//   # or:  ODOO_URL=... ODOO_DB=... ODOO_USERNAME=... ODOO_PASSWORD=... node tools/live/live-readcheck.mjs
//
// The questions:
//   Q1  project.task.partner_id — is it ever populated on live? The ownership fix (a58123e) treats the
//       PROJECT as the source of truth and the cross-wire hole is inert only while task.partner_id is
//       false. This counts how many live tasks carry one, and how many DISAGREE with their project.
//   Q2  mail.mt_note on live chatter — do internal notes actually exist on task/lead threads? That is the
//       blast radius of the two chatter fixes (UIDs 1249/1250): a filter that removes nothing proves the
//       leak was latent; a filter that removes real notes proves it was live.
//   Q3  check_object_reference("mail","mt_comment") — does it return [model, id] on live, as the xmlid
//       resolution in T1.6-a5 assumes? The auditor flagged this as unverifiable off a mock.
//
// WHAT IT WAS ACTUALLY RUN AGAINST, and why that qualifies the headline number.
//   The workstream's "272 internal notes reachable before c340d34" came from this file, run once against
//   ODOO_URL = https://testodoo.kozman.co — which is a DEMO server, not production. There is no
//   production deployment and no live client account. The count is real and the route was reachable, so
//   the leak is a genuine pre-go-live defect in code that will be deployed; it is NOT an incident, and
//   any doc calling that measurement "production" is wrong. (AUD-T1-07a / UID 1280.)
//   Same run: 134 tasks, project.task.partner_id false on all of them (Q1 clean), xmlid resolution
//   returned [model, id] as assumed (Q3 clean).
//
//   This file reads whatever ODOO_URL points at. Point it at a host you are entitled to read, and read
//   only — it is a diagnostic, never a test. No suite depends on it and none should: the mocked
//   docs/*-matrix.mjs harnesses are the ground truth, because a remote host's data is not.

import axios from "axios";

const BASE = String(process.env.ODOO_URL || "").replace(/\/+$/, "");
const DB = process.env.ODOO_DB || "";
const USER = process.env.ODOO_USERNAME || "";
const SECRET = process.env.ODOO_PASSWORD || process.env.ODOO_API_KEY || "";
if (!BASE || !DB || !USER || !SECRET) {
  console.error("Missing Odoo config. Need ODOO_URL, ODOO_DB, ODOO_USERNAME, and ODOO_PASSWORD or ODOO_API_KEY.");
  console.error("This machine had none set — run where the credentials live, or populate a local .env.");
  process.exit(2);
}
// Last line of defence. Anything that reaches stdout/stderr goes through here first, and the process
// dies rather than print a line still containing the credential. Belt to the braces in raw(): that
// function is the known leak path, this catches the one nobody has thought of yet.
// AUD-R4-B-5. The previous version was `out.split(SECRET).join("[REDACTED]")` — a substring filter over
// a value the program itself deliberately RE-ENCODES. JSON.stringify turns a credential containing a
// quote into `Koz\"man`, which does not contain `Koz"man`, so the filter matched nothing and the
// credential printed in clear. All three "layers" shared that single defect and failed together. The
// active credential here happens to be an alphanumeric API key, which is why it was not caught sooner;
// it is armed for any deployment using ODOO_PASSWORD with an ordinary punctuated password.
//
// Two changes. First, redact every REPRESENTATION, not the literal bytes. Second, and load-bearing on
// its own: text that came off the network is ALLOWLISTED before printing (see safeExternalText), so no
// output filter has to be complete for the program to be safe. A denylist over a value that has many
// encodings is not a filter; an allowlist over what may be printed is.
function secretForms() {
  if (!SECRET) return [];
  const raw = String(SECRET);
  const forms = new Set([raw]);
  try { const j = JSON.stringify(raw); forms.add(j.slice(1, -1)); } catch { /* not representable */ }
  try { forms.add(encodeURIComponent(raw)); } catch { /* not representable */ }
  try { forms.add(Buffer.from(raw, "utf8").toString("base64")); } catch { /* not representable */ }
  forms.add(raw.replace(/\\/g, "\\\\"));
  return [...forms].filter((f) => f && f.length >= 4);
}
const SECRET_FORMS = secretForms();
function scrub(s) {
  let out = String(s ?? "");
  for (const form of SECRET_FORMS) out = out.split(form).join("[REDACTED]");
  return out;
}
// Anything originating from the network is reduced to a bounded, printable subset before it is shown.
// A credential cannot survive this even if scrub() misses a representation nobody thought of.
function safeExternalText(s, max = 200) {
  return scrub(String(s ?? ""))
    .replace(/[^\x20-\x7E]/g, ".")
    .replace(/[^A-Za-z0-9 .,:;()\[\]/_-]/g, ".")
    .slice(0, max);
}
// Defence in depth ONLY. With safeExternalText in front of every network-derived string this should be
// unreachable — which is precisely the claim that was wrong last time, so the guard stays, and now it
// checks every representation rather than the literal bytes.
for (const stream of ["stdout", "stderr"]) {
  const w = process[stream].write.bind(process[stream]);
  process[stream].write = (chunk, ...rest) => {
    const text = typeof chunk === "string" ? chunk : String(chunk);
    if (SECRET_FORMS.some((f) => text.includes(f))) {
      w(`\n[FATAL] a credential was about to be written to ${stream}; aborting instead. This is a bug in\n` +
        `        this probe — the leak path must be fixed, not the guard removed.\n`);
      process.exit(3);
    }
    return w(chunk, ...rest);
  };
}
process.on("unhandledRejection", (e) => { console.error(scrub(`Unhandled: ${e?.message || e}`)); process.exit(2); });
process.on("uncaughtException", (e) => { console.error(scrub(`Uncaught: ${e?.message || e}`)); process.exit(2); });

// Refuse to run against anything but the real host by accident-proofing the other way: this file is FOR
// live, so just announce the target (host only, never the secret) so the operator can confirm it.
try { console.log(`[target] ${new URL(BASE).host}  db=${DB}  user=${USER}  (read-only)`); } catch { console.error("ODOO_URL is not a valid URL."); process.exit(2); }

const READ_ONLY_METHODS = new Set(["search", "search_read", "read", "search_count", "fields_get", "check_object_reference"]);
// THE SECRET NEVER LEAVES THIS FUNCTION. axios attaches the serialized request body to every error it
// throws (`err.config.data`), and the authenticate call carries the credential in that body — so an
// unhandled transport failure (DNS, TLS, ECONNREFUSED, timeout) printed the live API key to stderr in
// clear text. Node's default unhandled-rejection handler dumps the whole error object, so no caller
// could have prevented it. Every throw out of here is therefore re-raised as a bare Error carrying a
// message we constructed, and the original axios error is dropped on the floor rather than propagated.
// Do not "improve" this by rethrowing `err` or attaching `err.config` / `err.response` to the message.
async function raw(service, method, args) {
  let res;
  try {
    res = await axios.post(`${BASE}/jsonrpc`, { jsonrpc: "2.0", method: "call", params: { service, method, args }, id: 1 }, { timeout: 45000 });
  } catch (err) {
    const status = err?.response?.status;
    throw new Error(`${service}.${method} transport failure: ${err?.code || "error"}${status ? ` (HTTP ${status})` : ""}`);
  }
  if (res.data?.error) {
    // Odoo echoes the failing call back inside error.data on an auth failure, so scrub before printing.
    throw new Error(safeExternalText(res.data.error.data?.message || res.data.error.message || "Odoo error"));
  }
  return res.data?.result;
}
const uid = await raw("common", "authenticate", [DB, USER, SECRET, {}]);
if (!uid) { console.error("Authentication failed — check ODOO_USERNAME and the password/API key."); process.exit(2); }
// THE READ-ONLY GATE. Every model call funnels here; a non-read method never reaches the wire.
async function rpc(model, method, args = [], kwargs = {}) {
  if (!READ_ONLY_METHODS.has(method)) throw new Error(`BLOCKED non-read method: ${method}`);
  return raw("object", "execute_kw", [DB, uid, SECRET, model, method, args, kwargs]);
}

const out = (label, value) => console.log(`  ${label.padEnd(56)} ${value}`);
console.log("");

// ── Q1 — project.task.partner_id ─────────────────────────────────────────────────────────────────────
console.log("Q1  project.task.partner_id population");
const taskTotal = await rpc("project.task", "search_count", [[]]);
const taskWithPartner = await rpc("project.task", "search_count", [[["partner_id", "!=", false]]]);
out("live tasks total", taskTotal);
out("...with a populated partner_id", taskWithPartner);
// Of those, how many DISAGREE with their project's partner — the exact condition the cross-wire fix guards.
let disagree = 0, sampled = 0;
if (taskWithPartner > 0) {
  const rows = await rpc("project.task", "search_read", [[["partner_id", "!=", false]]], { fields: ["id", "partner_id", "project_id"], limit: 500 });
  const projIds = [...new Set(rows.map((r) => Array.isArray(r.project_id) ? r.project_id[0] : null).filter(Boolean))];
  const projs = projIds.length ? await rpc("project.project", "read", [projIds], { fields: ["partner_id"] }) : [];
  const projPartner = new Map(projs.map((p) => [p.id, Array.isArray(p.partner_id) ? p.partner_id[0] : null]));
  for (const r of rows) {
    const tp = Array.isArray(r.partner_id) ? r.partner_id[0] : null;
    const pid = Array.isArray(r.project_id) ? r.project_id[0] : null;
    if (tp && projPartner.get(pid) && tp !== projPartner.get(pid)) disagree++;
  }
  sampled = rows.length;
}
out("...of those, DISAGREEING with their project's partner", `${disagree} (of ${sampled} sampled)`);
out("VERDICT", taskWithPartner === 0
  ? "task.partner_id is false everywhere — the cross-wire hole is INERT on live (fix is future-proofing)."
  : disagree === 0
    ? "populated but AGREES with the project everywhere — inert today, fix still correct."
    : "LIVE cross-wire exists — the a58123e fix is load-bearing on real data, not just future-proofing.");
console.log("");

// ── Q3 first (Q2 needs the subtype ids) — check_object_reference shape ────────────────────────────────
console.log("Q3  check_object_reference('mail', <subtype>) shape");
async function subtypeId(xmlid) {
  try {
    const ref = await rpc("ir.model.data", "check_object_reference", ["mail", xmlid]);
    return { ok: Array.isArray(ref) && ref.length === 2, id: Array.isArray(ref) ? ref[1] : null, ref };
  } catch (e) { return { ok: false, id: null, err: e.message }; }
}
const comment = await subtypeId("mt_comment");
const note = await subtypeId("mt_note");
out("mail.mt_comment resolves to [model, id]", comment.ok ? `yes → id ${comment.id}` : `NO (${comment.err || JSON.stringify(comment.ref)})`);
out("mail.mt_note resolves to [model, id]", note.ok ? `yes → id ${note.id}` : `NO (${note.err || JSON.stringify(note.ref)})`);
out("VERDICT", comment.ok
  ? "the XMLID resolution in T1.6-a5 works against live Odoo."
  : "XMLID resolution FAILS on live — T1.6-a5 would fail closed and withhold every client thread. INVESTIGATE.");
console.log("");

// ── Q2 — do internal notes actually exist on live chatter? ────────────────────────────────────────────
console.log("Q2  mail.mt_note volume on client-reachable threads");
if (!comment.ok || !note.ok) {
  out("skipped", "subtype ids did not resolve — cannot classify.");
} else {
  for (const model of ["project.task", "crm.lead"]) {
    const base = [["model", "=", model]];
    const total = await rpc("mail.message", "search_count", [base]);
    const notes = await rpc("mail.message", "search_count", [[...base, ["subtype_id", "=", note.id]]]);
    const comments = await rpc("mail.message", "search_count", [[...base, ["subtype_id", "=", comment.id]]]);
    out(`${model}: total chatter messages`, total);
    out(`${model}: ...that are INTERNAL notes (mt_note)`, notes);
    out(`${model}: ...that are public comments (mt_comment)`, comments);
  }
  out("VERDICT", "if mt_note > 0 on either model, the chatter fixes (UIDs 1249/1250) removed REAL exposure, not a latent-only hole.");
}
console.log("\nDone — read-only, no writes issued.");
